import { describe, expect, it } from "vitest";
import { checkImage, fileError, HEADER_BYTES, releaseBullets, stepsFor, WWW_SIZE } from "../update";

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

describe("checkImage", () => {
  // Builds the first bytes of an ESP-IDF app image: header, segment header, app description.
  function appHeader({ chip = 9, project = "esp-miner", version = "v2.9.0", descMagic = 0xabcd5432 } = {}) {
    const bytes = new Uint8Array(HEADER_BYTES);
    const view = new DataView(bytes.buffer);
    bytes[0] = 0xe9;
    view.setUint16(12, chip, true);
    view.setUint32(32, descMagic, true);
    bytes.set(new TextEncoder().encode(version), 48);
    bytes.set(new TextEncoder().encode(project), 80);
    return bytes;
  }

  it("accepts miner firmware and reads its version", () => {
    expect(checkImage("firmware", appHeader(), 1_200_000)).toEqual({ error: null, version: "v2.9.0" });
  });

  it("refuses display firmware with a pointer to the display", () => {
    const result = checkImage("firmware", appHeader({ project: "ESP32_Bitaxe_Display" }), 2_000_000);
    expect(result.error).toMatch(/display/);
  });

  it("refuses another chip, another project, a merged image and a non-image", () => {
    expect(checkImage("firmware", appHeader({ chip: 0 }), 1).error).toMatch(/different chip/);
    expect(checkImage("firmware", appHeader({ project: "esp-miner-old" }), 1).error).toMatch(/not miner firmware/);
    expect(checkImage("firmware", appHeader({ descMagic: 0 }), 1).error).toMatch(/factory image/);
    expect(checkImage("firmware", new Uint8Array(HEADER_BYTES), WWW_SIZE).error).toMatch(/not a firmware file/);
  });

  it("accepts a web app image only at the partition size and never an app image", () => {
    const spiffs = new Uint8Array(HEADER_BYTES).fill(0xff);
    expect(checkImage("webapp", spiffs, WWW_SIZE).error).toBeNull();
    expect(checkImage("webapp", spiffs, 1_000_000).error).toMatch(/not the web app/);
    expect(checkImage("webapp", appHeader(), WWW_SIZE).error).toMatch(/not the web app/);
  });
});
