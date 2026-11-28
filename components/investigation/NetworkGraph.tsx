"use client";

import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import styles from "./NetworkGraph.module.css";

export type NetworkGraphNode = {
  id: string;
  username: string;
  displayName: string;
  role: string;
  automationScore: number | null;
  automationLabel: string | null;
};

export type NetworkGraphEdge = {
  id: string;
  source: string;
  target: string;
  relation: string;
  score: number;
  signals: string[];
};

export type NetworkGraphCluster = {
  id: string;
  members: string[];
  score: number;
  density: number;
  summary: string;
  signals: string[];
};

export type NetworkGraphData = {
  nodes: NetworkGraphNode[];
  edges: NetworkGraphEdge[];
  clusters: NetworkGraphCluster[];
};

type Point = { x: number; y: number };
type PlacedNode = NetworkGraphNode & Point & {
  radius: number;
  clusterId: string;
  clusterLabel: string;
  clusterScore: number;
  isAnchor: boolean;
  isElevated: boolean;
};
type PlacedCluster = NetworkGraphCluster & Point & { radius: number; isPrimary: boolean };
type PlacedEdge = NetworkGraphEdge & { sourceNode: PlacedNode; targetNode: PlacedNode; interCluster: boolean };
type Layout = { nodes: PlacedNode[]; edges: PlacedEdge[]; clusters: PlacedCluster[] };

const WIDTH = 1000;
const HEIGHT = 400;
const PRIMARY_CENTER = { x: 515, y: 205 };
const ORIGINAL_CLUSTER_SLOTS: Point[] = [
  { x: 215, y: 120 },
  { x: 320, y: 300 },
  { x: 370, y: 70 },
  { x: 640, y: 72 },
  { x: 700, y: 285 },
  { x: 805, y: 160 },
];

function clusterRadius(count: number): number {
  return Math.min(120, 38 + Math.sqrt(count) * 12);
}

export function layoutNetworkGraph(data: NetworkGraphData): Layout {
  const nodesById = new Map(data.nodes.map((node) => [node.id, node]));
  const degree = new Map(data.nodes.map((node) => [node.id, 0]));
  const edges = data.edges.filter((edge) => nodesById.has(edge.source) && nodesById.has(edge.target));
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  const assigned = new Set<string>();
  const groups = data.clusters.flatMap((cluster): Array<NetworkGraphCluster & { members: string[] }> => {
    const members = cluster.members.filter((id) => nodesById.has(id) && !assigned.has(id));
    members.forEach((id) => assigned.add(id));
    return members.length ? [{ ...cluster, members }] : [];
  });
  const unclustered = data.nodes.filter((node) => !assigned.has(node.id)).map((node) => node.id);
  if (unclustered.length) {
    groups.push({ id: "unclustered", members: unclustered, score: 0, density: 0, summary: "Accounts without a cluster assignment", signals: [] });
  }

  const primary = groups.find((cluster) => cluster.members.some((id) => nodesById.get(id)?.role === "author"))
    ?? [...groups].sort((a, b) => b.score - a.score || b.members.length - a.members.length)[0];
  if (!primary) return { nodes: [], edges: [], clusters: [] };
  const orderedGroups = [primary, ...groups.filter((cluster) => cluster.id !== primary.id)];
  const positions = new Map<string, PlacedNode>();
  const clusters: PlacedCluster[] = [];

  orderedGroups.forEach((cluster, groupIndex) => {
    const center = groupIndex === 0
      ? PRIMARY_CENTER
      : ORIGINAL_CLUSTER_SLOTS[groupIndex - 1] ?? (() => {
          const angle = ((groupIndex - 1) / Math.max(1, orderedGroups.length - 1)) * Math.PI * 2 - Math.PI / 2;
          return { x: WIDTH / 2 + Math.cos(angle) * 290, y: HEIGHT / 2 + Math.sin(angle) * 145 };
        })();
    const members = cluster.members.flatMap((id) => {
      const node = nodesById.get(id);
      return node ? [node] : [];
    });
    const anchor = members.find((node) => node.role === "author")
      ?? [...members].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))[0];
    const spread = clusterRadius(members.length);
    clusters.push({ ...cluster, ...center, radius: spread, isPrimary: groupIndex === 0 });

    members.forEach((node, index) => {
      const isAnchor = node.id === anchor?.id;
      const ringIndex = isAnchor ? -1 : members.filter((candidate) => candidate.id !== anchor?.id).findIndex((candidate) => candidate.id === node.id);
      const ringCount = Math.max(1, members.length - (anchor ? 1 : 0));
      const angle = (2 * Math.PI * ringIndex) / ringCount - Math.PI / 2 + groupIndex * 0.31;
      const ring = Math.min(spread, 31 + Math.sqrt(members.length) * 12) * (ringIndex % 2 === 0 ? 0.82 : 1);
      const point = isAnchor ? center : { x: center.x + Math.cos(angle) * ring * 1.12, y: center.y + Math.sin(angle) * ring * 0.78 };
      const isElevated = cluster.score >= 60 || (node.automationScore !== null && node.automationScore >= 70);
      positions.set(node.id, {
        ...node,
        ...point,
        radius: node.role === "author" ? 17 : isAnchor ? 10 : isElevated ? 7.5 : 5.4,
        clusterId: cluster.id,
        clusterLabel: cluster.summary || cluster.id,
        clusterScore: cluster.score,
        isAnchor,
        isElevated,
      });
    });
  });

  const placedNodes = data.nodes.flatMap((node) => {
    const placed = positions.get(node.id);
    return placed ? [placed] : [];
  });
  const placedEdges = edges.flatMap((edge): PlacedEdge[] => {
    const sourceNode = positions.get(edge.source);
    const targetNode = positions.get(edge.target);
    if (!sourceNode || !targetNode) return [];
    return [{ ...edge, sourceNode, targetNode, interCluster: sourceNode.clusterId !== targetNode.clusterId }];
  });
  return { nodes: placedNodes, edges: placedEdges, clusters };
}

export default function NetworkGraph({
  graph,
  selectedId,
  onSelectNode,
}: {
  graph: NetworkGraphData;
  selectedId: string | null;
  onSelectNode: (id: string | null) => void;
}) {
  const layout = useMemo(() => layoutNetworkGraph(graph), [graph]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const id = useId().replaceAll(":", "");
  const selectedNode = layout.nodes.find((node) => node.id === selectedId);
  const selectedClusterId = selectedNode?.clusterId ?? null;

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    drag.current = { x: event.clientX, y: event.clientY, moved: false };
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drag.current || !svg.current) return;
    const dx = event.clientX - drag.current.x;
    const dy = event.clientY - drag.current.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
    if (!drag.current.moved) return;
    const rect = svg.current.getBoundingClientRect();
    setPan((current) => ({
      x: current.x + (dx * WIDTH) / Math.max(rect.width, 1) / zoom,
      y: current.y + (dy * HEIGHT) / Math.max(rect.height, 1) / zoom,
    }));
    drag.current.x = event.clientX;
    drag.current.y = event.clientY;
  }

  function onPointerUp() {
    window.setTimeout(() => { drag.current = null; }, 0);
  }

  function wasDrag() {
    return drag.current?.moved === true;
  }

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    onSelectNode(null);
  }

  function dimmed(clusterId: string) {
    return selectedClusterId !== null && selectedClusterId !== clusterId;
  }

  return (
    <div ref={frame} className={styles.frame}>
      <svg
        ref={svg}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        className={styles.svg}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onClick={(event) => { if (!wasDrag() && event.target === svg.current) onSelectNode(null); }}
        role="img"
        aria-label={`Network overview showing ${layout.nodes.length} collected accounts and ${layout.edges.length} observed relationships`}
      >
        <defs>
          <radialGradient id={`${id}-hub-glow`}>
            <stop offset="0%" stopColor="#d6a04a" stopOpacity=".72" />
            <stop offset="48%" stopColor="#d6a04a" stopOpacity=".22" />
            <stop offset="100%" stopColor="#d6a04a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${id}-sage-glow`}>
            <stop offset="0%" stopColor="#91aa7d" stopOpacity=".34" />
            <stop offset="100%" stopColor="#91aa7d" stopOpacity="0" />
          </radialGradient>
          <pattern id={`${id}-grid`} width="28" height="28" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r=".9" fill="#a5b59d" fillOpacity=".16" />
          </pattern>
        </defs>
        <rect width={WIDTH} height={HEIGHT} fill={`url(#${id}-grid)`} pointerEvents="none" />
        <g transform={`translate(${WIDTH / 2} ${HEIGHT / 2}) scale(${zoom}) translate(${-WIDTH / 2 + pan.x} ${-HEIGHT / 2 + pan.y})`}>
          {layout.clusters.map((cluster) => (
            <g key={`halo-${cluster.id}`} opacity={dimmed(cluster.id) ? 0.14 : 1}>
              <circle cx={cluster.x} cy={cluster.y} r={cluster.radius * (cluster.isPrimary ? 1.14 : 0.72)} fill={`url(#${id}-${cluster.score >= 60 ? "hub" : "sage"}-glow)`} />
              <circle cx={cluster.x} cy={cluster.y} r={cluster.radius * 0.82} className={styles.orbit} />
            </g>
          ))}

          {layout.edges.map((edge, index) => {
            const elevated = edge.score >= 60;
            const active = selectedId === edge.source || selectedId === edge.target;
            return (
              <line
                key={edge.id}
                x1={edge.sourceNode.x}
                y1={edge.sourceNode.y}
                x2={edge.targetNode.x}
                y2={edge.targetNode.y}
                className={`${styles.edge} ${edge.relation === "amplifies" ? styles.amplifies : elevated ? styles.elevated : styles.related} ${active ? styles.activeEdge : ""}`}
                strokeDasharray={edge.interCluster ? "3 4" : undefined}
                style={{ animationDelay: `${Math.min(index * 16, 400)}ms` }}
                vectorEffect="non-scaling-stroke"
              >
                <title>{`${edge.relation.replaceAll("_", " ")}; evidence score ${edge.score}. ${edge.signals.join(", ") || "Observed account relationship"}`}</title>
              </line>
            );
          })}

          {layout.nodes.map((node) => {
            const isAuthor = node.role === "author";
            const selected = selectedId === node.id;
            const isDimmed = dimmed(node.clusterId);
            const fillClass = isAuthor ? styles.author : node.isElevated ? styles.elevatedNode : styles.participant;
            const roleText = node.role.replaceAll("_", " ");
            return (
              <g
                key={node.id}
                className={styles.nodeGroup}
                opacity={isDimmed ? 0.17 : 1}
                role="button"
                tabIndex={0}
                aria-pressed={selected}
                aria-label={`${node.displayName}, @${node.username}, ${roleText}${node.automationScore === null ? "" : `, automation likelihood ${node.automationScore}`}`}
                onPointerEnter={() => setHover(node.id)}
                onPointerLeave={() => setHover((current) => current === node.id ? null : current)}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!wasDrag()) onSelectNode(selected ? null : node.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectNode(selected ? null : node.id);
                  }
                }}
              >
                {node.isElevated && <circle cx={node.x} cy={node.y} r={node.radius + 6} className={styles.nodeHalo} />}
                {isAuthor ? (
                  <>
                    <circle cx={node.x} cy={node.y} r={node.radius + 10} className={styles.authorHalo} />
                    <path d={`M${node.x} ${node.y - node.radius} L${node.x + node.radius} ${node.y + node.radius * 0.72} L${node.x - node.radius} ${node.y + node.radius * 0.72} Z`} className={fillClass} />
                    <circle cx={node.x} cy={node.y + 3} r="2.4" className={styles.nodeCore} />
                  </>
                ) : (
                  <>
                    {node.isAnchor && <circle cx={node.x} cy={node.y} r={node.radius + 5} className={styles.anchorHalo} />}
                    <circle cx={node.x} cy={node.y} r={selected ? node.radius + 2 : node.radius} className={`${styles.node} ${fillClass}`} />
                    <circle cx={node.x} cy={node.y} r="2" className={styles.nodeCore} />
                  </>
                )}
                <text x={node.x} y={node.y + node.radius + 13} textAnchor="middle" className={styles.nodeLabel}>@{node.username.slice(0, 13)}</text>
                <title>{`${node.displayName} (@${node.username}) · ${roleText}${node.automationScore === null ? "" : ` · automation likelihood ${node.automationScore}/100`}${node.clusterLabel ? ` · ${node.clusterLabel}` : ""}`}</title>
              </g>
            );
          })}

        </g>
      </svg>

      {hover && (() => {
        const node = layout.nodes.find((item) => item.id === hover);
        if (!node) return null;
        return <div className={styles.tooltip}>
          <strong>@{node.username}</strong>
          <span>{node.clusterLabel} · {node.role.replaceAll("_", " ")}</span>
          {node.automationScore !== null && <span>Automation likelihood: {node.automationScore}/100 · {node.automationLabel ?? "score"}</span>}
        </div>;
      })()}

      <ul className={styles.legend} aria-label="Network graph legend">
        <li><i className={styles.legendSage} /> Sampled account</li>
        <li><i className={styles.legendGold} /> Post author / amplification</li>
        <li><i className={styles.legendRed} /> Elevated signal context</li>
      </ul>

      <div className={styles.controls} aria-label="Network graph controls">
        {[
          { label: "Zoom in", symbol: "+", onClick: () => setZoom((value) => Math.min(3, value + 0.25)) },
          { label: "Zoom out", symbol: "−", onClick: () => setZoom((value) => Math.max(0.6, value - 0.25)) },
          { label: "Reset view", symbol: "↺", onClick: resetView },
          { label: "Fullscreen", symbol: "⛶", onClick: () => { if (document.fullscreenElement) void document.exitFullscreen(); else void frame.current?.requestFullscreen?.(); } },
        ].map((control) => (
          <button key={control.label} type="button" aria-label={control.label} title={control.label} onClick={control.onClick}>{control.symbol}</button>
        ))}
      </div>
    </div>
  );
}
