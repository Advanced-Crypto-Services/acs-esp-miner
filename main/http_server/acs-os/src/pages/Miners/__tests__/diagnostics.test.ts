import { describe, expect, it } from "vitest";
import {
  asicErrorTotal,
  faultSummary,
  buildSupportFile,
  formatDuration,
  formatHours,
  reliabilityHealth,
  redact,
  supportFileName,
  supportSummary,
  type Diagnostics,
} from "../diagnostics";
import type { SystemInfo } from "../../../utils/types/systemInfo";

const ZERO = { lowDiff: 0, invalidJob: 0, rxInvalid: 0, uartError: 0 };

function diag(overrides: Partial<Diagnostics> = {}): Diagnostics {
  return {
    device: {
      serialNumber: "ACS-601-0042",
      buildDate: "06052025",
      boardVersion: "601",
      deviceModel: "gamma",
      asicModel: "BM1370",
      asicCount: 1,
      macAddr: "7C:DF:A1:00:00:01",
    },
    available: true,
    restarts24h: 1,
    lifetime: {
      boots: 12,
      runSeconds: 3600 * 200,
      resetReasons: {
        unknown: 0,
        powerOn: 10,
        software: 2,
        crash: 0,
        watchdog: 0,
        brownout: 0,
        other: 0,
      },
      fanStalls: 0,
      overheatEvents: 0,
      asicErrors: ZERO,
    },
    session: { asicErrors: ZERO, fanStalled: false },
    restarts: [{ reason: "powerOn", at: 1797460000, previousRunSeconds: 600, firmware: "v2.6.0" }],
    lastCrash: null,
    ...overrides,
  };
}

const info = {
  overheat_mode: 0,
  version: "v2.6.0",
  ASICModel: "BM1370",
  asicCount: 1,
  uptimeSeconds: 7260,
} as SystemInfo;

describe("formatDuration", () => {
  it("picks the two largest units", () => {
    expect(formatDuration(45 * 60)).toBe("45 m");
    expect(formatDuration(3 * 3600 + 12 * 60)).toBe("3 h 12 m");
    expect(formatDuration(2 * 86400 + 4 * 3600 + 59)).toBe("2 d 4 h");
    expect(formatDuration(-5)).toBe("0 m");
  });
  it("gives whole hours with separators", () => {
    expect(formatHours(1234 * 3600 + 3599)).toBe("1,234 h");
  });
});

describe("reliabilityHealth", () => {
  it("is good with no faults", () => {
    expect(reliabilityHealth(diag(), info)).toBe("good");
  });
  it("is a fault after a crash, a stalled fan or overheat", () => {
    expect(
      reliabilityHealth(
        diag({ restarts: [{ reason: "crash", at: null, previousRunSeconds: 0, firmware: "x" }] }),
        info
      )
    ).toBe("fault");
    expect(reliabilityHealth(diag({ session: { asicErrors: ZERO, fanStalled: true } }), info)).toBe(
      "fault"
    );
    expect(reliabilityHealth(diag(), { ...info, overheat_mode: 1 })).toBe("fault");
  });
  it("is watch with session ASIC errors or many restarts", () => {
    expect(
      reliabilityHealth(
        diag({ session: { asicErrors: { ...ZERO, lowDiff: 2 }, fanStalled: false } }),
        info
      )
    ).toBe("watch");
    expect(reliabilityHealth(diag({ restarts24h: 3 }), info)).toBe("watch");
  });
  it("falls back to overheat alone on older firmware", () => {
    expect(reliabilityHealth(null, info)).toBe("good");
    expect(reliabilityHealth(null, { ...info, overheat_mode: 1 })).toBe("fault");
  });
});

describe("support file", () => {
  it("removes passwords and the Wi-Fi name at any depth", () => {
    const out = redact({
      stratumUser: "bc1qabc.worker",
      stratumPassword: "x",
      ssid: "Home",
      nested: [{ wifiPass: "y", keep: 1 }],
    });
    expect(out).toEqual({ stratumUser: "bc1qabc.worker", nested: [{ keep: 1 }] });
  });

  it("wraps every source with a kind, version and time", () => {
    const file = buildSupportFile(
      {
        info: { hostname: "touch", fallbackStratumPassword: "z" },
        diagnostics: diag(),
        statistics: null,
        previousHour: null,
        logsRecent: { events: [] },
        logsErrors: null,
        logsCritical: null,
      },
      new Date("2026-12-16T23:40:00Z"),
      "test"
    );
    expect(file.kind).toBe("acs-miner-support");
    expect(file.createdAt).toBe("2026-12-16T23:40:00.000Z");
    expect(file.info).toEqual({ hostname: "touch" });
    expect(JSON.stringify(file)).not.toMatch(/Password/);
  });

  it("names the file by serial and local time", () => {
    const at = new Date(2026, 11, 16, 17, 5);
    expect(supportFileName("ACS-601/0042", at)).toBe("acs-support-ACS6010042-20261216-1705.json");
    expect(supportFileName("", at)).toBe("acs-support-miner-20261216-1705.json");
  });

  it("summarises what support asks for first", () => {
    const text = supportSummary(info, diag());
    expect(text).toContain("Serial number: ACS-601-0042");
    expect(text).toContain("Run time: 200 h");
    expect(text).toContain("Restarts in 24 h: 1");
    expect(asicErrorTotal({ lowDiff: 1, invalidJob: 2, rxInvalid: 3, uartError: 4 })).toBe(10);
  });
});

describe("faultSummary", () => {
  it("lists only the kinds that happened", () => {
    const zero = {
      unknown: 0,
      powerOn: 3,
      software: 1,
      crash: 0,
      watchdog: 0,
      brownout: 0,
      other: 0,
    };
    expect(faultSummary(zero)).toBe("None");
    expect(faultSummary({ ...zero, crash: 1, brownout: 2 })).toBe("1 crash · 2 power dips");
  });
});
