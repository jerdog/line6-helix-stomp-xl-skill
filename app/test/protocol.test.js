import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, mapOf } from '../src/msgpack.js';
import { listStream } from './fixtures.js';
import {
  encodeFrame, decodeFrames, browseOpen, presetsOpen, presetsStream, replyTxn,
  declaredStreamLen, classifyChunk, parsePresetList, slotLabel, handshakeFrames, asciiRun,
} from '../src/protocol.js';

const hx = (s) => Uint8Array.from(s.replace(/[^0-9a-f]/gi, '').match(/../g).map((b) => parseInt(b, 16)));

// Real frames captured from HX Edit (fretwire crates/fretwire-protocol/tests/real_frames.rs).
const REAL = [
  '080000180210f003005200109c1b0000',
  '080000188010ed0300620010d9230000',
  '1d0000188010ed0300640004d9230000010006000d0000008366cd043a641465826b006c13000000',
  '190000188010ed030067000c1a24000001000600090000008366cd043c641665c0000000',
  '080000188010ed03006800081a250000',
];

test('frames round-trip byte-exact against HX Edit captures', () => {
  for (const s of REAL) {
    const raw = hx(s);
    const [f] = decodeFrames(raw);
    assert.deepEqual(encodeFrame(f), raw, s);
  }
});

test('decodes real frame fields', () => {
  const [f] = decodeFrames(hx(REAL[2]));
  assert.equal(f.magic, 0x18);
  assert.equal(f.src, 0x1080);
  assert.equal(f.dst, 0x03ed);
  assert.equal(f.seq, 0x64);
  assert.equal(f.cmd, 0x04);
  assert.equal(f.arg, 0x23d9);
  assert.deepEqual([...f.body.slice(0, 4)], [1, 0, 6, 0]);
});

test('decodes several frames packed in one transfer', () => {
  const buf = new Uint8Array([...hx(REAL[0]), ...hx(REAL[2]), ...hx(REAL[4])]);
  assert.equal(decodeFrames(buf).length, 3);
});

test('msgpack bodies match fretwire / HX Edit bytes', () => {
  const body = (tlv) => [...tlv.slice(8)];
  assert.deepEqual(body(browseOpen(0x03e8)), [0x83, 0x66, 0xcd, 0x03, 0xe8, 0x64, 0xcc, 0xfe, 0x65, 0x80]);
  assert.deepEqual(body(presetsOpen(0x03e9)), [0x83, 0x66, 0xcd, 0x03, 0xe9, 0x64, 0x00, 0x65, 0xc0]);
  assert.deepEqual(body(presetsStream(0x03ea, 0)), [0x83, 0x66, 0xcd, 0x03, 0xea, 0x64, 0x01, 0x65, 0x82, 0x6b, 0x00, 0x65, 0x02]);
  // select-preset body from the capture decodes and re-encodes identically
  const sel = hx('8366cd043a641465826b006c13');
  assert.deepEqual(encode(decode(sel).value), sel);
  // TLV header: marker 1, type 2, little-endian length
  assert.deepEqual([...browseOpen(1).slice(0, 8)], [1, 0, 2, 0, 8, 0, 0, 0]);
});

test('handshake matches fretwire device_handshake bytes', () => {
  const frames = handshakeFrames().map(encodeFrame);
  assert.equal(frames.length, 10);
  assert.deepEqual([...frames[0]], [...hx('0c000028 0110 ef03 00 00 00 02 00010021 00100000')]);
  // identity query on primary: op 5, value [5]
  assert.deepEqual([...frames[1]], [...hx('11000018 0110 ef03 00 02 00 04 00100000 01000500 01000000 05 000000')]);
});

test('replyTxn reads key 102 from the reply envelope', () => {
  assert.equal(replyTxn(hx('0000020009000000 8366cd043c641665c0')), 0x043c);
  assert.equal(replyTxn(hx('8366056400')), 5);
  assert.equal(replyTxn(hx('8366cc8064')), 0x80);
  assert.equal(replyTxn(new Uint8Array()), null);
});

test('declared stream length and chunk classification', () => {
  assert.equal(declaredStreamLen(hx('00000100bb0c0000')), 0x0cbb + 8);
  assert.equal(declaredStreamLen(hx('0000')), null);
  assert.equal(classifyChunk(0, 256, 512, 3267), 'skip');
  assert.equal(classifyChunk(100, 256, 512, 3267), 'keep');
  assert.equal(classifyChunk(195, 256, 3072, 3267), 'last');
  assert.equal(classifyChunk(100, 256, 512, null), 'last');
});

test('parses a preset list stream, numbering slots by position', () => {
  const names = Array.from({ length: 128 }, (_, i) => (i === 119 ? 'Punk Rhythm 4CM' : `Preset ${i}`));
  const rows = parsePresetList(listStream(names));
  assert.equal(rows.length, 128);
  assert.deepEqual(rows[119], { slot: 119, name: 'Punk Rhythm 4CM' });
  assert.equal(slotLabel(119), '30D');
  assert.equal(slotLabel(0), '01A');
  assert.equal(slotLabel(127), '32D');
});

test('reports a refusal instead of a parse error', () => {
  const env = encode(mapOf([102, 3], [103, 255], [104, mapOf([111, -3])]));
  const s = new Uint8Array(8 + env.length);
  s.set(env, 8);
  assert.throws(() => parsePresetList(s), /refused.*-3/);
});

test('asciiRun finds the model string', () => {
  assert.equal(asciiRun(hx('00000500 07000000 00 50 33 36 4d 61 69 6e 00')), 'P36Main');
});

import fs from 'node:fs';
import { parsePresetDoc, summarizePreset, isEmptySlotReply, readPresetAt } from '../src/protocol.js';
const capture = (n) => new Uint8Array(fs.readFileSync(new URL(`./captures/${n}.msgpack.bin`, import.meta.url)));

test('parses an HX Stomp XL preset document captured from a real pedal', () => {
  const { preset, headerLength } = parsePresetDoc(capture('xl_assign_midi_and_snapshots'));
  assert.equal(headerLength, 48);
  const s = summarizePreset(preset);
  assert.equal(s.model, 'P36');
  assert.equal(s.tempo, 120);
  assert.equal(s.snapshots.length, 4);
  assert.deepEqual(s.blocks.map((b) => b.modelIndex), [340, 302, 101, 525]);
});

test('recognises the empty-slot answer', () => {
  assert.equal(isEmptySlotReply(capture('empty_slot_reply')), true);
  assert.equal(isEmptySlotReply(capture('xl_no_assignments')), false);
  assert.throws(() => parsePresetDoc(capture('empty_slot_reply')), /could not find/);
});

test('read-in-place body matches the op 4 shape', () => {
  assert.deepEqual([...readPresetAt(0x10, 0, 119).slice(8)], [0x83, 0x66, 0x10, 0x64, 0x04, 0x65, 0x83, 0x6b, 0x00, 0x6c, 0x77, 0x65, 0x02]);
});
