#!/usr/bin/env node
// Convert a "Back up all presets" file into one .hlx per stored preset.
//   node tools/backup-to-hlx.mjs <backup.json> <out-dir> [--firmware 3.80]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parsePresetDoc } from '../src/protocol.js';
import { fromBase64 } from '../src/backup.js';
import { toHlx, hlxFileName } from '../src/hlx.js';

const [backupPath, outDir = 'hlx'] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--firmware');
const fwArg = process.argv.indexOf('--firmware');
const firmware = fwArg > 0 ? process.argv[fwArg + 1] : '3.80';
const [maj, min] = firmware.split('.').map((x) => parseInt(x, 16));
const deviceVersion = (maj << 24) | (min << 16);
if (!backupPath) { console.error('usage: backup-to-hlx.mjs <backup.json> <out-dir> [--firmware 3.80]'); process.exit(2); }

const table = JSON.parse(readFileSync(new URL('../data/helix-models.json', import.meta.url)));
const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
mkdirSync(outDir, { recursive: true });
let n = 0, noted = 0;
for (const p of backup.presets) {
  if (p.empty) continue;
  const name = p.name.replace(/\0+$/, '');
  const { preset } = parsePresetDoc(fromBase64(p.stream));
  const { hlx, warnings } = toHlx(preset, table, { name, deviceVersion });
  writeFileSync(join(outDir, hlxFileName(name, p.label)), JSON.stringify(hlx, null, 2));
  n++;
  if (warnings.length) { noted++; for (const w of warnings) console.log(`${p.label} ${name}: ${w}`); }
}
console.log(`${n} presets written to ${outDir}${noted ? `, ${noted} with notes` : ''}`);
