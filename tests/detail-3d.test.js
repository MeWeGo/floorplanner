/* 3D detail setting: Auto / High / Fast (fp_det3d), on the real det3DMode / det3DFor / setDet3D. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf } = require('./helpers/repo');

const src = read('app.js').replace(/\r\n/g, '\n');

function sandbox(stored) {
  const store = { fp_det3d: stored }, builds = [];
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
  const api = new Function('localStorage', 'ui', 'T3', 'build3D',
    constLineOf(src, 'DET3D_AUTO') + '\n' + ['det3DMode', 'det3DFor', 'setDet3D'].map(n => fnSrcOf(src, n)).join('\n')
    + '\nreturn { det3DMode, det3DFor, setDet3D, DET3D_AUTO };');
  const ui = { view3d: true };
  return { store, builds, ui, ...api(localStorage, ui, {}, f => builds.push(f)) };
}

test('auto drops detail only on dense plans', () => {
  const s = sandbox(null);
  assert.strictEqual(s.det3DMode(), 'auto');
  assert.strictEqual(s.det3DFor(s.DET3D_AUTO - 1), 1);
  assert.strictEqual(s.det3DFor(s.DET3D_AUTO), 0);
});

test('high and fast override the plan size; bad stored values fall back to auto', () => {
  assert.strictEqual(sandbox('high').det3DFor(1e6), 1);
  assert.strictEqual(sandbox('fast').det3DFor(1), 0);
  assert.strictEqual(sandbox('junk').det3DMode(), 'auto');
});

test('setDet3D saves, rebuilds once, ignores unknown and unchanged modes', () => {
  const s = sandbox(null);
  s.setDet3D('high');
  assert.strictEqual(s.store.fp_det3d, 'high');
  assert.strictEqual(s.builds.length, 1);
  s.setDet3D('high'); s.setDet3D('ultra');
  assert.strictEqual(s.builds.length, 1);
  assert.strictEqual(s.det3DMode(), 'high');
});

test('build3D and the floor list use the setting', () => {
  assert.match(fnSrcOf(src, 'build3D'), /const det = det3DFor\(nObj\)/);
  assert.match(fnSrcOf(src, 'v3dListHtml'), /data-vdet/);
  assert.match(fnSrcOf(src, 'v3dListToggle'), /setDet3D\(/);
});

test('distance boxes: Auto swaps a far item for its box, High never does', () => {
  const run = mode => {
    const e = { hi: { visible: true }, lo: { visible: false }, c: { x: 0 }, d2: 2500 * 2500, far: false };
    const T3 = { lods: [e], cam: { position: { distanceToSquared: () => 9000 * 9000 } } };
    let shadows = 0;
    new Function('T3', 'det3DMode', 'markShadows', fnSrcOf(src, 'lod3D') + '\nlod3D(false);')(T3, () => mode, () => shadows++);
    return { far: e.far, hi: e.hi.visible, lo: e.lo.visible, shadows };
  };
  assert.deepStrictEqual(run('auto'), { far: true, hi: false, lo: true, shadows: 1 });
  assert.deepStrictEqual(run('fast'), { far: true, hi: false, lo: true, shadows: 1 });
  assert.deepStrictEqual(run('high'), { far: false, hi: true, lo: false, shadows: 0 });
});
