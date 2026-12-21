/* Right-angle and parallel drawing guides (angle lock off, and with angle lock on for walls off the 15° step):
   runs the real snapPt() (+ snapWallGuide, snapRay) and drawPreview() cut out
   of app.js with fnSrcOf. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const src = read('app.js');

function env(walls, opts = {}) {
  const fn = new Function('walls', 'opts', `
    const ui = { snap: opts.snap !== false, angle: !!opts.angle, polyPts: null, draw: opts.draw || null, cur: null, drag: null, typed: '' };
    const view = { z: opts.z || 1 };
    const P = { grid: opts.grid ?? 50, gridType: opts.gridType || 'square', wallT: 20 };
    const F = () => ({ walls, rooms: [], slabs: [], voids: [], drafts: [], axes: [] });
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const rnd = (v, s) => Math.round(v / s) * s;
    const underlayPts = () => opts.underlay || [];
    const snapMids = () => opts.mids || [];
    const snapCenters = () => opts.centers || [];
    const axisSnapPts = () => opts.axes || [];
    const trackRefs = () => opts.refs || [];
    const snapToGrid = p => P.gridType === 'none' ? { x: p.x, y: p.y } : { x: rnd(p.x, P.grid), y: rnd(p.y, P.grid) };
    ${fnSrcOf(src, 'snapRay')}
    ${fnSrcOf(src, 'snapWallGuide')}
    ${fnSrcOf(src, 'snapPt')}
    return { snapPt, ui, P, view };
  `);
  return fn(walls, opts);
}

const W = (id, ax, ay, bx, by, extra = {}) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 20, ...extra });

test('P.grid = 50: drawing from end of horizontal wall at 88 deg snaps exactly vertical, length multiple of 50', () => {
  const w1 = W('w1', 0, 0, 200, 0);
  const { snapPt } = env([w1], { grid: 50, angle: false });
  const from = { x: 200, y: 0 };
  const ang = 88 * Math.PI / 180;
  const p = { x: from.x + 140 * Math.cos(ang), y: from.y + 140 * Math.sin(ang) };
  const q = snapPt(p, from, null);
  assert.strictEqual(q.x, 200);
  assert.strictEqual(q.y, 150);
  assert.strictEqual(q.hit, null);
  assert.deepStrictEqual(q.guide2, { kind: 'perp', ref: 'w1', at: from });
});

test('distant 30-degree wall: 2 deg off snaps to exact 30 deg parallel and grid-snapped length', () => {
  const rad30 = 30 * Math.PI / 180;
  const w30 = W('w30', 0, 200, 300 * Math.cos(rad30), 200 + 300 * Math.sin(rad30));
  const { snapPt } = env([w30], { grid: 50, angle: false });
  const from = { x: 0, y: 0 };
  const ang32 = 32 * Math.PI / 180;
  const p = { x: 140 * Math.cos(ang32), y: 140 * Math.sin(ang32) };
  const q = snapPt(p, from, null);
  assert.ok(Math.abs(Math.atan2(q.y - from.y, q.x - from.x) * 180 / Math.PI - 30) < 0.01);
  assert.ok(Math.abs(Math.hypot(q.x - from.x, q.y - from.y) - 150) < 0.01);
  assert.deepStrictEqual(q.guide2, { kind: 'par', ref: 'w30', at: from });

  // Opposite ray (-150 deg / 210 deg) also aligns parallel
  const ang208 = 208 * Math.PI / 180;
  const qBack = snapPt({ x: 95 * Math.cos(ang208), y: 95 * Math.sin(ang208) }, from, null);
  assert.ok(Math.abs(Math.atan2(qBack.y, qBack.x) * 180 / Math.PI + 150) < 0.01);
  assert.ok(Math.abs(Math.hypot(qBack.x, qBack.y) - 100) < 0.01);
  assert.strictEqual(qBack.guide2.kind, 'par');

  // Perpendicular to the distant 30-degree wall (120 deg, raw 122 deg)
  const ang122 = 122 * Math.PI / 180;
  const qPerp = snapPt({ x: 110 * Math.cos(ang122), y: 110 * Math.sin(ang122) }, from, null);
  assert.ok(Math.abs(Math.atan2(qPerp.y, qPerp.x) * 180 / Math.PI - 120) < 0.01);
  assert.strictEqual(qPerp.guide2.kind, 'perp');
  assert.strictEqual(qPerp.guide2.ref, 'w30');
});

test('10 degrees off falls back to free grid snap with no guide2', () => {
  const w1 = W('w1', 0, 0, 200, 0);
  const { snapPt } = env([w1], { grid: 50, angle: false });
  const from = { x: 0, y: 0 };
  const ang10 = 10 * Math.PI / 180;
  const p = { x: 200 * Math.cos(ang10), y: 200 * Math.sin(ang10) }; // ~(196.96, 34.73)
  const q = snapPt(p, from, null);
  assert.strictEqual(q.x, 200);
  assert.strictEqual(q.y, 50);
  assert.strictEqual(q.guide2, undefined);
});

test('Shift returns raw point without snapping or guide2', () => {
  const w1 = W('w1', 0, 0, 200, 0);
  const { snapPt } = env([w1], { grid: 50, angle: false });
  const from = { x: 200, y: 0 };
  const p = { x: 203.4, y: 141.7 };
  const q = snapPt(p, from, { shiftKey: true });
  assert.deepStrictEqual(q, { x: 203.4, y: 141.7, hit: null });
});

test('ui.angle on: a nearby 22-degree wall direction beats the 15-degree step', () => {
  const rad22 = 22 * Math.PI / 180;
  const w22 = W('w22', 0, 100, 300 * Math.cos(rad22), 100 + 300 * Math.sin(rad22));
  const { snapPt } = env([w22], { grid: 50, angle: true });
  const from = { x: 0, y: 0 };
  const ang23 = 23 * Math.PI / 180; // plain angle lock would give 30°; the parallel guide gives exactly 22°
  const q = snapPt({ x: 140 * Math.cos(ang23), y: 140 * Math.sin(ang23) }, from, null);
  assert.ok(Math.abs(Math.atan2(q.y, q.x) * 180 / Math.PI - 22) < 0.01);
  assert.strictEqual(q.guide2.kind, 'par');
  // far from any wall direction: the 15° step as before
  const q3 = snapPt({ x: 140 * Math.cos(Math.PI / 4), y: 140 * Math.sin(Math.PI / 4) }, from, null);
  assert.ok(Math.abs(Math.atan2(q3.y, q3.x) * 180 / Math.PI - 45) < 0.01); assert.strictEqual(q3.guide2, undefined);
});

test('preferences: perpendicular beats parallel, touching beats distant, hidden/curved/ignored/far walls skipped', () => {
  // Corner at (0, 0): both horizontal wH and vertical wV touch (0, 0); drawing vertically matches wH (perp) and wV (par)
  const wH = W('wH', -200, 0, 0, 0);
  const wV = W('wV', 0, -200, 0, 0);
  const resCorner = env([wV, wH], { grid: 50 }).snapPt({ x: 2, y: 140 }, { x: 0, y: 0 }, null);
  assert.strictEqual(resCorner.guide2.kind, 'perp');
  assert.strictEqual(resCorner.guide2.ref, 'wH');

  // Touching wall at 0 deg beats distant wall at 2 deg when drawing at 2 deg
  const rad2 = 2 * Math.PI / 180;
  const wTouch = W('wTouch', -100, 0, 0, 0);
  const wDist = W('wDist', 0, 100, 200 * Math.cos(rad2), 100 + 200 * Math.sin(rad2));
  const resTouch = env([wDist, wTouch], { grid: 50 }).snapPt({ x: 150 * Math.cos(rad2), y: 150 * Math.sin(rad2) }, { x: 0, y: 0 }, null);
  assert.strictEqual(resTouch.guide2.ref, 'wTouch');
  assert.strictEqual(resTouch.y, 0);

  // Hidden, curved, ignored, >800 cm walls are skipped
  const rad25 = 25 * Math.PI / 180;
  const skipped = [
    W('hid', 0, 100, 200 * Math.cos(rad25), 100 + 200 * Math.sin(rad25), { hidden: true }),
    W('curv', 0, 120, 200 * Math.cos(rad25), 120 + 200 * Math.sin(rad25), { bulge: 25 }),
    W('ign', 0, 140, 200 * Math.cos(rad25), 140 + 200 * Math.sin(rad25)),
    W('far', 0, 850, 200 * Math.cos(rad25), 850 + 200 * Math.sin(rad25)),
  ];
  const resSkip = env(skipped, { grid: 50 }).snapPt({ x: 150 * Math.cos(rad25), y: 150 * Math.sin(rad25) }, { x: 0, y: 0 }, null, new Set(['ign']));
  assert.strictEqual(resSkip.guide2, undefined);

  // At most 12 nearest walls within 800 cm are considered
  const walls13 = [];
  for (let i = 0; i < 12; i++) walls13.push(W('n' + i, 0, 50 + i * 20, 100, 50 + i * 20)); // 12 horizontal walls within 270 cm
  walls13.push(W('w13', 0, 500, 200 * Math.cos(rad25), 500 + 200 * Math.sin(rad25))); // 13th wall at 500 cm, 25 deg
  const res13 = env(walls13, { grid: 50 }).snapPt({ x: 150 * Math.cos(rad25), y: 150 * Math.sin(rad25) }, { x: 0, y: 0 }, null);
  assert.strictEqual(res13.guide2, undefined);
});

test('endpoint snap still wins over directional guides, and gridType none keeps raw length', () => {
  const w1 = W('w1', 0, 0, 200, 0);
  const wEnd = W('wEnd', 200, 137, 300, 137);
  const { snapPt } = env([w1, wEnd], { grid: 50, z: 1 });
  const qEnd = snapPt({ x: 204, y: 140 }, { x: 200, y: 0 }, null);
  assert.deepStrictEqual(qEnd, { x: 200, y: 137, hit: 'end' });

  const rad30 = 30 * Math.PI / 180;
  const w30 = W('w30', 0, 200, 300 * Math.cos(rad30), 200 + 300 * Math.sin(rad30));
  const qNone = env([w30], { grid: 50, gridType: 'none' }).snapPt({ x: 137 * Math.cos(31 * Math.PI / 180), y: 137 * Math.sin(31 * Math.PI / 180) }, { x: 0, y: 0 }, null);
  assert.ok(Math.abs(Math.hypot(qNone.x, qNone.y) - 137) < 0.01);
  assert.ok(Math.abs(Math.atan2(qNone.y, qNone.x) * 180 / Math.PI - 30) < 0.01);

  // Projected ray also honours trackRefs alignment within tol
  const refPt = { x: 0, y: 148 };
  const qTrack = env([w1], { grid: 50, refs: [refPt] }).snapPt({ x: 200 + 145 * Math.cos(88 * Math.PI / 180), y: 145 * Math.sin(88 * Math.PI / 180) }, { x: 200, y: 0 }, null);
  assert.strictEqual(qTrack.x, 200);
  assert.strictEqual(qTrack.y, 148);
  assert.strictEqual(qTrack.guide2.kind, 'perp');
  assert.deepStrictEqual(qTrack.guides, [{ from: refPt, axis: 'y' }]);
});

test('drawPreview renders perp corner square (12 px / view.z) and par symbol + dashed line using pal().guide and pal().halo', () => {
  const renderPreview = (walls, cur, z = 2) => {
    const gPv = { innerHTML: '' };
    new Function('walls', 'cur', 'z', 'gPv', `
      const ui = { view3d: false, snap: true, shift: false, raw: cur, cur, draw: { start: cur.guide2.at }, typed: '', lenTyped: '', drag: null };
      const tool = 'wall', sel = [], placing = null, view = { z }, P = { wallT: 20 };
      const T3 = null, POLY_TOOLS = new Set(), SNAP_HINT_TOOLS = new Set();
      const F = () => ({ walls, rooms: [] });
      const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const $ = id => id === '#gPv' ? gPv : null;
      const pal = () => ({ text: '#151921', halo: '#faf8f5', accent: '#1d4ed8', guide: '#0891b2' });
      const fmtLen = v => Math.round(v) + ' cm', typedUnit = () => ' cm';
      ${fnSrcOf(src, 'drawPreview')}
      drawPreview();
    `)(walls, cur, z, gPv);
    return gPv.innerHTML;
  };

  const wH = W('wH', 0, 0, 200, 0);
  const svgPerp = renderPreview([wH], { x: 200, y: 150, guide2: { kind: 'perp', ref: 'wH', at: { x: 200, y: 0 } } }, 2);
  // 12 px / view.z (= 2) = 6 cm from (200, 0) along (0, 1) and (-1, 0): points 200,6 194,6 194,0
  assert.match(svgPerp, /<polyline points="200,6 194,6 194,0"[^>]*stroke="#0891b2"/);

  const wP = W('wP', 0, 200, 200, 200);
  const svgPar = renderPreview([wP], { x: 150, y: 0, guide2: { kind: 'par', ref: 'wP', at: { x: 0, y: 0 } } }, 2);
  assert.match(svgPar, /<line x1="0" y1="200" x2="200" y2="200"[^>]*stroke="#0891b2"[^>]*stroke-dasharray=/);
  assert.match(svgPar, /<text[^>]*font-size="6\.5"[^>]*fill="#0891b2"[^>]*stroke="#faf8f5"[^>]*paint-order="stroke"[^>]*>∥<\/text>/);
});

test('angle lock on: a 32-degree wall still gets an exact right angle; orthogonal plans keep the 15-degree step without a glyph', () => {
  const r = 32 * Math.PI / 180, b = { x: 300 * Math.cos(r), y: 300 * Math.sin(r) };
  const { snapPt } = env([W('w32', 0, 0, b.x, b.y)], { grid: 50, angle: true });
  const a = 124 * Math.PI / 180, q = snapPt({ x: b.x + 140 * Math.cos(a), y: b.y + 140 * Math.sin(a) }, b, null);
  assert.ok(Math.abs(Math.atan2(q.y - b.y, q.x - b.x) * 180 / Math.PI - 122) < 0.01);
  assert.strictEqual(q.guide2.kind, 'perp');
  const o = env([W('w1', 0, 0, 200, 0)], { grid: 50, angle: true });
  const q2 = o.snapPt({ x: 200 + 140 * Math.cos(88 * Math.PI / 180), y: 140 * Math.sin(88 * Math.PI / 180) }, { x: 200, y: 0 }, null);
  assert.strictEqual(q2.x, 200); assert.strictEqual(q2.guide2, undefined);
});
