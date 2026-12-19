import { describe, expect, it } from "vitest";
import { changedFields, describeChanges, type SettingsDraft } from "../settings";

const base: SettingsDraft = { preset: "balanced", frequency: 490, coreVoltage: 1190, autotune: true, autoFan: true, fanSpeed: 35 };

describe("changedFields", () => {
  it("is empty with no change", () => {
    expect(changedFields(base, { ...base })).toEqual({});
  });
  it("sends only presetName for a new mode", () => {
    expect(changedFields(base, { ...base, preset: "turbo", frequency: 600 })).toEqual({ presetName: "turbo" });
  });
  it("sends the mode again when tuning moved and the same mode is picked back", () => {
    expect(changedFields(base, { ...base, frequency: 525 })).toEqual({ presetName: "balanced" });
  });
  it("sends manual tuning when no mode is picked", () => {
    expect(changedFields(base, { ...base, preset: null, frequency: 525, coreVoltage: 1200 })).toEqual({ frequency: 525, coreVoltage: 1200 });
  });
  it("sends a fixed fan speed only with automatic fan off", () => {
    expect(changedFields(base, { ...base, fanSpeed: 80 })).toEqual({});
    expect(changedFields(base, { ...base, autoFan: false, fanSpeed: 80 })).toEqual({ autofanspeed: 0, fanspeed: 80 });
  });
  it("sends autotune with a mode", () => {
    expect(changedFields(base, { ...base, preset: "quiet", autotune: false })).toEqual({ autotune: 0, presetName: "quiet" });
  });
});

describe("describeChanges", () => {
  it("lists the changes in words", () => {
    expect(describeChanges(base, { ...base, preset: null, frequency: 525 })).toBe("frequency 490 → 525 MHz");
    expect(describeChanges(base, { ...base, preset: "turbo" })).toBe("mode Turbo");
  });
});
