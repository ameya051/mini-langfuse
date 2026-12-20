"use client";

import type { ObservationRecord, ScoreRecord, TraceDetail } from "@mini-langfuse/shared/api";
import { CircleX, TriangleAlert } from "lucide-react";
import { IOView } from "@/components/io-view";
import { JsonViewer } from "@/components/json-viewer";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatCost, formatLatency, formatNumber } from "@/lib/format";
import { TypeIcon, typeMeta } from "./type-icon";

/** Right-hand panel: the trace itself (nothing selected) or the selected observation. */
export function DetailPanel({
  trace,
  observation,
}: {
  trace: TraceDetail;
  observation: ObservationRecord | null;
}) {
  if (!observation) {
    return (
      <Card className="gap-5 px-5">
        <PanelTitle type="trace" name={trace.name ?? "Trace"} />
        <IOView label="Input" value={trace.input} />
        <IOView label="Output" value={trace.output} />
        <Scores scores={trace.scores} title="Scores" />
        <Metadata value={trace.metadata} />
      </Card>
    );
  }

  const o = observation;
  const scores = trace.scores.filter((s) => s.observationId === o.id);
  const isGeneration = o.type === "generation";

  return (
    <Card className="gap-5 px-5" key={o.id}>
      <PanelTitle type={o.type} name={o.name ?? "(unnamed)"} />

      {o.level === "ERROR" || o.level === "WARNING" || o.statusMessage ? (
        <div
          className={
            o.level === "ERROR"
              ? "flex gap-2 rounded-md border border-status-critical/40 bg-status-critical/10 p-3 text-sm"
              : "flex gap-2 rounded-md border p-3 text-sm"
          }
        >
          {o.level === "ERROR" ? (
            <CircleX className="mt-0.5 size-4 shrink-0 text-status-critical" aria-hidden />
          ) : o.level === "WARNING" ? (
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden />
          ) : null}
          <div>
            <span className="font-medium">{o.level}</span>
            {o.statusMessage ? (
              <span className="text-muted-foreground"> · {o.statusMessage}</span>
            ) : null}
          </div>
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
        <Stat label="Start">
          <LocalTime iso={o.startTime} pattern="HH:mm:ss.SSS" />
        </Stat>
        {o.type !== "event" ? (
          <Stat label="Duration">{o.endTime ? formatLatency(o.latencyMs) : "Not ended"}</Stat>
        ) : null}
        {isGeneration ? (
          <>
            <Stat label="Model">
              <span className="font-mono text-xs">{o.model ?? "–"}</span>
            </Stat>
            <Stat label="Tokens (in / out)">
              {formatNumber(o.promptTokens)} / {formatNumber(o.completionTokens)}
            </Stat>
            <Stat label="Total tokens">{formatNumber(o.totalTokens)}</Stat>
            <Stat label="Cost">{formatCost(o.costUsd)}</Stat>
          </>
        ) : null}
      </dl>

      <IOView label="Input" value={o.input} />
      <IOView label="Output" value={o.output} />
      {o.modelParameters && Object.keys(o.modelParameters).length > 0 ? (
        <section className="grid gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Model parameters</h3>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(o.modelParameters).map(([k, v]) => (
              <Badge key={k} variant="outline" className="font-mono font-normal">
                {k}: {typeof v === "object" ? JSON.stringify(v) : String(v)}
              </Badge>
            ))}
          </div>
        </section>
      ) : null}
      {scores.length > 0 ? <Scores scores={scores} title="Scores" /> : null}
      <Metadata value={o.metadata} />
    </Card>
  );
}

function PanelTitle({ type, name }: { type: ObservationRecord["type"] | "trace"; name: string }) {
  return (
    <div className="flex items-center gap-2">
      <TypeIcon type={type} className="size-4" />
      <h2 className="truncate font-semibold">{name}</h2>
      <Badge variant="outline" className="font-normal">
        {typeMeta[type].label}
      </Badge>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

function Metadata({ value }: { value: Record<string, unknown> | null }) {
  if (!value || Object.keys(value).length === 0) return null;
  return (
    <section className="grid gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">Metadata</h3>
      <div className="rounded-lg border p-3">
        <JsonViewer value={value} />
      </div>
    </section>
  );
}

const sourceLabel: Record<ScoreRecord["source"], string> = {
  api: "API",
  eval: "Eval",
  manual: "Manual",
};

function Scores({ scores, title }: { scores: ScoreRecord[]; title: string }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {scores.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No scores yet. Send them with <code className="font-mono text-xs">trace.score()</code>.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {scores.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
              <div className="grid gap-0.5">
                <span className="font-medium">{s.name}</span>
                {s.comment ? (
                  <span className="text-xs text-muted-foreground">{s.comment}</span>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge variant="secondary" className="font-normal">
                  {sourceLabel[s.source]}
                </Badge>
                <span className="font-medium tabular-nums">
                  {s.value !== null ? s.value : (s.stringValue ?? "–")}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
