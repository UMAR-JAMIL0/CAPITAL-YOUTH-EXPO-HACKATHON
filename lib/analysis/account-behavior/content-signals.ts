import type { NormalizedAccount, NormalizedTweet } from "../../contracts/source.ts";
import type { BehaviorSignal } from "../../contracts/account-behavior.ts";
import type { AccountBehaviorConfig } from "./types.ts";
import { meaningfulText, similarity } from "./normalize-text.ts";

export function contentSignals(account: NormalizedAccount, tweets: NormalizedTweet[], config: AccountBehaviorConfig): { signals: BehaviorSignal[]; limitations: string[] } {
  const own = tweets.filter((tweet) => !tweet.author || tweet.author.providerId === account.providerId);
  const signals: BehaviorSignal[] = [];
  const limitations: string[] = [];
  let best = 0;
  let pair: [string, string] | null = null;
  for (let i = 0; i < own.length; i += 1) for (let j = i + 1; j < own.length; j += 1) {
    if (!meaningfulText(own[i].text, config.minimumDuplicateTextLength) || !meaningfulText(own[j].text, config.minimumDuplicateTextLength)) continue;
    const score = similarity(own[i].text, own[j].text);
    if (score > best) { best = score; pair = [own[i].providerId, own[j].providerId]; }
  }
  if (best >= config.duplicateSimilarityThreshold && pair) signals.push({ code: "near_duplicate_text", category: "content", direction: "raises", strength: best, observed: true, title: "Repeated text pattern", explanation: `Two posts have ${Math.round(best * 100)}% normalized token similarity.`, evidence: { field: "textSimilarity", value: best, tweetIds: pair } });
  const urls = own.flatMap((tweet) => tweet.urls);
  const repeatedUrl = urls.find((url, index) => urls.indexOf(url) !== index);
  if (repeatedUrl) signals.push({ code: "repeated_media_or_url", category: "content", direction: "raises", strength: 0.45, observed: true, title: "Repeated URL or media reference", explanation: "The same expanded URL appears in multiple observed posts.", evidence: { field: "repeatedUrl", value: repeatedUrl } });
  const repostLike = own.filter((tweet) => /^RT\s*@/i.test(tweet.text) || Boolean(tweet.quotedTweetId)).length;
  if (own.length >= 4 && repostLike / own.length >= 0.75) signals.push({ code: "high_repost_pattern", category: "content", direction: "context", strength: repostLike / own.length, observed: true, title: "Repost-heavy activity", explanation: "Most observed posts appear to be reposts or quotes; this is context, not proof of automation.", evidence: { field: "repostLikeRatio", value: repostLike / own.length } });
  if (!own.length) limitations.push("no_content_sample");
  return { signals, limitations };
}

