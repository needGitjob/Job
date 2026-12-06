const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function page(t, script, html, enabled = true) {
  const dom = new JSDOM(html, { url: script === 'chatgpt.js' ? 'https://chatgpt.com/' : 'https://www.douyin.com/', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  const w = dom.window, messages = [], listeners = [], changes = [];
  w.chrome = {
    runtime: { id: 'test', sendMessage: async message => { messages.push(message); return {}; }, onMessage: { addListener: fn => listeners.push(fn) } },
    storage: { local: { get: async () => ({ enabled }) }, onChanged: { addListener: fn => changes.push(fn) } }
  };
  w.Element.prototype.getClientRects = function () { return this.hidden || this.style.display === 'none' ? [] : [{}]; };
  w.Element.prototype.getBoundingClientRect = function () {
    const x = Number(this.dataset.x || 0), width = Number(this.dataset.width || 320), height = Number(this.dataset.height || 480);
    return { left: x, right: x + width, top: 0, bottom: height, width, height };
  };
  const paused = new WeakMap();
  Object.defineProperty(w.HTMLMediaElement.prototype, 'paused', { get() { return paused.get(this) ?? true; } });
  w.HTMLMediaElement.prototype.pause = function () { paused.set(this, true); };
  w.HTMLMediaElement.prototype.play = function () {
    paused.set(this, false); this.dispatchEvent(new w.Event('play')); return Promise.resolve();
  };
  w.eval(fs.readFileSync(require.resolve('../core.js'), 'utf8'));
  w.eval(fs.readFileSync(require.resolve('../' + script), 'utf8'));
  const send = message => { let response; listeners.forEach(fn => fn(message, {}, value => { response = value; })); return response; };
  const mode = (value, extras = {}) => send({ type: 'MEDIA_MODE', mode: value, reason: 'idle', expiresAt: Date.now() + 30000, ...extras });
  return { w, messages, send, mode, changes };
}
test('ChatGPT DOM: stop controls, hidden buttons, Thinking/tool transitions and completion', async t => {
  const p = page(t, 'chatgpt.js', '<div id="prompt-textarea" contenteditable></div><button data-testid="stop-button" hidden>Stop</button>');
  assert.equal(p.send({ type: 'GET_CHAT_STATE' }).state, 'idle');
  const button = p.w.document.querySelector('button'); button.hidden = false;
  assert.equal(p.send({ type: 'GET_CHAT_STATE' }).state, 'busy');
  // Streaming text is irrelevant: only lifecycle controls are inspected.
  p.w.document.body.append(p.w.document.createTextNode('Thinking / tool output / Stop generating'));
  assert.equal(p.send({ type: 'GET_CHAT_STATE' }).state, 'busy');
  button.remove();
  assert.equal(p.send({ type: 'GET_CHAT_STATE' }).state, 'busy');
  await wait(330);
  assert.equal(p.send({ type: 'GET_CHAT_STATE' }).state, 'idle');
  assert.ok(p.messages.every(message => Object.keys(message).join() === 'type'));
});
test('ChatGPT DOM: stop click, localized labels, navigation and unknown UI', t => {
  const p = page(t, 'chatgpt.js', '<div id="prompt-textarea"></div><button aria-label="停止生成">Stop</button>');
  assert.equal(p.send({ type: 'GET_CHAT_STATE' }).state, 'busy');
  p.w.document.querySelector('button').click();
  assert.equal(p.send({ type: 'GET_CHAT_STATE' }).state, 'idle');
  p.w.document.body.replaceChildren(); p.w.history.pushState({}, '', '/c/new');
  assert.equal(p.send({ type: 'GET_CHAT_STATE' }).state, 'unknown');
});
test('media blocks idle replay and releases immediately on master switch off', async t => {
  const p = page(t, 'douyin.js', '<video></video>'); await wait(0);
  const video = p.w.document.querySelector('video'); p.mode('pause');
  await video.play(); assert.equal(video.paused, true);
  p.changes.forEach(fn => fn({ enabled: { newValue: false } }, 'local'));
  await video.play(); assert.equal(video.paused, false);
});
test('media starts visible video, respects manual pause and resumes next generation', async t => {
  const p = page(t, 'douyin.js', '<video id="hidden" data-x="2000"></video><video id="shown"></video>'); await wait(0);
  const video = p.w.document.querySelector('#shown'); p.mode('play'); await wait(0);
  assert.equal(video.paused, false); assert.equal(p.w.document.querySelector('#hidden').paused, true);
  video.pause(); p.mode('play'); await wait(0); assert.equal(video.paused, true);
  p.mode('pause'); p.mode('play'); await wait(0); assert.equal(video.paused, false);
});
test('video switching stops old player and starts newly visible player', async t => {
  const p = page(t, 'douyin.js', '<video id="a"></video><video id="b" data-x="2000"></video>'); await wait(0);
  p.mode('play'); await wait(0);
  const a = p.w.document.querySelector('#a'), b = p.w.document.querySelector('#b');
  a.dataset.x = '2000'; b.dataset.x = '0'; p.mode('play'); await wait(0);
  assert.equal(a.paused, true); assert.equal(b.paused, false);
});
test('autoplay denial is reported and is not retried every interval', async t => {
  const p = page(t, 'douyin.js', '<video></video>'); await wait(0);
  let calls = 0;
  p.w.HTMLMediaElement.prototype.play = () => { calls++; return Promise.reject(new p.w.DOMException('Denied', 'NotAllowedError')); };
  p.mode('play'); await wait(0);
  assert.equal(p.mode('play').playback, 'blocked'); await wait(270);
  assert.equal(calls, 1);
});
test('expired playback permission pauses and a pending play cannot escape a newer pause', async t => {
  const p = page(t, 'douyin.js', '<video></video>'); await wait(0);
  const video = p.w.document.querySelector('video');
  p.mode('play', { expiresAt: Date.now() - 1 }); await wait(0); assert.equal(video.paused, true);
  let finish;
  const original = p.w.HTMLMediaElement.prototype.play;
  p.w.HTMLMediaElement.prototype.play = function () { return new Promise(resolve => { finish = () => { original.call(this); resolve(); }; }); };
  p.mode('play'); await wait(0); p.mode('pause'); finish(); await wait(0);
  assert.equal(video.paused, true);
});
test('manual resume preference and tiny players never trigger autoplay', async t => {
  const p = page(t, 'douyin.js', '<video data-width="10" data-height="10"></video>'); await wait(0);
  assert.equal(p.mode('play').playback, 'no-video');
  const video = p.w.document.querySelector('video'); video.dataset.width = '320'; video.dataset.height = '480';
  p.mode('play', { settings: { autoResume: false } }); await wait(0); assert.equal(video.paused, true);
  await video.play(); assert.equal(video.paused, false);
});
