/* Interactive 3D editing of walls and openings (issue #29).
   browser-smoke.js ("3D: walls and windows are selectable…") proves the opening groups, the
   window drag and its commit, window highlight and plain-wall selection with real pointer
   events, and the walk-mode smoke check proves toggleDoor3D opens a door. This file keeps
   what those checks do not reach:
   (b) opDragHit builds vertical plane from wall normal (-uy, 0, ux), falls back to horizontal, returns t from a.
   (e) Pointerup toggles door/double/slide open when not alt, otherwise selects.
   (f) Click handler resets downPt first, selects plain walls when altKey or neither grouped nor hinged.
   (g) refreshSel3D highlights furnId, wallId groups (not meshes), and opId children with BoxHelper.
   Plus geometric execution of opDragHit against synthetic walls and rays. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const src = read('app.js');

const fnSrc = name => fnSrcOf(src, name);

test('(e) pointerup handler for d3.op toggles open for door/double/slide only when not alt, otherwise just selects', () => {
  const init = fnSrc('init3D');
  const puStart = init.indexOf("window.addEventListener('pointerup'");
  const puEnd = init.indexOf('new THREE.OrbitControls', puStart);
  assert.ok(puStart > 0 && puEnd > puStart, 'pointerup handler not found');
  const puBlock = init.slice(puStart, puEnd);

  assert.ok(puBlock.includes('if (d3.op) {'), 'must handle d3.op in pointerup');
  assert.match(puBlock, /if\s*\(!alt\s*&&\s*isDoorOp\(o\)\)\s*toggleDoor3D\(o\)/, 'must toggle open only when not alt');
  assert.match(puBlock, /else\s*\{\s*refresh\(\);\s*refreshSel3D\(\);\s*\}/, 'otherwise must select (refresh and refreshSel3D)');
  assert.match(src, /const isDoorOp = o => o\.type === 'door' \|\| o\.type === 'double' \|\| o\.type === 'slide'/, 'isDoorOp must cover door / double / slide');
});

test('(f) click handler resets downPt before checking distance and selects plain walls with sel = [fd.o.id] when e.altKey or neither grouped nor hinged', () => {
  const init = fnSrc('init3D');
  const orbitIdx = init.indexOf('new THREE.OrbitControls');
  const clickBlock = init.slice(orbitIdx);

  assert.ok(clickBlock.includes('const dp = downPt; downPt = null;'), 'must reset downPt before checking distance');
  assert.ok(clickBlock.includes('sel = [fd.o.id]'), 'must select plain wall with sel = [fd.o.id]');
  assert.match(clickBlock, /e\.altKey\s*\|\|\s*(grpEditing\(fd\.o\)\s*\|\|\s*)?\(!fd\.o\.grp\s*&&\s*!\(Array\.isArray\(fd\.o\.angles\)\s*&&\s*fd\.o\.angles\.length\s*>=\s*2\)\)/, 'must select wall if altKey or wall is not grouped and not hinged');
  assert.match(clickBlock, /cur\.userData\?\.furnId/, 'pointerup must recognize hits on furniture meshes');
  assert.match(clickBlock, /!hits\.length[\s\S]{0,80}!e\.shiftKey\s*&&\s*sel\.length[\s\S]{0,80}refreshSel3D\(\)/, 'clicking empty space deselects unless Shift is held');
  const roomIdx = clickBlock.indexOf('else if (cur && cur.userData?.roomId)');
  const slabIdx = clickBlock.indexOf('else if (cur && cur.userData?.slabId)');
  const wallIdx = clickBlock.indexOf('else if (cur && cur.userData?.wallId');
  assert.ok(roomIdx > 0 && slabIdx > roomIdx && wallIdx > slabIdx, 'roomId, slabId and wallId branches missing');
  assert.match(clickBlock.slice(roomIdx, slabIdx), /toggleSel3D/, 'rooms support Shift+click multi-selection');
  assert.match(clickBlock.slice(slabIdx, wallIdx), /toggleSel3D/, 'slabs support Shift+click multi-selection');
  assert.match(clickBlock.slice(wallIdx), /toggleSel3D/, 'walls support Shift+click multi-selection');

  const pdStart = init.indexOf("r.domElement.addEventListener('pointerdown'");
  const pdEnd = init.indexOf("window.addEventListener('pointermove'", pdStart);
  assert.ok(pdStart > 0 && pdEnd > pdStart, 'pointerdown handler not found');
  const pdBlock = init.slice(pdStart, pdEnd);
  assert.match(pdBlock, /opId[\s\S]{0,350}e\.shiftKey[\s\S]{0,120}toggleSel3D/, 'openings support Shift+click multi-selection in 3D');
  assert.match(pdBlock, /furnId[\s\S]{0,450}e\.shiftKey[\s\S]{0,120}toggleSel3D/, 'furniture supports Shift+click multi-selection in 3D');
});

test('(g) refreshSel3D highlights furnId, wallId, slabId, roomId and opId children, and clears arrows on deselect', () => {
  const rSel = fnSrc('refreshSel3D');
  assert.match(rSel, /ids\.has\(u\.furnId\)\s*\|\|\s*\(ids\.has\(u\.wallId\)\s*&&\s*!c\.isMesh\)\s*\|\|\s*ids\.has\(u\.slabId\)\s*\|\|\s*ids\.has\(u\.roomId\)/, 'must highlight furnId, wallId group, slabId and roomId');
  assert.match(rSel, /for\s*\(const og of c\.children\)\s*if\s*\(og\.userData\s*&&\s*ids\.has\(og\.userData\.opId\)\)\s*h3\.push\(new THREE\.BoxHelper\(og,\s*col\)\)/, 'must highlight opId children with BoxHelper');
  assert.match(rSel, /if\s*\(!ui\.view3d\s*\|\|\s*!sel\.length\)\s*\{\s*arrows3D\(\)/, 'clearing selection in 3D must remove resize arrows');
});

test('(h) toggleSel3D handles single replacement, Shift+click add/remove and group toggles (#181)', () => {
  const toggleSel3D = new Function(`${fnSrc('toggleSel3D')} return toggleSel3D;`)();
  assert.deepStrictEqual(toggleSel3D(['w1', 'f1'], ['w2'], false), ['w2']);
  assert.deepStrictEqual(toggleSel3D(['w1'], ['f1'], true), ['w1', 'f1']);
  assert.deepStrictEqual(toggleSel3D(['w1', 'f1'], ['w1'], true), ['f1']);
  assert.deepStrictEqual(toggleSel3D(['w1', 'g1', 'g2'], ['g1', 'g2'], true), ['w1']);
  assert.deepStrictEqual(toggleSel3D(['w1', 'g1'], ['g1', 'g2'], true), ['w1', 'g1', 'g2']);
});

test('geometric opDragHit calculation: returns distance t along wall from a', () => {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }
    dot(v) {
      return this.x * v.x + this.y * v.y + this.z * v.z;
    }
  }

  class Plane {
    constructor(normal = new Vector3(1, 0, 0), constant = 0) {
      this.normal = normal;
      this.constant = constant;
    }
    setFromNormalAndCoplanarPoint(normal, point) {
      this.normal = normal;
      this.constant = -point.dot(normal);
      return this;
    }
  }

  class Ray {
    constructor(origin, direction) {
      this.origin = origin;
      this.direction = direction;
    }
    intersectPlane(plane, target) {
      const denom = plane.normal.dot(this.direction);
      if (Math.abs(denom) < 1e-6) return null;
      const t = -(this.origin.dot(plane.normal) + plane.constant) / denom;
      if (t < 0) return null;
      target.x = this.origin.x + this.direction.x * t;
      target.y = this.origin.y + this.direction.y * t;
      target.z = this.origin.z + this.direction.z * t;
      return target;
    }
  }

  const fakeThree = { Vector3, Plane };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const wLen = w => dist(w.a, w.b);

  const opDragHit = new Function('THREE', 'wLen', `
    ${fnSrc('opDragHit')}
    return opDragHit;
  `)(fakeThree, wLen);

  const ray = new Ray(new Vector3(150, 100, 500), new Vector3(0, 0, -1));

  // for wall a=(0,0) b=(400,0) and a ray from (150, 100, 500) pointing straight at -z, t is 150
  const hit1 = opDragHit(ray, { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }, 0);
  assert.ok(hit1, 'hit1 should not be null');
  assert.strictEqual(Math.round(hit1.t), 150);

  // for wall a=(400,0) b=(0,0) the same ray gives t=250
  const hit2 = opDragHit(ray, { a: { x: 400, y: 0 }, b: { x: 0, y: 0 } }, 0);
  assert.ok(hit2, 'hit2 should not be null');
  assert.strictEqual(Math.round(hit2.t), 250);
});

test('(i) 3D short right-click threshold and walk/placing/fp3d mode exclusions (#218)', () => {
  const line = src.slice(src.indexOf('const RCLICK_3D_MAX_DIST'), src.indexOf('\n', src.indexOf('const RCLICK_3D_MAX_DIST')));
  const api = new Function(`
    ${line}
    ${fnSrc('can3DRightClick')}
    ${fnSrc('track3DRightMove')}
    ${fnSrc('is3DShortRightClick')}
    return { RCLICK_3D_MAX_DIST, can3DRightClick, track3DRightMove, is3DShortRightClick };
  `)();

  assert.strictEqual(api.can3DRightClick({ view3d: true, walk: false, walkPick: false, place3d: false, fp3d: false }), true);
  assert.strictEqual(api.can3DRightClick({ view3d: false, walk: false, walkPick: false, place3d: false, fp3d: false }), false);
  assert.strictEqual(api.can3DRightClick({ view3d: true, walk: true, walkPick: false, place3d: false, fp3d: false }), false);
  assert.strictEqual(api.can3DRightClick({ view3d: true, walk: false, walkPick: true, place3d: false, fp3d: false }), false);
  assert.strictEqual(api.can3DRightClick({ view3d: true, walk: false, walkPick: false, place3d: true, fp3d: false }), false);
  assert.strictEqual(api.can3DRightClick({ view3d: true, walk: false, walkPick: false, place3d: false, fp3d: true }), false);

  // Short click within threshold succeeds
  const d1 = { x: 200, y: 200, dragged: false };
  api.track3DRightMove(d1, { x: 202, y: 202 });
  assert.strictEqual(api.is3DShortRightClick(d1, { x: 202, y: 202 }), true);

  // Dragging beyond threshold marks dragged even if pointer returns near origin
  const d2 = { x: 200, y: 200, dragged: false };
  api.track3DRightMove(d2, { x: 220, y: 200 });
  api.track3DRightMove(d2, { x: 200, y: 200 });
  assert.strictEqual(api.is3DShortRightClick(d2, { x: 200, y: 200 }), false);

  // Direct pointerup far away fails even without move event
  const d3 = { x: 200, y: 200, dragged: false };
  assert.strictEqual(api.is3DShortRightClick(d3, { x: 215, y: 200 }), false);

  const init = fnSrc('init3D');
  assert.match(init, /addEventListener\('contextmenu',\s*e\s*=>\s*e\.preventDefault\(\)\)/);
  assert.match(init, /if\s*\(e\.button === 2\)[\s\S]{0,650}openCtxMenu\(e,\s*\{\s*in3d:\s*true/);
});
