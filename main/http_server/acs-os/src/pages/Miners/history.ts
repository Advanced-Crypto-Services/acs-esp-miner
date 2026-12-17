import type { Reading } from "../../components/Chart/history";
import type { Restart } from "./diagnostics";

/**
 * The miner's history, for the History section of the Miner page.
 * Live: GET /api/system/statistics (RAM, cleared by a restart, one row per minute).
 * Saved: GET /api/system/statistics/previous (the last hour on flash, kept over a restart).
 */

export interface Metric {
  key: string;
  label: string;
  unit: string;
  digits: number;
  /** CSV header, with the unit. */
  csv: string;
}

export const METRICS: Metric[] = [
  { key: "hashRate", label: "Hashrate", unit: "GH/s", digits: 0, csv: "hashrate_ghs" },
  { key: "temp", label: "ASIC temp", unit: "°C", digits: 1, csv: "asic_temp_c" },
  { key: "vrTemp", label: "VR temp", unit: "°C", digits: 0, csv: "vr_temp_c" },
  { key: "power", label: "Power", unit: "W", digits: 1, csv: "power_w" },
  { key: "fanrpm", label: "Fan", unit: "RPM", digits: 0, csv: "fan_rpm" },
  { key: "asicErrors", label: "ASIC errors", unit: "per min", digits: 0, csv: "asic_errors" },
];

export interface Row {
  /** Unix seconds. */
  time: number;
  values: Record<string, number | null>;
}

export interface Table {
  /** Metric keys present in the response, in METRICS order. */
  columns: string[];
  rows: Row[];
}

export type SavedReason = "restart" | "overheat" | "periodic";

export interface SavedHour extends Table {
  reason: SavedReason;
  /** Unix seconds when the miner wrote the file. null when its clock was not set. */
  savedAt: number | null;
}

export interface SavedHistory {
  previous: SavedHour | null;
  lastOverheat: SavedHour | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Reads rows whose timestamp is milliseconds since a boot. bootSeconds is the Unix time of
 * that boot. A row without a valid timestamp is dropped; a value the sensor missed is null.
 */
function readRows(labels: unknown, statistics: unknown, bootSeconds: number): Table | null {
  if (!Array.isArray(labels) || !Array.isArray(statistics)) return null;
  const timeAt = labels.indexOf("timestamp");
  if (timeAt < 0) return null;
  const columns = METRICS.map((m) => m.key).filter((key) => labels.includes(key));

  const rows: Row[] = [];
  for (const raw of statistics) {
    if (!Array.isArray(raw)) continue;
    const sampledMs: unknown = raw[timeAt];
    if (!isFiniteNumber(sampledMs)) continue;
    const values: Record<string, number | null> = {};
    for (const key of columns) {
      const value: unknown = raw[labels.indexOf(key)];
      values[key] = isFiniteNumber(value) ? value : null;
    }
    rows.push({ time: Math.floor(bootSeconds + sampledMs / 1000), values });
  }
  rows.sort((a, b) => a.time - b.time);
  return { columns, rows };
}

/** Converts a GET /api/system/statistics response. nowMs is the browser's clock. */
export function parseLiveTable(json: unknown, nowMs: number): Table | null {
  if (!isRecord(json) || !isFiniteNumber(json.currentTimestamp)) return null;
  const bootSeconds = (nowMs - json.currentTimestamp) / 1000;
  const table = readRows(json.labels, json.statistics, bootSeconds);
  if (!table) return null;
  // A row stamped after the response was made is not real.
  const limit = Math.floor(nowMs / 1000);
  return { ...table, rows: table.rows.filter((row) => row.time <= limit) };
}

function parseSaved(labels: unknown, json: unknown): SavedHour | null {
  if (!isRecord(json)) return null;
  const reason = json.reason;
  if (reason !== "restart" && reason !== "overheat" && reason !== "periodic") return null;
  const uptime = isFiniteNumber(json.savedUptimeSeconds) ? json.savedUptimeSeconds : 0;
  const savedAt = isFiniteNumber(json.savedAt) ? json.savedAt : null;
  // Without a clock, the rows count from 0 so the chart still shows the shape of the hour.
  const bootSeconds = savedAt === null ? 0 : savedAt - uptime;
  const table = readRows(labels, json.statistics, bootSeconds);
  if (!table || table.rows.length === 0) return null;
  if (savedAt === null) {
    const first = table.rows[0].time;
    table.rows = table.rows.map((row) => ({ ...row, time: row.time - first }));
  }
  return { ...table, reason, savedAt };
}

/** Converts a GET /api/system/statistics/previous response. */
export function parseSavedHistory(json: unknown): SavedHistory {
  if (!isRecord(json)) return { previous: null, lastOverheat: null };
  return {
    previous: parseSaved(json.labels, json.previous),
    lastOverheat: parseSaved(json.labels, json.lastOverheat),
  };
}

/** One metric as chart readings, rounded to its digits. Missing values are left out. */
export function readingsFor(table: Table | null, key: string): Reading[] {
  if (!table) return [];
  const metric = METRICS.find((m) => m.key === key);
  const scale = 10 ** (metric?.digits ?? 2);
  const readings: Reading[] = [];
  for (const row of table.rows) {
    const value = row.values[key];
    if (value == null) continue;
    readings.push({ time: row.time, value: Math.round(value * scale) / scale });
  }
  return readings;
}

export interface Summary {
  latest: number;
  average: number;
  min: number;
  max: number;
  /** Sum of the readings. Used for ASIC errors, where the total matters more than the mean. */
  total: number;
}

/** Statistics for the readings from `since` (Unix seconds) on. null when there are none. */
export function summarize(readings: Reading[], since: number): Summary | null {
  const inRange = readings.filter((r) => r.time >= since);
  if (inRange.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  let total = 0;
  for (const r of inRange) {
    min = Math.min(min, r.value);
    max = Math.max(max, r.value);
    total += r.value;
  }
  return {
    latest: inRange[inRange.length - 1].value,
    average: total / inRange.length,
    min,
    max,
    total,
  };
}

export type EventKind = "restart" | "crash" | "overheat";

export interface HistoryEvent {
  time: number;
  kind: EventKind;
  label: string;
}

const CRASH_REASONS = new Set(["crash", "watchdog", "brownout"]);

/**
 * Restarts and overheat stops between `from` and `to` (Unix seconds), newest first. Restarts
 * come from the diagnostics record; an overheat stop is the time the miner saved that hour.
 */
export function eventsBetween(
  restarts: Restart[] | undefined,
  saved: SavedHistory | null,
  from: number,
  to: number,
  resetLabels: Record<string, string>
): HistoryEvent[] {
  const events: HistoryEvent[] = [];
  for (const r of restarts ?? []) {
    if (r.at == null || r.at < from || r.at > to) continue;
    events.push({
      time: r.at,
      kind: CRASH_REASONS.has(r.reason) ? "crash" : "restart",
      label: `Restarted: ${resetLabels[r.reason] ?? r.reason}`,
    });
  }
  const overheatAt = saved?.lastOverheat?.savedAt;
  if (overheatAt != null && overheatAt >= from && overheatAt <= to) {
    events.push({ time: overheatAt, kind: "overheat", label: "Overheat stop" });
  }
  return events.sort((a, b) => b.time - a.time);
}

function csvNumber(value: number | null): string {
  return value == null ? "" : String(value);
}

/**
 * The table as CSV, one row per minute, oldest first. Times are ISO 8601 UTC. When the clock
 * was not set (clockSet false), the first column counts seconds from the first row instead.
 */
export function toCsv(table: Table, clockSet = true): string {
  const metrics = METRICS.filter((m) => table.columns.includes(m.key));
  const header = [clockSet ? "time_utc" : "seconds", ...metrics.map((m) => m.csv)].join(",");
  const lines = table.rows.map((row) =>
    [
      clockSet ? new Date(row.time * 1000).toISOString() : String(row.time),
      ...metrics.map((m) => csvNumber(row.values[m.key])),
    ].join(",")
  );
  return [header, ...lines].join("\n") + "\n";
}

/** A file name such as miner-history-SERIAL-live-20261217-1350.csv (UTC). */
export function csvFileName(serial: string, view: string, nowMs: number): string {
  const stamp = new Date(nowMs).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const id = serial.replace(/[^A-Za-z0-9_-]/g, "") || "miner";
  return `miner-history-${id}-${view}-${stamp}.csv`;
}

export async function fetchLiveTable(): Promise<Table | null> {
  const response = await fetch("/api/system/statistics");
  if (!response.ok) throw new Error(`API error: ${response.status}`);
  return parseLiveTable(await response.json(), Date.now());
}

/** Firmware without the saved hour answers 404; that gives no saved history. */
export async function fetchSavedHistory(): Promise<SavedHistory> {
  const response = await fetch("/api/system/statistics/previous");
  if (response.status === 404) return { previous: null, lastOverheat: null };
  if (!response.ok) throw new Error(`API error: ${response.status}`);
  return parseSavedHistory(await response.json());
}
