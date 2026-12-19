import { z } from "zod";
import type {
  EventBody,
  GenerationBody,
  IngestionEvent,
  ObservationLevel,
  ObservationType,
  ScoreBody,
  ScoreSource,
  SpanBody,
  TraceBody,
  Usage,
} from "./events";

/**
 * Runtime validators for the wire types in `events.ts`. Each schema is checked against its
 * type at compile time (both directions), so the two cannot drift apart.
 */

type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assertSame = <A, B>(_: Equals<A, B>) => {};

const isoDate = z.iso.datetime({ offset: true });
const id = z.string().min(1).max(256);
const json = z.unknown();
const metadata = z.record(z.string(), z.unknown());

export const observationTypes = ["span", "generation", "event"] as const;
export const observationTypeSchema = z.enum(observationTypes);

export const observationLevels = ["DEBUG", "DEFAULT", "WARNING", "ERROR"] as const;
export const observationLevelSchema = z.enum(observationLevels);

export const scoreSources = ["api", "eval", "manual"] as const;
export const scoreSourceSchema = z.enum(scoreSources);

export const traceBodySchema = z.object({
  id,
  timestamp: isoDate.optional(),
  name: z.string().optional(),
  userId: z.string().optional(),
  sessionId: z.string().optional(),
  input: json.optional(),
  output: json.optional(),
  metadata: metadata.optional(),
  tags: z.array(z.string()).optional(),
});

export const spanBodySchema = z.object({
  id,
  traceId: id,
  parentObservationId: id.optional(),
  name: z.string().optional(),
  startTime: isoDate.optional(),
  endTime: isoDate.optional(),
  input: json.optional(),
  output: json.optional(),
  metadata: metadata.optional(),
  level: observationLevelSchema.optional(),
  statusMessage: z.string().optional(),
});

export const usageSchema = z.object({
  promptTokens: z.number().int().nonnegative().optional(),
  completionTokens: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().optional(),
});

export const generationBodySchema = spanBodySchema.extend({
  model: z.string().optional(),
  modelParameters: metadata.optional(),
  usage: usageSchema.optional(),
  costUsd: z.number().nonnegative().optional(),
});

export const eventBodySchema = spanBodySchema.omit({ endTime: true });

const scoreFields = z.object({
  id: z.uuid(),
  traceId: id,
  observationId: id.optional(),
  name: z.string().min(1),
  value: z.number().optional(),
  stringValue: z.string().optional(),
  comment: z.string().optional(),
});

export const scoreBodySchema = scoreFields.refine(
  (s) => s.value !== undefined || s.stringValue !== undefined,
  { message: "score needs a value or a stringValue" },
);

const envelope = <T extends string, B extends z.ZodType>(type: T, body: B) =>
  z.object({ id, type: z.literal(type), timestamp: isoDate, body });

export const ingestionEventSchema = z.discriminatedUnion("type", [
  envelope("trace-create", traceBodySchema),
  envelope("span-create", spanBodySchema),
  envelope("span-update", spanBodySchema),
  envelope("generation-create", generationBodySchema),
  envelope("generation-update", generationBodySchema),
  envelope("event-create", eventBodySchema),
  envelope("score-create", scoreBodySchema),
]);

/**
 * The request envelope. Events are kept as `unknown` here so that one bad event
 * doesn't reject the whole batch: each is validated on its own.
 */
export const ingestionRequestSchema = z.object({
  batch: z.array(z.unknown()),
});

// Compile-time drift checks between the schemas above and the types in events.ts.
assertSame<z.infer<typeof observationTypeSchema>, ObservationType>(true);
assertSame<z.infer<typeof observationLevelSchema>, ObservationLevel>(true);
assertSame<z.infer<typeof scoreSourceSchema>, ScoreSource>(true);
assertSame<z.infer<typeof traceBodySchema>, TraceBody>(true);
assertSame<z.infer<typeof spanBodySchema>, SpanBody>(true);
assertSame<z.infer<typeof usageSchema>, Usage>(true);
assertSame<z.infer<typeof generationBodySchema>, GenerationBody>(true);
assertSame<z.infer<typeof eventBodySchema>, EventBody>(true);
assertSame<z.infer<typeof scoreBodySchema>, ScoreBody>(true);
assertSame<z.infer<typeof ingestionEventSchema>, IngestionEvent>(true);
