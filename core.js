/* Shared policy. No page content, URLs or account data are retained. */
(function (root) {
  'use strict';
  const defaults = { autoResume: true, completionDelay: 300, sound: false };
  function settings(value = {}) {
    if (!value || typeof value !== 'object') value = {};
    return {
      autoResume: typeof value.autoResume === 'boolean' ? value.autoResume : defaults.autoResume,
      completionDelay: [0, 300, 800].includes(value.completionDelay) ? value.completionDelay : defaults.completionDelay,
      sound: typeof value.sound === 'boolean' ? value.sound : defaults.sound
    };
  }
  function policy(enabled, chats, videos, target) {
    const selected = videos.find(t => t.id === target) ||
      [...videos].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    const generating = chats.some(t => t.state === 'busy');
    return {
      enabled, generating, target: selected?.id ?? null,
      reason: !enabled ? 'disabled' : generating ? 'busy' :
        !chats.length ? 'no-chat' : chats.some(t => t.state === 'unknown') ? 'unknown' : 'idle',
      mode: !enabled ? 'free' : generating ? 'play' : 'pause'
    };
  }
  function detector(delay = 300) {
    let last = 'unknown', missingSince = null, cancelled = false;
    return {
      cancel() { cancelled = true; last = 'idle'; },
      reset() { last = 'unknown'; missingSince = null; cancelled = false; },
      sample(raw, now, configuredDelay = delay) {
        if (cancelled) {
          if (raw !== 'busy') cancelled = false;
          last = 'idle';
          return last;
        }
        if (raw === 'busy') { missingSince = null; last = 'busy'; }
        else {
          missingSince ??= now;
          if (last !== 'busy' || now - missingSince >= configuredDelay) last = raw;
        }
        return last;
      }
    };
  }
  const api = { defaults, settings, policy, detector, leaseMs: 30000 };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AIBreak = api;
})(globalThis);
