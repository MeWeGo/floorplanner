/* Compound multi-layer walls, slabs and roofs (#236): COMP-LAYERS block on the real code, section bands
   (archPrims + compBandsSvg), wall face colours, plan bands, loadProject back-compat and the MCP tools. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, wallTopSrc, fnSrcOf, constLineOf, markerBlock, mcpClient } = require('./helpers/repo');

const src = read('app.js');
const fnSrc = n => fnSrcOf(src, n);
const block = markerBlock(src, 'COMP-LAYERS');

const C = new Function(`
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  ${block}
  return { COMP_ROLES, COMP_PRESETS, COMP_MAX, hasComp, compTotalT, compPreset, compLayerCol, compLayerHatch, syncCompThickness, scaleCompThickness, cleanComp };
`)();

test('(1) presets are valid, sum to their label, and each kind is covered', () => {
  const kinds = new Set();
  for (const [id, p] of Object.entries(C.COMP_PRESETS)) {
    kinds.add(p.kind);
    assert.ok(p.layers.length >= 3, id);
    for (const l of p.layers) assert.ok(C.COMP_ROLES[l.role], id + ' role ' + l.role);
  }
  assert.deepStrictEqual([...kinds].sort(), ['roof', 'slab', 'wall']);
  assert.strictEqual(C.compTotalT(C.COMP_PRESETS.wall_brick_insul.layers), 29);
  assert.strictEqual(C.compTotalT(C.COMP_PRESETS.slab_terrace.layers), 32);
});

test('(2) cleanComp: sum drives the thickness for wall / slab / room / roof; junk is dropped', () => {
  const w = { t: 20, wt: 'solid', comp: [{ role: 'plaster', t: 2 }, { role: 'brick', t: 19.04 }, { role: 'zzz', t: 3 }, { t: 0 }, null, { role: 'insul', t: 'x' }] };
  C.cleanComp(w, 'wall');
  assert.deepStrictEqual(w.comp.map(l => l.role), ['plaster', 'brick', 'concrete']);
  assert.strictEqual(w.t, 24);
  const s = { t: 20, comp: 'slab_floor' }; C.cleanComp(s, 'slab');
  assert.strictEqual(s.t, 24); assert.ok(Array.isArray(s.comp));
  const r = { comp: [{ role: 'screed', t: 7 }, { role: 'concrete', t: 13 }] }; C.cleanComp(r, 'room');
  assert.strictEqual(r.slabT, 20); assert.ok(!('t' in r));
  const rf = { k: 'roof', th: 20, comp: [{ role: 'finish', t: 3 }, { role: 'insul', t: 10 }] }; C.cleanComp(rf, 'roof');
  assert.strictEqual(rf.th, 13);
  const bad = { t: 20, comp: [{ t: 0 }] }; C.cleanComp(bad, 'wall'); assert.ok(!('comp' in bad) && bad.t === 20);
  const cur = { t: 10, wt: 'curtain', comp: [{ role: 'brick', t: 9 }] }; C.cleanComp(cur, 'wall'); assert.ok(!('comp' in cur), 'only solid walls');
  const many = { t: 5, comp: Array.from({ length: 30 }, () => ({ role: 'brick', t: 1 })) }; C.cleanComp(many, 'slab'); assert.strictEqual(many.comp.length, C.COMP_MAX);
});

test('(3) legacy objects without comp are untouched', () => {
  const w = { t: 20, wt: 'solid' }, s = { t: 20 };
  C.cleanComp(w, 'wall'); C.cleanComp(s, 'slab');
  assert.deepStrictEqual(w, { t: 20, wt: 'solid' }); assert.deepStrictEqual(s, { t: 20 });
  assert.strictEqual(C.hasComp(w), false);
});

test('(4) scaleCompThickness keeps proportions and the exact total', () => {
  const w = { t: 29, comp: C.compPreset('wall_brick_insul') };
  C.scaleCompThickness(w, 58, 'wall');
  assert.strictEqual(C.compTotalT(w.comp), 58); assert.strictEqual(w.t, 58);
  assert.strictEqual(w.comp[2].t, 38);
});

test('(5) loadProject normalises compound layers (normalizeProject wiring)', () => {
  const norm = fnSrc('normalizeProject');
  for (const s of ["cleanComp(w, 'wall')", "cleanComp(s, 'slab')", "cleanComp(r, 'room')", "cleanComp(o, 'roof')"]) assert.ok(norm.includes(s), s);
});

function env(floors) {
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
    ${fnSrc('compBandFills')} ${fnSrc('compBandsSvg')} ${fnSrc('compHatchDefs')}
    return { archPrims, compBandsSvg, compHatchDefs, sectionFrame, compPreset };
  `)(floors);
}

test('(6) section through a compound wall and slab emits ordered layer data; bands render in thickness proportion', () => {
  const E = env([]);
  const mk = () => ({ id: 'f0', name: 'F', walls: [], ops: [], furn: [], rooms: [], voids: [], slabs: [{ id: 's1', t: 24, off: 0, pts: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 500 }, { x: 0, y: 500 }], comp: E.compPreset('slab_floor') }] });
  const f = mk();
  f.walls.push({ id: 'w1', a: { x: 400, y: 0 }, b: { x: 400, y: 500 }, t: 29, h: 270, wt: 'solid', comp: E.compPreset('wall_brick_insul') });
  const E2 = env([f]);
  const sec = { a: { x: -100, y: 200 }, b: { x: 900, y: 200 }, dir: 1 }, frm = E2.sectionFrame(sec);
  const u = { x: -frm.n.y, y: frm.n.x }, sb = (sec.b.x - frm.O.x) * u.x + (sec.b.y - frm.O.y) * u.y;
  const { prims } = E2.archPrims({ O: sec.a, n: frm.n, cut: true, crop: [Math.min(0, sb), Math.max(0, sb)] });
  const wallCut = prims.find(p => p.t === 'cut' && p.kind === 'wall'), slabCut = prims.find(p => p.t === 'cut' && p.slab && p.kind === 'slab');
  assert.ok(wallCut && wallCut.comp.length === 4, 'wall cut carries 4 layers');
  assert.ok(slabCut && slabCut.comp.length === 4, 'slab cut carries 4 layers');
  const X = v => v, Y = v => -v, pal = { bg: '#fff', sub: '#555' };
  const svg = E2.compBandsSvg(wallCut, X, Y, pal, '2d', '#000');
  assert.strictEqual((svg.match(/<path d="M[^"]*Z" fill="#/g) || []).length, 4, 'four filled bands');
  // thickest layer (brick, 19 of 29) takes 19/29 of the cut width
  const w = wallCut.s1 - wallCut.s0, m = svg.match(/M([\d.-]+) [\d.-]+H([\d.-]+)V/g).map(s => { const q = s.match(/M([\d.-]+) [\d.-]+H([\d.-]+)V/); return +q[2] - +q[1]; });
  assert.ok(Math.abs(m[2] - w * 19 / 29) < 1e-6);
  const ssvg = E2.compBandsSvg(slabCut, X, Y, pal, '2d', '#000');
  assert.strictEqual((ssvg.match(/fill="#/g) || []).length, 4);
  assert.ok(/url\(#comp-concrete\)/.test(ssvg), 'concrete layer hatched');
  assert.ok(E2.compHatchDefs({ sub: '#555' }).includes('id="comp-insul"'));
  // roof: layers stack below the sloped top line
  const rsvg = E2.compBandsSvg({ t: 'rcut', segs: [{ sA: 0, zA: 300, sB: 100, zB: 350 }], th: 26, comp: E2.compPreset('roof_pitched') }, X, Y, pal, 'cad', '#000');
  assert.strictEqual((rsvg.match(/<path d="M[^"]*Z" fill="#/g) || []).length, 6);
  // a legacy wall (no comp) cuts without layer data
  const f2 = mk(); f2.slabs = []; f2.walls.push({ id: 'w9', a: { x: 400, y: 0 }, b: { x: 400, y: 500 }, t: 20, h: 270, wt: 'solid' });
  const E3 = env([f2]);
  const r3 = E3.archPrims({ O: sec.a, n: frm.n, cut: true, crop: [Math.min(0, sb), Math.max(0, sb)] });
  assert.ok(r3.prims.filter(p => p.t === 'cut').every(p => !p.comp));
});

test('(7) wallFace falls back to outer layer colours; mirror reverses the stack', () => {
  const H = new Function(`
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    ${block}
    ${fnSrc('wallFace')}
    ${fnSrc('wallFaceSwap')}
    const WALL_FACE_KEYS = ['c1', 'c2', 'f1', 'f2'];
    return { wallFace, wallFaceSwap, compPreset };
  `)();
  const w = { t: 29, comp: H.compPreset('wall_concrete') };
  assert.strictEqual(H.wallFace(w, 1).col, '#d6c7b2');
  assert.strictEqual(H.wallFace(w, 2).col, '#f5f1e8');
  w.c1 = '#112233'; assert.strictEqual(H.wallFace(w, 1).col, '#112233');
  H.wallFaceSwap(w); assert.strictEqual(w.comp[0].role, 'plaster');
  assert.strictEqual(H.wallFace({ t: 20 }, 1).col, null);
});

test('(8) panel, 2D, 3D, split and MCP wiring', () => {
  const panel = read('js/panel.js'), plan = read('js/plan-svg.js'), sc = read('js/scene3d.js'), pt = read('js/plan-tools.js');
  assert.ok(panel.includes('function compPanelHtml') && panel.includes("data-act=\"compadd\"") && panel.includes("if (k === 'comp')"));
  assert.ok(plan.includes('function wallCompSvg') && plan.includes('wallCompSvg(w, C)'));
  assert.ok(sc.includes('compLayerCol(cTop)') || sc.includes('hasComp(s)'));
  assert.ok(pt.includes('nw.comp = w.comp.map'));
});

test('(9) MCP: comp on walls / slabs / roofs through add_* and update_object', async t => {
  const c = mcpClient(); t.after(() => c.stop());
  await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'comp', version: '1' } });
  await c.tool('new_project', { name: 'Comp' });
  const w = await c.tool('add_wall', { x1: 0, y1: 0, x2: 500, y2: 0, comp: 'wall_brick_insul' });
  assert.notStrictEqual(w.err, true, w.text);
  const wid = /([a-z0-9]{7})/.exec(w.text.replace(/^Added wall /, ''))[1];
  const bad = await c.tool('add_wall', { x1: 0, y1: 0, x2: 500, y2: 0, comp: 'nonsense' }); assert.strictEqual(bad.err, true);
  const bad2 = await c.tool('add_wall', { x1: 0, y1: 0, x2: 500, y2: 0, wt: 'curtain', comp: 'wall_brick_insul' }); assert.strictEqual(bad2.err, true);
  const s = await c.tool('add_slab', { pts: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }], comp: 'slab_terrace' });
  assert.notStrictEqual(s.err, true, s.text); assert.ok(/32 cm/.test(s.text), s.text);
  const u = await c.tool('update_object', { id: wid, props: { comp: [{ role: 'drywall', t: 1.5 }, { role: 'stud', t: 8 }, { role: 'drywall', t: 1.5 }] } });
  assert.notStrictEqual(u.err, true, u.text);
  const o = JSON.parse(u.text.slice(u.text.indexOf('{')));
  assert.strictEqual(o.t, 11); assert.strictEqual(o.comp.length, 3);
  const off = await c.tool('update_object', { id: wid, props: { comp: null } });
  assert.ok(!('comp' in JSON.parse(off.text.slice(off.text.indexOf('{')))));
});

test('(10) 3D layer bands: every layer is its own box / plate at its true share of the thickness', () => {
  const compBands = new Function('compTotalT', 'compLayerCol', `${fnSrc('compBands')}; return compBands;`)(C.compTotalT, C.compLayerCol);
  // a 20 cm wall drawn with a 25 cm build-up: shares kept, first layer on the face-1 (+z) side like wallCompSvg
  const b = compBands([{ role: 'plaster', t: 2.5 }, { role: 'brick', t: 20 }, { role: 'insul', t: 2.5, col: '#112233' }], 20);
  assert.strictEqual(b.length, 3);
  assert.ok(Math.abs(b.reduce((s, x) => s + x.t, 0) - 20) < 1e-9);
  assert.ok(Math.abs(b[0].t - 2) < 1e-9 && Math.abs(b[1].t - 16) < 1e-9);
  assert.ok(Math.abs(b[0].z - 9) < 1e-9 && Math.abs(b[1].z) < 1e-9 && Math.abs(b[2].z + 9) < 1e-9);
  assert.deepStrictEqual(b.map(x => x.top), [0, 2, 18]);
  assert.strictEqual(b[0].col, C.compLayerCol({ role: 'plaster' })); assert.strictEqual(b[2].col, '#112233');
  // bands meet without gaps or overlaps
  for (let i = 1; i < b.length; i++) assert.ok(Math.abs((b[i - 1].z - b[i - 1].t / 2) - (b[i].z + b[i].t / 2)) < 1e-9);
  const sc = read('js/scene3d.js'), b3d = fnSrcOf(sc, 'build3D');
  assert.ok(/wBands\s*\)\s*\{\s*for \(const b of wBands\) box\(/.test(b3d), 'straight wall pieces build one box per layer');
  assert.ok(/compPlates\(m, shp, sBands\)/.test(b3d) && /compPlates\(sm, shp, rBands\)/.test(b3d), 'free slabs and room slabs stack their layers');
});
