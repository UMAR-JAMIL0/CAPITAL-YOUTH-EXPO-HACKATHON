import "server-only";

import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import { normalizeDatabaseTimestamp } from "./timestamps.ts";

export type Phase5SnapshotInput = {
  reportId: string;
  focalPostId: string;
  cacheKey: string;
  sourceProvider?: string;
  evidenceDepth?: string;
  queryText?: string | null;
  queryType?: string | null;
  trendScope?: string | null;
  trendWoeid?: string | null;
  sourceCacheKeys?: string[];
  endpointCoverage?: Record<string, unknown>;
  normalizedSnapshot: unknown;
  requestAuditIds?: string[];
  creditsUsed?: number;
  capturedAt: string;
  expiresAt: string;
};

export type Phase5SnapshotRecord = Phase5SnapshotInput & {
  id: string;
  createdAt: string;
};

function mapRow(row: Record<string, unknown>): Phase5SnapshotRecord {
  return {
    id: String(row.id),
    reportId: String(row.report_id),
    focalPostId: String(row.focal_post_id),
    cacheKey: String(row.cache_key),
    sourceProvider: String(row.source_provider ?? "scrapebadger"),
    evidenceDepth: String(row.evidence_depth ?? "cached"),
    queryText: row.query_text === null || row.query_text === undefined ? null : String(row.query_text),
    queryType: row.query_type === null || row.query_type === undefined ? null : String(row.query_type),
    trendScope: row.trend_scope === null || row.trend_scope === undefined ? null : String(row.trend_scope),
    trendWoeid: row.trend_woeid === null || row.trend_woeid === undefined ? null : String(row.trend_woeid),
    sourceCacheKeys: Array.isArray(row.source_cache_keys) ? row.source_cache_keys.map(String) : [],
    endpointCoverage: row.endpoint_coverage && typeof row.endpoint_coverage === "object" ? row.endpoint_coverage as Record<string, unknown> : {},
    normalizedSnapshot: row.normalized_snapshot ?? {},
    requestAuditIds: Array.isArray(row.request_audit_ids) ? row.request_audit_ids.map(String) : [],
    creditsUsed: Number(row.credits_used ?? 0),
    capturedAt: normalizeDatabaseTimestamp(row.captured_at),
    expiresAt: normalizeDatabaseTimestamp(row.expires_at),
    createdAt: normalizeDatabaseTimestamp(row.created_at),
  };
}

export async function getFreshPhase5Snapshot(cacheKey: string): Promise<Phase5SnapshotRecord | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("phase5_snapshots")
    .select("*")
    .eq("cache_key", cacheKey)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error("phase5_snapshot_read_failed");
  return data ? mapRow(data as Record<string, unknown>) : null;
}

export async function putPhase5Snapshot(input: Phase5SnapshotInput): Promise<Phase5SnapshotRecord> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("phase5_snapshots")
    .upsert({
      report_id: input.reportId,
      focal_post_id: input.focalPostId,
      cache_key: input.cacheKey,
      source_provider: input.sourceProvider ?? "scrapebadger",
      evidence_depth: input.evidenceDepth ?? "cached",
      query_text: input.queryText ?? null,
      query_type: input.queryType ?? null,
      trend_scope: input.trendScope ?? null,
      trend_woeid: input.trendWoeid ?? null,
      source_cache_keys: input.sourceCacheKeys ?? [],
      endpoint_coverage: input.endpointCoverage ?? {},
      normalized_snapshot: input.normalizedSnapshot,
      request_audit_ids: input.requestAuditIds ?? [],
      credits_used: Math.max(0, input.creditsUsed ?? 0),
      captured_at: input.capturedAt,
      expires_at: input.expiresAt,
    }, { onConflict: "cache_key" })
    .select("*")
    .single();
  if (error || !data) throw new Error("phase5_snapshot_write_failed");
  return mapRow(data as Record<string, unknown>);
}

export async function listPhase5Snapshots(focalPostId: string, limit = 20): Promise<Phase5SnapshotRecord[]> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("phase5_snapshots")
    .select("*")
    .eq("focal_post_id", focalPostId)
    .order("captured_at", { ascending: false })
    .limit(Math.max(1, Math.min(limit, 100)));
  if (error) throw new Error("phase5_snapshot_list_failed");
  return (data ?? []).map((row) => mapRow(row as Record<string, unknown>));
}
