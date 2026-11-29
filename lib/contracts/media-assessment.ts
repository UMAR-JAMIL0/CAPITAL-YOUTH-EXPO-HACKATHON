import { z } from "zod";

export const mediaDescriptorSchema = z.object({
  mediaIndex: z.number().int().nonnegative(),
  mediaKey: z.string().nullable(),
  type: z.enum(["photo", "video", "animated_gif", "unknown"]),
  url: z.string().url().nullable(),
  previewImageUrl: z.string().url().nullable(),
  width: z.number().int().nonnegative().nullable(),
  height: z.number().int().nonnegative().nullable(),
  altText: z.string().nullable(),
});

export const mediaAssessmentStatusSchema = z.enum([
  "assessment_available",
  "partial",
  "matches_found",
  "no_matches_found",
  "insufficient_search_coverage",
  "unsupported_media",
  "unavailable",
]);

export const mediaProcessingMetadataSchema = z.object({
  sha256: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]).nullable(),
  byteLength: z.number().int().nonnegative().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
});

export const deepfakeAssessmentSchema = z.object({
  version: z.literal(1),
  status: z.enum(["assessment_available", "partial", "unsupported_media", "unavailable"]),
  mediaIndex: z.number().int().nonnegative(),
  mediaKey: z.string().nullable(),
  models: z.object({
    deepfake: z.object({ status: z.enum(["available", "unavailable"]), score: z.number().min(0).max(1).nullable() }),
    aiGenerated: z.object({ status: z.enum(["available", "unavailable"]), score: z.number().min(0).max(1).nullable() }),
  }),
  provider: z.literal("sightengine").nullable(),
  modelSet: z.array(z.enum(["deepfake", "genai"])),
  requestId: z.string().nullable(),
  operations: z.number().int().nonnegative().nullable(),
  processing: mediaProcessingMetadataSchema,
  fetchedAt: z.string().datetime().nullable(),
  cacheHit: z.boolean(),
  limitations: z.array(z.string()),
});

export const imageReuseMatchSchema = z.object({
  id: z.string().min(1),
  matchKind: z.enum(["exact_file_match", "provider_exact_match", "visual_match"]),
  title: z.string().nullable(),
  pageUrl: z.string().url(),
  imageUrl: z.string().url().nullable(),
  thumbnailUrl: z.string().url().nullable(),
  domain: z.string().min(1),
  source: z.string().nullable(),
  observedDate: z.string().datetime().nullable(),
  providerDateLabel: z.string().nullable(),
  dateQuality: z.enum(["provider_index", "unknown"]),
  position: z.number().int().positive().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  exactMatchProviderFlag: z.boolean().nullable(),
  provenance: z.enum(["serpapi_google_lens", "local_sha256"]),
});

export const imageReuseAssessmentSchema = z.object({
  version: z.literal(1),
  status: z.enum(["matches_found", "no_matches_found", "insufficient_search_coverage", "unsupported_media", "unavailable"]),
  mediaIndex: z.number().int().nonnegative(),
  mediaKey: z.string().nullable(),
  matches: z.array(imageReuseMatchSchema),
  searchId: z.string().nullable(),
  provider: z.literal("serpapi_google_lens").nullable(),
  searches: z.number().int().nonnegative().nullable(),
  cacheHit: z.boolean(),
  fetchedAt: z.string().datetime().nullable(),
  coverageNote: z.string(),
  limitations: z.array(z.string()),
});

export const mediaProviderUsageSchema = z.object({
  serpapi: z.object({
    requests: z.number().int().nonnegative(),
    searches: z.number().int().nonnegative().nullable(),
    cacheHit: z.boolean(),
    errorCode: z.string().nullable(),
  }),
  sightengine: z.object({
    requests: z.number().int().nonnegative(),
    operations: z.number().int().nonnegative().nullable(),
    cacheHit: z.boolean(),
    errorCode: z.string().nullable(),
  }),
});

export const mediaAssessmentRunSchema = z.object({
  reportId: z.string().uuid(),
  media: mediaDescriptorSchema,
  processing: mediaProcessingMetadataSchema,
  deepfake: deepfakeAssessmentSchema,
  imageReuse: imageReuseAssessmentSchema,
  providerUsage: mediaProviderUsageSchema,
  sourceCacheKey: z.string().min(1),
});

export const uploadedMediaAssessmentRunSchema = z.object({
  version: z.literal(1),
  source: z.literal("direct_upload"),
  processing: mediaProcessingMetadataSchema,
  deepfake: deepfakeAssessmentSchema,
  imageReuse: imageReuseAssessmentSchema,
  providerUsage: mediaProviderUsageSchema,
});

export const savedUploadedMediaAssessmentSchema = uploadedMediaAssessmentRunSchema.extend({
  id: z.string().uuid().nullable(),
  savedAt: z.string().datetime().nullable(),
  sharedCacheHit: z.boolean(),
  historySaved: z.boolean(),
});

export const uploadedMediaHistorySummarySchema = z.object({
  id: z.string().uuid(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  byteLength: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  deepfakeStatus: deepfakeAssessmentSchema.shape.status,
  imageReuseStatus: imageReuseAssessmentSchema.shape.status,
  matchCount: z.number().int().nonnegative(),
  savedAt: z.string().datetime(),
});

export type MediaDescriptor = z.infer<typeof mediaDescriptorSchema>;
export type MediaProcessingMetadata = z.infer<typeof mediaProcessingMetadataSchema>;
export type DeepfakeAssessment = z.infer<typeof deepfakeAssessmentSchema>;
export type ImageReuseMatch = z.infer<typeof imageReuseMatchSchema>;
export type ImageReuseAssessment = z.infer<typeof imageReuseAssessmentSchema>;
export type MediaAssessmentRun = z.infer<typeof mediaAssessmentRunSchema>;
export type UploadedMediaAssessmentRun = z.infer<typeof uploadedMediaAssessmentRunSchema>;
export type SavedUploadedMediaAssessment = z.infer<typeof savedUploadedMediaAssessmentSchema>;
export type UploadedMediaHistorySummary = z.infer<typeof uploadedMediaHistorySummarySchema>;
