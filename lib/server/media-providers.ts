import "server-only";

import { createHash } from "node:crypto";
import type { DeepfakeAssessment, ImageReuseAssessment, ImageReuseMatch, MediaProcessingMetadata } from "../contracts/media-assessment.ts";
import type { FetchedImage } from "./media-fetcher.ts";

const SIGHTENGINE_ENDPOINT = "https://api.sightengine.com/1.0/check.json";
const SERPAPI_ENDPOINT = "https://serpapi.com/search.json";
const SERPAPI_IMAGE_ENDPOINT = "https://serpapi.com/image";
const MAX_PROVIDER_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_SERPAPI_UPLOAD_BYTES = 500 * 1024;

export class MediaProviderError extends Error {
  readonly code: string;
  readonly httpStatus: number | null;
  readonly requestId: string | null;
  readonly usageUnits: number | null;

  constructor(args: { code: string; httpStatus?: number | null; requestId?: string | null; usageUnits?: number | null }) {
    super(args.code);
    this.name = "MediaProviderError";
    this.code = args.code;
    this.httpStatus = args.httpStatus ?? null;
    this.requestId = args.requestId ?? null;
    this.usageUnits = args.usageUnits ?? null;
  }
}

export type ProviderResult<T> = {
  result: T;
  httpStatus: number | null;
  requestId: string | null;
  usageUnits: number | null;
  errorCode: string | null;
};

type FetchLike = typeof fetch;
type ProviderOptions = { fetchImpl?: FetchLike; now?: () => Date };

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function nonNegativeInteger(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(number) && number >= 0 ? number : null;
}

function validScore(value: unknown): number | null {
  const raw = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
  const data = object(value);
  for (const key of ["prob", "probability", "score"]) {
    const score = data[key];
    const parsed = typeof score === "number" || typeof score === "string" ? Number(score) : NaN;
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
  }
  return null;
}

function requestMetadata(payload: unknown): { id: string | null; operations: number | null; fetchedAt: string | null } {
  const request = object(object(payload).request);
  const timestamp = request.timestamp;
  const fetchedAt = typeof timestamp === "string" && Number.isFinite(Date.parse(timestamp))
    ? new Date(timestamp).toISOString()
    : typeof timestamp === "number" && Number.isFinite(timestamp)
      ? new Date(timestamp * 1000).toISOString()
      : null;
  return {
    id: typeof request.id === "string" ? request.id : null,
    operations: nonNegativeInteger(request.operations),
    fetchedAt,
  };
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length > MAX_PROVIDER_RESPONSE_BYTES) throw new MediaProviderError({ code: "provider_response_too_large", httpStatus: response.status });
  try { return text ? JSON.parse(text) as unknown : {}; }
  catch { throw new MediaProviderError({ code: "provider_response_invalid", httpStatus: response.status }); }
}

function unavailableDeepfake(input: {
  mediaIndex: number;
  mediaKey: string | null;
  processing: MediaProcessingMetadata;
  fetchedAt: string | null;
  cacheHit: boolean;
  limitation: string;
  requestId?: string | null;
  operations?: number | null;
  provider?: "sightengine" | null;
}): DeepfakeAssessment {
  return {
    version: 1,
    status: "unavailable",
    mediaIndex: input.mediaIndex,
    mediaKey: input.mediaKey,
    models: {
      deepfake: { status: "unavailable", score: null },
      aiGenerated: { status: "unavailable", score: null },
    },
    provider: input.provider ?? null,
    modelSet: ["deepfake", "genai"],
    requestId: input.requestId ?? null,
    operations: input.operations ?? null,
    processing: input.processing,
    fetchedAt: input.fetchedAt,
    cacheHit: input.cacheHit,
    limitations: [input.limitation],
  };
}

export async function assessWithSightengine(input: {
  image: FetchedImage;
  mediaIndex: number;
  mediaKey: string | null;
  apiUser: string;
  apiSecret: string;
}, options: ProviderOptions = {}): Promise<ProviderResult<DeepfakeAssessment>> {
  const now = options.now ?? (() => new Date());
  const processing: MediaProcessingMetadata = {
    sha256: input.image.sha256,
    mimeType: input.image.mimeType,
    byteLength: input.image.byteLength,
    width: input.image.width,
    height: input.image.height,
  };
  const form = new FormData();
  form.set("api_user", input.apiUser);
  form.set("api_secret", input.apiSecret);
  form.set("models", "deepfake,genai");
  form.set("media", new Blob([new Uint8Array(input.image.bytes)], { type: input.image.mimeType }), `image.${input.image.mimeType.split("/")[1]}`);

  let response: Response;
  try {
    response = await (options.fetchImpl ?? fetch)(SIGHTENGINE_ENDPOINT, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return {
      result: unavailableDeepfake({ mediaIndex: input.mediaIndex, mediaKey: input.mediaKey, processing, fetchedAt: now().toISOString(), cacheHit: false, limitation: "sightengine_network_error" }),
      httpStatus: null,
      requestId: null,
      usageUnits: null,
      errorCode: "sightengine_network_error",
    };
  }

  let payload: unknown;
  try { payload = await readJson(response); }
  catch (error) {
    const providerError = error instanceof MediaProviderError ? error : new MediaProviderError({ code: "sightengine_response_invalid", httpStatus: response.status });
    return {
      result: unavailableDeepfake({ mediaIndex: input.mediaIndex, mediaKey: input.mediaKey, processing, fetchedAt: now().toISOString(), cacheHit: false, limitation: providerError.code }),
      httpStatus: response.status,
      requestId: null,
      usageUnits: null,
      errorCode: providerError.code,
    };
  }
  const metadata = requestMetadata(payload);
  if (!response.ok || (typeof object(payload).status === "string" && object(payload).status !== "success")) {
    const code = !response.ok ? `sightengine_http_${response.status}` : "sightengine_provider_error";
    return {
      result: unavailableDeepfake({ mediaIndex: input.mediaIndex, mediaKey: input.mediaKey, processing, fetchedAt: metadata.fetchedAt ?? now().toISOString(), cacheHit: false, limitation: code, requestId: metadata.id, operations: metadata.operations, provider: "sightengine" }),
      httpStatus: response.status,
      requestId: metadata.id,
      usageUnits: metadata.operations,
      errorCode: code,
    };
  }

  const type = object(object(payload).type);
  const deepfakeScore = validScore(type.deepfake);
  const aiGeneratedScore = validScore(type.ai_generated);
  const both = deepfakeScore !== null && aiGeneratedScore !== null;
  const result: DeepfakeAssessment = {
    version: 1,
    status: both ? "assessment_available" : deepfakeScore !== null || aiGeneratedScore !== null ? "partial" : "unavailable",
    mediaIndex: input.mediaIndex,
    mediaKey: input.mediaKey,
    models: {
      deepfake: { status: deepfakeScore === null ? "unavailable" : "available", score: deepfakeScore },
      aiGenerated: { status: aiGeneratedScore === null ? "unavailable" : "available", score: aiGeneratedScore },
    },
    provider: "sightengine",
    modelSet: ["deepfake", "genai"],
    requestId: metadata.id,
    operations: metadata.operations,
    processing,
    fetchedAt: metadata.fetchedAt ?? now().toISOString(),
    cacheHit: false,
    limitations: [
      "model_scores_are_signals_not_authenticity_proof",
      ...(metadata.operations === null ? ["provider_operation_count_unavailable"] : []),
      ...(deepfakeScore === null ? ["deepfake_model_result_unavailable"] : []),
      ...(aiGeneratedScore === null ? ["ai_generated_model_result_unavailable"] : []),
    ],
  };
  return { result, httpStatus: response.status, requestId: metadata.id, usageUnits: metadata.operations, errorCode: both ? null : "sightengine_model_result_partial" };
}

function safeWebUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if ([...url.searchParams.keys()].some((key) => /^(api_?key|api_?secret|token|access_token|signature|sig)$/i.test(key))) return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|ref$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch { return null; }
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 1000) : null;
}

function positiveInteger(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(number) && number > 0 ? number : null;
}

function parseProviderDate(value: unknown): { date: string | null; label: string | null; quality: "provider_index" | "unknown" } {
  if (typeof value !== "string" || !value.trim()) return { date: null, label: null, quality: "unknown" };
  const parsed = Date.parse(value);
  return {
    date: Number.isFinite(parsed) ? new Date(parsed).toISOString() : null,
    label: value.slice(0, 120),
    quality: "provider_index",
  };
}

function makeLensMatch(entry: unknown, matchKind: ImageReuseMatch["matchKind"], fallbackPosition: number): ImageReuseMatch | null {
  const item = object(entry);
  const pageUrl = safeWebUrl(item.link ?? item.url);
  if (!pageUrl) return null;
  const imageUrl = safeWebUrl(item.original ?? item.image);
  const thumbnailUrl = safeWebUrl(item.thumbnail);
  const domain = new URL(pageUrl).hostname.toLowerCase().replace(/^www\./, "");
  const date = parseProviderDate(item.date ?? item.published_at);
  const exactFlag = typeof item.exact_match === "boolean" ? item.exact_match : matchKind === "provider_exact_match" ? true : null;
  const identity = `${pageUrl}\n${imageUrl ?? ""}`;
  return {
    id: `lens-${createHash("sha256").update(identity).digest("hex").slice(0, 24)}`,
    matchKind,
    title: stringOrNull(item.title),
    pageUrl,
    imageUrl,
    thumbnailUrl,
    domain,
    source: stringOrNull(item.source),
    observedDate: date.date,
    providerDateLabel: date.label,
    dateQuality: date.quality,
    position: positiveInteger(item.position) ?? fallbackPosition,
    width: positiveInteger(item.image_width ?? item.width),
    height: positiveInteger(item.image_height ?? item.height),
    exactMatchProviderFlag: exactFlag,
    provenance: "serpapi_google_lens",
  };
}

function searchMetadata(payload: unknown): { id: string | null } {
  const metadata = object(object(payload).search_metadata);
  return { id: typeof metadata.id === "string" ? metadata.id.slice(0, 256) : null };
}

function parseGoogleLensResponse(input: {
  mediaIndex: number;
  mediaKey: string | null;
}, payload: unknown, now: () => Date, httpStatus = 200): ProviderResult<ImageReuseAssessment> {
  const search = searchMetadata(payload);
  if (typeof object(payload).error === "string") {
    const result = unavailableLens(input.mediaIndex, input.mediaKey, "serpapi_provider_error", now, null);
    result.result.searchId = search.id;
    return { ...result, requestId: search.id };
  }

  const exactMatches = Array.isArray(object(payload).exact_matches) ? object(payload).exact_matches as unknown[] : [];
  const visualMatches = Array.isArray(object(payload).visual_matches) ? object(payload).visual_matches as unknown[] : [];
  const entries = [
    ...exactMatches.map((item, index) => makeLensMatch(item, "provider_exact_match", index + 1)),
    ...visualMatches.map((item, index) => {
      const isExact = object(item).exact_match === true;
      return makeLensMatch(item, isExact ? "provider_exact_match" : "visual_match", index + 1);
    }),
  ].filter((item): item is ImageReuseMatch => item !== null);
  const deduped = new Map<string, ImageReuseMatch>();
  for (const match of entries) {
    const key = `${match.pageUrl}\n${match.imageUrl ?? ""}`;
    const previous = deduped.get(key);
    if (!previous || (previous.matchKind !== "provider_exact_match" && match.matchKind === "provider_exact_match")) deduped.set(key, match);
  }
  const matches = [...deduped.values()].slice(0, 30);
  const result: ImageReuseAssessment = {
    version: 1,
    status: matches.length ? "matches_found" : "no_matches_found",
    mediaIndex: input.mediaIndex,
    mediaKey: input.mediaKey,
    matches,
    searchId: search.id,
    provider: "serpapi_google_lens",
    searches: 1,
    cacheHit: false,
    fetchedAt: now().toISOString(),
    coverageNote: matches.length
      ? "Matches are results indexed by Google Lens; a match does not establish original authorship or creation date."
      : "No matches were returned in this provider's indexed coverage; this does not establish that the image was never published.",
    limitations: [
      "provider_index_coverage_is_incomplete",
      ...(matches.some((match) => match.dateQuality === "provider_index") ? ["provider_index_dates_are_not_proof_of_original_creation"] : []),
    ],
  };
  return { result, httpStatus, requestId: search.id, usageUnits: 1, errorCode: null };
}

function unavailableLens(
  mediaIndex: number,
  mediaKey: string | null,
  code: string,
  now: () => Date,
  httpStatus: number | null = null,
): ProviderResult<ImageReuseAssessment> {
  return {
    result: {
      version: 1,
      status: "unavailable",
      mediaIndex,
      mediaKey,
      matches: [],
      searchId: null,
      provider: null,
      searches: 0,
      cacheHit: false,
      fetchedAt: now().toISOString(),
      coverageNote: "No reverse-image result is available for this image.",
      limitations: [code],
    },
    httpStatus,
    requestId: null,
    usageUnits: 0,
    errorCode: code,
  };
}

export type UploadedLensProviderResult = ProviderResult<ImageReuseAssessment> & {
  imageUploads: number;
  lensRequests: number;
};

/** Uploads in-memory bytes to SerpApi's short-lived Image API, then searches by image_id. */
export async function searchUploadedImageWithGoogleLens(input: {
  image: FetchedImage;
  mediaIndex: number;
  mediaKey: string | null;
  apiKey: string;
}, options: ProviderOptions = {}): Promise<UploadedLensProviderResult> {
  const now = options.now ?? (() => new Date());
  const unavailable = (code: string, status: number | null = null, imageUploads = 0, lensRequests = 0, searches: number | null = 0): UploadedLensProviderResult => {
    const base = unavailableLens(input.mediaIndex, input.mediaKey, code, now, status);
    return {
      ...base,
      result: { ...base.result, searches },
      usageUnits: searches,
      imageUploads,
      lensRequests,
    };
  };
  if (!input.apiKey.trim()) return unavailable("serpapi_key_missing");
  if (input.image.byteLength > MAX_SERPAPI_UPLOAD_BYTES) return unavailable("serpapi_upload_too_large");

  const uploadForm = new FormData();
  uploadForm.set("api_key", input.apiKey);
  uploadForm.set("image", new Blob([new Uint8Array(input.image.bytes)], { type: input.image.mimeType }), `image.${input.image.mimeType.split("/")[1]}`);
  let uploadResponse: Response;
  try {
    uploadResponse = await (options.fetchImpl ?? fetch)(SERPAPI_IMAGE_ENDPOINT, {
      method: "POST",
      body: uploadForm,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return unavailable("serpapi_upload_network_error", null, 1, 0);
  }
  let uploadPayload: unknown;
  try { uploadPayload = await readJson(uploadResponse); }
  catch {
    return unavailable("serpapi_upload_response_invalid", uploadResponse.status, 1, 0);
  }
  const imageIdValue = object(uploadPayload).image_id;
  if (!uploadResponse.ok || typeof imageIdValue !== "string" || !/^[A-Za-z0-9_-]{8,256}$/.test(imageIdValue)) {
    return unavailable(!uploadResponse.ok ? `serpapi_upload_http_${uploadResponse.status}` : "serpapi_upload_failed", uploadResponse.status, 1, 0);
  }

  const requestUrl = new URL(SERPAPI_ENDPOINT);
  requestUrl.searchParams.set("engine", "google_lens");
  requestUrl.searchParams.set("image_id", imageIdValue);
  requestUrl.searchParams.set("type", "all");
  requestUrl.searchParams.set("api_key", input.apiKey);
  let searchResponse: Response;
  try {
    searchResponse = await (options.fetchImpl ?? fetch)(requestUrl, { method: "GET", signal: AbortSignal.timeout(30_000) });
  } catch {
    return unavailable("serpapi_network_error", null, 1, 1, null);
  }
  let searchPayload: unknown;
  try { searchPayload = await readJson(searchResponse); }
  catch {
    return unavailable("serpapi_response_invalid", searchResponse.status, 1, 1, null);
  }
  if (!searchResponse.ok) return unavailable(`serpapi_http_${searchResponse.status}`, searchResponse.status, 1, 1, null);
  const parsed = parseGoogleLensResponse(input, searchPayload, now, searchResponse.status);
  if (parsed.errorCode) {
    return {
      ...parsed,
      result: { ...parsed.result, searches: null },
      usageUnits: null,
      imageUploads: 1,
      lensRequests: 1,
    };
  }
  return { ...parsed, imageUploads: 1, lensRequests: 1 };
}

export async function searchGoogleLens(input: {
  mediaUrl: string;
  mediaIndex: number;
  mediaKey: string | null;
  apiKey: string;
}, options: ProviderOptions = {}): Promise<ProviderResult<ImageReuseAssessment>> {
  const now = options.now ?? (() => new Date());
  const unavailable = (code: string, status: number | null = null, usageUnits: number | null = 0): ProviderResult<ImageReuseAssessment> => ({
    result: {
      version: 1,
      status: "unavailable",
      mediaIndex: input.mediaIndex,
      mediaKey: input.mediaKey,
      matches: [],
      searchId: null,
      provider: null,
      searches: usageUnits,
      cacheHit: false,
      fetchedAt: now().toISOString(),
      coverageNote: "No reverse-image result is available for this image.",
      limitations: [code],
    },
    httpStatus: status,
    requestId: null,
    usageUnits,
    errorCode: code,
  });

  const imageUrl = safeWebUrl(input.mediaUrl);
  if (!imageUrl || new URL(imageUrl).hostname.toLowerCase() !== "pbs.twimg.com") return unavailable("media_host_not_allowed");
  if (!input.apiKey.trim()) return unavailable("serpapi_key_missing");

  const requestUrl = new URL(SERPAPI_ENDPOINT);
  requestUrl.searchParams.set("engine", "google_lens");
  requestUrl.searchParams.set("url", imageUrl);
  requestUrl.searchParams.set("type", "all");
  requestUrl.searchParams.set("api_key", input.apiKey);

  let response: Response;
  try {
    response = await (options.fetchImpl ?? fetch)(requestUrl, { method: "GET", signal: AbortSignal.timeout(30_000) });
  } catch {
    return unavailable("serpapi_network_error", null, null);
  }
  let payload: unknown;
  try { payload = await readJson(response); }
  catch {
    return unavailable("serpapi_response_invalid", response.status, null);
  }
  const search = searchMetadata(payload);
  if (!response.ok || typeof object(payload).error === "string") {
    const code = !response.ok ? `serpapi_http_${response.status}` : "serpapi_provider_error";
    return {
      ...unavailable(code, response.status, null),
      result: {
        ...unavailable(code, response.status).result,
        searchId: search.id,
      },
      requestId: search.id,
    };
  }

  return parseGoogleLensResponse(input, payload, now, response.status);
}
