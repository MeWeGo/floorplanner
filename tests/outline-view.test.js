/* AutoCAD-style 2D Outline / Wireframe view mode (Çizgisel / CAD).
   Tests the real SVG builders and palette extracted from app.js against
   both normal (solid) and outline (ui.outline = true) modes, plus the view switch and
   its J / command-palette bindings. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, markerBlock, fnSrcOf, wallTopSrc } = require('./helpers/repo');

const src = read('app.js');
const CURVE = markerBlock(src, 'CURVED-WALL'); // eğri duvar yardımcıları (#202): visFloor / mkOp / layerStrings çağırır
const fnSrc = name => fnSrcOf(src, name);
const cl = n => { const m = src.match(new RegExp('^const ' + n + '\\b[^\\n]*', 'm')); assert.ok(m, n); return m[0]; };
// CAD pen hierarchy (#245): the real constants and helpers
const CADBLK = ['CAD_PENS', 'CAD_PEN_LW', 'CAD_PEN_MIN_MM', 'cadPenAdj', 'cadPenMm', 'isColumnFurn', 'cadWallRole', 'cadFurnRole', 'furnPenBase'].map(cl).join('\n') + '\n' + fnSrc('cadPen') + '\n' + fnSrc('cadInk');

const env = new Function(`
  let lightMode = true;
  const ui = { exporting: false, outline: false, dims: true, view3d: false };
  const view = { x: 0, y: 0, z: 0.5 };
  const sel = [];
  const L = (tr, en) => en;
  const esc = s => String(s || '');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const wLen = w => dist(w.a, w.b);
  ${CURVE}
  const wAng = w => Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
  const fmtLen = v => Math.round(v) + ' cm';
  const fmtArea = a => (a / 10000).toFixed(1) + ' m2';
  const isLight = () => lightMode;
  const isLowWall = w => w.wt === 'railing' || w.wt === 'fence';
  const isAccFan = () => false, accFan = () => null; // accordion fan fill: accordion-fan.test.js
  let LWK = 1; const lwK = () => LWK, lwScale = s => s; // line weights: line-weights.test.js
  const railStyle = w => w.rs || 'bars';
  const curtainBays = w => Math.max(2, Math.round(wLen(w) / (w.mul || 120)));
  const wallPivot = w => w.pivot || 'a';
  const grpHasVars = () => false;
  const furnElev = f => +f.elev || 0;
  const furnTilted = f => !!(f && (+f.rx || +f.ry));
  const stairSteps = () => ({ type: 'straight', steps: [{ x: 0, y: 50, w: 100, d: 25, a: 0, dx: 0, dy: -1, landing: false }, { x: 0, y: -50, w: 100, d: 25, a: 0, dx: 0, dy: -1, landing: false }] });
  const stepCorners = s => [{ x: s.x - s.w / 2, y: s.y - s.d / 2 }, { x: s.x + s.w / 2, y: s.y - s.d / 2 }, { x: s.x + s.w / 2, y: s.y + s.d / 2 }, { x: s.x - s.w / 2, y: s.y + s.d / 2 }];
  const rampSlope = f => ({ pct: (f.h / f.d) * 100, ratio: 10, deg: 5, cls: 'ideal' });
  const rampType = () => 'accessible';
  const rampRailSides = () => [-1, 1];
  const pctTxt = v => v.toFixed(1) + '%';
  const VOID_TYPES = { stair: ['Merdiven', 'Stairwell'] };
  const LOW_WALL = { fence: { bar: 20 }, railing: { bar: 120 } };
  const lowWallSolid = L => [[0, L]];
  const lowWallPosts = (w, L) => [0, L / 2, L];
  const finishKind = k => (k && k !== 'none' ? k : null);
  const finishPat = k => 'p-' + k;
  const visFloor = f => f;
  const bboxOf = (kind, o) => {
    if (kind === 'void') {
      const xs = o.pts.map(p => p.x), ys = o.pts.map(p => p.y);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    }
    return null;
  };
  const groupVarsSvg = () => '';
  const roofTopFaces = () => [];
  const wallPaintSvg = w => '<line data-paint="1" stroke="' + w.color + '"/>';
  const wallFaced = () => false;
  const sectionSvg = () => '';
  const dimSvg = () => '';
  const textSvg = () => '';
  const sketchSvg = () => '';
  const draftSvg = () => '';
  const opPos = op => op.wall ? { x: op.d, y: 0, ang: 0, t: 20 } : null;
  const isDoorOp = op => op.type !== 'window';
  const isGate = (op, w) => !!w && isLowWall(w) && op.type !== 'window' && op.type !== 'arch';
  const doorMat = op => op.mat || 'wood';
  const partTilted = p => !!(p && (+p.rx || +p.ry));
  const partR = v => Math.round(v * 100) / 100;
  const partsScale = () => ({ sx: 1, sy: 1, sz: 1 });
  ${fnSrc('segProj')}
  ${fnSrc('polyArea')}
  ${fnSrc('polyCentroid')}
  ${fnSrc('convexHull')}
  ${fnSrc('wallJoints')}
  ${fnSrc('pal')}
  const txOf = () => null; // doku yönü: tx-texture-dir.test.js
  ${fnSrc('finishPolySvg')}
  ${fnSrc('roomSvg')}
  ${fnSrc('slabSvg')}
  ${fnSrc('voidSvg')}
  ${fnSrc('wallSvg')}
  ${fnSrc('lowWallSvg')}
  ${fnSrc('jointsSvg')}
  ${fnSrc('wallHollowSvg')}
  ${CADBLK}
  ${src.match(/const WALL_ELEV_MAX\s*=[^;\n]+;/)[0]}
  ${wallTopSrc(src)}
  ${fnSrc('isAccWall')}
  const belSides = () => [], bellowsSvg = () => ''; // bellows corridor: not under test here
  ${fnSrc('wallTag')}
  ${fnSrc('wallDimSvg')}
  ${fnSrc('opSvg')}
  ${fnSrc('roofSvg')}
  ${fnSrc('furnCadSvg')}
  const furnPlanSvg = () => '', isLightFix = () => false, lightSvg = () => '', partLightP = () => null; // catalogue model top view is never used in outline mode (browser-smoke.js); lights: lights.test.js
  ${fnSrc('furnBody')}
  ${fnSrc('partShapeSvg')}
  const PARTS_SVG_CACHE = new WeakMap();
  ${fnSrc('partsLodCm')}
  ${fnSrc('partsSvg')}
  ${fnSrc('partsSvgBuild')}
  ${fnSrc('furnTiltSvg')}
  const layersVis = { furnLabel: true, furnIcon: true }; // label / icon toggles (#84)
  ${fnSrc('furnSvg')}
  const slopeSvg = () => ''; // slope points: surface-slope.test.js
  const terrainLayerSvg = () => '', siteZonesSvg = () => ''; // terrain contours / site zones: their own tests
  ${fnSrc('furnItemSvg')}
  ${fnSrc('furnLayer')}
  ${fnSrc('layerStrings')}
  ${fnSrc('cadLayerStrings')}
  return {
    setMode(o) { Object.assign(ui, o); },
    setLight(v) { lightMode = v; },
    setLw(v) { LWK = v; }, cadPen, cadPenMm, cadInk,
    pal, roomSvg, slabSvg, voidSvg, wallSvg, lowWallSvg,
    wallHollowSvg, opSvg, furnBody, furnCadSvg, partsSvg, furnSvg, layerStrings,
  };
`)();

test('pal() adapts outline flag, transparent rooms and dark-mode contrast in outline mode', () => {
  env.setMode({ exporting: false, outline: false });
  env.setLight(true);
  assert.strictEqual(env.pal().outline, false);
  assert.ok(env.pal().roomOp > 0);

  env.setMode({ exporting: false, outline: true });
  env.setLight(true);
  assert.strictEqual(env.pal().outline, true);
  assert.strictEqual(env.pal().roomOp, 0);

  env.setLight(false);
  const darkOl = env.pal();
  assert.strictEqual(darkOl.outline, true);
  assert.strictEqual(darkOl.roomOp, 0);
  assert.notStrictEqual(darkOl.furnStroke, '#161e29', 'dark outline mode needs bright CAD linework');
});

test('wallHollowSvg() returns empty normally and carves hollow double-line walls + L/T joints in outline mode', () => {
  const floor = {
    walls: [
      { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20, h: 270, color: '#ff0000' },
      { id: 'w2', a: { x: 400, y: 0 }, b: { x: 400, y: 300 }, t: 20, h: 270 },
      { id: 'w3', a: { x: 200, y: 0 }, b: { x: 200, y: 200 }, t: 20, h: 270 }, // T-junction at w1
    ],
    ops: [], furn: [], rooms: [], slabs: [], voids: [], dims: [], texts: [], sketches: [],
  };
  env.setMode({ exporting: false, outline: false });
  env.setLight(true);
  assert.strictEqual(env.wallHollowSvg(floor), '');
  const normalLayers = env.layerStrings(floor, true);
  assert.ok(normalLayers.walls.includes('data-paint="1"'), 'normal mode keeps wall paint strips');

  env.setMode({ exporting: false, outline: true });
  const hollow = env.wallHollowSvg(floor);
  assert.ok(hollow.includes('<line '), 'outline mode draws hollow interior line cuts');
  assert.ok(hollow.includes('<polygon '), 'outline mode carves mitered interior corner joints');
  const olLayers = env.layerStrings(floor, true);
  assert.ok(!olLayers.walls.includes('data-paint="1"'), 'outline mode hides wall paint strips');
  // T-junction stem w3 starts at (200, 0) on w1 -> extends -sw into w1 (-5: 0.5 mm heavy wall pen at 1:100)
  assert.ok(hollow.includes('x1="200" y1="-5"'), 'T-junction throat opens into through-wall cavity');
});

test('rooms, slabs and voids drop solid fills and hatch patterns in outline mode while keeping labels', () => {
  const room = { id: 'r1', name: 'Salon', color: '#fde68a', floor: 'wood', pts: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }] };
  const slab = { id: 's1', name: 'Teras', color: '#cbd5e1', floor: 'stone', pts: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 120 }, { x: 0, y: 120 }] };
  const v = { id: 'v1', name: 'Galeri', type: 'stair', pts: [{ x: 20, y: 20 }, { x: 100, y: 20 }, { x: 100, y: 100 }, { x: 20, y: 100 }] };

  env.setMode({ exporting: false, outline: false });
  env.setLight(true);
  assert.ok(env.roomSvg(room, true)[0].includes('url(#p-wood)'));
  assert.ok(env.slabSvg(slab, true).includes('url(#p-stone)'));
  assert.ok(env.voidSvg(v, true).includes('fill-opacity="0.6"'));

  env.setMode({ exporting: false, outline: true });
  const [rBody, rLabel] = env.roomSvg(room, true);
  assert.ok(rBody.includes('fill-opacity="0"'), 'room polygon must be unfilled in outline mode');
  assert.ok(!rBody.includes('url(#p-wood)'), 'room hatch pattern must be hidden in outline mode');
  assert.ok(rLabel.includes('Salon'), 'room label stays visible');

  const sSvg = env.slabSvg(slab, true);
  assert.ok(sSvg.includes('fill-opacity="0"'), 'slab polygon must be unfilled in outline mode');
  assert.ok(!sSvg.includes('url(#p-stone)'), 'slab hatch pattern must be hidden in outline mode');
  assert.ok(env.voidSvg(v, true).includes('fill-opacity="0"'), 'void polygon omits opaque bg fill');
});

test('openings render without colored glass fills in outline mode', () => {
  const win = { id: 'op1', wall: 'w1', d: 100, w: 120, h: 120, sill: 90, type: 'window' };
  const slide = { id: 'op2', wall: 'w1', d: 240, w: 160, h: 210, sill: 0, type: 'slide', mat: 'glass' };

  env.setMode({ exporting: false, outline: false });
  env.setLight(true);
  const C = env.pal();
  assert.ok(env.opSvg(win, true).includes(`fill="${C.glass}"`));
  assert.ok(env.opSvg(slide, true).includes(`fill="${C.glass}"`));

  env.setMode({ exporting: false, outline: true });
  const C2 = env.pal();
  const winOl = env.opSvg(win, true);
  const slideOl = env.opSvg(slide, true);
  assert.ok(!winOl.includes(`fill="${C2.glass}"`), 'window must use hollow bg frame instead of glass fill');
  assert.ok(winOl.includes(`fill="${C2.bg}"`), 'window frame uses bg fill in outline mode');
  assert.ok(!slideOl.includes(`fill="${C2.glass}"`), 'sliding glass door must be hollow in outline mode');
});

test('furniture and parts render unfilled with CAD detail linework and no emoji icons in outline mode', () => {
  const wc = { id: 'f1', type: 'wc', name: 'Klozet', icon: '🚽', k: 'rect', w: 40, d: 70, h: 40, x: 0, y: 0, rot: 0, color: '#f1f5f9' };
  const stove = { id: 'f2', type: 'stove', name: 'Ocak', icon: '🔥', k: 'rect', w: 60, d: 60, h: 90, x: 0, y: 0, rot: 0, color: '#94a3b8' };
  const tableParts = {
    id: 'f3', type: 'table', name: 'Masa', k: 'rect', w: 120, d: 70, h: 75, x: 0, y: 0, rot: 0, color: '#c9a87c',
    parts: [{ type: 'box', x: 0, y: 0, z: 70, w: 120, d: 70, h: 5, color: '#d8b98d' }],
  };

  env.setMode({ exporting: false, outline: false });
  env.setLight(true);
  assert.ok(env.furnSvg(wc, true).includes('🚽'), 'normal mode keeps furniture emoji icon');
  assert.ok(env.partsSvg(tableParts).includes('fill="#d8b98d"'), 'normal mode fills multi-part components');

  env.setMode({ exporting: false, outline: true });
  const wcSvg = env.furnSvg(wc, true);
  assert.ok(wcSvg.includes('fill-opacity="0"'), 'outline mode omits solid furniture fill');
  assert.ok(!wcSvg.includes('🚽'), 'outline mode suppresses emoji icons');
  assert.ok(wcSvg.includes('<ellipse '), 'WC gets CAD bowl ellipse detail in outline mode');

  const stoveSvg = env.furnBody(stove);
  assert.ok((stoveSvg.match(/<circle /g) || []).length === 8, 'stove draws 4x2 burner rings in outline mode');

  const pSvg = env.partsSvg(tableParts);
  assert.ok(pSvg.includes('fill="none"'), 'multi-part furniture renders unfilled outlines in outline mode');
});

test('setOutline() switches the 2D / CAD / 3D buttons and the footer checkbox; leaving 3D goes to the outline view', () => {
  const el = () => { const on = new Set(); return { checked: false, on, classList: { toggle: (c, v) => (v ? on.add(c) : on.delete(c)) } }; };
  const run = new Function('ui', 'els', `
    const calls = [];
    const $ = q => els[q.slice(1)];
    const render = () => calls.push('render');
    const show3D = on => { calls.push('show3D:' + on); ui.view3d = on; syncViewSwitch(); };
    ${fnSrc('syncViewSwitch')}
    ${fnSrc('setOutline')}
    return { setOutline, calls };`);
  const els = { b2d: el(), bCad: el(), b3d: el(), cOutline: el() };
  const ui = { view3d: false, outline: false };
  const api = run(ui, els);
  api.setOutline(true);
  assert.deepStrictEqual([els.b2d.on.has('on'), els.bCad.on.has('on'), els.b3d.on.has('on')], [false, true, false]);
  assert.strictEqual(els.cOutline.checked, true, 'the footer checkbox follows the mode');
  assert.deepStrictEqual(api.calls, ['render']);
  api.setOutline(false);
  assert.deepStrictEqual([els.b2d.on.has('on'), els.bCad.on.has('on'), els.cOutline.checked], [true, false, false]);
  // from 3D: picking the CAD view leaves 3D instead of only re-rendering the hidden 2D canvas
  ui.view3d = true; api.calls.length = 0;
  api.setOutline(true);
  assert.deepStrictEqual(api.calls, ['show3D:false']);
  assert.strictEqual(els.bCad.on.has('on'), true);
  // the J key and the command palette both toggle it
  assert.match(src, /if \(k === 'j'\) \{ setOutline\(!ui\.outline\); return; \}/);
  assert.match(src, /act\('outline',[^\n]+setOutline\(!ui\.outline\)/);
});

/* ---------- Architectural CAD pen hierarchy (#245) ---------- */
const stk = (svg, re) => { const m = svg.match(re); assert.ok(m, 'no match ' + re); return m; };
const swOf = (svg, tagRe) => +stk(svg, tagRe)[1];

test('CAD pen widths follow column > heavy wall > wall > light wall > opening > stair / slab > furniture > annotation', () => {
  const order = ['col', 'wallHeavy', 'wall', 'wallLight', 'op', 'stair', 'furn', 'anno'];
  for (const N of [50, 100, 200]) {
    const mm = order.map(r => env.cadPenMm(r, N));
    for (let i = 1; i < mm.length; i++) assert.ok(mm[i - 1] >= mm[i], `${order[i - 1]} >= ${order[i]} at 1:${N}`);
    assert.ok(mm[0] > mm[2] && mm[2] > mm[6], 'strict steps between column, wall and furniture');
    for (const v of mm) assert.ok(v >= 0.07, 'never below the plotter minimum');
  }
  // scale aware: 1:50 draws heavier pens than 1:100, 1:200 lighter
  for (const r of order) assert.ok(env.cadPenMm(r, 50) >= env.cadPenMm(r, 100) && env.cadPenMm(r, 100) >= env.cadPenMm(r, 200), r);
  assert.ok(env.cadPenMm('col', 50) <= 0.7 * 1.25 + 1e-9 && env.cadPenMm('col', 200) >= 0.7 * 0.75 - 1e-9, 'adjustment stays within ±25 %');
});

test('cadPen: real mm on paper through ui.pen, P.lw multipliers on top, screen minimum in px', () => {
  env.setMode({ exporting: true, outline: true, pen: { N: 100, cmPerMm: 10 } });
  env.setLw(1);
  const base = env.cadPen('wall');
  assert.ok(Math.abs(base - 0.35 * 10) < 1e-9, '0.35 mm at 1:100 = 3.5 cm');
  env.setLw(2);
  assert.ok(Math.abs(env.cadPen('wall') - 2 * base) < 1e-9, 'P.lw.wall x2 doubles the wall pen');
  env.setLw(1);
  env.setMode({ exporting: false, outline: true, pen: null });
  assert.ok(env.cadPen('anno') >= 0.5 / 0.5 - 1e-9, 'on screen never thinner than 0.5 px');
  env.setMode({ pen: null, exporting: false, outline: false });
});

test('CAD layers: columns heavier and darker than furniture, partitions thinner than heavy walls, ink from the pen palette on white paper', () => {
  env.setMode({ exporting: true, outline: true, pen: { N: 100, cmPerMm: 10 } });
  env.setLight(false); // exports must still use the light palette
  const pen = env.pal().pen;
  const col = { id: 'c1', type: 'column', name: 'Kolon', icon: '', k: 'round', w: 40, d: 40, h: 270, color: '#64748b', x: 100, y: 100, rot: 0 };
  const chair = { id: 'f1', type: 'chair', name: 'Sandalye', icon: '', k: 'rect', w: 45, d: 45, h: 90, color: '#cbd5e1', x: 300, y: 100, rot: 0 };
  const floor = {
    walls: [
      { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 25, h: 270 },
      { id: 'w2', a: { x: 0, y: 200 }, b: { x: 400, y: 200 }, t: 10, h: 270 },
    ],
    ops: [], furn: [col, chair], rooms: [], slabs: [], voids: [], dims: [], texts: [], sketches: [],
  };
  const LS = env.layerStrings(floor, false);
  const colSvg = env.cadInk(env.furnSvg(col, false), 'col', 2), chSvg = env.cadInk(env.furnSvg(chair, false), 'furn', 1.5);
  const wcol = swOf(LS.furn.slice(0, LS.furn.indexOf('Sandalye') >= 0 ? LS.furn.indexOf('Sandalye') : undefined), /stroke-width="([\d.]+)"/);
  const wch = swOf(chSvg, /stroke-width="([\d.]+)"/);
  assert.ok(wcol > wch * 2, 'column outline is much heavier than a chair outline: ' + wcol + ' vs ' + wch);
  assert.ok(LS.furn.includes(`stroke="${pen.col}"`), 'column ink is the darkest pen');
  assert.ok(LS.furn.includes(`stroke="${pen.furn}"`), 'furniture ink is the muted grey pen');
  assert.notStrictEqual(pen.col, pen.furn);
  assert.ok(!/stroke="#ffffff"/.test(LS.furn), 'no dark-theme ink leaks into the export');
  // walls: heavy (t >= 20) edge pen thicker than the partition wall edge
  const hollowHeavy = env.wallHollowSvg({ walls: [floor.walls[0]] }), hollowPart = env.wallHollowSvg({ walls: [floor.walls[1]] });
  const inner = (s, t) => t - swOf(s, /stroke-width="([\d.]+)"/) ; // cavity width = t - 2 sw
  const swHeavy = (25 - swOf(hollowHeavy, /stroke-width="([\d.]+)"/)) / 2, swPart = (10 - swOf(hollowPart, /stroke-width="([\d.]+)"/)) / 2;
  assert.ok(swHeavy > swPart, `structural wall edge ${swHeavy} > partition edge ${swPart}`);
  assert.ok(inner(hollowHeavy, 25) > 0);
  env.setMode({ exporting: false, outline: false, pen: null });
  env.setLight(true);
});

test('normal 2D mode is untouched by the CAD pens', () => {
  env.setMode({ exporting: false, outline: false, pen: null });
  env.setLight(true);
  const col = { id: 'c1', type: 'column', name: 'Kolon', icon: '', k: 'round', w: 40, d: 40, h: 270, color: '#64748b', x: 100, y: 100, rot: 0 };
  const LS = env.layerStrings({ walls: [], ops: [], furn: [col], rooms: [], slabs: [], voids: [], dims: [], texts: [], sketches: [] }, true);
  assert.ok(!LS.furn.includes(env.pal().pen.col), 'no CAD pen ink in the coloured view');
});

test('wiring: CAD style in the plot dialog and layerStrings branching', () => {
  assert.match(fnSrc('layerStrings'), /if \(ui\.outline\) return cadLayerStrings\(f, live\)/);
  const sheet = fnSrc('plotSheetSvg');
  assert.match(sheet, /ui\.pen = \{ N: den === null \? 10 \/ t\.k : den, cmPerMm: 1 \/ t\.k \}/);
  assert.match(sheet, /finally \{[^}]*ui\.outline = ol0; ui\.pen = pen0;/, 'outline + pen restored in finally');
  assert.match(fnSrcOf(src, 'plotDialogHtml'), /data-plot="style"/);
});
