"use client";

import Link from "next/link";
import { createColumnHelper } from "@tanstack/react-table";
import type { TraceListItem } from "@mini-langfuse/shared/api";
import { CircleX } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { LocalTime } from "@/components/local-time";
import { ScoreBadges } from "@/components/score-badges";
import { Badge } from "@/components/ui/badge";
import { formatCost, formatLatency, formatNumber } from "@/lib/format";
import { useSetSearchParams } from "@/lib/use-search-params";

const col = createColumnHelper<TraceListItem>();

function FilterLink({ param, value }: { param: string; value: string | null }) {
  const { set } = useSetSearchParams();
  if (!value) return <span className="text-muted-foreground">–</span>;
  return (
    <button
      type="button"
      onClick={() => set({ [param]: value })}
      title={`Only show ${value}`}
      className="max-w-36 truncate text-left hover:underline"
    >
      {value}
    </button>
  );
}

export function TracesTable({ projectId, data }: { projectId: string; data: TraceListItem[] }) {
  const columns = [
    col.display({
      id: "status",
      header: () => <span className="sr-only">Status</span>,
      meta: { className: "w-8 pr-0" },
      cell: ({ row }) =>
        row.original.errorCount > 0 ? (
          <CircleX
            className="size-4 text-status-critical"
            aria-label={`${row.original.errorCount} error(s)`}
          />
        ) : null,
    }),
    col.accessor("timestamp", {
      header: "Timestamp",
      cell: (c) => <LocalTime iso={c.getValue()} className="text-muted-foreground" />,
    }),
    col.accessor("name", {
      header: "Name",
      cell: (c) => <span className="font-medium">{c.getValue() ?? "(unnamed)"}</span>,
    }),
    col.accessor("userId", {
      header: "User",
      cell: (c) => <FilterLink param="userId" value={c.getValue()} />,
    }),
    col.accessor("sessionId", {
      header: "Session",
      cell: (c) => {
        const id = c.getValue();
        return id ? (
          <Link
            href={`/p/${projectId}/sessions/${encodeURIComponent(id)}`}
            className="block max-w-28 truncate font-mono text-xs hover:underline"
            title={id}
          >
            {id}
          </Link>
        ) : (
          <span className="text-muted-foreground">–</span>
        );
      },
    }),
    col.accessor("latencyMs", {
      header: "Latency",
      meta: { align: "right" },
      cell: (c) => formatLatency(c.getValue()),
    }),
    col.accessor("costUsd", {
      header: "Cost",
      meta: { align: "right" },
      cell: (c) => formatCost(c.getValue()),
    }),
    col.accessor("totalTokens", {
      header: "Tokens",
      meta: { align: "right" },
      cell: (c) => formatNumber(c.getValue()),
    }),
    col.accessor("scores", {
      header: "Scores",
      cell: (c) => <ScoreBadges scores={c.getValue()} />,
    }),
    col.accessor("tags", {
      header: "Tags",
      cell: (c) => (
        <div className="flex gap-1">
          {c.getValue().map((tag) => (
            <Badge key={tag} variant="secondary" className="font-normal">
              {tag}
            </Badge>
          ))}
        </div>
      ),
    }),
  ];

  return (
    <DataTable
      columns={columns}
      data={data}
      rowHref={(t) => `/p/${projectId}/traces/${encodeURIComponent(t.id)}`}
    />
  );
}
