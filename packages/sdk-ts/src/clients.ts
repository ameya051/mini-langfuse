import type { IngestionEventType } from "@mini-langfuse/shared/events";
import type {
  BodyOf,
  DateInput,
  EventParams,
  GenerationParams,
  GenerationUpdateParams,
  ScoreParams,
  SpanParams,
  SpanUpdateParams,
  TraceUpdateParams,
} from "./types";

/** What the entity clients need from the main client. */
export interface Core {
  enqueue<T extends IngestionEventType>(type: T, build: () => BodyOf<T>): void;
}

export const newId = (): string => crypto.randomUUID();

export const toIso = (d: DateInput | undefined): string | undefined =>
  d === undefined ? undefined : typeof d === "string" ? new Date(d).toISOString() : d.toISOString();

/** Shared by traces, spans and generations: anything that can have children and scores. */
abstract class ParentClient {
  constructor(
    protected readonly core: Core,
    readonly id: string,
    readonly traceId: string,
    /** The observation id children attach to, or undefined at the trace root. */
    private readonly parentObservationId: string | undefined,
  ) {}

  span(params: SpanParams = {}): SpanClient {
    const id = params.id ?? newId();
    const parentObservationId = this.parentObservationId;
    this.core.enqueue("span-create", () => ({
      ...params,
      id,
      traceId: this.traceId,
      parentObservationId,
      startTime: toIso(params.startTime ?? new Date()),
      endTime: toIso(params.endTime),
    }));
    return new SpanClient(this.core, id, this.traceId);
  }

  generation(params: GenerationParams = {}): GenerationClient {
    const id = params.id ?? newId();
    const parentObservationId = this.parentObservationId;
    this.core.enqueue("generation-create", () => ({
      ...params,
      id,
      traceId: this.traceId,
      parentObservationId,
      startTime: toIso(params.startTime ?? new Date()),
      endTime: toIso(params.endTime),
    }));
    return new GenerationClient(this.core, id, this.traceId);
  }

  /** A point-in-time log line with no duration. */
  event(params: EventParams = {}): EventClient {
    const id = params.id ?? newId();
    const parentObservationId = this.parentObservationId;
    this.core.enqueue("event-create", () => ({
      ...params,
      id,
      traceId: this.traceId,
      parentObservationId,
      startTime: toIso(params.startTime ?? new Date()),
    }));
    return new EventClient(this.core, id, this.traceId);
  }

  score(params: ScoreParams): void {
    const observationId = this.parentObservationId;
    this.core.enqueue("score-create", () => ({
      ...params,
      id: params.id ?? newId(),
      traceId: this.traceId,
      observationId,
    }));
  }
}

export class TraceClient extends ParentClient {
  constructor(core: Core, id: string) {
    super(core, id, id, undefined);
  }

  /** Set more fields on the trace, e.g. its output once the request is done. */
  update(params: TraceUpdateParams): this {
    // No timestamp: the server keeps the one from creation.
    this.core.enqueue("trace-create", () => ({ ...params, id: this.id }));
    return this;
  }
}

export class SpanClient extends ParentClient {
  constructor(core: Core, id: string, traceId: string) {
    super(core, id, traceId, id);
  }

  update(params: SpanUpdateParams): this {
    this.core.enqueue("span-update", () => ({
      ...params,
      id: this.id,
      traceId: this.traceId,
      startTime: toIso(params.startTime),
      endTime: toIso(params.endTime),
    }));
    return this;
  }

  /** Marks the span finished now (or at `endTime`) and records any final fields. */
  end(params: SpanUpdateParams = {}): this {
    return this.update({ ...params, endTime: params.endTime ?? new Date() });
  }
}

export class GenerationClient extends ParentClient {
  constructor(core: Core, id: string, traceId: string) {
    super(core, id, traceId, id);
  }

  update(params: GenerationUpdateParams): this {
    this.core.enqueue("generation-update", () => ({
      ...params,
      id: this.id,
      traceId: this.traceId,
      startTime: toIso(params.startTime),
      endTime: toIso(params.endTime),
    }));
    return this;
  }

  /** Marks the generation finished, usually with its output and token usage. */
  end(params: GenerationUpdateParams = {}): this {
    return this.update({ ...params, endTime: params.endTime ?? new Date() });
  }
}

export class EventClient {
  constructor(
    private readonly core: Core,
    readonly id: string,
    readonly traceId: string,
  ) {}

  score(params: ScoreParams): void {
    this.core.enqueue("score-create", () => ({
      ...params,
      id: params.id ?? newId(),
      traceId: this.traceId,
      observationId: this.id,
    }));
  }
}
