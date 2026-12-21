/* Distance and angle between two walls: real helpers cut out of app.js via fnSrcOf. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const src = read('app.js');

const { wallPairInfo, applyWallPairDistance, applyWallPairAngle } = new Function(`
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wLen = w => dist(w.a, w.b);
  const wallArc = w => (w && w.bulge && Math.abs(+w.bulge) >= 0.5 ? {} : null);
  const isLocked = o => !!(o && o.lock);
  const ui = { connWalls: true };
  const F = () => null;
  ${fnSrcOf(src, 'segProj')}
  ${fnSrcOf(src, 'wallPairGeom')}
  ${fnSrcOf(src, 'wallPairInfo')}
  const wallPivot = w => w.pivot === 'b' ? 'b' : 'a', wallFree = w => wallPivot(w) === 'a' ? 'b' : 'a';
  ${fnSrcOf(src, 'wallDeg')}
  ${fnSrcOf(src, 'wallPairLinkLocked')}
  ${fnSrcOf(src, 'moveWallPairLinks')}
  ${fnSrcOf(src, 'applyWallPairDistance')}
  ${fnSrcOf(src, 'applyWallPairAngle')}
  return { wallPairInfo, applyWallPairDistance, applyWallPairAngle };
`)();

const r2 = n => Math.round(n * 100) / 100;

test('(1) parallel horizontal walls: centre & clear distance, side kept, connected walls & openings follow', () => {
  const w1 = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20 };
  const w2 = { id: 'w2', a: { x: 0, y: 200 }, b: { x: 400, y: 200 }, t: 20 };
  const w3 = { id: 'w3', a: { x: 0, y: 0 }, b: { x: 0, y: 200 }, t: 20 }; // b touches w2.a
  const w4 = { id: 'w4', a: { x: 400, y: 200 }, b: { x: 400, y: 500 }, t: 20 }; // a touches w2.b
  const op2 = { id: 'op2', wall: 'w2', d: 150, w: 90 };
  const op3 = { id: 'op3', wall: 'w3', d: 100, w: 80 };
  const op4 = { id: 'op4', wall: 'w4', d: 200, w: 80 };
  const f = { walls: [w1, w2, w3, w4], ops: [op2, op3, op4] };

  const info0 = wallPairInfo(w1, w2);
  assert.strictEqual(info0.parallel, true);
  assert.strictEqual(info0.centre, 200);
  assert.strictEqual(info0.clear, 180);

  // Set centre distance to 300: w2 moves to y = 300 (+y side kept)
  assert.strictEqual(applyWallPairDistance(w1, w2, 300, false, f), true);
  assert.strictEqual(w2.a.y, 300);
  assert.strictEqual(w2.b.y, 300);
  assert.strictEqual(op2.d, 150);
  assert.strictEqual(w3.a.x, 0);
  assert.strictEqual(w3.a.y, 0);
  assert.strictEqual(w3.b.x, 0);
  assert.strictEqual(w3.b.y, 300);
  assert.strictEqual(op3.d, 100); // moved end was b
  assert.strictEqual(w4.a.x, 400);
  assert.strictEqual(w4.a.y, 300);
  assert.strictEqual(w4.b.x, 400);
  assert.strictEqual(w4.b.y, 500);
  assert.strictEqual(op4.d, 100); // moved end was a: 200 + (200 - 300) = 100

  const info1 = wallPairInfo(w1, w2);
  assert.strictEqual(info1.centre, 300);
  assert.strictEqual(info1.clear, 280);

  // Set clear distance to 100 -> centre = 100 + (20 + 20) / 2 = 120
  assert.strictEqual(applyWallPairDistance(w1, w2, 100, true, f), true);
  assert.strictEqual(w2.a.y, 120);
  assert.strictEqual(w2.b.y, 120);
  assert.strictEqual(w3.b.y, 120);
  assert.strictEqual(w4.a.y, 120);
  assert.strictEqual(op4.d, 280); // 100 + (380 - 200) = 280
  assert.strictEqual(wallPairInfo(w1, w2).clear, 100);
  assert.strictEqual(wallPairInfo(w1, w2).centre, 120);

  // Negative side is kept
  const wNeg = { id: 'wn', a: { x: 0, y: -150 }, b: { x: 400, y: -150 }, t: 20 };
  assert.strictEqual(applyWallPairDistance(w1, wNeg, 250, false, { walls: [w1, wNeg], ops: [] }), true);
  assert.strictEqual(wNeg.a.y, -250);
  assert.strictEqual(wNeg.b.y, -250);
});

test('(2) parallel walls rotated 30 degrees: centre & clear distance exact, connected wall follows', () => {
  const rad = Math.PI / 6;
  const ux = Math.cos(rad), uy = Math.sin(rad);
  const nx = -uy, ny = ux;
  const w1 = { id: 'w1', a: { x: 100, y: 50 }, b: { x: r2(100 + 400 * ux), y: r2(50 + 400 * uy) }, t: 20 };
  const w2 = { id: 'w2', a: { x: r2(w1.a.x + 150 * nx), y: r2(w1.a.y + 150 * ny) }, b: { x: r2(w1.b.x + 150 * nx), y: r2(w1.b.y + 150 * ny) }, t: 30 };
  const w3 = { id: 'w3', a: { x: w1.a.x, y: w1.a.y }, b: { x: w2.a.x, y: w2.a.y }, t: 20 };
  const f = { walls: [w1, w2, w3], ops: [{ id: 'op', wall: 'w2', d: 180, w: 90 }] };

  const info0 = wallPairInfo(w1, w2);
  assert.strictEqual(info0.parallel, true);
  assert.ok(Math.abs(info0.centre - 150) < 0.02);
  assert.ok(Math.abs(info0.clear - 125) < 0.02);

  assert.strictEqual(applyWallPairDistance(w1, w2, 240, false, f), true);
  const info1 = wallPairInfo(w1, w2);
  assert.ok(Math.abs(info1.centre - 240) < 0.02);
  assert.ok(Math.abs(info1.clear - 215) < 0.02);
  assert.ok(Math.hypot(w3.b.x - w2.a.x, w3.b.y - w2.a.y) < 0.01);
  assert.strictEqual(w3.a.x, 100);
  assert.strictEqual(w3.a.y, 50);
  assert.strictEqual(f.ops[0].d, 180);

  assert.strictEqual(applyWallPairDistance(w1, w2, 80, true, f), true);
  const info2 = wallPairInfo(w1, w2);
  assert.ok(Math.abs(info2.clear - 80) < 0.02);
  assert.ok(Math.abs(info2.centre - 105) < 0.02);
});

test('(3) non-parallel walls: parallel=false, angle set to 90 and 45 keeping length, pivot and connected free end', () => {
  const w1 = { id: 'w1', a: { x: 100, y: 100 }, b: { x: 500, y: 100 }, t: 20 };
  const w2 = { id: 'w2', a: { x: 100, y: 100 }, b: { x: 300, y: 300 }, t: 20 };
  const L2 = Math.hypot(w2.b.x - w2.a.x, w2.b.y - w2.a.y);
  const w3 = { id: 'w3', a: { x: 300, y: 300 }, b: { x: 500, y: 300 }, t: 20 };
  const f = { walls: [w1, w2, w3], ops: [{ id: 'op', wall: 'w2', d: 120, w: 80 }] };

  const info0 = wallPairInfo(w1, w2);
  assert.strictEqual(info0.parallel, false);
  assert.strictEqual(info0.pivotKey, 'a');
  assert.ok(Math.abs(info0.angle - 45) < 0.01);

  assert.strictEqual(applyWallPairAngle(w1, w2, 90, f), true);
  assert.strictEqual(w2.a.x, 100);
  assert.strictEqual(w2.a.y, 100);
  assert.ok(Math.abs(Math.hypot(w2.b.x - w2.a.x, w2.b.y - w2.a.y) - L2) < 0.02);
  assert.ok(Math.abs(wallPairInfo(w1, w2).angle - 90) < 0.02);
  assert.ok(Math.hypot(w3.a.x - w2.b.x, w3.a.y - w2.b.y) < 0.01);
  assert.strictEqual(w3.b.x, 500);
  assert.strictEqual(w3.b.y, 300);
  assert.strictEqual(f.ops[0].d, 120);

  assert.strictEqual(applyWallPairAngle(w1, w2, 45, f), true);
  assert.strictEqual(w2.a.x, 100);
  assert.strictEqual(w2.a.y, 100);
  assert.ok(Math.abs(Math.hypot(w2.b.x - w2.a.x, w2.b.y - w2.a.y) - L2) < 0.02);
  assert.ok(Math.abs(wallPairInfo(w1, w2).angle - 45) < 0.02);
  assert.ok(Math.hypot(w3.a.x - w2.b.x, w3.a.y - w2.b.y) < 0.01);

  // Reversed w2 (pivot at b) and non-shared pair
  const wRev = { id: 'wr', a: { x: 100, y: 400 }, b: { x: 100, y: 100 }, t: 20 };
  assert.strictEqual(wallPairInfo(w1, wRev).pivotKey, 'b');
  assert.strictEqual(applyWallPairAngle(w1, wRev, 45, { walls: [w1, wRev], ops: [] }), true);
  assert.strictEqual(wRev.b.x, 100);
  assert.strictEqual(wRev.b.y, 100);
  assert.ok(Math.abs(wallPairInfo(w1, wRev).angle - 45) < 0.02);

  const wFar = { id: 'wf', a: { x: 200, y: 150 }, b: { x: 200, y: 350 }, t: 20 };
  const infoFar = wallPairInfo(w1, wFar);
  assert.strictEqual(infoFar.parallel, false);
  assert.strictEqual(infoFar.pivotKey, 'a');
  assert.ok(Math.abs(infoFar.angle - 90) < 0.01);
});

test('(4) invalid inputs, locked walls and curved walls return false and change nothing', () => {
  const w1 = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20 };
  const w2 = { id: 'w2', a: { x: 0, y: 200 }, b: { x: 400, y: 200 }, t: 20 };
  const f = { walls: [w1, w2], ops: [] };

  for (const bad of [NaN, -10, '', null, undefined, false]) {
    assert.strictEqual(applyWallPairDistance(w1, w2, bad, false, f), false);
    assert.strictEqual(applyWallPairDistance(w1, w2, bad, true, f), false);
  }
  assert.strictEqual(w2.a.y, 200);
  assert.strictEqual(w2.b.y, 200);

  for (const badAng of [NaN, -1, 181, '', null, undefined, false]) {
    assert.strictEqual(applyWallPairAngle(w1, w2, badAng, f), false);
  }
  assert.strictEqual(w2.a.y, 200);
  assert.strictEqual(w2.b.y, 200);

  // Non-parallel rejected by distance helper
  const wAng = { id: 'wa', a: { x: 0, y: 0 }, b: { x: 300, y: 300 }, t: 20 };
  assert.strictEqual(applyWallPairDistance(w1, wAng, 100, false, { walls: [w1, wAng], ops: [] }), false);
  assert.strictEqual(wAng.b.x, 300);

  // Locked walls rejected
  const wLock = { id: 'wl', a: { x: 0, y: 200 }, b: { x: 400, y: 200 }, t: 20, lock: true };
  assert.strictEqual(applyWallPairDistance(w1, wLock, 300, false, { walls: [w1, wLock], ops: [] }), false);
  assert.strictEqual(applyWallPairAngle(w1, wLock, 45, { walls: [w1, wLock], ops: [] }), false);
  assert.strictEqual(wLock.a.y, 200);

  const w1Lock = { id: 'w1l', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20, lock: true };
  assert.strictEqual(applyWallPairDistance(w1Lock, w2, 300, false, { walls: [w1Lock, w2], ops: [] }), false);
  assert.strictEqual(w2.a.y, 200);

  // Curved wall returns null info and false on apply
  const wCurved = { id: 'wc', a: { x: 0, y: 200 }, b: { x: 400, y: 200 }, t: 20, bulge: 30 };
  assert.strictEqual(wallPairInfo(w1, wCurved), null);
  assert.strictEqual(applyWallPairDistance(w1, wCurved, 300, false, { walls: [w1, wCurved], ops: [] }), false);
  assert.strictEqual(applyWallPairAngle(w1, wCurved, 45, { walls: [w1, wCurved], ops: [] }), false);
  assert.strictEqual(wCurved.a.y, 200);
});

test('(5) panel wiring: renderProps, PROPS_BASIC and applyProp route data-k="pair"', () => {
  const rp = fnSrcOf(src, 'renderProps');
  const ap = fnSrcOf(src, 'applyProp');
  assert.match(rp, /wallPairInfo/);
  assert.match(rp, /'pair',\s*'dist'/);
  assert.match(rp, /'pair',\s*'clear'/);
  assert.match(rp, /'pair',\s*'ang'/);
  assert.match(src, /wall:\s*\[[^\]]*'dist'[^\]]*'clear'[^\]]*'ang'/);
  assert.match(ap, /k === 'pair'/);
  assert.match(ap, /applyWallPairDistance/);
  assert.match(ap, /applyWallPairAngle/);
});

test('(6) review fixes: locked neighbour refuses, crossing walls cap at 90°, hinged wall keeps its new angle', () => {
  const w1 = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20 };
  const w2 = { id: 'w2', a: { x: 0, y: 200 }, b: { x: 400, y: 200 }, t: 20 };
  const w3 = { id: 'w3', a: { x: 400, y: 200 }, b: { x: 400, y: 500 }, t: 20, lock: true };
  const f = { walls: [w1, w2, w3], ops: [] };
  assert.strictEqual(applyWallPairDistance(w1, w2, 300, false, f), false);
  assert.deepStrictEqual(w2.a, { x: 0, y: 200 });
  // crossing in the middle, no shared corner: 0..90 only
  const c1 = { id: 'c1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20 }, c2 = { id: 'c2', a: { x: 200, y: -100 }, b: { x: 260, y: 100 }, t: 20 };
  assert.strictEqual(wallPairInfo(c1, c2).shared, false);
  assert.strictEqual(applyWallPairAngle(c1, c2, 120, { walls: [c1, c2], ops: [] }), false);
  // hinged second wall: the stored position follows the typed angle
  const h1 = { id: 'h1', a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, t: 20 };
  const h2 = { id: 'h2', a: { x: 300, y: 0 }, b: { x: 300, y: 200 }, t: 20, pivot: 'a', angles: [90, 45], posIdx: 0 };
  assert.ok(applyWallPairAngle(h1, h2, 120, { walls: [h1, h2], ops: [] }));
  assert.strictEqual(h2.angles[0], (function () { const d = Math.atan2(h2.b.y - h2.a.y, h2.b.x - h2.a.x) * 180 / Math.PI; return Math.round(((d % 360) + 360) % 360 * 10) / 10; })());
  assert.notStrictEqual(h2.angles[0], 90);
});
