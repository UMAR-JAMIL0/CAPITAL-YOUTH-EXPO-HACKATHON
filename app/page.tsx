"use client";

import { FormEvent, useMemo, useState } from "react";
import styles from "./page.module.css";
import type { NarrativeEvolutionResult } from "../lib/contracts/narrative-evolution.ts";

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

type ApiError = { error?: string; maximumDocumentedCreditsPerRequest?: number };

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
    throw new Error(error.error ?? `request_failed_${response.status}`);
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

export default function HomePage() {
  const [postUrl, setPostUrl] = useState("");
  const [reportId, setReportId] = useState<string | null>(null);
  const [ingestion, setIngestion] = useState<IngestionResult | null>(null);
  const [claimRun, setClaimRun] = useState<ClaimRun | null>(null);
  const [narrativeRun, setNarrativeRun] = useState<NarrativeRun | null>(null);
  const [narrativeQuery, setNarrativeQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queryDrafts, setQueryDrafts] = useState<Record<string, string>>({});
  const [relationDrafts, setRelationDrafts] = useState<Record<string, ClaimEvidence["relation"]>>({});
  const [notice, setNotice] = useState<string | null>(null);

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

  async function analyzePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("analyze");
    setError(null);
    setNotice(null);
    setClaimRun(null);
    setNarrativeRun(null);
    setNarrativeQuery("");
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
      if (result.inputType !== "post") {
        setNotice("Claim review requires a post URL.");
        return;
      }
      await extractClaims(result.reportId);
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

  return (
    <main className={styles.appShell}>
      <header className={styles.topBar}>
        <a className={styles.brand} href="/" aria-label="X Integrity Investigation home">
          <span className={styles.brandMark} aria-hidden="true">XI</span>
          <span>X Integrity</span>
        </a>
        <span className={styles.topBarMeta}>INVESTIGATION</span>
      </header>

      <section className={styles.workspace}>
        <div className={styles.pageHeading}>
          <div>
            <p className={styles.eyebrow}>PUBLIC POST INVESTIGATION</p>
            <h1>Claim evidence</h1>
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
          <button className={styles.primaryButton} type="submit" disabled={busy !== null || !postUrl.trim()}>
            {busy === "analyze" ? "Analyzing…" : "Analyze post"}
          </button>
        </form>
        <div className={styles.costNote} id="provider-cost-note">
          Post lookup may use ScrapeBadger. Claim source search is separate and costs 5 credits when uncached.
        </div>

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
