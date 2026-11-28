"use client";
import { Info } from "lucide-react";
import { useState } from "react";
import type { ClsMetrics, EvalMetrics, OodMetrics } from "@/lib/types";
import { num, pct } from "@/lib/format";
import { ConfusionMatrix, CurveChart, F1Chart, KnownUnknownHistogram } from "./charts";
import { Callout, Card, CardBody, CardHeader, Collapsible, Stat } from "./ui";

function Cls({ title, m }: { title: string; m: ClsMetrics }) {
  const [tab, setTab] = useState<"f1" | "cm" | "table">("f1");
  if (!m.available) return <Callout tone="neutral" title={`${title}: not available`}>No eligible accepted samples.</Callout>;
  return (
    <Card>
      <CardHeader title={`${title} classification`} description={`${m.eligible_subset} · ${m.n} of ${m.n_eligible} eligible images · coverage ${pct(m.coverage)}`} />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Accuracy (accepted)" value={pct(m.accuracy)} />
          <Stat label="Balanced accuracy" value={pct(m.balanced_accuracy)} />
          <Stat label="Macro F1" value={num(m.macro_f1)} />
          <Stat label="Weighted F1" value={num(m.weighted_f1)} />
          <Stat label="Macro precision" value={num(m.macro_precision)} />
          <Stat label="Macro recall" value={num(m.macro_recall)} />
          <Stat label="End-to-end accuracy" value={pct(m.end_to_end_accuracy)} hint={m.end_to_end_note} />
          <Stat label="Coverage" value={pct(m.coverage)} hint="Share of eligible images the model accepted" />
        </div>
        <div className="flex gap-1 text-xs" role="tablist">
          {([["f1", "Per-class F1"], ["cm", "Confusion matrix"], ["table", "Per-class table"]] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-md px-3 py-1.5 ${tab === k ? "bg-primary/12 font-medium text-primary" : "text-muted-foreground hover:bg-muted"}`}>{l}</button>
          ))}
        </div>
        {tab === "f1" && <F1Chart rows={m.per_class!} />}
        {tab === "cm" && <ConfusionMatrix labels={m.confusion_matrix!.labels} matrix={m.confusion_matrix!.matrix} />}
        {tab === "table" && (
          <div className="overflow-auto rounded-lg border"><table className="w-full text-xs">
            <thead className="bg-muted text-left text-muted-foreground"><tr><th className="p-2">Class</th><th className="p-2 text-right">Precision</th><th className="p-2 text-right">Recall</th><th className="p-2 text-right">F1</th><th className="p-2 text-right">Support</th></tr></thead>
            <tbody>{m.per_class!.map((p) => <tr key={p.label} className="border-t"><td className="p-2">{p.label.replace(/\|\|\|/g, " — ").replace(/_/g, " ")}</td><td className="p-2 text-right tabular-nums">{num(p.precision)}</td><td className="p-2 text-right tabular-nums">{num(p.recall)}</td><td className="p-2 text-right tabular-nums">{num(p.f1)}</td><td className="p-2 text-right tabular-nums">{p.support}</td></tr>)}</tbody>
          </table></div>
        )}
      </CardBody>
    </Card>
  );
}

function Ood({ title, m, xLabel }: { title: string; m: OodMetrics; xLabel: string }) {
  if (!m.available) return (
    <Callout tone="neutral" title={`${title}: ranking metrics unavailable`}>{(m.notes ?? []).join(" ") || "Insufficient ground truth."}
      {m.known_rejection_rate != null && <p className="mt-1">Known-sample rejection rate: {pct(m.known_rejection_rate)} · acceptance: {pct(m.known_acceptance_rate)}</p>}
      {m.unknown_rejection_rate != null && <p className="mt-1">Unknown-sample rejection rate: {pct(m.unknown_rejection_rate)}</p>}</Callout>
  );
  return (
    <Card>
      <CardHeader title={title} description={`${m.score_name} · ${m.n_known} ${m.known_label} vs ${m.n_unknown} ${m.unknown_label} samples · larger score = more OOD-like`} />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="AUROC" value={num(m.auroc)} /><Stat label="AUPR" value={num(m.aupr)} hint={`unknown = positive class (prevalence ${pct(m.unknown_prevalence)})`} />
          <Stat label="FPR @ 90% TPR" value={num(m.fpr_at_tpr90)} /><Stat label="FPR @ 95% TPR" value={num(m.fpr_at_tpr95)} />
          <Stat label="Known rejected" value={pct(m.known_rejection_rate)} /><Stat label="Known accepted" value={pct(m.known_acceptance_rate)} />
          <Stat label="Unknown rejected" value={pct(m.unknown_rejection_rate)} />
        </div>
        {m.notes?.map((n) => <Callout key={n} tone="warning">{n}</Callout>)}
        {m.n_excluded_species_rejected ? <Callout tone="info">{m.n_excluded_species_rejected} image(s) were excluded because the species gate rejected them first (no condition score exists).</Callout> : null}
        <div className="grid gap-4 lg:grid-cols-3">
          <div><p className="mb-1 text-xs font-medium">ROC curve</p><CurveChart points={m.roc_curve!} xLabel="False positive rate" yLabel="True positive rate" diagonal name="TPR" /></div>
          <div><p className="mb-1 text-xs font-medium">Precision–recall curve</p><CurveChart points={m.pr_curve!} xLabel="Recall" yLabel="Precision" name="Precision" /></div>
          <div><p className="mb-1 text-xs font-medium">Score distribution</p><KnownUnknownHistogram h={m.histogram!} threshold={m.threshold} xLabel="OOD score" knownName={m.known_label!} unknownName={m.unknown_label!} /></div>
        </div>
      </CardBody>
    </Card>
  );
}

export function EvaluationPanel({ metrics }: { metrics: EvalMetrics }) {
  const s = metrics.scope;
  return (
    <div className="space-y-5">
      <Card><CardBody className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
        <span><b>{s.labelled_and_processed}</b> labelled &amp; processed images</span>
        {Object.entries(s.by_ood_type).map(([k, v]) => <span key={k} className="text-muted-foreground">{k.replace(/_/g, " ")}: <b className="text-foreground">{v}</b></span>)}
        {s.labelled_but_failed > 0 && <span className="text-danger">{s.labelled_but_failed} failed to process</span>}
      </CardBody></Card>
      <Callout tone="info" title="How to read these metrics">
        <ul className="list-disc space-y-0.5 pl-4">{metrics.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      </Callout>
      <Cls title="Species" m={metrics.species_classification} />
      <Cls title="Condition" m={metrics.condition_classification} />
      <Ood title="Species OOD detection" m={metrics.species_ood} xLabel="Energy" />
      <Ood title="Condition OOD detection" m={metrics.condition_ood} xLabel="Prototype distance" />
      {metrics.unavailable.length > 0 && (
        <Collapsible title={<span className="flex items-center gap-2"><Info className="h-4 w-4" />Metrics that could not be calculated ({metrics.unavailable.length})</span>} defaultOpen>
          <ul className="space-y-2 text-sm">{metrics.unavailable.map((u) => <li key={u.metric}><b>{u.metric}</b><span className="text-muted-foreground"> — {u.reason}</span></li>)}</ul>
        </Collapsible>
      )}
    </div>
  );
}
