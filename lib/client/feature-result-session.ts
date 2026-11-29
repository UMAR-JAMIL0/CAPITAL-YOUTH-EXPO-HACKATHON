import { z } from "zod";
import { accountBehaviorGraphSchema, accountBehaviorResultSchema } from "../contracts/account-behavior.ts";
import { mediaAssessmentRunSchema } from "../contracts/media-assessment.ts";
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
