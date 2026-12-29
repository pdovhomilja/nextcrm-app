// Nano (XNO) accounts and amounts. https://docs.nano.org/integration-guides/the-basics/

/** 10^n. The app targets ES5, where bigint literals and ** are not available. */
export const pow10 = (n: number) => BigInt(`1${"0".repeat(n)}`);

/** 1 XNO is 10^30 raw, the unit the node counts in. */
export const RAW_PER_XNO = pow10(30);
/** Requests are rounded up to whole millionths of an XNO, so a person can type the amount into a wallet. */
export const UNIT = pow10(24);

const M64 = (BigInt(1) << BigInt(64)) - BigInt(1);
const IV = [
  BigInt("0x6a09e667f3bcc908"), BigInt("0xbb67ae8584caa73b"), BigInt("0x3c6ef372fe94f82b"), BigInt("0xa54ff53a5f1d36f1"),
  BigInt("0x510e527fade682d1"), BigInt("0x9b05688c2b3e6c1f"), BigInt("0x1f83d9abfb41bd6b"), BigInt("0x5be0cd19137e2179"),
];
const SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4], [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13], [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11], [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5], [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];
const rotr = (x: bigint, n: bigint) => ((x >> n) | (x << (BigInt(64) - n))) & M64;

/** BLAKE2b (RFC 7693) without a key. Node's crypto has only the 64-byte variant, and the account checksum needs 5 bytes. */
export function blake2b(input: Uint8Array, outLen: number): Uint8Array {
  const h = IV.slice();
  h[0] ^= BigInt("0x01010000") ^ BigInt(outLen);
  const blocks = Math.max(1, Math.ceil(input.length / 128));
  for (let b = 0; b < blocks; b++) {
    const chunk = new Uint8Array(128);
    chunk.set(input.subarray(b * 128, b * 128 + 128));
    const m: bigint[] = [];
    for (let i = 0; i < 16; i++) {
      let w = BigInt(0);
      for (let j = 7; j >= 0; j--) w = (w << BigInt(8)) | BigInt(chunk[i * 8 + j]);
      m.push(w);
    }
    const v = [...h, ...IV];
    const t = BigInt(Math.min(input.length, (b + 1) * 128));
    v[12] ^= t & M64;
    v[13] ^= t >> BigInt(64);
    if (b === blocks - 1) v[14] ^= M64;
    const g = (a: number, bb: number, c: number, d: number, x: bigint, y: bigint) => {
      v[a] = (v[a] + v[bb] + x) & M64; v[d] = rotr(v[d] ^ v[a], BigInt(32));
      v[c] = (v[c] + v[d]) & M64; v[bb] = rotr(v[bb] ^ v[c], BigInt(24));
      v[a] = (v[a] + v[bb] + y) & M64; v[d] = rotr(v[d] ^ v[a], BigInt(16));
      v[c] = (v[c] + v[d]) & M64; v[bb] = rotr(v[bb] ^ v[c], BigInt(63));
    };
    for (let r = 0; r < 12; r++) {
      const s = SIGMA[r % 10];
      g(0, 4, 8, 12, m[s[0]], m[s[1]]); g(1, 5, 9, 13, m[s[2]], m[s[3]]);
      g(2, 6, 10, 14, m[s[4]], m[s[5]]); g(3, 7, 11, 15, m[s[6]], m[s[7]]);
      g(0, 5, 10, 15, m[s[8]], m[s[9]]); g(1, 6, 11, 12, m[s[10]], m[s[11]]);
      g(2, 7, 8, 13, m[s[12]], m[s[13]]); g(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  }
  const out = new Uint8Array(64);
  for (let i = 0; i < 64; i++) out[i] = Number((h[i >> 3] >> BigInt(8 * (i & 7))) & BigInt("0xff"));
  return out.slice(0, outLen);
}

const ALPHABET = "13456789abcdefghijkmnopqrstuwxyz";

function base32(bytes: Uint8Array, bits: number): string {
  let n = BigInt(0);
  for (const b of Array.from(bytes)) n = (n << BigInt(8)) | BigInt(b);
  let s = "";
  for (let i = bits / 5 - 1; i >= 0; i--) s += ALPHABET[Number((n >> BigInt(5 * i)) & BigInt(31))];
  return s;
}

/**
 * The account in its usual form (nano_…), or null when it is not an account: a typo changes the checksum,
 * and money sent to a mistyped account is lost.
 */
export function canonicalAccount(account: unknown): string | null {
  if (typeof account !== "string") return null;
  const m = /^(?:nano|xrb)_([13][13456789abcdefghijkmnopqrstuwxyz]{59})$/.exec(account.trim());
  if (!m) return null;
  let n = BigInt(0);
  for (const c of m[1]) n = (n << BigInt(5)) | BigInt(ALPHABET.indexOf(c));
  const key = new Uint8Array(32);
  let k = n >> BigInt(40);
  for (let i = 31; i >= 0; i--) { key[i] = Number(k & BigInt("0xff")); k >>= BigInt(8); }
  const check = blake2b(key, 5).reverse();
  if (base32(check, 40) !== m[1].slice(52)) return null;
  return `nano_${m[1]}`;
}

/** "12.345678" for a raw amount that is a whole number of millionths. */
export function formatXno(raw: bigint): string {
  const units = raw / UNIT;
  const whole = units / BigInt(1000000);
  const frac = (units % BigInt(1000000)).toString().padStart(6, "0");
  return `${whole}.${frac}`;
}

/** The URI a wallet opens with the account and the exact amount filled in. */
export const paymentUri = (account: string, raw: bigint) => `nano:${account}?amount=${raw}`;

/** "1210.00" in hundredths. */
export const cents = (amount: string) => BigInt(amount.replace(".", ""));

/**
 * What an amount owed costs in raw at a price of one XNO, rounded up to a millionth: the customer never pays
 * less than is owed. Null when the price is not a positive decimal number.
 */
export function rawFor(amount: string, price: string): bigint | null {
  const p = /^(\d+)(?:\.(\d+))?$/.exec(price);
  if (!p || !/^\d+\.\d{2}$/.test(amount)) return null;
  const scale = pow10((p[2] ?? "").length);
  const priceScaled = BigInt(p[1] + (p[2] ?? ""));
  if (priceScaled === BigInt(0)) return null;
  const den = priceScaled * BigInt(100) * UNIT;
  const units = (cents(amount) * scale * RAW_PER_XNO + den - BigInt(1)) / den;
  return units * UNIT;
}
