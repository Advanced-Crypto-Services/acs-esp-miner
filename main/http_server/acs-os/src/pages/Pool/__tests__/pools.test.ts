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
  savedPoolLink,
  PLAIN_CONNECTION,
  connectionError,
  connectionFromInfo,
  connectionPayload,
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
    expect(addressError(ACS_SOLO_POOL, BC1)).toMatch(/main-network Bitcoin address/);
    expect(addressError(ACS_SOLO_POOL, BC1)).toMatch(/starts with tb1/);
    expect(addressError(ACS_SOLO_POOL, "")).toMatch(/Enter/);
  });

  it("asks for a mainnet address on mainnet pools", () => {
    expect(addressError(publicPool, `${BC1}.bitaxe`)).toBeNull();
    expect(addressError(publicPool, TB1)).toMatch(/test-network address/);
    expect(addressError(publicPool, "satoshi@strike.me")).toMatch(/Strike Lightning address/);
  });

  it("links the dashboard only for a valid address", () => {
    expect(dashboardLink(ACS_SOLO_POOL, `${TB1}.desk`)).toBe(
      `https://pool-testnet.advancedcryptoservices.com/${TB1}`
    );
    expect(dashboardLink(ACS_SOLO_POOL, BC1)).toBeNull();
    expect(dashboardLink(publicPool, BC1)).toBe(`https://web.public-pool.io/#/app/${BC1}`);
    expect(dashboardLink(publicPool, TB1)).toBeNull();
  });

  it("links the saved pool for the saved address", () => {
    expect(savedPoolLink(ACS_SOLO_POOL.url, `${TB1}.desk`)).toEqual({
      url: ACS_SOLO_POOL.dashboardUrl!.replace("{address}", TB1),
      name: ACS_SOLO_POOL.dashboardName,
    });
    expect(savedPoolLink("solo.ckpool.org", BC1)?.url).toBe(`https://solo.ckpool.org/users/${BC1}`);
    expect(savedPoolLink("btc.global.luxor.tech", BC1)).toBeNull();
    expect(savedPoolLink("public-pool.io", "")).toBeNull();
  });
});

describe("pool connection", () => {
  it("reads the firmware fields", () => {
    expect(connectionFromInfo("SV2", 0, "9bXy")).toEqual({ protocol: "SV2", tls: false, pubkey: "9bXy" });
    expect(connectionFromInfo("SV1", 1, undefined)).toEqual({ protocol: "SV1", tls: true, pubkey: "" });
    expect(connectionFromInfo(undefined, 2, null)).toEqual({ protocol: "SV1", tls: true, pubkey: "" });
    expect(connectionFromInfo("junk", undefined, 5)).toEqual(PLAIN_CONNECTION);
  });

  it("checks the Sv2 pool key", () => {
    expect(connectionError({ protocol: "SV2", tls: false, pubkey: "" })).toBeNull();
    expect(connectionError({ protocol: "SV2", tls: false, pubkey: "ab cd" })).toMatch(/spaces/);
    expect(connectionError({ protocol: "SV2", tls: false, pubkey: "a".repeat(129) })).toMatch(/128/);
    expect(connectionError({ protocol: "SV1", tls: true, pubkey: "ab cd" })).toBeNull();
  });

  it("sends TLS for V1 only and the key for V2 only", () => {
    expect(connectionPayload("stratum", { protocol: "SV1", tls: true, pubkey: "k" })).toEqual({
      stratumProtocol: "SV1",
      stratumTLS: 1,
      stratumV2AuthorityPubkey: "",
    });
    expect(connectionPayload("fallbackStratum", { protocol: "SV2", tls: true, pubkey: " k " })).toEqual({
      fallbackStratumProtocol: "SV2",
      fallbackStratumTLS: 0,
      fallbackStratumV2AuthorityPubkey: "k",
    });
  });
});
