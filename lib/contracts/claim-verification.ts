import { z } from "zod";

export const claimCheckabilitySchema = z.enum(["checkable", "not_checkable", "ambiguous"]);
export const claimStatusSchema = z.enum([
  "supported_by_available_evidence",
  "contradicted_by_available_evidence",
  "mixed_evidence",
  "unverified",
  "not_checkable",
  "insufficient_sources",
]);

export const claimRelationSchema = z.enum(["supports", "contradicts", "context", "not_relevant"]);

export const claimEvidenceSchema = z.object({
  id: z.string().min(1),
  claimId: z.string().min(1),
  url: z.string().url(),
  canonicalUrl: z.string().url(),
  domain: z.string().min(1),
  title: z.string().nullable(),
  publisher: z.string().nullable(),
  publishedAt: z.string().datetime().nullable(),
  retrievedAt: z.string().datetime(),
  relation: claimRelationSchema,
  excerpt: z.string().max(10000),
  sourceType: z.string().min(1),
  underlyingSourceKey: z.string().nullable(),
  provenance: z.record(z.unknown()),
});

export const claimSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  sourceTweetId: z.string().min(1),
  sourceSpan: z.object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() }).nullable(),
  checkability: claimCheckabilitySchema,
  status: claimStatusSchema,
  confidence: z.number().min(0).max(1),
  explanation: z.string().min(1),
  evidenceIds: z.array(z.string()),
  limitations: z.array(z.string()),
});

export const claimProviderUsageSchema = z.object({
  provider: z.string().min(1),
  requestCount: z.number().int().nonnegative(),
  creditsUsed: z.number().int().nonnegative().nullable(),
  documentedCreditsPerRequest: z.number().int().nonnegative().nullable(),
  maxCreditsPerRequest: z.number().int().positive(),
  requestsOverLimit: z.number().int().nonnegative(),
  requestAudits: z.array(z.object({
    provider: z.string().optional(),
    operation: z.string().optional(),
    endpoint: z.string().min(1),
    requestParams: z.record(z.unknown()),
    httpStatus: z.number().int().nullable(),
    creditsUsed: z.number().int().nonnegative().nullable(),
    cacheHit: z.boolean(),
    tokenUsage: z.object({
      promptTokens: z.number().int().nonnegative().nullable(),
      completionTokens: z.number().int().nonnegative().nullable(),
      totalTokens: z.number().int().nonnegative().nullable(),
    }).nullable().optional(),
    rateLimitLimit: z.number().int().nonnegative().nullable(),
    rateLimitRemaining: z.number().int().nonnegative().nullable(),
    rateLimitResetAt: z.string().datetime().nullable(),
    retryAfterSeconds: z.number().int().nonnegative().nullable(),
  })),
});

export const claimOverallStatusSchema = z.enum([
  "supported_by_available_evidence",
  "contradicted_by_available_evidence",
  "mixed_evidence",
  "insufficient_sources",
]);

export const claimOverallAssessmentSchema = z.object({
  status: claimOverallStatusSchema,
  checkableClaimCount: z.number().int().nonnegative(),
  supportedClaimCount: z.number().int().nonnegative(),
  contradictedClaimCount: z.number().int().nonnegative(),
  mixedClaimCount: z.number().int().nonnegative(),
  insufficientClaimCount: z.number().int().nonnegative(),
});

export const claimVerificationResultSchema = z.object({
  version: z.literal(1),
  status: z.enum(["completed", "partial", "unavailable", "insufficient_data"]),
  postId: z.string().nullable(),
  extractionVersion: z.string().min(1),
  claims: z.array(claimSchema),
  evidence: z.array(claimEvidenceSchema),
  overallAssessment: claimOverallAssessmentSchema.optional(),
  providerUsage: claimProviderUsageSchema,
  limitations: z.array(z.string()),
});

export type ClaimCheckability = z.infer<typeof claimCheckabilitySchema>;
export type ClaimStatus = z.infer<typeof claimStatusSchema>;
export type ClaimRelation = z.infer<typeof claimRelationSchema>;
export type ClaimEvidence = z.infer<typeof claimEvidenceSchema>;
export type Claim = z.infer<typeof claimSchema>;
export type ClaimProviderUsage = z.infer<typeof claimProviderUsageSchema>;
export type ClaimOverallStatus = z.infer<typeof claimOverallStatusSchema>;
export type ClaimOverallAssessment = z.infer<typeof claimOverallAssessmentSchema>;
export type ClaimVerificationResult = z.infer<typeof claimVerificationResultSchema>;
