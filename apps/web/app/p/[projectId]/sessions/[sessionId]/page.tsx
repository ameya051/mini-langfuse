import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, CircleX } from "lucide-react";
import type { SessionTrace } from "@mini-langfuse/shared/api";
import { CopyButton } from "@/components/copy-button";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import { formatCost, formatLatency, formatNumber, preview } from "@/lib/format";
import { asChatMessages } from "@/lib/messages";

type Props = { params: Promise<{ projectId: string; sessionId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { sessionId } = await params;
  return { title: `Session ${decodeURIComponent(sessionId).slice(0, 12)}` };
}

/** The text of a turn: the last user/assistant message of a chat payload, or the value. */
function turnText(value: unknown, role: "user" | "assistant"): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  const messages = asChatMessages(value);
  if (messages) {
    const match = [...messages].reverse().find((m) => m.role === role && m.text);
    if (match?.text) return match.text;
  }
  if (typeof value === "object" && value !== null) {
    for (const key of ["message", "content", "text", "question", "answer", "query"]) {
      const v = (value as Record<string, unknown>)[key];
      if (typeof v === "string") return v;
    }
  }
  return preview(value, 600);
}

export default async function SessionPage({ params }: Props) {
  const { projectId, sessionId: raw } = await params;
  const sessionId = decodeURIComponent(raw);
  const session = await api.getSession(projectId, sessionId);
  const traces = session.traces;
  const totalCost = traces.reduce<number | null>(
    (s, t) => (t.costUsd === null ? s : (s ?? 0) + t.costUsd),
    null,
  );
  const users = [...new Set(traces.map((t) => t.userId).filter(Boolean))];

  return (
    <>
      <Link
        href={`/p/${projectId}/sessions`}
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Sessions
      </Link>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-1 font-mono text-base">
            {sessionId}
            <CopyButton value={sessionId} label="Copy session id" />
          </span>
        }
        description={`${formatNumber(traces.length)} turn${traces.length === 1 ? "" : "s"} · ${formatCost(totalCost)}${users.length ? ` · ${users.join(", ")}` : ""}`}
      />

      <ol className="mx-auto grid max-w-3xl gap-6">
        {traces.map((t, i) => (
          <Turn key={t.id} trace={t} index={i + 1} projectId={projectId} />
        ))}
      </ol>
    </>
  );
}

function Turn({
  trace,
  index,
  projectId,
}: {
  trace: SessionTrace;
  index: number;
  projectId: string;
}) {
  const question = turnText(trace.input, "user");
  const answer = turnText(trace.output, "assistant");
  return (
    <li className="grid gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">#{index}</span>
        <LocalTime iso={trace.timestamp} />
        <span>{trace.name}</span>
        <span>{formatLatency(trace.latencyMs)}</span>
        <span>{formatCost(trace.costUsd)}</span>
        {trace.errorCount > 0 ? (
          <Badge variant="destructive">
            <CircleX /> error
          </Badge>
        ) : null}
        <Link
          href={`/p/${projectId}/traces/${encodeURIComponent(trace.id)}`}
          className="ml-auto inline-flex items-center gap-0.5 hover:text-foreground"
        >
          Open trace <ArrowUpRight className="size-3" />
        </Link>
      </div>
      {question ? (
        <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2 text-sm whitespace-pre-wrap text-primary-foreground">
          {question}
        </div>
      ) : null}
      {answer ? (
        <div className="mr-auto max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-4 py-2 text-sm whitespace-pre-wrap">
          {answer}
        </div>
      ) : (
        <div className="mr-auto rounded-2xl border border-dashed px-4 py-2 text-sm text-muted-foreground">
          No output recorded
        </div>
      )}
    </li>
  );
}
