'use strict';

// Çok parçalı mobilya 2B: parçaların üstten görünüşü — yüksekte olan üstte çizilir, grup tek katman olarak saydamlaşır
/* Önbellek (#perf): 400 parçalı eşyalık bir planda parça çizimi render başına ~100 ms sürüyordu. Anahtar eşyanın tamamı
   + palet: sürüklenen / düzenlenen eşya yeniden çizilir, diğerleri hazır metni kullanır (geri al yeni nesne verir: bir kez kurulur). */
const PARTS_SVG_CACHE = new WeakMap();
/* Uzaklaşınca sade çizim (#perf): ekranda ~1 pikselden küçük kalan parça çizilmez (yakınlaştırma 2'nin kuvvetine yuvarlanır:
   düzey yalnızca yakınlık ikiye katlanınca / yarıya inince değişir, katman o zaman bir kez yeniden kurulur). Dışa aktarım,
   küçük resimler (ui.exporting) ve stüdyo tam ayrıntıdır. */
function partsLodCm() {
  if (typeof ui === 'undefined' || ui.exporting || typeof view === 'undefined' || !(view.z > 0)) return 0;
  return 1.2 / Math.pow(2, Math.floor(Math.log2(view.z)));
}
/* Hızlı yol: içerik sürümü (terrRev: commit() ve ortak düzenleme yamaları artırır) aynıysa ve eşya seçili değilse (sürükleme /
   panel yalnız seçili eşyayı canlı değiştirir) metin karşılaştırması da atlanır; aksi hâlde eşyanın tam metni karşılaştırılır. */
function partsSvg(f) {
  const C = pal(), lod = partsLodCm(), k = C.furnStroke + '|' + C.furnOp + '|' + (C.outline ? 1 : 0) + '|' + lod, hit = PARTS_SVG_CACHE.get(f);
  const rev = typeof terrRev === 'number' ? terrRev : -1, selNow = typeof sel !== 'undefined' && sel.includes(f.id);
  if (hit && hit.k === k && rev >= 0 && hit.rev === rev && !selNow) return hit.svg;
  const sig = JSON.stringify(f);
  if (hit && hit.k === k && hit.sig === sig) { hit.rev = rev; return hit.svg; }
  const svg = partsSvgBuild(f, C, lod); PARTS_SVG_CACHE.set(f, { k, sig, rev, svg }); return svg;
}
function partsSvgBuild(f, C, lod = 0) {
  const s = partsScale(f), sk = C.furnStroke, hw = f.w / 2, hd = f.d / 2;
  const ns = 'stroke="' + sk + '" stroke-width="' + (C.outline ? 1.2 : 1) + '" vector-effect="non-scaling-stroke"';
  const top = p => partTilted(p) ? partBounds(p).z1 : p.z + p.h;
  const list = f.parts.map((p, i) => ({ p, i, t: top(p) })).sort((a, b) => a.t - b.t || a.i - b.i);
  let out = `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" fill="transparent"/><g opacity="${C.outline ? 1 : C.furnOp}" transform="scale(${s.sx} ${s.sy})">`;
  for (const { p } of list) { if (lod && list.length > 1 && Math.max(p.w * s.sx, p.d * s.sy) < lod) continue; const lq = partLightP(p, f); out += partShapeSvg(p, C.outline ? 'none' : lq && lq.on ? lq.col : (p.color || f.color || '#cbd5e1'), ns); } // yanan ışık parçası ışık renginde
  return out + '</g>';
}
/* Parçasız katalog eşyasının 2B üstten görünüşü = 3B modelinin parçaları (furnModelParts), stüdyoda "Uygula"dan
   sonra görülenle aynı. Tür + ölçü + renk + palete göre önbellekte tutulur (render başına model kurulmaz; boyut
   sürüklerken yalnızca o eşya yeniden hesaplanır). Merdiven / rampa / çatı / şekil, CAD çizgi görünümü ve
   tek kutudan oluşan modeller ('' döner) eski sembolü kullanır. */
const FURN_PLAN_CACHE = new Map(), FURN_PLAN_MAX = 600;
function furnPlanSvg(f) {
  const C = pal();
  if (C.outline || !f.type || !BYID[f.type] || f.k === 'poly' || f.k === 'stairs' || f.k === 'ramp' || f.k === 'roof' || (typeof isColFurn === 'function' && isColFurn(f)) || (typeof isBeamFurn === 'function' && isBeamFurn(f)) || (typeof isProfFurn === 'function' && isProfFurn(f))) return '';
  const key = [f.type, f.k, f.w, f.d, f.h, f.color, C.furnStroke, C.furnOp, partsLodCm()].join('|');
  let svg = FURN_PLAN_CACHE.get(key);
  if (svg === undefined) {
    svg = '';
    const md = furnModelParts(f);
    if (md && md.parts.length > 1) {
      const o = md.off || { x: 0, y: 0 };
      // furnModelParts parçaları kendi kutusunun ortasına kaydırır; planda eşyanın yerinde kalsın diye geri taşınır
      const parts = md.parts.map(p => Object.assign({}, p, { x: p.x + o.x, y: p.y + o.y }));
      svg = partsSvg({ w: f.w, d: f.d, color: f.color, parts });
    }
    if (FURN_PLAN_CACHE.size >= FURN_PLAN_MAX) FURN_PLAN_CACHE.clear();
    FURN_PLAN_CACHE.set(key, svg);
  }
  return svg;
}
// bir parçanın üstten şekli (öğe yerel cm); plan çizimi ve parça düzenleyici önizlemesi ortak kullanır
function partShapeSvg(p, col, attrs) {
  if (partTilted(p)) return `<polygon points="${partHull(partCloud(p).map(q => [q[0], q[1]])).map(q => partR(q[0]) + ',' + partR(q[1])).join(' ')}" fill="${col}" ${attrs}/>`; // eğik parça: üstten izdüşümün dış zarfı
  const tr = `transform="translate(${p.x} ${p.y})${p.rot ? ' rotate(' + p.rot + ')' : ''}"`;
  if (p.type === 'extrude' && p.pts) return `<polygon points="${p.pts.map(q => q.x + ',' + q.y).join(' ')}" fill="${col}" ${attrs} ${tr}/>`;
  if (p.type === 'sphere' || (p.type === 'cyl' && !p.axis)) return `<ellipse rx="${p.w / 2}" ry="${p.d / 2}" fill="${col}" ${attrs} ${tr}/>`;
  const r = p.type === 'cyl' ? (p.axis === 'x' ? p.d / 2 : p.w / 2) : Math.min(2, p.w / 4, p.d / 4);
  return `<rect x="${-p.w / 2}" y="${-p.d / 2}" width="${p.w}" height="${p.d}" rx="${r}" fill="${col}" ${attrs} ${tr}/>`;
}
// Çok parçalı mobilya 3B: paylaşılan birim geometriler ölçeklenir (extrude hariç); ölçek grubu yeniden boyutlandırmayı izler
function parts3D(g, o, C) {
  const s = partsScale(o), root = new THREE.Group(); root.scale.set(s.sx, s.sz, s.sy); g.add(root);
  const merge = C.merge ? [] : null; // plandaki 3B: parçalar malzeme başına birleşir (partsMerge); stüdyo parça başına ağ ister
  for (const p of o.parts) {
    // ışık parçası: açıkken kendi ışık renginde parlar (ember), kapalıyken mat beyaz plastik
    const lq = partLightP(p, o), m = lq ? C.pmat(lq.on ? shade0(lq.col) : '#e5e7eb', lq.on ? 'ember' : 'plastic') : C.pmat(p.color || o.color || '#cbd5e1', p.mat);
    // dokulu yüzey (#93: ahşap, kumaş, taş … ya da tex:<id>): cm ölçekli UV'li geometri; yoksa paylaşılan birim geometri
    const tex = !lq && C.pgeo && p.mat && p.mat !== 'metal' ? p.mat : null, tg = (type, ex, ey, ez) => tex ? C.pgeo(type, ex, ey, ez, tex) : null;
    let mesh;
    if (p.type === 'extrude' && p.pts) {
      const tl = tex ? surfTile(tex) : null, tilt = partTilted(p); // ekstrüzyon UV'si cm cinsinden: desen tekrarına böl
      // aynı biçim (yinelenen modüller) bir kez üçgenlenir; eğik olan merkezine kaydırılmış hâliyle ayrı anahtarda
      const key = C.exGeo ? p.h + '|' + (tl ? tl[0] + 'x' + tl[1] : '') + '|' + (tilt ? 1 : 0) + '|' + p.pts.map(q => q.x + ',' + q.y).join(' ') : '';
      let geo = key ? C.exGeo.get(key) : null;
      if (!geo) {
        geo = new THREE.ExtrudeGeometry(new THREE.Shape(p.pts.map(q => new THREE.Vector2(q.x, -q.y))), { depth: p.h, bevelEnabled: false });
        if (tl && tl[0] && tl[1]) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tl[0], uv.getY(i) / tl[1]); }
        geo.rotateX(-Math.PI / 2); if (tilt) geo.translate(0, -p.h / 2, 0); // eğik: merkez etrafında dönsün
        if (key) C.exGeo.set(key, geo);
      }
      mesh = new THREE.Mesh(geo, m); mesh.position.set(p.x, tilt ? p.z + p.h / 2 : p.z, p.y);
    } else {
      const unit = p.type === 'sphere' ? tg('sphere', p.w, p.h, p.d) || C.unit.sph : p.type === 'cyl' ? (p.axis === 'x' ? tg('cyl', p.h, p.w, p.d) : p.axis === 'y' ? tg('cyl', p.w, p.d, p.h) : tg('cyl', p.w, p.h, p.d)) || C.unit.cyl : tg('box', p.w, p.h, p.d) || C.unit.box;
      mesh = new THREE.Mesh(unit, m);
      mesh.position.set(p.x, p.z + p.h / 2, p.y);
      if (p.type === 'box') mesh.scale.set(p.w, p.h, p.d);
      else if (p.type === 'sphere') mesh.scale.set(p.w / 2, p.h / 2, p.d / 2);
      else if (p.axis === 'x') { mesh.scale.set(p.h / 2, p.w, p.d / 2); mesh.rotation.z = Math.PI / 2; } // yatık silindir: boyu x boyunca
      else if (p.axis === 'y') { mesh.scale.set(p.w / 2, p.d, p.h / 2); mesh.rotation.x = Math.PI / 2; }
      else mesh.scale.set(p.w / 2, p.h, p.d / 2);
    }
    if (partTilted(p)) {
      // tüm eksenlerde döndürme: plan R = Rz(rot)·Ry(ry)·Rx(rx) → Three 'YZX' (açılar ters işaretli; plan y = Three z); silindirin yatış dönüşü önce uygulanır
      const pre = mesh.quaternion.clone(), r = Math.PI / 180;
      mesh.rotation.set(-(p.rx || 0) * r, -(p.rot || 0) * r, -(p.ry || 0) * r, 'YZX'); mesh.quaternion.multiply(pre);
    } else { mesh.rotation.order = 'YXZ'; mesh.rotation.y = -(p.rot || 0) * Math.PI / 180; }
    // gölge düşüren parça: büyük planda (det kapalı, 1024 px gölge haritası) 20 L'den küçük parçanın gölgesi bir pikseli geçmez, gölge geçişine girmez
    mesh.receiveShadow = !lq; mesh.castShadow = !lq && !m.transparent && p.w * p.d * p.h * s.sx * s.sy * s.sz > (C.det === 0 ? 20000 : 1500);
    if (lq && lq.on && C.pmat) mesh.userData.litSwap = { on: m, off: C.pmat('#e5e7eb', 'plastic') };
    if (!lq && p.mat === 'mirror') {
      const mm = mirrorPartMeta(p, p.color || o.color);
      if (mm) mesh.userData.fpMirror = mm;
    }
    if (merge) merge.push(mesh); else root.add(mesh);
  }
  if (merge) partsMerge(root, merge);
}
/* Parçaları malzeme + gölge bayrağı başına tek ağda birleştirir (#perf): her parça ayrı ağ olunca 19 bin parçalı bir plan
   kare başına 15 bin+ çizim çağrısı yapıyordu (RTX 3070'te ~100 ms). Parçanın dönüşümü geometriye işlenir; ağ grubun
   (furnId taşıyan) altında kalır, seçim / sürükleme / malzeme takasları aynen çalışır. Işık parçası (litSwap), ayna,
   saydam parça ve position / normal / uv'si eksik geometri ayrı kalır. */
function partsMerge(root, list) {
  const buckets = new Map();
  for (const m of list) {
    const g = m.geometry, a = g.attributes, mt = m.material;
    if (m.userData.litSwap || m.userData.fpMirror || Array.isArray(mt) || mt.transparent || !a.position || !a.normal || !a.uv || a.uv.itemSize !== 2) { root.add(m); continue; }
    const k = mt.uuid + (m.castShadow ? '|c' : '|') + (m.receiveShadow ? 'r' : '');
    let b = buckets.get(k); if (!b) buckets.set(k, b = []);
    b.push(m);
  }
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const b of buckets.values()) {
    if (b.length === 1) { root.add(b[0]); continue; }
    let nv = 0, ni = 0;
    for (const m of b) { const g = m.geometry, n = g.attributes.position.count; nv += n; ni += g.index ? g.index.count : n; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const m of b) {
      m.updateMatrix(); const M = m.matrix; nm.getNormalMatrix(M);
      const g = m.geometry, Pa = g.attributes.position, Na = g.attributes.normal, Ua = g.attributes.uv, n = Pa.count;
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(Pa, i).applyMatrix4(M); pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
        v.fromBufferAttribute(Na, i).applyMatrix3(nm).normalize(); nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
        uv[(vo + i) * 2] = Ua.getX(i); uv[(vo + i) * 2 + 1] = Ua.getY(i);
      }
      if (g.index) { const I = g.index.array; for (let i = 0; i < I.length; i++) idx[io++] = I[i] + vo; }
      else for (let i = 0; i < n; i++) idx[io++] = vo + i;
      vo += n;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeBoundingSphere();
    const mm = new THREE.Mesh(geo, b[0].material); mm.castShadow = b[0].castShadow; mm.receiveShadow = b[0].receiveShadow; root.add(mm);
  }
}
// katalogdaki parçalı öğeler: kimlik → parça üreteci (mkFurn yerleştirirken kopyalar)
const CAT_PARTS = { billiard: billiardParts };
// eğik eşyanın (rx / ry) 2B izi: kutunun — parçalı eşyada parçaların — eğik hâlinin üstten dış zarfı
function furnTiltPts(f) {
  const M = partRotM(f.rx, f.ry, 0), hw = f.w / 2, hd = f.d / 2, hh = f.h / 2;
  let loc = [];
  if (Array.isArray(f.parts) && f.parts.length) { const s = partsScale(f); for (const p of f.parts) for (const c of partCloud(p)) loc.push([c[0] * s.sx, c[1] * s.sy, c[2] * s.sz - hh]); }
  else for (const x of [-hw, hw]) for (const y of [-hd, hd]) for (const z of [-hh, hh]) loc.push([x, y, z]);
  return partHull(loc.map(([x, y, z]) => [M[0][0] * x + M[0][1] * y + M[0][2] * z, M[1][0] * x + M[1][1] * y + M[1][2] * z]));
}
function furnTiltSvg(f) {
  const C = pal();
  return `<polygon points="${furnTiltPts(f).map(q => partR(q[0]) + ',' + partR(q[1])).join(' ')}" fill="${f.color || '#cbd5e1'}" fill-opacity="${C.outline ? 0 : C.furnOp}" stroke="${C.furnStroke}" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
}
function furnSvg(f, live) {
  const C = pal(), fs = Math.max(12, Math.min(f.w, f.d) * 0.42);
  const fe = f.k === 'roof' ? 0 : furnElev(f); // yerden yükseklik (#61): asılı eşya kesikli çizilir + ▲ etiketi
  const body = furnTilted(f) ? furnTiltSvg(f) : furnBody(f);
  let s = `<g transform="translate(${f.x} ${f.y}) rotate(${f.rot})" ${live ? `data-id="${f.id}" style="cursor:move"` : ''}>${fe ? `<g stroke-dasharray="6 4">${body}</g>` : body}`;
  if (fe) s += `<text transform="translate(0 ${f.d / 2 + 9}) rotate(${-f.rot})" text-anchor="middle" dominant-baseline="central" font-size="11" fill="${C.sub}" stroke="${C.halo}" stroke-width="3" paint-order="stroke" pointer-events="none" font-family="Segoe UI,sans-serif">${fe > 0 ? '▲ +' : '▼ −'}${Math.abs(Math.round(fe))}</text>`;
  if (layersVis.furnIcon && !C.outline && f.icon && f.k !== 'roof' && !isLightFix(f) && !(Array.isArray(f.parts) && f.parts.length) && !(!furnTilted(f) && furnPlanSvg(f))) s += `<text transform="rotate(${-f.rot})" text-anchor="middle" dominant-baseline="central" font-size="${fs}" pointer-events="none">${f.icon}</text>`;
  if (layersVis.furnLabel && f.label) s += `<text transform="rotate(${-f.rot})" y="${Math.min(f.d, f.w) * 0.42 + 6}" text-anchor="middle" font-size="${clamp(Math.min(f.w, f.d) * 0.18, 10, 18)}" fill="${C.text}" stroke="${C.halo}" stroke-width="3" paint-order="stroke" pointer-events="none" font-family="Segoe UI,sans-serif">${esc(f.label)}</text>`;
  return s + '</g>';
}
function dimSvg(d, live) {
  const L = dist(d.a, d.b); if (L < 1) return '';
  const C = pal(), ux = (d.b.x - d.a.x) / L, uy = (d.b.y - d.a.y) / L, nx = -uy, ny = ux, o = d.off ?? 40;
  const A = { x: d.a.x + nx * o, y: d.a.y + ny * o }, B = { x: d.b.x + nx * o, y: d.b.y + ny * o };
  let ang = Math.atan2(uy, ux) * 180 / Math.PI; if (ang > 90 || ang <= -90) ang += 180;
  const fs = 14, tk = 7, c = C.dim, sg = o >= 0 ? 1 : -1;
  const ext = `M${d.a.x + nx * 5 * sg} ${d.a.y + ny * 5 * sg}L${A.x + nx * 6 * sg} ${A.y + ny * 6 * sg}M${d.b.x + nx * 5 * sg} ${d.b.y + ny * 5 * sg}L${B.x + nx * 6 * sg} ${B.y + ny * 6 * sg}`;
  let s = `<g ${live ? `data-id="${d.id}" style="cursor:pointer"` : ''}><path d="${ext}M${A.x} ${A.y}L${B.x} ${B.y}" stroke="${c}" stroke-width="1.3" fill="none"/>`;
  for (const P2 of [A, B]) s += `<path d="M${P2.x - (ux + nx) * tk * .7} ${P2.y - (uy + ny) * tk * .7}L${P2.x + (ux + nx) * tk * .7} ${P2.y + (uy + ny) * tk * .7}" stroke="${c}" stroke-width="2"/>`;
  s += `<text transform="translate(${(A.x + B.x) / 2} ${(A.y + B.y) / 2}) rotate(${ang}) translate(0 ${-5})" text-anchor="middle" font-size="${fs}" fill="${c}" stroke="${C.halo}" stroke-width="3" paint-order="stroke" font-family="Segoe UI,sans-serif">${fmtLen(L)}</text>`;
  if (live) s += `<path d="M${A.x} ${A.y}L${B.x} ${B.y}" stroke="transparent" stroke-width="${Math.max(10, 10 / view.z)}"/>`;
  return s + '</g>';
}
function textSvg(t, live) {
  if (t.note) return live && !ui.exporting ? noteSvg(t) : ''; // yorum iğnesi (js/notes.js): çıktıya girmez
  const C = pal();
  const col = !C.lt && (t.color === '#1e293b' || t.color === '#0f172a' || t.color === '#000000') ? C.text : t.color;
  return `<text ${live ? `data-id="${t.id}" style="cursor:move"` : ''} transform="translate(${t.x} ${t.y}) rotate(${t.rot || 0})" font-size="${t.size}" fill="${col}" stroke="${C.halo}" stroke-width="${t.size * 0.14}" paint-order="stroke" font-family="Segoe UI,sans-serif" font-weight="600">${esc(t.text)}</text>`;
}
/* ---------- 2B teknik çizim (#83): çizgi / çoklu çizgi / dikdörtgen / daire / yay ----------
   Yalnızca 2B: 3B'de duvar, döşeme ya da mobilya üretmez. Hepsi pts ile saklanır; taşıma, döndürme,
   aynalama ve ölçekleme PTS_KINDS yolundan hazır gelir:
   pline → köşeler (closed: kapalı) · circle → [merkez, çember üstünde nokta] · arc → [başlangıç, yay üstünde nokta, bitiş] */
const DRAFT_DASH = { solid: ['Düz', 'Solid'], dashed: ['Kesikli', 'Dashed'], dotted: ['Noktalı', 'Dotted'], center: ['Eksen (çizgi-nokta)', 'Centre (dash-dot)'] };
const DRAFT_FILL = { none: ['Yok', 'None'], solid: ['Dolu', 'Solid'], hatch: ['Tarama', 'Hatch'] };
const DRAFT_MODES = [['line', '╱', 'Çizgi', 'Line'], ['pline', '⌇', 'Çoklu çizgi', 'Polyline'], ['rect', '▭', 'Dikdörtgen', 'Rectangle'], ['circle', '◯', 'Daire', 'Circle'], ['arc', '◠', 'Yay', 'Arc']];
const draftUi = () => ui.draft || (ui.draft = { mode: 'line', w: 2, dash: 'solid', color: null });
// üç noktadan geçen yay: merkez, yarıçap, SVG bayrakları (sweep 1 = ekranda saat yönü) ve açısı; doğrusal noktalar → null
function draftArc(o) {
  const [a, m, b] = o.pts; if (!b) return null;
  const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
  if (Math.abs(d) < 1e-6) return null;
  const a2 = a.x * a.x + a.y * a.y, m2 = m.x * m.x + m.y * m.y, b2 = b.x * b.x + b.y * b.y;
  const c = { x: (a2 * (m.y - b.y) + m2 * (b.y - a.y) + b2 * (a.y - m.y)) / d, y: (a2 * (b.x - m.x) + m2 * (a.x - b.x) + b2 * (m.x - a.x)) / d };
  const r = Math.hypot(a.x - c.x, a.y - c.y), side = q => (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
  const sweep = (m.x - a.x) * (b.y - m.y) - (m.y - a.y) * (b.x - m.x) > 0 ? 1 : 0, large = side(m) * side(c) > 0 ? 1 : 0;
  const th = 2 * Math.asin(Math.min(1, Math.hypot(b.x - a.x, b.y - a.y) / (2 * r)));
  return { c, r, sweep, large, ang: large ? 2 * Math.PI - th : th, a0: Math.atan2(a.y - c.y, a.x - c.x) };
}
const draftClosed = o => o.shape === 'circle' || (o.shape !== 'arc' && !!o.closed && o.pts.length > 2);
// sınır kutusu / seçim için dış hat noktaları (daire ve yay örneklenir)
function draftOutline(o) {
  const p = o.pts || [];
  if (o.shape === 'circle' && p.length > 1) { const r = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y), c = p[0]; return [{ x: c.x - r, y: c.y }, { x: c.x, y: c.y - r }, { x: c.x + r, y: c.y }, { x: c.x, y: c.y + r }]; }
  if (o.shape === 'arc' && p.length > 2) {
    const A = draftArc(o); if (!A) return p;
    const out = [], n = 24, dir = A.sweep ? 1 : -1;
    for (let i = 0; i <= n; i++) { const t = A.a0 + dir * A.ang * i / n; out.push({ x: A.c.x + A.r * Math.cos(t), y: A.c.y + A.r * Math.sin(t) }); }
    return out;
  }
  return p;
}
function draftLen(o) {
  const p = o.pts || [];
  if (o.shape === 'circle') return p.length > 1 ? 2 * Math.PI * Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) : 0;
  if (o.shape === 'arc') { const A = p.length > 2 && draftArc(o); if (A) return A.r * A.ang; }
  let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
  if (draftClosed(o)) s += Math.hypot(p[0].x - p[p.length - 1].x, p[0].y - p[p.length - 1].y);
  return s;
}
function draftArea(o) {
  const p = o.pts || [];
  if (o.shape === 'circle') return p.length > 1 ? Math.PI * ((p[1].x - p[0].x) ** 2 + (p[1].y - p[0].y) ** 2) : 0;
  if (!draftClosed(o)) return 0;
  let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
}
function draftPathD(o) {
  const p = o.pts || [], f = v => Math.round(v * 100) / 100;
  if (p.length < 2) return '';
  if (o.shape === 'circle') { const r = f(Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y)); return r > 0 ? `M${f(p[0].x - r)},${f(p[0].y)}a${r},${r} 0 1,0 ${f(r * 2)},0a${r},${r} 0 1,0 ${f(-r * 2)},0Z` : ''; }
  if (o.shape === 'arc' && p.length > 2) { const A = draftArc(o); if (A) return `M${f(p[0].x)},${f(p[0].y)}A${f(A.r)},${f(A.r)} 0 ${A.large},${A.sweep} ${f(p[2].x)},${f(p[2].y)}`; }
  return 'M' + p.map(q => f(q.x) + ',' + f(q.y)).join('L') + (draftClosed(o) ? 'Z' : '');
}
function draftDashArr(o) {
  const u = Math.max(+o.w || 2, 1);
  return o.dash === 'dashed' ? `${u * 6} ${u * 4}` : o.dash === 'dotted' ? `0.01 ${u * 2.5}` : o.dash === 'center' ? `${u * 12} ${u * 3} ${u * 2} ${u * 3}` : '';
}
function draftSvg(o, live) {
  const C = pal(), d = draftPathD(o); if (!d) return '';
  const ink = c => (!C.lt && (!c || c === '#1e293b' || c === '#0f172a' || c === '#000000')) ? C.text : (c || '#1e293b'); // koyu mürekkep koyu temada görünür olsun
  const col = ink(o.color), wd = +o.w || 2, da = draftDashArr(o), fk = draftClosed(o) ? o.fill || 'none' : 'none', fc = o.fillCol ? ink(o.fillCol) : col;
  let s = '', fill = 'none';
  if (fk === 'solid') fill = fc;
  else if (fk === 'hatch') { s += `<pattern id="dh-${o.id}" width="15" height="15" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="15" stroke="${fc}" stroke-width="${Math.max(wd * 0.5, 0.8)}"/></pattern>`; fill = `url(#dh-${o.id})`; }
  s += `<path d="${d}" fill="${fill}"${fk === 'solid' ? ' fill-opacity=".3"' : ''} stroke="${col}" stroke-width="${wd}"${da ? ` stroke-dasharray="${da}"` : ''} stroke-linecap="${o.dash === 'dotted' ? 'round' : 'butt'}" stroke-linejoin="round" pointer-events="none"/>`;
  if (live) s += `<path data-id="${o.id}" d="${d}" fill="${fk !== 'none' ? 'transparent' : 'none'}" stroke="transparent" stroke-width="${Math.max(wd + 8 / view.z, 12 / view.z)}" pointer-events="${fk !== 'none' ? 'all' : 'stroke'}" style="cursor:pointer"/>`;
  return s;
}
const draftRect = (a, b) => [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }];
// yazılan ölçü: çizgi / çoklu çizgi → uzunluk, daire → yarıçap, dikdörtgen → "300x200" (tek sayı = kare)
function draftTypedPt(a, cur, typed, mode) {
  const dx = cur.x - a.x, dy = cur.y - a.y;
  if (mode === 'arc') return cur;
  if (mode === 'rect') { const [w, d] = typed.split('x').map(s => typedCm(s)), W = w > 0 ? w : 0, D = d > 0 ? d : W; return { x: a.x + (dx < 0 ? -W : W), y: a.y + (dy < 0 ? -D : D), hit: null }; }
  const l = typedCm(typed) || 0, m = Math.hypot(dx, dy) || 1;
  return { x: a.x + dx / m * l, y: a.y + dy / m * l, hit: null };
}
function addDraft(spec) {
  const u = draftUi(), o = { id: uid(), shape: spec.shape, pts: spec.pts.map(q => ({ x: q.x, y: q.y })), w: u.w || 2 };
  if (spec.closed) o.closed = true;
  if (u.dash && u.dash !== 'solid') o.dash = u.dash;
  if (u.color) o.color = u.color;
  const f = F(); (f.drafts = f.drafts || []).push(o); sel = [o.id]; commit(); refresh();
  return o;
}
function finishDraft(close) {
  const d = ui.dr; ui.dr = null; ui.typed = '';
  if (d && draftUi().mode === 'pline' && d.pts.length > 1) addDraft({ shape: 'pline', pts: d.pts, closed: !!close && d.pts.length > 2 });
  else render();
}
// araç tıkı: her tık yakalanmış bir nokta ekler; şekil tamamlanınca nesne oluşur (çizgi zincir halinde devam eder)
function draftClick(p) {
  const m = draftUi().mode, d = ui.dr || (ui.dr = { pts: [] }), q = { x: p.x, y: p.y }, last = d.pts[d.pts.length - 1];
  if (last && dist(last, q) < 1) { finishDraft(); return; } // aynı noktaya ikinci tık (çift tık): bitir
  if (m === 'pline' && d.pts.length > 2 && dist(q, d.pts[0]) < 12 / view.z) { finishDraft(true); return; }
  d.pts.push(q); ui.typed = '';
  if (m === 'line' && d.pts.length === 2) { addDraft({ shape: 'pline', pts: d.pts }); ui.dr = { pts: [q] }; }
  else if (m === 'rect' && d.pts.length === 2) { ui.dr = null; if (Math.abs(q.x - last.x) > 1 && Math.abs(q.y - last.y) > 1) addDraft({ shape: 'pline', closed: true, pts: draftRect(last, q) }); }
  else if (m === 'circle' && d.pts.length === 2) { ui.dr = null; addDraft({ shape: 'circle', pts: d.pts }); }
  else if (m === 'arc' && d.pts.length === 3) { ui.dr = null; addDraft({ shape: 'arc', pts: d.pts }); }
  render();
}
const DRAFT_WEIGHTS = [0.5, 1, 2, 4, 8]; // çizim aracı çubuğundaki hazır kalınlıklar (cm)
function buildDraftBar() {
  const u = draftUi();
  $('#shapeBar').innerHTML = DRAFT_MODES.map(([k, ic, tr, en]) => `<button class="sbtn ${u.mode === k ? 'on' : ''}" data-dm="${k}" title="${L(tr, en)}"><span>${ic}</span><small>${L(tr, en)}</small></button>`).join('')
    + DRAFT_WEIGHTS.map(w => `<button class="sbtn ${(+u.w || 2) === w ? 'on' : ''}" data-dw="${w}" title="${L(`Çizgi kalınlığı ${w} cm (seçili çizgilere de uygulanır)`, `Line weight ${w} cm (also applied to the selected lines)`)}"><span><svg width="26" height="14" viewBox="0 0 26 14"><line x1="2" y1="7" x2="24" y2="7" stroke="currentColor" stroke-width="${Math.min(10, 0.6 + w * 1.1)}" stroke-linecap="round"/></svg></span><small>${w} cm</small></button>`).join('');
}
function sketchSvg(sk, live) {
  const C = pal(); if (!sk.pts || sk.pts.length < 2) return '';
  let col = sk.color || '#1e293b';
  if (!C.lt && (col === '#1e293b' || col === '#0f172a' || col === '#000000')) col = C.text; // koyu mürekkep, koyu temada görünür olsun
  const ptsStr = sk.pts.map(p => Math.round(p.x * 100) / 100 + ',' + Math.round(p.y * 100) / 100).join(' '), wd = sk.w || 4;
  let s = `<polyline points="${ptsStr}" fill="none" stroke="${col}" stroke-width="${wd}" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`;
  if (live) s += `<polyline data-id="${sk.id}" points="${ptsStr}" fill="none" stroke="transparent" stroke-width="${Math.max(wd + 8 / view.z, 12 / view.z)}" stroke-linecap="round" stroke-linejoin="round" pointer-events="stroke" style="cursor:pointer"/>`;
  return s;
}
function groupVarsSvg(f, live) {
  if (!live || !f.groups || !f.groups.length) return '';
  const C = pal(); let s = '';
  for (const rec of f.groups) {
    if (!rec.vars || !rec.vars.length) continue;
    const mids = groupMemberIds(rec.id); if (!mids.length) continue;
    let bb = null;
    for (const id of mids) {
      const fd = find(id); if (!fd) continue;
      const b = bboxOf(fd.kind, fd.o); if (!b) continue;
      bb = bb ? { x0: Math.min(bb.x0, b.x0), y0: Math.min(bb.y0, b.y0), x1: Math.max(bb.x1, b.x1), y1: Math.max(bb.y1, b.y1) } : { ...b };
    }
    if (!bb) continue;
    const curIdx = clamp(rec.idx ?? 0, 0, rec.vars.length - 1), cur = rec.vars[curIdx];
    if (rec.vars.length >= 2) {
      rec.vars.forEach((v, idx) => {
        if (idx === curIdx || !v.poses) return;
        for (const id of mids) {
          const fd = find(id), p = v.poses[id]; if (!fd || !p) continue;
          const rotDiff = (a, b) => a != null && Math.abs((((a - (b || 0)) % 360) + 360) % 360) > 1;
          if (fd.kind === 'furn' && (Math.hypot(p.x - fd.o.x, p.y - fd.o.y) > 1 || (p.w && Math.abs(p.w - fd.o.w) > 1) || (p.d && Math.abs(p.d - fd.o.d) > 1) || rotDiff(p.rot, fd.o.rot))) {
            const gw = p.w ?? fd.o.w, gd = p.d ?? fd.o.d, grot = p.rot ?? fd.o.rot;
            s += `<g transform="translate(${p.x} ${p.y}) rotate(${grot})" pointer-events="none"><rect x="${-gw / 2}" y="${-gd / 2}" width="${gw}" height="${gd}" fill="none" stroke="${C.accent}" stroke-opacity="0.4" stroke-width="${1.5 / view.z}" stroke-dasharray="${5 / view.z} ${4 / view.z}"/></g>`;
          } else if (fd.kind === 'wall' && p.a && p.b && (dist(p.a, fd.o.a) > 1 || dist(p.b, fd.o.b) > 1)) {
            s += `<line x1="${p.a.x}" y1="${p.a.y}" x2="${p.b.x}" y2="${p.b.y}" stroke="${C.accent}" stroke-opacity="0.35" stroke-width="${Math.max(2, (p.t || fd.o.t) * 0.3)}" stroke-dasharray="${6 / view.z} ${4 / view.z}" pointer-events="none"/>`;
          } else if (fd.kind === 'room' && p.pts) {
            const gpts = p.pts.map(q => q.x + ',' + q.y).join(' ');
            s += `<polygon points="${gpts}" fill="none" stroke="${C.accent}" stroke-opacity="0.4" stroke-width="${1.8 / view.z}" stroke-dasharray="${6 / view.z} ${4 / view.z}" pointer-events="none"/>`;
          } else if (fd.kind === 'text' && (Math.hypot(p.x - fd.o.x, p.y - fd.o.y) > 1 || rotDiff(p.rot, fd.o.rot))) {
            s += `<circle cx="${p.x}" cy="${p.y}" r="${clamp(12 / view.z, 8, 22)}" fill="none" stroke="${C.accent}" stroke-opacity="0.4" stroke-width="${1.5 / view.z}" stroke-dasharray="${4 / view.z} ${3 / view.z}" pointer-events="none"/>`;
          } else if (fd.kind === 'dim' && p.a && p.b && (dist(p.a, fd.o.a) > 1 || dist(p.b, fd.o.b) > 1)) {
            s += `<line x1="${p.a.x}" y1="${p.a.y}" x2="${p.b.x}" y2="${p.b.y}" stroke="${C.accent}" stroke-opacity="0.35" stroke-width="${1.5 / view.z}" stroke-dasharray="${6 / view.z} ${4 / view.z}" pointer-events="none"/>`;
          }
        }
      });
    }
    const pad = 6 / view.z;
    s += `<rect x="${bb.x0 - pad}" y="${bb.y0 - pad}" width="${bb.x1 - bb.x0 + pad * 2}" height="${bb.y1 - bb.y0 + pad * 2}" rx="${4 / view.z}" fill="none" stroke="${C.accent}" stroke-opacity="0.45" stroke-width="${1.4 / view.z}" stroke-dasharray="${5 / view.z} ${4 / view.z}" pointer-events="none"/>`;
    const bfs = clamp(11.5 / view.z, 9, 20);
    const btxt = ui.grpEdit && ui.grpEdit.id === rec.id ? `✏️ ${cur.label} (${curIdx + 1}/${rec.vars.length}) • ${L('Düzenleniyor', 'Editing')}`
      : rec.vars.length >= 2
      ? `👆 ${cur.label} (${curIdx + 1}/${rec.vars.length}) • ${L('Tıkla', 'Click me')}`
      : `🔄 ${cur.label} (1/1)`;
    const bbw = Math.max(btxt.length * bfs * 0.56 + bfs * 1.1, bfs * 4.5), bbh = bfs * 1.65;
    const cx = (bb.x0 + bb.x1) / 2, cy = bb.y0 - bbh * 0.65 - pad;
    s += `<g data-id="${mids[0]}" data-var-badge="group" data-grp="${rec.id}" transform="translate(${cx} ${cy})" style="cursor:pointer">
      <rect x="${-bbw / 2}" y="${-bbh / 2}" width="${bbw}" height="${bbh}" rx="${bbh / 2}" fill="${C.bg}" stroke="${C.accent}" stroke-width="${Math.max(1.5, 1.8 / view.z)}"/>
      <text text-anchor="middle" dominant-baseline="central" font-size="${bfs}" font-weight="700" fill="${C.accent}" font-family="Segoe UI,sans-serif">${esc(btxt)}</text>
    </g>`;
  }
  return s;
}
/* ---------- Çizgi kalınlıkları ----------
   P.lw = { wall?, op?, furn?, room?, anno? }: kategori başına çarpan (LW_STEPS; yoksa / 1 = normal → eski çizim bayt bayt aynı).
   wall: CAD (çizgisel) görünümdeki duvar kenar çizgisi (wallHollowSvg); op / furn / room / anno: o katmanın bütün çizgi kalınlıkları
   lwScale ile tek geçişte çarpılır (kapı-pencere, mobilya, oda-döşeme-boşluk kenarları, ölçü + kesit). Yazı haleleri (paint-order)
   ve görünmez tıklama alanları (transparent) dokunulmaz. 2B ve CAD görünümünde, PNG / SVG / PDF çıktısında aynı. */
const LW_CATS = [['wall', 'Duvarlar (CAD görünümü)', 'Walls (CAD view)'], ['op', 'Kapı & pencere', 'Doors & windows'], ['furn', 'Mobilya', 'Furniture'], ['room', 'Oda, döşeme, boşluk kenarı', 'Room, slab & void edges'], ['anno', 'Ölçü, kesit & aks çizgileri', 'Dimension, section & axis lines']];
const LW_STEPS = [0.5, 0.75, 1, 1.5, 2, 3];
const lwK = cat => { const v = P && P.lw && +P.lw[cat]; return LW_STEPS.includes(v) ? v : 1; };
function lwScale(str, k) {
  if (!str || k === 1) return str;
  return str.replace(/<[^<>]*\bstroke-width=\x22[^\x22]*\x22[^<>]*>/g, tag => { // \x22 = tırnak (kaynak tarayıcıları tek sayıda tırnakta şaşmasın)
    if (/paint-order="stroke"|stroke="transparent"|data-h=/.test(tag)) return tag; // hale / tıklama alanı / tutamak
    return tag.replace(/stroke-width="([-\d.eE+]+)"/, (m, v) => `stroke-width="${Math.round(+v * k * 1000) / 1000}"`);
  });
}
function cleanLw(P) {
  if (P.lw == null) return;
  const out = {}; if (P.lw && typeof P.lw === 'object') for (const [c] of LW_CATS) { const v = +P.lw[c]; if (LW_STEPS.includes(v) && v !== 1) out[c] = v; }
  if (Object.keys(out).length) P.lw = out; else delete P.lw;
}
/* ---------- Mimari CAD kalem hiyerarşisi (#245, ISO 128 / AIA) ----------
   Yalnızca CAD (çizgisel) görünümde ve "Mimari CAD" çıktı stilinde: kolon > kalın / taşıyıcı duvar > bölme duvar > cam cephe /
   alçak duvar > kapı-pencere > merdiven-rampa / döşeme-boşluk kenarı > mobilya (soluk gri) > ölçü / aks (açık gri). CAD_PENS kağıtta
   mm (1:100 kalem takımı); cadPenAdj ölçeğe göre takımı hafifçe büyütür / küçültür (1:50 kalın, 1:200 ince) ve CAD_PEN_MIN_MM altına
   inmez. ui.pen = { N, cmPerMm } çıktıda gerçek ölçeği verir (plotSheetSvg); yoksa ekran 1:100 kabul edilir (1 mm = 10 cm) ve çizgi
   CAD_PEN_MIN_PX'ten ince olmaz. P.lw çarpanları kalemlerin üstüne uygulanır (CAD_PEN_LW). Renkler pal().pen'den. */
const CAD_PENS = { col: 0.7, wallHeavy: 0.5, wall: 0.35, wallLight: 0.25, op: 0.25, stair: 0.18, slab: 0.18, furn: 0.13, anno: 0.09 };
const CAD_PEN_LW = { col: 'wall', wallHeavy: 'wall', wall: 'wall', wallLight: 'wall', op: 'op', stair: 'furn', slab: 'room', furn: 'furn', anno: 'anno' };
const CAD_PEN_MIN_MM = 0.07, CAD_PEN_MIN_PX = 0.5, CAD_PEN_REF = 10, CAD_WALL_HEAVY_T = 20;
const cadPenAdj = N => clamp(Math.pow(100 / (N > 0 ? N : 100), 0.2), 0.75, 1.25);
const cadPenMm = (role, N = 100) => Math.max(CAD_PEN_MIN_MM, (CAD_PENS[role] || CAD_PENS.furn) * cadPenAdj(N));
// kalem kalınlığı, çizim birimi (cm) cinsinden
function cadPen(role) {
  const pn = ui.pen, cm = cadPenMm(role, pn ? pn.N : 100) * (pn ? pn.cmPerMm : CAD_PEN_REF) * lwK(CAD_PEN_LW[role] || 'furn');
  return ui.exporting ? cm : Math.max(cm, CAD_PEN_MIN_PX / (view.z || 1));
}
const isColumnFurn = o => o.type === 'column' || o.type === 'colSq';
const cadWallRole = w => w.wt === 'curtain' || isLowWall(w) ? 'wallLight' : (+w.t || 0) >= CAD_WALL_HEAVY_T ? 'wallHeavy' : 'wall';
const cadFurnRole = o => isColumnFurn(o) ? 'col' : o.k === 'stairs' || o.k === 'ramp' ? 'stair' : 'furn';
// furnBody'nin CAD dış çizgisi: dikdörtgen gövdeler 1.5, daire / çokgen / merdiven / rampa 2
const furnPenBase = o => o.k === 'round' || o.k === 'poly' || o.k === 'stairs' || o.k === 'ramp' ? 2 : 1.5;
/* Bir katman parçasını kaleme çevirir: base verilirse kalınlıklar cadPen(role) / base oranında ölçeklenir (iç çizgi oranları korunur),
   verilmezse hepsi kaleme eşitlenir. Mürekkep renkleri rol tonuna (kapı açılış yayı ölçü tonuna), yazılar net etiket tonuna boyanır;
   yazı haleleri, tıklama alanları, tutamaklar ve zemin (C.bg) oymaları dokunulmaz. Ekrana sabit çizgi (non-scaling) kaldırılır. */
function cadInk(str, role, base) {
  if (!str) return str;
  const C = pal(), pn = C.pen, col = pn[role] || pn.furn, w = cadPen(role), k = base ? w / base : 0;
  const inks = new Set([C.wall, C.stroke, C.furnStroke, C.dim, C.sub, C.text]);
  return str.replace(/<[a-z][^<>]*>/g, tag => {
    if (tag.startsWith('<text')) return tag.replace(/\bfill="([^"]+)"/, (m, c) => inks.has(c) || c === C.swing ? `fill="${pn.label}"` : m);
    if (/stroke="transparent"|data-h=|paint-order="stroke"/.test(tag)) return tag;
    return tag.replace(' vector-effect="non-scaling-stroke"', '')
      .replace(/\bstroke="([^"]+)"/, (m, c) => c === C.swing ? `stroke="${pn.anno}"` : inks.has(c) ? `stroke="${col}"` : m)
      .replace(/\bfill="([^"]+)"/, (m, c) => inks.has(c) ? `fill="${col}"` : m)
      .replace(/stroke-width="([-\d.eE+]+)"/, (m, v) => `stroke-width="${Math.round((k ? +v * k : w) * 1000) / 1000}"`);
  });
}
// 🌍 3B çevre zemini (#147): yüzey türü, ton, doku ölçeği
const GROUND_NAMES = { auto: ['Otomatik (tema; gerçekçide çim)', 'Automatic (theme; grass when realistic)'], grass: ['Çim', 'Grass'], soil: ['Toprak', 'Soil / earth'], sand: ['Kum', 'Sand'], gravel: ['Çakıl', 'Gravel'],
  asphalt: ['Asfalt', 'Asphalt'], concrete: ['Beton', 'Concrete'], stone: ['Taş döşeme', 'Stone paving'], snow: ['Kar', 'Snow'], water: ['Su', 'Water'], studio: ['Nötr (stüdyo)', 'Neutral (studio)'], none: ['Gizli (zemin yok)', 'Hidden (no ground)'] };
// ⛰ arazi (#149): proje panelindeki özet + düzenleme aracının paneli
const TERRAIN_PRESETS = { flat: ['Düz', 'Flat'], slope: ['Hafif eğim', 'Gentle slope'], hill: ['Yamaç', 'Hillside'] };
function terrainSummary() { const tp = groundP(P).tp; if (!tp.length) return L('Düz arazi (nokta yok)', 'Flat terrain (no points)'); const zs = tp.map(q => q.z); return L(`${tp.length} kot noktası, ${fmtLevel(Math.min(...zs))} … ${fmtLevel(Math.max(...zs))}`, `${tp.length} height points, ${fmtLevel(Math.min(...zs))} … ${fmtLevel(Math.max(...zs))}`); }
function terrainPanelHtml() {
  const g = groundP(P);
  let h = `<h3>⛰ ${L('Arazi', 'Terrain')}</h3><p class="muted" style="margin:0 0 6px">${esc(L(HINTS.terrain, HINTS_EN.terrain))}</p>`;
  h += `<div class="row">${Object.entries(TERRAIN_PRESETS).map(([k, n]) => `<button class="btn sm" data-act="terrainpre" data-v="${k}">${L(...n)}</button>`).join('')}<button class="btn sm" data-act="terrainpad" title="${L('Yapı izinin 1,5 m çevresine doğal toprak kotunda noktalar koyar', 'Puts points at the natural ground level 1.5 m around the building footprint')}">🏠 ${L('Yapı tabanını düzle', 'Level the building pad')}</button></div>`;
  h += fld(L('Eş yükselti aralığı', 'Contour interval'), 'ground', 'ci', String(g.ci), { sel: Object.fromEntries(GROUND_CI.map(c => [String(c), fmtLen ? fmtLen(c) : c + ' cm'])) });
  h += `<label class="f"><span>${L('Dış mekân eşyası araziye otursun', 'Outdoor items stand on the terrain')}</span><input type="checkbox" data-k="ground" data-p="snap" ${g.snap ? 'checked' : ''}></label>`;
  h += `<h4>${L('Kot noktaları', 'Height points')} (${g.tp.length}/${GROUND_TP_MAX})</h4>`;
  if (!g.tp.length) h += `<p class="muted" style="margin:0 0 6px">${L('Planda boş bir yere tıkla: nokta eklenir. Kotlar ±0.00’a göre cm; nokta yoksa arazi düzdür.', 'Click an empty spot on the plan to add a point. Heights are cm relative to ±0.00; with no points the terrain is flat.')}</p>`;
  g.tp.forEach((q, i) => { h += `<div class="row${ui.tpSel === i ? ' on' : ''}" style="align-items:center;gap:6px"><span class="muted" style="min-width:2.2em">#${i + 1}</span><input type="number" step="1" data-k="tp" data-p="z" data-i="${i}" value="${q.z}" style="width:6.5em" title="${L('Kot (cm, ±0.00’a göre)', 'Height (cm, relative to ±0.00)')}"><span class="muted">cm</span><button class="btn sm" data-act="tpdel" data-i="${i}" title="${L('Sil', 'Delete')}">🗑</button></div>`; });
  h += `<div class="row"><button class="btn sm primary" data-act="terraindone">✓ ${L('Bitti', 'Done')}</button></div>`;
  return h;
}
function terrainDelPoint(i) { const tp = groundP(P).tp; if (!tp[i]) return; tp.splice(i, 1); P.ground = Object.assign({}, P.ground, { tp }); cleanGround(P); ui.tpSel = null; commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
// hazır araziler: binanın çevresine göre köşe / orta noktalar (kotlar ±0.00'a göre)
function terrainPreset(k) {
  const pl = groundP(P).plinth, b = terrainBox(), g = Object.assign({}, P.ground);
  if (k === 'flat' || !b) delete g.tp;
  else {
    const x0 = b.x0 + 1000, x1 = b.x1 - 1000, y0 = b.y0 + 1000, y1 = b.y1 - 1000, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2, base = -pl;
    g.tp = k === 'slope' ? [{ x: x0, y: y0, z: base + 150 }, { x: x1, y: y0, z: base + 150 }, { x: x0, y: y1, z: base - 50 }, { x: x1, y: y1, z: base - 50 }]
      : [{ x: x0, y: y0, z: base + 600 }, { x: xm, y: y0, z: base + 700 }, { x: x1, y: y0, z: base + 500 }, { x: x0, y: ym, z: base + 150 }, { x: x1, y: ym, z: base + 100 }, { x: x0, y: y1, z: base - 150 }, { x: xm, y: y1, z: base - 200 }, { x: x1, y: y1, z: base - 120 }];
  }
  P.ground = g; cleanGround(P); ui.tpSel = null; commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
}
// yapı tabanını düzle: zemin kat izinin köşelerinden 1,5 m dışarıda doğal toprak kotunda noktalar (arazi binaya düz yaklaşır)
function terrainPad() {
  const gi = groundFloorIdx(), f = P.floors[gi]; if (!f) return;
  const pl = groundP(P).plinth, tp = groundP(P).tp, polys = slabPolys(visFloor(f));
  if (!polys.length) { toast(L('Zemin katta yapı izi yok', 'The ground floor has no footprint')); return; }
  for (const pts of polys) {
    const c = polyCentroid(pts);
    for (const p of pts) { const dx = p.x - c.x, dy = p.y - c.y, l = Math.hypot(dx, dy) || 1, q = { x: Math.round(p.x + dx / l * 150), y: Math.round(p.y + dy / l * 150), z: -pl }; if (tp.length < GROUND_TP_MAX && !tp.some(t => Math.hypot(t.x - q.x, t.y - q.y) < 30)) tp.push(q); }
  }
  P.ground = Object.assign({}, P.ground, { tp }); cleanGround(P); commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
}
function groundPanelHtml() {
  const g = groundP(P), sel = Object.fromEntries(GROUND_KINDS.map(k => [k, L(...GROUND_NAMES[k])]));
  for (const t of P.textures || []) sel['tex:' + t.id] = '🖼 ' + t.name;
  let h = `<h4 data-g="mat">🌍 ${L('3B zemin (çevre)', '3D ground (surroundings)')}</h4>` + fld(L('Yüzey', 'Surface'), 'ground', 'kind', g.kind, { sel });
  if (g.kind !== 'auto' && g.kind !== 'none') {
    const def = g.kind.startsWith('tex:') ? '#ffffff' : GROUND_COL[g.kind], tile = g.kind.startsWith('tex:') ? (texMeta(g.kind.slice(4)) || {}).w || 100 : GROUND_TILE[g.kind];
    h += fld(L('Ton rengi', 'Tint colour'), 'ground', 'color', g.color || def, { type: 'color' })
      + fld(L('Doku ölçeği (cm)', 'Texture scale (cm)'), 'ground', 'scale', g.scale || tile, { min: GROUND_SCALE_MIN, max: GROUND_SCALE_MAX });
    if (g.color || g.scale) h += `<div class="row"><button class="btn sm" data-act="groundreset">${L('↺ Varsayılan ton / ölçek', '↺ Default tint / scale')}</button></div>`;
  }
  h += fld(L('Subasman: toprak ±0.00’ın altında (cm)', 'Plinth: ground below ±0.00 (cm)'), 'ground', 'plinth', g.plinth, { min: 0, max: GROUND_PLINTH_MAX });
  h += `<label class="f" title="${L('Arsa sınırı çizildiyse zemin yalnızca onun içinde kalır; arsa yoksa etkisi yok', 'Needs a site parcel: the ground then stops at its boundary; no effect without a parcel')}"><span>${L('Zemini arsa sınırıyla sınırla', 'Limit the ground to the site parcel')}</span><input type="checkbox" data-k="ground" data-p="clip" ${g.clip ? 'checked' : ''}></label>`;
  h += `<div class="row" style="align-items:center"><span class="muted">⛰ ${terrainSummary()}</span><button class="btn sm" data-act="terrainedit">✏ ${L('Araziyi düzenle', 'Edit terrain')}</button></div>`;
  h += `<p class="muted" style="margin:0 0 6px">${L('Binanın çevresindeki 3B zemin: CAD görünümü, canlı gerçekçi görünüm (gündüz / akşam / gece) ve render stüdyosu bu yüzeyi kullanır; uzak kenar ufukta sise karışır.', 'The 3D ground around the building: the CAD view, the live realistic view (day / evening / night) and the render studio use this surface; its far edge fades into the horizon.')}</p>`;
  return h;
}
function lwPanelHtml() {
  const lbl = { 0.5: L('Çok ince', 'Very thin'), 0.75: L('İnce', 'Thin'), 1: L('Normal', 'Normal'), 1.5: L('Kalın', 'Thick'), 2: L('Çok kalın', 'Very thick'), 3: L('En kalın', 'Heaviest') };
  const sel = Object.fromEntries(LW_STEPS.map(v => [String(v), `${lbl[v]} ×${v}`]));
  let h = `<h4 data-g="disp">✒ ${L('Çizgi kalınlıkları', 'Line weights')}</h4>`;
  for (const [c, tr, en] of LW_CATS) h += fld(L(tr, en), 'lw', c, String(lwK(c)), { sel });
  h += `<p class="muted" style="margin:0 0 6px">${L('Plan, CAD görünümü ve çıktılar (PNG / SVG / PDF) bu kalınlıkları kullanır. 2B çizim çizgilerinin kalınlığı çizim aracı çubuğundan ya da çizginin panelinden seçilir.', 'The plan, the CAD view and the exports (PNG / SVG / PDF) use these weights. 2D drafting lines take their own weight from the drafting toolbar or the line’s panel.')}</p>`;
  return h;
}
// arazi (#149): eş yükselti eğrileri (ince ara / kalın ana, her 5 aralıkta bir) + kot noktaları; düzenleme aracında nokta tutamaçları
function terrainLayerSvg(f, live) { const g = P.floors[groundFloorIdx()]; return g && f.id === g.id ? terrainSvg(live) : ''; } // arazi yalnızca zemin katta
function terrainSvg(live) {
  const o = terrainObj(); if (!o || !layersVis.terrain) return '';
  const C = pal(), g = groundP(P), ci = g.ci, { v: V, t: T } = surfTinOf(o), edit = live && tool === 'terrain', z = view.z || 1;
  let minor = '', major = '', n = 0; const lab = new Map();
  for (const t of T) {
    const p = t.map(i => ({ x: V[i].x, y: V[i].y, z: o.base + V[i].z })), lo = Math.min(...p.map(q => q.z)), hi2 = Math.max(...p.map(q => q.z));
    for (let lv = Math.ceil(lo / ci) * ci; lv <= hi2 && n < 30000; lv += ci) {
      const seg = [];
      for (let k = 0; k < 3; k++) { const a = p[k], b = p[(k + 1) % 3]; if ((a.z - lv) * (b.z - lv) < 0 || (a.z === lv && b.z !== lv)) { const u = (lv - a.z) / (b.z - a.z); seg.push([a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u]); } }
      if (seg.length < 2) continue; n++;
      const d = `M${seg[0][0].toFixed(1)} ${seg[0][1].toFixed(1)}L${seg[1][0].toFixed(1)} ${seg[1][1].toFixed(1)}`, mj = Math.round(lv / ci) % 5 === 0;
      if (mj) { major += d; const L2 = Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]), cur = lab.get(lv); if (!cur || L2 > cur.l) lab.set(lv, { l: L2, x: (seg[0][0] + seg[1][0]) / 2, y: (seg[0][1] + seg[1][1]) / 2 }); } else minor += d;
    }
  }
  const fs = 11 / z, r = (edit ? 7 : 4) / z;
  let s = `<g class="terrain" pointer-events="${edit ? 'auto' : 'none'}">`;
  if (minor) s += `<path d="${minor}" fill="none" stroke="${C.sub}" stroke-opacity="0.5" stroke-width="0.8" vector-effect="non-scaling-stroke"/>`;
  if (major) s += `<path d="${major}" fill="none" stroke="${C.text}" stroke-opacity="0.6" stroke-width="1.4" vector-effect="non-scaling-stroke"/>`;
  for (const [lv, q] of lab) if (q.l > 3 * fs) s += `<text x="${q.x.toFixed(1)}" y="${q.y.toFixed(1)}" font-size="${fs * 0.9}" text-anchor="middle" dominant-baseline="middle" fill="${C.sub}" stroke="${C.halo}" stroke-width="${3 / z}" paint-order="stroke" font-family="Segoe UI,sans-serif">${fmtLevel(lv)}</text>`;
  g.tp.forEach((q, i) => {
    const on = edit && ui.tpSel === i;
    s += `<g${edit ? ` data-tp="${i}"` : ''}><circle cx="${q.x}" cy="${q.y}" r="${r}" fill="${on ? C.dim : C.halo}" stroke="${C.dim}" stroke-width="${1.5 / z}"/><path d="M${q.x - r * 0.6} ${q.y}h${r * 1.2}M${q.x} ${q.y - r * 0.6}v${r * 1.2}" stroke="${on ? C.halo : C.dim}" stroke-width="${1 / z}"/>`
      + `<text x="${q.x + r * 1.4}" y="${q.y - r * 0.6}" font-size="${fs}" font-weight="600" fill="${C.dim}" stroke="${C.halo}" stroke-width="${3 / z}" paint-order="stroke" font-family="Segoe UI,sans-serif">${fmtLevel(q.z)}</text></g>`;
  });
  return s + '</g>';
}
// arsa / dış zeminler (#150): katın kendi zeminleri seçilebilir; başka katlardakiler soluk bağlam olarak görünür (site her katta)
function siteZonesSvg(f, live) {
  if (!layersVis.site) return '';
  let s = (f.zones || []).map(z => zoneSvg(z, live, false)).join('');
  for (const g of P.floors) if (g.id !== f.id) for (const z of visFloor(g, !live && ui.exporting).zones || []) s += zoneSvg(z, false, true);
  return s;
}
function zoneSvg(o, live, ctx) {
  if (!o.pts || o.pts.length < 3) return '';
  const C = pal(), z = view.z || 1, pts = o.pts.map(p => p.x + ',' + p.y).join(' '), op = ctx ? ' opacity="0.35"' : '';
  const hit = live ? `data-id="${o.id}" data-low="3" style="cursor:pointer"` : 'pointer-events="none"';
  const area = Math.abs(polyArea(o.pts)), c = polyCentroid(o.pts), fsz = clamp(Math.sqrt(area) / 18, 12, 28);
  if (o.zt === 'parcel') { // arsa: kalın nokta-çizgi sınır, kenar boyları, alan; çekme hattı kesikli
    let out = `<g${op}><polygon points="${pts}" fill="transparent" ${hit}/><polygon points="${pts}" fill="none" stroke="${C.text}" stroke-width="${2.4 / z}" stroke-dasharray="${18 / z} ${5 / z} ${3 / z} ${5 / z}" pointer-events="none"/>`;
    const sb = zoneSetback(o); if (sb) out += `<polygon points="${sb.map(p => p.x + ',' + p.y).join(' ')}" fill="none" stroke="${C.sub}" stroke-width="${1.2 / z}" stroke-dasharray="${8 / z} ${5 / z}" pointer-events="none"/>`;
    if (!ctx) {
      for (let i = 0; i < o.pts.length; i++) {
        const a = o.pts[i], b = o.pts[(i + 1) % o.pts.length], L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 30) continue;
        let ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
        out += `<text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2}" transform="rotate(${ang.toFixed(1)} ${(a.x + b.x) / 2} ${(a.y + b.y) / 2})" dy="${-6 / z}" text-anchor="middle" font-size="${11 / z}" fill="${C.text}" stroke="${C.halo}" stroke-width="${3 / z}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">${fmtLen(L)}</text>`;
      }
      out += `<text x="${c.x}" y="${c.y}" text-anchor="middle" font-size="${fsz}" font-weight="600" fill="${C.sub}" stroke="${C.halo}" stroke-width="${fsz * 0.16}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">${esc(o.name || L('Arsa', 'Parcel'))} · ${fmtArea(area)}</text>`;
    }
    return out + '</g>';
  }
  if (o.zt === 'cut') { // kazı (#243): çapraz taramalı kesikli çizgili alan + ad ve derinlik
    const hid = 'zcut' + o.id, lab = `${esc(o.name || L('Kazı', 'Excavation'))} −${fmtLen(zoneCutDep(o))}`;
    return `<g${op}><defs><pattern id="${hid}" width="${14 / z}" height="${14 / z}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${14 / z}" stroke="${C.sub}" stroke-width="${1 / z}"/></pattern></defs><polygon points="${pts}" fill="${C.outline ? 'transparent' : `url(#${hid})`}" ${hit}/>`
      + `<polygon points="${pts}" fill="none" stroke="${C.sub}" stroke-width="${1.6 / z}" stroke-dasharray="${10 / z} ${5 / z}" pointer-events="none"/>`
      + (!ctx && area > 1e4 ? `<text x="${c.x}" y="${c.y}" text-anchor="middle" dominant-baseline="central" font-size="${fsz * 0.8}" font-style="italic" fill="${C.sub}" stroke="${C.halo}" stroke-width="${fsz * 0.13}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">${lab}</text>` : '') + '</g>';
  }
  const fk = finishKind(zoneFinish(o)), col = o.color || C.sub;
  let out = `<g${op}><polygon points="${pts}" fill="${col}" fill-opacity="${C.outline ? 0 : (o.color ? 0.3 : 0.1)}" ${hit}/>`;
  if (fk && !C.outline) out += finishPolySvg(pts, fk, o);
  out += `<polygon points="${pts}" fill="none" stroke="${C.sub}" stroke-width="${(o.curb ? 2 : 1.2) / z}" pointer-events="none"/>`;
  if (!ctx && area > 4e4) out += `<text x="${c.x}" y="${c.y}" text-anchor="middle" dominant-baseline="central" font-size="${fsz * 0.8}" font-style="italic" fill="${C.sub}" stroke="${C.halo}" stroke-width="${fsz * 0.13}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">${esc(o.name || L(...ZONE_TYPES[o.zt]))}</text>`;
  return out + '</g>';
}
// eşya katmanı: tek metin (dışa aktarım) + öğe başına parçalar (furnParts → setLayerItems: sürüklemede yalnız değişen eşya yeniden ayrıştırılır)
// furnBox: parça başına kaba sınır dairesi [x, y, r] (ekran dışı eşyayı gizlemek için, cullFurn2D); ön / son parça hep görünür
/* Tek eşyanın katman parçası (normal ya da CAD kalemi); layerStrings ve sürükleme katmanı (dragLive) aynı metni üretir. */
function furnItemSvg(x, live) { return ui.outline ? cadInk(furnSvg(x, live), cadFurnRole(x), furnPenBase(x)) : lwScale(furnSvg(x, live), lwK('furn')); }
function furnLayer(pre, items, post, objs) {
  const box = objs.map(o => [o.x, o.y, Math.hypot(+o.w || 0, +o.d || 0) / 2 + 60]); // +60 cm: etiket / yükseklik yazısı
  return { furn: pre + items.join('') + post, furnParts: [...(pre ? ['<g>' + pre + '</g>'] : []), ...items, ...(post ? ['<g>' + post + '</g>'] : [])],
    furnBox: [...(pre ? [null] : []), ...box, ...(post ? [null] : [])], furnIds: [...(pre ? [null] : []), ...objs.map(o => o.id), ...(post ? [null] : [])] };
}
function layerStrings(f, live) {
  f = visFloor(f, !live && ui.exporting); // gizli / baskıda çıkmayan katmanlar (#32)
  if (ui.outline) return cadLayerStrings(f, live); // CAD görünümü: mimari kalem hiyerarşisi (#245)
  return {
    // döşemeler odaların altında, boşluklar oda dolgusunun üstünde (delik oda zeminini de keser)
    rooms: terrainLayerSvg(f, live) + siteZonesSvg(f, live) + lwScale((f.slabs || []).map(s => slabSvg(s, live)).join('') + f.rooms.map(r => roomSvg(r, live)[0]).join('') + (f.voids || []).filter(v => v.type !== 'roof').map(v => voidSvg(v, live, voidBelow(f, v))).join(''), lwK('room')),
    roomLabels: f.rooms.map(r => roomSvg(r, live)[1]).join('') + [...(f.slabs || []), ...f.rooms].map(slopeSvg).join('') + groupVarsSvg(f, live),
    walls: bellowsSvg(f, live) + jointsSvg(f) + f.walls.map(w => wallSvg(w, live, f)).join('') + wallHollowSvg(f) + (ui.dims ? f.walls.map(wallDimSvg).join('') + (f._curved || []).map(curvedDimSvg).join('') : ''),
    ops: lwScale(f.ops.map(o => opSvg(o, live, f)).join(''), lwK('op')),
    ...furnLayer(live && !ui.exporting && layersVis.lightArea ? lightAreaSvg(f) : '', f.furn.map(x => furnItemSvg(x, live)), lwScale((f.voids || []).filter(v => v.type === 'roof').map(v => voidSvg(v, live)).join(''), lwK('furn')), f.furn),
    dims: lwScale(f.dims.map(d => dimSvg(d, live)).join('') + (f.sections || []).map(x => sectionSvg(x, live)).join('') + (f.axes || []).map(x => axisSvg(x, live)).join(''), lwK('anno')),
    texts: f.texts.map(t => textSvg(t, live)).join(''),
    sketches: (f.drafts || []).map(d => draftSvg(d, live)).join('') + (f.sketches || []).map(s => sketchSvg(s, live)).join(''),
  };
}
/* CAD görünümünün katmanları (#245): layerStrings ile aynı sıra ve içerik, ama her öğe kendi kalemiyle (cadInk):
   kolonlar 'col', merdiven / rampa 'stair', diğer eşya 'furn'; kapı-pencere 'op'; döşeme / boşluk kenarı 'slab'; ölçü + aks 'anno'.
   Duvar kenarları wallHollowSvg / wallSvg / lowWallSvg içinde cadPen'den gelir. Kesit çizgileri sembol olarak kalır (lwScale). 2D çizim
   ve eskiz çizgileri kendi kalınlıklarını taşır. */
function cadLayerStrings(f, live) {
  const sb = Math.max(1.5, 1.5 / view.z), az = live ? view.z : 0.5; // slabSvg / voidSvg / axisSvg'nin kendi kalınlıkları (oran için)
  return {
    rooms: terrainLayerSvg(f, live) + siteZonesSvg(f, live) + cadInk((f.slabs || []).map(s => slabSvg(s, live)).join(''), 'slab', sb) + f.rooms.map(r => roomSvg(r, live)[0]).join('') + cadInk((f.voids || []).filter(v => v.type !== 'roof').map(v => voidSvg(v, live, voidBelow(f, v))).join(''), 'slab', sb),
    roomLabels: f.rooms.map(r => roomSvg(r, live)[1]).join('') + [...(f.slabs || []), ...f.rooms].map(slopeSvg).join('') + groupVarsSvg(f, live),
    walls: bellowsSvg(f, live) + jointsSvg(f) + f.walls.map(w => wallSvg(w, live, f)).join('') + wallHollowSvg(f) + (ui.dims ? f.walls.map(wallDimSvg).join('') + (f._curved || []).map(curvedDimSvg).join('') : ''),
    ops: f.ops.map(o => cadInk(opSvg(o, live, f), 'op', 2)).join(''),
    ...furnLayer(live && !ui.exporting && layersVis.lightArea ? lightAreaSvg(f) : '', f.furn.map(x => furnItemSvg(x, live)), cadInk((f.voids || []).filter(v => v.type === 'roof').map(v => voidSvg(v, live)).join(''), 'slab', sb), f.furn),
    dims: cadInk(f.dims.map(d => dimSvg(d, live)).join(''), 'anno', 1.3) + lwScale((f.sections || []).map(x => sectionSvg(x, live)).join(''), lwK('anno')) + cadInk((f.axes || []).map(x => axisSvg(x, live)).join(''), 'anno', 1.3 / az),
    texts: f.texts.map(t => textSvg(t, live)).join(''),
    sketches: (f.drafts || []).map(d => draftSvg(d, live)).join('') + (f.sketches || []).map(s => sketchSvg(s, live)).join(''),
  };
}
const GRESIZE = { wall: 1, dim: 1, room: 1, slab: 1, void: 1, furn: 1, text: 1, sketch: 1, draft: 1, bg: 1 };
function handleSvg() {
  const C = pal(), z = view.z, hs = 6 / z, os = selObjs(); let s = '';
  // dokunmatikte tutamağın etrafında parmak boyunda (≈ 44 px) görünmez bir tutma alanı
  const tch = !ui.exporting && document.body.classList.contains('touch-ui');
  const hnd = (x, y, id, cur = 'pointer', shape = 'rect') => (tch ? `<circle data-h="${id}" cx="${x}" cy="${y}" r="${22 / z}" fill="transparent"/>` : '') + (shape === 'rect'
    ? `<rect data-h="${id}" x="${x - hs}" y="${y - hs}" width="${hs * 2}" height="${hs * 2}" fill="#fff" stroke="#f59e0b" stroke-width="${1.6 / z}" style="cursor:${cur}"/>`
    : `<circle data-h="${id}" cx="${x}" cy="${y}" r="${hs * 1.15}" fill="#f59e0b" stroke="#fff" stroke-width="${1.6 / z}" style="cursor:${cur}"/>`);
  for (const { kind, o } of os) {
    if (kind === 'wall' && isCurved(o)) { const A = wallArc(o); s += `<path d="M${arcPts(A, 32).map(q => q.x + ' ' + q.y).join('L')}" fill="none" stroke="#f59e0b" stroke-opacity=".45" stroke-width="${o.t + 6 / z}" stroke-linejoin="round" pointer-events="none"/>`; }
    else if (kind === 'wall') s += `<line x1="${o.a.x}" y1="${o.a.y}" x2="${o.b.x}" y2="${o.b.y}" stroke="#f59e0b" stroke-opacity=".45" stroke-width="${o.t + 6 / z}" stroke-linecap="square" pointer-events="none"/>`
      + `<text transform="translate(${(o.a.x + o.b.x) / 2} ${(o.a.y + o.b.y) / 2})" font-size="${14 / z}" text-anchor="middle" dy="${-o.t / 2 - 6 / z}" fill="${C.lt ? '#b45309' : '#fbbf24'}" font-weight="700" stroke="${C.halo}" stroke-width="${3 / z}" paint-order="stroke" pointer-events="none">${fmtLen(wLen(o))}</text>`;
    if (kind === 'furn') {
      s += `<g transform="translate(${o.x} ${o.y}) rotate(${o.rot})" pointer-events="none"><rect x="${-o.w / 2}" y="${-o.d / 2}" width="${o.w}" height="${o.d}" fill="none" stroke="#f59e0b" stroke-width="${2 / z}" stroke-dasharray="${6 / z} ${4 / z}"/></g>`;
    }
    if (POLY_KINDS.has(kind)) s += `<polygon points="${o.pts.map(p => p.x + ',' + p.y).join(' ')}" fill="#f59e0b" fill-opacity=".12" stroke="#f59e0b" stroke-width="${2 / z}" stroke-dasharray="${6 / z} ${4 / z}" pointer-events="none"/>`;
    if (kind === 'op') { const p = opPos(o); if (p) s += `<g transform="translate(${p.x} ${p.y}) rotate(${p.ang})" pointer-events="none"><rect x="${-o.w / 2 - 3}" y="${-p.t / 2 - 5}" width="${o.w + 6}" height="${p.t + 10}" fill="#f59e0b" fill-opacity=".2" stroke="#f59e0b" stroke-width="${1.6 / z}"/></g>`; }
    if (kind === 'dim' || kind === 'section' || kind === 'axis') s += `<circle cx="${o.a.x}" cy="${o.a.y}" r="${hs}" fill="#f59e0b"/><circle cx="${o.b.x}" cy="${o.b.y}" r="${hs}" fill="#f59e0b"/>`;
    if (kind === 'text') s += `<circle cx="${o.x}" cy="${o.y}" r="${hs}" fill="#f59e0b"/>`;
    if (kind === 'sketch' && o.pts && o.pts.length > 1) s += `<polyline points="${o.pts.map(p => p.x + ',' + p.y).join(' ')}" fill="none" stroke="#f59e0b" stroke-width="${(o.w || 4) + 4 / z}" stroke-linecap="round" stroke-linejoin="round" opacity=".45" pointer-events="none"/>`;
    if (kind === 'draft') s += `<path d="${draftPathD(o)}" fill="none" stroke="#f59e0b" stroke-width="${(+o.w || 2) + 4 / z}" stroke-linecap="round" stroke-linejoin="round" opacity=".45" pointer-events="none"/>`;
    if (kind === 'bg') s += `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="none" stroke="#f59e0b" stroke-width="${2 / z}" stroke-dasharray="${6 / z} ${4 / z}" pointer-events="none"/>`;
  }
  for (const x of os) if (isLocked(x.o)) { const b = selectionBounds([x]); if (b) s += `<text x="${b.x1}" y="${b.y0}" font-size="${16 / z}" text-anchor="middle" dominant-baseline="central" pointer-events="none">🔒</text>`; }
  if (os.length === 1 && isLocked(os[0].o)) { /* kilitli: tutamak yok */ }
  else if (os.length === 1) {
    const { kind, o } = os[0];
    if (kind === 'wall') {
      const pv = o[wallPivot(o)], fr = o[wallFree(o)], L = wLen(o) || 1, ux = (fr.x - pv.x) / L, uy = (fr.y - pv.y) / L;
      const rx = fr.x + ux * (28 / z), ry = fr.y + uy * (28 / z);
      s += `<line x1="${fr.x}" y1="${fr.y}" x2="${rx}" y2="${ry}" stroke="#f59e0b" stroke-width="${1.5 / z}" pointer-events="none"/>`
        + hnd(o.a.x, o.a.y, 'wa', 'move') + hnd(o.b.x, o.b.y, 'wb', 'move') + hnd(rx, ry, 'wrot', 'grab', 'circle');
      // #202: orta tutamak duvarı büker (yayın tepe noktası); düz duvarda kirişin ortasında
      if (!(Array.isArray(o.angles) && o.angles.length) && !isLowWall(o) || isCurved(o)) { const Lc = wLen(o) || 1, bg = +o.bulge || 0, mx = (o.a.x + o.b.x) / 2 - (o.b.y - o.a.y) / Lc * bg, my = (o.a.y + o.b.y) / 2 + (o.b.x - o.a.x) / Lc * bg; s += hnd(mx, my, 'wc', 'crosshair', 'circle'); }
    }
    if (POLY_KINDS.has(kind)) {
      o.pts.forEach((p, i) => {
        const q = o.pts[(i + 1) % o.pts.length], mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
        const cur = Math.abs(q.x - p.x) > Math.abs(q.y - p.y) ? 'ns-resize' : 'ew-resize';
        s += hnd(mx, my, 're' + i, cur, 'circle');
      });
      o.pts.forEach((p, i) => s += hnd(p.x, p.y, 'v' + i, 'move'));
      (o.hp || []).forEach((q, i) => { if (!o.pts.some(p => Math.hypot(p.x - q.x, p.y - q.y) < 1)) s += hnd(q.x, q.y, 'zp' + i, 'move', 'circle'); }); // eğim noktası (köşedekiler köşeyle taşınır)
    }
    if (kind === 'draft') o.pts.forEach((p, i) => s += hnd(p.x, p.y, 'v' + i, 'move', o.shape === 'circle' && i === 0 ? 'circle' : 'rect')); // köşe / yarıçap / yay noktaları
    if (kind === 'section' || kind === 'axis') s += hnd(o.a.x, o.a.y, 'da', 'move') + hnd(o.b.x, o.b.y, 'db', 'move');
    if (kind === 'dim') {
      const L = dist(o.a, o.b) || 1, nx = -(o.b.y - o.a.y) / L, ny = (o.b.x - o.a.x) / L, off = o.off ?? 40;
      s += hnd(o.a.x, o.a.y, 'da', 'move') + hnd(o.b.x, o.b.y, 'db', 'move') + hnd((o.a.x + o.b.x) / 2 + nx * off, (o.a.y + o.b.y) / 2 + ny * off, 'doff', 'move', 'circle');
    }
    if (kind === 'furn') {
      if (!furnTilted(o)) {
        const c = furnCorners(o); c.forEach((p, i) => s += hnd(p.x, p.y, 'c' + i, 'nwse-resize'));
        if (o.k === 'roof' && hasRoofPts(o)) {
          const wp = roofWorldPts(o);
          s += `<polygon points="${wp.map(p => p.x + ',' + p.y).join(' ')}" fill="#f59e0b" fill-opacity=".08" stroke="#f59e0b" stroke-width="${1.6 / z}" pointer-events="none"/>`;
          wp.forEach((p, i) => s += hnd(p.x, p.y, 'rv' + i, 'move', 'circle'));
        }
      } // eğik eşya: ölçü panelden (köşeler yerel w × d değil)
      const r = o.rot * Math.PI / 180, dd = o.d / 2 + 30 / z;
      const rx = o.x + Math.sin(r) * dd, ry = o.y - Math.cos(r) * dd, tx = o.x + Math.sin(r) * o.d / 2, ty = o.y - Math.cos(r) * o.d / 2;
      s += `<line x1="${tx}" y1="${ty}" x2="${rx}" y2="${ry}" stroke="#f59e0b" stroke-width="${1.5 / z}" pointer-events="none"/>` + hnd(rx, ry, 'rot', 'grab', 'circle');
    }
    if (kind === 'bg') {
      [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]].forEach(([x, y], i) => s += hnd(x, y, 'bg' + i, i % 2 ? 'nesw-resize' : 'nwse-resize'));
      s += hnd(o.x + o.w / 2, o.y, 'bgN', 'ns-resize') + hnd(o.x + o.w, o.y + o.h / 2, 'bgE', 'ew-resize')
        + hnd(o.x + o.w / 2, o.y + o.h, 'bgS', 'ns-resize') + hnd(o.x, o.y + o.h / 2, 'bgW', 'ew-resize');
    }
  } else if (os.length > 1 && os.some(x => GRESIZE[x.kind]) && !os.some(x => isLocked(x.o))) {
    const bb = selectionBounds(os);
    if (bb && bb.x1 - bb.x0 > 5 && bb.y1 - bb.y0 > 5) {
      s += `<rect x="${bb.x0}" y="${bb.y0}" width="${bb.x1 - bb.x0}" height="${bb.y1 - bb.y0}" fill="none" stroke="#f59e0b" stroke-width="${1.6 / z}" stroke-dasharray="${6 / z} ${4 / z}" pointer-events="none"/>`;
      [[bb.x0, bb.y0], [bb.x1, bb.y0], [bb.x1, bb.y1], [bb.x0, bb.y1]].forEach(([x, y], i) => s += hnd(x, y, 'g' + i, i % 2 ? 'nesw-resize' : 'nwse-resize'));
      if (os.some(x => ['wall', 'dim', 'room', 'sketch', 'draft', 'furn', 'text'].includes(x.kind))) {
        const cx = (bb.x0 + bb.x1) / 2, ty = bb.y0, ry = ty - 30 / z;
        s += `<line x1="${cx}" y1="${ty}" x2="${cx}" y2="${ry}" stroke="#f59e0b" stroke-width="${1.5 / z}" pointer-events="none"/>` + hnd(cx, ry, 'grot', 'grab', 'circle');
      }
    }
  }
  return s;
}
// Bir karede tek çizim: fare / tekerlek / panel kaydırıcısı olayları kare hızından sık gelir; hepsi sonraki karede birleşir.
// full=false yalnızca görünüm + ızgara (kaydırma): katmanlar dünya koordinatında, transform onları taşır.
let rq = 0, rqFull = false;
function scheduleRender(full = true) { rqFull = rqFull || full; if (!rq) rq = requestAnimationFrame(flushRender); }
function flushRender() { rq = 0; if (rqFull) render(); else renderView(); }
function renderView() { if (!P) return; applyView(); setLayerHtml('gGrid', gridSvg()); cullFurn2D(); }
/* Ekran dışı eşya gizlenir (#perf, tldraw'daki gibi): görünümün (yarım ekran payıyla) dışında kalan eşya parçası display:none
   alır, DOM'da kalır (seçim / sorgu çalışır), yalnızca stil / boyama dışında kalır. Her render'da ve her kaydırma karesinde
   çalışır; yalnızca durumu değişen öğeye dokunur. Dışa aktarım metinden kurulur, etkilenmez. */
function cullFurn2D() {
  const el = document.getElementById('gFurn'), B = el && el._fpBox, cv = document.getElementById('cv');
  if (!B || !cv || B.length !== el.childNodes.length || !(view.z > 0)) return;
  const W = cv.clientWidth || 1, H = cv.clientHeight || 1, mx = W * 0.5, my = H * 0.5;
  const x0 = (-mx - view.x) / view.z, x1 = (W + mx - view.x) / view.z, y0 = (-my - view.y) / view.z, y1 = (H + my - view.y) / view.z;
  for (let i = 0; i < B.length; i++) {
    const b = B[i], n = el.childNodes[i];
    const out = !!b && (b[0] + b[2] < x0 || b[0] - b[2] > x1 || b[1] + b[2] < y0 || b[1] - b[2] > y1);
    if (out !== !!n._fpOut) { n._fpOut = out; n.style.display = out ? 'none' : ''; }
  }
}
/* Katman yazımı: içerik değişmediyse DOM'a dokunulmaz. SVG metnini üretmek ucuz (büyük planda ~1 ms), tarayıcının onu
   ayrıştırıp yeniden boyaması pahalı (~15 ms+); bir eşya sürüklenirken duvar / oda / ölçü katmanları her karede aynı metni
   yeniden ayrıştırıyordu. Bu gruplara render() dışında yazan ya da içindeki öğeyi yerinde değiştiren kod yoktur. */
function setLayerHtml(id, html) {
  const el = document.getElementById(id); if (!el) return;
  if (el._fpHtml === html && el._fpN === el.childNodes.length) return;
  el.innerHTML = html; el._fpHtml = html; el._fpN = el.childNodes.length;
}
/* Öğe başına katman yazımı (#perf): eşya katmanı 20 bin SVG öğesi olabilir; bir eşya sürüklenince tümünü yeniden ayrıştırmak
   kare başına ~0.5 s sürüyordu. Öğe sayısı aynıysa yalnız metni değişen öğe değiştirilir; her parça tek kök öğedir
   (değilse ya da sayı değiştiyse tüm katman yeniden yazılır). */
function setLayerItems(id, items) {
  const el = document.getElementById(id); if (!el) return;
  const prev = el._fpItems, n = items.length;
  if (prev && prev.length === n && el.childNodes.length === n) {
    let tmp = null, ok = true;
    for (let i = 0; i < n && ok; i++) {
      if (prev[i] === items[i]) continue;
      tmp = tmp || document.createElementNS('http://www.w3.org/2000/svg', 'g'); tmp.innerHTML = items[i];
      if (tmp.childNodes.length === 1) el.replaceChild(tmp.firstChild, el.childNodes[i]); else ok = false;
    }
    if (ok) { el._fpItems = items; el._fpHtml = null; return; }
  }
  el.innerHTML = items.join(''); el._fpHtml = null; el._fpN = el.childNodes.length; el._fpItems = el._fpN === n ? items : null;
}
/* Sürükleme katmanı (#perf): büyük planda bir eşya sürüklenirken tarayıcı her karede tüm SVG planı (desenli oda dolguları,
   binlerce eşya parçası) yeniden boyuyordu; uzak görünümde kare başına ~60 ms. Yalnızca eşya taşınırken / boyutlanırken taşınan
   eşyalar, tutamaklar (#gSel) ve yakalama çizgileri (#gPv) planın üstündeki ayrı, kendi katmanında boyanan #cvLive SVG'sine
   geçer; #cv hiç değişmediği için tarayıcı onun boyanmış hâlini yeniden kullanır. Karede yalnızca bu eşyaların metni kurulur
   (layerStrings atlanır). Asıl parçalar yerinde görünmez (visibility) kalır, böylece #gFurn'ün sırası ve önbelleği bozulmaz.
   Sürükleme bitince (ui.drag boşalınca) her şey yerine döner ve normal çizim eşyaları yeni yerlerinde yazar. Duvar, oda, kapı,
   merdiven / rampa / çatı, ışık alanı açıkken ışık, kesit görünümü, canlı oda ve oda içeriğiyle taşıma bu yoldan geçmez. */
const dragLive = { on: false, objs: null, nodes: null, floor: null, furn: null };
function dragLiveWanted() {
  const d = ui.drag; if (!d || !d.moved || (d.type !== 'move' && d.type !== 'handle')) return null;
  if (ui.viewElev || ui.view3d || !layersVis.furn || (typeof collab !== 'undefined' && collab.room)) return null;
  if ((d.conn && d.conn.length) || (d.roomInner && d.roomInner.length)) return null;
  const os = selObjs(); if (!os.length) return null;
  for (const { kind, o } of os) if (kind !== 'furn' || o.k === 'stairs' || o.k === 'ramp' || o.k === 'roof' || (layersVis.lightArea && isLightFix(o))) return null;
  return os.map(x => x.o);
}
function dragLiveStart(objs) {
  const el = document.getElementById('gFurn'), wl = document.getElementById('worldLive'), fids = el && el._fpIds;
  if (!wl || !fids || fids.length !== el.childNodes.length) return false;
  const ids = new Set(objs.map(o => o.id)), nodes = [];
  fids.forEach((id, i) => { if (id && ids.has(id)) nodes.push(el.childNodes[i]); });
  if (nodes.length !== ids.size) return false;
  for (const n of nodes) n.style.visibility = 'hidden';
  wl.appendChild(document.getElementById('gSel')); wl.appendChild(document.getElementById('gPv'));
  Object.assign(dragLive, { on: true, objs, nodes, floor: F(), furn: F().furn });
  return true;
}
function dragLiveEnd() {
  const w = document.getElementById('world');
  for (const n of dragLive.nodes || []) n.style.visibility = '';
  w.appendChild(document.getElementById('gSel')); w.appendChild(document.getElementById('gPv'));
  setLayerHtml('gLive', '');
  Object.assign(dragLive, { on: false, objs: null, nodes: null, floor: null, furn: null });
}
function render() {
  if (rq) { cancelAnimationFrame(rq); rq = 0; }
  rqFull = false;
  if (!P) return;
  const want = dragLiveWanted(), dl = dragLive;
  if (dl.on && (!want || F() !== dl.floor || F().furn !== dl.furn || want.length !== dl.objs.length || want.some((o, i) => o !== dl.objs[i]))) dragLiveEnd();
  if (want && !dl.on) dragLiveStart(want);
  if (dl.on) { applyView(); setLayerHtml('gGrid', gridSvg()); setLayerHtml('gLive', dl.objs.map(o => furnItemSvg(o, true)).join('')); setLayerHtml('gSel', handleSvg()); drawPreview(); return; }
  const f = F();
  syncAccWalls(f); // sürüklerken / döndürürken akordiyon duvar canlı uzar
  setLayerHtml('defs', defsSvg());
  applyView();
  setLayerHtml('gBg', (layersVis.bg ? bgSvg() : '') + underlaySvg());
  setLayerHtml('gGrid', gridSvg());
  const L = layerStrings(f, true);
  setLayerHtml('gRooms', layersVis.rooms ? L.rooms : '');
  setLayerHtml('gWalls', layersVis.walls ? L.walls : '');
  setLayerHtml('gOps', layersVis.walls ? L.ops : '');
  setLayerItems('gFurn', layersVis.furn ? L.furnParts : []); document.getElementById('gFurn')._fpBox = layersVis.furn ? L.furnBox : null; document.getElementById('gFurn')._fpIds = layersVis.furn ? L.furnIds : null; cullFurn2D();
  setLayerHtml('gDims', layersVis.dims ? L.dims : '');
  setLayerHtml('gTexts', (layersVis.rooms ? L.roomLabels : '') + L.texts);
  setLayerHtml('gSketch', layersVis.sketch ? L.sketches : '');
  setLayerHtml('gSel', handleSvg());
  drawPreview();
  northHud();
  if (ui.viewElev) archRedraw(false);
}
/* ---------- Kuzey oku ----------
   Projede konum ya da kuzey açısı (P.site) varsa planın sağ üstünde ve PNG / SVG / PDF çıktılarında kuzeyi gösterir (3B güneşle aynı açı).
   Tuvaldeki ok bir düğmedir: proje panelindeki 🧭 Konum ve kuzey bölümünü açar. */
const northOn = () => !!(P && P.site && layersVis.north);
function northSvg(x, y, r, col = '#0f172a', bg = '#fff') {
  const a = siteP(P).north, t = a * Math.PI / 180, q = r * 1.22;
  return `<g transform="translate(${x} ${y})" font-family="Segoe UI,sans-serif"><g transform="rotate(${a})"><circle r="${r * 0.86}" fill="none" stroke="${col}" stroke-width="${r * 0.05}"/><path d="M0 ${-r * 0.92}L${r * 0.36} ${r * 0.6}L0 ${r * 0.3}Z" fill="${col}"/><path d="M0 ${-r * 0.92}L${-r * 0.36} ${r * 0.6}L0 ${r * 0.3}Z" fill="${bg}" stroke="${col}" stroke-width="${r * 0.05}" stroke-linejoin="round"/></g>`
    + `<text x="${Math.round(Math.sin(t) * q * 100) / 100}" y="${Math.round(-Math.cos(t) * q * 100) / 100}" text-anchor="middle" dominant-baseline="central" font-size="${r * 0.5}" font-weight="700" fill="${col}">${L('K', 'N')}</text></g>`;
}
let northKey = '';
function northHud() {
  const b = document.getElementById('northHud'); if (!b) return;
  const on = northOn() && !ui.view3d && !ui.viewElev, key = on ? [siteP(P).north, isLight(), isEN()].join('|') : '';
  if (key === northKey) return;
  northKey = key; b.hidden = !on; if (!on) return;
  const C = pal(); b.innerHTML = `<svg viewBox="-30 -30 60 60" aria-hidden="true">${northSvg(0, 0, 19, C.text, C.bg)}</svg>`;
  b.title = L('Kuzey yönü: değiştirmek için tıkla', 'North direction: click to change it'); b.setAttribute('aria-label', b.title);
}
function sitePanelHtml() {
  const s = siteP(P), city = Object.keys(SITE_CITIES).find(k => s.has && SITE_CITIES[k][2] === s.lat && SITE_CITIES[k][3] === s.lon) || '';
  let h = `<h4 data-sk="site" id="siteH">🧭 ${L('Konum ve kuzey', 'Location and north')}</h4>`
    + fld(L('Şehir', 'City'), 'site', 'city', city, { sel: { '': s.has ? L('Özel', 'Custom') : L('Seçilmedi', 'Not set'), ...Object.fromEntries(Object.entries(SITE_CITIES).map(([k, v]) => [k, L(v[0], v[1])])) } })
    + `<label class="f"><span>${L('Kuzey (° saat yönünde)', 'North (° clockwise)')}</span><input type="range" min="0" max="355" step="5" data-k="site" data-p="north" value="${s.north}" aria-label="${L('Kuzey açısı', 'North angle')}"></label>`
    + fld(L('Kuzey açısı (°)', 'North angle (°)'), 'site', 'north', s.north, { min: 0, max: 360, step: 1 });
  if (s.has) h += fld(L('Yaz saati', 'Daylight saving'), 'site', 'dst', s.dst, { sel: Object.fromEntries(Object.entries(SITE_DST).map(([k, v]) => [k, L(v[0], v[1])])) });
  if (P.site) h += `<div class="row"><button class="btn sm" data-act="siteclear">↺ ${L('Konumu ve kuzeyi kaldır', 'Clear location and north')}</button></div>`;
  return h + `<p class="muted" style="margin:0 0 6px">${L('Kuzey oku planda ve çıktılarda görünür; 3B güneş ve gölgeler aynı yönü kullanır (🎨 Render stüdyosu: tarih ve saat).', 'The north arrow shows on the plan and in exports; the 3D sun and shadows use the same direction (🎨 Render studio: date and time).')}</p>`;
}
// konum değişince: 3B açıksa ve güneş saatle kurulmuşsa yeniden hesaplanır
function siteChanged() { northHud(); if (ui.view3d && T3 && ui.studio && ui.studio.hour != null) studioSunFromTime(true); }

/* ---------- Yakalama (snap) ---------- */
function snapToGrid(p) {
  const gt = P.gridType || 'square', g = P.grid;
  if (gt === 'none') return { x: p.x, y: p.y };
  if (gt === 'triangle') {
    const h = g * Math.sqrt(3) / 2, r0 = Math.round(p.y / h);
    let best = null, bd = Infinity;
    for (let dr = -1; dr <= 1; dr++) {
      const row = r0 + dr, y = row * h, off = (row & 1) ? g / 2 : 0;
      const x = Math.round((p.x - off) / g) * g + off;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }; }
    }
    return best;
  }
  return { x: rnd(p.x, g), y: rnd(p.y, g) };
}
// Kat izdüşümü (issue #26): seçilen referans kat (varsayılan bir alt kat); kapalıysa / tek katta null
// Açık boşluktan görünen alt kat (2B): merdiven / rampa / kolon ve duvarlar, boşluğun kutusuna değenler. Çukur, çatı açıklığı ve
// içine döşeme / cam oda konmuş (doldurulmuş) boşlukta null (eski yarı saydam görünüm); en alt katta '' (boş, opak).
function voidBelow(f, v) {
  if (!v.pts || v.pts.length < 3 || v.type === 'roof' || +v.dep > 0) return null;
  if ((f.slabs || []).some(s => s.pts && s.pts.length > 2 && polyInPoly(s.pts, v.pts)) || f.rooms.some(r => r.pts && r.pts.length > 2 && finishKind(r.floor) === 'glass' && polyInPoly(r.pts, v.pts))) return null;
  const i = P.floors.findIndex(x => x.id === f.id); if (i <= 0) return '';
  const uf = visFloor(P.floors[i - 1], ui.exporting), vb = bboxOf('void', v);
  const hits = b => b && b.x1 >= vb.x0 && b.x0 <= vb.x1 && b.y1 >= vb.y0 && b.y0 <= vb.y1;
  return uf.walls.filter(w => hits(bboxOf('wall', w))).map(w => wallSvg(w, false, uf)).join('') + uf.furn.filter(o => isStructFurn(o) && hits(bboxOf('furn', o))).map(o => furnSvg(o, false)).join('');
}
function underlayFloor() {
  if (!layersVis.underlay || !P || P.floors.length < 2) return null;
  const f = underlay.floor !== 'prev' && P.floors.find(x => x.id === underlay.floor);
  if (f && f !== F()) return visFloor(f); // kendisi seçiliyse (başka katta seçilmiş) bir alt kata dön
  return fi > 0 ? visFloor(P.floors[fi - 1]) : null;
}
const isStructFurn = o => o.k === 'stairs' || o.k === 'ramp' || o.type === 'column' || o.type === 'colSq' || o.type === 'beam';
// İzdüşüm: duvarlar (köşe dolgularıyla), döşeme/balkon sınırları, boşluklar, kolon ve merdivenler — silik, tıklanmaz
function underlaySvg() {
  const uf = underlayFloor(); if (!uf) return '';
  const C = pal(), sw = Math.max(1.5, 1.5 / view.z);
  let s = (uf.slabs || []).filter(o => o.pts && o.pts.length > 2).map(o => `<polygon points="${o.pts.map(p => p.x + ',' + p.y).join(' ')}" fill="none" stroke="${C.text}" stroke-width="${sw * 1.5}" stroke-dasharray="${8 / view.z} ${4 / view.z}"/>`).join('');
  s += jointsSvg(uf) + uf.walls.map(w => wallSvg(w, false, uf)).join('') + wallHollowSvg(uf);
  s += (uf.voids || []).map(v => voidSvg(v, false)).join('');
  s += uf.furn.filter(isStructFurn).map(o => furnSvg(o, false)).join('');
  return `<g opacity="${underlay.op}" pointer-events="none" data-underlay="${uf.id}">${s}</g>`;
}
// İzdüşüm yakalama noktaları: duvar uçları, döşeme/boşluk köşeleri, kolon/merdiven merkez ve köşeleri
function underlayPts() {
  const uf = underlayFloor(), out = []; if (!uf) return out;
  for (const w of uf.walls) out.push(w.a, w.b);
  for (const arr of ['slabs', 'voids']) for (const o of uf[arr] || []) out.push(...o.pts);
  for (const o of uf.furn) if (isStructFurn(o)) out.push({ x: o.x, y: o.y }, ...furnCorners(o));
  return out;
}
// Orta nokta yakalama (issue #25): duvar ve ölçü çizgisi orta noktaları; sürüklenen (ignore) nesneninki atlanır
function snapMids(f, ignore) {
  const out = [];
  for (const arr of ['walls', 'dims']) for (const o of f[arr] || []) {
    if (o.hidden || (ignore && (ignore.has(o.id) || ignore.has(o.a) || ignore.has(o.b)))) continue;
    const A = arr === 'walls' && wallArc(o); // eğri duvar: yayın tepe noktası (#202)
    if (A) { const m = arcAt(A, A.len / 2); out.push({ x: m.x, y: m.y }); } else out.push({ x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 });
  }
  return out;
}
// Merkez yakalama (issue #25): oda/döşeme/boşluk ağırlık merkezi + grupların ortak kutu merkezi
function snapCenters(f, ignore) {
  const out = [], bbs = new Map();
  for (const arr of ['rooms', 'slabs', 'voids']) for (const o of f[arr] || []) {
    if (o.hidden || !o.pts || o.pts.length < 3 || (ignore && o.pts.some(q => ignore.has(q)))) continue;
    const c = polyCentroid(o.pts); out.push({ x: c.x, y: c.y });
  }
  for (const k in KINDS) for (const o of f[k] || []) {
    if (o.hidden || !o.grp) continue;
    if (ignore && ignore.has(o.id)) { bbs.set(o.grp, null); continue; } // sürüklenen üyenin grubu kayar — atla
    const b = bboxOf(KINDS[k], o), g = bbs.get(o.grp);
    if (!b || g === null) continue;
    bbs.set(o.grp, g ? { x0: Math.min(g.x0, b.x0), y0: Math.min(g.y0, b.y0), x1: Math.max(g.x1, b.x1), y1: Math.max(g.y1, b.y1) } : { ...b });
  }
  for (const b of bbs.values()) if (b) out.push({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
  return out;
}
// p'ye r içindeki en yakın merkez (mobilya yerleştirme / taşıma için)
function nearCenter(p, r) {
  let best = null, bd = r;
  for (const q of snapCenters(F())) { const d = dist(p, q); if (d < bd) { bd = d; best = q; } }
  return best;
}
// Nokta takibi (issue #16) için referans noktaları: duvar uçları, oda köşeleri, çizilmekte olan oda köşeleri
function trackRefs(ignore, from) {
  const f = F(), out = [], skip = q => (ignore && ignore.has(q)) || (from && dist(q, from) < 0.5);
  for (const w of f.walls) { if (w.hidden || (ignore && ignore.has(w.id))) continue; for (const q of [w.a, w.b]) if (!skip(q)) out.push(q); }
  for (const arr of ['rooms', 'slabs', 'voids', 'drafts']) for (const rm of f[arr] || []) { if (rm.hidden || (ignore && ignore.has(rm.id))) continue; for (const q of rm.pts) if (!skip(q)) out.push(q); }
  if (ui.polyPts) for (const q of ui.polyPts) if (!skip(q)) out.push(q);
  for (const q of underlayPts()) if (!skip(q)) out.push(q);
  return out;
}
// aks kesişimleri + uçları (duvar ucu yakalama için)
function axisSnapPts(f) {
  const ax = (f.axes || []).filter(x => !x.hidden && x.a && x.b && dist(x.a, x.b) >= 1), out = [];
  for (const x of ax) out.push(x.a, x.b);
  for (let i = 0; i < ax.length; i++) for (let j = i + 1; j < ax.length; j++) {
    const p = ax[i], q = ax[j], d1x = p.b.x - p.a.x, d1y = p.b.y - p.a.y, d2x = q.b.x - q.a.x, d2y = q.b.y - q.a.y, den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((q.a.x - p.a.x) * d2y - (q.a.y - p.a.y) * d2x) / den, u = ((q.a.x - p.a.x) * d1y - (q.a.y - p.a.y) * d1x) / den;
    if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) out.push({ x: Math.round((p.a.x + d1x * t) * 100) / 100, y: Math.round((p.a.y + d1y * t) * 100) / 100 });
  }
  return out;
}
function snapRay(from, ca, sa, l, refs, tol, g, gt, rf) { // rf: yuvarlama çarpanı (10 = 0,1 cm; 100 = 0,01 cm)
  let L = gt === 'none' ? l : Math.max(g, rnd(l, g)), guides = [], bt = null, bdt = tol;
  // açı ışını üzerinde bir referansın dikey/yatay hizasına denk gelen uzunluk varsa ona kilitlen
  for (const o of refs) {
    if (Math.abs(ca) > 0.01) { const t = (o.x - from.x) / ca; if (t > 1 && Math.abs(t - l) < bdt) { bdt = Math.abs(t - l); bt = { t, o, axis: 'x' }; } }
    if (Math.abs(sa) > 0.01) { const t = (o.y - from.y) / sa; if (t > 1 && Math.abs(t - l) < bdt) { bdt = Math.abs(t - l); bt = { t, o, axis: 'y' }; } }
  }
  if (bt) { L = bt.t; guides = [{ from: bt.o, axis: bt.axis }]; }
  const q = { x: from.x + ca * L, y: from.y + sa * L };
  if (Math.abs(ca) < 1e-6) q.x = from.x; if (Math.abs(sa) < 1e-6) q.y = from.y;
  if (bt) q[bt.axis] = bt.o[bt.axis];
  else { q.x = Math.round(q.x * rf) / rf; q.y = Math.round(q.y * rf) / rf; }
  return { x: q.x, y: q.y, hit: null, guides };
}
// Açı kilidi kapalıyken çizim yönünü yakındaki düz duvarlara dik / paralel hizala (kaba ızgara duvarı eğmesin)
function snapWallGuide(f, from, rx, ry, ignore) {
  const cos3 = Math.cos(3 * Math.PI / 180);
  const near = snapWallGuide._near || (snapWallGuide._near = []);
  near.length = 0;
  let best = null, maxIdx = -1;
  const pick = (id, ux, uy, kind, touch, err, d) => {
    // önce duvara değen, sonra daha küçük sapma; eşit sapmada dik paralelden, sonra yakın uzaktan önce
    if (!best || (touch !== best.touch ? touch : Math.abs(err - best.err) > 1e-7 ? err < best.err : kind !== best.kind ? kind === 'perp' : d < best.d))
      best = { id, ux, uy, kind, touch, err, d };
  };
  const testWall = (w, ux, uy, touch, d) => {
    const dn = rx * -uy + ry * ux;
    if (Math.abs(dn) >= cos3) { const sg = dn >= 0 ? 1 : -1; pick(w.id, sg * -uy, sg * ux, 'perp', touch, 1 - Math.abs(dn), d); }
    const dp = rx * ux + ry * uy;
    if (Math.abs(dp) >= cos3) { const sg = dp >= 0 ? 1 : -1; pick(w.id, sg * ux, sg * uy, 'par', touch, 1 - Math.abs(dp), d); }
  };
  for (const w of f.walls || []) {
    if (w.hidden || (ignore && ignore.has(w.id)) || (w.bulge && Math.abs(+w.bulge) >= 0.5)) continue;
    const wx = w.b.x - w.a.x, wy = w.b.y - w.a.y, wl = Math.hypot(wx, wy);
    if (wl < 1) continue;
    const ux = wx / wl, uy = wy / wl;
    if (dist(w.a, from) <= 1 || dist(w.b, from) <= 1) { testWall(w, ux, uy, true, 0); continue; }
    const t = Math.max(0, Math.min(1, ((from.x - w.a.x) * wx + (from.y - w.a.y) * wy) / (wl * wl)));
    const d = Math.hypot(from.x - (w.a.x + wx * t), from.y - (w.a.y + wy * t));
    if (d > 800) continue;
    if (near.length < 12) {
      near.push({ w, ux, uy, d });
      if (maxIdx < 0 || d > near[maxIdx].d) maxIdx = near.length - 1;
    } else if (d < near[maxIdx].d) {
      near[maxIdx] = { w, ux, uy, d };
      maxIdx = 0;
      for (let i = 1; i < near.length; i++) if (near[i].d > near[maxIdx].d) maxIdx = i;
    }
  }
  if (!(best && best.touch)) for (let i = 0; i < near.length; i++) { const n = near[i]; testWall(n.w, n.ux, n.uy, false, n.d); }
  return best;
}
function snapPt(p, from, e, ignore) {
  if (!ui.snap || (e && e.shiftKey)) return { x: p.x, y: p.y, hit: null };
  const r = 14 / view.z, tol = 10 / view.z, f = F(); let best = null, bd = r;
  // ignore: duvar kimlikleri (string) ve/veya atlanacak nokta nesneleri; duvar kimliği varsa oda köşeleri uç yakalamaya girmez (eski davranış)
  const skipRooms = ignore && [...ignore].some(v => typeof v === 'string');
  for (const w of f.walls) {
    if (w.hidden || (ignore && ignore.has(w.id))) continue;
    for (const q of [w.a, w.b]) { const d = dist(p, q); if (d < bd) { bd = d; best = q; } }
  }
  for (const q of axisSnapPts(f)) { if (ignore && ignore.has(q)) continue; const d = dist(p, q); if (d < bd) { bd = d; best = q; } } // aks kesişimi / ucu
  if (!skipRooms) for (const arr of ['rooms', 'slabs', 'voids', 'drafts']) for (const rm of f[arr] || []) { if (rm.hidden) continue; for (const q of rm.pts) { if (ignore && ignore.has(q)) continue; const d = dist(p, q); if (d < bd) { bd = d; best = q; } } }
  if (best) return { x: best.x, y: best.y, hit: 'end' };
  // alt kat izdüşümü (#26), orta nokta ve merkez (#25): uç noktadan sonra, aynı yarıçapta en yakını
  let hit = null;
  for (const [kind, list] of [['under', underlayPts()], ['mid', snapMids(f, ignore)], ['center', snapCenters(f, ignore)]])
    for (const q of list) { const d = dist(p, q); if (d < bd) { bd = d; best = q; hit = kind; } }
  if (best) return { x: best.x, y: best.y, hit };
  const g = P.grid, gt = P.gridType || 'square', refs = trackRefs(ignore, from);
  if (from && ui.angle) {
    const dx = p.x - from.x, dy = p.y - from.y, l = Math.hypot(dx, dy);
    if (l < 1) return { x: from.x, y: from.y, hit: null };
    const step = gt === 'triangle' ? Math.PI / 6 : Math.PI / 12;
    // açı kilidinde de: eğik (adımın katı olmayan) bir duvara dik / paralel yön 15° adımının önüne geçer;
    // dik plandaki yönler zaten adımın katı, orada kılavuz işareti çıkmaz (gürültü olmasın)
    const m = snapWallGuide(f, from, dx / l, dy / l, ignore);
    if (m) {
      const k = Math.atan2(m.uy, m.ux) / step;
      if (Math.abs(k - Math.round(k)) > 1e-3) { const res = snapRay(from, m.ux, m.uy, l, refs, tol, g, gt, 100); res.guide2 = { kind: m.kind, ref: m.id, at: from }; return res; }
    }
    const a = Math.round(Math.atan2(dy, dx) / step) * step;
    return snapRay(from, Math.cos(a), Math.sin(a), l, refs, tol, g, gt, 10);
  }
  if (from) {
    const dx = p.x - from.x, dy = p.y - from.y, l = Math.hypot(dx, dy);
    if (l >= 1) {
      const m = snapWallGuide(f, from, dx / l, dy / l, ignore);
      if (m) {
        const res = snapRay(from, m.ux, m.uy, l, refs, tol, g, gt, 100);
        res.guide2 = { kind: m.kind, ref: m.id, at: from };
        return res;
      }
    }
  }
  // serbest / ızgara: x ve y ayrı ayrı en yakın referans hizasına kilitlenir (ikisi birden = iki köşenin kesişimi)
  const q = snapToGrid(p), guides = [];
  let bx = null, by = null, dxb = tol, dyb = tol;
  for (const o of refs) {
    const ddx = Math.abs(p.x - o.x), ddy = Math.abs(p.y - o.y);
    if (ddx < dxb || (bx && ddx === dxb && Math.abs(p.y - o.y) < Math.abs(p.y - bx.y))) { dxb = ddx; bx = o; }
    if (ddy < dyb || (by && ddy === dyb && Math.abs(p.x - o.x) < Math.abs(p.x - by.x))) { dyb = ddy; by = o; }
  }
  if (bx) { q.x = bx.x; guides.push({ from: bx, axis: 'x' }); }
  if (by) { q.y = by.y; guides.push({ from: by, axis: 'y' }); }
  return { ...q, hit: null, guides };
}
// Taşıma sırasında başlangıç X/Y eksenlerine, yapısal akslara ve hizalama kılavuzlarına tutunma (#242)
function snapMoveDelta(anchor, rawDx, rawDy, e, ignore) {
  const rawX = anchor.x + rawDx, rawY = anchor.y + rawDy;
  if (!ui.snap || (e && e.shiftKey)) return { dx: rawDx, dy: rawDy, x: rawX, y: rawY, guides: [] };
  const tol = 10 / view.z, f = F(), guides = [];
  let x = rawX, y = rawY, lockX = false, lockY = false, origLockX = false, origLockY = false;
  const ax0 = Math.abs(rawDx), ay0 = Math.abs(rawDy);
  if (ax0 <= tol && ay0 > ax0) { x = anchor.x; lockX = true; origLockX = true; }
  else if (ay0 <= tol && ax0 >= ay0 && ax0 > 0) { y = anchor.y; lockY = true; origLockY = true; }
  // Yapısal akslar (dikey / yatay / eğik): hareket eden aksın kendisi hariç
  const axes = (f && f.axes || []).filter(a => !a.hidden && a.a && a.b && dist(a.a, a.b) >= 1 && !(ignore && ignore.has(a.id)));
  let bestVx = null, bestVd = tol, bestHy = null, bestHd = tol, bestDg = null, bestDd = tol;
  for (const a of axes) {
    const L = dist(a.a, a.b), ux = (a.b.x - a.a.x) / L, uy = (a.b.y - a.a.y) / L;
    if (Math.abs(ux) < 1e-4) {
      if (!lockX) { const d = Math.abs(rawX - a.a.x); if (d <= bestVd) { bestVd = d; bestVx = a; } }
    } else if (Math.abs(uy) < 1e-4) {
      if (!lockY) { const d = Math.abs(rawY - a.a.y); if (d <= bestHd) { bestHd = d; bestHy = a; } }
    } else {
      if (!lockX && !lockY) {
        const t = (rawX - a.a.x) * ux + (rawY - a.a.y) * uy, qx = a.a.x + ux * t, qy = a.a.y + uy * t, d = Math.hypot(rawX - qx, rawY - qy);
        if (d <= bestDd) { bestDd = d; bestDg = { a, x: Math.round(qx * 100) / 100, y: Math.round(qy * 100) / 100, both: true }; }
      } else if (lockX && !lockY) {
        const iy = a.a.y + uy * ((x - a.a.x) / ux), d = Math.abs(rawY - iy);
        if (d <= bestDd) { bestDd = d; bestDg = { a, y: Math.round(iy * 100) / 100 }; }
      } else if (lockY && !lockX) {
        const ix = a.a.x + ux * ((y - a.a.y) / uy), d = Math.abs(rawX - ix);
        if (d <= bestDd) { bestDd = d; bestDg = { a, x: Math.round(ix * 100) / 100 }; }
      }
    }
  }
  if (bestVx) { x = bestVx.a.x; lockX = true; guides.push({ from: bestVx.a, to: bestVx.b, axis: 'x', kind: 'axis' }); }
  if (bestHy) { y = bestHy.a.y; lockY = true; guides.push({ from: bestHy.a, to: bestHy.b, axis: 'y', kind: 'axis' }); }
  if (bestDg && (!bestVx && !bestHy || (bestDg.x != null && !lockX) || (bestDg.y != null && !lockY))) {
    if (bestDg.both && !lockX && !lockY) { x = bestDg.x; y = bestDg.y; lockX = lockY = true; }
    else if (bestDg.x != null && !lockX) { x = bestDg.x; lockX = true; }
    else if (bestDg.y != null && !lockY) { y = bestDg.y; lockY = true; }
    guides.push({ from: bestDg.a.a, to: bestDg.a.b, axis: 'diag', kind: 'axis' });
  }
  // Diğer nesnelerin köşeleriyle hizalama takibi (henüz kilitlenmemiş eksenlerde)
  if (!lockX || !lockY) {
    const refs = trackRefs(ignore, null);
    let bx = null, by = null, dxb = tol, dyb = tol;
    for (const o of refs) {
      if (!lockX) { const ddx = Math.abs(rawX - o.x); if (ddx < dxb || (bx && ddx === dxb && Math.abs(rawY - o.y) < Math.abs(rawY - bx.y))) { dxb = ddx; bx = o; } }
      if (!lockY) { const ddy = Math.abs(rawY - o.y); if (ddy < dyb || (by && ddy === dyb && Math.abs(rawX - o.x) < Math.abs(rawX - by.x))) { dyb = ddy; by = o; } }
    }
    if (bx) { x = bx.x; lockX = true; guides.push({ from: bx, axis: 'x', kind: 'track' }); }
    if (by) { y = by.y; lockY = true; guides.push({ from: by, axis: 'y', kind: 'track' }); }
  }
  if (!lockX || !lockY) {
    const sp = snapToGrid({ x: lockX ? x : rawX, y: lockY ? y : rawY });
    if (!lockX) x = sp.x;
    if (!lockY) y = sp.y;
  }
  if (origLockX && Math.abs(y - anchor.y) > 0.5) guides.unshift({ from: { x: anchor.x, y: anchor.y }, to: { x, y }, axis: 'x', kind: 'orig' });
  if (origLockY && Math.abs(x - anchor.x) > 0.5) guides.unshift({ from: { x: anchor.x, y: anchor.y }, to: { x, y }, axis: 'y', kind: 'orig' });
  return { dx: x - anchor.x, dy: y - anchor.y, x, y, guides };
}
function wallNear(p, maxD = 40, ok = null) {
  let best = null;
  for (const w of F().walls) {
    if (w.hidden || (ok && !ok(w))) continue;
    const A = wallArc(w); // #202: eğri duvarda izdüşüm yay üstünde, t yay boyunun oranı, u teğet
    if (A) { const ap = arcProject(A, p), an = ap.ang * Math.PI / 180; if (ap.dist < maxD && (!best || ap.dist < best.pr.d)) best = { w, pr: { t: ap.t, q: ap.q, d: ap.dist }, u: { x: Math.cos(an), y: Math.sin(an) } }; continue; }
    const pr = segProj(p, w.a, w.b); if (pr.d < maxD && (!best || pr.d < best.pr.d)) best = { w, pr };
  }
  return best;
}
function magnet(f) {
  if (!ui.snap || f.k === 'roof' || f.mount === 'ceil') return; // çatı duvara yapışıp dönmez (#115); tavan armatürü de (oda ortasına yerleşir)
  let best = null;
  for (const w of F().walls) {
    if (w.hidden) continue;
    const pr = segProj({ x: f.x, y: f.y }, w.a, w.b), lim = w.t / 2 + f.d / 2 + 18;
    if (pr.d < lim && (!best || pr.d < best.pr.d)) best = { w, pr };
  }
  if (!best) return;
  const { w, pr } = best; let nx = f.x - pr.q.x, ny = f.y - pr.q.y; const l = Math.hypot(nx, ny);
  if (l < 1e-6) { nx = -Math.sin(wAng(w)); ny = Math.cos(wAng(w)); } else { nx /= l; ny /= l; }
  f.rot = (Math.round(Math.atan2(-nx, ny) * 180 / Math.PI) + 360) % 360;
  f.x = pr.q.x + nx * (w.t / 2 + f.d / 2); f.y = pr.q.y + ny * (w.t / 2 + f.d / 2);
}

/* ---------- Merdiven hizalama: kapıya, iki duvar arasındaki boşluğa; üst katta merdiven boşluğu ----------
   Merdiven yerleştirilirken / tek başına taşınırken magnet() yerine stairSnap() çalışır:
   1) bir kapının (ya da kemerin) yakınında: merdiven kapının ortasına hizalanır, kapıdan uzaklaşarak çıkar; kapı o yana
      açılıyorsa önünde kanat kadar sahanlık bırakılır;
   2) iki paralel duvarın arasında (koridor / merdiven kovası): duvarlar boyunca çıkar, ucu kesen duvara yaslanır;
   genişlik ui.stairW: 'fit' = boşluğa / kapıya eşit, 'free' = merdivenin kendi genişliği (boşlukta yakın duvara yaslanır).
   Yön: rev = ters (yerleştirirken R), prefRot = taşırken merdivenin eski yönüne en yakın yön korunur. */
const STAIR_TREAD = 28, STAIR_GAP_MIN = 60, STAIR_GAP_MAX = 400;
function stairWidthMode() {
  if (!ui.stairW) { let v = null; try { v = localStorage.getItem('fp_stairw'); } catch (e) { } ui.stairW = v === 'free' ? 'free' : 'fit'; }
  return ui.stairW;
}
function setStairWidthMode(v) { ui.stairW = v === 'free' ? 'free' : 'fit'; try { localStorage.setItem('fp_stairw', ui.stairW); } catch (e) { } }
// çıkış yönü (birim, plan) → rot: yerel −y dünyada (sin r, −cos r)
const stairRotOf = (ux, uy) => (Math.round(Math.atan2(ux, -uy) * 180 / Math.PI) + 360) % 360;
function stairDirPick(ux, uy, rev, prefRot) {
  let r = stairRotOf(ux, uy);
  if (prefRot != null) { const d = Math.abs(((r - prefRot) % 360 + 540) % 360 - 180); if (d > 90) r = (r + 180) % 360; }
  else if (rev) r = (r + 180) % 360;
  return r;
}
// yeni kütüphane merdiveni: kat arası yükseklik (üst kata ulaşır), rahat basamak (≈ 28 cm) için uzunluk
function stairDefaults(o, H = curFloorPitch()) {
  o.h = H; o.stepN = Math.round(H / 17.5);
  if (!STAIR_TYPES[o.stairType] || o.stairType === 'straight') o.d = Math.round(o.stepN * STAIR_TREAD / 10) * 10;
  return o;
}
/** Merdiveni p'ye göre hizalar (o'yu değiştirir); hizalandıysa 'door' | 'gap', yoksa null. */
function stairSnap(o, p, opt = {}, f = F()) {
  const fit = (opt.mode || stairWidthMode()) === 'fit', wid = id => f.walls.find(w => w.id === id);
  // 1) kapı
  let best = null;
  for (const op of f.ops || []) {
    if (!isDoorOp(op) && op.type !== 'arch') continue;
    const w = wid(op.wall); if (!w) continue;
    const L = wLen(w); if (L < 1) continue;
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy, ny = ux, q = { x: w.a.x + ux * op.d, y: w.a.y + uy * op.d };
    const al = (p.x - q.x) * ux + (p.y - q.y) * uy, ac = (p.x - q.x) * nx + (p.y - q.y) * ny;
    const dd = Math.hypot(al, ac);
    if (Math.abs(al) > op.w / 2 + 30 || Math.abs(ac) < w.t / 2 || dd > Math.max(160, op.w + 60) || (best && dd >= best.dd)) continue;
    best = { dd, op, w, ux, uy, nx, ny, q, s: ac >= 0 ? 1 : -1 };
  }
  if (best) {
    const { op, w, nx, ny, q, s } = best, swing = (op.type === 'door' || op.type === 'double') && (op.side || 1) === s;
    const clr = swing ? (op.type === 'double' ? op.w / 2 : op.w) : 0;
    if (fit) o.w = Math.max(STAIR_GAP_MIN, Math.round(op.w));
    const off = w.t / 2 + clr + o.d / 2;
    o.x = q.x + nx * s * off; o.y = q.y + ny * s * off;
    o.rot = stairDirPick(nx * s, ny * s, opt.rev, opt.prefRot); // kapıdan uzaklaşarak çıkar (ters: kapıya iner)
    return 'door';
  }
  // 2) iki paralel duvar arası
  const near = [];
  for (const w of f.walls) {
    if (isLowWall(w)) continue;
    const L = wLen(w); if (L < 1) continue;
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, t = (p.x - w.a.x) * ux + (p.y - w.a.y) * uy;
    if (t < 0 || t > L) continue;
    const sd = (p.x - w.a.x) * -uy + (p.y - w.a.y) * ux;
    if (Math.abs(sd) < STAIR_GAP_MAX + w.t) near.push({ w, ux, uy, sd });
  }
  let gap = null;
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
    const A = near[i], B = near[j];
    if (Math.abs(A.ux * B.uy - A.uy * B.ux) > 0.05) continue;                // paralel değil
    const sB = (p.x - B.w.a.x) * -A.uy + (p.y - B.w.a.y) * A.ux;              // B'ye işaretli uzaklık, A'nın normaliyle
    if (Math.sign(A.sd) === Math.sign(sB) || !A.sd || !sB) continue;          // p ikisinin arasında değil
    const clear = Math.abs(A.sd - sB) - A.w.t / 2 - B.w.t / 2;
    if (clear < STAIR_GAP_MIN || clear > STAIR_GAP_MAX || (gap && clear >= gap.clear)) continue;
    gap = { A, B, sA: A.sd, sB, clear };
  }
  if (!gap) return null;
  const { A, B, sA, sB, clear } = gap, ux = A.ux, uy = A.uy, nx = -uy, ny = ux;
  // yerel çerçeve: p'nin A çizgisi üzerindeki izdüşümü kökü; çapraz eksen A'nın normali
  const o0 = { x: p.x - nx * sA, y: p.y - ny * sA };                          // p'nin A eksenindeki izdüşümü
  const fA = Math.sign(sA) * A.w.t / 2, fB = (sA - sB) + Math.sign(sB) * B.w.t / 2; // iç yüzlerin çapraz konumu (A ekseninden; B ekseni sA − sB'de)
  const lo = Math.min(fA, fB), hi = Math.max(fA, fB);
  if (fit) o.w = Math.round(clear);
  let cc;
  if (o.w >= clear - 0.5) cc = (lo + hi) / 2;
  else { const pc = sA; cc = Math.abs(pc - lo) <= Math.abs(pc - hi) ? lo + o.w / 2 : hi - o.w / 2; } // serbest: imlece yakın duvara yaslan
  // boyuna: imleç (ızgaraya), sonra boşluğu kesen duvarın iç yüzüne yaslan / içine girme
  let al = 0;
  if (ui.snap && P.grid > 0) { const tA = (o0.x - A.w.a.x) * ux + (o0.y - A.w.a.y) * uy; al = rnd(tA, P.grid) - tA; } // boyuna ızgara
  const half = o.d / 2;
  for (const w of f.walls) {
    if (w === A.w || w === B.w || isLowWall(w)) continue;
    const L = wLen(w); if (L < 1) continue;
    const wx = (w.b.x - w.a.x) / L, wy = (w.b.y - w.a.y) / L, den = ux * wy - uy * wx;
    if (Math.abs(den) < 0.5) continue;                                         // eksene dik sayılmaz
    const ax = o0.x + nx * cc, ay = o0.y + ny * cc;                            // merdiven ekseni üzerinde bir nokta
    const tAx = ((w.a.x - ax) * wy - (w.a.y - ay) * wx) / den;                 // eksenin duvar çizgisini kestiği yer (boyuna)
    const tW = ((w.a.x - ax) * uy - (w.a.y - ay) * ux) / den;                  // duvar üzerindeki yeri
    if (tW < -w.t || tW > L + w.t) continue;
    const ht = w.t / 2 / Math.abs(den);
    if (tAx > al && al + half > tAx - ht - 40) al = tAx - ht - half;
    else if (tAx < al && al - half < tAx + ht + 40) al = tAx + ht + half;
  }
  o.x = o0.x + nx * cc + ux * al; o.y = o0.y + ny * cc + uy * al;
  o.rot = stairDirPick(ux, uy, opt.rev, opt.prefRot);
  return 'gap';
}
// merdiven boşluğu (#stair): alt kattaki merdivenin üstünde, bir üst katta merdivenle bağlı döşeme boşluğu (void.stair = merdiven id)
const stairVoidPts = o => furnCorners(o).map(q => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
function stairFitH(o, pitch) { return Math.max(35, Math.round(pitch - furnElev(o))); } // Kat yüksekliğine uydur: başlangıç kotu (+/−) düşülür, üst kata yine tam varır (#137)
function stairReachesUp(o, f) { const i = P.floors.indexOf(f); return furnElev(o) + (+o.h || 0) >= (i < 0 ? floorH(f) + 20 : floorPitch(i)) - 5; }
function stairVoidOf(o, i = fi) { const up = P.floors[i + 1]; return up && (up.voids || []).find(v => v.stair === o.id) || null; }
function linkStairVoid(o, i = fi) {
  const up = P.floors[i + 1]; if (!up) return null;
  let v = stairVoidOf(o, i);
  if (!v) { v = mkVoid(stairVoidPts(o), 'stair', L('Merdiven boşluğu', 'Stairwell')); v.stair = o.id; (up.voids = up.voids || []).push(v); }
  else v.pts = stairVoidPts(o);
  return v;
}
// commit() öncesi (#120): tavana sabit eşyalar katın duvar yüksekliğini izler (kat yüksekliği / eşya yüksekliği değişince)
function syncCeilMounts() {
  for (const f of P.floors) for (const o of f.furn) if (o.mount === 'ceil') { const e = ceilElev(o, floorH(f)); if (o.elev !== e) o.elev = e; }
}
// commit() öncesi: bağlı boşluklar merdiveni izler; merdiven silindiyse / başka kata taşındıysa boşluk kalkar
function syncStairVoids() {
  for (let i = 1; i < P.floors.length; i++) {
    const up = P.floors[i]; if (!up.voids || !up.voids.some(v => v.stair)) continue;
    const dn = P.floors[i - 1];
    up.voids = up.voids.filter(v => {
      if (!v.stair) return true;
      const o = dn.furn.find(x => x.id === v.stair && x.k === 'stairs');
      if (!o) return !!findAnyFloor(v.stair); // merdiven silindiyse boşluk da kalkar; başka katta duruyorsa (kat kopyası) boşluk olduğu gibi kalır
      const pts = stairVoidPts(o);
      if (JSON.stringify(pts) !== JSON.stringify(v.pts)) v.pts = pts;
      return true;
    });
  }
}

/* ---------- Akordiyon duvar ----------
   w.acc = { a: link | null, b: link | null }; link = { w: duvar id, e: 'a' | 'b', x, y } (x / y = bağlı ucun son bilinen yeri).
   Bağlı uç hareket edince (oda döndürme, düzen değiştirme, sürükleme) akordiyonun ucu onu izler: duvar kalan boşlukta uzar / kısalır.
   Kullanıcı akordiyonun kendi ucunu taşırsa commit'te o uç yeniden bağlanır (başka duvar ucu yoksa serbest kalır). */
const ACC_TOL = 1;
function isAccWall(w) { return !!(w && w.acc); }
function accCandidate(f, w, p) {
  let best = null;
  for (const o of f.walls) {
    if (o === w) continue;
    for (const e of ['a', 'b']) {
      const d = dist(o[e], p); if (d > ACC_TOL) continue;
      const rank = (isAccWall(o) ? 10 : 0) + d; // önce normal duvarlar, sonra en yakın
      if (!best || rank < best.rank) best = { o, e, rank };
    }
  }
  return best ? { w: best.o.id, e: best.e, x: best.o[best.e].x, y: best.o[best.e].y } : null;
}
function accLink(f, w) { w.acc = { a: accCandidate(f, w, w.a), b: accCandidate(f, w, w.b) }; return w.acc; }
function setAccWall(f, w, on) { if (on) accLink(f, w); else delete w.acc; }
function accFitOps(f, w) {
  const L = wallLen(w);
  for (const op of f.ops) if (op.wall === w.id) op.d = clamp(op.d, Math.min(op.w / 2, L / 2), Math.max(L - op.w / 2, L / 2));
}
// relink = false: yalnızca bağlı uçları izle (çizim sırasında); true (commit): kullanıcının taşıdığı uç yeniden bağlanır
function syncAccWalls(f, relink = false) {
  if (!f || !f.walls.some(isAccWall)) return false;
  const same = (p, q) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01;
  let moved = false;
  for (let pass = 0; pass < 4; pass++) { // akordiyon akordiyona bağlıysa zincir birkaç turda oturur
    let ch = false;
    for (const w of f.walls) {
      if (!isAccWall(w)) continue;
      if (typeof w.acc !== 'object') w.acc = { a: null, b: null };
      let wch = false;
      for (const e of ['a', 'b']) {
        const l = w.acc[e], o = l && f.walls.find(x => x.id === l.w && x !== w);
        if (!o) { if (relink) w.acc[e] = accCandidate(f, w, w[e]); continue; }
        const q = o[l.e];
        if (!same(q, l)) { w[e] = { x: q.x, y: q.y }; l.x = q.x; l.y = q.y; wch = true; } // bağlı uç hareket etti: izle
        else if (relink && !same(w[e], q)) w.acc[e] = accCandidate(f, w, w[e]); // akordiyonun kendi ucu taşındı
      }
      if (wch) { accFitOps(f, w); ch = true; }
    }
    if (!ch) break; moved = true;
  }
  return moved;
}
function cleanAcc(w) {
  if (w.acc == null) return;
  if (typeof w.acc !== 'object') { w.acc = { a: null, b: null }; return; }
  const ok = l => l && typeof l.w === 'string' && (l.e === 'a' || l.e === 'b') && Number.isFinite(+l.x) && Number.isFinite(+l.y) ? { w: l.w, e: l.e, x: +l.x, y: +l.y } : null;
  const fill = w.acc.fill === 'fan' ? 'fan' : null;
  w.acc = { a: ok(w.acc.a), b: ok(w.acc.b) }; if (fill) w.acc.fill = fill;
}
/* Akordiyonun boşluğu dolduruşu: acc.fill yok = düz duvar (eski davranış), 'fan' = yelpaze. Yelpazenin merkezi, uçların bağlı olduğu
   iki duvarın doğrularının kesişimi (açılan köşe); akordiyon ucundan ucuna bu merkez çevresinde yay çizen, kıvrımlı (pilili) bir yaprak
   boşluğu kapatır. Merkez yoksa (bağlı duvar yok / paralel / uca çok yakın) yaprak düz çizgi boyunca pililenir. accFan tek okuyucudur. */
const ACC_FAN_T = 3; // yaprak kalınlığı (cm)
const accFanDepth = w => clamp((+w.t || 20) * 0.8, 6, 24); // pili derinliği
const isAccFan = w => !!(w && w.acc && w.acc.fill === 'fan');
function accFanCenter(f, w) {
  const at = l => l && f.walls.find(x => x.id === l.w && x !== w);
  const oa = at(w.acc.a), ob = at(w.acc.b); if (!oa || !ob) return null;
  const d1x = oa.b.x - oa.a.x, d1y = oa.b.y - oa.a.y, d2x = ob.b.x - ob.a.x, d2y = ob.b.y - ob.a.y, den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-6 * Math.hypot(d1x, d1y) * Math.hypot(d2x, d2y)) return null; // paralel
  const t = ((ob.a.x - oa.a.x) * d2y - (ob.a.y - oa.a.y) * d2x) / den, c = { x: oa.a.x + d1x * t, y: oa.a.y + d1y * t };
  const L = wLen(w), ra = dist(c, w.a), rb = dist(c, w.b);
  return ra < 10 || rb < 10 || Math.max(ra, rb) > 50 * Math.max(L, 1) ? null : c;
}
// { c (merkez ya da null), pts (pilili yaprak, a → b), folds (kıvrım noktaları, kaburgalar için) }
function accFan(f, w) {
  if (!isAccFan(w)) return null;
  const L = wLen(w); if (L < 1) return null;
  const c = accFanCenter(f, w), dep = accFanDepth(w), pts = [];
  if (!c) { for (const q of belZigzag(w.a, w.b, dep)) pts.push(q); return { c: null, pts, folds: pts.slice(1, -1) }; }
  const ta = Math.atan2(w.a.y - c.y, w.a.x - c.x), tb = Math.atan2(w.b.y - c.y, w.b.x - c.x), ra = dist(c, w.a), rb = dist(c, w.b);
  let d = tb - ta; while (d > Math.PI) d -= 2 * Math.PI; while (d <= -Math.PI) d += 2 * Math.PI; // kısa yay: iki duvarın arasındaki kama
  const arc = Math.abs(d) * (ra + rb) / 2, n = Math.max(4, 2 * Math.round(arc / BEL_PITCH / 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = ta + d * t, r = ra + (rb - ra) * t + (i === 0 || i === n ? 0 : (i % 2 ? 1 : -1) * dep / 2);
    pts.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  }
  return { c, pts, folds: pts.slice(1, -1) };
}
// yaprak çokgeni: pilili çizginin iki yanına ± kalınlık / 2 (köşe başına ortalama normal)
function accFanOutline(pts, th = ACC_FAN_T) {
  const n = pts.length, L = [], R = [];
  for (let i = 0; i < n; i++) {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n - 1, i + 1)], dx = q.x - p.x, dy = q.y - p.y, m = Math.hypot(dx, dy) || 1;
    const nx = -dy / m * th / 2, ny = dx / m * th / 2; L.push({ x: pts[i].x + nx, y: pts[i].y + ny }); R.push({ x: pts[i].x - nx, y: pts[i].y - ny });
  }
  return [...L, ...R.reverse()];
}
function accFanSvg(w, fan, live) {
  const C = pal(), sw = Math.max(2.5, ACC_FAN_T), col = C.outline ? C.wall : (w.color || C.wall); let s = '';
  if (fan.c) { // kaburgalar: merkezden her kıvrıma, soluk kesik çizgi (açılmış yelpaze)
    let d = ''; for (const q of fan.folds) d += `M${fan.c.x} ${fan.c.y}L${q.x} ${q.y}`;
    s += `<path d="${d}" fill="none" stroke="${C.sub}" stroke-opacity="0.3" stroke-width="${Math.max(0.8, 1 / view.z)}" stroke-dasharray="${5 / view.z} ${4 / view.z}" pointer-events="none"/>`;
  }
  const pd = 'M' + fan.pts.map(q => q.x + ' ' + q.y).join('L');
  s += `<path d="${pd}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linejoin="miter" stroke-miterlimit="8" pointer-events="none"/>`;
  if (live) s += `<path data-id="${w.id}" d="${pd}" fill="none" stroke="transparent" stroke-width="${Math.max(accFanDepth(w) + 6, 14 / view.z)}" pointer-events="stroke" style="cursor:pointer"/>`;
  return s;
}
function accFan3D(S, w, fan, y0, H, mat, det, lineMat, lt) {
  if (!(H > 0)) return;
  const col = w.color || (lt ? '#faf8f5' : '#e2e8f0'), shp = new THREE.Shape(accFanOutline(fan.pts).map(q => new THREE.Vector2(q.x, q.y)));
  const geo = new THREE.ExtrudeGeometry(shp, { depth: H, bevelEnabled: false }); geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, mat(col)); m.position.y = y0 + H; m.castShadow = m.receiveShadow = true; m.userData = { wallId: w.id }; S.add(m);
  if (det) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), lineMat));
}

/* ---------- Körük koridor ----------
   w.bel = { a: {x, y}, b: {x, y}, roof?: 0, floor?: 0 } = duvarın ilk konumu. Duvar başka yere gidince (sürükleme, oda / grup düzeni,
   menteşe konumu, döndürme) ilk konumla şimdiki konum arası otobüs körüğü gibi kapanır: ilk uçtan son uca körüklü yan yüzler
   (a → a, b → b; yerinde kalan uçta yan yok = yelpaze), üstte körüklü tavan ve altta zemin (floor: 0 = zeminsiz). İlk konum sabittir; 📍 ile yeniden alınır. */
const BEL_PITCH = 24, BEL_DEPTH = 8, BEL_T = 2, BEL_ROOF_T = 4, BEL_FLOOR_T = 4;
function isBelWall(w) { return !!(w && w.bel && w.bel.a && w.bel.b); }
/* Ara konumlar (yelpaze): ilk konumdan şimdiki konuma duvarın kendi hareketi. İki konum arası tek bir döndürme + ölçek
   (spiral benzerlik, merkez = hareketsiz nokta: menteşede pivot) adım adım uygulanır; dönmeyen harekette düz kaydırma.
   Böylece her kaburga duvarın bir ara konumudur: menteşede hepsi pivottan çıkan eşit boylu çizgiler, dış kenar yay,
   kıvrımlar eşit aralıklı. belPose(w)(t) → { a, b }, t = 0 ilk, 1 şimdiki. */
function belPose(w) {
  const A0 = w.bel.a, B0 = w.bel.b, A1 = w.a, B1 = w.b, lp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const lin = t => ({ a: lp(A0, A1, t), b: lp(B0, B1, t) });
  const ux = B0.x - A0.x, uy = B0.y - A0.y, vx = B1.x - A1.x, vy = B1.y - A1.y, uu = ux * ux + uy * uy;
  if (uu < 1 || vx * vx + vy * vy < 1) return lin;
  const kr = (vx * ux + vy * uy) / uu, ki = (vy * ux - vx * uy) / uu, ang = Math.atan2(ki, kr), mag = Math.hypot(kr, ki); // k = v / u
  if (Math.abs(ang) < 0.01 || Math.abs(ang) > Math.PI - 0.05) return lin; // dönme yok (kaydırma) ya da tam ters dönme (belirsiz)
  const mr = A1.x - (kr * A0.x - ki * A0.y), mi = A1.y - (kr * A0.y + ki * A0.x), dr = 1 - kr, di = -ki, dd = dr * dr + di * di;
  const c = { x: (mr * dr + mi * di) / dd, y: (mi * dr - mr * di) / dd }; // f(z) = k·z + m'in sabit noktası
  const at = (p, t) => { const sc = Math.pow(mag, t), co = Math.cos(ang * t) * sc, si = Math.sin(ang * t) * sc, x = p.x - c.x, y = p.y - c.y; return { x: c.x + co * x - si * y, y: c.y + si * x + co * y }; };
  return t => t <= 0 ? { a: { ...A0 }, b: { ...B0 } } : t >= 1 ? { a: { ...A1 }, b: { ...B1 } } : { a: at(A0, t), b: at(B0, t) };
}
// kaburgalar: n + 1 ara konum (ilk ve şimdiki dahil); n = en uzun uç yolunun BEL_PITCH aralıklı kıvrım sayısı
function belRibs(w) {
  const pose = belPose(w); let ta = 0, tb = 0, prev = pose(0);
  for (let i = 1; i <= 16; i++) { const q = pose(i / 16); ta += dist(prev.a, q.a); tb += dist(prev.b, q.b); prev = q; }
  const n = belFolds(Math.max(ta, tb)), out = [];
  for (let i = 0; i <= n; i++) out.push(pose(i / n));
  return out;
}
// yan körükler: ilk uçtan şimdiki uca, duvarın hareket yolu boyunca (1 cm'den az kıpırdayan uçta yok); path = kaburga uçları
function belSides(w) {
  if (!isBelWall(w)) return [];
  const out = []; let ribs = null;
  for (const e of ['a', 'b']) {
    const p = w.bel[e], q = w[e]; if (dist(p, q) < 1) continue;
    ribs = ribs || belRibs(w); out.push({ e, p, q, path: ribs.map(r => r[e]) });
  }
  return out;
}
// yolun zikzakı: kıvrım noktaları yola dik ± depth / 2, iki uç yolda (düz yolda belZigzag ile aynı)
function belPathZig(path, depth = BEL_DEPTH) {
  const n = path.length - 1;
  return path.map((p, i) => {
    if (i === 0 || i === n) return { x: p.x, y: p.y };
    const a = path[i - 1], b = path[i + 1], dx = b.x - a.x, dy = b.y - a.y, m = Math.hypot(dx, dy) || 1, o = (i % 2 ? 1 : -1) * depth / 2;
    return { x: p.x - dy / m * o, y: p.y + dx / m * o };
  });
}
function belFolds(L) { return Math.max(2, Math.round(L / BEL_PITCH)); }
// yan körüğün zikzak çizgisi (plan cm): p → q, kıvrımlar dik yönde ± depth / 2, iki uç eksende
function belZigzag(p, q, depth = BEL_DEPTH) {
  const L = dist(p, q) || 1, n = belFolds(L), ux = (q.x - p.x) / L, uy = (q.y - p.y) / L, out = [];
  for (let i = 0; i <= n; i++) { const t = L * i / n, o = i === 0 || i === n ? 0 : (i % 2 ? 1 : -1) * depth / 2; out.push({ x: p.x + ux * t - uy * o, y: p.y + uy * t + ux * o }); }
  return out;
}
function belSegsCross(a, b, c, d) {
  const cr = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
  return d1 * d2 < -1e-6 && d3 * d4 < -1e-6;
}
// tavan: ilk ve şimdiki konum arası dörtgen (çakışan köşe atılır → yelpazede üçgen); kendini keserse (duvar ters döndü) yok
function belRoofPts(w) { return isBelWall(w) && w.bel.roof !== 0 ? belAreaPts(w) : null; }
// zemin: tavanla aynı alan, duvarın tabanında (#154); floor: 0 = kapalı
function belFloorPts(w) { return isBelWall(w) && w.bel.floor !== 0 ? belAreaPts(w) : null; }
function belAreaPts(w) {
  if (!isBelWall(w) || !belSides(w).length) return null;
  if (belSegsCross(w.bel.a, w.a, w.bel.b, w.b) || belSegsCross(w.bel.a, w.bel.b, w.a, w.b)) return null;
  const ribs = belRibs(w), pts = [];
  for (const p of [...ribs.map(r => r.a), ...ribs.map(r => r.b).reverse()]) if (!pts.some(q => dist(p, q) < 1)) pts.push(p);
  for (let i = 0; pts.length > 3 && i < pts.length;) { // düz kenardaki ara noktalar atılır (kaydırmada dörtgen kalır)
    const p = pts[(i + pts.length - 1) % pts.length], q = pts[i], r = pts[(i + 1) % pts.length];
    if (Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) < 0.5 * dist(p, r)) pts.splice(i, 1); else i++;
  }
  return pts.length >= 3 && Math.abs(polyArea(pts)) >= 100 ? pts : null;
}
// tavandaki kıvrım çizgileri = ara konumlar (kaburgalar): her biri duvar boyunda, yelpazede pivottan çıkar
function belRoofFolds(w) { return belRibs(w).slice(1, -1).map(r => [r.a, r.b]); }
// açılırken ilk konum: duvarın başka bir düzendeki (oda / grup) pozu, yoksa başka bir menteşe konumu, yoksa şimdiki yeri
function belStart(f, w) {
  const diff = p => p && p.a && p.b && (dist(p.a, w.a) >= 1 || dist(p.b, w.b) >= 1);
  for (const r of [...(f.groups || []), ...f.rooms]) for (const v of r.vars || []) {
    const p = v.poses && v.poses[w.id]; if (diff(p)) return { a: { x: p.a.x, y: p.a.y }, b: { x: p.b.x, y: p.b.y } };
  }
  if (Array.isArray(w.angles) && w.angles.length > 1) for (const ang of w.angles) {
    const t = { ...w, a: { ...w.a }, b: { ...w.b } }; setWallDeg(t, ang); if (diff(t)) return { a: t.a, b: t.b };
  }
  return { a: { ...w.a }, b: { ...w.b } };
}
function setBelWall(f, w, on) { if (on) { if (!isBelWall(w)) w.bel = belStart(f, w); } else delete w.bel; }
function belReset(w) { const o = w.bel || {}; w.bel = { a: { ...w.a }, b: { ...w.b } }; if (o.roof === 0) w.bel.roof = 0; if (o.floor === 0) w.bel.floor = 0; if (o.mat) w.bel.mat = o.mat; if (o.col) w.bel.col = o.col; }
/* Körük malzemesi (#183): w.bel.mat (yoksa 'rubber' = eski koyu körük) + isteğe bağlı w.bel.col (renk). 'membrane' = yarı saydam
   membran: YALNIZCA yan körükler saydam, tavan ve zemin her zaman opak. belMat(w) tek okuyucu → { kind, col, custom }. */
const BEL_MATS = { rubber: ['Kauçuk (koyu körük)', 'Rubber (dark bellows)'], fabric: ['Branda / kumaş', 'Canvas / fabric'], metal: ['Metal', 'Metal'], membrane: ['Yarı saydam membran', 'Translucent membrane'] };
const BEL_MAT_COL = { fabric: '#c8b99c', metal: '#9ca3af', membrane: '#dbe7ef' }, BEL_MEM_OP = 0.42;
function belMat(w, lt) {
  const b = (w && w.bel) || {}, kind = BEL_MATS[b.mat] ? b.mat : 'rubber', custom = /^#[0-9a-f]{6}$/i.test(b.col || '');
  const col = custom ? b.col : kind === 'rubber' ? (w && w.color ? shade(w.color, -0.35) : (lt ? '#57534e' : '#3f3f46')) : BEL_MAT_COL[kind];
  return { kind, col, custom };
}
function cleanBel(w) {
  if (w.bel == null) return;
  const pt = p => p && Number.isFinite(+p.x) && Number.isFinite(+p.y) ? { x: +p.x, y: +p.y } : null;
  const a = pt(w.bel.a), b = pt(w.bel.b);
  if (!a || !b) { delete w.bel; return; }
  const roof = w.bel.roof === 0, floor = w.bel.floor === 0, mt = w.bel.mat, col = w.bel.col; w.bel = { a, b }; if (roof) w.bel.roof = 0; if (floor) w.bel.floor = 0;
  if (typeof mt === 'string' && BEL_MATS[mt] && mt !== 'rubber') w.bel.mat = mt;
  if (typeof col === 'string' && /^#[0-9a-f]{6}$/i.test(col)) w.bel.col = col.toLowerCase();
}
// 2B: tavan kesik çizgiyle (kesitin üstünde), yanlar zikzak; yana tıklamak duvarı seçer
function bellowsSvg(f, live) {
  const C = pal(); let s = '';
  for (const w of f.walls) {
    const sides = belSides(w); if (!sides.length) continue;
    const rp = belRoofPts(w), sw = Math.max(2, BEL_T);
    if (rp) {
      s += `<polygon points="${rp.map(p => p.x + ',' + p.y).join(' ')}" fill="${C.outline ? 'none' : C.wall}" fill-opacity="0.07" stroke="${C.sub}" stroke-width="${sw * 0.6}" stroke-dasharray="10 6" pointer-events="none"/>`;
      for (const [p, q] of belRoofFolds(w)) s += `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" stroke="${C.sub}" stroke-opacity="0.45" stroke-width="${sw * 0.45}" stroke-dasharray="4 4" pointer-events="none"/>`;
    }
    for (const { path } of sides) {
      s += `<path d="M${belPathZig(path).map(z => z.x + ' ' + z.y).join('L')}" fill="none" stroke="${C.wall}" stroke-width="${sw}" stroke-linejoin="miter" pointer-events="none"/>`;
      if (live) s += `<path data-id="${w.id}" d="M${path.map(z => z.x + ' ' + z.y).join('L')}" fill="none" stroke="transparent" stroke-width="${Math.max(BEL_DEPTH, 12 / view.z)}" pointer-events="stroke" style="cursor:pointer"/>`;
    }
  }
  return s;
}
// 3B: zikzak yanlar duvar yüksekliğinde, tavan üstlerinde; hepsi duvarın id'sini taşır (tıklayınca duvar seçilir).
// Malzeme belMat(w) (#183): kauçuk = eski görünüm; membran yalnızca yanlarda saydam (memMat), tavan ve zemin opak kalır.
function bellows3D(S, w, y0, H, mat, box, det, lineMat, lt, memMat) {
  const sides = belSides(w); if (!sides.length || !(H > 0)) return;
  const bm = belMat(w, lt), col = bm.col, kind = bm.kind, ht = BEL_T / 2;
  const tag = (k, c) => k === 'rubber' ? c : sf(k, c);
  const uv = (geo, k) => { const t = SURF_TILE[k], a = geo.attributes.uv; if (!t || !a) return; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) / t, a.getY(i) / t); a.needsUpdate = true; };
  const sideK = kind, roofK = kind === 'membrane' ? 'plastic' : kind, floorK = kind === 'fabric' || kind === 'membrane' ? 'rubber' : kind;
  const sideMat = kind === 'membrane' && memMat ? memMat(col) : mat(tag(kind === 'membrane' ? 'plastic' : sideK, col));
  for (const { path } of sides) {
    const shp = new THREE.Shape(accFanOutline(belPathZig(path), 2 * ht).map(v => new THREE.Vector2(v.x, v.y)));
    const geo = new THREE.ExtrudeGeometry(shp, { depth: H, bevelEnabled: false }); geo.rotateX(Math.PI / 2); uv(geo, sideK);
    const m = new THREE.Mesh(geo, sideMat); m.position.y = y0 + H;
    m.castShadow = !sideMat.transparent; m.receiveShadow = true; m.userData = { wallId: w.id, belPart: 'side' }; S.add(m);
  }
  const fp = belFloorPts(w); // zemin: üstü duvar tabanının 0.3 cm üstünde (döşemeyle z-fighting yok), BEL_FLOOR_T aşağı
  if (fp) {
    const fg = new THREE.ExtrudeGeometry(new THREE.Shape(fp.map(p => new THREE.Vector2(p.x, p.y))), { depth: BEL_FLOOR_T, bevelEnabled: false }); fg.rotateX(Math.PI / 2); uv(fg, floorK);
    const fc = kind === 'rubber' ? shade(col, 0.18) : shade(col, -0.3);
    const fm = new THREE.Mesh(fg, mat(tag(floorK, fc))); fm.position.y = y0 + 0.3; fm.castShadow = fm.receiveShadow = true; fm.userData = { wallId: w.id, belPart: 'floor' }; S.add(fm);
    if (det) fm.add(new THREE.LineSegments(new THREE.EdgesGeometry(fg), lineMat));
  }
  const rp = belRoofPts(w); if (!rp) return;
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(rp.map(p => new THREE.Vector2(p.x, p.y))), { depth: BEL_ROOF_T, bevelEnabled: false }); geo.rotateX(Math.PI / 2); uv(geo, roofK);
  const rc = kind === 'membrane' ? shade(col, -0.12) : col;
  const m = new THREE.Mesh(geo, mat(tag(roofK, rc))); m.position.y = y0 + H + BEL_ROOF_T; m.castShadow = m.receiveShadow = true; m.userData = { wallId: w.id, belPart: 'roof' }; S.add(m);
  if (det) {
    for (const [p, q] of belRoofFolds(w)) { const L = dist(p, q); if (L >= 1) box(S, L, 3, 4, shade(rc, 0.12), (p.x + q.x) / 2, y0 + H + BEL_ROOF_T + 1.5, (p.y + q.y) / 2, -Math.atan2(q.y - p.y, q.x - p.x), undefined, false); }
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat));
  }
}

/* ---------- Oluşturma ---------- */
// duvar tipini değiştir (#73): korkuluk / çite geçerken tam kat yüksekliğindeki duvar korkuluk yüksekliğine iner; geri dönünce kat yüksekliği
function setWallType(w, v) {
  v = WALL_TYPES.includes(v) ? v : 'solid';
  const old = LOW_WALL[w.wt], was = !!old; w.wt = v;
  if (isLowWall(w)) { // korkuluk ↔ çit: hâlâ eski varsayılanlardaysa yenisine geçer
    const spec = LOW_WALL[v];
    if (was ? w.h === old.h : w.h > 150) w.h = spec.h;
    if (was ? w.t === old.t : w.t > 15) w.t = spec.t;
  }
  else if (was) { if (w.h < 150) w.h = curFloorH(); if (w.t < 10) w.t = v === 'curtain' ? 10 : P.wallT; }
  if (v !== 'curtain') { delete w.mul; delete w.mulN; delete w.tr; delete w.trN; delete w.trY; }
  if (v !== 'solid') { delete w.comp; delete w.vf; }
  if (isLowWall(w)) delete w.top;
  if (v !== 'railing') delete w.rs;
  if (v !== 'fence') delete w.fs;
}
// çizim aracından yeni duvar: korkuluk aracında korkuluk (son seçilen stil korunur)
function toolWall(a, b) { const w = mkWall(a, b); if (ui.btn === 'railing') { setWallType(w, 'railing'); if (ui.railRs && ui.railRs !== 'bars') w.rs = ui.railRs; } return w; }
function mkWall(a, b) { return { id: uid(), a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, t: P.wallT, h: curFloorH(), wt: 'solid' }; }
// bahçe kapısı ön ayarları sıradan kapı türleriyle saklanır: çit / korkuluk üstünde kapı = bahçe kapısı (gateKind, gates3D)
const GATE_PRESET = { gate: 'door', gate2: 'double', gateslide: 'slide', gatewood: 'door', gatepicket: 'door', gateiron: 'door', gate2iron: 'double', gateslats: 'door', gatemesh: 'door', gateslidemetal: 'slide', gap: 'arch' };
// bahçe kapısı / çit boşluğu kartları: kütüphanede Yapı & Dış'ta; yalnız çit / korkuluğa oturur, çitten uzağa tıklanınca kendi kısa çitiyle kurulur
const isGateCard = def => !!def && !def.preset && Object.prototype.hasOwnProperty.call(GATE_PRESET, def.id);
// serbest bahçe kapısı: kapı stiline uyan kısa çit (iki yanda 25 cm), kapı ortada
const GATE_FENCE = { wood: 'picket', picket: 'picket', iron: 'iron', slats: 'slats', mesh: 'mesh', metal: 'brick', glass: 'picket' };
function opType(id) { return GATE_PRESET[id] || (id.startsWith('window') || id === 'wsmall' ? 'window' : id); }
function mkOp(def, wall, d) {
  const L = wallLen(wall); const w = def.w;
  const o = { id: uid(), wall: wall.id, d: L >= w ? clamp(d, w / 2, L - w / 2) : L / 2, w, h: def.h, sill: def.sill, type: opType(def.id), flip: 0, side: 1, open: 0 };
  if (def.extra) Object.assign(o, JSON.parse(JSON.stringify(def.extra))); // ön ayar alanları (#42)
  if (isLowWall(wall) && o.type !== 'window') { // çit / korkuluk: kapı çitin boyunda, yerden; sürgülü kapı boş çit olan yana kayar
    o.h = Math.round(+wall.h || o.h); o.sill = 0;
    if (o.type === 'slide') { const fl = typeof F === 'function' && F(); o.flip = gateSlideFlip(L, o.d, o.w, fl && fl.ops ? fl.ops.filter(x => x.wall === wall.id && x.id !== o.id) : []); }
  }
  return o;
}
function mkFurn(def, x, y, rot = 0) { const o = { id: uid(), type: def.id, name: itemName(def), icon: def.icon, k: def.k, w: def.w, d: def.d, h: def.h, color: def.color, x, y, rot, label: '' }; if (def.k === 'poly' && def.pts) o.pts = JSON.parse(JSON.stringify(def.pts)); if (CAT_PARTS[def.id]) { o.parts = CAT_PARTS[def.id](def.w, def.d, def.h); o.pbase = { w: def.w, d: def.d, h: def.h }; o.partsV = PARTS_V; } if (def.extra) for (const k in def.extra) if (k !== 'pts') o[k] = JSON.parse(JSON.stringify(def.extra[k])); if (o.elev == null && CAT_ELEV[def.id]) o.elev = CAT_ELEV[def.id]; if (o.elev == null && ((LIGHT_DEFS[def.id] && LIGHT_DEFS[def.id].mount === 'ceil') || def.id === 'beam')) { o.mount = 'ceil'; o.elev = ceilElev(o, curFloorH()); } if (o.k === 'roof' && !Array.isArray(o.faces)) roofDefaults(o); cleanParts(o); return o; }
// yeni parametrik çatı (#115): beşik, 30°, kiremit; duvarların üstünde (kat yüksekliği); hazır ayarın kendi alanları korunur
// çatıyı bu kattaki dolu duvarların dış hattına oturt (#115): çatının kendi açısında sınır kutusu (duvar kalınlığı dahil), yükseklik = en yüksek duvar üstü
function roofFitWalls(o, f = F(), dz = 0) {
  const ws = f.walls.filter(w => canAttachWall(w) && pickable(w.id)); if (!ws.length) return false;
  const r = (+o.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, top = 0;
  for (const w of ws) {
    const L0 = wLen(w) || 1, nx = -(w.b.y - w.a.y) / L0 * w.t / 2, ny = (w.b.x - w.a.x) / L0 * w.t / 2;
    for (const p of [w.a, w.b]) for (const k of [1, -1]) { const x = p.x + nx * k, y = p.y + ny * k, lx = x * c + y * sn, ly = -x * sn + y * c; x0 = Math.min(x0, lx); x1 = Math.max(x1, lx); y0 = Math.min(y0, ly); y1 = Math.max(y1, ly); }
    top = Math.max(top, wallElev(w) + (+w.h || 0));
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  delete o.pts;
  o.w = Math.round(x1 - x0); o.d = Math.round(y1 - y0); o.x = Math.round(cx * c - cy * sn); o.y = Math.round(cx * sn + cy * c);
  o.elev = clamp(Math.round(top + dz), -FURN_ELEV_MAX, FURN_ELEV_MAX); o.h = roofHeight(o);
  return true;
}
// Bu katta duvar yoksa bir alt kattaki duvarlar (çatı katı): { f, i, dz } — dz = alt kattan bu kata kot farkı (çatı yüksekliği bu kata göre)
function roofWallFloor() {
  const has = g => g && g.walls.some(w => canAttachWall(w) && pickable(w.id));
  if (has(F())) return { f: F(), i: fi, dz: 0 };
  return fi > 0 && has(P.floors[fi - 1]) ? { f: P.floors[fi - 1], i: fi - 1, dz: floorElev(fi - 1) - floorElev(fi) } : null;
}
function roofWorldPts(o) {
  if (!hasRoofPts(o)) return furnCorners(o);
  const r = (+o.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
  return o.pts.map(p => ({ x: o.x + p.x * c - p.y * sn, y: o.y + p.x * sn + p.y * c }));
}
/* Elle çatı çizimi (araç 'roofd'): sürükle = dikdörtgen, tıkla = köşeler; dikdörtgen dışı çokgenler (altıgen, sekizgen, L-şekli)
   özgün köşelerini (o.pts) korur; dikdörtgenlerde ise en küçük dönük dikdörtgeni alır (duvar şartı yok: pergola, teras, sundurma…). */
function roofDrawElev(o, f = F()) {
  const cs = roofWorldPts(o), inside = p => pointInPoly(p, cs), top = (g, dz) => {
    let t = null; for (const w of g.walls) if (canAttachWall(w) && pickable(w.id) && (inside(w.a) || inside(w.b) || inside({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }))) t = Math.max(t == null ? -Infinity : t, wallElev(w) + (+w.h || 0) + dz);
    return t;
  };
  let t = top(f, 0);
  if (t == null && fi > 0) t = top(P.floors[fi - 1], floorElev(fi - 1) - floorElev(fi));
  if (t == null) t = fi > 0 ? 0 : curFloorH();
  return clamp(Math.round(t), -FURN_ELEV_MAX, FURN_ELEV_MAX);
}
function isRectRoofPts(pts, r) {
  if (!r || pts.length !== 4) return false;
  const th = r.rot * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th), hw = r.w / 2, hd = r.d / 2;
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => ({ x: r.cx + x * c - y * sn, y: r.cy + x * sn + y * c }));
  return pts.every(p => corners.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 2));
}
function roofFromPts(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return null;
  const r = ifcRect(pts.map(p => [p.x, p.y]));
  if (r && isRectRoofPts(pts, r)) {
    if (r.w < 50 || r.d < 50) return null;
    const o = mkFurn(BYID.roof, Math.round(r.cx), Math.round(r.cy), Math.round(r.rot * 10) / 10);
    o.w = Math.round(r.w); o.d = Math.round(r.d);
    if (o.d > o.w) o.ridgeDir = 'd'; // mahya uzun kenar boyunca
    o.elev = roofDrawElev(o); o.h = roofHeight(o);
    return o;
  }
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = Math.round(x1 - x0), d = Math.round(y1 - y0);
  if (w < 50 || d < 50 || Math.abs(roofPolyArea(pts.map(p => [p.x, p.y]))) < 1500) return null;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cp = cleanRoofPts(pts.map(p => ({ x: p.x - cx, y: p.y - cy })));
  if (!cp) return null;
  const o = mkFurn(BYID.roof, Math.round(cx), Math.round(cy), 0);
  o.w = w; o.d = d; o.pts = cp; o.roofType = 'hip';
  o.elev = roofDrawElev(o); o.h = roofHeight(o);
  return o;
}
function roofDefaults(o) { if (!ROOF_TYPES[o.roofType]) o.roofType = 'gable'; if (o.pitch == null && o.roofType !== 'flat') o.pitch = 30; if (o.over == null) o.over = o.roofType === 'flat' ? 0 : 50; if (o.th == null) o.th = 20; if (!o.rmat) o.rmat = o.roofType === 'flat' ? 'concrete' : 'tile'; if (o.elev == null) o.elev = curFloorH(); if (!o.color || o.color === BYID.roof.color) o.color = ROOF_MAT_COL[o.rmat] || o.color; o.icon = ''; o.h = roofHeight(o); return o; }
function mkRoom(pts, name) {
  const n = F().rooms.length;
  return { id: uid(), name: name || L('Oda ', 'Room ') + (n + 1), color: ROOMCOL[n % ROOMCOL.length], floor: 'none', pts };
}
// Serbest döşeme (issue #22): t = kalınlık (cm), off = kot farkı (cm, eksi = daha alçak)
// dış zemin (#150): son seçilen tür (ui.zoneT) — ilk çizim arsa sınırı değilse çim
function mkZone(pts, zt) { const o = { id: uid(), zt: zt || ui.zoneT || 'lawn', pts }; cleanZone(o); return o; }
function mkSlab(pts, name) { return { id: uid(), name: name || L('Döşeme ', 'Slab ') + ((F().slabs || []).length + 1), floor: 'concrete', color: null, t: 20, off: 0, pts }; }
function mkVoid(pts, type = 'stair', name = '') { return { id: uid(), name, type, pts }; }
function addRectWalls(x0, y0, x1, y1) {
  const f = F(), xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const ws = [mkWall({ x: xa, y: ya }, { x: xb, y: ya }), mkWall({ x: xb, y: ya }, { x: xb, y: yb }), mkWall({ x: xb, y: yb }, { x: xa, y: yb }), mkWall({ x: xa, y: yb }, { x: xa, y: ya })];
  f.walls.push(...ws); return ws;
}
function deleteIds(ids) {
  const s = new Set(ids);
  if (s.has('bg')) P.bg = null;
  for (const f of P.floors) {
    f.walls = f.walls.filter(w => !s.has(w.id));
    const wl = new Set(f.walls.map(w => w.id));
    f.ops = f.ops.filter(o => !s.has(o.id) && wl.has(o.wall));
    for (const k of ['furn', 'rooms', 'slabs', 'voids', 'sections', 'axes', 'dims', 'texts', 'sketches', 'drafts']) f[k] = (f[k] || []).filter(o => !s.has(o.id));
    dropPoseOrphans(ids, true, f); // silinen nesnelerin (grup + oda) düzen kayıtlarındaki eski pozları temizlensin
    pruneGroups(f);
  }
  sel = sel.filter(id => !s.has(id));
}
function deleteSel() {
  if (typeof collabReadOnly === 'function' && collabReadOnly()) { collabViewerToast(); return; }
  if (tool === 'terrain' && ui.tpSel != null) { terrainDelPoint(ui.tpSel); return; } // arazi noktası (#149)
  if (!sel.length) return;
  const ids = sel.filter(pickable), del = ids.filter(id => !isLocked((find(id) || findAnyFloor(id))?.o));
  if (del.length < ids.length) lockToast(ids.length - del.length);
  if (!del.length) return;
  deleteIds(del); commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  if (del.length === ids.length) delUndoToast(del.length); // kilit uyarısı varsa o görünür kalsın
}
// Silme sonrası "Silindi · Geri al" (dokunmatikte Ctrl+Z yok). Düğme yalnızca geçmiş o silmedeyken geri alır:
// arada başka bir değişiklik yapıldıysa ya da başka sekmeye geçildiyse yanlış adımı geri almaz. Dizin değil anlık görüntü
// karşılaştırılır: geçmiş 150'de dolunca hi her commit'te aynı kalır. Canlı odada geri alma kişiye özel yığındır.
function delUndoToast(n) {
  const snap = hist[hi], proj = P, live = typeof collab !== 'undefined' && collab.room;
  toast(n > 1 ? L(`${n} öğe silindi`, `${n} items deleted`) : L('Silindi', 'Deleted'), { label: L('↶ Geri al', '↶ Undo'), fn: () => {
    if (live || (P === proj && hist[hi] === snap)) undo(); // restore() 3B'yi de yeniden kurar
    else toast(L('Plan o zamandan beri değişti: geçmişten geri alın (Ctrl+Z)', 'The plan changed since then: undo from history (Ctrl+Z)'));
  } });
}

/* ---------- Duvar uzunluğunu sayıyla değiştirme (issue #36) ----------
   Serbest uç (menteşeli duvarda pim sabit kalır) duvarın kendi açısı boyunca taşınır; bitişik duvar uçları
   (ui.connWalls) birlikte gelir, böylece köşeler açılmaz; kapı/pencereler yerinde kalır ve yeni boya sığdırılır. */
function applyWallLength(w, len, ek = wallFree(w), conn = ui.connWalls, f = F()) {
  const L0 = wLen(w); len = +len;
  if (!(len >= 1) || L0 < 0.01) return false;
  const fixed = ek === 'a' ? w.b : w.a, ux = (w[ek].x - fixed.x) / L0, uy = (w[ek].y - fixed.y) / L0;
  const old = { x: w[ek].x, y: w[ek].y }, np = { x: Math.round((fixed.x + ux * len) * 100) / 100, y: Math.round((fixed.y + uy * len) * 100) / 100 };
  const moved = [{ w, k: ek, L0 }];
  if (conn) for (const o of f.walls) if (o !== w) for (const k of ['a', 'b']) if (dist(o[k], old) < 1) moved.push({ w: o, k, L0: wLen(o) });
  for (const m of moved) m.w[m.k] = { x: np.x, y: np.y };
  // açıklıklar: d a ucundan ölçülür — a ucu taşındıysa aynı yerde kalmaları için kaydır, sonra duvara sığdır
  for (const m of moved) {
    const L1 = wLen(m.w);
    for (const op of f.ops) if (op.wall === m.w.id) {
      if (m.k === 'a') op.d += L1 - m.L0;
      op.d = clamp(op.d, Math.min(op.w / 2, L1 / 2), Math.max(L1 - op.w / 2, L1 / 2));
    }
  }
  return true;
}
/* İki duvar arası mesafe ve açı: paralel düz duvar çiftlerinde eksen / net aralık, kesişenlerde aradaki açı.
   İkinci duvar taşınır / döner; bitişik duvar uçları (1 cm içinde) ve kapı/pencereler birlikte güncellenir. */
function wallPairGeom(w1, w2) {
  if (!w1 || !w2 || w1 === w2 || wallArc(w1) || wallArc(w2)) return null;
  const L1 = Math.hypot(w1.b.x - w1.a.x, w1.b.y - w1.a.y), L2 = Math.hypot(w2.b.x - w2.a.x, w2.b.y - w2.a.y);
  if (L1 < 0.01 || L2 < 0.01) return null;
  const u1 = { x: (w1.b.x - w1.a.x) / L1, y: (w1.b.y - w1.a.y) / L1 };
  const u2 = { x: (w2.b.x - w2.a.x) / L2, y: (w2.b.y - w2.a.y) / L2 };
  const parallel = Math.atan2(Math.abs(u1.x * u2.y - u1.y * u2.x), Math.abs(u1.x * u2.x + u1.y * u2.y)) * 180 / Math.PI < 0.5;
  let k1 = null, pivotKey = null, bestD = 1;
  for (const a of ['a', 'b']) for (const b of ['a', 'b']) { const d = dist(w1[a], w2[b]); if (d < bestD) { bestD = d; k1 = a; pivotKey = b; } }
  const shared = pivotKey != null;
  if (!shared) pivotKey = segProj(w2.a, w1.a, w1.b).d <= segProj(w2.b, w1.a, w1.b).d ? 'a' : 'b';
  const fk = pivotKey === 'a' ? 'b' : 'a';
  const d2 = { x: (w2[fk].x - w2[pivotKey].x) / L2, y: (w2[fk].y - w2[pivotKey].y) / L2 };
  let d1;
  if (shared) {
    const ok1 = k1 === 'a' ? 'b' : 'a';
    d1 = { x: (w1[ok1].x - w1[k1].x) / L1, y: (w1[ok1].y - w1[k1].y) / L1 };
  } else {
    d1 = (u1.x * d2.x + u1.y * d2.y) >= 0 ? u1 : { x: -u1.x, y: -u1.y };
  }
  const angle = Math.atan2(Math.abs(d1.x * d2.y - d1.y * d2.x), d1.x * d2.x + d1.y * d2.y) * 180 / Math.PI;
  return { L1, L2, u1, d1, d2, parallel, shared, pivotKey, fk, angle };
}
function wallPairInfo(w1, w2) {
  const g = wallPairGeom(w1, w2);
  if (!g) return null;
  const n1x = -g.u1.y, n1y = g.u1.x;
  const mx = (w2.a.x + w2.b.x) / 2, my = (w2.a.y + w2.b.y) / 2;
  const centre = Math.abs((mx - w1.a.x) * n1x + (my - w1.a.y) * n1y);
  const clear = centre - ((+w1.t || 0) + (+w2.t || 0)) / 2;
  return { parallel: g.parallel, centre, clear, angle: g.angle, pivotKey: g.pivotKey, shared: g.shared };
}
// Taşınacak uçlara değen kilitli bir duvar var mı? (varsa köşe açılmasın diye düzenleme reddedilir)
function wallPairLinkLocked(f, w1, w2, olds) {
  if ((typeof ui !== 'undefined' && ui.connWalls === false) || !f || !Array.isArray(f.walls)) return false;
  return f.walls.some(o => o !== w1 && o !== w2 && isLocked(o) && ['a', 'b'].some(k => olds.some(q => dist(o[k], q) < 1)));
}
function moveWallPairLinks(f, w1, w2, moves) {
  const conn = typeof ui === 'undefined' || ui.connWalls !== false;
  const moved = [];
  if (conn && f && Array.isArray(f.walls)) {
    for (const o of f.walls) {
      if (o === w1 || o === w2 || isLocked(o)) continue;
      for (const k of ['a', 'b']) {
        const m = moves.find(q => dist(o[k], q.old) < 1);
        if (m) moved.push({ w: o, k, L0: wLen(o), np: m.np });
      }
    }
  }
  for (const m of moved) {
    m.w[m.k] = { x: m.np.x, y: m.np.y };
    const L1 = wLen(m.w);
    for (const op of f.ops || []) if (op.wall === m.w.id) {
      if (m.k === 'a') op.d += L1 - m.L0;
      op.d = clamp(op.d, Math.min(op.w / 2, L1 / 2), Math.max(L1 - op.w / 2, L1 / 2));
    }
  }
}
function applyWallPairDistance(w1, w2, val, clear, f = F()) {
  if (val === '' || val == null || typeof val === 'boolean') return false;
  val = +val;
  if (!Number.isFinite(val) || val < 0) return false;
  if (isLocked(w1) || isLocked(w2)) return false;
  const g = wallPairGeom(w1, w2);
  if (!g || !g.parallel) return false;
  const target = clear ? val + ((+w1.t || 0) + (+w2.t || 0)) / 2 : val;
  const n1x = -g.u1.y, n1y = g.u1.x;
  const mx = (w2.a.x + w2.b.x) / 2, my = (w2.a.y + w2.b.y) / 2;
  const curSigned = (mx - w1.a.x) * n1x + (my - w1.a.y) * n1y;
  const side = curSigned >= 0 ? 1 : -1;
  const delta = side * target - curSigned;
  const dx = n1x * delta, dy = n1y * delta, r2 = q => Math.round(q * 100) / 100;
  const oldA = { x: w2.a.x, y: w2.a.y }, oldB = { x: w2.b.x, y: w2.b.y };
  if (wallPairLinkLocked(f, w1, w2, [oldA, oldB])) return false;
  const na = { x: r2(w2.a.x + dx), y: r2(w2.a.y + dy) };
  const nb = { x: r2(w2.b.x + dx), y: r2(w2.b.y + dy) };
  w2.a = na; w2.b = nb;
  moveWallPairLinks(f, w1, w2, [{ old: oldA, np: na }, { old: oldB, np: nb }]);
  return true;
}
function applyWallPairAngle(w1, w2, deg, f = F()) {
  if (deg === '' || deg == null || typeof deg === 'boolean') return false;
  deg = +deg;
  if (!Number.isFinite(deg) || deg < 0 || deg > 180) return false;
  if (isLocked(w1) || isLocked(w2)) return false;
  const g = wallPairGeom(w1, w2);
  if (!g || (!g.shared && deg > 90)) return false; // kesişen (ortak ucu olmayan) doğrular arasında açı 0–90°
  const pv = w2[g.pivotKey], oldFree = { x: w2[g.fk].x, y: w2[g.fk].y };
  if (wallPairLinkLocked(f, w1, w2, [oldFree])) return false;
  const cross = g.d1.x * g.d2.y - g.d1.y * g.d2.x;
  const side = Math.abs(cross) < 1e-6 ? 1 : (cross > 0 ? 1 : -1);
  const rad = side * deg * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad), r2 = q => Math.round(q * 100) / 100;
  const nx = g.d1.x * c - g.d1.y * s, ny = g.d1.x * s + g.d1.y * c;
  const np = { x: r2(pv.x + nx * g.L2), y: r2(pv.y + ny * g.L2) };
  w2[g.fk] = np;
  if (Array.isArray(w2.angles) && w2.angles.length) { const i = clamp(w2.posIdx ?? 0, 0, w2.angles.length - 1); w2.posIdx = i; w2.angles[i] = wallDeg(w2); } // menteşeli: tıklayınca eski açıya dönmesin
  moveWallPairLinks(f, w1, w2, [{ old: oldFree, np }]);
  return true;
}
// Tuvaldeki duvar ölçü yazısına tıklayınca yerinde sayı kutusu
function openWallDimInput(id, x, y) {
  closeWallDimInput();
  const fd = find(id); if (!fd || fd.kind !== 'wall' || !pickable(id)) return;
  const w = fd.o; sel = [id]; refresh();
  const inp = document.createElement('input');
  inp.id = 'wdimInput'; inp.type = 'number'; inp.min = '1'; inp.step = '1'; inp.className = 'wdim-input';
  inp.value = Math.round(wLen(w) * 10) / 10;
  inp.title = L('Yeni uzunluk (cm) — Enter: uygula, Esc: iptal', 'New length (cm) — Enter: apply, Esc: cancel');
  inp.style.left = Math.round(x - 48) + 'px'; inp.style.top = Math.round(y - 16) + 'px';
  document.body.appendChild(inp); inp.focus(); inp.select();
  inp.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter') {
      const v = parseFloat(String(inp.value).replace(',', '.')); closeWallDimInput();
      if (applyWallLength(w, v)) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
    } else if (ev.key === 'Escape') closeWallDimInput();
  });
  inp.addEventListener('blur', () => setTimeout(closeWallDimInput, 0));
}
function closeWallDimInput() { const el = document.getElementById('wdimInput'); if (el) el.remove(); }
/* ---------- Duvar kırpma / bölme (issue #15) ---------- */
// İki doğru parçasının kesişimi: t (p1→p2), u (p3→p4) parametreleriyle; paralelse null
function segIntersect(p1, p2, p3, p4, eps = 1e-6) {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return null;
  return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y), t, u };
}
// Duvarın diğer duvar eksenleriyle kesiştiği noktalar: a ucundan uzaklık (cm), uçlar hariç, sıralı
function wallCuts(w, f = F()) {
  const L = wLen(w), out = [];
  for (const o of f.walls) {
    if (o === w) continue;
    const x = segIntersect(w.a, w.b, o.a, o.b); if (!x) continue;
    const s = x.t * L; if (s > 1 && s < L - 1 && !out.some(v => Math.abs(v - s) < 1)) out.push(s);
  }
  return out.sort((p, q) => p - q);
}
const wallPt = (w, s) => { const L = wLen(w) || 1; return { x: w.a.x + (w.b.x - w.a.x) * s / L, y: w.a.y + (w.b.y - w.a.y) * s / L }; };
// Duvarı a ucundan s cm'de ikiye böler; s'nin ötesindeki açıklıklar yeni parçaya geçer
// #202: eğri duvarı kirişin t oranında (yay açısında) iki yaya böl; her yarı kendi sehimini alır, açıklıklar yay boyunca taşınır
// bölünen duvarın yüz doku başlangıcı (#249): yeni parça s cm ileriden başlar, desen kesintisiz sürer
function splitWallTx(w, nw, s) {
  for (const i of [1, 2]) { const t = w['tx' + i]; if (!t) continue; nw['tx' + i] = { a: t.a, x: t.x - s, y: t.y }; cleanTx(nw, 'tx' + i); }
}
function splitArcAt(w, s, f) {
  const A = wallArc(w), t = clamp(s / (wLen(w) || 1), 0, 1), m = arcAt(A, A.len * t), dm = A.len * t, sg = Math.sign(A.s);
  const sag = th => sg * A.r * (1 - Math.cos(Math.abs(th) / 2)), nw = mkWall(m, w.b);
  for (const k of ['t', 'h', 'wt', 'color', 'c1', 'c2', 'f1', 'f2', 'mul', 'mulN', 'tr', 'trN', 'trY', 'rs', 'fs', 'elev']) if (w[k] != null) nw[k] = Array.isArray(w[k]) ? w[k].slice() : w[k];
  splitWallTx(w, nw, dm);
  if (Array.isArray(w.comp)) nw.comp = w.comp.map(l => Object.assign({}, l));
  if (w.vf) nw.vf = JSON.parse(JSON.stringify(w.vf));
  w.b = { x: m.x, y: m.y }; delete w.top; f.walls.push(nw); setBulge(w, sag(A.sweep * t)); setBulge(nw, sag(A.sweep * (1 - t)));
  f.ops.forEach(op => { if (op.wall === w.id && op.d > dm) { op.wall = nw.id; op.d -= dm; } });
  return nw;
}
function splitWallAt(w, s, f = F()) {
  if (isCurved(w)) return splitArcAt(w, s, f);
  const m = wallPt(w, s), nw = mkWall(m, w.b), L0 = wLen(w), tA = wallTopSub(w, 0, s), tB = wallTopSub(w, s, L0);
  for (const k of ['t', 'h', 'wt', 'color', 'c1', 'c2', 'f1', 'f2', 'mul', 'mulN', 'tr', 'trN', 'trY', 'rs', 'fs', 'elev']) if (w[k] != null) nw[k] = Array.isArray(w[k]) ? w[k].slice() : w[k];
  splitWallTx(w, nw, s);
  if (Array.isArray(w.comp)) nw.comp = w.comp.map(l => Object.assign({}, l));
  if (w.vf) nw.vf = JSON.parse(JSON.stringify(w.vf));
  w.b = m; f.walls.push(nw); setWallTop(w, tA); setWallTop(nw, tB);
  f.ops.forEach(op => { if (op.wall === w.id && op.d > s) { op.wall = nw.id; op.d -= s; } });
  return nw;
}
// Tıklanan noktanın iki yanındaki en yakın kesişimler arasındaki parça (kırpılacak kısım)
function trimPlan(w, c, f = F()) {
  const L = wLen(w), sc = segProj(c, w.a, w.b).t * L, cuts = wallCuts(w, f);
  if (!cuts.length) return null;
  let lo = null, hi = null;
  for (const s of cuts) { if (s < sc) lo = s; else if (hi == null) hi = s; }
  return { lo: lo ?? 0, hi: hi ?? L, L };
}
function trimWall(w, c, f = F()) {
  const pl = trimPlan(w, c, f); if (!pl) return false;
  const { lo, hi, L } = pl, drop = [];
  const onW = () => f.ops.filter(op => op.wall === w.id);
  if (lo <= 0) {            // a tarafı kırpılır
    onW().forEach(op => { if (op.d < hi) drop.push(op.id); else op.d -= hi; });
    const tk = wallTopSub(w, hi, L); w.a = wallPt(w, hi); setWallTop(w, tk);
  } else if (hi >= L) {     // b tarafı kırpılır
    onW().forEach(op => { if (op.d > lo) drop.push(op.id); });
    const tk = wallTopSub(w, 0, lo); w.b = wallPt(w, lo); setWallTop(w, tk);
  } else {                  // iki kesişim arası: orta parça çıkar, duvar ikiye ayrılır
    splitWallAt(w, hi, f);
    onW().forEach(op => { if (op.d > lo) drop.push(op.id); });
    const tk = wallTopSub(w, 0, lo); w.b = wallPt(w, lo); setWallTop(w, tk);
  }
  if (drop.length) deleteIds(drop);
  return true;
}
// İki duvarı eksenlerinin kesişiminde L köşe olarak birleştirir: her duvarın kesişime yakın ucu oraya taşınır (kırpar ya da uzatır)
function joinCorner(w1, w2, f = F()) {
  const d = (w1.b.x - w1.a.x) * (w2.b.y - w2.a.y) - (w1.b.y - w1.a.y) * (w2.b.x - w2.a.x);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((w2.a.x - w1.a.x) * (w2.b.y - w2.a.y) - (w2.a.y - w1.a.y) * (w2.b.x - w2.a.x)) / d;
  const X = { x: w1.a.x + t * (w1.b.x - w1.a.x), y: w1.a.y + t * (w1.b.y - w1.a.y) };
  for (const w of [w1, w2]) {
    const L = wLen(w) || 1, ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, sX = (X.x - w.a.x) * ux + (X.y - w.a.y) * uy;
    const ops = f.ops.filter(op => op.wall === w.id), drop = [];
    if (dist(w.a, X) <= dist(w.b, X)) { w.a = { x: X.x, y: X.y }; ops.forEach(op => { op.d -= sX; }); }
    else w.b = { x: X.x, y: X.y };
    const nL = wLen(w); ops.forEach(op => { if (op.d - op.w / 2 < -1 || op.d + op.w / 2 > nL + 1) drop.push(op.id); });
    if (drop.length) deleteIds(drop);
  }
  return true;
}

/* ---------- Oda algılama (raster flood-fill) ---------- */
/* ---------- Tek tıkla ölçülendirme (#200) ----------
   autoDims(f) sıradan, düzenlenebilir ölçüler üretir ({ a, b, off, auto: 1 }): her odanın eni ve boyu (oda içinde,
   etiketten çeyrek mesafe uzakta) ve binanın dört yüzünde dışarıda üç sıra zincir — en içte kapı / pencere kenarları,
   ortada duvar parçaları, en dışta toplam. Bir yüze "görünen" duvarlar o yöne paralel ve önünde başka duvar olmayanlardır.
   Yeniden çalıştırmak yalnız auto işaretli ölçüleri değiştirir; elle çizilenler kalır. Eğik duvarlar dış zincire girmez. */
const AUTO_DIM_GAP = 60, AUTO_DIM_STEP = 45;
const AUTO_SIDES = {
  top: { u: p => p.x, v: p => p.y, back: (u, v) => ({ x: u, y: v }), hor: true },
  bottom: { u: p => p.x, v: p => -p.y, back: (u, v) => ({ x: u, y: -v }), hor: true },
  left: { u: p => p.y, v: p => p.x, back: (u, v) => ({ x: v, y: u }), hor: false },
  right: { u: p => p.y, v: p => -p.x, back: (u, v) => ({ x: -v, y: u }), hor: false },
};
function autoDimUniq(us, tol = 2) {
  const s = us.filter(Number.isFinite).sort((a, b) => a - b), out = [];
  for (const u of s) if (!out.length || u - out[out.length - 1] > tol) out.push(u);
  return out;
}
// a → b ölçüsü: a, b yüzdeki noktalar; ölçü çizgisi dışa doğru D kadar ötede (off işareti normal yönünden bulunur)
function autoDimAt(S, u0, u1, vFace, D) {
  const a = S.back(u0, vFace), b = S.back(u1, vFace), L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1) return null;
  const n = { x: a.x - (b.y - a.y) / L, y: a.y + (b.x - a.x) / L };
  return { a, b, off: S.v(n) < vFace ? D : -D, auto: 1 };
}
function autoDims(f) {
  const out = [], walls = (f.walls || []).filter(w => !w.hidden && isSolidWall(w) && Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 1);
  // odalar: en küçük dikdörtgenin eni ve boyu, odanın içinde
  for (const r of f.rooms || []) {
    if (r.hidden || !r.pts || r.pts.length < 3) continue;
    const q = ifcRect(r.pts.map(p => [p.x, p.y])); if (!q || q.w < 50 || q.d < 50) continue;
    const t = q.rot * Math.PI / 180, ux = Math.cos(t), uy = Math.sin(t), vx = -uy, vy = ux, c = { x: q.cx, y: q.cy };
    const at = (s, k) => ({ x: c.x + ux * s + vx * k, y: c.y + uy * s + vy * k });
    out.push({ a: at(-q.w / 2, q.d / 4), b: at(q.w / 2, q.d / 4), off: 0, auto: 1 });
    out.push({ a: { x: c.x - vx * q.d / 2 + ux * q.w / 4, y: c.y - vy * q.d / 2 + uy * q.w / 4 }, b: { x: c.x + vx * q.d / 2 + ux * q.w / 4, y: c.y + vy * q.d / 2 + uy * q.w / 4 }, off: 0, auto: 1 });
  }
  if (!walls.length) return out;
  for (const S of Object.values(AUTO_SIDES)) {
    const par = walls.filter(w => { const dx = Math.abs(w.b.x - w.a.x), dy = Math.abs(w.b.y - w.a.y); return S.hor ? dy <= dx * 0.035 : dx <= dy * 0.035; });
    if (!par.length) continue;
    const info = par.map(w => ({ w, u0: Math.min(S.u(w.a), S.u(w.b)), u1: Math.max(S.u(w.a), S.u(w.b)), face: Math.min(S.v(w.a), S.v(w.b)) - w.t / 2 }));
    // bu yüzden görünen duvarlar: üç örnek noktadan en az birinde önünde (daha dışarıda) başka paralel duvar yok
    const vis = info.filter(I => [0.15, 0.5, 0.85].some(k => { const u = I.u0 + (I.u1 - I.u0) * k; return !info.some(J => J !== I && J.face < I.face - 1 && J.u0 - J.w.t / 2 <= u && J.u1 + J.w.t / 2 >= u); }));
    if (!vis.length) continue;
    // her görünen duvarın yalnız önü açık kısmı sayılır (köşede öndeki duvarın arkasında kalan uç sayılmaz)
    const vFace = Math.min(...vis.map(I => I.face)), ends = [];
    for (const I of vis) {
      let segs = [[I.u0 - I.w.t / 2, I.u1 + I.w.t / 2]];
      for (const J of info) if (J !== I && J.face < I.face - 1) {
        const j0 = J.u0 - J.w.t / 2, j1 = J.u1 + J.w.t / 2;
        segs = segs.flatMap(([s0, s1]) => (j1 <= s0 || j0 >= s1 ? [[s0, s1]] : [[s0, j0], [j1, s1]].filter(([x, y]) => y - x > 1)));
      }
      for (const [s0, s1] of segs) ends.push(s0, s1);
    }
    const all = autoDimUniq(ends), lo = all[0], hi = all[all.length - 1];
    const opPts = [];
    for (const I of vis) {
      const L = Math.hypot(I.w.b.x - I.w.a.x, I.w.b.y - I.w.a.y), ua = S.u(I.w.a), ub = S.u(I.w.b);
      for (const o of f.ops || []) if (o.wall === I.w.id && !o.hidden) { const m = ua + (ub - ua) * o.d / L; opPts.push(m - o.w / 2, m + o.w / 2); }
    }
    let row = 0;
    const chain = us => { for (let i = 0; i + 1 < us.length; i++) { const d = autoDimAt(S, us[i], us[i + 1], vFace, AUTO_DIM_GAP + row * AUTO_DIM_STEP); if (d) out.push(d); } row++; };
    if (opPts.length) chain(autoDimUniq([...all, ...opPts]));
    if (all.length > 2) chain(all);
    chain([lo, hi]);
  }
  return out;
}
function autoDimsRun() {
  const f = F(), keep = (f.dims || []).filter(d => !d.auto), made = autoDims(f).map(d => ({ id: uid(), ...d }));
  const removed = (f.dims || []).length - keep.length;
  if (!made.length) { toast(L('Ölçülendirilecek oda ya da duvar yok', 'No rooms or walls to dimension')); return; }
  f.dims = [...keep, ...made]; sel = sel.filter(id => f.dims.some(d => d.id === id) || find(id));
  layersVis.dims = true; commit(); refresh();
  toast(L(`📐 ${made.length} ölçü eklendi` + (removed ? ` (${removed} eski otomatik ölçü değişti)` : ''), `📐 ${made.length} dimensions added` + (removed ? ` (${removed} earlier automatic ones replaced)` : '')));
}
function detectRoom(p) {
  const f = expandCurved(F()); if (!f.walls.length) return null; // #202: eğri duvar parçalarıyla
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const w of f.walls) for (const q of [w.a, w.b]) { x0 = Math.min(x0, q.x - w.t); y0 = Math.min(y0, q.y - w.t); x1 = Math.max(x1, q.x + w.t); y1 = Math.max(y1, q.y + w.t); }
  x0 -= 60; y0 -= 60; x1 += 60; y1 += 60;
  if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) return 'open';
  const W = x1 - x0, H = y1 - y0, res = Math.max(2, Math.max(W, H) / 1800);
  const cw = Math.ceil(W / res), ch = Math.ceil(H / res);
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
  ctx.strokeStyle = '#000'; ctx.lineCap = 'square';
  for (const w of f.walls) { ctx.lineWidth = w.t / res; ctx.beginPath(); ctx.moveTo((w.a.x - x0) / res, (w.a.y - y0) / res); ctx.lineTo((w.b.x - x0) / res, (w.b.y - y0) / res); ctx.stroke(); }
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const free = i => data[i * 4] > 140;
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
  const V = cw + 1, edges = new Map(), add = (a, b) => { if (!edges.has(a)) edges.set(a, []); edges.get(a).push(b); };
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
      if (loop.length > 400000) break;
    }
    const pts = loop.map(k => ({ x: x0 + (k % V) * res, y: y0 + Math.floor(k / V) * res }));
    const a = polyArea(pts); if (a > bestA) { bestA = a; bestLoop = pts; }
  }
  if (!bestLoop) return null;
  let pts = bestLoop;
  // doğrusal noktaları temizle
  const clean = a => a.filter((q, i) => { const pr = a[(i - 1 + a.length) % a.length], nx = a[(i + 1) % a.length]; return Math.abs((q.x - pr.x) * (nx.y - q.y) - (q.y - pr.y) * (nx.x - q.x)) > 1e-6; });
  pts = clean(pts);
  pts = simplifyLoop(pts, res * 1.1);
  pts = pts.map(q => ({ x: Math.round(q.x), y: Math.round(q.y) }));
  return pts.length >= 3 ? pts : null;
}
function simplifyLoop(pts, eps) {
  if (pts.length < 8) return pts;
  // ilk ve en uzak nokta ile iki parçaya böl, Douglas-Peucker uygula
  let far = 0, fd = 0; for (let i = 1; i < pts.length; i++) { const d = dist(pts[0], pts[i]); if (d > fd) { fd = d; far = i; } }
  const dp = (a) => {
    if (a.length < 3) return a;
    let m = 0, mi = 0; for (let i = 1; i < a.length - 1; i++) { const d = segProj(a[i], a[0], a[a.length - 1]).d; if (d > m) { m = d; mi = i; } }
    if (m > eps) { const l = dp(a.slice(0, mi + 1)), r = dp(a.slice(mi)); return l.slice(0, -1).concat(r); }
    return [a[0], a[a.length - 1]];
  };
  const A = dp(pts.slice(0, far + 1)), B = dp(pts.slice(far).concat([pts[0]]));
  return A.slice(0, -1).concat(B.slice(0, -1));
}
function simplifyStroke(pts, eps) {
  // açık (kapalı olmayan) serbest çizgi için Douglas-Peucker
  const dp = (a) => {
    if (a.length < 3) return a;
    let m = 0, mi = 0; for (let i = 1; i < a.length - 1; i++) { const d = segProj(a[i], a[0], a[a.length - 1]).d; if (d > m) { m = d; mi = i; } }
    if (m > eps) { const l = dp(a.slice(0, mi + 1)), r = dp(a.slice(mi)); return l.slice(0, -1).concat(r); }
    return [a[0], a[a.length - 1]];
  };
  return dp(pts);
}
function autoRoomAt(p, silent) {
  const r = detectRoom(p);
  if (r === 'open') { if (!silent) toast(L('Alan kapalı değil – duvarlar arasında boşluk var', 'Area is not enclosed – there is a gap between walls')); return null; }
  if (!r) { if (!silent) toast(L('Burada oda algılanamadı (duvarın üzerine tıkladınız mı?)', 'No room detected here (did you click on a wall?)')); return null; }
  const rm = mkRoom(r); roomWbSet(rm); F().rooms.push(rm); return rm; // #201: duvarlarını izler
}
/* ---------- Duvarlarını izleyen odalar (#201) ----------
   Algılamayla oluşan oda (Oto oda aracı, ↻ Yeniden algıla) r.wb = 1 taşır. Bir duvar değişikliği commit edilince
   (etkin katın duvar imzası değişti) her bağlı oda kendi eski çokgeninin içinden yeniden algılanır, köşeleri ve alanı
   güncellenir. Algılama açıksa / başarısızsa eski köşeler kalır ve bir kez uyarılır. Elle çizilen, köşesi elle
   taşınan, panelden bağı kesilen ve düzenleri (vars / grup düzeni) olan odalar serbesttir. İmza P'de değil; geri al,
   proje açma ve sekme geçişi onu o anki duvarlara eşitler (wallSigReset), böylece yalnız gerçek düzenlemeler tetikler. */
const wallSig = new Map();
const wallSigOf = f => (f.walls || []).filter(w => !w.hidden).map(w => [w.a.x, w.a.y, w.b.x, w.b.y, w.t, w.wt || '', w.elev || 0].join(',')).join(';');
function wallSigReset() { wallSig.clear(); if (P && P.floors) for (const f of P.floors) wallSig.set(f.id, wallSigOf(f)); }
const roomFollows = (r, f) => !!(r && r.wb && !r.hidden && !(Array.isArray(r.vars) && r.vars.length) && !(r.grp && (f.groups || []).some(g => g.id === r.grp && g.vars && g.vars.length)));
// bağlı odayı şimdiki duvarlardan yeniden algılar: true = güncel, false = algılanamadı (eski köşeler kalır)
function roomRedetect(r) {
  for (const s of [rvInsidePt(r.pts), polyCentroid(r.pts), ...r.pts.map((p, i) => { const q = r.pts[(i + 2) % r.pts.length]; return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; })]) {
    if (!pointInPoly(s, r.pts)) continue;
    const d = detectRoom(s);
    if (Array.isArray(d) && d.length > 2) { if (JSON.stringify(d) !== JSON.stringify(r.pts)) r.pts = d; return true; }
  }
  return false;
}
// r.wb = son algılanan köşelerin imzası: oda tek başına taşınır / döndürülür / kopyalanırsa imza tutmaz ve oda serbest kalır
// (yoksa sonraki duvar düzenlemesi onu eski yerinden ya da üstüne geldiği odadan yeniden algılardı). Eski kayıtlarda wb = 1.
const roomWbSig = r => strHash((r.pts || []).map(q => Math.round(q.x * 10) + ',' + Math.round(q.y * 10)).join(';'));
function roomWbSet(r) { r.wb = roomWbSig(r); }
const wbWarned = new Set(); // izleyemedi uyarısı oda başına bir kez (aralık kapanana kadar)
function followRooms() {
  const f = F(); if (!f || typeof document === 'undefined') return;
  for (const r of f.rooms || []) if (r.wb && r.wb !== 1 && r.wb !== roomWbSig(r)) { delete r.wb; wbWarned.delete(r.id); }
  const sig = wallSigOf(f), old = wallSig.get(f.id); wallSig.set(f.id, sig);
  if (old === undefined || old === sig) return;
  const rs = (f.rooms || []).filter(r => roomFollows(r, f)); if (!rs.length) return;
  const lost = [];
  for (const r of rs) { if (roomRedetect(r)) { roomWbSet(r); wbWarned.delete(r.id); } else if (!wbWarned.has(r.id)) { wbWarned.add(r.id); lost.push(r); } }
  if (lost.length) toast(L(`⚠ ${lost.map(r => '“' + r.name + '”').join(', ')} duvarlarını izleyemedi (aralık var ya da kapalı değil); eski köşeler korundu`, `⚠ ${lost.map(r => '“' + r.name + '”').join(', ')} could not follow its walls (a gap or not enclosed); the previous corners were kept`));
}

/* ---------- 3B zemin plakası: duvarların dış konturunu izleyen poligon (taşma yok) ---------- */
function rectPoly(b) { return [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }]; }
// maskelenmiş piksellerin dış kenarlarını kapalı poligonlar olarak döndürür
function traceMaskLoops(mask, cw, ch, x0, y0, res) {
  const V = cw + 1, edges = new Map(), add = (a, b) => { if (!edges.has(a)) edges.set(a, []); edges.get(a).push(b); };
  const inM = (x, y) => x >= 0 && y >= 0 && x < cw && y < ch && mask[y * cw + x];
  for (let i = 0; i < cw * ch; i++) {
    if (!mask[i]) continue;
    const x = i % cw, y = (i / cw) | 0;
    if (!inM(x, y - 1)) add(y * V + x, y * V + x + 1);
    if (!inM(x + 1, y)) add(y * V + x + 1, (y + 1) * V + x + 1);
    if (!inM(x, y + 1)) add((y + 1) * V + x + 1, (y + 1) * V + x);
    if (!inM(x - 1, y)) add((y + 1) * V + x, y * V + x);
  }
  const loops = [];
  while (edges.size) {
    const start = edges.keys().next().value, loop = [start];
    let cur = start;
    for (;;) {
      const arr = edges.get(cur); if (!arr) break;
      const nxt = arr.pop(); if (!arr.length) edges.delete(cur);
      if (nxt === start) break;
      loop.push(nxt); cur = nxt;
      if (loop.length > 400000) break;
    }
    if (loop.length > 3) loops.push(loop.map(k => ({ x: x0 + (k % V) * res, y: y0 + Math.floor(k / V) * res })));
  }
  return loops;
}
function slabPolys(f) {
  /* Bellek (#108): iz raster'dan çıkarılır (büyük katta ~30 ms) ve 3B kurulumu her düzenlemede bütün katlar için yeniden isterdi.
     Sonuç yalnızca duvar uçlarına ve kalınlığa bağlıdır; içerik anahtarıyla saklanır, böylece yalnızca duvarı değişen kat
     yeniden hesaplanır (geri al / gizli katman kopyaları da bulur). Çağırana her zaman taze kopya verilir. */
  if (f.noSlab) return []; // kat döşemesi kapalı: 3B, kesit / görünüş ve gerçekçi görünüm otomatik plakayı çizmez
  if (!f.walls.length) {
    // serbest döşeme / boşluk kendi başına plaka sayılmaz: yalnızca onlardan oluşan katta otomatik plaka yok
    const b = contentBounds(Object.assign({}, f, { slabs: [], voids: [], drafts: [] })); // 2B çizim (#83) 3B'de plaka da üretmez
    return b ? [rectPoly(b)] : [];
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const w of f.walls) for (const q of [w.a, w.b]) {
    x0 = Math.min(x0, q.x - w.t / 2); y0 = Math.min(y0, q.y - w.t / 2);
    x1 = Math.max(x1, q.x + w.t / 2); y1 = Math.max(y1, q.y + w.t / 2);
  }
  const W = x1 - x0, H = y1 - y0;
  if (W <= 0 || H <= 0) return [];
  const memo = slabPolys.memo || (slabPolys.memo = new Map()), copy = ps => ps.map(p => p.map(q => ({ x: q.x, y: q.y })));
  let key = ''; for (const w of f.walls) key += w.a.x + ',' + w.a.y + ',' + w.b.x + ',' + w.b.y + ',' + w.t + ';';
  const hit = memo.get(key); if (hit) { memo.delete(key); memo.set(key, hit); return copy(hit); } // en son kullanılan sona
  const M = 40, res = Math.max(2, Math.min(6, Math.max(W, H) / 300));
  const cw = Math.ceil((W + 2 * M) / res), ch = Math.ceil((H + 2 * M) / res), N = cw * ch;
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d', { willReadFrequently: true }); // CPU okuması: GPU geri okuma beklemesi yok (#106)
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff';
  for (const w of f.walls) {
    ctx.lineWidth = Math.max(1, w.t / res);
    ctx.beginPath();
    ctx.moveTo((w.a.x - x0 + M) / res, (w.a.y - y0 + M) / res);
    ctx.lineTo((w.b.x - x0 + M) / res, (w.b.y - y0 + M) / res);
    ctx.stroke();
  }
  const id = ctx.getImageData(0, 0, cw, ch).data;
  const free = i => id[i * 4] < 128; // siyah piksel = boş alan
  // dış sınır flood-fill
  const outside = new Uint8Array(N), st = [];
  for (let x = 0; x < cw; x++) { if (free(x)) { outside[x] = 1; st.push(x); } const b = (ch - 1) * cw + x; if (free(b)) { outside[b] = 1; st.push(b); } }
  for (let y = 0; y < ch; y++) { const l = y * cw; if (free(l)) { outside[l] = 1; st.push(l); } const r = y * cw + cw - 1; if (free(r)) { outside[r] = 1; st.push(r); } }
  while (st.length) {
    const i = st.pop(), x = i % cw, y = (i / cw) | 0;
    if (x > 0 && free(i - 1) && !outside[i - 1]) { outside[i - 1] = 1; st.push(i - 1); }
    if (x < cw - 1 && free(i + 1) && !outside[i + 1]) { outside[i + 1] = 1; st.push(i + 1); }
    if (y > 0 && free(i - cw) && !outside[i - cw]) { outside[i - cw] = 1; st.push(i - cw); }
    if (y < ch - 1 && free(i + cw) && !outside[i + cw]) { outside[i + cw] = 1; st.push(i + cw); }
  }
  // plaka = duvarlar + duvarların çevrelediği boş alanlar.
  // Açık planda yalnızca duvar izi kalır; böylece dikdörtgen bbox taşması olmaz.
  const mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) mask[i] = (!free(i) || !outside[i]) ? 1 : 0;
  const loops = traceMaskLoops(mask, cw, ch, x0 - M, y0 - M, res), out = [];
  for (const loop of loops) {
    if (Math.abs(polyArea(loop)) < 100) continue; // raster gürültüsü
    let pts = loop.filter((q, i) => {
      const pr = loop[(i - 1 + loop.length) % loop.length], nx = loop[(i + 1) % loop.length];
      return Math.abs((q.x - pr.x) * (nx.y - q.y) - (q.y - pr.y) * (nx.x - q.x)) > 1e-6;
    });
    pts = simplifyLoop(pts, res * 2.2);
    if (pts.length < 3) continue;
    out.push(pts.map(q => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 })));
  }
  memo.set(key, out); if (memo.size > 64) memo.delete(memo.keys().next().value);
  return copy(out);
}

/* ---------- Araçlar ---------- */
// köşe tıklayarak poligon çizen araçlar: oda, serbest döşeme (#22), döşeme boşluğu (#23)
const POLY_TOOLS = new Set(['poly', 'slab', 'void', 'zone', 'roofd']);
const TOOLS = [
  ['select', '↖', 'Seç', 'V', 'Select'], ['pan', '✋', 'Kaydır', 'H', 'Pan'], null,
  ['wall', '🧱', 'Duvar', 'W', 'Wall'], ['railing', '🛡', 'Korkuluk', 'Q', 'Railing'], ['rect', '⬜', 'Oda duvar', 'R', 'Rect Room'], ['room', '🏠', 'Oda algıla', 'O', 'Auto Room'], ['poly', '⬠', 'Oda çiz', 'P', 'Draw Room'], ['slab', '🔲', 'Döşeme', 'K', 'Slab'], ['void', '🕳️', 'Boşluk', 'Y', 'Void'], ['roofd', '🛖', 'Çatı çiz', '', 'Draw roof'], ['shape', '⬡', 'Şekil', 'S', 'Shapes'], null,
  ['door', '🚪', 'Kapı', 'D', 'Door'], ['window', '🪟', 'Pencere', 'N', 'Window'], ['furn', '🛋️', 'Mobilya', 'F', 'Furniture'], null,
  ['pen', '✏️', 'Kalem', 'B', 'Pen'], ['draft', '📐', 'Çizim', 'U', 'Draft'], ['dim', '📏', 'Ölçü', 'M', 'Dimension'], ['text', '🔤', 'Metin', 'T', 'Text'], ['note', '💬', 'Yorum', '', 'Comment'], ['eraser', '🧽', 'Sil', 'E', 'Eraser'], ['trim', '✂️', 'Kırp', 'X', 'Trim'], ['mirror', '🪞', 'Aynala', 'I', 'Mirror'], ['section', '🔪', 'Kesit', 'L', 'Section'], ['axis', '⊹', 'Aks', 'Z', 'Axis'], ['attach', '⌂', 'Yüzeye bağla', 'A', 'Attach to surface'], ['zone', '🌳', 'Dış zemin', '', 'Site zone'], ['terrain', '⛰', 'Arazi', '', 'Terrain'], ['calib', '⚖️', 'Ölçek', 'C', 'Calibrate'],
];
const HINTS = {
  select: 'Seç: duvar seçiliyken rakam yaz + Enter: yeni uzunluk • ölçü yazısına tıkla: uzunluğu düzenle • tıkla / kutu çiz • Shift: çoklu seçim • Ctrl+tık: alttaki nesne • sağ tık: buradaki nesneler & katman • sürükle: taşı • Del: sil',
  pan: 'Kaydır: sürükle • Tekerlek: yakınlaştır',
  wall: 'Duvar: tıkla ile başla, devam ettikçe zincir • rakam yaz + Enter: tam uzunluk • çift tık / Esc: bitir • Shift: yakalamayı kapat',
  railing: 'Korkuluk: duvar gibi çiz (tıkla, zincirle, rakam + Enter) • balkon / teras / merdiven boşluğu • stil ve yükseklik sağ panelden',
  rect: 'Dikdörtgen oda: köşeden köşeye sürükle (4 duvar + oda oluşturur)',
  room: 'Kapalı bir alanın içine tıkla: oda otomatik algılanır (alan ve ölçüler hesaplanır)',
  poly: 'Oda çiz: köşelere tıkla • ilk noktaya tıkla / Enter: tamamla • Esc: iptal',
  slab: 'Döşeme: balkon / teras köşelerine tıkla (duvar gerekmez) • ilk noktaya tıkla / Enter: tamamla • sürükle: dikdörtgen • Esc: iptal',
  void: 'Boşluk: merdiven boşluğu / şaft köşelerine tıkla • ilk noktaya tıkla / Enter: tamamla • sürükle: dikdörtgen • 3B\'de döşemeyi deler',
  shape: 'Şekil: tür ve modu üstteki çubuktan seç • Üçgen/Dörtgen/Çokgen(N)/Elips: köşeden köşeye sürükle • Serbest: bas-sürükle-bırak • Nesne modu adlandırılabilir özel nesne, Duvar modu duvar silüesi çizer',
  place: 'Yerleştir: tıkla • R: döndür • Esc / sağ tık: bitir',
  draft: '2B çizim (3B görünümde yer almaz): üstten Çizgi / Çoklu çizgi / Dikdörtgen / Daire / Yay seç • tıkla tıkla çiz • sayı yaz + Enter: uzunluk / yarıçap (dikdörtgen: 300x200) • Enter / çift tık: bitir • Esc: iptal',
  pen: 'Kalem: serbest çiz (basılı tutup sürükle) • bırak → çizim tamamlanır • Shift: yakalamayı kapat',
  dim: 'Ölçü: iki noktaya tıkla',
  text: 'Metin eklemek için tıkla',
  note: 'Yorum: notu bırakmak istediğin yere tıkla • canlı odadaki herkes görür ve yanıtlar • çıktılara girmez',
  eraser: 'Silmek istediğin nesneye tıkla',
  trim: 'Kırp: kesişen duvarın taşan ucuna tıkla → kesişime kadar kırpılır (iki kesişim arasındaki parça da çıkarılabilir) • kırmızı = silinecek kısım',
  plotwin: 'Çıktı penceresi: yazdırılacak alanı köşeden köşeye sürükle • Esc: iptal',
  attach: 'Yüzeye bağla: 1) çatıya ya da eğik öğeye tıkla, 2) üstü bu yüzeyin eğimini izleyecek duvarlara tıkla • panelden ⌂✕ Düz yap • Esc: bitir',
  axis: 'Aks: aks çizgisinin iki ucuna tıkla • dikey akslar 1, 2, 3…, yatay akslar A, B, C… adını otomatik alır • duvarlar aks kesişimlerine yakalanır • panelden ⊞ aks ızgarası',
  section: 'Kesit: kesit çizgisinin iki ucuna tıkla • ok bakış yönünü gösterir • panelden yönü çevir, 3B kesit aç veya 2B kesit çizimini göster',
  mirror: 'Aynala: önce nesneleri seç, sonra ayna ekseninin iki noktasına tıkla • orijinali silmek isteyip istemediğin sorulur • Shift+H / Shift+V: yatay / dikey aynala',
  calib: 'Ölçek: arka plan görselinde bilinen iki noktaya tıkla, gerçek mesafeyi gir',
  roofd: 'Çatı çiz: sürükle = dikdörtgen çatı, ya da köşelere tıkla (Enter / ilk nokta: bitir) • duvar gerekmez; yükseklik altındaki duvarlardan gelir, panelden serbestçe değişir',
  zone: 'Dış zemin: arsa sınırı / yol / kaldırım / çim / avlu / çakıl / havuz köşelerine tıkla (sürükle: dikdörtgen) • ilk noktaya tıkla / Enter: tamamla • türü, kaplamayı, bordür ve çekme mesafesini sağ panelden seç',
  terrain: 'Arazi: boş yere tıkla = kot noktası ekle (o noktadaki arazi kotuyla) • noktayı sürükle = taşı • kotu sağ panelden yaz • Delete: seçili noktayı sil • Esc: bitir',
};
const HINTS_EN = {
  select: 'Select: with a wall selected type a number + Enter: new length • click a length label: edit it • click / drag box • Shift: multi-select • Ctrl+click: object underneath • right-click: objects here & layers • drag: move • Del: delete',
  pan: 'Pan: drag • Wheel: zoom in/out',
  wall: 'Wall: click to start & chain • type number + Enter: exact length (cm) • double-click / Esc: finish • Shift: disable snap',
  railing: 'Railing: draw like a wall (click, chain, number + Enter) • balconies, terraces, stair openings • style and height in the right panel',
  rect: 'Rect Room: drag corner to corner (creates 4 walls + room)',
  room: 'Click inside an enclosed area to auto-detect room & area',
  poly: 'Draw Room: click corners • click first point / Enter: finish • Esc: cancel',
  slab: 'Slab: click corners of a balcony / terrace (no walls needed) • click first point / Enter: finish • drag: rectangle • Esc: cancel',
  void: 'Void: click corners of a stairwell / shaft • click first point / Enter: finish • drag: rectangle • cuts the slab in 3D',
  shape: 'Shapes: pick type & mode in the top bar • Triangle/Quad/N-gon/Circle: drag corner to corner • Free: hold-drag-release • Object mode makes a nameable custom item, Walls mode draws wall outlines',
  place: 'Place: click • R: rotate / flip hinge • S: flip swing • Esc / right-click: finish',
  draft: '2D drafting (never shown in 3D): pick Line / Polyline / Rectangle / Circle / Arc above • click point by point • type a number + Enter: length / radius (rectangle: 300x200) • Enter / double-click: finish • Esc: cancel',
  pen: 'Pen: freehand draw (hold & drag) • release to finish the stroke • Shift: disable snap',
  dim: 'Dimension: click two points',
  text: 'Click to place a text label',
  note: 'Comment: click where the note belongs • everyone in a live room sees it and can reply • never printed',
  eraser: 'Click any object to delete it',
  trim: 'Trim: click the overhanging part of a crossing wall → it is cut back to the intersection (a piece between two crossings can be removed too) • red = part to remove',
  plotwin: 'Plot window: drag the area to print corner to corner • Esc: cancel',
  attach: 'Attach to surface: 1) click a roof or tilted item, 2) click the walls whose top should follow its slope • ⌂✕ Make flat in the panel • Esc: done',
  axis: 'Axis: click both ends of the axis line • vertical axes are named 1, 2, 3…, horizontal ones A, B, C… automatically • walls snap to axis crossings • ⊞ axis grid in the panel',
  section: 'Section: click both ends of the cut line • the arrows show the viewing direction • the panel flips it, cuts the 3D view or opens the 2D section drawing',
  mirror: 'Mirror: select objects first, then click two points of the mirror axis • you are asked whether to erase the originals • Shift+H / Shift+V: flip horizontal / vertical',
  calib: 'Calibrate: click two points with a known distance on the background image, then enter real distance',
  roofd: 'Draw roof: drag = a rectangular roof, or click its corners (Enter / first point: finish) • no walls needed; the height comes from the walls under it and can be changed freely in the panel',
  zone: 'Site zone: click the corners of a parcel / road / path / lawn / patio / gravel yard / pond (drag: rectangle) • click the first point / Enter: finish • pick its type, finish, curb and setback in the right panel',
  terrain: 'Terrain: click an empty spot = add a height point (at the terrain height there) • drag a point = move it • type its height in the right panel • Delete: remove the selected point • Esc: done',
};
function buildShapeBar() {
  const sh = ui.shape, b = (k, ic, lbl) => `<button class="sbtn ${sh.kind === k ? 'on' : ''}" data-sh="${k}" title="${lbl}"><span>${ic}</span><small>${lbl}</small></button>`,
    m = (k, ic, lbl) => `<button class="sbtn ${sh.mode === k ? 'on' : ''}" data-shmode="${k}" title="${lbl}"><span>${ic}</span><small>${lbl}</small></button>`;
  $('#shapeBar').innerHTML = b('tri', '△', L('Üçgen', 'Triangle')) + b('quad', '▢', L('Dörtgen', 'Quad'))
    + b('ngon', '⬠', L('Çokgen', 'N-gon')) + `<input type="number" data-shn min="3" max="24" step="1" value="${sh.n}" title="${L('Çokgen kenar sayısı', 'N-gon sides')}">`
    + b('circle', '◯', L('Elips / Daire', 'Circle')) + b('free', '✏️', L('Serbest', 'Free'))
    + `<i class="sdiv"></i>` + m('object', '🛋️', L('Nesne', 'Object')) + m('walls', '🧱', L('Duvar', 'Walls')) + m('void', '⬚', L('Boşluk', 'Void'));
}
$('#shapeBar').addEventListener('click', e => {
  const sk = e.target.closest('[data-sh]'); if (sk) { ui.shape.kind = sk.dataset.sh; buildShapeBar(); return; }
  const dw = e.target.closest('[data-dw]'); if (dw) { // çizgi kalınlığı: sonraki çizgiler + seçili 2B çizim çizgileri
    const w = +dw.dataset.dw; draftUi().w = w; const ds = selObjs().filter(x => x.kind === 'draft');
    if (ds.length) { ds.forEach(x => { x.o.w = w; }); commit(); refresh(); } buildDraftBar(); return;
  }
  const dm = e.target.closest('[data-dm]'); if (dm) { draftUi().mode = dm.dataset.dm; ui.dr = null; ui.typed = ''; buildDraftBar(); render(); return; }
  const sm = e.target.closest('[data-shmode]'); if (sm) { ui.shape.mode = sm.dataset.shmode; buildShapeBar(); }
});
$('#shapeBar').addEventListener('change', e => { const t = e.target; if (t.dataset.shn != null) { ui.shape.n = clamp(Math.round(+t.value) || 6, 3, 24); t.value = ui.shape.n; } });
function buildTools() {
  $('#tools').innerHTML = TOOLS.map(t => {
    if (!t) return '<div class="tdiv"></div>';
    const lbl = isEN() ? t[4] : t[2];
    return `<button class="tool" data-tool="${t[0]}" title="${lbl}${t[3] ? ` (${t[3]})` : ''}"><span>${t[1]}</span><small>${lbl}</small></button>`;
  }).join('');
}
function updateTools() {
  if (ui.view3d && T3 && T3.scene) arrows3D(); // boyut okları yalnızca seçim aracında
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === ui.btn));
  $('#hud').textContent = ui.view3d
    ? (tool === 'place' && placing ? L('3B yerleştirme: Tık: yerleştir • R: döndür • Shift: serbest • Sürükle: döndür / bak • Esc: bitir • ', '3D placing: Click: place • R: rotate • Shift: free • Drag: orbit / look • Esc: done • ')
      : fp3DOn() ? ((isEN() ? HINTS_EN : HINTS)[ui.btn === 'railing' ? 'railing' : tool] || '') + L(' • Sağ sürükle: kaydır • Esc: aracı bitir • ', ' • Right-drag: pan • Esc: end tool • ') : '') + L('3B Gezinme: WASD / Oklar: Hareket • Q/E: Yükseklik • Shift: Hızlı • Fare: Döndür / Yakınlaştır • Ctrl+Z: Geri al • Del: Sil • Esc: Seçimi temizle', '3D View: WASD / Arrows: Move • Q/E: Up/Down • Shift: Fast • Mouse: Orbit / Zoom • Ctrl+Z: Undo • Del: Delete • Esc: Deselect')
    : ((isEN() ? HINTS_EN : HINTS)[ui.btn === 'railing' ? 'railing' : tool] || '');
  $('#hud').style.display = ui.viewElev ? 'none' : '';
  cv.style.cursor = tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
  document.querySelectorAll('#items .item').forEach(el => el.classList.toggle('on', !!placing && el.dataset.id === (el.dataset.type === 'pre' || el.dataset.type === 'store' ? placing.def.preset : !placing.def.preset && placing.def.id)));
  const bar = $('#shapeBar'), showShape = (tool === 'shape' || tool === 'draft'), was = bar.dataset.on === '1';
  bar.style.display = showShape ? 'flex' : 'none';
  bar.dataset.on = showShape ? '1' : '0';
  if (showShape) tool === 'draft' ? buildDraftBar() : buildShapeBar();
  syncTouchBar();
}
const FP3D_2D_ONLY = new Set(['calib', 'plotwin', 'terrain', 'note']); // 3B'de anlamı olmayan araçlar (altlık görseli / kağıt penceresi)
let fp3DPick = null; // 3B'den iletilen olay sırasında ışının kestiği nesne kimlikleri (idsAt / pickDataId bunları döndürür)
function setTool(t) {
  ui.draw = null; ui.typed = ''; ui.dimStart = null; ui.polyPts = null; ui.calib = null; ui.drag = null; ui.pen = null; ui.mAxis = null; ui.secStart = null; ui.dr = null; ui.attRef = null;
  ui.btn = t; placing = null; stopWalkPick();
  if (t === 'attach') { const r = selObjs().find(x => x.kind === 'furn' && surfFaces(x.o).length); if (r) ui.attRef = r.o.id; toast(r ? L('2/2: Bu yüzeye göre şekillenecek duvarlara tıkla', '2/2: Click the walls to shape to this surface') : L('1/2: Önce çatıya ya da eğik bir öğeye tıkla', '1/2: Click a roof or tilted item first')); }
  if (t === 'mirror' && !selObjs().some(x => XFORM_KINDS.has(x.kind))) toast(L('Aynalamak için önce nesneleri seç', 'Select the objects to mirror first'));
  if (t === 'door') { placing = { type: 'op', def: OPDEF.door, rot: 0 }; tool = 'place'; }
  else if (t === 'window') { placing = { type: 'op', def: OPDEF.window, rot: 0 }; tool = 'place'; }
  else if (t === 'furn') { ui.cat = ui.cat === 0 ? 1 : ui.cat; buildLib(); tool = 'select'; ui.btn = 'select'; if (libHidden()) toggleDrawer('lib', true); else $('#search').focus(); toast(L('Kütüphaneden bir mobilya seç', 'Pick a furniture item from the library')); }
  else if (t === 'railing') tool = 'wall'; // korkuluk aracı = duvar aracı (aynı yakalama / uzunluk yazma), yeni parçalar korkuluk olur
  else tool = t;
  // sol çubuktaki araçlar 3B'de de çalışır: tıklar zemin / yüzey ışınıyla plan noktasına çevrilip 2B araç koduna iletilir (fp3D*);
  // yalnızca 2B altlığa bağlı olanlar (ölçek kalibrasyonu, çıktı penceresi seçimi) 2B'ye döner
  if (ui.view3d && FP3D_2D_ONLY.has(t)) show3D(false);
  if (ui.viewElev && t !== 'select' && t !== 'pan') showElev(false);
  ui.ghost = null; place3DSync();
  updateTools(); render(); fp3DPreview();
}
function startPlace(type, def) {
  ui.draw = null; placing = { type, def, rot: 0, flip: def.flip || 0 }; tool = 'place'; ui.btn = type === 'op' ? (def.id.startsWith('w') ? 'window' : 'door') : null;
  if (document.body.classList.contains('lib-open')) { toggleDrawer('lib', false); if (!ui.view3d) toast(L('Plana dokun ve yerleştir', 'Tap the plan to place it')); } // çekmece kapanır: plana dokunarak yerleştirilir
  ui.ghost = null; place3DSync(); // 3B'de kalınır: hayalet imleçle gezer, tık = yerleştir
  if (type === 'furn' && def.k === 'stairs') toast(L('🪜 Kapının önüne ya da iki duvarın arasına götür: kendiliğinden hizalanır • R: yönü çevir • S: genişlik ', '🪜 Move it to a door or between two walls: it lines up by itself • R: reverse • S: width ') + (stairWidthMode() === 'fit' ? L('(boşluğa eşit)', '(fit to space)') : L('(serbest)', '(free)')));
  else if (ui.view3d) toast(L('3B: zemine tıkla ve yerleştir • R: döndür • Esc: bitir', '3D: click to place • R: rotate • Esc: done'));
  updateTools(); render();
}

/* ---------- Önizleme ---------- */
// Yakalama işaretleri: ▲ orta nokta, ⨁ merkez, ◇ alt kat izdüşümü (#25, #26)
const SNAP_HINT_TOOLS = new Set(['wall', 'rect', 'poly', 'slab', 'void', 'dim', 'place']);
function snapGlyph(q, C, z, label, op = 1) {
  const { x, y } = q, sw = 1.6 / z, pe = 'pointer-events="none"';
  let s = '', col, txt;
  if (q.hit === 'mid') {
    col = C.lt ? '#0891b2' : '#22d3ee'; txt = L('Orta nokta', 'Midpoint');
    s = `<polygon points="${x},${y - 7 / z} ${x - 6 / z},${y + 4.5 / z} ${x + 6 / z},${y + 4.5 / z}" fill="${col}" fill-opacity=".35" stroke="${col}" stroke-width="${sw}" ${pe}/>`;
  } else if (q.hit === 'center') {
    col = '#10b981'; txt = L('Merkez', 'Center');
    s = `<g stroke="${col}" stroke-width="${sw}" fill="none" ${pe}><circle cx="${x}" cy="${y}" r="${6 / z}"/><line x1="${x - 10 / z}" y1="${y}" x2="${x + 10 / z}" y2="${y}"/><line x1="${x}" y1="${y - 10 / z}" x2="${x}" y2="${y + 10 / z}"/></g>`;
  } else if (q.hit === 'under') {
    col = C.lt ? '#9333ea' : '#c084fc'; txt = L('Alt kat', 'Underlay');
    s = `<rect x="${x - 6 / z}" y="${y - 6 / z}" width="${12 / z}" height="${12 / z}" transform="rotate(45 ${x} ${y})" fill="none" stroke="${col}" stroke-width="${sw}" ${pe}/>`;
  } else return '';
  if (label) s += `<text x="${x + 10 / z}" y="${y - 10 / z}" font-size="${11 / z}" font-weight="600" fill="${col}" stroke="${C.halo}" stroke-width="${3 / z}" paint-order="stroke" ${pe}>${txt}</text>`;
  return op < 1 ? `<g opacity="${op}">${s}</g>` : s;
}
function drawPreview() {
  if (ui.view3d && T3) { fp3DPreview(); return; } // 3B: önizleme sahnede çizilir (2B katmanı gizli)
  const C = pal(), ac = C.accent, g = $('#gPv'), z = view.z, cur = ui.cur; let s = '';
  const lbl = (x, y, t) => `<text x="${x}" y="${y}" font-size="${13 / z}" font-weight="700" fill="${C.text}" stroke="${C.halo}" stroke-width="${3.5 / z}" paint-order="stroke" text-anchor="middle" pointer-events="none">${t}</text>`;
  if (tool === 'trim' && ui.raw) {
    const hit = wallNear(ui.raw, Math.max(10 / z, 4)), pl = hit && trimPlan(hit.w, ui.raw);
    if (pl) {
      const p0 = wallPt(hit.w, pl.lo), p1 = wallPt(hit.w, pl.hi);
      s += `<line x1="${p0.x}" y1="${p0.y}" x2="${p1.x}" y2="${p1.y}" stroke="#ef4444" stroke-opacity=".55" stroke-width="${hit.w.t + 4 / z}" pointer-events="none"/>`;
      for (const q of [p0, p1]) s += `<circle cx="${q.x}" cy="${q.y}" r="${5 / z}" fill="#ef4444" pointer-events="none"/>`;
    }
  }
  if (cur && cur.guides && cur.guides.length && (ui.drag || tool !== 'select')) {
    // nokta takibi ve taşıma eksen kılavuzları (#16, #242): pal() renkleri
    const gc = C.guide || C.accent;
    for (const gd of cur.guides) {
      if (gd.kind === 'axis' && gd.to) {
        s += `<line x1="${gd.from.x}" y1="${gd.from.y}" x2="${gd.to.x}" y2="${gd.to.y}" stroke="${ac}" stroke-opacity=".85" stroke-width="${1.6 / z}" stroke-dasharray="${7 / z} ${4 / z}" pointer-events="none"/>`;
        s += `<circle cx="${cur.x}" cy="${cur.y}" r="${5 / z}" fill="none" stroke="${ac}" stroke-width="${1.6 / z}" pointer-events="none"/>`;
      } else {
        const to = gd.to || cur;
        s += `<line x1="${gd.from.x}" y1="${gd.from.y}" x2="${to.x}" y2="${to.y}" stroke="${gc}" stroke-width="${1.3 / z}" stroke-dasharray="${5 / z} ${4 / z}" pointer-events="none"/>`;
        s += `<circle cx="${gd.from.x}" cy="${gd.from.y}" r="${(gd.kind === 'orig' ? 4 : 5) / z}" fill="none" stroke="${gc}" stroke-width="${1.6 / z}" pointer-events="none"/>`;
      }
    }
  }
  if (tool === 'draft' && ui.dr && ui.dr.pts.length && cur) {
    // 2B çizim önizlemesi (#83): son noktadan imlece şekil + ölçü etiketi
    const m = draftUi().mode, ps = ui.dr.pts, a = ps[ps.length - 1]; let o, t = '';
    if (m === 'rect') { o = { shape: 'pline', closed: true, pts: draftRect(a, cur) }; t = `${fmtLen(Math.abs(cur.x - a.x))} × ${fmtLen(Math.abs(cur.y - a.y))}`; }
    else if (m === 'circle') { o = { shape: 'circle', pts: [a, cur] }; t = 'R ' + fmtLen(dist(a, cur)); }
    else if (m === 'arc') o = ps.length > 1 ? { shape: 'arc', pts: [ps[0], ps[1], cur] } : { shape: 'pline', pts: [a, cur] };
    else { o = { shape: 'pline', pts: [...ps, cur] }; t = `${fmtLen(dist(a, cur))}  •  ${Math.round((Math.atan2(a.y - cur.y, cur.x - a.x) * 180 / Math.PI + 360) % 360)}°`; }
    const dd = draftPathD(o);
    if (dd) s += `<path d="${dd}" fill="none" stroke="${ac}" stroke-width="${2 / z}" stroke-dasharray="${6 / z} ${4 / z}" pointer-events="none"/>`;
    if (ui.typed) t = `[${ui.typed}${typedUnit()}]`;
    if (t) s += lbl((a.x + cur.x) / 2, (a.y + cur.y) / 2 - 10 / z, t);
  }
  if (cur && cur.hit === 'end') s += `<circle cx="${cur.x}" cy="${cur.y}" r="${8 / z}" fill="none" stroke="#10b981" stroke-width="${2 / z}"/>`;
  if (cur && cur.hit && cur.hit !== 'end') s += snapGlyph(cur, C, z, true);
  else if (ui.snap && !ui.shift && ui.raw && SNAP_HINT_TOOLS.has(tool)) {
    // çizim/yerleştirme sırasında imlecin altındaki odanın merkezini silik göster (#25)
    const rm = F().rooms.find(r => r.pts.length > 2 && pointInPoly(ui.raw, r.pts));
    if (rm) s += snapGlyph({ ...polyCentroid(rm.pts), hit: 'center' }, C, z, false, .45);
  }
  if (ui.lenTyped && tool === 'select' && sel.length === 1) {
    const fw = find(sel[0]);
    if (fw && fw.kind === 'wall') { const w = fw.o; s += lbl((w.a.x + w.b.x) / 2, (w.a.y + w.b.y) / 2 - w.t / 2 - 22 / z, `[${ui.lenTyped}${typedUnit()}] ↵`); }
  }
  if (cur && cur.typed) s += lbl(cur.x, cur.y - 18 / z, `[${cur.typed} cm]`);
  if (tool === 'wall' && cur) {
    if (ui.draw) {
      const a = ui.draw.start;
      s += `<line x1="${a.x}" y1="${a.y}" x2="${cur.x}" y2="${cur.y}" stroke="${ac}" stroke-opacity=".65" stroke-width="${P.wallT}" stroke-linecap="square"/>`;
      const L = dist(a, cur), ang = (Math.atan2(cur.y - a.y, cur.x - a.x) * 180 / Math.PI + 360) % 360;
      s += lbl((a.x + cur.x) / 2, (a.y + cur.y) / 2 - P.wallT / 2 - 8 / z, ui.typed ? `[${ui.typed}${typedUnit()}]` : `${fmtLen(L)}  •  ${Math.round(ang)}°`);
      s += `<circle cx="${a.x}" cy="${a.y}" r="${4 / z}" fill="${ac}"/>`;
    } else s += `<circle cx="${cur.x}" cy="${cur.y}" r="${4 / z}" fill="${ac}"/>`;
  }
  const d = ui.drag;
  if (d && d.type === 'rect' && cur) {
    const x0 = Math.min(d.start.x, cur.x), y0 = Math.min(d.start.y, cur.y), w = Math.abs(cur.x - d.start.x), h = Math.abs(cur.y - d.start.y);
    s += `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${ac}" fill-opacity=".1" stroke="${ac}" stroke-width="${P.wallT}" stroke-opacity=".55"/>`;
    s += lbl(x0 + w / 2, y0 - P.wallT / 2 - 8 / z, `${fmtLen(w)} × ${fmtLen(h)} = ${fmtArea(w * h)}`);
  }
  if (d && d.type === 'prect' && cur) {
    const x0 = Math.min(d.start.x, cur.x), y0 = Math.min(d.start.y, cur.y), w = Math.abs(cur.x - d.start.x), h = Math.abs(cur.y - d.start.y);
    s += `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${ac}" fill-opacity=".12" stroke="${ac}" stroke-width="${2 / z}" stroke-dasharray="${6 / z} ${3 / z}"/>`;
    if (w > 10 && h > 10) s += lbl(x0 + w / 2, y0 - 10 / z, `${fmtLen(w)} × ${fmtLen(h)} = ${fmtArea(w * h)}`);
  }
  if (d && d.type === 'plotbox') {
    const x0 = Math.min(d.start.x, d.cur.x), y0 = Math.min(d.start.y, d.cur.y), w = Math.abs(d.cur.x - d.start.x), h = Math.abs(d.cur.y - d.start.y);
    s += `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${ac}" fill-opacity=".06" stroke="${ac}" stroke-width="${2 / z}" stroke-dasharray="${10 / z} ${5 / z}"/>` + lbl(x0 + w / 2, y0 - 10 / z, L('Çıktı alanı', 'Plot area') + ` ${fmtLen(w)} × ${fmtLen(h)}`);
  }
  if (d && d.type === 'box') {
    s += `<rect x="${Math.min(d.start.x, d.cur.x)}" y="${Math.min(d.start.y, d.cur.y)}" width="${Math.abs(d.cur.x - d.start.x)}" height="${Math.abs(d.cur.y - d.start.y)}" fill="${ac}" fill-opacity=".1" stroke="${ac}" stroke-width="${1.5 / z}" stroke-dasharray="${5 / z}"/>`;
  }
  if (POLY_TOOLS.has(tool) && ui.polyPts && cur) {
    const pts = [...ui.polyPts, cur];
    s += `<polygon points="${pts.map(p => p.x + ',' + p.y).join(' ')}" fill="${ac}" fill-opacity=".12" stroke="${ac}" stroke-width="${2 / z}"/>`;
    ui.polyPts.forEach(p => s += `<circle cx="${p.x}" cy="${p.y}" r="${4 / z}" fill="${ac}"/>`);
    if (pts.length > 2) s += lbl(cur.x, cur.y - 14 / z, fmtArea(polyArea(pts)));
  }
  if (tool === 'dim' && ui.dimStart && cur) s += `<line x1="${ui.dimStart.x}" y1="${ui.dimStart.y}" x2="${cur.x}" y2="${cur.y}" stroke="#0f766e" stroke-width="${2 / z}" stroke-dasharray="${5 / z}"/>` + lbl((ui.dimStart.x + cur.x) / 2, (ui.dimStart.y + cur.y) / 2 - 8 / z, fmtLen(dist(ui.dimStart, cur)));
  if (tool === 'axis' && ui.secStart && cur && dist(ui.secStart, cur) > 1) s += axisSvg({ id: 'pv', name: nextAxisName(ui.secStart, cur), a: ui.secStart, b: cur }, false);
  if (tool === 'section' && ui.secStart && cur && dist(ui.secStart, cur) > 1) s += sectionSvg({ id: 'pv', name: nextSectionName(), a: ui.secStart, b: cur, dir: 1 }, false);
  if (tool === 'mirror' && ui.mAxis && cur && dist(ui.mAxis, cur) > 1) {
    // ayna ekseni + seçimin yansımış silüeti (#28)
    const a = ui.mAxis, l = dist(a, cur), u = { x: (cur.x - a.x) / l, y: (cur.y - a.y) / l }, ext = 5000;
    s += `<line x1="${a.x - u.x * ext}" y1="${a.y - u.y * ext}" x2="${a.x + u.x * ext}" y2="${a.y + u.y * ext}" stroke="${ac}" stroke-width="${1.5 / z}" stroke-dasharray="${10 / z} ${4 / z} ${2 / z} ${4 / z}" pointer-events="none"/>`;
    const ghost = selObjs().filter(x => XFORM_KINDS.has(x.kind)).map(({ kind, o }) => ({ kind, o: JSON.parse(JSON.stringify(o)) }));
    mirrorObjs(ghost, a, u, () => []);
    for (const { kind, o } of ghost) {
      const pts = AB_KINDS.has(kind) ? [o.a, o.b] : kind === 'furn' ? furnCorners(o) : PTS_KINDS.has(kind) ? o.pts : null;
      if (pts) s += `<poly${AB_KINDS.has(kind) || kind === 'sketch' ? 'line' : 'gon'} points="${pts.map(p => p.x + ',' + p.y).join(' ')}" fill="${ac}" fill-opacity=".08" stroke="${ac}" stroke-width="${kind === 'wall' ? o.t : 2 / z}" stroke-opacity=".45" pointer-events="none"/>`;
      else if (kind === 'text') s += `<circle cx="${o.x}" cy="${o.y}" r="${4 / z}" fill="${ac}" pointer-events="none"/>`;
    }
    s += `<circle cx="${a.x}" cy="${a.y}" r="${4 / z}" fill="${ac}" pointer-events="none"/>`;
  }
  if (tool === 'calib' && ui.calib && cur) s += `<line x1="${ui.calib.x}" y1="${ui.calib.y}" x2="${cur.x}" y2="${cur.y}" stroke="#e11d48" stroke-width="${2 / z}"/>`;
  // yalnızca çizim / sürükleme sürerken (iptal sonrası eski işaret kalmasın)
  if (cur && cur.guide2 && (ui.drag || ui.draw || ui.secStart || ui.dimStart || ui.calib || ui.mAxis || (ui.polyPts && ui.polyPts.length) || (ui.dr && ui.dr.pts && ui.dr.pts.length))) {
    // dik / paralel çizim kılavuzları: pal().guide rengiyle köşe işareti veya "∥" etiketi
    const g2 = cur.guide2, at = g2.at, rw = at && F().walls.find(w => w.id === g2.ref), gc = C.guide || C.accent;
    if (rw) {
      const nl = dist(at, cur), wl = dist(rw.a, rw.b);
      if (nl > 1 && wl > 1) {
        const ux = (cur.x - at.x) / nl, uy = (cur.y - at.y) / nl;
        if (g2.kind === 'perp') {
          let vx = (rw.b.x - rw.a.x) / wl, vy = (rw.b.y - rw.a.y) / wl;
          if ((rw.a.x + rw.b.x) / 2 - at.x !== 0 || (rw.a.y + rw.b.y) / 2 - at.y !== 0) {
            if (((rw.a.x + rw.b.x) / 2 - at.x) * vx + ((rw.a.y + rw.b.y) / 2 - at.y) * vy < 0) { vx = -vx; vy = -vy; }
          }
          const sz = 12 / z, p1x = at.x + ux * sz, p1y = at.y + uy * sz, p2x = p1x + vx * sz, p2y = p1y + vy * sz, p3x = at.x + vx * sz, p3y = at.y + vy * sz;
          s += `<polyline points="${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y}" fill="none" stroke="${gc}" stroke-width="${1.6 / z}" pointer-events="none"/>`;
        } else if (g2.kind === 'par') {
          let nx = -uy, ny = ux;
          if (ny < 0 || (Math.abs(ny) < 1e-6 && nx < 0)) { nx = -nx; ny = -ny; }
          const off = (tool === 'wall' ? P.wallT / 2 : 0) + 14 / z;
          const lx = (at.x + cur.x) / 2 + nx * off, ly = (at.y + cur.y) / 2 + ny * off;
          s += `<line x1="${rw.a.x}" y1="${rw.a.y}" x2="${rw.b.x}" y2="${rw.b.y}" stroke="${gc}" stroke-width="${1.3 / z}" stroke-dasharray="${5 / z} ${4 / z}" pointer-events="none"/>`;
          s += `<text x="${lx}" y="${ly}" font-size="${13 / z}" font-weight="700" fill="${gc}" stroke="${C.halo}" stroke-width="${3 / z}" paint-order="stroke" text-anchor="middle" dominant-baseline="central" pointer-events="none">∥</text>`;
        }
      }
    }
  }
  if ((tool === 'pen' || tool === 'shape') && ui.pen) {
    const pts = ui.pen.pts.concat(ui.raw ? [{ x: ui.raw.x, y: ui.raw.y }] : []);
    if (pts.length > 1) s += `<polyline points="${pts.map(p => p.x + ',' + p.y).join(' ')}" fill="none" stroke="${ac}" stroke-opacity=".7" stroke-width="${Math.max(2 / z, 4)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (tool === 'shape' && d && d.type === 'shape' && d.cur) {
    const pts = shapePts(ui.shape.kind, ui.shape.n, d.start, d.cur), sw = Math.abs(d.cur.x - d.start.x), sh = Math.abs(d.cur.y - d.start.y);
    s += `<polygon points="${pts.map(p => p.x + ',' + p.y).join(' ')}" fill="${ac}" fill-opacity=".12" stroke="${ac}" stroke-width="${P.wallT / 2}" stroke-opacity=".65"/>`;
    s += lbl((d.start.x + d.cur.x) / 2, Math.min(d.start.y, d.cur.y) - P.wallT / 2 - 8 / z, `${fmtLen(sw)} × ${fmtLen(sh)}`);
  }
  if (tool === 'place' && placing && ui.raw) {
    if (placing.type === 'furn') {
      const f = ui.ghost; if (f) s += `<g opacity=".65" pointer-events="none">${furnSvg(f, false)}</g>`;
    } else if (ui.ghost) {
      s += `<g opacity=".7" pointer-events="none">${opSvg(ui.ghost, false)}</g>`;
    }
  }
  if (d && d.type === 'handle' && d.h && d.h[0] === 'c' && d.anchor) {
    const ax = d.anchor.x, ay = d.anchor.y, ar = 6 / z, cr = 10 / z, ac2 = d.oneSided ? '#10b981' : '#f59e0b';
    s += `<circle cx="${ax}" cy="${ay}" r="${ar}" fill="${ac2}" fill-opacity=".25" stroke="${ac2}" stroke-width="${2 / z}" pointer-events="none"/>`
      + `<path d="M${ax - cr} ${ay}H${ax + cr}M${ax} ${ay - cr}V${ay + cr}" stroke="${ac2}" stroke-width="${1.5 / z}" pointer-events="none"/>`;
  }
  if (typeof collabOverlaySvg === 'function') s += collabOverlaySvg(C, z);
  g.innerHTML = s;
}
function updateGhost() {
  ui.ghost = null; if (tool !== 'place' || !placing || !ui.raw) return;
  const p = ui.raw;
  if (placing.type === 'furn') {
    const f = mkFurn(placing.def, 0, 0, placing.rot);
    if (f.k === 'stairs' && placing.def.id === 'stairs' && !placing.def.extra) stairDefaults(f); // kütüphane merdiveni bir üst kata ulaşır
    const g = ui.snap && !ui.shift, sp = g ? snapToGrid(p) : p;
    f.x = sp.x; f.y = sp.y;
    // merdiven: kapıya / iki duvar arasına hizalan (R = ters yön); olmazsa diğer eşyalar gibi
    if (f.k === 'stairs' && g) { const hit = stairSnap(f, p, { rev: Math.round((placing.rot || 0) / 90) % 2 === 1 }); if (hit) { ui.cur = null; ui.ghost = f; return; } }
    const c = g && nearCenter(p, ui.view3d ? 25 : 18 / view.z); // oda / grup merkezine kilitlen (#25), yoksa duvara yapış (3B: sabit 25 cm)
    if (c) { f.x = c.x; f.y = c.y; ui.cur = { x: c.x, y: c.y, hit: 'center' }; }
    else if (!ui.shift) magnet(f);
    ui.ghost = f;
  } else {
    const n = wallNear(p, 45, isGateCard(placing.def) ? isLowWall : null); if (!n) return;
    const { w, pr } = n, L = wallLen(w), u = n.u || { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    const op = mkOp(placing.def, w, pr.t * L); op.id = 'ghost';
    const side = ((p.x - pr.q.x) * -u.y + (p.y - pr.q.y) * u.x) >= 0 ? 1 : -1; op.side = placing.side || side;
    op.flip = placing.flip || 0;
    ui.ghost = op;
    if (ui.snap && !ui.shift) op.d = clamp(rnd(op.d, 5), Math.min(op.w / 2, L / 2), Math.max(L - op.w / 2, L / 2));
    // diğer açıklıklarla çakışma kontrolü sadece görsel olarak yapılmaz
  }
}

