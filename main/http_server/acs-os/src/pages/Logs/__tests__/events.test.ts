import { describe, expect, it } from "vitest";
import {
  around,
  bucketByHour,
  describe as describeEvent,
  matches,
  markOf,
  mergeEvents,
  needsAttention,
  parseMark,
  normalizeLevel,
  parseConsoleLine,
  parseEvent,
  rowTime,
  type LogEntry,
} from "../events";

const T = 1_765_900_000; // a set clock

function raw(seq: number, level: string, message: string, extra: Record<string, unknown> = {}) {
  return { timestamp: T + seq * 60, boot: 7, seq, uptime: seq * 60, type: "power", level, message, ...extra };
}

describe("normalizeLevel", () => {
  it("gives one spelling per level", () => {
    expect(normalizeLevel("warn")).toBe("warning");
    expect(normalizeLevel("WARNING")).toBe("warning");
    expect(normalizeLevel("fatal")).toBe("critical");
    expect(normalizeLevel(undefined)).toBe("info");
  });
});

describe("parseEvent", () => {
  it("uses boot and seq as the id", () => {
    expect(parseEvent(raw(3, "info", "x"))?.id).toBe("7-3");
  });

  it("gives older events without boot and seq a stable id", () => {
    const old = { timestamp: T, type: "system", level: "warn", message: "Overheat" };
    const a = parseEvent(old);
    expect(a?.id).toBe(parseEvent({ ...old })?.id);
    expect(a?.level).toBe("warning");
    expect(a?.ctx).toBeNull();
  });

  it("drops what is not an object", () => {
    expect(parseEvent(null)).toBeNull();
    expect(parseEvent("text")).toBeNull();
  });
});

describe("mergeEvents", () => {
  it("counts an event in two files once and puts the newest first", () => {
    const recent = [raw(1, "info", "a"), raw(2, "error", "b")];
    const errors = [raw(2, "error", "b"), raw(0, "error", "older")];
    const merged = mergeEvents(recent, errors, []);
    expect(merged.map((e) => e.id)).toEqual(["7-2", "7-1", "7-0"]);
  });

  it("puts numbered events before older unnumbered ones, in one consistent order", () => {
    const merged = mergeEvents([
      { timestamp: T + 9999, type: "system", level: "info", message: "old but late clock" },
      raw(1, "info", "a"),
      { timestamp: T - 10, type: "system", level: "info", message: "old" },
      raw(2, "info", "b"),
    ]);
    expect(merged.map((e) => e.message)).toEqual(["b", "a", "old but late clock", "old"]);
  });

  it("keeps the order of one boot when the clock was not set", () => {
    const merged = mergeEvents([
      { ...raw(1, "info", "a"), timestamp: 50 },
      { ...raw(2, "info", "b"), timestamp: 10 },
    ]);
    expect(merged[0].message).toBe("b");
  });
});

describe("filters and attention", () => {
  const entries = mergeEvents([
    raw(1, "info", "Autotune step"),
    raw(2, "warning", "Low hashrate", { data: { hashrate: 410 } }),
    raw(3, "critical", "Overheat mode activated", { type: "system" }),
  ]);

  it("matches level, area and text in fields", () => {
    const none = { levels: new Set<never>(), areas: new Set<string>(), text: "" };
    expect(entries.filter((e) => matches(e, { ...none, text: "410" })).map((e) => e.seq)).toEqual([2]);
    expect(entries.filter((e) => matches(e, { ...none, areas: new Set(["system"]) })).length).toBe(1);
  });

  it("lists warnings and worse that came after the seen mark", () => {
    expect(needsAttention(entries, null).map((e) => e.seq)).toEqual([3, 2]);
    expect(needsAttention(entries, markOf(entries[0]))).toEqual([]);
    expect(needsAttention(entries, markOf(entries[1])).map((e) => e.seq)).toEqual([3]);
  });

  it("keeps the seen mark after the marked event rotates out", () => {
    const mark = { boot: 7, seq: 2, time: T + 120 };
    const later = mergeEvents([raw(3, "critical", "x"), raw(5, "warning", "y")]);
    expect(needsAttention(later, mark).map((e) => e.seq)).toEqual([5, 3]);
    expect(needsAttention(later, { boot: 7, seq: 9, time: 0 })).toEqual([]);
    expect(parseMark("7-3")).toBeNull();
  });

  it("finds the events around one event", () => {
    const middle = entries[1];
    expect(around(entries, middle, 1).map((e) => e.seq)).toEqual([3, 2, 1]);
  });
});

describe("bucketByHour", () => {
  it("counts events per hour and keeps the worst level", () => {
    const now = T + 3 * 3600;
    const entries = mergeEvents([raw(1, "info", "a"), raw(2, "error", "b"), { ...raw(9, "info", "c"), timestamp: 5 }]);
    const buckets = bucketByHour(entries, now, 24);
    expect(buckets).toHaveLength(24);
    const hit = buckets.filter((b) => b.count > 0);
    expect(hit).toHaveLength(1);
    expect(hit[0].count).toBe(2);
    expect(hit[0].worst).toBe("error");
  });
});

describe("describe", () => {
  it("lists the miner state with units", () => {
    const entry = parseEvent(
      raw(4, "critical", "Overheat", { ctx: { temp: 71.24, fanRpm: 0, pool: "primary", overheat: true, fw: "v2.6" } }),
    ) as LogEntry;
    const miner = describeEvent(entry).find((g) => g.group === "Miner at that moment");
    expect(miner?.rows).toContainEqual(["Chip temp", "71.2 °C"]);
    expect(miner?.rows).toContainEqual(["Fan", "0 rpm"]);
    expect(miner?.rows).toContainEqual(["Overheat mode", "on"]);
  });

  it("shows time since restart when the clock was not set", () => {
    const entry = parseEvent({ ...raw(1, "info", "a"), timestamp: 12, uptime: 125 }) as LogEntry;
    expect(rowTime(entry)).toBe("+2m 5s");
  });
});

describe("parseConsoleLine", () => {
  it("removes colour codes and reads the level letter", () => {
    expect(parseConsoleLine("\u001b[0;33mW (1234) power: fan slow\u001b[0m\n")).toEqual({
      level: "warning",
      text: "W (1234) power: fan slow",
    });
    expect(parseConsoleLine("E (5) x: y").level).toBe("error");
    expect(parseConsoleLine("plain").level).toBe("info");
  });
});
