/* Busy overlay (#busy / withBusy / enter3DBusy / switchTabBusy / schedBuild3D).
   Extracts the real functions via fnSrcOf and verifies paint-before-work ordering,
   re-entrancy, error cleanup, and warm vs. cold 3D entry. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const src = read('app.js');
const css = read('style.css');
const fnSrc = name => fnSrcOf(src, name);

function makeBusyRig() {
  const events = [];
  const rafQ = [];
  const toQ = [];
  let byId = null;

  const mkEl = tag => {
    const classes = new Set();
    const attrs = {};
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      children: [],
      attrs,
      classList: {
        add(c) {
          classes.add(c);
          if (el.id === 'busy' && c === 'on') events.push('show');
        },
        remove(c) {
          classes.delete(c);
          if (el.id === 'busy' && c === 'on') events.push('hide');
        },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      appendChild(c) {
        el.children.push(c);
        if (el === body && c.id === 'busy') { byId = c; events.push('append'); }
        return c;
      },
      querySelector(sel) {
        if (sel.startsWith('.')) {
          const cls = sel.slice(1);
          const walk = n => {
            if (String(n.className).split(/\s+/).includes(cls)) return n;
            for (const ch of n.children || []) { const f = walk(ch); if (f) return f; }
            return null;
          };
          return walk(el);
        }
        return null;
      },
    };
    return el;
  };
  const body = mkEl('body');
  const document = {
    body,
    hidden: false,
    createElement: mkEl,
    getElementById: id => (id === 'busy' ? byId : null),
  };
  const requestAnimationFrame = cb => { events.push('raf'); rafQ.push(cb); return rafQ.length; };
  const setTimeout = (cb, ms) => { events.push('timeout:' + ms); toQ.push(cb); return toQ.length; };
  const clearTimeout = () => {};

  const api = new Function('document', 'requestAnimationFrame', 'setTimeout', 'clearTimeout', 'events', `
    let busyDepth = 0, busyQ = Promise.resolve(), busyRunning = false, enter3DWait = null, terrRev = 0;
    let P = { id: 'p1' };
    let T3 = null;
    let b3t = null;
    let tabIdx = 0;
    const tabs = [{ id: 't0' }, { id: 't1' }];
    const ui = { view3d: false };
    const L = (tr, en) => en;
    const calls = [];
    const show3D = on => { calls.push('show3D:' + on); ui.view3d = on; };
    const switchTab = i => { calls.push('switchTab:' + i); tabIdx = i; };
    const build3D = keep => { calls.push('build3D:' + keep); };
    ${fnSrc('withBusy')}
    ${fnSrc('enter3DBusy')}
    ${fnSrc('with3D')}
    ${fnSrc('switchTabBusy')}
    ${fnSrc('schedBuild3D')}
    return {
      withBusy, enter3DBusy, with3D, switchTabBusy, schedBuild3D, bump: () => { terrRev++; },
      calls, ui, tabs,
      get busyDepth() { return busyDepth; },
      get P() { return P; }, set P(v) { P = v; },
      get T3() { return T3; }, set T3(v) { T3 = v; },
      get tabIdx() { return tabIdx; }, set tabIdx(v) { tabIdx = v; },
    };
  `)(document, requestAnimationFrame, setTimeout, clearTimeout, events);

  const stepRaf = () => { const fns = rafQ.splice(0); for (const f of fns) f(); };
  const stepTo = () => { const fns = toQ.splice(0); for (const f of fns) f(); };
  const tick = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  const flush = async () => {
    for (let i = 0; i < 12; i++) { await tick(); stepRaf(); stepTo(); }
    await tick();
  };
  return { api, events, rafQ, toQ, stepRaf, stepTo, tick, flush, document, getBusy: () => byId };
}


test('withBusy paints the overlay first, runs fn after a frame + timeout, returns its result, then hides', async () => {
  const r = makeBusyRig();
  let ran = false;
  const p = r.api.withBusy('Preparing…', () => { ran = true; r.events.push('fn'); assert.ok(r.getBusy().classList.contains('on')); return 42; });
  const el = r.getBusy();
  assert.strictEqual(el.attrs.role, 'status');
  assert.strictEqual(el.querySelector('.busy-lbl').textContent, 'Preparing…');
  assert.ok(el.querySelector('.busy-spin'));
  assert.strictEqual(ran, false, 'fn must not run before paint');
  await r.flush();
  assert.strictEqual(await p, 42);
  assert.deepStrictEqual(r.events.filter(e => e !== 'append'), ['show', 'raf', 'timeout:0', 'fn', 'hide']);
  assert.strictEqual(r.api.busyDepth, 0);
});

test('a throw hides the overlay and rejects', async () => {
  const r = makeBusyRig();
  const p = r.api.withBusy('x', () => { throw new Error('boom'); });
  const caught = p.catch(e => e.message);
  await r.flush();
  assert.strictEqual(await caught, 'boom');
  assert.strictEqual(r.getBusy().classList.contains('on'), false);
  assert.strictEqual(r.api.busyDepth, 0);
});

test('calls run in click order and the overlay stays until the last one ends', async () => {
  const r = makeBusyRig(), order = [];
  const a = r.api.withBusy('a', () => order.push('a'));
  const b = r.api.withBusy('b', () => { order.push('b'); assert.ok(r.getBusy().classList.contains('on')); });
  await r.flush(); await a; await b;
  assert.deepStrictEqual(order, ['a', 'b']);
  assert.strictEqual(r.getBusy().classList.contains('on'), false);
});

test('a call from inside a running job runs at once (no deadlock)', async () => {
  const r = makeBusyRig(); let inner = null;
  const outer = r.api.withBusy('o', () => { inner = r.api.withBusy('i', () => 7); return 1; });
  await r.flush();
  assert.strictEqual(await outer, 1);
  assert.strictEqual(await inner, 7);
});

test('a hidden tab does not wait for requestAnimationFrame', async () => {
  const r = makeBusyRig(); r.document.hidden = true;
  const p = r.api.withBusy('x', () => 'ok');
  await r.flush();
  assert.strictEqual(await p, 'ok');
  assert.ok(!r.events.includes('raf'));
});

test('enter3DBusy: warm for this plan = synchronous; cold = overlay; a double click builds once', async () => {
  const r = makeBusyRig(), P = r.api.P;
  r.api.T3 = { warm: true, builtFor: P, builtRev: 0 };
  r.api.enter3DBusy();
  assert.deepStrictEqual(r.api.calls, ['show3D:true']);
  r.api.ui.view3d = false; r.api.calls.length = 0; r.api.bump(); // same P, edited since the last build: overlay
  r.api.enter3DBusy(); assert.deepStrictEqual(r.api.calls, []); await r.flush(); assert.deepStrictEqual(r.api.calls, ['show3D:true']);
  r.api.ui.view3d = false; r.api.calls.length = 0; r.api.T3 = { warm: true, builtFor: { other: 1 } };
  const p1 = r.api.enter3DBusy(), p2 = r.api.enter3DBusy();
  assert.strictEqual(p1, p2, 'a double click shares the pending entry');
  assert.deepStrictEqual(r.api.calls, []);
  await r.flush();
  assert.deepStrictEqual(r.api.calls, ['show3D:true']);
});

test('switchTabBusy and schedBuild3D(true) go through the overlay; plain schedBuild3D does not', async () => {
  const r = makeBusyRig();
  r.api.switchTabBusy(1); await r.flush();
  assert.deepStrictEqual(r.api.calls, ['switchTab:1']);
  assert.ok(r.events.includes('show'));
  r.api.ui.view3d = true; r.api.T3 = {}; r.events.length = 0; r.api.calls.length = 0;
  r.api.schedBuild3D(); r.stepTo();
  assert.deepStrictEqual(r.api.calls, ['build3D:true']);
  assert.ok(!r.events.includes('show'));
  r.api.calls.length = 0; r.api.schedBuild3D(true); r.stepTo(); await r.flush();
  assert.deepStrictEqual(r.api.calls, ['build3D:true']);
  assert.ok(r.events.includes('show'));
});

test('spinner turns with transform (compositor) and the card fades in late; reduced motion respected', () => {
  assert.match(css, /@keyframes busySpin\s*\{\s*to\s*\{\s*transform:\s*rotate/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /#busy\.on\s*\{[^}]*animation:\s*busyFade[^;]*0\.15s/); // 150 ms gecikme: hızlı işlerde perde parlamaz
});

test('with3D runs the action after a cold 3D entry, at once when 3D is open', async () => {
  const r = makeBusyRig(), seen = [];
  r.api.with3D(() => seen.push(r.api.ui.view3d));
  assert.deepStrictEqual(seen, []);
  await r.flush();
  assert.deepStrictEqual(seen, [true]);
  r.api.with3D(() => seen.push('now'));
  assert.deepStrictEqual(seen, [true, 'now']);
});

test('switchTabBusy builds 3D inside the same job and resolves the tab by id', async () => {
  const r = makeBusyRig();
  r.api.ui.view3d = true; r.api.T3 = {};
  const p = r.api.switchTabBusy(1);
  r.api.tabs.splice(0, 1); // tab 0 closed while queued: t1 is now index 0
  r.api.tabIdx = -1;
  await r.flush(); await p;
  assert.deepStrictEqual(r.api.calls, ['switchTab:0', 'build3D:true']);
});
