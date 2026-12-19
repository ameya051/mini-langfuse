export type ModelPrice = {
  model: string;
  inputPricePer1m: number;
  outputPricePer1m: number;
};

/**
 * Seed prices in USD per 1M tokens. A model name matches an entry exactly or by
 * prefix (longest prefix wins), so "claude-sonnet-4-5" also prices
 * "claude-sonnet-4-5-20250929". Update with `bun run db:migrate` after editing.
 */
export const defaultModelPrices: ModelPrice[] = [
  // Anthropic
  { model: "claude-opus-4-5", inputPricePer1m: 5, outputPricePer1m: 25 },
  { model: "claude-opus-4-1", inputPricePer1m: 15, outputPricePer1m: 75 },
  { model: "claude-opus-4", inputPricePer1m: 15, outputPricePer1m: 75 },
  { model: "claude-sonnet-4-5", inputPricePer1m: 3, outputPricePer1m: 15 },
  { model: "claude-sonnet-4", inputPricePer1m: 3, outputPricePer1m: 15 },
  { model: "claude-3-7-sonnet", inputPricePer1m: 3, outputPricePer1m: 15 },
  { model: "claude-haiku-4-5", inputPricePer1m: 1, outputPricePer1m: 5 },
  { model: "claude-3-5-haiku", inputPricePer1m: 0.8, outputPricePer1m: 4 },
  // OpenAI
  { model: "gpt-5", inputPricePer1m: 1.25, outputPricePer1m: 10 },
  { model: "gpt-5-mini", inputPricePer1m: 0.25, outputPricePer1m: 2 },
  { model: "gpt-5-nano", inputPricePer1m: 0.05, outputPricePer1m: 0.4 },
  { model: "gpt-4.1", inputPricePer1m: 2, outputPricePer1m: 8 },
  { model: "gpt-4.1-mini", inputPricePer1m: 0.4, outputPricePer1m: 1.6 },
  { model: "gpt-4.1-nano", inputPricePer1m: 0.1, outputPricePer1m: 0.4 },
  { model: "gpt-4o", inputPricePer1m: 2.5, outputPricePer1m: 10 },
  { model: "gpt-4o-mini", inputPricePer1m: 0.15, outputPricePer1m: 0.6 },
  { model: "o3", inputPricePer1m: 2, outputPricePer1m: 8 },
  { model: "o4-mini", inputPricePer1m: 1.1, outputPricePer1m: 4.4 },
  // Google
  { model: "gemini-2.5-pro", inputPricePer1m: 1.25, outputPricePer1m: 10 },
  { model: "gemini-2.5-flash", inputPricePer1m: 0.3, outputPricePer1m: 2.5 },
  { model: "gemini-2.5-flash-lite", inputPricePer1m: 0.1, outputPricePer1m: 0.4 },
  { model: "gemini-2.0-flash", inputPricePer1m: 0.1, outputPricePer1m: 0.4 },
];

/** Exact match first, otherwise the longest price entry that the model name starts with. */
export function findPrice(model: string, prices: readonly ModelPrice[]): ModelPrice | undefined {
  const name = model.trim().toLowerCase();
  let best: ModelPrice | undefined;
  for (const p of prices) {
    const key = p.model.toLowerCase();
    if (key === name) return p;
    if (name.startsWith(key) && (!best || key.length > best.model.length)) best = p;
  }
  return best;
}

/** Cost in USD, rounded to the 6 decimals the database stores. */
export function computeCost(
  price: ModelPrice,
  promptTokens: number | null | undefined,
  completionTokens: number | null | undefined,
): number {
  const cost =
    ((promptTokens ?? 0) * price.inputPricePer1m +
      (completionTokens ?? 0) * price.outputPricePer1m) /
    1_000_000;
  return Math.round(cost * 1e6) / 1e6;
}
