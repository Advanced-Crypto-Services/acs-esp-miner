/**
 * Pool presets for the Pool Settings page.
 *
 * The first entry is the default for a miner with no pool saved. The ACS solo
 * pool is first.
 *
 * ACS runs two pool environments (acs-solo-pool docs/ENVIRONMENTS.md):
 * - staging: stratum-testnet.advancedcryptoservices.com, always testnet4.
 * - production: stratum.advancedcryptoservices.com, mainnet after launch.
 *
 * The build picks one with VITE_ACS_ENV. Release workflows set "production";
 * every other build (dev, CI, beta) is staging. Production still runs on
 * testnet4 until mainnet is approved: at launch, change PRODUCTION_NETWORK and
 * the production label here, and the firmware defaults (main/Kconfig.projbuild,
 * config-*.cvs), in one release.
 */

import { addressMessage, checkAddress } from "../../utils/addressCheck";

export type BitcoinNetwork = "mainnet" | "testnet4";
export type AcsEnv = "staging" | "production";

export interface PoolPreset {
  /** Stratum hostname, saved as stratumURL. */
  url: string;
  port: number;
  /** Text in the drop-down. */
  label: string;
  network: BitcoinNetwork;
  /** Dashboard for one address; `{address}` is replaced. */
  dashboardUrl?: string;
  /** Name of the dashboard site in the link text. */
  dashboardName?: string;
  /** One line under the address field. */
  note?: string;
}

export const OTHER_POOL = "Other";

/** Network of the production pool. testnet4 until the owner approves mainnet. */
const PRODUCTION_NETWORK: BitcoinNetwork = "testnet4";

const TESTNET_NOTE =
  "Solo mining: if your miner finds a block, the Bitcoin network pays your address directly. " +
  "This test runs on testnet4, so use a testnet address (tb1...).";
const MAINNET_NOTE =
  "Solo mining: if your miner finds a block, the Bitcoin network pays your address directly.";

export function acsEnvFrom(value: string | undefined): AcsEnv {
  return value === "production" ? "production" : "staging";
}

export function acsPoolFor(env: AcsEnv): PoolPreset {
  if (env === "staging") {
    return {
      url: "stratum-testnet.advancedcryptoservices.com",
      port: 3333,
      label: "ACS Solo Pool (testnet4 staging)",
      network: "testnet4",
      dashboardUrl: "https://pool-testnet.advancedcryptoservices.com/{address}",
      dashboardName: "ACS Solo Pool (staging)",
      note: TESTNET_NOTE,
    };
  }
  const test = PRODUCTION_NETWORK === "testnet4";
  return {
    url: "stratum.advancedcryptoservices.com",
    port: 3333,
    label: test ? "ACS Solo Pool (testnet4 test)" : "ACS Solo Pool",
    network: PRODUCTION_NETWORK,
    dashboardUrl: "https://pool.advancedcryptoservices.com/{address}",
    dashboardName: "ACS Solo Pool",
    note: test ? TESTNET_NOTE : MAINNET_NOTE,
  };
}

/** Environment of this build. */
export const ACS_ENV: AcsEnv = acsEnvFrom(import.meta.env.VITE_ACS_ENV);

export const ACS_SOLO_POOL: PoolPreset = acsPoolFor(ACS_ENV);

export const POOL_PRESETS: PoolPreset[] = [
  ACS_SOLO_POOL,
  {
    url: "public-pool.io",
    port: 21496,
    label: "public-pool.io",
    network: "mainnet",
    dashboardUrl: "https://web.public-pool.io/#/app/{address}",
    dashboardName: "public-pool.io",
  },
  {
    url: "solo.ckpool.org",
    port: 3333,
    label: "solo.ckpool.org",
    network: "mainnet",
    dashboardUrl: "https://solo.ckpool.org/users/{address}",
    dashboardName: "solo.ckpool.org",
  },
];

/** The preset selected for a miner with no pool saved. */
export const DEFAULT_POOL = POOL_PRESETS[0];

export function findPreset(url: string | undefined | null): PoolPreset | undefined {
  if (!url) return undefined;
  const host = url.trim().toLowerCase();
  return POOL_PRESETS.find((p) => p.url === host);
}

/**
 * Drop-down value for a saved stratum URL: the preset URL, "Other" for an
 * unknown host, or the default preset when nothing is saved.
 */
export function optionForSavedUrl(url: string | undefined | null): string {
  if (!url || !url.trim()) return DEFAULT_POOL.url;
  return findPreset(url)?.url ?? OTHER_POOL;
}

/** Split "address.worker" into its parts. The address never contains a dot. */
export function splitStratumUser(user: string): { address: string; worker: string } {
  const i = user.indexOf(".");
  if (i < 0) return { address: user, worker: "" };
  return { address: user.slice(0, i), worker: user.slice(i + 1) };
}

/** Network an address belongs to, from its prefix only (no checksum check). */
export function addressNetwork(address: string): BitcoinNetwork | undefined {
  const a = address.trim();
  if (/^bc1[02-9ac-hj-np-z]{8,87}$/i.test(a)) return "mainnet";
  if (/^tb1[02-9ac-hj-np-z]{8,87}$/i.test(a)) return "testnet4";
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(a)) return "mainnet";
  if (/^[mn2][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(a)) return "testnet4";
  return undefined;
}

/**
 * Error text for a payout address on a preset pool, or null when it fits.
 * `user` may carry a ".worker" suffix. The text says what was entered and what to do
 * (same words as the Touch and the phone setup page, see utils/addressCheck.ts).
 */
export function addressError(preset: PoolPreset, user: string): string | null {
  if (!user.trim()) return "Enter your BTC payout address";
  const test = preset.network === "testnet4";
  const c = checkAddress(user, test, true);
  if (c.kind === "ok") return null;
  const m = addressMessage(c, test);
  return `${m.what} ${m.fix}`;
}

export function dashboardLink(preset: PoolPreset, user: string): string | null {
  const { address } = splitStratumUser(user.trim());
  if (!preset.dashboardUrl || !address || addressError(preset, user)) return null;
  return preset.dashboardUrl.replace("{address}", encodeURIComponent(checkAddress(user, preset.network === "testnet4", true).address));
}

/** Link to the saved pool's page for the saved address, for the "Mining on" card. */
export function savedPoolLink(stratumURL: string | undefined | null, user: string | undefined | null) {
  const preset = findPreset(stratumURL);
  if (!preset || !user) return null;
  const url = dashboardLink(preset, user);
  return url ? { url, name: preset.dashboardName ?? preset.label } : null;
}

/** Stratum protocol names as the firmware stores them. */
export type StratumProtocol = "SV1" | "SV2";

/** How the miner talks to a custom ("Other") pool. Presets always use plain V1. */
export interface PoolConnection {
  protocol: StratumProtocol;
  /** V1 only: encrypt with TLS, checked against the bundled CA certificates. */
  tls: boolean;
  /** V2 only: the pool's authority public key. Empty means not checked. */
  pubkey: string;
}

export const PLAIN_CONNECTION: PoolConnection = { protocol: "SV1", tls: false, pubkey: "" };

const PUBKEY_MAX = 128;

/** Reads the connection fields of /api/system/info (stratum... or fallbackStratum...). */
export function connectionFromInfo(
  protocol: unknown,
  tls: unknown,
  pubkey: unknown
): PoolConnection {
  return {
    protocol: protocol === "SV2" ? "SV2" : "SV1",
    // 1 = bundled CA certificates, 2 = custom certificate; both are encrypted.
    tls: typeof tls === "number" ? tls > 0 : tls === true,
    pubkey: typeof pubkey === "string" ? pubkey : "",
  };
}

/** One sentence on what is wrong, or null. */
export function connectionError(c: PoolConnection): string | null {
  if (c.protocol !== "SV2") return null;
  const key = c.pubkey.trim();
  if (key.length > PUBKEY_MAX) return `The pool key can have at most ${PUBKEY_MAX} characters.`;
  if (/\s/.test(key)) return "The pool key cannot contain spaces.";
  return null;
}

/** PATCH /api/system fields for one pool. prefix is "stratum" or "fallbackStratum". */
export function connectionPayload(
  prefix: "stratum" | "fallbackStratum",
  c: PoolConnection
): Record<string, string | number> {
  const v2 = c.protocol === "SV2";
  return {
    [`${prefix}Protocol`]: c.protocol,
    // Stratum V2 has its own encryption; TLS applies to V1 only.
    [`${prefix}TLS`]: !v2 && c.tls ? 1 : 0,
    [`${prefix}V2AuthorityPubkey`]: v2 ? c.pubkey.trim() : "",
  };
}
