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
