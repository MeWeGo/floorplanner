/* Battery saver 3D & cutaway walls: lowPower3D, battery watcher, baseDpr3D,
   markShadows, cutNormalSide, wallClusterCentroids, cutawayHides, updateCutaway3D,
   and render-path preservation. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf } = require('./helpers/repo');

const js = read('app.js');

function makeLowPowerSandbox(opts = {}) {
  let _bat = null;
  const listeners = {};
  const batObj = opts.battery ? {
    level: opts.battery.level,
    charging: opts.battery.charging,
    addEventListener(ev, fn) { listeners[ev] = fn; },
  } : null;

  const storage = opts.throwStorage
    ? { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }
    : {
        getItem(k) { return Object.prototype.hasOwnProperty.call(opts, 'pref') && k === 'fp_lowpow' ? opts.pref : null; },
        setItem() {},
      };

  const nav = {
    connection: opts.saveData ? { saveData: true } : undefined,
    deviceMemory: opts.deviceMemory,
    hardwareConcurrency: opts.hardwareConcurrency,
    getBattery: batObj ? () => Promise.resolve(batObj) : undefined,
  };
  const mm = q => ({ matches: !!(opts.coarse && q === '(pointer: coarse)') });
  const win = { devicePixelRatio: opts.dpr || 2 };

  const fn = new Function('localStorage', 'navigator', 'matchMedia', 'window', `
    let _batLow3D = false, _batWatch3D = false;
    let T3 = ${opts.hasT3 ? '{ low: false, r: { shadowMap: { enabled: true, needsUpdate: false }, getPixelRatio: () => 2, setPixelRatio() {}, setSize() {} } }' : 'null'};
    const ui = { shot: ${!!opts.shot} };
    const THREE = { PCFSoftShadowMap: 2 };
    const $ = () => null;
    function applyDpr3D() {}
    function syncLowPowUI() {}
    function req3D() {}
    ${fnSrcOf(js, 'lowPower3D')}
    ${fnSrcOf(js, 'watchBattery3D')}
    ${fnSrcOf(js, 'applyLowPower3D')}
    ${constLineOf(js, 'baseDpr3D')}
    ${fnSrcOf(js, 'markShadows')}
    return { lowPower3D, watchBattery3D, applyLowPower3D, baseDpr3D, markShadows, getT3: () => T3 };
  `);
  const api = fn(storage, nav, mm, win);
  return { ...api, batObj, listeners };
}

test('lowPower3D: user overrides (on/off) and storage failure fallback', () => {
  assert.strictEqual(makeLowPowerSandbox({ pref: 'on', deviceMemory: 16, dpr: 2 }).lowPower3D(), true);
  assert.strictEqual(makeLowPowerSandbox({ pref: 'off', saveData: true, deviceMemory: 2, coarse: true, hardwareConcurrency: 2 }).lowPower3D(), false);
  assert.strictEqual(makeLowPowerSandbox({ throwStorage: true, deviceMemory: 16, hardwareConcurrency: 8 }).lowPower3D(), false);
  assert.strictEqual(makeLowPowerSandbox({ throwStorage: true, saveData: true }).lowPower3D(), true);
  assert.strictEqual(makeLowPowerSandbox({ pref: null, deviceMemory: 8, hardwareConcurrency: 8 }).lowPower3D(), false);
});

test('lowPower3D: auto detection rules (saveData, deviceMemory, coarse+cores)', () => {
  assert.strictEqual(makeLowPowerSandbox({ saveData: true }).lowPower3D(), true);
  assert.strictEqual(makeLowPowerSandbox({ deviceMemory: 4 }).lowPower3D(), true);
  assert.strictEqual(makeLowPowerSandbox({ deviceMemory: 2 }).lowPower3D(), true);
  assert.strictEqual(makeLowPowerSandbox({ deviceMemory: 8 }).lowPower3D(), false);
  assert.strictEqual(makeLowPowerSandbox({ coarse: true, hardwareConcurrency: 4 }).lowPower3D(), true);
  assert.strictEqual(makeLowPowerSandbox({ coarse: true, hardwareConcurrency: 8 }).lowPower3D(), false);
  assert.strictEqual(makeLowPowerSandbox({ coarse: false, hardwareConcurrency: 2 }).lowPower3D(), false);
});

test('lowPower3D: cached getBattery check and levelchange/chargingchange updates T3.low', async () => {
  const sb = makeLowPowerSandbox({
    hasT3: true,
    battery: { level: 0.15, charging: false },
  });
  sb.watchBattery3D();
  await new Promise(r => setImmediate(r));
  assert.strictEqual(sb.lowPower3D(), true);
  assert.strictEqual(sb.getT3().low, true);
  assert.strictEqual(sb.baseDpr3D(), 1);
  assert.strictEqual(sb.getT3().r.shadowMap.enabled, true);

  // markShadows still updates shadow maps while in low power
  sb.getT3().r.shadowMap.needsUpdate = false;
  sb.markShadows();
  assert.strictEqual(sb.getT3().r.shadowMap.needsUpdate, true);

  // plugging in charger clears low power
  sb.batObj.charging = true;
  sb.listeners.chargingchange();
  assert.strictEqual(sb.lowPower3D(), false);
  assert.strictEqual(sb.getT3().low, false);
  assert.strictEqual(sb.baseDpr3D(), 2);
  assert.strictEqual(sb.getT3().r.shadowMap.enabled, true);

  // unplugging above 20% stays normal, dropping below 20% re-enters low power
  sb.batObj.charging = false;
  sb.batObj.level = 0.25;
  sb.listeners.levelchange();
  assert.strictEqual(sb.getT3().low, false);

  sb.batObj.level = 0.19;
  sb.listeners.levelchange();
  assert.strictEqual(sb.getT3().low, true);
  assert.strictEqual(sb.getT3().r.shadowMap.enabled, true);
});

test('lowPower3D never changes shadowMap.enabled in live view or renders', () => {
  const apply = fnSrcOf(js, 'applyLowPower3D');
  assert.doesNotMatch(apply, /shadowMap/, 'applyLowPower3D must never touch shadowMap');

  const mark = fnSrcOf(js, 'markShadows');
  assert.doesNotMatch(mark, /shadowMap\.enabled|T3\.low/, 'markShadows must not check T3.low or touch shadowMap.enabled');

  const init = fnSrcOf(js, 'init3D');
  assert.match(init, /r\.shadowMap\.enabled = true/, 'init3D always keeps shadowMap.enabled = true');

  const hq = fnSrcOf(js, 'render3DHQ');
  assert.doesNotMatch(hq, /shadowMap\.enabled\s*=/, 'render3DHQ must not assign shadowMap.enabled');
});

test('cutawayHides: hides front wall, keeps back/side walls and top view visible', () => {
  const cutawayHides = new Function(`${fnSrcOf(js, 'cutawayHides')}\nreturn cutawayHides;`)();
  const front = { cx: 200, cz: 400, nx: 0, nz: 1 };
  const back = { cx: 200, cz: 0, nx: 0, nz: -1 };
  const left = { cx: 0, cz: 200, nx: -1, nz: 0 };
  const right = { cx: 400, cz: 200, nx: 1, nz: 0 };

  const camSouth = { x: 200, y: 300, z: 900 };
  const target = { x: 200, y: 50, z: 200 };
  assert.strictEqual(cutawayHides(front, camSouth, target), true);
  assert.strictEqual(cutawayHides(back, camSouth, target), false);
  assert.strictEqual(cutawayHides(left, camSouth, target), false);
  assert.strictEqual(cutawayHides(right, camSouth, target), false);

  // diagonal SE view hides both front-facing walls (south and east)
  const camSE = { x: 900, y: 350, z: 900 };
  assert.strictEqual(cutawayHides(front, camSE, target), true);
  assert.strictEqual(cutawayHides(right, camSE, target), true);
  assert.strictEqual(cutawayHides(back, camSE, target), false);
  assert.strictEqual(cutawayHides(left, camSE, target), false);

  // camera inside room: wall behind camera stays visible
  const camInside = { x: 200, y: 165, z: 300 };
  const targetNorth = { x: 200, y: 100, z: 100 };
  assert.strictEqual(cutawayHides(front, camInside, targetNorth), false);
  assert.strictEqual(cutawayHides(back, camInside, targetNorth), false);

  // top / plan camera hides nothing
  const camTop = { x: 200, y: 2000, z: 201 };
  const targetTop = { x: 200, y: 0, z: 200 };
  for (const w of [front, back, left, right]) {
    assert.strictEqual(cutawayHides(w, camTop, targetTop), false);
    assert.strictEqual(cutawayHides(w, { x: 200, y: 2000, z: 200 }, targetTop), false);
  }
  // interior partition is never hidden even when camera looks directly through it
  assert.strictEqual(cutawayHides({ ...front, inner: true }, camSouth, target), false);
});

test('cutNormalSide & wallClusterCentroids: separate buildings, L-shape and interior partition', () => {
  const { cutNormalSide, wallClusterCentroids } = new Function(`
    ${constLineOf(js, 'dist')}
    ${constLineOf(js, 'wLen')}
    ${fnSrcOf(js, 'pointInPoly')}
    ${constLineOf(js, 'CUTAWAY_PROBE_DIST')}
    ${fnSrcOf(js, 'wallClusterCentroids')}
    ${fnSrcOf(js, 'cutNormalSide')}
    return { cutNormalSide, wallClusterCentroids };
  `)();

  const rect = (x0, y0, x1, y1) => [
    { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
  ];
  const rectWalls = (x0, y0, x1, y1) => [
    { a: { x: x0, y: y0 }, b: { x: x1, y: y0 } }, // north
    { a: { x: x1, y: y0 }, b: { x: x1, y: y1 } }, // east
    { a: { x: x1, y: y1 }, b: { x: x0, y: y1 } }, // south
    { a: { x: x0, y: y1 }, b: { x: x0, y: y0 } }, // west
  ];

  // 1) Two separate buildings: with rooms AND without rooms (cluster centroid fallback)
  const b1 = rectWalls(0, 0, 400, 400);
  const b2 = rectWalls(1000, 0, 1400, 400);
  const twoWalls = [...b1, ...b2];
  const twoCentroids = wallClusterCentroids(twoWalls);
  const expectedTwo = [
    [0, -1], [1, 0], [0, 1], [-1, 0],
    [0, -1], [1, 0], [0, 1], [-1, 0],
  ];
  // No rooms/slabs -> cluster centroids separate Building 1 (200,200) and Building 2 (1200,200)
  twoWalls.forEach((w, i) => {
    const s = cutNormalSide(w, [], twoCentroids[i]);
    assert.strictEqual(s.inner, false);
    assert.ok(Math.abs(s.nx - expectedTwo[i][0]) < 1e-6 && Math.abs(s.nz - expectedTwo[i][1]) < 1e-6,
      `no-room two-building wall ${i} expected (${expectedTwo[i]}), got (${s.nx}, ${s.nz})`);
  });
  // With rooms -> footprint check also gives outward normals on both buildings
  const twoPolys = [rect(0, 0, 400, 400), rect(1000, 0, 1400, 400)];
  twoWalls.forEach((w, i) => {
    const s = cutNormalSide(w, twoPolys, twoCentroids[i]);
    assert.strictEqual(s.inner, false);
    assert.ok(Math.abs(s.nx - expectedTwo[i][0]) < 1e-6 && Math.abs(s.nz - expectedTwo[i][1]) < 1e-6,
      `with-room two-building wall ${i} expected (${expectedTwo[i]}), got (${s.nx}, ${s.nz})`);
  });

  // 2) L-shaped plan: inner concave walls must point into the empty notch, not inward into the wing
  const lPoly = [
    { x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 600 },
    { x: 800, y: 600 }, { x: 800, y: 800 }, { x: 0, y: 800 },
  ];
  const lWalls = lPoly.map((p, i) => ({ a: p, b: lPoly[(i + 1) % lPoly.length] }));
  const lCentroids = wallClusterCentroids(lWalls);
  const expectedL = [
    [0, -1], // top of vertical wing
    [1, 0],  // inner vertical wall facing concave notch (+x)
    [0, -1], // inner horizontal wall facing concave notch (-y)
    [1, 0],  // east wall of horizontal wing
    [0, 1],  // bottom wall
    [-1, 0], // west wall
  ];
  lWalls.forEach((w, i) => {
    const s = cutNormalSide(w, [lPoly], lCentroids[i]);
    assert.strictEqual(s.inner, false);
    assert.ok(Math.abs(s.nx - expectedL[i][0]) < 1e-6 && Math.abs(s.nz - expectedL[i][1]) < 1e-6,
      `L-shape wall ${i} expected (${expectedL[i]}), got (${s.nx}, ${s.nz})`);
  });

  // 3) Interior partition between two rooms: marked inner: true and skipped by updateCutaway3D
  const leftRoom = rect(0, 0, 300, 400);
  const rightRoom = rect(300, 0, 600, 400);
  const partWall = { a: { x: 300, y: 0 }, b: { x: 300, y: 400 } };
  const partSide = cutNormalSide(partWall, [leftRoom, rightRoom], { x: 300, y: 200 });
  assert.strictEqual(partSide.inner, true);

  const outerSide = cutNormalSide({ a: { x: 0, y: 400 }, b: { x: 600, y: 400 } }, [leftRoom, rightRoom], { x: 300, y: 200 });
  assert.strictEqual(outerSide.inner, false);
  assert.ok(Math.abs(outerSide.nx) < 1e-6 && Math.abs(outerSide.nz - 1) < 1e-6);

  const updSb = new Function(`
    const ui = { cut3d: true, view3d: true, shot: false, modal: null };
    const _cutCam = { x: NaN, y: NaN, z: NaN, tx: NaN, ty: NaN, tz: NaN };
    const innerObj = { visible: true };
    const outerObj = { visible: true };
    const T3 = {
      walk: null,
      cutDirty: true,
      cam: { position: { x: 300, y: 300, z: 900 } },
      ctl: { target: { x: 300, y: 50, z: 200 } },
      cutWalls: [
        { obj: innerObj, cx: 300, cz: 200, nx: 0, nz: 1, inner: true },
        { obj: outerObj, cx: 300, cz: 400, nx: 0, nz: 1, inner: false },
      ],
      cutExtras: [],
    };
    function markScene3D() {}
    function restoreCutaway3D() {}
    ${fnSrcOf(js, 'cutawayHides')}
    ${fnSrcOf(js, 'updateCutaway3D')}
    updateCutaway3D(true);
    return { innerVis: innerObj.visible, outerVis: outerObj.visible };
  `)();
  assert.strictEqual(updSb.innerVis, true, 'interior partition stays visible');
  assert.strictEqual(updSb.outerVis, false, 'outer front wall is hidden');
});

test('3D loop, raycasting and render paths honour low-power and cutaway guards', () => {
  const draw = fnSrcOf(js, 'draw3D');
  assert.match(draw, /if \(!T3\.low \|\| ui\.shot\) mirrorsUpdate\(/, 'low power skips mirrorsUpdate in live view only');

  const loop = fnSrcOf(js, 'loop3D');
  assert.match(loop, /T3\.low[\s\S]*33/, 'low power caps continuous navigation loop to 30 fps (33 ms)');
  assert.match(loop, /T3\.rebuilt/, 'rebuilds draw immediately without waiting 33 ms');
  assert.match(loop, /updateCutaway3D/, 'loop3D updates cutaway on camera movement');

  const hq = fnSrcOf(js, 'render3DHQ');
  assert.match(hq, /restoreCutaway3D\(\)/, 'render3DHQ restores cutaway walls before rendering');
  assert.doesNotMatch(hq, /shadowMap\.enabled\s*=/, 'render3DHQ never mutates shadowMap.enabled');

  const dataUrl = fnSrcOf(js, 'render3DDataUrl');
  assert.match(dataUrl, /restoreCutaway3D\(\)/, 'render3DDataUrl restores cutaway walls before capture');

  const upd = fnSrcOf(js, 'updateCutaway3D');
  assert.match(upd, /!ui\.cut3d \|\| !ui\.view3d \|\| T3\.walk \|\| ui\.shot \|\| ui\.modal === 'studio'/, 'cutaway only runs in live orbit mode');

  const init = fnSrcOf(js, 'init3D');
  assert.match(init, /isShown3D\(h\.object\)/, '3D selection raycasting filters out hidden cutaway walls');
});
