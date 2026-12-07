#!/usr/bin/env node
// Check the converter against HX Edit: convert every preset in a phone backup
// and compare it with the same slot in an HX Edit setlist export (.hls) taken
// at the same time. Prints differences grouped by key path.
//   node tools/compare-hls.mjs <backup.json> <setlist.hls>
// Env: SKIP=slot,slot (0-based) to leave out; IGNORE=regex of key paths;
//      TOL=relative tolerance for numbers (default 1e-5).
import fs from 'fs'; import zlib from 'zlib';
import { parsePresetDoc } from '../src/protocol.js';
import { fromBase64 } from '../src/backup.js';
import { toHlx } from '../src/hlx.js';
const T = JSON.parse(fs.readFileSync(new URL('../data/helix-models.json', import.meta.url)));
const b = JSON.parse(fs.readFileSync(process.argv[2]));
const o = JSON.parse(fs.readFileSync(process.argv[3]));
const d = JSON.parse(zlib.inflateSync(Buffer.from(o.encoded_data, 'base64')));
const skip = new Set((process.env.SKIP ?? '').split(',').filter(Boolean).map(Number));
// HX Edit's editor state (cursor, toe switch) is not part of the preset.
const ignore = new RegExp(process.env.IGNORE || 'global\\.@(cursor_|pedalstate)');
const TOL = Number(process.env.TOL ?? 1e-5); const near = (a, b) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= TOL * Math.max(1, Math.abs(a));
const pat = {}; const ex = {};
function cmp(a, b, path, slot) {
  const P = path.replace(/block\d+/g, 'blockN').replace(/cab\d+/g, 'cabN').replace(/snapshot\d/g, 'snapshotN');
  if (ignore.test(P)) return;
  const note = (kind, detail) => { const k = kind + ' ' + P; pat[k] = (pat[k] || 0) + 1; (ex[k] ??= []).length < 3 && ex[k].push(`#${slot} ${detail}`); };
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) note('missing', `${k}=${JSON.stringify(b[k]).slice(0, 80)}`);
      else if (!(k in b)) note('extra', `${k}=${JSON.stringify(a[k]).slice(0, 80)}`);
      else cmp(a[k], b[k], path + '.' + k, slot);
    }
  } else if (a !== b && !near(a, b)) note('value', `${JSON.stringify(a)} vs hx ${JSON.stringify(b)}`);
}
let warn = 0, n = 0;
for (let i = 0; i < 128; i++) {
  if (skip.has(i)) continue; n++;
  const pr = parsePresetDoc(fromBase64(b.presets[i].stream)).preset;
  const { hlx, warnings } = toHlx(pr, T, { deviceVersion: 0x03800000, name: b.presets[i].name.replace(/\0+$/, '') });
  warn += warnings.length; if (warnings.length && process.env.W) console.log(i, warnings);
  cmp(hlx.data.tone, d.presets[i].tone, 'tone', i);
}
console.log(`${n} presets, ${warn} warnings`);
for (const [k, c] of Object.entries(pat).sort((a, b) => b[1] - a[1])) console.log(c, k, '|', ex[k].join(' ; '));
