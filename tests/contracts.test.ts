import { describe, expect, it } from "vitest";
import {
  analysisResultSchema,
  coverageSchema,
  normalizedAccountSchema,
  normalizedPostResultSchema,
  normalizedTweetSchema,
  sourceMetaSchema,
} from "../lib/contracts/index.ts";

const account = {
  providerId: "user-1",
  username: "example_user",
  displayName: "Example User",
  description: null,
  profileImageUrl: null,
  profileBannerUrl: null,
  createdAt: "2024-01-01T00:00:00.000Z",
  followersCount: 10,
  followingCount: 5,
  tweetCount: 20,
  listedCount: 0,
  verified: false,
  verifiedType: null,
  blueVerified: false,
  protected: false,
  sourceRole: "author" as const,
};

const tweet = {
  providerId: "tweet-1",
  text: "A test post",
  fullText: null,
  createdAt: "2024-01-01T00:00:00.000Z",
  author: account,
  metrics: {
    favorites: 1,
    reposts: 2,
    replies: 3,
    quotes: 0,
    views: null,
  },
  media: [],
  urls: [],
  hashtags: [],
  mentions: [],
  language: "en",
  conversationId: "tweet-1",
  quotedTweetId: null,
  repliedToTweetId: null,
};

const sourceMeta = {
  source: "scrapebadger" as const,
  contractVersion: 1 as const,
  canonicalRequest: "https://x.com/example/status/1",
  fetchedAt: "2024-01-01T00:00:00.000Z",
  cacheKey: "scrapebadger:v1:post-detail:1",
  creditsUsed: null,
  rateLimit: null,
  limitations: [],
};

describe("Phase 2 shared contracts", () => {
  it("accepts valid normalized source data", () => {
    expect(normalizedAccountSchema.parse(account)).toEqual(account);
    expect(normalizedTweetSchema.parse(tweet)).toEqual(tweet);
    expect(
      normalizedPostResultSchema.parse({
        sourceMeta,
        coverage: {
          post: true,
          author: true,
          media: false,
          retweeters: false,
          relatedTweets: false,
          profileTweets: false,
          analyzedAccountCount: 1,
          analyzedRelatedTweetCount: 0,
        },
        post: tweet,
        retweeters: [],
        relatedTweets: [],
        limitations: [],
      }),
    ).toBeTruthy();
  });

  it("rejects invalid coverage counts", () => {
    expect(() =>
      coverageSchema.parse({
        post: true,
        author: true,
        media: false,
        retweeters: false,
        relatedTweets: false,
        profileTweets: false,
        analyzedAccountCount: -1,
        analyzedRelatedTweetCount: 0,
      }),
    ).toThrow();
  });

  it("rejects invalid source metadata", () => {
    expect(() =>
      sourceMetaSchema.parse({ ...sourceMeta, contractVersion: 2 }),
    ).toThrow();
  });

  it("rejects analysis scores outside 0..100 and confidence outside 0..1", () => {
    const base = {
      featureName: "account_behavior" as const,
      status: "completed" as const,
      score: 50,
      confidence: 0.8,
      label: "medium",
      summary: "test",
      signals: [],
      evidence: [],
      visualPayload: {},
      limitations: [],
      errorCode: null,
    };
    expect(analysisResultSchema.parse(base)).toEqual(base);
    expect(() =>
      analysisResultSchema.parse({ ...base, score: 101 }),
    ).toThrow();
    expect(() =>
      analysisResultSchema.parse({ ...base, confidence: -0.1 }),
    ).toThrow();
  });

  it("allows unavailable features without fabricated scores", () => {
    expect(
      analysisResultSchema.parse({
        featureName: "deepfake",
        status: "unavailable",
        score: null,
        confidence: null,
        label: null,
        summary: "Image analysis provider unavailable",
        signals: [],
        evidence: [],
        visualPayload: {},
        limitations: ["provider_unavailable"],
        errorCode: "provider_unavailable",
      }),
    ).toBeTruthy();
  });
});

