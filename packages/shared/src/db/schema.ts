import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  publicKey: text("public_key").notNull().unique(),
  /** sha256 hex of the secret key. The secret itself is never stored. */
  secretKeyHash: text("secret_key_hash").notNull(),
  createdAt: createdAt(),
});

export const traces = pgTable(
  "traces",
  {
    id: text("id").primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name"),
    userId: text("user_id"),
    sessionId: text("session_id"),
    input: jsonb("input"),
    output: jsonb("output"),
    metadata: jsonb("metadata"),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    timestamp: timestamp("timestamp", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("traces_project_timestamp_idx").on(t.projectId, t.timestamp.desc()),
    index("traces_project_session_idx").on(t.projectId, t.sessionId),
    index("traces_project_user_idx").on(t.projectId, t.userId),
    index("traces_tags_idx").using("gin", t.tags),
  ],
);

export const observations = pgTable(
  "observations",
  {
    id: text("id").primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    traceId: text("trace_id")
      .notNull()
      .references(() => traces.id, { onDelete: "cascade" }),
    /** No FK: a child can arrive before its parent. */
    parentObservationId: text("parent_observation_id"),
    type: text("type", { enum: ["span", "generation", "event"] }).notNull(),
    name: text("name"),
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    endTime: timestamp("end_time", { withTimezone: true }),
    input: jsonb("input"),
    output: jsonb("output"),
    metadata: jsonb("metadata"),
    level: text("level", { enum: ["DEBUG", "DEFAULT", "WARNING", "ERROR"] })
      .notNull()
      .default("DEFAULT"),
    statusMessage: text("status_message"),
    model: text("model"),
    modelParameters: jsonb("model_parameters"),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    totalTokens: integer("total_tokens"),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6, mode: "number" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("observations_trace_idx").on(t.traceId),
    index("observations_project_start_idx").on(t.projectId, t.startTime.desc()),
    index("observations_project_model_idx").on(t.projectId, t.model),
    check("observations_type_check", sql`${t.type} in ('span','generation','event')`),
    check("observations_level_check", sql`${t.level} in ('DEBUG','DEFAULT','WARNING','ERROR')`),
  ],
);

export const scores = pgTable(
  "scores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    traceId: text("trace_id")
      .notNull()
      .references(() => traces.id, { onDelete: "cascade" }),
    observationId: text("observation_id"),
    name: text("name").notNull(),
    value: numeric("value", { mode: "number" }),
    stringValue: text("string_value"),
    source: text("source", { enum: ["api", "eval", "manual"] }).notNull(),
    comment: text("comment"),
    createdAt: createdAt(),
  },
  (t) => [
    index("scores_trace_idx").on(t.traceId),
    index("scores_project_name_idx").on(t.projectId, t.name),
    check("scores_source_check", sql`${t.source} in ('api','eval','manual')`),
  ],
);

/** Event ids already processed, so SDK retries are no-ops. */
export const ingestionEvents = pgTable(
  "ingestion_events",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    eventId: text("event_id").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.eventId] })],
);

export const modelPrices = pgTable("model_prices", {
  model: text("model").primaryKey(),
  inputPricePer1m: numeric("input_price_per_1m", { mode: "number" }).notNull(),
  outputPricePer1m: numeric("output_price_per_1m", { mode: "number" }).notNull(),
});

export type Project = typeof projects.$inferSelect;
export type Trace = typeof traces.$inferSelect;
export type NewTrace = typeof traces.$inferInsert;
export type Observation = typeof observations.$inferSelect;
export type NewObservation = typeof observations.$inferInsert;
export type Score = typeof scores.$inferSelect;
export type NewScore = typeof scores.$inferInsert;
