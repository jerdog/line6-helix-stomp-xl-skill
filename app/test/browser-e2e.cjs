// Browser end-to-end check: serves the app, mocks WebUSB with the simulated pedal, and runs the UI.
// Usage: node test/browser-e2e.cjs . /tmp/shot.png   (needs Playwright with Chromium)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(d); } });
}).listen(8099, async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    // Mock WebUSB with a device backed by the simulated pedal.
    let pedalIo;
    const ready = import('/test/fake-pedal.js').then(({ FakePedal }) => {
      const names = Array.from({ length: 128 }, (_, i) => (i === 119 ? 'Punk Rhythm 4CM' : i > 119 ? `Song ${i - 119}` : i < 6 ? `Factory ${i}` : 'New Preset'));
      pedalIo = new FakePedal(names).io();
    });
    const device = {
      vendorId: 0x0e41, productId: 0x4253, productName: 'HX Stomp XL', configuration: null,
      async open() {}, async selectConfiguration() { this.configuration = { interfaces: [{ interfaceNumber: 0, alternate: { interfaceClass: 255, endpoints: [{ direction: 'out', endpointNumber: 1, type: 'bulk' }, { direction: 'in', endpointNumber: 1, type: 'bulk' }] } }] }; },
      async claimInterface() { await ready; }, async releaseInterface() {}, async close() {},
      async transferOut(ep, data) { await pedalIo.write(new Uint8Array(data)); return { status: 'ok', bytesWritten: data.length }; },
      async transferIn() { const b = await pedalIo.read(); return { status: 'ok', data: new DataView(b.buffer, b.byteOffset, b.byteLength) }; },
    };
    Object.defineProperty(navigator, 'usb', { value: { getDevices: async () => [], requestDevice: async () => device } });
  });
  await page.goto('http://localhost:8099/');
  await page.click('#go');
  await page.waitForFunction(() => /Success|Failed/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
  console.log('STATUS:', await page.textContent('#status'));
  console.log('DEVICE:', (await page.textContent('#device')).replace(/\s+/g, ' '));
  console.log('ROWS:', await page.locator('#presets li').count(), '| row 30D:', await page.locator('#presets li').nth(119).textContent());
  await page.screenshot({ path: process.argv[3], fullPage: false });
  console.log('ERRORS:', errors);
  await browser.close(); srv.close();
});
