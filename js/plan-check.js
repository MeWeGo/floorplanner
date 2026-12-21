'use strict';

/* ---------- Kat planı denetimi (saf geometri, DOM yok) ---------- */
const PC_MOVABLE = new Set(['chair', 'ochair', 'stool']);
const PC_SKIP_K = new Set(['stairs', 'ramp', 'roof']);
const PC_CEIL_LIGHTS = new Set(['lampCeil', 'pendant', 'chandelier', 'downlight', 'trackSpot', 'ledStrip']);
const PC_DOOR_OPS = new Set(['door', 'double', 'slide', 'arch']);
const PC_SEV_ORD = { warn: 0, info: 1 };
const PC_CODE_ORD = { doorBlocked: 0, noDoor: 1, narrow: 2, narrowDoor: 3 };
const PC_MAX_ISSUES = 40;

const pcNum = v => typeof v === 'number' ? Number.isFinite(v) : (v != null && v !== '' && Number.isFinite(+v));
const pcPtOk = p => !!(p && pcNum(p.x) && pcNum(p.y));

function pcPolyBox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const x = +pts[i].x, y = +pts[i].y;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

function pcBoxOverlap(a, b, pad = 0) {
  return a.x0 <= b.x1 + pad && a.x1 >= b.x0 - pad && a.y0 <= b.y1 + pad && a.y1 >= b.y0 - pad;
}

// Eşya engel sayılır mı: yüksek, ince (halı), merdiven/rampa/çatı, tavan lambası ve hafif sandalyeler hariç
function pcIsObstacle(o) {
  if (!o || o.hidden || !pcNum(o.x) || !pcNum(o.y)) return false;
  if (PC_SKIP_K.has(o.k) || PC_MOVABLE.has(o.type)) return false;
  if (pcNum(o.h) && +o.h < 5) return false;
  const el = typeof furnElev === 'function' ? furnElev(o) : (+o.elev || 0);
  if (el >= 190) return false;
  if (o.mount === 'ceil' || (PC_CEIL_LIGHTS.has(o.type) && o.elev == null)) return false;
  if (o.k === 'poly') return Array.isArray(o.pts) && o.pts.length >= 3 && o.pts.every(pcPtOk);
  return pcNum(o.w) && +o.w > 0 && pcNum(o.d) && +o.d > 0;
}

// Eşyanın dünya koordinatlarındaki dış çokgeni
function pcFurnPoly(o) {
  const rot = pcNum(o.rot) ? +o.rot : 0;
  const rad = rot * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
  const ox = +o.x, oy = +o.y;
  if (o.k === 'poly') {
    return o.pts.map(p => ({ x: ox + (+p.x) * c - (+p.y) * s, y: oy + (+p.x) * s + (+p.y) * c }));
  }
  if (o.k === 'round') {
    const hw = +o.w / 2, hd = +o.d / 2, pts = [];
    for (let i = 0; i < 20; i++) {
      const th = i * Math.PI * 2 / 20, lx = hw * Math.cos(th), ly = hd * Math.sin(th);
      pts.push({ x: ox + lx * c - ly * s, y: oy + lx * s + ly * c });
    }
    return pts;
  }
  const safe = rot === o.rot ? o : Object.assign({}, o, { rot });
  const cs = furnCorners(safe);
  return Array.isArray(cs) && cs.length >= 3 && cs.every(pcPtOk) ? cs : null;
}

// Sutherland-Hodgman: (olası içbükey) subj çokgenini dışbükey clip ile kırpar ve kesişim alanını (cm²) döndürür
function pcClipArea(subj, clip) {
  if (!subj || subj.length < 3 || !clip || clip.length < 3) return 0;
  let sa = 0;
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    sa += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(sa) < 1e-6) return 0;
  const sgn = sa > 0 ? 1 : -1;
  let out = subj;
  for (let i = 0; i < clip.length; i++) {
    if (out.length < 3) return 0;
    const a = clip[i], b = clip[(i + 1) % clip.length], abx = b.x - a.x, aby = b.y - a.y;
    const nxt = [];
    let prev = out[out.length - 1];
    let dp = (abx * (prev.y - a.y) - aby * (prev.x - a.x)) * sgn;
    for (let j = 0; j < out.length; j++) {
      const cur = out[j];
      const dc = (abx * (cur.y - a.y) - aby * (cur.x - a.x)) * sgn;
      if (dc >= 0) {
        if (dp < 0) {
          const t = dp / (dp - dc);
          nxt.push({ x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t });
        }
        nxt.push(cur);
      } else if (dp >= 0) {
        const t = dp / (dp - dc);
        nxt.push({ x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t });
      }
      prev = cur;
      dp = dc;
    }
    out = nxt;
  }
  return out.length >= 3 ? polyArea(out) : 0;
}

// Yerel (lx, ly) noktasını kapı merkezinden plan koordinatına çevirir
function pcOpLocalPt(p, ux, uy, lx, ly) {
  return { x: p.x + lx * ux - ly * uy, y: p.y + lx * uy + ly * ux };
}

// Açıklık geçit dikdörtgeni (her iki yandan 45 cm, genişlik w - 10; 3 cm içeri daraltılmış)
function pcPassagePoly(p, ux, uy, ow, tol) {
  const hx = (ow - 10) / 2 - tol, hy = p.t / 2 + 45 - tol;
  if (hx <= 0 || hy <= 0) return null;
  return [
    pcOpLocalPt(p, ux, uy, -hx, -hy),
    pcOpLocalPt(p, ux, uy, hx, -hy),
    pcOpLocalPt(p, ux, uy, hx, hy),
    pcOpLocalPt(p, ux, uy, -hx, hy),
  ];
}

// Kapı kanadı süpürme çeyrek dairesi (her kenardan tol = 3 cm içeri daraltılmış)
function pcSweepPoly(p, ux, uy, hingeX, flDir, sd, R, tol) {
  const r = R - tol;
  if (r <= tol * Math.SQRT2 + 0.5) return null;
  const a0 = Math.asin(tol / r), a1 = Math.PI / 2 - a0;
  if (a1 <= a0) return null;
  const pts = [pcOpLocalPt(p, ux, uy, hingeX + flDir * tol, sd * tol)];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const th = a0 + (a1 - a0) * i / steps;
    pts.push(pcOpLocalPt(p, ux, uy, hingeX + flDir * r * Math.cos(th), sd * r * Math.sin(th)));
  }
  return pts;
}

function pcNearEdge(p, pts, tol) {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    if (!l2) continue;
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1);
    if (Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) <= tol) return true;
  }
  return false;
}

function pcSegX(p, q, r, s) {
  const d = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const d1 = d(r, s, p), d2 = d(r, s, q), d3 = d(p, q, r), d4 = d(p, q, s);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

function pcPolysOverlap(a, ab, b, bb) {
  if (!pcBoxOverlap(ab, bb)) return false;
  for (let i = 0; i < a.length; i++) if (pointInPoly(a[i], b)) return true;
  for (let i = 0; i < b.length; i++) if (pointInPoly(b[i], a)) return true;
  const ca = polyCentroid(a), cb = polyCentroid(b);
  if (pointInPoly(ca, b) || pointInPoly(cb, a)) return true;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i], a1 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      if (pcSegX(a0, a1, b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return false;
}

// Oda sınırında en az 60 cm duvarsız açık kenar var mı?
function pcRoomOpenSide(pts, rBox, walls) {
  const nearWalls = [];
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (pcBoxOverlap(rBox, w.box, w.t / 2 + 8)) nearWalls.push(w);
  }
  if (!nearWalls.length) {
    let per = 0;
    for (let i = 0; i < pts.length; i++) per += dist(pts[i], pts[(i + 1) % pts.length]);
    return per >= 60;
  }
  let run = 0, leadRun = 0, anyCovered = false;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const el = dist(a, b);
    if (el < 1) continue;
    const ex = (b.x - a.x) / el, ey = (b.y - a.y) / el;
    const n = Math.max(1, Math.round(el / 10)), step = el / n;
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      const sx = a.x + (b.x - a.x) * f, sy = a.y + (b.y - a.y) * f;
      let cov = false;
      for (let j = 0; j < nearWalls.length; j++) {
        const w = nearWalls[j], lim = w.t / 2 + 8;
        if (sx < w.box.x0 - lim || sx > w.box.x1 + lim || sy < w.box.y0 - lim || sy > w.box.y1 + lim) continue;
        if (Math.abs(ex * w.uy - ey * w.ux) >= 0.35) continue;
        if (segProj({ x: sx, y: sy }, w.raw.a, w.raw.b).d <= lim) { cov = true; break; }
      }
      if (cov) { anyCovered = true; run = 0; }
      else {
        run += step;
        if (!anyCovered) leadRun += step;
        if (run >= 60) return true;
      }
    }
  }
  return (anyCovered ? run + leadRun : leadRun) >= 60;
}

// Oda içinde 60 cm'den dar geçitle ayrılmış ulaşılamayan alan kontrolü (#narrow)
function pcNarrowCheck(r, rBox, entrances, walls, obstacles) {
  const W = rBox.x1 - rBox.x0, H = rBox.y1 - rBox.y0;
  if (W < 10 || H < 10) return [];
  let cell = 10;
  let cols = Math.ceil(W / cell) + 2, rows = Math.ceil(H / cell) + 2;
  if (cols * rows > 40000) {
    cell = Math.max(10, Math.sqrt((W * H) / 38000));
    cols = Math.ceil(W / cell) + 2;
    rows = Math.ceil(H / cell) + 2;
    while (cols * rows > 40000) {
      cell *= 1.08;
      cols = Math.ceil(W / cell) + 2;
      rows = Math.ceil(H / cell) + 2;
    }
  }
  const N = cols * rows, pts = r.pts, nPts = pts.length;
  const free = new Uint8Array(N);
  const xs = [];
  for (let iy = 1; iy < rows - 1; iy++) {
    const cy = rBox.y0 + (iy - 0.5) * cell;
    xs.length = 0;
    for (let i = 0, j = nPts - 1; i < nPts; j = i++) {
      const pi = pts[i], pj = pts[j];
      if ((pi.y > cy) !== (pj.y > cy)) xs.push(pj.x + (pi.x - pj.x) * (cy - pj.y) / (pi.y - pj.y));
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    const rowOff = iy * cols;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const ix0 = Math.max(1, Math.ceil((xs[k] - rBox.x0) / cell + 0.5));
      const ix1 = Math.min(cols - 2, Math.floor((xs[k + 1] - rBox.x0) / cell + 0.5));
      for (let ix = ix0; ix <= ix1; ix++) free[rowOff + ix] = 1;
    }
  }
  // Engel mobilyaları kapat
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (!pcBoxOverlap(rBox, ob.box)) continue;
    const ix0 = Math.max(1, Math.floor((ob.box.x0 - rBox.x0) / cell + 0.5));
    const ix1 = Math.min(cols - 2, Math.ceil((ob.box.x1 - rBox.x0) / cell + 0.5));
    const iy0 = Math.max(1, Math.floor((ob.box.y0 - rBox.y0) / cell + 0.5));
    const iy1 = Math.min(rows - 2, Math.ceil((ob.box.y1 - rBox.y0) / cell + 0.5));
    for (let iy = iy0; iy <= iy1; iy++) {
      const cy = rBox.y0 + (iy - 0.5) * cell, rowOff = iy * cols;
      for (let ix = ix0; ix <= ix1; ix++) {
        if (!free[rowOff + ix]) continue;
        if (pointInPoly({ x: rBox.x0 + (ix - 0.5) * cell, y: cy }, ob.poly)) free[rowOff + ix] = 0;
      }
    }
  }
  // Oda içindeki duvarları kapat (kapı açıklıkları hariç)
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i], ht = w.t / 2;
    if (!pcBoxOverlap(rBox, w.box, ht + cell)) continue;
    const ix0 = Math.max(1, Math.floor((w.box.x0 - ht - rBox.x0) / cell + 0.5));
    const ix1 = Math.min(cols - 2, Math.ceil((w.box.x1 + ht - rBox.x0) / cell + 0.5));
    const iy0 = Math.max(1, Math.floor((w.box.y0 - ht - rBox.y0) / cell + 0.5));
    const iy1 = Math.min(rows - 2, Math.ceil((w.box.y1 + ht - rBox.y0) / cell + 0.5));
    for (let iy = iy0; iy <= iy1; iy++) {
      const cy = rBox.y0 + (iy - 0.5) * cell, rowOff = iy * cols;
      for (let ix = ix0; ix <= ix1; ix++) {
        if (!free[rowOff + ix]) continue;
        const cx = rBox.x0 + (ix - 0.5) * cell;
        const pr = segProj({ x: cx, y: cy }, w.raw.a, w.raw.b);
        if (pr.d > ht) continue;
        let inDoor = false;
        const along = pr.t * w.len;
        for (let k = 0; k < w.doors.length; k++) {
          const dr = w.doors[k];
          if (Math.abs(along - dr.d) < dr.w / 2) { inDoor = true; break; }
        }
        if (!inDoor) free[rowOff + ix] = 0;
      }
    }
  }
  // İki geçişli 10/14 chamfer uzaklık dönüşümü
  const d1 = cell, d2 = cell * 1.4;
  const clr = new Float32Array(N);
  for (let i = 0; i < N; i++) clr[i] = free[i] ? 1e9 : 0;
  for (let iy = 1; iy < rows - 1; iy++) {
    const r0 = iy * cols, rp = r0 - cols;
    for (let ix = 1; ix < cols - 1; ix++) {
      const idx = r0 + ix;
      if (!clr[idx]) continue;
      let m = clr[idx];
      const a = clr[idx - 1] + d1, b = clr[rp + ix] + d1, c = clr[rp + ix - 1] + d2, d = clr[rp + ix + 1] + d2;
      if (a < m) m = a;
      if (b < m) m = b;
      if (c < m) m = c;
      if (d < m) m = d;
      clr[idx] = m;
    }
  }
  for (let iy = rows - 2; iy >= 1; iy--) {
    const r0 = iy * cols, rn = r0 + cols;
    for (let ix = cols - 2; ix >= 1; ix--) {
      const idx = r0 + ix;
      if (!clr[idx]) continue;
      let m = clr[idx];
      const a = clr[idx + 1] + d1, b = clr[rn + ix] + d1, c = clr[rn + ix + 1] + d2, d = clr[rn + ix - 1] + d2;
      if (a < m) m = a;
      if (b < m) m = b;
      if (c < m) m = c;
      if (d < m) m = d;
      clr[idx] = m;
    }
  }
  // Giriş merkezlerine 95 cm mesafedeki yürünebilir hücrelerden başla
  const reached = new Uint8Array(N), queue = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let k = 0; k < entrances.length; k++) {
    const ent = entrances[k];
    const ix0 = Math.max(1, Math.floor((ent.x - 95 - rBox.x0) / cell + 0.5));
    const ix1 = Math.min(cols - 2, Math.ceil((ent.x + 95 - rBox.x0) / cell + 0.5));
    const iy0 = Math.max(1, Math.floor((ent.y - 95 - rBox.y0) / cell + 0.5));
    const iy1 = Math.min(rows - 2, Math.ceil((ent.y + 95 - rBox.y0) / cell + 0.5));
    for (let iy = iy0; iy <= iy1; iy++) {
      const cy = rBox.y0 + (iy - 0.5) * cell, dy = cy - ent.y, rowOff = iy * cols;
      for (let ix = ix0; ix <= ix1; ix++) {
        const idx = rowOff + ix;
        if (reached[idx] || clr[idx] < 28) continue;
        const dx = rBox.x0 + (ix - 0.5) * cell - ent.x;
        if (dx * dx + dy * dy <= 95 * 95) { reached[idx] = 1; queue[qt++] = idx; }
      }
    }
  }
  if (!qt) return [];
  while (qh < qt) {
    const idx = queue[qh++];
    const n1 = idx - 1, n2 = idx + 1, n3 = idx - cols, n4 = idx + cols;
    if (!reached[n1] && clr[n1] >= 28) { reached[n1] = 1; queue[qt++] = n1; }
    if (!reached[n2] && clr[n2] >= 28) { reached[n2] = 1; queue[qt++] = n2; }
    if (!reached[n3] && clr[n3] >= 28) { reached[n3] = 1; queue[qt++] = n3; }
    if (!reached[n4] && clr[n4] >= 28) { reached[n4] = 1; queue[qt++] = n4; }
  }
  // Ulaşılamayan yürünebilir bileşenler (alan >= 0.4 m² = 4000 cm²)
  const cellArea = cell * cell, comps = [];
  for (let iy = 1; iy < rows - 1; iy++) {
    const rowOff = iy * cols;
    for (let ix = 1; ix < cols - 1; ix++) {
      const start = rowOff + ix;
      if (reached[start] || clr[start] < 28) continue;
      reached[start] = 1;
      let ch = 0, ct = 0, sx = 0, sy = 0;
      queue[ct++] = start;
      while (ch < ct) {
        const idx = queue[ch++];
        const cx0 = idx % cols, cy0 = (idx / cols) | 0;
        sx += rBox.x0 + (cx0 - 0.5) * cell;
        sy += rBox.y0 + (cy0 - 0.5) * cell;
        const n1 = idx - 1, n2 = idx + 1, n3 = idx - cols, n4 = idx + cols;
        if (!reached[n1] && clr[n1] >= 28) { reached[n1] = 1; queue[ct++] = n1; }
        if (!reached[n2] && clr[n2] >= 28) { reached[n2] = 1; queue[ct++] = n2; }
        if (!reached[n3] && clr[n3] >= 28) { reached[n3] = 1; queue[ct++] = n3; }
        if (!reached[n4] && clr[n4] >= 28) { reached[n4] = 1; queue[ct++] = n4; }
      }
      const area = ct * cellArea;
      if (area < 4000) continue;
      const mx = sx / ct, my = sy / ct;
      let bestX = mx, bestY = my, bestD = Infinity;
      for (let i = 0; i < ct; i++) {
        const idx = queue[i], cx = rBox.x0 + ((idx % cols) - 0.5) * cell, cy = rBox.y0 + (((idx / cols) | 0) - 0.5) * cell;
        const d2 = (cx - mx) ** 2 + (cy - my) ** 2;
        if (d2 < bestD) { bestD = d2; bestX = cx; bestY = cy; }
      }
      comps.push({ area, x: bestX, y: bestY });
    }
  }
  comps.sort((a, b) => b.area - a.area);
  return comps.slice(0, 2);
}

// Katı denetler: kat visFloor'dan geçmiş olmalı; saf, DOM / global değişiklik yok
function planCheckFloor(f) {
  if (!f || typeof f !== 'object') return [];
  const rawWalls = Array.isArray(f.walls) ? f.walls : [];
  const rawOps = Array.isArray(f.ops) ? f.ops : [];
  const rawFurn = Array.isArray(f.furn) ? f.furn : [];
  const rawRooms = Array.isArray(f.rooms) ? f.rooms : [];
  const rawVoids = Array.isArray(f.voids) ? f.voids : [];

  // Duvar ön hesabı
  const walls = [], wallMap = new Map();
  for (let i = 0; i < rawWalls.length; i++) {
    const w = rawWalls[i];
    if (!w || w.hidden || !pcPtOk(w.a) || !pcPtOk(w.b)) continue;
    const len = wLen(w);
    if (!Number.isFinite(len) || len < 1) continue;
    const t = pcNum(w.t) && +w.t > 0 ? +w.t : 20;
    const rec = {
      raw: w, len, t,
      ux: (+w.b.x - +w.a.x) / len, uy: (+w.b.y - +w.a.y) / len,
      box: { x0: Math.min(+w.a.x, +w.b.x), y0: Math.min(+w.a.y, +w.b.y), x1: Math.max(+w.a.x, +w.b.x), y1: Math.max(+w.a.y, +w.b.y) },
      doors: [],
    };
    walls.push(rec);
    if (w.id) wallMap.set(w.id, rec);
  }

  // Kapı türündeki açıklıklar
  const doorOps = [];
  for (let i = 0; i < rawOps.length; i++) {
    const op = rawOps[i];
    if (!op || op.hidden || !PC_DOOR_OPS.has(op.type) || !pcNum(op.w) || +op.w <= 0) continue;
    const wRec = wallMap.get(op.wall);
    if (!wRec) continue;
    const pos = opPos(op, f);
    if (!pos || !pcNum(pos.x) || !pcNum(pos.y) || !pcNum(pos.ang)) continue;
    const ow = +op.w;
    wRec.doors.push({ d: +op.d || 0, w: ow });
    doorOps.push({ op, pos: { x: +pos.x, y: +pos.y, ang: +pos.ang, t: pcNum(pos.t) && +pos.t > 0 ? +pos.t : wRec.t }, w: ow });
  }

  // Engel mobilyalar ve merdiven/rampa merkezleri
  const obstacles = [], accessFurn = [];
  for (let i = 0; i < rawFurn.length; i++) {
    const o = rawFurn[i];
    if (!o || o.hidden) continue;
    if ((o.k === 'stairs' || o.k === 'ramp') && pcNum(o.x) && pcNum(o.y)) accessFurn.push({ x: +o.x, y: +o.y });
    if (!pcIsObstacle(o)) continue;
    const poly = pcFurnPoly(o);
    if (!poly || poly.length < 3) continue;
    obstacles.push({ id: o.id, poly, box: pcPolyBox(poly) });
  }

  // Merdiven boşlukları
  const stairVoids = [];
  for (let i = 0; i < rawVoids.length; i++) {
    const v = rawVoids[i];
    if (!v || v.hidden || !(v.type === 'stair' || v.stair) || !Array.isArray(v.pts) || v.pts.length < 3 || !v.pts.every(pcPtOk)) continue;
    stairVoids.push({ pts: v.pts, box: pcPolyBox(v.pts) });
  }

  const issues = [];

  // 1) doorBlocked ve 3) narrowDoor
  for (let i = 0; i < doorOps.length; i++) {
    const { op, pos, w } = doorOps[i];
    if (w < 70) {
      issues.push({ code: 'narrowDoor', sev: 'info', ids: op.id ? [op.id] : [], x: pos.x, y: pos.y, v: Math.round(w) });
    }
    const rad = pos.ang * Math.PI / 180, ux = Math.cos(rad), uy = Math.sin(rad);
    const targets = [];
    const pass = pcPassagePoly(pos, ux, uy, w, 3);
    if (pass) targets.push({ poly: pass, box: pcPolyBox(pass) });
    if (op.type === 'door' || op.type === 'double') {
      const hw = w / 2, sd = op.side === -1 ? -1 : 1;
      if (op.type === 'door') {
        const fl = op.flip ? -1 : 1;
        const sw = pcSweepPoly(pos, ux, uy, fl > 0 ? -hw : hw, fl, sd, w, 3);
        if (sw) targets.push({ poly: sw, box: pcPolyBox(sw) });
      } else {
        const swL = pcSweepPoly(pos, ux, uy, -hw, 1, sd, hw, 3);
        const swR = pcSweepPoly(pos, ux, uy, hw, -1, sd, hw, 3);
        if (swL) targets.push({ poly: swL, box: pcPolyBox(swL) });
        if (swR) targets.push({ poly: swR, box: pcPolyBox(swR) });
      }
    }
    if (!targets.length || !obstacles.length) continue;
    let tBox = targets[0].box;
    for (let t = 1; t < targets.length; t++) {
      tBox = {
        x0: Math.min(tBox.x0, targets[t].box.x0), y0: Math.min(tBox.y0, targets[t].box.y0),
        x1: Math.max(tBox.x1, targets[t].box.x1), y1: Math.max(tBox.y1, targets[t].box.y1),
      };
    }
    const hitIds = [];
    for (let j = 0; j < obstacles.length; j++) {
      const ob = obstacles[j];
      if (!pcBoxOverlap(tBox, ob.box)) continue;
      for (let t = 0; t < targets.length; t++) {
        if (!pcBoxOverlap(targets[t].box, ob.box)) continue;
        if (pcClipArea(ob.poly, targets[t].poly) > 60) {
          if (ob.id) hitIds.push(ob.id);
          break;
        }
      }
    }
    if (hitIds.length) {
      issues.push({ code: 'doorBlocked', sev: 'warn', ids: op.id ? [op.id, ...hitIds] : hitIds, x: pos.x, y: pos.y });
    }
  }

  // 2) noDoor ve 4) narrow
  for (let i = 0; i < rawRooms.length; i++) {
    const r = rawRooms[i];
    if (!r || r.hidden || !Array.isArray(r.pts) || r.pts.length < 3 || !r.pts.every(pcPtOk)) continue;
    const area = polyArea(r.pts);
    if (!Number.isFinite(area) || area < 10000) continue;
    const rBox = pcPolyBox(r.pts);
    const entrances = [];
    for (let j = 0; j < doorOps.length; j++) {
      const d = doorOps[j], tol = d.pos.t / 2 + 6;
      if (!pcBoxOverlap(rBox, { x0: d.pos.x, y0: d.pos.y, x1: d.pos.x, y1: d.pos.y }, tol)) continue;
      if (pcNearEdge(d.pos, r.pts, tol)) entrances.push(d.pos);
    }
    if (!entrances.length && walls.length) {
      let hasAccess = false;
      for (let j = 0; j < accessFurn.length; j++) {
        const af = accessFurn[j];
        if (af.x >= rBox.x0 && af.x <= rBox.x1 && af.y >= rBox.y0 && af.y <= rBox.y1 && pointInPoly(af, r.pts)) {
          hasAccess = true; break;
        }
      }
      if (!hasAccess) {
        for (let j = 0; j < stairVoids.length; j++) {
          if (pcPolysOverlap(r.pts, rBox, stairVoids[j].pts, stairVoids[j].box)) { hasAccess = true; break; }
        }
      }
      if (!hasAccess && !pcRoomOpenSide(r.pts, rBox, walls)) {
        const c = polyCentroid(r.pts);
        issues.push({ code: 'noDoor', sev: 'warn', ids: r.id ? [r.id] : [], x: c.x, y: c.y, name: r.name || '' });
      }
    }
    if (entrances.length && area >= 40000) {
      const pockets = pcNarrowCheck(r, rBox, entrances, walls, obstacles);
      for (let j = 0; j < pockets.length; j++) {
        issues.push({ code: 'narrow', sev: 'warn', ids: r.id ? [r.id] : [], x: pockets[j].x, y: pockets[j].y, name: r.name || '' });
      }
    }
  }

  issues.sort((a, b) => (PC_SEV_ORD[a.sev] - PC_SEV_ORD[b.sev]) || (PC_CODE_ORD[a.code] - PC_CODE_ORD[b.code]));
  return issues.length > PC_MAX_ISSUES ? issues.slice(0, PC_MAX_ISSUES) : issues;
}

function planCheckCount(issues) {
  if (!Array.isArray(issues)) return 0;
  let n = 0;
  for (let i = 0; i < issues.length; i++) if (issues[i] && issues[i].sev === 'warn') n++;
  return n;
}
