'use strict';

/* ---------- Mobilya stüdyosu (çok parçalı mobilya oluşturucu / düzenleyici) ----------
   Tam ekran çalışma alanı: solda yapı taşları (sürükle-bırak), ortada 3B + üstten / önden / yandan görünüşler
   (parçayı sürükle = taşı, tutamaç = boyutlandır / döndür, mıknatıslı hizalama), sağda parça listesi ve alanlar.
   Her şey bir TASLAK (ui.pb.d) üzerinde olur; stüdyonun kendi geri-al yığını vardır (ui.pb.hist). ✓ Uygula / Plana
   yerleştir tek commit() ile yazar (planın tek geri-al adımı); İptal hiçbir şeyi değiştirmez.
   Taslak öğenin tasarım kutusu (pbase) ölçeğindedir; öğe yeniden boyutlandırılmışsa Uygula o ölçeği korur. */
const PB_TYPES = { box: ['Kutu', 'Box'], cyl: ['Silindir', 'Cylinder'], sphere: ['Küre', 'Sphere'], extrude: ['Profil', 'Outline'] };
// parça yüzeyleri: mat / parlak / metal / cam + dokulu yüzeyler (#93, parça rengiyle boyanır); pbMatOpts projedeki özel dokuları (tex:<id>, #40 / #92) ekler
const PB_LIGHTS = { point: ['Ampul', 'Bulb'], spot: ['Spot', 'Spot'], strip: ['Şerit LED', 'LED strip'] }; // ışık parçası türleri
const PB_MATS = { matte: ['Mat', 'Matte'], gloss: ['Parlak', 'Gloss'], metal: ['Metal', 'Metal'], glass: ['Cam', 'Glass'], mirror: ['Ayna', 'Mirror'], wood: ['Ahşap', 'Wood'], fabric: ['Kumaş', 'Fabric'], leather: ['Deri', 'Leather'], stone: ['Taş / granit', 'Stone / granite'], marble: ['Mermer', 'Marble'], ceramic: ['Porselen / seramik', 'Porcelain / ceramic'], chrome: ['Krom', 'Chrome'], plastic: ['Plastik', 'Plastic'], rubber: ['Kauçuk', 'Rubber'], foliage: ['Yaprak', 'Foliage'] }, pbMatOpts = () => Object.assign({}, PB_MATS, ...((P && P.textures) || []).map(t => ({ ['tex:' + t.id]: ['🖼 ' + esc(t.name), '🖼 ' + esc(t.name)] })));
const PB_AXES = { z: ['Dik', 'Upright'], x: ['Yatık (X)', 'Lying (X)'], y: ['Yatık (Y)', 'Lying (Y)'] };
const hex6 = c => { const s = String(c || '').replace('#', ''); return /^[0-9a-f]{6}$/i.test(s) ? '#' + s : /^[0-9a-f]{3}$/i.test(s) ? '#' + s.split('').map(x => x + x).join('') : '#b08968'; };
/* Görünüm = renk + yüzey (doku dahil). Kopyala (🖌): seçili parçanın görünümü alınır, tıklanan her parçaya
   uygulanır (Esc / ✓ Bitti ile biter). Çoklu seçimde renk / yüzey alanları hepsine birden yazar. */
const pbLookOf = p => ({ color: hex6((p && p.color) || ui.pb.d.color), mat: (p && p.mat) || null });
/** look: { color?, mat? } — tanımsız alan değişmez; mat null / 'matte' = varsayılan mat yüzey. Kaç parça değişti döner. */
function pbSetLook(ids, look) {
  let n = 0;
  for (const i of ids) {
    const p = ui.pb.d.parts[i]; if (!p) continue;
    if (look.color != null) p.color = look.color;
    if (look.mat !== undefined) { if (look.mat && look.mat !== 'matte' && partMatOk(look.mat)) p.mat = look.mat; else delete p.mat; }
    n++;
  }
  return n;
}
function pbPaint(on) {
  const p = ui.pb.d.parts[ui.pb.sel];
  ui.pb.paint = on && p ? pbLookOf(p) : null;
  document.getElementById('fstudio')?.classList.toggle('fs-paint', !!ui.pb.paint);
  pbRedraw();
}
function pbTexAdd() {
  const ids = pbSelIds().filter(i => ui.pb.d.parts[i]); if (!ids.length) return;
  if (ui.pb.paint) pbPaint(false);
  ui.txStudio = ids; openTexDialog();
}
const pbPaintBar = () => {
  const k = ui.pb.paint; if (!k) return '';
  const fin = k.mat ? (pbMatOpts()[k.mat] ? L(...pbMatOpts()[k.mat]) : k.mat) : L(...PB_MATS.matte);
  return `<div class="fs-paintbar"><span class="fs-sw" style="background:${k.color}"></span><span>🖌 ${L('Bu görünümü vermek için parçalara tıklayın', 'Click parts to give them this look')} · ${fin}</span>`
    + `<button type="button" class="btn sm" data-pbact="paintoff">✓ ${L('Bitti', 'Done')} (Esc)</button></div>`;
};
const pbLookBtns = () => `<div class="row"><button type="button" class="btn sm${ui.pb.paint ? ' primary' : ''}" data-pbact="paint" title="${L('Bu parçanın rengini ve yüzeyini tıkladığınız parçalara kopyalar', 'Copies this part\'s colour and finish onto the parts you click')}">🖌 ${L('Görünümü kopyala', 'Copy look')}</button>`
  + `<button type="button" class="btn sm" data-pbact="texadd" title="${L('Yeni bir doku oluşturur ya da yükler ve seçili parçalara uygular', 'Creates or uploads a texture and applies it to the selected parts')}">🖼 ${L('Doku ekle…', 'Add texture…')}</button></div>`;
const pbItem = () => { const D = ui.pb.d; return { w: D.w, d: D.d, h: D.h, k: 'rect', color: D.color, parts: D.parts, pbase: { w: D.w, d: D.d, h: D.h } }; };
// yapı taşları: varsayılan ölçüler o anki kutudan türetilir; [anahtar, ikon, TR, EN, D => parça]
const FS_BLOCKS = [
  ['box', '▭', 'Kutu', 'Box', D => ({ type: 'box', w: Math.min(30, D.w), d: Math.min(30, D.d), h: Math.min(30, D.h) })],
  ['cyl', '◯', 'Silindir', 'Cylinder', D => ({ type: 'cyl', w: Math.min(20, D.w), d: Math.min(20, D.d), h: Math.min(30, D.h) })],
  ['sphere', '●', 'Küre', 'Sphere', D => { const s = Math.min(20, D.w, D.d, D.h); return { type: 'sphere', w: s, d: s, h: s }; }],
  ['rod', '━', 'Çubuk', 'Rod', D => ({ type: 'cyl', axis: 'x', w: Math.max(5, D.w * 0.8), d: 3, h: 3 })],
  ['leg', '▮', 'Ayak', 'Leg', D => ({ type: 'box', w: 5, d: 5, h: Math.max(5, D.h - 3), z: 0 })],
  ['rleg', '┃', 'Yuvarlak ayak', 'Round leg', D => ({ type: 'cyl', w: 5, d: 5, h: Math.max(5, D.h - 3), z: 0 })],
  ['top', '▬', 'Tabla', 'Top', D => ({ type: 'box', w: D.w, d: D.d, h: 3, z: Math.max(0, D.h - 3) })],
  ['shelf', '☰', 'Raf', 'Shelf', D => ({ type: 'box', w: Math.max(5, D.w - 4), d: Math.max(5, D.d - 2), h: 2 })],
  ['side', '▯', 'Yan panel', 'Side panel', D => ({ type: 'box', w: 2, d: D.d, h: D.h, x: -D.w / 2 + 1, z: 0 })],
  ['back', '▤', 'Arka panel', 'Back panel', D => ({ type: 'box', w: D.w, d: 1.5, h: D.h, y: -D.d / 2 + 0.75, z: 0 })],
  ['door', '🚪', 'Kapak', 'Door', D => ({ type: 'box', w: Math.max(5, D.w / 2 - 1), d: 2, h: Math.max(5, D.h * 0.8), y: D.d / 2 - 1, z: 0 })],
  ['drawer', '🗄', 'Çekmece önü', 'Drawer front', D => ({ type: 'box', w: Math.max(5, D.w - 4), d: 2, h: Math.min(15, D.h), y: D.d / 2 - 1 })],
  ['handle', '╍', 'Kulp', 'Handle', D => ({ type: 'cyl', axis: 'x', w: Math.min(12, D.w), d: 1.5, h: 1.5, mat: 'metal', color: '#9aa4b0' })],
  ['cushion', '🛋', 'Minder', 'Cushion', D => ({ type: 'box', w: Math.max(5, D.w * 0.9), d: Math.max(5, D.d * 0.8), h: Math.min(12, D.h), color: '#94a3b8' })],
  ['glass', '◇', 'Cam', 'Glass pane', D => ({ type: 'box', w: Math.max(5, D.w - 4), d: 1, h: Math.max(5, D.h * 0.6), mat: 'glass', color: '#a5d8f3' })],
  ['mirror', '🪞', 'Ayna panel', 'Mirror pane', D => ({ type: 'box', w: Math.max(5, D.w - 4), d: Math.min(1, D.d), h: Math.max(5, D.h * 0.7), mat: 'mirror', color: '#dbeafe' })],
  ['rmirror', '🪞', 'Yuvarlak ayna', 'Round mirror', D => { const s = Math.max(10, Math.min(D.w, D.h)); return { type: 'cyl', axis: 'y', w: s, d: Math.min(1, D.d), h: s, mat: 'mirror', color: '#dbeafe' }; }],
  ['amirror', '🪞', 'Kemerli ayna', 'Arched mirror', D => { const w = Math.max(10, D.w - 4), h = Math.max(15, D.h - 4), md = Math.min(1, D.d); return { type: 'extrude', pts: archMirrorPts(w, h), h: md, rx: 270, mat: 'mirror', color: '#dbeafe' }; }],
  // ışık parçaları: eşya 3B'de ışık verir (ampul = her yöne, spot = aşağı koni, şerit LED = boyunca)
  ['bulb', '💡', 'Ampul', 'Bulb', D => { const s = Math.max(2, Math.min(8, D.w, D.d, D.h)); return { type: 'sphere', w: s, d: s, h: s, color: '#fff7e0', light: 'point' }; }],
  ['spot', '🔦', 'Spot ışık', 'Spotlight', D => { const h = Math.min(4, D.h); return { type: 'cyl', w: Math.min(8, D.w), d: Math.min(8, D.d), h, z: Math.max(0, D.h - h), color: '#fff7e0', light: 'spot' }; }],
  ['ledstrip', '📏', 'Şerit LED', 'LED strip', D => ({ type: 'box', w: Math.max(5, D.w - 4), d: Math.min(1.5, D.d), h: Math.min(0.8, D.h), color: '#fff7e0', light: 'strip', lm: Math.max(100, Math.min(10000, Math.round((D.w - 4) * 8))) })],
];
const fsBlock = key => FS_BLOCKS.find(b => b[0] === key);
const fsDirty = () => ui.pb && (JSON.stringify(ui.pb.d) !== ui.pb.orig || (ui.pb.name || '') !== (ui.pb.name0 || ''));
const fsRound = v => ui.pb && ui.pb.snap ? Math.round(v) : partR(v);
/* --- parça grupları: aynı `gid`'i taşıyan parçalar stüdyoda birlikte seçilir / taşınır / döner.
   Grup kimliği parçanın kendisinde durur, böylece kaydetme / JSON / MCP turunda korunur; çizim onu yok sayar. --- */
const pbGroupIds = () => { const out = []; for (const p of ui.pb.d.parts) if (p.gid && !out.includes(p.gid)) out.push(p.gid); return out; };
const pbGroupLabel = gid => { const i = pbGroupIds().indexOf(gid); return i < 0 ? L('Grup', 'Group') : L(`Grup ${i + 1}`, `Group ${i + 1}`); };
function pbSelSet() {
  const D = ui.pb && ui.pb.d, out = new Set();
  if (!D) return out;
  if (ui.pb.gsel) D.parts.forEach((p, i) => { if (p.gid === ui.pb.gsel) out.add(i); });
  else for (const i of ui.pb.multi || []) if (D.parts[i]) out.add(i);
  if (!out.size && ui.pb.sel >= 0 && D.parts[ui.pb.sel]) out.add(ui.pb.sel);
  return out;
}
const pbSelIds = () => [...pbSelSet()].sort((a, b) => a - b);
function pbSelBounds(ids) {
  const bs = ids.map(i => partBounds(ui.pb.d.parts[i]));
  return { x0: Math.min(...bs.map(b => b.x0)), x1: Math.max(...bs.map(b => b.x1)), y0: Math.min(...bs.map(b => b.y0)), y1: Math.max(...bs.map(b => b.y1)), z0: Math.min(...bs.map(b => b.z0)), z1: Math.max(...bs.map(b => b.z1)) };
}
// tıkla / Ctrl (veya Shift) + tıkla = çoklu seçim, Alt + tıkla = gruptaki tek parçayı seç
function pbPickPart(i, e, shiftMulti = true) {
  const D = ui.pb.d, p = D.parts[i]; if (!p) return false;
  if (ui.pb.paint && !(e && (e.ctrlKey || e.metaKey || e.shiftKey))) {
    const ids = (e && e.altKey) || !p.gid ? [i] : D.parts.map((q, j) => (q.gid === p.gid ? j : -1)).filter(j => j >= 0);
    const was = JSON.stringify(ids.map(j => pbLookOf(D.parts[j])));
    pbSetLook(ids, ui.pb.paint);
    if (JSON.stringify(ids.map(j => pbLookOf(D.parts[j]))) !== was) { fsPush(); pbLive(); }
    return false; // boyama tıklaması seçimi değiştirmez, sürükleme başlatmaz
  }
  const before = ui.pb.sel + '|' + (ui.pb.gsel || '') + '|' + (ui.pb.multi || []).join(',');
  if (e && (e.ctrlKey || e.metaKey || (shiftMulti && e.shiftKey))) {
    const m = new Set(ui.pb.multi || []);
    if (m.has(i)) m.delete(i); else m.add(i);
    ui.pb.multi = [...m].sort((a, b) => a - b); ui.pb.gsel = null; ui.pb.sel = i;
    if (ui.pb.sel + '|' + (ui.pb.gsel || '') + '|' + (ui.pb.multi || []).join(',') !== before) pbRedraw();
    return false; // çoklu seçimde sürükleme başlamaz
  }
  ui.pb.multi = [];
  if (e && e.altKey) { ui.pb.sel = i; ui.pb.gsel = null; }
  else if (p.gid) { ui.pb.sel = i; ui.pb.gsel = p.gid; }
  else { ui.pb.sel = i; ui.pb.gsel = null; }
  if (ui.pb.sel + '|' + (ui.pb.gsel || '') + '|' + (ui.pb.multi || []).join(',') !== before) pbRedraw();
  return true;
}
function pbPruneGroups() {
  const D = ui.pb && ui.pb.d; if (!D) return;
  const n = {}; for (const p of D.parts) if (p.gid) n[p.gid] = (n[p.gid] || 0) + 1;
  for (const p of D.parts) if (p.gid && n[p.gid] < 2) delete p.gid;
  if (ui.pb.gsel && n[ui.pb.gsel] < 2) ui.pb.gsel = null;
}
function pbGroup() {
  const D = ui.pb.d, idx = pbSelIds().filter(i => D.parts[i]);
  if (idx.length < 2) { toast(L('Gruplamak için en az 2 parça seçin (Ctrl / Shift + tık)', 'Select at least 2 parts to group (Ctrl / Shift + click)')); return; }
  const used = new Set(D.parts.map(p => p.gid).filter(Boolean)); let g; do { g = 'g' + uid(); } while (used.has(g));
  idx.forEach(i => { D.parts[i].gid = g; });
  pbPruneGroups(); // bir üyesi buraya taşınan eski grup tek parça kaldıysa dağılsın
  ui.pb.gsel = g; ui.pb.sel = idx[0]; ui.pb.multi = [];
  fsPush(); pbRedraw();
  toast(L(`${idx.length} parça gruplandı – birlikte taşınır / döner`, `${idx.length} parts grouped – they move / rotate together`));
}
function pbUngroup() {
  const D = ui.pb.d, g = ui.pb.gsel; if (!g) return;
  const n = D.parts.filter(p => p.gid === g).length;
  D.parts.forEach(p => { if (p.gid === g) delete p.gid; });
  ui.pb.gsel = null;
  fsPush(); pbRedraw();
  toast(L(`Grup çözüldü (${n} parça)`, `Group dissolved (${n} parts)`));
}
// oklar / PgUp / PgDn: seçili parçaları (grup ise hepsini) aynı adımda kaydır
function pbNudge(axis, d) {
  const D = ui.pb.d, ids = pbSelIds(); if (!ids.length) return;
  ids.forEach(i => { const p = D.parts[i]; p[axis] = partR(p[axis] + d); });
  if (axis === 'z') { const bb = pbSelBounds(ids); if (bb.z0 < 0) ids.forEach(i => { D.parts[i].z = partR(D.parts[i].z - bb.z0); }); }
  fsPush(); pbRedraw();
}

// katalog öğesinin 3B modeli (furn3D) → stüdyo parçaları: THREE gerekmez, kutu / silindir / küre çağrıları kaydedilir.
// { parts, w, d, h } döner; çözülemeyen bir şey (THREE ile özel geometri, 64'ten fazla parça) olursa null ve tek kutuya düşülür.
function furnModelParts(o) {
  if (o.k === 'poly' || o.k === 'stairs' || o.k === 'ramp' || o.k === 'roof' || (Array.isArray(o.parts) && o.parts.length)) return null;
  const run = det => {
    const rec = [], V = () => ({ x: 0, y: 0, z: 0, order: 'XYZ', set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; }, copy(v) { return this.set(v.x, v.y, v.z); } });
    const mk = (t, c, op) => { const m = { t, c, op, scale: V(), position: V(), rotation: V(), userData: {} }; rec.push(m); return m; };
    const g = { add() { throw new Error('custom geometry'); } };
    const C = {
      det,
      box: (_, w, h, d, c, x, y, z, ry = 0, op) => { const m = mk('box', c, op); m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.y = ry; return m; },
      cyl: (_, r, hh, c, x, y, z, seg, op, rz) => { const m = mk('cyl', c, op); m.scale.set(r, hh, rz || r); m.position.set(x, y, z); return m; },
      sph: (_, r, c, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = mk('sphere', c); m.scale.set(r * sx, r * sy, r * sz); m.position.set(x, y, z); return m; },
      mat: () => { throw new Error('custom material'); }, pmat: () => { throw new Error('custom material'); },
    };
    furn3D(g, o, C);
    const deg = v => -v * 180 / Math.PI, hex = c => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c;
    return rec.map(m => {
      const s = m.scale, P3 = m.position, R = m.rotation, half = Math.PI / 2, near = (a, b) => Math.abs(Math.abs(a) - b) < 1e-6;
      const p = { type: m.t, x: P3.x, y: P3.z };
      if (m.t === 'cyl' && near(R.x, half) && !R.z) { Object.assign(p, { axis: 'y', w: 2 * s.x, d: s.y, h: 2 * s.z }); }
      else if (m.t === 'cyl' && near(R.z, half) && !R.x) { Object.assign(p, { axis: 'x', w: s.y, d: 2 * s.z, h: 2 * s.x }); }
      else if (m.t === 'box') { Object.assign(p, { w: s.x, d: s.z, h: s.y, rot: deg(R.y), rx: deg(R.x), ry: deg(R.z) }); }
      else if (m.t === 'cyl') { Object.assign(p, { w: 2 * s.x, d: 2 * s.z, h: s.y, rot: deg(R.y), rx: deg(R.x), ry: deg(R.z) }); }
      else Object.assign(p, { w: 2 * s.x, d: 2 * s.z, h: 2 * s.y });
      p.z = P3.y - p.h / 2;
      const sk = surfOf(m.c), c = hex(sk ? sk.c : m.c); if (partHex(c)) p.color = c;
      if (sk && SURF_PART[sk.fk]) p.mat = SURF_PART[sk.fk]; // alt parça yüzeyi (#93) parça malzemesine taşınır
      if (m.op) p.mat = 'glass';
      if (m.userData && m.userData.fpMirror) p.mat = 'mirror';
      return cleanPart(p);
    }).filter(p => p.w >= 0.1 && p.d >= 0.1 && p.h >= 0.1);
  };
  try {
    let parts = run(true); if (parts.length > PARTS_MAX) parts = run(false);
    if (!parts.length || parts.length > PARTS_MAX) return null;
    // model kutudan taşabilir (yatak başlığı, buzdolabı kulpu, kolon tabanı): taslak kutusu öğe kutusu ∪ model olur (1 cm'ye kadar taşma yok sayılır);
    // parçalar yeni kutunun ortasına kaydırılır, off = kaydırma (öğe yerelinde) → pbApply öğeyi aynı kadar taşır, plan yerinde kalır
    const e = { x0: -o.w / 2, x1: o.w / 2, y0: -o.d / 2, y1: o.d / 2, z0: 0, z1: o.h };
    for (const p of parts) { const b = partBounds(p); for (const k of ['x0', 'y0', 'z0']) if (b[k] < e[k] - 1) e[k] = b[k]; for (const k of ['x1', 'y1', 'z1']) if (b[k] > e[k] + 1) e[k] = b[k]; }
    const off = { x: partR((e.x0 + e.x1) / 2), y: partR((e.y0 + e.y1) / 2), z: partR(e.z0) };
    for (const p of parts) { p.x = partR(p.x - off.x); p.y = partR(p.y - off.y); p.z = partR(p.z - off.z); }
    return { parts, w: partR(e.x1 - e.x0), d: partR(e.y1 - e.y0), h: partR(e.z1 - e.z0), off: off.x || off.y || off.z ? off : null };
  } catch (e) { return null; }
}
// seçili mobilyadan taslak: parçası yoksa katalog 3B modeli, o da yoksa tek parçalık başlangıç (kutu / silindir / şeklin kendi profili)
function pbStart(o) {
  const has = Array.isArray(o.parts) && o.parts.length, model = has ? null : furnModelParts(o);
  let parts;
  if (has) parts = clonePlain(o.parts);
  else if (model) parts = model.parts;
  else if (o.k === 'poly' && o.pts && o.pts.length >= 3) parts = [Object.assign(cleanPart({ type: 'extrude', pts: o.pts, h: o.h }), { name: L('gövde', 'body'), color: o.color })];
  else parts = [cleanPart({ name: L('gövde', 'body'), type: o.k === 'round' ? 'cyl' : 'box', w: o.w, d: o.d, h: o.h, color: partHex(o.color) ? o.color : undefined })];
  const b = has && o.pbase ? o.pbase : model || { w: o.w, d: o.d, h: o.h };
  fsInit(o.id, o.label || o.name || '', { w: partR(b.w), d: partR(b.d), h: partR(b.h), color: partHex(o.color) ? o.color : '#b08968', parts });
  if (model && model.off) ui.pb.off = model.off;
}
// yeni mobilya: boş kutu ya da hazır şablon (FURN_TEMPLATES)
function fsNew(tpl) {
  const t = FURN_TEMPLATES[tpl];
  const d = t ? { w: t.w, d: t.d, h: t.h, color: t.color, parts: t.parts(t.w, t.d, t.h).map(cleanPart) } : { w: 100, d: 60, h: 75, color: '#b08968', parts: [] };
  fsInit(null, t ? L(t.tr, t.en) : L('Yeni mobilya', 'New furniture'), d);
}
function fsInit(id, name, d) {
  const prevSnap = ui.pb ? ui.pb.snap : true;
  ui.pb = { id, name, name0: name, sel: d.parts.length ? 0 : -1, d, snap: prevSnap !== false, hist: [JSON.stringify(d)], hi: 0, multi: [], gsel: null };
  ui.pb.orig = ui.pb.hist[0];
  openStudio();
}
// stüdyo geçmişi: tamamlanmış her eylemden sonra (sürükleme bitti, alan değişti, düğme) bir anlık görüntü
function fsPush() {
  const P2 = ui.pb, j = JSON.stringify(P2.d);
  if (j === P2.hist[P2.hi]) return;
  P2.hist = P2.hist.slice(0, P2.hi + 1); P2.hist.push(j); if (P2.hist.length > 200) P2.hist.shift(); P2.hi = P2.hist.length - 1;
  fsSyncTop();
}
function fsUndo(dir) {
  const P2 = ui.pb, i = P2.hi + dir; if (i < 0 || i >= P2.hist.length) return;
  P2.hi = i; P2.d = JSON.parse(P2.hist[i]); P2.sel = Math.min(P2.sel, P2.d.parts.length - 1); P2.multi = []; P2.gsel = null; pbRedraw();
}
// sorunlar, iki dilde: kutudan taşma, tabanın altı, öğe yüksekliğinin üstü, havada duran parça
function pbIssues() {
  const D = ui.pb.d, out = [], bs = D.parts.map(partBounds), tol = 1;
  const nm = (p, i) => `${i + 1}. ${esc(p.name || L(...PB_TYPES[p.type]))}`;
  D.parts.forEach((p, i) => {
    const b = bs[i];
    if (b.x0 < -D.w / 2 - tol || b.x1 > D.w / 2 + tol || b.y0 < -D.d / 2 - tol || b.y1 > D.d / 2 + tol) out.push({ i, err: true, t: L(`${nm(p, i)}: kutunun dışına taşıyor`, `${nm(p, i)}: sticks out of the item box`) });
    if (b.z0 < -tol) out.push({ i, err: true, t: L(`${nm(p, i)}: zeminin altında`, `${nm(p, i)}: below the floor`) });
    if (b.z1 > D.h + tol) out.push({ i, err: true, t: L(`${nm(p, i)}: üstü ${partR(b.z1)} cm, öğe yüksekliği ${D.h} cm`, `${nm(p, i)}: top at ${partR(b.z1)} cm, item height ${D.h} cm`) });
    if (b.z0 > 0.5 && !bs.some((c, j) => j !== i && c.z1 >= b.z0 - 1 && c.z0 < b.z0 && c.x0 < b.x1 && c.x1 > b.x0 && c.y0 < b.y1 && c.y1 > b.y0))
      out.push({ i, err: false, t: L(`${nm(p, i)}: havada duruyor (altında bir şey yok)`, `${nm(p, i)}: floats with nothing under it`) });
  });
  if (D.parts.length > PARTS_SOFT) out.push({ i: -1, err: false, t: L(`${D.parts.length} parça 3B için ağır; ${PARTS_SOFT} altında kalmaya çalışın`, `${D.parts.length} parts is heavy for 3D; try to stay under ${PARTS_SOFT}`) });
  return out;
}
function pbMsgs() {
  const is = pbIssues(), n = ui.pb.d.parts.length;
  if (!n) return `<div class="pb-msg warn">${L('Henüz parça yok: soldan bir yapı taşı sürükleyin ya da tıklayın', 'No parts yet: drag or click a building block on the left')}</div>`;
  if (!is.length) return `<div class="pb-msg ok">✓ ${L(`Her şey yerinde · ${n} parça`, `All parts fit · ${n} part${n > 1 ? 's' : ''}`)}</div>`;
  return is.map(x => `<div class="pb-msg ${x.err ? 'err' : 'warn'}"${x.i >= 0 ? ` data-pbsel="${x.i}"` : ''}>${x.err ? '⚠' : '•'} ${x.t}</div>`).join('');
}
function pbList() {
  const D = ui.pb.d, multi = new Set(ui.pb.multi || []), gsel = ui.pb.gsel;
  if (!D.parts.length) return `<p class="muted">${L('Henüz parça yok', 'No parts yet')}</p>`;
  const groups = new Map();
  D.parts.forEach((p, i) => { if (p.gid) { if (!groups.has(p.gid)) groups.set(p.gid, []); groups.get(p.gid).push(i); } });
  const item = i => {
    const p = D.parts[i], on = gsel ? p.gid === gsel : i === ui.pb.sel;
    return `<button type="button" class="pb-item${on ? ' on' : ''}${p.gid ? ' in-grp' : ''}${multi.has(i) ? ' multi' : ''}" data-pbsel="${i}"><i style="background:${hex6(p.color || D.color)}"></i><span>${i + 1}. ${esc(p.name || L(...PB_TYPES[p.type]))}</span><small>${Math.round(p.w)}×${Math.round(p.d)}×${Math.round(p.h)}</small></button>`;
  };
  const out = [], done = new Set();
  D.parts.forEach((p, i) => {
    if (p.gid) {
      if (done.has(p.gid)) return;
      done.add(p.gid);
      const ids = groups.get(p.gid);
      out.push(`<button type="button" class="pb-grp${gsel === p.gid ? ' on' : ''}" data-pbgrp="${esc(p.gid)}"><span>👥 ${esc(pbGroupLabel(p.gid))}</span><small>${ids.length} ${L('parça', 'parts')}</small></button>`);
      for (const j of ids) out.push(item(j));
    } else out.push(item(i));
  });
  return out.join('');
}
// seçili parçanın ışık ayarları: tür (yok / ampul / spot / şerit LED), parlaklık, renk sıcaklığı ya da özel renk, spot açısı
function pbLightFields(p) {
  const q = partLightP(p), opts = Object.assign({ '': ['Yok', 'None'] }, PB_LIGHTS);
  let h = `<h4>💡 ${L('Işık', 'Light')}</h4><label class="f"><span>${L('Işık verir', 'Gives light')}</span><select data-pf="light">${Object.entries(opts).map(([k, x]) => `<option value="${k}"${k === (p.light || '') ? ' selected' : ''}>${L(...x)}</option>`).join('')}</select></label>`;
  if (!q) return h;
  const tones = Object.fromEntries(Object.entries(LIGHT_TONES).map(([k, v]) => [k, L(...v) + ' · ' + k + ' K'])); if (!tones[q.k]) tones[q.k] = q.k + ' K';
  h += `<label class="f"><span>${L('Parlaklık (lm)', 'Brightness (lm)')}</span><input type="number" data-pf="lm" value="${q.lm}" min="${LIGHT_LM_MIN}" max="${LIGHT_LM_MAX}" step="50"></label>`
    + `<label class="f"><span>${L('Işık rengi', 'Light colour')}</span><select data-pf="lk">${Object.entries(tones).map(([k, x]) => `<option value="${k}"${+k === q.k && !q.custom ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`
    + `<label class="f"><span>${L('Özel renk', 'Custom colour')}</span><input type="color" data-pf="lcol" value="${q.col}"></label>`
    + (q.kind === 'spot' ? `<label class="f"><span>${L('Işık açısı (°)', 'Beam angle (°)')}</span><input type="number" data-pf="beam" value="${q.beam}" min="${LIGHT_BEAM_MIN}" max="${LIGHT_BEAM_MAX}" step="5"></label>` : '')
    + `<p class="muted fs-tip">${q.strip ? L('Şerit boyunca ışık verir; rafın altına, dolabın içine ya da TV arkasına koyun.', 'Lights along its length: put it under a shelf, inside a cabinet or behind a TV.') : q.kind === 'spot' ? L('Aşağı doğru ışık verir (parçanın alt yüzünden).', 'Shines downward (from the bottom of the part).') : L('Her yöne ışık verir.', 'Shines in every direction.')} ${L('3B\'de eşyaya tıklayınca açılır / kapanır.', 'Click the item in 3D to switch it on / off.')}</p>`;
  return h;
}
function pbFields() {
  const D = ui.pb.d, ids = pbSelIds(), p = D.parts[ui.pb.sel];
  if (ids.length > 1) {
    const g = ui.pb.gsel;
    const names = ids.slice(0, 8).map(i => D.parts[i].name || L(...PB_TYPES[D.parts[i].type])).join(', ');
    const lk = pbLookOf(p || D.parts[ids[0]]), same = ids.every(i => (D.parts[i].mat || null) === lk.mat);
    return pbPaintBar() + `<div class="pb-group"><h4>👥 ${g ? esc(pbGroupLabel(g)) : L('Seçim', 'Selection')} · ${ids.length} ${L('parça', 'parts')}</h4>`
      + `<p class="muted">${esc(names)}${ids.length > 8 ? '…' : ''}</p>`
      + `<p class="muted fs-tip">${L('Grup birlikte taşınır ve döner. Tek parçayı düzenlemek için Alt + tıkla.', 'The group moves and rotates together. Alt + click a part to edit it alone.')}</p>`
      + `<div class="row">${g ? `<button type="button" class="btn sm" data-pbact="ungroup">🔓 ${L('Grubu çöz', 'Ungroup')}</button>` : `<button type="button" class="btn sm primary" data-pbact="group">👥 ${L('Grupla', 'Group')}</button>`}</div>`
      + `<label class="f"><span>${L('Renk (hepsi)', 'Colour (all)')}</span><input type="color" data-pfall="color" value="${lk.color}"></label>`
      + `<label class="f"><span>${L('Yüzey (hepsi)', 'Finish (all)')}</span><select data-pfall="mat">${same ? '' : `<option value="" selected>— ${L('karışık', 'mixed')} —</option>`}${Object.entries(pbMatOpts()).map(([kk, x]) => `<option value="${kk}"${same && kk === (lk.mat || 'matte') ? ' selected' : ''}>${L(...x)}</option>`).join('')}</select></label>`
      + pbLookBtns()
      + `<div class="row"><button type="button" class="btn sm" data-pbact="dup">⧉ ${L('Çoğalt', 'Duplicate')}</button><button type="button" class="btn sm" data-pbact="mirror">⇋ ${L('Aynala kopyala', 'Mirror copy')}</button><button type="button" class="btn sm" data-pbact="del">🗑 ${L('Sil', 'Delete')}</button></div></div>`;
  }
  if (!p) return pbPaintBar() + `<p class="muted">${L('Bir parça seçin ya da soldan ekleyin.', 'Select a part, or add one from the left.')}</p>`;
  const num = (lbl, k, v, o = {}) => `<label class="f"><span>${lbl}</span><input type="number" data-pf="${k}" value="${partR(v || 0)}" step="${o.step || 1}"${o.min !== undefined ? ` min="${o.min}"` : ''}></label>`;
  const pick = (lbl, k, v, map) => `<label class="f"><span>${lbl}</span><select data-pf="${k}">${Object.entries(map).map(([kk, x]) => `<option value="${kk}"${kk === v ? ' selected' : ''}>${L(...x)}</option>`).join('')}</select></label>`;
  const types = p.type === 'extrude' ? PB_TYPES : { box: PB_TYPES.box, cyl: PB_TYPES.cyl, sphere: PB_TYPES.sphere };
  const mirrorTip = p.mat === 'mirror'
    ? `<p class="muted fs-tip">${p.type === 'sphere' ? L('Küre ayna 3B\'de krom görünür; düzlem yansıma için kutu, silindir ya da profil kullanın.', 'Spherical mirrors render as chrome in 3D; use a box, cylinder or outline for planar reflections.') : L('3B görünümde ve render\'da odayı gerçek yansıtır. Renk, aynaya ton (bronz, füme, altın…) verir.', 'Reflects the room in 3D and renders. Colour tints the mirror (bronze, smoke, gold…).')}</p>`
    : '';
  return pbPaintBar() + `<label class="f"><span>${L('Ad', 'Name')}</span><input type="text" data-pf="name" maxlength="40" value="${esc(p.name || '')}" placeholder="${L('ör. ayak', 'e.g. leg')}"></label>`
    + pick(L('Şekil', 'Shape'), 'type', p.type, types)
    + (p.type === 'cyl' ? pick(L('Duruş', 'Direction'), 'axis', p.axis || 'z', PB_AXES) : '')
    + `<label class="f"><span>${L('Renk', 'Colour')}</span><input type="color" data-pf="color" value="${hex6(p.color || D.color)}"></label>`
    + pick(L('Yüzey', 'Finish'), 'mat', p.mat || 'matte', pbMatOpts())
    + mirrorTip
    + pbLookBtns()
    + pbLightFields(p)
    + `<h4>${L('Konum (cm)', 'Position (cm)')}</h4>` + num(L('Sağa / sola (X)', 'Left / right (X)'), 'x', p.x) + num(L('İleri / geri (Y)', 'Back / front (Y)'), 'y', p.y)
    + num(L('Yerden yükseklik', 'Height above floor'), 'z', p.z, { min: 0 })
    + `<div class="row"><button type="button" class="btn sm" data-pbact="ontop" title="${L('Altındaki en yüksek parçanın üstüne koyar', 'Puts it on the highest part under it')}">⬆ ${L('Üstüne oturt', 'Sit on top')}</button><button type="button" class="btn sm" data-pbact="floor">⤓ ${L('Yere indir', 'Put on floor')}</button></div>`
    + `<div class="row"><button type="button" class="btn sm" data-pbact="cx" title="${L('Sağ-sol ortaya al', 'Centre left / right')}">↔ ${L('Ortala', 'Centre')}</button><button type="button" class="btn sm" data-pbact="mirror" title="${L('Karşı tarafa aynalı bir kopya ekler (ör. ikinci ayak)', 'Adds a mirrored copy on the other side (e.g. the second leg)')}">⇋ ${L('Aynala kopyala', 'Mirror copy')}</button></div>`
    + `<h4>${L('Ölçü (cm)', 'Size (cm)')}</h4>`
    + num(L('Genişlik', 'Width'), 'w', p.w, { min: 0.1 }) + num(L('Derinlik', 'Depth'), 'd', p.d, { min: 0.1 })
    + num(L('Yükseklik', 'Height'), 'h', p.h, { min: 0.1 })
    + `<h4>${L('Döndürme (°)', 'Rotation (°)')}</h4>` + num(L('Döndür — dikey eksen (Z)', 'Turn — upright axis (Z)'), 'rot', p.rot, { step: 15 })
    + num(L('Öne / arkaya yatır (X)', 'Tilt forward / back (X)'), 'rx', p.rx, { step: 15 }) + num(L('Yana yatır (Y)', 'Tilt sideways (Y)'), 'ry', p.ry, { step: 15 })
    + `<div class="row"><button type="button" class="btn sm" data-pbact="rx90" title="${L('X ekseninde 90° yatırır', 'Tilts 90° about X')}">⤾ X 90°</button><button type="button" class="btn sm" data-pbact="ry90" title="${L('Y ekseninde 90° yatırır', 'Tilts 90° about Y')}">⤿ Y 90°</button>${partTilted(p) ? `<button type="button" class="btn sm" data-pbact="upright" title="${L('Yatırmayı sıfırlar', 'Clears the tilt')}">↺ ${L('Dik', 'Upright')}</button>` : ''}</div>`
    + `<div class="row"><button type="button" class="btn sm" data-pbact="dup">⧉ ${L('Çoğalt', 'Duplicate')}</button><button type="button" class="btn sm" data-pbact="del">🗑 ${L('Parçayı sil', 'Delete part')}</button></div>`;
}

/* --- 2B görünüşler: üstten (x, y), önden (x, −z), yandan (−y, −z); SVG birimi = cm --- */
const FS_VIEWS = ['top', 'front', 'side'];
const fsUV = (view, x, y, z) => view === 'top' ? [x, y] : view === 'front' ? [x, -z] : [-y, -z];
// görünüş düzleminde bir parçanın izdüşümü { a0, a1, b0, b1, round }
function fsProj(p, view, b = partBounds(p)) {
  if (view === 'front') return { a0: b.x0, a1: b.x1, b0: -b.z1, b1: -b.z0, round: p.type === 'sphere' || (p.type === 'cyl' && p.axis === 'y') };
  return { a0: -b.y1, a1: -b.y0, b0: -b.z1, b1: -b.z0, round: p.type === 'sphere' || (p.type === 'cyl' && p.axis === 'x') };
}
// görünüşün yatay ekseni parçanın hangi yerel ölçüsüne denk geliyor (döndürülmüşse w ↔ d)
const fsHorizKey = (p, view) => { const a = (p.rot || 0) * Math.PI / 180, wx = Math.abs(Math.cos(a)) >= Math.abs(Math.sin(a)); return view === 'front' ? (wx ? 'w' : 'd') : (wx ? 'd' : 'w'); };
function fsViewBox(view) {
  const D = ui.pb.d, m = Math.max(D.w, D.d, D.h) * 0.14 + 12;
  const [x, y, w, h] = view === 'top' ? [-D.w / 2, -D.d / 2, D.w, D.d] : view === 'front' ? [-D.w / 2, -D.h, D.w, D.h] : [-D.d / 2, -D.h, D.d, D.h];
  return [x - m, y - m, w + 2 * m, h + 2 * m];
}
function fsViewSvg(view, svg) {
  const D = ui.pb.d, C = pal(), ids = pbSelIds(), s = ids.length === 1 ? ids[0] : ui.pb.sel, sp = ids.length === 1 ? D.parts[s] : null, vb = fsViewBox(view);
  const k = svg && svg.clientWidth ? Math.min(svg.clientWidth / vb[2], svg.clientHeight / vb[3]) : 2; // px / cm
  const px = n => n / k, ns = 'vector-effect="non-scaling-stroke"';
  const line = `stroke="${C.furnStroke}" stroke-width="1" ${ns}`, hl = `fill="none" stroke="${C.accent}" stroke-width="2.5" ${ns}`;
  const bs = D.parts.map(p => partBounds(p));
  let o = `<defs><pattern id="fsg-${view}" width="10" height="10" patternUnits="userSpaceOnUse" x="0" y="0"><path d="M10 0H0V10" fill="none" stroke="${C.gMin}" stroke-width="1" ${ns}/></pattern></defs>`
    + `<rect x="${vb[0] - vb[2] * 5}" y="${vb[1] - vb[3] * 5}" width="${vb[2] * 11}" height="${vb[3] * 11}" fill="url(#fsg-${view})" data-bg="1"/>`; // ızgara, görünüşün tamamını doldurur
  const [bx, by, bw, bh] = view === 'top' ? [-D.w / 2, -D.d / 2, D.w, D.d] : view === 'front' ? [-D.w / 2, -D.h, D.w, D.h] : [-D.d / 2, -D.h, D.d, D.h];
  o += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="${C.sub}" stroke-dasharray="6 4" stroke-width="1" ${ns} pointer-events="none"/>`;
  if (view !== 'top') o += `<line x1="${vb[0]}" x2="${vb[0] + vb[2]}" y1="0" y2="0" stroke="${C.stroke}" stroke-width="2" ${ns} pointer-events="none"/>`;
  const shape = (p, i, col, attrs) => {
    if (view === 'top') return partShapeSvg(p, col, attrs);
    if (partTilted(p)) return `<polygon points="${partHull(partCloud(p).map(c => fsUV(view, c[0], c[1], c[2]))).map(c => partR(c[0]) + ',' + partR(c[1])).join(' ')}" fill="${col}" ${attrs}/>`; // eğik parça: görünüşteki izdüşüm zarfı
    const q = fsProj(p, view, bs[i]);
    if (q.round) return `<ellipse cx="${(q.a0 + q.a1) / 2}" cy="${(q.b0 + q.b1) / 2}" rx="${(q.a1 - q.a0) / 2}" ry="${(q.b1 - q.b0) / 2}" fill="${col}" ${attrs}/>`;
    const r = p.type === 'cyl' && !p.axis ? 0 : p.type === 'cyl' ? Math.min(q.a1 - q.a0, q.b1 - q.b0) / 2 : 0;
    return `<rect x="${q.a0}" y="${q.b0}" width="${q.a1 - q.a0}" height="${q.b1 - q.b0}" rx="${r}" fill="${col}" ${attrs}/>`;
  };
  // uzaktan yakına: üstten = alçaktan yükseğe, önden = arkadan öne (y), yandan = soldan sağa (x)
  const key = view === 'top' ? i => bs[i].z1 : view === 'front' ? i => bs[i].y1 : i => bs[i].x1;
  D.parts.map((p, i) => i).sort((a, b) => key(a) - key(b) || a - b)
    .forEach(i => { o += `<g data-pi="${i}" style="cursor:move">${shape(D.parts[i], i, D.parts[i].color || D.color, line)}</g>`; });
  for (const i of ids) {
    const q = D.parts[i]; if (!q) continue;
    o += shape(q, i, 'none', hl).replace(/fill="none" fill="none"/, 'fill="none"').replace('/>', ' pointer-events="none"/>');
  }
  if (sp) o += fsHandles(view, sp, bs[s], px(6), C);
  else if (ids.length > 1 && view === 'top') o += fsGroupHandles(ids, bs, px(6), C);
  if (ui.pb.guide && ui.pb.guide.views.includes(view)) {
    const g = ui.pb.guide, [u, v] = fsUV(view, g.axis === 'x' ? g.v : 0, g.axis === 'y' ? g.v : 0, g.axis === 'z' ? g.v : 0);
    const vert = (view === 'top' && g.axis === 'x') || (view === 'front' && g.axis === 'x') || (view === 'side' && g.axis === 'y');
    o += vert ? `<line x1="${u}" x2="${u}" y1="${vb[1]}" y2="${vb[1] + vb[3]}" stroke="${C.accent}" stroke-dasharray="5 4" stroke-width="1" ${ns} pointer-events="none"/>`
      : `<line x1="${vb[0]}" x2="${vb[0] + vb[2]}" y1="${v}" y2="${v}" stroke="${C.accent}" stroke-dasharray="5 4" stroke-width="1" ${ns} pointer-events="none"/>`;
  }
  return o;
}
// tutamaçlar: üstten = yerel eksenlerde 4 kenar + döndürme; önden / yandan = yatay iki kenar + üst / alt
function fsHandles(view, p, b, r, C) {
  const dot = (x, y, h, cur) => `<circle cx="${x}" cy="${y}" r="${r}" data-h="${h}" fill="${C.accent}" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke" style="cursor:${cur}"/>`;
  let o = '';
  if (view === 'top') {
    const a = (p.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), at = (lx, ly) => [p.x + lx * c - ly * s, p.y + lx * s + ly * c];
    if (p.type !== 'extrude' && !partTilted(p)) for (const [h, lx, ly] of [['w+', p.w / 2, 0], ['w-', -p.w / 2, 0], ['d+', 0, p.d / 2], ['d-', 0, -p.d / 2]]) { const [x, y] = at(lx, ly); o += dot(x, y, h, 'pointer'); }
    const [rx, ry] = at(0, -p.d / 2 - r * 5), [ex, ey] = at(0, -p.d / 2);
    o += `<line x1="${ex}" y1="${ey}" x2="${rx}" y2="${ry}" stroke="${C.accent}" stroke-width="1" vector-effect="non-scaling-stroke" pointer-events="none"/>` + dot(rx, ry, 'rot', 'grab');
    return o;
  }
  const q = fsProj(p, view, b), mid = (q.b0 + q.b1) / 2, am = (q.a0 + q.a1) / 2;
  if (partTilted(p)) return o; // eğik parça: ölçü panelden (kenar tutamaçları yerel eksenlere denk gelmez)
  if (p.type !== 'extrude') o += dot(q.a1, mid, 'a+', 'ew-resize') + dot(q.a0, mid, 'a-', 'ew-resize');
  return o + dot(am, q.b0, 'top', 'ns-resize') + dot(am, q.b1, 'bot', 'ns-resize');
}
// grup tutamacı: üstten görünüşte tek bir döndürme noktası (taşıma zaten herhangi bir üyeyi sürükleyerek olur)
function fsGroupHandles(ids, bs, r, C) {
  const bb = { x0: Math.min(...ids.map(i => bs[i].x0)), x1: Math.max(...ids.map(i => bs[i].x1)), y0: Math.min(...ids.map(i => bs[i].y0)), y1: Math.max(...ids.map(i => bs[i].y1)) };
  const cx = (bb.x0 + bb.x1) / 2, top = bb.y0 - r * 5;
  return `<rect x="${bb.x0}" y="${bb.y0}" width="${bb.x1 - bb.x0}" height="${bb.y1 - bb.y0}" fill="none" stroke="${C.accent}" stroke-dasharray="4 3" stroke-width="1" vector-effect="non-scaling-stroke" pointer-events="none"/>`
    + `<line x1="${cx}" y1="${bb.y0}" x2="${cx}" y2="${top}" stroke="${C.accent}" stroke-width="1" vector-effect="non-scaling-stroke" pointer-events="none"/>`
    + `<circle cx="${cx}" cy="${top}" r="${r}" data-h="grot" fill="${C.accent}" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke" style="cursor:grab"/>`;
}
function fsDrawViews() {
  for (const v of FS_VIEWS) {
    const svg = document.getElementById('fsv-' + v); if (!svg) continue;
    svg.setAttribute('viewBox', fsViewBox(v).join(' '));
    svg.innerHTML = fsViewSvg(v, svg);
  }
}
// ekran → görünüş (cm) koordinatı
function fsPt(svg, e) {
  const m = svg.getScreenCTM(); if (!m) return [0, 0];
  const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const r = pt.matrixTransform(m.inverse());
  return [r.x, r.y];
}
const fsCmPerPx = svg => { const m = svg.getScreenCTM(); return m && m.a ? 1 / m.a : 1; };
// mıknatıs: taşınan parçanın kenarlarını / ortasını diğer parçaların kenarlarına, kutuya ve zemine çeker
function fsMagnet(p, axis, tol, skip) {
  const D = ui.pb.d, b = partBounds(p), lo = axis === 'x' ? b.x0 : axis === 'y' ? b.y0 : b.z0, hi = axis === 'x' ? b.x1 : axis === 'y' ? b.y1 : b.z1;
  const half = axis === 'x' ? D.w / 2 : axis === 'y' ? D.d / 2 : 0, T = axis === 'z' ? [0, D.h] : [-half, 0, half];
  const sk = skip instanceof Set ? skip : skip === undefined || skip === null ? null : new Set([skip]);
  D.parts.forEach((q, i) => { if (sk && sk.has(i)) return; const c = partBounds(q); if (axis === 'z') T.push(c.z1, c.z0); else { const a0 = axis === 'x' ? c.x0 : c.y0, a1 = axis === 'x' ? c.x1 : c.y1; T.push(a0, a1, (a0 + a1) / 2); } });
  const edges = axis === 'z' ? [lo, hi] : [lo, hi, (lo + hi) / 2];
  let best = null;
  for (const t of T) for (const e of edges) { const dd = t - e; if (Math.abs(dd) <= tol && (!best || Math.abs(dd) < Math.abs(best.d))) best = { d: dd, v: t }; }
  return best;
}
// bir eksende taşı: önce mıknatıs, yoksa ızgara (1 cm); kılavuz çizgisi ui.pb.guide'a yazılır
function fsMoveAxis(p, axis, val, tol, skip, guides) {
  p[axis] = val;
  const m = ui.pb.snap ? fsMagnet(p, axis, tol, skip) : null;
  if (m) { p[axis] = partR(p[axis] + m.d); guides.push({ axis, v: m.v, views: axis === 'x' ? ['top', 'front'] : axis === 'y' ? ['top', 'side'] : ['front', 'side'] }); }
  else p[axis] = fsRound(p[axis]);
  if (axis === 'z' && p.z < 0) p.z = 0;
}
const FS_AX = { top: ['x', 'y', 1, 1], front: ['x', 'z', 1, -1], side: ['y', 'z', -1, -1] };
function fsStartDrag(e, svg, view) {
  const D = ui.pb.d, h = e.target.closest('[data-h]'), g = e.target.closest('[data-pi]');
  if (!h && !g) return;
  if (g && !h && !pbPickPart(+g.dataset.pi, e)) return;
  const ids = pbSelIds(); if (!ids.length) return;
  const group = ids.length > 1, single = group ? null : D.parts[ids[0]];
  if (!group && !single) return;
  e.preventDefault(); try { svg.setPointerCapture(e.pointerId); } catch (er) { /* sentetik olay */ }
  const pt0 = fsPt(svg, e), bb0 = group ? pbSelBounds(ids) : null;
  const st = { view, svg, h: h && h.dataset.h, ids, group, p0: single ? clonePlain(single) : null, orig: group ? ids.map(i => clonePlain(D.parts[i])) : null, pt0, tol: fsCmPerPx(svg) * 8, moved: false,
    a0: bb0 ? Math.atan2(pt0[1] - (bb0.y0 + bb0.y1) / 2, pt0[0] - (bb0.x0 + bb0.x1) / 2) * 180 / Math.PI : 0 };
  const mv = ev => {
    const [u, v] = fsPt(svg, ev), du = u - st.pt0[0], dv = v - st.pt0[1];
    if (!st.moved && Math.hypot(du, dv) < fsCmPerPx(svg) * 2) return;
    st.moved = true;
    const [ax, bx, sa, sb] = FS_AX[view], guides = [];
    if (st.group) {
      st.ids.forEach((i, k) => Object.assign(D.parts[i], clonePlain(st.orig[k])));
      const bb = pbSelBounds(st.ids), cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
      if (st.h === 'grot') { // grup döndürme: her parça grup merkezi etrafında döner
        let a = Math.atan2(v - cy, u - cx) * 180 / Math.PI - st.a0;
        if (ui.pb.snap && !ev.shiftKey) a = Math.round(a / 15) * 15;
        const r = a * Math.PI / 180, ca = Math.cos(r), sn = Math.sin(r);
        st.ids.forEach((i, k) => {
          const q = D.parts[i], o0 = st.orig[k], dx = o0.x - cx, dy = o0.y - cy;
          q.x = partR(cx + dx * ca - dy * sn); q.y = partR(cy + dx * sn + dy * ca);
          const rot = partR((((o0.rot || 0) + a) % 360 + 360) % 360); if (rot) q.rot = rot; else delete q.rot;
        });
        ui.pb.guide = null; pbLive(); return;
      }
      if (!st.h) { // grubu tek parça gibi taşı: mıknatıs grup sınır kutusuna göre
        const gb = { type: 'box', x: cx, y: cy, z: bb.z0, w: Math.max(0.1, bb.x1 - bb.x0), d: Math.max(0.1, bb.y1 - bb.y0), h: Math.max(0.1, bb.z1 - bb.z0) };
        const x0 = gb[ax], y0 = gb[bx], skip = new Set(st.ids);
        fsMoveAxis(gb, ax, x0 + du * sa, st.tol, skip, guides);
        fsMoveAxis(gb, bx, y0 + dv * sb, st.tol, skip, guides);
        const dax = gb[ax] - x0, dbx = gb[bx] - y0;
        st.ids.forEach((i, k) => { const q = D.parts[i], o0 = st.orig[k]; q[ax] = partR(o0[ax] + dax); q[bx] = partR(o0[bx] + dbx); });
      }
    } else {
      const q = D.parts[st.ids[0]]; if (!q) return;
      Object.assign(q, clonePlain(st.p0));
      if (!st.h) { fsMoveAxis(q, ax, st.p0[ax] + du * sa, st.tol, st.ids[0], guides); fsMoveAxis(q, bx, st.p0[bx] + dv * sb, st.tol, st.ids[0], guides); }
      else if (st.h === 'rot') { let a = Math.atan2(v - q.y, u - q.x) * 180 / Math.PI + 90; if (ui.pb.snap && !ev.shiftKey) a = Math.round(a / 15) * 15; a = ((a % 360) + 360) % 360; if (a) q.rot = partR(a); else delete q.rot; }
      else if (view === 'top') {
        // yerel eksen boyunca boyutlandır: karşı kenar yerinde kalır
        const lk = st.h[0], sg = st.h[1] === '+' ? 1 : -1, a = (q.rot || 0) * Math.PI / 180, ux = lk === 'w' ? Math.cos(a) : -Math.sin(a), uy = lk === 'w' ? Math.sin(a) : Math.cos(a);
        const proj = du * ux + dv * uy, size = Math.max(0.5, fsRound(st.p0[lk] + sg * proj)), dl = (size - st.p0[lk]) * sg;
        q[lk] = size; q.x = partR(st.p0.x + ux * dl / 2); q.y = partR(st.p0.y + uy * dl / 2);
      } else if (st.h === 'a+' || st.h === 'a-') {
        const lk = fsHorizKey(q, view), sg = st.h === 'a+' ? 1 : -1, size = Math.max(0.5, fsRound(st.p0[lk] + sg * du)), dl = (size - st.p0[lk]) * sg;
        q[lk] = size; q[ax] = partR(st.p0[ax] + sa * dl / 2);
      } else if (st.h === 'top') { q.h = Math.max(0.5, fsRound(st.p0.h - dv)); const m = ui.pb.snap ? fsMagnet(Object.assign({}, q, { z: q.z + q.h, h: 0 }), 'z', st.tol, st.ids[0]) : null; if (m) { q.h = partR(q.h + m.d); guides.push({ axis: 'z', v: m.v, views: ['front', 'side'] }); } }
      else if (st.h === 'bot') { const top = st.p0.z + st.p0.h; q.z = Math.max(0, Math.min(top - 0.5, fsRound(st.p0.z - dv))); q.h = partR(top - q.z); }
    }
    ui.pb.guide = guides[guides.length - 1] || null;
    pbLive();
  };
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); ui.pb.guide = null; if (st.moved) { fsPush(); pbRedraw(); } else pbLive(); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
// yeni parça: bir yapı taşından, verilen noktaya (yoksa ortaya) — altındaki en yüksek parçanın üstüne oturur
function fsAddBlock(key, at) {
  const D = ui.pb.d, blk = fsBlock(key); if (!blk) return;
  if (D.parts.length >= PARTS_MAX) { toast(L(`En çok ${PARTS_MAX} parça`, `At most ${PARTS_MAX} parts`)); return; }
  const def = blk[4](D), q = cleanPart(Object.assign({ name: L(blk[2], blk[3]).toLowerCase(), color: D.color }, def));
  if (at) for (const k of ['x', 'y', 'z']) if (at[k] !== undefined) q[k] = fsRound(at[k]);
  if ((!at || at.z === undefined) && def.z === undefined) fsSitOnTop(q, D.parts); // ayak / panel zeminden, tabla kutunun üstünden başlar
  D.parts.push(q); ui.pb.sel = D.parts.length - 1; fsPush(); pbRedraw();
}
// yalnızca parçanın ALTINDA kalanlar sayılır (üstü parçanın tabanına kadar): ayak tablaya, isteka topa çıkmasın
function fsSitOnTop(p, parts, below = Infinity) {
  const b = partBounds(p); let z = 0;
  parts.forEach(q => { if (q === p) return; const c = partBounds(q); if (c.z1 <= below + 0.5 && c.x0 < b.x1 && c.x1 > b.x0 && c.y0 < b.y1 && c.y1 > b.y0) z = Math.max(z, c.z1); });
  p.z = partR(z + p.z - b.z0); // eğik parçada z ≠ en alt nokta
}
function fsDrop(view, svg, e, key) {
  const [u, v] = fsPt(svg, e), [ax, bx, sa, sb] = FS_AX[view], at = {};
  at[ax] = u * sa; at[bx] = v * sb;
  if (at.z !== undefined) { const D = ui.pb.d, blk = fsBlock(key); const h = blk ? cleanPart(blk[4](D)).h : 10; at.z = Math.max(0, at.z - h / 2); }
  fsAddBlock(key, at);
}

/* --- 3B görünüş: yörünge, parçaya tıkla = seç, sürükle = yatay taşı (Shift = yukarı / aşağı) --- */
function fs3DInit() {
  const host = document.getElementById('fs3d'); if (!host) return;
  if (typeof THREE === 'undefined' || !THREE.OrbitControls) { host.innerHTML = `<p class="muted fs-no3d">${L('3B kitaplığı yüklenemedi; 2B görünüşleri kullanın.', '3D library unavailable; use the 2D views.')}</p>`; return; }
  const r = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  r.outputEncoding = THREE.sRGBEncoding; host.appendChild(r.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, 1, 20000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 0.75); sun.position.set(300, 600, 400); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xdbeafe, 0.25); fill.position.set(-400, 200, -300); scene.add(fill);
  const ctl = new THREE.OrbitControls(cam, r.domElement); ctl.enableDamping = false; ctl.maxPolarAngle = Math.PI * 0.495;
  const unit = { box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 32), sph: new THREE.SphereGeometry(1, 24, 16) };
  const F3 = ui.pb.f3 = { r, scene, cam, ctl, unit, sun, host, mats: [], texs: [], root: null, help: null, ro: null, raf: 0 };
  const D = ui.pb.d, R = Math.max(D.w, D.d, D.h);
  cam.position.set(R * 1.25, R * 1.0 + D.h * 0.4, R * 1.6); ctl.target.set(0, D.h / 2, 0); ctl.update();
  ctl.addEventListener('change', fs3DRender);
  F3.ro = new ResizeObserver(() => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); fs3DRender(); });
  F3.ro.observe(host);
  // seç / sürükle
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), setNdc = e => { const b = r.domElement.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(ndc, cam); };
  r.domElement.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !F3.root) return;
    setNdc(e);
    const hit = ray.intersectObjects(F3.root.children, false)[0]; if (!hit) return;
    const i = F3.root.children.indexOf(hit.object); if (i < 0) return;
    if (!pbPickPart(i, e, false)) return; // Ctrl + tık = çoklu seçim (Shift 3B'de yukarı / aşağı)
    const ids = pbSelIds(), group = ids.length > 1, p = ui.pb.d.parts[i], p0 = clonePlain(p), orig = group ? ids.map(k => clonePlain(ui.pb.d.parts[k])) : null;
    ctl.enabled = false;
    const vert = e.shiftKey, n = vert ? new THREE.Vector3(cam.position.x - p.x, 0, cam.position.z - p.y).normalize() : new THREE.Vector3(0, 1, 0);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, hit.point), start = hit.point.clone(), tmp = new THREE.Vector3();
    let moved = false;
    const mv = ev => {
      setNdc(ev); if (!ray.ray.intersectPlane(plane, tmp)) return;
      const guides = [], tol = Math.max(ui.pb.d.w, ui.pb.d.d) * 0.02 + 1;
      if (group) {
        ids.forEach((k, j) => Object.assign(ui.pb.d.parts[k], clonePlain(orig[j])));
        const bb = pbSelBounds(ids), gb = { type: 'box', x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2, z: bb.z0, w: Math.max(0.1, bb.x1 - bb.x0), d: Math.max(0.1, bb.y1 - bb.y0), h: Math.max(0.1, bb.z1 - bb.z0) }, skip = new Set(ids);
        const x0 = gb.x, y0 = gb.y, z0 = gb.z;
        if (vert) fsMoveAxis(gb, 'z', z0 + tmp.y - start.y, tol, skip, guides);
        else { fsMoveAxis(gb, 'x', x0 + tmp.x - start.x, tol, skip, guides); fsMoveAxis(gb, 'y', y0 + tmp.z - start.z, tol, skip, guides); }
        ids.forEach((k, j) => { const q = ui.pb.d.parts[k], o0 = orig[j]; q.x = partR(o0.x + gb.x - x0); q.y = partR(o0.y + gb.y - y0); q.z = partR(o0.z + gb.z - z0); });
      } else {
        const q = ui.pb.d.parts[i]; if (!q) return;
        Object.assign(q, clonePlain(p0));
        if (vert) fsMoveAxis(q, 'z', p0.z + tmp.y - start.y, tol, i, guides);
        else { fsMoveAxis(q, 'x', p0.x + tmp.x - start.x, tol, i, guides); fsMoveAxis(q, 'y', p0.y + tmp.z - start.z, tol, i, guides); }
      }
      moved = true; ui.pb.guide = guides[guides.length - 1] || null; pbLive();
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); ctl.enabled = true; ui.pb.guide = null; if (moved) fsPush(); pbRedraw(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });
  fs3DBuild();
}
function fs3DBuild() {
  const F3 = ui.pb && ui.pb.f3; if (!F3) return;
  const { scene, unit } = F3;
  if (F3.holder) { scene.remove(F3.holder); F3.holder.traverse(o => { if (o.geometry && !Object.values(unit).includes(o.geometry)) o.geometry.dispose(); }); }
  for (const m of F3.mats) m.dispose(); F3.mats = [];
  for (const t of F3.texs || []) t.dispose(); F3.texs = []; // yüzey dokuları (#93)
  if (F3.help) { scene.remove(F3.help); F3.help.geometry.dispose(); F3.help.material.dispose(); F3.help = null; }
  const D = ui.pb.d, lt = isLight(), cache = {};
  scene.background = new THREE.Color(lt ? 0xf3f1ec : 0x111821);
  const mat = (c, op) => { const k = c + '|' + (op || ''); if (!cache[k]) { cache[k] = new THREE.MeshLambertMaterial({ color: c, ...(op ? { transparent: true, opacity: op } : {}), side: THREE.DoubleSide }); F3.mats.push(cache[k]); } return cache[k]; };
  // parça malzemeleri: plandaki 3B ile aynı (#93: ahşap, kumaş, taş … ve proje dokuları), dokular F3.texs'te bırakılır
  const sctx = { cache, texs: F3.texs, stex: {}, geo: {}, det: 1, made: F3.mats };
  const pmat = (c, kind) => partMat(c, kind, mat, sctx), pgeo = (type, ex, ey, ez, kind) => surfGeo(type, ex, ey, ez, sf(kind, 0), sctx);
  const holder = new THREE.Group(); F3.holder = holder; scene.add(holder);
  // zemin + 10 cm ızgara + öğe kutusu
  const R = Math.max(D.w, D.d) * 1.6 + 40, gm = mat(lt ? '#e7e2d8' : '#1a2330');
  const ground = new THREE.Mesh(unit.box, gm); ground.scale.set(R * 2, 0.5, R * 2); ground.position.y = -0.26; holder.add(ground);
  const grid = new THREE.GridHelper(R * 2, Math.round(R * 2 / 10), lt ? 0xcfc8ba : 0x243244, lt ? 0xdcd6ca : 0x1b2635); grid.position.y = 0.02; holder.add(grid);
  F3.mats.push(grid.material);
  const bg0 = new THREE.BoxGeometry(D.w, D.h, D.d), boxE = new THREE.LineSegments(new THREE.EdgesGeometry(bg0), new THREE.LineBasicMaterial({ color: lt ? 0x94a3b8 : 0x475569 })); bg0.dispose();
  boxE.position.y = D.h / 2; holder.add(boxE); F3.mats.push(boxE.material);
  const g = new THREE.Group(); holder.add(g);
  if (D.parts.length) parts3D(g, { w: D.w, d: D.d, h: D.h, color: D.color, parts: D.parts, pbase: { w: D.w, d: D.d, h: D.h } }, { pmat, pgeo, unit });
  F3.root = g.children[0] || null;
  const meshes = pbSelIds().map(i => F3.root && F3.root.children[i]).filter(Boolean);
  if (meshes.length) {
    const box = new THREE.Box3();
    for (const m of meshes) box.expandByObject(m);
    F3.help = new THREE.Box3Helper(box, pal().accent);
    scene.add(F3.help);
  }
  fs3DRender();
}
function fs3DRender() { const F3 = ui.pb && ui.pb.f3; if (F3 && F3.r.domElement.width) F3.r.render(F3.scene, F3.cam); }
function fs3DDispose() {
  const F3 = ui.pb && ui.pb.f3; if (!F3) return;
  F3.ro && F3.ro.disconnect(); F3.ctl.dispose();
  if (F3.holder) F3.holder.traverse(o => { if (o.geometry && !Object.values(F3.unit).includes(o.geometry)) o.geometry.dispose(); });
  for (const m of F3.mats) m.dispose(); for (const t of F3.texs || []) t.dispose(); for (const gg of Object.values(F3.unit)) gg.dispose();
  if (F3.help) { F3.help.geometry.dispose(); F3.help.material.dispose(); }
  F3.r.dispose(); ui.pb.f3 = null;
}

/* --- yerleşim, yeniden çizim, olaylar --- */
function openStudio() {
  document.getElementById('fstudio')?.remove();
  ui.modal = 'parts'; document.body.classList.add('fs-open');
  const D = ui.pb.d, isNew = !ui.pb.id;
  const tplOpts = Object.entries(FURN_TEMPLATES).map(([k, t]) => `<option value="${k}">${t.icon} ${L(t.tr, t.en)}</option>`).join('');
  const blocks = FS_BLOCKS.map(([k, ic, tr, en]) => `<button type="button" class="fs-blk" draggable="true" data-blk="${k}" title="${L('Sürükleyip bir görünüşe bırakın ya da tıklayın', 'Drag onto a view, or click')}"><span>${ic}</span>${L(tr, en)}</button>`).join('');
  const bf = (lbl, k) => `<label class="f"><span>${lbl}</span><input type="number" data-pbox="${k}" value="${partR(D[k])}" min="1" step="1"></label>`;
  const view = (v, cap) => `<div class="fs-v" data-view="${v}"><div class="fs-cap">${cap}</div><svg id="fsv-${v}" preserveAspectRatio="xMidYMid meet"></svg></div>`;
  const root = document.createElement('div'); root.id = 'fstudio'; root.className = 'fs';
  root.innerHTML = `<header class="fs-top">
      <b class="fs-title">🧩 ${L('Mobilya stüdyosu', 'Furniture studio')}</b>
      <input id="fsName" maxlength="60" value="${esc(ui.pb.name)}" placeholder="${L('Mobilya adı', 'Furniture name')}">
      <button type="button" class="btn sm" data-fs="undo" title="${L('Geri al (Ctrl+Z)', 'Undo (Ctrl+Z)')}">↶</button><button type="button" class="btn sm" data-fs="redo" title="${L('Yinele (Ctrl+Y)', 'Redo (Ctrl+Y)')}">↷</button>
      <select id="fsTpl" title="${L('Hazır bir mobilyadan başla', 'Start from a ready-made piece')}"><option value="">📐 ${L('Şablondan başla…', 'Start from a template…')}</option><option value="__empty">▢ ${L('Boş', 'Empty')}</option>${tplOpts}</select>
      <label class="chk-pill"><input type="checkbox" id="fsSnap"${ui.pb.snap ? ' checked' : ''}> ${L('Yakala', 'Snap')}</label>
      <span class="spacer"></span>
      <button type="button" class="btn sm" data-fs="cancel">${L('İptal', 'Cancel')}</button>
      <button type="button" class="btn sm" data-fs="publish" title="${L('Uygular, ⬡ Kütüphanem’e ekler ve topluluk mağazasında paylaşır', 'Applies, adds it to ⬡ My Library and shares it in the community store')}">🌐 ${L('Yayınla', 'Publish')}</button>
      <button type="button" class="btn sm" data-fs="savelib" title="${L('Uygular ve ⬡ Kütüphanem’e ekler', 'Applies and adds it to ⬡ My Library')}">💾 ${L('Kütüphaneye kaydet', 'Save to library')}</button>
      <button type="button" class="btn sm primary" data-fs="apply">✓ ${isNew ? L('Plana yerleştir', 'Place in plan') : L('Uygula', 'Apply')}</button>
    </header>
    <aside class="fs-pal"><h4>${L('Yapı taşları', 'Building blocks')}</h4>${blocks}
      <p class="muted fs-tip">${L('Sürükle: parçayı taşı. Mavi noktalar: boyut / döndür. Kenarlar yakındaki parçalara yapışır. Ctrl / Shift + tık: çoklu seçim, Ctrl+G: grupla, Ctrl+Shift+G: çöz, Alt + tık: gruptaki tek parça. Ok tuşları: 1 cm (Shift 10). Del: sil. Ctrl+D: çoğalt.', 'Drag a part to move it. Blue dots resize / rotate. Edges stick to nearby parts. Ctrl / Shift + click: multi-select, Ctrl+G: group, Ctrl+Shift+G: ungroup, Alt + click: one part in a group. Arrow keys: 1 cm (Shift 10). Del: delete. Ctrl+D: duplicate.')}</p></aside>
    <main class="fs-views">
      <div class="fs-v fs-3dv" data-view="3d"><div class="fs-cap">3B · ${L('döndür: boşluğu sürükle · parçayı sürükle: taşı (Shift: yukarı)', 'orbit: drag empty space · drag a part to move it (Shift: up / down)')}</div><div id="fs3d"></div></div>
      ${view('top', L('Üstten', 'Top'))}${view('front', L('Önden', 'Front'))}${view('side', L('Yandan (ön ◀ ▶ arka)', 'Side (front ◀ ▶ back)'))}
    </main>
    <aside class="fs-side">
      <h4>📦 ${L('Öğe kutusu (cm)', 'Item box (cm)')}</h4>
      ${bf(L('Genişlik', 'Width'), 'w')}${bf(L('Derinlik', 'Depth'), 'd')}${bf(L('Yükseklik', 'Height'), 'h')}
      <div class="row"><button type="button" class="btn sm" data-pbact="fit" title="${L('Kutuyu tüm parçaları alacak kadar büyütür / küçültür', 'Grows or shrinks the box to hold every part')}">📦 ${L('Kutuyu parçalara uydur', 'Fit box to parts')}</button></div>
      <div id="pbMsg"></div>
      <h4>🧩 ${L('Parçalar', 'Parts')}</h4><div id="pbList" class="pb-list"></div>
      <div id="pbFields"></div>
    </aside>`;
  document.body.appendChild(root);
  fsWire(root);
  fs3DInit();
  pbRedraw();
  requestAnimationFrame(() => { if (ui.modal === 'parts') fsDrawViews(); }); // ilk düzenden sonra tutamaç boyları doğru olsun
}
function fsSyncTop() {
  const P2 = ui.pb, u = document.querySelector('#fstudio [data-fs="undo"]'), r = document.querySelector('#fstudio [data-fs="redo"]');
  if (u) u.disabled = P2.hi <= 0; if (r) r.disabled = P2.hi >= P2.hist.length - 1;
}
const pbLive = () => { if (ui.modal !== 'parts') return; fsDrawViews(); $('#pbList').innerHTML = pbList(); $('#pbMsg').innerHTML = pbMsgs(); fs3DBuild(); };
const pbRedraw = () => {
  if (ui.modal !== 'parts') return; pbLive(); $('#pbFields').innerHTML = pbFields(); fsSyncTop();
  for (const k of ['w', 'd', 'h']) { const el = document.querySelector(`#fstudio [data-pbox="${k}"]`); if (el && document.activeElement !== el) el.value = partR(ui.pb.d[k]); }
};
function fsClose() {
  fs3DDispose(); document.getElementById('fstudio')?.remove(); document.body.classList.remove('fs-open');
}
async function fsCancel() {
  if (fsDirty() && (await askConfirm(L('Uygulanmamış değişiklikler silinsin mi?', 'Discard the changes you have not applied?'), { ok: L('Değişiklikleri at', 'Discard'), danger: true })) !== true) return;
  closeModal();
}
// taslağı plana yazar: var olan öğe güncellenir, yeni mobilya görünümün ortasına yerleşir; toLib = kütüphaneye de ekle
function pbApply(toLib) {
  const D = ui.pb.d, name = (ui.pb.name || '').trim().slice(0, 60);
  if (pbIssues().some(x => x.err)) { toast(L('Önce ⚠ işaretli sorunları düzeltin (ya da 📦 Kutuyu parçalara uydur)', 'Fix the ⚠ problems first (or 📦 Fit box to parts)')); return; }
  let o;
  if (ui.pb.id) {
    const f = find(ui.pb.id); if (!f) { closeModal(); return; }
    o = f.o; const old = Array.isArray(o.parts) && o.parts.length && o.pbase ? o.pbase : { w: o.w, d: o.d, h: o.h };
    for (const k of ['w', 'd', 'h']) o[k] = partR(D[k] * (+o[k] > 0 && +old[k] > 0 ? o[k] / old[k] : 1)); // öğe büyütülmüşse aynı ölçek kalır
    if (name && name !== ui.pb.name0) { if (o.label) o.label = name; else o.name = name; }
    const of = ui.pb.off; // katalog modeli kutusu ortalandıysa öğe de o kadar kayar: plandaki yeri değişmez
    if (of) {
      const r = (+o.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
      o.x = partR(o.x + of.x * c - of.y * s); o.y = partR(o.y + of.x * s + of.y * c);
      if (of.z) { const e = partR(furnElev(o) + of.z); if (e) o.elev = e; else delete o.elev; }
    }
  } else {
    if (!D.parts.length) { toast(L('Önce birkaç parça ekleyin', 'Add a few parts first')); return; }
    const c = view2DCenter();
    o = { id: uid(), type: 'custom', name: name || L('Mobilya', 'Furniture'), icon: '🧩', k: 'rect', w: D.w, d: D.d, h: D.h, color: D.color, x: Math.round(c.x), y: Math.round(c.y), rot: 0, label: '' };
    F().furn.push(o);
  }
  if (D.parts.length) { o.parts = D.parts.map(cleanPart); o.pbase = { w: D.w, d: D.d, h: D.h }; o.partsV = PARTS_V; }
  else { delete o.parts; delete o.pbase; delete o.partsV; }
  const isNew = !ui.pb.id;
  if (toLib || isNew) { P.lib.presets = P.lib.presets || []; P.lib.presets.push(presetFromObj('furn', o, name || o.name)); }
  closeModal(); sel = [o.id]; commit(); refresh(); buildLib(); if (ui.view3d && T3) schedBuild3D();
  toast(isNew ? L('Plana yerleştirildi ve ⬡ Kütüphanem’e eklendi', 'Placed in the plan and added to ⬡ My Library')
    : toLib ? L('Uygulandı ve ⬡ Kütüphanem’e eklendi', 'Applied and added to ⬡ My Library') : L('Parçalar uygulandı (Ctrl+Z geri alır)', 'Parts applied (Ctrl+Z undoes)'));
  return o;
}
function fsAct(act) {
  const D = ui.pb.d, ids = pbSelIds(), p = D.parts[ui.pb.sel], group = ids.length > 1;
  if (act === 'paint') { pbPaint(!ui.pb.paint); return; }
  if (act === 'paintoff') { pbPaint(false); return; }
  if (act === 'texadd') { pbTexAdd(); return; }
  if (act === 'fit') {
    let w = 1, d = 1, h = 1;
    for (const q of D.parts) { const b = partBounds(q); w = Math.max(w, 2 * Math.abs(b.x0), 2 * Math.abs(b.x1)); d = Math.max(d, 2 * Math.abs(b.y0), 2 * Math.abs(b.y1)); h = Math.max(h, b.z1); }
    Object.assign(D, { w: Math.ceil(w), d: Math.ceil(d), h: Math.ceil(h) }); fsPush(); pbRedraw(); return;
  }
  if (act === 'group') { pbGroup(); return; }
  if (act === 'ungroup') { pbUngroup(); return; }
  if (!ids.length || !p) return;
  if (act === 'dup' || act === 'mirror') {
    if (D.parts.length + (group ? ids.length : 1) > PARTS_MAX) { toast(L(`En çok ${PARTS_MAX} parça`, `At most ${PARTS_MAX} parts`)); return; }
    if (group) { // grubun kopyası yeni bir grup olur (aynı gid'i paylaşır)
      const used = new Set(D.parts.map(q => q.gid).filter(Boolean)); let g; do { g = 'g' + uid(); } while (used.has(g));
      const off = Math.min(10, Math.max(...ids.map(i => D.parts[i].w)));
      const copies = ids.map(i => {
        const q = clonePlain(D.parts[i]);
        if (act === 'mirror') { q.x = partR(-q.x); if (q.rot) q.rot = partR((360 - q.rot) % 360); if (q.ry) q.ry = partR((360 - q.ry) % 360); if (q.pts) q.pts = q.pts.map(t => ({ x: -t.x, y: t.y })).reverse(); }
        else q.x = partR(q.x + off);
        q.gid = g; return q;
      });
      D.parts.push(...copies); ui.pb.sel = D.parts.length - copies.length; ui.pb.gsel = g; ui.pb.multi = [];
    } else {
      const q = clonePlain(p);
      if (act === 'mirror') { q.x = partR(-p.x); if (q.rot) q.rot = partR((360 - q.rot) % 360); if (q.ry) q.ry = partR((360 - q.ry) % 360); if (q.pts) q.pts = q.pts.map(t => ({ x: -t.x, y: t.y })).reverse(); if (Math.abs(q.x - p.x) < 0.5) q.y = partR(-p.y); }
      else q.x = partR(q.x + Math.min(10, p.w));
      delete q.gid; // tek parça kopyası eski gruba sessizce katılmasın
      D.parts.splice(ui.pb.sel + 1, 0, q); ui.pb.sel++;
    }
    pbPruneGroups(); fsPush(); pbRedraw(); return;
  }
  if (act === 'del') {
    if (group) {
      const del = new Set(ids); D.parts = D.parts.filter((_, i) => !del.has(i));
      ui.pb.sel = Math.min(ui.pb.sel, D.parts.length - 1); ui.pb.gsel = null; ui.pb.multi = [];
    } else { D.parts.splice(ui.pb.sel, 1); ui.pb.sel = Math.min(ui.pb.sel, D.parts.length - 1); }
    pbPruneGroups(); fsPush(); pbRedraw(); return;
  }
  if (group) {
    const bb = pbSelBounds(ids);
    if (act === 'floor') { const dz = -bb.z0; ids.forEach(i => { D.parts[i].z = partR(D.parts[i].z + dz); }); }
    else if (act === 'cx') { const dx = -(bb.x0 + bb.x1) / 2; ids.forEach(i => { D.parts[i].x = partR(D.parts[i].x + dx); }); }
    else if (act === 'ontop') {
      const below = bb.z0, skip = new Set(ids); let z = 0;
      D.parts.forEach((q, i) => { if (skip.has(i)) return; const c = partBounds(q); if (c.z1 <= below + 0.5 && c.x0 < bb.x1 && c.x1 > bb.x0 && c.y0 < bb.y1 && c.y1 > bb.y0) z = Math.max(z, c.z1); });
      const dz = z - bb.z0; ids.forEach(i => { D.parts[i].z = partR(D.parts[i].z + dz); });
    }
  } else {
    if (act === 'floor') p.z = partR(p.z - partBounds(p).z0); // eğik parçanın en alt noktası yere değsin
    else if (act === 'rx90' || act === 'ry90') { const k = act.slice(0, 2), z0 = partBounds(p).z0, a = ((p[k] || 0) + 90) % 360; if (a) p[k] = a; else delete p[k]; p.z = partR(Math.max(0, p.z + z0 - partBounds(p).z0)); } // alt nokta yerinde kalır
    else if (act === 'upright') { const z0 = partBounds(p).z0; delete p.rx; delete p.ry; p.z = partR(Math.max(0, z0)); }
    else if (act === 'cx') p.x = 0;
    else if (act === 'ontop') fsSitOnTop(p, D.parts, partBounds(p).z0);
  }
  fsPush(); pbRedraw();
}
function fsWire(root) {
  root.addEventListener('input', e => {
    const t = e.target, D = ui.pb.d;
    if (t.id === 'fsName') { ui.pb.name = t.value; return; }
    if (t.dataset.pbox) { const v = +t.value; if (t.value !== '' && v > 0) { D[t.dataset.pbox] = partR(v); pbLive(); } return; }
    if (t.dataset.pfall === 'color') { pbSetLook(pbSelIds(), { color: t.value }); pbLive(); return; }
    const k = t.dataset.pf, p = D.parts[ui.pb.sel]; if (!k || !p || t.tagName === 'SELECT') return;
    if (k === 'name') { if (t.value.trim()) p.name = t.value.slice(0, 40); else delete p.name; }
    else if (k === 'color') p.color = t.value;
    else if (k === 'lcol') p.lcol = t.value; // ışık parçasının özel rengi
    else {
      const v = +t.value; if (t.value === '' || !Number.isFinite(v)) return;
      if ((k === 'w' || k === 'd' || k === 'h') && !(v > 0)) return;
      if (p.type === 'extrude' && Array.isArray(p.pts) && (k === 'w' || k === 'd')) {
        const ax = k === 'w' ? 'x' : 'y';
        const vs = p.pts.map(q => q[ax]), lo = Math.min(...vs), hi = Math.max(...vs), cur = hi - lo, mid = (lo + hi) / 2;
        if (cur > 1e-4) {
          const sc = v / cur;
          p.pts = p.pts.map(q => Object.assign({}, q, { [ax]: partR(mid + (q[ax] - mid) * sc) }));
        }
        p[k] = partR(v);
      } else if (k === 'rot' || k === 'rx' || k === 'ry') { const a = partR(((v % 360) + 360) % 360); if (a && a !== 360) p[k] = a; else delete p[k]; } else p[k] = v;
    }
    pbLive();
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'fsSnap') { ui.pb.snap = t.checked; return; }
    if (t.id === 'fsTpl') {
      const k = t.value; t.value = ''; if (!k) return;
      const use = () => {
        if (!ui.pb) return;
        const tp = FURN_TEMPLATES[k];
        ui.pb.d = tp ? { w: tp.w, d: tp.d, h: tp.h, color: tp.color, parts: tp.parts(tp.w, tp.d, tp.h).map(cleanPart) } : { w: ui.pb.d.w, d: ui.pb.d.d, h: ui.pb.d.h, color: ui.pb.d.color, parts: [] };
        if (tp && !ui.pb.id && (!ui.pb.name || ui.pb.name === ui.pb.name0)) { ui.pb.name = ui.pb.name0 = L(tp.tr, tp.en); const n = root.querySelector('#fsName'); if (n) n.value = ui.pb.name; }
        ui.pb.sel = ui.pb.d.parts.length ? 0 : -1; fsPush(); pbRedraw();
      };
      if (!ui.pb.d.parts.length) { use(); return; }
      askConfirm(L('Şablon, şu anki parçaların yerini alsın mı? (Geri al ile dönebilirsiniz)', 'Replace the current parts with this template? (Undo brings them back)'), { ok: L('Değiştir', 'Replace') }).then(ok => { if (ok === true) use(); });
      return;
    }
    const D = ui.pb.d, p = D.parts[ui.pb.sel];
    if (t.dataset.pfall) {
      if (t.dataset.pfall === 'mat' && t.value) pbSetLook(pbSelIds(), { mat: t.value });
      else if (t.dataset.pfall === 'color') pbSetLook(pbSelIds(), { color: t.value });
      fsPush(); pbRedraw(); return;
    }
    if (t.tagName === 'SELECT' && t.dataset.pf && p) {
      const k = t.dataset.pf, v = t.value;
      if (k === 'type') { p.type = v; if (v !== 'cyl') delete p.axis; if (v !== 'extrude') delete p.pts; }
      else if (k === 'axis') { if (v === 'z') delete p.axis; else p.axis = v; }
      else if (k === 'mat') { if (v === 'matte') delete p.mat; else p.mat = v; }
      else if (k === 'light') { if (!PART_LIGHTS.includes(v)) for (const x of ['light', 'lm', 'lk', 'lcol', 'beam']) delete p[x]; else { p.light = v; if (v !== 'spot') delete p.beam; } }
      else if (k === 'lk') { delete p.lcol; if (+v === LIGHT_K_DEF) delete p.lk; else p.lk = +v; }
      fsPush(); pbRedraw(); return;
    }
    if (t.dataset.pf || t.dataset.pbox) { fsPush(); pbRedraw(); } // sayı / renk / ad alanı bitti → tek geçmiş adımı
  });
  root.addEventListener('click', e => {
    const fsb = e.target.closest('[data-fs]');
    if (fsb) { const a = fsb.dataset.fs; if (a === 'undo') fsUndo(-1); else if (a === 'redo') fsUndo(1); else if (a === 'cancel') fsCancel(); else if (a === 'apply') pbApply(false); else if (a === 'savelib') pbApply(true); else if (a === 'publish') { const o = pbApply(true); if (o) storePublishModal(o); } return; }
    const blk = e.target.closest('[data-blk]'); if (blk) { fsAddBlock(blk.dataset.blk); return; }
    const grp = e.target.closest('#pbList [data-pbgrp]');
    if (grp) { const g = grp.dataset.pbgrp, i = ui.pb.d.parts.findIndex(p => p.gid === g); ui.pb.gsel = g; ui.pb.sel = i; ui.pb.multi = []; pbRedraw(); return; }
    const pick = e.target.closest('#pbList [data-pbsel], #pbMsg [data-pbsel]'); if (pick) { pbPickPart(+pick.dataset.pbsel, e); return; }
    const a = e.target.closest('[data-pbact]'); if (a) fsAct(a.dataset.pbact);
  });
  root.addEventListener('dragstart', e => { const b = e.target.closest('[data-blk]'); if (b) { e.dataTransfer.setData('text/plain', 'fsblk:' + b.dataset.blk); e.dataTransfer.effectAllowed = 'copy'; } });
  for (const v of FS_VIEWS) {
    const svg = root.querySelector('#fsv-' + v), box = svg.parentElement;
    svg.addEventListener('pointerdown', e => { if (e.button === 0) fsStartDrag(e, svg, v); });
    box.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; box.classList.add('drop'); });
    box.addEventListener('dragleave', () => box.classList.remove('drop'));
    box.addEventListener('drop', e => { e.preventDefault(); box.classList.remove('drop'); const s = e.dataTransfer.getData('text/plain'); if (s.startsWith('fsblk:')) fsDrop(v, svg, e, s.slice(6)); });
  }
  const b3 = root.querySelector('.fs-3dv');
  b3.addEventListener('dragover', e => { e.preventDefault(); b3.classList.add('drop'); });
  b3.addEventListener('dragleave', () => b3.classList.remove('drop'));
  b3.addEventListener('drop', e => { e.preventDefault(); b3.classList.remove('drop'); const s = e.dataTransfer.getData('text/plain'); if (s.startsWith('fsblk:')) fsAddBlock(s.slice(6)); });
}
// stüdyo açıkken klavye (yazı alanı dışında): Esc, Delete, Ctrl+Z / Y, Ctrl+G / Shift+G, Ctrl+D, oklar, PageUp / PageDown
function fsKey(e) {
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === 'Escape') { if (ui.pb.paint) pbPaint(false); else fsCancel(); return; }
  if (ctrl && k === 'z') { e.preventDefault(); fsUndo(e.shiftKey ? 1 : -1); return; }
  if (ctrl && k === 'y') { e.preventDefault(); fsUndo(1); return; }
  if (ctrl && k === 'g') { e.preventDefault(); if (e.shiftKey) pbUngroup(); else pbGroup(); return; }
  if (ctrl && k === 'd') { e.preventDefault(); fsAct('dup'); return; }
  if (!pbSelIds().length) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); fsAct('del'); return; }
  const st = e.shiftKey ? 10 : 1, mv = { ArrowLeft: ['x', -st], ArrowRight: ['x', st], ArrowUp: ['y', -st], ArrowDown: ['y', st], PageUp: ['z', st], PageDown: ['z', -st] }[e.key];
  if (mv) { e.preventDefault(); pbNudge(mv[0], mv[1]); }
}
/** The top-bar PNG button is context-aware, so say what it will do. */
function syncExportTitles() {
  const b = $('#bPng');
  if (b) {
    b.title = ui.view3d
      ? L('3B render al (yüksek kalite) — Shift: hızlı görünüm', 'Render the 3D view (high quality) — Shift: quick capture')
      : ui.viewElev
        ? L('Görünüş / kesiti PNG olarak kaydet', 'Save the elevation / section as a PNG')
        : L('2B planı PNG olarak kaydet', 'Save the 2D plan as a PNG');
  }
  const s = $('#b3dShot');
  if (s) s.title = L('🎬 Render al (PNG) — Shift: hızlı görünüm', '🎬 Render (PNG) — Shift: quick capture');
}

