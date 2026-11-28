import { describe, expect, it } from "vitest";
import { buildAccountBehaviorGraph, ACCOUNT_BEHAVIOR_GRAPH_THRESHOLD } from "../lib/analysis/account-behavior/graph.ts";
import type { NormalizedAccount, NormalizedTweet } from "../lib/contracts/source.ts";
import type { AccountBehaviorResult } from "../lib/contracts/account-behavior.ts";

const account: NormalizedAccount = {
  providerId: "account-1",
  username: "signal_test",
  displayName: "Signal Test",
  description: null,
  profileImageUrl: null,
  profileBannerUrl: null,
  createdAt: "2026-11-20T00:00:00.000Z",
  followersCount: 2,
  followingCount: 120,
  tweetCount: 1200,
  listedCount: 0,
  verified: false,
  verifiedType: null,
  blueVerified: false,
  protected: false,
  sourceRole: "author",
};

const tweets: NormalizedTweet[] = [];

const result: AccountBehaviorResult = {
  version: 1,
  analyzedAccountCount: 1,
  scoredAccountCount: 1,
  highLikelihoodCount: 1,
  assessments: [{
    providerAccountId: account.providerId,
    username: account.username,
    score: 84,
    label: "high_likelihood",
    confidence: 0.82,
    signals: [{
      code: "very_new_account",
      category: "profile",
      direction: "raises",
      strength: 0.84,
      observed: true,
      title: "Recently created account",
      explanation: "The account is approximately 8 days old.",
      evidence: { field: "createdAt", value: account.createdAt },
    }],
    dataCoverage: { profileFields: 4, activityPosts: 4, comparablePosts: 4, observedCategories: 2 },
    limitations: [],
  }],
  aggregate: { status: "elevated_automation_signals", highLikelihoodRatio: 1, summary: "1 of 1 scored accounts have high automation-likelihood signals." },
  limitations: [],
};

describe("account behavior semantic graph", () => {
  it("projects account, category, and signal nodes with threshold state", () => {
    const graph = buildAccountBehaviorGraph(account, tweets, result);
    expect(graph).not.toBeNull();
    expect(graph?.threshold).toBe(ACCOUNT_BEHAVIOR_GRAPH_THRESHOLD);
    expect(graph?.isAboveThreshold).toBe(true);
    expect(graph?.tone).toBe("alert");
    expect(graph?.nodes.map((node) => node.type)).toEqual(["account", "signal", "category"]);
    expect(graph?.nodes[0]?.metadata.createdAt).toBe(account.createdAt);
    expect(graph?.edges).toHaveLength(3);
    expect(graph?.nodes.find((node) => node.type === "signal")?.semanticDistance).toBeCloseTo(0.16, 2);
  });

  it("returns no graph for malformed cached assessment data", () => {
    expect(buildAccountBehaviorGraph(account, tweets, { version: 1 })).toBeNull();
  });
});
