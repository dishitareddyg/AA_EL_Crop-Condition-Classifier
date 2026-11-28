"use client";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { use } from "react";
import { JobResults } from "@/components/job-results";
import { PageHeader } from "@/components/ui";

export default function HistoryDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <div className="animate-fade-up">
      <Link href="/history" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3 w-3" />Prediction History</Link>
      <PageHeader title="Analysis results" description={`Job ${id}`} />
      <JobResults jobId={id} />
    </div>
  );
}
