const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const core = require('../core');
function harness(persist = {}) {
  const events = {}, commands = [];
  const local = persist.local || { enabled: true }, session = persist.session || { busy: { 1: true }, target: 2 };
  let chats = [{ id: 1, status: 'complete' }], videos = [{ id: 2 }], answer = 'idle';
  const area = data => ({
    get: async () => ({ ...data }), set: async values => Object.assign(data, values),
    remove: async key => { delete data[key]; }
  });
  const event = name => ({ addListener: callback => { events[name] = callback; } });
  const chrome = {
    runtime: { id: 'test', getURL: path => 'chrome-extension://test/' + path,
      onMessage: event('message'), onStartup: event('startup'), onInstalled: event('installed') },
    storage: { local: area(local), session: area(session) },
    tabs: {
      query: async ({ url }) => url.includes('chatgpt') ? chats : videos,
      sendMessage: async (id, message) => {
        commands.push({ id, ...message });
        if (message.type === 'GET_CHAT_STATE') { if (answer instanceof Error) throw answer; return { state: answer }; }
        return { playback: message.mode === 'pause' ? 'paused' : 'playing' };
      },
      onRemoved: event('removed'), onUpdated: event('updated')
    },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} }
  };
  const context = vm.createContext({ chrome, AIBreak: core, importScripts() {}, console, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(require.resolve('../background.js'), 'utf8'), context);
  const popup = { id: 'test', url: 'chrome-extension://test/popup.html' };
  const dispatch = (message, sender = popup) => new Promise(resolve => {
    const accepted = events.message(message, sender, resolve);
    if (!accepted) resolve(undefined);
  });
  return { dispatch, commands, local, session, events,
    setAnswer: value => { answer = value; }, setChats: value => { chats = value; }, setVideos: value => { videos = value; } };
}
test('worker restart does not trust stale persisted busy state', async () => {
  const h = harness();
  const state = await h.dispatch({ type: 'GET_STATE' });
  assert.equal(state.generating, false); assert.equal(state.mode, 'pause');
  const restarted = harness({ local: h.local, session: h.session });
  assert.equal((await restarted.dispatch({ type: 'GET_STATE' })).mode, 'pause');
});
test('unresponsive, loading and discarded chats fail closed', async () => {
  const h = harness(); h.setAnswer(Error('No receiving end'));
  assert.equal((await h.dispatch({ type: 'GET_STATE' })).reason, 'unknown');
  h.setAnswer('busy');
  for (const tab of [{ id: 1, status: 'loading' }, { id: 1, discarded: true }]) {
    h.setChats([tab]); assert.equal((await h.dispatch({ type: 'GET_STATE' })).mode, 'pause');
  }
});
test('only the selected tab receives play, remaining tabs are free', async () => {
  const h = harness(); h.setAnswer('busy'); h.setVideos([{ id: 2 }, { id: 3 }]);
  await h.dispatch({ type: 'GET_STATE' });
  const media = h.commands.filter(command => command.type === 'MEDIA_MODE');
  assert.equal(media.find(command => command.id === 2).mode, 'play');
  assert.equal(media.find(command => command.id === 3).mode, 'free');
});
test('site and iframe messages cannot change settings or forge control state', async () => {
  const h = harness();
  for (const sender of [
    { id: 'test', tab: { id: 1 }, frameId: 0, url: 'https://chatgpt.com/' },
    { id: 'test', tab: { id: 2 }, frameId: 1, url: 'https://www.douyin.com/' },
    { id: 'other', url: 'chrome-extension://test/popup.html' }
  ]) assert.equal(await h.dispatch({ type: 'SET_ENABLED', enabled: false }, sender), undefined);
  assert.equal(h.local.enabled, true);
  assert.equal(await h.dispatch({ type: 'CHAT_CHANGED' }, { tab: { id: 1 }, frameId: 0, url: 'https://chatgpt.com.evil.test/' }), undefined);
});
test('concurrent updates serialize and the final disable wins', async () => {
  const h = harness();
  await Promise.all([h.dispatch({ type: 'SET_ENABLED', enabled: true }), h.dispatch({ type: 'SET_ENABLED', enabled: false })]);
  assert.equal(h.local.enabled, false);
  assert.equal(h.commands.filter(command => command.type === 'MEDIA_MODE').at(-1).mode, 'free');
});
test('closed video selection and malformed boolean are rejected', async () => {
  const h = harness();
  assert.ok((await h.dispatch({ type: 'SELECT_VIDEO', tabId: 999 })).error);
  assert.ok((await h.dispatch({ type: 'SET_ENABLED', enabled: 'false' })).error);
  assert.equal(h.local.enabled, true);
});
test('chat close and video fallback use current tab inventory', async () => {
  const h = harness(); h.setAnswer('busy');
  await h.dispatch({ type: 'GET_STATE' });
  h.setChats([]); h.setVideos([{ id: 7 }]);
  const state = await h.dispatch({ type: 'GET_STATE' });
  assert.equal(state.reason, 'no-chat'); assert.equal(state.target, 7);
});
