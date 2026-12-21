/* Batch vertical floor offset for grouped objects (#265).
   Tests grpElevTarget(), grpBaseElev(), and applyGroupElev() from js/edit.js + panel wiring. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const src = read('app.js').replace(/\r\n/g, '\n');

const env = new Function(`
  const WALL_ELEV_MAX = 500, FURN_ELEV_MAX = 500, SLAB_OFF_MAX = 3000;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wallElev = w => (w && +w.elev ? Math.max(-WALL_ELEV_MAX, Math.min(WALL_ELEV_MAX, +w.elev)) : 0);
  const furnElev = o => (o && +o.elev ? Math.max(-FURN_ELEV_MAX, Math.min(FURN_ELEV_MAX, +o.elev)) : 0);
  const grpElevOf = ({ kind, o }) => kind === 'wall' ? wallElev(o) : kind === 'furn' ? furnElev(o) : kind === 'slab' ? (+o.off || 0) : null;
  ${fnSrcOf(src, 'grpElevTarget')}
  ${fnSrcOf(src, 'grpBaseElev')}
  ${fnSrcOf(src, 'applyGroupElev')}
  return { grpElevTarget, grpBaseElev, applyGroupElev };
`)();

test('(#265) mixed-kind group vertical offset preserves relative heights and clears ceiling mount', () => {
  const w = { id: 'w1', grp: 'g1', h: 270 };
  const s = { id: 's1', grp: 'g1', off: 20, t: 20 };
  const f1 = { id: 'f1', grp: 'g1', elev: 0 };
  const f2 = { id: 'f2', grp: 'g1', elev: 75, mount: 'ceil' };
  const r = { id: 'r1', grp: 'g1' };
  const os = [
    { kind: 'wall', o: w },
    { kind: 'slab', o: s },
    { kind: 'furn', o: f1 },
    { kind: 'furn', o: f2 },
    { kind: 'room', o: r },
  ];

  assert.strictEqual(env.grpElevTarget(os).length, 4, 'wall, slab, and both furn items are targeted; room is skipped');
  assert.strictEqual(env.grpBaseElev(os), 0, 'base offset starts at min member offset (0)');

  // Raise group by +100 cm
  assert.strictEqual(env.applyGroupElev(os, 100), true);
  assert.strictEqual(w.elev, 100);
  assert.strictEqual(s.off, 120);
  assert.strictEqual(f1.elev, 100);
  assert.strictEqual(f2.elev, 175);
  assert.strictEqual('mount' in f2, false, 'manual group offset clears ceiling mount lock');
  assert.strictEqual(env.grpBaseElev(os), 100);

  // Lower group to -40 cm (dz = -140)
  assert.strictEqual(env.applyGroupElev(os, -40), true);
  assert.strictEqual(w.elev, -40);
  assert.strictEqual(s.off, -20);
  assert.strictEqual(f1.elev, -40);
  assert.strictEqual(f2.elev, 35);
  assert.strictEqual(env.grpBaseElev(os), -40);

  // Reset to 0 deletes wall.elev when 0
  assert.strictEqual(env.applyGroupElev(os, 0), true);
  assert.strictEqual('elev' in w, false, 'wall.elev removed when back at 0');
  assert.strictEqual(s.off, 20);
  assert.strictEqual(f1.elev, 0);
  assert.strictEqual(f2.elev, 75);
});

test('(#265) rejects ungrouped selections or multiple distinct groups', () => {
  assert.deepStrictEqual(env.grpElevTarget([{ kind: 'furn', o: { id: 'a' } }, { kind: 'furn', o: { id: 'b' } }]), []);
  assert.deepStrictEqual(env.grpElevTarget([{ kind: 'furn', o: { id: 'a', grp: 'g1' } }, { kind: 'furn', o: { id: 'b', grp: 'g2' } }]), []);
  assert.strictEqual(env.applyGroupElev([{ kind: 'furn', o: { id: 'a' } }], 50), false);
});

test('(#265) panel wiring exposes Group floor offset in both mixed-kind and single-kind branches', () => {
  const rp = fnSrcOf(src, 'renderProps');
  assert.match(rp, /grpElevHtml\(os\)/, 'renderProps renders grpElevHtml');
  assert.match(fnSrcOf(src, 'grpElevHtml'), /fld\(.*'grp',\s*'elev'/);
  assert.match(fnSrcOf(src, 'applyProp'), /k === 'grp' && p === 'elev'/);
  assert.match(fnSrcOf(src, 'onPropsClick'), /a === 'grpelev' \|\| a === 'grpelev0'/);
});
