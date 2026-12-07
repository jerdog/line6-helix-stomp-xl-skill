import { encode, mapOf } from '../src/msgpack.js';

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

