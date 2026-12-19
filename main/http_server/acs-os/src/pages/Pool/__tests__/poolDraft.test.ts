import { describe, expect, it } from "vitest";
import { draftFromSaved, poolEvents, validateDraft, type PoolDraft } from "../poolDraft";
import { OTHER_POOL, POOL_PRESETS } from "../pools";
import type { LogEntry } from "../../Logs/events";

const base: PoolDraft = { option: OTHER_POOL, host: "btc.global.luxor.tech", port: "700", address: "acct", worker: "w1", password: "" };

describe("draftFromSaved", () => {
  it("splits a preset user into address and worker", () => {
    const d = draftFromSaved({ url: "public-pool.io", port: 21496, user: "bc1qxyz.office", password: "x" }, "");
    expect(d).toMatchObject({ option: "public-pool.io", address: "bc1qxyz", worker: "office", host: "", password: "" });
  });
  it("keeps host, port and password for another pool", () => {
    const d = draftFromSaved({ url: "btc.global.luxor.tech", port: 700, user: "acct.w1", password: "p" }, "");
    expect(d).toMatchObject({ option: OTHER_POOL, host: "btc.global.luxor.tech", port: "700", address: "acct", worker: "w1", password: "p" });
  });
  it("starts an empty pool on the given option", () => {
    expect(draftFromSaved({ url: "", port: 0, user: "", password: "" }, POOL_PRESETS[0].url).option).toBe(POOL_PRESETS[0].url);
  });
});

describe("validateDraft", () => {
  it("accepts a complete other pool", () => {
    expect(validateDraft(base)).toBeNull();
  });
  it("asks for a pool when none is picked", () => {
    expect(validateDraft({ ...base, option: "" })).toMatch(/Choose a pool/);
  });
  it("refuses a scheme or port in the host", () => {
    expect(validateDraft({ ...base, host: "stratum+tcp://x.io" })).toMatch(/host only/);
    expect(validateDraft({ ...base, host: "x.io:3333" })).toMatch(/host only/);
  });
  it("refuses a bad port, a dotted account and a missing worker", () => {
    expect(validateDraft({ ...base, port: "70000" })).toMatch(/port/);
    expect(validateDraft({ ...base, address: "a.b" })).toMatch(/without a dot/);
    expect(validateDraft({ ...base, worker: " " })).toMatch(/worker/);
  });
  it("checks the address for a preset pool", () => {
    expect(validateDraft({ ...base, option: "public-pool.io", address: "" })).toMatch(/address/i);
  });
});

describe("poolEvents", () => {
  const e = (area: string, message: string) => ({ id: message, area, message }) as LogEntry;
  it("keeps mining events about the pool only", () => {
    const out = poolEvents([e("mining", "Connected to primary pool"), e("mining", "ASIC errors"), e("network", "Pool x"), e("mining", "Primary pool did not answer. Moving to fallback")]);
    expect(out.map((x) => x.message)).toEqual(["Connected to primary pool", "Primary pool did not answer. Moving to fallback"]);
  });
});
