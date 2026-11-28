"use client";
import { AlertTriangle, CheckCircle2, HelpCircle, Layers, ShieldQuestion, XCircle } from "lucide-react";
import type { ResultRow } from "@/lib/types";
import { ms, num, pct, pretty } from "@/lib/format";
import { Badge, Callout, Card, CardBody, CardHeader, Collapsible } from "./ui";
import { STATUS_TEXT } from "./charts";

/* Plain-language text for each status returned by inference.py. Presentation only: no decision logic. */
const EXPLAIN: Record<string, { title: string; body: string; Icon: React.ElementType }> = {
  prediction_available: { title: "Prediction available", Icon: CheckCircle2,
    body: "The image passed both the species check and the condition check, so the model returned a crop-condition prediction." },
  unknown_species: { title: "Unknown crop / species rejected", Icon: XCircle,
    body: "The species check judged this image as unfamiliar, so no species or condition prediction was produced. The condition check was not run." },
  known_species_unknown_condition: { title: "Condition rejected", Icon: ShieldQuestion,
    body: "The species was accepted, but the condition check judged the image as unfamiliar, so the condition prediction was withheld." },
  failed: { title: "Prediction unavailable", Icon: HelpCircle, body: "This image could not be processed." },
};

function Gate({ label, decision }: { label: string; decision: string | null }) {
  if (decision === "accepted") return <Badge tone="success">{label} accepted</Badge>;
  if (decision === "rejected") return <Badge tone="danger">{label} rejected</Badge>;
  return <Badge tone="neutral">{label} not evaluated</Badge>;
}
function Row({ k, v, hint }: { k: string; v: React.ReactNode; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b py-2 last:border-0">
      <dt className="text-xs text-muted-foreground">{k}{hint && <span className="block text-[10px] opacity-80">{hint}</span>}</dt>
      <dd className="text-right text-sm font-medium tabular-nums">{v}</dd>
    </div>
  );
}

export function PredictionView({ r, compact }: { r: ResultRow; compact?: boolean }) {
  const st = STATUS_TEXT[r.overall_status] ?? STATUS_TEXT.failed;
  const ex = EXPLAIN[r.overall_status] ?? EXPLAIN.failed;
  if (r.status === "failed") return <Callout tone="danger" title="Prediction unavailable">{r.error ?? "This image could not be processed."}</Callout>;
  const speciesBlank = r.species_prediction == null;
  return (
    <div className="space-y-4">
      <Card className={st.tone === "success" ? "border-success/40" : st.tone === "danger" ? "border-danger/40" : "border-warning/40"}>
        <CardBody className="flex gap-3">
          <ex.Icon className={`mt-0.5 h-6 w-6 shrink-0 ${st.tone === "success" ? "text-success" : st.tone === "danger" ? "text-danger" : "text-warning"}`} />
          <div>
            <p className="text-xs text-muted-foreground">Overall prediction status</p>
            <p className="text-lg font-semibold tracking-tight">{ex.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{ex.body}</p>
            <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">status = {r.overall_status}</p>
          </div>
        </CardBody>
      </Card>

      <div className={compact ? "space-y-4" : "grid gap-4 md:grid-cols-2"}>
        <Card>
          <CardHeader title="A. Species prediction" action={<Gate label="Species" decision={r.species_decision} />} />
          <CardBody>
            <p className="text-xl font-semibold tracking-tight">{speciesBlank ? "No species prediction" : pretty(r.species_prediction)}</p>
            {speciesBlank && <p className="text-xs text-muted-foreground">The species gate rejected this image, so inference.py withholds a species label.</p>}
            <dl className="mt-2">
              <Row k="Species confidence" v={pct(r.species_confidence)} hint="Softmax probability of the predicted species" />
              <Row k="Species OOD score (energy)" v={num(r.species_ood_score, 4)} hint="Raw score, not a probability. Higher = more OOD-like" />
              <Row k="Species OOD threshold" v={num(r.species_threshold, 4)} hint="Rejected if score > threshold" />
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="B. Condition prediction" action={<Gate label="Condition" decision={r.condition_decision} />} />
          <CardBody>
            <p className="text-xl font-semibold tracking-tight">{r.condition_prediction ? pretty(r.condition_name ?? r.condition_prediction) : "No condition prediction"}</p>
            {r.condition_prediction && <p className="text-xs text-muted-foreground">Joint class: {pretty(r.condition_prediction)}</p>}
            {r.condition_decision === "not_evaluated" && <p className="text-xs text-muted-foreground">The condition check does not run when the species gate rejects an image.</p>}
            {r.condition_decision === "rejected" && <p className="text-xs text-muted-foreground">The condition gate rejected this image, so inference.py withholds the condition label.</p>}
            <dl className="mt-2">
              <Row k="Condition confidence" v={pct(r.condition_confidence)} hint="Softmax probability of the predicted joint class" />
              <Row k="Condition OOD score (prototype distance)" v={num(r.condition_ood_score, 4)} hint="1 − max cosine similarity. Higher = more OOD-like" />
              <Row k="Condition OOD threshold" v={num(r.condition_threshold, 4)} hint="Rejected if score > threshold" />
            </dl>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="D. Additional information" />
        <CardBody>
          <dl className="grid gap-x-8 sm:grid-cols-2">
            <Row k="Crop / condition consistency" v={r.crop_consistent == null ? <span className="text-muted-foreground">not available</span> : r.crop_consistent ? <Badge tone="success">Consistent</Badge> : <Badge tone="warning">Mismatch</Badge>}
              hint="The two heads are independent; this compares their crops" />
            <Row k="Model processing time" v={ms(r.processing_ms)} />
            <Row k="Image dimensions" v={r.width ? `${r.width} × ${r.height} px` : "—"} />
            <Row k="Model input" v="224 × 224 RGB" />
          </dl>
          <div className="mt-3 space-y-2">
            {r.crop_consistent === false && <Callout tone="warning" title="Crop mismatch">The species head predicted {pretty(r.species_prediction)} but the condition head predicted a {pretty(r.condition_crop)} class. Treat this result with extra caution.</Callout>}
            {r.condition_decision != null && r.condition_decision !== "not_evaluated" && (
              <Callout tone="warning" title="Condition check has limited reliability">The condition rejection check covers 19 of 31 condition classes and performed weakly on the external PlantDoc evaluation (it rejected 0 of 31 unknown diseases). A condition “accepted” decision does not confirm the diagnosis.</Callout>
            )}
            <Callout tone="neutral">Model output only — not a guaranteed agricultural diagnosis.</Callout>
          </div>
        </CardBody>
      </Card>

      <Collapsible title={<span className="flex items-center gap-2"><Layers className="h-4 w-4" />Technical details (raw model response)</span>}>
        <p className="mb-2 text-xs text-muted-foreground">Exactly as returned by <code>CropConditionPredictor.predict()</code>.</p>
        <pre className="max-h-80 overflow-auto rounded-lg bg-muted p-3 font-mono text-[11px] leading-relaxed">{JSON.stringify(r.raw ?? {}, null, 2)}</pre>
      </Collapsible>
    </div>
  );
}
