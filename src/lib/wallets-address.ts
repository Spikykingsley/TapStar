// TON address helpers (no SDK): raw "0:hex" <-> friendly base64url. Same file in every app.

function crc16(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function b64urlDecode(s: string): Uint8Array | null {
  try {
    const b = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_");
}

/** Any TON address form → "wc:hex" (lowercase), or null when it isn't a TON address. */
export function toRaw(input: string): string | null {
  const a = String(input ?? "").trim();
  const raw = /^(-1|0):([0-9a-fA-F]{64})$/.exec(a);
  if (raw) return `${raw[1]}:${raw[2]!.toLowerCase()}`;
  if (!/^[A-Za-z0-9_+/-]{48}$/.test(a)) return null;
  const bytes = b64urlDecode(a);
  if (!bytes || bytes.length !== 36) return null;
  const crc = crc16(bytes.subarray(0, 34));
  if (((crc >> 8) & 0xff) !== bytes[34] || (crc & 0xff) !== bytes[35]) return null;
  const wc = bytes[1] === 0xff ? -1 : bytes[1];
  if (wc !== 0 && wc !== -1) return null;
  const hex = [...bytes.subarray(2, 34)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${wc}:${hex}`;
}

/** "wc:hex" → user-friendly non-bounceable (UQ…) form that wallets show. */
export function toFriendly(raw: string): string {
  const m = /^(-1|0):([0-9a-f]{64})$/.exec(raw);
  if (!m) return raw;
  const bytes = new Uint8Array(36);
  bytes[0] = 0x51; // non-bounceable, mainnet
  bytes[1] = m[1] === "-1" ? 0xff : 0;
  for (let i = 0; i < 32; i++) bytes[2 + i] = parseInt(m[2]!.slice(i * 2, i * 2 + 2), 16);
  const crc = crc16(bytes.subarray(0, 34));
  bytes[34] = (crc >> 8) & 0xff;
  bytes[35] = crc & 0xff;
  return b64urlEncode(bytes);
}
