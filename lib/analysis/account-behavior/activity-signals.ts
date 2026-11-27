import type { NormalizedAccount, NormalizedTweet } from "../../contracts/source.ts";
import type { BehaviorSignal } from "../../contracts/account-behavior.ts";
import type { AccountBehaviorConfig } from "./types.ts";

export function activitySignals(account: NormalizedAccount, tweets: NormalizedTweet[], observationTime: Date, config: AccountBehaviorConfig): { signals: BehaviorSignal[]; activityPosts: number; comparablePosts: number; limitations: string[] } {
  const own = tweets.filter((tweet) => !tweet.author || tweet.author.providerId === account.providerId).filter((tweet) => tweet.createdAt).sort((a, b) => Date.parse(a.createdAt!) - Date.parse(b.createdAt!));
  const signals: BehaviorSignal[] = [];
  const limitations: string[] = [];
  if (own.length < config.minimumComparablePosts) {
    signals.push({ code: "low_activity_coverage", category: "activity", direction: "context", strength: 0, observed: true, title: "Limited activity sample", explanation: `Only ${own.length} comparable posts are available.`, evidence: { field: "comparablePosts", value: own.length } });
    limitations.push("insufficient_activity_sample");
  }
  const dates = own.map((tweet) => Date.parse(tweet.createdAt!)).filter(Number.isFinite);
  const intervals = dates.slice(1).map((value, index) => value - dates[index]);
  if (intervals.length >= config.minimumComparablePosts - 1) {
    const mean = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
    const variance = intervals.reduce((sum, value) => sum + (value - mean) ** 2, 0) / intervals.length;
    const cv = mean > 0 ? Math.sqrt(variance) / mean : 1;
    if (cv <= 0.2) signals.push({ code: "regular_interval_pattern", category: "activity", direction: "raises", strength: Math.min(1, (0.2 - cv) / 0.2 + 0.4), observed: true, title: "Regular posting intervals", explanation: `The observed posting intervals have low variation (coefficient ${cv.toFixed(2)}).`, evidence: { field: "intervalCoefficient", value: cv, tweetIds: own.map((tweet) => tweet.providerId) } });
  }
  const windowMs = config.burstWindowMinutes * 60_000;
  let maxBurst = 0;
  for (const date of dates) maxBurst = Math.max(maxBurst, dates.filter((candidate) => Math.abs(candidate - date) <= windowMs).length);
  if (maxBurst >= 3) signals.push({ code: "burst_activity", category: "activity", direction: "raises", strength: Math.min(1, maxBurst / 10), observed: true, title: "Short-window posting burst", explanation: `${maxBurst} comparable posts fall within the configured burst window.`, evidence: { field: "burstCount", value: maxBurst, tweetIds: own.map((tweet) => tweet.providerId) } });
  void observationTime;
  return { signals, activityPosts: own.length, comparablePosts: own.length, limitations };
}

