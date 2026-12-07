# Line 6 HX Stomp XL setlist skill

A Claude skill for building Line 6 HX Stomp / HX Stomp XL presets and snapshots for a rhythm guitarist who plays more than one guitar. It recommends a guitar for each song, plans a setlist with the fewest guitar swaps and retunes, and builds song presets, including pedal-style presets for a real guitar amp through the HX Stomp's FX loop (four-cable method).

## What is in it
- `SKILL.md`: how the skill works, first-use onboarding, and when it triggers.
- `references/hx-stomp-facts.md`: unit limits, presets, Global Settings, snapshots, Input and Output blocks, Horizon Gate and reverb notes.
- `references/amp-fx-loop.md`: playing through a real amp with the four-cable method, and how to profile an amp from its manual.
- `references/hlx-format.md`: the `.hlx` preset file format, reverse-engineered from real exports.
- `references/hls-format.md` and `scripts/hls.js`: the `.hls` setlist file (all 128 presets) that HX Edit exports and imports; list, unpack and pack one.
- `references/hlx-generator.md` and `scripts/hlx.js`: build a preset file from a short JSON spec, inspect an existing one, and search model ids (`references/model-catalog.json`).
- `examples/`: specs and generated presets. `patches/`: presets downloaded from CustomTone.
- `references/tone-families.md`, `guitar-pickup-guidance.md`, `ir-guide.md`, `rehearsal-sheet-template.md`: amp-model recipes (for going direct), pickup guidance, IR notes and a rehearsal sheet template.

## Use
Add the folder as a Claude skill and mention the HX Stomp, snapshots or a song. On first use the skill asks about your unit, guitars, amp and setlist and saves them to Claude's memory (`/topics/guitar-gear.md`). Nothing personal is stored in this repo. Settings are starting points set by ear, not factory values.

## Preset files

```
node scripts/hlx.js models amp rectifire          # find model ids
node scripts/hlx.js build examples/punk-rhythm.spec.json -o "Punk Rhythm.hlx"
node scripts/hlx.js inspect patches/OffspringGoneAwa.hlx
npm test
```

Import the `.hlx` in HX Edit (File > Import Preset).

## Setlist files

```
node scripts/hls.js list backup.hls                 # what is in each slot (01A-32D)
node scripts/hls.js unpack backup.hls -o backup/    # one .hlx per slot + setlist.json
node scripts/hls.js pack gig.json -o Gig.hls        # build a setlist (see references/hls-format.md)
```

File > Import Setlist in HX Edit replaces all 128 presets on the unit, so export a backup first and use it as the manifest's `base`.

Line 6 does not publish either format, so check a generated preset or setlist on your unit before a gig. The model catalog was built with `scripts/build-catalog.js` from HX Edit block exports published in [sensorium/phelix](https://github.com/sensorium/phelix) (GPL-3.0).
