import { z } from "zod";
import type { ObservationLevel, ObservationType, ScoreSource } from "./events";

export type { ObservationLevel, ObservationType, ScoreSource };

/**
 * Contract for the dashboard's read API: query schemas (parsed by the API) and response
 * types (used by the API and the dashboard's fetch client). The dashboard never talks to
 * the database, so these are the only shapes it sees.
 */

// ---------------------------------------------------------------------------
// Query schemas
// ---------------------------------------------------------------------------

const isoDate = z.iso.datetime({ offset: true });
/** `?tags=a,b` or `?tags=a&tags=b`. */
const stringList = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(",")).map((s) => s.trim()).filter(Boolean));
const boolFlag = z.enum(["true", "false"]).transform((v) => v === "true");
const optionalText = z.string().trim().min(1).max(500).optional();

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const dateRangeQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export const traceListQuerySchema = paginationQuerySchema.extend({
  ...dateRangeQuerySchema.shape,
  name: optionalText,
  userId: optionalText,
  sessionId: optionalText,
  tags: stringList.optional(),
  hasError: boolFlag.optional(),
  /** Case-insensitive match on trace id, name, input and output. */
  search: optionalText,
});

export const sessionListQuerySchema = paginationQuerySchema.extend({
  ...dateRangeQuerySchema.shape,
  search: optionalText,
});

export const userListQuerySchema = sessionListQuerySchema;

/** Metrics need a bounded range; the API fills in the last 7 days when it is missing. */
export const metricsQuerySchema = dateRangeQuerySchema;

export const loginRequestSchema = z.object({
  email: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(500),
});

export const createProjectRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

/** What a client may send as query params (the schemas above parse these from strings). */
type PaginationQuery = { page?: number; limit?: number };
type DateRangeQuery = { from?: string; to?: string };
export type TraceListQuery = PaginationQuery &
  DateRangeQuery & {
    name?: string;
    userId?: string;
    sessionId?: string;
    tags?: string[];
    hasError?: boolean;
    search?: string;
  };
export type SessionListQuery = PaginationQuery & DateRangeQuery & { search?: string };
export type UserListQuery = SessionListQuery;
export type MetricsQuery = DateRangeQuery;

// The client types must cover exactly the schemas' keys.
type SameKeys<A, B> = [keyof A] extends [keyof B]
  ? [keyof B] extends [keyof A]
    ? true
    : false
  : false;
const assertKeys = <A, B>(_: SameKeys<A, B>) => {};
assertKeys<TraceListQuery, z.input<typeof traceListQuerySchema>>(true);
assertKeys<SessionListQuery, z.input<typeof sessionListQuerySchema>>(true);
assertKeys<MetricsQuery, z.input<typeof metricsQuerySchema>>(true);

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

/** Dates are ISO 8601 strings and costs are USD numbers on the wire. */
export type Paginated<T> = {
  data: T[];
  meta: { page: number; limit: number; totalItems: number; totalPages: number };
};

export type LoginResponse = { token: string; expiresAt: string };
export type MeResponse = { email: string };

export type ProjectSummary = {
  id: string;
  name: string;
  publicKey: string;
  createdAt: string;
};
/** Returned on create and key rotation. The secret key is never shown again. */
export type ProjectWithSecret = ProjectSummary & { secretKey: string };

export type ScoreSummary = {
  name: string;
  /** Average of numeric values for this name on the trace. */
  value: number | null;
  /** Latest categorical value, when the score has no numeric value. */
  stringValue: string | null;
  count: number;
};

export type TraceListItem = {
  id: string;
  timestamp: string;
  name: string | null;
  userId: string | null;
  sessionId: string | null;
  tags: string[];
  /** From the trace timestamp to the end of its last observation, in ms. */
  latencyMs: number | null;
  costUsd: number | null;
  totalTokens: number | null;
  observationCount: number;
  errorCount: number;
  scores: ScoreSummary[];
};

export type TraceRecord = {
  id: string;
  projectId: string;
  timestamp: string;
  name: string | null;
  userId: string | null;
  sessionId: string | null;
  input: unknown;
  output: unknown;
  metadata: Record<string, unknown> | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

export type ObservationRecord = {
  id: string;
  traceId: string;
  parentObservationId: string | null;
  type: ObservationType;
  name: string | null;
  startTime: string;
  endTime: string | null;
  latencyMs: number | null;
  input: unknown;
  output: unknown;
  metadata: Record<string, unknown> | null;
  level: ObservationLevel;
  statusMessage: string | null;
  model: string | null;
  modelParameters: Record<string, unknown> | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  costUsd: number | null;
};

export type ScoreRecord = {
  id: string;
  traceId: string;
  observationId: string | null;
  name: string;
  value: number | null;
  stringValue: string | null;
  source: ScoreSource;
  comment: string | null;
  createdAt: string;
};

export type TraceDetail = TraceRecord & {
  latencyMs: number | null;
  costUsd: number | null;
  totalTokens: number | null;
  /** Flat list ordered by start time; build the tree with `parentObservationId`. */
  observations: ObservationRecord[];
  scores: ScoreRecord[];
};

export type SessionListItem = {
  sessionId: string;
  traceCount: number;
  userIds: string[];
  firstSeen: string;
  lastSeen: string;
  costUsd: number | null;
  totalTokens: number | null;
};

export type SessionTrace = TraceRecord & {
  latencyMs: number | null;
  costUsd: number | null;
  totalTokens: number | null;
  errorCount: number;
};

export type SessionDetail = {
  sessionId: string;
  /** Oldest first, like a chat transcript. */
  traces: SessionTrace[];
};

export type UserListItem = {
  userId: string;
  traceCount: number;
  sessionCount: number;
  firstSeen: string;
  lastSeen: string;
  costUsd: number | null;
  totalTokens: number | null;
};

export type OverviewTotals = {
  traceCount: number;
  costUsd: number;
  totalTokens: number;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  /** Traces with at least one ERROR observation. */
  errorCount: number;
  /** errorCount / traceCount, 0 when there are no traces. */
  errorRate: number;
};

export type OverviewDay = {
  /** UTC day, YYYY-MM-DD. */
  date: string;
  traceCount: number;
  costUsd: number;
  totalTokens: number;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  errorCount: number;
};

export type OverviewMetrics = {
  from: string;
  to: string;
  totals: OverviewTotals;
  /** One entry per UTC day in the range, zero-filled. */
  daily: OverviewDay[];
};

export type ModelMetrics = {
  model: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  avgLatencyMs: number | null;
};

export type ModelMetricsResponse = { from: string; to: string; data: ModelMetrics[] };

export type ApiErrorBody = {
  error: string;
  message: string;
  requestId?: string;
  issues?: { path: string; message: string }[];
};
