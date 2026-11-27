import { z } from "zod";

export const phase5EvidenceCategorySchema = z.enum([
  "trend",
  "content",
  "timing",
  "engagement",
  "network",
  "account",
  "provider",
  "coverage",
]);

export const phase5EvidenceDirectionSchema = z.enum([
  "supports_broad_trend",
  "supports_coordination",
  "supports_boost",
  "context",
  "limitation",
]);

export const phase5EvidenceSchema = z.object({
  code: z.string().min(1),
  category: phase5EvidenceCategorySchema,
  direction: phase5EvidenceDirectionSchema,
  strength: z.number().min(0).max(1),
  title: z.string().min(1),
  explanation: z.string().min(1),
  values: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])),
  accountIds: z.array(z.string()),
  tweetIds: z.array(z.string()),
  sourceEndpoint: z.string().nullable(),
  snapshotId: z.string().nullable(),
});

export const phase5NodeRoleSchema = z.enum(["author", "retweeter", "related", "replier", "quoter", "favoriter"]);

export const coordinationNodeSchema = z.object({
  id: z.string().min(1),
  providerAccountId: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string(),
  role: phase5NodeRoleSchema,
  profileImageUrl: z.string().url().nullable(),
  automationScore: z.number().min(0).max(100).nullable(),
  automationLabel: z.string().nullable(),
  relatedTweetIds: z.array(z.string()),
});

export const coordinationEdgeSchema = z.object({
  id: z.string().min(1),
  sourceAccountId: z.string().min(1),
  targetAccountId: z.string().min(1),
  relation: z.enum(["amplifies", "similar_content", "shared_url", "shared_media", "temporal_similarity"]),
  score: z.number().min(0).max(100),
  signals: z.array(phase5EvidenceSchema),
  evidenceTweetIds: z.array(z.string()),
});

export const coordinationClusterSchema = z.object({
  id: z.string().min(1),
  memberAccountIds: z.array(z.string()),
  edgeIds: z.array(z.string()),
  score: z.number().min(0).max(100),
  density: z.number().min(0).max(1),
  signals: z.array(phase5EvidenceSchema),
  summary: z.string(),
});

export const narrativeStatusSchema = z.enum([
  "likely_broad_trend_signals",
  "mixed_evidence",
  "likely_coordinated_amplification_signals",
  "insufficient_data",
]);

export const narrativeTrendAssessmentSchema = z.object({
  status: narrativeStatusSchema,
  broadTrendScore: z.number().min(0).max(100).nullable(),
  coordinatedAmplificationScore: z.number().min(0).max(100).nullable(),
  confidence: z.number().min(0).max(1),
  sample: z.object({
    tweetCount: z.number().int().nonnegative(),
    uniqueAuthorCount: z.number().int().nonnegative(),
    sourceCounts: z.record(z.number().int().nonnegative()),
    snapshotCount: z.number().int().nonnegative(),
    trendMatches: z.number().int().nonnegative(),
    wordingClusterCount: z.number().int().nonnegative(),
  }),
  evidence: z.array(phase5EvidenceSchema),
  limitations: z.array(z.string()),
});

export const postBoostStatusSchema = z.enum([
  "low_boost_signals",
  "mixed_boost_signals",
  "elevated_boost_signals",
  "insufficient_data",
]);

export const postBoostAssessmentSchema = z.object({
  status: postBoostStatusSchema,
  score: z.number().min(0).max(100).nullable(),
  confidence: z.number().min(0).max(1),
  factorScores: z.object({
    timing: z.number().min(0).max(100).nullable(),
    concentration: z.number().min(0).max(100).nullable(),
    contentTemplating: z.number().min(0).max(100).nullable(),
    accountContext: z.number().min(0).max(100).nullable(),
    independentResponses: z.number().min(0).max(100).nullable(),
    crossSurfaceOverlap: z.number().min(0).max(100).nullable(),
    trendAlignment: z.number().min(0).max(100).nullable(),
  }),
  observed: z.object({
    focalMetrics: z.record(z.number().int().nonnegative().nullable()),
    participantCounts: z.record(z.number().int().nonnegative()),
    snapshotCount: z.number().int().nonnegative(),
    velocityAvailable: z.boolean(),
  }),
  evidence: z.array(phase5EvidenceSchema),
  limitations: z.array(z.string()),
});

export const phase5GraphSchema = z.object({
  nodes: z.array(coordinationNodeSchema),
  edges: z.array(coordinationEdgeSchema),
  clusters: z.array(coordinationClusterSchema),
  rootPostId: z.string().nullable(),
  evidenceSurfaceCounts: z.record(z.number().int().nonnegative()),
});

export const phase5CoverageSchema = z.object({
  endpointsAttempted: z.array(z.string()),
  endpointsSucceeded: z.array(z.string()),
  endpointsFailed: z.array(z.string()),
  retweeterCount: z.number().int().nonnegative(),
  replyCount: z.number().int().nonnegative(),
  quoteCount: z.number().int().nonnegative(),
  favoriterCount: z.number().int().nonnegative(),
  relatedTweetCount: z.number().int().nonnegative(),
  uniqueAuthorCount: z.number().int().nonnegative(),
  phase4AssessmentCount: z.number().int().nonnegative(),
  trendSnapshotCount: z.number().int().nonnegative(),
  metricSnapshotCount: z.number().int().nonnegative(),
});

export const phase5SourceSchema = z.object({
  provider: z.enum(["scrapebadger", "fixture"]),
  cacheKeys: z.array(z.string()),
  creditsUsed: z.number().int().nonnegative(),
  capturedAt: z.string().datetime(),
  rulesetVersion: z.string().min(1),
});

export const phase5ResultSchema = z.object({
  version: z.literal(2),
  inputType: z.enum(["post", "profile"]),
  focalPostId: z.string().nullable(),
  narrative: narrativeTrendAssessmentSchema,
  postBoost: postBoostAssessmentSchema,
  graph: phase5GraphSchema,
  coverage: phase5CoverageSchema,
  source: phase5SourceSchema,
  limitations: z.array(z.string()),
});

export type Phase5Evidence = z.infer<typeof phase5EvidenceSchema>;
export type CoordinationNode = z.infer<typeof coordinationNodeSchema>;
export type CoordinationEdge = z.infer<typeof coordinationEdgeSchema>;
export type CoordinationCluster = z.infer<typeof coordinationClusterSchema>;
export type NarrativeTrendAssessment = z.infer<typeof narrativeTrendAssessmentSchema>;
export type PostBoostAssessment = z.infer<typeof postBoostAssessmentSchema>;
export type Phase5Graph = z.infer<typeof phase5GraphSchema>;
export type Phase5Coverage = z.infer<typeof phase5CoverageSchema>;
export type Phase5Source = z.infer<typeof phase5SourceSchema>;
export type Phase5Result = z.infer<typeof phase5ResultSchema>;
