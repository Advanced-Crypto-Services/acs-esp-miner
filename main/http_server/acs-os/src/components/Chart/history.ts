import type { AreaData, Time, UTCTimestamp, WhitespaceData } from "lightweight-charts";
import { logger } from "../../utils/logger";

/**
 * The browser records each reading it receives, and merges in the history the miner keeps
 * (GET /api/system/statistics) when the page loads. Times are Unix seconds.
 */
export interface Reading {
  time: number;
  value: number;
}

export type SeriesPoint = AreaData<Time> | WhitespaceData<Time>;

export interface ChartRange {
  key: string;
  label: string;
  seconds: number;
}

export const CHART_RANGES = [
  { key: "30m", label: "30 min", seconds: 30 * 60 },
  { key: "1h", label: "1 h", seconds: 60 * 60 },
  { key: "2h", label: "2 h", seconds: 2 * 60 * 60 },
  { key: "4h", label: "4 h", seconds: 4 * 60 * 60 },
  { key: "6h", label: "6 h", seconds: 6 * 60 * 60 },
  { key: "12h", label: "12 h", seconds: 12 * 60 * 60 },
  { key: "24h", label: "24 h", seconds: 24 * 60 * 60 },
] as const satisfies readonly ChartRange[];

export type ChartRangeKey = (typeof CHART_RANGES)[number]["key"];

/** The browser keeps readings for the longest range it can show. */
export const RETENTION_SECONDS = Math.max(...CHART_RANGES.map((range) => range.seconds));

/** Every range draws this many time slots, so a long range is as smooth as a short one. */
const SLOTS_PER_RANGE = 180;

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/**
 * Adds a reading and drops those older than the retention window. A reading at or before the
 * newest one kept (a clock that moved back) replaces the later readings.
 */
export function appendReading(
  history: Reading[],
  reading: Reading,
  retentionSeconds: number
): Reading[] {
  const cutoff = reading.time - retentionSeconds;
  return [...history.filter((r) => r.time > cutoff && r.time < reading.time), reading];
}

/**
 * Averages the readings into fixed time slots across the whole range. A slot with no reading
 * becomes whitespace, so time the page was closed shows as a gap, and the axis always spans
 * the full range.
 */
export function toSeries(
  history: Reading[],
  now: number,
  rangeSeconds: number,
  /** Data sampled once a minute passes 60, so a short range does not split it with gaps. */
  minSlotSeconds = 1
): SeriesPoint[] {
  const slot = Math.max(minSlotSeconds, Math.round(rangeSeconds / SLOTS_PER_RANGE));
  const slots = Math.ceil(rangeSeconds / slot);
  const last = Math.floor(now / slot) * slot;
  const first = last - (Math.min(slots, SLOTS_PER_RANGE) - 1) * slot;

  const sums = new Map<number, { sum: number; count: number }>();
  for (const reading of history) {
    const key = Math.floor(reading.time / slot) * slot;
    if (key < first || key > last) continue;
    const bucket = sums.get(key) ?? { sum: 0, count: 0 };
    bucket.sum += reading.value;
    bucket.count += 1;
    sums.set(key, bucket);
  }

  const series: SeriesPoint[] = [];
  for (let time = first; time <= last; time += slot) {
    // lightweight-charts brands Unix seconds as UTCTimestamp; the number is already one.
    const stamp = time as UTCTimestamp;
    const bucket = sums.get(time);
    series.push(bucket ? { time: stamp, value: bucket.sum / bucket.count } : { time: stamp });
  }
  return series;
}

function isReading(item: unknown): item is Reading {
  if (typeof item !== "object" || item === null) return false;
  if (!("time" in item) || !("value" in item)) return false;
  return Number.isFinite(item.time) && Number.isFinite(item.value);
}

/** Reads stored history. Anything that does not parse, or is past retention, is dropped. */
export function parseReadings(
  raw: string | null,
  now: number,
  retentionSeconds: number
): Reading[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isReading)
      .filter((r) => r.time > now - retentionSeconds && r.time <= now)
      .sort((a, b) => a.time - b.time);
  } catch (error) {
    logger.warn("Stored chart history is not valid JSON; starting empty:", error);
    return [];
  }
}

export function loadReadings(key: string, now: number, retentionSeconds: number): Reading[] {
  try {
    return parseReadings(window.localStorage.getItem(key), now, retentionSeconds);
  } catch (error) {
    logger.warn("Failed to read chart history from localStorage:", error);
    return [];
  }
}

export function saveReadings(key: string, history: Reading[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(history));
  } catch (error) {
    logger.warn("Failed to save chart history to localStorage:", error);
  }
}

const HIDDEN = "transparent";

/**
 * The chart joins its points across whitespace, which would draw a closed page as real data.
 * Each empty slot between two readings becomes an invisible point at the last value, so the
 * gap shows as empty space. Empty slots before the first reading stay whitespace.
 */
export function hideGaps(series: SeriesPoint[]): SeriesPoint[] {
  // The build targets ES2020, which has no findLastIndex.
  let lastReading = -1;
  series.forEach((point, i) => {
    if ("value" in point) lastReading = i;
  });
  let lastValue: number | null = null;
  return series.map((point, i) => {
    if ("value" in point) {
      lastValue = point.value;
      return point;
    }
    if (lastValue === null || i > lastReading) return point;
    return {
      time: point.time,
      value: lastValue,
      lineColor: HIDDEN,
      topColor: HIDDEN,
      bottomColor: HIDDEN,
    };
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Converts a /api/system/statistics response into hashrate readings, oldest first. Row times are
 * milliseconds since boot, so each one is placed relative to the response's currentTimestamp.
 * A response it cannot read gives no readings; a row with a bad value is dropped.
 */
export function parseStatistics(json: unknown, nowMs: number): Reading[] {
  if (!isRecord(json)) return [];
  const { currentTimestamp, labels, statistics } = json;
  if (!isFiniteNumber(currentTimestamp) || !Array.isArray(labels) || !Array.isArray(statistics)) {
    return [];
  }
  const valueAt = labels.indexOf("hashRate");
  const timeAt = labels.indexOf("timestamp");
  if (valueAt < 0 || timeAt < 0) return [];

  const bootMs = nowMs - currentTimestamp;
  const readings: Reading[] = [];
  for (const row of statistics) {
    if (!Array.isArray(row)) continue;
    const value: unknown = row[valueAt];
    const sampledMs: unknown = row[timeAt];
    if (!isFiniteNumber(value) || !isFiniteNumber(sampledMs) || sampledMs > currentTimestamp) {
      continue;
    }
    readings.push({
      time: Math.floor((bootMs + sampledMs) / 1000),
      value: Math.round(value * 100) / 100,
    });
  }
  return readings.sort((a, b) => a.time - b.time);
}

const minuteOf = (reading: Reading) => Math.floor(reading.time / 60);

/**
 * Merges the miner's history into the browser's. The miner samples once a minute, so a device
 * reading replaces the browser readings in its minute. Browser readings in other minutes stay:
 * they are finer than the device's, or older than its window.
 */
export function mergeReadings(browser: Reading[], device: Reading[]): Reading[] {
  if (device.length === 0) return browser;
  const deviceMinutes = new Set(device.map(minuteOf));
  return [...device, ...browser.filter((reading) => !deviceMinutes.has(minuteOf(reading)))].sort(
    (a, b) => a.time - b.time
  );
}
