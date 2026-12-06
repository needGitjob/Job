(() => {
  'use strict';
  // Fail closed until the persisted switch and current worker state are known.
  let mode = 'pause', reason = 'connecting', expiresAt = 0, settings = AIBreak.defaults;
  let lastVideo = null, lastSource = '', attempted = false, pending = false;
  let playback = 'waiting', enabled = true, connected = false, stopped = false;
  let scheduled, inFlight = false, audio, host, label;
  const videos = () => [...document.querySelectorAll('video')];
  function area(video) {
    const style = getComputedStyle(video), rect = video.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 120 || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0' ||
        video.closest('[hidden],[aria-hidden="true"]')) return 0;
    return Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0)) *
      Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
  }
  function current() { return videos().filter(video => area(video) > 0).sort((a, b) => area(b) - area(a))[0] || null; }
  function pauseAll() { videos().forEach(video => { if (!video.paused) video.pause(); }); }
  function showStatus() {
    if (!document.body) return;
    if (!host) {
      host = document.createElement('div');
      host.id = 'ai-break-status';
      host.style.cssText = 'position:fixed;bottom:18px;left:18px;z-index:2147483647;pointer-events:none';
      const shadow = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = ':host{all:initial}div{font:12px/1.6 system-ui,sans-serif;color:#f4f6ff;background:#18222ded;border:1px solid #ffffff25;border-radius:12px;padding:10px 14px;box-shadow:0 4px 24px #0003;max-width:280px}strong{color:#9fe5c1}span{display:block;color:#c7d0db}';
      label = document.createElement('div');
      shadow.append(style, label);
      document.body.append(host);
    }
    const text = mode === 'free' ? '' : mode === 'pause' ?
      (reason === 'idle' ? 'AI 已停下 · 视频已暂停' : '等待 AI 状态 · 视频已暂停') :
      playback === 'blocked' ? '请在视频上点击播放' : playback === 'error' ? '视频暂时无法播放' : '';
    host.hidden = !text;
    if (label.textContent !== text + (text ? 'AI Break · 点击扩展图标可关闭' : '')) {
      label.replaceChildren();
      if (text) {
        const title = document.createElement('strong'), detail = document.createElement('span');
        title.textContent = text; detail.textContent = 'AI Break · 点击扩展图标可关闭';
        label.append(title, detail);
      }
    }
  }
  function expire() {
    if (mode === 'play' && Date.now() >= expiresAt) { mode = 'pause'; reason = 'disconnected'; }
  }
  function apply() {
    if (stopped) return;
    expire();
    if (mode === 'pause') { pauseAll(); playback = 'paused'; showStatus(); return; }
    if (mode === 'free') { playback = 'free'; showStatus(); return; }
    const video = current();
    if (!video) { playback = 'no-video'; showStatus(); return; }
    const source = video.currentSrc || video.getAttribute('src') || '';
    if (video !== lastVideo || source !== lastSource) {
      lastVideo = video; lastSource = source; attempted = false;
    }
    // Avoid overlapping sound from recycled or preloaded feed players.
    videos().forEach(other => { if (other !== video && !other.paused) other.pause(); });
    if (!video.paused) { playback = 'playing'; showStatus(); return; }
    // One automatic attempt per generation/video/source. Respect a manual pause.
    if (!settings.autoResume || attempted || pending || video.ended) { showStatus(); return; }
    attempted = true; pending = true; playback = 'starting';
    Promise.resolve().then(() => video.play()).then(() => {
      expire();
      if (mode === 'pause' || mode === 'play' && video !== current()) video.pause();
      playback = mode === 'play' && !video.paused ? 'playing' : 'paused';
    }).catch(error => {
      if (mode === 'play') playback = error.name === 'NotAllowedError' ? 'blocked' : error.name === 'AbortError' ? 'paused' : 'error';
    }).finally(() => { pending = false; showStatus(); });
    showStatus();
  }
  function chime() {
    if (!settings.sound || audio?.state !== 'running') return;
    const oscillator = audio.createOscillator(), gain = audio.createGain();
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(0.06, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.2);
    oscillator.connect(gain); gain.connect(audio.destination);
    oscillator.start(); oscillator.stop(audio.currentTime + 0.2);
  }
  document.addEventListener('pointerdown', () => {
    if (settings.sound) {
      audio ??= new AudioContext();
      audio.resume().catch(() => {});
    }
  }, true);
  document.addEventListener('play', event => {
    if (!(event.target instanceof HTMLVideoElement)) return;
    expire();
    if (mode === 'pause') event.target.pause();
    else if (mode === 'play') { playback = 'playing'; showStatus(); }
  }, true);
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== 'MEDIA_MODE' || !['free', 'play', 'pause'].includes(message.mode)) return;
    const previous = mode;
    connected = true;
    mode = enabled ? message.mode : 'free'; reason = message.reason;
    settings = AIBreak.settings(message.settings); expiresAt = message.expiresAt || 0;
    if (mode !== previous) { attempted = false; playback = 'waiting'; }
    if (previous === 'play' && mode === 'pause' && reason === 'idle') chime();
    apply(); reply({ mode, playback });
  });
  async function handshake() {
    if (inFlight || stopped) return;
    inFlight = true;
    try { await chrome.runtime.sendMessage({ type: 'VIDEO_READY' }); }
    catch { if (mode !== 'free') { mode = 'pause'; reason = 'disconnected'; apply(); } }
    finally { inFlight = false; }
  }
  chrome.storage.local.get(['enabled', 'settings']).then(value => {
    enabled = value.enabled === true; settings = AIBreak.settings(value.settings);
    if (!enabled) mode = 'free';
    apply(); handshake();
  }).catch(() => { apply(); handshake(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) settings = AIBreak.settings(changes.settings.newValue);
    if (changes.enabled) {
      enabled = changes.enabled.newValue === true;
      mode = enabled ? 'pause' : 'free'; reason = enabled ? 'connecting' : 'disabled';
      attempted = false; apply(); handshake();
    }
  });
  const observer = new MutationObserver(records => {
    if (records.every(record => record.target === host || host?.contains(record.target))) return;
    if (!scheduled) scheduled = setTimeout(() => { scheduled = null; apply(); }, 50);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['src', 'class', 'style', 'hidden', 'aria-hidden'] });
  const interval = setInterval(apply, 250);
  const heartbeat = setInterval(() => { if (enabled || !connected) handshake(); }, 10000);
  document.addEventListener('visibilitychange', () => { apply(); handshake(); });
  window.addEventListener('pageshow', () => { apply(); handshake(); });
  document.addEventListener('loadeddata', () => { attempted = false; apply(); }, true);
  const health = setInterval(() => {
    if (!chrome.runtime.id) {
      stopped = true; mode = 'free'; observer.disconnect(); clearTimeout(scheduled);
      clearInterval(interval); clearInterval(heartbeat); clearInterval(health); host?.remove();
    }
  }, 5000);
})();
