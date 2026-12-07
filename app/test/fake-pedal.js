// A simulated HX Stomp XL for tests: packs frames, interleaves keepalives and empty credit frames,
// echoes transaction ids, and throws if any write op reaches it. Runs in Node and in the browser.
import { encodeFrame, decodeFrames, CMD, CHANNEL } from '../src/protocol.js';
import { decode, encode, mapOf } from '../src/msgpack.js';
import { listStream, presetStream, emptySlotStream } from './fixtures.js';

const FORBIDDEN_OPS = new Set([5, 8, 16, 20, 21, 25, 41, 30, 71]);

export class FakePedal {
  constructor(names, { creditMidStream = true, keepalives = true, docs = {} } = {}) {
    this.names = names;
    this.docs = docs; // slot -> captured preset stream
    this.creditMidStream = creditMidStream;
    this.keepalives = keepalives;
    this.out = [];        // pending IN transfers (Uint8Array)
    this.waiting = null;
    this.ops = [];
    this.closed = [];
    this.stream = null;
    this.chunkCount = 0;
  }
  push(...frames) {
    const bytes = frames.map(encodeFrame);
    // pack two frames into one transfer sometimes, like the device does
    const buf = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0));
    let p = 0;
    for (const b of bytes) { buf.set(b, p); p += b.length; }
    this.out.push(buf);
    if (this.waiting) { const w = this.waiting; this.waiting = null; w(); }
  }
  reply(f, body, extra = []) {
    const r = { src: f.dst, dst: f.src, seq: f.seq, cmd: f.cmd, arg: 0, body };
    const idle = { src: CHANNEL.STATUS[1], dst: CHANNEL.STATUS[0], seq: 1, cmd: CMD.IDLE, arg: 0 };
    if (this.keepalives) this.push(idle, r, ...extra); else this.push(r, ...extra);
  }
  io() {
    return {
      write: async (bytes) => { for (const f of decodeFrames(bytes)) this.handle(f); },
      read: () => new Promise((resolve, reject) => {
        const take = () => (this.dead ? reject(new Error('device closed')) : resolve(this.out.shift()));
        if (this.out.length || this.dead) take(); else this.waiting = take;
      }),
    };
  }
  /** An unsolicited status-channel notification, as when a knob is turned on the pedal. */
  notify(body) {
    this.push({ src: CHANNEL.STATUS[1], dst: CHANNEL.STATUS[0], seq: 9, cmd: CMD.OPEN, arg: 0, body });
  }
  kill() { this.dead = true; if (this.waiting) { const w = this.waiting; this.waiting = null; w(); } }
  handle(f) {
    if (f.cmd === CMD.IDLE) { this.beats = (this.beats ?? 0) + 1; return; }
    if (f.cmd === CMD.CHUNK && f.src === CHANNEL.STATUS[0]) (this.statusAcks ??= []).push(f.arg);
    if (f.cmd === CMD.HANDSHAKE && f.body.length === 0) { this.closed.push(f.src); return this.reply(f, new Uint8Array()); }
    if (f.cmd === CMD.HANDSHAKE) return this.reply(f, Uint8Array.of(0, 2, 0, 0));
    if (f.cmd === CMD.OPEN && f.body.length === 9) {
      const code = f.src === CHANNEL.PRIMARY[0] ? 'P36Main' : 'P36';
      return this.reply(f, Uint8Array.from([0, 0, f.body[2], 0, 7, 0, 0, 0, ...new TextEncoder().encode(code)]));
    }
    if (f.cmd === CMD.CHUNK && !this.stream) return this.reply(f, new Uint8Array());
    if (f.cmd === CMD.CHUNK) {
      this.chunkCount++;
      if (this.creditMidStream && this.chunkCount === 3) {
        // an empty credit frame lands in a chunk slot; the real chunk follows
        const credit = { src: f.dst, dst: f.src, seq: f.seq, cmd: CMD.CHUNK, arg: 0, body: new Uint8Array() };
        this.push(credit);
      }
      const part = this.stream.subarray(0, 256);
      this.stream = this.stream.subarray(256);
      const r = { src: f.dst, dst: f.src, seq: f.seq, cmd: CMD.CHUNK, arg: 0, body: part.slice() };
      this.push(r);
      if (!this.stream.length) this.stream = null;
      return;
    }
    const env = decode(f.body, 8).value;
    const txn = env.get(102), op = env.get(100);
    this.ops.push(op);
    if (FORBIDDEN_OPS.has(op)) throw new Error(`write op ${op} sent to the pedal`);
    if (op === 1 || op === 4) {
      let s;
      if (op === 1) s = listStream(this.names, txn);
      else {
        const slot = env.get(101).get(108);
        (this.slotsRead ??= []).push(slot);
        s = this.docs[slot] ? presetStream(this.docs[slot], txn) : emptySlotStream(txn);
      }
      this.chunkCount = 0;
      if (s.length <= 256) return this.reply(f, s);
      this.stream = s.subarray(256);
      return this.reply(f, s.slice(0, 256));
    }
    return this.reply(f, Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, ...encode(mapOf([102, txn], [103, 0], [104, null]))]));
  }
}

