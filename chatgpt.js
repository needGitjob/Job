(() => {
  'use strict';
  const machine = AIBreak.detector();
  let settings = AIBreak.defaults, enabled = false, last, lastSentAt = 0, path = location.pathname;
  let timer, stopped = false;
  const stopSelector = 'button[data-testid="stop-button"],button[data-testid="stop-generation-button"],button[aria-label]';
  const stopLabel = /^(stop (streaming|generating|responding|response|generation)|停止(生成|回答|回复|响应)|停止串流)$/i;
  function visible(element) {
    if (!element?.getClientRects().length || element.closest('[hidden],[aria-hidden="true"]')) return false;
    const style = getComputedStyle(element);
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }
  function isStop(button) {
    return visible(button) && (['stop-button', 'stop-generation-button'].includes(button.dataset.testid) ||
      stopLabel.test((button.getAttribute('aria-label') || '').trim()));
  }
  function rawState() {
    if ([...document.querySelectorAll(stopSelector)].some(isStop)) return 'busy';
    // Recognize the composer, not messages or model response text.
    return visible(document.querySelector('#prompt-textarea')) ? 'idle' : 'unknown';
  }
  function snapshot() {
    if (path !== location.pathname) { path = location.pathname; machine.reset(); }
    return machine.sample(rawState(), Date.now(), settings.completionDelay);
  }
  function report(force = false) {
    if (stopped || !enabled) return;
    const state = snapshot(), now = Date.now();
    if (force || state !== last || now - lastSentAt >= 15000) {
      last = state; lastSentAt = now;
      chrome.runtime.sendMessage({ type: 'CHAT_CHANGED' }).catch(() => { last = undefined; });
    }
  }
  function schedule() {
    if (!timer) timer = setTimeout(() => { timer = null; report(); }, 50);
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-label', 'data-testid', 'hidden', 'aria-hidden', 'class', 'style'] });
  const interval = setInterval(report, 250);
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type === 'GET_CHAT_STATE') reply({ state: snapshot() });
  });
  document.addEventListener('click', event => {
    if (isStop(event.target.closest?.('button'))) { machine.cancel(); report(true); }
  }, true);
  document.addEventListener('visibilitychange', () => report(true));
  window.addEventListener('pageshow', () => report(true));
  window.addEventListener('pagehide', () => { machine.reset(); });
  chrome.storage.local.get(['enabled', 'settings']).then(value => {
    settings = AIBreak.settings(value.settings); enabled = value.enabled === true; report(true);
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) settings = AIBreak.settings(changes.settings.newValue);
    if (changes.enabled) enabled = changes.enabled.newValue === true;
    report(true);
  });
  const health = setInterval(() => {
    if (!chrome.runtime.id) { stopped = true; clearInterval(interval); clearInterval(health); clearTimeout(timer); observer.disconnect(); }
  }, 5000);
  report();
})();
