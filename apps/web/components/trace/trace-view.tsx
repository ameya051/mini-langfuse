"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { ObservationRecord, TraceDetail } from "@mini-langfuse/shared/api";
import { ChevronRight, CircleX } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatCost, formatLatency, formatNumber } from "@/lib/format";
import { buildTree, subtreeCost, visibleRows, type TreeNode } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { DetailPanel } from "./detail-panel";
import { TypeIcon, typeMeta } from "./type-icon";
import { Waterfall } from "./waterfall";

export type Timing = { start: number; total: number };

/** Trace start to the end of the last observation; never zero so bars have a scale. */
function timingOf(trace: TraceDetail): Timing {
  let start = new Date(trace.timestamp).getTime();
  let end = start;
  for (const o of trace.observations) {
    const s = new Date(o.startTime).getTime();
    const e = o.endTime ? new Date(o.endTime).getTime() : s;
    start = Math.min(start, s);
    end = Math.max(end, e);
  }
  return { start, total: Math.max(end - start, 1) };
}

export function TraceView({ trace, projectId }: { trace: TraceDetail; projectId: string }) {
  const searchParams = useSearchParams();
  const roots = useMemo(() => buildTree(trace.observations), [trace.observations]);
  const timing = useMemo(() => timingOf(trace), [trace]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const fromUrl = searchParams.get("observation");
    return trace.observations.some((o) => o.id === fromUrl) ? fromUrl : null;
  });

  const rows = visibleRows(roots, collapsed);
  const selected: ObservationRecord | null =
    trace.observations.find((o) => o.id === selectedId) ?? null;

  const select = (id: string | null) => {
    setSelectedId(id);
    // Deep-linkable without a server round trip.
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("observation", id);
    else url.searchParams.delete("observation");
    window.history.replaceState(null, "", url);
  };
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const errorCount = trace.observations.filter((o) => o.level === "ERROR").length;

  return (
    <div className="grid gap-4">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <TypeIcon type="trace" className="size-5" />
          <h1 className="text-xl font-semibold tracking-tight">
            {trace.name ?? "(unnamed trace)"}
          </h1>
          {errorCount > 0 ? (
            <Badge variant="destructive">
              <CircleX /> {errorCount} error{errorCount > 1 ? "s" : ""}
            </Badge>
          ) : null}
          {trace.tags.map((tag) => (
            <Badge key={tag} variant="secondary" className="font-normal">
              {tag}
            </Badge>
          ))}
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Meta label="Started">
            <LocalTime iso={trace.timestamp} pattern="MMM d, yyyy HH:mm:ss.SSS" />
          </Meta>
          <Meta label="Latency">{formatLatency(trace.latencyMs)}</Meta>
          <Meta label="Cost">{formatCost(trace.costUsd)}</Meta>
          <Meta label="Tokens">{formatNumber(trace.totalTokens)}</Meta>
          <Meta label="User">
            {trace.userId ? (
              <Link
                className="hover:underline"
                href={`/p/${projectId}/traces?userId=${encodeURIComponent(trace.userId)}`}
              >
                {trace.userId}
              </Link>
            ) : (
              "–"
            )}
          </Meta>
          <Meta label="Session">
            {trace.sessionId ? (
              <Link
                className="font-mono text-xs hover:underline"
                href={`/p/${projectId}/sessions/${encodeURIComponent(trace.sessionId)}`}
              >
                {trace.sessionId}
              </Link>
            ) : (
              "–"
            )}
          </Meta>
          <Meta label="Trace ID">
            <span className="inline-flex items-center font-mono text-xs">
              {trace.id}
              <CopyButton value={trace.id} label="Copy trace id" className="size-6" />
            </span>
          </Meta>
        </dl>
      </header>

      {trace.observations.length > 0 ? (
        <Waterfall rows={rows} timing={timing} selectedId={selectedId} onSelect={select} />
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(280px,2fr)_3fr]">
        <Card className="gap-0 py-2 lg:sticky lg:top-4">
          <div className="px-3 pt-1 pb-2 text-xs font-medium text-muted-foreground">
            {trace.observations.length} observation{trace.observations.length === 1 ? "" : "s"}
          </div>
          <div role="tree" aria-label="Observations" className="grid px-1">
            <TreeRow
              label={trace.name ?? "Trace"}
              type="trace"
              depth={0}
              duration={trace.latencyMs}
              cost={trace.costUsd}
              selected={selectedId === null}
              onSelect={() => select(null)}
            />
            {rows.map((node) => (
              <TreeRow
                key={node.obs.id}
                label={node.obs.name ?? "(unnamed)"}
                type={node.obs.type}
                depth={node.depth + 1}
                duration={node.obs.type === "event" ? null : node.obs.latencyMs}
                cost={subtreeCost(node)}
                error={node.obs.level === "ERROR"}
                warning={node.obs.level === "WARNING"}
                selected={selectedId === node.obs.id}
                onSelect={() => select(node.obs.id)}
                expandable={node.children.length > 0}
                expanded={!collapsed.has(node.obs.id)}
                onToggle={() => toggle(node.obs.id)}
              />
            ))}
          </div>
        </Card>

        <DetailPanel trace={trace} observation={selected} />
      </div>
    </div>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

function TreeRow({
  label,
  type,
  depth,
  duration,
  cost,
  error,
  warning,
  selected,
  onSelect,
  expandable,
  expanded,
  onToggle,
}: {
  label: string;
  type: TreeNode["obs"]["type"] | "trace";
  depth: number;
  duration: number | null;
  cost: number | null;
  error?: boolean;
  warning?: boolean;
  selected: boolean;
  onSelect: () => void;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-expanded={expandable ? expanded : undefined}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
        if (expandable && e.key === "ArrowLeft" && expanded) onToggle?.();
        if (expandable && e.key === "ArrowRight" && !expanded) onToggle?.();
      }}
      className={cn(
        "flex cursor-pointer items-center gap-1.5 rounded-md py-1.5 pr-2 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50",
        selected && "bg-accent",
      )}
      style={{ paddingLeft: depth * 14 + 4 }}
    >
      {expandable ? (
        <button
          type="button"
          aria-label={expanded ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            onToggle?.();
          }}
          className="rounded-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className={cn("size-3.5 transition-transform", expanded && "rotate-90")} />
        </button>
      ) : (
        <span className="w-3.5 shrink-0" />
      )}
      <TypeIcon type={type} />
      <span className={cn("min-w-0 flex-1 truncate", type === "trace" && "font-medium")}>
        {label}
      </span>
      {error ? (
        <CircleX className="size-3.5 shrink-0 text-status-critical" aria-label="Error" />
      ) : null}
      {warning ? (
        <span className="text-[10px] font-medium text-status-warning" aria-label="Warning">
          WARN
        </span>
      ) : null}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {duration !== null ? formatLatency(duration) : typeMeta[type].label}
      </span>
      {cost !== null ? (
        <span
          className="w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums"
          title={expandable || type === "trace" ? "Includes child observations" : undefined}
        >
          {formatCost(cost)}
        </span>
      ) : (
        <span className="w-14 shrink-0" />
      )}
    </div>
  );
}
