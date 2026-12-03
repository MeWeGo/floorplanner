/* Curtain wall mullions (#71), low walls: railings and fences (#73),
   and parallel / isometric 3D camera projection (#74).
   Zero-dependency test cutting real functions out of app.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf, markerBlock } = require('./helpers/repo');

const src = read('app.js');
const mcpSrc = read('mcp/server.js');

const fnSrc = name => fnSrcOf(src, name);

const constLine = name => constLineOf(src, name);

/* ------------------------------------------------------------------
   (#71) Curtain wall mullions
   ------------------------------------------------------------------ */

test('(#71) curtainBays(w): bay count calculations and priority', () => {
  const { curtainBays } = new Function(`
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const wLen = w => dist(w.a, w.b);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    ${markerBlock(src, 'CURVED-WALL')}
    ${constLine('MUL_DEF')}
    ${fnSrc('curtainBays')}
    return { curtainBays };
  `)();

  const w = (len, mul, mulN) => ({
    a: { x: 0, y: 0 },
    b: { x: len, y: 0 },
    ...(mul !== undefined ? { mul } : {}),
    ...(mulN !== undefined ? { mulN } : {}),
  });

  // no fields -> round(L/120) (360 cm wall -> 3 bays)
  assert.strictEqual(curtainBays(w(360)), 3);
  assert.strictEqual(curtainBays(w(240)), 2);
  assert.strictEqual(curtainBays(w(100)), 1);

  // mul:90 -> 4 bays for 360 cm wall
  assert.strictEqual(curtainBays(w(360, 90)), 4);

  // mulN:0 -> 1 bay
  assert.strictEqual(curtainBays(w(360, undefined, 0)), 1);

  // mulN:3 -> 4 bays
  assert.strictEqual(curtainBays(w(360, undefined, 3)), 4);

  // mulN wins over mul
  assert.strictEqual(curtainBays(w(360, 90, 0)), 1);
  assert.strictEqual(curtainBays(w(360, 90, 3)), 4);
  assert.strictEqual(curtainBays(w(360, 360, 1)), 2);
});

test('(#71) source regex: wallSvg and build3D draw curtain bays', () => {
  assert.match(fnSrc('mulPos'), /const nB = curtainBays\(w\)/,
    'mulPos must compute bays with curtainBays(w)');
  assert.match(fnSrc('mulPos'), /for\s*\(\s*let\s+i\s*=\s*ends\s*\?\s*0\s*:\s*1;\s*i\s*<=\s*\(ends\s*\?\s*nB\s*:\s*nB\s*-\s*1\);\s*i\+\+\s*\)/,
    'mulPos must emit (bays - 1) interior ticks when ends=false');
  assert.match(fnSrc('wallSvg'), /for\s*\(\s*const\s+xm\s+of\s+mulPos\(w,\s*Lc\)\s*\)/,
    'wallSvg must draw curtain ticks via mulPos(w, Lc)');
  assert.match(fnSrc('build3D'), /for\s*\(\s*const\s+x\s+of\s+mulPos\(w,\s*L,\s*true\)\s*\)/,
    'build3D must draw curtain mullions via mulPos(w, L, true)');
});

test('(#71) source regex: applyProp and renderProps handle mul and mulN', () => {
  assert.ok(/k === 'wall' && p === 'mul'\) \{[^}]*delete o\.mulN;/.test(src),
    'applyProp handles p === "mul" and deletes mulN');
  assert.ok(/k === 'wall' && p === 'mulN'\) \{/.test(src),
    'applyProp handles p === "mulN"');
  assert.ok(/os\.every\(\s*x\s*=>\s*x\.o\.wt === 'curtain'\s*\)/.test(src),
    'renderProps gates mul/mulN behind os.every(x => x.o.wt === "curtain")');
});

/* ------------------------------------------------------------------
   (#73) Low walls: railing & fence
   ------------------------------------------------------------------ */

test('(#73) WALL_TYPES and LOW_WALL registries', () => {
  const { WALL_TYPES, LOW_WALL } = new Function(`
    ${constLine('WALL_TYPES')}
    ${constLine('LOW_WALL')}
    return { WALL_TYPES, LOW_WALL };
  `)();
  assert.ok(WALL_TYPES.includes('solid'), 'WALL_TYPES has solid');
  assert.ok(WALL_TYPES.includes('curtain'), 'WALL_TYPES has curtain');
  assert.ok(WALL_TYPES.includes('railing'), 'WALL_TYPES has railing');
  assert.ok(WALL_TYPES.includes('fence'), 'WALL_TYPES has fence');
  assert.ok(LOW_WALL.railing, 'LOW_WALL has railing');
  assert.ok(LOW_WALL.fence, 'LOW_WALL has fence');
});

test('(#73) setWallType transitions and property adjustments', () => {
  const { setWallType, isLowWall, LOW_WALL } = new Function(`
    ${constLine('WALL_TYPES')}
    ${constLine('LOW_WALL')}
    ${fnSrc('isLowWall')}
    const curFloorH = () => 270;
    const P = { wallT: 20 };
    ${fnSrc('setWallType')}
    return { setWallType, isLowWall, LOW_WALL };
  `)();

  // a 270/20 solid wall -> railing becomes h 100, t 6
  const wRail = { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, h: 270, t: 20, wt: 'solid' };
  setWallType(wRail, 'railing');
  assert.strictEqual(wRail.wt, 'railing');
  assert.strictEqual(wRail.h, 100);
  assert.strictEqual(wRail.t, 6);

  // fence becomes h 110, t 8
  const wFence = { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, h: 270, t: 20, wt: 'solid' };
  setWallType(wFence, 'fence');
  assert.strictEqual(wFence.wt, 'fence');
  assert.strictEqual(wFence.h, 110);
  assert.strictEqual(wFence.t, 8);

  // railing <-> fence: still on the old defaults -> takes the new ones; custom values stay
  const wSw = { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, h: 100, t: 6, wt: 'railing' };
  setWallType(wSw, 'fence');
  assert.deepStrictEqual([wSw.h, wSw.t], [110, 8]);
  const wCustom = { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, h: 95, t: 4, wt: 'railing' };
  setWallType(wCustom, 'fence');
  assert.deepStrictEqual([wCustom.h, wCustom.t], [95, 4]);

  // a wall already 90 high keeps 90
  const wLow = { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, h: 90, t: 20, wt: 'solid' };
  setWallType(wLow, 'railing');
  assert.strictEqual(wLow.h, 90);
  assert.strictEqual(wLow.t, 6);

  // back to solid restores h 270 and t 20
  setWallType(wRail, 'solid');
  assert.strictEqual(wRail.wt, 'solid');
  assert.strictEqual(wRail.h, 270);
  assert.strictEqual(wRail.t, 20);

  // switching away from curtain deletes mul/mulN
  const wCurt = { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, h: 270, t: 20, wt: 'curtain', mul: 90, mulN: 3 };
  setWallType(wCurt, 'solid');
  assert.strictEqual(wCurt.mul, undefined);
  assert.strictEqual(wCurt.mulN, undefined);
});

test('(#73) lowWallSolid splits around openings', () => {
  const { lowWallSolid } = new Function(`
    ${fnSrc('lowWallSolid')}
    return { lowWallSolid };
  `)();

  const intervals = lowWallSolid(300, [{ d: 150, w: 60 }]);
  assert.deepStrictEqual(intervals, [[0, 120], [180, 300]]);
});

test('(#73) lowWallPosts gives posts at both ends and within spacing limits', () => {
  const { lowWallPosts } = new Function(`
    ${constLine('LOW_WALL')}
    const FENCE_SPEC = { picket: { post: 200 } }, fenceStyle = () => 'picket'; // fence styles: fence-styles.test.js
    ${fnSrc('lowWallSolid')}
    ${fnSrc('lowWallPosts')}
    return { lowWallPosts };
  `)();

  // railing: <= 120 cm
  const pRail = lowWallPosts({ wt: 'railing' }, 240);
  assert.strictEqual(pRail[0], 0);
  assert.strictEqual(pRail[pRail.length - 1], 240);
  for (let i = 1; i < pRail.length; i++) {
    assert.ok(pRail[i] - pRail[i - 1] <= 120 + 1e-6);
  }

  // a run just over the spacing still gets an extra post (130 cm railing -> 2 bays)
  const p130 = lowWallPosts({ wt: 'railing' }, 130);
  assert.strictEqual(p130.length, 3);

  // fence: <= 200 cm
  const pFence = lowWallPosts({ wt: 'fence' }, 400);
  assert.strictEqual(pFence[0], 0);
  assert.strictEqual(pFence[pFence.length - 1], 400);
  for (let i = 1; i < pFence.length; i++) {
    assert.ok(pFence[i] - pFence[i - 1] <= 200 + 1e-6);
  }
});

test('(#73) wallJoints skips railing and fence walls', () => {
  const start = src.indexOf('function convexHull(');
  const end = src.indexOf('function polyArea(');
  const { wallJoints } = new Function(`
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const wLen = w => dist(w.a, w.b);
    const wallLen = w => wLen(w);
    function polyArea(pts) { return 1; }
    ${src.slice(start, end)}
    return { wallJoints };
  `)();

  const floorRail = {
    walls: [
      { a: { x: 0, y: 0 }, b: { x: 200, y: 0 }, t: 6, h: 100, wt: 'railing' },
      { a: { x: 0, y: 0 }, b: { x: 0, y: 200 }, t: 6, h: 100, wt: 'railing' },
    ],
  };
  assert.strictEqual(wallJoints(floorRail).length, 0, 'railing corner must have no joint filler');

  const floorFence = {
    walls: [
      { a: { x: 0, y: 0 }, b: { x: 200, y: 0 }, t: 8, h: 110, wt: 'fence' },
      { a: { x: 0, y: 0 }, b: { x: 0, y: 200 }, t: 8, h: 110, wt: 'fence' },
    ],
  };
  assert.strictEqual(wallJoints(floorFence).length, 0, 'fence corner must have no joint filler');
});

test('(#73) source regex: 3D, elevation and MCP server support for low walls', () => {
  assert.ok(/lowWall3D\(/.test(src), 'build3D calls lowWall3D');
  assert.ok(/railElevSvg\(/.test(src), 'archSvg draws railElevSvg');
  assert.ok(/tool\(\s*['"]add_wall['"][\s\S]*?enum:\s*\[[^\]]*'railing'[^\]]*'fence'[^\]]*\][\s\S]*?mul:[\s\S]*?mulN:/.test(mcpSrc),
    'mcp/server.js add_wall enum includes railing, fence, mul, and mulN');
  assert.ok(/function cleanMullions\(/.test(mcpSrc), 'mcp/server.js defines cleanMullions');
});

/* ------------------------------------------------------------------
   (#74) 3D Orthographic / Isometric camera & projection
   ------------------------------------------------------------------ */

test('(#74) source checks on 3D camera and projection wiring in app.js', () => {
  const init3DSrc = src.slice(src.indexOf('function init3D()'), src.indexOf('function resize3D()'));
  assert.ok(/new\s+THREE\.OrthographicCamera\(/.test(init3DSrc), 'init3D creates an OrthographicCamera');
  assert.ok(/T3\s*=\s*\{[^}]*pcam:\s*cam[^}]*ocam\b/.test(init3DSrc), 'T3 has pcam and ocam');

  const setProjSrc = src.slice(src.indexOf('function setProjection('), src.indexOf('function syncProjUI()'));
  assert.ok(/T3\.cam\s*=\s*to/.test(setProjSrc) && /T3\.ctl\.object\s*=\s*to/.test(setProjSrc),
    'setProjection swaps T3.cam and sets T3.ctl.object');

  assert.ok(/function fitOrtho\(\)/.test(src), 'fitOrtho exists');
  const camAlongSrc = src.slice(src.indexOf('function camAlong('), src.indexOf('function lookAtSection('));
  assert.ok(/fitOrtho\(\)/.test(camAlongSrc), 'fitOrtho is called in camAlong');

  const set3DCamSrc = src.slice(src.indexOf('function set3DCam('), src.indexOf('function eyeRoom('));
  assert.ok(/fitOrtho\(\)/.test(set3DCamSrc), 'fitOrtho is called in set3DCam');
  assert.ok(/if\s*\(\s*kind\s*===\s*['"]iso['"]\s*\)/.test(set3DCamSrc), 'set3DCam has an iso branch');

  const orient3DSrc = src.slice(src.indexOf('function orient3DFrom2D('), src.indexOf('function show3D('));
  assert.ok(/fitOrtho\(\)/.test(orient3DSrc), 'fitOrtho is called in orient3DFrom2D');

  const enterWalkSrc = src.slice(src.indexOf('function enterWalk('), src.indexOf('function exitWalk('));
  assert.ok(/setProjection\(false\)/.test(enterWalkSrc), 'enterWalk switches to perspective');
  assert.ok(/T3\.orthoAfterWalk\s*=\s*true/.test(enterWalkSrc), 'enterWalk marks orthoAfterWalk');

  const exitWalkSrc = src.slice(src.indexOf('function exitWalk('), src.indexOf('function walkToFloor('));
  assert.ok(/orthoAfterWalk/.test(exitWalkSrc) && /setProjection\(true\)/.test(exitWalkSrc), 'exitWalk restores projection');

  assert.ok(!/setFromCamera\([^,]+,\s*cam\)/.test(init3DSrc), 'every Raycaster in init3D goes through camRay (no bare cam)');
  assert.ok(/camRay\(/.test(init3DSrc), 'init3D calls camRay');

  assert.ok(/JX\s*=\s*cam\.isOrthographicCamera\s*\?\s*12\s*:\s*8/.test(src),
    'render3DHQ uses JX = cam.isOrthographicCamera ? 12 : 8');

  const resize3DSrc = src.slice(src.indexOf('function resize3D()'), src.indexOf('/* ---------- Perspektif'));
  assert.ok(/setCamAspect\(/.test(resize3DSrc), 'resize3D uses setCamAspect');
});

test('(#74) setCamAspect and viewHalfH execution on mock cameras', () => {
  const { setCamAspect, viewHalfH } = new Function(`
    ${fnSrc('setCamAspect')}
    ${fnSrc('viewHalfH')}
    return { setCamAspect, viewHalfH };
  `)();

  const o = {
    isOrthographicCamera: true,
    top: 100,
    bottom: -100,
    left: -1,
    right: 1,
    zoom: 2,
    updateProjectionMatrix() { this.updated = true; },
  };

  setCamAspect(o, 2);
  assert.strictEqual(o.left, -200, 'setCamAspect(o, 2) sets left to -200');
  assert.strictEqual(o.right, 200, 'setCamAspect(o, 2) sets right to 200');
  assert.strictEqual(viewHalfH(o), 50, 'viewHalfH(ortho) with zoom=2 is 50');

  const pCam = { fov: 90 };
  const vh = viewHalfH(pCam, 100);
  assert.ok(Math.abs(vh - 100) < 1e-6, `viewHalfH({fov:90}, 100) is ${vh}, expected ~100`);
});

/* ------------------------------------------------------------------
   (#250) Curtain wall horizontal transoms
   ------------------------------------------------------------------ */

test('(#250) curtainRows, curtainTransoms, curtainTransomRuns and cleanCurtain', () => {
  const { curtainRows, curtainTransoms, curtainTransomRuns, cleanCurtain, setWallType } = new Function(`
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const wLen = w => dist(w.a, w.b);
    const wallLen = w => wLen(w);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    ${constLine('WALL_TYPES')}
    ${constLine('LOW_WALL')}
    ${fnSrc('isLowWall')}
    ${fnSrc('isSolidWall')}
    ${constLine('canAttachWall')}
    ${constLine('wallTopOn')}
    ${constLine('wallTopH')}
    ${fnSrc('wallTopFaceAt')}
    ${fnSrc('wallTopAt')}
    ${fnSrc('wallTopPts')}
    const curFloorH = () => 270;
    const P = { wallT: 20 };
    ${fnSrc('curtainRows')}
    ${fnSrc('curtainTransoms')}
    ${fnSrc('curtainTransomRuns')}
    ${fnSrc('cleanCurtain')}
    ${fnSrc('setWallType')}
    return { curtainRows, curtainTransoms, curtainTransomRuns, cleanCurtain, setWallType };
  `)();

  const cw = (extra = {}) => ({ a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 10, h: 400, wt: 'curtain', ...extra });

  // defaults: no intermediate transoms (backward compatible)
  assert.strictEqual(curtainRows(cw()), 1);
  assert.deepStrictEqual(curtainTransoms(cw()), []);

  // spacing-based: 400 / 100 = 4 rows -> 3 intermediate transoms at 100, 200, 300
  assert.strictEqual(curtainRows(cw({ tr: 100 })), 4);
  assert.deepStrictEqual(curtainTransoms(cw({ tr: 100 })), [100, 200, 300]);

  // count-based: trN = 2 -> 3 rows -> 2 transoms
  assert.strictEqual(curtainRows(cw({ trN: 2 })), 3);
  assert.strictEqual(curtainTransoms(cw({ trN: 2 })).length, 2);

  // trN wins over tr (including trN = 0)
  assert.strictEqual(curtainRows(cw({ tr: 100, trN: 0 })), 1);
  assert.deepStrictEqual(curtainTransoms(cw({ tr: 100, trN: 0 })), []);
  assert.strictEqual(curtainRows(cw({ tr: 100, trN: 1 })), 2);
  assert.deepStrictEqual(curtainTransoms(cw({ tr: 100, trN: 1 })), [200]);

  // clipping around a door (d=200, w=100, sill=0, h=210)
  const door = { d: 200, w: 100, sill: 0, h: 210, type: 'door' };
  assert.deepStrictEqual(curtainTransomRuns(cw({ tr: 100 }), 400, 100, [door]), [[0, 150], [250, 400]]);
  assert.deepStrictEqual(curtainTransomRuns(cw({ tr: 100 }), 400, 300, [door]), [[0, 400]]);

  // clipping around a window (d=200, w=120, sill=90, h=120)
  const win = { d: 200, w: 120, sill: 90, h: 120, type: 'window' };
  assert.deepStrictEqual(curtainTransomRuns(cw({ tr: 100 }), 400, 150, [win]), [[0, 140], [260, 400]]);
  assert.deepStrictEqual(curtainTransomRuns(cw({ tr: 100 }), 400, 50, [win]), [[0, 400]]);

  // clipping against sloped top (200 at d=0 to 400 at d=400)
  const slopedW = cw({ tr: 100, top: [[0, 200], [1, 400]] });
  assert.deepStrictEqual(curtainTransomRuns(slopedW, 400, 100, []), [[0, 400]]);
  const r300 = curtainTransomRuns(slopedW, 400, 300, []);
  assert.strictEqual(r300.length, 1);
  assert.ok(Math.abs(r300[0][0] - 210) < 0.1 && r300[0][1] === 400, `expected [210, 400], got ${JSON.stringify(r300)}`);

  // setWallType & cleanCurtain drop tr/trN when leaving curtain
  const wDrop = cw({ mul: 90, mulN: 2, tr: 120, trN: 3 });
  setWallType(wDrop, 'solid');
  assert.strictEqual(wDrop.tr, undefined);
  assert.strictEqual(wDrop.trN, undefined);

  const wClean = { wt: 'curtain', tr: 100, trN: 0 };
  cleanCurtain(wClean);
  assert.strictEqual(wClean.tr, undefined);
  assert.strictEqual(wClean.trN, undefined);

  const wClamp = { wt: 'curtain', tr: 5 };
  cleanCurtain(wClamp);
  assert.strictEqual(wClamp.tr, 20);
});

test('(#250) archPrims & archSvg emit horizontal transoms on curtain walls', () => {
  const { archPrims, archSvg } = new Function(`
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const wLen = w => dist(w.a, w.b);
    const wallLen = w => wLen(w);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const L = (tr, en) => en;
    const pal = () => ({ lt: true, bg: '#fff', wall: '#222', text: '#111', sub: '#666', halo: '#fff', glass: '#bae6fd', gMin: '#e2e8f0', stone: '#ccc', grass: '#86efac' });
    const visFloor = f => f;
    const floorH = f => f.wallH || 270;
    const floorElev = () => 0;
    const slabPolys = () => [];
    const groundP = () => ({ plinth: 0 });
    const groundFloorIdx = () => 0;
    const groundCuts = () => [];
    const terrainObj = () => null;
    const terrainZ = () => 0;
    const wallElev = w => +w.elev || 0;
    const furnElev = o => +o.elev || 0;
    const fmtLevel = z => (z / 100).toFixed(2);
    const scaleBarSpec = () => ({ len: 200, mid: '1 m', end: '2 m' });
    ${constLine('WALL_TYPES')}
    ${constLine('MUL_DEF')}
    ${constLine('LOW_WALL')}
    ${fnSrc('isLowWall')}
    ${fnSrc('isSolidWall')}
    const railStyle = () => 'bars';
    const fenceStyle = () => 'picket';
    const GATE_TYPES = new Set(['door', 'double', 'slide']);
    ${fnSrc('lowWallSolid')}
    ${fnSrc('curtainBays')}
    ${fnSrc('curtainRows')}
    ${fnSrc('curtainTransoms')}
    ${fnSrc('curtainTransomRuns')}
    ${constLine('canAttachWall')}
    ${constLine('wallTopOn')}
    ${constLine('wallTopH')}
    ${fnSrc('wallTopFaceAt')}
    ${fnSrc('wallTopAt')}
    ${fnSrc('wallTopPts')}
    ${fnSrc('lineCutIntervals')}
    ${fnSrc('subIntervals')}
    ${fnSrc('archPrims')}
    ${fnSrc('archSvg')}
    const P = {
      name: 'Transom Test',
      wallH: 400,
      floors: [{
        id: 'f1', name: 'Ground', walls: [
          { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 10, h: 400, wt: 'curtain', tr: 100, mul: 100 }
        ], ops: [
          { id: 'o1', wall: 'w1', d: 200, w: 100, h: 210, sill: 0, type: 'door', flip: 0, side: 1 }
        ], rooms: [], slabs: [], voids: [], furn: []
      }]
    };
    return { archPrims, archSvg };
  `)();

  const spec = { cut: false, O: { x: 200, y: 100 }, n: { x: 0, y: -1 } };
  const { prims } = archPrims(spec);
  const cwFace = prims.find(p => p.t === 'face' && p.curtain);
  assert.ok(cwFace, 'curtain wall face emitted');
  assert.ok(Array.isArray(cwFace.transoms) && cwFace.transoms.length === 5, `expected 5 transom segments (2+2 split by door + 1 full above), got ${cwFace.transoms && cwFace.transoms.length}`);
  const out = archSvg(spec, 'South', { mode: '2d' });
  assert.ok(out && /<path d="M[^"]*H[^"]*"/.test(out.svg), 'archSvg draws horizontal transom path');
});

test('(#250) wiring: build3D, renderProps, applyProp, expandCurved and MCP server', () => {
  assert.match(fnSrc('build3D'), /curtainTransoms\(w,\s*H\)/, 'build3D uses curtainTransoms');
  assert.match(fnSrc('build3D'), /curtainTransomRuns\(w,\s*L,\s*y,\s*ops/, 'build3D clips transoms via curtainTransomRuns');
  assert.ok(!/'tr'/.test(markerBlock(src, 'CURVED-WALL')), 'expandCurved keeps tr/trN on curved wall pieces');
  assert.ok(/k === 'wall' && p === 'tr'\) \{[^}]*delete o\.trN;/.test(src), 'applyProp handles tr and clears trN');
  assert.ok(/k === 'wall' && p === 'trN'\) \{[^}]*delete o\.tr;/.test(src), 'applyProp handles trN and clears tr');
  assert.ok(/tool\(\s*['"]add_wall['"][\s\S]*?tr:[\s\S]*?trN:/.test(mcpSrc), 'mcp/server.js add_wall exposes tr and trN');

  const { cleanMullions } = new Function(`
    const FENCE_STYLES = ['picket', 'stone', 'brick', 'iron', 'slats', 'mesh', 'hedge'];
    const RAIL_STYLES = ['bars', 'glass', 'cable', 'solid'];
    ${fnSrcOf(mcpSrc, 'cleanMullions')}
    return { cleanMullions };
  `)();
  const w1 = { wt: 'curtain' };
  cleanMullions(w1, { tr: 120 });
  assert.strictEqual(w1.tr, 120);
  assert.strictEqual(w1.trN, undefined);
  cleanMullions(w1, { trN: 3 });
  assert.strictEqual(w1.tr, undefined);
  assert.strictEqual(w1.trN, 3);
  cleanMullions(w1, { trN: 0 });
  assert.strictEqual(w1.tr, undefined);
  assert.strictEqual(w1.trN, undefined);
  cleanMullions(w1, { tr: 150 });
  w1.wt = 'solid';
  cleanMullions(w1, {});
  assert.strictEqual(w1.tr, undefined);
  assert.strictEqual(w1.trN, undefined);
});
