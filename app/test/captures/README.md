Preset streams captured from real pedals by the fretwire project
(https://github.com/e-tex/fretwire, Apache-2.0 OR MIT), used here as test fixtures.
`xl_*` are from an HX Stomp XL; `empty_slot_reply` is the pedal's answer for a slot with nothing stored.

`hlx-pairs.json` holds eight Line 6 factory presets read from an HX Stomp XL (fw 3.80) by this app,
each paired with the tone HX Edit 3.82 exported for the same slot. `test/hlx.test.js` converts each
one and expects HX Edit's tone back.
