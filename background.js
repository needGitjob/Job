'use strict';
importScripts('core.js');
const CHAT = 'https://chatgpt.com/*';
const VIDEO = 'https://www.douyin.com/*';
let queue = Promise.resolve();
const run = task => {
  const result = queue.then(task);
  queue = result.catch(error => console.warn('AI Break:', error.message));
  return result;
};
const bounded = (promise, ms = 1500) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Error('Page did not respond')), ms);
  promise.then(resolve, reject).finally(() => clearTimeout(timer));
});
const send = (id, message) => bounded(chrome.tabs.sendMessage(id, message, { frameId: 0 }));
const fromSite = (sender, origin) => sender.tab && sender.frameId === 0 &&
  sender.url?.startsWith(origin + '/');
const fromPopup = sender => sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('popup.html');

async function reconcile() {
  const [{ enabled = false, settings: saved }, { target = null }, chatTabs, videos] = await Promise.all([
    chrome.storage.local.get(['enabled', 'settings']), chrome.storage.session.get('target'),
    chrome.tabs.query({ url: CHAT }), chrome.tabs.query({ url: VIDEO })
  ]);
  const settings = AIBreak.settings(saved);
  // Query live documents. Persisted busy booleans are never an authority.
  const chats = await Promise.all(chatTabs.map(async tab => {
    try {
      if (tab.discarded || tab.status === 'loading') throw Error('Not ready');
      const result = await send(tab.id, { type: 'GET_CHAT_STATE' });
      return { id: tab.id, state: ['busy', 'idle', 'unknown'].includes(result?.state) ? result.state : 'unknown' };
    } catch { return { id: tab.id, state: 'unknown' }; }
  }));
  const state = AIBreak.policy(enabled === true, chats, videos, target);
  await chrome.storage.session.set({ target: state.target });
  const reports = await Promise.all(videos.map(async tab => {
    try {
      const reply = await send(tab.id, {
        type: 'MEDIA_MODE', mode: tab.id === state.target ? state.mode : 'free',
        reason: state.reason, settings, expiresAt: Date.now() + AIBreak.leaseMs
      });
      return { id: tab.id, connected: true, playback: reply?.playback || 'waiting' };
    } catch { return { id: tab.id, connected: false, playback: 'disconnected' }; }
  }));
  await chrome.action.setBadgeText({ text: !state.enabled ? '' : state.generating ? '▶' : 'Ⅱ' });
  await chrome.action.setBadgeBackgroundColor({ color: state.generating ? '#26735b' : '#49546a' });
  return { ...state, settings, chats, videos: reports };
}

async function splitWindows() {
  const state = await reconcile();
  if (!state.chats.length || state.target === null) throw Error('请先打开 ChatGPT 和抖音网页。');
  const chat = await chrome.tabs.get(state.chats[0].id);
  const video = await chrome.tabs.get(state.target);
  const original = await chrome.windows.get(chat.windowId);
  if ((original.width || 0) < 800) throw Error('请先放大 ChatGPT 窗口，再尝试并排。');
  const left = original.left || 0, top = original.top || 0;
  const width = Math.floor(original.width / 2), height = original.height;
  let videoWindowId = video.windowId;
  // Only on a popup click. Existing tabs are moved, never closed or reloaded.
  if (chat.windowId === video.windowId) {
    const created = await chrome.windows.create({ tabId: video.id, type: 'normal', focused: false });
    videoWindowId = created.id;
  }
  await chrome.windows.update(chat.windowId, { state: 'normal' });
  await chrome.windows.update(chat.windowId, { left, top, width, height });
  await chrome.windows.update(videoWindowId, { state: 'normal' });
  await chrome.windows.update(videoWindowId, { left: left + width, top, width: original.width - width, height });
  await chrome.tabs.update(chat.id, { active: true });
  await chrome.tabs.update(video.id, { active: true });
  return state;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message || typeof message !== 'object') return;
  const popup = fromPopup(sender);
  const allowed = popup && ['GET_STATE', 'SET_ENABLED', 'SET_SETTINGS', 'SELECT_VIDEO', 'SPLIT_WINDOWS'].includes(message.type) ||
    message.type === 'CHAT_CHANGED' && fromSite(sender, 'https://chatgpt.com') ||
    message.type === 'VIDEO_READY' && fromSite(sender, 'https://www.douyin.com');
  if (!allowed) return;
  run(async () => {
    if (message.type === 'SET_ENABLED') {
      if (typeof message.enabled !== 'boolean') throw Error('Invalid enabled value');
      await chrome.storage.local.set({ enabled: message.enabled });
    }
    if (message.type === 'SET_SETTINGS') {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: AIBreak.settings({ ...settings, ...message.settings }) });
    }
    if (message.type === 'SELECT_VIDEO') {
      const videos = await chrome.tabs.query({ url: VIDEO });
      if (!videos.some(t => t.id === message.tabId)) throw Error('该抖音标签页已关闭，请重新选择。');
      await chrome.storage.session.set({ target: message.tabId });
    }
    return message.type === 'SPLIT_WINDOWS' ? splitWindows() : reconcile();
  }).then(reply, error => reply({ error: error.message }));
  return true;
});

const refresh = () => { run(reconcile).catch(() => {}); };
chrome.tabs.onRemoved.addListener(refresh);
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if ((change.status || change.url || change.discarded !== undefined) &&
      (tab.url?.startsWith('https://chatgpt.com/') || tab.url?.startsWith('https://www.douyin.com/') || change.url)) refresh();
});
chrome.runtime.onStartup.addListener(refresh);
chrome.runtime.onInstalled.addListener(() => {
  run(async () => {
    await chrome.storage.session.remove('busy');
    await reconcile();
  }).catch(() => {});
});
