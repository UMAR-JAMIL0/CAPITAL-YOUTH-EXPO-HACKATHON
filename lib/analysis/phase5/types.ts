import type { AccountBehaviorAssessment } from "../../contracts/account-behavior.ts";
import type { NormalizedAccount, NormalizedMetrics, NormalizedPostResult, NormalizedTweet } from "../../contracts/source.ts";

export type Phase5Tweet = NormalizedTweet & { sourceSurfaces?: string[] };

export type Phase5TrendSnapshot = {
  capturedAt: string;
  scope: "global" | "location";
  woeid?: string | null;
  topics: string[];
  matchedTopics?: string[];
};

export type Phase5MetricSnapshot = {
  capturedAt: string;
  metrics: NormalizedMetrics;
};

export type Phase5AnalysisInput = {
  inputType: "post" | "profile";
  post: NormalizedTweet | null;
  retweeters?: NormalizedAccount[];
  replies?: Phase5Tweet[];
  quotes?: Phase5Tweet[];
  favoriters?: NormalizedAccount[];
  relatedTweets?: Phase5Tweet[];
  searchLatest?: Phase5Tweet[];
  searchTop?: Phase5Tweet[];
  similarTweets?: Phase5Tweet[];
  trendSnapshots?: Phase5TrendSnapshot[];
  metricSnapshots?: Phase5MetricSnapshot[];
  phase4Assessments?: AccountBehaviorAssessment[];
  followerSets?: Record<string, string[]>;
  followingSets?: Record<string, string[]>;
  endpointsAttempted?: string[];
  endpointsSucceeded?: string[];
  endpointsFailed?: string[];
  provider?: "scrapebadger" | "fixture";
  cacheKeys?: string[];
  creditsUsed?: number;
  capturedAt?: string;
  rulesetVersion?: string;
};

export type Phase5SampleTweet = Phase5Tweet & { sourceSurfaces: string[] };

export type Phase5PreparedInput = Phase5AnalysisInput & {
  sampleTweets: Phase5SampleTweet[];
  accounts: NormalizedAccount[];
  accountById: Map<string, NormalizedAccount>;
  phase4ById: Map<string, AccountBehaviorAssessment>;
  surfaceCounts: Record<string, number>;
};

export function inputFromNormalizedPost(result: NormalizedPostResult): Phase5AnalysisInput {
  return {
    inputType: "post",
    post: result.post,
    retweeters: result.retweeters,
    relatedTweets: result.relatedTweets.map((tweet) => ({ ...tweet, sourceSurfaces: ["related"] })),
    provider: result.sourceMeta.source,
    cacheKeys: [result.sourceMeta.cacheKey],
    creditsUsed: result.sourceMeta.creditsUsed ?? 0,
    capturedAt: result.sourceMeta.fetchedAt,
    endpointsAttempted: [],
    endpointsSucceeded: [],
    endpointsFailed: result.limitations,
  };
}
