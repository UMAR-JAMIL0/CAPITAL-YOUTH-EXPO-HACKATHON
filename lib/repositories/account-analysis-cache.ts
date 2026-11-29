import "server-only";

import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import { normalizeDatabaseTimestamp } from "./timestamps.ts";

export type ProviderRequestAuditInput = {
  accountCacheKey?: string | null;
  reportId?: string | null;
  sourceProvider?: string;
  operation: string;
  endpoint: string;
  requestParams?: Record<string, unknown>;
  cacheKey?: string | null;
  cacheHit?: boolean;
  httpStatus?: number | null;
  creditsUsed?: number | null;
  itemCount?: number | null;
  responseBytes?: number | null;
  fetchedAt?: string;
  errorCode?: string | null;
};

export type ProviderRequestAuditRecord = ProviderRequestAuditInput & {
  id: string;
  createdAt: string;
};

export type AccountAnalysisCacheInput = {
  cacheKey: string;
  providerAccountId?: string | null;
  username: string;
  sourceProvider?: string;
  normalizedProfile: unknown;
  normalizedTweets: unknown[];
  assessmentResult: unknown;
  sourceMeta: Record<string, unknown>;
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  expiresAt: string;
};

export type AccountAnalysisCacheRecord = AccountAnalysisCacheInput & {
  id: string;
  lastUsedAt: string;
  createdAt: string;
};

function repositoryError(code: string, cause?: unknown): Error {
  const error = new Error(code);
  error.name = "AccountCacheRepositoryError";
  if (cause) (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

export function countReturnedItems(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  for (const key of ["data", "tweets", "users", "results", "items"]) {
    const value = record[key];
    if (Array.isArray(value)) return value.length;
  }
  return record.id || record.username ? 1 : null;
}

export function summarizeCredits(
  audits: Array<{ creditsUsed?: number | null; cacheHit?: boolean }>,
): { totalCreditsUsed: number; providerCalls: number; cacheHits: number } {
  return audits.reduce(
    (summary, item) => {
      if (item.cacheHit) summary.cacheHits += 1;
      else summary.providerCalls += 1;
      summary.totalCreditsUsed += Math.max(0, item.creditsUsed ?? 0);
      return summary;
    },
    { totalCreditsUsed: 0, providerCalls: 0, cacheHits: 0 },
  );
}

function mapAuditRow(row: Record<string, unknown>): ProviderRequestAuditRecord {
  return {
    id: String(row.id),
    accountCacheKey: row.account_cache_key ? String(row.account_cache_key) : null,
    reportId: row.report_id ? String(row.report_id) : null,
    sourceProvider: String(row.source_provider ?? "scrapebadger"),
    operation: String(row.operation),
    endpoint: String(row.endpoint),
    requestParams:
      row.request_params && typeof row.request_params === "object"
        ? (row.request_params as Record<string, unknown>)
        : {},
    cacheKey: row.cache_key ? String(row.cache_key) : null,
    cacheHit: Boolean(row.cache_hit),
    httpStatus: typeof row.http_status === "number" ? row.http_status : null,
    creditsUsed: typeof row.credits_used === "number" ? row.credits_used : 0,
    itemCount: typeof row.item_count === "number" ? row.item_count : null,
    responseBytes: typeof row.response_bytes === "number" ? row.response_bytes : null,
    fetchedAt: normalizeDatabaseTimestamp(row.fetched_at),
    errorCode: row.error_code ? String(row.error_code) : null,
    createdAt: normalizeDatabaseTimestamp(row.created_at),
  };
}

function mapAccountCacheRow(row: Record<string, unknown>): AccountAnalysisCacheRecord {
  return {
    id: String(row.id),
    cacheKey: String(row.cache_key),
    providerAccountId: row.provider_account_id ? String(row.provider_account_id) : null,
    username: String(row.username),
    sourceProvider: String(row.source_provider ?? "scrapebadger"),
    normalizedProfile: row.normalized_profile ?? {},
    normalizedTweets: Array.isArray(row.normalized_tweets) ? row.normalized_tweets : [],
    assessmentResult: row.assessment_result ?? {},
    sourceMeta:
      row.source_meta && typeof row.source_meta === "object"
        ? (row.source_meta as Record<string, unknown>)
        : {},
    totalCreditsUsed: Number(row.total_credits_used ?? 0),
    requestCount: Number(row.request_count ?? 0),
    fetchedAt: normalizeDatabaseTimestamp(row.fetched_at),
    expiresAt: normalizeDatabaseTimestamp(row.expires_at),
    lastUsedAt: normalizeDatabaseTimestamp(row.last_used_at),
    createdAt: normalizeDatabaseTimestamp(row.created_at),
  };
}

export async function recordProviderRequestAudit(
  input: ProviderRequestAuditInput,
): Promise<ProviderRequestAuditRecord> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("provider_request_audit")
    .insert({
      account_cache_key: input.accountCacheKey ?? null,
      report_id: input.reportId ?? null,
      source_provider: input.sourceProvider ?? "scrapebadger",
      operation: input.operation,
      endpoint: input.endpoint,
      request_params: input.requestParams ?? {},
      cache_key: input.cacheKey ?? null,
      cache_hit: input.cacheHit ?? false,
      http_status: input.httpStatus ?? null,
      credits_used: Math.max(0, input.creditsUsed ?? 0),
      item_count: input.itemCount ?? null,
      response_bytes: input.responseBytes ?? null,
      fetched_at: input.fetchedAt ?? new Date().toISOString(),
      error_code: input.errorCode ?? null,
    })
    .select("*")
    .single();

  if (error || !data) throw repositoryError("provider_audit_write_failed", error);
  return mapAuditRow(data as Record<string, unknown>);
}

export async function listProviderRequestAudit(
  accountCacheKey: string,
  limit = 100,
): Promise<ProviderRequestAuditRecord[]> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("provider_request_audit")
    .select("*")
    .eq("account_cache_key", accountCacheKey)
    .order("fetched_at", { ascending: false })
    .limit(Math.max(1, Math.min(limit, 1000)));

  if (error) throw repositoryError("provider_audit_read_failed", error);
  return (data ?? []).map((row) => mapAuditRow(row as Record<string, unknown>));
}

export async function putAccountAnalysisCache(
  input: AccountAnalysisCacheInput,
): Promise<AccountAnalysisCacheRecord> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("account_analysis_cache")
    .upsert({
      cache_key: input.cacheKey,
      provider_account_id: input.providerAccountId ?? null,
      username: input.username,
      source_provider: input.sourceProvider ?? "scrapebadger",
      normalized_profile: input.normalizedProfile,
      normalized_tweets: input.normalizedTweets,
      assessment_result: input.assessmentResult,
      source_meta: input.sourceMeta,
      total_credits_used: Math.max(0, input.totalCreditsUsed),
      request_count: Math.max(0, input.requestCount),
      fetched_at: input.fetchedAt,
      expires_at: input.expiresAt,
      last_used_at: new Date().toISOString(),
    }, { onConflict: "cache_key" })
    .select("*")
    .single();

  if (error || !data) throw repositoryError("account_cache_write_failed", error);
  return mapAccountCacheRow(data as Record<string, unknown>);
}

export async function getAccountAnalysisCache(
  cacheKey: string,
): Promise<AccountAnalysisCacheRecord | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("account_analysis_cache")
    .select("*")
    .eq("cache_key", cacheKey)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) throw repositoryError("account_cache_read_failed", error);
  if (!data) return null;
  const result = mapAccountCacheRow(data as Record<string, unknown>);
  await db
    .from("account_analysis_cache")
    .update({ last_used_at: new Date().toISOString() })
    .eq("cache_key", cacheKey);
  return result;
}

/** Public X account assessments can be reused across visitors without another provider call. */
export async function listRecentAccountAnalysisCache(limit = 20): Promise<AccountAnalysisCacheRecord[]> {
  const db = getSupabaseAdmin();
  const boundedLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.trunc(limit) : 20, 50));
  const { data, error } = await db
    .from("account_analysis_cache")
    .select("*")
    .order("last_used_at", { ascending: false })
    .limit(boundedLimit);
  if (error) throw repositoryError("account_cache_history_read_failed", error);
  return (data ?? []).map((row) => mapAccountCacheRow(row as Record<string, unknown>));
}

export async function getAccountAnalysisCacheById(id: string): Promise<AccountAnalysisCacheRecord | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("account_analysis_cache")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw repositoryError("account_cache_read_failed", error);
  return data ? mapAccountCacheRow(data as Record<string, unknown>) : null;
}

export async function listAccountAnalysisHistory(
  sessionId: string,
  username?: string,
  limit = 20,
): Promise<AccountAnalysisCacheRecord[]> {
  const db = getSupabaseAdmin();
  const boundedLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.trunc(limit) : 20, 100));
  const { data: historyRows, error: historyError } = await db
    .from("account_analysis_session_history")
    .select("cache_key,checked_at")
    .eq("session_id", sessionId)
    .order("checked_at", { ascending: false })
    .limit(boundedLimit);
  if (historyError) throw repositoryError("account_history_read_failed", historyError);
  const links = (historyRows ?? []) as Array<{ cache_key: string; checked_at: string }>;
  if (!links.length) return [];

  const keys = links.map((link) => link.cache_key);
  const { data: cacheRows, error: cacheError } = await db
    .from("account_analysis_cache")
    .select("*")
    .in("cache_key", keys)
    .order("fetched_at", { ascending: false })
    .limit(boundedLimit);
  if (cacheError) throw repositoryError("account_history_read_failed", cacheError);
  const byKey = new Map((cacheRows ?? []).map((row) => [String(row.cache_key), mapAccountCacheRow(row as Record<string, unknown>)]));
  const search = username?.trim().toLowerCase();
  return links.flatMap((link) => {
    const record = byKey.get(link.cache_key);
    if (!record || (search && !record.username.toLowerCase().includes(search))) return [];
    return [record];
  });
}

export async function recordAccountAnalysisHistory(
  sessionId: string,
  cacheKey: string,
  checkedAt = new Date().toISOString(),
): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("account_analysis_session_history")
    .upsert({ session_id: sessionId, cache_key: cacheKey, checked_at: checkedAt }, { onConflict: "session_id,cache_key" });
  if (error) throw repositoryError("account_history_write_failed", error);
}

