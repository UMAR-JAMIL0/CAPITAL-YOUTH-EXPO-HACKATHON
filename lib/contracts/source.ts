import { z } from "zod";

export const sourceKindSchema = z.enum(["scrapebadger", "fixture"]);
export const rateLimitSchema = z.object({
  limit: z.number().int().nonnegative().nullable(),
  remaining: z.number().int().nonnegative().nullable(),
  resetAt: z.string().datetime().nullable(),
  retryAfterSeconds: z.number().int().nonnegative().nullable(),
});

export const sourceMetaSchema = z.object({
  source: sourceKindSchema,
  contractVersion: z.literal(1),
  canonicalRequest: z.string().min(1),
  fetchedAt: z.string().datetime(),
  cacheKey: z.string().min(1),
  creditsUsed: z.number().int().nonnegative().nullable(),
  rateLimit: rateLimitSchema.nullable(),
  limitations: z.array(z.string()),
});

export const coverageSchema = z.object({
  post: z.boolean(),
  author: z.boolean(),
  media: z.boolean(),
  retweeters: z.boolean(),
  relatedTweets: z.boolean(),
  profileTweets: z.boolean(),
  analyzedAccountCount: z.number().int().nonnegative(),
  analyzedRelatedTweetCount: z.number().int().nonnegative(),
});

export const normalizedMediaSchema = z.object({
  mediaKey: z.string().nullable(),
  type: z.enum(["photo", "video", "animated_gif", "unknown"]),
  url: z.string().url().nullable(),
  previewImageUrl: z.string().url().nullable(),
  width: z.number().int().nonnegative().nullable(),
  height: z.number().int().nonnegative().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  altText: z.string().nullable(),
});

export const sourceRoleSchema = z.enum(["author", "retweeter", "related"]);

export const normalizedAccountSchema = z.object({
  providerId: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string(),
  description: z.string().nullable(),
  profileImageUrl: z.string().url().nullable(),
  profileBannerUrl: z.string().url().nullable(),
  createdAt: z.string().datetime().nullable(),
  followersCount: z.number().int().nonnegative().nullable(),
  followingCount: z.number().int().nonnegative().nullable(),
  tweetCount: z.number().int().nonnegative().nullable(),
  listedCount: z.number().int().nonnegative().nullable(),
  verified: z.boolean().nullable(),
  verifiedType: z.string().nullable(),
  blueVerified: z.boolean().nullable(),
  protected: z.boolean().nullable(),
  sourceRole: sourceRoleSchema,
});

export const normalizedMetricsSchema = z.object({
  favorites: z.number().int().nonnegative().nullable(),
  reposts: z.number().int().nonnegative().nullable(),
  replies: z.number().int().nonnegative().nullable(),
  quotes: z.number().int().nonnegative().nullable(),
  views: z.number().int().nonnegative().nullable(),
});

export const normalizedTweetSchema = z.object({
  providerId: z.string().min(1),
  text: z.string(),
  fullText: z.string().nullable(),
  createdAt: z.string().datetime().nullable(),
  author: normalizedAccountSchema.nullable(),
  metrics: normalizedMetricsSchema,
  media: z.array(normalizedMediaSchema),
  urls: z.array(z.string().url()),
  hashtags: z.array(z.string()),
  mentions: z.array(z.string()),
  language: z.string().nullable(),
  conversationId: z.string().nullable(),
  quotedTweetId: z.string().nullable(),
  repliedToTweetId: z.string().nullable(),
});

export const normalizedPostResultSchema = z.object({
  sourceMeta: sourceMetaSchema,
  coverage: coverageSchema,
  post: normalizedTweetSchema,
  retweeters: z.array(normalizedAccountSchema),
  relatedTweets: z.array(normalizedTweetSchema),
  limitations: z.array(z.string()),
});

export const normalizedProfileResultSchema = z.object({
  sourceMeta: sourceMetaSchema,
  coverage: coverageSchema,
  profile: normalizedAccountSchema,
  latestTweets: z.array(normalizedTweetSchema),
  limitations: z.array(z.string()),
});

export type SourceKind = z.infer<typeof sourceKindSchema>;
export type RateLimit = z.infer<typeof rateLimitSchema>;
export type SourceMeta = z.infer<typeof sourceMetaSchema>;
export type Coverage = z.infer<typeof coverageSchema>;
export type NormalizedMedia = z.infer<typeof normalizedMediaSchema>;
export type NormalizedAccount = z.infer<typeof normalizedAccountSchema>;
export type NormalizedMetrics = z.infer<typeof normalizedMetricsSchema>;
export type NormalizedTweet = z.infer<typeof normalizedTweetSchema>;
export type NormalizedPostResult = z.infer<typeof normalizedPostResultSchema>;
export type NormalizedProfileResult = z.infer<typeof normalizedProfileResultSchema>;

