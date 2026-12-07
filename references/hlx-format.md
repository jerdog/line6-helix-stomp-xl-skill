# HX Stomp XL preset file format (.hlx)

Read this before writing or editing a preset file by hand. To make one, use the generator described in `hlx-generator.md` instead; it applies every rule below.

What this is based on:
- A generated preset imported into Jeremy's HX Stomp XL on firmware 3.80 and exported back out of HX Edit unchanged (`examples/punk-rhythm.hx-edit-3.80-export.hlx`).
- An HX Stomp XL preset exported by HX Edit 3.15 and shared on CustomTone (`patches/OffspringGoneAwa.hlx`). The generator rebuilds it field for field (see `scripts/hlx.test.js`).
- Helix Floor exports and per-model block exports published in [sensorium/phelix](https://github.com/sensorium/phelix), used for model ids, parameter names, defaults and ranges.
- The HX Stomp XL owner's manual for the limits.

Line 6 does not publish this format. Anything marked *unverified* has not been tested on a unit.

## The file

A `.hlx` file is one UTF-8 JSON object with no line breaks. HX Edit writes keys in alphabetical order. It does not need to be pretty-printed and it has no checksum.

```
{
  "data": {
    "device": 2162699,              // HX Stomp XL
    "device_version": 51707904,     // firmware the preset was saved with
    "meta": { ... },
    "tone": { ... }
  },
  "meta": { "original": 0, "pbn": 0, "premium": 0 },
  "schema": "L6Preset",
  "version": 6
}
```

### Device ids

| Device | `data.device` | Source |
|---|---|---|
| HX Stomp XL | 2162699 | sample preset |
| Helix Floor | 2162692 | phelix templates |

Other HX devices have their own ids. HX Edit refuses or converts a preset made for another device, so always write 2162699 for the XL.

### Firmware number

`device_version` and `meta.appversion` hold the firmware as four bytes, where each byte is written as two hex digits that read like the decimal version: 3.15 is `0x03150000` (51707904) and 3.80 is `0x03800000` (58720256). A preset saved with newer firmware than the unit runs, or one using a model newer than the unit's firmware, may not load. Set the generator's `firmware` to the version on the unit.

### `data.meta`

| Key | Meaning |
|---|---|
| `name` | Preset name, up to 16 characters |
| `application`, `appversion` | `"HX Edit"` and the firmware number |
| `modifieddate` | Unix time in seconds |
| `author`, `band`, `song` | Optional free text (CustomTone fields) |
| `build_sha`, `tnid` | HX Edit build and CustomTone id. Optional; leave out |

## `data.tone`

| Key | What it holds |
|---|---|
| `dsp0` | Every block in the preset, plus input, output, split and join |
| `dsp1` | Empty `{}` on the HX Stomp XL (it has one DSP; Helix Floor uses both) |
| `controller` | Which parameters are assigned to a controller (snapshots, expression) |
| `snapshot0` to `snapshot3` | Four snapshots |
| `global` | Tempo, current snapshot, routing topology, editor cursor |
| `variax` | Variax guitar settings; copy the defaults |

Helix Floor files also have `footswitch`, `commandInst*`, `dt*` and `powercab*`, and eight snapshots. The XL sample has none of those.

### Blocks: `dsp0.block0` to `dsp0.block7`

Up to eight processing blocks, named `block0` upward. Each one:

| Key | Meaning |
|---|---|
| `@model` | Model id, for example `HD2_AmpCaliIVLead` (see `model-catalog.json`) |
| `@type` | Block kind: 0 effect, 1 amp (cab in its own block), 2 cab, 3 amp with cab in the same block, 7 delay or reverb |
| `@path` | 0 for path A, 1 for path B |
| `@position` | Slot on the path, 0 to 7 |
| `@enabled` | On or bypassed in the current snapshot |
| `@no_snapshot_bypass` | `false`, so snapshots store the bypass state |
| `@stereo` | Mono or stereo version of the model (effects that have both) |
| `@trails` | Delay and reverb trails |
| `@bypassvolume` | Amps only, 1 |
| `@mic` | Legacy cabs only (pre-3.50 ids like `HD2_Cab4X12CaliV30`): mic number |
| `@favorite` | HX Edit favorite marker; optional |
| `@snapshot_disable` | (in `controller` entries) `false`; written by 3.80 exports, not 3.15 |
| everything else | The model's parameters, by name |

Type 3 (amp plus cab in one block) points at a separate `cab0` object with `@cab`. The sample uses type 1 with a separate cab block, and so does the generator, because it is simpler and costs the same block count on the XL. Newer cab ids (`HD2_CabMicIr_*`, firmware 3.50 and later) take `Mic`, `Angle`, `Position` and `Distance` as parameters instead of `@mic`.

### Parameter values

Values are stored in the model's own units, not as they show on the unit's screen:

| Shown on the unit | Stored | Example |
|---|---|---|
| Knob 0 to 10 | 0 to 1 | Gain 4.5 is `0.45` |
| Mix or percent | 0 to 1 | Mix 36% is `0.36` |
| Level, Gain block, EQ bands | dB | `-2.2`, Gain block -120 to +12 |
| Frequency | Hz | `HighCut: 8000` |
| Time | seconds | `Predelay: 0.011` |
| Switch | `true` / `false` | `TempoSync1: false` |
| Choice (mode, wave, note value) | integer index | `WaveShape: 2`, `SyncSelect1: 6` |

`model-catalog.json` lists each parameter's default and its min and max. Graphic EQ band names spell decimal points with `p`, as in `31p25Hz` and `62p5Hz`.

### Input, output, split and join

These are always present in `dsp0`, even on a single-path preset:

```
"inputA":  { "@model": "HelixStomp_AppDSPFlowInput", "@input": 1, "noiseGate": true, "threshold": -70, "decay": 0.107 }
"inputB":  { "@model": "HelixStomp_AppDSPFlowInput", "@input": 0, "noiseGate": false, "threshold": -48, "decay": 0.5 }
"outputA": { "@model": "HelixStomp_AppDSPFlowOutputMain", "@output": 1, "gain": 0, "pan": 0.5 }
"outputB": { "@model": "HelixStomp_AppDSPFlowOutputSend", "@output": 0, "Type": true, "gain": 0, "pan": 0.5 }
"split":   { "@model": "HD2_AppDSPFlowSplitY", "@position": 0, "@enabled": true, "BalanceA": 0.5, "BalanceB": 0.5, "bypass": false, ... }
"join":    { "@model": "HD2_AppDSPFlowJoin", "@position": 8, "@enabled": true, "A Level": 0, "B Level": 0, ... }
```

`@input: 1` is Main L/R and `@input: 0` means no input on path B. `inputA`'s noise gate is the Input block's gate. Other split models are `HD2_AppDSPFlowSplitAB`, `HD2_AppDSPFlowSplitDyn` and `HD2_AppDSPFlowSplitXOver`. `global.@topology0` is `"A"` for a single path. *Unverified:* the topology values for a split preset and the `@input` numbers for the Return jacks.

### Controllers and snapshot values

A parameter only changes per snapshot if it is assigned to the snapshot controller. That assignment lives in `tone.controller`:

```
"controller": { "dsp0": { "block2": {
  "ChVol": { "@controller": 12, "@min": 0, "@max": 1 }
} } }
```

On the HX Stomp XL the snapshot controller is **12**. Helix Floor uses 19 for the same thing, so do not copy controller numbers between devices. `@min`/`@max` are the parameter's range. Up to 64 parameters per preset can be snapshot-controlled. **Expression pedal 2** is controller **2**, verified from a 3.80 export where a wah's `Pedal` was set to EXP Pedal 2: `"Pedal": { "@controller": 2, "@min": 0, "@max": 1, "@snapshot_disable": false }`, with each snapshot's `controllers` holding a `@value` for that parameter. EXP 1 is *unverified* (probably 1).

### Footswitch assignments

A block's bypass can be assigned to a footswitch in `tone.footswitch` (verified from a 3.80 export):

```
"footswitch": { "dsp0": { "block1": {
  "@fs_label": "Scream 808", "@fs_enabled": true, "@fs_index": 1,
  "@fs_ledcolor": 13676288, "@fs_primary": true, "@fs_momentary": false
} } }
```

`@fs_index` is the footswitch number. Other LED colour values are *unverified*.

### Snapshots: `snapshot0` to `snapshot3`

```
"snapshot1": {
  "@name": "Clean", "@custom_name": true, "@ledcolor": 1,
  "@pedalstate": 0, "@tempo": 120, "@valid": true,
  "blocks": { "dsp0": { "block0": true, "block1": true, ... } },
  "controllers": { "dsp0": { "block2": {
    "ChVol": { "@fs_enabled": false, "@value": 0.4 }
  } } }
}
```

- `blocks` holds every block's on/off state for that snapshot.
- `controllers` holds a value for every parameter assigned to controller 12.
- `global.@current_snapshot` is the snapshot the preset opens on. Each block's `@enabled` and each snapshot-controlled parameter's value in the block must match that snapshot.
- `@ledcolor`: 0 is the default. The sample uses 1 and 2; the color each number stands for is *unverified*.
- Set `@valid: false` on snapshots that are not used.

### `global`

```
"@model": "@global_params", "@current_snapshot": 0, "@tempo": 120,
"@topology0": "A", "@topology1": 0, "@pedalstate": 2,
"@cursor_dsp": 0, "@cursor_path": 0, "@cursor_position": 2, "@cursor_group": "block2",
"@guitarinputZ": 0, "@guitarpad": 0, "@DtSelect": 2,
"@PowercabMode": 0, "@PowercabSelect": 2, "@PowercabVoicing": 0
```

The cursor fields only choose which block HX Edit selects when the preset opens. `@guitarinputZ` 0 is In-Z Auto.

### FX Loop block

`HD2_FXLoopMono1`, `@type` 7, with `Send` and `Return` trims in dB, `Mix` 0 to 1 and `@trails`. Seen in an HX Stomp export on 3.80; it is the block the four-cable method needs. The stereo and right-side loop ids are *unverified*.

## What the generator does not cover yet

- A second path (path B), amp+cab type 3 blocks, IR blocks.
- Expression pedals other than EXP 2, and per-footswitch settings other than index, label, colour and momentary.
- Models missing from `model-catalog.json`. The catalog came from Helix Floor exports, so it holds most but not all models, and it does not say which firmware added each one.
