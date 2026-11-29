import { z } from "zod";
import { accountBehaviorGraphSchema, accountBehaviorResultSchema } from "../contracts/account-behavior.ts";
import { claimVerificationResultSchema } from "../contracts/claim-verification.ts";
import { deepfakeAssessmentSchema, imageReuseAssessmentSchema, mediaAssessmentRunSchema } from "../contracts/media-assessment.ts";
import { narrativeEvolutionResultSchema } from "../contracts/narrative-evolution.ts";
import { phase5ResultSchema } from "../contracts/phase5-coordination.ts";
import { normalizedAccountSchema, normalizedTweetSchema } from "../contracts/source.ts";

export type FeatureResultSnapshot = {
  input: string;
  reportId: string | null;
  savedAt: string;
  result: unknown;
};

const KEY_PREFIX = "x-integrity.feature-result.v1.";
const narrativeResponseSchema = z.object({
  source: z.enum(["cache", "refresh"]),
  result: narrativeEvolutionResultSchema,
  providerUsage: z.object({
    requestCount: z.number().int().nonnegative(),
    creditsUsed: z.number().int().nonnegative().nullable(),
    cacheHits: z.number().int().nonnegative(),
    requests: z.array(z.object({
      query: z.string(),
      cacheHit: z.boolean(),
      creditsUsed: z.number().int().nonnegative().nullable(),
    })),
  }),
});
const accountResponseSchema = z.object({
  source: z.string(),
  cacheKey: z.string().optional(),
  username: z.string().min(1),
  providerAccountId: z.string().nullable().optional(),
  profile: normalizedAccountSchema.optional(),
  tweets: z.array(normalizedTweetSchema).optional(),
  result: accountBehaviorResultSchema,
  graph: accountBehaviorGraphSchema.nullable().optional(),
  totalCreditsUsed: z.number().int().nonnegative(),
  requestCount: z.number().int().nonnegative(),
  fetchedAt: z.string().datetime(),
  expiresAt: z.string().datetime().optional(),
});

function storageKey(featureSlug: string): string {
  return `${KEY_PREFIX}${encodeURIComponent(featureSlug)}`;
}

export function readFeatureResultSnapshot(featureSlug: string): FeatureResultSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey(featureSlug));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<FeatureResultSnapshot>;
    if (typeof value.input !== "string" || !value.input.trim()
      || !(typeof value.reportId === "string" || value.reportId === null)
      || typeof value.savedAt !== "string" || Number.isNaN(Date.parse(value.savedAt))
      || value.result === undefined || value.result === null) return null;
    return { input: value.input, reportId: value.reportId, savedAt: value.savedAt, result: value.result };
  } catch {
    return null;
  }
}

export function saveFeatureResultSnapshot(featureSlug: string, snapshot: FeatureResultSnapshot): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.sessionStorage.setItem(storageKey(featureSlug), JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function clearFeatureResultSnapshot(featureSlug: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(storageKey(featureSlug));
  } catch {
    // The current view can still be cleared if session storage is unavailable.
  }
}

export function validateFeatureResult(featureSlug: string, value: unknown): unknown | null {
  switch (featureSlug) {
    case "narrative-evolution": {
      const parsed = narrativeResponseSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    }
    case "coordination":
    case "post-boost": {
      const parsed = phase5ResultSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    }
    case "deepfake":
    case "image-reuse": {
      const parsed = mediaAssessmentRunSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    }
    case "account-behavior": {
      const parsed = accountResponseSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    }
    default:
      return null;
  }
}

export function validateSharedFeatureResult(featureSlug: string, value: unknown, partnerResults: unknown[] = []): unknown | null {
  if (featureSlug === "claim-verification") {
    const parsed = claimVerificationResultSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  }
  if (featureSlug === "narrative-evolution") {
    const wrapped = record(value);
    const candidate = wrapped.result
      ? { source: "cache", result: wrapped.result, providerUsage: wrapped.providerUsage }
      : { source: "cache", result: value, providerUsage: { requestCount: 0, creditsUsed: null, cacheHits: 0, requests: [] } };
    const parsed = narrativeResponseSchema.safeParse(candidate);
    return parsed.success ? parsed.data : null;
  }
  if (featureSlug === "coordination" || featureSlug === "post-boost") {
    const direct = record(value).sharedResult ?? value;
    const parsedDirect = phase5ResultSchema.safeParse(direct);
    if (parsedDirect.success) return parsedDirect.data;
    const ownPayload = record(direct);
    const partnerRow = record(partnerResults[0]);
    const partnerPayload = record(partnerRow.visual_payload ?? partnerRow.visualPayload);
    const coordinationPayload = featureSlug === "coordination" ? ownPayload : partnerPayload;
    const boostPayload = featureSlug === "post-boost" ? ownPayload : partnerPayload;
    const graph = coordinationPayload.graph ?? boostPayload.graph;
    const candidate = {
      version: 2,
      inputType: "post",
      focalPostId: typeof record(graph).rootPostId === "string" ? record(graph).rootPostId : null,
      narrative: coordinationPayload.narrative,
      postBoost: boostPayload.postBoost,
      graph,
      coverage: coordinationPayload.coverage ?? boostPayload.coverage,
      source: coordinationPayload.source ?? boostPayload.source,
      limitations: [...new Set([
        ...(Array.isArray(coordinationPayload.limitations) ? coordinationPayload.limitations : []),
        ...(Array.isArray(boostPayload.limitations) ? boostPayload.limitations : []),
      ])],
    };
    const parsed = phase5ResultSchema.safeParse(candidate);
    return parsed.success ? parsed.data : null;
  }
  if (featureSlug === "deepfake") {
    const full = mediaAssessmentRunSchema.safeParse(record(value).sharedRun ?? value);
    if (full.success) return full.data;
    const assessment = deepfakeAssessmentSchema.safeParse(value);
    return assessment.success ? assessment.data : null;
  }
  if (featureSlug === "image-reuse") {
    const full = mediaAssessmentRunSchema.safeParse(record(value).sharedRun ?? value);
    if (full.success) return full.data;
    const assessment = imageReuseAssessmentSchema.safeParse(value);
    return assessment.success ? assessment.data : null;
  }
  return validateFeatureResult(featureSlug, value);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
