'use strict';

/* PARTS-ENGINE:BEGIN ---------- Çok parçalı mobilya (programlanabilir mobilya, şema v1) ----------
   This block is copied VERBATIM into app.js and mcp/server.js (tests/furniture-parts.test.js compares them).
   A furniture item may carry   parts: [{ name?, type, x, y, z, w, d, h, rot?, color?, mat?, axis?, pts?, gid? }]
   plus pbase: { w, d, h } (the design box the parts were drawn in) and partsV (schema version).
   - Local cm, centre of the item = (0, 0), y points down like the plan, z = BOTTOM elevation above the floor.
   - type: box | cyl | sphere | extrude. cyl stands upright (axis z) unless axis is 'x' or 'y' (lying);
     its w × d × h is always the bounding box. extrude = pts polygon (cm, relative to x, y) lifted h from z.
   - rot = degrees clockwise on the plan, like furniture rot. mat: matte (default) | gloss | metal | glass | mirror,
     or a textured surface finish (#93): wood | fabric | leather | stone | marble | ceramic | chrome | plastic | rubber | foliage,
     or a project texture tex:<id> (P.textures). The finish only changes how the part is drawn in 3D.
   - rx / ry = optional tilt in degrees about the part's own x / y axis (all-axis rotation). The part turns about its
     centre (x, y, z + h/2) as R = Rz(rot) · Ry(ry) · Rx(rx): first rx, then ry, then rot. Absent = 0 (upright).
   - light = optional point | spot | strip (+ lm, lk, lcol, beam): the part glows and lights the 3D scene (see PART_LIGHTS).
   - gid = optional group id (1–16 letters / digits / _ / -). Parts with the same gid form a group in the furniture
     studio (select / move / rotate together); rendering ignores it, so grouping never changes the model.
   - When the item is resized (w / d / h ≠ pbase) the parts scale with it; old items without parts are untouched. */
const PARTS_V = 1;
const PART_TYPES = ['box', 'cyl', 'sphere', 'extrude'];
const PART_ALIAS = Object.assign(Object.create(null), { box: 'box', cube: 'box', cyl: 'cyl', cylinder: 'cyl', sphere: 'sphere', sph: 'sphere', ball: 'sphere', extrude: 'extrude', prism: 'extrude' }); // no prototype keys ("constructor")
const PART_MATS = ['matte', 'gloss', 'metal', 'glass', 'mirror', 'wood', 'fabric', 'leather', 'stone', 'marble', 'ceramic', 'chrome', 'plastic', 'rubber', 'foliage'];
const partMatOk = v => PART_MATS.includes(v) || (typeof v === 'string' && /^tex:[\w-]{1,32}$/.test(v)); // tex:<id> = project texture
const PARTS_MAX = 256, PARTS_SOFT = 128;
/* light parts: light = point (bulb) | spot (downward cone) | strip (LED strip). Optional lm (lumens 100–10000), lk (Kelvin
   2200–6500, default 2700), lcol (#rrggbb, wins over lk), beam (spot angle 10–120°). The item's lon: 0 switches them all off. */
const PART_LIGHTS = ['point', 'spot', 'strip'];
const PART_LIGHT_DEF = { point: { lm: 800 }, spot: { lm: 500, beam: 40 }, strip: { lm: 600 } };
// small helpers kept inside the block on purpose (instead of the app's rnd / clamp) so it can be pasted verbatim into mcp/server.js
const partFin = v => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(+v);
const partHex = c => typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c);
const partR = v => Math.round(v * 100) / 100;
function partPts(v) {
  if (!Array.isArray(v) || v.length < 3) return null;
  const pts = v.map(q => q && partFin(q.x) && partFin(q.y) ? { x: partR(+q.x), y: partR(+q.y) } : null);
  return pts.every(Boolean) ? pts : null;
}
// lenient: any input → a valid part (used when loading projects; bad fields fall back to defaults)
function cleanPart(p) {
  p = p && typeof p === 'object' ? p : {};
  const n = (v, d) => partFin(v) ? partR(+v) : d;
  let type = PART_ALIAS[String(p.type === undefined ? 'box' : p.type).toLowerCase()] || 'box';
  const pts = type === 'extrude' ? partPts(p.pts) : null;
  if (type === 'extrude' && !pts) type = 'box';
  const q = { type };
  if (p.name) q.name = String(p.name).slice(0, 40);
  if (typeof p.gid === 'string' && /^[A-Za-z0-9_-]{1,16}$/.test(p.gid)) q.gid = p.gid;
  q.x = n(p.x, 0); q.y = n(p.y, 0); q.z = n(p.z, 0);
  if (pts) {
    const xs = pts.map(a => a.x), ys = pts.map(a => a.y);
    q.w = partR(Math.max(...xs) - Math.min(...xs)) || 0.1; q.d = partR(Math.max(...ys) - Math.min(...ys)) || 0.1; q.pts = pts;
  } else { q.w = Math.max(0.1, Math.abs(n(p.w, 10))); q.d = Math.max(0.1, Math.abs(n(p.d, 10))); }
  q.h = Math.max(0.1, Math.abs(n(p.h, 10)));
  const r = n(p.rot, 0); if (r) q.rot = partR(((r % 360) + 360) % 360);
  for (const k of ['rx', 'ry']) { const t = partR(((n(p[k], 0) % 360) + 360) % 360); if (t && t !== 360) q[k] = t; }
  if (partHex(p.color)) q.color = p.color;
  if (partMatOk(p.mat) && p.mat !== 'matte') q.mat = p.mat;
  if (type === 'cyl' && (p.axis === 'x' || p.axis === 'y')) q.axis = p.axis;
  if (PART_LIGHTS.includes(p.light)) { // light-emitting part: defaults are dropped so the saved part stays small
    const L0 = PART_LIGHT_DEF[p.light], cl = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v)));
    q.light = p.light;
    if (partFin(p.lm) && +p.lm > 0 && cl(p.lm, 100, 10000) !== L0.lm) q.lm = cl(p.lm, 100, 10000);
    if (partFin(p.lk) && +p.lk > 0 && cl(p.lk, 2200, 6500) !== 2700) q.lk = cl(p.lk, 2200, 6500);
    if (typeof p.lcol === 'string' && /^#[0-9a-f]{6}$/i.test(p.lcol)) q.lcol = p.lcol.toLowerCase();
    if (p.light === 'spot' && partFin(p.beam) && +p.beam > 0 && cl(p.beam, 10, 120) !== L0.beam) q.beam = cl(p.beam, 10, 120);
  }
  return q;
}
// all-axis rotation: 3 × 3 matrix (rows) of R = Rz(rz) · Ry(ry) · Rx(rx) in the plan frame (x right, y down, z up), degrees
function partRotM(rx, ry, rz) {
  const r = Math.PI / 180, A = (rx || 0) * r, B = (ry || 0) * r, G = (rz || 0) * r;
  const ca = Math.cos(A), sa = Math.sin(A), cb = Math.cos(B), sb = Math.sin(B), cg = Math.cos(G), sg = Math.sin(G);
  const m = [[cb, sb * sa, sb * ca], [0, ca, -sa], [-sb, cb * sa, cb * ca]]; // Ry · Rx
  return [[cg * m[0][0] - sg * m[1][0], cg * m[0][1] - sg * m[1][1], cg * m[0][2] - sg * m[1][2]],
    [sg * m[0][0] + cg * m[1][0], sg * m[0][1] + cg * m[1][1], sg * m[0][2] + cg * m[1][2]], m[2]];
}
const partTilted = q => !!(q && (+q.rx || +q.ry));
// sample points of a CLEAN part's surface in item-local cm ([x, y, z]); exact corners for boxes / extrusions, 24-gons for round shapes
function partCloud(q) {
  const M = partRotM(q.rx, q.ry, q.rot), hw = q.w / 2, hd = q.d / 2, hh = q.h / 2, loc = [], N = 24;
  if (q.type === 'extrude' && q.pts) for (const p of q.pts) loc.push([p.x, p.y, -hh], [p.x, p.y, hh]);
  else if (q.type === 'box') for (const x of [-hw, hw]) for (const y of [-hd, hd]) for (const z of [-hh, hh]) loc.push([x, y, z]);
  else for (let i = 0; i < N; i++) {
    const c = Math.cos(i * 2 * Math.PI / N), s = Math.sin(i * 2 * Math.PI / N);
    if (q.type === 'sphere') for (const t of [-60, -30, 0, 30, 60]) { const ct = Math.cos(t * Math.PI / 180), st = Math.sin(t * Math.PI / 180); loc.push([hw * c * ct, hd * s * ct, hh * st]); }
    else if (q.axis === 'x') loc.push([-hw, hd * c, hh * s], [hw, hd * c, hh * s]);
    else if (q.axis === 'y') loc.push([hw * c, -hd, hh * s], [hw * c, hd, hh * s]);
    else loc.push([hw * c, hd * s, -hh], [hw * c, hd * s, hh]);
  }
  if (q.type === 'sphere') loc.push([0, 0, -hh], [0, 0, hh]);
  return loc.map(([x, y, z]) => [q.x + M[0][0] * x + M[0][1] * y + M[0][2] * z, q.y + M[1][0] * x + M[1][1] * y + M[1][2] * z, q.z + hh + M[2][0] * x + M[2][1] * y + M[2][2] * z]);
}
// convex hull of 2D points [[u, v], …] (monotone chain), counter-clockwise
function partHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// footprint + height range of a CLEAN part in item-local cm: { x0, x1, y0, y1, z0, z1 }
function partBounds(q) {
  if (partTilted(q)) {
    if (q.type === 'sphere') { // exact extents of the turned ellipsoid
      const M = partRotM(q.rx, q.ry, q.rot), ax = [q.w / 2, q.d / 2, q.h / 2], e = M.map(r => Math.hypot(r[0] * ax[0], r[1] * ax[1], r[2] * ax[2]));
      return { x0: q.x - e[0], x1: q.x + e[0], y0: q.y - e[1], y1: q.y + e[1], z0: q.z + ax[2] - e[2], z1: q.z + ax[2] + e[2] };
    }
    const c = partCloud(q), col = i => c.map(p => p[i]);
    return { x0: Math.min(...col(0)), x1: Math.max(...col(0)), y0: Math.min(...col(1)), y1: Math.max(...col(1)), z0: Math.min(...col(2)), z1: Math.max(...col(2)) };
  }
  const a = (q.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  if (q.type === 'sphere' || (q.type === 'cyl' && !q.axis)) { // round footprint: exact extents of the rotated ellipse
    const ex = Math.hypot(q.w / 2 * c, q.d / 2 * s), ey = Math.hypot(q.w / 2 * s, q.d / 2 * c);
    return { x0: q.x - ex, x1: q.x + ex, y0: q.y - ey, y1: q.y + ey, z0: q.z, z1: q.z + q.h };
  }
  const loc = q.pts || [{ x: -q.w / 2, y: -q.d / 2 }, { x: q.w / 2, y: -q.d / 2 }, { x: q.w / 2, y: q.d / 2 }, { x: -q.w / 2, y: q.d / 2 }];
  const pts = loc.map(p => ({ x: q.x + p.x * c - p.y * s, y: q.y + p.x * s + p.y * c }));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), z0: q.z, z1: q.z + q.h };
}
// strict: problems with a RAW part (empty list = valid). base = the design box { w, d, h }
function partIssues(p, base) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['part must be an object'];
  const e = [], t = PART_ALIAS[String(p.type === undefined ? 'box' : p.type).toLowerCase()];
  if (!t) e.push('type "' + p.type + '" is not one of ' + PART_TYPES.join(', '));
  for (const k of ['x', 'y', 'z', 'rot', 'rx', 'ry']) if (p[k] !== undefined && p[k] !== null && !partFin(p[k])) e.push(k + ' must be a number');
  if (t === 'extrude') {
    if (!partPts(p.pts)) e.push('extrude needs pts: 3+ {x, y} points in cm, relative to the part centre');
    if (!(partFin(p.h) && +p.h > 0)) e.push('h must be a number > 0');
  } else for (const k of ['w', 'd', 'h']) if (!(partFin(p[k]) && +p[k] > 0)) e.push(k + ' must be a number > 0');
  if (p.color !== undefined && p.color !== null && !partHex(p.color)) e.push('color must be #rgb or #rrggbb');
  if (p.mat !== undefined && p.mat !== null && !partMatOk(p.mat)) e.push('mat must be one of ' + PART_MATS.join(', ') + ' or tex:<id>');
  if (p.axis !== undefined && p.axis !== null && !['x', 'y', 'z'].includes(p.axis)) e.push('axis must be x, y or z');
  if (p.gid !== undefined && p.gid !== null && !(typeof p.gid === 'string' && /^[A-Za-z0-9_-]{1,16}$/.test(p.gid))) e.push('gid must be 1-16 letters, digits, _ or -');
  if (p.light !== undefined && p.light !== null && !PART_LIGHTS.includes(p.light)) e.push('light must be one of ' + PART_LIGHTS.join(', '));
  for (const [k, a, b] of [['lm', 100, 10000], ['lk', 2200, 6500], ['beam', 10, 120]]) if (p[k] !== undefined && p[k] !== null && !(partFin(p[k]) && +p[k] >= a && +p[k] <= b)) e.push(k + ' must be a number ' + a + '–' + b);
  if (p.lcol !== undefined && p.lcol !== null && !(typeof p.lcol === 'string' && /^#[0-9a-f]{6}$/i.test(p.lcol))) e.push('lcol must be #rrggbb');
  if (!e.length && base) {
    const b = partBounds(cleanPart(p)), tol = 1;
    if (b.x0 < -base.w / 2 - tol || b.x1 > base.w / 2 + tol || b.y0 < -base.d / 2 - tol || b.y1 > base.d / 2 + tol)
      e.push('sticks out of the ' + base.w + ' × ' + base.d + ' cm footprint (x ' + partR(b.x0) + '…' + partR(b.x1) + ', y ' + partR(b.y0) + '…' + partR(b.y1) + '; the item spans x ±' + base.w / 2 + ', y ±' + base.d / 2 + ')');
    if (b.z0 < -tol) e.push('starts below the floor (z ' + partR(b.z0) + ' < 0)');
    if (b.z1 > base.h + tol) e.push('top at ' + partR(b.z1) + ' cm is above the item height ' + base.h + ' cm');
  }
  return e;
}
// normalise an item's parts in place (lenient). No parts field → untouched, so old projects stay byte-identical
function cleanParts(o) {
  if (!o || !('parts' in o)) return o;
  if (!Array.isArray(o.parts)) { delete o.parts; delete o.pbase; delete o.partsV; return o; }
  o.parts = o.parts.filter(p => p && typeof p === 'object').slice(0, PARTS_MAX).map(cleanPart);
  const b = o.pbase && typeof o.pbase === 'object' ? o.pbase : {};
  o.pbase = { w: +b.w > 0 ? partR(+b.w) : o.w, d: +b.d > 0 ? partR(+b.d) : o.d, h: +b.h > 0 ? partR(+b.h) : o.h };
  o.partsV = PARTS_V;
  return o;
}
// parts are drawn in pbase; a resized item scales them
function partsScale(o) {
  const b = o.pbase || o, f = (v, bv) => +bv > 0 && +v > 0 ? v / bv : 1;
  return { sx: f(o.w, b.w), sy: f(o.d, b.d), sz: f(o.h, b.h) };
}
// whole-item check → { ok, errors, warnings, count }
function validateParts(o) {
  const errors = [], warnings = [];
  if (!o || typeof o !== 'object') return { ok: false, errors: ['not a furniture object'], warnings, count: 0 };
  for (const k of ['w', 'd', 'h']) if (!(partFin(o[k]) && +o[k] > 0)) errors.push('item ' + k + ' must be a number > 0');
  const parts = Array.isArray(o.parts) ? o.parts : [], base = o.pbase || { w: o.w, d: o.d, h: o.h };
  if (!Array.isArray(o.parts)) warnings.push('no parts: the item renders as a plain ' + (o.k || 'box'));
  else if (!parts.length) warnings.push('no parts yet: add components (the item renders as a plain box until then)');
  if (parts.length > PARTS_MAX) errors.push(parts.length + ' parts; the limit is ' + PARTS_MAX);
  else if (parts.length > PARTS_SOFT) warnings.push(parts.length + ' parts is heavy for 3D; try to stay under ' + PARTS_SOFT);
  const label = (p, i) => 'part ' + i + (p && p.name ? ' "' + p.name + '"' : '');
  parts.forEach((p, i) => { for (const m of partIssues(p, errors.length ? null : base)) errors.push(label(p, i) + ': ' + m); });
  if (!errors.length) {
    // floating parts: nothing under them (another part's top or the floor) where they overlap
    const bs = parts.map(p => partBounds(cleanPart(p)));
    bs.forEach((b, i) => {
      if (b.z0 <= 0.5) return;
      const held = bs.some((c, j) => j !== i && c.z1 >= b.z0 - 1 && c.z0 < b.z0 && c.x0 < b.x1 && c.x1 > b.x0 && c.y0 < b.y1 && c.y1 > b.y0);
      if (!held) warnings.push(label(parts[i], i) + ' floats at z ' + partR(b.z0) + ' cm with nothing under it');
    });
  }
  return { ok: !errors.length, errors, warnings, count: parts.length };
}
// reference example: a 9-ft style billiards table built from parts (w = long side)
function billiardParts(w = 280, d = 155, h = 85) {
  const rail = Math.min(14, d * 0.09), felt = h - 6, rail3 = felt + 3.8, bed = felt - 3, ap = 10, legH = bed - ap, ball = 5.7;
  const wood = '#5b3a24', woodD = '#3d2516', railC = '#6b4026', cloth = '#1f7a4a', cush = '#17603a', out = [];
  const add = (name, type, x, y, z, pw, pd, ph, color, extra) => out.push(Object.assign({ name, type, x: partR(x), y: partR(y), z: partR(z), w: partR(pw), d: partR(pd), h: partR(ph), color }, extra || {}));
  const lx = w / 2 - 30, ly = d / 2 - 24;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add('leg', 'box', sx * lx, sy * ly, 0, 14, 14, legH, woodD);
  for (const sy of [-1, 1]) add('stretcher', 'box', 0, sy * ly, 18, 2 * lx, 8, 8, woodD);
  add('apron', 'box', 0, 0, legH, w - 16, d - 16, ap, wood);
  add('felt bed', 'box', 0, 0, bed, w - 2 * rail, d - 2 * rail, 3, cloth);
  for (const sy of [-1, 1]) add('long rail', 'box', 0, sy * (d / 2 - rail / 2), bed, w, rail, rail3 - bed, railC, { mat: 'gloss' });
  for (const sx of [-1, 1]) add('short rail', 'box', sx * (w / 2 - rail / 2), 0, bed, rail, d - 2 * rail, rail3 - bed, railC, { mat: 'gloss' });
  for (const sy of [-1, 1]) add('cushion', 'box', 0, sy * (d / 2 - rail - 1.5), felt, w - 2 * rail, 3, 3, cush);
  for (const sx of [-1, 1]) add('cushion', 'box', sx * (w / 2 - rail - 1.5), 0, felt, 3, d - 2 * rail - 6, 3, cush);
  const px = w / 2 - rail + 1, py = d / 2 - rail + 1;
  for (const [x, y] of [[-px, -py], [0, -py - 1], [px, -py], [px, py], [0, py + 1], [-px, py]]) add('pocket', 'cyl', x, y, bed + 0.1, 12, 12, rail3 - bed + 0.2, '#111111');
  add('cue ball', 'sphere', -w / 4, 0, felt, ball, ball, ball, '#f8fafc', { mat: 'gloss' });
  const rack = ['#facc15', '#2563eb', '#dc2626', '#7c3aed', '#111111', '#f97316'], rx = w / 4, dx = ball * 0.87;
  let k = 0;
  for (let row = 0; row < 3; row++) for (let j = 0; j <= row; j++) add('ball', 'sphere', rx + row * dx, (j - row / 2) * ball * 1.02, felt, ball, ball, ball, rack[k++], { mat: 'gloss' });
  add('cue', 'cyl', -w * 0.06, d / 2 - rail - 16, felt, Math.min(147, w - 2 * rail - 20), 2.6, 2.6, '#d9b48a', { axis: 'x', rot: 4 });
  return out;
}
// closed arch polygon centred at (0, 0) in (x, y) cm (flat bottom +h/2, arch top -h/2); tilt rx=270 stands it upright
function archMirrorPts(w, h, segs = 16) {
  const hw = w / 2, hh = h / 2, r = Math.min(hw, h * 0.45), cy = -hh + r;
  const pts = [{ x: partR(-hw), y: partR(hh) }, { x: partR(hw), y: partR(hh) }];
  for (let i = 0; i <= segs; i++) {
    const a = i * Math.PI / segs;
    pts.push({ x: partR(hw * Math.cos(a)), y: partR(cy - r * Math.sin(a)) });
  }
  return pts;
}
// starting points for the furniture studio and create_furniture { template }: parts(w, d, h) fits any size (checked at 0.8× / 1× / 1.3×)
const FURN_TEMPLATES = {
  table: {
    tr: "Yemek Masası",
    en: "Dining Table",
    icon: "🍽️",
    w: 140,
    d: 80,
    h: 75,
    color: "#c9a87c",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const topT = 3.5, legW = 5, legD = 5, legH = h - topT, apH = 7, apT = 2;
      const inX = Math.min(6, w * 0.05), inY = Math.min(6, d * 0.05);
      const lx = w / 2 - inX - legW / 2, ly = d / 2 - inY - legD / 2;
      const wood = "#c9a87c", woodD = "#a88457", woodL = "#d8b98d";
      const out = [];
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          out.push(add("leg", "box", sx * lx, sy * ly, 0, legW, legD, legH, woodD));
        }
      }
      for (const sy of [-1, 1]) {
        out.push(add("apron", "box", 0, sy * ly, legH - apH, 2 * lx + legW, apT, apH, wood));
      }
      for (const sx of [-1, 1]) {
        out.push(add("apron", "box", sx * lx, 0, legH - apH, apT, 2 * ly, apH, wood));
      }
      out.push(add("top", "box", 0, 0, legH, w, d, topT, woodL));
      return out;
    }
  },

  desk: {
    tr: "Çalışma Masası",
    en: "Desk",
    icon: "🖥️",
    w: 120,
    d: 60,
    h: 75,
    color: "#c2a382",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const topT = 3, legW = 4.5, legD = 4.5, legH = h - topT;
      const wood = "#c2a382", woodD = "#9a7753", woodL = "#d8be9f", metal = "#94a3b8";
      const out = [];
      const lx = -w / 2 + 5, inY = 5, ly = d / 2 - inY - legD / 2;
      out.push(add("leg", "box", lx, -ly, 0, legW, legD, legH, woodD));
      out.push(add("leg", "box", lx, ly, 0, legW, legD, legH, woodD));
      const pedW = Math.max(26, w * 0.32);
      const rOuterX = w / 2 - 1.5;
      const rInnerX = w / 2 - pedW;
      const pedD = d - 4;
      out.push(add("side panel", "box", rOuterX, 0, 0, 3, pedD, legH, wood));
      out.push(add("side panel", "box", rInnerX, 0, 0, 3, pedD, legH, wood));
      const dwCenter = (rOuterX + rInnerX) / 2;
      const dwWidth = (rOuterX - rInnerX) + 2;
      out.push(add("shelf", "box", dwCenter, 0, 10, dwWidth, pedD - 2, 2.5, woodD));
      const drBottomZ = legH - 18;
      const drFrontH = 15;
      const drFrontZ = drBottomZ + 0.5;
      const drFrontY = d / 2 - 2;
      out.push(add("drawer bottom", "box", dwCenter, (drFrontY - 2) / 2, drBottomZ, dwWidth, drFrontY + 2, 2, woodD));
      out.push(add("drawer front", "box", dwCenter, drFrontY, drFrontZ, pedW - 2, 2, drFrontH, woodL));
      out.push(add("handle", "box", dwCenter, drFrontY + 1.2, drFrontZ + drFrontH / 2 - 1, 8, 0.8, 2, metal, { mat: "metal" }));
      const modW = rInnerX - lx;
      const modX = (rInnerX + lx) / 2;
      out.push(add("backrest", "box", modX, -ly, 25, modW + 2, 2, legH - 28, wood));
      out.push(add("top", "box", 0, 0, legH, w, d, topT, woodL));
      return out;
    }
  },

  chair: {
    tr: "Sandalye",
    en: "Chair",
    icon: "🪑",
    w: 45,
    d: 50,
    h: 90,
    color: "#a4794e",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const legW = 3.5, legD = 3.5;
      const seatH = 42, seatT = 3;
      const wood = "#a4794e", woodD = "#7f5933", fabric = "#475569";
      const out = [];
      const lx = w / 2 - 3.5, fy = d / 2 - 3.5, by = -d / 2 + 3.5;
      out.push(add("leg", "box", -lx, fy, 0, legW, legD, seatH, woodD));
      out.push(add("leg", "box", lx, fy, 0, legW, legD, seatH, woodD));
      out.push(add("leg", "box", -lx, by, 0, legW, legD, h, woodD));
      out.push(add("leg", "box", lx, by, 0, legW, legD, h, woodD));
      out.push(add("stretcher", "box", -lx, 0, 12, legW * 0.8, d - 6, 2.5, wood));
      out.push(add("stretcher", "box", lx, 0, 12, legW * 0.8, d - 6, 2.5, wood));
      out.push(add("seat", "box", 0, 0.5, seatH, w - 1, d - 4, seatT, fabric));
      out.push(add("backrest", "box", 0, by, h - 10, w - 2, 2.5, 8, wood));
      out.push(add("backrest", "box", 0, by, h - 25, w - 2, 2.5, 6, wood));
      return out;
    }
  },

  stool: {
    tr: "Tabure",
    en: "Stool",
    icon: "🪑",
    w: 35,
    d: 35,
    h: 65,
    color: "#966f45",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const topT = 3.5, legR = 3.2, legH = h - topT;
      const wood = "#966f45", woodD = "#75502b", woodL = "#b58d63";
      const out = [];
      const rad = w / 2 - 4.5;
      out.push(add("leg", "cyl", rad, 0, 0, legR, legR, legH, woodD));
      out.push(add("leg", "cyl", -rad, 0, 0, legR, legR, legH, woodD));
      out.push(add("leg", "cyl", 0, rad, 0, legR, legR, legH, woodD));
      out.push(add("leg", "cyl", 0, -rad, 0, legR, legR, legH, woodD));
      out.push(add("stretcher", "box", 0, 0, 18, 2 * rad + 2, 2.5, 2.5, wood));
      out.push(add("stretcher", "box", 0, 0, 21, 2.5, 2 * rad + 2, 2.5, wood));
      out.push(add("stretcher", "box", 0, 0, 38, 2 * rad + 2, 2.5, 2.5, wood));
      out.push(add("stretcher", "box", 0, 0, 41, 2.5, 2 * rad + 2, 2.5, wood));
      out.push(add("seat", "cyl", 0, 0, legH, w, d, topT, woodL));
      return out;
    }
  },

  bed: {
    tr: "Çift Kişilik Yatak",
    en: "Double Bed",
    icon: "🛏️",
    w: 160,
    d: 200,
    h: 100,
    color: "#dcd3c5",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const headT = 8, sideW = 6, sideH = 34, footH = 40;
      const wood = "#785338", fabric = "#dcd3c5", sheet = "#f1f5f9", blanket = "#94a3b8";
      const out = [];
      out.push(add("headboard", "box", 0, -d / 2 + headT / 2, 0, w, headT, h, wood));
      const railD = d - headT - 4;
      const railY = (-d / 2 + headT + d / 2 - 4) / 2;
      out.push(add("side rail", "box", -w / 2 + sideW / 2, railY, 0, sideW, railD, sideH, wood));
      out.push(add("side rail", "box", w / 2 - sideW / 2, railY, 0, sideW, railD, sideH, wood));
      out.push(add("footboard", "box", 0, d / 2 - 2, 0, w, 4, footH, wood));
      const baseZ = 24;
      out.push(add("slat base", "box", 0, railY, baseZ, w - 8, railD, 4, "#5c3d26"));
      const matZ = baseZ + 4;
      const matH = 22;
      const matD = railD - 2;
      out.push(add("mattress", "box", 0, railY, matZ, w - 10, matD, matH, fabric));
      const pilZ = matZ + matH;
      const pilW = (w - 24) / 2;
      const pilD = 36;
      const pilY = -d / 2 + headT + pilD / 2 + 4;
      out.push(add("pillow", "box", -pilW / 2 - 2, pilY, pilZ, pilW, pilD, 8, sheet));
      out.push(add("pillow", "box", pilW / 2 + 2, pilY, pilZ, pilW, pilD, 8, sheet));
      const duvD = matD * 0.65;
      const duvY = railY + (matD - duvD) / 2;
      out.push(add("cushion", "box", 0, duvY, pilZ, w - 8, duvD, 3, blanket));
      return out;
    }
  },

  bookcase: {
    tr: "Kitaplık",
    en: "Bookcase",
    icon: "📚",
    w: 80,
    d: 30,
    h: 180,
    color: "#996d47",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const sideW = 2.5, backD = 1.5, topH = 3, plinthH = 7;
      const wood = "#996d47", woodD = "#7a5332", woodL = "#b5875d";
      const out = [];
      out.push(add("back panel", "box", 0, -d / 2 + backD / 2, 0, w, backD, h, woodD));
      out.push(add("side panel", "box", -w / 2 + sideW / 2, 0, 0, sideW, d, h, wood));
      out.push(add("side panel", "box", w / 2 - sideW / 2, 0, 0, sideW, d, h, wood));
      out.push(add("plinth", "box", 0, d / 2 - 2, 0, w - 2 * sideW, 3, plinthH, woodD));
      out.push(add("top", "box", 0, 0, h - topH, w, d, topH, wood));
      const shT = 2.2;
      const shW = w - sideW;
      const shD = d - backD + 0.5;
      const shY = (-d / 2 + backD - 0.5 + d / 2) / 2;
      const usableH = (h - topH) - plinthH;
      for (let i = 0; i < 4; i++) {
        const shZ = plinthH + (usableH - shT) * (i / 4);
        out.push(add("shelf", "box", 0, shY, shZ, shW, shD, shT, woodL));
      }
      return out;
    }
  },

  cabinet: {
    tr: "Dolap",
    en: "Cabinet",
    icon: "🗄️",
    w: 80,
    d: 40,
    h: 90,
    color: "#8c6239",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const plinthH = 7, topH = 3, sideW = 2.5, backD = 1.5;
      const wood = "#8c6239", woodD = "#6b4724", woodL = "#aa7d4f", metal = "#e2e8f0";
      const out = [];
      out.push(add("plinth", "box", 0, 0, 0, w, d, plinthH, woodD));
      const bodyH = h - plinthH - topH;
      out.push(add("back panel", "box", 0, -d / 2 + backD / 2, plinthH, w, backD, bodyH, woodD));
      out.push(add("side panel", "box", -w / 2 + sideW / 2, 0, plinthH, sideW, d, bodyH, wood));
      out.push(add("side panel", "box", w / 2 - sideW / 2, 0, plinthH, sideW, d, bodyH, wood));
      out.push(add("shelf", "box", 0, 0, plinthH + bodyH * 0.48, w - sideW, d - 4, 2, woodL));
      out.push(add("top", "box", 0, 0, h - topH, w, d, topH, wood));
      const dw = (w - 1) / 2;
      const doorH = bodyH - 1;
      const doorZ = plinthH + 0.5;
      const doorY = d / 2 - 2;
      out.push(add("door", "box", -dw / 2, doorY, doorZ, dw - 0.5, 2, doorH, woodL));
      out.push(add("door", "box", dw / 2, doorY, doorZ, dw - 0.5, 2, doorH, woodL));
      const hH = 8, hZ = doorZ + doorH * 0.55;
      const hY = doorY + 1.2;
      out.push(add("handle", "box", -3, hY, hZ, 1.5, 0.8, hH, metal, { mat: "metal" }));
      out.push(add("handle", "box", 3, hY, hZ, 1.5, 0.8, hH, metal, { mat: "metal" }));
      return out;
    }
  },

  sofa: {
    tr: "Koltuk",
    en: "Sofa",
    icon: "🛋️",
    w: 200,
    d: 90,
    h: 85,
    color: "#5b6b7a",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const baseH = 22, armW = Math.min(22, w * 0.12), armH = 40;
      const backD = Math.min(24, d * 0.25);
      const fabric = "#5b6b7a", fabricD = "#455360", fabricL = "#718394", cushionC = "#8395a6";
      const out = [];
      out.push(add("base", "box", 0, 0, 0, w, d, baseH, fabricD));
      out.push(add("backrest", "box", 0, -d / 2 + backD / 2, baseH, w, backD, h - baseH, fabric));
      const armD = d - 4;
      out.push(add("armrest", "box", -w / 2 + armW / 2, 2, baseH, armW, armD, armH, fabric));
      out.push(add("armrest", "box", w / 2 - armW / 2, 2, baseH, armW, armD, armH, fabric));
      const seatW = w - 2 * armW;
      const cw = seatW / 3;
      const seatD = d - backD;
      const seatY = (-d / 2 + backD + d / 2) / 2;
      const seatH = 15;
      for (let i = 0; i < 3; i++) {
        const cx = -seatW / 2 + cw * (i + 0.5);
        out.push(add("cushion", "box", cx, seatY, baseH, cw - 1, seatD - 2, seatH, fabricL));
      }
      const bCushH = h - baseH - seatH;
      const bCushD = 12;
      const bCushY = -d / 2 + backD + bCushD / 2;
      for (let i = 0; i < 3; i++) {
        const cx = -seatW / 2 + cw * (i + 0.5);
        out.push(add("cushion", "box", cx, bCushY, baseH + seatH, cw - 1, bCushD, bCushH, cushionC));
      }
      return out;
    }
  },

  coffee: {
    tr: "Orta Sehpa",
    en: "Coffee Table",
    icon: "☕",
    w: 100,
    d: 55,
    h: 40,
    color: "#ba9266",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const topT = 3, legW = 4, legD = 4, legH = h - topT;
      const wood = "#ba9266", woodD = "#946f45", woodL = "#d4ad80";
      const out = [];
      const inX = Math.min(5, w * 0.06), inY = Math.min(5, d * 0.08);
      const lx = w / 2 - inX - legW / 2, ly = d / 2 - inY - legD / 2;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          out.push(add("leg", "box", sx * lx, sy * ly, 0, legW, legD, legH, woodD));
        }
      }
      const shZ = 10;
      out.push(add("shelf", "box", 0, 0, shZ, 2 * lx + legW, 2 * ly + legD, 2, wood));
      const apH = 4, apZ = legH - apH;
      for (const sy of [-1, 1]) {
        out.push(add("apron", "box", 0, sy * ly, apZ, 2 * lx + legW, 2, apH, wood));
      }
      for (const sx of [-1, 1]) {
        out.push(add("apron", "box", sx * lx, 0, apZ, 2, 2 * ly, apH, wood));
      }
      out.push(add("top", "box", 0, 0, legH, w, d, topT, woodL));
      return out;
    }
  },

  wardrobe: {
    tr: "Gardırop",
    en: "Wardrobe",
    icon: "🚪",
    w: 120,
    d: 60,
    h: 200,
    color: "#6b4728",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const plinthH = 10, topH = 4, sideW = 3, backD = 2;
      const wood = "#6b4728", woodD = "#50331a", woodL = "#875b34", metal = "#e2e8f0";
      const out = [];
      out.push(add("plinth", "box", 0, 0, 0, w, d, plinthH, woodD));
      const bodyH = h - plinthH - topH;
      out.push(add("back panel", "box", 0, -d / 2 + backD / 2, plinthH, w, backD, bodyH, woodD));
      out.push(add("side panel", "box", -w / 2 + sideW / 2, 0, plinthH, sideW, d, bodyH, wood));
      out.push(add("side panel", "box", w / 2 - sideW / 2, 0, plinthH, sideW, d, bodyH, wood));
      const shZ = h - topH - 35;
      out.push(add("shelf", "box", 0, 0, shZ, w - sideW, d - 4, 2.5, woodL));
      out.push(add("shelf", "cyl", 0, -1, shZ - 6, w - sideW, 3, 3, metal, { axis: "x", mat: "metal" }));
      out.push(add("top", "box", 0, 0, h - topH, w, d, topH, wood));
      const dw = (w - 1) / 2;
      const doorH = bodyH - 1;
      const doorZ = plinthH + 0.5;
      const doorY = d / 2 - 2;
      out.push(add("door", "box", -dw / 2, doorY, doorZ, dw - 0.5, 2, doorH, woodL));
      out.push(add("door", "box", dw / 2, doorY, doorZ, dw - 0.5, 2, doorH, woodL));
      const hH = 16, hZ = doorZ + doorH * 0.5;
      const hY = doorY + 1.2;
      out.push(add("handle", "box", -3.5, hY, hZ, 1.5, 0.8, hH, metal, { mat: "metal" }));
      out.push(add("handle", "box", 3.5, hY, hZ, 1.5, 0.8, hH, metal, { mat: "metal" }));
      return out;
    }
  },

  nightstand: {
    tr: "Komodin",
    en: "Nightstand",
    icon: "▫",
    w: 45,
    d: 40,
    h: 55,
    color: "#9e774f",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      const add = (name, type, x, y, z, pw, pd, ph, color, extra) =>
        Object.assign({ name, type, x: r(x), y: r(y), z: r(z), w: r(pw), d: r(pd), h: r(ph), color }, extra || {});
      const topT = 2.5, legW = 3.5, legD = 3.5, legH = h - topT;
      const wood = "#9e774f", woodD = "#7c5a35", woodL = "#bd9469", metal = "#e2e8f0";
      const out = [];
      const inX = 3, inY = 3;
      const lx = w / 2 - inX - legW / 2, ly = d / 2 - inY - legD / 2;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          out.push(add("leg", "box", sx * lx, sy * ly, 0, legW, legD, legH, woodD));
        }
      }
      out.push(add("shelf", "box", 0, 0, 10, 2 * lx + legW, 2 * ly + legD, 2, wood));
      const boxH = 18;
      const boxZ = legH - boxH;
      out.push(add("side panel", "box", -lx, 0, boxZ, legW, 2 * ly + legD, boxH, wood));
      out.push(add("side panel", "box", lx, 0, boxZ, legW, 2 * ly + legD, boxH, wood));
      out.push(add("back panel", "box", 0, -ly, boxZ, 2 * lx + legW, legD, boxH, woodD));
      const drBottomZ = boxZ + 0.5;
      const drFrontH = boxH - 2;
      const drFrontZ = boxZ + 1;
      const drFrontY = d / 2 - 2;
      out.push(add("drawer bottom", "box", 0, (drFrontY - ly) / 2, drBottomZ, 2 * lx, drFrontY + ly + 1, 1.5, wood));
      out.push(add("drawer front", "box", 0, drFrontY, drFrontZ, 2 * lx, 2, drFrontH, woodL));
      out.push(add("handle", "box", 0, drFrontY + 1.2, drFrontZ + drFrontH / 2 - 0.75, 8, 0.8, 1.5, metal, { mat: "metal" }));
      out.push(add("top", "box", 0, 0, legH, w, d, topT, woodL));
      return out;
    }
  },
  billiards: { tr: "Bilardo Masası", en: "Billiards Table", icon: "🎱", w: 280, d: 155, h: 85, color: "#5b3a24", parts: billiardParts },
  // light parts (bulb, LED strip): the item lights the 3D scene like a catalogue fixture
  lamp: { tr: "Masa Lambası", en: "Table Lamp", icon: "💡", w: 36, d: 36, h: 58, color: "#e7dcc8",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100, R = Math.min(w, d), shH = h * 0.38, stH = h - shH - 3;
      return [
        { name: "base", type: "cyl", x: 0, y: 0, z: 0, w: r(R * 0.45), d: r(R * 0.45), h: 3, color: "#57534e", mat: "metal" },
        { name: "stem", type: "cyl", x: 0, y: 0, z: 3, w: 2, d: 2, h: r(stH), color: "#57534e", mat: "metal" },
        { name: "bulb", type: "sphere", x: 0, y: 0, z: r(3 + stH - 2), w: 7, d: 7, h: 7, color: "#fff7e0", light: "point", lm: 450 },
        { name: "shade", type: "cyl", x: 0, y: 0, z: r(h - shH), w: r(R), d: r(R), h: r(shH), color: "#e7dcc8", mat: "fabric" }];
    } },
  shelfLed: { tr: "LED Işıklı Duvar Rafı", en: "LED-lit Wall Shelf", icon: "📏", w: 120, d: 25, h: 4, color: "#c9a87c",
    parts: (w, d, h) => {
      const r = v => Math.round(v * 100) / 100;
      return [
        { name: "LED strip", type: "box", x: 0, y: r(d / 2 - 3), z: 0, w: r(w - 6), d: 1.5, h: 0.8, color: "#fff7e0", light: "strip", lm: r(Math.max(100, Math.min(10000, w * 8))) },
        { name: "shelf", type: "box", x: 0, y: 0, z: 0.8, w: r(w), d: r(d), h: r(h - 0.8), color: "#c9a87c", mat: "wood" }];
    } },
  wallMirror: { tr: "Çerçeveli Ayna", en: "Framed Wall Mirror", icon: "🪞", w: 70, d: 3, h: 100, color: "#8b6844",
    parts: (w, d, h) => {
      const r = partR, f = r(Math.min(4, w * 0.08, h * 0.08)), bd = r(Math.max(1, d - 0.6));
      return [
        { name: "backing", type: "box", x: 0, y: r(-0.2), z: 0, w: r(w), d: bd, h: r(h), color: "#5c4028", mat: "wood" },
        { name: "frame bottom", type: "box", x: 0, y: 0, z: 0, w: r(w), d: r(d), h: f, color: "#8b6844", mat: "wood" },
        { name: "frame top", type: "box", x: 0, y: 0, z: r(h - f), w: r(w), d: r(d), h: f, color: "#8b6844", mat: "wood" },
        { name: "frame left", type: "box", x: r(-w / 2 + f / 2), y: 0, z: f, w: f, d: r(d), h: r(h - 2 * f), color: "#8b6844", mat: "wood" },
        { name: "frame right", type: "box", x: r(w / 2 - f / 2), y: 0, z: f, w: f, d: r(d), h: r(h - 2 * f), color: "#8b6844", mat: "wood" },
        { name: "mirror", type: "box", x: 0, y: r(d / 2 - 0.45), z: f, w: r(w - 2 * f), d: 0.9, h: r(h - 2 * f), color: "#dbeafe", mat: "mirror" }
      ];
    } },
  roundMirror: { tr: "Yuvarlak Ayna", en: "Round Mirror", icon: "🪞", w: 80, d: 3, h: 80, color: "#b48a4e",
    parts: (w, d, h) => {
      const r = partR, f = r(Math.min(3, w * 0.06, h * 0.06)), bd = r(Math.max(1, d - 0.3));
      return [
        { name: "frame", type: "cyl", axis: "y", x: 0, y: r(-0.15), z: 0, w: r(w), d: bd, h: r(h), color: "#b48a4e", mat: "metal" },
        { name: "mirror", type: "cyl", axis: "y", x: 0, y: r(d / 2 - 0.4), z: f, w: r(w - 2 * f), d: 0.8, h: r(h - 2 * f), color: "#dbeafe", mat: "mirror" }
      ];
    } },
  floorMirror: { tr: "Boy Aynası", en: "Full-Length Floor Mirror", icon: "🪞", w: 60, d: 38, h: 175, color: "#8b6844",
    parts: (w, d, h) => {
      const r = partR, rad = Math.PI / 180, ca = Math.cos(6 * rad), sa = Math.sin(6 * rad);
      const fh = r(h - 3), bd = 2.6, f = r(Math.min(3.5, w * 0.08));
      const ey = (fh / 2) * sa + (bd / 2) * ca, fy = r(d / 2 - ey - 1);
      const sh = r(h * 0.62), sc = Math.cos(12 * rad), ss = Math.sin(12 * rad);
      const eys = (sh / 2) * ss + sc, sy = r(-d / 2 + eys + 1);
      return [
        { name: "frame", type: "box", x: 0, y: fy, z: 0, w: r(w), d: bd, h: fh, rx: 6, color: "#8b6844", mat: "wood" },
        { name: "mirror", type: "box", x: 0, y: r(fy + 1.0 * ca), z: r(f + 1.0 * sa), w: r(w - 2 * f), d: 1, h: r(fh - 2 * f), rx: 6, color: "#dbeafe", mat: "mirror" },
        { name: "stand", type: "box", x: 0, y: sy, z: 0, w: r(w * 0.55), d: 2, h: sh, rx: 348, color: "#6b4d32", mat: "wood" }
      ];
    } },
  archMirror: { tr: "Kemerli Ayna", en: "Arched Mirror", icon: "🪞", w: 70, d: 3.5, h: 120, color: "#b48a4e",
    parts: (w, d, h) => {
      const r = partR, f = r(Math.min(3, w * 0.06, h * 0.04)), bd = r(Math.max(1, d - 0.4)), md = 0.8;
      return [
        { name: "frame", type: "extrude", pts: archMirrorPts(w, h), x: 0, y: r(-0.2), z: r(h / 2 - bd / 2), h: bd, rx: 270, color: "#b48a4e", mat: "metal" },
        { name: "mirror", type: "extrude", pts: archMirrorPts(w - 2 * f, h - 2 * f), x: 0, y: r(d / 2 - md / 2), z: r(h / 2 - md / 2), h: md, rx: 270, color: "#dbeafe", mat: "mirror" }
      ];
    } }
};
// textured finishes for the templates (#93): parts without a mat get the template's main finish, parts in a listed colour the soft one
const TPL_FINISH = {
  table: ['wood'], desk: ['wood'], stool: ['wood'], bookcase: ['wood'], cabinet: ['wood'], coffee: ['wood'], wardrobe: ['wood'], nightstand: ['wood'],
  chair: ['wood', 'fabric', ['#475569']], bed: ['wood', 'fabric', ['#dcd3c5', '#f1f5f9', '#94a3b8']], sofa: ['fabric'],
};
for (const k of Object.keys(TPL_FINISH)) {
  const t = FURN_TEMPLATES[k], [main, soft, cols] = TPL_FINISH[k], gen = t && t.parts;
  if (typeof gen === 'function') t.parts = (...a) => gen(...a).map(p => p.mat ? p : Object.assign(p, { mat: soft && cols.includes(p.color) ? soft : main }));
}
/* PARTS-ENGINE:END */
