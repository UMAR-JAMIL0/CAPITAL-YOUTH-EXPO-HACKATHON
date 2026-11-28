"use client";

import { useId, useMemo, useState } from "react";
import styles from "./CoordinationMap.module.css";

type Node = {
  id: string;
  username: string;
  displayName: string;
  role: string;
  automationScore: number | null;
  automationLabel: string | null;
};

type Edge = {
  id: string;
  source: string;
  target: string;
  relation: string;
  score: number;
  signals: string[];
};

type Cluster = {
  id: string;
  members: string[];
  score: number;
  density: number;
  summary: string;
  signals: string[];
};

type Graph = { nodes: Node[]; edges: Edge[]; clusters: Cluster[] };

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

function position(index: number, total: number) {
  const angle = (Math.PI * 2 * index) / Math.max(total, 1) - Math.PI / 2;
  const radius = Math.min(220, 88 + total * 4.4);
  return { x: 500 + Math.cos(angle) * radius, y: 250 + Math.sin(angle) * radius * 0.68 };
}

function shortStatus(value?: string | null) {
  if (!value) return "Not assessed";
  return value.replaceAll("_", " ");
}

export default function CoordinationMap({ graph, narrativeStatus, postBoostStatus }: Props) {
  const data = useMemo(() => normalizeGraph(graph), [graph]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const gradientId = `coordination-glow-${useId().replaceAll(":", "")}`;
  const positions = useMemo(() => new Map(data.nodes.map((node, index) => [node.id, position(index, data.nodes.length)])), [data.nodes]);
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
              <svg className={styles.graph} viewBox="0 0 1000 500" role="img" aria-label={`Network graph showing ${data.nodes.length} sampled accounts and ${data.edges.length} relationships`}>
              <defs>
                <radialGradient id={gradientId}>
                  <stop stopColor="#d6a04a" stopOpacity=".28" />
                  <stop offset="1" stopColor="#d6a04a" stopOpacity="0" />
                </radialGradient>
                <pattern id={`${gradientId}-grid`} width="30" height="30" patternUnits="userSpaceOnUse">
                  <circle cx="1" cy="1" r="1" fill="#a5b59d" fillOpacity=".17" />
                </pattern>
              </defs>
              <rect width="1000" height="500" fill={`url(#${gradientId}-grid)`} />
              {[78, 150, 222].map((radius) => <ellipse key={radius} cx="500" cy="250" rx={radius} ry={radius * 0.68} className={styles.orbit} />)}
              <circle cx="500" cy="250" r="100" fill={`url(#${gradientId})`} />
              <text x="34" y="34" className={styles.plotLabel}>SAMPLED ACCOUNT RELATIONSHIPS</text>
              {data.edges.map((edge, index) => {
                const from = positions.get(edge.source);
                const to = positions.get(edge.target);
                if (!from || !to) return null;
                const suspicious = edge.score >= 60;
                const active = selectedId === edge.source || selectedId === edge.target;
                return <g key={edge.id} className={styles.edgeGroup}>
                  <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} className={`${styles.edge} ${edge.relation === "amplifies" ? styles.amplifies : suspicious ? styles.suspicious : styles.similarity} ${active ? styles.activeEdge : ""}`} style={{ animationDelay: `${Math.min(index * 18, 480)}ms` }} />
                  <title>{`${edge.relation.replaceAll("_", " ")}; evidence score ${edge.score}. ${edge.signals.join(", ") || "Membership relationship"}`}</title>
                </g>;
              })}
              {data.nodes.map((node, index) => {
                const point = positions.get(node.id)!;
                const suspicious = node.automationScore !== null && node.automationScore >= 70;
                const active = selectedId === node.id;
                return <g key={node.id} className={styles.nodeGroup} role="button" tabIndex={0} aria-label={`${node.displayName}, @${node.username}, ${node.role}${node.automationScore === null ? "" : `, automation likelihood score ${node.automationScore}`}`} aria-pressed={active} onClick={() => setSelectedId(active ? null : node.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(active ? null : node.id); } }}>
                  {suspicious && <circle cx={point.x} cy={point.y} r="19" className={styles.nodeHalo} />}
                  <circle cx={point.x} cy={point.y} r={active ? 14 : 11} className={`${styles.node} ${node.role === "author" ? styles.author : suspicious ? styles.suspiciousNode : styles.participant}`} style={{ animationDelay: `${Math.min(index * 30, 540)}ms` }} />
                  <circle cx={point.x} cy={point.y} r="2.4" className={styles.nodeCore} />
                  <text x={point.x} y={point.y + 22} textAnchor="middle" className={styles.nodeLabel}>@{node.username.slice(0, 13)}</text>
                  <title>{`${node.displayName} (@${node.username}) · ${node.role}${node.automationScore === null ? "" : ` · automation ${node.automationScore}/100`}`}</title>
                </g>;
              })}
              <circle cx="500" cy="250" r="25" className={styles.rootNode} />
              <text x="500" y="254" textAnchor="middle" className={styles.rootText}>POST</text>
              </svg>
              <div className={styles.legend} aria-label="Graph legend">
                <span><i className={styles.legendSage} /> Sampled account</span>
                <span><i className={styles.legendGold} /> Post author / amplification</span>
                <span><i className={styles.legendRed} /> Elevated score (60+)</span>
              </div>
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
