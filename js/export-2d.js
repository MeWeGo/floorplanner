'use strict';

/* ---------- Şablonlar ---------- */
function tplCtx() {
  const f = F();
  return {
    W: (x1, y1, x2, y2) => { const w = mkWall({ x: x1, y: y1 }, { x: x2, y: y2 }); f.walls.push(w); return w; },
    rect: addRectWalls,
    op: (w, d, id, extra) => { const o = mkOp(OPDEF[id], w, d); Object.assign(o, extra || {}); f.ops.push(o); },
    fu: (id, x, y, rot = 0, label) => { const o = mkFurn(BYID[id], x, y, rot); if (label) o.label = label; f.furn.push(o); },
    room: (x, y, name, color, fl) => { const r = autoRoomAt({ x, y }, true); if (r) { r.name = name; if (color) r.color = color; r.floor = fl || 'none'; } },
  };
}
const TEMPLATES = [
  { name: 'Boş proje', en: 'Blank project', desc: 'Sıfırdan başla', descEn: 'Start from scratch', build() { } },
  {
    name: 'Stüdyo 1+0 (≈ 33 m²)', en: 'Studio 1+0 (≈ 33 m²)', desc: '7 × 5 m, banyo, mutfak köşesi', descEn: '7 × 5 m, bathroom, kitchenette', build() {
      const c = tplCtx(), [top, , bottom, left] = c.rect(0, 0, 700, 500);
      const wb = c.W(480, 200, 700, 200); c.W(480, 0, 480, 200);
      c.op(top, 200, 'window'); c.op(top, 590, 'wsmall'); c.op(bottom, 150, 'door'); c.op(left, 250, 'window'); c.op(wb, 60, 'door', { w: 80 });
      c.fu('bed2', 150, 110); c.fu('night', 40, 32); c.fu('night', 260, 32); c.fu('dresser', 33, 310, 270);
      c.fu('tv', 300, 470, 180); c.fu('sofa3', 300, 330); c.fu('coffee', 300, 400); c.fu('table4', 545, 318);
      c.fu('sinkK', 660, 270, 90); c.fu('stove', 660, 360, 90); c.fu('fridge', 655, 425, 90);
      c.fu('wc', 520, 45); c.fu('basin', 600, 33); c.fu('shower', 645, 145);
      c.room(240, 250, L('Yaşam & Yatak', 'Living & Bed'), '#bfdbfe', 'wood'); c.room(590, 100, L('Banyo', 'Bathroom'), '#a5f3fc', 'tile');
    }
  },
  {
    name: 'Daire 2+1 (≈ 80 m²)', en: 'Apartment 2+1 (≈ 80 m²)', desc: '10 × 8 m, 2 yatak odası, salon, banyo', descEn: '10 × 8 m, 2 bedrooms, living room, bathroom', build() {
      const c = tplCtx(), [top, , bottom, left] = c.rect(0, 0, 1000, 800);
      const mid = c.W(0, 350, 1000, 350); c.W(380, 0, 380, 350); c.W(700, 0, 700, 350);
      c.op(top, 190, 'window'); c.op(top, 540, 'window'); c.op(top, 850, 'wsmall'); c.op(left, 150, 'window2'); c.op(bottom, 550, 'window2'); c.op(bottom, 150, 'door');
      c.op(mid, 190, 'door', { side: -1 }); c.op(mid, 540, 'door', { side: -1 }); c.op(mid, 850, 'door', { side: -1, w: 80 });
      c.fu('bed2', 190, 110); c.fu('night', 85, 32); c.fu('night', 295, 32); c.fu('wardrobe', 40, 230, 270);
      c.fu('bed1', 440, 110); c.fu('desk', 610, 45); c.fu('ochair', 610, 110); c.fu('dresser', 668, 250, 90);
      c.fu('tub', 800, 50); c.fu('wc', 940, 45); c.fu('basin', 968, 150, 90); c.fu('shower', 940, 290);
      c.fu('tv', 30, 530, 270); c.fu('sofa3', 230, 530, 90); c.fu('coffee', 140, 530, 90); c.fu('plant', 60, 760);
      c.fu('fridge', 955, 395, 90); c.fu('counter', 960, 490, 90); c.fu('stove', 960, 580, 90); c.fu('sinkK', 960, 670, 90);
      c.fu('table6', 650, 520); [[600, 445], [700, 445], [600, 595], [700, 595]].forEach(p => c.fu('chair', p[0], p[1]));
      c.room(190, 175, L('Yatak Odası 1', 'Bedroom 1'), '#fde68a', 'wood'); c.room(540, 175, L('Yatak Odası 2', 'Bedroom 2'), '#fbcfe8', 'wood'); c.room(850, 175, L('Banyo', 'Bathroom'), '#a5f3fc', 'tile'); c.room(500, 575, L('Salon & Mutfak', 'Living & Kitchen'), '#bbf7d0', 'wood');
    }
  },
  {
    name: 'Ofis (≈ 60 m²)', en: 'Office (≈ 60 m²)', desc: 'Açık ofis + toplantı odası', descEn: 'Open office + meeting room', build() {
      const c = tplCtx(), [top, right, bottom, left] = c.rect(0, 0, 900, 700);
      const m1 = c.W(600, 0, 600, 390), m2 = c.W(600, 390, 900, 390);
      c.op(top, 150, 'window2'); c.op(top, 450, 'window2'); c.op(top, 750, 'window'); c.op(left, 350, 'window2'); c.op(bottom, 250, 'double'); c.op(m2, 150, 'door');
      for (let i = 0; i < 3; i++) { c.fu('desk', 120 + i * 190, 60); c.fu('ochair', 120 + i * 190, 130); c.fu('desk', 120 + i * 190, 340, 180); c.fu('ochair', 120 + i * 190, 270, 180); }
      c.fu('meet', 750, 165, 90); c.fu('shelf', 880, 150, 90); c.fu('printer', 500, 650); c.fu('plant', 40, 650);
      c.room(300, 300, L('Açık Ofis', 'Open Office'), '#bfdbfe', 'carpet'); c.room(750, 150, L('Toplantı', 'Meeting Room'), '#fde68a', 'carpet'); c.room(750, 550, L('Dinlenme', 'Lounge'), '#bbf7d0', 'wood');
    }
  },
];
function buildTemplate(i) { const f = F(); TEMPLATES[i].build(); }
function thumbSvg(i) {
  const sv = P, sf = fi, z = view.z, sd = ui.dims; P = newProject(); fi = 0; ui.dims = false; view.z = 0.5;
  try { TEMPLATES[i].build(); const b = contentBounds(); const LS = layerStrings(F(), false); const bb = b || { x0: 0, y0: 0, x1: 1000, y1: 700 };
    return `<svg viewBox="${bb.x0 - 30} ${bb.y0 - 30} ${bb.x1 - bb.x0 + 60} ${bb.y1 - bb.y0 + 60}"><defs>${defsSvg()}</defs>${LS.rooms}${LS.walls}${LS.ops}${LS.furn}${LS.roomLabels}</svg>`;
  } finally { P = sv; fi = sf; view.z = z; ui.dims = sd; }
}
function templatesModal() {
  openModal(`<h2>${L('Yeni proje – şablon seç', 'New project – choose a template')} <button class="btn sm" data-close>✕</button></h2><div class="cards">${TEMPLATES.map((t, i) => `<div class="card" data-tpl="${i}">${i ? thumbSvg(i) : `<svg viewBox="0 0 10 5"><text x="5" y="3" text-anchor="middle" font-size="1.5" fill="currentColor">＋</text></svg>`}<b>${isEN() ? t.en : t.name}</b><span class="muted">${isEN() ? t.descEn : t.desc}</span></div>`).join('')}</div><div id="myTpl"></div>`, 'templates');
  $('#myTpl').onclick = e => myTplClick(e).catch(er => toast(L('Şablon işlenemedi: ', 'Template action failed: ') + er.message)); myTplPaint();
  $('#modal').querySelectorAll('[data-tpl]').forEach(c => c.onclick = () => {
    const i = +c.dataset.tpl, t = TEMPLATES[i]; const np = newProject(); np.name = i ? (isEN() ? t.en : t.name).replace(/ \(.*/, '') : L('Yeni Proje', 'New Project');
    newTabSlot(); P = np; fi = 0; t.build(); loadProject(P); closeModal();
    if (!tourSeen()) setTimeout(() => startTour(), 400); // #197: yeni tarayıcıda ilk şablondan sonra tur
  });
}

/* ---------- Kendi şablonların ----------
   Açık proje adıyla şablon olarak saklanır (IndexedDB 'state' / 'templates': [{ id, name, at, project }], bu tarayıcıda). Şablon penceresinde
   hazır şablonların altında görünür; seçilince projenin yeni kimlikli bir kopyası yeni sekmede açılır, şablonun kendisi değişmez.
   Dokular ve arka plan şablonun içinde gider (bundleTextures); yorumlar, grup ve gizli kimlikler gitmez. */
const MY_TPL_MAX = 60;
async function myTplList() { try { const a = await dbGet('state', 'templates'); return (Array.isArray(a) ? a : []).filter(t => t && t.id && t.project && Array.isArray(t.project.floors)); } catch (e) { return []; } }
const myTplPut = list => dbPut('state', list, 'templates');
function tplFromProject(proj, name, at = Date.now()) {
  const p = JSON.parse(JSON.stringify(bundleTextures(proj)));
  delete p.id; delete p.group; p.name = name;
  for (const f of p.floors) f.texts = (f.texts || []).filter(t => !t.note);
  return { id: uid(), name, at, project: p };
}
async function saveAsTemplate() {
  if (isPristine(P)) { toast(L('Önce bir şeyler çizin: boş proje şablon olmaz', 'Draw something first: an empty project cannot be a template')); return false; }
  const list = await myTplList();
  const nm = ((await askText(L('Şablon olarak kaydet', 'Save as a template'), P.name || '', { msg: L('Bu planın bir kopyası “Yeni proje” penceresinde şablon olarak durur. Aynı ad varsa yenilenir.', 'A copy of this plan is kept as a template in the “New project” window. A template with the same name is replaced.'), ok: L('Kaydet', 'Save') })) || '').trim().slice(0, 60);
  if (!nm) return false;
  const t = tplFromProject(P, nm), i = list.findIndex(x => x.name === nm);
  if (i >= 0) list[i] = t; else if (list.length >= MY_TPL_MAX) { toast(L(`En çok ${MY_TPL_MAX} şablon saklanır: önce birini silin`, `At most ${MY_TPL_MAX} templates are kept: delete one first`)); return false; } else list.unshift(t);
  try { await myTplPut(list); } catch (e) { toast(L('Şablon kaydedilemedi: ', 'Could not save the template: ') + e.message); return false; }
  toast(L(`“${nm}” şablonlarına eklendi (📄 Yeni)`, `“${nm}” added to your templates (📄 New)`));
  return true;
}
function openMyTemplate(t) {
  const p = JSON.parse(JSON.stringify(t.project)); delete p.id; p.name = t.name;
  newTabSlot(); loadProject(p); closeModal();
}
async function myTplPaint() {
  const list = await myTplList(), box = $('#myTpl'); if (!box || ui.modal !== 'templates') return;
  box.innerHTML = `<h4 style="margin:14px 0 8px">⭐ ${L('Şablonlarım', 'My templates')} <button type="button" class="btn sm" data-mytpl-save>💾 ${L('Bu projeyi şablon yap', 'Save this project as a template')}</button></h4>`
    + (list.length ? `<div class="cards">${list.map(t => `<div class="card" data-mytpl="${esc(t.id)}">${projectThumbSvg(normalizeProject(JSON.parse(JSON.stringify(t.project))))}<b>${esc(t.name)}</b><div class="row" style="margin:0"><button type="button" class="btn sm" data-mytpl-ren="${esc(t.id)}">✎ ${L('Ad', 'Rename')}</button><button type="button" class="btn sm" data-mytpl-del="${esc(t.id)}" style="color:var(--danger)">🗑 ${L('Sil', 'Delete')}</button></div></div>`).join('')}</div>`
      : `<p class="muted" style="margin:0">${L('Sık kullandığın bir planı şablon yap: yeni projeye ondan başlarsın. Yalnızca bu tarayıcıda saklanır.', 'Turn a plan you reuse into a template and start new projects from it. Kept in this browser only.')}</p>`);
}
async function myTplClick(e) {
  const g = a => { const b = e.target.closest(`[data-mytpl${a}]`); return b && b.getAttribute('data-mytpl' + a); };
  if (e.target.closest('[data-mytpl-save]')) { if (await saveAsTemplate()) myTplPaint(); return; }
  const id = g('-ren') || g('-del') || g(''); if (!id) return;
  const list = await myTplList(), t = list.find(x => x.id === id); if (!t) return;
  if (g('-ren')) {
    const nm = ((await askText(L('Şablon adı', 'Template name'), t.name)) || '').trim().slice(0, 60); if (!nm) return;
    t.name = nm; await myTplPut(list); myTplPaint();
  } else if (g('-del')) {
    if ((await askConfirm(L(`“${t.name}” şablonu silinsin mi?`, `Delete the template “${t.name}”?`), { ok: L('Sil', 'Delete'), danger: true })) !== true) return;
    await myTplPut(list.filter(x => x.id !== id)); myTplPaint();
  } else openMyTemplate(t);
}

/* ---------- Metraj ve alışveriş listesi (#199) ----------
   qtyLines(proj, floors) saf: odalar (alan, çevre, kaplama), kaplama başına zemin alanı, duvar tipi + kalınlığı başına
   uzunluk ve brüt yüz alanı, oda başına net duvar yüzü (çevre × kat yüksekliği − o odaya bakan kapı / pencere),
   kapı / pencere tip + ölçü başına adet, mobilya katalog ögesi başına adet. Her satırın kalıcı bir anahtarı var;
   isteğe bağlı birim fiyatlar P.qty.prices[anahtar] içinde durur (geri alınabilir). CSV: UTF-8 + BOM (Excel'de
   Türkçe karakterler düzgün açılır), Türkçede ; ayırıcı ve ondalık virgül. */
const r2 = v => Math.round(v * 100) / 100;
function qtyFinishName(kind, proj) {
  if (!kind || kind === 'none') return L('Kaplamasız', 'No finish');
  const id = typeof kind === 'string' && kind.startsWith('tex:') ? kind.slice(4) : null;
  if (id) { const t = ((proj && proj.textures) || []).find(x => x.id === id); return t ? '🖼 ' + t.name : L('Özel doku', 'Custom texture'); }
  return getFloors()[kind] || kind;
}
const qtyNearEdge = (p, pts, tol) => pts.some((a, i) => { const b = pts[(i + 1) % pts.length], L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2; if (!L2) return false; const t = clamp(((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2, 0, 1); return Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y) <= tol; });
function qtyLines(proj, floors) {
  const rooms = [], groups = { fin: new Map(), wall: new Map(), paint: new Map(), op: new Map(), furn: new Map() };
  const add = (g, key, label, unit, q) => { const m = groups[g], e = m.get(key) || { key, label, unit, qty: 0 }; e.qty += q; m.set(key, e); };
  for (const f of floors) {
    const h = (f.wallH || proj.wallH || 270), walls = (f.walls || []).filter(w => !w.hidden), byId = new Map(walls.map(w => [w.id, w]));
    const ops = (f.ops || []).filter(o => !o.hidden && byId.has(o.wall)).map(o => {
      const w = byId.get(o.wall), len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
      return { o, w, p: { x: w.a.x + (w.b.x - w.a.x) * o.d / len, y: w.a.y + (w.b.y - w.a.y) * o.d / len } };
    });
    for (const r of (f.rooms || []).filter(r => !r.hidden && r.pts && r.pts.length > 2)) {
      const area = polyArea(r.pts) / 1e4, per = r.pts.reduce((s, p, i) => s + Math.hypot(r.pts[(i + 1) % r.pts.length].x - p.x, r.pts[(i + 1) % r.pts.length].y - p.y), 0) / 100;
      const opA = ops.filter(x => qtyNearEdge(x.p, r.pts, x.w.t / 2 + 3)).reduce((s, x) => s + x.o.w * Math.min(x.o.h, h) / 1e4, 0);
      const wallA = Math.max(0, per * h / 100 - opA), kind = r.floor || 'none';
      rooms.push({ floor: f.name, name: r.name || L('Oda', 'Room'), area: r2(area), per: r2(per), finish: qtyFinishName(kind, proj), wall: r2(wallA) });
      add('fin', 'fin:' + kind, qtyFinishName(kind, proj), 'm²', area);
      add('paint', 'paint', L('Duvar yüzeyi (boya, net)', 'Wall surface (paint, net)'), 'm²', wallA);
    }
    for (const w of walls) {
      const wt = w.wt || 'solid', len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) / 100;
      const name = { solid: L('Duvar', 'Wall'), curtain: L('Giydirme cephe', 'Curtain wall'), railing: L('Korkuluk', 'Railing'), fence: L('Çit', 'Fence') }[wt] || wt;
      add('wall', `wall:${wt}:${Math.round(w.t)}`, `${name} ${Math.round(w.t)} cm`, 'm', len);
    }
    for (const { o } of ops) {
      const def = OPENINGS.find(d => opType(d.id) === o.type) || null, nm = def ? itemName(def) : o.type;
      add('op', `op:${o.type}:${Math.round(o.w)}x${Math.round(o.h)}`, `${nm} ${Math.round(o.w)} × ${Math.round(o.h)} cm`, L('adet', 'pcs'), 1);
    }
    for (const o of (f.furn || []).filter(o => !o.hidden)) {
      const d = BYID[o.type], nm = o.label || (d ? itemName(d) : o.name || o.type);
      add('furn', 'furn:' + (d ? o.type : 'x:' + nm), nm, L('adet', 'pcs'), 1);
    }
  }
  const out = g => [...groups[g].values()].map(e => ({ ...e, qty: e.unit === 'm²' || e.unit === 'm' ? r2(e.qty) : e.qty })).sort((a, b) => a.label.localeCompare(b.label));
  return { rooms, sections: [
    { id: 'fin', title: L('Zemin kaplamaları', 'Floor finishes'), lines: out('fin') },
    { id: 'paint', title: L('Duvar yüzeyleri', 'Wall surfaces'), lines: out('paint') },
    { id: 'wall', title: L('Duvarlar', 'Walls'), lines: out('wall') },
    { id: 'op', title: L('Kapı ve pencereler', 'Doors & windows'), lines: out('op') },
    { id: 'furn', title: L('Mobilya ve donatı', 'Furniture & fittings'), lines: out('furn') },
  ].filter(s => s.lines.length) };
}
const qtyPrice = (proj, key) => { const v = proj && proj.qty && proj.qty.prices && proj.qty.prices[key]; return Number.isFinite(+v) && +v > 0 ? +v : 0; };
// ürün bağlantısı: yalnızca http(s); şeması yazılmamışsa https eklenir. Geçersiz → ''
function qtyUrl(v) {
  let s = String(v == null ? '' : v).trim(); if (!s || s.length > 600 || /[\s"<>`\u0000-\u001f]/.test(s)) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username && u.hostname.includes('.') ? u.href : ''; } catch (e) { return ''; }
}
const qtyLink = (proj, key) => qtyUrl(proj && proj.qty && proj.qty.links && proj.qty.links[key]);
const qtyShop = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }; // mağaza adı = site adı
function cleanQty(P) {
  const q = P.qty; if (!q || typeof q !== 'object') { delete P.qty; return; }
  const prices = {}, links = {}, okKey = k => /^[^"<>`\u0000-\u001f]{1,80}$/u.test(k) && k !== '__proto__';
  for (const [k, v] of Object.entries(q.prices || {})) if (okKey(k) && Number.isFinite(+v) && +v > 0) prices[k] = Math.round(+v * 100) / 100;
  for (const [k, v] of Object.entries(q.links || {})) { const u = okKey(k) ? qtyUrl(v) : ''; if (u) links[k] = u; }
  const o = {}; if (Object.keys(prices).length) o.prices = prices; if (Object.keys(links).length) o.links = links;
  if (Object.keys(o).length) P.qty = o; else delete P.qty;
}
function qtyCsv(data, proj) {
  const tr = !isEN(), sep = tr ? ';' : ',', num = v => (v === '' || v == null ? '' : tr ? String(v).replace('.', ',') : String(v));
  const cell = v => { const s = String(v ?? ''); return /[";,\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const rows = [[L('Bölüm', 'Section'), L('Kalem', 'Item'), L('Miktar', 'Quantity'), L('Birim', 'Unit'), L('Birim fiyat', 'Unit price'), L('Tutar', 'Amount'), L('Mağaza', 'Shop'), L('Bağlantı', 'Link')]];
  let total = 0;
  for (const s of data.sections) for (const l of s.lines) { const p = qtyPrice(proj, l.key), a = r2(p * l.qty), u = qtyLink(proj, l.key); total += a; rows.push([s.title, l.label, num(l.qty), l.unit, p ? num(p) : '', p ? num(a) : '', u ? qtyShop(u) : '', u]); }
  rows.push(['', L('Toplam', 'Total'), '', '', '', num(r2(total))], []);
  rows.push([L('Kat', 'Floor'), L('Oda', 'Room'), L('Alan (m²)', 'Area (m²)'), L('Çevre (m)', 'Perimeter (m)'), L('Kaplama', 'Finish'), L('Net duvar yüzü (m²)', 'Net wall surface (m²)')]);
  for (const r of data.rooms) rows.push([r.floor, r.name, num(r.area), num(r.per), r.finish, num(r.wall)]);
  return '﻿' + rows.map(r => r.map(cell).join(sep)).join('\r\n') + '\r\n';
}
function qtyAskLink(key) {
  const cur = qtyLink(P, key);
  return askText(L('Ürün bağlantısı', 'Product link'), cur, { inputmode: 'url', msg: L('Ürünün mağaza sayfasının adresini yapıştırın. Kaldırmak için boş bırakın.', 'Paste the address of the product page. Leave empty to remove it.'),
    validate: v => (!v.trim() || qtyUrl(v) ? '' : L('Geçerli bir web adresi girin (https://…)', 'Enter a valid web address (https://…)')) }).then(v => {
    if (v == null) return;
    const u = qtyUrl(v); P.qty = P.qty || {}; P.qty.links = P.qty.links || {};
    if (u) P.qty.links[key] = u; else delete P.qty.links[key];
    cleanQty(P); commit(); if (ui.modal === 'qty') qtyModal();
  });
}
function qtyData() { return qtyLines(P, ui.qtyAll ? P.floors.map(f => visFloor(f)) : [visFloor(F())]); }
function qtyModal() {
  const d = qtyData(), money = v => v ? v.toLocaleString(isEN() ? 'en-US' : 'tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
  let total = 0, h = `<h2>📋 ${L('Metraj ve alışveriş listesi', 'Quantities & shopping list')} <button class="btn sm" data-close>✕</button></h2>
  <div class="row" style="gap:6px;margin:0 0 10px;flex-wrap:wrap"><button class="btn sm${ui.qtyAll ? '' : ' primary'}" data-qty-scope="floor">${L('Bu kat', 'This floor')}: ${esc(F().name)}</button><button class="btn sm${ui.qtyAll ? ' primary' : ''}" data-qty-scope="all">${L('Tüm proje', 'Whole project')}</button><span style="flex:1"></span><button class="btn sm primary" data-qty-csv>⬇ CSV</button></div>`;
  if (!d.sections.length && !d.rooms.length) h += `<p class="muted">${L('Henüz ölçülecek bir şey yok: duvar, oda, kapı ya da mobilya ekleyin.', 'Nothing to measure yet: add walls, rooms, doors or furniture.')}</p>`;
  h += `<div class="qty-wrap"><table class="qty"><thead><tr><th>${L('Kalem', 'Item')}</th><th class="n">${L('Miktar', 'Qty')}</th><th>${L('Birim', 'Unit')}</th><th class="n">${L('Birim fiyat', 'Unit price')}</th><th class="n">${L('Tutar', 'Amount')}</th></tr></thead><tbody>`;
  for (const s of d.sections) {
    h += `<tr class="qty-sec"><th colspan="5">${esc(s.title)}</th></tr>`;
    for (const l of s.lines) {
      const p = qtyPrice(P, l.key), a = r2(p * l.qty); total += a;
      const u = qtyLink(P, l.key), lk = u ? `<a class="qty-lk" href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(u)}">🔗 ${esc(qtyShop(u))}</a>` : '';
      const lkT = u ? L('Ürün bağlantısını değiştir: ', 'Change the product link: ') : L('Ürün bağlantısı ekle: ', 'Add a product link: ');
      h += `<tr><td>${esc(l.label)} ${lk}<button type="button" class="qty-lb" data-qty-link="${esc(l.key)}" title="${esc(lkT + l.label)}" aria-label="${esc(lkT + l.label)}">${u ? '✎' : '🔗＋'}</button></td><td class="n">${l.qty}</td><td>${esc(l.unit)}</td><td class="n"><input type="number" min="0" step="0.01" data-qty-price="${esc(l.key)}" value="${p || ''}" placeholder="—" aria-label="${esc(L('Birim fiyat: ', 'Unit price: ') + l.label)}"></td><td class="n" data-qty-amt="${esc(l.key)}">${money(a)}</td></tr>`;
    }
  }
  h += `</tbody><tfoot><tr><th colspan="4">${L('Toplam', 'Total')}</th><th class="n" id="qtyTotal">${money(r2(total)) || '—'}</th></tr></tfoot></table>`;
  if (d.rooms.length) {
    h += `<h4 style="margin:14px 0 6px">${L('Oda listesi', 'Room schedule')}</h4><table class="qty"><thead><tr>${ui.qtyAll ? `<th>${L('Kat', 'Floor')}</th>` : ''}<th>${L('Oda', 'Room')}</th><th class="n">${L('Alan', 'Area')} m²</th><th class="n">${L('Çevre', 'Perimeter')} m</th><th>${L('Kaplama', 'Finish')}</th><th class="n">${L('Net duvar', 'Net wall')} m²</th></tr></thead><tbody>`;
    for (const r of d.rooms) h += `<tr>${ui.qtyAll ? `<td>${esc(r.floor)}</td>` : ''}<td>${esc(r.name)}</td><td class="n">${r.area}</td><td class="n">${r.per}</td><td>${esc(r.finish)}</td><td class="n">${r.wall}</td></tr>`;
    h += `</tbody></table>`;
  }
  h += `</div><p class="muted" style="margin:10px 0 0">${L('Birim fiyatlar ve ürün bağlantıları (🔗＋) projeye kaydedilir. Duvar yüzeyi: oda çevresi × kat yüksekliği − odaya bakan kapı ve pencereler.', 'Unit prices and product links (🔗＋) are saved with the project. Wall surface: room perimeter × storey height − the doors and windows facing the room.')}</p>`;
  openModal(h, 'qty');
}
// Canlı odadan gelen değişiklik: fiyat yazılırken tablo yeniden kurulmaz (odak ve yarım sayı kaybolmasın), kutudan çıkınca yenilenir
function qtyRefresh() {
  const a = document.activeElement;
  ui.qtyStale = !!(a && a.closest && a.closest('#modal [data-qty-price]'));
  if (!ui.qtyStale) qtyModal();
}
$('#modal').addEventListener('focusout', () => { if (ui.modal === 'qty' && ui.qtyStale) setTimeout(() => { if (ui.modal === 'qty' && ui.qtyStale) qtyRefresh(); }, 0); });
$('#modal').addEventListener('click', e => {
  if (ui.modal !== 'qty') return;
  const s = e.target.closest('[data-qty-scope]'); if (s) { ui.qtyAll = s.dataset.qtyScope === 'all'; qtyModal(); return; }
  const lb = e.target.closest('[data-qty-link]'); if (lb) { qtyAskLink(lb.dataset.qtyLink); return; }
  if (e.target.closest('[data-qty-csv]')) { download(fname('csv').replace(/\.csv$/, '') + '-' + L('metraj', 'quantities') + '.csv', new Blob([qtyCsv(qtyData(), P)], { type: 'text/csv;charset=utf-8' })); }
});
$('#modal').addEventListener('input', e => {
  if (ui.modal !== 'qty') return;
  const t = e.target.closest('[data-qty-price]'); if (!t) return;
  // canlı: tutar ve toplam yenilenir; geçmişe yazmak change'te (tek geri alma adımı)
  const v = parseFloat(String(t.value).replace(',', '.')), k = t.dataset.qtyPrice;
  P.qty = P.qty || {}; P.qty.prices = P.qty.prices || {};
  if (v > 0) P.qty.prices[k] = v; else delete P.qty.prices[k];
  const d = qtyData(), money = x => x ? x.toLocaleString(isEN() ? 'en-US' : 'tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
  let tot = 0;
  for (const s of d.sections) for (const l of s.lines) { const a = r2(qtyPrice(P, l.key) * l.qty); tot += a; const c = [...document.querySelectorAll('#modal [data-qty-amt]')].find(x => x.dataset.qtyAmt === l.key); if (c) c.textContent = money(a); }
  const T = $('#qtyTotal'); if (T) T.textContent = money(r2(tot)) || '—';
});
$('#modal').addEventListener('change', e => {
  if (ui.modal !== 'qty' || !e.target.closest('[data-qty-price]')) return;
  cleanQty(P); commit();
});
/* ---------- Dışa aktarma ---------- */
function exportSvg() {
  if (ui.viewElev) {
    const st = archState(), cur = archCurrentSpec(st.key);
    const dr = cur.spec && archSvg(cur.spec, cur.title, { mode: ui.outline ? 'cad' : '2d', live: false, showFurn: st.showFurn });
    if (dr) return { svg: dr.svg, w: dr.w, h: dr.h };
  }
  const f = F(), b = contentBounds(f) || { x0: 0, y0: 0, x1: 1000, y1: 700 }, pad = 120;
  const x0 = b.x0 - pad, y0 = b.y0 - pad, w = b.x1 - b.x0 + pad * 2, h = b.y1 - b.y0 + pad * 2 + 90;
  const z0 = view.z; view.z = 0.5; ui.exporting = true;
  let LS, defs;
  try { LS = layerStrings(f, false); defs = defsSvg(); }
  finally { view.z = z0; ui.exporting = false; }
  const date = new Date().toLocaleDateString(isEN() ? 'en-US' : 'tr-TR');
  const sbS = scaleBarSpec();
  const sb = `<g transform="translate(${x0 + 30} ${y0 + h - 70})" font-family="Segoe UI,sans-serif"><rect width="${Math.min(w - 60, 560)}" height="56" fill="none" stroke="#334155" stroke-width="2"/>
    <text x="12" y="24" font-size="22" font-weight="700" fill="#0f172a">${esc(P.name)} – ${esc(f.name)}</text><text x="12" y="46" font-size="14" fill="#475569">${date}  •  ${L('Toplam oda alanı', 'Total room area')}: ${fmtArea(f.rooms.reduce((s, r) => s + polyArea(r.pts), 0))}</text></g>
    <g transform="translate(${x0 + w - 230} ${y0 + h - 40})" font-family="Segoe UI,sans-serif"><path d="M0 0H${sbS.len}M0 -6V6M${sbS.len / 2} -6V6M${sbS.len} -6V6" stroke="#0f172a" stroke-width="2" fill="none"/><text x="0" y="-12" font-size="13">0</text><text x="${sbS.len / 2}" y="-12" font-size="13" text-anchor="middle">${sbS.mid}</text><text x="${sbS.len}" y="-12" font-size="13" text-anchor="end">${sbS.end}</text></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w}" height="${h}"><defs>${defs}</defs><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#fff"/>${P.bg && layersVis.bg ? bgSvg(false) : ''}${LS.rooms}${LS.walls}${LS.ops}${LS.furn}${LS.roomLabels}${LS.dims}${LS.texts}${LS.sketches}${sb}${northOn() ? northSvg(x0 + w - 62, y0 + 62, 34) : ''}</svg>`;
  return { svg, w, h };
}
/* ---------- Kesit & görünüş çizimleri (issue #30, #31) ----------
   Tek bir izdüşüm motoru: bina, bakış yönü n olan düşey bir düzleme (O noktasından geçen) yansıtılır.
   Çizim koordinatları: s = düzlem boyunca (izleyicinin sağı, u = (-n.y, n.x)), z = yükseklik (cm, yukarı).
   Kesitte (cut) düzlemin önü (d ≤ 0) atılır, düzlemi kesen duvar ve döşemeler koyu (poché) çizilir;
   görünüşte her şey düzlemin arkasındadır. Uzaktan yakına (ressam algoritması) çizilir. */
/* Kat kotları (bodrum katlar): Floor.lvl isteğe bağlı = katın taban kotu (cm, ±0.00 = zemin, eksi = toprak altı). Yoksa kat bir
   alttakinin üstüne dizilir (kot = alt kat kotu + yükseklik + 20 cm döşeme; ilk kat ±0.00), böylece eski projeler aynı kalır. */
const floorLvl = f => (f && typeof f.lvl === 'number' && Number.isFinite(f.lvl) ? f.lvl : null);
const floorElev = i => { let e = 0; for (let k = 0; k <= i; k++) { const l = P.floors[k] && P.floors[k].lvl; e = typeof l === 'number' && Number.isFinite(l) ? l : k ? e + floorH(P.floors[k - 1]) + 20 : 0; } return e; }; // i = kat sayısı: en üst katın üstü // build3D ile aynı kat aralığı (kat bazlı yükseklik #59, kat kotu)
// katın bir üstündekine olan kot farkı (merdiven yüksekliği, yürüme); en üst katta yükseklik + 20 cm döşeme
const floorPitch = i => floorElev(i + 1) - floorElev(i), curFloorPitch = () => floorPitch(fi);
const fmtLevel = cm => (Math.abs(cm) < 0.5 ? '±' : cm > 0 ? '+' : '−') + (Math.abs(cm) / 100).toFixed(2);
// Doğru (O, u) ile poligonun kesiştiği aralıklar, doğru boyunca s cinsinden
function lineCutIntervals(pts, O, u) {
  const n = { x: -u.y, y: u.x }, xs = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const dp = (p.x - O.x) * n.x + (p.y - O.y) * n.y, dq = (q.x - O.x) * n.x + (q.y - O.y) * n.y;
    if ((dp > 0) === (dq > 0)) continue;
    const t = dp / (dp - dq), x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
    xs.push((x - O.x) * u.x + (y - O.y) * u.y);
  }
  xs.sort((a, b) => a - b);
  const out = []; for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 0.1) out.push([xs[i], xs[i + 1]]);
  return out;
}
// aralık listesi a'dan b'dekileri çıkar
function subIntervals(a, b) {
  let out = a.map(x => x.slice());
  for (const [b0, b1] of b) out = out.flatMap(([a0, a1]) => (b1 <= a0 || b0 >= a1) ? [[a0, a1]] : [[a0, b0], [b1, a1]].filter(([x, y]) => y - x > 0.1));
  return out;
}
// Bir kesit çizgisinin bakış yönü: a→b'nin normali (dir ile çevrilir); 3B kırpma ve çizim aynı yönü kullanır
function sectionFrame(sec) {
  const L = dist(sec.a, sec.b) || 1, ux = (sec.b.x - sec.a.x) / L, uy = (sec.b.y - sec.a.y) / L, k = sec.dir === -1 ? -1 : 1;
  return { O: sec.a, n: { x: -uy * k, y: ux * k }, L };
}
const ELEV_DIRS = { north: { x: 0, y: 1 }, south: { x: 0, y: -1 }, east: { x: -1, y: 0 }, west: { x: 1, y: 0 } };
const ELEV_NAMES = { north: ['Kuzey görünüşü', 'North elevation'], south: ['Güney görünüşü', 'South elevation'], east: ['Doğu görünüşü', 'East elevation'], west: ['Batı görünüşü', 'West elevation'] };
// spec: { O, n, cut, crop:[s0,s1]|null } → { prims, levels } (saf veri; svg'ye archSvg çevirir)
function archPrims(spec) {
  const { O, n, cut } = spec, u = { x: -n.y, y: n.x }, prims = [], levels = [];
  const pr = p => ({ s: (p.x - O.x) * u.x + (p.y - O.y) * u.y, d: (p.x - O.x) * n.x + (p.y - O.y) * n.y });
  const crop = spec.crop, inCrop = (s0, s1) => crop ? [Math.max(s0, crop[0]), Math.min(s1, crop[1])] : [s0, s1];
  const face = (corners, z0, z1, extra) => {
    const ps = corners.map(pr), sv = ps.map(q => q.s);
    let [s0, s1] = inCrop(Math.min(...sv), Math.max(...sv)); if (s1 - s0 < 0.5) return;
    prims.push({ t: 'face', s0, s1, z0, z1, depth: ps.reduce((a, q) => a + q.d, 0) / ps.length, ...extra });
  };
  P.floors.forEach((f, i) => {
    const E = floorElev(i); levels.push({ z: E, name: f.name, floorIdx: i });
    f = visFloor(f, true, true);
    // döşemeler
    const pl0 = groundP(P).plinth, skirt = pl0 > 20 && i === groundFloorIdx() ? slabPolys(f).map(pts => ({ pts, z0: E - pl0, z1: E - 20, id: null, kind: 'floorslab', floorIdx: i, color: f.slabColor || null })) : []; // subasman eteği (#148)
    const compRooms = (f.rooms || []).filter(r => r.pts && r.pts.length > 2 && typeof hasComp === 'function' && hasComp(r) && typeof roomSlabT === 'function' && roomSlabT(r) > 0)
      .map(r => ({ pts: r.pts, z0: E - roomSlabT(r), z1: E, id: r.id, kind: 'room', floorIdx: i, color: r.color || null, comp: r.comp }));
    const plates = [
      ...skirt,
      ...slabPolys(f).map(pts => ({ pts, z0: E - 20, z1: E, id: null, kind: 'floorslab', floorIdx: i, color: f.slabColor || null })),
        ...compRooms,
      ...(f.slabs || []).filter(s => s.pts && s.pts.length > 2).map(s => {
        const sp = typeof slabP === 'function' ? slabP(s) : null, top = E + (+s.off || 0);
        const isRib = !!(sp && sp.st !== 'solid' && s.floor !== 'glass');
        return { pts: s.pts, z0: top - (isRib ? sp.totalT : (+s.t || 20)), z1: top, id: s.id, kind: 'slab', floorIdx: i, color: s.color || null, slabObj: isRib ? s : null, sp: isRib ? sp : null, comp: !isRib && typeof hasComp === 'function' && hasComp(s) ? s.comp : null };
      })
    ];
    const voidIv = cut ? (f.voids || []).filter(v => v.type !== 'roof').flatMap(v => lineCutIntervals(v.pts, O, u)) : [];
    for (const pl of plates) {
      if (cut) {
        const slabIvs = subIntervals(lineCutIntervals(pl.pts, O, u), voidIv);
        if (pl.slabObj && pl.sp && typeof slabSectionRibIvs === 'function') {
          const zTopBot = pl.z1 - pl.sp.topT;
          for (const [s0, s1] of slabIvs) {
            const c = inCrop(s0, s1);
            if (c[1] - c[0] > 0.5) prims.push({ t: 'cut', s0: c[0], s1: c[1], z0: zTopBot, z1: pl.z1, depth: 0, slab: true, id: pl.id, kind: pl.kind, floorIdx: pl.floorIdx, color: pl.color });
          }
          for (const [r0, r1] of slabSectionRibIvs(pl.slabObj, O, u, slabIvs)) {
            const c = inCrop(r0, r1);
            if (c[1] - c[0] > 0.5) prims.push({ t: 'cut', s0: c[0], s1: c[1], z0: pl.z0, z1: zTopBot, depth: 0, slab: true, rib: true, id: pl.id, kind: pl.kind, floorIdx: pl.floorIdx, color: pl.color });
          }
        } else {
          for (const [s0, s1] of slabIvs) {
            const c = inCrop(s0, s1);
            if (c[1] - c[0] > 0.5) prims.push({ t: 'cut', s0: c[0], s1: c[1], z0: pl.z0, z1: pl.z1, depth: 0, slab: true, id: pl.id, kind: pl.kind, floorIdx: pl.floorIdx, color: pl.color, comp: pl.comp || null });
          }
        }
      } else face(pl.pts, pl.z0, pl.z1, { slab: true, id: pl.id, kind: pl.kind, floorIdx: i, color: pl.color });
    }
    // duvarlar (+ kapı/pencereler)
    for (const w of f.walls) {
      const L = wLen(w); if (L < 1) continue;
      const wx = (w.b.x - w.a.x) / L, wy = (w.b.y - w.a.y) / L, nx = -wy * w.t / 2, ny = wx * w.t / 2, H = +w.h || floorH(f), WE = E + wallElev(w);
      const at = t => ({ x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t });
      const A = pr(w.a), B = pr(w.b), ops = f.ops.filter(o => o.wall === w.id);
      const curtain = w.wt === 'curtain', rail = isLowWall(w) ? w.wt : null;
      const uProj = wx * u.x + wy * u.y;
      const faceCol = (wy * n.x - wx * n.y >= 0 ? (w.c1 || w.color) : (w.c2 || w.color)) || null;
      const mulN = curtain ? (typeof curtainBays === 'function' ? curtainBays(w) : Math.max(2, Math.round(L / (w.mul || 120)))) : 0;
      const faceOf = (t0, t1) => {
        const p0 = at(t0), p1 = at(t1);
        const corners = [{ x: p0.x + nx, y: p0.y + ny }, { x: p0.x - nx, y: p0.y - ny }, { x: p1.x + nx, y: p1.y + ny }, { x: p1.x - nx, y: p1.y - ny }];
        const holes = ops.filter(o => o.d / L >= t0 && o.d / L <= t1).map(o => {
          const q0 = pr(at(clamp((o.d - o.w / 2) / L, t0, t1))), q1 = pr(at(clamp((o.d + o.w / 2) / L, t0, t1)));
          return {
            s0: Math.min(q0.s, q1.s), s1: Math.max(q0.s, q1.s),
            z0: WE + (+o.sill || 0), z1: WE + (+o.sill || 0) + (+o.h || 0),
            type: o.type, id: o.id, kind: 'op', wallId: w.pid || w.id, floorIdx: i,
            color: o.color || null, frameCol: o.frameCol || null, mat: o.mat || null, flip: o.flip || 0, open: o.open || 0
          };
        }).filter(hh => hh.s1 - hh.s0 > 1);
        const top = wallTopOn(w) ? wallTopPts(w, t0 * L, t1 * L, 2).map(([d, hh]) => ({ s: pr(at(d / L)).s, z: WE + hh })) : null; // eğimli üst (#96, #176, #178)
        const baseMeta = { id: w.pid || w.id, po: w.po || 0, kind: 'wall', floorIdx: i, color: faceCol, t0, t1, sA: A.s, sB: B.s, uProj, L };
        if (rail) { // çit / korkuluk: açıklıklarda boşluk; bahçe kapıları ayrı öğe (kanat çitin stilinde)
          const rm = { ...baseMeta, rail, rs: railStyle(w), fs: fenceStyle(w) }, cOf = (a, b) => { const q0 = at(a), q1 = at(b); return [{ x: q0.x + nx, y: q0.y + ny }, { x: q0.x - nx, y: q0.y - ny }, { x: q1.x + nx, y: q1.y + ny }, { x: q1.x - nx, y: q1.y - ny }]; };
          for (const [r0, r1] of lowWallSolid(L, ops)) { const a = Math.max(r0 / L, t0), b = Math.min(r1 / L, t1); if (b - a > 1e-6) face(cOf(a, b), WE, WE + H, rm); }
          for (const o of ops) {
            if (!GATE_TYPES.has(o.type) || o.d / L < t0 || o.d / L > t1) continue;
            const gk = gateKind(w, o), gcol = gateCol(o, w, true), Hg = Math.max(30, Math.min(+o.h || H, H)), sd = o.side || 1, off = sd * (1 + 6 / Math.max(2, +w.t || 8));
            for (const lv of gateLeaves(w, L, ops, o)) {
              const c = at((lv.a + lv.b) / 2 / L), q0 = pr(at(lv.a / L)), q1 = pr(at(lv.b / L)), dq = pr(lv.side ? { x: c.x + nx * off, y: c.y + ny * off } : c);
              const [g0, g1] = inCrop(Math.min(q0.s, q1.s), Math.max(q0.s, q1.s)); if (g1 - g0 < 0.5) continue;
              prims.push({ t: 'face', s0: g0, s1: g1, z0: WE + 3, z1: WE + Hg, depth: dq.d - 0.5, gate: o.type, gk, gcol, edge: !!lv.edge, id: o.id, kind: 'op', wallId: w.pid || w.id, floorIdx: i });
            }
          }
        } else {
          const transoms = curtain && typeof curtainTransoms === 'function' ? (() => {
            const out = [], dA = t0 * L, dB = t1 * L;
            curtainTransoms(w, H).forEach((y, ti) => {
              for (const [r0, r1] of curtainTransomRuns(w, L, y, ops)) {
                const a = Math.max(r0, dA), b = Math.min(r1, dB); if (b - a < 1) continue;
                const q0 = pr(at(a / L)), q1 = pr(at(b / L)), [s0, s1] = inCrop(Math.min(q0.s, q1.s), Math.max(q0.s, q1.s));
                if (s1 - s0 > 0.5) out.push({ s0, s1, z: WE + y, i: ti });
              }
            });
            return out.length ? out : null;
          })() : null;
          face(corners, WE, WE + H, { ...baseMeta, holes, curtain, mulN, mulF: w.arc && curtain ? mulPos(w, 1) : null, transoms, top });
        }
      };
      if (cut && (A.d > 0) !== (B.d > 0)) {
        const t = A.d / (A.d - B.d), sc = A.s + (B.s - A.s) * t, sin = Math.abs(B.d - A.d) / L, cw = w.t / Math.max(sin, 0.2);
        const pos = t * L, op = ops.find(o => Math.abs(pos - o.d) < o.w / 2), Hc = wallTopOn(w) ? wallTopFaceAt(w, pos, 2) : H; // eğimli üst (#96): kesitteki yükseklik
        const [c0, c1] = inCrop(sc - cw / 2, sc + cw / 2);
        if (c1 - c0 > 0.2) {
          const trZs = curtain && typeof curtainTransoms === 'function' ? curtainTransoms(w, H).map(y => WE + y) : null;
          const nDotU = (-wy) * u.x + wx * u.y;
          const wComp = isSolidWall(w) && typeof hasComp === 'function' && hasComp(w) ? (nDotU < 0 ? w.comp : w.comp.slice().reverse()) : null;
          const bands = op ? [[WE, WE + (+op.sill || 0)], [WE + (+op.sill || 0) + (+op.h || 0), WE + Hc]] : [[WE, WE + Hc]];
          for (const [z0, z1] of bands) if (z1 - z0 > 0.5) prims.push({ t: 'cut', s0: c0, s1: c1, z0, z1, depth: 0, curtain, trZs: trZs && trZs.length ? trZs : null, comp: wComp, id: w.pid || w.id, kind: 'wall', floorIdx: i, color: faceCol, uProj });
          if (isSolidWall(w) && typeof vfOn === 'function' && vfOn(w)) { // giydirme cephe (#239): yalıtım + hava boşluğu + panel, duvarın kesilen yüzünün dışında
            const kk = cw / (w.t || 1);
            for (const side of [1, 2]) {
              const c = vfCfg(w, side); if (!c) continue;
              const dir = (side === 1) === (nDotU < 0) ? -1 : 1, a = dir < 0 ? sc - cw / 2 : sc + cw / 2, b = a + dir * c.ins * kk, c2 = b + dir * c.air * kk, d = c2 + dir * c.pt * kk;
              for (const [z0, z1] of bands) if (z1 - z0 > 0.5) prims.push({ t: 'vfcut', s0: Math.min(a, d), s1: Math.max(a, d), z0, z1, depth: 0, dir, a, b, c2, d, kk, col: c.col, prof: c.prof, anc: c.anc, ins: c.ins, air: c.air, id: w.pid || w.id, kind: 'wall', floorIdx: i });
            }
          }
          if (op && op.type === 'window') prims.push({ t: 'glass', s0: c0, s1: c1, z0: WE + (+op.sill || 0), z1: WE + (+op.sill || 0) + (+op.h || 0), depth: 0, id: op.id, kind: 'op', wallId: w.pid || w.id, floorIdx: i });
        }
        if (A.d > 0) faceOf(0, t); else faceOf(t, 1);
      } else if (!cut || (A.d > 0 && B.d > 0)) faceOf(0, 1);
    }
    // çatılar ve mobilyalar: düzleme izdüşürülür; kesitte yalnızca bakış yönündekiler (görünüş olarak)
    for (const o of f.furn || []) {
      const fe = typeof furnElev === 'function' ? furnElev(o) : (+o.elev || 0);
      if (o.k === 'roof') {
        const th = (o.rot || 0) * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th), base = E + fe;
        const rfs = roofFaces(o), rComp = cut && typeof hasComp === 'function' && hasComp(o) ? o.comp : null, cutSegs = [];
        for (const q of rfs) {
          const ps = q.map(p => { const w = pr({ x: o.x + p[0] * c - p[1] * sn, y: o.y + p[0] * sn + p[1] * c }); return { s: w.s, d: w.d, z: base + p[2] }; });
          if (rComp && q.length >= 3) {
            // yukarı bakan çatı üst yüzlerini kesit düzlemiyle (d = 0) kes (#236)
            let nz = 0;
            for (let k = 0; k < q.length; k++) { const a = q[k], b = q[(k + 1) % q.length]; nz += (a[0] - b[0]) * (a[1] + b[1]); }
            if (nz < -1e-2 || (typeof roofFaceN === 'function' && roofFaceN(q)[2] > 0.05)) {
              const hits = [];
              for (let k = 0; k < ps.length; k++) {
                const a = ps[k], b = ps[(k + 1) % ps.length];
                if (Math.abs(a.d) < 1e-6) hits.push({ s: a.s, z: a.z });
                else if ((a.d > 0) !== (b.d > 0)) { const tt = a.d / (a.d - b.d); hits.push({ s: a.s + (b.s - a.s) * tt, z: a.z + (b.z - a.z) * tt }); }
              }
              if (hits.length >= 2) {
                hits.sort((a, b) => a.s - b.s);
                let p0 = hits[0], p1 = hits[hits.length - 1];
                if (p1.s - p0.s > 0.5) {
                  if (crop) {
                    const c0 = Math.max(p0.s, crop[0]), c1 = Math.min(p1.s, crop[1]);
                    if (c1 - c0 > 0.5) {
                      const zAt = ss => p0.z + (p1.z - p0.z) * (ss - p0.s) / (p1.s - p0.s);
                      cutSegs.push({ sA: c0, zA: zAt(c0), sB: c1, zB: zAt(c1) });
                    }
                  } else cutSegs.push({ sA: p0.s, zA: p0.z, sB: p1.s, zB: p1.z });
                }
              }
            }
          }
          const depth = ps.reduce((a, p) => a + p.d, 0) / ps.length; if (cut && depth <= 0) continue;
          const sv = ps.map(p => p.s), zv = ps.map(p => p.z), s0 = Math.min(...sv), s1 = Math.max(...sv);
          if (s1 - s0 < 0.5 || (crop && (s1 < crop[0] || s0 > crop[1]))) continue;
          prims.push({ t: 'rpoly', id: o.id, kind: 'furn', subkind: 'roof', floorIdx: i, color: o.color || null, pts: ps.map(p => ({ s: p.s, z: p.z })), s0, s1, z0: Math.min(...zv), z1: Math.max(...zv), depth });
        }
        if (rComp && cutSegs.length) {
          const rTh = typeof isParamRoof === 'function' && isParamRoof(o) ? roofP(o).th : Math.max(4, compTotalT(rComp));
          const s0 = Math.min(...cutSegs.map(g => g.sA)), s1 = Math.max(...cutSegs.map(g => g.sB));
          const z0 = Math.min(...cutSegs.map(g => Math.min(g.zA, g.zB))) - rTh, z1 = Math.max(...cutSegs.map(g => Math.max(g.zA, g.zB)));
          prims.push({ t: 'rcut', id: o.id, kind: 'furn', subkind: 'roof', floorIdx: i, segs: cutSegs, th: rTh, comp: rComp, s0, s1, z0, z1, depth: 0 });
        }
        continue;
      }
      const z0 = E + fe, z1 = z0 + Math.max(5, +o.h || 50);
      const th = (+o.rot || 0) * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
      const hw = (+o.w || 40) / 2, hd = (+o.d || 40) / 2;
      if (typeof isProfFurn === 'function' && isProfFurn(o) && typeof furnTilted === 'function' && furnTilted(o)) {
        // eğik mertek / profil (#238): eğik kutunun (s, z) gövde zarfı
        const M = partRotM(o.rx, o.ry, 0), cs = [], hh = (+o.h || 10) / 2, cth = Math.cos(th), sth = Math.sin(th);
        for (const lx of [-hw, hw]) for (const ly of [-hd, hd]) for (const lz of [-hh, hh]) cs.push({ x: o.x + (M[0][0] * lx + M[0][1] * ly + M[0][2] * lz) * cth - (M[1][0] * lx + M[1][1] * ly + M[1][2] * lz) * sth, y: o.y + (M[0][0] * lx + M[0][1] * ly + M[0][2] * lz) * sth + (M[1][0] * lx + M[1][1] * ly + M[1][2] * lz) * cth, z: M[2][0] * lx + M[2][1] * ly + M[2][2] * lz });
        const zmin = Math.min(...cs.map(q => q.z)), pc = cs.map(q => { const p = pr(q); return { s: p.s, d: p.d, z: z0 + q.z - zmin }; });
        const dep = pc.reduce((a, p) => a + p.d, 0) / pc.length; if (cut && dep <= 0) continue;
        const hull = partHull(pc.map(p => [p.s, p.z])), sv = hull.map(p => p[0]), zv = hull.map(p => p[1]), s0 = Math.min(...sv), s1 = Math.max(...sv);
        if (s1 - s0 < 0.5 || (crop && (s1 < crop[0] || s0 > crop[1]))) continue;
        prims.push({ t: 'rpoly', id: o.id, kind: 'furn', subkind: 'prof', floorIdx: i, color: o.color || null, pts: hull.map(p => ({ s: p[0], z: p[1] })), s0, s1, z0: Math.min(...zv), z1: Math.max(...zv), depth: dep });
        continue;
      }
      const wPts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, ly]) => ({ x: o.x + lx * c - ly * sn, y: o.y + lx * sn + ly * c }));
      const isCol = o.type === 'column' || o.type === 'colSq', isBm = o.type === 'beam' || (typeof isProfFurn === 'function' && isProfFurn(o));
      if (cut && (isCol || isBm)) {
        const ivs = lineCutIntervals(wPts, O, u);
        if (ivs.length) {
          for (const [cs0, cs1] of ivs) {
            const cc = inCrop(cs0, cs1);
            if (cc[1] - cc[0] > 0.5) prims.push({ t: 'cut', s0: cc[0], s1: cc[1], z0, z1, depth: 0, id: o.id, kind: 'furn', subkind: isBm ? 'beam' : 'col', floorIdx: i, color: o.color || null });
          }
          continue;
        }
      }
      const corners = wPts.map(pr);
      const depth = corners.reduce((a, q) => a + q.d, 0) / 4;
      if (cut && depth <= 0) continue;
      const sv = corners.map(q => q.s), [s0, s1] = inCrop(Math.min(...sv), Math.max(...sv));
      if (s1 - s0 < 0.5) continue;
      const fp = { t: 'furn', id: o.id, kind: 'furn', floorIdx: i, s0, s1, z0, z1, depth, color: o.color || null, k: o.k || 'rect', type: o.type || '', name: o.name || '', icon: o.icon || '' };
      if (isCol || isBm) fp.struct = true;
      if (isCol && o.colStyle && o.colStyle !== 'plain') fp.colStyle = o.colStyle;
      prims.push(fp);
    }
    // kesilen odaların adları
    if (cut) for (const r of f.rooms) for (const [s0, s1] of lineCutIntervals(r.pts, O, u)) {
      const c = inCrop(s0, s1); if (c[1] - c[0] > 60) prims.push({ t: 'label', s: (c[0] + c[1]) / 2, z: E + floorH(f) * 0.45, text: r.name, depth: -1 });
    }
  });
  return { prims, levels };
}
// Görünüş / kesitte korkuluk ve çit (#73): üst ray, alt ray, dikmeler ve çubuk / çıtalar; arkası görünür kalır
// bahçe kapısı kanadı (kesit / görünüş): çerçeve + çitin stilinde dolgu; açık döner kanat bakana dik = ince kenar
function gateElevSvg(p, X, Y, st, C = pal(true), mode = '2d', attrStr = '') {
  const x0 = X(p.s0), x1 = X(p.s1), yt = Y(p.z1), yb = Y(p.z0), wd = x1 - x0, H = yb - yt, cad = mode === 'cad', k = p.gk;
  const see = k === 'bars' || k === 'mesh' || k === 'cable', fill = p.edge || !see ? (k === 'glass' && !p.edge ? (cad ? C.bg : C.glass) : (cad ? C.bg : (p.gcol || C.bg))) : 'none';
  let s = `<rect x="${x0}" y="${yt}" width="${wd}" height="${H}" fill="${fill}"${k === 'glass' && !cad && !p.edge ? ' fill-opacity="0.6"' : ''}${!cad && fill !== 'none' && fill !== C.bg && k !== 'glass' ? ' fill-opacity="0.35"' : ''} stroke="${st}" stroke-width="1.4"/>`;
  const fr = 4, ix0 = x0 + fr, ix1 = x1 - fr, iy0 = yt + fr, iy1 = yb - fr;
  if (!p.edge && ix1 - ix0 > 2 && iy1 - iy0 > 2) {
    let d = '';
    if (k === 'boards') for (let x = ix0 + 11; x < ix1 - 1; x += 11) d += `M${x} ${iy0}V${iy1}`;
    else if (k === 'picket') for (let x = ix0 + 4; x < ix1 - 3; x += 13) d += `M${x} ${yt - 4}V${iy1}M${x + 8} ${yt - 4}V${iy1}`;
    else if (k === 'bars') for (let x = ix0 + 12; x < ix1 - 1; x += 12) d += `M${x} ${iy0}V${iy1}`;
    else if (k === 'slats') for (let y = iy1 - 15; y > iy0 + 1; y -= 15) d += `M${ix0} ${y}H${ix1}`;
    else if (k === 'mesh') { for (let x = ix0 + 10; x < ix1; x += 10) d += `M${x} ${iy0}V${iy1}`; for (let y = iy1 - 10; y > iy0; y -= 10) d += `M${ix0} ${y}H${ix1}`; }
    else if (k === 'cable') for (let i = 1; i <= 3; i++) { const y = iy0 + (iy1 - iy0) * i / 4; d += `M${ix0} ${y}H${ix1}`; }
    s += `<rect x="${ix0}" y="${iy0}" width="${ix1 - ix0}" height="${iy1 - iy0}" fill="none" stroke="${st}" stroke-width="0.8"/>`;
    if (d) s += `<path d="${d}" stroke="${st}" stroke-width="${k === 'mesh' ? 0.3 : 0.8}" fill="none"/>`;
  }
  return attrStr ? `<g${attrStr}>${s}</g>` : s;
}
function railElevSvg(p, X, Y, st, C = pal(true), mode = '2d', attrStr = '') {
  const spec = LOW_WALL[p.rail] || LOW_WALL.railing, x0 = X(p.s0), x1 = X(p.s1), yt = Y(p.z1), yb = Y(p.z0), wd = x1 - x0;
  let out = '';
  if (p.rail === 'fence' && FENCE_STYLES[p.fs] && p.fs !== 'picket') out = fenceElevSvg(p, X, Y, st, C, mode);
  else if (p.rail === 'railing' && p.rs === 'solid') {
    out = `<rect x="${x0}" y="${yt}" width="${wd}" height="${yb - yt}" fill="${mode === 'cad' ? C.bg : (p.color || C.bg)}" stroke="${st}" stroke-width="1.6"/>`;
  } else if (p.rail === 'railing' && (p.rs === 'glass' || p.rs === 'cable')) {
    let s = p.rs === 'glass' ? `<rect x="${x0}" y="${yt + 4}" width="${wd}" height="${yb - yt - 8}" fill="${mode === 'cad' ? C.bg : C.glass}" ${mode === 'cad' ? 'fill-opacity="0.35"' : ''} stroke="${st}" stroke-width="0.8"/>` : '';
    s += `<path d="M${x0} ${yt}H${x1}" stroke="${st}" stroke-width="2.6" fill="none"/>`;
    if (p.rs === 'cable') { let d = ''; for (let i = 0; i < 4; i++) { const y = Y(p.z0 + 10 + (p.z1 - p.z0 - 18) * i / 3); d += `M${x0} ${y}H${x1}`; } s += `<path d="${d}" stroke="${st}" stroke-width="0.8" fill="none"/>`; }
    const nP = Math.max(1, Math.round(wd / spec.post));
    for (let i = 0; i <= nP; i++) { const x = x0 + wd * i / nP; s += `<line x1="${x}" y1="${yt}" x2="${x}" y2="${yb}" stroke="${st}" stroke-width="2.6"/>`; }
    out = s;
  } else {
    let s = `<path d="M${x0} ${yt}H${x1}M${x0} ${Y(p.z0 + 10)}H${x1}" stroke="${st}" stroke-width="${p.rail === 'fence' ? 2.2 : 2.6}" fill="none"/>`;
    if (p.rail === 'fence') s += `<path d="M${x0} ${Y(p.z0 + (p.z1 - p.z0) * 0.75)}H${x1}" stroke="${st}" stroke-width="2" fill="none"/>`;
    const nP = Math.max(1, Math.round(wd / spec.post)), step = Math.max(spec.bar, wd / 200);
    let d = '';
    for (let x = x0 + step; x < x1 - 1; x += step) d += `M${x} ${yt}V${yb}`;
    s += `<path d="${d}" stroke="${st}" stroke-width="0.7" fill="none"/>`;
    for (let i = 0; i <= nP; i++) { const x = x0 + wd * i / nP; s += `<line x1="${x}" y1="${yt}" x2="${x}" y2="${yb}" stroke="${st}" stroke-width="2.6"/>`; }
    out = s;
  }
  return attrStr ? `<g${attrStr}>${out}</g>` : out;
}
// Bahçe çiti stilleri görünüş / kesitte (#215): dolu gövdeler taş derzi / tuğla sırası, açık çitler dikme + çıta / tel / ferforje
function fenceElevSvg(p, X, Y, st, C, mode) {
  const fs = p.fs, sp = FENCE_SPEC[fs], x0 = X(p.s0), x1 = X(p.s1), yt = Y(p.z1), yb = Y(p.z0), wd = x1 - x0, H = yb - yt;
  const cad = mode === 'cad', fill = c => cad ? C.bg : (p.color || c), pth = (d, wdt) => d ? `<path d="${d}" stroke="${st}" stroke-width="${wdt}" fill="none"/>` : '';
  const rect = (x, y, w, h, f, sw = 1.4) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" stroke="${st}" stroke-width="${sw}"/>`;
  const postXs = () => { if (!sp.post) return []; const n = Math.max(1, Math.round(wd / sp.post)), o = []; for (let i = 0; i <= n; i++) o.push(x0 + wd * i / n); return o; };
  const courses = (ya, yb2, rowH, brickW) => { let d = ''; for (let y = yb2 - rowH, r = 0; y > ya + 1; y -= rowH, r++) d += `M${x0} ${y}H${x1}`;
    if (brickW) for (let y = yb2, r = 0; y > ya + 1; y -= rowH, r++) for (let x = x0 + (r & 1 ? brickW / 2 : brickW); x < x1 - 1; x += brickW) d += `M${x} ${y}V${Math.max(ya, y - rowH)}`;
    return d; };
  let s = '';
  if (fs === 'stone') s = rect(x0, yt, wd, H, fill(C.stone), 1.6) + pth(courses(yt + 6, yb, 25, 40), 0.6) + pth(`M${x0} ${yt + 6}H${x1}`, 1.2);
  else if (fs === 'brick') { s = rect(x0, yt, wd, H, fill(C.bg), 1.6) + pth(courses(yt + 6, yb, 15, 0), 0.4) + pth(`M${x0} ${yt + 6}H${x1}`, 1.2);
    for (const x of postXs()) s += rect(x - 19, yt - 6, 38, H + 6, fill(C.bg), 1.4); }
  else if (fs === 'iron') { const b = Math.min(sp.base, H * 0.45), yB = yb - b; let d = '';
    for (let x = x0 + 12; x < x1 - 1; x += 12) d += `M${x} ${yt + 4}V${yB}`;
    s = rect(x0, yB, wd, b, fill(C.stone), 1.4) + pth(d, 0.8) + pth(`M${x0} ${yt + 4}H${x1}M${x0} ${yB - 10}H${x1}`, 1.6);
    for (const x of postXs()) s += rect(x - 18, yt - 4, 36, H + 4, fill(C.stone), 1.4); }
  else if (fs === 'slats') { let d = ''; for (let y = yb - 4; y > yt + 2; y -= 14) d += `M${x0} ${y}H${x1}`; s = pth(d, 1.2);
    for (const x of postXs()) s += `<line x1="${x}" y1="${yt}" x2="${x}" y2="${yb}" stroke="${st}" stroke-width="3"/>`; }
  else if (fs === 'mesh') { let d = ''; for (let x = x0 + 10; x < x1; x += 10) d += `M${x} ${yt}V${yb}`; for (let y = yb - 10; y > yt; y -= 10) d += `M${x0} ${y}H${x1}`;
    s = rect(x0, yt, wd, H, 'none', 1.2) + pth(d, 0.3); for (const x of postXs()) s += `<line x1="${x}" y1="${yt}" x2="${x}" y2="${yb}" stroke="${st}" stroke-width="2.2"/>`; }
  else { const n = Math.max(1, Math.round(wd / 30)), k = wd / n; let d = `M${x0} ${yb}V${yt + 8}`; // yeşil çit: yuvarlak tepeli dolu gövde
    for (let i = 0; i < n; i++) d += `A${k / 2} 8 0 0 1 ${x0 + k * (i + 1)} ${yt + 8}`;
    s = `<path d="${d}V${yb}Z" fill="${fill(C.grass)}" stroke="${st}" stroke-width="1.4"/>`; }
  return s;
}
// Çizimi kağıda veya canlı düzenleyiciye bas. opts: { mode: '2d'|'cad', live: false, showFurn: true }
// Katmanlı kesit bantları (#236): her katman gerçek kalınlığıyla, rengi ve deseniyle (duvar: s yönünde, döşeme: z yönünde, çatı: eğimli üst çizgiden aşağı)
function compHatchDefs(C) {
  const k = C.sub, p = (id, w, h, body, rot) => `<pattern id="comp-${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse"${rot ? ` patternTransform="rotate(${rot})"` : ''}>${body}</pattern>`;
  return p('insul', 14, 14, `<path d="M0 7 Q3.5 0 7 7 T14 7" fill="none" stroke="${k}" stroke-width="1"/>`)
    + p('brick', 24, 12, `<path d="M0 0H24M0 6H24M0 12H24M12 0V6M6 6V12M18 6V12" fill="none" stroke="${k}" stroke-width="0.9"/>`)
    + p('concrete', 16, 16, `<circle cx="4" cy="4" r="1.2" fill="${k}"/><circle cx="12" cy="10" r="0.9" fill="${k}"/><circle cx="7" cy="14" r="0.7" fill="${k}"/>`)
    + p('dots', 10, 10, `<circle cx="5" cy="5" r="0.9" fill="${k}"/>`)
    + p('stud', 16, 16, `<path d="M0 0L16 16M16 0L0 16" fill="none" stroke="${k}" stroke-width="0.8"/>`)
    + p('wood', 14, 14, `<path d="M0 3H14M0 9H14" fill="none" stroke="${k}" stroke-width="0.9"/>`);
}
function compBandFills(l, mode, C) {
  const h = compLayerHatch(l), col = mode === 'cad' ? C.bg : compLayerCol(l);
  return { col, pat: h && h !== 'solid' && h !== 'none' ? 'url(#comp-' + h + ')' : null };
}
function compBandsSvg(p, X, Y, C, mode, st) {
  const comp = p.comp; if (!Array.isArray(comp) || !comp.length) return '';
  const tot = compTotalT(comp) || 1, sw = mode === 'cad' ? 1.1 : 0.8; let o = '';
  const one = (d, l) => { const fl = compBandFills(l, mode, C); return `<path d="${d}" fill="${fl.col}" stroke="${st}" stroke-width="${sw}" stroke-linejoin="round" pointer-events="none"/>` + (fl.pat ? `<path d="${d}" fill="${fl.pat}" stroke="none" pointer-events="none"/>` : ''); };
  if (p.t === 'rcut') {
    let acc = 0;
    for (const l of comp) {
      const a0 = p.th * acc / tot; acc += (+l.t || 0); const a1 = p.th * acc / tot;
      for (const g of p.segs) o += one(`M${X(g.sA)} ${Y(g.zA - a0)}L${X(g.sB)} ${Y(g.zB - a0)}L${X(g.sB)} ${Y(g.zB - a1)}L${X(g.sA)} ${Y(g.zA - a1)}Z`, l);
    }
    return o;
  }
  const horiz = !!p.slab; let acc = 0;
  for (const l of comp) {
    const f0 = acc / tot; acc += (+l.t || 0); const f1 = acc / tot;
    if (horiz) { const za = p.z1 - (p.z1 - p.z0) * f0, zb = p.z1 - (p.z1 - p.z0) * f1; o += one(`M${X(p.s0)} ${Y(za)}H${X(p.s1)}V${Y(zb)}H${X(p.s0)}Z`, l); }
    else { const sa = p.s0 + (p.s1 - p.s0) * f0, sb = p.s0 + (p.s1 - p.s0) * f1; o += one(`M${X(sa)} ${Y(p.z1)}H${X(sb)}V${Y(p.z0)}H${X(sa)}Z`, l); }
  }
  return o;
}
// Giydirme cephe kesiti (#239): yalıtım (taramalı), hava boşluğu (kesik çizgi), panel; profil ve ankrajlar
function vfCutSvg(p, X, Y, C, mode, st) {
  const sw = mode === 'cad' ? 1.1 : 0.8, rect = (a, b, fill, extra) => '<rect x="' + X(Math.min(a, b)) + '" y="' + Y(p.z1) + '" width="' + Math.abs(b - a) + '" height="' + (p.z1 - p.z0) + '" fill="' + fill + '" ' + extra + '/>';
  const insFill = mode === 'cad' ? C.bg : (C.lt ? '#f3dc8a' : '#a68a2b'), panFill = mode === 'cad' ? C.bg : p.col;
  let o = rect(p.a, p.b, insFill, 'stroke="' + st + '" stroke-width="' + sw + '" pointer-events="none"');
  if (p.ins > 0) o += rect(p.a, p.b, 'url(#comp-insul)', 'stroke="none" pointer-events="none"');
  o += rect(p.b, p.c2, 'none', 'stroke="' + C.sub + '" stroke-width="' + sw + '" stroke-dasharray="4 3" pointer-events="none"');
  o += rect(p.c2, p.d, panFill, 'stroke="' + st + '" stroke-width="' + (sw * 1.2) + '" pointer-events="none"');
  // taşıyıcı profil (arkada, kesik çizgi) + ankraj ayakları her 60 cm
  const pf = Math.min(p.prof, p.air) * p.kk * p.dir;
  o += rect(p.c2 - pf, p.c2, 'none', 'stroke="' + st + '" stroke-width="' + sw + '" stroke-dasharray="2 2" opacity="0.7" pointer-events="none"');
  let d = '';
  for (let z = p.z0 + 30; z < p.z1 - 10; z += 60) d += 'M' + X(p.a) + ' ' + Y(z) + 'H' + X(p.c2 - pf) + 'v-3h' + (pf ? X(p.c2) - X(p.c2 - pf) : 0);
  if (d) o += '<path d="' + d + '" stroke="' + st + '" stroke-width="' + (sw * 1.6) + '" fill="none" pointer-events="none"/>';
  return o;
}
function archSvg(spec, title, opts) {
  opts = opts || {};
  const mode = opts.mode === 'cad' ? 'cad' : '2d', live = !!opts.live, showFurn = opts.showFurn !== false;
  const C = pal(!live), { prims, levels } = archPrims(spec), st = mode === 'cad' ? C.wall : C.text;
  const geo = prims.filter(p => p.t !== 'label' && (showFurn || p.t !== 'furn' || p.struct));
  if (!geo.length) return null;
  let s0 = Math.min(...geo.map(p => p.s0)), s1 = Math.max(...geo.map(p => p.s1));
  const M = 90, LM = 170, w = Math.round(s1 - s0 + LM + M), zBot = -groundP(P).plinth;
  // toprak profili (#149): kesitte kesit çizgisi boyunca arazi kotu, görünüşte bakış yönündeki en yüksek toprak; arazi yoksa düz
  const tObj = terrainObj(), eL = live ? s0 - 150 : s0 - 40, eR = live ? s1 + 150 : s0 + w - 20 - LM, nU = { x: -spec.n.y, y: spec.n.x };
  const iv = []; // kazılar [s0, s1, taban]
  if (spec.cut) for (const c of groundCuts(true)) for (const [a, b] of lineCutIntervals(c.pts, spec.O, nU)) if (b - a > 0.5) iv.push([a, b, c.bot]);
  const dR = (() => { if (!tObj || spec.cut) return null; const b = tObj.box, ds = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(([x, y]) => (x - spec.O.x) * spec.n.x + (y - spec.O.y) * spec.n.y); return [Math.min(...ds), Math.max(...ds)]; })();
  const prof = s => {
    if (!tObj) return zBot;
    const px = spec.O.x + nU.x * s, py = spec.O.y + nU.y * s;
    if (!dR) return terrainZ(px, py);
    let m = -Infinity; for (let k = 0; k <= 32; k++) { const d = dR[0] + (dR[1] - dR[0]) * k / 32; m = Math.max(m, terrainZ(px + spec.n.x * d, py + spec.n.y * d)); } return m;
  };
  const step = tObj ? Math.max(25, (eR - eL) / 220) : eR - eL, ss = new Set([eL, eR]);
  for (let x = eL; x < eR; x += step) ss.add(x);
  for (const q of iv) for (const x of [q[0], q[1]]) if (x > eL && x < eR) { ss.add(x - 0.01); ss.add(x + 0.01); }
  const smp = [...ss].sort((a, b) => a - b).map(s => { const g = prof(s), e = iv.find(q => q[0] <= s && q[1] >= s); return { s, g, top: e ? Math.min(g, e[2]) : g, exc: !!e }; });
  const zTop = Math.max(...geo.map(p => p.z1), ...smp.map(q => q.g + 20)), zLow = Math.min(zBot - 60, ...geo.map(p => p.z0 - 40), ...smp.map(q => q.top - 60)); // zLow: bodrum katlar ve toprak taraması (#148) toprak çizgisinin altına iner
  const h = Math.round(zTop - zLow + M * 2 + 70);
  const X = live ? (s => s) : (s => s - s0 + LM);
  const Y = live ? (z => -z) : (z => zTop - z + M);
  const attr = (id, kind) => live && id ? ` data-arch-id="${esc(id)}" data-arch-kind="${esc(kind)}" style="cursor:pointer"` : '';
  const defs = (typeof compHatchDefs === 'function' ? compHatchDefs(C) : '') + `<pattern id="arch-cut-hatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="12" height="12" fill="${C.bg}"/><line x1="0" y1="0" x2="0" y2="12" stroke="${st}" stroke-width="1.6"/></pattern><pattern id="earthH" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="22" stroke="${C.sub}" stroke-width="1"/><circle cx="11" cy="6" r="1.1" fill="${C.sub}"/><circle cx="15" cy="16" r="0.8" fill="${C.sub}"/></pattern>`;
  let out = '';
  /* toprak (#148): toprak çizgisinin altı arka plan + tarama; görünüşte ve kesitte arkadaki yüzlerin üstüne, kesilen bantların
     altına çizilir (toprağın arkası görünmez). Kesitte kazıların (bodrum / çukur) içi açık kalır, tabanlarının altı taranır. */
  const ePath = 'M' + X(eL) + ' ' + Y(zLow) + smp.map(q => 'L' + X(q.s).toFixed(1) + ' ' + Y(q.top).toFixed(1)).join('') + 'L' + X(eR) + ' ' + Y(zLow) + 'Z'; // solda kot yazıları açık kalır
  const earth = `<path d="${ePath}" fill="${C.bg}" pointer-events="none"/><path d="${ePath}" fill="url(#earthH)" pointer-events="none"/>`;
  // kat kotları: kesikli seviye çizgisi + ▼ işareti + ±0.00
  const lvX0 = live ? s0 - 150 : LM - 120, lvX1 = live ? s1 + 140 : w - M / 2;
  for (const lv of levels) {
    if (lv.z > zTop + 1) continue;
    const y = Y(lv.z);
    const flAttr = live && lv.floorIdx != null ? ` data-arch-floor="${lv.floorIdx}" style="cursor:pointer"` : '';
    out += `<g${flAttr}><line x1="${lvX0}" y1="${y}" x2="${lvX1}" y2="${y}" stroke="${C.sub}" stroke-width="1" stroke-dasharray="14 6 3 6"/>`;
    out += `<path d="M${lvX0 + 10} ${y - 14}L${lvX0 + 24} ${y}L${lvX0 + 38} ${y - 14}Z" fill="${C.sub}"/>`;
    out += `<text x="${lvX0 + 2}" y="${y - 20}" font-size="17" font-weight="700" fill="${C.text}" font-family="Segoe UI,sans-serif">${fmtLevel(lv.z)}</text>`;
    out += `<text x="${lvX0 + 2}" y="${y + 20}" font-size="13" fill="${C.sub}" font-family="Segoe UI,sans-serif">${esc(lv.name)}</text></g>`;
  }
  // uzaktan yakına: yüzler (duvar, döşeme, çatı, mobilya), sonra kesilenler, en son etiketler
  const faces = prims.filter(p => p.t === 'face' || p.t === 'rpoly' || ((showFurn || p.struct) && p.t === 'furn')).sort((a, b) => b.depth - a.depth);
  for (const p of faces) {
    if (p.t === 'rpoly') {
      const rf = mode === 'cad' ? C.bg : (p.color || C.gMin);
      out += `<polygon${attr(p.id, 'furn')} points="${p.pts.map(q => X(q.s) + ',' + Y(q.z)).join(' ')}" fill="${rf}" stroke="${st}" stroke-width="${mode === 'cad' ? 1.2 : 1.3}" stroke-linejoin="round"/>`;
      continue;
    }
    if (p.t === 'furn') {
      const x0 = X(p.s0), yt = Y(p.z1), wd = p.s1 - p.s0, ht = p.z1 - p.z0;
      const ff = mode === 'cad' ? C.bg : (p.color || C.gMin), fop = mode === 'cad' ? '' : ' fill-opacity="0.72"';
      let fsvg = `<rect x="${x0}" y="${yt}" width="${wd}" height="${ht}" fill="${ff}"${fop} stroke="${st}" stroke-width="${mode === 'cad' ? 1 : 1.2}"/>`;
      if (p.k === 'stairs' && ht > 20) {
        const nSt = Math.max(2, Math.min(24, Math.round(ht / 18)));
        let stp = ''; for (let k = 1; k < nSt; k++) { const yy = yt + ht * k / nSt; stp += `M${x0} ${yy}H${x0 + wd}`; }
        fsvg += `<path d="${stp}" stroke="${st}" stroke-width="0.6" stroke-opacity="0.65" fill="none"/>`;
      } else if ((p.type === 'column' || p.type === 'colSq') && p.colStyle && p.colStyle !== 'plain' && ht > 20) {
        // kaideli / başlıklı / yivli kolonlar (#248): düz kolonda ekstra kaide çizgisi yok
        const ph = Math.min(ht * 0.12, Math.max(8, ht * 0.05));
        if (p.colStyle === 'plinth' || p.colStyle === 'base' || p.colStyle === 'fluted') {
          fsvg += `<line x1="${x0}" y1="${yt + ht - ph}" x2="${x0 + wd}" y2="${yt + ht - ph}" stroke="${st}" stroke-width="0.8"/>`;
        }
        if (p.colStyle === 'plinth' || p.colStyle === 'fluted') {
          fsvg += `<line x1="${x0}" y1="${yt + ph}" x2="${x0 + wd}" y2="${yt + ph}" stroke="${st}" stroke-width="0.8"/>`;
        }
        if (p.colStyle === 'fluted' && wd > 10) {
          let fl = ''; for (let k = 1; k <= 3; k++) { const xx = x0 + wd * k / 4; fl += `M${xx} ${yt + ph}V${yt + ht - ph}`; }
          fsvg += `<path d="${fl}" stroke="${st}" stroke-width="0.5" stroke-opacity="0.55" fill="none"/>`;
        }
      }
      out += `<g${attr(p.id, 'furn')}>${p.name ? `<title>${esc(p.name)}</title>` : ''}${fsvg}</g>`;
      continue;
    }
    if (p.gate) { out += gateElevSvg(p, X, Y, st, C, mode, attr(p.id, 'op')); continue; }
    if (p.rail) { out += railElevSvg(p, X, Y, st, C, mode, attr(p.id, 'wall')); continue; }
    const fill = mode === 'cad'
      ? C.bg
      : (p.slab ? (p.color || C.gMin) : p.curtain ? C.glass : (p.color || (C.lt ? '#f5f1e8' : '#1e293b')));
    const fop = mode === '2d' && p.curtain ? ' fill-opacity="0.55"' : '';
    const wAttr = attr(p.id, p.kind || 'wall');
    if (p.top) {
      const tp = p.top.map(q => ({ s: clamp(q.s, p.s0, p.s1), z: q.z })).sort((a, b) => a.s - b.s);
      out += `<polygon${wAttr} points="${[[p.s0, p.z0], [p.s1, p.z0], ...tp.reverse().map(q => [q.s, q.z])].map(([a, b]) => X(a) + ',' + Y(b)).join(' ')}" fill="${fill}"${fop} stroke="${st}" stroke-width="1.6" stroke-linejoin="round"/>`;
    } else {
      out += `<rect${wAttr} x="${X(p.s0)}" y="${Y(p.z1)}" width="${p.s1 - p.s0}" height="${p.z1 - p.z0}" fill="${fill}"${fop} stroke="${st}" stroke-width="1.6"/>`;
    }
    if (p.curtain && (p.mulF ? p.mulF.length : p.mulN > 1)) {
      let md = ''; const span = p.s1 - p.s0;
      const topAt = s => {
        if (!p.top || !p.top.length) return p.z1;
        const tp = p.top.slice().sort((a, b) => a.s - b.s);
        if (s <= tp[0].s) return tp[0].z;
        for (let i = 1; i < tp.length; i++) if (s <= tp[i].s) { const a = tp[i - 1], b = tp[i]; return b.s > a.s ? a.z + (b.z - a.z) * (s - a.s) / (b.s - a.s) : b.z; }
        return tp[tp.length - 1].z;
      };
      const msL = p.mulF ? p.mulF.map(f => p.sA + (p.sB - p.sA) * f) : Array.from({ length: p.mulN - 1 }, (_, m) => p.s0 + span * (m + 1) / p.mulN);
      for (const ms of msL) { const mx = X(ms); md += `M${mx} ${Y(topAt(ms))}V${Y(p.z0)}`; }
      if (md) out += `<path d="${md}" stroke="${st}" stroke-width="${mode === 'cad' ? 0.9 : 1.1}" fill="none" pointer-events="none"/>`;
    }
    if (p.curtain && p.transoms && p.transoms.length) {
      let td = '';
      for (const tr of p.transoms) td += `M${X(tr.s0)} ${Y(tr.z)}H${X(tr.s1)}`;
      if (td) out += `<path d="${td}" stroke="${st}" stroke-width="${mode === 'cad' ? 0.9 : 1.1}" fill="none" pointer-events="none"/>`;
    }
    for (const hh of p.holes || []) {
      const win = hh.type === 'window', x = X(hh.s0), y = Y(hh.z1), ww = hh.s1 - hh.s0, hgt = hh.z1 - hh.z0;
      const opFill = mode === 'cad'
        ? C.bg
        : (win ? C.glass : hh.type === 'arch' ? C.bg : (hh.mat === 'glass' ? C.glass : (hh.color || (C.lt ? '#e7d8bf' : '#334155'))));
      const fCol = mode === 'cad' ? st : (hh.frameCol || st);
      let hsvg = `<rect x="${x}" y="${y}" width="${ww}" height="${hgt}" fill="${opFill}" stroke="${fCol}" stroke-width="1.3"/>`;
      if (win) hsvg += `<path d="M${x + ww / 2} ${y}V${y + hgt}M${x} ${y + hgt * 0.35}H${x + ww}" stroke="${fCol}" stroke-width="0.9" fill="none"/>`;
      else if (hh.type === 'double') hsvg += `<line x1="${x + ww / 2}" y1="${y}" x2="${x + ww / 2}" y2="${y + hgt}" stroke="${fCol}" stroke-width="1.1"/><rect x="${x + ww * 0.08}" y="${y + hgt * 0.08}" width="${ww * 0.36}" height="${hgt * 0.84}" fill="none" stroke="${C.sub}" stroke-width="0.8"/><rect x="${x + ww * 0.56}" y="${y + hgt * 0.08}" width="${ww * 0.36}" height="${hgt * 0.84}" fill="none" stroke="${C.sub}" stroke-width="0.8"/>`;
      else if (hh.type === 'slide') hsvg += `<line x1="${x + ww / 2}" y1="${y}" x2="${x + ww / 2}" y2="${y + hgt}" stroke="${fCol}" stroke-width="1.1"/><path d="M${x + ww * 0.28} ${y + hgt * 0.5}h${ww * 0.14}M${x + ww * 0.72} ${y + hgt * 0.5}h${-ww * 0.14}" stroke="${st}" stroke-width="1.2" fill="none"/>`;
      else if (hh.type !== 'arch') hsvg += `<rect x="${x + ww * 0.12}" y="${y + hgt * 0.08}" width="${ww * 0.76}" height="${hgt * 0.84}" fill="none" stroke="${C.sub}" stroke-width="0.8"/><circle cx="${x + ww * (hh.flip ? 0.2 : 0.8)}" cy="${y + hgt * 0.52}" r="2.5" fill="${st}"/>`;
      out += `<g${attr(hh.id, 'op')}>${hsvg}</g>`;
    }
  }
  out += earth; // toprak: arkadaki yüzlerin üstünde, kesilen bantların altında
  for (const p of prims.filter(p => p.t === 'cut')) {
    const cFill = mode === 'cad' ? (p.curtain ? C.bg : 'url(#arch-cut-hatch)') : (p.curtain ? C.glass : C.wall);
    const cStroke = mode === 'cad' ? st : C.wall;
    out += `<rect${attr(p.id, p.kind || 'wall')} x="${X(p.s0)}" y="${Y(p.z1)}" width="${p.s1 - p.s0}" height="${p.z1 - p.z0}" fill="${cFill}" stroke="${cStroke}" stroke-width="${mode === 'cad' ? 1.8 : 1}"/>`;
    if (p.comp && !p.curtain) out += compBandsSvg(p, X, Y, C, mode, cStroke);
    if (p.curtain && p.trZs && p.trZs.length) {
      let td = '';
      for (const z of p.trZs) if (z > p.z0 + 1 && z < p.z1 - 1) td += `M${X(p.s0)} ${Y(z)}H${X(p.s1)}`;
      if (td) out += `<path d="${td}" stroke="${cStroke}" stroke-width="${mode === 'cad' ? 1.4 : 1.6}" fill="none" pointer-events="none"/>`;
    }
  }
  for (const p of prims.filter(p => p.t === 'vfcut')) out += `<g${attr(p.id, 'wall')}>${vfCutSvg(p, X, Y, C, mode, mode === 'cad' ? st : C.wall)}</g>`;
  for (const p of prims.filter(p => p.t === 'rcut')) out += `<g${attr(p.id, 'furn')}>${compBandsSvg(p, X, Y, C, mode, mode === 'cad' ? st : C.wall)}</g>`;
  for (const p of prims.filter(p => p.t === 'glass')) {
    out += `<rect${attr(p.id, 'op')} x="${X(p.s0) + (p.s1 - p.s0) * 0.4}" y="${Y(p.z1)}" width="${(p.s1 - p.s0) * 0.2}" height="${p.z1 - p.z0}" fill="${mode === 'cad' ? C.bg : C.glass}" stroke="${st}" stroke-width="0.8"/>`;
  }
  for (const p of prims.filter(p => p.t === 'label')) out += `<text x="${X(p.s)}" y="${Y(p.z)}" text-anchor="middle" font-size="20" font-weight="600" fill="${C.text}" stroke="${C.halo}" stroke-width="4" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">${esc(p.text)}</text>`;
  // zemin çizgisi + başlık + 2 m ölçek çubuğu
  const gX0 = live ? s0 - 170 : LM - 130, gX1 = live ? s1 + 170 : w - 20;
  if (!tObj) out += `<line x1="${gX0}" y1="${Y(zBot)}" x2="${gX1}" y2="${Y(zBot)}" stroke="${st}" stroke-width="${live ? 4 : 5}" pointer-events="none"/>`;
  else { let d = 'M' + gX0 + ' ' + Y(smp[0].g).toFixed(1), pen = true; for (const q of smp) { if (q.exc) { pen = false; continue; } d += (pen ? 'L' : 'M') + X(q.s).toFixed(1) + ' ' + Y(q.g).toFixed(1); pen = true; } out += `<path d="${d}" fill="none" stroke="${st}" stroke-width="${live ? 4 : 5}" stroke-linejoin="round" pointer-events="none"/>`; } // eğimli toprak çizgisi, kazıda kesilir
  if (live) {
    return { svg: '', inner: out, defs, w: Math.max(200, s1 - s0), h: Math.max(200, zTop - zLow), s0, s1, zLow, zTop, prims, levels, mode };
  }
  const ty = h - 30;
  out += `<text x="${LM}" y="${ty}" font-size="24" font-weight="700" fill="${C.text}" font-family="Segoe UI,sans-serif">${esc(title)}</text>`;
  out += `<text x="${LM}" y="${ty + 22}" font-size="14" fill="${C.sub}" font-family="Segoe UI,sans-serif">${esc(P.name)} · ${mode.toUpperCase()} · ${new Date().toLocaleDateString()}</text>`;
  const sbS = scaleBarSpec(), bx = w - M / 2 - 200;
  out += `<g font-family="Segoe UI,sans-serif" font-size="13" fill="${C.text}"><rect x="${bx}" y="${ty - 10}" width="${sbS.len / 2}" height="8" fill="${st}"/><rect x="${bx + sbS.len / 2}" y="${ty - 10}" width="${sbS.len / 2}" height="8" fill="#fff" stroke="${st}"/><text x="${bx}" y="${ty + 12}">0</text><text x="${bx + sbS.len / 2}" y="${ty + 12}" text-anchor="middle">${sbS.mid}</text><text x="${bx + sbS.len}" y="${ty + 12}" text-anchor="end">${sbS.end}</text></g>`;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>${defs}</defs><rect width="${w}" height="${h}" fill="#fff"/>${out}</svg>`, w, h, s0, s1, zLow, zTop, prims, levels, mode };
}
function elevationSpec(dir) {
  const n = ELEV_DIRS[dir]; let bb = null;
  for (const f of P.floors) { const b = contentBounds(f); if (b) bb = bb ? { x0: Math.min(bb.x0, b.x0), y0: Math.min(bb.y0, b.y0), x1: Math.max(bb.x1, b.x1), y1: Math.max(bb.y1, b.y1) } : b; }
  if (!bb) return null;
  const c = { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 }, R = Math.hypot(bb.x1 - bb.x0, bb.y1 - bb.y0) + 500;
  return { O: { x: c.x - n.x * R, y: c.y - n.y * R }, n, cut: false, crop: null };
}
function sectionSpec(sec) {
  const fr = sectionFrame(sec), u = { x: -fr.n.y, y: fr.n.x }, sb = (sec.b.x - sec.a.x) * u.x + (sec.b.y - sec.a.y) * u.y;
  return { O: fr.O, n: fr.n, cut: true, crop: [Math.min(0, sb), Math.max(0, sb)] };
}
// Görünüş / kesitte düzenleme yardımcıları (saf mantık; testler de kullanır)
function archSnapVal(v, step) {
  return step > 0 ? Math.round(v / step) * step : Math.round(v * 10) / 10;
}
function archApplyDrag(spec, drag, ds, dz, snapStep = 0) {
  if (!drag || !drag.o) return '';
  const { kind, o, orig, handle } = drag, u = { x: -spec.n.y, y: spec.n.x };
  const sn = v => archSnapVal(v, snapStep);
  const dsSn = sn(ds), dzSn = sn(dz);
  if (kind === 'op') {
    const w = drag.wall; if (!w) return '';
    const L = wallLen(w) || 1, WH = +w.h || drag.floorH || 270, uProj = drag.uProj || 0;
    o.d = orig.d; o.w = orig.w; o.h = orig.h; o.sill = orig.sill;
    if (!handle) {
      if (Math.abs(uProj) > 0.15) {
        const dRaw = orig.d + ds / uProj;
        o.d = clamp(sn(dRaw), Math.min(orig.w / 2, L / 2), Math.max(L - orig.w / 2, L / 2));
      }
      o.sill = clamp(sn(orig.sill + dz), 0, Math.max(0, WH - orig.h));
    } else if (handle === 'opL' || handle === 'opR') {
      if (Math.abs(uProj) > 0.15) {
        const absU = Math.abs(uProj), halfS = (orig.w / 2) * absU, sC = drag.sCenter || 0;
        const s0 = sC - halfS, s1 = sC + halfS, minS = 20 * absU;
        let ns0 = s0, ns1 = s1, nw = orig.w;
        if (handle === 'opL') {
          ns0 = Math.min(s1 - minS, s0 + ds);
          nw = clamp(sn((s1 - ns0) / absU), 20, L);
          ns0 = s1 - nw * absU;
        } else {
          ns1 = Math.max(s0 + minS, s1 + ds);
          nw = clamp(sn((ns1 - s0) / absU), 20, L);
          ns1 = s0 + nw * absU;
        }
        const nsC = (ns0 + ns1) / 2;
        o.w = nw;
        o.d = clamp(orig.d + (nsC - sC) / uProj, nw / 2, L - nw / 2);
      }
    } else if (handle === 'opT') {
      o.h = clamp(sn(orig.h + dz), 20, Math.max(20, WH - orig.sill));
    } else if (handle === 'opB') {
      const top = orig.sill + orig.h;
      o.sill = clamp(sn(orig.sill + dz), 0, Math.max(0, top - 20));
      o.h = Math.max(20, top - o.sill);
    }
    return `w: ${Math.round(o.w)} · h: ${Math.round(o.h)} · sill: ${Math.round(o.sill)} cm`;
  }
  if (kind === 'wall') {
    const wallMax = typeof WALL_ELEV_MAX === 'number' ? WALL_ELEV_MAX : 500;
    const origElev = +orig.elev || 0;
    o.a = { x: orig.a.x, y: orig.a.y }; o.b = { x: orig.b.x, y: orig.b.y };
    o.h = orig.h; if (orig.elev != null) o.elev = orig.elev; else delete o.elev;
    if (drag.conn) for (const c of drag.conn) c.w[c.k] = { x: c.orig.x, y: c.orig.y };
    if (drag.ops) for (const op of drag.ops) { op.o.d = op.d; }
    for (const k of ['tr', 'trN', 'trY']) { if (orig[k] != null) o[k] = Array.isArray(orig[k]) ? orig[k].slice() : orig[k]; else delete o[k]; }
    if (typeof handle === 'string' && handle.startsWith('tr:')) {
      // bir yatay profili taşı: eşit aralıklı profiller o anki kotlarıyla serbest listeye (trY) döner, komşularını geçemez
      const H = +orig.h || 270, ys = curtainTransoms(orig, H).slice(), i = +handle.slice(3);
      if (!(i >= 0 && i < ys.length)) return '';
      const lo = i ? ys[i - 1] + 5 : 10, hi = i < ys.length - 1 ? ys[i + 1] - 5 : H - 10;
      ys[i] = Math.round(clamp(sn(ys[i] + dz), Math.min(lo, ys[i]), Math.max(hi, ys[i])) * 10) / 10;
      delete o.tr; delete o.trN; o.trY = cleanTrY(ys) || ys;
      return `${L('Yatay profil', 'Transom')} ${i + 1}: ${fmtLen(ys[i])} · ${L('alt', 'below')} ${fmtLen(ys[i] - (i ? ys[i - 1] : 0))} · ${L('üst', 'above')} ${fmtLen((i < ys.length - 1 ? ys[i + 1] : H) - ys[i])}`;
    }
    if (handle === 'wTop') {
      o.h = clamp(sn(orig.h + dz), 50, 800);
      delete o.top;
    } else if (handle === 'wBot') {
      const top = origElev + orig.h;
      const ne = clamp(sn(origElev + dz), -wallMax, Math.min(wallMax, top - 50));
      if (ne) o.elev = ne; else delete o.elev;
      o.h = clamp(top - ne, 50, 800);
      delete o.top;
    } else if (handle === 'wL' || handle === 'wR') {
      const L0 = dist(orig.a, orig.b) || 1;
      const sA = (orig.a.x - spec.O.x) * u.x + (orig.a.y - spec.O.y) * u.y;
      const sB = (orig.b.x - spec.O.x) * u.x + (orig.b.y - spec.O.y) * u.y;
      const ek = (handle === 'wL') === (sA <= sB) ? 'a' : 'b', fk = ek === 'a' ? 'b' : 'a';
      const ux = (orig[ek].x - orig[fk].x) / L0, uy = (orig[ek].y - orig[fk].y) / L0;
      const dirU = ux * u.x + uy * u.y;
      if (Math.abs(dirU) > 0.2) {
        const newL = Math.max(20, sn(L0 + ds / dirU));
        const np = { x: Math.round((orig[fk].x + ux * newL) * 100) / 100, y: Math.round((orig[fk].y + uy * newL) * 100) / 100 };
        o[ek] = { x: np.x, y: np.y };
        if (drag.conn) for (const c of drag.conn) if (c.end === ek) c.w[c.k] = { x: np.x, y: np.y };
        if (drag.ops) for (const op of drag.ops) {
          const mw = op.w, L1 = dist(mw.a, mw.b) || 1;
          let nd = op.d;
          if ((mw === o && ek === 'a') || (op.end === ek && op.k === 'a')) nd += L1 - op.L0;
          op.o.d = clamp(nd, Math.min(op.o.w / 2, L1 / 2), Math.max(L1 - op.o.w / 2, L1 / 2));
        }
      }
    } else {
      const dx = Math.round(u.x * dsSn * 100) / 100, dy = Math.round(u.y * dsSn * 100) / 100;
      o.a = { x: orig.a.x + dx, y: orig.a.y + dy };
      o.b = { x: orig.b.x + dx, y: orig.b.y + dy };
      if (drag.conn) for (const c of drag.conn) c.w[c.k] = { x: c.orig.x + dx, y: c.orig.y + dy };
      if (drag.ops) for (const op of drag.ops) if (op.w !== o) {
        const L1 = dist(op.w.a, op.w.b) || 1;
        let nd = op.d;
        if (op.k === 'a') nd += L1 - op.L0;
        op.o.d = clamp(nd, Math.min(op.o.w / 2, L1 / 2), Math.max(L1 - op.o.w / 2, L1 / 2));
      }
      const ne = clamp(sn(origElev + dz), -wallMax, wallMax);
      if (ne) o.elev = ne; else delete o.elev;
    }
    return `L: ${Math.round(dist(o.a, o.b))} · h: ${Math.round(o.h)} · elev: ${Math.round(+o.elev || 0)} cm`;
  }
  if (kind === 'furn') {
    const fMax = typeof FURN_ELEV_MAX === 'number' ? FURN_ELEV_MAX : 500;
    const origElev = +orig.elev || 0;
    o.x = orig.x; o.y = orig.y; o.h = orig.h;
    if (orig.elev != null) o.elev = orig.elev; else delete o.elev;
    if (orig.mount) o.mount = orig.mount;
    if (handle === 'fTop') {
      o.h = clamp(sn(orig.h + dz), 5, 800);
    } else {
      o.x = Math.round((orig.x + u.x * dsSn) * 100) / 100;
      o.y = Math.round((orig.y + u.y * dsSn) * 100) / 100;
      const ne = clamp(sn(origElev + dz), -fMax, fMax);
      if (ne) o.elev = ne; else delete o.elev;
      if (Math.abs(dz) > 0.5) delete o.mount;
    }
    return `h: ${Math.round(o.h)} · elev: ${Math.round(+o.elev || 0)} cm`;
  }
  if (kind === 'slab') {
    const origOff = +orig.off || 0, origT = +orig.t || 20;
    if (handle === 'sBot') {
      o.t = clamp(sn(origT - dz), 5, 200);
    } else {
      o.off = clamp(sn(origOff + dz), -200, 200);
    }
    return `t: ${Math.round(o.t)} · off: ${Math.round(+o.off || 0)} cm`;
  }
  return '';
}
function archPlaceOpAt(spec, prims, s, z, def, snapStep = 0) {
  if (!def || !prims) return null;
  const sn = v => archSnapVal(v, snapStep);
  const hits = prims.filter(p => p.t === 'face' && p.kind === 'wall' && !p.rail && Math.abs(p.uProj || 0) > 0.2 && s >= p.s0 && s <= p.s1 && z >= p.z0 && z <= p.z1);
  if (!hits.length) return null;
  hits.sort((a, b) => a.depth - b.depth);
  const p = hits[0], L = p.L || 1, H = p.z1 - p.z0, spanS = p.sB - p.sA;
  if (Math.abs(spanS) < 1) return null;
  const t = clamp((s - p.sA) / spanS, 0, 1);
  const d = L >= def.w ? clamp(sn(t * L), def.w / 2, L - def.w / 2) : L / 2;
  const isWin = def.id && (def.id.startsWith('window') || def.id === 'wsmall');
  const sill = isWin
    ? clamp(sn(z - p.z0 - def.h / 2), 0, Math.max(0, H - def.h))
    : (z - p.z0 < def.h * 0.85 ? 0 : clamp(sn(z - p.z0), 0, Math.max(0, H - def.h)));
  const sC = p.sA + spanS * (d / L), halfS = (def.w / 2) * Math.abs(p.uProj);
  return { floorIdx: p.floorIdx, wallId: p.id, d: d + (p.po || 0), sill, s0: sC - halfS, s1: sC + halfS, z0: p.z0 + sill, z1: p.z0 + sill + def.h };
}
function archHandleSvg(meta, selIds, zScale) {
  if (!meta || !selIds || !selIds.length) return '';
  const z = Math.max(zScale || 0.5, 0.01), hs = 5.5 / z, sw = 2 / z;
  const hnd = (s, zv, id, cur = 'pointer') => `<rect data-arch-h="${id}" x="${s - hs}" y="${-zv - hs}" width="${hs * 2}" height="${hs * 2}" fill="#fff" stroke="#f59e0b" stroke-width="${1.6 / z}" style="cursor:${cur}"/>`;
  let out = '';
  for (const id of selIds) {
    let drawn = false;
    for (const p of meta.prims) {
      if (p.t === 'face' && p.holes) {
        const hh = p.holes.find(h => h.id === id);
        if (hh) {
          out += `<rect x="${hh.s0}" y="${-hh.z1}" width="${hh.s1 - hh.s0}" height="${hh.z1 - hh.z0}" fill="#f59e0b" fill-opacity="0.18" stroke="#f59e0b" stroke-width="${sw}" pointer-events="none"/>`;
          if (selIds.length === 1) {
            const sm = (hh.s0 + hh.s1) / 2, zm = (hh.z0 + hh.z1) / 2;
            out += hnd(sm, hh.z1, 'opT', 'ns-resize') + hnd(sm, hh.z0, 'opB', 'ns-resize');
            if (Math.abs(p.uProj || 0) > 0.2) out += hnd(hh.s0, zm, 'opL', 'ew-resize') + hnd(hh.s1, zm, 'opR', 'ew-resize');
          }
          drawn = true; break;
        }
      }
      if (p.t === 'glass' && p.id === id) {
        out += `<rect x="${p.s0}" y="${-p.z1}" width="${p.s1 - p.s0}" height="${p.z1 - p.z0}" fill="#f59e0b" fill-opacity="0.22" stroke="#f59e0b" stroke-width="${sw}" pointer-events="none"/>`;
        if (selIds.length === 1) { const sm = (p.s0 + p.s1) / 2; out += hnd(sm, p.z1, 'opT', 'ns-resize') + hnd(sm, p.z0, 'opB', 'ns-resize'); }
        drawn = true; break;
      }
    }
    if (drawn) continue;
    const ms = meta.prims.filter(p => p.id === id && (p.t === 'face' || p.t === 'cut' || p.t === 'furn' || p.t === 'rpoly'));
    if (!ms.length) continue;
    const s0 = Math.min(...ms.map(p => p.s0)), s1 = Math.max(...ms.map(p => p.s1));
    const z0 = Math.min(...ms.map(p => p.z0)), z1 = Math.max(...ms.map(p => p.z1));
    const sm = (s0 + s1) / 2, zm = (z0 + z1) / 2, kind = ms[0].kind;
    out += `<rect x="${s0}" y="${-z1}" width="${s1 - s0}" height="${z1 - z0}" fill="#f59e0b" fill-opacity="0.14" stroke="#f59e0b" stroke-width="${sw}" stroke-dasharray="${6 / z} ${4 / z}" pointer-events="none"/>`;
    if (selIds.length === 1) {
      if (kind === 'wall') {
        out += hnd(sm, z1, 'wTop', 'ns-resize') + hnd(sm, z0, 'wBot', 'ns-resize');
        const wf = ms.find(p => p.t === 'face');
        if (wf && Math.abs(wf.uProj || 0) > 0.2) out += hnd(s0, zm, 'wL', 'ew-resize') + hnd(s1, zm, 'wR', 'ew-resize');
        // cam cephe yatay profilleri: her profilin en uzun görünen parçasının ortasında bir tutamaç (yukarı / aşağı sürüklenir)
        const best = new Map();
        for (const p of ms) if (p.t === 'face' && p.transoms) for (const r of p.transoms) { const b = best.get(r.i); if (!b || r.s1 - r.s0 > b.s1 - b.s0) best.set(r.i, r); }
        for (const [ti, r] of best) out += hnd((r.s0 + r.s1) / 2 + (Math.abs(r.s1 - r.s0) > 6 * hs ? 3 * hs : 0), r.z, 'tr:' + ti, 'ns-resize');
      } else if (kind === 'furn') {
        if (ms[0].t === 'furn') out += hnd(sm, z1, 'fTop', 'ns-resize');
      } else if (kind === 'slab') {
        out += hnd(sm, z1, 'sTop', 'ns-resize') + hnd(sm, z0, 'sBot', 'ns-resize');
      }
    }
  }
  return out;
}
function archState() {
  if (!ui.arch) ui.arch = { key: 'elev:south', mode: ui.outline ? 'cad' : '2d', tool: 'select', placeId: 'window', showFurn: true, view: { x: 0, y: 0, z: 0.5 }, mainView: { x: 0, y: 0, z: 0.5 }, spec: null, meta: null, drag: null, title: '' };
  if (!ui.arch.mainView) ui.arch.mainView = { x: 0, y: 0, z: 0.5 };
  return ui.arch;
}
function archSurface() {
  if (ui.modal === 'arch') {
    return { kind: 'modal', cv: $('#archCv'), defs: $('#archDefs'), world: $('#archWorld'), grid: $('#archGrid'), geo: $('#archGeo'), sel: $('#archSel'), pv: $('#archPv'), hud: $('#archHud') };
  }
  if (ui.viewElev) {
    return { kind: 'main', cv: $('#elevCv'), defs: $('#elevDefs'), world: $('#elevWorld'), grid: $('#elevGrid'), geo: $('#elevGeo'), sel: $('#elevSel'), pv: $('#elevPv'), hud: $('#elevHud') };
  }
  return null;
}
function archActiveMode() {
  const sf = archSurface();
  if (sf && sf.kind === 'main') return ui.outline ? 'cad' : '2d';
  return archState().mode === 'cad' ? 'cad' : '2d';
}
function archView(sf = archSurface()) {
  const st = archState();
  return sf && sf.kind === 'main' ? st.mainView : st.view;
}
function archCurrentSpec(key) {
  const secs = []; P.floors.forEach(f => (f.sections || []).forEach(s => secs.push(s)));
  const tabs = [...secs.map(s => ['sec:' + s.id, L('Kesit ', 'Section ') + s.name + '–' + s.name + "'"]), ...Object.keys(ELEV_DIRS).map(d => ['elev:' + d, L(...ELEV_NAMES[d])])];
  if (!tabs.some(t => t[0] === key)) key = tabs[0][0];
  const [kind, id] = key.split(':'), sec = kind === 'sec' && secs.find(s => s.id === id);
  const title = sec ? L('Kesit ', 'Section ') + sec.name + '–' + sec.name + "'" : L(...ELEV_NAMES[id]);
  const spec = sec ? sectionSpec(sec) : elevationSpec(id);
  return { key, title, spec, tabs };
}
function archGridSvg(meta, v, cv) {
  cv = cv || (archSurface() && archSurface().cv); if (!cv || !meta) return '';
  const W = cv.clientWidth || 700, H = cv.clientHeight || 480, z = Math.max(v.z || 0.5, 0.01);
  const step = 100 * z < 24 ? 500 : 100, C = pal(false);
  const x0 = Math.floor((-v.x / z) / step) * step - step, x1 = Math.ceil(((W - v.x) / z) / step) * step + step;
  const y0 = Math.floor((-v.y / z) / step) * step - step, y1 = Math.ceil(((H - v.y) / z) / step) * step + step;
  let d = '';
  for (let x = x0; x <= x1; x += step) d += `M${x} ${y0}V${y1}`;
  for (let y = y0; y <= y1; y += step) d += `M${x0} ${y}H${x1}`;
  return `<path d="${d}" stroke="${C.gMin}" stroke-width="${1 / z}" fill="none" pointer-events="none"/>`;
}
function archApplyView() {
  const sf = archSurface(); if (!sf) return;
  const st = archState(), v = archView(sf);
  if (sf.world) sf.world.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.z})`);
  if (sf.grid && st.meta) sf.grid.innerHTML = archGridSvg(st.meta, v, sf.cv);
}
function archFit() {
  const sf = archSurface(), st = archState(), m = st.meta;
  if (!sf || !sf.cv || !m) return;
  const cw = sf.cv.clientWidth || 720, ch = sf.cv.clientHeight || 480;
  const x0 = m.s0 - 170, x1 = m.s1 + 150, y0 = -(m.zTop + 40), y1 = -(m.zLow - 40);
  const bw = Math.max(x1 - x0, 200), bh = Math.max(y1 - y0, 200);
  const z = clamp(Math.min(cw / bw, ch / bh) * 0.88, 0.05, 8);
  const v = { z, x: cw / 2 - ((x0 + x1) / 2) * z, y: ch / 2 - ((y0 + y1) / 2) * z };
  if (sf.kind === 'main') st.mainView = v; else st.view = v;
  archRedraw(false);
}
function archZoomBy(factor, cx, cy) {
  const sf = archSurface(); if (!sf || !sf.cv) return;
  const v = archView(sf), r = sf.cv.getBoundingClientRect();
  const px = cx != null ? cx - r.left : (r.width || 600) / 2;
  const py = cy != null ? cy - r.top : (r.height || 400) / 2;
  const nz = clamp(v.z * factor, 0.05, 12), k = nz / v.z;
  v.z = nz; v.x = px - (px - v.x) * k; v.y = py - (py - v.y) * k;
  archRedraw(false);
}
function archPt(e) {
  const sf = archSurface(), v = archView(sf), cv = sf && sf.cv;
  if (!cv) return { s: 0, z: 0, x: 0, y: 0, sx: 0, sy: 0 };
  const r = cv.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  const x = (sx - v.x) / v.z, y = (sy - v.y) / v.z;
  return { s: x, z: -y, x, y, sx, sy };
}
function archSyncUndoBtns() {
  const u = $('#archUndo'), r = $('#archRedo');
  if (u && $('#bUndo')) u.disabled = $('#bUndo').disabled;
  if (r && $('#bRedo')) r.disabled = $('#bRedo').disabled;
}
function archSyncTopbar() {
  const st = archState(), m = $('#modal');
  if (ui.modal === 'arch' && m) {
    m.querySelectorAll('[data-arch]').forEach(b => b.classList.toggle('primary', b.dataset.arch === st.key));
    m.querySelectorAll('[data-archmode]').forEach(b => b.classList.toggle('on', b.dataset.archmode === st.mode));
    m.querySelectorAll('[data-archtool]').forEach(b => b.classList.toggle('primary', b.dataset.archtool === st.tool));
    const fb = m.querySelector('[data-archopt="furn"]'); if (fb) fb.classList.toggle('primary', !!st.showFurn);
    const cv = $('#archCv'); if (cv) cv.style.cursor = st.tool === 'place' ? 'crosshair' : (ui.space ? 'grab' : 'default');
    archSyncUndoBtns();
  }
  if (ui.viewElev) elevSyncBar();
}
function archSetMode(mode) {
  const st = archState(); st.mode = mode === 'cad' ? 'cad' : '2d';
  archSyncTopbar(); archRedraw(false);
}
function archSetTool(t) {
  const st = archState(); st.tool = t === 'place' ? 'place' : 'select';
  const sf = archSurface(); if (sf && sf.pv) sf.pv.innerHTML = '';
  archSyncTopbar();
}
function archRedraw(refit = false) {
  const sf = archSurface(); if (!sf) return;
  const st = archState(), cur = archCurrentSpec(st.key), mode = archActiveMode();
  st.key = cur.key; st.title = cur.title; st.spec = cur.spec; ui.archKey = cur.key;
  const dr = cur.spec && archSvg(cur.spec, cur.title, { mode, live: true, showFurn: st.showFurn });
  st.meta = dr || null;
  ui.archDraw = dr ? { ...dr, title: cur.title } : null;
  if (sf.kind === 'modal') {
    const dlSvg = $('#modal [data-archdl="svg"]'), dlPng = $('#modal [data-archdl="png"]');
    if (dlSvg) dlSvg.disabled = !dr;
    if (dlPng) dlPng.disabled = !dr;
  } else {
    elevBuildTabs(false, cur);
    elevSyncBar();
  }
  if (!dr) {
    if (sf.defs) sf.defs.innerHTML = '';
    if (sf.grid) sf.grid.innerHTML = '';
    if (sf.geo) sf.geo.innerHTML = '';
    if (sf.sel) sf.sel.innerHTML = '';
    if (sf.hud) sf.hud.textContent = L('Çizilecek bir şey yok — önce duvar ekle.', 'Nothing to draw yet — add some walls first.');
    return;
  }
  if (refit && sf.cv) {
    const cw = sf.cv.clientWidth || 720, ch = sf.cv.clientHeight || 480;
    const x0 = dr.s0 - 170, x1 = dr.s1 + 150, y0 = -(dr.zTop + 40), y1 = -(dr.zLow - 40);
    const bw = Math.max(x1 - x0, 200), bh = Math.max(y1 - y0, 200);
    const z = clamp(Math.min(cw / bw, ch / bh) * 0.88, 0.05, 8);
    const v = { z, x: cw / 2 - ((x0 + x1) / 2) * z, y: ch / 2 - ((y0 + y1) / 2) * z };
    if (sf.kind === 'main') st.mainView = v; else st.view = v;
  }
  const v = archView(sf);
  if (sf.defs) sf.defs.innerHTML = dr.defs || '';
  archApplyView();
  if (sf.geo) sf.geo.innerHTML = dr.inner;
  if (sf.sel) sf.sel.innerHTML = archHandleSvg(dr, sel, v.z);
  if (sf.hud && !st.drag) sf.hud.textContent = `${cur.title} · ${mode === 'cad' ? 'CAD' : L('2B', '2D')} · ${F().name}`;
  if (sf.kind === 'modal') archSyncUndoBtns();
}
function archRenderProps() {
  const el = $('#archProps'); if (!el) return;
  const st = archState(), os = selObjs();
  if (!os.length) {
    const f = F();
    let h = `<h3>⚙️ ${esc(f.name)}</h3><p class="muted">${L('Bir duvar, kapı, pencere, mobilya veya döşeme seçip sürükleyerek ya da buradan düzenleyin.', 'Select a wall, door, window, furniture or slab to drag handles or edit below.')}</p>`;
    h += floorLevelHtml(f);
    h += `<h4>${L('Kat yüksekliği', 'Floor height')}</h4>` + fld(L('Duvar yüksekliği (cm)', 'Wall height (cm)'), 'floor', 'wallH', floorH(f), { min: FLOOR_H_MIN, max: FLOOR_H_MAX })
      + `<div class="row"><button class="btn sm" data-act="wallhfloor">⬆ ${L('Bu kattaki duvarlara uygula', 'Apply to walls on this floor')}</button>${f.wallH ? `<button class="btn sm" data-act="floorhreset">↺ ${P.wallH} cm</button>` : ''}</div>`;
    h += `<h4>${L('Görünüm ipuçları', 'View shortcuts')}</h4><p class="muted">${L('J: 2B / CAD · 0: Sığdır · Del: Sil · Ctrl+Z/Y: Geri/İleri · Ok tuşları: Kaydır · Boşluk+sürükle: Kaydır', 'J: 2D / CAD · 0: Fit · Del: Delete · Ctrl+Z/Y: Undo/Redo · Arrows: Nudge · Space+drag: Pan')}</p>`;
    h += hiddenPanelHtml(false);
    el.innerHTML = h; return;
  }
  const kinds = [...new Set(os.map(x => x.kind))];
  if (kinds.length > 1) {
    el.innerHTML = `<h3>${os.length} ${L('nesne seçili', 'objects selected')}</h3><div class="row"><button class="btn sm" data-act="hide">🙈 ${L('Gizle', 'Hide')}</button><button class="btn sm" data-act="del" style="color:var(--danger)">${L('🗑 Sil', '🗑 Delete')}</button></div>${hiddenPanelHtml(true)}`;
    return;
  }
  const k = kinds[0], o = os[0].o, n = os.length, lk = os.every(x => isLocked(x.o));
  const acts = (extra = '') => `<p class="muted flbadge">📍 ${L('Kat', 'Floor')}: <b>${esc(F().name)}</b></p>`
    + (lk ? `<p class="muted lockline">🔒 ${L('Kilitli: sürüklenmez. Alanlar düzenlenebilir.', 'Locked: dragging disabled. Fields still edit it.')}</p>` : '')
    + `<div class="row">${extra}<button class="btn sm${lk ? ' on' : ''}" data-act="lock">${lk ? L('🔓 Kilidi aç', '🔓 Unlock') : L('🔒 Kilitle', '🔒 Lock')}</button><button class="btn sm" data-act="hide">🙈 ${L('Gizle', 'Hide')}</button><button class="btn sm" data-act="del" style="color:var(--danger)">${L('🗑 Sil', '🗑 Delete')}</button></div>`;
  let h = `<h3>${(isEN() ? KIND_EN : KIND_TR)[k]}${n > 1 ? ` <span class="muted">(${n})</span>` : ''}</h3>`;
  if (k === 'wall') {
    if (n === 1) h += fld(L('Uzunluk (cm)', 'Length (cm)'), 'wall', 'len', wLen(o), { step: 1, min: 1 });
    h += fld(L('Kalınlık (cm)', 'Thickness (cm)'), 'wall', 't', o.t, { min: 3, max: 100 })
      + fld(L('Yükseklik (cm)', 'Height (cm)'), 'wall', 'h', o.h, { min: 50, max: 800 })
      + fld(L('Taban kotu (cm)', 'Base offset (cm)'), 'wall', 'elev', wallElev(o), { min: -WALL_ELEV_MAX, max: WALL_ELEV_MAX, step: 5 });
    if (os.some(x => wallTopOn(x.o))) h += `<div class="row"><button class="btn sm" data-act="walldetach">${L('⌂✕ Düz yap', '⌂✕ Make flat')}</button></div>`;
    h += fld(L('Duvar Tipi', 'Wall Type'), 'wall', 'wt', o.wt || 'solid', { sel: { solid: L('🧱 Dolu', '🧱 Solid'), curtain: L('🪟 Cam Cephe', '🪟 Curtain Wall'), railing: L('🛡 Korkuluk', '🛡 Railing / Balustrade'), fence: L('🌿 Bahçe çiti', '🌿 Garden Fence') } });
    if (os.every(x => x.o.wt === 'railing')) h += fld(L('Korkuluk stili', 'Railing style'), 'wall', 'rs', railStyle(o), { sel: Object.fromEntries(Object.entries(RAIL_STYLES).map(([kk, v]) => [kk, L(...v)])) });
    if (os.every(x => x.o.wt === 'fence')) h += fld(L('Çit stili', 'Fence style'), 'wall', 'fs', fenceStyle(o), { sel: Object.fromEntries(Object.entries(FENCE_STYLES).map(([kk, v]) => [kk, L(...v)])) });
    if (os.every(x => x.o.wt === 'curtain')) {
      const bays = curtainBays(o), fixed = o.mulN != null;
      const trH = +o.h || curFloorH(), rows = curtainRows(o, trH), trFixed = o.trN != null;
      h += fld(L('Dikme aralığı (cm)', 'Mullion spacing (cm)'), 'wall', 'mul', fixed ? Math.round(wLen(o) / bays) : (+o.mul || MUL_DEF), { min: 20, max: 1000, step: 10 })
        + fld(L('Ara dikme adedi', 'Intermediate mullions'), 'wall', 'mulN', bays - 1, { min: 0, max: 200, step: 1 })
        + fld(L('Yatay profil aralığı (cm)', 'Transom spacing (cm)'), 'wall', 'tr', rows > 1 ? (trFixed ? Math.round(trH / rows) : (+o.tr || Math.round(trH / rows))) : 0, { min: 0, max: 1000, step: 10 })
        + fld(L('Ara yatay profil adedi', 'Intermediate transoms'), 'wall', 'trN', rows - 1, { min: 0, max: 100, step: 1 })
        + fld(L('Yatay profil kotları', 'Transom heights') + (isImp() ? ' (ft-in)' : ' (cm)'), 'wall', 'trY', curtainTransoms(o, trH).map(y => isImp() ? fmtFtIn(y, 8) : Math.round(y * 10) / 10).join(isImp() ? '; ' : ', '), { type: 'text' })
        + `<p class="muted" style="margin:0 0 6px">${L('Yatay profilleri görünüşte yukarı / aşağı sürükleyin', 'Drag transoms up / down in the view')}</p>`
        + (Array.isArray(o.trY) && o.trY.length ? `<div class="row"><button class="btn sm" data-act="treven">↕ ${L('Eşit dağıt', 'Space evenly')}</button></div>` : '');
    }
    h += fld(L('🎨 Duvar boyası', '🎨 Wall paint'), 'wall', 'color', o.color || '#f5f1e8', { type: 'color' });
    h += `<div class="row swatches">${PAINTS.map(([c, tr, en]) => `<button class="btn sm swatch${o.color === c ? ' on' : ''}" data-act="paint" data-c="${c}" title="${L(tr, en)}" style="background:${c}"></button>`).join('')}<button class="btn sm" data-act="paint" data-c="">${L('↺ Varsayılan', '↺ Default')}</button></div>`;
    if (F().walls.length > 1 && os.every(x => x.o.h === o.h)) h += `<div class="row"><button class="btn sm" data-act="wallhfloor">⬆ ${L('Kattaki tüm duvarlara uygula', 'Apply to all walls on floor')}</button></div>`;
    h += acts();
  } else if (k === 'op') {
    h += fld(L('Tür', 'Type'), 'op', 'type', o.type, { sel: isEN() ? { door: 'Door', double: 'Double door', slide: 'Sliding', arch: 'Archway', window: 'Window' } : { door: 'Kapı', double: 'Çift kapı', slide: 'Sürgülü', arch: 'Açıklık', window: 'Pencere' } });
    h += fld(L('Genişlik (cm)', 'Width (cm)'), 'op', 'w', o.w, { min: 20, max: 500 })
      + fld(L('Yükseklik (cm)', 'Height (cm)'), 'op', 'h', o.h, { min: 20, max: 400 })
      + fld(L('Denizlik (cm)', 'Sill height (cm)'), 'op', 'sill', o.sill, { min: 0, max: 300 });
    if (o.type === 'door' || o.type === 'double' || o.type === 'slide') h += `<label class="f"><span>${L('Açık', 'Open')}</span><input type="checkbox" data-k="op" data-p="open" ${o.open ? 'checked' : ''}></label>`;
    if (isDoorOp(o)) {
      const dm = doorMat(o);
      h += fld(L('Malzeme', 'Material'), 'op', 'mat', dm, { sel: biOpts(DOOR_MATS) });
      if (dm !== 'glass') h += fld(L('Kanat rengi', 'Leaf colour'), 'op', 'color', doorLeafCol(o), { type: 'color' });
    }
    if (o.type !== 'arch') h += fld(L('Kasa rengi', 'Frame colour'), 'op', 'frameCol', o.frameCol || '#c3c1bf', { type: 'color' });
    if (o.color || o.frameCol) h += `<div class="row"><button class="btn sm" data-act="opcolreset">${L('↺ Varsayılan renkler', '↺ Default colours')}</button></div>`;
    h += acts(`<button class="btn sm" data-act="opflip">${L('↔ Yön', '↔ Flip')}</button>${o.type === 'slide' ? '' : `<button class="btn sm" data-act="opside">${L('↕ Açılış', '↕ Swing')}</button>`}`);
  } else if (k === 'furn') {
    h += fld(L('Etiket', 'Label'), 'furn', 'label', o.label || '', { type: 'text' })
      + fld(L('Genişlik (cm)', 'Width (cm)'), 'furn', 'w', o.w, { min: 5 })
      + fld(L('Derinlik (cm)', 'Depth (cm)'), 'furn', 'd', o.d, { min: 5 })
      + (isParamRoof(o) ? '' : fld(L('Yükseklik (cm)', 'Height (cm)'), 'furn', 'h', o.h, { min: 1 }))
      + fld(o.k === 'stairs' || o.k === 'ramp' ? L('Başlangıç kotu (cm)', 'Start level (cm)') : L('Yerden yükseklik (cm)', 'Height above floor (cm)'), 'furn', 'elev', furnElev(o), { min: -FURN_ELEV_MAX, max: FURN_ELEV_MAX, step: 5 })
      + fld(L('Açı (°)', 'Angle (°)'), 'furn', 'rot', o.rot, { min: 0, max: 360 })
      + fld(L('Renk', 'Color'), 'furn', 'color', o.color, { type: 'color' });
    if (isParamRoof(o) && n === 1) {
      const q = roofP(o);
      h += `<h4>${L('Çatı', 'Roof')}</h4>` + fld(L('Tür', 'Type'), 'furn', 'roofType', q.type, { sel: biOpts(ROOF_TYPES) });
      if (!q.flat) h += fld(L('Eğim (°)', 'Pitch (°)'), 'furn', 'pitch', q.pitch, { min: 1, max: ROOF_PITCH_MAX, step: 1 });
      h += fld(L('Saçak çıkıntısı (cm)', 'Eaves overhang (cm)'), 'furn', 'over', q.over, { min: 0, max: ROOF_OVER_MAX, step: 5 })
        + fld(L('Kalınlık (cm)', 'Thickness (cm)'), 'furn', 'th', q.th, { min: 2, max: 80 })
        + `<div class="row"><button class="btn sm" data-act="rooffit">⌂ ${L('Duvarlara oturt', 'Fit to walls')}</button></div>`;
    }
    h += acts(`<button class="btn sm" data-act="rot90">⟳ 90°</button><button class="btn sm" data-act="swapwd">${L('⇄ En/Boy', '⇄ Swap W/D')}</button>`);
  } else if (k === 'slab') {
    h += fld(L('Ad', 'Name'), 'slab', 'name', o.name || '', { type: 'text' })
      + fld(L('Kaplama', 'Finish'), 'slab', 'floor', o.floor || 'none', { sel: floorOpts() })
      + fld(L('Renk', 'Color'), 'slab', 'color', o.color || '#cbd5e1', { type: 'color' })
      + fld(L('Kalınlık (cm)', 'Thickness (cm)'), 'slab', 't', o.t ?? 20, { min: 5, max: 100 })
      + fld(L('Kot farkı (cm)', 'Level offset (cm)'), 'slab', 'off', o.off || 0, { min: -200, max: 200 });
    if (o.color) h += `<div class="row"><button class="btn sm" data-act="slabcolreset">${L('↺ Varsayılan renk', '↺ Default colour')}</button></div>`;
    h += acts();
  } else {
    h += acts();
  }
  h += hiddenPanelHtml(true);
  el.innerHTML = h;
}
function archStartDrag(e, handle = null, id = null) {
  const st = archState(), ro = typeof collabReadOnly === 'function' && collabReadOnly();
  if (ro) { collabViewerToast(); return; }
  const pt = archPt(e), targetId = id || sel[0], fd = targetId && findAnyFloor(targetId);
  if (!fd) return;
  if (isLocked(fd.o)) { lockToast(1); return; }
  followSelFloor(fd);
  const { kind, o, floor } = fd, spec = st.spec, u = { x: -spec.n.y, y: spec.n.x };
  const drag = { kind, o, floor, floorH: floorH(floor), handle, start: pt, sx: e.clientX, sy: e.clientY, orig: JSON.parse(JSON.stringify(o)), moved: false };
  if (kind === 'op') {
    const w = floor.walls.find(x => x.id === o.wall); if (!w) return;
    const L = wLen(w) || 1, wx = (w.b.x - w.a.x) / L, wy = (w.b.y - w.a.y) / L;
    drag.wall = w; drag.uProj = wx * u.x + wy * u.y;
    const cx = w.a.x + wx * o.d, cy = w.a.y + wy * o.d;
    drag.sCenter = (cx - spec.O.x) * u.x + (cy - spec.O.y) * u.y;
  } else if (kind === 'wall') {
    drag.conn = []; drag.ops = [];
    const seenW = new Set([o]);
    for (const ow of floor.walls) if (ow !== o) for (const k of ['a', 'b']) {
      if (dist(ow[k], o.a) < 1) drag.conn.push({ w: ow, k, end: 'a', orig: { x: ow[k].x, y: ow[k].y } });
      else if (dist(ow[k], o.b) < 1) drag.conn.push({ w: ow, k, end: 'b', orig: { x: ow[k].x, y: ow[k].y } });
    }
    for (const op of floor.ops) if (op.wall === o.id) drag.ops.push({ o: op, w: o, d: op.d, L0: wLen(o) });
    for (const c of drag.conn) if (!seenW.has(c.w)) {
      seenW.add(c.w);
      for (const op of floor.ops) if (op.wall === c.w.id) drag.ops.push({ o: op, w: c.w, d: op.d, L0: wLen(c.w), k: c.k, end: c.end });
    }
  }
  st.drag = { type: 'edit', ...drag };
}
function archBindCanvas(cv, onProps) {
  if (!cv) return;
  cv.addEventListener('wheel', e => { e.preventDefault(); archZoomBy(e.deltaY < 0 ? 1.16 : 0.86, e.clientX, e.clientY); }, { passive: false });
  cv.addEventListener('pointerdown', e => {
    const st = archState(), v = archView();
    if (e.button === 1 || ui.space) {
      e.preventDefault();
      st.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y };
      cv.style.cursor = 'grabbing'; return;
    }
    if (e.button !== 0) return;
    if (st.tool === 'place') {
      if (typeof collabReadOnly === 'function' && collabReadOnly()) { collabViewerToast(); return; }
      const pt = archPt(e), snapStep = ui.snap && !e.shiftKey ? (P.grid || 10) : 0;
      const hit = st.meta && archPlaceOpAt(st.spec, st.meta.prims, pt.s, pt.z, OPDEF[st.placeId], snapStep);
      if (!hit) { toast(L('Kapı veya pencere yerleştirmek için bir duvar yüzüne tıklayın', 'Click on a wall face to place a door or window')); return; }
      const fl = P.floors[hit.floorIdx], wall = fl && fl.walls.find(w => w.id === hit.wallId);
      if (!wall) return;
      if (isLocked(wall)) { lockToast(1); return; }
      const op = mkOp(OPDEF[st.placeId], wall, hit.d); op.sill = hit.sill;
      fl.ops.push(op); fi = hit.floorIdx; sel = [op.id];
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
      archRedraw(false); onProps();
      return;
    }
    const h = e.target.closest('[data-arch-h]');
    if (h) { e.preventDefault(); archStartDrag(e, h.dataset.archH); return; }
    const fl = e.target.closest('[data-arch-floor]');
    if (fl) {
      const idx = +fl.dataset.archFloor;
      if (P.floors[idx]) { fi = idx; sel = []; refresh(); archRedraw(false); onProps(); }
      return;
    }
    const item = e.target.closest('[data-arch-id]');
    if (item) {
      const id = item.dataset.archId, fd = findAnyFloor(id);
      if (fd) {
        followSelFloor(fd);
        sel = [id];
        render(); renderProps();
        archRedraw(false); onProps();
        archStartDrag(e, null, id);
        return;
      }
    }
    if (sel.length) { sel = []; render(); renderProps(); archRedraw(false); onProps(); }
    st.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y };
    cv.style.cursor = 'grabbing';
  });
  if (!ui._archWinBound) {
    ui._archWinBound = true;
    window.addEventListener('pointermove', e => {
      const sf = archSurface(); if (!sf || !ui.arch) return;
      const st = ui.arch, v = archView(sf);
      if (st.drag) {
        if (st.drag.type === 'pan') {
          v.x = st.drag.vx + (e.clientX - st.drag.sx);
          v.y = st.drag.vy + (e.clientY - st.drag.sy);
          archApplyView(); return;
        }
        if (st.drag.type === 'edit') {
          const pt = archPt(e), ds = pt.s - st.drag.start.s, dz = pt.z - st.drag.start.z;
          if (!st.drag.moved && Math.hypot(e.clientX - (st.drag.sx || e.clientX), e.clientY - (st.drag.sy || e.clientY)) < 2 && Math.hypot(ds, dz) * v.z < 3) return;
          st.drag.moved = true;
          const snapStep = ui.snap && !e.shiftKey ? (P.grid || 10) : 0;
          const info = archApplyDrag(st.spec, st.drag, ds, dz, snapStep);
          archRedraw(false);
          if (sf.hud && info) sf.hud.textContent = info;
          return;
        }
      }
      if (st.tool === 'place' && st.meta && sf.cv) {
        const r = sf.cv.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
        const pt = archPt(e), snapStep = ui.snap && !e.shiftKey ? (P.grid || 10) : 0;
        const hit = archPlaceOpAt(st.spec, st.meta.prims, pt.s, pt.z, OPDEF[st.placeId], snapStep);
        if (sf.pv) sf.pv.innerHTML = hit ? `<rect x="${hit.s0}" y="${-hit.z1}" width="${hit.s1 - hit.s0}" height="${hit.z1 - hit.z0}" fill="#22c55e" fill-opacity="0.25" stroke="#22c55e" stroke-width="${2 / v.z}" stroke-dasharray="${6 / v.z} ${4 / v.z}" pointer-events="none"/>` : '';
        if (sf.hud) sf.hud.textContent = hit ? `${itemName(OPDEF[st.placeId])} · d: ${Math.round(hit.d)} cm · ${L('Denizlik', 'Sill')}: ${Math.round(hit.sill)} cm` : L('Bir duvar yüzünün üzerine gelin', 'Hover over a wall face');
      }
    });
    window.addEventListener('pointerup', () => {
      const sf = archSurface(); if (!sf || !ui.arch || !ui.arch.drag) return;
      const st = ui.arch, d = st.drag; st.drag = null;
      if (sf.cv) sf.cv.style.cursor = st.tool === 'place' ? 'crosshair' : 'default';
      if (d.type === 'edit' && d.moved) {
        if (d.kind === 'furn' && isParamRoof(d.o)) cleanRoof(d.o);
        if (d.kind === 'wall') fitOpsToWall(d.floor || F(), d.o);
        commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
        archRedraw(false); if (sf.kind === 'modal') archRenderProps(); else renderProps();
      }
    });
  }
}
function archBindDom() {
  const cv = $('#archCv'), pr = $('#archProps'), ps = $('#archPlaceSel');
  if (ps) ps.onchange = () => { archState().placeId = ps.value; archSetTool('place'); };
  if (pr) {
    pr.addEventListener('input', e => { if (e.target.dataset.p && e.target.type !== 'checkbox') { applyProp(e.target, false); archRedraw(false); } });
    pr.addEventListener('change', e => { if (e.target.dataset.p) { applyProp(e.target, true); archRedraw(false); archRenderProps(); } });
    pr.addEventListener('click', e => {
      const s = e.target.closest('[data-sel]'); if (s) { sel = [s.dataset.sel]; archRedraw(false); archRenderProps(); return; }
      if (e.target.closest('[data-act]')) { onPropsClick(e); archRedraw(false); archRenderProps(); }
    });
  }
  archBindCanvas(cv, archRenderProps);
}
function elevBuildTabs(force = false, cur = null) {
  const tb = $('#elevTabs'), ps = $('#elevPlaceSel'), st = archState();
  if (tb && P) {
    cur = cur || archCurrentSpec(st.key);
    const sig = cur.tabs.map(t => t[0] + ':' + t[1]).join('|');
    if (force || tb.dataset.sig !== sig) {
      tb.dataset.sig = sig;
      tb.innerHTML = `<button class="btn sm" type="button" data-elevk="plan" title="Esc">🗺 ${L('Plan', 'Plan')}</button>` + cur.tabs.map(([k, n]) => `<button class="btn sm" type="button" data-elevk="${k}">${esc(n)}</button>`).join('');
    }
  }
  if (ps && (force || !ps.options.length)) {
    ps.innerHTML = OPENINGS.map(o => `<option value="${o.id}">${o.icon} ${esc(itemName(o))}</option>`).join('');
    ps.value = st.placeId;
  }
}
function elevSyncBar() {
  const st = archState(), tb = $('#elevTabs');
  if (tb) tb.querySelectorAll('[data-elevk]').forEach(b => b.classList.toggle('primary', b.dataset.elevk === st.key));
  if ($('#bElevMode')) $('#bElevMode').classList.toggle('primary', !!ui.outline);
  if ($('#bElevSel')) $('#bElevSel').classList.toggle('primary', st.tool === 'select');
  if ($('#bElevPlace')) $('#bElevPlace').classList.toggle('primary', st.tool === 'place');
  if ($('#bElevFurn')) $('#bElevFurn').classList.toggle('primary', !!st.showFurn);
  if ($('#elevPlaceSel')) $('#elevPlaceSel').value = st.placeId;
  if ($('#elevCv')) $('#elevCv').style.cursor = st.tool === 'place' ? 'crosshair' : (ui.space ? 'grab' : 'default');
}
function showElev(on, key = null, skipRender = false) {
  if (on && ui.view3d) show3D(false);
  const st = archState(), tabChanged = !!(key && key !== st.key), wasOff = !ui.viewElev;
  ui.viewElev = !!on;
  if (key) st.key = key;
  if (!on) {
    st.drag = null; st.tool = 'select';
    if ($('#elevPv')) $('#elevPv').innerHTML = '';
  }
  if ($('#vElev')) $('#vElev').style.display = on ? 'block' : 'none';
  syncViewSwitch(); updateTools(); syncExportTitles();
  if (on) {
    elevBuildTabs(false);
    elevSyncBar();
    archRedraw(wasOff || tabChanged);
    renderProps();
  } else if (!skipRender) {
    render(); renderProps();
  }
}
function elevBindDom() {
  if ($('#bElev')) $('#bElev').onclick = () => showElev(!ui.viewElev);
  if ($('#bElevSel')) $('#bElevSel').onclick = () => archSetTool('select');
  if ($('#bElevPlace')) $('#bElevPlace').onclick = () => archSetTool(archState().tool === 'place' ? 'select' : 'place');
  if ($('#bElevFurn')) $('#bElevFurn').onclick = () => { const st = archState(); st.showFurn = !st.showFurn; elevSyncBar(); archRedraw(false); };
  if ($('#bElevFit')) $('#bElevFit').onclick = () => archFit();
  if ($('#bElevClose')) $('#bElevClose').onclick = () => showElev(false);
  if ($('#elevPlaceSel')) $('#elevPlaceSel').onchange = () => { archState().placeId = $('#elevPlaceSel').value; archSetTool('place'); };
  if ($('#elevTabs')) $('#elevTabs').addEventListener('click', e => { const b = e.target.closest('[data-elevk]'); if (b) showElev(b.dataset.elevk !== 'plan', b.dataset.elevk === 'plan' ? null : b.dataset.elevk); });
  if ($('#bElevMode')) $('#bElevMode').onclick = () => { setOutline(!ui.outline); archRedraw(false); elevSyncBar(); };
  if ($('#bElevSvg')) $('#bElevSvg').onclick = () => archDownload('svg');
  if ($('#bElevPng')) $('#bElevPng').onclick = () => archDownload('png');
  archBindCanvas($('#elevCv'), renderProps);
}
function archKey(e) {
  const sf = archSurface(), st = archState(), ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === 'Escape') {
    if (st.drag) { st.drag = null; archRedraw(false); return; }
    if (st.tool === 'place') { archSetTool('select'); return; }
    if (sf && sf.kind === 'modal') closeModal(); else if (ui.viewElev) showElev(false);
    return;
  }
  if (e.key === ' ') { ui.space = true; e.preventDefault(); return; }
  if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (ctrl && k === 'y') { e.preventDefault(); redo(); return; }
  if (k === 'j' && !ctrl) { e.preventDefault(); if (sf && sf.kind === 'main') setOutline(!ui.outline); else archSetMode(st.mode === 'cad' ? '2d' : 'cad'); return; }
  if (k === 'v' && !ctrl) { e.preventDefault(); archSetTool('select'); return; }
  if (e.key === '0' && !ctrl) { e.preventDefault(); archFit(); return; }
  if ((e.key === '+' || e.key === '=') && !ctrl) { e.preventDefault(); archZoomBy(1.25); return; }
  if (e.key === '-' && !ctrl) { e.preventDefault(); archZoomBy(0.8); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSel(); archRedraw(false); if (sf && sf.kind === 'modal') archRenderProps(); else renderProps(); return; }
  if (e.key.startsWith('Arrow') && sel.length === 1 && st.spec) {
    e.preventDefault();
    const ro = typeof collabReadOnly === 'function' && collabReadOnly(); if (ro) { collabViewerToast(); return; }
    const fd = findAnyFloor(sel[0]); if (!fd) return;
    if (isLocked(fd.o)) { lockToast(1); return; }
    const step = e.shiftKey ? 10 : (P.grid || 1);
    const ds = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dz = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
    archStartDrag({ clientX: 0, clientY: 0 }, null, sel[0]);
    if (st.drag && st.drag.type === 'edit') {
      archApplyDrag(st.spec, st.drag, ds, dz, 0);
      st.drag = null;
      if (fd.kind === 'furn' && isParamRoof(fd.o)) cleanRoof(fd.o);
      if (fd.kind === 'wall') fitOpsToWall(fd.floor || F(), fd.o);
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
      archRedraw(false); if (sf && sf.kind === 'modal') archRenderProps(); else renderProps();
    }
  }
}
// Çizim penceresi: kesitler ve dört görünüş arasında sekme; 2B / CAD görünüm + canlı düzenleme; SVG / PNG indir
function archModal(key) {
  const st = archState(), cur = archCurrentSpec(key || st.key), fresh = ui.modal !== 'arch', tabChanged = st.key !== cur.key;
  st.key = cur.key; st.title = cur.title; st.spec = cur.spec; ui.archKey = cur.key;
  if (fresh) {
    const opOpts = OPENINGS.map(o => `<option value="${o.id}" ${st.placeId === o.id ? 'selected' : ''}>${o.icon} ${esc(itemName(o))}</option>`).join('');
    openModal(`<h2>📐 ${L('Kesit & görünüşler', 'Sections & elevations')}
        <span class="row" style="gap:6px;margin:0">
          <span class="btn-group seg-switch"><button class="btn sm${st.mode === '2d' ? ' on' : ''}" data-archmode="2d">2B</button><button class="btn sm${st.mode === 'cad' ? ' on' : ''}" data-archmode="cad">CAD</button></span>
          <button class="btn sm" data-archact="tomain" title="${L('Ana tuvalde düzenle', 'Edit on main canvas')}">↗ ${L('Ana tuval', 'Main canvas')}</button>
          <button class="btn sm" data-archdl="svg">⬇ SVG</button>
          <button class="btn sm primary" data-archdl="png">⬇ PNG</button>
          <button class="btn sm" data-close>✕</button>
        </span>
      </h2>
      <div class="arch-top">
        <div class="row arch-tabs">${cur.tabs.map(([k, n]) => `<button class="btn sm${k === cur.key ? ' primary' : ''}" data-arch="${k}">${esc(n)}</button>`).join('')}</div>
        <div class="row arch-tools">
          <button class="btn sm${st.tool === 'select' ? ' primary' : ''}" data-archtool="select" title="V">↖ ${L('Seç / Düzenle', 'Select / Edit')}</button>
          <select id="archPlaceSel" title="${L('Yerleştirilecek kapı / pencere', 'Door / window to place')}">${opOpts}</select>
          <button class="btn sm${st.tool === 'place' ? ' primary' : ''}" data-archtool="place">＋ ${L('Yerleştir', 'Place')}</button>
          <button class="btn sm${st.showFurn ? ' primary' : ''}" data-archopt="furn" title="${L('Mobilyaları göster / gizle', 'Show / hide furniture')}">🛋</button>
          <button class="btn sm" id="archUndo" data-archact="undo" title="Ctrl+Z">↶</button>
          <button class="btn sm" id="archRedo" data-archact="redo" title="Ctrl+Y">↷</button>
          <button class="btn sm" data-archact="fit" title="0">⤢</button>
        </div>
      </div>
      <div class="arch-body">
        <div class="arch-stage archview">
          <svg id="archCv" xmlns="http://www.w3.org/2000/svg"><defs id="archDefs"></defs><g id="archWorld"><g id="archGrid"></g><g id="archGeo"></g><g id="archSel"></g><g id="archPv"></g></g></svg>
          <div id="archHud"></div>
        </div>
        <aside id="archProps"></aside>
      </div>`, 'arch');
    $('#modal').classList.add('arch-modal');
    archBindDom();
  }
  archSyncTopbar();
  archRedraw(fresh || tabChanged);
  archRenderProps();
}
/* SVG → PNG (#189): tarayıcı tuvali çok büyük bulursa toBlob null döner (önceden download(null) hata atıyordu).
   O zaman ölçek yarıya indirilip yeniden denenir; en küçükte de olmazsa SVG / PDF önerilir. */
const PNG_MAX_PX = 6e7;
function svgToPng(svg, w, h, name) {
  const fail = () => toast(L('PNG oluşturulamadı: çizim çok büyük olabilir. SVG veya PDF (Yazdır) deneyin.', 'Could not create the PNG: the drawing may be too large. Try SVG or PDF (Print).'));
  const img = new Image();
  img.onload = () => {
    let sc = Math.min(3, 3200 / Math.max(w, h)) * (w < 1200 ? 1.5 : 1);
    while (sc > 0.25 && w * h * sc * sc > PNG_MAX_PX) sc /= 2;
    const tryAt = s => {
      let c = null;
      try {
        c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
        const x = c.getContext('2d'); if (!x) throw new Error('no 2d context');
        x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      } catch (e) { c = null; }
      const retry = () => (s > 0.3 ? tryAt(s / 2) : fail());
      if (!c) return retry();
      c.toBlob(b => { if (b) download(name, b); else retry(); });
    };
    tryAt(sc);
  };
  img.onerror = fail;
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
$('#modal').addEventListener('click', e => {
  if (ui.modal !== 'arch') return;
  const st = archState();
  const t = e.target.closest('[data-arch]'); if (t) { archModal(t.dataset.arch); return; }
  const m = e.target.closest('[data-archmode]'); if (m) { archSetMode(m.dataset.archmode); return; }
  const tl = e.target.closest('[data-archtool]'); if (tl) { archSetTool(tl.dataset.archtool); return; }
  const op = e.target.closest('[data-archopt="furn"]'); if (op) { st.showFurn = !st.showFurn; archSyncTopbar(); archRedraw(false); return; }
  const ac = e.target.closest('[data-archact]'); if (ac) {
    if (ac.dataset.archact === 'fit') archFit();
    else if (ac.dataset.archact === 'undo') { undo(); archRenderProps(); }
    else if (ac.dataset.archact === 'redo') { redo(); archRenderProps(); }
    else if (ac.dataset.archact === 'tomain') { const k = st.key; closeModal(); showElev(true, k); }
    return;
  }
  const d = e.target.closest('[data-archdl]'); if (d) archDownload(d.dataset.archdl);
});
// SVG / PNG indirme: açılır pencere ve ana tuval sekmesi ortak (#241)
function archDownload(fmt) {
  const st = archState(), mode = archActiveMode();
  const cur = archCurrentSpec(st.key), dr = cur.spec && archSvg(cur.spec, cur.title, { mode, live: false, showFurn: st.showFurn });
  if (!dr) return;
  const base = fname('x').replace(/\.x$/, '') + '-' + cur.title.toLowerCase().replace(/[^a-z0-9ğüşöçı]+/gi, '-') + '-' + mode;
  if (fmt === 'svg') download(base + '.svg', new Blob([dr.svg], { type: 'image/svg+xml' }));
  else svgToPng(dr.svg, dr.w, dr.h, base + '.png');
}
// 3B kesit kapakları (issue #240): kesit düzleminin kestiği duvar, döşeme, boşluk, kolon ve çatıların içi dolu (poché) kesit poligonları
const SEC_CAP_EPS = 0.17; // kırpma düzleminin +n tarafında (cm): genel clippingPlanes kapakları kesmesin
const SEC_CAP_OFF = { col: 0.15, wall: 0.17, roof: 0.19, roomSlab: 0.21, freeSlab: 0.22, slab: 0.24, plinth: 0.26 };
// Kapalı çatı yüzlerini (yerel [x,y,z]) düşey kesit düzlemiyle (Oc, n, u) kesip (s, y) düzleminde kapalı çokgen halkaları döner
function secSliceRoof(entries, o, Oc, n, u, fy) {
  const th = (+o.rot || 0) * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th), segs = [];
  const xform = poly => poly.map(p => {
    const wx = o.x + p[0] * cs - p[1] * sn, wy = o.y + p[0] * sn + p[1] * cs;
    return { s: (wx - Oc.x) * u.x + (wy - Oc.y) * u.y, d: (wx - Oc.x) * n.x + (wy - Oc.y) * n.y, y: fy + p[2] };
  });
  for (const ent of entries) {
    const loops = Array.isArray(ent[0]) && Array.isArray(ent[0][0]) ? [ent[0], ...(ent[1] || [])] : [ent];
    const hits = [];
    for (const raw of loops) {
      if (!raw || raw.length < 3) continue;
      const pts = xform(raw);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        if ((p.d >= 0) === (q.d >= 0)) continue;
        const k = p.d / (p.d - q.d);
        hits.push([p.s + (q.s - p.s) * k, p.y + (q.y - p.y) * k]);
      }
    }
    if (hits.length < 2) continue;
    let s0 = Infinity, s1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const h of hits) { if (h[0] < s0) s0 = h[0]; if (h[0] > s1) s1 = h[0]; if (h[1] < y0) y0 = h[1]; if (h[1] > y1) y1 = h[1]; }
    const ax = (s1 - s0) >= (y1 - y0) ? 0 : 1;
    hits.sort((a, b) => a[ax] - b[ax]);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      if (Math.hypot(hits[i + 1][0] - hits[i][0], hits[i + 1][1] - hits[i][1]) > 0.1) segs.push([hits[i], hits[i + 1]]);
    }
  }
  const used = new Uint8Array(segs.length), out = [], tol = 0.75;
  const near = (a, b, t = tol) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= t;
  const pick = pt => {
    let bi = -1, bend = 0, bd = tol;
    for (let j = 0; j < segs.length; j++) {
      if (used[j]) continue;
      const d0 = Math.hypot(segs[j][0][0] - pt[0], segs[j][0][1] - pt[1]);
      if (d0 < bd) { bd = d0; bi = j; bend = 0; }
      const d1 = Math.hypot(segs[j][1][0] - pt[0], segs[j][1][1] - pt[1]);
      if (d1 < bd) { bd = d1; bi = j; bend = 1; }
    }
    return bi >= 0 ? { i: bi, next: segs[bi][1 - bend] } : null;
  };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const loop = [segs[i][0], segs[i][1]];
    for (let guard = 0; guard < segs.length; guard++) {
      if (loop.length >= 3 && near(loop[loop.length - 1], loop[0], tol)) break;
      const nx = pick(loop[loop.length - 1]);
      if (!nx) break;
      used[nx.i] = 1; loop.push(nx.next);
    }
    for (let guard = 0; guard < segs.length; guard++) {
      if (loop.length >= 3 && near(loop[loop.length - 1], loop[0], tol)) break;
      const pr = pick(loop[0]);
      if (!pr) break;
      used[pr.i] = 1; loop.unshift(pr.next);
    }
    if (loop.length > 3 && near(loop[loop.length - 1], loop[0], tol * 2)) loop.pop();
    if (loop.length < 3) continue;
    let A = 0; for (let k = 0; k < loop.length; k++) { const a = loop[k], b = loop[(k + 1) % loop.length]; A += a[0] * b[1] - b[0] * a[1]; }
    if (Math.abs(A) < 2) continue;
    if (A < 0) loop.reverse();
    out.push(loop);
  }
  return out;
}
// 3B kesit düzleminin kestiği tüm katı elemanların (s, y) kesit kapak çokgenleri (saf veri; 3B sahne ve testler paylaşır)
function secCapPolys(sec, opts = {}) {
  if (!sec || !sec.a || !sec.b || !P || !P.floors) return { O: { x: 0, y: 0 }, n: { x: 0, y: 1 }, u: { x: -1, y: 0 }, caps: [] };
  const eps = opts.eps != null ? opts.eps : SEC_CAP_EPS;
  const { O, n } = sectionFrame(sec), u = { x: -n.y, y: n.x };
  const Oc = { x: O.x + n.x * eps, y: O.y + n.y * eps }, caps = [];
  const showFn = opts.allFloors ? () => true : (typeof v3dShown === 'function' ? v3dShown : () => true);
  const elevFn = opts.useFloorElev ? floorElev : (typeof v3dElev === 'function' ? v3dElev : floorElev);
  const pushRect = (kind, layer, s0, s1, y0, y1, floorIdx, id = null) => {
    if (s1 - s0 < 0.2 || y1 - y0 < 0.2) return;
    caps.push({ kind, layer, pts: [[s0, y0], [s1, y0], [s1, y1], [s0, y1]], floorIdx, id });
  };
  const sliceFlat = (poly, holes, y0, y1, kind, layer, floorIdx, id) => {
    if (!poly || poly.length < 3 || y1 - y0 < 0.2) return;
    let ivs = lineCutIntervals(poly, Oc, u);
    if (!ivs.length) return;
    if (holes && holes.length) {
      const hIvs = holes.flatMap(h => lineCutIntervals(h, Oc, u));
      if (hIvs.length) ivs = subIntervals(ivs, hIvs);
    }
    for (const [s0, s1] of ivs) pushRect(kind, layer, s0, s1, y0, y1, floorIdx, id);
  };
  const sliceSloped = (obj, t, yBase, holes, layer, floorIdx, id) => {
    if (!obj || !obj.pts || obj.pts.length < 3 || t < 0.2 || typeof surfTinOf !== 'function') return;
    const tin = surfTinOf(obj), V = tin.v, T = tin.t;
    const inHole = (x, y) => (holes || []).some(h => pointInPoly({ x, y }, h));
    const hIvs = (holes || []).flatMap(h => lineCutIntervals(h, Oc, u));
    for (const [ia, ib, ic] of T) {
      const a = V[ia], b = V[ib], c = V[ic];
      if (inHole((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3)) continue;
      const vs = [a, b, c], ds = vs.map(p => (p.x - Oc.x) * n.x + (p.y - Oc.y) * n.y), hits = [];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3, d0 = ds[i], d1 = ds[j];
        if ((d0 >= 0) === (d1 >= 0)) continue;
        const k = d0 / (d0 - d1), p = vs[i], q = vs[j];
        const x = p.x + (q.x - p.x) * k, y = p.y + (q.y - p.y) * k, z = p.z + (q.z - p.z) * k;
        hits.push([(x - Oc.x) * u.x + (y - Oc.y) * u.y, z]);
      }
      if (hits.length < 2) continue;
      hits.sort((p, q) => p[0] - q[0]);
      const [sa, za] = hits[0], [sb, zb] = hits[hits.length - 1];
      if (sb - sa < 0.1) continue;
      const segs = hIvs.length ? subIntervals([[sa, sb]], hIvs) : [[sa, sb]];
      for (const [s0, s1] of segs) {
        const z0 = za + (zb - za) * (s0 - sa) / (sb - sa), z1 = za + (zb - za) * (s1 - sa) / (sb - sa);
        const yt0 = yBase + z0, yt1 = yBase + z1;
        caps.push({ kind: 'slab', layer, pts: [[s0, yt0 - t], [s1, yt1 - t], [s1, yt1], [s0, yt0]], floorIdx, id });
      }
    }
  };
  const finOf = typeof finishKind === 'function' ? finishKind : v => (v && v !== 'none' ? v : null);
  const vHoles = typeof voidHoles === 'function' ? voidHoles : (vs, pts) => (vs || []).filter(v => v.pts && v.pts.length >= 3 && v.type !== 'roof').map(v => v.pts);
  const isSolid = typeof isSolidWall === 'function' ? isSolidWall : w => !w.wt || w.wt === 'solid';
  const rSlabT = typeof roomSlabT === 'function' ? roomSlabT : r => (+r.slabT > 0 ? +r.slabT : 0);
  const isSloped = typeof surfSloped === 'function' ? surfSloped : () => false;
  const inVoid = typeof roomInVoid === 'function' ? roomInVoid : () => false;
  const fElev = typeof furnElev === 'function' ? furnElev : o => (+o.elev || 0);
  const gp = typeof groundP === 'function' ? groundP(P) : { plinth: 20 };
  const gi = typeof groundFloorIdx === 'function' ? groundFloorIdx() : 0;

  P.floors.forEach((f0, fidx) => {
    if (!showFn(f0)) return;
    const elev = elevFn(fidx), f = visFloor(f0, false, true);
    const rooms = f.rooms || [], slabs = (f.slabs || []).filter(s => s.pts && s.pts.length >= 3), voids = f.voids || [];
    const glassRooms = rooms.filter(r => r.pts && r.pts.length >= 3 && finOf(r.floor) === 'glass');
    const dipRooms = rooms.filter(r => r.pts && r.pts.length >= 3 && !glassRooms.includes(r) && isSloped(r) && rSlabT(r) > 0 && r.hp.some(q => +q.z < 0));
    const glassCuts = [...glassRooms, ...dipRooms, ...slabs.filter(s => finOf(s.floor) === 'glass')];
    const sPolys = slabPolys(f);
    // kat döşemesi
    if (finOf(f.slabFloor) !== 'glass') {
      for (const pts of sPolys) sliceFlat(pts, vHoles([...voids, ...glassCuts], pts), elev - 20, elev, 'slab', 'slab', fidx, null);
    }
    // subasman eteği (#148)
    if (gp.plinth > 20 && fidx === gi) {
      const gy = typeof groundY3D === 'function' ? groundY3D() : (elev - gp.plinth), dep = elev - 20 - gy;
      if (dep > 0.5) for (const pts of sPolys) sliceFlat(pts, null, gy, elev - 20, 'slab', 'plinth', fidx, null);
    }
    // serbest döşemeler (#22, eğimli / kotlu dahil)
    // çakışan döşemeler birbirini itmez (#233): kesit kapağı 3B'deki gibi koyulan kotta; nervürlü döşemede (#237) üst plak kapanır
    slabs.forEach(s => {
      if (finOf(s.floor) === 'glass') return;
      const sp = typeof slabP === 'function' ? slabP(s) : null, t = sp ? sp.totalT : clamp(+s.t || 20, 5, 100), plateT = sp && sp.st !== 'solid' ? sp.topT : t, yTop = elev + (+s.off || 0) + 0.2;
      if (isSloped(s)) sliceSloped(s, t, yTop, vHoles(voids, s.pts), 'freeSlab', fidx, s.id);
      else sliceFlat(s.pts, vHoles([...voids, ...glassCuts], s.pts), yTop - plateT, yTop, 'slab', 'freeSlab', fidx, s.id);
    });
    // oda döşeme blokları (#63, eğimli oda zeminleri dahil)
    const roomLv = typeof stackLevels === 'function' ? stackLevels(rooms, 'room') : rooms.map(() => 0);
    rooms.forEach((r, ri) => {
      if (!r.pts || r.pts.length < 3 || inVoid(f, r) || glassRooms.includes(r)) return;
      const st = rSlabT(r); if (!(st > 0)) return;
      const yTop = elev + 0.6 + (roomLv[ri] || 0) * 0.5 - 0.3;
      if (isSloped(r)) sliceSloped(r, st, yTop, vHoles(voids, r.pts), 'roomSlab', fidx, r.id);
      else sliceFlat(r.pts, vHoles([...voids, ...glassCuts.filter(x => x !== r)], r.pts), yTop - st, yTop, 'slab', 'roomSlab', fidx, r.id);
    });
    // çukur boşluklar (v.dep): taban plakası + çevre perdeleri
    for (const v of voids) {
      const dep = v.type === 'roof' ? 0 : +v.dep || 0; if (!(dep > 0) || !v.pts || v.pts.length < 3) continue;
      sliceFlat(v.pts, null, elev - dep - 20, elev - dep, 'slab', 'plinth', fidx, v.id);
      const c = typeof polyCentroid === 'function' ? polyCentroid(v.pts) : { x: v.pts.reduce((a, p) => a + p.x, 0) / v.pts.length, y: v.pts.reduce((a, p) => a + p.y, 0) / v.pts.length };
      const WT = 15;
      v.pts.forEach((p, idx) => {
        const q = v.pts[(idx + 1) % v.pts.length], Ln = dist(p, q); if (Ln < 1) return;
        let nx = -(q.y - p.y) / Ln, ny = (q.x - p.x) / Ln;
        const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
        if (nx * (c.x - mx) + ny * (c.y - my) > 0) { nx = -nx; ny = -ny; }
        const ux = (q.x - p.x) / Ln, uy = (q.y - p.y) / Ln, hw = (Ln + WT) / 2, ox = mx + nx * WT / 2, oy = my + ny * WT / 2;
        const rect = [
          { x: ox - ux * hw - nx * WT / 2, y: oy - uy * hw - ny * WT / 2 },
          { x: ox + ux * hw - nx * WT / 2, y: oy + uy * hw - ny * WT / 2 },
          { x: ox + ux * hw + nx * WT / 2, y: oy + uy * hw + ny * WT / 2 },
          { x: ox - ux * hw + nx * WT / 2, y: oy - uy * hw + ny * WT / 2 }
        ];
        sliceFlat(rect, null, elev - dep - 20, elev, 'slab', 'plinth', fidx, v.id);
      });
    }
    // duvarlar: solid duvarlar (açıklık altı/üstü + eğimli üst dahil) ve dolu parapet/çit gövdeleri
    for (const w of f.walls || []) {
      const L = wLen(w); if (L < 1) continue;
      if (typeof isAccFan === 'function' && isAccFan(w)) continue;
      const H = +w.h || floorH(f), we = elev + wallElev(w), t = +w.t || 20, wid = w.pid || w.id;
      const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
      const segRect = (d0, d1, ht = t / 2) => {
        const ax = w.a.x + ux * d0, ay = w.a.y + uy * d0, bx = w.a.x + ux * d1, by = w.a.y + uy * d1, hx = -uy * ht, hy = ux * ht;
        return [{ x: ax + hx, y: ay + hy }, { x: bx + hx, y: by + hy }, { x: bx - hx, y: by - hy }, { x: ax - hx, y: ay - hy }];
      };
      const sliceWallSeg = (d0, d1, y0, y1, sloped) => {
        if (d1 - d0 < 0.5 || y1 - y0 < 0.5) return;
        const ivs = lineCutIntervals(segRect(d0, d1), Oc, u);
        if (!ivs.length) return;
        if (!sloped || y1 < H - 0.01) {
          for (const [s0, s1] of ivs) pushRect('wall', 'wall', s0, s1, we + y0, we + y1, fidx, wid);
          return;
        }
        const bev = typeof wallTopHasBevel === 'function' && wallTopHasBevel(w);
        const dAt = s => { const px = Oc.x + u.x * s - w.a.x, py = Oc.y + u.y * s - w.a.y; return clamp(px * ux + py * uy, d0, d1); };
        const topAt = s => {
          const px = Oc.x + u.x * s - w.a.x, py = Oc.y + u.y * s - w.a.y, dd = clamp(px * ux + py * uy, d0, d1);
          if (!bev) return wallTopFaceAt(w, dd, 1);
          const tr = clamp((px * (-uy) + py * ux) / (t / 2), -1, 1), hP = wallTopFaceAt(w, dd, 1), hM = wallTopFaceAt(w, dd, -1);
          return (hP + hM) / 2 + (hP - hM) / 2 * tr;
        };
        for (const [s0, s1] of ivs) {
          const da = dAt(s0), db = dAt(s1), ss = [s0, s1];
          if (Math.abs(db - da) > 0.5) {
            for (const [dk] of wallTopPts(w, Math.min(da, db), Math.max(da, db), 1)) {
              if (dk > Math.min(da, db) + 0.1 && dk < Math.max(da, db) - 0.1) ss.push(s0 + (s1 - s0) * (dk - da) / (db - da));
            }
          }
          ss.sort((a, b) => a - b);
          for (let k = 0; k + 1 < ss.length; k++) {
            const sa = ss[k], sb = ss[k + 1]; if (sb - sa < 0.1) continue;
            const ta = Math.max(y0, topAt(sa)), tb = Math.max(y0, topAt(sb));
            if (ta - y0 < 0.2 && tb - y0 < 0.2) continue;
            caps.push({ kind: 'wall', layer: 'wall', pts: [[sa, we + y0], [sb, we + y0], [sb, we + tb], [sa, we + ta]], floorIdx: fidx, id: wid });
          }
        }
      };
      const ops = (f.ops || []).filter(o => o.wall === w.id).sort((a, b) => a.d - b.d);
      if (isLowWall(w)) {
        const runs = typeof lowWallSolid === 'function' ? lowWallSolid(L, ops) : [[0, L]];
        if (w.wt === 'railing' && typeof railStyle === 'function' && railStyle(w) === 'solid') {
          for (const [r0, r1] of runs) sliceWallSeg(r0, r1, 0, H, false);
        } else if (w.wt === 'fence') {
          const fs = typeof fenceStyle === 'function' ? fenceStyle(w) : 'picket';
          if (fs === 'stone' || fs === 'brick' || fs === 'hedge') for (const [r0, r1] of runs) sliceWallSeg(r0, r1, 0, H, false);
          else if (fs === 'iron' && typeof FENCE_SPEC !== 'undefined' && FENCE_SPEC.iron) {
            const bh = Math.min(FENCE_SPEC.iron.base, H * 0.45);
            for (const [r0, r1] of runs) sliceWallSeg(r0, r1, 0, bh, false);
          }
        }
        continue;
      }
      if (!isSolid(w)) continue;
      const sloped = typeof wallTopOn === 'function' && wallTopOn(w);
      let pos = 0;
      for (const o of ops) {
        const s = Math.max(pos, o.d - o.w / 2), e = Math.min(L, o.d + o.w / 2);
        sliceWallSeg(pos, s, 0, H, sloped);
        if ((+o.sill || 0) > 0) sliceWallSeg(s, e, 0, +o.sill, false);
        sliceWallSeg(s, e, Math.min(H, (+o.sill || 0) + (+o.h || 0)), H, sloped);
        pos = Math.max(pos, e);
      }
      sliceWallSeg(pos, L, 0, H, sloped);
    }
    // duvar köşe birleşimleri (wallJoints): köşeden geçen kesitlerde de dolu kapak
    if (typeof wallJoints === 'function') {
      for (const j of wallJoints(f)) {
        const solid = j.walls.filter(isSolid); if (!solid.length) continue;
        const ivs = lineCutIntervals(j.poly, Oc, u); if (!ivs.length) continue;
        const jb = Math.max(...solid.map(wallElev)), wid = solid[0].pid || solid[0].id;
        const bev = typeof wallTopHasBevel === 'function' && solid.some(wallTopHasBevel);
        if (bev) {
          const zOf = p => Math.min(...solid.map(w => {
            const L = wLen(w) || 1, ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
            const d = clamp((p.x - w.a.x) * ux + (p.y - w.a.y) * uy, 0, L);
            const s = clamp(((p.x - w.a.x) * (-uy) + (p.y - w.a.y) * ux) / ((w.t || 20) / 2), -1.5, 1.5);
            const hP = wallTopFaceAt(w, d, 1), hM = wallTopFaceAt(w, d, -1);
            return wallElev(w) + (hP + hM) / 2 + (hP - hM) / 2 * s;
          }));
          for (const [s0, s1] of ivs) {
            const z0 = zOf({ x: Oc.x + u.x * s0, y: Oc.y + u.y * s0 }), z1 = zOf({ x: Oc.x + u.x * s1, y: Oc.y + u.y * s1 });
            if (Math.max(z0, z1) - jb < 0.5) continue;
            caps.push({ kind: 'wall', layer: 'wall', pts: [[s0, elev + jb], [s1, elev + jb], [s1, elev + Math.max(jb, z1)], [s0, elev + Math.max(jb, z0)]], floorIdx: fidx, id: wid });
          }
        } else {
          const H = Math.min(...solid.map(w => wallElev(w) + (typeof wallTopAt === 'function' ? wallTopAt(w, dist(w.a, j) <= dist(w.b, j) ? 0 : wLen(w)) : (+w.h || floorH(f))))) - jb;
          if (H >= 1) for (const [s0, s1] of ivs) pushRect('wall', 'wall', s0, s1, elev + jb, elev + jb + H, fidx, wid);
        }
      }
    }
    // kolonlar ve çatılar
    const furnOff = o => {
      for (let i = slabs.length - 1; i >= 0; i--) if (typeof pointInPoly === 'function' && pointInPoly(o, slabs[i].pts)) return (+slabs[i].off || 0) + (typeof surfZAt === 'function' ? surfZAt(slabs[i], o.x, o.y) : 0);
      for (let i = rooms.length - 1; i >= 0; i--) if (isSloped(rooms[i]) && typeof pointInPoly === 'function' && pointInPoly(o, rooms[i].pts)) return surfZAt(rooms[i], o.x, o.y);
      return typeof voidDrop === 'function' ? voidDrop(f, fidx, o) : 0;
    };
    const roofVoids = voids.filter(v => v.type === 'roof' && v.pts && v.pts.length > 2);
    for (const o of f.furn || []) {
      const fy = elev + furnOff(o) + fElev(o);
      if (o.k === 'roof' && typeof roofFaces === 'function') {
        const rawFaces = roofFaces(o);
        if (!rawFaces || !rawFaces.length) continue;
        const entries = roofVoids.length && typeof roofCut === 'function' && typeof roofLocalPts === 'function'
          ? (() => { const cut = roofCut(rawFaces, roofVoids.map(v => roofLocalPts(o, v.pts))); return [...cut.faces, ...cut.lining.map(q => [q, []])]; })()
          : rawFaces;
        for (const loop of secSliceRoof(entries, o, Oc, n, u, fy)) caps.push({ kind: 'roof', layer: 'roof', pts: loop, floorIdx: fidx, id: o.id });
      } else if (o.type === 'colSq' || o.type === 'column') {
        const w = +o.w || 40, d = +o.d || 40, h = +o.h || floorH(f);
        if (o.type === 'colSq') {
          const th = (+o.rot || 0) * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
          const boxRect = (bw, bd) => [[-bw / 2, -bd / 2], [bw / 2, -bd / 2], [bw / 2, bd / 2], [-bw / 2, bd / 2]].map(([lx, ly]) => ({ x: o.x + lx * cs - ly * sn, y: o.y + lx * sn + ly * cs }));
          sliceFlat(boxRect(w * 1.25, d * 1.25), null, fy, fy + h * 0.05, 'col', 'col', fidx, o.id);
          sliceFlat(boxRect(w, d), null, fy + h * 0.05, fy + h * 0.95, 'col', 'col', fidx, o.id);
          sliceFlat(boxRect(w * 1.25, d * 1.25), null, fy + h * 0.95, fy + h, 'col', 'col', fidx, o.id);
        } else {
          const dc = (o.x - Oc.x) * n.x + (o.y - Oc.y) * n.y, sc = (o.x - Oc.x) * u.x + (o.y - Oc.y) * u.y;
          const cylCap = (r, y0, y1) => { if (Math.abs(dc) < r - 0.1) { const hc = Math.sqrt(r * r - dc * dc); pushRect('col', 'col', sc - hc, sc + hc, y0, y1, fidx, o.id); } };
          cylCap(w * 0.62, fy, fy + h * 0.05);
          cylCap(w * 0.45, fy + h * 0.05, fy + h * 0.95);
          cylCap(w * 0.62, fy + h * 0.95, fy + h);
        }
      }
    }
  });
  return { O: Oc, n, u, caps };
}
function clearSecCaps() {
  if (!T3 || !T3.secCaps) return;
  const g = T3.secCaps; T3.secCaps = null;
  if (T3.scene && g.parent === T3.scene) T3.scene.remove(g);
  const geos = new Set(), mats = new Set();
  g.traverse(o => {
    if (o.geometry) geos.add(o.geometry);
    if (o.material) for (const m of [].concat(o.material)) mats.add(m);
  });
  for (const gg of geos) gg.dispose();
  for (const mm of mats) mm.dispose();
}
function buildSecCaps(sec) {
  if (!T3 || typeof THREE === 'undefined') return null;
  const data = secCapPolys(sec);
  if (!data || !data.caps.length) return null;
  const { O, n, u, caps } = data, lt = isLight();
  const COLS = lt
    ? { wall: 0x2b3440, slab: 0x3d4856, col: 0x222933, roof: 0x4b3b30 }
    : { wall: 0x526277, slab: 0x3b495c, col: 0x64748b, roof: 0x6b5344 };
  const buckets = { wall: [], slab: [], col: [], roof: [] }, edgePos = [];
  const to3 = (s, y, dOff) => [O.x + u.x * s + n.x * dOff, y, O.y + u.y * s + n.y * dOff];
  for (const cap of caps) {
    const pts = cap.pts; if (!pts || pts.length < 3) continue;
    const off = SEC_CAP_OFF[cap.layer] != null ? SEC_CAP_OFF[cap.layer] : SEC_CAP_EPS;
    const dOff = off - SEC_CAP_EPS, eOff = dOff - 0.02;
    const out = buckets[cap.kind] || buckets.wall;
    let tris;
    if (pts.length === 3) tris = [[0, 1, 2]];
    else if (pts.length === 4) tris = [[0, 1, 2], [0, 2, 3]];
    else {
      try { tris = THREE.ShapeUtils.triangulateShape(pts.map(([s, y]) => new THREE.Vector2(s, y)), []); }
      catch (e) { tris = []; }
    }
    for (const [i0, i1, i2] of tris) {
      const a = pts[i0], b = pts[i1], c = pts[i2]; if (!a || !b || !c) continue;
      const a2 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(a2) < 1e-4) continue;
      const [p0, p1, p2] = a2 > 0 ? [a, b, c] : [a, c, b];
      out.push(...to3(p0[0], p0[1], dOff), ...to3(p1[0], p1[1], dOff), ...to3(p2[0], p2[1], dOff));
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      edgePos.push(...to3(a[0], a[1], eOff), ...to3(b[0], b[1], eOff));
    }
  }
  const grp = new THREE.Group(); grp.userData.secCap = true; grp.userData.fpDecal = true;
  const nx = -n.x, nz = -n.y;
  for (const kind of ['wall', 'slab', 'col', 'roof']) {
    const pos = buckets[kind]; if (!pos.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const nrm = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) { nrm[i] = nx; nrm[i + 1] = 0; nrm[i + 2] = nz; }
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const col = COLS[kind];
    const mat = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: lt ? 0.35 : 0.45, side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const m = new THREE.Mesh(geo, mat);
    m.userData.fpDecal = true; m.userData.secCap = true; m.userData.secCapKind = kind;
    m.raycast = () => {}; m.castShadow = false; m.receiveShadow = false;
    grp.add(m);
  }
  if (edgePos.length) {
    const eGeo = new THREE.BufferGeometry();
    eGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
    const eMat = new THREE.LineBasicMaterial({ color: lt ? 0x111827 : 0xcbd5e1, transparent: true, opacity: lt ? 0.75 : 0.6 });
    const l = new THREE.LineSegments(eGeo, eMat);
    l.userData.fpDecal = true; l.userData.secCap = true; l.raycast = () => {};
    grp.add(l);
  }
  return grp.children.length ? grp : null;
}
// 3B kesit (issue #30, #240): seçili kesitin önünü kırp (renderer genel kırpma düzlemi) ve kesilen duvar/döşemeleri dolu kapaklarla kapat
function applySecClip() {
  if (!T3 || !T3.r) return;
  const had = !!(T3.r.clippingPlanes && T3.r.clippingPlanes.length);
  clearSecCaps();
  const fd = ui.secCut && findAnyFloor(ui.secCut);
  if (!fd || fd.kind !== 'section') {
    ui.secCut = null; T3.r.clippingPlanes = [];
    if (had && ui.live3d && T3.live && T3.live.sky.parent === T3.scene) applyLive3D();
    if (typeof markScene3D === 'function') markScene3D();
    req3D(); return;
  }
  const { O, n } = sectionFrame(fd.o);
  T3.r.clippingPlanes = [new THREE.Plane(new THREE.Vector3(n.x, 0, n.y), -(n.x * O.x + n.y * O.y))];
  const caps = buildSecCaps(fd.o);
  if (caps && T3.scene) { T3.secCaps = caps; T3.scene.add(caps); }
  if (!had && ui.live3d && T3.live && T3.live.sky.parent === T3.scene) applyLive3D();
  if (typeof markScene3D === 'function') markScene3D();
  req3D();
}
// kesite / cepheye dik bak (izleyici n'nin tersinde, n yönüne bakar)
function camAlong(n, c, span, hgt) {
  if (!T3) return;
  exitWalk(false);
  const D = Math.max(span, hgt) * 1.25 + 400, zc = hgt / 2;
  T3.cam.position.set(c.x - n.x * D, zc, c.y - n.y * D); T3.ctl.target.set(c.x, zc, c.y); T3.ctl.update(); fitOrtho();
}
function lookAtSection(sec) {
  const { n, L } = sectionFrame(sec);
  camAlong(n, { x: (sec.a.x + sec.b.x) / 2, y: (sec.a.y + sec.b.y) / 2 }, L, (T3 && T3.fit ? T3.fit.elev : P.wallH) || P.wallH);
}
// 2B kesit çizgisi sembolü: kalın kesik-noktalı çizgi, uçlarda harf balonu ve bakış oku
function sectionSvg(sec, live) {
  const L = dist(sec.a, sec.b); if (L < 1) return '';
  const C = pal(), z = live ? view.z : 0.5, { n } = sectionFrame(sec), ux = (sec.b.x - sec.a.x) / L, uy = (sec.b.y - sec.a.y) / L;
  const r = 16 / z, sw = 2.4 / z, col = C.accent;
  let s = `<g ${live ? `data-id="${sec.id}" style="cursor:pointer"` : ''}><line x1="${sec.a.x}" y1="${sec.a.y}" x2="${sec.b.x}" y2="${sec.b.y}" stroke="${col}" stroke-width="${sw}" stroke-dasharray="${18 / z} ${5 / z} ${4 / z} ${5 / z}"/>`;
  [[sec.a, -1, ''], [sec.b, 1, "'"]].forEach(([p, sg, mark]) => {
    const cx = p.x + ux * sg * r * 1.4, cy = p.y + uy * sg * r * 1.4, ax = p.x + n.x * r * 1.6, ay = p.y + n.y * r * 1.6;
    s += `<path d="M${p.x} ${p.y}L${ax} ${ay}" stroke="${col}" stroke-width="${sw}"/><path d="M${ax + n.x * r * 0.7} ${ay + n.y * r * 0.7}L${ax - n.y * r * 0.45} ${ay + n.x * r * 0.45}L${ax + n.y * r * 0.45} ${ay - n.x * r * 0.45}Z" fill="${col}"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.bg}" stroke="${col}" stroke-width="${sw}"/><text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="${r * 1.05}" font-weight="700" fill="${col}" font-family="Segoe UI,sans-serif">${esc(sec.name || 'A')}${mark}</text>`;
  });
  if (live) s += `<line x1="${sec.a.x}" y1="${sec.a.y}" x2="${sec.b.x}" y2="${sec.b.y}" stroke="transparent" stroke-width="${Math.max(12, 12 / view.z)}"/>`;
  return s + '</g>';
}
/* ---------- Akslar (yapı aksları) ----------
   Floor.axes = [{ id, name, a, b, bub? }]: kat başına iki uçlu aks çizgisi (AB_KINDS: taşı / döndür / aynala / uçları sürükle).
   Ad otomatik: dikeye yakın akslar 1, 2, 3…, yataya yakın akslar A, B, C… (axisFamily); panelden değiştirilebilir.
   bub: balon nerede — yok = iki uçta, 'a' / 'b' = tek uçta, 'none' = balonsuz. Yalnızca 2B (3B ve kesitler okumaz); çıktıda çizilir.
   Duvar uçları aksların kesişimlerine ve uçlarına yakalanır (axisSnapPts). */
const AXIS_BUBS = ['both', 'a', 'b', 'none'];
const axisFamily = (a, b) => Math.abs(b.y - a.y) > Math.abs(b.x - a.x) ? 'num' : 'let';
const axisLetter = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }; // A … Z, AA, AB …
function nextAxisName(a, b, f = F(), taken = []) {
  const used = new Set([...(f.axes || []).map(x => x.name), ...taken]), fam = axisFamily(a, b);
  for (let i = 0; i < 2000; i++) { const n = fam === 'num' ? String(i + 1) : axisLetter(i); if (!used.has(n)) return n; }
  return '?';
}
// aks ızgarası: aralık listeleri ("500, 500, 400" / "3x500") → dikey akslar 1, 2… ve yatay akslar A, B…; uzantı ızgaranın 150 cm dışına
function parseAxisSpacing(t) {
  const out = [];
  for (const part of String(t || '').split(/[;,\s]+/).filter(Boolean)) {
    const m = part.replace(/,/g, '.').match(/^(?:(\d+)\s*[x×*])?(\d+(?:\.\d+)?)$/i); if (!m) return null;
    const n = m[1] ? Math.min(+m[1], 50) : 1, v = +m[2]; if (!(v >= 10 && v <= 100000)) return null;
    for (let i = 0; i < n; i++) out.push(v);
  }
  return out.length && out.length <= 60 ? out : null;
}
function axisGrid(f, o, xs, ys, ext = 150) {
  const X = [o.x], Y = [o.y]; for (const d of xs) X.push(X[X.length - 1] + d); for (const d of ys) Y.push(Y[Y.length - 1] + d);
  const y0 = Y[0] - ext, y1 = Y[Y.length - 1] + ext, x0 = X[0] - ext, x1 = X[X.length - 1] + ext, made = [], names = [];
  const add = (a, b) => { const ax = { id: uid(), name: nextAxisName(a, b, f, names), a, b }; names.push(ax.name); made.push(ax); };
  for (const x of X) add({ x, y: y0 }, { x, y: y1 });
  for (const y of Y) add({ x: x0, y }, { x: x1, y });
  (f.axes = f.axes || []).push(...made);
  return made;
}
function axisSvg(ax, live) {
  const L = dist(ax.a, ax.b); if (L < 1) return '';
  const C = pal(), z = live ? view.z : 0.5, ux = (ax.b.x - ax.a.x) / L, uy = (ax.b.y - ax.a.y) / L, r = 15 / z, sw = 1.3 / z, col = C.dim;
  let s = `<g ${live ? `data-id="${ax.id}" style="cursor:pointer"` : ''}><line x1="${ax.a.x}" y1="${ax.a.y}" x2="${ax.b.x}" y2="${ax.b.y}" stroke="${col}" stroke-width="${sw}" stroke-dasharray="${22 / z} ${5 / z} ${3 / z} ${5 / z}"/>`;
  const bub = ax.bub || 'both';
  for (const [p, sg, e] of [[ax.a, -1, 'a'], [ax.b, 1, 'b']]) {
    if (bub === 'none' || (bub !== 'both' && bub !== e)) continue;
    const cx = p.x + ux * sg * r, cy = p.y + uy * sg * r, fs = r * ((ax.name || '').length > 2 ? 0.75 : 1.05);
    s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.bg}" stroke="${col}" stroke-width="${sw * 1.3}"/><text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="700" fill="${col}" font-family="Segoe UI,sans-serif">${esc(ax.name || '')}</text>`;
  }
  if (live) s += `<line x1="${ax.a.x}" y1="${ax.a.y}" x2="${ax.b.x}" y2="${ax.b.y}" stroke="transparent" stroke-width="${Math.max(12, 12 / view.z)}"/>`;
  return s + '</g>';
}
// ⊞ Aks ızgarası: iki soru (dikey ve yatay aralıklar), ızgara mevcut çizimin sol üst köşesinden (yoksa 0, 0) başlar
async function axisGridPrompt() {
  const bad = v => (parseAxisSpacing(v) ? '' : L('Örnek: 500, 500, 400 ya da 3x500', 'Example: 500, 500, 400 or 3x500'));
  const xs = parseAxisSpacing(await askText(L('Dikey akslar (1, 2, 3…)', 'Vertical axes (1, 2, 3…)'), '3x500', { msg: L('Aks arası mesafeler, cm (ör. 500, 500, 400 ya da 3x500)', 'Spacing between the axes, cm (e.g. 500, 500, 400 or 3x500)'), validate: bad }));
  if (!xs) return;
  const ys = parseAxisSpacing(await askText(L('Yatay akslar (A, B, C…)', 'Horizontal axes (A, B, C…)'), '2x600', { msg: L('Aks arası mesafeler, cm', 'Spacing between the axes, cm'), validate: bad }));
  if (!ys) return;
  const f = F(), b = contentBounds && contentBounds(), o = b && isFinite(b.x0) && (f.walls.length || f.rooms.length) ? { x: rnd(b.x0, P.grid), y: rnd(b.y0, P.grid) } : { x: 0, y: 0 };
  const made = axisGrid(f, o, xs, ys); sel = made.map(x => x.id); commit(); setTool('select'); refresh();
  toast(L(`⊞ ${made.length} aks eklendi`, `⊞ ${made.length} axes added`));
}
// aksı (ya da seçili aksları) diğer bütün katlara kopyalar; aynı adlı aks olan katta o aks güncellenir
function axisCopyAll(axes) {
  let n = 0;
  P.floors.forEach((f, i) => { if (i === fi) return; f.axes = f.axes || [];
    for (const ax of axes) { const ex = f.axes.find(x => x.name === ax.name); if (ex) { ex.a = { ...ax.a }; ex.b = { ...ax.b }; if (ax.bub) ex.bub = ax.bub; else delete ex.bub; } else f.axes.push({ id: uid(), name: ax.name, a: { ...ax.a }, b: { ...ax.b }, ...(ax.bub ? { bub: ax.bub } : {}) }); n++; } });
  return n;
}
function nextSectionName() {
  const used = new Set(); P.floors.forEach(f => (f.sections || []).forEach(s => used.add(s.name)));
  for (let i = 0; i < 26; i++) { const c = String.fromCharCode(65 + i); if (!used.has(c)) return c; }
  return 'S' + (used.size + 1);
}
function exportPng() {
  const { svg, w, h } = exportSvg();
  svgToPng(svg, w, h, fname('png'));
}
// Yazdır düğmesi doğrudan yazdırmaz: önce çıktı ayarları (#35)
function exportPrint() { openPlotDialog(); }
/* ---------- Çıktı / plot iletişim kutusu (issue #35, #246) ----------
   Kağıt (A4–A0 veya özel mm, yatay/dikey), mimari ölçek (1:50 / 1:100 / 1:200 / 1:500 / sığdır / özel 1:N),
   çıktı alanı (tüm plan / ekran / pencere), ortalama ve kenar boşluğu. Pafta milimetre cinsinden bir SVG'dir; 1:100'de 100 cm = 10 mm. */
const PAPERS = { a4: [297, 210], a3: [420, 297], a2: [594, 420], a1: [841, 594], a0: [1189, 841] };
const PLOT_TITLE_MM = 16;
const PLOT_PAPER_MIN = 50, PLOT_PAPER_MAX = 5000, PLOT_PAPER_DEF = [1500, 1000];
const PLOT_SCALE_MIN = 1, PLOT_SCALE_MAX = 10000, PLOT_SCALE_DEF = 100;
ui.plot = { paper: 'a4', orient: 'landscape', scale: '100', customW: PLOT_PAPER_DEF[0], customH: PLOT_PAPER_DEF[1], customScale: 75, area: 'all', center: true, margin: 10, win: null, style: null };
// çıktı stili (#245): 'screen' = ekrandaki gibi, 'cad' = mimari CAD kalem takımı (ölçeğe göre gerçek mm); seçilmemişse CAD görünümündeyken 'cad'
const plotStyle = p => (p && (p.style === 'cad' || p.style === 'screen') ? p.style : (ui.outline ? 'cad' : 'screen'));
const plotNum = (v, min, max, def) => { const n = +v; return Number.isFinite(n) && n > 0 ? clamp(n, min, max) : def; };
const plotScaleDen = (scale, customScale = PLOT_SCALE_DEF) => scale === 'fit' ? null : Math.round(plotNum(scale === 'custom' ? customScale : scale, PLOT_SCALE_MIN, PLOT_SCALE_MAX, PLOT_SCALE_DEF) * 100) / 100;
function paperMm(p) {
  if (p && p.paper === 'custom') {
    const cw = Math.round(plotNum(p.customW, PLOT_PAPER_MIN, PLOT_PAPER_MAX, PLOT_PAPER_DEF[0]));
    const ch = Math.round(plotNum(p.customH, PLOT_PAPER_MIN, PLOT_PAPER_MAX, PLOT_PAPER_DEF[1]));
    const hi = Math.max(cw, ch), lo = Math.min(cw, ch);
    return p.orient === 'portrait' ? { w: lo, h: hi } : { w: hi, h: lo };
  }
  const [a, b] = PAPERS[p && p.paper] || PAPERS.a4;
  return p && p.orient === 'portrait' ? { w: b, h: a } : { w: a, h: b };
}
function plotPageSize(p, paper = paperMm(p)) {
  return p && p.paper === 'custom'
    ? `${paper.w}mm ${paper.h}mm`
    : `${(p && p.paper || 'a4').toUpperCase()} ${p && p.orient === 'portrait' ? 'portrait' : 'landscape'}`;
}
function plotPaperLabel(p, paper = paperMm(p)) {
  return p && p.paper === 'custom'
    ? `${L('Özel', 'Custom')} ${paper.w}×${paper.h} mm`
    : `${(p && p.paper || 'a4').toUpperCase()} ${p && p.orient === 'portrait' ? L('dikey', 'portrait') : L('yatay', 'landscape')}`;
}
// plan sınırları (cm) → kağıt (mm): k = mm / cm; taşma varsa overflow
function calcPlotTransform(paper, scale, b, margin, center, titleH = PLOT_TITLE_MM, customScale = PLOT_SCALE_DEF) {
  const areaW = Math.max(1, paper.w - 2 * margin), areaH = Math.max(1, paper.h - 2 * margin - titleH);
  const bw = Math.max(1, b.x1 - b.x0), bh = Math.max(1, b.y1 - b.y0);
  const den = plotScaleDen(scale, customScale);
  const k = den === null ? Math.min(areaW / bw, areaH / bh) : 10 / den;
  const pw = bw * k, ph = bh * k;
  return { k, pw, ph, areaW, areaH, ox: margin + (center ? (areaW - pw) / 2 : 0), oy: margin + (center ? (areaH - ph) / 2 : 0), overflow: pw > areaW + 0.5 || ph > areaH + 0.5 };
}
function plotBounds(area) {
  if (area === 'window' && ui.plot.win) return ui.plot.win;
  if (area === 'view') { const r = cv.getBoundingClientRect(); return { x0: -view.x / view.z, y0: -view.y / view.z, x1: (r.width - view.x) / view.z, y1: (r.height - view.y) / view.z }; }
  const b = contentBounds(F()) || { x0: 0, y0: 0, x1: 1000, y1: 700 }, pad = 60;
  return { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad };
}
// ölçek çubuğu: kağıtta en az 25 mm tutan ilk yuvarlak uzunluk
const plotBarCm = k => [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find(c => c * k >= 25) || 50000;
function plotSheetSvg(p = ui.plot) {
  const f = F(), paper = paperMm(p), m = clamp(+p.margin || 0, 0, 40), b = plotBounds(p.area), t = calcPlotTransform(paper, p.scale, b, m, p.center, PLOT_TITLE_MM, p.customScale);
  const den = plotScaleDen(p.scale, p.customScale), cad = plotStyle(p) === 'cad';
  // mimari CAD stili: çizgisel görünüm + kağıtta gerçek mm kalemler (1 mm = 1 / k cm), takım ölçeğe göre (cadPenAdj)
  const z0 = view.z, ol0 = ui.outline, pen0 = ui.pen; view.z = 0.5; ui.exporting = true;
  if (cad) { ui.outline = true; ui.pen = { N: den === null ? 10 / t.k : den, cmPerMm: 1 / t.k }; }
  let LS, defs;
  try { LS = layerStrings(f, false); defs = defsSvg(); } finally { view.z = z0; ui.exporting = false; ui.outline = ol0; ui.pen = pen0; }
  const plan = `<g clip-path="url(#plotclip)"><g transform="translate(${t.ox} ${t.oy}) scale(${t.k}) translate(${-b.x0} ${-b.y0})">${P.bg && layersVis.bg ? bgSvg(false) : ''}${LS.rooms}${LS.walls}${LS.ops}${LS.furn}${LS.roomLabels}${LS.dims}${LS.texts}${LS.sketches}</g></g>`;
  // yalnızca seçilen alan basılır: plan dikdörtgeni ∩ yazdırılabilir alan
  const cx0 = Math.max(m, t.ox), cy0 = Math.max(m, t.oy), cx1 = Math.min(m + t.areaW, t.ox + t.pw), cy1 = Math.min(m + t.areaH, t.oy + t.ph);
  const ty = paper.h - m - PLOT_TITLE_MM;
  const scl = (den === null ? '1:' + Math.round(10 / t.k) + ' (' + L('sığdır', 'fit') + ')' : '1:' + den) + (cad ? ' • CAD' : '');
  const bar = plotBarCm(t.k), bw = bar * t.k, bx = Math.max(m + 4, paper.w - m - 6 - bw), date = new Date().toLocaleDateString(isEN() ? 'en-US' : 'tr-TR');
  const frame = `<rect x="${m}" y="${m}" width="${Math.max(0, paper.w - 2 * m)}" height="${Math.max(0, paper.h - 2 * m)}" fill="none" stroke="#334155" stroke-width="0.5"/><path d="M${m} ${ty}H${paper.w - m}" stroke="#334155" stroke-width="0.35"/>`;
  const title = `<g font-family="Segoe UI,sans-serif" fill="#0f172a"><text x="${m + 4}" y="${ty + 7}" font-size="4.6" font-weight="700">${esc(P.name)} – ${esc(f.name)}</text><text x="${m + 4}" y="${ty + 12.5}" font-size="3" fill="#475569">${date}  •  ${L('Ölçek', 'Scale')} ${scl}  •  ${plotPaperLabel(p, paper)}</text>`
    + `<path d="M${bx} ${ty + 10}H${bx + bw}M${bx} ${ty + 8.5}V${ty + 11.5}M${bx + bw / 2} ${ty + 8.5}V${ty + 11.5}M${bx + bw} ${ty + 8.5}V${ty + 11.5}" stroke="#0f172a" stroke-width="0.4" fill="none"/><text x="${bx}" y="${ty + 6.5}" font-size="2.8">0</text><text x="${bx + bw}" y="${ty + 6.5}" font-size="2.8" text-anchor="end">${fmtLen(bar)}</text></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${paper.w}mm" height="${paper.h}mm" viewBox="0 0 ${paper.w} ${paper.h}"><defs>${defs}<clipPath id="plotclip"><rect x="${cx0}" y="${cy0}" width="${Math.max(0, cx1 - cx0)}" height="${Math.max(0, cy1 - cy0)}"/></clipPath></defs><rect width="${paper.w}" height="${paper.h}" fill="#fff"/>${plan}${frame}${northOn() ? northSvg(paper.w - m - 11, m + 11, 6.5) : ''}${title}</svg>`;
  return { svg, t, paper, b };
}
function plotDialogHtml() {
  const p = ui.plot, sh = plotSheetSvg(p), t = sh.t, paper = sh.paper;
  const sel = (k, opts) => `<select data-plot="${k}">${opts.map(([v, n]) => `<option value="${v}" ${String(p[k]) === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  const lab = (t2, c) => `<label style="display:flex;flex-direction:column;gap:2px;font-size:12px">${t2}${c}</label>`;
  const paperOpts = [...Object.keys(PAPERS).map(k => [k, k.toUpperCase() + ' (' + PAPERS[k].join('×') + ' mm)']), ['custom', L('Özel (mm)…', 'Custom (mm)…')]];
  const scaleOpts = [['50', '1:50'], ['100', '1:100'], ['200', '1:200'], ['500', '1:500'], ['fit', L('Kağıda sığdır', 'Fit to paper')], ['custom', L('Özel (1:N)…', 'Custom (1:N)…')]];
  const customPaperCtl = p.paper === 'custom'
    ? lab(L('Genişlik (mm)', 'Width (mm)'), `<input type="number" min="${PLOT_PAPER_MIN}" max="${PLOT_PAPER_MAX}" step="1" data-plot="customW" value="${paper.w}" style="width:82px">`)
      + lab(L('Yükseklik (mm)', 'Height (mm)'), `<input type="number" min="${PLOT_PAPER_MIN}" max="${PLOT_PAPER_MAX}" step="1" data-plot="customH" value="${paper.h}" style="width:82px">`)
    : '';
  const customScaleCtl = p.scale === 'custom'
    ? lab(L('Özel ölçek (1:N)', 'Custom scale (1:N)'), `<span style="display:inline-flex;align-items:center;gap:4px"><span class="muted">1:</span><input type="number" min="${PLOT_SCALE_MIN}" max="${PLOT_SCALE_MAX}" step="1" data-plot="customScale" value="${plotScaleDen('custom', p.customScale)}" style="width:78px"></span>`)
    : '';
  const pvStyle = `display:block;max-width:100%;max-height:54vh;width:${paper.w >= paper.h ? `min(100%, ${Math.round(54 * paper.w / paper.h)}vh)` : 'auto'};height:${paper.w >= paper.h ? 'auto' : '54vh'}`;
  return `<h2>🖨 ${L('Çıktı ayarları', 'Plot setup')} <button class="btn sm" data-close>✕</button></h2>
    <div class="row plotctl" style="flex-wrap:wrap;gap:10px;margin-bottom:8px;align-items:flex-end">
      ${lab(L('Kağıt', 'Paper'), sel('paper', paperOpts))}
      ${customPaperCtl}
      ${lab(L('Yön', 'Orientation'), sel('orient', [['landscape', L('Yatay', 'Landscape')], ['portrait', L('Dikey', 'Portrait')]]))}
      ${lab(L('Ölçek', 'Scale'), sel('scale', scaleOpts))}
      ${customScaleCtl}
      ${lab(L('Alan', 'Area'), sel('area', [['all', L('Tüm plan', 'Whole plan')], ['view', L('Ekrandaki görünüm', 'Current view')], ['window', L('Pencere (seçilen alan)', 'Window (picked area)')]]))}
      ${lab(L('Çizgi stili', 'Line style'), `<select data-plot="style">${[['screen', L('Ekrandaki gibi', 'As on screen')], ['cad', L('Mimari CAD (kalem kalınlıkları)', 'Architectural CAD (pen weights)')]].map(([v, n]) => `<option value="${v}" ${plotStyle(p) === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}
      ${lab(L('Kenar boşluğu (mm)', 'Margin (mm)'), `<input type="number" min="0" max="40" step="1" data-plot="margin" value="${p.margin}" style="width:70px">`)}
      <label style="display:flex;gap:6px;align-items:center;font-size:12px"><input type="checkbox" data-plot="center" ${p.center ? 'checked' : ''}> ${L('Kağıda ortala', 'Center on paper')}</label>
      <button class="btn sm" data-plot-act="win">▭ ${L('Pencere seç…', 'Pick window…')}</button>
    </div>
    <div style="background:#94a3b8;border-radius:8px;padding:12px;display:flex;justify-content:center;align-items:center"><div style="box-shadow:0 4px 18px rgba(0,0,0,.35);max-width:100%;line-height:0">${sh.svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, `style="${pvStyle}"`)}</div></div>
    <p style="margin:8px 0 0;font-size:12px;${t.overflow ? 'color:var(--danger);font-weight:700' : 'color:var(--muted, #64748b)'}">${t.overflow
      ? '⚠ ' + L(`Plan bu ölçekte kağıda sığmıyor (${Math.round(t.pw)}×${Math.round(t.ph)} mm, alan ${Math.round(t.areaW)}×${Math.round(t.areaH)} mm) — kenarlar kesilecek. Daha büyük kağıt, küçük ölçek ya da "Kağıda sığdır" seç.`, `The plan does not fit at this scale (${Math.round(t.pw)}×${Math.round(t.ph)} mm on a ${Math.round(t.areaW)}×${Math.round(t.areaH)} mm area) — it will be clipped. Pick a larger paper, a smaller scale or "Fit to paper".`)
      : L(`Plan kağıtta ${Math.round(t.pw)}×${Math.round(t.ph)} mm.`, `The plan measures ${Math.round(t.pw)}×${Math.round(t.ph)} mm on paper.`)}</p>
    <div class="row" style="gap:8px;margin-top:10px"><button class="btn sm primary" data-plot-act="print">🖨 ${L('Yazdır / PDF', 'Print / PDF')}</button><button class="btn sm" data-plot-act="svg">⬇ SVG</button></div>`;
}
function openPlotDialog() { openModal(plotDialogHtml(), 'plot'); }
function plotPrint() {
  const p = ui.plot, { svg, paper } = plotSheetSvg(p), win = window.open('', '_blank');
  if (!win) return toast(L('Açılır pencere engellendi', 'Pop-up window blocked'));
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(P.name)}</title><style>@page{size:${plotPageSize(p, paper)};margin:0}html,body{margin:0}svg{display:block;width:${paper.w}mm;height:${paper.h}mm}</style></head><body>${svg}<script>setTimeout(()=>print(),400)<\/script></body></html>`);
  win.document.close();
}
$('#modal').addEventListener('change', e => {
  if (ui.modal !== 'plot') return;
  const t = e.target.closest('[data-plot]'); if (!t) return;
  const k = t.dataset.plot;
  if (k === 'customW' || k === 'customH') {
    const cur = paperMm(ui.plot);
    const nw = k === 'customW' ? Math.round(plotNum(t.value, PLOT_PAPER_MIN, PLOT_PAPER_MAX, cur.w)) : cur.w;
    const nh = k === 'customH' ? Math.round(plotNum(t.value, PLOT_PAPER_MIN, PLOT_PAPER_MAX, cur.h)) : cur.h;
    ui.plot.customW = nw; ui.plot.customH = nh;
    ui.plot.orient = nw < nh ? 'portrait' : 'landscape';
  } else if (k === 'customScale') {
    ui.plot.customScale = plotScaleDen('custom', t.value);
  } else if (k === 'margin') {
    ui.plot.margin = t.value === '' || !Number.isFinite(+t.value) ? 10 : Math.round(clamp(+t.value, 0, 40));
  } else if (k === 'orient') {
    ui.plot.orient = t.value === 'portrait' ? 'portrait' : 'landscape';
    if (ui.plot.paper === 'custom') {
      const cur = paperMm(ui.plot);
      ui.plot.customW = cur.w; ui.plot.customH = cur.h;
    }
  } else {
    ui.plot[k] = t.type === 'checkbox' ? t.checked : t.value;
  }
  if (k === 'area' && t.value === 'window' && !ui.plot.win) { startPlotWindow(); return; }
  openPlotDialog();
});
$('#modal').addEventListener('click', e => {
  if (ui.modal !== 'plot') return;
  const a = e.target.closest('[data-plot-act]'); if (!a) return;
  if (a.dataset.plotAct === 'win') startPlotWindow();
  else if (a.dataset.plotAct === 'print') plotPrint();
  else {
    const sh = plotSheetSvg(), tag = ui.plot.paper === 'custom' ? `${sh.paper.w}x${sh.paper.h}mm` : ui.plot.paper;
    download(fname('svg').replace(/\.svg$/, '-' + tag + '.svg'), new Blob([sh.svg], { type: 'image/svg+xml' }));
  }
});
// pencere seçimi: iletişim kutusu kapanır, tuvalde bir dikdörtgen sürüklenir, sonra geri açılır
function startPlotWindow() { closeModal(); if (ui.view3d) show3D(false); setTool('plotwin'); toast(L('Çıktı alanını tuvalde sürükleyerek seç', 'Drag the plot area on the canvas')); }


