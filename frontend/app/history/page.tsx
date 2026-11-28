"use client";
import { ArrowRight, History, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, PageHeader, Skeleton, Toast } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { Job } from "@/lib/types";

const evalBadge = (j: Job) => j.evaluation_status === "computed" ? <Badge tone="success">Evaluated</Badge> : j.evaluation_status === "pending" ? <Badge tone="info" icon={false}>Pending</Badge> : j.evaluation_status === "failed" ? <Badge tone="danger">Failed</Badge> : <Badge tone="neutral" icon={false}>No ground truth</Badge>;
const statusTone = (s: string) => (s === "completed" ? "success" : s === "failed" ? "danger" : s === "cancelled" ? "warning" : "info") as any;

export default function HistoryPage() {
  const { data, error, loading, reload } = useApi<{ jobs: Job[] }>("/api/jobs", { poll: 5000 });
  const [del, setDel] = useState<Job | null>(null); const [toast, setToast] = useState<string | null>(null);
  return (
    <div className="animate-fade-up">
      <PageHeader title="Prediction History" description="Analyses are stored on the server and removed automatically after the configured retention period." />
      {error ? <ErrorState error={error} retry={reload} /> : loading ? <Skeleton className="h-48" /> : !data?.jobs.length ? (
        <Card><EmptyState icon={History} title="No analyses yet" text="Run a single-image or batch analysis and it will appear here." action={<Link href="/analyze"><Button variant="primary">Analyze an image</Button></Link>} /></Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr className="border-b">{["Date", "Type", "Dataset / image", "Processed", "Accepted", "Rejected", "Evaluation", ""].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {data.jobs.map((j) => (
                <tr key={j.id} className="border-b last:border-0 hover:bg-muted/50">
                  <td className="whitespace-nowrap p-3 text-xs">{dateTime(j.created_at)}</td>
                  <td className="p-3"><Badge tone="neutral" icon={false}>{j.type === "single" ? "Single image" : "Batch"}</Badge></td>
                  <td className="max-w-[260px] p-3"><p className="truncate font-medium" title={j.name}>{j.name}</p>{j.status !== "completed" && <Badge tone={statusTone(j.status)} icon={false} className="mt-0.5">{j.status}</Badge>}</td>
                  <td className="p-3 tabular-nums">{j.processed}{j.total !== j.processed && ` / ${j.total}`}{j.failed > 0 && <span className="text-danger"> ({j.failed} failed)</span>}</td>
                  <td className="p-3 tabular-nums">{j.accepted}</td><td className="p-3 tabular-nums">{j.rejected}</td>
                  <td className="p-3">{evalBadge(j)}</td>
                  <td className="whitespace-nowrap p-3 text-right">
                    <Link href={`/history/${j.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">View results<ArrowRight className="h-3 w-3" /></Link>
                    <button aria-label={`Delete ${j.name}`} className="ml-3 rounded p-1 text-muted-foreground hover:bg-muted hover:text-danger" onClick={() => setDel(j)}><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>))}
            </tbody>
          </table>
        </Card>
      )}
      <ConfirmDialog danger open={!!del} onClose={() => setDel(null)} title="Delete this analysis?" text={`“${del?.name}” and its stored results and thumbnails will be permanently removed.`} confirmLabel="Delete"
        onConfirm={async () => { try { await api.del(`/api/jobs/${del!.id}`); setToast("Analysis deleted"); reload(); } catch (e: any) { setToast(e.message); } }} />
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
