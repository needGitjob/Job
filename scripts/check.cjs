const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const manifest = JSON.parse(fs.readFileSync('manifest.json'));
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions, ['storage']);
assert.deepEqual(manifest.host_permissions, ['https://chatgpt.com/*', 'https://www.douyin.com/*']);
for (const file of ['core.js','background.js','chatgpt.js','douyin.js','popup.js']) execFileSync(process.execPath, ['--check', file]);
for (const file of [manifest.background.service_worker, manifest.action.default_popup,
  ...Object.values(manifest.icons), ...manifest.content_scripts.flatMap(script => script.js)]) assert.ok(fs.existsSync(file), file);
assert.ok(!fs.readFileSync('popup.html', 'utf8').match(/\son\w+=/i), 'No inline event handlers');
console.log('Manifest, packaged paths and JavaScript syntax OK');
