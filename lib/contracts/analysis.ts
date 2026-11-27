import { z } from "zod";

export const featureNameSchema = z.enum([
  "claim_verification",
  "narrative_evolution",
  "account_behavior",
  "coordination",
  "post_boost",
  "deepfake",
  "image_reuse",
]);

export const featureStatusSchema = z.enum([
  "pending",
  "running",
  "completed",
  "unavailable",
  "failed",
]);

export const analysisResultSchema = z.object({
  featureName: featureNameSchema,
  status: featureStatusSchema,
  score: z.number().min(0).max(100).nullable(),
  confidence: z.number().min(0).max(1).nullable(),
  label: z.string().nullable(),
  summary: z.string().nullable(),
  signals: z.array(z.unknown()),
  evidence: z.array(z.unknown()),
  visualPayload: z.unknown(),
  limitations: z.array(z.string()),
  errorCode: z.string().nullable(),
});

export const featureNames = featureNameSchema.options;

export type FeatureName = z.infer<typeof featureNameSchema>;
export type FeatureStatus = z.infer<typeof featureStatusSchema>;
export type AnalysisResult = z.infer<typeof analysisResultSchema>;

