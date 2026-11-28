import { describe, expect, it, vi } from "vitest";
import { assessWithSightengine, searchGoogleLens } from "../lib/server/media-providers.ts";
import type { FetchedImage } from "../lib/server/media-fetcher.ts";

const image: FetchedImage = {
  bytes: Buffer.from("test image bytes"),
  sha256: "a".repeat(64),
  mimeType: "image/png",
  byteLength: 16,
  width: 10,
  height: 10,
};

describe("Phase 8 provider adapters", () => {
  it("posts both Sightengine models as multipart and preserves separate scores and operations", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.sightengine.com/1.0/check.json");
      expect(init?.method).toBe("POST");
      const form = init?.body as FormData;
      expect(form.get("api_user")).toBe("test-user");
      expect(form.get("api_secret")).toBe("test-secret");
      expect(form.get("models")).toBe("deepfake,genai");
      expect(form.get("media")).toBeInstanceOf(Blob);
      return new Response(JSON.stringify({
        status: "success",
        request: { id: "req-1", timestamp: 1795860000, operations: 3 },
        type: { deepfake: { prob: 0.82 }, ai_generated: { prob: 0.14 } },
      }), { status: 200, headers: { "content-type": "application/json" } });
    });

    const result = await assessWithSightengine({ image, mediaIndex: 0, mediaKey: "media-1", apiUser: "test-user", apiSecret: "test-secret" }, {
      fetchImpl: fetchImpl as typeof fetch,
      now: () => new Date("2026-11-28T00:00:00.000Z"),
    });
    expect(result.result.status).toBe("assessment_available");
    expect(result.result.models.deepfake.score).toBe(0.82);
    expect(result.result.models.aiGenerated.score).toBe(0.14);
    expect(result.result.operations).toBe(3);
    expect(JSON.stringify(result)).not.toContain("test-secret");
  });

  it("preserves one Sightengine model when the other response field is missing", async () => {
    const result = await assessWithSightengine({ image, mediaIndex: 0, mediaKey: null, apiUser: "test-user", apiSecret: "test-secret" }, {
      fetchImpl: (async () => new Response(JSON.stringify({ status: "success", request: { operations: 1 }, type: { deepfake: 0.2 } }), { status: 200 })) as typeof fetch,
    });
    expect(result.result.status).toBe("partial");
    expect(result.result.models.deepfake.score).toBe(0.2);
    expect(result.result.models.aiGenerated.status).toBe("unavailable");
  });

  it("keeps Lens provider-exact and visual matches distinct and deduplicates repeated pages", async () => {
    let calledUrl = "";
    const result = await searchGoogleLens({ mediaUrl: "https://pbs.twimg.com/media/image?format=jpg", mediaIndex: 0, mediaKey: "media-1", apiKey: "test-key" }, {
      fetchImpl: (async (input) => {
        calledUrl = String(input);
        return new Response(JSON.stringify({
          search_metadata: { id: "lens-1" },
          exact_matches: [{ title: "Original page", link: "https://news.example/story?utm_source=search", source: "News", original: "https://images.example/photo.jpg", date: "2024-01-15", position: 1 }],
          visual_matches: [
            { title: "Same page", link: "https://news.example/story?utm_medium=search", source: "News", original: "https://images.example/photo.jpg", position: 3 },
            { title: "Related page", link: "https://other.example/image", source: "Other", thumbnail: "https://images.example/thumb.jpg", position: 2 },
          ],
        }), { status: 200 });
      }) as typeof fetch,
    });
    const request = new URL(calledUrl);
    expect(request.searchParams.get("engine")).toBe("google_lens");
    expect(request.searchParams.get("type")).toBe("all");
    expect(request.searchParams.get("api_key")).toBe("test-key");
    expect(result.result.searchId).toBe("lens-1");
    expect(result.result.matches).toHaveLength(2);
    expect(result.result.matches[0].matchKind).toBe("provider_exact_match");
    expect(result.result.matches[0].dateQuality).toBe("provider_index");
    expect(JSON.stringify(result)).not.toContain("test-key");
  });

  it("reports empty indexed coverage without claiming the image was never published", async () => {
    const result = await searchGoogleLens({ mediaUrl: "https://pbs.twimg.com/media/image", mediaIndex: 0, mediaKey: null, apiKey: "test-key" }, {
      fetchImpl: (async () => new Response(JSON.stringify({ visual_matches: [], exact_matches: [] }), { status: 200 })) as typeof fetch,
    });
    expect(result.result.status).toBe("no_matches_found");
    expect(result.result.coverageNote).toContain("does not establish that the image was never published");
    expect(result.usageUnits).toBe(1);
  });

  it("does not call SerpApi without a key or leak keys in provider errors", async () => {
    const fetchImpl = vi.fn();
    const missing = await searchGoogleLens({ mediaUrl: "https://pbs.twimg.com/media/image", mediaIndex: 0, mediaKey: null, apiKey: "" }, { fetchImpl: fetchImpl as typeof fetch });
    expect(missing.errorCode).toBe("serpapi_key_missing");
    expect(fetchImpl).not.toHaveBeenCalled();

    const failed = await searchGoogleLens({ mediaUrl: "https://pbs.twimg.com/media/image", mediaIndex: 0, mediaKey: null, apiKey: "test-key" }, {
      fetchImpl: (async () => new Response(JSON.stringify({ error: "invalid test-key" }), { status: 429 })) as typeof fetch,
    });
    expect(failed.errorCode).toBe("serpapi_http_429");
    expect(JSON.stringify(failed)).not.toContain("test-key");
  });
});
