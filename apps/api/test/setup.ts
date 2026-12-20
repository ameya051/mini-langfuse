import { runMigrations } from "@mini-langfuse/shared/db";

// The API suite runs against a real Postgres. It truncates tables, so never point it at real data.
process.env.TEST_DATABASE_URL ??= "postgres://postgres:postgres@localhost:5432/mini_langfuse_test";
await runMigrations(process.env.TEST_DATABASE_URL);
