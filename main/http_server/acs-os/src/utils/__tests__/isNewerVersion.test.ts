import { describe, expect, it } from "vitest";
import { isNewerVersion } from "../api";

describe("isNewerVersion", () => {
  it("returns false when either version is missing", () => {
    expect(isNewerVersion("", "v1.0.0")).toBe(false);
    expect(isNewerVersion("v1.0.0", "")).toBe(false);
  });

  it("returns false for the same version, ignoring the v prefix and case", () => {
    expect(isNewerVersion("v1.0.7", "1.0.7")).toBe(false);
    expect(isNewerVersion("ACSOSv0.1-U2", "ACSOSv0.1-u2")).toBe(false);
  });

  it("compares semver parts as numbers, not strings", () => {
    expect(isNewerVersion("v1.0.9", "v1.0.10")).toBe(true);
    expect(isNewerVersion("v1.0.10", "v1.0.9")).toBe(false);
    expect(isNewerVersion("v1.9.0", "v2.0.0")).toBe(true);
  });

  it("compares ACSOS update numbers as numbers", () => {
    expect(isNewerVersion("ACSOSv0.1-U2", "ACSOSv0.1-U3")).toBe(true);
    expect(isNewerVersion("ACSOSv0.1-U9", "ACSOSv0.1-U10")).toBe(true);
    expect(isNewerVersion("ACSOSv0.1-U3", "ACSOSv0.1-U2")).toBe(false);
  });

  it("ranks a newer ACSOS minor above any update of an older minor", () => {
    expect(isNewerVersion("ACSOSv0.1-U9", "ACSOSv0.2-U1")).toBe(true);
  });
});
