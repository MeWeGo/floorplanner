'use strict';

/* ---------- Revit dışa aktarma (floorplanner → Revit) ----------
   revitExport() bir değişim dosyası (.fp-revit.json) üretir; revit/ klasöründeki pyRevit eklentisi onu okuyup
   yerel Revit öğeleri kurar: seviyeler, duvarlar, kapı / pencere, döşemeler, odalar. Mobilya family-map.json'daki
   aileyle eşleşir; eşleşmeyen her öğe kendi 3B modelinin yüzleriyle DirectShape olur.
   Dosyada her şey Revit'in iç biriminde (fit), y yukarı (plan y'si ters), açılar derece ve saat yönünün tersine.
   Mesh yardımcıları saf (REVIT-MESH bloğu, tests/revit-export.test.js): yüzler sağ elli çerçevede dışa bakan
   (dışarıdan bakınca saat yönünün tersine) döngülerdir; plan çerçevesi (y aşağı) sol ellidir, bu yüzden her şey önce
   y = −y ile sağ elli yerel çerçeveye çevrilir ve yalnızca dönme + pozitif ölçek uygulanır (yönelim korunur). */
/* REVIT-MESH:BEGIN */
const REVIT_FT = 30.48;
const rvR = v => Math.round(v * 1e5) / 1e5;
const rvFt = v => rvR(v / REVIT_FT);
// dış çokgen (sağ elli, +z'den bakınca CCW) z0 → z1 prizma: alt (ters), üst, yanlar
function rvPrism(pts, z0, z1) {
  let p = pts.map(q => [q[0], q[1]]);
  let a = 0; for (let i = 0; i < p.length; i++) { const u = p[i], v = p[(i + 1) % p.length]; a += u[0] * v[1] - v[0] * u[1]; }
  if (a < 0) p = p.reverse();
  const f = [p.slice().reverse().map(q => [q[0], q[1], z0]), p.map(q => [q[0], q[1], z1])];
  for (let i = 0; i < p.length; i++) { const u = p[i], v = p[(i + 1) % p.length]; f.push([[u[0], u[1], z0], [v[0], v[1], z0], [v[0], v[1], z1], [u[0], u[1], z1]]); }
  return f;
}
const rvEllipse = (rx, ry, n = 16) => Array.from({ length: n }, (_, i) => [rx * Math.cos(i * 2 * Math.PI / n), ry * Math.sin(i * 2 * Math.PI / n)]);
// elipsoit (enlem / boylam dörtgenleri, kutuplarda üçgen)
function rvSphere(rx, ry, rz, nLat = 6, nLon = 12) {
  const P3 = (t, f) => [rx * Math.cos(t) * Math.cos(f), ry * Math.cos(t) * Math.sin(f), rz * Math.sin(t)], out = [];
  for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++) {
    const t0 = -Math.PI / 2 + i * Math.PI / nLat, t1 = t0 + Math.PI / nLat, f0 = j * 2 * Math.PI / nLon, f1 = f0 + 2 * Math.PI / nLon;
    const q = [P3(t0, f0), P3(t0, f1), P3(t1, f1), P3(t1, f0)];
    out.push(i === 0 ? [q[0], q[2], q[3]] : i === nLat - 1 ? [q[0], q[1], q[2]] : q);
  }
  return out;
}
// eksen permütasyonu (döngüsel = uygun dönme): (u, v, t) → yerel (x, y, z)
const rvCyc = (faces, m) => faces.map(f => f.map(([u, v, t]) => m === 'x' ? [t, u, v] : m === 'y' ? [v, t, u] : [u, v, t]));
const rvMat = (M, v) => [M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2], M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2], M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]];
const rvFlipM = M => M.map((r, i) => r.map((v, j) => ((i === 1) !== (j === 1) ? -v : v))); // S · M · S, S = diag(1, −1, 1)
// temiz bir parçanın yüzleri: öğe yereli, sağ elli (x, −y, z), z tabandan
function rvPartFaces(q) {
  const hw = q.w / 2, hd = q.d / 2, hh = q.h / 2;
  let f;
  if (q.type === 'sphere') f = rvSphere(hw, hd, hh);
  else if (q.type === 'cyl' && q.axis === 'x') f = rvCyc(rvPrism(rvEllipse(hd, hh), -hw, hw), 'x');
  else if (q.type === 'cyl' && q.axis === 'y') f = rvCyc(rvPrism(rvEllipse(hh, hw), -hd, hd), 'y');
  else if (q.type === 'cyl') f = rvPrism(rvEllipse(hw, hd), -hh, hh);
  else if (q.type === 'extrude' && Array.isArray(q.pts) && q.pts.length >= 3) f = rvPrism(q.pts.map(p => [p.x, -p.y]), -hh, hh);
  else f = rvPrism([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]], -hh, hh);
  const M = rvFlipM(partRotM(q.rx, q.ry, q.rot)), c = [q.x || 0, -(q.y || 0), (q.z || 0) + hh];
  return f.map(fc => fc.map(v => { const r = rvMat(M, v); return [r[0] + c[0], r[1] + c[1], r[2] + c[2]]; }));
}
// öğe yerelinden (sağ elli) Revit dünyasına: eğim (furnTiltGroup gibi orta yükseklik etrafında, en alt köşe zemine), dönüş, konum; cm → ft
function rvPlace(faces, o, z0) {
  let T = null, lift = 0;
  if (furnTilted(o)) {
    const M = partRotM(o.rx, o.ry, 0); T = rvFlipM(M);
    lift = Math.abs(M[2][0]) * o.w / 2 + Math.abs(M[2][1]) * o.d / 2 + Math.abs(M[2][2]) * o.h / 2;
  }
  const a = -(o.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), X = o.x || 0, Y = -(o.y || 0);
  return faces.map(f => f.map(v => {
    if (T) { const r = rvMat(T, [v[0], v[1], v[2] - o.h / 2]); v = [r[0], r[1], r[2] + lift]; }
    return [rvFt(X + v[0] * c - v[1] * s), rvFt(Y + v[0] * s + v[1] * c), rvFt(z0 + v[2])];
  }));
}
/* REVIT-MESH:END */
// öğenin gövdesi: [{ faces, m }] (m = malzeme { c, glass }); parçalar > katalog 3B modeli > şekil profili > kutu / silindir
function rvItemSolids(o) {
  const col = c => (partHex(c) ? c : partHex(o.color) ? o.color : '#b08968');
  if (o.k === 'roof') return [{ faces: roofFaces(o).map(f => f.map(p => [p[0], -p[1], p[2]])), m: { c: col() } }];
  if (o.k === 'stairs') {
    const st = stairSteps(o);
    return st.steps.map(s => ({ faces: rvPrism(stepCorners(s).map(p => [p.x, -p.y]), 0, s.z), m: { c: col() } }));
  }
  if (o.k === 'ramp') return [{ faces: rvCyc(rvPrism([[-o.d / 2, 0], [o.d / 2, 0], [o.d / 2, Math.max(1, o.h)]], -o.w / 2, o.w / 2), 'x'), m: { c: col() } }];
  const gm = o.mdl && !(Array.isArray(o.parts) && o.parts.length) && modelOf(o);
  if (gm) return modelFaces(o, gm).map(q => ({ faces: q.faces, m: { c: q.c, glass: q.o < 0.98 || undefined } }));
  let parts = null, sc = { sx: 1, sy: 1, sz: 1 }, off = null;
  if (Array.isArray(o.parts) && o.parts.length) { parts = o.parts; sc = partsScale(o); }
  else { const md = furnModelParts(o); if (md) { parts = md.parts; off = md.off; } }
  if (!parts && o.k === 'poly' && o.pts && o.pts.length >= 3) parts = [cleanPart({ type: 'extrude', pts: o.pts, h: o.h })];
  if (!parts) parts = [cleanPart({ type: o.k === 'round' ? 'cyl' : 'box', w: o.w, d: o.d, h: o.h })];
  return parts.map(q => ({
    faces: rvPartFaces(q).map(f => f.map(v => [(v[0] + (off ? off.x : 0)) * sc.sx, (v[1] - (off ? off.y : 0)) * sc.sy, (v[2] + (off ? off.z : 0)) * sc.sz])),
    m: { c: col(q.color), glass: q.mat === 'glass' || undefined },
  }));
}
const RV_CAT = { wc: 'plumbing', bidet: 'plumbing', basin: 'plumbing', basin2: 'plumbing', shower: 'plumbing', tub: 'plumbing', sinkK: 'plumbing',
  plant: 'planting', tree: 'planting', column: 'column', colSq: 'column', fridge: 'appliance', stove: 'appliance', dish: 'appliance', wm: 'appliance',
  counter: 'casework', counter2: 'casework', island: 'casework', cabU: 'casework', car: 'entourage', ...Object.fromEntries(Object.keys(LIGHT_DEFS).map(k => [k, 'lighting'])) };
const rvCat = o => (o.k === 'stairs' ? 'stairs' : o.k === 'ramp' ? 'ramp' : o.k === 'roof' ? 'roof' : RV_CAT[o.type] || 'furniture');
// çokgenin içinde, kenarlardan en uzak örnek nokta (oda etiketi / Revit oda noktası)
function rvInsidePt(pts) {
  const c = polyCentroid(pts);
  const dEdge = p => Math.min(...pts.map((a, i) => segProj(p, a, pts[(i + 1) % pts.length]).d));
  let best = pointInPoly(c, pts) ? c : null, bd = best ? dEdge(best) : -1;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
    const p = { x: x0 + (x1 - x0) * i / 12, y: y0 + (y1 - y0) * j / 12 };
    if (!pointInPoly(p, pts)) continue;
    const d = dEdge(p); if (d > bd * 1.5) { best = p; bd = d; }
  }
  return best || c;
}
// eşyanın kendi ayarları (IFC'de FloorPlanner.Item): bu uygulama IFC'yi geri açınca eşyayı gövdeden tahmin etmeden aynen kurar
function rvItemParams(o) {
  const q = {}; for (const k of Object.keys(o)) if (!['id', 'x', 'y', 'rot', 'elev', 'layer', 'grp', 'lock'].includes(k) && o[k] !== undefined) q[k] = o[k];
  return JSON.parse(JSON.stringify(q));
}
function revitExport(proj = P) {
  const pt = p => [rvFt(p.x), rvFt(-p.y)], vec = (x, y) => [rvR(x), rvR(-y)];
  const out = { format: 'floorplanner-revit', v: 1, units: 'ft', name: proj.name || 'plan', made: new Date().toISOString(),
    levels: [], walls: [], openings: [], floors: [], rooms: [], items: [], stats: {} };
  const keep = fi, keepP = P; P = proj;
  try {
    proj.floors.forEach((f0, i) => {
      fi = i; const f = visFloor(f0, false, true), E = floorElev(i), lv = 'L' + i;
      out.levels.push({ id: lv, name: f0.name || L('Kat', 'Floor') + ' ' + (i + 1), elev: rvFt(E), height: rvFt(floorH(f0)) });
      const wById = {};
      for (const w of f.walls) {
        if (wLen(w) < 1) continue;
        wById[w.id] = w;
        const kind = w.wt || 'solid';
        const lops = isLowWall(w) ? f.ops.filter(o => o.wall === w.id) : [], Lw0 = wLen(w), at0 = d => pt({ x: w.a.x + (w.b.x - w.a.x) * d / Lw0, y: w.a.y + (w.b.y - w.a.y) * d / Lw0 });
        out.walls.push(Object.assign({ id: w.id, level: lv, a: pt(w.a), b: pt(w.b), t: rvFt(w.t), h: rvFt(w.h), base: rvFt(wallElev(w)), kind },
          lops.length ? { runs: lowWallSolid(Lw0, lops).map(([r0, r1]) => [at0(r0), at0(r1)]) } : {}, // korkuluk / çit: açıklıklarda parçalara bölünür
          w.color ? { color: w.color } : {}, kind === 'curtain' ? { bays: curtainBays(w) } : {}, kind === 'railing' ? { rs: railStyle(w) } : {},
          Array.isArray(w.top) && w.top.length ? { sloped: true } : {}));
      }
      for (const op of f.ops) {
        const w = wById[op.wall]; if (!w) continue;
        const Lw = wLen(w), ux = (w.b.x - w.a.x) / Lw, uy = (w.b.y - w.a.y) / Lw, c = { x: w.a.x + ux * op.d, y: w.a.y + uy * op.d };
        const door = op.type !== 'window', sd = op.side || 1, hs = op.flip ? 1 : -1; // menteşe: flip 0 → a ucu yönü (opSvg: yaprak −hw'de)
        const gate = isGate(op, w), gz = E + wallElev(w) + 3, gh = Math.max(30, Math.min(+op.h || w.h, w.h)) - 3;
        out.openings.push(Object.assign({ id: op.id, wall: op.wall, level: lv, kind: op.type, at: pt(c), w: rvFt(op.w), h: rvFt(op.h), sill: rvFt(op.sill || 0) },
          door && op.type !== 'arch' ? { hinge: vec(ux * hs, uy * hs), swing: vec(-uy * sd, ux * sd), mat: doorMat(op) } : {},
          gate ? { gate: true, cat: 'gate', name: L('Bahçe kapısı', 'Garden gate'), mats: [{ c: gateCol(op, w, true) }], // bahçe kapısı: Revit'te kanat(lar) DirectShape
            faces: gatePlanQuads(w, Lw, f.ops.filter(o => o.wall === w.id), op).flatMap((q, si) => rvPrism(q.map(p => [p.x, -p.y]), gz, gz + gh).map(fc => ({ p: fc.map(v => [rvFt(v[0]), rvFt(v[1]), rvFt(v[2])]), m: 0, s: si }))) } : {}));
      }
      for (const poly of slabPolys(f)) out.floors.push({ id: 'slab-' + i + '-' + out.floors.length, level: lv, kind: 'slab', loops: [poly, ...voidHoles(f.voids, poly)].map(l => l.map(pt)), top: 0, t: rvFt(20), finish: f0.slabFloor || 'none' });
      for (const s of f.slabs || []) if (s.pts && s.pts.length > 2) out.floors.push({ id: s.id, level: lv, kind: 'free', name: s.name || '', loops: [s.pts, ...voidHoles(f.voids, s.pts)].map(l => l.map(pt)), top: rvFt(+s.off || 0), t: rvFt(+s.t || 20), finish: s.floor || 'none' });
      for (const r of f.rooms) if (r.pts && r.pts.length > 2) out.rooms.push({ id: r.id, level: lv, name: r.name || '', pt: pt(rvInsidePt(r.pts)), loop: r.pts.map(pt), area: rvR(polyArea(r.pts) / 1e4), finish: r.floor || 'none' });
      const slabs = f.slabs || [], fOff = o => { for (let k = slabs.length - 1; k >= 0; k--) if (slabs[k].pts && pointInPoly(o, slabs[k].pts)) return +slabs[k].off || 0; return 0; };
      for (const o of f.furn) {
        const el = fOff(o) + furnElev(o), mats = [], faces = [];
        rvItemSolids(o).forEach((s, si) => {
          const key = s.m.c + (s.m.glass ? 'g' : ''); let mi = mats.findIndex(m => m.c + (m.glass ? 'g' : '') === key); if (mi < 0) { mi = mats.length; mats.push(s.m); }
          faces.push(...rvPlace(s.faces, o, E + el).map(p => ({ p, m: mi, s: si })));
        });
        out.items.push(Object.assign({ id: o.id, level: lv, type: o.type || '', cat: rvCat(o), name: o.label || o.name || (BYID[o.type] ? L(BYID[o.type].name, BYID[o.type].en) : o.type || ''),
          en: BYID[o.type] ? BYID[o.type].en : '', at: pt(o), rot: rvR(-(o.rot || 0)), elev: rvFt(el), w: rvFt(o.w), d: rvFt(o.d), h: rvFt(o.h), color: o.color || '', mats, faces },
          o.k === 'stairs' ? { risers: stairSteps(o).n, stairType: o.stairType || 'straight' } : {}, furnTilted(o) ? { tilted: true } : {}, { fp: rvItemParams(o) }));
      }
    });
    { // arsa / dış zeminler (#150): plan çokgeni (fit) + üst kot (toprak / arazi + 2 cm + bordür)
      const pl0 = groundP(P).plinth, zs = proj.floors.flatMap(f => visFloor(f).zones || []).filter(z => z.pts && z.pts.length > 2 && z.zt !== 'cut'); // kazı bölgesi IFC'ye gitmez (#243)
      if (zs.length) out.site = zs.map(z => { const c = polyCentroid(z.pts), top = (terrainObj() ? terrainZ(c.x, c.y) : -pl0) + (z.zt === 'parcel' ? 0 : 2 + (+z.curb || 0)); return { id: z.id, zt: z.zt, name: z.name || '', loop: z.pts.map(pt), top: rvFt(top), t: rvFt(2 + (+z.curb || 0)), finish: zoneFinish(z), color: z.color || '' }; });
    }
    const to = terrainObj(); // arazi (#149): üçgenler, gerçek kotlar
    if (to) { const { v: V, t: T } = surfTinOf(to); out.terrain = { faces: T.map(t => t.map(i => [rvFt(V[i].x), rvFt(-V[i].y), rvFt(to.base + V[i].z)])) }; }
  } finally { P = keepP; fi = keep; }
  for (const k of ['levels', 'walls', 'openings', 'floors', 'rooms', 'items']) out.stats[k] = out[k].length;
  return out;
}
function downloadRevit() {
  const x = revitExport(P);
  download(fname('fp-revit.json'), new Blob([JSON.stringify(x)], { type: 'application/json' }));
  toast(L(`Revit dosyası hazır: ${x.stats.walls} duvar, ${x.stats.openings} kapı / pencere, ${x.stats.items} eşya. Revit'te Floor Planner ▸ Import Plan ile aç (revit/README.md).`,
    `Revit file ready: ${x.stats.walls} walls, ${x.stats.openings} doors / windows, ${x.stats.items} items. Open it in Revit with Floor Planner ▸ Import Plan (revit/README.md).`));
}
/* ---------- IFC dışa aktarma (IFC4, Revit / ArchiCAD / BIM araçları için) ----------
   ifcFromExchange(x) Revit değişim nesnesinden (revitExport: fit, y yukarı) bir IFC4 STEP metni yazar; birim metre.
   Kat = IfcBuildingStorey; duvar = IfcWall / IfcCurtainWall / IfcRailing (Axis + SweptSolid gövde); kapı / pencere =
   IfcOpeningElement (IfcRelVoidsElement) + IfcDoor / IfcWindow (IfcRelFillsElement; kapının yerel +Y'si açılış yönü,
   OperationType LEFT / RIGHT menteşe tarafı); döşeme = IfcSlab (boşluklu profil); oda = IfcSpace; eşya = IfcFurniture,
   IfcSanitaryTerminal, IfcColumn, IfcStair, IfcRamp, IfcRoof … her parça bir IfcFacetedBrep (çatı: yüzey modeli),
   renkleri IfcStyledItem ile. Saf fonksiyon (IFC-EXPORT bloğu): tests/ifc-export.test.js çıktıyı uygulamanın kendi
   IFC içe aktarıcısıyla (ifcToProject) geri okur. */
/* IFC-EXPORT:BEGIN */
const IFC_EXP_ENT = { furniture: 'IFCFURNITURE', casework: 'IFCFURNITURE', plumbing: 'IFCSANITARYTERMINAL', column: 'IFCCOLUMN', stairs: 'IFCSTAIR',
  ramp: 'IFCRAMP', roof: 'IFCROOF', appliance: 'IFCELECTRICAPPLIANCE', planting: 'IFCFURNISHINGELEMENT', entourage: 'IFCFURNISHINGELEMENT', lighting: 'IFCLIGHTFIXTURE' };
const IFC_EXP_PT = { IFCFURNITURE: '.NOTDEFINED.', IFCSANITARYTERMINAL: '.NOTDEFINED.', IFCCOLUMN: '.COLUMN.', IFCRAMP: '.STRAIGHT_RUN_RAMP.', IFCROOF: '.NOTDEFINED.',
  IFCELECTRICAPPLIANCE: '.NOTDEFINED.', IFCLIGHTFIXTURE: '.NOTDEFINED.' };
const IFC_EXP_STAIR = { straight: '.STRAIGHT_RUN_STAIR.', l: '.QUARTER_TURN_STAIR.', lw: '.QUARTER_WINDING_STAIR.', u: '.HALF_TURN_STAIR.', uw: '.HALF_WINDING_STAIR.', spiral: '.SPIRAL_STAIR.', curve: '.CURVED_RUN_STAIR.' };
function ifcFromExchange(x, opts = {}) {
  const FT = 0.3048, rnd = opts.random || Math.random, out = [];
  let n = 0;
  const E = s => { out.push('#' + (++n) + '=' + s + ';'); return '#' + n; };
  const R = v => { let t = Math.round((Number.isFinite(+v) ? +v : 0) * 1e6) / 1e6; if (Object.is(t, -0)) t = 0; const s = String(t).toUpperCase(); if (s.includes('E')) { const [m, e] = s.split('E'); return (m.includes('.') ? m : m + '.') + 'E' + e; } return s.includes('.') ? s : s + '.'; };
  const M = v => R((+v || 0) * FT); // fit → metre
  const S = v => {
    if (v == null || v === '') return '$';
    let s = '';
    for (const ch of String(v)) { const c = ch.codePointAt(0); s += c === 39 ? "''" : c === 92 ? '\\\\' : c >= 32 && c < 127 ? ch : c <= 0xffff ? '\\X2\\' + c.toString(16).toUpperCase().padStart(4, '0') + '\\X0\\' : '\\X4\\' + c.toString(16).toUpperCase().padStart(8, '0') + '\\X0\\'; }
    return "'" + s + "'";
  };
  const GA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
  const G = () => { let s = GA[Math.floor(rnd() * 4)]; for (let i = 1; i < 22; i++) s += GA[Math.floor(rnd() * 64)]; return "'" + s + "'"; };
  const L = a => '(' + a.join(',') + ')';
  const P3 = (x0, y0, z0) => E(`IFCCARTESIANPOINT((${R(x0)},${R(y0)},${R(z0)}))`);
  const P2 = (x0, y0) => E(`IFCCARTESIANPOINT((${R(x0)},${R(y0)}))`);
  const D3 = (x0, y0, z0) => { const m = Math.hypot(x0, y0, z0) || 1; return m > 1e-9 ? E(`IFCDIRECTION((${R(x0 / m)},${R(y0 / m)},${R(z0 / m)}))`) : E('IFCDIRECTION((1.,0.,0.))'); };
  const Z = D3(0, 0, 1), O = P3(0, 0, 0);
  const AX = (p, xd) => E(`IFCAXIS2PLACEMENT3D(${p},${xd ? Z : '$'},${xd || '$'})`);
  const LP = (rel, x0, y0, z0, dx, dy) => E(`IFCLOCALPLACEMENT(${rel || '$'},${AX(x0 || y0 || z0 ? P3(x0, y0, z0) : O, dx != null && Math.hypot(dx, dy) > 1e-9 && (Math.abs(dx - 1) > 1e-9 || Math.abs(dy) > 1e-9) ? D3(dx, dy, 0) : null)})`);
  // units, contexts, project → site → building
  const units = E(`IFCUNITASSIGNMENT((${E('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')},${E('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${E('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${E('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`);
  const ctx = E(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,0.00001,${AX(O)},${E('IFCDIRECTION((0.,1.))')})`);
  const body = E(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const axisC = E(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Axis','Model',*,*,*,*,${ctx},$,.GRAPH_VIEW.,$)`);
  const proj = E(`IFCPROJECT(${G()},$,${S(x.name || 'Plan')},$,$,$,$,(${ctx}),${units})`);
  const sitePl = LP(null), site = E(`IFCSITE(${G()},$,'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = LP(sitePl), bld = E(`IFCBUILDING(${G()},$,${S(x.name || 'Building')},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  E(`IFCRELAGGREGATES(${G()},$,$,$,${proj},(${site}))`);
  E(`IFCRELAGGREGATES(${G()},$,$,$,${site},(${bld}))`);
  // styles: one IfcSurfaceStyle per colour (+ glass)
  const styles = {};
  const style = (c, glass) => {
    const hex = /^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : '#b0b0b0', k = hex + (glass ? 'g' : '');
    if (!styles[k]) {
      const v = i => R(parseInt(hex.slice(i, i + 2), 16) / 255);
      const col = E(`IFCCOLOURRGB($,${v(1)},${v(3)},${v(5)})`);
      const ren = E(`IFCSURFACESTYLERENDERING(${col},${glass ? '0.6' : '0.'},$,$,$,$,$,$,.NOTDEFINED.)`);
      styles[k] = E(`IFCSURFACESTYLE(${S((glass ? 'Glass ' : '') + hex)},.BOTH.,(${ren}))`);
    }
    return styles[k];
  };
  const styled = (item, c, glass) => { if (c || glass) E(`IFCSTYLEDITEM(${item},(${style(c, glass)}),$)`); return item; };
  const shape = reps => E(`IFCPRODUCTDEFINITIONSHAPE($,$,${L(reps)})`);
  const rep = (cx, id, type, items) => E(`IFCSHAPEREPRESENTATION(${cx},'${id}','${type}',${L(items)})`);
  const extrude = (prof, z0, h) => E(`IFCEXTRUDEDAREASOLID(${prof},${AX(z0 ? P3(0, 0, z0) : O)},${Z},${R(Math.max(0.001, +h || 0))})`); // IfcPositiveLengthMeasure
  const rect = (cx, cy, w, d) => E(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${E(`IFCAXIS2PLACEMENT2D(${P2(cx, cy)},$)`)},${R(Math.max(0.001, +w || 0))},${R(Math.max(0.001, +d || 0))})`);
  const ring = pts => { const o = []; for (const q of pts) { const l = o[o.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 1e-5) o.push(q); } while (o.length > 1 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) <= 1e-5) o.pop(); return o.length >= 3 ? o : null; };
  const pline = pts => { const p = ring(pts).map(q => P2(q[0], q[1])); return E(`IFCPOLYLINE(${L(p.concat([p[0]]))})`); };
  // storeys
  const st = {}, contained = {};
  const levels = (x.levels || []).slice().sort((a, b) => a.elev - b.elev);
  for (const lv of levels) {
    const pl = LP(bldPl, 0, 0, lv.elev * FT);
    st[lv.id] = { pl, elev: lv.elev, h: lv.height || 8.858, ent: E(`IFCBUILDINGSTOREY(${G()},$,${S(lv.name)},$,$,${pl},$,$,.ELEMENT.,${M(lv.elev)})`), spaces: [] };
    contained[lv.id] = [];
  }
  E(`IFCRELAGGREGATES(${G()},$,$,$,${bld},${L(levels.map(l => st[l.id].ent))})`);
  const lvOf = id => st[id] || st[levels[0].id];
  // walls
  const walls = {};
  for (const w of x.walls || []) {
    const s = lvOf(w.level), ax = w.a[0], ay = w.a[1], dx = w.b[0] - ax, dy = w.b[1] - ay, Lw = Math.hypot(dx, dy);
    if (Lw < 0.01) continue;
    const kind = w.kind || 'solid', base = (+w.base || 0) * FT, len = Lw * FT, t = Math.max(0.005, (+w.t || 0.66) * FT), h = (+w.h || 8.86) * FT;
    const pl = LP(s.pl, ax * FT, ay * FT, base, dx / Lw, dy / Lw);
    const solid = styled(extrude(rect(len / 2, 0, len, t), 0, h), w.color || (kind === 'curtain' ? '#9cc7e6' : null), kind === 'curtain');
    const axis = rep(axisC, 'Axis', 'Curve2D', [E(`IFCPOLYLINE((${P2(0, 0)},${P2(len, 0)}))`)]);
    const sh = shape([axis, rep(body, 'Body', 'SweptSolid', [solid])]);
    const ent = kind === 'railing' || kind === 'fence' ? E(`IFCRAILING(${G()},$,${S(kind === 'fence' ? 'Fence' : 'Railing')},$,${kind === 'fence' ? "'Fence'" : '$'},${pl},${sh},$,${kind === 'fence' ? '.USERDEFINED.' : '.GUARDRAIL.'})`)
      : kind === 'curtain' ? E(`IFCCURTAINWALL(${G()},$,'Curtain wall',$,$,${pl},${sh},$,.NOTDEFINED.)`)
      : E(`IFCWALL(${G()},$,'Wall',$,$,${pl},${sh},$,.STANDARD.)`);
    walls[w.id] = { ent, pl, ax, ay, ux: dx / Lw, uy: dy / Lw, t, base, w };
    contained[w.level in st ? w.level : levels[0].id].push(ent);
  }
  // doors & windows
  for (const op of x.openings || []) {
    const W = walls[op.wall]; if (!W) continue;
    const s = op.level in st ? op.level : levels[0].id;
    const along = ((op.at[0] - W.ax) * W.ux + (op.at[1] - W.ay) * W.uy) * FT, ow = (+op.w || 3) * FT, oh = (+op.h || 7) * FT, sill = (+op.sill || 0) * FT;
    const opl = LP(W.pl, along, 0, sill);
    const hole = E(`IFCOPENINGELEMENT(${G()},$,'Opening',$,$,${opl},${shape([rep(body, 'Body', 'SweptSolid', [extrude(rect(0, 0, ow, W.t + 0.1), 0, oh)])])},$,.OPENING.)`);
    E(`IFCRELVOIDSELEMENT(${G()},$,$,$,${W.ent},${hole})`);
    if (op.kind === 'arch') continue;
    const win = op.kind === 'window';
    // kapı çerçevesi: +Y açılış yönü, X = Y'den −90° (sağ elli); menteşe −X tarafındaysa LEFT
    let ux = W.ux, uy = W.uy;
    if (op.swing) { const sx = op.swing[0], sy = op.swing[1]; ux = sy; uy = -sx; } // X = Y × Z
    // pencereler ve açılış yönü olmayanlar duvar yönünde kalır; yerel çerçeve duvarın içinde, duvara göre
    const lx = ux * W.ux + uy * W.uy, ly = -ux * W.uy + uy * W.ux;
    const dpl = LP(opl, 0, 0, 0, lx, ly);
    const leafT = win ? Math.min(W.t, 0.08) : 0.05;
    const leaf = styled(extrude(rect(0, 0, ow, leafT), 0, oh), win ? '#bfe3f5' : op.mat === 'metal' ? '#9aa3ad' : '#b08968', win || op.mat === 'glass');
    const dsh = shape([rep(body, 'Body', 'SweptSolid', [leaf])]);
    let ent;
    if (win) ent = E(`IFCWINDOW(${G()},$,'Window',$,$,${dpl},${dsh},$,${R(oh)},${R(ow)},.WINDOW.,.SINGLE_PANEL.,$)`);
    else {
      const left = op.hinge ? op.hinge[0] * ux + op.hinge[1] * uy < 0 : true;
      const ot = op.kind === 'double' ? '.DOUBLE_DOOR_SINGLE_SWING.' : op.kind === 'slide' ? (left ? '.SLIDING_TO_LEFT.' : '.SLIDING_TO_RIGHT.') : left ? '.SINGLE_SWING_LEFT.' : '.SINGLE_SWING_RIGHT.';
      const nm = op.gate ? (op.kind === 'slide' ? 'Sliding gate' : op.kind === 'double' ? 'Double gate' : 'Gate') : (op.kind === 'slide' ? 'Sliding door' : op.kind === 'double' ? 'Double door' : 'Door');
      ent = E(`IFCDOOR(${G()},$,${S(nm)},$,$,${dpl},${dsh},$,${R(oh)},${R(ow)},${op.gate ? '.GATE.' : '.DOOR.'},${ot},$)`); // bahçe kapısı: IfcDoorTypeEnum GATE
    }
    E(`IFCRELFILLSELEMENT(${G()},$,$,$,${hole},${ent})`);
    contained[s].push(ent);
  }
  // slabs
  for (const f of x.floors || []) {
    const s = lvOf(f.level), loops = (f.loops || []).filter(l => l && l.length >= 3);
    if (!loops.length) continue;
    const t = (+f.t || 0.656) * FT, top = (+f.top || 0) * FT, sc = loops.map(l => ring(l.map(p => [p[0] * FT, p[1] * FT]))).filter((l, i) => i ? l : true);
    if (!sc[0]) continue;
    const prof = sc.length > 1 ? E(`IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${pline(sc[0])},${L(sc.slice(1).map(pline))})`) : E(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${pline(sc[0])})`);
    const pl = LP(s.pl, 0, 0, top - t);
    const ent = E(`IFCSLAB(${G()},$,${S(f.name || (f.kind === 'free' ? 'Slab' : 'Floor slab'))},$,$,${pl},${shape([rep(body, 'Body', 'SweptSolid', [extrude(prof, 0, t)])])},$,.FLOOR.)`);
    contained[f.level in st ? f.level : levels[0].id].push(ent);
  }
  // rooms
  for (const r of x.rooms || []) {
    const s = lvOf(r.level); if (!r.loop || !ring(r.loop.map(p => [p[0] * FT, p[1] * FT]))) continue;
    const prof = E(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${pline(r.loop.map(p => [p[0] * FT, p[1] * FT]))})`);
    const ent = E(`IFCSPACE(${G()},$,${S(r.name || 'Room')},$,$,${LP(s.pl)},${shape([rep(body, 'Body', 'SweptSolid', [extrude(prof, 0, s.h * FT)])])},${S(r.name || 'Room')},.ELEMENT.,.SPACE.,$)`);
    s.spaces.push(ent);
    if (r.finish && r.finish !== 'none') {
      const pr = E(`IFCPROPERTYSINGLEVALUE('FloorCovering',$,IFCLABEL(${S(r.finish)}),$)`);
      E(`IFCRELDEFINESBYPROPERTIES(${G()},$,$,$,(${ent}),${E(`IFCPROPERTYSET(${G()},$,'Pset_SpaceCoveringRequirements',$,(${pr}))`)})`);
    }
  }
  // items: one placement at the item's position / rotation, faces back in its local frame
  for (const it of x.items || []) {
    const s = lvOf(it.level), a = (+it.rot || 0) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), X = it.at[0], Y = it.at[1], z0 = s.elev + (+it.elev || 0);
    const loc = p => { const dx = p[0] - X, dy = p[1] - Y; return [(dx * c + dy * sn) * FT, (-dx * sn + dy * c) * FT, (p[2] - z0) * FT]; };
    const solids = [], groups = new Map();
    for (const f of it.faces || []) { const k = f.s || 0; if (!groups.has(k)) groups.set(k, { m: f.m || 0, faces: [] }); groups.get(k).faces.push(f.p); }
    const open = it.cat === 'roof';
    for (const g of groups.values()) {
      const pts = new Map(), pt = p => { const q = loc(p), k = q.map(v => (Math.abs(v) < 5e-6 ? 0 : v).toFixed(5)).join(','); if (!pts.has(k)) pts.set(k, P3(q[0], q[1], q[2])); return pts.get(k); };
      const faces = [];
      for (const f of g.faces) {
        const ids = []; for (const p of f) { const id = pt(p); if (ids[ids.length - 1] !== id) ids.push(id); }
        if (ids.length > 1 && ids[0] === ids[ids.length - 1]) ids.pop();
        if (ids.length >= 3 && new Set(ids).size === ids.length) faces.push(E(`IFCFACE((${E(`IFCFACEOUTERBOUND(${E(`IFCPOLYLOOP(${L(ids)})`)},.T.)`)}))`));
      }
      if (!faces.length) continue;
      const m = (it.mats || [])[g.m] || {};
      solids.push(styled(open || faces.length < 4 ? E(`IFCSHELLBASEDSURFACEMODEL((${E(`IFCOPENSHELL(${L(faces)})`)}))`) : E(`IFCFACETEDBREP(${E(`IFCCLOSEDSHELL(${L(faces)})`)})`), m.c || it.color, m.glass));
    }
    if (!solids.length) continue;
    const ent0 = IFC_EXP_ENT[it.cat] || 'IFCFURNITURE';
    const pt0 = ent0 === 'IFCSTAIR' ? (IFC_EXP_STAIR[it.stairType] || '.STRAIGHT_RUN_STAIR.') : IFC_EXP_PT[ent0] || '.NOTDEFINED.';
    const pl = LP(s.pl, X * FT, Y * FT, (+it.elev || 0) * FT, c, sn);
    const sh = shape([rep(body, 'Body', open ? 'SurfaceModel' : 'Brep', solids)]);
    const ent = E(`${ent0}(${G()},$,${S(it.name || it.en || it.type)},$,${S(it.en || it.type)},${pl},${sh},${S(it.type)}${ent0 === 'IFCFURNISHINGELEMENT' ? '' : ',' + pt0})`); // IfcFurnishingElement has no PredefinedType
    contained[it.level in st ? it.level : levels[0].id].push(ent);
    if (it.fp && typeof it.fp === 'object') { // Floor Planner'ın kendi ayarları: geri açarken eşya aynen kurulur (başka programlar yok sayar)
      const js = JSON.stringify(it.fp).replace(/[\u007f-\uffff]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')); // salt ASCII: STEP \X2\ kaçışı gerekmez
      const pr = E(`IFCPROPERTYSINGLEVALUE('FloorPlannerItem',$,IFCTEXT(${S(js)}),$)`);
      E(`IFCRELDEFINESBYPROPERTIES(${G()},$,$,$,(${ent}),${E(`IFCPROPERTYSET(${G()},$,'FloorPlanner',$,(${pr}))`)})`);
    }
    if (ent0 === 'IFCSTAIR' && it.risers) {
      const pr = E(`IFCPROPERTYSINGLEVALUE('NumberOfRiser',$,IFCCOUNTMEASURE(${it.risers}),$)`);
      E(`IFCRELDEFINESBYPROPERTIES(${G()},$,$,$,(${ent}),${E(`IFCPROPERTYSET(${G()},$,'Pset_StairCommon',$,(${pr}))`)})`);
    }
  }
  if (Array.isArray(x.site)) for (const z of x.site) { // arsa / dış zeminler (#150): IfcSite içinde; arsa = ayak izi eğrisi, zemin = ince katı
    const loop = Array.isArray(z.loop) ? ring(z.loop.map(p => [p[0] * FT, p[1] * FT])) : null; if (!loop) continue;
    const parcel = z.zt === 'parcel', zt = String(z.zt || 'zone'), nm = S(z.name || zt.charAt(0).toUpperCase() + zt.slice(1));
    const pl2 = LP(sitePl, 0, 0, (+z.top || 0) * FT - (parcel ? 0 : (+z.t || 0) * FT));
    const r0 = parcel ? rep(E(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('FootPrint','Model',*,*,*,*,${ctx},$,.PLAN_VIEW.,$)`), 'FootPrint', 'Curve2D', [pline(loop)])
      : rep(body, 'Body', 'SweptSolid', [styled(extrude(E(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${pline(loop)})`), 0, Math.max(0.005, (+z.t || 0.07) * FT)), z.color || '#9ca3af', false)]);
    const ge = E(`IFCGEOGRAPHICELEMENT(${G()},$,${nm},$,${S(parcel ? 'Parcel' : zt)},${pl2},${shape([r0])},$,.USERDEFINED.)`);
    E(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G()},$,$,$,(${ge}),${site})`);
  }
  if (x.terrain && Array.isArray(x.terrain.faces) && x.terrain.faces.length) { // arazi (#149): IfcSite içinde IfcGeographicElement TERRAIN, yüzey modeli
    const tps = new Map(), tpt = q => { const k = q.map(v => (+v).toFixed(4)).join(','); if (!tps.has(k)) tps.set(k, P3(q[0] * FT, q[1] * FT, q[2] * FT)); return tps.get(k); };
    const tf = []; for (const f of x.terrain.faces) { if (!Array.isArray(f) || f.length !== 3) continue; const ids = f.map(tpt); if (new Set(ids).size === 3) tf.push(E(`IFCFACE((${E(`IFCFACEOUTERBOUND(${E(`IFCPOLYLOOP(${L(ids)})`)},.T.)`)}))`)); }
    if (tf.length) {
      const sm = styled(E(`IFCSHELLBASEDSURFACEMODEL((${E(`IFCOPENSHELL(${L(tf)})`)}))`), '#7a9a5a', false);
      const te = E(`IFCGEOGRAPHICELEMENT(${G()},$,'Terrain',$,$,${LP(sitePl)},${shape([rep(body, 'Body', 'SurfaceModel', [sm])])},$,.TERRAIN.)`);
      E(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G()},$,$,$,(${te}),${site})`);
    }
  }
  for (const lv of levels) {
    const s = st[lv.id];
    if (s.spaces.length) E(`IFCRELAGGREGATES(${G()},$,$,$,${s.ent},${L(s.spaces)})`);
    if (contained[lv.id].length) E(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G()},$,$,$,${L(contained[lv.id])},${s.ent})`);
  }
  const now = (opts.date || new Date().toISOString()).slice(0, 19), fn = S((x.name || 'plan') + '.ifc');
  return ['ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [DesignTransferView]'),'2;1');",
    `FILE_NAME(${fn},'${now}',(''),(''),'Floor Planner','Floor Planner','');`, "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...out, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n');
}
/* IFC-EXPORT:END */
// DXF dışa aktarma (#157): saf DXF-EXPORT bloğu + uygulamanın geometri yardımcıları; gizli ve çıktı dışı katmanlar düşer
function downloadDxf(all = false, units = 'cm') {
  const fl = (all ? P.floors : [F()]).map(f => visFloor(f, true));
  const geo = { arc: draftArc, foot: o => furnTilted(o) ? furnCorners(o) : null, steps: o => o.k === 'stairs' ? stairSteps(o).steps.map(stepCorners) : null };
  const { text, stats: s } = dxfFromPlan(P, fl, { units, geo, catName: o => (BYID[o.type] && BYID[o.type].en) || o.name, fmtLen });
  const base = fname('dxf').replace(/\.dxf$/, ''), part = all || P.floors.length < 2 ? '' : ' - ' + String(F().name || fi + 1).replace(/[^\w\-çğıöşüÇĞİÖŞÜ ]+/g, '_');
  download(base + part + '.dxf', new Blob([text], { type: 'application/dxf' }));
  const msg = L(`DXF dosyası hazır (${units}): ${s.walls} duvar, ${s.openings} kapı / pencere, ${s.rooms} oda, ${s.furn} eşya${all ? `, ${s.floors} kat` : ''}.`, `DXF file ready (${units}): ${s.walls} walls, ${s.openings} doors / windows, ${s.rooms} rooms, ${s.furn} items${all ? `, ${s.floors} floors` : ''}.`);
  toast(msg, !all && P.floors.length > 1 ? { label: L('Tüm katlar', 'All floors'), fn: () => downloadDxf(true, units) } : undefined);
}
function downloadIfc() {
  const x = revitExport(P), txt = ifcFromExchange(x);
  download(fname('ifc'), new Blob([txt], { type: 'application/x-step' }));
  toast(L(`IFC dosyası hazır (IFC4): ${x.stats.walls} duvar, ${x.stats.openings} kapı / pencere, ${x.stats.items} eşya.`, `IFC file ready (IFC4): ${x.stats.walls} walls, ${x.stats.openings} doors / windows, ${x.stats.items} items.`));
}
/* ---------- IFC mi Revit mi? (dışa aktarma bilgisi) ----------
   ⬇ IFC ve ⬇ Revit önce iki biçimi yan yana anlatan kısa bir pencere açar (tıklanan vurgulu, her kartın kendi indirme
   düğmesi). "Bir daha gösterme" localStorage['fp_bim_skip']'e yazılır; o zaman düğmeler doğrudan indirir.
   Pencere komut satırından (bimhelp) her zaman açılabilir. Revit indirmesi, kullanıcı içe aktarma adımlarını okuduğunu
   onaylayana kadar kapalıdır (localStorage['fp_bim_rvok']); onaysız "Bir daha gösterme" Revit için pencereyi yine açar. */
function bimSkip() { try { return localStorage.getItem('fp_bim_skip') === '1'; } catch (_) { return false; } }
function bimRvOk() { try { return localStorage.getItem('fp_bim_rvok') === '1'; } catch (_) { return false; } }
function exportBim(kind, force) {
  if (!force && bimSkip() && (kind !== 'revit' || bimRvOk())) { if (kind === 'revit') downloadRevit(); else downloadIfc(); return; }
  exportBimModal(kind);
}
function exportBimModal(kind) {
  const li = a => a.map(x => `<li>${x}</li>`).join('');
  const card = (k, title, sub, why, note, btn, extra = '') => `<div class="bimcard${kind === k ? ' on' : ''}">
    <h3>${title}</h3><p class="muted bimsub">${sub}</p>
    <ul>${li(why)}</ul>${extra}
    <p class="muted bimnote">${note}</p>
    ${k === 'revit' ? `<label class="bimok"><input type="checkbox" id="bimRvOk"${bimRvOk() ? ' checked' : ''}> ${L('Revit\'e nasıl aktarılacağını okudum ve bunu yapabilirim', 'I have read how to import it into Revit and I can do that')}</label>` : ''}
    <button class="btn${kind === k ? ' primary' : ''}" data-bimdl="${k}"${k === 'revit' && !bimRvOk() ? ' disabled' : ''}>${btn}</button>
  </div>`;
  openModal(`<h2>${L('⬇ BIM dışa aktarma: IFC mi, Revit mi?', '⬇ BIM export: IFC or Revit?')} <button class="btn sm" data-close>✕</button></h2>
  <p class="muted" style="margin:0 0 12px">${L('İkisi de duvarları, kapı / pencereleri, döşemeleri, odaları, katları ve mobilyayı aktarır. Fark, dosyayı kimin ve hangi programla açacağıdır.',
    'Both carry walls, doors / windows, slabs, rooms, levels and furniture. The difference is who opens the file, and in which program.')}</p>
  <div class="bimgrid">
    ${card('ifc', L('IFC (IFC4)', 'IFC (IFC4)'), L('Açık BIM standardı · tek .ifc dosyası', 'Open BIM standard · one .ifc file'), [
      L('Neredeyse her BIM programı açar: ArchiCAD, Revit, Vectorworks, BricsCAD, Tekla ve ücretsiz IFC görüntüleyiciler.', 'Opens in almost every BIM program: ArchiCAD, Revit, Vectorworks, BricsCAD, Tekla and free IFC viewers.'),
      L('Hiçbir eklenti gerekmez; dosyayı e-postayla gönderip arşivleyebilirsiniz.', 'No add-in needed: email it, archive it, hand it to consultants.'),
      L('Bu uygulama da IFC açar, yani plana sonra geri dönebilirsiniz.', 'This app opens IFC too, so you can bring the plan back later.')
    ], L('Revit\'te IFC öğeleri genellikle tam düzenlenebilir Revit duvarları / aileleri olarak gelmez.', 'In Revit, IFC elements usually do not arrive as fully editable Revit walls / families.'),
    L('⬇ IFC indir', '⬇ Download IFC'))}
    ${card('revit', L('Revit', 'Revit'), L('.fp-revit.json + pyRevit eklentisi', '.fp-revit.json + pyRevit add-in'), [
      L('Siz ya da ekibiniz Revit\'te çalışıyorsanız: plan yerel, düzenlenebilir Revit öğeleri olarak kurulur.', 'You or your team work in Revit: the plan is built as native, editable Revit elements.'),
      L('Gerçek duvar tipleri, kapı / pencere aileleri, döşemeler, odalar ve seviyeler; eşleşen mobilya aile olarak yerleşir.', 'Real wall types, door / window families, floors, rooms and levels; matching furniture is placed as families.'),
      L('Eşleşmeyen eşyalar Revit içinde 3B şekil (DirectShape) olarak gelir.', 'Unmatched items come in as 3D shapes (DirectShape).')
    ], L('Revit\'te pyRevit ve bu projenin <a href="https://github.com/MeWeGo/floorplanner/tree/main/revit" target="_blank" rel="noopener">revit/ eklentisi</a> gerekir; başka program bu dosyayı okumaz.', 'Needs pyRevit and this project\'s <a href="https://github.com/MeWeGo/floorplanner/tree/main/revit" target="_blank" rel="noopener">revit/ add-in</a> in Revit; no other program reads this file.'),
    L('⬇ Revit dosyası indir', '⬇ Download Revit file'),
    `<div class="bimwhy"><b>${L('Neden .rvt dosyası değil?', 'Why not a .rvt file?')}</b> ${L(
      'Revit\'in kendi biçimi kapalıdır: onu yalnızca Revit yazabilir, bu yüzden hiçbir web uygulaması Revit\'te gerçek duvar olarak açılan bir dosya kaydedemez. Bu dosyayı Revit içinde çalışan ücretsiz eklenti okur ve öğeleri orada kurar.',
      'Revit\'s own format is closed: only Revit itself can write it, so no web app can save a file that opens as real Revit walls. This file is read by the free add-in running inside Revit, which builds the elements there.')}
      <ol>${li([
        L('Revit\'e <a href="https://github.com/pyrevitlabs/pyRevit" target="_blank" rel="noopener">pyRevit</a> kurun.', 'Install <a href="https://github.com/pyrevitlabs/pyRevit" target="_blank" rel="noopener">pyRevit</a> for Revit.'),
        L('Bu projenin <a href="https://github.com/MeWeGo/floorplanner/tree/main/revit" target="_blank" rel="noopener">revit/</a> klasörünü pyRevit uzantısı olarak ekleyin.', 'Add this project\'s <a href="https://github.com/MeWeGo/floorplanner/tree/main/revit" target="_blank" rel="noopener">revit/</a> folder as a pyRevit extension.'),
        L('Revit\'te <b>Floor Planner ▸ Import Plan</b> ile bu dosyayı açın.', 'In Revit, open this file with <b>Floor Planner ▸ Import Plan</b>.')
      ])}</ol>
      ${L('<b>Eklenti yok mu?</b> IFC indirip Revit\'te <b>Dosya ▸ Aç ▸ IFC</b> ile açın: öğeler doğru kategorilerle gelir, taşınıp silinebilir ama Revit\'te çizilmiş duvarlar gibi düzenlenemez.',
        '<b>No add-in?</b> Download IFC and open it in Revit with <b>File ▸ Open ▸ IFC</b>: elements arrive with the right categories and can be moved or deleted, but not edited like walls drawn in Revit.')}</div>`)}
  </div>
  <p class="bimtip">${L('Emin değilseniz <b>IFC</b> seçin: en çok programın açabildiği biçim budur.', 'Not sure? Choose <b>IFC</b>: it is the format the most programs can open.')}</p>
  <label class="muted bimskip"><input type="checkbox" id="bimSkip"${bimSkip() ? ' checked' : ''}> ${L('Bir daha gösterme, düğmeler doğrudan indirsin (komut satırında “IFC mi Revit mi” ile yine açılır)', 'Don\'t show this again, let the buttons download directly (reopen it from the command line: “IFC or Revit”)')}</label>`, 'bim');
  $('#bimSkip').onchange = e => { try { localStorage.setItem('fp_bim_skip', e.target.checked ? '1' : '0'); } catch (_) {} };
  $('#bimRvOk').onchange = e => {
    try { localStorage.setItem('fp_bim_rvok', e.target.checked ? '1' : '0'); } catch (_) {}
    document.querySelector('[data-bimdl="revit"]').disabled = !e.target.checked;
  };
  for (const b of document.querySelectorAll('[data-bimdl]')) b.onclick = () => { closeModal(); if (b.dataset.bimdl === 'revit') downloadRevit(); else downloadIfc(); };
}
// Projelerim kartları: her grup ayrı bölüm (ada göre), grupsuzlar en sonda; Drive bağlıysa kartta eşitleme seçimi
function projCardsHtml(list, loc) {
  const showSync = gdCfg().on && gdUsable();
  const card = idx => {
    const it = list[idx];
    const pr = it.project, dt = it.updatedAt ? new Date(it.updatedAt).toLocaleString(loc, { dateStyle: 'short', timeStyle: 'short' }) : '';
    const area = (pr.floors || []).reduce((s, fl) => s + (fl.rooms || []).reduce((a, r) => a + polyArea(r.pts), 0), 0);
    return `<div class="card" style="cursor:default">
      <div data-open="${idx}" style="cursor:pointer" title="${L('Açmak için tıkla', 'Click to open')}">${projectThumbSvg(pr)}</div>
      <b>${esc(it.name)}</b>
      <div class="muted" style="font-size:11px;margin-bottom:6px">${pr.floors.length} ${L('kat', 'floor(s)')} • ${fmtArea(area)}${dt ? ' • ' + dt : ''}</div>
      <div class="row" style="margin:0">
        <button class="btn sm primary" data-open="${idx}">${L('Aç', 'Open')}</button>
        <button class="btn sm" data-dl="${idx}" title="${L('JSON olarak indir', 'Download as JSON')}">⬇ JSON</button>
        <button class="btn sm" data-grp="${idx}" title="${L('Grubu değiştir', 'Change group')}">🏷 ${projGroup(pr) ? esc(projGroup(pr)) : L('Grup', 'Group')}</button>
        ${showSync && pr.id ? `<button class="btn sm" data-gdp="${idx}" title="${L('Bu projeyi Google Drive ile eşitle ya da eşitleme', 'Sync this project with Google Drive or not')}">${gdWanted(pr.id) ? '☁ ' + L('Eşitlenir', 'Synced') : '⛔ ' + L('Eşitlenmez', 'Not synced')}</button>` : ''}
        <button class="btn sm" data-rm="${idx}" style="color:var(--danger)">🗑 ${L('Sil', 'Delete')}</button>
      </div>
    </div>`;
  };
  const by = new Map(); list.forEach((it, k) => { const g = projGroup(it.project); if (!by.has(g)) by.set(g, []); by.get(g).push(k); });
  const names = [...by.keys()].filter(Boolean).sort((x, y) => x.localeCompare(y));
  if (!names.length) return `<div class="cards">${list.map((_, k) => card(k)).join('')}</div>`;
  const sect = (g, label, col) => `<h4 class="pgrp-h" style="--gc:${col}">${label} <span class="muted" style="font-weight:400">(${by.get(g).length})</span></h4><div class="cards">${by.get(g).map(card).join('')}</div>`;
  return names.map(g => sect(g, esc(g), groupColor(g))).join('') + (by.has('') ? sect('', L('Grupsuz', 'No group'), 'var(--muted)') : '');
}
async function projectsModal() {
  const title = `📁 ${L('Projelerim', 'My Projects')}`;
  // pencere hemen açılır (iskelet kartlarla); kayıtlar okunup küçük resimler çizilince dolar. Zaten açıksa eski içerik kalır.
  if (ui.modal !== 'projects') { openModal(`<h2>${title} <button class="btn sm" data-close>✕</button></h2>${skelHtml('card', 3)}`, 'projects'); await afterPaint(); }
  if (ui.modal !== 'projects') return;
  let list = [];
  try { list = await dbGetAll('projects'); list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); } catch (e) { }
  if (ui.modal !== 'projects') return; // beklerken kapatıldı
  const loc = isEN() ? 'en-US' : 'tr-TR';
  openModal(`<h2>${title} <span class="muted" style="font-size:12px;font-weight:400">(IndexedDB + JSON)</span> <button class="btn sm" data-close>✕</button></h2>
  <div class="row">
    <button class="btn primary" id="mSave">💾 ${L('Aktif projeyi kaydet', 'Save active project')} (“${esc(P.name)}”)</button>
    <button class="btn" id="mJson">⬇ ${L('JSON indir', 'Download JSON')}</button>
    <button class="btn" id="mOpenF">📂 ${L('Dosya aç (JSON / IFC / DXF)', 'Open file (JSON / IFC / DXF)')}</button>
    <button class="btn" id="mSync">☁ ${L('Eşitle ve paylaş…', 'Sync & share…')}</button>
  </div>
  <h4 class="muted" style="margin:12px 0 8px">${L('Tarayıcıda kayıtlı projeler', 'Projects saved in browser')} (${list.length})</h4>
  ${list.length ? projCardsHtml(list, loc) : `<p class="muted">${L('Henüz kayıtlı proje yok. Üstteki <b>💾 Kaydet</b> düğmesiyle projelerinizi buraya ekleyebilirsiniz.', 'No saved projects yet. Use the <b>💾 Save</b> button in the top bar to save projects here.')}</p>`}`, 'projects');
  $('#mSave').onclick = async () => { await saveBrowser(); projectsModal(); };
  $('#mJson').onclick = () => downloadJson(P);
  $('#mOpenF').onclick = () => $('#fileOpen').click();
  $('#mSync').onclick = syncModal;
  $('#modal').querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
    const it = list[+b.dataset.open];
    if (it) withBusy(L('Proje açılıyor…', 'Opening the project…'), () => {
      newTabSlot(); loadProject(freshIdIfTaken(JSON.parse(JSON.stringify(it.project))), isEN() ? `Opened “${it.name}”` : `“${it.name}” açıldı`); closeModal();
    }).catch(er => toast(L('Proje açılamadı: ', 'Could not open project: ') + er.message));
  });
  $('#modal').querySelectorAll('[data-dl]').forEach(b => b.onclick = () => {
    const it = list[+b.dataset.dl];
    if (it) { const n = (it.name || 'plan').replace(/[^\w\-çğıöşüÇĞİÖŞÜ ]+/g, '_') + '.json'; download(n, new Blob([JSON.stringify(it.project, null, 2)], { type: 'application/json' })); }
  });
  $('#modal').querySelectorAll('[data-grp]').forEach(b => b.onclick = async () => {
    const it = list[+b.dataset.grp]; if (!it) return;
    const known = knownGroups(), cur = projGroup(it.project);
    const v = await askText(L('Proje grubu', 'Project group'), cur, { msg: L(`“${it.name}” hangi grupta olsun? — boş bırakın: grupsuz`, `Which group should “${it.name}” be in? — leave empty for no group`), list: known });
    if (v == null) return;
    const g = cleanGroup(v); if (g) { it.project.group = g; rememberGroup(g); } else delete it.project.group;
    await dbPut('projects', it);
    if (P && it.project.id === P.id) setProjGroup(g); // açık proje de aynı gruba geçer
    projectsModal();
  });
  $('#modal').querySelectorAll('[data-gdp]').forEach(b => b.onclick = () => {
    const it = list[+b.dataset.gdp], id = it && it.project.id; if (!id) return;
    const on = !gdWanted(id); gdPick(id, on);
    if (on && P && id === P.id && gd.token) gdSyncSoon(300);
    projectsModal();
  });
  $('#modal').querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    const it = list[+b.dataset.rm];
    if (it && (await askConfirm(L(`“${it.name}” silinsin mi?`, `Delete “${it.name}”?`), { ok: L('Sil', 'Delete'), danger: true })) === true) { await dbDel('projects', it.name); projectsModal(); }
  });
}

/* ---------- Proje eşitleme: başka cihaza gönder (link / QR) + Google Drive + pencereler arası ----------
   Sunucu yok. Üç yol, hepsi ☁ Eşitle penceresinde (syncModal):
   • Başka cihaza gönder: plan sıkıştırılıp linkin #fp= kısmına konur (shareLink); kısa linkler QR kodu olarak
     da gösterilir (QR-ENCODE bloğu). Link açılınca openShareHash() planı yeni sekmede açar. Doku görselleri linke girmez.
   • Google Drive: kullanıcının kendi Drive'ındaki "Floor Planner" klasörüne her proje bir JSON dosyası
     (appProperties.fpId = P.id), her doku ayrı bir dosya (appProperties.fpTex) olarak yazılır. Yalnızca drive.file
     izni istenir (uygulamanın oluşturduğu dosyalar). Etkin sekmenin projesi her otomatik kayıttan sonra eşitlenir;
     çakışma (iki cihazda da değişmiş) kullanıcıya sorulur. Drive linki (#fpd=<dosya>) aynı hesaptaki başka cihazda açar.
   • Aynı tarayıcıdaki pencereler: BroadcastChannel ile kaydedilen proje diğer pencerelere gider; aynı projeyi
     açık tutan pencere onu alır (geri al ile eski hâline dönülür), böylece iki pencere birbirinin kaydını ezmez. */
/* QR-ENCODE:BEGIN — pure QR Code encoder (byte mode, ECC L / M, versions 1–40), no DOM.
   qrEncode(text, ecl = 'M') → { size, mods: Uint8Array(size*size) (1 = dark) } or null if too long.
   qrSvg(text, ecl) → an SVG string (4-module quiet zone), or '' when it does not fit. */
const QR_ECC = {
  L: [[-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25], 1],
  M: [[-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
      [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49], 0],
};
function qrRawModules(v) {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
  return r;
}
function qrMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function qrDivisor(deg) {
  const r = new Array(deg).fill(0); r[deg - 1] = 1; let root = 1;
  for (let i = 0; i < deg; i++) {
    for (let j = 0; j < deg; j++) { r[j] = qrMul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; }
    root = qrMul(root, 2);
  }
  return r;
}
function qrRemainder(data, div) {
  const r = div.map(() => 0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= qrMul(c, f); }); }
  return r;
}
function qrAlign(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, size = v * 4 + 17;
  const step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
  const r = [6];
  for (let p = size - 7; r.length < n; p -= step) r.splice(1, 0, p);
  return r;
}
function qrEncode(text, ecl = 'M') {
  const bytes = Array.from(new TextEncoder().encode(String(text)));
  const T = QR_ECC[ecl] || QR_ECC.M;
  let v = 1, cap = 0;
  for (; v <= 40; v++) {
    cap = Math.floor(qrRawModules(v) / 8) - T[0][v] * T[1][v];
    if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) break;
  }
  if (v > 40) return null;
  // data bits
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, cap * 8 - bits.length));
  put(0, (8 - bits.length % 8) % 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; data.push(b); }
  for (let p = 0xec; data.length < cap; p ^= 0xec ^ 0x11) data.push(p);
  // error correction + interleave
  const nb = T[1][v], el = T[0][v], raw = Math.floor(qrRawModules(v) / 8);
  const nShort = nb - raw % nb, shortLen = Math.floor(raw / nb), div = qrDivisor(el);
  const blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const dat = data.slice(k, k + shortLen - el + (i < nShort ? 0 : 1)); k += dat.length;
    const ecc = qrRemainder(dat, div);
    if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const cw = [];
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((b, j) => { if (i !== shortLen - el || j >= nShort) cw.push(b[i]); });
  }
  // function patterns
  const size = v * 4 + 17, M = new Uint8Array(size * size), F = new Uint8Array(size * size);
  const set = (x, y, d) => { M[y * size + x] = d ? 1 : 0; F[y * size + x] = 1; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  [[3, 3], [size - 4, 3], [3, size - 4]].forEach(([x, y]) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy)), xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4);
    }
  });
  const al = qrAlign(v), last = al.length - 1;
  al.forEach((ax, i) => al.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const fmt = mask => {
    const d = (T[2] << 3) | mask; let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412, g = i => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, g(i));
    set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, g(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, g(i));
    set(8, size - 8, true);
  };
  fmt(0);
  if (v >= 7) {
    let r = v;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (v << 12) | r;
    for (let i = 0; i < 18; i++) {
      const bit = ((b >>> i) & 1) === 1, a = size - 11 + i % 3, c = Math.floor(i / 3);
      set(a, c, bit); set(c, a, bit);
    }
  }
  // codewords (zig-zag)
  let bi = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!F[y * size + x] && bi < cw.length * 8) { M[y * size + x] = (cw[bi >>> 3] >>> (7 - (bi & 7))) & 1; bi++; }
    }
  }
  // mask: pick the lowest (simplified) penalty
  const inv = (m, x, y) => [
    (x + y) % 2 === 0, y % 2 === 0, x % 3 === 0, (x + y) % 3 === 0,
    (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x * y) % 2 + (x * y) % 3 === 0,
    ((x * y) % 2 + (x * y) % 3) % 2 === 0, ((x + y) % 2 + (x * y) % 3) % 2 === 0][m];
  const applyMask = m => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!F[y * size + x] && inv(m, x, y)) M[y * size + x] ^= 1; };
  const penalty = () => {
    let p = 0, dark = 0;
    for (let a = 0; a < 2; a++) for (let i = 0; i < size; i++) {
      let run = 0, prev = -1;
      for (let j = 0; j < size; j++) {
        const c = a ? M[j * size + i] : M[i * size + j];
        if (c === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else { run = 1; prev = c; }
      }
    }
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const c = M[y * size + x];
      if (c === M[y * size + x + 1] && c === M[(y + 1) * size + x] && c === M[(y + 1) * size + x + 1]) p += 3;
    }
    for (let i = 0; i < M.length; i++) dark += M[i];
    return p + Math.floor(Math.abs(dark * 20 - M.length * 10) / M.length) * 10;
  };
  let best = 0, bestP = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(m); fmt(m);
    const p = penalty();
    if (p < bestP) { bestP = p; best = m; }
    applyMask(m);
  }
  applyMask(best); fmt(best);
  return { size, mods: M, version: v };
}
function qrSvg(text, ecl = 'M', px = 6) {
  const q = qrEncode(text, ecl);
  if (!q) return '';
  const n = q.size + 8;
  let d = '';
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.mods[y * q.size + x]) d += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" width="' + n * px + '" height="' + n * px +
    '" shape-rendering="crispEdges"><rect width="' + n + '" height="' + n + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}
/* QR-ENCODE:END */
const APP_URL = /^https?:$/.test(location.protocol) ? location.origin + location.pathname : 'https://mewego.github.io/floorplanner/';
const SHARE_QR_MAX = 1600; // karakter: daha uzun bir linkin QR kodu ekrandan güvenle okunmaz
function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  const b = atob(s), a = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
  return a;
}
const streamBytes = async (bytes, ts) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ts)).arrayBuffer());
// plan → "1.<deflate-raw, base64url>" ("0.<base64url>" = sıkıştırılmamış, CompressionStream olmayan tarayıcılar)
async function shareEncode(p) {
  const raw = new TextEncoder().encode(JSON.stringify(p));
  if (typeof CompressionStream === 'function') { try { return '1.' + b64url(await streamBytes(raw, new CompressionStream('deflate-raw'))); } catch (e) { } }
  return '0.' + b64url(raw);
}
async function shareDecode(s) {
  const m = /^([01])\.([\w-]+)$/.exec(String(s || '').trim());
  if (!m) throw new Error(L('geçersiz link', 'invalid link'));
  let b = unb64url(m[2]);
  if (m[1] === '1') {
    if (typeof DecompressionStream !== 'function') throw new Error(L('bu tarayıcı sıkıştırılmış linki açamıyor', 'this browser cannot open compressed links'));
    b = await streamBytes(b, new DecompressionStream('deflate-raw'));
  }
  const o = sanitizePlan(JSON.parse(new TextDecoder().decode(b)));
  if (!o || !Array.isArray(o.floors)) throw new Error(L('geçersiz plan', 'invalid plan'));
  return o;
}
const shareLink = async (p = P) => { const c = JSON.parse(JSON.stringify(p)); if (c.bg) c.bg = bgInline(c.bg); return APP_URL + '#fp=' + await shareEncode(c); };
const driveLink = fileId => APP_URL + '#fpd=' + fileId;
// aynı projeyi (P.id) taşıyan sekme: etkin olan önce
function tabIndexOf(id) {
  if (!id) return -1;
  if (P && P.id === id) return tabIdx;
  return tabs.findIndex((t, i) => i !== tabIdx && t.P && t.P.id === id);
}
// başka yerden gelen sürümü etkin sekmeye koyar; geri al önceki hâle döndürür. Değişiklik yoksa false.
function adoptActive(o) {
  absorbTextures(o);
  const s = JSON.stringify(normalizeProject(o));
  if (s === JSON.stringify(P)) return false;
  const prev = hist[hi];
  hist = hist.slice(0, hi + 1); hist.push(s); if (hist.length > 150) hist.shift(); hi = hist.length - 1;
  histNote(s, L('Başka yerden güncellendi', 'Updated from elsewhere'), prev);
  restore(s); ensureTextures(P); syncTab(); autosave(); updateUndo();
  return true;
}
// bir eylemin ortasında (sürükleme, çizim, mobilya stüdyosu) plan dışarıdan değiştirilmez
const syncIdle = () => !(ui.drag || ui.draw || ui.polyPts || ui.dimStart || ui.pen || ui.dr || ui.modal === 'parts' || ui.modal === 'tex');
// Aynı proje (P.id) zaten açıksa link onu ezmez (link eski olabilir): aynıysa o sekmeye geçilir, farklıysa kopya olarak açılır
function openSharedPlan(o, msg) {
  if (ui.modal === 'templates') closeModal(); // ilk ziyaret: şablon seçici linkin önünde açık kalmasın
  const i = tabIndexOf(o.id);
  if (i >= 0) {
    if (i !== tabIdx) switchTab(i);
    if (JSON.stringify(normalizeProject(JSON.parse(JSON.stringify(o)))) === JSON.stringify(P)) { toast(msg); return; }
    o.id = pid(); o.name = (o.name || L('Proje', 'Project')) + L(' (link)', ' (link)');
    msg = L('Bu proje zaten açık — linkteki sürüm ayrı bir kopya olarak açıldı', 'This project is already open — the version in the link opened as a separate copy');
  }
  newTabSlot(); loadProject(o, msg);
}
// dosyadan / Projelerim'den açılan bir proje, açık ya da Drive ile eşitlenen bir projenin kimliğini taşıyorsa
// yeni kimlik alır: eski bir kopya eşitlenen projenin üstüne yazılmasın
function freshIdIfTaken(o) {
  if (o && typeof o.id === 'string' && (tabIndexOf(o.id) >= 0 || gdState()[o.id])) o.id = pid();
  return o;
}
// #fp=… (plan linkte), #fpd=… (Drive dosyası) ya da #room=… (canlı oturum) ile açılış; adres çubuğu temizlenir ki yenileme yeniden açmasın
async function openShareHash() {
  const rm = /^#room=([A-Za-z0-9_-]{6,64})(?:&v=([A-Za-z0-9_-]{4,64}))?(?:&k=([A-Za-z0-9_-]{8,64}))?$/.exec(location.hash || '');
  if (rm) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
    if (typeof collabJoin === 'function') collabJoin(rm[1], { viewToken: rm[2] || '', editKey: rm[3] || '' });
    return;
  }
  const m = /^#(fp|fpd)=(.+)$/.exec(location.hash || '');
  if (!m) return;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
  if (m[1] === 'fp') {
    try { openSharedPlan(await shareDecode(m[2]), L('Paylaşılan proje açıldı', 'Shared project opened')); }
    catch (e) { toast(L('Link açılamadı: ', 'Could not open the link: ') + e.message); }
  } else if (/^[\w-]{10,200}$/.test(m[2])) {
    if (gd.token) gdOpenFile(m[2]); else { gd.pendingOpen = m[2]; syncModal(); }
  }
}
window.addEventListener('hashchange', openShareHash);

/* --- pencereler arası (BroadcastChannel) --- */
const WIN_ID = uid() + uid();
let bc = null;
function bcInit() {
  if (bc || typeof BroadcastChannel !== 'function') return;
  try { bc = new BroadcastChannel('fp-projects'); } catch (e) { return; }
  bc.onmessage = e => {
    const d = e.data;
    if (!d || d.t !== 'proj' || d.win === WIN_ID || typeof d.s !== 'string' || !d.id) return;
    if (saveTimer) return; // bu pencerede kaydedilmeyi bekleyen değişiklik var: onunki de birazdan gelir, son düzenleme kazanır
    let o; try { o = JSON.parse(d.s); } catch (er) { return; }
    if (P && P.id === d.id) {
      if (!syncIdle()) return; // çizim / sürükleme ortasında plan değişmesin
      bcLast = d.s;
      if (adoptActive(o)) toast(L('Bu proje başka bir pencerede değişti — güncellendi (geri al: Ctrl+Z)', 'This project changed in another window — updated (undo: Ctrl+Z)'));
      return;
    }
    tabs.forEach((t, i) => {
      if (i === tabIdx || !t.P || t.P.id !== d.id || JSON.stringify(t.P) === d.s) return;
      t.P = normalizeProject(o); t.hist = (t.hist || []).slice(0, (t.hi ?? 0) + 1).concat(d.s); t.hi = t.hist.length - 1;
    });
  };
}
let bcLast = ''; // son gönderilen / alınan plan: değişmeyen plan (sekme geçişi, aynı kayıt) yeniden gönderilmez
function bcPost() {
  if (!bc || !P || !P.id) return;
  const s = JSON.stringify(P);
  if (s === bcLast) return;
  bcLast = s;
  try { bc.postMessage({ t: 'proj', win: WIN_ID, id: P.id, s }); } catch (e) { }
}
// autosave() başarılı olunca çağrılır
function syncNoteSave() { bcPost(); if (!gdEvery()) gdSyncSoon(); } // zamanlayıcı kipinde Drive'a yükleme zamanlayıcıyla

/* --- Google Drive --- */
// Google Cloud Console → OAuth istemci kimliği (Web uygulaması, yetkili JavaScript kaynağı: https://mewego.github.io).
// Boşsa ☁ Eşitle penceresinin "Gelişmiş" bölümünden bir kimlik girilebilir (çatallar / kendi sunucusu için).
const GDRIVE_CLIENT_ID = '995148037458-0su6gsdurmfjs1l0u1kpqgp0tu3rsddd.apps.googleusercontent.com';
const GD_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GD_API = 'https://www.googleapis.com/drive/v3', GD_UP = 'https://www.googleapis.com/upload/drive/v3';
const GD_FOLDER = 'Floor Planner';
const gd = { token: null, exp: 0, busy: false, again: false, status: 'off', err: '', last: 0, folder: null, client: null, timer: null, pendingOpen: null, texDone: new Set(), conflict: null, list: null };
const lsJson = k => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (e) { return {}; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
const gdCfg = () => lsJson('fp_gdrive');            // { on, user, cid }
const gdSetCfg = c => lsSet('fp_gdrive', c);
const gdClientId = () => String(gdCfg().cid || GDRIVE_CLIENT_ID || '').trim();
const gdWeb = () => /^https?:$/.test(location.protocol);
const gdUsable = () => gdWeb() && !!gdClientId();

/* Drive'a ne sıklıkla kaydedilsin: gdCfg().every yok = her değişiklikten sonra (3 sn) + dakikada bir yoklama; every = kullanıcının
   seçtiği aralık (saniye; everyU = gösterilen birim s / m / h). Zamanlayıcı kipinde değişiklik sonrası, yoklama ve sekmeye dönüş
   eşitlemeyi tetiklemez; 💾 Kaydet ve ⟳ Şimdi eşitle hemen eşitler. */
const GD_EVERY_MIN = 10, GD_EVERY_MAX = 7 * 86400; // saniye: en az 10 sn, en çok 7 gün
const GD_UNITS = { s: 1, m: 60, h: 3600 };
function gdEvery() { const n = Math.round(+gdCfg().every); return Number.isFinite(n) && n > 0 ? clamp(n, GD_EVERY_MIN, GD_EVERY_MAX) : 0; }
function gdEveryUnit(sec) { const u = gdCfg().everyU; return GD_UNITS[u] ? u : sec % 3600 === 0 ? 'h' : sec % 60 === 0 ? 'm' : 's'; }
// süre metni: 45 sn, 10 dk, 2 sa 30 dk
function gdFmtDur(sec) {
  sec = Math.max(1, Math.round(sec));
  if (sec < 60) return sec + L(' sn', ' s');
  if (sec < 3600) return Math.round(sec / 60) + L(' dk', ' min');
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h + L(' sa', ' h') + (m ? ' ' + m + L(' dk', ' min') : '');
}
/* 5 saniyelik zamanlayıcı: bu tikte otomatik eşitleme yapılsın mı. every = 0 → görünür sekmede dakikada bir yoklama;
   every > 0 → son eşitlemeden every saniye sonra (arka plandaki sekme de kaydeder). Başarısız bir denemeden sonra
   en geç dakikada bir yeniden dener (tryAt = son otomatik deneme). */
function gdAutoDue(now, every, last, tryAt, hidden) {
  if (!every && hidden) return false;
  const period = (every || 60) * 1000;
  return now - last >= period && now - tryAt >= Math.min(period, 60000);
}
/* Hangi projeler Drive ile eşitlensin (bu cihazda): fp_gdrive_pick = { [P.id]: 1 | 0 } projeye özel seçim; seçim yoksa
   gdCfg().pick: yok = otomatik (eski davranış), 'chosen' = yalnız seçtiklerim. Drive'dan açılan ya da Drive linki yapılan proje seçilir. */
const gdPicks = () => lsJson('fp_gdrive_pick');
function gdWanted(id) { if (!id) return false; const m = gdPicks(); return Object.prototype.hasOwnProperty.call(m, id) ? !!m[id] : gdCfg().pick !== 'chosen'; }
function gdPick(id, on) { if (!id) return; const m = gdPicks(); m[id] = on ? 1 : 0; lsSet('fp_gdrive_pick', m); }
const gdState = () => lsJson('fp_gdrive_state');    // { [P.id]: { f: dosya id, v: Drive sürümü, h: son eşitlenen içeriğin özeti } }
function gdSetState(id, v) { const s = gdState(); if (v) s[id] = v; else delete s[id]; lsSet('fp_gdrive_state', s); }
// FNV-1a + uzunluk: "son eşitlenen içerik bu mu?" sorusu için yeterli
function strHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + s.length;
}
const gdName = p => String(p.name || 'plan').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 100) + '.fp.json';
const gdQ = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
let gisProm = null;
const gisReady = () => !!(window.google && google.accounts && google.accounts.oauth2);
function gdLoadGis() {
  if (gisReady()) return Promise.resolve();
  if (!gisProm) gisProm = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res();
    s.onerror = () => { gisProm = null; s.remove(); rej(new Error(L('Google oturum açma yüklenemedi (internet bağlantısı?)', 'Could not load Google sign-in (internet connection?)'))); };
    document.head.appendChild(s);
  });
  return gisProm;
}
// Açılır pencere tıklamanın içinde açılmalı: betik henüz yoksa önce yüklenir, kullanıcı bir kez daha tıklar
function gdConnect() {
  if (!gdUsable()) { syncModal(); return; }
  if (!gisReady()) { gd.status = 'busy'; gdUI(); gdLoadGis().then(() => { gd.status = gdCfg().on ? 'auth' : 'off'; gdUI(); toast(L('Google hazır — bağlanmak için bir kez daha tıklayın', 'Google is ready — click once more to connect')); }, e => { gd.status = 'off'; gd.err = e.message; gdUI(); }); return; }
  const cid = gdClientId();
  if (!gd.client || gd.client._cid !== cid) {
    gd.client = google.accounts.oauth2.initTokenClient({
      client_id: cid, scope: GD_SCOPE, callback: gdOnToken,
      error_callback: e => { gd.status = gd.token ? 'on' : (gdCfg().on ? 'auth' : 'off'); gd.err = e && e.type === 'popup_closed' ? '' : ((e && (e.message || e.type)) || ''); gdUI(); },
    });
    gd.client._cid = cid;
  }
  const c = gdCfg(), o = { prompt: c.on ? '' : 'consent' };
  if (c.user) o.login_hint = c.user;
  gd.client.requestAccessToken(o);
}
async function gdOnToken(r) {
  if (!r || r.error || !r.access_token) { gd.status = gdCfg().on ? 'auth' : 'off'; gd.err = (r && (r.error_description || r.error)) || ''; gdUI(); return; }
  if (google.accounts.oauth2.hasGrantedAllScopes && !google.accounts.oauth2.hasGrantedAllScopes(r, GD_SCOPE)) {
    gd.status = 'off'; gd.err = L('Drive izni verilmedi — izin ekranında Drive kutusunu işaretleyin.', 'Drive access was not granted — tick the Drive box on the consent screen.'); gdUI(); return;
  }
  gd.texDone.clear(); gd.folder = null; // başka bir hesap olabilir
  gd.token = r.access_token; gd.exp = Date.now() + Math.max(60, (+r.expires_in || 3600) - 120) * 1000; gd.err = '';
  try { sessionStorage.setItem('fp_gd_tok', JSON.stringify({ t: gd.token, exp: gd.exp })); } catch (e) { }
  const c = gdCfg(); c.on = true; gdSetCfg(c);
  gd.status = 'on'; gdUI();
  try { const a = await (await gdFetch(`${GD_API}/about?fields=user(emailAddress,displayName)`)).json(); c.user = (a.user && a.user.emailAddress) || ''; gdSetCfg(c); } catch (e) { }
  if (gd.pendingOpen) { const f = gd.pendingOpen; gd.pendingOpen = null; await gdOpenFile(f); }
  gd.list = null; gdUI(); gdSync(false);
}
function gdExpired() {
  gd.token = null; gd.exp = 0;
  try { sessionStorage.removeItem('fp_gd_tok'); } catch (e) { }
  gd.status = gdCfg().on ? 'auth' : 'off'; gdUI();
}
function gdDisconnect() {
  try { if (gd.token && gisReady()) google.accounts.oauth2.revoke(gd.token, () => { }); } catch (e) { }
  const c = gdCfg(); c.on = false; delete c.user; gdSetCfg(c);
  gd.conflict = null; gd.list = null; gd.folder = null; gd.texDone.clear(); gdExpired();
  toast(L('Google Drive bağlantısı kesildi. Drive’daki dosyalar duruyor.', 'Disconnected from Google Drive. Your files stay in Drive.'));
}
async function gdFetch(url, opt = {}) {
  if (!gd.token || Date.now() > gd.exp) { gdExpired(); throw new Error('auth'); }
  const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + gd.token } });
  if (r.status === 401) { gdExpired(); throw new Error('auth'); }
  if (!r.ok) {
    let m = 'HTTP ' + r.status;
    try { const j = await r.json(); m = (j.error && j.error.message) || m; } catch (e) { }
    const er = new Error(m); er.status = r.status; throw er;
  }
  return r;
}
async function gdList(q, fields) {
  const out = []; let tok = '';
  do {
    const r = await (await gdFetch(`${GD_API}/files?q=${encodeURIComponent(q + ' and trashed=false')}&fields=${encodeURIComponent('nextPageToken,' + fields)}&pageSize=200&spaces=drive${tok ? '&pageToken=' + encodeURIComponent(tok) : ''}`)).json();
    out.push(...(r.files || [])); tok = r.nextPageToken || '';
  } while (tok);
  return out;
}
async function gdFolder() {
  if (gd.folder) return gd.folder;
  const f = await gdList(`mimeType='application/vnd.google-apps.folder' and name='${gdQ(GD_FOLDER)}'`, 'files(id)');
  if (f.length) return (gd.folder = f[0].id);
  const r = await (await gdFetch(`${GD_API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: GD_FOLDER, mimeType: 'application/vnd.google-apps.folder' }) })).json();
  return (gd.folder = r.id);
}
// id null = yeni dosya; çok parçalı yükleme (üst veri + içerik) tek istekte
async function gdUpload(id, meta, blob) {
  const b = 'fp' + uid() + uid();
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${b}--`]);
  return (await gdFetch(`${GD_UP}/files${id ? '/' + id : ''}?uploadType=multipart&fields=id,version`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body })).json();
}
const gdTexFile = async id => (await gdList(`appProperties has { key='fpTex' and value='${gdQ(id)}' }`, 'files(id)'))[0];
async function gdPushTex(p) {
  for (const id of texRefIds(p)) { // özel dokular + arka plan görseli (#187)
    if (gd.texDone.has(id)) continue;
    const e = TEX.get(id); if (!e || !e.data) continue;
    if (!(await gdTexFile(id))) await gdUpload(null, { name: 'texture-' + id, parents: [await gdFolder()], appProperties: { fpTex: id } }, dataUrlBlob(e.data));
    gd.texDone.add(id);
  }
}
async function gdPullTex(p) {
  for (const id of texRefIds(p)) {
    const t = { id };
    if (TEX.has(t.id)) continue;
    try { const r = await dbGet('textures', t.id); if (r && r.data) { cacheTex(t.id, r.data); continue; } } catch (e) { }
    const f = await gdTexFile(t.id); if (!f) continue;
    const blob = await (await gdFetch(`${GD_API}/files/${f.id}?alt=media`)).blob();
    const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
    if (typeof data === 'string' && data.startsWith('data:image/')) { cacheTex(t.id, data); dbPut('textures', { id: t.id, data }).catch(() => { }); gd.texDone.add(t.id); }
  }
}
function gdSyncSoon(ms = 3000) {
  clearTimeout(gd.timer);
  if (gd.token) gd.timer = setTimeout(() => gdSync(false), ms);
}
// Etkin sekmenin projesini Drive ile eşitler: yalnız burada değiştiyse yükler, yalnız orada değiştiyse alır, ikisinde de değiştiyse sorar
async function gdSync(manual) {
  if (!gd.token) { if (manual) gdConnect(); return; }
  if (gd.busy) { gd.again = true; return; }
  if (gd.conflict || !P) { gdUI(); return; }
  if (!gdWanted(P.id)) { if (manual) toast(L('Bu proje Drive ile eşitlenmiyor — ☁ Eşitle penceresinde “Bu projeyi eşitle”yi açın', 'This project is not synced with Drive — turn on “Sync this project” in the ☁ dialog')); gdUI(); return; }
  if (!syncIdle()) { gdSyncSoon(2000); return; }
  gd.busy = true; gd.status = 'busy'; gdUI();
  try {
    await gdSyncOnce(manual);
    gd.status = gd.conflict ? 'conflict' : 'on'; gd.err = ''; gd.last = Date.now();
  } catch (e) {
    if (e.message !== 'auth') { gd.status = 'err'; gd.err = e.message; if (manual) toast(L('Drive eşitlemesi başarısız: ', 'Drive sync failed: ') + e.message); }
  } finally {
    gd.busy = false; gdUI();
    if (gd.again) { gd.again = false; gdSyncSoon(1500); }
  }
}
async function gdSyncOnce(manual, retry) {
  const s = JSON.stringify(P), p = JSON.parse(s), h = strHash(s);
  let st = gdState()[p.id];
  if (!st) {
    const found = await gdList(`appProperties has { key='fpId' and value='${gdQ(p.id)}' }`, 'files(id)');
    if (found.length) st = { f: found[0].id, v: '', h: '' };          // bu proje Drive'da var, bu cihaz henüz eşitlemedi
    else {
      if (isPristine(p)) return;                                     // boş planlar Drive'ı doldurmasın
      await gdPushTex(p);
      const r = await gdUpload(null, { name: gdName(p), parents: [await gdFolder()], mimeType: 'application/json', appProperties: { fp: '1', fpId: p.id } }, new Blob([s], { type: 'application/json' }));
      gdSetState(p.id, { f: r.id, v: String(r.version), h });
      if (manual) toast(L('Proje Google Drive’a kaydedildi', 'Project saved to Google Drive'));
      return;
    }
  }
  let meta = null;
  try { meta = await (await gdFetch(`${GD_API}/files/${st.f}?fields=id,version,trashed`)).json(); }
  catch (e) { if (e.status !== 404) throw e; }
  if (!meta || meta.trashed) { gdSetState(p.id, null); if (!retry) await gdSyncOnce(manual, true); return; } // Drive'da silinmiş: yeniden oluştur
  const remoteChanged = String(meta.version) !== st.v, localChanged = h !== st.h;
  if (!remoteChanged && !localChanged) { if (manual) toast(L('Drive ile eşit ✓', 'In sync with Drive ✓')); return; }
  if (!remoteChanged) {
    await gdPushTex(p);
    const r = await gdUpload(st.f, { name: gdName(p) }, new Blob([s], { type: 'application/json' }));
    gdSetState(p.id, { f: st.f, v: String(r.version), h });
    return;
  }
  const rs = await (await gdFetch(`${GD_API}/files/${st.f}?alt=media`)).text();
  const rh = strHash(rs);
  if (rh === h) { gdSetState(p.id, { f: st.f, v: String(meta.version), h }); return; }
  if (rh === st.h) {                                                 // içerik aynı, yalnız Drive sürümü arttı (ad, yıldız, taşıma): yalnız burada değişti
    await gdPushTex(p);
    const r = await gdUpload(st.f, { name: gdName(p) }, new Blob([s], { type: 'application/json' }));
    gdSetState(p.id, { f: st.f, v: String(r.version), h });
    return;
  }
  let o; try { o = JSON.parse(rs); } catch (e) { throw new Error(L('Drive’daki dosya okunamadı', 'The file in Drive could not be read')); }
  if (!o || !Array.isArray(o.floors)) throw new Error(L('Drive’daki dosya bir plan değil', 'The file in Drive is not a plan'));
  o.id = p.id;
  if (!P || P.id !== p.id || JSON.stringify(P) !== s || !syncIdle()) { gd.again = true; return; } // bu arada sekme / plan değişti ya da kullanıcı bir eylemin ortasında: sonra tekrar
  if (!localChanged) {
    await gdPullTex(o);
    if (adoptActive(o)) toast(L('Başka bir cihazdaki değişiklikler alındı (geri al: Ctrl+Z)', 'Changes from another device were applied (undo: Ctrl+Z)'));
    gdSetState(p.id, { f: st.f, v: String(meta.version), h: strHash(JSON.stringify(P)) });
    return;
  }
  gd.conflict = { id: p.id, f: st.f, v: String(meta.version), remote: o };
  if (!ui.modal || ui.modal === 'sync') syncModal(); // başka bir pencere açıksa yalnız ☁ düğmesi uyarır
}
// çakışma: 'mine' = bu cihazdakini yükle, 'theirs' = Drive'dakini al, 'both' = ikisini de ayrı proje olarak tut
async function gdResolve(how) {
  const c = gd.conflict; if (!c || gd.busy) return;
  gd.conflict = null;
  if (!P || P.id !== c.id) { gdUI(); return; }
  gd.busy = true; gd.status = 'busy'; gdUI();
  try {
    if (how === 'mine') {
      const s = JSON.stringify(P); await gdPushTex(P);
      const r = await gdUpload(c.f, { name: gdName(P) }, new Blob([s], { type: 'application/json' }));
      gdSetState(c.id, { f: c.f, v: String(r.version), h: strHash(s) });
      toast(L('Bu cihazdaki sürüm Drive’a yazıldı', 'This device’s version was written to Drive'));
    } else if (how === 'theirs') {
      await gdPullTex(c.remote); adoptActive(c.remote);
      gdSetState(c.id, { f: c.f, v: c.v, h: strHash(JSON.stringify(P)) });
      toast(L('Drive’daki sürüm alındı (geri al: Ctrl+Z)', 'The Drive version was applied (undo: Ctrl+Z)'));
    } else {
      P.id = pid(); P.name = P.name + L(' (bu cihaz)', ' (this device)'); $('#pname').value = P.name; commit();
      await gdPullTex(c.remote);
      newTabSlot(); loadProject(c.remote, L('Drive’daki sürüm yeni sekmede açıldı', 'The Drive version opened in a new tab'));
      gdSetState(c.id, { f: c.f, v: c.v, h: strHash(JSON.stringify(P)) });
    }
    gd.status = 'on';
  } catch (e) { if (e.message !== 'auth') { gd.status = 'err'; gd.err = e.message; } }
  finally { gd.busy = false; gd.again = false; }
  if (ui.modal === 'sync') closeModal();
  gdUI(); gdSyncSoon(1500);
}
async function gdOpenFile(fileId) {
  try {
    gd.status = 'busy'; gdUI();
    const meta = await (await gdFetch(`${GD_API}/files/${fileId}?fields=id,name,version,appProperties`)).json();
    const s = await (await gdFetch(`${GD_API}/files/${fileId}?alt=media`)).text();
    const o = JSON.parse(s);
    if (!o || !Array.isArray(o.floors)) throw new Error(L('geçersiz plan', 'invalid plan'));
    o.id = (meta.appProperties && meta.appProperties.fpId) || o.id || pid();
    gdPick(o.id, true); // Drive'dan açılan proje eşitlenir
    await gdPullTex(o);
    if (ui.modal === 'sync') closeModal();
    const msg = isEN() ? `Opened “${o.name || meta.name}” from Google Drive` : `“${o.name || meta.name}” Google Drive’dan açıldı`;
    const i = tabIndexOf(o.id);
    if (i >= 0) { if (i !== tabIdx) switchTab(i); toast(msg); gd.status = 'on'; gdSync(false); return; } // açık sekme: eşitleme uzlaştırır
    newTabSlot(); loadProject(o, msg);
    gdSetState(o.id, { f: fileId, v: String(meta.version), h: strHash(JSON.stringify(P)) });
    gd.status = 'on';
  } catch (e) {
    gd.status = gd.token ? 'on' : gd.status;
    if (e.message !== 'auth') toast(L('Drive dosyası açılamadı: ', 'Could not open the Drive file: ') + e.message);
  }
  gdUI();
}
async function gdLoadList() {
  try {
    gd.list = (await gdList(`appProperties has { key='fp' and value='1' }`, 'files(id,name,modifiedTime,appProperties)'))
      .sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
  } catch (e) { gd.list = []; if (e.message !== 'auth') gd.err = e.message; }
  gdUI();
}
const GD_ST = {
  off: ['', 'Eşitle ve paylaş: Google Drive, başka cihaza gönder', 'Sync & share: Google Drive, send to another device'],
  on: ['ok', 'Google Drive ile eşitleniyor', 'Syncing with Google Drive'],
  busy: ['busy', 'Google Drive ile eşitleniyor…', 'Syncing with Google Drive…'],
  auth: ['warn', 'Google Drive oturumu sona erdi — yeniden bağlanmak için tıklayın', 'Google Drive session ended — click to reconnect'],
  conflict: ['warn', 'Bu proje iki cihazda da değişti — seçmek için tıklayın', 'This project changed on two devices — click to choose'],
  err: ['warn', 'Google Drive eşitlemesi başarısız — ayrıntı için tıklayın', 'Google Drive sync failed — click for details'],
};
function gdUI() {
  const b = $('#bSync');
  if (b) { const s = GD_ST[gd.status] || GD_ST.off; b.dataset.st = s[0]; b.title = L(s[1], s[2]); }
  const el = document.getElementById('syncDrive');
  if (el && ui.modal === 'sync') el.innerHTML = gdSectionHtml();
}
function gdSectionHtml() {
  const loc = isEN() ? 'en-US' : 'tr-TR', c = gdCfg();
  const adv = `<details style="margin-top:8px"><summary class="muted" style="cursor:pointer;font-size:12px">${L('Gelişmiş: Google OAuth istemci kimliği', 'Advanced: Google OAuth client ID')}</summary>
    <p class="muted" style="font-size:12px">${L('Uygulamayı kendi adresinizde yayınlıyorsanız Google Cloud Console’da bir OAuth istemci kimliği (Web uygulaması) oluşturun, bu adresi yetkili JavaScript kaynağı olarak ekleyin ve kimliği buraya yapıştırın.', 'If you host the app at your own address, create an OAuth client ID (web application) in Google Cloud Console, add this address as an authorised JavaScript origin and paste the ID here.')}</p>
    <div class="row"><input id="gdCid" style="flex:1;min-width:200px" placeholder="…apps.googleusercontent.com" value="${esc(c.cid || '')}"><button class="btn sm" id="gdCidSave">${L('Kaydet', 'Save')}</button></div></details>`;
  if (!gdWeb()) return `<p class="muted">${L('Google Drive eşitlemesi web sürümünde çalışır:', 'Google Drive sync works in the web version:')} <a href="${APP_URL}" target="_blank" rel="noopener">${APP_URL}</a></p>`;
  if (!gdClientId()) return `<p class="muted">${L('Google Drive eşitlemesi bu adreste henüz ayarlanmadı.', 'Google Drive sync is not set up at this address yet.')}</p>${adv}`;
  const err = gd.err ? `<p style="color:var(--danger);font-size:12px">⚠ ${esc(gd.err)}</p>` : '';
  const pend = gd.pendingOpen ? `<p><b>☁ ${L('Google Drive ile paylaşılan bir proje açılmayı bekliyor — açmak için bağlanın.', 'A project shared through Google Drive is waiting — connect to open it.')}</b></p>` : '';
  if (!gd.token) {
    const re = c.on;
    return `${pend}<p class="muted">${re ? L('Oturum sona erdi. Eşitlemeye devam etmek için yeniden bağlanın.', 'The session ended. Reconnect to continue syncing.')
      : L('Projeleriniz Google Drive’ınızdaki <b>Floor Planner</b> klasörüne kaydedilir ve aynı Google hesabıyla girdiğiniz her cihazda güncel kalır. Uygulama yalnızca kendi oluşturduğu dosyaları görebilir.', 'Your projects are saved to a <b>Floor Planner</b> folder in your Google Drive and stay up to date on every device where you sign in with the same Google account. The app can only see the files it created.')} <a href="https://mewego.github.io/floorplanner/privacy.html${isEN() ? '' : '#tr'}" target="_blank" rel="noopener">${L('Gizlilik', 'Privacy')}</a></p>
      <div class="row"><button class="btn primary" data-gd="connect">☁ ${re ? L('Yeniden bağlan', 'Reconnect') : L('Google Drive’a bağlan', 'Connect Google Drive')}</button>${re ? `<button class="btn" data-gd="off">${L('Eşitlemeyi kapat', 'Turn sync off')}</button>` : ''}</div>${err}${re ? '' : adv}`;
  }
  if (gd.conflict) {
    return `<p><b>⚠ ${L('Bu proje hem bu cihazda hem başka bir cihazda değişti.', 'This project changed on this device and on another device.')}</b> ${L('Hangisi kalsın?', 'Which one should stay?')}</p>
      <div class="row"><button class="btn primary" data-gd="mine">💻 ${L('Bu cihazdakini tut', 'Keep this device’s')}</button><button class="btn" data-gd="theirs">☁ ${L('Drive’dakini al', 'Use the Drive version')}</button><button class="btn" data-gd="both">⧉ ${L('İkisini de tut', 'Keep both')}</button></div>
      <p class="muted" style="font-size:12px">${L('“İkisini de tut” bu cihazdakini yeni bir proje yapar ve Drive’dakini yeni sekmede açar. Geri al her zaman çalışır.', '“Keep both” makes this device’s copy a new project and opens the Drive version in a new tab. Undo always works.')}</p>`;
  }
  const st = P && gdState()[P.id], want = P && gdWanted(P.id);
  const stat = !want ? L('bu proje eşitlenmiyor', 'this project is not synced') : gd.status === 'busy' ? L('eşitleniyor…', 'syncing…') : st ? L('bu proje eşitlendi', 'this project is synced') + (gd.last ? ' • ' + new Date(gd.last).toLocaleTimeString(loc, { timeStyle: 'short' }) : '')
    : (P && isPristine(P) ? L('boş proje — çizince kaydedilir', 'empty project — saved once you draw') : L('bu proje henüz Drive’da değil', 'this project is not in Drive yet'));
  const list = gd.list == null ? skelHtml('row', 3) : gd.list.length ? `<div class="gd-list">${gd.list.map(f => {
    const open = P && f.appProperties && f.appProperties.fpId === P.id;
    return `<div class="gd-row"><span>📐 ${esc(String(f.name).replace(/\.fp\.json$/i, ''))}</span><span class="muted">${f.modifiedTime ? new Date(f.modifiedTime).toLocaleString(loc, { dateStyle: 'short', timeStyle: 'short' }) : ''}</span>${open ? `<span class="muted">${L('açık', 'open')}</span>` : `<button class="btn sm" data-gdopen="${esc(f.id)}">${L('Aç', 'Open')}</button>`}</div>`;
  }).join('')}</div>` : `<p class="muted">${L('Drive’da henüz proje yok.', 'No projects in Drive yet.')}</p>`;
  return `${pend}<p>✅ ${L('Bağlı', 'Connected')}${c.user ? ': <b>' + esc(c.user) + '</b>' : ''} — <span class="muted">${stat}</span></p>
    <div class="row"><button class="btn primary" data-gd="sync">⟳ ${L('Şimdi eşitle', 'Sync now')}</button><button class="btn" data-gd="list">📂 ${L('Listeyi yenile', 'Refresh list')}</button><button class="btn" data-gd="off">${L('Bağlantıyı kes', 'Disconnect')}</button></div>${err}
    ${gdPickHtml(want, st)}
    ${gdEveryHtml()}
    <h4 class="muted" style="margin:10px 0 6px">${L('Drive’daki projelerim', 'My projects in Drive')}</h4>${list}`;
}
// projeye özel eşitleme seçimi + yeni projeler için varsayılan
function gdPickHtml(want, st) {
  const chosen = gdCfg().pick === 'chosen';
  return `<label class="f" style="margin-top:8px"><span>☁ ${L('Bu projeyi eşitle', 'Sync this project')}</span><input type="checkbox" data-gdpick ${want ? 'checked' : ''}></label>
    ${!want && st ? `<p class="muted" style="font-size:12px;margin:0 0 4px">${L('Drive’daki kopyası duruyor ama artık güncellenmiyor.', 'Its copy stays in Drive but is no longer updated.')}</p>` : ''}
    <label class="f"><span>${L('Yeni projeler', 'New projects')}</span><select data-gdpickmode style="width:auto;min-width:180px"><option value="all" ${chosen ? '' : 'selected'}>${L('Otomatik eşitlenir', 'Sync automatically')}</option><option value="chosen" ${chosen ? 'selected' : ''}>${L('Yalnız seçtiklerim', 'Only the ones I choose')}</option></select></label>`;
}
$('#modal').addEventListener('change', e => {
  if (ui.modal !== 'sync' || !P) return;
  const pk = e.target.closest('[data-gdpick]'), md = e.target.closest('[data-gdpickmode]'); if (!pk && !md) return;
  if (md) { const c = gdCfg(); if (md.value === 'chosen') c.pick = 'chosen'; else delete c.pick; gdSetCfg(c); }
  if (pk) {
    gdPick(P.id, pk.checked);
    if (pk.checked) { toast(L('Bu proje Drive ile eşitlenecek', 'This project will sync with Drive')); if (gd.token) gdSyncSoon(300); }
    else toast(gdState()[P.id] ? L('Eşitleme kapandı — Drive’daki kopyası duruyor', 'Sync turned off — its copy stays in Drive') : L('Bu proje Drive’a gönderilmeyecek', 'This project will not be sent to Drive'));
  }
  gdUI();
});
function gdEveryHtml() {
  const ev = gdEvery(), u = ev ? gdEveryUnit(ev) : 'm', n = ev ? +(ev / GD_UNITS[u]).toFixed(2) : 10;
  const opt = (v, t, on) => `<option value="${v}" ${on ? 'selected' : ''}>${t}</option>`;
  const left = ev && gd.last ? (gd.last + ev * 1000 - Date.now()) / 1000 : 0;
  let h = `<label class="f" style="margin-top:8px"><span>${L('Drive’a kaydet', 'Save to Drive')}</span><select data-gdmode style="width:auto;min-width:180px">${opt(0, L('Her değişiklikten sonra', 'After every change'), !ev)}${opt(1, L('Belirli aralıklarla', 'On a timer'), ev)}</select></label>`;
  if (ev) h += `<label class="f"><span>${L('Aralık', 'Interval')}</span><span class="row" style="gap:6px;flex-wrap:nowrap"><input type="number" data-gdeveryn min="1" step="any" value="${n}" style="width:90px"><select data-gdeveryu style="width:auto">${opt('s', L('saniye', 'seconds'), u === 's')}${opt('m', L('dakika', 'minutes'), u === 'm')}${opt('h', L('saat', 'hours'), u === 'h')}</select></span></label>
    <p class="muted" style="font-size:12px;margin:4px 0 0">${L(`Değişiklikler ${gdFmtDur(ev)} aralıkla Drive’a gider`, `Changes go to Drive every ${gdFmtDur(ev)}`)}${left > 0 ? L(` (sonraki ≈ ${gdFmtDur(left)})`, ` (next in ≈ ${gdFmtDur(left)})`) : ''}. ${L(`En az ${GD_EVERY_MIN} sn, en çok 7 gün. 💾 Kaydet ve ⟳ Şimdi eşitle hemen kaydeder; bu cihazda her şey zaten tarayıcıya kaydedilir.`, `At least ${GD_EVERY_MIN} s, at most 7 days. 💾 Save and ⟳ Sync now save at once; everything is always saved in this browser too.`)}</p>`;
  return h;
}
// ☁ Eşitle penceresi: Drive bölümü + başka cihaza gönder
function syncModal() {
  if (gdUsable() && !gisReady()) gdLoadGis().catch(() => { }); // bağlan düğmesi tek tıkla açılabilsin
  openModal(`<h2>☁ ${L('Eşitle ve paylaş', 'Sync & share')} <button class="btn sm" data-close>✕</button></h2>
  <h3 style="margin:4px 0 6px">Google Drive</h3>
  <div id="syncDrive">${gdSectionHtml()}</div>
  <h3 style="margin:16px 0 6px">📲 ${L('Başka cihaza gönder', 'Send to another device')}</h3>
  <p class="muted" style="margin-top:0">${L('Bu projeyi telefonda, tablette ya da başka bir bilgisayarda açmak için bir link oluşturun: QR kodunu okutun ya da linki kendinize gönderin.', 'Make a link to open this project on a phone, a tablet or another computer: scan the QR code or send the link to yourself.')}</p>
  <div class="row">
    <button class="btn primary" data-sh="link">🔗 ${L('Link oluştur', 'Make a link')}</button>
    ${gd.token ? `<button class="btn" data-sh="drive" title="${L('Kısa link; aynı Google hesabıyla açılır', 'Short link; opens with the same Google account')}">☁ ${L('Drive linki', 'Drive link')}</button>` : ''}
    <button class="btn" data-sh="file">📤 ${L('Dosya olarak gönder', 'Send as a file')}</button>
    <button class="btn" data-sh="collab">👥 ${L('Canlı düzenleme…', 'Live collaboration…')}</button>
  </div>
  <div id="shOut"></div>`, 'sync');
  if (gd.token && gd.list == null) gdLoadList();
}
async function shareShow(kind) {
  const out = document.getElementById('shOut'); if (!out) return;
  out.innerHTML = `<p class="muted">${L('Hazırlanıyor…', 'Preparing…')}</p>`;
  let url = '', note = '';
  try {
    if (kind === 'drive') {
      gdPick(P.id, true); // Drive linki = bu proje Drive'da
      await gdSync(false);
      const st = P && gdState()[P.id];
      if (!st) throw new Error(isPristine(P) ? L('boş proje Drive’a kaydedilmez', 'an empty project is not saved to Drive') : L('proje Drive’a kaydedilemedi', 'the project could not be saved to Drive'));
      url = driveLink(st.f);
      note = L('Aynı Google hesabıyla giriş yapılan cihazda açılır ve eşitlenmeye devam eder.', 'Opens on a device signed in to the same Google account and keeps syncing.');
    } else {
      url = await shareLink(P);
      note = (P.textures || []).length ? L('Özel doku görselleri linke girmez (yüzeyler düz renk görünür); onlar için dosya gönderin ya da Google Drive kullanın.', 'Custom texture images are not in the link (surfaces show a plain colour); send a file or use Google Drive for them.') : '';
    }
  } catch (e) { out.innerHTML = `<p style="color:var(--danger)">⚠ ${esc(e.message)}</p>`; return; }
  const qr = url.length <= SHARE_QR_MAX ? qrSvg(url, url.length > 600 ? 'L' : 'M', 4) : '';
  out.innerHTML = `<div class="sh-out">
    ${qr ? `<div class="sh-qr">${qr}</div>` : `<p class="muted">${L('Bu plan bir QR koduna sığmayacak kadar büyük — linki kopyalayıp kendinize gönderin ya da Google Drive kullanın.', 'This plan is too large for a QR code — copy the link and send it to yourself, or use Google Drive.')}</p>`}
    <div class="row"><input id="shUrl" readonly value="${esc(url)}" style="flex:1;min-width:200px"><button class="btn sm primary" data-sh="copy">📋 ${L('Kopyala', 'Copy')}</button>${navigator.share ? `<button class="btn sm" data-sh="share">📤 ${L('Paylaş…', 'Share…')}</button>` : ''}</div>
    ${note ? `<p class="muted" style="font-size:12px">${note}</p>` : ''}
    <p class="muted" style="font-size:12px">${L('Link yalnızca bu projenin şu anki hâlini taşır; sonraki değişiklikler için yeni link gerekir.', 'The link carries this project as it is now; later changes need a new link.')}${kind === 'drive' ? '' : ' ' + L('Linki alan herkes planı görebilir.', 'Anyone who gets the link can see the plan.')}</p></div>`;
}
async function shareFile() {
  const name = fname('json'), blob = new Blob([JSON.stringify(bundleTextures(P))], { type: 'application/json' });
  try {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: P.name }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  download(name, blob);
  toast(L('JSON indirildi — diğer cihazda 📂 Aç ile açın', 'JSON downloaded — open it on the other device with 📂 Open'));
}
$('#modal').addEventListener('click', e => {
  if (ui.modal !== 'sync') return;
  const g = e.target.closest('[data-gd]'), o = e.target.closest('[data-gdopen]'), s = e.target.closest('[data-sh]');
  if (o) { gdOpenFile(o.dataset.gdopen); return; }
  if (e.target.closest('#gdCidSave')) {
    const v = ($('#gdCid').value || '').trim(), c = gdCfg();
    if (v && !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(v)) { toast(L('Geçersiz istemci kimliği', 'Invalid client ID')); return; }
    if (v) c.cid = v; else delete c.cid; gdSetCfg(c); gd.client = null; syncModal(); return;
  }
  if (g) {
    const a = g.dataset.gd;
    if (a === 'connect') gdConnect();
    else if (a === 'sync') gdSync(true);
    else if (a === 'list') { gd.list = null; gdUI(); gdLoadList(); }
    else if (a === 'off') gdDisconnect();
    else gdResolve(a);
    return;
  }
  if (s) {
    const a = s.dataset.sh;
    if (a === 'link' || a === 'drive') shareShow(a);
    else if (a === 'file') shareFile();
    else if (a === 'collab') { closeModal(); collabModal(); }
    else if (a === 'copy') copyText($('#shUrl').value).then(ok => toast(ok ? L('Link kopyalandı', 'Link copied') : L('Kopyalanamadı — linki seçip kopyalayın', 'Could not copy — select the link and copy it')));
    else if (a === 'share') navigator.share({ title: P.name, url: $('#shUrl').value }).catch(() => { });
  }
});
// Drive'a kaydetme aralığı (saniye; 0 = her değişiklikten sonra). Sınırlara kırpar, kaydedilen değeri döndürür.
function gdSetEvery(sec, unit) {
  const c = gdCfg();
  if (!sec) { delete c.every; delete c.everyU; gdSetCfg(c); return 0; }
  const v = clamp(Math.round(sec), GD_EVERY_MIN, GD_EVERY_MAX); c.every = v; c.everyU = GD_UNITS[unit] ? unit : gdEveryUnit(v); gdSetCfg(c); return v;
}
$('#modal').addEventListener('change', e => {
  if (ui.modal !== 'sync') return;
  const mode = e.target.closest('[data-gdmode]'), num = e.target.closest('[data-gdeveryn], [data-gdeveryu]'); if (!mode && !num) return;
  let v, msg;
  if (mode) {
    const cur = gdEvery();
    v = +mode.value ? gdSetEvery(cur || 600, cur ? gdEveryUnit(cur) : 'm') : gdSetEvery(0);
  } else {
    const n = +($('#modal [data-gdeveryn]') || {}).value, u = ($('#modal [data-gdeveryu]') || {}).value || 'm';
    if (!(n > 0)) { toast(L('Pozitif bir sayı girin', 'Enter a positive number')); gdUI(); return; }
    const want = Math.round(n * (GD_UNITS[u] || 60)); v = gdSetEvery(want, u);
    if (v !== want) msg = L(`Aralık ${gdFmtDur(v)} olarak ayarlandı (en az ${GD_EVERY_MIN} sn, en çok 7 gün)`, `Interval set to ${gdFmtDur(v)} (at least ${GD_EVERY_MIN} s, at most 7 days)`);
  }
  gdUI();
  if (v) toast(msg || L(`Drive’a ${gdFmtDur(v)} aralıkla kaydedilecek`, `Will save to Drive every ${gdFmtDur(v)}`));
  else { toast(L('Drive’a her değişiklikten sonra kaydedilecek', 'Will save to Drive after every change')); if (gd.token) gdSyncSoon(500); } // bekleyen değişiklik hemen gitsin
});
// açılışta: oturum belirteci (aynı sekmede yenileme), pencereler arası kanal, #fp / #fpd linki
async function syncBoot() {
  bcInit();
  try { const t = JSON.parse(sessionStorage.getItem('fp_gd_tok') || 'null'); if (t && t.t && t.exp > Date.now() + 60000) { gd.token = t.t; gd.exp = t.exp; } } catch (e) { }
  const c = gdCfg();
  gd.status = gd.token ? 'on' : (c.on && gdUsable() ? 'auth' : 'off');
  if (c.on && gdUsable()) gdLoadGis().catch(() => { });
  gdUI();
  await openShareHash();
  if (gd.token) gdSyncSoon(800);
  setInterval(() => { // başka cihazdaki değişiklikleri al / zamanlayıcı kipinde kaydet
    const now = Date.now(); if (gd.token && gdAutoDue(now, gdEvery(), gd.last, gd.tryAt || 0, document.hidden)) { gd.tryAt = now; gdSync(false); }
  }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && gd.token && !gdEvery()) gdSyncSoon(400); });
}
// başkasından gelebilen link planları (#fp=): hiçbir metin bir HTML / SVG özniteliğinden taşamasın (" < > ` atılır;
// uygulamada tek tırnaklı öznitelik yok), arka plan görseli yalnızca data:image/… olabilir. Drive dosyaları kullanıcının
// kendi dosyalarıdır (drive.file: yalnız bu uygulamanın oluşturdukları), 📂 Aç gibi olduğu gibi alınır.
function sanitizePlan(o, depth = 0) {
  if (depth > 40) return null;
  if (typeof o === 'string') return o.replace(/["<>`]/g, '');
  if (typeof o === 'number') return isFinite(o) ? o : 0;
  if (Array.isArray(o)) return o.map(v => sanitizePlan(v, depth + 1));
  if (o && typeof o === 'object') {
    const r = {};
    for (const k of Object.keys(o)) if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') r[k.replace(/["<>`]/g, '')] = sanitizePlan(o[k], depth + 1);
    if (depth === 0) {
      if (r.bg && !(typeof r.bg.src === 'string' && /^data:image\/[\w.+-]+;base64,[\w+/=]+$/.test(r.bg.src))) r.bg = null;
      if (r.texData && typeof r.texData === 'object') for (const id of Object.keys(r.texData)) if (!/^data:image\/[\w.+-]+(;base64)?,/.test(r.texData[id])) delete r.texData[id];
    }
    return r;
  }
  return typeof o === 'boolean' || o === null ? o : null;
}

