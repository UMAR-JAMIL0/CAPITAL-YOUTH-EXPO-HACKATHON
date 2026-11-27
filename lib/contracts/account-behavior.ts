import { z } from "zod";

export const automationLabelSchema = z.enum([
  "low_likelihood",
  "medium_likelihood",
  "high_likelihood",
  "unclear",
]);

export const behaviorSignalSchema = z.object({
  code: z.string().min(1),
  category: z.enum(["profile", "activity", "content", "interaction", "network"]),
  direction: z.enum(["raises", "lowers", "context"]),
  strength: z.number().min(0).max(1),
  observed: z.boolean(),
  title: z.string().min(1),
  explanation: z.string().min(1),
  evidence: z.object({
    field: z.string().optional(),
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
    tweetIds: z.array(z.string()).optional(),
    accountIds: z.array(z.string()).optional(),
  }),
});

export const accountCoverageSchema = z.object({
  profileFields: z.number().int().nonnegative(),
  activityPosts: z.number().int().nonnegative(),
  comparablePosts: z.number().int().nonnegative(),
  observedCategories: z.number().int().nonnegative().max(5),
});

export const accountBehaviorAssessmentSchema = z.object({
  providerAccountId: z.string().min(1),
  username: z.string().min(1),
  score: z.number().min(0).max(100).nullable(),
  label: automationLabelSchema,
  confidence: z.number().min(0).max(1),
  signals: z.array(behaviorSignalSchema),
  dataCoverage: accountCoverageSchema,
  limitations: z.array(z.string()),
});

export const accountAggregateSchema = z.object({
  status: z.enum([
    "low_signals",
    "mixed_signals",
    "elevated_automation_signals",
    "insufficient_data",
  ]),
  highLikelihoodRatio: z.number().min(0).max(1).nullable(),
  summary: z.string(),
});

export const accountBehaviorResultSchema = z.object({
  version: z.literal(1),
  analyzedAccountCount: z.number().int().nonnegative(),
  scoredAccountCount: z.number().int().nonnegative(),
  highLikelihoodCount: z.number().int().nonnegative(),
  assessments: z.array(accountBehaviorAssessmentSchema),
  aggregate: accountAggregateSchema,
  limitations: z.array(z.string()),
});

export type AutomationLabel = z.infer<typeof automationLabelSchema>;
export type BehaviorSignal = z.infer<typeof behaviorSignalSchema>;
export type AccountCoverage = z.infer<typeof accountCoverageSchema>;
export type AccountBehaviorAssessment = z.infer<typeof accountBehaviorAssessmentSchema>;
export type AccountBehaviorResult = z.infer<typeof accountBehaviorResultSchema>;

