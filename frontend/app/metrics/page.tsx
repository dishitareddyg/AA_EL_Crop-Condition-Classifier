"use client";
import { BarChart3 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EvaluationPanel } from "@/components/evaluation-panel";
import { ReportedMetrics } from "@/components/reported-metrics";
import { Button, Callout, Card, CardBody, CardHeader, EmptyState, ErrorState, PageHeader, Select, Skeleton } from "@/components/ui";
import { ExportBar } from "@/components/job-results";
import { useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { EvalMetrics, Job, ModelInfo } from "@/lib/types";

export default function MetricsPage() {
  const m = useApi<ModelInfo>("/api/model");
  const jobs = useApi<{ jobs: Job[] }>("/api/jobs");
  const evaluated = (jobs.data?.jobs ?? []).filter((j) => j.has_ground_truth && j.evaluation_status === "computed");
  const [sel, setSel] = useState("");
  useEffect(() => { if (!sel && evaluated.length) setSel(evaluated[0].id); }, [evaluated, sel]);
  const met = useApi<{ metrics: EvalMetrics; job: Job }>(sel ? `/api/jobs/${sel}/metrics` : null);
  return (
    <div className="animate-fade-up space-y-8">
      <PageHeader title="Evaluation Metrics" description="Two different things live here: the results reported with the model package, and metrics computed from ground-truth labels you supply with a batch." />
      <section>
        <h2 className="mb-1 text-sm font-semibold">1. Reported model evaluation</h2>
        <p className="mb-3 text-xs text-muted-foreground">Fixed results from the research package (PlantVillage test vs external PlantDoc test). These do not change with your uploads.</p>
        {m.error ? <ErrorState error={m.error} /> : m.data ? <ReportedMetrics summary={m.data.evaluation_summary} /> : <Skeleton className="h-72" />}
      </section>
      <section>
        <h2 className="mb-1 text-sm font-semibold">2. Ground-truth evaluation of your datasets</h2>
        <p className="mb-3 text-xs text-muted-foreground">Computed only for batches uploaded together with a validated ground-truth CSV. Prediction statistics without labels are not accuracy.</p>
        {jobs.error ? <ErrorState error={jobs.error} /> : !jobs.data ? <Skeleton className="h-40" /> : evaluated.length === 0 ? (
          <Card><EmptyState icon={BarChart3} title="No evaluated datasets yet" text="Upload a ZIP with a ground-truth CSV on the Batch page to compute accuracy, F1, AUROC and more." action={<Link href="/batch"><Button variant="primary">Go to batch analysis</Button></Link>} /></Card>
        ) : (
          <div className="space-y-4">
            <Card><CardBody className="flex flex-wrap items-center gap-3">
              <label className="text-xs text-muted-foreground" htmlFor="job-sel">Dataset</label>
              <Select label="Evaluated dataset" value={sel} onChange={setSel} className="min-w-[260px]" options={evaluated.map((j) => ({ value: j.id, label: `${j.name} · ${dateTime(j.created_at)}` }))} />
              {met.data && <div className="ml-auto"><ExportBar job={met.data.job} /></div>}
            </CardBody></Card>
            {met.error ? <ErrorState error={met.error} /> : !met.data ? <Skeleton className="h-60" /> : <EvaluationPanel metrics={met.data.metrics} />}
          </div>
        )}
      </section>
    </div>
  );
}
