import { describe, expect, test } from "bun:test";
import type { ObservationRecord } from "@mini-langfuse/shared/api";
import { formatCompact, formatCost, formatLatency, formatPercent } from "../lib/format";
import { asChatMessages } from "../lib/messages";
import { resolveRange } from "../lib/ranges";
import { buildTree, subtreeCost, visibleRows } from "../lib/tree";

const obs = (id: string, parentObservationId: string | null, costUsd: number | null = null) =>
  ({
    id,
    parentObservationId,
    costUsd,
    traceId: "t",
    type: "span",
    startTime: "2026-12-20T10:00:00.000Z",
  }) as ObservationRecord;

describe("buildTree", () => {
  test("nests children under parents and keeps order", () => {
    const roots = buildTree([obs("a", null), obs("b", "a"), obs("c", "b"), obs("d", null)]);
    expect(roots.map((r) => r.obs.id)).toEqual(["a", "d"]);
    expect(roots[0]!.children[0]!.children[0]!.depth).toBe(2);
  });

  test("orphans (parent not in the trace) become roots", () => {
    const roots = buildTree([obs("a", "missing"), obs("b", "a")]);
    expect(roots.map((r) => r.obs.id)).toEqual(["a"]);
  });

  test("parent cycles and self-parents don't hide nodes", () => {
    const roots = buildTree([obs("a", "b"), obs("b", "a"), obs("s", "s")]);
    const all = visibleRows(roots, new Set()).map((r) => r.obs.id);
    expect(all.sort()).toEqual(["a", "b", "s"]);
  });

  test("visibleRows skips collapsed subtrees; subtreeCost sums descendants", () => {
    const roots = buildTree([obs("a", null, 0.1), obs("b", "a", 0.2), obs("c", null)]);
    expect(visibleRows(roots, new Set(["a"])).map((r) => r.obs.id)).toEqual(["a", "c"]);
    expect(subtreeCost(roots[0]!)).toBeCloseTo(0.3);
    expect(subtreeCost(roots[1]!)).toBeNull();
  });
});

describe("asChatMessages", () => {
  test("message arrays, single messages and { messages }", () => {
    expect(asChatMessages([{ role: "user", content: "hi" }])).toEqual([
      { role: "user", text: "hi", extra: null },
    ]);
    expect(asChatMessages({ role: "assistant", content: "yo" })?.[0]?.text).toBe("yo");
    expect(asChatMessages({ messages: [{ role: "system", content: "x" }] })).toHaveLength(1);
  });

  test("content parts: text joined, other parts kept as extra", () => {
    const [m] = asChatMessages([
      {
        role: "user",
        content: [
          { type: "text", text: "a" },
          { type: "image", url: "u" },
          { type: "text", text: "b" },
        ],
      },
    ])!;
    expect(m!.text).toBe("a\nb");
    expect(m!.extra).toEqual({ content: [{ type: "image", url: "u" }] });
  });

  test("tool calls without content still count", () => {
    const [m] = asChatMessages([{ role: "assistant", content: null, tool_calls: [{ id: 1 }] }])!;
    expect(m).toEqual({ role: "assistant", text: null, extra: { tool_calls: [{ id: 1 }] } });
  });

  test("anything else is not chat", () => {
    expect(asChatMessages("hello")).toBeNull();
    expect(asChatMessages([])).toBeNull();
    expect(asChatMessages([{ role: "user", content: "x" }, { foo: 1 }])).toBeNull();
    expect(asChatMessages({ query: "x" })).toBeNull();
  });
});

describe("format", () => {
  test("cost, latency, compact numbers, percent", () => {
    expect(formatCost(null)).toBe("–");
    expect(formatCost(0)).toBe("$0");
    expect(formatCost(12.345)).toBe("$12.35");
    expect(formatCost(0.0105)).toBe("$0.011");
    expect(formatCost(0.00125)).toBe("$0.0013");
    expect(formatLatency(820)).toBe("820ms");
    expect(formatLatency(2310)).toBe("2.31s");
    expect(formatLatency(65_000)).toBe("1m 5s");
    expect(formatCompact(12_400)).toBe("12.4k");
    expect(formatCompact(3_000_000)).toBe("3M");
    expect(formatPercent(1 / 3)).toBe("33.3%");
    expect(formatPercent(0)).toBe("0%");
  });
});

describe("resolveRange", () => {
  const now = new Date("2026-12-20T15:00:00Z");

  test("presets count back from now", () => {
    expect(resolveRange({ range: "24h" }, "7d", now)).toMatchObject({
      key: "24h",
      from: "2026-12-19T15:00:00.000Z",
      to: now.toISOString(),
    });
    expect(resolveRange({}, "7d", now).key).toBe("7d");
    expect(resolveRange({ range: "bogus" }, "7d", now).key).toBe("7d");
  });

  test("all time has no bounds", () => {
    expect(resolveRange({}, "all", now)).toEqual({ key: "all", label: "All time" });
  });

  test("custom ranges are whole UTC days with an inclusive end", () => {
    expect(resolveRange({ from: "2026-12-01", to: "2026-12-07" }, "7d", now)).toEqual({
      key: "custom",
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-08T00:00:00.000Z",
      label: "Dec 1 – Dec 7",
    });
    expect(resolveRange({ from: "2026-12-07", to: "2026-12-01" }, "7d", now).key).toBe("7d");
  });
});
