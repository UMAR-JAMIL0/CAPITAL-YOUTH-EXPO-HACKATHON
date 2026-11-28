import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runUploadedMediaAssessment } from "../lib/analysis/media/run-uploaded-media-assessment.ts";
import { validateImageBytes, type FetchedImage } from "../lib/server/media-fetcher.ts";
import { assessWithSightengine, searchUploadedImageWithGoogleLens } from "../lib/server/media-providers.ts";
import type { AppEnv } from "../lib/server/env.ts";

const bytes = readFileSync(resolve(process.cwd(), "public/brand/world-map-ivory.jpg"));
const image = validateImageBytes(bytes, "image/jpeg");

describe("uploaded media orchestration", () => {
  it("runs both independent checks and preserves provider usage and failure states", async () => {
    const sightengine = vi.fn(async ({ image: inputImage }: { image: FetchedImage }) => ({
      result: {
        version: 1 as const, status: "assessment_available" as const, mediaIndex: 0, mediaKey: null,
        models: { deepfake: { status: "available" as const, score: 0.12 }, aiGenerated: { status: "available" as const, score: 0.22 } },
        provider: "sightengine" as const, modelSet: ["deepfake", "genai"] as ["deepfake", "genai"], requestId: "sight-test", operations: 2,
        processing: { sha256: inputImage.sha256, mimeType: inputImage.mimeType, byteLength: inputImage.byteLength, width: inputImage.width, height: inputImage.height },
        fetchedAt: "2026-11-28T10:00:00.000Z", cacheHit: false, limitations: ["model_scores_are_signals_not_authenticity_proof"],
      }, httpStatus: 200, requestId: "sight-test", usageUnits: 2, errorCode: null,
    }));
    const lens = vi.fn(async () => ({
      result: {
        version: 1 as const, status: "unavailable" as const, mediaIndex: 0, mediaKey: null, matches: [], searchId: null,
        provider: null, searches: null, cacheHit: false, fetchedAt: "2026-11-28T10:00:00.000Z",
        coverageNote: "No reverse-image result is available for this image.", limitations: ["serpapi_http_429"],
      }, httpStatus: 429, requestId: null, usageUnits: null, errorCode: "serpapi_http_429", imageUploads: 1, lensRequests: 1,
    }));
    const env = () => ({ SIGHTENGINE_API_USER: "test-user", SIGHTENGINE_API_SECRET: "test-secret", SERPAPI_API_KEY: "test-key" }) as AppEnv;
    const result = await runUploadedMediaAssessment(image, {
      getEnv: env,
      assessDeepfake: sightengine as unknown as typeof assessWithSightengine,
      searchImage: lens as unknown as typeof searchUploadedImageWithGoogleLens,
    });

    expect(sightengine).toHaveBeenCalledTimes(1);
    expect(lens).toHaveBeenCalledTimes(1);
    expect(result.deepfake.models.deepfake.score).toBe(0.12);
    expect(result.deepfake.models.aiGenerated.score).toBe(0.22);
    expect(result.imageReuse.status).toBe("unavailable");
    expect(result.providerUsage).toEqual({
      serpapi: { requests: 2, searches: null, cacheHit: false, errorCode: "serpapi_http_429" },
      sightengine: { requests: 1, operations: 2, cacheHit: false, errorCode: null },
    });
  });

  it("keeps image checking available when SerpApi is not configured", async () => {
    const assess = vi.fn(async () => ({
      result: {
        version: 1 as const, status: "unavailable" as const, mediaIndex: 0, mediaKey: null,
        models: { deepfake: { status: "unavailable" as const, score: null }, aiGenerated: { status: "unavailable" as const, score: null } },
        provider: null, modelSet: ["deepfake", "genai"] as ["deepfake", "genai"], requestId: null, operations: null,
        processing: { sha256: image.sha256, mimeType: image.mimeType, byteLength: image.byteLength, width: image.width, height: image.height },
        fetchedAt: null, cacheHit: false, limitations: ["sightengine_network_error"],
      }, httpStatus: null, requestId: null, usageUnits: null, errorCode: "sightengine_network_error",
    }));
    const lens = vi.fn();
    const result = await runUploadedMediaAssessment(image, {
      getEnv: () => ({ SIGHTENGINE_API_USER: "user", SIGHTENGINE_API_SECRET: "secret", SERPAPI_API_KEY: "" }) as AppEnv,
      assessDeepfake: assess as unknown as typeof assessWithSightengine,
      searchImage: lens as unknown as typeof searchUploadedImageWithGoogleLens,
    });
    expect(assess).toHaveBeenCalledTimes(1);
    expect(lens).not.toHaveBeenCalled();
    expect(result.deepfake.status).toBe("unavailable");
    expect(result.imageReuse.limitations).toContain("serpapi_key_missing");
  });
});
