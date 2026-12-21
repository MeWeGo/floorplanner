/* Curtain-wall free transom heights (trY): cleaning, parsing, spacing, elevation drag, handles, panel, MCP.
   Zero-dependency test cutting real functions out of app.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf, mcpClient } = require('./helpers/repo');

const src = read('app.js');
const fnSrc = name => fnSrcOf(src, name);
const constLine = name => constLineOf(src, name);

/* ------------------------------------------------------------------
   (1) cleanTrY
   ------------------------------------------------------------------ */

test('(1) cleanTrY sorts, dedupes, rounds to 0.1, drops junk / out of 1..2000, empty -> null', () => {
  const { cleanTrY } = new Function(`
    ${constLine('TR_Y_MAX')}
    ${fnSrc('cleanTrY')}
    return { cleanTrY };
  `)();

  assert.deepStrictEqual(cleanTrY([250, 90, 90, 120.44, 120.46]), [90, 120.4, 120.5, 250]);
  assert.deepStrictEqual(cleanTrY([1, 2000]), [1, 2000]);
  assert.deepStrictEqual(cleanTrY([0, 0.9, -5, 2000.1, NaN, Infinity, 'abc', null, undefined, 150]), [150]);
  assert.strictEqual(cleanTrY([]), null);
  assert.strictEqual(cleanTrY([0, -10, 2001, 'bad']), null);
  assert.strictEqual(cleanTrY(null), null);
  assert.strictEqual(cleanTrY('90'), null);
});

/* ------------------------------------------------------------------
   (2) parseTrY
   ------------------------------------------------------------------ */

test('(2) parseTrY metric formats, decimal comma, empty and invalid input', () => {
  const { parseTrY } = new Function(`
    ${fnSrc('parseLen')}
    ${fnSrc('parseTrY')}
    return { parseTrY };
  `)();

  assert.deepStrictEqual(parseTrY('90, 230'), [90, 230]);
  assert.deepStrictEqual(parseTrY('90;230'), [90, 230]);
  assert.deepStrictEqual(parseTrY('90 230'), [90, 230]);
  assert.deepStrictEqual(parseTrY('90,5'), [90.5]);
  assert.deepStrictEqual(parseTrY('90,5; 230,25'), [90.5, 230.25]);
  assert.deepStrictEqual(parseTrY(''), []);
  assert.deepStrictEqual(parseTrY('   '), []);
  assert.deepStrictEqual(parseTrY(null), []);
  assert.strictEqual(parseTrY('90, abc'), null);
  assert.strictEqual(parseTrY('not-a-height'), null);
});

/* ------------------------------------------------------------------
   (3) curtainTransoms / curtainRows
   ------------------------------------------------------------------ */

test('(3) curtainTransoms and curtainRows: trY wins over trN/tr, >= H dropped, equal spacing fallback', () => {
  const { curtainRows, curtainTransoms } = new Function(`
    ${fnSrc('curtainRows')}
    ${fnSrc('curtainTransoms')}
    return { curtainRows, curtainTransoms };
  `)();

  // trY wins over trN and tr; heights >= H are dropped
  const wCustom = { wt: 'curtain', h: 300, trN: 5, tr: 50, trY: [80, 220, 300, 350] };
  assert.deepStrictEqual(curtainTransoms(wCustom), [80, 220]);
  assert.strictEqual(curtainRows(wCustom), 3);

  // no trY -> equal spacing via trN
  const wCount = { wt: 'curtain', h: 300, trN: 2 };
  assert.deepStrictEqual(curtainTransoms(wCount), [100, 200]);
  assert.strictEqual(curtainRows(wCount), 3);

  // no trY / trN -> spacing via tr
  const wSpacing = { wt: 'curtain', h: 300, tr: 100 };
  assert.deepStrictEqual(curtainTransoms(wSpacing), [100, 200]);
  assert.strictEqual(curtainRows(wSpacing), 3);

  // neither -> 1 row, no transoms
  assert.deepStrictEqual(curtainTransoms({ wt: 'curtain', h: 300 }), []);
  assert.strictEqual(curtainRows({ wt: 'curtain', h: 300 }), 1);
});

/* ------------------------------------------------------------------
   (4) cleanCurtain
   ------------------------------------------------------------------ */

test('(4) cleanCurtain keeps trY and deletes tr/trN; drops trY on non-curtain wall', () => {
  const { cleanCurtain } = new Function(`
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    ${constLine('TR_Y_MAX')}
    ${fnSrc('cleanTrY')}
    ${fnSrc('cleanCurtain')}
    return { cleanCurtain };
  `)();

  const wCurt = { wt: 'curtain', trY: [230, 90, 90], tr: 100, trN: 2 };
  cleanCurtain(wCurt);
  assert.deepStrictEqual(wCurt.trY, [90, 230]);
  assert.strictEqual(wCurt.tr, undefined);
  assert.strictEqual(wCurt.trN, undefined);

  // invalid/empty trY falls back to trN
  const wEmpty = { wt: 'curtain', trY: [0, -5], trN: 2 };
  cleanCurtain(wEmpty);
  assert.strictEqual(wEmpty.trY, undefined);
  assert.strictEqual(wEmpty.trN, 2);

  // non-curtain wall drops all curtain fields including trY
  const wSolid = { wt: 'solid', trY: [90, 230], tr: 100, trN: 2, mul: 120, mulN: 3 };
  cleanCurtain(wSolid);
  assert.strictEqual(wSolid.trY, undefined);
  assert.strictEqual(wSolid.tr, undefined);
  assert.strictEqual(wSolid.trN, undefined);
  assert.strictEqual(wSolid.mul, undefined);
  assert.strictEqual(wSolid.mulN, undefined);
});

/* ------------------------------------------------------------------
   (5) archApplyDrag & archHandleSvg
   ------------------------------------------------------------------ */

test('(5) archApplyDrag with handle "tr:1": converts to trY, clamps neighbours/top, restores from orig', () => {
  const { archApplyDrag } = new Function(`
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const archSnapVal = (v, step) => step > 0 ? Math.round(v / step) * step : v;
    const L = (tr, en) => en;
    const fmtLen = cm => cm + ' cm';
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const WALL_ELEV_MAX = 500;
    ${constLine('TR_Y_MAX')}
    ${fnSrc('cleanTrY')}
    ${fnSrc('curtainRows')}
    ${fnSrc('curtainTransoms')}
    ${fnSrc('archApplyDrag')}
    return { archApplyDrag };
  `)();

  const spec = { n: { x: 0, y: 1 }, O: { x: 0, y: 0 } };
  const orig = { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, h: 300, wt: 'curtain', trN: 2 };
  const o = { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, h: 300, wt: 'curtain', trN: 2 };
  const drag = { kind: 'wall', o, orig, handle: 'tr:1' };

  // dz +20 -> [100, 220], tr / trN deleted
  archApplyDrag(spec, drag, 0, 20, 0);
  assert.deepStrictEqual(o.trY, [100, 220]);
  assert.strictEqual(o.tr, undefined);
  assert.strictEqual(o.trN, undefined);

  // big negative dz cannot pass neighbour (clamped 5 cm above 100 -> 105)
  archApplyDrag(spec, drag, 0, -500, 0);
  assert.deepStrictEqual(o.trY, [100, 105]);

  // big positive dz cannot pass top (clamped 10 cm below 300 -> 290)
  archApplyDrag(spec, drag, 0, 500, 0);
  assert.deepStrictEqual(o.trY, [100, 290]);

  // second call with dz 0 restores from orig (trN: 2 -> [100, 200]) rather than accumulating from [100, 290]
  archApplyDrag(spec, drag, 0, 0, 0);
  assert.deepStrictEqual(o.trY, [100, 200]);
  assert.strictEqual(o.trN, undefined);
});

test('(5b) archHandleSvg emits data-arch-h="tr:<i>" handles and panel.js wires trY/treven', () => {
  const { archHandleSvg } = new Function(`
    ${fnSrc('archHandleSvg')}
    return { archHandleSvg };
  `)();

  const meta = {
    prims: [{
      t: 'face', id: 'w1', kind: 'wall',
      s0: 0, s1: 400, z0: 0, z1: 300, uProj: 1,
      transoms: [{ s0: 0, s1: 400, z: 100, i: 0 }, { s0: 0, s1: 400, z: 220, i: 1 }],
    }],
  };
  const svg = archHandleSvg(meta, ['w1'], 1);
  assert.ok(svg.includes('data-arch-h="tr:0"'), 'emits tr:0 handle');
  assert.ok(svg.includes('data-arch-h="tr:1"'), 'emits tr:1 handle');

  const applyPropSrc = fnSrc('applyProp');
  assert.match(applyPropSrc, /p === 'trY'[\s\S]*parseTrY[\s\S]*cleanTrY/, 'applyProp parses and cleans trY');
  assert.match(applyPropSrc, /p === 'tr'[\s\S]*delete o\.trY/, 'applyProp tr deletes trY');
  assert.match(applyPropSrc, /p === 'trN'[\s\S]*delete o\.trY/, 'applyProp trN deletes trY');
  assert.match(src, /a === 'treven'[\s\S]*?delete o\.trY/, 'treven action clears trY back to trN');
});

/* ------------------------------------------------------------------
   (6) MCP over stdio with mcpClient
   ------------------------------------------------------------------ */

test('(6) MCP: add_wall stores sorted/deduped trY, update_object trN removes trY, trY 5000 errors', async t => {
  const c = mcpClient();
  t.after(() => c.stop());

  await c.call('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'curtain-transoms-free', version: '1' },
  });
  await c.tool('new_project', { name: 'CurtainTransoms' });

  // add_wall with wt curtain and trY [250, 90, 90] stores [90, 250]
  const addRes = await c.tool('add_wall', {
    x1: 0, y1: 0, x2: 400, y2: 0, h: 300, wt: 'curtain', trY: [250, 90, 90],
  });
  assert.notStrictEqual(addRes.err, true, addRes.text);
  const wid = /([a-z0-9]{7})/.exec(addRes.text.replace(/^Added wall /, ''))[1];

  const projRes = await c.tool('get_project', {});
  assert.notStrictEqual(projRes.err, true, projRes.text);
  const proj = JSON.parse(projRes.text);
  const wallAfterAdd = proj.floors[0].walls.find(w => w.id === wid);
  assert.deepStrictEqual(wallAfterAdd.trY, [90, 250]);

  // update_object trN 3 removes trY
  const updRes = await c.tool('update_object', { id: wid, props: { trN: 3 } });
  assert.notStrictEqual(updRes.err, true, updRes.text);
  const wallAfterUpd = JSON.parse(updRes.text.slice(updRes.text.indexOf('{')));
  assert.strictEqual(wallAfterUpd.trN, 3);
  assert.strictEqual('trY' in wallAfterUpd, false);

  // trY value 5000 is an error
  const badAdd = await c.tool('add_wall', {
    x1: 0, y1: 100, x2: 400, y2: 100, wt: 'curtain', trY: [5000],
  });
  assert.strictEqual(badAdd.err, true);
});
