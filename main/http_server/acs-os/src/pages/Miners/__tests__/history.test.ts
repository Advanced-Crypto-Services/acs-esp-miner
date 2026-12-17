import { describe, expect, it } from "vitest";
import {
  csvFileName,
  eventsBetween,
  parseLiveTable,
  parseSavedHistory,
  readingsFor,
  summarize,
  toCsv,
} from "../history";
import { RESET_LABELS, type Restart } from "../diagnostics";

const LABELS = ["hashRate", "temp", "vrTemp", "power", "fanrpm", "asicErrors", "timestamp"];
const NOW_MS = 1_800_000_000_000; // Unix 1800000000

describe("parseLiveTable", () => {
  it("places rows in wall-clock time from currentTimestamp", () => {
    const table = parseLiveTable(
      {
        currentTimestamp: 180_000,
        labels: LABELS,
        statistics: [
          [1000, 55.5, 60, 18.9, 4300, 0, 60_000],
          [1010, null, 61, 19.0, 4310, 2, 120_000],
        ],
      },
      NOW_MS
    );
    expect(table?.columns).toEqual(["hashRate", "temp", "vrTemp", "power", "fanrpm", "asicErrors"]);
    expect(table?.rows.map((r) => r.time)).toEqual([1_799_999_880, 1_799_999_940]);
    expect(table?.rows[1].values.temp).toBeNull();
  });

  it("drops rows stamped after the response and rejects bad shapes", () => {
    const table = parseLiveTable(
      { currentTimestamp: 60_000, labels: LABELS, statistics: [[1, 1, 1, 1, 1, 0, 120_000]] },
      NOW_MS
    );
    expect(table?.rows).toEqual([]);
    expect(parseLiveTable({ labels: LABELS }, NOW_MS)).toBeNull();
    expect(parseLiveTable("nope", NOW_MS)).toBeNull();
  });

  it("works with older firmware that has no asicErrors column", () => {
    const table = parseLiveTable(
      {
        currentTimestamp: 60_000,
        labels: ["hashRate", "temp", "vrTemp", "power", "fanrpm", "timestamp"],
        statistics: [[1000, 55, 60, 18, 4300, 60_000]],
      },
      NOW_MS
    );
    expect(table?.columns).not.toContain("asicErrors");
  });
});

describe("parseSavedHistory", () => {
  it("reads both saved hours with wall-clock times", () => {
    const saved = parseSavedHistory({
      labels: LABELS,
      previous: {
        reason: "restart",
        savedUptimeSeconds: 600,
        savedAt: 1_800_000_000,
        statistics: [[1000, 55, 60, 18, 4300, 0, 540_000]],
      },
      lastOverheat: null,
    });
    expect(saved.previous?.rows[0].time).toBe(1_799_999_940);
    expect(saved.previous?.reason).toBe("restart");
    expect(saved.lastOverheat).toBeNull();
  });

  it("counts from 0 when the clock was not set", () => {
    const saved = parseSavedHistory({
      labels: LABELS,
      previous: {
        reason: "periodic",
        savedUptimeSeconds: 600,
        savedAt: null,
        statistics: [
          [1, 1, 1, 1, 1, 0, 480_000],
          [1, 1, 1, 1, 1, 0, 540_000],
        ],
      },
      lastOverheat: null,
    });
    expect(saved.previous?.rows.map((r) => r.time)).toEqual([0, 60]);
    expect(saved.previous?.savedAt).toBeNull();
  });

  it("ignores unknown reasons and empty files", () => {
    const saved = parseSavedHistory({
      labels: LABELS,
      previous: { reason: "other", statistics: [] },
      lastOverheat: { reason: "overheat", savedAt: 1, savedUptimeSeconds: 1, statistics: [] },
    });
    expect(saved).toEqual({ previous: null, lastOverheat: null });
  });
});

describe("readingsFor and summarize", () => {
  const table = {
    columns: ["hashRate", "asicErrors"],
    rows: [
      { time: 100, values: { hashRate: 1000.4, asicErrors: 1 } },
      { time: 160, values: { hashRate: null, asicErrors: 0 } },
      { time: 220, values: { hashRate: 1020.6, asicErrors: 3 } },
    ],
  };

  it("skips missing values and rounds to the metric's digits", () => {
    expect(readingsFor(table, "hashRate")).toEqual([
      { time: 100, value: 1000 },
      { time: 220, value: 1021 },
    ]);
  });

  it("summarizes only the readings in range", () => {
    expect(summarize(readingsFor(table, "asicErrors"), 150)).toEqual({
      latest: 3,
      average: 1.5,
      min: 0,
      max: 3,
      total: 3,
    });
    expect(summarize([], 0)).toBeNull();
  });
});

describe("eventsBetween", () => {
  const restarts: Restart[] = [
    { reason: "watchdog", at: 500, previousRunSeconds: 10, firmware: "v1" },
    { reason: "software", at: 300, previousRunSeconds: 10, firmware: "v1" },
    { reason: "powerOn", at: null, previousRunSeconds: 0, firmware: "v1" },
    { reason: "software", at: 50, previousRunSeconds: 10, firmware: "v1" },
  ];
  const saved = {
    previous: null,
    lastOverheat: { columns: [], rows: [], reason: "overheat" as const, savedAt: 400 },
  };

  it("lists restarts and overheat stops in the window, newest first", () => {
    const events = eventsBetween(restarts, saved, 100, 600, RESET_LABELS);
    expect(events.map((e) => [e.time, e.kind])).toEqual([
      [500, "crash"],
      [400, "overheat"],
      [300, "restart"],
    ]);
  });
});

describe("toCsv", () => {
  const table = {
    columns: ["hashRate", "temp"],
    rows: [{ time: 1_800_000_000, values: { hashRate: 1000.5, temp: null } }],
  };

  it("writes ISO times and leaves missing values empty", () => {
    expect(toCsv(table)).toBe(
      "time_utc,hashrate_ghs,asic_temp_c\n2027-01-15T08:00:00.000Z,1000.5,\n"
    );
  });

  it("writes seconds when the clock was not set", () => {
    expect(toCsv({ ...table, rows: [{ time: 60, values: { hashRate: 1, temp: 2 } }] }, false)).toBe(
      "seconds,hashrate_ghs,asic_temp_c\n60,1,2\n"
    );
  });

  it("makes a safe file name", () => {
    expect(csvFileName("AB 12/34", "live", NOW_MS)).toBe(
      "miner-history-AB1234-live-20270115-0800.csv"
    );
    expect(csvFileName("", "previous", NOW_MS)).toBe(
      "miner-history-miner-previous-20270115-0800.csv"
    );
  });
});

describe("restartsLabel", () => {
  it("shows 8+ when the count reaches the starts the firmware keeps", async () => {
    const { restartsLabel } = await import("../diagnostics");
    expect(restartsLabel(3)).toBe("3");
    expect(restartsLabel(8)).toBe("8+");
  });
});
