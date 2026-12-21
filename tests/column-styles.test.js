/* Plain columns by default + selectable column styles (#248):
   - STRUCT-PARAM block parity with mcp/server.js
   - default column / colSq 3D geometry: exact w x d x h straight shaft, NO 1.25x plinth or capital
   - all 5 styles (plain, plinth, base, chamfered, fluted) on both round and square columns
   - 2D furnBody / furnSvg in dark, light, CAD outline, and white-paper export (using pal())
   - section/elevation archPrims & archSvg (cut & elevation)
   - normalizeProject() backward compatibility & MCP round-trip */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf, markerBlock, wallTopSrc, mcpClient } = require('./helpers/repo');

const src = read('app.js').replace(/\r\n/g, '\n');
const srv = read('mcp/server.js').replace(/\r\n/g, '\n');

const fnSrc = name => fnSrcOf(src, name);
const topLine = name => {
  const m = src.match(new RegExp('^const ' + name + ' = .*$', 'm'));
  assert.ok(m, name + ' is gone from app.js');
  return m[0];
};

function make3DRecorder() {
  return new Function(`
    const roof3D = () => {};
    const parts3D = () => {};
    const furnElev = () => 0;
    const stairSteps = () => ({ type: 'straight', steps: [] });
    const stairRails = () => [];
    const railStyle = () => 'bars';
    const rampType = () => 'accessible';
    const rampRailSides = () => [];
    ${constLineOf(src, 'clamp')}
    ${topLine('sf')}
    ${topLine('surfOf')}
    ${topLine('SURF_PART')}
    ${topLine('FURN_SURF')}
    ${markerBlock(src, 'STRUCT-PARAM')}
    ${markerBlock(src, 'PARTS-ENGINE')}
    ${fnSrc('mixHex')}
    ${fnSrc('hex2rgb')}
    ${fnSrc('shade')}
    ${fnSrc('furn3D')}
    ${fnSrc('furnModelParts')}

    function record3D(o, det = true) {
      const shapes = [];
      const V = () => ({ x: 0, y: 0, z: 0, order: 'XYZ', set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; } });
      const C = {
        det,
        box: (_, w, h, d, c, x, y, z, ry = 0, op) => { const m = { kind: 'box', w, h, d, c, x, y, z, ry, op, rotation: V(), userData: {} }; shapes.push(m); return m; },
        cyl: (_, r, hh, c, x, y, z, seg, op, rz) => { const m = { kind: 'cyl', r, rz: rz || r, h: hh, c, x, y, z, seg, op, rotation: V(), userData: {} }; shapes.push(m); return m; },
        sph: (_, r, c, x, y, z) => { const m = { kind: 'sph', r, c, x, y, z, rotation: V(), userData: {} }; shapes.push(m); return m; },
      };
      furn3D({}, o, C);
      return shapes;
    }
    return { COL_STYLES, isColFurn, colStyleOf, cleanColStyle, record3D, furnModelParts, partIssues };
  `)();
}

function make2DEnv({ lt = false, outline = false, exporting = false } = {}) {
  return new Function('opts', `
    const ui = { outline: opts.outline, exporting: opts.exporting };
    const isLight = () => opts.lt;
    const layersVis = { furnIcon: true, furnLabel: true };
    const isLightFix = () => false;
    const furnPlanSvg = () => '';
    const furnTilted = () => false;
    const furnTiltSvg = () => '';
    const furnElev = o => +o.elev || 0;
    const partsSvg = () => '';
    const esc = s => String(s);
    ${constLineOf(src, 'clamp')}
    ${markerBlock(src, 'STRUCT-PARAM')}
    ${fnSrc('pal')}
    ${fnSrc('furnCadSvg')}
    ${fnSrc('furnBody')}
    ${fnSrc('furnSvg')}
    return { pal, furnBody, furnSvg };
  `)({ lt, outline, exporting });
}

test('(1) STRUCT-PARAM block is identical in app.js and mcp/server.js', () => {
  assert.strictEqual(markerBlock(src, 'STRUCT-PARAM'), markerBlock(srv, 'STRUCT-PARAM'));
});

test('(2) Default column and colSq render in 3D as single straight w×d×h shaft with NO 1.25x plinth', () => {
  const { record3D, colStyleOf } = make3DRecorder();

  const sq = { type: 'colSq', k: 'rect', w: 30, d: 40, h: 270, color: '#64748b' };
  assert.strictEqual(colStyleOf(sq), 'plain');
  const sqShapes = record3D(sq);
  assert.strictEqual(sqShapes.length, 1, 'plain colSq must produce exactly 1 box mesh');
  assert.strictEqual(sqShapes[0].kind, 'box');
  assert.strictEqual(sqShapes[0].w, 30);
  assert.strictEqual(sqShapes[0].d, 40);
  assert.strictEqual(sqShapes[0].h, 270);
  assert.strictEqual(sqShapes[0].y, 135, 'shaft center y must be h/2 (0..h)');

  const rd = { type: 'column', k: 'round', w: 40, d: 40, h: 270, color: '#64748b' };
  assert.strictEqual(colStyleOf(rd), 'plain');
  const rdShapes = record3D(rd);
  assert.strictEqual(rdShapes.length, 1, 'plain column must produce exactly 1 cylinder mesh');
  assert.strictEqual(rdShapes[0].kind, 'cyl');
  assert.strictEqual(rdShapes[0].r, 20, 'plain round column radius must be exact w/2');
  assert.strictEqual(rdShapes[0].rz, 20, 'plain round column rz must be exact d/2');
  assert.strictEqual(rdShapes[0].h, 270);
  assert.strictEqual(rdShapes[0].y, 135);
});

test('(3) All selectable column styles generate distinct valid 3D geometry for both column and colSq', () => {
  const { COL_STYLES, record3D, furnModelParts, partIssues } = make3DRecorder();
  const styles = Object.keys(COL_STYLES);
  assert.ok(styles.includes('plain'));
  assert.ok(styles.includes('plinth'));
  assert.ok(styles.includes('base'));
  assert.ok(styles.includes('chamfered'));
  assert.ok(styles.includes('fluted'));

  for (const type of ['column', 'colSq']) {
    const k = type === 'column' ? 'round' : 'rect';
    // plinth: 3 pieces (base plinth + shaft + top capital), base & top 1.25x
    const pl = record3D({ type, k, w: 40, d: 40, h: 270, color: '#64748b', colStyle: 'plinth' });
    assert.strictEqual(pl.length, 3, `${type} plinth should have 3 pieces`);
    assert.ok(type === 'colSq' ? pl[0].w === 50 && pl[2].w === 50 : Math.abs(pl[0].r - 25) < 0.01 && Math.abs(pl[2].r - 25) < 0.01);

    // base: 2 pieces (base plinth + shaft to top), NO top capital
    const bs = record3D({ type, k, w: 40, d: 40, h: 270, color: '#64748b', colStyle: 'base' });
    assert.strictEqual(bs.length, 2, `${type} base should have 2 pieces`);

    // chamfered: stays strictly within w x d (no 1.25x protrusion)
    const ch = record3D({ type, k, w: 40, d: 40, h: 270, color: '#64748b', colStyle: 'chamfered' });
    assert.ok(ch.length >= 3, `${type} chamfered should have beveled/chamfered segments`);
    for (const s of ch) {
      if (s.kind === 'box') assert.ok(s.w <= 40.01 && s.d <= 40.01, 'chamfered box must not protrude beyond w x d');
      if (s.kind === 'cyl') assert.ok(s.r <= 20.01 && s.rz <= 20.01 && s.seg === 8, 'chamfered round must be octagonal within w x d');
    }

    // fluted: classical multi-mesh fluted shaft + moldings + abacus
    const fl = record3D({ type, k, w: 40, d: 40, h: 270, color: '#64748b', colStyle: 'fluted' });
    assert.ok(fl.length >= 10, `${type} fluted should have fluted classical geometry`);

    // All non-plain styles convert cleanly through furnModelParts
    for (const st of styles) {
      const o = { type, k, w: 40, d: 40, h: 270, color: '#64748b', colStyle: st };
      const res = furnModelParts(o);
      assert.ok(res && res.parts.length >= 1, `${type}/${st}: furnModelParts failed`);
      const box = { w: res.w, d: res.d, h: res.h };
      for (const p of res.parts) assert.deepStrictEqual(partIssues(p, box), []);
    }
  }
});

test('(4) 2D plan symbols: plain columns have no protruding plinth footprint and respect pal() across themes & export', () => {
  for (const mode of [
    { lt: false, outline: false, exporting: false },
    { lt: true, outline: false, exporting: false },
    { lt: false, outline: true, exporting: false },
    { lt: false, outline: false, exporting: true },
  ]) {
    const { pal, furnBody } = make2DEnv(mode);
    const C = pal();
    const sqPlain = furnBody({ type: 'colSq', k: 'rect', w: 30, d: 30, h: 270, color: '#64748b' });
    assert.ok(sqPlain.includes('width="30" height="30"'), 'plain colSq must be exact 30x30');
    assert.ok(!sqPlain.includes('width="37.5"'), 'plain colSq must NOT have 1.25x plinth outline');
    assert.ok(sqPlain.includes(`stroke="${C.furnStroke}"`), 'must use pal().furnStroke');
    if (mode.outline) assert.ok(sqPlain.includes('<line'), 'CAD mode must include X diagonal cross');

    const rdPlain = furnBody({ type: 'column', k: 'round', w: 40, d: 40, h: 270, color: '#64748b' });
    assert.ok(rdPlain.includes('rx="20" ry="20"'), 'plain round column must be exact r=20');
    assert.ok(!rdPlain.includes('rx="25"'), 'plain round column must NOT have 1.25x plinth outline');

    const sqChamf = furnBody({ type: 'colSq', k: 'rect', w: 40, d: 40, h: 270, color: '#64748b', colStyle: 'chamfered' });
    assert.ok(sqChamf.includes('<polygon'), 'chamfered colSq renders octagonal polygon');

    const sqPlinth = furnBody({ type: 'colSq', k: 'rect', w: 40, d: 40, h: 270, color: '#64748b', colStyle: 'plinth' });
    assert.ok(sqPlinth.includes('width="50"'), 'plinth colSq shows subtle 1.25x plinth outline');
  }
});

test('(5) Section/elevation archPrims cuts intersected columns and preserves style in elevation', () => {
  const env = new Function(`
    const P = { wallH: 270, floors: [{
      id: 'f0', name: 'Zemin', walls: [], ops: [], rooms: [], slabs: [], voids: [],
      furn: [
        { id: 'c1', type: 'colSq', k: 'rect', w: 40, d: 40, h: 270, x: 100, y: 100, rot: 0, color: '#64748b' },
        { id: 'c2', type: 'column', k: 'round', w: 40, d: 40, h: 270, x: 300, y: 250, rot: 0, color: '#64748b', colStyle: 'plinth' },
      ]
    }] };
    const visFloor = f => f, groundP = () => ({ plinth: 20 }), groundFloorIdx = () => 0;
    const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
    const wLen = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const slabPolys = () => [];
    ${constLineOf(src, 'floorH')}
    ${constLineOf(src, 'floorElev')}
    ${constLineOf(src, 'LOW_WALL')}
    ${constLineOf(src, 'WALL_ELEV_MAX')}
    ${src.slice(src.indexOf('function isLowWall'), src.indexOf('\n', src.indexOf('function isLowWall')))}
    ${fnSrc('lineCutIntervals')}
    ${fnSrc('subIntervals')}
    ${wallTopSrc(src)}
    ${fnSrc('archPrims')}
    return { archPrims };
  `)();

  const { prims } = env.archPrims({ O: { x: 0, y: 100 }, n: { x: 0, y: 1 }, cut: true, crop: [-500, 0] });
  const cutCol = prims.find(p => p.t === 'cut' && p.id === 'c1');
  assert.ok(cutCol, 'intersected column c1 must appear as a cut primitive');
  assert.strictEqual(Math.round(cutCol.s1 - cutCol.s0), 40, 'cut width must match exact 40 cm shaft');
  const elevCol = prims.find(p => p.t === 'furn' && p.id === 'c2');
  assert.ok(elevCol, 'column c2 behind cut must appear in elevation');
  assert.strictEqual(elevCol.colStyle, 'plinth');
});

test('(6) cleanColStyle drops plain/invalid styles and leaves legacy columns untouched', () => {
  const { cleanColStyle, colStyleOf } = make3DRecorder();
  const legacy = { type: 'column', k: 'round', w: 40, d: 40, h: 270 };
  cleanColStyle(legacy);
  assert.strictEqual('colStyle' in legacy, false);
  assert.strictEqual(colStyleOf(legacy), 'plain');

  const plain = { type: 'colSq', colStyle: 'plain' };
  cleanColStyle(plain);
  assert.strictEqual('colStyle' in plain, false);

  const bad = { type: 'colSq', colStyle: 'invalid_style' };
  cleanColStyle(bad);
  assert.strictEqual('colStyle' in bad, false);

  const ok = { type: 'colSq', colStyle: 'fluted' };
  cleanColStyle(ok);
  assert.strictEqual(ok.colStyle, 'fluted');

  const nonCol = { type: 'sofa3', colStyle: 'fluted' };
  cleanColStyle(nonCol);
  assert.strictEqual('colStyle' in nonCol, false);
});

test('(7) MCP round-trip supports column colStyle on add_furniture and update_object', async t => {
  const c = mcpClient();
  t.after(() => c.stop());
  await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ci', version: '1' } });
  await c.call('tools/call', { name: 'new_project', arguments: { name: 'Col Test' } });

  const r1 = await c.call('tools/call', { name: 'add_furniture', arguments: { catalogId: 'colSq', x: 100, y: 100 } });
  assert.ok(!r1.result.isError);
  const r2 = await c.call('tools/call', { name: 'add_furniture', arguments: { catalogId: 'column', x: 300, y: 100, colStyle: 'fluted' } });
  assert.ok(!r2.result.isError);
  const bad = await c.call('tools/call', { name: 'add_furniture', arguments: { catalogId: 'column', x: 500, y: 100, colStyle: 'bogus' } });
  assert.strictEqual(bad.result.isError, true);

  const proj = JSON.parse((await c.call('tools/call', { name: 'get_project', arguments: {} })).result.content[0].text);
  const c1 = proj.floors[0].furn[0], c2 = proj.floors[0].furn[1];
  assert.strictEqual(c1.colStyle, undefined, 'default column omits colStyle (plain)');
  assert.strictEqual(c2.colStyle, 'fluted');

  await c.call('tools/call', { name: 'update_object', arguments: { id: c1.id, props: { colStyle: 'chamfered' } } });
  const sum = (await c.call('tools/call', { name: 'summarize', arguments: {} })).result.content[0].text;
  assert.match(sum, /style chamfered/);
  assert.match(sum, /style fluted/);
});
