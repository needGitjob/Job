/* Real Chromium, real extension worker/content isolation, synthetic site fixtures.
   These tests do not prove compatibility with the live ChatGPT/Douyin services. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
function audioData() {
  const samples = 16000, buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF'); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24); buffer.writeUInt32LE(16000, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(samples * 2, 40);
  return 'data:audio/wav;base64,' + buffer.toString('base64');
}
test('unpacked MV3 browser integration', { timeout: 90000 }, async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-break-test-'));
  const extension = path.resolve(__dirname, '..');
  let context;
  t.after(async () => {
    if (context) {
      const pages = context.pages();
      const panel = pages.find(page => page.url().endsWith('/popup.html'));
      if (panel) {
        await fs.mkdir(path.join(extension, 'test-results'), { recursive: true });
        await panel.setViewportSize({ width: 370, height: 760 });
        await panel.screenshot({ path: path.join(extension, 'test-results/popup.png'), fullPage: true });
      }
      await context.close();
    }
    await fs.rm(profile, { recursive: true, force: true });
  });
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: !process.env.HEADED,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  context.setDefaultTimeout(10000);
  const errors = [];
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  await context.route('https://chatgpt.com/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Chat fixture</title><div id="prompt-textarea" contenteditable="true">Fixture</div>' }));
  await context.route('https://www.douyin.com/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Media fixture</title><video muted loop style="width:320px;height:480px" src="${audioData()}"></video>` }));
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  worker.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const chat = await context.newPage(); await chat.goto('https://chatgpt.com/');
  const video = await context.newPage(); await video.goto('https://www.douyin.com/');
  const popup = await context.newPage(); await popup.goto(`chrome-extension://${id}/popup.html`);
  const command = message => popup.evaluate(message => chrome.runtime.sendMessage(message), message);
  const busy = page => page.evaluate(() => {
    const button = document.createElement('button'); button.dataset.testid = 'stop-button'; button.textContent = 'Stop'; document.body.append(button);
  });
  const idle = page => page.evaluate(() => document.querySelectorAll('button').forEach(button => button.remove()));
  const isPaused = () => video.locator('video').evaluate(element => element.paused);
  await t.test('master switch, start, completion and idle replay lock', async () => {
    await command({ type: 'SET_ENABLED', enabled: true }); assert.equal(await isPaused(), true);
    await busy(chat); await video.waitForFunction(() => !document.querySelector('video').paused);
    await idle(chat); await video.waitForFunction(() => document.querySelector('video').paused);
    await video.evaluate(() => document.querySelector('video').play().catch(() => {}));
    await video.waitForFunction(() => document.querySelector('video').paused);
  });
  await t.test('concurrent chats, stop click, refresh and closing busy chat', async () => {
    const other = await context.newPage(); await other.goto('https://chatgpt.com/c/second');
    await busy(chat); await busy(other); await idle(chat);
    await video.waitForFunction(() => !document.querySelector('video').paused);
    await other.locator('button').click(); await video.waitForFunction(() => document.querySelector('video').paused);
    await idle(other); await command({ type: 'GET_STATE' }); await busy(other); await video.waitForFunction(() => !document.querySelector('video').paused);
    await other.reload(); await video.waitForFunction(() => document.querySelector('video').paused);
    await busy(other); await video.waitForFunction(() => !document.querySelector('video').paused);
    await other.close(); await video.waitForFunction(() => document.querySelector('video').paused);
  });
  await t.test('new media nodes are locked; disabling releases the lock', async () => {
    await video.evaluate(() => { const old = document.querySelector('video'); old.replaceWith(old.cloneNode(true)); });
    await video.evaluate(() => document.querySelector('video').play().catch(() => {}));
    await video.waitForFunction(() => document.querySelector('video').paused);
    await command({ type: 'SET_ENABLED', enabled: false });
    await video.evaluate(() => document.querySelector('video').play());
    await video.waitForFunction(() => !document.querySelector('video').paused);
  });
  await t.test('worker termination and video reload recover current idle state', async () => {
    const before = await command({ type: 'SET_ENABLED', enabled: true });
    const cdp = await context.newCDPSession(popup);
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    const after = await command({ type: 'GET_STATE' });
    assert.equal(after.enabled, true); assert.equal(after.target, before.target);
    assert.equal(after.generating, false);
    await video.reload();
    await video.waitForFunction(() => document.querySelector('#ai-break-status'));
    assert.equal(await isPaused(), true);
    await cdp.detach();
    await command({ type: 'SET_ENABLED', enabled: false });
  });
  await t.test('popup controls and layout', async () => {
    await popup.setViewportSize({ width: 370, height: 760 });
    // Earlier steps use direct worker messages; wait for the popup's next poll.
    await popup.waitForFunction(() => document.querySelector('#toggle').getAttribute('aria-checked') === 'false');
    await popup.locator('#toggle').click();
    await popup.waitForFunction(() => document.querySelector('#toggle').getAttribute('aria-checked') === 'true');
    await fs.mkdir(path.join(extension, 'test-results'), { recursive: true });
    await popup.screenshot({ path: path.join(extension, 'test-results/popup.png'), fullPage: true });
    assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
  });
});
