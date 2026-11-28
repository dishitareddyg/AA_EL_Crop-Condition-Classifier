"use client";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import type { Dist, Hist } from "@/lib/types";
import { pretty } from "@/lib/format";

const C = { primary: "hsl(var(--primary))", accent: "hsl(var(--accent))", warn: "hsl(var(--warning))", danger: "hsl(var(--danger))", info: "hsl(var(--info))", muted: "hsl(var(--muted-foreground))", grid: "hsl(var(--border))" };
export const SERIES = [C.primary, C.accent, C.info, C.warn, C.danger, "hsl(var(--muted-foreground))"];
const tick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
const tip = { contentStyle: { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12, color: "hsl(var(--foreground))" }, itemStyle: { color: "hsl(var(--foreground))" }, labelStyle: { color: "hsl(var(--foreground))", fontWeight: 600 } };

export function NoData({ text = "No data yet" }: { text?: string }) {
  return <div className="flex h-40 items-center justify-center text-xs text-muted-foreground">{text}</div>;
}

export function HBarChart({ data, color = C.primary, labelWidth = 150, max = 12, fmt = pretty }: { data: Dist[]; color?: string; labelWidth?: number; max?: number; fmt?: (s: string) => string }) {
  if (!data.length) return <NoData />;
  const d = data.slice(0, max).map((x) => ({ ...x, label: fmt(x.name) }));
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, d.length * 28 + 20)}>
      <BarChart data={d} layout="vertical" margin={{ left: 0, right: 24, top: 4, bottom: 4 }}>
        <CartesianGrid horizontal={false} stroke={C.grid} />
        <XAxis type="number" allowDecimals={false} tick={tick} />
        <YAxis type="category" dataKey="label" width={labelWidth} tick={tick} interval={0} />
        <Tooltip {...tip} cursor={{ fill: "hsl(var(--muted))" }} formatter={(v: number) => [v, "Images"]} />
        <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]} barSize={14} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export const STATUS_TEXT: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral"; color: string }> = {
  prediction_available: { label: "Prediction available", tone: "success", color: C.primary },
  known_species_unknown_condition: { label: "Condition rejected", tone: "warning", color: C.warn },
  unknown_species: { label: "Unknown crop / species rejected", tone: "danger", color: C.danger },
  failed: { label: "Prediction unavailable", tone: "neutral", color: C.muted },
};

export function StatusDonut({ data }: { data: Dist[] }) {
  if (!data.length) return <NoData />;
  const total = data.reduce((a, b) => a + b.value, 0);
  return (
    <div className="flex flex-col items-center gap-2 sm:flex-row">
      <div className="h-40 w-40 shrink-0">
        <ResponsiveContainer><PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={46} outerRadius={70} paddingAngle={2} stroke="none">
            {data.map((d) => <Cell key={d.name} fill={STATUS_TEXT[d.name]?.color ?? C.muted} />)}
          </Pie>
          <Tooltip {...tip} formatter={(v: number, n: string) => [`${v} (${((v / total) * 100).toFixed(1)}%)`, STATUS_TEXT[n]?.label ?? n]} />
        </PieChart></ResponsiveContainer>
      </div>
      <ul className="space-y-1.5 text-xs">
        {data.map((d) => (
          <li key={d.name} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS_TEXT[d.name]?.color ?? C.muted }} />
            <span>{STATUS_TEXT[d.name]?.label ?? pretty(d.name)}</span><span className="ml-auto pl-3 tabular-nums text-muted-foreground">{d.value} · {((d.value / total) * 100).toFixed(0)}%</span></li>
        ))}
      </ul>
    </div>
  );
}

export function ScoreHistogram({ hist, xLabel }: { hist: Hist | null; xLabel: string }) {
  if (!hist) return <NoData text="No scores available" />;
  const d = hist.bins.map((b) => ({ x: (b.start + b.end) / 2, count: b.count, range: `${b.start.toFixed(3)} – ${b.end.toFixed(3)}` }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={d} margin={{ left: -10, right: 8, top: 14, bottom: 18 }} barCategoryGap={1}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="x" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v) => v.toFixed(2)} tick={tick} label={{ value: xLabel, position: "insideBottom", offset: -12, fontSize: 11, fill: C.muted }} />
        <YAxis allowDecimals={false} tick={tick} />
        <Tooltip {...tip} labelFormatter={(_, p) => p?.[0]?.payload?.range ?? ""} formatter={(v: number) => [v, "Images"]} cursor={{ fill: "hsl(var(--muted))" }} />
        <Bar dataKey="count" fill={C.primary} radius={[2, 2, 0, 0]} />
        {hist.threshold != null && <ReferenceLine x={hist.threshold} stroke={C.danger} strokeDasharray="4 3" label={{ value: "threshold", fill: C.danger, fontSize: 10, position: "top" }} />}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function KnownUnknownHistogram({ h, threshold, xLabel, knownName, unknownName }: { h: { edges: number[]; known: number[]; unknown: number[] }; threshold?: number; xLabel: string; knownName: string; unknownName: string }) {
  const d = h.known.map((k, i) => ({ x: (h.edges[i] + h.edges[i + 1]) / 2, known: k, unknown: h.unknown[i], range: `${h.edges[i].toFixed(3)} – ${h.edges[i + 1].toFixed(3)}` }));
  return (
    <ResponsiveContainer width="100%" height={230}>
      <BarChart data={d} margin={{ left: -10, right: 8, top: 6, bottom: 18 }} barCategoryGap={1}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="x" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v) => v.toFixed(2)} tick={tick} label={{ value: xLabel, position: "insideBottom", offset: -12, fontSize: 11, fill: C.muted }} />
        <YAxis allowDecimals={false} tick={tick} />
        <Tooltip {...tip} labelFormatter={(_, p) => p?.[0]?.payload?.range ?? ""} cursor={{ fill: "hsl(var(--muted))" }} />
        <Legend verticalAlign="top" height={22} wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="known" name={knownName} fill={C.primary} fillOpacity={0.85} />
        <Bar dataKey="unknown" name={unknownName} fill={C.warn} fillOpacity={0.85} />
        {threshold != null && <ReferenceLine x={threshold} stroke={C.danger} strokeDasharray="4 3" label={{ value: "threshold", fill: C.danger, fontSize: 10, position: "top" }} />}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function CurveChart({ points, xLabel, yLabel, diagonal, name }: { points: number[][]; xLabel: string; yLabel: string; diagonal?: boolean; name: string }) {
  const d = points.map(([x, y]) => ({ x, y }));
  return (
    <ResponsiveContainer width="100%" height={230}>
      <LineChart data={d} margin={{ left: -4, right: 12, top: 8, bottom: 18 }}>
        <CartesianGrid stroke={C.grid} />
        <XAxis dataKey="x" type="number" domain={[0, 1]} tick={tick} tickCount={6} label={{ value: xLabel, position: "insideBottom", offset: -12, fontSize: 11, fill: C.muted }} />
        <YAxis type="number" domain={[0, 1]} tick={tick} tickCount={6} label={{ value: yLabel, angle: -90, position: "insideLeft", fontSize: 11, fill: C.muted }} />
        <Tooltip {...tip} formatter={(v: number) => v.toFixed(3)} labelFormatter={(v) => `${xLabel}: ${Number(v).toFixed(3)}`} />
        {diagonal && <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke={C.muted} strokeDasharray="4 4" />}
        <Line dataKey="y" name={name} type="monotone" stroke={C.primary} strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function F1Chart({ rows }: { rows: { label: string; f1: number; support: number }[] }) {
  const d = [...rows].sort((a, b) => b.f1 - a.f1).map((r) => ({ label: pretty(r.label), f1: Number(r.f1.toFixed(3)), support: r.support }));
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, d.length * 24 + 30)}>
      <BarChart data={d} layout="vertical" margin={{ left: 0, right: 24, top: 4, bottom: 4 }}>
        <CartesianGrid horizontal={false} stroke={C.grid} />
        <XAxis type="number" domain={[0, 1]} tick={tick} />
        <YAxis type="category" dataKey="label" width={190} tick={tick} interval={0} />
        <Tooltip {...tip} cursor={{ fill: "hsl(var(--muted))" }} formatter={(v: number, _n, p) => [`${v} (n=${p.payload.support})`, "F1"]} />
        <Bar dataKey="f1" fill={C.primary} radius={[0, 4, 4, 0]} barSize={12} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Row-normalised heat map; each cell shows the raw count and its tooltip the row share. */
export function ConfusionMatrix({ labels, matrix }: { labels: string[]; matrix: number[][] }) {
  const small = labels.length > 14;
  return (
    <div className="overflow-auto rounded-lg border">
      <table className="border-collapse text-[10px]">
        <thead><tr><th className="sticky left-0 z-10 bg-card p-1 text-left text-[10px] font-medium text-muted-foreground">true ↓ / predicted →</th>
          {labels.map((l, j) => <th key={j} className="p-1 align-bottom font-normal text-muted-foreground" title={pretty(l)}><div className="mx-auto max-h-28 overflow-hidden whitespace-nowrap [writing-mode:vertical-rl] rotate-180">{pretty(l)}</div></th>)}</tr></thead>
        <tbody>
          {matrix.map((row, i) => {
            const sum = row.reduce((a, b) => a + b, 0) || 1;
            return (
              <tr key={i}>
                <th scope="row" className="sticky left-0 z-10 max-w-[170px] truncate bg-card px-2 py-0.5 text-left font-normal text-muted-foreground" title={pretty(labels[i])}>{pretty(labels[i])}</th>
                {row.map((v, j) => {
                  const f = v / sum;
                  return <td key={j} title={`True: ${pretty(labels[i])}\nPredicted: ${pretty(labels[j])}\nCount: ${v} (${(f * 100).toFixed(0)}% of row)`}
                    className="text-center tabular-nums" style={{ width: small ? 22 : 34, height: small ? 22 : 30, background: v ? `hsl(var(--primary) / ${0.1 + f * 0.8})` : "transparent", color: f > 0.55 ? "hsl(var(--primary-foreground))" : "hsl(var(--foreground))", outline: i === j ? "1px solid hsl(var(--border))" : undefined }}>{v || ""}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
