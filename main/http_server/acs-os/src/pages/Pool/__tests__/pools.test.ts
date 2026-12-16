import { describe, expect, it } from "vitest";
import {
  ACS_ENV,
  ACS_SOLO_POOL,
  DEFAULT_POOL,
  acsEnvFrom,
  acsPoolFor,
  OTHER_POOL,
  POOL_PRESETS,
  addressError,
  addressNetwork,
  dashboardLink,
  findPreset,
  optionForSavedUrl,
} from "../pools";

const TB1 = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const BC1 = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const publicPool = POOL_PRESETS.find((p) => p.url === "public-pool.io")!;

describe("pool presets", () => {
  it("makes the ACS solo pool the default", () => {
    expect(DEFAULT_POOL).toBe(ACS_SOLO_POOL);
    expect(ACS_SOLO_POOL.port).toBe(3333);
  });

  it("builds for staging unless the release sets production", () => {
    expect(ACS_ENV).toBe("staging");
    expect(acsEnvFrom(undefined)).toBe("staging");
    expect(acsEnvFrom("")).toBe("staging");
    expect(acsEnvFrom("prod")).toBe("staging");
    expect(acsEnvFrom("production")).toBe("production");
  });

  it("points staging at the testnet4 pool only", () => {
    const p = acsPoolFor("staging");
    expect(p.url).toBe("stratum-testnet.advancedcryptoservices.com");
    expect(p.network).toBe("testnet4");
    expect(p.dashboardUrl).toBe("https://pool-testnet.advancedcryptoservices.com/{address}");
  });

  it("points production at the production pool names", () => {
    const p = acsPoolFor("production");
    expect(p.url).toBe("stratum.advancedcryptoservices.com");
    expect(p.dashboardUrl).toBe("https://pool.advancedcryptoservices.com/{address}");
  });

  it("selects the default when nothing is saved", () => {
    expect(optionForSavedUrl("")).toBe(ACS_SOLO_POOL.url);
    expect(optionForSavedUrl(undefined)).toBe(ACS_SOLO_POOL.url);
  });

  it("keeps a saved preset or custom pool", () => {
    expect(optionForSavedUrl("public-pool.io")).toBe("public-pool.io");
    expect(optionForSavedUrl(" " + ACS_SOLO_POOL.url.toUpperCase() + " ")).toBe(ACS_SOLO_POOL.url);
    expect(optionForSavedUrl("btc.global.luxor.tech")).toBe(OTHER_POOL);
  });

  it("carries each preset's port", () => {
    expect(findPreset("public-pool.io")?.port).toBe(21496);
    expect(findPreset("solo.ckpool.org")?.port).toBe(3333);
    expect(findPreset("example.com")).toBeUndefined();
  });
});

describe("address checks", () => {
  it("tells mainnet from testnet by prefix", () => {
    expect(addressNetwork(BC1)).toBe("mainnet");
    expect(addressNetwork(TB1)).toBe("testnet4");
    expect(addressNetwork("1BoatSLRHtKNngkdXEeobR76b53LETtpyT")).toBe("mainnet");
    expect(addressNetwork("mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn")).toBe("testnet4");
    expect(addressNetwork("hello")).toBeUndefined();
  });

  it("asks for a testnet address on the testnet4 pool", () => {
    expect(addressError(ACS_SOLO_POOL, TB1)).toBeNull();
    expect(addressError(ACS_SOLO_POOL, `${TB1}.desk`)).toBeNull();
    expect(addressError(ACS_SOLO_POOL, BC1)).toMatch(/testnet address/);
    expect(addressError(ACS_SOLO_POOL, "")).toMatch(/Enter/);
  });

  it("asks for a mainnet address on mainnet pools", () => {
    expect(addressError(publicPool, `${BC1}.bitaxe`)).toBeNull();
    expect(addressError(publicPool, TB1)).toMatch(/mainnet/);
  });

  it("links the dashboard only for a valid address", () => {
    expect(dashboardLink(ACS_SOLO_POOL, `${TB1}.desk`)).toBe(
      `https://pool-testnet.advancedcryptoservices.com/${TB1}`
    );
    expect(dashboardLink(ACS_SOLO_POOL, BC1)).toBeNull();
    expect(dashboardLink(publicPool, BC1)).toBeNull();
  });
});
