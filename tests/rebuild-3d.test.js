/* 3D rebuild speed on large plans (#108): the slab outline memo and the wall reuse signature. That an incremental
   rebuild shows exactly what a full one does is driven by the smoke check "3D rebuild of a large plan …". */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const src = read('app.js');

// a canvas stand-in: every pixel is a wall, so the outline is the whole raster; only the number of scans matters here
function slabEnv() {
  const env = { scans: 0 };
  const ctx = { fillRect() { }, beginPath() { }, moveTo() { }, lineTo() { }, stroke() { }, getImageData(x, y, w, h) { env.scans++; return { data: new Uint8Array(w * h * 4).fill(255) }; } };
  const doc = { createElement: () => ({ getContext: () => ctx }) };
  env.slabPolys = new Function('document', 'polyArea', 'simplifyLoop', fnSrcOf(src, 'traceMaskLoops') + '\n' + fnSrcOf(src, 'slabPolys') + '\nreturn slabPolys;')(doc, () => 1e6, p => p);
  return env;
}
const wall = (x0, y0, x1, y1, o) => Object.assign({ id: 'w' + x0 + y0 + x1 + y1, a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, t: 20, h: 270 }, o);

test('slabPolys scans a wall layout once, also for a copy of the floor, and again when a wall moves', () => {
  const e = slabEnv(), f = { walls: [wall(0, 0, 400, 0), wall(400, 0, 400, 300)] };
  const a = e.slabPolys(f), b = e.slabPolys(JSON.parse(JSON.stringify(f)));
  assert.ok(a.length > 0);
  assert.strictEqual(e.scans, 1);
  assert.deepStrictEqual(b, a);
  f.walls[0].h = 200; f.walls[0].color = '#123456'; e.slabPolys(f);
  assert.strictEqual(e.scans, 1, 'height and paint do not change the outline');
  f.walls[1].b.y = 350; e.slabPolys(f);
  assert.strictEqual(e.scans, 2);
  f.walls[1].t = 30; e.slabPolys(f);
  assert.strictEqual(e.scans, 3, 'thickness changes the outline');
});

test('a caller may change the returned outline without touching the memo, and the memo stays bounded', () => {
  const e = slabEnv(), f = { walls: [wall(0, 0, 400, 0)] }, a = e.slabPolys(f), x = a[0][0].x;
  a[0][0].x = 9999; a.pop();
  assert.strictEqual(e.slabPolys(f)[0][0].x, x);
  for (let i = 0; i < 80; i++) e.slabPolys({ walls: [wall(0, 0, 100 + i, 0)] });
  assert.ok(e.slabPolys.memo.size <= 64);
});

const wallReuseSig = new Function('isLowWall', fnSrcOf(src, 'wallReuseSig') + '\nreturn wallReuseSig;')(w => w.wt === 'railing' || w.wt === 'fence');

test('wallReuseSig changes with the wall, its openings and the floor level', () => {
  const w = wall(0, 0, 400, 0), op = { id: 'o1', wall: w.id, d: 100, w: 90, h: 210, sill: 0, type: 'door' }, s = wallReuseSig(w, [op], 0);
  assert.ok(s);
  assert.strictEqual(wallReuseSig(JSON.parse(JSON.stringify(w)), [Object.assign({}, op)], 0), s);
  for (const o of [{ h: 260 }, { t: 25 }, { color: '#ff0000' }, { c1: '#00ff00' }, { elev: 10 }, { top: [[0, 270], [400, 200]] }, { b: { x: 410, y: 0 } }]) assert.notStrictEqual(wallReuseSig(Object.assign({}, w, o), [op], 0), s, JSON.stringify(o));
  assert.notStrictEqual(wallReuseSig(w, [Object.assign({}, op, { open: 90 })], 0), s);
  assert.notStrictEqual(wallReuseSig(w, [], 0), s);
  assert.notStrictEqual(wallReuseSig(w, [op], 290), s);
});

test('walls with own materials, instances or meshes outside their group are never reused', () => {
  for (const o of [{ wt: 'railing' }, { wt: 'fence' }, { acc: {} }, { bel: {} }, { vf: { 1: {} } }, { f1: 'tile' }, { f2: 'tex:a' }, { comp: [{}] }, { angles: [0, 90] }]) assert.strictEqual(wallReuseSig(wall(0, 0, 400, 0, o), [], 0), '', JSON.stringify(o));
});
