import { getTableName, inArray, sql, type Column } from "drizzle-orm";
import {
  MAX_BATCH_EVENTS,
  computeCost,
  findPrice,
  ingestionEventSchema,
  type IngestionError,
  type IngestionEvent,
  type IngestionResponse,
  type IngestionSuccess,
  type ModelPrice,
  type ObservationLevel,
  type ObservationType,
} from "@mini-langfuse/shared";
import {
  ingestionEvents,
  observations,
  scores,
  traces,
  type Db,
  type NewObservation,
  type NewScore,
  type NewTrace,
} from "@mini-langfuse/shared/db";
import type { z } from "zod";
import { HttpError } from "../errors";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// ---------------------------------------------------------------------------
// SQL helpers for upserts
// ---------------------------------------------------------------------------

/** The value proposed for insertion: `excluded."col"`. */
const excluded = (col: Column) => sql.raw(`excluded."${col.name}"`);
/** The stored row's value: `"table"."col"`. */
const current = (col: Column) => sql.raw(`"${getTableName(col.table)}"."${col.name}"`);
/** Take the new value if one was sent, otherwise keep what is stored. */
const keep = (col: Column) => sql`coalesce(${excluded(col)}, ${current(col)})`;
/** Never let one project's write touch another project's row. */
const sameProject = (col: Column) => sql`${current(col)} = ${excluded(col)}`;

// ---------------------------------------------------------------------------
// Folding events into one patch per entity
// ---------------------------------------------------------------------------

type TracePatch = {
  id: string;
  firstSeen: Date;
  timestamp?: Date;
  name?: string;
  userId?: string;
  sessionId?: string;
  input?: unknown;
  output?: unknown;
  metadata?: Record<string, unknown>;
  tags?: string[];
};

type ObservationPatch = {
  id: string;
  traceId: string;
  type: ObservationType;
  firstSeen: Date;
  parentObservationId?: string;
  name?: string;
  startTime?: Date;
  endTime?: Date;
  input?: unknown;
  output?: unknown;
  metadata?: Record<string, unknown>;
  level?: ObservationLevel;
  statusMessage?: string;
  model?: string;
  modelParameters?: Record<string, unknown>;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  costUsd?: number;
};

type ScoreEvent = Extract<IngestionEvent, { type: "score-create" }>;
type ObservationEvent = Exclude<IngestionEvent, { type: "trace-create" } | ScoreEvent>;

const toDate = (iso: string | undefined) => (iso === undefined ? undefined : new Date(iso));

/** Copy only the fields that were actually sent, so later events refine earlier ones. */
function assignDefined<T extends object>(target: T, source: Partial<T>) {
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) (target as Record<string, unknown>)[key] = value;
  }
}

function observationType(event: ObservationEvent): ObservationType {
  if (event.type.startsWith("generation")) return "generation";
  if (event.type === "event-create") return "event";
  return "span";
}

function observationFields(event: ObservationEvent): Partial<ObservationPatch> {
  const b = event.body;
  const fields: Partial<ObservationPatch> = {
    traceId: b.traceId,
    parentObservationId: b.parentObservationId,
    name: b.name,
    startTime: toDate(b.startTime),
    endTime: "endTime" in b ? toDate(b.endTime) : undefined,
    input: b.input,
    output: b.output,
    metadata: b.metadata,
    level: b.level,
    statusMessage: b.statusMessage,
  };
  if (event.type === "generation-create" || event.type === "generation-update") {
    const g = event.body;
    Object.assign(fields, {
      model: g.model,
      modelParameters: g.modelParameters,
      promptTokens: g.usage?.promptTokens,
      completionTokens: g.usage?.completionTokens,
      totalTokens: g.usage?.totalTokens,
      costUsd: g.costUsd,
    });
  }
  return fields;
}

function formatIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
}

function rawEventId(raw: unknown, index: number): string {
  if (raw && typeof raw === "object" && "id" in raw && typeof raw.id === "string") return raw.id;
  return `batch[${index}]`;
}

// ---------------------------------------------------------------------------
// Ingestion
// ---------------------------------------------------------------------------

/**
 * Validates and stores a batch of SDK events for one project.
 *
 * - Each event is validated on its own; invalid ones are reported, valid ones are stored.
 * - Event ids already seen are skipped, so SDK retries are harmless.
 * - Creates and updates for the same entity are folded and upserted, so update-before-create
 *   and observation-before-trace both work (a placeholder trace is created if needed).
 * - Everything is written in one transaction with multi-row statements.
 */
export async function ingestBatch(
  db: Db,
  projectId: string,
  batch: unknown[],
  prices: readonly ModelPrice[],
): Promise<IngestionResponse> {
  if (batch.length > MAX_BATCH_EVENTS) {
    throw new HttpError(
      413,
      `Batch has ${batch.length} events; the limit is ${MAX_BATCH_EVENTS}`,
      "payload_too_large",
    );
  }

  const successes: IngestionSuccess[] = [];
  const errors: IngestionError[] = [];
  const valid = new Map<string, IngestionEvent>();

  batch.forEach((raw, index) => {
    const parsed = ingestionEventSchema.safeParse(raw);
    if (!parsed.success) {
      errors.push({ id: rawEventId(raw, index), status: 400, message: formatIssues(parsed.error) });
    } else if (valid.has(parsed.data.id)) {
      successes.push({ id: parsed.data.id, status: 200 }); // same event twice in one batch
    } else {
      valid.set(parsed.data.id, parsed.data);
    }
  });

  if (valid.size === 0) return { successes, errors };

  const processed = await db.transaction((tx) =>
    writeEvents(tx, projectId, [...valid.values()], prices),
  );
  successes.push(...processed.successes);
  errors.push(...processed.errors);
  return { successes, errors };
}

async function writeEvents(
  tx: Tx,
  projectId: string,
  events: IngestionEvent[],
  prices: readonly ModelPrice[],
): Promise<IngestionResponse> {
  const successes: IngestionSuccess[] = [];
  const errors: IngestionError[] = [];

  // --- Load what is already stored for the ids in this batch -----------------
  const traceIds = new Set<string>();
  const observationIds = new Set<string>();
  for (const e of events) {
    if (e.type === "trace-create") traceIds.add(e.body.id);
    else if (e.type === "score-create") traceIds.add(e.body.traceId);
    else {
      traceIds.add(e.body.traceId);
      observationIds.add(e.body.id);
    }
  }

  const existingTraces = new Map(
    (traceIds.size
      ? await tx
          .select({ id: traces.id, projectId: traces.projectId, timestamp: traces.timestamp })
          .from(traces)
          .where(inArray(traces.id, [...traceIds]))
      : []
    ).map((t) => [t.id, t]),
  );
  const existingObservations = new Map(
    (observationIds.size
      ? await tx
          .select({
            id: observations.id,
            projectId: observations.projectId,
            startTime: observations.startTime,
            level: observations.level,
            model: observations.model,
            promptTokens: observations.promptTokens,
            completionTokens: observations.completionTokens,
          })
          .from(observations)
          .where(inArray(observations.id, [...observationIds]))
      : []
    ).map((o) => [o.id, o]),
  );

  // --- Reject events that point at another project's ids --------------------
  const foreignTrace = (id: string) => {
    const t = existingTraces.get(id);
    return t !== undefined && t.projectId !== projectId;
  };
  const foreignObservation = (id: string) => {
    const o = existingObservations.get(id);
    return o !== undefined && o.projectId !== projectId;
  };
  const allowed = events.filter((e) => {
    const clash =
      e.type === "trace-create"
        ? foreignTrace(e.body.id)
        : e.type === "score-create"
          ? foreignTrace(e.body.traceId)
          : foreignTrace(e.body.traceId) || foreignObservation(e.body.id);
    if (clash)
      errors.push({ id: e.id, status: 409, message: "id already belongs to another project" });
    return !clash;
  });
  if (allowed.length === 0) return { successes, errors };

  // --- Idempotency: only first-seen event ids are processed -------------------
  const inserted = await tx
    .insert(ingestionEvents)
    .values(allowed.map((e) => ({ projectId, eventId: e.id })))
    .onConflictDoNothing()
    .returning({ eventId: ingestionEvents.eventId });
  const fresh = new Set(inserted.map((r) => r.eventId));

  const toProcess: IngestionEvent[] = [];
  for (const e of allowed) {
    if (fresh.has(e.id)) toProcess.push(e);
    else successes.push({ id: e.id, status: 200 }); // already processed earlier
  }
  if (toProcess.length === 0) return { successes, errors };

  // Apply events in the order they happened on the client (sort is stable).
  toProcess.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  // --- Fold events into one patch per entity --------------------------------
  const tracePatches = new Map<string, TracePatch>();
  const observationPatches = new Map<string, ObservationPatch>();
  const scoreEvents: ScoreEvent[] = [];
  /** Earliest time each referenced trace was seen, for placeholder rows. */
  const referencedTraces = new Map<string, Date>();
  const reference = (traceId: string, at: Date) => {
    const prev = referencedTraces.get(traceId);
    if (!prev || at < prev) referencedTraces.set(traceId, at);
  };

  for (const e of toProcess) {
    const at = new Date(e.timestamp);
    if (e.type === "trace-create") {
      const patch = tracePatches.get(e.body.id) ?? { id: e.body.id, firstSeen: at };
      const { id: _id, timestamp, ...rest } = e.body;
      assignDefined(patch, { ...rest, timestamp: toDate(timestamp) });
      tracePatches.set(patch.id, patch);
    } else if (e.type === "score-create") {
      scoreEvents.push(e);
      reference(e.body.traceId, at);
    } else {
      const fields = observationFields(e);
      const patch = observationPatches.get(e.body.id) ?? {
        id: e.body.id,
        traceId: e.body.traceId,
        type: observationType(e),
        firstSeen: at,
      };
      patch.type = observationType(e);
      assignDefined(patch, fields);
      observationPatches.set(patch.id, patch);
      reference(e.body.traceId, fields.startTime ?? at);
    }
  }

  // --- Traces ----------------------------------------------------------------
  if (tracePatches.size > 0) {
    const rows: NewTrace[] = [...tracePatches.values()].map((p) => ({
      id: p.id,
      projectId,
      name: p.name ?? null,
      userId: p.userId ?? null,
      sessionId: p.sessionId ?? null,
      input: p.input ?? null,
      output: p.output ?? null,
      metadata: p.metadata ?? null,
      tags: p.tags ?? [],
      timestamp: p.timestamp ?? existingTraces.get(p.id)?.timestamp ?? p.firstSeen,
    }));
    await tx
      .insert(traces)
      .values(rows)
      .onConflictDoUpdate({
        target: traces.id,
        set: {
          name: keep(traces.name),
          userId: keep(traces.userId),
          sessionId: keep(traces.sessionId),
          input: keep(traces.input),
          output: keep(traces.output),
          metadata: keep(traces.metadata),
          // Union of old and new tags, keeping first-seen order.
          tags: sql`array(select tag from unnest(${current(traces.tags)} || ${excluded(traces.tags)}) with ordinality as u(tag, n) group by tag order by min(n))`,
          timestamp: excluded(traces.timestamp),
          updatedAt: sql`now()`,
        },
        setWhere: sameProject(traces.projectId),
      });
  }

  // Observations and scores can arrive before their trace: create an empty one to fill later.
  const placeholders: NewTrace[] = [];
  for (const [id, at] of referencedTraces) {
    if (!tracePatches.has(id) && !existingTraces.has(id)) {
      placeholders.push({ id, projectId, timestamp: at });
    }
  }
  if (placeholders.length > 0) {
    await tx.insert(traces).values(placeholders).onConflictDoNothing();
  }

  // --- Observations ----------------------------------------------------------
  if (observationPatches.size > 0) {
    const rows: NewObservation[] = [...observationPatches.values()].map((p) => {
      const existing = existingObservations.get(p.id);
      const usageSent = p.promptTokens !== undefined || p.completionTokens !== undefined;
      const model = p.model ?? existing?.model ?? null;
      const promptTokens = p.promptTokens ?? existing?.promptTokens ?? null;
      const completionTokens = p.completionTokens ?? existing?.completionTokens ?? null;

      let totalTokens = p.totalTokens ?? null;
      if (totalTokens === null && usageSent)
        totalTokens = (promptTokens ?? 0) + (completionTokens ?? 0);

      let costUsd = p.costUsd ?? null;
      const pricingInputChanged = usageSent || p.model !== undefined;
      if (
        costUsd === null &&
        p.type === "generation" &&
        model &&
        pricingInputChanged &&
        (promptTokens !== null || completionTokens !== null)
      ) {
        const price = findPrice(model, prices);
        if (price) costUsd = computeCost(price, promptTokens, completionTokens);
      }

      return {
        id: p.id,
        projectId,
        traceId: p.traceId,
        parentObservationId: p.parentObservationId ?? null,
        type: p.type,
        name: p.name ?? null,
        startTime: p.startTime ?? existing?.startTime ?? p.firstSeen,
        endTime: p.endTime ?? null,
        input: p.input ?? null,
        output: p.output ?? null,
        metadata: p.metadata ?? null,
        level: p.level ?? existing?.level ?? "DEFAULT",
        statusMessage: p.statusMessage ?? null,
        model: p.model ?? null,
        modelParameters: p.modelParameters ?? null,
        promptTokens: p.promptTokens ?? null,
        completionTokens: p.completionTokens ?? null,
        totalTokens,
        costUsd,
      };
    });

    await tx
      .insert(observations)
      .values(rows)
      .onConflictDoUpdate({
        target: observations.id,
        set: {
          traceId: excluded(observations.traceId),
          type: excluded(observations.type),
          startTime: excluded(observations.startTime),
          level: excluded(observations.level),
          parentObservationId: keep(observations.parentObservationId),
          name: keep(observations.name),
          endTime: keep(observations.endTime),
          input: keep(observations.input),
          output: keep(observations.output),
          metadata: keep(observations.metadata),
          statusMessage: keep(observations.statusMessage),
          model: keep(observations.model),
          modelParameters: keep(observations.modelParameters),
          promptTokens: keep(observations.promptTokens),
          completionTokens: keep(observations.completionTokens),
          totalTokens: keep(observations.totalTokens),
          costUsd: keep(observations.costUsd),
          updatedAt: sql`now()`,
        },
        setWhere: sameProject(observations.projectId),
      });
  }

  // --- Scores ----------------------------------------------------------------
  if (scoreEvents.length > 0) {
    const byId = new Map<string, NewScore>();
    for (const { body: s } of scoreEvents) {
      byId.set(s.id, {
        id: s.id,
        projectId,
        traceId: s.traceId,
        observationId: s.observationId ?? null,
        name: s.name,
        value: s.value ?? null,
        stringValue: s.stringValue ?? null,
        source: "api",
        comment: s.comment ?? null,
      });
    }
    await tx
      .insert(scores)
      .values([...byId.values()])
      .onConflictDoUpdate({
        target: scores.id,
        set: {
          name: excluded(scores.name),
          value: excluded(scores.value),
          stringValue: excluded(scores.stringValue),
          comment: excluded(scores.comment),
          observationId: excluded(scores.observationId),
        },
        setWhere: sameProject(scores.projectId),
      });
  }

  for (const e of toProcess) successes.push({ id: e.id, status: 201 });
  return { successes, errors };
}
