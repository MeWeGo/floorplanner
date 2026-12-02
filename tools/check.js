#!/usr/bin/env node
/* One command for the pre-commit checks (AGENTS.md rule 8). Zero dependencies.

     node tools/check.js                 syntax + shared blocks + unit tests (~10 s)
     node tools/check.js --smoke         … then the whole browser smoke test
     node tools/check.js --smoke walls   … then only the smoke checks whose name contains "walls"

   Stops at the first failing step and exits with its code. */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const smokeAt = args.indexOf('--smoke');
const smoke = smokeAt >= 0, smokeOnly = smoke ? args.slice(smokeAt + 1).join(' ') : '';

const appFiles = [...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/<script src="(js\/[\w-]+\.js)"><\/script>/g)].map(m => m[1]);
const testFiles = fs.readdirSync(path.join(ROOT, 'tests')).filter(f => f.endsWith('.test.js')).map(f => path.join('tests', f));

function step(name, argv, env) {
  const t = Date.now();
  process.stdout.write(`\n▶ ${name}\n`);
  const r = spawnSync(process.execPath, argv, { cwd: ROOT, stdio: 'inherit', env: Object.assign({}, process.env, env) });
  const s = ((Date.now() - t) / 1000).toFixed(1);
  if (r.status !== 0) { console.error(`✖ ${name} failed (${s} s)`); process.exit(r.status || 1); }
  console.log(`✔ ${name} (${s} s)`);
}

for (const f of [...appFiles, 'mcp/server.js', 'mcp/bridge.js', 'presence/worker.mjs']) {
  const r = spawnSync(process.execPath, ['--check', f], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) { console.error(`✖ node --check ${f}\n${r.stderr}`); process.exit(1); }
}
console.log(`✔ node --check: ${appFiles.length} app scripts + MCP + bridge + worker`);
step('shared blocks in sync (tools/sync-blocks.js --check)', ['tools/sync-blocks.js', '--check']);
step('unit tests', ['--test', '--test-reporter=dot', ...testFiles]);
if (smoke) step('browser smoke' + (smokeOnly ? ` (only "${smokeOnly}")` : ''), ['tests/browser-smoke.js'], smokeOnly ? { SMOKE_ONLY: smokeOnly } : {});
else console.log('\n(browser smoke skipped: add --smoke [filter]; CI always runs it)');
