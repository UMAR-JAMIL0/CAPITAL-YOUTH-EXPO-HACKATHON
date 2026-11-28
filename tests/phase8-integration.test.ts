import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  report: {
    id: "00000000-0000-4000-8000-000000000001",
    inputType: "post" as const,
    canonicalUrl: "https://x.com/account/status/123",
    sourceMeta: { cacheKey: "source:post-1" },
  },
  cached: null as any,
  providerRows: new Map<string, any>(),
  featureUpdates: [] as unknown[][],
}));

vi.mock("../lib/repositories/reports.ts", () => ({
  getReportDetailsForSession: vi.fn(async () => state.report),
  updateAnalysisResult: vi.fn(async (...args: unknown[]) => { state.featureUpdates.push(args); }),
}));
vi.mock("../lib/repositories/source-cache.ts", () => ({
  getFreshSourceCache: vi.fn(async () => state.cached),
}));
vi.mock("../lib/repositories/media-assessment-runs.ts", () => ({
  getFreshMediaAssessmentRun: vi.fn(async (key: string) => state.providerRows.get(key) ?? null),
  getSavedMediaAssessmentRun: vi.fn(async (key: string) => state.providerRows.get(key) ?? null),
  putMediaAssessmentRun: vi.fn(async (input: any) => {
    const row = { ...input, id: `run-${state.providerRows.size + 1}` };
    state.providerRows.set(input.cacheKey, row);
    return row;
  }),
  listExactImageReuseRuns: vi.fn(async (reportId: string, hash: string, index: number) => [...state.providerRows.values()].filter((row) => row.reportId === reportId && row.contentHash === hash && row.mediaIndex !== index)),
}));

import { runMediaAssessmentForReport } from "../lib/analysis/media/run-media-assessment.ts";
import type { FetchedImage } from "../lib/server/media-fetcher.ts";
import type { AppEnv } from "../lib/server/env.ts";

const image: FetchedImage = {
  bytes: Buffer.from("mock image bytes"),
  sha256: "b".repeat(64),
  mimeType: "image/png" as const,
  byteLength: 16,
  width: 64,
  height: 64,
};

function resetState(): void {
  state.cached = {
    normalizedResult: {
      sourceMeta: { cacheKey: "source:post-1" },
      post: {
        providerId: "123",
        media: [{ mediaKey: "media-photo-1", type: "photo", url: "https://pbs.twimg.com/media/photo-1?format=jpg", previewImageUrl: "https://pbs.twimg.com/media/photo-1?format=jpg&name=small", width: 64, height: 64, durationMs: null, altText: "Flooded street" }],
      },
    },
  };
  state.providerRows = new Map();
  state.featureUpdates = [];
}

function dependencies() {
  return {
    now: () => new Date("2026-11-28T10:00:00.000Z"),
    getSavedCache: vi.fn(async (key: string) => state.providerRows.get(key) ?? null),
    downloadImage: vi.fn(async () => image),
    getEnv: vi.fn(() => ({ SIGHTENGINE_API_USER: "test-user", SIGHTENGINE_API_SECRET: "test-secret", SERPAPI_API_KEY: "test-key" }) as AppEnv),
    analyzeDeepfake: vi.fn(async ({ mediaIndex, mediaKey, image: fetched }: { mediaIndex: number; mediaKey: string | null; image: FetchedImage; apiUser: string; apiSecret: string }) => ({
      result: {
        version: 1 as const,
        status: "assessment_available" as const,
        mediaIndex,
        mediaKey,
        models: { deepfake: { status: "available" as const, score: 0.21 }, aiGenerated: { status: "available" as const, score: 0.08 } },
        provider: "sightengine" as const,
        modelSet: ["deepfake", "genai"] as ["deepfake", "genai"],
        requestId: "sight-1",
        operations: 3,
        processing: { sha256: fetched.sha256, mimeType: fetched.mimeType, byteLength: fetched.byteLength, width: fetched.width, height: fetched.height },
        fetchedAt: "2026-11-28T10:00:00.000Z",
        cacheHit: false,
        limitations: ["model_scores_are_signals_not_authenticity_proof"],
      },
      httpStatus: 200,
      requestId: "sight-1",
      usageUnits: 3,
      errorCode: null,
    })),
    searchImage: vi.fn(async ({ mediaIndex, mediaKey }: { mediaIndex: number; mediaKey: string | null; mediaUrl: string; apiKey: string }) => ({
      result: {
        version: 1 as const,
        status: "matches_found" as const,
        mediaIndex,
        mediaKey,
        matches: [{ id: "lens-match-1", matchKind: "visual_match" as const, title: "Same scene", pageUrl: "https://news.example/photo", imageUrl: null, thumbnailUrl: null, domain: "news.example", source: "News", observedDate: null, providerDateLabel: null, dateQuality: "unknown" as const, position: 1, width: null, height: null, exactMatchProviderFlag: false, provenance: "serpapi_google_lens" as const }],
        searchId: "lens-1",
        provider: "serpapi_google_lens" as const,
        searches: 1,
        cacheHit: false,
        fetchedAt: "2026-11-28T10:00:00.000Z",
        coverageNote: "Matches are results indexed by Google Lens.",
        limitations: ["provider_index_coverage_is_incomplete"],
      },
      httpStatus: 200,
      requestId: "lens-1",
      usageUnits: 1,
      errorCode: null,
    })),
  };
}

describe("Phase 8 media assessment orchestration", () => {
  beforeEach(resetState);

  it("runs one selected photo through each provider and stores provider-specific usage", async () => {
    const deps = dependencies();
    const result = await runMediaAssessmentForReport(state.report.id, "00000000-0000-4000-8000-000000000002", { action: "refresh", mediaIndex: 0 }, deps);

    expect(result?.deepfake.models.deepfake.score).toBe(0.21);
    expect(result?.deepfake.models.aiGenerated.score).toBe(0.08);
    expect(result?.imageReuse.matches[0].domain).toBe("news.example");
    expect(result?.providerUsage).toEqual({
      serpapi: { requests: 1, searches: 1, cacheHit: false, errorCode: null },
      sightengine: { requests: 1, operations: 3, cacheHit: false, errorCode: null },
    });
    expect(deps.downloadImage).toHaveBeenCalledTimes(1);
    expect(deps.analyzeDeepfake).toHaveBeenCalledTimes(1);
    expect(deps.searchImage).toHaveBeenCalledTimes(1);
    expect(state.providerRows.size).toBe(2);
    expect(state.featureUpdates.map((update) => update[1])).toEqual(["deepfake", "image_reuse"]);
  });

  it("serves fresh provider results without new requests or image downloads", async () => {
    const first = dependencies();
    await runMediaAssessmentForReport(state.report.id, "00000000-0000-4000-8000-000000000002", { action: "refresh", mediaIndex: 0 }, first);
    const second = dependencies();
    const result = await runMediaAssessmentForReport(state.report.id, "00000000-0000-4000-8000-000000000002", { action: "refresh", mediaIndex: 0 }, second);

    expect(second.downloadImage).not.toHaveBeenCalled();
    expect(second.analyzeDeepfake).not.toHaveBeenCalled();
    expect(second.searchImage).not.toHaveBeenCalled();
    expect(result?.providerUsage).toEqual({
      serpapi: { requests: 0, searches: 0, cacheHit: true, errorCode: null },
      sightengine: { requests: 0, operations: 0, cacheHit: true, errorCode: null },
    });
  });

  it("reuses only exact local SHA-256 matches without calling providers", async () => {
    const hash = image.sha256;
    const cachedDeepfake = {
      version: 1 as const,
      status: "assessment_available" as const,
      mediaIndex: 1,
      mediaKey: "media-photo-2",
      models: {
        deepfake: { status: "available" as const, score: 0.21 },
        aiGenerated: { status: "available" as const, score: 0.08 },
      },
      provider: "sightengine" as const,
      modelSet: ["deepfake", "genai"] as ["deepfake", "genai"],
      requestId: "sight-cached",
      operations: 3,
      processing: { sha256: hash, mimeType: image.mimeType, byteLength: image.byteLength, width: image.width, height: image.height },
      fetchedAt: "2026-11-28T10:00:00.000Z",
      cacheHit: false,
      limitations: ["model_scores_are_signals_not_authenticity_proof"],
    };
    const exactRun = { reportId: state.report.id, mediaIndex: 0, contentHash: hash };
    const differentFileRun = { reportId: state.report.id, mediaIndex: 2, contentHash: "c".repeat(64) };
    state.cached.normalizedResult.post.media.push({
      mediaKey: "media-photo-2",
      type: "photo",
      url: "https://pbs.twimg.com/media/photo-2?format=jpg",
      previewImageUrl: "https://pbs.twimg.com/media/photo-2?format=jpg&name=small",
      width: 64,
      height: 64,
      durationMs: null,
      altText: "Flooded street",
    });
    const deps = {
      ...dependencies(),
      getCache: vi.fn(async () => ({ provider: "sightengine", operation: "deepfake_assessment", result: cachedDeepfake }) as any),
      findExactFiles: vi.fn(async () => [exactRun, differentFileRun] as any),
      getEnv: vi.fn(() => ({ SIGHTENGINE_API_USER: "", SIGHTENGINE_API_SECRET: "", SERPAPI_API_KEY: "" }) as AppEnv),
    };

    const result = await runMediaAssessmentForReport(state.report.id, "00000000-0000-4000-8000-000000000002", { action: "refresh", mediaIndex: 1 }, deps);

    expect(result?.imageReuse.status).toBe("matches_found");
    expect(result?.imageReuse.matches).toEqual([
      expect.objectContaining({
        id: `local-sha256-${hash}-0`,
        matchKind: "exact_file_match",
        source: "Local SHA-256 comparison",
        provenance: "local_sha256",
      }),
    ]);
    expect(deps.findExactFiles).toHaveBeenCalledWith(state.report.id, hash, 1);
    expect(deps.downloadImage).not.toHaveBeenCalled();
    expect(deps.analyzeDeepfake).not.toHaveBeenCalled();
    expect(deps.searchImage).not.toHaveBeenCalled();
    expect(result?.providerUsage.serpapi.requests).toBe(0);
    expect(result?.providerUsage.sightengine.requests).toBe(0);
  });

  it("keeps cached analysis provider-free and reports unsupported media without calls", async () => {
    const deps = dependencies();
    const cached = await runMediaAssessmentForReport(state.report.id, "00000000-0000-4000-8000-000000000002", { action: "cached", mediaIndex: 0 }, deps);
    expect(cached?.deepfake.status).toBe("unavailable");
    expect(deps.getEnv).not.toHaveBeenCalled();
    expect(deps.downloadImage).not.toHaveBeenCalled();
    expect(deps.searchImage).not.toHaveBeenCalled();

    state.cached.normalizedResult.post.media[0].type = "video";
    const unsupported = await runMediaAssessmentForReport(state.report.id, "00000000-0000-4000-8000-000000000002", { action: "refresh", mediaIndex: 0 }, deps);
    expect(unsupported?.deepfake.status).toBe("unsupported_media");
    expect(unsupported?.imageReuse.status).toBe("unsupported_media");
    expect(deps.searchImage).not.toHaveBeenCalled();
  });

  it("keeps Sightengine usable when SerpApi is not configured", async () => {
    const deps = dependencies();
    deps.getEnv.mockImplementation(() => ({ SIGHTENGINE_API_USER: "test-user", SIGHTENGINE_API_SECRET: "test-secret", SERPAPI_API_KEY: "" }) as AppEnv);
    const result = await runMediaAssessmentForReport(state.report.id, "00000000-0000-4000-8000-000000000002", { action: "refresh", mediaIndex: 0 }, deps);
    expect(result?.deepfake.status).toBe("assessment_available");
    expect(result?.imageReuse.status).toBe("unavailable");
    expect(result?.providerUsage.serpapi.errorCode).toBe("serpapi_key_missing");
    expect(deps.searchImage).not.toHaveBeenCalled();
  });

  it("does not disclose a report when the session does not own it", async () => {
    const reports = await import("../lib/repositories/reports.ts");
    vi.mocked(reports.getReportDetailsForSession).mockResolvedValueOnce(null as never);
    const deps = dependencies();
    const result = await runMediaAssessmentForReport(state.report.id, "wrong-session", { action: "refresh", mediaIndex: 0 }, deps);
    expect(result).toBeNull();
    expect(deps.getEnv).not.toHaveBeenCalled();
  });
});
