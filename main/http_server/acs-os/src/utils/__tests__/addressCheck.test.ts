import { describe, expect, it } from "vitest";
import { addressMessage, checkAddress, sha256Short, type AddressKind } from "../addressCheck";

// Same cases as acs-bitaxe-touch-2.0 test/address/address_test.cpp.
const cases: [string, boolean, boolean, AddressKind, string?][] = [
  ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", false, false, "ok"],
  ["BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ", false, false, "ok"],
  ["bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0", false, false, "ok"],
  ["1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", false, false, "ok"],
  ["3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", false, false, "ok"],
  ["  bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq\n", false, false, "ok"],
  ["bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq?amount=0.001&lightning=lnbc1xyz", false, false, "ok"],
  ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq.touch", false, true, "ok"],
  ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq.touch", false, false, "typo"],
  ["bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0.mytouch", false, true, "too_long"],
  ["tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx", true, false, "ok"],
  ["tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx", false, false, "test_network"],
  ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", true, false, "main_network"],
  ["mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn", true, false, "ok"],
  ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdy", false, false, "typo"],
  ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5MDQ", false, false, "typo"],
  ["1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb", false, false, "typo"],
  ["1A1zP1eP5QGefi2DMPTfTL5SLmv7Divf0a", false, false, "typo"],
  ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzz", false, false, "typo"],
  ["satoshi@strike.me", false, false, "lightning_address", "Strike"],
  ["Satoshi@Strike.ME", false, false, "lightning_address", "Strike"],
  ["$satoshi@cash.app", false, false, "cashtag", "Cash App"],
  ["satoshi@cash.app", false, false, "lightning_address", "Cash App"],
  ["$satoshi", false, false, "cashtag", "Cash App"],
  ["satoshi@walletofsatoshi.com", false, false, "lightning_address", "Wallet of Satoshi"],
  ["me@example.org", false, false, "lightning_address", ""],
  ["lnbc25u1pjq8x0mpp5s9dxyz", false, false, "lightning_invoice"],
  ["LNBC25U1PJQ8X0MPP5S9DXYZ", false, false, "lightning_invoice"],
  ["lightning:lnbc25u1pjq8x0", false, false, "lightning_invoice"],
  ["LNURL1DP68GURN8GHJ7UM9WFMXJCM99E3K7MF0V9CXJ0M385EKVCENXC6R2C35XVUKXEFCV5MKVV34X5EKZD3EV56NYD3HXQURZEPEXEJXXEPNXSCRVWFNV9NXZCN9XQ6XYEFHVGCXXCMYXYMNSERXFQ5FNS", false, false, "lnurl"],
  ["lno1qcp4256ypq", false, false, "lnurl"],
  ["0x71C7656EC7ab88b098defB751B7401B5f6d8976F", false, false, "other_coin", "Ethereum"],
  ["ltc1qg82tpjpf9nmmhkv4rtamp0jc7r6vnv6g9ss6ah", false, false, "other_coin", "Litecoin"],
  ["TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW", false, false, "other_coin", "Tron"],
  ["rN7n7otQDd6FczFgLdSqtcsAUxDkw6fzRH", false, false, "other_coin", "XRP"],
  ["DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L", false, false, "other_coin", "Dogecoin"],
  ["bitcoincash:qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a", false, false, "other_coin", "Bitcoin Cash"],
  ["abandon ability able about above absent absorb abstract absurd abuse access accident", false, false, "recovery_words"],
  ["", false, false, "empty"],
  ["hello", false, false, "not_bitcoin"],
];

describe("checkAddress", () => {
  it.each(cases)("%s (test %s, worker %s) is %s", (text, test, worker, kind, app) => {
    const c = checkAddress(text, test, worker);
    expect(c.kind).toBe(kind);
    if (app !== undefined) expect(c.app).toBe(app);
    const m = addressMessage(c, test);
    expect(m.what).toMatch(kind === "ok" ? /^$/ : /\S/);
    expect(m.what + m.fix).toMatch(/^[\x20-\x7e]*$/); // The Touch draws ASCII only.
  });

  it("keeps only the address of a bitcoin: link", () => {
    expect(checkAddress("bitcoin:BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ?amount=1", false).address).toBe(
      "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"
    );
  });

  it("names the app of a Lightning address", () => {
    const m = addressMessage(checkAddress("satoshi@strike.me", false), false);
    expect(m.what).toBe("This is your Strike Lightning address (it ends in @strike.me).");
  });

  it("hashes like SHA-256", () => {
    const hex = [...sha256Short(new TextEncoder().encode("abc"))].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(hex).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
