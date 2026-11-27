import type { Phase5Evidence, PostBoostAssessment } from "../../contracts/phase5-coordination.ts";
import { mean, minutesBetween, characterSimilarity, tokenJaccard, eligibleForNearDuplicate } from "./similarity.ts";
import type { Phase5AnalysisInput } from "./types.ts";

function ev(input: Omit<Phase5Evidence, "accountIds" | "tweetIds" | "sourceEndpoint" | "snapshotId"> & Partial<Pick<Phase5Evidence, "accountIds" | "tweetIds" | "sourceEndpoint" | "snapshotId">>): Phase5Evidence { return { accountIds: [], tweetIds: [], sourceEndpoint: null, snapshotId: null, ...input }; }

function overlap(left: string[], right: string[]): number { const a = new Set(left); const b = new Set(right); if (!a.size || !b.size) return 0; return [...a].filter((value) => b.has(value)).length / Math.min(a.size, b.size); }

export function analyzePostBoost(input: Phase5AnalysisInput): PostBoostAssessment {
  const retweeters = input.retweeters ?? [];
  const replies = input.replies ?? [];
  const quotes = input.quotes ?? [];
  const favoriters = input.favoriters ?? [];
  const related = [...(input.relatedTweets ?? []), ...(input.searchLatest ?? []), ...(input.searchTop ?? [])];
  const evidence: Phase5Evidence[] = [];
  const limitations: string[] = [];
  const participantCounts = { retweeters: retweeters.length, replies: replies.length, quotes: quotes.length, favoriters: favoriters.length, relatedTweets: related.length };
  const allAccounts = new Set([...retweeters, ...replies.map((tweet) => tweet.author), ...quotes.map((tweet) => tweet.author), ...related.map((tweet) => tweet.author)].filter((account): account is NonNullable<typeof account> => Boolean(account)).map((account) => account.providerId));
  const surfaces = [retweeters.length > 0, replies.length > 0, quotes.length > 0, favoriters.length > 0].filter(Boolean).length;
  if (surfaces < 2 || allAccounts.size < 5) limitations.push("insufficient_participant_surfaces");
  const times = [...replies, ...quotes, ...related].filter((tweet) => tweet.createdAt);
  const deltas: number[] = []; for (let i = 0; i < times.length; i += 1) for (let j = i + 1; j < times.length; j += 1) { const delta = minutesBetween(times[i].createdAt, times[j].createdAt); if (delta !== null) deltas.push(delta); }
  const timing = deltas.length ? Math.min(100, Math.round((deltas.filter((value) => value <= 30).length / deltas.length) * 100)) : null;
  if (timing !== null && timing >= 50) evidence.push(ev({ code: "boost_timing", category: "timing", direction: "supports_boost", strength: timing / 100, title: "Synchronized participant timing", explanation: "Many comparable reply, quote, or related-post pairs were created within 30 minutes.", values: { timing, comparablePairs: deltas.length } })); else if (timing === null) limitations.push("boost_timing_unavailable");
  const idsBySurface = { retweeters: retweeters.map((account) => account.providerId), replies: replies.map((tweet) => tweet.author?.providerId).filter((id): id is string => Boolean(id)), quotes: quotes.map((tweet) => tweet.author?.providerId).filter((id): id is string => Boolean(id)), favoriters: favoriters.map((account) => account.providerId) };
  const overlaps = [overlap(idsBySurface.retweeters, idsBySurface.replies), overlap(idsBySurface.retweeters, idsBySurface.quotes), overlap(idsBySurface.retweeters, idsBySurface.favoriters)].filter((value) => value > 0);
  const crossSurfaceOverlap = overlaps.length ? Math.round((mean(overlaps) ?? 0) * 100) : null;
  if (crossSurfaceOverlap !== null && crossSurfaceOverlap >= 50) evidence.push(ev({ code: "cross_surface_overlap", category: "engagement", direction: "supports_boost", strength: crossSurfaceOverlap / 100, title: "Participant overlap across surfaces", explanation: "A substantial share of sampled accounts appears across multiple engagement surfaces.", values: { crossSurfaceOverlap } }));
  const concentration = allAccounts.size ? Math.max(retweeters.length, replies.length, quotes.length, favoriters.length) / allAccounts.size : null;
  const concentrationScore = concentration === null ? null : Math.min(100, Math.round(concentration * 100));
  if (concentrationScore !== null && concentrationScore >= 60) evidence.push(ev({ code: "participant_concentration", category: "engagement", direction: "supports_boost", strength: concentrationScore / 100, title: "Concentrated participant sample", explanation: "One observed engagement surface contains many participants relative to the unique sampled set.", values: { concentrationScore, uniqueAccounts: allAccounts.size } }));
  const contentTweets = [...replies, ...quotes, ...related].filter(eligibleForNearDuplicate);
  let duplicatePairs = 0; for (let i = 0; i < contentTweets.length; i += 1) for (let j = i + 1; j < contentTweets.length; j += 1) if (Math.max(tokenJaccard(contentTweets[i].text, contentTweets[j].text), characterSimilarity(contentTweets[i].text, contentTweets[j].text)) >= 0.85) duplicatePairs += 1;
  const contentTemplating = contentTweets.length > 1 ? Math.min(100, Math.round((duplicatePairs / (contentTweets.length * (contentTweets.length - 1) / 2)) * 100)) : null;
  if (contentTemplating !== null && contentTemplating >= 20) evidence.push(ev({ code: "boost_templating", category: "content", direction: "supports_boost", strength: contentTemplating / 100, title: "Repeated participant wording", explanation: "Some sampled replies, quotes, or related posts use near-duplicate wording.", values: { contentTemplating, duplicatePairs } }));
  const highAutomation = [...allAccounts].filter((id) => input.phase4Assessments?.find((assessment) => assessment.providerAccountId === id)?.label === "high_likelihood").length;
  const accountContext = allAccounts.size ? Math.min(100, Math.round((highAutomation / allAccounts.size) * 100)) : null;
  if (accountContext !== null && highAutomation >= 3 && accountContext >= 20) evidence.push(ev({ code: "boost_automation_context", category: "account", direction: "supports_boost", strength: accountContext / 100, title: "Automation-likelihood context", explanation: "Several observed participants have elevated Phase 4 automation-likelihood assessments; this is supporting context only.", values: { highAutomation, participantCount: allAccounts.size } }));
  const independentResponses = replies.length + quotes.length ? Math.min(100, Math.round((new Set([...replies, ...quotes].map((tweet) => tweet.author?.providerId + ":" + tweet.text.slice(0, 40))).size / (replies.length + quotes.length)) * 100)) : null;
  const metricSnapshotCount = input.metricSnapshots?.length ?? 0;
  const velocityAvailable = metricSnapshotCount >= 2;
  if (!velocityAvailable) limitations.push("metric_velocity_unavailable");
  const trendAlignment = input.trendSnapshots?.some((snapshot) => (snapshot.matchedTopics?.length ?? 0) > 0) ? 25 : input.trendSnapshots?.length ? 50 : null;
  const factorScores = { timing, concentration: concentrationScore, contentTemplating, accountContext, independentResponses, crossSurfaceOverlap, trendAlignment };
  const weighted = [timing === null ? null : timing * 0.2, concentrationScore === null ? null : concentrationScore * 0.2, contentTemplating === null ? null : contentTemplating * 0.2, accountContext === null ? null : accountContext * 0.15, independentResponses === null ? null : (100 - independentResponses) * 0.1, crossSurfaceOverlap === null ? null : crossSurfaceOverlap * 0.1, trendAlignment === null ? null : trendAlignment * 0.05].filter((value): value is number => value !== null);
  const score = weighted.length ? Math.round(weighted.reduce((sum, value) => sum + value, 0)) : null;
  let confidence = Math.min(1, 0.25 + Math.min(0.25, allAccounts.size / 40) + (surfaces >= 3 ? 0.2 : surfaces * 0.08) + (deltas.length >= 4 ? 0.15 : 0) + (contentTweets.length >= 4 ? 0.1 : 0));
  if (limitations.length) confidence = Math.max(0, confidence - limitations.length * 0.08);
  const factorCount = [timing, concentrationScore, contentTemplating, accountContext, crossSurfaceOverlap].filter((value): value is number => value !== null && value >= 40).length;
  const status = surfaces < 2 || allAccounts.size < 5 ? "insufficient_data" : score === null ? "insufficient_data" : score >= 65 && factorCount >= 3 && confidence >= 0.6 ? "elevated_boost_signals" : score >= 35 ? "mixed_boost_signals" : "low_boost_signals";
  return { status, score, confidence, factorScores, observed: { focalMetrics: { favorites: input.post?.metrics.favorites ?? null, reposts: input.post?.metrics.reposts ?? null, replies: input.post?.metrics.replies ?? null, quotes: input.post?.metrics.quotes ?? null, views: input.post?.metrics.views ?? null }, participantCounts, snapshotCount: metricSnapshotCount, velocityAvailable }, evidence, limitations };
}
