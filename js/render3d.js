'use strict';

/* ---------- 3B render (PNG) ----------
   The 3D view is a live WebGL canvas, so the only honest "export" is a capture
   of the current camera. The renderer is created without preserveDrawingBuffer,
   which means the drawing buffer is discarded once the task yields — therefore
   render() and toDataURL() must stay in ONE synchronous block. Do not make this
   async, and never split the two lines. */

/** How much to oversample a w×h viewport: 2×–3×, capped by side and by pixels.
    Never downscales below 1× — a viewport is never shrunk just to hit a cap. */
function shot3DScale(w, h, maxSide = 3840, maxPixels = 12e6) {
  const side = Math.max(1, w, h);
  const ideal = Math.max(2, Math.min(3, maxSide / side));
  return Math.max(1, Math.min(ideal, maxSide / side, Math.sqrt(maxPixels / (w * h))));
}


/** PNG data URL of the current camera, oversampled. '' when 3D is not running. */
function render3DDataUrl(scale) {
  if (!ui.view3d || !T3 || !T3.r) return '';
  resetNavDpr3D();
  restoreCutaway3D();
  const { r, scene, cam, ctl } = T3, el = $('#v3d');
  const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
  const k = scale || shot3DScale(w, h);
  const oldRatio = r.getPixelRatio();
  let url = '';
  try {
    ctl.update();
    scene.updateMatrixWorld(true);
    r.setPixelRatio(1);                                  // the ratio would multiply the target size
    r.setSize(Math.round(w * k), Math.round(h * k), false); // false: the canvas stays visually the same
    setCamAspect(cam, w / h);
    r.render(scene, cam);
    url = r.domElement.toDataURL('image/png');            // same task — the buffer is not preserved
  } finally {
    r.setPixelRatio(oldRatio);
    resize3D();                                           // back to the on-screen size + aspect
    markScene3D();
    if (ui.cut3d) { T3.cutDirty = true; req3D(); }
    if (ui.view3d && T3.run) r.render(scene, cam);
  }
  return url;
}

/* ---------- 3B yüksek kaliteli render ----------
   A viewport capture is still a screenshot: one sample, the live shadow map,
   whatever MSAA the browser gives. A render is built from many samples:

     1. a bigger drawing buffer (up to 4096 px / 9 MP),
     2. N sub-pixel jittered passes averaged together — this is real
        anti-aliasing, and it also smooths shadow edges,
     3. a temporary 4096² shadow map with a frustum tightened to the plan, so
        contact shadows stop looking mushy.

   The accumulation uses gl.readPixels(), not toDataURL(): pixels come back
   synchronously, so frames can be averaged and the UI can breathe between
   passes. Everything is restored in a finally block. */

/** Halton sequence (2,3) — a cheap low-discrepancy jitter pattern. */
function halton(i, base) {
  let f = 1, r = 0, n = i;
  while (n > 0) { f /= base; r += f * (n % base); n = Math.floor(n / base); }
  return r;
}

const nextFrame = () => new Promise(r => setTimeout(r, 0));

/** Shadow-casting directional lights of the scene. */
/* ---------- 3B aydınlatma (#121) ----------
   Sabit ışık havuzu: T3.fix = 8 nokta + 4 spot ışık, bir kez kurulur. Sahnedeki ışık sayısı değişince bütün malzemeler yeniden
   derlenir (#106); havuz sayıyı sabit tutar, armatürler havuza sıralanarak atanır (fixRank: parlaklık / uzaklık, yürüyenin / etkin
   katın armatürleri öne). Havuzun dışında kalanlar da ampul (ember), hale (sprite) ve zemin ışık lekesiyle "yanık" görünür.
   T3.fixList = build3D'de toplanan armatürler { o, fidx, on, kind, lm, col, beam, x, y, z } (y = ışığın çıktığı dünya kotu). */
const FIX_PTS = 8, FIX_SPOTS = 6;
/* Lamba gölgeleri (#128): en etkili 4 armatür GÖLGE DÜŞÜREN SPOT ışıklarıdır (havuzun ilk 4 spotu; spot armatür kendi ışık
   açısıyla, diğerleri 80°'lik aşağı bakan geniş koni olarak) — böylece duvar ışığı keser. Gölgeli ışık sayısı hiç değişmez
   (malzeme yeniden derlenmez). Nokta ışık gölgesi kullanılmaz: r128'de nokta ışık gölgesi açıkken güneş ışığı da kayboluyor
   (yazılım GPU'da ölçüldü), spot gölgesi sorunsuz. Gölge haritaları her karede değil, yalnızca bir şey değişince çizilir
   (renderer.shadowMap.autoUpdate = false + markShadows()). El feneri gölgesiz son spot yuvasıdır. Büyük planlarda (det kapalı) lamba gölgesi yok. */
const FIX_SHADOWS = 4, FIX_WIDE = 80;
/* Gölgeli yuva yalnızca ışığı aşağı veren armatüre: spot, otomatik oda ışığı, tavan / duvar armatürü, en az 1 m yukarıdaki
   ayaklı / masa lambası (abajur ışığı aşağı verir), ve FIX_SHADOW_MINH üstündeki diğerleri (bollard, mobilya ampul parçası).
   Yere yakın lamba (saksıdaki top ampul, yere konmuş lamba) 80°'lik aşağı koniye girince ışığı yere gömülür, üstündeki ağaç /
   tavan kararırdı; yürürken yuvası değiştikçe sahne aydınlanıp kararıyordu. Bunlar her yöne yayan nokta ışık olarak kalır. */
const FIX_SHADOW_MINH = 140;
function fixShadowOk(e) {
  if (e.kind === 'spot' || e.auto || !Number.isFinite(e.fy)) return true;
  const d = !e.part && e.o && LIGHT_DEFS[e.o.type];
  if (d && (d.mount === 'ceil' || d.mount === 'wall')) return true;
  return e.y - e.fy >= (d && e.o.type !== 'bollard' ? 100 : FIX_SHADOW_MINH);
}
// armatürün yeniden kurulumlarda değişmeyen anahtarı (build3D girişleri her seferinde yeni nesnedir)
function fixKey(e) { return e ? (e.o ? e.o.id : (e.id || 'a' + e.fidx)) + '@' + Math.round(e.x) + ',' + Math.round(e.y) + ',' + Math.round(e.z) : ''; }
// yürürken havuz bir yuvayı başka lambaya verince ışık anında atlamaz: eskisi söner, yenisi yanar (s)
const FIX_FADE = 0.35;
function markShadows() { if (T3 && T3.r && T3.r.shadowMap) { T3.r.shadowMap.needsUpdate = true; req3D(); } }
// gölgeli yuvalar: det açıkken açılır; değişince bir kez derleme (yalnızca detay seviyesi değişince)
function fixShadowSlots(on, res = 512) {
  const pool = T3.fix; if (!pool) return;
  pool.spots.forEach((l, i) => {
    const c = on && i < FIX_SHADOWS;
    if (l.castShadow !== c) l.castShadow = c;
    if (c) {
      if (l.shadow.mapSize.x !== res || l.shadow.mapSize.y !== res) { l.shadow.mapSize.set(res, res); if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; } }
      l.shadow.bias = -0.0015; l.shadow.normalBias = 2; l.shadow.camera.near = 5;
    }
  });
}
// gölgeli yuvalara gidecek armatürler: türüne bakmadan en etkili n (sıralama fixRank ile aynı skor)
function fixShadowPick(list, focus, n) { return list.filter(e => e.on && fixShadowOk(e)).map(e => [fixScore(e, focus), e]).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]); }
// yapışkan gölge yuvaları: önceki yuvadaki lamba hâlâ en iyi n içindeyse (1.35× histerezis) AYNI yuvada kalır → gereksiz gölge çizimi olmaz
function fixShadowAssign(list, focus, n, prev = []) {
  const prevSet = new Set(prev.filter(Boolean).map(fixKey)); // anahtarla: yeniden kurulumdan sonra da yapışkan
  const win = list.filter(e => e.on && fixShadowOk(e)).map(e => [fixScore(e, focus) * (prevSet.has(fixKey(e)) ? 1.35 : 1), e]).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
  const byKey = new Map(win.map(e => [fixKey(e), e])), slots = Array(n).fill(null), placed = new Set();
  for (let i = 0; i < n; i++) { const w = prev[i] && byKey.get(fixKey(prev[i])); if (w) { slots[i] = w; placed.add(w); } }
  let wi = 0;
  for (let i = 0; i < n; i++) if (!slots[i]) {
    while (wi < win.length && placed.has(win[wi])) wi++;
    if (wi < win.length) { slots[i] = win[wi]; placed.add(win[wi]); wi++; }
  }
  return slots;
}

// parlaklık → Three ışık şiddeti + menzil (eski ışık modu: şiddet kaynakta, menzilde sıfıra iner); tek eşleme
function lmToThree(lm) { const v = Math.max(100, Math.min(10000, +lm || 800)); return { i: Math.sqrt(v / 800), d: Math.round(300 + 9 * Math.sqrt(v)) }; } // 800 lm = 1: gerçek ışık zemini belirgin aydınlatır (#128)
// ışığın çıktığı yükseklik (eşyanın tabanından, cm)
function fixAnchor(o) {
  const h = +o.h || 0;
  switch (o.type) { case 'pendant': return h * 0.12; case 'chandelier': return h * 0.3 + 7; case 'sconce': case 'wallOut': return h * 0.5; case 'floorLamp': return h - 15; case 'tableLamp': return h * 0.8; case 'bollard': return h - 8; case 'streetLamp': return h - 30; default: return 0; }
}
// gündüz ışıklar varsayılan kapalıdır: gece / alacakaranlıkta (alt < 6) ya da kullanıcı gündüz ışıklarını açtıysa (ui.dayLights) yanar
function lightsActive3D(alt) {
  if (ui.dayLights) return true;
  if (alt !== undefined) return +alt < 6;
  return !!(ui.live3d && ui.studio && Number.isFinite(ui.studio.alt) && ui.studio.alt < 6);
}
// açık ışığın gündüz katkısı: gündüz varsayılan kapalı (0); canlı görünümde güneş yükseldikçe azalır, CAD görünümünde sabit
function fixDayFactor(alt) {
  if (!lightsActive3D(alt)) return 0;
  if (alt === undefined && !ui.live3d) return 0.45;
  const a = alt !== undefined ? +alt : (ui.studio && Number.isFinite(ui.studio.alt) ? ui.studio.alt : 42);
  return clamp(1.15 - a / 45, 0.25, 1);
}
// en etkili n armatür (yalnızca açık olanlar, kind filtresiyle): skor = lm / uzaklık², odak katındakiler ×3
function fixScore(e, focus) { return e.lm / ((e.x - focus.x) ** 2 + 0.5 * (e.y - focus.y) ** 2 + (e.z - focus.z) ** 2 + 40000) * (e.fidx === focus.fi ? 3 : 1); }
// prev = şu an gerçek ışığı olan anahtarlar: yerini korur (1.35× histerezis), yürürken komşu lambalar sürekli yer değiştirmez
function fixRank(list, focus, n, spot, prev) {
  return list.filter(e => e.on && (e.kind === 'spot') === !!spot).map(e => [fixScore(e, focus) * (prev && prev.has(fixKey(e)) ? 1.35 : 1), e]).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
}
function fixFocus() {
  const w = T3.walk;
  return w ? { x: w.x, y: T3.cam.position.y, z: w.y, fi: w.fi } : { x: T3.ctl.target.x, y: T3.ctl.target.y, z: T3.ctl.target.z, fi };
}
function fixPool() {
  if (!T3.fix) {
    const pts = [], spots = [];
    for (let i = 0; i < FIX_PTS; i++) pts.push(new THREE.PointLight(0xffffff, 0, 500, 2));
    for (let i = 0; i < FIX_SPOTS; i++) { const l = new THREE.SpotLight(0xffffff, 0, 600, 0.4, 0.5, 2); spots.push(l); }
    for (const l of pts.concat(spots)) l.userData.fix = true; // realLook bunlara dokunmaz: değerlerini assignFixLights yönetir
    T3.fix = { pts, spots };
  }
  return T3.fix;
}
let _flashDir = null;
// instant = false yalnızca yürürken / gezinirken yeniden sıralamada (fixTick): yuvası değişen ışık söner, yenisi FIX_FADE'de yanar
function assignFixLights(alt, instant = true) {
  const pool = T3.fix;
  const fc = fixFocus(), k = fixDayFactor(alt), night = alt !== undefined ? +alt < 1 : isNight3D();
  if (!pool || (T3.scene && pool.pts[0].parent !== T3.scene)) {
    for (const e of T3.fixList || []) if (e.patch) e.patch.visible = false;
    T3.fixReal = new Set(); T3.fixShadowEnts = []; T3.fixRealKeys = new Set();
    return;
  }
  // gece, içinde yanan armatür olmayan odalara yumuşak otomatik tavan ışığı (ui.autoRoomLight, varsayılan açık) (#122)
  const list = night && ui.autoRoomLight !== false ? (T3.fixList || []).concat(T3.autoLights || []) : (T3.fixList || []);
  let moved = false; // gölgeli bir yuvanın ışığı yer / menzil / açı değiştirdiyse gölge haritaları bir kez yenilenir
  // yuva hedefi: aynı armatür → değerler anında; başka armatür → instant'ta anında, değilse fixFadeTick söndürüp geçirir
  const set = (l, e, spotAim, wide) => {
    const fx = l.userData.fx || (l.userData.fx = { cur: '', tgt: null });
    const tgt = e && k > 0 ? { key: fixKey(e), e, i: lmToThree(e.lm).i * k, spotAim, wide } : null;
    fx.tgt = tgt;
    if (instant || (tgt && tgt.key === fx.cur) || (!tgt && !fx.cur)) { if (fixApply(l, tgt)) moved = true; if (tgt) l.intensity = tgt.i; }
    else if (!l.intensity && tgt) { if (fixApply(l, tgt)) moved = true; l.intensity = 0; T3.fixFading = true; } // boş yuva: yerinde yanar
    else T3.fixFading = true;
  };
  const real = new Set(), shadowOn = pool.spots[0].castShadow;
  // 1) gölgeli spot yuvaları: yapışkan yuvalar + histerezis ile yer değiştirmedikçe gölge yeniden çizilmez
  const sh = shadowOn && k > 0 ? fixShadowAssign(list, fc, FIX_SHADOWS, T3.fixShadowEnts || []) : [];
  T3.fixShadowEnts = sh;
  for (let i = 0; i < FIX_SHADOWS; i++) { const e = sh[i], l = pool.spots[i]; set(l, e, true, e && e.kind !== 'spot'); if (e && k > 0) real.add(e); }
  // 2) kalanlar gölgesiz: nokta ışıklar ve kalan spot yuvaları (el feneri son yuvayı alır)
  const rest = k > 0 ? list.filter(e => !real.has(e)) : [], prevKeys = T3.fixRealKeys;
  fixSlotKeep(fixRank(rest, fc, FIX_PTS, false, prevKeys), pool.pts).forEach((e, i) => { set(pool.pts[i], e, false, false); if (e) real.add(e); });
  const flash = ui.flash && T3.walk ? 1 : 0, fl = FIX_SPOTS - 1, s0 = shadowOn ? FIX_SHADOWS : 0, ns = FIX_SPOTS - s0 - flash;
  if (flash) { const l = pool.spots[fl], c = T3.cam.position, d = _flashDir || (_flashDir = new THREE.Vector3()); T3.cam.getWorldDirection(d);
    l.color.setHex(0xfff1dc); l.intensity = 1.6; l.distance = 1400; l.angle = 0.42; l.penumbra = 0.6; l.position.copy(c).addScaledVector(d, -10); l.target.position.copy(c).addScaledVector(d, 300); l.target.updateMatrixWorld(); }
  fixSlotKeep(fixRank(rest, fc, ns, true, prevKeys), pool.spots.slice(s0, s0 + ns)).forEach((e, j) => { set(pool.spots[s0 + j], e, true, false); if (e) real.add(e); });
  // zemin ışık lekesi yalnızca gerçek ışığı olmayan ve ışıklar açıkkenki armatürlerde (#128)
  for (const e of T3.fixList || []) if (e.patch) e.patch.visible = !!(k > 0 && e.on && !real.has(e));
  T3.fixReal = real; T3.fixRealKeys = new Set([...real].map(fixKey));
  if (moved) markShadows();
  markScene3D();
  T3.fixAt = { x: fc.x, y: fc.y, z: fc.z, t: performance.now() };
}
// kazanan armatürler, zaten yanan yuvalarında kalır (yuva değiştirirse boşuna söner / yanardı); boş kalanlar sırayla dolar
function fixSlotKeep(win, lights) {
  const out = Array(lights.length).fill(null), left = new Set(win), byKey = new Map(win.map(e => [fixKey(e), e]));
  lights.forEach((l, i) => { const c = l.userData.fx && l.userData.fx.cur, e = c && byKey.get(c); if (e && left.has(e)) { out[i] = e; left.delete(e); } });
  const rest = [...left]; for (let i = 0; i < out.length && rest.length; i++) if (!out[i]) out[i] = rest.shift();
  return out;
}
// yuvaya armatürün yerini / rengini / menzilini (spotta açısını) yazar; gölgeli yuvanın haritası yenilenmeliyse true
function fixApply(l, tgt) {
  const fx = l.userData.fx;
  if (!tgt) { const had = l.castShadow && l.intensity > 0; l.intensity = 0; fx.cur = ''; return had; }
  const e = tgt.e, t = lmToThree(e.lm);
  let moved = l.castShadow && (l.position.x !== e.x || l.position.y !== e.y || l.position.z !== e.z || l.distance !== t.d || !l.intensity);
  l.color.set(e.col); l.distance = t.d; l.position.set(e.x, e.y, e.z);
  if (tgt.spotAim) {
    const a = (tgt.wide ? FIX_WIDE : clamp((e.beam || 40) / 2, 5, 60)) * Math.PI / 180;
    if (l.castShadow && Math.abs(l.angle - a) > 1e-6) moved = true;
    l.angle = a; l.penumbra = tgt.wide ? 0.7 : 0.5; l.target.position.set(e.x, e.y - 100, e.z); l.target.updateMatrixWorld();
    if (l.castShadow && l.shadow.camera.far !== t.d) { l.shadow.camera.far = t.d; l.shadow.camera.updateProjectionMatrix(); moved = true; }
  }
  fx.cur = tgt.key; l.updateMatrixWorld();
  return moved;
}
// yuva değişimi: eski ışık FIX_FADE / 2'de söner, yenisi yerine geçip FIX_FADE / 2'de yanar; bitince durur (kare başına ayırma yok)
function fixFadeTick(now) {
  const pool = T3.fix, dt = Math.min(0.1, T3.fixFadeT ? (now - T3.fixFadeT) / 1000 : 1 / 60); T3.fixFadeT = now;
  if (!T3.fixFading) return;
  let busy = false, moved = false;
  for (const l of pool.pts.concat(pool.spots)) {
    const fx = l.userData.fx; if (!fx) continue;
    const tgt = fx.tgt, step = dt / (FIX_FADE / 2) * Math.max(0.5, tgt ? tgt.i : l.intensity);
    if ((tgt ? tgt.key : '') !== fx.cur) {
      l.intensity = Math.max(0, l.intensity - step); busy = true;
      if (!l.intensity) { if (fixApply(l, tgt)) moved = true; }
    } else if (tgt && l.intensity !== tgt.i) {
      l.intensity = l.intensity < tgt.i ? Math.min(tgt.i, l.intensity + step) : Math.max(tgt.i, l.intensity - step); busy = true;
    }
  }
  if (moved) markShadows();
  T3.fixFading = busy; if (busy) T3.dirty = true;
}
// her çizimde: odak 2 m'den fazla kaydıysa en çok 400 ms'de bir yeniden sırala (kare başına ayırma yok)
function fixTick(now) {
  if (!T3.fix || (T3.scene && T3.fix.pts[0].parent !== T3.scene)) return;
  fixFadeTick(now);
  if (ui.flash && T3.walk) { const l = T3.fix.spots[FIX_SPOTS - 1], c = T3.cam.position, d = _flashDir || (_flashDir = new THREE.Vector3()); T3.cam.getWorldDirection(d); l.position.copy(c).addScaledVector(d, -10); l.target.position.copy(c).addScaledVector(d, 300); l.updateMatrixWorld(); l.target.updateMatrixWorld(); }
  const night = isNight3D();
  if (!((T3.fixList && T3.fixList.length) || (night && T3.autoLights && T3.autoLights.length))) return;
  const a = T3.fixAt; if (a && now - a.t < 400) return;
  const nOn = (T3.fixList || []).reduce((s, e) => s + (e.on ? 1 : 0), 0) + (night && ui.autoRoomLight !== false ? (T3.autoLights || []).length : 0);
  if (a && T3.fixShadowEnts && nOn <= FIX_SHADOWS) return;
  const fc = fixFocus(); if (a && (fc.x - a.x) ** 2 + (fc.y - a.y) ** 2 + (fc.z - a.z) ** 2 < 40000) return;
  assignFixLights(undefined, false); // gezinirken: yumuşak geçiş
}
// yumuşak radyal doku (hale + zemin lekesi); tek, kalıcı
let _glowTex = null;
function glowTex() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); _glowTex = new THREE.CanvasTexture(c); return _glowTex;
}
// açık abajur kumaşı: ışık rengi ile beyaz arası (tam doygun turuncu görünmesin)
function shade0(col) { const c = new THREE.Color(col).lerp(new THREE.Color(0xffffff), 0.45); return '#' + c.getHexString(); }
function toggleLight3D(o) {
  if (!lightsActive3D()) {
    if (!litOn(o)) { delete o.lon; commit(); refresh(); build3D(true); }
    setDayLights(true);
    return;
  }
  if (litOn(o)) o.lon = 0; else delete o.lon;
  commit(); refresh(); build3D(true);
  toast(litOn(o) ? L('💡 Işık açıldı', '💡 Light on') : L('Işık kapandı', 'Light off'));
}
function shadowLights(scene) {
  const out = [];
  if (scene && scene.traverse) scene.traverse(o => { if (o.isDirectionalLight && o.castShadow) out.push(o); });
  return out;
}

/** High-quality render → PNG data URL. Falls back to '' when WebGL says no.
    Two stages: (1) many jittered passes are averaged into a 2× buffer,
    (2) that buffer is downscaled to the final size, which is where the extra
    samples turn into genuinely smooth edges instead of a soft upscale. */
async function render3DHQ(opts) {
  opts = opts || {};
  if (!ui.view3d || !T3 || !T3.r) return '';
  resetNavDpr3D();
  restoreCutaway3D();
  const { r, scene, cam, ctl } = T3, el = $('#v3d');
  const gl = r.getContext && r.getContext();
  if (!gl || typeof gl.readPixels !== 'function') return '';      // caller falls back to a capture
  const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);

  // 1. final image size (what the user gets) and the buffer we render into
  // render stüdyosu (#34): sabit uzun kenar (1080p / 2K / 4K) ya da ekranın 2–3 katı
  const outK = opts.longSide ? opts.longSide / Math.max(w, h) : (opts.scale || shot3DScale(w, h, 2600, 6e6));
  const style = RENDER_STYLES[opts.style] ? opts.style : 'realistic', inkStyle = style === 'technical' || style === 'sketch' || style === 'toon';
  // arka plan (#45): gerçekçi stil varsayılan olarak gökyüzü, diğerleri beyaz stüdyo — kullanıcı seçimi önceliklidir
  const backdrop = opts.preset === 'viewport' ? 'viewport' : (opts.backdrop === 'sky' || opts.backdrop === 'studio') ? opts.backdrop : (style === 'realistic' ? 'sky' : 'studio');
  const outW = Math.max(2, Math.round(w * outK)), outH = Math.max(2, Math.round(h * outK));
  const bufK = Math.max(1, Math.min(opts.supersample || 2, 4096 / Math.max(outW, outH)));
  const W = Math.max(2, Math.round(outW * bufK)), H = Math.max(2, Math.round(outH * bufK));
  // 2×2 supersampling already removes most stair-stepping, so a couple of
  // jittered passes on top are enough (measured: ramp quality within 0.5 px of
  // 4 passes); without supersampling, more passes are needed to compensate.
  const frames = Math.max(1, Math.min(24, opts.frames || (bufK >= 2 ? 2 : 8)));

  const oldRatio = r.getPixelRatio(), oldAspect = camAspectOf(cam), oldRun = T3.run;
  const lights = shadowLights(scene);
  const saved = lights.map(l => ({
    l, size: l.shadow.mapSize.clone(),
    left: l.shadow.camera.left, right: l.shadow.camera.right,
    top: l.shadow.camera.top, bottom: l.shadow.camera.bottom,
  }));
  // The thin dark outlines on every box are a modelling-viewer tell: they read as
  // CAD, not as a rendered image. A render shows shaded surfaces only, so the
  // edge helpers (LineSegments) are hidden for the passes and restored after.
  const edges = [];
  if (opts.outlines !== true && !inkStyle) scene.traverse(o => { if (o.isLineSegments && o.visible) { edges.push(o); o.visible = false; } });
  const avHid = []; if (T3.avatars) for (const a of T3.avatars.values()) if (a.g.visible) { a.g.visible = false; avHid.push(a.g); } // canlı odadaki figürler render'a girmez

  // Studio backdrop: a white sweep + a neutral ground, so the output reads as a
  // presentation render instead of a screenshot of the dark viewport. In dark
  // theme the floor slabs are near-black, which would look like a heavy drop
  // shadow on white paper, so those are swapped for the light slab colour too.
  let oldBg = null, studioGround = null, oldGroundMat = null, sky = null;
  const oldFog = scene.fog;
  const liveSky = T3.live && T3.live.sky;
  if (liveSky) { liveSky.visible = false; scene.fog = null; } // canlı gerçekçi görünüm (#81) açıkken: render kendi arka planını kurar
  const slabs = [], studioSlab = new THREE.MeshLambertMaterial({ color: 0xded8cc, side: THREE.DoubleSide });
  if (opts.preset !== 'viewport') {
    oldBg = scene.background;
    if (backdrop === 'sky') {
      // gökyüzü (#45): güneşe göre renk alan gradyan küre + ufka karışan sis; zemin kenarı çizgi olarak görünmez
      const sv = opts.sun ? sunVector(opts.sun.az, opts.sun.alt) : lightSunVector(lights);
      sky = makeSky(sv, cam, T3.fit);
      scene.add(sky.mesh); scene.fog = sky.fog; scene.background = sky.horizon;
    } else scene.background = new THREE.Color(0xffffff);
    if (T3.ground) {
      oldGroundMat = T3.ground.material;
      studioGround = groundMat(backdrop === 'sky' ? 'real' : 'paper'); // proje zemini (#147); auto + beyaz fon = eski kâğıt
      T3.ground.material = studioGround;
    }
    scene.traverse(o => {
      if (o.userData && o.userData.slab) { slabs.push({ m: o, mat: o.material }); o.material = studioSlab; }
    });
  }
  // stil (#34): kil / teknik / eskiz tüm yüzeyleri tek mat malzemeye çevirir; teknik ve eskiz kenarları mürekkep rengine
  const swapped = [], styleMats = [];
  if (style === 'toon') {
    // toon / cel (#45): nesnenin kendi rengi + dokusu, 3 kademeli düz gölge (MeshToonMaterial + gradientMap), mürekkep kenarlar
    const grad = new THREE.DataTexture(new Uint8Array([70, 150, 255]), 3, 1, THREE.LuminanceFormat);
    grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.generateMipmaps = false; grad.needsUpdate = true;
    styleMats.push(grad);
    const toonOf = new Map(), toon = m => {
      if (!m) return m;
      if (!toonOf.has(m)) {
        const t = new THREE.MeshToonMaterial({ color: m.color ? m.color.clone() : new THREE.Color(0xdddddd), map: m.map || null, gradientMap: grad, transparent: !!m.transparent, opacity: m.opacity == null ? 1 : m.opacity, side: THREE.DoubleSide, depthWrite: m.depthWrite !== false });
        toonOf.set(m, t); styleMats.push(t);
      }
      return toonOf.get(m);
    };
    scene.traverse(o => {
      if (!o.isMesh || o === T3.ground || (sky && o === sky.mesh) || o.userData.fpDecal) return; // ışık lekeleri / temas gölgeleri kendi malzemesinde kalır
      swapped.push({ m: o, mat: o.material }); o.material = Array.isArray(o.material) ? o.material.map(toon) : toon(o.material);
    });
    const ink = new THREE.LineBasicMaterial({ color: 0x111827 }); styleMats.push(ink);
    scene.traverse(o => { if (o.isLineSegments) { swapped.push({ m: o, mat: o.material }); o.material = ink; } });
  } else if (style !== 'realistic') {
    const solid = new THREE.MeshLambertMaterial({ color: style === 'clay' ? 0xefe9df : style === 'maquette' ? 0xf6f3ec : 0xfbfbfb, side: THREE.DoubleSide });
    // maket (#87): beyaz karton gövde, ahşap tonlu zeminler
    const woodM = style === 'maquette' ? new THREE.MeshLambertMaterial({ color: 0xd9c3a0, side: THREE.DoubleSide }) : null; if (woodM) styleMats.push(woodM);
    const isFloor = (o, m0) => !!(woodM && ((m0 && m0.map) || o.userData.roomId || o.userData.slabId || o.userData.slab));
    const glassM = new THREE.MeshLambertMaterial({ color: 0xdbe7ef, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
    styleMats.push(solid, glassM);
    scene.traverse(o => {
      if (!o.isMesh || o === T3.ground || (sky && o === sky.mesh) || o.userData.fpDecal) return; // ışık lekeleri / temas gölgeleri kendi malzemesinde kalır
      const m0 = Array.isArray(o.material) ? o.material[0] : o.material;
      swapped.push({ m: o, mat: o.material }); o.material = m0 && m0.transparent && !o.userData.roomId ? glassM : isFloor(o, m0) ? woodM : solid;
    });
    if (inkStyle) { const ink = new THREE.LineBasicMaterial({ color: 0x1f2937 }); styleMats.push(ink); scene.traverse(o => { if (o.isLineSegments) { swapped.push({ m: o, mat: o.material }); o.material = ink; } }); }
  }
  // güneş (#34): ana ışığı azimut / yüksekliğe taşı (alçak güneşte sıcak renk)
  const sunSaved = [];
  if (opts.sun) for (const l of lights) {
    const tg = l.target.position, d0 = l.position.distanceTo(tg) || 1000, v = litVector(opts.sun.az, opts.sun.alt); // gece: ay (#122)
    sunSaved.push({ l, pos: l.position.clone(), col: l.color.clone() });
    l.position.set(tg.x + v.x * d0, tg.y + v.y * d0, tg.z + v.z * d0);
    if (opts.sun.alt < 20 && opts.sun.alt >= 1) l.color.setHex(0xffc58a);
  }
  // gerçekçi katman (#87): fiziksel malzemeler, yansıma, güneşe bağlı ışık, temas gölgesi. Maket: yalnızca ışık + temas gölgesi.
  // Canlı gerçekçi görünüm açıksa malzemeler ve temas gölgeleri zaten sahnededir.
  const renAlt = opts.sun ? opts.sun.alt : (ui.studio ? ui.studio.alt : 42), renLit = lightsActive3D(renAlt);
  const litSaved = { mats: [], halos: [] };
  if (style === 'realistic') scene.traverse(o => { const sw = o.userData && o.userData.litSwap; if (sw) { litSaved.mats.push([o, o.material]); o.material = renLit ? sw.on : sw.off; } });
  if (style === 'realistic' || style === 'maquette') for (const e of T3.fixList || []) {
    if (e.halos) for (const sp of e.halos) { litSaved.halos.push([sp, sp.visible]); sp.visible = !!(renLit && e.on); }
    if (e.patch) { litSaved.halos.push([e.patch, e.patch.visible]); if (!renLit) e.patch.visible = false; }
  }
  const liveReal = !!(T3.live && T3.live.real);
  const real = style === 'realistic' || style === 'maquette'
    ? realLook(scene, opts.sun ? sunVector(opts.sun.az, opts.sun.alt) : lightSunVector(lights), { mats: style === 'realistic', mood: opts.mood, contact: !liveReal })
    : null;
  const fit = T3.fit, mime = opts.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  let url = '', boost = null;
  try {
    T3.run = false;                                   // the animation loop must not overwrite a sample
    ctl.update();
    r.setPixelRatio(1);                               // a device ratio would multiply the target size
    r.setSize(W, H, false);                           // false: the element keeps its CSS size
    setCamAspect(cam, w / h);
    if ((style === 'realistic' || style === 'maquette') && renLit) boost = renderFixBoost(scene, renAlt); // gece / ışıklı render (#123)
    else if (T3.fix && T3.fix.pts[0].parent === scene) assignFixLights(renAlt);
    if (sky) sky.mesh.position.copy(cam.position);    // gökyüzü küresi kamerayı ortalar (sonsuz uzaklık gibi)
    scene.updateMatrixWorld(true);

    for (const s of saved) {                          // crisper shadows for this render only
      s.l.shadow.mapSize.set(4096, 4096);
      const sc = s.l.shadow.camera;
      if (fit) {
        const ext = Math.max((fit.sz || 400) * 0.75 + 150, 400);
        sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
        sc.updateProjectionMatrix();
      }
      if (s.l.shadow.map) { s.l.shadow.map.dispose(); s.l.shadow.map = null; }   // force a realloc
    }

    // The scene is static during a render, so the shadow maps only need to be
    // built once — otherwise every pass re-rasterises 4096² (seconds on a
    // software rasteriser).
    const oldShadowAuto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;

    // Accumulate on the GPU: each pass is drawn over the previous one with
    // alpha 1/(i+1), which is exactly a running mean. readPixels()+a JS sum loop
    // did the same thing but cost seconds per pass (and hundreds of MB for a
    // 4K buffer), so this is both faster and far lighter.
    const acc = document.createElement('canvas'); acc.width = W; acc.height = H;
    const ctx = acc.getContext('2d');
    const hud = $('#hud'), JX = cam.isOrthographicCamera ? 12 : 8, J0 = [cam.projectionMatrix.elements[JX], cam.projectionMatrix.elements[JX + 1]];
    const jx0 = J0[0], jy0 = J0[1];
    mirrorsUpdate(style === 'realistic' || style === 'maquette' ? 1 : 0, 2048); // aynalar titreşimsiz kamerayla bir kez; diğer stillerde kapalı
    for (let i = 0; i < frames; i++) {
      // ±½ px jitter in clip space; averaging the passes removes the stair-stepping
      const jx = jx0 + (frames > 1 ? (halton(i + 1, 2) - 0.5) * 2 / W : 0);
      const jy = jy0 + (frames > 1 ? (halton(i + 1, 3) - 0.5) * 2 / H : 0);
      cam.projectionMatrix.elements[JX] = jx;           // perspektif: [8], [9]; ortografik: öteleme [12], [13] (#74)
      cam.projectionMatrix.elements[JX + 1] = jy;
      r.render(scene, cam);
      ctx.globalAlpha = 1 / (i + 1);                 // running mean, no intermediate storage
      ctx.drawImage(r.domElement, 0, 0);
      if (hud && frames > 2) { hud.textContent = '🎬 ' + (i + 1) + '/' + frames + ' …'; await nextFrame(); }
    }
    ctx.globalAlpha = 1;
    cam.projectionMatrix.elements[JX] = jx0;
    cam.projectionMatrix.elements[JX + 1] = jy0;
    r.shadowMap.autoUpdate = oldShadowAuto;

    // 2. downscale the supersampled buffer to the final image
    let fin = acc;
    if (W !== outW || H !== outH) {
      const out = document.createElement('canvas'); out.width = outW; out.height = outH;
      const octx = out.getContext('2d');
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      octx.drawImage(acc, 0, 0, W, H, 0, 0, outW, outH);
      sharpenCanvas(octx, outW, outH, bufK >= 2 ? 0.25 : 0.6);   // a supersampled downscale is already crisp
      fin = out;
    }
    if (style === 'sketch') sketchFilter(fin);         // kurşun kalem son işlemi (#34)
    if (style === 'realistic' && boost) bloomCanvas(fin, opts.sun && opts.sun.alt < 1 ? 0.7 : 0.35); // lamba ışığı taşması (#123)
    url = fin.toDataURL(mime, 0.92);
  } catch (e) {
    url = '';
  } finally {
    if (boost) boost.restore();
    if (r.shadowMap) { r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; } // canlı görünüm de durağan gölge kullanır (#128)
    for (const e of edges) e.visible = true;
    for (const g of avHid) g.visible = true;
    if (real) { real.restore(); real.dispose(); }
    for (const [o, m] of litSaved.mats) o.material = m;
    for (const [o, v] of litSaved.halos) o.visible = v;
    syncFixPool();
    if (T3.fix && T3.fix.pts[0].parent === scene) assignFixLights();
    if (oldBg !== null) scene.background = oldBg;
    scene.fog = oldFog;
    if (liveSky) liveSky.visible = true;
    if (sky) { scene.remove(sky.mesh); sky.mesh.geometry.dispose(); sky.mesh.material.dispose(); }
    for (let i = swapped.length - 1; i >= 0; i--) swapped[i].m.material = swapped[i].mat;
    for (const m of styleMats) m.dispose();
    for (const s of sunSaved) { s.l.position.copy(s.pos); s.l.color.copy(s.col); }
    for (const s of slabs) s.m.material = s.mat;
    studioSlab.dispose();
    if (T3.ground && oldGroundMat) { T3.ground.material = oldGroundMat; if (studioGround) studioGround.dispose(); }
    setCamAspect(cam, oldAspect);
    for (const s of saved) {
      s.l.shadow.mapSize.copy(s.size);
      const sc = s.l.shadow.camera;
      sc.left = s.left; sc.right = s.right; sc.top = s.top; sc.bottom = s.bottom;
      sc.updateProjectionMatrix();
      if (s.l.shadow.map) { s.l.shadow.map.dispose(); s.l.shadow.map = null; }
    }
    r.setPixelRatio(oldRatio);
    resize3D();
    scene.updateMatrixWorld(true); markScene3D();
    T3.run = oldRun;
    if (ui.cut3d) { T3.cutDirty = true; req3D(); }
    if (ui.view3d && T3.run) { r.render(scene, cam); T3.lastT = 0; loop3D(); }
    updateTools();                                    // restores the HUD hint text
  }
  return url;
}

/* ---------- Gece / ışıklı render (#123) ----------
   Render süresince ışık havuzu büyür: canlı havuzun 8 + 4 ışığına geçici 8 nokta + 4 spot eklenir (render başına bir derleme),
   en güçlü 2 spot gölge düşürür. alt < 1 ise otomatik oda ışıkları da sıralanır. Hepsi restore() ile geri alınır. */
const RFIX_PTS = 8, RFIX_SPOTS = 4;
function renderFixBoost(scene, alt) {
  const night = alt < 1, list = (T3.fixList || []).concat(night && ui.autoRoomLight !== false ? (T3.autoLights || []) : []);
  if (!list.some(e => e.on)) return null;
  const pool = fixPool(), added = pool.pts[0].parent !== scene, extra = [], exSpots = [], k = night ? 1 : clamp(1.15 - alt / 45, 0.25, 1);
  fixShadowSlots(T3.det !== false, 1024);
  if (added) { for (const l of pool.pts) scene.add(l); for (const l of pool.spots) { scene.add(l); scene.add(l.target); } }
  assignFixLights(alt); // canlı havuz (4 gölgeli spot dahil) önce; ek ışıklar havuzda olmayanlara
  for (let i = 0; i < RFIX_PTS; i++) { const l = new THREE.PointLight(0xffffff, 0, 500, 2); scene.add(l); extra.push(l); }
  for (let i = 0; i < RFIX_SPOTS; i++) { const l = new THREE.SpotLight(0xffffff, 0, 600, 0.4, 0.5, 2); scene.add(l); scene.add(l.target); exSpots.push(l); }
  const fc = fixFocus(), rest = list.filter(e => !(T3.fixReal && T3.fixReal.has(e)));
  const put = (l, e) => { if (!e) { l.intensity = 0; return; } const t = lmToThree(e.lm); l.color.set(e.col); l.intensity = t.i * k; l.distance = t.d; l.position.set(e.x, e.y, e.z); };
  fixRank(rest, fc, RFIX_PTS, false).concat(Array(RFIX_PTS)).slice(0, RFIX_PTS).forEach((e, i) => put(extra[i], e));
  fixRank(rest, fc, RFIX_SPOTS, true).concat(Array(RFIX_SPOTS)).slice(0, RFIX_SPOTS).forEach((e, i) => {
    const l = exSpots[i]; put(l, e); if (!e) return;
    l.angle = clamp((e.beam || 40) / 2, 5, 60) * Math.PI / 180; l.target.position.set(e.x, e.y - 100, e.z); l.target.updateMatrixWorld();
  });
  markScene3D();
  return {
    lights: pool.pts.length + pool.spots.length + extra.length + exSpots.length,
    restore() {
      for (const l of extra) scene.remove(l);
      for (const l of exSpots) { scene.remove(l); scene.remove(l.target); }
      if (added) { for (const l of pool.pts) { l.intensity = 0; scene.remove(l); } for (const l of pool.spots) { l.intensity = 0; scene.remove(l); scene.remove(l.target); } }
      fixShadowSlots(T3.det !== false, 512);
      assignFixLights(); markShadows(); markScene3D();
    },
  };
}
// ışık taşması (bloom) — son resim üzerinde, kütüphanesiz: ¼ boyutta parlak alanlar süzülür, bulanıklaştırılıp eklenir
function bloomCanvas(cnv, amt) {
  const w = cnv.width, h = cnv.height, sw = Math.max(1, Math.round(w / 4)), sh = Math.max(1, Math.round(h / 4));
  const sm = document.createElement('canvas'); sm.width = sw; sm.height = sh; const sx = sm.getContext('2d');
  sx.drawImage(cnv, 0, 0, sw, sh);
  const id = sx.getImageData(0, 0, sw, sh), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const k = Math.max(0, (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255 - 0.72) / 0.28; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
  sx.putImageData(id, 0, 0);
  const ctx = cnv.getContext('2d'); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = amt;
  if ('filter' in ctx) ctx.filter = `blur(${Math.max(2, Math.round(Math.max(w, h) / 160))}px)`;
  ctx.drawImage(sm, 0, 0, w, h); ctx.restore();
  return cnv;
}
/** Mild unsharp mask: downscaling softens an architectural render, and the
    edges of walls are exactly what the eye judges sharpness by. amount 0..1. */
function sharpenCanvas(ctx, w, h, amount) {
  const a = amount === undefined ? 0.55 : amount;
  if (a <= 0 || w * h > 12e6) return;                 // never risk a long stall on huge images
  const src = ctx.getImageData(0, 0, w, h);
  const s = src.data, out = new Uint8ClampedArray(s);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const p = i + c;
        // 3×3 box blur of the neighbourhood (the "unsharp" reference)
        const blur = (
          s[p - w * 4 - 4] + s[p - w * 4] + s[p - w * 4 + 4] +
          s[p - 4] + s[p] + s[p + 4] +
          s[p + w * 4 - 4] + s[p + w * 4] + s[p + w * 4 + 4]
        ) / 9;
        out[p] = s[p] + a * (s[p] - blur);
      }
    }
  }
  ctx.putImageData(new ImageData(out, w, h), 0, 0);
}

function export3DRender(quick, opts) {
  if (!ui.view3d || !T3) return toast(L('Önce 3B görünüme geçin', 'Switch to the 3D view first'));
  if (ui.shot) return;                                    // guard against a double click
  ui.shot = true; lod3D(true); // uzaktaki eşya da tam ayrıntıyla
  const fast = () => render3DDataUrl();
  return (async () => {
    try {
      // the real render: many jittered samples + a high-res shadow map
      let url = quick ? fast() : await render3DHQ(opts);
      if (!url || url.length < 100) {
        toast(L('Yüksek kalite desteklenmiyor — hızlı görüntü alınıyor', 'High quality unavailable — saving a plain capture'));
        url = fast();
      }
      if (!url || url.length < 100) return toast(L('Render alınamadı', 'Could not capture the render'));
      const jpg = !quick && opts && opts.format === 'jpeg' && /^data:image\/jpeg/.test(url);
      const styled = opts && opts.style && opts.style !== 'realistic';
      const suffix = quick ? '-3d-view.png' : !styled && !jpg ? '-3d-render.png' : (styled ? '-3d-' + opts.style : '-3d-render') + (jpg ? '.jpg' : '.png');
      download(fname('png').replace(/\.png$/, suffix), dataUrlBlob(url));
      toast(quick
        ? L('📸 Görünüm kaydedildi', '📸 View saved')
        : L('🎬 Render kaydedildi (yüksek kalite)', '🎬 Render saved (high quality)'));
    } catch (e) {
      toast(L('Render alınamadı: ', 'Could not capture the render: ') + (e && e.message || e));
    } finally { ui.shot = false; if (ui.view3d && T3 && ui.cut3d) { T3.cutDirty = true; req3D(); } }
  })();
}

/* ---------- Render stüdyosu (issue #34) ----------
   render3DHQ() üzerine stil, güneş ve çözünürlük seçenekleri: gerçekçi (mevcut stüdyo), teknik (beyaz yüzey +
   siyah kenar), eskiz (teknik + kurşun kalem son işlem), kil (tek renk mat malzeme). Hepsi tarayıcıda, ek kütüphane yok. */
const RENDER_STYLES = { realistic: ['🌅 Gerçekçi', '🌅 Realistic'], technical: ['📐 Gölgeli teknik', '📐 Shaded technical'], sketch: ['✏️ Kurşun kalem eskiz', '✏️ Pencil sketch'], clay: ['🏺 Beyaz kil', '🏺 White clay'], maquette: ['🏛 Maket', '🏛 Maquette'], toon: ['🖍 Çizgi film (toon)', '🖍 Toon / cel'] };
const RENDER_BACKDROPS = { studio: ['⬜ Stüdyo', '⬜ Studio'], sky: ['🌤 Gökyüzü', '🌤 Sky'] };
/* ---------- Gökyüzü arka planı (issue #45) ----------
   Yalnızca render ve önizlemede: kamerayı ortalayan büyük bir küre + satır içi ShaderMaterial (resim dosyası,
   ek betik, Three.js eklentisi yok). Renkler güneş yüksekliğinden: öğlen mavi, alçak güneşte sıcak ufuk + parıltı.
   Sis rengi = ufuk rengi. r128'de sis, ton eşleme ve sRGB dönüşümünden SONRA karışır; bu yüzden gökyüzü de
   renkleri olduğu gibi (sRGB) yazar — ikisi aynı pikseli üretir ve zemin ufukta dikişsiz kaybolur. */
const lerpHex = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), clamp(t, 0, 1));
function skyColors(alt) {
  const t = clamp((alt - 6) / 50, 0, 1);              // 0 = alçak (altın saat), 1 = yüksek (öğle)
  const c = {
    zen: lerpHex(0x3d5a8f, 0x2f78c4, t),
    hor: lerpHex(0xf2b07a, 0xd6e8f5, Math.pow(t, 0.7)),
    gnd: lerpHex(0xb9a48c, 0xc7ccc9, t),
    glow: lerpHex(0xffb766, 0xfff4d6, t).multiplyScalar(0.35 + 0.65 * (1 - t)),
  };
  const n = nightOf(alt); if (!n) return c;           // alacakaranlık → gece (#122): ufukta mor-turuncu, sonra lacivert
  const tw = Math.sin(Math.min(1, n * 1.6) * Math.PI) * 0.6; // alacakaranlığın ortasında ufuk morumsu
  c.zen.lerp(new THREE.Color(0x0a1230), n);
  c.hor.lerp(new THREE.Color(0x7a4a6a), tw * (1 - n)).lerp(new THREE.Color(0x1a2444), n);
  c.gnd.lerp(new THREE.Color(0x0d111c), n);
  c.glow.multiplyScalar(1 - n);
  return c;
}
// render seçeneklerinde güneş verilmediyse sahnedeki ana ışığın yönü
function lightSunVector(lights) {
  const l = lights && lights[0]; if (!l) return { x: 0.4, y: 0.7, z: -0.6 };
  const v = l.position.clone().sub(l.target.position).normalize(); return { x: v.x, y: v.y, z: v.z };
}
function makeSky(sv, cam, fit) {
  const alt = Math.asin(clamp(sv.y, -1, 1)) * 180 / Math.PI, c = skyColors(alt);
  const mat = new THREE.ShaderMaterial({
    uniforms: { zen: { value: c.zen }, hor: { value: c.hor }, gnd: { value: c.gnd }, glow: { value: c.glow }, sun: { value: new THREE.Vector3(sv.x, sv.y, sv.z).normalize() },
      night: { value: Math.pow(nightOf(alt), 1.5) }, under: { value: T3 && T3.ground && T3.ground.visible ? 0 : 1 }, moon: { value: new THREE.Vector3(-sv.x, 0.57, -sv.z).normalize() } },
    vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = vec4(p.xy, p.w * 0.999995, p.w); }',
    fragmentShader: [
      'uniform vec3 zen; uniform vec3 hor; uniform vec3 gnd; uniform vec3 glow; uniform vec3 sun; uniform float night; uniform float under; uniform vec3 moon; varying vec3 vDir;',
      'float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
      'void main() {',
      '  vec3 d = normalize(vDir); float h = d.y;',
      '  vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.55)) : mix(hor, gnd, under * min(1.0, -h * 5.0));',   // zemin görünürken ufkun altı sis rengi: zemin kenarı çizgi vermez (#147)
      '  float s = max(dot(d, sun), 0.0);',
      '  c += glow * (pow(s, 600.0) * 2.0 + pow(s, 24.0) * 0.45 + pow(s, 4.0) * 0.12);',
      '  if (night > 0.0 && h > 0.0) {   // gece (#122): yıldızlar + ay',
      '    vec2 g = floor(d.xz / (h + 0.35) * 340.0); float r = rnd(g);',
      '    c += night * step(0.9955, r) * (0.35 + 0.65 * rnd(g + 1.7)) * smoothstep(0.02, 0.3, h) * vec3(0.92, 0.95, 1.0);',
      '    float m = max(dot(d, moon), 0.0); c += night * (vec3(0.95, 0.96, 0.9) * smoothstep(0.99955, 0.99975, m) + vec3(0.35, 0.42, 0.6) * pow(m, 160.0) * 0.5);',
      '  }',
      '  gl_FragColor = vec4(c, 1.0);',
      '  gl_FragColor.rgb += (rnd(gl_FragCoord.xy) - 0.5) / 255.0;   // titreşim: geçişlerde bantlanma olmasın',
      '}',
    ].join('\n'),
    side: THREE.BackSide, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, fog: false, toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(20000, 48, 24), mat);
  mesh.renderOrder = 1; mesh.frustumCulled = false; mesh.position.copy(cam.position);
  // sis: binanın ötesinde başlar, 40 m'lik zeminin kenarından çok önce ufuk rengine ulaşır
  const sz = (fit && fit.sz) || 1000, d = cam.position.distanceTo(T3.ctl.target);
  const near = d + sz * 0.8, far = Math.min(17000, near + Math.max(5000, sz * 6));
  return { mesh, fog: new THREE.Fog(c.hor.clone(), near, Math.max(near + 1000, far)), horizon: c.hor.clone() };
}
const SUN_PRESETS = { morning: [['Sabah', 'Morning'], 100, 20], noon: [['Öğle', 'Noon'], 180, 68], golden: [['Altın saat', 'Golden hour'], 255, 12], dusk: [['Alacakaranlık (dış)', 'Dusk exterior'], 280, -3], nightIn: [['Gece (iç)', 'Night interior'], 215, -12] };
const RENDER_RES = { view: ['Ekran ×2–3', 'Viewport ×2–3', 0], hd: ['1080p (1920 px)', '1080p (1920 px)', 1920], qhd: ['2K (2560 px)', '2K (2560 px)', 2560], uhd: ['4K (3840 px)', '4K (3840 px)', 3840] };
ui.studio = { style: 'realistic', az: 215, alt: 42, res: 'view', format: 'png', backdrop: null, mood: 'day' }; // backdrop null = stile göre (#45)
const studioBackdrop = () => ui.studio.backdrop || (ui.studio.style === 'realistic' ? 'sky' : 'studio');
// güneş yönü (az: kuzeyden saat yönünde, plan kuzeyi = −y = 3B −z; alt: ufuktan yükseklik)
function sunVector(az, alt) {
  const a = az * Math.PI / 180, e = clamp(alt, SUN_ALT_MIN, 89) * Math.PI / 180; // gece (#122): güneş ufkun 18° altına kadar iner (gökyüzü)
  return { x: Math.sin(a) * Math.cos(e), y: Math.sin(e), z: -Math.cos(a) * Math.cos(e) };
}
/* ---------- Gece (#122) ----------
   alt ≥ 6: gündüz; 6 … −6: alacakaranlık; ≤ −6: gece. nightOf(alt) 0 → 1. Gökyüzü güneşi izler (ufkun altında da);
   gölge düşüren ışık ise güneş batınca aya döner: litVector = karşı azimutta 35° yükseklik, soluk mavi ve zayıf. */
const SUN_ALT_MIN = -18, NIGHT_ALT = -12;
function nightOf(alt) { return clamp((6 - (Number.isFinite(+alt) ? +alt : 42)) / 12, 0, 1); }
function litVector(az, alt) { return alt >= 1 ? sunVector(az, alt) : sunVector(az + 180, 35); }
const isNight3D = () => !!(ui.live3d && ui.studio && ui.studio.alt < 1);
function syncLightsUI() { const b = $('#b3dLights'); if (b) b.classList.toggle('on', lightsActive3D()); }
function syncNightUI() { const b = $('#b3dNight'); if (b) b.classList.toggle('on', isNight3D()); syncLightsUI(); }
// 💡 Gündüz ışıkları (varsayılan kapalı): gündüz lambaları ve havuzu açıp kapatır, plan verisini (o.lon) korur
function setDayLights(on) {
  ui.dayLights = !!on;
  try { localStorage.setItem('fp_daylights', ui.dayLights ? '1' : '0'); } catch (_) { }
  syncLightsUI();
  if (T3 && ui.view3d) {
    if (ui.live3d) applyLive3D();
    else { syncFixVisuals(lightsActive3D()); syncFixPool(); if (T3.fix && T3.fix.pts[0].parent === T3.scene) assignFixLights(); markShadows(); markScene3D(); req3D(); }
  }
  toast(ui.dayLights ? L('💡 Gündüz ışıkları açık', '💡 Daytime lights on') : L('Gündüz ışıkları kapalı', 'Daytime lights off'));
}
// 🌙 (#122): gece ↔ gündüz. Gece canlı gerçekçi görünümde olur (CAD 3B nötr kalır); açık değilse açılır. Gündüze dönünce önceki güneş geri gelir.
function setNight3D(on) {
  const st = ui.studio;
  if (on) { if (st.alt >= 1) st.dayAlt = st.alt; st.alt = NIGHT_ALT; st.mood = 'night'; }
  else { st.alt = st.dayAlt >= 1 ? st.dayAlt : 42; st.mood = 'day'; }
  try { localStorage.setItem('fp_night', on ? '1' : '0'); } catch (_) { }
  if (on && !ui.live3d) { ui.live3d = true; syncLiveUI(); try { localStorage.setItem('fp_live3d', '1'); } catch (_) { } }
  if (T3 && ui.view3d) { if (on) ensureFixPool(); applyLive3D(); assignFixLights(); }
  if (!on) ui.flash = false;
  syncNightUI();
  toast(on ? L('🌙 Gece · ışıklar yanıyor (🌙 tekrar: gündüz)', '🌙 Night · the lights are on (🌙 again: day)') : L('☀ Gündüz', '☀ Day'));
}
// 3B lamba görünümü: gündüz varsayılan kapalıyken ampuller sönük mat plastiğe döner, haleler gizlenir; gece / 💡 açıkken parlar
function syncFixVisuals(on, S = T3 && T3.scene) {
  if (!S) return;
  S.traverse(o => {
    const sw = o.userData && o.userData.litSwap;
    if (sw) o.material = on ? sw.on : sw.off;
  });
  for (const e of (T3 && T3.fixList) || []) {
    if (e.halos) for (const sp of e.halos) sp.visible = !!(on && e.on);
    if (!on && e.patch) e.patch.visible = false;
  }
}
// Sahnedeki sabit ışık havuzu yalnızca ışıklar etkinken (gece / 💡 gündüz ışığı / el feneri) ekli kalır → gündüz gereksiz shader maliyeti yok
function syncFixPool(forceOn) {
  if (!T3 || !T3.scene) return;
  const S = T3.scene, need = !!(forceOn || ui.flash || isNight3D() || (lightsActive3D() && T3.fixList && T3.fixList.length));
  const pool = T3.fix, inScene = !!(pool && pool.pts[0].parent === S);
  if (need) {
    const p = fixPool();
    if (!inScene) {
      fixShadowSlots(T3.det !== false);
      for (const l of p.pts) S.add(l);
      for (const l of p.spots) { S.add(l); S.add(l.target); }
      markShadows(); markScene3D();
    }
  } else if (inScene) {
    for (const l of pool.pts) { l.intensity = 0; S.remove(l); }
    for (const l of pool.spots) { l.intensity = 0; S.remove(l); S.remove(l.target); }
    T3.fixShadowEnts = []; T3.fixReal = new Set(); T3.fixAt = null;
    for (const e of T3.fixList || []) if (e.patch) e.patch.visible = false;
    markShadows(); markScene3D();
  }
}
// ışık havuzu sahnede değilse (projede armatür yokken gece / el feneri için) ekle: tek seferlik derleme
function ensureFixPool() {
  if (!T3 || !T3.scene) return;
  syncFixPool(true);
  T3.fixList = T3.fixList || []; assignFixLights(); req3D();
}
// el feneri (#122): yürürken F; havuzun ilk spotu kameraya bağlanır (ışık sayısı değişmez)
function toggleFlashlight() {
  ui.flash = !ui.flash; if (ui.flash) ensureFixPool(); assignFixLights(); req3D();
  toast(ui.flash ? L('🔦 El feneri açık (F: kapat)', '🔦 Flashlight on (F: off)') : L('El feneri kapalı', 'Flashlight off'));
}
// kurşun kalem son işlemi: gri ton + kontrast + kağıt dokusu + hafif tarama
function sketchFilter(cnv) {
  const w = cnv.width, h = cnv.height, t = document.createElement('canvas'); t.width = w; t.height = h;
  const c = t.getContext('2d'); c.filter = 'grayscale(1) contrast(1.35) brightness(1.06)'; c.drawImage(cnv, 0, 0); c.filter = 'none';
  c.globalAlpha = 0.05; c.strokeStyle = '#000'; c.lineWidth = Math.max(1, w / 1600);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) { const x = rnd() * w, y = rnd() * h, l = (8 + rnd() * 24) * w / 1600; c.beginPath(); c.moveTo(x, y); c.lineTo(x + l, y - l * 0.6); c.stroke(); }
  c.globalAlpha = 1;
  const g = cnv.getContext('2d'); g.clearRect(0, 0, w, h); g.drawImage(t, 0, 0);
}
function studioHtml(preview) {
  const st = ui.studio, opt = (m, v) => Object.entries(m).map(([k, x]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${L(x[0], x[1])}</option>`).join('');
  return `<h2>🎨 ${L('Render stüdyosu', 'Render studio')} <button class="btn sm" data-close>✕</button></h2>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin:0 0 10px">${Object.entries(RENDER_STYLES).map(([k, v]) => `<button class="btn sm${k === st.style ? ' primary' : ''}" data-rs-style="${k}">${L(...v)}</button>`).join('')}</div>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin:0 0 10px;align-items:center"><span>${L('Arka plan', 'Backdrop')}</span>${Object.entries(RENDER_BACKDROPS).map(([k, v]) => `<button class="btn sm${k === studioBackdrop() ? ' primary' : ''}" data-rs-bg="${k}">${L(...v)}</button>`).join('')}</div>
    <div style="display:grid;grid-template-columns:auto 1fr auto;gap:6px 10px;align-items:center;margin-bottom:8px">
      <span>☀ ${L('Güneş yönü', 'Sun azimuth')}</span><input type="range" min="0" max="360" step="5" value="${st.az}" data-rs="az"><b>${st.az}°</b>
      <span>⛰ ${L('Güneş yüksekliği', 'Sun altitude')}</span><input type="range" min="${SUN_ALT_MIN}" max="85" step="1" value="${st.alt}" data-rs="alt"><b>${st.alt}°</b>
    </div>
    <div class="row" style="gap:6px;margin-bottom:8px">${Object.entries(SUN_PRESETS).map(([k, v]) => `<button class="btn sm" data-rs-sun="${k}">${L(...v[0])}</button>`).join('')}</div>
    ${siteSunHtml()}
    <div class="row" style="flex-wrap:wrap;gap:6px;margin:0 0 8px;align-items:center" title="${L('Gerçekçi ve Maket stillerinde ışık dengesi', 'Light balance for the Realistic and Maquette styles')}"><span>${L('Atmosfer', 'Atmosphere')}</span>${Object.entries(RENDER_MOODS).map(([k, v]) => `<button class="btn sm${k === (st.mood || 'day') ? ' primary' : ''}" data-rs-mood="${k}">${L(...v)}</button>`).join('')}</div>
    ${st.alt >= 6 ? `<div class="row" style="gap:8px;margin:0 0 8px"><label class="chk-pill"><input type="checkbox" data-rs="dayLights" ${ui.dayLights ? 'checked' : ''}> 💡 ${L('Gündüz ışıkları açık', 'Daytime lights on')}</label></div>` : ''}
    <div class="row" style="gap:10px;margin-bottom:10px;flex-wrap:wrap"><label>${L('Çözünürlük', 'Resolution')} <select data-rs="res">${opt(RENDER_RES, st.res)}</select></label><label>${L('Biçim', 'Format')} <select data-rs="format"><option value="png" ${st.format === 'png' ? 'selected' : ''}>PNG</option><option value="jpeg" ${st.format === 'jpeg' ? 'selected' : ''}>JPEG</option></select></label></div>
    <div class="rs-prev" style="background:${studioBackdrop() === 'sky' ? '#d6e8f5' : '#fff'};border-radius:8px;min-height:120px;display:flex;align-items:center;justify-content:center;overflow:hidden">${preview ? `<img src="${preview}" style="max-width:100%;max-height:40vh;display:block">` : `<span class="muted" style="color:#64748b">${L('Önizleme için 👁 Önizle', 'Press 👁 Preview to see it')}</span>`}</div>
    <div class="row" style="gap:8px;margin-top:10px"><button class="btn sm" data-rs-go="preview">👁 ${L('Önizle', 'Preview')}</button><button class="btn sm primary" data-rs-go="render">🎬 ${L('Render al ve indir', 'Render & download')}</button></div>`;
}
/* Konum, tarih ve saate göre güneş (#205). Konum + plan kuzeyi projede (P.site, SITE-SUN bloğu), tarih ve saat
   görünüm durumu (ui.studio.date / hour). Saat ya da tarih değişince güneş yönü / yüksekliği hesaplanır ve kaydırıcılar
   da güncellenir (elle sürükleyince elle değer geçerli olur). ▶ gölge çalışması saati gün doğumundan batımına oynatır. */
const pad2 = n => String(n).padStart(2, '0');
function todayStr() { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
const fmtHour = h => { const m = Math.round(((+h % 24) + 24) % 24 * 60); return pad2(Math.floor(m / 60) % 24) + ':' + pad2(m % 60); };
const dstOpts = cur => Object.entries(SITE_DST).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${L(v[0], v[1])}</option>`).join('');
function siteSunHtml() {
  const s = siteP(P), st = ui.studio, city = Object.keys(SITE_CITIES).find(k => SITE_CITIES[k][2] === s.lat && SITE_CITIES[k][3] === s.lon) || '';
  const num = (k, v, step, w) => `<input type="number" data-site="${k}" value="${v}" step="${step}" style="width:${w}px">`;
  const hr = st.hour != null ? st.hour : 12;
  return `<details class="rs-site" ${st.siteOpen ? 'open' : ''} style="margin:0 0 10px"><summary>📍 ${L('Konum, tarih ve saat', 'Location, date and time')}${s.has ? ` <span class="muted">· ${esc(city ? L(SITE_CITIES[city][0], SITE_CITIES[city][1]) : s.lat + '°, ' + s.lon + '°')}</span>` : ''}</summary>
    <div class="row" style="flex-wrap:wrap;gap:6px 10px;margin:8px 0;align-items:center">
      <label>${L('Şehir', 'City')} <select data-site="city"><option value="">${s.has ? L('Özel', 'Custom') : '—'}</option>${Object.entries(SITE_CITIES).map(([k, v]) => `<option value="${k}" ${k === city ? 'selected' : ''}>${L(v[0], v[1])}</option>`).join('')}</select></label>
      <label>${L('Enlem', 'Lat')} ${num('lat', s.lat, 0.01, 74)}</label><label>${L('Boylam', 'Lon')} ${num('lon', s.lon, 0.01, 78)}</label>
      <label title="${L('Standart saatin UTC farkı (yaz saati ayrıca eklenir)', 'UTC offset of standard time (daylight saving is added on top)')}">UTC ${num('tz', s.tz, 0.5, 52)}</label>
      <label>${L('Yaz saati', 'Daylight saving')} <select data-site="dst">${dstOpts(s.dst)}</select></label>
      <label title="${L('Gerçek kuzeyin plan yukarısından saat yönünde açısı', 'True north, degrees clockwise from the top of the plan')}">${L('Kuzey', 'North')} ${num('north', s.north, 1, 58)}°</label>
    </div>
    <div style="display:grid;grid-template-columns:auto 1fr auto;gap:6px 10px;align-items:center">
      <span>📅 ${L('Tarih', 'Date')}</span><input type="date" data-rs="date" value="${esc(st.date || todayStr())}"><span></span>
      <span>🕒 ${L('Saat', 'Time')}</span><input type="range" min="0" max="24" step="0.25" value="${hr}" data-rs="hour"><b>${fmtHour(hr)}</b>
    </div>
    <div class="row" style="gap:8px;margin-top:6px;align-items:center"><button class="btn sm" data-rs-anim>${studioAnimLabel()}</button><span class="muted" id="rsSunInfo"></span></div>
  </details>`;
}
const studioAnimLabel = () => (ui.studio.anim ? '⏸ ' + L('Durdur', 'Stop') : '▶ ' + L('Gölge çalışması (gün boyu)', 'Shadow study (whole day)'));
// saat / tarih / konumdan güneşi kur; kaydırıcıları ve etiketleri eşitle. final = bırakıldı (tam kurulum + gece kipi)
function studioSunFromTime(final) {
  const st = ui.studio;
  if (!st.date) st.date = todayStr();
  if (st.hour == null) st.hour = 12;
  const p = siteSun(siteP(P), st.date, st.hour); if (!p) return;
  st.az = Math.round(p.az); st.alt = Math.round(clamp(p.alt, SUN_ALT_MIN, 85) * 10) / 10;
  for (const k of ['az', 'alt']) { const el = document.querySelector(`#modal [data-rs="${k}"]`); if (el) { el.value = st[k]; if (el.nextElementSibling) el.nextElementSibling.textContent = Math.round(st[k]) + '°'; } }
  const info = $('#rsSunInfo'); if (info) info.textContent = p.alt < 0 ? L('Güneş ufkun altında', 'Sun below the horizon') : `☀ ${Math.round(p.trueAz)}° · ${Math.round(p.alt)}°${p.dst ? L(' · yaz saati', ' · daylight saving') : ''}`;
  if (!final) { liveSunSoon(); return; }
  if (st.alt < 1) { st.mood = 'night'; ensureFixPool(); } else if (st.mood === 'night') st.mood = 'day';
  syncNightUI(); liveSunDone(); assignFixLights();
}
// ▶ gölge çalışması: 12 sn'de gün doğumundan batımına; pencere kapanınca ya da yeniden basınca durur
function studioSunAnim(on) {
  const st = ui.studio; st.anim = !!on;
  const b = document.querySelector('#modal [data-rs-anim]'); if (b) b.textContent = studioAnimLabel();
  if (!st.anim) { studioSunFromTime(true); return; }
  if (!ui.live3d) setLive3D(true);
  const s = siteP(P), d = st.date || (st.date = todayStr());
  let h0 = 0, h1 = 24;
  for (let h = 0; h <= 24; h += 0.25) if (siteSun(s, d, h).alt > -2) { h0 = h; break; }
  for (let h = 24; h >= 0; h -= 0.25) if (siteSun(s, d, h).alt > -2) { h1 = h; break; }
  if (h1 <= h0) { h0 = 0; h1 = 24; } // kutup gecesi: tüm gün
  let last = performance.now();
  if (!(st.hour >= h0 && st.hour < h1)) st.hour = h0;
  const step = now => {
    if (!st.anim || ui.modal !== 'studio' || !ui.view3d) { st.anim = false; if (ui.view3d) applyLive3D(); return; }
    st.hour += (now - last) / 1000 * (h1 - h0) / 12; last = now;
    if (st.hour > h1) st.hour = h0;
    const el = document.querySelector('#modal [data-rs="hour"]'); if (el) { el.value = st.hour; if (el.nextElementSibling) el.nextElementSibling.textContent = fmtHour(st.hour); }
    studioSunFromTime(false); requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const studioOpts = () => ({ mood: ui.studio.mood || 'day', style: ui.studio.style, backdrop: studioBackdrop(), sun: { az: ui.studio.az, alt: ui.studio.alt }, longSide: RENDER_RES[ui.studio.res][2] || 0, format: ui.studio.format });
/* ---------- Doku penceresi: oluştur / yükle / AI'dan iste ----------
   Tek pencere (ui.modal === 'tex', durum ui.tx). Oluştur = paylaşılan TEXGEN bloğu (MCP create_texture ile aynı
   desen), PNG'ye çevrilip yüklenen görseller gibi saklanır. Yükle = dosya seç / sürükle-bırak; ad ve tekrar ölçüsü
   aynı pencerede (eski iki prompt() yerine). AI = isteği köprünün istek kuyruğuna yazar (aiSendRequest ile aynı uç).
   Seçili oda / döşeme varsa yeni doku doğrudan ona uygulanır (addTexture). */
function txState() {
  if (!ui.tx) ui.tx = { mode: 'gen', spec: texGenClean({ pattern: 'tile' }), up: null, ai: '', aiMsg: '' };
  return ui.tx;
}
function openTexDialog(mode) { const t = txState(); if (mode) t.mode = mode; if (ui.txStudio && t.mode === 'ai') t.mode = 'gen'; openModal(texDialogHtml(), 'tex'); }
const txTargets = () => ui.txStudio ? [] : selObjs().filter(x => x.kind === 'room' || x.kind === 'slab');
const txDefName = s => L(...TEXGEN_PATTERNS[s.pattern]) + ' ' + (s.pattern === 'hex' ? s.w : s.w + '×' + s.h);
// önizleme kutusu ≈ 2+ tekrar gösterir; w / h cm → px
const txBg = (url, w, h) => { const k = 300 / Math.max(240, 2.2 * w); return `url('${url}') 0 0 / ${(w * k).toFixed(2)}px ${(h * k).toFixed(2)}px repeat`; };
const TX_C2 = { tile: ['Derz rengi', 'Grout colour'], brick: ['Harç rengi', 'Mortar colour'], plank: ['Derz rengi', 'Seam colour'], basket: ['Derz rengi', 'Seam colour'], hex: ['Derz rengi', 'Grout colour'], checker: ['İkinci renk', 'Second colour'], terrazzo: ['Taneler', 'Chips'], stripe: ['İkinci renk', 'Second colour'] };
function texDialogHtml() {
  const t = txState(), n = txTargets().length;
  const tabs = [['gen', L('🎨 Desen oluştur', '🎨 Create pattern')], ['up', L('🖼 Görsel yükle', '🖼 Upload image')], ['ai', L('🤖 AI ile', '🤖 With AI')]].filter(x => !ui.txStudio || x[0] !== 'ai');
  const num = (attr, k, v, lbl, o = {}) => `<label style="display:flex;flex-direction:column;gap:2px;font-size:12px">${lbl}<input type="number" ${attr}="${k}" value="${v}" min="${o.min ?? 1}" max="${o.max ?? 500}" step="${o.step ?? 1}" style="width:90px"></label>`;
  let h = `<h2>${L('Doku ekle', 'Add texture')} <button class="btn sm" data-close>✕</button></h2>
    <div class="row" style="gap:6px;margin:0 0 10px;flex-wrap:wrap">${tabs.map(([k, v]) => `<button class="btn sm${k === t.mode ? ' primary' : ''}" data-tx-mode="${k}">${v}</button>`).join('')}</div>`;
  const nP = ui.txStudio ? ui.txStudio.length : 0;
  const nW = ui.txWall ? selObjs().filter(x => x.kind === 'wall').length : 0;
  const target = nW ? `<p class="muted" style="margin:8px 0 0">${L(`Seçili ${nW} duvarın ${ui.txWall}. yüzüne uygulanır.`, `Will be applied to face ${ui.txWall} of the ${nW} selected wall(s).`)}</p>` : nP ? `<p class="muted" style="margin:8px 0 0">${L(`Stüdyoda seçili ${nP} parçaya uygulanır.`, `Will be applied to the ${nP} selected part(s) in the studio.`)}</p>`
    : n ? `<p class="muted" style="margin:8px 0 0">${L(`Seçili ${n} oda / döşemeye uygulanır.`, `Will be applied to the ${n} selected room(s) / slab(s).`)}</p>` : '';
  if (t.mode === 'gen') {
    const s = t.spec, g = texGen(s), joint = !['checker', 'terrazzo', 'stripe'].includes(s.pattern);
    const wl = s.pattern === 'terrazzo' ? L('Tekrar genişliği (cm)', 'Repeat width (cm)') : s.pattern === 'hex' ? L('Karo genişliği (cm)', 'Tile width (cm)') : s.pattern === 'stripe' ? L('Tekrar genişliği (cm)', 'Repeat width (cm)') : L('Birim genişliği (cm)', 'Unit width (cm)');
    const hl = s.pattern === 'terrazzo' ? L('Tekrar yüksekliği (cm)', 'Repeat height (cm)') : s.pattern === 'stripe' ? L('Şerit genişliği (cm)', 'Stripe width (cm)') : L('Birim yüksekliği (cm)', 'Unit height (cm)');
    h += `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px">${Object.entries(TEXGEN_PATTERNS).map(([k, v]) => `<button class="btn sm${k === s.pattern ? ' primary' : ''}" data-tx-pat="${k}">${L(...v)}</button>`).join('')}</div>
      <div id="txPrev" style="height:170px;border-radius:8px;border:1px solid var(--line);margin-bottom:6px;background:${txBg(texGenUrl(g.svg), g.w, g.h)}"></div>
      <p class="muted" id="txInfo" style="margin:0 0 10px">${L('Bir tekrar', 'One repeat')}: ${g.w} × ${g.h} cm</p>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end">
        <label style="display:flex;flex-direction:column;gap:2px;font-size:12px">${L('Renk', 'Colour')}<input type="color" data-tx="color" value="${s.color}"></label>
        <label style="display:flex;flex-direction:column;gap:2px;font-size:12px">${L(...TX_C2[s.pattern])}<input type="color" data-tx="color2" value="${s.color2}"></label>
        ${num('data-tx', 'w', s.w, wl)}${s.pattern === 'hex' ? '' : num('data-tx', 'h', s.h, hl)}
        ${joint ? num('data-tx', 'joint', s.joint, L('Derz (cm)', 'Joint (cm)'), { min: 0, max: 10, step: 0.1 }) : ''}
        <label style="display:flex;flex-direction:column;gap:2px;font-size:12px">${L('Ton farkı', 'Shade variation')}<input type="range" data-tx="vary" min="0" max="0.6" step="0.02" value="${s.vary}"></label>
        <button class="btn sm" data-tx-seed title="${L('Ton dağılımını değiştir', 'Shuffle the shade pattern')}">🎲 ${L('Karıştır', 'Shuffle')}</button>
      </div>
      <label style="display:flex;flex-direction:column;gap:2px;font-size:12px;margin-top:10px">${L('Ad', 'Name')}<input type="text" data-tx="name" value="${esc(s.name)}" placeholder="${esc(txDefName(s))}" maxlength="60"></label>
      ${target}<div class="row" style="gap:8px;margin-top:12px"><button class="btn primary" data-tx-go>${L('＋ Dokuyu ekle', '＋ Add texture')}</button></div>`;
  } else if (t.mode === 'up') {
    const u = t.up;
    if (!u) h += `<div data-tx-file style="border:2px dashed var(--line-strong);border-radius:10px;padding:34px 16px;text-align:center;cursor:pointer">📂 ${L('Bir görsel seç ya da buraya bırak', 'Choose an image or drop it here')}<br><span class="muted" style="font-size:12px">${L('Karo, parke, taş, halı fotoğrafı… (en uzun kenar 1024 px’e küçültülür)', 'A tile, parquet, stone or carpet photo… (scaled to 1024 px on the long side)')}</span></div>`;
    else h += `<div id="txPrev" style="height:170px;border-radius:8px;border:1px solid var(--line);margin-bottom:10px;background:${txBg(u.data, u.w, u.h)}"></div>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end">
        <label style="display:flex;flex-direction:column;gap:2px;font-size:12px;flex:1;min-width:150px">${L('Ad', 'Name')}<input type="text" data-txu="name" value="${esc(u.name)}" maxlength="60"></label>
        ${num('data-txu', 'w', u.w, L('Tekrar genişliği (cm)', 'Repeat width (cm)'), { max: 5000 })}${num('data-txu', 'h', u.h, L('Tekrar yüksekliği (cm)', 'Repeat height (cm)'), { max: 5000 })}
        <button class="btn sm" data-tx-file>📂 ${L('Başka görsel', 'Other image')}</button>
      </div><p class="muted" style="margin:6px 0 0;font-size:12px">${L('Tekrar ölçüsü = görselin gerçekte kapladığı alan (ör. 4 karoluk bir fotoğraf için 120 × 120).', 'Repeat size = the real area the image covers (e.g. 120 × 120 for a photo of four 60 cm tiles).')}</p>
      ${target}<div class="row" style="gap:8px;margin-top:12px"><button class="btn primary" data-tx-go>${L('＋ Dokuyu ekle', '＋ Add texture')}</button></div>`;
  } else {
    const on = typeof brgConnected !== 'undefined' && brgConnected;
    h += `<p style="margin:0 0 8px">${L('Dokuyu tarif et; bağlı AI ajanın onu desen üreticisiyle ya da kendi çizdiği bir görselle oluşturup projeye ekler', 'Describe the texture; your connected AI agent creates it with the pattern generator or an image it makes, and adds it to the project')}${n ? L(' ve seçili odaya / döşemeye uygular.', ' and applies it to the selected room / slab.') : '.'}</p>
      <textarea data-tx="ai" rows="3" style="width:100%;box-sizing:border-box" placeholder="${L('ör. sıcak meşe balıksırtı parke, 10 × 60 cm tahtalar', 'e.g. warm oak herringbone parquet, 10 × 60 cm boards')}">${esc(t.ai)}</textarea>
      ${on ? `<div class="row" style="gap:8px;margin-top:10px;align-items:center"><button class="btn primary" data-tx-ai>🤖 ${L('Ajana gönder', 'Send to agent')}</button><span class="muted" id="txAiMsg">${esc(t.aiMsg)}</span></div>`
        : `<p class="muted" style="margin:10px 0 6px">${L('Bağlı bir AI ajanı yok. Kurulum bir kez yapılır; o zamana kadar “Desen oluştur” sekmesi çevrimdışı çalışır.', 'No AI agent is connected. Setup is a one-time step; until then the “Create pattern” tab works offline.')}</p><button class="btn sm" data-tx-aisetup>🤖 ${L('AI kurulumu…', 'Set up AI…')}</button>`}`;
  }
  return `<div class="txdlg">${h}</div>`;
}
function txRefreshPreview() {
  const t = txState(), el = $('#txPrev'); if (!el) return;
  if (t.mode === 'gen') { const g = texGen(t.spec); el.style.background = txBg(texGenUrl(g.svg), g.w, g.h); const i = $('#txInfo'); if (i) i.textContent = `${L('Bir tekrar', 'One repeat')}: ${g.w} × ${g.h} cm`; }
  else if (t.mode === 'up' && t.up) el.style.background = txBg(t.up.data, t.up.w, t.up.h);
}
function txLoadFile(file) {
  if (!file || !/^image\//.test(file.type)) return toast(L('Bir görsel dosyası seçin', 'Choose an image file'));
  const r = new FileReader();
  r.onload = async () => {
    try {
      const img = await downscaleImage(r.result, TEX_MAX, file.type === 'image/png' ? 'image/png' : 'image/jpeg');
      txState().up = { data: img.data, iw: img.w, ih: img.h, name: file.name.replace(/\.[^.]+$/, '').slice(0, 60), w: 60, h: Math.max(1, Math.round(60 * img.h / img.w)) };
      openTexDialog('up');
    } catch (er) { toast(L('Doku eklenemedi: ', 'Could not add texture: ') + er.message); }
  };
  r.onerror = () => toast(L('Dosya okunamadı: ', 'Could not read the file: ') + file.name);
  r.readAsDataURL(file);
}
function txPickFile() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => txLoadFile(inp.files && inp.files[0]); inp.click();
}
async function txAdd() {
  const t = txState();
  if (t.mode === 'gen') {
    const s = t.spec, g = texGen(s), url = texGenUrl(g.svg);
    let data = url; // PNG'ye çevir: yüklenen görsellerle aynı yol (3B doku, dışa aktarım); olmazsa SVG kalır
    try { data = (await downscaleImage(url, TEX_MAX, 'image/png')).data; } catch (e) { }
    addTexture(s.name || txDefName(s), g.w, g.h, data);
  } else if (t.mode === 'up' && t.up) {
    const u = t.up, w = clamp(+u.w || 60, 1, 5000), h = clamp(+u.h || w, 1, 5000);
    addTexture((u.name || '').trim() || L('Doku', 'Texture'), w, h, u.data); t.up = null;
  } else return;
  closeModal();
}
async function txAskAi() {
  const t = txState(), d = (t.ai || '').trim(); if (!d) return;
  const tg = txTargets().map(x => x.o.id);
  const text = 'Create a floor texture: "' + d + '". Use the create_texture tool (seamless pattern generator) or add_texture with an image you make'
    + (tg.length ? ', and apply it to ' + tg.join(', ') + ' (applyTo)' : '') + '. Pull the plan from the browser first, then push_to_browser.';
  try {
    const res = await brgFetch('/__requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }, 5000);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    t.ai = ''; t.aiMsg = L('Gönderildi ✓ — ajan dokuyu ekleyince burada görünür', 'Sent ✓ — the texture appears here when the agent adds it');
    if (typeof brgRefreshPending === 'function') brgRefreshPending();
  } catch (e) { t.aiMsg = L('Gönderilemedi — köprü kapalı', 'Could not send — bridge offline'); }
  if (ui.modal === 'tex') openTexDialog();
}
$('#modal').addEventListener('input', e => {
  if (ui.modal !== 'tex') return;
  const t = txState(), a = e.target.closest('[data-tx]'), b = e.target.closest('[data-txu]');
  if (a) {
    const k = a.dataset.tx;
    if (k === 'ai') { t.ai = a.value; return; }
    if (k === 'name') { t.spec.name = a.value.slice(0, 60); return; }
    if (a.value === '' && a.type === 'number') return; // yarım yazılmış sayı
    t.spec = texGenClean({ ...t.spec, [k]: a.type === 'number' || a.type === 'range' ? +a.value : a.value });
    txRefreshPreview();
  } else if (b && t.up) {
    const k = b.dataset.txu;
    if (k === 'name') { t.up.name = b.value; return; }
    if (!(+b.value > 0)) return;
    t.up[k] = +b.value;
    if (k === 'w' && t.up.iw) { t.up.h = Math.max(1, Math.round(t.up.w * t.up.ih / t.up.iw)); const hi = $('[data-txu="h"]'); if (hi) hi.value = t.up.h; } // oran korunur
    txRefreshPreview();
  }
});
$('#modal').addEventListener('click', e => {
  if (ui.modal !== 'tex') return;
  const t = txState(), m = e.target.closest('[data-tx-mode]');
  if (m) return openTexDialog(m.dataset.txMode);
  const p = e.target.closest('[data-tx-pat]');
  if (p) { t.spec = texGenClean({ pattern: p.dataset.txPat, seed: t.spec.seed, vary: t.spec.vary }); return openTexDialog(); }
  if (e.target.closest('[data-tx-seed]')) { t.spec.seed = Math.floor(Math.random() * 999999); return txRefreshPreview(); }
  if (e.target.closest('[data-tx-file]')) return txPickFile();
  if (e.target.closest('[data-tx-go]')) return txAdd();
  if (e.target.closest('[data-tx-ai]')) return txAskAi();
  if (e.target.closest('[data-tx-aisetup]')) return aiModal();
});
$('#modal').addEventListener('dragover', e => { if (ui.modal === 'tex') e.preventDefault(); });
$('#modal').addEventListener('drop', e => {
  if (ui.modal !== 'tex') return;
  e.preventDefault(); e.stopPropagation();
  txLoadFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
});
function openRenderStudio(preview) {
  if (!ui.view3d) { with3D(() => openRenderStudio(preview)); return; } // ilk giriş perdeyle
  if (ui.cut3d && T3) { restoreCutaway3D(); req3D(); }
  openModal(studioHtml(preview), 'studio');
}
$('#modal').addEventListener('input', e => {
  if (ui.modal !== 'studio') return;
  const t = e.target.closest('[data-rs]'); if (!t || t.type === 'checkbox') return;
  const k = t.dataset.rs;
  if (k === 'hour' || k === 'date') { // #205
    ui.studio[k] = k === 'hour' ? +t.value : t.value;
    if (k === 'hour' && t.nextElementSibling) t.nextElementSibling.textContent = fmtHour(t.value);
    if (ui.studio.anim) studioSunAnim(false); else studioSunFromTime(false);
    return;
  }
  ui.studio[k] = k === 'az' || k === 'alt' ? +t.value : t.value;
  if (t.nextElementSibling && (k === 'az' || k === 'alt')) t.nextElementSibling.textContent = t.value + '°';
  if (k === 'az' || k === 'alt') { syncLightsUI(); liveSunSoon(); } // canlı gerçekçi görünüm aynı güneşi kullanır (#81); sürüklerken hafif önizleme (#191)
});
$('#modal').addEventListener('change', e => {
  if (ui.modal !== 'studio') return;
  const sun = e.target.closest('[data-rs="az"], [data-rs="alt"]'); if (sun) { liveSunDone(); return; } // bırakınca tam kurulum (#191)
  if (e.target.closest('[data-rs="hour"], [data-rs="date"]')) { studioSunFromTime(true); return; }
  const sf = e.target.closest('[data-site]');
  if (sf) { // konum alanları projeye yazılır (tek commit), güneş yeni konuma göre kurulur (#205)
    const s = Object.assign({}, P.site), k = sf.dataset.site, cur = siteP(P);
    if (k === 'city') { const cc = SITE_CITIES[sf.value]; if (!cc) return; s.lat = cc[2]; s.lon = cc[3]; s.tz = cc[4]; delete s.dst; }
    else if (k === 'dst') { if (!cur.has) { s.lat = cur.lat; s.lon = cur.lon; s.tz = cur.tz; } s.dst = sf.value; }
    else {
      const v = sf.value === '' ? null : +String(sf.value).replace(',', '.');
      if ((k === 'lat' || k === 'lon') && !cur.has) { s.lat = cur.lat; s.lon = cur.lon; s.tz = cur.tz; }
      if (v === null || Number.isFinite(v)) s[k] = v;
    }
    P.site = s; cleanSite(P); ui.studio.siteOpen = true; commit();
    openRenderStudio(); studioSunFromTime(true); return;
  }
  const t = e.target.closest('[data-rs="dayLights"]'); if (!t) return;
  setDayLights(t.checked);
});
$('#modal').addEventListener('click', async e => {
  if (ui.modal !== 'studio') return;
  const s = e.target.closest('[data-rs-style]'); if (s) { ui.studio.style = s.dataset.rsStyle; openRenderStudio(); return; }
  const bg = e.target.closest('[data-rs-bg]'); if (bg) { ui.studio.backdrop = bg.dataset.rsBg; openRenderStudio(); return; }
  const p = e.target.closest('[data-rs-sun]'); if (p) { const v = SUN_PRESETS[p.dataset.rsSun]; ui.studio.az = v[1]; ui.studio.alt = v[2]; if (v[2] < 1) { ui.studio.mood = 'night'; ensureFixPool(); } else if (ui.studio.mood === 'night') ui.studio.mood = 'day'; syncNightUI(); applyLive3D(); assignFixLights(); openRenderStudio(); return; }
  if (e.target.closest('[data-rs-anim]')) { studioSunAnim(!ui.studio.anim); return; } // #205
  const sm = e.target.closest('.rs-site > summary'); if (sm) { ui.studio.siteOpen = !sm.parentElement.open; return; }
  const md = e.target.closest('[data-rs-mood]');
  if (md) { // sıcak akşam: alçak güneş + sıcak iç dolgu; gün ışığına dönünce güneş yeniden yükselir
    const st = ui.studio; st.mood = md.dataset.rsMood;
    if (st.mood === 'evening') { st.az = 285; st.alt = 10; } else if (st.mood === 'night') { if (st.alt > -6) st.alt = NIGHT_ALT; ensureFixPool(); } else if (st.alt < 20) st.alt = 42;
    syncNightUI();
    applyLive3D(); openRenderStudio(); return;
  }
  const g = e.target.closest('[data-rs-go]'); if (!g || ui.shot) return;
  if (g.dataset.rsGo === 'render') { closeModal(); export3DRender(false, studioOpts()); return; }
  ui.shot = true; g.disabled = true; lod3D(true);
  try { const url = await render3DHQ({ ...studioOpts(), longSide: 720, supersample: 1, frames: 1, format: 'jpeg' }); if (ui.modal === 'studio') openRenderStudio(url || null); }
  finally { ui.shot = false; }
});
