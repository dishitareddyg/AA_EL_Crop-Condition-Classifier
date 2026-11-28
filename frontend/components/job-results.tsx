"use client";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Download, FileJson, FileSpreadsheet, FileText, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, download, useApi } from "@/lib/api";
import { ms, num, pct, pretty, dateTime } from "@/lib/format";
import type { EvalMetrics, Job, ResultRow, ResultsPage, Statistics } from "@/lib/types";
import { AuthImage } from "./auth-image";
import { HBarChart, ScoreHistogram, StatusDonut, STATUS_TEXT } from "./charts";
import { EvaluationPanel } from "./evaluation-panel";
import { PredictionView } from "./prediction-view";
import { Badge, Button, Callout, Card, CardBody, CardHeader, Dialog, EmptyState, ErrorState, Select, Skeleton, Stat } from "./ui";
import { Boxes, CheckCircle2, ImageOff, ScanSearch, ShieldAlert, XCircle } from "lucide-react";

const isActive = (j: Job | null) => j?.status === "queued" || j?.status === "running";

export function ExportBar({ job }: { job: Job }) {
  const [busy, setBusy] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const go = async (kind: string) => { setBusy(kind); setErr(null); try { await download(`/api/jobs/${job.id}/export/${kind}`, `agrivision_${job.id}_${kind}`); } catch (e: any) { setErr(e.message); } finally { setBusy(null); } };
  const items = [
    { k: "results.csv", l: "Predictions CSV", I: FileSpreadsheet, show: true },
    { k: "results.json", l: "Full results JSON", I: FileJson, show: true },
    { k: "metrics.json", l: "Evaluation metrics JSON", I: FileJson, show: job.has_ground_truth },
    { k: "report.pdf", l: "Report (PDF)", I: FileText, show: true },
    { k: "report.json", l: "Report (JSON)", I: FileJson, show: true },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.filter((i) => i.show).map(({ k, l, I }) => <Button key={k} size="sm" loading={busy === k} disabled={isActive(job)} onClick={() => go(k)}><I className="h-3.5 w-3.5" />{l}</Button>)}
      {err && <span className="text-xs text-danger">{err}</span>}
    </div>
  );
}

function Summary({ jobId, job }: { jobId: string; job: Job }) {
  const { data, error, loading } = useApi<{ statistics: Statistics }>(`/api/jobs/${jobId}/summary`, { poll: isActive(job) ? 2500 : 0 });
  if (error) return <ErrorState error={error} />;
  if (loading || !data) return <div className="grid gap-3 sm:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  const s = data.statistics;
  return (
    <div className="space-y-5">
      <Callout tone="neutral" title="Prediction statistics — not accuracy">{s.note}</Callout>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total images" value={s.total_images} icon={Boxes} />
        <Stat label="Processed" value={s.processed_ok} icon={ScanSearch} />
        <Stat label="Failed" value={s.failed} tone={s.failed ? "danger" : undefined} icon={ImageOff} />
        <Stat label="Avg inference time" value={ms(s.avg_processing_ms)} />
        <Stat label="Accepted predictions" value={s.accepted} tone="success" icon={CheckCircle2} />
        <Stat label="Rejected predictions" value={s.rejected} tone="warning" icon={XCircle} />
        <Stat label="Species OOD detections" value={s.species_ood_detections} icon={ShieldAlert} hint="Species gate rejected" />
        <Stat label="Condition OOD detections" value={s.condition_ood_detections} icon={ShieldAlert} hint="Condition gate rejected (after species accepted)" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card><CardHeader title="Prediction status distribution" /><CardBody><StatusDonut data={s.status_distribution} /></CardBody></Card>
        <Card><CardHeader title="Predicted crop distribution" description="Species-accepted images" /><CardBody><HBarChart data={s.species_distribution} /></CardBody></Card>
        <Card className="lg:col-span-2"><CardHeader title="Predicted condition distribution" description="Images with an accepted condition prediction" /><CardBody><HBarChart data={s.condition_distribution} labelWidth={230} max={15} /></CardBody></Card>
        <Card><CardHeader title="Species OOD score distribution" description="Energy · all processed images · dashed line = rejection threshold" /><CardBody><ScoreHistogram hist={s.species_score_histogram} xLabel="Energy score" /></CardBody></Card>
        <Card><CardHeader title="Condition OOD score distribution" description="Prototype distance · species-accepted images only" /><CardBody><ScoreHistogram hist={s.condition_score_histogram} xLabel="Prototype distance" /></CardBody></Card>
      </div>
    </div>
  );
}

function Decision({ d, label }: { d: string | null; label: string }) {
  if (d === "accepted") return <Badge tone="success">Accepted</Badge>;
  if (d === "rejected") return <Badge tone="danger">Rejected</Badge>;
  if (d === "not_evaluated") return <Badge tone="neutral" icon={false}>Not evaluated</Badge>;
  return <span className="text-muted-foreground" aria-label={label}>—</span>;
}

type Col = { key: string; label: string; sortable?: boolean; align?: "right" };
const COLS: Col[] = [
  { key: "filename", label: "Image", sortable: true }, { key: "species_prediction", label: "Species", sortable: true },
  { key: "species_confidence", label: "Sp. conf.", sortable: true, align: "right" }, { key: "species_ood_score", label: "Sp. OOD score", sortable: true, align: "right" },
  { key: "species_decision", label: "Sp. decision", sortable: true }, { key: "condition_prediction", label: "Condition", sortable: true },
  { key: "condition_confidence", label: "Cond. conf.", sortable: true, align: "right" }, { key: "condition_ood_score", label: "Cond. OOD score", sortable: true, align: "right" },
  { key: "condition_decision", label: "Cond. decision", sortable: true }, { key: "overall_status", label: "Status", sortable: true }, { key: "processing_ms", label: "Time", sortable: true, align: "right" },
];
const ANY = "__any";

function ResultsTable({ job }: { job: Job }) {
  const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(25);
  const [search, setSearch] = useState(""); const [q, setQ] = useState("");
  const [species, setSpecies] = useState(ANY); const [condition, setCondition] = useState(ANY); const [decision, setDecision] = useState(ANY);
  const [sOod, setSOod] = useState(ANY); const [cOod, setCOod] = useState(ANY);
  const [sort, setSort] = useState("index"); const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [open, setOpen] = useState<ResultRow | null>(null);
  useEffect(() => { const t = setTimeout(() => { setQ(search); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);
  const qs = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), page_size: String(pageSize), sort, order });
    if (q) p.set("search", q); if (species !== ANY) p.set("species", species); if (condition !== ANY) p.set("condition", condition);
    if (decision !== ANY) p.set("decision", decision); if (sOod !== ANY) p.set("species_ood", sOod); if (cOod !== ANY) p.set("condition_ood", cOod);
    return p.toString();
  }, [page, pageSize, q, species, condition, decision, sOod, cOod, sort, order]);
  const { data, error, loading } = useApi<ResultsPage>(`/api/jobs/${job.id}/results?${qs}`, { poll: isActive(job) ? 2500 : 0 });
  const reset = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(1); };
  const toggle = (k: string) => { if (sort === k) setOrder(order === "asc" ? "desc" : "asc"); else { setSort(k); setOrder("asc"); } setPage(1); };
  const pages = data ? Math.max(1, Math.ceil(data.total_filtered / pageSize)) : 1;
  const f = data?.facets;
  const filtersActive = q || species !== ANY || condition !== ANY || decision !== ANY || sOod !== ANY || cOod !== ANY;
  const yn = [{ value: ANY, label: "Any" }, { value: "true", label: "Detected" }, { value: "false", label: "Not detected" }];
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <input aria-label="Search by filename" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search filename…" className="h-9 w-full rounded-lg border bg-card pl-8 pr-3 text-sm" />
          </div>
          <Select label="Filter by predicted crop" value={species} onChange={reset(setSpecies)} options={[{ value: ANY, label: "All crops" }, ...(f?.species ?? []).map((s) => ({ value: s, label: pretty(s) }))]} />
          <Select label="Filter by predicted condition" value={condition} onChange={reset(setCondition)} options={[{ value: ANY, label: "All conditions" }, ...(f?.conditions ?? []).map((s) => ({ value: s, label: pretty(s) }))]} className="max-w-[220px]" />
          <Select label="Filter accepted or rejected" value={decision} onChange={reset(setDecision)} options={[{ value: ANY, label: "Accepted + rejected" }, { value: "accepted", label: "Accepted" }, { value: "rejected", label: "Rejected" }, { value: "failed", label: "Failed" }]} />
          <Select label="Species OOD" value={sOod} onChange={reset(setSOod)} options={yn.map((o) => ({ ...o, label: o.value === ANY ? "Species OOD: any" : `Species OOD: ${o.label.toLowerCase()}` }))} />
          <Select label="Condition OOD" value={cOod} onChange={reset(setCOod)} options={yn.map((o) => ({ ...o, label: o.value === ANY ? "Condition OOD: any" : `Condition OOD: ${o.label.toLowerCase()}` }))} />
          {filtersActive && <Button size="sm" variant="ghost" onClick={() => { setSearch(""); setQ(""); setSpecies(ANY); setCondition(ANY); setDecision(ANY); setSOod(ANY); setCOod(ANY); setPage(1); }}>Clear</Button>}
        </div>
        {error ? <ErrorState error={error} /> : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[1100px] text-xs">
              <thead className="bg-muted text-left text-muted-foreground">
                <tr>{COLS.map((c) => (
                  <th key={c.key} className={`whitespace-nowrap p-2 font-medium ${c.align === "right" ? "text-right" : ""}`} aria-sort={sort === c.key ? (order === "asc" ? "ascending" : "descending") : "none"}>
                    <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => toggle(c.key)}>{c.label}{sort === c.key ? (order === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-40" />}</button>
                  </th>))}</tr>
              </thead>
              <tbody>
                {loading && !data && Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={COLS.length} className="p-2"><Skeleton className="h-6" /></td></tr>)}
                {data?.items.map((r) => (
                  <tr key={r.index} tabIndex={0} onClick={() => setOpen(r)} onKeyDown={(e) => e.key === "Enter" && setOpen(r)} className="cursor-pointer border-t hover:bg-muted/60">
                    <td className="max-w-[220px] truncate p-2 font-medium" title={r.path}>{r.filename}</td>
                    <td className="p-2">{r.species_prediction ? pretty(r.species_prediction) : <span className="text-muted-foreground">—</span>}</td>
                    <td className="p-2 text-right tabular-nums">{pct(r.species_confidence)}</td>
                    <td className="p-2 text-right tabular-nums">{num(r.species_ood_score, 3)}</td>
                    <td className="p-2"><Decision d={r.species_decision} label="no decision" /></td>
                    <td className="max-w-[200px] truncate p-2" title={r.condition_prediction ?? ""}>{r.condition_prediction ? pretty(r.condition_name ?? r.condition_prediction) : <span className="text-muted-foreground">—</span>}</td>
                    <td className="p-2 text-right tabular-nums">{pct(r.condition_confidence)}</td>
                    <td className="p-2 text-right tabular-nums">{num(r.condition_ood_score, 3)}</td>
                    <td className="p-2"><Decision d={r.condition_decision} label="no decision" /></td>
                    <td className="p-2"><Badge tone={STATUS_TEXT[r.overall_status]?.tone ?? "neutral"}>{STATUS_TEXT[r.overall_status]?.label ?? r.overall_status}</Badge></td>
                    <td className="p-2 text-right tabular-nums">{ms(r.processing_ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data && data.items.length === 0 && <EmptyState icon={Search} title={filtersActive ? "No images match these filters" : "No results yet"} text={filtersActive ? "Try clearing a filter." : "Results appear here as images are processed."} />}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{data ? `${data.total_filtered.toLocaleString()} result${data.total_filtered === 1 ? "" : "s"}` : ""}</span>
          <div className="flex items-center gap-2">
            <Select label="Rows per page" value={String(pageSize)} onChange={(v) => { setPageSize(Number(v)); setPage(1); }} options={[10, 25, 50, 100].map((n) => ({ value: String(n), label: `${n} / page` }))} />
            <Button size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <span className="tabular-nums">Page {page} / {pages}</span>
            <Button size="sm" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
      </CardBody>
      <ImageDetail job={job} row={open} onClose={() => setOpen(null)} />
    </Card>
  );
}

export function ImageDetail({ job, row, onClose }: { job: Job; row: ResultRow | null; onClose: () => void }) {
  const { data } = useApi<ResultRow>(row ? `/api/jobs/${job.id}/results/${row.index}` : null);
  return (
    <Dialog open={!!row} onClose={onClose} wide title={row?.path ?? "Image"}>
      {row && (
        <div className="grid gap-5 md:grid-cols-[260px_1fr]">
          <div className="space-y-2">
            {row.thumb ? <AuthImage path={`/api/jobs/${job.id}/thumbnail/${row.index}`} alt={row.filename} className="aspect-square w-full rounded-lg border object-contain bg-muted" /> : <div className="grid aspect-square place-items-center rounded-lg bg-muted"><ImageOff className="h-6 w-6 text-muted-foreground" /></div>}
            <p className="break-all text-xs text-muted-foreground">{row.path}</p>
            {row.ground_truth && (
              <div className="rounded-lg border p-2 text-xs"><p className="mb-1 font-medium">Ground truth</p>
                <p>Type: {pretty(row.ground_truth.ood_type)}</p>{row.ground_truth.species_label && <p>Species: {pretty(row.ground_truth.species_label)}</p>}{row.ground_truth.condition_label && <p>Condition: {pretty(row.ground_truth.condition_label)}</p>}</div>
            )}
          </div>
          {data ? <PredictionView r={data} compact /> : <Skeleton className="h-64" />}
        </div>
      )}
    </Dialog>
  );
}

export function JobProgress({ job, onCancel }: { job: Job; onCancel?: () => void }) {
  const pctDone = job.total ? (job.processed / job.total) * 100 : 0;
  const tone = job.status === "completed" ? "success" : job.status === "failed" ? "danger" : job.status === "cancelled" ? "warning" : "info";
  return (
    <Card><CardBody className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0"><p className="truncate text-sm font-semibold">{job.name}</p><p className="text-xs text-muted-foreground">Job <span className="font-mono">{job.id}</span> · started {dateTime(job.started_at ?? job.created_at)}</p></div>
        <div className="flex items-center gap-2"><Badge tone={tone} icon={false}>{job.status}{job.cancel_requested && isActive(job) ? " (cancelling…)" : ""}</Badge>
          {isActive(job) && onCancel && <Button size="sm" onClick={onCancel} disabled={job.cancel_requested}>Cancel</Button>}</div>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pctDone)} aria-valuemin={0} aria-valuemax={100} aria-label="Batch progress"><div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${pctDone}%` }} /></div>
      <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
        {[["Progress", `${pctDone.toFixed(1)}%`], ["Processed", `${job.processed} / ${job.total}`], ["Successful", job.succeeded], ["Rejected", job.rejected], ["Failed", job.failed]].map(([k, v]) => <div key={k as string}><p className="text-muted-foreground">{k}</p><p className="text-base font-semibold tabular-nums">{v}</p></div>)}
      </div>
      {job.error && <Callout tone="danger">{job.error}</Callout>}
    </CardBody></Card>
  );
}

export function JobResults({ jobId, hideProgress }: { jobId: string; hideProgress?: boolean }) {
  const { data: job, error, reload } = useApi<Job>(`/api/jobs/${jobId}`, { poll: (d) => (d && !isActive(d) ? false : 1000) });
  const [tab, setTab] = useState<"summary" | "results" | "evaluation">("summary");
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  if (error) return <ErrorState error={error} retry={reload} />;
  if (!job) return <Skeleton className="h-40" />;
  const showEval = job.has_ground_truth;
  const tabs = [["summary", "Summary"], ["results", "Results"], ...(showEval ? [["evaluation", "Ground-truth evaluation"]] : [])] as [typeof tab, string][];
  return (
    <div className="space-y-5">
      {!hideProgress && job.type === "batch" && <JobProgress job={job} onCancel={async () => { try { await api.post(`/api/jobs/${job.id}/cancel`); reload(); } catch (e: any) { setCancelErr(e.message); } }} />}
      {cancelErr && <Callout tone="danger">{cancelErr}</Callout>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border bg-card p-0.5 text-sm" role="tablist">
          {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-md px-3 py-1.5 ${tab === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{l}</button>)}
        </div>
        <ExportBar job={job} />
      </div>
      {job.total === 0 || (job.processed === 0 && isActive(job)) ? <EmptyState icon={ScanSearch} title="Waiting for the first results…" text="Results appear as soon as images are processed." /> : <>
        {tab === "summary" && <Summary jobId={job.id} job={job} />}
        {tab === "results" && <ResultsTable job={job} />}
        {tab === "evaluation" && <Evaluation job={job} />}
      </>}
    </div>
  );
}

function Evaluation({ job }: { job: Job }) {
  const { data, error, loading } = useApi<{ metrics: EvalMetrics }>(isActive(job) ? null : `/api/jobs/${job.id}/metrics`);
  if (isActive(job)) return <Callout tone="info">Evaluation metrics are calculated when the analysis finishes.</Callout>;
  if (error) return <ErrorState error={error} />;
  if (loading || !data) return <Skeleton className="h-60" />;
  return <EvaluationPanel metrics={data.metrics} />;
}
