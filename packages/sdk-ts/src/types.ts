import type {
  EventBody,
  GenerationBody,
  IngestionEvent,
  IngestionEventType,
  ScoreBody,
  SpanBody,
  TraceBody,
} from "@mini-langfuse/shared/events";

export type {
  IngestionEvent,
  IngestionResponse,
  ObservationLevel,
  Usage,
} from "@mini-langfuse/shared/events";

export type DateInput = Date | string;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface MiniLangfuseOptions {
  publicKey: string;
  secretKey: string;
  /** Default: http://localhost:3000 */
  baseUrl?: string;
  /** Send once this many events are queued. Default 20. */
  flushAt?: number;
  /** Send queued events at least this often, in ms. Default 1000. */
  flushInterval?: number;
  /** Retries after the first attempt on network errors, 429 and 5xx. Default 3. */
  maxRetries?: number;
  /** First retry delay in ms; doubles on each retry. Default 500. */
  retryBaseDelay?: number;
  /** Per-request timeout in ms. Default 10000. */
  requestTimeout?: number;
  /** Log SDK problems to the console. Default false. */
  debug?: boolean;
  /** Set to false to turn the SDK into a no-op (for tests, local runs). Default true. */
  enabled?: boolean;
  /** Redact data before it leaves the process. Runs on every input, output and metadata value. */
  mask?: (data: unknown) => unknown;
  /** Custom fetch, e.g. for tests or proxies. Default: global fetch. */
  fetch?: FetchLike;
}

type Times<K extends string> = { [P in K]?: DateInput };

/** Fields a caller can set; ids and links are filled in by the SDK. */
type Settable<B, Omitted extends string, TimeKeys extends string> = Omit<B, Omitted | TimeKeys> &
  Times<TimeKeys> & { id?: string };

export type TraceParams = Settable<TraceBody, "id", "timestamp">;
export type TraceUpdateParams = Omit<TraceParams, "id" | "timestamp">;

type ObsLinks = "id" | "traceId" | "parentObservationId";

export type SpanParams = Settable<SpanBody, ObsLinks, "startTime" | "endTime">;
export type SpanUpdateParams = Omit<SpanParams, "id">;

export type GenerationParams = Settable<GenerationBody, ObsLinks, "startTime" | "endTime">;
export type GenerationUpdateParams = Omit<GenerationParams, "id">;

export type EventParams = Settable<EventBody, ObsLinks, "startTime">;

export type ScoreParams = Omit<ScoreBody, "id" | "traceId" | "observationId"> & { id?: string };

export type EventOf<T extends IngestionEventType> = Extract<IngestionEvent, { type: T }>;
export type BodyOf<T extends IngestionEventType> = EventOf<T>["body"];
