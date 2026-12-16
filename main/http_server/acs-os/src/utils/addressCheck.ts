/**
 * Payout address check with specific error messages.
 *
 * The same rules and words run on the Bitaxe Touch (acs-bitaxe-touch-2.0, main/touch2Address.cpp) and on the
 * phone setup page in Marketplace. Change all three together.
 *
 * Bech32/bech32m: BIP173 and BIP350. Base58Check: version byte, 20-byte hash, 4-byte double SHA-256.
 */

export type AddressKind =
  | "ok"
  | "empty"
  | "lightning_address" // name@domain
  | "cashtag" // $name
  | "lightning_invoice" // lnbc..., lntb...
  | "lnurl" // lnurl..., lno1..., lni1...
  | "recovery_words" // 11 or more words
  | "typo" // Bitcoin format, bad check digits
  | "test_network" // tb1/m/n/2 on a mainnet pool
  | "main_network" // bc1/1/3 on a testnet4 pool
  | "other_coin" // 0x... and others
  | "too_long" // longer than the miner stores with .worker
  | "not_bitcoin";

export interface AddressCheck {
  kind: AddressKind;
  /** The address alone: lower case for bech32, without "bitcoin:" or ".worker". */
  address: string;
  worker: string;
  /** Lightning address and cashtag: the app. Other coin: the coin. */
  app: string;
  /** What the message points at: "@strike.me", "lnbc", "0x", "tb1". */
  prefix: string;
}

export interface AddressMessage {
  /** What the text is. Empty when the address is good. */
  what: string;
  /** What to do. */
  fix: string;
}

/** The miner stores at most 63 characters for "address.worker". */
export const MAX_STRATUM_USER = 63;

const APP_BY_DOMAIN: Record<string, string> = {
  "strike.me": "Strike",
  "cash.app": "Cash App",
  "walletofsatoshi.com": "Wallet of Satoshi",
  "getalby.com": "Alby",
  "coinos.io": "Coinos",
  "blink.sv": "Blink",
  "primal.net": "Primal",
  "minibits.cash": "Minibits",
  "zeuspay.com": "Zeus",
  "phoenixwallet.me": "Phoenix",
  "breez.fun": "Breez",
  "npub.cash": "npub.cash",
};

// ---- SHA-256, synchronous (crypto.subtle is async and needs a secure context; the miner serves http) ----

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
]);

/** SHA-256 of up to 55 bytes (one block), enough for Base58Check. */
export function sha256Short(input: Uint8Array): Uint8Array {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const block = new Uint8Array(64);
  block.set(input);
  block[input.length] = 0x80;
  const bits = input.length * 8;
  block[62] = (bits >>> 8) & 0xff;
  block[63] = bits & 0xff;
  const w = new Uint32Array(64);
  for (let i = 0; i < 16; i++)
    w[i] = (block[4 * i] << 24) | (block[4 * i + 1] << 16) | (block[4 * i + 2] << 8) | block[4 * i + 3];
  const ror = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let i = 16; i < 64; i++) {
    const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
    const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
  }
  let [a, b, c, d, e, f, g, hh] = h;
  for (let i = 0; i < 64; i++) {
    const t1 = (hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
    const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
    hh = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  const out = new Uint8Array(32);
  [a, b, c, d, e, f, g, hh].forEach((v, i) => {
    const x = (h[i] + v) >>> 0;
    out[4 * i] = x >>> 24;
    out[4 * i + 1] = (x >>> 16) & 0xff;
    out[4 * i + 2] = (x >>> 8) & 0xff;
    out[4 * i + 3] = x & 0xff;
  });
  return out;
}

// ---- Base58Check ----

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const isB58 = (s: string) => [...s].every((ch) => B58.includes(ch));

/** 1 good, 0 bad checksum, -1 not 25 bytes. */
function base58Check(s: string): { result: number; version: number } {
  let num = 0n;
  for (const ch of s) num = num * 58n + BigInt(B58.indexOf(ch));
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  let zeros = 0;
  while (s[zeros] === "1") zeros++;
  const raw = new Uint8Array(zeros + bytes.length);
  raw.set(bytes, zeros);
  if (raw.length !== 25) return { result: -1, version: 0 };
  const h2 = sha256Short(sha256Short(raw.subarray(0, 21)));
  const ok = h2[0] === raw[21] && h2[1] === raw[22] && h2[2] === raw[23] && h2[3] === raw[24];
  return { result: ok ? 1 : 0, version: raw[0] };
}

// ---- Bech32 / bech32m ----

const B32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function polymod(values: number[]): number {
  const g = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let j = 0; j < 5; j++) if ((top >>> j) & 1) chk = (chk ^ g[j]) >>> 0;
  }
  return chk;
}

/** s is lower case. True for a good segwit address. */
function segwitCheck(s: string, hrpLen: number): boolean {
  const dataLen = s.length - hrpLen - 1;
  if (s.length > 90 || dataLen < 7) return false;
  const v: number[] = [];
  for (let i = 0; i < hrpLen; i++) v.push(s.charCodeAt(i) >> 5);
  v.push(0);
  for (let i = 0; i < hrpLen; i++) v.push(s.charCodeAt(i) & 31);
  const data: number[] = [];
  for (let i = 0; i < dataLen; i++) {
    const d = B32.indexOf(s[hrpLen + 1 + i]);
    if (d < 0) return false;
    data.push(d);
    v.push(d);
  }
  const ver = data[0];
  if (ver > 16) return false;
  if (polymod(v) !== (ver === 0 ? 1 : 0x2bc830a3)) return false;
  const bits = (dataLen - 7) * 5;
  const progLen = Math.floor(bits / 8);
  if (bits % 8 >= 5) return false;
  if (progLen < 2 || progLen > 40) return false;
  if (ver === 0 && progLen !== 20 && progLen !== 32) return false;
  return true;
}

function countWords(s: string): number {
  if (/[^A-Za-z0-9 \n\t,.]/.test(s)) return 0;
  // Same as the Touch: a word is a run between spaces, line ends or commas that has a letter in it.
  return s.split(/[ \n\t,]+/).filter((w) => /[A-Za-z]/.test(w)).length;
}

/**
 * Check a pasted or typed payout address.
 * testNetwork: the pool runs on testnet4, so only tb1, m, n and 2 addresses are good.
 * allowWorker: accept "address.worker" (the stratum user of the miner).
 */
export function checkAddress(text: string, testNetwork: boolean, allowWorker = false): AddressCheck {
  const out: AddressCheck = { kind: "ok", address: "", worker: "", app: "", prefix: "" };
  const s = (text ?? "").trim();
  if (!s) return { ...out, kind: "empty" };
  if (countWords(s) >= 11) return { ...out, kind: "recovery_words" };

  let a = s;
  if (/^bitcoin:/i.test(a)) a = a.slice(8).split("?")[0];
  else if (/^lightning:/i.test(a)) a = a.slice(10);

  if (a.startsWith("$")) return { ...out, kind: "cashtag", app: "Cash App", prefix: "$" };
  const at = a.indexOf("@");
  if (at >= 0) {
    const domain = a.slice(at + 1).toLowerCase();
    return { ...out, kind: "lightning_address", app: APP_BY_DOMAIN[domain] ?? "", prefix: `@${domain.slice(0, 22)}` };
  }
  const low = a.toLowerCase();
  if (low.startsWith("lnurl") || low.startsWith("lno1") || low.startsWith("lni1"))
    return { ...out, kind: "lnurl", prefix: low.startsWith("lnurl") ? "lnurl" : low.slice(0, 3) };
  if (low.startsWith("lnbc") || low.startsWith("lntb")) return { ...out, kind: "lightning_invoice", prefix: low.slice(0, 4) };

  let addr = a;
  let worker = "";
  const dot = addr.indexOf(".");
  if (dot >= 0 && allowWorker) {
    worker = addr.slice(dot + 1);
    addr = addr.slice(0, dot);
  }
  const len = addr.length;
  const lowAddr = addr.toLowerCase();

  if (len === 42 && /^0x/i.test(addr)) return { ...out, kind: "other_coin", app: "Ethereum", prefix: "0x" };
  if (lowAddr.startsWith("ltc1")) return { ...out, kind: "other_coin", app: "Litecoin", prefix: "ltc1" };
  if (lowAddr.startsWith("bitcoincash:") || (/^[qp]/.test(addr) && len === 42 && !addr.includes("b")))
    return {
      ...out,
      kind: "other_coin",
      app: "Bitcoin Cash",
      prefix: /^[qp]/.test(addr) ? "q" : "bitcoincash:",
    };

  const hrp = /^(bc1|tb1)/.test(lowAddr) ? 2 : lowAddr.startsWith("bcrt1") ? 4 : 0;
  let test = false;
  if (hrp) {
    test = lowAddr[0] !== "b" || hrp === 4;
    const prefix = `${lowAddr.slice(0, hrp)}1`;
    const mixed = addr !== addr.toLowerCase() && addr !== addr.toUpperCase();
    if (mixed || !segwitCheck(lowAddr, hrp)) return { ...out, kind: "typo", prefix };
    Object.assign(out, { address: lowAddr, worker, prefix });
  } else if (len >= 26 && len <= 35 && "13mn2".includes(addr[0])) {
    const prefix = addr[0];
    if (!isB58(addr)) return { ...out, kind: "typo", prefix };
    const { result, version } = base58Check(addr);
    if (result !== 1 || ![0x00, 0x05, 0x6f, 0xc4].includes(version)) return { ...out, kind: "typo", prefix };
    test = version === 0x6f || version === 0xc4;
    Object.assign(out, { address: addr, worker, prefix });
  } else if (isB58(addr) && len === 34 && addr[0] === "T") {
    return { ...out, kind: "other_coin", app: "Tron", prefix: "T" };
  } else if (isB58(addr) && len >= 25 && len <= 35 && addr[0] === "r") {
    return { ...out, kind: "other_coin", app: "XRP", prefix: "r" };
  } else if (isB58(addr) && len === 34 && addr[0] === "D") {
    return { ...out, kind: "other_coin", app: "Dogecoin", prefix: "D" };
  } else if (isB58(addr) && len >= 32 && len <= 44) {
    return { ...out, kind: "other_coin", app: "Solana" };
  } else {
    return { ...out, kind: "not_bitcoin" };
  }

  if (test !== testNetwork) return { ...out, kind: test ? "test_network" : "main_network" };
  const total = out.address.length + (out.worker ? 1 + out.worker.length : 0);
  if (total > MAX_STRATUM_USER) return { ...out, kind: "too_long" };
  return out;
}

/** The words the Touch shows for the same check (t2AddrMessage). */
export function addressMessage(c: AddressCheck, testNetwork: boolean): AddressMessage {
  const need = testNetwork
    ? "The ACS pool runs on the test network for now. It needs an address that starts with tb1."
    : "Mining rewards go only to an on-chain Bitcoin address. It starts with bc1, 3 or 1.";
  switch (c.kind) {
    case "ok":
      return { what: "", fix: "" };
    case "empty":
      return { what: "No address yet.", fix: "In your wallet app, tap Receive, then Copy. Then paste it here." };
    case "lightning_address":
      return {
        what: c.app
          ? `This is your ${c.app} Lightning address (it ends in ${c.prefix}).`
          : "This is a Lightning address (it has an @).",
        fix: need,
      };
    case "cashtag":
      return { what: "This is your Cash App $cashtag. It works only between Cash App users.", fix: need };
    case "lightning_invoice":
      return {
        what: `This is a Lightning invoice (it starts with ${c.prefix}). An invoice is for one payment and expires.`,
        fix: need,
      };
    case "lnurl":
      return { what: `This is a Lightning payment code (it starts with ${c.prefix}). It is for Lightning only.`, fix: need };
    case "recovery_words":
      return {
        what: "This looks like the recovery words of a wallet. Never share them, not even with ACS.",
        fix: "Clear it. In your wallet, tap Receive and copy the address instead.",
      };
    case "typo":
      return {
        what: "One or more characters in this address are wrong, so its check digits do not match.",
        fix: "This happens when an address is typed or cut short. Copy it again from your wallet.",
      };
    case "test_network":
      return { what: `This is a test-network address (it starts with ${c.prefix}). It cannot get real Bitcoin.`, fix: need };
    case "main_network":
      return { what: `This is a main-network Bitcoin address (it starts with ${c.prefix}).`, fix: need };
    case "other_coin":
      return {
        what: c.prefix
          ? `This address is for ${c.app} (it starts with ${c.prefix}).`
          : `This looks like an address for ${c.app}.`,
        fix: "Your Touch mines Bitcoin. In your wallet, open Bitcoin (BTC), tap Receive, then Copy.",
      };
    case "too_long":
      return {
        what: `The address and worker name are longer than ${MAX_STRATUM_USER} characters.`,
        fix: "Use a shorter worker name, or leave it out.",
      };
    case "not_bitcoin":
      return {
        what: "This is not a Bitcoin address.",
        fix: `A Bitcoin address starts with ${testNetwork ? "tb1" : "bc1, 3 or 1"}. In your wallet, tap Receive, then Copy.`,
      };
  }
}
