import type { Db } from "@mini-langfuse/shared/db";
import { modelPrices } from "@mini-langfuse/shared/db";
import type { ModelPrice } from "@mini-langfuse/shared";

/** Model prices read from the DB, cached so ingestion doesn't query them on every batch. */
export class PriceCache {
  private prices: ModelPrice[] = [];
  private loadedAt = 0;

  constructor(
    private readonly db: Db,
    private readonly ttlMs = 60_000,
  ) {}

  async get(): Promise<ModelPrice[]> {
    if (Date.now() - this.loadedAt > this.ttlMs) {
      this.prices = await this.db.select().from(modelPrices);
      this.loadedAt = Date.now();
    }
    return this.prices;
  }

  invalidate() {
    this.loadedAt = 0;
  }
}
