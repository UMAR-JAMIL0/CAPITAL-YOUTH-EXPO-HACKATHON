import { NextResponse } from "next/server";
import { z } from "zod";
import { runIngestion } from "../../../lib/ingestion/orchestrator.ts";
import { ScrapeBadgerClient } from "../../../lib/scrapebadger.ts";
import { getServerEnv } from "../../../lib/server/env.ts";
import { createFixtureSource } from "../../../lib/server/fixture-source.ts";
import type { ScrapeBadgerSourceClient } from "../../../lib/server/scrapebadger-source.ts";
import {
  ANALYSIS_SESSION_COOKIE,
  readSessionIdFromCookieHeader,
  resolveAnalysisSession,
} from "../../../lib/server/session.ts";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;
const analyzeBodySchema = z.object({ url: z.string().trim().min(1).max(2048) }).strict();

function applySessionCookie<T extends Response>(
  response: T,
  session: ReturnType<typeof resolveAnalysisSession>,
): T {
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

function safeErrorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  if (error instanceof Error && error.name === "ZodError") return "invalid_input";
  if (error instanceof Error && error.message.startsWith("Invalid environment configuration.")) return "invalid_environment";
  if (error instanceof Error && [
    "Only HTTP(S) URLs are supported",
    "URLs with credentials are not supported",
    "Only x.com and twitter.com URLs are supported",
    "URL must be an X post URL or public profile URL",
    "This X route cannot be analyzed as a profile",
    "Invalid X username",
  ].includes(error.message)) return "invalid_url";
  return "ingestion_failed";
}

function createLiveSource(): ScrapeBadgerSourceClient & { getPaidCallCount: () => number } {
  const env = getServerEnv();
  const client = new ScrapeBadgerClient({
    apiKey: env.SCRAPEBADGER_API_KEY,
    baseUrl: env.SCRAPEBADGER_BASE_URL,
    minCreditsRequired: env.SCRAPEBADGER_MIN_CREDITS_REQUIRED,
  });
  return {
    getPaidCallCount: () => client.paidCallCount,
    getTweetDetail: (tweetId) => client.getTweetDetail(tweetId),
    getTweetRetweeters: (tweetId, options) => client.getTweetRetweeters(tweetId, options),
    getTweetReplies: (tweetId, options) => client.getTweetReplies(tweetId, options),
    getTweetQuotes: (tweetId, options) => client.getTweetQuotes(tweetId, options),
    getTweetFavoriters: (tweetId, options) => client.getTweetFavoriters(tweetId, options),
    getSimilarTweets: (tweetId) => client.getSimilarTweets(tweetId),
    getTweetsByIds: (tweetIds) => client.getTweetsByIds(tweetIds),
    getUserByUsername: (username) => client.getUserByUsername(username),
    getUserLatestTweets: (username, options) => client.getUserLatestTweets(username, options),
    getUsersByIds: (userIds) => client.getUsersByIds(userIds),
    getUsersByUsernames: (usernames) => client.getUsersByUsernames(usernames),
    getUserFollowers: (username, options) => client.getUserFollowers(username, options),
    getUserFollowing: (username, options) => client.getUserFollowing(username, options),
    getUserMentions: (username, options) => client.getUserMentions(username, options),
    getTrends: (options) => client.getTrends(options),
    getTrendsByLocation: (woeid) => client.getTrendsByLocation(woeid),
    advancedSearch: (query, options) => client.advancedSearch(query, options),
  };
}

export async function POST(request: Request): Promise<Response> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json({ error: "content_type_must_be_json" }, { status: 415 });
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "request_too_large" }, { status: 413 });
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "invalid_request_body" }, { status: 400 });
  }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "request_too_large" }, { status: 413 });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const input = analyzeBodySchema.safeParse(parsedJson);
  if (!input.success) {
    return NextResponse.json(
      { error: "invalid_input", fields: input.error.issues.map((issue) => issue.path.join(".")) },
      { status: 400 },
    );
  }

  const session = resolveAnalysisSession(
    readSessionIdFromCookieHeader(request.headers.get("cookie")),
  );

  try {
    const env = getServerEnv();
    const result = await runIngestion({
      sessionId: session.sessionId,
      url: input.data.url,
      source: env.INGESTION_MODE === "fixture" ? createFixtureSource() : createLiveSource(),
      useFixtures: env.INGESTION_MODE === "fixture",
    });
    const statusCode = result.status === "failed" ? 503 : 200;
    return applySessionCookie(NextResponse.json(result, { status: statusCode }), session);
  } catch (error) {
    const code = safeErrorCode(error);
    const status = code === "invalid_url" || code === "invalid_input" ? 400 : 503;
    const message = code === "invalid_environment" && error instanceof Error ? error.message : undefined;
    return applySessionCookie(
      NextResponse.json({ error: code, ...(message ? { message } : {}) }, { status }),
      session,
    );
  }
}
