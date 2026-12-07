# Playing through a real guitar amp with the HX Stomp XL

Read this when the user plays through a real amp (rather than FRFR or headphones), or asks about amp knobs, the amp's effects loop, or amp channel switching. With a real amp the amp supplies the amp and cab tone, so presets are pedal-style: no amp or cab models.

## First use: find out what amp they have
- Ask the make and model, and ask for the amp's manual or a link if they have it. Read it before giving panel-specific advice. Do not assume a model's controls, channel labels or loop behavior from memory.
- Record an amp profile in memory (in `/topics/guitar-gear.md`): channels and how they switch (front panel, footswitch, MIDI), the FX loop type (series or parallel) and its on/off switch, any MIDI input, EQ layout (shared or per channel), and the amp's start-up order from the manual.
- Check for a MIDI input before proposing MIDI channel switching. Without one, the Stomp cannot change channels, and channel changes need the amp's footswitch or a single-channel plan.
- Say which amp facts come from the manual and which are starting points set by ear. Do not invent factory settings.

## Four-cable method (4CM)
1. Guitar to Stomp Input. The guitar never plugs into the amp.
2. Stomp Send to amp Input.
3. Amp FX Send to Stomp Return L/Mono.
4. Stomp Out L/Mono to amp FX Return.

Add the mono FX Loop block in HX Edit (Send/Return > Mono > FX Loop). Blocks before it (gate, wah, drives, boosts) feed the amp input. Blocks after it (modulation, delay, reverb, a Gain block for level steps) run in the amp's loop. The amp's FX loop switch must be on, or the Stomp's post-loop blocks are silent. Global Settings > Ins/Outs levels start at Inst for all three, with Line as the next thing to try if the loop is weak or harsh, and Return Type set for Return and FX Loop blocks. See hx-stomp-facts.md.

## Presets with a real amp
- A typical chain: Horizon Gate, [wah], [drives], FX Loop, [mod], Reverb, Gain block. Keep the amp's own reverb at zero if the Stomp supplies it.
- The amp cannot change gain per snapshot, so snapshots change blocks only: drives, wah, modulation, and a Gain block in the loop for level steps (for example 0, +2, +3 dB).
- A single amp channel cannot be both clean and crunchy, so for a clean-to-crunch song, roll the guitar volume back for the clean part.
- If channel switching is awkward mid-set, offer a single-channel plan: one channel and one EQ for the whole set, with a drive block for the heavier songs.
- Match the volume of any channels used in a set so a channel switch does not change loudness. Shared EQ knobs interact, so change them only at a guitar swap.
- Amp knob values are starting points set by ear. Give them per song.

## Set-and-forget amp
If the user wants to set the amp once and only use its footswitch for channels, keep all level and tone changes in the Stomp: drive Level, a Gain block, and the drive's tone control. Pick the pedal for the sound the song needs: a Tube Screamer style (Scream 808) tightens and pushes the amp; a Marshall-in-a-box (Legendary Drive, the Guv'nor) for classic Marshall crunch; an MXR Distortion+ style (Deez One Vintage) for tight punk; an OCD style (Compulsive Drive) for open, dynamic rock; a Klon style (Minotaur) for transparent grit; a Boss HM-2 style (Swedish Chainsaw) for Seattle grunge. Tell the user that drive levels differ and need one level-match against the amp, adjusted on the Stomp block, never the amp.

## Amp safety
- Follow the amp's manual for start-up and shut-down. For valve amps this usually means: speaker connected to the right impedance, volumes at zero, power on, wait for the valves to warm up, then standby on; and standby off before power off. Never run a valve amp without a speaker load.
- Going direct (headphones, FRFR) uses the amp-model recipes in tone-families.md instead.
