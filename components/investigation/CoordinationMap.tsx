"use client";

import { useMemo, useState } from "react";
import NetworkGraph, { type NetworkGraphCluster, type NetworkGraphData, type NetworkGraphEdge, type NetworkGraphNode } from "./NetworkGraph.tsx";
import styles from "./CoordinationMap.module.css";

type Node = NetworkGraphNode;
type Edge = NetworkGraphEdge;
type Cluster = NetworkGraphCluster;
type Graph = NetworkGraphData;

type Props = {
  graph?: unknown;
  narrativeStatus?: string | null;
  postBoostStatus?: string | null;
};

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function string(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function number(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function normalizeGraph(value: unknown): Graph {
  const root = object(value);
  const rawNodes = Array.isArray(root?.nodes) ? root.nodes : [];
  const rawEdges = Array.isArray(root?.edges) ? root.edges : [];
  const rawClusters = Array.isArray(root?.clusters) ? root.clusters : [];
  const nodes = rawNodes.flatMap((raw): Node[] => {
    const item = object(raw);
    const id = string(item?.providerAccountId, string(item?.id));
    if (!id) return [];
    const score = item?.automationScore;
    return [{
      id,
      username: string(item?.username, id),
      displayName: string(item?.displayName, string(item?.username, id)),
      role: string(item?.role, "related"),
      automationScore: typeof score === "number" && Number.isFinite(score) ? score : null,
      automationLabel: typeof item?.automationLabel === "string" ? item.automationLabel : null,
    }];
  });
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = rawEdges.flatMap((raw): Edge[] => {
    const item = object(raw);
    const source = string(item?.sourceAccountId);
    const target = string(item?.targetAccountId);
    if (!source || !target || !nodeIds.has(source) || !nodeIds.has(target)) return [];
    const signals = Array.isArray(item?.signals) ? item.signals.flatMap((signal) => {
      const entry = object(signal);
      return entry && typeof entry.title === "string" ? [entry.title] : [];
    }) : [];
    return [{ id: string(item?.id, `${source}:${target}`), source, target, relation: string(item?.relation, "related"), score: number(item?.score), signals }];
  });
  const clusters = rawClusters.flatMap((raw): Cluster[] => {
    const item = object(raw);
    const members = textList(item?.memberAccountIds).filter((id) => nodeIds.has(id));
    if (!members.length) return [];
    const signals = Array.isArray(item?.signals) ? item.signals.flatMap((signal) => {
      const entry = object(signal);
      return entry && typeof entry.title === "string" ? [entry.title] : [];
    }) : [];
    return [{ id: string(item?.id, members.join(":")), members, score: number(item?.score), density: number(item?.density), summary: string(item?.summary), signals }];
  });
  return { nodes, edges, clusters };
}

function shortStatus(value?: string | null) {
  if (!value) return "Not assessed";
  return value.replaceAll("_", " ");
}

export default function CoordinationMap({ graph, narrativeStatus, postBoostStatus }: Props) {
  const data = useMemo(() => normalizeGraph(graph), [graph]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedNode = data.nodes.find((node) => node.id === selectedId);
  const maxNodes = data.nodes.length;
  const hasGraph = maxNodes > 0;

  return (
    <section className={styles.panel} aria-labelledby="coordination-title">
      <div className={styles.heading}>
        <div>
          <p className={styles.kicker}>AMPLIFICATION NETWORK</p>
          <h2 id="coordination-title">Who amplified this post?</h2>
          <p className={styles.description}>Observed relationships and sampled evidence. Signals describe patterns; they do not establish intent or coordination by themselves.</p>
        </div>
        <div className={styles.statuses}>
          <span><i className={styles.dot} /> <span>Narrative</span> <b>{shortStatus(narrativeStatus)}</b></span>
          <span><i className={styles.dotAmber} /> <span>Post boost</span> <b>{shortStatus(postBoostStatus)}</b></span>
        </div>
      </div>

      {!hasGraph ? (
        <div className={styles.empty}>
          <span className={styles.emptyMark} aria-hidden="true">○</span>
          <div><strong>No network sample is available</strong><p>Run the Phase 5 analysis to populate account relationships and coordination evidence.</p></div>
        </div>
      ) : (
        <>
          <div className={styles.summary} aria-live="polite">
            <span><strong>{data.nodes.length}</strong><small>Accounts sampled</small></span>
            <span><strong>{data.edges.length}</strong><small>Observed links</small></span>
            <span><strong>{data.clusters.length}</strong><small>Evidence clusters</small></span>
            <span className={styles.key}><i /> Amplification <i className={styles.keyRed} /> Elevated similarity</span>
          </div>

          <div className={styles.visualWrap}>
            <div className={styles.plot}>
              <NetworkGraph graph={data} selectedId={selectedId} onSelectNode={setSelectedId} />
            </div>
            <div className={styles.detail} aria-live="polite" aria-atomic="true">
              {selectedNode ? <>
                <span className={styles.detailLabel}>SELECTED ACCOUNT</span>
                <span className={styles.detailAvatar} aria-hidden="true">{selectedNode.username.slice(0, 1).toUpperCase()}</span>
                <strong>{selectedNode.displayName}</strong>
                <span>@{selectedNode.username} · {selectedNode.role}</span>
                <span>{selectedNode.automationScore === null ? "No account assessment" : `Automation likelihood: ${selectedNode.automationScore}/100 · ${selectedNode.automationLabel ?? "score only"}`}</span>
              </> : <>
                <span className={styles.detailLabel}>READOUT</span>
                <span className={styles.detailGlyph} aria-hidden="true">+</span>
                <strong>{data.clusters.length ? `${data.clusters.length} related evidence cluster${data.clusters.length === 1 ? "" : "s"}` : "Sampled amplification"}</strong>
                <span>Activate an account node to inspect its available account context.</span>
                <span className={styles.detailHint}>Red marks high automation-likelihood context or scored similarity evidence, not a bot verdict.</span>
              </>}
            </div>
          </div>

          <div className={styles.lowerGrid}>
            <div className={styles.listColumn}>
              <h3>Sampled accounts <span>{data.nodes.length}</span></h3>
              <ul className={styles.accountList}>
                {data.nodes.map((node) => <li key={node.id}>
                  <button type="button" className={styles.accountButton} onClick={() => setSelectedId(selectedId === node.id ? null : node.id)} aria-pressed={selectedId === node.id}>
                    <span className={`${styles.accountMark} ${node.automationScore !== null && node.automationScore >= 70 ? styles.accountMarkRed : ""}`} aria-hidden="true">{node.username.slice(0, 1).toUpperCase()}</span>
                    <span className={styles.accountInfo}><strong>{node.displayName}</strong><small>@{node.username} · {node.role}</small></span>
                    <span className={styles.accountScore}>{node.automationScore === null ? "—" : `${node.automationScore}`}</span>
                  </button>
                </li>)}
              </ul>
            </div>
            <div className={styles.listColumn}>
              <h3>Coordination clusters <span>{data.clusters.length}</span></h3>
              {data.clusters.length ? <ul className={styles.clusterList}>{data.clusters.slice(0, 5).map((cluster) => <li key={cluster.id} className={styles.cluster}>
                <div className={styles.clusterTop}><strong>{cluster.members.length} accounts</strong><span className={cluster.score >= 60 ? styles.scoreHot : styles.score}>{cluster.score} signal score</span></div>
                <p>{cluster.summary || "Accounts share scored relationship evidence."}</p>
                <div className={styles.clusterMeta}><span>{Math.round(cluster.density * 100)}% link density</span><span>{cluster.signals.slice(0, 2).join(" · ") || "No named signals"}</span></div>
              </li>)}</ul> : <p className={styles.noClusters}>No clusters met the minimum evidence grouping criteria in this sample.</p>}
            </div>
          </div>
          <p className={styles.caveat}>The graph reflects the available sample and provider coverage. A retweet relationship alone is contextual evidence and does not count as suspicious coordination.</p>
        </>
      )}
    </section>
  );
}
