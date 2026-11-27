import type { AccountBehaviorAssessment } from "../../contracts/account-behavior.ts";
import type { NormalizedAccount, NormalizedTweet } from "../../contracts/source.ts";
import type { CoordinationCluster, CoordinationEdge, CoordinationNode, Phase5Evidence, Phase5Graph } from "../../contracts/phase5-coordination.ts";
import { characterSimilarity, eligibleForNearDuplicate, mediaKeys, minutesBetween, normalizedUrls, tokenJaccard } from "./similarity.ts";
import type { Phase5SampleTweet } from "./types.ts";

function evidence(input: Omit<Phase5Evidence, "accountIds" | "tweetIds" | "sourceEndpoint" | "snapshotId"> & Partial<Pick<Phase5Evidence, "accountIds" | "tweetIds" | "sourceEndpoint" | "snapshotId">>): Phase5Evidence {
  return { accountIds: [], tweetIds: [], sourceEndpoint: null, snapshotId: null, ...input };
}

function roleForAccount(account: NormalizedAccount, surfaces: string[]): CoordinationNode["role"] {
  if (account.sourceRole === "author") return "author";
  if (surfaces.includes("retweeters")) return "retweeter";
  if (surfaces.includes("quotes")) return "quoter";
  if (surfaces.includes("replies")) return "replier";
  if (surfaces.includes("favoriters")) return "favoriter";
  return "related";
}

function accountNode(account: NormalizedAccount, tweets: Phase5SampleTweet[], phase4: Map<string, AccountBehaviorAssessment>): CoordinationNode {
  const accountTweets = tweets.filter((tweet) => tweet.author?.providerId === account.providerId);
  const surfaces = accountTweets.flatMap((tweet) => tweet.sourceSurfaces);
  const assessment = phase4.get(account.providerId);
  return {
    id: account.providerId,
    providerAccountId: account.providerId,
    username: account.username,
    displayName: account.displayName,
    role: roleForAccount(account, surfaces),
    profileImageUrl: account.profileImageUrl,
    automationScore: assessment?.score ?? null,
    automationLabel: assessment?.label ?? null,
    relatedTweetIds: accountTweets.map((tweet) => tweet.providerId).sort(),
  };
}

function unionFind(ids: string[]) {
  const parent = new Map(ids.map((id) => [id, id]));
  function find(id: string): string {
    const current = parent.get(id) ?? id;
    if (current === id) return id;
    const root = find(current);
    parent.set(id, root);
    return root;
  }
  function join(left: string, right: string) { const a = find(left); const b = find(right); if (a !== b) parent.set(b, a); }
  return { find, join };
}

export type GraphInput = {
  post: NormalizedTweet | null;
  retweeters: NormalizedAccount[];
  tweets: Phase5SampleTweet[];
  favoriters: NormalizedAccount[];
  phase4: Map<string, AccountBehaviorAssessment>;
};

export type GraphOutput = { graph: Phase5Graph; scoredEdges: CoordinationEdge[]; nodes: CoordinationNode[] };

function addSignal(signals: Phase5Evidence[], signal: Phase5Evidence) {
  if (!signals.some((item) => item.code === signal.code && item.accountIds.join(",") === signal.accountIds.join(",") && item.tweetIds.join(",") === signal.tweetIds.join(","))) signals.push(signal);
}

function pairEdge(left: Phase5SampleTweet, right: Phase5SampleTweet, phase4: Map<string, AccountBehaviorAssessment>): CoordinationEdge | null {
  const leftId = left.author?.providerId;
  const rightId = right.author?.providerId;
  if (!leftId || !rightId || leftId === rightId) return null;
  const signals: Phase5Evidence[] = [];
  let score = 0;
  const tweetIds = [left.providerId, right.providerId].sort();
  if (eligibleForNearDuplicate(left) && eligibleForNearDuplicate(right)) {
    const token = tokenJaccard(left.text, right.text);
    const chars = characterSimilarity(left.text, right.text);
    const similarity = Math.max(token, chars);
    if (similarity >= 0.7) {
      score += similarity >= 0.85 ? 30 : 20;
      addSignal(signals, evidence({ code: "near_duplicate_text", category: "content", direction: "supports_coordination", strength: similarity, title: "Near-duplicate wording", explanation: "Two accounts used highly similar normalized wording.", values: { tokenSimilarity: token, characterSimilarity: chars }, accountIds: [leftId, rightId].sort(), tweetIds }));
    }
  }
  const sharedUrls = normalizedUrls(left).filter((url) => normalizedUrls(right).includes(url));
  const sharedMedia = mediaKeys(left).filter((key) => mediaKeys(right).includes(key));
  if (sharedUrls.length) {
    score += 15;
    addSignal(signals, evidence({ code: "shared_url", category: "content", direction: "supports_coordination", strength: 0.7, title: "Shared expanded URL", explanation: "The accounts posted the same normalized external URL.", values: { count: sharedUrls.length }, accountIds: [leftId, rightId].sort(), tweetIds }));
  }
  if (sharedMedia.length) {
    score += 10;
    addSignal(signals, evidence({ code: "shared_media", category: "content", direction: "supports_coordination", strength: 0.7, title: "Shared media", explanation: "The accounts referenced the same normalized media key or URL.", values: { count: sharedMedia.length }, accountIds: [leftId, rightId].sort(), tweetIds }));
  }
  const minutes = minutesBetween(left.createdAt, right.createdAt);
  if (minutes !== null && minutes <= 120) {
    score += minutes <= 30 ? 20 : 10;
    addSignal(signals, evidence({ code: "temporal_similarity", category: "timing", direction: "supports_coordination", strength: minutes <= 30 ? 1 : 0.6, title: "Close posting times", explanation: "The observed posts were created close together in time.", values: { minutes }, accountIds: [leftId, rightId].sort(), tweetIds }));
  }
  const leftAssessment = phase4.get(leftId);
  const rightAssessment = phase4.get(rightId);
  if (leftAssessment?.label === "high_likelihood" && rightAssessment?.label === "high_likelihood") {
    score += 15;
    addSignal(signals, evidence({ code: "automation_context", category: "account", direction: "supports_coordination", strength: 0.65, title: "Automation-likelihood context", explanation: "Both accounts have elevated automation-likelihood assessments from Phase 4; this is supporting context only.", values: { leftScore: leftAssessment.score, rightScore: rightAssessment.score }, accountIds: [leftId, rightId].sort(), tweetIds }));
  }
  const independentCategories = new Set(signals.map((signal) => signal.category)).size;
  if (score < 30 && independentCategories < 2) return null;
  const relation = signals.some((signal) => signal.code === "near_duplicate_text") ? "similar_content" : signals.some((signal) => signal.code === "shared_media") ? "shared_media" : signals.some((signal) => signal.code === "shared_url") ? "shared_url" : "temporal_similarity";
  return { id: `similarity:${leftId}:${rightId}`, sourceAccountId: leftId, targetAccountId: rightId, relation, score: Math.min(100, score), signals, evidenceTweetIds: tweetIds };
}

export function buildCoordinationGraph(input: GraphInput): GraphOutput {
  const accountMap = new Map<string, NormalizedAccount>();
  if (input.post?.author) accountMap.set(input.post.author.providerId, input.post.author);
  for (const account of [...input.retweeters, ...input.favoriters]) accountMap.set(account.providerId, accountMap.get(account.providerId) ?? account);
  for (const tweet of input.tweets) if (tweet.author) accountMap.set(tweet.author.providerId, accountMap.get(tweet.author.providerId) ?? tweet.author);
  const structuralEdges: CoordinationEdge[] = [];
  if (input.post?.author) {
    for (const account of input.retweeters) {
      structuralEdges.push({ id: `amplifies:${input.post.author.providerId}:${account.providerId}`, sourceAccountId: input.post.author.providerId, targetAccountId: account.providerId, relation: "amplifies", score: 0, signals: [evidence({ code: "retweeter_membership", category: "engagement", direction: "context", strength: 1, title: "Returned as a retweeter", explanation: "This account appeared in the provider's retweeter sample for the focal post.", values: {}, accountIds: [account.providerId], tweetIds: input.post ? [input.post.providerId] : [] })], evidenceTweetIds: input.post ? [input.post.providerId] : [] });
    }
  }
  const scoredEdges: CoordinationEdge[] = [];
  for (let i = 0; i < input.tweets.length; i += 1) for (let j = i + 1; j < input.tweets.length; j += 1) {
    const edge = pairEdge(input.tweets[i], input.tweets[j], input.phase4);
    if (edge) scoredEdges.push(edge);
  }
  const allEdges = [...structuralEdges, ...scoredEdges].sort((a, b) => a.id.localeCompare(b.id));
  const nodes = [...accountMap.values()].map((account) => accountNode(account, input.tweets, input.phase4)).sort((a, b) => a.id.localeCompare(b.id));
  const ids = nodes.filter((node) => node.role !== "author").map((node) => node.id);
  const uf = unionFind(ids);
  for (const edge of scoredEdges) if (ids.includes(edge.sourceAccountId) && ids.includes(edge.targetAccountId)) uf.join(edge.sourceAccountId, edge.targetAccountId);
  const groups = new Map<string, string[]>();
  for (const id of ids) { const root = uf.find(id); groups.set(root, [...(groups.get(root) ?? []), id]); }
  const clusters: CoordinationCluster[] = [];
  for (const members of groups.values()) {
    if (members.length < 3) continue;
    const internal = scoredEdges.filter((edge) => members.includes(edge.sourceAccountId) && members.includes(edge.targetAccountId));
    const possible = members.length * (members.length - 1) / 2;
    const density = possible ? Math.min(1, internal.length / possible) : 0;
    const mean = internal.length ? internal.reduce((sum, edge) => sum + edge.score, 0) / internal.length : 0;
    const clusterEdges = internal.map((edge) => edge.id).sort();
    const signals = internal.flatMap((edge) => edge.signals).filter((signal, index, array) => array.findIndex((item) => item.code === signal.code) === index).slice(0, 8);
    clusters.push({ id: `cluster:${members.slice().sort().join(":")}`, memberAccountIds: members.slice().sort(), edgeIds: clusterEdges, score: Math.min(100, Math.round(mean * 0.7 + density * 30)), density, signals, summary: `${members.length} sampled accounts share ${internal.length} scored relationship edges.` });
  }
  clusters.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const evidenceSurfaceCounts: Record<string, number> = {};
  for (const tweet of input.tweets) for (const surface of tweet.sourceSurfaces) evidenceSurfaceCounts[surface] = (evidenceSurfaceCounts[surface] ?? 0) + 1;
  return { graph: { nodes, edges: allEdges, clusters, rootPostId: input.post?.providerId ?? null, evidenceSurfaceCounts }, scoredEdges, nodes };
}
