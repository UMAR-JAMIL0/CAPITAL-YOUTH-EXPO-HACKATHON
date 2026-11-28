import "server-only";

import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import { normalizeDatabaseTimestamp } from "./timestamps.ts";

export type NarrativeQueryType = "Latest" | "Top" | "Media";

export type NarrativeEvolutionSnapshotInput = {
  reportId: string;
  seedPostId: string;
  cacheKey: string;
  sourceProvider: "scrapebadger";
  query: string;
  queryType: NarrativeQueryType;
  cursor: string | null;
  count: number;
  sourceCacheKeys: string[];
  tweets: unknown[];
  returnedCount: number;
  creditsUsed: number | null;
  httpStatus: number;
  rateLimit: Record<string, unknown>;
  fetchedAt: string;
  expiresAt: string;
};

export type NarrativeEvolutionSnapshot = NarrativeEvolutionSnapshotInput & {
  id: string;
  createdAt: string;
};

function mapRow(row: Record<string, unknown>): NarrativeEvolutionSnapshot {
  return {
    id: String(row.id),
    reportId: String(row.report_id),
    seedPostId: String(row.seed_post_id),
    cacheKey: String(row.cache_key),
    sourceProvider: "scrapebadger",
    query: String(row.query_text),
    queryType: row.query_type as NarrativeQueryType,
    cursor: row.cursor_value == null ? null : String(row.cursor_value),
    count: Number(row.requested_count),
    sourceCacheKeys: Array.isArray(row.source_cache_keys) ? row.source_cache_keys.map(String) : [],
    tweets: Array.isArray(row.normalized_tweets) ? row.normalized_tweets : [],
    returnedCount: Number(row.returned_count ?? 0),
    creditsUsed: typeof row.credits_used === "number" ? row.credits_used : null,
    httpStatus: Number(row.http_status ?? 200),
    rateLimit: row.rate_limit && typeof row.rate_limit === "object" ? row.rate_limit as Record<string, unknown> : {},
    fetchedAt: normalizeDatabaseTimestamp(row.fetched_at),
    expiresAt: normalizeDatabaseTimestamp(row.expires_at),
    createdAt: normalizeDatabaseTimestamp(row.created_at),
  };
}

function repositoryError(code: string, cause?: unknown): Error {
  const error = new Error(code);
  error.name = "NarrativeSnapshotRepositoryError";
  if (cause) (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

export async function getFreshNarrativeEvolutionSnapshot(cacheKey: string): Promise<NarrativeEvolutionSnapshot | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("narrative_evolution_snapshots")
    .select("*")
    .eq("cache_key", cacheKey)
    .eq("source_provider", "scrapebadger")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw repositoryError("narrative_snapshot_read_failed", error);
  return data ? mapRow(data as Record<string, unknown>) : null;
}

export async function putNarrativeEvolutionSnapshot(input: NarrativeEvolutionSnapshotInput): Promise<NarrativeEvolutionSnapshot> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("narrative_evolution_snapshots")
    .insert({
      report_id: input.reportId,
      seed_post_id: input.seedPostId,
      cache_key: input.cacheKey,
      source_provider: input.sourceProvider,
      query_text: input.query,
      query_type: input.queryType,
      cursor_value: input.cursor,
      requested_count: input.count,
      source_cache_keys: input.sourceCacheKeys,
      normalized_tweets: input.tweets,
      returned_count: input.returnedCount,
      credits_used: input.creditsUsed,
      http_status: input.httpStatus,
      rate_limit: input.rateLimit,
      fetched_at: input.fetchedAt,
      expires_at: input.expiresAt,
    })
    .select("*")
    .single();
  if (error || !data) {
    if ((error as { code?: string } | null)?.code === "23505") {
      const existing = await getFreshNarrativeEvolutionSnapshot(input.cacheKey);
      if (existing) return existing;
    }
    throw repositoryError("narrative_snapshot_write_failed", error);
  }
  return mapRow(data as Record<string, unknown>);
}

export async function listNarrativeEvolutionSnapshots(reportId: string, seedPostId: string, limit = 20): Promise<NarrativeEvolutionSnapshot[]> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("narrative_evolution_snapshots")
    .select("*")
    .eq("report_id", reportId)
    .eq("seed_post_id", seedPostId)
    .eq("source_provider", "scrapebadger")
    .order("fetched_at", { ascending: true })
    .limit(Math.max(1, Math.min(100, limit)));
  if (error) throw repositoryError("narrative_snapshot_list_failed", error);
  return (data ?? []).map((row) => mapRow(row as Record<string, unknown>));
}
