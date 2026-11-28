import { z } from "zod";

export type UUID = string;

export const inputTypeSchema = z.enum(["post", "profile"]);
export const reportStatusSchema = z.enum(["pending", "running", "completed", "partial", "failed"]);
export const overallStatusSchema = z.enum([
  "low_signals",
  "mixed_signals",
  "elevated_automation_signals",
  "elevated_coordination_signals",
  "insufficient_data",
]);

export const reportCreateInputSchema = z.object({
  sessionId: z.string().uuid(),
  inputUrl: z.string().url(),
  canonicalUrl: z.string().url(),
  inputType: inputTypeSchema,
  configSnapshot: z.record(z.unknown()),
});

export const reportRecordSchema = reportCreateInputSchema.extend({
  id: z.string().uuid(),
  status: reportStatusSchema,
  overallStatus: overallStatusSchema.nullable(),
  sourceProvider: z.string().min(1),
  contractVersion: z.literal(1),
  sourceMeta: z.record(z.unknown()),
  coverage: z.record(z.unknown()),
  creditsUsed: z.number().int().nonnegative(),
  rateLimit: z.record(z.unknown()),
  createdAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
});

export const reportEventSchema = z.object({
  eventType: z.string().min(1),
  payload: z.record(z.unknown()),
});

export const reportHistorySummarySchema = reportRecordSchema.pick({
  id: true,
  inputUrl: true,
  canonicalUrl: true,
  inputType: true,
  status: true,
  overallStatus: true,
  creditsUsed: true,
  createdAt: true,
  completedAt: true,
});

export type InputType = z.infer<typeof inputTypeSchema>;
export type ReportStatus = z.infer<typeof reportStatusSchema>;
export type OverallStatus = z.infer<typeof overallStatusSchema>;
export type ReportCreateInput = z.infer<typeof reportCreateInputSchema>;
export type ReportRecord = z.infer<typeof reportRecordSchema>;
export type ReportEvent = z.infer<typeof reportEventSchema>;
export type ReportHistorySummary = z.infer<typeof reportHistorySummarySchema>;

