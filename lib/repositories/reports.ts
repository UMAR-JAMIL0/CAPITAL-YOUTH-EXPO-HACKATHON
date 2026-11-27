import "server-only";

import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import type {
  ReportCreateInput,
  ReportEvent,
  ReportRecord,
} from "../contracts/reports.ts";
import type { AnalysisResult } from "../contracts/analysis.ts";

import { reportRecordSchema } from "../contracts/reports.ts";

type UUID = string;

export const FEATURE_NAMES = [
  "claim_verification",
  "narrative_evolution",
  "account_behavior",
  "coordination",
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
    createdAt: row.created_at,
    completedAt: row.completed_at ?? null,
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

