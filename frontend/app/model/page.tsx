"use client";
import { Card, CardBody, CardHeader, Callout, ErrorState, PageHeader, Skeleton, Badge } from "@/components/ui";
import { useApi } from "@/lib/api";
import { bytes, pretty } from "@/lib/format";
import type { ModelInfo } from "@/lib/types";

export default function ModelPage() {
  const { data: m, error, reload } = useApi<ModelInfo>("/api/model");
  if (error) return <ErrorState error={error} retry={reload} />;
  if (!m) return <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>;
  const sp = m.ood.species, co = m.ood.condition;
  const byCrop = m.condition_classes.reduce<Record<string, typeof m.condition_classes>>((a, c) => ((a[c.crop] ||= []).push(c), a), {});
  return (
    <div className="animate-fade-up space-y-6">
      <PageHeader title="Model Information" description={`${m.model_name} — ${m.model_version}. A research candidate, not a validated diagnostic system.`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader title="Architecture" /><CardBody className="space-y-3 text-sm leading-relaxed">
          <p>A single <b>{m.backbone}</b> backbone produces a 1280-dimensional feature vector that feeds <b>two independent linear heads</b>:</p>
          <ul className="list-disc space-y-1 pl-5"><li><b>Species head</b> — {m.species_classes.length} crop species.</li><li><b>Condition head</b> — {m.condition_classes.length} joint crop-condition classes (e.g. “Tomato — Late blight”).</li></ul>
          <p className="text-muted-foreground">The heads do not condition on each other and it is not a multilabel classifier. Their crops can disagree, so the app reports a <i>crop consistency</i> flag instead of enforcing one.</p>
        </CardBody></Card>
        <Card><CardHeader title="Input preprocessing" /><CardBody>
          <ol className="list-decimal space-y-1 pl-5 text-sm"><li>Convert to {m.preprocessing.color}.</li><li>Resize to {m.preprocessing.resize.join(" × ")} (no crop, aspect ratio not preserved).</li><li>Scale to [0, 1] and normalise with ImageNet statistics:</li></ol>
          <p className="mt-2 font-mono text-xs text-muted-foreground">mean {JSON.stringify(m.preprocessing.mean)} · std {JSON.stringify(m.preprocessing.std)}</p>
          <p className="mt-3 text-xs text-muted-foreground">Runs on: {m.device}. Max accepted image: {m.limits.max_single_image_mb} MB single, {m.limits.max_image_mb} MB inside ZIPs, {(m.limits.max_image_pixels / 1e6).toFixed(0)} MP.</p>
        </CardBody></Card>
        <Card><CardHeader title="Species-level rejection — Energy" /><CardBody className="space-y-2 text-sm">
          <p>Score = <code className="rounded bg-muted px-1">−logsumexp(species logits)</code>. Higher means more OOD-like. The image is rejected when the score exceeds the threshold.</p>
          <p className="rounded-lg bg-muted p-3 font-mono text-xs">threshold = {sp.threshold}</p>
          <p className="text-xs text-muted-foreground">Calibration set: {sp.known_samples} known / {sp.unknown_samples} unknown samples → {(sp.known_rejection_rate * 100).toFixed(1)}% known rejected, {(sp.unknown_rejection_rate * 100).toFixed(1)}% unknown rejected.</p>
        </CardBody></Card>
        <Card><CardHeader title="Condition-level rejection — Prototype distance" /><CardBody className="space-y-2 text-sm">
          <p>Score = <code className="rounded bg-muted px-1">1 − max cosine similarity</code> between the image feature and {m.condition_prototype_count} class prototypes. Higher means more OOD-like. Only evaluated if the species gate accepted the image.</p>
          <p className="rounded-lg bg-muted p-3 font-mono text-xs">threshold = {co.threshold}</p>
          <p className="text-xs text-muted-foreground">Calibration set: {co.known_samples} known / {co.unknown_samples} unknown samples → {(co.known_rejection_rate * 100).toFixed(1)}% known rejected, {(co.unknown_rejection_rate * 100).toFixed(1)}% unknown rejected.</p>
        </CardBody></Card>
      </div>

      <Card><CardHeader title="How the two gates combine" /><CardBody className="text-sm">
        <ol className="list-decimal space-y-1 pl-5">
          <li>Species gate rejects → status <code>unknown_species</code>. No species or condition is returned; the condition gate is not run.</li>
          <li>Species accepted, condition gate rejects → status <code>known_species_unknown_condition</code>. A species is returned, the condition label is withheld.</li>
          <li>Both accept → status <code>prediction_available</code>, with a crop-consistency flag.</li>
        </ol>
      </CardBody></Card>

      <Card><CardHeader title="Important limitations" /><CardBody className="space-y-2">
        <Callout tone="warning" title="Condition OOD is weak">The prototype bank represents only <b>{m.condition_prototype_count} of {m.condition_classes.length}</b> condition classes. On the external PlantDoc test the condition detector scored AUROC {co.plantdoc_test_auroc ?? m.evaluation_summary?.ood?.condition?.plantdoc_test_auroc} and rejected none of the unknown diseases. Do not treat its accept/reject decision as reliable.</Callout>
        <Callout tone="info">High classification accuracy does not imply strong OOD detection. Species OOD and condition OOD are separate tasks with separate scores and thresholds.</Callout>
        <Callout tone="info">PlantDoc adaptation used a frozen backbone with trainable heads. Candidate A has lower PlantVillage closed-set accuracy than the original baseline.</Callout>
        <Callout tone="neutral">Predictions are model outputs, not guaranteed agricultural diagnoses. Any change to model, preprocessing, prototypes or thresholds requires re-evaluation.</Callout>
      </CardBody></Card>

      <Card><CardHeader title="Known classes" description="Loaded from class_mappings.json. “Prototype” marks condition classes covered by the OOD prototype bank." /><CardBody className="space-y-4">
        <div><p className="mb-2 text-xs font-medium text-muted-foreground">Species ({m.species_classes.length})</p><div className="flex flex-wrap gap-1.5">{m.species_classes.map((s) => <Badge key={s} tone="neutral" icon={false}>{pretty(s)}</Badge>)}</div></div>
        <div><p className="mb-2 text-xs font-medium text-muted-foreground">Conditions ({m.condition_classes.length})</p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Object.entries(byCrop).map(([crop, cs]) => (
            <div key={crop} className="rounded-lg border p-3"><p className="mb-1.5 text-xs font-semibold">{pretty(crop)}</p>
              <ul className="space-y-1">{cs.map((c) => <li key={c.class_id} className="flex items-center justify-between gap-2 text-xs"><span><span className="mr-1.5 font-mono text-[10px] text-muted-foreground">{c.class_id}</span>{pretty(c.condition)}</span>{c.has_prototype ? <Badge tone="success" icon={false}>prototype</Badge> : <Badge tone="neutral" icon={false}>no prototype</Badge>}</li>)}</ul></div>))}</div></div>
      </CardBody></Card>
    </div>
  );
}
