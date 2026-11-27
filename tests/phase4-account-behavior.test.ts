import { describe, expect, it } from "vitest";
import type { NormalizedAccount, NormalizedTweet } from "../lib/contracts/source.ts";
import { analyzeAccountBehavior } from "../lib/analysis/account-behavior/analyze.ts";

function account(overrides: Partial<NormalizedAccount> = {}): NormalizedAccount {
  return { providerId: "a", username: "alpha", displayName: "Alpha", description: "profile", profileImageUrl: "https://example.com/a.png", profileBannerUrl: "https://example.com/b.png", createdAt: "2018-01-01T00:00:00.000Z", followersCount: 1000, followingCount: 200, tweetCount: 100, listedCount: 1, verified: false, verifiedType: null, blueVerified: false, protected: false, sourceRole: "author", ...overrides };
}
function tweet(id: string, text: string, createdAt: string, author = account()): NormalizedTweet {
  return { providerId: id, text, fullText: text, createdAt, author, metrics: { favorites: 0, reposts: 0, replies: 0, quotes: 0, views: null }, media: [], urls: [], hashtags: [], mentions: [], language: "en", conversationId: null, quotedTweetId: null, repliedToTweetId: null };
}
describe("Phase 4 account behavior", () => {
  it("returns unclear for an undersampled account", () => {
    const result = analyzeAccountBehavior({ accounts: [account({ createdAt: "2026-11-20T00:00:00.000Z", description: null, profileImageUrl: null, profileBannerUrl: null })], tweets: [tweet("1", "hello", "2026-11-21T00:00:00.000Z")], observationTime: "2026-11-28T00:00:00.000Z" });
    expect(result.assessments[0].label).toBe("unclear");
    expect(result.assessments[0].confidence).toBeLessThan(0.35);
  });
  it("detects a synthetic multi-signal automation pattern", () => {
    const recent = account({ createdAt: "2026-11-01T00:00:00.000Z", description: null, profileImageUrl: null, profileBannerUrl: null, followersCount: 1, followingCount: 100, tweetCount: 1000 });
    const posts = [0, 10, 20, 30].map((minutes, index) => tweet(String(index), "repeated campaign message with enough meaningful words", new Date(Date.UTC(2026, 10, 28, 0, minutes)).toISOString(), recent));
    const result = analyzeAccountBehavior({ accounts: [recent], tweets: posts, observationTime: "2026-11-28T01:00:00.000Z" });
    expect(result.assessments[0].label).toBe("high_likelihood");
    expect(result.assessments[0].score).toBeGreaterThanOrEqual(60);
    expect(result.assessments[0].confidence).toBeGreaterThanOrEqual(0.55);
  });
  it("keeps a varied established account low", () => {
    const established = account();
    const posts = [0, 1, 7, 21].map((day, index) => tweet(String(index), "different original post " + index, new Date(Date.UTC(2020, 0, 1 + day)).toISOString(), established));
    const result = analyzeAccountBehavior({ accounts: [established], tweets: posts, observationTime: "2026-11-28T00:00:00.000Z" });
    expect(result.assessments[0].label).toBe("low_likelihood");
    expect(result.assessments[0].confidence).toBeGreaterThanOrEqual(0.55);
  });
  it("uses high-account aggregate threshold", () => {
    const accounts = ["a", "b", "c", "d", "e"].map((id) => account({ providerId: id, username: id, createdAt: "2026-11-01T00:00:00.000Z", description: null, profileImageUrl: null, profileBannerUrl: null, followersCount: 1, followingCount: 100, tweetCount: 1000 }));
    const tweets = accounts.flatMap((item, accountIndex) => [0, 10, 20, 30].map((minutes, index) => tweet(accountIndex + "-" + index, "same repeated campaign message with enough words", new Date(Date.UTC(2026, 10, 28, 0, minutes)).toISOString(), item)));
    const result = analyzeAccountBehavior({ accounts, tweets, observationTime: "2026-11-28T01:00:00.000Z" });
    expect(result.aggregate.status).toBe("elevated_automation_signals");
    expect(result.aggregate.highLikelihoodRatio).toBeGreaterThanOrEqual(0.2);
  });
});

