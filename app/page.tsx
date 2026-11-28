"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import styles from "./page.module.css";
import type { NarrativeEvolutionResult } from "../lib/contracts/narrative-evolution.ts";
import type { MediaAssessmentRun, MediaDescriptor } from "../lib/contracts/media-assessment.ts";
import type { Phase5Result } from "../lib/contracts/phase5-coordination.ts";
import type { AccountBehaviorResult } from "../lib/contracts/account-behavior.ts";
import type { ReportHistorySummary } from "../lib/contracts/reports.ts";
import InvestigationDashboard from "../components/investigation/InvestigationDashboard.tsx";
import CoordinationMap from "../components/investigation/CoordinationMap.tsx";
import WorkspaceNavigation from "../components/navigation/WorkspaceNavigation.tsx";
import { rememberActiveReport } from "../lib/client/active-report.ts";

type Claim = {
  id: string;
  text: string;
  sourceTweetId: string;
  checkability: "checkable" | "not_checkable" | "ambiguous";
  status: string;
  confidence: number;
  explanation: string;
  evidenceIds: string[];
  limitations: string[];
};

type ClaimEvidence = {
  id: string;
  claimId: string;
  url: string;
  domain: string;
  title: string | null;
  publisher: string | null;
  publishedAt: string | null;
  retrievedAt: string;
  relation: "supports" | "contradicts" | "context" | "not_relevant";
  excerpt: string;
  sourceType: string;
  provenance: Record<string, unknown>;
};

type ClaimRun = {
  status: string;
  postId: string | null;
  claims: Claim[];
  evidence: ClaimEvidence[];
  providerUsage: {
    provider: string;
    requestCount: number;
    creditsUsed: number | null;
    documentedCreditsPerRequest: number | null;
    requestAudits: Array<{ cacheHit: boolean; creditsUsed: number | null; endpoint: string }>;
  };
  limitations: string[];
};

type IngestionResult = {
  reportId: string;
  inputType: "post" | "profile";
  status: string;
  sourceMeta?: { creditsUsed?: number | null; cacheKey?: string };
  coverage?: { post?: boolean; analyzedRelatedTweetCount?: number };
  limitations?: string[];
};

type ReportPayload = {
  id: string;
  inputUrl: string;
  canonicalUrl: string;
  inputType: "post" | "profile";
  status: string;
  overallStatus: string | null;
  sourceProvider: string;
  sourceMeta: Record<string, unknown>;
  coverage: Record<string, unknown>;
  creditsUsed: number;
  limitations: string[];
  analysisResults: unknown[];
  accounts: unknown[];
  evidenceItems: unknown[];
  events: unknown[];
  media?: MediaDescriptor[];
};

type AccountCheckRun = {
  source: string;
  username: string;
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  result: AccountBehaviorResult;
};

type ApiError = { error?: string; message?: string; maximumDocumentedCreditsPerRequest?: number };

type NarrativeRun = {
  source: "cache" | "refresh";
  result: NarrativeEvolutionResult;
  providerUsage: {
    requestCount: number;
    cacheHits: number;
    creditsUsed: number | null;
    requests: Array<{
      query: string;
      queryType: "Latest" | "Top" | "Media";
      count: number;
      cacheHit: boolean;
      creditsUsed: number | null;
    }>;
  };
};

async function readJson<T>(response: Response): Promise<T> {
  const value = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = value as ApiError;
    throw new Error(error.message ?? error.error ?? `request_failed_${response.status}`);
  }
  return value as T;
}

function formatDate(value: string | null): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function formatTimestamp(value: string | null): string {
  if (!value) return "Timestamp unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Timestamp unavailable" : date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function statusClass(status: string): string {
  if (status.includes("supported")) return styles.statusPositive;
  if (status.includes("contradicted")) return styles.statusNegative;
  if (status.includes("mixed")) return styles.statusMixed;
  if (status.includes("unverified") || status.includes("insufficient")) return styles.statusMuted;
  return styles.statusNeutral;
}

function getFeaturePayload<T>(report: ReportPayload | null, featureName: string): T | null {
  if (!report) return null;
  const row = report.analysisResults.find((value) => {
    if (!value || typeof value !== "object") return false;
    const entry = value as Record<string, unknown>;
    return entry.feature_name === featureName || entry.featureName === featureName;
  }) as Record<string, unknown> | undefined;
  return (row?.visual_payload ?? row?.visualPayload ?? null) as T | null;
}

function featureRow(report: ReportPayload | null, featureName: string): Record<string, unknown> | null {
  if (!report) return null;
  const row = report.analysisResults.find((value) => {
    if (!value || typeof value !== "object") return false;
    const entry = value as Record<string, unknown>;
    return entry.feature_name === featureName || entry.featureName === featureName;
  });
  return row && typeof row === "object" ? row as Record<string, unknown> : null;
}

function savedPhase5(report: ReportPayload | null): Phase5Result | null {
  if (!report) return null;
  const coordinationRow = featureRow(report, "coordination");
  const boostRow = featureRow(report, "post_boost");
  const coordination = (coordinationRow?.visual_payload ?? coordinationRow?.visualPayload) as Record<string, unknown> | undefined;
  const boost = (boostRow?.visual_payload ?? boostRow?.visualPayload) as Record<string, unknown> | undefined;
  if (!coordination?.narrative || !coordination.graph || !boost?.postBoost) return null;
  return {
    version: 2,
    inputType: report.inputType,
    focalPostId: typeof coordination.focalPostId === "string" ? coordination.focalPostId : null,
    narrative: coordination.narrative as Phase5Result["narrative"],
    postBoost: boost.postBoost as Phase5Result["postBoost"],
    graph: coordination.graph as Phase5Result["graph"],
    coverage: coordination.coverage as Phase5Result["coverage"],
    source: coordination.source as Phase5Result["source"],
    limitations: Array.isArray(coordination.limitations) ? coordination.limitations as string[] : [],
  };
}

export default function HomePage() {
  const [postUrl, setPostUrl] = useState("");
  const [reportId, setReportId] = useState<string | null>(null);
  const [reportData, setReportData] = useState<ReportPayload | null>(null);
  const [ingestion, setIngestion] = useState<IngestionResult | null>(null);
  const [claimRun, setClaimRun] = useState<ClaimRun | null>(null);
  const [narrativeRun, setNarrativeRun] = useState<NarrativeRun | null>(null);
  const [mediaItems, setMediaItems] = useState<MediaDescriptor[]>([]);
  const [mediaRuns, setMediaRuns] = useState<Record<number, MediaAssessmentRun>>({});
  const [phase5Run, setPhase5Run] = useState<Phase5Result | null>(null);
  const [accountRun, setAccountRun] = useState<AccountCheckRun | null>(null);
  const [history, setHistory] = useState<ReportHistorySummary[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [accountUsername, setAccountUsername] = useState("");
  const [narrativeQuery, setNarrativeQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queryDrafts, setQueryDrafts] = useState<Record<string, string>>({});
  const [relationDrafts, setRelationDrafts] = useState<Record<string, ClaimEvidence["relation"]>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [serviceState, setServiceState] = useState<"checking" | "ready" | "missing">("checking");

  useEffect(() => {
    let active = true;
    void fetch("/api/health", { cache: "no-store" })
      .then((response) => {
        if (active) setServiceState(response.ok ? "ready" : "missing");
      })
      .catch(() => {
        if (active) setServiceState("missing");
      });
    return () => { active = false; };
  }, []);

  const claims = claimRun?.claims ?? [];
  const checkableCount = useMemo(() => claims.filter((claim) => claim.checkability === "checkable").length, [claims]);
  const narrativeTimeline = useMemo(() => {
    if (!narrativeRun) return [];
    const milestones = narrativeRun.result.milestones.map((milestone) => ({
      id: `milestone:${milestone.id}`,
      kind: "Milestone" as const,
      observedAt: milestone.observedAt,
      title: milestone.title,
      description: milestone.description,
      tweetIds: milestone.tweetIds,
      detail: milestone.sourceDomains.length ? `Sources: ${milestone.sourceDomains.join(", ")}` : null,
    }));
    const topics = narrativeRun.result.topics.map((topic) => ({
      id: `topic:${topic.id}`,
      kind: "Topic" as const,
      observedAt: topic.firstObservedAt,
      title: topic.label,
      description: `${topic.tweetCount} posts across ${topic.authorCount} accounts. Last observed ${formatTimestamp(topic.lastObservedAt)}.`,
      tweetIds: topic.representativeTweetIds,
      detail: topic.terms.length ? `Terms: ${topic.terms.join(", ")}` : null,
    }));
    return [...milestones, ...topics].sort((left, right) => {
      if (!left.observedAt) return right.observedAt ? 1 : left.title.localeCompare(right.title);
      if (!right.observedAt) return -1;
      return left.observedAt.localeCompare(right.observedAt);
    });
  }, [narrativeRun]);

  async function loadReport(id: string): Promise<ReportPayload> {
    const response = await fetch(`/api/reports/${id}`, { cache: "no-store" });
    const payload = await readJson<ReportPayload & ApiError>(response);
    setReportData(payload);
    setMediaItems(payload.media ?? []);
    return payload;
  }

  async function refreshHistory() {
    const response = await fetch("/api/reports?limit=30", { cache: "no-store" });
    const payload = await readJson<{ data: ReportHistorySummary[] } & ApiError>(response);
    setHistory(payload.data);
  }

  async function openSavedReport(id: string) {
    setBusy("history");
    setError(null);
    setNotice(null);
    setReportId(id);
    setClaimRun(null);
    setNarrativeRun(null);
    setMediaRuns({});
    setPhase5Run(null);
    setAccountRun(null);
    try {
      const report = await loadReport(id);
      rememberActiveReport({ reportId: id, url: report.canonicalUrl, inputType: report.inputType });
      setIngestion({ reportId: id, inputType: report.inputType, status: report.status, sourceMeta: { creditsUsed: report.creditsUsed, cacheKey: typeof report.sourceMeta.cacheKey === "string" ? report.sourceMeta.cacheKey : undefined } });
      const savedClaim = getFeaturePayload<ClaimRun>(report, "claim_verification");
      if (savedClaim) setClaimRun(savedClaim);
      const savedNarrative = getFeaturePayload<{ result?: NarrativeEvolutionResult; providerUsage?: NarrativeRun["providerUsage"]; source?: "cache" | "refresh" }>(report, "narrative_evolution");
      if (savedNarrative?.result) setNarrativeRun({ result: savedNarrative.result, providerUsage: savedNarrative.providerUsage ?? { requestCount: 0, cacheHits: 0, creditsUsed: 0, requests: [] }, source: savedNarrative.source ?? "cache" });
      setPhase5Run(savedPhase5(report));
      setHistoryOpen(false);
      setNotice("Saved report loaded. No provider request was made.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "saved_report_load_failed");
    } finally {
      setBusy(null);
    }
  }

  async function analyzePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (serviceState !== "ready") {
      setError("Post ingestion is not configured. Check the production storage settings before retrying.");
      return;
    }
    setBusy("analyze");
    setError(null);
    setNotice(null);
    setClaimRun(null);
    setNarrativeRun(null);
    setNarrativeQuery("");
    setMediaItems([]);
    setMediaRuns({});
    setReportData(null);
    setPhase5Run(null);
    setAccountRun(null);
    setIngestion(null);
    setReportId(null);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: postUrl }),
      });
      const result = await readJson<IngestionResult & ApiError>(response);
      setIngestion(result);
      setReportId(result.reportId);
      rememberActiveReport({ reportId: result.reportId, url: postUrl, inputType: result.inputType });
      try {
        const submitted = new URL(postUrl);
        const firstPathSegment = submitted.pathname.split("/").filter(Boolean)[0];
        if (firstPathSegment && !/^\d+$/.test(firstPathSegment)) setAccountUsername(firstPathSegment.replace(/^@/, ""));
      } catch { /* The ingestion route returns a field-safe invalid URL error. */ }
      let loadedReport: ReportPayload | null = null;
      try { loadedReport = await loadReport(result.reportId); }
      catch { setNotice("Collection completed, but saved report details could not be loaded."); }
      if (result.inputType === "profile") {
        setNotice("Profile report is ready. Run account behavior analysis when you want provider-backed account data.");
        return;
      }
      const [claimOutcome, phase5Outcome] = await Promise.allSettled([
        extractClaims(result.reportId),
        fetch(`/api/reports/${result.reportId}/phase5`, { method: "POST" }).then((response) => readJson<{ result: Phase5Result } & ApiError>(response)),
      ]);
      if (phase5Outcome.status === "fulfilled") setPhase5Run(phase5Outcome.value.result);
      if (claimOutcome.status === "rejected") setError("claim_extraction_failed");
      if (phase5Outcome.status === "rejected") setNotice("Trend and amplification panels are unavailable for this report.");
      if (loadedReport) await loadReport(result.reportId).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "analysis_failed");
    } finally {
      setBusy(null);
    }
  }

  async function extractClaims(id = reportId) {
    if (!id) return;
    setBusy("extract");
    setError(null);
    try {
      const response = await fetch(`/api/reports/${id}/claims/extract`, { method: "POST" });
      const payload = await readJson<{ result: ClaimRun } & ApiError>(response);
      setClaimRun(payload.result);
      setRelationDrafts(Object.fromEntries(payload.result.evidence.map((item) => [item.id, item.relation])));
      setNotice(null);
      await loadReport(id).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "claim_extraction_failed");
    } finally {
      setBusy(null);
    }
  }

  async function searchClaim(claim: Claim) {
    if (!reportId || claim.checkability !== "checkable") return;
    setBusy(`search:${claim.id}`);
    setError(null);
    setNotice(null);
    try {
      const query = queryDrafts[claim.id]?.trim();
      const response = await fetch(`/api/reports/${reportId}/claims/${encodeURIComponent(claim.id)}/search`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(query ? { query, count: 10 } : { count: 10 }),
      });
      const payload = await readJson<{ result: ClaimRun; requestCreditGuard?: { documentedCreditsPerRequest: number; maxCreditsPerRequest: number } } & ApiError>(response);
      setClaimRun(payload.result);
      setRelationDrafts(Object.fromEntries(payload.result.evidence.map((item) => [item.id, item.relation])));
      const latestAudit = payload.result.providerUsage.requestAudits.at(-1);
      const used = latestAudit?.creditsUsed;
      setNotice(latestAudit?.cacheHit ? "Search results loaded from cache. New credits used: 0." : `Source search complete. Actual ScrapeBadger usage: ${used ?? "unknown"} credits; documented charge: ${payload.result.providerUsage.documentedCreditsPerRequest ?? 5}.`);
      await loadReport(reportId).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "claim_search_failed");
    } finally {
      setBusy(null);
    }
  }

  async function saveReview(claim: Claim) {
    if (!reportId) return;
    const evidenceRelations = claimRun?.evidence
      .filter((item) => item.claimId === claim.id)
      .map((item) => ({ evidenceId: item.id, relation: relationDrafts[item.id] ?? item.relation })) ?? [];
    setBusy(`review:${claim.id}`);
    setError(null);
    try {
      const response = await fetch(`/api/reports/${reportId}/claims/${encodeURIComponent(claim.id)}/evaluate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ evidenceRelations }),
      });
      const payload = await readJson<{ result: ClaimRun } & ApiError>(response);
      setClaimRun(payload.result);
      setRelationDrafts(Object.fromEntries(payload.result.evidence.map((item) => [item.id, item.relation])));
      setNotice("Evidence review saved.");
      await loadReport(reportId).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "claim_review_failed");
    } finally {
      setBusy(null);
    }
  }

  async function analyzeNarrative(action: "cached_analysis" | "refresh") {
    if (!reportId) return;
    const query = narrativeQuery.trim();
    if (action === "refresh" && !query) {
      setError("Enter one narrative query before searching ScrapeBadger.");
      return;
    }
    setBusy(action === "refresh" ? "narrative-refresh" : "narrative-cache");
    setError(null);
    setNotice(null);
    try {
      const body = action === "cached_analysis"
        ? { action }
        : { action, queries: [{ query, queryType: "Latest" as const, count: 20 }] };
      const response = await fetch(`/api/reports/${reportId}/narrative-evolution`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await readJson<NarrativeRun & ApiError>(response);
      setNarrativeRun(payload);
      await loadReport(reportId).catch(() => undefined);
      if (action === "cached_analysis") {
        setNotice("Saved-data analysis complete. This action makes no ScrapeBadger request and uses no paid search.");
      } else {
        const freshRequests = payload.providerUsage.requests.filter((request) => !request.cacheHit);
        const actualUsage = freshRequests.length === 0
          ? "0 new credits (saved snapshot reused)"
          : freshRequests.every((request) => request.creditsUsed !== null)
            ? `${freshRequests.reduce((sum, request) => sum + (request.creditsUsed ?? 0), 0)} credits`
            : "not reported by provider";
        setNotice(`ScrapeBadger refresh complete. Actual usage: ${actualUsage}.`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "narrative_analysis_failed");
    } finally {
      setBusy(null);
    }
  }

  async function analyzeMedia(mediaIndex: number, action: "cached" | "refresh") {
    if (!reportId) return;
    setBusy(`media:${mediaIndex}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/reports/${reportId}/media/analyze`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, mediaIndex }),
      });
      const run = await readJson<MediaAssessmentRun & ApiError>(response);
      setMediaRuns((current) => ({ ...current, [mediaIndex]: run }));
      await loadReport(reportId).catch(() => undefined);
      if (action === "cached") {
        setNotice("Saved media results loaded. No provider requests were made.");
      } else {
        const serp = run.providerUsage.serpapi;
        const sight = run.providerUsage.sightengine;
        const serpText = serp.cacheHit ? "saved result, 0 new searches" : serp.requests ? `${serp.requests} request, ${serp.searches ?? "unknown"} search unit(s)` : "no request";
        const sightText = sight.cacheHit ? "saved result, 0 new operations" : sight.requests ? `${sight.requests} request, ${sight.operations ?? "unknown"} operations` : "no request";
        setNotice(`Provider usage: SerpApi ${serpText}; Sightengine ${sightText}. ScrapeBadger credits: 0.`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "media_analysis_failed");
    } finally {
      setBusy(null);
    }
  }

  async function analyzeAccount(username: string, refresh = false) {
    const normalized = username.trim().replace(/^@/, "");
    if (!normalized) {
      setError("Enter an account username.");
      return;
    }
    setBusy("account");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/accounts/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: normalized, refresh, maxItems: 10 }),
      });
      const result = await readJson<AccountCheckRun & ApiError>(response);
      setAccountRun(result);
      setNotice(result.source === "cache" || result.source === "local_cache"
        ? "Saved account assessment loaded. New provider usage: 0."
        : `Account assessment complete. Actual ScrapeBadger usage: ${result.totalCreditsUsed} credits across ${result.requestCount} requests.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "account_analysis_failed");
    } finally {
      setBusy(null);
    }
  }

  async function showHistory() {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next) {
      try { await refreshHistory(); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "report_history_failed"); }
    }
  }

  return (
    <main className={styles.appShell}>
      <header className={styles.topBar}>
        <a className={styles.brand} href="/" aria-label="X Integrity Investigation home">
          <span className={styles.brandMark} aria-hidden="true">XI</span>
          <span>X Integrity</span>
        </a>
        <div className={styles.topBarActions}>
          <span className={styles.topBarMeta}>LIVE INVESTIGATION</span>
          <button className={styles.historyButton} type="button" onClick={() => void showHistory()} aria-expanded={historyOpen}>
            {historyOpen ? "Close history" : "Report history"}
          </button>
        </div>
      </header>

      <WorkspaceNavigation />

      {historyOpen && (
        <div className={styles.historyBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setHistoryOpen(false); }}>
          <aside className={styles.historyDrawer} aria-label="Saved reports">
            <div className={styles.historyHeading}>
              <div><p className={styles.eyebrow}>SESSION ARCHIVE</p><h2>Saved investigations</h2></div>
              <button className={styles.historyClose} type="button" onClick={() => setHistoryOpen(false)} aria-label="Close report history">×</button>
            </div>
            {history.length ? <ul className={styles.historyList}>{history.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => void openSavedReport(item.id)} disabled={busy !== null}>
                  <span className={styles.historyType}>{item.inputType === "post" ? "POST" : "PROFILE"}</span>
                  <strong>{item.canonicalUrl}</strong>
                  <span>{statusLabel(item.status)} · {item.creditsUsed} collection credits</span>
                  <time dateTime={item.createdAt}>{formatTimestamp(item.createdAt)}</time>
                </button>
              </li>
            ))}</ul> : <div className={styles.historyEmpty}>No saved reports are available in this browser session.</div>}
          </aside>
        </div>
      )}

      <section className={styles.workspace}>
        <div className={styles.pageHeading}>
          <div>
            <p className={styles.eyebrow}>PUBLIC X INVESTIGATION</p>
            <h1>Investigation workspace</h1>
          </div>
          {reportId && <span className={styles.reportRef}>Report {reportId.slice(0, 8)}</span>}
        </div>

        <form className={styles.inputRow} onSubmit={analyzePost}>
          <label className={styles.urlField}>
            <span>X post URL</span>
            <input
              type="url"
              required
              maxLength={2048}
              value={postUrl}
              onChange={(event) => setPostUrl(event.target.value)}
              placeholder="https://x.com/account/status/…"
              aria-describedby="provider-cost-note"
            />
          </label>
          <button className={styles.primaryButton} type="submit" disabled={busy !== null || !postUrl.trim() || serviceState !== "ready"}>
            {busy === "analyze" ? "Analyzing…" : serviceState === "checking" ? "Checking setup…" : "Analyze post"}
          </button>
        </form>
        <div className={styles.costNote} id="provider-cost-note">
          Post lookup may use ScrapeBadger. Claim source search is separate and costs 5 credits when uncached.
        </div>

        {serviceState === "missing" && <div className={styles.alertError} role="alert">Post analysis is currently unavailable because production report storage is missing Supabase settings. Add the project URL, anon key, and service-role key in Vercel, then redeploy.</div>}

        {error && <div className={styles.alertError} role="alert">{error.replaceAll("_", " ")}</div>}
        {notice && <div className={styles.alertNotice} role="status">{notice}</div>}

        {ingestion && (
          <section className={styles.reportStrip} aria-label="Post lookup status">
            <div>
              <span className={styles.stripLabel}>INPUT</span>
              <strong>{ingestion.inputType === "post" ? "Post" : "Profile"}</strong>
            </div>
            <div>
              <span className={styles.stripLabel}>COLLECTION</span>
              <strong>{statusLabel(ingestion.status)}</strong>
            </div>
            <div>
              <span className={styles.stripLabel}>LOOKUP CREDITS</span>
              <strong>{ingestion.sourceMeta?.creditsUsed ?? "Unknown"}</strong>
            </div>
            <div>
              <span className={styles.stripLabel}>POST ID</span>
              <strong>{claimRun?.postId ?? "—"}</strong>
            </div>
          </section>
        )}

        {reportData && (
          <>
            <section className={styles.accountRunPanel} aria-labelledby="account-run-title">
                <div>
                  <p className={styles.eyebrow}>PHASE 4 · ACCOUNT BEHAVIOR</p>
                  <h2 id="account-run-title">Account assessment</h2>
                  <p>One profile lookup and one recent-post lookup may run when no saved assessment exists. Actual usage is reported after the request.</p>
                </div>
                <div className={styles.accountRunControls}>
                  <label><span>Username</span><input value={accountUsername} maxLength={15} onChange={(event) => setAccountUsername(event.target.value.replace(/^@/, ""))} placeholder="account" /></label>
                  <button className={styles.primaryButton} type="button" disabled={busy !== null || !accountUsername.trim()} onClick={() => void analyzeAccount(accountUsername)}>{busy === "account" ? "Checking…" : "Check account"}</button>
                  {accountRun && <button className={styles.quietButton} type="button" disabled={busy !== null} onClick={() => void analyzeAccount(accountUsername, true)}>Refresh data</button>}
                </div>
                {accountRun && <div className={styles.accountUsage}>{accountRun.result.analyzedAccountCount} accounts · {accountRun.result.assessments.length} assessments · {accountRun.totalCreditsUsed} actual ScrapeBadger credits · {accountRun.requestCount} requests · {statusLabel(accountRun.result.aggregate.status)}</div>}
            </section>
            <InvestigationDashboard
              report={reportData}
              claimRun={claimRun}
              narrativeRun={narrativeRun}
              phase5Run={phase5Run}
              accountRun={accountRun?.result}
              mediaRuns={mediaRuns}
              coordinationMap={phase5Run ? <CoordinationMap graph={phase5Run.graph} narrativeStatus={phase5Run.narrative.status} postBoostStatus={phase5Run.postBoost.status} /> : undefined}
            />
          </>
        )}

        {reportId && (
          <section className={styles.narrativeSection} aria-labelledby="narrative-heading">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>PHASE 6</p>
                <h2 id="narrative-heading">Narrative evolution</h2>
              </div>
              {narrativeRun && <span className={styles.reportRef}>{statusLabel(narrativeRun.result.status)}</span>}
            </div>
            <div className={styles.narrativeControls}>
              <label className={styles.narrativeQuery}>
                <span>One narrative search query</span>
                <input
                  value={narrativeQuery}
                  maxLength={500}
                  onChange={(event) => setNarrativeQuery(event.target.value)}
                  placeholder="Enter a phrase, event, or topic"
                  aria-describedby="narrative-refresh-disclosure"
                />
              </label>
              <div className={styles.narrativeButtons}>
                <button className={styles.quietButton} type="button" onClick={() => void analyzeNarrative("cached_analysis")} disabled={busy !== null}>
                  {busy === "narrative-cache" ? "Analyzing saved data…" : "Analyze saved data"}
                </button>
                <button className={styles.narrativeSearchButton} type="button" onClick={() => void analyzeNarrative("refresh")} disabled={busy !== null || !narrativeQuery.trim()}>
                  {busy === "narrative-refresh" ? "Searching…" : "Refresh from ScrapeBadger"}
                </button>
              </div>
            </div>
            <p className={styles.narrativeDisclosure} id="narrative-refresh-disclosure">
              Saved-data analysis makes no paid request. Refresh checks for a saved matching search; if none is available, it sends one explicit ScrapeBadger Latest search for 20 results. Actual usage is shown after it completes.
            </p>

            {narrativeRun && (
              <>
                <div className={styles.narrativeStats}>
                  <span>{narrativeRun.result.sample.tweetCount} posts</span>
                  <span>{narrativeRun.result.sample.authorCount} accounts</span>
                  <span>{narrativeRun.result.sample.snapshotCount} snapshots</span>
                  <span>{narrativeRun.providerUsage.requestCount} new searches</span>
                  <span>{narrativeRun.providerUsage.creditsUsed === null ? "Credits unknown" : `${narrativeRun.providerUsage.creditsUsed} actual credits`}</span>
                </div>
                {narrativeRun.providerUsage.requests.map((request, index) => (
                  <div className={styles.narrativeUsage} key={`${request.query}-${index}`}>
                    <span>Query: {request.query} · {request.queryType} · {request.count} results</span>
                    <strong>{request.cacheHit ? "Saved snapshot · 0 new credits" : `Actual credits: ${request.creditsUsed ?? "not reported"}`}</strong>
                  </div>
                ))}
                {narrativeRun.result.limitations.length > 0 && (
                  <div className={styles.narrativeLimitations} aria-label="Narrative analysis limitations">
                    <strong>Limitations</strong>
                    {narrativeRun.result.limitations.map((limitation) => <span key={limitation}>{statusLabel(limitation)}</span>)}
                  </div>
                )}
                {narrativeTimeline.length > 0 ? (
                  <ol className={styles.narrativeTimeline} aria-label="Narrative topics and milestones">
                    {narrativeTimeline.map((item) => (
                      <li className={styles.narrativeTimelineItem} key={item.id}>
                        <div className={styles.narrativeTime}>{formatTimestamp(item.observedAt)}</div>
                        <div className={styles.narrativeEntry}>
                          <span className={styles.narrativeKind}>{item.kind}</span>
                          <h3>{item.title}</h3>
                          <p>{item.description}</p>
                          {item.detail && <p className={styles.narrativeDetail}>{item.detail}</p>}
                          {item.tweetIds.length > 0 && <p className={styles.narrativeTweetIds}>Post IDs: {item.tweetIds.join(", ")}</p>}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className={styles.narrativeEmpty}>No topics or milestones are supported by the available snapshots.</div>
                )}
              </>
            )}
          </section>
        )}

        {reportId && ingestion?.inputType === "post" && (
          <section className={styles.mediaSection} aria-labelledby="media-heading">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>PHASE 8</p>
                <h2 id="media-heading">Image assessment</h2>
              </div>
            </div>
            <p className={styles.mediaDisclosure}>
              Select a photo before analysis. Refresh may make up to one SerpApi Google Lens search and one Sightengine request; Sightengine reports its actual operations afterward. This feature makes no ScrapeBadger request.
            </p>
            {mediaItems.length === 0 ? (
              <div className={styles.narrativeEmpty}>No media was found in the cached post.</div>
            ) : (
              <div className={styles.mediaList}>
                {mediaItems.map((media) => {
                  const run = mediaRuns[media.mediaIndex];
                  const refreshing = busy === `media:${media.mediaIndex}:refresh`;
                  const cachedLoading = busy === `media:${media.mediaIndex}:cached`;
                  const imageSource = media.previewImageUrl ?? media.url;
                  return (
                    <article className={styles.mediaItem} key={`${media.mediaIndex}:${media.mediaKey ?? "unknown"}`}>
                      <div className={styles.mediaPreview}>
                        {imageSource && media.type === "photo" ? (
                          <img src={imageSource} alt={media.altText || `Post photo ${media.mediaIndex + 1}`} />
                        ) : (
                          <span>{statusLabel(media.type)} media</span>
                        )}
                      </div>
                      <div className={styles.mediaMain}>
                        <div className={styles.mediaHeading}>
                          <div>
                            <span className={styles.narrativeKind}>{statusLabel(media.type).toUpperCase()} {String(media.mediaIndex + 1).padStart(2, "0")}</span>
                            <h3>{media.altText || `Post media ${media.mediaIndex + 1}`}</h3>
                          </div>
                          <span className={styles.mediaDimensions}>{media.width && media.height ? `${media.width} × ${media.height}` : statusLabel(media.type)}</span>
                        </div>
                        {media.type === "photo" && media.url ? (
                          <div className={styles.mediaActions}>
                            <button className={styles.quietButton} type="button" onClick={() => void analyzeMedia(media.mediaIndex, "cached")} disabled={busy !== null}>
                              {cachedLoading ? "Loading saved results…" : "Load saved results"}
                            </button>
                            <button className={styles.mediaRefreshButton} type="button" onClick={() => void analyzeMedia(media.mediaIndex, "refresh")} disabled={busy !== null}>
                              {refreshing ? "Analyzing…" : "Refresh providers"}
                            </button>
                          </div>
                        ) : (
                          <p className={styles.mediaUnsupported}>Photo-only providers; no paid call was made for this item.</p>
                        )}
                        {run && (
                          <div className={styles.mediaResults}>
                            <section className={styles.mediaResultGroup}>
                              <div className={styles.mediaResultHeading}>
                                <h4>AI manipulation assessment</h4>
                                <span>{statusLabel(run.deepfake.status)}</span>
                              </div>
                              <div className={styles.modelScores}>
                                <div><span>Deepfake signal</span><strong>{run.deepfake.models.deepfake.score === null ? "Unavailable" : `${Math.round(run.deepfake.models.deepfake.score * 100)}%`}</strong></div>
                                <div><span>AI-generated signal</span><strong>{run.deepfake.models.aiGenerated.score === null ? "Unavailable" : `${Math.round(run.deepfake.models.aiGenerated.score * 100)}%`}</strong></div>
                                <div><span>Sightengine operations</span><strong>{run.deepfake.operations ?? "Unknown"}</strong></div>
                              </div>
                              <p className={styles.mediaCaveat}>These model scores are uncertain signals, not proof that an image is authentic or manipulated.</p>
                            </section>
                            <section className={styles.mediaResultGroup}>
                              <div className={styles.mediaResultHeading}>
                                <h4>Where this image appeared</h4>
                                <span>{statusLabel(run.imageReuse.status)}</span>
                              </div>
                              <p className={styles.mediaCaveat}>{run.imageReuse.coverageNote}</p>
                              {run.imageReuse.matches.length > 0 && (
                                <ul className={styles.mediaMatchList}>
                                  {run.imageReuse.matches.map((match) => (
                                    <li key={match.id}>
                                      {match.thumbnailUrl && <img src={match.thumbnailUrl} alt="" />}
                                      <div>
                                        <span>{statusLabel(match.matchKind)} · {match.domain}</span>
                                        <a href={match.pageUrl} target="_blank" rel="noreferrer">{match.title || match.domain}</a>
                                        <small>{match.providerDateLabel ? `Provider date: ${match.providerDateLabel}` : "Date unavailable"} · {match.dateQuality === "provider_index" ? "provider index date" : "date unknown"}</small>
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </section>
                            {(run.deepfake.limitations.length > 0 || run.imageReuse.limitations.length > 0) && (
                              <div className={styles.mediaLimitations}>
                                {[...new Set([...run.deepfake.limitations, ...run.imageReuse.limitations])].map((item) => <span key={item}>{statusLabel(item)}</span>)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {!claimRun && !busy && !error && (
          <section className={styles.emptyState}>
            <span className={styles.emptyIndex}>01</span>
            <div>
              <h2>Enter a post</h2>
              <p>Post lookup and claim extraction start only after submission.</p>
            </div>
          </section>
        )}

        {busy === "extract" && <div className={styles.loadingLine} role="status">Reading the cached post and extracting claims…</div>}

        {claimRun && (
          <section className={styles.claimSection}>
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>SOURCE {claimRun.postId ?? "UNAVAILABLE"}</p>
                <h2>Extracted claims <span className={styles.count}>{claims.length}</span></h2>
              </div>
              <button className={styles.quietButton} type="button" onClick={() => void extractClaims()} disabled={busy !== null}>
                {busy === "extract" ? "Refreshing…" : "Re-extract"}
              </button>
            </div>

            <div className={styles.runMetadata}>
              <span>{checkableCount} checkable</span>
              <span>{claimRun.providerUsage.requestCount} searches</span>
              <span>{claimRun.providerUsage.creditsUsed ?? "Unknown"} credits used</span>
              <span>{statusLabel(claimRun.status)}</span>
            </div>

            {claimRun.limitations.length > 0 && (
              <div className={styles.limitationLine}>
                {claimRun.limitations.map((item) => <span key={item}>{statusLabel(item)}</span>)}
              </div>
            )}

            {claims.length === 0 ? (
              <div className={styles.noClaims}>No claim candidates were extracted from this post.</div>
            ) : (
              <div className={styles.claimList}>
                {claims.map((claim, index) => {
                  const evidence = claimRun.evidence.filter((item) => item.claimId === claim.id);
                  const searching = busy === `search:${claim.id}`;
                  const reviewing = busy === `review:${claim.id}`;
                  return (
                    <article className={styles.claimCard} key={claim.id}>
                      <div className={styles.claimTopline}>
                        <span className={styles.claimNumber}>CLAIM {String(index + 1).padStart(2, "0")}</span>
                        <span className={`${styles.statusBadge} ${statusClass(claim.status)}`}>{statusLabel(claim.status)}</span>
                      </div>
                      <blockquote className={styles.claimText}>{claim.text}</blockquote>
                      <div className={styles.claimMeta}>
                        <span>{statusLabel(claim.checkability)}</span>
                        <span>Confidence {Math.round(claim.confidence * 100)}%</span>
                        <span>{evidence.length} sources</span>
                      </div>
                      <p className={styles.claimExplanation}>{claim.explanation}</p>

                      {claim.checkability === "checkable" ? (
                        <div className={styles.searchControls}>
                          <label>
                            <span>Search query</span>
                            <input
                              value={queryDrafts[claim.id] ?? claim.text}
                              maxLength={500}
                              onChange={(event) => setQueryDrafts((current) => ({ ...current, [claim.id]: event.target.value }))}
                            />
                          </label>
                          <button className={styles.searchButton} type="button" onClick={() => void searchClaim(claim)} disabled={busy !== null || !(queryDrafts[claim.id] ?? claim.text).trim()}>
                            {searching ? "Searching…" : evidence.length ? "Search again" : "Search sources"}
                            <small>5 credits if uncached</small>
                          </button>
                        </div>
                      ) : (
                        <div className={styles.notCheckable}>No source search available for this sentence.</div>
                      )}

                      {evidence.length > 0 && (
                        <div className={styles.evidenceBlock}>
                          <div className={styles.evidenceHeading}>
                            <h3>Sources</h3>
                            <span>Search results are context until reviewed</span>
                          </div>
                          <div className={styles.evidenceList}>
                            {evidence.map((item) => (
                              <div className={styles.evidenceItem} key={item.id}>
                                <div className={styles.evidenceCopy}>
                                  <div className={styles.sourceMeta}>
                                    <span>{item.publisher ?? item.domain}</span>
                                    <span>{formatDate(item.publishedAt)}</span>
                                  </div>
                                  <a href={item.url} target="_blank" rel="noreferrer" className={styles.sourceLink}>
                                    {item.title || item.domain}
                                    <span aria-hidden="true"> ↗</span>
                                  </a>
                                  <p>{item.excerpt || "No snippet was returned."}</p>
                                </div>
                                <label className={styles.relationSelect}>
                                  <span>Evidence relation</span>
                                  <select
                                    value={relationDrafts[item.id] ?? item.relation}
                                    onChange={(event) => setRelationDrafts((current) => ({ ...current, [item.id]: event.target.value as ClaimEvidence["relation"] }))}
                                  >
                                    <option value="context">Context only</option>
                                    <option value="supports">Supports</option>
                                    <option value="contradicts">Contradicts</option>
                                    <option value="not_relevant">Not relevant</option>
                                  </select>
                                </label>
                              </div>
                            ))}
                          </div>
                          <div className={styles.reviewFooter}>
                            <span>Review the source before assigning a relation</span>
                            <button className={styles.reviewButton} type="button" onClick={() => void saveReview(claim)} disabled={busy !== null || evidence.length === 0}>
                              {reviewing ? "Saving…" : "Save review"}
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </section>
      <footer className={styles.footer}>
        <span>Evidence is limited to collected public sources.</span>
        <span>ScrapeBadger: maximum 99 observed credits per request.</span>
      </footer>
    </main>
  );
}
