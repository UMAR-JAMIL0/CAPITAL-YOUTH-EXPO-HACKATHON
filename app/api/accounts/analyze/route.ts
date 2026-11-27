import { NextResponse } from "next/server";
import { z } from "zod";
import { ScrapeBadgerClient } from "../../../../lib/scrapebadger.ts";
import { getAccountEnv } from "../../../../lib/server/account-env.ts";
import { mapTweetsResponse, mapUserResponse } from "../../../../lib/server/scrapebadger-source.ts";
import { getAccountAnalysisCache, recordProviderRequestAudit, countReturnedItems } from "../../../../lib/repositories/account-analysis-cache.ts";
import { runAccountBehaviorCheck } from "../../../../lib/analysis/account-behavior/run-account-check.ts";
import { sourceCacheKey } from "../../../../lib/repositories/source-cache.ts";
import { getLocalAccountCache, putLocalAccountCache } from "../../../../lib/server/local-account-cache.ts";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  username: z.string().trim().regex(/^@?[A-Za-z0-9_]{1,15}$/),
  refresh: z.boolean().optional().default(false),
  cursor: z.string().trim().optional(),
  maxItems: z.number().int().positive().optional(),
}).strict();

function fixturePayloads() {
  return Promise.all([
      import("../../../../fixtures/scrapebadger-user.json"),
      import("../../../../fixtures/scrapebadger-related-tweets.json"),
    ]).then(([{ default: profileFixture }, { default: tweetsFixture }]) => {
    return { profile: profileFixture.data, tweets: tweetsFixture.data };
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  const env = getAccountEnv();
  const username = parsed.data.username.replace(/^@/, "").toLowerCase();
  const cacheKey = sourceCacheKey({ operation: "account-behavior", identifier: username, params: { cursor: parsed.data.cursor, maxItems: parsed.data.maxItems, mode: env.INGESTION_MODE } });
  if (!parsed.data.refresh) {
    if (env.INGESTION_MODE !== "fixture") {
      const localCached = await getLocalAccountCache(username);
      if (localCached) return NextResponse.json({ source: "local_cache", ...localCached });
    }
    try {
      const cached = await getAccountAnalysisCache(cacheKey);
      if (cached) return NextResponse.json({ source: "cache", cacheKey, totalCreditsUsed: cached.totalCreditsUsed, requestCount: cached.requestCount, fetchedAt: cached.fetchedAt, profile: cached.normalizedProfile, tweets: cached.normalizedTweets, result: cached.assessmentResult });
    } catch {
      // Supabase is optional for local account-cache mode.
    }
  }

  const started = new Date().toISOString();
  let profile;
  let tweets;
  let rawProfile: unknown;
  let rawTweets: unknown;
  let totalCreditsUsed = 0;
  let requestCount = 0;
  const audits: Array<{ operation: string; endpoint: string; creditsUsed: number | null; itemCount: number | null; httpStatus: number; cacheKey: string }> = [];

  if (env.INGESTION_MODE === "fixture") {
    const payloads = await fixturePayloads();
    rawProfile = payloads.profile;
    rawTweets = payloads.tweets;
    profile = mapUserResponse(payloads.profile, undefined, { source: "fixture", canonicalRequest: "fixture:profile", cacheKey });
    tweets = mapTweetsResponse(payloads.tweets);
  } else {
    const client = new ScrapeBadgerClient({ apiKey: env.SCRAPEBADGER_API_KEY, baseUrl: env.SCRAPEBADGER_BASE_URL, minCreditsRequired: env.SCRAPEBADGER_MIN_CREDITS_REQUIRED });
    const profileResponse = await client.getUserByUsername(username);
    rawProfile = profileResponse.data;
    requestCount += 1; totalCreditsUsed += profileResponse.creditsUsed ?? 0;
    audits.push({ operation: "account_profile", endpoint: "/v1/twitter/users/{username}/by_username", creditsUsed: profileResponse.creditsUsed, itemCount: countReturnedItems(profileResponse.data), httpStatus: profileResponse.status, cacheKey });
    profile = mapUserResponse(profileResponse.data, profileResponse, { canonicalRequest: "https://x.com/" + username, cacheKey });
    const tweetsResponse = await client.getUserLatestTweets(username, { cursor: parsed.data.cursor, maxItems: parsed.data.maxItems });
    rawTweets = tweetsResponse.data;
    requestCount += 1; totalCreditsUsed += tweetsResponse.creditsUsed ?? 0;
    audits.push({ operation: "account_latest_tweets", endpoint: "/v1/twitter/users/{username}/latest_tweets", creditsUsed: tweetsResponse.creditsUsed, itemCount: countReturnedItems(tweetsResponse.data), httpStatus: tweetsResponse.status, cacheKey });
    tweets = mapTweetsResponse(tweetsResponse.data);
  }

  for (const audit of audits) {
    try {
      await recordProviderRequestAudit({ ...audit, accountCacheKey: cacheKey, requestParams: { username, cursor: parsed.data.cursor, maxItems: parsed.data.maxItems }, fetchedAt: started });
    } catch {
      // Local JSON cache remains authoritative when Supabase is not configured.
    }
  }
  const output = await runAccountBehaviorCheck({ username, profile: profile.profile, tweets, sourceMeta: { source: env.INGESTION_MODE === "fixture" ? "fixture" : "scrapebadger", cacheKey, fetchedAt: started, creditsUsed: totalCreditsUsed }, totalCreditsUsed, requestCount, cacheKey, expiresAt: new Date(Date.now() + env.SCRAPEBADGER_CACHE_TTL_HOURS * 3600000).toISOString(), fetchedAt: started, persist: false });
  const result = output.result;
  const record = {
    cacheKey, username, providerAccountId: profile.profile.providerId,
    sourceProvider: (env.INGESTION_MODE === "fixture" ? "fixture" : "scrapebadger") as "fixture" | "scrapebadger",
    normalizedProfile: profile.profile, normalizedTweets: tweets,
    rawProfile, rawTweets,
    assessmentResult: result, audits,
    totalCreditsUsed, requestCount, fetchedAt: started,
    expiresAt: new Date(Date.now() + env.SCRAPEBADGER_CACHE_TTL_HOURS * 3600000).toISOString(),
  };
  await putLocalAccountCache(record);
  return NextResponse.json({ source: env.INGESTION_MODE === "fixture" ? "fixture" : "scrapebadger", ...record, result });
}

