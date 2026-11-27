import { NextResponse } from "next/server";
import { listAccountAnalysisHistory } from "../../../../lib/repositories/account-analysis-cache.ts";
import { listLocalAccountCache } from "../../../../lib/server/local-account-cache.ts";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const username = url.searchParams.get("username") ?? undefined;
  const rawLimit = Number(url.searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 100)) : 20;

  try {
    const local = await listLocalAccountCache(username, limit);
    if (local.length) return NextResponse.json({ data: local, source: "local_cache" });
    const history = await listAccountAnalysisHistory(username, limit);
    return NextResponse.json({
      data: history.map((item) => ({
        cacheKey: item.cacheKey,
        providerAccountId: item.providerAccountId,
        username: item.username,
        sourceProvider: item.sourceProvider,
        assessmentResult: item.assessmentResult,
        sourceMeta: item.sourceMeta,
        totalCreditsUsed: item.totalCreditsUsed,
        requestCount: item.requestCount,
        fetchedAt: item.fetchedAt,
        expiresAt: item.expiresAt,
      })),
    });
  } catch {
    try {
      return NextResponse.json({ data: await listLocalAccountCache(username, limit), source: "local_cache" });
    } catch {
      return NextResponse.json({ error: "account_history_read_failed" }, { status: 503 });
    }
  }
}

