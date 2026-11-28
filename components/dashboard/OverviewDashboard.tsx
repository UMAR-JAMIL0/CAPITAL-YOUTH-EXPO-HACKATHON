"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { ReportHistorySummary } from "../../lib/contracts/reports.ts";
import type { Phase5Result } from "../../lib/contracts/phase5-coordination.ts";
import { forgetActiveReport, readActiveReport, rememberActiveReport, type ActiveReport } from "../../lib/client/active-report.ts";
import { FEATURE_CATALOG, type FeatureSlug } from "../../lib/features/catalog.ts";
import ConsoleShell from "../console/ConsoleShell.tsx";
import ActivityTimeline from "../console/ActivityTimeline.tsx";
import CoordinationMap from "../investigation/CoordinationMap.tsx";
import { EvidenceTimeline, type EvidenceEvent } from "../visualizations/AnimatedVisualization.tsx";
import TrendsPanel from "./TrendsPanel.tsx";
import styles from "./OverviewDashboard.module.css";

type FeatureRow = Record<string, unknown>;
type EventRow = Record<string, unknown>;

type ReportPayload = {
  id: string;
  inputUrl: string;
  canonicalUrl: string;
  inputType: "post" | "profile";
  status: string;
  creditsUsed: number;
  coverage: Record<string, unknown>;
  sourceMeta: Record<string, unknown>;
  analysisResults: FeatureRow[];
  accounts: unknown[];
  media: unknown[];
  events: EventRow[];
};

type IngestionPayload = {
  reportId: string;
  inputType: "post" | "profile";
  status: string;
  canonicalUrl?: string;
  sourceMeta?: { creditsUsed?: number | null; cacheKey?: string };
  coverage?: Record<string, unknown>;
  limitations?: string[];
  paidCallsMade?: number;
};

type ApiError = { error?: string; message?: string };

const FEATURE_DETAILS: Record<FeatureSlug, { description: string; mark: string }> = {
  "claim-verification": { description: "Check factual claims against linked sources and review evidence relations.", mark: "CV" },
  "narrative-evolution": { description: "Trace topics and milestones across collected snapshots.", mark: "NE" },
  "account-behavior": { description: "Assess automation likelihood from profile and activity signals.", mark: "AB" },
  coordination: { description: "Compare broad-trend evidence with coordinated amplification signals.", mark: "CA" },
  "post-boost": { description: "Inspect timing, concentration, templating, and amplification factors.", mark: "PB" },
  deepfake: { description: "Review Sightengine manipulation and AI-generation model signals.", mark: "DF" },
  "image-reuse": { description: "Search indexed visual matches and inspect source pages.", mark: "IR" },
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function featureName(row: FeatureRow): string {
  return String(row.feature_name ?? row.featureName ?? "");
}

function featurePayload(report: ReportPayload | null, name: string): Record<string, unknown> {
  const row = report?.analysisResults.find((item) => featureName(item) === name);
  return object(row?.visual_payload ?? row?.visualPayload);
}

async function readJson<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = payload as ApiError;
    throw new Error(error.message ?? error.error ?? "request_failed_" + response.status);
  }
  return payload as T;
}

function cleanError(message: string): string {
  if (message.includes("invalid_environment") || message.includes("SUPABASE")) {
    return "The analysis service is not configured. Check the server runtime setup.";
  }
  return message.replaceAll("_", " ");
}

function savedPhase5(report: ReportPayload | null): Phase5Result | null {
  const coordination = featurePayload(report, "coordination");
  const boost = featurePayload(report, "post_boost");
  if (!coordination.narrative || !coordination.graph || !boost.postBoost) return null;
  return {
    version: 2,
    inputType: report?.inputType ?? "post",
    focalPostId: typeof coordination.focalPostId === "string" ? coordination.focalPostId : null,
    narrative: coordination.narrative as Phase5Result["narrative"],
    postBoost: boost.postBoost as Phase5Result["postBoost"],
    graph: coordination.graph as Phase5Result["graph"],
    coverage: coordination.coverage as Phase5Result["coverage"],
    source: coordination.source as Phase5Result["source"],
    limitations: Array.isArray(coordination.limitations) ? coordination.limitations as string[] : [],
  };
}

function metricsFor(report: ReportPayload | null) {
  if (!report) return [];
  const completed = report.analysisResults.filter((row) => row.status === "completed").length;
  const sampled = asNumber(report.coverage.analyzedAccountCount) ?? report.accounts.length;
  return [
    { label: "Collection credits", value: String(report.creditsUsed), note: report.status.replaceAll("_", " "), tone: "gold" },
    { label: "Accounts sampled", value: String(sampled), note: "In collected post sample", tone: "sage" },
    { label: "Features ready", value: completed + " / 7", note: "Saved to this report", tone: "gold" },
    { label: "Media items", value: String(report.media.length), note: "Attached to source", tone: "sage" },
  ];
}

function timelineFor(report: ReportPayload | null) {
  if (!report?.events?.length) return [];
  const events = report.events
    .filter((event) => {
      const timestamp = event.created_at ?? event.createdAt;
      return typeof timestamp === "string" && Number.isFinite(new Date(timestamp).getTime());
    })
    .sort((left, right) => new Date(String(left.created_at ?? left.createdAt)).getTime() - new Date(String(right.created_at ?? right.createdAt)).getTime())
    .slice(-24);
  return events.map((event) => {
    const eventType = String(event.event_type ?? event.eventType ?? "event");
    const timestamp = event.created_at ?? event.createdAt;
    return {
      time: new Date(String(timestamp)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
      values: {
        collection: eventType.startsWith("ingestion_") ? 1 : 0,
        analysis: eventType.startsWith("analysis_") || eventType.includes("claim") || eventType.includes("media") ? 1 : 0,
      },
    };
  });
}

function reportEventsFor(report: ReportPayload | null): EvidenceEvent[] {
  if (!report?.events?.length) return [];
  return [...report.events]
    .sort((left, right) => new Date(String(left.created_at ?? left.createdAt ?? "")).getTime() - new Date(String(right.created_at ?? right.createdAt ?? "")).getTime())
    .slice(-12)
    .map((eventValue, index) => {
      const event = object(eventValue);
      const eventType = String(event.event_type ?? event.eventType ?? "report_event");
      const payload = object(event.payload);
      const limitations = Array.isArray(payload.limitations) ? payload.limitations.length : 0;
      return {
        id: String(event.id ?? eventType + "-" + index),
        label: eventType.replaceAll("_", " "),
        occurredAt: typeof (event.created_at ?? event.createdAt) === "string" ? String(event.created_at ?? event.createdAt) : null,
        detail: limitations ? `${limitations} limitation(s) recorded` : "Recorded in this report.",
      };
    });
}

function statusFor(report: ReportPayload | null, slug: FeatureSlug): string {
  if (!report) return "not started";
  const names: Record<FeatureSlug, string> = {
    "claim-verification": "claim_verification",
    "narrative-evolution": "narrative_evolution",
    "account-behavior": "account_behavior",
    coordination: "coordination",
    "post-boost": "post_boost",
    deepfake: "deepfake",
    "image-reuse": "image_reuse",
  };
  const row = report.analysisResults.find((item) => featureName(item) === names[slug]);
  return String(row?.status ?? "pending").replaceAll("_", " ");
}

export default function OverviewDashboard() {
  const [postUrl, setPostUrl] = useState("");
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [history, setHistory] = useState<ReportHistorySummary[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [serviceReady, setServiceReady] = useState<boolean | null>(null);
  const [phase5Result, setPhase5Result] = useState<Phase5Result | null>(null);

  const loadReport = useCallback(async (id: string) => {
    const loaded = await readJson<ReportPayload & ApiError>(await fetch("/api/reports/" + id, { cache: "no-store" }));
    setReport(loaded);
    const active = { reportId: loaded.id, url: loaded.canonicalUrl, inputType: loaded.inputType } satisfies ActiveReport;
    setPostUrl(loaded.canonicalUrl);
    rememberActiveReport(active);
    setPhase5Result(savedPhase5(loaded));
    return loaded;
  }, []);

  const refreshHistory = useCallback(async () => {
    const payload = await readJson<{ data: ReportHistorySummary[] } & ApiError>(await fetch("/api/reports?limit=12", { cache: "no-store" }));
    setHistory(payload.data);
    return payload.data;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/health", { cache: "no-store" }).then((response) => {
      if (!cancelled) setServiceReady(response.ok);
    }).catch(() => {
      if (!cancelled) setServiceReady(false);
    });
    const saved = readActiveReport();
    if (saved) {
      void refreshHistory().catch(() => undefined);
      setPostUrl(saved.url);
      void loadReport(saved.reportId).catch(() => {
        if (!cancelled) {
          forgetActiveReport();
          setReport(null);
          setPhase5Result(null);
          setNotice("The previous report is not available in this project. Start a new investigation.");
        }
      });
    } else {
      void refreshHistory().then((reports) => {
        if (!cancelled && reports[0]) {
          void loadReport(reports[0].id).catch(() => {
            if (!cancelled) setNotice("The latest saved report could not be opened. Choose a report from the session archive.");
          });
        }
      }).catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [loadReport, refreshHistory]);

  async function startInvestigation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!postUrl.trim()) return;
    setBusy("analyze");
    setError(null);
    setNotice(null);
    setReport(null);
    setPhase5Result(null);
    try {
      const result = await readJson<IngestionPayload & ApiError>(await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: postUrl.trim() }),
      }));
      const active = { reportId: result.reportId, url: result.canonicalUrl ?? postUrl.trim(), inputType: result.inputType } satisfies ActiveReport;
      rememberActiveReport(active);
      let loaded = await loadReport(result.reportId).catch(() => null);
      if (result.inputType === "post") {
        const [claims, phase5] = await Promise.allSettled([
          fetch("/api/reports/" + result.reportId + "/claims/extract", { method: "POST" }).then((response) => readJson<unknown>(response)),
          fetch("/api/reports/" + result.reportId + "/phase5", { method: "POST" }).then((response) => readJson<{ result: Phase5Result } & ApiError>(response)),
        ]);
        if (phase5.status === "fulfilled") setPhase5Result(phase5.value.result);
        if (claims.status === "rejected" || phase5.status === "rejected") {
          setNotice("Collection completed. Some analysis modules need additional evidence or a provider retry.");
        }
        loaded = await loadReport(result.reportId).catch(() => loaded);
      } else {
        setNotice("Profile saved. Open Account behavior to inspect its activity signals.");
      }
      await refreshHistory().catch(() => undefined);
      if (loaded && result.inputType === "post") {
        setNotice("Report " + loaded.id.slice(0, 8) + " ready · " + loaded.creditsUsed + " collection credits · " + loaded.status.replaceAll("_", " ") + ".");
      }
    } catch (cause) {
      setError(cleanError(cause instanceof Error ? cause.message : "analysis_failed"));
    } finally {
      setBusy(null);
    }
  }

  async function selectHistory(item: ReportHistorySummary) {
    setBusy("history");
    setError(null);
    setNotice(null);
    try {
      await loadReport(item.id);
      setNotice("Saved report loaded. No provider request was made.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "report_load_failed");
    } finally {
      setBusy(null);
    }
  }

  const metrics = useMemo(() => metricsFor(report), [report]);
  const events = useMemo(() => array(report?.events), [report]);
  const timeline = useMemo(() => timelineFor(report), [report]);
  const visualEvents = useMemo(() => reportEventsFor(report), [report]);
  const coordination = phase5Result ?? savedPhase5(report);
  const accountRowCount = asNumber(report?.coverage.analyzedAccountCount) ?? report?.accounts.length ?? 0;

  return (
    <ConsoleShell
      reportHistoryAction={<Link className={styles.historyButton} href="/reports">Report history</Link>}
    >
      <div className={styles.dashboard}>
        <section className={styles.hero} aria-labelledby="overview-title">
          <img className={styles.heroMap} src="/brand/world-map-ivory.jpg" alt="" aria-hidden="true" />
          <div className={styles.heroWash} aria-hidden="true" />
          <div className={styles.heroCopy}>
            <p className={styles.heroEyebrow}><span /> PUBLIC X INTELLIGENCE</p>
            <h1 id="overview-title">BEWARE Intelligence</h1>
            <p className={styles.heroSubhead}>Investigate claims, trace narratives, and surface coordinated activity from public X data.</p>
            <form className={styles.investigationForm} onSubmit={(event) => void startInvestigation(event)}>
              <label className={styles.urlField}>
                <span>Post or profile URL</span>
                <input type="url" required maxLength={2048} value={postUrl} onChange={(event) => setPostUrl(event.target.value)} placeholder="https://x.com/account/status/..." aria-describedby="collection-note" />
              </label>
              <button className={styles.launchButton} type="submit" disabled={busy !== null || !postUrl.trim() || serviceReady === false}>
                {busy === "analyze" ? <><span className={styles.spinner} /> Collecting</> : "Start investigation"}
              </button>
            </form>
            <p className={styles.collectionNote} id="collection-note">
              {serviceReady === false ? "Analysis services are currently unavailable." : "ScrapeBadger collection runs only after you submit a source URL. Saved report actions reuse collected data."}
            </p>
          </div>
          <span className={styles.heroRule} aria-hidden="true" />
        </section>

        {error && <div className={styles.alertError} role="alert">{cleanError(error)}</div>}
        {notice && <div className={styles.alertNotice} role="status">{notice}</div>}

        {report && <section className={styles.metricGrid} aria-label="Active report metrics">
          {metrics.map((metric, index) => <article className={styles.metric + " " + (metric.tone === "gold" ? styles.metricGold : styles.metricSage)} key={metric.label} style={{ "--delay": index * 70 + "ms" } as React.CSSProperties}>
            <div className={styles.metricMark} aria-hidden="true">{String(index + 1).padStart(2, "0")}</div>
            <div className={styles.metricBody}><strong>{metric.value}</strong><span>{metric.label}</span><small>{metric.note}</small></div>
          </article>)}
        </section>}

        <TrendsPanel />

        <section className={styles.analysisGrid} aria-label="Current investigation evidence">
          <article className={styles.panel}>
            <header className={styles.panelHeader}>
              <div><span className={styles.panelIndex}>01</span><div><p>NETWORK INTELLIGENCE</p><h2>{report ? "Coordination map" : "Amplification network"}</h2></div></div>
              {report && <Link className={styles.panelLink} href="/network">Open module <span aria-hidden="true">↗</span></Link>}
            </header>
            <div className={styles.networkPanel}>
              {coordination ? <CoordinationMap graph={coordination.graph} narrativeStatus={coordination.narrative.status} postBoostStatus={coordination.postBoost.status} /> : <div className={styles.panelEmpty}>
                <img src="/brand/globe-network.jpg" alt="" aria-hidden="true" />
                <div><span className={styles.emptyEyebrow}>AWAITING A REPORT</span><strong>Account relationships will appear here</strong><p>Submit a post URL to inspect returned amplification relationships.</p><Link href="/network">Network map <span aria-hidden="true">↗</span></Link></div>
              </div>}
            </div>
          </article>

          <article className={styles.panel}>
            <header className={styles.panelHeader}>
              <div><span className={styles.panelIndex}>02</span><div><p>REPORT EVENTS</p><h2>{report ? "Investigation activity" : "Activity feed"}</h2></div></div>
              {report && <span className={styles.stateBadge + " " + (report.status === "completed" ? styles.stateReady : styles.statePartial)}>{report.status.replaceAll("_", " ")}</span>}
            </header>
            <EvidenceTimeline title="Recorded report events" events={visualEvents} replayKey={report?.id + ":" + visualEvents.map((item) => item.id).join("|")} emptyMessage="No report events have been recorded yet." />
          </article>
        </section>

        <section className={styles.lowerGrid} aria-label="Activity timeline and report status">
          <article className={styles.panel}>
            <header className={styles.panelHeader}>
              <div><span className={styles.panelIndex}>03</span><div><p>OBSERVED WINDOW</p><h2>Activity timeline</h2></div></div>
              {report && <span className={styles.panelMeta}>{events.length} recorded events</span>}
            </header>
            <div className={styles.timelineWrap}>
              <ActivityTimeline
                buckets={timeline}
                series={[
                  { key: "collection", label: "Collection", color: "#829b70", kind: "area" },
                  { key: "analysis", label: "Analysis", color: "#d6a04a", kind: "line" },
                ]}
                accessibleLabel="Collected report events grouped by timestamp"
                emptyMessage="No timestamped events are saved for the active report."
              />
            </div>
          </article>

          <article className={styles.panel}>
            <header className={styles.panelHeader}>
              <div><span className={styles.panelIndex}>04</span><div><p>INVESTIGATION STATUS</p><h2>Current source</h2></div></div>
            </header>
            {report ? <div className={styles.currentReport}>
              <span className={styles.reportType}>{report.inputType} · {report.status.replaceAll("_", " ")}</span>
              <strong>{report.canonicalUrl}</strong>
              <dl><div><dt>Credits</dt><dd>{report.creditsUsed}</dd></div><div><dt>Sampled accounts</dt><dd>{accountRowCount}</dd></div><div><dt>Media</dt><dd>{report.media.length}</dd></div></dl>
              <Link href="/claims">Open report features <span aria-hidden="true">↗</span></Link>
            </div> : <div className={styles.statusEmpty}><span className={styles.emptyEyebrow}>NO ACTIVE REPORT</span><p>Submit a public post or profile URL to begin a session-scoped investigation.</p></div>}
          </article>
        </section>

        <section className={styles.featuresSection} aria-labelledby="feature-grid-title">
          <div className={styles.sectionHeading}><div><p className={styles.sectionEyebrow}>INVESTIGATION TOOLKIT</p><h2 id="feature-grid-title">Feature modules</h2></div><span>{FEATURE_CATALOG.length} modules</span></div>
          <div className={styles.featureGrid}>{FEATURE_CATALOG.map((feature, index) => {
            const details = FEATURE_DETAILS[feature.slug];
            const featureHref = feature.slug === "claim-verification" ? "/claims"
              : feature.slug === "account-behavior" ? "/accounts"
                : feature.slug === "coordination" ? "/network"
                  : feature.slug === "post-boost" ? "/trend-boost"
                    : feature.slug === "narrative-evolution" ? "/narrative"
                      : "/visual-forensics?tool=" + feature.slug;
            return <Link href={featureHref} className={styles.featureCard} key={feature.slug} style={{ "--delay": index * 45 + "ms" } as React.CSSProperties}>
              <span className={styles.featureMark}>{details.mark}</span>
              <span className={styles.featurePhase}>{feature.phase}</span>
              <strong>{feature.title}</strong>
              <p>{details.description}</p>
              <span className={styles.featureStatus}>{statusFor(report, feature.slug)}</span>
              <span className={styles.featureArrow} aria-hidden="true">↗</span>
            </Link>;
          })}</div>
        </section>

        <section className={styles.savedReports} id="saved-reports" aria-labelledby="saved-reports-title">
          <div className={styles.sectionHeading}><div><p className={styles.sectionEyebrow}>SESSION ARCHIVE</p><h2 id="saved-reports-title">Recent investigations</h2></div><button className={styles.textButton} type="button" onClick={() => void refreshHistory()}>Refresh list <span aria-hidden="true">↻</span></button></div>
          {history.length ? <div className={styles.reportTable} role="table" aria-label="Saved reports">
            <div className={styles.tableHeader} role="row"><span>Source</span><span>Type</span><span>Status</span><span>Credits</span><span /></div>
            {history.slice(0, 8).map((item) => <button className={styles.reportRow} type="button" key={item.id} onClick={() => void selectHistory(item)} disabled={busy !== null}>
              <strong>{item.canonicalUrl}</strong><span>{item.inputType}</span><span>{item.status.replaceAll("_", " ")}</span><span>{item.creditsUsed}</span><span aria-hidden="true">↗</span>
            </button>)}
          </div> : <div className={styles.historyEmpty}>No reports are saved in this browser session.</div>}
        </section>
      </div>

    </ConsoleShell>
  );
}
