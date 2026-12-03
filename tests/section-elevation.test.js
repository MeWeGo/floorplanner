/* Section cut (issue #30) and elevations (issue #31).
   Runs lineCutIntervals, subIntervals, sectionFrame, and archPrims cut out of
   app.js against synthetic floors, plus checks on the source. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, wallTopSrc, fnSrcOf, constLineOf } = require('./helpers/repo');

const src = read('app.js');
const html = read('index.html');

const fnSrc = name => fnSrcOf(src, name);

const constLine = name => constLineOf(src, name);

function makeEnv(floors = []) {
  return new Function('floors', `
    const P = { wallH: 270, floors };
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const visFloor = f => f; // katman süzgeci (#32): bu testlerde tüm katmanlar görünür
    const groundP = () => ({ plinth: 20 }), groundFloorIdx = () => 0; // subasman (#148): varsayılan, etek yok
    const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
    const wLen = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const slabPolys = f => {
      if (!f.walls || !f.walls.length) return [];
      const xs = f.walls.flatMap(w => [w.a.x, w.b.x]);
      const ys = f.walls.flatMap(w => [w.a.y, w.b.y]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs);
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      return [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]];
    };
    ${constLine('floorH')}
    ${constLine('floorElev')}
    ${constLine('fmtLevel')}
    ${constLine('ELEV_DIRS')}
    ${constLine('LOW_WALL')}
    ${constLine('WALL_ELEV_MAX')}
    ${src.slice(src.indexOf('function isLowWall'), src.indexOf('\n', src.indexOf('function isLowWall')))}
    ${fnSrc('lineCutIntervals')}
    ${fnSrc('subIntervals')}
    ${fnSrc('sectionFrame')}
    ${wallTopSrc(src)}
    ${fnSrc('archPrims')}
    return { P, dist, clamp, wLen, slabPolys, floorElev, fmtLevel, ELEV_DIRS, lineCutIntervals, subIntervals, sectionFrame, archPrims };
  `)(floors);
}

let n = 0;
const W = (ax, ay, bx, by, id = 'w' + n++) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 20 });

test('(1) lineCutIntervals of rectangle and concave polygon', () => {
  const { lineCutIntervals } = makeEnv();
  const rect = [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 500 }, { x: 0, y: 500 }];
  const ivs = lineCutIntervals(rect, { x: -100, y: 200 }, { x: 1, y: 0 });
  assert.deepStrictEqual(ivs, [[100, 900]]);

  const uShape = [
    { x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 500, y: 300 },
    { x: 500, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 500 }, { x: 0, y: 500 },
  ];
  const uIvs = lineCutIntervals(uShape, { x: -100, y: 200 }, { x: 1, y: 0 });
  assert.strictEqual(uIvs.length, 2);
  assert.deepStrictEqual(uIvs, [[100, 400], [600, 900]]);
});

test('(2) subIntervals subtracts sub-ranges', () => {
  const { subIntervals } = makeEnv();
  assert.deepStrictEqual(subIntervals([[0, 100]], [[40, 60]]), [[0, 40], [60, 100]]);
});

test('(3) sectionFrame normal vector direction', () => {
  const { sectionFrame } = makeEnv();
  const f1 = sectionFrame({ a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, dir: 1 });
  assert.strictEqual(Math.abs(f1.n.x), 0);
  assert.strictEqual(f1.n.x + 0, 0);
  assert.strictEqual(f1.n.y, 1);

  const f2 = sectionFrame({ a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, dir: -1 });
  assert.strictEqual(Math.abs(f2.n.x), 0);
  assert.strictEqual(f2.n.x + 0, 0);
  assert.strictEqual(f2.n.y, -1);
});

test('(4) archPrims for section through 2-floor building', () => {
  const f0 = {
    id: 'f0', name: 'Zemin Kat',
    walls: [
      W(0, 0, 800, 0, 'w1'),
      W(800, 0, 800, 500, 'w2'),
      W(800, 500, 0, 500, 'w3'),
      W(0, 500, 0, 0, 'w4'),
      W(400, 0, 400, 500, 'wmid'),
    ],
    ops: [], furn: [], rooms: [], slabs: [], voids: []
  };
  const f1 = {
    id: 'f1', name: '1. Kat',
    walls: [
      W(0, 0, 800, 0, 'w5'),
      W(800, 0, 800, 500, 'w6'),
      W(800, 500, 0, 500, 'w7'),
      W(0, 500, 0, 0, 'w8'),
    ],
    ops: [], furn: [], rooms: [], slabs: [], voids: []
  };

  const env = makeEnv([f0, f1]);
  const sec = { a: { x: -100, y: 200 }, b: { x: 900, y: 200 }, dir: 1 };
  const frm = env.sectionFrame(sec);
  const u = { x: -frm.n.y, y: frm.n.x };
  const sb = (sec.b.x - frm.O.x) * u.x + (sec.b.y - frm.O.y) * u.y;
  const spec = {
    O: sec.a,
    n: frm.n,
    cut: true,
    crop: [Math.min(0, sb), Math.max(0, sb)]
  };
  const { prims, levels } = env.archPrims(spec);

  const wallCuts = prims.filter(p => p.t === 'cut' && p.z1 > p.z0 + 100);
  const f0WallCuts = wallCuts.filter(p => p.z0 < 200);
  const f1WallCuts = wallCuts.filter(p => p.z0 >= 200);
  assert.strictEqual(f0WallCuts.length, 3, '3 crossing walls cut on floor 0');
  assert.strictEqual(f1WallCuts.length, 2, '2 crossing walls cut on floor 1');

  const slabCuts = prims.filter(p => p.t === 'cut' && Math.round(p.z1 - p.z0) === 20);
  assert.strictEqual(slabCuts.length, 2, 'cut slab bands for both floors (height 20)');
  assert.ok(slabCuts.some(p => p.z0 === -20 && p.z1 === 0), 'floor 0 slab band');
  assert.ok(slabCuts.some(p => p.z0 === 270 && p.z1 === 290), 'floor 1 slab band');

  assert.deepStrictEqual(levels.map(l => env.fmtLevel(l.z)), ['±0.00', '+2.90']);

  const facePrims = prims.filter(p => p.t === 'face');
  assert.ok(facePrims.some(p => p.depth === 300), 'far wall (y=500) drawn as face prim');
  assert.ok(!facePrims.some(p => p.depth < 0), 'near wall (y=0, behind viewer) is NOT drawn');
});

test('(5) a void polygon crossing section line splits slab band', () => {
  const f0 = {
    id: 'f0', name: 'Zemin Kat',
    walls: [
      W(0, 0, 800, 0, 'w1'),
      W(800, 0, 800, 500, 'w2'),
      W(800, 500, 0, 500, 'w3'),
      W(0, 500, 0, 0, 'w4'),
    ],
    ops: [], furn: [], rooms: [], slabs: [],
    voids: [
      { id: 'v1', pts: [{ x: 300, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 300 }, { x: 300, y: 300 }] }
    ]
  };
  const env = makeEnv([f0]);
  const sec = { a: { x: -100, y: 200 }, b: { x: 900, y: 200 }, dir: 1 };
  const frm = env.sectionFrame(sec);
  const u = { x: -frm.n.y, y: frm.n.x };
  const sb = (sec.b.x - frm.O.x) * u.x + (sec.b.y - frm.O.y) * u.y;
  const spec = {
    O: sec.a,
    n: frm.n,
    cut: true,
    crop: [Math.min(0, sb), Math.max(0, sb)]
  };
  const { prims } = env.archPrims(spec);
  const slabCuts = prims.filter(p => p.t === 'cut' && Math.round(p.z1 - p.z0) === 20);
  assert.strictEqual(slabCuts.length, 2, 'splits floor slab into two cut prims');
});

test('(6) window at section cut point turns wall cut into two bands', () => {
  const f0 = {
    id: 'f0', name: 'Zemin Kat',
    walls: [
      W(400, 0, 400, 500, 'wmid'),
    ],
    ops: [
      { id: 'op1', wall: 'wmid', d: 200, w: 120, h: 120, sill: 90, type: 'window' }
    ],
    furn: [], rooms: [], slabs: [], voids: []
  };
  const env = makeEnv([f0]);
  const sec = { a: { x: -100, y: 200 }, b: { x: 900, y: 200 }, dir: 1 };
  const frm = env.sectionFrame(sec);
  const u = { x: -frm.n.y, y: frm.n.x };
  const sb = (sec.b.x - frm.O.x) * u.x + (sec.b.y - frm.O.y) * u.y;
  const spec = {
    O: sec.a,
    n: frm.n,
    cut: true,
    crop: [Math.min(0, sb), Math.max(0, sb)]
  };
  const { prims } = env.archPrims(spec);
  const wallCuts = prims.filter(p => p.t === 'cut' && p.z1 > 20);
  assert.strictEqual(wallCuts.length, 2, 'wall cut split into two bands');
  assert.deepStrictEqual([wallCuts[0].z0, wallCuts[0].z1], [0, 90], 'below sill band');
  assert.deepStrictEqual([wallCuts[1].z0, wallCuts[1].z1], [210, 270], 'above head band');
});

test('(7) elevation spec draws walls as faces, no cut prims, window as hole', () => {
  const f0 = {
    id: 'f0', name: 'Zemin Kat',
    walls: [
      W(0, 0, 800, 0, 'w1'),
      W(800, 0, 800, 500, 'w2'),
      W(800, 500, 0, 500, 'w3'),
      W(0, 500, 0, 0, 'w4'),
    ],
    ops: [
      { id: 'win1', wall: 'w1', d: 400, w: 120, h: 120, sill: 90, type: 'window' }
    ],
    furn: [], rooms: [], slabs: [], voids: []
  };
  const env = makeEnv([f0]);
  const spec = {
    O: { x: 0, y: -1000 },
    n: env.ELEV_DIRS.north,
    cut: false,
    crop: null
  };
  const { prims } = env.archPrims(spec);
  const cutPrims = prims.filter(p => p.t === 'cut');
  assert.strictEqual(cutPrims.length, 0, 'no cut prims in elevation');
  const wallFaces = prims.filter(p => p.t === 'face' && !p.slab);
  assert.strictEqual(wallFaces.length, 4, 'every wall drawn as a face');
  const holes = wallFaces.flatMap(w => w.holes || []);
  assert.strictEqual(holes.length, 1, 'one window hole on north wall');
  assert.strictEqual(holes[0].z0, 90, 'window hole z0 equals sill');
  assert.strictEqual(holes[0].type, 'window');
});

test('(8) wiring asserts on app.js source and index.html', () => {
  // TOOLS has ['section', ..., 'Kesit', 'L', 'Section']
  assert.match(src, /\['section',\s*'[^']+',\s*'Kesit',\s*'L',\s*'Section'\]/);

  // KINDS has sections: 'section'
  assert.match(src, /KINDS\s*=\s*\{[\s\S]*?sections:\s*['"]section['"]/);

  // newFloor has sections: []
  assert.match(src, /newFloor[\s\S]*?sections:\s*\[\]/);

  // applySecClip sets T3.r.clippingPlanes
  const fnApplySecClip = fnSrc('applySecClip');
  assert.match(fnApplySecClip, /T3\.r\.clippingPlanes\s*=/);

  // build3D calls applySecClip()
  const fnBuild3D = fnSrc('build3D');
  assert.match(fnBuild3D, /applySecClip\(\)/);

  // set3DCam handles ELEV_DIRS[kind]
  const fnSet3DCam = fnSrc('set3DCam');
  assert.match(fnSet3DCam, /ELEV_DIRS\[kind\]/);

  // index.html has buttons b3dN b3dE b3dS b3dW
  for (const id of ['b3dN', 'b3dE', 'b3dS', 'b3dW']) {
    assert.ok(html.includes(`id="${id}"`) || html.includes(`id='${id}'`), `index.html must have #${id}`);
  }

  // archModal offers data-archdl svg and png
  const fnArchModal = fnSrc('archModal');
  assert.match(fnArchModal, /data-archdl=["']svg["']/);
  assert.match(fnArchModal, /data-archdl=["']png["']/);

  // build3D clears section caps before disposing the scene and applySecClip manages caps (#240)
  assert.match(fnBuild3D, /clearSecCaps\(\)/);
  assert.match(fnApplySecClip, /clearSecCaps\(\)/);
  assert.match(fnApplySecClip, /buildSecCaps\(/);
});

// ---- Issue #240: 3D solid section caps ----
function makeCapEnv(floors = [], opts = {}) {
  const { markerBlock } = require('./helpers/repo');
  const slopeBlock = markerBlock(src, 'SURF-SLOPE');
  const roofBlock = markerBlock(src, 'ROOF-PARAM');
  return new Function('floors', 'opts', `
    const P = { wallH: 270, floors };
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const visFloor = f => f;
    const groundP = () => ({ plinth: opts.plinth || 20 }), groundFloorIdx = () => 0;
    const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
    const wLen = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const pointInPoly = (pt, poly) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
        if (((yi > pt.y) !== (yj > pt.y)) && (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi)) inside = !inside;
      }
      return inside;
    };
    const polyCentroid = pts => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length });
    const segProj = (p, a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
      const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1);
      return { d: Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)), t };
    };
    const slabPolys = f => {
      if (f.noSlab || !f.walls || !f.walls.length) return [];
      const xs = f.walls.flatMap(w => [w.a.x, w.b.x]);
      const ys = f.walls.flatMap(w => [w.a.y, w.b.y]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs);
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      return [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]];
    };
    ${constLine('floorH')}
    ${constLine('floorElev')}
    ${constLine('LOW_WALL')}
    ${constLine('WALL_ELEV_MAX')}
    ${src.slice(src.indexOf('function isLowWall'), src.indexOf('\n', src.indexOf('function isLowWall')))}
    ${src.slice(src.indexOf('function isSolidWall'), src.indexOf('\n', src.indexOf('function isSolidWall')))}
    ${fnSrc('polyInPoly')}
    ${fnSrc('voidHoles')}
    ${slopeBlock}
    ${roofBlock}
    ${fnSrc('roofFaces')}
    ${fnSrc('lineCutIntervals')}
    ${fnSrc('subIntervals')}
    ${fnSrc('sectionFrame')}
    ${wallTopSrc(src)}
    ${constLine('SEC_CAP_EPS')}
    ${constLine('SEC_CAP_OFF')}
    ${fnSrc('secSliceRoof')}
    ${fnSrc('secCapPolys')}
    return { P, secCapPolys, SEC_CAP_EPS, SEC_CAP_OFF };
  `)(floors, opts);
}

const capBBox = pts => ({
  s0: Math.min(...pts.map(p => p[0])),
  s1: Math.max(...pts.map(p => p[0])),
  y0: Math.min(...pts.map(p => p[1])),
  y1: Math.max(...pts.map(p => p[1]))
});

test('(9) 3D section caps match solid wall thickness, openings (sill/header), and oblique/sloped cuts (#240)', () => {
  const f0 = {
    id: 'f0', name: 'Zemin Kat',
    walls: [
      { id: 'wPerp', a: { x: 0, y: 0 }, b: { x: 0, y: 500 }, t: 20, h: 270 },
      { id: 'wWin', a: { x: 300, y: 0 }, b: { x: 300, y: 500 }, t: 25, h: 270 },
      { id: 'wDoor', a: { x: 600, y: 0 }, b: { x: 600, y: 500 }, t: 15, h: 270 },
      { id: 'wDiag', a: { x: 750, y: 0 }, b: { x: 1150, y: 400 }, t: 20, h: 270 },
      { id: 'wSlope', a: { x: 1300, y: 0 }, b: { x: 1300, y: 400 }, t: 20, h: 320, top: [[0, 200], [1, 320]] }
    ],
    ops: [
      { id: 'opWin', wall: 'wWin', d: 200, w: 120, h: 120, sill: 90, type: 'window' },
      { id: 'opDoor', wall: 'wDoor', d: 200, w: 90, h: 210, sill: 0, type: 'door' }
    ],
    furn: [], rooms: [], slabs: [], voids: []
  };
  const { secCapPolys } = makeCapEnv([f0]);
  const sec = { a: { x: -100, y: 200 }, b: { x: 1500, y: 200 }, dir: 1 };
  const { caps } = secCapPolys(sec);

  // Perpendicular wall: width = 20, height = [0, 270]
  const perp = caps.filter(c => c.id === 'wPerp');
  assert.strictEqual(perp.length, 1);
  const pb = capBBox(perp[0].pts);
  assert.ok(Math.abs((pb.s1 - pb.s0) - 20) < 0.05, 'perpendicular wall cap width equals w.t (20 cm)');
  assert.deepStrictEqual([pb.y0, pb.y1], [0, 270]);

  // Window wall: 2 caps (sill [0, 90] and header [210, 270]), both width 25 cm
  const winCaps = caps.filter(c => c.id === 'wWin').map(c => capBBox(c.pts)).sort((a, b) => a.y0 - b.y0);
  assert.strictEqual(winCaps.length, 2, 'window splits wall cap into sill and header');
  assert.deepStrictEqual([winCaps[0].y0, winCaps[0].y1], [0, 90]);
  assert.deepStrictEqual([winCaps[1].y0, winCaps[1].y1], [210, 270]);
  assert.ok(Math.abs((winCaps[0].s1 - winCaps[0].s0) - 25) < 0.05);
  assert.ok(Math.abs((winCaps[1].s1 - winCaps[1].s0) - 25) < 0.05);

  // Door wall: 1 header cap [210, 270], width 15 cm, doorway [0, 210] open
  const doorCaps = caps.filter(c => c.id === 'wDoor').map(c => capBBox(c.pts));
  assert.strictEqual(doorCaps.length, 1, 'door produces header cap only');
  assert.deepStrictEqual([doorCaps[0].y0, doorCaps[0].y1], [210, 270]);
  assert.ok(Math.abs((doorCaps[0].s1 - doorCaps[0].s0) - 15) < 0.05);

  // 45-degree diagonal wall: cut width = t * sqrt(2)
  const diag = caps.filter(c => c.id === 'wDiag');
  assert.strictEqual(diag.length, 1);
  const db = capBBox(diag[0].pts);
  assert.ok(Math.abs((db.s1 - db.s0) - 20 * Math.SQRT2) < 0.1, '45-deg wall cap width equals t * sqrt(2)');

  // Sloped top wall: at y = 200 (midpoint of [0, 400]), top height = 260
  const slope = caps.filter(c => c.id === 'wSlope');
  assert.strictEqual(slope.length, 1);
  const sb = capBBox(slope[0].pts);
  assert.ok(Math.abs(sb.y1 - 260) < 0.5, 'sloped wall cap top matches interpolated height 260 cm');
});

test('(10) 3D section caps cover floor slabs, voids, offset/sloped free slabs, columns, and gable roofs (#240)', () => {
  const f0 = {
    id: 'f0', name: 'Zemin Kat',
    walls: [W(0, 0, 800, 0, 'w1'), W(800, 0, 800, 500, 'w2'), W(800, 500, 0, 500, 'w3'), W(0, 500, 0, 0, 'w4')],
    ops: [],
    rooms: [],
    slabs: [
      { id: 'sFlat', pts: [{ x: 850, y: 100 }, { x: 1050, y: 100 }, { x: 1050, y: 300 }, { x: 850, y: 300 }], t: 30, off: 50, floor: 'concrete' },
      {
        id: 'sSlope', pts: [{ x: 1100, y: 100 }, { x: 1500, y: 100 }, { x: 1500, y: 300 }, { x: 1100, y: 300 }], t: 25, off: 0, floor: 'concrete',
        hp: [{ x: 1100, y: 100, z: 0 }, { x: 1500, y: 100, z: 40 }, { x: 1500, y: 300, z: 40 }, { x: 1100, y: 300, z: 0 }]
      }
    ],
    voids: [
      { id: 'v1', type: 'stair', pts: [{ x: 300, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 300 }, { x: 300, y: 300 }] }
    ],
    furn: [
      { id: 'cSq', type: 'colSq', k: 'rect', x: 150, y: 200, w: 40, d: 40, h: 270, rot: 0 },
      { id: 'cRd', type: 'column', k: 'round', x: 650, y: 200, w: 40, d: 40, h: 270, rot: 0 },
      { id: 'rf1', type: 'roof', k: 'roof', x: 400, y: 250, w: 800, d: 500, h: 150, rot: 0, elev: 270, roofType: 'gable', pitch: 30, over: 0, th: 20, ridge: 'y', off: 0, mat: 'tile' }
    ]
  };
  const { secCapPolys } = makeCapEnv([f0]);
  const sec = { a: { x: -100, y: 200 }, b: { x: 1600, y: 200 }, dir: 1 };
  const { caps } = secCapPolys(sec);

  // Floor slab split into 2 pieces by void v1, height [-20, 0]
  const floorSlabs = caps.filter(c => c.layer === 'slab');
  assert.strictEqual(floorSlabs.length, 2, 'void splits floor slab cap into 2 segments');
  for (const sc of floorSlabs) {
    const b = capBBox(sc.pts);
    assert.deepStrictEqual([b.y0, b.y1], [-20, 0]);
  }

  // Offset flat free slab: thickness 30 cm at off=50 (+0.2 z-fight lift)
  const flatFree = caps.filter(c => c.id === 'sFlat');
  assert.strictEqual(flatFree.length, 1);
  const fb = capBBox(flatFree[0].pts);
  assert.ok(Math.abs((fb.s1 - fb.s0) - 200) < 0.1, 'flat free slab cap spans full 200 cm width');
  assert.ok(Math.abs((fb.y1 - fb.y0) - 30) < 0.05, 'flat free slab cap height equals s.t (30 cm)');
  assert.ok(Math.abs(fb.y1 - 50.2) < 0.05);

  // Sloped free slab: thickness 25 cm along every vertical slice, top rises from ~0 to ~40
  const slopedFree = caps.filter(c => c.id === 'sSlope');
  assert.ok(slopedFree.length >= 1, 'sloped free slab generates cap polygon(s)');
  const allYTop = slopedFree.flatMap(c => [c.pts[2][1], c.pts[3][1]]);
  const allThick = slopedFree.flatMap(c => [c.pts[3][1] - c.pts[0][1], c.pts[2][1] - c.pts[1][1]]);
  for (const th of allThick) assert.ok(Math.abs(th - 25) < 0.05, 'sloped slab vertical thickness equals 25 cm');
  assert.ok(Math.max(...allYTop) - Math.min(...allYTop) > 35, 'sloped slab cap follows the 40 cm slope');

  // Columns capped
  assert.ok(caps.some(c => c.id === 'cSq' && c.kind === 'col'), 'square column capped');
  assert.ok(caps.some(c => c.id === 'cRd' && c.kind === 'col'), 'round column capped');

  // Gable roof capped as closed polygon(s)
  const roofCaps = caps.filter(c => c.id === 'rf1' && c.kind === 'roof');
  assert.ok(roofCaps.length >= 1, 'gable roof generates closed cap polygon');
  assert.ok(roofCaps.some(c => c.pts.length >= 4), 'roof cap has >= 4 vertices');
});

test('(11) applySecClip creates, updates on theme/flip, and disposes section caps cleanly when turned off (#240)', () => {
  const env = new Function(`
    let light = false, disposedGeos = 0, disposedMats = 0, reqCount = 0;
    const isLight = () => light;
    const req3D = () => { reqCount++; };
    const markScene3D = () => {};
    const applyLive3D = () => {};
    class Vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
    class Vec2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } }
    class Plane { constructor(normal, constant) { this.normal = normal; this.constant = constant; } }
    class BufferAttribute { constructor(arr, itemSize) { this.array = arr; this.itemSize = itemSize; } }
    class BufferGeometry {
      constructor() { this.attrs = {}; this.disposed = false; }
      setAttribute(k, v) { this.attrs[k] = v; }
      dispose() { if (!this.disposed) { this.disposed = true; disposedGeos++; } }
    }
    class Mat {
      constructor(o) { Object.assign(this, o); this.disposed = false; }
      dispose() { if (!this.disposed) { this.disposed = true; disposedMats++; } }
    }
    class Obj {
      constructor() { this.children = []; this.userData = {}; this.parent = null; }
      add(c) { c.parent = this; this.children.push(c); }
      remove(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parent = null; } }
      traverse(fn) { fn(this); for (const c of this.children) c.traverse(fn); }
    }
    class Mesh extends Obj { constructor(g, m) { super(); this.isMesh = true; this.geometry = g; this.material = m; } }
    class LineSegments extends Obj { constructor(g, m) { super(); this.isLineSegments = true; this.geometry = g; this.material = m; } }
    const THREE = {
      Vector3: Vec3, Vector2: Vec2, Plane, BufferGeometry, Float32BufferAttribute: BufferAttribute, BufferAttribute,
      MeshLambertMaterial: Mat, LineBasicMaterial: Mat, Group: Obj, Mesh, LineSegments, FrontSide: 0,
      ShapeUtils: { triangulateShape: pts => pts.slice(2).map((_, i) => [0, i + 1, i + 2]) }
    };
    const sec = { id: 's1', name: 'A', a: { x: -100, y: 200 }, b: { x: 900, y: 200 }, dir: 1 };
    const P = { wallH: 270, floors: [{ id: 'f0', name: 'F0', walls: [{ id: 'w1', a: { x: 0, y: 0 }, b: { x: 0, y: 500 }, t: 20, h: 270 }], ops: [], rooms: [], slabs: [], voids: [], furn: [], sections: [sec] }] };
    const ui = { secCut: 's1', live3d: false };
    const T3 = { r: { clippingPlanes: [] }, scene: new Obj(), secCaps: null };
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
    const wLen = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const visFloor = f => f;
    const slabPolys = () => [[{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 500 }, { x: 0, y: 500 }]];
    const findAnyFloor = id => id === 's1' ? { kind: 'section', o: sec, floorIdx: 0 } : null;
    ${constLine('floorH')}
    ${constLine('floorElev')}
    ${constLine('LOW_WALL')}
    ${constLine('WALL_ELEV_MAX')}
    ${src.slice(src.indexOf('function isLowWall'), src.indexOf('\n', src.indexOf('function isLowWall')))}
    ${src.slice(src.indexOf('function isSolidWall'), src.indexOf('\n', src.indexOf('function isSolidWall')))}
    ${fnSrc('lineCutIntervals')}
    ${fnSrc('subIntervals')}
    ${fnSrc('sectionFrame')}
    ${constLine('SEC_CAP_EPS')}
    ${constLine('SEC_CAP_OFF')}
    ${fnSrc('secSliceRoof')}
    ${fnSrc('secCapPolys')}
    ${fnSrc('clearSecCaps')}
    ${fnSrc('buildSecCaps')}
    ${fnSrc('applySecClip')}
    return {
      T3, ui, sec, applySecClip, clearSecCaps,
      setLight: v => { light = v; },
      stats: () => ({ disposedGeos, disposedMats, reqCount, sceneKids: T3.scene.children.length })
    };
  `)();

  // 1. Activate clip in dark theme
  env.applySecClip();
  assert.strictEqual(env.T3.r.clippingPlanes.length, 1);
  assert.ok(env.T3.secCaps, 'T3.secCaps created');
  assert.strictEqual(env.T3.scene.children.length, 1);
  const darkMeshes = env.T3.secCaps.children.filter(c => c.isMesh);
  assert.ok(darkMeshes.length >= 2, 'wall and slab cap meshes created');
  for (const m of darkMeshes) {
    assert.strictEqual(m.userData.fpDecal, true, 'cap marked fpDecal so realLook/render3DHQ preserve it');
    assert.strictEqual(m.userData.secCap, true);
    assert.strictEqual(m.castShadow, false);
  }
  const darkWallCol = darkMeshes.find(m => m.userData.secCapKind === 'wall').material.color;
  const darkCapChildren = env.T3.secCaps.children.length;

  // 2. Switch to light theme and re-apply: old geometries & materials disposed, color updates
  env.setLight(true);
  env.applySecClip();
  assert.strictEqual(env.T3.scene.children.length, 1, 'no duplicate secCaps left in scene');
  const sAfterTheme = env.stats();
  assert.strictEqual(sAfterTheme.disposedGeos, darkCapChildren, 'previous cap geometries disposed');
  assert.strictEqual(sAfterTheme.disposedMats, darkCapChildren, 'previous cap materials disposed');
  const lightWallCol = env.T3.secCaps.children.find(m => m.userData.secCapKind === 'wall').material.color;
  assert.notStrictEqual(lightWallCol, darkWallCol, 'cap color adapts to light theme');

  // 3. Turn clip off: T3.secCaps cleared and disposed, clippingPlanes emptied
  env.ui.secCut = null;
  env.applySecClip();
  assert.strictEqual(env.T3.r.clippingPlanes.length, 0);
  assert.strictEqual(env.T3.secCaps, null);
  assert.strictEqual(env.T3.scene.children.length, 0, 'zero leftover meshes in scene');
  const sAfterOff = env.stats();
  assert.strictEqual(sAfterOff.disposedGeos, darkCapChildren * 2, 'all cap geometries disposed on clip off');
  assert.strictEqual(sAfterOff.disposedMats, darkCapChildren * 2, 'all cap materials disposed on clip off');
});
