"use client";
import { ClipboardPaste, ImagePlus, RefreshCw, ScanSearch, Trash2, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PredictionView } from "@/components/prediction-view";
import { Button, Callout, Card, CardBody, PageHeader, Skeleton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { bytes } from "@/lib/format";
import type { Job, ResultRow } from "@/lib/types";

const OK = ["image/jpeg", "image/png", "image/webp"];
const MAX_MB = 15;

export default function AnalyzePage() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ job: Job; result: ResultRow } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const choose = useCallback((f: File | null | undefined) => {
    if (!f) return;
    setRes(null); setErr(null);
    if (!OK.includes(f.type)) { setErr("Unsupported file type. Please use a JPG, PNG or WEBP image."); return; }
    if (f.size > MAX_MB * 1024 * 1024) { setErr(`Image is larger than ${MAX_MB} MB.`); return; }
    setFile(f);
  }, []);
  useEffect(() => {
    if (!file) { setPreview(null); setDims(null); return; }
    const url = URL.createObjectURL(file); setPreview(url);
    const im = new Image(); im.onload = () => setDims({ w: im.naturalWidth, h: im.naturalHeight }); im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith("image/"));
      const f = item?.getAsFile();
      if (f) { e.preventDefault(); choose(new File([f], f.name && f.name !== "image.png" ? f.name : `pasted-${Date.now()}.${f.type.split("/")[1] || "png"}`, { type: f.type })); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [choose]);

  const analyze = async () => {
    if (!file) return;
    setBusy(true); setErr(null); setRes(null);
    try { const fd = new FormData(); fd.append("file", file); setRes(await api.post("/api/predict", fd)); }
    catch (e) { setErr((e as ApiError).message); } finally { setBusy(false); }
  };
  const clear = () => { setFile(null); setRes(null); setErr(null); if (input.current) input.current.value = ""; };

  return (
    <div className="animate-fade-up">
      <PageHeader title="Single Image Analysis" description="Upload one leaf image to see the species and condition predictions together with the model's rejection decisions." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardBody>
              {!file ? (
                <div role="button" tabIndex={0} aria-label="Upload an image: click, drop or paste" onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                  onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files[0]); }}
                  className={`flex min-h-[260px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${drag ? "border-primary bg-primary/8" : "hover:border-primary/60 hover:bg-muted/50"}`}>
                  <div className="mb-3 rounded-full bg-primary/12 p-3 text-primary"><UploadCloud className="h-7 w-7" /></div>
                  <p className="text-sm font-medium">Drop an image here, or click to browse</p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><ClipboardPaste className="h-3.5 w-3.5" />or press <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px]">Ctrl</kbd>+<kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px]">V</kbd> to paste</p>
                  <p className="mt-3 text-[11px] text-muted-foreground">JPG · PNG · WEBP · up to {MAX_MB} MB</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview!} alt="Selected leaf" className="max-h-[340px] w-full rounded-xl border bg-muted object-contain" />
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">File</dt><dd className="truncate font-medium" title={file.name}>{file.name}</dd>
                    <dt className="text-muted-foreground">Dimensions</dt><dd>{dims ? `${dims.w} × ${dims.h} px` : "…"}</dd>
                    <dt className="text-muted-foreground">Size</dt><dd>{bytes(file.size)}</dd>
                  </dl>
                  <div className="flex gap-2">
                    <Button size="sm" className="flex-1" onClick={() => input.current?.click()}><RefreshCw className="h-3.5 w-3.5" />Replace</Button>
                    <Button size="sm" className="flex-1" onClick={clear}><Trash2 className="h-3.5 w-3.5" />Remove</Button>
                  </div>
                </div>
              )}
              <input ref={input} type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
            </CardBody>
          </Card>
          <Button variant="primary" size="lg" className="w-full" disabled={!file} loading={busy} onClick={analyze}><ScanSearch className="h-4 w-4" />{busy ? "Analysing…" : "Analyze Image"}</Button>
          {err && <Callout tone="danger">{err}</Callout>}
        </div>

        <div className="min-w-0">
          {busy && <div className="space-y-4"><Skeleton className="h-28" /><div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div></div>}
          {!busy && res && (
            <div className="space-y-3 animate-fade-up">
              <PredictionView r={res.result} />
              <p className="text-xs text-muted-foreground">Saved to <Link href={`/history/${res.job.id}`} className="underline">Prediction History</Link>.</p>
            </div>
          )}
          {!busy && !res && (
            <Card><div className="flex flex-col items-center px-6 py-16 text-center">
              <div className="mb-3 rounded-full bg-muted p-3"><ImagePlus className="h-6 w-6 text-muted-foreground" /></div>
              <p className="text-sm font-medium">Results will appear here</p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">You&apos;ll see the predicted crop and condition, each check&apos;s OOD score against its threshold, and the overall decision.</p>
            </div></Card>
          )}
        </div>
      </div>
    </div>
  );
}
