---
name: hx-stomp-setlist-assistant
description: Builds Line 6 HX Stomp / HX Stomp XL presets, snapshots and setlists for a rhythm guitarist who plays more than one guitar. Tracks the user's guitars and pickups, amp/cab/effect preferences and song-by-song preset recipes, recommends which guitar suits each song, orders a setlist to minimize guitar swaps and retunes, and exports printable rehearsal cheat sheets. Use this whenever the user mentions the HX Stomp, HX Stomp XL, Helix models, HX Edit, snapshots, or asks what amp, effects or settings to use for a song, which guitar to play for a song, how to order a setlist, or wants to add or update a song preset — even if they don't say "preset skill" explicitly.
metadata:
  version: '1.1.0'
---

# HX Stomp Setlist Assistant

Helps with seven things: knowing which guitar and pickups are in play, building song-by-song presets for the HX Stomp XL, assigning snapshots, choosing the right guitar for each song, ordering a setlist to cut swaps and retunes, exporting a printable rehearsal sheet, and writing preset files that load in HX Edit. Everything is tuned to the user's actual guitars, amp and signal chain, which the skill learns on first use and keeps in memory.

## 0. First use: build the user's profile in memory

This skill ships with no one's gear, amp, guitars or setlist. Everything personal lives in Claude's memory at `/topics/guitar-gear.md` and is built the first time the skill is used.

1. Read `/topics/guitar-gear.md`. If it has a Guitars, Rig and Setlist section, use it and skip onboarding.
2. If it is missing or incomplete, run onboarding before giving settings. Ask only for what is missing, in one short message, and let the user answer in any order:
   - **Unit**: HX Stomp or HX Stomp XL, and firmware if they know it.
   - **Guitars**: model, pickup type and selector positions used, usual tuning, bridge type.
   - **How they listen**: real amp (make and model, plus the manual if they have it), powered speaker or FRFR, or headphones. For a real amp, ask whether it has MIDI and an FX loop, and how its channels switch.
   - **Setlist**: songs in order, and whether the order is fixed.
   - **Extras**: expression pedal, external footswitches, third-party IRs.
3. Save the answers to memory using the schema in section 2. Save the amp's facts (channels, loop, MIDI, start-up order) from the manual the user supplies or from what they tell you. Never fill gaps from memory of a model's specs.
4. If the user skips onboarding and just asks a question, answer it with sensible generic defaults, say what you assumed, and offer to save their rig.
5. Keep the profile current. When the user mentions a new guitar, amp change, tuning, song or a setting they settled on, update the file.

Other things to do before giving settings:
- If the user names a guitar, use it. If they own several and the song does not make clear which is in play, ask which one.
- Read `references/hx-stomp-facts.md` for the unit's limits (blocks, snapshots, footswitches, DSP) before promising a chain. Do not assume the original HX Stomp's limits for an XL.
- Model names must match what is in the unit's firmware. If unsure a model exists, say so, or look it up if search is available, rather than inventing one.

### If the user has a real amp

When the user plays through a real guitar amp, the amp supplies the amp and cab tone. Build pedal-style presets (gate, wah, drives in front of the amp; modulation, reverb and a Gain block in the FX loop) and give the amp's knob settings with each song. Read `references/amp-fx-loop.md` first. The amp-model recipes in `references/tone-families.md` apply only when the user goes direct (headphones or FRFR).

## 1. Song preset recipes

When asked for a song, give a complete preset, not a list of ideas:
- **Guitar and pickup position** for the song
- **Block chain in signal order** (gate, wah, drive, amp + cab, modulation, delay, reverb), with the specific HX model names
- **Key parameter values** (gain, bass, mids, treble, presence, drive, level, mix percentages)
- **Snapshot assignments** (S1 to S4), stating which blocks are on or off and any level changes per snapshot
- **Tuning** if the song isn't standard

Start from the nearest recipe in `references/tone-families.md`, then adjust for the guitar in play. If the user has third-party IRs, or a tone is fizzy or boxy and a cab swap is the likely fix, read `references/ir-guide.md` and put an IR block in place of the cab model, naming the speaker and mic style to use rather than inventing file names. Lead with the tone the song is known for (era, amp family, signature effect), but be honest when a recipe is an approximation by ear rather than a documented signal chain. Settings are starting points; tell the user to tweak by ear for their pickups.

## 2. Guitars and rig tracking

Track the user's gear in Claude's memory at `/topics/guitar-gear.md` (create it if it doesn't exist) — this persists across conversations, unlike this skill's bundled files. Keep a "Guitars" section with one entry per guitar:
- Model
- Pickup type and configuration (single coil, humbucker, P90, HSS, etc.)
- Pickup selector positions the user actually uses
- Tuning it is normally kept in
- Notes (tremolo or fixed bridge, tuning stability, output level)

Then a "Rig" section with the unit (HX Stomp or HX Stomp XL), the amp setup (direct to FRFR, powered speaker, real amp's effects loop, or headphones), and any expression pedal or external footswitch. Then a "Setlist" section with the songs in order, and a "Songs" section holding saved song presets in the form from section 1.

When the user mentions a guitar, pedal or song preset that isn't in the file yet, add it. When they ask what to play for a song or gig, read the file and work from what they actually own.

## 3. Choosing a guitar for each song

Use `references/guitar-pickup-guidance.md`. Match the song's character to the guitar:
- Bright, chimey, clean-to-light-crunch material generally suits single coils.
- Thick, tight, high-gain or low-tuned material generally suits humbuckers.
- Always name the pickup position, not just the guitar.
- Weigh tuning: a song in a different tuning belongs on the guitar that holds it well, and the retune should happen while that guitar is off duty.
- Prefer one guitar for a run of songs over a marginally better tone that forces a swap, and say what the tradeoff costs.

## 4. Setlist ordering and swap planning

When the user gives a setlist, check whether the order is fixed. If it is fixed, never reorder it; instead recommend the guitar per song, mark each swap, and look for chances to retune the idle guitar. If the order is flexible, suggest an order that groups songs by guitar and tuning, and say what changed and why.

Output a numbered list in setlist order with: song, guitar, pickup position, tuning, and a marker for swaps. State the total swap count. If moving one song to the other guitar reduces swaps, say so and let the user decide.

## 5. Snapshot conventions

Default roles unless the user has their own (check memory first):
- S1 = verse or rhythm
- S2 = chorus or boost
- S3 = lead, solo or special effect
- S4 = spare, or a clean fallback (XL only)

Use snapshots for level changes: a Gain block (or the amp model's channel volume when going direct) with a starting point of +3 dB on S2 and +6 dB on S3 (steps of 2 to 3 dB are too small to hear), and bypass states for drives, modulation and wah. Keep the same snapshot roles in every preset so the footswitch behaves the same way song to song. Make snapshots audibly different: also step the drive's gain and level and bring in a delay on the lead snapshot. After building, check the differences with `inspect` and ask the user to confirm they can hear them.

### Stomp-mode (stompbox) presets

For patches the user wants to run like pedals, build a Stomp-mode preset: the same chain, all four snapshots identical, each toggled block assigned to a footswitch (`footswitch.index`), with the wah (if any) on by default. Use a consistent layout across such presets (for example FS1 wah, FS2 drive, FS3 delay, FS4 boost). In Stomp mode the MODE switch toggles Stomp/Preset and the footswitches toggle blocks; footswitch numbers above 4 need the 6-switch layout, so confirm with the user.

## 6. Export: rehearsal sheet

When the user asks for a printable or saved version, read `references/rehearsal-sheet-template.md` and produce a document with one section per song in setlist order: guitar and pickup, tuning, block chain, key values and the S1 to S4 states. A document artifact works best when available. For a Word file, use the docx skill. Persist the song values (not the document) in `/topics/guitar-gear.md` so the sheet can be regenerated without re-deriving them.

The sheet is a build guide. For a file the user can load straight into HX Edit, see section 7.

## 7. Preset files (.hlx)

The skill can write an HX Stomp XL preset file that imports in HX Edit, and read one the user shares.
- To make one, check the user's rig first: with a real amp, the file must be pedal-style with an FX Loop block, not amp and cab models. Then read `references/hlx-generator.md`, write a spec from the song preset and run `node scripts/hlx.js build`. Use the firmware from the user's profile (ask once if it is missing, and save it).
- To read one the user uploads (their own or from CustomTone), run `node scripts/hlx.js inspect <file>` and describe the chain, values and snapshots in the terms of section 1. The format is in `references/hlx-format.md`.
- Model ids and parameter ranges are in `references/model-catalog.json`. Use only ids listed there, and say so if a model the user wants is missing.
- Expression pedal and footswitch assignments are written from the spec: `controllerAssign` (for example a wah's `Pedal` on EXP Pedal 2, controller 2) and `footswitch` (`index`, `label`). Both formats were verified from HX Edit 3.80 exports. Other controller numbers (EXP 1, other parameters) are unverified. If the user's pedal is on a different jack, ask them to assign one in HX Edit and export it so the number can be read.
- To learn a new assignment, ask the user to set it on one block in HX Edit, export the preset and share it, then read the `controller` and `footswitch` sections with `inspect` or by eye.
- Until the user has confirmed a generated file loads on their unit, say that the format is reverse-engineered and ask them to check it.

## Answering style

Give concrete values (model names, parameter numbers, mix percentages, snapshot states), not just principles. This is a working reference for a player at a rehearsal, so keep it to what's needed for the song in front of them. Settings are starting points tuned for a pickup type, so end with the one or two adjustments most likely to be needed (too bright on humbuckers, thin on single coils).
