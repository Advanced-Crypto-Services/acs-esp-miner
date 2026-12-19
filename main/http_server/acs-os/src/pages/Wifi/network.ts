/** Network page helpers with no UI. */
import type { SystemInfo, WifiNetwork } from "../../utils/api";

/** The firmware reports "Connected!" once the station has an IP address. */
export function isConnected(info: Pick<SystemInfo, "wifiStatus">): boolean {
  return /^connected/i.test(info.wifiStatus ?? "");
}

/**
 * Scan results for the list: hidden names dropped, one row per name (the strongest),
 * the joined network first, then by signal.
 */
export function nearbyNetworks(networks: WifiNetwork[], current: string): WifiNetwork[] {
  const best = new Map<string, WifiNetwork>();
  for (const n of networks) {
    if (!n.ssid) continue;
    const seen = best.get(n.ssid);
    if (!seen || n.rssi > seen.rssi) best.set(n.ssid, n);
  }
  return [...best.values()].sort((a, b) => {
    if (a.ssid === current) return -1;
    if (b.ssid === current) return 1;
    return b.rssi - a.rssi;
  });
}

/** Error text for a device name, or null when it is a valid hostname (RFC 1123 label). */
export function hostnameError(name: string): string | null {
  const n = name.trim();
  if (!n) return "Enter a name.";
  if (n.length > 32) return "Use 32 characters or fewer.";
  if (!/^[A-Za-z0-9-]+$/.test(n)) return "Use only letters, numbers and dashes.";
  if (n.startsWith("-") || n.endsWith("-")) return "Start and end with a letter or number.";
  return null;
}
