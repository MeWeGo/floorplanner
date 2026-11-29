/* Garden gates on fence & railing walls: GATE_PRESET, opType, mkOp, isGate,
   gateKind, gateCol, gateInset, gates3D, gateLeaf3D, and MCP tools.
   Zero-dependency test cutting real functions out of app.js and mcp/server.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf, matchBracket, mcpClient } = require('./helpers/repo');

const src = read('app.js').replace(/\r\n/g, '\n');
const mcpSrc = read('mcp/server.js').replace(/\r\n/g, '\n');

const blockOf = (s, decl, openCh = '{') => {
  const i = s.indexOf(decl);
  assert.ok(i >= 0, decl + ' missing');
  const open = s.indexOf(openCh, i);
  const close = matchBracket(s, open);
  return s.slice(i, close + 2); // include `};` / `];`
};

class FakeGroup {
  constructor() {
    this.children = [];
    this.userData = {};
    this.position = {
      x: 0, y: 0, z: 0,
      set: (x, y, z) => { this.position.x = x; this.position.y = y; this.position.z = z; },
    };
    this.rotation = { x: 0, y: 0, z: 0 };
  }
  add(c) { this.children.push(c); }
}

const FakeTHREE = { Group: FakeGroup };

const H = new Function('THREE', `
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let _uid = 0;
  const uid = () => 'op' + String(++_uid).padStart(5, '0');
  const wallArc = () => null;
  const sf = (_k, c) => c;
  ${constLineOf(src, 'wallLen')}
  ${blockOf(src, 'const OPENINGS =', '[')}
  ${constLineOf(src, 'OPDEF')}
  ${constLineOf(src, 'WALL_TYPES')}
  ${constLineOf(src, 'LOW_WALL')}
  ${fnSrcOf(src, 'isLowWall')}
  ${constLineOf(src, 'RAIL_STYLES')}
  ${fnSrcOf(src, 'railStyle')}
  ${constLineOf(src, 'FENCE_STYLES')}
  ${blockOf(src, 'const FENCE_SPEC =')}
  ${fnSrcOf(src, 'fenceStyle')}
  ${constLineOf(src, 'GATE_TYPES')}
  ${constLineOf(src, 'GATE_STYLES')}
  ${constLineOf(src, 'GATE_STYLE_KIND')}
  ${constLineOf(src, 'GATE_STYLE_COL')}
  ${constLineOf(src, 'gateStyle')}
  ${constLineOf(src, 'isGate')}
  ${fnSrcOf(src, 'gateKind')}
  ${fnSrcOf(src, 'gateCol')}
  ${fnSrcOf(src, 'gateInset')}
  ${constLineOf(src, 'fencePs')}
  ${fnSrcOf(src, 'lowWallSolid')}
  ${fnSrcOf(src, 'arcPiecePos')}
  ${fnSrcOf(src, 'lowWallPosts')}
  ${constLineOf(src, 'GATE_PRESET')}
  ${fnSrcOf(src, 'opType')}
  ${fnSrcOf(src, 'mkOp')}
  ${fnSrcOf(src, 'lowBars3D')}
  ${fnSrcOf(src, 'gates3D')}
  ${fnSrcOf(src, 'gateLeaf3D')}
  return {
    OPENINGS, OPDEF, GATE_PRESET, GATE_TYPES,
    opType, mkOp, isGate, gateKind, gateCol, gateInset,
    gates3D, gateLeaf3D,
  };
`)(FakeTHREE);

const MCP_OPENINGS = new Function(`
  ${blockOf(mcpSrc, 'const OPENINGS =', '[')}
  return OPENINGS;
`)();

test('(1) opType maps gate presets and OPENINGS in app.js and mcp/server.js contain all three gate ids', () => {
  assert.strictEqual(H.opType('gate'), 'door');
  assert.strictEqual(H.opType('gate2'), 'double');
  assert.strictEqual(H.opType('gateslide'), 'slide');

  assert.strictEqual(H.opType('door'), 'door');
  assert.strictEqual(H.opType('double'), 'double');
  assert.strictEqual(H.opType('slide'), 'slide');
  assert.strictEqual(H.opType('arch'), 'arch');
  assert.strictEqual(H.opType('window'), 'window');
  assert.strictEqual(H.opType('window2'), 'window');
  assert.strictEqual(H.opType('wsmall'), 'window');

  const appIds = new Set(H.OPENINGS.map(o => o.id));
  const mcpIds = new Set(MCP_OPENINGS.map(o => o.id));
  for (const id of ['gate', 'gate2', 'gateslide']) {
    assert.ok(appIds.has(id), `app.js OPENINGS must include ${id}`);
    assert.ok(mcpIds.has(id), `mcp/server.js OPENINGS must include ${id}`);
  }
});

test('(2) mkOp on fence wall sets h to wall height and sill 0 for doors/gates, keeps window sill and solid wall height', () => {
  const fence = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 600, y: 0 }, wt: 'fence', h: 110, t: 8 };
  const doorOnFence = H.mkOp(H.OPDEF.door, fence, 200);
  assert.strictEqual(doorOnFence.type, 'door');
  assert.strictEqual(doorOnFence.h, 110);
  assert.strictEqual(doorOnFence.sill, 0);

  const gateOnFence = H.mkOp(H.OPDEF.gate, fence, 300);
  assert.strictEqual(gateOnFence.type, 'door');
  assert.strictEqual(gateOnFence.h, 110);
  assert.strictEqual(gateOnFence.sill, 0);

  const winOnFence = H.mkOp(H.OPDEF.window, fence, 450);
  assert.strictEqual(winOnFence.type, 'window');
  assert.strictEqual(winOnFence.sill, H.OPDEF.window.sill);
  assert.strictEqual(winOnFence.h, H.OPDEF.window.h);

  const solid = { id: 'w2', a: { x: 0, y: 200 }, b: { x: 600, y: 200 }, wt: 'solid', h: 270, t: 20 };
  const doorOnSolid = H.mkOp(H.OPDEF.door, solid, 200);
  assert.strictEqual(doorOnSolid.h, H.OPDEF.door.h);
  assert.strictEqual(doorOnSolid.sill, H.OPDEF.door.sill);

  const gateOnSolid = H.mkOp(H.OPDEF.gate, solid, 350);
  assert.strictEqual(gateOnSolid.h, H.OPDEF.gate.h);
  assert.strictEqual(gateOnSolid.sill, H.OPDEF.gate.sill);
});

test('(3) isGate is true for door/double/slide on fence and railing, false for arch, window, and solid walls', () => {
  const fence = { wt: 'fence' };
  const railing = { wt: 'railing' };
  const solid = { wt: 'solid' };

  for (const type of ['door', 'double', 'slide']) {
    assert.strictEqual(H.isGate({ type }, fence), true, `${type} on fence`);
    assert.strictEqual(H.isGate({ type }, railing), true, `${type} on railing`);
    assert.strictEqual(H.isGate({ type }, solid), false, `${type} on solid`);
  }
  for (const type of ['arch', 'window']) {
    assert.strictEqual(H.isGate({ type }, fence), false, `${type} on fence`);
    assert.strictEqual(H.isGate({ type }, railing), false, `${type} on railing`);
    assert.strictEqual(H.isGate({ type }, solid), false, `${type} on solid`);
  }
});

test('(4) gateKind maps each fence style and railing style', () => {
  assert.strictEqual(H.gateKind({ wt: 'fence', fs: 'picket' }), 'boards');
  assert.strictEqual(H.gateKind({ wt: 'fence' }), 'boards');
  assert.strictEqual(H.gateKind({ wt: 'fence', fs: 'iron' }), 'bars');
  assert.strictEqual(H.gateKind({ wt: 'fence', fs: 'slats' }), 'slats');
  assert.strictEqual(H.gateKind({ wt: 'fence', fs: 'mesh' }), 'mesh');
  assert.strictEqual(H.gateKind({ wt: 'fence', fs: 'stone' }), 'boards');
  assert.strictEqual(H.gateKind({ wt: 'fence', fs: 'hedge' }), 'boards');

  for (const rs of ['bars', 'glass', 'cable', 'solid']) {
    assert.strictEqual(H.gateKind({ wt: 'railing', rs }), rs);
  }
});

test('(5) gateCol: op.color wins, iron is #2b2d31, picket uses w.color when set', () => {
  const ironFence = { wt: 'fence', fs: 'iron', color: '#ff0000' };
  assert.strictEqual(H.gateCol({ color: '#123456' }, ironFence), '#123456');
  assert.strictEqual(H.gateCol({}, ironFence), '#2b2d31');

  const picketColored = { wt: 'fence', color: '#654321' };
  assert.strictEqual(H.gateCol({}, picketColored), '#654321');
  assert.strictEqual(H.gateCol({ color: '#abcdef' }, picketColored), '#abcdef');
  assert.strictEqual(H.gateCol({}, { wt: 'fence' }, true), '#a47148');
});

test('(6) gates3D builds one group per gate op, rotates open doors, and slides open gates by span', () => {
  const w = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, wt: 'fence', h: 110, t: 8 };
  const L = 1000, Hh = 110;
  const boxCalls = [];
  const box = (...args) => boxCalls.push(args);

  // One gate (door open=1), one arch, one window -> only the door creates a group
  const g1 = new FakeGroup();
  const ops1 = [
    { id: 'opDoor', wall: 'w1', d: 200, w: 100, h: 110, sill: 0, type: 'door', flip: 0, side: 1, open: 1 },
    { id: 'opArch', wall: 'w1', d: 500, w: 120, h: 110, sill: 0, type: 'arch', flip: 0, side: 1, open: 0 },
    { id: 'opWin', wall: 'w1', d: 800, w: 120, h: 80, sill: 20, type: 'window', flip: 0, side: 1, open: 0 },
  ];
  H.gates3D(g1, w, L, Hh, ops1, box, true, true, null, null, 0);
  assert.strictEqual(g1.children.length, 1);
  assert.strictEqual(g1.children[0].userData.opId, 'opDoor');
  assert.strictEqual(g1.children[0].children[0].rotation.y, -Math.PI / 2);
  assert.ok(boxCalls.length > 0, 'gateLeaf3D should emit box geometry');

  // Closed door has leaf rotation.y === 0; side=-1 open=1 has +PI/2
  const g2 = new FakeGroup();
  const ops2 = [
    { id: 'opClosed', wall: 'w1', d: 200, w: 100, h: 110, sill: 0, type: 'door', flip: 0, side: 1, open: 0 },
    { id: 'opSideNeg', wall: 'w1', d: 500, w: 100, h: 110, sill: 0, type: 'door', flip: 0, side: -1, open: 1 },
  ];
  H.gates3D(g2, w, L, Hh, ops2, box, false, true, null, null, 0);
  assert.strictEqual(g2.children.length, 2);
  assert.strictEqual(g2.children[0].children[0].rotation.y, 0);
  assert.strictEqual(g2.children[1].children[0].rotation.y, Math.PI / 2);

  // Sliding gate: open moves leaf by span toward a-end (flip 0) and b-end (flip 1)
  const slideClosedOp = { id: 'opSlide0', wall: 'w1', d: 500, w: 300, h: 110, sill: 0, type: 'slide', flip: 0, side: 1, open: 0 };
  const slideOpenAOp = { ...slideClosedOp, id: 'opSlideA', open: 1, flip: 0 };
  const slideOpenBOp = { ...slideClosedOp, id: 'opSlideB', open: 1, flip: 1 };

  const ins = H.gateInset(w, L, [slideClosedOp]);
  const span = 300 - 2 * ins;

  const gsClosed = new FakeGroup();
  H.gates3D(gsClosed, w, L, Hh, [slideClosedOp], box, true, true, null, null, 0);
  const xClosed = gsClosed.children[0].children[0].position.x;

  const gsOpenA = new FakeGroup();
  H.gates3D(gsOpenA, w, L, Hh, [slideOpenAOp], box, true, true, null, null, 0);
  const xOpenA = gsOpenA.children[0].children[0].position.x;

  const gsOpenB = new FakeGroup();
  H.gates3D(gsOpenB, w, L, Hh, [slideOpenBOp], box, true, true, null, null, 0);
  const xOpenB = gsOpenB.children[0].children[0].position.x;

  assert.strictEqual(xOpenA - xClosed, -span);
  assert.strictEqual(xOpenB - xClosed, span);
});

test('(7) MCP over stdio: add_wall (fence) + add_opening (gate) sets type door, h = wall height, sill 0', async t => {
  const c = mcpClient();
  t.after(() => c.stop());

  await c.call('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'fence-gates-test', version: '1' },
  });

  const np = await c.tool('new_project', { name: 'Fence Gates Test' });
  assert.notStrictEqual(np.err, true);

  const rw = await c.tool('add_wall', { x1: 0, y1: 0, x2: 400, y2: 0, wt: 'fence', fs: 'stone' });
  assert.notStrictEqual(rw.err, true);
  const wallId = /Added wall ([a-z0-9]{7})/.exec(rw.text)[1];

  const ro = await c.tool('add_opening', { wallId, opening: 'gate' });
  assert.notStrictEqual(ro.err, true);

  const proj = JSON.parse((await c.tool('get_project', {})).text);
  const wall = proj.floors[0].walls.find(x => x.id === wallId);
  const op = proj.floors[0].ops.find(x => x.wall === wallId);
  assert.ok(wall, 'fence wall must exist');
  assert.ok(op, 'gate opening must exist');
  assert.strictEqual(op.type, 'door');
  assert.strictEqual(op.h, wall.h);
  assert.strictEqual(op.sill, 0);
});

const { markerBlock, makeRng } = require('./helpers/repo');

const G = new Function(`
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wallArc = () => null;
  ${constLineOf(src, 'wallLen')}
  ${constLineOf(src, 'LOW_WALL')}
  ${constLineOf(src, 'RAIL_STYLES')}
  ${fnSrcOf(src, 'railStyle')}
  ${constLineOf(src, 'FENCE_STYLES')}
  ${blockOf(src, 'const FENCE_SPEC =')}
  ${fnSrcOf(src, 'fenceStyle')}
  ${constLineOf(src, 'fencePs')}
  ${fnSrcOf(src, 'lowWallSolid')}
  ${fnSrcOf(src, 'arcPiecePos')}
  ${fnSrcOf(src, 'lowWallPosts')}
  ${fnSrcOf(src, 'gateInset')}
  ${fnSrcOf(src, 'gateSlideFlip')}
  ${fnSrcOf(src, 'gateLeaves')}
  ${fnSrcOf(src, 'gatePlanQuads')}
  return { gateInset, gateSlideFlip, gateLeaves, gatePlanQuads };
`)();

const DXF = new Function(
  markerBlock(src, 'DXF-EXPORT') + '\nreturn { dxfFromPlan };'
)();

const IFC = new Function(
  markerBlock(src, 'IFC-EXPORT') + '\n' + markerBlock(src, 'IFC-IMPORT') +
  '\nreturn { ifcFromExchange, ifcToProject };'
)();

const REVIT_FT = new Function(
  constLineOf(src, 'REVIT_FT') + '\nreturn REVIT_FT;'
)();

function dxfEntities(text) {
  const l = text.split(/\r?\n/), pairs = [];
  for (let i = 0; i + 1 < l.length; i += 2) pairs.push([+l[i].trim(), l[i + 1]]);
  const out = [];
  let i = pairs.findIndex((q, k) => q[0] === 2 && q[1] === 'ENTITIES' && pairs[k - 1][1] === 'SECTION');
  let cur = null;
  for (i++; i < pairs.length; i++) {
    const [c, val] = pairs[i];
    if (c === 0) { if (val === 'ENDSEC') break; cur = { type: val, codes: new Map() }; out.push(cur); continue; }
    if (!cur.codes.has(c)) cur.codes.set(c, []);
    cur.codes.get(c).push(val);
  }
  return out;
}
const dxfVal = (e, c, i = 0) => (e.codes.get(c) || [])[i];

test('(8) gateSlideFlip chooses the longer clear fence run and defaults to 0 on ties', () => {
  assert.strictEqual(G.gateSlideFlip(900, 300, 400, []), 1);
  assert.strictEqual(G.gateSlideFlip(900, 600, 400, []), 0);
  assert.strictEqual(G.gateSlideFlip(900, 450, 300, [{ d: 750, w: 200 }]), 0);
  assert.strictEqual(G.gateSlideFlip(900, 450, 300, []), 0);
});

test('(9) gateLeaves computes closed, double, open hinged 4 cm edge, and shifted slide leaves', () => {
  const w = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 600, y: 0 }, wt: 'fence', fs: 'picket', t: 8, h: 110 };
  const L = 600;
  const base = { id: 'o1', wall: 'w1', d: 300, w: 120, h: 110, sill: 0, type: 'door', flip: 0, side: 1, open: 0 };
  const ops = [base];
  const ins = G.gateInset(w, L, ops);
  const s = base.d - base.w / 2 + ins;
  const e = base.d + base.w / 2 - ins;
  const sp = e - s;

  assert.deepStrictEqual(G.gateLeaves(w, L, ops, base), [{ a: s, b: e }]);
  assert.deepStrictEqual(G.gateLeaves(w, L, ops, { ...base, type: 'double' }), [
    { a: s, b: s + sp / 2 },
    { a: s + sp / 2, b: e },
  ]);
  assert.deepStrictEqual(G.gateLeaves(w, L, ops, { ...base, open: 1, flip: 0 }), [
    { a: s, b: s + 4, edge: true },
  ]);
  assert.deepStrictEqual(G.gateLeaves(w, L, ops, { ...base, open: 1, flip: 1 }), [
    { a: e - 4, b: e, edge: true },
  ]);
  assert.deepStrictEqual(G.gateLeaves(w, L, ops, { ...base, type: 'slide', open: 1, flip: 0 }), [
    { a: s - sp, b: e - sp, side: true },
  ]);
  assert.deepStrictEqual(G.gateLeaves(w, L, ops, { ...base, type: 'slide', open: 1, flip: 1 }), [
    { a: s + sp, b: e + sp, side: true },
  ]);
});

test('(10) gatePlanQuads produces 4 cm centreline quad when closed and normal-aligned quad when open', () => {
  const w = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 600, y: 0 }, wt: 'fence', fs: 'picket', t: 8, h: 110 };
  const L = 600;
  const base = { id: 'o1', wall: 'w1', d: 300, w: 120, h: 110, sill: 0, type: 'door', flip: 0, side: 1, open: 0 };
  const ops = [base];
  const ins = G.gateInset(w, L, ops);
  const s = base.d - base.w / 2 + ins;
  const e = base.d + base.w / 2 - ins;
  const sp = e - s;

  const closed = G.gatePlanQuads(w, L, ops, base);
  assert.strictEqual(closed.length, 1);
  assert.strictEqual(closed[0].length, 4);
  const cxs = closed[0].map(p => p.x), cys = closed[0].map(p => p.y);
  assert.strictEqual(Math.min(...cxs), s);
  assert.strictEqual(Math.max(...cxs), e);
  assert.strictEqual(Math.min(...cys), -2);
  assert.strictEqual(Math.max(...cys), 2);

  const openPos = G.gatePlanQuads(w, L, ops, { ...base, open: 1, side: 1 });
  assert.strictEqual(openPos.length, 1);
  const opxs = openPos[0].map(p => p.x), opys = openPos[0].map(p => p.y);
  assert.strictEqual(Math.min(...opxs), s);
  assert.strictEqual(Math.max(...opxs), s + 4);
  assert.strictEqual(Math.min(...opys), 0);
  assert.strictEqual(Math.max(...opys), sp);

  const openNeg = G.gatePlanQuads(w, L, ops, { ...base, open: 1, side: -1 });
  assert.strictEqual(openNeg.length, 1);
  const onxs = openNeg[0].map(p => p.x), onys = openNeg[0].map(p => p.y);
  assert.strictEqual(Math.min(...onxs), s);
  assert.strictEqual(Math.max(...onxs), s + 4);
  assert.strictEqual(Math.min(...onys), -sp);
  assert.strictEqual(Math.max(...onys), 0);
});

test('(11) DXF: fence splits into runs on A-RAIL, gate draws swing on A-DOOR, arch emits nothing on A-DOOR, slide gate writes one closed LWPOLYLINE', () => {
  const fence = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 600, y: 0 }, t: 8, h: 110, wt: 'fence' };
  const f1 = {
    id: 'f1', name: 'F1',
    walls: [fence],
    ops: [
      { id: 'g1', wall: 'w1', d: 300, w: 100, h: 110, sill: 0, type: 'door', flip: 0, side: 1 },
      { id: 'a1', wall: 'w1', d: 500, w: 60, h: 110, sill: 0, type: 'arch', flip: 0, side: 1 },
    ],
  };
  const es1 = dxfEntities(DXF.dxfFromPlan({ name: 'T' }, [f1]).text);
  const on1 = (t, ly) => es1.filter(e => e.type === t && dxfVal(e, 8) === ly);

  const rails = on1('LWPOLYLINE', 'A-RAIL');
  assert.strictEqual(rails.length, 3, 'fence split by gate and arch into 3 runs');
  for (const r of rails) assert.strictEqual(dxfVal(r, 70), '1', 'each fence run is closed');
  assert.strictEqual(on1('ARC', 'A-DOOR').length, 1, 'gate emits swing arc on A-DOOR');
  assert.strictEqual(on1('LINE', 'A-DOOR').length, 1, 'only gate leaf line on A-DOOR, nothing for arch');
  assert.strictEqual(on1('LWPOLYLINE', 'A-DOOR').length, 0);

  const f2 = {
    id: 'f2', name: 'F2',
    walls: [fence],
    ops: [
      { id: 's1', wall: 'w1', d: 300, w: 200, h: 110, sill: 0, type: 'slide', flip: 0, side: 1, open: 0 },
    ],
  };
  const es2 = dxfEntities(DXF.dxfFromPlan({ name: 'T' }, [f2]).text);
  const slidePolys = es2.filter(e => e.type === 'LWPOLYLINE' && dxfVal(e, 8) === 'A-DOOR');
  assert.strictEqual(slidePolys.length, 1, 'sliding gate on fence writes one LWPOLYLINE on A-DOOR');
  assert.strictEqual(dxfVal(slidePolys[0], 70), '1', 'sliding gate LWPOLYLINE is closed');
});

test('(12) IFC: gate writes .GATE. while normal door writes .DOOR., and ifcToProject imports railing wall with door-type opening', () => {
  const ft = cm => cm / REVIT_FT;
  const pt = (x, y) => [ft(x), ft(-y)];
  const exchange = {
    format: 'floorplanner-revit', v: 1, units: 'ft', name: 'Gate Test',
    levels: [{ id: 'L0', name: 'Ground', elev: 0, height: 8.858 }],
    walls: [
      { id: 'wr', level: 'L0', a: pt(0, 0), b: pt(300, 0), t: ft(6), h: ft(100), base: 0, kind: 'railing' },
      { id: 'ws', level: 'L0', a: pt(0, 300), b: pt(400, 300), t: ft(20), h: ft(270), base: 0, kind: 'solid' },
    ],
    openings: [
      { id: 'g1', wall: 'wr', level: 'L0', kind: 'door', gate: true, at: pt(150, 0), w: ft(100), h: ft(100), sill: 0, hinge: [-1, 0], swing: [0, -1] },
      { id: 'd1', wall: 'ws', level: 'L0', kind: 'door', at: pt(200, 300), w: ft(90), h: ft(210), sill: 0, hinge: [-1, 0], swing: [0, -1] },
    ],
    floors: [],
    rooms: [],
    items: [],
  };

  const text = IFC.ifcFromExchange(exchange, { random: makeRng(42), date: '2026-01-15T10:30:00.000Z' });
  const ifcDoors = text.split('\n').filter(l => /=IFCDOOR\(/.test(l));
  assert.strictEqual(ifcDoors.length, 2);
  const gateLine = ifcDoors.find(l => l.includes("'Gate'"));
  const doorLine = ifcDoors.find(l => l.includes("'Door'"));
  assert.ok(gateLine && gateLine.includes('.GATE.'), 'gate writes IFCDOOR with .GATE.');
  assert.ok(doorLine && doorLine.includes('.DOOR.') && !doorLine.includes('.GATE.'), 'normal door writes .DOOR.');

  const { project } = IFC.ifcToProject(text, { align: false });
  const f0 = project.floors[0];
  const rail = f0.walls.find(w => w.wt === 'railing');
  assert.ok(rail, 'imported railing wall must exist');
  const railOps = f0.ops.filter(o => o.wall === rail.id);
  assert.strictEqual(railOps.length, 1, 'imported railing wall holds the gate opening');
  assert.strictEqual(railOps[0].type, 'door');
});

test('(13) GATE_PRESET keys exist in OPENINGS, opType maps new gate cards, and app/MCP OPENINGS agree', () => {
  const appById = Object.fromEntries(H.OPENINGS.map(o => [o.id, o]));
  const mcpById = Object.fromEntries(MCP_OPENINGS.map(o => [o.id, o]));

  for (const id of Object.keys(H.GATE_PRESET)) {
    assert.ok(appById[id], `app.js OPENINGS must include GATE_PRESET key ${id}`);
    assert.ok(mcpById[id], `mcp/server.js OPENINGS must include gate card ${id}`);
    assert.strictEqual(mcpById[id].w, appById[id].w, `${id} width must match between app and MCP`);
    assert.strictEqual(mcpById[id].h, appById[id].h, `${id} height must match between app and MCP`);
    assert.strictEqual(
      mcpById[id].extra && mcpById[id].extra.gs,
      appById[id].extra && appById[id].extra.gs,
      `${id} extra.gs must match between app and MCP`
    );
  }

  for (const id of ['gatewood', 'gatepicket', 'gateiron', 'gateslats', 'gatemesh']) {
    assert.strictEqual(H.opType(id), 'door', `${id} -> door`);
  }
  assert.strictEqual(H.opType('gate2iron'), 'double');
  assert.strictEqual(H.opType('gateslidemetal'), 'slide');
  assert.strictEqual(H.opType('gap'), 'arch');
});

test('(14) gateKind: o.gs overrides fence style and unknown gs falls back; gateCol: o.color > style colour > fence colour', () => {
  const picketFence = { wt: 'fence', fs: 'picket', color: '#112233' };
  assert.strictEqual(H.gateKind(picketFence, { gs: 'iron' }), 'bars');
  assert.strictEqual(H.gateKind(picketFence, { gs: 'picket' }), 'picket');
  assert.strictEqual(H.gateKind(picketFence, { gs: 'metal' }), 'solid');
  assert.strictEqual(H.gateKind(picketFence, { gs: 'glass' }), 'glass');
  assert.strictEqual(H.gateKind(picketFence, { gs: 'bogus' }), 'boards');

  assert.strictEqual(H.gateCol({ color: '#abcdef', gs: 'iron' }, picketFence), '#abcdef');
  assert.strictEqual(H.gateCol({ gs: 'iron' }, picketFence), '#2b2d31');
  assert.strictEqual(H.gateCol({}, picketFence), '#112233');
});

test('(15) mkOp with OPDEF.gateiron on fence sets gs iron, type door, h = fence height; OPDEF.gap sets type arch and no gs', () => {
  const fence = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 600, y: 0 }, wt: 'fence', h: 135, t: 8 };
  const ironGate = H.mkOp(H.OPDEF.gateiron, fence, 200);
  assert.strictEqual(ironGate.gs, 'iron');
  assert.strictEqual(ironGate.type, 'door');
  assert.strictEqual(ironGate.h, 135);
  assert.strictEqual(ironGate.sill, 0);

  const gap = H.mkOp(H.OPDEF.gap, fence, 400);
  assert.strictEqual(gap.type, 'arch');
  assert.strictEqual(gap.gs, undefined);
});

test('(16) gateLeaf3D: picket pushes spaced bars narrower than pitch; metal draws a solid panel box', () => {
  const w = { id: 'w1', a: { x: 0, y: 0 }, b: { x: 600, y: 0 }, wt: 'fence', fs: 'picket', h: 110, t: 8 };
  const lw = 100, Hg = 110;
  const fr = Math.min(5, lw / 8);
  const iw = lw - 2 * fr;
  const ih = (Hg - 3) - 2 * fr;

  const picketCalls = [];
  const recPicket = (...args) => picketCalls.push(args);
  H.gateLeaf3D(new FakeGroup(), w, { gs: 'picket' }, lw, Hg, 1, '#a47148', recPicket, false, true, null, null);
  const nBars = Math.max(2, Math.round(iw / 13));
  const pitch = iw / nBars;
  // 4 frame boxes + nBars picket bars (det=false omits latch)
  assert.strictEqual(picketCalls.length, 4 + nBars);
  const barBoxes = picketCalls.slice(4);
  for (const [, bw, bh, bd] of barBoxes) {
    assert.ok(bw < pitch, `picket bar width (${bw}) must be narrower than pitch (${pitch})`);
    assert.strictEqual(bh, ih + fr);
    assert.strictEqual(bd, 2.2);
  }

  const metalCalls = [];
  const recMetal = (...args) => metalCalls.push(args);
  H.gateLeaf3D(new FakeGroup(), w, { gs: 'metal' }, lw, Hg, 1, '#374151', recMetal, false, true, null, null);
  // 4 frame boxes + 1 solid panel box
  assert.strictEqual(metalCalls.length, 5);
  const [, pw, ph, pd] = metalCalls[4];
  assert.strictEqual(pw, iw);
  assert.strictEqual(ph, ih);
  assert.strictEqual(pd, 2.5);
});

test('(17) MCP over stdio: gate2iron sets type double + gs iron; gate + gateStyle slats sets gs slats; invalid gateStyle is ignored', async t => {
  const c = mcpClient();
  t.after(() => c.stop());

  await c.call('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'fence-gates-styles-test', version: '1' },
  });

  const np = await c.tool('new_project', { name: 'Gate Styles MCP Test' });
  assert.notStrictEqual(np.err, true);

  const rw = await c.tool('add_wall', { x1: 0, y1: 0, x2: 1200, y2: 0, wt: 'fence', fs: 'picket' });
  assert.notStrictEqual(rw.err, true);
  const wallId = /Added wall ([a-z0-9]{7})/.exec(rw.text)[1];

  const r1 = await c.tool('add_opening', { wallId, opening: 'gate2iron', d: 200 });
  assert.notStrictEqual(r1.err, true);
  const r2 = await c.tool('add_opening', { wallId, opening: 'gate', gateStyle: 'slats', d: 600 });
  assert.notStrictEqual(r2.err, true);
  const r3 = await c.tool('add_opening', { wallId, opening: 'gate', gateStyle: 'invalid_style', d: 900 });
  assert.notStrictEqual(r3.err, true);

  const proj = JSON.parse((await c.tool('get_project', {})).text);
  const ops = proj.floors[0].ops.filter(o => o.wall === wallId);
  assert.strictEqual(ops.length, 3);

  const opIron = ops.find(o => Math.round(o.d) === 200);
  assert.strictEqual(opIron.type, 'double');
  assert.strictEqual(opIron.gs, 'iron');

  const opSlats = ops.find(o => Math.round(o.d) === 600);
  assert.strictEqual(opSlats.type, 'door');
  assert.strictEqual(opSlats.gs, 'slats');

  const opInvalid = ops.find(o => Math.round(o.d) === 900);
  assert.strictEqual(opInvalid.type, 'door');
  assert.strictEqual(opInvalid.gs, undefined);
});
