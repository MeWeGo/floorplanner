'use strict';

/* ---------- Plan yorumları (💬 iğneler) ----------
   Yorum = f.texts içinde note alanı olan bir yazı nesnesi: { id, x, y, text, size, color, rot, note: { by?, at?, done?, re?: [{ by?, at?, text }] } }.
   Yazı nesnesi olduğu için seçme, taşıma, silme, geri alma, katmanlar, oda ile birlikte taşınma ve canlı odada eşitleme
   (mevcut 'texts' farkı; sunucu değişmeden) hazır gelir. Yalnızca 2B planda görünür: PNG / SVG / PDF / DXF / IFC çıktılarına,
   küçük resimlere, şablonlara ve 3B'ye girmez (textSvg live = false → ''). İğne ekranda sabit boydadır. */
const NOTE_RE_MAX = 50, NOTE_TEXT_MAX = 500, NOTE_COLS = ['#f59e0b', '#2563eb', '#db2777', '#059669', '#7c3aed', '#dc2626', '#0891b2'];
function cleanNote(t) {
  if (!t || t.note === undefined) return;
  const n = t.note; if (!n || typeof n !== 'object') { delete t.note; return; }
  const who = v => (typeof v === 'string' ? v.trim().slice(0, 40) : ''), o = {}, put = (q, s) => { const b = who(s.by); if (b) q.by = b; if (Number.isFinite(+s.at) && +s.at > 0) q.at = Math.round(+s.at); return q; };
  put(o, n); if (n.done) o.done = true;
  const re = (Array.isArray(n.re) ? n.re : []).filter(r => r && typeof r.text === 'string' && r.text.trim()).slice(-NOTE_RE_MAX).map(r => put({ text: r.text.slice(0, NOTE_TEXT_MAX) }, r));
  if (re.length) o.re = re;
  t.note = o; t.text = String(t.text == null ? '' : t.text).slice(0, NOTE_TEXT_MAX);
}
const noteBy = () => (typeof collab !== 'undefined' && collab.name) || '';
const noteCol = by => (by ? NOTE_COLS[1 + [...by].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7) % (NOTE_COLS.length - 1)] : NOTE_COLS[0]);
const noteShort = (s, n = 26) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function noteAgo(at, now = Date.now()) {
  if (!(at > 0)) return '';
  const m = Math.max(0, Math.round((now - at) / 6e4));
  if (m < 1) return L('şimdi', 'now');
  if (m < 60) return L(`${m} dk önce`, `${m} min ago`);
  if (m < 1440) return L(`${Math.floor(m / 60)} sa önce`, `${Math.floor(m / 60)} h ago`);
  return new Date(at).toLocaleDateString(isEN() ? 'en-US' : 'tr-TR');
}
function noteSvg(t) {
  if (!layersVis.notes) return '';
  const C = pal(), n = t.note, k = 1 / (view.z || 1), col = n.done ? '#94a3b8' : noteCol(n.by), cnt = 1 + (n.re || []).length;
  return `<g data-id="${esc(t.id)}" style="cursor:pointer" font-family="Segoe UI,sans-serif"${n.done ? ' opacity=".7"' : ''}><g transform="translate(${t.x} ${t.y}) scale(${k})"><title>${esc((n.by ? n.by + ': ' : '') + t.text)}</title>`
    + `<path d="M0 0L-6 -8H-10A6 6 0 0 1 -16 -14V-26A6 6 0 0 1 -10 -32H10A6 6 0 0 1 16 -26V-14A6 6 0 0 1 10 -8H4Z" fill="${col}" stroke="${C.halo}" stroke-width="2" stroke-linejoin="round" paint-order="stroke"/>`
    + `<text x="0" y="-15.5" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${n.done ? '✓' : cnt > 1 ? cnt : '…'}</text>`
    + `<text x="21" y="-16" font-size="12" fill="${C.text}" stroke="${C.halo}" stroke-width="3" paint-order="stroke">${esc(noteShort(t.text))}</text></g></g>`;
}
function noteAdd(p, f = F()) {
  if (typeof collabReadOnly === 'function' && collabReadOnly()) { collabViewerToast(); return Promise.resolve(null); }
  return askText(L('Yorum', 'Comment'), '', { ok: L('Ekle', 'Add'), msg: L('Bu noktaya bir not bırakın. Canlı odadaki herkes görür; çıktılara girmez.', 'Leave a note at this spot. Everyone in a live room sees it; it is never printed.') }).then(v => {
    v = (v || '').trim(); if (!v || !P.floors.includes(f)) return null;
    const t = { id: uid(), x: Math.round(p.x), y: Math.round(p.y), text: v, size: 24, color: '#1e293b', rot: 0, note: { by: noteBy(), at: Date.now() } };
    cleanNote(t); layersVis.notes = true; f.texts.push(t); commit(); setTool('select'); if (F() === f) sel = [t.id]; refresh(); return t;
  });
}
const notesAll = proj => (proj.floors || []).flatMap((f, i) => (f.texts || []).filter(t => t.note && !t.hidden).map(t => ({ t, f, i })));
// seçili yorumun paneli: yazı, kim / ne zaman, yanıtlar
function notePanelHtml(o) {
  const n = o.note, line = r => `<div class="note-re"><b style="color:${noteCol(r.by)}">${esc(r.by || L('Siz', 'You'))}</b> <span class="muted">${esc(noteAgo(r.at))}</span><div>${esc(r.text)}</div></div>`;
  return `<div class="muted pbasic" style="margin:0 0 6px">${n.by ? esc(n.by) + ' · ' : ''}${esc(noteAgo(n.at))}${n.done ? ' · ✓ ' + L('çözüldü', 'resolved') : ''}</div>`
    + fld(L('Yorum', 'Comment'), 'text', 'text', o.text, { type: 'text' }) + `<div class="pbasic">` + (n.re || []).map(line).join('')
    + `<div class="row"><button class="btn sm primary" data-act="noterep">↩ ${L('Yanıtla', 'Reply')}</button><button class="btn sm" data-act="notedone">${n.done ? '↺ ' + L('Yeniden aç', 'Reopen') : '✓ ' + L('Çözüldü', 'Resolve')}</button></div>`
    + `<p class="muted" style="margin:0 0 6px">${L('Yorumlar yalnızca bu planda görünür; PNG, PDF, DXF ve IFC çıktılarına girmez.', 'Comments show on this plan only; they are left out of PNG, PDF, DXF and IFC files.')}</p></div>`;
}
// proje panelindeki liste (hiç yorum yoksa boş): açık olanlar önce
function notesPanelHtml() {
  const all = notesAll(P); if (!all.length) return '';
  const open = all.filter(x => !x.t.note.done), rows = open.concat(all.filter(x => x.t.note.done));
  return `<h4 data-sk="notes" id="notesH">💬 ${L('Yorumlar', 'Comments')} (${open.length}${open.length < all.length ? ' / ' + all.length : ''})</h4>` + rows.slice(0, 40).map(({ t, f }) =>
    `<button type="button" class="chk-row" data-act="notego" data-id="${esc(t.id)}">${t.note.done ? '✓' : '💬'} <span>${esc(noteShort(t.text, 60))}<small>${esc([t.note.by, P.floors.length > 1 ? f.name : '', noteAgo(t.note.at)].filter(Boolean).join(' · '))}</small></span></button>`).join('');
}
// planı bir noktaya getir (gerekirse kat değiştirir, 3B'den çıkar); ids = seçilecek nesneler
function planGoTo(i, p, ids = []) {
  if (!P.floors[i]) return;
  if (ui.view3d) show3D(false); if (ui.viewElev) showElev(false);
  if (tool !== 'select') setTool('select');
  fi = i; const s = svgSize(); view.z = clamp(Math.max(view.z, 0.8), MIN_ZOOM, 3);
  view.x = s.w / 2 - p.x * view.z; view.y = s.h / 2 - p.y * view.z;
  sel = ids.filter(id => find(id)); refresh();
}
function noteGo(id) { const x = notesAll(P).find(q => q.t.id === id); if (x) { layersVis.notes = true; planGoTo(x.i, x.t, [id]); } }
function noteAct(a, id) {
  if (a === 'notego') { noteGo(id); return; }
  const q = selObjs(), o = q.length === 1 && q[0].o; if (!o || !o.note) return;
  if (typeof collabReadOnly === 'function' && collabReadOnly()) { collabViewerToast(); return; }
  if (a === 'notedone') { if (o.note.done) delete o.note.done; else o.note.done = true; commit(); refresh(); return; }
  if (a === 'noterep') askText(L('Yanıt', 'Reply'), '', { ok: L('Gönder', 'Send'), msg: noteShort(o.text, 120) }).then(v => {
    v = (v || '').trim(); const fd = find(o.id); if (!v || !fd || !fd.o.note) return; // beklerken silinmiş olabilir
    (fd.o.note.re = fd.o.note.re || []).push({ by: noteBy(), at: Date.now(), text: v }); cleanNote(fd.o); commit(); refresh();
  });
}
// canlı oda: başkasından gelen farktaki yeni yorum / yanıt; uygulanmadan önce çağrılır
function noteNews(proj, patch) {
  let hit = null;
  for (const [fid, fp] of Object.entries((patch && patch.floors) || {})) {
    const f = (proj.floors || []).find(x => x.id === fid), up = fp && fp.k && fp.k.texts && fp.k.texts.upsert;
    for (const t of Array.isArray(up) ? up : []) {
      if (!t || !t.note || typeof t.note !== 'object') continue;
      const old = f && (f.texts || []).find(x => x.id === t.id), re = Array.isArray(t.note.re) ? t.note.re : [], had = old && old.note ? (old.note.re || []).length : -1;
      if (had < 0) hit = { id: t.id, by: t.note.by, text: t.text }; else if (re.length > had) { const r = re[re.length - 1] || {}; hit = { id: t.id, by: r.by, text: r.text }; }
    }
  }
  return hit;
}
function noteNewsToast(h) { if (h) toast(`💬 ${h.by || L('Misafir', 'Guest')}: ${noteShort(h.text, 60)}`, { label: L('Göster', 'Show'), fn: () => noteGo(h.id) }); }
