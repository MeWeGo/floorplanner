/* Custom mirrors in Furniture Studio (#studio-mirrors):
   PARTS-ENGINE parity (PART_MATS includes 'mirror', archMirrorPts, 4 mirror templates pass validateParts
   with 0 errors & 0 warnings), PB_MATS & FS_BLOCKS, furnModelParts keeping mirror finish on wmirror/vanity,
   mirrorPartMeta geometry/face mapping, mirrorTintHex silver vs custom tint, and studio wiring. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf, markerBlock } = require('./helpers/repo');

const src = read('app.js').replace(/\r\n/g, '\n');
const serverSrc = read('mcp/server.js').replace(/\r\n/g, '\n');

const appEngine = markerBlock(src, 'PARTS-ENGINE');
const serverEngine = markerBlock(serverSrc, 'PARTS-ENGINE');

const blocksSrc = src.slice(src.indexOf('const FS_BLOCKS = ['), src.indexOf('function pbStart('));

// Extract surfOf / SURF_PART needed by furnModelParts
const surfStart = src.indexOf('const SURF_PART =');
const surfEnd = src.indexOf('\n', src.indexOf('function furnModelParts('));

const api = new Function(`
  const L = (tr, en) => en;
  const esc = s => String(s == null ? '' : s);
  ${appEngine}
  ${constLineOf(src, 'PB_MATS')}
  ${constLineOf(src, 'hex6')}
  ${blocksSrc}
  ${fnSrcOf(src, 'hex2rgb')}
  ${constLineOf(src, 'MIRROR_NEUTRAL')}
  ${fnSrcOf(src, 'mirrorTintHex')}
  ${fnSrcOf(src, 'mirrorPartMeta')}
  return {
    PART_MATS, partMatOk, cleanPart, cleanParts, partBounds, validateParts,
    archMirrorPts, FURN_TEMPLATES, PB_MATS, FS_BLOCKS, fsBlock,
    mirrorTintHex, mirrorPartMeta, hex6,
  };
`)();

test('(1) PARTS-ENGINE matches mcp/server.js verbatim and includes mirror material + templates', () => {
  assert.strictEqual(appEngine, serverEngine, 'PARTS-ENGINE must stay verbatim identical in app.js and mcp/server.js');
  assert.ok(api.PART_MATS.includes('mirror'), 'PART_MATS must include mirror');
  assert.strictEqual(api.partMatOk('mirror'), true);
  assert.strictEqual(api.cleanPart({ type: 'box', w: 50, d: 2, h: 70, mat: 'mirror' }).mat, 'mirror');

  for (const k of ['wallMirror', 'roundMirror', 'floorMirror', 'archMirror']) {
    const t = api.FURN_TEMPLATES[k];
    assert.ok(t, `FURN_TEMPLATES.${k} must exist`);
    assert.ok(t.tr && t.en && t.w > 0 && t.d > 0 && t.h > 0, `${k} metadata valid`);
    for (const s of [0.8, 1, 1.3]) {
      const w = Math.round(t.w * s), d = Math.round(t.d * s * 10) / 10, h = Math.round(t.h * s);
      const parts = t.parts(w, d, h).map(api.cleanPart);
      assert.ok(parts.some(p => p.mat === 'mirror'), `${k} at ${s}× must contain a mirror part`);
      const res = api.validateParts({ w, d, h, parts, pbase: { w, d, h } });
      assert.strictEqual(res.ok, true, `${k} at ${s}× failed validateParts: ${res.errors.join('; ')}`);
      assert.deepStrictEqual(res.errors, [], `${k} at ${s}× unexpected errors`);
      assert.deepStrictEqual(res.warnings, [], `${k} at ${s}× unexpected warnings: ${res.warnings.join('; ')}`);
    }
  }
});

test('(2) PB_MATS and FS_BLOCKS expose mirror finish and mirror building blocks', () => {
  assert.deepStrictEqual(api.PB_MATS.mirror, ['Ayna', 'Mirror']);
  const D = { w: 80, d: 4, h: 120, color: '#8b6844' };
  for (const key of ['mirror', 'rmirror', 'amirror']) {
    const blk = api.fsBlock(key);
    assert.ok(blk, `FS_BLOCKS.${key} missing`);
    const p = api.cleanPart(blk[4](D));
    assert.strictEqual(p.mat, 'mirror', `${key} block should produce mat: mirror`);
    assert.ok(p.w > 0 && p.d > 0 && p.h > 0, `${key} sizes positive`);
  }
  const arch = api.cleanPart(api.fsBlock('amirror')[4](D));
  assert.strictEqual(arch.type, 'extrude');
  assert.strictEqual(arch.rx, 270);
  assert.ok(Array.isArray(arch.pts) && arch.pts.length >= 16);
});

test('(3) archMirrorPts generates centred closed arch polygon spanning exact w × h', () => {
  const pts = api.archMirrorPts(70, 120);
  assert.ok(pts.length >= 18);
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  assert.strictEqual(Math.min(...xs), -35);
  assert.strictEqual(Math.max(...xs), 35);
  assert.strictEqual(Math.min(...ys), -60);
  assert.strictEqual(Math.max(...ys), 60);
});

test('(4) mirrorPartMeta handles box faces, cylinder discs, extrude shapes, and ignores non-mirror / sphere', () => {
  assert.strictEqual(api.mirrorPartMeta({ type: 'box', w: 60, d: 2, h: 80, mat: 'glass' }), null);
  assert.strictEqual(api.mirrorPartMeta({ type: 'sphere', w: 20, d: 20, h: 20, mat: 'mirror' }), null);

  assert.deepStrictEqual(api.mirrorPartMeta({ type: 'box', w: 60, d: 1, h: 80, mat: 'mirror' }), {
    shape: 'rect', face: '+z', tint: 0xe8eef2
  });
  assert.deepStrictEqual(api.mirrorPartMeta({ type: 'box', w: 60, d: 80, h: 1, mat: 'mirror' }), {
    shape: 'rect', face: '+y', tint: 0xe8eef2
  });
  assert.deepStrictEqual(api.mirrorPartMeta({ type: 'box', w: 1, d: 60, h: 80, mat: 'mirror' }), {
    shape: 'rect', face: '+x', tint: 0xe8eef2
  });

  assert.deepStrictEqual(api.mirrorPartMeta({ type: 'cyl', axis: 'y', w: 70, d: 1, h: 70, mat: 'mirror' }), {
    shape: 'disc', cap: 1, tint: 0xe8eef2
  });
  assert.deepStrictEqual(api.mirrorPartMeta({ type: 'cyl', axis: 'x', w: 1, d: 70, h: 70, mat: 'mirror' }), {
    shape: 'disc', cap: -1, tint: 0xe8eef2
  });

  const pts = api.archMirrorPts(60, 100);
  const uprightPoly = api.mirrorPartMeta({ type: 'extrude', pts, w: 60, d: 100, h: 2, mat: 'mirror' });
  assert.strictEqual(uprightPoly.shape, 'poly');
  assert.strictEqual(uprightPoly.yOff, 2);

  const tiltedPoly = api.mirrorPartMeta({ type: 'extrude', pts, w: 60, d: 100, h: 2, rx: 270, mat: 'mirror' });
  assert.strictEqual(tiltedPoly.shape, 'poly');
  assert.strictEqual(tiltedPoly.yOff, 1);
});

test('(5) mirrorTintHex keeps neutral silver untouched and blends custom tints smoothly', () => {
  for (const silver of [undefined, null, '#dbeafe', '#e8eef2', '#cbd5e1', '#ffffff']) {
    assert.strictEqual(api.mirrorTintHex(silver), 0xe8eef2);
  }
  const bronze = api.mirrorTintHex('#b45309');
  assert.notStrictEqual(bronze, 0xe8eef2);
  const brR = (bronze >> 16) & 255, brG = (bronze >> 8) & 255, brB = bronze & 255;
  assert.ok(brR > brG && brG > brB, 'bronze tint should be warm-weighted');
});

test('(6) furnModelParts tags catalogue wmirror / vanity mirrors with fpMirror -> mat: mirror', () => {
  const mkFn = fnSrcOf(src, 'furnModelParts');
  assert.ok(mkFn.includes('userData: {}'), 'furnModelParts mock mesh must carry userData');
  assert.ok(mkFn.includes("fpMirror) p.mat = 'mirror'"), 'furnModelParts must preserve fpMirror as mat: mirror');
});
