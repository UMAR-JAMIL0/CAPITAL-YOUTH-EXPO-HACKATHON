"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./TrendsPanel.module.css";

type TrendTopic = {
  name: string;
  query: string | null;
  rank: number | null;
  volume: number | null;
  category: string | null;
  woeid: string | null;
};

type TrendSnapshot = {
  data: TrendTopic[] | null;
  scope: "worldwide";
  fetchedAt: string | null;
  creditsUsed: number | null;
  stale: boolean;
};

type ApiFailure = { error?: string; message?: string };

function captureLabel(value: string | null): string {
  if (!value) return "Capture time unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Capture time unavailable" : `Captured ${date.toLocaleString()}`;
}

function errorLabel(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : "trend_data_unavailable";
  if (message.includes("trend_cache_read_failed") || message.includes("trend_storage_unavailable")) {
    return "Worldwide trend storage is unavailable.";
  }
  return message.replaceAll("_", " ");
}

async function readSnapshot(response: Response): Promise<TrendSnapshot> {
  const payload = await response.json().catch(() => ({})) as Partial<TrendSnapshot> & ApiFailure;
  if (!response.ok) throw new Error(payload.message ?? payload.error ?? "trend_data_unavailable");
  return {
    data: Array.isArray(payload.data) ? payload.data : null,
    scope: "worldwide",
    fetchedAt: typeof payload.fetchedAt === "string" ? payload.fetchedAt : null,
    creditsUsed: typeof payload.creditsUsed === "number" ? payload.creditsUsed : null,
    stale: payload.stale === true,
  };
}

export default function TrendsPanel() {
  const [snapshot, setSnapshot] = useState<TrendSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cacheReady, setCacheReady] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCached = useCallback(async () => {
    setLoading(true);
    setError(null);
    setCacheReady(null);
    try {
      setSnapshot(await readSnapshot(await fetch("/api/trends", { cache: "no-store" })));
      setCacheReady(true);
    }
    catch (cause) {
      setCacheReady(false);
      setError(errorLabel(cause));
    }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadCached(); }, [loadCached]);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      setSnapshot(await readSnapshot(await fetch("/api/trends/refresh", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      })));
    } catch (cause) {
      setError(errorLabel(cause));
    } finally { setRefreshing(false); }
  }

  const topics = snapshot?.data ?? [];

  return (
    <section className={styles.panel} aria-labelledby="worldwide-trends-title">
      <header className={styles.header}>
        <div><p className={styles.eyebrow}>PUBLIC X SIGNALS · WORLDWIDE</p><h2 id="worldwide-trends-title">Trending topics</h2></div>
        <button className={styles.refresh} type="button" onClick={() => void refresh()} disabled={refreshing || loading || cacheReady === false} title={cacheReady === false ? "Trend storage is unavailable; refresh is paused to avoid an uncacheable paid request." : "Refresh from ScrapeBadger; this may use provider credits"}>
          <span className={refreshing ? styles.refreshing : ""} aria-hidden="true">↻</span>{refreshing ? "Fetching" : cacheReady === false ? "Refresh unavailable" : "Refresh trends"}
        </button>
      </header>
      <div className={styles.meta}>
        <span>{captureLabel(snapshot?.fetchedAt ?? null)}</span>
        {snapshot?.stale && <span className={styles.stale}>Cached snapshot is stale</span>}
        {snapshot?.creditsUsed !== null && snapshot?.creditsUsed !== undefined && <span>{snapshot.creditsUsed} reported credits</span>}
      </div>
      {error && <div className={styles.error} role="alert">{error}<button type="button" onClick={() => void loadCached()}>Retry cache read</button></div>}
      {loading && !snapshot ? <div className={styles.state} role="status"><span className={styles.loader} aria-hidden="true" />Loading saved trend data</div> : topics.length ? (
        <ol className={styles.topicList} aria-label="Worldwide trending topics">
          {topics.slice(0, 12).map((topic, index) => <li className={styles.topic} key={`${topic.name}-${topic.rank ?? index}`} style={{ "--delay": `${index * 55}ms` } as React.CSSProperties}>
            <span className={styles.orbit} aria-hidden="true"><i /></span>
            <div className={styles.topicText}><strong>{topic.name}</strong><small>{topic.category ?? topic.query ?? "Returned trend"}</small></div>
            <div className={styles.topicMeta}>{topic.rank !== null && <span>#{topic.rank}</span>}{topic.volume !== null && <small>{topic.volume.toLocaleString()} posts</small>}</div>
          </li>)}
        </ol>
      ) : !loading ? (
        <div className={styles.empty}><span className={styles.emptyVisual} aria-hidden="true"><i /><i /><i /></span><strong>{error ? "Trend snapshot unavailable" : "No saved trend snapshot"}</strong><p>{error ? "The cached snapshot could not be read. Refresh after service is restored." : "Refresh to fetch current worldwide trends. No provider request has been made."}</p></div>
      ) : null}
      <p className={styles.disclaimer}>Trend data is a provider snapshot, not a measure of truth or coordinated activity.</p>
    </section>
  );
}
