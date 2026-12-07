import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePresetDoc } from '../src/protocol.js';
import { fromBase64 } from '../src/backup.js';
import { toHlx, layoutOf, hlxFileName, XL_DEVICE_ID } from '../src/hlx.js';

const table = JSON.parse(readFileSync(new URL('../data/helix-models.json', import.meta.url)));
const { pairs } = JSON.parse(readFileSync(new URL('./captures/hlx-pairs.json', import.meta.url)));

// HX Edit's editor state (cursor, the pedal's toe switch) is not in the preset.
const EDITOR_STATE = /^tone\.global\.@(cursor_\w+|pedalstate)$/;
// Values the pedal does not send are written at HX Edit's defaults, which HX
// Edit itself stores rounded through float32; allow for that.
const near = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));

function differences(mine, theirs, path = 'tone', out = []) {
  if (EDITOR_STATE.test(path)) return out;
  if (mine && theirs && typeof mine === 'object' && typeof theirs === 'object') {
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      if (!(k in mine)) out.push(`${path}.${k} missing`);
      else if (!(k in theirs)) out.push(`${path}.${k} extra`);
      else differences(mine[k], theirs[k], `${path}.${k}`, out);
    }
  } else if (mine !== theirs && !near(mine, theirs)) out.push(`${path}: ${JSON.stringify(mine)} vs HX Edit ${JSON.stringify(theirs)}`);
  return out;
}

for (const p of pairs) {
  test(`${p.label} ${p.name} converts to the tone HX Edit exports`, () => {
    const { preset } = parsePresetDoc(fromBase64(p.stream));
    const { hlx, warnings } = toHlx(preset, table, { name: p.name, modified: 0, deviceVersion: 0x03800000 });
    assert.deepEqual(warnings, []);
    assert.deepEqual(differences(hlx.data.tone, p.hxEditTone), []);
    assert.equal(hlx.data.device, XL_DEVICE_ID);
    assert.equal(hlx.data.device_version, 0x03800000);
    assert.equal(hlx.data.meta.name, p.name);
    assert.equal(hlx.schema, 'L6Preset');
  });
}

test('an unknown model is reported, not dropped silently', () => {
  const { preset } = parsePresetDoc(fromBase64(pairs[0].stream));
  const { warnings } = toHlx(preset, { models: table.models.slice(0, 50), hidden: {} }, {});
  assert.ok(warnings.some((w) => /not in the model table/.test(w)));
});

test('layout puts blocks after the split on the lower path, numbered from the split', () => {
  const { preset } = parsePresetDoc(fromBase64(pairs[0].stream));
  const slots = preset.get(0).get(22);
  const l = layoutOf(slots);
  assert.equal(l.divides, true);
  assert.deepEqual(l.position(14), { path: 1, position: 3 });
  assert.deepEqual(l.position(5), { path: 0, position: 4 });
});

test('file names keep the slot and drop characters phones and HX Edit reject', () => {
  assert.equal(hlxFileName('FX:Stereo Swirl', '01A'), '01A FX_Stereo Swirl.hlx');
  assert.equal(hlxFileName('', null), 'preset.hlx');
});
