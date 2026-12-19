/** Pool page helpers with no UI: the edit draft, its checks, labels and pool events. */
import type { LogEntry } from "../Logs/events";
import { OTHER_POOL, addressError, findPreset, splitStratumUser } from "./pools";

export interface SavedPool {
  url: string;
  port: number;
  /** "address.worker" for preset pools, "account.worker" for others. */
  user: string;
  password: string;
}

export interface PoolDraft {
  /** A preset URL, OTHER_POOL, or "" for no pool picked yet. */
  option: string;
  host: string;
  port: string;
  /** Payout address (preset) or account name (other pool). */
  address: string;
  worker: string;
  password: string;
}

/** Edit draft for a saved pool. An empty pool starts on `fallbackOption`. */
export function draftFromSaved(saved: SavedPool, fallbackOption: string): PoolDraft {
  const { address, worker } = splitStratumUser(saved.user);
  if (!saved.url) {
    return { option: fallbackOption, host: "", port: "", address: "", worker: "", password: "" };
  }
  const preset = findPreset(saved.url);
  return {
    option: preset ? preset.url : OTHER_POOL,
    host: preset ? "" : saved.url,
    port: preset ? "" : String(saved.port || ""),
    address,
    worker,
    password: preset ? "" : saved.password,
  };
}

/** Error text for a draft, or null when it can be saved. */
export function validateDraft(draft: PoolDraft): string | null {
  if (!draft.option) return "Choose a pool.";
  const preset = findPreset(draft.option);
  if (preset) return addressError(preset, draft.address);
  const host = draft.host.trim();
  if (!host) return "Enter the pool host, such as btc.global.luxor.tech.";
  if (/^[a-z]+:\/\//i.test(host) || host.includes(":")) {
    return "Enter the host only, without stratum+tcp:// or a port.";
  }
  const port = Number(draft.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return "Enter a port from 1 to 65535.";
  if (!draft.address.trim()) return "Enter your account name for this pool.";
  if (draft.address.includes(".")) return "Enter the account name without a dot. Put the worker name in its own field.";
  if (!draft.worker.trim()) return "Enter a worker name. Most pools need one.";
  return null;
}

/** Display name for a stratum host: the preset name, or the host itself. */
export function poolLabel(url: string): string {
  return findPreset(url)?.label ?? url;
}

const POOL_WORDS = /\bpool\b|fallback|stratum/i;

/** Pool connections and moves between primary and fallback, newest first. */
export function poolEvents(entries: LogEntry[]): LogEntry[] {
  return entries.filter((e) => e.area === "mining" && POOL_WORDS.test(e.message));
}
