# HX Stomp / HX Stomp XL facts

Read this before promising a chain or a snapshot layout. Verify against Line 6's official specs if a user's unit or firmware seems to differ.

## Unit limits

| | HX Stomp | HX Stomp XL |
|---|---|---|
| Blocks per preset | 8 | 8 (plus Input, Output, and Split/Join when there are two paths) |
| Snapshots per preset | 3 | 4 |
| Footswitches | 3 | 8 |
| Signal paths | Two paths (one split) | Two paths (one split) |

- Every block (amp, cab, effect, looper) uses DSP, and the unit has a fixed DSP budget. Heavy amps, reverbs and some pitch effects use more. If HX Edit shows the DSP meter near full, drop a block or choose a lighter model.
- An amp and a cab may be separate blocks, or an amp can be a combined amp+cab model that uses one block. Check which the chosen model uses when counting blocks.
- Parallel paths (for example a clean amp and a dirty amp) double the amp DSP cost, so use them sparingly.

## Snapshots

- The XL manual says: "Each preset in HX Stomp XL can accommodate up to eight blocks." The XL's advantage is more footswitches and a fourth snapshot, not more blocks.

- A snapshot stores block bypass states and any parameter assigned to snapshot control. A parameter is only remembered per snapshot if it is set as snapshot-controlled in HX Edit.
- Amp Ch Vol is the usual way to change level between snapshots.
- Footswitch Mode decides what FS1 to FS4 do. In Snapshot mode they recall snapshots; in Stomp mode they toggle blocks. The XL's extra footswitches can keep block toggles on a different row from snapshots.

## Presets (from the HX Stomp XL owner's manual the user supplied)

- The XL stores 128 presets, shown as 32 banks of four (01A to 32D), or numbered 000 to 127 if Global Settings > Preferences > Preset Number is changed. The XL has one setlist: all 128 presets. HX Edit's File > Export Setlist and Import Setlist save and restore all 128 at once as a `.hls` file (see `hls-format.md`); there is no second setlist to switch to on the unit. For a gig, put the set's presets in consecutive slots in song order and step through them with the preset footswitches.
- Each preset has four snapshots, saved automatically with the preset.
- Preset names are short, so use the song number and title or an abbreviation.

## Global Settings (from the manual)

- Open it on the unit: press both PAGE buttons together to open the Menu, press PAGE once more to reach the next menu page, then press Knob 2 (Global Settings). The first menu page shows Bypass Assign, Controller Assign and Command Center.
- Turn the Upper Knob to choose a submenu. Ins/Outs page 1 has Input Level (Knob 1), Output Level (Knob 2) and Send/Return L (Knob 3). Defaults are Inst for all three.
- For the 4-cable method into an amp's instrument-level FX return, Output Level is Inst, and for a line-level return it is Line. Send/Return L is Inst for an FX loop for stompboxes.
- Ins/Outs page 2 has Return Type. The Return jacks must be set to work for Return and FX Loop blocks, not as a stereo Aux In.
- The manual's text did not say where Global Settings is in HX Edit.

## Practical limits

- Single-coil guitars pick up more hum under high gain. A gate block at the front of the chain helps. The Horizon Gate is a common choice.
- Cab IR or cab model choice changes perceived brightness more than amp EQ does. If a tone is too bright or fizzy, try a different cab before moving the treble.
- Output setup matters. A preset built for FRFR or headphones will sound different through a guitar amp's input or effects return, so ask how the unit is connected when tone complaints come up.

## Snapshots: what is and is not stored (from the manual, confirmed in use)
- Block bypass states are stored per snapshot automatically (each block's Snapshot Bypass is On by default).
- A parameter changes per snapshot only if the Snapshots controller is assigned to it (Controller Assign, controller Snapshot; on the unit, push and turn the knob and the value turns white). Up to 64 per preset. Gain block level steps and Scream Level changes need this.
- An unvisited snapshot looks identical to the one it was copied from until you edit it.
- Global Settings > Preferences > Snapshot Edits: Recall (default) keeps edits when jumping between snapshots; Discard loses them unless the preset is saved first.
- Gain block range reaches +12 dB.

## Input and Output blocks
- Input block source: Main L/R (normal). Return L/R is not selectable when a Return or FX Loop block uses the Return input. Leave the Input block's own gate Off when a Horizon Gate block is used. In-Z Auto is a fine start.
- Output block for a mono 4-cable-method loop: Main L/R, Pan Center, Level 0 dB (trim here if the loop returns too hot or quiet). Main L/R + Send L/R is for a second parallel path.

## Horizon Gate (reported from testing)
- Parameters: Mode (Bass/Guitar), Sensitivity, Gate Range (Authentic/Extended), Level. The manual does not describe them.
- In one test, Sensitivity 8.5 cut notes off early and 1.5 let notes decay for about 3 seconds. Lower Sensitivity gates less, so raise it only if hum returns (single coils at high gain). Tune by ear and treat these numbers as examples.

## Reverb model lists seen in HX Edit
- Mono/Stereo: Dynamic Hall, Dynamic Plate, Dynamic Room, Dynamic Ambience, Dynamic Bloom, Shimmer, Hot Springs, Nonlinear, Glitz, Ganymede, Searchlights, Plateaus, Double Tank.
- Legacy: Plate, Room, Chamber, Hall, Echo, Tile, Cave, Ducking, Octo, '63 Spring, Spring, Particle Verb.
- Scream 808 parameters are Gain, Tone, Level (not Drive).
