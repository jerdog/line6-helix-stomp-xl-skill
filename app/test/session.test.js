// End-to-end test of the session against a simulated pedal that behaves like the real one
// (frame packing, interleaved keepalives, empty credit frames, txn-echoing replies).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Transport, Session } from '../src/session.js';
import { CHANNEL } from '../src/protocol.js';
import { FakePedal } from './fake-pedal.js';

const names = Array.from({ length: 128 }, (_, i) => (i === 119 ? 'Punk Rhythm 4CM' : i > 119 ? `Song ${i}` : 'New Preset'));

test('connect, list 128 presets, and close cleanly against a simulated Stomp XL', async () => {
  const pedal = new FakePedal(names);
  const logs = [];
  const t = new Transport(pedal.io(), (m) => logs.push(m));
  const s = new Session(t, (m) => logs.push(m));
  assert.equal(await s.handshake(), 'P36Main');
  const rows = await s.listPresets(0);
  assert.equal(rows.length, 128);
  assert.equal(rows[119].name, 'Punk Rhythm 4CM');
  assert.equal(rows[127].name, 'Song 127');
  await s.close();
  // the first close is HX Edit's identity-probe teardown inside the handshake
  assert.deepEqual(pedal.closed, [CHANNEL.PRIMARY[0], CHANNEL.STATUS[0], CHANNEL.EDIT[0], CHANNEL.PRIMARY[0]]);
  assert.deepEqual(pedal.ops, [254, 0, 1], 'only the read-only browse ops were sent');
  await t.stop();
  pedal.kill();
});

test('works without keepalives or credit frames too', async () => {
  const pedal = new FakePedal(names.slice(0, 5), { creditMidStream: false, keepalives: false });
  const t = new Transport(pedal.io());
  const s = new Session(t);
  await s.handshake();
  const rows = await s.listPresets(0);
  assert.deepEqual(rows.map((r) => r.name), names.slice(0, 5));
  await s.close();
  await t.stop();
  pedal.kill();
});

test('a dead device surfaces an error instead of hanging', async () => {
  const pedal = new FakePedal(names);
  const t = new Transport(pedal.io());
  const s = new Session(t);
  pedal.kill();
  await assert.rejects(() => s.handshake(), /device closed|transport closed/);
});

test('reads stored presets in place and reports empty slots', async () => {
  const fs = await import('node:fs');
  const cap = (n) => new Uint8Array(fs.readFileSync(new URL(`./captures/${n}.msgpack.bin`, import.meta.url)));
  const docs = { 0: cap('xl_assign_midi_and_snapshots'), 119: cap('xl_no_assignments') };
  const pedal = new FakePedal(names, { docs });
  const t = new Transport(pedal.io());
  const s = new Session(t);
  await s.handshake();
  const a = await s.readPreset(0);
  assert.equal(a.empty, false);
  assert.equal(a.preset.get(7).get(36), 'P36\0');
  assert.deepEqual(await s.readPreset(5), { slot: 5, empty: true });
  const b = await s.readPreset(119);
  assert.equal(b.preset.get(0).get(22).length, 20);
  await s.close();
  assert.deepEqual(pedal.ops, [254, 0, 4, 254, 0, 4, 254, 0, 4], 'only browse + read-in-place ops');
  await t.stop();
  pedal.kill();
});

test('keepalive beats do not interleave with a read', async () => {
  const fs = await import('node:fs');
  const doc = new Uint8Array(fs.readFileSync(new URL('./captures/xl_no_assignments.msgpack.bin', import.meta.url)));
  const pedal = new FakePedal(names, { docs: { 3: doc } });
  const t = new Transport(pedal.io());
  const s = new Session(t);
  await s.handshake();
  s.startKeepalive(5);
  await new Promise((r) => setTimeout(r, 30));
  const [r1, list, r2] = await Promise.all([s.readPreset(3), s.listPresets(), s.readPreset(3)]);
  assert.equal(r1.empty, false);
  assert.equal(list.length, 128);
  assert.equal(r2.empty, false);
  assert.ok(pedal.beats >= 3, 'keepalive frames reached the pedal');
  await s.close();
  await t.stop();
  pedal.kill();
});

test('acknowledges status-channel notifications so the pedal keeps sending them', async () => {
  const pedal = new FakePedal(names);
  const t = new Transport(pedal.io());
  const s = new Session(t);
  await s.handshake();
  s.startKeepalive(5);
  for (let i = 0; i < 3; i++) pedal.notify(new Uint8Array(21).fill(i + 1));
  await new Promise((r) => setTimeout(r, 60));
  // status identity reply is 9 bytes (fake: 15 incl. "P36"), plus 3 x 21 of notifications
  const expected = 0x1000 + t.rx[CHANNEL.STATUS[0]];
  assert.equal(t.rx[CHANNEL.STATUS[0]] >= 63, true);
  assert.equal(pedal.statusAcks.at(-1), expected, 'latest ACK covers every byte received');
  const n = pedal.statusAcks.length;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(pedal.statusAcks.length, n, 'no repeat ACK when nothing new arrived');
  await s.close();
  await t.stop();
  pedal.kill();
});
