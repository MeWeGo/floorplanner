'use strict';

/* ---------- Görünüm ---------- */
const cv = $('#cv');
function svgSize() { const r = cv.getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left, t: r.top }; }
function w2s(p) { return { x: p.x * view.z + view.x, y: p.y * view.z + view.y }; }
function wpos(e) { if (e.fpPt) return { x: e.fpPt.x, y: e.fpPt.y }; /* 3B'den iletilen olay: plan noktası ışından gelir */ const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.z, y: (e.clientY - r.top - view.y) / view.z }; }
/* Aynı değeri yeniden yazmak bile tarayıcıya "değişti" dedirtir: #world'ün transform'u her çizimde yeniden yazılınca tüm plan
   (desen dolguları dahil) her sürükleme karesinde baştan boyanıyordu. Değer aynıysa DOM'a dokunulmaz. */
function setAttrIf(el, k, v) { if (el && el.getAttribute(k) !== v) el.setAttribute(k, v); }
function setTextIf(el, v) { if (el && el.textContent !== v) el.textContent = v; }
function applyView() {
  const tf = `translate(${view.x} ${view.y}) scale(${view.z})`;
  setAttrIf($('#world'), 'transform', tf); setAttrIf($('#worldLive'), 'transform', tf); // #worldLive: sürükleme katmanı (dragLive)
  const pct = view.z * 100;
  setTextIf($('#zoomlbl'), (pct >= 10 ? Math.round(pct) : +pct.toFixed(1)) + '%');
  const gl = $('#gridlbl');
  if (gl) {
    const G = gridScale();
    setTextIf(gl, (P.gridType || 'square') === 'none' ? '' : L('Izgara', 'Grid') + ' ' + gridStepLabel(G.minor || G.major));
  }
  if (typeof collab !== 'undefined' && collab.room && collab.peers.size && !collab.followApplying && typeof collabSendPresence === 'function') collabSendPresence(false);
}
let zoomLimT = 0;
function zoomAt(f, sx, sy) {
  if (typeof collabStopFollow === 'function' && typeof collab !== 'undefined' && !collab.followApplying) collabStopFollow(true);
  const nz = clamp(view.z * f, MIN_ZOOM, MAX_ZOOM), wx = (sx - view.x) / view.z, wy = (sy - view.y) / view.z;
  if (nz === view.z && f !== 1 && Date.now() - zoomLimT > 2500) { // sınırda tekerlek boşa dönmesin: ne olduğunu söyle
    zoomLimT = Date.now();
    toast(f > 1 ? L('En yakın yakınlaştırma (1 mm = 4 px) · 0: sığdır', 'Maximum zoom (1 mm = 4 px) · 0: fit') : L('En uzak görünüm · 0: sığdır', 'Minimum zoom · 0: fit'));
  }
  view.z = nz; view.x = sx - wx * nz; view.y = sy - wy * nz; zoomPreview();
}
/* Yakınlaştırma önizlemesi: tekerlek / sıkıştırma sürerken katmanlar yeniden kurulmaz (büyük planda her adım tüm SVG'yi
   ayrıştırıp boyuyordu), yalnızca dönüşüm + ızgara güncellenir (kaydırma gibi); hareket ZOOM_SETTLE ms durunca tek bir tam
   çizim çizgi kalınlıklarını / yazı boylarını yeni yakınlığa göre keskinleştirir. */
const ZOOM_SETTLE = 140;
let zoomSettleT = 0;
function zoomPreview() {
  scheduleRender(false);
  clearTimeout(zoomSettleT);
  zoomSettleT = setTimeout(() => { zoomSettleT = 0; scheduleRender(true); }, ZOOM_SETTLE);
}
function fit() {
  if (ui.viewElev) { archFit(); return; }
  if (typeof collabStopFollow === 'function' && typeof collab !== 'undefined' && !collab.followApplying && !collab.applying) collabStopFollow(false);
  const s = svgSize(); let b = contentBounds();
  if (!b && P.bg) b = { x0: P.bg.x, y0: P.bg.y, x1: P.bg.x + P.bg.w, y1: P.bg.y + P.bg.h };
  if (!b) b = { x0: 0, y0: 0, x1: 1000, y1: 700 };
  const bw = Math.max(b.x1 - b.x0, 200), bh = Math.max(b.y1 - b.y0, 200);
  view.z = clamp(Math.min(s.w / bw, s.h / bh) * 0.8, MIN_ZOOM, 3);
  view.x = s.w / 2 - (b.x0 + b.x1) / 2 * view.z; view.y = s.h / 2 - (b.y0 + b.y1) / 2 * view.z;
  render();
}

/* ---------- Çizim (SVG) ---------- */
const isLight = () => document.documentElement.dataset.theme === 'light';
function pal(forceLight = ui.exporting) {
  const lt = forceLight || isLight();
  const ol = !!(ui && ui.outline);
  // Önbellek (#perf): pal() büyük planda çizim başına binlerce kez çağrılır; tema × çizgi görünümü × dışa aktarım başına tek sonuç bir kez kurulur (dondurulmuş, kimse değiştirmez).
  const key = (forceLight ? 'f' : lt ? 'l' : 'd') + (ol ? 'o' : ''), C = pal._c || (pal._c = Object.create(null));
  if (C[key]) return C[key];
  const paper = forceLight ? '#ffffff' : '#faf8f5';
  return (C[key] = Object.freeze(lt ? {
    lt: true, bg: paper, outline: ol, wall: '#181d24', stroke: '#475569', furnStroke: ol ? '#181d24' : '#334155',
    gMin: forceLight ? '#cbd5e1' : '#dcd6ca', gMaj: forceLight ? '#94a3b8' : '#b8b0a0', dotMaj: '#64748b',
    text: '#151921', sub: '#475569', halo: paper, accent: '#1d4ed8', guide: '#0891b2',
    dim: '#0f766e', glass: '#e0f2fe', swing: '#8696ab',
    roomOp: ol ? 0 : 0.55, furnOp: 1, wood: '#92400e', tile: '#475569', carpet: '#6b7280', marble: '#64748b', concrete: '#57534e', stone: '#78716c',
    grass: '#3f6212', water: '#0369a1', gravel: '#57534e', deck: '#7c4a1e', asphalt: '#1f2937',
    // CAD kalem tonları (#245): kolon / duvar koyu, açıklık orta, mobilya soluk gri, ölçü / aks açık gri; yazılar net (label)
    pen: { col: '#000000', wallHeavy: '#181d24', wall: '#181d24', wallLight: '#2b333e', op: '#323a46', stair: '#3d4654', slab: '#4b5563', furn: '#8a94a3', anno: '#a1aab7', label: '#1f2937' }
  } : {
    lt: false, bg: '#0b0f14', outline: ol, wall: '#d5dee8', stroke: '#94a3b8', furnStroke: ol ? '#cbd5e1' : '#161e29',
    gMin: '#161f2c', gMaj: '#243244', dotMaj: '#475569',
    text: '#e6edf5', sub: '#b8c5d6', halo: '#0b0f14', accent: '#d99b26', guide: '#22d3ee',
    dim: '#2dd4bf', glass: '#0369a1', swing: '#64748b',
    roomOp: ol ? 0 : 0.3, furnOp: 0.88, wood: '#d97706', tile: '#94a3b8', carpet: '#9ca3af', marble: '#cbd5e1', concrete: '#a8a29e', stone: '#a8a29e',
    grass: '#84cc16', water: '#38bdf8', gravel: '#d6d3d1', deck: '#f59e0b', asphalt: '#94a3b8',
    pen: { col: '#ffffff', wallHeavy: '#d5dee8', wall: '#d5dee8', wallLight: '#bac5d3', op: '#abb7c6', stair: '#9ba8b9', slab: '#8796aa', furn: '#66758a', anno: '#56657a', label: '#cbd5e1' }
  }));
}
/* ---------- Uyarlanan ızgara (issue #38) ----------
   Yakalama daima P.grid'e bağlıdır; burada yalnızca ÇİZİLEN aralık büyür.
   Uzaklaştıkça ana ızgara kademelenir (1 m → 2 m → 5 m → 10 m → 20 m →
   50 m → 100 m → 500 m …), alt ızgara ise ekranda okunamayacak kadar sıklaşınca
   gizlenir. Böylece kilometrelerce genişlikteki vaziyet planlarında tuval
   boş kalmaz ve ölçek duygusu korunur. */
const GRID_MINOR_PX = 6;    // alt çizgiler bundan sık olursa lekeye döner
const GRID_MAJOR_PX = 46;   // ana çizgiler en az bu kadar aralıkla çizilir
/** Çarpan merdiveni: 1 → 2 → 5 → 10 → 20 → 50 … (ana ızgara hep P.grid'in katı olur). */
function gridFactor(k) {
  const e = Math.floor(Math.log10(Math.max(k, 1))), p = Math.pow(10, e), n = k / p;
  return (n < 1.5 ? 2 : n < 3.5 ? 5 : n < 7.5 ? 10 : 20) * p;
}
/** O an ekranda çizilecek ızgara aralıkları (cm); minor = 0 → alt ızgara gizli. */
function gridScale(z = view.z) {
  const base = Math.max(1, +P.grid || 1);
  const minor = base * z >= GRID_MINOR_PX ? base : 0;
  // merdiven eski sabit ana aralıktan başlar (≥25 cm → 4–5 hücre, yoksa 1 m), böylece
  // normal yakınlıkta ızgara eskisi gibi görünür ve 25 cm adımda 1.25 m gibi tuhaf
  // aralıklar çıkmaz; 1 m P.grid'in katı değilse en yakın üst kata yuvarlanır
  const ms = base >= 100 ? base * 5 : base >= 25 ? base * 4 : 100 % base ? base * Math.ceil(100 / base) : 100;
  let f = 1, guard = 0;
  // ana çizgiler ekranda en az GRID_MAJOR_PX aralıkla çizilir
  while (ms * f * z < GRID_MAJOR_PX && guard++ < 24) f = gridFactor(f);
  const major = ms * f;
  return { minor, major, minorPx: minor * z, majorPx: major * z };
}
/** Izgara aralığını okunur yazar: 25 cm · 1 m · 2.5 m · 500 m. */
function gridStepLabel(cm) {
  if (isImp()) return fmtFtIn(cm).replace(/ 0"$/, ""); // #194: 12' / 6"
  if (cm >= 100) { const m = cm / 100; return (Number.isInteger(m) ? m : +m.toFixed(2)) + ' m'; }
  return +(Math.round(cm * 10) / 10) + ' cm';
}
/* Izgara karosu (desen ile doğrudan çizim aynı gövdeyi kullanır): kind = 'square' | 'triangle' | 'dots', major = ana ızgara.
   Döner { w, h, body } (dünya cm'si, karo 0,0'dan döşenir). */
function gridTile(kind, step, major, C = pal()) {
  const col = major ? C.gMaj : C.gMin, sw = (major ? 0.95 : 0.65) / view.z;
  if (kind === 'triangle') {
    const h = +(step * Math.sqrt(3) / 2).toFixed(4), h2 = +(2 * h).toFixed(4), s = step;
    return { w: s, h: h2, body: `<path d="M0 0H${s}M0 ${h}H${s}M0 0L${s / 2} ${h}L0 ${h2}M${s / 2} 0L${s} ${h}L${s / 2} ${h2}M${s / 2} 0L0 ${h}L${s / 2} ${h2}M${s} 0L${s / 2} ${h}L${s} ${h2}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-opacity="${major ? 0.75 : 0.8}"/>` };
  }
  if (kind === 'dots') {
    const r = major ? Math.max(1.8, 2.3 / view.z) : Math.max(1.1, 1.5 / view.z);
    return { w: step, h: step, body: `<circle cx="0" cy="0" r="${r}" fill="${major ? C.dotMaj : C.gMaj}" fill-opacity="${major ? 0.95 : 0.8}"/>` };
  }
  return { w: step, h: step, body: `<path d="M${step} 0V${step}H0" fill="none" stroke="${col}" stroke-width="${sw}" stroke-opacity="${major ? 0.85 : 0.8}"/>` };
}
/* Ekranda bundan büyük karo desen olarak çizilmez: tarayıcı deseni karo boyunda rasterleştirir; 4 m adımda ana karo 20 m
   = yakınlaştırınca binlerce px'lik bitmap (zayıf GPU'da kaydırma / yakınlaştırma takılıyordu). Bu kadar seyrek ızgarada
   ekranda zaten birkaç karo vardır: doğrudan çizilir. */
const GRID_TILE_MAX = 512;
function gridPat(id, kind, step, major, C) { const t = gridTile(kind, step, major, C); return `<pattern id="${id}" width="${t.w}" height="${t.h}" patternUnits="userSpaceOnUse">${t.body}</pattern>`; }
// kaplama deseni çokgeni; o.tx varsa (#249) desen bu nesneye özel döndürülmüş / kaydırılmış bir kopya olur (href: karoyu devralır)
function finishPolySvg(pts, fk, o) {
  const id = finishPat(fk), tx = txOf(o);
  if (!tx) return `<polygon points="${pts}" fill="url(#${id})" pointer-events="none"/>`;
  const pid = 'tx-' + o.id;
  return `<pattern id="${pid}" href="#${id}" patternTransform="translate(${tx.x} ${tx.y}) rotate(${tx.a})"/><polygon points="${pts}" fill="url(#${pid})" pointer-events="none"/>`;
}
function defsSvg() {
  const C = pal(), G = gridScale(), s = G.minor || Math.max(1, +P.grid || 1), ms = G.major;
  return `
  <pattern id="p-wood" width="120" height="24" patternUnits="userSpaceOnUse"><path d="M0 0H120M0 12H120M40 0V12M90 12V24" stroke="${C.wood}" stroke-opacity=".3" fill="none" stroke-width="1"/></pattern>
  <pattern id="p-tile" width="60" height="60" patternUnits="userSpaceOnUse"><path d="M0 0H60V60" stroke="${C.tile}" stroke-opacity=".32" fill="none" stroke-width="1"/></pattern>
  <pattern id="p-carpet" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="1.1" fill="${C.carpet}" fill-opacity=".38"/><circle cx="7.5" cy="7.5" r="1.1" fill="${C.carpet}" fill-opacity=".38"/></pattern>
  <pattern id="p-marble" width="120" height="120" patternUnits="userSpaceOnUse"><path d="M0 0H120V120" stroke="${C.marble}" stroke-opacity=".3" fill="none" stroke-width="1"/><path d="M8 30C30 22 38 52 64 44S96 70 116 62M20 96C40 84 58 104 84 92" stroke="${C.marble}" stroke-opacity=".28" fill="none" stroke-width="1.2"/></pattern>
  <pattern id="p-concrete" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="6" cy="9" r="1" fill="${C.concrete}" fill-opacity=".35"/><circle cx="27" cy="5" r=".8" fill="${C.concrete}" fill-opacity=".3"/><circle cx="18" cy="24" r="1.1" fill="${C.concrete}" fill-opacity=".3"/><circle cx="34" cy="31" r=".9" fill="${C.concrete}" fill-opacity=".35"/><circle cx="9" cy="35" r=".7" fill="${C.concrete}" fill-opacity=".3"/></pattern>
  <pattern id="p-stone" width="80" height="80" patternUnits="userSpaceOnUse"><path d="M0 0H80M0 40H80M0 0V40M50 0V40M25 40V80M70 40V80" stroke="${C.stone}" stroke-opacity=".4" fill="none" stroke-width="2"/></pattern>
  <pattern id="p-grass" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="${C.grass}" fill-opacity=".1"/><path d="M5 15l2-7l2 7M21 33l2-7l2 7M29 12l2-6l2 6M11 37l1.6-5l1.6 5M35 27l1.6-5l1.6 5" stroke="${C.grass}" stroke-opacity=".6" fill="none" stroke-width="1"/></pattern>
  <pattern id="p-glass" width="100" height="100" patternUnits="userSpaceOnUse"><rect width="100" height="100" fill="${C.glass}" fill-opacity="${C.lt ? 0.6 : 0.28}"/><path d="M0 0H100M0 0V100" stroke="${C.sub}" stroke-opacity=".6" stroke-width="1.6" fill="none"/><path d="M16 44L44 16M24 52L52 24M60 88L88 60" stroke="${C.sub}" stroke-opacity=".45" stroke-width=".9" fill="none"/></pattern>
  <pattern id="p-water" width="60" height="24" patternUnits="userSpaceOnUse"><rect width="60" height="24" fill="${C.water}" fill-opacity=".14"/><path d="M0 6q7.5-4 15 0t15 0t15 0t15 0M0 18q7.5-4 15 0t15 0t15 0t15 0" stroke="${C.water}" stroke-opacity=".55" fill="none" stroke-width="1.1"/></pattern>
  <pattern id="p-gravel" width="30" height="30" patternUnits="userSpaceOnUse"><g fill="none" stroke="${C.gravel}" stroke-opacity=".55" stroke-width=".8"><ellipse cx="5" cy="6" rx="2.6" ry="1.8"/><ellipse cx="17" cy="4" rx="1.8" ry="1.4"/><ellipse cx="25" cy="13" rx="2.4" ry="1.9"/><ellipse cx="11" cy="16" rx="2" ry="1.5"/><ellipse cx="4" cy="25" rx="1.7" ry="1.3"/><ellipse cx="19" cy="25" rx="2.8" ry="2"/></g></pattern>
  <pattern id="p-deck" width="120" height="15" patternUnits="userSpaceOnUse"><path d="M0 0.5H120M0 2H120M75 2V15" stroke="${C.deck}" stroke-opacity=".45" fill="none" stroke-width="1"/><circle cx="8" cy="8.5" r=".8" fill="${C.deck}" fill-opacity=".5"/><circle cx="68" cy="8.5" r=".8" fill="${C.deck}" fill-opacity=".5"/></pattern>
  <pattern id="p-asphalt" width="20" height="20" patternUnits="userSpaceOnUse"><rect width="20" height="20" fill="${C.asphalt}" fill-opacity=".16"/><g fill="${C.asphalt}" fill-opacity=".5"><circle cx="3" cy="4" r=".7"/><circle cx="11" cy="2" r=".5"/><circle cx="16" cy="9" r=".7"/><circle cx="7" cy="12" r=".5"/><circle cx="14" cy="17" r=".6"/><circle cx="2" cy="17" r=".5"/></g></pattern>
  ${texPatterns()}
  ${gridPat('g-minor', 'square', s, false, C)}
  ${gridPat('g-major', 'square', ms, true, C)}
  ${gridPat('g-tri-minor', 'triangle', s, false, C)}
  ${gridPat('g-tri-major', 'triangle', ms, true, C)}
  ${gridPat('g-dots-minor', 'dots', s, false, C)}
  ${gridPat('g-dots-major', 'dots', ms, true, C)}`;
}
function gridSvg() {
  const gt = P.gridType || 'square';
  if (gt === 'none') return '';
  const G = gridScale();
  const s = svgSize(), x0 = -view.x / view.z, y0 = -view.y / view.z, w = s.w / view.z, h = s.h / view.z;
  let out = '';
  const minId = gt === 'triangle' ? 'g-tri-minor' : gt === 'dots' ? 'g-dots-minor' : 'g-minor';
  const majId = gt === 'triangle' ? 'g-tri-major' : gt === 'dots' ? 'g-dots-major' : 'g-major';
  // karo ekranda GRID_TILE_MAX'tan büyükse desen yerine görünen karolar doğrudan (en çok birkaç düzine)
  const layer = (id, step, major) => {
    const t = gridTile(gt, step, major);
    if (t.w * view.z <= GRID_TILE_MAX && t.h * view.z <= GRID_TILE_MAX) return `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#${id})" pointer-events="none"/>`;
    const i0 = Math.floor(x0 / t.w) - 1, i1 = Math.ceil((x0 + w) / t.w), j0 = Math.floor(y0 / t.h) - 1, j1 = Math.ceil((y0 + h) / t.h);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) return `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#${id})" pointer-events="none"/>`; // güvenlik
    let g = '';
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) g += `<g transform="translate(${i * t.w} ${j * t.h})">${t.body}</g>`;
    return `<g pointer-events="none">${g}</g>`;
  };
  if (G.minor) out += layer(minId, G.minor, false);
  // Ana ızgara hiçbir yakınlaştırmada kaybolmaz; aralığı gridScale() büyütür (issue #38)
  out += layer(majId, G.major, true);
  return out;
}
function bgSvg(live = true) {
  const b = P.bg; if (!b) return '';
  // tuvalde kısa blob: adresi (DOM ve setLayerHtml karşılaştırması hafif kalır), dışa aktarımda kendi başına geçerli dataURL
  const e = b.img ? TEX.get(b.img) : null, href = b.src || (e ? (live && !ui.exporting ? e.url : e.data) : '');
  if (!href) return '';
  const hit = live && !b.lock ? `data-id="bg" style="cursor:move"` : `pointer-events="none"`;
  return `<image href="${href}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" opacity="${b.op}" preserveAspectRatio="none" ${hit}/>`;
}
function roomSvg(r, live) {
  const C = pal(), pts = r.pts.map(p => p.x + ',' + p.y).join(' ');
  const c = polyCentroid(r.pts), area = polyArea(r.pts);
  const fs = clamp(Math.sqrt(area) / 12, 16, 34);
  const hasVars = Array.isArray(r.vars) && r.vars.length > 0;
  const canHitPoly = live && (sel.includes(r.id) || hasVars || grpHasVars(r.grp)); // düzeni olan oda / grup gövdesinden tıklanır (#66)
  const polyHit = canHitPoly ? `data-id="${r.id}" data-rpoly="1" style="cursor:${sel.includes(r.id) ? 'move' : 'pointer'}"` : `pointer-events="none"`;
  let s = '';
  if (live && hasVars && r.vars.length >= 2) {
    const curIdx = clamp(r.vIdx ?? 0, 0, r.vars.length - 1);
    r.vars.forEach((v, idx) => {
      if (idx === curIdx || !v.poses) return;
      const rp = v.poses[r.id];
      if (rp && rp.pts) {
        const gpts = rp.pts.map(p => p.x + ',' + p.y).join(' ');
        if (gpts !== pts) {
          const gc = polyCentroid(rp.pts);
          s += `<polygon points="${gpts}" fill="${r.color}" fill-opacity="0.1" stroke="${C.accent}" stroke-opacity="0.5" stroke-width="${Math.max(1.8, 2 / view.z)}" stroke-dasharray="${7 / view.z} ${5 / view.z}" pointer-events="none"/>`;
          s += `<text x="${gc.x}" y="${gc.y}" text-anchor="middle" dominant-baseline="central" font-size="${clamp(11 / view.z, 9, 20)}" font-weight="700" fill="${C.accent}" stroke="${C.halo}" stroke-width="${3 / view.z}" paint-order="stroke" pointer-events="none">${esc(v.label)}</text>`;
        }
      }
      const rotDiff = (a, b) => a != null && Math.abs((((a - (b || 0)) % 360) + 360) % 360) > 1;
      for (const id in v.poses) {
        if (id === r.id) continue;
        const fd = find(id), p = v.poses[id]; if (!fd || !p) continue;
        if (fd.kind === 'furn' && (Math.hypot(p.x - fd.o.x, p.y - fd.o.y) > 1 || (p.w && Math.abs(p.w - fd.o.w) > 1) || (p.d && Math.abs(p.d - fd.o.d) > 1) || rotDiff(p.rot, fd.o.rot))) {
          const gw = p.w ?? fd.o.w, gd = p.d ?? fd.o.d, grot = p.rot ?? fd.o.rot;
          s += `<g transform="translate(${p.x} ${p.y}) rotate(${grot})" pointer-events="none"><rect x="${-gw / 2}" y="${-gd / 2}" width="${gw}" height="${gd}" fill="none" stroke="${C.accent}" stroke-opacity="0.4" stroke-width="${1.5 / view.z}" stroke-dasharray="${5 / view.z} ${4 / view.z}"/></g>`;
        } else if (fd.kind === 'wall' && p.a && p.b && (dist(p.a, fd.o.a) > 1 || dist(p.b, fd.o.b) > 1)) {
          s += `<line x1="${p.a.x}" y1="${p.a.y}" x2="${p.b.x}" y2="${p.b.y}" stroke="${C.accent}" stroke-opacity="0.35" stroke-width="${Math.max(2, (p.t || fd.o.t) * 0.3)}" stroke-dasharray="${6 / view.z} ${4 / view.z}" pointer-events="none"/>`;
        } else if (fd.kind === 'text' && (Math.hypot(p.x - fd.o.x, p.y - fd.o.y) > 1 || rotDiff(p.rot, fd.o.rot))) {
          s += `<circle cx="${p.x}" cy="${p.y}" r="${clamp(12 / view.z, 8, 22)}" fill="none" stroke="${C.accent}" stroke-opacity="0.4" stroke-width="${1.5 / view.z}" stroke-dasharray="${4 / view.z} ${3 / view.z}" pointer-events="none"/>`;
        } else if (fd.kind === 'dim' && p.a && p.b && (dist(p.a, fd.o.a) > 1 || dist(p.b, fd.o.b) > 1)) {
          s += `<line x1="${p.a.x}" y1="${p.a.y}" x2="${p.b.x}" y2="${p.b.y}" stroke="${C.accent}" stroke-opacity="0.35" stroke-width="${1.5 / view.z}" stroke-dasharray="${6 / view.z} ${4 / view.z}" pointer-events="none"/>`;
        }
      }
    });
  }
  s += `<polygon points="${pts}" fill="${r.color}" fill-opacity="${C.roomOp}" ${polyHit}/>`;
  const fk = finishKind(r.floor);
  if (fk && !C.outline) s += finishPolySvg(pts, fk, r);
  const t1 = esc(r.name), t2 = fmtArea(area);
  const bw = Math.max(t1.length, t2.length) * fs * 0.58 + 10;
  let badge = '';
  if (live && hasVars) {
    const curIdx = clamp(r.vIdx ?? 0, 0, r.vars.length - 1), cur = r.vars[curIdx];
    const bfs = clamp(11.5 / view.z, 9, 20);
    const btxt = r.vars.length >= 2
      ? `👆 ${cur.label} (${curIdx + 1}/${r.vars.length}) • ${L('Tıkla', 'Click me')}`
      : `🔄 ${cur.label} (1/1)`;
    const bbw = Math.max(btxt.length * bfs * 0.56 + bfs * 1.1, bfs * 4.5), bbh = bfs * 1.65;
    const by = c.y + fs * 1.95;
    badge = `<g data-id="${r.id}" data-var-badge="room" transform="translate(${c.x} ${by})" style="cursor:pointer">
      <rect x="${-bbw / 2}" y="${-bbh / 2}" width="${bbw}" height="${bbh}" rx="${bbh / 2}" fill="${C.bg}" stroke="${C.accent}" stroke-width="${Math.max(1.5, 1.8 / view.z)}"/>
      <text text-anchor="middle" dominant-baseline="central" font-size="${bfs}" font-weight="700" fill="${C.accent}" font-family="Segoe UI,sans-serif">${esc(btxt)}</text>
    </g>`;
  }
  const lab = `<g ${live ? `data-id="${r.id}" data-rlabel="1"` : ''} style="cursor:pointer"><rect x="${c.x - bw / 2}" y="${c.y - fs * 0.9}" width="${bw}" height="${fs * 2.1}" fill="#fff" fill-opacity="0" pointer-events="fill" />
    <text x="${c.x}" y="${c.y}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${C.text}" stroke="${C.halo}" stroke-width="${fs * 0.18}" paint-order="stroke" font-family="Segoe UI,sans-serif">${t1}</text>
    <text x="${c.x}" y="${c.y + fs * 1.05}" text-anchor="middle" font-size="${fs * 0.8}" fill="${C.sub}" stroke="${C.halo}" stroke-width="${fs * 0.16}" paint-order="stroke" font-family="Segoe UI,sans-serif">${t2}</text></g>${badge}`;
  return [s, lab];
}
// Serbest döşeme / balkon (issue #22): odaların altında, kesikli sınır + malzeme deseni.
// eğim noktaları (SURF-SLOPE): kot etiketi, üçgen ağının iç kenarları (soluk) ve aşağı eğim okları; çıktıda da çizilir
const fmtSurfZ = z => (z > 0 ? '+' : z < 0 ? '−' : '±') + Math.abs(Math.round(z * 10) / 10) + ' cm';
function slopeSvg(o) {
  if (!o || !Array.isArray(o.hp) || !o.hp.length || !o.pts || o.pts.length < 3) return '';
  const C = pal(), z = view.z, fs = clamp(11 / z, 8, 40), r = clamp(3.5 / z, 2, 14); let s = '';
  if (surfSloped(o)) {
    const { v: V, t: T } = surfTinOf(o), seen = new Set(), nB = o.pts.length; let d = '';
    for (const t of T) for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3], key = a < b ? a + ',' + b : b + ',' + a; if (seen.has(key)) continue; seen.add(key);
      if (T.filter(x => x.includes(a) && x.includes(b)).length < 2) continue; // dış kenar
      d += `M${V[a].x} ${V[a].y}L${V[b].x} ${V[b].y}`;
    }
    if (d) s += `<path d="${d}" fill="none" stroke="${C.sub}" stroke-opacity=".55" stroke-width="${Math.max(0.8, 1 / z)}" stroke-dasharray="${4 / z} ${3 / z}" pointer-events="none"/>`;
    for (const t of T) { // aşağı eğim oku (yağmur suyunun aktığı yön)
      const [a, b, c] = t.map(i => V[i]), sl = surfTriSlope(a, b, c); if (!sl || sl.pct < 0.3) continue;
      const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2; if (area < 2500) continue;
      const cx = (a.x + b.x + c.x) / 3, cy = (a.y + b.y + c.y) / 3, L2 = clamp(Math.sqrt(area) / 5, 10, 60), hx = cx + sl.dx * L2, hy = cy + sl.dy * L2, w = L2 * 0.35;
      s += `<path d="M${cx - sl.dx * L2} ${cy - sl.dy * L2}L${hx} ${hy}M${hx - sl.dx * w - sl.dy * w * 0.6} ${hy - sl.dy * w + sl.dx * w * 0.6}L${hx} ${hy}L${hx - sl.dx * w + sl.dy * w * 0.6} ${hy - sl.dy * w - sl.dx * w * 0.6}" fill="none" stroke="${C.dim}" stroke-width="${Math.max(1, 1.4 / z)}" stroke-linecap="round" pointer-events="none"/>`
        + `<text x="${cx}" y="${cy}" dy="${-fs * 0.7}" font-size="${fs * 0.85}" text-anchor="middle" fill="${C.dim}" stroke="${C.halo}" stroke-width="${fs * 0.2}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">%${Math.round(sl.pct * 10) / 10}</text>`;
    }
  }
  for (const q of o.hp) {
    s += `<circle cx="${q.x}" cy="${q.y}" r="${r}" fill="${C.halo}" stroke="${C.text}" stroke-width="${Math.max(0.8, 1.2 / z)}" pointer-events="none"/><circle cx="${q.x}" cy="${q.y}" r="${r * 0.4}" fill="${C.text}" pointer-events="none"/>`
      + `<text x="${q.x + r * 1.4}" y="${q.y - r * 1.4}" font-size="${fs}" font-weight="700" fill="${C.text}" stroke="${C.halo}" stroke-width="${fs * 0.22}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">${fmtSurfZ(+q.z || 0)}</text>`;
  }
  return s;
}
// nervür / kaset döşeme 2B izdüşüm çizgileri (#237): diş kenarları döşeme sınırına kırpılır, renkler pal()'den
function slabRibLinesSvg(s, C, z) {
  const sp = slabP(s);
  if (sp.st === 'solid' || finishKind(s.floor) === 'glass') return '';
  const axes = slabRibAxes(s.pts, sp);
  if (!axes.length) return '';
  const hw = sp.ribW / 2;
  let d = '';
  for (const ax of axes) {
    for (const v of ax.vs) {
      for (const off of [-hw, hw]) {
        const O = { x: ax.n.x * (v + off), y: ax.n.y * (v + off) };
        for (const [t0, t1] of lineCutIntervals(s.pts, O, ax.dir)) {
          const x0 = O.x + ax.dir.x * t0, y0 = O.y + ax.dir.y * t0;
          const x1 = O.x + ax.dir.x * t1, y1 = O.y + ax.dir.y * t1;
          d += `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`;
        }
      }
    }
  }
  if (!d) return '';
  return `<path d="${d}" fill="none" stroke="${C.sub}" stroke-opacity="${C.outline ? 0.78 : 0.58}" stroke-width="${Math.max(0.8, 1 / z)}" stroke-dasharray="${5 / z} ${3 / z}" pointer-events="none"/>`;
}
// data-low: yalnızca üstünde başka nesne yoksa seçilir (boşluk 1, döşeme 2; üst üste binerlerse küçük olan önce — lowArea)
function slabSvg(s, live) {
  if (!s.pts || s.pts.length < 3) return '';
  const C = pal(), z = view.z, pts = s.pts.map(p => p.x + ',' + p.y).join(' ');
  const hit = live ? `data-id="${s.id}" data-low="2" style="cursor:pointer"` : `pointer-events="none"`;
  let out = `<polygon points="${pts}" fill="${s.color || C.sub}" fill-opacity="${C.outline ? 0 : (s.color ? 0.35 : 0.12)}" ${hit}/>`;
  const fk = finishKind(s.floor);
  if (fk && !C.outline) out += finishPolySvg(pts, fk, s);
  if (s.st && s.st !== 'solid' && typeof slabRibLinesSvg === 'function') out += slabRibLinesSvg(s, C, z);
  out += `<polygon points="${pts}" fill="none" stroke="${C.sub}" stroke-width="${Math.max(1.5, 1.5 / z)}" stroke-dasharray="${6 / z} ${3 / z}" pointer-events="none"/>`;
  if (s.name) {
    const c = polyCentroid(s.pts), fs = clamp(Math.sqrt(Math.abs(polyArea(s.pts))) / 16, 12, 26);
    out += `<text x="${c.x}" y="${c.y}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-style="italic" fill="${C.sub}" stroke="${C.halo}" stroke-width="${fs * 0.16}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">${esc(s.name)}</text>`;
  }
  return out;
}
// Döşeme boşluğu / şaft (issue #23): mimari gösterim — kesikli sınır + köşeden köşeye "X"
// below (isteğe bağlı): açık boşluğun altında görünen alt kat çizimi (voidBelow); verilirse boşluk opak zeminle oda kaplamasını siler
function voidSvg(v, live, below) {
  if (!v.pts || v.pts.length < 3) return '';
  const C = pal(), z = view.z, pts = v.pts.map(p => p.x + ',' + p.y).join(' '), bb = bboxOf('void', v), cid = 'vclip-' + v.id;
  const sw = Math.max(1.5, 1.5 / z), hit = live ? `data-id="${v.id}"${v.type === 'roof' ? '' : ' data-low="1"'} style="cursor:pointer"` : `pointer-events="none"`;
  let s = `<clipPath id="${cid}"><polygon points="${pts}"/></clipPath>`;
  s += `<polygon points="${pts}" fill="${C.bg}" fill-opacity="${C.outline ? 0 : below != null ? 1 : 0.6}" ${hit}/>`;
  if (below) s += `<g clip-path="url(#${cid})" opacity="0.6" pointer-events="none">${below}</g>`;
  s += `<g clip-path="url(#${cid})" stroke="${C.sub}" stroke-width="${sw}" pointer-events="none"><line x1="${bb.x0}" y1="${bb.y0}" x2="${bb.x1}" y2="${bb.y1}"/><line x1="${bb.x1}" y1="${bb.y0}" x2="${bb.x0}" y2="${bb.y1}"/></g>`;
  s += `<polygon points="${pts}" fill="none" stroke="${C.text}" stroke-width="${sw}" stroke-dasharray="${5 / z} ${3 / z}" pointer-events="none"/>`;
  const t = v.name || L(...(VOID_TYPES[v.type] || VOID_TYPES.stair)), c = polyCentroid(v.pts);
  const fs = clamp(Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0) / 7, 10, 22);
  s += `<text x="${c.x}" y="${c.y}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="700" fill="${C.text}" stroke="${C.halo}" stroke-width="${fs * 0.22}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">${esc(t)}</text>`;
  return s;
}
function wallSvg(w, live, f) {
  { const fan = f && accFan(f, w); if (fan) return accFanSvg(w, fan, live); } // akordiyon yelpaze dolgusu
  const C = pal(); let s = '';
  const hasPos = Array.isArray(w.angles) && w.angles.length > 0;
  if (hasPos) {
    const pv = w[wallPivot(w)], L = wLen(w), curIdx = clamp(w.posIdx ?? 0, 0, w.angles.length - 1), fs = clamp(11 / view.z, 8, 24);
    const rArc = Math.min(L * 0.4, 55);
    if (rArc > 12) s += `<circle cx="${pv.x}" cy="${pv.y}" r="${rArc}" fill="none" stroke="${C.accent}" stroke-opacity="0.28" stroke-width="1.4" stroke-dasharray="4 4" pointer-events="none"/>`;
    w.angles.forEach((ang, idx) => {
      const rad = ang * Math.PI / 180, gx = pv.x + Math.cos(rad) * L, gy = pv.y + Math.sin(rad) * L;
      if (idx !== curIdx) {
        s += `<line x1="${pv.x}" y1="${pv.y}" x2="${gx}" y2="${gy}" stroke="${C.accent}" stroke-opacity="0.32" stroke-width="${Math.max(2, w.t * 0.28)}" stroke-dasharray="7 5" stroke-linecap="round" pointer-events="none"/>`;
        s += `<circle cx="${gx}" cy="${gy}" r="${Math.max(4, 5 / view.z)}" fill="${C.bg}" stroke="${C.accent}" stroke-width="${1.5 / view.z}" stroke-opacity="0.7" pointer-events="none"/>`;
      }
      const lx = pv.x + Math.cos(rad) * (L + 14 / view.z), ly = pv.y + Math.sin(rad) * (L + 14 / view.z);
      s += `<text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="700" fill="${idx === curIdx ? C.accent : C.sub}" stroke="${C.halo}" stroke-width="${fs * 0.25}" paint-order="stroke" pointer-events="none">${idx + 1}</text>`;
    });
  }
  if (w.wt === 'curtain') {
    // cam cephe: kenar çizgileri + cam dolgu + dikme işaretleri (modül / adet ayarlanabilir, #71)
    const Lc = wLen(w) || 1, ux = (w.b.x - w.a.x) / Lc, uy = (w.b.y - w.a.y) / Lc, nx = -uy, ny = ux;
    // CAD görünümü (#245): cam cephe bölme duvardan bir kademe ince ve açık (wallLight kalemi)
    const sw = C.outline ? Math.min(cadPen('wallLight'), w.t * 0.3) : Math.max(1.1, w.t * 0.12), ink = C.outline ? C.pen.wallLight : C.wall;
    s += `<line x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke="${ink}" stroke-width="${w.t}" stroke-linecap="butt" pointer-events="none"/>`;
    if (C.outline) {
      s += `<line x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke="${C.bg}" stroke-width="${Math.max(1, w.t - 2 * sw)}" stroke-linecap="butt" pointer-events="none"/>`;
      s += `<line x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke="${C.pen.anno}" stroke-width="${Math.max(0.3, sw * 0.7)}" stroke-linecap="butt" pointer-events="none"/>`;
    } else {
      s += `<line x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke="${C.glass}" stroke-width="${Math.max(1, w.t - 2 * sw)}" stroke-linecap="butt" pointer-events="none"/>`;
    }
    for (const xm of mulPos(w, Lc)) {
      const px = w.a.x + ux * xm, py = w.a.y + uy * xm, hw2 = w.t / 2 - sw * 0.5;
      s += `<line x1="${px - nx * hw2}" y1="${py - ny * hw2}" x2="${px + nx * hw2}" y2="${py + ny * hw2}" stroke="${ink}" stroke-width="${sw}" pointer-events="none"/>`;
    }
  } else if (isLowWall(w)) {
    s += lowWallSvg(w, C, f);
  } else {
    s += `<line x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke="${C.wall}" stroke-width="${w.t}" stroke-linecap="butt" pointer-events="none"/>`;
    if (typeof hasComp === 'function' && hasComp(w) && !C.outline) s += wallCompSvg(w, C);
    else if ((w.color || wallFaced(w)) && !C.outline) s += wallPaintSvg(w);
    if (typeof vfOn === 'function' && vfOn(w) && !isCurved(w)) s += wallVfSvg(w, f, C);
  }
  if (hasPos) {
    const pv = w[wallPivot(w)], curIdx = clamp(w.posIdx ?? 0, 0, w.angles.length - 1);
    const pr = Math.max(w.t * 0.46, 6 / view.z);
    s += `<circle cx="${pv.x}" cy="${pv.y}" r="${pr}" fill="${C.bg}" stroke="${C.accent}" stroke-width="${Math.max(2, 2.2 / view.z)}" pointer-events="none"/><circle cx="${pv.x}" cy="${pv.y}" r="${pr * 0.38}" fill="${C.accent}" pointer-events="none"/>`;
    if (live) {
      const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2, fs = clamp(11 / view.z, 8, 22), bw = fs * 3.1, bh = fs * 1.45;
      s += `<g data-id="${w.pid || w.id}" transform="translate(${mx} ${my})" style="cursor:pointer"><rect x="${-bw / 2}" y="${-bh / 2}" width="${bw}" height="${bh}" rx="${bh / 2}" fill="${C.bg}" stroke="${C.accent}" stroke-width="${1.5 / view.z}"/><text text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="700" fill="${C.accent}">↻ ${curIdx + 1}/${w.angles.length}</text></g>`;
    }
  }
  if (live) s += `<line data-id="${w.pid || w.id}" x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke="transparent" stroke-width="${Math.max(w.t, 12 / view.z)}" pointer-events="stroke" style="cursor:pointer"/>`;
  return s;
}
// Korkuluk / bahçe çiti 2B (#73): korkuluk = iki ince ray + kare dikmeler; çit = orta çizgi + dikmeler + çıta işaretleri
function lowWallSvg(w, C, f) {
  const L = wLen(w); if (L < 1) return '';
  const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy, ny = ux, at = d => ({ x: w.a.x + ux * d, y: w.a.y + uy * d });
  const ops = f ? (f.ops || []).filter(o => o.wall === w.id) : [];
  const sw = C.outline ? Math.min(cadPen('wallLight'), Math.max(0.5, w.t * 0.3)) : clamp(w.t * 0.22, 1, 3), ps = w.wt === 'fence' && fenceStyle(w) !== 'picket' ? fencePs(w) : Math.max(w.t, 5), col = C.outline ? C.pen.wallLight : (w.color || C.wall); // CAD (#245): alçak duvar kalemi
  let s = '';
  const ln = (p, q, o, wd) => `<line x1="${p.x + nx * o}" y1="${p.y + ny * o}" x2="${q.x + nx * o}" y2="${q.y + ny * o}" stroke="${col}" stroke-width="${wd}" stroke-linecap="butt" pointer-events="none"/>`;
  for (const [s0, e0] of lowWallSolid(L, ops)) {
    const p = at(s0), q = at(e0);
    if (w.wt === 'fence' && fenceStyle(w) !== 'picket') s += fenceSvg(w, C, p, q, s0, e0, at, nx, ny, sw, col);
    else if (w.wt === 'fence') {
      s += ln(p, q, 0, sw);
      const step = Math.max(LOW_WALL.fence.bar, (e0 - s0) / 300);
      for (let d = s0 + step / 2; d < e0; d += step) { const c = at(d), k = w.t * 0.35; s += `<line x1="${c.x - nx * k}" y1="${c.y - ny * k}" x2="${c.x + nx * k}" y2="${c.y + ny * k}" stroke="${col}" stroke-width="${sw * 0.6}" pointer-events="none"/>`; }
    } else {
      const st = railStyle(w), band = st === 'solid' ? col : st === 'glass' ? C.glass : C.bg, bop = st === 'solid' ? 1 : st === 'glass' ? 0.8 : 0.55;
      if (!C.outline) s += `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" stroke="${band}" stroke-opacity="${bop}" stroke-width="${w.t}" stroke-linecap="butt" pointer-events="none"/>`;
      else if (st === 'solid') s += ln(p, q, w.t / 2 - sw / 2, sw) + ln(p, q, -(w.t / 2 - sw / 2), sw)
        + `<line x1="${p.x + nx * w.t / 2}" y1="${p.y + ny * w.t / 2}" x2="${p.x - nx * w.t / 2}" y2="${p.y - ny * w.t / 2}" stroke="${col}" stroke-width="${sw}" pointer-events="none"/>`
        + `<line x1="${q.x + nx * w.t / 2}" y1="${q.y + ny * w.t / 2}" x2="${q.x - nx * w.t / 2}" y2="${q.y - ny * w.t / 2}" stroke="${col}" stroke-width="${sw}" pointer-events="none"/>`;
      if (st !== 'solid') s += ln(p, q, w.t / 2 - sw / 2, sw) + ln(p, q, -(w.t / 2 - sw / 2), sw);
      if (st === 'cable') s += ln(p, q, 0, sw * 0.5).replace('stroke-linecap="butt"', `stroke-linecap="butt" stroke-dasharray="${w.t * 1.5} ${w.t}"`);
    }
  }
  if (railStyle(w) !== 'solid') for (const d of lowWallPosts(w, L, ops)) { const c = at(d); s += `<rect x="${c.x - ps / 2}" y="${c.y - ps / 2}" width="${ps}" height="${ps}" fill="${C.outline ? C.bg : col}" stroke="${col}" stroke-width="${C.outline ? 1.2 : 0}" transform="rotate(${Math.atan2(uy, ux) * 180 / Math.PI} ${c.x} ${c.y})" pointer-events="none"/>`; }
  return s;
}
// Bahçe çiti stilleri 2B (#215): duvar gibi dolu gövdeler (taş, tuğla, kaide) dolgu bandı + kenarlar; açık çitler çizgi; renkler pal()'den
function fenceSvg(w, C, p, q, s0, e0, at, nx, ny, sw, col) {
  const st = fenceStyle(w), t = w.t;
  const ln = (o, wd, ex = '', cap = 'butt') => `<line x1="${p.x + nx * o}" y1="${p.y + ny * o}" x2="${q.x + nx * o}" y2="${q.y + ny * o}" stroke="${col}" stroke-width="${wd}" stroke-linecap="${cap}"${ex} pointer-events="none"/>`;
  const across = (d, k, wd) => { const c = at(d); return `<line x1="${c.x - nx * k}" y1="${c.y - ny * k}" x2="${c.x + nx * k}" y2="${c.y + ny * k}" stroke="${col}" stroke-width="${wd}" pointer-events="none"/>`; };
  const band = (fill, op = 1) => C.outline ? '' : `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" stroke="${fill}" stroke-opacity="${op}" stroke-width="${t}" stroke-linecap="butt" pointer-events="none"/>`;
  const edges = () => ln(t / 2 - sw / 2, sw) + ln(-(t / 2 - sw / 2), sw) + across(s0, t / 2, sw) + across(e0, t / 2, sw);
  if (st === 'stone' || st === 'brick' || st === 'iron') {
    let s = band(w.color || (st === 'brick' ? C.wall : C.stone)) + edges();
    if (st === 'stone') for (let d = s0 + 18, i = 0; d < e0 - 6; d += 22 + (i * 37) % 23, i++) s += across(d, t * 0.5, sw * 0.45); // düzensiz taş derzleri
    if (st === 'brick') for (let d = s0 + t; d < e0 - 1; d += 12) { const a = at(d - t * 0.8), b = at(d); s += `<line x1="${a.x + nx * t / 2}" y1="${a.y + ny * t / 2}" x2="${b.x - nx * t / 2}" y2="${b.y - ny * t / 2}" stroke="${C.outline ? col : C.bg}" stroke-width="${sw * 0.45}" pointer-events="none"/>`; } // tuğla: yığma tarama (dolgunun üstünde zemin renginde)
    if (st === 'iron') s += ln(0, sw * 0.8, ` stroke-dasharray="${(sw * 0.8).toFixed(2)} 10"`); // kaide üstündeki ferforje dikmeler
    return s;
  }
  if (st === 'hedge') { // yeşil çit: dolgu + yaprak tonunda yuvarlak çıkıntılı kenarlar (çizgi görünümünde çizgi rengi)
    const hc = C.outline ? col : shade(w.color || C.grass, -0.3), bump = o => ln(o, t * 0.24, ` stroke-dasharray="0.1 ${(t * 0.4).toFixed(1)}"`, 'round').replace(`stroke="${col}"`, `stroke="${hc}"`);
    return band(w.color || C.grass, 0.85) + bump(t / 2 - t * 0.12) + bump(-(t / 2 - t * 0.12));
  }
  if (st === 'slats') return ln(t * 0.25, sw) + ln(-t * 0.25, sw); // yatay çıtalar: dikmelerin iki yanında
  return ln(0, sw * 0.5) + ln(0, Math.max(2, t * 0.9), ` stroke-dasharray="0.8 5" stroke-opacity="0.6"`); // tel örgü
}
// Duvar boyası 2B: koyu duvar dolgusu korunur, iki yüzeyde ince boya şeridi (dışa aktarımda da okunur)
/* Duvar yüzleri: her yüz ayrı boyanır / kaplanır. Yüz 1 = duvar normali (-uy, ux) tarafı, yüz 2 = karşı taraf.
   c1 / c2 = yüz boyası (yoksa w.color), f1 / f2 = kaplama (yerleşik desen ya da 'tex:<id>' — duvar kağıdı, fayans…).
   Alanların hepsi isteğe bağlı: eski projeler aynen açılır. wallFace() tek okuyucudur. */
const WALL_FINS = ['none', 'wood', 'tile', 'marble', 'concrete', 'stone', 'deck'];
const WALL_FACE_KEYS = ['c1', 'c2', 'f1', 'f2', 'tx1', 'tx2']; // tx1 / tx2: yüz kaplamasının doku yönü ve başlangıcı (#249)
function wallFace(w, i) {
  const cl = typeof hasComp === 'function' && hasComp(w) ? (i === 1 ? w.comp[0] : w.comp[w.comp.length - 1]) : null;
  const c = w['c' + i] || (cl ? compLayerCol(cl) : null) || w.color || null;
  const f = w['f' + i] || (cl && cl.fin) || null;
  return { col: c, fin: f && f !== 'none' ? f : null };
}
const wallFaced = w => ['c1', 'c2', 'f1', 'f2'].some(k => w[k]);
function wallFinOpts() { const a = getFloors(), o = {}; for (const k of WALL_FINS) o[k] = a[k]; for (const t of (P.textures || [])) o['tex:' + t.id] = '🖼 ' + esc(t.name); return o; }
// yüzün baktığı oda ("Mutfak tarafı"), yoksa pusula yönü ("Kuzey yüzü"); kuzey = −y
function wallFaceName(w, i, f = F()) {
  const len = wLen(w) || 1, ux = (w.b.x - w.a.x) / len, uy = (w.b.y - w.a.y) / len, sg = i === 1 ? 1 : -1, nx = -uy * sg, ny = ux * sg;
  const q = { x: (w.a.x + w.b.x) / 2 + nx * (w.t / 2 + 15), y: (w.a.y + w.b.y) / 2 + ny * (w.t / 2 + 15) };
  const r = (f.rooms || []).find(r => r.pts && r.pts.length > 2 && pointInPoly(q, r.pts));
  if (r && r.name) return L(`${r.name} tarafı`, `${r.name} side`);
  const k = Math.round(((Math.atan2(nx, -ny) * 180 / Math.PI + 360) % 360) / 45) % 8;
  return L(['Kuzey', 'Kuzeydoğu', 'Doğu', 'Güneydoğu', 'Güney', 'Güneybatı', 'Batı', 'Kuzeybatı'][k] + ' yüzü', ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'][k] + ' face');
}
function wallFaceSwap(w) { for (const [a, b] of [['c1', 'c2'], ['f1', 'f2'], ['tx1', 'tx2']]) { const x = w[a], y = w[b]; if (y != null) w[a] = y; else delete w[a]; if (x != null) w[b] = x; else delete w[b]; } if (typeof hasComp === 'function' && hasComp(w)) w.comp.reverse(); if (typeof vfOn === 'function' && vfOn(w)) { const a = w.vf[1], b = w.vf[2]; w.vf = {}; if (b) w.vf[1] = b; if (a) w.vf[2] = a; } }
function cleanWallFaces(w) { for (const i of [1, 2]) { if (!w['f' + i] && !(typeof hasComp === 'function' && hasComp(w))) delete w['tx' + i]; else cleanTx(w, 'tx' + i); } for (const k of ['c1', 'c2']) if (w[k] != null && !/^#[0-9a-f]{6}$/i.test(w[k])) delete w[k]; for (const k of ['f1', 'f2']) if (w[k] != null && (typeof w[k] !== 'string' || w[k] === 'none' || !(FLOORS[w[k]] || texIdOf(w[k])))) delete w[k]; }
function wallPaintSvg(w) {
  const L = wLen(w); if (L < 1) return '';
  const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy, ny = ux;
  const sw = clamp(w.t * 0.22, 1.5, 5), o = w.t / 2 - sw / 2;
  let s = '';
  for (const sg of [-1, 1]) {
    const fc = wallFace(w, sg > 0 ? 1 : 2), fk = finishKind(fc.fin); if (!fc.col && !fk) continue;
    const ln = st => `<line x1="${w.a.x + nx * o * sg}" y1="${w.a.y + ny * o * sg}" x2="${w.b.x + nx * o * sg}" y2="${w.b.y + ny * o * sg}" stroke="${st}" stroke-width="${sw}" pointer-events="none"/>`;
    s += ln(fc.col || pal().sub); if (fk) s += ln(`url(#${finishPat(fk)})`);
  }
  return s;
}
// Katmanlı duvar 2B (#236): yakınlaşınca veya dışa aktarımda katman bantları + ayırma çizgileri (Yüz 1 +n → Yüz 2 -n)
function wallCompSvg(w, C = pal()) {
  if (!hasComp(w) || !isSolidWall(w)) return '';
  const L = wLen(w); if (L < 1) return '';
  const z = typeof view === 'object' && view ? view.z : 1;
  const exporting = typeof ui === 'object' && ui && ui.exporting;
  if (!exporting && w.t * z < 8) return !C.outline && (w.color || wallFaced(w)) ? wallPaintSvg(w) : '';
  const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy, ny = ux;
  const tot = compTotalT(w.comp) || 1, bw = C.outline ? Math.max(0.6, 0.9 * lwK('wall')) : Math.max(0.7, Math.min(1.6, 1.1 / Math.max(0.3, z)));
  let s = '', acc = 0;
  for (let i = 0; i < w.comp.length; i++) {
    const l = w.comp[i], frac = (+l.t || 0) / tot, lw = w.t * frac;
    const offMid = w.t / 2 - (acc + lw / 2);
    if (!C.outline && lw > 0.3) {
      const col = i === 0 && w.c1 ? w.c1 : i === w.comp.length - 1 && w.c2 ? w.c2 : compLayerCol(l);
      const ax = w.a.x + nx * offMid, ay = w.a.y + ny * offMid, bx = w.b.x + nx * offMid, by = w.b.y + ny * offMid;
      s += `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${col}" stroke-width="${Math.max(0.4, lw - bw * 0.4)}" stroke-linecap="butt" pointer-events="none"/>`;
    }
    acc += lw;
    if (i < w.comp.length - 1) {
      const offB = w.t / 2 - acc;
      const ax = w.a.x + nx * offB, ay = w.a.y + ny * offB, bx = w.b.x + nx * offB, by = w.b.y + ny * offB;
      s += `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${C.outline ? C.sub : C.wall}" stroke-width="${bw}" stroke-opacity="${C.outline ? 0.85 : 0.7}" stroke-linecap="butt" pointer-events="none"/>`;
    }
  }
  if (!C.outline) {
    const ew = Math.max(1, Math.min(2.2, w.t * 0.08));
    for (const sg of [-1, 1]) {
      const o = sg * (w.t / 2 - ew / 2);
      s += `<line x1="${w.a.x + nx * o}" y1="${w.a.y + ny * o}" x2="${w.b.x + nx * o}" y2="${w.b.y + ny * o}" stroke="${C.wall}" stroke-width="${ew}" stroke-linecap="butt" pointer-events="none"/>`;
    }
  }
  return s;
}
// Giydirme cephe 2B (#239): duvar yüzünün dışına yalıtım bandı, hava boşluğu (kesik çizgi) ve panel bandı; panel derzleri bant boyunca; açıklıklarda kesilir
function wallVfSvg(w, f, C = pal()) {
  const L = wLen(w); if (L < 1) return '';
  const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy, ny = ux, ops = ((f && f.ops) || F().ops).filter(o => o.wall === w.id);
  const z = typeof view === 'object' && view ? view.z : 1, sw = Math.max(0.5, 0.9 / Math.max(0.4, z)) * (C.outline ? 1 : 0.8);
  const P4 = (s0, s1, o0, o1) => [[s0, o0], [s1, o0], [s1, o1], [s0, o1]].map(([s, o]) => (w.a.x + ux * s + nx * o).toFixed(2) + ',' + (w.a.y + uy * s + ny * o).toFixed(2)).join(' ');
  let out = '';
  for (const side of [1, 2]) {
    const c = vfCfg(w, side); if (!c) continue;
    const sg = side === 1 ? 1 : -1, o0 = sg * (w.t / 2), o1 = sg * (w.t / 2 + c.ins), o2 = sg * (w.t / 2 + c.ins + c.air), o3 = sg * (w.t / 2 + c.total);
    const stroke = C.outline ? C.sub : C.wall, insCol = C.outline ? 'none' : (C.lt ? '#f3dc8a' : '#a68a2b'), panCol = C.outline ? 'none' : (typeof texIdOf === 'function' && texIdOf(c.mat) ? c.col : c.col);
    for (const [r0, r1] of lowWallSolid(L, ops)) {
      if (c.ins > 0) out += '<polygon points="' + P4(r0, r1, o0, o1) + '" fill="' + insCol + '" stroke="' + stroke + '" stroke-width="' + sw + '" pointer-events="none"/>';
      if (c.air > 0) out += '<polygon points="' + P4(r0, r1, o1, o2) + '" fill="none" stroke="' + C.sub + '" stroke-width="' + sw + '" stroke-dasharray="' + (3 * sw) + ' ' + (3 * sw) + '" pointer-events="none"/>';
      out += '<polygon points="' + P4(r0, r1, o2, o3) + '" fill="' + panCol + '" stroke="' + stroke + '" stroke-width="' + sw + '" pointer-events="none"/>';
      // panel derzleri: modül çizgileri panel bandını keser
      let d = '';
      for (let s = Math.ceil(r0 / c.pw) * c.pw; s < r1 - 0.5; s += c.pw) if (s > r0 + 0.5) d += 'M' + (w.a.x + ux * s + nx * o2).toFixed(2) + ' ' + (w.a.y + uy * s + ny * o2).toFixed(2) + 'L' + (w.a.x + ux * s + nx * o3).toFixed(2) + ' ' + (w.a.y + uy * s + ny * o3).toFixed(2);
      if (d) out += '<path d="' + d + '" stroke="' + stroke + '" stroke-width="' + Math.max(sw * 0.8, c.gap) + '" fill="none" pointer-events="none"/>';
    }
  }
  return out;
}
// Köşe birleşim dolguları (issue #14): duvar gövdeleriyle aynı renk, boşluk/çentik kalmaz
function jointsSvg(f) {
  const C = pal();
  return wallJoints(f).map(j => `<polygon points="${j.poly.map(p => p.x + ',' + p.y).join(' ')}" fill="${C.wall}" pointer-events="none"/>`).join('');
}
// Çizgisel / CAD modu: dolu duvarların içini C.bg ile oyarak köşe ve T-birleşimlerde kesintisiz çift çizgi bırakır
// Kenar kalınlığı mimari kalem hiyerarşisinden (#245): kalın / taşıyıcı duvar (t ≥ CAD_WALL_HEAVY_T) > bölme duvar; P.lw.wall cadPen içinde.
// İçi her zaman açık kalsın diye kenar t · 0.3 ile sınırlı.
function wallHollowSvg(f) {
  const C = pal();
  if (!C.outline) return '';
  const SW = new Map();
  for (const w of f.walls || []) if (!w.wt || w.wt === 'solid') SW.set(w, Math.min(cadPen(cadWallRole(w)), w.t * 0.3));
  const solids = (f.walls || []).filter(w => SW.has(w) && w.t > SW.get(w) * 2 + 0.5);
  if (!solids.length) return '';
  let s = '';
  for (const w of solids) {
    const L = dist(w.a, w.b); if (L < 0.5) continue;
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, sw = SW.get(w);
    const endOff = p => {
      for (const o of solids) {
        if (o === w) continue;
        if (dist(p, o.a) <= 1 || dist(p, o.b) <= 1) return 0;
        const pr = segProj(p, o.a, o.b);
        if (pr.t > 0.01 && pr.t < 0.99 && pr.d <= o.t / 2 + 1) return -SW.get(o);
      }
      return Math.min(sw, L * 0.4);
    };
    const da = endOff(w.a), db = endOff(w.b);
    if (L - da - db <= 0.1) continue;
    const ax = w.a.x + ux * da, ay = w.a.y + uy * da;
    const bx = w.b.x - ux * db, by = w.b.y - uy * db;
    s += `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${C.bg}" stroke-width="${w.t - sw * 2}" stroke-linecap="butt" pointer-events="none"/>`;
  }
  const innerWalls = solids.map(w => ({ a: w.a, b: w.b, t: Math.max(0.5, w.t - SW.get(w) * 2), wt: 'solid' }));
  for (const j of wallJoints({ walls: innerWalls })) {
    s += `<polygon points="${j.poly.map(p => p.x + ',' + p.y).join(' ')}" fill="${C.bg}" stroke="${C.bg}" stroke-width="0.6" stroke-linejoin="round" pointer-events="none"/>`;
  }
  if (typeof hasComp === 'function') for (const w of solids) if (hasComp(w)) s += wallCompSvg(w, C);
  return s;
}
function wallDimSvg(w) {
  if (w.pid) return ''; // eğri duvar parçası: tek yay etiketi curvedDimSvg'de
  const L = wLen(w); if (L < 30) return '';
  const hit = ui.exporting ? 'pointer-events="none"' : `data-wdim="${w.id}" style="cursor:text"`; // tıkla → uzunluğu yaz (#36)
  const C = pal();
  let ang = wAng(w) * 180 / Math.PI; const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2;
  let flip = 1; if (ang > 90 || ang <= -90) { ang += 180; flip = -1; }
  const fs = clamp(13 / view.z, 9, 40), off = w.t / 2 + fs * 0.9;
  return `<text transform="translate(${mx} ${my}) rotate(${ang}) translate(0 ${-off})" text-anchor="middle" font-size="${fs}" fill="${C.sub}" stroke="${C.halo}" stroke-width="${fs * 0.25}" paint-order="stroke" font-family="Segoe UI,sans-serif" ${hit}>${fmtLen(L)}${wallTag(w)}</text>`;
}
// taban kotu etiketi: ▲ +220 / ▼ −50 (kat döşemesinden başlamayan duvar; IFC'de birleşen seviyeler)
function wallTag(w) { const e = Math.round(wallElev(w)); return (e ? ` · ${e > 0 ? '▲ +' : '▼ −'}${Math.abs(e)}` : '') + (wallTopOn(w) ? ' · ⌂' : '') + (isAccWall(w) ? ' · ⇔' : '') + (belSides(w).length ? ' · ≋' : ''); }
function opSvg(op, live, f) {
  const p = opPos(op, f); if (!p) return '';
  const C = pal(), w = op.w, t = p.t, hw = w / 2, ht = t / 2, sd = op.side || 1, sw = sd > 0 ? 1 : 0;
  const stk = `stroke="${C.stroke}" fill="none" stroke-width="2"`;
  // kapı malzemesi (#41): cam kanat = cam dolgulu kalın çizgi + ince kenar, cam bölmeli = çerçeve içinde cam, metal = kalın
  const host = f && f.walls ? f.walls.find(x => x.id === op.wall) : null, gate = isGate(op, host);
  const dm = isDoorOp(op) && !gate ? doorMat(op) : 'wood';
  const leafLn = (x1, y1, x2, y2) => {
    const xy = `x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`;
    if (C.outline) return `<line ${xy} stroke="${C.wall}" fill="none" stroke-width="${dm === 'metal' ? 2.6 : 1.8}"/>`;
    if (dm === 'glass') return `<line ${xy} stroke="${C.glass}" stroke-width="5" stroke-opacity="${C.lt ? 1 : 0.8}"/><line ${xy} stroke="${C.stroke}" stroke-width="1"/>`;
    if (dm === 'paneled') return `<line ${xy} stroke="${C.stroke}" stroke-width="3.6"/><line ${xy} stroke="${C.glass}" stroke-width="1.6"/>`;
    return `<line ${xy} ${stk}${dm === 'metal' ? ' stroke-width="3.2"' : ''}/>`;
  };
  let s = `<g transform="translate(${p.x} ${p.y}) rotate(${p.ang})">`;
  s += `<rect x="${-hw}" y="${-ht - 1}" width="${w}" height="${t + 2}" fill="${C.bg}"/>`;
  s += `<g transform="scale(${op.flip ? -1 : 1} 1)">`;
  if (op.type === 'door') {
    if (op.open) s += leafLn(-hw, 0, -hw, sd * w);
    else s += leafLn(-hw, 0, hw, 0);
    s += `<path d="M${hw} 0A${w} ${w} 0 0 ${sw} ${-hw} ${sd * w}" stroke="${C.swing}" fill="none" stroke-width="1.2" stroke-dasharray="4 3"/>`;
  } else if (op.type === 'double') {
    const l = w / 2;
    if (op.open) s += leafLn(-hw, 0, -hw, sd * l) + leafLn(hw, 0, hw, sd * l);
    else s += leafLn(-hw, 0, 0, 0) + leafLn(0, 0, hw, 0);
    s += `<path d="M0 0A${l} ${l} 0 0 ${sw} ${-hw} ${sd * l}M0 0A${l} ${l} 0 0 ${1 - sw} ${hw} ${sd * l}" stroke="${C.swing}" fill="none" stroke-width="1.2" stroke-dasharray="4 3"/>`;
  } else if (op.type === 'slide' && gate) { // sürgülü bahçe kapısı: çitin yanında tek kanat, kesikli = kayacağı / kaydığı yer
    const y = sd * (ht + 3), x0 = op.open ? -hw - w : -hw, xg = op.open ? -hw : -hw - w;
    s += `<rect x="${xg}" y="${y - 2}" width="${w}" height="4" stroke="${C.swing}" fill="none" stroke-width="1" stroke-dasharray="4 3"/><rect x="${x0}" y="${y - 2}" width="${w}" height="4" ${C.outline ? `stroke="${C.wall}" fill="${C.bg}" stroke-width="1.4"` : stk}/>`;
  } else if (op.type === 'slide') {
    const sx = op.open ? -hw : -hw + w * 0.45;
    const sf = C.outline ? ` fill="${C.bg}"` : (dm === 'glass' || dm === 'paneled' ? ` fill="${C.glass}" fill-opacity="${C.lt ? 1 : 0.6}"` : '');
    const slideStk = C.outline ? `stroke="${C.wall}" fill="none" stroke-width="1.4"` : stk;
    s += `<rect x="${-hw}" y="${-ht * 0.7}" width="${w * 0.55}" height="${ht * 0.7}" ${slideStk}${sf}/><rect x="${sx}" y="0" width="${w * 0.55}" height="${ht * 0.7}" ${slideStk}${sf}/>`;
  } else if (op.type === 'arch') {
    s += `<line x1="${-hw}" y1="${-ht}" x2="${hw}" y2="${-ht}" stroke="${C.swing}" stroke-dasharray="5 4" stroke-width="1.2"/><line x1="${-hw}" y1="${ht}" x2="${hw}" y2="${ht}" stroke="${C.swing}" stroke-dasharray="5 4" stroke-width="1.2"/>`;
  } else {
    if (C.outline) s += `<rect x="${-hw}" y="${-ht}" width="${w}" height="${t}" fill="${C.bg}" stroke="${C.wall}" stroke-width="1.5"/><line x1="${-hw}" y1="-1.5" x2="${hw}" y2="-1.5" stroke="${C.dim}" stroke-width="1.1"/><line x1="${-hw}" y1="1.5" x2="${hw}" y2="1.5" stroke="${C.dim}" stroke-width="1.1"/>`;
    else s += `<rect x="${-hw}" y="${-ht}" width="${w}" height="${t}" fill="${C.glass}" fill-opacity="${C.lt ? 1 : 0.45}" stroke="${C.stroke}" stroke-width="2"/><line x1="${-hw}" y1="0" x2="${hw}" y2="0" stroke="${C.stroke}" stroke-width="1.4"/>`;
  }
  s += `</g>`;
  s += `<line x1="${-hw}" y1="${-ht}" x2="${-hw}" y2="${ht}" stroke="${C.wall}" stroke-width="2"/><line x1="${hw}" y1="${-ht}" x2="${hw}" y2="${ht}" stroke="${C.wall}" stroke-width="2"/>`;
  if (live) s += `<rect data-id="${op.id}" x="${-hw}" y="${-Math.max(ht, 8 / view.z) - 4}" width="${w}" height="${2 * Math.max(ht, 8 / view.z) + 8}" fill="transparent" style="cursor:pointer"/>`;
  return s + '</g>';
}
/* ROOF-PARAM:BEGIN — parametrik çatı (#115, #175). Saf JS: app.js ve mcp/server.js'te birebir aynı (tests/parametric-roof.test.js denetler).
   Öğe: { k: 'roof', roofType: flat|gable|hip|shed, pitch°, ridge (mahya kaçıklığı, derinliğin oranı −0.45..0.45),
   ridgeDir: 'w' (mahya genişlik boyunca) | 'd', hip (kırma ucu, yarı genişliğin oranı; yoksa eşit eğim), over (saçak cm), th (kalınlık cm),
   rmat (kaplama), pts?: [{x, y}, …] }. w × d = duvar hattındaki ayak izi; saçak bunun dışına taşar ve eğimle aşağı iner. z = 0 öğenin tabanı (elev = duvar üstü)
   = çatının alt yüzü duvar hattında. Yüzler yerel cm (merkez 0,0), dışa bakar; IFC çatılarının faces / fbase alanlarına dokunulmaz. */
const ROOF_TYPES = { flat: ['Düz', 'Flat'], gable: ['Beşik', 'Gable'], hip: ['Kırma', 'Hip'], shed: ['Tek eğimli', 'Shed'] };
const ROOF_MATS = { tile: ['Kiremit', 'Clay tile'], shingle: ['Şıngıl', 'Shingle'], metal: ['Kenet metal', 'Standing-seam metal'], slate: ['Arduvaz', 'Slate'], concrete: ['Beton / teras', 'Concrete / terrace'], none: ['Düz renk', 'Plain colour'] };
const ROOF_PITCH_MAX = 75, ROOF_OVER_MAX = 300;
const isParamRoof = o => !!o && o.k === 'roof' && Object.prototype.hasOwnProperty.call(ROOF_TYPES, o.roofType);
const hasRoofPts = o => !!o && Array.isArray(o.pts) && o.pts.length >= 3;
function roofPolyArea(poly) { let A = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; A += a[0] * b[1] - b[0] * a[1]; } return A / 2; }
function cleanRoofPts(pts) {
  if (!Array.isArray(pts) || pts.length < 3 || pts.length > 64) return null;
  const out = [];
  for (const p of pts) {
    if (!p || !isFinite(p.x) || !isFinite(p.y)) return null;
    const x = Math.round(+p.x * 10) / 10, y = Math.round(+p.y * 10) / 10;
    if (!out.length || Math.hypot(x - out[out.length - 1].x, y - out[out.length - 1].y) >= 0.5) out.push({ x, y });
  }
  if (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < 0.5) out.pop();
  if (out.length < 3 || Math.abs(roofPolyArea(out.map(p => [p.x, p.y]))) < 25) return null;
  return out;
}
function roofPolyConvex(poly) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], c = poly[(i + 2) % poly.length];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-5) return false;
  }
  return true;
}
function roofPolySelfHit(poly) {
  const n = poly.length, ccw = (a, b, c) => (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = poly[i], b = poly[(i + 1) % n], c = poly[j], d = poly[(j + 1) % n];
    const d1 = ccw(a, b, c), d2 = ccw(a, b, d), d3 = ccw(c, d, a), d4 = ccw(c, d, b);
    if (((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6))) return true;
  }
  return false;
}
function roofOffsetPoly(poly, over) {
  if (!(over > 0) || poly.length < 3) return poly.map(p => [p[0], p[1]]);
  const lines = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 1e-4) continue;
    const nx = dy / L, ny = -dx / L;
    lines.push({ nx, ny, c: nx * a[0] + ny * a[1] + over, a, b });
  }
  if (lines.length < 3) return poly.map(p => [p[0], p[1]]);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const e0 = lines[i], e1 = lines[(i + 1) % lines.length], v = e0.b, det = e0.nx * e1.ny - e0.ny * e1.nx;
    if (Math.abs(det) > 1e-6) {
      const ix = (e0.c * e1.ny - e0.ny * e1.c) / det, iy = (e0.nx * e1.c - e0.c * e1.nx) / det;
      if (Math.hypot(ix - v[0], iy - v[1]) <= Math.max(over * 2.5, 1)) { out.push([ix, iy]); continue; }
    }
    out.push([v[0] + e0.nx * over, v[1] + e0.ny * over]);
    if (e0.nx * e1.nx + e0.ny * e1.ny < 0.99) out.push([v[0] + e1.nx * over, v[1] + e1.ny * over]);
  }
  return out;
}
function roofSplitHoriz(poly, yr) {
  const ps = poly.map(p => [p[0], Math.abs(p[1] - yr) < 1e-4 ? yr + 1e-3 : p[1]]);
  const V = [], xs = [];
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i], b = ps[(i + 1) % ps.length];
    V.push({ p: a, cr: false });
    if ((a[1] < yr) !== (b[1] < yr)) {
      const ix = a[0] + (b[0] - a[0]) * (yr - a[1]) / (b[1] - a[1]);
      const vi = V.length; V.push({ p: [ix, yr], cr: true }); xs.push(vi);
    }
  }
  if (!xs.length) return ps[0][1] < yr ? { n: [poly], s: [] } : { n: [], s: [poly] };
  const byX = xs.slice().sort((i, j) => V[i].p[0] - V[j].p[0]), partner = new Map();
  for (let k = 0; k + 1 < byX.length; k += 2) { partner.set(byX[k], byX[k + 1]); partner.set(byX[k + 1], byX[k]); }
  const out = { n: [], s: [] };
  for (const [key, isN] of [['n', true], ['s', false]]) {
    const used = new Set();
    for (const start of xs) {
      if (used.has(start) || (V[(start + 1) % V.length].p[1] < yr) !== isN) continue;
      const loop = []; let cur = start, guard = 0;
      while (guard++ <= V.length * 2 + 4) {
        used.add(cur); loop.push(V[cur].p);
        cur = (cur + 1) % V.length;
        while (!V[cur].cr && guard++ <= V.length * 2 + 4) { loop.push(V[cur].p); cur = (cur + 1) % V.length; }
        used.add(cur); loop.push(V[cur].p);
        cur = partner.get(cur);
        if (cur == null || cur === start) break;
      }
      if (loop.length >= 3 && Math.abs(roofPolyArea(loop)) >= 1) out[key].push(roofPolyArea(loop) < 0 ? loop.slice().reverse() : loop);
    }
  }
  return out;
}
function roofOnOuterEdge(a, b, P1) {
  for (let i = 0; i < P1.length; i++) {
    const u = P1[i], v = P1[(i + 1) % P1.length], dx = v[0] - u[0], dy = v[1] - u[1], l2 = dx * dx + dy * dy;
    if (l2 < 1e-6) continue;
    const l = Math.sqrt(l2);
    const da = Math.abs((a[0] - u[0]) * dy - (a[1] - u[1]) * dx) / l, db = Math.abs((b[0] - u[0]) * dy - (b[1] - u[1]) * dx) / l;
    if (da > 1e-2 || db > 1e-2) continue;
    const ta = ((a[0] - u[0]) * dx + (a[1] - u[1]) * dy) / l2, tb = ((b[0] - u[0]) * dx + (b[1] - u[1]) * dy) / l2;
    if (ta >= -1e-3 && ta <= 1 + 1e-3 && tb >= -1e-3 && tb <= 1 + 1e-3) return true;
  }
  return false;
}
// tek okuyucu: eksik / geçersiz alanlar varsayılana düşer
function roofP(o) {
  o = o || {};
  const num = (v, d, a, b) => { if (v == null || v === '') return d; v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
  const type = ROOF_TYPES[o.roofType] ? o.roofType : 'gable', flat = type === 'flat';
  return {
    type, flat,
    pitch: flat ? 0 : num(o.pitch, 30, 1, ROOF_PITCH_MAX),
    ridge: type === 'gable' || type === 'hip' ? num(o.ridge, 0, -0.45, 0.45) : 0,
    dir: o.ridgeDir === 'd' ? 'd' : 'w',
    hip: num(o.hip, null, 0.05, 1),
    over: num(o.over, flat ? 0 : 50, 0, ROOF_OVER_MAX),
    th: num(o.th, 20, 2, 80),
    mat: ROOF_MATS[o.rmat] ? o.rmat : flat ? 'concrete' : 'tile',
  };
}
// alanları temizle (normalizeProject): yalnızca parametrik çatılar; geçersiz değerler silinir ya da sınıra çekilir
function cleanRoof(o) {
  if (!o || o.k !== 'roof' || o.roofType == null) return o;
  if (!ROOF_TYPES[o.roofType]) { delete o.roofType; return o; }
  const q = roofP(o);
  for (const k of ['pitch', 'over', 'th']) if (o[k] != null) o[k] = q[k];
  if (o.ridge != null) o.ridge = num0(o.ridge, -0.45, 0.45);
  if (o.hip != null) { if (q.hip == null) delete o.hip; else o.hip = q.hip; }
  if (o.ridgeDir != null && o.ridgeDir !== 'd') delete o.ridgeDir;
  if (o.rmat != null && !ROOF_MATS[o.rmat]) delete o.rmat;
  if (o.pts != null) { const cp = cleanRoofPts(o.pts); if (cp) o.pts = cp; else delete o.pts; }
  o.h = roofHeight(o);
  return o;
}
function num0(v, a, b) { v = +v; return v === v && isFinite(v) ? Math.max(a, Math.min(b, v)) : 0; }
// mahya düzlemleri: alt yüz z = a·x + b·y + c (yerel çerçeve: mahya x' boyunca, W × D)
function roofPlanes(q, W, D) {
  const hw = W / 2, hd = D / 2, t = Math.tan(q.pitch * Math.PI / 180);
  if (q.flat) return [[0, 0, 0]];
  if (q.type === 'shed') return [[0, -t, hd * t]];                                  // arka (−y) yüksek, ön saçak (+y) alçak
  const yr = q.ridge * D, H = hd * t, sN = H / Math.max(1, yr + hd), sS = H / Math.max(1, hd - yr);
  const out = [[0, sN, sN * hd], [0, -sS, sS * hd]];                                // kuzey (y < mahya) ve güney yüzleri
  if (q.type === 'hip') { const run = q.hip == null ? Math.min(hw, hd) : q.hip * hw, sE = H / Math.max(1, run); out.push([sE, 0, sE * hw], [-sE, 0, sE * hw]); }
  return out;
}
// mahya yüksekliği (duvar hattından) ve toplam yükseklik (o.h): mahya + kalınlık
function roofRise(o) {
  const q = roofP(o), sw = q.dir === 'd';
  if (q.flat) return 0;
  if (hasRoofPts(o)) {
    if (q.type === 'hip') {
      const fs = roofParamFaces(Object.assign({}, o, { over: 0, th: 0 }));
      let mz = 0; for (const f of fs) for (const p of f) if (p[2] > mz) mz = p[2];
      return mz;
    }
    const ys = o.pts.map(p => sw ? -p.x : p.y), span = Math.max(...ys) - Math.min(...ys);
    return Math.tan(q.pitch * Math.PI / 180) * (q.type === 'shed' ? span : span / 2);
  }
  const D = sw ? +o.w || 0 : +o.d || 0;
  return Math.tan(q.pitch * Math.PI / 180) * (q.type === 'shed' ? D : D / 2);
}
function roofHeight(o) { return Math.round((roofRise(o) + roofP(o).th) * 10) / 10; }
// dışbükey çokgeni a·x + b·y + c ≤ 0 yarı düzlemiyle kırp (Sutherland–Hodgman)
function roofClip(poly, a, b, c) {
  const out = [], f = p => a * p[0] + b * p[1] + c;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
    if (fp <= 1e-9) out.push(p);
    if ((fp < -1e-9 && fq > 1e-9) || (fp > 1e-9 && fq < -1e-9)) { const s = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]); }
  }
  return out;
}
// yüzler: her düzlemin en alçak olduğu bölge (min-düzlem yükseklik alanı) üst (+th) ve alt yüz olarak; dış kenarlarda yan yüzler
function roofParamFaces(o) {
  const q = roofP(o), sw = q.dir === 'd', z = (P, x, y) => P[0] * x + P[1] * y + P[2];
  if (hasRoofPts(o)) {
    let P0 = o.pts.map(p => sw ? [p.y, -p.x] : [p.x, p.y]);
    if (roofPolyArea(P0) < 0) P0 = P0.slice().reverse();
    if (P0.length >= 3 && roofPolyArea(P0) >= 10 && !roofPolySelfHit(P0)) {
      let P1 = q.over > 0 ? roofOffsetPoly(P0, q.over) : P0.map(p => [p[0], p[1]]);
      if (!P1 || P1.length < 3 || roofPolyArea(P1) < 10 || roofPolySelfHit(P1)) P1 = P0.map(p => [p[0], p[1]]);
      const faces = [], emit = (poly, P, checkOuter) => {
        if (poly.length < 3 || Math.abs(roofPolyArea(poly)) < 1) return;
        const pl = roofPolyArea(poly) < 0 ? poly.slice().reverse() : poly;
        faces.push(pl.map(p => [p[0], p[1], z(P, p[0], p[1]) + q.th]));
        faces.push(pl.map(p => [p[0], p[1], z(P, p[0], p[1])]).reverse());
        for (let k = 0; k < pl.length; k++) {
          const a = pl[k], b = pl[(k + 1) % pl.length];
          if (checkOuter && !roofOnOuterEdge(a, b, P1)) continue;
          const za = z(P, a[0], a[1]), zb = z(P, b[0], b[1]);
          faces.push([[a[0], a[1], za], [b[0], b[1], zb], [b[0], b[1], zb + q.th], [a[0], a[1], za + q.th]]);
        }
      };
      const t = Math.tan(q.pitch * Math.PI / 180);
      if (q.flat) emit(P1, [0, 0, 0], false);
      else if (q.type === 'shed') {
        const yMax0 = Math.max(...P0.map(p => p[1]));
        emit(P1, [0, -t, yMax0 * t], false);
      } else if (q.type === 'gable') {
        const ys0 = P0.map(p => p[1]), yMin0 = Math.min(...ys0), yMax0 = Math.max(...ys0), span = Math.max(1, yMax0 - yMin0);
        const yr = (yMin0 + yMax0) / 2 + q.ridge * span, H = (span / 2) * t;
        const sN = H / Math.max(1, yr - yMin0), sS = H / Math.max(1, yMax0 - yr);
        const pN = [0, sN, -sN * yMin0], pS = [0, -sS, sS * yMax0];
        if (roofPolyConvex(P1)) {
          emit(roofClip(P1, 0, 1, -yr), pN, true);
          emit(roofClip(P1, 0, -1, yr), pS, true);
        } else {
          const sp = roofSplitHoriz(P1, yr);
          for (const pn of sp.n) emit(pn, pN, true);
          for (const ps of sp.s) emit(ps, pS, true);
        }
      } else if (q.type === 'hip') {
        if (roofPolyConvex(P0) && roofPolyConvex(P1)) {
          const pl = [];
          for (let i = 0; i < P0.length; i++) {
            const a = P0[i], b = P0[(i + 1) % P0.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (L < 1e-4) continue;
            const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;
            pl.push([-t * nx, -t * ny, t * (nx * a[0] + ny * a[1])]);
          }
          pl.forEach((P, i) => {
            let poly = P1;
            pl.forEach((Q, j) => { if (j !== i && poly.length) poly = roofClip(poly, P[0] - Q[0], P[1] - Q[1], P[2] - Q[2] - (j < i ? 1e-7 : 0)); });
            emit(poly, P, true);
          });
        } else {
          let sx = 0, sy = 0, sA = 0;
          for (let i = 0; i < P0.length; i++) { const a = P0[i], b = P0[(i + 1) % P0.length], c = a[0] * b[1] - b[0] * a[1]; sA += c; sx += (a[0] + b[0]) * c; sy += (a[1] + b[1]) * c; }
          const cx = Math.abs(sA) > 1e-4 ? sx / (3 * sA) : 0, cy = Math.abs(sA) > 1e-4 ? sy / (3 * sA) : 0;
          const triA = (a, b) => (a[0] - cx) * (b[1] - cy) - (a[1] - cy) * (b[0] - cx);
          const star = P0.every((a, i) => triA(a, P0[(i + 1) % P0.length]) > 1) && P1.every((a, i) => triA(a, P1[(i + 1) % P1.length]) > 1);
          if (star) {
            const dMin = Math.min(...P0.map((a, i) => { const b = P0[(i + 1) % P0.length]; return triA(a, b) / Math.hypot(b[0] - a[0], b[1] - a[1]); }));
            const H = Math.max(1, dMin) * t, ze = -q.over * t;
            for (let i = 0; i < P1.length; i++) {
              const a = P1[i], b = P1[(i + 1) % P1.length];
              faces.push([[a[0], a[1], ze + q.th], [b[0], b[1], ze + q.th], [cx, cy, H + q.th]]);
              faces.push([[b[0], b[1], ze], [a[0], a[1], ze], [cx, cy, H]]);
              faces.push([[a[0], a[1], ze], [b[0], b[1], ze], [b[0], b[1], ze + q.th], [a[0], a[1], ze + q.th]]);
            }
          } else emit(P1, [0, 0, 0], false);
        }
      }
      if (faces.length) {
        const rot = sw ? faces.map(f => f.map(p => [-p[1], p[0], p[2]])) : faces;
        let V = 0;
        for (const f of rot) for (let k = 1; k + 1 < f.length; k++) { const a = f[0], b = f[k], c = f[k + 1], ay = -a[1], by = -b[1], cy = -c[1]; V += a[0] * (by * c[2] - b[2] * cy) - ay * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * cy - by * c[0]); }
        return V < 0 ? rot.map(f => f.slice().reverse()) : rot;
      }
    }
  }
  const W = Math.max(1, sw ? +o.d || 0 : +o.w || 0), D = Math.max(1, sw ? +o.w || 0 : +o.d || 0);
  const X = W / 2 + q.over, Y = D / 2 + q.over, R = [[-X, -Y], [X, -Y], [X, Y], [-X, Y]], pl = roofPlanes(q, W, D), faces = [];
  const edge = (p, k) => (k === 'x' && (Math.abs(p[0] + X) < 1e-6 || Math.abs(p[0] - X) < 1e-6)) || (k === 'y' && (Math.abs(p[1] + Y) < 1e-6 || Math.abs(p[1] - Y) < 1e-6));
  pl.forEach((P, i) => {
    let poly = R;
    pl.forEach((Q, j) => { if (j !== i && poly.length) poly = roofClip(poly, P[0] - Q[0], P[1] - Q[1], P[2] - Q[2] - (j < i ? 1e-7 : 0)); });
    let A = 0; for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; A += a[0] * b[1] - b[0] * a[1]; }
    if (poly.length < 3 || Math.abs(A) < 2) return;
    faces.push(poly.map(p => [p[0], p[1], z(P, p[0], p[1]) + q.th]));
    faces.push(poly.map(p => [p[0], p[1], z(P, p[0], p[1])]).reverse());
    for (let k = 0; k < poly.length; k++) {                                      // dış sınırdaki kenar: alın / saçak yüzü
      const a = poly[k], b = poly[(k + 1) % poly.length];
      const sx = Math.abs(a[0] - b[0]) < 1e-6 && edge(a, 'x'), sy = Math.abs(a[1] - b[1]) < 1e-6 && edge(a, 'y');
      if (!sx && !sy) continue;
      const za = z(P, a[0], a[1]), zb = z(P, b[0], b[1]);
      faces.push([[a[0], a[1], za], [b[0], b[1], zb], [b[0], b[1], zb + q.th], [a[0], a[1], za + q.th]]);
    }
  });
  const rot = sw ? faces.map(f => f.map(p => [-p[1], p[0], p[2]])) : faces;     // mahya d boyunca: 90° döndür (sarım korunur)
  // dışa bakış: sağ elli (x, −y, z) çerçevede işaretli hacim pozitif olsun (Revit / IFC dışa aktarımı bunu bekler)
  let V = 0;
  for (const f of rot) for (let k = 1; k + 1 < f.length; k++) { const a = f[0], b = f[k], c = f[k + 1], ay = -a[1], by = -b[1], cy = -c[1]; V += a[0] * (by * c[2] - b[2] * cy) - ay * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * cy - by * c[0]); }
  return V < 0 ? rot.map(f => f.slice().reverse()) : rot;
}
/* ROOF-PARAM:END */
/* ---------- Çatı öğesi (IFC çatıları): k: 'roof', faces = [[[x, y, z], …], …] yerel (merkez 0,0; z tabandan),
   fbase = yüzlerin tasarlandığı kutu; w / d / h değişince yüzler orantılı ölçeklenir (yeniden boyutlandır / grup ölçeği çalışır). */
function roofFaces(o) {
  if (isParamRoof(o)) return roofParamFaces(o); // parametrik çatı (#115): yüzler parametrelerden
  const fb = o.fbase || { w: o.w, d: o.d, h: o.h }, sx = o.w / (fb.w || 1), sy = o.d / (fb.d || 1), sz = o.h / (fb.h || 1);
  return (Array.isArray(o.faces) ? o.faces : []).filter(f => Array.isArray(f) && f.length >= 3).map(f => f.map(p => [(+p[0] || 0) * sx, (+p[1] || 0) * sy, (+p[2] || 0) * sz]));
}
// eğimli duvar üstü (#96) (#178): [[t, h], …] veya [[t, hP, hM], …] t 0 → 1 artan, h 10..2000 cm; geçersizse null
function cleanWallTop(v) {
  if (!Array.isArray(v) || v.length < 2 || v.length > 500) return null;
  const out = v.map(p => {
    if (!Array.isArray(p) || !isFinite(p[0]) || !isFinite(p[1])) return null;
    const t = Math.round(+p[0] * 10000) / 10000, h1 = Math.round(+p[1] * 10) / 10;
    if (p.length >= 3 && p[2] != null) {
      if (!isFinite(p[2])) return null;
      const h2 = Math.round(+p[2] * 10) / 10;
      return Math.abs(h1 - h2) < 0.1 ? [t, h1] : [t, h1, h2];
    }
    return [t, h1];
  });
  if (!out.every(Boolean) || out[0][0] !== 0 || out[out.length - 1][0] !== 1) return null;
  for (let i = 0; i < out.length; i++) {
    if (out[i][1] < 10 || out[i][1] > 2000 || (out[i].length >= 3 && (out[i][2] < 10 || out[i][2] > 2000)) || (i && out[i][0] < out[i - 1][0])) return null;
  }
  return out;
}
/* ---------- Eğimli duvar üstü (#96, #176, #178) ----------
   w.top = [[t, h], …] veya [[t, hP, hM], …]: duvarın üst profili (t: a → b boyunca 0..1, hP: +n yüzü, hM: −n yüzü, cm),
   t 0 ile başlar 1 ile biter. Dolu ve cam cephe duvarlarında çalışır; w.h her zaman profilin en yüksek noktasıdır. */
const canAttachWall = w => !!w && (isSolidWall(w) || w.wt === 'curtain');
const wallTopOn = w => !!w && canAttachWall(w) && Array.isArray(w.top) && w.top.length >= 2;
const wallTopH = (p, side = 0) => p.length >= 3 ? (side === 2 ? Math.max(p[1], p[2]) : side > 0 ? p[1] : side < 0 ? p[2] : Math.min(p[1], p[2])) : p[1];
const wallTopMax = w => wallTopOn(w) ? Math.max(...w.top.map(p => wallTopH(p, 2))) : (+w.h || 0);
const wallTopHasBevel = w => wallTopOn(w) && w.top.some(p => p.length >= 3 && Math.abs(p[1] - p[2]) >= 0.5);
function wallTopFaceAt(w, d, side = 0) { // d: a ucundan cm, side: 0=min, 1=+n, -1=-n, 2=max
  if (!wallTopOn(w)) return +w.h || 0;
  const T = w.top, t = clamp(d / (wLen(w) || 1), 0, 1);
  for (let i = 1; i < T.length; i++) if (t <= T[i][0] || i === T.length - 1) {
    const t0 = T[i - 1][0], t1 = T[i][0], h0 = wallTopH(T[i - 1], side), h1 = wallTopH(T[i], side);
    return t1 > t0 ? h0 + (h1 - h0) * clamp((t - t0) / (t1 - t0), 0, 1) : h1;
  }
  return +w.h || 0;
}
function wallTopAt(w, d) { return wallTopFaceAt(w, d, 0); } // d: a ucundan cm → açıklık / güvenli alt yükseklik
function wallTopPts(w, d0, d1, side = 0) { // [d0, d1] arasındaki profil köşeleri [[d, h]] (iki uç dahil)
  const L = wLen(w) || 1, out = [[d0, wallTopFaceAt(w, d0, side)]];
  if (wallTopOn(w)) for (const p of w.top) { const d = p[0] * L; if (d > d0 + 0.01 && d < d1 - 0.01) out.push([d, wallTopFaceAt(w, d, side)]); }
  out.push([d1, wallTopFaceAt(w, d1, side)]); return out;
}
const wallTopMin = (w, d0, d1) => Math.min(...wallTopPts(w, d0, d1, 0).map(p => p[1]));
// referans yüzey: öğenin yüzleri kat koordinatında [[x, y, z], …] (z kat döşemesinden); çatı yüzleri, değilse (eğik) kutunun 6 yüzü
function surfFaces(o) {
  if (!o || o.k === 'stairs' || o.k === 'ramp') return [];
  const r = (+o.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), e = furnElev(o);
  const W = (x, y, z) => [o.x + x * c - y * sn, o.y + x * sn + y * c, z];
  if (o.k === 'roof') return roofFaces(o).map(q => q.map(p => W(p[0], p[1], p[2] + e)));
  const M = partRotM(o.rx, o.ry, 0), hw = o.w / 2, hd = o.d / 2, hh = o.h / 2;
  const lift = Math.abs(M[2][0]) * hw + Math.abs(M[2][1]) * hd + Math.abs(M[2][2]) * hh; // furnTiltGroup gibi: en alt köşe döşemede (+ elev)
  const V = (a, b, cc) => { const x = a * hw, y = b * hd, z = cc * hh; return W(M[0][0] * x + M[0][1] * y + M[0][2] * z, M[1][0] * x + M[1][1] * y + M[1][2] * z, e + lift + M[2][0] * x + M[2][1] * y + M[2][2] * z); };
  return [[[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]],
    [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]].map(q => q.map(p => V(...p)));
}
// (x, y) noktasının üstünden geçen düşey doğrunun yüzleri kestiği kotlar (düşey yüzler atlanır)
// referans yüzeyler i katının döşemesine göre: başka kattaki çatı / eğik öğe, kat kotu farkı kadar kaydırılır
function surfFacesOn(ref, i) {
  const fs = surfFaces(ref.o), dz = ref.floorIdx == null ? 0 : floorElev(ref.floorIdx) - floorElev(i);
  return dz ? fs.map(q => q.map(p => [p[0], p[1], p[2] + dz])) : fs;
}
function surfHits(faces, x, y) {
  const out = [];
  for (const q of faces) {
    let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); cx += a[0]; cy += a[1]; cz += a[2]; }
    if (Math.abs(nz) < 1e-3 * Math.hypot(nx, ny, nz)) continue;
    cx /= q.length; cy /= q.length; cz /= q.length;
    if (!pointInPoly({ x, y }, q.map(p => ({ x: p[0], y: p[1] })))) continue;
    out.push(cz - (nx * (x - cx) + ny * (y - cy)) / nz);
  }
  return out;
}
// duvarın yüzeye göre üst profili: eksen + iki yüz boyunca örnekler, her noktada tabanın 20 cm üstündeki en alçak yüzey (çatının alt yüzü);
// duvar kalınlığı boyunca eğimli çatıda boşluk kalmasın diye +n ve −n yüzleri ayrı profilde tutulur (#178). Yüzey hiç yoksa null.
function wallSurfProfile(w, faces) {
  const L = wLen(w); if (L < 1 || !faces.length) return null;
  const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy * w.t / 2, ny = ux * w.t / 2, base = wallElev(w);
  const n = clamp(Math.ceil(L / 5), 2, 400), pts = []; let any = false;
  const minHit = (x, y) => { const zs = surfHits(faces, x, y).filter(z => z > base + 20); return zs.length ? Math.min(...zs) : Infinity; };
  for (let i = 0; i <= n; i++) {
    const d = L * i / n, px = w.a.x + ux * d, py = w.a.y + uy * d;
    const z0 = minHit(px, py), zP = minHit(px + nx, py + ny), zM = minHit(px - nx, py - ny);
    if (z0 < Infinity || zP < Infinity || zM < Infinity) {
      any = true;
      let hp = zP < Infinity ? zP : (z0 < Infinity ? z0 : zM);
      let hm = zM < Infinity ? zM : (z0 < Infinity ? z0 : zP);
      if (z0 < Infinity && z0 < (hp + hm) / 2 - 0.2) { // içbükey vadi kırılması: kesit ekseninden yukarı taşmasın
        if (hp > z0 && hm > z0) { hp = z0; hm = z0; }
        else if (hp > hm) hp = Math.max(hm, 2 * z0 - hm);
        else hm = Math.max(hp, 2 * z0 - hp);
      }
      pts.push([d, Math.max(10, hp - base), Math.max(10, hm - base)]);
    } else {
      pts.push([d, wallTopFaceAt(w, d, 1), wallTopFaceAt(w, d, -1)]);
    }
  }
  if (!any) return null;
  // Douglas-Peucker (0.5 cm): iki yüz için ortak kırık noktaları kalır, düz parçalar iki noktaya iner
  const keep = new Array(pts.length).fill(false); keep[0] = keep[pts.length - 1] = true;
  const dp = (i0, i1) => {
    let mi = -1, md = 0.5;
    for (let i = i0 + 1; i < i1; i++) {
      const [d0, p0, m0] = pts[i0], [d1, p1, m1] = pts[i1], t = (pts[i][0] - d0) / (d1 - d0);
      const dd = Math.max(Math.abs(pts[i][1] - (p0 + (p1 - p0) * t)), Math.abs(pts[i][2] - (m0 + (m1 - m0) * t)));
      if (dd > md) { md = dd; mi = i; }
    }
    if (mi > 0) { keep[mi] = true; dp(i0, mi); dp(mi, i1); }
  };
  dp(0, pts.length - 1);
  return pts.filter((_, i) => keep[i]).map(([d, hp, hm]) => {
    const rP = Math.round(hp * 10) / 10, rM = Math.round(hm * 10) / 10;
    return Math.abs(rP - rM) >= 0.5 ? [partR(d / L), rP, rM] : [partR(d / L), rP];
  });
}
// duvarı yüzeye bağla: profil yazılır (düz çıktıysa yalnızca w.h), açıklıklar yerel yüksekliğe sığdırılır. true = değişti
function attachWallTop(w, faces, f = F()) {
  if (!canAttachWall(w)) return false;
  const prof = wallSurfProfile(w, faces); if (!prof) return false;
  const hs = prof.flatMap(p => p.length >= 3 ? [p[1], p[2]] : [p[1]]), hi = Math.max(...hs), lo = Math.min(...hs);
  if (hi - lo < 0.5) { delete w.top; w.h = Math.round(hi); } else { w.top = prof; w.h = hi; }
  fitOpsToWall(f, w);
  return true;
}
// [d0, d1] parçasının profili (kırpma / bölme): null = düz duvar
function wallTopSub(w, d0, d1) {
  if (!wallTopOn(w) || d1 - d0 <= 0.5) return null;
  const tpP = wallTopPts(w, d0, d1, 1), tpM = wallTopPts(w, d0, d1, -1);
  return tpP.map(([d, hP], i) => {
    const hM = tpM[i][1], rP = Math.round(hP * 10) / 10, rM = Math.round(hM * 10) / 10;
    return Math.abs(rP - rM) >= 0.5 ? [partR((d - d0) / (d1 - d0)), rP, rM] : [partR((d - d0) / (d1 - d0)), rP];
  });
}
function setWallTop(w, tp) {
  if (!tp) return;
  const hs = tp.flatMap(p => p.length >= 3 ? [p[1], p[2]] : [p[1]]), hi = Math.max(...hs), lo = Math.min(...hs);
  if (hi - lo < 0.5) delete w.top; else w.top = tp;
  w.h = hi;
}
function detachWallTop(w) { if (!w.top) return false; delete w.top; return true; } // düz üst: w.h (profilin en yüksek noktası) kalır

// yukarıdan görünen yüzler: düşey olmayan ve merkezinin üstünde daha yüksek bir yüz bulunmayanlar (alt / saçak altı yüzleri elenir)
const roofTopCache = new WeakMap();
function roofTopFaces(f) {
  const pr = isParamRoof(f), ck = pr ? f : f.faces; // parametrik çatı: önbellek öğenin kendisine, anahtar parametreleri de içerir
  const key = [f.w, f.d, f.h, f.fbase && f.fbase.w, f.fbase && f.fbase.d, f.fbase && f.fbase.h, pr ? JSON.stringify(roofP(f)) : '', f.pts ? JSON.stringify(f.pts) : ''].join('|'), hit = ck && typeof ck === 'object' && roofTopCache.get(ck);
  if (hit && hit.key === key) return hit.out;
  const fl = roofFaces(f).map(q => {
    let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); cx += a[0]; cy += a[1]; cz += a[2]; }
    return { q, n: [nx, ny, nz], c: [cx / q.length, cy / q.length, cz / q.length], pts: q.map(p => ({ x: p[0], y: p[1] })) };
  }).filter(o => Math.abs(o.n[2]) > 1e-6 * (Math.abs(o.n[0]) + Math.abs(o.n[1]) + Math.abs(o.n[2]) + 1e-9) * 50);
  const zAt = (g, x, y) => g.c[2] - (g.n[0] * (x - g.c[0]) + g.n[1] * (y - g.c[1])) / g.n[2];
  const out = fl.filter(F => !fl.some(G => G !== F && pointInPoly({ x: F.c[0], y: F.c[1] }, G.pts) && zAt(G, F.c[0], F.c[1]) > F.c[2] + 0.5)).map(o => o.q);
  out.sort((a, b) => Math.max(...a.map(p => p[2])) - Math.max(...b.map(p => p[2])));
  if (ck && typeof ck === 'object') roofTopCache.set(ck, { key, out });
  return out;
}
// parametrik çatının kaplama çizgileri (#115): kiremit / şıngıl / arduvaz sıraları saçağa paralel, kenet metal dikişleri eğim boyunca,
// beton teras 60 cm derz ızgarası. Bölgeler dışbükey olduğundan her çizgi tek parça; yüz başına en çok 80 çizgi, tek <path>.
const ROOF_COURSE = { tile: 32, shingle: 25, slate: 24, metal: 45, concrete: 60 };
function roofCourseSvg(f, fs, sk) {
  const m = roofP(f).mat, sp = ROOF_COURSE[m]; if (!sp) return '';
  let d = '';
  const cut = (poly, nx, ny, s) => { // nx·x + ny·y = s doğrusunun çokgendeki parçası (dışbükey & içbükey)
    const hit = [];
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], fa = nx * a.x + ny * a.y - s, fb = nx * b.x + ny * b.y - s; if ((fa <= 0) !== (fb <= 0)) { const t = fa / (fa - fb); hit.push([a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t]); } }
    if (hit.length > 2) hit.sort((p, q) => (-ny * p[0] + nx * p[1]) - (-ny * q[0] + nx * q[1]));
    const r = v => Math.round(v * 10) / 10;
    for (let i = 0; i + 1 < hit.length; i += 2) d += `M${r(hit[i][0])} ${r(hit[i][1])}L${r(hit[i + 1][0])} ${r(hit[i + 1][1])}`;
  };
  for (const q of fs) {
    const poly = q.map(p => ({ x: p[0], y: p[1] })), [a, b, c] = q;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (Math.abs(nz) < 1e-9) continue;
    let gx = -nx / nz, gy = -ny / nz; const gl = Math.hypot(gx, gy);            // eğim yönü (plan)
    const dirs = gl < 1e-4 ? (m === 'concrete' ? [[1, 0], [0, 1]] : [[0, 1]]) : [m === 'metal' ? [-gy / gl, gx / gl] : [gx / gl, gy / gl]];
    for (const [ex, ey] of dirs) {
      const pr = poly.map(p => ex * p.x + ey * p.y), lo = Math.min(...pr), hi = Math.max(...pr), n = Math.min(80, Math.floor((hi - lo) / sp));
      const s0 = gl < 1e-4 ? Math.ceil(lo / sp) * sp : lo + ((hi - lo) - n * sp) / 2 + (n ? 0 : sp);
      for (let i = 0; i <= n; i++) { const s = s0 + i * sp; if (s > lo + 1 && s < hi - 1) cut(poly, ex, ey, s); }
    }
  }
  return d ? `<path d="${d}" fill="none" stroke="${sk}" stroke-opacity="0.55" stroke-width="0.7" vector-effect="non-scaling-stroke" pointer-events="none"/>` : '';
}
function roofSvg(f, col, fop, sk) {
  // yukarıdan bakış: en alçaktan en yükseğe, yalnızca görünen (üst) yüzler; mahya / kırma çizgileri kenarlardan okunur
  const fs = roofTopFaces(f), rop = pal().outline ? 0 : 0.07;
  // plan kuralı: çatı kesit düzleminin üstünde → çok hafif dolgu + kesikli kenarlar (mahya / kırma / saçak), alttaki plan okunur
  const dash = `stroke-dasharray="${Math.max(4, 8 / view.z)} ${Math.max(3, 5 / view.z)}"`;
  return fs.map(q => `<polygon points="${q.map(p => p[0] + ',' + p[1]).join(' ')}" fill="${col}" fill-opacity="${rop}" stroke="${sk}" stroke-width="1.4" ${dash} stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join('') + (isParamRoof(f) ? roofCourseSvg(f, fs, sk) : '')
    || `<rect x="${-f.w / 2}" y="${-f.d / 2}" width="${f.w}" height="${f.d}" fill="${col}" fill-opacity="${rop}" stroke="${sk}" stroke-width="1.4" ${dash}/>`;
}
// bilgisayarlı masa (deskPC) yerleşimi, 2B ve 3B ortak: kasa sağ arkada, monitörler arkada (yan monitör ≥ 140 cm genişlikte), klavye önde (plan y, + = ön)
function deskPCLayout(o) {
  const w = o.w, d = o.d, tw = 22, td = Math.min(45, d * 0.6), tx = w / 2 - tw / 2 - 4, tz = -d / 2 + td / 2 + 4;
  const x0 = -w / 2 + 4, x1 = tx - tw / 2 - 4, side = w >= 140, mw = Math.max(20, Math.min(62, (x1 - x0 - (side ? 30 : 0)) * 0.95)), cxL = (x0 + x1) / 2;
  const mx = side ? cxL + 14 : cxL, sx = mx - mw / 2 - 15, mz = -d / 2 + 14, kz = Math.min(d / 2 - 16, mz + 30), kx = mx - 6;
  return { tw, td, tx, tz, side, mw, mx, sx, mz, kx, kz };
}
// CAD planı: kasa, ana + yan monitör, klavye, mouse dikdörtgenleri [x, y, w, h]
function deskPCPlan(o) {
  const q = deskPCLayout(o), r = [[q.tx - q.tw / 2, q.tz - q.td / 2, q.tw, q.td], [q.mx - q.mw / 2, q.mz - 1.5, q.mw, 3]];
  if (q.side) r.push([q.sx - 13, q.mz - 1.5, 26, 3]);
  r.push([q.kx - 16.5, q.kz - 5.75, 33, 11.5], [q.kx + 22.7, q.kz - 4.5, 6.5, 11]);
  return r;
}
// Çizgisel / CAD modu için mimari blok iç çizgileri (vitrifiye, tezgâh, kolon, bitki, araç, vb.)
function furnCadSvg(f, hw, hd, sk) {
  const t = f.type, w = f.w, d = f.d, at = `fill="none" stroke="${sk}" stroke-width="1.1" pointer-events="none"`;
  if (t === 'wc') return `<rect x="${-hw + 2}" y="${-hd}" width="${w - 4}" height="${d * 0.28}" rx="3" ${at}/><ellipse cx="0" cy="${-hd + d * 0.62}" rx="${hw * 0.72}" ry="${d * 0.34}" ${at}/><ellipse cx="0" cy="${-hd + d * 0.62}" rx="${hw * 0.45}" ry="${d * 0.2}" ${at}/>`;
  if (t === 'bidet') return `<ellipse cx="0" cy="${-hd + d * 0.56}" rx="${hw * 0.68}" ry="${d * 0.36}" ${at}/><circle cx="0" cy="${-hd + d * 0.16}" r="2.2" ${at}/>`;
  if (t === 'basin') return `<rect x="${-hw * 0.72}" y="${-hd * 0.45}" width="${w * 0.72}" height="${d * 0.62}" rx="${Math.min(10, hw * 0.35)}" ${at}/><circle cx="0" cy="${hd * 0.12}" r="2.5" ${at}/><line x1="0" y1="${-hd + 2}" x2="0" y2="${-hd * 0.25}" ${at}/>`;
  if (t === 'basin2') return [-hw / 2, hw / 2].map(cx => `<rect x="${cx - hw * 0.36}" y="${-hd * 0.45}" width="${hw * 0.72}" height="${d * 0.62}" rx="8" ${at}/><circle cx="${cx}" cy="${hd * 0.12}" r="2.4" ${at}/><line x1="${cx}" y1="${-hd + 2}" x2="${cx}" y2="${-hd * 0.25}" ${at}/>`).join('');
  if (t === 'tub' && w > 18 && d > 18) return `<rect x="${-hw + 6}" y="${-hd + 6}" width="${w - 12}" height="${d - 12}" rx="10" ${at}/><circle cx="${-hw + 18}" cy="0" r="3" ${at}/>`;
  if (t === 'shower' && w > 12 && d > 12) return `<rect x="${-hw + 4}" y="${-hd + 4}" width="${w - 8}" height="${d - 8}" ${at}/><line x1="${-hw + 4}" y1="${-hd + 4}" x2="${hw - 4}" y2="${hd - 4}" ${at}/><line x1="${hw - 4}" y1="${-hd + 4}" x2="${-hw + 4}" y2="${hd - 4}" ${at}/><circle cx="0" cy="0" r="3.5" fill="none" stroke="${sk}" stroke-width="1.2"/>`;
  if (t === 'sinkK') return `<rect x="${-hw + 5}" y="${-hd + 5}" width="${w * 0.42}" height="${d - 10}" rx="4" ${at}/><circle cx="${-hw + 5 + w * 0.21}" cy="0" r="2.6" ${at}/>${[0.32, 0.48, 0.64, 0.8].map(p => `<line x1="${w * 0.04}" y1="${-hd + d * p * 0.8 + 4}" x2="${hw - 6}" y2="${-hd + d * p * 0.8 + 4}" ${at}/>`).join('')}`;
  if (t === 'stove') {
    const bx = hw * 0.42, by = hd * 0.42, r = Math.max(3, Math.min(hw, hd) * 0.26);
    return [[-bx, -by], [bx, -by], [-bx, by], [bx, by]].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${r}" ${at}/><circle cx="${cx}" cy="${cy}" r="${r * 0.5}" ${at}/>`).join('');
  }
  if (t === 'wardrobe' || t === 'dresser' || t === 'cabU') return `<line x1="${-hw}" y1="0" x2="${hw}" y2="0" stroke="${sk}" stroke-width="0.9" stroke-dasharray="4 3" pointer-events="none"/><line x1="${-hw}" y1="${-hd}" x2="${hw}" y2="${hd}" stroke="${sk}" stroke-opacity="0.45" stroke-width="0.9" pointer-events="none"/>`;
  if (t === 'deskPC') return deskPCPlan(f).map(r => `<rect x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" ${at}/>`).join('');
  if (t === 'chair' || t === 'ochair') return `<line x1="${-hw * 0.72}" y1="${-hd + 6}" x2="${hw * 0.72}" y2="${-hd + 6}" stroke="${sk}" stroke-width="1.3" pointer-events="none"/>`;
  if (t === 'colSq') return `<line x1="${-hw}" y1="${-hd}" x2="${hw}" y2="${hd}" ${at}/><line x1="${hw}" y1="${-hd}" x2="${-hw}" y2="${hd}" ${at}/>`;
  if (t === 'column') return `<line x1="${-hw * 0.7}" y1="${-hd * 0.7}" x2="${hw * 0.7}" y2="${hd * 0.7}" ${at}/><line x1="${hw * 0.7}" y1="${-hd * 0.7}" x2="${-hw * 0.7}" y2="${hd * 0.7}" ${at}/>`;
  if (t === 'plant' || t === 'tree') {
    const r = Math.min(hw, hd);
    let out = `<circle cx="0" cy="0" r="${r * 0.34}" ${at}/>`;
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; out += `<line x1="${Math.cos(a) * r * 0.28}" y1="${Math.sin(a) * r * 0.28}" x2="${Math.cos(a) * r * 0.88}" y2="${Math.sin(a) * r * 0.88}" ${at}/>`; }
    return out;
  }
  if (t === 'car') return `<rect x="${-hw + 8}" y="${-hd + d * 0.28}" width="${w - 16}" height="${d * 0.44}" rx="6" ${at}/><line x1="${-hw + 5}" y1="${-hd + d * 0.2}" x2="${hw - 5}" y2="${-hd + d * 0.2}" ${at}/><line x1="${-hw + 5}" y1="${hd - d * 0.16}" x2="${hw - 5}" y2="${hd - d * 0.16}" ${at}/>`;
  if (t === 'pool' && w > 30 && d > 30) return `<rect x="${-hw + 12}" y="${-hd + 12}" width="${w - 24}" height="${d - 24}" rx="4" ${at}/>`;
  return '';
}
function furnBody(f) {
  if (Array.isArray(f.parts) && f.parts.length) return partsSvg(f); // çok parçalı mobilya (parts şeması v1)
  if (isLightFix(f)) return lightSvg(f); // aydınlatma (#120): mimari plan sembolü
  const gm = f.mdl && modelOf(f); if (gm) return modelPlanSvg(f, gm, pal().furnStroke, pal().outline); // içe aktarılan 3B model (js/gltf.js)
  const md = furnPlanSvg(f); if (md) return md; // katalog eşyası: 3B modelin üstten görünüşü (stüdyoya açılınca görülenle aynı)
  const C = pal(), hw = f.w / 2, hd = f.d / 2, col = f.color, sk = C.furnStroke, fop = `fill-opacity="${C.outline ? 0 : C.furnOp}"`;
  let s = '';
  if (typeof isColFurn === 'function' && isColFurn(f)) {
    // kolon (#248): düz kolon tam w × d, kaidesiz; kaideli/yivli stillerde ince dış iz, pahlıda sekizgen/pahlı kesit
    const cs = colStyleOf(f), sw = C.outline ? 1.5 : 2;
    if (cs === 'plinth' || cs === 'base' || cs === 'fluted') {
      const m = cs === 'fluted' ? 1.22 : 1.25, da = cs === 'fluted' ? '' : ' stroke-dasharray="4 3"';
      s += (f.type === 'column' && cs !== 'fluted')
        ? `<ellipse rx="${hw * m}" ry="${hd * m}" fill="none" stroke="${sk}" stroke-opacity="0.45" stroke-width="1"${da} pointer-events="none"/>`
        : `<rect x="${-hw * m}" y="${-hd * m}" width="${f.w * m}" height="${f.d * m}" fill="none" stroke="${sk}" stroke-opacity="0.45" stroke-width="1"${da} pointer-events="none"/>`;
    }
    if (cs === 'chamfered') {
      const pts = f.type === 'colSq'
        ? (() => { const c = Math.min(f.w, f.d) * 0.16; return [[-hw + c, -hd], [hw - c, -hd], [hw, -hd + c], [hw, hd - c], [hw - c, hd], [-hw + c, hd], [-hw, hd - c], [-hw, -hd + c]]; })()
        : Array.from({ length: 8 }, (_, i) => { const a = (i + 0.5) * Math.PI / 4; return [Math.cos(a) * hw, Math.sin(a) * hd]; });
      s += `<polygon points="${pts.map(p => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' ')}" fill="${col}" ${fop} stroke="${sk}" stroke-width="${sw}"/>`;
    } else if (f.type === 'column') {
      s += `<ellipse rx="${hw}" ry="${hd}" fill="${col}" ${fop} stroke="${sk}" stroke-width="${sw}"/>`;
      if (cs === 'fluted') s += `<ellipse rx="${hw * 0.78}" ry="${hd * 0.78}" fill="none" stroke="${sk}" stroke-opacity="0.55" stroke-width="0.9" stroke-dasharray="3 2" pointer-events="none"/>`;
    } else {
      s += `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" fill="${col}" ${fop} stroke="${sk}" stroke-width="${sw}"/>`;
      if (cs === 'fluted') s += `<rect x="${-hw * 0.76}" y="${-hd * 0.76}" width="${f.w * 0.76}" height="${f.d * 0.76}" fill="none" stroke="${sk}" stroke-opacity="0.55" stroke-width="0.9" pointer-events="none"/>`;
    }
    if (C.outline) s += furnCadSvg(f, hw, hd, sk);
    return s;
  }
  if (typeof isBeamFurn === 'function' && isBeamFurn(f)) {
    // kiriş (#247): üstten taşıyıcı kesik çizgili izdüşüm (koyu / açık / beyaz kağıt çıktıda pal() ile okunaklı)
    const sw = C.outline ? 1.3 : 1.6, bfop = C.outline ? 0 : 0.16;
    s += `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" fill="${col}" fill-opacity="${bfop}" stroke="${sk}" stroke-width="${sw}" stroke-dasharray="8 5"/>`;
    s += `<line x1="${-hw}" y1="0" x2="${hw}" y2="0" stroke="${sk}" stroke-opacity="0.45" stroke-width="0.9" stroke-dasharray="10 4 2 4" pointer-events="none"/>`;
    return s;
  }
  if (typeof isProfFurn === 'function' && isProfFurn(f)) {
    // yapı profili / mertek / aşık (#238): üstten boy kesiti — dış kutu + kesit biçimini gösteren iç çizgiler (pal() ile okunaklı)
    const sw = C.outline ? 1.2 : 1.5, p = profOf(f), t = profT(f), ln = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${sk}" stroke-opacity="0.6" stroke-width="0.9" pointer-events="none"/>`;
    s += `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" fill="${col}" fill-opacity="${C.outline ? 0 : 0.2}" stroke="${sk}" stroke-width="${sw}"/>`;
    if (p === 'i') s += ln(-hw, 0, hw, 0);
    else if (p === 'u' || p === 'c' || p === 'box') s += ln(-hw, -hd + t, hw, -hd + t) + (p === 'u' || p === 'c' ? '' : ln(-hw, hd - t, hw, hd - t));
    else if (p === 'l') s += ln(-hw, -hd + t, hw, -hd + t);
    return s;
  }
  if (f.k === 'round') s += `<ellipse rx="${hw}" ry="${hd}" fill="${col}" ${fop} stroke="${sk}" stroke-width="2"/>` + (C.outline ? furnCadSvg(f, hw, hd, sk) : '');
  else if (f.k === 'poly') s += `<polygon points="${(f.pts || []).map(p => p.x + ',' + p.y).join(' ')}" fill="${col}" ${fop} stroke="${sk}" stroke-width="2"/>`;
  else if (f.k === 'roof') s += roofSvg(f, col, fop, sk);
  else if (f.k === 'stairs') {
    // parametrik merdiven (#33): 3B ile aynı basamak listesi; ok çıkış yönünü gösterir
    const st = stairSteps(f), R = Math.min(f.w, f.d) / 2;
    s += st.type === 'curve' ? st.steps.map(q => `<polygon points="${stepCorners(q).map(p => p.x + ',' + p.y).join(' ')}" fill="${col}" ${fop} stroke="none"/>`).join('')
      : st.type === 'spiral' ? `<circle r="${R}" fill="${col}" ${fop} stroke="${sk}" stroke-width="2"/><circle r="${R * 0.14}" fill="none" stroke="${sk}" stroke-width="1.5"/>`
      : `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" fill="${col}" ${fop} stroke="${sk}" stroke-width="2"/>`;
    s += st.steps.map(q => `<polygon points="${stepCorners(q).map(p => p.x + ',' + p.y).join(' ')}" fill="${q.landing && !C.outline ? sk : 'none'}" fill-opacity="${q.landing && !C.outline ? 0.08 : 0}" stroke="${sk}" stroke-width="1.1"/>`).join('');
    const e = st.steps[st.steps.length - 1], b0 = st.steps[0], ux = e.dx, uy = e.dy;
    s += `<polyline points="${st.steps.map(q => q.x + ',' + q.y).join(' ')}" fill="none" stroke="${sk}" stroke-width="1.8"/><circle cx="${b0.x}" cy="${b0.y}" r="3" fill="${sk}"/>`
      + `<path d="M${e.x - ux * 10 - uy * 7} ${e.y - uy * 10 + ux * 7}L${e.x + ux * 4} ${e.y + uy * 4}L${e.x - ux * 10 + uy * 7} ${e.y - uy * 10 - ux * 7}" stroke="${sk}" stroke-width="2" fill="none"/>`;
  } else if (f.k === 'ramp') {
    // rampa (#58): eğim oku (alt → üst, −y), eğim yüzdesi ve kot farkı, korkuluk çizgileri, engelli rampasında tekmelik
    const sl = rampSlope(f), fs = clamp(Math.min(f.w, f.d) * 0.12, 7, 18), tx = Math.max(hw * 0.62, Math.min(hw - fs, 30)), y0 = hd - Math.min(12, hd * 0.2), y1 = -hd + Math.min(12, hd * 0.2);
    s += `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" fill="${col}" ${fop} stroke="${sk}" stroke-width="2"/>`;
    const nL = clamp(Math.round(f.d / 40), 2, 30); // kaymaz yüzey çizgileri (üste doğru sıklaşmaz: eşit aralık)
    for (let i = 1; i < nL; i++) { const y = -hd + i * f.d / nL; s += `<line x1="${-hw}" y1="${y}" x2="${hw}" y2="${y}" stroke="${sk}" stroke-opacity="0.25" stroke-width="0.8"/>`; }
    if (rampType(f) === 'accessible') s += [-1, 1].map(k => `<line x1="${k * (hw - 3)}" y1="${-hd}" x2="${k * (hw - 3)}" y2="${hd}" stroke="${sk}" stroke-width="1"/>`).join('');
    for (const k of rampRailSides(f)) s += `<line x1="${k * (hw - 6)}" y1="${-hd}" x2="${k * (hw - 6)}" y2="${hd}" stroke="${sk}" stroke-width="2.2"/>`;
    const aw = Math.min(10, hw * 0.4);
    s += `<line x1="0" y1="${y0}" x2="0" y2="${y1}" stroke="${sk}" stroke-width="1.8"/><circle cx="0" cy="${y0}" r="3" fill="${sk}"/>`
      + `<path d="M${-aw} ${y1 + aw * 1.4}L0 ${y1}L${aw} ${y1 + aw * 1.4}" stroke="${sk}" stroke-width="2" fill="none"/>`;
    if (f.w >= 40 && f.d >= 80) s += `<text x="${tx}" y="0" font-size="${fs}" text-anchor="middle" dominant-baseline="central" fill="${C.text}" stroke="${C.halo}" stroke-width="${fs * 0.25}" paint-order="stroke" font-family="Segoe UI,sans-serif" transform="rotate(-90 ${tx} 0)">${pctTxt(sl.pct)} · ↑${Math.round(f.h)}</text>`;
  } else {
    s += `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" rx="${C.outline ? 0 : Math.min(6, hw / 3)}" fill="${col}" ${fop} stroke="${sk}" stroke-width="${C.outline ? 1.5 : 2}"/>`;
    if (f.k === 'bed') {
      const two = f.w > 130, pw = two ? f.w / 2 - 12 : f.w - 16, pFill = C.outline ? 'fill="none"' : 'fill="#fff" fill-opacity=".8"';
      s += `<rect x="${-hw + 6}" y="${-hd + 6}" width="${pw}" height="${Math.min(40, f.d * 0.2)}" rx="${C.outline ? 2 : 6}" ${pFill} stroke="${sk}" stroke-width="1"/>`;
      if (two) s += `<rect x="${6}" y="${-hd + 6}" width="${pw}" height="${Math.min(40, f.d * 0.2)}" rx="${C.outline ? 2 : 6}" ${pFill} stroke="${sk}" stroke-width="1"/>`;
      s += `<path d="M${-hw} ${-hd + f.d * 0.35}H${hw}" stroke="${sk}" stroke-width="1" fill="none"/>`;
    } else if (f.k === 'sofa') {
      const sFill = C.outline ? 'fill="none"' : 'fill="#000" fill-opacity=".14"';
      s += `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${Math.min(22, f.d * 0.25)}" rx="${C.outline ? 0 : 5}" ${sFill} stroke="${sk}" stroke-width="1"/>`;
      if (C.outline) {
        const arm = Math.min(18, f.w * 0.14), bh = Math.min(22, f.d * 0.25);
        s += `<line x1="${-hw + arm}" y1="${-hd + bh}" x2="${-hw + arm}" y2="${hd}" stroke="${sk}" stroke-width="1"/><line x1="${hw - arm}" y1="${-hd + bh}" x2="${hw - arm}" y2="${hd}" stroke="${sk}" stroke-width="1"/>`;
      }
    } else if (C.outline) s += furnCadSvg(f, hw, hd, sk);
  }
  return s;
}
/* ---------- Aydınlatma sembolleri (#120) ----------
   Tavan / sarkıt / avize: daire + çarpı; gömme spot: iç içe daire; ray spot: çubuk + spotlar; aplik: duvara yaslı gövde + yarım daire
   (ön = +y, sırt duvarda); lambader / masa lambası / bahçe: daire + merkez nokta; LED şerit: ince çubuk + kesikli eksen. Açık ışığın ortasında ışık renginde nokta; kapalı ışık içi boş çizilir. */
// ışık alanları katmanı (#121): açık armatürün etki alanı (lmToThree menzilinin yarısı), yalnızca tuvalde; dışa aktarılmaz
function lightAreaSvg(f) {
  let s = '';
  for (const o of f.furn) { const q = lightP(o); if (!q || !q.on) continue; const r = lmToThree(q.lm).d * (q.kind === 'spot' ? 0.32 : 0.5);
    s += `<circle cx="${o.x}" cy="${o.y}" r="${r}" fill="${q.col}" fill-opacity="0.1" stroke="${q.col}" stroke-opacity="0.45" stroke-dasharray="6 6" vector-effect="non-scaling-stroke" pointer-events="none"/>`; }
  for (const o of f.furn) if (partLit(o) && o.lon !== 0) for (const e of partLightSpots(o)) { // ışıklı parçalar (mobilya stüdyosu)
    const r = lmToThree(e.q.lm).d * (e.q.kind === 'spot' ? 0.32 : 0.5);
    s += `<circle cx="${partR(e.x)}" cy="${partR(e.y)}" r="${r}" fill="${e.q.col}" fill-opacity="0.1" stroke="${e.q.col}" stroke-opacity="0.45" stroke-dasharray="6 6" vector-effect="non-scaling-stroke" pointer-events="none"/>`; }
  return s;
}
function lightSvg(f) {
  const C = pal(), q = lightP(f), hw = f.w / 2, hd = f.d / 2, sk = C.furnStroke, R = Math.min(hw, hd), col = f.color;
  const fop = `fill-opacity="${C.outline || !q.on ? 0 : C.furnOp}"`, sw = Math.max(1, Math.min(2, R / 8));
  // açık: gövde dolu + ortada ışık renginde nokta; kapalı: içi boş (yükseltilmiş eşyalar zaten kesikli çizildiği için kesik çizgi kullanılmaz)
  const glow = q.on && !C.outline ? `<circle r="${Math.max(2, Math.min(R * 0.32, 9))}" fill="${q.col}" stroke="${sk}" stroke-width="${sw * 0.6}"/>` : '';
  const ln = (x1, y1, x2, y2, w = sw) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${sk}" stroke-width="${w}"/>`;
  const circ = (r, fill = col, w = sw) => `<circle r="${r}" fill="${fill}" ${fill === 'none' ? '' : fop} stroke="${sk}" stroke-width="${w}"/>`;
  const x = r => ln(-r * 0.7071, -r * 0.7071, r * 0.7071, r * 0.7071) + ln(-r * 0.7071, r * 0.7071, r * 0.7071, -r * 0.7071);
  switch (f.type) {
    case 'downlight': return circ(R) + (q.on && !C.outline ? `<circle r="${R * 0.45}" fill="${q.col}" stroke="${sk}" stroke-width="${sw}"/>` : circ(R * 0.45, 'none'));
    case 'trackSpot': {
      let s = `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" fill="${col}" ${fop} stroke="${sk}" stroke-width="${sw}"/>`;
      const n = clamp(Math.round(f.w / 40), 2, 6), r = Math.max(3, Math.min(f.d * 0.9, 8));
      for (let i = 0; i < n; i++) s += `<circle cx="${-hw + (i + 0.5) * f.w / n}" cy="0" r="${r}" fill="${q.on && !C.outline ? q.col : 'none'}" stroke="${sk}" stroke-width="${sw}"/>`;
      return s;
    }
    case 'sconce': case 'wallOut':
      return `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d * 0.35}" fill="${sk}" fill-opacity="0.8"/>`
        + `<path d="M${-hw} ${-hd + f.d * 0.35}A${hw} ${f.d * 0.65} 0 0 0 ${hw} ${-hd + f.d * 0.35}Z" fill="${q.on && !C.outline ? q.col : col}" ${fop} stroke="${sk}" stroke-width="${sw}"/>`;
    case 'ledStrip': return `<rect x="${-hw}" y="${-hd}" width="${f.w}" height="${f.d}" fill="${col}" ${fop} stroke="${sk}" stroke-width="${sw}"/>`
      + `<line x1="${-hw}" y1="0" x2="${hw}" y2="0" stroke="${q.on && !C.outline ? q.col : sk}" stroke-width="${sw}" stroke-dasharray="6 4"/>`;
    case 'floorLamp': case 'tableLamp': case 'bollard': case 'streetLamp': return circ(R) + x(R * 0.55) + (glow || `<circle r="${Math.max(1.5, R * 0.18)}" fill="${sk}"/>`);
    case 'chandelier': return circ(R) + circ(R * 0.55, 'none') + x(R) + glow;
    case 'pendant': return circ(R) + x(R) + (glow || `<circle r="${Math.max(1.5, R * 0.15)}" fill="${sk}"/>`);
    default: return circ(R) + x(R) + glow; // tavan lambası
  }
}
/* ---------- Parametrik merdiven (issue #33) ----------
   2B ve 3B aynı basamak listesini kullanır, böylece basamak sayısı her iki görünümde birebir aynıdır.
   Alanlar (hepsi isteğe bağlı, eski merdivenler varsayılanla açılır): stepN (rıht sayısı), stairType
   ('straight' | 'l' | 'u' | 'spiral'), railing ('none' | 'left' | 'right' | 'both', varsayılan 'right').
   Yerel düzlem koordinatları (merkez 0,0; y aşağı); çıkış yönü düz merdivende −y (2B ok ile aynı). */
const STAIR_TYPES = { straight: ['Düz', 'Straight'], l: ['L (sahanlıklı)', 'L-shaped (landing)'], lw: ['L (dönel basamaklı)', 'L-shaped (winders)'], u: ['U (sahanlıklı)', 'U-shaped (landing)'], uw: ['U (dönel basamaklı)', 'U-shaped (winders)'], spiral: ['Döner (orta direkli)', 'Spiral (centre pole)'], curve: ['Eğrisel (yarım daire)', 'Curved (half turn)'] };
// açık basamaklı türler (3B'de ince basamak, altı boş)
const STAIR_OPEN = new Set(['spiral', 'curve']);
/* Dönel basamak / kama basamak çokgeni: dışbükey çokgen p ∩ P merkezli, a0 → a1 (a1 > a0, < 180°) açılı kama (Sutherland–Hodgman) */
function stairWedge(poly, P, a0, a1) {
  const half = (pts, ax, keepLeft) => {
    const ux = Math.cos(ax), uy = Math.sin(ax), side = q => (ux * (q.y - P.y) - uy * (q.x - P.x)) * (keepLeft ? 1 : -1), out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], sa = side(a), sb = side(b);
      if (sa >= -1e-9) out.push(a);
      if ((sa >= -1e-9) !== (sb >= -1e-9)) { const t = sa / (sa - sb); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    }
    return out;
  };
  const r = half(half(poly, a0, true), a1, false);
  return r.filter((q, i) => Math.hypot(q.x - r[(i + 1) % r.length].x, q.y - r[(i + 1) % r.length].y) > 1e-6).map(q => ({ x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 }));
}
const stairPolyC = pts => ({ x: pts.reduce((s, q) => s + q.x, 0) / pts.length, y: pts.reduce((s, q) => s + q.y, 0) / pts.length });
// halka dilimi (döner / eğrisel basamak): C merkez, r0 iç, R dış yarıçap, a0'dan a0 + da'ya (yay 4 parçalı)
function stairSector(C, r0, R, a0, da) {
  const out = [], k = 4;
  for (let j = 0; j <= k; j++) { const a = a0 + da * j / k; out.push({ x: C.x + Math.cos(a) * R, y: C.y + Math.sin(a) * R }); }
  for (let j = k; j >= 0; j--) { const a = a0 + da * j / k; out.push({ x: C.x + Math.cos(a) * r0, y: C.y + Math.sin(a) * r0 }); }
  return out.map(q => ({ x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 }));
}
const STAIR_RAILS = { none: ['Yok', 'None'], left: ['Sol', 'Left'], right: ['Sağ', 'Right'], both: ['İki yan', 'Both sides'] };
const stairN = o => clamp(Math.round(+o.stepN || o.h / 17.5) || 2, 2, 60);
// → { n, riser, tread, steps: [{ x, y, w, d, a, z, dx, dy, across, run, flight, landing }] }
function stairSteps(o) {
  const n = stairN(o), r = o.h / n, W = o.w, D = o.d, type = STAIR_TYPES[o.stairType] ? o.stairType : 'straight', steps = [];
  const push = (x, y, w, d, a, i, dx, dy, across, run, flight, landing = false) => steps.push({ x, y, w, d, a, z: r * (i + 1), dx, dy, across, run, flight, landing });
  if (type === 'straight') {
    const td = D / n;
    for (let i = 0; i < n; i++) push(0, D / 2 - (i + 0.5) * td, W, td, 0, i, 0, -1, W, td, 0);
  } else if (type === 'l') {
    const fw = Math.min(W, D) / 2, L1 = D - fw, L2 = W - fw;
    const n1 = clamp(Math.round((n - 1) * L1 / (L1 + L2)), 1, n - 2), n2 = n - 1 - n1, t1 = L1 / n1, t2 = L2 / n2;
    for (let i = 0; i < n1; i++) push(-W / 2 + fw / 2, D / 2 - (i + 0.5) * t1, fw, t1, 0, i, 0, -1, fw, t1, 0);
    push(-W / 2 + fw / 2, -D / 2 + fw / 2, fw, fw, 0, n1, 0, -1, fw, fw, 0, true);
    for (let j = 0; j < n2; j++) push(-W / 2 + fw + (j + 0.5) * t2, -D / 2 + fw / 2, t2, fw, 0, n1 + 1 + j, 1, 0, fw, t2, 1);
  } else if (type === 'lw') { // L, köşede 3 dönel basamak (iç köşeden 30°'lik kamalar)
    const fw = Math.min(W, D) / 2, L1 = D - fw, L2 = W - fw, kw = n >= 5 ? 3 : 1;
    const n1 = clamp(Math.round((n - kw) * L1 / (L1 + L2)), 1, n - kw - 1), n2 = n - kw - n1, t1 = L1 / n1, t2 = L2 / n2;
    for (let i = 0; i < n1; i++) push(-W / 2 + fw / 2, D / 2 - (i + 0.5) * t1, fw, t1, 0, i, 0, -1, fw, t1, 0);
    const P = { x: -W / 2 + fw, y: -D / 2 + fw }, sq = [{ x: -W / 2, y: -D / 2 }, { x: P.x, y: -D / 2 }, { x: P.x, y: P.y }, { x: -W / 2, y: P.y }];
    for (let k = 0; k < kw; k++) {
      const a0 = Math.PI + k * (Math.PI / 2) / kw, a1 = a0 + (Math.PI / 2) / kw, m = (a0 + a1) / 2, poly = stairWedge(sq, P, a0, a1), c = stairPolyC(poly);
      push(c.x, c.y, fw, fw / kw, 0, n1 + k, -Math.sin(m), Math.cos(m), fw, t1, 0); steps[steps.length - 1].poly = poly;
    }
    for (let j = 0; j < n2; j++) push(-W / 2 + fw + (j + 0.5) * t2, -D / 2 + fw / 2, t2, fw, 0, n1 + kw + j, 1, 0, fw, t2, 0);
  } else if (type === 'uw') { // U, sahanlık yerine dönel basamaklar (iki kolun arasındaki noktadan kamalar)
    const fw = W / 2, ld = Math.min(fw, D / 3), Lf = D - ld, kw = n >= 8 ? 6 : n >= 6 ? 4 : 2;
    const n1 = Math.max(1, Math.floor((n - kw) / 2)), n2 = Math.max(1, n - kw - n1), t1 = Lf / n1, t2 = Lf / n2;
    for (let i = 0; i < n1; i++) push(-fw / 2, D / 2 - (i + 0.5) * t1, fw, t1, 0, i, 0, -1, fw, t1, 0);
    const P = { x: 0, y: -D / 2 + ld }, rc = [{ x: -W / 2, y: -D / 2 }, { x: W / 2, y: -D / 2 }, { x: W / 2, y: P.y }, { x: -W / 2, y: P.y }];
    for (let k = 0; k < kw; k++) {
      const a0 = Math.PI + k * Math.PI / kw, a1 = a0 + Math.PI / kw, m = (a0 + a1) / 2, poly = stairWedge(rc, P, a0, a1), c = stairPolyC(poly);
      push(c.x, c.y, fw, ld, 0, n1 + k, -Math.sin(m), Math.cos(m), fw, t1, 0); steps[steps.length - 1].poly = poly;
    }
    for (let j = 0; j < n2; j++) push(fw / 2, -D / 2 + ld + (j + 0.5) * t2, fw, t2, 0, n1 + kw + j, 0, 1, fw, t2, 0);
  } else if (type === 'curve') { // eğrisel: 180° yay, ortası boş (orta direk yok); soldan başlar, üstten dolanıp sağda biter
    const R = Math.max(30, Math.min(W / 2, D)), r0 = R * 0.42, C = { x: 0, y: -D / 2 + R }, rm = (R + r0) / 2, da = Math.PI / n;
    for (let i = 0; i < n; i++) {
      const a0 = Math.PI + i * da, m = a0 + da / 2, poly = stairSector(C, r0, R, a0, da);
      push(C.x + Math.cos(m) * rm, C.y + Math.sin(m) * rm, R - r0, rm * da, m, i, -Math.sin(m), Math.cos(m), R - r0, rm * da, 0); steps[steps.length - 1].poly = poly;
    }
  } else if (type === 'u') {
    const fw = W / 2, ld = Math.min(fw, D / 3), Lf = D - ld;
    const n1 = Math.max(1, Math.floor((n - 1) / 2)), n2 = Math.max(1, n - 1 - n1), t1 = Lf / n1, t2 = Lf / n2;
    for (let i = 0; i < n1; i++) push(-fw / 2, D / 2 - (i + 0.5) * t1, fw, t1, 0, i, 0, -1, fw, t1, 0);
    push(0, -D / 2 + ld / 2, W, ld, 0, n1, 0, -1, W, ld, 0, true);
    for (let j = 0; j < n2; j++) push(fw / 2, -D / 2 + ld + (j + 0.5) * t2, fw, t2, 0, n1 + 1 + j, 0, 1, fw, t2, 1);
  } else {
    // döner merdiven: 270° süpürme, orta direk; basamak = radyal kutu (kama yaklaşığı)
    const R = Math.min(W, D) / 2, r0 = R * 0.14, rm = (R + r0) / 2, sweep = Math.PI * 1.5, da = sweep / n;
    for (let i = 0; i < n; i++) {
      const t = Math.PI / 2 - (i + 0.5) * da, cx = Math.cos(t) * rm, cy = Math.sin(t) * rm;
      push(cx, cy, R - r0, 2 * rm * Math.sin(da / 2) * 1.08, t, i, Math.sin(t), -Math.cos(t), R - r0, 2 * (R * 0.66) * Math.sin(da / 2), 0);
      steps[steps.length - 1].poly = stairSector({ x: 0, y: 0 }, r0, R, t - da / 2, da); // gerçek kama basamak
    }
  }
  const s0 = steps.find(s => !s.landing) || steps[0];
  return { n, riser: r, tread: s0 ? s0.run : 0, type, steps };
}
// Blondel konfor kuralı: 2·rıht + basamak ≈ 63 cm (60–64 iyi)
const blondel = (riser, tread) => { const v = 2 * riser + tread; return { v, ok: v >= 60 && v <= 64, warn: v >= 57 && v <= 67 }; };
/* ---------- Rampa (issue #58) ----------
   k: 'ramp'; w = genişlik, d = yatay uzunluk, h = kot farkı (yükselme). Yerel düzlemde merdiven gibi −y yönüne çıkar:
   alt uç y = +d/2 (kot 0), üst uç y = −d/2 (kot h). Alanlar isteğe bağlı: rampType ('accessible' | 'vehicle' | 'landscape'),
   railing ('none' | 'left' | 'right' | 'both'; varsayılan engelli rampasında 'both', araç rampasında 'none'). */
const RAMP_TYPES = { accessible: ['Engelli rampası', 'Accessible ramp'], vehicle: ['Araç / otopark rampası', 'Vehicle / garage ramp'], landscape: ['Yaya / peyzaj rampası', 'Pedestrian / landscape ramp'] };
const rampType = o => (RAMP_TYPES[o.rampType] ? o.rampType : 'accessible');
const rampRail = o => (STAIR_RAILS[o.railing] ? o.railing : rampType(o) === 'vehicle' ? 'none' : 'both');
const rampRailSides = o => { const r = rampRail(o); return r === 'none' ? [] : r === 'both' ? [-1, 1] : [r === 'left' ? -1 : 1]; };
// eğim: % = h / d × 100, oran 1:X; sınıf: ≤6 ideal, ≤8 standart erişilebilir, ≤15 araç, üstü çok dik
function rampSlope(o) {
  const d = Math.max(1, +o.d || 1), h = Math.max(0, +o.h || 0), pct = h / d * 100;
  const cls = pct <= 6 ? 'ideal' : pct <= 8 ? 'access' : pct <= 15 ? 'vehicle' : 'steep';
  return { pct, ratio: h > 0 ? d / h : Infinity, deg: Math.atan2(h, d) * 180 / Math.PI, cls };
}
const RAMP_CLS = {
  ideal: ['#16a34a', '✓ İdeal engelli rampası (≤ %6)', '✓ Ideal accessible ramp (≤ 6%)'],
  access: ['#d97706', '✓ Standart erişilebilir rampa (maks. %8)', '✓ Standard accessible ramp (max 8%)'],
  vehicle: ['#2563eb', '🚗 Araç / otopark rampası (%8–15)', '🚗 Vehicle / garage ramp (8–15%)'],
  steep: ['#dc2626', '⚠ Çok dik – yönetmelik dışı (> %15)', '⚠ Too steep – outside regulations (> 15%)'],
};
const fmtPct = v => (Math.round(v * 10) / 10).toFixed(1);
const pctTxt = v => L('%' + fmtPct(v), fmtPct(v) + '%'); // Türkçe %7,0 sırası; İngilizce 7.0%
// Bir basamağın yerel köşeleri (döndürülmüş dikdörtgen)
function stepCorners(s) {
  if (s.poly) return s.poly; // dönel / kama basamak: hazır çokgen
  const c = Math.cos(s.a), sn = Math.sin(s.a), hw = s.w / 2, hd = s.d / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => ({ x: s.x + x * c - y * sn, y: s.y + x * sn + y * c }));
}
// Korkuluk noktaları: her kolun her iki yanında, basamak üst kotu + 90 cm (yerel düzlem + z)
function stairRails(o, st = stairSteps(o)) {
  const side = o.railing || 'right', sides = side === 'none' ? [] : side === 'both' ? [-1, 1] : [side === 'left' ? -1 : 1], out = [];
  for (const sg of sides) {
    let cur = null;
    for (const s of st.steps) {
      if (s.landing) { cur = null; continue; }
      const px = -s.dy * sg, py = s.dx * sg, off = s.across / 2 - 4; // yüzü çıkış yönüne dönük: sağ = (−dy, dx)
      if (!cur || cur.flight !== s.flight) { cur = { flight: s.flight, pts: [] }; out.push(cur); }
      cur.pts.push({ x: s.x + px * off, y: s.y + py * off, z: s.z });
    }
  }
  return out.filter(r => r.pts.length >= 1);
}
