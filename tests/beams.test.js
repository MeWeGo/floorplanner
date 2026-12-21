/* Architectural beam elements (#247):
   - catalogue entry & ceiling-aligned default elevation (curFloorH() - h, mount: 'ceil')
   - 2D dashed overhead projection SVG in dark, light, CAD outline, and white-paper export (pal())
   - 3D solid beam geometry & material surfaces (concrete, plaster, painted, timber, steel)
   - section cut & elevation projection in archPrims
   - normalizeProject / cleanBeam backward compatibility & MCP round-trip */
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

function makeBeamEnv(floorHVal = 270) {
  return new Function('floorHVal', `
    let _id = 0;
    const uid = () => 'b' + (++_id);
    const itemName = d => d.name;
    const curFloorH = () => floorHVal;
    const CAT_PARTS = {};
    const CAT_ELEV = {};
    const LIGHT_DEFS = {};
    const PARTS_V = 1;
    const roofDefaults = () => {};
    const cleanParts = o => o;
    const ui = { outline: false, exporting: false };
    const isLight = () => false;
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
    ${fnSrc('ceilElev')}
    ${fnSrc('mkFurn')}
    ${fnSrc('pal')}
    ${fnSrc('furnCadSvg')}
    ${fnSrc('furnBody')}
    ${fnSrc('furnSvg')}
    return { BEAM_MATS, BEAM_MAT_COL, isBeamFurn, beamMatOf, cleanBeam, ceilElev, mkFurn, pal, furnBody, furnSvg, ui };
  `)(floorHVal);
}

test('(1) STRUCT-PARAM block in sync and beam defaults align flush under active floor ceiling', () => {
  assert.strictEqual(markerBlock(src, 'STRUCT-PARAM'), markerBlock(srv, 'STRUCT-PARAM'));
  const env270 = makeBeamEnv(270);
  const b1 = env270.mkFurn({ id: 'beam', name: 'Kiriş', icon: '', k: 'rect', w: 300, d: 25, h: 45, color: '#94a3b8' }, 150, 200, 0);
  assert.strictEqual(b1.mount, 'ceil');
  assert.strictEqual(b1.elev, 225, 'elev must default to 270 - 45 = 225 cm');

  const env320 = makeBeamEnv(320);
  const b2 = env320.mkFurn({ id: 'beam', name: 'Kiriş', icon: '', k: 'rect', w: 400, d: 30, h: 50, color: '#94a3b8' }, 100, 100, 0);
  assert.strictEqual(b2.mount, 'ceil');
  assert.strictEqual(b2.elev, 270, 'elev must default to 320 - 50 = 270 cm');

  // explicit preset elev overrides ceiling default
  const b3 = env270.mkFurn({ id: 'beam', name: 'Kiriş', icon: '', k: 'rect', w: 300, d: 25, h: 45, color: '#94a3b8', extra: { elev: 180 } }, 0, 0, 0);
  assert.strictEqual(b3.elev, 180);
  assert.strictEqual(b3.mount, undefined);
});

test('(2) 2D plan renders beams as dashed overhead projections with pal() across dark, light, CAD and white-paper export', () => {
  for (const [lt, outline, exporting] of [[false, false, false], [true, false, false], [false, true, false], [false, false, true]]) {
    const env = new Function('lt', 'outline', 'exporting', `
      const ui = { outline, exporting };
      const isLight = () => lt;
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
    `)(lt, outline, exporting);
    const C = env.pal();
    const beam = { id: 'bm1', type: 'beam', k: 'rect', w: 300, d: 25, h: 45, x: 150, y: 200, rot: 0, elev: 225, color: '#94a3b8', icon: '', label: '' };
    const body = env.furnBody(beam);
    assert.ok(body.includes('stroke-dasharray="8 5"'), 'beam outline must be dashed');
    assert.ok(body.includes('stroke-dasharray="10 4 2 4"'), 'beam must draw dash-dot centreline');
    assert.ok(body.includes(`stroke="${C.furnStroke}"`), 'must use pal().furnStroke');
    const full = env.furnSvg(beam, true);
    assert.ok(full.includes('▲ +225'), 'must show soffit elevation tag');
    if (exporting) assert.strictEqual(C.lt, true, 'export must use light/white-paper palette');
  }
});

test('(3) 3D furn3D builds solid architectural beam with material surface', () => {
  const rec = new Function(`
    const roof3D = () => {}, parts3D = () => {}, furnElev = () => 0;
    const stairSteps = () => ({ type: 'straight', steps: [] }), stairRails = () => [];
    const railStyle = () => 'bars', rampType = () => 'accessible', rampRailSides = () => [];
    ${constLineOf(src, 'clamp')}
    ${topLine('sf')}
    ${topLine('surfOf')}
    ${topLine('SURF_PART')}
    ${topLine('FURN_SURF')}
    ${markerBlock(src, 'STRUCT-PARAM')}
    ${fnSrc('mixHex')}
    ${fnSrc('hex2rgb')}
    ${fnSrc('shade')}
    ${fnSrc('furn3D')}
    return function(o) {
      const shapes = [];
      const C = {
        det: true,
        box: (_, w, h, d, c, x, y, z) => { const m = { kind: 'box', w, h, d, c, x, y, z }; shapes.push(m); return m; },
        cyl: () => ({}), sph: () => ({}),
      };
      furn3D({}, o, C);
      return shapes;
    };
  `)();

  const bConc = rec({ type: 'beam', k: 'rect', w: 300, d: 25, h: 45, color: '#94a3b8' });
  assert.strictEqual(bConc.length, 1);
  assert.strictEqual(bConc[0].w, 300);
  assert.strictEqual(bConc[0].h, 45);
  assert.strictEqual(bConc[0].d, 25);
  assert.strictEqual(bConc[0].c.fk, 'roofcon');

  const bWood = rec({ type: 'beam', k: 'rect', w: 300, d: 20, h: 35, color: '#b08968', smat: 'timber' });
  assert.strictEqual(bWood[0].c.fk, 'wood');

  const bSteel = rec({ type: 'beam', k: 'rect', w: 300, d: 20, h: 35, color: '#64748b', smat: 'steel' });
  assert.strictEqual(bSteel[0].c.fk, 'metal');
});

test('(4) Section archPrims cuts intersected beams and projects parallel beams as structural elements', () => {
  const env = new Function(`
    const P = { wallH: 270, floors: [{
      id: 'f0', name: 'Zemin', walls: [], ops: [], rooms: [], slabs: [], voids: [],
      furn: [
        { id: 'bmCut', type: 'beam', k: 'rect', w: 300, d: 25, h: 45, x: 200, y: 100, rot: 90, elev: 225, color: '#94a3b8' },
        { id: 'bmProj', type: 'beam', k: 'rect', w: 300, d: 25, h: 45, x: 200, y: 300, rot: 0, elev: 225, color: '#94a3b8' },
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
  const cutBeam = prims.find(p => p.t === 'cut' && p.id === 'bmCut');
  assert.ok(cutBeam, 'intersected beam must emit cut primitive');
  assert.strictEqual(cutBeam.subkind, 'beam');
  assert.strictEqual(cutBeam.z0, 225);
  assert.strictEqual(cutBeam.z1, 270);
  assert.strictEqual(Math.round(cutBeam.s1 - cutBeam.s0), 25, 'cut width must equal beam width 25 cm');

  const projBeam = prims.find(p => p.t === 'furn' && p.id === 'bmProj');
  assert.ok(projBeam, 'parallel beam behind cut must emit projected structural primitive');
  assert.strictEqual(projBeam.struct, true);
  assert.strictEqual(projBeam.z0, 225);
  assert.strictEqual(projBeam.z1, 270);
});

test('(5) MCP round-trip supports beam catalogue item, ceiling-aligned elev default, and smat', async t => {
  const c = mcpClient();
  t.after(() => c.stop());
  await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ci', version: '1' } });
  await c.call('tools/call', { name: 'new_project', arguments: { name: 'Beam Test', wallH: 300 } });

  const r1 = await c.call('tools/call', { name: 'add_furniture', arguments: { catalogId: 'beam', x: 200, y: 100 } });
  assert.ok(!r1.result.isError);
  const r2 = await c.call('tools/call', { name: 'add_furniture', arguments: { catalogId: 'beam', x: 200, y: 300, smat: 'timber', elev: 210 } });
  assert.ok(!r2.result.isError);
  const bad = await c.call('tools/call', { name: 'add_furniture', arguments: { catalogId: 'beam', x: 0, y: 0, smat: 'rubber' } });
  assert.strictEqual(bad.result.isError, true);

  const proj = JSON.parse((await c.call('tools/call', { name: 'get_project', arguments: {} })).result.content[0].text);
  const b1 = proj.floors[0].furn[0], b2 = proj.floors[0].furn[1];
  assert.strictEqual(b1.elev, 255, 'beam elev defaults to floorH (300) - h (45) = 255');
  assert.strictEqual(b1.mount, 'ceil');
  assert.strictEqual(b1.smat, undefined, 'default concrete omits smat');
  assert.strictEqual(b2.elev, 210);
  assert.strictEqual(b2.smat, 'timber');

  const sum = (await c.call('tools/call', { name: 'summarize', arguments: {} })).result.content[0].text;
  assert.match(sum, /concrete beam \(ceiling\)/);
  assert.match(sum, /timber beam/);
});
