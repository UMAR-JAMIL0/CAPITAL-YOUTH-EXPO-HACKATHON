import "server-only";

import { analyzePhase5 } from "./analyze.ts";
import { inputFromNormalizedPost, type Phase5AnalysisInput } from "./types.ts";
import { phase5ResultSchema, type Phase5Result } from "../../contracts/phase5-coordination.ts";
import type { NormalizedPostResult, NormalizedProfileResult } from "../../contracts/source.ts";
import { getFreshSourceCache } from "../../repositories/source-cache.ts";
import { getReportDetailsForSession, updateAnalysisResult } from "../../repositories/reports.ts";
import { putPhase5Snapshot } from "../../repositories/phase5-snapshots.ts";

export type Phase5RunResult = {
  reportId: string;
  source: "cache";
  result: Phase5Result;
  persistedFeatures: ["coordination", "post_boost"];
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function inputFromCachedResult(
  inputType: "post" | "profile",
  normalized: NormalizedPostResult | NormalizedProfileResult,
): Phase5AnalysisInput {
  if (inputType === "post") return inputFromNormalizedPost(normalized as NormalizedPostResult);
  const profile = normalized as NormalizedProfileResult;
  return {
    inputType: "profile",
    post: null,
    relatedTweets: profile.latestTweets,
    provider: profile.sourceMeta.source,
    cacheKeys: [profile.sourceMeta.cacheKey],
    creditsUsed: profile.sourceMeta.creditsUsed ?? 0,
    capturedAt: profile.sourceMeta.fetchedAt,
    endpointsFailed: ["profile_input_requires_post"],
  };
}

export async function runPhase5ForReport(
  reportId: string,
  sessionId: string,
): Promise<Phase5RunResult | null> {
  const report = await getReportDetailsForSession(reportId, sessionId);
  if (!report) return null;
  const sourceMeta = asRecord(report.sourceMeta);
  const cacheKey = typeof sourceMeta.cacheKey === "string" ? sourceMeta.cacheKey : null;
  if (!cacheKey) throw new Error("phase5_source_cache_key_missing");
  const cached = await getFreshSourceCache(cacheKey);
  if (!cached) throw new Error("phase5_source_cache_unavailable");

  const input = inputFromCachedResult(report.inputType, cached.normalizedResult);
  const result = phase5ResultSchema.parse(analyzePhase5({
    ...input,
    endpointsAttempted: ["source_cache"],
    endpointsSucceeded: ["source_cache"],
    cacheKeys: [...new Set([...(input.cacheKeys ?? []), cacheKey])],
  }));

  await putPhase5Snapshot({
    reportId,
    focalPostId: result.focalPostId ?? `profile:${report.inputType}`,
    cacheKey: `phase5:${reportId}:${cacheKey}:${result.source.rulesetVersion}`,
    sourceProvider: result.source.provider,
    evidenceDepth: "cached",
    sourceCacheKeys: result.source.cacheKeys,
    endpointCoverage: result.coverage,
    normalizedSnapshot: cached.normalizedResult,
    creditsUsed: result.source.creditsUsed,
    capturedAt: result.source.capturedAt,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });

  await updateAnalysisResult(reportId, "coordination", {
    status: report.inputType === "profile" ? "unavailable" : result.narrative.status === "insufficient_data" ? "unavailable" : "completed",
    score: result.narrative.coordinatedAmplificationScore,
    confidence: result.narrative.confidence,
    label: result.narrative.status,
    summary: result.narrative.status,
    signals: result.narrative.evidence,
    evidence: result.narrative.evidence,
    visualPayload: { narrative: result.narrative, graph: result.graph, coverage: result.coverage, source: result.source, limitations: result.limitations, sharedResult: result },
    limitations: result.narrative.limitations,
    errorCode: report.inputType === "profile" ? "profile_input_requires_post" : null,
  });
  await updateAnalysisResult(reportId, "post_boost", {
    status: report.inputType === "profile" ? "unavailable" : result.postBoost.status === "insufficient_data" ? "unavailable" : "completed",
    score: result.postBoost.score,
    confidence: result.postBoost.confidence,
    label: result.postBoost.status,
    summary: result.postBoost.status,
    signals: result.postBoost.evidence,
    evidence: result.postBoost.evidence,
    visualPayload: { postBoost: result.postBoost, graph: result.graph, coverage: result.coverage, source: result.source, limitations: result.limitations, sharedResult: result },
    limitations: result.postBoost.limitations,
    errorCode: report.inputType === "profile" ? "profile_input_requires_post" : null,
  });

  return { reportId, source: "cache", result, persistedFeatures: ["coordination", "post_boost"] };
}
