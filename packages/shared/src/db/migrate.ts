import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { defaultModelPrices } from "../pricing";
import { createDb } from "./client";
import { modelPrices } from "./schema";

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

/** Applies pending migrations, then upserts the seed model prices. Safe to run repeatedly. */
export async function runMigrations(url: string) {
  const { db, close } = createDb(url, { max: 1 });
  try {
    await migrate(db, { migrationsFolder });
    await db
      .insert(modelPrices)
      .values(defaultModelPrices)
      .onConflictDoUpdate({
        target: modelPrices.model,
        set: {
          inputPricePer1m: sql`excluded.input_price_per_1m`,
          outputPricePer1m: sql`excluded.output_price_per_1m`,
        },
      });
  } finally {
    await close();
  }
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set");
    process.exit(1);
  }
  await runMigrations(url);
  console.log("Migrations applied and model prices seeded.");
}
