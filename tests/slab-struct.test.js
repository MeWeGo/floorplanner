/* Structural slab types (#237): Solid (plak), Ribbed / one-way (nervür), and Waffle / coffered (kaset).
   Tests SLAB-STRUCT parity with mcp/server.js, slabP/cleanSlabStruct, rib layout math,
   2D plan projection (slabSvg), section cuts (archPrims), normalizeProject defaults on legacy slabs,
   3D/panel wiring, and MCP add_slab / update_object / summarize round-trip. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf, markerBlock, wallTopSrc, mcpClient } = require('./helpers/repo');

const src = read('app.js');
const mcpSrc = read('mcp/server.js');
const fnSrc = name => fnSrcOf(src, name);

function loadSlabStruct() {
  return new Function(`
    ${markerBlock(src, 'SLAB-STRUCT')}
    return {
      SLAB_TYPES, SLAB_TOPT_DEF, SLAB_TOPT_MIN, SLAB_TOPT_MAX,
      SLAB_RIBH_DEF, SLAB_RIBH_MIN, SLAB_RIBH_MAX,
      SLAB_RIBW_DEF, SLAB_RIBW_MIN, SLAB_RIBW_MAX,
      SLAB_RIBS_DEF, SLAB_RIBS_MIN, SLAB_RIBS_MAX, SLAB_RIB_MAX,
      slabP, cleanSlabStruct, slabRibAxes, slabSectionRibIvs,
    };
  `)();
}

const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

test('(1) SLAB-STRUCT block is byte-identical in app.js and mcp/server.js', () => {
  assert.strictEqual(
    markerBlock(mcpSrc, 'SLAB-STRUCT'),
    markerBlock(src, 'SLAB-STRUCT'),
    'SLAB-STRUCT block in mcp/server.js must match app.js'
  );
});

test('(2) slabP defaults, clamping, angle normalisation and total depth', () => {
  const { slabP, SLAB_TOPT_DEF, SLAB_RIBH_DEF, SLAB_RIBW_DEF, SLAB_RIBS_DEF } = loadSlabStruct();

  // legacy slab without st -> solid, totalT = s.t
  const solid = slabP({ t: 20 });
  assert.strictEqual(solid.st, 'solid');
  assert.strictEqual(solid.totalT, 20);
  assert.strictEqual(solid.topT, SLAB_TOPT_DEF);
  assert.strictEqual(solid.ribH, SLAB_RIBH_DEF);
  assert.strictEqual(solid.ribW, SLAB_RIBW_DEF);
  assert.strictEqual(solid.ribS, SLAB_RIBS_DEF);

  // ribbed slab total depth = topT + ribH
  const rib = slabP({ st: 'ribbed', topT: 8, ribH: 30, ribW: 15, ribS: 70, ribAng: 225 });
  assert.strictEqual(rib.st, 'ribbed');
  assert.strictEqual(rib.totalT, 38);
  assert.strictEqual(rib.ribAng, 45, '225° wraps into [0, 180)');
  assert.strictEqual(rib.ribS2, 70, 'non-waffle ribS2 mirrors ribS');

  // waffle slab with rectangular coffers
  const waf = slabP({ st: 'waffle', topT: 10, ribH: 35, ribW: 12, ribS: 80, ribS2: 100, ribAng: -30 });
  assert.strictEqual(waf.st, 'waffle');
  assert.strictEqual(waf.totalT, 45);
  assert.strictEqual(waf.ribS, 80);
  assert.strictEqual(waf.ribS2, 100);
  assert.strictEqual(waf.ribAng, 150, '-30° normalises to 150°');

  // spacing cannot be smaller than ribW + 5
  const tight = slabP({ st: 'ribbed', ribW: 40, ribS: 30 });
  assert.strictEqual(tight.ribW, 40);
  assert.strictEqual(tight.ribS, 45, 'ribS clamped to at least ribW + 5');

  // unknown st falls back to solid
  assert.strictEqual(slabP({ st: 'mystery', t: 25 }).st, 'solid');
  assert.strictEqual(slabP({ st: 'mystery', t: 25 }).totalT, 25);
});

test('(3) cleanSlabStruct drops solid fields and default values while preserving custom ones', () => {
  const { cleanSlabStruct } = loadSlabStruct();

  const legacy = { id: 's1', t: 20, off: 0, floor: 'concrete', pts: rect(0, 0, 400, 300) };
  cleanSlabStruct(legacy);
  assert.ok(!('st' in legacy) && !('topT' in legacy) && !('ribS' in legacy), 'legacy slab stays clean');

  const toSolid = { st: 'solid', topT: 10, ribH: 30, ribW: 15, ribS: 80, ribS2: 90, ribAng: 45, t: 22 };
  cleanSlabStruct(toSolid);
  assert.deepStrictEqual(toSolid, { t: 22 }, 'switching to solid removes all structural rib fields');

  const defRib = { st: 'ribbed', topT: 7, ribH: 25, ribW: 15, ribS: 60, ribS2: 90, ribAng: 180 };
  cleanSlabStruct(defRib);
  assert.deepStrictEqual(defRib, { st: 'ribbed' }, 'default values and non-waffle ribS2 are stripped');

  const rectWaf = { st: 'waffle', topT: 8, ribH: 32, ribW: 14, ribS: 80, ribS2: 100, ribAng: 30 };
  cleanSlabStruct(rectWaf);
  assert.deepStrictEqual(rectWaf, { st: 'waffle', topT: 8, ribH: 32, ribW: 14, ribS: 80, ribS2: 100, ribAng: 30 });

  const sqWaf = { st: 'waffle', ribS: 80, ribS2: 80 };
  cleanSlabStruct(sqWaf);
  assert.deepStrictEqual(sqWaf, { st: 'waffle', ribS: 80 }, 'square waffle drops redundant ribS2');
});

test('(4) slabRibAxes computes symmetric centered ribs for ribbed, waffle, rotated and huge slabs', () => {
  const { slabP, slabRibAxes, SLAB_RIB_MAX } = loadSlabStruct();

  // 400 x 300 slab, ribbed along X (ang = 0), spacing 60 -> ribs at y = 30, 90, 150, 210, 270
  const pts = rect(0, 0, 400, 300);
  const ax1 = slabRibAxes(pts, slabP({ st: 'ribbed', ribS: 60, ribW: 15, ribAng: 0 }));
  assert.strictEqual(ax1.length, 1);
  assert.deepStrictEqual(ax1[0].vs, [30, 90, 150, 210, 270]);

  // rotated 90° -> ribs run along Y, spaced along X (0..400, mid 200) -> 20, 80, 140, 200, 260, 320, 380
  const ax90 = slabRibAxes(pts, slabP({ st: 'ribbed', ribS: 60, ribW: 15, ribAng: 90 }));
  assert.strictEqual(ax90.length, 1);
  assert.strictEqual(ax90[0].vs.length, 7);

  // waffle 400 x 300 with ribS=60 (along Y) and ribS2=100 (along X: 0..400 -> 0, 100, 200, 300, 400)
  const axW = slabRibAxes(pts, slabP({ st: 'waffle', ribS: 60, ribS2: 100, ribW: 15, ribAng: 0 }));
  assert.strictEqual(axW.length, 2);
  assert.deepStrictEqual(axW[0].vs, [30, 90, 150, 210, 270]);
  assert.deepStrictEqual(axW[1].vs, [0, 100, 200, 300, 400]);

  // huge slab caps rib count safely
  const huge = rect(0, 0, 100000, 100000);
  const axHuge = slabRibAxes(huge, slabP({ st: 'waffle', ribS: 20, ribW: 10 }));
  assert.ok(axHuge[0].vs.length <= SLAB_RIB_MAX + 2, `primary rib count capped (got ${axHuge[0].vs.length})`);
  assert.ok(axHuge[1].vs.length <= SLAB_RIB_MAX + 2, `secondary rib count capped (got ${axHuge[1].vs.length})`);
});

test('(5) archPrims emits T-beam / ribbed and waffle section profiles respecting voids and elevations', () => {
  const env = new Function(`
    const P = { wallH: 270, floors: [] };
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const visFloor = f => f;
    const groundP = () => ({ plinth: 20 }), groundFloorIdx = () => 0;
    const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
    const wLen = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const slabPolys = () => [];
    ${constLineOf(src, 'floorH')}
    ${constLineOf(src, 'floorElev')}
    ${constLineOf(src, 'LOW_WALL')}
    ${constLineOf(src, 'WALL_ELEV_MAX')}
    ${src.slice(src.indexOf('function isLowWall'), src.indexOf('\n', src.indexOf('function isLowWall')))}
    ${markerBlock(src, 'SLAB-STRUCT')}
    ${fnSrc('lineCutIntervals')}
    ${fnSrc('subIntervals')}
    ${fnSrc('sectionFrame')}
    ${wallTopSrc(src)}
    ${fnSrc('archPrims')}
    return { P, archPrims };
  `)();

  // Ribbed slab 600 x 300 at off = 270 (ceiling), topT = 7, ribH = 25, ribW = 15, ribS = 60, ang = 0 (ribs along X)
  // Plus a void at y = 120..180 that removes the center rib at y = 150
  env.P.floors = [{
    id: 'f0', name: 'Zemin', walls: [], ops: [], rooms: [], furn: [],
    slabs: [{
      id: 's1', name: 'Nervür', pts: rect(0, 0, 600, 300), t: 20, off: 270, floor: 'concrete',
      st: 'ribbed', topT: 7, ribH: 25, ribW: 15, ribS: 60, ribAng: 0,
    }],
    voids: [{ id: 'v1', type: 'shaft', pts: rect(200, 120, 400, 180) }],
  }];

  // Section cutting along Y at x = 300 (perpendicular to ribs, passes through void)
  // n = (-1, 0) -> u = (-n.y, n.x) = (0, -1); let's use n = (1, 0) -> u = (0, 1)
  const sec = env.archPrims({ O: { x: 300, y: 0 }, n: { x: 1, y: 0 }, cut: true, crop: null });
  const topCuts = sec.prims.filter(p => p.t === 'cut' && p.slab && !p.rib);
  const ribCuts = sec.prims.filter(p => p.t === 'cut' && p.slab && p.rib);

  // Void splits top plate into [0, 120] and [180, 300]
  assert.strictEqual(topCuts.length, 2, 'top plate split by void');
  assert.strictEqual(topCuts[0].z0, 263, 'top plate bottom = 270 - 7');
  assert.strictEqual(topCuts[0].z1, 270, 'top plate top = 270');

  // Ribs at y = 30, 90, (150 removed by void!), 210, 270 -> 4 ribs of width 15 hanging from 263 down to 238
  assert.strictEqual(ribCuts.length, 4, `expected 4 ribs (center cut by void), got ${ribCuts.length}`);
  for (const r of ribCuts) {
    assert.strictEqual(r.z0, 238, 'rib bottom = 270 - 32');
    assert.strictEqual(r.z1, 263, 'rib top = 270 - 7');
    assert.ok(Math.abs((r.s1 - r.s0) - 15) < 0.05, `rib width 15 cm, got ${r.s1 - r.s0}`);
  }

  // Elevation uses total depth 32 cm (238..270)
  const elev = env.archPrims({ O: { x: 0, y: 0 }, n: { x: 0, y: -1 }, cut: false, crop: null });
  const slabFaces = elev.prims.filter(p => p.t === 'face' && p.slab);
  assert.strictEqual(slabFaces.length, 1);
  assert.strictEqual(slabFaces[0].z0, 238);
  assert.strictEqual(slabFaces[0].z1, 270);

  // Waffle slab cut parallel to primary ribs through a coffer channel (y = 60) still slices transverse ribs
  env.P.floors[0].voids = [];
  env.P.floors[0].slabs[0].st = 'waffle';
  env.P.floors[0].slabs[0].ribS2 = 100; // transverse ribs along x = 0, 100, 200, 300, 400, 500, 600
  const secWaf = env.archPrims({ O: { x: 0, y: 60 }, n: { x: 0, y: -1 }, cut: true, crop: null });
  const wafRibs = secWaf.prims.filter(p => p.t === 'cut' && p.slab && p.rib);
  assert.strictEqual(wafRibs.length, 7, 'waffle transverse ribs sliced when cutting along coffer channel');
});

test('(6) 2D slabSvg draws dashed rib projection lines using pal() for ribbed/waffle slabs only', () => {
  const env = new Function(`
    const view = { z: 1 };
    const ui = { exporting: false, outline: false };
    const isLight = () => false;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const esc = s => String(s);
    const finishKind = k => k && k !== 'none' ? k : null;
    const finishPat = k => 'p-' + k;
    const finishPolySvg = (pts, k) => '<polygon points="' + pts + '" fill="url(#' + finishPat(k) + ')" pointer-events="none"/>';
    ${fnSrc('polyArea')}
    ${fnSrc('polyCentroid')}
    ${fnSrc('pal')}
    ${fnSrc('lineCutIntervals')}
    ${markerBlock(src, 'SLAB-STRUCT')}
    ${fnSrc('slabRibLinesSvg')}
    ${fnSrc('slabSvg')}
    return { ui, slabSvg };
  `)();

  const solidSvg = env.slabSvg({ id: 's0', name: 'Düz', floor: 'concrete', pts: rect(0, 0, 400, 300), t: 20 }, true);
  assert.ok(!solidSvg.includes('<path d="M'), 'solid slab draws no rib projection lines');

  const ribSvg = env.slabSvg({ id: 's1', name: 'Nervür', floor: 'concrete', pts: rect(0, 0, 400, 300), st: 'ribbed', ribS: 60, ribW: 15 }, true);
  assert.ok(ribSvg.includes('<path d="M'), 'ribbed slab draws projection path');
  assert.ok(ribSvg.includes('stroke-dasharray'), 'rib projection lines are dashed');

  const wafSvg = env.slabSvg({ id: 's2', name: 'Kaset', floor: 'concrete', pts: rect(0, 0, 400, 300), st: 'waffle', ribS: 60, ribW: 15 }, false);
  assert.ok((wafSvg.match(/M\d/g) || []).length > (ribSvg.match(/M\d/g) || []).length, 'waffle slab draws both rib directions');

  // white-paper export mode works and never hardcodes plan hex colors
  env.ui.exporting = true;
  const expSvg = env.slabSvg({ id: 's2', name: 'Kaset', floor: 'concrete', pts: rect(0, 0, 400, 300), st: 'waffle' }, false);
  assert.ok(expSvg.includes('<path d="M'));
  assert.doesNotMatch(fnSrc('slabRibLinesSvg'), /#[0-9a-f]{6}/i, 'slabRibLinesSvg must use pal() only');
});

test('(7) app.js wiring: normalizeProject, build3D merged ribs geometry, and panel controls', () => {
  assert.match(fnSrc('normalizeProject'), /cleanSlabStruct\s*\(\s*s\s*\)/);
  assert.match(fnSrc('build3D'), /slabRibsGeo3D\s*\(\s*s\s*,\s*holes\s*,\s*sp\s*\)/);
  assert.match(fnSrc('build3D'), /userData\.slabRibs\s*=\s*true/);
  assert.match(fnSrc('slabRibsGeo3D'), /THREE\.ShapeUtils\.triangulateShape/);
  assert.match(fnSrc('slabRibsGeo3D'), /new THREE\.BufferGeometry\(\)/);

  const rp = fnSrc('renderProps');
  for (const field of ['st', 'topT', 'ribH', 'ribW', 'ribS', 'ribS2', 'ribAng']) {
    assert.match(rp, new RegExp(`'slab'\\s*,\\s*'${field}'`), `renderProps exposes slab.${field}`);
  }
  const ap = fnSrc('applyProp');
  assert.match(ap, /cleanSlabStruct\s*\(\s*o\s*\)/);
});

test('(8) MCP stdio: add_slab, update_object, summarize and validation for structural slabs', async t => {
  const c = mcpClient();
  t.after(() => c.stop());

  await c.call('initialize', {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'slab-struct-test', version: '1' },
  });
  assert.ok(!(await c.tool('new_project', { name: 'Slab Struct Test' })).err);

  // Add a ribbed slab
  const r1 = await c.tool('add_slab', {
    name: 'Tavan Nervür',
    pts: rect(0, 0, 600, 400),
    offset: 270,
    slabType: 'ribbed',
    toppingThickness: 8,
    ribDepth: 30,
    ribWidth: 14,
    ribSpacing: 65,
    ribAngle: 45,
  });
  assert.ok(!r1.err, r1.text);
  assert.ok(r1.text.includes('ribbed'), r1.text);

  // Add a waffle slab with rectangular coffers
  const r2 = await c.tool('add_slab', {
    name: 'Kaset Döşeme',
    pts: rect(0, 500, 800, 1100),
    slabType: 'waffle',
    ribSpacing: 80,
    ribSpacing2: 100,
  });
  assert.ok(!r2.err, r2.text);

  const proj = JSON.parse((await c.tool('get_project', {})).text);
  const s1 = proj.floors[0].slabs[0];
  const s2 = proj.floors[0].slabs[1];
  assert.strictEqual(s1.st, 'ribbed');
  assert.strictEqual(s1.topT, 8);
  assert.strictEqual(s1.ribH, 30);
  assert.strictEqual(s1.ribW, 14);
  assert.strictEqual(s1.ribS, 65);
  assert.strictEqual(s1.ribAng, 45);
  assert.strictEqual(s2.st, 'waffle');
  assert.strictEqual(s2.ribS, 80);
  assert.strictEqual(s2.ribS2, 100);

  const sum = await c.tool('summarize', {});
  assert.ok(!sum.err, sum.text);
  assert.ok(sum.text.includes('ribbed (top=8+rib=30=38 cm'), sum.text);
  assert.ok(sum.text.includes('waffle') && sum.text.includes('80×100 cm'), sum.text);

  // Update ribbed back to solid via update_object -> structural fields cleared
  const u1 = await c.tool('update_object', { id: s1.id, props: { slabType: 'solid' } });
  assert.ok(!u1.err, u1.text);
  const proj2 = JSON.parse((await c.tool('get_project', {})).text);
  assert.ok(!('st' in proj2.floors[0].slabs[0]) && !('ribS' in proj2.floors[0].slabs[0]));

  // Invalid slabType rejected
  const bad = await c.tool('add_slab', { pts: rect(0, 0, 200, 200), slabType: 'invalid' });
  assert.ok(bad.err, 'unknown slabType should error');
});
