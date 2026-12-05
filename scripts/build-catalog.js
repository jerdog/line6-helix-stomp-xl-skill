#!/usr/bin/env node
// Builds references/model-catalog.json from per-model block exports.
//
// Source: the blocks/<Category>/<ModelId>.json files in
// https://github.com/sensorium/phelix (GPL-3.0), which were exported from HX Edit.
// Only facts are kept: model id, category, block @type, and each parameter's
// default value and min/max range.
//
// Usage: node scripts/build-catalog.js <path-to-phelix/blocks> [out.json]
'use strict';
const fs = require('fs');
const path = require('path');

const src = process.argv[2];
const out = process.argv[3] || path.join(__dirname, '..', 'references', 'model-catalog.json');
if (!src) {
  console.error('usage: node scripts/build-catalog.js <phelix/blocks dir> [out.json]');
  process.exit(1);
}

// Folder name in the source -> category name used by the generator.
const CATEGORY = {
  Amp: 'amp', Cab: 'cab', Delay: 'delay', Distort: 'distortion', Dynamics: 'dynamics',
  EQ: 'eq', Filter: 'filter', Mod: 'modulation', PitchSynth: 'pitch_synth',
  Reverb: 'reverb', Split: 'split', VolPan: 'volume_pan', Wah: 'wah',
};
// Block @type by category, from observed presets. Amp is 1 when the cab is its
// own block (the generator always does this); 3 means amp+cab in one block.
const TYPE = { amp: 1, cab: 2, delay: 7, reverb: 7 };

const round = (v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v);
const models = {};
for (const dir of fs.readdirSync(src).sort()) {
  const folder = path.join(src, dir);
  if (!fs.statSync(folder).isDirectory()) continue;
  for (const file of fs.readdirSync(folder).sort()) {
    if (!file.endsWith('.json')) continue;
    const data = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
    const d = data.Defaults || {};
    const id = d['@model'] || file.replace(/\.json$/, '');
    // A cab file was filed under Amp in the source; trust the id prefix.
    let category = CATEGORY[dir] || dir.toLowerCase();
    if (id.startsWith('HD2_CabMicIr_') || id.startsWith('HD2_Cab')) category = 'cab';
    if (category === 'split') continue; // split/join are written by the generator itself
    const ranges = data.Controller_Dict || {};
    const params = {};
    for (const [k, v] of Object.entries(d)) {
      if (k.startsWith('@')) continue;
      const r = ranges[k];
      params[k] = r && typeof r['@min'] === 'number'
        ? [round(v), round(r['@min']), round(r['@max'])]
        : [round(v)];
    }
    const entry = { category, type: TYPE[category] ?? 0, params };
    if ('@stereo' in d) entry.stereo = d['@stereo'];
    if ('@trails' in d) entry.trails = d['@trails'];
    models[id] = entry;
  }
}
// Models seen in real HX Stomp XL exports but missing from the source above.
// Legacy (pre-3.50) cab: mic is the block attribute @mic, not a parameter.
models.HD2_Cab4X12CaliV30 = models.HD2_Cab4X12CaliV30 || {
  category: 'cab', type: 2, legacy: true,
  params: { Distance: [3, 1, 12], EarlyReflections: [0, 0, 1], HighCut: [8000, 500, 20100], Level: [0, -60, 6], LowCut: [80, 19.9, 500] },
};
// Mono FX Loop block, seen in HX Stomp exports (firmware 3.80). Send and
// Return are trims in dB. Used for the four-cable method with a real amp.
models.HD2_FXLoopMono1 = models.HD2_FXLoopMono1 || {
  category: 'send_return', type: 7, trails: false,
  params: { Send: [0, -60, 12], Return: [0, -60, 12], Mix: [1, 0, 1] },
};
const sorted = Object.fromEntries(Object.entries(models).sort(([a], [b]) => a.localeCompare(b)));
const doc = {
  _about: 'Helix model ids with parameter defaults and ranges. params: name -> [default, min, max] or [default] for switches/enums. Built by scripts/build-catalog.js from HX Edit block exports published in github.com/sensorium/phelix (GPL-3.0). Not every model is listed, and a model newer than the unit firmware will not load.',
  models: sorted,
};
fs.writeFileSync(out, JSON.stringify(doc, null, 0).replace(/\},"/g, '},\n"') + '\n');
console.log(`wrote ${Object.keys(sorted).length} models to ${out}`);
