import "server-only";

import {
  coverageSchema,
  normalizedAccountSchema,
  normalizedMediaSchema,
  normalizedPostResultSchema,
  normalizedProfileResultSchema,
  normalizedTweetSchema,
  type Coverage,
  type NormalizedAccount,
  type NormalizedMedia,
  type NormalizedPostResult,
  type NormalizedProfileResult,
  type NormalizedTweet,
  type RateLimit,
  type SourceMeta,
} from "../contracts/source.ts";
import type { ScrapeBadgerResponse } from "../scrapebadger.ts";

export type SourceRequestOptions = {
  cursor?: string;
  maxItems?: number;
  count?: number;
};

export type NormalizedTrendTopic = {
  name: string;
  query: string | null;
  rank: number | null;
  volume: number | null;
  category: string | null;
  woeid: string | null;
};

export type NormalizedPagedTweets = {
  tweets: NormalizedTweet[];
  nextCursor: string | null;
};

export type NormalizedPagedAccounts = {
  accounts: NormalizedAccount[];
  nextCursor: string | null;
};

export type ScrapeBadgerSourceClient = {
  getTweetDetail(tweetId: string): Promise<ScrapeBadgerResponse<unknown>>;
  getTweetRetweeters(tweetId: string, options?: SourceRequestOptions | string): Promise<ScrapeBadgerResponse<unknown>>;
  getTweetReplies?: (tweetId: string, options?: SourceRequestOptions | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getTweetQuotes?: (tweetId: string, options?: SourceRequestOptions | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getTweetFavoriters?: (tweetId: string, options?: SourceRequestOptions | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getSimilarTweets?: (tweetId: string) => Promise<ScrapeBadgerResponse<unknown>>;
  getTweetsByIds?: (tweetIds: string[] | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getUserByUsername(username: string): Promise<ScrapeBadgerResponse<unknown>>;
  getUserLatestTweets(username: string, options?: SourceRequestOptions | string): Promise<ScrapeBadgerResponse<unknown>>;
  getUsersByIds?: (userIds: string[] | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getUsersByUsernames?: (usernames: string[] | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getUserFollowers?: (username: string, options?: SourceRequestOptions | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getUserFollowing?: (username: string, options?: SourceRequestOptions | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getUserMentions?: (username: string, options?: SourceRequestOptions | string) => Promise<ScrapeBadgerResponse<unknown>>;
  getTrends?: (options?: { category?: string; count?: number }) => Promise<ScrapeBadgerResponse<unknown>>;
  getTrendsByLocation?: (woeid: string | number) => Promise<ScrapeBadgerResponse<unknown>>;
  advancedSearch(query: string, options?: SourceRequestOptions | string): Promise<ScrapeBadgerResponse<unknown>>;
};

type RawRecord = Record<string, unknown>;

const value = (raw: unknown): RawRecord =>
  raw && typeof raw === "object" ? (raw as RawRecord) : {};

function textOrNull(input: unknown): string | null {
  if (typeof input !== "string" || input.trim() === "") return null;
  return input;
}

function finiteNumber(input: unknown): number | null {
  const number = typeof input === "number" ? input : typeof input === "string" && input.trim() !== "" ? Number(input) : NaN;
  return Number.isFinite(number) ? number : null;
}

function nonNegativeInt(input: unknown): number | null {
  const number = finiteNumber(input);
  return number !== null && number >= 0 ? Math.trunc(number) : null;
}

function decodeEntities(input: unknown): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, code: string) => {
      const base = code.toLowerCase().startsWith("x") ? 16 : 10;
      const number = Number.parseInt(code.replace(/^x/i, ""), base);
      return Number.isFinite(number) ? String.fromCodePoint(number) : _;
    });
}

export function toIsoOrNull(input: unknown): string | null {
  const text = textOrNull(input);
  if (!text) return null;
  const timestamp = Date.parse(text);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function urlOrNull(input: unknown): string | null {
  const text = textOrNull(input);
  if (!text) return null;
  try {
    return new URL(text).toString();
  } catch {
    return null;
  }
}

function firstString(raw: RawRecord, keys: string[]): string | null {
  for (const key of keys) {
    const result = textOrNull(raw[key]);
    if (result) return result;
  }
  return null;
}

export function mapMedia(rawInput: unknown): NormalizedMedia {
  const raw = value(rawInput);
  const mediaType = raw.type;
  const type = mediaType === "photo" || mediaType === "video" || mediaType === "animated_gif" ? mediaType : "unknown";
  return normalizedMediaSchema.parse({
    mediaKey: textOrNull(raw.media_key ?? raw.mediaKey),
    type,
    url: urlOrNull(raw.url ?? raw.media_url_https ?? raw.media_url),
    previewImageUrl: urlOrNull(raw.preview_image_url ?? raw.previewImageUrl ?? raw.media_url_https ?? raw.media_url),
    width: nonNegativeInt(raw.width),
    height: nonNegativeInt(raw.height),
    durationMs: nonNegativeInt(raw.duration_ms ?? raw.durationMs),
    altText: textOrNull(raw.alt_text ?? raw.altText),
  });
}

export function mapUser(rawInput: unknown, sourceRole: NormalizedAccount["sourceRole"]): NormalizedAccount {
  const raw = value(rawInput);
  const providerId = firstString(raw, ["id", "user_id"]);
  if (!providerId) throw new Error("provider_user_id_missing");
  const username = firstString(raw, ["username", "screen_name"]) ?? providerId;
  return normalizedAccountSchema.parse({
    providerId,
    username,
    displayName: firstString(raw, ["name", "user_name"]) ?? "",
    description: textOrNull(raw.description ?? raw.user_description),
    profileImageUrl: urlOrNull(raw.profile_image_url ?? raw.user_profile_image_url),
    profileBannerUrl: urlOrNull(raw.profile_banner_url),
    createdAt: toIsoOrNull(raw.created_at_datetime ?? raw.created_at ?? raw.user_created_at),
    followersCount: nonNegativeInt(raw.followers_count ?? raw.user_followers_count),
    followingCount: nonNegativeInt(raw.following_count ?? raw.user_following_count),
    tweetCount: nonNegativeInt(raw.tweet_count ?? raw.user_tweet_count),
    listedCount: nonNegativeInt(raw.listed_count),
    verified: typeof raw.verified === "boolean" ? raw.verified : null,
    verifiedType: textOrNull(raw.verified_type),
    blueVerified: typeof raw.is_blue_verified === "boolean" ? raw.is_blue_verified : typeof raw.user_is_blue_verified === "boolean" ? raw.user_is_blue_verified : null,
    protected: typeof raw.protected === "boolean" ? raw.protected : null,
    sourceRole,
  });
}

function mapUrlList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    const item = value(entry);
    return urlOrNull(item.expanded_url ?? item.unwound_url ?? item.url);
  }).filter((item): item is string => item !== null);
}

function mapStringList(raw: unknown, key = "text"): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => typeof entry === "string" ? entry : textOrNull(value(entry)[key])).filter((item): item is string => item !== null);
}

export function mapTweet(rawInput: unknown, authorRole: NormalizedAccount["sourceRole"] = "related"): NormalizedTweet {
  const raw = value(rawInput);
  const authorId = firstString(raw, ["user_id", "author_id"]);
  let author: NormalizedAccount | null = null;
  if (authorId || raw.username || raw.user_name || raw.author) {
    author = mapUser(raw.author ?? raw, authorRole);
  }
  const mediaRaw = Array.isArray(raw.media) ? raw.media : [];
  return normalizedTweetSchema.parse({
    providerId: firstString(raw, ["id", "tweet_id"]) ?? (() => { throw new Error("provider_tweet_id_missing"); })(),
    text: decodeEntities(raw.text ?? raw.full_text),
    fullText: textOrNull(raw.full_text ?? raw.text),
    createdAt: toIsoOrNull(raw.created_at),
    author,
    metrics: {
      favorites: nonNegativeInt(raw.favorite_count ?? raw.favorites_count),
      reposts: nonNegativeInt(raw.retweet_count ?? raw.reposts_count),
      replies: nonNegativeInt(raw.reply_count ?? raw.replies_count),
      quotes: nonNegativeInt(raw.quote_count ?? raw.quotes_count),
      views: nonNegativeInt(raw.view_count ?? raw.views_count),
    },
    media: mediaRaw.map(mapMedia),
    urls: mapUrlList(raw.urls),
    hashtags: mapStringList(raw.hashtags),
    mentions: mapStringList(raw.user_mentions, "screen_name").length ? mapStringList(raw.user_mentions, "screen_name") : mapStringList(raw.user_mentions, "username"),
    language: textOrNull(raw.lang),
    conversationId: textOrNull(raw.conversation_id),
    quotedTweetId: textOrNull(raw.quoted_status_id),
    repliedToTweetId: textOrNull(raw.in_reply_to_status_id),
  });
}

export function mapRateLimit(rateLimit: ScrapeBadgerResponse<unknown>["rateLimit"]): RateLimit {
  return {
    limit: rateLimit?.limit ?? null,
    remaining: rateLimit?.remaining ?? null,
    resetAt: rateLimit?.resetAt ?? null,
    retryAfterSeconds: rateLimit?.retryAfterSeconds ?? null,
  };
}

function sourceMeta(source: "scrapebadger" | "fixture", canonicalRequest: string, cacheKey: string, response?: ScrapeBadgerResponse<unknown>, limitations: string[] = []): SourceMeta {
  return {
    source,
    contractVersion: 1,
    canonicalRequest,
    fetchedAt: new Date().toISOString(),
    cacheKey,
    creditsUsed: response?.creditsUsed ?? null,
    rateLimit: response ? mapRateLimit(response.rateLimit) : null,
    limitations,
  };
}

function coverage(overrides: Partial<Coverage>): Coverage {
  return coverageSchema.parse({
    post: false,
    author: false,
    media: false,
    retweeters: false,
    relatedTweets: false,
    profileTweets: false,
    analyzedAccountCount: 0,
    analyzedRelatedTweetCount: 0,
    ...overrides,
  });
}

export function mapTweetDetailResponse(raw: unknown, response?: ScrapeBadgerResponse<unknown>, options: { source?: "scrapebadger" | "fixture"; canonicalRequest?: string; cacheKey?: string } = {}): NormalizedPostResult {
  const post = mapTweet(raw, "author");
  const rawRecord = value(raw);
  const author = post.author;
  const limitations: string[] = [];
  if (!author) limitations.push("author_unavailable");
  if (!post.media.length) limitations.push("media_unavailable");
  const result = {
    sourceMeta: sourceMeta(options.source ?? "scrapebadger", options.canonicalRequest ?? "tweet:unknown", options.cacheKey ?? "untracked:tweet", response, limitations),
    coverage: coverage({ post: true, author: Boolean(author), media: post.media.length > 0 }),
    post,
    retweeters: [],
    relatedTweets: [],
    limitations,
  };
  void rawRecord;
  return normalizedPostResultSchema.parse(result);
}

export function mapUserResponse(raw: unknown, response?: ScrapeBadgerResponse<unknown>, options: { source?: "scrapebadger" | "fixture"; canonicalRequest?: string; cacheKey?: string } = {}): NormalizedProfileResult {
  const profile = mapUser(raw, "author");
  const limitations: string[] = [];
  const result = {
    sourceMeta: sourceMeta(options.source ?? "scrapebadger", options.canonicalRequest ?? "user:unknown", options.cacheKey ?? "untracked:user", response, limitations),
    coverage: coverage({ author: true }),
    profile,
    latestTweets: [],
    limitations,
  };
  return normalizedProfileResultSchema.parse(result);
}

export function mapUsersResponse(raw: unknown, sourceRole: "retweeter" | "related" = "retweeter"): NormalizedAccount[] {
  const record = value(raw);
  const items = Array.isArray(record.data) ? record.data : Array.isArray(record.users) ? record.users : [];
  return items.map((item) => mapUser(item, sourceRole));
}

export function nextCursor(raw: unknown): string | null {
  const record = value(raw);
  return textOrNull(record.next_cursor ?? record.nextCursor ?? value(record.meta).next_cursor);
}

export function mapPagedUsersResponse(raw: unknown, sourceRole: "retweeter" | "related" = "retweeter"): NormalizedPagedAccounts {
  return { accounts: mapUsersResponse(raw, sourceRole), nextCursor: nextCursor(raw) };
}

export function mapTweetsResponse(raw: unknown): NormalizedTweet[] {
  const record = value(raw);
  const items = Array.isArray(record.data) ? record.data : Array.isArray(record.tweets) ? record.tweets : [];
  return items.map((item) => mapTweet(item, "related"));
}

export function mapPagedTweetsResponse(raw: unknown): NormalizedPagedTweets {
  return { tweets: mapTweetsResponse(raw), nextCursor: nextCursor(raw) };
}

function trendName(raw: RawRecord): string | null {
  return firstString(raw, ["name", "trend", "topic", "title"]);
}

export function mapTrendsResponse(raw: unknown): NormalizedTrendTopic[] {
  const record = value(raw);
  const items = Array.isArray(record.data)
    ? record.data
    : Array.isArray(record.trends)
      ? record.trends
      : Array.isArray(record.results)
        ? record.results
        : [];
  return items.flatMap((entry, index) => {
    const item = value(entry);
    const name = trendName(item);
    if (!name) return [];
    return [{
      name,
      query: textOrNull(item.query ?? item.url ?? item.hashtag),
      rank: nonNegativeInt(item.rank ?? item.position) ?? index + 1,
      volume: nonNegativeInt(item.tweet_volume ?? item.volume ?? item.tweets_count),
      category: textOrNull(item.category),
      woeid: textOrNull(item.woeid ?? item.woe_id),
    }];
  });
}

export function finalizePostResult(base: NormalizedPostResult, retweeters: NormalizedAccount[], relatedTweets: NormalizedTweet[], limitations: string[] = []): NormalizedPostResult {
  const allLimitations = [...new Set([...base.limitations, ...limitations])];
  return normalizedPostResultSchema.parse({
    ...base,
    coverage: coverage({ ...base.coverage, retweeters: true, relatedTweets: relatedTweets.length > 0, analyzedAccountCount: retweeters.length, analyzedRelatedTweetCount: relatedTweets.length }),
    retweeters,
    relatedTweets,
    limitations: allLimitations,
    sourceMeta: { ...base.sourceMeta, limitations: allLimitations },
  });
}

export function finalizeProfileResult(base: NormalizedProfileResult, latestTweets: NormalizedTweet[], limitations: string[] = []): NormalizedProfileResult {
  const allLimitations = [...new Set([...base.limitations, ...limitations])];
  return normalizedProfileResultSchema.parse({
    ...base,
    coverage: coverage({ ...base.coverage, profileTweets: true, analyzedRelatedTweetCount: latestTweets.length }),
    latestTweets,
    limitations: allLimitations,
    sourceMeta: { ...base.sourceMeta, limitations: allLimitations },
  });
}
