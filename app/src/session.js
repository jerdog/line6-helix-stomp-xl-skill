// A read-only session with the pedal: connect, list presets, disconnect.
// Transport-agnostic: `io` provides write(bytes) and read() -> bytes (one bulk transfer each).
// The WebUSB adapter is in webusb.js; tests use a simulated pedal.

import {
  CHANNEL, CMD, AFTER_HANDSHAKE, encodeFrame, decodeFrames, handshakeFrames,
  browseOpen, presetsOpen, presetsStream, readPresetAt, replyTxn, declaredStreamLen, classifyChunk,
  parsePresetList, parsePresetDoc, isEmptySlotReply, asciiRun, hex,
} from './protocol.js';

const READ_TIMEOUT = 3000;
const MAX_SKIP = 64;
const CLOSE_ACK_WAIT = 300;
const ACK_BASE = 0x1000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Timeout extends Error {}

/** Pumps bulk IN transfers into a frame queue so only one transferIn is ever outstanding. */
export class Transport {
  constructor(io, log = () => {}) {
    this.io = io;
    this.log = log;
    this.queue = [];
    this.waiters = [];
    this.rx = {}; // host channel id -> body bytes received (the acknowledgement the device expects)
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
        if (f.cmd !== CMD.HANDSHAKE && f.body.length) this.rx[f.dst] = (this.rx[f.dst] ?? 0) + f.body.length;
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
    this.txn = 0;
    this.closed = false;
    this.busy = Promise.resolve();
    this.acked = {};
    this.keepaliveTimer = null;
  }

  /**
   * Every frame we send carries, in its arg field, 0x1000 plus the body bytes received on that
   * channel so far. The device paces its notifications by it: unacknowledged past ~4 KB, it goes
   * silent on the status channel until its power is pulled (TonePush PROTOCOL.md).
   */
  #ack(src) { return (ACK_BASE + (this.t.rx[src] ?? 0)) >>> 0; }

  #nextSeq(src) { const v = this.seq[src] ?? 0; this.seq[src] = (v + 1) & 0xff; return v; }
  #bumpTxn() { this.txn = (this.txn + 1) & 0xffff; return this.txn; }

  /** Run one operation at a time; keepalives and user actions never interleave on the wire. */
  #exclusive(fn) {
    const run = this.busy.then(fn, fn);
    this.busy = run.catch(() => {});
    return run;
  }

  async #channelRequest([src, dst], cmd, body, accept) {
    const frame = { src, dst, seq: this.#nextSeq(src), cmd, arg: this.#ack(src), body };
    const reply = await this.t.request(frame, { accept });
    this.acked[src] = frame.arg;
    return reply;
  }

  #txnRequest(cmd, body, txn) {
    return this.#channelRequest(CHANNEL.EDIT, cmd, body, (f) => replyTxn(f.body) === txn);
  }

  /** Bring up the three channels. Returns the model string the pedal reports (e.g. "P36Main"). */
  handshake() {
    return this.#exclusive(async () => {
      await this.t.drainWire(120, 64);
      this.t.rx = {};
      let model = null;
      for (const f of handshakeFrames()) {
        const reply = await this.t.request(f);
        const s = asciiRun(reply.body);
        if (!model && s && /^P\d\d/.test(s)) model = s;
      }
      this.seq = { ...AFTER_HANDSHAKE.seq };
      for (const [src, arg] of Object.entries(AFTER_HANDSHAKE.arg)) {
        if (this.#ack(+src) !== arg) this.log(`note: channel ${(+src).toString(16)} ack ${this.#ack(+src).toString(16)}, HX Edit's capture has ${arg.toString(16)}`);
      }
      return model;
    });
  }

  /**
   * HX Edit beats every channel continuously; without it the pedal stops answering on the edit
   * channel after a few seconds idle. Call once after the handshake when holding the session open.
   */
  startKeepalive(intervalMs = 250) {
    this.stopKeepalive();
    this.keepaliveTimer = setInterval(() => {
      if (this.closed) return;
      this.#exclusive(async () => {
        await this.t.drainWire(15, 64);
        for (const [src, dst] of [CHANNEL.STATUS, CHANNEL.EDIT, CHANNEL.PRIMARY]) {
          await this.t.send({ src, dst, seq: this.#nextSeq(src), cmd: CMD.IDLE, arg: this.#ack(src), body: new Uint8Array() });
        }
        // The status channel only counts explicit ACK frames (cmd 0x08), not a keepalive's header.
        const [src, dst] = CHANNEL.STATUS;
        if (this.acked[src] !== this.#ack(src)) {
          const arg = this.#ack(src);
          await this.t.send({ src, dst, seq: this.#nextSeq(src), cmd: CMD.CHUNK, arg, body: new Uint8Array() });
          this.acked[src] = arg;
        }
      }).catch((e) => this.log(`keepalive failed: ${e.message}`));
    }, intervalMs);
  }

  stopKeepalive() {
    if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    this.keepaliveTimer = null;
  }

  async #retry(what, fn) {
    let lastErr;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await fn();
      } catch (e) {
        lastErr = e;
        this.log(`${what} attempt ${attempt} failed: ${e.message}`);
        await sleep(200);
      }
    }
    throw lastErr;
  }

  /** Read the preset names of setlist `bank` (the Stomp XL has only bank 0). Read-only. */
  listPresets(bank = 0) {
    return this.#exclusive(() => this.#retry('preset list', async () =>
      parsePresetList(await this.#browseStream(presetsStream, [bank], 'list'))));
  }

  /**
   * Read the preset stored in `slot` without selecting it (op 4): the pedal keeps playing whatever
   * it is on. Returns { slot, empty: true } for a slot with nothing stored, else { slot, stream, preset }.
   */
  readPreset(slot, bank = 0) {
    return this.#exclusive(() => this.#retry(`preset ${slot}`, async () => {
      const stream = await this.#browseStream(readPresetAt, [bank, slot], `preset ${slot}`);
      if (isEmptySlotReply(stream)) return { slot, empty: true };
      const { preset } = parsePresetDoc(stream);
      return { slot, empty: false, stream, preset };
    }));
  }

  /** Browse prologue (op 254, op 0), then one streamed request, reassembled to its declared length. */
  async #browseStream(build, args, what) {
    await this.t.drainWire(30, 128);
    let txn = this.#bumpTxn();
    await this.#txnRequest(CMD.OPEN, browseOpen(txn), txn);
    txn = this.#bumpTxn();
    await this.#txnRequest(CMD.OPEN, presetsOpen(txn), txn);
    txn = this.#bumpTxn();
    const first = await this.#txnRequest(CMD.STREAM, build(txn, ...args), txn);
    if (isEmptySlotReply(first.body)) { this.t.queue.length = 0; return first.body; }

    const parts = [first.body];
    let have = first.body.length;
    const full = first.body.length;
    const target = declaredStreamLen(first.body);
    this.log(`${what}: chunk #0 ${full}B, declared total ${target ?? 'unknown'}B`);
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
      throw new Error(`${what} stream was ${have} bytes, the pedal declared ${target}`);
    }
    return payload;
  }

  /** Close every channel the way HX Edit does, so the pedal's panel is not left locked. */
  close() {
    this.stopKeepalive();
    return this.#exclusive(async () => {
      if (this.closed) return;
      this.closed = true;
      for (const [src, dst] of [CHANNEL.STATUS, CHANNEL.EDIT, CHANNEL.PRIMARY]) {
        const frame = { src, dst, seq: this.#nextSeq(src), cmd: CMD.HANDSHAKE, arg: this.#ack(src), body: new Uint8Array() };
        try {
          await this.t.request(frame, { timeout: CLOSE_ACK_WAIT });
        } catch {
          // the primary channel often never acks; that is fine
        }
      }
      this.t.queue.length = 0;
      await sleep(150);
    });
  }
}
