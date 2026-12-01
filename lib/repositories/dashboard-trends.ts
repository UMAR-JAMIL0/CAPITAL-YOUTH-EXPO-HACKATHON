import "server-only";

import { worldwideTrendSnapshotSchema, type WorldwideTrendSnapshot } from "../contracts/trends.ts";
import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import { normalizeDatabaseTimestamp } from "./timestamps.ts";

function repositoryError(code: string, cause?: unknown): Error {
  const error = new Error(code);
  error.name = "DashboardTrendRepositoryError";
  if (cause) (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

export async function getWorldwideTrendSnapshot(): Promise<WorldwideTrendSnapshot | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("dashboard_trend_cache")
    .select("scope,source,topics,credits_used,fetched_at,expires_at")
    .eq("scope", "worldwide")
    .maybeSingle();
  if (error) throw repositoryError("trend_cache_read_failed", error);
  if (!data) return null;
  try {
    return worldwideTrendSnapshotSchema.parse({
      scope: data.scope,
      source: data.source,
      topics: data.topics,
      creditsUsed: data.credits_used,
      fetchedAt: normalizeDatabaseTimestamp(data.fetched_at),
      expiresAt: normalizeDatabaseTimestamp(data.expires_at),
    });
  } catch (cause) {
    throw repositoryError("trend_cache_invalid", cause);
  }
}

export async function putWorldwideTrendSnapshot(snapshot: WorldwideTrendSnapshot): Promise<void> {
  const parsed = worldwideTrendSnapshotSchema.parse(snapshot);
  const { error } = await getSupabaseAdmin().from("dashboard_trend_cache").upsert({
    scope: parsed.scope,
    source: parsed.source,
    topics: parsed.topics,
    credits_used: parsed.creditsUsed,
    fetched_at: parsed.fetchedAt,
    expires_at: parsed.expiresAt,
  }, { onConflict: "scope" });
  if (error) throw repositoryError("trend_cache_write_failed", error);
}
