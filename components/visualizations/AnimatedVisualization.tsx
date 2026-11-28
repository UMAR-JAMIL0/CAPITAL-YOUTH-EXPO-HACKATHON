"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./AnimatedVisualization.module.css";

export type EvidenceSource = {
  id: string;
  label: string;
  url: string;
  publisher?: string | null;
  faviconUrl?: string | null;
};

export type EvidenceEvent = {
  id: string;
  label: string;
  occurredAt?: string | null;
  detail?: string | null;
  sourceIds?: string[];
};

export type EvidenceSignal = {
  id: string;
  label: string;
  value: number | null;
  description?: string | null;
  direction?: "supporting" | "context" | "concerning";
};

type FigureProps = {
  title: string;
  description?: string;
  accessibleLabel: string;
  replayKey?: string | number;
  emptyMessage?: string;
  children: ReactNode;
};

function ReplayFigure({ title, description, accessibleLabel, replayKey, emptyMessage, children }: FigureProps) {
  const [generation, setGeneration] = useState(0);
  const previousKey = useRef(replayKey);

  useEffect(() => {
    if (previousKey.current !== replayKey) {
      previousKey.current = replayKey;
      setGeneration((value) => value + 1);
    }
  }, [replayKey]);

  function replay() {
    setGeneration((value) => value + 1);
  }

  return (
    <figure className={styles.figure} aria-label={accessibleLabel}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h3>{title}</h3>
          {description && <p>{description}</p>}
        </div>
        {!emptyMessage && (
          <button className={styles.replay} type="button" onClick={replay} aria-label={`Replay ${title} animation`} title="Replay animation">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M16.5 8a6.8 6.8 0 0 0-12.7-1M3.5 3.7v3.6h3.6M3.5 12a6.8 6.8 0 0 0 12.7 1m.3 3.3v-3.6h-3.6" />
            </svg>
          </button>
        )}
      </header>
      {emptyMessage ? (
        <div className={styles.empty} role="status">
          <span className={styles.emptyGlyph} aria-hidden="true">--</span>
          <p>{emptyMessage}</p>
        </div>
      ) : (
        <div className={styles.scene} key={generation} aria-label={accessibleLabel}>
          {children}
        </div>
      )}
    </figure>
  );
}

function safeFaviconPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  try {
    const parsed = new URL(value, "https://beware.invalid");
    return parsed.origin === "https://beware.invalid" ? value : null;
  } catch {
    return null;
  }
}

function domainMark(source: EvidenceSource): string {
  const candidate = source.publisher?.trim();
  if (candidate) return candidate.replace(/^www\./i, "").slice(0, 1).toUpperCase();
  try {
    return new URL(source.url).hostname.replace(/^www\./i, "").slice(0, 1).toUpperCase() || "S";
  } catch {
    return "S";
  }
}

function SourceIcon({ source }: { source: EvidenceSource }) {
  const [failed, setFailed] = useState(false);
  const favicon = safeFaviconPath(source.faviconUrl);

  useEffect(() => {
    setFailed(false);
  }, [favicon]);

  return (
    <span className={styles.sourceIcon} aria-hidden="true">
      {favicon && !failed
        ? <img src={favicon} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        : <span>{domainMark(source)}</span>}
    </span>
  );
}

export function EvidenceSourceFlow({
  title = "Evidence sources",
  description = "Cited sources connected to this result.",
  sources,
  replayKey,
  emptyMessage = "No cited sources are available for this result.",
}: {
  title?: string;
  description?: string;
  sources: EvidenceSource[];
  replayKey?: string | number;
  emptyMessage?: string;
}) {
  const orderedSources = sources.filter((source) => source.url && source.label);

  return (
    <ReplayFigure
      title={title}
      description={description}
      accessibleLabel={`${title}: ${orderedSources.length} cited source${orderedSources.length === 1 ? "" : "s"}`}
      replayKey={replayKey}
      emptyMessage={orderedSources.length ? undefined : emptyMessage}
    >
      <ol className={styles.sourceFlow} aria-label="Cited source sequence">
        {orderedSources.map((source, index) => (
          <li className={styles.sourceStep} key={source.id} style={{ animationDelay: `${index * 110}ms` }}>
            {index > 0 && <span className={styles.connector} aria-hidden="true" />}
            <a href={source.url} target="_blank" rel="noreferrer noopener" className={styles.sourceCard}>
              <SourceIcon source={source} />
              <span className={styles.sourceCopy}>
                <strong>{source.label}</strong>
                <small>{source.publisher || safeHostname(source.url)}</small>
              </span>
              <span className={styles.externalMark} aria-hidden="true">↗</span>
            </a>
          </li>
        ))}
      </ol>
    </ReplayFigure>
  );
}

function safeHostname(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./i, "");
  } catch {
    return "Source website";
  }
}

export function SignalScoreVisualization({
  title,
  label,
  score,
  unit = "%",
  status,
  signals,
  replayKey,
  emptyMessage = "No score is available for this sample.",
}: {
  title: string;
  label: string;
  score: number | null;
  unit?: string;
  status?: string | null;
  signals: EvidenceSignal[];
  replayKey?: string | number;
  emptyMessage?: string;
}) {
  const hasScore = typeof score === "number" && Number.isFinite(score);
  const boundedScore = hasScore ? Math.min(100, Math.max(0, score)) : null;
  const usableSignals = signals.filter((signal) => signal.label && (signal.value === null || Number.isFinite(signal.value)));

  return (
    <ReplayFigure
      title={title}
      accessibleLabel={`${title}${hasScore ? `: ${label} ${Math.round(score!)}${unit}` : ": score unavailable"}`}
      replayKey={replayKey}
      emptyMessage={hasScore || usableSignals.length ? undefined : emptyMessage}
    >
      <div className={styles.scoreLayout}>
        {hasScore && boundedScore !== null && (
          <div className={styles.scoreBlock}>
            <div className={styles.scoreTop}>
              <span>{label}</span>
              {status && <strong className={styles.status}>{status.replaceAll("_", " ")}</strong>}
            </div>
            <div className={styles.scoreValue} aria-label={`${label}: ${Math.round(score!)}${unit}`}>
              <strong>{Math.round(score!)}<small>{unit}</small></strong>
            </div>
            <div className={styles.track} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={boundedScore}>
              <span style={{ width: `${boundedScore}%` }} />
            </div>
          </div>
        )}
        {usableSignals.length > 0 && (
          <ul className={styles.signalList} aria-label="Observed signals">
            {usableSignals.map((signal, index) => (
              <li className={styles.signal} data-direction={signal.direction ?? "context"} key={signal.id} style={{ animationDelay: `${index * 90}ms` }}>
                <span className={styles.signalPoint} aria-hidden="true" />
                <span className={styles.signalText}>
                  <strong>{signal.label}</strong>
                  {signal.description && <small>{signal.description}</small>}
                </span>
                <span className={styles.signalValue}>{signal.value === null ? "Not measured" : `${Math.round(signal.value)}${unit}`}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ReplayFigure>
  );
}

function formatTime(value: string | null | undefined): string {
  if (!value) return "Time unavailable";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Time unavailable";
  return parsed.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function EvidenceTimeline({
  title,
  events,
  sources = [],
  replayKey,
  emptyMessage = "No dated evidence events are available.",
}: {
  title: string;
  events: EvidenceEvent[];
  sources?: EvidenceSource[];
  replayKey?: string | number;
  emptyMessage?: string;
}) {
  const sourceMap = new Map(sources.map((source) => [source.id, source]));

  return (
    <ReplayFigure
      title={title}
      accessibleLabel={`${title}: ${events.length} event${events.length === 1 ? "" : "s"}`}
      replayKey={replayKey}
      emptyMessage={events.length ? undefined : emptyMessage}
    >
      <ol className={styles.timeline} aria-label={title}>
        {events.map((event, index) => (
          <li className={styles.timelineItem} key={event.id} style={{ animationDelay: `${index * 120}ms` }}>
            <span className={styles.timelineRail} aria-hidden="true"><i /></span>
            <div className={styles.eventContent}>
              <time>{formatTime(event.occurredAt)}</time>
              <strong>{event.label}</strong>
              {event.detail && <p>{event.detail}</p>}
              {event.sourceIds?.some((sourceId) => sourceMap.has(sourceId)) && (
                <div className={styles.eventSources} aria-label="Event sources">
                  {event.sourceIds.map((sourceId) => {
                    const source = sourceMap.get(sourceId);
                    if (!source) return null;
                    return <a href={source.url} target="_blank" rel="noreferrer noopener" key={`${event.id}-${source.id}`} title={source.label}>
                      <SourceIcon source={source} /><span>{source.publisher || safeHostname(source.url)}</span>
                    </a>;
                  })}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </ReplayFigure>
  );
}
