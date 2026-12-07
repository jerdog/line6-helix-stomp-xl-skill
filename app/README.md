# Stomp XL link (phone app, phase 1)

A web app that talks to the HX Stomp XL over USB from Chrome on Android, using WebUSB.
This first version is a **read-only link test**: it connects, reads the pedal's preset list,
and disconnects. It never sends a select, save, write or firmware command.

## Try it on your phone

WebUSB needs an HTTPS address, so host the `app/` folder (Cloudflare Pages is simplest):

```sh
cd app
npx wrangler pages deploy . --project-name stomp-xl-link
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
| `test/` | Unit tests against real HX Edit frames, plus a simulated pedal |

```sh
npm test                               # unit + simulated-pedal tests
node test/browser-e2e.cjs . shot.png   # runs the real page against a mocked WebUSB pedal
```

## Credits

The protocol is ported from [fretwire](https://github.com/e-tex/fretwire) (Apache-2.0 OR MIT),
which recovered it from USB captures of HX Edit. Not affiliated with or endorsed by Line 6.
