import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type {
  Paginated,
  SessionListItem,
  UserListItem,
  sessionListQuerySchema,
} from "@mini-langfuse/shared";
import type { Db } from "@mini-langfuse/shared/db";
import { and, containsPattern, num, numOrNull, pageMeta, rowsOf, toIso, usd } from "../lib/sql";

/**
 * Sessions and users are both "traces grouped by a column". Each list pages the groups
 * first, then sums cost and tokens only for the groups on the page.
 */

type GroupQuery = z.infer<typeof sessionListQuerySchema>;
type GroupColumn = "session_id" | "user_id";

type GroupRow = {
  key: string;
  trace_count: number;
  distinct_count: number;
  other_ids: string[] | null;
  first_seen: unknown;
  last_seen: unknown;
  cost_usd: unknown;
  total_tokens: unknown;
};

async function listGroups(db: Db, projectId: string, column: GroupColumn, q: GroupQuery) {
  const col = sql.raw(`t.${column}`);
  const conditions: SQL[] = [sql`t.project_id = ${projectId}`, sql`${col} is not null`];
  if (q.from) conditions.push(sql`t.timestamp >= ${q.from}`);
  if (q.to) conditions.push(sql`t.timestamp < ${q.to}`);
  if (q.search) conditions.push(sql`${col} ilike ${containsPattern(q.search)}`);
  const where = and(conditions);
  const offset = (q.page - 1) * q.limit;
  // Sessions list the users in them; users count the sessions they had.
  const other = sql.raw(column === "session_id" ? "t.user_id" : "t.session_id");

  const [rows, countRows] = await Promise.all([
    db.execute(sql`
      with grp as (
        select ${col} as key,
          count(*)::int as trace_count,
          count(distinct ${other})::int as distinct_count,
          ${
            column === "session_id"
              ? sql`array_agg(distinct ${other}) filter (where ${other} is not null)`
              : sql`null::text[]`
          } as other_ids,
          min(t.timestamp) as first_seen,
          max(t.timestamp) as last_seen
        from traces t
        where ${where}
        group by ${col}
        order by last_seen desc, key
        limit ${q.limit} offset ${offset}
      ),
      cost as (
        select ${col} as key, sum(o.cost_usd) as cost_usd, sum(o.total_tokens) as total_tokens
        from traces t
        join observations o on o.trace_id = t.id and o.project_id = ${projectId}
        where ${where} and ${col} in (select key from grp)
        group by ${col}
      )
      select grp.*, cost.cost_usd, cost.total_tokens
      from grp left join cost using (key)
      order by grp.last_seen desc, grp.key
    `),
    db.execute(sql`select count(distinct ${col})::int as n from traces t where ${where}`),
  ]);

  return {
    rows: rowsOf<GroupRow>(rows),
    meta: pageMeta(q.page, q.limit, num(rowsOf<{ n: number }>(countRows)[0]?.n)),
  };
}

export async function listSessions(
  db: Db,
  projectId: string,
  q: GroupQuery,
): Promise<Paginated<SessionListItem>> {
  const { rows, meta } = await listGroups(db, projectId, "session_id", q);
  return {
    meta,
    data: rows.map((r) => ({
      sessionId: r.key,
      traceCount: r.trace_count,
      userIds: r.other_ids ?? [],
      firstSeen: toIso(r.first_seen),
      lastSeen: toIso(r.last_seen),
      costUsd: usd(r.cost_usd),
      totalTokens: numOrNull(r.total_tokens),
    })),
  };
}

export async function listUsers(
  db: Db,
  projectId: string,
  q: GroupQuery,
): Promise<Paginated<UserListItem>> {
  const { rows, meta } = await listGroups(db, projectId, "user_id", q);
  return {
    meta,
    data: rows.map((r) => ({
      userId: r.key,
      traceCount: r.trace_count,
      sessionCount: r.distinct_count,
      firstSeen: toIso(r.first_seen),
      lastSeen: toIso(r.last_seen),
      costUsd: usd(r.cost_usd),
      totalTokens: numOrNull(r.total_tokens),
    })),
  };
}
