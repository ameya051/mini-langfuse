/** Date ranges for filters, kept in the URL as `?range=7d` or `?from=YYYY-MM-DD&to=YYYY-MM-DD`. */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const RANGE_PRESETS = [
  { key: "24h", label: "Last 24 hours", ms: DAY },
  { key: "7d", label: "Last 7 days", ms: 7 * DAY },
  { key: "30d", label: "Last 30 days", ms: 30 * DAY },
  { key: "90d", label: "Last 90 days", ms: 90 * DAY },
] as const;

export type RangeParams = { range?: string; from?: string; to?: string };

export type ResolvedRange = {
  /** ISO instants; both undefined means "all time". */
  from?: string;
  to?: string;
  /** Preset key, "custom" or "all". */
  key: string;
  label: string;
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const shortDate = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Turns URL params into a concrete range. Custom ranges are whole UTC days, `to` inclusive.
 * Falls back to `fallback` ("all" = no bounds) when the params are missing or invalid.
 */
export function resolveRange(
  params: RangeParams,
  fallback: "7d" | "all" = "7d",
  now = new Date(),
): ResolvedRange {
  if (params.from && params.to && DAY_RE.test(params.from) && DAY_RE.test(params.to)) {
    const from = new Date(`${params.from}T00:00:00.000Z`);
    const lastDay = new Date(`${params.to}T00:00:00.000Z`);
    if (!Number.isNaN(from.getTime()) && !Number.isNaN(lastDay.getTime()) && from <= lastDay) {
      const to = new Date(lastDay.getTime() + DAY);
      const label =
        params.from === params.to ? shortDate(from) : `${shortDate(from)} – ${shortDate(lastDay)}`;
      return { from: from.toISOString(), to: to.toISOString(), key: "custom", label };
    }
  }
  const key = params.range ?? fallback;
  if (key === "all") return { key: "all", label: "All time" };
  const preset = RANGE_PRESETS.find((p) => p.key === key) ?? RANGE_PRESETS[1];
  return {
    from: new Date(now.getTime() - preset.ms).toISOString(),
    to: now.toISOString(),
    key: preset.key,
    label: preset.label,
  };
}
