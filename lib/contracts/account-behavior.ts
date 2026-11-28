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

/**
 * A normalized graph projection of an account assessment. Keeping this beside
 * the assessment contract means the API and the visual layer share one stable
 * representation while the scoring implementation can evolve independently.
 */
export const behaviorGraphNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  type: z.enum(["account", "category", "signal"]),
  category: z.enum(["profile", "activity", "content", "interaction", "network"]).nullable(),
  direction: z.enum(["raises", "lowers", "context"]).nullable(),
  observed: z.boolean(),
  score: z.number().min(0).max(100).nullable(),
  botSignal: z.number().min(0).max(100).nullable(),
  semanticDistance: z.number().min(0).max(1),
  tone: z.enum(["alert", "watch", "normal", "neutral"]),
  detail: z.string().min(1),
  metadata: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
});

export const behaviorGraphEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  relation: z.enum(["category_signal", "account_category", "account_signal"]),
  semanticDistance: z.number().min(0).max(1),
});

export const accountBehaviorGraphSchema = z.object({
  version: z.literal(1),
  threshold: z.number().min(0).max(100),
  score: z.number().min(0).max(100).nullable(),
  isAboveThreshold: z.boolean(),
  tone: z.enum(["alert", "watch", "normal", "neutral"]),
  nodes: z.array(behaviorGraphNodeSchema),
  edges: z.array(behaviorGraphEdgeSchema),
});

export type AutomationLabel = z.infer<typeof automationLabelSchema>;
export type BehaviorSignal = z.infer<typeof behaviorSignalSchema>;
export type AccountCoverage = z.infer<typeof accountCoverageSchema>;
export type AccountBehaviorAssessment = z.infer<typeof accountBehaviorAssessmentSchema>;
export type AccountBehaviorResult = z.infer<typeof accountBehaviorResultSchema>;
export type BehaviorGraphNode = z.infer<typeof behaviorGraphNodeSchema>;
export type BehaviorGraphEdge = z.infer<typeof behaviorGraphEdgeSchema>;
export type AccountBehaviorGraph = z.infer<typeof accountBehaviorGraphSchema>;

