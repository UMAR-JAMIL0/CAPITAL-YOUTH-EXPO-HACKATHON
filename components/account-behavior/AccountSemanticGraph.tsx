"use client";

import { useMemo, useState } from "react";
import type { AccountBehaviorGraph, AccountBehaviorAssessment, BehaviorSignal } from "../../lib/contracts/account-behavior.ts";
import type { NormalizedAccount } from "../../lib/contracts/source.ts";
import styles from "./AccountSemanticGraph.module.css";

type AccountSemanticGraphProps = {
  assessment: AccountBehaviorAssessment | null | undefined;
  profile: NormalizedAccount | null;
  threshold: number;
  graph?: AccountBehaviorGraph | null;
};

type Point = { x: number; y: number };

const WIDTH = 920;
const HEIGHT = 470;
const CENTER: Point = { x: 460, y: 235 };
const CATEGORY_ANGLES: Record<BehaviorSignal["category"], number> = {
  profile: -Math.PI / 2,
  activity: -Math.PI / 6,
  content: Math.PI / 6,
  interaction: (2 * Math.PI) / 3,
  network: (5 * Math.PI) / 6,
};

function signalColor(signal: BehaviorSignal): string {
  if (signal.direction === "raises") return "#df6d5c";
  if (signal.direction === "lowers") return "#7da27f";
  return "#d3a34f";
}
function signalTone(signal: BehaviorSignal): string {
  if (signal.direction === "raises") return styles.signalRisk;
  if (signal.direction === "lowers") return styles.signalHuman;
  return styles.signalContext;
}

function shortLabel(signal: BehaviorSignal): string {
  const words = signal.title.split(/\s+/).filter(Boolean);
  return words.length > 3 ? `${words.slice(0, 3).join(" ")}…` : signal.title;
}

function signalPoint(signal: BehaviorSignal, index: number, total: number, semanticDistance = 0.5): Point {
  const base = CATEGORY_ANGLES[signal.category] ?? -Math.PI / 2;
  const sameCategoryIndex = Math.max(0, Math.floor(index / Math.max(1, Math.ceil(total / 5))));
  const angle = base + (index % 2 === 0 ? -1 : 1) * (0.14 + sameCategoryIndex * 0.03);
  // Semantic distance is the API's normalized distance from the automation
  // pattern: closer nodes sit nearer the account core and feel more urgent.
  const radius = 112 + semanticDistance * 80 + (index % 3) * 34;
  return { x: CENTER.x + Math.cos(angle) * radius, y: CENTER.y + Math.sin(angle) * radius * 0.76 };
}

export default function AccountSemanticGraph({ assessment, profile, threshold, graph }: AccountSemanticGraphProps) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const signals = assessment?.signals ?? [];
  const isElevated = graph?.isAboveThreshold ?? (assessment?.score !== null && assessment?.score !== undefined && assessment.score >= threshold);
  const isUnclear = assessment?.score == null;
  const graphSignals = useMemo(() => new Map((graph?.nodes ?? []).filter((node) => node.type === "signal").map((node) => [String(node.metadata.code ?? node.id), node])), [graph]);
  const active = signals.find((signal) => signal.code === (selected ?? hovered));
  const points = useMemo(() => signals.map((signal, index) => ({
    signal,
    point: signalPoint(signal, index, signals.length, graphSignals.get(signal.code)?.semanticDistance),
    semanticDistance: graphSignals.get(signal.code)?.semanticDistance ?? 0.5,
    botSignal: graphSignals.get(signal.code)?.botSignal ?? Math.round(signal.strength * 100),
  })), [graphSignals, signals]);
  const accountLabel = profile?.username ?? assessment?.username ?? "account";

  return (
    <div className={`${styles.frame} ${isElevated ? styles.frameAlert : ""}`} data-state={isElevated ? "elevated" : "normal"}>
      <div className={styles.graphHeader}>
        <div>
          <p className={styles.graphEyebrow}>SEMANTIC DISTANCE MAP</p>
          <h3>Behavior signals around @{accountLabel}</h3>
          <p>Distance from the account reflects signal strength. Red points increase automation likelihood; sage points support ordinary human behavior.</p>
        </div>
        <div className={`${styles.stateBadge} ${isElevated ? styles.stateBadgeAlert : isUnclear ? styles.stateBadgeNeutral : styles.stateBadgeNormal}`}>
          <span className={styles.stateDot} />
          {isElevated ? "Elevated automation signal" : isUnclear ? "Insufficient behavior data" : "Human pattern baseline"}
        </div>
      </div>

      <div className={styles.canvasWrap}>
        <svg className={styles.svg} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Semantic distance graph for @${accountLabel}`}>
          <defs>
            <radialGradient id="semantic-core">
              <stop offset="0%" stopColor={isElevated ? "#e67861" : "#d6a04a"} stopOpacity=".9" />
              <stop offset="52%" stopColor={isElevated ? "#a4443f" : "#778f70"} stopOpacity=".44" />
              <stop offset="100%" stopColor={isElevated ? "#a4443f" : "#778f70"} stopOpacity="0" />
            </radialGradient>
            <linearGradient id="semantic-line" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={isElevated ? "#e67861" : "#d6a04a"} stopOpacity=".7" />
              <stop offset="100%" stopColor={isElevated ? "#b84648" : "#829b70"} stopOpacity=".18" />
            </linearGradient>
            <pattern id="semantic-grid" width="28" height="28" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r=".8" fill={isElevated ? "#db7b6a" : "#a5b59d"} fillOpacity=".18" />
            </pattern>
          </defs>
          <rect width={WIDTH} height={HEIGHT} fill="url(#semantic-grid)" />
          <circle cx={CENTER.x} cy={CENTER.y} r="183" className={styles.orbitOuter} />
          <circle cx={CENTER.x} cy={CENTER.y} r="118" className={styles.orbitInner} />
          {points.map(({ signal, point, semanticDistance, botSignal }, index) => {
            const selectedPoint = signal.code === selected;
            const hoveredPoint = signal.code === hovered;
            const color = signalColor(signal);
            const radius = 6 + (1 - semanticDistance) * 9;
            return (
              <g
                key={signal.code}
                className={`${styles.signalNode} ${selectedPoint ? styles.signalSelected : ""}`}
                onPointerEnter={() => setHovered(signal.code)}
                onPointerLeave={() => setHovered((value) => value === signal.code ? null : value)}
                onClick={() => setSelected((value) => value === signal.code ? null : signal.code)}
                role="button"
                tabIndex={0}
                aria-label={`${signal.title}, ${botSignal} percent automation signal`}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelected((value) => value === signal.code ? null : signal.code);
                  }
                }}
              >
                <line x1={CENTER.x} y1={CENTER.y} x2={point.x} y2={point.y} className={styles.signalLine} stroke={color} style={{ opacity: selectedPoint || hoveredPoint ? 0.95 : 0.42, animationDelay: `${Math.min(index * 55, 600)}ms` }} />
                <circle cx={point.x} cy={point.y} r={radius + 8} fill={color} fillOpacity={selectedPoint || hoveredPoint ? 0.2 : 0.08} className={styles.signalHalo} />
                <circle cx={point.x} cy={point.y} r={hoveredPoint || selectedPoint ? radius + 2 : radius} fill={color} className={styles.signalCircle} />
                <text x={point.x} y={point.y + radius + 17} textAnchor="middle" className={styles.signalLabel}>{shortLabel(signal)}</text>
                <title>{`${signal.title} · ${botSignal}% automation signal · semantic distance ${semanticDistance.toFixed(2)} · ${signal.direction}`}</title>
              </g>
            );
          })}
          <circle cx={CENTER.x} cy={CENTER.y} r="86" fill="url(#semantic-core)" className={styles.coreGlow} />
          <circle cx={CENTER.x} cy={CENTER.y} r="38" className={`${styles.core} ${isElevated ? styles.coreAlert : ""}`} />
          <circle cx={CENTER.x} cy={CENTER.y} r="5" className={styles.coreDot} />
          <text x={CENTER.x} y={CENTER.y - 4} textAnchor="middle" className={styles.coreLabel}>@{accountLabel.slice(0, 16)}</text>
          <text x={CENTER.x} y={CENTER.y + 14} textAnchor="middle" className={styles.coreSubLabel}>{assessment?.score == null ? "UNCLEAR" : `${Math.round(assessment.score)} / 100`}</text>
        </svg>

        <div className={styles.graphLegend} aria-label="Semantic graph legend">
          <span><i className={styles.legendRisk} /> Raises bot signal</span>
          <span><i className={styles.legendHuman} /> Supports human pattern</span>
          <span><i className={styles.legendContext} /> Context signal</span>
        </div>
        {active && (
          <aside className={styles.tooltip} aria-live="polite">
            <div className={styles.tooltipTop}><span className={signalTone(active)}>●</span><strong>{active.title}</strong><span>{Math.round(active.strength * 100)}%</span></div>
            <p>{active.explanation}</p>
            <small>{active.category} · {active.direction}</small>
          </aside>
        )}
      </div>

      <div className={styles.graphFooter}>
        <span>{signals.length} observed signal{signals.length === 1 ? "" : "s"}</span>
        <span>Threshold {threshold}/100</span>
        <span>{assessment?.confidence == null ? "Confidence unavailable" : `${Math.round(assessment.confidence * 100)}% confidence`}</span>
      </div>
    </div>
  );
}
