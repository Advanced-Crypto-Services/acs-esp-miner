import type { UTCTimestamp } from "lightweight-charts";
import { describe, expect, it } from "vitest";
import {
  CHART_RANGES,
  RETENTION_SECONDS,
  appendReading,
  hideGaps,
  mergeReadings,
  parseReadings,
  parseStatistics,
  toSeries,
  type SeriesPoint,
} from "../history";

const SIX_HOURS = 6 * 60 * 60;
const DAY = 24 * 60 * 60;

describe("CHART_RANGES", () => {
  it("offers 30 min to 24 h, shortest first", () => {
    expect(CHART_RANGES.map((range) => range.key)).toEqual([
      "30m",
      "1h",
      "2h",
      "4h",
      "6h",
      "12h",
      "24h",
    ]);
  });
});

describe("RETENTION_SECONDS", () => {
  it("covers the longest range, 24 hours", () => {
    expect(RETENTION_SECONDS).toBe(DAY);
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

  it("uses 8-minute slots for 24 hours", () => {
    // 86_400 s / 180 slots = 480 s.
    const day = toSeries([], DAY, DAY);
    expect(day).toHaveLength(180);
    expect(Number(day[1].time) - Number(day[0].time)).toBe(480);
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

describe("parseStatistics", () => {
  // The browser clock reads 1_000_000 s. The miner answered 90 min after boot, so boot was at
  // 1_000_000 - 5_400 = 994_600 s, and a row sampled 60 s after boot is at 994_660 s.
  const nowMs = 1_000_000_000;
  const response = {
    currentTimestamp: 5_400_000,
    labels: ["hashRate", "temp", "vrTemp", "power", "fanrpm", "timestamp"],
    statistics: [
      [1021.4, 58.2, 61.0, 18.9, 4320, 60_000],
      [1018.756, 58.4, 61.2, 18.9, 4335, 120_000],
    ],
  };

  it("converts boot-relative rows to hashrate readings in Unix seconds", () => {
    expect(parseStatistics(response, nowMs)).toEqual([
      { time: 994_660, value: 1021.4 },
      { time: 994_720, value: 1018.76 },
    ]);
  });

  it("finds the columns by label, so a filtered response works", () => {
    const filtered = {
      currentTimestamp: 5_400_000,
      labels: ["hashRate", "timestamp"],
      statistics: [[1021.4, 60_000]],
    };
    expect(parseStatistics(filtered, nowMs)).toEqual([{ time: 994_660, value: 1021.4 }]);
  });

  it("drops rows with values that are not finite numbers", () => {
    const messy = {
      ...response,
      statistics: [
        [null, 58.2, 61.0, 18.9, 4320, 60_000],
        [1021.4, 58.2, 61.0, 18.9, 4320, "120000"],
        "not a row",
        [1018.7, 58.4, 61.2, 18.9, 4335, 180_000],
      ],
    };
    expect(parseStatistics(messy, nowMs)).toEqual([{ time: 994_780, value: 1018.7 }]);
  });

  it("drops a row newer than the response itself", () => {
    const future = { ...response, statistics: [[1021.4, 58, 61, 19, 4320, 5_460_000]] };
    expect(parseStatistics(future, nowMs)).toEqual([]);
  });

  it("returns nothing for a response it cannot read", () => {
    expect(parseStatistics(null, nowMs)).toEqual([]);
    expect(parseStatistics("<html>", nowMs)).toEqual([]);
    expect(parseStatistics({ ...response, currentTimestamp: "5400000" }, nowMs)).toEqual([]);
    expect(parseStatistics({ ...response, labels: ["temp", "timestamp"] }, nowMs)).toEqual([]);
    expect(parseStatistics({ ...response, statistics: {} }, nowMs)).toEqual([]);
  });
});

describe("mergeReadings", () => {
  it("lets a device row replace browser readings in the same minute and keeps the rest", () => {
    // Minutes are floor(time / 60): 990_000 → 16_500, 994_650 and 994_665 → 16_577,
    // 994_700 → 16_578, 994_790 → 16_579. The device rows fall in minutes 16_577 and 16_578.
    const browser = [
      { time: 990_000, value: 5 },
      { time: 994_650, value: 1 },
      { time: 994_665, value: 2 },
      { time: 994_700, value: 3 },
      { time: 994_790, value: 9 },
    ];
    const device = [
      { time: 994_660, value: 1021.4 },
      { time: 994_720, value: 1018.7 },
    ];
    expect(mergeReadings(browser, device)).toEqual([
      { time: 990_000, value: 5 },
      { time: 994_660, value: 1021.4 },
      { time: 994_720, value: 1018.7 },
      { time: 994_790, value: 9 },
    ]);
  });

  it("returns the browser readings unchanged when the device has none", () => {
    const browser = [{ time: 100, value: 1 }];
    expect(mergeReadings(browser, [])).toEqual(browser);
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
