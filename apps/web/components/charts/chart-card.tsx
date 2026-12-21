"use client";

import { ChartColumn, Table2 } from "lucide-react";
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type TableView = {
  columns: { key: string; label: string; numeric?: boolean }[];
  rows: Record<string, React.ReactNode>[];
};

/**
 * A chart with a title and a chart/table switch. The table carries the same numbers for
 * screen readers and for anyone who can't tell series colors apart.
 */
export function ChartCard({
  title,
  description,
  table,
  children,
  className,
  legend,
}: {
  title: string;
  description?: string;
  table: TableView;
  children: React.ReactNode;
  className?: string;
  legend?: React.ReactNode;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <Card className={cn("gap-3", className)}>
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div className="grid gap-1">
          <CardTitle>{title}</CardTitle>
          {description ? (
            <CardDescription className="text-xs">{description}</CardDescription>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          {view === "chart" ? legend : null}
          <div className="inline-flex rounded-md border p-0.5" role="radiogroup" aria-label="View">
            {(
              [
                ["chart", ChartColumn, "Chart"],
                ["table", Table2, "Table"],
              ] as const
            ).map(([key, Icon, label]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={view === key}
                aria-label={`${label} view`}
                title={`${label} view`}
                onClick={() => setView(key)}
                className={cn(
                  "inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground",
                  view === key && "bg-accent text-foreground",
                )}
              >
                <Icon className="size-3.5" />
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {view === "chart" ? (
          children
        ) : (
          <div className="max-h-64 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {table.columns.map((c) => (
                    <TableHead key={c.key} className={cn(c.numeric && "text-right")}>
                      {c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.rows.map((row, i) => (
                  <TableRow key={i}>
                    {table.columns.map((c) => (
                      <TableCell key={c.key} className={cn(c.numeric && "text-right tabular-nums")}>
                        {row[c.key]}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="h-0.5 w-3 rounded-full" style={{ background: color }} aria-hidden />
      {label}
    </span>
  );
}
