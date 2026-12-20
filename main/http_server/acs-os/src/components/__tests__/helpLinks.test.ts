import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SUPPORT_URL } from "../navigation";

// Help hosts that no longer exist. help.advancedcryptoservices.com was the
// Intercom help center (it has no DNS record now); /bitaxe-support on the
// main site answers 404.
const DEAD = [
  /https?:\/\/help\.advancedcryptoservices\.com/,
  /https?:\/\/[^"'\s]*intercom/i,
  /https?:\/\/www\.advancedcryptoservices\.com\/bitaxe-support/,
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("help links", () => {
  it("point at the Marketplace help page", () => {
    expect(SUPPORT_URL).toBe("https://marketplace.advancedcryptoservices.com/support/bitaxe-touch");
  });

  it("never use a dead help host", () => {
    const src = join(__dirname, "..", "..");
    const hits = sources(src).filter((file) => DEAD.some((re) => re.test(readFileSync(file, "utf8"))));
    expect(hits).toEqual([]);
  });
});
