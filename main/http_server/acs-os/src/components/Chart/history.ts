import type { AreaData, Time, UTCTimestamp, WhitespaceData } from "lightweight-charts";
import { logger } from "../../utils/logger";

/**
 * The miner keeps no history, so the browser records each reading it receives and draws the
 * chart from that record. Times are Unix seconds.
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
export function toSeries(history: Reading[], now: number, rangeSeconds: number): SeriesPoint[] {
  const slot = Math.max(1, Math.round(rangeSeconds / SLOTS_PER_RANGE));
  const last = Math.floor(now / slot) * slot;
  const first = last - (SLOTS_PER_RANGE - 1) * slot;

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
