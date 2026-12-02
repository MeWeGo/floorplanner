/* Tests for roof openings (void type 'roof' / skylight):
   isRoofVoid, roofFaceN, roofCut, roofLocalPts, voidHoles, roomInVoid, voidDrop,
   and source wiring in app.js & mcp/server.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, markerBlock } = require('./helpers/repo');

const src = read('app.js');
const mcpSrc = read('mcp/server.js');
const fnSrc = name => fnSrcOf(src, name);

function load() {
  const pip = src.slice(src.indexOf('function pointInPoly('), src.indexOf('\n', src.indexOf('function pointInPoly(')));
  return new Function(`
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const finishKind = k => k === 'glass' ? 'glass' : null;
    const floorPitch = () => 270;
    ${fnSrc('segProj')}
    ${fnSrc('polyCentroid')}
    ${pip}
    ${fnSrc('polyInPoly')}
    ${fnSrc('isRoofVoid')}
    ${fnSrc('roomInVoid')}
    ${fnSrc('voidHoles')}
    ${fnSrc('voidDrop')}
    ${markerBlock(src, 'ROOF-PARAM')}
    ${fnSrc('roofFaceN')}
    ${fnSrc('roofCut')}
    ${fnSrc('roofLocalPts')}
    return {
      isRoofVoid, roomInVoid, voidHoles, voidDrop, pointInPoly,
      roofP, roofParamFaces, roofFaceN, roofCut, roofLocalPts
    };
  `)();
}

const rect = (x0, y0, x1, y1) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const approx = (actual, expected, tol = 1e-4, msg = '') => {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}expected ${actual} ≈ ${expected} (±${tol})`);
};

function planeDist(p, face, roofFaceN) {
  const [nx, ny, nz] = roofFaceN(face);
  const nl = Math.hypot(nx, ny, nz);
  assert.ok(nl > 1e-6, 'face normal must be non-zero');
  const p0 = face[0];
  return Math.abs((p[0] - p0[0]) * nx + (p[1] - p0[1]) * ny + (p[2] - p0[2]) * nz) / nl;
}

test('(1) roofCut on a flat roof with a 100x100 square hole in the middle', () => {
  const { roofParamFaces, roofFaceN, roofCut } = load();
  const roof = { k: 'roof', type: 'roof', roofType: 'flat', w: 600, d: 400, h: 20, th: 20, rot: 0 };
  const faces = roofParamFaces(roof);
  const hole = rect(-50, -50, 50, 50);
  const cut = roofCut(faces, [hole]);

  assert.strictEqual(cut.faces.length, faces.length, 'face count preserved');

  const horiz = [];
  const vert = [];
  for (const [f, hs] of cut.faces) {
    const [nx, ny, nz] = roofFaceN(f);
    const nl = Math.hypot(nx, ny, nz) || 1;
    if (Math.abs(nz) / nl > 0.05) horiz.push([f, hs, nz]);
    else vert.push([f, hs]);
  }

  assert.strictEqual(horiz.length, 2, 'flat roof has top and bottom faces');
  assert.strictEqual(vert.length, 4, 'flat roof has 4 vertical faces');

  for (const [f, hs] of horiz) {
    assert.strictEqual(hs.length, 1, 'top and bottom faces each get exactly one hole');
    for (const pt of hs[0]) {
      approx(planeDist(pt, f, roofFaceN), 0, 1e-4, 'hole vertex on face plane: ');
    }
  }
  for (const [, hs] of vert) {
    assert.strictEqual(hs.length, 0, 'vertical faces get no holes');
  }

  assert.ok(cut.lining.length > 0, 'lining quads exist');
  for (const q of cut.lining) {
    assert.strictEqual(q.length, 4, 'lining entry is a quad');
    const h0 = Math.abs(q[3][2] - q[0][2]);
    const h1 = Math.abs(q[2][2] - q[1][2]);
    approx(h0, 20, 1e-4, 'lining quad height 0 equals roof thickness: ');
    approx(h1, 20, 1e-4, 'lining quad height 1 equals roof thickness: ');
  }
});

test('(2) gable roof with a hole straddling the ridge: both slope top faces get a clipped hole and lining exists', () => {
  const { roofParamFaces, roofFaceN, roofCut } = load();
  const roof = { k: 'roof', type: 'roof', roofType: 'gable', w: 600, d: 400, pitch: 30, th: 20, rot: 0 };
  const faces = roofParamFaces(roof);
  const hole = rect(-50, -50, 50, 50); // straddles ridge at y = 0
  const cut = roofCut(faces, [hole]);

  const topSlopes = cut.faces.filter(([f]) => {
    const [nx, ny, nz] = roofFaceN(f);
    const nl = Math.hypot(nx, ny, nz) || 1;
    return nz / nl > 0.05;
  });

  assert.strictEqual(topSlopes.length, 2, 'gable roof has 2 top slope faces');
  for (const [f, hs] of topSlopes) {
    assert.strictEqual(hs.length, 1, 'each slope top face gets one clipped hole');
    const ys = hs[0].map(p => p[1]);
    const faceYs = f.map(p => p[1]);
    const isNorth = Math.max(...faceYs) <= 1e-4;
    if (isNorth) {
      assert.ok(ys.every(y => y <= 1e-4), 'north slope hole is clipped to y <= 0');
    } else {
      assert.ok(ys.every(y => y >= -1e-4), 'south slope hole is clipped to y >= 0');
    }
    for (const pt of hs[0]) {
      approx(planeDist(pt, f, roofFaceN), 0, 1e-4, 'clipped hole vertex on slope plane: ');
    }
  }

  assert.ok(cut.lining.length > 0, 'lining quads exist for ridge-straddling hole');
});

test('(3) a hole outside the roof produces no holes and no lining', () => {
  const { roofParamFaces, roofCut } = load();
  const roof = { k: 'roof', type: 'roof', roofType: 'flat', w: 600, d: 400, th: 20, rot: 0 };
  const faces = roofParamFaces(roof);
  const cut = roofCut(faces, [rect(1000, 1000, 1100, 1100)]);

  for (const [, hs] of cut.faces) {
    assert.strictEqual(hs.length, 0, 'no holes on any face');
  }
  assert.strictEqual(cut.lining.length, 0, 'no lining quads');
});

test('(4) roofLocalPts undoes a 90 degree rotation matching furnCorners convention', () => {
  const { roofLocalPts } = load();
  const o = { x: 250, y: 150, rot: 90 };
  const worldPt = { x: o.x + 0, y: o.y + 100 };
  const [localPt] = roofLocalPts(o, [worldPt]);

  // furnCorners convention: world = o + (x*c - y*s, x*s + y*c)
  // For rot = 90 deg (c = 0, s = 1): world = o + (-y, x) = (o.x + 0, o.y + 100) => local = (100, 0)
  approx(localPt.x, 100, 1e-6, 'local x: ');
  approx(localPt.y, 0, 1e-6, 'local y: ');

  const r = o.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const roundTrip = { x: o.x + localPt.x * c - localPt.y * s, y: o.y + localPt.x * s + localPt.y * c };
  approx(roundTrip.x, worldPt.x, 1e-6, 'roundTrip x: ');
  approx(roundTrip.y, worldPt.y, 1e-6, 'roundTrip y: ');
});

test('(5) voidHoles and roomInVoid ignore roof-type voids while stair voids still cut', () => {
  const { isRoofVoid, voidHoles, roomInVoid, voidDrop } = load();
  const slab = rect(0, 0, 600, 400);
  const roofVoid = { type: 'roof', pts: rect(100, 100, 250, 300) };
  const stairVoid = { type: 'stair', pts: rect(300, 100, 450, 300) };

  assert.strictEqual(isRoofVoid(roofVoid), true);
  assert.strictEqual(isRoofVoid(stairVoid), false);
  assert.strictEqual(isRoofVoid(null), false);

  assert.strictEqual(voidHoles([roofVoid], slab).length, 0, 'roof void does not cut floor slab');
  assert.strictEqual(voidHoles([stairVoid], slab).length, 1, 'stair void still cuts floor slab');
  assert.strictEqual(voidHoles([roofVoid, stairVoid], slab).length, 1, 'only stair void cuts when both present');

  assert.strictEqual(roomInVoid({ voids: [roofVoid] }, { pts: rect(110, 110, 240, 290) }), false, 'roomInVoid ignores roof void');
  assert.strictEqual(roomInVoid({ voids: [stairVoid] }, { pts: rect(310, 110, 440, 290) }), true, 'roomInVoid still detects stair void');

  assert.strictEqual(voidDrop({ voids: [roofVoid] }, 1, { x: 150, y: 150 }), 0, 'voidDrop ignores roof void');
});

test('(6) the roof opening type exists in app.js and the MCP server', () => {
  assert.match(src, /const VOID_TYPES\s*=\s*\{[^}]*\broof\s*:/, "app.js VOID_TYPES must have roof");
  assert.match(mcpSrc, /const VOID_TYPES\s*=\s*\[[^\]]*["\x27]roof["\x27]/, "mcp/server.js VOID_TYPES must include roof");
});
