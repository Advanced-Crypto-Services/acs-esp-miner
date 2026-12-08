import type { UTCTimestamp } from "lightweight-charts";
import { describe, expect, it } from "vitest";
import {
  RETENTION_SECONDS,
  appendReading,
  hideGaps,
  parseReadings,
  toSeries,
  type SeriesPoint,
} from "../history";

const SIX_HOURS = 6 * 60 * 60;

describe("RETENTION_SECONDS", () => {
  it("covers the longest range, 6 hours", () => {
    expect(RETENTION_SECONDS).toBe(SIX_HOURS);
  });
});

describe("appendReading", () => {
  it("drops readings older than the retention window", () => {
    const history = [
      { time: 100, value: 1 },
      { time: 200, value: 2 },
    ];
    // cutoff = 21_700 - 21_600 = 100, and only readings after the cutoff stay.
    expect(appendReading(history, { time: 21_700, value: 3 }, SIX_HOURS)).toEqual([
      { time: 200, value: 2 },
      { time: 21_700, value: 3 },
    ]);
  });

  it("replaces later readings when the clock moves back", () => {
    const history = [
      { time: 100, value: 1 },
      { time: 200, value: 2 },
    ];
    expect(appendReading(history, { time: 150, value: 3 }, SIX_HOURS)).toEqual([
      { time: 100, value: 1 },
      { time: 150, value: 3 },
    ]);
  });
});

describe("toSeries", () => {
  // 30 min over 180 slots gives 10 s slots. now = 10_005, so the last slot starts at 10_000
  // and the first at 10_000 - 179 × 10 = 8_210.
  const history = [
    { time: 8_000, value: 99 },
    { time: 9_991, value: 10 },
    { time: 9_999, value: 20 },
    { time: 10_003, value: 30 },
  ];
  const series = toSeries(history, 10_005, 30 * 60);

  it("spans the whole range in 180 slots", () => {
    expect(series).toHaveLength(180);
    expect(series[0].time).toBe(8_210);
    expect(series[179].time).toBe(10_000);
  });

  it("averages the readings in one slot", () => {
    expect(series[178]).toEqual({ time: 9_990, value: 15 });
    expect(series[179]).toEqual({ time: 10_000, value: 30 });
  });

  it("leaves a slot with no reading as whitespace", () => {
    expect(series[177]).toEqual({ time: 9_980 });
  });

  it("ignores readings before the range starts", () => {
    expect(series.some((point) => "value" in point && point.value === 99)).toBe(false);
  });

  it("uses 2-minute slots for 6 hours", () => {
    const six = toSeries([], 21_600, SIX_HOURS);
    expect(six).toHaveLength(180);
    expect(Number(six[1].time) - Number(six[0].time)).toBe(120);
  });
});

describe("parseReadings", () => {
  const now = 50_000;

  it("returns nothing for missing or broken storage", () => {
    expect(parseReadings(null, now, SIX_HOURS)).toEqual([]);
    expect(parseReadings("{not json", now, SIX_HOURS)).toEqual([]);
    expect(parseReadings('{"timestamp":1,"data":[]}', now, SIX_HOURS)).toEqual([]);
  });

  it("keeps valid readings inside retention, sorted by time", () => {
    const raw = JSON.stringify([
      { time: 49_000, value: 2 },
      { time: 48_000, value: 1 },
      { time: 1_000, value: 0 },
      { time: 49_500, value: "high" },
      { time: 60_000, value: 3 },
    ]);
    expect(parseReadings(raw, now, SIX_HOURS)).toEqual([
      { time: 48_000, value: 1 },
      { time: 49_000, value: 2 },
    ]);
  });
});

describe("hideGaps", () => {
  const t = (n: number) => n as UTCTimestamp;
  const series: SeriesPoint[] = [
    { time: t(1) },
    { time: t(2), value: 10 },
    { time: t(3) },
    { time: t(4), value: 20 },
    { time: t(5) },
  ];
  const result = hideGaps(series);

  it("hides an empty slot between two readings at the last value", () => {
    expect(result[2]).toEqual({
      time: 3,
      value: 10,
      lineColor: "transparent",
      topColor: "transparent",
      bottomColor: "transparent",
    });
  });

  it("leaves empty slots before the first and after the last reading as whitespace", () => {
    expect(result[0]).toEqual({ time: 1 });
    expect(result[4]).toEqual({ time: 5 });
  });

  it("keeps the readings as they are", () => {
    expect(result[1]).toEqual({ time: 2, value: 10 });
    expect(result[3]).toEqual({ time: 4, value: 20 });
  });
});
