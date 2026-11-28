"use client";
import { Boxes, CheckCircle2, Cpu, History, ImageIcon, ScanSearch, ShieldAlert, XCircle } from "lucide-react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ReportedMetrics } from "@/components/reported-metrics";
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, Stat } from "@/components/ui";
import { useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { ModelInfo, Stats } from "@/lib/types";

export default function Overview() {
  const m = useApi<ModelInfo>("/api/model");
  const s = useApi<Stats>("/api/stats", { poll: 8000 });
  const info = m.data;
  const items = info ? [
    ["Model", info.model_name], ["Known crop species", info.species_classes.length], ["Known crop-condition classes", info.condition_classes.length],
    ["Species OOD method", info.ood.species.method], ["Condition OOD method", info.ood.condition.method],
    ["Input resolution", `${info.input_size[0]} × ${info.input_size[1]}`], ["Model version", info.model_version],
  ] : [];
  return (
    <div className="animate-fade-up space-y-8">
      <PageHeader title="AgriVision AI — Intelligent Crop Analysis" description="EfficientNet-B0 multitask model for crop species and crop-condition classification, with rejection of unfamiliar inputs."
        action={<div className="flex gap-2"><Link href="/analyze"><Button variant="primary"><ScanSearch className="h-4 w-4" />Analyze image</Button></Link><Link href="/batch"><Button><Boxes className="h-4 w-4" />Batch dataset</Button></Link></div>} />

      <section aria-labelledby="h-model">
        <h2 id="h-model" className="mb-3 text-sm font-semibold">Model information</h2>
        {m.error ? <ErrorState error={m.error} retry={m.reload} /> : !info ? <div className="grid gap-3 sm:grid-cols-4">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {items.map(([k, v]) => <Card key={k as string} className="p-4"><p className="text-xs text-muted-foreground">{k}</p><p className="mt-1 text-base font-semibold tracking-tight">{v}</p></Card>)}
            <Card className="flex items-center justify-center p-4"><Link href="/model" className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"><Cpu className="h-4 w-4" />Model details →</Link></Card>
          </div>
        )}
      </section>

      <section aria-labelledby="h-eval">
        <h2 id="h-eval" className="mb-3 text-sm font-semibold">Evaluation summary</h2>
        {info ? <ReportedMetrics summary={info.evaluation_summary} /> : <Skeleton className="h-72" />}
      </section>

      <section aria-labelledby="h-act">
        <div className="mb-3 flex items-center justify-between"><h2 id="h-act" className="text-sm font-semibold">Activity summary</h2><span className="text-xs text-muted-foreground">Live from analyses run on this server</span></div>
        {s.error ? <ErrorState error={s.error} retry={s.reload} /> : !s.data ? <Skeleton className="h-40" /> : s.data.total_jobs === 0 ? (
          <Card><EmptyState icon={History} title="No analyses yet" text="Activity counts will appear here after you analyse your first image or dataset." action={<Link href="/analyze"><Button variant="primary">Analyze an image</Button></Link>} /></Card>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <Stat label="Images analysed" value={s.data.total_images.toLocaleString()} icon={ImageIcon} hint={s.data.failed_images ? `${s.data.failed_images} failed` : undefined} />
              <Stat label="Accepted predictions" value={s.data.accepted.toLocaleString()} tone="success" icon={CheckCircle2} />
              <Stat label="Rejected predictions" value={s.data.rejected.toLocaleString()} tone="warning" icon={XCircle} />
              <Stat label="Species OOD detections" value={s.data.species_ood.toLocaleString()} icon={ShieldAlert} />
              <Stat label="Condition OOD detections" value={s.data.condition_ood.toLocaleString()} icon={ShieldAlert} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
              <Card><CardHeader title="Images analysed — last 14 days" /><CardBody>
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={s.data.activity.map((a) => ({ ...a, d: a.date.slice(5) }))} margin={{ left: -20, right: 4, top: 4 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="d" tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} interval={1} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                    <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }} cursor={{ fill: "hsl(var(--muted))" }} formatter={(v: number) => [v, "Images"]} />
                    <Bar dataKey="images" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer></CardBody></Card>
              <Card><CardHeader title="Recent analyses" action={<Link href="/history" className="text-xs text-primary hover:underline">All history</Link>} />
                <ul className="divide-y px-5 pb-2 pt-2">{s.data.recent.map((j) => (
                  <li key={j.id}><Link href={`/history/${j.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-primary">
                    <span className="min-w-0"><span className="block truncate font-medium">{j.name}</span><span className="text-xs text-muted-foreground">{dateTime(j.created_at)} · {j.type === "single" ? "single image" : "batch"}</span></span>
                    <span className="flex shrink-0 gap-1.5"><Badge tone="success">{j.accepted}</Badge><Badge tone="warning">{j.rejected}</Badge></span></Link></li>))}</ul>
                <p className="px-5 pb-3 text-[11px] text-muted-foreground">Badges: accepted · rejected</p></Card>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
