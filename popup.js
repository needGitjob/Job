'use strict';
const $ = selector => document.querySelector(selector);
let state, working = false, pendingAction;
const controls = ['#toggle', '#target', '#split', '#autoResume', '#sound', '#delay'];
function render(next) {
  state = next;
  $('#toggle').setAttribute('aria-checked', String(state.enabled));
  $('#toggle').setAttribute('aria-label', state.enabled ? '关闭 AI Break，解除暂停限制' : '启用 AI Break');
  $('#dot').dataset.state = state.reason;
  $('#status').textContent = !state.enabled ? '随时开始你的下一程' : state.generating ? 'AI 正在工作，歇一会' : '回到正事，视频已暂停';
  const target = state.videos.find(video => video.id === state.target);
  $('#detail').textContent = !state.enabled ? '开启后，视频将跟随 AI 的工作节奏。关闭开关可随时解除限制。' :
    !target ? '请打开抖音网页；已有页面请刷新后重试。' :
    !target.connected ? '抖音页面尚未连接，请刷新页面。当前无法保证播放控制。' :
    target.playback === 'blocked' ? '浏览器阻止了自动播放，请在抖音视频上点击播放。' :
    target.playback === 'error' ? '视频暂时无法播放，请检查抖音页面。' :
    target.playback === 'no-video' ? '未找到可见视频，请进入抖音推荐视频页面。' :
    state.reason === 'no-chat' ? '请打开 ChatGPT，发送任务后开始休息。' :
    state.reason === 'unknown' ? '暂时无法确认 AI 状态，保持暂停。请检查或刷新 ChatGPT。' :
    state.generating ? (state.settings.autoResume ? '当前视频允许播放；你仍可以手动暂停和切换视频。' : '已允许播放，请在抖音页面手动开始。') :
    '等待下一次 AI 任务。空闲期间会拦截视频重新播放。';
  $('#chats').textContent = `ChatGPT · ${state.chats.filter(chat => chat.state !== 'unknown').length}/${state.chats.length} 已连接`;
  $('#videos').textContent = `抖音 · ${state.videos.length} 个页面`;
  const select = $('#target');
  const signature = JSON.stringify(state.videos.map(video => video.id));
  if (select.dataset.signature !== signature) {
    select.replaceChildren(); select.dataset.signature = signature;
    if (!state.videos.length) select.add(new Option('未发现抖音', ''));
    state.videos.forEach((video, index) => select.add(new Option(`抖音 ${index + 1} · 标签 ${video.id}`, String(video.id))));
  }
  select.value = state.target === null ? '' : String(state.target);
  $('#autoResume').checked = state.settings.autoResume;
  $('#sound').checked = state.settings.sound;
  $('#delay').value = String(state.settings.completionDelay);
  controls.forEach(selector => { $(selector).disabled = working; });
  select.disabled = working || !state.videos.length;
  $('#split').disabled = working || !state.videos.length || !state.chats.length;
}
async function update(message, mutation = false) {
  if (working) {
    if (mutation) {
      pendingAction = message;
      controls.forEach(selector => { $(selector).disabled = true; });
    }
    return;
  }
  working = true;
  if (mutation) controls.forEach(selector => { $(selector).disabled = true; });
  try {
    const response = await chrome.runtime.sendMessage(message);
    if (!response || response.error) throw Error(response?.error || '扩展未响应，请重新打开面板。');
    $('#error').hidden = true;
    working = false; render(response);
  } catch (error) {
    working = false;
    $('#error').textContent = error.message; $('#error').hidden = false;
    if (state) render(state);
  }
  if (pendingAction) {
    const next = pendingAction; pendingAction = undefined;
    update(next, true);
  }
}
$('#toggle').addEventListener('click', () => update({ type: 'SET_ENABLED', enabled: !state.enabled }, true));
$('#target').addEventListener('change', event => update({ type: 'SELECT_VIDEO', tabId: Number(event.target.value) }, true));
$('#split').addEventListener('click', () => update({ type: 'SPLIT_WINDOWS' }, true));
for (const [id, key] of [['autoResume', 'autoResume'], ['sound', 'sound'], ['delay', 'completionDelay']]) {
  $('#' + id).addEventListener('change', event => update({ type: 'SET_SETTINGS', settings: {
    [key]: key === 'completionDelay' ? Number(event.target.value) : event.target.checked
  } }, true));
}
update({ type: 'GET_STATE' });
setInterval(() => update({ type: 'GET_STATE' }), 1500);
