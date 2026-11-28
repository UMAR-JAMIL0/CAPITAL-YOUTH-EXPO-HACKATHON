import styles from "./ActivityTimeline.module.css";

export type ActivityTimelineSeries = {
  key: string;
  label: string;
  color: string;
  kind?: "area" | "line";
};

export type ActivityTimelineBucket = {
  time: string;
  values: Record<string, number | null | undefined>;
};

export type ActivityTimelineProps = {
  buckets: ActivityTimelineBucket[];
  series: ActivityTimelineSeries[];
  accessibleLabel: string;
  emptyMessage?: string;
};

const chart = { left: 58, right: 12, top: 14, bottom: 35, width: 780, height: 300 };
const numberFormat = new Intl.NumberFormat();

function valueFor(bucket: ActivityTimelineBucket, key: string) {
  const value = bucket.values[key];
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function pathFor(points: Array<{ x: number; y: number }>) {
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`).join(" ");
}

function tickLabel(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`;
  if (value >= 10_000) return `${Math.round(value / 1_000)}K`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)}K`;
  return numberFormat.format(value);
}

export default function ActivityTimeline({
  buckets,
  series,
  accessibleLabel,
  emptyMessage = "No activity samples are available for this time range.",
}: ActivityTimelineProps) {
  const hasData = buckets.length > 0 && series.some((item) => buckets.some((bucket) => valueFor(bucket, item.key) > 0));

  if (!hasData) {
    return (
      <figure className={styles.figure}>
        <div className={styles.empty} role="status">
          <span className={styles.emptyMark} aria-hidden="true" />
          <span>{emptyMessage}</span>
        </div>
        <figcaption className={styles.srOnly}>{accessibleLabel}. {emptyMessage}</figcaption>
      </figure>
    );
  }

  const plotWidth = chart.width - chart.left - chart.right;
  const plotHeight = chart.height - chart.top - chart.bottom;
  const maxValue = Math.max(1, ...buckets.flatMap((bucket) => series.map((item) => valueFor(bucket, item.key))));
  const axisMax = Math.ceil(maxValue / 4) * 4 || 4;
  const xAt = (index: number) => chart.left + (buckets.length < 2 ? plotWidth / 2 : (index / (buckets.length - 1)) * plotWidth);
  const yAt = (value: number) => chart.top + plotHeight - (value / axisMax) * plotHeight;
  const xLabelIndexes = buckets.length <= 5
    ? buckets.map((_, index) => index)
    : [...new Set([0, Math.round((buckets.length - 1) / 3), Math.round(((buckets.length - 1) * 2) / 3), buckets.length - 1])];

  return (
    <figure className={styles.figure}>
      <div className={styles.plotWrap}>
        <svg
          className={styles.plot}
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          role="img"
          aria-label={accessibleLabel}
        >
          {[0, 1, 2, 3, 4].map((step) => {
            const value = (axisMax / 4) * step;
            const y = yAt(value);
            return <g key={step}>
              <line className={styles.gridLine} x1={chart.left} x2={chart.width - chart.right} y1={y} y2={y} />
              <text className={styles.axisLabel} x={chart.left - 10} y={y + 3} textAnchor="end">{tickLabel(value)}</text>
            </g>;
          })}
          {xLabelIndexes.map((index) => (
            <text key={`${index}-${buckets[index].time}`} className={styles.axisLabel} x={xAt(index)} y={chart.height - 8} textAnchor={index === 0 ? "start" : index === buckets.length - 1 ? "end" : "middle"}>
              {buckets[index].time}
            </text>
          ))}
          {series.map((item, seriesIndex) => {
            const points = buckets.map((bucket, index) => ({ x: xAt(index), y: yAt(valueFor(bucket, item.key)), value: valueFor(bucket, item.key), time: bucket.time }));
            const linePath = pathFor(points);
            const areaPath = `${linePath} L${points[points.length - 1].x},${yAt(0)} L${points[0].x},${yAt(0)} Z`;
            return <g key={item.key}>
              {item.kind === "area" && <path className={styles.area} d={areaPath} fill={item.color} style={{ animationDelay: `${seriesIndex * 110}ms` }} />}
              <path className={styles.seriesLine} d={linePath} stroke={item.color} style={{ animationDelay: `${seriesIndex * 110}ms` }} />
              {points.map((point, index) => <circle
                key={`${item.key}-${index}`}
                className={styles.point}
                cx={point.x}
                cy={point.y}
                r="3"
                fill={item.color}
              >
                <title>{`${point.time}: ${item.label}, ${numberFormat.format(point.value)}`}</title>
              </circle>)}
            </g>;
          })}
        </svg>
      </div>
      <ul className={styles.legend}>
        {series.map((item) => <li key={item.key}><i style={{ backgroundColor: item.color }} aria-hidden="true" />{item.label}</li>)}
      </ul>
      <figcaption className={styles.srOnly}>{accessibleLabel}</figcaption>
      <table className={styles.srOnly}>
        <caption>{accessibleLabel} data</caption>
        <thead><tr><th scope="col">Time</th>{series.map((item) => <th key={item.key} scope="col">{item.label}</th>)}</tr></thead>
        <tbody>{buckets.map((bucket, index) => <tr key={`${bucket.time}-${index}`}>
          <th scope="row">{bucket.time}</th>
          {series.map((item) => <td key={item.key}>{numberFormat.format(valueFor(bucket, item.key))}</td>)}
        </tr>)}</tbody>
      </table>
    </figure>
  );
}
