"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Claim, ClaimEvidence } from "../../lib/contracts/claim-verification.ts";
import styles from "./ClaimEvidenceGraph.module.css";

export type ClaimGraphBranch = { claim: Claim; evidence: ClaimEvidence[] };

export function buildClaimGraphBranches(claims: Claim[], evidence: ClaimEvidence[]): ClaimGraphBranch[] {
  const byClaim = new Map<string, ClaimEvidence[]>();
  for (const source of evidence) {
    const entries = byClaim.get(source.claimId) ?? [];
    entries.push(source);
    byClaim.set(source.claimId, entries);
  }
  return claims.map((claim) => ({ claim, evidence: byClaim.get(claim.id) ?? [] }));
}

export function claimTone(status: Claim["status"]): "support" | "contradiction" | "mixed" | "neutral" {
  if (status === "supported_by_available_evidence") return "support";
  if (status === "contradicted_by_available_evidence") return "contradiction";
  if (status === "mixed_evidence") return "mixed";
  return "neutral";
}

export function evidenceTone(relation: ClaimEvidence["relation"]): "support" | "contradiction" | "neutral" {
  if (relation === "supports") return "support";
  if (relation === "contradicts") return "contradiction";
  return "neutral";
}

function claimStatusLabel(status: Claim["status"]): string {
  const labels: Record<Claim["status"], string> = {
    supported_by_available_evidence: "Supported by evidence",
    contradicted_by_available_evidence: "Contradicted by evidence",
    mixed_evidence: "Mixed evidence",
    unverified: "Unverified",
    not_checkable: "Not checkable",
    insufficient_sources: "Insufficient sources",
  };
  return labels[status];
}

function relationLabel(relation: ClaimEvidence["relation"]): string {
  if (relation === "supports") return "Supports";
  if (relation === "contradicts") return "Contradicts";
  if (relation === "not_relevant") return "Not relevant";
  return "Context";
}

function safeFaviconUrl(domain: string): string | null {
  const hostname = domain.trim().toLowerCase().replace(/^www\./, "");
  if (!hostname || hostname.length > 253 || !/^[a-z0-9.-]+$/.test(hostname) || !hostname.includes(".")) return null;
  if (hostname.split(".").some((label) => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) return null;
  return "/api/favicons?domain=" + encodeURIComponent(hostname);
}

function domainMark(domain: string): string {
  return domain.replace(/^www\./i, "").trim().slice(0, 1).toUpperCase() || "S";
}

function Favicon({ domain }: { domain: string }) {
  const [failed, setFailed] = useState(false);
  const src = safeFaviconUrl(domain);
  useEffect(() => setFailed(false), [src]);
  return <span className={styles.favicon} aria-hidden="true">{src && !failed ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <span>{domainMark(domain)}</span>}</span>;
}

function sourceDate(value: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function EvidenceNode({ source, index }: { source: ClaimEvidence; index: number }) {
  const tone = evidenceTone(source.relation);
  const published = sourceDate(source.publishedAt);
  return (
    <li className={styles.evidenceItem} data-tone={tone} style={{ "--node-delay": `${index * 90}ms` } as CSSProperties}>
      <span className={styles.evidenceWire} aria-hidden="true" />
      <article className={styles.evidenceNode}>
        <div className={styles.evidenceHeading}>
          <Favicon domain={source.domain} />
          <div className={styles.sourceIdentity}>
            <strong>{source.publisher ?? source.domain}</strong>
            <small>{source.domain}{published ? ` · ${published}` : ""}</small>
          </div>
          <span className={styles.relation} data-tone={tone}>{relationLabel(source.relation)}</span>
        </div>
        <a className={styles.sourceTitle} href={source.url} target="_blank" rel="noreferrer noopener">
          {source.title ?? source.canonicalUrl}
        </a>
        {source.excerpt && <p className={styles.excerpt}>{source.excerpt}</p>}
        <a className={styles.sourceUrl} href={source.url} target="_blank" rel="noreferrer noopener">Open reference <span aria-hidden="true">↗</span></a>
      </article>
    </li>
  );
}

export type ClaimEvidenceGraphProps = {
  tweetText: string;
  postId?: string | null;
  tweetUrl?: string | null;
  claims: Claim[];
  evidence: ClaimEvidence[];
  overallStatus?: string | null;
  replayKey?: string | number;
};

export default function ClaimEvidenceGraph({ tweetText, postId, tweetUrl, claims, evidence, overallStatus, replayKey }: ClaimEvidenceGraphProps) {
  const branches = useMemo(() => buildClaimGraphBranches(claims, evidence), [claims, evidence]);
  const graphKey = JSON.stringify([
    replayKey ?? "",
    tweetText,
    tweetUrl,
    overallStatus,
    branches.map(({ claim }) => [claim.id, claim.text, claim.status, claim.confidence]),
    branches.flatMap((branch) => branch.evidence.map((source) => [source.id, source.relation, source.canonicalUrl, source.title, source.retrievedAt])),
  ]);
  const previousGraphKey = useRef(graphKey);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(branches.map(({ claim }) => claim.id)));
  const [animationKey, setAnimationKey] = useState(0);

  useEffect(() => {
    if (previousGraphKey.current === graphKey) return;
    previousGraphKey.current = graphKey;
    setExpandedIds(new Set(branches.map(({ claim }) => claim.id)));
    setAnimationKey((value) => value + 1);
  }, [graphKey, branches]);

  const allExpanded = branches.length > 0 && branches.every(({ claim }) => expandedIds.has(claim.id));
  const claimCounts = useMemo(() => branches.reduce((counts, branch) => {
    counts[claimTone(branch.claim.status)] += 1;
    return counts;
  }, { support: 0, contradiction: 0, mixed: 0, neutral: 0 }), [branches]);

  function toggleClaim(claimId: string) {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(claimId)) next.delete(claimId);
      else next.add(claimId);
      return next;
    });
  }

  function toggleAll() {
    setExpandedIds(allExpanded ? new Set() : new Set(branches.map(({ claim }) => claim.id)));
  }

  return (
    <section className={styles.graphSection} aria-labelledby="claim-evidence-graph-title">
      <header className={styles.header}>
        <div className={styles.heading}>
          <p className={styles.eyebrow}>SOURCE-TO-EVIDENCE MAP</p>
          <h3 id="claim-evidence-graph-title">Claim verification graph</h3>
          <p>Each branch links a fact stated in the post to the references returned for that fact.</p>
        </div>
        {branches.length > 0 && <div className={styles.headerActions}>
          <button className={styles.replay} type="button" onClick={() => setAnimationKey((value) => value + 1)} aria-label="Replay claim graph animation" title="Replay animation">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16.5 8a6.8 6.8 0 0 0-12.7-1M3.5 3.7v3.6h3.6M3.5 12a6.8 6.8 0 0 0 12.7 1m.3 3.3v-3.6h-3.6" /></svg>
          </button>
          <button className={styles.expandAll} type="button" onClick={toggleAll}>{allExpanded ? "Collapse facts" : "Expand facts"}</button>
        </div>}
      </header>

      <div className={styles.legend} aria-label="Evidence relation legend">
        <span data-tone="support"><i aria-hidden="true" /> Supporting</span>
        <span data-tone="contradiction"><i aria-hidden="true" /> Contradicting</span>
        <span data-tone="neutral"><i aria-hidden="true" /> Context / unresolved</span>
      </div>

      <div className={styles.viewport}>
        <div className={styles.canvas} key={animationKey}>
          <article className={styles.tweetNode}>
            <span className={styles.rootIcon} aria-hidden="true"><span>!</span></span>
            <div className={styles.tweetContent}>
              <span className={styles.rootLabel}>SOURCE TWEET{postId ? ` · ${postId}` : ""}</span>
              <p>{tweetText || "Tweet text is unavailable for this report."}</p>
              {tweetUrl && <a href={tweetUrl} target="_blank" rel="noreferrer noopener">Open original post <span aria-hidden="true">↗</span></a>}
            </div>
            {overallStatus && <span className={styles.overallStatus} data-tone={overallStatus.includes("contradicted") ? "contradiction" : overallStatus.includes("supported") ? "support" : overallStatus.includes("mixed") ? "mixed" : "neutral"}>{overallStatus.replaceAll("_", " ")}</span>}
          </article>

          <div className={styles.rootStem} aria-hidden="true" />

          {branches.length ? (
            <ol className={styles.branches} aria-label={`${branches.length} extracted facts`}>
              {branches.map(({ claim, evidence: sources }, index) => {
                const expanded = expandedIds.has(claim.id);
                const tone = claimTone(claim.status);
                const refsId = `claim-graph-refs-${claim.id.replace(/[^a-z0-9_-]/gi, "-")}`;
                return (
                  <li className={styles.branch} data-tone={tone} key={claim.id} style={{ "--branch-delay": `${index * 100}ms` } as CSSProperties}>
                    <span className={styles.branchWire} aria-hidden="true" />
                    <button className={styles.factNode} data-tone={tone} type="button" aria-expanded={expanded} aria-controls={refsId} onClick={() => toggleClaim(claim.id)}>
                      <span className={styles.factHeader}><small>FACT {String(index + 1).padStart(2, "0")}</small><span className={styles.factStatus}>{claimStatusLabel(claim.status)}</span></span>
                      <strong>{claim.text}</strong>
                      <span className={styles.factMeta}>{sources.length} reference{sources.length === 1 ? "" : "s"} · {Math.round(claim.confidence * 100)}% confidence</span>
                    </button>
                    <span className={styles.sourceStem} aria-hidden="true" />
                    <div className={styles.referenceGroup} id={refsId} hidden={!expanded}>
                      {sources.length ? <ol className={styles.evidenceList} data-tone={tone} aria-label={`References for fact ${index + 1}`}>
                        {sources.map((source, sourceIndex) => <EvidenceNode source={source} index={sourceIndex} key={source.id} />)}
                      </ol> : <p className={styles.noReferences}>No references returned for this fact. It remains unresolved.</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className={styles.noFacts} role="status">
              <span aria-hidden="true">—</span>
              <p>No checkable facts were extracted from this tweet.</p>
            </div>
          )}

          <div className={styles.graphSummary} aria-label="Graph counts">
            <span>{branches.length} fact{branches.length === 1 ? "" : "s"}</span>
            <span>{evidence.filter((item) => branches.some((branch) => branch.claim.id === item.claimId)).length} cited references</span>
            {claimCounts.contradiction > 0 && <span data-tone="contradiction">{claimCounts.contradiction} contradicted</span>}
            {claimCounts.support > 0 && <span data-tone="support">{claimCounts.support} supported</span>}
          </div>
        </div>
      </div>
    </section>
  );
}
