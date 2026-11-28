import { NextResponse } from "next/server";
import { z } from "zod";
import { ScrapeBadgerClient } from "../../../../lib/scrapebadger.ts";
import { getAccountEnv } from "../../../../lib/server/account-env.ts";
import { mapTweetsResponse, mapUserResponse } from "../../../../lib/server/scrapebadger-source.ts";
import {
  countReturnedItems,
  getAccountAnalysisCache,
  putAccountAnalysisCache,
  recordAccountAnalysisHistory,
  recordProviderRequestAudit,
} from "../../../../lib/repositories/account-analysis-cache.ts";
import { runAccountBehaviorCheck } from "../../../../lib/analysis/account-behavior/run-account-check.ts";
import { sourceCacheKey } from "../../../../lib/repositories/source-cache.ts";
import { getLocalAccountCache, linkLocalAccountHistory, putLocalAccountCache } from "../../../../lib/server/local-account-cache.ts";
import { readSessionIdFromCookieHeader, resolveAnalysisSession } from "../../../../lib/server/session.ts";
import { buildAccountBehaviorGraph } from "../../../../lib/analysis/account-behavior/graph.ts";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  username: z.string().trim().regex(/^@?[A-Za-z0-9_]{1,15}$/),
  refresh: z.boolean().optional().default(false),
  cursor: z.string().trim().optional(),
  maxItems: z.number().int().positive().optional(),
}).strict();

function applySessionCookie<T extends Response>(response: T, session: ReturnType<typeof resolveAnalysisSession>): T {
  if (!session.cookie) return response;
  const { name, value, options } = session.cookie;
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (options.secure) parts.push("Secure");
  response.headers.append("Set-Cookie", parts.join("; "));
  return response;
}

async function linkHistory(sessionId: string, username: string, cacheKey: string, checkedAt: string): Promise<void> {
  await Promise.allSettled([
    recordAccountAnalysisHistory(sessionId, cacheKey, checkedAt),
    linkLocalAccountHistory(sessionId, username, cacheKey, checkedAt),
  ]);
}

function publicResult(record: {
  cacheKey: string;
  username: string;
  providerAccountId?: string | null;
  sourceProvider?: string;
  normalizedProfile: unknown;
  normalizedTweets: unknown[];
  assessmentResult: unknown;
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  expiresAt: string;
}, source = "cache") {
  const graph = buildAccountBehaviorGraph(
    record.normalizedProfile,
    record.normalizedTweets,
    record.assessmentResult,
  );
  return {
    source,
    cacheKey: record.cacheKey,
    username: record.username,
    providerAccountId: record.providerAccountId ?? null,
    profile: record.normalizedProfile,
    tweets: record.normalizedTweets,
    result: record.assessmentResult,
    graph,
    totalCreditsUsed: record.totalCreditsUsed,
    requestCount: record.requestCount,
    fetchedAt: record.fetchedAt,
    expiresAt: record.expiresAt,
  };
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  const session = resolveAnalysisSession(readSessionIdFromCookieHeader(request.headers.get("cookie")));
  const username = parsed.data.username.replace(/^@/, "").toLowerCase();
  const cacheKey = sourceCacheKey({ operation: "account-behavior", identifier: username, params: { cursor: parsed.data.cursor, maxItems: parsed.data.maxItems } });

  if (!parsed.data.refresh) {
    const localCached = await getLocalAccountCache(username, cacheKey);
    if (localCached) {
      await linkHistory(session.sessionId, username, localCached.cacheKey, new Date().toISOString());
      return applySessionCookie(NextResponse.json(publicResult(localCached, "local_cache")), session);
    }
    try {
      const cached = await getAccountAnalysisCache(cacheKey);
      if (cached) {
        await linkHistory(session.sessionId, username, cached.cacheKey, new Date().toISOString());
        const localRecord = {
          ...cached,
          sourceProvider: "scrapebadger" as const,
          rawProfile: cached.normalizedProfile,
          rawTweets: cached.normalizedTweets,
          audits: [],
        };
        await putLocalAccountCache(localRecord).catch(() => undefined);
        return applySessionCookie(NextResponse.json(publicResult(cached, "cache")), session);
      }
    } catch {
      // Local account-cache mode remains available when Supabase is unavailable.
    }
  }

  const started = new Date().toISOString();
  try {
    const env = getAccountEnv();
    const client = new ScrapeBadgerClient({
      apiKey: env.SCRAPEBADGER_API_KEY,
      baseUrl: env.SCRAPEBADGER_BASE_URL,
      minCreditsRequired: env.SCRAPEBADGER_MIN_CREDITS_REQUIRED,
    });
    const profileResponse = await client.getUserByUsername(username);
    const tweetResponse = await client.getUserLatestTweets(username, { cursor: parsed.data.cursor, maxItems: parsed.data.maxItems });
    const profile = mapUserResponse(profileResponse.data, profileResponse, { canonicalRequest: "https://x.com/" + username, cacheKey });
    const tweets = mapTweetsResponse(tweetResponse.data);
    const totalCreditsUsed = (profileResponse.creditsUsed ?? 0) + (tweetResponse.creditsUsed ?? 0);
    const requestCount = 2;
    const expiresAt = new Date(Date.now() + env.SCRAPEBADGER_CACHE_TTL_HOURS * 3600000).toISOString();
    const output = await runAccountBehaviorCheck({
      username,
      profile: profile.profile,
      tweets,
      sourceMeta: { source: "scrapebadger", cacheKey, fetchedAt: started, creditsUsed: totalCreditsUsed },
      totalCreditsUsed,
      requestCount,
      cacheKey,
      expiresAt,
      fetchedAt: started,
      persist: false,
    });
    const record = {
      cacheKey,
      username,
      providerAccountId: profile.profile.providerId,
      sourceProvider: "scrapebadger" as const,
      normalizedProfile: profile.profile,
      normalizedTweets: tweets,
      rawProfile: profileResponse.data,
      rawTweets: tweetResponse.data,
      assessmentResult: output.result,
      audits: [
        { operation: "account_profile", endpoint: "/v1/twitter/users/{username}/by_username", creditsUsed: profileResponse.creditsUsed, itemCount: countReturnedItems(profileResponse.data), httpStatus: profileResponse.status, cacheKey },
        { operation: "account_latest_tweets", endpoint: "/v1/twitter/users/{username}/latest_tweets", creditsUsed: tweetResponse.creditsUsed, itemCount: countReturnedItems(tweetResponse.data), httpStatus: tweetResponse.status, cacheKey },
      ],
      totalCreditsUsed,
      requestCount,
      fetchedAt: started,
      expiresAt,
      sourceMeta: { source: "scrapebadger", cacheKey, fetchedAt: started, creditsUsed: totalCreditsUsed },
    };

    const cacheInput = {
      cacheKey: record.cacheKey,
      username: record.username,
      providerAccountId: record.providerAccountId,
      sourceProvider: record.sourceProvider,
      normalizedProfile: record.normalizedProfile,
      normalizedTweets: record.normalizedTweets,
      assessmentResult: record.assessmentResult,
      sourceMeta: record.sourceMeta,
      totalCreditsUsed: record.totalCreditsUsed,
      requestCount: record.requestCount,
      fetchedAt: record.fetchedAt,
      expiresAt: record.expiresAt,
    };
    await Promise.allSettled([
      recordProviderRequestAudit({ ...record.audits[0], accountCacheKey: cacheKey, requestParams: { username, cursor: parsed.data.cursor, maxItems: parsed.data.maxItems }, fetchedAt: started }),
      recordProviderRequestAudit({ ...record.audits[1], accountCacheKey: cacheKey, requestParams: { username, cursor: parsed.data.cursor, maxItems: parsed.data.maxItems }, fetchedAt: started }),
      putAccountAnalysisCache(cacheInput),
      putLocalAccountCache(record),
    ]);
    await linkHistory(session.sessionId, username, cacheKey, started);
    return applySessionCookie(NextResponse.json(publicResult(record, "scrapebadger")), session);
  } catch {
    return applySessionCookie(NextResponse.json({ error: "account_analysis_failed" }, { status: 503 }), session);
  }
}
