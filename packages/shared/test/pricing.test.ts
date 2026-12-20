import { describe, expect, test } from "bun:test";
import { computeCost, defaultModelPrices, findPrice } from "../src/pricing";

describe("findPrice", () => {
  test("exact match", () => {
    expect(findPrice("gpt-4o", defaultModelPrices)?.model).toBe("gpt-4o");
  });

  test("dated model names fall back to the longest prefix", () => {
    expect(findPrice("claude-sonnet-4-5-20250929", defaultModelPrices)?.model).toBe(
      "claude-sonnet-4-5",
    );
    expect(findPrice("gpt-4o-mini-2024-07-18", defaultModelPrices)?.model).toBe("gpt-4o-mini");
    expect(findPrice("gemini-2.5-flash-lite-001", defaultModelPrices)?.model).toBe(
      "gemini-2.5-flash-lite",
    );
  });

  test("case and surrounding spaces are ignored", () => {
    expect(findPrice(" GPT-4o ", defaultModelPrices)?.model).toBe("gpt-4o");
  });

  test("unknown models have no price", () => {
    expect(findPrice("llama-3-70b", defaultModelPrices)).toBeUndefined();
  });
});

describe("computeCost", () => {
  const price = { model: "m", inputPricePer1m: 3, outputPricePer1m: 15 };

  test("uses per-million prices for input and output", () => {
    expect(computeCost(price, 1_000_000, 1_000_000)).toBe(18);
    expect(computeCost(price, 1000, 500)).toBeCloseTo(0.0105, 6);
  });

  test("missing token counts count as zero", () => {
    expect(computeCost(price, null, 1000)).toBeCloseTo(0.015, 6);
    expect(computeCost(price, undefined, undefined)).toBe(0);
  });

  test("rounds to 6 decimals", () => {
    expect(computeCost(price, 1, 0)).toBe(0.000003);
  });
});
