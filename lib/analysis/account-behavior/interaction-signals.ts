import type { NormalizedAccount, NormalizedTweet } from "../../contracts/source.ts";
import type { BehaviorSignal } from "../../contracts/account-behavior.ts";

export function interactionSignals(account: NormalizedAccount, tweets: NormalizedTweet[]): { signals: BehaviorSignal[]; limitations: string[] } {
  const own = tweets.filter((tweet) => !tweet.author || tweet.author.providerId === account.providerId);
  const signals: BehaviorSignal[] = [];
  const limitations: string[] = [];
  if (own.length < 3) { limitations.push("insufficient_interaction_sample"); return { signals, limitations }; }
  const mentions = own.flatMap((tweet) => tweet.mentions.map((mention) => mention.toLowerCase()));
  const unique = new Set(mentions);
  if (mentions.length >= 4 && unique.size <= 2) signals.push({ code: "low_interaction_diversity", category: "interaction", direction: "raises", strength: 0.5, observed: true, title: "Narrow interaction pattern", explanation: "Observed mentions repeatedly target a very small set of accounts.", evidence: { field: "uniqueMentionTargets", value: unique.size } });
  const replies = own.filter((tweet) => Boolean(tweet.repliedToTweetId)).length;
  const quotes = own.filter((tweet) => Boolean(tweet.quotedTweetId)).length;
  if (replies + quotes >= 3) signals.push({ code: "conversation_activity", category: "interaction", direction: "context", strength: 0.25, observed: true, title: "Conversation activity observed", explanation: "The sample includes replies or quote posts; interaction context is available.", evidence: { field: "replyQuoteCount", value: replies + quotes } });
  return { signals, limitations };
}

