'use strict';
// "Deleted · Undo" toast after a delete: the button undoes only while history still sits on that delete.
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const app = read('app.js');

function sandbox({ room = false } = {}) {
  const env = { hi: 5, undos: 0, toasts: [] };
  const run = new Function('env', `
    let hi = env.hi, hist = ['s0', 's1', 's2', 's3', 's4', 's5'], P = { name: 'A' }; const ui = {}, T3 = null;
    const collab = ${room ? '{ room: "r1" }' : '{ room: null }'};
    const L = (tr, en) => en;
    function toast(m, act) { env.toasts.push({ m, act }); }
    function undo() { env.undos++; hi--; }
    // commit() at the 150 cap: hi stays, the snapshot at hi changes
    const edit = () => { hist.push('s' + hist.length); hist.shift(); hi = hist.length - 1; };
    ${fnSrcOf(app, 'delUndoToast')}
    return { show: n => delUndoToast(n), setHi: v => { hi = v; }, edit, tab: () => { P = { name: 'B' }; } };
  `);
  return { env, api: run(env) };
}

test('toast names the count and offers Undo', () => {
  const { env, api } = sandbox();
  api.show(1); api.show(3);
  assert.strictEqual(env.toasts[0].m, 'Deleted');
  assert.strictEqual(env.toasts[1].m, '3 items deleted');
  assert.match(env.toasts[1].act.label, /Undo/);
});

test('Undo right after the delete undoes once', () => {
  const { env, api } = sandbox();
  api.show(2); env.toasts[0].act.fn();
  assert.strictEqual(env.undos, 1);
});

test('after another change the button does not undo the wrong step', () => {
  const { env, api } = sandbox();
  api.show(2); api.setHi(6); env.toasts[0].act.fn();
  assert.strictEqual(env.undos, 0);
  assert.match(env.toasts[1].m, /changed/);
});

test('history at its cap: a later edit keeps hi but blocks the undo', () => {
  const { env, api } = sandbox();
  api.show(1); api.edit(); env.toasts[0].act.fn();
  assert.strictEqual(env.undos, 0);
});

test('switching to another project tab blocks the undo even at the same hi', () => {
  const { env, api } = sandbox();
  api.show(1); api.tab(); env.toasts[0].act.fn();
  assert.strictEqual(env.undos, 0);
});

test('in a live room it always routes to the per-user undo', () => {
  const { env, api } = sandbox({ room: true });
  api.show(1); api.setHi(9); env.toasts[0].act.fn();
  assert.strictEqual(env.undos, 1);
});

test('Delete key, panel, menu and eraser paths show it; a lock warning is not hidden', () => {
  const del = fnSrcOf(app, 'deleteSel');
  assert.match(del, /if \(del\.length === ids\.length\) delUndoToast\(del\.length\)/);
  const eraser = app.slice(app.indexOf("case 'eraser':"), app.indexOf("case 'attach':"));
  assert.match(eraser, /delUndoToast\(del\.length\)/);
});
