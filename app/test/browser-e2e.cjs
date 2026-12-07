// Browser end-to-end check: serves the app, mocks WebUSB with the simulated pedal, and drives the UI.
// Usage: node test/browser-e2e.cjs . /tmp/shot.png   (needs Playwright with Chromium)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(process.argv[2] || '.');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.bin': 'application/octet-stream' };
const srv = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(d); } });
}).listen(8099, async () => {
  let failed = false;
  const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed = true; };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    let pedalIo;
    const ready = (async () => {
      const { FakePedal } = await import('/test/fake-pedal.js');
      const cap = async (n) => new Uint8Array(await (await fetch(`/test/captures/${n}.msgpack.bin`)).arrayBuffer());
      const names = Array.from({ length: 128 }, (_, i) => (i === 119 ? 'Punk Rhythm 4CM' : i < 3 ? `Factory ${i}` : 'New Preset'));
      const docs = { 0: await cap('xl_assign_midi_and_snapshots'), 1: await cap('xl_no_assignments'), 2: await cap('xl_exp_bypass').catch(() => undefined), 119: await cap('xl_no_assignments') };
      for (const k of Object.keys(docs)) if (!docs[k] || docs[k].length < 100) delete docs[k];
      window.__pedal = new FakePedal(names, { docs });
      pedalIo = window.__pedal.io();
    })();
    const device = {
      vendorId: 0x0e41, productId: 0x4253, productName: 'HX Stomp XL', configuration: null,
      async open() {}, async selectConfiguration() { this.configuration = { interfaces: [{ interfaceNumber: 0, alternate: { interfaceClass: 255, endpoints: [{ direction: 'out', endpointNumber: 1, type: 'bulk' }, { direction: 'in', endpointNumber: 1, type: 'bulk' }] } }] }; },
      async claimInterface() { await ready; }, async releaseInterface() {}, async close() {},
      async transferOut(ep, data) { await pedalIo.write(new Uint8Array(data)); return { status: 'ok', bytesWritten: data.length }; },
      async transferIn() { const b = await pedalIo.read(); return { status: 'ok', data: new DataView(b.buffer, b.byteOffset, b.byteLength) }; },
    };
    Object.defineProperty(navigator, 'usb', { value: { getDevices: async () => [], requestDevice: async () => device, addEventListener() {} } });
  });
  await page.goto('http://localhost:8099/');
  await page.click('#connect');
  await page.waitForFunction(() => /Connected|Failed/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
  check(/Connected\. 128 presets/.test(await page.textContent('#status')), `status: ${await page.textContent('#status')}`);
  check((await page.locator('#presets > li').count()) === 128, 'list shows 128 presets');

  await page.locator('#presets > li').first().locator('> button').click();
  await page.waitForSelector('.detail ul li', { timeout: 10000 });
  const detail = await page.textContent('.detail');
  console.log('     detail:', detail);
  check(/Teemah!/.test(detail) && /BPM/.test(detail), 'preset detail shows block names from the model table');

  const [hlxDl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('.detail button', { hasText: 'Save as .hlx' }).first().click()]);
  const hlxFile = path.join(require('os').tmpdir(), hlxDl.suggestedFilename());
  await hlxDl.saveAs(hlxFile);
  const hlx = JSON.parse(fs.readFileSync(hlxFile, 'utf8'));
  const blocks = Object.keys(hlx.data.tone.dsp0).filter((k) => /^block\d/.test(k));
  console.log('     hlx:', hlxDl.suggestedFilename(), blocks.map((k) => hlx.data.tone.dsp0[k]['@model']).join(', '));
  check(hlx.schema === 'L6Preset' && hlx.data.device === 2162699 && blocks.length > 0 && /\.hlx$/.test(hlxDl.suggestedFilename()), 'Save as .hlx downloads an HX Stomp XL preset');
  check(/Saved .*\.hlx/.test(await page.textContent('#status')), `status after save: ${await page.textContent('#status')}`);

  await page.locator('#presets > li').nth(5).locator('> button').click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => /Nothing stored/.test(document.querySelectorAll('.detail')[1]?.textContent ?? ''), null, { timeout: 10000 });
  check(true, 'empty slot reported as nothing stored');

  await page.fill('#filter', 'punk');
  check((await page.locator('#presets > li').count()) === 1, 'filter narrows the list');
  await page.fill('#filter', '');

  // let keepalives run while idle
  await page.waitForTimeout(800);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#backup')]);
  const file = path.join(require('os').tmpdir(), dl.suggestedFilename());
  await dl.saveAs(file);
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  const stored = backup.presets.filter((p) => !p.empty);
  check(backup.format === 'stomp-xl-link-backup' && backup.presets.length === 128, `backup file ${dl.suggestedFilename()} has 128 entries`);
  check(stored.length === Object.keys(await page.evaluate(() => window.__pedal.docs)).length, `${stored.length} stored presets carry their streams`);
  console.log('     status:', await page.textContent('#status'));
  const ops = await page.evaluate(() => [...new Set(window.__pedal.ops)]);
  check(ops.every((o) => [0, 1, 4, 254].includes(o)), `only read ops reached the pedal: ${ops}`);
  check((await page.evaluate(() => window.__pedal.beats ?? 0)) > 0, 'keepalives reached the pedal');

  await page.locator('#presets > li').first().locator('> button').click(); // close
  await page.locator('#presets > li').first().locator('> button').click(); // reopen
  await page.screenshot({ path: process.argv[3] || '/tmp/shot.png' });
  await page.click('#connect');
  await page.waitForFunction(() => /Disconnected/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
  check(true, 'disconnects cleanly');
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
  await browser.close(); srv.close();
  process.exitCode = failed ? 1 : 0;
});
