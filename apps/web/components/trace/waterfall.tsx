"use client";

import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatCost, formatLatency } from "@/lib/format";
import type { TreeNode } from "@/lib/tree";
import { cn } from "@/lib/utils";
import type { Timing } from "./trace-view";
import { TypeIcon, typeMeta } from "./type-icon";

const TICKS = [0, 0.25, 0.5, 0.75, 1];

/**
 * When each observation ran relative to the trace start. Rows follow the tree (same order and
 * collapse state); bars are colored by type, and the type icon repeats that in the label.
 */
export function Waterfall({
  rows,
  timing,
  selectedId,
  onSelect,
}: {
  rows: TreeNode[];
  timing: Timing;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <Card className="gap-0 py-3">
      <div className="flex items-end px-4 pb-1 text-xs text-muted-foreground">
        <span className="w-44 shrink-0 font-medium sm:w-56">Timeline</span>
        <div className="relative h-4 flex-1">
          {TICKS.map((t) => (
            <span
              key={t}
              className={cn(
                "absolute tabular-nums",
                t === 0 ? "left-0" : t === 1 ? "right-0" : "-translate-x-1/2",
              )}
              style={t > 0 && t < 1 ? { left: `${t * 100}%` } : undefined}
            >
              {formatLatency(t * timing.total)}
            </span>
          ))}
        </div>
      </div>
      <div className="max-h-80 overflow-y-auto px-4">
        {rows.map((node) => {
          const o = node.obs;
          const start = new Date(o.startTime).getTime() - timing.start;
          const duration = o.endTime
            ? new Date(o.endTime).getTime() - new Date(o.startTime).getTime()
            : 0;
          const left = (start / timing.total) * 100;
          const width = Math.max((duration / timing.total) * 100, 0.4);
          const isEvent = o.type === "event";
          const selected = selectedId === o.id;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => onSelect(o.id)}
              className={cn(
                "flex w-full items-center rounded-sm py-0.5 text-left text-xs hover:bg-accent",
                selected && "bg-accent",
              )}
            >
              <span
                className="flex w-44 shrink-0 items-center gap-1.5 truncate pr-2 sm:w-56"
                style={{ paddingLeft: node.depth * 12 }}
              >
                <TypeIcon type={o.type} />
                <span className="truncate">{o.name ?? "(unnamed)"}</span>
              </span>
              <span className="relative h-5 flex-1">
                {/* Gridlines at the tick positions. */}
                {TICKS.slice(1, -1).map((t) => (
                  <span
                    key={t}
                    className="absolute inset-y-0 w-px bg-border"
                    style={{ left: `${t * 100}%` }}
                  />
                ))}
                <Tooltip>
                  <TooltipTrigger asChild>
                    {isEvent ? (
                      <span
                        className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px]"
                        style={{ left: `${left}%`, background: typeMeta.event.color }}
                      />
                    ) : (
                      <span
                        className={cn(
                          "absolute top-1/2 h-3 -translate-y-1/2 rounded-[4px]",
                          o.level === "ERROR" &&
                            "ring-2 ring-status-critical ring-offset-1 ring-offset-card",
                        )}
                        style={{
                          left: `${Math.min(left, 99.6)}%`,
                          width: `${Math.min(width, 100 - left)}%`,
                          background: typeMeta[o.type].color,
                        }}
                      />
                    )}
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <div className="font-medium">{o.name ?? "(unnamed)"}</div>
                    <div>
                      {typeMeta[o.type].label} · starts at +{formatLatency(start)}
                      {isEvent ? "" : ` · ${o.endTime ? formatLatency(duration) : "still running"}`}
                      {o.costUsd !== null ? ` · ${formatCost(o.costUsd)}` : ""}
                    </div>
                  </TooltipContent>
                </Tooltip>
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
