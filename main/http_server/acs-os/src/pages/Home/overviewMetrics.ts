import type { SystemInfo } from "../../utils/types/systemInfo";

/** What the miner reaches as a whole percent of the hashrate its chip should give. */
export function percentOfExpected(hashRate: number, expectedHashrate: number): number | null {
  if (!(expectedHashrate > 0) || !(hashRate >= 0)) return null;
  return Math.round((hashRate / expectedHashrate) * 100);
}

/** Joules per terahash. The firmware reports power in watts and hashrate in GH/s. */
export function efficiencyJPerTH(power: number, hashRate: number): number | null {
  if (!(power > 0) || !(hashRate > 0)) return null;
  return power / (hashRate / 1000);
}

export type PoolFields = Pick<
  SystemInfo,
  | "stratumURL"
  | "stratumPort"
  | "fallbackStratumURL"
  | "fallbackStratumPort"
  | "isUsingFallbackStratum"
>;

export function poolAddress(url: string, port: number): string | null {
  if (!url) return null;
  return port ? `${url}:${port}` : url;
}

export interface ActivePool {
  address: string | null;
  usingFallback: boolean;
}

export function activePool(info: PoolFields): ActivePool {
  const usingFallback = Boolean(info.isUsingFallbackStratum);
  return usingFallback
    ? { address: poolAddress(info.fallbackStratumURL, info.fallbackStratumPort), usingFallback }
    : { address: poolAddress(info.stratumURL, info.stratumPort), usingFallback };
}

/**
 * Keeps both ends of a long value, such as a worker name, which is a payout address plus a
 * suffix. The owner checks the start of the address and the worker name after the dot.
 */
export function truncateMiddle(text: string, head: number, tail: number): string {
  if (text.length <= head + tail + 1) return text;
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

export function formatFixed(value: number, digits: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}
