# Generating a preset file

Use this when the user wants a loadable preset file for a song instead of, or as well as, a build guide. The tool is `scripts/hlx.js` (Node 18 or later, no dependencies). The file format is in `hlx-format.md`.

## Workflow

1. Work out the preset as usual (SKILL.md section 1): block chain, values, snapshots. **Check the user's rig first.** If they play through a real amp, build a pedal-style preset with no amp or cab blocks and an FX Loop block (`HD2_FXLoopMono1`) for the four-cable method (`amp-fx-loop.md`). The amp's own channel supplies the distortion. Use amp and cab models only for headphones or FRFR.
2. Check the chain fits: at most 8 blocks (an amp and its cab are two blocks), at most 4 snapshots, at most 64 snapshot-controlled parameters.
3. Find each model id: `node scripts/hlx.js models <category> <text>`, for example `models amp plexi`. Categories: amp, cab, send_return, distortion, dynamics, eq, filter, modulation, pitch_synth, reverb, delay, volume_pan, wah. Use only ids that the catalog lists. If a model the user wants is missing, say so and pick the closest listed one.
4. Write a spec (below) and run `node scripts/hlx.js build song.spec.json -o "Song Name.hlx"`. It refuses a spec with an unknown model, an unknown parameter, a value out of range, more than 8 blocks or a name over 16 characters, and says which.
5. Check the result with `node scripts/hlx.js inspect "Song Name.hlx"` and give the user the file.
6. Tell the user how to load it: in HX Edit, select an empty preset slot, then File > Import Preset (or drag the file onto the slot), and save. Footswitch and expression pedal assignments are not in the file, so set them after import.
7. The first time, ask the user to confirm the file loaded and sounded right, and note the firmware that worked in `/topics/guitar-gear.md`.

If the skill runs where code cannot be run, write the preset JSON directly following `hlx-format.md`, starting from `examples/punk-rhythm.hlx`.

## Spec

```json
{
  "name": "Punk Rhythm",
  "firmware": "3.80",
  "tempo": 160,
  "band": "optional", "song": "optional", "author": "optional",
  "inputGate": { "enabled": false, "threshold": -48, "decay": 0.5 },
  "currentSnapshot": 0,
  "snapshots": [ { "name": "Verse" }, { "name": "Chorus" }, { "name": "Lead" }, { "name": "Clean" } ],
  "blocks": [
    { "model": "HD2_DistScream808", "on": [true, true, true, false], "params": { "Gain": 0.2, "Level": 0.6 } },
    { "model": "HD2_AmpCaliRectifire", "params": { "Treble": 0.6 },
      "snapshotParams": { "Drive": [0.5, 0.5, 0.55, 0.15] } },
    { "model": "HD2_CabMicIr_4x12CaliV30" },
    { "model": "HD2_VolPanGain", "snapshotParams": { "Gain": [0, 2, 3, 0] } }
  ]
}
```

| Field | Meaning |
|---|---|
| `name` | Preset name, 16 characters at most |
| `firmware` | The unit's firmware, from the user's profile. Default 3.80. `HD2_CabMicIr_*` cabs need 3.50 or later |
| `snapshots` | 1 to 4 snapshots, each with `name` and optional `ledcolor` and `tempo` |
| `blocks` | In signal order on path A. Position is the order in the list |
| `blocks[].params` | Fixed values. Anything left out uses the model's default from the catalog |
| `blocks[].on` | `true`/`false` for all snapshots, or one value per snapshot. Default on |
| `blocks[].snapshotParams` | Parameters that change per snapshot, one value per snapshot. These are assigned to the snapshot controller automatically |
| `blocks[].controllerAssign` | Fixed hardware controller per parameter, e.g. `{ "Pedal": 2 }` assigns a wah Position to EXP Pedal 2 (verified from an HX Edit export). |
| `blocks[].footswitch` | Footswitch assignment for the block's bypass: `{ "index": 1, "label": "Scream 808" }` (index = footswitch number; optional `ledcolor`, `momentary`). Verified from an HX Edit export |
| `blocks[].stereo`, `trails` | Override the model's mono/stereo or trails setting |
| `blocks[].attrs` | Extra `@` attributes, for example `{ "mic": 6 }` on a legacy cab |
| `inputGate` | The Input block's own gate. Leave it off when a Horizon Gate block is used |

## Converting values

Values go in the stored units, not the numbers on the unit's screen:
- A knob shown as 0 to 10: divide by 10 (Drive 5.5 is `0.55`).
- A percent (Mix 15%): divide by 100 (`0.15`).
- Levels, the Gain block and EQ bands: dB as shown (`-2.2`, `3`).
- Frequencies in Hz, times in seconds, switches `true`/`false`, choices as a number.

The catalog gives each parameter's range: `node scripts/hlx.js models amp Rectifire` lists the names, and `references/model-catalog.json` has `[default, min, max]`.

## Snapshot level changes

Following SKILL.md section 5, put a Gain block (`HD2_VolPanGain`) near the end with `snapshotParams: { "Gain": [0, 2, 3, 0] }` for +2 dB on S2 and +3 dB on S3, or use the amp's `ChVol`. Bypass changes go in `on`.

## Examples

- `examples/offspring-gone-away.spec.json` rebuilds `patches/OffspringGoneAwa.hlx`, a real HX Stomp XL preset from CustomTone.
- `examples/punk-rhythm.spec.json` and its output `examples/punk-rhythm.hlx` follow the modern punk recipe in `tone-families.md`, for going direct. `examples/punk-rhythm.hx-edit-3.80-export.hlx` is the same file after an import into an HX Stomp XL on 3.80 and an export back out; the generator's output matches it (`npm test`).
- `examples/punk-rhythm-4cm.spec.json` is the same song for a real amp with the four-cable method: gate and Scream 808 in front of the amp, FX Loop, then a Gain block and Plate reverb in the amp's loop.

Run `npm test` after changing the generator.
