/* Object snap tracking (issue #16): closing an L into a U must land exactly on
   the first wall's open end, with and without the angle lock, and say which
   reference it aligned to so the dashed guide can be drawn. Runs the real
   trackRefs()/snapPt() cut out of app.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, markerBlock } = require('./helpers/repo');

const src = read('app.js');
const start = src.indexOf('function underlayFloor('); // + underlay / mid / centre helpers (#25, #26)
const end = src.indexOf('function wallNear(');
assert.ok(start > 0 && end > start, 'trackRefs/snapPt not found in app.js');

function env(walls, opts = {}) {
  return new Function('walls', 'opts', `
    const ui = { snap: opts.snap !== false, angle: opts.angle !== false, polyPts: null };
    const view = { z: opts.z || 1 }, P = { grid: opts.grid || 10, gridType: opts.gridType || 'square' };
    const F = () => ({ walls, rooms: opts.rooms || [], slabs: opts.slabs || [], voids: opts.voids || [], drafts: opts.drafts || [], axes: opts.axes || [] });
    const layersVis = { underlay: false }, underlay = { floor: 'prev' }, KINDS = {};
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), rnd = (v, s) => Math.round(v / s) * s, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    ${markerBlock(src, 'CURVED-WALL')}
    ${fnSrcOf(src, 'snapToGrid')}
    ${src.slice(start, end)}
    return { snapPt, snapMoveDelta };`)(walls, opts);
}
const W = (ax, ay, bx, by) => ({ id: Math.random().toString(36).slice(2), a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 20 });

// L: (0,0)→(0,403)→(300,403). Third wall goes up from (300,403); the first wall's
// open end is at y=0 — off any 10 cm grid multiple of the 403 cm run.
const L = () => [W(0, 0, 0, 403), W(0, 403, 300, 403)];

test('angle lock: the vertical run stops exactly level with the first wall end', () => {
  const { snapPt } = env(L());
  const q = snapPt({ x: 301, y: 5 }, { x: 300, y: 403 }, null);
  assert.strictEqual(q.y, 0, 'length was rounded to the grid instead of tracking y=0: ' + JSON.stringify(q));
  assert.strictEqual(q.x, 300);
  assert.ok(q.guides.length === 1 && q.guides[0].from.x === 0 && q.guides[0].from.y === 0);
});

test('no angle lock: x and y lock independently, both together hit the intersection', () => {
  const { snapPt } = env([W(0, 0, 0, 403), W(0, 403, 307, 403)], { angle: false });
  const q = snapPt({ x: 305, y: 4 }, null, null);
  assert.strictEqual(q.x, 307); assert.strictEqual(q.y, 0);
  assert.strictEqual(q.guides.length, 2);
});

test('Shift or snap off disables tracking', () => {
  const { snapPt } = env(L());
  const q = snapPt({ x: 301, y: 5 }, { x: 300, y: 403 }, { shiftKey: true });
  assert.deepStrictEqual([q.x, q.y, q.guides], [301, 5, undefined]);
});

test('far from any alignment the grid still wins and no guide is shown', () => {
  const { snapPt } = env(L(), { angle: false });
  const q = snapPt({ x: 153, y: 207 }, null, null);
  assert.deepStrictEqual([q.x, q.y, q.guides.length], [150, 210, 0]);
});

test('guides are drawn in the preview and handle drags feed them', () => {
  const pv = src.slice(src.indexOf('function drawPreview'));
  assert.ok(/cur\.guides/.test(pv), 'drawPreview ignores guides');
  assert.ok(/C\.guide/.test(pv), 'drawPreview must use pal().guide rather than hardcoded guide colors');
  assert.ok(/snapPt\(raw, other, e, ign\); ui\.cur = p;/.test(src), 'wall-end handle drag does not expose guides');
});

test('move snapping (#242): off-grid vertical/horizontal drags lock dx===0 / dy===0 with orig guides', () => {
  const { snapMoveDelta } = env([]);
  // Off-grid object at (124, 200) on 10 cm grid dragged downward to (127, 450)
  const v = snapMoveDelta({ x: 124, y: 200 }, 3, 250, { shiftKey: false }, new Set());
  assert.strictEqual(v.dx, 0, 'vertical drag must keep dx === 0 even off-grid');
  assert.strictEqual(v.x, 124);
  assert.strictEqual(v.y, 450);
  assert.strictEqual(v.dy, 250);
  assert.ok(v.guides.some(g => g.kind === 'orig' && g.axis === 'x' && g.from.x === 124 && g.to.x === 124 && g.to.y === 450));

  // Off-grid object at (124, 203) dragged horizontally to (357, 207)
  const h = snapMoveDelta({ x: 124, y: 203 }, 233, 4, { shiftKey: false }, new Set());
  assert.strictEqual(h.dy, 0, 'horizontal drag must keep dy === 0 even off-grid');
  assert.strictEqual(h.y, 203);
  assert.strictEqual(h.x, 360);
  assert.ok(h.guides.some(g => g.kind === 'orig' && g.axis === 'y' && g.from.y === 203 && g.to.y === 203 && g.to.x === 360));
});

test('move snapping (#242): structural axes (vertical, horizontal, diagonal) snap and ignore self', () => {
  const axes = [
    { id: 'ax1', name: '1', a: { x: 500, y: 0 }, b: { x: 500, y: 600 } },
    { id: 'axA', name: 'A', a: { x: 0, y: 300 }, b: { x: 700, y: 300 } },
    { id: 'axD', name: 'D', a: { x: 0, y: 0 }, b: { x: 400, y: 400 } },
  ];
  const { snapMoveDelta } = env([], { axes });

  // Horizontal move from (124, 200) straight right onto vertical axis x=500 -> locks both orig Y=200 and axis X=500
  const m1 = snapMoveDelta({ x: 124, y: 200 }, 380, 3, { shiftKey: false }, new Set());
  assert.strictEqual(m1.x, 500);
  assert.strictEqual(m1.y, 200);
  assert.strictEqual(m1.dy, 0);
  assert.ok(m1.guides.some(g => g.kind === 'orig' && g.axis === 'y'));
  assert.ok(m1.guides.some(g => g.kind === 'axis' && g.axis === 'x'));

  // Diagonal move near crossing (500, 300) locks to both axes
  const m2 = snapMoveDelta({ x: 100, y: 100 }, 404, 197, { shiftKey: false }, new Set());
  assert.strictEqual(m2.x, 500);
  assert.strictEqual(m2.y, 300);
  assert.strictEqual(m2.guides.filter(g => g.kind === 'axis').length, 2);

  // Diagonal structural axis projection
  const m3 = snapMoveDelta({ x: 50, y: 100 }, 152, 98, { shiftKey: false }, new Set());
  assert.strictEqual(m3.x, 200);
  assert.strictEqual(m3.y, 200);
  assert.ok(m3.guides.some(g => g.kind === 'axis' && g.axis === 'diag'));

  // Self-snap exclusion: moving ax1 ignores ax1 itself
  const mSelf = snapMoveDelta({ x: 500, y: 0 }, 4, 200, { shiftKey: false }, new Set(['ax1']));
  assert.strictEqual(mSelf.guides.some(g => g.kind === 'axis'), false, 'moving axis must not snap to itself');
  assert.strictEqual(mSelf.dx, 0, 'moving axis still locks to its own original X');
});

test('move snapping (#242): Shift and snap-off bypass axis lock freely', () => {
  const axes = [{ id: 'ax1', name: '1', a: { x: 500, y: 0 }, b: { x: 500, y: 600 } }];
  const { snapMoveDelta } = env([], { axes });

  const sh = snapMoveDelta({ x: 124, y: 200 }, 3, 250, { shiftKey: true }, new Set());
  assert.strictEqual(sh.dx, 3);
  assert.strictEqual(sh.dy, 250);
  assert.deepStrictEqual(sh.guides, []);

  const off = env([], { axes, snap: false }).snapMoveDelta({ x: 124, y: 200 }, 3, 250, { shiftKey: false }, new Set());
  assert.strictEqual(off.dx, 3);
  assert.strictEqual(off.dy, 250);
  assert.deepStrictEqual(off.guides, []);
});

test('doMove (#242): applies axis snapping across wall, furniture, room, slab and multi-selection without breaking magnet/conn', () => {
  const h = new Function(`
    const ui = { snap: true, angle: true, polyPts: null, drag: null, cur: null };
    const view = { z: 1 }, P = { grid: 10, gridType: 'square' };
    const layersVis = { underlay: false }, underlay = { floor: 'prev' };
    const KINDS = { walls: 'wall', ops: 'op', furn: 'furn', rooms: 'room', slabs: 'slab', voids: 'void', zones: 'zone', texts: 'text', axes: 'axis' };
    const AB_KINDS = new Set(['wall', 'dim', 'section', 'axis']);
    const PTS_KINDS = new Set(['room', 'slab', 'void', 'zone', 'sketch', 'draft']);
    const floor = {
      walls: [
        { id: 'w1', a: { x: 124, y: 100 }, b: { x: 124, y: 300 }, t: 20 },
        { id: 'w2', a: { x: 124, y: 300 }, b: { x: 400, y: 300 }, t: 20 },
      ],
      ops: [],
      furn: [{ id: 'fn1', type: 'table', k: 'rect', w: 100, d: 80, x: 224, y: 200, rot: 0 }],
      rooms: [{ id: 'r1', pts: [{ x: 124, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 300 }], hp: [{ x: 124, y: 100, z: 10 }] }],
      slabs: [{ id: 's1', pts: [{ x: 50, y: 50 }, { x: 150, y: 50 }, { x: 150, y: 150 }] }],
      voids: [], zones: [], texts: [{ id: 't1', x: 124, y: 400, text: 'A' }],
      axes: [{ id: 'ax1', name: '1', a: { x: 500, y: 0 }, b: { x: 500, y: 600 } }],
    };
    const F = () => floor;
    let sel = [];
    const find = id => { for (const a in KINDS) { const o = (floor[a] || []).find(x => x.id === id); if (o) return { kind: KINDS[a], o }; } return null; };
    const selObjs = () => sel.map(find).filter(Boolean);
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), rnd = (v, s) => Math.round(v / s) * s, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const lockToast = () => {}, scheduleRender = () => {}, magnet = () => {}, stairSnap = () => false, wallNear = () => null, polyCentroid = pts => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length }), selectionBounds = () => null;
    ${fnSrcOf(src, 'xfHp')}
    ${markerBlock(src, 'CURVED-WALL')}
    ${fnSrcOf(src, 'snapToGrid')}
    ${src.slice(start, end)}
    ${fnSrcOf(src, 'doMove')}
    return { floor, ui, setSel: s => { sel = s; }, doMove };
  `)();

  // Drag off-grid furniture (224, 200) downward to (228, 420) -> locks x=224, exposes orig guide
  const fn = h.floor.furn[0];
  h.setSel(['fn1']);
  h.ui.drag = { type: 'move', start: { x: 224, y: 200 }, anchor: { x: 224, y: 200 }, orig: new Map([['fn1', JSON.parse(JSON.stringify(fn))]]), conn: [], roomInner: [], xtra: [], moved: false, locked: 0 };
  h.doMove({ x: 228, y: 420 }, { shiftKey: false });
  assert.strictEqual(fn.x, 224, 'furniture x must remain exactly 224');
  assert.strictEqual(fn.y, 420);
  assert.ok(h.ui.cur && h.ui.cur.guides.some(g => g.kind === 'orig' && g.axis === 'x'));

  // Drag wall w1 with connected endpoint w2.a straight right onto structural axis x=500
  const w1 = h.floor.walls[0], w2 = h.floor.walls[1];
  h.setSel(['w1']);
  h.ui.drag = {
    type: 'move', start: { x: 124, y: 100 }, anchor: { x: 124, y: 100 },
    orig: new Map([['w1', JSON.parse(JSON.stringify(w1))]]),
    conn: [{ w: w2, e: 'a', o: { x: 124, y: 300 } }], roomInner: [], xtra: [], moved: false, locked: 0
  };
  h.doMove({ x: 503, y: 104 }, { shiftKey: false });
  assert.strictEqual(w1.a.x, 500, 'wall snaps onto vertical structural axis x=500');
  assert.strictEqual(w1.a.y, 100, 'wall keeps original y=100');
  assert.strictEqual(w2.a.x, 500, 'connected wall endpoint follows cleanly');
  assert.strictEqual(w2.a.y, 300);

  // Drag room + text multi-selection vertically -> keeps off-grid x=124 including slope point hp
  const rm = h.floor.rooms[0], tx = h.floor.texts[0];
  h.setSel(['r1', 't1']);
  h.ui.drag = {
    type: 'move', start: { x: 124, y: 100 }, anchor: { x: 124, y: 100 },
    orig: new Map([['r1', JSON.parse(JSON.stringify(rm))], ['t1', JSON.parse(JSON.stringify(tx))]]),
    conn: [], roomInner: [], xtra: [], moved: false, locked: 0
  };
  h.doMove({ x: 128, y: 250 }, { shiftKey: false });
  assert.strictEqual(rm.pts[0].x, 124);
  assert.strictEqual(rm.pts[0].y, 250);
  assert.strictEqual(rm.hp[0].x, 124);
  assert.strictEqual(rm.hp[0].y, 250);
  assert.strictEqual(tx.x, 124);
  assert.strictEqual(tx.y, 550);
});
