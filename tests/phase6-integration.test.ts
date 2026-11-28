import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  report: {
    id: "00000000-0000-4000-8000-000000000001",
    inputType: "post" as const,
    sourceMeta: { cacheKey: "source:seed-1" },
  },
  cached: null as any,
  snapshots: [] as any[],
  writes: [] as any[],
  updates: [] as any[],
  audits: [] as any[],
}));

vi.mock("../lib/repositories/reports.ts", () => ({
  getReportDetailsForSession: vi.fn(async () => state.report),
  updateAnalysisResult: vi.fn(async (...args: unknown[]) => { state.updates.push(args); }),
}));
vi.mock("../lib/repositories/source-cache.ts", () => ({
  getFreshSourceCache: vi.fn(async () => state.cached),
}));
vi.mock("../lib/repositories/narrative-evolution-snapshots.ts", () => ({
  listNarrativeEvolutionSnapshots: vi.fn(async () => state.snapshots),
  putNarrativeEvolutionSnapshot: vi.fn(async (input: any) => {
    const snapshot = { ...input, id: `snapshot-${state.writes.length + 1}`, createdAt: input.fetchedAt };
    state.writes.push(input);
    state.snapshots.push(snapshot);
    return snapshot;
  }),
}));
vi.mock("../lib/repositories/account-analysis-cache.ts", () => ({
  recordProviderRequestAudit: vi.fn(async (input: any) => { state.audits.push(input); return { id: "audit-1" }; }),
}));

import { runNarrativeEvolutionForReport } from "../lib/analysis/narrative-evolution/run-narrative-evolution.ts";
import { ScrapeBadgerError } from "../lib/scrapebadger.ts";

const account = {
  providerId: "author-1", username: "author", displayName: "Author", description: null,
  profileImageUrl: null, profileBannerUrl: null, createdAt: "2020-01-01T00:00:00.000Z",
  followersCount: 100, followingCount: 10, tweetCount: 100, listedCount: 0, verified: false,
  verifiedType: null, blueVerified: false, protected: false, sourceRole: "author" as const,
};
const seed = {
  providerId: "seed-1", text: "River levels are rising after heavy rain", fullText: null,
  createdAt: "2026-11-28T00:00:00.000Z", author: account,
  metrics: { favorites: 1, reposts: 1, replies: 0, quotes: 0, views: null },
  media: [], urls: [], hashtags: [], mentions: [], language: "en", conversationId: "seed-1",
  quotedTweetId: null, repliedToTweetId: null,
};
const sourceMeta = {
  source: "scrapebadger", contractVersion: 1 as const, canonicalRequest: "https://x.com/author/status/seed-1",
  fetchedAt: "2026-11-28T00:01:00.000Z", cacheKey: "source:seed-1", creditsUsed: null,
  rateLimit: null, limitations: [],
};

function resetState(): void {
  state.cached = {
    cacheKey: "source:seed-1",
    normalizedResult: {
      sourceMeta,
      coverage: { post: true, author: true, media: false, retweeters: false, relatedTweets: false, profileTweets: false, analyzedAccountCount: 0, analyzedRelatedTweetCount: 0 },
      post: seed,
      retweeters: [],
      relatedTweets: [],
      limitations: [],
    },
  };
  state.snapshots = [];
  state.writes = [];
  state.updates = [];
  state.audits = [];
}

describe("Phase 6 report integration", () => {
  beforeEach(resetState);

  it("runs cached analysis without creating or calling a provider client", async () => {
    const createSearchClient = vi.fn(() => ({ advancedSearch: vi.fn() }));
    const result = await runNarrativeEvolutionForReport(
      state.report.id,
      "00000000-0000-4000-8000-000000000002",
      { action: "cached_analysis" },
      { createSearchClient, now: () => new Date("2026-11-28T01:00:00.000Z") },
    );

    expect(result?.source).toBe("cache");
    expect(result?.result.sample.tweetCount).toBe(1);
    expect(createSearchClient).not.toHaveBeenCalled();
    expect(state.writes).toHaveLength(0);
    expect(state.updates[0][1]).toBe("narrative_evolution");
  });

  it("sends exactly the caller query once and stores normalized results and actual usage", async () => {
    const advancedSearch = vi.fn(async () => ({
      data: { data: [{ id: "found-1", text: "River flooding closes downtown streets", created_at: "2026-11-28T00:30:00.000Z", user_id: "author-2", username: "reader", name: "Reader" }] },
      status: 200,
      creditsUsed: 4,
      rateLimit: { limit: 10, remaining: 9, resetAt: null, retryAfterSeconds: null },
    }));
    const result = await runNarrativeEvolutionForReport(
      state.report.id,
      "00000000-0000-4000-8000-000000000002",
      { action: "refresh", queries: [{ query: "river flooding", queryType: "Top", cursor: "page-2", count: 25 }] },
      { createSearchClient: () => ({ advancedSearch }), now: () => new Date("2026-11-28T01:00:00.000Z") },
    );

    expect(advancedSearch).toHaveBeenCalledTimes(1);
    expect(advancedSearch).toHaveBeenCalledWith("river flooding", { queryType: "Top", cursor: "page-2", count: 25 });
    expect(state.writes[0]).toMatchObject({ query: "river flooding", queryType: "Top", cursor: "page-2", count: 25, returnedCount: 1, creditsUsed: 4 });
    expect(result?.providerUsage).toMatchObject({ requestCount: 1, cacheHits: 0, creditsUsed: 4 });
    expect(result?.result.queryDefinitions).toEqual(expect.arrayContaining([expect.objectContaining({ query: "river flooding", queryType: "Top", count: 25, resultCount: 1 })]));
  });

  it("reuses a fresh saved query without charging its historical credits again", async () => {
    state.snapshots.push({
      id: "snapshot-old", reportId: state.report.id, seedPostId: "seed-1", cacheKey: "old-key",
      sourceProvider: "scrapebadger", query: "river flooding", queryType: "Latest", cursor: null, count: 20,
      sourceCacheKeys: ["source:seed-1"], tweets: [], returnedCount: 0, creditsUsed: 17,
      httpStatus: 200, rateLimit: {}, fetchedAt: "2026-11-28T00:30:00.000Z", expiresAt: "2026-11-29T00:30:00.000Z",
    });
    const createSearchClient = vi.fn(() => ({ advancedSearch: vi.fn() }));
    const result = await runNarrativeEvolutionForReport(
      state.report.id,
      "00000000-0000-4000-8000-000000000002",
      { action: "refresh", queries: [{ query: "river flooding" }] },
      { createSearchClient, now: () => new Date("2026-11-28T01:00:00.000Z") },
    );

    expect(createSearchClient).not.toHaveBeenCalled();
    expect(result?.providerUsage).toMatchObject({ requestCount: 0, cacheHits: 1, creditsUsed: 0 });
    expect(result?.providerUsage.requests[0].creditsUsed).toBe(17);
  });

  it("stops additional paid queries and preserves the over-ceiling usage anomaly", async () => {
    const advancedSearch = vi.fn(async () => ({ data: { data: [] }, status: 200, creditsUsed: 100, rateLimit: { limit: 10, remaining: 9, resetAt: null, retryAfterSeconds: null } }));
    const result = await runNarrativeEvolutionForReport(
      state.report.id,
      "00000000-0000-4000-8000-000000000002",
      { action: "refresh", queries: [{ query: "one" }, { query: "two" }] },
      { createSearchClient: () => ({ advancedSearch }), now: () => new Date("2026-11-28T01:00:00.000Z") },
    );

    expect(advancedSearch).toHaveBeenCalledTimes(1);
    expect(result?.result.status).toBe("partial");
    expect(result?.result.limitations).toContain("provider_credits_over_expected_per_request_ceiling");
    expect(state.audits[0].errorCode).toBe("credits_over_expected_ceiling");
    expect(result?.providerUsage.creditsUsed).toBe(100);
  });

  it("audits credits on failed provider responses and stops after an over-ceiling error", async () => {
    const advancedSearch = vi.fn(async () => {
      throw new ScrapeBadgerError({
        status: 402,
        endpoint: "/v1/twitter/tweets/advanced_search",
        body: { detail: "payment required" },
        rateLimit: { limit: 10, remaining: 9, resetAt: null, retryAfterSeconds: null },
        creditsUsed: 101,
      });
    });
    const result = await runNarrativeEvolutionForReport(
      state.report.id,
      "00000000-0000-4000-8000-000000000002",
      { action: "refresh", queries: [{ query: "one" }, { query: "two" }] },
      { createSearchClient: () => ({ advancedSearch }), now: () => new Date("2026-11-28T01:00:00.000Z") },
    );

    expect(advancedSearch).toHaveBeenCalledTimes(1);
    expect(state.audits[0]).toMatchObject({ creditsUsed: 101, errorCode: "credits_over_expected_ceiling" });
    expect(result?.providerUsage.creditsUsed).toBe(101);
    expect(result?.result.limitations).toContain("provider_credits_over_expected_per_request_ceiling");
  });

  it("returns null for a report not owned by the session", async () => {
    const reports = await import("../lib/repositories/reports.ts");
    vi.mocked(reports.getReportDetailsForSession).mockResolvedValueOnce(null as never);
    const result = await runNarrativeEvolutionForReport(state.report.id, "wrong", { action: "cached_analysis" });
    expect(result).toBeNull();
  });
});
