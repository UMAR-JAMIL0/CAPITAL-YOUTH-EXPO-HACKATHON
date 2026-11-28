import "server-only";

import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import type {
  ReportCreateInput,
  ReportEvent,
  ReportRecord,
  ReportHistorySummary,
} from "../contracts/reports.ts";
import type { AnalysisResult } from "../contracts/analysis.ts";

import { reportRecordSchema, reportHistorySummarySchema } from "../contracts/reports.ts";
import { normalizeDatabaseTimestamp, normalizeNullableDatabaseTimestamp } from "./timestamps.ts";

type UUID = string;

export type AnalysisResultUpdate = {
  status: "pending" | "running" | "completed" | "unavailable" | "failed";
  score?: number | null;
  confidence?: number | null;
  label?: string | null;
  summary?: string | null;
  signals?: unknown[];
  evidence?: unknown[];
  visualPayload?: unknown;
  limitations?: string[];
  errorCode?: string | null;
};

export type ReportDetails = ReportRecord & {
  analysisResults: unknown[];
  accounts: unknown[];
  evidenceItems: unknown[];
  events: unknown[];
};

export const FEATURE_NAMES = [
  "claim_verification",
  "narrative_evolution",
  "account_behavior",
  "coordination",
  "post_boost",
  "deepfake",
  "image_reuse",
] as const;

function repositoryError(code: string, cause?: unknown): Error {
  const error = new Error(code);
  error.name = "ReportRepositoryError";
  if (cause) (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

function mapReportRow(row: Record<string, unknown>): ReportRecord {
  const mapped = {
    id: row.id,
    sessionId: row.session_id,
    inputUrl: row.input_url,
    canonicalUrl: row.canonical_url,
    inputType: row.input_type,
    configSnapshot: row.config_snapshot ?? {},
    status: row.status,
    overallStatus: row.overall_status ?? null,
    sourceProvider: row.source_provider ?? "scrapebadger",
    contractVersion: row.contract_version ?? 1,
    sourceMeta: row.source_meta ?? {},
    coverage: row.coverage ?? {},
    creditsUsed: row.credits_used ?? 0,
    rateLimit: row.rate_limit ?? {},
    createdAt: normalizeDatabaseTimestamp(row.created_at),
    completedAt: normalizeNullableDatabaseTimestamp(row.completed_at),
  };
  return reportRecordSchema.parse(mapped);
}

export async function createReportShell(
  input: ReportCreateInput,
): Promise<ReportRecord> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("analysis_reports")
    .insert({
      session_id: input.sessionId,
      input_url: input.inputUrl,
      canonical_url: input.canonicalUrl,
      input_type: input.inputType,
      status: "pending",
      config_snapshot: input.configSnapshot,
    })
    .select("*")
    .single();

  if (error || !data) throw repositoryError("report_create_failed", error);
  return mapReportRow(data as Record<string, unknown>);
}

export async function createFeaturePlaceholders(
  reportId: UUID,
): Promise<AnalysisResult[]> {
  const db = getSupabaseAdmin();
  const rows = FEATURE_NAMES.map((featureName) => ({
    report_id: reportId,
    feature_name: featureName,
    status: "pending",
    score: null,
    confidence: null,
    signals: [],
    evidence: [],
    visual_payload: {},
    limitations: [],
    error_code: null,
  }));

  const { data, error } = await db
    .from("analysis_results")
    .upsert(rows, { onConflict: "report_id,feature_name", ignoreDuplicates: false })
    .select("*");

  if (error || !data) throw repositoryError("feature_placeholders_failed", error);
  return data as AnalysisResult[];
}

export async function getReportForSession(
  reportId: UUID,
  sessionId: UUID,
): Promise<ReportRecord | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("analysis_reports")
    .select("*, analysis_results(*), accounts(*), evidence_items(*), report_events(*)")
    .eq("id", reportId)
    .eq("session_id", sessionId)
    .maybeSingle();

  if (error) throw repositoryError("report_read_failed", error);
  return data ? mapReportRow(data as Record<string, unknown>) : null;
}

export async function listReportsForSession(
  sessionId: UUID,
  limit = 20,
): Promise<ReportHistorySummary[]> {
  const db = getSupabaseAdmin();
  const boundedLimit = Number.isFinite(limit) ? Math.max(1, Math.min(50, Math.trunc(limit))) : 20;
  const { data, error } = await db
    .from("analysis_reports")
    .select("id,input_url,canonical_url,input_type,status,overall_status,credits_used,created_at,completed_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(boundedLimit);
  if (error) throw repositoryError("report_history_read_failed", error);
  return (data ?? []).map((row) => reportHistorySummarySchema.parse({
    id: row.id,
    inputUrl: row.input_url,
    canonicalUrl: row.canonical_url,
    inputType: row.input_type,
    status: row.status,
    overallStatus: row.overall_status ?? null,
    creditsUsed: row.credits_used ?? 0,
    createdAt: normalizeDatabaseTimestamp(row.created_at),
    completedAt: normalizeNullableDatabaseTimestamp(row.completed_at),
  }));
}

export async function getReportDetailsForSession(
  reportId: UUID,
  sessionId: UUID,
): Promise<ReportDetails | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("analysis_reports")
    .select("*, analysis_results(*), accounts(*), evidence_items(*), report_events(*)")
    .eq("id", reportId)
    .eq("session_id", sessionId)
    .maybeSingle();
  if (error) throw repositoryError("report_read_failed", error);
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const report = mapReportRow(row);
  return {
    ...report,
    analysisResults: Array.isArray(row.analysis_results) ? row.analysis_results : [],
    accounts: Array.isArray(row.accounts) ? row.accounts : [],
    evidenceItems: Array.isArray(row.evidence_items) ? row.evidence_items : [],
    events: Array.isArray(row.report_events) ? row.report_events : [],
  };
}

export async function updateAnalysisResult(
  reportId: UUID,
  featureName: AnalysisResult["featureName"],
  input: AnalysisResultUpdate,
): Promise<void> {
  const db = getSupabaseAdmin();
  const values: Record<string, unknown> = {
    status: input.status,
    score: input.score ?? null,
    confidence: input.confidence ?? null,
    label: input.label ?? null,
    summary: input.summary ?? null,
    signals: input.signals ?? [],
    evidence: input.evidence ?? [],
    visual_payload: input.visualPayload ?? {},
    limitations: input.limitations ?? [],
    error_code: input.errorCode ?? null,
    completed_at: new Date().toISOString(),
  };
  const { error } = await db
    .from("analysis_results")
    .update(values)
    .eq("report_id", reportId)
    .eq("feature_name", featureName);
  if (error) throw repositoryError("analysis_result_update_failed", error);
}

export async function recordClaimVerificationRun(input: {
  reportId: UUID;
  extractionVersion: string;
  provider: string;
  requestCount: number;
  creditsUsed: number | null;
  maxCreditsPerRequest: number;
  requestsOverLimit: number;
  limitations: string[];
  result: unknown;
}): Promise<void> {
  const db = getSupabaseAdmin();
  const { error } = await db.from("claim_verification_runs").insert({
    report_id: input.reportId,
    extraction_version: input.extractionVersion,
    provider: input.provider,
    request_count: Math.max(0, input.requestCount),
    credits_used: input.creditsUsed === null ? null : Math.max(0, input.creditsUsed),
    max_credits_per_request: Math.min(100, Math.max(1, input.maxCreditsPerRequest)),
    requests_over_limit: Math.max(0, input.requestsOverLimit),
    limitations: input.limitations,
    result: input.result,
  });
  if (error) throw repositoryError("claim_verification_run_write_failed", error);
}

export async function appendReportEvent(
  reportId: UUID,
  sessionId: UUID,
  event: ReportEvent,
): Promise<void> {
  const db = getSupabaseAdmin();
  const { data: report, error: reportError } = await db
    .from("analysis_reports")
    .select("id")
    .eq("id", reportId)
    .eq("session_id", sessionId)
    .maybeSingle();

  if (reportError) throw repositoryError("report_event_scope_failed", reportError);
  if (!report) throw repositoryError("report_not_found");

  const { error } = await db.from("report_events").insert({
    report_id: reportId,
    event_type: event.eventType,
    payload: event.payload,
  });

  if (error) throw repositoryError("report_event_append_failed", error);
}

export async function updateReportIngestion(
  reportId: UUID,
  sessionId: UUID,
  input: {
    status: "completed" | "partial" | "failed";
    sourceMeta: Record<string, unknown>;
    coverage: Record<string, unknown>;
    limitations: string[];
    creditsUsed: number;
    rateLimit: Record<string, unknown>;
  },
): Promise<void> {
  const db = getSupabaseAdmin();
  const { error } = await db
    .from("analysis_reports")
    .update({
      status: input.status,
      source_meta: input.sourceMeta,
      coverage: input.coverage,
      credits_used: input.creditsUsed,
      rate_limit: input.rateLimit,
      config_snapshot: { limitations: input.limitations },
      completed_at: new Date().toISOString(),
    })
    .eq("id", reportId)
    .eq("session_id", sessionId);
  if (error) throw repositoryError("report_ingestion_update_failed", error);
}

