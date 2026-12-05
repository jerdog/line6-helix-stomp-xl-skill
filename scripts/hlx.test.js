'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { build, inspect, encodeFirmware, decodeFirmware } = require('./hlx');

const root = path.join(__dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

test('firmware encoding matches observed exports', () => {
  assert.strictEqual(encodeFirmware('3.15'), 51707904); // HX Stomp XL sample
  assert.strictEqual(encodeFirmware('3.80'), 58720256); // Helix Floor export
  assert.strictEqual(decodeFirmware(58720256), '3.80');
});

test('rebuilds the CustomTone sample from a spec', () => {
  const original = read('patches/OffspringGoneAwa.hlx');
  const { preset } = build(read('examples/offspring-gone-away.spec.json'));
  // Everything except bookkeeping (author, dates, cursor, CustomTone id) must match.
  const strip = (p) => {
    const c = JSON.parse(JSON.stringify(p));
    c.data.meta = {};
    const g = c.data.tone.global;
    delete g['@cursor_group']; delete g['@cursor_position'];
    delete c.data.tone.dsp0.block4['@favorite'];
    for (let s = 0; s < 4; s++) delete c.data.tone[`snapshot${s}`]['@custom_name'];
    return c;
  };
  assert.deepStrictEqual(strip(preset), strip(original));
});

test('example spec builds and inspects', () => {
  const { preset } = build(read('examples/punk-rhythm.spec.json'));
  assert.strictEqual(preset.data.device, 2162699);
  assert.strictEqual(preset.data.tone.controller.dsp0.block4.Gain['@controller'], 12);
  assert.strictEqual(preset.data.tone.snapshot2.controllers.dsp0.block4.Gain['@value'], 3);
  assert.strictEqual(preset.data.tone.snapshot3.blocks.dsp0.block1, false);
  assert.match(inspect(preset), /snapshot 4 "Clean"/);
});

test('rejects specs the unit cannot load', () => {
  const nine = { blocks: Array(9).fill({ model: 'HD2_VolPanGain' }) };
  assert.throws(() => build(nine), /allows 8 per preset/);
  assert.throws(() => build({ blocks: [{ model: 'HD2_NotAModel' }] }), /unknown model/);
  assert.throws(() => build({ blocks: [{ model: 'HD2_DistScream808', params: { Drive: 0.5 } }] }), /no parameter "Drive"/);
  assert.throws(() => build({ blocks: [{ model: 'HD2_DistScream808', params: { Gain: 6 } }] }), /divide a 0-10 knob by 10/);
  assert.throws(() => build({ name: 'A name that is far too long' }), /limit is 16/);
  assert.throws(() => build({ snapshots: [{}, {}, {}, {}, {}] }), /limit is 4/);
});
