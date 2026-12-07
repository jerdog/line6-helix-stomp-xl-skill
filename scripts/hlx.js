#!/usr/bin/env node
// HX Stomp XL preset (.hlx) tool: build a preset from a short spec, inspect an
// existing preset, and look up model ids. No dependencies; Node 18+.
//
//   node scripts/hlx.js build <spec.json> [-o out.hlx]
//   node scripts/hlx.js inspect <preset.hlx>
//   node scripts/hlx.js models [category] [text]
//
// The file format is documented in references/hlx-format.md and the spec
// format in references/hlx-generator.md.
'use strict';
const fs = require('fs');
const path = require('path');

const CATALOG_PATH = path.join(__dirname, '..', 'references', 'model-catalog.json');

// Facts observed in HX Stomp XL exports (see references/hlx-format.md).
const DEVICES = {
  'hx-stomp-xl': { id: 2162699, maxBlocks: 8, maxSnapshots: 4, snapshotController: 12 },
};
const DEFAULT_FIRMWARE = '3.80';
const MAX_SNAPSHOT_PARAMS = 64;
const MAX_NAME = 16;

let catalogCache;
function catalog() {
  if (!catalogCache) catalogCache = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')).models;
  return catalogCache;
}

// "3.80" -> 0x03800000. Line 6 writes each version part as two hex digits that
// read like the decimal version (3.15 -> 0x03150000, 3.80 -> 0x03800000).
function encodeFirmware(v) {
  const m = /^(\d+)\.(\d{1,2})(?:\.(\d{1,2}))?$/.exec(String(v));
  if (!m) throw new Error(`firmware must look like "3.80", got ${v}`);
  const two = (s) => parseInt((s || '0').padStart(2, '0'), 16);
  return ((parseInt(m[1], 16) << 24) | (two(m[2]) << 16) | (two(m[3]) << 8)) >>> 0;
}
function decodeFirmware(n) {
  const h = n.toString(16).padStart(8, '0');
  return `${parseInt(h.slice(0, 2), 16)}.${h.slice(2, 4)}${h.slice(4, 6) !== '00' ? '.' + h.slice(4, 6) : ''}`;
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  }
  return v;
}

function checkValue(model, name, value, range, errors) {
  if (!range) return;
  const [def, min, max] = range;
  if (typeof def === 'boolean' && typeof value !== 'boolean') {
    errors.push(`${model}.${name}: expected true/false, got ${JSON.stringify(value)}`);
  } else if (typeof def === 'number' && typeof value !== 'number') {
    errors.push(`${model}.${name}: expected a number, got ${JSON.stringify(value)}`);
  } else if (typeof min === 'number' && (value < min - 1e-6 || value > max + 1e-6)) {
    errors.push(`${model}.${name}: ${value} is outside ${min}..${max}` +
      (min === 0 && max === 1 && value > 1 ? ' (knobs are 0-1: divide a 0-10 knob by 10, a percent by 100)' : ''));
  }
}

// Build a preset object from a spec. Returns { preset, warnings }; throws with
// every problem found if the spec is invalid.
function build(spec, opts = {}) {
  const errors = [];
  const warnings = [];
  const deviceKey = spec.device || 'hx-stomp-xl';
  const device = DEVICES[deviceKey];
  if (!device) throw new Error(`unknown device "${deviceKey}"; supported: ${Object.keys(DEVICES).join(', ')}`);
  const models = catalog();
  const firmware = encodeFirmware(spec.firmware || DEFAULT_FIRMWARE);
  // Fields HX Edit adds on 3.80 exports but not on 3.15 ones.
  const newer = firmware >= encodeFirmware('3.80');

  const name = String(spec.name || 'New Preset');
  if (name.length > MAX_NAME) errors.push(`name "${name}" is ${name.length} characters; the limit is ${MAX_NAME}`);

  const blocks = spec.blocks || [];
  if (blocks.length > device.maxBlocks) errors.push(`${blocks.length} blocks; the HX Stomp XL allows ${device.maxBlocks} per preset`);

  const snaps = (spec.snapshots && spec.snapshots.length ? spec.snapshots : [{ name: '' }]);
  if (snaps.length > device.maxSnapshots) errors.push(`${snaps.length} snapshots; the limit is ${device.maxSnapshots}`);
  const nSnap = Math.min(snaps.length, device.maxSnapshots);
  const current = spec.currentSnapshot || 0;
  if (current >= nSnap) errors.push(`currentSnapshot ${current} does not exist`);

  const dsp0 = {};
  const controller = {};
  const footswitch = {};
  const snapBlocks = Array.from({ length: device.maxSnapshots }, () => ({}));
  const snapCtl = Array.from({ length: device.maxSnapshots }, () => ({}));
  let snapParamCount = 0;

  blocks.forEach((b, i) => {
    const key = `block${i}`;
    const entry = models[b.model];
    if (!entry) {
      if (b.allowUnknownModel) warnings.push(`${b.model} is not in the catalog; written as given`);
      else { errors.push(`unknown model "${b.model}" (block ${i}). Use "node scripts/hlx.js models" to search`); return; }
    }
    const catParams = entry ? entry.params : {};
    const block = {
      '@model': b.model,
      '@position': i,
      '@path': 0,
      '@type': b.type ?? (entry ? entry.type : 0),
      '@no_snapshot_bypass': false,
    };
    if (entry && entry.category === 'amp') block['@bypassvolume'] = 1;
    if (entry && 'stereo' in entry) block['@stereo'] = b.stereo ?? entry.stereo;
    if (entry && 'trails' in entry) block['@trails'] = b.trails ?? entry.trails;
    for (const [k, v] of Object.entries(b.attrs || {})) block[k.startsWith('@') ? k : '@' + k] = v;

    for (const [p, r] of Object.entries(catParams)) block[p] = r[0];
    for (const [p, v] of Object.entries(b.params || {})) {
      if (entry && !(p in catParams)) { errors.push(`${b.model} has no parameter "${p}". Known: ${Object.keys(catParams).join(', ')}`); continue; }
      checkValue(b.model, p, v, catParams[p], errors);
      block[p] = v;
    }

    // Bypass state per snapshot: `on` is a boolean or an array, one per snapshot.
    const on = Array.isArray(b.on) ? b.on : Array(nSnap).fill(b.on ?? true);
    if (on.length !== nSnap) errors.push(`${b.model}: "on" has ${on.length} entries for ${nSnap} snapshots`);
    for (let s = 0; s < nSnap; s++) snapBlocks[s][key] = Boolean(on[s] ?? on[0]);
    block['@enabled'] = Boolean(on[current] ?? on[0]);

    // Snapshot-controlled parameters: { Param: [s1, s2, s3, s4] }.
    for (const [p, values] of Object.entries(b.snapshotParams || {})) {
      if (entry && !(p in catParams)) { errors.push(`${b.model} has no parameter "${p}"`); continue; }
      if (!Array.isArray(values) || values.length !== nSnap) { errors.push(`${b.model}.${p}: snapshotParams needs ${nSnap} values`); continue; }
      const range = catParams[p];
      values.forEach((v) => checkValue(b.model, p, v, range, errors));
      const isNum = typeof values[0] === 'number';
      controller[key] = controller[key] || {};
      controller[key][p] = {
        '@controller': device.snapshotController,
        '@min': range && typeof range[1] === 'number' ? range[1] : (isNum ? 0 : false),
        '@max': range && typeof range[2] === 'number' ? range[2] : (isNum ? 1 : true),
        ...(newer ? { '@snapshot_disable': false } : {}),
      };
      for (let s = 0; s < nSnap; s++) {
        snapCtl[s][key] = snapCtl[s][key] || {};
        snapCtl[s][key][p] = { '@fs_enabled': false, '@value': values[s] };
      }
      block[p] = values[current];
      snapParamCount++;
    }
    // Fixed hardware controller assignments: { Param: controllerNumber }.
    // Verified from HX Edit export: Wah "Pedal" -> EXP Pedal 2 is controller 2.
    for (const [p, ctlNum] of Object.entries(b.controllerAssign || {})) {
      if (entry && !(p in catParams)) { errors.push(`${b.model} has no parameter "${p}"`); continue; }
      if (controller[key] && controller[key][p]) { errors.push(`${b.model}.${p}: already snapshot-controlled`); continue; }
      const range = catParams[p];
      controller[key] = controller[key] || {};
      controller[key][p] = {
        '@controller': ctlNum,
        '@min': range && typeof range[1] === 'number' ? range[1] : 0,
        '@max': range && typeof range[2] === 'number' ? range[2] : 1,
        ...(newer ? { '@snapshot_disable': false } : {}),
      };
      for (let s = 0; s < nSnap; s++) {
        snapCtl[s][key] = snapCtl[s][key] || {};
        snapCtl[s][key][p] = { '@fs_enabled': false, '@value': block[p] };
      }
    }
    // Footswitch assignment (verified from an HX Edit export): { index: 1..8, label, ledcolor, momentary }.
    if (b.footswitch) {
      const f = b.footswitch;
      footswitch[key] = {
        '@fs_label': f.label ?? b.model.replace(/^HD2_/, ''),
        '@fs_enabled': true,
        '@fs_index': f.index,
        '@fs_ledcolor': f.ledcolor ?? 13676288,
        '@fs_primary': true,
        '@fs_momentary': Boolean(f.momentary),
      };
    }
    dsp0[key] = block;
  });
  if (snapParamCount > MAX_SNAPSHOT_PARAMS) errors.push(`${snapParamCount} snapshot-controlled parameters; the limit is ${MAX_SNAPSHOT_PARAMS}`);

  const gate = spec.inputGate || {};
  dsp0.inputA = {
    '@input': 1, '@model': 'HelixStomp_AppDSPFlowInput',
    noiseGate: gate.enabled ?? false, threshold: gate.threshold ?? -48, decay: gate.decay ?? 0.5,
  };
  dsp0.inputB = { '@input': 0, '@model': 'HelixStomp_AppDSPFlowInput', noiseGate: false, threshold: -48, decay: 0.5 };
  dsp0.outputA = { '@model': 'HelixStomp_AppDSPFlowOutputMain', '@output': 1, gain: spec.outputLevel ?? 0, pan: 0.5 };
  dsp0.outputB = { '@model': 'HelixStomp_AppDSPFlowOutputSend', '@output': 0, Type: true, gain: 0, pan: 0.5 };
  dsp0.split = {
    '@model': 'HD2_AppDSPFlowSplitY', '@enabled': true, '@no_snapshot_bypass': false, '@position': 0,
    BalanceA: 0.5, BalanceB: 0.5, bypass: false,
  };
  dsp0.join = {
    '@model': 'HD2_AppDSPFlowJoin', '@enabled': true, '@no_snapshot_bypass': false, '@position': device.maxBlocks,
    'A Level': 0, 'A Pan': 0.5, 'B Level': 0, 'B Pan': 0.5, 'B Polarity': false, Level: 0,
  };

  const tempo = spec.tempo ?? 120;
  const tone = {
    ...(Object.keys(footswitch).length ? { footswitch: { dsp0: footswitch } } : {}),
    controller: Object.keys(controller).length ? { dsp0: controller } : {},
    dsp0,
    dsp1: {},
    global: {
      '@model': '@global_params', '@current_snapshot': current, '@tempo': tempo,
      '@topology0': 'A', '@topology1': 0, '@pedalstate': 2,
      '@cursor_dsp': 0, '@cursor_path': 0, '@cursor_position': 0, '@cursor_group': blocks.length ? 'block0' : 'inputA',
      '@guitarinputZ': 0, '@guitarpad': 0, '@DtSelect': 2,
      '@PowercabMode': 0, '@PowercabSelect': 2, '@PowercabVoicing': 0,
    },
    variax: {
      '@variax_customtuning': false, '@variax_lockctrls': 0, '@variax_magmode': true, '@variax_model': 0,
      '@variax_str1tuning': 0, '@variax_str2tuning': 0, '@variax_str3tuning': 0,
      '@variax_str4tuning': 0, '@variax_str5tuning': 0, '@variax_str6tuning': 0,
      '@variax_toneknob': -0.1, '@variax_volumeknob': -0.1,
      ...(newer ? Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`@variax_str${n}level`, 1])) : {}),
    },
  };
  for (let s = 0; s < device.maxSnapshots; s++) {
    const sn = snaps[s];
    const valid = s < nSnap;
    tone[`snapshot${s}`] = {
      '@name': valid ? String(sn.name || '') : '',
      '@custom_name': valid && Boolean(sn.name),
      '@ledcolor': valid ? (sn.ledcolor ?? 0) : 0,
      '@pedalstate': 0,
      '@tempo': valid ? (sn.tempo ?? tempo) : tempo,
      '@valid': valid,
      blocks: { dsp0: valid ? snapBlocks[s] : snapBlocks[0] },
      controllers: Object.keys(controller).length ? { dsp0: valid ? snapCtl[s] : snapCtl[0] } : {},
    };
  }

  if (errors.length) {
    const e = new Error('invalid spec:\n  - ' + errors.join('\n  - '));
    e.errors = errors;
    throw e;
  }

  const meta = {
    name, application: 'HX Edit', appversion: firmware,
    modifieddate: Math.floor((opts.now ?? Date.now()) / 1000),
  };
  if (spec.author) meta.author = spec.author;
  if (spec.band) meta.band = spec.band;
  if (spec.song) meta.song = spec.song;

  const preset = sortKeys({
    data: { device: device.id, device_version: firmware, meta, tone },
    meta: { original: 0, pbn: 0, premium: 0 },
    schema: 'L6Preset',
    version: 6,
  });
  return { preset, warnings };
}

// Plain-language summary of any .hlx preset.
function inspect(preset) {
  const d = preset.data || {};
  const t = d.tone || {};
  const lines = [];
  const devName = Object.entries(DEVICES).find(([, v]) => v.id === d.device);
  lines.push(`${d.meta?.name ?? '(no name)'}  device ${d.device}${devName ? ' (' + devName[0] + ')' : ''}  firmware ${d.device_version ? decodeFirmware(d.device_version) : '?'}`);
  if (d.meta?.band || d.meta?.song) lines.push(`song: ${d.meta.band ?? ''} - ${d.meta.song ?? ''}`);
  for (const dsp of ['dsp0', 'dsp1']) {
    const blocks = Object.entries(t[dsp] || {}).filter(([k]) => /^block\d+$/.test(k))
      .sort(([, a], [, b]) => (a['@path'] - b['@path']) || (a['@position'] - b['@position']));
    if (!blocks.length) continue;
    lines.push(`${dsp}:`);
    for (const [k, b] of blocks) {
      const params = Object.entries(b).filter(([p]) => !p.startsWith('@')).map(([p, v]) => `${p}=${v}`).join(' ');
      lines.push(`  ${k} path ${b['@path']} pos ${b['@position']} ${b['@enabled'] ? 'ON ' : 'off'} ${b['@model']}  ${params}`);
    }
  }
  const ctl = t.controller || {};
  for (let s = 0; s < 8; s++) {
    const sn = t[`snapshot${s}`];
    if (!sn) continue;
    const on = Object.entries(sn.blocks?.dsp0 || {}).map(([k, v]) => `${k.replace('block', 'b')}:${v ? 'on' : 'off'}`).join(' ');
    const vals = [];
    for (const [blk, ps] of Object.entries(sn.controllers?.dsp0 || {})) {
      for (const [p, v] of Object.entries(ps)) vals.push(`${blk.replace('block', 'b')}.${p}=${v['@value']}`);
    }
    lines.push(`snapshot ${s + 1} "${sn['@name']}"${sn['@valid'] === false ? ' (unused)' : ''}: ${on}${vals.length ? '\n    ' + vals.join(' ') : ''}`);
  }
  const assigned = [];
  for (const [dsp, blocks] of Object.entries(ctl)) {
    for (const [blk, ps] of Object.entries(blocks)) {
      for (const [p, c] of Object.entries(ps)) assigned.push(`${dsp}.${blk}.${p} -> controller ${c['@controller']}`);
    }
  }
  if (assigned.length) lines.push(`controller assignments: ${assigned.length}`);
  return lines.join('\n');
}

function listModels(category, text) {
  const out = [];
  for (const [id, m] of Object.entries(catalog())) {
    if (category && m.category !== category) continue;
    if (text && !id.toLowerCase().includes(text.toLowerCase())) continue;
    out.push(`${m.category.padEnd(12)} ${id}  [${Object.keys(m.params).join(', ')}]`);
  }
  return out.join('\n');
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'build') {
    const specPath = rest[0];
    const oi = rest.indexOf('-o');
    if (!specPath) throw new Error('usage: hlx.js build <spec.json> [-o out.hlx]');
    const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
    const { preset, warnings } = build(spec);
    warnings.forEach((w) => console.error('warning: ' + w));
    const outPath = oi >= 0 ? rest[oi + 1] : specPath.replace(/(\.spec)?\.json$/, '') + '.hlx';
    fs.writeFileSync(outPath, JSON.stringify(preset));
    console.log(`wrote ${outPath}`);
  } else if (cmd === 'inspect') {
    console.log(inspect(JSON.parse(fs.readFileSync(rest[0], 'utf8'))));
  } else if (cmd === 'models') {
    console.log(listModels(rest[0], rest[1]));
  } else {
    console.log('usage:\n  hlx.js build <spec.json> [-o out.hlx]\n  hlx.js inspect <preset.hlx>\n  hlx.js models [category] [text]');
    process.exitCode = cmd ? 1 : 0;
  }
}

module.exports = { build, inspect, listModels, encodeFirmware, decodeFirmware, DEVICES };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}
