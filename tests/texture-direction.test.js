/* Texture direction and start line (#249): tx = { a, x, y } on rooms / slabs / zones.
   Runs the real helpers from app.js (cleanTx, txOf, txFromEdge, txPoint, finishPolySvg, txApplyUV) and mcp/server.js (cleanTx). */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf } = require('./helpers/repo');

const src = read('app.js'), mcp = read('mcp/server.js');
const env = new Function(`
  ${constLineOf(src, 'TX_MAX')}
  ${fnSrcOf(src, 'cleanTx')}
  ${constLineOf(src, 'txOf')}
  ${constLineOf(src, 'txFromEdge')}
  ${fnSrcOf(src, 'txPoint')}
  const finishPat = k => 'p-' + k;
  ${fnSrcOf(src, 'finishPolySvg')}
  ${fnSrcOf(src, 'txApplyUV')}
  return { cleanTx, txOf, txFromEdge, txPoint, finishPolySvg, txApplyUV };
`)();
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' ≈ ' + b);

test('cleanTx: default / zero / junk drop the field, valid values are normalised', () => {
  for (const t of [undefined, null, 5, 'x', { a: 0, x: 0, y: 0 }, { a: 360 }, {}]) { const o = { tx: t }; env.cleanTx(o); assert.ok(!('tx' in o), JSON.stringify(t)); }
  const o = { tx: { a: -90, x: '12.34', y: 1e9 } }; env.cleanTx(o);
  assert.deepStrictEqual(o.tx, { a: 270, x: 12.3, y: 100000 });
  assert.strictEqual(env.txOf({}), null);
  assert.strictEqual(env.txOf({ tx: { a: 0, x: 0, y: 0 } }), null);
});

test('txFromEdge: angle parallel to the edge, origin on its first end', () => {
  assert.deepStrictEqual(env.txFromEdge({ x: 10, y: 20 }, { x: 110, y: 20 }), { a: 0, x: 10, y: 20 });
  const t = env.txFromEdge({ x: 0, y: 0 }, { x: 0, y: 50 }); near(t.a, 90);
  const d = env.txFromEdge({ x: 100, y: 100 }, { x: 0, y: 0 }); near(d.a, 225);
});

test('txPoint maps the edge to the pattern x axis and the origin to 0,0 (3D UV = 2D patternTransform inverse)', () => {
  const p = { x: 30, y: 40 }, q = { x: 30 + 60, y: 40 + 80 }, tx = env.txFromEdge(p, q);
  const [u0, v0] = env.txPoint(p.x, p.y, tx), [u1, v1] = env.txPoint(q.x, q.y, tx);
  near(u0, 0); near(v0, 0); near(u1, 100); near(v1, 0);
  const [u2, v2] = env.txPoint(30 - 0.6 * 0, 40, { a: 0, x: 0, y: 0 }); near(u2, 30); near(v2, 40); // identity
});

test('finishPolySvg: plain pattern without tx, an own rotated pattern with it', () => {
  const plain = env.finishPolySvg('0,0 10,0 10,10', 'wood', { id: 'r1' });
  assert.ok(plain.includes('fill="url(#p-wood)"') && !plain.includes('patternTransform'));
  const t = env.finishPolySvg('0,0 10,0 10,10', 'wood', { id: 'r1', tx: { a: 30, x: 5, y: 7 } });
  assert.ok(t.includes('id="tx-r1"') && t.includes('href="#p-wood"') && t.includes('patternTransform="translate(5 7) rotate(30)"') && t.includes('fill="url(#tx-r1)"'));
});

test('txApplyUV rewrites UVs only with a tx', () => {
  const mk = () => { const a = [0, 0, 100, 0]; return { attributes: { uv: { count: 2, getX: i => a[i * 2], getY: i => a[i * 2 + 1], setXY: (i, x, y) => { a[i * 2] = x; a[i * 2 + 1] = y; }, needsUpdate: false } }, a }; };
  const g = mk(); env.txApplyUV(g, null); assert.deepStrictEqual(g.a, [0, 0, 100, 0]);
  const h = mk(); env.txApplyUV(h, { a: 90, x: 0, y: 0 }); near(h.a[2], 0); near(h.a[3], -100); // R(-90)·(100,0)
});

test('wiring: rooms / slabs / zones in 2D and 3D, panel, load defaults, edge pick, MCP', () => {
  for (const n of ['roomSvg', 'slabSvg']) assert.match(fnSrcOf(src, n), /finishPolySvg\(/, n);
  assert.match(src, /finishPolySvg\(pts, fk, o\)/, 'zones');
  assert.match(src, /txApplyUV\(geo, txOf\(r\)\)/); assert.match(src, /txApplyUV\(geo, txOf\(s\)\)/); assert.match(src, /txApplyUV\(geo, txOf\(o\)\)/);
  const np = fnSrcOf(src, 'normalizeProject'); for (const v of ['r', 's', 'z']) assert.ok(np.includes('cleanTx(' + v + ')'), v);
  assert.match(src, /texDirHtml\('room'[\s\S]*texDirHtml\('zone'[\s\S]*texDirHtml\('slab'/);
  assert.match(src, /ui\.txPick/); assert.match(src, /txFromEdge\(P0\[bi\]/);
  assert.match(mcp, /function cleanTx\(o\)/); assert.match(mcp, /cleanTx\(found\.o\)/);
  const a = fnSrcOf(src, 'cleanTx'), b = fnSrcOf(mcp, 'cleanTx'); assert.strictEqual(a, b, 'MCP cleanTx mirrors the app');
});
