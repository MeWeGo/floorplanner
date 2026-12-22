/* Kat planı denetimi (js/plan-check.js) testleri:
   - Kapı engeli (doorBlocked): 4 kanat/yön birleşimi, halı/tavan lambası/sandalye hariç tutma, içbükey poli ve yuvarlak eşya
   - Kapısız oda (noDoor): arch, açık kenar, merdiven ve merdiven boşluğu muafiyeti
   - Dar kapı (narrowDoor): < 70 cm info, >= 70 cm muaf
   - Dar geçit (narrow): 45 cm dar koridor yakalanır, 90 cm geçit yakalanmaz, çoklu kapı / tıkalı kapı durumu
   - Bozuk veri dayanımı, 60 oda + 400 eşya hız testi (< 300 ms), gerçek TEMPLATES çıktıları */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf, markerBlock, matchBracket } = require('./helpers/repo');

const src = read('app.js');
const checkSrc = read('js/plan-check.js');
const fnSrc = name => fnSrcOf(src, name);
const constSrc = name => constLineOf(src, name);

function arrayDecl(name) {
  const m = new RegExp(`(^|\\n)[ \\t]*const\\s+${name}\\s*=\\s*\\[`).exec(src);
  if (!m) throw new Error('const ' + name + ' missing');
  const open = m.index + m[0].length - 1;
  return src.slice(m.index + m[1].length, matchBracket(src, open) + 1) + ';';
}

function makePlanCheckSandbox() {
  let nextId = 1;
  const api = new Function('nextIdFn', `
    let lang = 'en';
    const uid = () => 'id' + String(nextIdFn()).padStart(5, '0');
    const pid = () => uid() + uid();
    const L = (tr, en) => (lang === 'en' ? en : tr);
    ${constSrc('clamp')}
    ${constSrc('dist')}
    ${constSrc('KINDS')}
    ${markerBlock(src, 'CURVED-WALL')}
    const toast = () => {};

    ${constSrc('itemName')}
    ${arrayDecl('CAT_DEFS')}
    ${constSrc('CATALOG')}
    ${constSrc('BYID')}
    ${constSrc('CAT_ELEV')}
    ${markerBlock(src, 'LIGHT-PARAM')}
    ${markerBlock(src, 'PARTS-ENGINE')}
    ${fnSrc('billiardParts')}
    ${constSrc('CAT_PARTS')}
    ${arrayDecl('OPENINGS')}
    ${constSrc('OPDEF')}
    ${constSrc('ROOMCOL')}
    ${constSrc('FURN_ELEV_MAX')}
    ${constSrc('newFloor')}
    ${constSrc('newProject')}

    let P = newProject();
    let fi = 0;
    ${constSrc('F')}
    ${constSrc('wLen')}
    ${constSrc('wAng')}
    ${constSrc('floorH')}
    ${constSrc('curFloorH')}
    ${fnSrc('segProj')}
    ${fnSrc('polyArea')}
    ${fnSrc('polyCentroid')}
    ${fnSrc('pointInPoly')}
    ${fnSrc('opPos')}
    const furnTilted = () => false;
    ${fnSrc('furnCorners')}
    ${fnSrc('visFloor')}
    const roofDefaults = o => o;
    const isAccFan = () => false;

    ${fnSrc('simplifyLoop')}
    // Canvas olmadan gerçek duvar kalınlığıyla oda algılama (şablonların gerçek oda çokgenleri için)
    function detectRoom(p) {
      const f = expandCurved(F()); if (!f.walls.length) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const w of f.walls) for (const q of [w.a, w.b]) {
        x0 = Math.min(x0, q.x - w.t); y0 = Math.min(y0, q.y - w.t);
        x1 = Math.max(x1, q.x + w.t); y1 = Math.max(y1, q.y + w.t);
      }
      x0 -= 60; y0 -= 60; x1 += 60; y1 += 60;
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) return 'open';
      const W = x1 - x0, H = y1 - y0, res = Math.max(2, Math.max(W, H) / 1800);
      const cw = Math.ceil(W / res), ch = Math.ceil(H / res);
      const wallMask = new Uint8Array(cw * ch);
      for (const w of f.walls) {
        const L = wLen(w); if (L < 0.5) continue;
        const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, ht = w.t / 2;
        const bx0 = Math.max(0, Math.floor((Math.min(w.a.x, w.b.x) - ht - x0) / res));
        const bx1 = Math.min(cw - 1, Math.ceil((Math.max(w.a.x, w.b.x) + ht - x0) / res));
        const by0 = Math.max(0, Math.floor((Math.min(w.a.y, w.b.y) - ht - y0) / res));
        const by1 = Math.min(ch - 1, Math.ceil((Math.max(w.a.y, w.b.y) + ht - y0) / res));
        for (let iy = by0; iy <= by1; iy++) {
          const cy = y0 + (iy + 0.5) * res;
          for (let ix = bx0; ix <= bx1; ix++) {
            const cx = x0 + (ix + 0.5) * res;
            const dx = cx - w.a.x, dy = cy - w.a.y;
            const along = dx * ux + dy * uy, perp = Math.abs(-dx * uy + dy * ux);
            if (perp <= ht && along >= -ht && along <= L + ht) wallMask[iy * cw + ix] = 1;
          }
        }
      }
      const free = i => !wallMask[i];
      const sx = Math.floor((p.x - x0) / res), sy = Math.floor((p.y - y0) / res);
      if (!free(sy * cw + sx)) return null;
      const vis = new Uint8Array(cw * ch), stack = [sy * cw + sx]; vis[stack[0]] = 1;
      const cells = []; let open = false;
      while (stack.length) {
        const i = stack.pop(), x = i % cw, y = (i / cw) | 0; cells.push(i);
        if (x === 0 || y === 0 || x === cw - 1 || y === ch - 1) { open = true; break; }
        for (const j of [i - 1, i + 1, i - cw, i + cw]) if (!vis[j] && free(j)) { vis[j] = 1; stack.push(j); }
      }
      if (open) return 'open';
      const V = cw + 1, edges = new Map();
      const add = (a, b) => { if (!edges.has(a)) edges.set(a, []); edges.get(a).push(b); };
      const inR = (x, y) => x >= 0 && y >= 0 && x < cw && y < ch && vis[y * cw + x];
      for (const i of cells) {
        const x = i % cw, y = (i / cw) | 0;
        if (!inR(x, y - 1)) add(y * V + x, y * V + x + 1);
        if (!inR(x + 1, y)) add(y * V + x + 1, (y + 1) * V + x + 1);
        if (!inR(x, y + 1)) add((y + 1) * V + x + 1, (y + 1) * V + x);
        if (!inR(x - 1, y)) add((y + 1) * V + x, y * V + x);
      }
      let bestLoop = null, bestA = 0;
      while (edges.size) {
        const start = edges.keys().next().value; const loop = [start]; let cur = start;
        for (;;) {
          const arr = edges.get(cur); if (!arr) break;
          const nxt = arr.pop(); if (!arr.length) edges.delete(cur);
          if (nxt === start) break; loop.push(nxt); cur = nxt;
        }
        const pts = loop.map(k => ({ x: x0 + (k % V) * res, y: y0 + Math.floor(k / V) * res }));
        const a = polyArea(pts); if (a > bestA) { bestA = a; bestLoop = pts; }
      }
      if (!bestLoop) return null;
      let pts = bestLoop.filter((q, i, a) => {
        const pr = a[(i - 1 + a.length) % a.length], nx = a[(i + 1) % a.length];
        return Math.abs((q.x - pr.x) * (nx.y - q.y) - (q.y - pr.y) * (nx.x - q.x)) > 1e-6;
      });
      pts = simplifyLoop(pts, res * 1.1).map(q => ({ x: Math.round(q.x), y: Math.round(q.y) }));
      return pts.length >= 3 ? pts : null;
    }

    ${fnSrc('mkWall')}
    ${constSrc('LOW_WALL')}
    ${fnSrc('isLowWall')}
    ${constSrc('GATE_PRESET')}
    ${fnSrc('opType')}
    ${fnSrc('mkOp')}
    ${fnSrc('mkFurn')}
    ${fnSrc('mkRoom')}
    ${fnSrc('addRectWalls')}
    ${fnSrc('strHash')}
    ${constSrc('roomWbSig')}
    ${fnSrc('roomWbSet')}
    ${fnSrc('autoRoomAt')}
    ${fnSrc('tplCtx')}
    ${arrayDecl('TEMPLATES')}

    ${checkSrc}

    return {
      BYID, OPDEF, TEMPLATES, newProject, newFloor, visFloor,
      mkWall, mkOp, mkFurn, mkRoom, addRectWalls, autoRoomAt,
      planCheckFloor, planCheckCount,
      get P() { return P; }, set P(v) { P = v; },
      get fi() { return fi; }, set fi(v) { fi = v; },
    };
  `)(() => nextId++);
  return api;
}

const sb = makePlanCheckSandbox();

function freshFloor() {
  sb.P = sb.newProject();
  sb.fi = 0;
  return sb.P.floors[0];
}

test('doorBlocked: free door gives no issue; sofa in front and cabinet in leaf sweep are reported', () => {
  const f = freshFloor();
  const [top] = sb.addRectWalls(0, 0, 500, 400);
  const op = sb.mkOp(sb.OPDEF.door, top, 250);
  f.ops.push(op);
  sb.autoRoomAt({ x: 250, y: 200 }, true);

  // Free door -> no issues
  assert.deepStrictEqual(sb.planCheckFloor(sb.visFloor(f)), []);

  // Sofa in front of door (passage rectangle: y = -55..55, centred at x=250)
  const sofa = sb.mkFurn(sb.BYID.sofa3, 250, 35, 0);
  f.furn.push(sofa);
  let issues = sb.planCheckFloor(sb.visFloor(f));
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].code, 'doorBlocked');
  assert.strictEqual(issues[0].sev, 'warn');
  assert.deepStrictEqual(issues[0].ids, [op.id, sofa.id]);
  assert.strictEqual(sb.planCheckCount(issues), 1);

  // Replace sofa with a cabinet ONLY inside the leaf sweep (outside 45 cm passage rect)
  f.furn.length = 0;
  // Door at x=250, y=0, w=90, flip=0, side=1 -> hinge at x=205, swings to +y up to y=90.
  // Passage rect extends to y = 10 + 45 = 55. Cabinet at x=225, y=73 (y=58..88) is outside passage, inside sweep!
  const cab = sb.mkFurn(sb.BYID.night, 225, 73, 0); // 45x40 -> x=202.5..247.5, y=53..93 (mostly y>55, deep inside sweep)
  cab.d = 30; cab.y = 73; // y = 58..88, completely outside passage (y<=55) and inside sweep (r<=90)
  f.furn.push(cab);
  issues = sb.planCheckFloor(sb.visFloor(f));
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].code, 'doorBlocked');
  assert.deepStrictEqual(issues[0].ids, [op.id, cab.id]);

  // All 4 side / flip combinations: cabinet at (225, 73) only blocks side=1, flip=0;
  // moving to each quadrant verifies sweep follows side and flip properly.
  // Test each of the 4 (side, flip) combinations: place cabinet at y = sd * 73, x = 250 - fl * 25 (near hinge)
  // and verify it blocks ONLY when the cabinet is in THAT quadrant's sweep!
  const combos = [
    { side: 1, flip: 0, hitX: 225, hitY: 73, missX: 275, missY: -73 },
    { side: 1, flip: 1, hitX: 275, hitY: 73, missX: 225, missY: -73 },
    { side: -1, flip: 0, hitX: 225, hitY: -73, missX: 275, missY: 73 },
    { side: -1, flip: 1, hitX: 275, hitY: -73, missX: 225, missY: 73 },
  ];
  for (const c of combos) {
    op.side = c.side; op.flip = c.flip;
    // Note: for wall y=0, outside is y<0; let's check hit vs opposite-side miss
    cab.x = c.hitX; cab.y = c.hitY;
    assert.strictEqual(sb.planCheckFloor(sb.visFloor(f)).some(x => x.code === 'doorBlocked'), true, `expected hit for side=${c.side} flip=${c.flip}`);
    cab.x = c.missX; cab.y = c.missY;
    assert.strictEqual(sb.planCheckFloor(sb.visFloor(f)).some(x => x.code === 'doorBlocked'), false, `expected miss on non-swing side for side=${c.side} flip=${c.flip}`);
  }
});

test('doorBlocked: rug, ceiling lamp, chair, high-elevated item, stairs/ramp/roof do not count; poly & round work', () => {
  const f = freshFloor();
  const [top] = sb.addRectWalls(0, 0, 500, 400);
  const op = sb.mkOp(sb.OPDEF.door, top, 250);
  f.ops.push(op);
  sb.autoRoomAt({ x: 250, y: 200 }, true);

  // Rug (h=2 < 5), ceiling lamp (mount:'ceil', elev=258), chair (movable), ochair (movable), high item (elev=190), stairs
  f.furn.push(
    sb.mkFurn(sb.BYID.rug, 250, 50, 0),
    sb.mkFurn(sb.BYID.lampCeil, 250, 40, 0),
    sb.mkFurn(sb.BYID.chair, 250, 40, 0),
    sb.mkFurn(sb.BYID.ochair, 250, 40, 0),
    Object.assign(sb.mkFurn(sb.BYID.dresser, 250, 40, 0), { elev: 190 }),
    sb.mkFurn(sb.BYID.stairs, 250, 40, 0),
  );
  assert.deepStrictEqual(sb.planCheckFloor(sb.visFloor(f)), []);

  // Concave L-shaped poly item overlapping doorway
  const lPoly = {
    id: 'poly1', type: 'custom', k: 'poly', w: 120, d: 120, h: 80, x: 250, y: 40, rot: 0,
    pts: [{ x: -60, y: -60 }, { x: 60, y: -60 }, { x: 60, y: 60 }, { x: 20, y: 60 }, { x: 20, y: -20 }, { x: -60, y: -20 }],
  };
  f.furn.push(lPoly);
  let issues = sb.planCheckFloor(sb.visFloor(f));
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].code, 'doorBlocked');
  assert.deepStrictEqual(issues[0].ids, [op.id, 'poly1']);

  // Round table overlapping doorway
  f.furn = [sb.mkFurn(sb.BYID.tableR, 250, 40, 0)];
  issues = sb.planCheckFloor(sb.visFloor(f));
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].code, 'doorBlocked');
});

test('noDoor: room without door is reported; arch, open side, stairs inside, stair void are exempt', () => {
  const f = freshFloor();
  const [top] = sb.addRectWalls(0, 0, 400, 300);
  const rm = sb.autoRoomAt({ x: 200, y: 150 }, true);

  // Only a window -> noDoor
  f.ops.push(sb.mkOp(sb.OPDEF.window, top, 200));
  let issues = sb.planCheckFloor(sb.visFloor(f));
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].code, 'noDoor');
  assert.strictEqual(issues[0].sev, 'warn');
  assert.deepStrictEqual(issues[0].ids, [rm.id]);

  // Arch -> exempt
  f.ops = [sb.mkOp(sb.OPDEF.arch, top, 200)];
  assert.deepStrictEqual(sb.planCheckFloor(sb.visFloor(f)), []);

  // No ops, but stairs inside -> exempt
  f.ops = [];
  f.furn = [sb.mkFurn(sb.BYID.stairs, 200, 150, 0)];
  assert.deepStrictEqual(sb.planCheckFloor(sb.visFloor(f)), []);

  // Stair void overlapping room -> exempt
  f.furn = [];
  f.voids.push({ id: 'v1', type: 'stair', pts: [{ x: 150, y: 100 }, { x: 250, y: 100 }, { x: 250, y: 200 }, { x: 150, y: 200 }] });
  assert.deepStrictEqual(sb.planCheckFloor(sb.visFloor(f)), []);

  // Open side (>= 60 cm missing wall) -> exempt
  f.voids = [];
  f.walls.pop(); // remove left wall
  assert.deepStrictEqual(sb.planCheckFloor(sb.visFloor(f)), []);
});

test('narrowDoor: 65 cm door gives info narrowDoor with rounded width; 70 cm does not', () => {
  const f = freshFloor();
  const [top] = sb.addRectWalls(0, 0, 500, 400);
  const op65 = sb.mkOp(sb.OPDEF.door, top, 150);
  op65.w = 64.6;
  const op70 = sb.mkOp(sb.OPDEF.door, top, 350);
  op70.w = 70;
  f.ops.push(op65, op70);
  sb.autoRoomAt({ x: 250, y: 200 }, true);

  const issues = sb.planCheckFloor(sb.visFloor(f));
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].code, 'narrowDoor');
  assert.strictEqual(issues[0].sev, 'info');
  assert.strictEqual(issues[0].v, 65);
  assert.deepStrictEqual(issues[0].ids, [op65.id]);
  assert.strictEqual(sb.planCheckCount(issues), 0); // info does not count as warn
});

test('narrow: two rows of cabinets leaving 45 cm gap trigger narrow; 90 cm gap does not; multi-door & blocked-door rules', () => {
  const f = freshFloor();
  const [top, , bottom] = sb.addRectWalls(0, 0, 600, 500);
  const d1 = sb.mkOp(sb.OPDEF.door, top, 150);
  f.ops.push(d1);
  const rm = sb.autoRoomAt({ x: 300, y: 250 }, true);

  // Build two rows of cabinets across x=300 (y = 10..220 and y = 265..490 -> 45 cm gap at y = 220..265)
  const rowTop = Object.assign(sb.mkFurn(sb.BYID.wardrobe, 300, 115, 0), { w: 60, d: 210 });
  const rowBot = Object.assign(sb.mkFurn(sb.BYID.wardrobe, 300, 377.5, 0), { w: 60, d: 225 });
  f.furn.push(rowTop, rowBot);

  let issues = sb.planCheckFloor(sb.visFloor(f));
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].code, 'narrow');
  assert.strictEqual(issues[0].sev, 'warn');
  assert.deepStrictEqual(issues[0].ids, [rm.id]);
  assert.ok(issues[0].x > 330, 'unreached pocket should be on the right side of the gap');

  // Adding a second door on the right half reaches both sides -> no narrow issue
  const d2 = sb.mkOp(sb.OPDEF.door, bottom, 150); // bottom runs x=600..0 -> d=150 is x=450
  f.ops.push(d2);
  assert.deepStrictEqual(sb.planCheckFloor(sb.visFloor(f)), []);
  f.ops.pop();

  // If the only entrance is completely boxed in (no walkable cell within 95 cm), do not report 'narrow'
  const boxBlock = Object.assign(sb.mkFurn(sb.BYID.wardrobe, 150, 75, 0), { w: 220, d: 130 });
  f.furn.push(boxBlock);
  issues = sb.planCheckFloor(sb.visFloor(f));
  assert.strictEqual(issues.some(x => x.code === 'narrow'), false);
  assert.strictEqual(issues.some(x => x.code === 'doorBlocked'), true);
  f.furn.pop();

  // Widen gap to 90 cm (y = 200..290) -> clear passage, no narrow issue
  rowTop.d = 190; rowTop.y = 105; // y = 10..200
  rowBot.d = 200; rowBot.y = 390; // y = 290..490
  issues = sb.planCheckFloor(sb.visFloor(f));
  assert.deepStrictEqual(issues, []);
});

test('double door sweep, slide/arch passage, window ignored, ordering & 40-issue cap', () => {
  const f = freshFloor();
  const [top, right, bottom, left] = sb.addRectWalls(0, 0, 800, 600);
  const dbl = sb.mkOp(sb.OPDEF.double, top, 200); // w=160, leaves of 80 cm
  const sld = sb.mkOp(sb.OPDEF.slide, right, 200);
  const win = sb.mkOp(sb.OPDEF.window, left, 200); win.w = 50; // narrow window ignored
  const nar = sb.mkOp(sb.OPDEF.arch, bottom, 200); nar.w = 60;
  f.ops.push(dbl, sld, win, nar);
  sb.autoRoomAt({ x: 400, y: 300 }, true);

  // Isolated closed room with no door
  sb.addRectWalls(900, 0, 1200, 300);
  sb.autoRoomAt({ x: 1050, y: 150 }, true);

  // Cabinet inside right leaf sweep of double door (hinge x=280, radius=80, outside 45 cm passage y<=55)
  const cab = Object.assign(sb.mkFurn(sb.BYID.night, 255, 70, 0), { w: 40, d: 24 }); // y=58..82
  f.furn.push(cab);

  const issues = sb.planCheckFloor(sb.visFloor(f));
  assert.deepStrictEqual(issues.map(x => x.code), ['doorBlocked', 'noDoor', 'narrowDoor']);
  assert.strictEqual(issues[0].sev, 'warn');
  assert.strictEqual(issues[2].sev, 'info');

  // 40-issue cap
  for (let i = 0; i < 45; i++) {
    const o = sb.mkOp(sb.OPDEF.door, top, 450 + (i % 5) * 20);
    o.w = 50;
    f.ops.push(o);
  }
  assert.strictEqual(sb.planCheckFloor(sb.visFloor(f)).length, 40);
});

test('broken data does not throw and timing on 60-room 400-item floor < 300 ms', () => {
  assert.deepStrictEqual(sb.planCheckFloor(null), []);
  assert.deepStrictEqual(sb.planCheckFloor({}), []);
  assert.doesNotThrow(() => sb.planCheckFloor({
    walls: [null, { id: 'w1', a: { x: 0, y: 0 }, b: { x: NaN, y: 0 }, t: 20 }, { id: 'w2', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, t: NaN }],
    ops: [null, { id: 'o1', wall: 'missing', type: 'door', w: 90, d: 50 }, { id: 'o2', wall: 'w2', type: 'door', w: NaN, d: 50 }],
    furn: [null, { id: 'f1', k: 'rect', w: NaN, d: 50, x: 10, y: 10 }, { id: 'f2', k: 'poly', pts: [{ x: NaN, y: 0 }] }],
    rooms: [null, { id: 'r1', pts: [{ x: 0, y: 0 }, { x: NaN, y: 0 }, { x: 100, y: 100 }] }],
    voids: [null, { id: 'v1', type: 'stair', pts: [{ x: 0, y: 0 }] }],
  }));

  // 60-room, 400-item synthetic floor (10 x 6 grid of 400x400 cm rooms)
  const f = freshFloor();
  const cols = 10, rows = 6, S = 400;
  for (let iy = 0; iy <= rows; iy++) {
    const w = sb.mkWall({ x: 0, y: iy * S }, { x: cols * S, y: iy * S });
    f.walls.push(w);
    if (iy === 0) {
      for (let ix = 0; ix < cols; ix++) f.ops.push(sb.mkOp(sb.OPDEF.door, w, ix * S + S / 2));
    }
  }
  for (let ix = 0; ix <= cols; ix++) {
    f.walls.push(sb.mkWall({ x: ix * S, y: 0 }, { x: ix * S, y: rows * S }));
  }
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      const x0 = ix * S + 10, y0 = iy * S + 10, x1 = (ix + 1) * S - 10, y1 = (iy + 1) * S - 10;
      f.rooms.push(sb.mkRoom([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], `R${iy}_${ix}`));
    }
  }
  for (let i = 0; i < 400; i++) {
    const r = i % 60, ix = r % cols, iy = (r / cols) | 0;
    f.furn.push(sb.mkFurn(sb.BYID.table4, ix * S + 200, iy * S + 200 + (i % 7) * 5, (i * 15) % 360));
  }
  const vf = sb.visFloor(f);
  const t0 = performance.now();
  const out = sb.planCheckFloor(vf);
  const dt = performance.now() - t0;
  assert.ok(out.length <= 40, 'max 40 issues');
  assert.ok(dt < 300, `expected < 300 ms, took ${dt.toFixed(1)} ms`);
});

test('TEMPLATES: inspect and verify expected issues on every starter template', () => {
  const expectedCodes = [
    [], [], [], [], // the starter plans must not greet a new user with warnings
  ];
  for (let i = 0; i < sb.TEMPLATES.length; i++) {
    sb.P = sb.newProject();
    sb.fi = 0;
    sb.TEMPLATES[i].build();
    const f = sb.visFloor(sb.P.floors[0]);
    const issues = sb.planCheckFloor(f);
    assert.deepStrictEqual(issues.map(x => x.code), expectedCodes[i], `unexpected codes on template ${i} (${sb.TEMPLATES[i].en})`);
  }
});
