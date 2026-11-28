import "server-only";

import { createHash } from "node:crypto";
import { analyzeNarrativeEvolution } from "./analyze.ts";
import {
  narrativeEvolutionResultSchema,
  type NarrativeQueryType,
  type NarrativeEvolutionResult,
} from "../../contracts/narrative-evolution.ts";
import { normalizedTweetSchema, type NormalizedPostResult, type NormalizedProfileResult, type NormalizedTweet } from "../../contracts/source.ts";
import { getReportDetailsForSession, updateAnalysisResult } from "../../repositories/reports.ts";
import { getFreshSourceCache } from "../../repositories/source-cache.ts";
import {
  listNarrativeEvolutionSnapshots,
  putNarrativeEvolutionSnapshot,
  type NarrativeEvolutionSnapshot,
} from "../../repositories/narrative-evolution-snapshots.ts";
import { recordProviderRequestAudit } from "../../repositories/account-analysis-cache.ts";
import { getServerEnv } from "../../server/env.ts";
import { mapTweetsResponse } from "../../server/scrapebadger-source.ts";
import { ScrapeBadgerClient, ScrapeBadgerError } from "../../scrapebadger.ts";

export const NARRATIVE_MAX_REQUEST_COUNT = 98;
export const NARRATIVE_DEFAULT_REQUEST_COUNT = 20;
const MAX_RECORDED_SNAPSHOTS = 100;
const MAX_ACTUAL_CREDITS_PER_REQUEST = 99;
const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;

export type NarrativeRefreshQuery = {
  query: string;
  queryType?: NarrativeQueryType;
  cursor?: string | null;
  count?: number;
};

export type NarrativeEvolutionRunOptions =
  | { action: "cached_analysis" }
  | { action: "refresh"; queries: NarrativeRefreshQuery[] };

type SearchClient = Pick<ScrapeBadgerClient, "advancedSearch">;
type Dependencies = { createSearchClient?: () => SearchClient; now?: () => Date };

type RequestRecord = {
  query: string;
  queryType: NarrativeQueryType;
  cursor: string | null;
  count: number;
  cacheHit: boolean;
  httpStatus: number | null;
  creditsUsed: number | null;
  rateLimit: Record<string, unknown>;
  errorCode?: string;
};

export type NarrativeEvolutionRunResult = {
  reportId: string;
  source: "cache" | "refresh";
  result: NarrativeEvolutionResult;
  providerUsage: {
    requestCount: number;
    cacheHits: number;
    creditsUsed: number | null;
    requests: RequestRecord[];
  };
  sourceCacheKeys: string[];
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function sourceCacheKey(report: { sourceMeta: Record<string, unknown> }): string {
  const key = report.sourceMeta.cacheKey;
  if (typeof key !== "string" || !key) throw new Error("narrative_source_cache_key_missing");
  return key;
}

function queryKey(reportId: string, seedPostId: string, query: NarrativeRefreshQuery, count: number): string {
  const digest = createHash("sha256").update(JSON.stringify({
    reportId,
    seedPostId,
    query: query.query,
    queryType: query.queryType ?? "Latest",
    cursor: query.cursor ?? null,
    count,
  })).digest("hex");
  return `narrative-search:${digest}`;
}

function matchesQuery(snapshot: NarrativeEvolutionSnapshot, query: NarrativeRefreshQuery, count: number): boolean {
  return snapshot.query === query.query
    && snapshot.queryType === (query.queryType ?? "Latest")
    && snapshot.cursor === (query.cursor ?? null)
    && snapshot.count === count;
}

function snapshotIsFresh(snapshot: NarrativeEvolutionSnapshot, now: Date): boolean {
  const expiresAt = Date.parse(snapshot.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt > now.getTime();
}

function parseStoredTweets(value: unknown): NormalizedTweet[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((tweet) => {
    const parsed = normalizedTweetSchema.safeParse(tweet);
    return parsed.success ? [parsed.data] : [];
  });
}

function snapshotsForAnalysis(
  seedPostId: string | null,
  seedText: string,
  sourceKey: string,
  normalized: NormalizedPostResult | NormalizedProfileResult,
  saved: NarrativeEvolutionSnapshot[],
) {
  const phase3Meta = normalized.sourceMeta;
  const seedTweets = "post" in normalized
    ? [{ tweet: normalized.post, sourceSurface: "seed" }]
    : normalized.latestTweets.map((tweet) => ({ tweet, sourceSurface: "phase3_profile" }));
  const analysisSnapshots = [
    {
      snapshotId: `phase3-${sourceKey}`,
      capturedAt: phase3Meta.fetchedAt,
      sourceCacheKeys: [sourceKey],
      queryDefinitions: [],
      tweets: [...seedTweets, ...("post" in normalized ? normalized.relatedTweets.map((tweet) => ({ tweet, sourceSurface: "phase3_related" })) : [])],
      limitations: "post" in normalized ? normalized.limitations : ["profile_input_has_no_seed_post"],
    },
    ...saved.map((snapshot) => ({
      snapshotId: snapshot.id,
      capturedAt: snapshot.fetchedAt,
      sourceCacheKeys: snapshot.sourceCacheKeys,
      queryDefinitions: [{
        query: snapshot.query,
        queryType: snapshot.queryType,
        resultCount: snapshot.returnedCount,
        cursor: snapshot.cursor,
        count: snapshot.count,
      }],
      tweets: parseStoredTweets(snapshot.tweets).map((tweet) => ({ tweet, sourceSurface: "advanced_search" })),
      limitations: snapshot.creditsUsed !== null && snapshot.creditsUsed > MAX_ACTUAL_CREDITS_PER_REQUEST
        ? ["provider_credits_over_expected_per_request_ceiling"]
        : [],
    })),
  ];
  return { seedPostId, seedText, snapshots: analysisSnapshots };
}

function writeProviderAudit(input: {
  reportId: string;
  cacheKey: string;
  query: NarrativeRefreshQuery;
  queryType: NarrativeQueryType;
  count: number;
  httpStatus: number | null;
  creditsUsed: number | null;
  itemCount: number | null;
  rateLimit: Record<string, unknown>;
  errorCode?: string;
  fetchedAt: string;
}): Promise<void> {
  return recordProviderRequestAudit({
    reportId: input.reportId,
    sourceProvider: "scrapebadger",
    operation: "narrative_evolution_search",
    endpoint: "/v1/twitter/tweets/advanced_search",
    requestParams: {
      query: input.query.query,
      queryType: input.queryType,
      cursor: input.query.cursor ?? null,
      count: input.count,
      _providerRateLimit: input.rateLimit,
    },
    cacheKey: input.cacheKey,
    cacheHit: false,
    httpStatus: input.httpStatus,
    creditsUsed: input.creditsUsed,
    itemCount: input.itemCount,
    errorCode: input.errorCode ?? null,
    fetchedAt: input.fetchedAt,
  }).then(() => undefined);
}

function providerClient(): SearchClient {
  const env = getServerEnv();
  return new ScrapeBadgerClient({
    apiKey: env.SCRAPEBADGER_API_KEY,
    baseUrl: env.SCRAPEBADGER_BASE_URL,
    minCreditsRequired: env.SCRAPEBADGER_MIN_CREDITS_REQUIRED,
  });
}

async function persistResult(reportId: string, result: NarrativeEvolutionResult, providerUsage: NarrativeEvolutionRunResult["providerUsage"], sourceCacheKeys: string[]): Promise<void> {
  const unavailable = result.status === "insufficient_data";
  await updateAnalysisResult(reportId, "narrative_evolution", {
    status: unavailable ? "unavailable" : "completed",
    score: null,
    confidence: null,
    label: result.status,
    summary: unavailable ? "There is not enough sampled post data to describe narrative evolution." : `Narrative sample contains ${result.sample.tweetCount} post(s) across ${result.sample.snapshotCount} snapshot(s).`,
    signals: result.milestones,
    evidence: result.milestones.flatMap((milestone) => milestone.evidence),
    visualPayload: { result, providerUsage, sourceCacheKeys },
    limitations: result.limitations,
    errorCode: unavailable ? "insufficient_narrative_sample" : null,
  });
}

export async function runNarrativeEvolutionForReport(
  reportId: string,
  sessionId: string,
  options: NarrativeEvolutionRunOptions,
  dependencies: Dependencies = {},
): Promise<NarrativeEvolutionRunResult | null> {
  const report = await getReportDetailsForSession(reportId, sessionId);
  if (!report) return null;
  const sourceKey = sourceCacheKey(report);
  const cached = await getFreshSourceCache(sourceKey);
  if (!cached) throw new Error("narrative_source_cache_unavailable");
  const normalized = cached.normalizedResult;
  const seedPostId = "post" in normalized ? normalized.post.providerId : null;
  const seedText = "post" in normalized ? normalized.post.text : "";
  const saved = await listNarrativeEvolutionSnapshots(reportId, seedPostId ?? `profile:${reportId}`, MAX_RECORDED_SNAPSHOTS);
  const now = dependencies.now ?? (() => new Date());
  const requests: RequestRecord[] = [];
  const source = options.action === "refresh" ? "refresh" : "cache";
  const working = [...saved];
  const limitations: string[] = [];
  let creditsUnknown = false;
  let totalCredits = 0;
  let searchClient: SearchClient | null = null;

  if (options.action === "refresh") {
    for (const input of options.queries) {
      const query: NarrativeRefreshQuery = {
        ...input,
        query: input.query.trim(),
        queryType: input.queryType ?? "Latest",
        cursor: input.cursor ?? null,
        count: input.count ?? NARRATIVE_DEFAULT_REQUEST_COUNT,
      };
      const count = query.count!;
      if (!Number.isInteger(count) || count < 1 || count > NARRATIVE_MAX_REQUEST_COUNT) {
        throw new Error("narrative_search_count_out_of_range");
      }
      const key = queryKey(reportId, seedPostId ?? `profile:${reportId}`, query, count);
      const fresh = working.find((snapshot) => matchesQuery(snapshot, query, count) && snapshotIsFresh(snapshot, now()));
      if (fresh) {
        requests.push({ query: query.query, queryType: query.queryType!, cursor: query.cursor!, count, cacheHit: true, httpStatus: fresh.httpStatus, creditsUsed: fresh.creditsUsed, rateLimit: fresh.rateLimit });
        continue;
      }
      try {
        searchClient ??= (dependencies.createSearchClient ?? providerClient)();
        const response = await searchClient.advancedSearch(query.query, {
          queryType: query.queryType,
          cursor: query.cursor ?? undefined,
          count,
        });
        const fetchedAt = now().toISOString();
        let tweets: NormalizedTweet[];
        try {
          tweets = mapTweetsResponse(response.data);
        } catch {
          limitations.push("narrative_search_response_normalization_failed");
          requests.push({ query: query.query, queryType: query.queryType!, cursor: query.cursor!, count, cacheHit: false, httpStatus: response.status, creditsUsed: response.creditsUsed, rateLimit: response.rateLimit, errorCode: "response_normalization_failed" });
          if (response.creditsUsed === null) creditsUnknown = true;
          else totalCredits += response.creditsUsed;
          await writeProviderAudit({ reportId, cacheKey: key, query, queryType: query.queryType!, count, httpStatus: response.status, creditsUsed: response.creditsUsed, itemCount: null, rateLimit: response.rateLimit, errorCode: "response_normalization_failed", fetchedAt }).catch(() => undefined);
          continue;
        }
        const snapshot = await putNarrativeEvolutionSnapshot({
          reportId,
          seedPostId: seedPostId ?? `profile:${reportId}`,
          cacheKey: `${key}:${fetchedAt}`,
          sourceProvider: "scrapebadger",
          query: query.query,
          queryType: query.queryType!,
          cursor: query.cursor!,
          count,
          sourceCacheKeys: [sourceKey],
          tweets,
          returnedCount: tweets.length,
          creditsUsed: response.creditsUsed,
          httpStatus: response.status,
          rateLimit: response.rateLimit as unknown as Record<string, unknown>,
          fetchedAt,
          expiresAt: new Date(Date.parse(fetchedAt) + SNAPSHOT_TTL_MS).toISOString(),
        });
        working.push(snapshot);
        requests.push({ query: query.query, queryType: query.queryType!, cursor: query.cursor!, count, cacheHit: false, httpStatus: response.status, creditsUsed: response.creditsUsed, rateLimit: response.rateLimit });
        if (response.creditsUsed === null) creditsUnknown = true;
        else totalCredits += response.creditsUsed;
        await writeProviderAudit({ reportId, cacheKey: key, query, queryType: query.queryType!, count, httpStatus: response.status, creditsUsed: response.creditsUsed, itemCount: tweets.length, rateLimit: response.rateLimit, errorCode: response.creditsUsed !== null && response.creditsUsed > MAX_ACTUAL_CREDITS_PER_REQUEST ? "credits_over_expected_ceiling" : undefined, fetchedAt }).catch(() => undefined);
        if (response.creditsUsed !== null && response.creditsUsed > MAX_ACTUAL_CREDITS_PER_REQUEST) {
          limitations.push("provider_credits_over_expected_per_request_ceiling");
          break;
        }
      } catch (error) {
        const status = error instanceof ScrapeBadgerError ? error.status : null;
        const code = error instanceof ScrapeBadgerError ? `provider_http_${status}` : "provider_request_failed";
        const errorCredits = error instanceof ScrapeBadgerError ? error.creditsUsed : null;
        limitations.push(code);
        requests.push({ query: query.query, queryType: query.queryType!, cursor: query.cursor!, count, cacheHit: false, httpStatus: status, creditsUsed: errorCredits, rateLimit: error instanceof ScrapeBadgerError ? error.rateLimit as unknown as Record<string, unknown> : {}, errorCode: code });
        if (errorCredits === null) creditsUnknown = true;
        else totalCredits += errorCredits;
        const overCeiling = errorCredits !== null && errorCredits > MAX_ACTUAL_CREDITS_PER_REQUEST;
        if (overCeiling) limitations.push("provider_credits_over_expected_per_request_ceiling");
        await writeProviderAudit({ reportId, cacheKey: key, query, queryType: query.queryType!, count, httpStatus: status, creditsUsed: errorCredits, itemCount: null, rateLimit: error instanceof ScrapeBadgerError ? error.rateLimit as unknown as Record<string, unknown> : {}, errorCode: overCeiling ? "credits_over_expected_ceiling" : code, fetchedAt: now().toISOString() }).catch(() => undefined);
        if (overCeiling) break;
      }
    }
  }

  const analyzed = analyzeNarrativeEvolution(snapshotsForAnalysis(seedPostId, seedText, sourceKey, normalized, working));
  const result = narrativeEvolutionResultSchema.parse({
    ...analyzed,
    limitations: [...new Set([...analyzed.limitations, ...limitations])].sort(),
    status: analyzed.status === "insufficient_data" ? "insufficient_data" : limitations.length ? "partial" : analyzed.status,
  });
  const providerUsage = {
    requestCount: requests.filter((request) => !request.cacheHit).length,
    cacheHits: requests.filter((request) => request.cacheHit).length,
    creditsUsed: creditsUnknown ? null : totalCredits,
    requests,
  };
  const sourceCacheKeys = [...new Set([sourceKey, ...working.flatMap((snapshot) => snapshot.sourceCacheKeys)])].sort();
  await persistResult(reportId, result, providerUsage, sourceCacheKeys);
  return { reportId, source, result, providerUsage, sourceCacheKeys };
}
