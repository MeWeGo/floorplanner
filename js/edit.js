'use strict';

/* ---------- Katlar ---------- */
function renderFloors() {
  // kot etiketi: bodrum kat varsa ya da bir kata elle kot girildiyse her sekmede (±0.00 / +3.00 / −3.00)
  const lv = P.floors.some(f => floorLvl(f) != null), lvTxt = i => (lv ? `<small class="flv">${fmtLevel(floorElev(i))}</small>` : '');
  $('#floors').innerHTML = P.floors.map((f, i) => `<button class="ftab ${i === fi ? 'on' : ''}" data-fl="${i}" title="${esc(f.name)} · ${fmtLevel(floorElev(i))} → ${fmtLevel(floorElev(i) + floorH(f))} · ${L('Çift tıkla: yeniden adlandır', 'Double-click to rename')}">${esc(f.name)}${lvTxt(i)}</button>`).join('')
    + `<button class="btn sm" data-fa="ren" title="${L('Katı yeniden adlandır', 'Rename floor')}">✎</button><button class="btn sm" data-fa="add" title="${L('Kat ekle', 'Add floor')}">${L('＋ Kat', '＋ Floor')}</button><button class="btn sm" data-fa="addb" title="${L('En alta, toprak altına bir bodrum kat ekler (zemin kat ±0.00’da kalır)', 'Adds a basement below the lowest floor, under the ground (the ground floor stays at ±0.00)')}">${L('＋ Bodrum', '＋ Basement')}</button><button class="btn sm" data-fa="dup" title="${L('Katı kopyala', 'Duplicate floor')}">⧉</button><button class="btn sm" data-fa="del" title="${L('Katı sil', 'Delete floor')}">🗑</button>`;
}
$('#floors').addEventListener('click', e => {
  const t = e.target.closest('[data-fl]'); if (t) { fi = +t.dataset.fl; sel = []; refresh(); return; }
  const a = e.target.closest('[data-fa]'); if (!a) return;
  if (typeof collabReadOnly === 'function' && collabReadOnly()) { collabViewerToast(); return; }
  if (a.dataset.fa === 'ren') return renameFloor(fi); // dokunmatikte çift dokunma yerine
  if (a.dataset.fa === 'add') { P.floors.push(newFloor(L('Kat ', 'Floor ') + P.floors.length)); P.floors[P.floors.length - 1].axes = (F().axes || []).map(x => ({ ...JSON.parse(JSON.stringify(x)), id: uid() })); // yeni kat aksları devralır const bi = P.floors.length - 2; for (const o of P.floors[bi].furn) if (o.k === 'stairs' && stairReachesUp(o, P.floors[bi])) linkStairVoid(o, bi); fi = P.floors.length - 1; // alttaki merdivenlerin boşluğu yeni katta açılır
  sel = []; commit(); fit(); refresh(); if (ui.view3d && T3) { sync3DFloors(); schedBuild3D(); } }
  if (a.dataset.fa === 'addb') addBasement();
  if (a.dataset.fa === 'dup') { const c = JSON.parse(JSON.stringify(F())); const m = {}; const idm = o => { const n = uid(); m[o.id] = n; o.id = n; }; for (const k in KINDS) c[k].forEach(idm); c.ops.forEach(o => o.wall = m[o.wall]); c.id = uid(); const gm = {}; for (const k in KINDS) c[k].forEach(o => { if (o.grp) o.grp = gm[o.grp] || (gm[o.grp] = uid()); }); c.groups = Object.values(gm).map(id => ({ id, vars: [], idx: 0 })); c.rooms.forEach(r => { delete r.vars; delete r.vIdx; }); c.name = F().name + L(' (kopya)', ' (copy)'); P.floors.splice(fi + 1, 0, c); fi++; sel = []; commit(); refresh(); }
  if (a.dataset.fa === 'del') { if (P.floors.length < 2) return toast(L('En az bir kat olmalı', 'At least one floor is required')); const fl = F(); askConfirm(L(`“${fl.name}” katı silinsin mi?`, `Delete floor “${fl.name}”?`), { ok: L('Katı sil', 'Delete floor'), danger: true }).then(ok => { const k = P.floors.indexOf(fl); if (ok === true && k >= 0 && P.floors.length > 1) { P.floors.splice(k, 1); fi = Math.max(0, Math.min(fi, k) - (k <= fi ? 1 : 0)); fi = clamp(fi, 0, P.floors.length - 1); sel = []; commit(); refresh(); } }); }
});
// bodrum kat: en alta eklenir; en alttaki katın kotu sabitlenir (zemin kat ±0.00'da kalır), bodrum onun bir kat altında başlar
function addBasement(h = P.wallH) {
  const g = P.floors[0], e0 = floorElev(0), n = P.floors.filter((f, i) => floorElev(i) < 0).length;
  const b = newFloor(n ? L(`${n + 1}. Bodrum Kat`, `Basement ${n + 1}`) : L('Bodrum Kat', 'Basement'));
  if (floorLvl(g) == null) g.lvl = e0;
  if (h !== P.wallH) b.wallH = h;
  b.lvl = e0 - (h + 20);
  P.floors.unshift(b); fi = 0; sel = []; commit(); fit(); refresh();
  if (ui.view3d && T3) { sync3DFloors(); schedBuild3D(); }
  toast(L(`⬇ ${b.name}: ${fmtLevel(b.lvl)} → ${fmtLevel(b.lvl + h)}`, `⬇ ${b.name}: ${fmtLevel(b.lvl)} → ${fmtLevel(b.lvl + h)}`));
  return b;
}
function renameFloor(i) { if (typeof collabReadOnly === 'function' && collabReadOnly()) { collabViewerToast(); return; } const f = P.floors[i]; if (!f) return; askText(L('Kat adı', 'Floor name'), f.name).then(n => { n = (n || '').trim(); if (n && n !== f.name) { f.name = n; commit(); refresh(); } }); }
$('#floors').addEventListener('dblclick', e => { const t = e.target.closest('[data-fl]'); if (t) renameFloor(+t.dataset.fl); });
function refresh() { if (ui.lenTyped && !(sel.length === 1 && find(sel[0])?.kind === 'wall')) ui.lenTyped = ''; render(); renderProps(); renderFloors(); updateTools(); syncLayerUI(); if (typeof collabSendPresence === 'function') collabSendPresence(true); }

/* ---------- Kopyala / yapıştır ---------- */
let pasteN = 0;
const GROUPABLE = { wall: 1, room: 1, furn: 1, dim: 1, text: 1, slab: 1 }; // döşeme: balkon / teras grupla birlikte taşınır ve düzene girer
function groupSel() {
  const gs = selObjs().filter(x => GROUPABLE[x.kind]);
  if (gs.length < 2) { toast(L('Gruplamak için en az 2 nesne seçin', 'Select at least 2 objects to group')); return; }
  const m = groupObjs(gs); // #207: düzenli gruplar / odalar tek ayarlanabilir grupta birleşir, düzenler korunur; katlar arası da olur
  if (!m) return;
  commit(L('Grupla', 'Group')); refresh();
  if (ui.view3d && T3) schedBuild3D();
  toast(m.floors > 1 ? L(`${m.floors} kat tek grupta – birlikte taşınır${m.n ? ', düzenleri birlikte değişir' : ''}`, `One group across ${m.floors} floors – moves together${m.n ? ', layouts switch together' : ''}`)
    : m.n ? L(`Tek ayarlanabilir grup – ${m.n} düzen, tıklayınca hepsi birlikte değişir`, `One adjustable group – ${m.n} layouts, a click switches all members together`) : L('Seçili nesneler gruplandı – birlikte taşınırlar', 'Selected objects grouped – they move together'));
}
/* Gruplama / birleştirme girişi: tek katta mergeAdjustable (#207). Seçim birden çok kata yayılıyorsa ya da birleşen bir grup başka
   katlara bağlıysa (#86) her kat kendi kaydında birleşir ve kayıtlar aynı kimliği alır (bağlı): birlikte taşınır, düzenler birlikte değişir.
   Birleşen grupların öteki katlardaki üyeleri de gelir, böylece bağ kopmaz. Seçimi grubun üyelerine ayarlar. */
function groupFloorSet(objs) {
  const gids = new Set(objs.map(x => x.o.grp).filter(Boolean)), fls = new Set(objs.map(x => x.floorIdx ?? fi));
  for (const g of gids) for (const l of grpLinked(g)) fls.add(l.i);
  return { gids, fls };
}
function groupObjs(objs) {
  objs = objs.filter(x => GROUPABLE[x.kind]); if (!objs.length) return null;
  const { gids, fls } = groupFloorSet(objs);
  if (fls.size < 2) {
    const m = mergeAdjustable(objs); if (!m) return null;
    sel = groupMemberIds(m.rec.id);
    return { id: m.rec.id, n: m.n, floors: 1 };
  }
  const vn = g => Math.max(0, ...grpLinked(g).map(l => (l.rec.vars || []).length));
  const tid = [...gids].sort((a, b) => vn(b) - vn(a) || grpLinked(b).length - grpLinked(a).length)[0] || uid();
  let n = 0, used = 0;
  for (const i of [...fls].sort((a, b) => a - b)) {
    const f = P.floors[i], mine = objs.filter(x => (x.floorIdx ?? fi) === i).map(x => ({ kind: x.kind, o: x.o }));
    for (const k in KINDS) for (const o of f[k] || []) if (o.grp && gids.has(o.grp) && !mine.some(x => x.o === o)) mine.push({ kind: KINDS[k], o });
    if (!mine.length) continue;
    const m = withFloor(i, () => mergeAdjustable(mine, f, tid));
    if (m) { n = Math.max(n, m.n); used++; }
  }
  if (!used) return null;
  grpAlignVars(tid);
  sel = ui.view3d ? groupMemberIdsAny(tid) : groupMemberIds(tid);
  return { id: tid, n, floors: used };
}
// Grupla düğmesi: seçimde 2+ ayrı grup varsa "Grupları birleştir", birden çok kat varsa "Katlar arası grupla" der
function groupBtnHtml(gs) {
  const ng = new Set(gs.map(x => x.o.grp).filter(Boolean)).size, nf = new Set(gs.map(x => x.floorIdx ?? fi)).size;
  const lbl = ng >= 2 ? L('Grupları birleştir', 'Merge groups') : nf > 1 ? L('Katlar arası grupla', 'Group across floors') : L('Grupla', 'Group');
  const tip = nf > 1 ? L('Farklı katlardaki nesneler tek grup olur: birlikte taşınır, düzenleri birlikte değişir', 'Objects on different floors become one group: they move together and their layouts switch together')
    : ng >= 2 ? L('Seçili gruplar tek grupta birleşir', 'The selected groups become one group') : '';
  return `<div class="row"><button class="btn sm primary" data-act="group" title="${tip} (Ctrl+G)">📦 ${lbl}</button></div>`;
}
// Grup dikey kotu (#265): duvar, mobilya/kolon/kiriş/çatı ve döşemeler arası yükseklik farkı korunarak topluca kaydırılır
const grpElevOf = ({ kind, o }) => kind === 'wall' ? wallElev(o) : kind === 'furn' ? furnElev(o) : kind === 'slab' ? (+o.off || 0) : null;
function grpElevTarget(os) {
  const gs = (os || []).filter(x => x.o && x.o.grp && grpElevOf(x) !== null);
  return gs.length && (os.length > 1 || gs.length > 1) && new Set(os.filter(x => x.o && x.o.grp).map(x => x.o.grp)).size === 1 ? gs : [];
}
function grpBaseElev(os) {
  const gs = grpElevTarget(os);
  return gs.length ? Math.round(Math.min(...gs.map(grpElevOf))) : 0;
}
function applyGroupElev(os, targetBase) {
  const gs = grpElevTarget(os); if (!gs.length) return false;
  const dz = Math.round((+targetBase || 0) - grpBaseElev(os));
  if (!dz) return false;
  for (const { kind, o } of gs) {
    if (kind === 'wall') { const nv = clamp(Math.round(wallElev(o) + dz), -WALL_ELEV_MAX, WALL_ELEV_MAX); if (nv) o.elev = nv; else delete o.elev; }
    else if (kind === 'furn') { const nv = clamp(Math.round(furnElev(o) + dz), -FURN_ELEV_MAX, FURN_ELEV_MAX); o.elev = nv; delete o.mount; }
    else if (kind === 'slab') { o.off = clamp(Math.round((+o.off || 0) + dz), -SLAB_OFF_MAX, SLAB_OFF_MAX); }
  }
  return true;
}
/* ---------- Grup üyelerini düzenleme (gruba duvar/nesne ekle, düzene göre tek tek konumla) ---------- */
function joinGroup(rec, objs) {
  // var olan gruba nesne ekle: her düzen yeni üyenin mevcut pozunu alır, sonra düzen başına ayrı konumlanabilir
  objs = objs.filter(x => GROUPABLE[x.kind]); if (!objs.length) return 0;
  dropPoseOrphans(objs.map(x => x.o.id)); // başka grubun kaydında kalmasın (ilk-gelen sahiplik)
  for (const { kind, o } of objs) {
    o.grp = rec.id;
    const p = snapPose(kind, o);
    for (const v of rec.vars || []) {
      if (v.poses && !v.poses[o.id]) v.poses[o.id] = clonePoses(p);
      if (v.base && !v.base[o.id]) v.base[o.id] = clonePoses(p);
    }
  }
  return objs.length;
}
/* #207: ayarlanabilir şeyleri (düzenli gruplar, kendi düzenleri olan odalar, düz nesneler) TEK ayarlanabilir grupta birleştirir.
   Hedef = en çok düzeni olan grup (kimliği korunur, katlar arası bağ sürer). Düzen k'de her üye kendi kaynağının k. pozunu alır;
   kaynağın o kadar düzeni yoksa ya da düz nesneyse mevcut pozunu. Etkin düzende herkes şu anki yerinde kalır (hiçbir şey zıplamaz).
   Birleşen odaların r.vars / r.vIdx kayıtları ve eski grup kayıtları kalkar; başka kayıtlarda kalan pozları temizlenir. */
function mergeAdjustable(objs, f = F(), tid = null) { // tid: katlar arası birleştirmede tüm katların ortak grup kimliği (groupObjs hizalar)
  objs = objs.filter(x => GROUPABLE[x.kind]); if (!objs.length) return null;
  f.groups = f.groups || [];
  const recs = [], rooms = [], plain = [];
  for (const x of objs) {
    const rec = x.o.grp && f.groups.find(g => g.id === x.o.grp);
    if (rec) { if (!recs.includes(rec)) recs.push(rec); }
    else if (x.kind === 'room' && (x.o.vars || []).length) { if (!rooms.includes(x.o)) rooms.push(x.o); }
    else if (!x.o.grp || !recs.some(r => r.id === x.o.grp)) plain.push(x);
  }
  const own = new Set(recs.map(r => r.id)), byId = id => find(id, f);
  const ok = fd => fd && GROUPABLE[fd.kind] && (!fd.o.grp || own.has(fd.o.grp)); // başka bir gruba ait iç nesne alınmaz (ilk-gelen sahiplik)
  const memb = gid => { const ids = []; for (const k in KINDS) for (const o of f[k] || []) if (o.grp === gid) ids.push(o.id); return ids; };
  const src = [];
  for (const rec of recs) src.push({ rec, ids: memb(rec.id), vars: clonePoses(rec.vars || []), idx: rec.idx ?? 0 });
  for (const r of rooms) {
    const ids = new Set([r.id]); for (const v of r.vars) for (const id in v.poses || {}) ids.add(id);
    src.push({ room: r, ids: [...ids].filter(id => ok(byId(id))), vars: clonePoses(r.vars), idx: r.vIdx ?? 0 });
  }
  const taken = new Set(src.flatMap(s => s.ids));
  const rest = plain.filter(x => !taken.has(x.o.id)).map(x => x.o.id);
  if (rest.length) src.push({ ids: rest, vars: [], idx: 0 });
  const n = Math.max(0, ...src.map(s => s.vars.length));
  const lead = src.filter(s => s.vars.length === n).sort((a, b) => (b.rec ? 1 : 0) - (a.rec ? 1 : 0))[0] || src[0];
  const tgt = lead.rec || recs[0] || { id: tid || uid(), vars: [], idx: 0 };
  if (tid) tgt.id = tid;
  const idx = n ? clamp(lead.idx, 0, n - 1) : 0;
  const ids = [...new Set(src.flatMap(s => s.ids))];
  const cur = {}; for (const id of ids) { const fd = byId(id); if (fd) cur[id] = snapPose(fd.kind, fd.o); }
  const vars = [];
  for (let k = 0; k < n; k++) {
    const lv = lead.vars[k] || {}, v = { label: lv.label || varLabel(k, parseInt((lead.vars[0] || {}).label) || nextVarPrefix()), poses: {}, base: {} };
    if (lv.draft) v.draft = lv.draft;
    for (const s of src) {
      const sv = k === idx ? null : s.vars[k];
      for (const id of s.ids) {
        if (!cur[id]) continue;
        const p = (sv && sv.poses && sv.poses[id]) || cur[id];
        v.poses[id] = clonePoses(p); v.base[id] = clonePoses((sv && sv.base && sv.base[id]) || p);
      }
    }
    vars.push(v);
  }
  dropPoseOrphans(ids, true, f); // uninvolved kayıtlarda da kalmasın: groupPoses başka sahipte kalan pozu atlar
  for (const r of rooms) { delete r.vars; delete r.vIdx; }
  for (const id of ids) { const fd = byId(id); if (fd) fd.o.grp = tgt.id; }
  tgt.vars = vars; tgt.idx = idx;
  f.groups = f.groups.filter(g => g === tgt || g.id !== tgt.id); // aynı kimlikte ikinci kayıt kalmasın
  if (!f.groups.includes(tgt)) f.groups.push(tgt);
  pruneGroups(f);
  if (n && !tid && f === F()) grpAlignVars(tgt.id); // başka kattaki bağlı kayıtlar da aynı düzen sayısını alır (#86)
  return { rec: tgt, n, merged: src.length };
}
// seçimde birden çok ayarlanabilir kaynak var mı (birleştirme gerekir)
function adjSources(groupable) {
  const gs = new Set(groupable.map(x => x.o.grp).filter(Boolean));
  const rooms = groupable.filter(x => x.kind === 'room' && !x.o.grp && (x.o.vars || []).length);
  const hasVars = [...gs].some(g => grpHasVars(g)) || rooms.length > 0;
  return { n: gs.size + rooms.length, hasVars };
}
function grpEditing(o) {
  const g = ui.grpEdit;
  return !!(o && o.grp && g && g.id === o.grp && F() && g.fl === F().id);
}
function floorIds() { const f = F(), s = new Set(); for (const arr in KINDS) for (const o of f[arr] || []) s.add(o.id); return s; }
function startGrpEdit(rec) {
  ui.grpEdit = { id: rec.id, fl: F().id, known: floorIds() };
  toast(L('Grup düzenleme: üyeye tıklayıp tek başına taşıyın; çizdiğiniz yeni duvar/nesneler bu gruba katılır. Bitirmek için ✓ veya Esc.', 'Editing group: click a member to move it on its own; new walls/objects you draw join this group. Press ✓ Done or Esc to finish.'));
}
function stopGrpEdit() {
  const g = ui.grpEdit; if (!g) return;
  ui.grpEdit = null;
  const mids = F() && F().id === g.fl ? groupMemberIds(g.id) : [];
  if (mids.length) sel = mids;
}
function grpEditAbsorb() {
  const g = ui.grpEdit; if (!g || _switchingVar || !P) return;
  const f = F(); if (!f || f.id !== g.fl) return;
  const rec = (f.groups || []).find(x => x.id === g.id);
  if (!rec || !groupMemberIds(g.id).length) { ui.grpEdit = null; return; }
  const fresh = [];
  for (const arr in KINDS) {
    const kind = KINDS[arr];
    for (const o of f[arr] || []) {
      if (g.known.has(o.id)) continue;
      g.known.add(o.id);
      if (GROUPABLE[kind] && o.grp !== g.id) fresh.push({ kind, o });
    }
  }
  if (fresh.some(x => x.o.grp || (x.kind === 'room' && (x.o.vars || []).length))) { // #207: kendi grubu / düzeni olan yeni nesne
    const all = groupMemberIds(g.id).map(id => find(id)).filter(Boolean).concat(fresh);
    const m = mergeAdjustable(all, f, g.id); // düzenlenen grubun kimliği kalır: katlar arası bağı kopmaz
    if (m) grpAlignVars(g.id);
    if (m) toast(L(`${fresh.length} yeni nesne gruba eklendi`, `${fresh.length} new object(s) added to the group`));
  } else if (joinGroup(rec, fresh)) toast(L(`${fresh.length} yeni nesne gruba eklendi`, `${fresh.length} new object(s) added to the group`));
}
function ungroupSel() {
  const gs = selObjs().filter(x => GROUPABLE[x.kind] && x.o.grp);
  if (!gs.length) return;
  // grubun bu kattaki tüm üyeleri seçiliyse öteki katlardaki (bağlı) üyeleri de gruptan çıkar
  const have = new Set(gs.map(x => x.o.id));
  for (const g of new Set(gs.map(x => x.o.grp))) {
    if (!groupMemberIds(g).every(id => have.has(id))) continue;
    for (const l of grpLinked(g)) if (l.i !== fi) for (const k in KINDS) for (const o of P.floors[l.i][k] || [])
      if (o.grp === g && !have.has(o.id)) { have.add(o.id); gs.push({ kind: KINDS[k], o, floorIdx: l.i }); }
  }
  gs.forEach(({ o }) => delete o.grp);
  for (const i of new Set(gs.map(x => x.floorIdx ?? fi))) { // 3B'de seçim birden çok katta olabilir
    const f = P.floors[i]; if (!f) continue;
    dropPoseOrphans(gs.map(x => x.o.id), false, f); // eski grup kayıtlarındaki artık pozlar temizlenir
    pruneGroups(f);
  }
  commit(); refresh();
  if (ui.view3d && T3) schedBuild3D();
  toast(L('Grup çözüldü', 'Group dissolved'));
}
function dropPoseOrphans(ids, alsoRooms = false, f = F()) {
  // grup çözme / yeniden gruplama / silme sonrası: kayıtlarda üyesi olmayan poz kalmasın
  if (!f) return;
  const s = new Set(ids);
  const clean = recs => { for (const g of recs) for (const v of g.vars || []) if (v.poses) for (const id in v.poses) if (s.has(id)) delete v.poses[id]; };
  clean(f.groups || []);
  if (alsoRooms) clean(f.rooms || []);
}
function pruneGroups(f = F()) {
  if (!f || !f.groups) return;
  const alive = gid => { for (const k in KINDS) if (f[k].some(o => o.grp === gid)) return true; return false; };
  f.groups = f.groups.filter(g => alive(g.id));
}

/* ---------- Katlar arası gruplar (#86) ----------
   Kayıt modeli değişmez: her katın kendi Floor.groups kaydı vardır ve yalnızca o kattaki üyelerin pozlarını tutar.
   Aynı id'yi taşıyan kayıtlar "bağlı"dır: düzen sayısı, etiketleri ve etkin düzen (idx) birlikte değişir.
   Kat başına işler withFloor() ile o kat etkinmiş gibi çalıştırılır (find / F() tabanlı tüm yardımcılar aynen kullanılır).
   Eski projelerde her grup tek kattadır, yani hiçbir şey değişmez. */
function grpLinked(gid) {
  const out = [];
  P.floors.forEach((f, i) => { const rec = (f.groups || []).find(g => g.id === gid); if (rec) out.push({ i, rec }); });
  return out;
}
function withFloor(i, fn) { const s = fi; fi = i; try { return fn(); } finally { fi = s; } }
const grpCount = (fl, gid) => { let n = 0; for (const k in KINDS) for (const o of fl[k] || []) if (o.grp === gid) n++; return n; };
// bağlı kayıtları hizala: eksik düzenler o katın mevcut pozuyla doldurulur, etiketler ve etkin düzen ortaklaşır
function grpAlignVars(gid) {
  const links = grpLinked(gid); if (links.length < 2) return;
  const n = Math.max(...links.map(l => (l.rec.vars || []).length)); if (!n) return;
  const lead = (links.find(l => l.i === fi && (l.rec.vars || []).length === n) || links.find(l => (l.rec.vars || []).length === n)).rec;
  const idx = clamp(lead.idx ?? 0, 0, n - 1);
  for (const l of links) withFloor(l.i, () => {
    const r = l.rec; r.vars = r.vars || [];
    const cur = groupPoses(groupMemberIds(gid), gid), had = r.vars.length, old = clamp(r.idx ?? 0, 0, Math.max(0, had - 1));
    if (had && old !== idx) r.vars[old].poses = clonePoses(cur); // etkin düzen değişmeden önce mevcut konum kaydedilir
    while (r.vars.length < n) r.vars.push({ label: '', poses: clonePoses(cur), base: clonePoses(cur) });
    r.vars.forEach((v, k) => v.label = lead.vars[k].label);
    r.idx = idx;
    if (had && old !== idx) applyVarPoses(r.vars[idx].poses);
  });
}
// düzen işlemi (ilk / kaydet / yeni / sil) bağlı katlara da uygulanır: her kat kendi üyelerinin pozunu saklar
function grpMirror(a, rec, delIdx) {
  for (const l of grpLinked(rec.id)) {
    if (l.rec === rec) continue;
    withFloor(l.i, () => {
      const r = l.rec, vars = r.vars = r.vars || [], cur = groupPoses(groupMemberIds(r.id), r.id), i = clamp(r.idx ?? 0, 0, Math.max(0, vars.length - 1));
      if (a === 'varSave') { if (vars[i]) vars[i] = { label: vars[i].label, poses: clonePoses(cur), base: clonePoses(cur) }; }
      else if (a === 'varNew') {
        if (vars[i]) { vars[i].poses = clonePoses(cur); vars[i].base = clonePoses(cur); delete vars[i].draft; }
        vars.push({ label: '', poses: clonePoses(cur), base: clonePoses(cur), draft: true }); r.idx = vars.length - 1;
      } else if (a === 'varDel' && vars.length) {
        vars.splice(clamp(delIdx, 0, vars.length - 1), 1);
        if (!vars.length) { delete r.idx; r.vars = []; }
        else { r.idx = clamp(delIdx, 0, vars.length - 1); applyVarPoses(vars[r.idx].poses); }
      }
    });
  }
  grpAlignVars(rec.id); // varInit ve eksik kalan düzenler burada tamamlanır
}
// seçimi (grup ya da gruplanmamış nesneler) başka kattaki bir gruba bağla
function linkGroupTo(gid) {
  const c = varContainer(), f = F(); if (!c || (c.type !== 'group' && c.type !== 'potential')) return false;
  if (!grpLinked(gid).some(l => l.i !== fi) || (f.groups || []).some(g => g.id === gid)) return false;
  f.groups = f.groups || [];
  if (c.type === 'group') {
    for (const id of groupMemberIds(c.rec.id)) find(id).o.grp = gid;
    c.rec.id = gid;
  } else {
    dropPoseOrphans(c.os.map(x => x.o.id));
    c.os.forEach(({ o }) => o.grp = gid);
    f.groups.push({ id: gid, vars: [], idx: 0 });
  }
  pruneGroups();
  _switchingVar = true;
  try { grpAlignVars(gid); commit(); } finally { _switchingVar = false; }
  sel = groupMemberIds(gid); refresh(); if (ui.view3d && T3) schedBuild3D();
  toast(L('Katlar bağlandı – düzenler birlikte değişir', 'Floors linked – layouts now switch together'));
  return true;
}
// bu kattaki grubu diğer katlardan ayır (grup ve düzenleri bu katta kalır)
function unlinkGroup(rec) {
  if (!rec || grpLinked(rec.id).length < 2) return false;
  const nid = uid();
  for (const id of groupMemberIds(rec.id)) find(id).o.grp = nid;
  rec.id = nid;
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  toast(L('Kat bağlantısı koparıldı', 'Floors unlinked'));
  return true;
}
function grpLinkHtml() {
  if (!P || P.floors.length < 2) return '';
  const c = varContainer(); if (!c || (c.type !== 'group' && c.type !== 'potential')) return '';
  const here = c.type === 'group' ? c.rec.id : null, local = new Set((F().groups || []).map(g => g.id)), seen = new Set();
  let h = '';
  const others = here ? grpLinked(here).filter(l => l.i !== fi) : [];
  if (others.length) h += `<p class="muted" style="margin:6px 0 4px">🔗 ${L('Bağlı katlar', 'Linked floors')}: <b>${others.map(l => esc(P.floors[l.i].name)).join(', ')}</b> — ${L('düzenler birlikte değişir', 'layouts switch together')}</p><div class="row"><button class="btn sm" data-act="grpUnlink">🔗✕ ${L('Kat bağlantısını kopar', 'Unlink floors')}</button></div>`;
  let opts = '';
  P.floors.forEach((fl, i) => {
    if (i === fi) return;
    for (const g of fl.groups || []) {
      if (local.has(g.id) || seen.has(g.id)) continue;
      const n = grpCount(fl, g.id); if (!n) continue;
      seen.add(g.id);
      const lbl = g.vars && g.vars.length ? L('Düzen ', 'Layout ') + g.vars[clamp(g.idx ?? 0, 0, g.vars.length - 1)].label + ' · ' : '';
      opts += `<option value="${esc(g.id)}">${esc(fl.name)} · ${esc(lbl)}${n} ${L('nesne', n === 1 ? 'object' : 'objects')}</option>`;
    }
  });
  if (opts && !others.length) h += `<label class="f" title="${L('Seçili nesneler başka kattaki grupla birlikte ayarlanabilir olur: bir düzen değişince iki kat da değişir', 'The selection becomes adjustable together with a group on another floor: switching a layout changes both floors')}"><span>🔗 ${L('Başka kattaki gruba bağla', 'Link to a group on another floor')}</span><select data-k="grplink" data-p="gid"><option value="">${L('Grup seç…', 'Choose a group…')}</option>${opts}</select></label>`;
  return h;
}

/* ---------- Ayarlanabilir düzenler (1a → 1b → 1c döngüsü) ---------- */
function varLabel(i, pfx = 1) { return pfx + String.fromCharCode(97 + i % 26); }
function nextVarPrefix() {
  const f = F(); if (!f) return 1;
  const used = new Set();
  for (const r of f.rooms || []) if (r.vars && r.vars.length) used.add(parseInt(r.vars[0].label) || 1);
  for (const g of f.groups || []) if (g.vars && g.vars.length) used.add(parseInt(g.vars[0].label) || 1);
  let p = 1; while (used.has(p)) p++; return p;
}
function snapPose(kind, o) {
  if (kind === 'wall') {
    const p = { a: { ...o.a }, b: { ...o.b }, t: o.t, h: o.h };
    if (Array.isArray(o.angles) && o.angles.length) { p.angles = o.angles.slice(); p.posIdx = o.posIdx ?? 0; } // menteşeli duvarın preset durumu da saklanır
    return p;
  }
  if (kind === 'room') return { pts: o.pts.map(p => ({ ...p })), hp: o.hp ? o.hp.map(p => ({ ...p })) : null, floor: o.floor || 'none', color: o.color, glass: o.glass || null, slabT: roomSlabT(o) }; // kaplama + renk de düzene ait (#66)
  if (kind === 'slab') return { pts: o.pts.map(p => ({ ...p })), hp: o.hp ? o.hp.map(p => ({ ...p })) : null, off: +o.off || 0, t: o.t }; // kot farkı + kalınlık da düzene ait
  if (PTS_KINDS.has(kind)) return { pts: o.pts.map(p => ({ ...p })) };
  if (kind === 'dim') return { a: { ...o.a }, b: { ...o.b }, off: o.off };
  if (kind === 'furn') return { x: o.x, y: o.y, rot: o.rot, w: o.w, d: o.d, h: o.h };
  if (kind === 'text') return { x: o.x, y: o.y, rot: o.rot, size: o.size };
  return { x: o.x, y: o.y, rot: o.rot };
}
function clonePoses(poses) { return JSON.parse(JSON.stringify(poses || {})); }
function posesEqual(a, b) { return JSON.stringify(a || {}) === JSON.stringify(b || {}); }
function groupMemberIds(grp) {
  const f = F(), ids = [];
  for (const k in KINDS) for (const o of f[k]) if (o.grp === grp) ids.push(o.id);
  return ids;
}
function poseOwners() {
  // id -> sahip düzen kümesi ('room:<roomId>' / 'group:<recId>') — ilk gelen sahiplenir
  const f = F(), m = {};
  if (!f) return m;
  for (const r of f.rooms || []) for (const v of r.vars || []) if (v.poses) for (const id in v.poses) (m[id] = m[id] || new Set()).add('room:' + r.id);
  for (const g of f.groups || []) for (const v of g.vars || []) if (v.poses) for (const id in v.poses) (m[id] = m[id] || new Set()).add('group:' + g.id);
  return m;
}
const ownedElsewhere = (own, id, self) => [...(own[id] || [])].some(t => t !== self);
function groupPoses(ids, recId) {
  const own = poseOwners(), self = 'group:' + recId, m = {};
  for (const id of ids) {
    if (ownedElsewhere(own, id, self)) continue; // başka bir düzenin sahiplik payında
    const fd = find(id);
    if (fd && GROUPABLE[fd.kind]) m[id] = snapPose(fd.kind, fd.o);
  }
  return m;
}
function furnInRoom(r) { return F().furn.filter(o => pointInPoly(o, r.pts)); }
function ptNearPoly(p, pts, tol) {
  for (let i = 0; i < pts.length; i++) {
    if (segProj(p, pts[i], pts[(i + 1) % pts.length]).d <= tol) return true;
  }
  return pointInPoly(p, pts);
}
function wallsForRoom(r) {
  const own = poseOwners(), self = 'room:' + r.id;
  return F().walls.filter(w => {
    if (w.grp || ownedElsewhere(own, w.id, self)) return false;
    const t = w.t + 15; // tek köşe teması yetmez: duvar oda kenarı boyunca uzanmalı
    const ends = (ptNearPoly(w.a, r.pts, t) ? 1 : 0) + (ptNearPoly(w.b, r.pts, t) ? 1 : 0);
    return ends === 2 || ptNearPoly({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }, r.pts, t);
  });
}
function roomPoses(r) {
  const own = poseOwners(), self = 'room:' + r.id, free = id => !ownedElsewhere(own, id, self);
  const m = { [r.id]: snapPose('room', r) };
  for (const o of furnInRoom(r)) if (free(o.id)) m[o.id] = snapPose('furn', o);
  for (const t of F().texts.filter(x => pointInPoly(x, r.pts))) if (free(t.id)) m[t.id] = snapPose('text', t);
  for (const w of wallsForRoom(r)) if (free(w.id)) m[w.id] = snapPose('wall', w);
  if (Array.isArray(r.vars)) {
    for (const v of r.vars) for (const id in (v.poses || {})) {
      if (!m[id] && free(id)) { const fd = find(id); if (fd && GROUPABLE[fd.kind]) m[id] = snapPose(fd.kind, fd.o); }
    }
  }
  return m;
}
function applyVarPoses(poses) {
  for (const id in poses) {
    const fd = find(id); if (!fd) continue;
    const p = poses[id], o = fd.o;
    if (fd.kind === 'wall') {
      const hadAngles = Array.isArray(o.angles) && o.angles.length > 0, od = hadAngles ? wallDeg(o) : 0;
      o.a = { ...p.a }; o.b = { ...p.b };
      if (p.t != null) o.t = p.t;
      if (p.h != null) o.h = p.h;
      if (Array.isArray(p.angles) && p.angles.length) {
        // preset durumu düzenele birlikte geri gelir (rozet/ hayaletler gövdeyle tutarlı)
        o.angles = p.angles.slice();
        o.posIdx = clamp(p.posIdx ?? 0, 0, o.angles.length - 1);
      } else if (hadAngles) {
        // eski kayıtlar (angles alanı yok): gövde dönerken presetleri de aynı farkla kaydır
        const diff = Math.round((wallDeg(o) - od) * 10) / 10;
        if (Math.abs(diff) > 0.05) o.angles = o.angles.map(a => Math.round((((a + diff) % 360) + 360) % 360 * 10) / 10);
      }
      const L = wallLen(o);
      F().ops.forEach(op => { if (op.wall === o.id) op.d = clamp(op.d, Math.min(op.w / 2, L / 2), Math.max(L - op.w / 2, L / 2)); });
    } else if (fd.kind === 'room') {
      o.pts = p.pts.map(q => ({ ...q }));
      if (p.hp !== undefined) { if (p.hp) o.hp = p.hp.map(q => ({ ...q })); else delete o.hp; } // eğim noktaları (eski pozlarda yok)
      if (p.floor != null) o.floor = p.floor; // eski pozlarda yok: dokunulmaz (#66)
      if (p.color != null) o.color = p.color;
      if (p.glass !== undefined) { if (p.glass) o.glass = p.glass; else delete o.glass; }
      if (p.slabT != null) o.slabT = p.slabT;
    } else if (PTS_KINDS.has(fd.kind)) {
      if (Array.isArray(p.pts)) o.pts = p.pts.map(q => ({ ...q })); // döşeme vb. çokgen: x/y/rot yok
      if (fd.kind === 'slab') { if (p.off != null) o.off = p.off; if (p.t != null) o.t = p.t; if (p.hp !== undefined) { if (p.hp) o.hp = p.hp.map(q => ({ ...q })); else delete o.hp; } }
    } else if (fd.kind === 'dim') {
      o.a = { ...p.a }; o.b = { ...p.b }; o.off = p.off;
    } else if (fd.kind === 'furn') {
      o.x = p.x; o.y = p.y; o.rot = p.rot;
      if (p.w != null) o.w = p.w;
      if (p.d != null) o.d = p.d;
      if (p.h != null) o.h = p.h;
    } else if (fd.kind === 'text') {
      o.x = p.x; o.y = p.y; o.rot = p.rot;
      if (p.size != null) o.size = p.size;
    } else {
      o.x = p.x; o.y = p.y; o.rot = p.rot;
    }
  }
}
let _switchingVar = false;
function syncActiveVars() {
  if (_switchingVar || !P) return;
  const f = F(); if (!f) return;
  for (const r of f.rooms || []) {
    if (!Array.isArray(r.vars) || !r.vars.length) continue;
    const i = clamp(r.vIdx ?? 0, 0, r.vars.length - 1), v = r.vars[i];
    if (r.vars.length >= 2 || v.draft) v.poses = roomPoses(r);
  }
  for (const rec of f.groups || []) {
    if (!Array.isArray(rec.vars) || !rec.vars.length) continue;
    const mids = groupMemberIds(rec.id); if (!mids.length) continue;
    const i = clamp(rec.idx ?? 0, 0, rec.vars.length - 1), v = rec.vars[i];
    if (rec.vars.length >= 2 || v.draft) v.poses = groupPoses(mids, rec.id);
  }
}
function switchGroupVarTo(rec, nextIdx) {
  if (!rec || !rec.vars || !rec.vars.length) return false;
  // bağlı katlar (#86): aynı id'li her kayıt kendi katında aynı düzene geçer; tek kat = eski davranış
  const links = grpLinked(rec.id).filter(l => l.rec.vars && l.rec.vars.length && withFloor(l.i, () => groupMemberIds(rec.id).length));
  if (!links.some(l => l.rec === rec)) return false;
  for (const l of links) withFloor(l.i, () => {
    const r = l.rec, curIdx = clamp(r.idx ?? 0, 0, r.vars.length - 1), curV = r.vars[curIdx];
    const curSnap = groupPoses(groupMemberIds(r.id), r.id);
    if (r.vars.length >= 2 || curV.draft) {
      curV.poses = clonePoses(curSnap);
      if (!curV.base || !posesEqual(curSnap, curV.base)) { curV.base = clonePoses(curSnap); delete curV.draft; }
    }
    r.idx = clamp(nextIdx, 0, r.vars.length - 1);
    if (!r.vars[r.idx].base) r.vars[r.idx].base = clonePoses(r.vars[r.idx].poses);
  });
  const v = rec.vars[rec.idx];
  _switchingVar = true;
  try { for (const l of links) withFloor(l.i, () => applyVarPoses(l.rec.vars[l.rec.idx].poses)); commit(); } finally { _switchingVar = false; }
  refresh(); if (ui.view3d && T3) build3D(true);
  toast(L(`Düzen ${v.label} (${rec.idx + 1}/${rec.vars.length})`, `Layout ${v.label} (${rec.idx + 1}/${rec.vars.length})`));
  return true;
}
function switchRoomVarTo(r, nextIdx) {
  if (!r || !r.vars || !r.vars.length) return false;
  const curIdx = clamp(r.vIdx ?? 0, 0, r.vars.length - 1), curV = r.vars[curIdx];
  const curSnap = roomPoses(r);
  if (r.vars.length >= 2 || curV.draft) {
    curV.poses = clonePoses(curSnap);
    if (!curV.base || !posesEqual(curSnap, curV.base)) { curV.base = clonePoses(curSnap); delete curV.draft; }
  }
  r.vIdx = clamp(nextIdx, 0, r.vars.length - 1);
  const v = r.vars[r.vIdx];
  if (!v.base) v.base = clonePoses(v.poses);
  _switchingVar = true;
  try { applyVarPoses(v.poses); commit(); } finally { _switchingVar = false; }
  refresh();
  if (ui.view3d && T3) build3D(true);
  toast(L(`Düzen ${v.label} (${r.vIdx + 1}/${r.vars.length})`, `Layout ${v.label} (${r.vIdx + 1}/${r.vars.length})`));
  return true;
}
function cycleGroupVars(grp) {
  const rec = (F().groups || []).find(g => g.id === grp);
  if (!rec || !rec.vars || rec.vars.length < 2) return false;
  return switchGroupVarTo(rec, ((rec.idx ?? 0) + 1) % rec.vars.length);
}
function cycleRoomVars(r) {
  if (!r || !r.vars || !r.vars.length || r.vars.length < 2) return false;
  return switchRoomVarTo(r, ((r.vIdx ?? 0) + 1) % r.vars.length);
}
function varContainer() {
  const os = selObjs(); if (!os.length) return null;
  const gs = [...new Set(os.map(x => x.o.grp).filter(Boolean))];
  if (gs.length === 1 && os.every(x => x.o.grp === gs[0])) {
    const rec = (F().groups || []).find(g => g.id === gs[0]);
    if (rec) return { type: 'group', rec };
  }
  if (os.length === 1 && os[0].kind === 'room') return { type: 'room', o: os[0].o };
  if (os.length === 1 && (os[0].kind === 'furn' || os[0].kind === 'text')) {
    const item = os[0].o;
    const adjRoom = (F().rooms || []).find(r => r.vars && r.vars.length && (pointInPoly(item, r.pts) || r.vars.some(v => v.poses && v.poses[item.id])));
    if (adjRoom) return { type: 'room', o: adjRoom };
  }
  const groupable = os.filter(x => GROUPABLE[x.kind]);
  const as = adjSources(groupable);
  if (as.n >= 2 && as.hasVars) return { type: 'merge', os: groupable }; // #207: iki ayarlanabilir kaynak → tek grupta birleştir
  if (gs.length === 1 && groupable.every(x => !x.o.grp || x.o.grp === gs[0]) && groupable.some(x => !x.o.grp)) {
    const rec = (F().groups || []).find(g => g.id === gs[0]);
    if (rec) return { type: 'join', rec, os: groupable.filter(x => !x.o.grp) }; // grup + gruplanmamış nesneler: gruba ekle
  }
  if (groupable.length >= 1) return { type: 'potential', os: groupable };
  return null;
}
function varAction(a, targetIdx) {
  let c = varContainer(); if (!c || c.type === 'join' || c.type === 'merge') return;
  if (c.type === 'potential') {
    if (a !== 'varInit') return;
    const g = uid(), f = F(); f.groups = f.groups || [];
    dropPoseOrphans(c.os.map(x => x.o.id)); // eski grupların kayıtlarından çıkar (ilk-gelen sahiplik)
    c.os.forEach(({ o }) => o.grp = g);
    const rec = { id: g, vars: [], idx: 0 };
    f.groups.push(rec);
    c = { type: 'group', rec };
  }
  const isRoom = c.type === 'room';
  const vars = isRoom ? (c.o.vars = c.o.vars || []) : (c.rec.vars = c.rec.vars || []);
  const idx = () => isRoom ? (c.o.vIdx ?? 0) : (c.rec.idx ?? 0);
  const setIdx = i => { if (isRoom) c.o.vIdx = i; else c.rec.idx = i; };
  const snap = () => isRoom ? roomPoses(c.o) : groupPoses(groupMemberIds(c.rec.id), c.rec.id);
  const pfx = vars.length ? (parseInt(vars[0].label) || 1) : nextVarPrefix();
  const idx0 = clamp(idx(), 0, Math.max(0, vars.length - 1)); // silinen düzenin sırası: bağlı katlarda da aynısı silinir (#86)
  if (a === 'varInit') {
    if (vars.length) return;
    const s0 = snap();
    vars.push({ label: varLabel(0, pfx), poses: clonePoses(s0), base: clonePoses(s0) }); setIdx(0);
    toast(L(`Düzen ${vars[0].label} kaydedildi – yeniden düzenleyip ➕ Yeni ile ikinci düzeni ekleyin`, `Layout ${vars[0].label} saved – rearrange and press ➕ New to add another`));
  } else if (a === 'varSave') {
    if (!vars.length) return;
    const i = clamp(idx(), 0, vars.length - 1), s = snap();
    vars[i] = { label: vars[i].label, poses: clonePoses(s), base: clonePoses(s) };
    toast(L(`Düzen ${vars[i].label} güncellendi`, `Layout ${vars[i].label} updated`));
  } else if (a === 'varNew') {
    const curSnap = snap();
    if (vars.length) {
      const i = clamp(idx(), 0, vars.length - 1), curV = vars[i];
      const base = curV.base || curV.poses;
      if (curV.draft) {
        curV.poses = clonePoses(curSnap); curV.base = clonePoses(curSnap); delete curV.draft;
        const lbl = varLabel(vars.length, pfx);
        vars.push({ label: lbl, poses: clonePoses(curSnap), base: clonePoses(curSnap), draft: true });
        setIdx(vars.length - 1);
        toast(L(`Düzen ${lbl} eklendi – yeni konum/boyutu ayarlayın (otomatik kaydedilir)`, `Layout ${lbl} added – adjust position/size (auto-saved)`));
      } else if (!posesEqual(curSnap, base)) {
        curV.poses = clonePoses(base); curV.base = clonePoses(base);
        const lbl = varLabel(vars.length, pfx);
        vars.push({ label: lbl, poses: clonePoses(curSnap), base: clonePoses(curSnap) });
        setIdx(vars.length - 1);
        toast(L(`Düzen ${lbl} eklendi`, `Layout ${lbl} added`));
      } else {
        const lbl = varLabel(vars.length, pfx);
        vars.push({ label: lbl, poses: clonePoses(curSnap), base: clonePoses(curSnap), draft: true });
        setIdx(vars.length - 1);
        toast(L(`Düzen ${lbl} eklendi – yeni konum/boyutu ayarlayın (otomatik kaydedilir)`, `Layout ${lbl} added – adjust position/size (auto-saved)`));
      }
    } else {
      const lbl = varLabel(0, pfx);
      vars.push({ label: lbl, poses: clonePoses(curSnap), base: clonePoses(curSnap) });
      setIdx(0);
    }
  } else if (a === 'varGo' && targetIdx != null) {
    if (isRoom) switchRoomVarTo(c.o, targetIdx); else switchGroupVarTo(c.rec, targetIdx);
    return;
  } else if (a === 'varNext') {
    if (isRoom) cycleRoomVars(c.o); else cycleGroupVars(c.rec.id);
    return;
  } else if (a === 'varDel') {
    if (!vars.length) return;
    const i = clamp(idx(), 0, vars.length - 1);
    vars.splice(i, 1);
    vars.forEach((v, k) => v.label = varLabel(k, pfx));
    if (!vars.length) { if (isRoom) { delete c.o.vIdx; delete c.o.vars; } else { delete c.rec.idx; c.rec.vars = []; } }
    else {
      const ni = clamp(i, 0, vars.length - 1); setIdx(ni);
      _switchingVar = true;
      try { applyVarPoses(vars[ni].poses); } finally { _switchingVar = false; }
    }
  }
  _switchingVar = true;
  try { if (!isRoom) grpMirror(a, c.rec, idx0); commit(); } finally { _switchingVar = false; }
  refresh(); renderProps();
  if (ui.view3d && T3) schedBuild3D();
}
function grpEditHtml(c) {
  if (!c || c.type !== 'group') return '';
  const on = ui.grpEdit && ui.grpEdit.id === c.rec.id && ui.grpEdit.fl === F().id;
  return on
    ? `<div class="row"><button class="btn sm primary" data-act="grpEdit">✓ ${L('Düzenlemeyi bitir', 'Done editing')}</button></div><p class="muted" style="margin:0 0 6px">✏️ ${L('Üyeye tıklayın: tek başına seçilir, taşınır, boyutlanır (aktif düzene kaydedilir). Yeni çizdiğiniz duvar ve nesneler bu gruba katılır. Düzen değiştirmek için aşağıdaki düğmeleri kullanın.', 'Click a member to select, move or resize it on its own (saved to the active layout). New walls and objects you draw join this group. Switch layouts with the buttons below.')}</p>`
    : `<div class="row"><button class="btn sm" data-act="grpEdit" title="${L('Gruba duvar/nesne ekleyin veya üyeleri düzen başına tek tek konumlayın', 'Add walls/objects to the group, or place members one by one per layout')}">✏️ ${L('Üyeleri düzenle', 'Edit members')}</button></div>`;
}
function variantUIHtml() { return variantBodyHtml() + grpLinkHtml(); } // + başka kattaki gruba bağlama (#86)
function variantBodyHtml() {
  const c = varContainer(); if (!c) return '';
  if (c.type === 'merge') return `<div class="row"><button class="btn sm primary" data-act="grpJoin">🔗 ${L('Tek ayarlanabilir grupta birleştir', 'Merge into one adjustable group')}</button></div><p class="muted" style="margin:0 0 6px">${L('Seçili gruplar ve düzenli odalar tek grup olur; kayıtlı düzenler korunur ve bir tıklama hepsini birlikte değiştirir.', 'The selected groups and rooms with layouts become one group; saved layouts are kept and one click switches them all together.')}</p>`;
  if (c.type === 'join') return `<div class="row"><button class="btn sm primary" data-act="grpJoin">➕ ${L('Gruba ekle', 'Add to group')} (${c.os.length})</button></div><p class="muted" style="margin:0 0 6px">${L('Seçili nesneler mevcut gruba katılır; kayıtlı düzenler korunur.', 'The selected objects join the existing group; saved layouts are kept.')}</p>`;
  if (c.type === 'group' && !(c.rec.vars || []).length) return grpEditHtml(c) + `<div class="row"><button class="btn sm primary" data-act="varInit">🔄 ${L('Ayarlanabilir Yap', 'Make Adjustable')}</button></div><p class="muted" style="margin:0 0 6px">${L('Mevcut düzeni 1a olarak kaydeder; sonraki düzenleri ➕ ile ekleyin, kanvasta tıklayarak geçin.', 'Saves the current layout as 1a; add more with ➕, cycle by clicking on canvas.')}</p>`;
  const vars = c.type === 'room' ? (c.o.vars || []) : c.type === 'group' ? (c.rec.vars || []) : [];
  if (!vars.length) return `<div class="row"><button class="btn sm primary" data-act="varInit">🔄 ${L('Ayarlanabilir Yap', 'Make Adjustable')}</button></div><p class="muted" style="margin:0 0 6px">${L('Mevcut düzeni 1a olarak kaydeder; sonraki düzenleri ➕ ile ekleyin, kanvasta tıklayarak geçin.', 'Saves the current layout as 1a; add more with ➕, cycle by clicking on canvas.')}</p>`;
  const idx = clamp(c.type === 'room' ? (c.o.vIdx ?? 0) : (c.rec.idx ?? 0), 0, vars.length - 1);
  const cur = vars[idx];
  const chips = vars.map((v, i) => `<button class="btn sm ${i === idx ? 'primary' : ''}" data-act="varGo" data-idx="${i}" title="${L('Bu düzene geç', 'Switch to this layout')}">${i === idx ? '● ' : '○ '}${esc(v.label)}</button>`).join('');
  return grpEditHtml(c) + `<p style="margin:8px 0 4px"><b>🔄 ${L('Düzenler', 'Layouts')}</b> <span class="muted">— ${esc(cur.label)} (${idx + 1}/${vars.length})</span></p>
  <div class="row" style="flex-wrap:wrap;gap:4px;margin-bottom:6px">${chips}</div>
  <div class="row"><button class="btn sm" data-act="varSave" title="${L('Mevcut konumu/boyutu bu düzene kaydet', 'Save current position/size to this layout')}">💾 ${L('Kaydet', 'Save')}</button><button class="btn sm primary" data-act="varNew">➕ ${L('Yeni', 'New')}</button>${vars.length >= 2 ? `<button class="btn sm" data-act="varNext" title="${L('Sıradaki düzene geç', 'Cycle to next layout')}">↻</button>` : ''}<button class="btn sm" data-act="varDel" style="color:var(--danger)" title="${L('Bu düzeni sil', 'Delete this layout')}">🗑</button></div>
  <p class="muted" style="margin:4px 0 6px">${L('Aktif düzendeki konum ve boyut değişiklikleri otomatik kaydedilir. Tuvalde "👆 Tıkla" göstergesine tıklayarak düzenler arasında geçin.', 'Position & size changes in the active layout are auto-saved. Click the "👆 Click me" badge on canvas to cycle layouts.')}</p>`;
}
function copySel() {
  const f = F(), seen = new Set(), clip = [];
  const add = (kind, o) => {
    if (!o || seen.has(o.id)) return;
    seen.add(o.id);
    const c = JSON.parse(JSON.stringify(o));
    delete c.lock;
    clip.push({ kind, o: c });
  };
  const os = selObjs();
  for (const { kind, o } of os) add(kind, o);
  const wIds = new Set(os.filter(x => x.kind === 'wall').map(x => x.o.id));
  if (wIds.size && f && f.ops) for (const op of f.ops) if (!op.hidden && wIds.has(op.wall)) add('op', op);
  ui.clip = clip;
  ui.clipFloor = f ? f.id : null;
  ui.clipPasted = {};
  pasteN = 0;
  if (ui.clip.length) toast(ui.clip.length + L(' nesne kopyalandı · başka bir sekmede de yapıştırılabilir', ' object(s) copied · can be pasted in another tab too'));
  syncTouchBar();
}
function clipCenter(items) {
  const bb = selectionBounds((items || []).filter(x => x.kind !== 'op'));
  return bb ? { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 } : null;
}
function paste(fromSel, at = null) {
  if (fromSel) copySel();
  const items = ui.clip; if (!items || !items.length) return;
  const f = F();
  const isPlace = at === 'place';
  const isPt = !!(at && typeof at === 'object' && isFinite(at.x) && isFinite(at.y));
  let dx = 0, dy = 0;
  if (isPlace) {
    dx = dy = 0;
    if (f && f.id) (ui.clipPasted = ui.clipPasted || {})[f.id] = Math.max(1, (ui.clipPasted[f.id] || 0));
  } else if (at == null) {
    if (f && f.id && ui.clipFloor && ui.clipFloor !== f.id) {
      const n = (ui.clipPasted && ui.clipPasted[f.id]) || 0;
      (ui.clipPasted = ui.clipPasted || {})[f.id] = n + 1;
      dx = dy = 40 * n;
    } else {
      pasteN++;
      dx = dy = 40 * pasteN;
    }
  } else if (isPt) { const c = clipCenter(items); if (c) { dx = Math.round((at.x - c.x) * 100) / 100; dy = Math.round((at.y - c.y) * 100) / 100; } }
  else { dx = dy = at; }
  const idm = {}, gmap = {}, ids = [];
  const mv = p => ({ x: p.x + dx, y: p.y + dy });
  if (items.some(i => i.o.mdl)) modelsAdopt(items.map(i => i.o)); // başka sekmeden gelen eşyanın 3B modeli de gelsin
  for (const { kind, o } of items) {
    if (kind === 'op') continue;
    const n = JSON.parse(JSON.stringify(o)); idm[n.id] = uid(); n.id = idm[n.id]; ids.push(n.id);
    if (n.grp) n.grp = gmap[n.grp] || (gmap[n.grp] = uid()); // yapıştırılan kopya yeni grubuna girer
    if (kind === 'wall') { n.a = mv(n.a); n.b = mv(n.b); if (n.bel) { n.bel.a = mv(n.bel.a); n.bel.b = mv(n.bel.b); } f.walls.push(n); }
    else if (kind === 'dim') { n.a = mv(n.a); n.b = mv(n.b); f.dims.push(n); }
    else if (kind === 'section') { n.a = mv(n.a); n.b = mv(n.b); n.name = nextSectionName(); (f.sections = f.sections || []).push(n); }
    else if (kind === 'axis') { n.a = mv(n.a); n.b = mv(n.b); n.name = nextAxisName(n.a, n.b, f); (f.axes = f.axes || []).push(n); }
    else if (kind === 'room') { n.pts = n.pts.map(mv); xfHp(n, n, mv); delete n.vars; delete n.vIdx; f.rooms.push(n); }
    else if (kind === 'sketch') { n.pts = n.pts.map(mv); f.sketches.push(n); }
    else if (kind === 'draft') { n.pts = n.pts.map(mv); (f.drafts = f.drafts || []).push(n); }
    else if (kind === 'slab' || kind === 'void') { n.pts = n.pts.map(mv); xfHp(n, n, mv); f[kind === 'slab' ? 'slabs' : 'voids'].push(n); }
    else if (kind === 'zone') { n.pts = n.pts.map(mv); if (Array.isArray(n.sb)) n.sb = n.sb.slice(); (f.zones = f.zones || []).push(n); } // arsa / dış zemin (#150)
    else if (kind === 'furn') { n.x += dx; n.y += dy; f.furn.push(n); }
    else if (kind === 'text') { n.x += dx; n.y += dy; f.texts.push(n); }
  }
  for (const { kind, o } of items) if (kind === 'op' && idm[o.wall]) { const n = JSON.parse(JSON.stringify(o)); n.id = uid(); n.wall = idm[o.wall]; f.ops.push(n); ids.push(n.id); }
  sel = ids; if (typeof at === 'number') return; // yerinde kopya (aynalama): çağıran commit eder
  commit(); refresh();
  if (ui.view3d && T3) schedBuild3D();
}

/* ---------- Dokunmatik eylem çubuğu ----------
   Telefon / tablette klavye yok: Ctrl+C / V / D / Z ve Del yerine tuvalin altında küçük bir düğme çubuğu.
   Yalnızca dokunmatik (pointer: coarse) ya da dar ekranda görünür (style.css). ui.clip sekmeler arasında
   ortak olduğundan, bir sekmede kopyalanan nesne (ör. yapay zekânın çizdiği) başka sekmeye yapıştırılabilir. */
function touchAct(a) {
  if (a === 'undo') return undo();
  if (a === 'redo') return redo();
  if (runObjAction(a === 'all' ? 'selall' : a)) return;
  if (a === 'none') { sel = []; refresh(); if (ui.view3d && T3) refreshSel3D(); return; }
  if (a === 'multi') { ui.multiSel = !ui.multiSel; toast(ui.multiSel ? L('Çoklu seçim açık: dokunduğun her nesne eklenir / çıkarılır', 'Multi-select on: each tap adds or removes an object') : L('Çoklu seçim kapalı', 'Multi-select off')); return syncTouchBar(); }
  if (a === 'len') return openLenBox();
  if (a === 'prot') return placeRotate();
  if (a === 'pside') return placeSide();
  if (a === 'finish') return finishPoly();
  if (a === 'esc') { if (ui.view3d && tool === 'place') { setTool('select'); return; } return escTool(); }
}
function allPickableIds() { const f = F(), ids = []; for (const a in KINDS) (f[a] || []).forEach(o => { if (pickable(o.id)) ids.push(o.id); }); return ids; } // = Ctrl+A
/* Dokunmatik arayüz: ekran genişliği iyi bir gösterge değil (tabletler geniş, dar masaüstü penceresi klavyeli).
   Başlangıç cihazın bildirdiği birincil girdiden (hover yok / kaba işaretçi), sonra son kullanılan girdiden gelir:
   parmak ya da kalem dokununca çubuk açılır, fare kullanılınca (klavye + iz paneli bağlı tablet, dokunmatik dizüstü) kapanır. */
let touchUI = null;
function setTouchUI(on) { if (touchUI === on || !document.body) return; touchUI = on; document.body.classList.toggle('touch-ui', on); }
try { setTouchUI(matchMedia('(hover: none)').matches || matchMedia('(pointer: coarse)').matches); } catch (e) { setTouchUI(false); }
window.addEventListener('pointerdown', e => setTouchUI(e.pointerType === 'touch' || e.pointerType === 'pen'), true);
/* Dokunmatik uzunluk kutusu: parmakla imleç gezdirilemediği için yazılan uzunluk önceden yön alamaz.
   Bunun yerine kabaca çizilen son duvarın (ya da seçili tek duvarın) uzunluğu kesinleştirilir: yön korunur,
   bitişik uçlar applyWallLength() ile gelir ve zincir yeni uçtan devam eder. Sayı klavyesi açılır (inputmode). */
function chainWall() { // duvar aracında zincirin son parçası: serbest ucu çizimin devam ettiği nokta
  if (tool !== 'wall' || !ui.draw) return null;
  const ws = F().walls; for (let i = ws.length - 1; i >= 0; i--) if (dist(ws[i].b, ui.draw.start) < 0.5) return ws[i];
  return null;
}
function oneWall() { const fd = sel.length === 1 ? find(sel[0]) : null; return fd && fd.kind === 'wall' ? fd.o : null; }
function closeLenBox() { const b = document.getElementById('lenBox'); if (b) b.remove(); }
function openLenBox() {
  closeLenBox();
  const cw = chainWall(), w = cw || oneWall();
  if (!w) { toast(L('Önce bir duvar çiz ya da seç', 'Draw or select a wall first')); return; }
  const box = document.createElement('div'); box.id = 'lenBox';
  box.innerHTML = `<span>${L('Uzunluk', 'Length')}</span><input type="number" inputmode="decimal" min="1" step="1" value="${Math.round(wLen(w) * 10) / 10}"><span class="muted">cm</span><button class="btn primary" type="button" data-lb="ok">✓</button><button class="btn" type="button" data-lb="x">✕</button>`;
  document.body.appendChild(box);
  const inp = box.querySelector('input');
  const apply = () => {
    const v = parseFloat(String(inp.value).replace(',', '.')); closeLenBox();
    if (!applyWallLength(w, v)) return;
    if (cw && ui.draw) ui.draw = { start: { x: w.b.x, y: w.b.y } }; // zincir yeni uçtan sürer
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  };
  box.addEventListener('pointerdown', e => e.stopPropagation());
  box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') apply(); else if (e.key === 'Escape') closeLenBox(); });
  box.addEventListener('click', e => { const t = e.target.closest('[data-lb]'); if (t) t.dataset.lb === 'ok' ? apply() : closeLenBox(); });
  inp.focus(); inp.select();
}
window.addEventListener('pointerdown', e => { const b = document.getElementById('lenBox'); if (b && !b.contains(e.target)) closeLenBox(); });
function libHidden() { const l = document.getElementById('lib'); return !!l && !document.body.classList.contains('lib-open') && getComputedStyle(l).display === 'none'; }
/* Dar ekran / dokunmatik tablet çekmeceleri: kütüphane (soldan) ve özellikler (sağdan). Aynı anda biri açık;
   arkadaki karartmaya dokunmak kapatır. */
function toggleDrawer(name, on) {
  const b = document.body, c = name + '-open'; on = on == null ? !b.classList.contains(c) : on;
  b.classList.remove('lib-open', 'props-open'); if (on) b.classList.add(c);
  let bg = document.getElementById('drawerBg');
  if (!bg) { bg = document.createElement('div'); bg.id = 'drawerBg'; bg.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); toggleDrawer(name, false); }); document.body.appendChild(bg); }
}
/* Uzun basma (dokunmatik, seçim aracı): sağ tık menüsü — buradaki nesneler, katman sırası, aynala, kopyala / yapıştır. */
let lpress = null, lpressAt = 0;
function lpressClear() { if (lpress) { clearTimeout(lpress.t); lpress = null; } }
cv.addEventListener('pointerdown', e => {
  lpressClear();
  if (e.pointerType !== 'touch' || ui.view3d || tool !== 'select' || touchPts.size > 1) return;
  const x = e.clientX, y = e.clientY;
  lpress = { x, y, t: setTimeout(() => {
    lpress = null; if (touchPts.size !== 1) return;
    cancelTouchSingle(); render(); lpressAt = performance.now();
    const pe = { clientX: x, clientY: y }; rightPickSel(pe); openCtxMenu(pe);
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) {}
  }, 550) };
});
cv.addEventListener('pointermove', e => { if (lpress && Math.hypot(e.clientX - lpress.x, e.clientY - lpress.y) > 10) lpressClear(); });
['pointerup', 'pointercancel'].forEach(t => cv.addEventListener(t, lpressClear));
function syncTouchBar() {
  const st = document.getElementById('stage'); if (!st) return;
  const fc = document.querySelector('footer .footer-controls');
  if (fc && !document.getElementById('bFootOpts')) { // telefonda alt çubuk ayarları ⚙ arkasında (style.css)
    const fb = document.createElement('button'); fb.id = 'bFootOpts'; fb.className = 'btn'; fb.type = 'button'; fb.textContent = '⚙';
    fb.onclick = () => { document.body.classList.toggle('foot-open'); fb.classList.toggle('on', document.body.classList.contains('foot-open')); };
    fc.parentNode.insertBefore(fb, fc);
  }
  const fo = document.getElementById('bFootOpts'); if (fo) fo.title = L('Izgara, yakalama ve görünüm ayarları', 'Grid, snap and view settings');
  if (!document.getElementById('bLib')) { // kütüphane gizliyken (dar ekran / dokunmatik tablet) çekmeceyi açan düğme
    const lb = document.createElement('button'); lb.id = 'bLib'; lb.className = 'btn'; lb.type = 'button'; lb.textContent = '📚';
    lb.onclick = () => toggleDrawer('lib'); st.appendChild(lb);
  }
  document.getElementById('bLib').title = L('Kütüphane: kapı, pencere, mobilya', 'Library: doors, windows, furniture');
  let b = document.getElementById('touchBar');
  if (!b) {
    b = document.createElement('div'); b.id = 'touchBar';
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('click', e => { const t = e.target.closest('[data-tb]'); if (t && !t.disabled) touchAct(t.dataset.tb); });
    st.appendChild(b);
  }
  const has = sel.length > 0, clip = !!(ui.clip && ui.clip.length);
  const bt0 = (a, icon, tr, en, on = true) => `<button class="btn" type="button" data-tb="${a}" title="${L(tr, en)}" ${on ? '' : 'disabled'}><span>${icon}</span><small>${L(tr, en)}</small></button>`;
  const undoBtns = bt0('undo', '↶', 'Geri al', 'Undo', hi > 0) + bt0('redo', '↷', 'Yinele', 'Redo', hi < hist.length - 1);
  if (tool === 'place' && placing) { // yerleştirirken: R / S / Esc yerine
    const op = placing.type === 'op';
    b.innerHTML = undoBtns + bt0('prot', op ? '⇋' : '⟳', op ? 'Menteşe' : 'Döndür', op ? 'Hinge' : 'Rotate') + (op ? bt0('pside', '⇅', 'Açılış', 'Swing') : '') + bt0('esc', '✓', 'Bitti', 'Done');
    return;
  }
  if (tool !== 'select' && tool !== 'pan') { // çizim araçları: Enter / Esc yerine
    b.innerHTML = undoBtns + (tool === 'wall' ? bt0('len', '📏', 'Uzunluk', 'Length', !!chainWall()) : '') + (POLY_TOOLS.has(tool) ? bt0('finish', '⏎', 'Kapat', 'Finish') : '') + bt0('esc', '✓', 'Bitti', 'Done');
    return;
  }
  const bt = (a, icon, tr, en, on = true) => `<button class="btn" type="button" data-tb="${a}" title="${L(tr, en)}" ${on ? '' : 'disabled'}><span>${icon}</span><small>${L(tr, en)}</small></button>`;
  const btAct = (id, on = true, trOv, enOv) => {
    const a = OBJ_ACTION_MAP[id], lbl = a && Array.isArray(a.label) ? a.label : [trOv || id, enOv || id];
    return bt(a && a.touchId ? a.touchId : (a && a.act) || id, (a && typeof a.icon === 'string' && a.icon) || '', trOv || lbl[0], enOv || lbl[1], on);
  };
  b.innerHTML = bt('undo', '↶', 'Geri al', 'Undo', hi > 0) + bt('redo', '↷', 'Yinele', 'Redo', hi < hist.length - 1)
    + (has ? btAct('copy') : btAct('selall', true, 'Tümü', 'Select all'))
    + btAct('paste', clip)
    + (oneWall() ? bt('len', '📏', 'Uzunluk', 'Length') : '')
    + (has ? btAct('dup') + btAct('del') : '')
    + bt('multi', ui.multiSel ? '☑' : '☐', 'Çoklu', 'Multi').replace('class="btn"', ui.multiSel ? 'class="btn on"' : 'class="btn"')
    + (has ? bt('none', '✕', 'Bırak', 'Deselect') : '');
}

/* Esc (2B) ve yerleştirirken R / S: klavye ve dokunmatik eylem çubuğu aynı yolu kullanır */
function escTool() {
  if (ui.txPick) { ui.txPick = null; return; } // doku kenarı seçimi iptal (#249)
  if (ui.hpAdd) { ui.hpAdd = null; renderProps(); return; } // eğim noktası ekleme biter
  if (tool === 'attach') { ui.attRef = null; setTool('select'); return; } // yüzeye bağla (#96): Esc bitirir
  if (ui.draw || ui.polyPts || ui.dimStart || ui.calib || ui.pen || ui.mAxis || ui.secStart || ui.dr) { ui.dr = null; ui.draw = null; ui.polyPts = null; ui.dimStart = null; ui.calib = null; ui.pen = null; ui.mAxis = null; ui.secStart = null; ui.typed = ''; render(); }
  else if (tool !== 'select') setTool('select'); else if (ui.grpEdit) { stopGrpEdit(); refresh(); } else { sel = []; refresh(); }
}
function placeRotate() { if (!placing) return; if (placing.type === 'furn') placing.rot = ((placing.rot || 0) + 90) % 360; else placing.flip = placing.flip ? 0 : 1; updateGhost(); drawPreview(); place3DSync(); }
const placingStair = () => !!(placing && placing.type === 'furn' && placing.def.k === 'stairs');
// S: kapıda açılma yönü; merdivende hizalanınca genişlik (boşluğa eşit / serbest)
function placeSide() {
  if (placingStair()) { setStairWidthMode(stairWidthMode() === 'fit' ? 'free' : 'fit'); toast(stairWidthMode() === 'fit' ? L('↔ Merdiven genişliği: boşluğa / kapıya eşit', '↔ Stair width: fit to the space / door') : L('↔ Merdiven genişliği: serbest', '↔ Stair width: free')); updateGhost(); drawPreview(); place3DSync(); return; }
  if (!placing || placing.type !== 'op') return; placing.side = -(placing.side || 1); updateGhost(); drawPreview(); place3DSync(); }

/* ---------- Klavye ---------- */
const keys3D = new Set();
window.addEventListener('blur', () => keys3D.clear());
/* ---------- Komut satırı (issue #43) ----------
   ":" (iki nokta) açılır; araçları ve mevcut eylemleri Türkçe ya da İngilizce adıyla bulup çalıştırır.
   Liste yalnızca var olan eylemlerden oluşur ve her satırda kısayol tuşu görünür. Arama büyük/küçük harf
   ve aksan duyarsızdır (ı/İ/I → i, ş → s …). in3d: 3B görünümdeyken olduğu yerde çalışır; diğerleri önce
   2B'ye döner (araçlar setTool() ile zaten döner). Komut satırı bir girdi kutusu olduğundan, rakamla duvar
   uzunluğu ve tek tuş kısayolları hiç etkilenmez. */
const foldText = s => String(s || '').replace(/[İIı]/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function cmdList() {
  const act = (id, icon, tr, en, key, run, in3d = false, alias = '') => ({ id, icon, tr, en, key, run, in3d, alias });
  const tools = TOOLS.filter(Boolean).map(([id, icon, tr, key, en]) => act('tool:' + id, icon, tr, en, key, () => setTool(id), !FP3D_2D_ONLY.has(id), (HINTS_EN[id] || '').split(':')[0]));
  const shared = OBJ_ACTIONS.filter(a => a.cmd).map(a => {
    const lbl = Array.isArray(a.label) ? a.label : [a.cmd.tr, a.cmd.en];
    return act(a.cmd.id || a.id, a.cmd.icon || (typeof a.icon === 'string' ? a.icon : ''), a.cmd.tr || lbl[0], a.cmd.en || lbl[1], a.cmd.key != null ? a.cmd.key : (a.key || ''), () => runObjAction(a.id), !!a.cmd.in3d, a.cmd.alias || '');
  });
  return tools.concat(shared, [
    act('undo', '↶', 'Geri al', 'Undo', 'Ctrl+Z', undo, true),
    act('redo', '↷', 'Yinele', 'Redo', 'Ctrl+Y', redo, true),
    act('history', '🕘', 'Değişiklik geçmişi', 'Changes history', '', () => setTimeout(() => histMenuOpen(true), 0), true, 'history undo list geçmiş geri al liste adım step'),
    act('2d', '▭', '2B katı görünüm', '2D solid view', '', () => { ui.outline = false; show3D(false); syncViewSwitch(); render(); }, true, 'plan'),
    act('outline', '⌗', '2B çizgisel / CAD görünümü', '2D outline / CAD view', 'J', () => setOutline(!ui.outline), true, 'cad wireframe çizgi outline'),
    act('3d', '🧊', '3B görünüm', '3D view', '', () => enter3DBusy(), true, 'model'),
    act('roof', '🏠', 'Çatı ekle', 'Add a roof', '', () => startPlace('furn', BYID.roof), true, 'roof çatı gable hip shed flat beşik kırma tek eğim düz'),
    act('light', '💡', 'Tavan lambası ekle', 'Add a ceiling light', '', () => startPlace('furn', BYID.lampCeil), true, 'light lamp lighting ışık lamba aydınlatma armatür avize spot'),
    act('night', '🌙', 'Gece / gündüz (3B)', 'Night / day (3D)', '', () => with3D(() => { setNight3D(!isNight3D()); }), true, 'night day gece gündüz ay moon dark karanlık'),
    act('daylights', '💡', 'Gündüz ışıkları aç / kapat (3B)', 'Daytime lights on / off (3D)', '', () => with3D(() => { setDayLights(!ui.dayLights); }), true, 'day lights daytime gunduz isik lamba'),
    act('autoroom', '💡', 'Gece otomatik oda ışıkları aç / kapat', 'Automatic room lights at night on / off', '', () => { ui.autoRoomLight = ui.autoRoomLight === false; try { localStorage.setItem('fp_autoroom', ui.autoRoomLight ? '1' : '0'); } catch (_) { } assignFixLights && T3 && T3.fix && assignFixLights(); req3D(); toast(ui.autoRoomLight ? L('Otomatik oda ışıkları açık', 'Automatic room lights on') : L('Otomatik oda ışıkları kapalı', 'Automatic room lights off')); }, true, 'auto room light night otomatik oda ışık gece'),
    act('lightsall', '💡', 'Bu kattaki ışıkları aç / kapat', 'Turn the lights on this floor on / off', '', () => toggleFloorLights(), true, 'lights on off ışıklar aç kapat'),
    act('iso', '◇', 'İzometrik görünüş (3B)', 'Isometric view (3D)', '', () => with3D(() => { set3DCam('iso'); }), true, 'axonometric aksonometrik isometric parallel paralel'),
    act('proj', '▱', 'Perspektif / paralel izdüşüm (3B)', 'Perspective / parallel projection (3D)', '', () => with3D(() => { if (T3) setProjection(!(T3.ortho || T3.orthoAfterWalk)); }), true, 'orthographic ortografik perspective camera kamera'),
    act('save', '💾', 'Kaydet', 'Save project', 'Ctrl+S', saveBrowser, true),
    act('sync', '☁', 'Eşitle ve paylaş (Google Drive)', 'Sync & share (Google Drive)', '', () => syncModal(), true, 'drive google cloud bulut senkron sync eşitle'),
    act('share', '📲', 'Başka cihaza gönder (link / QR)', 'Send to another device (link / QR)', '', () => { syncModal(); shareShow('link'); }, true, 'share link qr telefon phone tablet paylaş gönder'),
    act('print', '🖨', 'Yazdır / çıktı', 'Print / plot', '', exportPrint, true, 'pdf paper kağıt'),
    act('png', '🖼', 'PNG dışa aktar', 'Export PNG', '', () => $('#bPng').click(), true, 'image görsel render'),
    act('svg', '⬇', 'SVG dışa aktar', 'Export SVG', '', () => $('#bSvg').click(), false),
    act('json', '⬇', 'JSON indir', 'Download JSON', '', () => downloadJson(P), true, 'export backup yedek'),
    act('qty', '📋', 'Metraj ve alışveriş listesi (CSV)', 'Quantities & shopping list (CSV)', '', () => qtyModal(), true, 'quantities schedule bill materials cost price csv excel metraj keşif maliyet fiyat liste'),
    act('dxf', '⬇', 'DXF olarak dışa aktar (etkin kat)', 'Export DXF (active floor)', '', () => downloadDxf(), true, 'dxf autocad cad bricscad librecad draftsight export dışa aktar'),
    act('dxfall', '⬇', 'DXF olarak dışa aktar (tüm katlar)', 'Export DXF (all floors)', '', () => downloadDxf(true), true, 'dxf autocad cad all floors tüm katlar export dışa aktar'),
    act('dxfm', '⬇', 'DXF olarak dışa aktar (metre)', 'Export DXF (metres)', '', () => downloadDxf(false, 'm'), true, 'dxf autocad cad metre metres meters m units birim'),
    act('dxfmm', '⬇', 'DXF olarak dışa aktar (milimetre)', 'Export DXF (millimetres)', '', () => downloadDxf(false, 'mm'), true, 'dxf autocad cad milimetre millimetres millimeters mm units birim'),
    act('glb', '⬇', '3B modeli GLB olarak indir', 'Download the 3D model (GLB)', '', () => glbDownload(), true, 'glb gltf 3d model blender unity export dışa aktar sketchfab windows 3d'),
    act('ifc', '⬇', 'IFC olarak dışa aktar', 'Export IFC', '', () => exportBim('ifc'), true, 'ifc ifc4 bim revit archicad export dışa aktar'),
    act('revit', '⬇', 'Revit için dışa aktar', 'Export for Revit', '', () => exportBim('revit'), true, 'revit bim pyrevit autodesk export dışa aktar family aile'),
    act('bimhelp', 'ℹ', 'IFC mi Revit mi? (dışa aktarma bilgisi)', 'IFC or Revit? (export info)', '', () => exportBim('ifc', true), true, 'ifc revit bim hangisi which format bilgi info help yardım'),
    act('open', '📂', 'Dosya aç (JSON / IFC / DXF / GLB)', 'Open file (JSON / IFC / DXF / GLB)', '', () => $('#fileOpen').click(), true, 'import ifc revit archicad bim dxf dwg autocad cad içe aktar'),
    act('ai', '🤖', 'Yapay zekâ ile plan (fotoğraf / ajan)', 'Plan with AI (photo / agent)', '', () => aiModal(), true, 'ai yapay zeka chatgpt gemini claude foto photo plan import'),
    act('new', '＋', 'Yeni proje', 'New project', '', templatesModal, true, 'template şablon'),
    act('savetpl', '⭐', 'Bu projeyi şablon olarak kaydet', 'Save this project as a template', '', () => saveAsTemplate(), true, 'template şablon kaydet kendi own reuse'),
    act('check', '✅', 'Plan kontrolü (kapı, giriş, geçiş)', 'Plan check (doors, entrances, passages)', '', () => { planCheckAll(true); openPropsAt('chkH'); }, false, 'check warnings uyarı denetle sorun hata door blocked narrow passage dar geçiş kapı engel'),
    act('north', '🧭', 'Konum ve kuzey oku', 'Location and north arrow', '', () => openSitePanel(), false, 'north kuzey ok arrow compass pusula konum location sun güneş yaz saati daylight saving'),
    act('texture', '🎨', 'Doku oluştur / yükle', 'Create / upload texture', '', () => openTexDialog(), true, 'texture pattern tile parquet brick image ai doku desen karo parke tuğla görsel'),
    act('terrain', '⛰', 'Araziyi düzenle (kot noktaları)', 'Edit terrain (height points)', '', () => { ui.tpSel = null; setTool('terrain'); renderProps(); }, false, 'terrain site contour slope hill topography height arazi eğim kot eşyükselti tepe yamaç topografya'),
    act('furnstudio', '🧩', 'Mobilya stüdyosu: yeni mobilya', 'Furniture studio: new furniture', '', () => fsNew(), false, 'create furniture builder editor parts mobilya oluştur parça'),
    act('autodims', '📐', 'Otomatik ölçülendir (odalar + dış zincirler)', 'Auto-dimension (rooms + outer chains)', '', () => autoDimsRun(), false, 'dimension dimensions ölçü ölçülendirme otomatik auto chain zincir'),
    act('units', '📏', 'Birim: metre ↔ fit-inç', 'Units: metric ↔ feet & inches', '', () => setUnits(isImp() ? 'metric' : 'imperial'), true, 'units imperial metric feet inches ft in birim fit inç metre'),
    act('elev', '📐', 'Görünüşler ve kesitler', 'Elevations & sections', '', () => showElev(true, 'elev:south'), true, 'facade cephe drawing çizim'),
    act('elevmain', '📐', 'Ana tuvalde görünüş / kesit', 'Elevation / section on main canvas', '', () => showElev(!ui.viewElev), true, 'facade cephe elevation section görünüş kesit'),
    act('furnLabel', '🔤', 'Mobilya yazılarını göster / gizle', 'Show / hide furniture labels', '', () => { layersVis.furnLabel = !layersVis.furnLabel; refresh(); }, false, 'etiket label text yazı tefriş'),
    act('furnIcon', '🙂', 'Mobilya simgelerini (emoji) göster / gizle', 'Show / hide furniture icons (emoji)', '', () => { layersVis.furnIcon = !layersVis.furnIcon; refresh(); }, false, 'emoji icon simge ikon tefriş'),
    act('layers', '🗂', 'Katmanlar', 'Layers', '', () => { sel = []; refresh(); const h = [...document.querySelectorAll('#props h4')].find(x => /Çizim katmanları|Drawing layers/.test(x.textContent)); if (h) h.scrollIntoView({ block: 'start' }); }, false, 'layer'),
    act('addlayer', '🗂', 'Katman ekle', 'Add layer', '', () => layerAct('lyradd'), false, 'new layer yeni'),
    act('studio', '🎨', 'Render stüdyosu', 'Render studio', '', () => openRenderStudio(), true, '3d image'),
    act('video', '🎥', '3B gezinti videosu', '3D tour video', '', () => vidModal(), true, 'video film record kayıt mp4 webm tour gezinti tur walkthrough animasyon'),
    act('floors3d', '☰', '3B: katları ayrı ayrı göster / gizle', '3D: show / hide individual floors', '', () => with3D(() => { v3dListToggle(true); }), true, 'kat floor storey gizle hide roof çatı'),
    act('live3d', '🌤', 'Canlı gerçekçi 3B görünüm (aç / kapat)', 'Live realistic 3D view (on / off)', '', () => with3D(() => { setLive3D(!ui.live3d); }), true, 'render sky gökyüzü walk yürü realistic gerçekçi cad'),
    act('cutaway', '✂️', 'Duvar kesiti (3B yörünge görünümü)', 'Cutaway walls (3D orbit view)', '', () => with3D(() => { setCut3D(!ui.cut3d); }), true, 'cutaway kesit gizle hide front wall duvar'),
    act('snap', '🧲', 'Yakalama aç/kapa', 'Toggle snap', 'G', () => $('#cSnap').click(), true, 'osnap'),
    act('theme', '🌓', 'Tema değiştir', 'Toggle theme', '', () => $('#bTheme').click(), true, 'dark light koyu açık'),
    act('lang', '🌐', 'Dil değiştir', 'Switch language', '', () => $('#bLang').click(), true, 'turkish english türkçe ingilizce'),
    act('help', '❓', 'Yardım', 'Help', '', helpModal, true, 'shortcuts kısayollar'),
  ]);
}
// sonuçlar: ad başı > kelime başı > içerir; her sorgu kelimesi bir yerde geçmeli
function cmdFilter(cmds, q) {
  const qs = foldText(q).trim().split(/\s+/).filter(Boolean);
  if (!qs.length) return cmds.slice();
  const out = [];
  cmds.forEach((c, i) => {
    const names = [foldText(c.en), foldText(c.tr)], hay = names.join(' ') + ' ' + foldText(c.alias) + ' ' + foldText(c.key);
    if (!qs.every(t => hay.includes(t))) return;
    const q0 = qs.join(' ');
    const sc = names.some(n => n.startsWith(q0)) ? 0 : names.some(n => (' ' + n).includes(' ' + qs[0])) ? 1 : foldText(c.key) === q0 ? 1 : 2;
    out.push({ c, sc, i });
  });
  return out.sort((a, b) => a.sc - b.sc || a.i - b.i).map(x => x.c);
}
function runCmd(c) {
  closeCmdPalette();
  if (!c) return;
  if (ui.view3d && !c.in3d) show3D(false);
  c.run();
}
function closeCmdPalette() { const el = document.getElementById('cmdPal'); if (el) el.remove(); }
function openCmdPalette() {
  closeCmdPalette();
  const cmds = cmdList(), box = document.createElement('div');
  box.id = 'cmdPal'; box.className = 'cmdpal';
  box.innerHTML = `<input id="cmdIn" type="text" autocomplete="off" spellcheck="false" placeholder="${L('Komut ara… (ör. duvar, aynala, yazdır)', 'Type a command… (e.g. wall, mirror, print)')}"><div class="cmdlist" role="listbox"></div><div class="cmdfoot">${L('↑↓ / Tab: seç • Enter: çalıştır • Esc: kapat', '↑↓ / Tab: move • Enter: run • Esc: close')}</div>`;
  document.body.appendChild(box);
  const inp = box.querySelector('input'), list = box.querySelector('.cmdlist');
  let hits = cmds, cur = 0;
  const paint = () => {
    list.innerHTML = hits.length ? hits.map((c, i) => `<div class="cmditem${i === cur ? ' on' : ''}" data-ci="${i}" role="option"><span class="ci">${c.icon}</span><span class="cn">${esc(L(c.tr, c.en))}<small>${esc(L(c.en, c.tr))}</small></span>${c.key ? `<kbd>${esc(c.key)}</kbd>` : ''}</div>`).join('')
      : `<div class="cmdnone">${L('Eşleşen komut yok', 'No matching command')}</div>`;
    const on = list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  };
  inp.addEventListener('input', () => { hits = cmdFilter(cmds, inp.value); cur = 0; paint(); });
  inp.addEventListener('keydown', ev => {
    ev.stopPropagation(); // tek tuş kısayolları ve 3B yürüyüş tuşları komut yazarken çalışmasın
    const n = hits.length;
    if (ev.key === 'Escape') { ev.preventDefault(); closeCmdPalette(); }
    else if (ev.key === 'Enter') { ev.preventDefault(); runCmd(hits[cur]); }
    else if (ev.key === 'ArrowDown' || (ev.key === 'Tab' && !ev.shiftKey)) { ev.preventDefault(); if (n) { cur = (cur + 1) % n; paint(); } }
    else if (ev.key === 'ArrowUp' || (ev.key === 'Tab' && ev.shiftKey)) { ev.preventDefault(); if (n) { cur = (cur - 1 + n) % n; paint(); } }
  });
  list.addEventListener('mousedown', ev => { const it = ev.target.closest('[data-ci]'); if (it) { ev.preventDefault(); runCmd(hits[+it.dataset.ci]); } });
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) closeCmdPalette(); }, 120));
  paint(); inp.focus();
}
window.addEventListener('keydown', e => {
  const tag = e.target.tagName, typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.target.isContentEditable;
  if (typing) {
    if (e.key === 'Escape') { if (e.target.closest('#modal') && $('#modalbg').style.display === 'flex' && ui.modal !== 'parts') closeModal(); else e.target.blur(); }
    return;
  }
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape' && document.getElementById('ctxMenu')) { closeCtxMenu(); return; }
  if (ui.modal === 'tex' && ui.txStudio) { if (e.key === 'Escape') closeModal(); return; } // stüdyonun üstündeki doku penceresi: tuşlar plana düşmez, Esc stüdyoya döner
  if (ui.modal === 'parts') { fsKey(e); return; } // mobilya stüdyosu açıkken tuşlar stüdyonun: Delete / Ctrl+Z arkadaki plana gitmez
  if (ui.modal === 'arch') { archKey(e); return; } // kesit / görünüş penceresi açıkken tuşlar pencerenin
  if (e.key === 'Escape' && $('#modalbg').style.display === 'flex') { closeModal(); return; }
  // komut satırı (#43): ":" — 2B'de de 3B'de de; açık bir pencere (modal) varken değil
  if (e.key === ':' && !ctrl && !e.altKey && $('#modalbg').style.display !== 'flex') { e.preventDefault(); keys3D.clear(); openCmdPalette(); return; }
  if (ui.viewElev && $('#modalbg').style.display !== 'flex') { archKey(e); return; } // ana tuval görünüşü açıkken tuşlar görünüşün
  // 3B'de çizim aracı (fp3D): Esc aracı / yarım çizimi bitirir ve 3B'de kalınır; Enter ve yazılan ölçü 2B tuş yolundan geçer
  if (ui.view3d) {
    if (e.key === 'Escape' && fp3DOn()) { escTool(); fp3DPreview(); return; } // 3B çizim aracı: Esc aracı / yarım çizimi bitirir, 3B'de kalınır
    if (!ctrl && fp3DOn() && fp3DTypedKey(e, k)) { /* Enter ve yazılan ölçü aşağıdaki 2B tuş yoluna düşer */ } else {
    if (e.key === 'Escape' && tool === 'place') { setTool('select'); return; } // 3B yerleştirmeyi bitir, 3B'de kal
    if (ui.walkPick && (e.key === 'Escape' || e.key === 'Enter')) { e.preventDefault(); if (e.key === 'Enter') startWalkPick(); else stopWalkPick(); return; } // 👁 başlangıç seçimi: Enter = en büyük oda
    if (e.key === 'Escape') {
      if (T3 && T3.walk) { exitWalk(true); return; }
      if (ui.grpEdit) { stopGrpEdit(); refresh(); refreshSel3D(); return; }
      if (sel.length) { sel = []; refresh(); refreshSel3D(); return; }
      return;
    }
    if (tool === 'place' && placing && !ctrl && k === 'r') { // 3B yerleştirme: R = döndür (mobilya) / menteşe yönü (kapı)
      if (placing.type === 'furn') placing.rot = ((placing.rot || 0) + 90) % 360; else placing.flip = placing.flip ? 0 : 1;
      updateGhost(); place3DSync(); return;
    }
    if (tool === 'place' && placingStair() && !ctrl && k === 's') { placeSide(); return; } // 3B: merdiven genişliği (boşluğa eşit / serbest)
    // Editing shortcuts must keep working while the user is looking at the 3D
    // model: undo/redo used to fall through to the early return below, so the
    // most-pressed key in the app silently did nothing in 3D. restore() already
    // schedules a rebuild, so the model follows the undo.
    if (ctrl) {
      if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (k === 'y') { e.preventDefault(); redo(); return; }
      if (k === 's') { e.preventDefault(); saveBrowser(); return; }
      if (k === 'a') {
        e.preventDefault(); sel = allPickableIds();
        refresh(); refreshSel3D(); return;
      }
      if (k === 'g') { e.preventDefault(); e.shiftKey ? ungroupSel() : groupSel(); return; }
      if (k === 'c') { copySel(); return; }
      if (k === 'v') { e.preventDefault(); paste(false, e.shiftKey ? 'place' : null); return; }
      if (k === 'd') { e.preventDefault(); paste(true); return; }
      return;                                   // never feed Ctrl+… to the walk keys
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSel(); return; }
    if (k === 'f' && T3 && T3.walk) { e.preventDefault(); toggleFlashlight(); return; } // el feneri (#122)
    if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { keys3D.add(k); e.preventDefault(); }
    return;
  } }
  if (e.key === ' ') { ui.space = true; e.preventDefault(); return; }
  if (ctrl) {
    if (e.code === 'BracketRight' || e.code === 'BracketLeft') { e.preventDefault(); if (sel.length) reorderSel(e.code === 'BracketRight' ? (e.shiftKey ? 'front' : 'up') : (e.shiftKey ? 'back' : 'down')); return; }
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (k === 'y') { e.preventDefault(); redo(); }
    else if (k === 'c') copySel();
    else if (k === 'v') { e.preventDefault(); paste(false, e.shiftKey ? 'place' : null); }
    else if (k === 'd') { e.preventDefault(); paste(true); }
    else if (k === 'g') { e.preventDefault(); e.shiftKey ? ungroupSel() : groupSel(); }
    else if (k === 'a') { e.preventDefault(); sel = allPickableIds(); refresh(); }
    else if (k === 's') { e.preventDefault(); saveBrowser(); }
    return;
  }
  // sayıyla uzunluk (#36): seçili tek duvar → rakam + Enter; duvar ucu sürüklenirken → rakam yazınca uç o uzaklığa kilitlenir
  const hd = ui.drag && ui.drag.type === 'handle' && (ui.drag.h === 'wa' || ui.drag.h === 'wb') ? ui.drag : null;
  const sw = !hd && tool === 'select' && sel.length === 1 && find(sel[0])?.kind === 'wall' ? find(sel[0]).o : null;
  const lenKey = k0 => /^[0-9.,]$/.test(k0) || (isImp() && /^['" /]$/.test(k0)); // #194: fit-inç işaretleri
  if (hd && (lenKey(e.key) || e.key === 'Backspace')) {
    hd.typed = e.key === 'Backspace' ? (hd.typed || '').slice(0, -1) : (hd.typed || '') + (e.key === ',' ? '.' : e.key);
    if (ui.raw) doHandle(ui.raw, ui.lastE || { shiftKey: false }); render(); e.preventDefault(); return;
  }
  if (sw && (lenKey(e.key) || (ui.lenTyped && (e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Escape')))) {
    e.preventDefault();
    if (e.key === 'Enter') { const v = typedCm(ui.lenTyped); ui.lenTyped = ''; if (applyWallLength(sw, v)) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); } else render(); return; }
    ui.lenTyped = e.key === 'Escape' ? '' : e.key === 'Backspace' ? ui.lenTyped.slice(0, -1) : (ui.lenTyped || '') + (e.key === ',' ? '.' : e.key);
    drawPreview(); return;
  }
  if (ui.lenTyped && !sw) ui.lenTyped = '';
  if (tool === 'wall' && ui.draw) {
    if (lenKey(e.key)) { ui.typed += e.key === ',' ? '.' : e.key; if (ui.lastE) setCursor(ui.lastE); drawPreview(); e.preventDefault(); return; }
    if (e.key === 'Backspace') { ui.typed = ui.typed.slice(0, -1); if (ui.lastE) setCursor(ui.lastE); drawPreview(); e.preventDefault(); return; }
    if (e.key === 'Enter') {
      if (ui.typed && ui.cur && dist(ui.draw.start, ui.cur) > 1) { F().walls.push(toolWall(ui.draw.start, ui.cur)); ui.draw = { start: { x: ui.cur.x, y: ui.cur.y } }; ui.typed = ''; commit(); render(); renderProps(); }
      else { ui.draw = null; ui.typed = ''; render(); }
      return;
    }
  }
  if (tool === 'draft' && ui.dr && ui.dr.pts.length) {
    // ölçü yazma (#83): rakamlar uzunluk / yarıçap, dikdörtgende "300x200"; Enter uygular ya da çoklu çizgiyi bitirir
    const k = e.key.toLowerCase(), sep = draftUi().mode === 'rect' && ui.typed && !ui.typed.includes('x') && (k === 'x' || k === '*');
    if (lenKey(e.key) || sep) { ui.typed += sep ? 'x' : k === ',' ? '.' : e.key; if (ui.lastE) setCursor(ui.lastE); drawPreview(); e.preventDefault(); return; }
    if (e.key === 'Backspace') { ui.typed = ui.typed.slice(0, -1); if (ui.lastE) setCursor(ui.lastE); drawPreview(); e.preventDefault(); return; }
    if (e.key === 'Enter') { if (ui.typed && ui.cur) draftClick(ui.cur); else finishDraft(); return; }
  }
  if (POLY_TOOLS.has(tool) && e.key === 'Enter') { finishPoly(); return; }
  if (e.key === 'Escape') { escTool(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { deleteSel(); return; }
  if (tool === 'place' && placing) {
    if (k === 'r') { placeRotate(); return; }
    if (k === 's' && (placing.type === 'op' || placingStair())) { placeSide(); return; }
  }
  if (e.key === '[' || e.key === ']') {
    const d = e.key === ']' ? 15 : -15, all = selObjs(), os = unlocked(all); let ch = false;
    if (os.length < all.length) lockToast(all.length - os.length);
    if (os.length > 1) ch = rotateSelection(d, os);
    else os.forEach(({ kind, o }) => {
      if (kind === 'furn' || kind === 'text') { o.rot = ((o.rot || 0) + d + 360) % 360; ch = true; }
      else if (kind === 'wall') { setWallDeg(o, wallDeg(o) + d, true); ch = true; }
    });
    if (ch) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
    return;
  }
  if (e.key.startsWith('Arrow') && sel.length) {
    e.preventDefault(); const st = e.shiftKey ? 10 : 1; const dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0, dy = e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0;
    const all = selObjs(), mv = unlocked(all); if (mv.length < all.length) lockToast(all.length - mv.length); if (!mv.length) return;
    mv.forEach(({ kind, o }) => { if (AB_KINDS.has(kind)) { o.a.x += dx; o.a.y += dy; o.b.x += dx; o.b.y += dy; } else if (PTS_KINDS.has(kind)) { o.pts.forEach(p => { p.x += dx; p.y += dy; }); (o.hp || []).forEach(p => { p.x += dx; p.y += dy; }); } else if (kind === 'furn' || kind === 'text' || kind === 'bg') { o.x += dx; o.y += dy; } else if (kind === 'op') o.d += dx + dy; });
    commit(); render(); if (sel.includes('bg')) renderProps(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  const map = { v: 'select', h: 'pan', w: 'wall', q: 'railing', r: 'rect', o: 'room', p: 'poly', s: 'shape', d: 'door', n: 'window', f: 'furn', m: 'dim', t: 'text', e: 'eraser', x: 'trim', c: 'calib', b: 'pen', u: 'draft', k: 'slab', y: 'void', i: 'mirror', l: 'section', z: 'axis', a: 'attach' };
  if (e.shiftKey && (k === 'h' || k === 'v') && sel.length) { flipSel(k); return; } // Shift+H / Shift+V: aynala (#28)
  if (map[k]) { setTool(map[k]); return; }
  if (k === 'g') { $('#cSnap').click(); return; }
  if (k === 'j') { setOutline(!ui.outline); return; }
  if (k === '0') fit(); else if (k === '+' || k === '=') zoomBtn(1.25); else if (k === '-') zoomBtn(0.8);
});
window.addEventListener('keyup', e => { if (e.key === ' ') ui.space = false; keys3D.delete(e.key.toLowerCase()); });
function zoomBtn(f) { if (ui.viewElev) { archZoomBy(f); return; } const s = svgSize(); zoomAt(f, s.w / 2, s.h / 2); }
if ($('#bInspect')) $('#bInspect').onclick = () => toggleDrawer('props'); // dar ekranda özellik çekmecesi (#82)
$('#zIn').onclick = () => zoomBtn(1.25); $('#zOut').onclick = () => zoomBtn(0.8); $('#zFit').onclick = fit;

