import { describe, expect, it } from "vitest";
import { hostnameError, isConnected, nearbyNetworks } from "../network";

describe("isConnected", () => {
  it("reads the firmware status text", () => {
    expect(isConnected({ wifiStatus: "Connected!" })).toBe(true);
    expect(isConnected({ wifiStatus: "Retrying: 2" })).toBe(false);
  });
});

describe("nearbyNetworks", () => {
  it("drops hidden names, keeps the strongest per name, puts the current network first", () => {
    const out = nearbyNetworks(
      [
        { ssid: "", rssi: -30, authmode: 3 },
        { ssid: "Shop", rssi: -70, authmode: 3 },
        { ssid: "Shop", rssi: -50, authmode: 3 },
        { ssid: "Home", rssi: -80, authmode: 3 },
        { ssid: "Cafe", rssi: -60, authmode: 0 },
      ],
      "Home"
    );
    expect(out.map((n) => `${n.ssid}${n.rssi}`)).toEqual(["Home-80", "Shop-50", "Cafe-60"]);
  });
});

describe("hostnameError", () => {
  it("accepts letters, numbers and dashes", () => {
    expect(hostnameError("acstouch-4f2a")).toBeNull();
  });
  it("refuses empty, long, spaced or dash-edged names", () => {
    expect(hostnameError(" ")).toMatch(/Enter/);
    expect(hostnameError("a".repeat(33))).toMatch(/32/);
    expect(hostnameError("my miner")).toMatch(/letters/);
    expect(hostnameError("-x")).toMatch(/Start and end/);
  });
});
