import { AsyncLocalStorage } from "node:async_hooks";
import type { IngestionEventType, IngestionResponse } from "@mini-langfuse/shared/events";
import { MAX_BATCH_EVENTS } from "@mini-langfuse/shared/limits";
import {
  TraceClient,
  newId,
  toIso,
  type Core,
  type GenerationClient,
  type SpanClient,
} from "./clients";
import type { BodyOf, FetchLike, MiniLangfuseOptions, TraceParams } from "./types";

const DEFAULTS = {
  baseUrl: "http://localhost:3000",
  flushAt: 20,
  flushInterval: 1000,
  maxRetries: 3,
  retryBaseDelay: 500,
  requestTimeout: 10_000,
};

/** Keep each request comfortably under the API's 5 MB body limit. */
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;

type ActiveContext = { trace: TraceClient; observation: SpanClient | GenerationClient };

export type ObserveOptions = {
  /** Observation name. Default: the function's name. */
  name?: string;
  /** Record the call as a span (default) or an LLM generation. */
  asType?: "span" | "generation";
  /** Record arguments as input. Default true. */
  captureInput?: boolean;
  /** Record the return value as output. Default true. */
  captureOutput?: boolean;
};

class RetryableError extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The mini-langfuse client. Records traces and observations into an in-memory queue and
 * sends them in the background. It never throws into your code and never blocks it;
 * call `await flush()` or `await shutdown()` before a serverless function returns.
 */
export class MiniLangfuse implements Core {
  private readonly opts: Required<Omit<MiniLangfuseOptions, "mask" | "fetch">> &
    Pick<MiniLangfuseOptions, "mask">;
  private readonly fetchImpl: FetchLike;
  private readonly authHeader: string;
  private readonly context = new AsyncLocalStorage<ActiveContext>();

  /** Events serialized at enqueue time: a snapshot, and a bad value only drops its own event. */
  private queue: string[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly inFlight = new Set<Promise<void>>();
  private readonly onBeforeExit = () => void this.flush();
  private closed = false;

  constructor(options: MiniLangfuseOptions) {
    this.opts = {
      ...DEFAULTS,
      debug: false,
      enabled: true,
      ...stripUndefined(options),
    } as typeof this.opts;
    this.opts.baseUrl = this.opts.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init));
    this.authHeader = `Basic ${btoa(`${options.publicKey}:${options.secretKey}`)}`;

    // Safety net for scripts that forget to flush. Serverless code should still await flush().
    if (this.opts.enabled && typeof process !== "undefined" && typeof process.on === "function") {
      process.on("beforeExit", this.onBeforeExit);
    }
  }

  /** Start a trace: one end-to-end request through your app. */
  trace(params: TraceParams = {}): TraceClient {
    const id = params.id ?? newId();
    this.enqueue("trace-create", () => ({
      ...params,
      id,
      timestamp: toIso(params.timestamp ?? new Date()),
    }));
    return new TraceClient(this, id);
  }

  /** The trace of the innermost `observe()`d call running right now, if any. */
  getActiveTrace(): TraceClient | undefined {
    return this.context.getStore()?.trace;
  }

  /** The observation of the innermost `observe()`d call running right now, if any. */
  getActiveObservation(): SpanClient | GenerationClient | undefined {
    return this.context.getStore()?.observation;
  }

  /**
   * Wrap a function so every call is recorded with its input, output, duration and errors.
   * Calls nested inside another observed function become its children; a call with no
   * active parent starts a new trace. Works with sync and async functions.
   */
  observe<A extends unknown[], R>(
    fn: (...args: A) => R,
    options: ObserveOptions = {},
  ): (...args: A) => R {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const lf = this;
    const name = options.name ?? (fn.name || "anonymous");
    const captureInput = options.captureInput ?? true;
    const captureOutput = options.captureOutput ?? true;

    return function observed(this: unknown, ...args: A): R {
      let ctx: ActiveContext;
      let ownsTrace = false;
      try {
        const input = captureInput ? (args.length === 1 ? args[0] : args) : undefined;
        const parent = lf.context.getStore();
        const trace = parent?.trace ?? lf.trace({ name, input });
        ownsTrace = !parent;
        const host = parent?.observation ?? trace;
        const observation =
          options.asType === "generation"
            ? host.generation({ name, input })
            : host.span({ name, input });
        ctx = { trace, observation };
      } catch (err) {
        lf.log("observe() could not start recording", err);
        return fn.apply(this, args);
      }

      const finish = (outcome: { output?: unknown; error?: unknown }) => {
        try {
          const failed = "error" in outcome;
          const output = captureOutput && !failed ? outcome.output : undefined;
          ctx.observation.end(
            failed ? { level: "ERROR", statusMessage: errorMessage(outcome.error) } : { output },
          );
          if (ownsTrace && output !== undefined) ctx.trace.update({ output });
        } catch (err) {
          lf.log("observe() could not finish recording", err);
        }
      };

      let result: R;
      try {
        result = lf.context.run(ctx, () => fn.apply(this, args));
      } catch (error) {
        finish({ error });
        throw error;
      }

      if (isPromiseLike(result)) {
        return result.then(
          (output) => {
            finish({ output });
            return output;
          },
          (error: unknown) => {
            finish({ error });
            throw error;
          },
        ) as R;
      }
      finish({ output: result });
      return result;
    };
  }

  /** @internal Queue one event. Builds the body lazily so any error stays inside the SDK. */
  enqueue<T extends IngestionEventType>(type: T, build: () => BodyOf<T>): void {
    if (!this.opts.enabled || this.closed) return;
    try {
      const body = this.applyMask(build());
      const event = { id: newId(), type, timestamp: new Date().toISOString(), body };
      this.queue.push(JSON.stringify(event));
      if (this.queue.length >= this.opts.flushAt) {
        void this.flush();
      } else if (!this.timer) {
        this.timer = setTimeout(() => {
          this.timer = undefined;
          void this.flush();
        }, this.opts.flushInterval);
        // Don't keep the process alive just for this timer.
        (this.timer as { unref?: () => void }).unref?.();
      }
    } catch (err) {
      this.log(`dropped a ${type} event`, err);
    }
  }

  /** Send everything queued so far and wait for all in-flight requests. Never rejects. */
  async flush(): Promise<void> {
    try {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = undefined;
      }
      const events = this.queue;
      this.queue = [];
      for (const chunk of chunkEvents(events)) {
        const request = this.send(chunk).finally(() => this.inFlight.delete(request));
        this.inFlight.add(request);
      }
      await Promise.all([...this.inFlight]);
    } catch (err) {
      this.log("flush failed", err);
    }
  }

  /** Flush and stop accepting events. Await this before the process or function exits. */
  async shutdown(): Promise<void> {
    await this.flush();
    this.closed = true;
    if (typeof process !== "undefined" && typeof process.off === "function") {
      process.off("beforeExit", this.onBeforeExit);
    }
  }

  private async send(batch: string[]): Promise<void> {
    const body = `{"batch":[${batch.join(",")}]}`;
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await this.fetchImpl(`${this.opts.baseUrl}/api/public/ingestion`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: this.authHeader },
          body,
          signal: AbortSignal.timeout(this.opts.requestTimeout),
        });
        if (res.ok) {
          if (this.opts.debug && res.status === 207) {
            const result = (await res.json().catch(() => null)) as IngestionResponse | null;
            for (const e of result?.errors ?? []) {
              this.log(`event ${e.id} rejected (${e.status}): ${e.message}`);
            }
          }
          return;
        }
        if (res.status === 429 || res.status >= 500) {
          throw new RetryableError(`server responded ${res.status}`);
        }
        this.log(`dropped ${batch.length} events: server responded ${res.status}`);
        return;
      } catch (err) {
        if (attempt >= this.opts.maxRetries) {
          this.log(`dropped ${batch.length} events after ${attempt + 1} attempts`, err);
          return;
        }
        await sleep(this.opts.retryBaseDelay * 2 ** attempt);
      }
    }
  }

  private applyMask<B>(body: B): B {
    const mask = this.opts.mask;
    if (!mask) return body;
    const out = { ...body } as Record<string, unknown>;
    for (const key of ["input", "output", "metadata"]) {
      if (out[key] === undefined) continue;
      try {
        out[key] = mask(out[key]);
      } catch (err) {
        this.log(`mask threw on ${key}; field dropped`, err);
        out[key] = "<masking failed>";
      }
    }
    return out as B;
  }

  private log(message: string, err?: unknown) {
    if (!this.opts.debug) return;
    if (err === undefined) console.warn(`[mini-langfuse] ${message}`);
    else console.warn(`[mini-langfuse] ${message}:`, err);
  }
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** Split events into requests that respect the API's event-count and size limits. */
function* chunkEvents(events: string[]): Generator<string[]> {
  let chunk: string[] = [];
  let bytes = 0;
  for (const event of events) {
    const size = event.length + 1;
    if (
      chunk.length > 0 &&
      (chunk.length >= MAX_BATCH_EVENTS || bytes + size > MAX_REQUEST_BYTES)
    ) {
      yield chunk;
      chunk = [];
      bytes = 0;
    }
    chunk.push(event);
    bytes += size;
  }
  if (chunk.length > 0) yield chunk;
}
