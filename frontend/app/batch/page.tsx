"use client";
import { Archive, CheckCircle2, Download, FileSpreadsheet, Play, Trash2, UploadCloud } from "lucide-react";
import { useRef, useState } from "react";
import { JobResults } from "@/components/job-results";
import { Badge, Button, Callout, Card, CardBody, CardHeader, ConfirmDialog, PageHeader, Progress } from "@/components/ui";
import { api, ApiError, download } from "@/lib/api";
import { bytes, duration } from "@/lib/format";
import type { GtValidation, Inspection, Job } from "@/lib/types";

export default function BatchPage() {
  const zipIn = useRef<HTMLInputElement>(null); const csvIn = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [zip, setZip] = useState<File | null>(null);
  const [upPct, setUpPct] = useState<number | null>(null);
  const [insp, setInsp] = useState<Inspection | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [useGt, setUseGt] = useState(false);
  const [csv, setCsv] = useState<File | null>(null);
  const [gtRep, setGtRep] = useState<GtValidation | null>(null);
  const [validating, setValidating] = useState(false);
  const [starting, setStarting] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const reset = () => { setZip(null); setInsp(null); setCsv(null); setGtRep(null); setUseGt(false); setJob(null); setErr(null); setUpPct(null); };
  const pickZip = async (f: File | undefined | null) => {
    if (!f) return;
    reset();
    if (!/\.zip$/i.test(f.name)) { setErr("Please choose a .zip archive."); return; }
    setZip(f); setUpPct(0);
    try { const fd = new FormData(); fd.append("file", f); setInsp(await api.upload<Inspection>("/api/batch/inspect", fd, setUpPct)); }
    catch (e) { setErr((e as ApiError).message); setZip(null); } finally { setUpPct(null); }
  };
  const validate = async (f: File) => {
    if (!insp) return; setCsv(f); setGtRep(null); setValidating(true); setErr(null);
    try { const fd = new FormData(); fd.append("upload_id", insp.upload_id); fd.append("ground_truth", f); setGtRep(await api.post("/api/evaluation/validate", fd)); }
    catch (e) { setErr((e as ApiError).message); } finally { setValidating(false); }
  };
  const start = async () => {
    if (!insp) return; setStarting(true); setErr(null);
    try {
      const fd = new FormData(); fd.append("upload_id", insp.upload_id); fd.append("name", insp.filename);
      if (useGt && csv) fd.append("ground_truth", csv);
      setJob(await api.post<Job>("/api/batch/jobs", fd));
    } catch (e) { const ae = e as ApiError; setErr(ae.message); if (ae.code === "invalid_ground_truth") setGtRep({ valid: false, errors: ae.details?.errors ?? [], warnings: [], counts: {}, unlabelled_images: 0, n_rows: 0 }); }
    finally { setStarting(false); }
  };
  const canStart = !!insp && insp.valid_images > 0 && (!useGt || (csv && gtRep?.valid));

  if (job) return (
    <div className="animate-fade-up">
      <PageHeader title="Batch Dataset Analysis" description={`Analysing ${job.name}`} action={<Button onClick={() => setConfirmReset(true)}><Archive className="h-4 w-4" />New batch</Button>} />
      <JobResults jobId={job.id} />
      <ConfirmDialog open={confirmReset} onClose={() => setConfirmReset(false)} onConfirm={reset} title="Start a new batch?" text="This analysis keeps running in the background and stays available in Prediction History." confirmLabel="Start new batch" />
    </div>
  );

  return (
    <div className="animate-fade-up">
      <PageHeader title="Batch Dataset Analysis" description="Upload a ZIP of leaf images (nested folders are fine). Optionally add a ground-truth CSV to compute accuracy and OOD-detection metrics." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="1. Upload dataset" description="ZIP archive of JPG / PNG / WEBP images" />
          <CardBody className="space-y-3">
            {!zip ? (
              <div role="button" tabIndex={0} aria-label="Upload ZIP archive" onClick={() => zipIn.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && zipIn.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); pickZip(e.dataTransfer.files[0]); }}
                className={`flex min-h-[200px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${drag ? "border-primary bg-primary/8" : "hover:border-primary/60 hover:bg-muted/50"}`}>
                <div className="mb-3 rounded-full bg-primary/12 p-3 text-primary"><UploadCloud className="h-7 w-7" /></div>
                <p className="text-sm font-medium">Drop a ZIP here, or click to browse</p>
                <p className="mt-1 text-xs text-muted-foreground">Hidden files, __MACOSX and non-images are ignored automatically</p>
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border p-3">
                <Archive className="h-8 w-8 shrink-0 text-primary" />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{zip.name}</p><p className="text-xs text-muted-foreground">{bytes(zip.size)}</p>
                  {upPct != null && <div className="mt-2"><Progress value={upPct * 100} /><p className="mt-1 text-[11px] text-muted-foreground">{upPct < 1 ? `Uploading… ${Math.round(upPct * 100)}%` : "Validating archive…"}</p></div>}</div>
                {upPct == null && <Button size="sm" variant="ghost" aria-label="Remove ZIP" onClick={reset}><Trash2 className="h-4 w-4" /></Button>}
              </div>
            )}
            <input ref={zipIn} type="file" accept=".zip,application/zip" className="sr-only" onChange={(e) => { pickZip(e.target.files?.[0]); e.target.value = ""; }} />
            {err && <Callout tone="danger">{err}</Callout>}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="2. Archive check" description="Validated on the server before any processing" />
          <CardBody>
            {!insp ? <p className="py-10 text-center text-xs text-muted-foreground">Upload a ZIP to see how many valid images it contains.</p> : (
              <div className="space-y-3">
                <div className="flex items-center gap-3"><CheckCircle2 className="h-8 w-8 text-success" /><div><p className="text-2xl font-semibold tabular-nums">{insp.valid_images.toLocaleString()}</p><p className="text-xs text-muted-foreground">valid images detected</p></div></div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <dt className="text-muted-foreground">Unpacked size</dt><dd>{bytes(insp.total_uncompressed_bytes)}</dd>
                  <dt className="text-muted-foreground">Estimated workload</dt><dd>{duration(insp.estimated_seconds)} <span className="text-muted-foreground">(rough)</span></dd>
                  <dt className="text-muted-foreground">Ignored: non-image files</dt><dd>{insp.ignored.non_image}</dd>
                  <dt className="text-muted-foreground">Ignored: hidden / system</dt><dd>{insp.ignored.hidden_or_system}</dd>
                  <dt className="text-muted-foreground">Ignored: unsupported formats</dt><dd>{insp.ignored.unsupported_image_format}</dd>
                  <dt className="text-muted-foreground">Invalid / corrupted images</dt><dd>{insp.invalid_images}</dd>
                </dl>
                {insp.invalid_samples.length > 0 && <Callout tone="warning" title="Some images will be skipped"><ul className="list-disc pl-4 text-xs">{insp.invalid_samples.slice(0, 4).map((s) => <li key={s.path} className="break-all">{s.path}: {s.reason}</li>)}</ul></Callout>}
              </div>
            )}
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="3. Ground truth (optional)" description="Without labels you get prediction statistics only. Labels unlock accuracy, F1, AUROC and related metrics." action={
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium"><input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={useGt} disabled={!insp} onChange={(e) => setUseGt(e.target.checked)} />Evaluate with ground truth</label>} />
          {useGt && (
            <CardBody className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => download("/api/evaluation/template", "ground_truth_template.csv")}><Download className="h-3.5 w-3.5" />Download CSV template</Button>
                <Button size="sm" loading={validating} onClick={() => csvIn.current?.click()}><FileSpreadsheet className="h-3.5 w-3.5" />{csv ? "Replace CSV" : "Choose ground-truth CSV"}</Button>
                {csv && <span className="text-xs text-muted-foreground">{csv.name}</span>}
                <input ref={csvIn} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) validate(f); e.target.value = ""; }} />
              </div>
              <div className="rounded-lg bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
                Columns: <code>image_path, species_label, condition_label, ood_type</code>. <code>ood_type</code> is required for every row:
                <b> known</b> (species + condition labels), <b>unknown_condition</b> (species label only), <b>unknown_species</b> (both labels empty), <b>ambiguous</b> (excluded from metrics).
                Condition labels use the joint format <code>Crop|||Condition</code>. Images with no row are excluded — never treated as negatives.
              </div>
              {gtRep && (gtRep.valid ? (
                <Callout tone="success" title="Ground-truth CSV is valid"><p>{gtRep.n_rows} rows · {Object.entries(gtRep.counts).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(" · ")}</p>{gtRep.warnings.map((w) => <p key={w} className="mt-1 text-warning">{w}</p>)}</Callout>
              ) : (
                <Callout tone="danger" title={`${gtRep.n_errors ?? gtRep.errors.length} validation error(s)`}>
                  <ul className="max-h-48 list-disc space-y-0.5 overflow-auto pl-4 text-xs">{gtRep.errors.slice(0, 50).map((e, i) => <li key={i}>{e.row ? `Row ${e.row}` : "File"}{e.field ? ` · ${e.field}` : ""}: {e.message}</li>)}</ul>
                </Callout>
              ))}
            </CardBody>
          )}
        </Card>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="lg" disabled={!canStart} loading={starting} onClick={start}><Play className="h-4 w-4" />Start batch analysis</Button>
        {insp && useGt && !gtRep?.valid && <Badge tone="warning">Provide a valid CSV, or turn off ground truth</Badge>}
      </div>
    </div>
  );
}
