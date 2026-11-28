/* Garden fence styles (#215): FENCE_STYLES, FENCE_SPEC, fenceStyle, setFenceStyle,
   cleanFence, lowWallPosts, fenceSvg, fenceElevSvg, source wiring, and MCP tools.
   Zero-dependency test cutting real functions out of app.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf, matchBracket, mcpClient } = require('./helpers/repo');

const src = read('app.js').replace(/\r\n/g, '\n');

const blockOf = (s, decl) => {
  const i = s.indexOf(decl);
  assert.ok(i >= 0, decl + ' missing');
  const open = s.indexOf('{', i);
  const close = matchBracket(s, open);
  return s.slice(i, close + 2); // include `};`
};

const H = new Function(`
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const shade = c => c; // colour maths is not under test here
  ${constLineOf(src, 'WALL_TYPES')}
  ${constLineOf(src, 'LOW_WALL')}
  ${constLineOf(src, 'FENCE_STYLES')}
  ${blockOf(src, 'const FENCE_SPEC =')}
  ${fnSrcOf(src, 'fenceStyle')}
  ${fnSrcOf(src, 'setFenceStyle')}
  ${fnSrcOf(src, 'cleanFence')}
  ${constLineOf(src, 'fencePs')}
  ${fnSrcOf(src, 'lowWallSolid')}
  ${fnSrcOf(src, 'arcPiecePos')}
  ${fnSrcOf(src, 'lowWallPosts')}
  ${fnSrcOf(src, 'fenceSvg')}
  ${fnSrcOf(src, 'fenceElevSvg')}
  return {
    FENCE_STYLES, FENCE_SPEC,
    fenceStyle, setFenceStyle, cleanFence, fencePs,
    lowWallPosts, fenceSvg, fenceElevSvg,
  };
`)();

const NON_PICKET = Object.keys(H.FENCE_STYLES).filter(k => k !== 'picket');

test('(1) fenceStyle defaults to picket for absent / invalid fs and non-fence walls', () => {
  assert.strictEqual(H.fenceStyle(null), 'picket');
  assert.strictEqual(H.fenceStyle({ wt: 'fence' }), 'picket');
  assert.strictEqual(H.fenceStyle({ wt: 'fence', fs: 'bamboo' }), 'picket');
  assert.strictEqual(H.fenceStyle({ wt: 'fence', fs: 123 }), 'picket');
  assert.strictEqual(H.fenceStyle({ wt: 'solid', fs: 'stone' }), 'picket');
  assert.strictEqual(H.fenceStyle({ wt: 'railing', fs: 'iron' }), 'picket');
  assert.strictEqual(H.fenceStyle({ wt: 'fence', fs: 'stone' }), 'stone');
});

test('(2) setFenceStyle switches h/t only when still at previous style suggestion and deletes fs for picket', () => {
  const w = { wt: 'fence', h: 110, t: 8 };
  H.setFenceStyle(w, 'stone');
  assert.strictEqual(w.fs, 'stone');
  assert.strictEqual(w.h, 150);
  assert.strictEqual(w.t, 35);

  // Hand-typed h is kept while t (still at stone default 35) updates to brick (25)
  w.h = 165;
  H.setFenceStyle(w, 'brick');
  assert.strictEqual(w.fs, 'brick');
  assert.strictEqual(w.h, 165);
  assert.strictEqual(w.t, 25);

  // Hand-typed t is kept too when switching to slats
  w.t = 12;
  H.setFenceStyle(w, 'slats');
  assert.strictEqual(w.fs, 'slats');
  assert.strictEqual(w.h, 165);
  assert.strictEqual(w.t, 12);

  // Switching back to picket deletes fs
  H.setFenceStyle(w, 'picket');
  assert.strictEqual('fs' in w, false);

  // Switching from stone default back to picket restores picket defaults
  const w2 = { wt: 'fence', fs: 'stone', h: 150, t: 35 };
  H.setFenceStyle(w2, 'picket');
  assert.strictEqual('fs' in w2, false);
  assert.strictEqual(w2.h, 110);
  assert.strictEqual(w2.t, 8);

  // Non-fence wall is ignored
  const solid = { wt: 'solid', h: 270, t: 20 };
  H.setFenceStyle(solid, 'stone');
  assert.strictEqual('fs' in solid, false);
  assert.strictEqual(solid.h, 270);
});

test('(3) cleanFence drops invalid, picket, and non-fence fs; keeps valid', () => {
  const valid = { wt: 'fence', fs: 'iron' };
  H.cleanFence(valid);
  assert.strictEqual(valid.fs, 'iron');

  const picket = { wt: 'fence', fs: 'picket' };
  H.cleanFence(picket);
  assert.strictEqual('fs' in picket, false);

  const invalid = { wt: 'fence', fs: 'invalid' };
  H.cleanFence(invalid);
  assert.strictEqual('fs' in invalid, false);

  const nonFence = { wt: 'solid', fs: 'stone' };
  H.cleanFence(nonFence);
  assert.strictEqual('fs' in nonFence, false);
});

test('(4) lowWallPosts: stone/hedge have no posts; brick <= 300 cm with both ends; picket 200 cm; railing unchanged', () => {
  assert.deepStrictEqual(H.lowWallPosts({ wt: 'fence', fs: 'stone' }, 600), []);
  assert.deepStrictEqual(H.lowWallPosts({ wt: 'fence', fs: 'hedge' }, 600), []);

  const brickPosts = H.lowWallPosts({ wt: 'fence', fs: 'brick' }, 700);
  assert.strictEqual(brickPosts[0], 0);
  assert.strictEqual(brickPosts[brickPosts.length - 1], 700);
  for (let i = 1; i < brickPosts.length; i++) {
    assert.ok(brickPosts[i] - brickPosts[i - 1] <= 300 + 1e-6, 'brick post spacing <= 300 cm');
  }
  assert.strictEqual(brickPosts.length, 4); // 700 / 300 -> 3 spans -> 4 posts

  const picketPosts = H.lowWallPosts({ wt: 'fence' }, 400);
  assert.deepStrictEqual(picketPosts, [0, 200, 400]);

  const railPosts = H.lowWallPosts({ wt: 'railing' }, 240);
  assert.deepStrictEqual(railPosts, [0, 120, 240]);
});

test('(5) fenceSvg: non-empty, distinct per non-picket style, no undefined/NaN, no filled band in outline mode', () => {
  const C = { outline: false, wall: '#333333', stone: '#999999', grass: '#66aa66', bg: '#ffffff' };
  const p = { x: 0, y: 0 }, q = { x: 400, y: 0 };
  const at = d => ({ x: d, y: 0 });

  const svgs = new Map();
  for (const fs of NON_PICKET) {
    const w = { wt: 'fence', fs, t: H.FENCE_SPEC[fs].t };
    const out = H.fenceSvg(w, C, p, q, 0, 400, at, 0, 1, 2, C.wall);
    assert.ok(out && out.length > 0, `${fs} fenceSvg should be non-empty`);
    assert.ok(!out.includes('undefined'), `${fs} fenceSvg must not contain "undefined"`);
    assert.ok(!out.includes('NaN'), `${fs} fenceSvg must not contain "NaN"`);
    svgs.set(fs, out);
  }

  // Every non-picket style produces distinct markup
  const unique = new Set(svgs.values());
  assert.strictEqual(unique.size, NON_PICKET.length, 'each non-picket style must have distinct fenceSvg');

  // Outline palette mode draws no filled band (band() returns '' when C.outline is true)
  const C_out = { ...C, outline: true };
  for (const fs of ['stone', 'brick', 'iron', 'hedge']) {
    const w = { wt: 'fence', fs, t: H.FENCE_SPEC[fs].t };
    const out = H.fenceSvg(w, C_out, p, q, 0, 400, at, 0, 1, 2, C_out.wall);
    assert.ok(!out.includes('stroke-opacity="1"') && !out.includes('stroke-opacity="0.85"'),
      `${fs} in outline mode must draw no filled band`);
    assert.ok(!out.includes('undefined') && !out.includes('NaN'));
  }
});

test('(6) fenceElevSvg: non-empty without undefined/NaN for each non-picket style', () => {
  const X = s => s;
  const Y = z => 300 - z;
  const C = { bg: '#ffffff', stone: '#aaaaaa', grass: '#66aa66' };

  for (const fs of NON_PICKET) {
    const p = { fs, s0: 0, s1: 500, z0: 0, z1: H.FENCE_SPEC[fs].h };
    const out = H.fenceElevSvg(p, X, Y, '#222222', C, '2d');
    assert.ok(out && out.length > 0, `${fs} fenceElevSvg should be non-empty`);
    assert.ok(!out.includes('undefined'), `${fs} fenceElevSvg must not contain "undefined"`);
    assert.ok(!out.includes('NaN'), `${fs} fenceElevSvg must not contain "NaN"`);
  }
});

test('(7) source wiring: normalizeProject, wall panel, archPrims, setWallType, SURF/SURF_TILE/surfCanvas', () => {
  assert.match(fnSrcOf(src, 'normalizeProject'), /cleanFence\(w\)/);
  assert.match(fnSrcOf(src, 'renderProps'), /if\s*\(\s*os\.every\(\s*x\s*=>\s*x\.o\.wt\s*===\s*'fence'\s*\)\s*\)\s*h\s*\+=\s*fld\([^\n]*'wall',\s*'fs'/);
  assert.match(fnSrcOf(src, 'archPrims'), /fs:\s*fenceStyle\(w\)/);
  assert.match(fnSrcOf(src, 'setWallType'), /if\s*\(\s*v\s*!==\s*'fence'\s*\)\s*delete\s+w\.fs\s*;/);

  const surfBlock = blockOf(src, 'const SURF =');
  assert.match(surfBlock, /\bbrick:/);
  assert.match(surfBlock, /\brubble:/);

  const surfTileLine = constLineOf(src, 'SURF_TILE');
  assert.match(surfTileLine, /\bbrick:/);
  assert.match(surfTileLine, /\brubble:/);

  const surfCvSrc = fnSrcOf(src, 'surfCanvas');
  assert.match(surfCvSrc, /kind\s*===\s*'brick'/);
  assert.match(surfCvSrc, /kind\s*===\s*'rubble'/);
});

test('(8) MCP over stdio: add_wall and update_object handle fence styles', async t => {
  const c = mcpClient();
  t.after(() => c.stop());

  await c.call('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'fence-styles-test', version: '1' },
  });

  const np = await c.tool('new_project', { name: 'Fence Test' });
  assert.notStrictEqual(np.err, true);

  // add_wall with wt fence, fs stone gets style defaults h=150, t=35
  const r1 = await c.tool('add_wall', { x1: 0, y1: 0, x2: 400, y2: 0, wt: 'fence', fs: 'stone' });
  assert.notStrictEqual(r1.err, true);
  const id1 = /Added wall ([a-z0-9]{7})/.exec(r1.text)[1];

  // explicit h is kept while t defaults to style (35)
  const r2 = await c.tool('add_wall', { x1: 0, y1: 100, x2: 400, y2: 100, wt: 'fence', fs: 'stone', h: 200 });
  assert.notStrictEqual(r2.err, true);
  const id2 = /Added wall ([a-z0-9]{7})/.exec(r2.text)[1];

  // fs picket stores no fs field
  const r3 = await c.tool('add_wall', { x1: 0, y1: 200, x2: 400, y2: 200, wt: 'fence', fs: 'picket' });
  assert.notStrictEqual(r3.err, true);
  const id3 = /Added wall ([a-z0-9]{7})/.exec(r3.text)[1];

  // invalid fs is rejected
  const rBad = await c.tool('add_wall', { x1: 0, y1: 300, x2: 400, y2: 300, wt: 'fence', fs: 'bamboo' });
  assert.strictEqual(rBad.err, true);

  let proj = JSON.parse((await c.tool('get_project', {})).text);
  const byId = id => proj.floors[0].walls.find(w => w.id === id);
  assert.deepStrictEqual({ h: byId(id1).h, t: byId(id1).t, fs: byId(id1).fs }, { h: 150, t: 35, fs: 'stone' });
  assert.deepStrictEqual({ h: byId(id2).h, t: byId(id2).t, fs: byId(id2).fs }, { h: 200, t: 35, fs: 'stone' });
  assert.strictEqual('fs' in byId(id3), false, 'picket stores no fs field');

  // update_object can change fs
  const u1 = await c.tool('update_object', { id: id1, props: { fs: 'brick' } });
  assert.notStrictEqual(u1.err, true);
  proj = JSON.parse((await c.tool('get_project', {})).text);
  assert.strictEqual(byId(id1).fs, 'brick');

  // changing wt to solid via update_object drops fs
  const u2 = await c.tool('update_object', { id: id1, props: { wt: 'solid' } });
  assert.notStrictEqual(u2.err, true);
  proj = JSON.parse((await c.tool('get_project', {})).text);
  assert.strictEqual(byId(id1).wt, 'solid');
  assert.strictEqual('fs' in byId(id1), false, 'changing wt to solid drops fs');
});
