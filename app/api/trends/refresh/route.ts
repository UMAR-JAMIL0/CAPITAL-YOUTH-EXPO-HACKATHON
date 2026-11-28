import { NextResponse } from "next/server";
import { mapTrendsResponse } from "../../../../lib/server/scrapebadger-source.ts";
import { ScrapeBadgerClient } from "../../../../lib/scrapebadger.ts";
import { getServerEnv } from "../../../../lib/server/env.ts";
import { getWorldwideTrendSnapshot, putWorldwideTrendSnapshot } from "../../../../lib/repositories/dashboard-trends.ts";

export const dynamic = "force-dynamic";

export async function POST(): Promise<Response> {
  let creditsUsed: number | null = null;
  try {
    await getWorldwideTrendSnapshot();
  } catch {
    return NextResponse.json({ error: "trend_storage_unavailable", creditsUsed: null }, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  try {
    const env = getServerEnv();
    const client = new ScrapeBadgerClient({
      apiKey: env.SCRAPEBADGER_API_KEY,
      baseUrl: env.SCRAPEBADGER_BASE_URL,
      minCreditsRequired: env.SCRAPEBADGER_MIN_CREDITS_REQUIRED,
    });
    const response = await client.getTrends();
    creditsUsed = response.creditsUsed;
    const fetchedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + env.SCRAPEBADGER_CACHE_TTL_HOURS * 3600000).toISOString();
    const topics = mapTrendsResponse(response.data);
    await putWorldwideTrendSnapshot({
      scope: "worldwide",
      source: "scrapebadger",
      topics,
      creditsUsed,
      fetchedAt,
      expiresAt,
    });
    return NextResponse.json({ data: topics, scope: "worldwide", fetchedAt, creditsUsed, stale: false }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ error: "trend_refresh_failed", creditsUsed }, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
