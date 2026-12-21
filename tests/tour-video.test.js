/* 3D tour video planner & recording engine tests (js/tour-video.js).
   Runs the real code from js/tour-video.js in a lightweight sandbox — no browser needed. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, read, appFiles } = require('./helpers/repo');

const src = read('js/tour-video.js');

// Saf 2B çokgen yardımcıları (test doğrulaması için)
function inPoly(p, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if (((pts[i].y > p.y) !== (pts[j].y > p.y)) && (p.x < (pts[j].x - pts[i].x) * (p.y - pts[i].y) / (pts[j].y - pts[i].y) + pts[i].x)) c = !c;
  }
  return c;
}
function edgeDist(p, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    if (d < best) best = d;
  }
  return best;
}

function makeVec(x = 0, y = 0, z = 0) {
  return {
    x, y, z,
    set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; return this; },
    clone() { return makeVec(this.x, this.y, this.z); },
  };
}

function makeElem(tag = 'div') {
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    type: '',
    value: '',
    checked: false,
    disabled: false,
    textContent: '',
    innerHTML: '',
    dataset: {},
    attrs: {},
    style: { cssText: '' },
    parentNode: null,
    children,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    append(...nodes) { for (const n of nodes) if (n && typeof n === 'object') { n.parentNode = this; children.push(n); } },
    appendChild(n) { n.parentNode = this; children.push(n); return n; },
    remove() {
      if (!this.parentNode) return;
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    },
    addEventListener(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
    removeEventListener(ev, fn) { const a = listeners.get(ev); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
    querySelectorAll(sel) {
      if (sel !== '[data-vid]') return [];
      return this._cards || [];
    },
    click() { if (typeof this.onclick === 'function') this.onclick(); },
  };
  return el;
}

function makeSandbox(opts = {}) {
  const logs = { toasts: [], downloads: [], modals: [], closedModals: 0, liveChanges: [], walkExits: 0, projCalls: [], cutawayRestored: 0, cutawayUpdated: 0, refreshed: 0, selRefreshed: 0, dprReset: 0 };
  const stage = makeElem('section'); stage.id = 'stage';
  const modal = makeElem('div'); modal.id = 'modal';
  const body = makeElem('body');
  const winListeners = [], docListeners = [];
  let rafId = 1;
  const rafQueue = new Map();
  let nowMs = 1000;
  let lang = opts.lang || 'en';
  let sel = opts.sel ? opts.sel.slice() : ['w1'];
  const ui = Object.assign({ view3d: true, cut3d: false, live3d: false }, opts.ui || {});
  const tracks = [];
  const recInstances = [];

  class StubMediaRecorder {
    constructor(stream, options) {
      this.stream = stream;
      this.options = options;
      this.state = 'inactive';
      this.ondataavailable = null;
      this.onerror = null;
      this.onstop = null;
      recInstances.push(this);
    }
    start() { this.state = 'recording'; if (opts.emitBytes !== 0 && !opts.silent && this.ondataavailable) this.ondataavailable({ data: { size: 1 } }); }
    pause() { if (this.state === 'recording') this.state = 'paused'; }
    resume() { if (this.state === 'paused') this.state = 'recording'; }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      if (opts.emitBytes !== 0 && this.ondataavailable) {
        this.ondataavailable({ data: { size: opts.emitBytes || 2048 } });
      }
      if (this.onstop) this.onstop();
    }
    static isTypeSupported(m) {
      if (opts.supportedMimes) return opts.supportedMimes.includes(m);
      return m === 'video/webm;codecs=vp9' || m === 'video/webm';
    }
  }

  const MediaRecorderCtor = opts.noRecorder ? undefined : StubMediaRecorder;
  const canvas = {
    captureStream(fps) {
      logs.captureFps = fps;
      const tr = { stopped: false, stop() { this.stopped = true; } };
      tracks.push(tr);
      return { getTracks: () => [tr] };
    },
  };
  const T3 = opts.noT3 ? null : {
    fit: opts.fit || { cx: 300, cz: 200, sz: 600, elev: 0, x0: 0, x1: 600, z0: 0, z1: 400 },
    ortho: !!opts.ortho,
    walk: opts.walk ? { ...opts.walk } : null,
    walkSaved: opts.walkSaved || null,
    dirty: false,
    cam: { position: makeVec(10, 20, 30), lookAtTargets: [], lookAt(t) { this.lookAtTargets.push(makeVec(t.x, t.y, t.z)); } },
    ctl: { enabled: true, maxPolarAngle: Math.PI / 2.02, target: makeVec(0, 0, 0), updated: 0, update() { this.updated++; } },
    r: {
      domElement: canvas,
      _dpr: 1,
      setPixelRatio(v) { this._dpr = v; },
      setSize() {},
    },
  };

  const P = opts.P || {
    name: 'Deneme Plan',
    wallH: 270,
    floors: [{ id: 'f0', name: 'Zemin', rooms: opts.rooms || [] }],
  };

  const doc = {
    hidden: false,
    body,
    createElement: tag => makeElem(tag),
    addEventListener(ev, fn) { docListeners.push({ ev, fn }); },
    removeEventListener(ev, fn) {
      const i = docListeners.findIndex(x => x.ev === ev && x.fn === fn);
      if (i >= 0) docListeners.splice(i, 1);
    },
  };
  const win = {
    MediaRecorder: MediaRecorderCtor,
    addEventListener(ev, fn, cap) { winListeners.push({ ev, fn, cap: !!cap }); },
    removeEventListener(ev, fn, cap) {
      const i = winListeners.findIndex(x => x.ev === ev && x.fn === fn && x.cap === !!cap);
      if (i >= 0) winListeners.splice(i, 1);
    },
  };
  const htmlCanvasProto = opts.noCaptureStream ? {} : { captureStream: () => {} };
  const liveChk = makeElem('input'); liveChk.id = 'vidLiveChk'; liveChk.checked = true;
  const $ = s => (s === '#stage' ? stage : s === '#modal' ? modal : s === '#vidLiveChk' ? liveChk : null);

  const env = {
    window: win,
    MediaRecorder: MediaRecorderCtor,
    document: doc,
    HTMLCanvasElement: { prototype: htmlCanvasProto },
    Blob: class StubBlob { constructor(parts, o) { this.parts = parts; this.type = o && o.type; this.size = (parts || []).reduce((s, x) => s + (x && x.size ? x.size : 0), 0); } },
    THREE: { Vector3: function (x, y, z) { return makeVec(x, y, z); } },
    performance: { now: () => nowMs },
    requestAnimationFrame: fn => { const id = rafId++; rafQueue.set(id, fn); return id; },
    cancelAnimationFrame: id => { rafQueue.delete(id); },
    ORBIT_MAX_POLAR: Math.PI / 2.02,
    $,
    L: (tr, en) => (lang === 'en' ? en : tr),
    P,
    T3,
    ui,
    get sel() { return sel; },
    set sel(v) { sel = v; },
    v3dShown: f => !f._hidden,
    v3dElev: i => i * 290,
    visFloor: f => f,
    floorH: f => (+f.wallH || +P.wallH || 270),
    polyArea: pts => { let s = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p.x * q.y - q.x * p.y; } return Math.abs(s) / 2; },
    polyCentroid: pts => pts[0],
    surfSloped: () => false,
    surfZAt: () => 0,
    contentBounds: () => ({ x0: 0, y0: 0, x1: 600, y1: 400 }),
    toast: m => logs.toasts.push(m),
    fname: ext => (P.name || 'plan') + '.' + ext,
    download: (name, blob) => logs.downloads.push({ name, blob }),
    openModal: (html, kind) => {
      modal.innerHTML = html;
      logs.modals.push({ html, kind });
      // test kartlarını DOM olmadan bağla
      modal._cards = [...html.matchAll(/<button[^>]*data-vid="([^"]+)"([^>]*)>/g)].map(m => {
        const b = makeElem('button');
        b.dataset.vid = m[1];
        b.disabled = /\bdisabled\b/.test(m[2]);
        return b;
      });
    },
    closeModal: () => { logs.closedModals++; },
    with3D: fn => fn(),
    setLive3D: on => { ui.live3d = !!on; logs.liveChanges.push(!!on); },
    refresh: () => { logs.refreshed++; },
    refreshSel3D: () => { logs.selRefreshed++; },
    resetNavDpr3D: () => { logs.dprReset++; },
    exitWalk: () => { T3.walk = null; logs.walkExits++; },
    applyWalkCam: () => {},
    syncWalkUI: () => {},
    setProjection: o => { T3.ortho = !!o; logs.projCalls.push(!!o); },
    fitOrtho: () => {},
    restoreCutaway3D: () => { logs.cutawayRestored++; },
    updateCutaway3D: () => { logs.cutawayUpdated++; },
    req3D: () => { if (T3) T3.dirty = true; },
  };

  // sel getter/setter korunsun diye with(env) ile çalıştır
  const api = new Function('env', `
    with (env) {
      ${src}
      return {
        vidMime, vidExt, vidShots, vidInfo, vidRecord, vidStop, vidModal,
        getVid: () => vid, setVid: v => { vid = v; }
      };
    }
  `)(env);

  return {
    api, env, logs, stage, modal, liveChk, T3, ui, tracks, recInstances, winListeners, docListeners,
    getSel: () => sel,
    stepFrame(dtMs = 100) {
      nowMs += dtMs;
      if (T3) T3.dirty = false; // loop3D çizimini taklit et
      const fns = [...rafQueue.values()];
      rafQueue.clear();
      for (const fn of fns) fn();
    },
    fireKey(key) {
      let stopped = false, prevented = false;
      const ev = {
        key,
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        stopImmediatePropagation() { stopped = true; },
      };
      for (const l of [...winListeners]) if (l.ev === 'keydown') l.fn(ev);
      return { stopped, prevented };
    },
    setHidden(h) {
      doc.hidden = h;
      for (const l of [...docListeners]) if (l.ev === 'visibilitychange') l.fn();
    },
  };
}

test('js/tour-video.js obeys strict mode, CRLF, and vid* naming without collisions', () => {
  assert.match(src, /^'use strict';/, 'js/tour-video.js must start with use strict');
  const lfOnly = (src.match(/[^\r]\n/g) || []).length;
  assert.strictEqual(lfOnly, 0, 'js/tour-video.js must use CRLF line endings');

  const topNames = [
    ...[...src.matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map(m => m[1]),
    ...[...src.matchAll(/^(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=/gm)].map(m => m[1]),
  ];
  assert.ok(topNames.length >= 10);
  for (const n of topNames) assert.ok(n.startsWith('vid'), `top-level name "${n}" must start with "vid"`);

  const otherJs = appFiles().filter(f => f !== 'js/tour-video.js').map(f => read(f)).join('\n');
  for (const n of topNames) {
    assert.strictEqual(new RegExp(`(?:^|[^\\w$.])(?:function|const|let|var)\\s+${n}\\b`, 'm').test(otherJs), false, `name "${n}" collides with existing js/`);
  }
});

test('vidMime checks fallback order and handles missing MediaRecorder; vidExt maps mime to extension', () => {
  const { api } = makeSandbox();
  assert.strictEqual(api.vidMime(null), '');
  assert.strictEqual(api.vidMime(undefined), 'video/webm;codecs=vp9');
  assert.strictEqual(api.vidMime({}), '');

  const order = [];
  const recNone = { isTypeSupported(m) { order.push(m); return false; } };
  assert.strictEqual(api.vidMime(recNone), '');
  assert.deepStrictEqual(order, [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ]);

  const recBoth = { isTypeSupported: m => m === 'video/mp4' || m === 'video/webm;codecs=vp9' };
  assert.strictEqual(api.vidMime(recBoth), 'video/mp4');
  assert.strictEqual(api.vidExt('video/mp4;codecs=avc1.42E01E'), 'mp4');
  assert.strictEqual(api.vidExt('video/mp4'), 'mp4');
  assert.strictEqual(api.vidExt('video/webm;codecs=vp9'), 'webm');
  assert.strictEqual(api.vidExt(''), 'webm');
});

test('vidShots orbit: 14s, seamless loop (start = end), south-east start, constant radius and height', () => {
  const { api } = makeSandbox();
  const info = { fit: { cx: 400, cz: 250, w: 800, d: 500, h: 300 }, rooms: [] };
  const shots = api.vidShots('orbit', info);
  assert.strictEqual(shots.length, 1);
  assert.strictEqual(shots[0].dur, 14);

  const p0 = shots[0].at(0), p1 = shots[0].at(1);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(p0.p[i] - p1.p[i]) < 1e-6, `start and end p[${i}] differ`);
  assert.ok(p0.p[0] > info.fit.cx && p0.p[2] > info.fit.cz, 'orbit must start from south-east (+x, +z)');
  assert.ok(Math.abs((p0.p[0] - info.fit.cx) - (p0.p[2] - info.fit.cz)) < 1e-6, 'south-east is 45 deg');

  const expR = Math.max(800, 500) * 1.05 + 350;
  const expY = 300 + Math.max(800, 500) * 0.45 + 150;
  for (let i = 0; i <= 40; i++) {
    const s = shots[0].at(i / 40);
    const r = Math.hypot(s.p[0] - info.fit.cx, s.p[2] - info.fit.cz);
    assert.ok(Math.abs(r - expR) < 1e-6, `radius changed at sample ${i}: ${r}`);
    assert.ok(Math.abs(s.p[1] - expY) < 1e-6, `height changed at sample ${i}: ${s.p[1]}`);
    assert.deepStrictEqual(s.t, [400, 120, 250]);
  }
});

test('vidShots rooms: keeps all samples inside rect, thin corridor, rotated corridor, and L-shape with eye height and clearances', () => {
  const { api } = makeSandbox();
  const rect = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 350 }, { x: 0, y: 350 }];
  const corridor = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 800 }, { x: 0, y: 800 }];
  const ultraThin = [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 700 }, { x: 0, y: 700 }];
  const lShape = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 250 }, { x: 250, y: 250 }, { x: 250, y: 600 }, { x: 0, y: 600 }];
  // 45° eğik ince koridor (genişlik 80, boy 600)
  const c = Math.SQRT1_2;
  const rotCorr = [
    { x: 0, y: 0 },
    { x: 600 * c, y: 600 * c },
    { x: 600 * c - 80 * c, y: 600 * c + 80 * c },
    { x: -80 * c, y: 80 * c },
  ];

  const cases = [
    { name: 'rect', pts: rect, elev: 0, minWallClear: 45 },
    { name: 'corridor', pts: corridor, elev: 290, minWallClear: 45 },
    { name: 'ultraThin', pts: ultraThin, elev: 0, minWallClear: 10 },
    { name: 'L-shape', pts: lShape, elev: 580, minWallClear: 45 },
    { name: 'rotated corridor', pts: rotCorr, elev: 0, minWallClear: 15 },
  ];

  const shots = api.vidShots('rooms', {
    fit: { cx: 300, cz: 300, w: 700, d: 800, h: 850 },
    rooms: cases.map((cs, idx) => ({ name: cs.name, pts: cs.pts, elev: cs.elev, area: 100000 - idx })),
  });

  // 1 açılış yörüngesi (5 sn) + 5 oda (her biri 4.5 sn)
  assert.strictEqual(shots.length, 6);
  assert.strictEqual(shots[0].dur, 5);
  for (let i = 1; i < shots.length; i++) assert.strictEqual(shots[i].dur, 4.5);

  // Sıralama: elev artan (0, 0, 0, 290, 580), aynı katta alan azalan (rect > ultraThin > rotCorr)
  const expectedOrder = [cases[0], cases[2], cases[4], cases[1], cases[3]];
  for (let i = 0; i < expectedOrder.length; i++) {
    const cs = expectedOrder[i];
    const sh = shots[i + 1];
    const pts0 = sh.at(0), pts1 = sh.at(1);
    const dolly = Math.hypot(pts1.p[0] - pts0.p[0], pts1.p[2] - pts0.p[2]);
    assert.ok(dolly > 5 && dolly <= 60.01, `${cs.name}: dolly=${dolly}`);

    const a0 = Math.atan2(pts0.t[2] - pts0.p[2], pts0.t[0] - pts0.p[0]);
    const a1 = Math.atan2(pts1.t[2] - pts1.p[2], pts1.t[0] - pts1.p[0]);
    let da = Math.abs(a1 - a0);
    if (da > Math.PI) da = 2 * Math.PI - da;
    assert.ok(Math.abs(da * 180 / Math.PI - 50) < 1, `${cs.name}: pan angle=${da * 180 / Math.PI}`);

    for (let k = 0; k <= 24; k++) {
      const s = sh.at(k / 24);
      assert.strictEqual(s.p[1], cs.elev + 160, `${cs.name}: wrong eye height`);
      assert.ok(inPoly({ x: s.p[0], y: s.p[2] }, cs.pts), `${cs.name}: sample ${k} outside polygon`);
      const wd = edgeDist({ x: s.p[0], y: s.p[2] }, cs.pts);
      assert.ok(wd >= cs.minWallClear - 1e-3, `${cs.name}: sample ${k} wall clear ${wd} < ${cs.minWallClear}`);
    }
  }
});

test('vidShots rooms: skips < 3 m2, orders floors bottom-to-top then area desc, caps at 12 rooms', () => {
  const { api } = makeSandbox();
  const box = (w, d) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }];
  const rooms = [
    { name: 'tiny', pts: box(200, 145), elev: 0, area: 29000 }, // 2.9 m² -> atlanır
    { name: 'upper-small', pts: box(300, 200), elev: 290, area: 60000 },
    { name: 'upper-big', pts: box(400, 300), elev: 290, area: 120000 },
    { name: 'ground-exact', pts: box(200, 150), elev: 0, area: 30000 }, // tam 3.0 m² -> dahil
  ];
  for (let i = 0; i < 14; i++) rooms.push({ name: 'g' + i, pts: box(300, 300), elev: 580 + i * 10, area: 90000 });

  const shots = api.vidShots('rooms', { fit: { cx: 200, cz: 200, w: 400, d: 400, h: 600 }, rooms });
  assert.strictEqual(shots.length, 13, '1 orbit + max 12 rooms');
  // İlk oda zemin kattaki 3.0 m² (elev 0), sonra upper-big ve upper-small (elev 290)
  assert.strictEqual(shots[1].at(0).p[1], 160);
  assert.strictEqual(shots[2].at(0).p[1], 290 + 160);
  assert.strictEqual(shots[3].at(0).p[1], 290 + 160);
  // upper-big (400x300) upper-small (300x200)'dan önce gelir; ilk nokta x >= 45 veya y >= 45 içinde
  assert.ok(shots[2].at(0).p[0] > 300 || shots[2].at(0).p[2] > 200 || Math.hypot(shots[2].at(0).t[0] - shots[2].at(0).p[0], shots[2].at(0).t[2] - shots[2].at(0).p[2]) >= 120);
});

test('vidRecord refuses when MediaRecorder / captureStream missing or already recording', () => {
  const s1 = makeSandbox({ noRecorder: true });
  s1.api.vidRecord('orbit');
  assert.strictEqual(s1.api.getVid(), null);
  assert.strictEqual(s1.logs.toasts.length, 1);

  const s2 = makeSandbox({ noCaptureStream: true });
  s2.api.vidRecord('orbit');
  assert.strictEqual(s2.api.getVid(), null);
  assert.strictEqual(s2.logs.toasts.length, 1);

  const s3 = makeSandbox();
  s3.api.vidRecord('orbit');
  assert.ok(s3.api.getVid());
  s3.api.vidRecord('rooms');
  assert.strictEqual(s3.logs.toasts.length, 1);
  s3.api.vidStop(false);
});

test('vidRecord orbit lifecycle: clears sel, suspends ortho/cut3d/walk/ctl, saves on Esc, restores state once', () => {
  const sb = makeSandbox({
    ortho: true,
    ui: { cut3d: true, view3d: true },
    walk: { fi: 0, x: 100, y: 100, z: 0, gz: 0, yaw: 0, pitch: 0 },
    walkSaved: { pos: makeVec(1, 2, 3), target: makeVec(4, 5, 6) },
    sel: ['w1', 'f1'],
  });
  sb.api.vidRecord('orbit');
  assert.deepStrictEqual(sb.getSel(), [], 'selection cleared');
  assert.ok(sb.logs.selRefreshed >= 1);
  assert.strictEqual(sb.logs.walkExits, 1);
  assert.strictEqual(sb.T3.ortho, false, 'switched to perspective');
  assert.strictEqual(sb.ui.cut3d, false, 'cutaway suspended');
  assert.strictEqual(sb.T3.ctl.enabled, false);
  assert.strictEqual(sb.T3.ctl.maxPolarAngle, Math.PI);
  assert.strictEqual(sb.stage.children.length, 1);
  assert.strictEqual(sb.stage.children[0].id, 'vidPill');
  assert.strictEqual(sb.stage.children[0].getAttribute('role'), 'status');

  // Birkaç kare ilerlet
  sb.stepFrame(500);
  sb.stepFrame(500);
  assert.ok(sb.T3.cam.lookAtTargets.length >= 2);

  // Esc ile durdur -> yayılım durdurulur ve kayıt indirilir
  const k = sb.fireKey('Escape');
  assert.strictEqual(k.stopped, true);
  assert.strictEqual(k.prevented, true);
  assert.strictEqual(sb.api.getVid(), null);
  assert.strictEqual(sb.stage.children.length, 0, 'pill removed');
  assert.strictEqual(sb.winListeners.length, 0, 'keydown listener removed');
  assert.strictEqual(sb.docListeners.length, 0, 'visibility listener removed');
  assert.strictEqual(sb.tracks[0].stopped, true, 'stream tracks stopped');
  assert.strictEqual(sb.logs.downloads.length, 1);
  assert.strictEqual(sb.logs.downloads[0].name, 'Deneme Plan-tour.webm');
  assert.ok(sb.logs.toasts.some(t => /MB/.test(t)));

  // Geri yükleme kontrolü
  assert.strictEqual(sb.ui.cut3d, true, 'cutaway restored');
  assert.ok(sb.T3.walk, 'walk restored');
  assert.deepStrictEqual(sb.getSel(), [], 'selection remains cleared');
});

test('vidRecord handles visibility pause/resume, leaving 3D, and 0-byte/error failures', () => {
  const sb = makeSandbox();
  sb.api.vidRecord('rooms');
  const rec = sb.recInstances[0];
  sb.stepFrame(200);
  sb.setHidden(true);
  assert.strictEqual(rec.state, 'paused');
  sb.stepFrame(5000); // gizliyken saat ilerlemez
  sb.setHidden(false);
  assert.strictEqual(rec.state, 'recording');
  assert.ok(sb.api.getVid().elapsed < 1, 'elapsed clock paused while hidden');

  // 3B'den çıkınca durup kaydeder
  sb.ui.view3d = false;
  sb.stepFrame(50);
  assert.strictEqual(sb.api.getVid(), null);
  assert.strictEqual(sb.logs.downloads.length, 1);

  // 0 bayt kayıt hata mesajı verir, dosya indirmez
  const sbEmpty = makeSandbox({ emitBytes: 0 });
  sbEmpty.api.vidRecord('free');
  sbEmpty.api.vidStop(true);
  assert.strictEqual(sbEmpty.logs.downloads.length, 0);
  assert.ok(sbEmpty.logs.toasts.some(t => /empty|boş/i.test(t)));

  // MediaRecorder hata olayı durumu geri yükler
  const sbErr = makeSandbox();
  sbErr.api.vidRecord('orbit');
  sbErr.recInstances[0].onerror(new Error('boom'));
  assert.strictEqual(sbErr.api.getVid(), null);
  assert.strictEqual(sbErr.T3.ctl.enabled, true);
  assert.strictEqual(sbErr.T3.ctl.maxPolarAngle, Math.PI / 2.02);
  assert.strictEqual(sbErr.logs.downloads.length, 0);
});

test('vidModal disables rooms card when 0 rooms qualify, enables live3d and restores it on stop', () => {
  const sb0 = makeSandbox({ rooms: [] });
  sb0.api.vidModal();
  assert.strictEqual(sb0.logs.modals[0].kind, 'video');
  const cards0 = sb0.modal.querySelectorAll('[data-vid]');
  assert.strictEqual(cards0.length, 3);
  assert.strictEqual(cards0.find(c => c.dataset.vid === 'rooms').disabled, true);

  const rect = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }, { x: 0, y: 400 }];
  const sb1 = makeSandbox({ rooms: [{ name: 'Salon', pts: rect }] });
  sb1.api.vidModal();
  const cards1 = sb1.modal.querySelectorAll('[data-vid]');
  const roomsBtn = cards1.find(c => c.dataset.vid === 'rooms');
  assert.strictEqual(roomsBtn.disabled, false);
  assert.match(sb1.logs.modals[0].html, /1 room|1 oda/);

  roomsBtn.click();
  assert.strictEqual(sb1.logs.closedModals, 1);
  assert.strictEqual(sb1.ui.live3d, true, 'live3d enabled for recording');
  assert.ok(sb1.api.getVid());

  sb1.api.vidStop(true);
  assert.strictEqual(sb1.ui.live3d, false, 'live3d restored after stop');
});

test('vidInfo builds fit and rooms across shown floors; free mode keeps controls and DPR constant', () => {
  const rect = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }];
  const sb = makeSandbox({
    P: {
      name: 'Çok Kat',
      wallH: 270,
      floors: [
        { id: 'f0', name: 'Zemin', rooms: [{ name: 'Alt', pts: rect }] },
        { id: 'f1', name: 'Gizli', _hidden: true, rooms: [{ name: 'GizliOda', pts: rect }] },
        { id: 'f2', name: 'Üst', wallH: 300, rooms: [{ name: 'ÜstOda', pts: rect }] },
      ],
    },
    fit: { cx: 200, cz: 150, sz: 400, elev: 580, x0: 0, x1: 400, z0: 0, z1: 300 },
    ui: { view3d: true, cut3d: true },
  });

  const info = sb.api.vidInfo();
  assert.strictEqual(info.fit.w, 400);
  assert.strictEqual(info.fit.d, 300);
  assert.strictEqual(info.fit.h, 880, 'max shown floor elev 580 + wallH 300');
  assert.strictEqual(info.rooms.length, 2, 'hidden floor skipped');
  assert.strictEqual(info.rooms[0].elev, 0);
  assert.strictEqual(info.rooms[1].elev, 580);

  // Serbest mod: yörünge kontrolleri ve kesit açık kalır, DPR kilitlenir, Durdur düğmesi kaydeder
  sb.api.vidRecord('free');
  assert.strictEqual(sb.T3.ctl.enabled, true);
  assert.strictEqual(sb.ui.cut3d, true);
  sb.T3.r.setPixelRatio(0.5);
  assert.strictEqual(sb.T3.r._dpr, 1, 'pixel ratio stays constant during recording');

  const stopBtn = sb.stage.children[0].children[2];
  stopBtn.click();
  assert.strictEqual(sb.api.getVid(), null);
  assert.strictEqual(sb.logs.downloads.length, 1);
  assert.strictEqual(sb.logs.downloads[0].name, 'Çok Kat-tour.webm');
});

test('a silent encoder: the camera waits, then the recording moves on to the next format', () => {
  const opts = { silent: true, supportedMimes: ['video/mp4', 'video/webm'] }, sb = makeSandbox(opts);
  sb.api.vidRecord('orbit');
  const start = { ...sb.T3.cam.position };
  for (let i = 0; i < 20; i++) sb.stepFrame(100);
  assert.ok(Math.abs(sb.T3.cam.position.x - start.x) < 1e-6, 'the tour has not started without data');
  opts.silent = false;
  for (let i = 0; i < 40; i++) sb.stepFrame(100);
  assert.deepStrictEqual(sb.recInstances.map(r => r.options.mimeType), ['video/mp4', 'video/webm']);
  assert.strictEqual(sb.recInstances[0].state, 'inactive');
  assert.ok(Math.abs(sb.T3.cam.position.x - start.x) > 1, 'the camera moves once data arrives');
  sb.api.vidStop(true);
  assert.strictEqual(sb.logs.downloads.length, 1, 'one file, from the second recorder');
});
