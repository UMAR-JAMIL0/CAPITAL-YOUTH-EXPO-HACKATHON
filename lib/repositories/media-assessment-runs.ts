import "server-only";

import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import { normalizeDatabaseTimestamp } from "./timestamps.ts";

export type MediaAssessmentRunRecord = {
  id: string;
  reportId: string;
  mediaIndex: number;
  mediaKey: string | null;
  contentHash: string | null;
  provider: "sightengine" | "serpapi";
  operation: "deepfake_assessment" | "image_reuse_search";
  cacheKey: string;
  result: unknown;
  requestId: string | null;
  usageUnits: number | null;
  usageUnit: "operations" | "searches";
  httpStatus: number | null;
  errorCode: string | null;
  fetchedAt: string;
  expiresAt: string;
};

export type MediaAssessmentRunInput = Omit<MediaAssessmentRunRecord, "id">;

function mapRow(row: Record<string, unknown>): MediaAssessmentRunRecord {
  return {
    id: String(row.id),
    reportId: String(row.report_id),
    mediaIndex: Number(row.media_index),
    mediaKey: typeof row.media_key === "string" ? row.media_key : null,
    contentHash: typeof row.content_hash === "string" ? row.content_hash : null,
    provider: row.provider === "sightengine" ? "sightengine" : "serpapi",
    operation: row.operation === "deepfake_assessment" ? "deepfake_assessment" : "image_reuse_search",
    cacheKey: String(row.cache_key),
    result: row.result,
    requestId: typeof row.request_id === "string" ? row.request_id : null,
    usageUnits: typeof row.usage_units === "number" ? row.usage_units : null,
    usageUnit: row.usage_unit === "operations" ? "operations" : "searches",
    httpStatus: typeof row.http_status === "number" ? row.http_status : null,
    errorCode: typeof row.error_code === "string" ? row.error_code : null,
    fetchedAt: normalizeDatabaseTimestamp(row.fetched_at),
    expiresAt: normalizeDatabaseTimestamp(row.expires_at),
  };
}

function repositoryError(code: string, cause?: unknown): Error {
  const error = new Error(code);
  error.name = "MediaAssessmentRepositoryError";
  if (cause) (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

export async function getFreshMediaAssessmentRun(cacheKey: string): Promise<MediaAssessmentRunRecord | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("media_assessment_runs")
    .select("*")
    .eq("cache_key", cacheKey)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw repositoryError("media_assessment_cache_read_failed", error);
  return data ? mapRow(data as Record<string, unknown>) : null;
}

export async function getSavedMediaAssessmentRun(cacheKey: string): Promise<MediaAssessmentRunRecord | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("media_assessment_runs")
    .select("*")
    .eq("cache_key", cacheKey)
    .maybeSingle();
  if (error) throw repositoryError("media_assessment_cache_read_failed", error);
  return data ? mapRow(data as Record<string, unknown>) : null;
}

export async function putMediaAssessmentRun(input: MediaAssessmentRunInput): Promise<MediaAssessmentRunRecord> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("media_assessment_runs")
    .upsert({
      report_id: input.reportId,
      media_index: input.mediaIndex,
      media_key: input.mediaKey,
      content_hash: input.contentHash,
      provider: input.provider,
      operation: input.operation,
      cache_key: input.cacheKey,
      result: input.result,
      request_id: input.requestId,
      usage_units: input.usageUnits,
      usage_unit: input.usageUnit,
      http_status: input.httpStatus,
      error_code: input.errorCode,
      fetched_at: input.fetchedAt,
      expires_at: input.expiresAt,
    }, { onConflict: "cache_key" })
    .select("*")
    .single();
  if (error || !data) throw repositoryError("media_assessment_cache_write_failed", error);
  return mapRow(data as Record<string, unknown>);
}

export async function listExactImageReuseRuns(reportId: string, contentHash: string, excludedMediaIndex: number): Promise<MediaAssessmentRunRecord[]> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("media_assessment_runs")
    .select("*")
    .eq("report_id", reportId)
    .eq("content_hash", contentHash)
    .neq("media_index", excludedMediaIndex)
    .eq("provider", "sightengine")
    .eq("operation", "deepfake_assessment")
    .order("fetched_at", { ascending: false })
    .limit(20);
  if (error) throw repositoryError("media_assessment_hash_lookup_failed", error);
  return (data ?? []).map((row) => mapRow(row as Record<string, unknown>));
}
