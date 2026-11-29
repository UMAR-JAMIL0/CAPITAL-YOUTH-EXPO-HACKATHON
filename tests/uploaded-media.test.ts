import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ id: "00000000-0000-4000-8000-000000000002" as string | null }));
const history = vi.hoisted(() => ({ cached: null as any, writes: 0 }));
const run = vi.hoisted(() => vi.fn(async (image: any) => ({
  version: 1,
  source: "direct_upload",
  processing: { sha256: image.sha256, mimeType: image.mimeType, byteLength: image.byteLength, width: image.width, height: image.height },
  deepfake: { version: 1, status: "unavailable", mediaIndex: 0, mediaKey: null, models: { deepfake: { status: "unavailable", score: null }, aiGenerated: { status: "unavailable", score: null } }, provider: null, modelSet: ["deepfake", "genai"], requestId: null, operations: null, processing: { sha256: image.sha256, mimeType: image.mimeType, byteLength: image.byteLength, width: image.width, height: image.height }, fetchedAt: null, cacheHit: false, limitations: [] },
  imageReuse: { version: 1, status: "unavailable", mediaIndex: 0, mediaKey: null, matches: [], searchId: null, provider: null, searches: 0, cacheHit: false, fetchedAt: null, coverageNote: "No reverse-image result is available for this image.", limitations: [] },
  providerUsage: { serpapi: { requests: 0, searches: 0, cacheHit: false, errorCode: null }, sightengine: { requests: 0, operations: 0, cacheHit: false, errorCode: null } },
})));
vi.mock("../lib/server/session.ts", () => ({
  readSessionIdFromCookieHeader: vi.fn(() => session.id),
  resolveAnalysisSession: vi.fn((cookieValue: string | null) => cookieValue
    ? { sessionId: cookieValue, isNew: false, cookie: null }
    : { sessionId: "00000000-0000-4000-8000-000000000003", isNew: true, cookie: { name: "analysis_session_id", value: "00000000-0000-4000-8000-000000000003", options: { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 3600 } } }),
}));
vi.mock("../lib/analysis/media/run-uploaded-media-assessment.ts", () => ({ runUploadedMediaAssessment: run }));
vi.mock("../lib/repositories/uploaded-media-history.ts", () => ({
  getUploadedMediaHistoryByHash: vi.fn(async () => history.cached),
  saveUploadedMediaHistory: vi.fn(async (result: any) => {
    history.writes += 1;
    history.cached = { id: "00000000-0000-4000-8000-000000000004", sha256: result.processing.sha256, mimeType: result.processing.mimeType, byteLength: result.processing.byteLength, width: result.processing.width, height: result.processing.height, result, savedAt: "2026-11-29T10:00:00.000Z" };
    return history.cached;
  }),
}));

import { POST } from "../app/api/media/analyze/route.ts";
import { validateImageBytes } from "../lib/server/media-fetcher.ts";
import { searchUploadedImageWithGoogleLens } from "../lib/server/media-providers.ts";

const photoBytes = readFileSync(resolve(process.cwd(), "public/brand/world-map-ivory.jpg"));
const image = validateImageBytes(photoBytes, "image/jpeg");

function uploadRequest(bytes = photoBytes): Request {
  const body = new FormData();
  body.append("image", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), "photo.jpg");
  return new Request("https://local.test/api/media/analyze", {
    method: "POST",
    headers: { cookie: "analysis_session_id=00000000-0000-4000-8000-000000000002", origin: "https://local.test" },
    body,
  });
}

describe("direct image upload analysis", () => {
  beforeEach(() => {
    session.id = "00000000-0000-4000-8000-000000000002";
    run.mockClear();
    history.cached = null;
    history.writes = 0;
  });

  it("validates a real bundled JPEG and derives a stable content hash", () => {
    expect(image.mimeType).toBe("image/jpeg");
    expect(image.byteLength).toBe(photoBytes.length);
    expect(image.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(image.width).toBeGreaterThan(0);
    expect(image.height).toBeGreaterThan(0);
    expect(() => validateImageBytes(photoBytes, "image/png")).toThrow("media_mime_type_invalid");
  });

  it("initializes a session for a fresh visitor, requires same-origin multipart upload, and validates bytes", async () => {
    session.id = null;
    const freshVisitorResponse = await POST(uploadRequest());
    expect(freshVisitorResponse.status).toBe(200);
    expect(freshVisitorResponse.headers.get("set-cookie")).toContain("analysis_session_id=");
    expect(run).toHaveBeenCalledTimes(1);

    session.id = "00000000-0000-4000-8000-000000000002";
    history.cached = null;
    history.writes = 0;
    run.mockClear();
    const request = uploadRequest();
    const crossOrigin = new Request(request.url, {
      method: "POST",
      headers: { cookie: "analysis_session_id=00000000-0000-4000-8000-000000000002", origin: "https://attacker.test", "content-type": request.headers.get("content-type")! },
      body: await request.arrayBuffer(),
    });
    expect((await POST(crossOrigin)).status).toBe(403);
    expect(run).not.toHaveBeenCalled();

    const response = await POST(uploadRequest());
    expect(response.status).toBe(200);
    expect(run).toHaveBeenCalledTimes(1);
    const payload = await response.json();
    expect(payload.source).toBe("direct_upload");
    expect(payload.historySaved).toBe(true);
    expect(payload.sharedCacheHit).toBe(false);
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ sha256: image.sha256 }));
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("reuses a shared exact-image result without running provider analysis again", async () => {
    const firstResponse = await POST(uploadRequest());
    expect(firstResponse.status).toBe(200);
    expect(run).toHaveBeenCalledTimes(1);
    expect(history.writes).toBe(1);

    const secondResponse = await POST(uploadRequest());
    const payload = await secondResponse.json();
    expect(secondResponse.status).toBe(200);
    expect(payload.sharedCacheHit).toBe(true);
    expect(payload.historySaved).toBe(true);
    expect(payload.id).toBe("00000000-0000-4000-8000-000000000004");
    expect(run).toHaveBeenCalledTimes(1);
    expect(history.writes).toBe(1);
  });

  it("sends uploaded bytes through SerpApi's documented upload-id Lens flow", async () => {
    const calls: Array<{ url: string; method: string; body?: FormData }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? "GET", body: init?.body as FormData | undefined });
      if (url === "https://serpapi.com/image") {
        const form = init?.body as FormData;
        expect(form.get("api_key")).toBe("test-key");
        expect(form.get("image")).toBeInstanceOf(Blob);
        return new Response(JSON.stringify({ message: "Image uploaded successfully.", image_id: "image12345" }), { status: 200 });
      }
      const params = new URL(url).searchParams;
      expect(params.get("engine")).toBe("google_lens");
      expect(params.get("image_id")).toBe("image12345");
      expect(params.get("type")).toBe("all");
      expect(params.get("api_key")).toBe("test-key");
      return new Response(JSON.stringify({
        search_metadata: { id: "lens-test" },
        exact_matches: [{ title: "Earlier indexed page", link: "https://archive.example/photo", source: "Archive", date: "2022-03-04", position: 1 }],
        visual_matches: [],
      }), { status: 200 });
    });

    const result = await searchUploadedImageWithGoogleLens({ image, mediaIndex: 0, mediaKey: null, apiKey: "test-key" }, { fetchImpl: fetchImpl as typeof fetch, now: () => new Date("2026-11-28T10:00:00.000Z") });
    expect(calls.map((call) => call.method)).toEqual(["POST", "GET"]);
    expect(result.result.status).toBe("matches_found");
    expect(result.result.matches[0]).toMatchObject({ matchKind: "provider_exact_match", domain: "archive.example", dateQuality: "provider_index" });
    expect(result.imageUploads).toBe(1);
    expect(result.lensRequests).toBe(1);
    expect(result.usageUnits).toBe(1);
    expect(JSON.stringify(result)).not.toContain("image12345");
    expect(JSON.stringify(result)).not.toContain("test-key");
  });

});
