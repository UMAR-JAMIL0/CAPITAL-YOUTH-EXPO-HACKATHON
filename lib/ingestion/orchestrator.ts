import "server-only";

import { parseSocialUrl, type ParsedSocialUrl } from "./url.ts";
import {
  finalizePostResult,
  finalizeProfileResult,
  mapTweetDetailResponse,
  mapTweetsResponse,
  mapUserResponse,
  mapUsersResponse,
  type ScrapeBadgerSourceClient,
} from "../server/scrapebadger-source.ts";
import type { Coverage, NormalizedPostResult, NormalizedProfileResult, SourceMeta } from "../contracts/source.ts";
import type { InputType } from "../contracts/reports.ts";
import { appendReportEvent, createFeaturePlaceholders, createReportShell, updateReportIngestion } from "../repositories/reports.ts";
import { getFreshSourceCache, putSourceCache, sourceCacheKey, type CachedSource, type SourceCacheInput } from "../repositories/source-cache.ts";

export type IngestionFailure = { operation: string; code: string; retryAfterSeconds: number | null };
export type IngestionSummary = {
  reportId: string;
  inputType: InputType;
  status: "completed" | "partial" | "failed";
  sourceMeta: SourceMeta;
  coverage: Coverage;
  limitations: string[];
  paidCallsMade: number;
  cachedOperations: string[];
  completedOperations: string[];
  failedOperations: IngestionFailure[];
};

export type IngestionSource = ScrapeBadgerSourceClient & { mapSource?: "scrapebadger" | "fixture"; getPaidCallCount?: () => number };
export type IngestionCache = {
  getFreshSourceCache: (key: string) => Promise<CachedSource | null>;
  putSourceCache: (input: SourceCacheInput) => Promise<void>;
};
export type IngestionDependencies = {
  source: IngestionSource;
  cache?: IngestionCache;
  createReport?: typeof createReportShell;
  createPlaceholders?: typeof createFeaturePlaceholders;
  appendEvent?: typeof appendReportEvent;
  updateReport?: typeof updateReportIngestion;
  now?: () => Date;
};
export type RunIngestionInput = {
  sessionId: string;
  url: string;
  source?: IngestionSource;
  cache?: IngestionCache;
  useFixtures?: boolean;
  retweeterCursor?: string;
  latestTweetsCursor?: string;
  searchCursor?: string;
  searchCount?: number;
  retweeterMaxItems?: number;
  latestTweetsMaxItems?: number;
  dependencies?: Pick<IngestionDependencies, "createReport" | "createPlaceholders" | "appendEvent" | "updateReport" | "now">;
};

function defaultCache(): IngestionCache { return { getFreshSourceCache, putSourceCache }; }
function providerFailure(error: unknown, operation: string): IngestionFailure {
  const safe = (error as { safe?: { name?: string; retryAfterSeconds?: number | null } }).safe;
  return { operation, code: safe?.name ?? (error instanceof Error ? error.message : "provider_error"), retryAfterSeconds: safe?.retryAfterSeconds ?? null };
}
function phrase(text: string): string | null {
  const value = text.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  return value.length >= 3 ? value.slice(0, 256) : null;
}
function sourceType(source: IngestionSource, fixture?: boolean): "scrapebadger" | "fixture" { return source.mapSource ?? (fixture ? "fixture" : "scrapebadger"); }
function normalizedKey(parsed: ParsedSocialUrl, input: RunIngestionInput): string {
  return sourceCacheKey({ operation: parsed.inputType === "post" ? "normalized-post" : "normalized-profile", identifier: parsed.inputType === "post" ? parsed.tweetId : parsed.username, params: { retweeterCursor: input.retweeterCursor, latestTweetsCursor: input.latestTweetsCursor, searchCursor: input.searchCursor, searchCount: input.searchCount, retweeterMaxItems: input.retweeterMaxItems, latestTweetsMaxItems: input.latestTweetsMaxItems, fixture: input.useFixtures ?? false } });
}

export async function runIngestion(input: RunIngestionInput): Promise<IngestionSummary> {
  const parsed = parseSocialUrl(input.url);
  const source = input.source;
  if (!source) throw new Error("ingestion_source_required");
  const cache = input.cache ?? defaultCache();
  const createReport = input.dependencies?.createReport ?? createReportShell;
  const createPlaceholders = input.dependencies?.createPlaceholders ?? createFeaturePlaceholders;
  const appendEvent = input.dependencies?.appendEvent ?? appendReportEvent;
  const updateReport = input.dependencies?.updateReport ?? updateReportIngestion;
  const now = input.dependencies?.now ?? (() => new Date());
  const cacheKey = normalizedKey(parsed, input);
  const report = await createReport({ sessionId: input.sessionId, inputUrl: parsed.submittedUrl, canonicalUrl: parsed.canonicalUrl, inputType: parsed.inputType, configSnapshot: { contractVersion: 1, ingestionMode: input.useFixtures ? "fixture" : "live", cacheKey } });
  await createPlaceholders(report.id);
  await appendEvent(report.id, input.sessionId, { eventType: "ingestion_started", payload: { inputType: parsed.inputType } });
  const cached = await cache.getFreshSourceCache(cacheKey);
  if (cached) {
    await appendEvent(report.id, input.sessionId, { eventType: "ingestion_cache_hit", payload: { cacheKey } });
    const result = cached.normalizedResult as NormalizedPostResult | NormalizedProfileResult;
    await updateReport(report.id, input.sessionId, {
      status: result.limitations.length ? "partial" : "completed",
      sourceMeta: result.sourceMeta,
      coverage: result.coverage,
      limitations: result.limitations,
      creditsUsed: result.sourceMeta.creditsUsed ?? 0,
      rateLimit: result.sourceMeta.rateLimit ?? {},
    });
    return { reportId: report.id, inputType: parsed.inputType, status: result.limitations.length ? "partial" : "completed", sourceMeta: result.sourceMeta, coverage: result.coverage, limitations: result.limitations, paidCallsMade: 0, cachedOperations: ["normalized_result"], completedOperations: ["normalized_result"], failedOperations: [] };
  }
  const completedOperations: string[] = [];
  const failedOperations: IngestionFailure[] = [];
  let paidCallsMade = 0;
  let result: NormalizedPostResult | NormalizedProfileResult;
  if (parsed.inputType === "post") {
    let detail;
    try { detail = await source.getTweetDetail(parsed.tweetId); completedOperations.push("tweet_detail"); }
    catch (error) { const failure = providerFailure(error, "tweet_detail"); failedOperations.push(failure); throw Object.assign(new Error("tweet_detail_failed"), { ingestion: { failedOperations } }); }
    let post = mapTweetDetailResponse(detail.data, detail, { source: sourceType(source, input.useFixtures), canonicalRequest: parsed.canonicalUrl, cacheKey: sourceCacheKey({ operation: "post-detail", identifier: parsed.tweetId }) });
    try { const response = await source.getTweetRetweeters(parsed.tweetId, { cursor: input.retweeterCursor, maxItems: input.retweeterMaxItems }); post = finalizePostResult(post, mapUsersResponse(response.data, "retweeter"), post.relatedTweets); completedOperations.push("retweeters"); }
    catch (error) { failedOperations.push(providerFailure(error, "retweeters")); post = finalizePostResult(post, [], [], ["retweeters_unavailable"]); }
    const searchPhrase = phrase(post.post.text);
    if (searchPhrase) {
      try { const response = await source.advancedSearch(searchPhrase, { cursor: input.searchCursor, count: input.searchCount }); post = finalizePostResult(post, post.retweeters, mapTweetsResponse(response.data)); completedOperations.push("advanced_search"); }
      catch (error) { failedOperations.push(providerFailure(error, "advanced_search")); post = finalizePostResult(post, post.retweeters, [], ["related_tweets_unavailable"]); }
    }
    result = post;
  } else {
    let profile;
    try { const response = await source.getUserByUsername(parsed.username); profile = mapUserResponse(response.data, response, { source: sourceType(source, input.useFixtures), canonicalRequest: parsed.canonicalUrl, cacheKey: sourceCacheKey({ operation: "profile", identifier: parsed.username }) }); completedOperations.push("user_profile"); }
    catch (error) { failedOperations.push(providerFailure(error, "user_profile")); throw Object.assign(new Error("user_profile_failed"), { ingestion: { failedOperations } }); }
    try { const response = await source.getUserLatestTweets(parsed.username, { cursor: input.latestTweetsCursor, maxItems: input.latestTweetsMaxItems }); result = finalizeProfileResult(profile, mapTweetsResponse(response.data)); completedOperations.push("latest_tweets"); }
    catch (error) { failedOperations.push(providerFailure(error, "latest_tweets")); result = finalizeProfileResult(profile, [], ["profile_tweets_unavailable"]); }
  }
  paidCallsMade = source.getPaidCallCount?.() ?? 0;
  const limitations = [...new Set(result.limitations)];
  const meta: SourceMeta = { ...result.sourceMeta, source: sourceType(source, input.useFixtures), contractVersion: 1, canonicalRequest: parsed.canonicalUrl, cacheKey, fetchedAt: now().toISOString(), limitations };
  result = { ...result, sourceMeta: meta, limitations } as typeof result;
  await updateReport(report.id, input.sessionId, {
    status: failedOperations.length ? "partial" : "completed",
    sourceMeta: meta,
    coverage: result.coverage,
    limitations,
    creditsUsed: meta.creditsUsed ?? 0,
    rateLimit: meta.rateLimit ?? {},
  });
  await cache.putSourceCache({ cacheKey, sourceProvider: meta.source, contractVersion: 1, inputType: parsed.inputType, canonicalRequest: parsed.canonicalUrl, normalizedResult: result, sourceMeta: meta, coverage: result.coverage, limitations, creditsUsed: meta.creditsUsed ?? 0, fetchedAt: meta.fetchedAt, expiresAt: new Date(now().getTime() + 24 * 60 * 60 * 1000).toISOString() });
  await appendEvent(report.id, input.sessionId, { eventType: failedOperations.length ? "ingestion_partial" : "ingestion_completed", payload: { completedOperations, failedOperations, coverage: result.coverage, limitations } });
  return { reportId: report.id, inputType: parsed.inputType, status: failedOperations.length ? "partial" : "completed", sourceMeta: meta, coverage: result.coverage, limitations, paidCallsMade, cachedOperations: [], completedOperations, failedOperations };
}
