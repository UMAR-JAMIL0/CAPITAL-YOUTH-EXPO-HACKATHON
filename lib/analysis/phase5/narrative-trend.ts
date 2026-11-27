import type { AccountBehaviorAssessment } from "../../contracts/account-behavior.ts";
import type { Phase5Evidence, NarrativeTrendAssessment } from "../../contracts/phase5-coordination.ts";
import { buildCoordinationGraph } from "./graph.ts";
import { characterSimilarity, eligibleForNearDuplicate, mean, minutesBetween, normalizePhase5Text, normalizedUrls, tokenJaccard } from "./similarity.ts";
import type { Phase5AnalysisInput, Phase5PreparedInput, Phase5SampleTweet, Phase5Tweet } from "./types.ts";

function ev(input: Omit<Phase5Evidence, "accountIds" | "tweetIds" | "sourceEndpoint" | "snapshotId"> & Partial<Pick<Phase5Evidence, "accountIds" | "tweetIds" | "sourceEndpoint" | "snapshotId">>): Phase5Evidence {
  return { accountIds: [], tweetIds: [], sourceEndpoint: null, snapshotId: null, ...input };
}

function prepare(input: Phase5AnalysisInput): Phase5PreparedInput {
  const groups = new Map<string, Phase5SampleTweet>();
  const add = (tweets: Phase5Tweet[] | undefined, surface: string) => {
    for (const tweet of tweets ?? []) {
      const existing = groups.get(tweet.providerId);
      groups.set(tweet.providerId, existing ? { ...existing, sourceSurfaces: [...new Set([...existing.sourceSurfaces, surface])] } : { ...tweet, sourceSurfaces: [...new Set([...(tweet.sourceSurfaces ?? []), surface])] });
    }
  };
  if (input.post) groups.set(input.post.providerId, { ...input.post, sourceSurfaces: ["focal_post"] });
  add(input.relatedTweets, "related_search"); add(input.searchLatest, "search_latest"); add(input.searchTop, "search_top"); add(input.replies, "replies"); add(input.quotes, "quotes"); add(input.similarTweets, "similar");
  const accountMap = new Map<string, import("../../contracts/source.ts").NormalizedAccount>();
  if (input.post?.author) accountMap.set(input.post.author.providerId, input.post.author);
  for (const account of [...(input.retweeters ?? []), ...(input.favoriters ?? [])]) accountMap.set(account.providerId, accountMap.get(account.providerId) ?? account);
  for (const tweet of groups.values()) if (tweet.author) accountMap.set(tweet.author.providerId, accountMap.get(tweet.author.providerId) ?? tweet.author);
  return { ...input, sampleTweets: [...groups.values()].sort((a, b) => a.providerId.localeCompare(b.providerId)), accounts: [...accountMap.values()].sort((a, b) => a.providerId.localeCompare(b.providerId)), accountById: accountMap, phase4ById: new Map((input.phase4Assessments ?? []).map((assessment) => [assessment.providerAccountId, assessment])), surfaceCounts: [...groups.values()].flatMap((tweet) => tweet.sourceSurfaces).reduce<Record<string, number>>((counts, surface) => { counts[surface] = (counts[surface] ?? 0) + 1; return counts; }, {}) };
}

function uniqueAuthors(tweets: Phase5SampleTweet[]): string[] { return [...new Set(tweets.map((tweet) => tweet.author?.providerId).filter((id): id is string => Boolean(id)))]; }

export function analyzeNarrativeTrend(input: Phase5AnalysisInput): NarrativeTrendAssessment {
  const prepared = prepare(input);
  const tweets = prepared.sampleTweets.filter((tweet) => tweet.sourceSurfaces.some((surface) => surface !== "focal_post"));
  const authors = uniqueAuthors(tweets);
  const evidence: Phase5Evidence[] = [];
  const limitations: string[] = [];
  const wording = new Map<string, Phase5SampleTweet[]>();
  for (const tweet of tweets) { const key = normalizePhase5Text(tweet.text); if (key) wording.set(key, [...(wording.get(key) ?? []), tweet]); }
  const wordingClusterCount = wording.size;
  const authorShare = authors.length / Math.max(1, tweets.length);
  const maxAuthorCount = Math.max(0, ...authors.map((id) => tweets.filter((tweet) => tweet.author?.providerId === id).length));
  const concentration = maxAuthorCount / Math.max(1, tweets.length);
  const sourceCount = Object.keys(prepared.surfaceCounts).filter((surface) => surface !== "focal_post").length;
  const timed = tweets.filter((tweet) => tweet.createdAt);
  const timingPairs: number[] = [];
  for (let i = 0; i < timed.length; i += 1) for (let j = i + 1; j < timed.length; j += 1) { const minutes = minutesBetween(timed[i].createdAt, timed[j].createdAt); if (minutes !== null) timingPairs.push(minutes); }
  const closeRatio = timingPairs.length ? timingPairs.filter((minutes) => minutes <= 30).length / timingPairs.length : null;
  const variedRatio = tweets.length ? wordingClusterCount / tweets.length : 0;
  const trendMatches = (input.trendSnapshots ?? []).reduce((sum, snapshot) => sum + (snapshot.matchedTopics?.length ?? 0), 0);
  if (tweets.length < 8 || authors.length < 4) limitations.push("small_narrative_sample");
  if (!timed.length || timed.length < 2) limitations.push("timing_unavailable");
  if ((input.trendSnapshots ?? []).length < 1) limitations.push("trend_snapshot_unavailable");
  if (tweets.length && authorShare >= 0.65) evidence.push(ev({ code: "author_breadth", category: "trend", direction: "supports_broad_trend", strength: Math.min(1, authorShare), title: "Multiple narrative authors", explanation: "The sampled narrative includes many distinct authors relative to sampled tweets.", values: { uniqueAuthors: authors.length, tweets: tweets.length, authorShare } }));
  if (variedRatio >= 0.6) evidence.push(ev({ code: "wording_diversity", category: "content", direction: "supports_broad_trend", strength: variedRatio, title: "Varied wording", explanation: "The sampled narrative contains multiple normalized wording families.", values: { wordingClusterCount, tweetCount: tweets.length, variedRatio } }));
  if (sourceCount >= 3) evidence.push(ev({ code: "surface_diversity", category: "engagement", direction: "supports_broad_trend", strength: Math.min(1, sourceCount / 4), title: "Multiple evidence surfaces", explanation: "The narrative appears across more than one public response surface.", values: { sourceCount } }));
  if (trendMatches > 0) evidence.push(ev({ code: "trend_match", category: "trend", direction: "supports_broad_trend", strength: Math.min(1, trendMatches / 3), title: "Trend snapshot match", explanation: "The normalized narrative matched one or more supplied trend topics at capture time.", values: { trendMatches } }));
  if (concentration >= 0.6) evidence.push(ev({ code: "author_concentration", category: "engagement", direction: "supports_coordination", strength: concentration, title: "Author concentration", explanation: "A large share of sampled narrative tweets came from one author.", values: { concentration, maxAuthorCount } }));
  if (closeRatio !== null && closeRatio >= 0.35) evidence.push(ev({ code: "synchronized_burst", category: "timing", direction: "supports_coordination", strength: closeRatio, title: "Synchronized posting window", explanation: "A substantial share of comparable tweet pairs were created within 30 minutes.", values: { closeRatio, comparablePairs: timingPairs.length } }));
  const duplicatePairs = tweets.filter(eligibleForNearDuplicate).reduce((count, tweet, index, array) => count + array.slice(index + 1).filter((other) => Math.max(tokenJaccard(tweet.text, other.text), characterSimilarity(tweet.text, other.text)) >= 0.85).length, 0);
  if (duplicatePairs > 0) evidence.push(ev({ code: "near_duplicate_text", category: "content", direction: "supports_coordination", strength: Math.min(1, duplicatePairs / Math.max(1, tweets.length)), title: "Repeated wording across accounts", explanation: "Some sampled narrative tweets use highly similar normalized wording.", values: { duplicatePairs } }));
  const urlCounts = new Map<string, number>(); for (const tweet of tweets) for (const url of normalizedUrls(tweet)) urlCounts.set(url, (urlCounts.get(url) ?? 0) + 1);
  const repeatedUrls = [...urlCounts.values()].filter((count) => count > 1).length;
  if (repeatedUrls > 0) evidence.push(ev({ code: "shared_urls", category: "content", direction: "supports_coordination", strength: Math.min(1, repeatedUrls / Math.max(1, urlCounts.size)), title: "Shared external assets", explanation: "Multiple sampled tweets referenced the same normalized external URL.", values: { repeatedUrls } }));
  const highAutomation = authors.filter((id) => prepared.phase4ById.get(id)?.label === "high_likelihood").length;
  if (highAutomation >= 3 && highAutomation / Math.max(1, authors.length) >= 0.2) evidence.push(ev({ code: "automation_context", category: "account", direction: "supports_coordination", strength: Math.min(1, highAutomation / Math.max(1, authors.length)), title: "Automation-likelihood context", explanation: "Several narrative participants have elevated Phase 4 automation-likelihood assessments; this is supporting context only.", values: { highAutomation, authors: authors.length } }));
  const broadFamilies = [authorShare >= 0.65, variedRatio >= 0.6, sourceCount >= 3, trendMatches > 0].filter(Boolean).length;
  const coordFamilies = [duplicatePairs > 0, repeatedUrls > 0, closeRatio !== null && closeRatio >= 0.35, concentration >= 0.6, highAutomation >= 3].filter(Boolean).length;
  const broad = Math.min(100, Math.round((authorShare * 25) + (variedRatio * 20) + (sourceCount >= 3 ? 15 : sourceCount * 5) + (trendMatches > 0 ? 15 : 0) + (timed.length >= 4 ? 10 : 0)));
  const coordinated = Math.min(100, Math.round((duplicatePairs > 0 ? 25 : 0) + (repeatedUrls > 0 ? 20 : 0) + (closeRatio !== null ? closeRatio * 20 : 0) + (concentration >= 0.6 ? 15 : concentration * 15) + (highAutomation >= 3 ? 10 : 0)));
  let confidence = Math.min(1, 0.25 + Math.min(0.3, tweets.length / 30) + Math.min(0.2, authors.length / 20) + (timed.length >= 4 ? 0.15 : 0) + ((input.trendSnapshots ?? []).length ? 0.1 : 0));
  if (limitations.length) confidence = Math.max(0, confidence - limitations.length * 0.08);
  const status = tweets.length < 8 || authors.length < 4 ? "insufficient_data" : broad >= 60 && coordinated < 50 && confidence >= 0.55 && broadFamilies >= 3 ? "likely_broad_trend_signals" : coordinated >= 60 && broad < 60 && confidence >= 0.55 && authors.filter((id) => id !== input.post?.author?.providerId).length >= 3 && coordFamilies >= 2 ? "likely_coordinated_amplification_signals" : "mixed_evidence";
  return { status, broadTrendScore: tweets.length ? broad : null, coordinatedAmplificationScore: tweets.length ? coordinated : null, confidence, sample: { tweetCount: tweets.length, uniqueAuthorCount: authors.length, sourceCounts: prepared.surfaceCounts, snapshotCount: (input.metricSnapshots?.length ?? 0) + (input.trendSnapshots?.length ?? 0), trendMatches, wordingClusterCount }, evidence, limitations };
}
