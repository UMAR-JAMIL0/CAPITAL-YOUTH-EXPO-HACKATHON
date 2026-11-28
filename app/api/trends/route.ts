import { NextResponse } from "next/server";
import { getWorldwideTrendSnapshot } from "../../../lib/repositories/dashboard-trends.ts";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const snapshot = await getWorldwideTrendSnapshot();
    return NextResponse.json({
      data: snapshot?.topics ?? null,
      scope: "worldwide",
      fetchedAt: snapshot?.fetchedAt ?? null,
      creditsUsed: snapshot?.creditsUsed ?? null,
      stale: snapshot ? Date.parse(snapshot.expiresAt) <= Date.now() : false,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "trend_cache_read_failed" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
