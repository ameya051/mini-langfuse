/**
 * Wire types for ingestion events. This file has no imports on purpose: the SDK inlines
 * these types into its published declarations, so they must not depend on Zod.
 * `ingestion.ts` holds the matching Zod schemas and fails to compile if the two drift.
 */

export type ObservationType = "span" | "generation" | "event";
export type ObservationLevel = "DEBUG" | "DEFAULT" | "WARNING" | "ERROR";
export type ScoreSource = "api" | "eval" | "manual";

/** ISO 8601 date-time string with a timezone, e.g. 2026-12-20T10:00:00.000Z */
export type IsoDateTime = string;

/** Body of a `trace-create` event. Sending it again for the same id updates the trace. */
export interface TraceBody {
  id: string;
  /** When the trace started. Omit on updates to keep the stored value. */
  timestamp?: IsoDateTime;
  name?: string;
  userId?: string;
  sessionId?: string;
  input?: unknown;
  output?: unknown;
  metadata?: Record<string, unknown>;
  tags?: string[];
}

/** Body of `span-create` and `span-update`. */
export interface SpanBody {
  id: string;
  traceId: string;
  parentObservationId?: string;
  name?: string;
  startTime?: IsoDateTime;
  endTime?: IsoDateTime;
  input?: unknown;
  output?: unknown;
  metadata?: Record<string, unknown>;
  level?: ObservationLevel;
  statusMessage?: string;
}

export interface Usage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

/** Body of `generation-create` and `generation-update`: a span plus LLM call details. */
export interface GenerationBody extends SpanBody {
  model?: string;
  modelParameters?: Record<string, unknown>;
  usage?: Usage;
  /** Overrides the server-side cost calculation when set. */
  costUsd?: number;
}

/** Body of `event-create`: a point in time, so no end time. */
export type EventBody = Omit<SpanBody, "endTime">;

/** Body of `score-create`. Needs `value` or `stringValue`. */
export interface ScoreBody {
  id: string;
  traceId: string;
  observationId?: string;
  name: string;
  value?: number;
  stringValue?: string;
  comment?: string;
}

type Envelope<T extends string, B> = {
  /** Client-generated event id, used to make retries idempotent. */
  id: string;
  type: T;
  timestamp: IsoDateTime;
  body: B;
};

export type IngestionEvent =
  | Envelope<"trace-create", TraceBody>
  | Envelope<"span-create", SpanBody>
  | Envelope<"span-update", SpanBody>
  | Envelope<"generation-create", GenerationBody>
  | Envelope<"generation-update", GenerationBody>
  | Envelope<"event-create", EventBody>
  | Envelope<"score-create", ScoreBody>;

export type IngestionEventType = IngestionEvent["type"];

export type IngestionRequest = { batch: IngestionEvent[] };
export type IngestionSuccess = { id: string; status: number };
export type IngestionError = { id: string; status: number; message: string };
export type IngestionResponse = { successes: IngestionSuccess[]; errors: IngestionError[] };
