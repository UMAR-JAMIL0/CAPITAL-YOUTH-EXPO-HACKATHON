import { phase5ResultSchema, type Phase5Result } from "../../contracts/phase5-coordination.ts";
import { buildCoordinationGraph } from "./graph.ts";
import { analyzeNarrativeTrend } from "./narrative-trend.ts";
import { analyzePostBoost } from "./post-boost.ts";
import type { Phase5AnalysisInput } from "./types.ts";

export function analyzePhase5(input: Phase5AnalysisInput): Phase5Result {
  const narrative = analyzeNarrativeTrend(input);
  const tweets = [...(input.relatedTweets ?? []), ...(input.searchLatest ?? []), ...(input.searchTop ?? []), ...(input.replies ?? []), ...(input.quotes ?? []), ...(input.similarTweets ?? [])].map((tweet) => ({ ...tweet, sourceSurfaces: tweet.sourceSurfaces ?? ["related"] }));
  const graph = buildCoordinationGraph({ post: input.post, retweeters: input.retweeters ?? [], favoriters: input.favoriters ?? [], tweets, phase4: new Map((input.phase4Assessments ?? []).map((assessment) => [assessment.providerAccountId, assessment])) });
  const postBoost = analyzePostBoost(input);
  const uniqueAuthors = new Set(tweets.map((tweet) => tweet.author?.providerId).filter((id): id is string => Boolean(id)));
  const limitations = [...new Set([...narrative.limitations, ...postBoost.limitations, ...(input.endpointsFailed ?? [])])];
  const result: Phase5Result = { version: 2, inputType: input.inputType, focalPostId: input.post?.providerId ?? null, narrative, postBoost, graph: graph.graph, coverage: { endpointsAttempted: input.endpointsAttempted ?? [], endpointsSucceeded: input.endpointsSucceeded ?? [], endpointsFailed: input.endpointsFailed ?? [], retweeterCount: input.retweeters?.length ?? 0, replyCount: input.replies?.length ?? 0, quoteCount: input.quotes?.length ?? 0, favoriterCount: input.favoriters?.length ?? 0, relatedTweetCount: tweets.length, uniqueAuthorCount: uniqueAuthors.size, phase4AssessmentCount: input.phase4Assessments?.length ?? 0, trendSnapshotCount: input.trendSnapshots?.length ?? 0, metricSnapshotCount: input.metricSnapshots?.length ?? 0 }, source: { provider: input.provider ?? "scrapebadger", cacheKeys: input.cacheKeys ?? [], creditsUsed: Math.max(0, input.creditsUsed ?? 0), capturedAt: input.capturedAt ?? new Date().toISOString(), rulesetVersion: input.rulesetVersion ?? "phase5-v2" }, limitations };
  return phase5ResultSchema.parse(result);
}

export { buildCoordinationGraph } from "./graph.ts";
export { analyzeNarrativeTrend } from "./narrative-trend.ts";
export { analyzePostBoost } from "./post-boost.ts";
export type { Phase5AnalysisInput, Phase5MetricSnapshot, Phase5TrendSnapshot, Phase5Tweet } from "./types.ts";
