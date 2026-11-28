import { z } from "zod";

export const trendTopicSchema = z.object({
  name: z.string().min(1),
  query: z.string().nullable(),
  rank: z.number().int().nonnegative().nullable(),
  volume: z.number().int().nonnegative().nullable(),
  category: z.string().nullable(),
  woeid: z.string().nullable(),
});

export const worldwideTrendSnapshotSchema = z.object({
  scope: z.literal("worldwide"),
  source: z.literal("scrapebadger"),
  topics: z.array(trendTopicSchema),
  creditsUsed: z.number().int().nonnegative().nullable(),
  fetchedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
});

export type TrendTopic = z.infer<typeof trendTopicSchema>;
export type WorldwideTrendSnapshot = z.infer<typeof worldwideTrendSnapshotSchema>;
