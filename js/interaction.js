'use strict';

/* ---------- İşaretçi etkileşimi ---------- */
function setCursor(e) {
  const raw = wpos(e); ui.raw = raw; ui.shift = e.shiftKey; ui.lastE = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, fpPt: e.fpPt };
  let from = null;
  if (tool === 'wall' && ui.draw) from = ui.draw.start;
  else if (tool === 'dim' && ui.dimStart) from = ui.dimStart;
  else if (POLY_TOOLS.has(tool) && ui.polyPts && ui.polyPts.length) from = ui.polyPts[ui.polyPts.length - 1];
  else if (tool === 'calib' && ui.calib) from = null;
  else if (tool === 'mirror' && ui.mAxis) from = ui.mAxis;
  else if ((tool === 'section' || tool === 'axis') && ui.secStart) from = ui.secStart;
  else if (tool === 'draft' && ui.dr && ui.dr.pts.length && draftUi().mode !== 'rect' && draftUi().mode !== 'arc') from = ui.dr.pts[ui.dr.pts.length - 1]; // dikdörtgen ve yay açı kilidi kullanmaz
  ui.cur = ['wall', 'rect', 'poly', 'slab', 'void', 'zone', 'roofd', 'dim', 'calib', 'shape', 'mirror', 'section', 'axis', 'draft'].includes(tool) ? snapPt(raw, from, e) : null;
  if (tool === 'draft' && ui.dr && ui.dr.pts.length && ui.typed) ui.cur = draftTypedPt(ui.dr.pts[ui.dr.pts.length - 1], ui.cur, ui.typed, draftUi().mode);
  if (tool === 'wall' && ui.draw && ui.typed) {
    const a = ui.draw.start, l = typedCm(ui.typed) || 0, dx = ui.cur.x - a.x, dy = ui.cur.y - a.y, m = Math.hypot(dx, dy) || 1;
    ui.cur = { x: a.x + dx / m * l, y: a.y + dy / m * l, hit: null };
  }
  $('#coords').textContent = `x: ${fmtLen(raw.x)}   y: ${fmtLen(raw.y)}`;
}
cv.addEventListener('contextmenu', e => { e.preventDefault(); if (lpress || performance.now() - lpressAt < 1500) return; /* dokunmatik uzun basma kendi yolundan açar */ cvRight(e); });
/* Sağ tık: Seç aracında önce imlecin altındaki nesneyi seçer (menü eylemleri tıklanan nesneye uygulanır), sonra menüyü açar.
   Çizim sürerken Enter gibi bitirir (duvar zinciri, çokgen, çizim çizgisi); boştayken ikinci sağ tık Seç aracına döner. */
function cvRight(e) {
  if (tool === 'select') { rightPickSel(e); openCtxMenu(e); return; }
  if (tool === 'wall' && ui.draw) { ui.draw = null; ui.typed = ''; render(); return; }
  if (POLY_TOOLS.has(tool) && ui.polyPts && ui.polyPts.length) { finishPoly(); return; }
  if (tool === 'draft' && ui.dr && ui.dr.pts.length) { finishDraft(); return; }
  if (tool === 'place' || tool === 'wall' || POLY_TOOLS.has(tool) || tool === 'pen' || tool === 'draft') setTool('select');
}
// Sol tıkın seçim kuralı (grup = tüm üyeler, Alt / grup düzenleme = tek üye); zaten seçili nesne seçimi bozmaz (çoklu seçim kalır)
function rightPickSel(e) {
  if (e.shiftKey || ui.multiSel) return;
  const t = pickDataId(e), id = t && t.dataset && t.dataset.id, fd = id && find(id);
  if (!fd || sel.includes(id)) return;
  if (fd.o.grp && !e.altKey && !grpEditing(fd.o)) { const f = F(); sel = []; for (const arr in KINDS) for (const o of f[arr]) if (o.grp === fd.o.grp) sel.push(o.id); }
  else sel = [id];
  refresh();
}
cv.addEventListener('wheel', e => {
  e.preventDefault(); const r = cv.getBoundingClientRect();
  zoomAt(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
function cvDbl(e) {
  if (tool === 'wall') { ui.draw = null; ui.typed = ''; render(); }
  else if (POLY_TOOLS.has(tool)) finishPoly();
  else if (tool === 'select') {
    const t = e.target.closest('[data-id]'); const o = t && find(t.dataset.id);
    if (o && o.kind === 'room') askText(L('Oda adı', 'Room name'), o.o.name).then(n => { if (n) { o.o.name = n; commit(); refresh(); } });
    else if (o && (o.kind === 'slab' || o.kind === 'void' || o.kind === 'zone')) askText(L('Ad', 'Name'), o.o.name || '').then(n => { if (n != null) { o.o.name = n; commit(); refresh(); } });
    else if (o && o.kind === 'text') askText(o.o.note ? L('Yorum', 'Comment') : L('Metin', 'Text'), o.o.text).then(n => { if (n) { o.o.text = n; commit(); refresh(); } });
  }
}
cv.addEventListener('dblclick', cvDbl);
// data-low yüzeylerin (boşluk, serbest döşeme) alanı; eşitlikte boşluğu dolduran döşeme (2) boşluktan (1) önce gelir
function lowArea(t) { const r = find(t.dataset.id), o = r && r.o; return (o && o.pts && o.pts.length > 2 ? Math.abs(polyArea(o.pts)) : Infinity) + (3 - (+t.dataset.low || 0)) * 1e-3; }
function pickDataId(e) {
  // 1) "👆 Tıkla / Click me" rozeti her zaman en üst önceliklidir
  // 2) Mobilya/duvar/kapı gibi nesneler oda etiketinin altında kalmasın
  // 3) Altında nesne yoksa oda etiketi / oda çokgeni seçilir
  if (fp3DPick) return fp3DPick[0] ? { dataset: { id: fp3DPick[0] }, hasAttribute: () => false, closest: () => null } : null; // 3B ışını
  let first = null, roomHit = null, lowHit = null;
  for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
    const b = el.closest ? el.closest('[data-var-badge]') : null;
    if (b) return b;
    const t = el.closest ? el.closest('[data-id]') : null;
    if (!t || !pickable(t.dataset.id)) continue; // kilitli katman: tık alttakine geçer (#32)
    if (!first) first = t;
    if (t.hasAttribute('data-rlabel') || t.hasAttribute('data-rpoly')) {
      if (!roomHit) roomHit = t;
      continue;
    }
    // döşeme boşluğu (1) ve serbest döşeme (2) en geniş, en alttaki yüzeylerdir: yalnızca başka nesne yoksa
    if (t.hasAttribute('data-low')) {
      if (!lowHit || lowArea(t) < lowArea(lowHit)) lowHit = t; // küçük olan önce: büyük balkondaki boşluk, boşluğu dolduran döşeme
      continue;
    }
    return t;
  }
  return roomHit || lowHit || first;
}
/* ---------- Katmanlar: üst üste binen nesneler ----------
   Aynı türdeki nesnelerin dizideki sırası çizim sırasıdır (sonraki = üstte).
   2B bu sırayla çizer; 3B aynı sırayı stackLevels() ile küçük yükseklik
   farklarına çevirir, böylece çakışan yüzeyler titremez (z-fighting) ve
   3B'de de üstteki nesne üstte görünür. */
const LAYER_ARR = { furn: 'furn', room: 'rooms', slab: 'slabs', void: 'voids', zone: 'zones', text: 'texts', sketch: 'sketches', draft: 'drafts', dim: 'dims' };
// İmlecin altındaki tüm nesneler, en üstteki önce (rozetler hariç)
function idsAt(clientX, clientY) {
  if (fp3DPick) return fp3DPick.slice(); // 3B'den iletilen olay: ışının kestiği nesneler (en yakın önce)
  const out = [];
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const t = el.closest ? el.closest('[data-id]') : null;
    if (!t || t.dataset.varBadge) continue;
    const id = t.dataset.id;
    if (!out.includes(id) && find(id) && pickable(id)) out.push(id);
  }
  return out;
}
function objLabel(id) {
  const fd = find(id) || findAnyFloor(id); if (!fd) return id;
  const o = fd.o, k = (isEN() ? KIND_EN : KIND_TR)[fd.kind] || fd.kind;
  const nm = fd.kind === 'furn' ? (o.label || (BYID[o.type] ? itemName(BYID[o.type]) : o.name))
    : fd.kind === 'room' || fd.kind === 'slab' || fd.kind === 'void' || fd.kind === 'section' || fd.kind === 'axis' ? o.name : fd.kind === 'text' ? o.text
    : fd.kind === 'wall' ? fmtLen(wLen(o)) : fd.kind === 'op' ? o.type : '';
  return nm ? `${k} · ${nm}` : k;
}
// Ctrl+tık: aynı noktadaki bir alttaki nesneye geç (en alttan sonra tekrar en üste)
function cycleStackAt(e) {
  const ids = idsAt(e.clientX, e.clientY); if (!ids.length) return null;
  const cur = sel.length === 1 ? ids.indexOf(sel[0]) : -1, i = (cur + 1) % ids.length;
  sel = [ids[i]];
  if (ids.length > 1) toast(`${i + 1}/${ids.length}: ${objLabel(ids[i])}`);
  return ids[i];
}
const bbOverlap = (a, b) => a && b && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
// Seçili nesneleri kendi türlerinin dizisinde yeniden sıralar: 'front' | 'back' | 'up' | 'down'
function reorderSel(dir) {
  const f = F(), ids = new Set(sel); let changed = false;
  for (const [kind, arr] of Object.entries(LAYER_ARR)) {
    const list = f[arr] || []; if (!list.some(o => ids.has(o.id))) continue;
    const before = list.map(o => o.id).join();
    let out;
    if (dir === 'front' || dir === 'back') {
      const a = list.filter(o => ids.has(o.id)), b = list.filter(o => !ids.has(o.id));
      out = dir === 'front' ? b.concat(a) : a.concat(b);
    } else {
      // bir adım: seçili nesneyi örttüğü/örtüldüğü sıradaki ilk çakışan nesnenin öbür yanına al
      out = list.slice();
      const order = dir === 'up' ? out.filter(o => ids.has(o.id)).reverse() : out.filter(o => ids.has(o.id));
      for (const o of order) {
        const i = out.indexOf(o), bb = bboxOf(kind, o);
        let j = -1;
        if (dir === 'up') { for (let k = i + 1; k < out.length; k++) if (!ids.has(out[k].id) && bbOverlap(bb, bboxOf(kind, out[k]))) { j = k; break; } }
        else { for (let k = i - 1; k >= 0; k--) if (!ids.has(out[k].id) && bbOverlap(bb, bboxOf(kind, out[k]))) { j = k; break; } }
        if (j < 0) continue;
        out.splice(i, 1); out.splice(j, 0, o);
      }
    }
    f[arr] = out;
    if (out.map(o => o.id).join() !== before) changed = true;
  }
  if (!changed) { toast(L('Sıra değişmedi (çakışan nesne yok)', 'Order unchanged (nothing overlaps)')); return false; }
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  return true;
}
// 3B: çakışan nesneler için yığın seviyesi (0 = altında çakışan yok); dizi sırası korunur
function stackLevels(list, kind) {
  const bbs = list.map(o => bboxOf(kind, o)), lv = new Array(list.length).fill(0);
  for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) if (bbOverlap(bbs[i], bbs[j])) lv[i] = Math.max(lv[i], lv[j] + 1);
  return lv;
}
/* ---------- Ortak nesne eylem kaydı (#217) ----------
   Özellikler paneli (acts), sağ tık bağlam menüsü (openCtxMenu), dokunmatik çubuk (touchAct)
   ve komut satırı (cmdList) tek bir ortak eylem listesinden beslenir. */
const OBJ_ACTIONS = [
  // ---- Türe özel eylemler (panel + sağ tık menüsü üst bölümü) ----
  {
    id: 'split', group: 'kind', icon: '✂',
    label: ['Ortadan böl', 'Split in half'],
    when: c => c.k === 'wall',
    run: c => {
      const f = c.f || F();
      for (const { kind, o } of c.os) if (kind === 'wall') {
        const m = { x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 }, nw = mkWall(m, o.b);
        nw.t = o.t; nw.h = o.h; nw.wt = o.wt; if (o.color) nw.color = o.color; if (o.mul) nw.mul = o.mul; if (o.rs) nw.rs = o.rs; if (o.fs) nw.fs = o.fs;
        const L0 = wLen(o); o.b = m; f.walls.push(nw);
        f.ops.forEach(op => { if (op.wall === o.id && op.d > L0 / 2) { op.wall = nw.id; op.d -= L0 / 2; } });
      }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'splitx', group: 'kind', icon: '✂',
    label: c => { const xc = c.n === 1 && c.o ? wallCuts(c.o).length : 0; return [`Kesişimden böl (${xc})`, `Split at intersection (${xc})`]; },
    tip: ['Duvarı başka duvarlarla kesiştiği noktalardan böl', 'Split the wall where other walls cross it'],
    when: c => c.k === 'wall' && c.n === 1 && wallCuts(c.o).length > 0,
    run: c => {
      const w = c.os.find(x => x.kind === 'wall')?.o; if (!w) return;
      const cuts = wallCuts(w); let cur = w, base = 0;
      for (const cut of cuts) { const nw = splitWallAt(cur, cut - base); base = cut; cur = nw; }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'corner', group: 'kind', icon: '⌐',
    label: ['Köşe birleştir', 'Join corner'],
    tip: ['İki duvarı kesişimlerinde temiz bir L köşe yap (taşanı kırpar, kısayı uzatır)', 'Make a clean L corner where the two walls meet (trims overhangs, extends short walls)'],
    when: c => c.k === 'wall' && c.n === 2,
    run: c => {
      const ws = c.os.filter(x => x.kind === 'wall');
      if (ws.length !== 2 || !joinCorner(ws[0].o, ws[1].o)) { toast(L('Paralel duvarlar köşe yapamaz', 'Parallel walls cannot form a corner')); return; }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'wallstraight', group: 'kind', icon: '↦',
    label: ['Düzleştir', 'Straighten'],
    when: c => c.k === 'wall' && c.os.some(x => isCurved(x.o)),
    run: c => {
      const f = c.f || F();
      c.os.forEach(x => { if (x.kind === 'wall') { delete x.o.bulge; accFitOps(f, x.o); } });
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'walldetach', group: 'kind', icon: '⌂✕',
    label: ['Düz yap', 'Make flat'],
    tip: ['Duvarın üstünü yeniden düz yap (en yüksek noktada)', 'Make the wall top flat again (at its highest point)'],
    when: c => c.k === 'wall' && c.os.some(x => wallTopOn(x.o)),
    run: c => {
      let n = 0; for (const x of c.os) if (x.kind === 'wall' && detachWallTop(x.o)) n++;
      if (n) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
    }
  },
  {
    id: 'wallposNext', group: 'kind', icon: '↻',
    label: ['Sonraki konum', 'Next position'],
    when: c => c.k === 'wall' && c.n === 1 && Array.isArray(c.o.angles) && c.o.angles.length >= 2,
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'wall') cycleWallPos(o);
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'opflip', group: 'kind', icon: '↔',
    label: c => c.o && c.o.type === 'slide' ? ['Yön', 'Flip'] : ['Menteşe', 'Hinge'],
    when: c => c.k === 'op',
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'op') o.flip = o.flip ? 0 : 1;
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'opside', group: 'kind', icon: '↕',
    label: ['Açılış yönü', 'Swing side'],
    when: c => c.k === 'op' && c.o && c.o.type !== 'slide',
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'op') o.side = -(o.side || 1);
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'savepreset', group: 'kind', icon: '💾',
    label: ['Kütüphaneye kaydet', 'Save to library'],
    tip: ['Bu ölçü ve rengi kütüphaneye kaydet, tekrar tekrar yerleştir', 'Save this size and colour to the library and place it again'],
    when: c => c.k === 'op' && c.n === 1,
    run: () => savePresetSel()
  },
  {
    id: 'rot90', group: 'kind', icon: '⟳',
    label: ['90°', '90°'],
    when: c => c.k === 'furn',
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'furn') o.rot = (o.rot + 90) % 360;
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'swapwd', group: 'kind', icon: '⇄',
    label: ['En/Boy', 'Swap W/D'],
    when: c => c.k === 'furn' && c.o && c.o.k !== 'stairs',
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'furn') {
        [o.w, o.d] = [o.d, o.w];
        if ((o.k === 'poly' || o.k === 'roof') && o.pts) o.pts = o.pts.map(p => ({ x: p.y, y: p.x }));
        if (isParamRoof(o)) { if (o.ridgeDir === 'd') delete o.ridgeDir; else o.ridgeDir = 'd'; }
        if (o.k === 'roof' && Array.isArray(o.faces)) { o.faces = o.faces.map(f0 => f0.map(q => [q[1], q[0], q[2]]).reverse()); if (o.fbase) o.fbase = { w: o.fbase.d, d: o.fbase.w, h: o.fbase.h }; }
        if (Array.isArray(o.parts)) { o.parts = o.parts.map(q => Object.assign({}, q, { x: -q.y, y: q.x, rot: ((q.rot || 0) + 90) % 360 })); if (o.pbase) o.pbase = { w: o.pbase.d, d: o.pbase.w, h: o.pbase.h }; }
      }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'tiltx', group: 'kind', panelMore: true, icon: '⤾',
    label: ['X 90°', 'X 90°'],
    tip: ['X ekseninde 90° yatır (ör. dolabı sırtüstü yatır)', 'Tilt 90° about X (e.g. lay a cabinet on its back)'],
    when: c => c.k === 'furn' && c.o && !NO_TILT_K.has(c.o.k),
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'furn' && !NO_TILT_K.has(o.k)) { const v = ((+o.rx || 0) + 90) % 360; if (v) o.rx = v; else delete o.rx; }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'tilty', group: 'kind', panelMore: true, icon: '⤿',
    label: ['Y 90°', 'Y 90°'],
    tip: ['Y ekseninde 90° yatır (yan yatır)', 'Tilt 90° about Y (lay it on its side)'],
    when: c => c.k === 'furn' && c.o && !NO_TILT_K.has(c.o.k),
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'furn' && !NO_TILT_K.has(o.k)) { const v = ((+o.ry || 0) + 90) % 360; if (v) o.ry = v; else delete o.ry; }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'upright', group: 'kind', panelMore: true, icon: '↺',
    label: ['Dik', 'Upright'],
    when: c => c.k === 'furn' && c.o && !NO_TILT_K.has(c.o.k) && c.os.some(x => furnTilted(x.o)),
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'furn') { delete o.rx; delete o.ry; }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'stairalign', group: 'kind', icon: '⇔',
    label: ['Kapıya / duvarlara hizala', 'Align to door / walls'],
    tip: ['En yakın kapının ortasına ya da iki duvarın arasına hizala', 'Line up with the nearest door or with the gap between two walls'],
    when: c => c.k === 'furn' && c.n === 1 && c.o && c.o.k === 'stairs',
    run: c => {
      let n = 0; for (const { o } of c.os) if (o.k === 'stairs' && !isLocked(o) && stairSnap(o, { x: o.x, y: o.y }, { prefRot: o.rot })) n++;
      if (!n) return toast(L('Yakında kapı ya da iki duvar arası boşluk yok', 'No door or gap between two walls nearby'));
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'stairfit', group: 'kind', icon: '⇕',
    label: ['Kat yüksekliğine eşitle', 'Match storey height'],
    panelLabel: () => [`Kat yüksekliğine eşitle (${curFloorPitch()} cm)`, `Match storey height (${curFloorPitch()} cm)`],
    when: c => c.k === 'furn' && c.n === 1 && c.o && c.o.k === 'stairs',
    run: c => {
      for (const { o } of c.os) if (o.k === 'stairs') { o.h = stairFitH(o, curFloorPitch()); o.stepN = Math.round(o.h / 17.5); }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'stairup', group: 'kind', icon: '⧉',
    label: () => P.floors[fi + 1] ? ['Üst kata devam ettir', 'Continue to the floor above'] : ['Üst kat ekle + devam ettir', 'Add a floor above + continue'],
    tip: ['Aynı merdiveni bir üst kata da koy (kat yoksa eklenir); yüksek binalar için', 'Put the same stair on the floor above too (adds the floor if needed); for tall buildings'],
    when: c => c.k === 'furn' && c.n === 1 && c.o && c.o.k === 'stairs',
    run: c => {
      const o = c.os[0] && c.os[0].o; if (!o || o.k !== 'stairs') return;
      if (!P.floors[fi + 1]) P.floors.push(newFloor(L('Kat ', 'Floor ') + P.floors.length));
      const up = P.floors[fi + 1], cp = JSON.parse(JSON.stringify(o));
      cp.id = uid(); delete cp.grp; delete cp.lock; delete cp.elev; stairDefaults(cp, floorPitch(fi + 1)); cp.d = o.d;
      up.furn.push(cp); linkStairVoid(o);
      fi++; sel = [cp.id]; commit(); refresh(); if (ui.view3d && T3) { sync3DFloors(); schedBuild3D(); }
      toast(L('🪜 Merdiven üst kata devam ediyor', '🪜 The stair continues to the floor above'));
    }
  },
  {
    id: 'stairvoid', group: 'kind', icon: '⬚',
    label: ['Üst katta boşluk aç', 'Open stairwell above'],
    when: c => c.k === 'furn' && c.n === 1 && c.o && c.o.k === 'stairs' && !!P.floors[fi + 1] && !stairVoidOf(c.o),
    run: c => {
      for (const { o } of c.os) if (o.k === 'stairs') linkStairVoid(o);
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'rooffit', group: 'kind', icon: '⌂',
    label: ['Duvarlara oturt', 'Fit to walls'],
    tip: ['Çatıyı bu kattaki duvarların dış hattına ve yüksekliğine oturt; alın duvarları çatıya kadar uzar', 'Fit the roof to the outer line and height of the walls on this floor; gable walls grow up to the roof'],
    when: c => c.k === 'furn' && c.n === 1 && isParamRoof(c.o),
    run: c => {
      const wf = roofWallFloor();
      if (!wf) { toast(L('Altında dolu duvar yok — çatıyı 🛖 Çatı çiz aracıyla istediğin yere çiz, ölçü ve yüksekliğini panelden yaz', 'No solid walls below — draw the roof anywhere with the 🛖 Draw roof tool and type its size and height in the panel')); return; }
      let n = 0, nw = 0;
      for (const { o } of c.os) if (isParamRoof(o) && roofFitWalls(o, wf.f, wf.dz)) {
        n++; const fs = surfFacesOn({ o, floorIdx: fi }, wf.i);
        for (const w of wf.f.walls) if (canAttachWall(w) && !isLocked(w) && pickable(w.id) && attachWallTop(w, fs, wf.f) && wallTopOn(w)) nw++;
      }
      if (!n) return;
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
      toast(L('Çatı duvarlara oturtuldu', 'Roof fitted to the walls') + (nw ? L(` · ${nw} duvar çatıya uzatıldı`, ` · ${nw} wall(s) extended up to the roof`) : ''));
    }
  },
  {
    id: 'roofframe', group: 'kind', icon: '🪵',
    label: c => F().furn.some(x => x.fr === c.o.id) ? ['Mertek & aşıkları yenile', 'Regenerate rafters & purlins'] : ['Mertek & aşık ekle', 'Add rafters & purlins'],
    tip: ['Çatının altına mertekleri (eğimli) ve aşıkları (mahya boyunca) aralıklarla diz; aralıkları aşağıdan ayarla', 'Lay rafters (along the slope) and purlins (along the ridge) under the roof at the spacings set below'],
    when: c => c.k === 'furn' && c.n === 1 && isParamRoof(c.o) && !roofP(c.o).flat && roofP(c.o).type !== 'hip' && !(Array.isArray(c.o.pts) && c.o.pts.length >= 3), // beşik / tek eğimli, özel çokgensiz
    run: c => {
      const roof = c.o, list = roofFraming(roof, { rafterSpacing: roof.fsp, purlinSpacing: roof.psp });
      if (!list) { toast(L('Mertek ve aşık yalnız beşik ve tek eğimli çatılarda üretilir (kırma ya da özel çokgen çatılarda değil)', 'Rafters and purlins are built for gable and shed roofs only (not hip or custom-outline roofs)')); return; }
      deleteIds(F().furn.filter(x => x.fr === roof.id).map(x => x.id));
      for (const m of list) { const o = mkFurn(BYID[m.type], m.x, m.y, m.rot); o.w = m.w; o.d = m.d; o.h = m.h; o.elev = m.elev; if (m.ry) o.ry = m.ry; o.fr = roof.id; F().furn.push(o); }
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
      toast(L(`${list.length} mertek / aşık eklendi`, `Added ${list.length} rafters / purlins`));
    }
  },
  {
    id: 'roofframeclr', group: 'kind', icon: '✖',
    label: ['Mertek & aşıkları sil', 'Remove rafters & purlins'],
    when: c => c.k === 'furn' && c.n === 1 && isParamRoof(c.o) && F().furn.some(x => x.fr === c.o.id),
    run: c => { deleteIds(F().furn.filter(x => x.fr === c.o.id).map(x => x.id)); sel = []; commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
  },
  {
    id: 'roofhipauto', group: 'kind', icon: '↺',
    label: ['Eşit eğim', 'Equal pitch'],
    tip: ['Uç yüzler yan yüzlerle aynı eğimde olsun', 'Make the end faces as steep as the sides'],
    when: c => c.k === 'furn' && c.n === 1 && isParamRoof(c.o) && roofP(c.o).type === 'hip' && roofP(c.o).hip != null,
    run: c => {
      for (const { o } of c.os) if (isParamRoof(o)) delete o.hip;
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'rampfit', group: 'kind', icon: '↔',
    label: ['%8 için uzat', 'Lengthen to 8%'],
    panelLabel: c => [`%8 için uzat (${Math.ceil(c.o.h / 0.08)} cm)`, `Lengthen to 8% (${Math.ceil(c.o.h / 0.08)} cm)`],
    tip: ['Kot farkını koruyup uzunluğu %8 eğime göre ayarla', 'Keep the rise and lengthen the ramp to an 8% slope'],
    when: c => c.k === 'furn' && c.n === 1 && c.o && c.o.k === 'ramp' && rampSlope(c.o).pct > 8 && rampType(c.o) === 'accessible',
    run: c => {
      for (const { o } of c.os) if (o.k === 'ramp' && o.h > 0) o.d = Math.ceil(o.h / 0.08);
      commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    }
  },
  {
    id: 'redetect', group: 'kind', icon: '↻',
    label: ['Yeniden algıla', 'Redetect'],
    when: c => c.k === 'room',
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'room') { if (roomRedetect(o)) roomWbSet(o); else toast(L('Oda yeniden algılanamadı', 'Room could not be redetected')); }
      commit(); refresh();
    }
  },
  {
    id: 'roomwb', group: 'kind', icon: '🔗',
    label: c => c.o && c.o.wb ? ['Duvarlarını izliyor', 'Follows its walls'] : ['Duvarlarını izlesin', 'Follow its walls'],
    tip: ['Açıkken oda, bir duvar taşınınca köşelerini ve alanını kendiliğinden günceller', 'When on, the room updates its corners and area by itself when a wall moves'],
    active: c => !!(c.o && c.o.wb),
    ariaPressed: c => !!(c.o && c.o.wb),
    when: c => c.k === 'room' && c.n === 1,
    run: c => {
      for (const { kind, o } of c.os) if (kind === 'room') { if (o.wb) delete o.wb; else if (roomRedetect(o)) roomWbSet(o); else toast(L('Oda duvarlardan algılanamadı: kapalı bir alan olmalı', 'The room could not be found from the walls: it must be enclosed')); }
      commit(); refresh();
    }
  },
  {
    id: 'roomlights_on', act: 'roomlights', data: { on: '1' }, group: 'kind', icon: '💡',
    label: ['Işıkları aç', 'Lights on'],
    panelLabel: ['Hepsini aç', 'All on'],
    when: c => c.k === 'room' && c.n === 1 && roomLights(c.o).length > 0,
    run: c => {
      let n = 0; for (const { kind, o } of c.os) if (kind === 'room') for (const x of roomLights(o)) { delete x.lon; n++; }
      if (n) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
    }
  },
  {
    id: 'roomlights_off', act: 'roomlights', data: { on: '0' }, group: 'kind', icon: '💡',
    label: ['Işıkları kapat', 'Lights off'],
    panelLabel: ['Hepsini kapat', 'All off'],
    when: c => c.k === 'room' && c.n === 1 && roomLights(c.o).length > 0,
    run: c => {
      let n = 0; for (const { kind, o } of c.os) if (kind === 'room') for (const x of roomLights(o)) { x.lon = 0; n++; }
      if (n) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
    }
  },
  {
    id: 'secflip', group: 'kind', icon: '⇅',
    label: ['Yönü çevir', 'Flip direction'],
    when: c => c.k === 'section' && c.n === 1,
    run: c => {
      const sco = c.o; if (!sco) return;
      sco.dir = -(sco.dir || 1); commit(); refresh();
      if (ui.secCut === sco.id) { applySecClip(); lookAtSection(sco); }
    }
  },
  {
    id: 'sec3d', group: 'kind', icon: '✂',
    label: c => c.o && ui.secCut === c.o.id ? ['3B kesiti kapat', 'Close 3D cut'] : ['3B kesit', '3D cutaway'],
    primary: c => !!(c.o && ui.secCut === c.o.id),
    active: c => !!(c.o && ui.secCut === c.o.id),
    when: c => c.k === 'section' && c.n === 1,
    run: c => {
      const sco = c.o; if (!sco) return;
      ui.secCut = ui.secCut === sco.id ? null : sco.id;
      if (ui.secCut && !ui.view3d) with3D(() => { lookAtSection(sco); renderProps(); });
      else { applySecClip(); if (ui.secCut && ui.view3d) lookAtSection(sco); }
      renderProps();
    }
  },
  {
    id: 'secdraw', group: 'kind', icon: '📐',
    label: ['Kesit çizimi', 'Section drawing'],
    when: c => c.k === 'section' && c.n === 1,
    run: c => { if (c.o) showElev(true, 'sec:' + c.o.id); }
  },
  {
    id: 'axcopy', group: 'kind', icon: '⧉',
    label: ['Tüm katlara kopyala', 'Copy to all floors'],
    tip: ['Seçili aksları diğer bütün katlara kopyalar (aynı adlı aks varsa yerini günceller)', 'Copies the selected axes to every other floor (an axis with the same name there is moved to match)'],
    when: c => c.k === 'axis',
    run: c => {
      const axs = c.os.filter(x => x.kind === 'axis').map(x => x.o); if (!axs.length) return;
      if (P.floors.length < 2) return toast(L('Başka kat yok', 'There is no other floor'));
      axisCopyAll(axs); commit();
      toast(L(`⧉ ${axs.length} aks ${P.floors.length - 1} kata kopyalandı`, `⧉ ${axs.length} axis/axes copied to ${P.floors.length - 1} floor(s)`));
    }
  },
  {
    id: 'axgrid', group: 'kind', icon: '⊞',
    label: ['Aks ızgarası…', 'Axis grid…'],
    cmd: { tr: 'Aks ızgarası oluştur', en: 'Create an axis grid', in3d: false, alias: 'grid ızgara aks axis column kolon structure yapı' },
    when: c => c.k === 'axis',
    run: () => axisGridPrompt()
  },

  // ---- Grup & düzen eylemleri ----
  {
    id: 'group', group: 'group', icon: '📦', key: 'Ctrl+G',
    label: c => {
      const ng = new Set(c.gsAll.map(x => x.o.grp).filter(Boolean)).size, nf = new Set(c.gsAll.map(x => x.floorIdx ?? fi)).size;
      return ng >= 2 ? ['Grupları birleştir', 'Merge groups'] : nf > 1 ? ['Katlar arası grupla', 'Group across floors'] : ['Grupla', 'Group'];
    },
    cmd: { icon: '⛓', tr: 'Grupla', en: 'Group', in3d: false },
    when: c => c.gsAll.length >= 2,
    run: () => groupSel()
  },
  {
    id: 'ungroup', group: 'group', icon: '📦✕', key: 'Ctrl+Shift+G',
    label: ['Grubu çöz', 'Ungroup'],
    cmd: { icon: '⛓', in3d: false },
    when: c => c.gsAll.some(x => x.o.grp),
    run: () => ungroupSel()
  },
  {
    id: 'grpJoin', group: 'group',
    icon: c => c.vc && c.vc.type === 'merge' ? '🔗' : '➕',
    label: c => c.vc && c.vc.type === 'merge' ? ['Tek ayarlanabilir grupta birleştir', 'Merge into one adjustable group'] : [`Gruba ekle (${c.vc ? c.vc.os.length : 0})`, `Add to group (${c.vc ? c.vc.os.length : 0})`],
    when: c => !!(c.vc && (c.vc.type === 'merge' || c.vc.type === 'join')),
    run: c => {
      const vc = c.vc || varContainer(); if (!vc) return;
      if (vc.type === 'merge') {
        const m = groupObjs(vc.os);
        if (m) { commit(L('Grupları birleştir', 'Merge groups')); refresh(); if (ui.view3d && T3) schedBuild3D(); toast(L(`Tek ayarlanabilir grup – ${m.n} düzen`, `One adjustable group – ${m.n} layouts`)); }
      } else if (vc.type === 'join') {
        joinGroup(vc.rec, vc.os); sel = groupMemberIds(vc.rec.id); commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
        toast(L('Gruba eklendi – düzenler korundu', 'Added to the group – layouts kept'));
      }
    }
  },
  {
    id: 'grpEdit', group: 'group',
    icon: c => c.vc && c.vc.type === 'group' && ui.grpEdit && ui.grpEdit.id === c.vc.rec.id && ui.grpEdit.fl === F().id ? '✓' : '✏️',
    label: c => c.vc && c.vc.type === 'group' && ui.grpEdit && ui.grpEdit.id === c.vc.rec.id && ui.grpEdit.fl === F().id ? ['Düzenlemeyi bitir', 'Done editing'] : ['Üyeleri düzenle', 'Edit members'],
    when: c => !!(c.vc && c.vc.type === 'group'),
    run: c => {
      const vc = c.vc || varContainer();
      if (ui.grpEdit && (!vc || vc.type !== 'group' || vc.rec.id === ui.grpEdit.id)) stopGrpEdit();
      else if (vc && vc.type === 'group') startGrpEdit(vc.rec);
      refresh();
    }
  },
  {
    id: 'varInit', group: 'group', icon: '🔄',
    label: ['Ayarlanabilir Yap', 'Make Adjustable'],
    when: (c, s) => s === 'ctx' && !!(c.vc && c.vc.type === 'group' && !c.vcVars.length),
    run: () => varAction('varInit', null)
  },
  {
    id: 'varNext', group: 'group', icon: '↻',
    label: ['Sonraki düzen', 'Next layout'],
    when: (c, s) => s === 'ctx' && !!(c.vc && c.vcVars.length >= 2),
    run: () => varAction('varNext', null)
  },

  // ---- Ortak düzenleme eylemleri ----
  {
    id: 'lock', group: 'edit', cmed: 'lock',
    icon: c => c.allLk ? '🔓' : '🔒',
    label: c => c.allLk ? ['Kilidi aç', 'Unlock'] : ['Kilitle', 'Lock'],
    tip: ['Kilitli nesne fareyle / klavyeyle taşınmaz, boyutlanmaz, silinmez', 'A locked object cannot be moved, resized or deleted by mouse or keys'],
    active: c => c.allLk,
    when: c => c.lockable.length > 0,
    run: () => { toggleLockSel(); if (ui.view3d && T3) refreshSel3D(); }
  },
  {
    id: 'hide', group: 'edit', cmed: 'hide', icon: '🙈',
    label: ['Gizle', 'Hide'],
    tip: ['Bu ögeyi gizle (Gizli ögeler panelinden geri açılabilir)', 'Hide this item (restore later from Hidden items)'],
    cmd: { tr: 'Seçili ögeleri gizle', en: 'Hide selected items', in3d: true, alias: 'gizle hide visibility' },
    when: c => c.lockable.length > 0,
    run: () => hideSel()
  },
  {
    id: 'copy', group: 'edit', cmed: 'copy', icon: '📋', key: 'Ctrl+C',
    label: ['Kopyala', 'Copy'],
    when: c => c.hasSel,
    run: () => { copySel(); renderProps(); }
  },
  {
    id: 'paste', group: 'edit', cmed: 'paste', icon: '📥', key: 'Ctrl+V',
    label: ['Yapıştır', 'Paste'],
    when: c => c.hasClip && c.hasSel,
    run: c => paste(false, c.worldPt && !c.hasSel && !c.in3d ? c.worldPt : null)
  },
  {
    id: 'pasteInPlace', act: 'pasteInPlace', cmed: 'pasteInPlace', group: 'edit', icon: '📌', key: 'Ctrl+Shift+V',
    label: ['Yerine yapıştır', 'Paste in place'],
    tip: ['Kopyalanan nesneleri özgün X/Y konumuna yapıştır', 'Paste copied objects at their exact original XY coordinates'],
    cmd: { in3d: true, alias: 'paste exact origin original floor kat yapıştır yerine aynı konum' },
    when: (c, surf) => c.hasClip && c.hasSel && surf !== 'panel',
    run: () => paste(false, 'place')
  },
  {
    id: 'dup', group: 'edit', cmed: 'dup', icon: '⧉', key: 'Ctrl+D',
    label: ['Çoğalt', 'Duplicate'],
    cmd: { in3d: false, alias: 'copy kopyala' },
    when: c => c.hasSel,
    run: () => paste(true)
  },
  {
    id: 'del', group: 'edit', cmed: 'del', icon: '🗑', key: 'Del', danger: true,
    label: ['Sil', 'Delete'],
    cmd: { tr: 'Seçileni sil', en: 'Delete selection', in3d: true },
    when: c => c.hasSel,
    run: () => deleteSel()
  },

  // ---- Dönüştür (sağ tık alt menüsünde) ----
  {
    id: 'flipH', group: 'xform', cmxf: 'flipH', icon: '⇋', key: 'Shift+H',
    label: ['Yatay aynala', 'Flip horizontal'],
    panelLabel: ['Yatay aynala', 'Flip H'],
    cmd: { in3d: false, alias: 'mirror ayna' },
    when: c => c.canXform,
    run: () => flipSel('h')
  },
  {
    id: 'flipV', group: 'xform', cmxf: 'flipV', icon: '⇵', key: 'Shift+V',
    label: ['Dikey aynala', 'Flip vertical'],
    panelLabel: ['Dikey aynala', 'Flip V'],
    cmd: { in3d: false, alias: 'mirror ayna' },
    when: c => c.canXform,
    run: () => flipSel('v')
  },
  {
    id: 'mirror', group: 'xform', cmxf: 'mirror', icon: '🪞', key: 'I',
    label: ['Eksene göre aynala…', 'Mirror about axis…'],
    panelLabel: ['Eksene göre…', 'Mirror…'],
    when: c => c.canXform,
    run: () => setTool('mirror')
  },
  {
    id: 'scale', group: 'xform', cmxf: 'scale', icon: '⤢',
    label: ['Ölçekle…', 'Scale…'],
    cmd: { tr: 'Ölçekle', en: 'Scale', in3d: false, alias: 'resize boyutlandır' },
    when: c => c.canXform,
    run: () => scaleSelPrompt()
  },

  // ---- Katman sırası (sağ tık alt menüsünde) ----
  { id: 'layer_front', act: 'layer', dir: 'front', cmlayer: 'front', group: 'layer', icon: '⤒', key: 'Ctrl+Shift+]', label: ['En öne getir', 'Bring to front'], when: c => c.canLayer, run: () => reorderSel('front') },
  { id: 'layer_up', act: 'layer', dir: 'up', cmlayer: 'up', group: 'layer', icon: '↑', key: 'Ctrl+]', label: ['Bir öne', 'Bring forward'], when: c => c.canLayer, run: () => reorderSel('up') },
  { id: 'layer_down', act: 'layer', dir: 'down', cmlayer: 'down', group: 'layer', icon: '↓', key: 'Ctrl+[', label: ['Bir arkaya', 'Send backward'], when: c => c.canLayer, run: () => reorderSel('down') },
  { id: 'layer_back', act: 'layer', dir: 'back', cmlayer: 'back', group: 'layer', icon: '⤓', key: 'Ctrl+Shift+[', label: ['En arkaya gönder', 'Send to back'], when: c => c.canLayer, run: () => reorderSel('back') },

  // ---- Boş alan / Tuval eylemleri (#218) ----
  {
    id: 'pasteHere', act: 'paste', cmed: 'paste', group: 'canvas', icon: '📥', key: 'Ctrl+V',
    label: c => c.worldPt && !c.in3d ? ['Buraya yapıştır', 'Paste here'] : ['Yapıştır', 'Paste'],
    disabled: c => !c.hasClip,
    when: c => !c.hasSel && (!c.in3d || c.hasClip),
    run: c => paste(false, c.worldPt && !c.in3d ? c.worldPt : null)
  },
  {
    id: 'pasteInPlaceCanvas', act: 'pasteInPlace', cmed: 'pasteInPlace', group: 'canvas', icon: '📌', key: 'Ctrl+Shift+V',
    label: ['Yerine yapıştır', 'Paste in place'],
    tip: ['Kopyalanan nesneleri özgün X/Y konumuna yapıştır', 'Paste copied objects at their exact original XY coordinates'],
    when: c => !c.hasSel && c.hasClip,
    run: () => paste(false, 'place')
  },
  {
    id: 'selall', group: 'canvas', icon: '⬚', key: 'Ctrl+A', touchId: 'all',
    label: ['Tümünü seç', 'Select all'],
    cmd: { in3d: false },
    when: c => !c.hasSel,
    run: () => { sel = allPickableIds(); refresh(); if (ui.view3d && T3) refreshSel3D(); }
  },
  {
    id: 'fit', group: 'canvas', icon: '⤢', key: '0',
    label: ['Görünümü sığdır', 'Fit view'],
    cmd: { tr: 'Sığdır', en: 'Zoom to fit', in3d: true, alias: 'zoom extents yakınlaştır' },
    when: c => !c.hasSel,
    run: () => (ui.view3d ? set3DCam('fit') : fit())
  },
  {
    id: 'unhideall', group: 'canvas', icon: '👁',
    label: c => c.hiddenCount > 0 ? [`Gizli ögeleri aç (${c.hiddenCount})`, `Show hidden items (${c.hiddenCount})`] : ['Gizli ögeleri aç', 'Show hidden items'],
    cmd: { tr: 'Gizli ögeleri aç', en: 'Show hidden items', in3d: true, alias: 'göster unhide restore hidden items gizli' },
    disabled: c => !c.hiddenCount,
    when: c => !c.hasSel,
    run: () => unhideAll()
  }
];
const OBJ_ACTION_MAP = Object.fromEntries(OBJ_ACTIONS.map(a => [a.id, a]));
const actVal = (v, ctx) => typeof v === 'function' ? v(ctx) : v;
function actionCtx(opts = {}) {
  const f = opts.f || (typeof F === 'function' ? F() : null);
  const ids = opts.ids || [];
  let os = opts.os;
  if (!os) os = sel.length ? selObjs() : (ids.length ? [find(ids[0]) || findAnyFloor(ids[0])].filter(Boolean) : []);
  const kinds = [...new Set(os.map(x => x.kind))];
  const k = kinds.length === 1 ? kinds[0] : null;
  const o = (os.length === 1 || k) && os[0] ? os[0].o : null;
  const lockable = os.filter(x => x.kind !== 'bg');
  const allLk = !!(lockable.length && lockable.every(x => isLocked(x.o)));
  const gsAll = os.filter(x => GROUPABLE[x.kind]);
  const vc = typeof varContainer === 'function' ? varContainer() : null;
  const vcVars = vc ? (vc.type === 'room' ? (vc.o.vars || []) : vc.type === 'group' ? (vc.rec.vars || []) : []) : [];
  const hiddenCount = opts.hiddenCount != null ? opts.hiddenCount : (typeof hiddenItems === 'function' ? hiddenItems().length : 0);
  return {
    f, os, n: os.length, kinds, k, o, ids,
    hasSel: os.length > 0,
    hasClip: !!(ui.clip && ui.clip.length),
    lockable, allLk,
    canXform: os.some(x => XFORM_KINDS.has(x.kind)),
    canLayer: os.some(x => LAYER_ARR[x.kind]),
    gsAll, vc, vcVars, hiddenCount,
    in3d: !!opts.in3d,
    worldPt: opts.worldPt || null,
    data: opts.data || {}
  };
}
function actLabel(a, ctx, surface = 'ctx') {
  const raw = surface === 'panel' && a.panelLabel ? actVal(a.panelLabel, ctx)
    : surface === 'ctx' && a.ctxLabel ? actVal(a.ctxLabel, ctx)
    : actVal(a.label, ctx);
  return Array.isArray(raw) ? L(raw[0], raw[1]) : String(raw || '');
}
function actionsFor(group, ctx, surface = 'ctx') {
  return OBJ_ACTIONS.filter(a => a.group === group && (!a.when || a.when(ctx, surface)));
}
const kindActionsFor = (ctx, surface = 'ctx') => actionsFor('kind', ctx, surface);
const groupActionsFor = (ctx, surface = 'ctx') => actionsFor('group', ctx, surface);
const editActionsFor = (ctx, surface = 'ctx') => actionsFor('edit', ctx, surface);
const xformActionsFor = (ctx, surface = 'ctx') => actionsFor('xform', ctx, surface);
const layerActionsFor = (ctx, surface = 'ctx') => actionsFor('layer', ctx, surface);
const canvasActionsFor = (ctx, surface = 'ctx') => actionsFor('canvas', ctx, surface);
function panelBtnHtml(a, ctx, iconOnly = false) {
  const act = a.act || a.id, icon = actVal(a.icon, ctx) || '', lbl = actLabel(a, ctx, 'panel');
  const text = iconOnly ? (PICON[a.id === 'lock' && ctx.allLk ? 'unlock' : a.id] || icon || esc(lbl)) : PICON[a.id] ? `${PICON[a.id]} ${esc(lbl)}` : icon ? `${icon} ${esc(lbl)}` : esc(lbl);
  const cls = [iconOnly ? 'btn sm pib' : 'btn sm'];
  if (a.primary && a.primary(ctx)) cls.push('primary');
  if (a.active && a.active(ctx)) cls.push('on');
  const tipRaw = actVal(a.tip, ctx), tip = Array.isArray(tipRaw) ? L(tipRaw[0], tipRaw[1]) : (tipRaw || '');
  const title0 = iconOnly ? (tip ? `${lbl}: ${tip}` : lbl) : tip;
  const title = a.key ? (title0 ? `${title0} (${a.key})` : a.key) : title0;
  const titleAttr = title ? ` title="${esc(title)}"${iconOnly ? ` aria-label="${esc(lbl)}"` : ''}` : '';
  const styleAttr = a.danger ? (iconOnly ? ' data-danger="1"' : ' style="color:var(--danger)"') : '';
  const pressedAttr = a.ariaPressed ? ` aria-pressed="${!!a.ariaPressed(ctx)}"` : '';
  const data = a.data ? actVal(a.data, ctx) : null;
  const dataAttrs = data ? Object.entries(data).map(([k, v]) => ` data-${k}="${esc(String(v))}"`).join('') : '';
  const disAttr = a.disabled && a.disabled(ctx) ? ' disabled' : '';
  return `<button class="${cls.join(' ')}" data-act="${esc(act)}"${dataAttrs}${titleAttr}${styleAttr}${pressedAttr}${disAttr}>${text}</button>`;
}
/* Özellik paneli araç çubuğu: sık kullanılan düzenleme eylemleri (kilit, gizle, kopyala, çoğalt, sil) başlığın yanında
   yalnız simgeli düğmeler; dönüştürme ve katman sırası "⋯" menüsünde (sağ tık menüsüyle aynı eylem kaydı). Simgeler
   tek renkli çizgi SVG'ler (currentColor), böylece iki temada da sade görünür. */
const picon = d => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PICON = {
  lock: picon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  unlock: picon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>'),
  hide: picon('<path d="M3 3l18 18"/><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.6 3.2M6.3 7.6C4.2 9.1 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.2-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  copy: picon('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>'),
  paste: picon('<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3h6v2"/>'),
  dup: picon('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11M14 11v6M11 14h6"/>'),
  del: picon('<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
  savepreset: picon('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>'),
  roomwb: picon('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  secdraw: picon('<path d="M3 17L17 3l4 4L7 21H3z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>'),
  group: picon('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
  ungroup: picon('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M8 10l8 6M16 10l-8 6"/>'),
  varInit: picon('<path d="M20 11a8 8 0 0 0-14-5l-2 2M4 13a8 8 0 0 0 14 5l2-2"/><path d="M4 4v4h4M20 20v-4h-4"/>'),
  more: picon('<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>'),
};
function propsBarHtml(ctx) {
  const ed = editActionsFor(ctx, 'panel'), more = xformActionsFor(ctx, 'panel').length + layerActionsFor(ctx, 'panel').length + kindActionsFor(ctx, 'panel').filter(a => a.panelMore).length;
  if (!ed.length && !more) return '';
  return '<div class="pbar">' + ed.map(a => panelBtnHtml(a, ctx, true)).join('')
    + (more ? `<button class="btn sm pib" data-pmore title="${L('Daha fazla: aynala, ölçekle, katman sırası', 'More: flip, mirror, scale, layer order')}" aria-label="${L('Daha fazla', 'More')}" aria-haspopup="menu">${PICON.more}</button>` : '') + '</div>';
}
function ctxBtnHtml(a, ctx) {
  const act = a.act || a.id, icon = actVal(a.icon, ctx) || '', lbl = actLabel(a, ctx, 'ctx');
  const text = icon ? `${icon} ${esc(lbl)}` : esc(lbl);
  const cls = [];
  if (a.active && a.active(ctx)) cls.push('on');
  if (a.danger) cls.push('danger');
  const clsAttr = cls.length ? ` class="${cls.join(' ')}"` : '';
  const tipRaw = actVal(a.tip, ctx), tip = Array.isArray(tipRaw) ? L(tipRaw[0], tipRaw[1]) : (tipRaw || '');
  const titleAttr = tip ? ` title="${esc(tip)}"` : '';
  const attrs = [`data-act="${esc(act)}"`, `data-actid="${esc(a.id)}"`];
  if (a.cmed) attrs.push(`data-cmed="${esc(a.cmed)}"`);
  if (a.cmxf) attrs.push(`data-cmxf="${esc(a.cmxf)}"`);
  if (a.cmlayer) attrs.push(`data-cmlayer="${esc(a.cmlayer)}"`);
  if (a.dir) attrs.push(`data-dir="${esc(a.dir)}"`);
  const data = a.data ? actVal(a.data, ctx) : null;
  if (data) for (const [k, v] of Object.entries(data)) attrs.push(`data-${k}="${esc(String(v))}"`);
  const kbd = a.key ? ` <kbd>${esc(a.key)}</kbd>` : '';
  const disAttr = a.disabled && a.disabled(ctx) ? ' disabled' : '';
  return `<button type="button"${clsAttr} ${attrs.join(' ')}${titleAttr}${disAttr}>${text}${kbd}</button>`;
}
function findObjAction(actName, data) {
  if (OBJ_ACTION_MAP[actName]) return OBJ_ACTION_MAP[actName];
  if (actName === 'layer' && data && data.dir) return OBJ_ACTIONS.find(a => a.act === 'layer' && a.dir === data.dir) || null;
  if (actName === 'roomlights' && data && data.on != null) return OBJ_ACTIONS.find(a => a.act === 'roomlights' && a.data && a.data.on === String(data.on)) || null;
  return OBJ_ACTIONS.find(a => (a.act || a.id) === actName) || null;
}
function runObjAction(actName, opts = {}) {
  const a = findObjAction(actName, opts.data);
  if (!a || !a.run) return false;
  const ctx = actionCtx(opts);
  a.run(ctx);
  return true;
}
// Sağ tık (Seç aracı): imlecin altındaki nesnelerin listesi + eylem menüsü
function closeCtxMenu() {
  const m = document.getElementById('ctxMenu'); if (!m) return;
  const back = m.contains(document.activeElement) ? m._opener : null;
  if (m._onClose) m._onClose(); m.remove();
  try { if (back && document.contains(back)) back.focus({ preventScroll: true }); } catch (e) { }
}
// #195: menü rolü, öğeler menuitem; ↑ ↓ Home End gezinir, Esc / Tab kapatır ve odağı geri verir
function ctxMenuA11y(m) {
  m.setAttribute('role', 'menu'); m.setAttribute('aria-label', L('Bağlam menüsü', 'Context menu'));
  m._opener = document.activeElement;
  const all = [...m.querySelectorAll('button')];
  all.forEach(b => { b.setAttribute('role', 'menuitem'); b.tabIndex = -1; });
  m.querySelectorAll('.cm-sep').forEach(s => s.setAttribute('role', 'separator'));
  m.querySelectorAll('.cm-h').forEach(s => s.setAttribute('role', 'presentation'));
  const visItems = () => all.filter(b => !b.disabled && (!b.closest('.cm-sub-menu') || b.closest('.cm-sub.open')));
  const setSub = (sub, open) => {
    if (!sub) return;
    sub.classList.toggle('open', open);
    const btn = sub.querySelector('.cm-sub-btn'), arr = sub.querySelector('.cm-arr');
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (arr) arr.textContent = open ? '▾' : '▸';
    if (open && m._place) m._place();
  };
  m.addEventListener('keydown', e => {
    const items = visItems(); if (!items.length) return;
    const cur = document.activeElement, i = items.indexOf(cur);
    const go = j => { e.preventDefault(); items[(j + items.length) % items.length].focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i < 0 ? -1 : i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(-1);
    else if (e.key === 'ArrowRight' && cur && cur.classList.contains('cm-sub-btn')) {
      e.preventDefault(); const sub = cur.closest('.cm-sub'); setSub(sub, true);
      const first = sub && [...sub.querySelectorAll('.cm-sub-menu button')].find(b => !b.disabled);
      if (first) first.focus();
    } else if (e.key === 'ArrowLeft' && cur && cur.closest('.cm-sub.open')) {
      e.preventDefault(); const sub = cur.closest('.cm-sub.open'), btn = sub.querySelector('.cm-sub-btn');
      setSub(sub, false); if (btn) btn.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeCtxMenu(); }
  });
  const first = visItems()[0];
  if (first) first.focus({ preventScroll: true });
}
/* #195: yalnız simgeden oluşan düğmeler (🗑, ✕, ↶ …) title'ını erişilebilir ad olarak taşır; dil değişince title
   değiştiği için ad da güncellenir. Kendi etiketi olan ya da yazısı okunabilen düğmelere dokunulmaz. */
function a11yLabel(b) {
  if (b.hasAttribute('aria-label') && !b.dataset.al) return;
  const words = /[\p{L}\p{N}]{2,}/u.test(b.textContent || ''), name = b.getAttribute('title');
  if (!words && name) { if (b.getAttribute('aria-label') !== name) b.setAttribute('aria-label', name); b.dataset.al = '1'; }
  else if (b.dataset.al) { b.removeAttribute('aria-label'); delete b.dataset.al; }
}
function a11yLabels(root) { if (root && root.querySelectorAll) root.querySelectorAll('button, [role="button"]').forEach(a11yLabel); }
new MutationObserver(ms => {
  for (const m of ms) {
    const t = m.target; if (t.namespaceURI === 'http://www.w3.org/2000/svg') continue; // tuval katmanları: hızlı geç
    if (m.type === 'attributes') { if (t.matches && t.matches('button, [role="button"]')) a11yLabel(t); continue; }
    for (const n of m.addedNodes) if (n.nodeType === 1 && n.namespaceURI !== 'http://www.w3.org/2000/svg') { if (n.matches('button, [role="button"]')) a11yLabel(n); a11yLabels(n); }
  }
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
a11yLabels(document.body); // index.html'deki düğmeler
/* Nesne kilidi (o.lock): kilitli nesne seçilebilir (kilidi açmak ve panelden düzenlemek için) ama fareyle / klavyeyle
   taşınmaz, boyutlanmaz, döndürülmez, aynalanmaz, silinmez ve silgiyle silinmez; 2B ve 3B. Tutamak yerine 🔒 rozeti çizilir. */
const isLocked = o => !!(o && o.lock);
const unlocked = os => os.filter(x => !isLocked(x.o));
function lockToast(n) {
  toast(n > 1 ? L(`🔒 ${n} kilitli nesne değişmedi (kilidi panelden açın)`, `🔒 ${n} locked objects were left as they are (unlock them in the panel)`)
    : L('🔒 Kilitli nesne değişmedi (kilidi panelden açın)', '🔒 Locked object left as it is (unlock it in the panel)'));
}
function toggleLockSel() {
  const os = selObjs().filter(x => x.kind !== 'bg'); if (!os.length) return;
  const on = !os.every(x => isLocked(x.o));
  for (const { o } of os) { if (on) o.lock = true; else delete o.lock; }
  commit(); refresh();
  toast(on ? L('🔒 Kilitlendi: fareyle / klavyeyle taşınmaz, silinmez', '🔒 Locked: it cannot be moved or deleted by mouse or keys') : L('🔓 Kilit açıldı', '🔓 Unlocked'));
}
/* Üst üste binen nesneler: düz bir tıkta imlecin altındaki seçilebilir nesneler (üstten alta). Oda / döşeme / boşluk
   zemindir, kapı / pencerenin kendi duvarı sayılmaz, yalnızca duvarların kesiştiği köşe sormaz. 2'den azsa [] döner. */
function overlapIds(x, y) {
  const objs = idsAt(x, y).filter(id => id !== 'bg').map(id => find(id)).filter(fd => fd && !['room', 'slab', 'void'].includes(fd.kind));
  const hosts = new Set(objs.filter(fd => fd.kind === 'op').map(fd => fd.o.wall));
  const c = objs.filter(fd => !(fd.kind === 'wall' && hosts.has(fd.o.id)));
  return c.length < 2 || c.every(fd => fd.kind === 'wall') ? [] : c.map(fd => fd.o.id);
}
// Menü pencerenin içinde kalır: imlecin sağ altına, sığmazsa yukarı / sola kayar; pencereden uzunsa CSS max-height ile kayar
function ctxPlace(m, x, y) {
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
  m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
}
/** "Hangisi?" listesi: üzerine gelmek seçimi önizler, tık seçer, Esc / dışarı tık önceki seçimi geri getirir. */
function openPickMenu(e, ids) {
  closeCtxMenu();
  const keep = sel.slice(), m = document.createElement('div'); m.id = 'ctxMenu'; m.className = 'ctxmenu pickmenu';
  m.innerHTML = `<div class="cm-h">${L('Hangisi? (üstten alta)', 'Which one? (top to bottom)')}</div>`
    + ids.map(id => `<button data-pk="${id}" class="${keep.length === 1 && keep[0] === id ? 'on' : ''}">${isLocked(find(id)?.o) ? '🔒 ' : ''}${esc(objLabel(id))}</button>`).join('')
    + `<div class="cm-h" style="font-weight:400">${L('Ctrl + tık: sıradakine geç', 'Ctrl + click: next one down')}</div>`;
  document.body.appendChild(m);
  ctxMenuA11y(m);
  ctxPlace(m, e.clientX + 8, e.clientY + 8);
  let picked = false, shown = keep.join(); // yalnızca önizlemenin değiştirdiği seçim geri alınır (aynı anda Ctrl + tık vb. bozulmaz)
  m._onClose = () => { if (!picked && sel.join() === shown && shown !== keep.join()) { sel = keep; refresh(); } };
  m.addEventListener('pointerdown', ev => ev.stopPropagation());
  m.addEventListener('pointerover', ev => { const b = ev.target.closest('[data-pk]'); if (b && !(sel.length === 1 && sel[0] === b.dataset.pk)) { sel = [b.dataset.pk]; shown = sel.join(); render(); } });
  m.addEventListener('click', ev => { const b = ev.target.closest('[data-pk]'); if (!b) return; picked = true; sel = [b.dataset.pk]; closeCtxMenu(); refresh(); });
  return true;
}
function openCtxMenu(e, opts = {}) {
  closeCtxMenu();
  const in3d = !!(opts && opts.in3d), panel = !!(opts && opts.panel);
  const ids = in3d || panel ? (opts.ids || []) : idsAt(e.clientX, e.clientY);
  const worldPt = !in3d && !panel && typeof wpos === 'function' ? wpos(e) : null;
  const ctx = actionCtx({ ids, in3d, worldPt });
  const m = document.createElement('div'); m.id = 'ctxMenu'; m.className = 'ctxmenu';
  let h = '';
  if (panel) { // özellik paneli "⋯": yalnız panelde görünmeyen dönüştürme + katman sırası eylemleri
    const xf = [...kindActionsFor(ctx, 'ctx').filter(a => a.panelMore), ...xformActionsFor(ctx, 'ctx')], ly = layerActionsFor(ctx, 'ctx');
    if (xf.length) h += `<div class="cm-h">${L('Dönüştür', 'Transform')}</div>` + xf.map(a => ctxBtnHtml(a, ctx)).join('');
    if (ly.length) h += (xf.length ? '<div class="cm-sep"></div>' : '') + `<div class="cm-h">${L('Katman sırası', 'Layer order')}</div>` + ly.map(a => ctxBtnHtml(a, ctx)).join('');
  } else if (!ctx.hasSel && !ids.length) {
    const cActs = canvasActionsFor(ctx, 'ctx');
    if (!cActs.length) return;
    h += `<div class="cm-h">${in3d ? L('3B Görünüm', '3D View') : L('Tuval', 'Canvas')}</div>`;
    h += cActs.map(a => ctxBtnHtml(a, ctx)).join('');
  } else {
    if (!in3d && ids.length > 1) {
      h += `<div class="cm-h">${L('Buradaki nesneler (üstten alta)', 'Objects here (top to bottom)')}</div>`;
      h += ids.map(id => `<button type="button" data-cmsel="${id}" class="${sel.includes(id) ? 'on' : ''}">${isLocked(find(id)?.o) ? '🔒 ' : ''}${esc(objLabel(id))}</button>`).join('');
    } else {
      const lbl = ctx.n > 1
        ? `${ctx.n} ${L('nesne seçili', 'objects selected')}`
        : `${isLocked(ctx.o) ? '🔒 ' : ''}${esc(objLabel((ctx.os[0] && ctx.os[0].o && ctx.os[0].o.id) || ids[0]))}`;
      h += `<div class="cm-h">${lbl}</div>`;
    }
    const sec = list => list.length ? `<div class="cm-sep"></div>` + list.map(a => ctxBtnHtml(a, ctx)).join('') : '';
    h += sec(kindActionsFor(ctx, 'ctx'));
    h += sec(groupActionsFor(ctx, 'ctx'));
    h += sec(editActionsFor(ctx, 'ctx'));
    const xfActs = xformActionsFor(ctx, 'ctx'), lyrActs = layerActionsFor(ctx, 'ctx');
    if (xfActs.length || lyrActs.length) {
      const subLbl = xfActs.length && lyrActs.length ? L('Dönüştür & Sırala', 'Transform & Layer')
        : xfActs.length ? L('Dönüştür', 'Transform') : L('Katman sırası', 'Layer order');
      h += `<div class="cm-sep"></div><div class="cm-sub"><button type="button" class="cm-sub-btn" aria-haspopup="menu" aria-expanded="false"><span>⚙️ ${subLbl}</span><span class="cm-arr">▸</span></button><div class="cm-sub-menu" role="menu">`
        + xfActs.map(a => ctxBtnHtml(a, ctx)).join('')
        + (xfActs.length && lyrActs.length ? '<div class="cm-sep"></div>' : '')
        + lyrActs.map(a => ctxBtnHtml(a, ctx)).join('')
        + '</div></div>';
    }
  }
  if (!h) return;
  m.innerHTML = h; document.body.appendChild(m);
  m._place = () => ctxPlace(m, e.clientX, e.clientY);
  ctxMenuA11y(m);
  m._place();
  m.addEventListener('pointerdown', ev => ev.stopPropagation());
  m.addEventListener('click', ev => {
    const subBtn = ev.target.closest('.cm-sub-btn');
    if (subBtn) {
      const sub = subBtn.closest('.cm-sub'), open = !sub.classList.contains('open');
      sub.classList.toggle('open', open);
      subBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      const arr = subBtn.querySelector('.cm-arr'); if (arr) arr.textContent = open ? '▾' : '▸';
      m._place(); return;
    }
    const s = ev.target.closest('[data-cmsel]');
    if (s) { sel = [s.dataset.cmsel]; closeCtxMenu(); refresh(); if (in3d && T3) refreshSel3D(); return; }
    const b = ev.target.closest('button[data-act], [data-cmed], [data-cmxf], [data-cmlayer]');
    if (!b || b.disabled) return;
    const isLyr = !!b.dataset.cmlayer;
    const id = b.dataset.actid || b.dataset.act || b.dataset.cmed || b.dataset.cmxf || (isLyr ? 'layer' : '');
    if (isLyr && !sel.length && ids.length) sel = [ids[0]];
    closeCtxMenu();
    runObjAction(id, { os: ctx.os, f: ctx.f, in3d, worldPt, data: b.dataset });
  });
}
window.addEventListener('pointerdown', closeCtxMenu);
window.addEventListener('blur', closeCtxMenu);
// Dokunmatik iki parmakla yakınlaştırma ve kaydırma (#80)
const touchPts = new Map();
let pinch = null, touchSnap = null;
function cancelTouchSingle() {
  const d = ui.drag;
  if (d) {
    if (d.type === 'move' && d.orig) {
      for (const { o } of selObjs()) { const g = d.orig.get(o.id); if (g) Object.assign(o, JSON.parse(JSON.stringify(g))); }
      if (d.conn) for (const c of d.conn) c.w[c.e] = { x: c.o.x, y: c.o.y };
      if (d.roomInner) for (const it of d.roomInner) { it.o.x = it.g.x; it.o.y = it.g.y; }
    } else if (d.type === 'handle') {
      const o = selObjs()[0]?.o;
      if (o && d.orig) Object.assign(o, JSON.parse(JSON.stringify(d.orig)));
      if (d.conn && d.orig) { const ek = d.h === 'wa' ? 'a' : 'b'; for (const c of d.conn) if (d.orig[ek]) c.w[c.k] = { x: d.orig[ek].x, y: d.orig[ek].y }; }
      if (d.origAll) for (const { o: mo } of selObjs()) { const g = d.origAll.get(mo.id); if (g) Object.assign(mo, JSON.parse(JSON.stringify(g))); }
    }
    ui.drag = null;
    if (typeof showSizeTip === 'function') showSizeTip(null);
    if (typeof collabSendDrag === 'function') collabSendDrag([], 0, 0, true);
  }
  ui.pen = null;
  if (touchSnap) {
    if (hi !== touchSnap.hi && hist[touchSnap.hi]) {
      P = JSON.parse(hist[touchSnap.hi]);
      hist.length = touchSnap.hi + 1;
      hi = touchSnap.hi;
      autosave(); updateUndo();
    }
    sel = touchSnap.sel;
    ui.draw = touchSnap.draw;
    ui.polyPts = touchSnap.polyPts;
    ui.dimStart = touchSnap.dimStart;
    ui.secStart = touchSnap.secStart;
    ui.mAxis = touchSnap.mAxis;
    ui.calib = touchSnap.calib;
    ui.dr = touchSnap.dr || null;
    if (tool !== touchSnap.tool || ui.btn !== touchSnap.btn) { tool = touchSnap.tool; ui.btn = touchSnap.btn; updateTools(); }
    touchSnap = null;
    renderProps();
  }
}
function endTouch(e) {
  if (e.pointerType !== 'touch') return false;
  touchPts.delete(e.pointerId);
  if (pinch) {
    // kalan tek parmak kilitlenmesin: pinch biter, o parmak görünümü kaydırmaya devam eder
    pinch = null; touchSnap = null;
    if (touchPts.size === 1) {
      const p = touchPts.values().next().value;
      ui.drag = { type: 'pan', sx: p.x, sy: p.y, vx: view.x, vy: view.y };
    }
    return true;
  }
  if (touchPts.size === 0) touchSnap = null;
  return false;
}
function cvDown(e) {
  if (!e.fp) try { cv.setPointerCapture(e.pointerId); } catch (_) {} // 3B'den iletilen olay: yakalama yok
  if (e.pointerType === 'touch') {
    touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchPts.size >= 2) {
      cancelTouchSingle();
      const [p1, p2] = [...touchPts.values()], r = cv.getBoundingClientRect();
      const mx = (p1.x + p2.x) / 2 - r.left, my = (p1.y + p2.y) / 2 - r.top, d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      // mutlak hareket: başlangıç zoom/merkez saklanır, her olayda baştan hesaplanır (artımlı hata ve sıçrama olmaz)
      pinch = { active: true, d0: d, z0: view.z, wx: (mx - view.x) / view.z, wy: (my - view.y) / view.z };
      scheduleRender(); return;
    }
    if (pinch) return;
    touchSnap = {
      hi, sel: sel.slice(), tool, btn: ui.btn,
      draw: ui.draw ? JSON.parse(JSON.stringify(ui.draw)) : null,
      polyPts: ui.polyPts ? JSON.parse(JSON.stringify(ui.polyPts)) : null,
      dimStart: ui.dimStart ? { ...ui.dimStart } : null,
      secStart: ui.secStart ? { ...ui.secStart } : null,
      mAxis: ui.mAxis ? { ...ui.mAxis } : null,
      calib: ui.calib ? { ...ui.calib } : null,
      dr: ui.dr ? JSON.parse(JSON.stringify(ui.dr)) : null
    };
  }
  setCursor(e);
  const raw = ui.raw, cur = ui.cur;
  if (e.button === 1 || tool === 'pan' || ui.space) { if (typeof collabStopFollow === 'function') collabStopFollow(true); ui.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; cv.style.cursor = 'grabbing'; return; }
  if (e.button !== 0) return;
  const ro = typeof collabReadOnly === 'function' && collabReadOnly();
  if (ro && tool !== 'select') { collabViewerToast(); return; }
  const f = F();
  switch (tool) {
    case 'select': {
      if (ui.txPick) { // 📐 Kenara hizala (#249): tıklanan kenara paralel, başlangıç kenarın ilk ucunda
        const r = find(ui.txPick); ui.txPick = null;
        if (r && r.o.pts && r.o.pts.length > 2) {
          if (ro) { collabViewerToast(); return; }
          const P0 = r.o.pts, p = raw; let bi = -1, bd = Infinity;
          P0.forEach((a, i) => { const d = segProj(p, a, P0[(i + 1) % P0.length]).d; if (d < bd) { bd = d; bi = i; } });
          if (bi >= 0 && bd * view.z <= 24) { r.o.tx = txFromEdge(P0[bi], P0[(bi + 1) % P0.length]); cleanTx(r.o); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
          else toast(L('Kenara yakın tıkla', 'Click closer to an edge'));
        }
        return;
      }
      if (ui.hpAdd) { // ＋ Eğim noktası: yüzeyin içine / kenarına / köşesine tıklanan yere nokta (kot 0)
        if (ro) { collabViewerToast(); return; }
        const r = sel.length === 1 && sel[0] === ui.hpAdd ? find(ui.hpAdd) : null;
        if (!r || !r.o.pts) { ui.hpAdd = null; renderProps(); }
        else {
          const p = snapPt(raw, null, e), P0 = r.o.pts, onEdge = P0.some((a, i) => segProj(p, a, P0[(i + 1) % P0.length]).d < 2);
          if (!pointInPoly(p, P0) && !onEdge) { toast(L('Seçili yüzeyin içine, kenarına ya da köşesine tıkla', 'Click inside, on an edge or on a corner of the selected surface')); return; }
          if ((r.o.hp || []).some(q => Math.hypot(q.x - p.x, q.y - p.y) < 1)) { toast(L('Burada zaten bir nokta var', 'There is already a point here')); return; }
          if ((r.o.hp || []).length >= SURF_HP_MAX) { toast(L(`En fazla ${SURF_HP_MAX} nokta`, `At most ${SURF_HP_MAX} points`)); return; }
          (r.o.hp = r.o.hp || []).push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, z: 0 });
          commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
          const inp = $('#props [data-k="hp"][data-i="' + (r.o.hp.length - 1) + '"]'); if (inp) { inp.focus(); inp.select(); } // kotunu hemen yaz
          return;
        }
      }
      const wd = e.target.closest('[data-wdim]');
      if (wd && !e.shiftKey && !(e.ctrlKey || e.metaKey)) { if (ro) { collabViewerToast(); return; } e.preventDefault(); openWallDimInput(wd.dataset.wdim, e.clientX, e.clientY); return; }
      const h = e.target.closest('[data-h]');
      if (h) { startHandle(h.dataset.h, raw, e); return; }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && cycleStackAt(e)) { // Ctrl+tık: alttaki nesneyi seç
        renderProps(); startMove(raw, e); if (ui.drag) ui.drag.clickedId = null; render(); return;
      }
      const t = pickDataId(e);
      if (t) {
        const id = t.dataset.id;
        const badgeType = t.dataset.varBadge || null, badgeGrp = t.dataset.grp || null;
        if (e.shiftKey || ui.multiSel) { sel = sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]; } // ui.multiSel: dokunmatik çoklu seçim (Shift yerine)
        else if (e.altKey || (!badgeType && grpEditing(find(id)?.o))) { sel = [id]; } // Alt veya grup düzenleme: tek üye
        else if (!sel.includes(id) || badgeType) {
          const fd = find(id);
          // gruplu nesneye tıklayınca tüm grup seçilir (duvar + mobilya karışık dahil)
          if (fd && fd.o.grp) {
            const f = F(); sel = [];
            for (const arr in KINDS) for (const o of f[arr]) if (o.grp === fd.o.grp) sel.push(o.id);
          } else sel = [id];
        }
        renderProps(); startMove(raw, e);
        if (ui.drag) {
          ui.drag.clickedId = id;
          if (badgeType) ui.drag.badgeClick = { type: badgeType, id, grp: badgeGrp };
        }
      } else { if (!e.shiftKey && !ui.multiSel) sel = []; ui.drag = { type: 'box', start: raw, cur: raw, moved: false }; renderProps(); }
      render(); return;
    }
    case 'wall': {
      if (!ui.draw) { ui.draw = { start: { x: cur.x, y: cur.y } }; }
      else {
        const a = ui.draw.start;
        if (dist(a, cur) < 5) { ui.draw = null; ui.typed = ''; }
        else { f.walls.push(toolWall(a, cur)); commit(); ui.draw = { start: { x: cur.x, y: cur.y } }; ui.typed = ''; if (cur.hit === 'end' && closesLoop(cur)) { ui.draw = null; toast(L('Döngü kapandı – “Oda algıla” aracı ile oda ekleyebilirsin', 'Loop closed – use “Auto Room” tool to detect the room')); } }
      }
      render(); renderProps(); return;
    }
    case 'rect': ui.drag = { type: 'rect', start: { x: cur.x, y: cur.y } }; return;
    case 'room': {
      const rm = autoRoomAt(raw); if (rm) { sel = [rm.id]; commit(); toast(`${rm.name}: ${fmtArea(polyArea(rm.pts))}`); } refresh(); return;
    }
    case 'poly': {
      if (!ui.polyPts) ui.polyPts = [];
      if (ui.polyPts.length > 2 && dist(cur, ui.polyPts[0]) < 12 / view.z) { finishPoly(); return; }
      ui.polyPts.push({ x: cur.x, y: cur.y }); render(); return;
    }
    case 'slab': case 'void': case 'zone': case 'roofd': {
      // ilk basış: sürüklenirse dikdörtgen, tıklanırsa köşe köşe çokgen (pointerup karar verir)
      if (!ui.polyPts) { ui.drag = { type: 'prect', start: { x: cur.x, y: cur.y } }; return; }
      if (ui.polyPts.length > 2 && dist(cur, ui.polyPts[0]) < 12 / view.z) { finishPoly(); return; }
      ui.polyPts.push({ x: cur.x, y: cur.y }); render(); return;
    }
    case 'place': placeAt(raw); return;
    case 'shape': {
      if (ui.shape.kind === 'free') { ui.pen = { pts: [ui.snap && !e.shiftKey ? snapPt(raw, null, e) : { x: raw.x, y: raw.y }] }; render(); }
      else ui.drag = { type: 'shape', start: { x: cur.x, y: cur.y }, cur: null };
      return;
    }
    case 'draft': draftClick(cur); return;
    case 'pen': ui.pen = { pts: [ui.snap && !e.shiftKey ? snapPt(raw, null, e) : { x: raw.x, y: raw.y }] }; render(); return;
    case 'dim': {
      if (!ui.dimStart) ui.dimStart = { x: cur.x, y: cur.y };
      else if (dist(ui.dimStart, cur) > 5) { const d = { id: uid(), a: ui.dimStart, b: { x: cur.x, y: cur.y }, off: 40 }; f.dims.push(d); sel = [d.id]; ui.dimStart = null; commit(); refresh(); }
      render(); return;
    }
    case 'text': { const sp = ui.snap ? snapToGrid(raw) : raw; const t = { id: uid(), x: sp.x, y: sp.y, text: L('Metin', 'Text'), size: 24, color: '#1e293b', rot: 0 }; f.texts.push(t); sel = [t.id]; commit(); setTool('select'); refresh(); return; }
    case 'note': noteAdd(raw); return;
    case 'trim': {
      const hit = wallNear(raw, Math.max(10 / view.z, 4));
      if (!hit) return;
      if (trimWall(hit.w, raw)) { sel = sel.filter(id => find(id)); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
      else toast(L('Bu duvarı kesen başka duvar yok', 'No other wall crosses this one'));
      return;
    }
    case 'eraser': {
      const t = pickDataId(e);
      if (t) {
        const ids = t.dataset.varBadge === 'group' && t.dataset.grp ? groupMemberIds(t.dataset.grp) : [t.dataset.id]; // rozet = grubun tamamı
        const del = ids.filter(id => !isLocked(find(id)?.o)); if (del.length < ids.length) lockToast(ids.length - del.length);
        if (!del.length) return;
        deleteIds(del);
        commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
        if (del.length === ids.length) delUndoToast(del.length);
      }
      return;
    }
    case 'attach': { // duvarı eğimli yüzeye bağla (#96): 1) çatı / eğik öğe, 2) duvar(lar)
      // 2. adımda çatının altındaki duvar da tıklanabilsin: imleç altındaki duvar öncelikli (çatı 2B'de duvarların üstünde çizilir)
      const ids = idsAt(e.clientX, e.clientY), wid = ui.attRef ? ids.find(id => find(id)?.kind === 'wall') : null;
      const t = pickDataId(e), hit = wid ? find(wid) : t && t.dataset.id ? find(t.dataset.id) : null;
      const step1 = L('1/2: Önce çatıya ya da eğik bir öğeye tıkla', '1/2: Click a roof or tilted item first'), step2 = L('2/2: Bu yüzeye göre şekillenecek duvarlara tıkla (Esc: bitir)', '2/2: Click the walls to shape to this surface (Esc: done)');
      if (hit && hit.kind === 'furn') {
        if (!surfFaces(hit.o).length) { toast(L('Bu öğe referans yüzey olamaz (merdiven / rampa)', 'This item cannot be a reference surface (stairs / ramp)')); return; }
        ui.attRef = hit.o.id; sel = [hit.o.id]; refresh(); toast(step2); return;
      }
      const ref = ui.attRef && findAnyFloor(ui.attRef); // referans başka katta olabilir (çatı katı → alt kattaki duvarlar)
      if (hit && hit.kind === 'wall') {
        if (!ref) { toast(step1); return; }
        if (!canAttachWall(hit.o)) { toast(L('Korkuluk ve çitler yüzeye bağlanamaz', 'Railings and fences cannot be attached')); return; }
        if (!attachWallTop(hit.o, surfFacesOn(ref, fi), f)) { toast(L('Duvar bu yüzeyin altında değil', 'This wall is not under that surface')); return; }
        commit(); render(); renderProps(); if (ui.view3d && T3) schedBuild3D();
        toast(wallTopOn(hit.o) ? L(`Duvar yüzeye bağlandı: üst ${Math.round(wallTopMin(hit.o, 0, wLen(hit.o)))}–${Math.round(hit.o.h)} cm`, `Wall attached: top ${Math.round(wallTopMin(hit.o, 0, wLen(hit.o)))}–${Math.round(hit.o.h)} cm`) : L(`Duvar yüzeye bağlandı: ${hit.o.h} cm (düz)`, `Wall attached: ${hit.o.h} cm (flat)`));
        return;
      }
      toast(ref ? step2 : step1); return;
    }
    case 'axis': { // aks: iki tık (kesitle aynı başlangıç noktası tutucusu: ui.secStart)
      if (!ui.secStart) { ui.secStart = { x: cur.x, y: cur.y }; drawPreview(); return; }
      if (dist(ui.secStart, cur) < 20) return;
      const ax = { id: uid(), name: nextAxisName(ui.secStart, cur), a: ui.secStart, b: { x: cur.x, y: cur.y } };
      (f.axes = f.axes || []).push(ax); sel = [ax.id]; ui.secStart = null; commit(); refresh(); // araç açık kalır: sıradaki aks
      return;
    }
    case 'terrain': { // arazi kot noktası: yakındakini tut / sürükle, yoksa ekle (#149)
      const tp = groundP(P).tp, near = tp.findIndex(q => Math.hypot(q.x - raw.x, q.y - raw.y) < 12 / view.z);
      if (near >= 0) { ui.tpSel = near; ui.drag = { type: 'tp', i: near, moved: false }; render(); renderProps(); return; }
      if (tp.length >= GROUND_TP_MAX) { toast(L(`En çok ${GROUND_TP_MAX} arazi noktası`, `At most ${GROUND_TP_MAX} terrain points`)); return; }
      const c = cur || raw; // bu araçta yakalama imleci yok: ham nokta
      P.ground = Object.assign({}, P.ground, { tp: [...tp, { x: c.x, y: c.y, z: Math.round(terrainZ(c.x, c.y)) }] }); cleanGround(P);
      ui.tpSel = P.ground.tp.length - 1; commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
      setTimeout(() => { const el = document.querySelector('#props [data-k="tp"][data-i="' + ui.tpSel + '"]'); if (el) { el.focus(); el.select(); } }, 0);
      return;
    }
    case 'section': {
      if (!ui.secStart) { ui.secStart = { x: cur.x, y: cur.y }; drawPreview(); return; }
      if (dist(ui.secStart, cur) < 20) return;
      const sc = { id: uid(), name: nextSectionName(), a: ui.secStart, b: { x: cur.x, y: cur.y }, dir: 1 };
      (f.sections = f.sections || []).push(sc); sel = [sc.id]; ui.secStart = null; commit(); setTool('select'); refresh();
      return;
    }
    case 'plotwin': ui.drag = { type: 'plotbox', start: { x: raw.x, y: raw.y }, cur: { x: raw.x, y: raw.y } }; return;
    case 'mirror': {
      const os = selObjs().filter(x => XFORM_KINDS.has(x.kind));
      if (!os.length) { setTool('select'); toast(L('Aynalamak için önce nesneleri seç', 'Select the objects to mirror first')); return; }
      if (!ui.mAxis) { ui.mAxis = { x: cur.x, y: cur.y }; drawPreview(); return; }
      const l = dist(ui.mAxis, cur); if (l < 1) return;
      const u = { x: (cur.x - ui.mAxis.x) / l, y: (cur.y - ui.mAxis.y) / l }, o = ui.mAxis;
      ui.mAxis = null; tool = 'select'; ui.btn = 'select'; updateTools(); drawPreview();
      askConfirm(L('Orijinal nesneler silinsin mi?', 'Erase the original objects?'), { title: L('Aynala', 'Mirror'), ok: L('Taşı (orijinali sil)', 'Move (erase originals)'), cancel: L('Aynalı kopya ekle', 'Add a mirrored copy') }).then(erase => {
        if (erase === null) return; // Esc: hiçbir şey değişmez
        if (!erase) { sel = [...new Set([...sel, ...F().ops.filter(op => sel.includes(op.wall)).map(op => op.id)])]; paste(true, 0); } // duvarların kapı/pencereleriyle birlikte kopya; kopya seçili hale gelir ve aynalanır
        mirrorObjs(unlocked(selObjs().filter(x => XFORM_KINDS.has(x.kind))), o, u);
        afterXform();
      });
      return;
    }
    case 'calib': {
      if (!P.bg) { toast(L('Önce bir arka plan görseli ekle (sağ panel)', 'Add a background image first (right panel)')); return; }
      if (!ui.calib) ui.calib = { x: cur.x, y: cur.y };
      else {
        const px = dist(ui.calib, cur); if (px < 2) return;
        const calibFrom = ui.calib;
        askNumber(L('Gerçek mesafe (metre)', 'Real distance (metres)'), '3', { msg: L('Bu iki nokta arasındaki gerçek mesafe', 'The real distance between these two points') }).then(rv => {
        const real = parseFloat(String(rv || '').replace(',', '.')); ui.calib = calibFrom;
        if (real > 0) {
          const k = real * 100 / px, a = ui.calib, b = P.bg;
          b.x = a.x + (b.x - a.x) * k; b.y = a.y + (b.y - a.y) * k; b.w *= k; b.h *= k;
          commit(); toast(L('Ölçek ayarlandı', 'Scale calibrated')); fit();
        }
        ui.calib = null; render();
        });
      }
      render(); return;
    }
  }
}
cv.addEventListener('pointerdown', cvDown);
function closesLoop(p) {
  // başlangıç noktasına dönüldü mü: zincirdeki ilk noktadan başka duvar ucu varsa
  const f = F(); let n = 0; for (const w of f.walls) { if (dist(w.a, p) < 1) n++; if (dist(w.b, p) < 1) n++; } return n >= 3;
}
function finishPoly() {
  if (ui.polyPts && ui.polyPts.length >= 3) addPolyObj(tool, ui.polyPts);
  ui.polyPts = null; refresh();
}
// Çizilen poligonu aracın türüne göre ekler: oda / serbest döşeme / döşeme boşluğu
function addPolyObj(t, pts) {
  if (t === 'roofd') { // elle çizilen çatı: duvar şartı yok
    const o = roofFromPts(pts); if (!o) { toast(L('Çatı en az 50 × 50 cm olmalı', 'A roof must be at least 50 × 50 cm')); return null; }
    F().furn.push(o); sel = [o.id]; commit(); if (ui.view3d && T3) schedBuild3D();
    toast(L(`Çatı eklendi: ${o.w} × ${o.d} cm, yükseklik +${o.elev} cm`, `Roof added: ${o.w} × ${o.d} cm, height +${o.elev} cm`)); return o;
  }
  const f = F(), o = t === 'slab' ? mkSlab(pts) : t === 'void' ? mkVoid(pts) : t === 'zone' ? mkZone(pts) : mkRoom(pts);
  (t === 'slab' ? f.slabs : t === 'void' ? f.voids : t === 'zone' ? (f.zones = f.zones || []) : f.rooms).push(o);
  sel = [o.id]; commit(); if (ui.view3d && T3) schedBuild3D();
  return o;
}
function finishPen() {
  if (ui.pen && ui.pen.pts.length >= 2) {
    const pts = simplifyStroke(ui.pen.pts, Math.max(1.2, 2 / view.z)).map(q => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
    let len = 0; for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
    if (pts.length >= 2 && len * view.z > 8) {
      const sk = { id: uid(), pts, w: 4, color: '#1e293b' };
      const f = F(); f.sketches = f.sketches || []; f.sketches.push(sk); sel = [sk.id]; commit(); renderProps();
    }
  }
  ui.pen = null; render();
}

/* ---------- Şekiller (S) ---------- */
function shapePts(kind, n, a, b) {
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y), cx = x0 + w / 2, cy = y0 + h / 2;
  if (kind === 'circle') {
    const out = [], N = 24;
    for (let i = 0; i < N; i++) { const t = i / N * 2 * Math.PI; out.push({ x: Math.round((cx + Math.cos(t) * w / 2) * 100) / 100, y: Math.round((cy + Math.sin(t) * h / 2) * 100) / 100 }); }
    return out;
  }
  if (kind === 'tri') return [{ x: x0, y: y0 + h }, { x: x0 + w, y: y0 + h }, { x: cx, y: y0 }];
  if (kind === 'quad') return [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }];
  const N = clamp(Math.round(n) || 6, 3, 24), out = [];
  for (let i = 0; i < N; i++) { const t = -Math.PI / 2 + i / N * 2 * Math.PI; out.push({ x: Math.round((cx + Math.cos(t) * w / 2) * 100) / 100, y: Math.round((cy + Math.sin(t) * h / 2) * 100) / 100 }); }
  return out;
}
function mkShapeFurn(pts, round = false) {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const o = { id: uid(), type: 'shape', name: L('Şekil', 'Shape'), icon: round ? '⬤' : '⬡', k: round ? 'round' : 'poly', w: Math.max(10, Math.round(x1 - x0)), d: Math.max(10, Math.round(y1 - y0)), h: 80, color: '#bcaaa4', x: Math.round(cx), y: Math.round(cy), rot: 0, label: '' };
  if (!round) o.pts = pts.map(p => ({ x: Math.round((p.x - cx) * 10) / 10, y: Math.round((p.y - cy) * 10) / 10 }));
  return o;
}
// Şekil aracının Boşluk modu: daire / çokgen / serbest şekil döşeme boşluğu olur (yuvarlak merdiven boşluğu, çatı ışığı)
function shapeVoid(pts) {
  if (pts.length < 3) return;
  addPolyObj('void', pts.map(p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })));
  toast(L('Boşluk eklendi – çatıyı delmesi için sağ panelden türünü “Çatı açıklığı” yapın', 'Void added – set its type to “Roof opening” in the side panel to cut a roof'));
}
function wallsFromPts(pts, closed, e) {
  const g = e && ui.snap && !e.shiftKey, qs = pts.map(p => g ? snapToGrid(p) : { x: p.x, y: p.y });
  if (closed && qs.length > 2 && dist(qs[0], qs[qs.length - 1]) < 30) qs[qs.length - 1] = { ...qs[0] };
  const last = closed ? qs.length : qs.length - 1;
  for (let i = 0; i < last; i++) F().walls.push(mkWall(qs[i], qs[(i + 1) % qs.length]));
}
function finishShapeFree() {
  if (ui.pen && ui.pen.pts.length >= 2 && (ui.shape.mode === 'walls' || ui.pen.pts.length >= 3)) {
    const pts = simplifyStroke(ui.pen.pts, Math.max(1.2, 2 / view.z)).map(q => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
    if (ui.shape.mode === 'void') shapeVoid(pts);
    else if (ui.shape.mode === 'walls') { wallsFromPts(pts, false); commit(); toast(L('Duvar zinciri eklendi – “Oda algıla” ile oda oluşturabilirsin', 'Wall chain added – use “Auto Room” to create a room')); }
    else { let len = 0; for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]); if (len * view.z > 8) { const o = mkShapeFurn(pts); F().furn.push(o); sel = [o.id]; commit(); toast(L('Şekil eklendi – sağ panelden etiket verin, 💾 ile kütüphaneye kaydedin', 'Shape added – set a label in the side panel, 💾 saves it to the library')); } else { toast(L('Çizim çok kısa', 'Drawing too short')); } }
  } else toast(L('Serbest şekil en az 3 nokta ister (Duvar modu çizgi için yeterli)', 'Free shape needs at least 3 points (Walls mode accepts a line)'));
  ui.pen = null; refresh();
}
function finishShapeDrag(d, e) {
  const end = ui.cur || d.cur || ui.raw, kk = ui.shape.kind;
  if (!end || dist(d.start, end) < 20 / view.z) return;
  const pts = shapePts(kk, ui.shape.n, d.start, end);
  if (ui.shape.mode === 'walls') { wallsFromPts(pts, true, e); commit(); toast(L('Duvarlar eklendi – “Oda algıla” ile oda oluşturabilirsin', 'Walls added – use “Auto Room” to create a room')); }
  else if (ui.shape.mode === 'void') shapeVoid(pts);
  else { const o = mkShapeFurn(pts, kk === 'circle'); F().furn.push(o); sel = [o.id]; commit(); toast(L('Şekil eklendi – sağ panelden etiket verin, 💾 ile kütüphaneye kaydedin', 'Shape added – set a label in the side panel, 💾 saves it to the library')); }
}
function placeAt(raw) {
  const f = F();
  if (!ui.ghost && placing.type === 'op' && isGateCard(placing.def) && placing.def.id !== 'gap' && raw) { // çitten uzakta: kapı kendi kısa çitiyle kurulur
    const d = placing.def, gs = (d.extra && d.extra.gs) || 'wood', half = d.w / 2 + 25, p = ui.snap ? snapToGrid(raw) : raw;
    const w = mkWall({ x: p.x - half, y: p.y }, { x: p.x + half, y: p.y }); setWallType(w, 'fence'); setFenceStyle(w, GATE_FENCE[gs] || 'picket'); w.h = d.h;
    f.walls.push(w); const o = mkOp(d, w, half); f.ops.push(o); sel = [o.id]; ui.opSrc[o.id] = d.id;
    commit(); refresh(); toast(L('🚪 Bahçe kapısı kendi çitiyle kuruldu — çiti uzatabilir ya da döndürebilirsin', '🚪 Gate placed with its own short fence — you can extend or turn the fence'));
    return;
  }
  if (!ui.ghost) { if (placing.type === 'op') toast(isGateCard(placing.def) ? L('Çit boşluğu için bir çite ya da korkuluğa tıkla', 'Click a fence or railing to make a gap') : L('Kapı/pencere için bir duvarın yakınına tıkla', 'Click near a wall to place a door/window')); return; }
  if (placing.type === 'furn') {
    const o = { ...ui.ghost, id: uid() }; f.furn.push(o); sel = [o.id];
    if (o.k === 'stairs' && stairReachesUp(o, f)) { // üst kata ulaşan merdiven: üst katta merdivenle birlikte hareket eden boşluk
      if (P.floors[fi + 1]) { linkStairVoid(o); toast(L('🪜 Üst katta merdiven boşluğu açıldı', '🪜 Stairwell opened in the floor above')); }
      else toast(L('🪜 Üst kata çıkmak için bir kat ekleyin — boşluk kendiliğinden açılır', '🪜 Add a floor above — the stairwell opens by itself'));
    }
  }
  else {
    const g = ui.ghost, o = { ...g, id: uid() }; f.ops.push(o); sel = [o.id];
    if (!placing.def.preset) ui.opSrc[o.id] = placing.def.id; // son kullanılan ölçü için kaynak (#42)
  }
  commit(); refresh();
}
function cvMove(e) {
  if (e.pointerType === 'touch' && touchPts.has(e.pointerId)) {
    touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchPts.size >= 2) {
      const [p1, p2] = [...touchPts.values()], r = cv.getBoundingClientRect();
      const mx = (p1.x + p2.x) / 2 - r.left, my = (p1.y + p2.y) / 2 - r.top, d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (pinch && pinch.active) {
        if (typeof collabStopFollow === 'function') collabStopFollow(true);
        const nz = pinch.d0 > 4 && d > 4 ? clamp(pinch.z0 * d / pinch.d0, MIN_ZOOM, MAX_ZOOM) : view.z;
        view.z = nz; view.x = mx - pinch.wx * nz; view.y = my - pinch.wy * nz;
        zoomPreview();
      }
      return;
    }
    if (pinch) return;
  }
  setCursor(e);
  if (typeof collabSendPresence === 'function') collabSendPresence(false);
  const d = ui.drag;
  if ((tool === 'pen' || tool === 'shape') && ui.pen) {
    const p = ui.raw, last = ui.pen.pts[ui.pen.pts.length - 1];
    if (p && dist(p, last) > 2.5 / view.z) { ui.pen.pts.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }); drawPreview(); }
    return;
  }
  if (d) {
    if (d.type === 'pan') { view.x = d.vx + e.clientX - d.sx; view.y = d.vy + e.clientY - d.sy; scheduleRender(false); return; }
    if (d.type === 'box') { d.cur = ui.raw; d.moved = true; drawPreview(); return; }
    if (d.type === 'plotbox') { d.cur = ui.raw; drawPreview(); return; }
    if (d.type === 'shape') { d.cur = ui.cur || ui.raw; drawPreview(); return; }
    if (d.type === 'move') { doMove(ui.raw, e); return; }
    if (d.type === 'handle') { doHandle(ui.raw, e); return; }
    if (d.type === 'tp') { const q = P.ground && P.ground.tp && P.ground.tp[d.i], c = ui.cur || ui.raw; if (q && c) { q.x = Math.round(c.x * 10) / 10; q.y = Math.round(c.y * 10) / 10; d.moved = true; scheduleRender(); } return; }
  }
  updateGhost(); drawPreview();
}
cv.addEventListener('pointermove', cvMove);
function cvUp(e) {
  if (endTouch(e)) return;
  if ((tool === 'pen' || tool === 'shape') && ui.pen) { tool === 'shape' ? finishShapeFree() : finishPen(); return; }
  const d = ui.drag; if (!d) return; ui.drag = null; setCursor(e);
  if (d.type === 'pan') { updateTools(); return; }
  if (d.type === 'tp') { if (d.moved) { cleanGround(P); commit(); if (ui.view3d && T3) schedBuild3D(); } refresh(); return; }
  if (d.type === 'plotbox') {
    const x0 = Math.min(d.start.x, d.cur.x), x1 = Math.max(d.start.x, d.cur.x), y0 = Math.min(d.start.y, d.cur.y), y1 = Math.max(d.start.y, d.cur.y);
    if (x1 - x0 < 20 || y1 - y0 < 20) { toast(L('Alan çok küçük — tekrar sürükle', 'Area too small — drag again')); return; }
    ui.plot.win = { x0, y0, x1, y1 }; ui.plot.area = 'window'; setTool('select'); openPlotDialog(); return;
  }
  if (d.type === 'box') {
    if (d.moved && dist(d.start, d.cur) > 4 / view.z) {
      const x0 = Math.min(d.start.x, d.cur.x), x1 = Math.max(d.start.x, d.cur.x), y0 = Math.min(d.start.y, d.cur.y), y1 = Math.max(d.start.y, d.cur.y);
      const f = F(), ids = new Set(sel), scope = ui.boxSel || 'all';
      for (const arr in KINDS) for (const o of f[arr]) {
        const kd = KINDS[arr];
        if (scope === 'wall' && kd !== 'wall') continue;
        if (scope === 'furn' && kd !== 'furn') continue;
        if (!pickable(o.id)) continue;
        const bb = bboxOf(kd, o); if (!bb) continue;
        const inside = bb.x0 >= x0 && bb.x1 <= x1 && bb.y0 >= y0 && bb.y1 <= y1;
        const inter = bb.x1 >= x0 && bb.x0 <= x1 && bb.y1 >= y0 && bb.y0 <= y1;
        const rm = POLY_KINDS.has(kd) || kd === 'dim';
        if (rm ? inside : (kd === 'wall' ? inside : inter)) ids.add(o.id);
      }
      sel = [...ids];
    }
    refresh(); return;
  }
  if (d.type === 'prect') {
    const c = ui.cur || d.start, x0 = Math.min(d.start.x, c.x), x1 = Math.max(d.start.x, c.x), y0 = Math.min(d.start.y, c.y), y1 = Math.max(d.start.y, c.y);
    if (x1 - x0 > 10 && y1 - y0 > 10) addPolyObj(tool, [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
    else ui.polyPts = [{ x: d.start.x, y: d.start.y }]; // sürüklenmedi: köşe köşe çizim başlar
    refresh(); return;
  }
  if (d.type === 'shape') { if ((d.cur || ui.cur) && dist(d.start, d.cur || ui.cur) > 20 / view.z) finishShapeDrag(d, e); refresh(); return; }
  if (d.type === 'rect') {
    const c = ui.cur;
    if (Math.abs(c.x - d.start.x) > 30 && Math.abs(c.y - d.start.y) > 30) {
      const ws = addRectWalls(d.start.x, d.start.y, c.x, c.y);
      const rm = mkRoom([{ x: Math.min(d.start.x, c.x) + P.wallT / 2, y: Math.min(d.start.y, c.y) + P.wallT / 2 }, { x: Math.max(d.start.x, c.x) - P.wallT / 2, y: Math.min(d.start.y, c.y) + P.wallT / 2 }, { x: Math.max(d.start.x, c.x) - P.wallT / 2, y: Math.max(d.start.y, c.y) - P.wallT / 2 }, { x: Math.min(d.start.x, c.x) + P.wallT / 2, y: Math.max(d.start.y, c.y) - P.wallT / 2 }]);
      F().rooms.push(rm); sel = [rm.id]; commit();
    }
    refresh(); return;
  }
  if (d.type === 'move' || d.type === 'handle') {
    if (typeof showSizeTip === 'function') showSizeTip(null);
    if (typeof collabSendDrag === 'function') collabSendDrag([], 0, 0, true);
    if (!d.moved && d.type === 'move' && d.clickedId && !e.shiftKey && !e.altKey) { // Alt: tek üye seçimi, düzen geçişi yapma
      const fd = find(d.clickedId);
      if (fd && fd.kind === 'wall' && !fd.o.grp && Array.isArray(fd.o.angles) && fd.o.angles.length >= 2) {
        cycleWallPos(fd.o);
        commit(); refresh();
        toast(L(`Duvar: Konum ${fd.o.posIdx + 1}/${fd.o.angles.length} (${fd.o.angles[fd.o.posIdx]}°)`, `Wall: Position ${fd.o.posIdx + 1}/${fd.o.angles.length} (${fd.o.angles[fd.o.posIdx]}°)`));
        return;
      }
      if (fd && fd.kind === 'op' && (fd.o.type === 'door' || fd.o.type === 'double' || fd.o.type === 'slide')) {
        fd.o.open = fd.o.open ? 0 : 90;
        commit(); refresh();
        toast(doorToast(fd.o));
        return;
      }
      if (d.badgeClick) {
        if (d.badgeClick.type === 'group' && cycleGroupVars(d.badgeClick.grp)) return;
        if (d.badgeClick.type === 'room' && fd && fd.kind === 'room' && cycleRoomVars(fd.o)) return;
        toast(L('2. düzeni eklemek için sağ panelden ➕ Yeni düğmesine basın', 'Press ➕ New in the right panel to add a 2nd layout'));
        return;
      }
      if (fd && fd.o.grp && !grpEditing(fd.o) && cycleGroupVars(fd.o.grp)) return; // düzenleme modunda tık düzen değiştirmez
      if (fd && fd.kind === 'room' && cycleRoomVars(fd.o)) return;
      if (tool === 'select' && !e.fp && !e.ctrlKey && !e.metaKey) { const ov = overlapIds(e.clientX, e.clientY); if (ov.length) { refresh(); openPickMenu(e, ov); return; } }
    }
    if (d.moved) commit();
    refresh();
    if (typeof collabFlushRemote === 'function') collabFlushRemote();
  }
}
cv.addEventListener('pointerup', cvUp);
cv.addEventListener('lostpointercapture', e => { if (touchPts.has(e.pointerId)) endTouch(e); }); // kaçırılan pointerup: eski parmak noktası kalmasın
cv.addEventListener('pointercancel', e => {
  if (endTouch(e)) return;
  cancelTouchSingle(); scheduleRender();
});

/* ---------- Taşıma ---------- */
function startMove(raw, e) {
  if (typeof collabReadOnly === 'function' && collabReadOnly()) return;
  const join = e && e.altKey ? !ui.connWalls : ui.connWalls;
  const objs = selObjs(), orig = new Map(), conn = [];
  for (const { o } of objs) if (!isLocked(o)) orig.set(o.id, JSON.parse(JSON.stringify(o))); // kilitli nesne yerinde kalır
  const selWalls = objs.filter(x => x.kind === 'wall' && !isLocked(x.o)).map(x => x.o), sset = new Set(selWalls.map(w => w.id));
  if (selWalls.length && join) for (const w of F().walls) {
    if (sset.has(w.id) || isLocked(w)) continue;
    for (const e of ['a', 'b']) for (const sw of selWalls) {
      const ends = Array.isArray(sw.angles) && sw.angles.length ? [wallPivot(sw)] : ['a', 'b'];
      for (const se of ends) if (dist(w[e], sw[se]) < 1) { conn.push({ w, e, o: { x: w[e].x, y: w[e].y } }); }
    }
  }
  const roomInner = [];
  if (objs.length === 1 && objs[0].kind === 'room' && !isLocked(objs[0].o) && !(e && e.altKey)) {
    const r = objs[0].o;
    for (const fn of furnInRoom(r)) if (!isLocked(fn)) roomInner.push({ kind: 'furn', o: fn, g: JSON.parse(JSON.stringify(fn)) });
    for (const tx of F().texts.filter(t => pointInPoly(t, r.pts) && !isLocked(t))) roomInner.push({ kind: 'text', o: tx, g: JSON.parse(JSON.stringify(tx)) });
  }
  const first = objs.find(x => orig.has(x.o.id)); let anchor = { x: raw.x, y: raw.y };
  if (first) { const o = orig.get(first.o.id); anchor = AB_KINDS.has(first.kind) ? o.a : PTS_KINDS.has(first.kind) ? o.pts[0] : first.kind === 'op' ? anchor : { x: o.x, y: o.y }; }
  // katlar arası grup (#86): grubun bu kattaki tüm üyeleri taşınıyorsa öteki katlardaki üyeleri de aynı kadar kayar (3B'deki gibi)
  const xtra = [], sset2 = new Set(sel);
  if (!(e && e.altKey)) for (const g of new Set(objs.map(x => x.o.grp).filter(Boolean))) {
    if (!groupMemberIds(g).every(id => sset2.has(id))) continue;
    for (const l of grpLinked(g)) if (l.i !== fi) for (const k in KINDS) for (const o of P.floors[l.i][k] || [])
      if (o.grp === g && !isLocked(o) && !sset2.has(o.id)) xtra.push({ kind: KINDS[k], o, g: JSON.parse(JSON.stringify(o)) });
  }
  ui.drag = { type: 'move', start: raw, orig, conn, roomInner, xtra, anchor, moved: false, locked: objs.length - orig.size };
  if (typeof collabSoftLockWarn === 'function' && orig.size) collabSoftLockWarn([...orig.keys()]);
}
function doMove(raw, e) {
  const d = ui.drag; let dx = raw.x - d.start.x, dy = raw.y - d.start.y;
  if (!d.moved && Math.hypot(dx, dy) * view.z < 3) return;
  if (!d.moved && d.locked) lockToast(d.locked);
  d.moved = true;
  const os = selObjs(), onlyOp = os.length > 0 && os.every(x => x.kind === 'op');
  if (ui.snap && !e.shiftKey && !onlyOp) {
    const ign = new Set([...d.orig.keys(), ...d.conn.map(c => c.w.id), ...(d.roomInner || []).map(it => it.o.id)]);
    const mv = snapMoveDelta(d.anchor, dx, dy, e, ign);
    dx = mv.dx; dy = mv.dy;
    ui.cur = mv.guides.length ? { x: mv.x, y: mv.y, hit: null, guides: mv.guides } : null;
  } else {
    ui.cur = null;
  }
  for (const { kind, o } of os) {
    const g = d.orig.get(o.id); if (!g) continue; // kilitli
    if (AB_KINDS.has(kind)) { o.a = { x: g.a.x + dx, y: g.a.y + dy }; o.b = { x: g.b.x + dx, y: g.b.y + dy }; }
    else if (PTS_KINDS.has(kind)) { o.pts = g.pts.map(p => ({ x: p.x + dx, y: p.y + dy })); xfHp(o, g, p => ({ x: p.x + dx, y: p.y + dy })); }
    else if (kind === 'furn') {
      o.x = g.x + dx; o.y = g.y + dy;
      if (sel.length === 1) {
        o.rot = g.rot;
        if (o.k === 'stairs' && ui.snap && !e.shiftKey) { o.w = g.w; if (stairSnap(o, { x: g.x + raw.x - d.start.x, y: g.y + raw.y - d.start.y }, { prefRot: g.rot })) { ui.cur = null; continue; } o.w = g.w; o.x = g.x + dx; o.y = g.y + dy; o.rot = g.rot; } // merdiven: kapı / duvar arası; yönü korunur
        const c = ui.snap && !e.shiftKey && nearCenter({ x: g.x + raw.x - d.start.x, y: g.y + raw.y - d.start.y }, 18 / view.z);
        if (c) { o.x = c.x; o.y = c.y; ui.cur = { x: c.x, y: c.y, hit: 'center' }; } // oda / grup merkezi (#25)
        else { const bx = o.x, by = o.y; magnet(o); if (e.shiftKey) { o.x = g.x + dx; o.y = g.y + dy; o.rot = g.rot; } else if (o.x !== bx || o.y !== by) ui.cur = null; }
      }
    }
    else if (kind === 'text' || kind === 'bg') { o.x = g.x + dx; o.y = g.y + dy; }
    else if (kind === 'op') {
      const n = wallNear(raw, 60);
      if (n) { const L = wallLen(n.w); o.wall = n.w.id; o.d = clamp(ui.snap && !e.shiftKey ? rnd(n.pr.t * L, 5) : n.pr.t * L, Math.min(o.w / 2, L / 2), Math.max(L - o.w / 2, L / 2)); }
    }
  }
  for (const c of d.conn) { c.w[c.e] = { x: c.o.x + dx, y: c.o.y + dy }; }
  if (d.roomInner) for (const it of d.roomInner) { it.o.x = it.g.x + dx; it.o.y = it.g.y + dy; }
  if (d.xtra) for (const { kind, o, g } of d.xtra) { // öteki katlardaki grup üyeleri (açıklıklar duvarlarını izler)
    if (AB_KINDS.has(kind)) { o.a = { x: g.a.x + dx, y: g.a.y + dy }; o.b = { x: g.b.x + dx, y: g.b.y + dy }; }
    else if (PTS_KINDS.has(kind)) { o.pts = g.pts.map(p => ({ x: p.x + dx, y: p.y + dy })); xfHp(o, g, p => ({ x: p.x + dx, y: p.y + dy })); }
    else if (g.x != null) { o.x = g.x + dx; o.y = g.y + dy; }
  }
  if (typeof collabSendDrag === 'function') collabSendDrag([...d.orig.keys()], dx, dy);
  scheduleRender();
}
function startHandle(h, raw, e) {
  if (typeof collabReadOnly === 'function' && collabReadOnly()) { collabViewerToast(); return; }
  const os = selObjs(); if (!os.length) return;
  if (os.some(x => isLocked(x.o))) { lockToast(os.filter(x => isLocked(x.o)).length); return; }
  const o = os[0].o, orig = JSON.parse(JSON.stringify(o)), conn = [];
  const join = e && e.altKey ? !ui.connWalls : ui.connWalls;
  if ((h === 'wa' || h === 'wb') && join) {
    const ek = h === 'wa' ? 'a' : 'b';
    const isHingedFree = Array.isArray(o.angles) && o.angles.length && ek === wallFree(o);
    if (!isHingedFree) for (const w of F().walls) if (w.id !== o.id) for (const k of ['a', 'b']) if (dist(w[k], orig[ek]) < 1) conn.push({ w, k });
  }
  let origAll = null, origBb = null;
  if (h[0] === 'g') {
    origAll = new Map();
    for (const { kind, o: mo } of os) {
      origAll.set(mo.id, JSON.parse(JSON.stringify(mo)));
    }
    origBb = selectionBounds(os);
  }
  const origCenter = origBb && { x: (origBb.x0 + origBb.x1) / 2, y: (origBb.y0 + origBb.y1) / 2 };
  const origAngle = h === 'grot' && origCenter ? Math.atan2(raw.y - origCenter.y, raw.x - origCenter.x) * 180 / Math.PI : 0;
  ui.drag = { type: 'handle', h, orig, conn, origAll, origBb, origCenter, origAngle, moved: false };
  if (typeof collabSoftLockWarn === 'function') collabSoftLockWarn(origAll ? [...origAll.keys()] : [o.id]);
}
function doHandle(raw, e) {
  const d = ui.drag, h = d.h, o = selObjs()[0]?.o; if (!o) return; d.moved = true;
  if (o.wb && /^[ve]\d/.test(h) && selObjs()[0].kind === 'room') delete o.wb; // #201: köşesi elle taşınan oda serbest kalır
  const sh = e.shiftKey;
  if (h === 'wc') { // #202: eğrilik = imlecin kirişin normali boyunca uzaklığı (5 cm adım, Shift serbest; ortaya yakın = düz)
    const L = wLen(o) || 1, nx = -(o.b.y - o.a.y) / L, ny = (o.b.x - o.a.x) / L, mx = (o.a.x + o.b.x) / 2, my = (o.a.y + o.b.y) / 2;
    let b = (raw.x - mx) * nx + (raw.y - my) * ny; if (!sh) b = Math.abs(b) < 8 ? 0 : rnd(b, 5);
    setBulge(o, b); accFitOps(F(), o); ui.cur = { x: mx + nx * (+o.bulge || 0), y: my + ny * (+o.bulge || 0) }; scheduleRender(); return;
  }
  if (h === 'wa' || h === 'wb') {
    const ek = h === 'wa' ? 'a' : 'b', other = h === 'wa' ? o.b : o.a;
    const ign = new Set([o.id, ...d.conn.map(c => c.w.id)]);
    let p = snapPt(raw, other, e, ign); ui.cur = p;
    const tl = typedCm(d.typed);
    if (tl > 0) { // yazılan uzunluk (#36): imleç yönünde, karşı uçtan tam bu uzaklıkta
      let dx = p.x - other.x, dy = p.y - other.y, m = Math.hypot(dx, dy);
      if (m < 1e-6) { dx = d.orig ? d.orig[ek].x - other.x : 1; dy = d.orig ? d.orig[ek].y - other.y : 0; m = Math.hypot(dx, dy) || 1; }
      p = { x: Math.round((other.x + dx / m * tl) * 100) / 100, y: Math.round((other.y + dy / m * tl) * 100) / 100, hit: null, typed: d.typed };
    }
    ui.cur = p;
    o[ek] = { x: p.x, y: p.y }; for (const c of d.conn) c.w[c.k] = { x: p.x, y: p.y };
    if (Array.isArray(o.angles) && o.angles.length) { const idx = clamp(o.posIdx ?? 0, 0, o.angles.length - 1); o.posIdx = idx; o.angles[idx] = wallDeg(o); }
  } else if (h === 'wrot') {
    const pv = o[wallPivot(o)];
    let a = Math.atan2(raw.y - pv.y, raw.x - pv.x) * 180 / Math.PI;
    const step = (P.gridType === 'triangle') ? 30 : 15;
    if (ui.snap && !sh) a = rnd(a, step);
    setWallDeg(o, a, true);
  } else if (h.startsWith('zp')) { // eğim noktası sürükleme: köşe / kenar / iç noktaya yakalanır, kot korunur
    const i = +h.slice(2), p = snapPt(raw, null, e); if (o.hp && o.hp[i]) { o.hp[i] = { x: p.x, y: p.y, z: o.hp[i].z }; ui.cur = p; }
  } else if (h[0] === 'v') {
    const i = +h.slice(1), p = snapPt(raw, null, e, new Set([o.pts[i]]));
    if (o.hp && d.orig.hp && d.orig.pts && d.orig.pts[i]) d.orig.hp.forEach((q, j) => { if (o.hp[j] && Math.hypot(q.x - d.orig.pts[i].x, q.y - d.orig.pts[i].y) < 1) o.hp[j] = { x: p.x, y: p.y, z: q.z }; }); // köşedeki eğim noktası köşeyle gider
    if (o.shape === 'circle' && i === 0 && o.pts.length === 2) o.pts[1] = { x: o.pts[1].x + p.x - o.pts[0].x, y: o.pts[1].y + p.y - o.pts[0].y }; // daire merkezi: yarıçap korunur (#83)
    o.pts[i] = { x: p.x, y: p.y }; ui.cur = p;
  } else if (h.startsWith('re')) {
    const i = +h.slice(2), n = d.orig.pts.length, j = (i + 1) % n;
    const p1 = d.orig.pts[i], p2 = d.orig.pts[j], L = dist(p1, p2) || 1;
    const nx = -(p2.y - p1.y) / L, ny = (p2.x - p1.x) / L;
    const p = ui.snap && !sh ? snapToGrid(raw) : raw;
    const delta = (p.x - (p1.x + p2.x) / 2) * nx + (p.y - (p1.y + p2.y) / 2) * ny;
    o.pts[i] = { x: Math.round(p1.x + nx * delta), y: Math.round(p1.y + ny * delta) };
    o.pts[j] = { x: Math.round(p2.x + nx * delta), y: Math.round(p2.y + ny * delta) };
  } else if (h === 'grot' && d.origBb && d.origAll && d.origCenter) {
    let deg = Math.atan2(raw.y - d.origCenter.y, raw.x - d.origCenter.x) * 180 / Math.PI - d.origAngle;
    deg = ((deg + 540) % 360) - 180;
    if (ui.snap && !sh) deg = rnd(deg, P.gridType === 'triangle' ? 30 : 15);
    rotateSelection(deg, selObjs(), d.origBb, d.origAll);
  } else if (h[0] === 'g' && d.origBb && d.origAll) {
    const bb = d.origBb, p = ui.snap && !sh ? snapToGrid(raw) : raw;
    const w0 = Math.max(10, bb.x1 - bb.x0), h0 = Math.max(10, bb.y1 - bb.y0);
    const ax = (h === 'g1' || h === 'g2') ? bb.x0 : bb.x1;
    const ay = (h === 'g2' || h === 'g3') ? bb.y0 : bb.y1;
    const sx = Math.max(20, Math.abs(p.x - ax)) / w0, sy = Math.max(20, Math.abs(p.y - ay)) / h0;
    const tx = x => Math.round((ax + (x - ax) * sx) * 10) / 10;
    const ty = y => Math.round((ay + (y - ay) * sy) * 10) / 10;
    scaleObjs(selObjs(), id => d.origAll.get(id), tx, ty, sx, sy);
  } else if (h === 'da' || h === 'db') { const p = snapPt(raw, null, e, new Set([o.a, o.b])); o[h === 'da' ? 'a' : 'b'] = { x: p.x, y: p.y }; ui.cur = p; }
  else if (h === 'doff') {
    const L = dist(o.a, o.b) || 1, nx = -(o.b.y - o.a.y) / L, ny = (o.b.x - o.a.x) / L, mx = (o.a.x + o.b.x) / 2, my = (o.a.y + o.b.y) / 2;
    o.off = rnd((raw.x - mx) * nx + (raw.y - my) * ny, ui.snap && !sh ? 5 : 1);
  } else if (h === 'rot') {
    let a = Math.atan2(raw.y - o.y, raw.x - o.x) * 180 / Math.PI + 90;
    if (ui.snap && !sh) a = rnd(a, 15); o.rot = (Math.round(a) + 360) % 360;
  } else if (h.startsWith('rv') && Array.isArray(o.pts)) {
    const i = +h.slice(2); if (i < 0 || i >= o.pts.length) return;
    const wp = roofWorldPts(d.orig), p = snapPt(raw, null, e, new Set([wp[i]]));
    wp[i] = { x: p.x, y: p.y }; ui.cur = p;
    const r = -(+o.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
    const lp = wp.map(q => { const dx = q.x - d.orig.x, dy = q.y - d.orig.y; return { x: dx * c - dy * sn, y: dx * sn + dy * c }; });
    const xs = lp.map(q => q.x), ys = lp.map(q => q.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const lx = (x0 + x1) / 2, ly = (y0 + y1) / 2;
    o.w = Math.max(10, Math.round(x1 - x0)); o.d = Math.max(10, Math.round(y1 - y0));
    o.x = Math.round((d.orig.x + lx * c + ly * sn) * 10) / 10;
    o.y = Math.round((d.orig.y - lx * sn + ly * c) * 10) / 10;
    o.pts = lp.map(q => ({ x: Math.round((q.x - lx) * 10) / 10, y: Math.round((q.y - ly) * 10) / 10 }));
    if (isParamRoof(o)) o.h = roofHeight(o);
  } else if (h[0] === 'c') {
    const oneSided = e && e.altKey ? !ui.oneSidedResize : !!ui.oneSidedResize;
    const sp = ui.snap && !sh ? snapPt(raw, null, e) : null;
    const pt = sp && sp.hit ? sp : raw, st = sp && sp.hit ? 1 : (ui.snap && !sh ? 5 : 1);
    ui.cur = sp && (sp.hit || (sp.guides && sp.guides.length)) ? sp : null;
    d.anchor = furnResizeCorner(o, d.orig, +h.slice(1), pt, st, oneSided); d.oneSided = oneSided;
    showSizeTip(e, o, oneSided ? '1' : 'c');
  } else if (h.startsWith('bg')) {
    const g = d.orig, p = ui.snap && !sh ? snapToGrid(raw) : raw, asp = (g.h || 1) / (g.w || 1);
    const x0 = g.x, y0 = g.y, x1 = g.x + g.w, y1 = g.y + g.h;
    if (h === 'bg2') { o.w = Math.max(20, Math.round(p.x - x0)); o.h = sh ? Math.max(20, Math.round(p.y - y0)) : Math.round(o.w * asp); }
    else if (h === 'bg1') { o.w = Math.max(20, Math.round(p.x - x0)); o.h = sh ? Math.max(20, Math.round(y1 - p.y)) : Math.round(o.w * asp); o.y = y1 - o.h; }
    else if (h === 'bg3') { o.w = Math.max(20, Math.round(x1 - p.x)); o.h = sh ? Math.max(20, Math.round(p.y - y0)) : Math.round(o.w * asp); o.x = x1 - o.w; }
    else if (h === 'bg0') { o.w = Math.max(20, Math.round(x1 - p.x)); o.h = sh ? Math.max(20, Math.round(y1 - p.y)) : Math.round(o.w * asp); o.x = x1 - o.w; o.y = y1 - o.h; }
    else if (h === 'bgE') { o.w = Math.max(20, Math.round(p.x - x0)); }
    else if (h === 'bgW') { o.w = Math.max(20, Math.round(x1 - p.x)); o.x = x1 - o.w; }
    else if (h === 'bgS') { o.h = Math.max(20, Math.round(p.y - y0)); }
    else if (h === 'bgN') { o.h = Math.max(20, Math.round(y1 - p.y)); o.y = y1 - o.h; }
  }
  if (typeof collabSendDrag === 'function') collabSendDrag(d.origAll ? [...d.origAll.keys()] : [o.id], 0, 0);
  scheduleRender();
}

