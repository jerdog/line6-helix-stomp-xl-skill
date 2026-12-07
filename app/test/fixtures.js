import { encode, decode, mapOf } from '../src/msgpack.js';

/** A preset-list stream as the pedal sends it: 8-byte prefix + {102, 103, 104: [{i: {109: name}}]}. */
export function listStream(names, txn = 3) {
  const list = names.map((name, i) => mapOf([i, mapOf([109, name], [110, 0])]));
  const env = encode(mapOf([102, txn], [103, 0], [104, list]));
  const out = new Uint8Array(8 + env.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true);
  dv.setUint16(2, 1, true);
  dv.setUint32(4, env.length, true);
  out.set(env, 8);
  return out;
}


function withPrefix(env) {
  const out = new Uint8Array(8 + env.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(2, 1, true);
  dv.setUint32(4, env.length, true);
  out.set(env, 8);
  return out;
}

/** Re-stamp a captured preset stream with a new transaction id, as the pedal would send it. */
export function presetStream(captured, txn) {
  const env = decode(captured, 8, { strAsBytes: true }).value;
  return withPrefix(encode(mapOf([102, txn], [103, 0], [104, env.get(104)])));
}

/** The pedal's answer for a slot with nothing stored. */
export function emptySlotStream(txn) {
  return withPrefix(encode(mapOf([102, txn], [103, 0], [104, null])));
}
