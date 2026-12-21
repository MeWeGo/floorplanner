/* Structural profiles and roof framing (#238), on the real STRUCT-PARAM / ROOF-PARAM blocks:
   - U / C / I / L / box / solid cross-sections (rectangles, areas, clamps), defaults and cleanup
   - rafters (along the slope) and purlins (along the ridge) under gable and shed roofs
   - catalogue / 2D / 3D / section / panel / MCP wiring */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, markerBlock, mcpClient } = require('./helpers/repo');

const src = read('app.js').replace(/\r\n/g, '\n');
const srv = read('mcp/server.js').replace(/\r\n/g, '\n');

const env = new Function(`
  const isFinite = Number.isFinite;
  ${markerBlock(src, 'ROOF-PARAM')}
  ${markerBlock(src, 'STRUCT-PARAM')}
  return { PROFILES, PROF_MATS, PROF_MAT_COL, PROF_DEF, isProfFurn, profOf, profMatOf, profT, profRects, cleanProf, roofFraming };
`)();
const { PROFILES, PROF_MATS, isProfFurn, profOf, profMatOf, profT, profRects, cleanProf, roofFraming } = env;

const area = rs => rs.reduce((a, r) => a + (r[2] - r[0]) * (r[3] - r[1]), 0);
const item = (type, o) => Object.assign({ type, k: 'rect', w: 300, d: 20, h: 40 }, o);

test('(1) STRUCT-PARAM is identical in app and MCP; catalogue rows mirror', () => {
  assert.strictEqual(markerBlock(src, 'STRUCT-PARAM'), markerBlock(srv, 'STRUCT-PARAM'));
  for (const id of ['profile', 'rafter', 'purlin']) {
    assert.ok(new RegExp(`\\['${id}', 5,`).test(src), id + ' missing from CAT_DEFS');
    assert.ok(new RegExp(`id: '${id}', cat: 5`).test(srv), id + ' missing from the MCP catalogue');
  }
});

test('(2) every cross-section stays inside the box, has positive area and the right shape', () => {
  for (const p of Object.keys(PROFILES)) {
    const o = item('profile', { prof: p }), rs = profRects(o);
    assert.ok(rs.length >= 1, p);
    for (const [z0, y0, z1, y1] of rs) {
      assert.ok(z1 > z0 && y1 > y0, p + ' degenerate rect ' + [z0, y0, z1, y1]);
      assert.ok(z0 >= -10 - 1e-9 && z1 <= 10 + 1e-9 && y0 >= -1e-9 && y1 <= 40 + 1e-9, p + ' leaves the section box');
    }
    assert.ok(area(rs) < 20 * 40 + 1e-6, p);
  }
  const t = profT(item('profile', { pt: 2 }));
  assert.strictEqual(t, 2);
  assert.strictEqual(profRects(item('profile', { prof: 'rect' })).length, 1);
  assert.strictEqual(area(profRects(item('profile', { prof: 'rect' }))), 20 * 40);
  assert.strictEqual(profRects(item('profile', { prof: 'i' })).length, 3);
  assert.strictEqual(profRects(item('profile', { prof: 'u' })).length, 3);
  assert.strictEqual(profRects(item('profile', { prof: 'c' })).length, 5);
  assert.strictEqual(profRects(item('profile', { prof: 'l' })).length, 2);
  // hollow box: outer minus inner
  const bx = item('profile', { prof: 'box', pt: 2 });
  assert.ok(Math.abs(area(profRects(bx)) - (20 * 40 - 16 * 36)) < 1e-6);
  // I beam: two flanges and a web
  const ib = item('profile', { prof: 'i', pt: 2 }), tw = Math.max(0.2, 2 * 0.7);
  assert.ok(Math.abs(area(profRects(ib)) - (2 * 20 * 2 + tw * 36)) < 1e-6);
  // U opens toward +z: the web sits on the -z side
  const u = profRects(item('profile', { prof: 'u', pt: 2 }));
  assert.ok(u.some(r => r[0] === -10 && r[1] === 0 && r[3] === 40));
  // C adds lips on the open side
  const c = profRects(item('profile', { prof: 'c', pt: 2 })), lips = c.slice(3);
  assert.ok(lips.every(r => r[2] === 10 && r[0] === 8));
});

test('(3) thickness always fits the section, even for tiny or huge values', () => {
  assert.ok(profT(item('profile', { pt: 999 })) < 10);
  assert.ok(profT(item('profile', { pt: -3 })) >= 0.1);
  assert.ok(profT(item('profile', { d: 1, h: 1 })) > 0);
  for (const p of Object.keys(PROFILES)) for (const pt of [0.1, 3, 500]) {
    for (const r of profRects(item('profile', { prof: p, pt, d: 6, h: 9 }))) assert.ok(r[2] > r[0] && r[3] > r[1], p + ' pt ' + pt);
  }
});

test('(4) defaults per type, material fallback and cleanProf drops defaults / junk', () => {
  assert.strictEqual(profOf(item('profile')), 'i');
  assert.strictEqual(profOf(item('rafter')), 'rect');
  assert.strictEqual(profMatOf(item('profile')), 'steel');
  assert.strictEqual(profMatOf(item('rafter')), 'timber');
  assert.strictEqual(profMatOf(item('purlin', { pmat: 'nope' })), 'timber');
  assert.ok(isProfFurn(item('purlin')) && !isProfFurn(item('sofa')) && !isProfFurn({ type: 'toString' }));
  const a = item('profile', { prof: 'i', pmat: 'steel', pt: 'x' }); cleanProf(a);
  assert.deepStrictEqual([a.prof, a.pmat, a.pt], [undefined, undefined, undefined]);
  const b = item('profile', { prof: 'u', pmat: 'galv', pt: 1.234 }); cleanProf(b);
  assert.deepStrictEqual([b.prof, b.pmat, b.pt], ['u', 'galv', 1.2]);
  const c = item('rafter', { prof: 'zzz', pmat: 'timber' }); cleanProf(c);
  assert.strictEqual(c.prof, undefined);
  const s = item('sofa', { prof: 'u', pt: 2, pmat: 'steel' }); cleanProf(s);
  assert.deepStrictEqual([s.prof, s.pt, s.pmat], [undefined, undefined, undefined]);
  const r = { k: 'roof', fsp: 5, psp: 9999 }; cleanProf(r);
  assert.deepStrictEqual([r.fsp, r.psp], [20, 400]);
  const r2 = { k: 'roof', fsp: 'x' }; cleanProf(r2);
  assert.strictEqual(r2.fsp, undefined);
});

const roof = o => Object.assign({ k: 'roof', roofType: 'gable', x: 500, y: 400, w: 1000, d: 800, rot: 0, pitch: 30, over: 50, elev: 270 }, o);

test('(5) rafters follow the slope on a gable roof and purlins run along the ridge', () => {
  const list = roofFraming(roof());
  const raf = list.filter(m => m.type === 'rafter'), pur = list.filter(m => m.type === 'purlin');
  assert.ok(raf.length > 20 && pur.length >= 5);
  assert.strictEqual(raf.length % 2, 0, 'same count on both sides');
  const th = Math.atan(Math.tan(30 * Math.PI / 180));
  for (const m of raf) {
    assert.strictEqual(m.ry, 30);
    assert.ok(m.rot === 90 || m.rot === 270, 'rafters run across the ridge (along y)');
    assert.ok(Math.abs(m.w - 450 / Math.cos(th)) < 0.2, 'length = eave to ridge incl. overhang');
  }
  // the north rafters (uy = -1) lie at y < 400, the south ones at y > 400, all inside the footprint + overhang
  assert.ok(raf.filter(m => m.rot === 270).every(m => m.y < 400) && raf.filter(m => m.rot === 90).every(m => m.y > 400));
  assert.ok(raf.every(m => m.x >= 500 - 550 && m.x <= 500 + 550));
  // top end: the highest point of a rafter reaches the ridge (400 tan 30 = 231 above the wall line)
  const top = Math.max(...raf.map(m => m.elev + 2 * (Math.sin(th) * m.w / 2 + Math.cos(th) * m.h / 2)));
  assert.ok(Math.abs(top - (270 + 400 * Math.tan(th))) < 12, 'ridge height ' + top);
  for (const m of pur) { assert.ok(m.rot === 0 && m.ry === undefined, 'purlins are level along the ridge'); assert.strictEqual(m.w, 1100); }
  assert.strictEqual(pur.filter(m => Math.abs(m.y - 400) < 0.05).length, 1, 'one ridge purlin');
  // purlins sit below the rafters' underside
  assert.ok(pur.every(m => m.elev < 270 + 400 * Math.tan(th)));
});

test('(6) spacing, options, ridge direction, rotation, shed roofs', () => {
  const wide = roofFraming(roof(), { rafterSpacing: 120, purlins: false });
  const tight = roofFraming(roof(), { rafterSpacing: 40, purlins: false });
  assert.ok(tight.length > wide.length && wide.every(m => m.type === 'rafter'));
  assert.ok(roofFraming(roof(), { rafters: false }).every(m => m.type === 'purlin'));
  // ridge along the depth: rafters run along x
  const d = roofFraming(roof({ ridgeDir: 'd' }), { purlins: false });
  assert.ok(d.every(m => m.rot === 0 || m.rot === 180));
  // whole roof turned 90 degrees keeps the member count and turns the members
  const rt = roofFraming(roof({ rot: 90 }), { purlins: false }), base = roofFraming(roof(), { purlins: false });
  assert.strictEqual(rt.length, base.length);
  assert.ok(rt.every(m => m.rot === 0 || m.rot === 180));
  // shed: one slope, ridge purlin at the high edge side
  const shed = roofFraming(roof({ roofType: 'shed' }));
  assert.ok(shed.filter(m => m.type === 'rafter').every(m => m.rot === 90));
  assert.ok(shed.some(m => m.type === 'purlin'));
});

test('(7) unsupported roofs return null', () => {
  assert.strictEqual(roofFraming(roof({ roofType: 'hip' })), null);
  assert.strictEqual(roofFraming(roof({ roofType: 'flat' })), null);
  assert.strictEqual(roofFraming(roof({ pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] })), null);
  assert.strictEqual(roofFraming({ k: 'rect', type: 'sofa' }), null);
});

test('(8) wiring: 3D model, 2D symbol, section, panel, normalize, preset', () => {
  assert.match(src, /case 'profile': case 'rafter': case 'purlin': \{/);
  assert.match(fnSrcOf(src, 'furn3D'), /profRects\(o\)/);
  assert.match(fnSrcOf(src, 'furnBody'), /isProfFurn\(f\)/);
  assert.match(fnSrcOf(src, 'furnPlanSvg'), /isProfFurn\(f\)/);
  assert.match(fnSrcOf(src, 'archPrims'), /isProfFurn\(o\)/);
  assert.match(fnSrcOf(src, 'normalizeProject'), /cleanProf\(o\)/);
  assert.match(fnSrcOf(src, 'renderProps'), /profile type|Profil türü/i);
  assert.match(src, /PRESET_FURN_EXTRA = \[[^\]]*'prof', 'pt', 'pmat'/);
  assert.match(src, /id: 'roofframe'/);
  assert.match(src, /id: 'roofframeclr'/);
});

test('(9) MCP: profile, rafter tilt, validation, add_roof_framing round trip', async t => {
  const c = mcpClient();
  t.after(() => c.stop());
  await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ci', version: '1' } });
  await c.call('tools/call', { name: 'new_project', arguments: { name: 'Frame', wallH: 270 } });
  const call = (name, args) => c.call('tools/call', { name, arguments: args });
  const ok = await call('add_furniture', { catalogId: 'profile', x: 100, y: 100, prof: 'u', pmat: 'galv', pt: 1.5, rx: 90 });
  assert.ok(!ok.result.isError);
  assert.strictEqual((await call('add_furniture', { catalogId: 'profile', x: 0, y: 0, prof: 'z' })).result.isError, true);
  assert.strictEqual((await call('add_furniture', { catalogId: 'rafter', x: 0, y: 0, pmat: 'rubber' })).result.isError, true);
  const rf = await call('add_furniture', { catalogId: 'roof', x: 500, y: 400, w: 1000, d: 800, roofType: 'gable' });
  assert.ok(!rf.result.isError);
  let proj = JSON.parse((await call('get_project', {})).result.content[0].text);
  const roofO = proj.floors[0].furn.find(o => o.k === 'roof'), pr = proj.floors[0].furn.find(o => o.type === 'profile');
  assert.deepStrictEqual([pr.prof, pr.pmat, pr.pt, pr.rx], ['u', 'galv', 1.5, 90]);
  const fr = await call('add_roof_framing', { roofId: roofO.id, rafterSpacing: 80 });
  assert.ok(!fr.result.isError, JSON.stringify(fr.result));
  proj = JSON.parse((await call('get_project', {})).result.content[0].text);
  const mem = proj.floors[0].furn.filter(o => o.fr === roofO.id);
  assert.ok(mem.some(o => o.type === 'rafter' && o.ry === 30) && mem.some(o => o.type === 'purlin'));
  const n = mem.length;
  await call('add_roof_framing', { roofId: roofO.id, purlins: false });
  proj = JSON.parse((await call('get_project', {})).result.content[0].text);
  const mem2 = proj.floors[0].furn.filter(o => o.fr === roofO.id);
  assert.ok(mem2.length > 0 && mem2.every(o => o.type === 'rafter') && n !== mem2.length, 'second run replaces the first');
  const hip = await call('add_furniture', { catalogId: 'roof', x: 0, y: 0, roofType: 'hip' });
  const hid = JSON.parse((await call('get_project', {})).result.content[0].text).floors[0].furn.filter(o => o.k === 'roof').pop().id;
  assert.ok(!hip.result.isError);
  assert.strictEqual((await call('add_roof_framing', { roofId: hid })).result.isError, true);
  const sum = (await call('summarize', {})).result.content[0].text;
  assert.match(sum, /u galv/);
});
