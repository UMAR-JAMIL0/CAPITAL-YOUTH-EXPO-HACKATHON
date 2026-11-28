import "server-only";

import { z } from "zod";
import { embeddedRuntimeConfig } from "./embedded-config.ts";

const optionalUrl = z.string().url().optional().or(z.literal(""));
const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

const serverEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SCRAPEBADGER_API_KEY: z.string().min(1),
  SCRAPEBADGER_BASE_URL: z.string().url().default("https://scrapebadger.com"),
  // Deprecated compatibility settings. ScrapeBadger requests are not capped by the app.
  SCRAPEBADGER_MAX_PAID_CALLS_PER_JOB: z.coerce.number().int().positive().optional(),
  SCRAPEBADGER_MAX_ITEMS_PER_LIST: z.coerce.number().int().positive().optional(),
  SCRAPEBADGER_CACHE_TTL_HOURS: z.coerce.number().int().min(1).default(24),
  SCRAPEBADGER_MIN_CREDITS_REQUIRED: z.coerce.number().int().nonnegative().default(50),
  MAKEREND_BASE_URL: optionalUrl,
  MAKEREND_API_KEY: z.string().optional(),
  IMAGE_SEARCH_BASE_URL: optionalUrl,
  IMAGE_SEARCH_API_KEY: z.string().optional(),
  SERPAPI_API_KEY: z.string().optional(),
  SIGHTENGINE_API_USER: z.string().optional(),
  SIGHTENGINE_API_SECRET: z.string().optional(),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type AppEnv = PublicEnv & ServerEnv;

let cachedEnv: AppEnv | undefined;

function redactIssues(error: z.ZodError): Error {
  const keys = [...new Set(error.issues.map((issue) => issue.path.join(".") || "environment"))];
  return new Error("Invalid environment configuration. Check: " + keys.join(", "));
}

export function parseEnvironment(input: Record<string, unknown>): AppEnv {
  const publicResult = publicEnvSchema.safeParse(input);
  if (!publicResult.success) throw redactIssues(publicResult.error);

  const serverResult = serverEnvSchema.safeParse(input);
  if (!serverResult.success) throw redactIssues(serverResult.error);

  return { ...publicResult.data, ...serverResult.data };
}

export function getServerEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const environmentOverrides = Object.fromEntries(
    Object.entries(process.env).filter(([, value]) => typeof value === "string" && value.length > 0),
  );
  cachedEnv = parseEnvironment({ ...embeddedRuntimeConfig, ...environmentOverrides });
  return cachedEnv;
}

export function resetServerEnvCache(): void {
  cachedEnv = undefined;
}

export function getPublicEnv(): Pick<PublicEnv, "NEXT_PUBLIC_SUPABASE_URL" | "NEXT_PUBLIC_SUPABASE_ANON_KEY"> {
  const env = getServerEnv();
  return {
    NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

