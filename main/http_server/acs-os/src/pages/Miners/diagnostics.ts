import type { SystemInfo } from "../../utils/types/systemInfo";

/** Reasons the firmware gives for a boot, in GET /api/system/diagnostics. */
export type ResetReason =
  "unknown" | "powerOn" | "software" | "crash" | "watchdog" | "brownout" | "other";

export interface AsicErrors {
  lowDiff: number;
  invalidJob: number;
  rxInvalid: number;
  uartError: number;
}

export interface Restart {
  reason: ResetReason;
  /** Unix seconds. null when the clock was never set in that session. */
  at: number | null;
  previousRunSeconds: number;
  firmware: string;
}

export interface CrashSummary {
  task: string;
  pc: string;
  backtrace: string[];
  backtraceCorrupted: boolean;
  elfSha256: string;
}

export interface Diagnostics {
  device: {
    serialNumber: string;
    buildDate: string;
    boardVersion: string;
    deviceModel: string;
    asicModel: string;
    asicCount: number;
    macAddr: string;
  };
  available: boolean;
  firmware?: string;
  idfVersion?: string;
  uptimeSeconds?: number;
  clockSet?: boolean;
  restarts24h?: number | null;
  lifetime?: {
    boots: number;
    runSeconds: number;
    resetReasons: Record<ResetReason, number>;
    fanStalls: number;
    overheatEvents: number;
    asicErrors: AsicErrors;
  };
  session?: { asicErrors: AsicErrors; fanStalled: boolean };
  restarts?: Restart[];
  lastCrash?: CrashSummary | null;
}

/** The firmware keeps the newest 8 starts, so it can count at most 8 restarts in 24 h. */
export const RESTARTS_KEPT = 8;

/** "8+" when the count reaches what the firmware keeps: there may have been more. */
export function restartsLabel(count: number): string {
  return count >= RESTARTS_KEPT ? `${RESTARTS_KEPT}+` : String(count);
}

/** GET /api/system/diagnostics. Firmware older than the endpoint answers 404: that gives null. */
export async function fetchDiagnostics(): Promise<Diagnostics | null> {
  const response = await fetch("/api/system/diagnostics");
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`API error: ${response.status}`);
  return (await response.json()) as Diagnostics;
}

export const RESET_LABELS: Record<ResetReason, string> = {
  unknown: "Unknown",
  powerOn: "Power on",
  software: "Restart",
  crash: "Crash",
  watchdog: "Watchdog",
  brownout: "Power dip",
  other: "Other",
};

/** Reasons that point to a fault, not to an owner or a power switch. */
export const FAULT_REASONS: readonly ResetReason[] = ["crash", "watchdog", "brownout"];

export function asicErrorTotal(errors: AsicErrors | undefined): number {
  if (!errors) return 0;
  return errors.lowDiff + errors.invalidJob + errors.rxInvalid + errors.uartError;
}

/** "2 d 4 h", "3 h 12 m", "45 m". Run time and session length. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} m`;
  return `${minutes} m`;
}

/** Whole hours, for lifetime run time: "1,234 h". */
export function formatHours(seconds: number): string {
  return `${Math.floor(seconds / 3600).toLocaleString("en-US")} h`;
}

/**
 * Faults in the kept restart list. A power-on or an owner's restart is not a fault.
 * With `sinceUnix`, only faults at or after that time, plus the current start when its time is
 * unknown (it happened this session).
 */
export function faultRestarts(restarts: Restart[] | undefined, sinceUnix?: number): Restart[] {
  return (restarts ?? []).filter(
    (r, i) =>
      FAULT_REASONS.includes(r.reason) &&
      (sinceUnix === undefined || (r.at === null ? i === 0 : r.at >= sinceUnix))
  );
}

/** "None", or the non-zero kinds: "1 crash · 2 power dips". */
export function faultSummary(reasons: Record<ResetReason, number>): string {
  const parts: string[] = [];
  const add = (n: number, one: string, many: string) => {
    if (n > 0) parts.push(`${n} ${n === 1 ? one : many}`);
  };
  add(reasons.crash, "crash", "crashes");
  add(reasons.watchdog, "watchdog", "watchdogs");
  add(reasons.brownout, "power dip", "power dips");
  return parts.length > 0 ? parts.join(" · ") : "None";
}

export type Health = "good" | "watch" | "fault";

const DAY_S = 86400;

/**
 * One verdict for the reliability card. Fault: a crash, watchdog or power dip in the last 24 h, a stalled fan, or overheat mode now. Watch: ASIC errors this session, or 3 or more
 * restarts in 24 h. Good otherwise.
 */
export function reliabilityHealth(
  diag: Diagnostics | null,
  info: SystemInfo | null,
  nowUnix: number = Date.now() / 1000
): Health {
  if (!diag?.available) return info?.overheat_mode ? "fault" : "good";
  if (diag.session?.fanStalled || info?.overheat_mode) return "fault";
  if (faultRestarts(diag.restarts, nowUnix - DAY_S).length > 0) return "fault";
  if (asicErrorTotal(diag.session?.asicErrors) > 0) return "watch";
  if ((diag.restarts24h ?? 0) >= 3) return "watch";
  return "good";
}

/** Keys whose values never leave the miner in a support file. */
const SECRET_KEY = /pass|secret|token|apikey|api_key|ssid/i;

/** A copy with every secret-looking key removed, at any depth. */
export function redact<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => redact(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (!SECRET_KEY.test(key)) out[key] = redact(v);
    }
    return out as T;
  }
  return value;
}

export interface SupportSources {
  info: unknown;
  diagnostics: unknown;
  statistics: unknown;
  previousHour: unknown;
  logsRecent: unknown;
  logsErrors: unknown;
  logsCritical: unknown;
}

export const SUPPORT_FILE_VERSION = 1;

/** The support file: every source, secrets removed, with when and what made it. */
export function buildSupportFile(sources: SupportSources, createdAt: Date, uiVersion: string) {
  return {
    kind: "acs-miner-support",
    version: SUPPORT_FILE_VERSION,
    createdAt: createdAt.toISOString(),
    webUi: uiVersion,
    ...redact(sources),
  };
}

/** A file name support can sort: acs-support-<serial or mac>-<yyyymmdd-hhmm>.json */
export function supportFileName(id: string, createdAt: Date): string {
  const safe = (id || "miner").replace(/[^A-Za-z0-9]+/g, "").slice(0, 24) || "miner";
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${createdAt.getFullYear()}${pad(createdAt.getMonth() + 1)}${pad(createdAt.getDate())}-${pad(createdAt.getHours())}${pad(createdAt.getMinutes())}`;
  return `acs-support-${safe}-${stamp}.json`;
}

/** Plain text for "Copy details": what support asks for first. */
export function supportSummary(info: SystemInfo | null, diag: Diagnostics | null): string {
  const lines: string[] = [];
  const add = (label: string, value: string | number | undefined | null) => {
    if (value !== undefined && value !== null && value !== "") lines.push(`${label}: ${value}`);
  };
  add("Serial number", diag?.device.serialNumber || info?.serialnumber);
  add("Model", diag?.device.deviceModel);
  add("Board", diag?.device.boardVersion || info?.boardVersion);
  add("ASIC", info ? `${info.ASICModel} x ${info.asicCount}` : undefined);
  add("Built", diag?.device.buildDate);
  add("MAC", diag?.device.macAddr || info?.macAddr);
  add("Firmware", info?.version);
  add("Web UI partition", info?.runningPartition);
  add("Uptime", info ? formatDuration(info.uptimeSeconds) : undefined);
  if (diag?.lifetime) {
    add("Run time", formatHours(diag.lifetime.runSeconds));
    add("Boots", diag.lifetime.boots);
    add(
      "Restarts in 24 h",
      diag.restarts24h == null ? "clock not set" : restartsLabel(diag.restarts24h)
    );
    add(
      "Crashes / watchdog / power dips",
      [
        diag.lifetime.resetReasons.crash,
        diag.lifetime.resetReasons.watchdog,
        diag.lifetime.resetReasons.brownout,
      ].join(" / ")
    );
    add("Overheat events", diag.lifetime.overheatEvents);
    add("Fan stalls", diag.lifetime.fanStalls);
    add("ASIC errors (lifetime)", asicErrorTotal(diag.lifetime.asicErrors));
  }
  if (diag?.lastCrash) add("Last crash", `${diag.lastCrash.task} at ${diag.lastCrash.pc}`);
  return lines.join("\n");
}
