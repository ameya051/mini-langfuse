import { describe, expect, test } from "bun:test";
import { ingestionEventSchema } from "../src/ingestion";

const envelope = (type: string, body: unknown) => ({
  id: "evt-1",
  type,
  timestamp: "2026-12-20T10:00:00.000Z",
  body,
});

describe("ingestionEventSchema", () => {
  test("accepts every event type", () => {
    const ok = [
      envelope("trace-create", { id: "t" }),
      envelope("span-create", { id: "s", traceId: "t" }),
      envelope("span-update", { id: "s", traceId: "t", endTime: "2026-12-20T10:00:01Z" }),
      envelope("generation-create", { id: "g", traceId: "t", model: "gpt-4o" }),
      envelope("generation-update", { id: "g", traceId: "t", usage: { promptTokens: 1 } }),
      envelope("event-create", { id: "e", traceId: "t" }),
      envelope("score-create", {
        id: "6f1c2b9e-8f7a-4b8e-9a51-0d6c4c3e2b1a",
        traceId: "t",
        name: "x",
        stringValue: "good",
      }),
    ];
    for (const e of ok) expect(ingestionEventSchema.safeParse(e).success).toBe(true);
  });

  test("rejects unknown types, bad dates, negative tokens and bad levels", () => {
    const bad = [
      envelope("trace-delete", { id: "t" }),
      envelope("trace-create", { id: "t", timestamp: "yesterday" }),
      envelope("generation-create", { id: "g", traceId: "t", usage: { promptTokens: -1 } }),
      envelope("span-create", { id: "s", traceId: "t", level: "LOUD" }),
      envelope("span-create", { id: "s" }),
      envelope("score-create", { id: "not-a-uuid", traceId: "t", name: "x", value: 1 }),
    ];
    for (const e of bad) expect(ingestionEventSchema.safeParse(e).success).toBe(false);
  });

  test("events have no endTime", () => {
    const parsed = ingestionEventSchema.parse(
      envelope("event-create", { id: "e", traceId: "t", endTime: "2026-12-20T10:00:01Z" }),
    );
    expect("endTime" in parsed.body).toBe(false);
  });
});
