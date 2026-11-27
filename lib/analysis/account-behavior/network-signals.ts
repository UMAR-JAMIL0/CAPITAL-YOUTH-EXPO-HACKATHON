import type { NormalizedAccount, NormalizedTweet } from "../../contracts/source.ts";
import type { BehaviorSignal } from "../../contracts/account-behavior.ts";
import type { AccountBehaviorConfig } from "./types.ts";
import { similarity } from "./normalize-text.ts";

export function networkSignals(account: NormalizedAccount, allAccounts: NormalizedAccount[], tweets: NormalizedTweet[], config: AccountBehaviorConfig): BehaviorSignal[] {
  const own = tweets.filter((tweet) => !tweet.author || tweet.author.providerId === account.providerId);
  const ownText = own.map((tweet) => tweet.text).join(" ");
  const matches = allAccounts.filter((candidate) => candidate.providerId !== account.providerId).filter((candidate) => tweets.some((tweet) => tweet.author?.providerId === candidate.providerId && similarity(ownText, tweet.text) >= config.crossAccountSimilarityThreshold));
  const signals: BehaviorSignal[] = [];
  if (matches.length) signals.push({ code: "shared_text_with_analyzed_accounts", category: "network", direction: "raises", strength: Math.min(1, matches.length / 3), observed: true, title: "Shared content with analyzed accounts", explanation: "The account has content highly similar to another analyzed account.", evidence: { field: "matchingAccountIds", accountIds: matches.map((candidate) => candidate.providerId) } });
  const withDates = allAccounts.filter((candidate) => candidate.createdAt).map((candidate) => ({ candidate, time: Date.parse(candidate.createdAt!) })).filter((entry) => Number.isFinite(entry.time));
  const ownDate = account.createdAt ? Date.parse(account.createdAt) : NaN;
  const nearby = withDates.filter((entry) => entry.candidate.providerId !== account.providerId && Math.abs(entry.time - ownDate) <= 7 * 86_400_000);
  if (Number.isFinite(ownDate) && nearby.length >= 2) signals.push({ code: "shared_creation_window", category: "network", direction: "raises", strength: Math.min(1, nearby.length / 5), observed: true, title: "Shared account-creation window", explanation: "Several analyzed accounts were created within a narrow time window.", evidence: { field: "nearbyCreatedAccounts", value: nearby.length, accountIds: nearby.map((entry) => entry.candidate.providerId) } });
  return signals;
}

