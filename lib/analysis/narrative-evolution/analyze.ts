import { createHash } from "node:crypto";
import type { NormalizedTweet } from "../../contracts/source.ts";
import {
  narrativeEvolutionResultSchema,
  type NarrativeEvolutionResult,
  type NarrativeMilestone,
  type NarrativeQueryDefinition,
  type NarrativeTopic,
  type NarrativeSnapshotComparison,
} from "../../contracts/narrative-evolution.ts";
import { normalizePhase5Text, textTokens, tokenJaccard } from "../phase5/similarity.ts";
import type { NarrativeEvolutionInput, NarrativeSnapshotInput, NarrativeSnapshotTweet } from "./types.ts";

type Observation = {
  tweet: NormalizedTweet;
  surfaces: Set<string>;
  snapshotIds: Set<string>;
  capturedAt: Set<string>;
};

type TopicGroup = { id: string; tweets: Observation[]; language: string | null };

const STOP_WORDS = new Set([
  "about", "after", "again", "against", "also", "because", "been", "before", "being", "between", "both",
  "could", "does", "doing", "each", "from", "have", "having", "into", "just", "more", "most", "only",
  "other", "over", "same", "some", "such", "than", "that", "their", "them", "then", "there", "these",
  "they", "this", "those", "through", "under", "very", "what", "when", "where", "which", "while", "will",
  "with", "would", "your", "https", "http", "com", "www",
]);

function stableId(prefix: string, value: string): string {
  return `${prefix}-${createHash("sha256").update(value).digest("hex").slice(0, 16)}`;
}

function compareStrings(left: string, right: string): number {
  return left.localeCompare(right);
}

function validIso(value: string | null): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function informativeTokens(text: string): string[] {
  return textTokens(text).filter((token) => token.length > 2 && !STOP_WORDS.has(token) && !/^\d+$/.test(token));
}

function normalizedDomains(tweet: NormalizedTweet): string[] {
  return tweet.urls.flatMap((value) => {
    try {
      const domain = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
      return domain ? [domain] : [];
    } catch {
      return [];
    }
  });
}

function flattenSnapshots(snapshots: NarrativeSnapshotInput[]): Observation[] {
  const deduped = new Map<string, Observation>();
  for (const snapshot of snapshots) {
    const capturedAt = validIso(snapshot.capturedAt);
    for (const row of snapshot.tweets) {
      const tweet = row.tweet;
      const previous = deduped.get(tweet.providerId);
      if (previous) {
        previous.surfaces.add(row.sourceSurface);
        previous.snapshotIds.add(snapshot.snapshotId);
        if (capturedAt) previous.capturedAt.add(capturedAt);
      } else {
        deduped.set(tweet.providerId, {
          tweet,
          surfaces: new Set([row.sourceSurface]),
          snapshotIds: new Set([snapshot.snapshotId]),
          capturedAt: new Set(capturedAt ? [capturedAt] : []),
        });
      }
    }
  }
  return [...deduped.values()].sort((a, b) => {
    const aTime = validIso(a.tweet.createdAt) ?? "9999";
    const bTime = validIso(b.tweet.createdAt) ?? "9999";
    return aTime.localeCompare(bTime) || a.tweet.providerId.localeCompare(b.tweet.providerId);
  });
}

function jaccardTokens(left: string[], right: string[]): number {
  const a = new Set(left);
  const b = new Set(right);
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const token of a) if (b.has(token)) common += 1;
  return common / new Set([...a, ...b]).size;
}

function buildTopicGroups(observations: Observation[]): TopicGroup[] {
  const groups: TopicGroup[] = [];
  for (const observation of observations) {
    const language = observation.tweet.language?.toLowerCase() ?? null;
    const text = normalizePhase5Text(observation.tweet.text);
    const tokens = informativeTokens(text);
    let target: TopicGroup | undefined;
    let best = 0;
    for (const group of groups) {
      if (group.language !== language) continue;
      const representative = group.tweets[0].tweet;
      const similarity = Math.max(
        tokenJaccard(text, normalizePhase5Text(representative.text)),
        jaccardTokens(tokens, informativeTokens(representative.text)),
      );
      if (similarity > best) { best = similarity; target = group; }
    }
    if (target && best >= 0.34) target.tweets.push(observation);
    else groups.push({ id: "", tweets: [observation], language });
  }
  return groups.map((group) => {
    const stableKey = [...group.tweets.map((entry) => entry.tweet.providerId)].sort(compareStrings).join("|");
    return { ...group, id: stableId("topic", stableKey) };
  });
}

function topTerms(tweets: Observation[], limit = 5): string[] {
  const counts = new Map<string, number>();
  for (const { tweet } of tweets) {
    for (const token of new Set(informativeTokens(tweet.text))) counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term]) => term);
}

function firstLast(tweets: Observation[]): { first: string | null; last: string | null } {
  const dates = tweets.map((entry) => validIso(entry.tweet.createdAt)).filter((value): value is string => Boolean(value)).sort();
  return { first: dates[0] ?? null, last: dates.at(-1) ?? null };
}

function labelFor(terms: string[], tweets: Observation[]): string {
  if (terms.length) return terms.slice(0, 3).join(" / ");
  const text = tweets[0]?.tweet.text.trim();
  return text ? text.slice(0, 72) : "Unlabeled topic";
}

function topicForGroup(group: TopicGroup): NarrativeTopic {
  const authors = new Set(group.tweets.map((entry) => entry.tweet.author?.providerId).filter((id): id is string => Boolean(id)));
  const terms = topTerms(group.tweets);
  const times = firstLast(group.tweets);
  const tweetIds = group.tweets.map((entry) => entry.tweet.providerId);
  const sourceDomains = [...new Set(group.tweets.flatMap((entry) => normalizedDomains(entry.tweet)))].sort();
  return {
    id: group.id,
    label: labelFor(terms, group.tweets),
    language: group.language,
    firstObservedAt: times.first,
    lastObservedAt: times.last,
    tweetCount: group.tweets.length,
    authorCount: authors.size,
    representativeTweetIds: tweetIds.slice(0, 5),
    terms,
    sourceDomains,
  };
}

function topicMilestones(group: TopicGroup, topic: NarrativeTopic): NarrativeMilestone[] {
  const milestones: NarrativeMilestone[] = [];
  const sorted = [...group.tweets].sort((a, b) => (validIso(a.tweet.createdAt) ?? "9999").localeCompare(validIso(b.tweet.createdAt) ?? "9999") || a.tweet.providerId.localeCompare(b.tweet.providerId));
  const first = sorted[0];
  const firstTime = validIso(first?.tweet.createdAt ?? null);
  if (first) {
    milestones.push({
      id: stableId("milestone-first", `${topic.id}:${first.tweet.providerId}`),
      observedAt: firstTime,
      title: `Topic first observed: ${topic.label}`,
      description: `This topic is first observed in the available sample at ${firstTime ?? "an unknown time"}. This is not a claim about when the topic first appeared publicly.`,
      topicIds: [topic.id],
      tweetIds: [first.tweet.providerId],
      sourceDomains: normalizedDomains(first.tweet),
      evidence: [{ code: "first_observed_tweet", value: first.tweet.providerId, tweetIds: [first.tweet.providerId] }],
    });
  }

  // Surface new source domains at their first observed tweet, with explicit IDs.
  const domainFirst = new Map<string, Observation>();
  for (const observation of sorted) {
    for (const domain of normalizedDomains(observation.tweet)) if (!domainFirst.has(domain)) domainFirst.set(domain, observation);
  }
  for (const [domain, observation] of [...domainFirst.entries()].sort((a, b) => (validIso(a[1].tweet.createdAt) ?? "9999").localeCompare(validIso(b[1].tweet.createdAt) ?? "9999") || a[0].localeCompare(b[0]))) {
    if (observation === first) continue;
    const at = validIso(observation.tweet.createdAt);
    milestones.push({
      id: stableId("milestone-domain", `${topic.id}:${domain}`),
      observedAt: at,
      title: `Source domain observed: ${domain}`,
      description: `A link to ${domain} appears in the sampled narrative at ${at ?? "an unknown time"}.`,
      topicIds: [topic.id],
      tweetIds: [observation.tweet.providerId],
      sourceDomains: [domain],
      evidence: [{ code: "source_domain", value: domain, tweetIds: [observation.tweet.providerId] }],
    });
  }

  return milestones;
}

function querySignature(snapshot: NarrativeSnapshotInput): string {
  return snapshot.queryDefinitions
    .map((definition) => JSON.stringify({ query: definition.query, queryType: definition.queryType, cursor: definition.cursor ?? null, count: definition.count ?? null }))
    .sort()
    .join("\n");
}

function snapshotLabels(snapshot: NarrativeSnapshotInput): Set<string> {
  return new Set(buildTopicGroups(snapshot.tweets.map((row) => ({ tweet: row.tweet, surfaces: new Set([row.sourceSurface]), snapshotIds: new Set([snapshot.snapshotId]), capturedAt: new Set([snapshot.capturedAt]) }))).map((group) => labelFor(topTerms(group.tweets), group.tweets)));
}

function compareSnapshots(snapshots: NarrativeSnapshotInput[]): NarrativeSnapshotComparison[] {
  const sorted = [...snapshots].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt) || a.snapshotId.localeCompare(b.snapshotId));
  const comparisons: NarrativeSnapshotComparison[] = [];
  for (let laterIndex = 1; laterIndex < sorted.length; laterIndex += 1) {
    const later = sorted[laterIndex];
    let earlier: NarrativeSnapshotInput | undefined;
    for (let earlierIndex = laterIndex - 1; earlierIndex >= 0; earlierIndex -= 1) {
      if (querySignature(sorted[earlierIndex]) === querySignature(later)) { earlier = sorted[earlierIndex]; break; }
    }
    if (!earlier) {
      comparisons.push({ earlierSnapshotId: sorted[laterIndex - 1].snapshotId, laterSnapshotId: later.snapshotId, comparable: false, differences: ["query_definition_mismatch"], addedTopicLabels: [], removedTopicLabels: [] });
      continue;
    }
    const earlierLabels = snapshotLabels(earlier);
    const laterLabels = snapshotLabels(later);
    const addedTopicLabels = [...laterLabels].filter((label) => !earlierLabels.has(label)).sort();
    const removedTopicLabels = [...earlierLabels].filter((label) => !laterLabels.has(label)).sort();
    const differences = [
      ...(addedTopicLabels.length ? [`topics_added:${addedTopicLabels.join(",")}`] : []),
      ...(removedTopicLabels.length ? [`topics_not_observed_in_later_snapshot:${removedTopicLabels.join(",")}`] : []),
      ...(!addedTopicLabels.length && !removedTopicLabels.length ? ["no_topic_label_change_observed"] : []),
    ];
    comparisons.push({ earlierSnapshotId: earlier.snapshotId, laterSnapshotId: later.snapshotId, comparable: true, differences, addedTopicLabels, removedTopicLabels });
  }
  return comparisons;
}

export function analyzeNarrativeEvolution(input: NarrativeEvolutionInput): NarrativeEvolutionResult {
  const observations = flattenSnapshots(input.snapshots);
  const groups = buildTopicGroups(observations);
  const topics = groups.map(topicForGroup).sort((a, b) => (a.firstObservedAt ?? "9999").localeCompare(b.firstObservedAt ?? "9999") || a.id.localeCompare(b.id));
  const milestones = groups.flatMap((group) => topicMilestones(group, topics.find((topic) => topic.id === group.id)!))
    .sort((a, b) => (a.observedAt ?? "9999").localeCompare(b.observedAt ?? "9999") || a.id.localeCompare(b.id));
  const eventDates = observations.map((entry) => validIso(entry.tweet.createdAt)).filter((value): value is string => Boolean(value)).sort();
  const capturedAt = [...new Set(input.snapshots.map((snapshot) => validIso(snapshot.capturedAt)).filter((value): value is string => Boolean(value)))].sort();
  const queryDefinitions: NarrativeQueryDefinition[] = input.snapshots.flatMap((snapshot) => snapshot.queryDefinitions.map((query) => ({
    query: query.query,
    queryType: query.queryType,
    snapshotId: snapshot.snapshotId,
    resultCount: query.resultCount ?? snapshot.tweets.filter((row) => row.sourceSurface !== "seed").length,
    cursor: query.cursor ?? null,
    count: query.count ?? null,
    sourceCacheKeys: [...snapshot.sourceCacheKeys].sort(),
  })));
  const sourceCounts: Record<string, number> = {};
  const languageCounts: Record<string, number> = {};
  const authors = new Set<string>();
  for (const observation of observations) {
    for (const surface of observation.surfaces) sourceCounts[surface] = (sourceCounts[surface] ?? 0) + 1;
    const language = observation.tweet.language ?? "unknown";
    languageCounts[language] = (languageCounts[language] ?? 0) + 1;
    if (observation.tweet.author?.providerId) authors.add(observation.tweet.author.providerId);
  }
  const limitations = [...new Set(input.snapshots.flatMap((snapshot) => snapshot.limitations ?? []))];
  if (observations.some((entry) => !validIso(entry.tweet.createdAt))) limitations.push("some_tweet_timestamps_unavailable");
  if (!capturedAt.length) limitations.push("snapshot_capture_time_unavailable");
  if (input.snapshots.length < 2) limitations.push("historical_baseline_unavailable");
  if (input.snapshots.length > 1 && !compareSnapshots(input.snapshots).some((comparison) => comparison.comparable)) limitations.push("no_comparable_snapshot_pair");
  if (!input.seedText.trim()) limitations.push("seed_text_unavailable");
  const status = !observations.length ? "insufficient_data" : limitations.length ? "partial" : "completed";
  const result: NarrativeEvolutionResult = {
    version: 1,
    status,
    seedPostId: input.seedPostId,
    window: { start: eventDates[0] ?? null, end: eventDates.at(-1) ?? null, capturedAt },
    queryDefinitions,
    sample: { tweetCount: observations.length, authorCount: authors.size, sourceCounts, languageCounts, snapshotCount: input.snapshots.length },
    milestones,
    topics,
    comparisons: compareSnapshots(input.snapshots),
    limitations: [...new Set(limitations)].sort(),
  };
  return narrativeEvolutionResultSchema.parse(result);
}
