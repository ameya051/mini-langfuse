"use client";

import type { ModelMetrics, OverviewDay } from "@mini-langfuse/shared/api";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartCard, LegendItem } from "@/components/charts/chart-card";
import { formatCompact, formatCost, formatLatency, formatNumber } from "@/lib/format";

/*
 * Chart conventions (see "Dashboard charts" in the README): one y-axis per chart, thin bars
 * with 4px rounded data ends, 2px lines, a recessive horizontal grid, colors from the
 * validated categorical slots (--chart-1, --chart-2), hover tooltips, and a table view.
 */

const axisTick = { fill: "var(--chart-axis)", fontSize: 11 };
const grid = <CartesianGrid vertical={false} stroke="var(--chart-grid)" />;

/** "2026-12-14" → "Dec 14" without time zone shifts. */
function dayLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Axis ticks need less precision than values: $28, $1.5, $0.02. */
const costTick = (v: number) =>
  v === 0 ? "$0" : v >= 10 ? `$${Math.round(v)}` : `$${Number(v.toPrecision(2))}`;

type TooltipRow = { label: string; value: string; color?: string };

function TooltipBox({ title, rows }: { title: string; rows: TooltipRow[] }) {
  return (
    <div className="grid min-w-36 gap-1 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <div className="font-medium">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {r.color ? (
              <span className="size-2 rounded-[2px]" style={{ background: r.color }} aria-hidden />
            ) : null}
            {r.label}
          </span>
          <span className="font-medium tabular-nums">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

type TipProps<T> = { active?: boolean; payload?: readonly { payload?: T }[] };

function DailyBars({
  data,
  dataKey,
  label,
  format,
}: {
  data: OverviewDay[];
  dataKey: "traceCount" | "costUsd";
  label: string;
  format: (n: number) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap={2}>
        {grid}
        <XAxis
          dataKey="date"
          tickFormatter={dayLabel}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          minTickGap={16}
        />
        <YAxis
          tickFormatter={(v: number) => (dataKey === "costUsd" ? costTick(v) : format(v))}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          width={56}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={({ active, payload }: TipProps<OverviewDay>) => {
            const d = active ? payload?.[0]?.payload : undefined;
            if (!d) return null;
            return (
              <TooltipBox
                title={dayLabel(d.date)}
                rows={[{ label, value: format(d[dataKey]), color: "var(--chart-1)" }]}
              />
            );
          }}
        />
        <Bar dataKey={dataKey} fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TracesPerDayChart({ data }: { data: OverviewDay[] }) {
  return (
    <ChartCard
      title="Traces per day"
      table={{
        columns: [
          { key: "date", label: "Day (UTC)" },
          { key: "traces", label: "Traces", numeric: true },
          { key: "errors", label: "With errors", numeric: true },
        ],
        rows: data.map((d) => ({
          date: dayLabel(d.date),
          traces: formatNumber(d.traceCount),
          errors: formatNumber(d.errorCount),
        })),
      }}
    >
      <DailyBars data={data} dataKey="traceCount" label="Traces" format={formatCompact} />
    </ChartCard>
  );
}

export function CostPerDayChart({ data }: { data: OverviewDay[] }) {
  return (
    <ChartCard
      title="Cost per day"
      description="USD, from model prices unless the SDK sent a cost"
      table={{
        columns: [
          { key: "date", label: "Day (UTC)" },
          { key: "cost", label: "Cost", numeric: true },
          { key: "tokens", label: "Tokens", numeric: true },
        ],
        rows: data.map((d) => ({
          date: dayLabel(d.date),
          cost: formatCost(d.costUsd),
          tokens: formatNumber(d.totalTokens),
        })),
      }}
    >
      <DailyBars data={data} dataKey="costUsd" label="Cost" format={formatCost} />
    </ChartCard>
  );
}

export function LatencyChart({ data }: { data: OverviewDay[] }) {
  // Direct labels at the right end of each line, next to the last point that has data.
  const lastWithData = (key: "latencyP50Ms" | "latencyP95Ms") =>
    data.reduce((last, d, i) => (d[key] === null ? last : i), -1);
  const endLabel =
    (name: string, color: string, index: number) =>
    (props: { index?: number; x?: number | string; y?: number | string }) => {
      if (props.index !== index || props.x === undefined || props.y === undefined) return null;
      return (
        <text
          x={Number(props.x) + 8}
          y={Number(props.y)}
          dy={4}
          fontSize={11}
          fill="var(--foreground)"
        >
          <tspan fill={color}>●</tspan> {name}
        </text>
      );
    };

  return (
    <ChartCard
      title="Latency per day"
      description="Trace start to end of its last step"
      legend={
        <span className="hidden gap-3 sm:flex">
          <LegendItem color="var(--chart-1)" label="p50" />
          <LegendItem color="var(--chart-2)" label="p95" />
        </span>
      }
      table={{
        columns: [
          { key: "date", label: "Day (UTC)" },
          { key: "p50", label: "p50", numeric: true },
          { key: "p95", label: "p95", numeric: true },
        ],
        rows: data.map((d) => ({
          date: dayLabel(d.date),
          p50: formatLatency(d.latencyP50Ms),
          p95: formatLatency(d.latencyP95Ms),
        })),
      }}
    >
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 8, right: 40, bottom: 0, left: 0 }}>
          {grid}
          <XAxis
            dataKey="date"
            tickFormatter={dayLabel}
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            minTickGap={16}
          />
          <YAxis
            tickFormatter={(v: number) => formatLatency(v)}
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            width={56}
          />
          <Tooltip
            cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1, strokeDasharray: "3 3" }}
            content={({ active, payload }: TipProps<OverviewDay>) => {
              const d = active ? payload?.[0]?.payload : undefined;
              if (!d) return null;
              return (
                <TooltipBox
                  title={dayLabel(d.date)}
                  rows={[
                    { label: "p50", value: formatLatency(d.latencyP50Ms), color: "var(--chart-1)" },
                    { label: "p95", value: formatLatency(d.latencyP95Ms), color: "var(--chart-2)" },
                  ]}
                />
              );
            }}
          />
          <Line
            type="monotone"
            dataKey="latencyP50Ms"
            stroke="var(--chart-1)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
            connectNulls
          >
            <LabelList
              dataKey="latencyP50Ms"
              content={endLabel("p50", "var(--chart-1)", lastWithData("latencyP50Ms"))}
            />
          </Line>
          <Line
            type="monotone"
            dataKey="latencyP95Ms"
            stroke="var(--chart-2)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
            connectNulls
          >
            <LabelList
              dataKey="latencyP95Ms"
              content={endLabel("p95", "var(--chart-2)", lastWithData("latencyP95Ms"))}
            />
          </Line>
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/** Top models by cost; the rest fold into "Other" so the bars stay readable. */
export function CostByModelChart({ data }: { data: ModelMetrics[] }) {
  const TOP = 6;
  const rows = data.slice(0, TOP).map((m) => ({ ...m }));
  const rest = data.slice(TOP);
  if (rest.length > 0) {
    rows.push({
      model: `Other (${rest.length})`,
      calls: rest.reduce((s, m) => s + m.calls, 0),
      promptTokens: rest.reduce((s, m) => s + m.promptTokens, 0),
      completionTokens: rest.reduce((s, m) => s + m.completionTokens, 0),
      totalTokens: rest.reduce((s, m) => s + m.totalTokens, 0),
      costUsd: rest.reduce((s, m) => s + m.costUsd, 0),
      avgLatencyMs: null,
    });
  }

  return (
    <ChartCard
      title="Cost by model"
      description="LLM generations in the range"
      table={{
        columns: [
          { key: "model", label: "Model" },
          { key: "calls", label: "Calls", numeric: true },
          { key: "tokens", label: "Tokens", numeric: true },
          { key: "cost", label: "Cost", numeric: true },
          { key: "latency", label: "Avg latency", numeric: true },
        ],
        rows: data.map((m) => ({
          model: <span className="font-mono text-xs">{m.model}</span>,
          calls: formatNumber(m.calls),
          tokens: formatNumber(m.totalTokens),
          cost: formatCost(m.costUsd),
          latency: formatLatency(m.avgLatencyMs),
        })),
      }}
    >
      {rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          No generations in this range.
        </p>
      ) : (
        <ResponsiveContainer width="100%" height={Math.max(120, rows.length * 34 + 24)}>
          <BarChart
            data={rows}
            layout="vertical"
            margin={{ top: 0, right: 56, bottom: 0, left: 0 }}
            barCategoryGap={6}
          >
            <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
            <XAxis
              type="number"
              tickFormatter={costTick}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              type="category"
              dataKey="model"
              tick={{ ...axisTick, fill: "var(--foreground)" }}
              tickLine={false}
              axisLine={false}
              width={150}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={({ active, payload }: TipProps<ModelMetrics>) => {
                const m = active ? payload?.[0]?.payload : undefined;
                if (!m) return null;
                return (
                  <TooltipBox
                    title={m.model}
                    rows={[
                      { label: "Cost", value: formatCost(m.costUsd), color: "var(--chart-1)" },
                      { label: "Calls", value: formatNumber(m.calls) },
                      { label: "Tokens", value: formatCompact(m.totalTokens) },
                      { label: "Avg latency", value: formatLatency(m.avgLatencyMs) },
                    ]}
                  />
                );
              }}
            />
            <Bar
              dataKey="costUsd"
              fill="var(--chart-1)"
              radius={[0, 4, 4, 0]}
              maxBarSize={20}
              label={{
                position: "right",
                fontSize: 11,
                fill: "var(--chart-axis)",
                formatter: (v: unknown) => formatCost(Number(v)),
              }}
            />
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}
