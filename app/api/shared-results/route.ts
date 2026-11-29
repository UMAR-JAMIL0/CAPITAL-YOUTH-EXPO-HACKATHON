import { NextResponse } from "next/server";
import { z } from "zod";
import { buildAccountBehaviorGraph } from "../../../lib/analysis/account-behavior/graph.ts";
import { getAccountAnalysisCacheById, listRecentAccountAnalysisCache } from "../../../lib/repositories/account-analysis-cache.ts";
import { getSharedAnalysisResult, getSharedPostContext, listSharedAnalysisResults } from "../../../lib/repositories/shared-results.ts";
import { getFreshSourceCache } from "../../../lib/repositories/source-cache.ts";
import type { FeatureName } from "../../../lib/contracts/analysis.ts";

export const dynamic = "force-dynamic";

const featureSchema = z.enum([
  "claim-verification",
  "narrative-evolution",
  "account-behavior",
  "coordination",
  "post-boost",
  "deepfake",
  "image-reuse",
]);
const featureName: Record<z.infer<typeof featureSchema>, FeatureName> = {
  "claim-verification": "claim_verification",
  "narrative-evolution": "narrative_evolution",
  "account-behavior": "account_behavior",
  coordination: "coordination",
  "post-boost": "post_boost",
  deepfake: "deepfake",
  "image-reuse": "image_reuse",
};
const headers = { "Cache-Control": "public, max-age=15, stale-while-revalidate=30" };

function publicAccountResult(cached: Awaited<ReturnType<typeof getAccountAnalysisCacheById>>) {
  if (!cached) return null;
  return {
    source: "shared_cache",
    cacheKey: cached.cacheKey,
    username: cached.username,
    providerAccountId: cached.providerAccountId ?? null,
    profile: cached.normalizedProfile,
    tweets: cached.normalizedTweets,
    result: cached.assessmentResult,
    graph: buildAccountBehaviorGraph(cached.normalizedProfile, cached.normalizedTweets, cached.assessmentResult),
    totalCreditsUsed: cached.totalCreditsUsed,
    requestCount: cached.requestCount,
    fetchedAt: cached.fetchedAt,
    expiresAt: cached.expiresAt,
  };
}

function accountStatus(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "available";
  const aggregate = (value as Record<string, unknown>).aggregate;
  return aggregate && typeof aggregate === "object" && !Array.isArray(aggregate)
    ? String((aggregate as Record<string, unknown>).status ?? "available")
    : "available";
}

async function listAccountResults(limit: number) {
  const records = await listRecentAccountAnalysisCache(Math.min(50, limit * 3));
  const seen = new Set<string>();
  return records.flatMap((item) => {
    const username = item.username.toLowerCase();
    if (seen.has(username)) return [];
    seen.add(username);
    return [{
      id: item.id,
      reportId: null,
      featureName: "account_behavior",
      inputUrl: `https://x.com/${item.username}`,
      inputType: "account",
      status: accountStatus(item.assessmentResult),
      savedAt: item.fetchedAt,
    }];
  }).slice(0, limit);
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const featureResult = featureSchema.safeParse(url.searchParams.get("feature"));
  if (!featureResult.success) return NextResponse.json({ error: "invalid_feature" }, { status: 400, headers });
  const feature = featureResult.data;
  const rawLimit = Number(url.searchParams.get("limit") ?? "12");
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 12;
  const id = url.searchParams.get("id");

  try {
    if (id) {
      if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "shared_result_not_found" }, { status: 404, headers });
      if (feature === "account-behavior") {
        const result = publicAccountResult(await getAccountAnalysisCacheById(id));
        return result
          ? NextResponse.json({ data: { id, reportId: null, featureName: "account_behavior", inputUrl: `https://x.com/${result.username}`, inputType: "account", savedAt: result.fetchedAt, result } }, { headers })
          : NextResponse.json({ error: "shared_result_not_found" }, { status: 404, headers });
      }

      const shared = await getSharedAnalysisResult(featureName[feature], id);
      if (!shared) return NextResponse.json({ error: "shared_result_not_found" }, { status: 404, headers });
      const report = await getSharedPostContext(shared.reportId);
      if (!report) return NextResponse.json({ error: "shared_result_not_found" }, { status: 404, headers });
      let postText: string | null = null;
      let media: Array<Record<string, unknown>> = [];
      if (report.sourceCacheKey) {
        try {
          const cached = await getFreshSourceCache(report.sourceCacheKey);
          if (cached && "post" in cached.normalizedResult) {
            postText = cached.normalizedResult.post.text;
            media = cached.normalizedResult.post.media.map((item, mediaIndex) => ({ mediaIndex, ...item }));
          }
        } catch {
          // The result stays available if its source cache entry has expired.
        }
      }
      return NextResponse.json({
        data: {
          ...shared,
          report: { id: shared.reportId, canonicalUrl: report.canonicalUrl, inputUrl: report.inputUrl, inputType: "post", postText, media },
        },
      }, { headers });
    }

    if (feature === "account-behavior") {
      return NextResponse.json({ data: await listAccountResults(limit) }, { headers });
    }
    const data = await listSharedAnalysisResults(featureName[feature], limit);
    return NextResponse.json({ data: data.map((item) => ({ ...item, inputType: "post" })) }, { headers });
  } catch {
    return NextResponse.json({ error: "shared_result_read_failed" }, { status: 503, headers });
  }
}
