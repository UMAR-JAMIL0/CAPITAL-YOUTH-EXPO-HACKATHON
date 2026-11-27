import { describe, expect, it } from "vitest";
import type { ScrapeBadgerResponse } from "../lib/scrapebadger.ts";
import { runIngestion } from "../lib/ingestion/orchestrator.ts";
import type { IngestionSource } from "../lib/ingestion/orchestrator.ts";
import type { CachedSource, SourceCacheInput } from "../lib/repositories/source-cache.ts";

const response = <T>(data: T): ScrapeBadgerResponse<T> => ({
  data, status: 200, creditsUsed: 1,
  rateLimit: { limit: 5, remaining: 4, resetAt: new Date(Date.now() + 60000).toISOString(), retryAfterSeconds: null },
});
const rawTweet = { id: "123", text: "A test claim", full_text: "A test claim", created_at: "Tue Jan 26 19:03:55 +0000 2021", lang: "en", user_id: "7", username: "example", user_name: "Example", user_profile_image_url: "https://example.com/avatar.png", user_created_at: "Sat Dec 14 04:35:55 +0000 2013", favorite_count: 0, retweet_count: 0, reply_count: 0, quote_count: 0, urls: [], hashtags: [], user_mentions: [], media: [] };
const rawUser = { id: "7", username: "example", name: "Example", description: "", profile_image_url: "https://example.com/avatar.png", profile_banner_url: "", created_at_datetime: "2013-12-14T09:35:55Z", followers_count: 0, following_count: 0, tweet_count: 0, listed_count: 0, verified: false, is_blue_verified: false, protected: false };
function fakeSource(): IngestionSource {
  return { mapSource: "fixture", getTweetDetail: async () => response(rawTweet), getTweetRetweeters: async () => response({ data: [rawUser], next_cursor: null }), getUserByUsername: async () => response(rawUser), getUserLatestTweets: async () => response({ data: [rawTweet], next_cursor: null }), advancedSearch: async () => response({ data: [rawTweet], next_cursor: null }) };
}
function fakeDeps() {
  const events: string[] = []; let reportNumber = 0; const stored: { value?: CachedSource; writes: number } = { writes: 0 };
  const cache = { getFreshSourceCache: async () => stored.value ?? null, putSourceCache: async (input: SourceCacheInput) => { stored.writes += 1; stored.value = { ...input, lastUsedAt: input.fetchedAt }; } };
  const createReport = async (input: any) => ({ id: "00000000-0000-4000-8000-00000000000" + (++reportNumber), ...input, status: "pending", overallStatus: null, sourceProvider: "scrapebadger", contractVersion: 1, sourceMeta: {}, coverage: {}, creditsUsed: 0, rateLimit: {}, createdAt: new Date().toISOString(), completedAt: null });
  const createPlaceholders = async () => []; const appendEvent = async (_id: string, _session: string, event: { eventType: string }) => { events.push(event.eventType); };
  const updateReport = async () => {};
  return { cache, createReport, createPlaceholders, appendEvent, updateReport, events, stored };
}
describe("Phase 3 ingestion orchestration", () => {
  it("runs the post path, stores normalized data, and supports caller parameters", async () => {
    const deps = fakeDeps();
    const result = await runIngestion({ sessionId: "00000000-0000-4000-8000-000000000001", url: "https://x.com/example/status/123", source: fakeSource(), cache: deps.cache, dependencies: { createReport: deps.createReport, createPlaceholders: deps.createPlaceholders, appendEvent: deps.appendEvent, updateReport: deps.updateReport }, retweeterCursor: "cursor-a", retweeterMaxItems: 50, searchCount: 25 });
    expect(result.status).toBe("completed"); expect(result.completedOperations).toEqual(["tweet_detail", "retweeters", "advanced_search"]); expect(deps.stored.writes).toBe(1); expect(deps.events).toContain("ingestion_completed");
  });
  it("serves a normalized cache hit without calling the source", async () => {
    const deps = fakeDeps();
    await runIngestion({ sessionId: "00000000-0000-4000-8000-000000000001", url: "https://x.com/example/status/123", source: fakeSource(), cache: deps.cache, dependencies: { createReport: deps.createReport, createPlaceholders: deps.createPlaceholders, appendEvent: deps.appendEvent, updateReport: deps.updateReport } });
    let calls = 0; const source = fakeSource(); const wrapped = { ...source, getTweetDetail: async () => { calls += 1; return source.getTweetDetail("123"); } };
    const second = await runIngestion({ sessionId: "00000000-0000-4000-8000-000000000002", url: "https://x.com/example/status/123", source: wrapped, cache: deps.cache, dependencies: { createReport: deps.createReport, createPlaceholders: deps.createPlaceholders, appendEvent: deps.appendEvent, updateReport: deps.updateReport } });
    expect(second.cachedOperations).toEqual(["normalized_result"]); expect(calls).toBe(0);
  });
});
