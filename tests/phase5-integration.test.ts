import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  report: {
    id: "00000000-0000-4000-8000-000000000001",
    inputType: "post" as const,
    sourceMeta: { cacheKey: "scrapebadger:v1:normalized-post:123" },
  },
  updates: [] as Array<{ feature: string; input: unknown }>,
  cached: null as any,
}));

vi.mock("../lib/repositories/reports.ts", () => ({
  getReportDetailsForSession: vi.fn(async () => state.report),
  updateAnalysisResult: vi.fn(async (reportId: string, feature: string, input: unknown) => { state.updates.push({ feature, input }); }),
}));
vi.mock("../lib/repositories/source-cache.ts", () => ({
  getFreshSourceCache: vi.fn(async () => state.cached),
}));
vi.mock("../lib/repositories/phase5-snapshots.ts", () => ({
  putPhase5Snapshot: vi.fn(async (input: unknown) => ({ id: "snapshot-1", ...(input as Record<string, unknown>), createdAt: "2026-01-01T00:00:00.000Z" })),
}));
vi.mock("../lib/repositories/phase5-snapshots.ts", () => ({
  putPhase5Snapshot: vi.fn(async (input: unknown) => input),
}));

import { runPhase5ForReport } from "../lib/analysis/phase5/run-phase5.ts";

const account = {
  providerId: "author-1", username: "author", displayName: "Author", description: null,
  profileImageUrl: null, profileBannerUrl: null, createdAt: "2020-01-01T00:00:00.000Z",
  followersCount: 100, followingCount: 10, tweetCount: 100, listedCount: 0, verified: false,
  verifiedType: null, blueVerified: false, protected: false, sourceRole: "author" as const,
};
const post = {
  providerId: "123", text: "A focal post with enough context", fullText: null, createdAt: "2026-01-01T00:00:00.000Z",
  author: account, metrics: { favorites: 1, reposts: 1, replies: 0, quotes: 0, views: null }, media: [], urls: [],
  hashtags: [], mentions: [], language: "en", conversationId: "123", quotedTweetId: null, repliedToTweetId: null,
};

describe("Phase 5 integration", () => {
  it("analyzes cached post data and persists both result features", async () => {
    state.updates.length = 0;
    state.cached = {
      normalizedResult: {
        sourceMeta: { source: "scrapebadger", contractVersion: 1, canonicalRequest: "https://x.com/example/status/123", fetchedAt: "2026-01-01T00:00:00.000Z", cacheKey: "scrapebadger:v1:normalized-post:123", creditsUsed: null, rateLimit: null, limitations: [] },
        coverage: { post: true, author: true, media: false, retweeters: false, relatedTweets: false, profileTweets: false, analyzedAccountCount: 1, analyzedRelatedTweetCount: 0 },
        post, retweeters: [], relatedTweets: [], limitations: [],
      },
    };
    const result = await runPhase5ForReport(state.report.id, "00000000-0000-4000-8000-000000000002");
    expect(result?.source).toBe("cache");
    expect(state.updates.map((item) => item.feature)).toEqual(["coordination", "post_boost"]);
  });

  it("returns null when the report is not owned by the session", async () => {
    const reports = await import("../lib/repositories/reports.ts");
    vi.mocked(reports.getReportDetailsForSession).mockResolvedValueOnce(null as never);
    const result = await runPhase5ForReport(state.report.id, "wrong");
    expect(result).toBeNull();
  });
});
