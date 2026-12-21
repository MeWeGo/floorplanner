/* Cross-floor exact paste & Paste in place (#244).
   Runs the real copySel / paste / xfHp / OBJ_ACTIONS / cmdList / cmdFilter cut directly out of app.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, matchBracket } = require('./helpers/repo');

const src = read('app.js');
const fnSrc = name => fnSrcOf(src, name);
const block = (from, to) => {
  const i = src.indexOf(from);
  assert.ok(i >= 0, 'missing block start: ' + from);
  const j = src.indexOf(to, i);
  assert.ok(j >= 0, 'missing block end: ' + to);
  return src.slice(i, j + to.length);
};
const lineSrc = name => {
  const start = src.indexOf('const ' + name);
  assert.ok(start >= 0, name + ' is gone from app.js');
  return src.slice(start, src.indexOf('\n', start));
};

function makeHarness(lang = 'en') {
  return new Function('lang', `
    let _lang = lang, _uid = 0, _commits = 0, _refreshes = 0, _builds3d = 0;
    const L = (tr, en) => _lang === 'tr' ? tr : en;
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const uid = () => 'id_' + (++_uid);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const wLen = w => dist(w.a, w.b);
    const commit = () => { _commits++; };
    const refresh = () => { _refreshes++; };
    const renderProps = () => {};
    const toast = () => {};
    const syncTouchBar = () => {};
    const schedBuild3D = () => { _builds3d++; };
    const refreshSel3D = () => {};
    const set3DCam = () => {};
    const fit = () => {};
    const toggleLockSel = () => {};
    const hideSel = () => {};
    const deleteSel = () => {};
    const flipSel = () => {};
    const setTool = () => {};
    const scaleSelPrompt = () => {};
    const reorderSel = () => {};
    const groupSel = () => {};
    const ungroupSel = () => {};
    const savePresetSel = () => {};
    const axisGridPrompt = () => {};
    const archModal = () => {};
    const show3D = () => {};
    const applySecClip = () => {};
    const lookAtSection = () => {};
    const varAction = () => {};
    const unhideAll = () => {};
    const nextSectionName = () => 'B';
    const nextAxisName = () => '2';
    const isLocked = o => !!(o && o.lock);
    const pickable = id => !!(find(id) && !find(id).o.hidden);
    const allPickableIds = () => [];
    const NO_TILT_K = new Set(['stairs', 'ramp', 'roof']);
    const furnTilted = () => false;
    const XFORM_KINDS = new Set(['wall', 'dim', 'furn', 'text', 'room', 'slab', 'void', 'sketch', 'draft', 'axis', 'zone']);
    const LAYER_ARR = { furn: 'furn', room: 'rooms', slab: 'slabs', void: 'voids', zone: 'zones', text: 'texts', sketch: 'sketches', draft: 'drafts', dim: 'dims' };
    const GROUPABLE = { wall: 1, room: 1, furn: 1, dim: 1, text: 1, slab: 1 };
    const KINDS = { walls: 'wall', ops: 'op', furn: 'furn', rooms: 'room', slabs: 'slab', voids: 'void', zones: 'zone', sections: 'section', axes: 'axis', dims: 'dim', texts: 'text', sketches: 'sketch', drafts: 'draft' };
    const AB_KINDS = new Set(['wall', 'dim', 'section', 'axis']);
    const PTS_KINDS = new Set(['room', 'slab', 'void', 'zone', 'sketch', 'draft']);
    const mkFloor = (id, name) => ({ id, name, walls: [], ops: [], furn: [], rooms: [], slabs: [], voids: [], zones: [], sections: [], axes: [], dims: [], texts: [], sketches: [], drafts: [], groups: [] });
    let P = { v: 2, wallH: 270, floors: [mkFloor('flA', 'Ground'), mkFloor('flB', 'Floor 1'), mkFloor('flC', 'Floor 2')] };
    let fi = 0, sel = [], pasteN = 0, T3 = null;
    const ui = { clip: [], view3d: false, secCut: null, grpEdit: null };
    const F = () => P.floors[fi];
    const find = id => {
      const f = F();
      for (const arr in KINDS) {
        const o = (f[arr] || []).find(x => x.id === id);
        if (o) return { kind: KINDS[arr], arr, o, floor: f, floorIdx: fi };
      }
      return null;
    };
    const findAnyFloor = find;
    const selObjs = () => sel.map(id => find(id)).filter(Boolean);
    const curFloorPitch = () => 290;
    const isCurved = () => false;
    const wallTopOn = () => false;
    const wallCuts = () => [];
    const isParamRoof = () => false;
    const roofP = () => ({ type: 'hip', hip: null });
    const rampSlope = () => ({ pct: 0 });
    const rampType = () => 'accessible';
    const roomLights = () => [];
    const stairVoidOf = () => null;
    const varContainer = () => null;
    const hiddenItems = () => [];
    const furnCorners = o => [{ x: o.x - (o.w || 60) / 2, y: o.y - (o.d || 60) / 2 }, { x: o.x + (o.w || 60) / 2, y: o.y + (o.d || 60) / 2 }];
    const opPos = () => null;
    const draftOutline = o => o.pts || [];
    ${fnSrc('xfHp')}
    ${fnSrc('bboxOf')}
    ${fnSrc('selectionBounds')}
    ${fnSrc('copySel')}
    ${fnSrc('clipCenter')}
    ${fnSrc('paste')}
    ${block('const OBJ_ACTIONS = [', '\n];')}
    ${lineSrc('OBJ_ACTION_MAP')}
    ${lineSrc('actVal')}
    ${fnSrc('actionCtx')}
    ${fnSrc('actLabel')}
    ${fnSrc('actionsFor')}
    ${lineSrc('editActionsFor')}
    ${lineSrc('canvasActionsFor')}
    ${fnSrc('findObjAction')}
    ${fnSrc('runObjAction')}
    return {
      get P() { return P; }, get fi() { return fi; }, set fi(v) { fi = v; },
      get sel() { return sel; }, set sel(v) { sel = v; },
      get ui() { return ui; }, get commits() { return _commits; },
      resetCommits: () => { _commits = 0; },
      F, copySel, paste, OBJ_ACTIONS, OBJ_ACTION_MAP, actionCtx, actLabel,
      editActionsFor, canvasActionsFor, runObjAction
    };
  `)(lang);
}

test('copy on Floor A + paste on Floor B lands at exact original XY (dx=0, dy=0) with ops, bellows and slope points', () => {
  const h = makeHarness('en');
  const fA = h.P.floors[0], fB = h.P.floors[1], fC = h.P.floors[2];

  const wall = {
    id: 'w1', a: { x: 123, y: 45 }, b: { x: 523, y: 45 }, t: 20, h: 270,
    bel: { a: { x: 123, y: 0 }, b: { x: 523, y: 0 } }
  };
  const door = { id: 'op1', wall: 'w1', d: 200, w: 90, h: 210, sill: 0, type: 'door', flip: 0, side: 1 };
  const room = {
    id: 'r1', name: 'Salon', color: '#e2e8f0', floor: 'wood',
    pts: [{ x: 123, y: 45 }, { x: 523, y: 45 }, { x: 523, y: 345 }, { x: 123, y: 345 }],
    hp: [{ x: 123, y: 45, z: 0 }, { x: 523, y: 345, z: -15 }]
  };
  const furn = { id: 'fn1', type: 'column', k: 'rect', w: 40, d: 40, h: 270, x: 250, y: 180, rot: 0, lock: true };
  fA.walls.push(wall);
  fA.ops.push(door);
  fA.rooms.push(room);
  fA.furn.push(furn);

  // Select wall (without explicitly selecting door), room, and furniture -> copySel should capture wall + connected door + room + furn
  h.sel = ['w1', 'r1', 'fn1'];
  h.copySel();
  assert.strictEqual(h.ui.clipFloor, 'flA', 'copySel records source floor id');
  assert.strictEqual(h.ui.clip.length, 4, 'copySel includes attached non-hidden opening on copied wall');

  // Switch to Floor B and paste (plain Ctrl+V) -> exact coordinates (dx=0, dy=0)
  h.fi = 1;
  h.resetCommits();
  h.paste(false);
  assert.strictEqual(h.commits, 1, 'cross-floor paste commits once');
  assert.strictEqual(fB.walls.length, 1);
  assert.strictEqual(fB.ops.length, 1, 'connected opening pasted with its wall');
  assert.strictEqual(fB.rooms.length, 1);
  assert.strictEqual(fB.furn.length, 1);

  const pw = fB.walls[0], pop = fB.ops[0], pr = fB.rooms[0], pf = fB.furn[0];
  assert.notStrictEqual(pw.id, wall.id, 'pasted wall gets a new id');
  assert.deepStrictEqual(pw.a, { x: 123, y: 45 });
  assert.deepStrictEqual(pw.b, { x: 523, y: 45 });
  assert.deepStrictEqual(pw.bel, { a: { x: 123, y: 0 }, b: { x: 523, y: 0 } }, 'bellows corridor keeps exact coordinates');
  assert.strictEqual(pop.wall, pw.id, 'pasted opening attaches to new wall id');
  assert.strictEqual(pop.d, 200);
  assert.deepStrictEqual(pr.pts, room.pts, 'room polygon keeps exact coordinates');
  assert.deepStrictEqual(pr.hp, room.hp, 'surface slope points keep exact coordinates');
  assert.strictEqual(pf.x, 250);
  assert.strictEqual(pf.y, 180);
  assert.strictEqual('lock' in pf, false, 'lock is stripped on copy');

  // Second plain Ctrl+V on Floor B offsets by +40 cm so duplicates do not stack invisibly
  h.paste(false);
  assert.strictEqual(fB.furn.length, 2);
  assert.strictEqual(fB.furn[1].x, 290);
  assert.strictEqual(fB.furn[1].y, 220);

  // First plain Ctrl+V on Floor C ALSO lands at exact coordinates (dx=0, dy=0)
  h.fi = 2;
  h.paste(false);
  assert.strictEqual(fC.furn.length, 1);
  assert.strictEqual(fC.furn[0].x, 250);
  assert.strictEqual(fC.furn[0].y, 180);
});

test('same-floor plain Ctrl+V keeps +40 cm offset while Paste in place pastes at exact XY and commits', () => {
  const h = makeHarness('en');
  const fA = h.P.floors[0];
  fA.furn.push({ id: 'fn1', type: 'sofa3', k: 'sofa', w: 200, d: 90, h: 80, x: 315, y: 225, rot: 0 });
  h.sel = ['fn1'];
  h.copySel();

  // Plain Ctrl+V on source floor offsets by +40 cm
  h.resetCommits();
  h.paste(false);
  assert.strictEqual(h.commits, 1);
  assert.strictEqual(fA.furn.length, 2);
  assert.strictEqual(fA.furn[1].x, 355);
  assert.strictEqual(fA.furn[1].y, 265);

  // Paste in place ('place') on same floor lands at exact original XY and commits once
  h.paste(false, 'place');
  assert.strictEqual(h.commits, 2);
  assert.strictEqual(fA.furn.length, 3);
  assert.strictEqual(fA.furn[2].x, 315);
  assert.strictEqual(fA.furn[2].y, 225);

  // Repeated Paste in place also lands at exact original XY
  h.paste(false, 'place');
  assert.strictEqual(h.commits, 3);
  assert.strictEqual(fA.furn[3].x, 315);
  assert.strictEqual(fA.furn[3].y, 225);

  // Numeric at=0 (used by mirror) stays commit-free
  h.paste(false, 0);
  assert.strictEqual(h.commits, 3);
  assert.strictEqual(fA.furn[4].x, 315);
});

test('Paste in place is wired into context menu (selection + empty space), command palette, and 2D/3D Ctrl+Shift+V', () => {
  const hEn = makeHarness('en');
  const hTr = makeHarness('tr');
  const f = hEn.F();
  f.furn.push({ id: 'fn1', type: 'chair', k: 'rect', w: 50, d: 50, h: 80, x: 100, y: 120, rot: 0 });
  hEn.sel = ['fn1'];
  hEn.copySel();

  // Edit actions in context menu include pasteInPlace when clipboard has items, not in panel toolbar
  const selCtx = hEn.actionCtx({ os: [{ kind: 'furn', o: f.furn[0] }] });
  assert.ok(hEn.editActionsFor(selCtx, 'ctx').some(a => a.id === 'pasteInPlace'));
  assert.ok(!hEn.editActionsFor(selCtx, 'panel').some(a => a.id === 'pasteInPlace'));

  // Empty-space canvas actions include pasteInPlaceCanvas when clipboard has items
  const emptyCtx = hEn.actionCtx({ os: [], worldPt: { x: 500, y: 500 } });
  assert.ok(hEn.canvasActionsFor(emptyCtx, 'ctx').some(a => a.id === 'pasteInPlaceCanvas'));
  hEn.runObjAction('pasteInPlaceCanvas', { os: [], worldPt: { x: 500, y: 500 } });
  assert.strictEqual(f.furn.length, 2);
  assert.strictEqual(f.furn[1].x, 100);
  assert.strictEqual(f.furn[1].y, 120);

  // Bilingual labels in EN and TR + shortcut Ctrl+Shift+V + command palette metadata
  const act = hEn.OBJ_ACTION_MAP.pasteInPlace;
  assert.strictEqual(act.key, 'Ctrl+Shift+V');
  assert.ok(act.cmd && act.cmd.in3d === true);
  assert.strictEqual(hEn.actLabel(act, selCtx, 'ctx'), 'Paste in place');
  assert.strictEqual(hTr.actLabel(act, hTr.actionCtx({ os: [] }), 'ctx'), 'Yerine yapıştır');

  // Keyboard handlers in both 3D and 2D route Ctrl+Shift+V to paste(false, 'place')
  const kd = src.slice(src.indexOf("window.addEventListener('keydown'"));
  const b3Start = kd.indexOf('if (ui.view3d) {');
  const b3Open = kd.indexOf('{', b3Start);
  const b3Body = kd.slice(b3Open, matchBracket(kd, b3Open) + 1);
  const b2Body = kd.slice(b3Open + b3Body.length);
  assert.match(b3Body, /k === 'v'[^\n]*e\.shiftKey\s*\?\s*'place'\s*:\s*null/, '3D Ctrl+Shift+V must paste in place');
  assert.match(b2Body, /k === 'v'[^\n]*e\.shiftKey\s*\?\s*'place'\s*:\s*null/, '2D Ctrl+Shift+V must paste in place');
});
