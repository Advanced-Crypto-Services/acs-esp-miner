/**
 * Event log data for the Logs page: read the three firmware logs, merge them into one list,
 * count, group and describe events. No DOM here, so the tests can run it.
 *
 * Every event is one thing that happened, with the miner's state at that moment in `ctx`
 * (firmware 2026-12 and later). Older events have no boot, seq or ctx; the page still shows them.
 */

export type Level = "debug" | "info" | "warning" | "error" | "critical";

export const LEVELS: Level[] = ["critical", "error", "warning", "info", "debug"];

export const LEVEL_LABEL: Record<Level, string> = {
  critical: "Critical",
  error: "Error",
  warning: "Warning",
  info: "Info",
  debug: "Debug",
};

/** Tailwind background class for the small level marker. Text stays neutral. */
export const LEVEL_MARK: Record<Level, string> = {
  critical: "bg-acs-danger",
  error: "bg-acs-danger",
  warning: "bg-acs-warning",
  info: "bg-acs-hairline",
  debug: "bg-acs-hairline",
};

const LEVEL_RANK: Record<Level, number> = { debug: 0, info: 1, warning: 2, error: 3, critical: 4 };

export const AREA_LABEL: Record<string, string> = {
  system: "System",
  power: "Power",
  network: "Network",
  mining: "Mining",
  settings: "Settings",
  theme: "Theme",
};

export interface EventContext {
  fw?: string;
  temp?: number;
  vrTemp?: number;
  fanRpm?: number;
  fanPct?: number;
  frequency?: number;
  voltage?: number;
  power?: number;
  hashRate?: number;
  pool?: string;
  overheat?: boolean;
  rssi?: number;
  freeHeap?: number;
  [key: string]: unknown;
}

export interface LogEntry {
  /** Stable id: "boot-seq", or a hash of time, area and message for older events. */
  id: string;
  /** Unix seconds; 0 when the miner's clock was not set. */
  time: number;
  boot: number | null;
  seq: number | null;
  /** Seconds since that boot, when the firmware sent it. */
  uptime: number | null;
  area: string;
  level: Level;
  message: string;
  data: unknown;
  ctx: EventContext | null;
}

/** Earlier wall clock values mean nobody set the clock (same rule as the firmware). */
export const CLOCK_IS_SET = 1_700_000_000;

export function normalizeLevel(level: unknown): Level {
  const value = typeof level === "string" ? level.toLowerCase() : "";
  if (value === "warn" || value === "warning") return "warning";
  if (value === "error" || value === "err") return "error";
  if (value === "critical" || value === "fatal") return "critical";
  if (value === "debug") return "debug";
  return "info";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function parseEvent(raw: unknown): LogEntry | null {
  if (raw == null || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  const message = typeof e.message === "string" ? e.message : "";
  const area = typeof e.type === "string" && e.type ? e.type.toLowerCase() : "system";
  const time = num(e.timestamp) ?? 0;
  const boot = num(e.boot);
  const seq = num(e.seq);
  const id = boot != null && seq != null ? `${boot}-${seq}` : `t${hash(`${time}|${area}|${message}`)}`;
  const ctx = e.ctx != null && typeof e.ctx === "object" ? (e.ctx as EventContext) : null;
  return {
    id,
    time,
    boot,
    seq,
    uptime: num(e.uptime),
    area,
    level: normalizeLevel(e.level),
    message,
    data: e.data ?? null,
    ctx,
  };
}

/**
 * Newer first. Events with boot and seq sort by them (they keep their order when the clock
 * was not set). Older events without them came from earlier firmware, so they sort after
 * every numbered event, by time. One rule for every pair keeps the sort consistent.
 */
export function compareEvents(a: LogEntry, b: LogEntry): number {
  const aNumbered = a.boot != null && a.seq != null;
  const bNumbered = b.boot != null && b.seq != null;
  if (aNumbered && bNumbered) {
    if (a.boot !== b.boot) return (b.boot as number) - (a.boot as number);
    return (b.seq as number) - (a.seq as number);
  }
  if (aNumbered !== bNumbered) return aNumbered ? -1 : 1;
  return b.time - a.time;
}

/** Merge the recent, error and critical logs; the same event in two files counts once. */
export function mergeEvents(...lists: unknown[][]): LogEntry[] {
  const byId = new Map<string, LogEntry>();
  for (const list of lists) {
    for (const raw of list) {
      const entry = parseEvent(raw);
      if (entry && !byId.has(entry.id)) byId.set(entry.id, entry);
    }
  }
  return [...byId.values()].sort(compareEvents);
}

export interface Filters {
  levels: Set<Level>;
  areas: Set<string>;
  text: string;
}

export function matches(entry: LogEntry, filters: Filters): boolean {
  if (filters.levels.size > 0 && !filters.levels.has(entry.level)) return false;
  if (filters.areas.size > 0 && !filters.areas.has(entry.area)) return false;
  const text = filters.text.trim().toLowerCase();
  if (text) {
    const haystack = `${entry.message} ${entry.area} ${JSON.stringify(entry.data ?? "")}`.toLowerCase();
    if (!haystack.includes(text)) return false;
  }
  return true;
}

export function countBy<K extends string>(entries: LogEntry[], key: (e: LogEntry) => K): Map<K, number> {
  const counts = new Map<K, number>();
  for (const entry of entries) counts.set(key(entry), (counts.get(key(entry)) ?? 0) + 1);
  return counts;
}

export function worse(a: Level, b: Level): Level {
  return LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b;
}

export function isProblem(level: Level): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK.warning;
}

export interface Bucket {
  start: number;
  count: number;
  worst: Level | null;
}

/** Events per hour for the `hours` before `now`. Events without a set clock are left out. */
export function bucketByHour(entries: LogEntry[], now: number, hours: number): Bucket[] {
  const hour = 3600;
  const end = Math.ceil(now / hour) * hour;
  const first = end - hours * hour;
  const buckets: Bucket[] = Array.from({ length: hours }, (_, i) => ({
    start: first + i * hour,
    count: 0,
    worst: null,
  }));
  for (const entry of entries) {
    if (entry.time < CLOCK_IS_SET || entry.time < first || entry.time >= end) continue;
    const bucket = buckets[Math.floor((entry.time - first) / hour)];
    bucket.count++;
    bucket.worst = bucket.worst ? worse(bucket.worst, entry.level) : entry.level;
  }
  return buckets;
}

/** Where the owner last clicked "Mark all as seen": the position of the newest event then. */
export interface SeenMark {
  boot: number | null;
  seq: number | null;
  time: number;
}

export function markOf(entry: LogEntry): SeenMark {
  return { boot: entry.boot, seq: entry.seq, time: entry.time };
}

export function parseMark(text: string | null): SeenMark | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<SeenMark>;
    if (typeof value.time !== "number") return null;
    return { boot: num(value.boot), seq: num(value.seq), time: value.time };
  } catch {
    return null; // an older format: show everything once
  }
}

/**
 * Warnings and worse after the seen mark. The mark is a position, not an event id, so it
 * still works after the marked event has rotated out of the log.
 */
export function needsAttention(entries: LogEntry[], seen: SeenMark | null): LogEntry[] {
  const mark = seen ? ({ ...seen, id: "", area: "", level: "info", message: "", data: null, ctx: null, uptime: null } as LogEntry) : null;
  return entries.filter((e) => isProblem(e.level) && (!mark || compareEvents(e, mark) < 0));
}

/** The `radius` events before and after `entry` in the full list (newest first). */
export function around(entries: LogEntry[], entry: LogEntry, radius = 4): LogEntry[] {
  const index = entries.findIndex((e) => e.id === entry.id);
  if (index < 0) return [];
  return entries.slice(Math.max(0, index - radius), index + radius + 1);
}

const CTX_FIELDS: { key: keyof EventContext; label: string; unit?: string; digits?: number }[] = [
  { key: "temp", label: "Chip temp", unit: "°C", digits: 1 },
  { key: "vrTemp", label: "VR temp", unit: "°C", digits: 1 },
  { key: "fanRpm", label: "Fan", unit: "rpm", digits: 0 },
  { key: "fanPct", label: "Fan duty", unit: "%", digits: 0 },
  { key: "frequency", label: "Frequency", unit: "MHz", digits: 0 },
  { key: "voltage", label: "Input", unit: "mV", digits: 0 },
  { key: "power", label: "Power", unit: "W", digits: 1 },
  { key: "hashRate", label: "Hashrate", unit: "GH/s", digits: 1 },
  { key: "pool", label: "Pool" },
  { key: "overheat", label: "Overheat mode" },
  { key: "rssi", label: "Wi-Fi signal", unit: "dBm", digits: 0 },
  { key: "freeHeap", label: "Free memory", unit: "B", digits: 0 },
  { key: "fw", label: "Firmware" },
];

function show(value: unknown, unit?: string, digits?: number): string {
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "number") {
    const text =
      digits != null
        ? value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
        : String(value);
    return unit ? `${text} ${unit}` : text;
  }
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Every field of an event as label and value, for the details panel. */
export function describe(entry: LogEntry): { group: string; rows: [string, string][] }[] {
  const event: [string, string][] = [
    ["Level", LEVEL_LABEL[entry.level]],
    ["Area", AREA_LABEL[entry.area] ?? entry.area],
    ["Time", entry.time >= CLOCK_IS_SET ? new Date(entry.time * 1000).toLocaleString() : "Clock not set"],
  ];
  if (entry.uptime != null) event.push(["Since restart", formatUptime(entry.uptime)]);
  if (entry.boot != null) event.push(["Boot", String(entry.boot)]);
  if (entry.seq != null) event.push(["Event no.", String(entry.seq)]);
  const groups = [{ group: "Event", rows: event }];

  if (entry.data != null && entry.data !== "") {
    const rows: [string, string][] =
      typeof entry.data === "object" && !Array.isArray(entry.data)
        ? Object.entries(entry.data as Record<string, unknown>).map(([k, v]) => [k, show(v)])
        : [["data", show(entry.data)]];
    if (rows.length) groups.push({ group: "Details", rows });
  }

  if (entry.ctx) {
    const rows: [string, string][] = [];
    const ctx = entry.ctx;
    for (const field of CTX_FIELDS) {
      if (ctx[field.key] != null) rows.push([field.label, show(ctx[field.key], field.unit, field.digits)]);
    }
    for (const [key, value] of Object.entries(ctx)) {
      if (!CTX_FIELDS.some((f) => f.key === key) && value != null) rows.push([key, show(value)]);
    }
    groups.push({ group: "Miner at that moment", rows });
  }
  return groups;
}

/** Clock text for a list row: HH:MM:SS, or time since restart when the clock was not set. */
export function rowTime(entry: LogEntry): string {
  if (entry.time >= CLOCK_IS_SET) {
    return new Date(entry.time * 1000).toLocaleTimeString("en-GB", { hour12: false });
  }
  return entry.uptime != null ? `+${formatUptime(entry.uptime)}` : "--:--:--";
}

/** Day heading for a list row, or a boot heading when the clock was not set. */
export function rowDay(entry: LogEntry): string {
  if (entry.time >= CLOCK_IS_SET) {
    return new Date(entry.time * 1000).toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  }
  return entry.boot != null ? `Boot ${entry.boot}, clock not set` : "Clock not set";
}

/** One event as pasteable JSON for a support ticket. */
export function eventJson(entry: LogEntry): string {
  return JSON.stringify(
    {
      id: entry.id,
      time: entry.time >= CLOCK_IS_SET ? new Date(entry.time * 1000).toISOString() : null,
      uptime: entry.uptime,
      boot: entry.boot,
      area: entry.area,
      level: entry.level,
      message: entry.message,
      data: entry.data,
      ctx: entry.ctx,
    },
    null,
    2,
  );
}

async function getJson(url: string): Promise<Record<string, unknown>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

export interface LogData {
  entries: LogEntry[];
  totalErrors: number | null;
  totalCritical: number | null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Read all three logs. Throws when the recent log cannot be read. */
export async function fetchLogData(): Promise<LogData> {
  const [recent, errors, critical] = await Promise.all([
    getJson("/api/logs/recent?limit=100"),
    getJson("/api/logs/error").catch(() => null),
    getJson("/api/logs/critical").catch(() => null),
  ]);
  return {
    entries: mergeEvents(list(recent.events), list(errors?.errors), list(critical?.critical)),
    totalErrors: num(errors?.totalErrors),
    totalCritical: num(critical?.totalCritical),
  };
}

/** A line from the live console: ESP-IDF "W (1234) tag: text", colour codes removed. */
export interface ConsoleLine {
  level: Level;
  text: string;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

export function parseConsoleLine(raw: string): ConsoleLine {
  const text = raw.replace(ANSI, "").replace(/\r?\n$/, "");
  const letter = /^([EWIDV]) \(\d+\)/.exec(text)?.[1];
  const level: Level =
    letter === "E" ? "error" : letter === "W" ? "warning" : letter === "D" || letter === "V" ? "debug" : "info";
  return { level, text };
}
