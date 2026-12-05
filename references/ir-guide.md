# IR (impulse response) guide

Third-party cab IRs load into the IR block in HX Edit and replace the built-in cab model. Use this when the user asks about IRs, or when a tone is fizzy, boxy or too bright and a cab swap is the likely fix.

## File requirements (from Line 6's support article)
- WAV only, mono, 24-bit, 48 kHz
- No more than 2,048 samples. Longer files can fail to import with an "out of memory" error. Trim or resample in a DAW or IR tool first.
- Per the owner's manual, the XL stores up to 128 IRs at a time, with a limit of one 2048-sample IR block per preset (or two 1024-sample IR blocks).

## Using an IR in a preset
- Import the WAV files in HX Edit, then add an IR block and pick the file.
- Set the amp to no cab, or use an amp-only model, and put the IR block right after it. This frees DSP.
- Keep the IR block's mic/room settings simple at first. Judge by ear at gig volume, not at bedroom volume.

## Starter set for someone starting from scratch
Download a few free packs, not dozens. These come from a roundup of free providers, and the roundup did not say which cabs each contains, so check the pack contents before relying on them.
- Free Celestion Impulse Responses (look for Greenback and Vintage 30 style speakers)
- Free Redwirez IR Library
- Kalthallen Cabs Free
- Line 6 Allure IR pack (made for the platform, so a safe format check)

Other free providers named in the same roundup: Soundwoofer, God's Cab (Wilkinson Audio), GuitarHack Impulses, faIR Modern Rock, SNB Impulse Response Files, Albrecht Productions.

## Song-to-speaker plan
Match each song's character to a speaker flavor (for example, a 4x12 V30 for tight modern rock, a 4x12 Greenback for classic crunch, an open-back 1x12 for clean or country, a brighter 2x12 for jangly rhythm). Keep a table of song, speaker flavor and chosen file in memory once the user has downloaded packs. Until then, use the built-in cab from tone-families.md.

## Workflow for the user
1. Download two or three packs. Convert any that do not meet the file requirements.
2. Import a handful into HX Edit, not the whole pack.
3. Build one preset (a Greenback IR on the Brit J800 preset is a good first test) and compare with the built-in cab at the same level.
4. Keep the winners, and record the chosen file name per song in `/topics/guitar-gear.md`.

## Rules for this skill
- Name the speaker and mic style to look for. Do not invent file names from a pack that has not been verified.
- Say so plainly if a pack's contents could not be checked.
- This skill cannot download the files or load them into the unit. The user imports them in HX Edit.
