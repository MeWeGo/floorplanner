/* Vertical drag of free slabs in 3D (#235): the pure drag maths on the real slabVDrag, plus wiring guards. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const src = read('app.js');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (v, n = 1) => Math.round(v / n) * n;
const slabVDrag = new Function('clamp', 'rnd', 'SLAB_OFF_MAX', fnSrcOf(src, 'slabVDrag') + '; return slabVDrag;')(clamp, rnd, 3000);

test('move changes only off', () => {
  assert.deepStrictEqual(slabVDrag({ off: 0, t: 20 }, 'mv', 47, 5), { off: 45, t: 20 });
  assert.deepStrictEqual(slabVDrag({ off: 10, t: 20 }, 'mv', -100, 0), { off: -90, t: 20 });
});
test('top handle stretches upward, bottom face stays', () => {
  const r = slabVDrag({ off: 0, t: 20 }, 'top', 30, 5);
  assert.deepStrictEqual(r, { off: 30, t: 50 });
  assert.strictEqual(r.off - r.t, -20);
  const d = slabVDrag({ off: 0, t: 20 }, 'top', -10, 5); // thinner, top comes down
  assert.deepStrictEqual(d, { off: -10, t: 10 });
});
test('bottom handle stretches downward, top face (off) stays', () => {
  assert.deepStrictEqual(slabVDrag({ off: 0, t: 20 }, 'bot', -30, 5), { off: 0, t: 50 });
  assert.deepStrictEqual(slabVDrag({ off: 0, t: 20 }, 'bot', 10, 5), { off: 0, t: 10 });
});
test('thickness clamps to 5..100 and the opposite face stays put', () => {
  assert.deepStrictEqual(slabVDrag({ off: 0, t: 20 }, 'top', -500, 0), { off: -15, t: 5 });
  assert.deepStrictEqual(slabVDrag({ off: 0, t: 20 }, 'top', 500, 0), { off: 80, t: 100 });
  assert.deepStrictEqual(slabVDrag({ off: 0, t: 20 }, 'bot', 500, 0), { off: 0, t: 5 });
  assert.deepStrictEqual(slabVDrag({ off: 0, t: 20 }, 'bot', -500, 0), { off: 0, t: 100 });
});
test('off clamps to +-SLAB_OFF_MAX', () => {
  assert.strictEqual(slabVDrag({ off: 2990, t: 20 }, 'mv', 100, 0).off, 3000);
  assert.strictEqual(slabVDrag({ off: -2990, t: 20 }, 'mv', -100, 0).off, -3000);
  const r = slabVDrag({ off: 2990, t: 20 }, 'top', 100, 0);
  assert.ok(r.off <= 3000 && r.t >= 5 && r.t <= 100);
});
test('snapping to 5 cm unless the step is 0 (Shift)', () => {
  assert.strictEqual(slabVDrag({ off: 0, t: 20 }, 'mv', 12.4, 5).off, 10);
  assert.strictEqual(slabVDrag({ off: 0, t: 20 }, 'mv', 12.4, 0).off, 12.4);
  assert.strictEqual(slabVDrag({ off: 0, t: 20 }, 'top', 12.4, 0).t, 32.4);
});
test('missing t / off fall back to 20 / 0', () => {
  assert.deepStrictEqual(slabVDrag({}, 'bot', -10, 5), { off: 0, t: 30 });
});

test('wiring: arrows, drag, one commit, handlers before OrbitControls, bilingual tip', () => {
  const init = fnSrcOf(src, 'init3D');
  const orbit = init.indexOf('new THREE.OrbitControls');
  assert.ok(init.indexOf('d3.slab') > 0 && init.indexOf("slabArrow") > 0 && init.indexOf("slabArrow") < orbit, 'slab arrow pointerdown must precede OrbitControls');
  const pu = init.slice(init.indexOf("window.addEventListener('pointerup'"), orbit);
  assert.match(pu, /if \(d3\.slab\) \{[\s\S]*?commit\(\);[\s\S]*?return;/);
  assert.match(init, /stopImmediatePropagation\(\); e\.preventDefault\(\);\s*const n = new THREE\.Vector3\(\)/);
  assert.match(fnSrcOf(src, 'arrows3D'), /slabArrows3D\(fd\.o\)/);
  assert.match(fnSrcOf(src, 'showSlabTip'), /L\('Kot ', 'Level '\)/);
  assert.match(fnSrcOf(src, 'slabArrows3D'), /isLocked\(o\)/);
});
