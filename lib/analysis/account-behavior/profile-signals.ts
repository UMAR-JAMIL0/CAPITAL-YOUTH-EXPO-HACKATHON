import type { NormalizedAccount } from "../../contracts/source.ts";
import type { BehaviorSignal } from "../../contracts/account-behavior.ts";
import type { AccountBehaviorConfig } from "./types.ts";

const signal = (input: BehaviorSignal): BehaviorSignal => input;

export function profileSignals(
  account: NormalizedAccount,
  observationTime: Date,
  config: AccountBehaviorConfig,
): { signals: BehaviorSignal[]; profileFields: number; limitations: string[] } {
  const signals: BehaviorSignal[] = [];
  const limitations: string[] = [];
  const fields = [account.description, account.profileImageUrl, account.profileBannerUrl, account.createdAt, account.followersCount, account.followingCount, account.tweetCount]
    .filter((value) => value !== null && value !== undefined).length;

  if (account.createdAt) {
    const ageDays = Math.max(0, (observationTime.getTime() - Date.parse(account.createdAt)) / 86_400_000);
    if (Number.isFinite(ageDays) && ageDays <= config.accountAgeThresholdDays) {
      signals.push(signal({ code: "very_new_account", category: "profile", direction: "raises", strength: Math.max(0.25, 1 - ageDays / config.accountAgeThresholdDays), observed: true, title: "Recently created account", explanation: `The account is approximately ${Math.round(ageDays)} days old.`, evidence: { field: "createdAt", value: account.createdAt } }));
    }
  } else limitations.push("account_creation_date_missing");

  const missingProfileParts = [account.description, account.profileImageUrl, account.profileBannerUrl].filter((value) => !value).length;
  if (missingProfileParts >= 2) {
    signals.push(signal({ code: "low_profile_completeness", category: "profile", direction: "raises", strength: Math.min(1, missingProfileParts / 3), observed: true, title: "Sparse profile", explanation: `${missingProfileParts} of 3 basic profile fields are missing.`, evidence: { field: "profileCompleteness", value: missingProfileParts } }));
  }

  if (account.followersCount !== null && account.followingCount !== null && account.followersCount >= 0) {
    const ratio = account.followingCount / Math.max(1, account.followersCount);
    if (ratio >= 20) signals.push(signal({ code: "high_following_to_followers_ratio", category: "profile", direction: "raises", strength: Math.min(1, Math.log10(ratio) / 3), observed: true, title: "Following-to-follower imbalance", explanation: `Following/follower ratio is ${ratio.toFixed(1)}.`, evidence: { field: "followingToFollowersRatio", value: ratio } }));
  }

  if (account.followersCount !== null && account.tweetCount !== null && account.followersCount <= 10 && account.tweetCount >= 1000) {
    signals.push(signal({ code: "low_followers_high_post_count", category: "profile", direction: "raises", strength: 0.65, observed: true, title: "Low audience with high post count", explanation: "The public counts show a small audience alongside a high post count.", evidence: { field: "tweetCount", value: account.tweetCount } }));
  }

  const ageDays = account.createdAt ? (observationTime.getTime() - Date.parse(account.createdAt)) / 86_400_000 : null;
  if ((ageDays !== null && ageDays > 365) || (account.followersCount !== null && account.followersCount >= 1000) || account.verified === true || account.blueVerified === true) {
    signals.push(signal({ code: "established_context", category: "profile", direction: "context", strength: 0.35, observed: true, title: "Established-account context", explanation: "Some public profile fields indicate an established account; this is context, not proof of human operation.", evidence: { field: "accountAgeOrAudience", value: account.followersCount } }));
  }
  return { signals, profileFields: fields, limitations };
}

