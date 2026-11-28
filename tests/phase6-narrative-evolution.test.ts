import { describe, expect, it } from "vitest";
import type { NormalizedAccount, NormalizedTweet } from "../lib/contracts/source.ts";
import { analyzeNarrativeEvolution } from "../lib/analysis/narrative-evolution/index.ts";
import type { NarrativeSnapshotInput } from "../lib/analysis/narrative-evolution/types.ts";

function account(id: string): NormalizedAccount {
  return {
    providerId: id,
    username: id,
    displayName: id,
    description: null,
    profileImageUrl: null,
    profileBannerUrl: null,
    createdAt: "2020-01-01T00:00:00.000Z",
    followersCount: 10,
    followingCount: 10,
    tweetCount: 10,
    listedCount: 0,
    verified: false,
    verifiedType: null,
    blueVerified: false,
    protected: false,
    sourceRole: "related",
  };
}

function tweet(id: string, authorId: string, text: string, createdAt: string | null, urls: string[] = [], lang = "en"): NormalizedTweet {
  return {
    providerId: id,
    text,
    fullText: text,
    createdAt,
    author: account(authorId),
    metrics: { favorites: null, reposts: null, replies: null, quotes: null, views: null },
    media: [],
    urls,
    hashtags: [],
    mentions: [],
    language: lang,
    conversationId: null,
    quotedTweetId: null,
    repliedToTweetId: null,
  };
}

function snapshot(id: string, capturedAt: string, tweets: Array<{ tweet: NormalizedTweet; sourceSurface: string }>, overrides: Partial<NarrativeSnapshotInput> = {}): NarrativeSnapshotInput {
  return {
    snapshotId: id,
    capturedAt,
    sourceCacheKeys: [`cache:${id}`],
    queryDefinitions: [{ query: "river flooding", queryType: "Latest", resultCount: tweets.length, count: 20, cursor: null }],
    tweets,
    ...overrides,
  };
}

describe("Phase 6 narrative evolution analyzer", () => {
  it("orders topics and milestones by observed tweet times with evidence IDs", () => {
    const input = {
      seedPostId: "seed-1",
      seedText: "River levels are rising after heavy rain.",
      snapshots: [snapshot("s1", "2026-11-28T02:00:00.000Z", [
        { tweet: tweet("t2", "author-2", "River flooding closes downtown roads", "2026-11-28T01:30:00.000Z", ["https://city.example/roads?utm_source=social"]), sourceSurface: "latest_search" },
        { tweet: tweet("t1", "author-1", "River levels rise after heavy rain", "2026-11-28T00:30:00.000Z"), sourceSurface: "seed" },
      ])],
    };
    const result = analyzeNarrativeEvolution(input);
    expect(result.status).toBe("partial");
    expect(result.window.start).toBe("2026-11-28T00:30:00.000Z");
    expect(result.window.end).toBe("2026-11-28T01:30:00.000Z");
    expect(result.milestones[0].tweetIds).toContain("t1");
    expect(result.milestones.every((milestone) => milestone.tweetIds.length > 0)).toBe(true);
    expect(result.topics.some((topic) => topic.sourceDomains.includes("city.example"))).toBe(true);
    expect(result.limitations).toContain("historical_baseline_unavailable");
  });

  it("deduplicates tweet IDs while retaining all source-surface memberships", () => {
    const observed = tweet("same", "author-1", "The river flood warning remains active", "2026-11-28T00:00:00.000Z");
    const result = analyzeNarrativeEvolution({
      seedPostId: "same",
      seedText: observed.text,
      snapshots: [snapshot("s1", "2026-11-28T01:00:00.000Z", [
        { tweet: observed, sourceSurface: "seed" },
        { tweet: observed, sourceSurface: "latest_search" },
        { tweet: observed, sourceSurface: "replies" },
      ])],
    });
    expect(result.sample.tweetCount).toBe(1);
    expect(result.sample.sourceCounts).toEqual({ latest_search: 1, replies: 1, seed: 1 });
  });

  it("compares snapshots only when query definitions match exactly", () => {
    const earlier = snapshot("s1", "2026-11-28T01:00:00.000Z", [
      { tweet: tweet("t1", "a1", "River flooding closes downtown streets", "2026-11-28T00:30:00.000Z"), sourceSurface: "latest_search" },
    ]);
    const later = snapshot("s2", "2026-11-28T02:00:00.000Z", [
      { tweet: tweet("t2", "a2", "River flooding prompts shelter openings", "2026-11-28T01:30:00.000Z"), sourceSurface: "latest_search" },
    ]);
    const comparable = analyzeNarrativeEvolution({ seedPostId: "t1", seedText: "River flood", snapshots: [earlier, later] });
    expect(comparable.comparisons).toHaveLength(1);
    expect(comparable.comparisons[0].comparable).toBe(true);

    const topLater = { ...later, queryDefinitions: [{ query: "river flooding", queryType: "Top" as const, resultCount: 1, count: 20, cursor: null }] };
    const mixedQuery = analyzeNarrativeEvolution({ seedPostId: "t1", seedText: "River flood", snapshots: [earlier, topLater] });
    expect(mixedQuery.comparisons[0].comparable).toBe(false);
    expect(mixedQuery.limitations).toContain("no_comparable_snapshot_pair");
  });

  it("does not merge different languages or invent timestamps", () => {
    const result = analyzeNarrativeEvolution({
      seedPostId: "t1",
      seedText: "Flood update",
      snapshots: [snapshot("s1", "2026-11-28T01:00:00.000Z", [
        { tweet: tweet("t1", "a1", "River flood warning today", null, [], "en"), sourceSurface: "latest_search" },
        { tweet: tweet("t2", "a2", "Aviso de inundación del río hoy", null, [], "es"), sourceSurface: "latest_search" },
      ])],
    });
    expect(result.window.start).toBeNull();
    expect(result.window.end).toBeNull();
    expect(result.limitations).toContain("some_tweet_timestamps_unavailable");
    expect(new Set(result.topics.map((topic) => topic.language))).toEqual(new Set(["en", "es"]));
    expect(result.topics).toHaveLength(2);
  });

  it("returns insufficient data when no normalized tweets are available", () => {
    const result = analyzeNarrativeEvolution({ seedPostId: null, seedText: "", snapshots: [] });
    expect(result.status).toBe("insufficient_data");
    expect(result.sample.tweetCount).toBe(0);
    expect(result.limitations).toContain("seed_text_unavailable");
  });
});
