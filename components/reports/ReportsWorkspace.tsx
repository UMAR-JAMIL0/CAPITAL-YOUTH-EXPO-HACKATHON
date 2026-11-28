"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReportHistorySummary } from "../../lib/contracts/reports.ts";
import { rememberActiveReport } from "../../lib/client/active-report.ts";
import styles from "./ReportsWorkspace.module.css";

type ApiFailure = { error?: string; message?: string };

async function readReports(): Promise<ReportHistorySummary[]> {
  const response = await fetch("/api/reports?limit=50", { cache: "no-store" });
  const payload = await response.json().catch(() => ({})) as { data?: ReportHistorySummary[] } & ApiFailure;
  if (!response.ok) throw new Error(payload.message ?? payload.error ?? "report_history_read_failed");
  return Array.isArray(payload.data) ? payload.data : [];
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString();
}

export default function ReportsWorkspace() {
  const router = useRouter();
  const [reports, setReports] = useState<ReportHistorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setReports(await readReports()); }
    catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "report history is unavailable"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function openReport(report: ReportHistorySummary) {
    setOpening(report.id);
    rememberActiveReport({ reportId: report.id, url: report.canonicalUrl, inputType: report.inputType });
    router.push("/dashboard");
  }

  return (
    <section className={styles.workspace}>
      <header className={styles.header}>
        <div><p className={styles.eyebrow}>SESSION ARCHIVE</p><h1>Reports</h1><p>Saved investigations from this browser session.</p></div>
        <div className={styles.actions}><button type="button" onClick={() => void refresh()} disabled={loading}>{loading ? "Refreshing" : "Refresh"}</button><Link href="/dashboard">New investigation</Link></div>
      </header>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {loading && !reports.length ? <p className={styles.state} role="status">Loading saved reports…</p> : reports.length ? (
        <div className={styles.list}>
          {reports.map((report) => <article className={styles.row} key={report.id}>
            <div className={styles.rowMain}><span className={styles.type}>{report.inputType === "post" ? "POST" : "PROFILE"}</span><strong title={report.canonicalUrl}>{report.canonicalUrl}</strong><small>{dateLabel(report.createdAt)}</small></div>
            <div className={styles.rowMeta}><span className={styles.status} data-status={report.status}>{report.status.replaceAll("_", " ")}</span><span>{report.creditsUsed} credits</span></div>
            <button className={styles.openButton} type="button" onClick={() => void openReport(report)} disabled={opening !== null}>{opening === report.id ? "Opening" : "Open report"}</button>
          </article>)}
        </div>
      ) : !loading && !error ? <div className={styles.empty}><span className={styles.emptyIcon} aria-hidden="true">R</span><h2>No saved reports</h2><p>Investigations submitted in this browser session will appear here.</p><Link href="/dashboard">Start an investigation</Link></div> : null}
    </section>
  );
}
