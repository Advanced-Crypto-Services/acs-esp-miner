import { describe, expect, it } from "vitest";
import {
  isActivePath,
  toMinerStatus,
  wifiLabel,
  INITIAL_MINER_STATUS,
  type StatusFields,
} from "../navigation";

// Values from data/info.json, the sample /api/system/info response.
function info(overrides: Partial<StatusFields>): StatusFields {
  return {
    hashRate: 956.66,
    hostname: "acsbitaxe",
    ssid: "nakamoto",
    wifiStatus: "Connected!",
    version: "v2.6.0b7-4-g60fba27",
    ...overrides,
  };
}

describe("isActivePath", () => {
  it("matches Overview only on the root path", () => {
    expect(isActivePath("/", "/")).toBe(true);
    expect(isActivePath("/pools", "/")).toBe(false);
  });

  it("matches a link and its sub-paths, not a shared prefix", () => {
    expect(isActivePath("/pools", "/pools")).toBe(true);
    expect(isActivePath("/pools/edit", "/pools")).toBe(true);
    expect(isActivePath("/poolsx", "/pools")).toBe(false);
  });
});

describe("toMinerStatus", () => {
  it("reports offline when the miner does not answer", () => {
    expect(toMinerStatus(null).state).toBe("offline");
  });

  it("reports mining only when hashrate is above zero", () => {
    expect(toMinerStatus(info({})).state).toBe("mining");
    expect(toMinerStatus(info({ hashRate: 0 })).state).toBe("idle");
  });

  it("treats any Wi-Fi status other than the firmware's connected string as not connected", () => {
    expect(toMinerStatus(info({})).wifiConnected).toBe(true);
    expect(toMinerStatus(info({ wifiStatus: "Connecting..." })).wifiConnected).toBe(false);
  });
});

describe("wifiLabel", () => {
  it("names the network in words, never color alone", () => {
    expect(wifiLabel(toMinerStatus(info({})))).toBe("Wi-Fi connected · nakamoto");
    expect(wifiLabel(toMinerStatus(info({ wifiStatus: "Disconnected" })))).toBe(
      "Wi-Fi not connected"
    );
    expect(wifiLabel(toMinerStatus(null))).toBe("Miner not responding");
  });

  it("shows an em dash before the first answer, never a false state", () => {
    expect(wifiLabel(INITIAL_MINER_STATUS)).toBe("Wi-Fi —");
  });
});
