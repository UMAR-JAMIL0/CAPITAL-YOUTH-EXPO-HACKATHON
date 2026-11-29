"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import type { ActiveReport } from "../../lib/client/active-report.ts";
import { forgetActiveReport, readActiveReport, rememberActiveReport, sameReportUrl } from "../../lib/client/active-report.ts";
import { readFeatureReportHistory, recordFeatureReportUse, type FeatureReportHistoryEntry } from "../../lib/client/feature-report-history.ts";
import { clearClaimVerificationSnapshot, readClaimVerificationSnapshot, saveClaimVerificationSnapshot, type ClaimVerificationSnapshot } from "../../lib/client/claim-verification-session.ts";
import { clearFeatureResultSnapshot, readFeatureResultSnapshot, saveFeatureResultSnapshot, validateFeatureResult, validateSharedFeatureResult } from "../../lib/client/feature-result-session.ts";
import type { FeatureDefinition } from "../../lib/features/catalog.ts";
import type { Claim, ClaimEvidence, ClaimVerificationResult } from "../../lib/contracts/claim-verification.ts";
import type { AccountBehaviorResult } from "../../lib/contracts/account-behavior.ts";
import type { DeepfakeAssessment, ImageReuseAssessment, MediaAssessmentRun, MediaDescriptor } from "../../lib/contracts/media-assessment.ts";
import type { NarrativeEvolutionResult } from "../../lib/contracts/narrative-evolution.ts";
import type { Phase5Result } from "../../lib/contracts/phase5-coordination.ts";
import CoordinationMap from "../investigation/CoordinationMap.tsx";
import ClaimEvidenceGraph from "../visualizations/ClaimEvidenceGraph.tsx";
import { EvidenceSourceFlow, EvidenceTimeline, SignalScoreVisualization, type EvidenceEvent, type EvidenceSignal, type EvidenceSource } from "../visualizations/AnimatedVisualization.tsx";
import styles from "./FeatureWorkspace.module.css";

type FeatureReport = {
  id: string;
  canonicalUrl: string;
  inputUrl: string;
  inputType: "post" | "profile";
  media: MediaDescriptor[];
  postText?: string | null;
};

type ClaimRun = ClaimVerificationResult;

type AccountResponse = {
  source: string;
  username: string;
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  result: AccountBehaviorResult;
};

type AccountHistoryItem = {
  cacheKey: string;
  username: string;
  sourceProvider: string;
  assessmentResult: AccountBehaviorResult;
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  expiresAt: string;
};

type NarrativeResponse = {
  source: "cache" | "refresh";
  result: NarrativeEvolutionResult;
  providerUsage: { requestCount: number; creditsUsed: number | null; cacheHits: number; requests: Array<{ query: string; cacheHit: boolean; creditsUsed: number | null }> };
};

type ApiError = { error?: string; message?: string };
type JsonRecord = Record<string, unknown>;
type SharedResultSummary = { id: string; reportId: string | null; featureName: string; inputUrl: string; inputType: "post" | "account"; status: string; savedAt: string };

async function requestJson<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = payload as ApiError;
    throw new Error(error.message ?? error.error ?? `request_failed_${response.status}`);
  }
  return payload as T;
}

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function record(value: unknown): JsonRecord {
  return isRecord(value) ? value : {};
}

function array<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function string(value: unknown, fallback = "Not available"): string {
  return typeof value === "string" && value.trim() ? value.replaceAll("_", " ") : fallback;
}

function score(value: unknown, ratio = false): string {
  return typeof value === "number" && Number.isFinite(value) ? `${Math.round(ratio ? value * 100 : value)}%` : "—";
}

function date(value: unknown): string {
  if (typeof value !== "string") return "Date unavailable";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Date unavailable" : parsed.toLocaleString();
}

function normalizeFeatureError(message: string): string {
  if (message.includes("invalid_environment")) return "The analysis service is not configured.";
  return message.replaceAll("_", " ");
}

function requestStatus(feature: FeatureDefinition, busy: string): { title: string; detail: string } {
  if (busy === "prepare") return { title: "Loading post report", detail: "Waiting for the report service to respond." };
  if (busy === "history") return { title: "Restoring last-used post", detail: "Loading the saved report without collecting it again." };
  if (busy === "account") return { title: "Checking account", detail: "Waiting for account signals to load." };
  if (busy === "account-refresh") return { title: "Refreshing account data", detail: "Waiting for the provider response." };
  if (busy === "refresh") return { title: "Searching narrative sources", detail: "Waiting for search results and analysis." };
  if (busy === "refresh_media") return { title: "Assessing image", detail: "Waiting for media provider responses." };
  if (busy === "cached") return { title: "Checking saved assessment", detail: "Waiting for the saved result." };
  if (busy === "cached_analysis") return { title: "Analyzing saved snapshots", detail: "Waiting for the analysis to finish." };
  return { title: feature.slug === "claim-verification" ? "Extracting claims" : "Running analysis", detail: "Waiting for the analysis service to respond." };
}

function RequestProgress({ title, detail }: { title: string; detail: string }) {
  return (
    <div className={styles.requestProgress} role="status" aria-live="polite" aria-atomic="true">
      <div className={styles.requestProgressHead}>
        <span className={styles.requestPulse} aria-hidden="true"><i /></span>
        <span><strong>{title}</strong><small>{detail}</small></span>
      </div>
      <div className={styles.requestTrack} aria-hidden="true"><span /></div>
    </div>
  );
}

export default function FeatureWorkspace({ feature }: { feature: FeatureDefinition }) {
  const isAccount = feature.mode === "account";
  const [postUrl, setPostUrl] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountHistory, setAccountHistory] = useState<AccountHistoryItem[]>([]);
  const [postHistory, setPostHistory] = useState<FeatureReportHistoryEntry[]>([]);
  const [sharedHistory, setSharedHistory] = useState<SharedResultSummary[]>([]);
  const [activeReport, setActiveReport] = useState<ActiveReport | null>(null);
  const [report, setReport] = useState<FeatureReport | null>(null);
  const [result, setResult] = useState<unknown>(null);
  const [selectedMedia, setSelectedMedia] = useState(0);
  const [narrativeQuery, setNarrativeQuery] = useState("");
  const [narrativeCount, setNarrativeCount] = useState(20);
  const [claimAction, setClaimAction] = useState<string | null>(null);
  const [claimSavedReportId, setClaimSavedReportId] = useState<string | null>(null);
  const [featureResultSaved, setFeatureResultSaved] = useState(false);
  const [sharedResultReadOnly, setSharedResultReadOnly] = useState(false);
  const [claimProgress, setClaimProgress] = useState<{ current: number; total: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [storageUnavailable, setStorageUnavailable] = useState(false);

  useEffect(() => {
    const savedClaim = feature.slug === "claim-verification" ? readClaimVerificationSnapshot() : null;
    const storedFeature = feature.slug !== "claim-verification" ? readFeatureResultSnapshot(feature.slug) : null;
    const savedFeatureResult = storedFeature ? validateFeatureResult(feature.slug, storedFeature.result) : null;
    if (storedFeature && savedFeatureResult === null) clearFeatureResultSnapshot(feature.slug);
    if (savedFeatureResult !== null) setFeatureResultSaved(true);
    if (savedClaim) setClaimSavedReportId(savedClaim.reportId);
    const activeReportPointer = readActiveReport();
    const saved: ActiveReport | null = savedClaim
      ? { reportId: savedClaim.reportId, url: savedClaim.url, inputType: "post" }
      : savedFeatureResult !== null && storedFeature?.reportId
        ? { reportId: storedFeature.reportId, url: storedFeature.input, inputType: "post" }
      : isAccount && storedFeature && savedFeatureResult !== null
        ? null
        : activeReportPointer;
    if (isAccount && feature.slug === "account-behavior" && storedFeature && savedFeatureResult !== null) {
      setAccountName(storedFeature.input);
      setResult(savedFeatureResult);
      setFeatureResultSaved(true);
      setNotice("Last account assessment restored from this browser tab.");
    } else if (saved) {
      setActiveReport(saved);
      setPostUrl(saved.url);
      if (isAccount) {
        try {
          setAccountName(new URL(saved.url).pathname.split("/").filter(Boolean)[0]?.replace(/^@/, "") ?? "");
        } catch {
          setAccountName("");
        }
      } else if (!isAccount) {
        void loadReportDetails(saved.reportId).then(() => {
          if (savedClaim) setNotice("Your last claim verification was restored from this browser tab.");
        }).catch((cause) => {
          forgetActiveReport();
          setActiveReport(null);
          if (feature.slug === "claim-verification" && savedClaim) {
            clearClaimVerificationSnapshot();
            setClaimSavedReportId(null);
          }
          setNotice(cause instanceof Error && cause.message.includes("report_not_found")
            ? "The previous report is not available in this project. Start a new investigation."
            : "The saved report could not be loaded.");
        });
      }
    }
    if (!isAccount) {
      setPostHistory(readFeatureReportHistory(feature.slug));
      void fetch("/api/health", { cache: "no-store" }).then((response) => {
        if (!response.ok) setStorageUnavailable(true);
      }).catch(() => setStorageUnavailable(true));
    } else {
      void fetch("/api/accounts/history?limit=20", { cache: "no-store" })
        .then((response) => requestJson<{ data?: AccountHistoryItem[] } & ApiError>(response))
        .then((payload) => setAccountHistory(Array.isArray(payload.data) ? payload.data : []))
        .catch(() => setNotice("Saved account history is temporarily unavailable."));
    }
    void fetch(`/api/shared-results?feature=${encodeURIComponent(feature.slug)}&limit=12`, { cache: "no-store" })
      .then((response) => requestJson<{ data?: SharedResultSummary[] } & ApiError>(response))
      .then((payload) => setSharedHistory(Array.isArray(payload.data) ? payload.data : []))
      .catch(() => setSharedHistory([]));
  }, [feature.slug, isAccount]);

  const mediaChoices = useMemo(() => (report?.media ?? []).filter((item) => item.type === "photo" && (item.url || item.previewImageUrl)), [report]);
  const activeReportMatchesInput = activeReport?.inputType === "post" && sameReportUrl(activeReport.url, postUrl);
  const pendingRequest = busy
    ? feature.slug === "claim-verification" && busy === "run" && claimProgress
      ? claimProgress.total === 0
        ? { title: "Extracting factual claims", detail: "Preparing evidence searches from the post." }
        : { title: `Searching fact ${claimProgress.current} of ${claimProgress.total}`, detail: "Waiting for DeepSeek search and source comparison." }
      : requestStatus(feature, busy)
    : null;

  async function loadReportDetails(id: string): Promise<FeatureReport> {
    const response = await fetch(`/api/reports/${id}`, { cache: "no-store" });
    const loaded = await requestJson<FeatureReport & ApiError>(response);
    setReport(loaded);
    setActiveReport({ reportId: loaded.id, url: loaded.canonicalUrl, inputType: loaded.inputType });
    setPostUrl(loaded.canonicalUrl);
    rememberActiveReport({ reportId: loaded.id, url: loaded.canonicalUrl, inputType: loaded.inputType });
    if (loaded.inputType === "post") {
      setPostHistory(recordFeatureReportUse(feature.slug, { reportId: loaded.id, url: loaded.canonicalUrl, inputType: loaded.inputType }));
    }
    if (feature.slug === "claim-verification") {
      const savedClaim = readClaimVerificationSnapshot();
      if (savedClaim?.reportId === loaded.id) {
        setResult(savedClaim.result);
        setClaimSavedReportId(savedClaim.reportId);
      } else {
        if (savedClaim) clearClaimVerificationSnapshot();
        setClaimSavedReportId(null);
        setResult(null);
      }
    } else if (feature.slug !== "account-behavior") {
      const savedFeature = readFeatureResultSnapshot(feature.slug);
      const parsedFeatureResult = savedFeature ? validateFeatureResult(feature.slug, savedFeature.result) : null;
      if (savedFeature?.reportId === loaded.id && parsedFeatureResult !== null) {
        setResult(parsedFeatureResult);
        setFeatureResultSaved(true);
      } else {
        if (savedFeature) clearFeatureResultSnapshot(feature.slug);
        setFeatureResultSaved(false);
        setResult(null);
      }
    }
    setSelectedMedia(loaded.media.find((item) => item.type === "photo")?.mediaIndex ?? 0);
    setSharedResultReadOnly(false);
    return loaded;
  }

  async function showSharedResult(item: SharedResultSummary): Promise<void> {
    setBusy("shared-result");
    setError(null);
    setNotice(null);
    try {
      const payload = await requestJson<{ data?: SharedResultSummary & { result: unknown; partnerResults?: unknown[]; report?: { id: string; inputUrl: string; canonicalUrl: string; inputType: "post"; postText: string | null; media: MediaDescriptor[] } } } & ApiError>(
        await fetch(`/api/shared-results?feature=${encodeURIComponent(feature.slug)}&id=${encodeURIComponent(item.id)}`, { cache: "no-store" }),
      );
      if (!payload.data) throw new Error("shared_result_not_found");
      const parsed = validateSharedFeatureResult(feature.slug, payload.data.result, payload.data.partnerResults ?? []);
      if (parsed === null) throw new Error("shared_result_invalid");
      if (feature.slug === "account-behavior") {
        const sharedAccount = parsed as AccountResponse;
        setAccountName(sharedAccount.username);
        setResult(sharedAccount);
      } else {
        const sharedReport = payload.data.report;
        if (!sharedReport) throw new Error("shared_report_unavailable");
        setReport({
          id: sharedReport.id,
          inputUrl: sharedReport.inputUrl,
          canonicalUrl: sharedReport.canonicalUrl,
          inputType: "post",
          postText: sharedReport.postText,
          media: sharedReport.media,
        });
        setActiveReport(null);
        setPostUrl(sharedReport.canonicalUrl);
        setSelectedMedia(sharedReport.media[0]?.mediaIndex ?? 0);
        setResult(parsed);
      }
      setSharedResultReadOnly(true);
      setNotice("Shared saved result loaded. No provider or claim-search request was made.");
    } catch (cause) {
      setError(normalizeFeatureError(cause instanceof Error ? cause.message : "shared_result_load_failed"));
    } finally {
      setBusy(null);
    }
  }

  function hideSharedResult(): void {
    setSharedResultReadOnly(false);
    setResult(null);
    setReport(null);
    setNotice("Shared result hidden. The globally saved copy is unchanged.");
  }

  function saveClaimResult(value: ClaimRun, reportId = report?.id, reportUrl = report?.canonicalUrl): void {
    setResult(value);
    if (feature.slug !== "claim-verification" || !reportId || !reportUrl) return;
    const snapshot: ClaimVerificationSnapshot = { reportId, url: reportUrl, result: value };
    if (saveClaimVerificationSnapshot(snapshot)) setClaimSavedReportId(reportId);
  }

  function clearSavedClaimResult(): void {
    clearClaimVerificationSnapshot();
    setClaimSavedReportId(null);
    setResult(null);
    setClaimAction(null);
    setClaimProgress(null);
    setError(null);
    setNotice("Saved claim verification cleared from this browser tab.");
  }

  function saveFeatureResult(value: unknown, input = report?.canonicalUrl ?? accountName.trim().replace(/^@/, ""), reportId: string | null = report?.id ?? null): void {
    setResult(value);
    if (!input) return;
    const saved = saveFeatureResultSnapshot(feature.slug, { input, reportId, savedAt: new Date().toISOString(), result: value });
    setFeatureResultSaved(saved);
  }

  function clearSavedFeatureResult(): void {
    clearFeatureResultSnapshot(feature.slug);
    setFeatureResultSaved(false);
    setResult(null);
    setError(null);
    setNotice("Last result cleared from this browser tab.");
  }

  async function refreshAccountHistory(): Promise<void> {
    const payload = await requestJson<{ data?: AccountHistoryItem[] } & ApiError>(await fetch("/api/accounts/history?limit=20", { cache: "no-store" }));
    setAccountHistory(Array.isArray(payload.data) ? payload.data : []);
  }

  async function prepareReport(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!postUrl.trim()) return;
    setBusy("prepare");
    setError(null);
    setNotice(null);
    try {
      if (activeReportMatchesInput && activeReport) {
        await loadReportDetails(activeReport.reportId);
        setNotice("Active report loaded. No ScrapeBadger collection request was made.");
        return;
      }
      const collected = await requestJson<{ reportId: string; canonicalUrl?: string; inputType: "post" | "profile"; status: string; sourceMeta?: { creditsUsed?: number | null } } & ApiError>(await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: postUrl.trim() }),
      }));
      const saved = { reportId: collected.reportId, url: collected.canonicalUrl ?? postUrl.trim(), inputType: collected.inputType } satisfies ActiveReport;
      setActiveReport(saved);
      rememberActiveReport(saved);
      await loadReportDetails(collected.reportId);
      setNotice(`Report ready (${collected.status}). Collection usage: ${collected.sourceMeta?.creditsUsed ?? "not reported"} credits.`);
    } catch (cause) {
      setError(normalizeFeatureError(cause instanceof Error ? cause.message : "report_prepare_failed"));
    } finally {
      setBusy(null);
    }
  }

  async function openRecentPost(item: FeatureReportHistoryEntry) {
    setBusy("history");
    setError(null);
    setNotice(null);
    setPostUrl(item.url);
    try {
      await loadReportDetails(item.reportId);
      setNotice("Last-used report restored. No ScrapeBadger collection request was made.");
    } catch (cause) {
      setError(normalizeFeatureError(cause instanceof Error ? cause.message : "saved_report_unavailable"));
    } finally {
      setBusy(null);
    }
  }

  async function runPostFeature(action: "cached_analysis" | "refresh" | "cached" | "refresh_media" | "run") {
    if (!report) {
      setError("Load a post report before running this feature.");
      return;
    }
    if (report.inputType !== "post" && feature.mode !== "post") {
      setError("This feature needs a post with photo media.");
      return;
    }
    if (feature.slug === "narrative-evolution" && action === "refresh" && !narrativeQuery.trim()) {
      setError("Enter a query before requesting a narrative refresh.");
      return;
    }
    if (feature.mode === "media" && mediaChoices.length === 0) {
      setError("This report has no supported photo media to assess.");
      return;
    }
    setBusy(action);
    setError(null);
    setNotice(null);
    if (feature.slug === "claim-verification") {
      clearClaimVerificationSnapshot();
      setClaimSavedReportId(null);
      setResult(null);
      setClaimProgress({ current: 0, total: 0 });
    } else {
      clearFeatureResultSnapshot(feature.slug);
      setFeatureResultSaved(false);
      setResult(null);
    }
    try {
      let response: Response;
      if (feature.slug === "claim-verification") {
        response = await fetch(`/api/reports/${report.id}/claims/extract`, { method: "POST" });
        const payload = await requestJson<{ result: ClaimRun } & ApiError>(response);
        let currentResult = payload.result;
        const checkableClaims = currentResult.claims.filter((claim) => claim.checkability === "checkable");
        saveClaimResult(currentResult);
        setClaimProgress({ current: 0, total: checkableClaims.length });

        if (checkableClaims.length === 0) {
          setNotice("No checkable facts were found in this post.");
        } else {
          let searched = 0;
          let stopReason: "missing_key" | "search_unavailable" | "classification_unavailable" | null = null;
          for (const [index, claim] of checkableClaims.entries()) {
            setClaimProgress({ current: index + 1, total: checkableClaims.length });
            setClaimAction(`search:${claim.id}`);
            const searchedPayload = await requestJson<{ result: ClaimRun } & ApiError>(await fetch(`/api/reports/${report.id}/claims/${encodeURIComponent(claim.id)}/search`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ count: 10 }),
            }));
            currentResult = searchedPayload.result;
            searched += 1;
            saveClaimResult(currentResult);
            setClaimAction(null);

            if (currentResult.limitations.includes("deepseek_api_key_missing")) {
              stopReason = "missing_key";
              break;
            }
            if (currentResult.limitations.includes("deepseek_search_unavailable")) {
              stopReason = "search_unavailable";
              break;
            }
            if (currentResult.limitations.includes("deepseek_classification_unavailable")) {
              stopReason = "classification_unavailable";
              break;
            }
          }

          if (stopReason === "missing_key") {
            setError("DeepSeek search is unavailable because the server API key is not configured.");
          } else if (stopReason === "search_unavailable") {
            setError(`DeepSeek Search is unavailable. Evidence search stopped after ${searched} of ${checkableClaims.length} facts.`);
          } else if (stopReason === "classification_unavailable") {
            setNotice(`Search references were saved for ${searched} of ${checkableClaims.length} facts, but their relations could not be assessed.`);
          } else {
            setNotice(`Evidence search completed for ${searched} factual claims. Provider-reported credit cost: ${currentResult.providerUsage.creditsUsed ?? "not reported"}.`);
          }
        }
      } else if (feature.slug === "narrative-evolution") {
        const body = action === "refresh"
          ? { action, queries: [{ query: narrativeQuery.trim(), queryType: "Latest", count: narrativeCount }] }
          : { action: "cached_analysis" };
        const payload = await requestJson<NarrativeResponse & ApiError>(await fetch(`/api/reports/${report.id}/narrative-evolution`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
        }));
        saveFeatureResult(payload);
        setNotice(action === "refresh"
          ? `Refresh completed. ${payload.providerUsage.requestCount} request(s), ${payload.providerUsage.creditsUsed ?? "unknown"} provider-reported credits.`
          : "Saved-snapshot analysis complete. No ScrapeBadger request was made.");
      } else if (feature.slug === "coordination" || feature.slug === "post-boost") {
        const payload = await requestJson<{ result: Phase5Result } & ApiError>(await fetch(`/api/reports/${report.id}/phase5`, { method: "POST" }));
        saveFeatureResult(payload.result);
        setNotice("Assessment completed from the collected report. No new ScrapeBadger request was made.");
      } else {
        const mediaAction = action === "refresh_media" ? "refresh" : "cached";
        const payload = await requestJson<MediaAssessmentRun & ApiError>(await fetch(`/api/reports/${report.id}/media/analyze`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: mediaAction, mediaIndex: selectedMedia }),
        }));
        saveFeatureResult(payload);
        const serp = payload.providerUsage.serpapi;
        const sight = payload.providerUsage.sightengine;
        setNotice(mediaAction === "cached"
          ? "Saved assessment checked. No provider request was made."
          : `Provider usage: Sightengine ${sight.operations ?? "unknown"} operation(s); SerpApi ${serp.searches ?? "unknown"} search(es).`);
      }
    } catch (cause) {
      setError(normalizeFeatureError(cause instanceof Error ? cause.message : "feature_analysis_failed"));
    } finally {
      setClaimAction(null);
      setClaimProgress(null);
      setBusy(null);
    }
  }

  async function runAccountCheck(refresh: boolean) {
    const normalized = accountName.trim().replace(/^@/, "");
    if (!normalized) return;
    setBusy(refresh ? "account-refresh" : "account");
    setError(null);
    setNotice(null);
    try {
      const payload = await requestJson<AccountResponse & ApiError>(await fetch("/api/accounts/analyze", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: normalized, refresh, maxItems: 10 }),
      }));
      saveFeatureResult(payload, normalized, null);
      setNotice(payload.source === "cache" || payload.source === "local_cache"
        ? "Saved account assessment loaded. No new provider request was made."
        : `Account assessment complete. ScrapeBadger reported ${payload.totalCreditsUsed} credits across ${payload.requestCount} requests.`);
      void refreshAccountHistory().catch(() => undefined);
    } catch (cause) {
      setError(normalizeFeatureError(cause instanceof Error ? cause.message : "account_analysis_failed"));
    } finally {
      setBusy(null);
    }
  }

  function openSavedAccount(item: AccountHistoryItem) {
    setAccountName(item.username);
    const savedAccount = {
      source: "session_history",
      username: item.username,
      totalCreditsUsed: item.totalCreditsUsed,
      requestCount: item.requestCount,
      fetchedAt: item.fetchedAt,
      result: item.assessmentResult,
    } satisfies AccountResponse;
    saveFeatureResult(savedAccount, item.username, null);
    setError(null);
    setNotice("Saved account assessment loaded. No provider request was made.");
  }

  async function searchClaimEvidence(claimId: string, query: string) {
    if (!report) return;
    setClaimAction(`search:${claimId}`);
    setError(null);
    setNotice(null);
    try {
      const response = await requestJson<{ result: ClaimRun } & ApiError>(await fetch(`/api/reports/${report.id}/claims/${encodeURIComponent(claimId)}/search`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(query.trim() ? { query: query.trim(), count: 10 } : { count: 10 }),
      }));
      saveClaimResult(response.result);
      const audits = response.result.providerUsage.requestAudits.slice(-2);
      const cacheOnly = audits.length > 0 && audits.every((audit) => audit.cacheHit);
      if (response.result.limitations.includes("deepseek_api_key_missing")) {
        setError("DeepSeek search is unavailable because the server API key is not configured.");
      } else if (response.result.limitations.includes("deepseek_search_unavailable")) {
        setError("DeepSeek Search is unavailable. No source was treated as supporting or contradicting the claim.");
      } else if (cacheOnly) {
        setNotice("Evidence results loaded from cache. No DeepSeek request was made.");
      } else if (response.result.limitations.includes("deepseek_classification_unavailable")) {
        setNotice("Search references were saved as context. Their relations could not be assessed.");
      } else {
        setNotice(`Evidence search complete. Provider-reported credit cost: ${response.result.providerUsage.creditsUsed ?? "not reported"}. Source assessments should be reviewed against the linked pages.`);
      }
    } catch (cause) {
      setError(normalizeFeatureError(cause instanceof Error ? cause.message : "claim_search_failed"));
    } finally {
      setClaimAction(null);
    }
  }

  async function saveClaimReview(claimId: string, evidenceRelations: Array<{ evidenceId: string; relation: ClaimEvidence["relation"] }>) {
    if (!report) return;
    setClaimAction(`review:${claimId}`);
    setError(null);
    setNotice(null);
    try {
      const response = await requestJson<{ result: ClaimRun } & ApiError>(await fetch(`/api/reports/${report.id}/claims/${encodeURIComponent(claimId)}/evaluate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ evidenceRelations }),
      }));
      saveClaimResult(response.result);
      setNotice("Evidence review saved to this report.");
    } catch (cause) {
      setError(normalizeFeatureError(cause instanceof Error ? cause.message : "claim_review_failed"));
    } finally {
      setClaimAction(null);
    }
  }

  return (
    <section className={styles.workspace}>
      <div className={styles.heading}>
        <div><p className={styles.eyebrow}>{feature.phase} · FEATURE WORKSPACE</p><h1>{feature.title}</h1></div>
        {report && <span className={styles.reportBadge}>REPORT {report.id.slice(0, 8)}</span>}
      </div>
      <p className={styles.intro}>{descriptionFor(feature.slug)}</p>

      {storageUnavailable && !isAccount && (
        <div className={styles.configurationNotice} role="status">
          <strong>Post report storage is unavailable.</strong>
          <span>The report service did not respond. Try loading the report again later.</span>
        </div>
      )}

    {feature.slug === "account-behavior" ? (
        <section className={styles.inputSection} aria-labelledby="account-input-title">
          <h2 id="account-input-title">Account to assess</h2>
          <form className={styles.inputForm} onSubmit={(event) => { event.preventDefault(); void runAccountCheck(false); }}>
            <label className={styles.field}><span>X username</span><input value={accountName} maxLength={15} onChange={(event) => setAccountName(event.target.value.replace(/^@/, ""))} placeholder="account_name" autoComplete="off" /></label>
            <button className={styles.primaryButton} type="submit" disabled={!accountName.trim() || busy !== null || sharedResultReadOnly}>{busy === "account" ? <><span className={styles.spinner} /> Checking</> : "Check account"}</button>
            <button className={styles.secondaryButton} type="button" disabled={!accountName.trim() || busy !== null || sharedResultReadOnly} onClick={() => void runAccountCheck(true)}>{busy === "account-refresh" ? <><span className={styles.spinner} /> Refreshing</> : "Refresh from source"}</button>
          </form>
          <p className={styles.costNote}>Cache-first check. A cache miss may use one profile request and one recent-post request (up to 10 posts); refresh bypasses saved account results.</p>
          <section className={styles.accountHistory} aria-labelledby="account-history-title">
            <div className={styles.accountHistoryHeading}><h3 id="account-history-title">Saved account checks</h3><span>This session</span></div>
            {accountHistory.length ? <ul>{accountHistory.map((item) => <li key={item.cacheKey}>
              <button type="button" onClick={() => openSavedAccount(item)}>
                <strong>@{item.username}</strong>
                <span>{date(item.fetchedAt)} · {item.totalCreditsUsed} credits used when collected</span>
              </button>
            </li>)}</ul> : <p>No account checks are saved in this browser session.</p>}
          </section>
          <section className={styles.sharedHistory} aria-labelledby="shared-results-title">
            <div className={styles.accountHistoryHeading}><h3 id="shared-results-title">Shared results for everyone</h3><span>Public history</span></div>
            {sharedHistory.length ? <ul>{sharedHistory.map((item) => <li key={item.id}><button type="button" onClick={() => void showSharedResult(item)} disabled={busy !== null}>
              <strong title={item.inputUrl}>{item.inputUrl}</strong><span>{string(item.status, "saved result")} · Last updated {date(item.savedAt)}</span><small>Show saved result</small>
            </button></li>)}</ul> : <p>No shared result is available for this feature yet. The first saved assessment will appear here for all visitors.</p>}
          </section>
          {featureResultSaved && !sharedResultReadOnly && <button className={styles.clearSavedButton} type="button" onClick={clearSavedFeatureResult} disabled={busy !== null}>Clear saved result</button>}
        </section>
      ) : (
        <>
          <section className={styles.inputSection} aria-labelledby="post-input-title">
            <h2 id="post-input-title">Source post</h2>
            <form className={styles.inputForm} onSubmit={(event) => void prepareReport(event)}>
              <label className={styles.field}><span>X post URL</span><input type="url" required maxLength={2048} value={postUrl} onChange={(event) => setPostUrl(event.target.value)} placeholder="https://x.com/account/status/…" /></label>
      <button className={styles.primaryButton} type="submit" disabled={!postUrl.trim() || busy !== null}>{busy === "prepare" ? <><span className={styles.spinner} /> Loading report</> : activeReportMatchesInput ? "Load active report" : "Prepare report"}</button>
            </form>
            <p className={styles.costNote}>Preparing a new report can use ScrapeBadger. The active report is reused across feature pages in this browser session. Feature requests run only when you select an analysis action.</p>
            <section className={styles.postHistory} aria-labelledby="last-used-posts-title">
              <div className={styles.accountHistoryHeading}><h3 id="last-used-posts-title">Last used on this page</h3><span>This tab</span></div>
              {postHistory.length ? <ul>{postHistory.map((item) => <li key={item.reportId}>
                <button type="button" onClick={() => void openRecentPost(item)} disabled={busy !== null} aria-pressed={activeReport?.reportId === item.reportId}>
                  <strong title={item.url}>{item.url}</strong>
                  <span>Last used {date(item.lastUsedAt)}</span>
                </button>
              </li>)}</ul> : <p>No posts used on this page yet.</p>}
            </section>
            <section className={styles.sharedHistory} aria-labelledby="shared-results-title">
              <div className={styles.accountHistoryHeading}><h3 id="shared-results-title">Shared results for everyone</h3><span>Public history</span></div>
              {sharedHistory.length ? <ul>{sharedHistory.map((item) => <li key={item.id}>
                <button type="button" onClick={() => void showSharedResult(item)} disabled={busy !== null} aria-pressed={sharedResultReadOnly && result !== null && report?.canonicalUrl === item.inputUrl}>
                  <strong title={item.inputUrl}>{item.inputUrl}</strong>
                  <span>{string(item.status, "saved result")} · Last updated {date(item.savedAt)}</span>
                  <small>{busy === "shared-result" && sharedResultReadOnly ? "Loading" : "Show saved result"}</small>
                </button>
              </li>)}</ul> : <p>No shared result is available for this feature yet. The first saved analysis will appear here for all visitors.</p>}
            </section>
          </section>

          {report && (
            <section className={styles.reportContext} aria-label="Active report">
              <div><span className={styles.contextLabel}>ACTIVE REPORT</span><strong>{report.canonicalUrl}</strong><small>{report.inputType} · {report.media.length} media items</small></div>
              {sharedResultReadOnly && <small className={styles.sharedReadOnly}>Shared result · view only</small>}
              {feature.mode === "media" && mediaChoices.length > 0 && <label className={styles.mediaSelect}><span>Photo</span><select value={selectedMedia} onChange={(event) => setSelectedMedia(Number(event.target.value))}>{mediaChoices.map((media) => <option value={media.mediaIndex} key={media.mediaIndex}>Photo {media.mediaIndex + 1}{media.width && media.height ? ` · ${media.width} × ${media.height}` : ""}</option>)}</select></label>}
            </section>
          )}

          {report && feature.slug === "narrative-evolution" && (
            <section className={styles.querySection}>
              <label className={styles.field}><span>Optional refresh query</span><input value={narrativeQuery} maxLength={500} onChange={(event) => setNarrativeQuery(event.target.value)} placeholder="A phrase, event, or claim to search" /></label>
              <label className={styles.countField}><span>Count</span><input type="number" min={1} max={98} value={narrativeCount} onChange={(event) => setNarrativeCount(Math.max(1, Math.min(98, Number(event.target.value) || 1)))} /></label>
            </section>
          )}

          <section className={styles.actions} aria-label={`${feature.title} actions`}>
            {feature.slug === "narrative-evolution" ? <>
              <button className={styles.primaryButton} type="button" disabled={!report || busy !== null || sharedResultReadOnly} onClick={() => void runPostFeature("cached_analysis")}>{busy === "cached_analysis" ? <><span className={styles.spinner} /> Analyzing</> : "Analyze saved snapshots"}</button>
              <button className={styles.secondaryButton} type="button" disabled={!report || !narrativeQuery.trim() || busy !== null || sharedResultReadOnly} onClick={() => void runPostFeature("refresh")}>{busy === "refresh" ? <><span className={styles.spinner} /> Searching</> : "Search and refresh"}</button>
              {featureResultSaved && !sharedResultReadOnly && <button className={styles.secondaryButton} type="button" disabled={busy !== null} onClick={clearSavedFeatureResult}>Clear saved result</button>}
            </> : feature.slug === "claim-verification" ? <>
              <button className={styles.primaryButton} type="button" disabled={!report || busy !== null || sharedResultReadOnly} onClick={() => void runPostFeature("run")}>{busy === "run" ? <><span className={styles.spinner} /> Analyzing</> : `Run ${feature.label.toLowerCase()}`}</button>
              {!sharedResultReadOnly && (claimSavedReportId !== null || result !== null) && <button className={styles.secondaryButton} type="button" disabled={busy !== null} onClick={clearSavedClaimResult}>Clear saved verification</button>}
            </> : feature.mode === "media" ? <>
              <button className={styles.primaryButton} type="button" disabled={!report || mediaChoices.length === 0 || busy !== null || sharedResultReadOnly} onClick={() => void runPostFeature("cached")}>{busy === "cached" ? <><span className={styles.spinner} /> Checking cache</> : "Check saved assessment"}</button>
              <button className={styles.secondaryButton} type="button" disabled={!report || mediaChoices.length === 0 || busy !== null || sharedResultReadOnly} onClick={() => void runPostFeature("refresh_media")}>{busy === "refresh_media" ? <><span className={styles.spinner} /> Assessing</> : "Run provider assessment"}</button>
              {featureResultSaved && !sharedResultReadOnly && <button className={styles.secondaryButton} type="button" disabled={busy !== null} onClick={clearSavedFeatureResult}>Clear saved result</button>}
            </> : <>
              <button className={styles.primaryButton} type="button" disabled={!report || busy !== null || sharedResultReadOnly} onClick={() => void runPostFeature("run")}>{busy === "run" ? <><span className={styles.spinner} /> Analyzing</> : `Run ${feature.label.toLowerCase()}`}</button>
              {featureResultSaved && !sharedResultReadOnly && <button className={styles.secondaryButton} type="button" disabled={busy !== null} onClick={clearSavedFeatureResult}>Clear saved result</button>}
            </>}
          </section>
          {feature.mode === "media" && <p className={styles.costNote}>The provider assessment checks both Sightengine manipulation signals and SerpApi image reuse for the selected photo. The saved-assessment action makes no provider request.</p>}
        </>
      )}

      {pendingRequest && <RequestProgress title={pendingRequest.title} detail={pendingRequest.detail} />}
      {error && <div className={styles.alertError} role="alert">{error}</div>}
      {notice && <div className={styles.alertNotice} role="status">{notice}</div>}
      {result !== null && result !== undefined ? <FeatureResult feature={feature} value={result} report={report} claimAction={claimAction ?? (busy === "run" && feature.slug === "claim-verification" ? "auto" : null)} onClaimSearch={searchClaimEvidence} onClaimReview={saveClaimReview} readOnly={sharedResultReadOnly} /> : null}
      {sharedResultReadOnly && <button className={styles.clearSavedButton} type="button" onClick={hideSharedResult}>Hide shared result</button>}
      {!result && !error && <div className={styles.emptyState}><span className={styles.emptyMark}>{feature.phase.replace("PHASE ", "")}</span><div><strong>Ready when you are</strong><span>{isAccount ? "Enter a username to review the behavior signals." : "Load a report, then run this feature when you choose."}</span></div></div>}
    </section>
  );
}

function descriptionFor(slug: string): string {
  const descriptions: Record<string, string> = {
    "claim-verification": "Extract checkable claims from a post and inspect the source evidence behind each assessment.",
    "narrative-evolution": "Compare the available snapshots to see how topics and milestones change over the observed window.",
    "account-behavior": "Review automation likelihood from profile, activity, content, interaction, and network signals.",
    coordination: "Compare broad-trend evidence with coordinated amplification signals and inspect the sampled account network.",
    "post-boost": "Review the observed factors behind unusual post amplification, with confidence and coverage shown separately.",
    deepfake: "Inspect Sightengine deepfake and AI-generated model signals for each supported photo.",
    "image-reuse": "Search for indexed visual matches and inspect where similar images appeared.",
  };
  return descriptions[slug] ?? "Run this investigation feature against the selected public post.";
}

function FeatureResult({ feature, value, report, claimAction, onClaimSearch, onClaimReview, readOnly = false }: { feature: FeatureDefinition; value: unknown; report: FeatureReport | null; claimAction: string | null; onClaimSearch: (claimId: string, query: string) => void; onClaimReview: (claimId: string, relations: Array<{ evidenceId: string; relation: ClaimEvidence["relation"] }>) => void; readOnly?: boolean }) {
  if (feature.slug === "claim-verification") return <ClaimResults value={value} report={report} claimAction={claimAction} onSearch={onClaimSearch} onReview={onClaimReview} readOnly={readOnly} />;
  if (feature.slug === "narrative-evolution") return <NarrativeResults value={value} />;
  if (feature.slug === "account-behavior") return <AccountResults value={value} />;
  if (feature.slug === "coordination") return <CoordinationResults value={value} />;
  if (feature.slug === "post-boost") return <BoostResults value={value} />;
  if (feature.slug === "deepfake") return <DeepfakeResults value={value} />;
  return <ImageReuseResults value={value} />;
}

function ResultHeader({ label, status, detail }: { label: string; status: unknown; detail?: string }) {
  return <div className={styles.resultHeader}><div><p className={styles.eyebrow}>ASSESSMENT OUTPUT</p><h2>{label}</h2></div><span className={styles.status}>{string(status, "result available")}</span>{detail && <span className={styles.resultDetail}>{detail}</span>}</div>;
}

function ClaimResults({ value, report, claimAction, onSearch, onReview, readOnly }: { value: unknown; report: FeatureReport | null; claimAction: string | null; onSearch: (claimId: string, query: string) => void; onReview: (claimId: string, relations: Array<{ evidenceId: string; relation: ClaimEvidence["relation"] }>) => void; readOnly: boolean }) {
  const run = record(value) as unknown as ClaimRun;
  return <section className={styles.results}>
    <ResultHeader label="Claim verification" status={run.status} detail={`${run.claims?.length ?? 0} claims · ${run.providerUsage?.requestCount ?? 0} evidence requests · ${run.providerUsage?.creditsUsed ?? "unknown"} credits${readOnly ? " · shared saved result" : ""}`} />
    <ClaimEvidenceGraph tweetText={report?.postText ?? ""} postId={run.postId} tweetUrl={report?.canonicalUrl} claims={run.claims ?? []} evidence={run.evidence ?? []} overallStatus={run.overallAssessment?.status} replayKey={run.claims?.map((claim) => `${claim.id}:${claim.status}`).join("|")} />
    {readOnly && <p className={styles.sharedReadOnly}>Showing the shared saved result. No claim extraction or evidence search was run.</p>}
    {run.claims?.length ? <div className={styles.resultList}>{run.claims.map((claim) => <ClaimCard key={claim.id} claim={claim} evidence={(run.evidence ?? []).filter((item) => item.claimId === claim.id)} busy={claimAction} onSearch={onSearch} onReview={onReview} readOnly={readOnly} />)}</div> : <EmptyResult text="No checkable claims were returned for this post." />}
    <Limitations items={run.limitations ?? []} />
  </section>;
}

function ClaimCard({ claim, evidence, busy, onSearch, onReview, readOnly }: { claim: Claim; evidence: ClaimEvidence[]; busy: string | null; onSearch: (claimId: string, query: string) => void; onReview: (claimId: string, relations: Array<{ evidenceId: string; relation: ClaimEvidence["relation"] }>) => void; readOnly: boolean }) {
  const [query, setQuery] = useState("");
  const [relations, setRelations] = useState<Record<string, ClaimEvidence["relation"]>>({});
  const searchBusy = busy === `search:${claim.id}`;
  const reviewBusy = busy === `review:${claim.id}`;
  const sources: EvidenceSource[] = evidence.map((item) => ({
    id: item.id,
    label: item.title ?? item.relation,
    url: item.url,
    publisher: item.publisher ?? item.domain,
    faviconUrl: "/api/favicons?domain=" + encodeURIComponent(item.domain),
  }));
  return <article className={styles.resultItem}>
    <div className={styles.itemTop}><span className={styles.status}>{string(claim.status)}</span><span>Confidence {score(claim.confidence, true)}</span></div>
    <h3>{claim.text}</h3><p>{claim.explanation}</p>
    {claim.checkability === "checkable" && !readOnly && <form className={styles.claimSearch} onSubmit={(event) => { event.preventDefault(); onSearch(claim.id, query); }}><input value={query} maxLength={128} onChange={(event) => setQuery(event.target.value)} placeholder="Optional evidence query" aria-label={`Evidence query for ${claim.text}`} /><button className={styles.secondaryButton} type="submit" disabled={busy !== null}>{searchBusy ? "Searching" : "Search evidence"}</button></form>}
    {searchBusy && <RequestProgress title="Searching and checking source pages" detail="Waiting for DeepSeek search and comparison responses." />}
    {reviewBusy && <RequestProgress title="Saving evidence review" detail="Waiting for the report to update." />}
    <EvidenceSourceFlow title="Cited evidence" sources={sources} replayKey={claim.id + ":" + evidence.map((item) => item.id + item.relation).join("|")} emptyMessage="No sources have been retrieved for this claim yet." />
    {evidence.map((item) => <div className={styles.evidenceSource} key={item.id}><a className={styles.sourceLink} href={item.url} target="_blank" rel="noreferrer"><strong>{item.publisher ?? item.domain}</strong><span>{item.title ?? item.relation}</span><small>{item.excerpt}</small></a><label><span>Evidence relation</span><select disabled={readOnly} value={relations[item.id] ?? item.relation} onChange={(event) => setRelations((current) => ({ ...current, [item.id]: event.target.value as ClaimEvidence["relation"] }))}><option value="supports">Supports</option><option value="contradicts">Contradicts</option><option value="context">Context</option><option value="not_relevant">Not relevant</option></select></label></div>)}
    {evidence.length > 0 && !readOnly && <button className={styles.reviewButton} type="button" disabled={busy !== null} onClick={() => onReview(claim.id, evidence.map((item) => ({ evidenceId: item.id, relation: relations[item.id] ?? item.relation })))}>{reviewBusy ? "Saving review" : "Save evidence review"}</button>}
    {claim.limitations.length > 0 && <small className={styles.claimLimit}>{claim.limitations.join(" · ")}</small>}
  </article>;
}

function NarrativeResults({ value }: { value: unknown }) {
  const response = record(value) as unknown as NarrativeResponse;
  const result = response.result;
  const events: EvidenceEvent[] = (result?.milestones ?? []).map((item) => ({
    id: item.id,
    label: item.title,
    occurredAt: item.observedAt,
    detail: item.description + (item.sourceDomains.length ? " Observed domains: " + item.sourceDomains.join(", ") : ""),
  }));
  return <section className={styles.results}>
    <ResultHeader label="Narrative evolution" status={result?.status} detail={`${result?.sample?.tweetCount ?? 0} posts · ${result?.sample?.authorCount ?? 0} accounts · ${result?.sample?.snapshotCount ?? 0} snapshots`} />
    <p className={styles.windowLine}>Observed window: {date(result?.window?.start)} to {date(result?.window?.end)} · Source: {response.source}</p>
    <EvidenceTimeline title="Observed narrative milestones" events={events} replayKey={result?.queryDefinitions.map((query) => query.snapshotId).join(":")} emptyMessage="No dated narrative milestones are available in the observed snapshots." />
    {result?.topics?.length > 0 && <div className={styles.topicList}>{result.topics.map((topic) => <article className={styles.topicItem} key={topic.id}><div><strong>{topic.label}</strong><small>{topic.terms.join(" · ")}</small></div><span>{topic.tweetCount} posts<br />{topic.authorCount} accounts</span></article>)}</div>}
    <UsageLine text={`${response.providerUsage?.requestCount ?? 0} refresh requests · ${response.providerUsage?.creditsUsed ?? 0} reported credits · ${response.providerUsage?.cacheHits ?? 0} cache hits`} />
    <Limitations items={result?.limitations ?? []} />
  </section>;
}

function AccountResults({ value }: { value: unknown }) {
  const response = record(value) as unknown as AccountResponse;
  const result = response.result;
  const assessment = result?.assessments?.[0];
  const signals: EvidenceSignal[] = (assessment?.signals ?? []).map((signal) => ({
    id: signal.code,
    label: signal.title,
    value: Math.round(signal.strength * 100),
    description: signal.explanation,
    direction: signal.direction === "raises" ? "concerning" : signal.direction === "lowers" ? "supporting" : "context",
  }));
  return <section className={styles.results}>
    <ResultHeader label={`@${response.username ?? "account"}`} status={result?.aggregate?.status} detail={`${response.source} · ${response.totalCreditsUsed} credits · ${response.requestCount} requests`} />
    <p className={styles.summary}>{result?.aggregate?.summary}</p>
    <SignalScoreVisualization title="Account behavior signals" label="Automation likelihood" score={assessment?.score ?? null} status={assessment?.label} signals={signals} replayKey={response.fetchedAt} emptyMessage="The available profile and activity sample does not support a score." />
    <div className={styles.metricStrip}><Metric label="Likelihood label" value={assessment?.label ?? "unclear"} /><Metric label="Confidence" value={assessment ? score(assessment.confidence, true) : "—"} /><Metric label="Recent posts" value={assessment?.dataCoverage?.activityPosts ?? "—"} /><Metric label="Observed signal groups" value={assessment?.dataCoverage?.observedCategories ?? "—"} /></div>
    {(result?.assessments?.[0]?.signals ?? []).map((signal) => <article className={styles.signalItem} key={signal.code}><span className={`${styles.signalDot} ${signal.direction === "raises" ? styles.signalWarm : signal.direction === "lowers" ? styles.signalCool : ""}`} /><div><strong>{signal.title}</strong><p>{signal.explanation}</p><small>{signal.category} · {signal.direction} · {signal.observed ? "observed" : "not observed"}</small></div></article>)}
    <Limitations items={result?.assessments?.[0]?.limitations ?? result?.limitations ?? []} />
  </section>;
}

function CoordinationResults({ value }: { value: unknown }) {
  const result = record(value) as unknown as Phase5Result;
  const narrative = result.narrative;
  const signals: EvidenceSignal[] = narrative.evidence.map((item) => ({
    id: item.code,
    label: item.title,
    value: Math.round(item.strength * 100),
    description: item.explanation,
    direction: item.direction === "supports_broad_trend" ? "supporting" : item.direction === "supports_coordination" ? "concerning" : "context",
  }));
  return <section className={styles.results}>
    <ResultHeader label="Coordination vs. broad trend" status={narrative.status} detail={`${narrative.sample.tweetCount} posts · ${narrative.sample.uniqueAuthorCount} authors · confidence ${score(narrative.confidence, true)}`} />
    <div className={styles.metricStrip}><Metric label="Broad trend signals" value={score(narrative.broadTrendScore)} /><Metric label="Coordinated amplification" value={score(narrative.coordinatedAmplificationScore)} /><Metric label="Network accounts" value={result.graph.nodes.length} /><Metric label="Evidence links" value={result.graph.edges.length} /></div>
    <SignalScoreVisualization title="Observed coordination signals" label="Coordination score" score={narrative.coordinatedAmplificationScore} status={narrative.status} signals={signals} replayKey={result.source.capturedAt} emptyMessage="No coordination score or evidence signals are available for this sample." />
    <div className={styles.coordinationMap}><CoordinationMap graph={result.graph} narrativeStatus={narrative.status} postBoostStatus={result.postBoost.status} /></div>
    <div className={styles.resultList}>{result.graph.clusters.slice(0, 8).map((cluster) => <article className={styles.resultItem} key={cluster.id}><div className={styles.itemTop}><strong>Cluster · {cluster.memberAccountIds.length} accounts</strong><span>Score {score(cluster.score)} · density {score(cluster.density, true)}</span></div><p>{cluster.summary}</p><EvidenceList items={cluster.signals} /></article>)}</div>
    <Limitations items={result.limitations} />
  </section>;
}

function BoostResults({ value }: { value: unknown }) {
  const result = record(value) as unknown as Phase5Result;
  const assessment = result.postBoost;
  const signals: EvidenceSignal[] = Object.entries(assessment.factorScores).map(([label, value]) => ({
    id: label,
    label: label.replaceAll(/([A-Z])/g, " $1").replaceAll("_", " "),
    value,
    description: value === null ? "Not available in this sample." : undefined,
    direction: label === "independentResponses" ? "supporting" : "context",
  }));
  const evidenceSignals: EvidenceSignal[] = assessment.evidence.map((item) => ({ id: item.code, label: item.title, value: Math.round(item.strength * 100), description: item.explanation, direction: item.direction === "supports_boost" ? "concerning" : "context" }));
  return <section className={styles.results}>
    <ResultHeader label="Post boost assessment" status={assessment.status} detail={`Overall score ${score(assessment.score)} · confidence ${score(assessment.confidence, true)}`} />
    <SignalScoreVisualization title="Post boost factors" label="Boost signal score" score={assessment.score} status={assessment.status} signals={signals} replayKey={result.source.capturedAt} emptyMessage="No factor scores are available for this sample." />
    <div className={styles.metricStrip}><Metric label="Participant surfaces" value={Object.values(assessment.observed.participantCounts).reduce((sum, item) => sum + item, 0)} /><Metric label="Metric snapshots" value={assessment.observed.snapshotCount} /><Metric label="Velocity data" value={assessment.observed.velocityAvailable ? "Available" : "Unavailable"} /></div>
    <SignalScoreVisualization title="Evidence behind the assessment" label="Observed signal strength" score={null} signals={evidenceSignals} replayKey={result.source.capturedAt} emptyMessage="No explanatory evidence signals were returned." />
    <EvidenceList items={assessment.evidence} />
    <Limitations items={assessment.limitations} />
  </section>;
}

function DeepfakeResults({ value }: { value: unknown }) {
  const data = record(value);
  const run = data.deepfake ? data as unknown as MediaAssessmentRun : null;
  const assessment = (run?.deepfake ?? value) as DeepfakeAssessment;
  const processing = run?.processing ?? assessment.processing;
  const signals: EvidenceSignal[] = [
    { id: "deepfake", label: "Deepfake model", value: assessment.models.deepfake.score === null ? null : assessment.models.deepfake.score * 100, description: assessment.models.deepfake.status.replaceAll("_", " "), direction: "context" },
    { id: "ai-generated", label: "AI-generated model", value: assessment.models.aiGenerated.score === null ? null : assessment.models.aiGenerated.score * 100, description: assessment.models.aiGenerated.status.replaceAll("_", " "), direction: "context" },
  ];
  return <section className={styles.results}>
    <ResultHeader label={`Photo ${assessment.mediaIndex + 1} · manipulation signals`} status={assessment.status} detail={`Provider ${assessment.provider ?? "unavailable"} · ${assessment.operations ?? "unknown"} operations · ${assessment.cacheHit ? "cached" : "fresh"}`} />
    <SignalScoreVisualization title="Media model outputs" label="Deepfake signal" score={assessment.models.deepfake.score === null ? null : assessment.models.deepfake.score * 100} status={assessment.status} signals={signals} replayKey={assessment.fetchedAt ?? assessment.mediaKey ?? assessment.mediaIndex} emptyMessage="The selected image has no available model scores." />
    <div className={styles.metricStrip}><Metric label="Model set" value={assessment.modelSet.length ? assessment.modelSet.join(" · ") : "—"} /><Metric label="Image type" value={processing.mimeType ?? "unknown"} /><Metric label="Operations" value={assessment.operations ?? "Not reported"} /><Metric label="Cache" value={assessment.cacheHit ? "Hit" : "Miss"} /></div>
    <Limitations items={assessment.limitations} />
  </section>;
}

function ImageReuseResults({ value }: { value: unknown }) {
  const data = record(value);
  const run = data.imageReuse ? data as unknown as MediaAssessmentRun : null;
  const assessment = (run?.imageReuse ?? value) as ImageReuseAssessment;
  const sources: EvidenceSource[] = assessment.matches.map((match) => ({
    id: match.id,
    label: match.title ?? match.domain,
    url: match.pageUrl,
    publisher: match.domain,
    faviconUrl: "/api/favicons?domain=" + encodeURIComponent(match.domain),
  }));
  return <section className={styles.results}>
    <ResultHeader label={`Photo ${assessment.mediaIndex + 1} · reverse image search`} status={assessment.status} detail={`${assessment.searches ?? 0} searches · ${assessment.matches.length} matches · ${assessment.cacheHit ? "cached" : "fresh"}`} />
    <p className={styles.summary}>{assessment.coverageNote}</p>
    <EvidenceSourceFlow title="Indexed source matches" description="Each step links to a returned source page." sources={sources} replayKey={assessment.fetchedAt ?? assessment.searchId ?? assessment.mediaIndex} emptyMessage="No indexed source pages were returned." />
    {assessment.matches.length ? <div className={styles.resultList}>{assessment.matches.map((match) => <article className={styles.matchItem} key={match.id}>
      {match.thumbnailUrl && <img src={match.thumbnailUrl} alt="Matched image thumbnail" />}
      <div><span className={styles.matchDomain}>{match.domain} · {match.matchKind.replaceAll("_", " ")}</span><a href={match.pageUrl} target="_blank" rel="noreferrer"><strong>{match.title ?? match.domain}</strong></a><small>{match.source ?? "Source unavailable"} · {match.providerDateLabel ?? "Date not provided"}</small></div>
    </article>)}</div> : <EmptyResult text="No indexed matches were returned. This does not prove that the image is original." />}
    <Limitations items={assessment.limitations} />
  </section>;
}

function Metric({ label, value }: { label: string; value: unknown }) {
  return <div className={styles.metric}><span>{label}</span><strong>{typeof value === "string" || typeof value === "number" ? value : "—"}</strong></div>;
}

function EvidenceList({ items }: { items: Array<{ code: string; title: string; explanation: string; direction: string }> }) {
  return <div className={styles.evidenceList}>{items.slice(0, 6).map((item) => <div className={styles.evidenceItem} key={item.code}><strong>{item.title}</strong><span>{item.direction.replaceAll("_", " ")}</span><p>{item.explanation}</p></div>)}</div>;
}

function UsageLine({ text }: { text: string }) {
  return <p className={styles.usageLine}>{text}</p>;
}

function Limitations({ items }: { items: string[] }) {
  return items.length ? <details className={styles.limitations}><summary>Coverage and limitations ({items.length})</summary><ul>{items.map((item) => <li key={item}>{item.replaceAll("_", " ")}</li>)}</ul></details> : null;
}

function EmptyResult({ text }: { text: string }) {
  return <div className={styles.emptyResult}>{text}</div>;
}
