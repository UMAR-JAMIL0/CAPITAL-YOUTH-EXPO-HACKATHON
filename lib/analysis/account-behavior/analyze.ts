import type { NormalizedAccount, NormalizedTweet } from "../../contracts/source.ts";
import { accountBehaviorResultSchema, type AccountBehaviorResult } from "../../contracts/account-behavior.ts";
import { defaultAccountBehaviorConfig, type AccountBehaviorConfig } from "./types.ts";
import { profileSignals } from "./profile-signals.ts";
import { activitySignals } from "./activity-signals.ts";
import { contentSignals } from "./content-signals.ts";
import { interactionSignals } from "./interaction-signals.ts";
import { networkSignals } from "./network-signals.ts";
import { scoreAccount } from "./score.ts";

const rolePriority = { related: 0, retweeter: 1, author: 2 } as const;

export function analyzeAccountBehavior(input: { accounts: NormalizedAccount[]; tweets: NormalizedTweet[]; observationTime?: string; config?: Partial<AccountBehaviorConfig> }): AccountBehaviorResult {
  const config = { ...defaultAccountBehaviorConfig, ...input.config };
  const observationTime = input.observationTime ? new Date(input.observationTime) : new Date();
  const accounts = [...new Map(input.accounts.map((account) => [account.providerId, account])).values()];
  const assessments = accounts.map((account) => {
    const ownTweets = input.tweets.filter((tweet) => tweet.author?.providerId === account.providerId);
    const profile = profileSignals(account, observationTime, config);
    const activity = activitySignals(account, ownTweets, observationTime, config);
    const content = contentSignals(account, ownTweets, config);
    const interaction = interactionSignals(account, ownTweets);
    const network = networkSignals(account, accounts, input.tweets, config);
    const signals = [...profile.signals, ...activity.signals, ...content.signals, ...interaction.signals, ...network];
    const categories = new Set(signals.filter((signal) => signal.observed).map((signal) => signal.category));
    const coverage = { profileFields: profile.profileFields, activityPosts: activity.activityPosts, comparablePosts: activity.comparablePosts, observedCategories: categories.size };
    const limitations = [...new Set([...profile.limitations, ...activity.limitations, ...content.limitations, ...interaction.limitations])];
    return scoreAccount(account, signals, coverage, limitations);
  });
  const scored = assessments.filter((assessment) => assessment.score !== null);
  const high = assessments.filter((assessment) => assessment.label === "high_likelihood");
  const ratio = scored.length ? high.length / scored.length : null;
  const status = !scored.length ? "insufficient_data" : high.length >= 3 && ratio !== null && ratio >= 0.2 ? "elevated_automation_signals" : assessments.some((assessment) => assessment.label === "high_likelihood" || assessment.label === "medium_likelihood") ? "mixed_signals" : "low_signals";
  const result = { version: 1 as const, analyzedAccountCount: accounts.length, scoredAccountCount: scored.length, highLikelihoodCount: high.length, assessments, aggregate: { status, highLikelihoodRatio: ratio, summary: !scored.length ? "There is not enough behavioral data to assess the analyzed accounts." : `${high.length} of ${scored.length} scored accounts have high automation-likelihood signals.` }, limitations: scored.length < accounts.length ? ["some_accounts_insufficient_data"] : [] };
  return accountBehaviorResultSchema.parse(result);
}

