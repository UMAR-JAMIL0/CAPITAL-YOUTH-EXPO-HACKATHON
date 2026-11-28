"use client";

import styles from "./InvestigationDashboard.module.css";
import type { ReactNode } from "react";

type UnknownRecord = Record<string, unknown>;

export type InvestigationReportPayload = {
  id?: string;
  inputUrl?: string;
  canonicalUrl?: string;
  inputType?: string;
  status?: string;
  overallStatus?: string | null;
  sourceProvider?: string;
  sourceMeta?: UnknownRecord;
  coverage?: UnknownRecord;
  creditsUsed?: number;
  createdAt?: string;
  completedAt?: string | null;
  analysisResults?: unknown[];
  accounts?: unknown[];
  evidenceItems?: unknown[];
  events?: unknown[];
  media?: unknown[];
  [key: string]: unknown;
};

type Props = {
  report: InvestigationReportPayload;
  claimRun?: unknown;
  narrativeRun?: unknown;
  phase5Run?: unknown;
  accountRun?: unknown;
  mediaRuns?: unknown[] | Record<string, unknown>;
  coordinationMap?: ReactNode;
};

const asRecord = (value: unknown): UnknownRecord => value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {};
const asArray = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const valueAt = (value: unknown, ...keys: string[]): unknown => {
  let current = value;
  for (const key of keys) current = asRecord(current)[key];
  return current;
};
const firstValue = (value: unknown, ...keys: string[]): unknown => {
  const record = asRecord(value);
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return undefined;
};
const text = (value: unknown, fallback = "Unavailable"): string => typeof value === "string" && value.trim() ? value.replaceAll("_", " ") : fallback;
const number = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;
const list = (value: unknown): string[] => asArray(value).filter((item): item is string => typeof item === "string");
const percent = (value: unknown, unit = false): string => {
  const n = number(value);
  if (n === null) return "—";
  return `${Math.round(n <= 1 && unit ? n * 100 : n)}%`;
};
const titleCase = (value: unknown): string => text(value).split(" ").map((part) => part ? part[0].toUpperCase() + part.slice(1) : part).join(" ");

function payloadFor(row: unknown): UnknownRecord {
  const record = asRecord(row);
  return asRecord(record.visual_payload ?? record.visualPayload);
}

function featureFor(rows: unknown[], names: string[]): UnknownRecord {
  return asRecord(rows.find((item) => names.includes(String(asRecord(item).feature_name ?? asRecord(item).featureName))) ?? {});
}

function Meter({ value, tone = "teal" }: { value: number | null; tone?: "teal" | "red" | "gold" }) {
  const safe = value === null ? 0 : Math.max(0, Math.min(100, value));
  return <div className={`${styles.meter} ${styles[tone]}`} aria-label={value === null ? "No score" : `${Math.round(value)} percent`}><span style={{ "--meter-value": `${safe}%` } as React.CSSProperties} /></div>;
}

function Score({ label, value, tone }: { label: string; value: unknown; tone?: "teal" | "red" | "gold" }) {
  const n = number(value);
  return <div className={styles.scoreLine}><div><span>{label}</span><strong>{n === null ? "No score" : `${Math.round(n)}%`}</strong></div><Meter value={n} tone={tone} /></div>;
}

function FeatureHeader({ index, eyebrow, title, status }: { index: string; eyebrow: string; title: string; status: string }) {
  return <header className={styles.featureHeader}><span className={styles.featureIndex}>{index}</span><div><p>{eyebrow}</p><h3>{title}</h3></div><span className={styles.state}>{titleCase(status)}</span></header>;
}

export default function InvestigationDashboard({ report, claimRun, narrativeRun, phase5Run, accountRun, mediaRuns, coordinationMap }: Props) {
  const rows = asArray(report.analysisResults);
  const claimsRow = featureFor(rows, ["claim_verification"]);
  const narrativeRow = featureFor(rows, ["narrative_evolution"]);
  const coordinationRow = featureFor(rows, ["coordination"]);
  const boostRow = featureFor(rows, ["post_boost"]);
  const deepfakeRow = featureFor(rows, ["deepfake"]);
  const reuseRow = featureFor(rows, ["image_reuse"]);
  const claimData = Object.keys(asRecord(claimRun)).length ? asRecord(claimRun).result ?? claimRun : payloadFor(claimsRow);
  const narrativePayload = Object.keys(asRecord(narrativeRun)).length ? asRecord(narrativeRun) : payloadFor(narrativeRow);
  const narrativeData = asRecord(narrativePayload).result ?? narrativePayload;
  const phase5Payload = Object.keys(asRecord(phase5Run)).length ? asRecord(phase5Run) : null;
  const coordinationData = phase5Payload ?? payloadFor(coordinationRow);
  const boostData = phase5Payload ?? payloadFor(boostRow);
  const accountData = Object.keys(asRecord(accountRun)).length ? accountRun : payloadFor(featureFor(rows, ["account_behavior"]));
  const mediaRunList = (Array.isArray(mediaRuns) ? mediaRuns : Object.values(asRecord(mediaRuns))).map(asRecord);
  const deepfakeResults = [
    ...mediaRunList.map((run) => asRecord(run.deepfake)).filter((item) => Object.keys(item).length > 0),
    payloadFor(deepfakeRow),
  ].filter((item) => Object.keys(item).length > 0);
  const reuseResults = [
    ...mediaRunList.map((run) => asRecord(run.imageReuse)).filter((item) => Object.keys(item).length > 0),
    payloadFor(reuseRow),
  ].filter((item) => Object.keys(item).length > 0);
  const mediaPayloads = [...deepfakeResults, ...reuseResults];
  const media = asArray(report.media);
  const claims = asArray(valueAt(claimData, "claims"));
  const evidence = asArray(valueAt(claimData, "evidence"));
  const topics = asArray(valueAt(narrativeData, "topics"));
  const milestones = asArray(valueAt(narrativeData, "milestones"));
  const graph = asRecord(valueAt(coordinationData, "graph"));
  const nodes = asArray(graph.nodes);
  const edges = asArray(graph.edges);
  const clusters = asArray(graph.clusters);
  const narrative = asRecord(valueAt(coordinationData, "narrative"));
  const postBoost = asRecord(valueAt(boostData, "postBoost"));
  const factors = asRecord(postBoost.factorScores);
  const assessments = asArray(valueAt(accountData, "assessments"));
  const accountRows = assessments.length ? assessments : asArray(report.accounts);
  const aggregate = asRecord(valueAt(accountData, "aggregate"));
  const claimUsage = asRecord(valueAt(claimData, "providerUsage"));
  const narrativeUsage = asRecord(narrativePayload.providerUsage);
  const sourceMeta = asRecord(report.sourceMeta);
  const coverage = asRecord(report.coverage);
  const limitations = [
    ...list(report.coverage && asRecord(report.coverage).limitations),
    ...asArray(claimData && valueAt(claimData, "limitations")).filter((item): item is string => typeof item === "string"),
    ...asArray(narrativeData && valueAt(narrativeData, "limitations")).filter((item): item is string => typeof item === "string"),
    ...asArray(coordinationData && valueAt(coordinationData, "limitations")).filter((item): item is string => typeof item === "string"),
    ...asArray(accountData && valueAt(accountData, "limitations")).filter((item): item is string => typeof item === "string"),
  ];
  const uniqueLimitations = [...new Set(limitations)];
  const completedFeatures = rows.filter((row) => asRecord(row).status === "completed").length;
  const totalFeatures = 7;
  const sourceCredits = number(sourceMeta.creditsUsed) ?? number(report.creditsUsed);
  const observedUsage = number(claimUsage.creditsUsed);
  const nestedUsage = asArray(valueAt(narrativeUsage, "requests"));
  const narrativeItems: UnknownRecord[] = [
    ...milestones.map((item) => ({ ...asRecord(item), _kind: "milestone" })),
    ...topics.map((item) => ({ ...asRecord(item), _kind: "topic" })),
  ];

  return <section className={styles.dashboard} aria-label="Investigation results">
    <div className={styles.overview}>
      <div className={styles.overviewTitle}><span className={styles.liveDot} /><div><p>INVESTIGATION / {text(report.inputType, "unknown input").toUpperCase()}</p><h2>Signal overview</h2><span>{text(report.canonicalUrl ?? report.inputUrl, "No source URL")}</span></div></div>
      <div className={styles.overviewStatus}><span>Overall assessment</span><strong>{titleCase(report.overallStatus ?? report.status)}</strong><small>Evidence coverage is partial by design</small></div>
      <div className={styles.coverageBlock}><div className={styles.coverageHeading}><span>Feature coverage</span><strong>{completedFeatures}/{totalFeatures}</strong></div><Meter value={completedFeatures / totalFeatures * 100} /><div className={styles.coverageTicks}>{["Claims", "Narrative", "Account", "Coordination", "Boost", "Deepfake", "Reuse"].map((item, i) => <span className={i < completedFeatures ? styles.tickComplete : ""} key={item} title={item}>{item.slice(0, 1)}</span>)}</div></div>
      <div className={styles.overviewStats}><div><span>Source</span><strong>{titleCase(report.sourceProvider)}</strong></div><div><span>Collection credits</span><strong>{sourceCredits === null ? "Unknown" : sourceCredits}</strong></div><div><span>Accounts observed</span><strong>{number(coverage.analyzedRelatedTweetCount) ?? (asArray(report.accounts).length || "—")}</strong></div><div><span>Evidence items</span><strong>{asArray(report.evidenceItems).length + evidence.length}</strong></div></div>
    </div>

    <div className={styles.sectionLabel}><span>01 / Content & context</span><i /></div>
    <div className={styles.featureGrid}>
      <article className={`${styles.feature} ${styles.featureWide}`} style={{ "--delay": "40ms" } as React.CSSProperties}>
        <FeatureHeader index="01" eyebrow="PHASE 7" title="Claim verification" status={claims.length ? valueAt(claimData, "status") as string : text(claimsRow.status, "not run")} />
        <div className={styles.claimSummary}><div className={styles.bigNumber}>{claims.length.toString().padStart(2, "0")}<span> claims</span></div><div className={styles.claimCounts}><span>{claims.filter((c) => valueAt(c, "checkability") === "checkable").length} checkable</span><span>{evidence.length} source records</span><span>{observedUsage === null ? "Usage unknown" : `${observedUsage} credits reported`}</span></div></div>
        {claims.length ? <div className={styles.claimRows}>{claims.map((claim, i) => <div className={styles.claimRow} key={String(valueAt(claim, "id") ?? i)}><span className={styles.claimOrdinal}>C{i + 1}</span><div><strong>{text(valueAt(claim, "text"), "Claim text unavailable")}</strong><p>{text(valueAt(claim, "explanation"), "No explanation stored")}</p></div><span className={`${styles.pill} ${styles[`tone_${String(valueAt(claim, "status") ?? "neutral")}`]}`}>{titleCase(valueAt(claim, "status"))}</span></div>)}</div> : <Empty>Claim analysis has not returned any claims.</Empty>}
      </article>

      <article className={styles.feature} style={{ "--delay": "100ms" } as React.CSSProperties}>
        <FeatureHeader index="02" eyebrow="PHASE 6" title="Narrative evolution" status={text(valueAt(narrativeData, "status"), text(narrativeRow.status, "not run"))} />
        <div className={styles.miniStats}><div><strong>{number(valueAt(narrativeData, "sample", "tweetCount")) ?? 0}</strong><span>posts</span></div><div><strong>{number(valueAt(narrativeData, "sample", "authorCount")) ?? 0}</strong><span>accounts</span></div><div><strong>{number(valueAt(narrativeData, "sample", "snapshotCount")) ?? 0}</strong><span>snapshots</span></div></div>
        {topics.length || milestones.length ? <div className={styles.timeline}>{narrativeItems.map((item, i) => <div className={styles.timelineItem} key={String(item.id ?? `${item._kind}-${i}`)}><span className={styles.timelinePoint} /><small>{text(item._kind)} · {text(item.observedAt ?? item.firstObservedAt, "time unavailable")}</small><strong>{text(item.title ?? item.label)}</strong><span>{text(item.description, `${number(item.tweetCount) ?? 0} posts · ${number(item.authorCount) ?? 0} accounts`)}</span></div>)}</div> : <Empty>No saved snapshots or narrative topics are available.</Empty>}
      </article>

      <article className={`${styles.feature} ${styles.featureWide}`} style={{ "--delay": "160ms" } as React.CSSProperties}>
        <FeatureHeader index="03" eyebrow="PHASE 5" title="Trend or coordinated amplification" status={text(valueAt(narrative, "status"), text(coordinationRow.status, "not run"))} />
        <div className={styles.assessmentGrid}><Score label="Broad trend signals" value={valueAt(narrative, "broadTrendScore")} tone="teal" /><Score label="Coordination signals" value={valueAt(narrative, "coordinatedAmplificationScore")} tone="red" /><div className={styles.graphStats}><strong>{nodes.length}</strong><span>accounts in graph</span><strong>{edges.length}</strong><span>observed links</span><strong>{clusters.length}</strong><span>clusters</span></div></div>
        {coordinationMap ?? (nodes.length ? <div className={styles.mapHint}>Coordination network data is ready. Open the network visualization below.</div> : <Empty>Network graph is unavailable until coordination analysis is saved.</Empty>)}
        {asArray(narrative.evidence).slice(0, 3).map((item, i) => <p className={styles.evidenceLine} key={i}><span />{text(valueAt(item, "title"))} — {text(valueAt(item, "explanation"))}</p>)}
      </article>

      <article className={styles.feature} style={{ "--delay": "220ms" } as React.CSSProperties}>
        <FeatureHeader index="04" eyebrow="PHASE 5" title="Post boost assessment" status={text(postBoost.status, text(boostRow.status, "not run"))} />
        <Score label="Combined boost signals" value={postBoost.score} tone="gold" />
        <div className={styles.factorList}>{Object.entries(factors).map(([key, val]) => <Score key={key} label={titleCase(key)} value={val} tone={key === "timing" || key === "concentration" ? "red" : "teal"} />)}</div>
        <div className={styles.confidence}>Confidence <strong>{percent(postBoost.confidence, true)}</strong><span>Signal assessment, not a finding of intent</span></div>
      </article>

      <article className={styles.feature} style={{ "--delay": "280ms" } as React.CSSProperties}>
        <FeatureHeader index="05" eyebrow="PHASE 4" title="Account behavior" status={text(valueAt(aggregate, "status"), text(featureFor(rows, ["account_behavior"]).status, "not run"))} />
        <p className={styles.accountSummary}>{text(aggregate.summary, "Behavioral assessment requires sufficient profile and activity data.")}</p>
        <div className={styles.accountTotals}><div><strong>{number(valueAt(accountData, "scoredAccountCount")) ?? assessments.length}</strong><span>scored accounts</span></div><div><strong>{number(valueAt(accountData, "highLikelihoodCount")) ?? accountRows.filter((account) => ["high_likelihood", "high likelihood"].includes(String(firstValue(account, "label", "automation_label")))).length}</strong><span>higher automation signals</span></div></div>
        {accountRows.slice(0, 8).map((account, i) => <div className={styles.accountRow} key={String(firstValue(account, "providerAccountId", "provider_account_id") ?? i)}><span className={styles.avatar}>{text(firstValue(account, "username"), "?").replace(/^@/, "").slice(0, 1).toUpperCase()}</span><div><strong>@{text(firstValue(account, "username"), "account")}</strong><small>{titleCase(firstValue(account, "label", "automation_label"))} · {asArray(firstValue(account, "signals")).length} signals</small></div><Meter value={number(firstValue(account, "score", "automation_score"))} tone="gold" /></div>)}
        {!accountRows.length && <Empty>No account behavior result is attached to this report.</Empty>}
      </article>

      <article className={`${styles.feature} ${styles.featureWide}`} style={{ "--delay": "340ms" } as React.CSSProperties}>
        <FeatureHeader index="06" eyebrow="PHASE 8" title="Media authenticity & reuse" status={mediaPayloads.length ? "assessment available" : "not run"} />
        <div className={styles.mediaOverview}><div><strong>{media.length}</strong><span>media items in source</span></div><div><strong>{deepfakeResults.length}</strong><span>manipulation assessments</span></div><div><strong>{reuseResults.reduce<number>((total, item) => total + asArray(valueAt(item, "matches")).length, 0)}</strong><span>reuse matches</span></div><p>Model outputs and search coverage are uncertain signals; a match or missing match does not establish originality or manipulation.</p></div>
        {mediaPayloads.length ? <div className={styles.mediaResults}>{mediaPayloads.map((item, i) => {
          const isDeepfake = deepfakeResults.includes(item);
          const deepfakeScore = valueAt(item, "models", "deepfake", "score");
          const aiScore = valueAt(item, "models", "aiGenerated", "score");
          const matches = asArray(valueAt(item, "matches"));
          return <div className={styles.mediaResult} key={`${isDeepfake ? "deepfake" : "reuse"}-${String(valueAt(item, "mediaIndex") ?? i)}`}><span className={styles.mediaIcon}>{isDeepfake ? "AI" : "IR"}</span><div><strong>{isDeepfake ? "Deepfake / AI-generated signals" : "Image reuse search"}</strong><small>{titleCase(valueAt(item, "status"))} · {text(valueAt(item, "provider"), isDeepfake ? "Sightengine" : "SerpApi")}{valueAt(item, "cacheHit") === true ? " · cached" : ""}</small>{isDeepfake && <small>Deepfake {percent(deepfakeScore, true)} · AI-generated {percent(aiScore, true)} · {number(valueAt(item, "operations")) ?? "unknown"} operations</small>}{!isDeepfake && matches.slice(0, 3).map((match, j) => <a className={styles.matchLink} key={String(valueAt(match, "id") ?? j)} href={String(valueAt(match, "pageUrl") ?? "#")} target="_blank" rel="noreferrer">{text(valueAt(match, "title"), text(valueAt(match, "domain"), "Image match"))}</a>)}</div><span>{isDeepfake ? `M${number(valueAt(item, "mediaIndex")) === null ? "?" : (number(valueAt(item, "mediaIndex")) ?? 0) + 1}` : `${matches.length} matches`}</span></div>;
        })}</div> : <Empty>No deepfake or image reuse assessment has been saved.</Empty>}
      </article>
    </div>

    <div className={styles.sectionLabel}><span>02 / Collection & caveats</span><i /></div>
    <div className={styles.footGrid}>
      <article className={styles.usagePanel}><div className={styles.panelHeading}><span>PROVIDER USAGE</span><strong>Observed charges</strong></div><div className={styles.usageRows}><div><span>ScrapeBadger · collection</span><strong>{sourceCredits === null ? "Unknown" : `${sourceCredits} credits`}</strong></div><div><span>ScrapeBadger · claim search</span><strong>{observedUsage === null ? "Unknown / not run" : `${observedUsage} credits`}</strong></div><div><span>Narrative searches</span><strong>{number(narrativeUsage.requestCount) ?? 0} requests · {number(narrativeUsage.creditsUsed) === null ? "usage unknown" : `${number(narrativeUsage.creditsUsed)} credits`}</strong></div><div><span>Recorded narrative cache hits</span><strong>{number(narrativeUsage.cacheHits) ?? nestedUsage.filter((entry) => valueAt(entry, "cacheHit") === true).length}</strong></div><div><span>Media calls</span><strong>SerpApi {sumMediaUsage(mediaRuns, "serpapi", "searches")} searches · Sightengine {sumMediaUsage(mediaRuns, "sightengine", "operations")} operations</strong></div></div><p>Only provider-reported usage is shown. Unknown values are not inferred.</p></article>
      <article className={styles.limitPanel}><div className={styles.panelHeading}><span>INTERPRETATION</span><strong>Limits & missing coverage</strong></div>{uniqueLimitations.length ? <ul>{uniqueLimitations.slice(0, 8).map((item) => <li key={item}>{item.replaceAll("_", " ")}</li>)}</ul> : <p>No limitation details were persisted with these results.</p>}<p className={styles.caveat}>Automation, coordination, deepfake, trend, and image reuse outputs describe observed signals within available samples. They do not prove identity, intent, authenticity, or absence of manipulation.</p></article>
    </div>
  </section>;
}

function Empty({ children }: { children: ReactNode }) { return <div className={styles.empty}>{children}<span>Awaiting available evidence</span></div>; }

function sumMediaUsage(runs: Props["mediaRuns"], provider: "serpapi" | "sightengine", key: "searches" | "operations"): string {
  const values = Array.isArray(runs) ? runs : Object.values(asRecord(runs));
  const amounts = values.map((run) => number(valueAt(run, "providerUsage", provider, key))).filter((item): item is number => item !== null);
  return amounts.length ? String(amounts.reduce((a, b) => a + b, 0)) : "unknown";
}
