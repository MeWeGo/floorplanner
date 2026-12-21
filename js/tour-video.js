'use strict';

/* ---------- 3B gezinti videosu ---------- */
const vidMimes = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];
let vid = null;

const vidWaitMax = 5; // s: kodlayıcıdan ilk veri bu sürede gelmezse sıradaki biçime geçilir
const vidBad = new Set(); // bu oturumda veri üretmeyen biçimler (dolu / eksik donanım kodlayıcı)
function vidMime(rec = (typeof window !== 'undefined' ? window.MediaRecorder : undefined)) {
  if (!rec || typeof rec.isTypeSupported !== 'function') return '';
  return vidMimes.find(m => { if (vidBad.has(m)) return false; try { return rec.isTypeSupported(m); } catch (_) { return false; } }) || '';
}
const vidExt = mime => (/^video\/mp4\b/i.test(String(mime || '')) ? 'mp4' : 'webm');

const vidSmooth = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
function vidPolyArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    s += p.x * q.y - q.x * p.y;
  }
  return Math.abs(s) / 2;
}
function vidInPoly(p, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if (((pts[i].y > p.y) !== (pts[j].y > p.y)) && (p.x < (pts[j].x - pts[i].x) * (p.y - pts[i].y) / (pts[j].y - pts[i].y) + pts[i].x)) c = !c;
  }
  return c;
}
function vidSegDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function vidWallClear(p, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = vidSegDist(p, pts[i], pts[(i + 1) % pts.length]);
    if (d < best) best = d;
  }
  return best;
}
// ışın (p, u) boyunca çokgenin içinde kalınan en büyük mesafe
function vidRayPolyDist(p, ux, uy, pts) {
  let minT = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], ex = b.x - a.x, ey = b.y - a.y;
    const denom = ux * ey - uy * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const qx = a.x - p.x, qy = a.y - p.y;
    const t = (qx * ey - qy * ex) / denom, s = (qx * uy - qy * ux) / denom;
    if (t > 1e-6 && s >= -1e-6 && s <= 1 + 1e-6 && t < minT) minT = t;
  }
  return minT === Infinity ? 0 : minT;
}
// çokgenden ve duvar payından çıkmadan ileri kayma mesafesi (en çok 60 cm)
function vidMaxDolly(p, ux, uy, pts, minClear, maxDist = 60) {
  const rayD = vidRayPolyDist(p, ux, uy, pts);
  const limit = Math.min(maxDist, Math.max(0, rayD - Math.max(20, minClear)));
  for (let step = 12; step >= 0; step--) {
    const d = limit * step / 12;
    let ok = true;
    for (let k = 1; k <= 6; k++) {
      const q = { x: p.x + ux * (d * k / 6), y: p.y + uy * (d * k / 6) };
      if (!vidInPoly(q, pts) || vidWallClear(q, pts) < minClear - 1e-6) { ok = false; break; }
    }
    if (ok) return d;
  }
  return 0;
}
function vidPickRooms(rooms) {
  const list = [];
  for (const r of rooms || []) {
    if (!r || !Array.isArray(r.pts) || r.pts.length < 3) continue;
    const area = (+r.area > 0 ? +r.area : vidPolyArea(r.pts));
    if (area < 30000) continue; // en az 3 m²
    list.push({ ...r, area, elev: +r.elev || 0 });
  }
  list.sort((a, b) => (Math.abs(a.elev - b.elev) > 0.5 ? a.elev - b.elev : b.area - a.area));
  return list.slice(0, 12);
}
function vidRoomShot(r) {
  const pts = r.pts, n = pts.length, eyeY = (+r.elev || 0) + 160;
  // en uzun kenarın açısına hizalı çerçevede aday noktalar üret (eğik ince koridorları da yakalar)
  let ang0 = 0, maxEdge = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > maxEdge) { maxEdge = l; ang0 = Math.atan2(b.y - a.y, b.x - a.x); }
  }
  const ux0 = Math.cos(ang0), uy0 = Math.sin(ang0), vx0 = -uy0, vy0 = ux0;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  let cx = 0, cy = 0;
  for (const p of pts) {
    const u = p.x * ux0 + p.y * uy0, v = p.x * vx0 + p.y * vy0;
    if (u < u0) u0 = u; if (u > u1) u1 = u;
    if (v < v0) v0 = v; if (v > v1) v1 = v;
    cx += p.x / n; cy += p.y / n;
  }
  const raw = [{ x: cx, y: cy }];
  const du = u1 - u0, dv = v1 - v0, N = 15;
  for (let iu = 0; iu < N; iu++) {
    const u = u0 + du * (iu + 0.5) / N;
    raw.push({ x: ux0 * u + vx0 * ((v0 + v1) / 2), y: uy0 * u + vy0 * ((v0 + v1) / 2) });
    for (let iv = 0; iv < N; iv++) {
      const v = v0 + dv * (iv + 0.5) / N;
      raw.push({ x: ux0 * u + vx0 * v, y: uy0 * u + vy0 * v });
    }
  }
  for (let iv = 0; iv < N; iv++) {
    const v = v0 + dv * (iv + 0.5) / N;
    raw.push({ x: ux0 * ((u0 + u1) / 2) + vx0 * v, y: uy0 * ((u0 + u1) / 2) + vy0 * v });
  }
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 1) continue;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
    for (const off of [24, 48, -24, -48]) raw.push({ x: mx + nx * off, y: my + ny * off });
  }
  const inside = [];
  for (const p of raw) {
    if (!vidInPoly(p, pts)) continue;
    inside.push({ x: p.x, y: p.y, clear: vidWallClear(p, pts) });
  }
  if (!inside.length) {
    const fb = pts[0];
    return { dur: 4.5, at: () => ({ p: [fb.x, eyeY, fb.y], t: [fb.x + 100, eyeY - 15, fb.y] }) };
  }
  let maxClear = 0;
  for (const p of inside) if (p.clear > maxClear) maxClear = p.clear;
  const reqClear = maxClear >= 45 ? 45 : maxClear * 0.7;
  const cands = inside.filter(p => p.clear >= reqClear);
  let best = null, bestScore = -Infinity;
  for (const p of cands) {
    for (let k = 0; k < 16; k++) {
      const th = ang0 + k * (Math.PI / 8), dx = Math.cos(th), dy = Math.sin(th);
      const s0 = vidRayPolyDist(p, dx, dy, pts);
      if (s0 < 15) continue;
      const sL = vidRayPolyDist(p, Math.cos(th - 0.35), Math.sin(th - 0.35), pts);
      const sR = vidRayPolyDist(p, Math.cos(th + 0.35), Math.sin(th + 0.35), pts);
      const base = s0 + 0.5 * Math.min(sL, sR) + Math.min(p.clear, 100) * 1.2;
      if (base + 120 <= bestScore) continue;
      const dolly = vidMaxDolly(p, dx, dy, pts, reqClear, 60);
      const score = base + dolly * 2;
      if (score > bestScore) { bestScore = score; best = { p, th, dolly, sight: s0 }; }
    }
  }
  if (!best) {
    let p = inside[0];
    for (const q of inside) if (q.clear > p.clear) p = q;
    best = { p, th: ang0, dolly: 0, sight: 120 };
  }
  const p0 = best.p, baseYaw = best.th, ux = Math.cos(baseYaw), uy = Math.sin(baseYaw);
  const dolly = best.dolly, look = Math.max(120, Math.min(400, best.sight * 0.6));
  const panHalf = 25 * Math.PI / 180; // toplam ~50 derece tarama
  return {
    dur: 4.5,
    at(u) {
      const s = vidSmooth(u);
      const px = p0.x + ux * dolly * s, py = p0.y + uy * dolly * s;
      const yaw = baseYaw + (s - 0.5) * 2 * panHalf;
      return {
        p: [px, eyeY, py],
        t: [px + Math.cos(yaw) * look, eyeY - 15, py + Math.sin(yaw) * look],
      };
    },
  };
}
function vidShots(kind, info) {
  const fit = (info && info.fit) || {};
  const cx = +fit.cx || 0, cz = +fit.cz || 0;
  const w = Math.max(0, +fit.w || 0), d = Math.max(0, +fit.d || 0), h = Math.max(0, +fit.h || 0);
  const span = Math.max(w, d), rad = span * 1.05 + 350, camY = h + span * 0.45 + 150, tgtY = h * 0.4;
  const a0 = Math.PI / 4; // güneydoğu (+x, +z)
  if (kind === 'orbit') {
    return [{
      dur: 14,
      at(u) {
        const a = a0 + 2 * Math.PI * Math.max(0, Math.min(1, u));
        return { p: [cx + rad * Math.cos(a), camY, cz + rad * Math.sin(a)], t: [cx, tgtY, cz] };
      },
    }];
  }
  if (kind === 'rooms') {
    const out = [{
      dur: 5,
      at(u) {
        const a = a0 + (Math.PI / 2) * vidSmooth(u);
        return { p: [cx + rad * Math.cos(a), camY, cz + rad * Math.sin(a)], t: [cx, tgtY, cz] };
      },
    }];
    for (const r of vidPickRooms(info && info.rooms)) out.push(vidRoomShot(r));
    return out;
  }
  return [];
}

function vidInfo() {
  const hasFit = typeof T3 !== 'undefined' && T3 && T3.fit;
  let cx = 0, cz = 0, w = 800, d = 600;
  if (hasFit) {
    cx = +T3.fit.cx || 0; cz = +T3.fit.cz || 0;
    w = (T3.fit.x0 != null && T3.fit.x1 != null) ? Math.max(0, T3.fit.x1 - T3.fit.x0) : (+T3.fit.sz || 800);
    d = (T3.fit.z0 != null && T3.fit.z1 != null) ? Math.max(0, T3.fit.z1 - T3.fit.z0) : (+T3.fit.sz || 800);
  } else if (typeof P !== 'undefined' && P && P.floors) {
    let all = null;
    for (const f of P.floors) {
      if (typeof v3dShown === 'function' && !v3dShown(f)) continue;
      const b = typeof contentBounds === 'function' ? contentBounds(f) : null;
      if (b) all = all ? { x0: Math.min(all.x0, b.x0), y0: Math.min(all.y0, b.y0), x1: Math.max(all.x1, b.x1), y1: Math.max(all.y1, b.y1) } : b;
    }
    if (all) { cx = (all.x0 + all.x1) / 2; cz = (all.y0 + all.y1) / 2; w = Math.max(0, all.x1 - all.x0); d = Math.max(0, all.y1 - all.y0); }
  }
  let h = 0;
  const rooms = [];
  if (typeof P !== 'undefined' && P && P.floors) {
    P.floors.forEach((f0, i) => {
      if (typeof v3dShown === 'function' && !v3dShown(f0)) return;
      const f = typeof visFloor === 'function' ? visFloor(f0, false, true) : f0;
      const e = typeof v3dElev === 'function' ? v3dElev(i) : 0;
      const fh = typeof floorH === 'function' ? floorH(f0) : (+f0.wallH || +P.wallH || 270);
      if (e + fh > h) h = e + fh;
      for (const r of (f && f.rooms) || []) {
        if (!r || !Array.isArray(r.pts) || r.pts.length < 3) continue;
        const area = typeof polyArea === 'function' ? polyArea(r.pts) : vidPolyArea(r.pts);
        const c = typeof polyCentroid === 'function' ? polyCentroid(r.pts) : r.pts[0];
        const zOff = typeof surfSloped === 'function' && surfSloped(r) ? surfZAt(r, c.x, c.y) : 0;
        rooms.push({ name: r.name || '', pts: r.pts.map(p => ({ x: +p.x, y: +p.y })), elev: e + zOff, area });
      }
    });
  }
  if (!(h > 0)) h = (hasFit && +T3.fit.elev > 0 ? +T3.fit.elev : 0) + ((typeof P !== 'undefined' && P && +P.wallH) || 270);
  return { fit: { cx, cz, w, d, h }, rooms };
}

function vidFmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
const vidVec = v => (v ? { x: v.x, y: v.y, z: v.z } : { x: 0, y: 0, z: 0 });
const vidSetVec = (dst, src) => {
  if (!dst || !src) return;
  if (typeof dst.set === 'function') dst.set(src.x, src.y, src.z);
  else { dst.x = src.x; dst.y = src.y; dst.z = src.z; }
};

function vidPillMake(guided, totalDur) {
  const el = document.createElement('div');
  el.id = 'vidPill';
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:absolute;top:12px;left:50%;transform:translateX(-50%);z-index:20;display:flex;align-items:center;gap:8px;padding:5px 10px 5px 12px;border-radius:999px;background:var(--panel);color:var(--text);border:1px solid var(--line);box-shadow:0 8px 24px rgba(0,0,0,.32);font-size:12px;font-variant-numeric:tabular-nums';
  const dot = document.createElement('span');
  dot.setAttribute('aria-hidden', 'true');
  dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:var(--danger);flex-shrink:0';
  const tm = document.createElement('span');
  tm.textContent = guided ? `00:00 / ${vidFmtTime(totalDur)}` : '00:00';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn sm';
  btn.style.cssText = 'background:var(--danger);color:#fff;border-color:var(--danger);border-radius:999px;padding:2px 10px';
  btn.textContent = L('Durdur', 'Stop');
  btn.setAttribute('aria-label', L('Kaydı durdur (Esc)', 'Stop recording (Esc)'));
  btn.onclick = () => vidStop(true);
  el.append(dot, tm, btn);
  const host = (typeof $ === 'function' ? $('#stage') : null) || document.body;
  host.appendChild(el);
  return { el, tm };
}

function vidCleanup(st) {
  if (!st || st.cleaned) return;
  st.cleaned = true;
  if (vid === st) vid = null;
  if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
  if (st.pill && st.pill.el) { st.pill.el.remove(); st.pill.el = null; }
  if (st.onKey && typeof window !== 'undefined') window.removeEventListener('keydown', st.onKey, true);
  if (st.onVis && typeof document !== 'undefined') document.removeEventListener('visibilitychange', st.onVis);
  if (typeof T3 !== 'undefined' && T3) {
    if (T3.r && st.dprHooked) {
      if (st.hasOwnPr) T3.r.setPixelRatio = st.origSetPr; else delete T3.r.setPixelRatio;
      if (st.hasOwnSz) T3.r.setSize = st.origSetSz; else delete T3.r.setSize;
    }
    if (typeof resetNavDpr3D === 'function') resetNavDpr3D();
    if (st.guided) {
      if (T3.ctl) {
        T3.ctl.enabled = st.ctlEnabled;
        T3.ctl.maxPolarAngle = st.maxPolar != null ? st.maxPolar : (typeof ORBIT_MAX_POLAR !== 'undefined' ? ORBIT_MAX_POLAR : Math.PI / 2.02);
      }
      if (st.ortho && typeof setProjection === 'function') setProjection(true);
      if (T3.cam && T3.ctl) {
        vidSetVec(T3.cam.position, st.camPos);
        vidSetVec(T3.ctl.target, st.camTarget);
        if (typeof T3.cam.lookAt === 'function') T3.cam.lookAt(T3.ctl.target);
        if (typeof T3.ctl.update === 'function') T3.ctl.update();
        if (st.ortho && typeof fitOrtho === 'function') fitOrtho();
        if (!ui.view3d && T3.lastCam) {
          vidSetVec(T3.lastCam.pos, st.camPos);
          vidSetVec(T3.lastCam.target, st.camTarget);
        }
      }
      if (st.walk) {
        T3.walk = { ...st.walk, drag: null };
        T3.walkSaved = st.walkSaved ? { pos: new THREE.Vector3(st.walkSaved.pos.x, st.walkSaved.pos.y, st.walkSaved.pos.z), target: new THREE.Vector3(st.walkSaved.target.x, st.walkSaved.target.y, st.walkSaved.target.z) } : null;
        if (T3.ortho && typeof setProjection === 'function') { T3.orthoAfterWalk = true; setProjection(false); }
        if (T3.ctl) { T3.ctl.enabled = false; T3.ctl.maxPolarAngle = Math.PI; }
        if (typeof applyWalkCam === 'function') applyWalkCam();
        if (typeof syncWalkUI === 'function') syncWalkUI();
        if (typeof collabSendPresence === 'function') collabSendPresence(true);
      }
      if (st.cut3d) {
        ui.cut3d = true;
        T3.cutDirty = true;
        if (ui.view3d && typeof updateCutaway3D === 'function') updateCutaway3D(true);
      }
    }
    if (st.restoreLive && ui.live3d && typeof setLive3D === 'function') setLive3D(false);
    if (typeof req3D === 'function') req3D();
  }
}

function vidFinish(st) {
  if (!st || st.finished) return;
  st.finished = true;
  if (st.stopTimer) { clearTimeout(st.stopTimer); st.stopTimer = 0; }
  vidCleanup(st);
  if (st.stream && !st.tracksStopped && typeof st.stream.getTracks === 'function') {
    st.tracksStopped = true;
    for (const tr of st.stream.getTracks()) try { tr.stop(); } catch (_) {}
  }
  if (!st.save || st.failed) return;
  const blob = new Blob(st.chunks || [], { type: st.mime || 'video/webm' });
  if (!blob.size) {
    toast(L('Video kaydedilemedi (boş kayıt)', 'Video could not be saved (empty recording)'));
    return;
  }
  const ext = vidExt(st.mime);
  const base = fname(ext).replace(new RegExp('\\.' + ext + '$'), '');
  download(base + L('-tur', '-tour') + '.' + ext, blob);
  const mb = (blob.size / (1024 * 1024)).toFixed(1);
  toast(L(`🎥 Video indirildi (${mb} MB)`, `🎥 Video downloaded (${mb} MB)`));
}

function vidStop(save = true) {
  const st = vid;
  if (!st || st.stopping) return;
  st.stopping = true;
  st.save = !!save;
  vidCleanup(st);
  const rec = st.rec;
  if (!rec || rec.state === 'inactive') { vidFinish(st); return; }
  try {
    st.stopTimer = setTimeout(() => vidFinish(st), 12000); // emniyet: kodlayıcı yavaş açılan makinede son parça geç gelir, erken bitirmek boş dosya verir
    rec.stop();
  } catch (_) {
    vidFinish(st);
  }
}

function vidRecord(kind) {
  if (vid) { toast(L('Zaten bir video kaydı devam ediyor', 'A video recording is already in progress')); return; }
  const mime = vidMime();
  const hasCap = typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  const cv = typeof T3 !== 'undefined' && T3 && T3.r && T3.r.domElement;
  if (!mime || !hasCap || !cv || typeof cv.captureStream !== 'function') {
    toast(L('Bu tarayıcıda video kaydı desteklenmiyor', 'Video recording is not supported in this browser'));
    return;
  }
  if (!ui.view3d) { toast(L('Video kaydı için 3B görünüm gerekli', '3D view is required to record video')); return; }
  if (kind !== 'orbit' && kind !== 'rooms' && kind !== 'free') return;

  const guided = kind === 'orbit' || kind === 'rooms';
  const shots = guided ? vidShots(kind, vidInfo()) : [];
  const totalDur = shots.reduce((s, x) => s + x.dur, 0);
  if (guided && !(totalDur > 0)) return;

  // seçim çerçevesi ve boyut okları kayda girmesin
  sel = [];
  if (typeof refresh === 'function') refresh();
  if (typeof refreshSel3D === 'function') refreshSel3D();
  if (typeof resetNavDpr3D === 'function') resetNavDpr3D();

  const st = {
    kind, guided, shots, totalDur, mime,
    chunks: [], elapsed: 0, lastSec: -1, paused: false, lastTick: performance.now(),
    raf: 0, finishing: false, finFrames: 0, restoreLive: false,
  };

  if (T3.r && typeof T3.r.setPixelRatio === 'function' && typeof T3.r.setSize === 'function') {
    st.dprHooked = true;
    st.hasOwnPr = Object.prototype.hasOwnProperty.call(T3.r, 'setPixelRatio');
    st.hasOwnSz = Object.prototype.hasOwnProperty.call(T3.r, 'setSize');
    st.origSetPr = T3.r.setPixelRatio;
    st.origSetSz = T3.r.setSize;
    T3.r.setPixelRatio = () => {};
    T3.r.setSize = () => {};
  }

  if (guided) {
    st.walk = T3.walk ? { ...T3.walk } : null;
    st.walkSaved = T3.walkSaved ? { pos: vidVec(T3.walkSaved.pos), target: vidVec(T3.walkSaved.target) } : null;
    if (T3.walk && typeof exitWalk === 'function') exitWalk(false);
    st.ortho = !!T3.ortho;
    if (st.ortho && typeof setProjection === 'function') setProjection(false);
    st.camPos = vidVec(T3.cam.position);
    st.camTarget = vidVec(T3.ctl.target);
    st.cut3d = !!ui.cut3d;
    if (st.cut3d) {
      ui.cut3d = false;
      if (typeof restoreCutaway3D === 'function') restoreCutaway3D();
      if (typeof req3D === 'function') req3D();
    }
    st.ctlEnabled = T3.ctl.enabled;
    st.maxPolar = T3.ctl.maxPolarAngle;
    T3.ctl.enabled = false;
    T3.ctl.maxPolarAngle = Math.PI; // göz hizasında yukarı bakış kırpılmasın
    if (typeof T3.ctl.update === 'function') T3.ctl.update();
  }

  vid = st;
  let stream;
  const makeRec = m => {
    const Rec = (typeof window !== 'undefined' && window.MediaRecorder) || MediaRecorder, r = new Rec(stream, { mimeType: m, videoBitsPerSecond: 12e6 });
    st.mime = m; st.rec = r; st.chunks = []; st.ready = false;
    r.ondataavailable = e => { if (st.rec === r && e.data && e.data.size > 0) { st.chunks.push(e.data); st.ready = true; } };
    r.onerror = () => {
      if (st.rec !== r) return;
      st.failed = true;
      toast(L('Video kaydı başarısız oldu', 'Video recording failed'));
      vidStop(false);
    };
    r.onstop = () => { if (st.rec === r) vidFinish(st); };
    return r;
  };
  try {
    stream = cv.captureStream(30);
    makeRec(mime);
  } catch (_) {
    if (stream && typeof stream.getTracks === 'function') for (const tr of stream.getTracks()) try { tr.stop(); } catch (_) {}
    vidCleanup(st);
    toast(L('Video kaydı başlatılamadı', 'Could not start video recording'));
    return;
  }
  st.stream = stream;

  st.pill = vidPillMake(guided, totalDur);
  st.onKey = e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    vidStop(true);
  };
  st.onVis = () => {
    if (st.cleaned || st.stopping) return;
    if (typeof document !== 'undefined' && document.hidden) {
      if (!st.paused) {
        st.paused = true;
        if (st.rec && st.rec.state === 'recording' && typeof st.rec.pause === 'function') try { st.rec.pause(); } catch (_) {}
      }
    } else if (st.paused) {
      st.paused = false;
      st.lastTick = performance.now();
      if (st.rec && st.rec.state === 'paused' && typeof st.rec.resume === 'function') try { st.rec.resume(); } catch (_) {}
    }
  };
  window.addEventListener('keydown', st.onKey, true);
  document.addEventListener('visibilitychange', st.onVis);

  const applyPose = tSec => {
    let rem = Math.max(0, Math.min(st.totalDur, tSec)), shot = st.shots[st.shots.length - 1], u = 1;
    for (let i = 0; i < st.shots.length; i++) {
      const s = st.shots[i];
      if (rem <= s.dur || i === st.shots.length - 1) {
        shot = s;
        u = s.dur > 0 ? Math.max(0, Math.min(1, rem / s.dur)) : 1;
        break;
      }
      rem -= s.dur;
    }
    const pose = shot.at(u);
    T3.cam.position.set(pose.p[0], pose.p[1], pose.p[2]);
    T3.ctl.target.set(pose.t[0], pose.t[1], pose.t[2]);
    if (typeof T3.cam.lookAt === 'function') T3.cam.lookAt(T3.ctl.target);
    if (typeof req3D === 'function') req3D();
  };

  if (guided) applyPose(0);
  try {
    st.rec.start(250);
  } catch (_) {
    if (stream && typeof stream.getTracks === 'function') for (const tr of stream.getTracks()) try { tr.stop(); } catch (_) {}
    vidCleanup(st);
    toast(L('Video kaydı başlatılamadı', 'Could not start video recording'));
    return;
  }

  const tick = () => {
    if (st.cleaned || st.stopping) return;
    if (!ui.view3d || !T3) { vidStop(true); return; }
    if (typeof document !== 'undefined' && document.hidden) {
      if (!st.paused) st.onVis();
      st.raf = requestAnimationFrame(tick);
      return;
    }
    if (st.paused) st.onVis();
    const now = performance.now(), dt = Math.max(0, (now - st.lastTick) / 1000);
    st.lastTick = now;
    if (st.finishing) {
      if (!T3.dirty || ++st.finFrames >= 3) { vidStop(true); return; }
      st.raf = requestAnimationFrame(tick);
      return;
    }
    // ilk veri gelene kadar kamera başlangıçta bekler: kodlayıcı geç açılırsa turun başı kaybolmaz
    if (!st.ready && (st.waited = (st.waited || 0) + dt) < vidWaitMax) { if (guided) applyPose(0); else if (typeof req3D === 'function') req3D(); st.raf = requestAnimationFrame(tick); return; }
    if (!st.ready && !st.gaveUp) {
      vidBad.add(st.mime); const next = vidMime(), old = st.rec;
      if (next) try { makeRec(next); st.rec.start(250); st.waited = 0; try { old.stop(); } catch (_) {} st.raf = requestAnimationFrame(tick); return; } catch (_) { st.rec = old; }
      st.gaveUp = true; // başka biçim yok: yine de sürdür
    }
    st.elapsed += dt;
    const secShown = Math.floor(st.elapsed);
    if (secShown !== st.lastSec) {
      st.lastSec = secShown;
      if (st.pill && st.pill.tm) st.pill.tm.textContent = guided ? `${vidFmtTime(Math.min(st.elapsed, st.totalDur))} / ${vidFmtTime(st.totalDur)}` : vidFmtTime(st.elapsed);
    }
    if (guided) {
      if (st.elapsed >= st.totalDur) { applyPose(st.totalDur); st.finishing = true; st.finFrames = 0; }
      else applyPose(st.elapsed);
    }
    st.raf = requestAnimationFrame(tick);
  };
  st.raf = requestAnimationFrame(tick);
}

function vidModal() {
  const rooms = vidPickRooms(vidInfo().rooms), n = rooms.length;
  const dur = 5 + n * 4.5, durTxt = dur % 1 ? dur.toFixed(1) : String(dur);
  const cardCss = 'text-align:left;display:flex;flex-direction:column;gap:4px';
  const roomsDesc = n
    ? L(`${n} oda · ${durTxt} sn`, `${n} ${n === 1 ? 'room' : 'rooms'} · ${durTxt} s`)
    : L('En az 3 m² oda yok', 'No rooms of at least 3 m²');
  openModal(
    `<h2>🎥 ${L('3B gezinti videosu', '3D tour video')} <button class="btn sm" data-close>✕</button></h2>` +
    `<div class="cards">` +
    `<button type="button" class="card" data-vid="orbit" style="${cardCss}"><span style="font-size:24px;line-height:1.1" aria-hidden="true">🔄</span><b>${L('Çevresinde dön', 'Turn around the building')}</b><span class="muted">${L('360° dış tur · 14 sn', '360° exterior turn · 14 s')}</span></button>` +
    `<button type="button" class="card" data-vid="rooms" style="${cardCss}${n ? '' : ';opacity:.45;cursor:not-allowed'}"${n ? '' : ' disabled'}><span style="font-size:24px;line-height:1.1" aria-hidden="true">🚪</span><b>${L('Oda oda gez', 'Room by room')}</b><span class="muted">${roomsDesc}</span></button>` +
    `<button type="button" class="card" data-vid="free" style="${cardCss}"><span style="font-size:24px;line-height:1.1" aria-hidden="true">🎥</span><b>${L('Ben gezerken kaydet', 'Record while I move')}</b><span class="muted">${L('Kamerayı siz yönlendirin', 'Move the camera yourself')}</span></button>` +
    `</div>` +
    `<label style="display:flex;align-items:center;gap:6px;margin-top:12px;font-size:12px;cursor:pointer"><input type="checkbox" id="vidLiveChk" checked> <span>${L('Kayıt için canlı gerçekçi görünümü (🌤) aç', 'Turn on live realistic view (🌤) for the recording')}</span></label>` +
    `<p class="muted" style="margin:8px 0 0;font-size:11px">${L('Video bu tarayıcıda oluşturulur, hiçbir yere yüklenmez; en güzel sonuç için canlı gerçekçi görünüm (🌤) önerilir.', 'The video is created in this browser and nothing is uploaded; live realistic view (🌤) gives the nicest result.')}</p>`,
    'video'
  );
  $('#modal').querySelectorAll('[data-vid]').forEach(b => b.onclick = () => {
    if (b.disabled) return;
    const kind = b.dataset.vid, chk = $('#vidLiveChk'), wantLive = !!(chk && chk.checked);
    closeModal();
    with3D(() => {
      const restoreLive = wantLive && !ui.live3d;
      if (restoreLive && typeof setLive3D === 'function') setLive3D(true);
      vidRecord(kind);
      if (vid) vid.restoreLive = restoreLive;
      else if (restoreLive && typeof setLive3D === 'function') setLive3D(false);
    });
  });
}
