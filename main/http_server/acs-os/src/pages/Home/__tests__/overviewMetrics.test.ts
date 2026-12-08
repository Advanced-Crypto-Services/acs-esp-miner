import { describe, expect, it } from "vitest";
import {
  activePool,
  efficiencyJPerTH,
  formatFixed,
  percentOfExpected,
  poolAddress,
  truncateMiddle,
  type PoolFields,
} from "../overviewMetrics";

// Values from data/info.json, the sample /api/system/info response.
const POOLS: PoolFields = {
  stratumURL: "public-pool.io",
  stratumPort: 21496,
  fallbackStratumURL: "solo.ckpool.org",
  fallbackStratumPort: 3333,
  isUsingFallbackStratum: 0,
};

describe("percentOfExpected", () => {
  it("rounds to a whole percent", () => {
    expect(percentOfExpected(956.66, 1071)).toBe(89);
  });

  it("returns null when the firmware sends no expected hashrate", () => {
    expect(percentOfExpected(956.66, 0)).toBeNull();
  });

  it("returns 0 when the miner hashes nothing", () => {
    expect(percentOfExpected(0, 1071)).toBe(0);
  });
});

describe("efficiencyJPerTH", () => {
  it("converts GH/s to TH/s before it divides", () => {
    expect(efficiencyJPerTH(20.13, 956.66)).toBeCloseTo(21.04, 2);
  });

  it("returns null when there is no hashrate or no power", () => {
    expect(efficiencyJPerTH(20.13, 0)).toBeNull();
    expect(efficiencyJPerTH(0, 956.66)).toBeNull();
  });
});

describe("activePool", () => {
  it("names the primary pool when the fallback is not in use", () => {
    expect(activePool(POOLS)).toEqual({ address: "public-pool.io:21496", usingFallback: false });
  });

  it("names the fallback pool when the firmware switched to it", () => {
    expect(activePool({ ...POOLS, isUsingFallbackStratum: 1 })).toEqual({
      address: "solo.ckpool.org:3333",
      usingFallback: true,
    });
  });
});

describe("poolAddress", () => {
  it("returns null when no pool is set", () => {
    expect(poolAddress("", 3333)).toBeNull();
  });

  it("leaves out a missing port", () => {
    expect(poolAddress("solo.ckpool.org", 0)).toBe("solo.ckpool.org");
  });
});

describe("truncateMiddle", () => {
  it("keeps the start of the address and the worker suffix", () => {
    expect(truncateMiddle("bc1qa2500jc3cwjnklv4tdme4e6ascvvl5w8jezxlh.bitaxe", 8, 12)).toBe(
      "bc1qa250…ezxlh.bitaxe"
    );
  });

  it("leaves a short value whole", () => {
    expect(truncateMiddle("worker.bitaxe", 8, 12)).toBe("worker.bitaxe");
  });
});

describe("formatFixed", () => {
  it("groups thousands and fixes the decimals", () => {
    expect(formatFixed(1071, 0)).toBe("1,071");
    expect(formatFixed(61.375, 1)).toBe("61.4");
    expect(formatFixed(21, 1)).toBe("21.0");
  });
});
