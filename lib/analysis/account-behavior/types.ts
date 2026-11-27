import type { NormalizedAccount, NormalizedTweet } from "../../contracts/source.ts";
import type { BehaviorSignal, AccountCoverage } from "../../contracts/account-behavior.ts";

export type AccountBehaviorConfig = {
  accountAgeThresholdDays: number;
  burstWindowMinutes: number;
  duplicateSimilarityThreshold: number;
  crossAccountSimilarityThreshold: number;
  minimumDuplicateTextLength: number;
  minimumComparablePosts: number;
};

export const defaultAccountBehaviorConfig: AccountBehaviorConfig = {
  accountAgeThresholdDays: 30,
  burstWindowMinutes: 30,
  duplicateSimilarityThreshold: 0.9,
  crossAccountSimilarityThreshold: 0.9,
  minimumDuplicateTextLength: 20,
  minimumComparablePosts: 4,
};

export type AccountSignalBundle = {
  account: NormalizedAccount;
  tweets: NormalizedTweet[];
  signals: BehaviorSignal[];
  coverage: AccountCoverage;
  limitations: string[];
};

