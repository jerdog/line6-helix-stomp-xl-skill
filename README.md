# Line 6 HX Stomp XL setlist skill

A Claude skill for building Line 6 HX Stomp / HX Stomp XL presets and snapshots for a rhythm guitarist who plays more than one guitar. It recommends a guitar for each song, plans a setlist with the fewest guitar swaps and retunes, and builds song presets, including pedal-style presets for a real guitar amp through the HX Stomp's FX loop (four-cable method).

## What is in it
- `SKILL.md`: how the skill works, first-use onboarding, and when it triggers.
- `references/hx-stomp-facts.md`: unit limits, presets, Global Settings, snapshots, Input and Output blocks, Horizon Gate and reverb notes.
- `references/amp-fx-loop.md`: playing through a real amp with the four-cable method, and how to profile an amp from its manual.
- `references/tone-families.md`, `guitar-pickup-guidance.md`, `ir-guide.md`, `rehearsal-sheet-template.md`: amp-model recipes (for going direct), pickup guidance, IR notes and a rehearsal sheet template.

## Use
Add the folder as a Claude skill and mention the HX Stomp, snapshots or a song. On first use the skill asks about your unit, guitars, amp and setlist and saves them to Claude's memory (`/topics/guitar-gear.md`). Nothing personal is stored in this repo. Settings are starting points set by ear, not factory values.
