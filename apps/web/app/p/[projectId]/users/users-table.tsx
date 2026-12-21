"use client";

import { createColumnHelper } from "@tanstack/react-table";
import type { UserListItem } from "@mini-langfuse/shared/api";
import { DataTable } from "@/components/data-table";
import { LocalTime } from "@/components/local-time";
import { formatCost, formatNumber } from "@/lib/format";

const col = createColumnHelper<UserListItem>();

export function UsersTable({ projectId, data }: { projectId: string; data: UserListItem[] }) {
  const columns = [
    col.accessor("userId", {
      header: "User",
      cell: (c) => <span className="font-medium">{c.getValue()}</span>,
    }),
    col.accessor("lastSeen", {
      header: "Last seen",
      cell: (c) => <LocalTime iso={c.getValue()} relative className="text-muted-foreground" />,
    }),
    col.accessor("traceCount", {
      header: "Traces",
      meta: { align: "right" },
      cell: (c) => formatNumber(c.getValue()),
    }),
    col.accessor("sessionCount", {
      header: "Sessions",
      meta: { align: "right" },
      cell: (c) => formatNumber(c.getValue()),
    }),
    col.accessor("totalTokens", {
      header: "Tokens",
      meta: { align: "right" },
      cell: (c) => formatNumber(c.getValue()),
    }),
    col.accessor("costUsd", {
      header: "Total cost",
      meta: { align: "right" },
      cell: (c) => formatCost(c.getValue()),
    }),
    col.accessor("firstSeen", {
      header: "First seen",
      cell: (c) => (
        <LocalTime iso={c.getValue()} pattern="MMM d, yyyy" className="text-muted-foreground" />
      ),
    }),
  ];
  return (
    <DataTable
      columns={columns}
      data={data}
      rowHref={(u) => `/p/${projectId}/traces?userId=${encodeURIComponent(u.userId)}`}
      empty="No users match. Set userId on traces to see them here."
    />
  );
}
