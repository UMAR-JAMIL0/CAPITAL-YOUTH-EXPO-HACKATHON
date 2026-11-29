import "server-only";

import { createHash } from "node:crypto";
import {
  deepfakeAssessmentSchema,
  imageReuseAssessmentSchema,
  mediaAssessmentRunSchema,
  mediaDescriptorSchema,
  type DeepfakeAssessment,
  type ImageReuseAssessment,
  type ImageReuseMatch,
  type MediaAssessmentRun,
  type MediaProcessingMetadata,
} from "../../contracts/media-assessment.ts";
import type { NormalizedPostResult } from "../../contracts/source.ts";
import { getReportDetailsForSession, updateAnalysisResult } from "../../repositories/reports.ts";
import { getFreshSourceCache } from "../../repositories/source-cache.ts";
import {
  getFreshMediaAssessmentRun,
  getSavedMediaAssessmentRun,
  listExactImageReuseRuns,
  putMediaAssessmentRun,
  type MediaAssessmentRunRecord,
} from "../../repositories/media-assessment-runs.ts";
import { getServerEnv } from "../../server/env.ts";
import { fetchNormalizedImage, validateNormalizedImageUrl, type FetchedImage } from "../../server/media-fetcher.ts";
import { assessWithSightengine, searchGoogleLens } from "../../server/media-providers.ts";

export type MediaAssessmentOptions =
  | { action: "cached"; mediaIndex: number }
  | { action: "refresh"; mediaIndex: number };

type ProviderCache = {
  deepfake: MediaAssessmentRunRecord | null;
  imageReuse: MediaAssessmentRunRecord | null;
};

type Dependencies = {
  now?: () => Date;
  getCache?: typeof getFreshMediaAssessmentRun;
  getSavedCache?: typeof getSavedMediaAssessmentRun;
  putCache?: typeof putMediaAssessmentRun;
  findExactFiles?: typeof listExactImageReuseRuns;
  downloadImage?: typeof fetchNormalizedImage;
  analyzeDeepfake?: typeof assessWithSightengine;
  searchImage?: typeof searchGoogleLens;
  getEnv?: typeof getServerEnv;
};

const SUCCESS_TTL_MS = 24 * 60 * 60 * 1000;
const ERROR_TTL_MS = 5 * 60 * 1000;

function cacheKey(input: { reportId: string; mediaIndex: number; mediaKey: string | null; mediaUrl: string; provider: "sightengine" | "serpapi"; operation: string }): string {
  const digest = createHash("sha256").update(JSON.stringify({
    reportId: input.reportId,
    mediaIndex: input.mediaIndex,
    mediaKey: input.mediaKey,
    urlDigest: createHash("sha256").update(input.mediaUrl).digest("hex"),
    provider: input.provider,
    operation: input.operation,
    settingsVersion: 1,
  })).digest("hex");
  return `media:${digest}`;
}

function emptyProcessing(): MediaProcessingMetadata {
  return { sha256: null, mimeType: null, byteLength: null, width: null, height: null };
}

function unavailableDeepfake(mediaIndex: number, mediaKey: string | null, limitation: string, processing = emptyProcessing()): DeepfakeAssessment {
  return deepfakeAssessmentSchema.parse({
    version: 1,
    status: "unavailable",
    mediaIndex,
    mediaKey,
    models: {
      deepfake: { status: "unavailable", score: null },
      aiGenerated: { status: "unavailable", score: null },
    },
    provider: null,
    modelSet: ["deepfake", "genai"],
    requestId: null,
    operations: null,
    processing,
    fetchedAt: null,
    cacheHit: false,
    limitations: [limitation],
  });
}

function unavailableImageReuse(mediaIndex: number, mediaKey: string | null, limitation: string): ImageReuseAssessment {
  return imageReuseAssessmentSchema.parse({
    version: 1,
    status: "unavailable",
    mediaIndex,
    mediaKey,
    matches: [],
    searchId: null,
    provider: null,
    searches: 0,
    cacheHit: false,
    fetchedAt: null,
    coverageNote: "Reverse-image search was unavailable for this image.",
    limitations: [limitation],
  });
}

function unsupportedDeepfake(mediaIndex: number, mediaKey: string | null): DeepfakeAssessment {
  return deepfakeAssessmentSchema.parse({
    ...unavailableDeepfake(mediaIndex, mediaKey, "photo_media_required"),
    status: "unsupported_media",
  });
}

function unsupportedImageReuse(mediaIndex: number, mediaKey: string | null): ImageReuseAssessment {
  return imageReuseAssessmentSchema.parse({
    ...unavailableImageReuse(mediaIndex, mediaKey, "photo_media_required"),
    status: "unsupported_media",
  });
}

function cachedResult<T>(record: MediaAssessmentRunRecord | null, parser: { parse(value: unknown): T }): T | null {
  if (!record) return null;
  const parsed = parser.parse(record.result) as T & { cacheHit?: boolean };
  return { ...parsed, cacheHit: true };
}

function providerCacheFor(media: { reportId: string; mediaIndex: number; mediaKey: string | null; url: string }) {
  return {
    sightengineKey: cacheKey({ reportId: media.reportId, mediaIndex: media.mediaIndex, mediaKey: media.mediaKey, mediaUrl: media.url, provider: "sightengine", operation: "deepfake,genai" }),
    serpapiKey: cacheKey({ reportId: media.reportId, mediaIndex: media.mediaIndex, mediaKey: media.mediaKey, mediaUrl: media.url, provider: "serpapi", operation: "google_lens:type=all" }),
  };
}

async function readProviderCache(
  keys: ReturnType<typeof providerCacheFor>,
  getCache: typeof getFreshMediaAssessmentRun,
): Promise<ProviderCache> {
  const [deepfake, imageReuse] = await Promise.all([
    getCache(keys.sightengineKey),
    getCache(keys.serpapiKey),
  ]);
  return {
    deepfake: deepfake?.provider === "sightengine" && deepfake.operation === "deepfake_assessment" ? deepfake : null,
    imageReuse: imageReuse?.provider === "serpapi" && imageReuse.operation === "image_reuse_search" ? imageReuse : null,
  };
}

function localHashMatches(records: MediaAssessmentRunRecord[], mediaIndex: number, sha256: string, pageUrl: string): ImageReuseMatch[] {
  const unique = new Map<number, MediaAssessmentRunRecord>();
  for (const record of records) if (record.contentHash === sha256 && record.mediaIndex !== mediaIndex && !unique.has(record.mediaIndex)) unique.set(record.mediaIndex, record);
  return [...unique.values()].map((record) => ({
    id: `local-sha256-${sha256}-${record.mediaIndex}`,
    matchKind: "exact_file_match",
    title: "The same image file was selected elsewhere in this report",
    pageUrl,
    imageUrl: null,
    thumbnailUrl: null,
    domain: "x.com",
    source: "Local SHA-256 comparison",
    observedDate: null,
    providerDateLabel: null,
    dateQuality: "unknown",
    position: null,
    width: null,
    height: null,
    exactMatchProviderFlag: null,
    provenance: "local_sha256",
  }));
}

async function persistFeatureResults(reportId: string, run: MediaAssessmentRun): Promise<void> {
  const deepfake = run.deepfake;
  const imageReuse = run.imageReuse;
  const deepfakeAvailable = deepfake.status === "assessment_available" || deepfake.status === "partial";
  const imageReuseAvailable = imageReuse.status === "matches_found" || imageReuse.status === "no_matches_found";
  await updateAnalysisResult(reportId, "deepfake", {
    status: deepfakeAvailable ? "completed" : "unavailable",
    score: null,
    confidence: null,
    label: deepfake.status,
    summary: deepfakeAvailable ? "Sightengine model signals are available for the selected image." : "No manipulation assessment is available for the selected image.",
    signals: [deepfake.models.deepfake, deepfake.models.aiGenerated],
    evidence: [],
    visualPayload: { ...deepfake, sharedRun: run },
    limitations: deepfake.limitations,
    errorCode: deepfakeAvailable ? null : deepfake.limitations[0] ?? "media_assessment_unavailable",
  });
  await updateAnalysisResult(reportId, "image_reuse", {
    status: imageReuseAvailable ? "completed" : "unavailable",
    score: null,
    confidence: null,
    label: imageReuse.status,
    summary: imageReuse.status === "matches_found"
      ? `${imageReuse.matches.length} image match(es) found in available indexed sources.`
      : imageReuse.status === "no_matches_found"
        ? "No matches were returned in this provider's indexed coverage."
        : "No reverse-image result is available for the selected image.",
    signals: imageReuse.matches,
    evidence: imageReuse.matches,
    visualPayload: { ...imageReuse, sharedRun: run },
    limitations: imageReuse.limitations,
    errorCode: imageReuseAvailable ? null : imageReuse.limitations[0] ?? "image_reuse_unavailable",
  });
}

async function getSourcePost(report: { sourceMeta: Record<string, unknown>; inputType: string }, getCache: typeof getFreshSourceCache): Promise<{ cacheKey: string; normalized: NormalizedPostResult }> {
  const key = report.sourceMeta.cacheKey;
  if (typeof key !== "string" || !key) throw new Error("media_source_cache_key_missing");
  const cached = await getCache(key);
  if (!cached) throw new Error("media_source_cache_unavailable");
  if (!("post" in cached.normalizedResult)) throw new Error("media_post_input_required");
  return { cacheKey: key, normalized: cached.normalizedResult };
}

export async function runMediaAssessmentForReport(
  reportId: string,
  sessionId: string,
  options: MediaAssessmentOptions,
  dependencies: Dependencies = {},
): Promise<MediaAssessmentRun | null> {
  const report = await getReportDetailsForSession(reportId, sessionId);
  if (!report) return null;
  if (report.inputType !== "post") throw new Error("media_post_input_required");

  const getCache = dependencies.getCache ?? getFreshMediaAssessmentRun;
  const putCache = dependencies.putCache ?? putMediaAssessmentRun;
  const now = dependencies.now ?? (() => new Date());
  const source = await getSourcePost(report, getFreshSourceCache);
  const rawMedia = source.normalized.post.media[options.mediaIndex];
  if (!rawMedia) throw new Error("media_not_found");
  const media = mediaDescriptorSchema.parse({
    mediaIndex: options.mediaIndex,
    mediaKey: rawMedia.mediaKey,
    type: rawMedia.type,
    url: rawMedia.url,
    previewImageUrl: rawMedia.previewImageUrl,
    width: rawMedia.width,
    height: rawMedia.height,
    altText: rawMedia.altText,
  });
  let deepfake: DeepfakeAssessment = unavailableDeepfake(media.mediaIndex, media.mediaKey, "assessment_not_run");
  let imageReuse: ImageReuseAssessment = unavailableImageReuse(media.mediaIndex, media.mediaKey, "search_not_run");
  let processing = emptyProcessing();
  const usage: MediaAssessmentRun["providerUsage"] = {
    serpapi: { requests: 0, searches: 0, cacheHit: false, errorCode: null as string | null },
    sightengine: { requests: 0, operations: null as number | null, cacheHit: false, errorCode: null as string | null },
  };

  if (media.type !== "photo") {
    deepfake = unsupportedDeepfake(media.mediaIndex, media.mediaKey);
    imageReuse = unsupportedImageReuse(media.mediaIndex, media.mediaKey);
  } else if (!media.url) {
    deepfake = unavailableDeepfake(media.mediaIndex, media.mediaKey, "media_url_missing");
    imageReuse = unavailableImageReuse(media.mediaIndex, media.mediaKey, "media_url_missing");
  } else {
    let validatedUrl: URL;
    try { validatedUrl = validateNormalizedImageUrl(media.url); }
    catch (error) {
      const code = error instanceof Error ? error.message : "media_host_not_allowed";
      deepfake = unavailableDeepfake(media.mediaIndex, media.mediaKey, code);
      imageReuse = unavailableImageReuse(media.mediaIndex, media.mediaKey, code);
      const run = mediaAssessmentRunSchema.parse({ reportId, media, processing, deepfake, imageReuse, providerUsage: usage, sourceCacheKey: source.cacheKey });
      await persistFeatureResults(reportId, run);
      return run;
    }

    const keys = providerCacheFor({ reportId, mediaIndex: media.mediaIndex, mediaKey: media.mediaKey, url: validatedUrl.toString() });
    const cache = options.action === "cached"
      ? await readProviderCache(keys, dependencies.getSavedCache ?? getSavedMediaAssessmentRun)
      : await readProviderCache(keys, getCache);
    const savedDeepfake = cachedResult(cache.deepfake, deepfakeAssessmentSchema);
    const savedImageReuse = cachedResult(cache.imageReuse, imageReuseAssessmentSchema);
    if (savedDeepfake) {
      deepfake = savedDeepfake;
      processing = savedDeepfake.processing;
      usage.sightengine.cacheHit = true;
      usage.sightengine.operations = 0;
    } else if (options.action === "cached") {
      deepfake = unavailableDeepfake(media.mediaIndex, media.mediaKey, "no_cached_sightengine_assessment");
    } else {
      const env = (dependencies.getEnv ?? getServerEnv)();
      if (!env.SIGHTENGINE_API_USER || !env.SIGHTENGINE_API_SECRET) {
        deepfake = unavailableDeepfake(media.mediaIndex, media.mediaKey, "sightengine_credentials_missing");
        usage.sightengine.errorCode = "sightengine_credentials_missing";
      } else {
        let image: FetchedImage | null = null;
        try {
          image = await (dependencies.downloadImage ?? fetchNormalizedImage)(validatedUrl.toString());
          processing = { sha256: image.sha256, mimeType: image.mimeType, byteLength: image.byteLength, width: image.width, height: image.height };
        } catch (error) {
          const code = error instanceof Error ? error.message : "media_fetch_failed";
          deepfake = unavailableDeepfake(media.mediaIndex, media.mediaKey, code);
          usage.sightengine.errorCode = code;
        }
        if (image) {
          const provider = await (dependencies.analyzeDeepfake ?? assessWithSightengine)({
            image,
            mediaIndex: media.mediaIndex,
            mediaKey: media.mediaKey,
            apiUser: env.SIGHTENGINE_API_USER,
            apiSecret: env.SIGHTENGINE_API_SECRET,
          }, { now });
          deepfake = provider.result;
          usage.sightengine.requests = 1;
          usage.sightengine.operations = provider.usageUnits;
          usage.sightengine.errorCode = provider.errorCode;
          await putCache({
            reportId,
            mediaIndex: media.mediaIndex,
            mediaKey: media.mediaKey,
            contentHash: image.sha256,
            provider: "sightengine",
            operation: "deepfake_assessment",
            cacheKey: keys.sightengineKey,
            result: provider.result,
            requestId: provider.requestId,
            usageUnits: provider.usageUnits,
            usageUnit: "operations",
            httpStatus: provider.httpStatus,
            errorCode: provider.errorCode,
            fetchedAt: now().toISOString(),
            expiresAt: new Date(now().getTime() + (provider.errorCode ? ERROR_TTL_MS : SUCCESS_TTL_MS)).toISOString(),
          });
        }
      }
    }

    if (savedImageReuse) {
      imageReuse = savedImageReuse;
      usage.serpapi.cacheHit = true;
    } else if (options.action === "cached") {
      imageReuse = unavailableImageReuse(media.mediaIndex, media.mediaKey, "no_cached_serpapi_search");
    } else {
      const env = (dependencies.getEnv ?? getServerEnv)();
      if (!env.SERPAPI_API_KEY) {
        imageReuse = unavailableImageReuse(media.mediaIndex, media.mediaKey, "serpapi_key_missing");
        usage.serpapi.errorCode = "serpapi_key_missing";
      } else {
        const provider = await (dependencies.searchImage ?? searchGoogleLens)({
          mediaUrl: validatedUrl.toString(),
          mediaIndex: media.mediaIndex,
          mediaKey: media.mediaKey,
          apiKey: env.SERPAPI_API_KEY,
        }, { now });
        imageReuse = provider.result;
        usage.serpapi.requests = 1;
        usage.serpapi.searches = provider.usageUnits;
        usage.serpapi.errorCode = provider.errorCode;
        await putCache({
          reportId,
          mediaIndex: media.mediaIndex,
          mediaKey: media.mediaKey,
          contentHash: processing.sha256,
          provider: "serpapi",
          operation: "image_reuse_search",
          cacheKey: keys.serpapiKey,
          result: provider.result,
          requestId: provider.requestId,
          usageUnits: provider.usageUnits,
          usageUnit: "searches",
          httpStatus: provider.httpStatus,
          errorCode: provider.errorCode,
          fetchedAt: now().toISOString(),
          expiresAt: new Date(now().getTime() + (provider.errorCode ? ERROR_TTL_MS : SUCCESS_TTL_MS)).toISOString(),
        });
      }
    }

    if (processing.sha256) {
      const existingRuns = await (dependencies.findExactFiles ?? listExactImageReuseRuns)(reportId, processing.sha256, media.mediaIndex);
      const exact = localHashMatches(existingRuns, media.mediaIndex, processing.sha256, report.canonicalUrl);
      if (exact.length) {
        const matches = [...exact, ...imageReuse.matches];
        imageReuse = imageReuseAssessmentSchema.parse({
          ...imageReuse,
          status: "matches_found",
          matches,
          coverageNote: "The exact file also appeared among selected media for this report. Public-index matches, if shown, are separately labeled.",
          limitations: [...new Set([...imageReuse.limitations, "local_exact_match_is_scoped_to_this_report"])],
        });
      }
    }
  }

  const run = mediaAssessmentRunSchema.parse({
    reportId,
    media,
    processing,
    deepfake,
    imageReuse,
    providerUsage: usage,
    sourceCacheKey: source.cacheKey,
  });
  await persistFeatureResults(reportId, run);
  return run;
}
