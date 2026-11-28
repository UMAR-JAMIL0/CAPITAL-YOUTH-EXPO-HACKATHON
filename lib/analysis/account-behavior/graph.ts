import {
  accountBehaviorGraphSchema,
  accountBehaviorResultSchema,
  type AccountBehaviorGraph,
  type AccountBehaviorResult,
  type BehaviorGraphEdge,
  type BehaviorGraphNode,
} from "../../contracts/account-behavior.ts";
import type { NormalizedAccount, NormalizedTweet } from "../../contracts/source.ts";
import { normalizedAccountSchema, normalizedTweetSchema } from "../../contracts/source.ts";

/** The score at which the visual graph changes from observation to alert. */
export const ACCOUNT_BEHAVIOR_GRAPH_THRESHOLD = 60;

function toneForScore(score: number | null): AccountBehaviorGraph["tone"] {
  if (score === null) return "neutral";
  if (score >= ACCOUNT_BEHAVIOR_GRAPH_THRESHOLD) return "alert";
  if (score >= 30) return "watch";
  return "normal";
}

function distanceForSignal(botSignal: number | null): number {
  return botSignal === null ? 1 : Math.max(0, Math.min(1, 1 - botSignal / 100));
}

function signalBotScore(direction: "raises" | "lowers" | "context", strength: number, observed: boolean): number | null {
  if (!observed) return null;
  if (direction === "raises") return Math.round(strength * 100);
  if (direction === "lowers") return Math.round((1 - strength) * 100);
  return 50;
}

function accountMetadata(account: NormalizedAccount, tweets: NormalizedTweet[]): Record<string, string | number | boolean | null> {
  return {
    providerAccountId: account.providerId,
    username: account.username,
    displayName: account.displayName,
    createdAt: account.createdAt,
    followersCount: account.followersCount,
    followingCount: account.followingCount,
    tweetCount: account.tweetCount,
    observedTweets: tweets.filter((tweet) => !tweet.author || tweet.author.providerId === account.providerId).length,
  };
}

/**
 * Convert a scored assessment into a graph-friendly semantic projection.
 *
 * `botSignal` is intentionally explicit: it is the percentage of affinity to
 * the automation signal for a node, while `semanticDistance` is its inverse
 * (0 means closest to the bot pattern, 1 means farthest away). This lets a UI
 * animate a coherent graph state without duplicating scoring rules.
 */
export function buildAccountBehaviorGraph(
  account: unknown,
  tweets: unknown,
  input: AccountBehaviorResult | unknown,
): AccountBehaviorGraph | null {
  // Cache records are persisted as JSON and may outlive a schema revision. Do
  // a boundary parse before reading profile fields so a stale/malformed cache
  // degrades to a missing graph rather than taking down the account endpoint.
  const parsedAccount = normalizedAccountSchema.safeParse(account);
  if (!parsedAccount.success || !Array.isArray(tweets)) return null;
  const normalizedTweets: NormalizedTweet[] = [];
  for (const tweet of tweets) {
    const parsedTweet = normalizedTweetSchema.safeParse(tweet);
    if (!parsedTweet.success) return null;
    normalizedTweets.push(parsedTweet.data);
  }
  const parsed = accountBehaviorResultSchema.safeParse(input);
  if (!parsed.success) return null;
  const normalizedAccount = parsedAccount.data;
  const result = parsed.data;
  const assessments = result.assessments;
  const accountScore = assessments.length === 1
    ? assessments[0].score
    : assessments.length
      ? Math.round(assessments.reduce((total, assessment) => total + (assessment.score ?? 0), 0) / assessments.length)
      : null;
  const aggregateScore = result.aggregate.status === "elevated_automation_signals"
    ? Math.max(accountScore ?? 0, ACCOUNT_BEHAVIOR_GRAPH_THRESHOLD)
    : accountScore;
  const rootTone = result.aggregate.status === "elevated_automation_signals" ? "alert" : toneForScore(aggregateScore);
  const nodes: BehaviorGraphNode[] = [];
  const edges: BehaviorGraphEdge[] = [];
  const categoryNodes = new Map<string, BehaviorGraphNode>();

  for (const assessment of assessments) {
    const accountId = `account:${assessment.providerAccountId}`;
    nodes.push({
      id: accountId,
      label: `@${assessment.username}`,
      type: "account",
      category: null,
      direction: null,
      observed: true,
      score: assessment.score,
      botSignal: assessment.score,
      semanticDistance: distanceForSignal(assessment.score),
      tone: toneForScore(assessment.score),
      detail: `${assessment.label.replaceAll("_", " ")} · ${Math.round(assessment.confidence * 100)}% confidence`,
      metadata: accountMetadata(normalizedAccount, normalizedTweets),
    });

    const signalsByCategory = new Map<string, BehaviorGraphNode[]>();
    for (const signal of assessment.signals) {
      const botSignal = signalBotScore(signal.direction, signal.strength, signal.observed);
      const signalNode: BehaviorGraphNode = {
        id: `${accountId}:signal:${signal.code}`,
        label: signal.title,
        type: "signal",
        category: signal.category,
        direction: signal.direction,
        observed: signal.observed,
        score: botSignal,
        botSignal,
        semanticDistance: distanceForSignal(botSignal),
        tone: toneForScore(botSignal),
        detail: signal.explanation,
        metadata: {
          code: signal.code,
          strength: signal.strength,
          evidenceField: signal.evidence.field ?? null,
        },
      };
      nodes.push(signalNode);
      const categorySignals = signalsByCategory.get(signal.category) ?? [];
      categorySignals.push(signalNode);
      signalsByCategory.set(signal.category, categorySignals);
      edges.push({
        id: `${accountId}->${signalNode.id}`,
        source: accountId,
        target: signalNode.id,
        relation: "account_signal",
        semanticDistance: Math.abs((assessment.score ?? 50) - (botSignal ?? 50)) / 100,
      });
    }

    for (const [category, categorySignals] of signalsByCategory) {
      const categoryScore = Math.round(categorySignals.reduce((sum, node) => sum + (node.botSignal ?? 50), 0) / categorySignals.length);
      const categoryId = `${accountId}:category:${category}`;
      const categoryNode: BehaviorGraphNode = {
        id: categoryId,
        label: category,
        type: "category",
        category: category as BehaviorGraphNode["category"],
        direction: null,
        observed: categorySignals.some((node) => node.observed),
        score: categoryScore,
        botSignal: categoryScore,
        semanticDistance: distanceForSignal(categoryScore),
        tone: toneForScore(categoryScore),
        detail: `${categorySignals.length} observed signal${categorySignals.length === 1 ? "" : "s"}`,
        metadata: {},
      };
      nodes.push(categoryNode);
      categoryNodes.set(categoryId, categoryNode);
      edges.push({
        id: `${accountId}->${categoryId}`,
        source: accountId,
        target: categoryId,
        relation: "account_category",
        semanticDistance: Math.abs((assessment.score ?? 50) - categoryScore) / 100,
      });
      for (const signalNode of categorySignals) edges.push({
        id: `${categoryId}->${signalNode.id}`,
        source: categoryId,
        target: signalNode.id,
        relation: "category_signal",
        semanticDistance: Math.abs(categoryScore - (signalNode.botSignal ?? 50)) / 100,
      });
    }
  }

  // Keep the map construction explicit so future multi-account projections can
  // reuse category centroids without changing the response contract.
  void categoryNodes;
  return accountBehaviorGraphSchema.parse({
    version: 1,
    threshold: ACCOUNT_BEHAVIOR_GRAPH_THRESHOLD,
    score: aggregateScore,
    isAboveThreshold: aggregateScore !== null && aggregateScore >= ACCOUNT_BEHAVIOR_GRAPH_THRESHOLD,
    tone: rootTone,
    nodes,
    edges,
  });
}
