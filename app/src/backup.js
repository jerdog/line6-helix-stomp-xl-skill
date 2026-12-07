// Whole-pedal backup in this app's own format: every stored preset exactly as the pedal sent it.
// Lossless, needs no Line 6 data to make, and is what later phases will restore from.
import { slotLabel } from './protocol.js';

const b64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export function makeBackup({ device, model, presets }) {
  return {
    format: 'stomp-xl-link-backup',
    version: 1,
    created: new Date().toISOString(),
    device: { name: device.name, pid: device.pid, model },
    note: 'Each stored preset is the pedal\'s own op-4 stream, base64. Empty slots have no stream.',
    presets: presets.map((p) => ({
      slot: p.slot,
      label: slotLabel(p.slot),
      name: p.name,
      empty: p.empty,
      ...(p.empty ? {} : { stream: b64(p.stream) }),
    })),
  };
}

export function fromBase64(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
