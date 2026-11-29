import "server-only";

import type { FeatureName } from "../contracts/analysis.ts";
import { getSupabaseAdmin } from "../server/supabase-admin.ts";

export type SharedAnalysisResultSummary = {
  id: string;
  reportId: string;
  featureName: FeatureName;
  inputUrl: string;
  status: string;
  savedAt: string;
};

export type SharedAnalysisResult = SharedAnalysisResultSummary & {
  result: unknown;
  partnerResults: unknown[];
};

type RawRecord = Record<string, unknown>;

function record(value: unknown): RawRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RawRecord : {};
}

function reportFromRow(row: RawRecord): RawRecord {
  const value = row.analysis_reports;
  return Array.isArray(value) ? record(value[0]) : record(value);
}

function summaryFromRow(row: RawRecord): SharedAnalysisResultSummary | null {
  const report = reportFromRow(row);
  const featureName = row.feature_name;
  if (typeof row.id !== "string" || typeof row.report_id !== "string"
    || typeof featureName !== "string" || typeof report.canonical_url !== "string"
    || report.input_type !== "post") return null;
  return {
    id: row.id,
    reportId: row.report_id,
    featureName: featureName as FeatureName,
    inputUrl: report.canonical_url,
    status: String(row.status ?? "unavailable"),
    savedAt: typeof row.completed_at === "string" ? row.completed_at : String(row.created_at ?? report.created_at ?? new Date(0).toISOString()),
  };
}

function safeResult(row: RawRecord): unknown {
  const payload = record(row.visual_payload ?? row.visualPayload);
  const feature = String(row.feature_name ?? row.featureName);
  if (feature === "coordination" || feature === "post_boost") return payload.sharedResult ?? payload;
  if (feature === "deepfake" || feature === "image_reuse") return payload.sharedRun ?? payload;
  return row.visual_payload ?? row.visualPayload ?? null;
}

export async function listSharedAnalysisResults(featureName: FeatureName, limit = 20): Promise<SharedAnalysisResultSummary[]> {
  const db = getSupabaseAdmin();
  const bounded = Math.max(1, Math.min(Number.isFinite(limit) ? Math.trunc(limit) : 20, 50));
  const { data, error } = await db
    .from("analysis_results")
    .select("id,report_id,feature_name,status,completed_at,created_at,analysis_reports!inner(input_url,canonical_url,input_type,status,created_at)")
    .eq("feature_name", featureName)
    .eq("analysis_reports.input_type", "post")
    .in("status", ["completed", "unavailable"])
    .order("completed_at", { ascending: false })
    .limit(Math.min(250, bounded * 5));
  if (error) throw new Error("shared_result_list_failed");

  const seen = new Set<string>();
  const summaries: SharedAnalysisResultSummary[] = [];
  for (const item of data ?? []) {
    const summary = summaryFromRow(item as RawRecord);
    if (!summary || seen.has(summary.inputUrl)) continue;
    seen.add(summary.inputUrl);
    summaries.push(summary);
    if (summaries.length >= bounded) break;
  }
  return summaries;
}

export async function getSharedAnalysisResult(featureName: FeatureName, id: string): Promise<SharedAnalysisResult | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("analysis_results")
    .select("id,report_id,feature_name,status,visual_payload,completed_at,created_at,analysis_reports!inner(input_url,canonical_url,input_type,status,created_at)")
    .eq("id", id)
    .eq("feature_name", featureName)
    .eq("analysis_reports.input_type", "post")
    .in("status", ["completed", "unavailable"])
    .maybeSingle();
  if (error) throw new Error("shared_result_read_failed");
  if (!data) return null;

  const row = data as RawRecord;
  const summary = summaryFromRow(row);
  if (!summary) return null;
  const partnerResults: unknown[] = [];
  if (featureName === "coordination" || featureName === "post_boost" || featureName === "deepfake" || featureName === "image_reuse") {
    const partnerName = featureName === "coordination" ? "post_boost"
      : featureName === "post_boost" ? "coordination"
      : featureName === "deepfake" ? "image_reuse" : "deepfake";
    const { data: partnerRows, error: partnerError } = await db
      .from("analysis_results")
      .select("id,report_id,feature_name,status,visual_payload,completed_at,created_at")
      .eq("report_id", summary.reportId)
      .eq("feature_name", partnerName)
      .in("status", ["completed", "unavailable"])
      .limit(1);
    if (partnerError) throw new Error("shared_result_read_failed");
    partnerResults.push(...(partnerRows ?? []));
  }

  return { ...summary, result: safeResult(row), partnerResults };
}

export async function getSharedPostContext(reportId: string): Promise<{ canonicalUrl: string; inputUrl: string; createdAt: string; sourceCacheKey: string | null } | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("analysis_reports")
    .select("canonical_url,input_url,input_type,created_at,status,source_meta")
    .eq("id", reportId)
    .eq("input_type", "post")
    .in("status", ["completed", "partial"])
    .maybeSingle();
  if (error) throw new Error("shared_report_read_failed");
  if (!data || typeof data.canonical_url !== "string" || typeof data.input_url !== "string") return null;
  const sourceMeta = record(data.source_meta);
  return {
    canonicalUrl: data.canonical_url,
    inputUrl: data.input_url,
    createdAt: String(data.created_at ?? new Date(0).toISOString()),
    sourceCacheKey: typeof sourceMeta.cacheKey === "string" ? sourceMeta.cacheKey : null,
  };
}
