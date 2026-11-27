import "server-only";

import { z } from "zod";
import { getServerEnv } from "./env.ts";

const accountEnvSchema = z.object({
  INGESTION_MODE: z.enum(["live", "fixture"]).default("live"),
  SCRAPEBADGER_API_KEY: z.string().min(1),
  SCRAPEBADGER_BASE_URL: z.string().url().default("https://scrapebadger.com"),
  SCRAPEBADGER_MIN_CREDITS_REQUIRED: z.coerce.number().int().nonnegative().default(50),
  SCRAPEBADGER_CACHE_TTL_HOURS: z.coerce.number().int().min(1).default(24),
});

export type AccountEnv = z.infer<typeof accountEnvSchema>;

export function getAccountEnv(): AccountEnv {
  try {
    const full = getServerEnv();
    return {
      INGESTION_MODE: full.INGESTION_MODE,
      SCRAPEBADGER_API_KEY: full.SCRAPEBADGER_API_KEY,
      SCRAPEBADGER_BASE_URL: full.SCRAPEBADGER_BASE_URL,
      SCRAPEBADGER_MIN_CREDITS_REQUIRED: full.SCRAPEBADGER_MIN_CREDITS_REQUIRED,
      SCRAPEBADGER_CACHE_TTL_HOURS: full.SCRAPEBADGER_CACHE_TTL_HOURS,
    };
  } catch {
    const result = accountEnvSchema.safeParse(process.env);
    if (!result.success) throw new Error("Invalid account-analysis environment configuration");
    return result.data;
  }
}
