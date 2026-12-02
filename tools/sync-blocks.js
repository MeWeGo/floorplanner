'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = ['mcp/server.js', 'presence/worker.mjs'];

/**
 * Extract all `/* TAG:BEGIN` ... `/* TAG:END *\/` blocks from `src`.
 * Uses the exact same extent as `markerBlock` in tests/helpers/repo.js:
 * from the start of `/* TAG:BEGIN` up to (not including) `/* TAG:END *\/`.
 */
function extractBlocks(src) {
  const blocks = new Map();
  const beginRe = /\/\* ([A-Za-z0-9_-]+):BEGIN/g;
  let m;
  while ((m = beginRe.exec(src))) {
    const tag = m[1];
    if (blocks.has(tag)) {
      throw new Error(`Duplicate BEGIN marker for ${tag}`);
    }
    const endMarker = `/* ${tag}:END */`;
    const firstEnd = src.indexOf(endMarker);
    if (firstEnd >= 0 && firstEnd < m.index) {
      throw new Error(`END before BEGIN for ${tag}`);
    }
    const endIdx = src.indexOf(endMarker, m.index + m[0].length);
    if (endIdx < 0) {
      throw new Error(`BEGIN without END for ${tag}`);
    }
    const secondEnd = src.indexOf(endMarker, endIdx + endMarker.length);
    if (secondEnd >= 0) {
      throw new Error(`Duplicate END marker for ${tag}`);
    }
    blocks.set(tag, {
      tag,
      start: m.index,
      end: endIdx,
      raw: src.slice(m.index, endIdx),
    });
  }
  return blocks;
}

/**
 * Replace every marker block in `targetText` whose tag also exists in `appText`
 * with the version from `appText`, preserving `targetText`'s line endings.
 * Returns `{ text, changed }`.
 */
function syncText(appText, targetText) {
  const appBlocks = extractBlocks(appText);
  const targetBlocks = extractBlocks(targetText);
  const eol = /\r\n/.test(targetText) ? '\r\n' : '\n';

  const sorted = [...targetBlocks.values()].sort((a, b) => a.start - b.start);
  const changed = [];
  let out = '';
  let pos = 0;

  for (const tb of sorted) {
    const ab = appBlocks.get(tb.tag);
    if (!ab) continue;
    const appNorm = ab.raw.replace(/\r\n/g, '\n');
    const targetNorm = tb.raw.replace(/\r\n/g, '\n');
    if (appNorm !== targetNorm) {
      if (tb.start < pos) {
        throw new Error(`Overlapping marker block ${tb.tag}`);
      }
      const replacement = eol === '\r\n' ? appNorm.replace(/\n/g, '\r\n') : appNorm;
      out += targetText.slice(pos, tb.start) + replacement;
      pos = tb.end;
      changed.push(tb.tag);
    }
  }
  out += targetText.slice(pos);
  return { text: out, changed };
}

function readAppText() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="(js\/[\w-]+\.js)"><\/script>/g)].map(m => m[1]);
  return scripts.map(rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n');
}

function main() {
  const check = process.argv.includes('--check');
  let appText;
  try {
    appText = readAppText();
    extractBlocks(appText);
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }

  let anyChanged = false;
  for (const rel of TARGETS) {
    const abs = path.join(ROOT, rel);
    let targetText, res;
    try {
      targetText = fs.readFileSync(abs, 'utf8');
      res = syncText(appText, targetText);
    } catch (err) {
      console.error(`${rel}: ${err.message}`);
      process.exit(2);
    }
    if (res.changed.length > 0) {
      anyChanged = true;
      if (check) {
        for (const tag of res.changed) {
          console.log(`${rel}: ${tag} out of sync`);
        }
      } else {
        fs.writeFileSync(abs, res.text, 'utf8');
        for (const tag of res.changed) {
          console.log(`${rel}: ${tag} updated`);
        }
      }
    }
  }

  if (!anyChanged) {
    console.log('all blocks in sync');
    process.exit(0);
  }
  process.exit(check ? 1 : 0);
}

module.exports = { syncText };
if (require.main === module) {
  main();
}
