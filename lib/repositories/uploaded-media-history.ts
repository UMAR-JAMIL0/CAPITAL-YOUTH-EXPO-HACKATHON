import "server-only";

import {
  uploadedMediaAssessmentRunSchema,
  type UploadedMediaAssessmentRun,
  type UploadedMediaHistorySummary,
} from "../contracts/media-assessment.ts";
import { getSupabaseAdmin } from "../server/supabase-admin.ts";
import { normalizeDatabaseTimestamp } from "./timestamps.ts";

export type UploadedMediaHistoryRecord = {
  id: string;
  sha256: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  byteLength: number;
  width: number;
  height: number;
  result: UploadedMediaAssessmentRun;
  savedAt: string;
};

function mapRow(row: Record<string, unknown>): UploadedMediaHistoryRecord {
  const result = uploadedMediaAssessmentRunSchema.parse(row.result);
  const mimeType = row.mime_type;
  if (mimeType !== "image/jpeg" && mimeType !== "image/png" && mimeType !== "image/webp") {
    throw new Error("uploaded_media_history_mime_invalid");
  }
  return {
    id: String(row.id),
    sha256: String(row.content_hash),
    mimeType,
    byteLength: Number(row.byte_length),
    width: Number(row.width),
    height: Number(row.height),
    result,
    savedAt: normalizeDatabaseTimestamp(row.created_at),
  };
}

function summary(record: UploadedMediaHistoryRecord): UploadedMediaHistorySummary {
  return {
    id: record.id,
    sha256: record.sha256,
    mimeType: record.mimeType,
    byteLength: record.byteLength,
    width: record.width,
    height: record.height,
    deepfakeStatus: record.result.deepfake.status,
    imageReuseStatus: record.result.imageReuse.status,
    matchCount: record.result.imageReuse.matches.length,
    savedAt: record.savedAt,
  };
}

export async function getUploadedMediaHistoryByHash(sha256: string): Promise<UploadedMediaHistoryRecord | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("uploaded_media_analysis_results")
    .select("*")
    .eq("content_hash", sha256)
    .maybeSingle();
  if (error) throw new Error("uploaded_media_history_read_failed", { cause: error });
  return data ? mapRow(data as Record<string, unknown>) : null;
}

export async function getUploadedMediaHistoryById(id: string): Promise<UploadedMediaHistoryRecord | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("uploaded_media_analysis_results")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("uploaded_media_history_read_failed", { cause: error });
  return data ? mapRow(data as Record<string, unknown>) : null;
}

export async function listUploadedMediaHistory(limit = 12): Promise<UploadedMediaHistorySummary[]> {
  const db = getSupabaseAdmin();
  const boundedLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.trunc(limit) : 12, 50));
  const { data, error } = await db
    .from("uploaded_media_analysis_results")
    .select("id,content_hash,mime_type,byte_length,width,height,result,created_at")
    .order("created_at", { ascending: false })
    .limit(boundedLimit);
  if (error) throw new Error("uploaded_media_history_list_failed", { cause: error });
  return (data ?? []).map((row) => summary(mapRow(row as Record<string, unknown>)));
}

export async function saveUploadedMediaHistory(
  result: UploadedMediaAssessmentRun,
): Promise<UploadedMediaHistoryRecord> {
  const contentHash = result.processing.sha256;
  if (!contentHash || !/^[a-f0-9]{64}$/.test(contentHash)) throw new Error("uploaded_media_history_hash_invalid");
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("uploaded_media_analysis_results")
    .upsert({
      content_hash: contentHash,
      mime_type: result.processing.mimeType,
      byte_length: result.processing.byteLength,
      width: result.processing.width,
      height: result.processing.height,
      result,
    }, { onConflict: "content_hash" })
    .select("*")
    .single();
  if (error || !data) throw new Error("uploaded_media_history_write_failed", { cause: error });
  return mapRow(data as Record<string, unknown>);
}
