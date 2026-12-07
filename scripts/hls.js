#!/usr/bin/env node
// HX Stomp XL setlist (.hls) tool: list, unpack and pack the setlist file that
// HX Edit writes with File > Export Setlist and reads with File > Import Setlist.
// No dependencies; Node 18+.
//
//   node scripts/hls.js list <setlist.hls>
//   node scripts/hls.js unpack <setlist.hls> [-o dir]
//   node scripts/hls.js pack <setlist.json> [-o out.hls]
//   node scripts/hls.js verify <setlist.hls>
//
// The format is documented in references/hls-format.md.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { build, encodeFirmware, decodeFirmware, DEVICES } = require('./hlx');

const SLOTS = 128; // HX Stomp XL: one setlist of 128 presets
const DEFAULT_FIRMWARE = '3.80';
const DEFAULT_APP = '3.82'; // HX Edit version seen on Jeremy's export
const XL = DEVICES['hx-stomp-xl'];

// ---------- CRC-32 (zlib polynomial) ----------
let crcTable;
function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(buf);
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------- JSON writer matching HX Edit's style ----------
// Two-space indent, " : " between key and value, "/" escaped as "\/",
// empty objects as "{\n\n<indent>}", numbers as printf %.17g (0.62199997901916504, 5e-05).
// printf("%.17g") as glibc does it: exact decimal value of the double,
// rounded half-to-even to 17 significant digits, trailing zeros dropped.
function exactDigits(x) {
  // x > 0. Returns { digits, exp } with x = 0.digits * 10^exp exactly.
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, x);
  const hi = buf.getUint32(0), lo = buf.getUint32(4);
  const bexp = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let e2;
  if (bexp === 0) e2 = -1074; else { mant |= 1n << 52n; e2 = bexp - 1075; }
  let num = mant, scale = 0; // value = num * 10^-scale
  if (e2 >= 0) num <<= BigInt(e2);
  else { num *= 5n ** BigInt(-e2); scale = -e2; }
  const d = num.toString();
  return { digits: d, exp: d.length - scale };
}
function num(n) {
  if (!Number.isFinite(n)) throw new Error(`cannot write ${n} in a setlist`);
  if (Number.isInteger(n) && Math.abs(n) < 1e17) return String(n);
  const sign = n < 0 ? '-' : '';
  let { digits, exp } = exactDigits(Math.abs(n));
  if (digits.length > 17) {
    const keep = BigInt(digits.slice(0, 17));
    const rest = digits.slice(17);
    const half = '5' + '0'.repeat(rest.length - 1);
    let r = keep;
    if (rest > half || (rest === half && keep % 2n === 1n)) r += 1n;
    digits = r.toString();
    if (digits.length > 17) { digits = digits.slice(0, 17); exp += 1; }
  }
  digits = digits.replace(/0+$/, '') || '0';
  const e10 = exp - 1; // scientific exponent
  if (e10 < -4 || e10 >= 17) {
    const m = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${m}e${e10 < 0 ? '-' : '+'}${String(Math.abs(e10)).padStart(2, '0')}`;
  }
  if (exp <= 0) return `${sign}0.${'0'.repeat(-exp)}${digits}`;
  if (digits.length <= exp) return sign + digits + '0'.repeat(exp - digits.length);
  return `${sign}${digits.slice(0, exp)}.${digits.slice(exp)}`;
}
function str(s) {
  return JSON.stringify(s).replace(/\//g, '\\/');
}
function writeJson(v, indent = '') {
  if (v === null) return 'null';
  if (typeof v === 'number') return num(v);
  if (typeof v === 'string') return str(v);
  if (typeof v === 'boolean') return String(v);
  const inner = indent + '  ';
  if (Array.isArray(v)) {
    if (!v.length) return `[\n\n${indent}]`;
    return `[\n${v.map((x) => inner + writeJson(x, inner)).join(',\n')}\n${indent}]`;
  }
  const keys = Object.keys(v);
  if (!keys.length) return `{\n\n${indent}}`;
  return `{\n${keys.map((k) => `${inner}${str(k)} : ${writeJson(v[k], inner)}`).join(',\n')}\n${indent}}`;
}

// ---------- decode / encode ----------
// Returns { header, setlist } where setlist is { meta: { name }, presets: [...] }.
function decode(text) {
  const header = JSON.parse(text);
  if (header.schema !== 'L6Setlist') throw new Error(`not a setlist: schema is ${header.schema}`);
  if (header.encoding !== 'Base64') throw new Error(`unknown encoding ${header.encoding}`);
  const comp = header.compression || {};
  if (comp.type !== 'zlib') throw new Error(`unknown compression ${comp.type}`);
  const raw = zlib.inflateSync(Buffer.from(header.encoded_data, 'base64'));
  if (raw.length !== comp.decompressed_size) throw new Error(`size ${raw.length} does not match header ${comp.decompressed_size}`);
  const crc = crc32(raw);
  if (crc !== comp.crc32) throw new Error(`crc32 ${crc} does not match header ${comp.crc32}`);
  return { header, setlist: JSON.parse(raw.toString('utf8')), raw };
}

// opts: { name, firmware, app, buildSha, now }
function encode(setlist, opts = {}) {
  const raw = Buffer.from(writeJson(setlist), 'utf8');
  const header = {
    version: 2,
    meta: {
      build_sha: opts.buildSha ?? '',
      device: XL.id,
      device_version: typeof opts.firmware === 'number' ? opts.firmware : encodeFirmware(opts.firmware || DEFAULT_FIRMWARE),
      modifieddate: opts.modifieddate ?? Math.floor((opts.now ?? Date.now()) / 1000),
      application: 'HX Edit',
      name: setlist.meta.name,
      appversion: typeof opts.app === 'number' ? opts.app : encodeFirmware(opts.app || DEFAULT_APP),
    },
    encoding: 'Base64',
    encoded_data: zlib.deflateSync(raw, { level: 9 }).toString('base64'),
    compression: { crc32: crc32(raw), decompressed_size: raw.length, type: 'zlib' },
    schema: 'L6Setlist',
  };
  return writeJson(header);
}

// ---------- preset conversion ----------
// A setlist entry is the .hlx file's "data" object with meta cut to { name, build_sha }.
function fromHlx(hlx, nameOverride) {
  const d = hlx.data || hlx;
  if (!d.tone) throw new Error('not a preset: no tone');
  if (d.device !== XL.id) throw new Error(`preset is for device ${d.device}, not the HX Stomp XL (${XL.id})`);
  const name = nameOverride ?? (d.meta && d.meta.name) ?? 'New Preset';
  if (name.length > 16) throw new Error(`preset name "${name}" is over 16 characters`);
  return {
    meta: { name, build_sha: (d.meta && d.meta.build_sha) || '' },
    device: d.device,
    tone: d.tone,
    device_version: d.device_version,
  };
}

function toHlx(p, opts = {}) {
  return {
    data: {
      device: p.device,
      device_version: p.device_version,
      meta: {
        name: p.meta.name,
        application: 'HX Edit',
        build_sha: p.meta.build_sha || '',
        modifieddate: Math.floor((opts.now ?? Date.now()) / 1000),
        appversion: p.device_version,
      },
      tone: p.tone,
    },
    meta: { original: 0, pbn: 0, premium: 0 },
    schema: 'L6Preset',
    version: 6,
  };
}

function blank(firmware) {
  return fromHlx(build({ name: 'New Preset', firmware: firmware || DEFAULT_FIRMWARE }, { now: 0 }).preset);
}

// Slot labels: 1-128 here, shown on the unit as banks of four (01A..32D).
function slotLabel(i) {
  return `${String(i + 1).padStart(3, ' ')}  ${String(Math.floor(i / 4) + 1).padStart(2, '0')}${'ABCD'[i % 4]}`;
}
// Accepts 1-128 or a bank label like "30B" or "01A".
function parseSlot(s) {
  const m = /^(\d+)([A-Da-d])?$/.exec(String(s).trim());
  if (!m) throw new Error(`bad slot "${s}": use 1-128 or a bank label like 30B`);
  const i = m[2] ? (Number(m[1]) - 1) * 4 + 'ABCD'.indexOf(m[2].toUpperCase()) : Number(m[1]) - 1;
  if (i < 0 || i >= SLOTS) throw new Error(`slot "${s}" is outside 1-${SLOTS}`);
  return i;
}

function safeName(s) {
  return s.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'preset';
}

// ---------- pack from a manifest ----------
// Manifest (paths relative to the manifest file):
// {
//   "name": "HX Stomp XL",          // setlist name; default from base or "HX Stomp XL"
//   "base": "backup.hls",           // optional: start from these 128 presets
//   "firmware": "3.80",             // used for blank slots and the header
//   "presets": { "30A": "Song.hlx", "121": "song.spec.json", "122": null }
//   // or an array filled in order from "startSlot" (default 1); null = blank "New Preset".
//   // An entry can also be { "file": "x.hlx", "name": "New Name" }.
// }
function pack(manifest, baseDir = '.', opts = {}) {
  const rel = (p) => path.resolve(baseDir, p);
  let presets = Array.from({ length: SLOTS }, () => null);
  let name = 'HX Stomp XL';
  let header;
  if (manifest.base) {
    const dec = decode(fs.readFileSync(rel(manifest.base), 'utf8'));
    header = dec.header;
    presets = dec.setlist.presets.slice();
    name = dec.setlist.meta.name;
    if (presets.length !== SLOTS) throw new Error(`base setlist has ${presets.length} presets, expected ${SLOTS}`);
  }
  if (manifest.name) name = manifest.name;
  const firmware = manifest.firmware || (header ? decodeFirmware(header.meta.device_version) : DEFAULT_FIRMWARE);

  const start = manifest.startSlot ? parseSlot(manifest.startSlot) : 0;
  const entries = Array.isArray(manifest.presets)
    ? manifest.presets.map((v, i) => {
      if (start + i >= SLOTS) throw new Error(`preset ${i + 1} would land past slot ${SLOTS}`);
      return [start + i, v];
    })
    : Object.entries(manifest.presets || {}).map(([k, v]) => [parseSlot(k), v]);
  if (entries.length > SLOTS) throw new Error(`${entries.length} presets; the HX Stomp XL holds ${SLOTS}`);
  const seen = new Set();
  for (const [i, v] of entries) {
    if (seen.has(i)) throw new Error(`slot ${i + 1} is given twice`);
    seen.add(i);
    presets[i] = v == null ? null : loadPreset(v, rel, firmware);
  }
  presets = presets.map((p) => p || blank(firmware));
  const setlist = { meta: { name }, presets };
  return encode(setlist, {
    firmware,
    buildSha: header ? header.meta.build_sha : '',
    app: header ? header.meta.appversion : undefined,
    now: opts.now,
  });
}

function loadPreset(entry, rel, firmware) {
  const file = typeof entry === 'string' ? entry : entry.file;
  const nameOverride = typeof entry === 'object' ? entry.name : undefined;
  const json = JSON.parse(fs.readFileSync(rel(file), 'utf8'));
  if (json.schema === 'L6Preset') return fromHlx(json, nameOverride);
  if (json.blocks || json.snapshots) {
    const { preset, warnings } = build({ firmware, ...json });
    warnings.forEach((w) => console.error(`warning (${file}): ${w}`));
    return fromHlx(preset, nameOverride);
  }
  throw new Error(`${file} is neither a .hlx preset nor a preset spec`);
}

// ---------- CLI ----------
function arg(rest, flag) {
  const i = rest.indexOf(flag);
  return i >= 0 ? rest[i + 1] : undefined;
}

function main(argv) {
  const [cmd, file, ...rest] = argv;
  if (cmd === 'list' || cmd === 'verify') {
    const { header, setlist, raw } = decode(fs.readFileSync(file, 'utf8'));
    const m = header.meta;
    console.log(`"${setlist.meta.name}"  device ${m.device}  firmware ${decodeFirmware(m.device_version)}  ` +
      `HX Edit ${decodeFirmware(m.appversion)}  saved ${new Date(m.modifieddate * 1000).toISOString()}`);
    console.log(`${setlist.presets.length} presets, ${raw.length} bytes unpacked, crc32 ok`);
    if (cmd === 'list') setlist.presets.forEach((p, i) => console.log(`${slotLabel(i)}  ${p.meta.name}`));
    else {
      // Node's zlib build can compress differently from HX Edit's, so compare
      // the unpacked JSON and every header field except the compressed bytes.
      const sameInner = writeJson(setlist) === raw.toString('utf8');
      const again = JSON.parse(encode(setlist, { firmware: m.device_version, app: m.appversion, buildSha: m.build_sha, modifieddate: m.modifieddate }));
      delete again.encoded_data;
      const orig = { ...header };
      delete orig.encoded_data;
      const sameHeader = writeJson(again) === writeJson(orig);
      console.log(`unpacked JSON ${sameInner ? 'matches' : 'DIFFERS FROM'} this tool's writer byte for byte; header ${sameHeader ? 'matches' : 'DIFFERS'}`);
      if (!sameInner || !sameHeader) process.exitCode = 1;
    }
  } else if (cmd === 'unpack') {
    const out = arg(rest, '-o') || path.basename(file, path.extname(file));
    const { header, setlist } = decode(fs.readFileSync(file, 'utf8'));
    fs.mkdirSync(out, { recursive: true });
    const manifest = { name: setlist.meta.name, firmware: decodeFirmware(header.meta.device_version), presets: {} };
    setlist.presets.forEach((p, i) => {
      const f = `${String(i + 1).padStart(3, '0')} ${safeName(p.meta.name)}.hlx`;
      fs.writeFileSync(path.join(out, f), JSON.stringify(toHlx(p)));
      manifest.presets[String(i + 1)] = f;
    });
    fs.writeFileSync(path.join(out, 'setlist.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`wrote ${setlist.presets.length} presets and setlist.json to ${out}/`);
  } else if (cmd === 'pack') {
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    const out = arg(rest, '-o') || file.replace(/\.json$/, '') + '.hls';
    fs.writeFileSync(out, pack(manifest, path.dirname(file)));
    console.log(`wrote ${out}`);
  } else {
    console.log('usage:\n  hls.js list <setlist.hls>\n  hls.js verify <setlist.hls>\n' +
      '  hls.js unpack <setlist.hls> [-o dir]\n  hls.js pack <setlist.json> [-o out.hls]');
    process.exitCode = cmd ? 1 : 0;
  }
}

module.exports = { decode, encode, pack, fromHlx, toHlx, blank, writeJson, crc32, parseSlot, SLOTS };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}
