# HX Stomp XL setlist file format (.hls)

A `.hls` file is what HX Edit writes with **File > Export Setlist** and reads with **File > Import Setlist**. On the HX Stomp XL there is only one setlist, so the file holds all 128 presets on the unit: it is a full preset backup. To make or change one, use `scripts/hls.js` (below) rather than editing by hand.

What this is based on: a setlist Jeremy exported from his HX Stomp XL on firmware 3.80 with HX Edit 3.82 (Dec 2026). `scripts/hls.js` decodes it, checks the CRC, and rewrites the unpacked JSON byte for byte (`node scripts/hls.js verify`, and `scripts/hls.test.js`). Importing a generated `.hls` into a unit is **unverified** until Jeremy confirms it.

## Outer file

UTF-8 JSON, pretty-printed by HX Edit (two-space indent, `" : "` between key and value, `/` escaped as `\/`, no trailing newline). Key order as HX Edit writes it:

```
{
  "version" : 2,
  "meta" : {
    "build_sha" : "v3.15-147-ge7a2a64",   // HX Edit build; "" is fine
    "device" : 2162699,                     // HX Stomp XL
    "device_version" : 58720256,            // firmware 3.80 (0x03800000)
    "modifieddate" : 1796610133,            // Unix seconds
    "application" : "HX Edit",
    "name" : "HX Stomp XL",                 // setlist name
    "appversion" : 58851328                 // HX Edit 3.82 (0x03820000)
  },
  "encoding" : "Base64",
  "encoded_data" : "eNrs...",               // base64 of zlib data
  "compression" : {
    "crc32" : 2061695545,                   // CRC-32 of the unpacked bytes
    "decompressed_size" : 1414086,          // length of the unpacked bytes
    "type" : "zlib"
  },
  "schema" : "L6Setlist"
}
```

- `encoded_data` is a zlib stream (header `78 DA`, level 9), base64-encoded. Inflate it to get the setlist JSON.
- `crc32` is the standard zlib/PNG CRC-32 of the inflated bytes, and `decompressed_size` their length. Both match the sample exactly, so HX Edit very likely checks them; always write them.
- Version numbers use the same encoding as `.hlx` files (`hlx-format.md`): each part as two hex digits that read like the decimal version.

## Unpacked setlist

```
{
  "meta" : { "name" : "HX Stomp XL" },
  "presets" : [ <128 entries, slot 01A first, 32D last> ]
}
```

The sample has exactly 128 entries, every one a full preset. Slot *n* (1-128) is bank `ceil(n/4)`, footswitch `A`-`D`: entry 0 is 01A, entry 119 is 30D, entry 127 is 32D. The tool always writes 128 and fills unused slots with a blank "New Preset" (path A, no blocks). What the unit writes for a slot that has never been used is not known; the sample had none.

## A preset entry

Each entry is the `data` object of a `.hlx` file with a shorter `meta`:

```
{
  "meta" : { "name" : "Gotta Get Away", "build_sha" : "" },
  "device" : 2162699,
  "tone" : { ... same as data.tone in a .hlx ... },
  "device_version" : 58720256
}
```

So converting is mechanical:
- **.hlx to entry**: take `data`, keep `meta.name` and `meta.build_sha` (or `""`), drop the rest of `meta` (`application`, `appversion`, `modifieddate`, `author`, `band`, `song`, `tnid`).
- **entry to .hlx**: wrap it as `{ data: {...}, meta: { original: 0, pbn: 0, premium: 0 }, schema: "L6Preset", version: 6 }` and add `application`, `appversion` and `modifieddate` to `data.meta`.

The `tone` is unchanged, with two differences seen when Punk Rhythm 4CM went through the unit:
- Values come back as the unit's 32-bit floats written as doubles (`0.2` becomes `0.20000004768371582`).
- The unit dropped the `@variax_str1level`..`@variax_str6level` keys the generator writes for 3.80. Harmless either way.

Some entries have a `footswitch` key (custom footswitch labels and assignments) or `commandInst1` (Command Center messages), which `.hlx` files from the generator do not. They pass through unchanged.

## Number and key formatting

HX Edit writes numbers with C `printf("%.17g")`: integers plainly (`160`), other values with up to 17 significant digits and trailing zeros dropped (`0.62199997901916504`, `2.002716064453125e-05`, exponent at least two digits). Empty objects are written `{` newline, blank line, indent `}`. Key order is HX Edit's own and is not alphabetical; the tool keeps whatever order the source had. HX Edit almost certainly parses any valid JSON, so none of this should matter for import; the tool copies it anyway so a decode and re-encode changes nothing.

## Tool

```
node scripts/hls.js list   backup.hls                 # slots and names
node scripts/hls.js verify backup.hls                 # CRC, size, writer round trip
node scripts/hls.js unpack backup.hls -o backup/      # one .hlx per slot + setlist.json
node scripts/hls.js pack   gig.json -o "Gig.hls"      # build a setlist
```

`pack` reads a manifest; paths are relative to it:

```json
{
  "name": "HX Stomp XL",
  "base": "backup.hls",
  "firmware": "3.80",
  "startSlot": "31A",
  "presets": ["Gotta Get Away.hlx", "waters-edge.spec.json", { "file": "x.hlx", "name": "Encore" }, null]
}
```

| Field | Meaning |
|---|---|
| `base` | Optional `.hls` to start from; every slot not listed keeps its preset. Without it, unlisted slots are blank |
| `name` | Setlist name. Default: the base's name, else "HX Stomp XL" |
| `firmware` | For the header and for building specs and blank slots. Default: the base's, else 3.80 |
| `presets` | Either an object keyed by slot (`"30D"` or `"120"`) or an array filled in order from `startSlot` (default 01A) |
| entry | A `.hlx` file, a preset spec (`hlx-generator.md`, built on the fly), `{ "file", "name" }` to rename, or `null` for a blank slot |

`unpack` writes a `setlist.json` in this form, so unpack, edit or swap files, then pack is a full round trip.

## Loading it on the unit

Import replaces **all 128 presets** on the unit. Export a backup first.

1. Connect the Stomp XL by USB and open HX Edit.
2. File > Export Setlist and save a backup `.hls` (keep it; it is also the `base` for the next build).
3. Build the new file with `pack`, using that backup as `base` so only the slots you list change.
4. File > Import Setlist and choose the new `.hls`. HX Edit writes it to the unit.
5. Check a few presets, then set any footswitch or expression assignments that the presets did not carry.

To change only one or two presets, importing single `.hlx` files into their slots (File > Import Preset) is quicker and does not touch the other slots.
