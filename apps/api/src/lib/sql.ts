import { sql, type SQL } from "drizzle-orm";

/**
 * Helpers for raw read queries. Drizzle's postgres-js driver hands raw results back as
 * strings for timestamps, numerics and bigints, so values are normalised here.
 */

/** A timestamptz value (Date or Postgres text like `2026-12-20 10:00:00.1+00`) as ISO 8601. */
export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const normalised = value
      .replace(" ", "T")
      .replace(/([+-]\d{2})$/, "$1:00")
      .replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
    const date = new Date(normalised);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  throw new Error(`Not a timestamp: ${String(value)}`);
}

export function toIsoOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : toIso(value);
}

/** numeric / bigint / float from Postgres as a JS number, keeping null. */
export function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function num(value: unknown): number {
  return numOrNull(value) ?? 0;
}

/** Cost sums come back with float noise after aggregation; keep the 6 decimals we store. */
export function usd(value: unknown): number | null {
  const n = numOrNull(value);
  return n === null ? null : Math.round(n * 1e6) / 1e6;
}

/** `%text%` for ILIKE with the wildcard characters in `text` escaped. */
export function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export function and(conditions: SQL[]): SQL {
  return conditions.length === 0 ? sql`true` : sql.join(conditions, sql` and `);
}

export function pageMeta(page: number, limit: number, totalItems: number) {
  return { page, limit, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)) };
}

/** Rows of a raw query, typed by the caller. */
export function rowsOf<T>(result: unknown): T[] {
  return Array.from(result as Iterable<T>);
}
