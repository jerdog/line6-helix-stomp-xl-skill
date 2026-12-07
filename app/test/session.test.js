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
