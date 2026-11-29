/* Shared object-action registry (#217) & empty-space context menu / paste-at-cursor (#218).
   Runs the real OBJ_ACTIONS, actionCtx, kindActionsFor, groupActionsFor, editActionsFor,
   xformActionsFor, layerActionsFor, canvasActionsFor, panelBtnHtml, ctxBtnHtml, clipCenter,
   and paste cut directly out of app.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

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
    let _lang = lang, _uid = 0, _commits = 0, _refreshes = 0, _pasteN = 0;
    const L = (tr, en) => _lang === 'tr' ? tr : en;
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const uid = () => 'id_' + (++_uid);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const wLen = w => dist(w.a, w.b);
    const commit = () => { _commits++; };
    const refresh = () => { _refreshes++; };
    const renderProps = () => {};
    ${lineSrc("picon")}
    ${block('const PICON = {', '\n};')}
    const toast = () => {};
    const schedBuild3D = () => {};
    const refreshSel3D = () => {};
    const sync3DFloors = () => {};
    const set3DCam = () => {};
    const fit = () => {};
    const copySel = () => {};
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
    const xfHp = () => {};
    const nextSectionName = () => 'B';
    const nextAxisName = () => '2';
    const isLocked = o => !!(o && o.lock);
    const pickable = id => !!(find(id) && !find(id).o.hidden);
    const allPickableIds = () => {
      const f = F(), ids = [];
      for (const a in KINDS) for (const o of (f[a] || [])) if (!o.hidden) ids.push(o.id);
      return ids;
    };
    const NO_TILT_K = new Set(['stairs', 'ramp', 'roof']);
    const furnTilted = o => !!(o && !NO_TILT_K.has(o.k) && (+o.rx || +o.ry));
    const XFORM_KINDS = new Set(['wall', 'dim', 'furn', 'text', 'room', 'slab', 'void', 'sketch', 'draft', 'axis', 'zone']);
    const LAYER_ARR = { furn: 'furn', room: 'rooms', slab: 'slabs', void: 'voids', zone: 'zones', text: 'texts', sketch: 'sketches', draft: 'drafts', dim: 'dims' };
    const GROUPABLE = { wall: 1, room: 1, furn: 1, dim: 1, text: 1, slab: 1 };
    const KINDS = { walls: 'wall', ops: 'op', furn: 'furn', rooms: 'room', slabs: 'slab', voids: 'void', zones: 'zone', sections: 'section', axes: 'axis', dims: 'dim', texts: 'text', sketches: 'sketch', drafts: 'draft' };
    const AB_KINDS = new Set(['wall', 'dim', 'section', 'axis']);
    const PTS_KINDS = new Set(['room', 'slab', 'void', 'zone', 'sketch', 'draft']);
    let P = {
      v: 2, wallH: 270,
      floors: [{ id: 'fl0', name: 'F0', walls: [], ops: [], furn: [], rooms: [], slabs: [], voids: [], zones: [], sections: [], axes: [], dims: [], texts: [], sketches: [], drafts: [], groups: [] }]
    };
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
    const isCurved = w => !!(w && Math.abs(+w.bulge || 0) >= 0.5);
    const wallTopOn = w => !!(w && Array.isArray(w.top) && w.top.length >= 2);
    const wallCuts = w => w && w._cuts ? w._cuts : [];
    const isParamRoof = o => !!(o && o.type === 'roof' && o.k === 'roof' && !Array.isArray(o.faces));
    const roofP = o => ({ type: o.roofType || 'hip', hip: o.hip ?? null });
    const rampSlope = o => ({ pct: o.h > 0 && o.d > 0 ? (o.h / o.d) * 100 : 0 });
    const rampType = o => o.rampType || 'accessible';
    const roomLights = o => (F().furn || []).filter(x => x._inRoom === o.id);
    const stairVoidOf = o => o._void || null;
    const varContainer = () => ui._vc || null;
    const furnCorners = o => [{ x: o.x - (o.w || 60) / 2, y: o.y - (o.d || 60) / 2 }, { x: o.x + (o.w || 60) / 2, y: o.y + (o.d || 60) / 2 }];
    const opPos = () => null;
    const draftOutline = o => o.pts || [];
    const hiddenItems = () => {
      const out = [];
      for (const f of P.floors) for (const arr in KINDS) for (const o of (f[arr] || [])) if (o && o.hidden) out.push({ id: o.id, o, floor: f });
      return out;
    };
    ${fnSrc('unhideAll')}
    ${fnSrc('bboxOf')}
    ${fnSrc('selectionBounds')}
    ${fnSrc('clipCenter')}
    ${fnSrc('paste')}
    ${block('const OBJ_ACTIONS = [', '\n];')}
    ${lineSrc('OBJ_ACTION_MAP')}
    ${lineSrc('actVal')}
    ${fnSrc('actionCtx')}
    ${fnSrc('actLabel')}
    ${fnSrc('actionsFor')}
    ${lineSrc('kindActionsFor')}
    ${lineSrc('groupActionsFor')}
    ${lineSrc('editActionsFor')}
    ${lineSrc('xformActionsFor')}
    ${lineSrc('layerActionsFor')}
    ${lineSrc('canvasActionsFor')}
    ${fnSrc('panelBtnHtml')}
    ${fnSrc('ctxBtnHtml')}
    ${fnSrc('findObjAction')}
    ${fnSrc('runObjAction')}
    return {
      setLang: l => { _lang = l; },
      get P() { return P; }, get fi() { return fi; }, get sel() { return sel; }, set sel(v) { sel = v; },
      get ui() { return ui; }, get commits() { return _commits; }, resetCommits: () => { _commits = 0; },
      F, OBJ_ACTIONS, OBJ_ACTION_MAP, actionCtx, actLabel, kindActionsFor, groupActionsFor,
      editActionsFor, xformActionsFor, layerActionsFor, canvasActionsFor,
      panelBtnHtml, ctxBtnHtml, runObjAction, clipCenter, paste, unhideAll
    };
  `)(lang);
}

test('kind-specific actions match between panel and right-click menu across every supported object kind', () => {
  const h = makeHarness('en');
  const hTr = makeHarness('tr');
  const f = h.F();

  const cases = [
    {
      name: 'straight wall',
      setup: () => [{ kind: 'wall', o: { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20, h: 270 } }],
      expected: ['split'],
    },
    {
      name: 'curved, sloped, intersecting, hinged wall',
      setup: () => [{ kind: 'wall', o: { id: 'w2', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20, h: 270, bulge: 40, top: [[0, 200], [400, 270]], _cuts: [200], angles: [0, 45, 90], posIdx: 0 } }],
      expected: ['split', 'splitx', 'wallstraight', 'walldetach', 'wallposNext'],
    },
    {
      name: 'two walls',
      setup: () => [
        { kind: 'wall', o: { id: 'w3', a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, t: 20, h: 270 } },
        { kind: 'wall', o: { id: 'w4', a: { x: 300, y: 50 }, b: { x: 300, y: 300 }, t: 20, h: 270 } },
      ],
      expected: ['split', 'corner'],
    },
    {
      name: 'hinged door',
      setup: () => [{ kind: 'op', o: { id: 'd1', wall: 'w1', type: 'door', w: 90, h: 210, sill: 0, flip: 0, side: 1 } }],
      expected: ['opflip', 'opside', 'savepreset'],
    },
    {
      name: 'sliding door',
      setup: () => [{ kind: 'op', o: { id: 'd2', wall: 'w1', type: 'slide', w: 160, h: 210, sill: 0, flip: 0, side: 1 } }],
      expected: ['opflip', 'savepreset'],
    },
    {
      name: 'upright furniture',
      setup: () => [{ kind: 'furn', o: { id: 'fn1', type: 'sofa3', k: 'sofa', w: 200, d: 90, h: 80, x: 100, y: 100, rot: 0 } }],
      expected: ['rot90', 'swapwd', 'tiltx', 'tilty'],
    },
    {
      name: 'tilted furniture',
      setup: () => [{ kind: 'furn', o: { id: 'fn2', type: 'cabinet', k: 'rect', w: 100, d: 50, h: 200, x: 100, y: 100, rot: 0, rx: 90 } }],
      expected: ['rot90', 'swapwd', 'tiltx', 'tilty', 'upright'],
    },
    {
      name: 'stairs with second floor',
      setup: () => {
        h.P.floors.push({ id: 'fl1', name: 'F1', walls: [], ops: [], furn: [], rooms: [], slabs: [], voids: [], zones: [], sections: [], axes: [], dims: [], texts: [], sketches: [], drafts: [] });
        return [{ kind: 'furn', o: { id: 'st1', type: 'stairs', k: 'stairs', w: 100, d: 280, h: 290, x: 200, y: 200, rot: 0 } }];
      },
      expected: ['rot90', 'stairalign', 'stairfit', 'stairup', 'stairvoid'],
    },
    {
      name: 'parametric hip roof with custom hip',
      setup: () => [{ kind: 'furn', o: { id: 'rf1', type: 'roof', k: 'roof', roofType: 'hip', hip: 0.4, w: 600, d: 400, h: 150, x: 300, y: 200, rot: 0 } }],
      expected: ['rot90', 'swapwd', 'rooffit', 'roofhipauto'],
    },
    {
      name: 'steep accessible ramp',
      setup: () => [{ kind: 'furn', o: { id: 'rmp1', type: 'ramp', k: 'ramp', rampType: 'accessible', w: 120, d: 300, h: 60, x: 150, y: 150, rot: 0 } }],
      expected: ['rot90', 'swapwd', 'rampfit'],
    },
    {
      name: 'room with lights',
      setup: () => {
        f.furn.push({ id: 'l1', type: 'lampCeil', k: 'round', _inRoom: 'r1' });
        return [{ kind: 'room', o: { id: 'r1', name: 'Living', pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }], wb: false } }];
      },
      expected: ['redetect', 'roomwb', 'roomlights_on', 'roomlights_off'],
    },
    {
      name: 'section',
      setup: () => [{ kind: 'section', o: { id: 'sc1', name: 'A', a: { x: 0, y: 100 }, b: { x: 400, y: 100 }, dir: 1 } }],
      expected: ['secflip', 'sec3d', 'secdraw'],
    },
    {
      name: 'axis',
      setup: () => [{ kind: 'axis', o: { id: 'ax1', name: '1', a: { x: 0, y: 0 }, b: { x: 0, y: 400 } } }],
      expected: ['axcopy', 'axgrid'],
    },
  ];

  for (const tc of cases) {
    const os = tc.setup();
    const ctxPanel = h.actionCtx({ os });
    const ctxMenu = h.actionCtx({ os });
    const pList = h.kindActionsFor(ctxPanel, 'panel');
    const mList = h.kindActionsFor(ctxMenu, 'ctx');

    assert.deepStrictEqual(pList.map(a => a.id), tc.expected, `${tc.name}: panel ids mismatch`);
    assert.deepStrictEqual(mList.map(a => a.id), tc.expected, `${tc.name}: menu ids mismatch`);
    assert.ok(mList.length >= 1 && mList.length <= 5, `${tc.name}: expected 1-5 kind actions, got ${mList.length}`);

    // HTML buttons emitted for both panel and ctx menu carry identical data-act values
    const pActs = pList.map(a => h.panelBtnHtml(a, ctxPanel).match(/data-act="([^"]+)"/)?.[1]);
    const mActs = mList.map(a => h.ctxBtnHtml(a, ctxMenu).match(/data-act="([^"]+)"/)?.[1]);
    assert.deepStrictEqual(pActs, mActs, `${tc.name}: data-act attributes mismatch between panel and menu`);

    // Bilingual labels are present in both EN and TR
    for (const a of mList) {
      const enLbl = h.actLabel(a, ctxMenu, 'ctx');
      const trLbl = hTr.actLabel(a, hTr.actionCtx({ os }), 'ctx');
      assert.ok(enLbl.length > 0 && trLbl.length > 0, `${tc.name}/${a.id}: missing label`);
    }
  }
});

test('group / layout actions appear in groupActionsFor for groups and merges', () => {
  const h = makeHarness('en');
  const os = [
    { kind: 'furn', o: { id: 'a', grp: 'g1', x: 0, y: 0, w: 50, d: 50, rot: 0 } },
    { kind: 'furn', o: { id: 'b', grp: 'g1', x: 100, y: 0, w: 50, d: 50, rot: 0 } },
  ];
  h.ui._vc = { type: 'group', rec: { id: 'g1', vars: [{ label: '1a' }, { label: '1b' }], idx: 0 } };
  const ctx = h.actionCtx({ os });
  const ids = h.groupActionsFor(ctx, 'ctx').map(a => a.id);
  assert.deepStrictEqual(ids, ['group', 'ungroup', 'grpEdit', 'varNext']);

  h.ui._vc = { type: 'group', rec: { id: 'g1', vars: [], idx: 0 } };
  assert.deepStrictEqual(h.groupActionsFor(h.actionCtx({ os }), 'ctx').map(a => a.id), ['group', 'ungroup', 'grpEdit', 'varInit']);
});

test('paste at cursor centers clipboard items at world coordinates with one commit, keeping numeric and default offsets', () => {
  const h = makeHarness('en');
  const f = h.F();
  const s1 = { id: 'f1', type: 'armchair', k: 'rect', w: 80, d: 80, h: 75, x: 100, y: 100, rot: 0 };
  const s2 = { id: 'f2', type: 'armchair', k: 'rect', w: 80, d: 80, h: 75, x: 200, y: 200, rot: 0 };
  f.furn.push(s1, s2);
  h.ui.clip = [
    { kind: 'furn', o: JSON.parse(JSON.stringify(s1)) },
    { kind: 'furn', o: JSON.parse(JSON.stringify(s2)) },
  ];

  // Center of s1 + s2 is (150, 150)
  assert.deepStrictEqual(h.clipCenter(h.ui.clip), { x: 150, y: 150 });

  // Paste at cursor (600, 400) -> center should land at (600, 400), relative spacing preserved, 1 commit
  h.resetCommits();
  h.paste(false, { x: 600, y: 400 });
  assert.strictEqual(h.commits, 1, 'paste at cursor must record a single commit');
  assert.strictEqual(f.furn.length, 4);
  const p1 = f.furn[2], p2 = f.furn[3];
  assert.strictEqual((p1.x + p2.x) / 2, 600);
  assert.strictEqual((p1.y + p2.y) / 2, 400);
  assert.strictEqual(p2.x - p1.x, 100);
  assert.strictEqual(p2.y - p1.y, 100);

  // Default paste (null) still offsets by +40 cm per paste
  h.paste(false);
  assert.strictEqual(h.commits, 2);
  assert.strictEqual(f.furn[4].x, 140);
  assert.strictEqual(f.furn[4].y, 140);

  // Numeric offset (mirror in-place copy) skips commit
  h.paste(false, 0);
  assert.strictEqual(h.commits, 2, 'numeric at=0 must not commit');
  assert.strictEqual(f.furn[6].x, 100);
});

test('empty-space canvas actions include pasteHere, selall, fit, and unhideall with disabled states & unhide behavior', () => {
  const h = makeHarness('en');
  const f = h.F();
  f.walls.push({ id: 'w1', a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, t: 20, h: 270 });
  f.furn.push({ id: 'fn1', type: 'armchair', k: 'rect', w: 80, d: 80, x: 100, y: 100, rot: 0, hidden: true });

  // Empty clipboard + 1 hidden item
  let ctx = h.actionCtx({ os: [], worldPt: { x: 500, y: 350 } });
  let cActs = h.canvasActionsFor(ctx, 'ctx');
  assert.deepStrictEqual(cActs.map(a => a.id), ['pasteHere', 'selall', 'fit', 'unhideall']);
  assert.strictEqual(h.OBJ_ACTION_MAP.pasteHere.disabled(ctx), true, 'pasteHere disabled when clipboard is empty');
  assert.strictEqual(h.OBJ_ACTION_MAP.unhideall.disabled(ctx), false, 'unhideall enabled when hidden items exist');
  assert.match(h.actLabel(h.OBJ_ACTION_MAP.unhideall, ctx, 'ctx'), /\(1\)/);

  // Executing unhideall restores the hidden item
  h.runObjAction('unhideall', { worldPt: { x: 500, y: 350 } });
  assert.strictEqual('hidden' in f.furn[0], false);

  // Executing selall selects all pickable items
  h.runObjAction('selall');
  assert.deepStrictEqual(h.sel, ['w1', 'fn1']);

  // With non-empty clipboard and empty selection, pasteHere pastes at worldPt
  h.sel = [];
  h.ui.clip = [{ kind: 'furn', o: { id: 'fn1', type: 'armchair', k: 'rect', w: 80, d: 80, x: 100, y: 100, rot: 0 } }];
  ctx = h.actionCtx({ os: [], worldPt: { x: 500, y: 350 } });
  assert.strictEqual(h.OBJ_ACTION_MAP.pasteHere.disabled(ctx), false);
  h.runObjAction('pasteHere', { os: [], worldPt: { x: 500, y: 350 } });
  assert.strictEqual(f.furn.length, 2);
  assert.strictEqual(f.furn[1].x, 500);
  assert.strictEqual(f.furn[1].y, 350);
});
