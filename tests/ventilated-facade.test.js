/* Ventilated facade cladding (#239): VENT-FACADE block on the real code - auto defaults, manual overrides,
   cleanup, panel cells clipped around openings, profiles, section prims, plan / 3D builders, MCP. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, wallTopSrc, fnSrcOf, constLineOf, markerBlock, mcpClient } = require('./helpers/repo');

const src = read('app.js');
const fnSrc = n => fnSrcOf(src, n);
const block = markerBlock(src, 'VENT-FACADE');
const V = new Function(`
  ${block}
  return { VF_MATS, VF_RANGE, VF_MAX_CELLS, vfOn, vfCfg, vfDepth, vfCells, vfProfiles, vfSolidRects, vfSpans, vfSubtract, cleanVf };
`)();

const wall = vf => ({ id: 'w1', a: { x: 0, y: 0 }, b: { x: 600, y: 0 }, t: 20, h: 270, wt: 'solid', vf });
const WIN = { id: 'o1', wall: 'w1', d: 300, w: 120, sill: 90, h: 120, type: 'window' };
const DOOR = { id: 'o2', wall: 'w1', d: 100, w: 90, sill: 0, h: 210, type: 'door' };

test('(1) block is identical in the MCP server', () => {
  assert.strictEqual(markerBlock(read('mcp/server.js'), 'VENT-FACADE'), block);
});

test('(2) vfCfg derives sensible defaults per material, flagged auto', () => {
  const c = V.vfCfg(wall({ 1: { mat: 'ceramic' } }), 1);
  assert.strictEqual(c.pw, 60); assert.strictEqual(c.ins, 10); assert.strictEqual(c.prof, 4);
  assert.strictEqual(c.air, 5, 'air = profile depth + 1');
  assert.strictEqual(c.anc, 15, 'anchor = insulation + air');
  assert.strictEqual(c.sp, 60.8, 'T spacing = panel width + joint');
  assert.strictEqual(c.total, 16.2);
  assert.ok(c.auto.ins && c.auto.air && c.auto.anc && c.manual.length === 0);
  assert.strictEqual(V.vfDepth(wall({ 1: { mat: 'ceramic' } }), 1), 16.2);
  assert.strictEqual(V.vfCfg(wall({ 1: { mat: 'stone' } }), 1).pt, 3);
  assert.strictEqual(V.vfCfg(wall({ 1: { mat: 'acp' } }), 1).pt, 0.4);
  assert.strictEqual(V.vfCfg(wall({ 1: { mat: 'timber' } }), 1).pw, 14);
  assert.strictEqual(V.vfCfg(wall({ 1: { mat: 'tex:abc' } }), 1).mat, 'tex:abc');
  assert.strictEqual(V.vfCfg(wall({ 1: { mat: 'ceramic' } }), 2), null, 'other face untouched');
  assert.strictEqual(V.vfCfg({ t: 20, wt: 'solid' }, 1), null, 'legacy wall');
});

test('(3) manual overrides win and feed the derived values', () => {
  let c = V.vfCfg(wall({ 1: { mat: 'ceramic', ins: 14, pw: 90 } }), 1);
  assert.strictEqual(c.ins, 14); assert.strictEqual(c.air, 5); assert.strictEqual(c.anc, 19); assert.strictEqual(c.sp, 90.8);
  assert.deepStrictEqual(c.manual.sort(), ['ins', 'pw']);
  c = V.vfCfg(wall({ 1: { mat: 'ceramic', anc: 20 } }), 1);
  assert.strictEqual(c.anc, 20); assert.strictEqual(c.air, 10, 'air follows a typed anchor length'); assert.strictEqual(c.total, 21.2);
  c = V.vfCfg(wall({ 1: { mat: 'ceramic', air: 8, anc: 30 } }), 1);
  assert.strictEqual(c.air, 8); assert.strictEqual(c.anc, 30);
  c = V.vfCfg(wall({ 2: { mat: 'ceramic', col: '#112233' } }), 2); assert.strictEqual(c.col, '#112233');
});

test('(4) cleanVf: ranges, solid walls only, junk dropped, overrides kept', () => {
  const w = wall({ 1: { mat: 'zzz', pw: 9999, gap: -3, ins: 'x', col: 'red', foo: 1 }, 2: null, 3: { mat: 'stone' } });
  V.cleanVf(w);
  assert.deepStrictEqual(w.vf, { 1: { mat: 'ceramic', pw: 400, gap: 0 } });
  const cur = wall({ 1: { mat: 'stone' } }); cur.wt = 'curtain'; V.cleanVf(cur); assert.ok(!('vf' in cur));
  const e = wall({ 1: 5 }); V.cleanVf(e); assert.ok(!('vf' in e));
  const keep = wall({ 1: { mat: 'stone', ins: 12.34 } }); V.cleanVf(keep); assert.strictEqual(keep.vf[1].ins, 12.3);
  const none = { t: 20, wt: 'solid' }; V.cleanVf(none); assert.deepStrictEqual(none, { t: 20, wt: 'solid' });
});

test('(5) vfCells clip panels around a window and a door (no panel covers an opening)', () => {
  const c = V.vfCfg(wall({ 1: { mat: 'ceramic' } }), 1), ops = [WIN, DOOR];
  const cells = V.vfCells(600, 270, c, ops);
  assert.ok(cells.length > 20);
  const holes = [{ s0: 240, s1: 360, z0: 90, z1: 210 }, { s0: 55, s1: 145, z0: 0, z1: 210 }];
  for (const r of cells) for (const h of holes) assert.ok(r.s1 <= h.s0 + 1e-6 || r.s0 >= h.s1 - 1e-6 || r.z1 <= h.z0 + 1e-6 || r.z0 >= h.z1 - 1e-6, 'cell inside an opening');
  assert.ok(cells.some(r => r.z0 >= 210 && r.s0 >= 55 && r.s1 <= 145), 'panels over the door');
  assert.ok(cells.some(r => r.z1 <= 90 && r.s0 >= 240 && r.s1 <= 360), 'panels under the window');
  const full = V.vfCells(600, 270, c, []), area = a => a.reduce((s, r) => s + (r.s1 - r.s0) * (r.z1 - r.z0), 0);
  assert.ok(area(cells) < area(full) - 120 * 120 * 0.9 && area(cells) > 0);
  assert.ok(full.every(r => r.s0 >= 0 && r.s1 <= 600 && r.z0 >= 0 && r.z1 <= 270));
  // joints: neighbouring full panels are one gap apart
  const row = full.filter(r => r.z0 < 1).sort((a, b) => a.s0 - b.s0);
  assert.ok(Math.abs(row[1].s0 - row[0].s1 - 0.8) < 1e-6);
});

test('(6) vfCells stay below the cell cap for tiny panels on a long wall', () => {
  const c = V.vfCfg(wall({ 1: { mat: 'ceramic', pw: 5, ph: 5 } }), 1);
  const cells = V.vfCells(5000, 600, c, []);
  assert.ok(cells.length <= V.VF_MAX_CELLS * 1.3, String(cells.length));
});

test('(7) vfProfiles: T at the module, L at ends and jambs, none inside openings', () => {
  const c = V.vfCfg(wall({ 1: { mat: 'ceramic' } }), 1), pr = V.vfProfiles(600, c, [WIN]);
  assert.ok(pr.t.length >= 6 && pr.t.every(s => !(s > 240.5 && s < 359.5)));
  assert.ok(Math.abs(pr.t[1] - pr.t[0] - 60.8) < 0.11);
  assert.deepStrictEqual(pr.l, [0, 240, 360, 600]);
  const solid = V.vfSolidRects(600, 270, [WIN]);
  assert.deepStrictEqual(V.vfSpans(solid, 300), [[0, 90], [210, 270]]);
  assert.deepStrictEqual(V.vfSpans(solid, 100), [[0, 270]]);
});

test('(8) wallFaceSwap exchanges the two faces of the cladding; mirror and split wiring', () => {
  const H = new Function(`
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    ${block}
    const WALL_FACE_KEYS = ['c1', 'c2', 'f1', 'f2'];
    ${fnSrc('wallFaceSwap')}
    return { wallFaceSwap };
  `)();
  const w = wall({ 1: { mat: 'stone' } }); H.wallFaceSwap(w);
  assert.deepStrictEqual(Object.keys(w.vf), ['2']); assert.strictEqual(w.vf[2].mat, 'stone');
  assert.ok(/vfOn\(m\)/.test(fnSrc('mirrorObjs')));
  assert.ok(fnSrc('splitWallAt').includes('nw.vf'));
  assert.ok(fnSrc('setWallType').includes('delete w.vf'));
  assert.ok(fnSrc('normalizeProject').includes('cleanVf(w)'));
});

function secEnv(floors) {
  return new Function('floors', `
    const P = { wallH: 270, floors };
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const visFloor = f => f, groundP = () => ({ plinth: 20 }), groundFloorIdx = () => 0;
    const wLen = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const slabPolys = () => [];
    ${constLineOf(src, 'floorH')}
    ${constLineOf(src, 'floorElev')}
    ${constLineOf(src, 'LOW_WALL')}
    ${constLineOf(src, 'WALL_ELEV_MAX')}
    ${src.slice(src.indexOf('function isLowWall'), src.indexOf('\n', src.indexOf('function isLowWall')))}
    ${src.slice(src.indexOf('function isSolidWall'), src.indexOf('\n', src.indexOf('function isSolidWall')))}
    ${fnSrc('lineCutIntervals')} ${fnSrc('subIntervals')} ${fnSrc('sectionFrame')}
    ${wallTopSrc(src)}
    ${block}
    ${fnSrc('archPrims')}
    ${fnSrc('vfCutSvg')}
    return { archPrims, vfCutSvg, sectionFrame };
  `)(floors);
}

test('(9) a section through a cladded wall adds insulation, cavity and panel bands on the right side', () => {
  const f = { id: 'f0', name: 'F', ops: [], furn: [], rooms: [], voids: [], slabs: [], walls: [{ id: 'w1', a: { x: 400, y: 0 }, b: { x: 400, y: 500 }, t: 20, h: 270, wt: 'solid', vf: { 1: { mat: 'ceramic' } } }] };
  const E = secEnv([f]), sec = { a: { x: -100, y: 200 }, b: { x: 900, y: 200 }, dir: 1 }, frm = E.sectionFrame(sec);
  const u = { x: -frm.n.y, y: frm.n.x }, sb = (sec.b.x - frm.O.x) * u.x + (sec.b.y - frm.O.y) * u.y;
  const spec = { O: sec.a, n: frm.n, cut: true, crop: [Math.min(0, sb), Math.max(0, sb)] };
  const { prims } = E.archPrims(spec), cut = prims.find(p => p.t === 'cut' && p.kind === 'wall'), vf = prims.filter(p => p.t === 'vfcut');
  assert.ok(cut && vf.length === 1);
  const p = vf[0];
  assert.ok(Math.abs(Math.abs(p.d - p.a) - 16.2) < 1e-6, 'total build-up thickness');
  assert.ok(Math.abs(Math.abs(p.b - p.a) - 10) < 1e-6 && Math.abs(Math.abs(p.c2 - p.b) - 5) < 1e-6);
  // the cladding sits on the outside of the wall face (outside the cut rectangle)
  assert.ok(p.dir < 0 ? p.a <= cut.s0 + 1e-6 : p.a >= cut.s1 - 1e-6);
  // wall face 1 = +normal: for a wall running down (+y) the normal is (-1, 0): west side, i.e. the low-s side of this section
  const svg = E.vfCutSvg(p, v => v, v => -v, { bg: '#fff', sub: '#666', lt: true, wall: '#222' }, '2d', '#222');
  assert.ok(svg.includes('stroke-dasharray') && svg.includes('url(#comp-insul)') && svg.includes('fill="' + p.col + '"'));
  // the other face flips to the other side
  f.walls[0].vf = { 2: { mat: 'ceramic' } };
  const q = E.archPrims(spec).prims.find(x => x.t === 'vfcut');
  assert.strictEqual(q.dir, -p.dir);
  // legacy: no cladding, no prim
  delete f.walls[0].vf; assert.ok(!E.archPrims(spec).prims.some(x => x.t === 'vfcut'));
});

test('(10) plan drawing: bands skip openings, joints follow the module; 3D builder emits insulation, profiles and panels', () => {
  const H = new Function(`
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const wLen = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const view = { z: 1 }, F = () => ({ ops: [] }), texIdOf = () => null;
    ${block}
    ${fnSrc('lowWallSolid')}
    ${fnSrc('wallVfSvg')}
    ${fnSrc('vfBuild3D')}
    return { wallVfSvg, vfBuild3D };
  `)();
  const w = wall({ 1: { mat: 'ceramic' }, 2: { mat: 'stone' } }), C = { lt: true, wall: '#222', sub: '#888', outline: false };
  const svg = H.wallVfSvg(w, { ops: [WIN, DOOR] }, C);
  assert.ok((svg.match(/<polygon/g) || []).length >= 6 * 2, 'bands per run and face (door splits the wall)');
  assert.ok(svg.includes('stroke-dasharray'));
  assert.strictEqual(H.wallVfSvg({ ...w, vf: undefined }, { ops: [] }, C), '');
  assert.ok(!/NaN|undefined/.test(svg));
  const calls = [];
  const lowBars3D = (g, bars, col) => calls.push({ n: bars.length, col });
  const run = new Function('lowBars3D', 'vfSolidRects', 'vfCfg', 'vfCells', 'vfProfiles', 'vfSpans', 'return ' + fnSrc('vfBuild3D'))(lowBars3D, V.vfSolidRects, V.vfCfg, V.vfCells, V.vfProfiles, V.vfSpans);
  run({}, w, 600, 270, [WIN], null, true, true, null, null);
  assert.strictEqual(calls.length, 6, 'insulation, profiles, panels for each of two faces');
  run({}, w, 600, 270, [WIN], null, false, true, null, null);
  assert.strictEqual(calls.length, 10, 'no profiles without detail');
  assert.ok(read('js/scene3d.js').includes('vfBuild3D(g, w, L, H, ops, box, det, lt, mat, unitBox)'));
});

test('(11) panel wiring: toggle, material change resets, auto button', () => {
  const panel = read('js/panel.js');
  assert.ok(panel.includes('function vfPanelHtml') && panel.includes("k === 'vf'") && panel.includes("data-act=\"vfauto\""));
  assert.ok(panel.includes('vfPanelHtml(o, n)'));
});

test('(12) MCP: vf on add_wall and update_object, validation, removal', async t => {
  const c = mcpClient(); t.after(() => c.stop());
  await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'vf', version: '1' } });
  await c.tool('new_project', { name: 'VF' });
  const ok = await c.tool('add_wall', { x1: 0, y1: 0, x2: 600, y2: 0, vf: { 1: { mat: 'stone', ins: 12 } } });
  assert.notStrictEqual(ok.err, true, ok.text);
  const wid = /([a-z0-9]{7})/.exec(ok.text.replace(/^Added wall /, ''))[1];
  assert.strictEqual((await c.tool('add_wall', { x1: 0, y1: 0, x2: 600, y2: 0, vf: { 1: { mat: 'glitter' } } })).err, true);
  assert.strictEqual((await c.tool('add_wall', { x1: 0, y1: 0, x2: 600, y2: 0, vf: { 3: { mat: 'stone' } } })).err, true);
  assert.strictEqual((await c.tool('add_wall', { x1: 0, y1: 0, x2: 600, y2: 0, wt: 'curtain', vf: { 1: { mat: 'stone' } } })).err, true);
  assert.strictEqual((await c.tool('add_wall', { x1: 0, y1: 0, x2: 600, y2: 0, vf: { 1: { mat: 'stone', ins: 999 } } })).err, true);
  const u = await c.tool('update_object', { id: wid, props: { vf: { 2: { mat: 'acp', pw: 100 } } } });
  assert.notStrictEqual(u.err, true, u.text);
  const o = JSON.parse(u.text.slice(u.text.indexOf('{')));
  assert.deepStrictEqual(o.vf, { 2: { mat: 'acp', pw: 100 } });
  const off = await c.tool('update_object', { id: wid, props: { vf: null } });
  assert.ok(!('vf' in JSON.parse(off.text.slice(off.text.indexOf('{')))));
});
