/* LineChart — multi-series line chart on Recharts. */
import { useId, useState } from "react";
import type { ReactNode } from "react";
import {
  LineChart as RLineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";

export interface ChartSeries {
  name: string;
  color: string;
  data: (number | null)[];
  /** Optional SVG dash pattern (e.g. "6 3"); with `marker` it keeps series apart without colour (WCAG 1.4.1). */
  dash?: string;
  /** Optional dot shape; needs `dots`. */
  marker?: "circle" | "square" | "triangle" | "diamond";
}

export interface LineChartProps {
  series: ChartSeries[];
  w?: number;
  h?: number;
  yMin?: number;
  yMax?: number;
  /** One key per point; a line never crosses a change of key. */
  segments?: readonly string[];
  dots?: boolean;
  /** Axis 0.6..1.0, or down to the lowest value rounded down to a tenth. */
  autoRange?: boolean;
  pointLabel?: (i: number) => string;
  renderTooltip?: (i: number) => ReactNode;
  legend?: boolean;
}

export interface SegmentLine {
  dataKey: string;
  name: string;
  color: string;
  dash?: string;
  marker?: ChartSeries["marker"];
}

/** Axis range for autoRange: 0.6..1.0, lower only when a value is below 0.6. */
export function autoRangeOf(series: readonly ChartSeries[]): [number, number] {
  const values = series.flatMap((s) => s.data).filter((v): v is number => v !== null);
  const lowest = values.length ? Math.min(...values) : 1;
  const min = lowest < 0.6 ? Math.floor(Math.round(lowest * 100) / 10) / 10 : 0.6;
  return [min, 1];
}

/**
 * Y ticks at whole tenths so each label (one digit) equals its value: every 0.1 up to a 0.5 range, else every 0.2
 * counted down from the top. The lowest tick is the lower bound of the domain, so it can sit under `lo`.
 */
export function axisTicks(lo: number, hi: number): { ticks: number[]; domain: [number, number] } {
  const step = hi - lo > 0.5 ? 2 : 1;
  const top = Math.round(hi * 10);
  const count = Math.ceil((top - Math.round(lo * 10)) / step);
  const ticks = Array.from({ length: count + 1 }, (_, i) => (top - i * step) / 10).reverse();
  return { ticks, domain: [ticks[0] ?? lo, hi] };
}

/** Runs of equal consecutive keys: [[start, end], ...] (end exclusive). */
export function segmentRuns(n: number, segments?: readonly string[]): [number, number][] {
  const runs: [number, number][] = [];
  let start = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || segments?.[i] !== segments?.[start]) {
      if (i > start) runs.push([start, i]);
      start = i;
    }
  }
  return runs;
}

/** One row per point and one column per series and run; null stays a gap. */
export function buildRows(
  series: readonly ChartSeries[],
  segments?: readonly string[],
): { rows: Record<string, number | null>[]; lines: SegmentLine[] } {
  const n = series[0]?.data.length ?? 0;
  const runs = segments ? segmentRuns(n, segments) : [[0, n] as [number, number]];
  const lines: SegmentLine[] = series.flatMap((s) =>
    runs.map((_, r) => ({ dataKey: `${s.name}#${r}`, name: s.name, color: s.color, dash: s.dash, marker: s.marker })),
  );
  const rows = Array.from({ length: n }, (_, i) => {
    const row: Record<string, number | null> = { i };
    series.forEach((s) => {
      runs.forEach(([a, b], r) => {
        row[`${s.name}#${r}`] = i >= a && i < b ? (s.data[i] ?? null) : null;
      });
    });
    return row;
  });
  return { rows, lines };
}

const MARKER_PATHS: Record<NonNullable<ChartSeries["marker"]>, string> = {
  circle: "M-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0",
  square: "M-4 -4h8v8h-8z",
  triangle: "M0 -5L5 4H-5z",
  diamond: "M0 -5L5 0L0 5L-5 0z",
};

/** A small SVG glyph of the series: its dash pattern and marker, drawn in the series colour. */
function SeriesKey({ s }: { s: ChartSeries }) {
  return (
    <svg width={28} height={10} viewBox="0 0 28 10" aria-hidden="true" data-testid="legend-key" data-dash={s.dash ?? ""} data-marker={s.marker ?? ""}>
      <line x1={0} y1={5} x2={28} y2={5} stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} />
      {s.marker && <path d={MARKER_PATHS[s.marker]} transform="translate(14 5) scale(0.9)" fill={s.color} />}
    </svg>
  );
}

function markerDot(l: SegmentLine, dots: boolean) {
  if (!dots) return false;
  if (!l.marker) return true;
  const d = MARKER_PATHS[l.marker];
  return ({ cx, cy, index, value }: { cx?: number | null; cy?: number | null; index?: number; value?: unknown }) =>
    value == null || !Number.isFinite(cx) || !Number.isFinite(cy) ? <g key={index} /> : (
      <path key={index} d={d} transform={`translate(${cx} ${cy})`} fill={l.color} />
    );
}

function PointButtons({
  n,
  pointLabel,
  active,
  onActive,
  tooltipId,
}: {
  tooltipId: string;
  n: number;
  pointLabel?: (i: number) => string;
  active: number | null;
  onActive: (i: number | null) => void;
}) {
  return (
    <div style={{ position: "absolute", top: 0, bottom: 0, left: 28, right: 14, display: "flex" }}>
      {Array.from({ length: n }, (_, i) => (
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: points are positional and never reorder
          key={i}
          type="button"
          aria-label={pointLabel?.(i) ?? `Point ${i + 1}`}
          aria-describedby={active === i ? tooltipId : undefined}
          onMouseEnter={() => onActive(i)}
          onMouseLeave={() => onActive(null)}
          onFocus={() => onActive(i)}
          onBlur={() => onActive(null)}
          onKeyDown={(e) => e.key === "Escape" && onActive(null)}
          style={{ flex: 1, background: "transparent", border: 0, padding: 0, cursor: "default" }}
        />
      ))}
    </div>
  );
}

export function LineChart({
  series,
  w = 620,
  h = 200,
  yMin = 0.6,
  yMax = 1.0,
  segments,
  dots = false,
  autoRange = false,
  pointLabel,
  renderTooltip,
  legend = false,
}: LineChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const tooltipId = useId();
  const { rows, lines } = buildRows(series, segments);
  const [rangeLo, hi] = autoRange ? autoRangeOf(series) : [yMin, yMax];
  const { ticks, domain } = autoRange ? axisTicks(rangeLo, hi) : { ticks: undefined, domain: [rangeLo, hi] as [number, number] };
  const interactive = Boolean(renderTooltip || pointLabel);
  return (
    <div style={{ width: "100%", maxWidth: w }}>
      <div style={{ position: "relative", width: "100%", height: h }}>
        <ResponsiveContainer width="100%" height="100%">
          <RLineChart data={rows} margin={{ top: 14, right: 14, bottom: 8, left: -10 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="i" hide />
            <YAxis
              domain={domain}
              ticks={ticks}
              tick={{ fontSize: 12, fill: "var(--text-muted)" }}
              tickFormatter={(v: number) => v.toFixed(1)}
              axisLine={false}
              tickLine={false}
              width={38}
            />
            {lines.map((l) => (
              <Line
                key={l.dataKey}
                type="monotone"
                dataKey={l.dataKey}
                name={l.name}
                stroke={l.color}
                strokeWidth={2}
                strokeDasharray={l.dash}
                dot={markerDot(l, dots)}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </RLineChart>
        </ResponsiveContainer>
        {interactive && (
          <PointButtons tooltipId={tooltipId} n={rows.length} pointLabel={pointLabel} active={active} onActive={setActive} />
        )}
        {renderTooltip && active !== null && (
          <div
            id={tooltipId}
            role="tooltip"
            style={{
              position: "absolute",
              top: 4,
              right: 14,
              padding: "6px 8px",
              fontSize: 12,
              background: "var(--bg-elevated, var(--bg-primary))",
              border: "1px solid var(--border)",
              borderRadius: 6,
              pointerEvents: "none",
            }}
          >
            {renderTooltip(active)}
          </div>
        )}
      </div>
      {legend && (
        <div style={{ display: "flex", gap: 12, fontSize: 12, marginTop: 4 }}>
          {series.map((s) => (
            <span key={s.name} style={{ color: s.color, display: "inline-flex", alignItems: "center", gap: 4 }}>
              <SeriesKey s={s} />
              {s.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
