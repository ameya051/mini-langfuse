import { sql } from "drizzle-orm";
import type {
  ModelMetricsResponse,
  OverviewDay,
  OverviewMetrics,
  OverviewTotals,
} from "@mini-langfuse/shared";
import type { Db } from "@mini-langfuse/shared/db";
import { HttpError } from "../errors";
import { num, numOrNull, rowsOf, usd } from "../lib/sql";

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_RANGE_DAYS = 7;
export const MAX_RANGE_DAYS = 366;

export type Range = { from: Date; to: Date };

/** Fills in a missing range (last 7 days) and rejects reversed or oversized ones. */
export function resolveRange(q: { from?: string; to?: string }, now = new Date()): Range {
  const to = q.to ? new Date(q.to) : now;
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - DEFAULT_RANGE_DAYS * DAY_MS);
  if (from >= to) throw new HttpError(400, "`from` must be before `to`", "invalid_range");
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    throw new HttpError(400, `Range can be at most ${MAX_RANGE_DAYS} days`, "invalid_range");
  }
  return { from, to };
}

/** Every UTC day touched by the range, as YYYY-MM-DD. */
export function utcDays({ from, to }: Range): string[] {
  const days: string[] = [];
  const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  // `to` is exclusive: a range ending exactly at midnight doesn't include that day.
  const lastInstant = to.getTime() - 1;
  for (let t = start; t <= lastInstant; t += DAY_MS) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

type OverviewRow = {
  day: string | null;
  trace_count: number;
  cost_usd: unknown;
  total_tokens: unknown;
  p50: unknown;
  p95: unknown;
  error_count: number;
};

/**
 * Trace-level metrics for the range. Each trace's cost, tokens, error flag and latency are
 * rolled up from its observations, then grouped per UTC day plus one grand total row
 * (grouping sets), so a single scan serves both the cards and the charts.
 */
export async function overviewMetrics(
  db: Db,
  projectId: string,
  range: Range,
): Promise<OverviewMetrics> {
  const from = range.from.toISOString();
  const to = range.to.toISOString();

  const rows = rowsOf<OverviewRow>(
    await db.execute(sql`
      with per_trace as (
        -- A plain join (not a CTE of trace ids) keeps row estimates sane, which lets
        -- Postgres hash-join and skip JIT compilation.
        select
          t.timestamp,
          sum(o.cost_usd) as cost_usd,
          sum(o.total_tokens) as total_tokens,
          coalesce(bool_or(o.level = 'ERROR'), false) as has_error,
          max(coalesce(o.end_time, o.start_time)) as last_end
        from traces t
        left join observations o on o.trace_id = t.id and o.project_id = ${projectId}
        where t.project_id = ${projectId} and t.timestamp >= ${from} and t.timestamp < ${to}
        group by t.id
      ),
      per_day as (
        select
          to_char(timestamp at time zone 'UTC', 'YYYY-MM-DD') as day,
          cost_usd,
          total_tokens,
          has_error,
          case when last_end is null then null
            else greatest(0, extract(epoch from (last_end - timestamp)) * 1000)::float8
          end as latency_ms
        from per_trace
      )
      select
        day,
        count(*)::int as trace_count,
        coalesce(sum(cost_usd), 0) as cost_usd,
        coalesce(sum(total_tokens), 0) as total_tokens,
        percentile_cont(0.5) within group (order by latency_ms) as p50,
        percentile_cont(0.95) within group (order by latency_ms) as p95,
        (count(*) filter (where has_error))::int as error_count
      from per_day
      group by grouping sets ((day), ())
    `),
  );

  const byDay = new Map<string, OverviewRow>();
  let total: OverviewRow | undefined;
  for (const row of rows) {
    if (row.day === null) total = row;
    else byDay.set(row.day, row);
  }

  const daily = utcDays(range).map((date): OverviewDay => {
    const r = byDay.get(date);
    return {
      date,
      traceCount: r?.trace_count ?? 0,
      costUsd: usd(r?.cost_usd) ?? 0,
      totalTokens: num(r?.total_tokens),
      latencyP50Ms: numOrNull(r?.p50),
      latencyP95Ms: numOrNull(r?.p95),
      errorCount: r?.error_count ?? 0,
    };
  });

  const traceCount = total?.trace_count ?? 0;
  const errorCount = total?.error_count ?? 0;
  const totals: OverviewTotals = {
    traceCount,
    costUsd: usd(total?.cost_usd) ?? 0,
    totalTokens: num(total?.total_tokens),
    latencyP50Ms: numOrNull(total?.p50),
    latencyP95Ms: numOrNull(total?.p95),
    errorCount,
    errorRate: traceCount === 0 ? 0 : errorCount / traceCount,
  };

  return { from, to, totals, daily };
}

type ModelRow = {
  model: string;
  calls: number;
  prompt_tokens: unknown;
  completion_tokens: unknown;
  total_tokens: unknown;
  cost_usd: unknown;
  avg_latency_ms: unknown;
};

/** Per-model usage for generations that started in the range, most expensive first. */
export async function modelMetrics(
  db: Db,
  projectId: string,
  range: Range,
): Promise<ModelMetricsResponse> {
  const from = range.from.toISOString();
  const to = range.to.toISOString();
  const rows = rowsOf<ModelRow>(
    await db.execute(sql`
      select
        model,
        count(*)::int as calls,
        coalesce(sum(prompt_tokens), 0) as prompt_tokens,
        coalesce(sum(completion_tokens), 0) as completion_tokens,
        coalesce(sum(total_tokens), 0) as total_tokens,
        coalesce(sum(cost_usd), 0) as cost_usd,
        (avg(extract(epoch from (end_time - start_time)) * 1000)
          filter (where end_time is not null))::float8 as avg_latency_ms
      from observations
      where project_id = ${projectId}
        and type = 'generation'
        and model is not null
        and start_time >= ${from} and start_time < ${to}
      group by model
      order by cost_usd desc, calls desc, model
    `),
  );

  return {
    from,
    to,
    data: rows.map((r) => ({
      model: r.model,
      calls: r.calls,
      promptTokens: num(r.prompt_tokens),
      completionTokens: num(r.completion_tokens),
      totalTokens: num(r.total_tokens),
      costUsd: usd(r.cost_usd) ?? 0,
      avgLatencyMs: numOrNull(r.avg_latency_ms),
    })),
  };
}
