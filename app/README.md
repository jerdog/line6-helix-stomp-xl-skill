# Stomp XL Link (phone app)

A web app that talks to the HX Stomp XL over USB from Chrome on Android, using WebUSB.
Live at https://stomp-xl-link.pages.dev.

It is **read-only** so far. It connects, lists the presets, shows what is in any preset (blocks,
tempo, snapshots), saves any preset as an HX Edit `.hlx` file, and backs up every stored preset
to one file on the phone. Presets are read in
place (op 4), so the pedal keeps playing whatever it is on. It never sends a select, save, write or
firmware command; the simulated-pedal tests fail if one is sent.

Status: phase 1 (connect and list) verified on a Pixel and Stomp XL fw 3.80, Dec 7 2026.
Phase 3a (browse and back up) verified on the same rig, Dec 7 2026 (all 128 presets).
Phase 3b (`.hlx` export): the converter reproduces HX Edit 3.82's own export of the same presets
for all 116 presets that were unchanged between the phone backup and the HX Edit export, apart
from HX Edit's editor state (cursor position, toe switch). Importing a generated `.hlx` into HX
Edit is not yet tested.

## Try it on your phone

WebUSB needs an HTTPS address, so host the `app/` folder (Cloudflare Pages is simplest):

```sh
cd app
CLOUDFLARE_ACCOUNT_ID=<your account id> npx wrangler pages deploy . --project-name stomp-xl-link --branch main
```

Then on the phone:

1. Quit HX Edit on any computer connected to the pedal.
2. Connect the phone's USB-C port to the Stomp XL's USB port (USB-C to USB-B cable or OTG adapter). Keep the pedal on its own power.
3. Open the Pages URL in Chrome, tap **Connect and read presets**, and pick the HX Stomp XL.
4. If it fails, open **Technical log** and tap **Copy log** (or **Download log**).

On a computer, `npm run serve` and opening `http://localhost:8080` also works in desktop Chrome or Edge,
because localhost counts as a secure address.

## What's here

| File | Purpose |
| --- | --- |
| `index.html` | The page and UI |
| `src/protocol.js` | Frame format, handshake bytes, read-only message bodies, list parser |
| `src/session.js` | Transport (single reader loop, reply matching) and the session: handshake, list, close |
| `src/webusb.js` | WebUSB adapter; claims only interface 0, the vendor control interface |
| `src/msgpack.js` | Small MessagePack codec |
| `src/models.js` | Looks up model names in `data/helix-models.json` |
| `src/backup.js` | The backup file format (`stomp-xl-link-backup` v1: each stored preset's raw stream, base64) |
| `src/hlx.js` | Converts a preset read from the pedal into the `.hlx` JSON HX Edit writes |
| `tools/backup-to-hlx.mjs` | Turns a backup file into one `.hlx` per stored preset (`node tools/backup-to-hlx.mjs backup.json out/`) |
| `tools/compare-hls.mjs` | Checks the converter: compares a backup with an HX Edit setlist export taken at the same time |
| `data/helix-models.json` | Wire model index to `.hlx` model id, parameter order and display name, plus the defaults HX Edit writes for parameters the pedal does not send (`hidden`). Derived from HX Edit 3.82's `Helix.sym` and `.models` files. Line 6 data. |
| `test/` | Unit tests against real HX Edit frames, plus a simulated pedal |

```sh
npm test                               # unit + simulated-pedal tests
node test/browser-e2e.cjs . shot.png   # runs the real page against a mocked WebUSB pedal
```

## Credits

The protocol is ported from [fretwire](https://github.com/e-tex/fretwire) (Apache-2.0 OR MIT),
which recovered it from USB captures of HX Edit. The test captures in `test/captures` are fretwire's.
The `.hlx` converter follows [TonePush](https://github.com/crmne/tonepush) (MIT), whose
`write.rs` and `preset.rs` documented the slot layout, the paired cab and the assignment keys;
TonePush also found the status-channel acknowledgement the session sends.
The model table is derived from Line 6's HX Edit. Not affiliated with or endorsed by Line 6.
