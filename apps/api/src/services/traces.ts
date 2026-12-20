import { and as drizzleAnd, asc, eq, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type {
  ObservationRecord,
  Paginated,
  ScoreRecord,
  ScoreSummary,
  SessionDetail,
  SessionTrace,
  TraceDetail,
  TraceListItem,
  TraceRecord,
  traceListQuerySchema,
} from "@mini-langfuse/shared";
import {
  observations,
  scores,
  traces,
  type Db,
  type Observation,
  type Score,
  type Trace,
} from "@mini-langfuse/shared/db";
import { NotFoundError } from "../errors";
import { and, containsPattern, num, numOrNull, pageMeta, rowsOf, toIso, usd } from "../lib/sql";

type TraceListQuery = z.infer<typeof traceListQuerySchema>;

/**
 * Per-trace observation rollup, joined laterally so it only runs for the rows selected.
 * Latency runs from the trace timestamp to the end of its last observation.
 */
const observationRollup = (traceAlias: SQL, projectId: string) => sql`
  left join lateral (
    select
      count(*)::int as observation_count,
      (count(*) filter (where o.level = 'ERROR'))::int as error_count,
      sum(o.cost_usd) as cost_usd,
      sum(o.total_tokens) as total_tokens,
      max(coalesce(o.end_time, o.start_time)) as last_end
    from observations o
    where o.trace_id = ${traceAlias}.id and o.project_id = ${projectId}
  ) agg on true`;

const latencyMs = (traceAlias: SQL) =>
  sql`case when agg.last_end is null then null
    else greatest(0, extract(epoch from (agg.last_end - ${traceAlias}.timestamp)) * 1000)::float8 end`;

function traceFilters(projectId: string, q: TraceListQuery): SQL[] {
  const where: SQL[] = [sql`t.project_id = ${projectId}`];
  if (q.from) where.push(sql`t.timestamp >= ${q.from}`);
  if (q.to) where.push(sql`t.timestamp < ${q.to}`);
  if (q.name) where.push(sql`t.name = ${q.name}`);
  if (q.userId) where.push(sql`t.user_id = ${q.userId}`);
  if (q.sessionId) where.push(sql`t.session_id = ${q.sessionId}`);
  if (q.tags && q.tags.length > 0) {
    where.push(
      sql`t.tags @> ${sql`array[${sql.join(
        q.tags.map((tag) => sql`${tag}`),
        sql`, `,
      )}]::text[]`}`,
    );
  }
  const hasError = sql`exists (select 1 from observations e
    where e.trace_id = t.id and e.project_id = ${projectId} and e.level = 'ERROR')`;
  if (q.hasError === true) where.push(hasError);
  if (q.hasError === false) where.push(sql`not ${hasError}`);
  if (q.search) {
    const pattern = containsPattern(q.search);
    where.push(sql`(t.id = ${q.search}
      or t.name ilike ${pattern}
      or t.input::text ilike ${pattern}
      or t.output::text ilike ${pattern})`);
  }
  return where;
}

type TraceListRow = {
  id: string;
  timestamp: unknown;
  name: string | null;
  user_id: string | null;
  session_id: string | null;
  tags: string[];
  latency_ms: unknown;
  cost_usd: unknown;
  total_tokens: unknown;
  observation_count: number;
  error_count: number;
  scores: ScoreSummary[];
};

export async function listTraces(
  db: Db,
  projectId: string,
  q: TraceListQuery,
): Promise<Paginated<TraceListItem>> {
  const where = and(traceFilters(projectId, q));
  const offset = (q.page - 1) * q.limit;

  const [rows, countRows] = await Promise.all([
    db.execute(sql`
      with page as (
        select t.id, t.timestamp, t.name, t.user_id, t.session_id, t.tags
        from traces t
        where ${where}
        order by t.timestamp desc, t.id desc
        limit ${q.limit} offset ${offset}
      )
      select
        p.id, p.timestamp, p.name, p.user_id, p.session_id, p.tags,
        ${latencyMs(sql`p`)} as latency_ms,
        agg.cost_usd, agg.total_tokens, agg.observation_count, agg.error_count,
        sc.scores
      from page p
      ${observationRollup(sql`p`, projectId)}
      left join lateral (
        select coalesce(json_agg(json_build_object(
          'name', s.name, 'value', s.value, 'stringValue', s.string_value, 'count', s.n
        ) order by s.name), '[]'::json) as scores
        from (
          select name, avg(value)::float8 as value,
            (array_agg(string_value order by created_at desc))[1] as string_value,
            count(*)::int as n
          from scores
          where trace_id = p.id and project_id = ${projectId}
          group by name
        ) s
      ) sc on true
      order by p.timestamp desc, p.id desc
    `),
    db.execute(sql`select count(*)::int as n from traces t where ${where}`),
  ]);

  const data = rowsOf<TraceListRow>(rows).map((r): TraceListItem => ({
    id: r.id,
    timestamp: toIso(r.timestamp),
    name: r.name,
    userId: r.user_id,
    sessionId: r.session_id,
    tags: r.tags ?? [],
    latencyMs: numOrNull(r.latency_ms),
    costUsd: usd(r.cost_usd),
    totalTokens: numOrNull(r.total_tokens),
    observationCount: r.observation_count,
    errorCount: r.error_count,
    scores: r.scores,
  }));
  const totalItems = num(rowsOf<{ n: number }>(countRows)[0]?.n);
  return { data, meta: pageMeta(q.page, q.limit, totalItems) };
}

// ---------------------------------------------------------------------------
// Single trace
// ---------------------------------------------------------------------------

const ms = (from: Date, to: Date | null) =>
  to ? Math.max(0, to.getTime() - from.getTime()) : null;

export function toTraceRecord(t: Trace): TraceRecord {
  return {
    id: t.id,
    projectId: t.projectId,
    timestamp: t.timestamp.toISOString(),
    name: t.name,
    userId: t.userId,
    sessionId: t.sessionId,
    input: t.input ?? null,
    output: t.output ?? null,
    metadata: (t.metadata as Record<string, unknown> | null) ?? null,
    tags: t.tags,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function toObservationRecord(o: Observation): ObservationRecord {
  return {
    id: o.id,
    traceId: o.traceId,
    parentObservationId: o.parentObservationId,
    type: o.type,
    name: o.name,
    startTime: o.startTime.toISOString(),
    endTime: o.endTime?.toISOString() ?? null,
    latencyMs: ms(o.startTime, o.endTime),
    input: o.input ?? null,
    output: o.output ?? null,
    metadata: (o.metadata as Record<string, unknown> | null) ?? null,
    level: o.level,
    statusMessage: o.statusMessage,
    model: o.model,
    modelParameters: (o.modelParameters as Record<string, unknown> | null) ?? null,
    promptTokens: o.promptTokens,
    completionTokens: o.completionTokens,
    totalTokens: o.totalTokens,
    costUsd: o.costUsd,
  };
}

export function toScoreRecord(s: Score): ScoreRecord {
  return {
    id: s.id,
    traceId: s.traceId,
    observationId: s.observationId,
    name: s.name,
    value: s.value,
    stringValue: s.stringValue,
    source: s.source,
    comment: s.comment,
    createdAt: s.createdAt.toISOString(),
  };
}

/** Sums that stay null when nothing contributed, so "no cost data" differs from "$0". */
function sumOrNull(values: (number | null)[]): number | null {
  let total: number | null = null;
  for (const v of values) if (v !== null) total = (total ?? 0) + v;
  return total === null ? null : Math.round(total * 1e6) / 1e6;
}

export async function getTrace(db: Db, projectId: string, traceId: string): Promise<TraceDetail> {
  const [trace] = await db
    .select()
    .from(traces)
    .where(drizzleAnd(eq(traces.id, traceId), eq(traces.projectId, projectId)))
    .limit(1);
  if (!trace) throw new NotFoundError("Trace not found");

  const [obs, traceScores] = await Promise.all([
    db
      .select()
      .from(observations)
      .where(drizzleAnd(eq(observations.traceId, traceId), eq(observations.projectId, projectId)))
      .orderBy(asc(observations.startTime), asc(observations.id)),
    db
      .select()
      .from(scores)
      .where(drizzleAnd(eq(scores.traceId, traceId), eq(scores.projectId, projectId)))
      .orderBy(asc(scores.createdAt)),
  ]);

  const lastEnd = obs.reduce<Date | null>((max, o) => {
    const end = o.endTime ?? o.startTime;
    return !max || end > max ? end : max;
  }, null);

  return {
    ...toTraceRecord(trace),
    latencyMs: ms(trace.timestamp, lastEnd),
    costUsd: sumOrNull(obs.map((o) => o.costUsd)),
    totalTokens: sumOrNull(obs.map((o) => o.totalTokens)),
    observations: obs.map(toObservationRecord),
    scores: traceScores.map(toScoreRecord),
  };
}

// ---------------------------------------------------------------------------
// Session transcript
// ---------------------------------------------------------------------------

/** Most traces a session view returns. Real chat sessions stay far below this. */
export const SESSION_TRACE_LIMIT = 500;

type SessionTraceRow = {
  id: string;
  project_id: string;
  timestamp: unknown;
  name: string | null;
  user_id: string | null;
  session_id: string | null;
  input: unknown;
  output: unknown;
  metadata: Record<string, unknown> | null;
  tags: string[];
  created_at: unknown;
  updated_at: unknown;
  latency_ms: unknown;
  cost_usd: unknown;
  total_tokens: unknown;
  error_count: number;
};

export async function getSession(
  db: Db,
  projectId: string,
  sessionId: string,
): Promise<SessionDetail> {
  const rows = rowsOf<SessionTraceRow>(
    await db.execute(sql`
      select t.*, ${latencyMs(sql`t`)} as latency_ms,
        agg.cost_usd, agg.total_tokens, agg.error_count
      from traces t
      ${observationRollup(sql`t`, projectId)}
      where t.project_id = ${projectId} and t.session_id = ${sessionId}
      order by t.timestamp asc, t.id asc
      limit ${SESSION_TRACE_LIMIT}
    `),
  );
  if (rows.length === 0) throw new NotFoundError("Session not found");

  return {
    sessionId,
    traces: rows.map((r): SessionTrace => ({
      id: r.id,
      projectId: r.project_id,
      timestamp: toIso(r.timestamp),
      name: r.name,
      userId: r.user_id,
      sessionId: r.session_id,
      input: r.input ?? null,
      output: r.output ?? null,
      metadata: r.metadata ?? null,
      tags: r.tags ?? [],
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
      latencyMs: numOrNull(r.latency_ms),
      costUsd: usd(r.cost_usd),
      totalTokens: numOrNull(r.total_tokens),
      errorCount: r.error_count,
    })),
  };
}
