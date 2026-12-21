'use strict';

/* ---------- 3B Görünüm ---------- */
let T3 = null;
/* 3B kat görünürlüğü (#85): her kat ayrı ayrı açılıp kapanır. ui.v3dHide = gizlenen kat kimlikleri (yalnızca görünüm;
   P'ye yazılmaz, geri alma geçmişine girmez). Görünen katlar birbirine göre gerçek kotlarında durur ve en alttaki
   görünen kat zemine oturur — tek kat seçiliyken eskisi gibi zeminde incelenir. */
ui.v3dHide = new Set();
const v3dShown = f => !ui.v3dHide.has(f.id);
function v3dBase() { const i = P.floors.findIndex(v3dShown); return i < 0 ? 0 : i; }
function v3dElev(i) { return floorElev(i) - floorElev(v3dBase()); }
/* Toprak (zemin düzlemi): gerçek ±0.00 kotunda; yalnızca toprak üstü katlar görünüyorsa eskisi gibi en alttaki görünen katın altında.
   Görünen bodrum katların (kot < 0) ve toprağın altına inen çukur boşlukların izdüşümü delik olarak açılır: içleri yukarıdan görülür. */
function groundDatum3D() { return Math.max(0, -floorElev(v3dBase())); } // 3B'de gerçek ±0.00 (yalnız üst katlar görünüyorsa en alttaki görünen kat)
function groundY3D() { return groundDatum3D() - groundP(P).plinth - 1; } // toprak: ±0.00 − subasman (#148); varsayılan 20 → eski −21
// ±0.00'daki (ya da hemen üstündeki) zemin kat: subasman eteği onun izinde, yürürken onun dışı topraktır
function groundFloorIdx() { let k = -1, best = Infinity; P.floors.forEach((f, i) => { const e = floorElev(i); if (e > -1 && e < best) { best = e; k = i; } }); return k < 0 ? 0 : k; }
/* Kazılar (#148): toprağın altına inen katların (bodrum) döşeme izleri ve çukur boşluklar → { pts, bot } (bot = kazı tabanı,
   döşemenin altı). world: gerçek kotlar (kesitler), değilse 3B kotları ve yalnızca görünen katlar. Çakışan / iç içe izler tek
   delikte birleşir (çakışma yoksa izler aynen kalır; varsa raster birleşim, dış sınırlar), taban en derin olanın. */
function groundCuts(world, extra) {
  const datum = world ? 0 : groundDatum3D(), cand = [...(extra || [])];
  P.floors.forEach((f0, i) => {
    if (!world && !v3dShown(f0)) return;
    const f = visFloor(f0, world), e = world ? floorElev(i) : v3dElev(i);
    for (const z of f.zones || []) if (z.zt === 'cut' && z.pts && z.pts.length > 2) cand.push({ pts: z.pts, bot: datum - groundP(P).plinth - 1 - zoneCutDep(z) - 20, zone: z.id }); // kazı bölgesi (#243): doğal topraktan dep kadar aşağı
    if (e < datum - 0.5) for (const pts of slabPolys(f)) cand.push({ pts, bot: e - 20 });
    else {
      for (const v of f.voids || []) { // çukur (dep) ya da toprağı delen açık boşluk (gc, #243)
        const d = +v.dep > 0 ? +v.dep : e < datum + 1 ? +v.gc || 0 : 0;
        if (d > 0 && v.type !== 'roof' && v.pts && v.pts.length > 2 && e - d < datum - 0.5) cand.push({ pts: v.pts, bot: e - d - 20 });
      }
      for (const s of f.slabs || []) if (+s.off < 0 && s.pts && s.pts.length > 2 && e + s.off < datum - 0.5) cand.push({ pts: s.pts, bot: e + s.off - (typeof slabP === 'function' ? slabP(s).totalT : (+s.t || 20)) }); // gömme döşeme toprağı deler (#243)
    }
  });
  const touch = (a, b) => a.pts.some(p => pointInPoly(p, b.pts)) || b.pts.some(p => pointInPoly(p, a.pts)) || a.pts.some((p, i) => { const q = a.pts[(i + 1) % a.pts.length]; return b.pts.some((r, j) => segX(p, q, r, b.pts[(j + 1) % b.pts.length])); });
  const groups = [];
  for (const c of cand) { const hit = groups.filter(g => g.some(d => touch(c, d))); const g = hit.length ? hit[0] : []; if (!hit.length) groups.push(g); g.push(c); for (const h of hit.slice(1)) { g.push(...h); groups.splice(groups.indexOf(h), 1); } }
  const out = [];
  for (const g of groups) {
    const bot = Math.min(...g.map(c => c.bot));
    if (g.length === 1) { out.push({ pts: g[0].pts, bot }); continue; }
    for (const pts of polyUnion(g.map(c => c.pts))) out.push({ pts, bot });
  }
  return out;
}
function segX(p, q, r, s) { // iki kapalı parçanın kesişmesi
  const d = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const d1 = d(r, s, p), d2 = d(r, s, q), d3 = d(p, q, r), d4 = d(p, q, s);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
// çokgenlerin birleşimi (raster, ≤ ~1500 px): yalnızca dış sınırlar (birleşimin içindeki ada delik sayılmaz)
function polyUnion(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const ps of polys) for (const p of ps) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const res = Math.max(1, Math.max(x1 - x0, y1 - y0) / 1500), M = 3, cw = Math.ceil((x1 - x0) / res) + 2 * M, ch = Math.ceil((y1 - y0) / res) + 2 * M;
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff';
  for (const ps of polys) { g.beginPath(); ps.forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p.x - x0) / res + M, (p.y - y0) / res + M)); g.closePath(); g.fill(); }
  const d = g.getImageData(0, 0, cw, ch).data, mask = new Uint8Array(cw * ch); for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4] > 127 ? 1 : 0;
  const loops = traceMaskLoops(mask, cw, ch, x0 - M * res, y0 - M * res, res).map(l => simplifyLoop(l, res * 1.5)).filter(l => l.length >= 3 && Math.abs(polyArea(l)) > 100);
  return loops.filter(l => !loops.some(o => o !== l && Math.abs(polyArea(o)) > Math.abs(polyArea(l)) && pointInPoly(l[0], o))).map(l => l.map(q => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 })));
}
// kazı tabanı (plakanın üstü): bölgenin kesilmiş çokgeni ya da kazı bölgesinin kendisi için 3B kotu
function zoneCutDep(z) { const d = +z.dep; return Number.isFinite(d) && d > 0 ? Math.min(ZONE_CUT_MAX, d) : ZONE_CUT_DEF; }
// zemini arsa sınırına kırp (#243, P.ground.clip): varsa arsa çokgenleri, yoksa null (zemin her yöne uzanır)
function groundClipPolys() {
  if (!groundP(P).clip) return null;
  const out = []; for (const f of P.floors) for (const z of f.zones || []) if (z.zt === 'parcel' && z.pts && z.pts.length > 2 && !z.hidden) out.push(z.pts);
  return out.length ? out : null;
}
function mergeShapeGeos3D(gs) { // THREE r128'de BufferGeometryUtils yok: ShapeGeometry'leri (konum + uv + indeks) tek geometride birleştirir
  const pos = [], uv = [], idx = []; let off = 0;
  for (const g of gs) { const p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); } for (const k of g.index.array) idx.push(k + off); off += p.count; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}
function groundCutZones() { return P.floors.filter(v3dShown).flatMap(g => (visFloor(g).zones || []).filter(z => z.zt === 'cut' && z.pts && z.pts.length > 2)); } // 3B'de görünen katların kazı bölgeleri (#243)
function groundHoles3D() { return groundCuts(false).map(c => c.pts); }
// dış zeminler (#150): her katın zeminleri toprakta (arazi varsa onun üstünde, köşeler + iç ızgara noktaları araziden), 2 cm + bordür;
// arsa sınırı toprağa ince bir çizgi. Yüzeyler userData.zoneId taşır (seçilir); toprakla aynı düzlemde titremesinler diye 2 cm yukarıda.
function zoneTopRel(o, x, y, X) { const t = X.tObj ? terrainZ(x, y) - (-groundP(P).plinth) : 0; return t + 2 + (+o.curb || 0); } // doğal topraktan yükseklik
function zones3D(S, X) {
  const all = []; P.floors.forEach(f0 => { if (v3dShown(f0)) for (const z of visFloor(f0).zones || []) if (z.pts && z.pts.length > 2 && z.zt !== 'cut') all.push(z); }); // kazı bölgesi yüzey değil, zemin deliği (groundCuts)
  if (!all.length || !layersVis.site) return;
  const base = X.gy;
  for (const o of all) {
    if (o.zt === 'parcel') {
      const g = new THREE.BufferGeometry().setFromPoints([...o.pts, o.pts[0]].map(p => new THREE.Vector3(p.x, base + zoneTopRel(o, p.x, p.y, X) + 1, p.y)));
      const ln = new THREE.Line(g, new THREE.LineBasicMaterial({ color: X.lt ? 0x334155 : 0xe2e8f0 })); X.extraMats.push(ln.material); ln.userData.zoneId = o.id; S.add(ln); continue;
    }
    const hp = [];
    if (X.tObj) { // arazide: köşeler + kutunun içindeki 2 m ızgara noktaları araziden
      for (const p of o.pts) hp.push({ x: p.x, y: p.y, z: zoneTopRel(o, p.x, p.y, X) });
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of o.pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      const st = Math.max(200, Math.sqrt((x1 - x0) * (y1 - y0) / 120));
      for (let x = x0 + st / 2; x < x1; x += st) for (let y = y0 + st / 2; y < y1; y += st) if (pointInPoly({ x, y }, o.pts)) hp.push({ x, y, z: zoneTopRel(o, x, y, X) });
    }
    const flat = X.tObj ? 0 : zoneTopRel(o, 0, 0, X), so = { pts: o.pts, hp: X.tObj ? hp : [{ x: o.pts[0].x, y: o.pts[0].y, z: flat }, ...o.pts.slice(1).map(p => ({ x: p.x, y: p.y, z: flat }))] };
    const t = 2 + (+o.curb || 0) + (X.tObj ? 30 : 0); // arazide alt kenar toprağa gömülsün
    const geo = surfGeo3D(so, t, null), kind = finishKind(zoneFinish(o)), col = o.color || (X.lt ? '#c9c3b8' : '#4b5563');
    let top;
    if (kind === 'water') { top = new THREE.MeshPhongMaterial({ color: o.color || '#3f86ae', shininess: 90, specular: 0x6f9fc0, side: THREE.DoubleSide }); X.extraMats.push(top); }
    else if (kind) { top = floorMat(kind, col, X.lt, { floorTex: X.floorTex, texs: X.texs }); X.extraMats.push(top); txApplyUV(geo, txOf(o)); } // doku yönü (#249)
    else top = X.mat(col);
    const side = X.mat(X.lt ? 0xb8b2a6 : 0x5b6270);
    const m = new THREE.Mesh(geo, [top, side]); m.position.y = base; m.receiveShadow = true; m.castShadow = !!o.curb; m.userData.zoneId = o.id; S.add(m);
  }
}
/* ---------- Arazi (#149) ----------
   P.ground.tp = seyrek kot noktaları { x, y, z } (plan cm, z = ±0.00'a göre cm). Nokta yoksa arazi düzdür (sıfır ek maliyet).
   Arazi kapsamı = bütün katların içeriği + noktalar, 20 m pay, 1 m ızgara; köşeleri ve kenarları doğal toprak kotunda (−subasman),
   yani uzak yatay zeminle dikişsiz birleşir. Yüzey SURF-SLOPE üçgen ağıdır (surfTin / surfZAt): noktalar arasında düz eğim.
   terrainObj() önbellekli tek okuyucu (geçmiş + P.ground değişince yenilenir), terrainZ(x, y) = ±0.00'a göre toprak kotu. */
function terrainRing() { // noktaların kapsamı + 20 m: arazinin biçimi yalnızca noktalara bağlı (uzaktaki bir çizim eğimi değiştirmez)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of groundP(P).tp) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  if (!(x1 >= x0)) return null;
  const pad = 2000; return { x0: Math.floor((x0 - pad) / 100) * 100, y0: Math.floor((y0 - pad) / 100) * 100, x1: Math.ceil((x1 + pad) / 100) * 100, y1: Math.ceil((y1 + pad) / 100) * 100 };
}
function terrainBox() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of P.floors) { const b = contentBounds(f); if (b) { x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); } }
  for (const q of groundP(P).tp) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  if (!(x1 >= x0)) return null;
  const pad = 2000; return { x0: Math.floor((x0 - pad) / 100) * 100, y0: Math.floor((y0 - pad) / 100) * 100, x1: Math.ceil((x1 + pad) / 100) * 100, y1: Math.ceil((y1 + pad) / 100) * 100 };
}
let _terr = { key: null, o: null, P: null };
function terrainObj() {
  const g = groundP(P); if (!g.tp.length) return null;
  const key = terrRev + '|' + JSON.stringify(P.ground);
  if (_terr.key === key && _terr.P === P) return _terr.o;
  const b = terrainBox();
  const rg = terrainRing(), ring = [];
  if (b && rg) { // halka kenarları sık örneklenir (doğal toprak, z = 0): halkanın dışı düz, içerideki üçgenler kutunun köşelerine uzanmaz
    const per = 2 * (rg.x1 - rg.x0 + rg.y1 - rg.y0), st = Math.max(500, per / 160), on = (x, y) => x <= b.x0 || x >= b.x1 || y <= b.y0 || y >= b.y1;
    const side = (ax, ay, bx, by) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / st)); for (let k = 0; k < n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; if (!on(x, y)) ring.push({ x, y, z: 0 }); } };
    side(rg.x0, rg.y0, rg.x1, rg.y0); side(rg.x1, rg.y0, rg.x1, rg.y1); side(rg.x1, rg.y1, rg.x0, rg.y1); side(rg.x0, rg.y1, rg.x0, rg.y0);
  }
  const o = b ? { pts: [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }], hp: [...g.tp.map(q => ({ x: q.x, y: q.y, z: Math.round((q.z + g.plinth) * 10) / 10 })), ...ring], base: -g.plinth, box: b } : null;
  _terr = { key, o, P }; return o;
}
function terrainZ(x, y) {
  const o = terrainObj(); if (!o) return -groundP(P).plinth;
  const b = o.box; return x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1 ? o.base : o.base + surfZAt(o, x, y);
}
// 3B arazi ağı: kazı / yapı izi kenarları sık noktalarla ağa eklenir (üçgen kenarları onları izlesin), ağırlık merkezi bir kesikte
// kalan üçgen atlanır. Konum yatay zeminin yerel çerçevesinde (y = doğal topraktan yükseklik), UV düzlemle aynı → doku dikişsiz.
let _terrTin = { key: null, tin: null };
function terrainMesh3D(o, cuts) {
  const clip = groundClipPolys(), key = JSON.stringify([o.pts, o.hp, cuts.map(c => c.pts)]);
  if (_terrTin.key !== key) {
    const extra = [];
    for (const c of cuts) for (let i = 0; i < c.pts.length; i++) {
      const a = c.pts[i], b = c.pts[(i + 1) % c.pts.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 150));
      for (let k = 0; k < n && extra.length < 600; k++) { const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n; extra.push({ x, y, z: surfZAt(o, x, y) }); }
    }
    _terrTin = { key, tin: surfTin(o.pts, [...o.hp, ...extra]) };
  }
  const { v: V, t: T } = _terrTin.tin, R = 20000, pos = [], uv = [], idx = [];
  for (const v of V) { pos.push(v.x, v.z, v.y); uv.push((v.x + R) / (2 * R), (R - v.y) / (2 * R)); }
  for (const t of T) {
    const a = V[t[0]], b = V[t[1]], c = V[t[2]], m = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
    if (cuts.some(k => pointInPoly(m, k.pts)) || (clip && !clip.some(q => pointInPoly(m, q)))) continue; // arsa sınırı dışı (#243)
    const up = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0; // normal +y
    idx.push(t[0], up ? t[1] : t[2], up ? t[2] : t[1]);
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo); m.receiveShadow = m.castShadow = true; m.userData.terrain = true; return m;
}
// kazı yanları: delik kenarı boyunca topraktan kazı tabanına dik toprak yüzleri (iki yüzlü; polygonOffset ile bodrum duvarının
// dış yüzüyle çakışınca duvar kazanır — titreme yok). Yüzey yok sayılan süs (fpDecal): seçilmez, gerçekçi görünüm malzemesini bırakır.
function earthSides3D(cuts, top, material) { // top(x, y) = toprağın 3B kotu (düz zemin: sabit; arazi: noktadaki kot)
  const pos = [], tf = typeof top === 'function' ? top : () => top;
  for (const c of cuts) {
    for (let i = 0; i < c.pts.length; i++) {
      const a = c.pts[i], b = c.pts[(i + 1) % c.pts.length], ta = tf(a.x, a.y), tb = tf(b.x, b.y);
      if (Math.abs(ta - c.bot) < 1 && Math.abs(tb - c.bot) < 1) continue;
      pos.push(a.x, ta, a.y, b.x, tb, b.y, b.x, c.bot, b.y, a.x, ta, a.y, b.x, c.bot, b.y, a.x, c.bot, a.y);
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, material); m.userData.fpDecal = true; m.raycast = () => {}; m.receiveShadow = true; return m;
}
function groundMesh3D(material, cuts) {
  cuts = cuts || groundCuts(false);
  const tObj = terrainObj(), R = 20000, tb = tObj && tObj.box, clip = groundClipPolys();
  const holes = tb ? [[{ x: tb.x0, y: tb.y0 }, { x: tb.x1, y: tb.y0 }, { x: tb.x1, y: tb.y1 }, { x: tb.x0, y: tb.y1 }]] : cuts.map(c => c.pts); // arazi (#149): kapsamı düzlemden çıkar
  let geo;
  if (clip) { // arsa sınırına kırpılmış zemin (#243): arsa çokgenleri (içlerine tümüyle düşen kazılar delik); arazi varsa zemin düzlemi yok, arazi ağı arsayla kırpılır
    const parts = [];
    if (!tb) for (const q of clip) { const shp = new THREE.Shape(q.map(p => new THREE.Vector2(p.x, -p.y))); for (const c of cuts) if (c.pts.every(p => pointInPoly(p, q))) shp.holes.push(new THREE.Path(c.pts.map(p => new THREE.Vector2(p.x, -p.y)))); parts.push(new THREE.ShapeGeometry(shp)); }
    if (parts.length) { geo = parts.length === 1 ? parts[0] : mergeShapeGeos3D(parts); geo.rotateX(-Math.PI / 2); const pos = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + R) / (2 * R), (R - pos.getZ(i)) / (2 * R)); }
    else { geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(new Array(9).fill(0), 3)); } // yalnız arazi: boş kap
  } else if (!holes.length) { geo = new THREE.PlaneGeometry(2 * R, 2 * R); geo.rotateX(-Math.PI / 2); } // eskisiyle aynı
  else {
    const shp = new THREE.Shape([[-R, -R], [R, -R], [R, R], [-R, R]].map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shp.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p.x, -p.y))));
    geo = new THREE.ShapeGeometry(shp); geo.rotateX(-Math.PI / 2); // (x, −y) → plan (x, y), normal yukarı
    const pos = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + R) / (2 * R), (R - pos.getZ(i)) / (2 * R)); // düzlemle aynı UV
  }
  const m = new THREE.Mesh(geo, material); m.position.y = groundY3D(); m.receiveShadow = true;
  if (tObj) { // arazi ağı zeminin çocuğu: görünürlüğü ve malzemesi (CAD / canlı / render takası) her zaman zeminle aynı
    const t = terrainMesh3D(tObj, cuts);
    if (t) { Object.defineProperty(t, 'material', { get: () => m.material, set: () => {}, configurable: true }); m.add(t); }
  }
  return m;
}
// kat listesi değişince (ekle / sil / geri al) eski kimlikler düşer; hiçbir kat görünmüyorsa hepsi açılır
function v3dPrune() {
  const fl = P && P.floors ? P.floors : [], ids = new Set(fl.map(f => f.id));
  for (const id of [...ui.v3dHide]) if (!ids.has(id)) ui.v3dHide.delete(id);
  if (fl.length && !fl.some(v3dShown)) ui.v3dHide.clear();
}
function v3dOnly(id) { ui.v3dHide = new Set(id === 'all' ? [] : P.floors.filter(f => f.id !== id).map(f => f.id)); v3dPrune(); }
function v3dToggle(id, on) {
  if (on) ui.v3dHide.delete(id);
  else if (P.floors.filter(v3dShown).length > 1) ui.v3dHide.add(id); // son görünen kat kapatılamaz
  v3dPrune();
}
// görünürlük değişti: yürüyen gizlenen kattaysa görünen bir kata geçer, sahne yeniden kurulur
function v3dApply() {
  sync3DFloors();
  if (T3 && T3.walk && !v3dShown(P.floors[T3.walk.fi] || {})) walkToFloor(walkFloorIdx());
  if (T3 && ui.view3d) build3D(true);
}
/* 3B detay seviyesi: 'auto' (varsayılan) yoğun planlarda (DET3D_AUTO puanı üstü) parça ayrıntılarını, kenar çizgilerini,
   yüzey dokularını ve lamba gölgelerini kapatır; 'high' her zaman detaylı, 'fast' her zaman sade. Tarayıcıya özel (localStorage['fp_det3d']), P'ye yazılmaz. */
const DET3D_AUTO = 3000, DET3D_MODES = ['auto', 'high', 'fast'];
function det3DMode() {
  if (ui.det3d === undefined) { let v = null; try { v = localStorage.getItem('fp_det3d'); } catch (_) { } ui.det3d = DET3D_MODES.includes(v) ? v : 'auto'; }
  return ui.det3d;
}
function det3DFor(nObj) { const m = det3DMode(); return m === 'high' ? 1 : m === 'fast' ? 0 : nObj < DET3D_AUTO ? 1 : 0; }
function setDet3D(m) {
  if (!DET3D_MODES.includes(m) || m === det3DMode()) return;
  ui.det3d = m; try { localStorage.setItem('fp_det3d', m); } catch (_) { }
  if (T3 && ui.view3d) build3D(true);
}
function v3dListHtml() {
  const fl = P.floors, one = fl.filter(v3dShown).length < 2;
  return fl.map((f, i) => ({ f, i })).reverse().map(({ f, i }) => `<label><input type="checkbox" data-vf="${esc(f.id)}" ${v3dShown(f) ? 'checked' : ''} ${one && v3dShown(f) ? 'disabled' : ''}> ${esc(f.name || L('Kat', 'Floor') + ' ' + (i + 1))}</label>`).join('')
    + `<button class="btn sm" type="button" data-vfall>${L('🏢 Tümünü göster', '🏢 Show all')}</button>`
    + `<label class="v3dDet" title="${L('Otomatik: büyük planlarda ve uzaktaki eşyalarda hız için eşyalar sadeleşir (kutuya yakın görünür). Yüksek: yakın ya da uzak, her zaman tüm ayrıntılar (yavaş olabilir).', 'Auto: on large plans, and for far-away items, furniture is simplified for speed (it looks box-like). High: always full detail, near or far (may be slow).')}">⚙ ${L('3B detay', '3D detail')}
      <select data-vdet>${DET3D_MODES.map(m => `<option value="${m}" ${det3DMode() === m ? 'selected' : ''}>${{ auto: L('Otomatik', 'Auto'), high: L('Yüksek', 'High'), fast: L('Hızlı (sade)', 'Fast (simple)') }[m]}</option>`).join('')}</select></label>`;
}
function v3dListToggle(open) {
  let el = document.getElementById('v3dFloorList');
  if (open == null) open = !el || el.style.display === 'none';
  if (!open) { if (el) el.style.display = 'none'; return; }
  if (!el) {
    el = document.createElement('div'); el.id = 'v3dFloorList'; el.className = 'ctl3d'; $('#v3d').appendChild(el);
    el.addEventListener('change', e => { if (e.target.closest('[data-vdet]')) { setDet3D(e.target.value); return; } const t = e.target.closest('[data-vf]'); if (t) { v3dToggle(t.dataset.vf, t.checked); v3dApply(); } });
    el.addEventListener('click', e => { if (e.target.closest('[data-vfall]')) { v3dOnly('all'); v3dApply(); } });
    window.addEventListener('pointerdown', e => { if (!e.target.closest('#v3dFloorList, #b3dFloors')) v3dListToggle(false); });
  }
  el.innerHTML = v3dListHtml(); el.style.display = '';
}
function sync3DFloors() {
  const lbl = $('#lbl3dFloor'), selEl = $('#s3dFloor'); if (!lbl || !selEl) return;
  lbl.textContent = L('Kat', 'Floor');
  const fl = P && P.floors ? P.floors : [];
  v3dPrune();
  const shown = fl.filter(v3dShown), custom = shown.length > 1 && shown.length < fl.length;
  const opts = `<option value="all">${L('🏢 Tüm katlar', '🏢 All floors')}</option>` + (custom ? `<option value="custom">☑ ${shown.length} / ${fl.length} ${L('kat', 'floors')}</option>` : '')
    + fl.map((f, i) => `<option value="${f.id}">${esc(f.name || L('Kat', 'Floor') + ' ' + (i + 1))}</option>`).join('');
  if (selEl.dataset.opts !== opts) { selEl.dataset.opts = opts; selEl.innerHTML = opts; }
  selEl.value = shown.length === fl.length ? 'all' : custom ? 'custom' : shown[0].id; // tek kat görünüyorsa o kat seçili
  const lst = document.getElementById('v3dFloorList'); if (lst && lst.style.display !== 'none') lst.innerHTML = v3dListHtml();
  if ($('#b3dFloors')) $('#b3dFloors').classList.toggle('on', shown.length !== fl.length);
}
/* 2B ⇄ 3B kamera hafızası (issue #37). 2B'de aynı yere bakıyorsak kullanıcının
   bıraktığı 3B kamera korunur; belirgin biçimde başka bir yere kaydıysa ya da
   yeni bir nesne seçiliyse kamera 2B'de bakılan alana taşınır. */
const CAM_KEEP_RADIUS = 200; // cm — 2B merkezi bu kadar kayarsa kamera yeniden yönlenir
/** Aynı 2B noktası (± CAM_KEEP_RADIUS) + aynı seçim => kullanıcının bıraktığı 3B kamera korunur. */
function keepCam3D(t3, c, focus, selKey) {
  const moved = !t3.center2d || dist(t3.center2d, c) > CAM_KEEP_RADIUS;
  return !!t3.lastCam && !moved && !(focus.sel && selKey !== (t3.selKey || ''));
}

/** 2B tuvalin merkezindeki dünya koordinatı (cm). */
function view2DCenter() {
  const z = Math.max(view.z, 0.01);
  return { x: (cv.clientWidth / 2 - view.x) / z, y: (cv.clientHeight / 2 - view.y) / z };
}
/** 3B kameranın hedefleyeceği nokta: seçim varsa sınırlayıcı kutu, yoksa tuval merkezi. */
function view3DFocus() {
  const os = selObjs(), b = os.length ? selectionBounds(os) : null;
  if (b) return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, span: Math.max(b.x1 - b.x0, b.y1 - b.y0), sel: true };
  // span = 2B'de görünen dünyanın yarıçapı: yakınlaştıkça 3B kamera da yaklaşır
  const c = view2DCenter();
  return { x: c.x, y: c.y, span: Math.max(cv.clientWidth, cv.clientHeight) / 2 / Math.max(view.z, 0.01), sel: false };
}
/** Kamerayı 2B'de bakılan alana yerleştirir (varsayılan uzak tepe noktası yerine). */
function orient3DFrom2D(fo) {
  if (!T3 || !T3.cam || !T3.ctl) return;
  const f = fo || view3DFocus(), fit = T3.fit || {};
  let tx = f.x, tz = f.y;
  // 2B'de çok uzağa kaydırılmış olsa bile plan kadrajda kalsın
  if (fit.x0 != null) {
    const px = Math.max(200, (fit.x1 - fit.x0) * 0.35), pz = Math.max(200, (fit.z1 - fit.z0) * 0.35);
    tx = clamp(tx, fit.x0 - px, fit.x1 + px); tz = clamp(tz, fit.z0 - pz, fit.z1 + pz);
  }
  // seçili nesne çerçevelenir; seçim yoksa 2B görüş alanı kadar yaklaşılır
  const span = f.sel ? Math.max(f.span, 240) : clamp(f.span * 0.85, 200, Math.max(300, (fit.sz || 2000) * 2.2));
  const d = clamp(span * 1.55, 300, 6000);
  // 2B'de hangi kattaysak 3B'de de o seviyeye bak (kat seçici tek katı zemine indirir)
  const elev = v3dElev(fi);
  T3.ctl.target.set(tx, elev + 80, tz);
  T3.cam.position.set(tx + d * 0.62, elev + 80 + d * 0.92, tz + d * 0.9);
  T3.ctl.update(); fitOrtho();
}
function syncViewSwitch() {
  $('#b2d').classList.toggle('on', !ui.view3d && !ui.outline);
  const bCad = $('#bCad'); if (bCad) bCad.classList.toggle('on', !ui.view3d && !!ui.outline);
  $('#b3d').classList.toggle('on', !!ui.view3d);
  const bElev = $('#bElev'); if (bElev) bElev.classList.toggle('on', !!ui.viewElev);
  const chk = $('#cOutline'); if (chk) chk.checked = !!ui.outline;
}
function setOutline(on) {
  ui.outline = !!on;
  if (ui.view3d) show3D(false);
  else { syncViewSwitch(); render(); }
}
function show3D(on) {
  if (on && (!window.THREE || !THREE.OrbitControls)) { toast(L('3B için internet bağlantısı gerekli (Three.js yüklenemedi)', 'Internet connection required for 3D (Three.js failed to load)')); return; }
  if (!on) stopWalkPick();
  let fromElev = null;
  if (on && ui.viewElev) { fromElev = archState().key; showElev(false, null, true); }
  ui.view3d = on; keys3D.clear(); $('#v3d').style.display = on ? 'block' : 'none'; syncViewSwitch();
  $('#zoomctl').style.display = on ? 'none' : ''; updateTools(); syncExportTitles();
  if (on) {
    init3D();
    watchBattery3D(); applyLowPower3D();
    const focus = view3DFocus(), c = view2DCenter(), selKey = sel.slice().sort().join(',');
    const keep = keepCam3D(T3, c, focus, selKey);
    T3.selKey = selKey;
    if (keep) { T3.cam.position.copy(T3.lastCam.pos); T3.ctl.target.copy(T3.lastCam.target); }
    build3D(keep);
    if (fromElev) {
      const [ek, eid] = fromElev.split(':');
      if (ek === 'elev' && ELEV_DIRS[eid]) set3DCam(eid);
      else if (ek === 'sec') { const sc = findAnyFloor(eid); if (sc && sc.kind === 'section') lookAtSection(sc.o); else if (!keep) orient3DFrom2D(focus); }
    } else if (!keep) orient3DFrom2D(focus);
    T3.center2d = c;
    T3.lastT = 0; T3.run = true; loop3D();
  } else if (T3) {
    restoreCutaway3D();
    resetNavDpr3D();
    exitWalk(true); // yürüme modundan çıkılır: saklanan kamera yörünge kamerasıdır
    // 2B'ye dönerken bırakılan kamera: bir sonraki girişte aynen geri gelir
    T3.lastCam = { pos: T3.cam.position.clone(), target: T3.ctl.target.clone() };
    T3.run = false;
    fp3DPreview(); render(); // 3B araç önizlemesi gizlenir; 2B tuval 3B'de değişen planı ve ölçeği yeniden çizer
  }
  if (on && ui.view3d) tourCheck(); // #197
}
let enter3DWait = null;
// 3B'ye kullanıcı girişi: sıcak ve bu plan için kurulmuşsa hemen, değilse "hazırlanıyor" perdesiyle (çift tık iki kez kurmaz)
function enter3DBusy() {
  if (ui.view3d) return Promise.resolve();
  if (enter3DWait) return enter3DWait; // çift tık: aynı bekleyen giriş
  // sıcak + bu plan + bu içerik sürümü için kurulmuşsa yeniden kurma ucuz (GPU önbelleği): perdesiz
  if (T3 && T3.warm && T3.builtFor === P && T3.builtRev === terrRev) { show3D(true); return Promise.resolve(); }
  return (enter3DWait = withBusy(L('3B model hazırlanıyor…', 'Preparing the 3D model…'), () => { if (!ui.view3d) show3D(true); }).finally(() => { enter3DWait = null; }));
}
// Kullanıcı eylemi 3B gerektiriyorsa: önce (gerekirse perdeyle) 3B'ye gir, sonra eylemi çalıştır
function with3D(fn) {
  if (ui.view3d) return fn();
  return enter3DBusy().then(() => { if (ui.view3d) return fn(); });
}
const RCLICK_3D_MAX_DIST = 5;
function can3DRightClick(st) {
  return !!(st && st.view3d && !st.walk && !st.walkPick && !st.place3d && !st.fp3d);
}
function track3DRightMove(down, pt, maxDist = RCLICK_3D_MAX_DIST) {
  if (down && !down.dragged && Math.hypot(pt.x - down.x, pt.y - down.y) > maxDist) down.dragged = true;
  return down;
}
function is3DShortRightClick(down, up, maxDist = RCLICK_3D_MAX_DIST) {
  return !!(down && up && !down.dragged && Math.hypot(up.x - down.x, up.y - down.y) <= maxDist);
}
function init3D() {
  if (T3) { resize3D(); return; }
  const initLow = lowPower3D();
  const el = $('#v3d'), r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(initLow ? 1 : 2, window.devicePixelRatio || 1)); el.appendChild(r.domElement);
  // sahneyi değiştirebilecek her girdi bir sonraki kareyi çizdirir (boşta fare gezdirme gereksiz çizim yapmaz)
  for (const ev of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchmove', 'touchend', 'wheel', 'keydown', 'keyup', 'input', 'change']) window.addEventListener(ev, req3D, { capture: true, passive: true });
  window.addEventListener('pointermove', e => { if (e.buttons || (T3 && T3.walk && T3.walk.drag) || place3DOn() || fp3DOn() || ui.walkPick) req3D(); }, { capture: true, passive: true });
  // yumuşak gölgeler + sinematik ton eşleme (r128 API'si)
  if (THREE.PCFSoftShadowMap) { r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; }
  r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; // durağan gölgeler (#128): plan bakarken değişmez; yalnızca değişince markShadows()
  if (THREE.sRGBEncoding) r.outputEncoding = THREE.sRGBEncoding;
  if (THREE.ACESFilmicToneMapping) { r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; }
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xdbe5f1); scene.autoUpdate = false; // durağan sahne matrisleri yalnızca değişince güncellenir
  const cam = new THREE.PerspectiveCamera(CAM_FOV, 1, 10, 50000);
  // paralel izdüşüm (#74): görünüş / kesit / izometri; çerçeve fitOrtho() ile perspektifin hedefteki boyutuna eşlenir
  const ocam = new THREE.OrthographicCamera(-500, 500, 500, -500, -40000, 60000);
  // 3B mobilya etkileşimi: OrbitControls'ten ÖNCE kaydedilir ki sürüklerken yörünge devre dışı kalabilsin
  let d3 = null;
  const ray3 = e => {
    T3.cam.updateMatrixWorld(); if (T3.sceneDirty) { scene.updateMatrixWorld(true); T3.sceneDirty = false; } // rAF durmuşsa da matrisler taze olsun (arka plan sekmesi/etkileşim)
    const rect = r.domElement.getBoundingClientRect();
    return camRay(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1));
  };
  const hit3m = rc => rc.intersectObjects(scene.children, true).filter(h => h.object.isMesh && isShown3D(h.object));
  const floorPlane = elev => new THREE.Plane(new THREE.Vector3(0, 1, 0), -elev);
  r.domElement.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !ui.view3d) return;
    if (T3 && T3.walk) { T3.walk.drag = { x: e.clientX, y: e.clientY }; return; } // yürüme (#46): sürükle = etrafa bak
    if (fp3DOn()) { e.stopImmediatePropagation(); e.preventDefault(); fp3DDown(e); return; } // sol çubuk aracı: tık / sürükle araca gider, yörünge başlamaz
    if (place3DOn()) return; // 3B yerleştirme: sürükle = yörünge, tık (pointerup) = yerleştir
    const rc = ray3(e);
    if (T3.arr && tool === 'select' && T3.arr.meshes[0] && T3.arr.meshes[0].userData.slabArrow) { // döşeme okları (#235): üst / alt yüzü ya da tüm döşemeyi dikey sürükle
      const ah = rc.intersectObjects(T3.arr.meshes, false)[0], fd = ah && findAnyFloor(ah.object.userData.slabArrow);
      if (fd && fd.kind === 'slab') {
        e.stopImmediatePropagation(); e.preventDefault();
        const n = new THREE.Vector3(); T3.cam.getWorldDirection(n); n.y = 0; if (n.lengthSq() < 1e-4) n.set(0, 0, 1); n.normalize(); // kameraya bakan düşey düzlem
        const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, ah.point);
        d3 = { slab: true, mode: ah.object.userData.arrow, id: fd.o.id, pl, y0: ah.point.y, sx: e.clientX, sy: e.clientY, moved: false, locked: 0, o0: { off: +fd.o.off || 0, t: +fd.o.t || 20, hadT: fd.o.t != null }, bt: 0 };
        return;
      }
    }
    if (T3.arr && tool === 'select') { // boyut oku: o kenarı sürükle, karşı kenar yerinde kalır
      const ah = rc.intersectObjects(T3.arr.meshes, false)[0], fd = ah && findAnyFloor(ah.object.userData.furnArrow);
      const p0 = new THREE.Vector3(), elev = ah ? ah.object.position.y : 0; // sürükleme düzlemi okun yüksekliğinde
      if (fd && fd.kind === 'furn' && rc.ray.intersectPlane(floorPlane(elev), p0)) {
        e.stopImmediatePropagation(); e.preventDefault();
        const key = ah.object.userData.arrow, o0 = JSON.parse(JSON.stringify(fd.o));
        d3 = { rs: key, id: fd.o.id, elev, sx: e.clientX, sy: e.clientY, moved: false, locked: 0, grab: furnLocalAlong(o0, key, p0.x, p0.z) - o0[key[0]] / 2,
          orig: new Map([[fd.o.id, o0]]), members: [fd.o.id], conn: [], pins: [] };
        return;
      }
    }
    const hits = hit3m(rc);
    if (!hits.length) return;
    // en yakın mesh kazanır: duvar/döşeme arkasındaki mobilya seçilmez (örtücüye saygı)
    let cur = hits[0].object;
    while (cur && !(cur.userData && (cur.userData.furnId || cur.userData.opId))) cur = cur.parent;
    if (!cur) return;
    if (!pickable(cur.userData.opId || cur.userData.furnId)) return; // kilitli katman (#32): yörünge serbest
    if (cur.userData.opId) {
      // kapı/pencere (#29, #181): Shift+tık = çoklu seçime ekle/çıkar; tık = seç (kapıda aç/kapa), sürükle = duvar boyunca kaydır
      const fo = findAnyFloor(cur.userData.opId), wd = fo && fo.kind === 'op' && fo.floor.walls.find(w => w.id === fo.o.wall);
      if (!wd) return;
      e.stopImmediatePropagation(); // orbit başlamasın
      if (e.shiftKey) {
        if (!sel.length) followSelFloor(fo);
        sel = toggleSel3D(sel, [fo.o.id], true); refresh(); refreshSel3D();
        return;
      }
      sel = [fo.o.id]; followSelFloor(fo);
      const p0 = opDragHit(rc.ray, wd, cur.userData.elev || 0);
      d3 = { op: true, id: fo.o.id, wallId: wd.id, elev: cur.userData.elev || 0, sx: e.clientX, sy: e.clientY, moved: false, alt: e.altKey, d0: fo.o.d, t0: p0 ? p0.t : null, locked: isLocked(fo.o) };
      refreshSel3D(); renderProps();
      return;
    }
    const fd = findAnyFloor(cur.userData.furnId);
    if (!fd || fd.kind !== 'furn') return;
    const o = fd.o, elev = cur.userData.elev || 0, p0 = new THREE.Vector3();
    if (!rc.ray.intersectPlane(floorPlane(elev), p0)) return;
    e.stopImmediatePropagation(); // orbit başlamasın
    if (e.shiftKey) {
      const tids = o.grp && !e.altKey && !grpEditing(o) ? groupMemberIdsAny(o.grp) : [o.id];
      if (!sel.length) followSelFloor(fd);
      sel = toggleSel3D(sel, tids, true); refresh(); refreshSel3D();
      return;
    }
    sel = o.grp && !grpEditing(o) ? groupMemberIdsAny(o.grp) : [o.id]; followSelFloor(fd);
    d3 = { id: o.id, elev, sx: e.clientX, sy: e.clientY, moved: false, alt: e.altKey, offX: p0.x - o.x, offZ: p0.z - o.y,
      orig: new Map(sel.map(sid => { const fo = findAnyFloor(sid)?.o; return [sid, fo ? JSON.parse(JSON.stringify(fo)) : null]; })),
      members: sel.slice(), conn: [], pins: [] };
    d3.locked = d3.members.filter(sid => isLocked(findAnyFloor(sid)?.o)).length;
    // 2B ile aynı davranış: seçili duvarların bitişik uçları da birlikte taşınır (kat başına)
    const sws = d3.members.map(sid => findAnyFloor(sid)).filter(x => x && x.kind === 'wall');
    for (const sw of sws) {
      const sset = new Set(sws.filter(s => s.floorIdx === sw.floorIdx).map(s => s.o.id));
      const ends = Array.isArray(sw.o.angles) && sw.o.angles.length ? [wallPivot(sw.o)] : ['a', 'b'];
      for (const w of sw.floor.walls) {
        if (sset.has(w.id)) continue;
        for (const e2 of ['a', 'b']) for (const se of ends) if (dist(w[e2], sw.o[se]) < 1) d3.conn.push({ w, e: e2, o: { x: w[e2].x, y: w[e2].y } });
      }
    }
    // menteşeli duvar pimleri de sürüklemeyi izlesin
    const dragWalls = new Set([...sws.map(s => s.o.id), ...d3.conn.map(c => c.w.id)]);
    for (const c of scene.children) if (c.isMesh && c.userData.wallId && dragWalls.has(c.userData.wallId)) d3.pins.push({ m: c, x: c.position.x, z: c.position.z });
    refreshSel3D(); renderProps();
  });
  window.addEventListener('pointermove', e => {
    if (T3 && T3.walk && T3.walk.drag) { walkLook(e.clientX - T3.walk.drag.x, e.clientY - T3.walk.drag.y); T3.walk.drag = { x: e.clientX, y: e.clientY }; return; }
    if (!d3) return;
    if (!d3.moved && Math.hypot(e.clientX - d3.sx, e.clientY - d3.sy) < 4) return;
    if (d3.locked) { if (!d3.moved) lockToast(+d3.locked); d3.moved = true; return; } // kilitli: seçili kalır, taşınmaz
    d3.moved = true;
    if (d3.slab) { // döşeme dikey sürükleme (#235): yerinde önizleme, sahne en çok ~150 ms'de bir yeniden kurulur (üstündeki eşya izlesin)
      const fo = findAnyFloor(d3.id)?.o, p = new THREE.Vector3(); if (!fo || !ray3(e).ray.intersectPlane(d3.pl, p)) return;
      const r2 = slabVDrag(d3.o0, d3.mode, p.y - d3.y0, ui.snap && !e.shiftKey ? 5 : 0);
      fo.off = r2.off; fo.t = r2.t;
      const m = T3.scene.children.find(c => c.isMesh && c.userData && c.userData.slabId === fo.id);
      if (m && m.geometry && m.geometry.type === 'ExtrudeGeometry' && slabP(fo).st === 'solid') {
        if (d3.base == null) d3.base = m.position.y - d3.o0.off; m.position.y = d3.base + r2.off; m.scale.y = r2.t / (d3.built || clamp(d3.o0.t, 5, 100)); m.updateMatrixWorld(true);
        if (T3.arr) { const top = m.position.y, th = r2.t; for (const a of T3.arr.meshes) { const k = a.userData.arrow; a.position.y = k === 'top' ? top + (a.geometry.parameters.height || 20) * 0.67 : k === 'bot' ? top - th - (a.geometry.parameters.height || 20) * 0.67 : top - th / 2; } }
        for (const h of h3) h.update(); markScene3D(); markShadows();
      }
      showSlabTip(e, fo);
      if (!d3.bt) d3.bt = setTimeout(() => { if (d3) { d3.bt = 0; d3.built = clamp(+fo.t || 20, 5, 100); } if (T3 && ui.view3d) build3D(true); }, 150);
      return;
    }
    if (d3.op) {
      const fo = findAnyFloor(d3.id), w = fo && fo.floor.walls.find(x => x.id === d3.wallId); if (!w || d3.t0 == null) return;
      const p = opDragHit(ray3(e).ray, w, d3.elev); if (!p) return;
      const L = wallLen(w); let d = d3.d0 + p.t - d3.t0;
      if (ui.snap && !e.shiftKey) d = rnd(d, 5);
      fo.o.d = clamp(d, Math.min(fo.o.w / 2, L / 2), Math.max(L - fo.o.w / 2, L / 2));
      schedBuild3D(); return;
    }
    if (d3.rs) { // boyut oku: yerinde önizleme (grup ölçeği), bırakınca sahne yeniden kurulur
      const fo = findAnyFloor(d3.id)?.o, o0 = d3.orig.get(d3.id), p = new THREE.Vector3();
      if (!fo || !o0 || !ray3(e).ray.intersectPlane(floorPlane(d3.elev), p)) return;
      furnResizeSide(fo, o0, d3.rs, furnLocalAlong(o0, d3.rs, p.x, p.z) - d3.grab, ui.snap && !e.shiftKey ? 5 : 1);
      const g = T3.scene.children.find(c => c.userData && c.userData.furnId === fo.id); unInst3D(g);
      if (g) { g.position.x = fo.x; g.position.z = fo.y; g.scale.set(fo.w / o0.w, 1, fo.d / o0.d); g.updateMatrixWorld(true); }
      if (T3.arr) { const sp = furnArrowSpots(fo, T3.arr.meshes[0].geometry.parameters.height * 0.8); T3.arr.meshes.forEach((m, i) => { m.position.x = sp[i].x; m.position.z = sp[i].y; }); }
      for (const h of h3) h.update();
      showSizeTip(e, fo, d3.rs); markScene3D(); markShadows(); return;
    }
    const o = findAnyFloor(d3.id)?.o; if (!o) { d3 = null; return; }
    const p = new THREE.Vector3();
    if (!ray3(e).ray.intersectPlane(floorPlane(d3.elev), p)) return;
    let nx = p.x - d3.offX, ny = p.z - d3.offZ;
    if (ui.snap && !e.shiftKey) { const sp = snapToGrid({ x: nx, y: ny }); nx = sp.x; ny = sp.y; }
    const o0 = d3.orig.get(d3.id), dx = nx - o0.x, dy = ny - o0.y;
    for (const sid of d3.members) {
      const fd = findAnyFloor(sid); if (!fd) continue;
      const fo = fd.o, g0 = d3.orig.get(sid); if (!g0) continue;
      if (fd.kind === 'furn' || fd.kind === 'text') { fo.x = g0.x + dx; fo.y = g0.y + dy; }
      else if (AB_KINDS.has(fd.kind)) { fo.a = { x: g0.a.x + dx, y: g0.a.y + dy }; fo.b = { x: g0.b.x + dx, y: g0.b.y + dy }; }
      else if (PTS_KINDS.has(fd.kind)) { fo.pts = g0.pts.map(q => ({ x: q.x + dx, y: q.y + dy })); xfHp(fo, g0, q => ({ x: q.x + dx, y: q.y + dy })); } // oda/poligon da grupsa birlikte
    }
    for (const c of d3.conn) c.w[c.e] = { x: c.o.x + dx, y: c.o.y + dy }; // bitişik duvar uçları (2B davranışı)
    for (const sid of d3.members) {
      const fd = findAnyFloor(sid); if (!fd) continue;
      const g = T3.scene.children.find(c => c.userData && (c.userData.furnId === sid || c.userData.wallId === sid));
      if (!g) continue;
      const fo = fd.o;
      if (fd.kind === 'furn') { unInst3D(g); g.position.set(fo.x, d3.elev, fo.y); }
      else if (fd.kind === 'wall') g.position.set((fo.a.x + fo.b.x) / 2, d3.elev, (fo.a.y + fo.b.y) / 2);
      g.updateMatrixWorld(true);
    }
    for (const c of d3.conn) { const g2 = T3.scene.children.find(ch => ch.userData && ch.userData.wallId === c.w.id); if (g2 && !g2.isMesh) { g2.position.set((c.w.a.x + c.w.b.x) / 2, g2.position.y, (c.w.a.y + c.w.b.y) / 2); g2.updateMatrixWorld(true); } }
    for (const pn of d3.pins) { pn.m.position.x = pn.x + dx; pn.m.position.z = pn.z + dy; }
    for (const h of h3) h.update();
    markScene3D(); markShadows(); // sürüklenen eşyanın gölgesi onu izlesin (#128)
  });
  window.addEventListener('pointerup', e => {
    if (T3 && T3.walk) T3.walk.drag = null;
    if (!d3 || e.button !== 0) return;
    if (d3.slab) { // döşeme dikey sürükleme bitti (#235): tek commit, panel ve 2B / kesit eşitlenir
      const { id, moved, bt, o0 } = d3; d3 = null; clearTimeout(bt); showSlabTip(null);
      const fd = findAnyFloor(id);
      if (moved && fd) { if (fd.o.t === o0.t && !o0.hadT) delete fd.o.t; commit(); refresh(); build3D(true); }
      return;
    }
    if (d3.op) {
      const { id, moved, alt } = d3; d3 = null;
      const fd = findAnyFloor(id); if (!fd) return;
      if (moved) { commit(); refresh(); build3D(true); return; }
      const o = fd.o;
      if (!alt && isDoorOp(o)) toggleDoor3D(o); // Alt+tık: açmadan yalnızca seç
      else { refresh(); refreshSel3D(); }
      return;
    }
    if (d3.rs) { const { moved } = d3; d3 = null; showSizeTip(null); if (moved) { commit(); refresh(); build3D(true); } return; } // boyut oku bırakıldı
    const { id, moved, alt } = d3, d3o = d3.orig; d3 = null;
    const fd = findAnyFloor(id); if (!fd || fd.kind !== 'furn') return;
    if (moved) {
      if (sel.length === 1 && fd.floorIdx === fi) { // 2B ile aynı: yakın duvara yapış / merdiven kapıya ya da duvar arasına (yalnızca kendi katında)
        const o = fd.o, g0 = d3o && d3o.get(id);
        if (!(o.k === 'stairs' && ui.snap && !e.shiftKey && stairSnap(o, { x: o.x, y: o.y }, { prefRot: g0 ? g0.rot : o.rot }))) magnet(o);
      }
      commit(); refresh();
      schedBuild3D(); // tutkal/rotasyon/pin değişimi olabilir -> sahne tazelensin
    } else { if (!alt && isLit(fd.o) && sel.length === 1) { toggleLight3D(fd.o); return; } if (!alt && fd.floorIdx === fi && fd.o.grp && !grpEditing(fd.o) && cycleGroupVars(fd.o.grp)) return; refresh(); refreshSel3D(); } // ışık: tık = aç / kapa (#121), Alt = yalnızca seç // düz tık: pointerdown'daki seçim (grup/tek) korunur
  });
  // Tekerlek (perspektif): imlecin altındaki yüzeye doğru yaklaş. OrbitControls hedefe uzaklığı oranla küçültür; yakında
  // adım sıfıra yaklaşır ve "sonsuz yakınlaştırma"da takılır. Burada adım imleçteki yüzeye uzaklıktan gelir, dönüş merkezi
  // aynı bakış çizgisinde öne taşınır (görüntü dönmez), en az birkaç cm ilerlenir: duvara kadar ve içinden geçilebilir.
  // OrbitControls'ten ÖNCE kaydedilir ki onun tekerlek işleyicisi çalışmasın. Paralel izdüşümde OrbitControls zoom'u kalır.
  let zHit = null;
  r.domElement.addEventListener('wheel', e => {
    if (!T3 || T3.walk || !T3.cam.isPerspectiveCamera || !ui.view3d || !e.deltaY) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const cam = T3.cam, t = T3.ctl.target, now = performance.now(), rc = ray3(e), dir = rc.ray.direction.clone();
    let dh = null;
    if (zHit && now - zHit.t < 150 && Math.hypot(e.clientX - zHit.x, e.clientY - zHit.y) < 4) dh = zHit.d; // tekerlek patlaması: tek ışın
    else {
      const h = rc.intersectObjects(scene.children, true).find(q => q.object.isMesh && isShown3D(q.object) && !q.object.userData.fpDecal && !(q.object.material && q.object.material.isShaderMaterial));
      dh = h ? h.distance : null;
    }
    const dT = cam.position.distanceTo(t), ref = dh !== null ? (e.deltaY > 0 ? Math.max(dh, dT) : dh) : dT; // uzaklaşırken en az merkeze uzaklık kadar
    const n = clamp(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1) / 100, -3, 3); // + = uzaklaş
    let mv = n < 0 ? Math.max(ref * (1 - Math.pow(0.82, -n)), 8 * -n) : -Math.min(ref * (Math.pow(1 / 0.82, n) - 1), Math.max(0, 40000 - dT));
    if (n < 0 && dh !== null && dh > 30) mv = Math.min(mv, dh - 20); // yüzeyin önünde dur; çok yakındaysa içinden geç
    if (dir.y < 0 && cam.position.y + dir.y * mv < 10) mv = Math.max(0, (cam.position.y - 10) / -dir.y); // zeminin altına inme
    const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
    const cos = Math.max(0.05, dir.dot(fwd));
    cam.position.addScaledVector(dir, mv);
    let nd = Math.max(30, dT - mv * cos);                                  // dönüş merkezi: aynı dünya noktası…
    if (mv > 0 && dh !== null) nd = Math.max(30, Math.min(nd, (dh - mv) * cos)); // …ya da imleçteki yüzeyin derinliği
    t.copy(cam.position).addScaledVector(fwd, nd);
    zHit = dh === null ? null : { t: now, x: e.clientX, y: e.clientY, d: Math.max(0, dh - mv) };
    if (typeof collabStopFollow === 'function') collabStopFollow(true);
    noteNav3D(); T3.ctl.update(); req3D();
    if (typeof collabSendPresence === 'function' && typeof collab !== 'undefined' && collab.room && collab.peers.size && !collab.followApplying) collabSendPresence(false);
  }, { passive: false });
  const ctl = new THREE.OrbitControls(cam, r.domElement); ctl.enableDamping = true; ctl.maxPolarAngle = ORBIT_MAX_POLAR;
  ctl.addEventListener('start', () => {
    if (typeof collabStopFollow === 'function') collabStopFollow(true);
    if (ui.view3d && ui.live3d && !ui.shot) { T3.ctlUser = true; noteNav3D(); }
  });
  ctl.addEventListener('change', () => {
    if (ui.view3d && ui.live3d && !ui.shot && T3.ctlUser) noteNav3D();
    if (ui.view3d && typeof collabSendPresence === 'function' && typeof collab !== 'undefined' && collab.room && collab.peers.size && !collab.followApplying) collabSendPresence(false);
  });
  let downPt = null, rDownPt = null;
  const rclick3dState = () => ({ view3d: ui.view3d, walk: !!(T3 && T3.walk), walkPick: !!ui.walkPick, place3d: place3DOn(), fp3d: fp3DOn() });
  // 3B dokunmatik iki parmak (#80): ikinci parmak indiğinde tek parmakla başlamış mobilya/açıklık sürüklemesini iptal et ki OrbitControls yakınlaştırabilsin
  r.domElement.addEventListener('touchstart', e => {
    if (!e.touches || e.touches.length < 2) return;
    downPt = null; rDownPt = null;
    if (T3 && T3.walk) T3.walk.drag = null;
    if (!d3) return;
    if (d3.moved) {
      if (d3.slab) {
        const fo = findAnyFloor(d3.id); clearTimeout(d3.bt); showSlabTip(null);
        if (fo) { fo.o.off = d3.o0.off; if (d3.o0.hadT) fo.o.t = d3.o0.t; else delete fo.o.t; build3D(true); }
      } else if (d3.op) {
        const fo = findAnyFloor(d3.id);
        if (fo && d3.d0 != null) { fo.o.d = d3.d0; schedBuild3D(); }
      } else if (d3.orig) {
        for (const sid of d3.members) {
          const fd = findAnyFloor(sid), g0 = d3.orig.get(sid);
          if (fd && g0) Object.assign(fd.o, JSON.parse(JSON.stringify(g0)));
        }
        if (d3.conn) for (const c of d3.conn) c.w[c.e] = { x: c.o.x, y: c.o.y };
        schedBuild3D();
      }
    }
    d3 = null;
  }, { passive: true });
  r.domElement.addEventListener('contextmenu', e => e.preventDefault());
  r.domElement.addEventListener('pointerdown', e => {
    if (e.button === 0) downPt = { x: e.clientX, y: e.clientY };
    else if (e.button === 2) rDownPt = can3DRightClick(rclick3dState()) ? { x: e.clientX, y: e.clientY, dragged: false, alt: e.altKey, shift: e.shiftKey } : null;
  });
  window.addEventListener('pointermove', e => { if (rDownPt) track3DRightMove(rDownPt, { x: e.clientX, y: e.clientY }); });
  window.addEventListener('pointercancel', () => { rDownPt = null; });
  r.domElement.addEventListener('pointermove', e => { if (ui.walkPick && !e.buttons) walkPickMove(e); }); // 👁: yürüme başlangıç işareti imleci izler
  r.domElement.addEventListener('pointermove', e => { if (place3DOn() && !e.buttons) place3DMove(e); }); // hayalet imleci izler (sürüklerken değil)
  r.domElement.addEventListener('pointermove', e => { if (!fp3DDrag && !e.buttons && fp3DOn()) fp3DMoveSoon(e); }); // araç önizlemesi imleci izler
  window.addEventListener('pointermove', e => { if (fp3DDrag) fp3DMoveSoon(e); });
  window.addEventListener('pointerup', e => { if (fp3DDrag) fp3DUp(e); });
  r.domElement.addEventListener('dblclick', e => { if (fp3DOn()) fp3DCall(cvDbl, e); });
  r.domElement.addEventListener('pointerleave', () => { if (place3DOn()) { ui.ghost = null; place3DSync(); } });
  r.domElement.addEventListener('pointerup', e => {
    if (e.button === 2) {
      const rd = rDownPt; rDownPt = null;
      if (!can3DRightClick(rclick3dState()) || !is3DShortRightClick(rd, { x: e.clientX, y: e.clientY })) return;
      const hits = hit3m(ray3(e));
      const id = hits.length ? fp3DIdOf(hits[0].object) : null, fd = id && findAnyFloor(id);
      if (fd && pickable(fd.o.id)) {
        if (!rd.shift && !ui.multiSel && !sel.includes(fd.o.id)) {
          followSelFloor(fd);
          sel = (fd.o.grp && !rd.alt && !grpEditing(fd.o)) ? groupMemberIdsAny(fd.o.grp) : [fd.o.id];
          refresh(); refreshSel3D();
        }
        openCtxMenu(e, { in3d: true, ids: [fd.o.id] });
      } else {
        openCtxMenu(e, { in3d: true, ids: [] });
      }
      return;
    }
    const dp = downPt; downPt = null; // eski bir basış konumu sonraki tıkı tetiklemesin
    if (!dp || e.button !== 0 || Math.hypot(e.clientX - dp.x, e.clientY - dp.y) > 5) return;
    if (ui.walkPick) { walkPickClick(e); return; } // 👁: tıklanan noktada yürümeye başla
    if (place3DOn()) { place3DMove(e); place3DClick(); return; } // 3B yerleştirme (yürüme modunda da)
    T3.cam.updateMatrixWorld(); if (T3.sceneDirty) { scene.updateMatrixWorld(true); T3.sceneDirty = false; }
    const rect = r.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const rc = camRay(mouse);
    const hits = hit3m(rc); // kenar çizgileri (LineSegments) tık çalmasın
    if (T3.walk) { walkClick(hits.length ? hits[0].object : null, e.altKey); return; }
    if (!hits.length) {
      if (!e.shiftKey && sel.length) { sel = []; render(); refreshSel3D(); renderProps(); }
      return;
    }
    // en yakın mesh kazanır: örtücünün arkasındaki kapı/duvar tıklanamaz
    let cur = hits[0].object;
    while (cur && !cur.userData?.wallId && !cur.userData?.opId && !cur.userData?.roomId && !cur.userData?.slabId && !cur.userData?.furnId) cur = cur.parent;
    let hit3 = false;
    if (cur && (cur.userData?.opId || cur.userData?.furnId)) hit3 = true; // açıklıklar ve eşyalar pointerdown/pointerup (d3) yolunda işlenir
    else if (cur && cur.userData?.roomId) {
      // oda zemini (#66, #181): Shift+tık → çoklu seçim; Alt+tık / düz tık (düzensiz oda) → seç; düzen varsa çevir
      const fd = findAnyFloor(cur.userData.roomId);
      if (fd && fd.kind === 'room' && pickable(fd.o.id)) {
        if (e.shiftKey) {
          if (!sel.length) followSelFloor(fd);
          sel = toggleSel3D(sel, [fd.o.id], true); refresh(); refreshSel3D();
        } else if (e.altKey) {
          followSelFloor(fd); sel = [fd.o.id]; refresh(); refreshSel3D();
        } else if (fd.floorIdx === fi && fd.o.grp && !grpEditing(fd.o) && cycleGroupVars(fd.o.grp)) {
          sel = groupMemberIds(fd.o.grp); build3D(true);
        } else if (fd.floorIdx === fi && cycleRoomVars(fd.o)) {
          sel = [fd.o.id]; build3D(true);
        } else {
          followSelFloor(fd); sel = [fd.o.id]; refresh(); refreshSel3D();
        }
        hit3 = true;
      }
    }
    else if (cur && cur.userData?.slabId) {
      // serbest döşeme (#82, #181): tıkla / Shift+tık → seç; alan, kaplama, kalınlık ve kot farkı yan panelde
      const fd = findAnyFloor(cur.userData.slabId);
      if (fd && fd.kind === 'slab' && pickable(fd.o.id)) {
        if (e.shiftKey) {
          const tids = fd.o.grp && !e.altKey && !grpEditing(fd.o) ? groupMemberIdsAny(fd.o.grp) : [fd.o.id];
          if (!sel.length) followSelFloor(fd);
          sel = toggleSel3D(sel, tids, true); refresh(); refreshSel3D();
        } else {
          followSelFloor(fd);
          if (fd.o.grp && !e.altKey && !grpEditing(fd.o)) { if (cycleGroupVars(fd.o.grp)) { sel = groupMemberIdsAny(fd.o.grp); build3D(true); hit3 = true; return; } sel = groupMemberIdsAny(fd.o.grp); } // gruplu döşeme: grup seçilir / düzen değişir, Alt = tek döşeme
          else sel = [fd.o.id];
          refresh(); refreshSel3D();
        }
        hit3 = true;
      }
    }
    else if (cur && cur.userData?.wallId && findAnyFloor(cur.userData.wallId) && pickable(cur.userData.wallId)) {
      const fd = findAnyFloor(cur.userData.wallId);
      if (fd && fd.kind === 'wall' && e.shiftKey) {
        const tids = fd.o.grp && !e.altKey && !grpEditing(fd.o) ? groupMemberIdsAny(fd.o.grp) : [fd.o.id];
        if (!sel.length) followSelFloor(fd);
        sel = toggleSel3D(sel, tids, true); refresh(); refreshSel3D();
      } else if (fd && fd.kind === 'wall' && (e.altKey || grpEditing(fd.o) || (!fd.o.grp && !(Array.isArray(fd.o.angles) && fd.o.angles.length >= 2)))) {
        followSelFloor(fd); sel = [fd.o.id]; refresh(); refreshSel3D(); // düz duvar (veya Alt+tık): seç → yan panelde yükseklik/kalınlık/tür/boya (#29)
      } else if (fd && fd.kind === 'wall' && fd.o.grp) {
        followSelFloor(fd); if (cycleGroupVars(fd.o.grp)) { sel = groupMemberIdsAny(fd.o.grp); build3D(true); }
      } else if (fd && fd.kind === 'wall' && Array.isArray(fd.o.angles) && fd.o.angles.length >= 2) {
        cycleWallPos(fd.o); sel = [fd.o.id]; commit(); refresh(); build3D(true);
        toast(L(`Duvar: Konum ${fd.o.posIdx + 1}/${fd.o.angles.length} (${fd.o.angles[fd.o.posIdx]}°)`, `Wall: Position ${fd.o.posIdx + 1}/${fd.o.angles.length} (${fd.o.angles[fd.o.posIdx]}°)`));
      }
      hit3 = true;
    }
    if (!hit3 && !e.shiftKey && sel.length) { sel = []; render(); refreshSel3D(); renderProps(); } // boşluğa tıkla -> seçimi bırak
  });
  T3 = { r, scene, cam, ctl, pcam: cam, ocam, ortho: false, run: false, low: initLow }; resize3D(); window.addEventListener('resize', () => { if (T3 && ui.view3d) resize3D(); });
}
function resize3D() { req3D(); const el = $('#v3d'); T3.r.setSize(el.clientWidth, el.clientHeight); setCamAspect(T3.cam, el.clientWidth / (el.clientHeight || 1)); }
/* ---------- Perspektif / paralel (ortografik) kamera (#74) ----------
   T3.pcam (perspektif) ve T3.ocam (ortografik) aynı yörünge kontrolünü paylaşır; T3.cam etkin olanı gösterir.
   Geçişte konum, hedef ve bakış yönü korunur; ortografik çerçeve = perspektifin hedef uzaklığındaki görüntü boyutu. */
const CAM_FOV = 50;
function camAspectOf(cam) { return cam.isOrthographicCamera ? (cam.right - cam.left) / ((cam.top - cam.bottom) || 1) : cam.aspect; }
function setCamAspect(cam, a) {
  if (!(a > 0)) a = 1;
  if (cam.isOrthographicCamera) { const h = (cam.top - cam.bottom) / 2 || 500; cam.left = -h * a; cam.right = h * a; cam.top = h; cam.bottom = -h; }
  else cam.aspect = a;
  cam.updateProjectionMatrix();
}
// hedefteki görüntü yarı yüksekliği (perspektif: uzaklık · tan(fov/2); ortografik: çerçeve / zoom)
function viewHalfH(cam, dist) { return cam.isOrthographicCamera ? (cam.top - cam.bottom) / 2 / (cam.zoom || 1) : dist * Math.tan(cam.fov * Math.PI / 360); }
// ortografik çerçeveyi kameranın hedef uzaklığına göre kur (kamera ön ayarlarından sonra çağrılır)
function fitOrtho() {
  if (!T3 || !T3.ortho) return;
  const o = T3.ocam, h = Math.max(50, o.position.distanceTo(T3.ctl.target) * Math.tan(CAM_FOV * Math.PI / 360)), a = camAspectOf(o);
  o.top = h; o.bottom = -h; o.zoom = 1; setCamAspect(o, a);
}
// ışın: ortografikte kaynak kameranın çok gerisine çekilir (negatif near ile çizilen her şey tıklanabilsin)
function camRay(ndc) {
  const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, T3.cam);
  if (T3.cam.isOrthographicCamera) rc.ray.origin.addScaledVector(rc.ray.direction, -40000);
  return rc;
}
function setProjection(ortho) {
  if (!T3 || !T3.ocam) return;
  ortho = !!ortho;
  if (ortho && T3.walk) { T3.orthoAfterWalk = true; syncProjUI(); return; } // yürüme hep göz hizasında perspektif
  if (T3.ortho === ortho) { syncProjUI(); return; }
  const from = T3.cam, to = ortho ? T3.ocam : T3.pcam, t = T3.ctl.target, el = $('#v3d');
  const dist = from.position.distanceTo(t) || 1000, half = viewHalfH(from, dist), a = el && el.clientHeight ? el.clientWidth / el.clientHeight : camAspectOf(from);
  if (ortho) {
    to.position.copy(from.position); to.top = half; to.bottom = -half; to.zoom = 1;
  } else {
    // aynı görüntü boyutu: kamera hedeften fov'a göre uzaklaşır / yaklaşır, bakış yönü aynı kalır
    const dir = from.position.clone().sub(t); if (dir.lengthSq() < 1e-6) dir.set(0, 1, 1);
    to.position.copy(t).addScaledVector(dir.normalize(), clamp(half / Math.tan(to.fov * Math.PI / 360), 50, 45000));
  }
  to.up.copy(from.up); to.quaternion.copy(from.quaternion); setCamAspect(to, a);
  T3.cam = to; T3.ctl.object = to; T3.ortho = ortho; T3.ctl.update();
  syncProjUI();
}
function syncProjUI() {
  const b = $('#b3dProj'); if (!b || !T3) return;
  const o = T3.ortho || !!T3.orthoAfterWalk;
  b.classList.toggle('on', o); b.textContent = o ? '▱' : '△';
  b.title = o ? L('Paralel (ortografik) izdüşüm — perspektife geç', 'Parallel (orthographic) projection — switch to perspective') : L('Perspektif — paralel (ortografik) izdüşüme geç', 'Perspective — switch to parallel (orthographic) projection');
}
function set3DCam(kind) {
  if (!T3 || !T3.fit) return;
  if (kind !== 'eye') exitWalk(false);
  else if (!T3.walk) T3.walkSaved = { pos: T3.cam.position.clone(), target: T3.ctl.target.clone() }; // Esc buraya döner
  const f = T3.fit;
  const { cx, cz, sz, elev } = f;
  const x0 = f.x0 != null ? f.x0 : cx - sz / 2, x1 = f.x1 != null ? f.x1 : cx + sz / 2;
  const z0 = f.z0 != null ? f.z0 : cz - sz / 2, z1 = f.z1 != null ? f.z1 : cz + sz / 2;
  const w = Math.max(x1 - x0, 200), d = Math.max(z1 - z0, 200);

  if (ELEV_DIRS[kind]) { // cephe görünüşü (#31): cepheye dik, binayı çerçeveleyen kamera
    const n = ELEV_DIRS[kind]; camAlong(n, { x: (x0 + x1) / 2, y: (z0 + z1) / 2 }, n.x ? d : w, elev || P.wallH); return;
  }
  if (kind === 'iso') {
    // izometri (#74): 45° azimut (güneydoğudan), 35.26° yükseklik; paralel izdüşüme geçer (sonra perspektife de alınabilir)
    const dist = (Math.max(w, d, elev || 0) * 1.2 + 400), k = dist / Math.sqrt(3), ty = (elev || P.wallH) / 2;
    if (!T3.ortho) setProjection(true);
    T3.cam.position.set(cx + k, ty + k, cz + k);
    T3.ctl.target.set(cx, ty, cz);
  } else if (kind === 'top') {
    T3.cam.position.set(cx, elev + sz * 2.1, cz + 1);
    T3.ctl.target.set(cx, 0, cz);
  } else if (kind === 'eye') {
    // Stand in the LARGEST room and look across it — placing the camera along
    // the building axis just parks it against a partition wall.
    // (The old code sat at cz + 0.95·sz, i.e. outside the building entirely.)
    const r = eyeRoom();
    const px0 = r ? r.x0 : x0, px1 = r ? r.x1 : x1;
    const pz0 = r ? r.z0 : z0, pz1 = r ? r.z1 : z1;
    const eCx = (px0 + px1) / 2;
    const longZ = (pz1 - pz0) >= (px1 - px0);
    if (longZ) {
      T3.cam.position.set(eCx, elev + 165, pz1 - Math.min(60, (pz1 - pz0) / 4));
      T3.ctl.target.set(eCx, elev + 115, pz0 + (pz1 - pz0) * 0.35);
    } else {
      T3.cam.position.set(px1 - Math.min(60, (px1 - px0) / 4), elev + 165, (pz0 + pz1) / 2);
      T3.ctl.target.set(px0 + (px1 - px0) * 0.35, elev + 115, (pz0 + pz1) / 2);
    }
  } else {
    const dist = Math.max(w, d) * 1.15 + 300;
    T3.cam.position.set(cx + w * 0.35, elev + dist * 0.85, cz + dist);
    T3.ctl.target.set(cx, elev + 40, cz);
  }
  T3.ctl.update(); if (kind !== 'eye') fitOrtho();
  if (kind === 'eye') enterWalk(); // göz hizası = yürüme modu (#46): başlangıç noktası ve bakış yönü yukarıdan
}
/* Bounding box of the biggest room on the current floor — the best spot to stand. */
function eyeRoom() {
  const f = P && P.floors[fi];
  if (!f || !f.rooms || !f.rooms.length) return null;
  let best = null, bestArea = 0;
  for (const r of f.rooms) {
    if (!r.pts || r.pts.length < 3) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of r.pts) {
      if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
      if (p.y < z0) z0 = p.y; if (p.y > z1) z1 = p.y;
    }
    const a = (x1 - x0) * (z1 - z0);
    if (a > bestArea) { bestArea = a; best = { x0, x1, z0, z1, area: a }; }
  }
  // ignore slivers/degenerate polygons
  return best && best.area > 10000 ? best : null;
}
/* ---------- Yürüme modu (#46) ---------- */
const ORBIT_MAX_POLAR = Math.PI / 2.02;
// göz yüksekliği, gövde yarıçapı (cm), yürüme / koşma hızı (cm/s), bakış hassasiyeti (rad/px), bakış sınırı (rad)
// stepUp: en yüksek tek adım (basamak / rampa / platform), head: altı bu yüksekliğin altında kalan merdiven / platform yandan geçişi engeller
const WALK = { eye: 165, r: 20, speed: 140, run: 320, look: 0.004, pitch: 1.35, stepUp: 45, head: 180 };
/** Kemerler ve açık kapılar geçit verir; kapalı kapı ve pencere duvar sayılır. */
function walkPassable(o) { return o.type === 'arch' || (isDoorOp(o) && !!o.open); }
/** Bir katın yürürken geçilemeyen duvar parçaları: { a, b, h } (h = yarım kalınlık), geçit veren açıklıklar çıkarılmış. */
function walkSegs(f, z = 0) {
  const out = [];
  for (const w of (f && f.walls) || []) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y); if (L < 1) continue;
    const wb = wallElev(w) - z; if (wb >= WALK.eye || (+w.h > 0 && wb + +w.h <= 30)) continue; // baş üstünde başlayan / ayak altında kalan duvar engellemez (z = merdivende ayak kotu)
    for (const sd of belSides(w)) for (let i = 1; i < sd.path.length; i++) out.push({ a: sd.path[i - 1], b: sd.path[i], h: BEL_DEPTH / 2 + BEL_T }); // körük yanları da engeller
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, h = (w.t || 20) / 2;
    const at = t => ({ x: w.a.x + ux * t, y: w.a.y + uy * t });
    const gaps = ((f.ops) || []).filter(o => o.wall === w.id && walkPassable(o))
      .map(o => [o.d - o.w / 2, o.d + o.w / 2]).sort((p, q) => p[0] - q[0]);
    let t0 = 0;
    for (const [s, e] of gaps) { if (s - t0 > 0.5) out.push({ a: at(t0), b: at(s), h }); t0 = Math.max(t0, e); }
    if (L - t0 > 0.5) out.push({ a: at(t0), b: at(L), h });
  }
  return out;
}
/** Yarıçapı r olan bir daireyi (plan cm) mv kadar taşır; duvar kutularına girmez, açılı çarpınca boyunca kayar. */
function walkMove(p, mv, segs, r) {
  const len = Math.hypot(mv.x, mv.y), n = Math.max(1, Math.ceil(len / (r * 0.5))); // ince duvardan tünellemesin
  let x = p.x, y = p.y;
  for (let i = 0; i <= n; i++) {
    if (i) { x += mv.x / n; y += mv.y / n; }
    for (let it = 0; it < 4; it++) {
      let hit = false;
      for (const s of segs) {
        const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y); if (L < 1e-6) continue;
        const ux = (s.b.x - s.a.x) / L, uy = (s.b.y - s.a.y) / L, dx = x - s.a.x, dy = y - s.a.y;
        const u = dx * ux + dy * uy, v = -dx * uy + dy * ux;            // duvarın yerel ekseninde
        const eu = u - Math.min(L, Math.max(0, u)), ev = v - Math.min(s.h, Math.max(-s.h, v)), d = Math.hypot(eu, ev);
        if (d >= r) continue;
        let nu, nv, pen;
        if (d > 1e-6) { nu = eu / d; nv = ev / d; pen = r - d; }
        else { // merkez duvarın içinde: en yakın yüzden çık
          const c = [[L - u, 1, 0], [u, -1, 0], [s.h - v, 0, 1], [s.h + v, 0, -1]].sort((p2, q) => p2[0] - q[0])[0];
          pen = c[0] + r; nu = c[1]; nv = c[2];
        }
        x += (nu * ux - nv * uy) * pen; y += (nu * uy + nv * ux) * pen; hit = true;
      }
      if (!hit) break;
    }
  }
  return { x, y };
}
// yürüyenin katı: 2B'deki kat 3B'de görünüyorsa o, yoksa görünen en alt kat (#85); kotu build3D ile aynı
function walkFloorIdx() { return P.floors[fi] && v3dShown(P.floors[fi]) ? fi : v3dBase(); }
function walkElev(i) { return v3dElev(i); }
function walkSegsAt(i, z = 0) { const f = P.floors[i]; return f ? walkSegs(visFloor(f, false, true), z) : []; }
/* --- Merdiven / rampa tırmanma: yürüyenin ayağı basamak, rampa ve platformların üstüne çıkar, katlar arasında geçer ---
   Merdivenin üst basamağı üst kat kotuna ulaşınca yürüyen üst kata geçer; aşağı inmek için üst katta merdivenin üstünde
   bir döşeme boşluğu (Y aracı) olmalı — boşluk yoksa döşeme orada kapalıdır (3B'de de öyle görünür). */
/** Merdiven / rampa öğesinin (x, y) noktasındaki basılan yüzey kotu (cm, katın döşemesinden); üstünde değilse null. */
function walkSurfAt(o, x, y) {
  const r = (+o.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), dx = x - o.x, dy = y - o.y;
  const lx = dx * c + dy * s, ly = -dx * s + dy * c, e = furnElev(o); // furnCorners'ın tersi
  if (Math.abs(lx) > o.w / 2 + 0.5 || Math.abs(ly) > o.d / 2 + 0.5) return null;
  if (o.k === 'ramp') return e + Math.max(0, +o.h || 0) * clamp((o.d / 2 - ly) / Math.max(1, o.d), 0, 1); // alt uç +d/2
  let z = null;
  for (const st of stairSteps(o).steps) if ((z === null || st.z > z) && pointInPoly({ x: lx, y: ly }, stepCorners(st))) z = st.z;
  return z === null ? null : e + z;
}
/** Yürüyenin katı ve komşu katları: [{ f, base }] (base = o katın döşemesinin yürüyenin katına göre kotu). */
function walkLevels(i) {
  const f = P.floors[i]; if (!f) return [];
  const gi = groundFloorIdx(), pl = groundP(P).plinth;
  const lv = (f0, base, j) => { const f = visFloor(f0, false, true), L = { f, base, sp: () => walkSlabPolys(f0, f) }; if (j === gi) { L.gnd = base - floorElev(j) - pl - 1; if (terrainObj()) L.tz = p => terrainZ(p.x, p.y) + pl; L.zs = layersVis.site ? P.floors.filter(v3dShown).flatMap(g => visFloor(g).zones || []) : []; L.cz = groundCutZones(); } return L; }; // zemin katın dışı toprak (#148), arazi kotu (#149)
  const out = [lv(f, 0, i)], dn = P.floors[i - 1], up = P.floors[i + 1];
  if (dn && v3dShown(dn)) out.push(lv(dn, -floorPitch(i - 1), i - 1)); // kat kotları: gerçek kot farkı
  if (up && v3dShown(up)) out.push(lv(up, floorPitch(i), i + 1));
  return out;
}
// otomatik kat döşemesinin izi (slabPolys raster'dır): kat başına bir kez, build3D önbelleği sıfırlar (#162)
function walkSlabPolys(f0, f) {
  const c = T3.walkSp || (T3.walkSp = new Map());
  if (!c.has(f0.id)) c.set(f0.id, slabPolys(f));
  return c.get(f0.id);
}
/** p noktasında, ayak kotu z olan yürüyenin basacağı yüzey: g = adım yüksekliği içindeki en yüksek yüzey;
    block = yandan çarpılan yüksek yüzey (merdivenin yanı, yüksek platform). Döşeme kendi boşluklarında yoktur.
    Gövde tek noktada durmaz: merkez + 4 yan nokta (0.75·r) taranır, basamak eki / boşluk kenarındaki küçük aralıktan düşülmez. */
function walkGround(lv, p, z) {
  const k = WALK.r * 0.75, c = walkGroundAt(lv, p, z);
  let g = c.g;
  for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) { const q = walkGroundAt(lv, { x: p.x + dx, y: p.y + dy }, z).g; if (q > g) g = q; }
  return { g: g === -Infinity ? z : g, block: c.block, lvl: c.lvl };
}
function walkGroundAt(lv, p, z) {
  let g = -Infinity, block = false, lvl = 0, li = 0;
  const take = (h, bot) => { // bot: katı gövdenin altı (merdiven / rampa / platform döşemeden yükselir); null = yalnızca yüzey
    if (h <= z + WALK.stepUp) { if (h > g) { g = h; lvl = li; } }
    else if (bot !== null && bot < z + WALK.head) block = true;
  };
  for (li = 0; li < lv.length; li++) {
    const L = lv[li], { f, base } = L;
    const vd = (f.voids || []).find(v => v.type !== 'roof' && v.pts && v.pts.length > 2 && pointInPoly(p, v.pts));
    // serbest döşemeler: düz olanlar da (boşluğun üstündeki döşeme deliği kapatır, #162); üst yüz = off + eğim
    const ss = (f.slabs || []).filter(s => s.pts && s.pts.length > 2 && pointInPoly(p, s.pts)).map(s => ({ s, h: (+s.off || 0) + surfZAt(s, p.x, p.y) }));
    // gömme döşeme (off < 0): otomatik kat döşemesi orayı örtmüyorsa (kapalı / binanın dışı) kat düzlemi yerine o basılır
    const sunk = !vd && ss.some(q => q.h < 0) && L.sp && !L.sp().some(q => pointInPoly(p, q));
    // zemin kat (#148): yapı izinin (otomatik döşeme, oda, serbest döşeme) dışı toprak; içinde kat düzlemi topraktan yükselir (subasman)
    const outdoor = L.gnd !== undefined && !vd && L.sp && !ss.length && !L.sp().some(q => pointInPoly(p, q)) && !(f.rooms || []).some(r => r.pts && r.pts.length > 2 && pointInPoly(p, r.pts));
    if (outdoor) {
      const cz = (L.cz || []).find(z => pointInPoly(p, z.pts)), g0 = L.gnd + (L.tz ? L.tz(p) : 0); take(cz ? L.gnd - zoneCutDep(cz) : g0, null); // kazı bölgesinde basılan yüzey çukurun tabanı (#243)
      for (const z of L.zs || []) if (z.zt !== 'parcel' && z.zt !== 'cut' && z.pts && z.pts.length > 2 && pointInPoly(p, z.pts)) take(g0 + 2 + (+z.curb || 0), g0); // dış zemin (#150): bordür kadar yüksek
    }
    else if (!vd) { if (!sunk) take(base, L.gnd !== undefined ? L.gnd : null); } else if (+vd.dep > 0) take(base - +vd.dep, null); else if (+vd.gc > 0 && L.gnd !== undefined) take(base - +vd.gc, null); // çukur boşluğun tabanı
    for (const { s, h } of ss) take(base + h, h > 0 ? base + h - (typeof slabP === 'function' ? slabP(s).totalT : (+s.t || 20)) : null);
    for (const r of f.rooms || []) if (surfSloped(r) && pointInPoly(p, r.pts)) take(base + surfZAt(r, p.x, p.y), null); // eğimli oda zemini
    for (const o of f.furn || []) {
      if (o.k !== 'stairs' && o.k !== 'ramp') continue;
      const h = walkSurfAt(o, p.x, p.y); if (h !== null) take(base + h, base + furnElev(o));
    }
  }
  return { g, block, lvl };
}
// başlangıç kotu: noktadaki en yüksek basılacak yüzey (yükseltilmiş / gömme / eğimli döşeme, merdiven, rampa), üst kat hariç (#162)
function walkSpawnZ(i, p) {
  const lv = walkLevels(i), top = floorPitch(i) - WALK.stepUp - 1, c = walkGroundAt(lv, p, top);
  const own = lv[0] && lv[0].tz ? walkGroundAt([lv[0]], p, 1e6).g : -Infinity; // arazi (#149): kat yüksekliğini aşan tepede de üstünde başla
  const g = Math.max(c.g, own); return g === -Infinity ? 0 : g;
}
// at = { i, x, y }: kullanıcının seçtiği başlangıç noktası (👁 + tık); yoksa kameranın bulunduğu yer (set3DCam('eye'))
function enterWalk(at) {
  if (!T3) return;
  restoreCutaway3D();
  const c = T3.cam.position.clone(), t = T3.ctl.target.clone(), i = at ? at.i : walkFloorIdx(); // göz noktası: izdüşüm değişmeden önce
  if (T3.ortho) { T3.orthoAfterWalk = true; setProjection(false); } // yürüme hep perspektif (#74); çıkınca paralele döner
  const p = walkMove(at ? { x: at.x, y: at.y } : { x: c.x, y: c.z }, { x: 0, y: 0 }, walkSegsAt(i), WALK.r); // duvarın içinde başlamasın
  const z0 = walkSpawnZ(i, p);
  T3.walk = { fi: i, x: p.x, y: p.y, z: z0, gz: z0, yaw: at ? walkSpawnYaw(c, t, at) : Math.atan2(t.z - c.z, t.x - c.x), pitch: -0.15, drag: null };
  T3.ctl.enabled = false; T3.ctl.maxPolarAngle = Math.PI; // yukarı bakınca render'daki ctl.update() bakışı kırpmasın
  applyWalkCam(); syncWalkUI(); collabSendPresence(true); // canlı odadakiler figürü görsün
}
/* --- Yürüme başlangıç noktası: 👁 önce "nerede duracaksın?" diye sorar; 3B'de tıklanan nokta (kat imlecin altındaki kat)
   başlangıç olur ve bakış kameranın o noktaya baktığı yöndür. 👁 tekrar / Enter: en büyük oda (set3DCam('eye')); Esc: vazgeç. */
// bakış: kameradan seçilen noktaya (yatay); tepeden bakarken kameranın hedef yönü, o da yoksa kuzey
function walkSpawnYaw(c, t, at) {
  const dx = at.x - c.x, dz = at.y - c.z;
  if (Math.hypot(dx, dz) > 30) return Math.atan2(dz, dx);
  const tx = t.x - c.x, tz = t.z - c.z;
  return Math.hypot(tx, tz) > 1 ? Math.atan2(tz, tx) : -Math.PI / 2;
}
function startWalkPick() {
  if (!T3 || !T3.fit) return;
  if (ui.walkPick) { stopWalkPick(); set3DCam('eye'); return; } // ikinci basış: otomatik (en büyük oda)
  if (T3.walk) exitWalk(true);
  if (tool !== 'select') setTool('select'); // çizim / yerleştirme araçları tıkı almasın
  ui.walkPick = true; ui.walkSpot = null; syncWalkUI();
  toast(L('👁 Nerede durmak istediğinize tıklayın · 👁 / Enter: en büyük oda · Esc: vazgeç', '👁 Click where you want to stand · 👁 / Enter: largest room · Esc: cancel'));
}
function stopWalkPick() {
  if (!ui.walkPick) return;
  ui.walkPick = false; ui.walkSpot = null;
  if (T3) { if (T3.ghost) T3.ghost.visible = false; if (T3.r) T3.r.domElement.style.cursor = ''; req3D(); }
  syncWalkUI();
}
// imlecin altındaki ilk yüzey (yoksa yürüyenin katının zemin düzlemi) → { i: kat, x, y }; işareti oraya taşır
function walkPickMove(e) {
  if (!ui.walkPick || !T3 || !T3.scene) return;
  const rect = T3.r.domElement.getBoundingClientRect();
  T3.cam.updateMatrixWorld(); if (T3.sceneDirty) { T3.scene.updateMatrixWorld(true); T3.sceneDirty = false; }
  const rc = camRay(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1));
  const h = rc.intersectObjects(T3.scene.children, true).find(x => x.object.isMesh && isShown3D(x.object) && !x.object.userData.ghost && !x.object.userData.fpDecal && !(x.object.material && x.object.material.isShaderMaterial));
  let spot = null;
  if (h) spot = { i: fp3DFloorAtY(h.point.y), x: h.point.x, y: h.point.z };
  else { const i = walkFloorIdx(), v = new THREE.Vector3(); if (rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -walkElev(i)), v)) spot = { i, x: v.x, y: v.z }; }
  ui.walkSpot = spot;
  T3.r.domElement.style.cursor = 'crosshair';
  const g = ghost3D();
  if (!spot) g.visible = false;
  else {
    const p = walkMove({ x: spot.x, y: spot.y }, { x: 0, y: 0 }, walkSegsAt(spot.i), WALK.r); // duvara tıklanınca önüne çıkar
    g.scale.set(WALK.r * 2, WALK.eye, WALK.r * 2); g.rotation.set(0, 0, 0);
    g.position.set(p.x, walkElev(spot.i) + WALK.eye / 2, p.y); g.visible = true;
  }
  markScene3D(); req3D();
}
function walkPickClick(e) {
  if (e) walkPickMove(e);
  const at = ui.walkSpot; if (!at || !P.floors[at.i]) return;
  stopWalkPick();
  if (at.i !== fi) { fi = at.i; sel = []; refresh(); } // 2B'deki etkin kat yürüyenin katı olur
  T3.walkSaved = { pos: T3.cam.position.clone(), target: T3.ctl.target.clone() }; // Esc buraya döner
  enterWalk(at);
}
function exitWalk(restore) {
  if (!T3 || !T3.walk) return;
  T3.walk = null; T3.ctl.enabled = true; T3.ctl.maxPolarAngle = ORBIT_MAX_POLAR; if (ui.flash) { ui.flash = false; assignFixLights(); }
  if (restore && T3.walkSaved) { T3.cam.position.copy(T3.walkSaved.pos); T3.ctl.target.copy(T3.walkSaved.target); }
  T3.walkSaved = null; T3.ctl.update(); syncWalkUI(); collabSendPresence(true); // figür diğerlerinde kalkar
  if (T3.orthoAfterWalk) { T3.orthoAfterWalk = false; setProjection(true); fitOrtho(); }
  if (ui.cut3d) { T3.cutDirty = true; req3D(); }
}
function walkToFloor(i) {
  const w = T3.walk; w.fi = i; w.z = w.gz = 0; w._gOk = false; T3.walkCache = null;
  const p = walkMove(w, { x: 0, y: 0 }, walkSegsAt(i), WALK.r); w.x = p.x; w.y = p.y;
  w.z = w.gz = walkSpawnZ(i, w);
}
// kamera + hedef (render ve 2B dönüşü hedefi okur): hedef 1 m ileride
function applyWalkCam() {
  const w = T3.walk, y = walkElev(w.fi) + (+w.z || 0) + WALK.eye, cp = Math.cos(w.pitch);
  T3.cam.position.set(w.x, y, w.y);
  T3.ctl.target.set(w.x + Math.cos(w.yaw) * cp * 100, y + Math.sin(w.pitch) * 100, w.y + Math.sin(w.yaw) * cp * 100);
  T3.cam.lookAt(T3.ctl.target);
}
function walkLook(dx, dy) {
  const w = T3.walk;
  w.yaw += dx * WALK.look; w.pitch = clamp(w.pitch - dy * WALK.look, -WALK.pitch, WALK.pitch);
  noteNav3D(); applyWalkCam();
}
function walkStep(dt) {
  const w = T3.walk, k = keys3D;
  const f = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
  const s = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
  if (!Number.isFinite(w.gz)) w.gz = w.z = 0;
  if (!f && !s && w._gOk && Math.abs(w.gz - w.z) < 0.5) return;
  if (f || s) noteNav3D();
  const zb = Math.round(w.gz / 5), wc = T3.walkCache;
  let lv, segs;
  if (wc && wc.fi === w.fi && wc.zb === zb) { lv = wc.lv; segs = wc.segs; }
  else { lv = walkLevels(w.fi); segs = walkSegsAt(w.fi, w.gz); T3.walkCache = { fi: w.fi, zb, lv, segs }; }
  if (f || s) {
    const sp = (k.has('shift') ? WALK.run : WALK.speed) * dt / Math.hypot(f, s), cy = Math.cos(w.yaw), sy = Math.sin(w.yaw);
    const mv = { x: (cy * f - sy * s) * sp, y: (sy * f + cy * s) * sp };
    let p = walkMove(w, mv, segs, WALK.r);
    if (walkGround(lv, p, w.gz).block) { // merdivenin yanı / yüksek platform: boyunca kay, yoksa dur
      const px = walkMove(w, { x: mv.x, y: 0 }, segs, WALK.r), py = walkMove(w, { x: 0, y: mv.y }, segs, WALK.r);
      p = !walkGround(lv, px, w.gz).block ? px : !walkGround(lv, py, w.gz).block ? py : { x: w.x, y: w.y };
    }
    w.x = p.x; w.y = p.y;
  }
  const gr = walkGround(lv, w, w.gz); w.gz = gr.g; w._gOk = true; // ayak: basılan yüzey; kamera yumuşak izler (basamaklarda sarsılmasın)
  w.z = Math.abs(w.gz - w.z) < 0.5 ? w.gz : w.z + (w.gz - w.z) * Math.min(1, dt * 12);
  // kat geçişi: üst kat kotuna çıkınca / alt kata inince yürüyen o kata geçer (aynı dünya kotu)
  const cur = P.floors[w.fi], up = P.floors[w.fi + 1], dn = P.floors[w.fi - 1], pitch = floorPitch(w.fi);
  let nf = -1, dz = 0;
  if (up && v3dShown(up) && w.gz >= pitch - 0.5) { nf = w.fi + 1; dz = -pitch; }
  else if (dn && v3dShown(dn) && w.gz <= -0.5 && lv[gr.lvl] && lv[gr.lvl].base < 0) { nf = w.fi - 1; dz = floorPitch(w.fi - 1); } // gömme döşeme kat değiştirmez (#162)
  if (nf >= 0) {
    w.fi = nf; w.gz += dz; w.z += dz; w._gOk = false; T3.walkCache = null;
    if (fi !== nf) { fi = nf; sel = []; refresh(); refreshSel3D(); } // 2B'deki etkin kat yürüyeni izler
    toast('🚶 ' + (P.floors[nf].name || L('Kat', 'Floor') + ' ' + nf));
  }
  applyWalkCam();
}
// kapı aç / kapat bildirimi; çit / korkuluk üstündeyse "bahçe kapısı" (kapı başka katta olabilir: 3B)
function doorToast(o) {
  if (P.floors.some(fl => fl.walls.some(w => w.id === o.wall && isGate(o, w)))) return o.open ? L('Bahçe kapısı açıldı', 'Gate opened') : L('Bahçe kapısı kapandı', 'Gate closed');
  return o.open ? (o.type === 'slide' ? L('Sürgülü kapı açıldı', 'Sliding door opened') : L('Kapı açıldı (90°)', 'Door opened (90°)')) : (o.type === 'slide' ? L('Sürgülü kapı kapandı', 'Sliding door closed') : L('Kapı kapandı', 'Door closed'));
}
function toggleDoor3D(o) {
  o.open = o.open ? 0 : 90; commit(); refresh(); build3D(true);
  toast(doorToast(o));
}
// yürürken tık: kapı aç/kapa (Alt: yalnızca seç), mobilya / duvar / pencere seç, boşluk seçimi bırakır
function walkClick(obj, alt) {
  let cur = obj;
  const hasId = u => u && (u.opId || u.furnId || u.wallId || u.slabId || u.roomId);
  while (cur && !hasId(cur.userData)) cur = cur.parent;
  const u = cur && cur.userData;
  // döşeme tıkla seçilir; oda zemini yalnızca Alt ile (düz tık boş zemin gibi seçimi bırakır) (#82)
  const id = u && (u.opId || u.furnId || u.wallId || u.slabId || (alt && u.roomId)), fd = id && findAnyFloor(id);
  if (!fd || !pickable(id)) { if (sel.length) { sel = []; render(); refreshSel3D(); renderProps(); } return; }
  followSelFloor(fd); sel = [id];
  if (fd.kind === 'op' && !alt && isDoorOp(fd.o)) toggleDoor3D(fd.o);
  else if (fd.kind === 'furn' && !alt && isLit(fd.o)) toggleLight3D(fd.o); // yürürken lambaya tık: aç / kapa (#121)
  else { refresh(); refreshSel3D(); }
}
// 👁 düğmesi etkin görünür; kısa iki dilli ipucu (#walkHint, ilk kullanımda oluşturulur)
function syncWalkUI() {
  const on = !!(T3 && T3.walk);
  if (T3 && T3.scene) arrows3D(); // yürürken boyut okları yok
  if ($('#b3dEye')) $('#b3dEye').classList.toggle('on', on || !!ui.walkPick);
  if ($('#hud') && ui.view3d) $('#hud').style.display = on ? 'none' : ''; // yörünge ipucu (Q/E, Fare: Döndür) yürürken yanlış olur
  let h = document.getElementById('walkHint');
  if (!on) { if (h) h.style.display = 'none'; return; }
  if (!h) { h = document.createElement('div'); h.id = 'walkHint'; $('#v3d').appendChild(h); }
  h.textContent = L('🚶 Yürüme modu · WASD / oklar: yürü · Shift: koş · merdiven / rampa: üstüne yürü, katlar arası geçilir · sürükle: etrafa bak · kapıya tıkla: aç / kapa · Esc: çık',
    '🚶 Walk mode · WASD / arrows: walk · Shift: run · stairs / ramps: walk onto them to change floors · drag: look around · click a door: open / close · Esc: exit');
  h.style.display = '';
}
// Görünürlük: ata nesneler de görünür olmalı (Three.js Raycaster gizli nesneleri de keser)
function isShown3D(o) { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; }
/* ---------- Pil tasarrufu 3B (otomatik düşük güç kipi) ---------- */
let _batLow3D = false, _batWatch3D = false;
function lowPower3D() {
  let mode = 'auto';
  try { mode = localStorage.getItem('fp_lowpow') || 'auto'; } catch (_) { mode = 'auto'; }
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (nav) {
    if (nav.connection && nav.connection.saveData) return true;
    if (nav.deviceMemory && nav.deviceMemory <= 4) return true;
    let coarse = false;
    try { coarse = typeof matchMedia === 'function' && !!matchMedia('(pointer: coarse)')?.matches; } catch (_) {}
    if (coarse && (nav.hardwareConcurrency || 8) <= 4) return true;
  }
  if (typeof _batLow3D !== 'undefined' && _batLow3D) return true;
  return false;
}
function watchBattery3D() {
  if (_batWatch3D || typeof navigator === 'undefined' || typeof navigator.getBattery !== 'function') return;
  _batWatch3D = true;
  try {
    const p = navigator.getBattery();
    if (!p || typeof p.then !== 'function') return;
    p.then(bat => {
      if (!bat) return;
      const upd = () => {
        _batLow3D = !bat.charging && bat.level < 0.2;
        if (T3) applyLowPower3D();
      };
      upd();
      if (typeof bat.addEventListener === 'function') {
        bat.addEventListener('levelchange', upd);
        bat.addEventListener('chargingchange', upd);
      }
    }).catch(() => {});
  } catch (_) {}
}
function getLowPowPref() {
  try {
    const v = localStorage.getItem('fp_lowpow');
    return v === 'on' || v === 'off' ? v : 'auto';
  } catch (_) { return 'auto'; }
}
function syncLowPowUI() {
  const el = $('#s3dLowPow'); if (!el) return;
  const v = getLowPowPref();
  if (el.value !== v) el.value = v;
  el.classList.toggle('on', !!(T3 ? T3.low : lowPower3D()));
}
function applyLowPower3D() {
  if (!T3) return;
  T3.low = lowPower3D();
  if (!ui.shot) {
    applyDpr3D(baseDpr3D());
    if (T3.low && T3.mirrors) for (const e of T3.mirrors) e.ov.visible = false;
  }
  syncLowPowUI();
  req3D();
}
function setLowPower3D(mode) {
  const v = mode === 'on' || mode === 'off' ? mode : 'auto';
  try { localStorage.setItem('fp_lowpow', v); } catch (_) {}
  if (T3) applyLowPower3D(); else syncLowPowUI();
  const on = T3 ? T3.low : lowPower3D();
  toast(v === 'auto'
    ? (on ? L('🔋 Pil tasarrufu: Otomatik (açık)', '🔋 Battery saver: Auto (on)') : L('🔋 Pil tasarrufu: Otomatik (kapalı)', '🔋 Battery saver: Auto (off)'))
    : (v === 'on' ? L('🔋 Pil tasarrufu açık', '🔋 Battery saver on') : L('🔋 Pil tasarrufu kapalı', '🔋 Battery saver off')));
}
/* ---------- Duvar kesiti (yörünge görünümünde kamera ile odalar arasındaki duvarları gizle) ---------- */
try { ui.cut3d = localStorage.getItem('fp_cut3d') === '1'; } catch (_) { ui.cut3d = false; }
const CUTAWAY_PROBE_DIST = 30;
function wallClusterCentroids(walls) {
  const n = walls.length, parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[b] = a; };
  const buckets = new Map();
  const addPt = (idx, p) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    const gx = Math.floor(p.x), gy = Math.floor(p.y);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const arr = buckets.get((gx + ox) + ',' + (gy + oy));
      if (arr) for (let k = 0; k < arr.length; k++) {
        const e = arr[k];
        if (e.i !== idx && Math.hypot(p.x - e.x, p.y - e.y) <= 1) union(idx, e.i);
      }
    }
    const key = gx + ',' + gy;
    let cur = buckets.get(key);
    if (!cur) buckets.set(key, cur = []);
    cur.push({ i: idx, x: p.x, y: p.y });
  };
  for (let i = 0; i < n; i++) {
    const w = walls[i];
    if (!w || !w.a || !w.b) continue;
    addPt(i, w.a);
    addPt(i, w.b);
  }
  const sums = new Map();
  for (let i = 0; i < n; i++) {
    const w = walls[i], wl = w ? wLen(w) : 0;
    if (wl < 1e-3) continue;
    const r = find(i);
    let s = sums.get(r);
    if (!s) sums.set(r, s = { x: 0, y: 0, w: 0 });
    s.x += (w.a.x + w.b.x) / 2 * wl;
    s.y += (w.a.y + w.b.y) / 2 * wl;
    s.w += wl;
  }
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const s = sums.get(find(i));
    out[i] = s && s.w > 0 ? { x: s.x / s.w, y: s.y / s.w } : null;
  }
  return out;
}
function cutNormalSide(wall, polys, clusterCentroid) {
  if (!wall || !wall.a || !wall.b) return null;
  const dx = wall.b.x - wall.a.x, dz = wall.b.y - wall.a.y, L = Math.hypot(dx, dz);
  if (L < 1e-3) return null;
  const cx = (wall.a.x + wall.b.x) / 2, cz = (wall.a.y + wall.b.y) / 2;
  let nx = -dz / L, nz = dx / L, inner = false;
  let inPlus = false, inMinus = false;
  if (polys && polys.length) {
    const px = cx + nx * CUTAWAY_PROBE_DIST, pz = cz + nz * CUTAWAY_PROBE_DIST;
    const mx = cx - nx * CUTAWAY_PROBE_DIST, mz = cz - nz * CUTAWAY_PROBE_DIST;
    for (let i = 0; i < polys.length; i++) {
      const pts = polys[i];
      if (!pts || pts.length < 3) continue;
      if (!inPlus && pointInPoly({ x: px, y: pz }, pts)) inPlus = true;
      if (!inMinus && pointInPoly({ x: mx, y: mz }, pts)) inMinus = true;
      if (inPlus && inMinus) break;
    }
  }
  if (inPlus && inMinus) {
    inner = true;
    if (clusterCentroid && nx * (cx - clusterCentroid.x) + nz * (cz - clusterCentroid.y) < 0) {
      nx = -nx; nz = -nz;
    }
  } else if (inPlus) {
    nx = -nx; nz = -nz;
  } else if (!inMinus) {
    if (clusterCentroid && nx * (cx - clusterCentroid.x) + nz * (cz - clusterCentroid.y) < 0) {
      nx = -nx; nz = -nz;
    }
  }
  return { nx, nz, cx, cz, inner };
}
function cutawayHides(wall, camPos, target) {
  if (!wall || wall.inner || !camPos || !target) return false;
  const dx = target.x - camPos.x, dy = target.y - camPos.y, dz = target.z - camPos.z;
  const hSq = dx * dx + dz * dz, lSq = hSq + dy * dy;
  if (lSq < 1e-6) return false;
  const h = Math.sqrt(hSq);
  if (h < 1e-3 || Math.abs(dy) / Math.sqrt(lSq) > 0.975) return false; // üstten / plan bakışı
  const vx = dx / h, vz = dz / h;
  if (-(wall.nx * vx + wall.nz * vz) <= 0.35) return false;
  const t = (wall.cx - camPos.x) * vx + (wall.cz - camPos.z) * vz;
  return t > 0 && t < h;
}
const _cutCam = { x: NaN, y: NaN, z: NaN, tx: NaN, ty: NaN, tz: NaN };
function restoreCutaway3D() {
  if (!T3) return;
  let chg = false;
  if (T3.cutWalls) for (let i = 0; i < T3.cutWalls.length; i++) {
    const w = T3.cutWalls[i];
    if (!w.obj.visible) { w.obj.visible = true; chg = true; }
  }
  if (T3.cutExtras) for (let i = 0; i < T3.cutExtras.length; i++) {
    const ex = T3.cutExtras[i];
    if (!ex.obj.visible) { ex.obj.visible = true; chg = true; }
  }
  _cutCam.x = NaN;
  T3.cutDirty = false;
  if (chg) markScene3D();
}
function updateCutaway3D(force) {
  if (!T3 || !T3.cutWalls) return;
  if (!ui.cut3d || !ui.view3d || T3.walk || ui.shot || ui.modal === 'studio') {
    restoreCutaway3D();
    return;
  }
  const cp = T3.cam.position, tg = T3.ctl.target;
  if (!force && !T3.cutDirty && cp.x === _cutCam.x && cp.y === _cutCam.y && cp.z === _cutCam.z && tg.x === _cutCam.tx && tg.y === _cutCam.ty && tg.z === _cutCam.tz) return;
  _cutCam.x = cp.x; _cutCam.y = cp.y; _cutCam.z = cp.z;
  _cutCam.tx = tg.x; _cutCam.ty = tg.y; _cutCam.tz = tg.z;
  T3.cutDirty = false;
  let chg = false;
  for (let i = 0; i < T3.cutWalls.length; i++) {
    const w = T3.cutWalls[i];
    if (w.inner) continue;
    const v = !cutawayHides(w, cp, tg);
    if (w.obj.visible !== v) { w.obj.visible = v; chg = true; }
  }
  if (T3.cutExtras) for (let i = 0; i < T3.cutExtras.length; i++) {
    const ex = T3.cutExtras[i];
    let v = false;
    for (let j = 0; j < ex.entries.length; j++) if (ex.entries[j].obj.visible) { v = true; break; }
    if (ex.obj.visible !== v) { ex.obj.visible = v; chg = true; }
  }
  if (chg) markScene3D();
}
function syncCutUI() { const b = $('#b3dCut'); if (b) b.classList.toggle('on', !!ui.cut3d); }
function setCut3D(on) {
  ui.cut3d = !!on; syncCutUI();
  try { localStorage.setItem('fp_cut3d', ui.cut3d ? '1' : '0'); } catch (_) {}
  if (T3 && ui.view3d) {
    if (!ui.cut3d) restoreCutaway3D();
    else if (!T3.cutWalls || !T3.cutWalls.length) schedBuild3D(); // dizin yalnızca kesit açıkken kurulur
    else updateCutaway3D(true);
    req3D();
  }
  toast(ui.cut3d ? L('✂️ Duvar kesiti açık', '✂️ Cutaway walls on') : L('Duvar kesiti kapalı', 'Cutaway walls off'));
}
// Durağan sahne matrisi ve canlı gezinme çözünürlük ölçeği (#perf)
function markScene3D() { if (T3) T3.sceneDirty = true; }
const baseDpr3D = () => Math.min((T3 && T3.low) ? 1 : 2, window.devicePixelRatio || 1);
function applyDpr3D(ratio) {
  if (!T3 || !T3.r) return;
  if (Math.abs(T3.r.getPixelRatio() - ratio) > 0.01) {
    T3.r.setPixelRatio(ratio);
    const el = $('#v3d');
    if (el && el.clientWidth > 0 && el.clientHeight > 0) T3.r.setSize(el.clientWidth, el.clientHeight, false);
  }
}
function noteNav3D() {
  if (!T3 || !ui.live3d || ui.shot) return;
  T3.navActive = true;
  clearTimeout(T3.navEndT);
  T3.navEndT = setTimeout(() => {
    if (!T3) return;
    T3.navActive = false; T3.ctlUser = false;
    if (!ui.shot) { applyDpr3D(baseDpr3D()); req3D(); }
  }, 180);
}
function resetNavDpr3D() {
  if (!T3) return;
  clearTimeout(T3.navEndT); T3.navEndT = null; T3.navActive = false; T3.ctlUser = false;
  applyDpr3D(baseDpr3D());
}
let _v3Fwd = null, _v3Right = null, _v3Mv = null;
function loop3D() {
  if (!T3 || !T3.run) return;
  cancelAnimationFrame(T3.raf); T3.raf = requestAnimationFrame(loop3D); // tek döngü: yeniden başlatmalar çoğaltmaz
  // kare süresi (s): hız her makinede aynı olsun; sekme arkadayken büyük sıçrama olmasın
  const now = performance.now(), dt = Math.min(0.1, T3.lastT ? (now - T3.lastT) / 1000 : 1 / 60); T3.lastT = now;
  if (T3.avatars && T3.avatars.size) collabAvatarsTick(dt); // canlı odada yürüyenlerin figürleri
  // Boşta çizim yok (#perf): girdi, yeniden kurma, boyut değişimi ya da tuş varken çizilir; güvenlik için saniyede bir.
  const due = T3.dirty || keys3D.size > 0 || now - (T3.drawT || 0) > 1000;
  const canDraw = !T3.low || ui.shot || T3.rebuilt || now - (T3.drawT || 0) >= 33;
  if (T3.walk) { walkStep(dt); collabWalkTick(); if (due) { if (canDraw) draw3D(now); else T3.dirty = true; } return; } // OrbitControls.update() bakışı ezmesin
  if (keys3D.size) {
    noteNav3D();
    const spd = (keys3D.has('shift') ? 1320 : 540) * dt; // eskiden 60 fps'de kare başına 22 / 9 cm
    const fwd = _v3Fwd || (_v3Fwd = new THREE.Vector3()), right = _v3Right || (_v3Right = new THREE.Vector3()), mv = _v3Mv || (_v3Mv = new THREE.Vector3());
    T3.cam.getWorldDirection(fwd); fwd.y = 0;
    if (fwd.lengthSq() > 1e-6) fwd.normalize(); else fwd.set(0, 0, -1);
    right.set(-fwd.z, 0, fwd.x); mv.set(0, 0, 0);
    if (keys3D.has('w') || keys3D.has('arrowup')) mv.addScaledVector(fwd, spd);
    if (keys3D.has('s') || keys3D.has('arrowdown')) mv.addScaledVector(fwd, -spd);
    if (keys3D.has('d') || keys3D.has('arrowright')) mv.addScaledVector(right, spd);
    if (keys3D.has('a') || keys3D.has('arrowleft')) mv.addScaledVector(right, -spd);
    if (keys3D.has('e')) mv.y += spd;
    if (keys3D.has('q')) mv.y -= spd;
    if (mv.lengthSq() > 0) { T3.cam.position.add(mv); T3.ctl.target.add(mv); }
  }
  const moved = T3.ctl.update();
  if (ui.cut3d && (moved || due || T3.cutDirty)) updateCutaway3D();
  if (moved || due) { if (canDraw) draw3D(now); else T3.dirty = true; }
}
function draw3D(now) {
  T3.dirty = false; T3.rebuilt = false; T3.drawT = now;
  fixTick(now);
  if (T3.sceneDirty) { T3.scene.updateMatrixWorld(true); T3.sceneDirty = false; }
  if (T3.live) { liveSkyFollow(); T3.live.sky.updateMatrixWorld(); }
  if (ui.live3d && !ui.shot && T3.navActive) {
    const target = T3.r.getPixelRatio() < 0.9 ? 0.75 : (T3.emaMs || 0) > 24 ? 0.75 : Math.min(1, baseDpr3D());
    applyDpr3D(target);
  }
  const shUp = !!(T3.r.shadowMap && T3.r.shadowMap.needsUpdate), t0 = performance.now();
  lod3D(!!ui.shot); // uzak eşya tek kutu; görüntü alırken tam ayrıntı
  if (!T3.low || ui.shot) mirrorsUpdate(T3.navActive ? MIRROR_Q_NAV : MIRROR_Q);
  T3.r.render(T3.scene, T3.cam);
  if (ui.live3d && !ui.shot && T3.navActive && !shUp) {
    const dtMs = performance.now() - t0;
    T3.emaMs = T3.emaMs ? T3.emaMs * 0.8 + dtMs * 0.2 : dtMs;
  }
  flush3DLater();
}
/* ---------- Canlı gerçekçi 3B görünüm (#81) ----------
   Render stüdyosunun "gerçekçi" görünümü canlı pencerede: CAD kenar çizgileri gizlenir, gökyüzü + ufuk sisi,
   açık zemin / döşeme ve stüdyodaki güneş (ui.studio.az / alt) uygulanır. Tek geçiş: çizim döngüsü ve boşta
   bekleme aynı kalır, yürüme (T3.walk) ve seçim etkilenmez. build3D sahneyi her seferinde baştan kurduğu için
   kapatmak = yeniden kurmak; applyLive3D her build3D sonunda çağrılır. */
function liveSkyFollow() {
  const lv = T3.live, c = T3.cam.position, sz = (T3.fit && T3.fit.sz) || 1000;
  const near = (T3.walk ? 0 : c.distanceTo(T3.ctl.target)) + sz * 0.8;
  lv.sky.position.copy(c); // gökyüzü kamerayla gezer; sis binanın ötesinde başlar
  lv.fog.near = near; lv.fog.far = Math.max(near + 1000, Math.min(17000, near + Math.max(5000, sz * 6)));
}
/* ---------- 3B çevre zemini (#147) ----------
   groundCanvas(kind): kind başına bir kez çizilen, kenarları saran 512 px gri desen (çim sapları, toprak topakları, kum dalgası,
   çakıl taşları, asfalt agregası, beton derzleri, taş döşeme, kar, su dalgası); malzeme rengi (tür rengi ya da ton) onu boyar.
   groundAntiTile(m): harita iki ölçekte okunur ve düşük frekanslı lekelerle karışır, ayrıca çok geniş ölçekli açık / koyu bölgeler
   eklenir — 400 m'lik düzlemde kuşbakışı döşeme ızgarası görünmez. Doku modül önbelleğinde kalır (tür başına bir tane), malzeme
   her çağrıda yenidir ve çağıran dispose eder. mode: 'cad' (tema; auto → null = eski düz renk), 'real' (canlı görünüm, gökyüzü
   renderı; auto → çim), 'paper' (beyaz fonlu render; auto → kâğıt rengi). */
const GROUND_BUMP = { grass: 1.4, soil: 1.6, sand: 0.7, gravel: 2.2, asphalt: 0.6, concrete: 0.5, stone: 1.8, snow: 0.5, water: 0.25, studio: 0 };
const _groundCv = {}, _groundTex = {};
function groundCanvas(kind) {
  if (_groundCv[kind]) return _groundCv[kind];
  const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  let sd = 4049 + kind.length * 7919 + kind.charCodeAt(0) * 131;
  const rn = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const lat = new Float32Array(128 * 128); for (let i = 0; i < lat.length; i++) lat[i] = rn();
  const vn = (x, y, X) => { // döşenebilir değer gürültüsü, X × X hücre (≤ 128)
    const fx = x / N * X, fy = y / N * X, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const at = (a, b) => lat[(((b % X) + X) % X) * 128 + (((a % X) + X) % X)], su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), e = at(i + 1, j + 1);
    return (a + (b - a) * su) * (1 - sv) + (c + (e - c) * su) * sv;
  };
  const fbm = (x, y, o0, n) => { let s = 0, a = 0.5, t = 0; for (let k = 0; k < n; k++) { s += vn(x, y, o0 << k) * a; t += a; a *= 0.5; } return s / t; };
  const im = g.createImageData(N, N), D = im.data;
  const put = f => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = Math.max(0, Math.min(255, Math.round(f(x, y)))), k = (y * N + x) * 4; D[k] = D[k + 1] = D[k + 2] = v; D[k + 3] = 255; } g.putImageData(im, 0, 0); };
  const wrap = (x, y, r, fn) => { for (const ox of [0, -N, N]) for (const oy of [0, -N, N]) if (x + ox > -r && x + ox < N + r && y + oy > -r && y + oy < N + r) fn(x + ox, y + oy); };
  const grey = v => { v = Math.max(0, Math.min(255, Math.round(v))); return `rgb(${v},${v},${v})`; };
  if (kind === 'grass') {
    put((x, y) => 168 + 36 * fbm(x, y, 16, 3) + 40 * (vn(x, y, 128) - 0.5));
    for (let i = 0; i < 2600; i++) { const x = rn() * N, y = rn() * N, l = 3 + rn() * 7, a = -Math.PI / 2 + (rn() - 0.5) * 1.2; g.strokeStyle = grey(rn() < 0.5 ? 120 + rn() * 50 : 215 + rn() * 40); g.lineWidth = 1; wrap(x, y, 12, (px, py) => { g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke(); }); }
  } else if (kind === 'soil') {
    put((x, y) => 150 + 60 * fbm(x, y, 16, 3) + 30 * (vn(x, y, 128) - 0.5));
    for (let i = 0; i < 900; i++) { const x = rn() * N, y = rn() * N, r = 0.6 + rn() * 2.2; g.fillStyle = grey(rn() < 0.6 ? 95 + rn() * 40 : 220); wrap(x, y, 4, (px, py) => { g.beginPath(); g.arc(px, py, r, 0, 7); g.fill(); }); }
  } else if (kind === 'sand') {
    put((x, y) => 205 + 28 * fbm(x, y, 4, 3) + 9 * Math.sin((y + 70 * fbm(x, y, 2, 3) + 25 * vn(x, y, 8)) / N * Math.PI * 2 * 7) + 26 * (vn(x, y, 128) - 0.5)); // dalga hafif ve kıvrık: tekrar çizgisi vermez
  } else if (kind === 'gravel') {
    put((x, y) => 120 + 40 * fbm(x, y, 16, 3));
    for (let i = 0; i < 2200; i++) { const x = rn() * N, y = rn() * N, r = 2 + rn() * 5, c = 150 + rn() * 100; wrap(x, y, 8, (px, py) => { g.fillStyle = grey(c * 0.6); g.beginPath(); g.ellipse(px + 0.8, py + 0.8, r, r * (0.6 + rn() * 0.3), rn() * 3, 0, 7); g.fill(); g.fillStyle = grey(c); g.beginPath(); g.ellipse(px, py, r * 0.92, r * 0.58, rn() * 3, 0, 7); g.fill(); }); }
  } else if (kind === 'asphalt') {
    put((x, y) => 175 + 40 * fbm(x, y, 8, 3) + 60 * (vn(x, y, 128) - 0.5));
    for (let i = 0; i < 3000; i++) { const x = rn() * N, y = rn() * N; g.fillStyle = grey(rn() < 0.5 ? 120 : 245); g.fillRect(x, y, 1 + rn() * 1.6, 1 + rn() * 1.6); }
  } else if (kind === 'concrete') {
    put((x, y) => 212 + 22 * (fbm(x, y, 16, 3) - 0.5) + 14 * (vn(x, y, 128) - 0.5));
    g.fillStyle = grey(150); g.fillRect(0, 0, N, 2); g.fillRect(0, 0, 2, N); // derz: her tekrar bir plak
  } else if (kind === 'stone') {
    put((x, y) => 120);
    const n = 4, s = N / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const off = j % 2 ? s / 2 : 0, x0 = i * s + off + 3, y0 = j * s + 3, w = s - 6, c = 170 + rn() * 60;
      wrap(x0 + w / 2, y0 + w / 2, s, (cx, cy) => { g.fillStyle = grey(c); g.fillRect(cx - w / 2, cy - w / 2, w, w); });
    }
    const st = g.getImageData(0, 0, N, N); for (let k = 0, y = 0; y < N; y++) for (let x = 0; x < N; x++, k += 4) { const d = (fbm(x, y, 16, 2) - 0.5) * 40; st.data[k] = st.data[k + 1] = st.data[k + 2] = Math.max(0, Math.min(255, st.data[k] + d)); } g.putImageData(st, 0, 0);
  } else if (kind === 'snow') {
    put((x, y) => 236 + 12 * (fbm(x, y, 16, 3) - 0.5) + 8 * (vn(x, y, 128) - 0.5));
  } else if (kind === 'water') {
    put((x, y) => 200 + 45 * Math.sin((x + y * 0.3 + 40 * fbm(x, y, 4, 3)) / N * Math.PI * 2 * 6) * 0.5 + 20 * (fbm(x, y, 8, 2) - 0.5));
  } else put(() => 240); // studio
  // alfa kanalı: desenden bağımsız, döşenebilir iri gürültü (160–255; düşük alfa premultiply ile rengi bozar). Gölgelendirici
  // onu çok düşük ölçeklerde okur: karışım maskesi + geniş açık / koyu bölgeler. Malzeme saydam değil, alfa görünmez.
  const ad = g.getImageData(0, 0, N, N); for (let k = 3, y = 0; y < N; y++) for (let x = 0; x < N; x++, k += 4) ad.data[k] = 160 + Math.round(95 * fbm(x, y, 4, 4)); g.putImageData(ad, 0, 0);
  return (_groundCv[kind] = cv);
}
// harita iki ölçekte + düşük frekanslı karışım maskesi + çok geniş açık / koyu lekeler: kuşbakışı tekrar ızgarası kaybolur
function groundAntiTile(m, custom) {
  if (!custom) m.defines = Object.assign({}, m.defines, { GROUND_MACRO_A: '' }); // yordamsal doku: iri gürültü alfa kanalında
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', [
      '#ifdef USE_MAP',
      '  vec4 gT1 = texture2D( map, vUv );',
      '  vec4 gT2 = texture2D( map, vUv * 0.3711 + vec2( 0.123, 0.587 ) );',
      '#ifdef GROUND_MACRO_A',
      '  float gN1 = ( texture2D( map, vUv * 0.0417 + vec2( 0.31, 0.77 ) ).a - 0.63 ) * 2.7 + 0.5;',
      '  float gN2 = ( texture2D( map, vUv * 0.0093 + vec2( 0.53, 0.11 ) ).a - 0.63 ) * 2.7 + 0.5;',
      '  float gN3 = ( texture2D( map, vUv * 0.0021 + vec2( 0.17, 0.41 ) ).a - 0.63 ) * 2.7 + 0.5;',
      '#else',
      '  float gN1 = texture2D( map, vUv * 0.0417 + vec2( 0.31, 0.77 ) ).g;',
      '  float gN2 = texture2D( map, vUv * 0.0093 + vec2( 0.53, 0.11 ) ).g;',
      '  float gN3 = gN2;',
      '#endif',
      '  vec4 texelColor = mix( gT1, gT2, smoothstep( 0.35, 0.65, gN1 ) );',
      '  texelColor.rgb *= 0.8 + 0.22 * gN2 + 0.18 * gN3;',
      '  texelColor.a = 1.0;',
      '  texelColor = mapTexelToLinear( texelColor );',
      '  diffuseColor *= texelColor;',
      '#endif'].join('\n'));
  };
  return m;
}
function groundTex(kind, scale) {
  const R2 = 40000; let t;
  if (kind.startsWith('tex:')) {
    const id = kind.slice(4), meta = texMeta(id), e = TEX.get(id);
    if (!meta || !e || !e.img) return null;
    t = _groundTex[kind]; if (!t || t.image !== e.img) { t = new THREE.Texture(e.img); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; t.needsUpdate = true; _groundTex[kind] = t; }
    t.repeat.set(R2 / (scale || meta.w), R2 / (scale || meta.h)); return t;
  }
  t = _groundTex[kind];
  if (!t) { t = new THREE.CanvasTexture(groundCanvas(kind)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.encoding = THREE.sRGBEncoding; _groundTex[kind] = t; }
  const s = scale || GROUND_TILE[kind] || 300; t.repeat.set(R2 / s, R2 / s); return t;
}
function groundMat(mode) {
  const g = groundP(P); let kind = g.kind;
  if (kind === 'auto') { if (mode === 'cad') return null; if (mode === 'paper') return new THREE.MeshLambertMaterial({ color: 0xf3f1ec, side: THREE.DoubleSide }); kind = 'grass'; }
  if (kind === 'none') return mode === 'cad' ? null : new THREE.MeshLambertMaterial({ color: 0xf3f1ec, side: THREE.DoubleSide }); // görünmez zemin: malzeme önemsiz
  const custom = kind.startsWith('tex:'), map = groundTex(kind, g.scale);
  const col = new THREE.Color(g.color || (custom ? '#ffffff' : GROUND_COL[kind]));
  if (!map) return mode === 'cad' ? null : new THREE.MeshLambertMaterial({ color: col, side: THREE.DoubleSide }); // doku henüz yüklenmedi
  if (mode === 'cad') { if (!isLight()) col.multiplyScalar(0.55); return groundAntiTile(new THREE.MeshLambertMaterial({ color: col, map, side: THREE.DoubleSide }), custom); }
  const water = kind === 'water', bump = custom ? 0.6 : GROUND_BUMP[kind] || 0;
  return groundAntiTile(new THREE.MeshPhongMaterial(Object.assign({ color: col, map, shininess: water ? 70 : kind === 'snow' ? 12 : 4, specular: water ? 0x557788 : kind === 'snow' ? 0x222222 : 0x111111, side: THREE.DoubleSide },
    bump ? { bumpMap: map, bumpScale: bump } : {})), custom);
}
// eski ad (gökyüzü renderı / canlı görünüm testleri): proje zemini, auto = çim
function grassGroundMat() { return groundMat('real'); }
/* ---------- Gerçekçi görünüm katmanı (#87) ----------
   CAD görünümü ucuz Lambert malzemelerle kalır. Gerçekçi render ve canlı gerçekçi görünüm (#81) sahneyi bu katmandan
   geçirir: her malzemenin fiziksel tabanlı (MeshStandardMaterial) karşılığı yüzey türüne göre pürüzlülük / metal değeri
   alır, zemin dokuları temadan bağımsız açık hâline + kabartma ve pürüzlülük haritalarına geçer, gökyüzünden üretilen
   ortam haritası yansıma verir, ışıklar güneş yüksekliğine bağlanır, duvar dipleri ve mobilya altları hafifçe koyulur.
   Hiçbir şey P'ye yazılmaz; restore() sahneyi olduğu gibi geri verir, dispose() üretilen her şeyi bırakır. */
const REAL_FLOOR = { wood: [0.5, 0.6], tile: [0.22, 1.2], marble: [0.12, 0.25], carpet: [0.97, 0.8], concrete: [0.85, 0.5], stone: [0.8, 1.4], grass: [0.95, 1.2], gravel: [0.95, 1.2], deck: [0.7, 1.2], asphalt: [0.9, 0.6] }; // [pürüzlülük, kabartma]
const REAL_FURN = [[/^(wc|bidet|basin|tub|shower|sinkK)/, 0.14, 0], [/^(fridge|dish|wm|stove|ac|printer)/, 0.34, 0.65], [/^(sofa|armchair|bed|bunk|crib|rug|chair|ochair)/, 0.96, 0], [/^car$/, 0.28, 0.55], [/^(plant|tree)$/, 0.9, 0], [/^(tv|wmirror)/, 0.25, 0.2]]; // porselen, beyaz eşya, kumaş, oto boyası, bitki, ekran / ayna
const RENDER_MOODS = { day: ['☀ Gün ışığı', '☀ Daylight'], evening: ['🌇 Sıcak akşam', '🌇 Warm evening'], night: ['🌙 Gece', '🌙 Night'] };
// gökyüzünden ortam (yansıma) haritası; güneş yüksekliği değişmedikçe yeniden üretilmez
function realEnv(sv) {
  if (!T3 || !T3.r || !THREE.PMREMGenerator) return null;
  const key = Math.round(Math.asin(clamp(sv.y, -1, 1)) * 180 / Math.PI / 4);
  if (T3.env && T3.env.key === key) return T3.env.rt.texture;
  try {
    const pm = new THREE.PMREMGenerator(T3.r), sc = new THREE.Scene(), sky = makeSky(sv, T3.cam, T3.fit);
    // PMREM hedefi RGBE kodludur: gökyüzü gölgelendiricisi ham (sRGB) renk yazar, burada doğrusala çevrilip kodlanmalı
    // (yoksa değerler 2^127 ile çarpılmış gibi okunur ve bütün yüzeyler kararır)
    const skyM = sky.mesh.material;
    skyM.fragmentShader = skyM.fragmentShader.replace(/gl_FragColor\.rgb \+=[^\n]*/, 'gl_FragColor = linearToOutputTexel(vec4(pow(max(gl_FragColor.rgb, 0.0), vec3(2.2)), 1.0));');
    sky.mesh.position.set(0, 0, 0); sc.add(sky.mesh);
    const rt = pm.fromScene(sc, 0.03, 1, 50000);
    pm.dispose(); sky.mesh.geometry.dispose(); sky.mesh.material.dispose();
    if (T3.env) T3.env.rt.dispose();
    T3.env = { key, rt };
    return rt.texture;
  } catch (_) { return null; }
}
function realClass(o, furnCls) {
  for (let p = o; p; p = p.parent) {
    const u = p.userData || {};
    if (u.opId) return 'op';
    const fid = u.furnId || u.furnInst; // furnInst: aynı eşyaların InstancedMesh'i (furnInstances3D)
    if (fid) {
      if (!furnCls.has(fid)) { const fd = findAnyFloor(fid), t = (fd && fd.o.type) || ''; furnCls.set(fid, REAL_FURN.find(r => r[0].test(t)) || null); }
      return furnCls.get(fid) || 'furn';
    }
    if (u.wallId) return 'wall';
    if (u.roomId) return 'room';
    if (u.slabId || u.slab) return 'slab';
  }
  return 'misc';
}
function contactTex(radial) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gd = radial ? g.createRadialGradient(32, 32, 8, 32, 32, 32) : g.createLinearGradient(0, 0, 0, 64);
  gd.addColorStop(0, 'rgba(0,0,0,0.85)'); if (radial) gd.addColorStop(0.62, 'rgba(0,0,0,0.5)'); gd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
// güneşe bağlı ışık değerleri (#87, #122): realLook ve kaydırıcı önizlemesi (liveSunPreview, #191) aynı formülü kullanır
function realSunLight(o, sk, sinA, eve, nt, moonC) {
  if (o.isHemisphereLight) { o.color.copy(sk.hor).lerp(new THREE.Color(0xffffff), 0.5).lerp(new THREE.Color(0x5a6b9a), nt); o.groundColor.setHex(eve ? 0xffb877 : 0xb9a58c).multiplyScalar(1 - 0.8 * nt); o.intensity = (eve ? 0.5 : 0.2 + 0.12 * sinA) * (1 - 0.72 * nt); }
  else if (o.isDirectionalLight && o.castShadow) { o.intensity = (0.75 + 0.75 * sinA) * (eve ? 0.75 : 1) * (1 - nt) + 0.16 * nt; if (nt) o.color.lerp(moonC, nt); } // gece: ay ışığı (#122)
  else if (o.isDirectionalLight) { o.color.setHex(eve ? 0xffc58a : 0xffe9cf); o.intensity = (eve ? 0.5 : 0.22) * (1 - 0.85 * nt); }
}
function realLook(S, sv, opts = {}) {
  const alt = Math.asin(clamp(sv.y, -1, 1)) * 180 / Math.PI, sinA = Math.sin(clamp(alt, 2, 89) * Math.PI / 180);
  const swaps = [], made = [], texs = [], decals = [], C = { floorTex: {}, texs }, cache = new Map(), furnCls = new Map();
  const std = (m, cls, mesh) => {
    if (!m || !m.color || m.isMeshStandardMaterial || m.isShaderMaterial) return m;
    const fk = m.userData && m.userData.fk; // alt parça yüzeyi (#93): sf() ile etiketli malzeme
    if (fk === 'ember') return m;            // köz ışıktan bağımsız parlamaya devam eder
    let tr = m.transparent;
    const clipOn = !!(T3.r && T3.r.clippingPlanes && T3.r.clippingPlanes.length);
    const closed = !tr && !clipOn && !!(mesh && mesh.geometry && mesh.geometry.userData && mesh.geometry.userData.closed);
    const key = m.uuid + '|' + (Array.isArray(cls) ? cls[1] + ',' + cls[2] : cls) + (closed ? '|F' : '|D');
    if (cache.has(key)) return cache.get(key);
    let r = 0.78, mt = 0, map = m.map, bump = null, bs = 0, rough = null, color = m.color, op = m.opacity, env = 0.3;
    if (map && map.fpKind) {
      if (map.fpKind === 'water') { r = 0.06; env = 1.1; }
      else {
        [r, bs] = REAL_FLOOR[map.fpKind] || [0.8, 0.6];
        if (!map.fpLt || !map.fpReal) map = floorTexture(map.fpKind, map.fpColor, true, C, true); // temadan bağımsız, malzeme tonu baskın doku
        bump = map.fpBump; rough = map.fpRough; if (rough) r = Math.min(1, r / 0.55);
      }
    } else if (fk) {
      // ahşap / kumaş / taş / krom / porselen …: türün pürüzlülük + metal değeri, dokusu kabartma haritası olur
      const sp = SURF[fk] || [0.7, 0, 0.3]; r = sp[0]; mt = sp[1];
      if (map && sp[2]) { bump = map; bs = sp[2]; }
      env = fk === 'glass' || fk === 'water' ? 1.1 : r < 0.2 ? 1 : r < 0.45 ? 0.7 : 0.35;
    } else if (cls === 'room' && !map && !mesh.userData.glassFloor) {
      // kaplaması seçilmemiş oda: saydam pastel yerine nötr, hafif renkli şap
      map = floorTexture('concrete', mixHex('#' + m.color.getHexString(), '#e9e4da', 0.72), true, C);
      color = new THREE.Color(0xffffff); r = 0.82; bump = map.fpBump; bs = 0.4; tr = false; op = 1;
    } else if (tr) { r = 0.05; env = 1; }                                                   // cam
    else if (m.isMeshPhongMaterial) { if (m.shininess >= 80) { r = 0.3; mt = 0.85; env = 0.9; } else { r = 0.25; env = 0.7; } } // parça: metal / parlak
    else if (Array.isArray(cls)) { r = cls[1]; mt = cls[2]; if (r < 0.4) env = 0.8; }
    else if (cls === 'wall') r = 0.92;
    else if (cls === 'op') r = 0.5;                                                         // doğrama: saten
    else if (cls === 'slab') r = 0.88;
    else if (cls === 'furn') r = 0.55;                                                      // ahşap mobilya: saten
    const n = new THREE.MeshStandardMaterial({ color, map, roughness: r, metalness: mt, transparent: tr, opacity: op, side: closed ? THREE.FrontSide : m.side, depthWrite: m.depthWrite, bumpMap: bump, bumpScale: bs, roughnessMap: rough, envMapIntensity: env });
    made.push(n); cache.set(key, n);
    return n;
  };
  if (opts.mats !== false) S.traverse(o => {
    if (!o.isMesh || o === T3.ground || o.userData.fpDecal || !o.material) return;
    const cls = realClass(o, furnCls), nm = Array.isArray(o.material) ? o.material.map(m => std(m, cls, o)) : std(o.material, cls, o);
    swaps.push({ o, mat: o.material }); o.material = nm;
  });
  // ışık dengesi: güneş yüksekliğine bağlı gökyüzü / zemin yansıması, sıcak dolgu (kapalı odalar düz gri kalmasın)
  const lit = [], sk = skyColors(alt), eve = opts.mood === 'evening', nt = nightOf(alt), moonC = new THREE.Color(0xa9bfff);
  S.traverse(o => {
    if (!o.isLight || o.userData.fix) return; // armatür havuzu kendi değerlerini taşır; geri yüklemek açılıp kapanan lambayı eski haline döndürürdü
    lit.push({ l: o, i: o.intensity, c: o.color.clone(), g: o.groundColor ? o.groundColor.clone() : null });
    realSunLight(o, sk, sinA, eve, nt, moonC);
  });
  const oldEnv = S.environment; S.environment = opts.mats !== false ? realEnv(sv) : oldEnv;
  // gece (#122): pozlama hafif artar; pencere camları içeriden sıcak parlar (dışarıdan bakınca ev yaşıyor görünür)
  const oldExp = T3.r ? T3.r.toneMappingExposure : null; if (T3.r && nt) T3.r.toneMappingExposure = oldExp + 0.35 * nt;
  if (nt > 0.2 && opts.mats !== false) for (const sw of swaps) { const m = sw.o.material; if (m && m.isMeshStandardMaterial && m.transparent && realClass(sw.o, furnCls) === 'op' && m.emissive) { m.emissive.setHex(0xffb86b); m.emissiveIntensity = 0.45 * nt; } }
  // temas gölgesi: duvar dibi şeritleri ve mobilya altı lekeleri (InstancedMesh ile 2 çizim çağrısında toplanır)
  const kids = S.children.filter(c => c.userData && (c.userData.furnId || (c.userData.wallId && !c.isMesh)));
  if (opts.contact !== false && kids.length && kids.length < 1200) {
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    const mk = radial => { const t = contactTex(radial); texs.push(t); const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: radial ? 0.4 : 0.36, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); made.push(m); return m; };
    const blob = mk(true), strip = mk(false), polys = new Map(), blobMats = [], stripMats = [];
    const onSlab = (fl, i, pt) => { if (!polys.has(i)) polys.set(i, [...slabPolys(fl), ...(fl.slabs || []).map(x => x.pts)]); return polys.get(i).some(pg => pointInPoly(pt, pg)); };
    const m4 = new THREE.Matrix4(), v3 = new THREE.Vector3(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), eu = new THREE.Euler();
    const pushM = (arr, x, y, z, sx, sz, ry) => { v3.set(x, y, z); eu.set(0, ry, 0); q4.setFromEuler(eu); s3.set(sx, 1, sz); arr.push(m4.clone().compose(v3, q4, s3)); };
    for (const c of kids) {
      const fd = findAnyFloor(c.userData.furnId || c.userData.wallId); if (!fd) continue;
      if (fd.kind === 'furn') {
        const o = fd.o; if (furnElev(o) !== 0 || o.k === 'roof' || o.type === 'rug' || o.type === 'pool') continue;
        pushM(blobMats, c.position.x, c.position.y + 1.6, c.position.z, o.w + 26, o.d + 26, c.rotation.y);
      } else if (fd.kind === 'wall' && !isLowWall(fd.o) && !wallElev(fd.o)) {
        const w = fd.o, Ln = wLen(w); if (Ln < 1) continue;
        const nx = -(w.b.y - w.a.y) / Ln, ny = (w.b.x - w.a.x) / Ln, mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2, off = w.t / 2 + 9;
        for (const sgn of [1, -1]) if (onSlab(fd.floor, fd.floorIdx, { x: mx + nx * off * sgn, y: my + ny * off * sgn })) pushM(stripMats, c.position.x + nx * off * sgn, c.position.y + 1.6, c.position.z + ny * off * sgn, Ln, 18, c.rotation.y + (sgn > 0 ? 0 : Math.PI));
      }
    }
    const buildInst = (mat2, list) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat2, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true;
      im.userData.fpDecal = true; im.renderOrder = 1; im.frustumCulled = false; im.raycast = () => {};
      S.add(im); decals.push(im);
    };
    buildInst(blob, blobMats); buildInst(strip, stripMats);
    made.push(geo);
  }
  return {
    count: made.length, decals: decals.reduce((a, d) => a + (d.count || 1), 0),
    restore() {
      for (let i = swaps.length - 1; i >= 0; i--) swaps[i].o.material = swaps[i].mat;
      for (const s of lit) { s.l.intensity = s.i; s.l.color.copy(s.c); if (s.g) s.l.groundColor.copy(s.g); }
      S.environment = oldEnv; if (T3.r && oldExp != null) T3.r.toneMappingExposure = oldExp;
      for (const d of decals) S.remove(d);
    },
    dispose() { for (const d of decals) if (d.dispose) d.dispose(); for (const m of made) m.dispose(); for (const t of texs) t.dispose(); },
  };
}
function applyLive3D() {
  if (!T3 || !T3.scene) return;
  const S = T3.scene, old = T3.live; T3.live = null; T3.emaMs = 0;
  // bırakılan gerçekçi malzemeler bir kare sonra dispose edilir (#106): yeniden kurulan sahne aynı shader'ları devralır
  if (old && old.real) { old.real.restore(); const r = old.real; dispose3DLater([{ dispose: () => r.dispose() }]); }
  if (old) { S.remove(old.sky); old.sky.geometry.dispose(); dispose3DLater([old.sky.material, ...old.mats]); S.fog = null; }
  if (!ui.live3d) {
    syncFixVisuals(lightsActive3D()); syncFixPool();
    if (T3.fix && T3.fix.pts[0].parent === S) assignFixLights();
    markScene3D(); return;
  }
  const st = ui.studio, sv = sunVector(st.az, st.alt), sky = makeSky(sv, T3.cam, T3.fit);
  const ground = groundMat('real'), slab = new THREE.MeshLambertMaterial({ color: 0xded8cc, side: THREE.DoubleSide });
  const nt0 = nightOf(st.alt); if (nt0) { ground.color.multiplyScalar(1 - 0.7 * nt0); slab.color.multiplyScalar(1 - 0.5 * nt0); } // gece (#122): çim karanlıkta; iç mekân ışığının duvardan sızması belirgin olmasın
  S.traverse(o => {
    if (o.isLineSegments) { if (o.type !== 'BoxHelper') o.visible = false; } // seçim kutusu görünür kalır
    else if (o.userData && o.userData.slab) o.material = slab;
  });
  if (T3.ground) T3.ground.material = ground;
  const lv = litVector(st.az, st.alt); markShadows(); // güneş batınca gölge ışığı aydır (#122); güneş yer değiştirdi → gölgeler bir kez (#128)
  for (const l of shadowLights(S)) {
    const tg = l.target.position, d0 = l.position.distanceTo(tg);
    l.position.set(tg.x + lv.x * d0, tg.y + lv.y * d0, tg.z + lv.z * d0);
    l.color.setHex(st.alt < 20 && st.alt >= 1 ? 0xffc58a : 0xfff6e8);
  }
  syncFixVisuals(lightsActive3D()); syncFixPool();
  const real = realLook(S, sv, { mood: st.mood }); // fiziksel malzemeler + yansıma + güneşe bağlı ışık + temas gölgesi (#87)
  if (T3.fix && T3.fix.pts[0].parent === S) assignFixLights();
  S.add(sky.mesh); S.fog = sky.fog; S.background = sky.horizon;
  T3.live = { sky: sky.mesh, fog: sky.fog, mats: [ground, slab], real };
  markScene3D(); req3D();
}
/* Güneş kaydırıcısı sürüklenirken (#191) applyLive3D her adımda gerçekçi malzemeleri, gökyüzünü ve zemini baştan
   kuruyordu. Sürükleme sırasında yalnız güneş / gölge ışığı, ışık renkleri ve gökyüzü uniform'ları güncellenir (kare
   başına en fazla bir kez); bırakınca (change) applyLive3D bir kez çalışır ve yansıma haritası dahil son görüntüyü kurar. */
let liveSunRaf = 0;
function liveSunPreview() {
  if (!T3 || !T3.scene || !ui.live3d || !T3.live || !T3.live.sky) { applyLive3D(); return; }
  const S = T3.scene, st = ui.studio, sv = sunVector(st.az, st.alt), lv = litVector(st.az, st.alt);
  const alt = Math.asin(clamp(sv.y, -1, 1)) * 180 / Math.PI, sinA = Math.sin(clamp(alt, 2, 89) * Math.PI / 180);
  const sk = skyColors(alt), nt = nightOf(alt), eve = st.mood === 'evening', moonC = new THREE.Color(0xa9bfff);
  for (const l of shadowLights(S)) {
    const tg = l.target.position, d0 = l.position.distanceTo(tg);
    l.position.set(tg.x + lv.x * d0, tg.y + lv.y * d0, tg.z + lv.z * d0);
    l.color.setHex(st.alt < 20 && st.alt >= 1 ? 0xffc58a : 0xfff6e8);
  }
  S.traverse(o => { if (o.isLight && !o.userData.fix) realSunLight(o, sk, sinA, eve, nt, moonC); });
  const u = T3.live.sky.material.uniforms;
  u.zen.value.copy(sk.zen); u.hor.value.copy(sk.hor); u.gnd.value.copy(sk.gnd); u.glow.value.copy(sk.glow);
  u.sun.value.set(sv.x, sv.y, sv.z).normalize(); u.moon.value.set(-sv.x, 0.57, -sv.z).normalize(); u.night.value = Math.pow(nt, 1.5);
  if (T3.live.fog) T3.live.fog.color.copy(sk.hor);
  if (S.background && S.background.isColor) S.background.copy(sk.hor);
  markShadows(); req3D();
}
function liveSunSoon() { if (!liveSunRaf) liveSunRaf = requestAnimationFrame(() => { liveSunRaf = 0; liveSunPreview(); }); }
function liveSunDone() { if (liveSunRaf) { cancelAnimationFrame(liveSunRaf); liveSunRaf = 0; } applyLive3D(); }
function syncLiveUI() { const b = $('#b3dLive'); if (b) b.classList.toggle('on', !!ui.live3d); syncNightUI(); }
function setLive3D(on) {
  ui.live3d = !!on; syncLiveUI();
  if (!ui.live3d) resetNavDpr3D();
  try { localStorage.setItem('fp_live3d', on ? '1' : '0'); } catch (_) {}
  if (!T3 || !ui.view3d) return;
  if (on) applyLive3D(); else build3D(true); // kapatırken sahne baştan kurulur: kenarlar, malzemeler, ışık ve arka plan eksiksiz geri gelir
  toast(on ? L('🌤 Canlı gerçekçi görünüm açık', '🌤 Live realistic view on') : L('CAD görünümü', 'CAD view'));
}
try { ui.live3d = localStorage.getItem('fp_live3d') === '1'; } catch (_) { ui.live3d = false; }
try { ui.dayLights = localStorage.getItem('fp_daylights') === '1'; } catch (_) { ui.dayLights = false; }
try { if (localStorage.getItem('fp_night') === '1' && ui.live3d) { ui.studio.dayAlt = ui.studio.alt; ui.studio.alt = NIGHT_ALT; ui.studio.mood = 'night'; } ui.autoRoomLight = localStorage.getItem('fp_autoroom') !== '0'; } catch (_) { ui.autoRoomLight = true; }
function req3D() { if (T3) T3.dirty = true; }
/* ---------- Aynalar: düzlemsel yansıma ----------
   Ayna camları (furn3D: wmirror, vanity → userData.fpMirror) gerçek yansıma gösterir. Ucuz tutmak için:
   • en fazla MIRROR_MAX (2) ayna yansıtır: kameraya dönük, görüş alanında, MIRROR_FAR içinde olanlardan ekranda en büyük
     görünenler (alan / uzaklık²); kalanlar krom camla (realLook yansıma haritası) kalır;
   • yansıma yalnızca bir kare çizildiğinde (render on demand) ve yalnızca aynanın ekrandaki dikdörtgeninde (scissor) çizilir;
   • hedef çözünürlük çizim tamponunun MIRROR_Q'su (gezinirken MIRROR_Q_NAV), en uzun kenar ≤ 1024, 64 px adımlarla
     (boyut her karede değişip yeniden ayrılmasın); kare başına bellek ayırma yok (sabit karalama nesneleri);
   • eğik yakın düzlem (oblique clip) aynanın arkasını keser; gölge haritaları durağan (#128), ayrı gölge geçişi yok;
   • hedef dokusu ekranla aynı kodlamada (sRGB) — sahne malzemeleri yansıma geçişi için yeni shader derlemez;
   • ortografik kamerada ve düşük detayda (det 0) kapalıdır.
   Kaplama düzlemi fpDecal + raycast yok: seçim, gerçekçi görünüm ve stil malzeme değişimleri onu atlar; tıklama camı seçer. */
const MIRROR_MAX = 2, MIRROR_FAR = 2500, MIRROR_Q = 0.6, MIRROR_Q_NAV = 0.4, MIRROR_RT_MAX = 1024;
const MIRROR_NEUTRAL = new Set(['#dbeafe', '#e8eef2', '#cbd5e1', '#ffffff', '#e2e8f0', '#f1f5f9']);
function mirrorTintHex(hex) {
  if (!hex || typeof hex !== 'string') return 0xe8eef2;
  const h = hex6(hex).toLowerCase();
  if (MIRROR_NEUTRAL.has(h)) return 0xe8eef2;
  const [r, g, b] = hex2rgb(h);
  const tr = Math.round(r * 0.65 + 255 * 0.35), tg = Math.round(g * 0.65 + 255 * 0.35), tb = Math.round(b * 0.65 + 255 * 0.35);
  return (tr << 16) | (tg << 8) | tb;
}
function mirrorPartMeta(p, fallbackColor) {
  if (!p || p.mat !== 'mirror') return null;
  const tint = mirrorTintHex(p.color || fallbackColor);
  if (p.type === 'sphere') return null;
  if (p.type === 'cyl') return { shape: 'disc', cap: p.axis === 'x' ? -1 : 1, tint };
  if (p.type === 'extrude' && Array.isArray(p.pts) && p.pts.length >= 3) {
    return { shape: 'poly', pts: p.pts, yOff: partTilted(p) ? p.h / 2 : p.h, tint };
  }
  const face = p.d <= p.w && p.d <= p.h ? '+z' : p.h <= p.w && p.h <= p.d ? '+y' : '+x';
  return { shape: 'rect', face, tint };
}
function mirrorPool() {
  if (T3.mirror) return T3.mirror;
  const slot = () => {
    const rt = new THREE.WebGLRenderTarget(64, 64, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, encoding: T3.r.outputEncoding });
    rt.texture.generateMipmaps = false; rt.scissorTest = true;
    const mat = new THREE.ShaderMaterial({
      uniforms: { tMap: { value: rt.texture }, tMat: { value: new THREE.Matrix4() }, tint: { value: new THREE.Color(0xe8eef2) } },
      vertexShader: 'uniform mat4 tMat; varying vec4 vUv; void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vUv = tMat * wp; gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: 'uniform sampler2D tMap; uniform vec3 tint; varying vec4 vUv; void main() { gl_FragColor = vec4(texture2DProj(tMap, vUv).rgb * tint, 1.0); }',
      toneMapped: false, fog: false
    });
    return { rt, mat, W: 64, H: 64 };
  };
  const V = () => new THREE.Vector3();
  T3.mirror = {
    slots: Array.from({ length: MIRROR_MAX }, slot), pick: new Array(MIRROR_MAX).fill(null),
    vc: new THREE.PerspectiveCamera(), fr: new THREE.Frustum(), pv: new THREE.Matrix4(), rot: new THREE.Matrix4(), c: new THREE.Vector2(),
    cp: V(), p: V(), n: V(), v: V(), look: V(), tg: V(), q: new THREE.Vector4(), cl: new THREE.Vector4(), pl: new THREE.Plane()
  };
  return T3.mirror;
}
// build3D sonunda: işaretli camlara birer kaplama düzlemi (gizli; mirrorsUpdate gösterir). Düzlem sahneyle birlikte atılır.
function mirrors3D(S) {
  const L = T3.mirrors = [];
  if (!T3.det) return;
  const found = []; S.traverse(m => { if (m.isMesh && m.userData.fpMirror) found.push(m); });
  if (!found.length) return;
  const M = mirrorPool();
  S.updateMatrixWorld(true);
  for (const m of found) {
    const info = typeof m.userData.fpMirror === 'object' ? m.userData.fpMirror : { shape: 'rect', face: '+z', tint: 0xe8eef2 };
    let geo, bx0 = -0.5, bx1 = 0.5, by0 = -0.5, by1 = 0.5, cx = 0, cy = 0;
    let rx = 0, ry = 0, px = 0, py = 0, pz = 0;
    if (info.shape === 'disc') {
      geo = new THREE.CircleGeometry(1, 32);
      const cap = info.cap === -1 ? -1 : 1;
      rx = cap > 0 ? -Math.PI / 2 : Math.PI / 2;
      py = cap * (0.5 + 0.05 / Math.max(0.01, Math.abs(m.scale.y)));
      bx0 = -1; bx1 = 1; by0 = -1; by1 = 1;
    } else if (info.shape === 'poly' && Array.isArray(info.pts) && info.pts.length >= 3) {
      geo = new THREE.ShapeGeometry(new THREE.Shape(info.pts.map(q => new THREE.Vector2(q.x, -q.y))));
      geo.computeBoundingBox();
      const bb = geo.boundingBox;
      rx = -Math.PI / 2;
      py = info.yOff + 0.05;
      bx0 = bb.min.x; bx1 = bb.max.x; by0 = bb.min.y; by1 = bb.max.y;
      cx = (bx0 + bx1) / 2; cy = (by0 + by1) / 2;
    } else {
      geo = new THREE.PlaneGeometry(1, 1);
      if (info.face === '+y') {
        rx = -Math.PI / 2;
        py = 0.5 + 0.05 / Math.max(0.01, Math.abs(m.scale.y));
      } else if (info.face === '+x') {
        ry = Math.PI / 2;
        px = 0.5 + 0.05 / Math.max(0.01, Math.abs(m.scale.x));
      } else {
        pz = 0.5 + 0.05 / Math.max(0.01, Math.abs(m.scale.z));
      }
    }
    const ov = new THREE.Mesh(geo, M.slots[0].mat);
    ov.rotation.set(rx, ry, 0);
    ov.position.set(px, py, pz);
    ov.raycast = () => {}; ov.userData.fpDecal = true; ov.userData.mirrorOv = true; ov.visible = false;
    m.add(ov);
    ov.updateWorldMatrix(true, false);
    ov.matrixWorld.extractBasis(M.look, M.tg, M.n);
    const area = M.look.length() * (bx1 - bx0) * M.tg.length() * (by1 - by0) * (info.shape === 'disc' ? Math.PI / 4 : 1);
    L.push({ ov, area, score: 0, bx0, bx1, by0, by1, cx, cy, tint: new THREE.Color(info.tint != null ? info.tint : 0xe8eef2) });
  }
}
function mirrorShown(o) { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; }
// q: çizim tamponunun kesri (0 = hepsi kapalı), cap: hedefin en uzun kenarı (px)
function mirrorsUpdate(q, cap = MIRROR_RT_MAX) {
  const L = T3.mirrors; if (!L || !L.length) return;
  for (const e of L) e.ov.visible = false;
  const cam = T3.cam; if (!(q > 0) || !cam.isPerspectiveCamera) return;
  const M = mirrorPool(), r = T3.r;
  cam.updateMatrixWorld(); M.cp.setFromMatrixPosition(cam.matrixWorld);
  M.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); M.fr.setFromProjectionMatrix(M.pv);
  for (const e of L) {
    e.score = 0;
    const o = e.ov; if (!o.parent || !mirrorShown(o.parent)) continue;
    o.updateMatrixWorld();
    M.p.set(e.cx, e.cy, 0).applyMatrix4(o.matrixWorld);
    o.matrixWorld.extractBasis(M.look, M.tg, M.n);
    M.n.crossVectors(M.look, M.tg).normalize();
    M.v.subVectors(M.cp, M.p); const d = M.v.length();
    if (d > MIRROR_FAR || M.v.dot(M.n) <= 0.5 || !M.fr.intersectsObject(o)) continue; // arkası dönük ya da görüş dışında
    e.score = e.area / Math.max(400, d * d);
  }
  let n = 0;
  for (; n < MIRROR_MAX; n++) {
    let best = null; for (const e of L) if (e.score > 0 && (!best || e.score > best.score)) best = e;
    if (!best) break; best.score = -1; M.pick[n] = best;
  }
  if (!n) return;
  const db = r.getDrawingBufferSize(M.c), k = Math.min(q, cap / Math.max(db.x, db.y, 1));
  const W = Math.max(64, Math.round(db.x * k / 64) * 64), H = Math.max(64, Math.round(db.y * k / 64) * 64);
  const prev = r.getRenderTarget();
  for (let i = 0; i < n; i++) mirrorRender(M, M.slots[i], M.pick[i], W, H);
  r.setRenderTarget(prev);
  for (let i = 0; i < n; i++) { const e = M.pick[i]; e.ov.material = M.slots[i].mat; e.ov.visible = true; M.pick[i] = null; }
}
function mirrorRender(M, s, e, W, H) {
  const r = T3.r, cam = T3.cam, vc = M.vc, o = e.ov;
  if (s.W !== W || s.H !== H) { s.rt.setSize(W, H); s.W = W; s.H = H; }
  M.p.set(e.cx, e.cy, 0).applyMatrix4(o.matrixWorld);
  o.matrixWorld.extractBasis(M.look, M.tg, M.n);
  M.n.crossVectors(M.look, M.tg).normalize();
  s.mat.uniforms.tint.value.copy(e.tint);
  // kamerayı ayna düzlemine göre yansıt (three.js Reflector ile aynı kurgu)
  M.v.subVectors(M.p, M.cp).reflect(M.n).negate().add(M.p);
  M.rot.extractRotation(cam.matrixWorld);
  M.look.set(0, 0, -1).applyMatrix4(M.rot).add(M.cp);
  M.tg.subVectors(M.p, M.look).reflect(M.n).negate().add(M.p);
  vc.position.copy(M.v); vc.up.set(0, 1, 0).applyMatrix4(M.rot).reflect(M.n); vc.lookAt(M.tg);
  vc.near = cam.near; vc.far = cam.far; vc.updateMatrixWorld(); vc.projectionMatrix.copy(cam.projectionMatrix);
  s.mat.uniforms.tMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
  // scissor: aynanın 4 köşesinin yansıma kamerasındaki dikdörtgeni (+2 px); köşe kameranın arkasındaysa tüm hedef
  M.pv.multiplyMatrices(vc.projectionMatrix, vc.matrixWorldInverse);
  let x0 = 1, y0 = 1, x1 = -1, y1 = -1, full = false;
  for (let c = 0; c < 4; c++) {
    M.cl.set(c & 1 ? e.bx1 : e.bx0, c & 2 ? e.by1 : e.by0, 0, 1).applyMatrix4(o.matrixWorld).applyMatrix4(M.pv);
    if (M.cl.w <= 1e-3) { full = true; break; }
    const nx = M.cl.x / M.cl.w, ny = M.cl.y / M.cl.w;
    if (nx < x0) x0 = nx; if (nx > x1) x1 = nx; if (ny < y0) y0 = ny; if (ny > y1) y1 = ny;
  }
  if (full) { x0 = y0 = -1; x1 = y1 = 1; }
  const sx0 = Math.max(0, Math.floor((Math.max(-1, x0) + 1) / 2 * W) - 2), sy0 = Math.max(0, Math.floor((Math.max(-1, y0) + 1) / 2 * H) - 2);
  const sx1 = Math.min(W, Math.ceil((Math.min(1, x1) + 1) / 2 * W) + 2), sy1 = Math.min(H, Math.ceil((Math.min(1, y1) + 1) / 2 * H) + 2);
  if (sx1 <= sx0 || sy1 <= sy0) return;
  s.rt.scissor.set(sx0, sy0, sx1 - sx0, sy1 - sy0);
  // eğik yakın düzlem: ayna düzleminin arkası çizilmez
  M.pl.setFromNormalAndCoplanarPoint(M.n, M.p).applyMatrix4(vc.matrixWorldInverse);
  M.cl.set(M.pl.normal.x, M.pl.normal.y, M.pl.normal.z, M.pl.constant);
  const pm = vc.projectionMatrix.elements;
  M.q.set((Math.sign(M.cl.x) + pm[8]) / pm[0], (Math.sign(M.cl.y) + pm[9]) / pm[5], -1, (1 + pm[10]) / pm[14]);
  M.cl.multiplyScalar(2 / M.cl.dot(M.q));
  pm[2] = M.cl.x; pm[6] = M.cl.y; pm[10] = M.cl.z + 1; pm[14] = M.cl.w;
  r.setRenderTarget(s.rt);
  r.render(T3.scene, vc);
}
