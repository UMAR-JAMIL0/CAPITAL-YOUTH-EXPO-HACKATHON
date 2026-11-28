import { describe, expect, it } from "vitest";
import type { NormalizedAccount, NormalizedTweet } from "../lib/contracts/source.ts";
import { analyzeNarrativeTrend, analyzePhase5, analyzePostBoost, buildCoordinationGraph } from "../lib/analysis/phase5/index.ts";

function account(id: string, role: NormalizedAccount["sourceRole"] = "related"): NormalizedAccount {
  return { providerId: id, username: id, displayName: id, description: "profile", profileImageUrl: `https://example.com/${id}.png`, profileBannerUrl: null, createdAt: "2018-01-01T00:00:00.000Z", followersCount: 1000, followingCount: 200, tweetCount: 500, listedCount: 1, verified: false, verifiedType: null, blueVerified: false, protected: false, sourceRole: role };
}

function tweet(id: string, author: NormalizedAccount, text: string, minute: number, surfaces = ["search_latest"]): NormalizedTweet & { sourceSurfaces: string[] } {
  return { providerId: id, text, fullText: text, createdAt: new Date(Date.UTC(2026, 10, 28, 0, minute)).toISOString(), author, metrics: { favorites: 1, reposts: 1, replies: 1, quotes: 1, views: 10 }, media: [], urls: ["https://example.com/story?utm_source=test"], hashtags: ["topic"], mentions: [], language: "en", conversationId: null, quotedTweetId: null, repliedToTweetId: null, sourceSurfaces: surfaces };
}

describe("Phase 5 pure analyzers", () => {
  it("returns broad trend signals for diverse authors and surfaces", () => {
    const authors = Array.from({ length: 10 }, (_, index) => account(`a${index}`));
    const related = authors.map((author, index) => tweet(`t${index}`, author, `independent perspective ${index} about the public event and new details`, index * 90, index % 2 ? ["search_top"] : ["search_latest", "replies"]));
    const result = analyzeNarrativeTrend({ inputType: "post", post: null, relatedTweets: related, trendSnapshots: [{ capturedAt: "2026-11-28T01:00:00.000Z", scope: "global", topics: ["topic"], matchedTopics: ["topic"] }], metricSnapshots: [] });
    expect(result.status).toBe("likely_broad_trend_signals");
    expect(result.broadTrendScore).toBeGreaterThanOrEqual(60);
  });

  it("detects a coordinated cluster but does not rely on retweeter membership alone", () => {
    const root = account("root", "author");
    const authors = ["a", "b", "c"].map((id) => account(id));
    const related = authors.map((author, index) => tweet(`t${index}`, author, "same coordinated narrative wording with enough meaningful detail", index * 10));
    const graph = buildCoordinationGraph({ post: { ...related[0], providerId: "root-post", author: root }, retweeters: authors, favoriters: [], tweets: related, phase4: new Map() });
    expect(graph.graph.edges.some((edge) => edge.relation === "amplifies")).toBe(true);
    expect(graph.graph.clusters.length).toBeGreaterThanOrEqual(1);
    const result = analyzeNarrativeTrend({ inputType: "post", post: { ...related[0], providerId: "root-post", author: root }, retweeters: authors, relatedTweets: related });
    expect(result.status).toBe("insufficient_data");
  });

  it("returns insufficient post boost data for metrics without participant surfaces", () => {
    const result = analyzePostBoost({ inputType: "post", post: tweet("p", account("root", "author"), "a focal post", 0), metricSnapshots: [{ capturedAt: "2026-11-28T00:00:00.000Z", metrics: { favorites: 1, reposts: 1, replies: 1, quotes: 0, views: 10 } }] });
    expect(result.status).toBe("insufficient_data");
    expect(result.observed.velocityAvailable).toBe(false);
  });

  it("returns elevated post boost signals from in-memory participant and metric samples", () => {
    const participants = Array.from({ length: 5 }, (_, index) => account(`participant-${index}`));
    const repeatedWording = "Coordinated update confirms the same developing public event details";
    const replies = participants.map((author, index) => tweet(`reply-${index}`, author, repeatedWording, index + 1));
    const quotes = participants.map((author, index) => tweet(`quote-${index}`, author, repeatedWording, index + 6));
    const result = analyzePostBoost({
      inputType: "post",
      post: tweet("p", account("root", "author"), "a focal post", 0),
      retweeters: participants,
      replies,
      quotes,
      metricSnapshots: [
        { capturedAt: "2026-11-28T00:00:00.000Z", metrics: { favorites: 10, reposts: 5, replies: 5, quotes: 5, views: 100 } },
        { capturedAt: "2026-11-28T00:10:00.000Z", metrics: { favorites: 20, reposts: 10, replies: 10, quotes: 10, views: 200 } },
      ],
    });

    expect(result.status).toBe("elevated_boost_signals");
    expect(result.score).toBeGreaterThanOrEqual(65);
    expect(result.factorScores.timing).toBe(100);
    expect(result.factorScores.concentration).toBe(100);
    expect(result.factorScores.contentTemplating).toBe(100);
    expect(result.factorScores.crossSurfaceOverlap).toBe(100);
    expect(result.observed.velocityAvailable).toBe(true);
    expect(result.evidence.map((item) => item.code)).toEqual(expect.arrayContaining([
      "boost_timing",
      "participant_concentration",
      "boost_templating",
      "cross_surface_overlap",
    ]));
  });

  it("validates a complete Phase 5 result", () => {
    const root = account("root", "author");
    const related = Array.from({ length: 8 }, (_, index) => tweet(`t${index}`, account(`a${index}`), `varied narrative wording ${index} with enough detail`, index * 60));
    const result = analyzePhase5({ inputType: "post", post: { ...related[0], providerId: "p", author: root }, relatedTweets: related, capturedAt: "2026-11-28T02:00:00.000Z" });
    expect(result.version).toBe(2);
    expect(result.graph.rootPostId).toBe("p");
    expect(result.source.rulesetVersion).toBe("phase5-v2");
  });
});
