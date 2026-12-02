'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ROOT, read } = require('./helpers/repo');
const { syncText } = require('../tools/sync-blocks');

test('repo blocks are in sync with app.js', () => {
  const appText = read('app.js');
  for (const rel of ['mcp/server.js', 'presence/worker.mjs']) {
    const targetText = read(rel);
    const res = syncText(appText, targetText);
    assert.deepStrictEqual(res.changed, [], `${rel} has out-of-sync blocks: ${res.changed.join(', ')}`);
    assert.strictEqual(res.text, targetText, `${rel} text should be unchanged`);
  }
});

test('syncText replaces changed block, keeps CRLF, leaves outside text byte-identical, ignores missing tags', () => {
  const appText = [
    'const ignored = 1;',
    '/* ONLY-APP:BEGIN */',
    'const onlyApp = true;',
    '/* ONLY-APP:END */',
    '/* ALPHA:BEGIN — header */',
    'function alpha() {',
    '  return 42;',
    '}',
    '/* ALPHA:END */',
    'const afterApp = 2;',
  ].join('\n');

  const prefix = '/* keep-bytes-exact: \t  */\r\n';
  const suffix = '/* ALPHA:END */\r\n/* ONLY-TARGET:BEGIN */\r\nconst keepMe = 99;\r\n/* ONLY-TARGET:END */\r\ntrailer\r\n';
  const targetText =
    prefix +
    '/* ALPHA:BEGIN — stale */\r\nfunction alpha() {\r\n  return 0;\r\n}\r\n' +
    suffix;

  const res = syncText(appText, targetText);
  assert.deepStrictEqual(res.changed, ['ALPHA']);

  const expected =
    prefix +
    '/* ALPHA:BEGIN — header */\r\nfunction alpha() {\r\n  return 42;\r\n}\r\n' +
    suffix;
  assert.strictEqual(res.text, expected);
  assert.ok(res.text.startsWith(prefix));
  assert.ok(res.text.endsWith(suffix));
  assert.ok(!res.text.includes('ONLY-APP'));

  // Calling syncText again on the synced CRLF target against LF appText reports no changes
  const res2 = syncText(appText, res.text);
  assert.deepStrictEqual(res2.changed, []);
  assert.strictEqual(res2.text, res.text);
});

test('syncText throws on duplicate TAG or BEGIN without END', () => {
  assert.throws(
    () => syncText('/* DUP:BEGIN */\n/* DUP:END */\n/* DUP:BEGIN */\n/* DUP:END */', ''),
    /Duplicate/
  );
  assert.throws(
    () => syncText('/* OPEN:BEGIN */\nconst a = 1;', ''),
    /BEGIN without END/
  );
});

test('CLI --check exits 0 on the repo', () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sync-blocks.js'), '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.strictEqual(res.status, 0, `stderr: ${res.stderr}\nstdout: ${res.stdout}`);
  assert.strictEqual(res.stdout.trim(), 'all blocks in sync');
});
