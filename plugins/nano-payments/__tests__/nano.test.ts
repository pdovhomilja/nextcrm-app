import { createHash } from "node:crypto";
import { blake2b, canonicalAccount, formatXno, paymentUri, pow10, rawFor, UNIT } from "../nano";
import { settingsSchema } from "../settings";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const GENESIS = "nano_3t6k35gi95xu6tergt6p69ck76ogmitsa8mnijtpxm9fkcm736xtoncuohr3";
const BURN = "nano_1111111111111111111111111111111111111111111111111111hifc8npp";

describe("blake2b", () => {
  it("matches the RFC 7693 vector and Node's 64-byte variant", () => {
    expect(hex(blake2b(new TextEncoder().encode("abc"), 64))).toBe(
      "ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d17d87c5392aab792dc252d5de4533cc9518d38aa8dbf1925ab92386edd4009923");
    for (const n of [0, 1, 127, 128, 129, 300]) {
      const input = new Uint8Array(n).map((_, i) => (i * 7) & 0xff);
      expect(hex(blake2b(input, 64))).toBe(createHash("blake2b512").update(input).digest("hex"));
    }
  });
});

describe("accounts", () => {
  it("accepts real accounts and the old prefix", () => {
    expect(canonicalAccount(GENESIS)).toBe(GENESIS);
    expect(canonicalAccount(BURN)).toBe(BURN);
    expect(canonicalAccount(`xrb_${GENESIS.slice(5)}`)).toBe(GENESIS);
    expect(canonicalAccount(` ${GENESIS} `)).toBe(GENESIS);
  });

  it("refuses a typo, a wrong checksum and other shapes", () => {
    const typo = GENESIS.slice(0, 20) + (GENESIS[20] === "a" ? "b" : "a") + GENESIS.slice(21);
    for (const bad of [typo, GENESIS.slice(0, -1) + "4", `nano_4${GENESIS.slice(6)}`, GENESIS.toUpperCase(), GENESIS.slice(0, -1), "btc_" + GENESIS.slice(5), "", null, 42]) {
      expect(canonicalAccount(bad)).toBeNull();
    }
  });

  it("is checked in the settings", () => {
    expect(settingsSchema.safeParse({ account: GENESIS }).success).toBe(true);
    expect(settingsSchema.safeParse({ account: "" }).success).toBe(true);
    expect(settingsSchema.safeParse({ account: GENESIS.slice(0, -1) + "4" }).success).toBe(false);
  });
});

describe("amounts", () => {
  it("rounds up to a millionth of an XNO, so that nobody pays less than is owed", () => {
    expect(rawFor("1210.00", "0.8")).toBe(BigInt(1512) * pow10(30) + BigInt(500000) * UNIT);
    expect(rawFor("10.00", "3")).toBe(BigInt(3333334) * UNIT);
    expect(rawFor("0.01", "1234.5678")).toBe(BigInt(9) * UNIT);
    expect(rawFor("1.00", "0.000001")).toBe(BigInt(1000000) * pow10(30));
  });

  it("refuses prices and amounts it cannot read", () => {
    for (const price of ["0", "0.0", "-1", "1e-7", "", "1,5"]) expect(rawFor("1.00", price)).toBeNull();
    for (const amount of ["1", "1.0", "1.000", "x"]) expect(rawFor(amount, "1")).toBeNull();
  });

  it("writes amounts and the payment URI", () => {
    expect(formatXno(BigInt(1512500001) * UNIT)).toBe("1512.500001");
    expect(formatXno(BigInt(9) * UNIT)).toBe("0.000009");
    expect(paymentUri(GENESIS, BigInt(9) * UNIT)).toBe(`nano:${GENESIS}?amount=9000000000000000000000000`);
  });
});
