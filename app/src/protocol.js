// HX Stomp / Stomp XL editor protocol: framing and the read-only message bodies.
//
// Ported from fretwire (github.com/e-tex/fretwire, Apache-2.0 OR MIT), which recovered the
// protocol from USB captures of HX Edit. Only the pieces needed to connect, list presets and
// disconnect are here. Nothing in this file can write to the pedal's memory.

import { encode, decode, decodeSequence, mapOf } from './msgpack.js';

export const VID_LINE6 = 0x0e41;
export const DEVICES = {
  0x4246: { name: 'HX Stomp', modelCode: 'P33' },
  0x4253: { name: 'HX Stomp XL', modelCode: 'P36' },
};
export const CONTROL_INTERFACE = 0;
export const EP_OUT = 1; // 0x01
export const EP_IN = 1;  // 0x81

export const MAGIC = 0x18;
export const MAGIC_HANDSHAKE = 0x28;

// [host-side id, device-side id]
export const CHANNEL = {
  PRIMARY: [0x1001, 0x03ef],
  EDIT: [0x1080, 0x03ed],
  STATUS: [0x1002, 0x03f0],
};

export const CMD = {
  HANDSHAKE: 0x02, // also session close (empty body)
  OPEN: 0x04,
  CHUNK: 0x08,
  STREAM: 0x0c,
  IDLE: 0x10,
};

const HEADER_LEN = 16;

export function encodeFrame({ magic = MAGIC, src, dst, seq, cmd, arg, body = new Uint8Array() }) {
  const raw = HEADER_LEN + body.length;
  const out = new Uint8Array((raw + 3) & ~3);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 8 + body.length, true);
  out[2] = 0;
  out[3] = magic;
  dv.setUint16(4, src, true);
  dv.setUint16(6, dst, true);
  out[8] = 0;
  out[9] = seq & 0xff;
  out[10] = 0;
  out[11] = cmd;
  dv.setUint32(12, arg >>> 0, true);
  out.set(body, HEADER_LEN);
  return out;
}

/** Decode every frame packed into one bulk IN transfer. */
export function decodeFrames(buf) {
  const frames = [];
  let p = 0;
  while (buf.length - p >= HEADER_LEN) {
    const dv = new DataView(buf.buffer, buf.byteOffset + p, buf.length - p);
    const len = dv.getUint16(0, true);
    if (len < 8) throw new Error(`bad frame length ${len}`);
    const bodyLen = len - 8;
    const end = HEADER_LEN + bodyLen;
    if (end > buf.length - p) throw new Error(`frame declares ${end} bytes, only ${buf.length - p} left`);
    frames.push({
      magic: buf[p + 3],
      src: dv.getUint16(4, true),
      dst: dv.getUint16(6, true),
      seq: buf[p + 9],
      cmd: buf[p + 11],
      arg: dv.getUint32(12, true),
      body: buf.slice(p + HEADER_LEN, p + end),
    });
    p += Math.max((end + 3) & ~3, HEADER_LEN);
  }
  return frames;
}

/** TLV wrapper used on data frames: marker u16, type u16, len u32, value. */
export function tlvCommand(type, value) {
  const out = new Uint8Array(8 + value.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0x0001, true);
  dv.setUint16(2, type, true);
  dv.setUint32(4, value.length, true);
  out.set(value, 8);
  return out;
}

/** The handshake HX Edit performs, byte-exact from fretwire's `device_handshake()`. */
export function handshakeFrames() {
  const chans = [
    [CHANNEL.PRIMARY, 0x0005, 0x1020, true],
    [CHANNEL.EDIT, 0x0006, 0x1009, false],
    [CHANNEL.STATUS, 0x0004, 0x1009, false],
  ];
  const frames = [];
  for (const [[src, dst], idOp, chunkArg, extra] of chans) {
    frames.push({ magic: MAGIC_HANDSHAKE, src, dst, seq: 0, cmd: CMD.HANDSHAKE, arg: 0x21000100, body: Uint8Array.of(0, 0x10, 0, 0) });
    frames.push({ src, dst, seq: 2, cmd: CMD.OPEN, arg: 0x1000, body: tlvCommand(idOp, Uint8Array.of(idOp)) });
    frames.push({ src, dst, seq: 3, cmd: CMD.CHUNK, arg: chunkArg });
    if (extra) frames.push({ src, dst, seq: 4, cmd: CMD.HANDSHAKE, arg: chunkArg });
  }
  return frames;
}

// Where each channel's seq and arg stand once the handshake is done.
export const AFTER_HANDSHAKE = {
  seq: { [CHANNEL.PRIMARY[0]]: 5, [CHANNEL.EDIT[0]]: 4, [CHANNEL.STATUS[0]]: 4 },
  arg: { [CHANNEL.PRIMARY[0]]: 0x1020, [CHANNEL.EDIT[0]]: 0x1009, [CHANNEL.STATUS[0]]: 0x1009 },
};

// Envelope keys.
const K_TXN = 102, K_OP = 100, K_TARGET = 101, K_STATUS = 103, K_PAYLOAD = 104;
const K_BANK = 107, K_NAME = 109, K_REFUSAL = 111;

// Read-only operations. Deliberately absent: op 20 (select preset), op 21 (write preset),
// op 71 (save), op 25 (write setting), and anything to do with firmware.
// Op 4 streams a stored preset WITHOUT selecting it: the pedal stays on its current preset.
export const OP = { PRESETS_OPEN: 0, PRESETS_STREAM: 1, READ_PRESET_AT: 4, BROWSE_OPEN: 254 };
const K_SLOT_SEL = 108;
const BROWSE_TLV_TYPE = 0x0002;

export const browseOpen = (txn) =>
  tlvCommand(BROWSE_TLV_TYPE, encode(mapOf([K_TXN, txn], [K_OP, OP.BROWSE_OPEN], [K_TARGET, new Map()])));
export const presetsOpen = (txn) =>
  tlvCommand(BROWSE_TLV_TYPE, encode(mapOf([K_TXN, txn], [K_OP, OP.PRESETS_OPEN], [K_TARGET, null])));
export const presetsStream = (txn, bank = 0) =>
  tlvCommand(BROWSE_TLV_TYPE, encode(mapOf([K_TXN, txn], [K_OP, OP.PRESETS_STREAM], [K_TARGET, mapOf([K_BANK, bank], [101, 2])])));

export const readPresetAt = (txn, bank, slot) =>
  tlvCommand(BROWSE_TLV_TYPE, encode(mapOf([K_TXN, txn], [K_OP, OP.READ_PRESET_AT], [K_TARGET, mapOf([K_BANK, bank], [K_SLOT_SEL, slot], [101, 2])])));

/** The transaction id a reply echoes (key 102, the first entry of a fixmap near the start). */
export function replyTxn(body) {
  for (let i = 0; i < Math.min(body.length, 24); i++) {
    if (body[i] >= 0x81 && body[i] <= 0x8f && body[i + 1] === 0x66) {
      const t = body[i + 2];
      if (t === undefined) return null;
      if (t < 0x80) return t;
      if (t === 0xcc && i + 3 < body.length) return body[i + 3];
      if (t === 0xcd && i + 4 < body.length) return (body[i + 3] << 8) | body[i + 4];
      return null;
    }
  }
  return null;
}

const STREAM_PREFIX = 8;

/** Total stream length declared by chunk #0's prefix (marker, type, len u32 LE), or null. */
export function declaredStreamLen(chunk0) {
  if (chunk0.length < STREAM_PREFIX) return null;
  const len = new DataView(chunk0.buffer, chunk0.byteOffset).getUint32(4, true);
  const total = len + STREAM_PREFIX;
  return total > STREAM_PREFIX && total <= 1 << 20 ? total : null;
}

/** Decide what a chunk reply means (fretwire `classify_chunk`). */
export function classifyChunk(n, full, have, target) {
  if (target == null) return n < full ? 'last' : 'keep';
  if (n === 0 && have < target) return 'skip';
  if (have + n >= target) return 'last';
  return 'keep';
}

/** Find the envelope map in a reassembled stream: the first offset that decodes to a map with `pred`. */
function locateRoot(stream, pred, opts) {
  for (let off = 0; off < Math.min(32, stream.length); off++) {
    const t = stream[off];
    if (!((t & 0xf0) === 0x80 || t === 0xde || t === 0xdf)) continue;
    try {
      const { value } = decode(stream, off, opts);
      if (value instanceof Map && pred(value)) return value;
    } catch {
      // not the envelope; keep scanning
    }
  }
  return null;
}

/** Parse the reassembled preset-list stream into [{ slot, name }], slot = position in the list. */
export function parsePresetList(stream) {
  const root = locateRoot(stream, (m) => Array.isArray(m.get(K_PAYLOAD)));
  if (!root) {
    const refusal = locateRoot(stream, (m) => m.get(K_STATUS) === 255);
    if (refusal) {
      const code = refusal.get(K_PAYLOAD) instanceof Map ? refusal.get(K_PAYLOAD).get(K_REFUSAL) : '?';
      throw new Error(`the pedal refused to list this setlist (code ${code})`);
    }
    throw new Error('could not find the preset list in the reply');
  }
  return root.get(K_PAYLOAD).map((entry, slot) => {
    let name = '';
    if (entry instanceof Map && entry.size) {
      const inner = [...entry.values()][0];
      if (inner instanceof Map && typeof inner.get(K_NAME) === 'string') name = inner.get(K_NAME).replace(/\0+$/, "");
    }
    return { slot, name };
  });
}

/** True when a stream is the pedal's "nothing stored in this slot" answer: {102, 103: 0, 104: nil}. */
export function isEmptySlotReply(stream) {
  if (stream.length > 64) return false;
  const root = locateRoot(stream, (m) => m.has(K_PAYLOAD));
  return Boolean(root) && root.get(K_PAYLOAD) === null;
}

const cstr = (v) => (typeof v === 'string' ? v.replace(/\0+$/, '') : v);

/**
 * Parse a reassembled preset stream (op 4) into the preset map.
 * The envelope's key 104 is a blob holding three values: "l6-helix", a 48-byte offset table, the preset.
 */
export function parsePresetDoc(stream) {
  const root = locateRoot(stream, (m) => m.get(K_PAYLOAD) instanceof Uint8Array, { strAsBytes: true });
  if (!root) {
    const refusal = locateRoot(stream, (m) => m.get(K_STATUS) === 255);
    if (refusal) throw new Error(`the pedal refused to send this preset (code ${refusal.get(K_PAYLOAD)?.get?.(K_REFUSAL)})`);
    throw new Error('could not find the preset document in the reply');
  }
  const blob = root.get(K_PAYLOAD);
  const [magic, header] = decodeSequence(blob, 2, { strAsBytes: true });
  if (new TextDecoder().decode(magic).replace(/\0+$/, '') !== 'l6-helix') throw new Error('preset blob has an unexpected magic string');
  let p = decode(blob, 0).end;
  p = decode(blob, p, { strAsBytes: true }).end;
  const preset = decode(blob, p).value;
  if (!(preset instanceof Map)) throw new Error('preset blob holds no preset map');
  return { preset, headerLength: header.length, blobLength: blob.length };
}

// Slot kinds at key 19: 0 input, 1 output, 2 split, 3 mixer, 8 empty; anything else is a block.
const STRUCTURAL = new Set([0, 1, 2, 3, 8]);

/** What can be shown about a preset without Line 6's model tables. */
export function summarizePreset(preset) {
  const info = preset.get(7);
  const snaps = preset.get(10)?.get(10) ?? [];
  const blocks = [];
  for (const dsp of [0, 1]) {
    const slots = preset.get(dsp)?.get(22) ?? [];
    slots.forEach((slot, i) => {
      if (!(slot instanceof Map) || STRUCTURAL.has(slot.get(19))) return;
      const content = slot.get(20);
      blocks.push({
        dsp, slot: i, kind: slot.get(19),
        modelIndex: content?.get(24)?.get(25) ?? null,
        enabled: content?.get(10) ?? null,
      });
    });
  }
  return {
    model: cstr(info?.get(36)) ?? null,
    tempo: preset.get(5)?.get(16) ?? null,
    snapshots: snaps.map((s) => cstr(s?.get(4)) ?? ''),
    blocks,
  };
}

/** 0 -> "01A", 127 -> "32D" (the Stomp XL's banked numbering). */
export function slotLabel(slot) {
  return String(Math.floor(slot / 4) + 1).padStart(2, '0') + 'ABCD'[slot % 4];
}

/** First run of >= 3 printable ASCII bytes (spots "P36Main" in identity replies). */
export function asciiRun(data) {
  let best = '', cur = '';
  for (const b of data) {
    if (b > 0x20 && b < 0x7f) cur += String.fromCharCode(b);
    else { if (cur.length > best.length) best = cur; cur = ''; }
  }
  if (cur.length > best.length) best = cur;
  return best.length >= 3 ? best : null;
}

export function hex(bytes, max = 64) {
  const s = [...bytes.slice(0, max)].map((b) => b.toString(16).padStart(2, '0')).join(' ');
  return bytes.length > max ? `${s} … (+${bytes.length - max})` : s;
}
