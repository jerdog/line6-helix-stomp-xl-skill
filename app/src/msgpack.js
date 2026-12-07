// Minimal MessagePack encoder/decoder for the HX editor protocol.
// Maps decode to JS Map objects so integer keys (102, 104, 109, ...) stay integers.
// The encoder picks the most compact integer form, matching rmpv (what fretwire uses),
// so the bytes we send are identical to the ones HX Edit sends.

export class Truncated extends Error {}

export function encode(value) {
  const out = [];
  write(out, value);
  return Uint8Array.from(out);
}

function write(out, v) {
  if (v === null || v === undefined) { out.push(0xc0); return; }
  if (v === true) { out.push(0xc3); return; }
  if (v === false) { out.push(0xc2); return; }
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) throw new Error('floats are not needed by the read-only test page');
    writeInt(out, v); return;
  }
  if (typeof v === 'string') {
    const b = new TextEncoder().encode(v);
    if (b.length < 32) out.push(0xa0 | b.length);
    else if (b.length < 0x100) out.push(0xd9, b.length);
    else out.push(0xda, b.length >> 8, b.length & 0xff);
    out.push(...b); return;
  }
  if (v instanceof Uint8Array) {
    if (v.length < 0x100) out.push(0xc4, v.length);
    else if (v.length < 0x10000) out.push(0xc5, v.length >> 8, v.length & 0xff);
    else out.push(0xc6, (v.length >>> 24) & 0xff, (v.length >>> 16) & 0xff, (v.length >>> 8) & 0xff, v.length & 0xff);
    for (const b of v) out.push(b);
    return;
  }
  if (Array.isArray(v)) {
    if (v.length < 16) out.push(0x90 | v.length);
    else out.push(0xdc, v.length >> 8, v.length & 0xff);
    for (const x of v) write(out, x);
    return;
  }
  // Maps keep insertion order, so build them with mapOf() in the order the device expects.
  const entries = v instanceof Map ? [...v.entries()] : null;
  if (!entries) throw new Error('unsupported msgpack value');
  if (entries.length < 16) out.push(0x80 | entries.length);
  else out.push(0xde, entries.length >> 8, entries.length & 0xff);
  for (const [k, x] of entries) { write(out, k); write(out, x); }
}

function writeInt(out, n) {
  if (n >= 0) {
    if (n < 0x80) out.push(n);
    else if (n < 0x100) out.push(0xcc, n);
    else if (n < 0x10000) out.push(0xcd, n >> 8, n & 0xff);
    else out.push(0xce, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
  } else {
    if (n >= -32) out.push(n & 0xff);
    else if (n >= -128) out.push(0xd0, n & 0xff);
    else if (n >= -32768) out.push(0xd1, (n >> 8) & 0xff, n & 0xff);
    else out.push(0xd2, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
  }
}

/** Build an ordered map: mapOf([102, txn], [100, op], ...). */
export function mapOf(...entries) {
  return new Map(entries);
}

/**
 * Decode one value starting at `offset`. Returns { value, end }. Throws Truncated if data runs out.
 * With { strAsBytes: true } strings come back as Uint8Array: the pedal sends binary blobs typed as str.
 */
export function decode(bytes, offset = 0, { strAsBytes = false } = {}) {
  const r = { b: bytes, p: offset, dv: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), strAsBytes };
  const value = read(r);
  return { value, end: r.p };
}

function need(r, n) { if (r.p + n > r.b.length) throw new Truncated('msgpack truncated'); }
function u8(r) { need(r, 1); return r.b[r.p++]; }
function u16(r) { need(r, 2); const v = r.dv.getUint16(r.p); r.p += 2; return v; }
function u32(r) { need(r, 4); const v = r.dv.getUint32(r.p); r.p += 4; return v; }
function bytesOf(r, n) { need(r, n); const v = r.b.subarray(r.p, r.p + n); r.p += n; return v; }
function str(r, n) { const b = bytesOf(r, n); return r.strAsBytes ? b : new TextDecoder().decode(b); }
function arr(r, n) { const a = []; for (let i = 0; i < n; i++) a.push(read(r)); return a; }
function map(r, n) { const m = new Map(); for (let i = 0; i < n; i++) { const k = read(r); m.set(k, read(r)); } return m; }

function read(r) {
  const t = u8(r);
  if (t < 0x80) return t;
  if (t >= 0xe0) return t - 0x100;
  if ((t & 0xf0) === 0x80) return map(r, t & 0x0f);
  if ((t & 0xf0) === 0x90) return arr(r, t & 0x0f);
  if ((t & 0xe0) === 0xa0) return str(r, t & 0x1f);
  switch (t) {
    case 0xc0: return null;
    case 0xc2: return false;
    case 0xc3: return true;
    case 0xc4: return bytesOf(r, u8(r));
    case 0xc5: return bytesOf(r, u16(r));
    case 0xc6: return bytesOf(r, u32(r));
    case 0xc7: { const n = u8(r); u8(r); return bytesOf(r, n); }
    case 0xc8: { const n = u16(r); u8(r); return bytesOf(r, n); }
    case 0xc9: { const n = u32(r); u8(r); return bytesOf(r, n); }
    case 0xca: { need(r, 4); const v = r.dv.getFloat32(r.p); r.p += 4; return v; }
    case 0xcb: { need(r, 8); const v = r.dv.getFloat64(r.p); r.p += 8; return v; }
    case 0xcc: return u8(r);
    case 0xcd: return u16(r);
    case 0xce: return u32(r);
    case 0xcf: { need(r, 8); const v = Number(r.dv.getBigUint64(r.p)); r.p += 8; return v; }
    case 0xd0: { need(r, 1); const v = r.dv.getInt8(r.p); r.p += 1; return v; }
    case 0xd1: { need(r, 2); const v = r.dv.getInt16(r.p); r.p += 2; return v; }
    case 0xd2: { need(r, 4); const v = r.dv.getInt32(r.p); r.p += 4; return v; }
    case 0xd3: { need(r, 8); const v = Number(r.dv.getBigInt64(r.p)); r.p += 8; return v; }
    case 0xd4: u8(r); return bytesOf(r, 1);
    case 0xd5: u8(r); return bytesOf(r, 2);
    case 0xd6: u8(r); return bytesOf(r, 4);
    case 0xd7: u8(r); return bytesOf(r, 8);
    case 0xd8: u8(r); return bytesOf(r, 16);
    case 0xd9: return str(r, u8(r));
    case 0xda: return str(r, u16(r));
    case 0xdb: return str(r, u32(r));
    case 0xdc: return arr(r, u16(r));
    case 0xdd: return arr(r, u32(r));
    case 0xde: return map(r, u16(r));
    case 0xdf: return map(r, u32(r));
    default: throw new Error(`bad msgpack byte 0x${t.toString(16)}`);
  }
}

/** Decode consecutive values until the data ends or `max` values are read. */
export function decodeSequence(bytes, max = Infinity, opts = {}) {
  const out = [];
  let p = 0;
  while (p < bytes.length && out.length < max) {
    const { value, end } = decode(bytes, p, opts);
    out.push(value);
    p = end;
  }
  return out;
}
