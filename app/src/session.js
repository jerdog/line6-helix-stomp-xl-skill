// A read-only session with the pedal: connect, list presets, disconnect.
// Transport-agnostic: `io` provides write(bytes) and read() -> bytes (one bulk transfer each).
// The WebUSB adapter is in webusb.js; tests use a simulated pedal.

import {
  CHANNEL, CMD, AFTER_HANDSHAKE, encodeFrame, decodeFrames, handshakeFrames,
  browseOpen, presetsOpen, presetsStream, replyTxn, declaredStreamLen, classifyChunk,
  parsePresetList, asciiRun, hex,
} from './protocol.js';

const READ_TIMEOUT = 3000;
const MAX_SKIP = 64;
const CLOSE_ACK_WAIT = 300;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Timeout extends Error {}

/** Pumps bulk IN transfers into a frame queue so only one transferIn is ever outstanding. */
export class Transport {
  constructor(io, log = () => {}) {
    this.io = io;
    this.log = log;
    this.queue = [];
    this.waiters = [];
    this.running = true;
    this.readError = null;
    this.pump = this.#readLoop();
  }

  async #readLoop() {
    while (this.running) {
      let data;
      try {
        data = await this.io.read();
      } catch (e) {
        if (this.running) { this.readError = e; this.log(`read failed: ${e.message}`); }
        this.running = false;
        break;
      }
      if (!data || !data.length) continue;
      let frames;
      try {
        frames = decodeFrames(data);
      } catch (e) {
        this.log(`IN  undecodable ${data.length}B: ${hex(data)} (${e.message})`);
        continue;
      }
      for (const f of frames) {
        if (f.cmd !== CMD.IDLE) this.log(`IN  ${chan(f.src)}→ seq ${f.seq} cmd ${f.cmd} arg ${f.arg.toString(16)} body ${f.body.length}B ${hex(f.body, 32)}`);
        this.queue.push(f);
      }
      const w = this.waiters.splice(0);
      w.forEach((fn) => fn());
    }
    const w = this.waiters.splice(0);
    w.forEach((fn) => fn());
  }

  async nextFrame(timeout) {
    const deadline = Date.now() + timeout;
    while (!this.queue.length) {
      if (!this.running) throw this.readError || new Error('transport closed');
      const left = deadline - Date.now();
      if (left <= 0) throw new Timeout(`no reply within ${timeout} ms`);
      await new Promise((resolve) => {
        const t = setTimeout(resolve, left);
        this.waiters.push(() => { clearTimeout(t); resolve(); });
      });
    }
    return this.queue.shift();
  }

  async send(frame) {
    const bytes = encodeFrame(frame);
    if (frame.cmd !== CMD.IDLE) this.log(`OUT →${chan(frame.src)} seq ${frame.seq} cmd ${frame.cmd} arg ${frame.arg.toString(16)} body ${frame.body?.length ?? 0}B ${hex(frame.body ?? [], 32)}`);
    await this.io.write(bytes);
  }

  /** Send `frame`, return the first reply on its channel that `accept` likes. Other frames are kept. */
  async request(frame, { timeout = READ_TIMEOUT, accept = () => true } = {}) {
    await this.send(frame);
    const skipped = [];
    try {
      for (let i = 0; i < MAX_SKIP; i++) {
        const reply = await this.nextFrame(timeout);
        if (reply.dst === frame.src && reply.cmd !== CMD.IDLE && accept(reply)) return reply;
        skipped.push(reply);
      }
      throw new Error(`no matching reply within ${MAX_SKIP} frames`);
    } finally {
      this.queue.unshift(...skipped.filter((f) => f.cmd !== CMD.IDLE && f.body.length));
    }
  }

  /** Throw away queued frames, then anything else that arrives until the wire goes quiet. */
  async drainWire(quietMs, max) {
    this.queue.length = 0;
    for (let n = 0; n < max; n++) {
      try { await this.nextFrame(quietMs); } catch { break; }
    }
    this.queue.length = 0;
  }

  async stop() {
    this.running = false;
  }
}

function chan(id) {
  for (const [name, [host, dev]] of Object.entries(CHANNEL)) if (id === host || id === dev) return name.toLowerCase();
  return id.toString(16);
}

export class Session {
  constructor(transport, log = () => {}) {
    this.t = transport;
    this.log = log;
    this.seq = {};
    this.arg = {};
    this.txn = 0;
    this.closed = false;
  }

  #nextSeq(src) { const v = this.seq[src] ?? 0; this.seq[src] = (v + 1) & 0xff; return v; }
  #bumpTxn() { this.txn = (this.txn + 1) & 0xffff; return this.txn; }

  async #channelRequest([src, dst], cmd, body, accept) {
    const frame = { src, dst, seq: this.#nextSeq(src), cmd, arg: this.arg[src] ?? 0, body };
    const reply = await this.t.request(frame, { accept });
    this.arg[src] = ((this.arg[src] ?? 0) + reply.body.length) >>> 0;
    return reply;
  }

  #txnRequest(cmd, body, txn) {
    return this.#channelRequest(CHANNEL.EDIT, cmd, body, (f) => replyTxn(f.body) === txn);
  }

  /** Bring up the three channels. Returns the model string the pedal reports (e.g. "P36Main"). */
  async handshake() {
    await this.t.drainWire(120, 64);
    let model = null;
    for (const f of handshakeFrames()) {
      const reply = await this.t.request(f);
      const s = asciiRun(reply.body);
      if (!model && s && /^P\d\d/.test(s)) model = s;
    }
    this.seq = { ...AFTER_HANDSHAKE.seq };
    this.arg = { ...AFTER_HANDSHAKE.arg };
    return model;
  }

  /** Read the preset names of setlist `bank` (the Stomp XL has only bank 0). Read-only. */
  async listPresets(bank = 0) {
    let lastErr;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return parsePresetList(await this.#listOnce(bank));
      } catch (e) {
        lastErr = e;
        this.log(`preset list attempt ${attempt} failed: ${e.message}`);
        await sleep(200);
      }
    }
    throw lastErr;
  }

  async #listOnce(bank) {
    await this.t.drainWire(30, 128);
    let txn = this.#bumpTxn();
    await this.#txnRequest(CMD.OPEN, browseOpen(txn), txn);
    txn = this.#bumpTxn();
    await this.#txnRequest(CMD.OPEN, presetsOpen(txn), txn);
    txn = this.#bumpTxn();
    const first = await this.#txnRequest(CMD.STREAM, presetsStream(txn, bank), txn);

    const parts = [first.body];
    let have = first.body.length;
    const full = first.body.length;
    const target = declaredStreamLen(first.body);
    this.log(`list stream: chunk #0 ${full}B, declared total ${target ?? 'unknown'}B`);
    let empties = 0;
    const cap = target ? Math.floor(target / 32) + 16 : 4096;
    for (let i = 0; i < cap; i++) {
      if (target != null && have >= target) break;
      const chunk = await this.#channelRequest(CHANNEL.EDIT, CMD.CHUNK, new Uint8Array());
      const n = chunk.body.length;
      const verdict = classifyChunk(n, full, have, target);
      if (verdict === 'skip') { if (++empties >= 8) break; continue; }
      parts.push(chunk.body);
      have += n;
      if (n >= full) empties = 0;
      if (verdict === 'last') break;
    }
    this.t.queue.length = 0;
    const payload = new Uint8Array(have);
    let p = 0;
    for (const b of parts) { payload.set(b, p); p += b.length; }
    if (target != null && (have < target || have > target + 1)) {
      throw new Error(`list stream was ${have} bytes, the pedal declared ${target}`);
    }
    this.lastListStream = payload;
    return payload;
  }

  /** Close every channel the way HX Edit does, so the pedal's panel is not left locked. */
  async close() {
    if (this.closed) return;
    this.closed = true;
    for (const [src, dst] of [CHANNEL.STATUS, CHANNEL.EDIT, CHANNEL.PRIMARY]) {
      const frame = { src, dst, seq: this.#nextSeq(src), cmd: CMD.HANDSHAKE, arg: this.arg[src] ?? 0, body: new Uint8Array() };
      try {
        await this.t.request(frame, { timeout: CLOSE_ACK_WAIT });
      } catch {
        // the primary channel often never acks; that is fine
      }
    }
    this.t.queue.length = 0;
    await sleep(150);
  }
}
