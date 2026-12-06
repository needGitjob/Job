const { test } = require('node:test');
const assert = require('node:assert/strict');
const { policy, detector, settings } = require('../core');
test('any busy chat permits only the selected video', () => {
  const result = policy(true, [{ state: 'idle' }, { state: 'busy' }], [{ id: 3 }, { id: 4 }], 4);
  assert.equal(result.mode, 'play'); assert.equal(result.target, 4);
});
test('unknown or missing chats fail closed', () => {
  for (const chats of [[], [{ state: 'unknown' }], [{ state: 'idle' }]]) assert.equal(policy(true, chats, [], null).mode, 'pause');
});
test('disabled always releases control', () => {
  assert.equal(policy(false, [{ state: 'busy' }], [], null).mode, 'free');
});
test('closed target falls back deterministically to most recently accessed', () => {
  assert.equal(policy(true, [], [{ id: 1, lastAccessed: 20 }, { id: 2, lastAccessed: 30 }], 99).target, 2);
});
test('brief gaps do not interrupt generation; persistent absence finishes', () => {
  const d = detector();
  assert.equal(d.sample('busy', 0), 'busy');
  assert.equal(d.sample('idle', 10), 'busy');
  assert.equal(d.sample('busy', 200), 'busy');
  assert.equal(d.sample('idle', 250), 'busy');
  assert.equal(d.sample('idle', 550), 'idle');
});
test('stop click takes precedence over stale busy DOM until stop disappears', () => {
  const d = detector(); d.sample('busy', 0); d.cancel();
  assert.equal(d.sample('busy', 1), 'idle');
  assert.equal(d.sample('busy', 1000), 'idle');
  assert.equal(d.sample('idle', 1001), 'idle');
  assert.equal(d.sample('busy', 1002), 'busy');
});
test('navigation reset clears busy grace', () => {
  const d = detector(); d.sample('busy', 0); d.reset();
  assert.equal(d.sample('unknown', 1), 'unknown');
});
test('zero delay completes immediately and long Thinking remains busy', () => {
  const d = detector();
  for (const time of [0, 60000, 3600000]) assert.equal(d.sample('busy', time), 'busy');
  assert.equal(d.sample('idle', 3600001, 0), 'idle');
});
test('settings reject invalid types and unsupported delays', () => {
  assert.deepEqual(settings({ autoResume: 'false', completionDelay: -1, sound: 1 }), { autoResume: true, completionDelay: 300, sound: false });
});
