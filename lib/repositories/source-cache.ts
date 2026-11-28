import "server-only";

import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import { normalizeDatabaseTimestamp } from "./timestamps.ts";
import {
  coverageSchema,
  sourceMetaSchema,
  normalizedPostResultSchema,
  normalizedProfileResultSchema,
  type Coverage,
  type SourceMeta,
  type NormalizedPostResult,
  type NormalizedProfileResult,
} from "../contracts/source.ts";

export type SourceCacheInputType = "post" | "profile" | "account" | "search";

export type CachedSource = {
  cacheKey: string;
  sourceProvider: string;
  contractVersion: 1;
  inputType: SourceCacheInputType;
  canonicalRequest: string;
  normalizedResult: NormalizedPostResult | NormalizedProfileResult;
  sourceMeta: SourceMeta;
  coverage: Coverage;
  limitations: string[];
  creditsUsed: number;
  fetchedAt: string;
  expiresAt: string;
  lastUsedAt: string;
};

export type SourceCacheInput = Omit<CachedSource, "lastUsedAt"> & {
  expiresAt: string;
};

function parseCachedResult(
  inputType: SourceCacheInputType,
  value: unknown,
): NormalizedPostResult | NormalizedProfileResult {
  if (inputType === "profile") return normalizedProfileResultSchema.parse(value);
  return normalizedPostResultSchema.parse(value);
}

function mapRow(row: Record<string, unknown>): CachedSource {
  const inputType = row.input_type as SourceCacheInputType;
  if (!["post", "profile", "account", "search"].includes(inputType)) {
    throw new Error("source_cache_invalid_input_type");
  }
  const normalizedResult = parseCachedResult(inputType, row.normalized_result);
  const sourceMeta = sourceMetaSchema.parse(row.source_meta);
  const coverage = coverageSchema.parse(row.coverage);
  return {
    cacheKey: String(row.cache_key),
    sourceProvider: String(row.source_provider),
    contractVersion: 1,
    inputType,
    canonicalRequest: String(row.canonical_request),
    normalizedResult,
    sourceMeta,
    coverage,
    limitations: Array.isArray(row.limitations) ? row.limitations.map(String) : [],
    creditsUsed: Number(row.credits_used ?? 0),
    fetchedAt: normalizeDatabaseTimestamp(row.fetched_at),
    expiresAt: normalizeDatabaseTimestamp(row.expires_at),
    lastUsedAt: normalizeDatabaseTimestamp(row.last_used_at),
  };
}

export async function getFreshSourceCache(
  cacheKey: string,
): Promise<CachedSource | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("source_cache")
    .select("*")
    .eq("cache_key", cacheKey)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) throw new Error("source_cache_read_failed");
  if (!data) return null;
  try {
    const parsed = mapRow(data as Record<string, unknown>);
    await touchSourceCache(cacheKey);
    return parsed;
  } catch {
    return null;
  }
}

export async function putSourceCache(input: SourceCacheInput): Promise<void> {
  const db = getSupabaseAdmin();
  const parsedMeta = sourceMetaSchema.parse(input.sourceMeta);
  const parsedCoverage = coverageSchema.parse(input.coverage);
  const parsedResult = parseCachedResult(input.inputType, input.normalizedResult);
  const { error } = await db.from("source_cache").upsert({
    cache_key: input.cacheKey,
    source_provider: input.sourceProvider,
    contract_version: 1,
    input_type: input.inputType,
    canonical_request: input.canonicalRequest,
    normalized_result: parsedResult,
    source_meta: parsedMeta,
    coverage: parsedCoverage,
    limitations: input.limitations,
    credits_used: input.creditsUsed,
    fetched_at: input.fetchedAt,
    expires_at: input.expiresAt,
    last_used_at: new Date().toISOString(),
  }, { onConflict: "cache_key" });
  if (error) throw new Error("source_cache_write_failed");
}

export async function touchSourceCache(cacheKey: string): Promise<void> {
  const db = getSupabaseAdmin();
  const { error } = await db
    .from("source_cache")
    .update({ last_used_at: new Date().toISOString() })
    .eq("cache_key", cacheKey);
  if (error) throw new Error("source_cache_touch_failed");
}

export async function deleteExpiredSourceCache(limit = 100): Promise<number> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("source_cache")
    .select("id")
    .lt("expires_at", new Date().toISOString())
    .limit(limit);
  if (error) throw new Error("source_cache_expired_scan_failed");
  const ids = (data ?? []).map((row: { id: string }) => row.id);
  if (!ids.length) return 0;
  const { error: deleteError } = await db.from("source_cache").delete().in("id", ids);
  if (deleteError) throw new Error("source_cache_expired_delete_failed");
  return ids.length;
}

export function sourceCacheKey(parts: {
  provider?: string;
  operation: string;
  identifier: string;
  params?: Record<string, string | number | boolean | null | undefined>;
}): string {
  const provider = parts.provider ?? "scrapebadger";
  const params = Object.entries(parts.params ?? {})
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + "=" + String(value))
    .join("&");
  return [
    provider,
    "v1",
    parts.operation,
    parts.identifier,
    params,
  ].filter(Boolean).join(":");
}
