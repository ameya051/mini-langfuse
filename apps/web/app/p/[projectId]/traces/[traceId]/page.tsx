import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { TraceView } from "@/components/trace/trace-view";
import { api } from "@/lib/api";

type Props = { params: Promise<{ projectId: string; traceId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { traceId } = await params;
  return { title: `Trace ${traceId.slice(0, 8)}` };
}

export default async function TracePage({ params }: Props) {
  const { projectId, traceId } = await params;
  const trace = await api.getTrace(projectId, decodeURIComponent(traceId));

  return (
    <>
      <Link
        href={`/p/${projectId}/traces`}
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Traces
      </Link>
      <TraceView trace={trace} projectId={projectId} />
    </>
  );
}
