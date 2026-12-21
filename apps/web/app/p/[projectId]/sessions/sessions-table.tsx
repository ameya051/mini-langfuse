"use client";

import { createColumnHelper } from "@tanstack/react-table";
import type { SessionListItem } from "@mini-langfuse/shared/api";
import { DataTable } from "@/components/data-table";
import { LocalTime } from "@/components/local-time";
import { formatCost, formatNumber } from "@/lib/format";

const col = createColumnHelper<SessionListItem>();

export function SessionsTable({ projectId, data }: { projectId: string; data: SessionListItem[] }) {
  const columns = [
    col.accessor("sessionId", {
      header: "Session",
      cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span>,
    }),
    col.accessor("lastSeen", {
      header: "Last activity",
      cell: (c) => <LocalTime iso={c.getValue()} className="text-muted-foreground" />,
    }),
    col.accessor("userIds", {
      header: "Users",
      cell: (c) => {
        const ids = c.getValue();
        return ids.length === 0 ? (
          <span className="text-muted-foreground">–</span>
        ) : (
          <span>
            {ids.slice(0, 2).join(", ")}
            {ids.length > 2 ? ` +${ids.length - 2}` : ""}
          </span>
        );
      },
    }),
    col.accessor("traceCount", {
      header: "Traces",
      meta: { align: "right" },
      cell: (c) => formatNumber(c.getValue()),
    }),
    col.accessor("totalTokens", {
      header: "Tokens",
      meta: { align: "right" },
      cell: (c) => formatNumber(c.getValue()),
    }),
    col.accessor("costUsd", {
      header: "Cost",
      meta: { align: "right" },
      cell: (c) => formatCost(c.getValue()),
    }),
    col.accessor("firstSeen", {
      header: "Started",
      cell: (c) => <LocalTime iso={c.getValue()} className="text-muted-foreground" />,
    }),
  ];
  return (
    <DataTable
      columns={columns}
      data={data}
      rowHref={(s) => `/p/${projectId}/sessions/${encodeURIComponent(s.sessionId)}`}
      empty="No sessions match. Traces join a session when they share a sessionId."
    />
  );
}
