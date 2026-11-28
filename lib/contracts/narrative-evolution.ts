import { z } from "zod";

export const narrativeQueryTypeSchema = z.enum(["Latest", "Top", "Media"]);

export const narrativeQueryDefinitionSchema = z.object({
  query: z.string().min(1),
  queryType: narrativeQueryTypeSchema,
  snapshotId: z.string().min(1),
  resultCount: z.number().int().nonnegative(),
  cursor: z.string().nullable(),
  count: z.number().int().positive().nullable(),
  sourceCacheKeys: z.array(z.string().min(1)),
});

export const narrativeEvidenceSchema = z.object({
  code: z.string().min(1),
  value: z.union([z.string(), z.number()]),
  tweetIds: z.array(z.string().min(1)),
});

export const narrativeMilestoneSchema = z.object({
  id: z.string().min(1),
  observedAt: z.string().datetime().nullable(),
  title: z.string().min(1),
  description: z.string().min(1),
  topicIds: z.array(z.string().min(1)),
  tweetIds: z.array(z.string().min(1)),
  sourceDomains: z.array(z.string().min(1)),
  evidence: z.array(narrativeEvidenceSchema),
});

export const narrativeTopicSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  language: z.string().nullable(),
  firstObservedAt: z.string().datetime().nullable(),
  lastObservedAt: z.string().datetime().nullable(),
  tweetCount: z.number().int().nonnegative(),
  authorCount: z.number().int().nonnegative(),
  representativeTweetIds: z.array(z.string().min(1)),
  terms: z.array(z.string()),
  sourceDomains: z.array(z.string()),
});

export const narrativeSnapshotComparisonSchema = z.object({
  earlierSnapshotId: z.string().min(1),
  laterSnapshotId: z.string().min(1),
  comparable: z.boolean(),
  differences: z.array(z.string()),
  addedTopicLabels: z.array(z.string()),
  removedTopicLabels: z.array(z.string()),
});

export const narrativeEvolutionResultSchema = z.object({
  version: z.literal(1),
  status: z.enum(["completed", "partial", "insufficient_data"]),
  seedPostId: z.string().nullable(),
  window: z.object({
    start: z.string().datetime().nullable(),
    end: z.string().datetime().nullable(),
    capturedAt: z.array(z.string().datetime()),
  }),
  queryDefinitions: z.array(narrativeQueryDefinitionSchema),
  sample: z.object({
    tweetCount: z.number().int().nonnegative(),
    authorCount: z.number().int().nonnegative(),
    sourceCounts: z.record(z.number().int().nonnegative()),
    languageCounts: z.record(z.number().int().nonnegative()),
    snapshotCount: z.number().int().nonnegative(),
  }),
  milestones: z.array(narrativeMilestoneSchema),
  topics: z.array(narrativeTopicSchema),
  comparisons: z.array(narrativeSnapshotComparisonSchema),
  limitations: z.array(z.string()),
});

export type NarrativeQueryType = z.infer<typeof narrativeQueryTypeSchema>;
export type NarrativeQueryDefinition = z.infer<typeof narrativeQueryDefinitionSchema>;
export type NarrativeMilestone = z.infer<typeof narrativeMilestoneSchema>;
export type NarrativeTopic = z.infer<typeof narrativeTopicSchema>;
export type NarrativeSnapshotComparison = z.infer<typeof narrativeSnapshotComparisonSchema>;
export type NarrativeEvolutionResult = z.infer<typeof narrativeEvolutionResultSchema>;
