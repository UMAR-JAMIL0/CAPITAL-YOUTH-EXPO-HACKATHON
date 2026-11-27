import "server-only";

import { analyzeAccountBehavior } from "./analyze.ts";
import type { AccountBehaviorResult } from "../../contracts/account-behavior.ts";
import type { NormalizedAccount, NormalizedTweet, NormalizedProfileResult } from "../../contracts/source.ts";
import { putAccountAnalysisCache, type AccountAnalysisCacheRecord } from "../../repositories/account-analysis-cache.ts";

export type AccountCheckInput = {
  username: string;
  profile: NormalizedAccount;
  tweets: NormalizedTweet[];
  sourceMeta: Record<string, unknown>;
  totalCreditsUsed: number;
  requestCount: number;
  cacheKey: string;
  expiresAt: string;
  fetchedAt?: string;
  persist?: boolean;
};

export type AccountCheckOutput = {
  profile: NormalizedAccount;
  tweets: NormalizedTweet[];
  result: AccountBehaviorResult;
  cache?: AccountAnalysisCacheRecord;
};

export async function runAccountBehaviorCheck(input: AccountCheckInput): Promise<AccountCheckOutput> {
  const result = analyzeAccountBehavior({
    accounts: [input.profile],
    tweets: input.tweets,
    observationTime: input.fetchedAt,
  });
  if (input.persist === false) return { profile: input.profile, tweets: input.tweets, result };
  const cache = await putAccountAnalysisCache({
    cacheKey: input.cacheKey,
    providerAccountId: input.profile.providerId,
    username: input.username,
    normalizedProfile: input.profile,
    normalizedTweets: input.tweets,
    assessmentResult: result,
    sourceMeta: input.sourceMeta,
    totalCreditsUsed: input.totalCreditsUsed,
    requestCount: input.requestCount,
    fetchedAt: input.fetchedAt ?? new Date().toISOString(),
    expiresAt: input.expiresAt,
  });
  return { profile: input.profile, tweets: input.tweets, result, cache };
}

