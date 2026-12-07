// WebUSB adapter: claims only the pedal's vendor control interface (0) and leaves audio alone.

import { VID_LINE6, DEVICES, CONTROL_INTERFACE, EP_OUT, EP_IN } from './protocol.js';

const IN_BUF = 1024;

export function webUsbAvailable() {
  return typeof navigator !== 'undefined' && 'usb' in navigator;
}

/** Ask the user to pick the pedal. Must be called from a click handler. */
export async function pickDevice() {
  const known = (await navigator.usb.getDevices()).filter((d) => d.vendorId === VID_LINE6);
  if (known.length) return known[0];
  return navigator.usb.requestDevice({ filters: [{ vendorId: VID_LINE6 }] });
}

export function describe(device) {
  const info = DEVICES[device.productId];
  return {
    name: info?.name ?? device.productName ?? 'Unknown Line 6 device',
    expectedModel: info?.modelCode ?? null,
    pid: '0x' + device.productId.toString(16).padStart(4, '0'),
    product: device.productName,
    supported: Boolean(info),
  };
}

/** Open the device and claim interface 0. Returns an io object for Transport plus a close(). */
export async function openIo(device, log = () => {}) {
  await device.open();
  if (device.configuration === null) await device.selectConfiguration(1);
  const iface = device.configuration.interfaces.find((i) => i.interfaceNumber === CONTROL_INTERFACE);
  const alt = iface?.alternate;
  log(`interface 0: class 0x${alt?.interfaceClass?.toString(16)}, endpoints ${alt?.endpoints.map((e) => `${e.direction}${e.endpointNumber}/${e.type}`).join(', ')}`);
  await device.claimInterface(CONTROL_INTERFACE);
  log('claimed interface 0');

  return {
    async write(bytes) {
      const r = await withTimeout(device.transferOut(EP_OUT, bytes), 2000, 'the pedal stopped accepting data (power-cycle it)');
      if (r.status !== 'ok') throw new Error(`transferOut status ${r.status}`);
    },
    async read() {
      const r = await device.transferIn(EP_IN, IN_BUF);
      if (r.status === 'stall') { await device.clearHalt('in', EP_IN); return new Uint8Array(); }
      return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
    },
    async close() {
      try { await device.releaseInterface(CONTROL_INTERFACE); } catch (e) { log(`release: ${e.message}`); }
      try { await device.close(); } catch (e) { log(`close: ${e.message}`); }
    },
  };
}

function withTimeout(p, ms, msg) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}
