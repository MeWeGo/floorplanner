'use strict';

/* ---------- Canlı kullanıcı sayacı (isteğe bağlı Cloudflare Worker) ---------- */
// presence/worker.mjs dağıtıldıktan sonra alınan adres (ör. 'wss://floorplanner-presence.<alt-alan>.workers.dev/ws' veya 'https://...')
// ?presence=off sekmeyi kapatır; ?presence=ws://... yerel test için uç noktayı geçersiz kılar
const PRESENCE_URL = 'wss://floorplanner-presence.alieferdinc.workers.dev/ws';
// A tab hidden this long (background tab, minimised window, phone screen off) stops counting until it is shown again.
const PRESENCE_IDLE_MS = 5 * 60000;
const pres = { ws: null, count: null, delay: 2000, retry: null, ping: null, closed: false, idle: false, hideT: null };
function presenceEndpoint(base = PRESENCE_URL, loc = location) {
  let q = '';
  try { q = new URLSearchParams(loc.search || '').get('presence') || ''; } catch (e) { }
  q = q.trim();
  if (/^(off|0|false)$/i.test(q)) return '';
  const ql = q.toLowerCase();
  let raw = '';
  if (ql.startsWith('ws://') || ql.startsWith('wss://') || ql.startsWith('http://') || ql.startsWith('https://')) {
    raw = q;
  } else {
    const proto = String(loc.protocol || '').toLowerCase();
    const host = String(loc.hostname || '').toLowerCase();
    if ((proto !== 'http:' && proto !== 'https:') || !host || host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return '';
    raw = String(base || '').trim();
  }
  if (!raw) return '';
  const rl = raw.toLowerCase();
  if (rl.startsWith('https://')) raw = 'wss://' + raw.slice(8);
  else if (rl.startsWith('http://')) raw = 'ws://' + raw.slice(7);
  try {
    const u = new URL(raw);
    if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return '';
    if (!u.pathname || u.pathname === '/') u.pathname = '/ws';
    return u.toString();
  } catch (e) { return ''; }
}
function presenceParseCount(raw) {
  if (typeof raw !== 'string' || raw === 'pong') return null;
  try {
    const d = JSON.parse(raw);
    return d && typeof d.online === 'number' && Number.isFinite(d.online) && d.online >= 0 ? Math.floor(d.online) : null;
  } catch (e) { return null; }
}
function presenceLabel(n) {
  return L(`${n} kişi şu an çevrimiçi`, n === 1 ? '1 person online now' : `${n} people online now`);
}
function presenceRender() {
  const wrap = $('#onlineWrap'), cnt = $('#onlineCnt');
  if (!wrap || !cnt) return;
  if (typeof pres.count !== 'number' || !Number.isFinite(pres.count) || pres.count < 1) {
    wrap.hidden = true;
    cnt.textContent = '';
    wrap.title = '';
    wrap.removeAttribute('aria-label');
    return;
  }
  const label = presenceLabel(pres.count);
  cnt.textContent = String(pres.count);
  wrap.title = label;
  wrap.setAttribute('aria-label', label);
  wrap.hidden = false;
}
function presenceDrop(keepCount) {
  clearTimeout(pres.retry); pres.retry = null;
  clearInterval(pres.ping); pres.ping = null;
  const ws = pres.ws; pres.ws = null;
  if (ws) { try { ws.close(1000); } catch (e) { } }
  if (!keepCount) { pres.count = null; presenceRender(); }
}
function presenceSchedule(url) {
  if (pres.closed) return;
  clearTimeout(pres.retry);
  const wait = Math.round(pres.delay * (1 + Math.random() * 0.25));
  pres.delay = Math.min(60000, pres.delay * 2);
  pres.retry = setTimeout(() => presenceConnect(url), wait);
}
function presenceConnect(url) {
  if (pres.closed || pres.idle || pres.ws || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  clearTimeout(pres.retry); pres.retry = null;
  let ws;
  try { ws = new WebSocket(url); } catch (e) { presenceSchedule(url); return; }
  pres.ws = ws;
  ws.onopen = () => {
    if (pres.ws !== ws) return;
    pres.delay = 2000;
    clearInterval(pres.ping);
    pres.ping = setInterval(() => {
      if (ws.readyState === 1) { try { ws.send('ping'); } catch (e) { } }
    }, 45000);
  };
  ws.onmessage = e => {
    const n = presenceParseCount(e && e.data);
    if (n !== null) { pres.count = n; presenceRender(); }
  };
  ws.onerror = () => {
    try { ws.close(); } catch (e) { }
  };
  ws.onclose = () => {
    if (pres.ws !== ws) return;
    pres.ws = null;
    clearInterval(pres.ping); pres.ping = null;
    pres.count = null; presenceRender();
    if (!pres.closed) presenceSchedule(url);
  };
}
// Anonymous random id per browser (localStorage), so several tabs of one browser count as one person.
// Not linked to any account or plan; without storage the tab simply counts on its own.
function presenceDevId(store) {
  try {
    const ls = store || localStorage;
    let d = ls.getItem('fp_dev') || '';
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(d)) { d = uid() + uid() + uid(); ls.setItem('fp_dev', d); }
    return d;
  } catch (e) { return ''; }
}
function presenceWithDev(url, dev) {
  if (!url || !dev) return url;
  try { const u = new URL(url); u.searchParams.set('d', dev); return u.toString(); } catch (e) { return url; }
}
function presenceBoot() {
  const url = presenceWithDev(presenceEndpoint(), presenceDevId());
  if (!url || typeof WebSocket !== 'function') { presenceRender(); return; }
  window.addEventListener('online', () => {
    if (!pres.closed && !pres.ws) { pres.delay = 2000; presenceConnect(url); }
  });
  window.addEventListener('offline', () => presenceDrop(false));
  // Hidden for PRESENCE_IDLE_MS -> disconnect (nobody is looking); shown again -> reconnect at once.
  const idleSoon = () => {
    clearTimeout(pres.hideT);
    pres.hideT = setTimeout(() => {
      pres.hideT = null;
      if (document.hidden && !pres.closed) { pres.idle = true; presenceDrop(true); }
    }, PRESENCE_IDLE_MS);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { idleSoon(); return; }
    clearTimeout(pres.hideT); pres.hideT = null;
    pres.idle = false;
    if (!pres.closed && !pres.ws && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      pres.delay = 2000;
      presenceConnect(url);
    }
  });
  if (document.hidden) idleSoon();
  window.addEventListener('pagehide', () => {
    pres.closed = true;
    presenceDrop(true);
  });
  presenceConnect(url);
}

/* ---------- Canlı birlikte düzenleme (Cloudflare Durable Object) ---------- */
const COLLAB_MAX_ASSET = 400 * 1024;
const collab = {
  ws: null, url: '', room: '', viewToken: '', editKey: '', role: 'editor', persist: false, isHost: false, connectErrShown: false, peerId: '', color: '#2563eb',
  name: (() => { try { return localStorage.getItem('fp_collab_name') || ''; } catch (e) { return ''; } })(),
  rev: 0, peers: new Map(), undoStack: [], redoStack: [], lastSnap: null,
  applying: false, ping: null, retry: null, delay: 1500, closed: false, reconnecting: false,
  presLast: 0, presTimer: null, dragLast: 0, dragTimer: null, cseq: 0, status: '',
  remoteQueue: [], pendingPatches: [], lastBgKey: '', sentTexIds: new Set(), lastWarnAt: 0,
  followId: '', followApplying: false, lastRoToastAt: 0,
};

function collabReadOnly() {
  return !!(collab.room && collab.role === 'viewer');
}

function collabViewerToast() {
  const now = Date.now();
  if (now - collab.lastRoToastAt < 1800) return;
  collab.lastRoToastAt = now;
  toast(L('👁 Salt okunur mod — değişiklik yapılamaz', '👁 View-only mode — editing is disabled'));
}

function collabStopFollow(notify = true) {
  if (!collab.followId || collab.followApplying) return;
  collab.followId = '';
  if (ui.modal === 'collab') collabRefreshPeersDom();
  if (notify) toast(L('Takip bırakıldı', 'Stopped following'));
}

function collabComputeFollow(peer, floors, curFi, minZoom, maxZoom) {
  if (!peer || typeof peer !== 'object') return null;
  if (peer.v3d && typeof peer.v3d.px === 'number') {
    return { mode: '3d', v3d: peer.v3d };
  }
  if (peer.view && typeof peer.view.x === 'number' && typeof peer.view.y === 'number' && typeof peer.view.z === 'number') {
    const idx = peer.view.floorId && Array.isArray(floors) ? floors.findIndex(f => f.id === peer.view.floorId) : -1;
    const z = Math.min(maxZoom || 8, Math.max(minZoom || 0.002, peer.view.z));
    return { mode: '2d', floorIdx: idx >= 0 && idx !== curFi ? idx : curFi, view: { x: peer.view.x, y: peer.view.y, z } };
  }
  return null;
}

function collabApplyFollow(peer) {
  if (!collab.followId || !peer || peer.id !== collab.followId || !P) return;
  const plan = collabComputeFollow(peer, P.floors, fi, MIN_ZOOM, MAX_ZOOM);
  if (!plan) return;
  collab.followApplying = true;
  try {
    if (plan.mode === '3d' && ui.view3d && T3) {
      T3.cam.position.set(plan.v3d.px, plan.v3d.py, plan.v3d.pz);
      T3.ctl.target.set(plan.v3d.tx, plan.v3d.ty, plan.v3d.tz);
      T3.ctl.update();
      req3D();
    } else if (plan.mode === '2d' && !ui.view3d) {
      if (plan.floorIdx !== fi) {
        fi = plan.floorIdx;
        sel = [];
        render();
        renderFloors();
        renderProps();
      }
      view.x = plan.view.x;
      view.y = plan.view.y;
      view.z = plan.view.z;
      scheduleRender();
    }
  } finally {
    collab.followApplying = false;
  }
}

function collabNewRoomId() {
  const abc = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length; i++) out += abc[buf[i] % abc.length];
    return out;
  }
  while (out.length < 16) out += abc[Math.floor(Math.random() * abc.length)];
  return out;
}

function collabEndpoint(roomId, base = PRESENCE_URL, loc = location, viewToken = '', editKey = '') {
  if (!roomId || !/^[A-Za-z0-9_-]{6,64}$/.test(roomId)) return '';
  let q = '';
  try { q = new URLSearchParams(loc.search || '').get('collab') || ''; } catch (e) { }
  q = q.trim();
  if (/^(off|0|false)$/i.test(q)) return '';
  const ql = q.toLowerCase();
  let raw = '';
  if (ql.startsWith('ws://') || ql.startsWith('wss://') || ql.startsWith('http://') || ql.startsWith('https://')) {
    raw = q;
  } else {
    const proto = String(loc.protocol || '').toLowerCase();
    const host = String(loc.hostname || '').toLowerCase();
    if ((proto !== 'http:' && proto !== 'https:') || !host || host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return '';
    raw = String(base || '').trim();
  }
  if (!raw) return '';
  const rl = raw.toLowerCase();
  if (rl.startsWith('https://')) raw = 'wss://' + raw.slice(8);
  else if (rl.startsWith('http://')) raw = 'ws://' + raw.slice(7);
  try {
    const u = new URL(raw);
    if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return '';
    u.pathname = u.pathname.replace(/\/ws\/?$/, '') .replace(/\/+$/, '') + '/collab/' + roomId;
    if (viewToken) u.searchParams.set('v', viewToken);
    else if (editKey) u.searchParams.set('k', editKey);
    return u.toString();
  } catch (e) { return ''; }
}

// edit link = #room=ID&k=EDITKEY (the key grants edit rights); view link = #room=ID&v=VIEWTOKEN
function collabRoomUrl(roomId = collab.room, viewToken = '', editKey = '') {
  if (!roomId) return '';
  const base = location.protocol === 'file:' ? APP_URL : (location.origin + location.pathname + (location.search || ''));
  return base + '#room=' + encodeURIComponent(roomId) + (viewToken ? '&v=' + encodeURIComponent(viewToken) : editKey ? '&k=' + encodeURIComponent(editKey) : '');
}

function collabExportState(proj = P) {
  const copy = JSON.parse(JSON.stringify(proj));
  if (copy.bg) { const b = bgInline(copy.bg); copy.bg = b && b.src.length <= 100000 ? b : null; } // büyük görsel ayrı varlık olarak gider
  return copy;
}

function collabRenderUI() {
  const b = $('#bCollab');
  if (!b) return;
  const n = collab.peers.size + (collab.room ? 1 : 0);
  if (!collab.room) {
    b.dataset.st = '';
    b.textContent = L('👥 Canlı', '👥 Live');
    b.title = L('Canlı birlikte düzenleme başlat veya katıl', 'Start or join live collaboration');
    return;
  }
  if (collab.role === 'viewer') {
    b.dataset.st = collab.status === 'warn' ? 'warn' : 'view';
    b.textContent = L(`👁 Salt okunur (${n})`, `👁 View-only (${n})`);
    b.title = L(`Salt okunur oturum — ${n} kişi bağlı`, `View-only session — ${n} people connected`);
    return;
  }
  b.dataset.st = collab.status === 'warn' ? 'warn' : collab.status === 'busy' ? 'busy' : 'ok';
  b.textContent = L(`👥 Canlı (${n})`, `👥 Live (${n})`);
  b.title = L(`Canlı oturumda ${n} kişi bağlı`, `${n} people in live session`);
}

function collabSend(obj) {
  if (!collab.ws || collab.ws.readyState !== 1) return false;
  try { collab.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
}

function collabSendPatch(patch) {
  if (!patch) return false;
  if (collabSend({ type: 'patch', patch, clientSeq: ++collab.cseq })) return true;
  if (collab.room && collab.role === 'editor' && !collab.closed) {
    collab.pendingPatches.push(patch);
    if (collab.pendingPatches.length > 200) collab.pendingPatches.shift();
  }
  return false;
}

function collabBgKey(bg) {
  return bg ? JSON.stringify(bg) : '';
}

function collabSendBgAsset(bg) {
  if (!collab.room || collab.role !== 'editor' || !collab.ws || collab.ws.readyState !== 1) return;
  if (!bg) { collabSend({ type: 'asset', kind: 'bg', data: null }); return; }
  bg = bgInline(bg); if (!bg) return; // görsel henüz yüklenmedi
  const raw = JSON.stringify(bg);
  if (raw.length > COLLAB_MAX_ASSET) {
    toast(L('Arka plan görseli canlı aktarım için çok büyük (> 400 KB)', 'Background image is too large to sync live (> 400 KB)'));
    return;
  }
  collabSend({ type: 'asset', kind: 'bg', data: bg });
}

function collabSendTexAsset(id, data) {
  if (!collab.room || collab.role !== 'editor' || !collab.ws || collab.ws.readyState !== 1) return;
  if (!data || data.length > COLLAB_MAX_ASSET) {
    toast(L('Özel doku canlı aktarım için çok büyük (> 400 KB)', 'Custom texture is too large to sync live (> 400 KB)'));
    return;
  }
  if (collabSend({ type: 'asset', kind: 'tex', id, data })) collab.sentTexIds.add(id);
}

function collabSyncAssetsAfterCommit() {
  if (!collab.room || collab.role !== 'editor') return;
  const bgk = collabBgKey(P.bg);
  if (bgk !== collab.lastBgKey) {
    collab.lastBgKey = bgk;
    collabSendBgAsset(P.bg);
  }
  for (const t of P.textures || []) {
    if (collab.sentTexIds.has(t.id)) continue;
    const e = TEX.get(t.id);
    if (e && e.data) collabSendTexAsset(t.id, e.data);
  }
}

async function collabRequestMissingAssets(hasBg = false) {
  if (!collab.room || !collab.ws || collab.ws.readyState !== 1) return;
  await ensureTextures(P);
  if (hasBg && (!P.bg || !bgData(P.bg))) collabSend({ type: 'asset_req', kind: 'bg' });
  for (const t of P.textures || []) {
    if (!TEX.has(t.id)) collabSend({ type: 'asset_req', kind: 'tex', id: t.id });
  }
}

function collabPeerEditing(ids, peersMap = collab.peers) {
  if (!ids || !peersMap || !peersMap.size) return null;
  const set = ids instanceof Set ? ids : new Set(ids);
  if (!set.size) return null;
  for (const peer of peersMap.values()) {
    if (!peer) continue;
    for (const sid of peer.sel || []) if (set.has(sid)) return { peer, id: sid };
    if (peer.drag && Array.isArray(peer.drag.ids)) {
      for (const did of peer.drag.ids) if (set.has(did)) return { peer, id: did };
    }
  }
  return null;
}

function collabSoftLockWarn(ids) {
  if (!collab.room || !collab.peers.size) return;
  const hit = collabPeerEditing(ids);
  if (!hit) return;
  const now = Date.now();
  if (now - collab.lastWarnAt < 2500) return;
  collab.lastWarnAt = now;
  const nm = hit.peer.name || L('Başka bir kullanıcı', 'Another user');
  toast(L(`⚠ ${nm} şu an bu nesneyi düzenliyor`, `⚠ ${nm} is currently editing this object`));
}

function collabSendDrag(ids, dx = 0, dy = 0, force = false) {
  if (!collab.room || collab.role !== 'editor' || !collab.ws || collab.ws.readyState !== 1) return;
  const list = Array.isArray(ids) ? ids.slice(0, 100) : [];
  if (!list.length) {
    clearTimeout(collab.dragTimer); collab.dragTimer = null;
    collab.dragLast = Date.now();
    collabSend({ type: 'drag', ids: [] });
    return;
  }
  const now = Date.now();
  if (!force && now - collab.dragLast < 65) {
    if (!collab.dragTimer) {
      collab.dragTimer = setTimeout(() => { collab.dragTimer = null; collabSendDrag(list, dx, dy, true); }, 65);
    }
    return;
  }
  clearTimeout(collab.dragTimer); collab.dragTimer = null;
  collab.dragLast = now;
  const fl = F();
  collabSend({
    type: 'drag',
    floorId: fl ? fl.id : null,
    ids: list,
    dx: Math.round((+dx || 0) * 10) / 10,
    dy: Math.round((+dy || 0) * 10) / 10,
  });
}

function collabOnCommit(serialized) {
  if (!collab.room || collab.applying || collab.role !== 'editor') return;
  if (!collab.lastSnap) { collab.lastSnap = JSON.parse(serialized); return; }
  const next = JSON.parse(serialized);
  const patch = collabDiff(collab.lastSnap, next);
  if (patch) {
    const inv = collabInvert(collab.lastSnap, patch);
    collab.undoStack.push({ patch, inv });
    if (collab.undoStack.length > 150) collab.undoStack.shift();
    collab.redoStack = [];
    collab.lastSnap = next;
    collabSendPatch(patch);
  }
  collabSyncAssetsAfterCommit();
}

function collabApplyStep(stepPatch, from) {
  if (!stepPatch) return;
  stepPatch = collabRebaseMeta(P, from && from.meta, stepPatch); // geri alma başkasının sonradan girdiği fiyatı / konumu silmez
  collab.applying = true;
  try {
    collabApply(P, stepPatch); terrRev++;
    normalizeProject(P);
    ensureTextures(P);
    fi = clamp(fi, 0, P.floors.length - 1);
    sel = sel.filter(id => find(id));
    $('#pname').value = P.name;
    syncGridUI();
    collab.lastSnap = JSON.parse(JSON.stringify(P));
    collabSendPatch(stepPatch);
    refresh();
    buildLib();
    autosave();
    updateUndo();
    if (ui.view3d && T3) schedBuild3D();
    collabRefreshOpen(stepPatch);
  } finally {
    collab.applying = false;
  }
}

function collabUndo() {
  if (!collab.room || collab.role !== 'editor' || !collab.undoStack.length) return;
  const step = collab.undoStack.pop();
  collab.redoStack.push(step);
  collabApplyStep(step.inv, step.patch);
}

function collabRedo() {
  if (!collab.room || collab.role !== 'editor' || !collab.redoStack.length) return;
  const step = collab.redoStack.pop();
  collab.undoStack.push(step);
  collabApplyStep(step.patch, step.inv);
}

// refresh()'in yenilemedikleri: konumdan gelen güneş ve açık metraj penceresi
function collabRefreshOpen(patch) {
  if (patch && patch.meta && 'site' in patch.meta) siteChanged();
  if (ui.modal === 'qty') qtyRefresh();
}

// Kutudan çıkış bir tıklamayla olduysa yenileme tıklamadan sonra yapılır (yoksa basılan düğme elin altından kayar)
// Odak basışla aynı anda değişir: yalnızca yeni basış sayılır; bırakma olayı kaçarsa (pencere dışı) en geç 1 sn sonra yenilenir
let ptrDownAt = -Infinity;
addEventListener('pointerdown', () => { ptrDownAt = performance.now(); }, true);
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { ptrDownAt = -Infinity; }, true);
function afterPointer(fn) {
  if (performance.now() - ptrDownAt > 300) { setTimeout(fn, 0); return; }
  let tm = 0;
  const go = () => { clearTimeout(tm); removeEventListener('pointerup', go, true); removeEventListener('pointercancel', go, true); setTimeout(fn, 0); };
  addEventListener('pointerup', go, true); addEventListener('pointercancel', go, true); tm = setTimeout(go, 1000);
}

// Yan panelde bir değer yazılıyor mu? (o sırada panel yeniden kurulursa kutu, odak ve yarım değer kaybolur)
const propsTyping = () => { const a = document.activeElement; return !!(a && a.closest && a.closest('#props') && a.matches('input:not([type=checkbox]):not([type=radio]), textarea, select')); };
// Uzaktan gelen değişiklikten sonra refresh(): panel yazma bitince yenilenir. Seçim değiştiyse (nesne silindi) hemen.
function collabRefresh(selGone) {
  ui.propsStale = !selGone && propsTyping();
  if (!ui.propsStale) { refresh(); return; }
  render(); renderFloors(); updateTools(); syncLayerUI();
}
$('#props').addEventListener('focusout', () => {
  if (ui.propsStale) afterPointer(() => { if (ui.propsStale && !propsTyping()) { ui.propsStale = false; renderProps(); } });
});

function collabApplyRemotePatch(patch) {
  if (!patch) return;
  if (!syncIdle()) { collab.remoteQueue.push(patch); return; }
  const news = noteNews(P, patch); // başkasının yeni yorumu / yanıtı → bildirim
  collab.applying = true;
  try {
    const base = collab.lastSnap, pending = base && collabDiff(base, P), nSel = sel.length;
    collabApply(P, collabRebaseMeta(P, base, patch)); terrRev++;
    normalizeProject(P);
    ensureTextures(P);
    fi = clamp(fi, 0, P.floors.length - 1);
    sel = sel.filter(id => find(id));
    $('#pname').value = P.name;
    syncGridUI();
    collab.lastSnap = collabRoomSnap(base, P, pending, patch);
    collabRefresh(sel.length !== nSel);
    buildLib();
    autosave();
    updateUndo();
    if (ui.view3d && T3) schedBuild3D();
    collabRefreshOpen(patch);
    collabRequestMissingAssets(false);
  } finally {
    collab.applying = false;
  }
  noteNewsToast(news);
}

function collabFlushRemote() {
  if (!collab.remoteQueue.length || !syncIdle()) return;
  const q = collab.remoteQueue.splice(0);
  for (const p of q) collabApplyRemotePatch(p);
}

function collabApplyRemoteState(state, keepBg = false) {
  if (!state || !Array.isArray(state.floors)) return;
  collab.applying = true;
  try {
    if (ui.modal === 'templates') closeModal();
    const oldBg = keepBg ? collabClone(P && P.bg) : null;
    if (!collab.lastSnap && !collab.reconnecting && !isPristine(P) && P.id !== state.id) newTabSlot();
    const copy = JSON.parse(JSON.stringify(state));
    if (keepBg && oldBg && !copy.bg) copy.bg = oldBg;
    loadProject(copy);
    collab.lastSnap = JSON.parse(JSON.stringify(P));
    collab.lastBgKey = collabBgKey(P.bg);
    collab.undoStack = [];
    collab.redoStack = [];
    updateUndo();
    if (ui.view3d && T3) schedBuild3D();
  } finally {
    collab.applying = false;
  }
}

function collabFlushPending() {
  if (!collab.pendingPatches.length || collab.role !== 'editor') return;
  const pending = collab.pendingPatches.splice(0);
  collab.applying = true;
  try {
    for (const p of pending) {
      collabApply(P, p); terrRev++;
      collabSendPatch(p);
    }
    normalizeProject(P);
    collab.lastSnap = JSON.parse(JSON.stringify(P));
    refresh();
    autosave();
    if (ui.view3d && T3) schedBuild3D();
  } finally {
    collab.applying = false;
  }
}

function collabSendPresence(force = false) {
  if (!collab.room || !collab.ws || collab.ws.readyState !== 1 || !P) return;
  const now = Date.now();
  if (!force && now - collab.presLast < 65) {
    if (!collab.presTimer) {
      collab.presTimer = setTimeout(() => { collab.presTimer = null; collabSendPresence(true); }, 65);
    }
    return;
  }
  clearTimeout(collab.presTimer); collab.presTimer = null;
  collab.presLast = now;
  const fl = F(), fid = fl ? fl.id : null;
  const payload = {
    type: 'presence',
    name: collab.name || '',
    floorId: fid,
    x: ui.raw ? Math.round(ui.raw.x * 10) / 10 : null,
    y: ui.raw ? Math.round(ui.raw.y * 10) / 10 : null,
    sel: sel.slice(0, 100),
    view: { x: Math.round(view.x * 100) / 100, y: Math.round(view.y * 100) / 100, z: +view.z.toFixed(4), floorId: fid },
    v3d: ui.view3d && T3 ? {
      px: Math.round(T3.cam.position.x * 10) / 10, py: Math.round(T3.cam.position.y * 10) / 10, pz: Math.round(T3.cam.position.z * 10) / 10,
      tx: Math.round(T3.ctl.target.x * 10) / 10, ty: Math.round(T3.ctl.target.y * 10) / 10, tz: Math.round(T3.ctl.target.z * 10) / 10,
    } : null,
    walk: ui.view3d && T3 && T3.walk ? collabWalkPayload(T3.walk, P.floors) : null,
  };
  collabSend(payload);
}

function collabOverlaySvg(C, z) {
  if (!collab.room || !collab.peers.size || !P) return '';
  const fl = F(), fid = fl ? fl.id : null;
  let out = '';
  for (const peer of collab.peers.values()) {
    const col = esc(peer.color || '#2563eb');
    const sameFloor = !peer.floorId || !fid || peer.floorId === fid;
    if (sameFloor) {
      let lockedLabelAt = null;
      for (const sid of peer.sel || []) {
        const fd = find(sid);
        if (!fd) continue;
        const bb = bboxOf(fd.kind, fd.o);
        if (!bb) continue;
        const pad = 4 / z;
        out += `<rect x="${bb.x0 - pad}" y="${bb.y0 - pad}" width="${Math.max(pad, bb.x1 - bb.x0 + 2 * pad)}" height="${Math.max(pad, bb.y1 - bb.y0 + 2 * pad)}" fill="none" stroke="${col}" stroke-width="${1.8 / z}" stroke-dasharray="${5 / z} ${3 / z}" rx="${3 / z}" pointer-events="none"/>`;
        if (!lockedLabelAt) lockedLabelAt = { x: bb.x0 - pad, y: bb.y0 - pad - 4 / z };
      }
      if (peer.drag && Array.isArray(peer.drag.ids) && peer.drag.ids.length && (!peer.drag.floorId || peer.drag.floorId === fid)) {
        const dx = +peer.drag.dx || 0, dy = +peer.drag.dy || 0;
        for (const did of peer.drag.ids) {
          const fd = find(did);
          if (!fd) continue;
          const bb = bboxOf(fd.kind, fd.o);
          if (!bb) continue;
          out += `<rect x="${bb.x0 + dx}" y="${bb.y0 + dy}" width="${Math.max(4 / z, bb.x1 - bb.x0)}" height="${Math.max(4 / z, bb.y1 - bb.y0)}" fill="${col}" fill-opacity=".14" stroke="${col}" stroke-width="${2 / z}" stroke-dasharray="${6 / z} ${3 / z}" rx="${3 / z}" pointer-events="none"/>`;
          if (!lockedLabelAt) lockedLabelAt = { x: bb.x0 + dx, y: bb.y0 + dy - 4 / z };
        }
      }
      if (lockedLabelAt) {
        const nm = esc(peer.name || L('Misafir', 'Guest'));
        out += `<text x="${lockedLabelAt.x}" y="${lockedLabelAt.y}" font-size="${10 / z}" font-weight="600" fill="${col}" stroke="${C.halo}" stroke-width="${2.5 / z}" paint-order="stroke" pointer-events="none">🔒 ${nm}</text>`;
      }
      if (typeof peer.x === 'number' && typeof peer.y === 'number') {
        const x = peer.x, y = peer.y, s = 1 / z;
        const label = esc(peer.name || L('Misafir', 'Guest'));
        out += `<path d="M${x} ${y} l${12 * s} ${5 * s} l${-5 * s} ${2 * s} l${-2 * s} ${5 * s} Z" fill="${col}" stroke="${C.halo}" stroke-width="${1.5 * s}" stroke-linejoin="round" pointer-events="none"/>`;
        out += `<text x="${x + 13 * s}" y="${y + 15 * s}" font-size="${11 * s}" font-weight="600" fill="${col}" stroke="${C.halo}" stroke-width="${3 * s}" paint-order="stroke" pointer-events="none">${label}</text>`;
      }
    }
    const wk = peer.walk; // 👁 yürüyen: plandaki yeri + bakış yönü
    if (wk && wk.floorId === fid && [wk.x, wk.y, wk.yaw].every(Number.isFinite)) {
      const r = WALK.r, len = 110, sp = 0.45, a = wk.yaw, p = (t, d) => `${wk.x + Math.cos(t) * d} ${wk.y + Math.sin(t) * d}`;
      out += `<path d="M${wk.x} ${wk.y} L${p(a - sp, len)} L${p(a + sp, len)} Z" fill="${col}" fill-opacity=".16" stroke="none" pointer-events="none"/>`;
      out += `<circle cx="${wk.x}" cy="${wk.y}" r="${r}" fill="${col}" stroke="${C.halo}" stroke-width="${2 / z}" pointer-events="none"/>`;
      out += `<text x="${wk.x + r + 4 / z}" y="${wk.y - r}" font-size="${11 / z}" font-weight="600" fill="${col}" stroke="${C.halo}" stroke-width="${3 / z}" paint-order="stroke" pointer-events="none">👁 ${esc(peer.name || L('Misafir', 'Guest'))}</text>`;
    }
  }
  return out;
}

/* ---------- Canlı odada yürüyenler: 3B'de insan figürü ----------
   Yürüme modundaki (👁) editör presence'ta planda nerede durduğunu gönderir: walk = { floorId, x, y, z, yaw }
   (plan cm; z = kat zemininden ayak yüksekliği, merdivende > 0). Sahne yüksekliği gönderilmez: her izleyici farklı
   katları gizleyebilir (v3dElev), figürü kendi sahnesinde yerleştirir. Figürler kalıcıdır (build3D'de atılmaz),
   tıklamayı / yürümeyi engellemez, render stüdyosu çıktısına girmez; gelen konuma her karede yumuşakça kayar. */
function collabWalkPayload(w, floors) {
  if (!w || !floors || !floors[w.fi] || ![w.x, w.y, w.yaw].every(Number.isFinite)) return null;
  const r1 = v => Math.round(v * 10) / 10;
  return { floorId: floors[w.fi].id, x: r1(w.x), y: r1(w.y), z: r1(Number.isFinite(w.z) ? w.z : 0), yaw: Math.round(w.yaw * 1000) / 1000 };
}
// figürün sahnedeki yeri (ayaklar); kat yok / gizliyse null. Figür yerel +x'e bakar → rotY = −yaw
function collabAvatarPose(walk, floors, elevOf, shown) {
  if (!walk || typeof walk !== 'object' || ![walk.x, walk.y, walk.yaw].every(Number.isFinite)) return null;
  const i = (floors || []).findIndex(f => f && f.id === walk.floorId);
  if (i < 0 || (shown && !shown(floors[i]))) return null;
  return { i, x: walk.x, y: elevOf(i) + (Number.isFinite(walk.z) ? walk.z : 0), z: walk.y, rotY: -walk.yaw };
}
// yürüyen kendi konumunu değişince gönderir (presence zaten 65 ms'ye kısılı); her karede çağrılır, nesne üretmez
function collabWalkTick() {
  if (!collab.room || !collab.peers.size || !T3 || !T3.walk) return;
  const w = T3.walk, l = collab.walkLast || (collab.walkLast = { fi: -1, x: 0, y: 0, z: 0, yaw: 0 }), z = +w.z || 0;
  if (l.fi === w.fi && Math.abs(l.x - w.x) < 2 && Math.abs(l.y - w.y) < 2 && Math.abs(l.z - z) < 2 && Math.abs(l.yaw - w.yaw) < 0.02) return;
  l.fi = w.fi; l.x = w.x; l.y = w.y; l.z = z; l.yaw = w.yaw;
  collabSendPresence(false);
}
let _avGeo = null;
function collabAvatarMesh(peer) {
  const geo = _avGeo || (_avGeo = { cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 14), sph: new THREE.SphereGeometry(0.5, 16, 12), box: new THREE.BoxGeometry(1, 1, 1) });
  const col = /^#[0-9a-f]{6}$/i.test(peer.color || '') ? peer.color : '#2563eb';
  const mats = [new THREE.MeshLambertMaterial({ color: col }), new THREE.MeshLambertMaterial({ color: shade(col, -0.45) }), new THREE.MeshLambertMaterial({ color: shade(col, 0.55) })];
  const g = new THREE.Group(); g.userData = { avatar: peer.id, mats };
  const part = (gm, m, sx, sy, sz, x, y, z) => { const o = new THREE.Mesh(gm, m); o.scale.set(sx, sy, sz); o.position.set(x, y, z); o.raycast = () => {}; o.userData.fpDecal = true; g.add(o); };
  for (const k of [-1, 1]) { part(geo.cyl, mats[1], 15, 84, 15, 0, 42, k * 10); part(geo.cyl, mats[0], 10, 58, 10, 0, 112, k * 25); } // bacaklar, kollar
  part(geo.cyl, mats[0], 28, 62, 42, 0, 114, 0); // gövde (omuzlar yanlara geniş)
  part(geo.sph, mats[2], 23, 26, 23, 0, 159, 0); // baş
  part(geo.box, mats[1], 8, 6, 16, 11, 162, 0); // yüzün baktığı yön (gözlük şeridi)
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const cx = cv.getContext('2d'), nm = '👁 ' + (peer.name || L('Misafir', 'Guest'));
  cx.font = '600 30px system-ui, sans-serif'; const tw = Math.min(244, cx.measureText(nm).width + 28);
  cx.fillStyle = col; cx.beginPath(); if (cx.roundRect) cx.roundRect((256 - tw) / 2, 8, tw, 48, 24); else cx.rect((256 - tw) / 2, 8, tw, 48); cx.fill();
  cx.fillStyle = '#fff'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(nm, 128, 33, 230);
  const tex = new THREE.CanvasTexture(cv), sm = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sp = new THREE.Sprite(sm); sp.scale.set(100, 25, 1); sp.position.set(0, 200, 0); sp.renderOrder = 998; sp.raycast = () => {}; sp.userData.fpDecal = true; g.add(sp);
  mats.push(sm); g.userData.tex = tex;
  return g;
}
function collabAvatarDispose(g) {
  if (g.parent) g.parent.remove(g);
  for (const m of g.userData.mats || []) m.dispose();
  if (g.userData.tex) g.userData.tex.dispose();
}
// figürleri eşler: yürüyen her eşe bir figür; yürümeyi bırakan / ayrılan / gizli kattakinin figürü atılır
function collabAvatars3D() {
  if (typeof T3 === 'undefined' || !T3 || !T3.scene) return;
  const m = T3.avatars || (T3.avatars = new Map()), seen = new Set();
  if (collab.room && ui.view3d) for (const peer of collab.peers.values()) {
    const pose = collabAvatarPose(peer.walk, P.floors, v3dElev, v3dShown); if (!pose) continue;
    const key = (peer.color || '') + '|' + (peer.name || '');
    let a = m.get(peer.id);
    if (a && a.key !== key) { collabAvatarDispose(a.g); a = null; }
    if (!a) { a = { key, g: collabAvatarMesh(peer), t: pose }; a.g.position.set(pose.x, pose.y, pose.z); a.g.rotation.set(0, pose.rotY, 0); m.set(peer.id, a); }
    a.t = pose; seen.add(peer.id);
    if (a.g.parent !== T3.scene) T3.scene.add(a.g);
  }
  for (const [id, a] of m) if (!seen.has(id)) { collabAvatarDispose(a.g); m.delete(id); }
  markScene3D(); req3D();
}
// her karede: figür gelen konuma kayar (presence ~15 Hz); hâlâ yoldaysa bir sonraki kare de çizilir
function collabAvatarsTick(dt) {
  const k = 1 - Math.exp(-dt * 14);
  for (const a of T3.avatars.values()) {
    const g = a.g, t = a.t, p = g.position;
    let dr = t.rotY - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    const far = Math.abs(t.x - p.x) + Math.abs(t.y - p.y) + Math.abs(t.z - p.z);
    if (far < 0.3 && Math.abs(dr) < 0.005) continue;
    if (far > 600) p.set(t.x, t.y, t.z); else p.set(p.x + (t.x - p.x) * k, p.y + (t.y - p.y) * k, p.z + (t.z - p.z) * k); // kat değişimi: sıçrar
    g.rotation.y += dr * k; T3.dirty = true; T3.sceneDirty = true;
  }
}

function collabStart() {
  const id = collabNewRoomId();
  collabJoin(id, { host: true });
}

function collabJoin(roomId, opts = {}) {
  const id = String(roomId || '').trim();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) { toast(L('Geçersiz oda kodu', 'Invalid room ID')); return; }
  const vt = opts.viewToken || '';
  const ek = vt ? '' : (opts.editKey || (collab.room === id ? collab.editKey : '') || '');
  const url = collabEndpoint(id, PRESENCE_URL, location, vt, ek);
  if (!url || typeof WebSocket !== 'function') {
    toast(L('Canlı düzenleme sunucusu bu adreste etkin değil', 'Live collaboration server is not configured for this address'));
    return;
  }
  if (collab.room && collab.room !== id) collabLeave(true);
  collab.closed = false;
  collab.reconnecting = false;
  collab.isHost = !!opts.host;
  collab.connectErrShown = false;
  collab.url = url;
  collab.room = id;
  collab.viewToken = vt;
  collab.editKey = ek;
  collab.role = vt ? 'viewer' : 'editor';
  collab.status = 'busy';
  collab.peers.clear();
  collab.remoteQueue = [];
  collab.pendingPatches = [];
  collab.sentTexIds = new Set();
  collab.lastBgKey = opts.host ? collabBgKey(P.bg) : '';
  collab.lastSnap = opts.host ? JSON.parse(JSON.stringify(P)) : null;
  collabRenderUI();
  collabConnect(url, opts);
}

function collabScheduleReconnect(url) {
  url = collab.url || url; // the welcome may have upgraded the url with the room's edit key
  if (collab.closed || !collab.room || !url) return;
  clearTimeout(collab.retry);
  const wait = Math.round(collab.delay * (1 + Math.random() * 0.25));
  collab.delay = Math.min(15000, collab.delay * 2);
  collab.retry = setTimeout(() => collabConnect(url), wait);
}

function collabConnect(url, opts = {}) {
  if (collab.closed || !collab.room || typeof WebSocket !== 'function') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { collabScheduleReconnect(url); return; }
  clearTimeout(collab.retry); collab.retry = null;
  if (collab.ws) { try { collab.ws.close(1000); } catch (e) { } collab.ws = null; }
  let ws;
  try { ws = new WebSocket(url); } catch (e) { collab.status = 'warn'; collabRenderUI(); collabScheduleReconnect(url); return; }
  collab.ws = ws;
  ws.onopen = () => {
    if (collab.ws !== ws) return;
    collab.delay = 1500;
    collab.status = 'ok';
    clearInterval(collab.ping);
    collab.ping = setInterval(() => {
      if (ws.readyState === 1) { try { ws.send('ping'); } catch (e) { } }
    }, 45000);
    if (collab.reconnecting) collabSend({ type: 'resync', sinceRev: collab.rev });
    collabRenderUI();
  };
  ws.onmessage = e => {
    if (collab.ws !== ws || typeof e.data !== 'string' || e.data === 'pong') return;
    let msg;
    try { msg = JSON.parse(e.data); } catch (er) { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'welcome') {
      collab.peerId = msg.peerId || '';
      collab.color = msg.color || '#2563eb';
      collab.role = msg.role || 'editor';
      collab.persist = !!msg.persist;
      if (msg.viewToken) collab.viewToken = msg.viewToken;
      if (msg.editKey && msg.editKey !== collab.editKey) {
        collab.editKey = msg.editKey; // reconnects must present the key, or the room would make us view-only
        collab.url = collabEndpoint(collab.room, PRESENCE_URL, location, '', collab.editKey) || collab.url;
      }
      if (msg.needKey) toast(L('Bu link düzenleme anahtarı içermiyor: salt okunur katıldınız. Düzenlemek için güncel düzenleme linkini isteyin.', 'This link has no edit key, so you joined view-only. Ask for the current edit link to make changes.'));
      const wasReconnecting = collab.reconnecting;
      collab.reconnecting = false;
      collab.rev = msg.rev || 0;
      collab.peers.clear();
      for (const p of msg.peers || []) if (p && p.id && p.id !== collab.peerId) collab.peers.set(p.id, p);
      if (ui.view3d) collabAvatars3D();
      if (msg.state) {
        collabApplyRemoteState(msg.state, wasReconnecting);
        if (wasReconnecting) collabFlushPending();
        collabRequestMissingAssets(!!msg.hasBg);
        if (!wasReconnecting && !collab.isHost) toast(L(`Canlı odaya katıldınız: ${P.name}`, `Joined live room: ${P.name}`));
      } else if (collab.isHost && collab.role === 'editor') {
        collab.lastSnap = JSON.parse(JSON.stringify(P));
        collab.lastBgKey = collabBgKey(P.bg);
        collabSend({ type: 'seed', state: collabExportState(P), clientSeq: ++collab.cseq });
        if (P.bg) collabSendBgAsset(P.bg);
        for (const t of P.textures || []) { const tx = TEX.get(t.id); if (tx && tx.data) collabSendTexAsset(t.id, tx.data); }
        collabFlushPending();
      } else if (collab.peers.size > 0) {
        toast(L('Oda planı yükleniyor…', 'Loading room plan…'));
      } else {
        toast(L('Bu canlı oda boş veya sona ermiş — ev sahibi ayrılmış olabilir', 'This live room is empty or has ended — the host may have left'));
      }
      collabSendPresence(true);
      collabRenderUI();
      if (ui.modal === 'collab') collabModal();
      return;
    }
    if (msg.type === 'seed_request') {
      if (collab.role === 'editor' && (collab.isHost || collab.lastSnap) && P) {
        collab.lastSnap = JSON.parse(JSON.stringify(P));
        collab.lastBgKey = collabBgKey(P.bg);
        collabSend({ type: 'seed', state: collabExportState(P), clientSeq: ++collab.cseq });
        if (P.bg) collabSendBgAsset(P.bg);
        for (const t of P.textures || []) { const tx = TEX.get(t.id); if (tx && tx.data) collabSendTexAsset(t.id, tx.data); }
      }
      return;
    }
    if (msg.type === 'state') {
      const hadSnap = !!collab.lastSnap;
      collab.rev = msg.rev || collab.rev;
      if (msg.state) {
        collabApplyRemoteState(msg.state, hadSnap);
        collabFlushPending();
        collabRequestMissingAssets(!!msg.hasBg);
        if (!hadSnap && !collab.isHost) toast(L(`Canlı odaya katıldınız: ${P.name}`, `Joined live room: ${P.name}`));
      } else if (collab.role === 'editor' && (collab.isHost || hadSnap) && P) {
        collab.lastSnap = JSON.parse(JSON.stringify(P));
        collabSend({ type: 'seed', state: collabExportState(P), clientSeq: ++collab.cseq });
        if (P.bg) collabSendBgAsset(P.bg);
        collabFlushPending();
      }
      collabRenderUI();
      if (ui.modal === 'collab') collabModal();
      return;
    }
    if (msg.type === 'resync_needed') {
      collabSend({ type: 'resync', sinceRev: collab.rev });
      return;
    }
    if (msg.type === 'ack') {
      if (typeof msg.rev === 'number') collab.rev = Math.max(collab.rev, msg.rev);
      return;
    }
    if (msg.type === 'patch') {
      if (msg.from === collab.peerId) return;
      if (typeof msg.rev === 'number') collab.rev = Math.max(collab.rev, msg.rev);
      collabApplyRemotePatch(msg.patch);
      return;
    }
    if (msg.type === 'drag' && msg.from && msg.from !== collab.peerId) {
      const p = collab.peers.get(msg.from) || { id: msg.from, color: msg.color || '#2563eb', name: msg.name || '', sel: [] };
      p.drag = Array.isArray(msg.ids) && msg.ids.length ? { floorId: msg.floorId || null, ids: msg.ids, dx: msg.dx || 0, dy: msg.dy || 0 } : null;
      collab.peers.set(msg.from, p);
      if (!ui.view3d) drawPreview();
      return;
    }
    if (msg.type === 'asset') {
      if (msg.kind === 'bg') {
        collab.applying = true;
        try {
          P.bg = msg.data ? bgAbsorb(collabClone(msg.data)) : null;
          collab.lastBgKey = collabBgKey(P.bg);
          collab.lastSnap = JSON.parse(JSON.stringify(P));
          refresh();
          autosave();
        } finally { collab.applying = false; }
      } else if (msg.kind === 'tex' && msg.id && typeof msg.data === 'string' && msg.data.startsWith('data:image/')) {
        cacheTex(msg.id, msg.data);
        dbPut('textures', { id: msg.id, data: msg.data }).catch(() => { });
        collab.sentTexIds.add(msg.id);
        render();
        if (ui.view3d && T3) schedBuild3D();
      }
      return;
    }
    if (msg.type === 'asset_rejected') {
      toast(L('Görsel canlı oda limiti (400 KB) nedeniyle gönderilemedi', 'Image exceeds the 400 KB live sync limit'));
      return;
    }
    if (msg.type === 'persist') {
      collab.persist = !!msg.persist;
      if (ui.modal === 'collab') collabModal();
      return;
    }
    if (msg.type === 'error' && msg.code === 'readonly') {
      collabViewerToast();
      return;
    }
    if (msg.type === 'peer_join' && msg.peer && msg.peer.id !== collab.peerId) {
      collab.peers.set(msg.peer.id, msg.peer);
      if (ui.view3d) collabAvatars3D();
      if (T3 && T3.walk) collabSendPresence(true); // yeni gelen yürüyenin şimdiki yerini hemen görsün
      collabRenderUI();
      if (ui.modal === 'collab') collabModal();
      else if (!ui.view3d) drawPreview();
      return;
    }
    if (msg.type === 'presence' && msg.peer && msg.peer.id !== collab.peerId) {
      const old = collab.peers.get(msg.peer.id);
      if (old && old.drag && msg.peer.drag === undefined) msg.peer.drag = old.drag;
      collab.peers.set(msg.peer.id, msg.peer);
      if (collab.followId === msg.peer.id) collabApplyFollow(msg.peer);
      if (ui.modal === 'collab') collabRefreshPeersDom();
      if (!ui.view3d) drawPreview(); else collabAvatars3D();
      return;
    }
    if (msg.type === 'peer_leave' && msg.peerId) {
      collab.peers.delete(msg.peerId);
      if (collab.followId === msg.peerId) collab.followId = '';
      if (ui.view3d) collabAvatars3D();
      collabRenderUI();
      if (ui.modal === 'collab') collabModal();
      else if (!ui.view3d) drawPreview();
    }
  };
  ws.onerror = () => { try { ws.close(); } catch (e) { } };
  ws.onclose = () => {
    if (collab.ws !== ws) return;
    collab.ws = null;
    clearInterval(collab.ping); collab.ping = null;
    if (collab.closed || !collab.room) return;
    if (!collab.peerId && collab.status === 'busy' && !collab.connectErrShown) {
      collab.connectErrShown = true;
      toast(L('Canlı odaya bağlanılamadı — sunucu yanıt vermiyor', 'Could not connect to live room — server unreachable'));
    }
    collab.reconnecting = true;
    collab.status = 'warn';
    collabRenderUI();
    if (ui.modal === 'collab') collabModal();
    collabScheduleReconnect(url);
  };
}

function collabLeave(silent = false) {
  collab.closed = true;
  clearTimeout(collab.retry); collab.retry = null;
  clearInterval(collab.ping); collab.ping = null;
  clearTimeout(collab.presTimer); collab.presTimer = null;
  clearTimeout(collab.dragTimer); collab.dragTimer = null;
  const ws = collab.ws; collab.ws = null;
  if (ws) { try { ws.close(1000); } catch (e) { } }
  const was = !!collab.room;
  collab.room = ''; collab.url = ''; collab.viewToken = ''; collab.editKey = ''; collab.role = 'editor'; collab.persist = false; collab.isHost = false; collab.connectErrShown = false; collab.peerId = '';
  collab.rev = 0; collab.status = ''; collab.reconnecting = false; collab.followId = ''; collab.followApplying = false; collab.peers.clear();
  collab.remoteQueue = []; collab.pendingPatches = []; collab.sentTexIds.clear(); collab.lastBgKey = '';
  collab.undoStack = []; collab.redoStack = []; collab.lastSnap = null; collab.walkLast = null;
  collabAvatars3D();
  if (P) { hist = [JSON.stringify(P)]; hi = 0; updateUndo(); }
  collabRenderUI();
  if (!ui.view3d && P) drawPreview();
  if (ui.modal === 'collab') collabModal();
  if (was && !silent) toast(L('Canlı oturumdan ayrıldınız', 'Left live session'));
}

function collabPeersHtml() {
  if (!collab.room) return '';
  const flMap = new Map((P.floors || []).map(f => [f.id, f.name]));
  const meName = esc(collab.name || L('Sen', 'You'));
  const selfPill = `<span class="collab-peer"><i style="background:${esc(collab.color)}"></i><b>${meName}</b> (${L('Sen', 'You')})</span>`;
  const others = [...collab.peers.values()].map(p => {
    const nm = esc(p.name || L('Misafir', 'Guest'));
    const fl = p.floorId && flMap.get(p.floorId) ? ` · ${esc(flMap.get(p.floorId))}` : '';
    const roTag = p.role === 'viewer' ? ' 👁' : '';
    const flw = collab.followId === p.id;
    return `<span class="collab-peer"><i style="background:${esc(p.color || '#2563eb')}"></i><span>${nm}${roTag}${fl}</span><button type="button" data-clfollow="${esc(p.id)}">${flw ? L('✕ Bırak', '✕ Following') : L('👁 Takip et', '👁 Follow')}</button></span>`;
  }).join('');
  return `<div class="collab-peers" id="collabPeers">${selfPill}${others}</div>`;
}

function collabRefreshPeersDom() {
  const el = $('#collabPeers');
  if (el) el.outerHTML = collabPeersHtml();
}

function collabParseJoinInput(val) {
  const s = String(val || '').trim();
  if (!s) return null;
  if (/^[A-Za-z0-9_-]{6,64}$/.test(s)) return { roomId: s, viewToken: '', editKey: '' };
  const m = /#?room=([A-Za-z0-9_-]{6,64})(?:&v=([A-Za-z0-9_-]{4,64}))?(?:&k=([A-Za-z0-9_-]{8,64}))?/.exec(s);
  if (m) return { roomId: m[1], viewToken: m[2] || '', editKey: m[3] || '' };
  try {
    const u = new URL(s);
    const qr = u.searchParams.get('room');
    if (qr && /^[A-Za-z0-9_-]{6,64}$/.test(qr)) return { roomId: qr, viewToken: u.searchParams.get('v') || '', editKey: u.searchParams.get('k') || '' };
  } catch (e) { }
  return null;
}

function collabModal() {
  const nameRow = `<div class="row" style="margin-bottom:10px"><label class="muted" for="collabName" style="min-width:90px">${L('Adınız', 'Your name')}</label><input id="collabName" class="collab-name" maxlength="40" placeholder="${L('İsteğe bağlı görünen ad', 'Optional display name')}" value="${esc(collab.name || '')}"></div>`;
  if (!collab.room) {
    openModal(`<h2>👥 ${L('Canlı birlikte düzenleme', 'Live collaboration')} <button class="btn sm" data-close>✕</button></h2>
      <p class="muted" style="margin-top:0">${L('Aynı planı gerçek zamanlı olarak birlikte düzenleyin. Odalar geçicidir: herkes çıktığında sunucudaki oturum verisi silinir.', 'Edit the same plan together in real time. Rooms are ephemeral: session data is cleared from memory when everyone leaves.')}</p>
      ${nameRow}
      <div class="row" style="margin-bottom:12px"><button class="btn primary" data-cl="start">🚀 ${L('Canlı oturum başlat', 'Start live session')}</button></div>
      <div class="row"><input id="collabJoinInp" class="collab-name" placeholder="${L('Oda linki veya kodu yapıştır…', 'Paste room link or ID…')}"><button class="btn" data-cl="join">${L('Katıl', 'Join')}</button></div>`, 'collab');
    return;
  }
  const url = collabRoomUrl(collab.room, '', collab.editKey);
  const viewUrl = collab.role === 'editor' && collab.viewToken ? collabRoomUrl(collab.room, collab.viewToken) : '';
  const qr = url && url.length <= SHARE_QR_MAX ? qrSvg(url, 'M', 4) : '';
  const stTxt = collab.status === 'warn' ? L('⚠ Bağlantı kesildi — yeniden bağlanılıyor', '⚠ Disconnected — reconnecting')
    : collab.status === 'busy' ? L('⟳ Bağlanıyor…', '⟳ Connecting…')
    : collab.role === 'viewer' ? L('👁 Salt okunur — plan anlık güncelleniyor', '👁 View-only — live updates active')
    : L('● Bağlı — değişiklikler anlık eşitleniyor', '● Connected — edits sync live');
  const editorLinks = collab.role === 'editor' ? `
      <div class="row"><input id="clUrl" readonly value="${esc(url)}" style="flex:1;min-width:200px"><button class="btn sm primary" data-cl="copy">📋 ${L('Düzenleme linki', 'Copy edit link')}</button>${navigator.share ? `<button class="btn sm" data-cl="share">📤 ${L('Paylaş…', 'Share…')}</button>` : ''}</div>
      ${viewUrl ? `<div class="row" style="margin-top:6px"><input id="clViewUrl" readonly value="${esc(viewUrl)}" style="flex:1;min-width:200px"><button class="btn sm" data-cl="copyview">👁 ${L('Salt okunur link', 'Copy view-only link')}</button></div>` : ''}
      <label class="chk-pill" style="margin-top:8px"><input type="checkbox" id="clPersist" ${collab.persist ? 'checked' : ''}> <span>${L('Odayı kalıcı kaydet (herkes çıksa da kalsın)', 'Persist room (keep snapshot even after everyone leaves)')}</span></label>
      <p class="muted" style="font-size:12px;margin-bottom:0">${L('Düzenleme linki olanlar planı değiştirebilir; salt okunur link yalnızca izlemeye ve takip etmeye izin verir.', 'Edit links allow changes; view-only links allow inspecting and following only.')}</p>`
    : `<p class="muted" style="font-size:12px;margin:0">${L('Salt okunur moddasınız: katları değiştirebilir, 3B gezebilir ve diğer katılımcıları takip edebilirsiniz.', 'You are in view-only mode: you can switch floors, orbit in 3D, and follow other participants.')}</p>`;
  openModal(`<h2>👥 ${L('Canlı birlikte düzenleme', 'Live collaboration')} <button class="btn sm" data-close>✕</button></h2>
    <p style="margin:0 0 8px;font-size:12.5px"><b>${stTxt}</b></p>
    ${nameRow}
    ${collabPeersHtml()}
    <div class="sh-out">
      ${collab.role === 'editor' && qr ? `<div class="sh-qr">${qr}</div>` : ''}
      ${editorLinks}
    </div>
    <div class="row" style="margin-top:12px"><button class="btn" data-cl="leave">🚪 ${L('Oturumdan ayrıl', 'Leave session')}</button></div>`, 'collab');
}

$('#modal').addEventListener('input', e => {
  if (ui.modal === 'collab' && e.target && e.target.id === 'collabName') {
    collab.name = String(e.target.value || '').trim().slice(0, 40);
    try { localStorage.setItem('fp_collab_name', collab.name); } catch (er) { }
    collabSendPresence(true);
    collabRefreshPeersDom();
  }
});
$('#modal').addEventListener('change', e => {
  if (ui.modal === 'collab' && e.target && e.target.id === 'clPersist') {
    const val = !!e.target.checked;
    collab.persist = val;
    collabSend({ type: 'set_persist', persist: val });
  }
});
$('#modal').addEventListener('click', e => {
  if (ui.modal !== 'collab') return;
  const flw = e.target.closest('[data-clfollow]');
  if (flw) {
    const pid = flw.dataset.clfollow;
    collab.followId = collab.followId === pid ? '' : pid;
    if (collab.followId && collab.peers.has(collab.followId)) {
      collabApplyFollow(collab.peers.get(collab.followId));
    }
    collabRefreshPeersDom();
    return;
  }
  const b = e.target.closest('[data-cl]');
  if (!b) return;
  const a = b.dataset.cl;
  if (a === 'start') collabStart();
  else if (a === 'join') {
    const parsed = collabParseJoinInput($('#collabJoinInp')?.value);
    if (!parsed) { toast(L('Geçerli bir oda linki veya kodu girin', 'Enter a valid room link or ID')); return; }
    collabJoin(parsed.roomId, { viewToken: parsed.viewToken, editKey: parsed.editKey });
  } else if (a === 'copy') {
    copyText($('#clUrl').value).then(ok => toast(ok ? L('Oda linki kopyalandı', 'Room link copied') : L('Kopyalanamadı', 'Could not copy')));
  } else if (a === 'copyview') {
    copyText($('#clViewUrl').value).then(ok => toast(ok ? L('Salt okunur link kopyalandı', 'View-only link copied') : L('Kopyalanamadı', 'Could not copy')));
  } else if (a === 'share') {
    navigator.share({ title: P.name, url: $('#clUrl').value }).catch(() => { });
  } else if (a === 'leave') {
    collabLeave(false);
  }
});

function collabBoot() {
  collabRenderUI();
  let qr = '', qv = '', qk = '';
  try {
    const sp = new URLSearchParams(location.search || '');
    qr = sp.get('room') || '';
    qv = sp.get('v') || '';
    qk = sp.get('k') || '';
  } catch (e) { }
  if (qr && /^[A-Za-z0-9_-]{6,64}$/.test(qr)) collabJoin(qr, { viewToken: qv, editKey: qk });
  window.addEventListener('online', () => {
    if (collab.room && !collab.closed && !collab.ws && collab.url) { collab.delay = 1500; collabConnect(collab.url); }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && collab.room && !collab.closed && !collab.ws && collab.url && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      collab.delay = 1500; collabConnect(collab.url);
    }
  });
  window.addEventListener('pagehide', () => {
    if (collab.ws) { collab.closed = true; try { collab.ws.close(1000); } catch (e) { } }
  });
}

