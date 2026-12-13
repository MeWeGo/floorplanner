/* Large-plan furniture speed: which items may share one InstancedMesh in 3D (furnInstSig), and the wiring
   that keeps picking / moving / realistic-look classes working on instanced copies. The merge, instancing,
   picking and 2D per-item writes are driven for real by the smoke checks "multi-part furniture …",
   "3D instancing …" and "2D speed …". */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf } = require('./helpers/repo');

const src = read('app.js');
const { furnInstSig } = new Function(`${constLineOf(src, 'INST_LAYER')}\n${fnSrcOf(src, 'furnInstSig')}\nreturn { furnInstSig };`)();

const item = (extra = {}) => Object.assign({ id: 'a1', type: 'custom', name: 'Modül', icon: '▭', k: 'rect', w: 300, d: 40, h: 120, color: '#888888', x: 0, y: 0, rot: 0, label: '', parts: [{ type: 'box', x: 0, y: 0, z: 0, w: 300, d: 40, h: 120 }] }, extra);

test('copies that differ only in id, place, rotation, label, name, icon or layer share a signature', () => {
  const a = furnInstSig(item());
  assert.ok(a);
  assert.strictEqual(furnInstSig(item({ id: 'b2', x: 500, y: -40, rot: 90, label: 'B', name: 'Other', icon: '★', layer: 'L2' })), a);
});

test('anything that changes the model gives a different signature', () => {
  const a = furnInstSig(item());
  for (const extra of [{ w: 301 }, { h: 100 }, { color: '#000000' }, { rx: 10 }, { lon: 0 }, { parts: [{ type: 'cyl', x: 0, y: 0, z: 0, w: 40, d: 40, h: 120 }] }, { pbase: { w: 200, d: 40, h: 120 } }]) {
    assert.notStrictEqual(furnInstSig(item(extra)), a, JSON.stringify(extra));
  }
});

test('stairs, ramps and roofs are never instanced', () => {
  for (const k of ['stairs', 'ramp', 'roof']) assert.strictEqual(furnInstSig(item({ k })), '');
});

test('wiring: build collects items, picking maps back to the original, live moves leave the instance', () => {
  const b3 = fnSrcOf(src, 'build3D');
  assert.match(b3, /furnBuilt\.push\(\{ o, g \}\)/);
  assert.match(b3, /furnInstances3D\(S, furnBuilt\)/);
  assert.match(b3, /merge: true, exGeo: new Map\(\)/, 'plan 3D merges parts and caches extrusions');
  const fi = fnSrcOf(src, 'furnInstances3D');
  assert.match(fi, /layers\.set\(INST_LAYER\)/, 'originals leave the drawn layer');
  assert.match(fi, /im\.raycast = instRaycast3D/);
  assert.match(fi, /fpMirror \|\| m0\.userData\.litSwap\) continue/, 'mirrors and light parts keep their own mesh');
  assert.match(fnSrcOf(src, 'instRaycast3D'), /h\.object = src/);
  assert.match(fnSrcOf(src, 'moveFurn3D'), /unInst3D\(g\)/);
  const v3 = read('js/view3d.js');
  assert.ok((v3.match(/unInst3D\(g\)/g) || []).length >= 2, 'drag and resize in 3D leave the instance');
  assert.match(fnSrcOf(src, 'realClass'), /u\.furnId \|\| u\.furnInst/);
  // the studio keeps one mesh per part (its preview maps children[i] to part i)
  assert.doesNotMatch(read('js/furniture-studio.js'), /merge: true/);
});
