"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import type { AccountBehaviorAssessment, AccountBehaviorGraph, AccountBehaviorResult } from "../../lib/contracts/account-behavior.ts";
import type { NormalizedAccount, NormalizedTweet } from "../../lib/contracts/source.ts";
import { clearFeatureResultSnapshot, readFeatureResultSnapshot, saveFeatureResultSnapshot, validateFeatureResult } from "../../lib/client/feature-result-session.ts";
import AccountSemanticGraph from "./AccountSemanticGraph.tsx";
import styles from "./AccountBehaviorWorkspace.module.css";

type AccountResponse = {
  source: string;
  cacheKey?: string;
  username: string;
  providerAccountId?: string | null;
  profile?: NormalizedAccount;
  tweets?: NormalizedTweet[];
  result: AccountBehaviorResult;
  graph?: AccountBehaviorGraph | null;
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  expiresAt?: string;
};

type AccountHistoryItem = {
  cacheKey: string;
  username: string;
  providerAccountId?: string | null;
  sourceProvider: string;
  assessmentResult: AccountBehaviorResult;
  profile?: NormalizedAccount | null;
  graph?: AccountBehaviorGraph | null;
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  expiresAt: string;
};

type SharedAccountSummary = { id: string; inputUrl: string; status: string; savedAt: string };

type ApiError = { error?: string; message?: string };
const AUTOMATION_THRESHOLD = 60;

async function requestJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = body as ApiError;
    throw new Error(error.message ?? error.error ?? `request_failed_${response.status}`);
  }
  return body as T;
}

function date(value: string | null | undefined, options?: Intl.DateTimeFormatOptions): string {
  if (!value) return "Unavailable";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Unavailable";
  return parsed.toLocaleDateString(undefined, options ?? { month: "short", day: "numeric", year: "numeric" });
}

function dateTime(value: string | null | undefined): string {
  if (!value) return "Unavailable";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Unavailable";
  return parsed.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function number(value: number | null | undefined): string {
  return value == null ? "—" : new Intl.NumberFormat().format(value);
}

function label(value: string | null | undefined): string {
  return value ? value.replaceAll("_", " ") : "Unclear";
}

function initial(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1]![0] : "");
}

function profileFromHistory(item: AccountHistoryItem): NormalizedAccount {
  return {
    providerId: item.providerAccountId ?? item.username,
    username: item.username,
    displayName: item.username,
    description: null,
    profileImageUrl: null,
    profileBannerUrl: null,
    createdAt: null,
    followersCount: null,
    followingCount: null,
    tweetCount: null,
    listedCount: null,
    verified: null,
    verifiedType: null,
    blueVerified: null,
    protected: null,
    sourceRole: "author",
  };
}

export default function AccountBehaviorWorkspace() {
  const [accountName, setAccountName] = useState("");
  const [history, setHistory] = useState<AccountHistoryItem[]>([]);
  const [sharedHistory, setSharedHistory] = useState<SharedAccountSummary[]>([]);
  const [response, setResponse] = useState<AccountResponse | null>(null);
  const [sharedReadOnly, setSharedReadOnly] = useState(false);
  const [busy, setBusy] = useState<"check" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const saved = readFeatureResultSnapshot("account-behavior");
    const savedResult = saved ? validateFeatureResult("account-behavior", saved.result) : null;
    if (saved && savedResult) {
      setAccountName(saved.input);
      setResponse(savedResult as AccountResponse);
      setNotice("Last account assessment restored from this browser tab.");
    } else if (saved) {
      clearFeatureResultSnapshot("account-behavior");
    }
    void fetch("/api/accounts/history?limit=20", { cache: "no-store" })
      .then((result) => requestJson<{ data?: AccountHistoryItem[] }>(result))
      .then((payload) => setHistory(Array.isArray(payload.data) ? payload.data : []))
      .catch(() => undefined);
    void fetch("/api/shared-results?feature=account-behavior&limit=12", { cache: "no-store" })
      .then((result) => requestJson<{ data?: SharedAccountSummary[] }>(result))
      .then((payload) => setSharedHistory(Array.isArray(payload.data) ? payload.data : []))
      .catch(() => setSharedHistory([]));
  }, []);

  const profile = response?.profile ?? null;
  const result = response?.result;
  const assessment = result?.assessments?.[0];
  const isElevated = assessment?.score != null && assessment.score >= AUTOMATION_THRESHOLD;
  const highSignalCount = result?.highLikelihoodCount ?? 0;
  const signalGroups = assessment?.dataCoverage?.observedCategories ?? 0;
  const tweets = response?.tweets ?? [];
  const recentTweets = useMemo(() => tweets.filter((tweet) => tweet.createdAt).slice(0, 5), [tweets]);

  async function run(event?: FormEvent, refresh = false) {
    event?.preventDefault();
    const username = accountName.trim().replace(/^@/, "");
    if (!username) return;
    setBusy(refresh ? "refresh" : "check");
    setError(null);
    setNotice(null);
    try {
      const payload = await requestJson<AccountResponse & ApiError>(await fetch("/api/accounts/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, refresh, maxItems: 10 }),
      }));
      setResponse(payload);
      setAccountName(payload.username);
      setSharedReadOnly(false);
      saveFeatureResultSnapshot("account-behavior", {
        input: payload.username,
        reportId: null,
        savedAt: new Date().toISOString(),
        result: payload,
      });
      setNotice(payload.source === "cache" || payload.source === "local_cache" || payload.source === "session_history"
        ? "Saved assessment loaded. No provider request was made."
        : `Analysis complete · ${payload.requestCount} provider requests · ${payload.totalCreditsUsed} reported credits.`);
      void fetch("/api/accounts/history?limit=20", { cache: "no-store" }).then((result) => requestJson<{ data?: AccountHistoryItem[] }>(result)).then((data) => setHistory(Array.isArray(data.data) ? data.data : [])).catch(() => undefined);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "account_analysis_failed";
      setError(message.replaceAll("_", " "));
    } finally {
      setBusy(null);
    }
  }

  function openHistory(item: AccountHistoryItem) {
    setAccountName(item.username);
    const savedResponse: AccountResponse = {
      source: "session_history",
      username: item.username,
      providerAccountId: item.providerAccountId,
      profile: item.profile ?? profileFromHistory(item),
      tweets: [],
      result: item.assessmentResult,
      graph: item.graph,
      totalCreditsUsed: item.totalCreditsUsed,
      requestCount: item.requestCount,
      fetchedAt: item.fetchedAt,
      expiresAt: item.expiresAt,
    };
    setResponse(savedResponse);
    setSharedReadOnly(false);
    saveFeatureResultSnapshot("account-behavior", {
      input: item.username,
      reportId: null,
      savedAt: new Date().toISOString(),
      result: savedResponse,
    });
    setError(null);
    setNotice("Saved account assessment loaded. Run a fresh check to refresh profile fields.");
  }

  function clearSavedResult() {
    if (sharedReadOnly) {
      setResponse(null);
      setSharedReadOnly(false);
      setNotice("Shared result hidden. The global saved copy is unchanged.");
      return;
    }
    clearFeatureResultSnapshot("account-behavior");
    setResponse(null);
    setError(null);
    setNotice("Last account assessment cleared from this browser tab.");
  }

  async function showSharedResult(item: SharedAccountSummary) {
    setBusy("check");
    setError(null);
    setNotice(null);
    try {
      const payload = await requestJson<{ data?: { result?: unknown } }>(await fetch(`/api/shared-results?feature=account-behavior&id=${encodeURIComponent(item.id)}`, { cache: "no-store" }));
      const restored = payload.data?.result ? validateFeatureResult("account-behavior", payload.data.result) : null;
      if (!restored) throw new Error("shared_result_unavailable");
      const sharedAccount = restored as AccountResponse;
      setAccountName(sharedAccount.username);
      setResponse(sharedAccount);
      setSharedReadOnly(true);
      setNotice("Shared account result loaded. No provider request was made.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Shared account result is unavailable.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={styles.workspace}>
      <div className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>PHASE 04 · ACCOUNT INTELLIGENCE</p>
          <h1>Account behavior</h1>
          <p className={styles.intro}>Map public profile and activity signals into a semantic distance graph. The graph changes state when the automation likelihood crosses the review threshold.</p>
        </div>
        <div className={styles.heroSignal}><span className={styles.heroSignalDot} /><span><strong>Signal model online</strong><small>Threshold set to {AUTOMATION_THRESHOLD}/100</small></span></div>
      </div>

      <section className={styles.inputCard} aria-labelledby="account-check-title">
        <div className={styles.inputCopy}><span className={styles.sectionKicker}>RUN AN ASSESSMENT</span><h2 id="account-check-title">Inspect an X account</h2><p>Use a public username. Cache-first checks stay quick; source refreshes may take a little longer while profile and recent posts are collected.</p></div>
        <form className={styles.form} onSubmit={(event) => void run(event)}>
          <label className={styles.field}><span>Username</span><div className={styles.inputShell}><span>@</span><input value={accountName} maxLength={15} onChange={(event) => setAccountName(event.target.value.replace(/^@/, ""))} placeholder="account_name" autoComplete="off" /></div></label>
          <button className={styles.primaryButton} type="submit" disabled={!accountName.trim() || busy !== null}>{busy === "check" ? <><span className={styles.spinner} /> Checking signals</> : "Check account"}</button>
          <button className={styles.secondaryButton} type="button" disabled={!accountName.trim() || busy !== null} onClick={() => void run(undefined, true)}>{busy === "refresh" ? <><span className={styles.spinner} /> Refreshing source</> : "Refresh source"}</button>
        </form>
        {busy && <div className={styles.progress} role="status" aria-live="polite"><div className={styles.progressIcon}><span /></div><div><strong>{busy === "refresh" ? "Refreshing public account data" : "Building semantic account profile"}</strong><small>Collecting profile, recent activity, and signal evidence. This can take a moment.</small></div><div className={styles.progressBar}><span /></div></div>}
        {error && <div className={styles.alertError} role="alert">{error}</div>}
        {notice && !busy && <div className={styles.alertNotice} role="status">{notice}</div>}
      </section>

      {history.length > 0 && (
        <section className={styles.history} aria-labelledby="history-title"><div className={styles.historyHead}><div><span className={styles.sectionKicker}>RECENTLY REVIEWED</span><h2 id="history-title">Saved account checks</h2></div><span>{history.length} in this session</span></div><div className={styles.historyRail}>{history.slice(0, 6).map((item) => <button type="button" className={styles.historyItem} key={item.cacheKey} onClick={() => openHistory(item)}><span className={styles.historyAvatar}>{initial(item.username)}</span><span><strong>@{item.username}</strong><small>{dateTime(item.fetchedAt)}</small></span><span className={styles.historyScore}>{item.assessmentResult.assessments?.[0]?.score == null ? "—" : Math.round(item.assessmentResult.assessments[0].score)}</span></button>)}</div></section>
      )}

      <section className={styles.history} aria-labelledby="shared-account-history-title">
        <div className={styles.historyHead}><div><span className={styles.sectionKicker}>SHARED PUBLIC HISTORY</span><h2 id="shared-account-history-title">Account results for everyone</h2></div><span>{sharedHistory.length} saved</span></div>
        {sharedHistory.length ? <div className={styles.historyRail}>{sharedHistory.map((item) => <button type="button" className={styles.historyItem} key={item.id} onClick={() => void showSharedResult(item)} disabled={busy !== null}>
          <span className={styles.historyAvatar}>{initial(item.inputUrl.split("/").filter(Boolean).pop() ?? "account")}</span>
          <span><strong>{item.inputUrl}</strong><small>{dateTime(item.savedAt)} · {item.status.replaceAll("_", " ")}</small></span>
          <span className={styles.historyScore}>Show</span>
        </button>)}</div> : <p className={styles.sharedHistoryEmpty}>No account assessment has been shared yet. The first saved check will appear here for everyone.</p>}
      </section>

      {!response && !busy && <div className={styles.empty}><div className={styles.emptyOrb}>◌</div><div><strong>Enter an account to begin</strong><span>The semantic graph will appear here with profile context, creation date, and observed behavior signals.</span></div></div>}

      {response && result && (
        <section className={styles.results} data-state={isElevated ? "elevated" : "normal"}>
          <div className={styles.resultHeader}><div><span className={styles.sectionKicker}>ACCOUNT SNAPSHOT · {sharedReadOnly ? "shared result" : response.source.replaceAll("_", " ")}</span><h2>@{response.username}</h2><p>{result.aggregate.summary}</p></div><div className={`${styles.verdict} ${isElevated ? styles.verdictAlert : styles.verdictNormal}`}><span>{assessment?.score == null ? "INSUFFICIENT DATA" : isElevated ? "BOT SIGNAL" : "HUMAN BASELINE"}</span><strong>{assessment?.score == null ? "—" : `${Math.round(assessment.score)} / 100`}</strong><small>{label(assessment?.label)}</small><button className={styles.clearResultButton} type="button" onClick={clearSavedResult} disabled={busy !== null}>{sharedReadOnly ? "Hide shared result" : "Clear saved result"}</button></div></div>
          <div className={styles.metricStrip}><div><span>Profile created</span><strong>{date(profile?.createdAt)}</strong></div><div><span>Observed posts</span><strong>{number(assessment?.dataCoverage.activityPosts)}</strong></div><div><span>Signal groups</span><strong>{signalGroups} / 5</strong></div><div><span>High-likelihood accounts</span><strong>{highSignalCount} / {result.analyzedAccountCount}</strong></div></div>
          <div className={styles.bodyGrid}><div className={styles.graphColumn}><AccountSemanticGraph assessment={assessment} profile={profile} graph={response.graph} threshold={AUTOMATION_THRESHOLD} /></div><aside className={styles.profileCard}><div className={styles.profileTop}>{profile?.profileImageUrl ? <img src={profile.profileImageUrl} alt="" /> : <span className={styles.profileAvatar}>{initial(profile?.displayName ?? response.username)}</span>}<div><strong>{profile?.displayName || response.username}</strong><span>@{response.username}</span></div></div><p className={styles.bio}>{profile?.description || "No public profile description was returned."}</p><dl className={styles.profileFacts}><div><dt>Created</dt><dd>{date(profile?.createdAt, { month: "short", day: "numeric", year: "numeric" })}</dd></div><div><dt>Followers</dt><dd>{number(profile?.followersCount)}</dd></div><div><dt>Following</dt><dd>{number(profile?.followingCount)}</dd></div><div><dt>Posts</dt><dd>{number(profile?.tweetCount)}</dd></div><div><dt>Verified</dt><dd>{profile?.verified || profile?.blueVerified ? "Yes" : profile?.verified === false || profile?.blueVerified === false ? "No" : "Unknown"}</dd></div></dl><div className={styles.coverage}><div><span>Confidence</span><strong>{assessment ? `${Math.round(assessment.confidence * 100)}%` : "—"}</strong></div><div className={styles.coverageTrack}><span style={{ width: `${Math.round((assessment?.confidence ?? 0) * 100)}%` }} /></div></div><p className={styles.profileMeta}>Fetched {dateTime(response.fetchedAt)} · {response.totalCreditsUsed} credits · {response.requestCount} requests</p></aside></div>
          {recentTweets.length > 0 && <section className={styles.activity}><div className={styles.activityHead}><div><span className={styles.sectionKicker}>ACTIVITY SAMPLE</span><h3>Recent public posts</h3></div><span>{recentTweets.length} sampled</span></div><div className={styles.tweetGrid}>{recentTweets.map((tweet) => <article className={styles.tweet} key={tweet.providerId}><p>{tweet.text || "Empty post text"}</p><time>{dateTime(tweet.createdAt)}</time><div><span>{number(tweet.metrics.reposts)} reposts</span><span>{number(tweet.metrics.favorites)} likes</span></div></article>)}</div></section>}
          {(result.limitations.length > 0 || (assessment?.limitations.length ?? 0) > 0) && <details className={styles.limitations}><summary>Data limitations and review notes</summary><ul>{[...new Set([...(result.limitations ?? []), ...(assessment?.limitations ?? [])])].map((item) => <li key={item}>{item.replaceAll("_", " ")}</li>)}</ul></details>}
        </section>
      )}
    </section>
  );
}
