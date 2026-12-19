import { describe, expect, it } from "vitest";
import { fileError, releaseBullets, stepsFor } from "../update";

describe("stepsFor", () => {
  it("marks steps before, at and after the phase", () => {
    expect(stepsFor("firmware", "restart").map((s) => s.state)).toEqual(["done", "done", "active", "waiting"]);
  });
  it("has no restart step for the web app", () => {
    expect(stepsFor("webapp", "upload").map((s) => s.label)).toEqual(["Send the file", "Install web app", "Reload this page"]);
  });
  it("shows where a failed install stopped", () => {
    expect(stepsFor("firmware", "failed", "install").map((s) => s.state)).toEqual(["done", "failed", "waiting", "waiting"]);
  });
  it("marks every step done at the end", () => {
    expect(stepsFor("firmware", "done").every((s) => s.state === "done")).toBe(true);
  });
});

describe("releaseBullets", () => {
  it("takes bullet lines and strips markdown", () => {
    const body = "## What's new\n- **Event log** keeps state\n* Fix [pool](https://x) reconnect\nplain text\n";
    expect(releaseBullets(body)).toEqual(["Event log keeps state", "Fix pool reconnect"]);
  });
  it("is empty without a body", () => {
    expect(releaseBullets(null)).toEqual([]);
  });
});

describe("fileError", () => {
  it("accepts the right files", () => {
    expect(fileError("firmware", { name: "esp-miner.bin", size: 10 })).toBeNull();
    expect(fileError("webapp", { name: "www.bin", size: 10 })).toBeNull();
  });
  it("catches swapped and wrong files", () => {
    expect(fileError("firmware", { name: "www.bin", size: 10 })).toMatch(/web app/);
    expect(fileError("webapp", { name: "esp-miner.bin", size: 10 })).toMatch(/firmware/);
    expect(fileError("firmware", { name: "notes.txt", size: 10 })).toMatch(/esp-miner.bin/);
    expect(fileError("firmware", { name: "esp-miner.bin", size: 0 })).toMatch(/empty/);
  });
});
