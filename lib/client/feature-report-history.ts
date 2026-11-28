import type { ActiveReport } from "./active-report.ts";
import { sameReportUrl } from "./active-report.ts";

export type FeatureReportHistoryEntry = ActiveReport & { lastUsedAt: string };

const KEY_PREFIX = "x-integrity.feature-report-history.v1.";
const MAX_ENTRIES = 8;

function storageKey(featureSlug: string): string {
  return `${KEY_PREFIX}${encodeURIComponent(featureSlug)}`;
}

function isHistoryEntry(value: unknown): value is FeatureReportHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<FeatureReportHistoryEntry>;
  return typeof item.reportId === "string" && item.reportId.length > 0
    && typeof item.url === "string" && item.url.length > 0
    && (item.inputType === "post" || item.inputType === "profile")
    && typeof item.lastUsedAt === "string" && !Number.isNaN(Date.parse(item.lastUsedAt));
}

export function readFeatureReportHistory(featureSlug: string): FeatureReportHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(storageKey(featureSlug));
    if (!raw) return [];
    const entries: unknown = JSON.parse(raw);
    return Array.isArray(entries)
      ? entries.filter(isHistoryEntry).sort((left, right) => Date.parse(right.lastUsedAt) - Date.parse(left.lastUsedAt)).slice(0, MAX_ENTRIES)
      : [];
  } catch {
    return [];
  }
}

export function recordFeatureReportUse(
  featureSlug: string,
  report: ActiveReport,
  lastUsedAt = new Date().toISOString(),
): FeatureReportHistoryEntry[] {
  if (typeof window === "undefined" || !report.reportId || !report.url) return [];
  const entry: FeatureReportHistoryEntry = { ...report, lastUsedAt };
  const entries = [entry, ...readFeatureReportHistory(featureSlug).filter((saved) =>
    saved.reportId !== report.reportId && !sameReportUrl(saved.url, report.url),
  )].slice(0, MAX_ENTRIES);
  try {
    window.sessionStorage.setItem(storageKey(featureSlug), JSON.stringify(entries));
  } catch {
    return readFeatureReportHistory(featureSlug);
  }
  return entries;
}
