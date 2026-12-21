import type { Metadata } from "next";
import { CircleCheck, TriangleAlert } from "lucide-react";
import {
  CostByModelChart,
  CostPerDayChart,
  LatencyChart,
  TracesPerDayChart,
} from "@/components/charts/overview-charts";
import { DateRangePicker } from "@/components/date-range-picker";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { api } from "@/lib/api";
import {
  formatCompact,
  formatCost,
  formatLatency,
  formatNumber,
  formatPercent,
} from "@/lib/format";
import { resolveRange, type RangeParams } from "@/lib/ranges";
import { NoTracesYet } from "./no-traces-yet";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<RangeParams>;
}) {
  const { projectId } = await params;
  const range = resolveRange(await searchParams, "7d");
  const bounds = { from: range.from!, to: range.to! };

  const [overview, models] = await Promise.all([
    api.overview(projectId, bounds),
    api.modelUsage(projectId, bounds),
  ]);
  const { totals } = overview;

  // An empty range is normal; an empty project gets the setup instructions instead.
  if (totals.traceCount === 0) {
    const any = await api.listTraces(projectId, { limit: 1 });
    if (any.meta.totalItems === 0) {
      return (
        <>
          <PageHeader title="Overview" />
          <NoTracesYet projectId={projectId} />
        </>
      );
    }
  }

  return (
    <>
      <PageHeader
        title="Overview"
        description="Traces, cost and latency for this project."
        actions={<DateRangePicker label={range.label} activeKey={range.key} />}
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Totals">
        <StatCard
          label="Traces"
          value={formatCompact(totals.traceCount)}
          hint={formatNumber(totals.traceCount)}
        />
        <StatCard label="Total cost" value={formatCost(totals.costUsd)} hint="USD" />
        <StatCard
          label="Tokens"
          value={formatCompact(totals.totalTokens)}
          hint={formatNumber(totals.totalTokens)}
        />
        <StatCard
          label="p95 latency"
          value={formatLatency(totals.latencyP95Ms)}
          hint={`p50 ${formatLatency(totals.latencyP50Ms)}`}
        />
        <StatCard
          label="Error rate"
          value={formatPercent(totals.errorRate)}
          hint={`${formatNumber(totals.errorCount)} traces with an error`}
          icon={
            totals.errorCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-status-critical">
                <TriangleAlert className="size-3.5" aria-hidden /> Errors
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-status-good">
                <CircleCheck className="size-3.5" aria-hidden /> None
              </span>
            )
          }
        />
      </section>

      <section className="mt-3 grid gap-3 lg:grid-cols-2" aria-label="Charts">
        <TracesPerDayChart data={overview.daily} />
        <CostPerDayChart data={overview.daily} />
        <LatencyChart data={overview.daily} />
        <CostByModelChart data={models.data} />
      </section>
    </>
  );
}
