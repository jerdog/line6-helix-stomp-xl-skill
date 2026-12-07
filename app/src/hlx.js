// Turn a preset read from the pedal (the decoded MessagePack tone) into the
// .hlx JSON that HX Edit writes for the same preset.
//
// The wire tone keys were read off pedal reads and checked against HX Edit's
// own export of the same presets. The approach and several of the key
// meanings follow TonePush (github.com/crmne/tonepush, MIT), in particular its
// write.rs and preset.rs.
//
// Pure: no I/O. `table` is data/helix-models.json: table.models[index] =
// [baseModelId, stereoFlag | null, paramNames[], displayName], and
// table.hidden[baseModelId] = [[param, default], ...] for the parameters HX
// Edit writes that the pedal does not send for every variant.

export const XL_DEVICE_ID = 2162699;

const K = {
  DSP0: 0, SLOTS: 22,
  KIND: 19, BODY: 20,
  TYPE_TAG: 9, ENABLED: 10, VALUES: 11, PAIRED_VALUES: 12, MODEL_REF: 24, HAS_PAIRED: 23, MODEL: 25, PAIRED_MODEL: 26,
  ARRAY: 4,
  INPUT_FROM: 5, OUTPUT_TO: 6, IO_VALUES: 7,
  SPLIT_INPUT: 14, SPLIT_BODY: 15, JOIN_OUTPUT: 16, JOIN_BODY: 17, JUNCTION_SWITCHABLE: 18,
  JUNCTION_MODEL: 8, ATTACH: 13,
  FOOTSWITCH: 3, SWITCHES: 8,
  CONTROLLERS: 4,
  SETTINGS: 5, TEMPO: 16,
  META: 7, FIRMWARE: 35,
  SNAP_SECTION: 10, SNAPSHOTS: 10, CURRENT_SNAPSHOT: 6,
};

export const SLOT_KIND = { INPUT: 0, OUTPUT: 1, SPLIT: 2, JOIN: 3, BLOCK: 6, EMPTY: 8 };

const get = (m, ...path) => {
  let v = m;
  for (const k of path) {
    if (v == null) return undefined;
    v = v instanceof Map ? v.get(k) : v[k];
  }
  return v;
};
const arr = (values) => (get(values, K.ARRAY) ?? []);
const cstr = (s) => (typeof s === 'string' ? s.replace(/\0+$/, '') : s);

// HX Edit's @type: 0 effect, 1 amp or preamp, 2 cab, 3 amp with its cab,
// 4 cab with a second cab, 6 looper, 7 has trails (delays, reverbs, FX
// loops), 8 synth. Checked against every block in an HX Edit 3.82 export.
function blockType(id, paired, hidden) {
  const amp = /^HD2_(Amp|Preamp)/.test(id);
  const cab = /^HD2_Cab/.test(id);
  if (paired) return cab ? 4 : 3;
  if (amp) return 1;
  if (cab) return 2;
  if (/^HD2_Looper/.test(id)) return 6;
  if (/^HD2_Synth/.test(id)) return 8;
  if ((hidden ?? []).some(([p]) => p === '@trails')) return 7;
  return 0;
}

// The chain layout, the way TonePush's Preset::layout reads it: the split and
// join sit after the output in the slot array, blocks after the split slot
// are on the lower branch, and HX Edit numbers each branch's row from 0.
export function layoutOf(slots) {
  const kinds = slots.map((s) => get(s, K.KIND));
  const input = kinds.indexOf(SLOT_KIND.INPUT);
  const output = kinds.indexOf(SLOT_KIND.OUTPUT);
  const split = kinds.indexOf(SLOT_KIND.SPLIT);
  const join = kinds.indexOf(SLOT_KIND.JOIN);
  const blocks = [];
  slots.forEach((s, i) => {
    if (kinds[i] === SLOT_KIND.BLOCK && get(s, K.BODY, K.MODEL_REF, K.MODEL) != null) blocks.push(i);
  });
  const lower = split >= 0 ? blocks.filter((i) => i > split) : [];
  const divides = split >= 0 && lower.length > 0;
  const position = (slot) => {
    if (divides && slot > split) return { path: 1, position: slot - (split + 1) };
    return { path: 0, position: slot - (input + 1) };
  };
  return { input, output, split, join, blocks, lower, divides, position };
}

// The pedal sends the named parameters first (key 3 counts them), then any
// unnamed settings: @trails on blocks with trails, @mic on a legacy cab.
function namedValues(target, values, names, extraKeys = []) {
  const list = arr(values);
  const named = Math.min(get(values, 3) ?? list.length, names.length);
  list.forEach((v, i) => {
    if (i < named) target[names[i]] = v;
    else {
      const key = extraKeys[i - named] ?? `@unnamed${i - named}`;
      target[key] = v;
    }
  });
}

// Parameters HX Edit writes that this variant does not carry (a mono block's
// Spread, an amp's @bypassvolume), at HX Edit's defaults.
function fillHidden(target, hidden) {
  for (const [p, value] of hidden ?? []) if (!(p in target)) target[p] = value;
}

function blockNode(body, table, warnings) {
  const { models, hidden = {} } = table;
  const ref = get(body, K.MODEL_REF);
  const index = get(ref, K.MODEL);
  const model = models[index];
  if (!model) {
    warnings.push(`model index ${index} is not in the model table`);
    return null;
  }
  const [id, stereo, names] = model;
  const pairedIndex = get(ref, K.PAIRED_MODEL);
  const paired = get(ref, K.HAS_PAIRED) === true && pairedIndex >= 0;
  const type = blockType(id, paired, hidden[id]);
  const node = { '@model': id, '@enabled': get(body, K.ENABLED) === true, '@no_snapshot_bypass': false, '@type': type };
  if (stereo !== null && stereo !== undefined) node['@stereo'] = stereo;
  const extras = (hidden[id] ?? []).filter(([p]) => p.startsWith('@')).map(([p]) => p);
  namedValues(node, get(body, K.VALUES), names, extras);
  fillHidden(node, hidden[id]);
  let cab = null;
  if (paired) {
    const pm = models[pairedIndex];
    if (!pm) warnings.push(`cab model index ${pairedIndex} is not in the model table`);
    else {
      cab = { '@model': pm[0], '@enabled': true };
      const cabExtras = (hidden[pm[0]] ?? []).filter(([p]) => p.startsWith('@')).map(([p]) => p);
      namedValues(cab, get(body, K.PAIRED_VALUES), pm[2], cabExtras);
      fillHidden(cab, hidden[pm[0]]);
    }
  }
  return { node, cab };
}

const INPUT_PARAMS = ['noiseGate', 'threshold', 'decay'];
const OUTPUT_PARAMS = ['pan', 'gain'];

function inputNode(body) {
  const node = { '@model': 'HelixStomp_AppDSPFlowInput', '@input': get(body, K.INPUT_FROM) ?? 0 };
  arr(get(body, K.IO_VALUES)).forEach((v, i) => { node[INPUT_PARAMS[i]] = v; });
  return node;
}

function outputNode(body, model) {
  const node = { '@model': model, '@output': get(body, K.OUTPUT_TO) ?? 0 };
  arr(get(body, K.IO_VALUES)).forEach((v, i) => { node[OUTPUT_PARAMS[i]] = v; });
  return node;
}

// A split or join records the slot it attaches before; HX Edit writes the
// place on the row instead. 0 means not set: the split sits at the start of
// the row and the join at its end.
function junctionNode(body, models, position, warnings) {
  const index = get(body, K.JUNCTION_MODEL);
  const model = models[index];
  if (!model) { warnings.push(`junction model index ${index} is not in the model table`); return null; }
  const node = { '@model': model[0], '@enabled': get(body, K.ENABLED) === true, '@no_snapshot_bypass': false, '@position': position };
  namedValues(node, get(body, K.IO_VALUES), model[2]);
  return node;
}

// Assignments: section 4 is an array indexed by controller number (1-2
// expression pedals, 3-10 footswitches, 11 MIDI CC, 12 snapshots), each a
// list of { 0: assignment index, 1: { 1: CC number under MIDI (else 4),
// 2: min, 3: max, 5: slot, 6: { 28: 1 for a paired cab, 29: param index,
// 41: a setting such as @mic }, 9: present on a bypass assignment,
// 13: snapshot disable } }. Key meanings from TonePush's preset.rs.
export const CONTROLLER = { MIDI_CC: 11, SNAPSHOT: 12 };

function assignmentsOf(preset) {
  const out = [];
  const byController = get(preset, K.CONTROLLERS) ?? [];
  byController.forEach((list, controller) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      const a = get(entry, 1);
      const bypass = get(a, 9) !== undefined;
      out.push({
        index: get(entry, 0),
        controller,
        bypass,
        cc: controller === CONTROLLER.MIDI_CC ? get(a, 1) : undefined,
        min: get(a, 2),
        max: get(a, 3),
        slot: get(a, 5),
        cab: get(a, 6, 28) === 1,
        param: get(a, 6, 29),
        setting: get(a, 6, 41) === true,
        snapshotDisable: get(a, 13) === true,
      });
    }
  });
  return out;
}

// The HX Edit version whose model table this converter writes against.
export const HX_EDIT_VERSION = 0x03820000;

// The firmware a preset was last saved with (7.35, e.g. 0x03800000 for 3.80).
// Factory presets carry older numbers; HX Edit writes the pedal's current
// firmware instead, so callers pass that as `deviceVersion` when they know it.
export function presetFirmware(preset) {
  return get(preset, K.META, K.FIRMWARE);
}

export function toHlx(preset, table, { name, modified = Math.floor(Date.now() / 1000), deviceVersion } = {}) {
  const { models } = table;
  const warnings = [];
  const slots = get(preset, K.DSP0, K.SLOTS) ?? [];
  const layout = layoutOf(slots);
  const dsp0 = {};
  // slot -> { key, names, cab: { key, names } }
  const nodeOfSlot = new Map();
  let blockN = 0, cabN = 0;

  for (const slot of layout.blocks) {
    const body = get(slots[slot], K.BODY);
    const built = blockNode(body, table, warnings);
    if (!built) continue;
    const { path, position } = layout.position(slot);
    const key = `block${blockN++}`;
    Object.assign(built.node, { '@path': path, '@position': position });
    const entry = { key, names: models[get(body, K.MODEL_REF, K.MODEL)][2] };
    if (built.cab) {
      const cabKey = `cab${cabN++}`;
      built.node['@cab'] = cabKey;
      dsp0[cabKey] = built.cab;
      entry.cab = { key: cabKey, names: models[get(body, K.MODEL_REF, K.PAIRED_MODEL)][2] };
    }
    dsp0[key] = built.node;
    nodeOfSlot.set(slot, entry);
  }

  dsp0.inputA = inputNode(get(slots[layout.input], K.BODY));
  dsp0.outputA = outputNode(get(slots[layout.output], K.BODY), 'HelixStomp_AppDSPFlowOutputMain');
  const rowStart = layout.input + 1;
  const rowLength = layout.output - rowStart;
  const at = (attach, unset) => (attach ? attach - rowStart : unset);
  if (layout.split >= 0) {
    const sb = get(slots[layout.split], K.BODY);
    // HX Edit writes the B input and send output at their defaults, whatever
    // the pedal holds for them.
    dsp0.inputB = { '@model': 'HelixStomp_AppDSPFlowInput', '@input': 0, noiseGate: false, threshold: -48, decay: 0.5 };
    const s = junctionNode(get(sb, K.SPLIT_BODY), models, at(get(sb, K.SPLIT_BODY, K.ATTACH), 0), warnings);
    if (s) {
      dsp0.split = s;
      nodeOfSlot.set(layout.split, { key: 'split', names: models[get(sb, K.SPLIT_BODY, K.JUNCTION_MODEL)][2] });
    }
  }
  if (layout.join >= 0) {
    const jb = get(slots[layout.join], K.BODY);
    dsp0.outputB = { '@model': 'HelixStomp_AppDSPFlowOutputSend', '@output': 0, Type: true, pan: 0.5, gain: 0 };
    const j = junctionNode(get(jb, K.JOIN_BODY), models, at(get(jb, K.JOIN_BODY, K.ATTACH), rowLength), warnings);
    if (j) {
      dsp0.join = j;
      nodeOfSlot.set(layout.join, { key: 'join', names: models[get(jb, K.JOIN_BODY, K.JUNCTION_MODEL)][2] });
    }
  }

  const tone = { dsp0, dsp1: {} };

  // What an assignment points at: the block (or its paired cab) and the
  // parameter name HX Edit keys it by.
  const targetOf = (a) => {
    const n = nodeOfSlot.get(a.slot);
    if (!n) return null;
    const owner = a.cab ? n.cab : n;
    if (!owner) return null;
    const p = a.bypass ? '@enabled' : a.setting ? (a.param === 0 ? '@mic' : null) : owner.names[a.param];
    return p ? { key: owner.key, param: p } : null;
  };

  // Footswitches: section 3.8 is indexed by switch, each a list of what it
  // does. Kind 1 toggles a block; anything else drives a parameter, which HX
  // Edit records on that parameter's controller entry instead.
  const footswitch = {};
  const fsOnParam = new Map(); // "key|param" -> fs fields
  (get(preset, K.FOOTSWITCH, K.SWITCHES) ?? []).forEach((list, fs) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      const what = get(entry, 11);
      const fields = {
        '@fs_label': cstr(get(what, 5)),
        '@fs_enabled': get(what, 7) === true,
        '@fs_index': fs + 1,
        '@fs_ledcolor': get(what, 6),
        '@fs_momentary': get(entry, 12) === true,
      };
      if (get(entry, 10) === 0) fields['@fs_primary'] = true;
      const custom = cstr(get(entry, 14));
      if (custom) fields['@fs_customlabel'] = custom;
      if (get(what, 8) === undefined) continue; // a switch mode (snapshots, tap), not a block
      const n = nodeOfSlot.get(get(what, 8));
      if (!n) { warnings.push(`footswitch ${fs + 1}: no block in slot ${get(what, 8)}`); continue; }
      if (get(what, 0) === 1) footswitch[n.key] = fields;
      else if (delete fields['@fs_index']) fsOnParam.set(`${get(what, 8)}|${get(what, 9, 28) === 1}|${get(what, 9, 29)}`, fields);
    }
  });
  if (Object.keys(footswitch).length) tone.footswitch = { dsp0: footswitch };

  // Controllers.
  const assignments = assignmentsOf(preset);
  const byIndex = new Map(assignments.map((a) => [a.index, a]));
  const controller = {};
  for (const a of assignments) {
    const t = targetOf(a);
    if (!t) { warnings.push(`controller ${a.controller}: assignment to slot ${a.slot} not written`); continue; }
    if (a.bypass) warnings.push(`controller ${a.controller}: bypass assignment on ${t.key} written without its auto-engage settings (not yet checked against HX Edit)`);
    const entry = { '@min': a.min ?? (a.bypass ? 0 : undefined), '@max': a.max ?? (a.bypass ? 1 : undefined), '@controller': a.controller, '@snapshot_disable': a.snapshotDisable };
    if (a.cc !== undefined) entry['@cc'] = a.cc;
    Object.assign(entry, fsOnParam.get(`${a.slot}|${a.cab}|${a.param}`) ?? {});
    ((controller[t.key] ??= {}))[t.param] = entry;
  }
  if (Object.keys(controller).length) tone.controller = { dsp0: controller };

  // Command Center (section 2): one row per command, [command, channel,
  // bank0, bank32, program, waittime, ...]. Only Bank/Program (19) has been
  // checked against HX Edit; other commands are reported, not written.
  const commands = get(preset, 2, 1) ?? [];
  const PROGRAM_CHANGE = 19;
  const commandFields = (v) => ({ '@channel': v[1], '@bank0': v[2], '@bank32': v[3], '@program': v[4], '@waittime': v[5] });
  commands.forEach((row, i) => {
    if (!Array.isArray(row) || !row[0]) return;
    if (row[0] !== PROGRAM_CHANGE) { warnings.push(`Command Center command ${i + 1} (type ${row[0]}) not exported`); return; }
    tone[`commandInst${i + 1}`] = { '@command': row[0], ...commandFields(row) };
  });

  // Snapshots.
  const snapSection = get(preset, K.SNAP_SECTION);
  const snaps = get(snapSection, K.SNAPSHOTS) ?? [];
  const splitSwitchable = layout.split >= 0 && get(slots[layout.split], K.BODY, K.JUNCTION_SWITCHABLE) === true;
  snaps.forEach((snap, i) => {
    const states = get(snap, 3) ?? [];
    const blocks = {};
    for (const [slot, n] of nodeOfSlot) {
      if (n.key === 'split' || n.key === 'join') continue;
      const on = get(states, slot, 1);
      if (typeof on === 'boolean') blocks[n.key] = on;
    }
    if (splitSwitchable) {
      const on = get(states, layout.split, 1);
      if (typeof on === 'boolean') blocks.split = on;
    }
    const controllers = {};
    for (const e of get(snap, 2) ?? []) {
      const index = get(e, 1);
      if (index === 64 || index == null) continue;
      const a = byIndex.get(index);
      const t = a && targetOf(a);
      if (!t) continue;
      ((controllers[t.key] ??= {}))[t.param] = { '@fs_enabled': get(e, 0) === true, '@value': get(e, 2) };
    }
    const out = {
      '@name': cstr(get(snap, 4)),
      '@tempo': get(snap, 5),
      '@valid': get(snap, 0) === true,
      '@custom_name': get(snap, 14) === true,
      '@ledcolor': get(snap, 12) ?? 0,
      '@pedalstate': 0,
      blocks: { dsp0: blocks },
    };
    if (Object.keys(controllers).length) out.controllers = { dsp0: controllers };
    const snapCommands = {};
    (get(snap, 1) ?? []).forEach((e, c) => {
      if (get(commands, c, 0) !== PROGRAM_CHANGE || !Array.isArray(e)) return;
      snapCommands[`commandInst${c + 1}`] = { '@fs_enabled': e[1] === true, ...commandFields([PROGRAM_CHANGE, ...e[2].slice(1)]) };
    });
    if (Object.keys(snapCommands).length) out.commands = snapCommands;
    tone[`snapshot${i}`] = out;
  });

  const st = (k, fallback) => get(preset, K.SETTINGS, k) ?? fallback;
  tone.global = {
    '@model': '@global_params',
    '@tempo': st(K.TEMPO, 120),
    '@current_snapshot': get(snapSection, K.CURRENT_SNAPSHOT) ?? 0,
    '@topology0': layout.divides ? 'SABJ' : 'A',
    '@topology1': 0,
    '@pedalstate': 2,
    '@cursor_dsp': 0, '@cursor_path': 0, '@cursor_position': 0, '@cursor_group': 'block0',
    '@guitarinputZ': st(30, 0), '@guitarpad': st(134, 0),
    '@DtSelect': 2, '@PowercabMode': 0, '@PowercabSelect': 2, '@PowercabVoicing': 0,
  };
  // Variax settings, copied only where the pedal sends them.
  const VARIAX = { 45: 'model', 46: 'toneknob', 47: 'volumeknob', 48: 'lockctrls', 49: 'customtuning', 56: 'magmode' };
  for (let s = 1; s <= 6; s++) { VARIAX[49 + s] = `str${s}tuning`; VARIAX[110 + s] = `str${s}level`; }
  const variax = {};
  for (const [k, name] of Object.entries(VARIAX)) {
    const v = st(Number(k));
    if (v !== undefined) variax[`@variax_${name}`] = v;
  }
  tone.variax = variax;

  const firmware = deviceVersion ?? presetFirmware(preset) ?? 0x03800000;
  const hlx = {
    data: {
      device: XL_DEVICE_ID,
      device_version: firmware,
      meta: { name: name ?? '', application: 'HX Edit', build_sha: '', modifieddate: modified, appversion: HX_EDIT_VERSION },
      tone,
    },
    meta: { original: 0, pbn: 0, premium: 0 },
    schema: 'L6Preset',
    version: 6,
  };
  return { hlx, warnings };
}

// A file name HX Edit and phones both accept.
export function hlxFileName(name, label) {
  const safe = (name || 'preset').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim() || 'preset';
  return label ? `${label} ${safe}.hlx` : `${safe}.hlx`;
}
