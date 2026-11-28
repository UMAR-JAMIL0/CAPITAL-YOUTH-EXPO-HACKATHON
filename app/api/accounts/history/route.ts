import { NextResponse } from "next/server";
import { listAccountAnalysisHistory } from "../../../../lib/repositories/account-analysis-cache.ts";
import { listLocalAccountCacheForSession } from "../../../../lib/server/local-account-cache.ts";
import { readSessionIdFromCookieHeader } from "../../../../lib/server/session.ts";
import { buildAccountBehaviorGraph } from "../../../../lib/analysis/account-behavior/graph.ts";
import { normalizedAccountSchema } from "../../../../lib/contracts/source.ts";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

function summary(item: {
  cacheKey: string;
  providerAccountId?: string | null;
  username: string;
  sourceProvider?: string;
  assessmentResult: unknown;
  normalizedProfile?: unknown;
  normalizedTweets?: unknown[];
  sourceMeta?: Record<string, unknown>;
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  expiresAt: string;
}) {
  const parsedProfile = normalizedAccountSchema.safeParse(item.normalizedProfile);
  return {
    cacheKey: item.cacheKey,
    providerAccountId: item.providerAccountId ?? null,
    username: item.username,
    sourceProvider: item.sourceProvider ?? "scrapebadger",
    assessmentResult: item.assessmentResult,
    profile: parsedProfile.success ? parsedProfile.data : null,
    graph: buildAccountBehaviorGraph(item.normalizedProfile, item.normalizedTweets ?? [], item.assessmentResult),
    sourceMeta: item.sourceMeta ?? {},
    totalCreditsUsed: item.totalCreditsUsed,
    requestCount: item.requestCount,
    fetchedAt: item.fetchedAt,
    expiresAt: item.expiresAt,
  };
}

export async function GET(request: Request): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  if (!sessionId) return NextResponse.json({ data: [] }, { headers });

  const url = new URL(request.url);
  const username = url.searchParams.get("username") ?? undefined;
  const rawLimit = Number(url.searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 100)) : 20;

  try {
    const history = await listAccountAnalysisHistory(sessionId, username, limit);
    return NextResponse.json({ data: history.map(summary), source: "session_history" }, { headers });
  } catch {
    try {
      const local = await listLocalAccountCacheForSession(sessionId, username, limit);
      return NextResponse.json({ data: local.map(summary), source: "local_session_history" }, { headers });
    } catch {
      return NextResponse.json({ error: "account_history_read_failed" }, { status: 503, headers });
    }
  }
}
