import type { SystemInfo } from "../utils/types/systemInfo";

export interface NavLink {
  label: string;
  href: string;
}

export interface NavGroup {
  label: string;
  links: NavLink[];
}

// Route paths stay as they were so bookmarks keep working; only the labels changed
// (Dashboard → Overview, Wifi → Network, Updates → Firmware).
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Operate",
    links: [
      { label: "Overview", href: "/" },
      { label: "Miners", href: "/miners" },
      { label: "Logs", href: "/logs" },
    ],
  },
  {
    label: "Manage",
    links: [
      { label: "Pool", href: "/pools" },
      { label: "Network", href: "/wifi" },
      { label: "Settings", href: "/settings" },
      { label: "Firmware", href: "/updates" },
    ],
  },
];

/** Links the top bar's menu button to the drawer it controls. */
export const MAIN_MENU_ID = "main-menu";

/**
 * Bitaxe Touch help on ACS Marketplace. The old help.advancedcryptoservices.com
 * (Intercom) site no longer exists. Point every help link here until the
 * Marketplace has an article for the topic.
 */
export const SUPPORT_URL = "https://marketplace.advancedcryptoservices.com/support/bitaxe-touch";

/** "/" matches only itself; every other link also matches its sub-paths. */
export function isActivePath(currentPath: string, href: string): boolean {
  if (href === "/") return currentPath === "/";
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

export type MiningState = "loading" | "mining" | "idle" | "offline";

export interface MinerStatus {
  state: MiningState;
  hostname: string | null;
  ssid: string | null;
  wifiConnected: boolean;
  version: string | null;
}

export const INITIAL_MINER_STATUS: MinerStatus = {
  state: "loading",
  hostname: null,
  ssid: null,
  wifiConnected: false,
  version: null,
};

/** Firmware reports this exact string when the station link is up. */
const WIFI_CONNECTED = "Connected!";

export type StatusFields = Pick<
  SystemInfo,
  "hashRate" | "hostname" | "ssid" | "wifiStatus" | "version"
>;

export function toMinerStatus(info: StatusFields | null): MinerStatus {
  if (!info) return { ...INITIAL_MINER_STATUS, state: "offline" };
  return {
    state: info.hashRate > 0 ? "mining" : "idle",
    hostname: info.hostname || null,
    ssid: info.ssid || null,
    wifiConnected: info.wifiStatus === WIFI_CONNECTED,
    version: info.version || null,
  };
}

export const MINING_STATE_LABEL: Record<MiningState, string> = {
  loading: "Connecting",
  mining: "Mining",
  idle: "Not mining",
  offline: "Offline",
};

export function wifiLabel(status: MinerStatus): string {
  if (status.state === "loading") return "Wi-Fi —";
  if (status.state === "offline") return "Miner not responding";
  if (!status.wifiConnected) return "Wi-Fi not connected";
  return status.ssid ? `Wi-Fi connected · ${status.ssid}` : "Wi-Fi connected";
}
