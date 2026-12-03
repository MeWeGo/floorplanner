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
  ${fnSrcOf(src, 'wallTxUV')}
  ${constLineOf(src, 'wallTx')}
  ${fnSrcOf(src, 'splitWallTx')}
  return { cleanTx, txOf, txFromEdge, txPoint, finishPolySvg, txApplyUV, wallTxUV, wallTx, splitWallTx };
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
  assert.match(mcp, /function cleanTx\(o, key = 'tx'\)/); assert.match(mcp, /cleanTx\(found\.o\)/);
  const a = fnSrcOf(src, 'cleanTx'), b = fnSrcOf(mcp, 'cleanTx'); assert.strictEqual(a, b, 'MCP cleanTx mirrors the app');
});

test('wall faces: wallTxUV puts the seam at the chosen distance / height and rotates', () => {
  const mk = pts => { const a = pts.slice(); return { attributes: { uv: { count: a.length / 2, getX: i => a[i * 2], getY: i => a[i * 2 + 1], setXY: (i, x, y) => { a[i * 2] = x; a[i * 2 + 1] = y; }, needsUpdate: false } }, a }; };
  // wall L = 400: skin x runs -200..200 (d - L/2); start joint at d = 50, 30 cm above the base
  const g = mk([-200, 0, 200, 100]); env.wallTxUV(g, { a: 0, x: 50, y: 30 }, 200);
  near(g.a[0], -50); near(g.a[1], -30); near(g.a[2], 350); near(g.a[3], 70);
  const h = mk([-150, 0]); env.wallTxUV(h, { a: 0, x: 50, y: 0 }, 200); near(h.a[0], 0); // d = 50 is the pattern origin
  const r = mk([50, 0]); env.wallTxUV(r, { a: 90, x: 0, y: 0 }, 200); near(r.a[0], 0); near(r.a[1], -250); // R(-90)
  const n = mk([1, 2]); assert.strictEqual(env.wallTxUV(n, null, 200), n); assert.deepStrictEqual(n.a, [1, 2]);
});

test('wall faces: split moves the start seam so the pattern runs on', () => {
  const w = { tx1: { a: 0, x: 120, y: 10 } }, nw = {}; env.splitWallTx(w, nw, 100);
  assert.deepStrictEqual(nw.tx1, { a: 0, x: 20, y: 10 }); assert.ok(!('tx2' in nw));
  const [u0] = env.txPoint(300, 0, w.tx1), [u1] = env.txPoint(200, 0, nw.tx1); near(u0, u1); // same wall point, same pattern coordinate
  const none = {}; env.splitWallTx({}, none, 50); assert.deepStrictEqual(none, {});
});

test('MCP: cleanTx with a key, wall faces and add_* tx are cleaned like the app', () => {
  assert.match(mcp, /function cleanWallFaces\(w\)/); assert.match(mcp, /cleanWallFaces\(found\.o\)/);
  for (const re of [/r\.tx = a\.tx; cleanTx\(r\)/, /s\.tx = a\.tx; cleanTx\(s\)/, /o\.tx = a\.tx;[\s\S]{0,60}cleanTx\(o\)/, /\['c1', 'c2', 'f1', 'f2', 'tx1', 'tx2'\]/]) assert.match(mcp, re, String(re));
  const fn = new Function(constLineOf(mcp, 'TX_MAX') + '\n' + fnSrcOf(mcp, 'cleanTx') + '\nreturn cleanTx;')();
  const w = { tx1: { a: -90, x: 5, y: 1e9 }, tx2: { a: 0 } }; fn(w, 'tx1'); fn(w, 'tx2');
  assert.deepStrictEqual(w.tx1, { a: 270, x: 5, y: 100000 }); assert.ok(!('tx2' in w));
});

test('MCP over stdio: add_wall faces, add_room / add_slab / add_zone tx, update_object cleaning', async t => {
  const { mcpClient } = require('./helpers/repo');
  const c = mcpClient(); t.after(() => c.stop());
  await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'tx-test', version: '1' } });
  await c.tool('new_project', { name: 'Tx' });
  const w = await c.tool('add_wall', { x1: 0, y1: 0, x2: 400, y2: 0, f1: 'tile', f2: 'lava', c1: 'red', tx1: { a: 450, x: 20, y: 5 }, tx2: { a: 30 } });
  assert.notStrictEqual(w.err, true);
  const wid = /Added wall ([a-z0-9]{7})/.exec(w.text)[1];
  const room = await c.tool('add_room', { pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], floorPattern: 'wood', tx: { a: -90, x: 1, y: 2 } });
  const slab = await c.tool('add_slab', { pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], tx: { a: 0, x: 0, y: 0 } });
  const zone = await c.tool('add_zone', { type: 'patio', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], tx: { a: 15 } });
  for (const r of [room, slab, zone]) assert.notStrictEqual(r.err, true, r.text);
  const upd = await c.tool('update_object', { id: wid, props: { tx1: null, f2: 'wood', tx2: { a: 45, x: 1e9 } } });
  const plan = JSON.parse((await c.tool('get_project', {})).text);
  const f = plan.floors[0], ww = f.walls.find(x => x.id === wid);
  assert.strictEqual(ww.f1, 'tile'); assert.ok(!('f2' in ww && ww.f2 === 'lava') || ww.f2 === 'wood'); assert.ok(!('c1' in ww && ww.c1 === 'red'));
  assert.ok(!('tx1' in ww), 'null removes it'); assert.deepStrictEqual(ww.tx2, { a: 45, x: 100000, y: 0 }, upd.text);
  assert.deepStrictEqual(f.rooms[0].tx, { a: 270, x: 1, y: 2 });
  assert.ok(!('tx' in f.slabs[0]), 'zero tx dropped'); assert.deepStrictEqual(f.zones[0].tx, { a: 15, x: 0, y: 0 });
});
