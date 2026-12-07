'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { decode, encode, pack, fromHlx, toHlx, writeJson, crc32, parseSlot, SLOTS } = require('./hls');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('writer reproduces an entry from a real HX Edit 3.82 setlist export byte for byte', () => {
  // A preset exactly as HX Edit wrote it inside the unpacked setlist, at its indent.
  const text = read('examples/gotta-get-away.hx-edit-3.80-setlist-entry.txt');
  const entry = JSON.parse(text);
  assert.strictEqual(writeJson(entry, '    '), text);
});

test('number formatting follows printf %.17g', () => {
  assert.strictEqual(writeJson(0.622), '0.622');
  assert.strictEqual(writeJson(2.002716064453125e-05), '2.002716064453125e-05'); // seen in an export
  assert.strictEqual(writeJson(Math.fround(0.622)), '0.62199997901916504');
  assert.strictEqual(writeJson(120.49185180664062), '120.49185180664062'); // half-even tie
  assert.strictEqual(writeJson(5e-5), '5.0000000000000002e-05');
  assert.strictEqual(writeJson(160), '160');
  assert.strictEqual(writeJson(-48), '-48');
  assert.strictEqual(writeJson(0.5), '0.5');
  assert.strictEqual(writeJson({ a: {}, b: 'x/y' }), '{\n  "a" : {\n\n  },\n  "b" : "x\\/y"\n}');
});

test('crc32 matches zlib', () => {
  const b = Buffer.from('123456789');
  assert.strictEqual(crc32(b), 0xcbf43926);
});

test('slot labels', () => {
  assert.strictEqual(parseSlot('1'), 0);
  assert.strictEqual(parseSlot('1A'), 0);
  assert.strictEqual(parseSlot('30D'), 119);
  assert.strictEqual(parseSlot('128'), 127);
  assert.throws(() => parseSlot('33A'));
});

test('.hlx <-> setlist entry conversion keeps the tone', () => {
  const hlx = JSON.parse(read('examples/punk-rhythm-4cm.hlx'));
  const entry = fromHlx(hlx);
  assert.deepStrictEqual(Object.keys(entry), ['meta', 'device', 'tone', 'device_version']);
  assert.deepStrictEqual(entry.meta, { name: 'Punk Rhythm 4CM', build_sha: '' });
  assert.deepStrictEqual(entry.tone, hlx.data.tone);
  const back = toHlx(entry);
  assert.strictEqual(back.schema, 'L6Preset');
  assert.deepStrictEqual(back.data.tone, hlx.data.tone);
  assert.throws(() => fromHlx({ data: { ...hlx.data, device: 2162692 } }), /not the HX Stomp XL/);
});

test('pack writes a 128-preset setlist that decodes and checks out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hls-'));
  const manifest = {
    name: 'Gig',
    startSlot: '2A',
    presets: [path.join(root, 'examples/punk-rhythm-4cm.hlx'), path.join(root, 'examples/punk-rhythm.spec.json'), null],
  };
  const text = pack(manifest, dir, { now: 0 });
  const header = JSON.parse(text);
  assert.strictEqual(header.schema, 'L6Setlist');
  assert.strictEqual(header.version, 2);
  assert.strictEqual(header.meta.device, 2162699);
  const raw = zlib.inflateSync(Buffer.from(header.encoded_data, 'base64'));
  assert.strictEqual(raw.length, header.compression.decompressed_size);
  const { setlist } = decode(text);
  assert.strictEqual(setlist.meta.name, 'Gig');
  assert.strictEqual(setlist.presets.length, SLOTS);
  assert.strictEqual(setlist.presets[3].meta.name, 'New Preset');
  assert.strictEqual(setlist.presets[4].meta.name, 'Punk Rhythm 4CM');
  assert.strictEqual(setlist.presets[5].meta.name, 'Punk Rhythm');
  assert.strictEqual(setlist.presets[6].meta.name, 'New Preset');
  // Re-encoding the decoded setlist gives the same unpacked JSON.
  assert.strictEqual(decode(encode(setlist, { now: 0 })).raw.toString(), decode(text).raw.toString());
});

test('pack refuses bad input', () => {
  assert.throws(() => pack({ presets: { '0': null } }), /bad slot|outside/);
  assert.throws(() => pack({ startSlot: '32D', presets: [null, null] }), /past slot/);
  assert.throws(() => pack({ presets: { '1': null, '1A': null } }), /twice/);
});
