/* AI chatbot photo-to-plan prompt and dry-run JSON checker tests.
   Cuts the real checkPlanJson (with extractPlanJson / jsonSyntaxLoc) and aiPlanPrompt
   out of app.js via fnSrcOf and runs them against stubbed L / BYID / CATALOG. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf } = require('./helpers/repo');

const src = read('app.js');

function makeEnv(langMode = 'en') {
  const CATALOG = [
    { id: 'sofa3', name: '3 Kişilik Koltuk', en: '3-Seat Sofa', icon: '🛋️', k: 'sofa', w: 210, d: 90, h: 80, color: '#6366f1' },
    { id: 'bed2', name: 'Çift Kişilik Yatak', en: 'Double Bed', icon: '🛏️', k: 'bed', w: 180, d: 210, h: 90, color: '#818cf8' },
    { id: 'table4', name: '4 Kişilik Masa', en: '4-Seat Table', icon: '🪑', k: 'rect', w: 140, d: 90, h: 75, color: '#a16207' },
    { id: 'ceil1', name: 'Tavan Lambası', en: 'Ceiling Lamp', icon: '💡', k: 'round', w: 40, d: 40, h: 15, color: '#fde047' },
    { id: 'poly1', name: 'Köşe Ünite', en: 'Poly Unit', icon: '📐', k: 'poly', w: 120, d: 120, h: 75, color: '#94a3b8', pts: [{ x: -60, y: -60 }, { x: 60, y: -60 }, { x: 60, y: 60 }, { x: -60, y: 60 }], extra: { tag: 'from-extra' } },
  ];
  const BYID = Object.fromEntries(CATALOG.map(c => [c.id, c]));
  const L = (tr, en) => (langMode === 'tr' ? tr : en);
  let seq = 0;
  const uid = () => 'id' + (++seq);
  const itemName = d => (langMode === 'tr' ? d.name : (d.en || d.name));
  const curFloorH = () => 270;
  const wallLen = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const CAT_PARTS = { sofa3: (w, d, h) => [{ type: 'box', x: 0, y: 0, z: 0, w, d, h }] };
  const PARTS_V = 1;
  const CAT_ELEV = { table4: 12 };
  const LIGHT_DEFS = { ceil1: { mount: 'ceil', kind: 'point', lm: 800 } };
  const cleanParts = o => o;
  const roofDefaults = o => o;
  return new Function('L', 'BYID', 'CATALOG', 'uid', 'itemName', 'curFloorH', 'wallLen', 'CAT_PARTS', 'PARTS_V', 'CAT_ELEV', 'LIGHT_DEFS', 'cleanParts', 'roofDefaults', `
    ${constLineOf(src, 'esc')}
    ${constLineOf(src, 'clamp')}
    ${constLineOf(src, 'ROOMCOL')}
    ${constLineOf(src, 'KINDS')}
    ${fnSrcOf(src, 'ceilElev')}
    ${fnSrcOf(src, 'mkFurn')}
    ${fnSrcOf(src, 'extractPlanJson')}
    ${fnSrcOf(src, 'jsonSyntaxLoc')}
    ${fnSrcOf(src, 'checkPlanJson')}
    ${fnSrcOf(src, 'aiPlanPrompt')}
    ${fnSrcOf(src, 'hydrateAiPlan')}
    ${fnSrcOf(src, 'renderAiCheckResult')}
    return { extractPlanJson, checkPlanJson, aiPlanPrompt, hydrateAiPlan, renderAiCheckResult };
  `)(L, BYID, CATALOG, uid, itemName, curFloorH, wallLen, CAT_PARTS, PARTS_V, CAT_ELEV, LIGHT_DEFS, cleanParts, roofDefaults);
}

const env = makeEnv('en');

function validFloor() {
  return {
    name: 'Ground Floor',
    walls: [
      { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20, h: 270 },
      { id: 'w2', a: { x: 400, y: 0 }, b: { x: 400, y: 300 }, t: 20, h: 270 },
      { id: 'w3', a: { x: 400, y: 300 }, b: { x: 0, y: 300 }, t: 20, h: 270 },
      { id: 'w4', a: { x: 0, y: 300 }, b: { x: 0, y: 0 }, t: 20, h: 270 },
    ],
    ops: [
      { id: 'd1', wall: 'w3', d: 200, w: 90, h: 210, sill: 0, type: 'door', side: 1, flip: 0 },
      { id: 'win1', wall: 'w1', d: 200, w: 120, h: 120, sill: 90, type: 'window', side: 1, flip: 0 },
    ],
    rooms: [
      { id: 'r1', name: 'Living Room', pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] },
    ],
    furn: [
      { id: 'f1', type: 'sofa3', x: 200, y: 70, rot: 0, w: 210, d: 90 },
    ],
  };
}

test('aiPlanPrompt worked example extracts cleanly and passes checkPlanJson with zero errors and warnings', () => {
  const prompt = env.aiPlanPrompt();
  assert.match(prompt, /centimetres/i);
  assert.match(prompt, /Y increases down/i);
  assert.match(prompt, /sofa3 \(3-Seat Sofa\)/);
  assert.match(prompt, /Label rooms .* in English/);

  const promptTr = makeEnv('tr').aiPlanPrompt();
  assert.match(promptTr, /Label rooms .* in Turkish/);

  const m = /```json\s*([\s\S]*?)```/.exec(prompt);
  assert.ok(m, 'prompt must contain a fenced json worked example');
  const res = env.checkPlanJson(m[0]);
  assert.deepStrictEqual(res.errors, []);
  assert.deepStrictEqual(res.warnings, []);
  assert.ok(res.plan && res.plan.floors.length === 1);
  // passing the full prompt (prose + worked example) also extracts and passes
  assert.deepStrictEqual(env.checkPlanJson(prompt).errors, []);
});

test('strips ```json fence and surrounding prose, even when prose contains braces', () => {
  const payload = { v: 2, name: 'Apt', wallT: 20, wallH: 270, floors: [validFloor()] };
  const reply = [
    'Sure! Here is the plan in {cm} units:',
    '```json',
    JSON.stringify(payload, null, 2),
    '```',
    'Let me know if you want changes {like adding a balcony}.',
  ].join('\n');

  const res = env.checkPlanJson(reply);
  assert.deepStrictEqual(res.errors, []);
  assert.deepStrictEqual(res.warnings, []);
  assert.strictEqual(res.plan.name, 'Apt');
  assert.strictEqual(res.plan.floors[0].walls.length, 4);
});

test('wraps a single-floor { walls: [...] } object into a project', () => {
  const single = validFloor();
  const res = env.checkPlanJson(JSON.stringify(single));
  assert.deepStrictEqual(res.errors, []);
  assert.deepStrictEqual(res.warnings, []);
  assert.ok(Array.isArray(res.plan.floors) && res.plan.floors.length === 1);
  assert.strictEqual(res.plan.floors[0].walls.length, 4);
});

test('reports readable syntax errors with line/column and rejects empty or wrong root shapes', () => {
  const empty = env.checkPlanJson('   ');
  assert.strictEqual(empty.plan, null);
  assert.strictEqual(empty.errors[0].path, '');

  const badJson = env.checkPlanJson('{\n  "floors": [\n    {"a": 1,}\n  ]\n}');
  assert.strictEqual(badJson.plan, null);
  assert.strictEqual(badJson.errors.length, 1);
  assert.strictEqual(badJson.errors[0].path, '');
  assert.match(badJson.errors[0].msg, /line \d+, column \d+/);

  const trSyntax = makeEnv('tr').checkPlanJson('{\n  "a": 1,\n}');
  assert.match(trSyntax.errors[0].msg, /satır \d+, sütun \d+/);

  const wrongRoot = env.checkPlanJson('{"hello": 1}');
  assert.strictEqual(wrongRoot.plan, null);
  assert.strictEqual(wrongRoot.errors.length, 1);
  assert.strictEqual(wrongRoot.errors[0].path, '');
});

test('checks required numeric coordinates, positive t/h, and zero-length walls with exact paths', () => {
  const f = validFloor();
  f.walls[3].a.x = 'bad';
  f.walls[0].t = 0;
  f.walls[1].h = -10;
  f.walls[2].b = { x: 400, y: 300 }; // same as w3.a -> zero-length wall
  f.furn[0].x = null;

  const res = env.checkPlanJson(JSON.stringify({ floors: [f] }));
  const paths = res.errors.map(e => e.path);
  assert.ok(paths.includes('floors[0].walls[3].a.x'), 'missing/bad wall coord path: ' + paths);
  assert.ok(paths.includes('floors[0].walls[0].t'), 'non-positive t path: ' + paths);
  assert.ok(paths.includes('floors[0].walls[1].h'), 'non-positive h path: ' + paths);
  assert.ok(paths.includes('floors[0].walls[2]'), 'zero-length wall path: ' + paths);
  assert.ok(paths.includes('floors[0].furn[0].x'), 'bad furn coord path: ' + paths);
});

test('checks openings: wall ref on same floor, d bounds, unknown type, and wider-than-wall warning', () => {
  const f0 = validFloor();
  const f1 = {
    name: 'Upper',
    walls: [{ id: 'uw1', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, t: 20, h: 270 }],
    ops: [],
    rooms: [],
    furn: [],
  };
  f0.ops = [
    { id: 'o0', wall: 'uw1', d: 50, w: 90, h: 210, sill: 0, type: 'door' },      // wall on wrong floor
    { id: 'o1', wall: 'w1', d: 450, w: 90, h: 210, sill: 0, type: 'door' },      // d > wall length (400)
    { id: 'o2', wall: 'w1', d: -5, w: 90, h: 210, sill: 0, type: 'unknown' },    // d < 0 + unknown type
    { id: 'o3', wall: 'w2', d: 150, w: 350, h: 120, sill: 90, type: 'window' },  // w (350) > wall length (300) -> warning
  ];

  const res = env.checkPlanJson(JSON.stringify({ floors: [f0, f1] }));
  const errPaths = res.errors.map(e => e.path);
  const warnPaths = res.warnings.map(w => w.path);
  assert.ok(errPaths.includes('floors[0].ops[0].wall'), 'cross-floor wall ref: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].ops[1].d'), 'd > length: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].ops[2].d'), 'd < 0: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].ops[2].type'), 'unknown op type: ' + errPaths);
  assert.ok(warnPaths.includes('floors[0].ops[3].w'), 'opening wider than wall warning: ' + warnPaths);
});

test('checks duplicate ids and rooms with fewer than 3 points', () => {
  const f = validFloor();
  f.walls[1].id = 'w1';
  f.ops[0].wall = 'w1';
  f.ops[1].id = 'd1';
  f.rooms[0].pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }];

  const res = env.checkPlanJson(JSON.stringify({ floors: [f] }));
  const errPaths = res.errors.map(e => e.path);
  assert.ok(errPaths.includes('floors[0].walls[1].id'), 'duplicate wall id: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].ops[1].id'), 'duplicate op id: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].rooms[0].pts'), 'room < 3 pts: ' + errPaths);
});

test('warns on unknown furn type, coordinates beyond +-100000, and nearly-meeting wall endpoints', () => {
  const f = {
    name: 'Test',
    walls: [
      { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20, h: 270 },
      { id: 'w2', a: { x: 401.2, y: 0 }, b: { x: 401.2, y: 300 }, t: 20, h: 270 }, // 1.2 cm gap from w1.b
      { id: 'w3', a: { x: 120000, y: 0 }, b: { x: 120300, y: 0 }, t: 20, h: 270 }, // beyond +-100000
    ],
    ops: [],
    rooms: [],
    furn: [
      { id: 'f1', type: 'grand_piano', x: 200, y: -100500, rot: 0, w: 150, d: 150 },
    ],
  };

  const res = env.checkPlanJson(JSON.stringify({ floors: [f] }));
  assert.deepStrictEqual(res.errors, []);
  const warnPaths = res.warnings.map(w => w.path);
  assert.ok(warnPaths.includes('floors[0].walls[1].a'), 'near-meeting endpoints warning: ' + warnPaths);
  assert.ok(warnPaths.includes('floors[0].walls[2].a.x'), 'coord > 100000 warning: ' + warnPaths);
  assert.ok(warnPaths.includes('floors[0].walls[2].b.x'), 'coord > 100000 warning: ' + warnPaths);
  assert.ok(warnPaths.includes('floors[0].furn[0].y'), 'coord < -100000 warning: ' + warnPaths);
  assert.ok(warnPaths.includes('floors[0].furn[0].type'), 'unknown furn type warning: ' + warnPaths);
  const furnWarn = res.warnings.find(w => w.path === 'floors[0].furn[0].type');
  assert.match(furnWarn.msg, /generic box/i);
});

test('extractPlanJson chooses the largest fenced code block when several are present', () => {
  const realPlan = { v: 2, name: 'Big Plan', wallT: 20, wallH: 270, floors: [validFloor()] };
  const reply = [
    'First a tiny snippet:',
    '```json',
    '{"note":"tiny"}',
    '```',
    'And here is the full plan:',
    '```json',
    JSON.stringify(realPlan, null, 2),
    '```',
    'Plus a small trailing note:',
    '```',
    '{"end":true}',
    '```',
  ].join('\n');

  const extracted = env.extractPlanJson(reply);
  assert.strictEqual(JSON.parse(extracted).name, 'Big Plan');
  const res = env.checkPlanJson(reply);
  assert.deepStrictEqual(res.errors, []);
  assert.strictEqual(res.plan.name, 'Big Plan');
});

test('checkPlanJson flags coordinates beyond +-1000000 and oversized wall/furn dimensions as errors', () => {
  const f = validFloor();
  f.walls[0].a.x = 1000001;
  f.walls[1].b.y = -1000001;
  f.walls[2].t = 1001;
  f.walls[3].h = 10001;
  f.furn[0].w = 10001;
  f.furn[0].d = 10001;
  f.furn[0].h = 10001;
  f.furn.push({ id: 'f2', type: 'table4', x: 1000000, y: -1000000, rot: 0, w: 10000, d: 10000, h: 10000 });
  f.walls.push({ id: 'w5', a: { x: 0, y: 500 }, b: { x: 200, y: 500 }, t: 1000, h: 10000 });

  const res = env.checkPlanJson(JSON.stringify({ floors: [f] }));
  const errPaths = res.errors.map(e => e.path);
  const warnPaths = res.warnings.map(w => w.path);
  assert.ok(errPaths.includes('floors[0].walls[0].a.x'), 'coord > 1000000 error: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].walls[1].b.y'), 'coord < -1000000 error: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].walls[2].t'), 'wall t > 1000 error: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].walls[3].h'), 'wall h > 10000 error: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].furn[0].w'), 'furn w > 10000 error: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].furn[0].d'), 'furn d > 10000 error: ' + errPaths);
  assert.ok(errPaths.includes('floors[0].furn[0].h'), 'furn h > 10000 error: ' + errPaths);
  assert.ok(!errPaths.includes('floors[0].furn[1].x'), '1000000 is warning, not error');
  assert.ok(warnPaths.includes('floors[0].furn[1].x'), '1000000 stays warning');
  assert.ok(!errPaths.includes('floors[0].walls[4].t'), 'wall t=1000 allowed');
  assert.ok(!errPaths.includes('floors[0].walls[4].h'), 'wall h=10000 allowed');
});

test('checkPlanJson near-miss spatial hash checks 20000 disjoint walls in < 1500 ms and reports cell-boundary pairs once', () => {
  // Cell boundary check: 1.9 and 2.5 are in adjacent 2-cm cells (0 and 1), 0.6 cm apart
  const boundary = {
    floors: [{
      walls: [
        { id: 'wa', a: { x: 0, y: 0 }, b: { x: 1.9, y: 0 }, t: 20, h: 270 },
        { id: 'wb', a: { x: 2.5, y: 0 }, b: { x: 200, y: 0 }, t: 20, h: 270 },
      ],
    }],
  };
  const bRes = env.checkPlanJson(JSON.stringify(boundary));
  assert.deepStrictEqual(bRes.errors, []);
  assert.strictEqual(bRes.warnings.length, 1);
  assert.strictEqual(bRes.warnings[0].path, 'floors[0].walls[1].a');
  assert.match(bRes.warnings[0].msg, /walls\[0\]\.b/);

  const walls = [];
  for (let i = 0; i < 20000; i++) {
    const x = (i % 200) * 500;
    const y = Math.floor(i / 200) * 500;
    walls.push({ id: 'w' + i, a: { x, y }, b: { x: x + 200, y }, t: 20, h: 270 });
  }
  const payload = JSON.stringify({ floors: [{ walls }] });
  const t0 = performance.now();
  const res = env.checkPlanJson(payload);
  const dt = performance.now() - t0;
  assert.deepStrictEqual(res.errors, []);
  assert.deepStrictEqual(res.warnings, []);
  assert.ok(dt < 1500, `20000 walls took ${dt.toFixed(1)} ms (expected < 1500 ms)`);
});

test('renderAiCheckResult caps list at 50 rows (errors first) with a muted +N more row', () => {
  const errors = Array.from({ length: 30 }, (_, i) => ({ path: `e[${i}]`, msg: `err ${i}` }));
  const warnings = Array.from({ length: 35 }, (_, i) => ({ path: `w[${i}]`, msg: `warn ${i}` }));
  const box = { innerHTML: '' };
  env.renderAiCheckResult(box, { errors, warnings });
  const errCount = (box.innerHTML.match(/class="ai-check-err"/g) || []).length;
  const warnCount = (box.innerHTML.match(/class="ai-check-warn"/g) || []).length;
  assert.strictEqual(errCount, 30);
  assert.strictEqual(warnCount, 20);
  assert.match(box.innerHTML, /<li class="[^"]*muted[^"]*">\+15 more<\/li>/);

  const trBox = { innerHTML: '' };
  makeEnv('tr').renderAiCheckResult(trBox, { errors, warnings });
  assert.match(trBox.innerHTML, /\+15 daha/);
});

test('hydrateAiPlan builds catalogue items via mkFurn, rejects constructor/k override, computes ceiling elev, and clamps op.d', () => {
  const plan = {
    v: 2,
    wallT: 20,
    wallH: 270,
    floors: [{
      name: 'Tall Floor',
      wallH: 360,
      walls: [
        { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20, h: 360 },
        { id: 'w2', a: { x: 0, y: 200 }, b: { x: 60, y: 200 }, t: 20, h: 360 },
      ],
      ops: [
        { id: 'd1', wall: 'w1', d: 10, w: 90, type: 'door' },      // clamps to w/2 = 45
        { id: 'd2', wall: 'w1', d: 390, w: 90, type: 'door' },     // clamps to 400 - 45 = 355
        { id: 'd3', wall: 'w2', d: 5, w: 90, type: 'door' },       // wider than wall (60) -> 30
      ],
      rooms: [{ id: 'r1', name: 'Hall', pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }] }],
      furn: [
        { id: 'f1', type: 'sofa3', x: 100, y: 100, k: 'round' },
        { id: 'f2', type: 'poly1', x: 150, y: 100 },
        { id: 'f3', type: 'table4', x: 200, y: 100 },
        { id: 'f4', type: 'ceil1', x: 250, y: 100 },
        { id: 'f5', type: 'constructor', x: 300, y: 100 },
      ],
    }],
  };

  const out = env.hydrateAiPlan(plan);
  const f = out.floors[0];
  assert.strictEqual(f.ops[0].d, 45);
  assert.strictEqual(f.ops[1].d, 355);
  assert.strictEqual(f.ops[2].d, 30);

  // sofa3: k cannot be overridden by AI, parts/pbase come from mkFurn
  assert.strictEqual(f.furn[0].k, 'sofa');
  assert.ok(Array.isArray(f.furn[0].parts) && f.furn[0].pbase.w === 210);
  // poly1: extra and pts from mkFurn
  assert.strictEqual(f.furn[1].k, 'poly');
  assert.strictEqual(f.furn[1].tag, 'from-extra');
  assert.strictEqual(f.furn[1].pts.length, 4);
  // table4: CAT_ELEV
  assert.strictEqual(f.furn[2].elev, 12);
  // ceil1: ceiling mount uses floor height fh=360 (360 - 15 = 345), not curFloorH()=270
  assert.strictEqual(f.furn[3].mount, 'ceil');
  assert.strictEqual(f.furn[3].elev, 345);
  // "constructor": generic box, not Object.prototype.constructor
  assert.strictEqual(f.furn[4].k, 'rect');
  assert.strictEqual(f.furn[4].w, 60);
});
