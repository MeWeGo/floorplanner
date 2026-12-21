'use strict';

/* ---------- 3B GPU önbelleği (#106) ----------
   Malzemeler (matCache: renk + saydamlık, yüzey türü), zemin / yüzey dokuları, cm ölçekli UV geometrileri, birim kutu /
   silindir / küre ve kenar çizgisi malzemesi T3.cache'te tema + detay seviyesi anahtarıyla build'ler arasında yaşar.
   Her build sonunda sahnede kullanılmayan girdiler bırakılır (bellek düz kalır); tema / detay değişince önbellek bütünüyle
   emekli edilir. Bırakılan malzemeler / dokular bir sonraki kare çizildikten sonra dispose edilir (dispose3DLater):
   o karede yeni malzemeler aynı shader programlarını devralır, böylece düzenleme sonrası yeniden derleme olmaz. */
function cache3D(lt, det) {
  const key = (lt ? 'l' : 'd') + det;
  let K = T3.cache;
  if (K && K.key === key) return K;
  if (K) dispose3DLater([...Object.values(K.matCache), K.lineMat, ...K.texs, ...Object.values(K.unit), ...Object.values(K.geo)]);
  const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 24), sph = new THREE.SphereGeometry(1, 16, 12);
  box.userData.closed = cyl.userData.closed = sph.userData.closed = true;
  K = T3.cache = { key, matCache: {}, floorTex: {}, stex: {}, geo: {}, texs: [],
    unit: { box, edges: new THREE.EdgesGeometry(box), cyl, sph },
    lineMat: new THREE.LineBasicMaterial({ color: lt ? 0x334155 : 0x64748b, transparent: true, opacity: .35 }) };
  return K;
}
function cache3DGeos(K) { return new Set(K ? [...Object.values(K.unit), ...Object.values(K.geo)] : []); }
function prune3DCache(K, S) {
  const mats = new Set(), geos = new Set(), tx = new Set(), drop = [];
  S.traverse(o => {
    if (o.material) for (const m of [].concat(o.material)) mats.add(m);
    if (o.userData && o.userData.litSwap) { mats.add(o.userData.litSwap.on); mats.add(o.userData.litSwap.off); }
    if (o.geometry) geos.add(o.geometry);
  });
  for (const m of mats) for (const p of ['map', 'bumpMap', 'roughnessMap', 'alphaMap']) { const t = m[p]; if (t) { tx.add(t); if (t.fpBump) tx.add(t.fpBump); if (t.fpRough) tx.add(t.fpRough); } }
  for (const k in K.matCache) if (!mats.has(K.matCache[k])) { drop.push(K.matCache[k]); delete K.matCache[k]; }
  for (const k in K.geo) if (!geos.has(K.geo[k])) { drop.push(K.geo[k]); delete K.geo[k]; }
  for (const k in K.floorTex) if (!tx.has(K.floorTex[k])) delete K.floorTex[k];
  for (const k in K.stex) if (!tx.has(K.stex[k])) delete K.stex[k];
  for (let i = K.texs.length - 1; i >= 0; i--) if (!tx.has(K.texs[i])) { drop.push(K.texs[i]); K.texs.splice(i, 1); }
  dispose3DLater(drop);
}
// GPU kaynağını bir sonraki 3B karesinden sonra bırak (draw3D → flush3DLater); 3B yoksa hemen
function dispose3DLater(list) {
  if (!list || !list.length) return;
  if (!T3) { for (const x of list) if (x && x.dispose) x.dispose(); return; }
  (T3.later || (T3.later = [])).push(...list); req3D();
}
function flush3DLater() {
  const l = T3 && T3.later; if (!l || !l.length) return;
  T3.later = []; for (const x of l) if (x && x.dispose) x.dispose();
}
// kalıcı ışıklar (#106): build her seferinde renk / şiddet / konumu baştan yazar (canlı görünüm onları değiştirir)
function lights3D() {
  if (!T3.lights) T3.lights = { hemi: new THREE.HemisphereLight(0xffffff, 0x667788, 0.4), dl: new THREE.DirectionalLight(0xfff6e8, 0.5), fill: new THREE.DirectionalLight(0xdbeafe, 0.2) };
  return T3.lights;
}
function slopedWallPrismGeo(tpP, tpM, botP, botM, L, t) {
  const pos = [], hz = t / 2, bP = i => Array.isArray(botP) ? botP[i] : botP, bM = i => Array.isArray(botM) ? botM[i] : botM;
  const tri = (a, b, c) => pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  for (let i = 0; i + 1 < tpP.length; i++) {
    const x0 = tpP[i][0] - L / 2, x1 = tpP[i + 1][0] - L / 2;
    if (x1 - x0 < 1e-4) continue;
    const bp0 = bP(i), bp1 = bP(i + 1), bm0 = bM(i), bm1 = bM(i + 1);
    const p0 = Math.max(bp0, tpP[i][1]), p1 = Math.max(bp1, tpP[i + 1][1]);
    const m0 = Math.max(bm0, tpM[i][1]), m1 = Math.max(bm1, tpM[i + 1][1]);
    if (p0 > bp0 + 0.01 || p1 > bp1 + 0.01) quad([x0, bp0, hz], [x1, bp1, hz], [x1, p1, hz], [x0, p0, hz]);
    if (m0 > bm0 + 0.01 || m1 > bm1 + 0.01) quad([x1, bm1, -hz], [x0, bm0, -hz], [x0, m0, -hz], [x1, m1, -hz]);
    quad([x0, p0, hz], [x1, p1, hz], [x1, m1, -hz], [x0, m0, -hz]);
    quad([x0, bm0, -hz], [x1, bm1, -hz], [x1, bp1, hz], [x0, bp0, hz]);
  }
  const n = tpP.length - 1, xs = tpP[0][0] - L / 2, xe = tpP[n][0] - L / 2;
  const ps = Math.max(bP(0), tpP[0][1]), ms = Math.max(bM(0), tpM[0][1]), pe = Math.max(bP(n), tpP[n][1]), me = Math.max(bM(n), tpM[n][1]);
  if (ps > bP(0) + 0.01 || ms > bM(0) + 0.01) quad([xs, bM(0), -hz], [xs, bP(0), hz], [xs, ps, hz], [xs, ms, -hz]);
  if (pe > bP(n) + 0.01 || me > bM(n) + 0.01) quad([xe, bP(n), hz], [xe, bM(n), -hz], [xe, me, -hz], [xe, pe, hz]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}
// nervür / kaset döşeme alt dişleri (#237): (s.pts, holes) üçgenlerine kırpılmış tek birleşik BufferGeometry
function slabRibsGeo3D(s, holes, sp) {
  const axes = slabRibAxes(s.pts, sp);
  if (!axes.length) return null;
  const contour = s.pts.map(p => new THREE.Vector2(p.x, p.y));
  const holeArr = (holes || []).filter(h => h && h.length >= 3).map(h => h.map(q => new THREE.Vector2(q.x, q.y)));
  const triIdx = THREE.ShapeUtils.triangulateShape(contour, holeArr);
  if (!triIdx.length) return null;
  const verts = [...s.pts];
  const extEdge = new Set();
  const addLoop = (start, len) => {
    for (let i = 0; i < len; i++) {
      const a = start + i, b = start + (i + 1) % len;
      extEdge.add(a < b ? a + ',' + b : b + ',' + a);
    }
  };
  addLoop(0, s.pts.length);
  for (const h of holes || []) if (h && h.length >= 3) { const st = verts.length; verts.push(...h); addLoop(st, h.length); }
  const isExt = (a, b) => extEdge.has(a < b ? a + ',' + b : b + ',' + a);

  const a1 = axes[0], d1 = a1.dir, n1 = a1.n, hw = sp.ribW / 2;
  const isWaffle = sp.st === 'waffle' && axes.length > 1;
  const a2 = isWaffle ? axes[1] : null;
  const uCuts = isWaffle ? a2.vs.map(u => [u - hw, u + hw]) : null;
  const yTop = -sp.topT, yBot = -(sp.topT + sp.ribH);

  const tris = [];
  for (const [i0, i1, i2] of triIdx) {
    let p0 = verts[i0], p1 = verts[i1], p2 = verts[i2], a = i0, b = i1, c = i2;
    const area = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
    if (Math.abs(area) < 1e-3) continue;
    if (area < 0) { const tp = p1; p1 = p2; p2 = tp; const ti = b; b = c; c = ti; }
    const ps = [
      { x: p0.x, y: p0.y, ext: isExt(a, b) ? 1 : 0 },
      { x: p1.x, y: p1.y, ext: isExt(b, c) ? 1 : 0 },
      { x: p2.x, y: p2.y, ext: isExt(c, a) ? 1 : 0 },
    ];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of ps) {
      const u = q.x * d1.x + q.y * d1.y, v = q.x * n1.x + q.y * n1.y;
      if (u < u0) u0 = u; if (u > u1) u1 = u;
      if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    tris.push({ ps, u0, u1, v0, v1 });
  }
  if (!tris.length) return null;

  const clipHalf = (poly, ax, ay, d, clipExt) => {
    if (!poly.length) return poly;
    const out = [], n = poly.length;
    for (let i = 0; i < n; i++) {
      const A = poly[i], B = poly[(i + 1) % n];
      const da = A.x * ax + A.y * ay - d, db = B.x * ax + B.y * ay - d;
      const inA = da >= -1e-6, inB = db >= -1e-6;
      if (inA && inB) out.push({ x: A.x, y: A.y, ext: A.ext });
      else if (inA && !inB) {
        out.push({ x: A.x, y: A.y, ext: A.ext });
        const t = da / (da - db);
        out.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, ext: clipExt });
      } else if (!inA && inB) {
        const t = da / (da - db);
        out.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, ext: A.ext });
      }
    }
    return out;
  };

  const pos = [];
  const tri = (ax, ay, az, bx, by, bz, cx, cy, cz) => pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  const quad = (ax, ay, bx, by) => {
    tri(ax, yTop, ay, bx, yTop, by, bx, yBot, by);
    tri(ax, yTop, ay, bx, yBot, by, ax, yBot, ay);
  };
  const emitPoly = poly => {
    const clean = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      if (Math.hypot(B.x - A.x, B.y - A.y) > 1e-3) clean.push(A);
    }
    if (clean.length < 3) return;
    let area = 0;
    for (let i = 0; i < clean.length; i++) { const A = clean[i], B = clean[(i + 1) % clean.length]; area += A.x * B.y - B.x * A.y; }
    if (area < 1e-2) return;
    const p0 = clean[0];
    for (let i = 1; i + 1 < clean.length; i++) tri(p0.x, yBot, p0.y, clean[i].x, yBot, clean[i].y, clean[i + 1].x, yBot, clean[i + 1].y);
    for (let i = 0; i < clean.length; i++) {
      const A = clean[i], B = clean[(i + 1) % clean.length];
      if (!A.ext) continue;
      if (A.ext === 2 && uCuts) {
        const uA = A.x * d1.x + A.y * d1.y, uB = B.x * d1.x + B.y * d1.y, du = uB - uA;
        if (Math.abs(du) > 1e-3) {
          const ivs = subIntervals([[Math.min(uA, uB), Math.max(uA, uB)]], uCuts);
          for (const [s0, s1] of ivs) {
            const t0 = (du > 0 ? s0 - uA : uA - s1) / Math.abs(du);
            const t1 = (du > 0 ? s1 - uA : uA - s0) / Math.abs(du);
            quad(A.x + (B.x - A.x) * t0, A.y + (B.y - A.y) * t0, A.x + (B.x - A.x) * t1, A.y + (B.y - A.y) * t1);
          }
          continue;
        }
      }
      quad(A.x, A.y, B.x, B.y);
    }
  };

  const vClipFlag = isWaffle ? 2 : 1;
  for (const vk of a1.vs) {
    const lo = vk - hw, hi = vk + hw;
    for (const tr of tris) {
      if (tr.v1 <= lo + 1e-3 || tr.v0 >= hi - 1e-3) continue;
      let q = clipHalf(tr.ps, n1.x, n1.y, lo, vClipFlag);
      q = clipHalf(q, -n1.x, -n1.y, -hi, vClipFlag);
      if (q.length >= 3) emitPoly(q);
    }
  }

  if (isWaffle) {
    const gaps = [];
    let prev = a1.v0 - 1;
    for (const vk of a1.vs) {
      const g1 = vk - hw;
      if (g1 - prev > 0.2) gaps.push([prev, g1]);
      prev = vk + hw;
    }
    if (a1.v1 + 1 - prev > 0.2) gaps.push([prev, a1.v1 + 1]);
    for (const uj of a2.vs) {
      const uLo = uj - hw, uHi = uj + hw;
      for (const tr of tris) {
        if (tr.u1 <= uLo + 1e-3 || tr.u0 >= uHi - 1e-3) continue;
        let qU = clipHalf(tr.ps, d1.x, d1.y, uLo, 1);
        qU = clipHalf(qU, -d1.x, -d1.y, -uHi, 1);
        if (qU.length < 3) continue;
        for (const [g0, g1] of gaps) {
          if (tr.v1 <= g0 + 1e-3 || tr.v0 >= g1 - 1e-3) continue;
          let q = clipHalf(qU, n1.x, n1.y, g0, 0);
          q = clipHalf(q, -n1.x, -n1.y, -g1, 0);
          if (q.length >= 3) emitPoly(q);
        }
      }
    }
  }

  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}
// katmanlı yapı (#236): katman listesi → T kalınlığına oranlı bantlar. t = bant kalınlığı, z = bant ortası (+T/2 = ilk katmanın yüzü,
// 2B wallCompSvg ile aynı: comp[0] duvar normali / 1. yüz tarafında), top = üstten derinlik (döşemelerde ilk katman en üstte)
function compBands(comp, T) {
  const tot = compTotalT(comp) || 1; let acc = 0;
  return comp.map(l => { const t = T * (+l.t || 0) / tot, b = { t, z: T / 2 - acc - t / 2, top: acc, col: compLayerCol(l) }; acc += t; return b; }).filter(b => b.t > 0.05);
}
function build3D(keepCam = false) {
  T3.rebuilt = true; req3D();
  sync3DFloors();
  const lt = isLight(), S = T3.scene;
  if (T3.fpPrev) S.remove(T3.fpPrev); // 3B araç önizlemesi de kalıcıdır
  if (T3.ghost) S.remove(T3.ghost); // 3B yerleştirme hayaleti kalıcıdır: sahne temizliğinde dispose edilmesin
  if (T3.avatars) for (const a of T3.avatars.values()) S.remove(a.g); // canlı odadaki yürüyen figürleri de
  if (typeof clearSecCaps === 'function') clearSecCaps(); // kesit kapakları build sonunda applySecClip ile yeniden kurulur (#240)
  // sahne sınırları (ışık gölge kamerası ve kamera sığdırma için) — çizimden ÖNCE hesaplanır
  let all = null;
  P.floors.forEach(f => {
    if (!v3dShown(f)) return;
    const b = contentBounds(f);
    if (b) all = all ? { x0: Math.min(all.x0, b.x0), y0: Math.min(all.y0, b.y0), x1: Math.max(all.x1, b.x1), y1: Math.max(all.y1, b.y1) } : b;
  });
  if (!all) all = { x0: 0, y0: 0, x1: 1000, y1: 700 };
  const cx = (all.x0 + all.x1) / 2, cz = (all.y0 + all.y1) / 2, sz = Math.max(all.x1 - all.x0, all.y1 - all.y0, 400);
  // detay seviyesi: çok yoğun planlarda parça kenarları/kasa/gölge detayı otomatik azaltılır.
  // Dokular det'e bağlı değil (#253): önbellekte paylaşılırlar, kapatmak eşiği aşınca tüm modeli bir anda düz renge çeviriyordu
  let nObj = 0;
  P.floors.forEach(f => { if (!v3dShown(f)) return; nObj += f.walls.length * 5 + f.ops.length * 6 + f.furn.length * 8 + f.rooms.length; });
  const det = det3DFor(nObj);
  if (!det && det3DMode() === 'auto' && !ui.det3dWarned) { ui.det3dWarned = true; toast(L('Büyük plan: 3B detayı hız için azaltıldı (☰ → 3B detay: Yüksek)', 'Large plan: 3D detail lowered for speed (☰ → 3D detail: High)')); }
  T3.det = !!det; // lamba gölgeleri yalnızca detay açıkken (#128)

  // #106: malzemeler, dokular ve birim geometriler build'ler arasında korunur (tema / detay değişince yenilenir);
  // böylece bir düzenleme shader derletmez ve dokuları yeniden yüklemez. Eski sahnenin geri kalanı bırakılır:
  // geometriler hemen, malzemeler bir sonraki kare çizildikten sonra (shader programları yeni malzemelere geçsin).
  // canlı görünümün geçici malzemeleri önce geri alınır: yeniden kullanılan gruplar (eşya, duvar) kendi malzemesi ve kenar
  // çizgileriyle gelir, önbellek temizliği de onları kullanımda görür. applyLive3D build sonunda yeniden giydirir (#108)
  if (T3.live && T3.live.real) { T3.live.real.restore(); T3.live.real.restore = () => {}; }
  const K = cache3D(lt, det), keepGeo = cache3DGeos(K);
  // değişmeyen eşyanın 3B grubu yeniden kurulmaz (#perf): aynı önbellek (tema / detay) ve aynı eşya metni → eski grup yeniden eklenir.
  // Adayların geometrileri hemen atılmaz; kullanılmayanlar build sonunda (yeni sahnede yoksa) atılır.
  const reuse = T3.furnKeep && T3.furnKeep.K === K ? T3.furnKeep.map : null, reuseGeo = new Set(), furnKeep = new Map();
  // değişmeyen duvarın grubu (açıklıklarıyla birlikte) da aynı kuralla geri gelir (#108)
  const reuseW = T3.wallKeep && T3.wallKeep.K === K ? T3.wallKeep.map : null, wallKeep = new Map();
  for (const mp of [reuse, reuseW]) if (mp) for (const e of mp.values()) e.g.traverse(o => { if (o.geometry) reuseGeo.add(o.geometry); });
  {
    const geos = new Set(); S.traverse(o => { if (o.geometry && !keepGeo.has(o.geometry) && !reuseGeo.has(o.geometry)) geos.add(o.geometry); if (o.isInstancedMesh && o.dispose) o.dispose(); });
    for (const gg of geos) gg.dispose();
    if (T3.mats) dispose3DLater(T3.mats);
    T3.mats = null;
  }
  while (S.children.length) S.remove(S.children[0]);
  S.background = new THREE.Color(lt ? 0xe8e3d9 : 0x0b0f14);

  // ışıklar kalıcıdır (#106): gölge haritası yalnızca çözünürlük değişince yeniden ayrılır
  const { hemi, dl, fill } = lights3D();
  hemi.color.setHex(0xffffff); hemi.groundColor.setHex(lt ? 0x667788 : 0x1e293b); hemi.intensity = lt ? 0.32 : 0.5; S.add(hemi);
  dl.color.setHex(0xfff6e8); dl.intensity = lt ? 0.5 : 0.45;
  dl.position.set(cx + sz * 0.75, sz * 1.7, cz + sz * 0.85);
  dl.target.position.set(cx, 0, cz); S.add(dl.target);
  dl.castShadow = true;
  const shadowRes = nObj < 700 ? 2048 : 1024;
  if (dl.shadow.mapSize.x !== shadowRes || dl.shadow.mapSize.y !== shadowRes) { dl.shadow.mapSize.set(shadowRes, shadowRes); if (dl.shadow.map) { dl.shadow.map.dispose(); dl.shadow.map = null; } }
  const ext = sz * 0.95 + 200, sc3 = dl.shadow.camera;
  sc3.left = -ext; sc3.right = ext; sc3.top = ext; sc3.bottom = -ext; sc3.near = 10; sc3.far = sz * 5 + 4000;
  sc3.updateProjectionMatrix();
  dl.shadow.bias = -0.0004; dl.shadow.normalBias = 1.2;
  S.add(dl);
  fill.color.setHex(0xdbeafe); fill.intensity = lt ? 0.14 : 0.24;
  fill.position.set(cx - sz * 0.9, sz * 0.55, cz - sz * 0.7); S.add(fill);

  const matCache = K.matCache, extraMats = [], texs = K.texs, floorTex = K.floorTex;
  // alt parça yüzeyleri (#93): sf(tür, renk) etiketli renkler türün malzemesini / paylaşılan dokusunu / cm ölçekli UV'sini alır
  const sctx = { cache: matCache, texs, stex: K.stex, geo: K.geo, det };
  const mat = (c, o) => { if (surfOf(c)) return surfMat(c.fk, c.c, o, sctx); const k = c + '|' + (o || ''); return matCache[k] || (matCache[k] = new THREE.MeshLambertMaterial({ color: c, ...(o ? { transparent: true, opacity: o } : {}), side: THREE.DoubleSide })); };
  const lineMat = K.lineMat;
  // paylaşılan birim geometriler: her parça için yeni tampon ayırmak yerine ölçeklenir (T3.cache'te kalıcı)
  const unitBox = K.unit.box, unitEdges = K.unit.edges, unitCyl = K.unit.cyl, unitSph = K.unit.sph;
  const box = (parent, w, h, d, color, x, y, z, ry = 0, op, edges = true, cast) => {
    const m = new THREE.Mesh(surfGeo('box', w, h, d, color, sctx) || unitBox, mat(color, op)), see = op || m.material.transparent;
    m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.y = ry; parent.add(m);
    m.receiveShadow = true; m.castShadow = cast === undefined ? (!see && w * h * d > 6000) : cast;
    if (edges && !op) { const l = new THREE.LineSegments(unitEdges, lineMat); l.scale.copy(m.scale); l.position.copy(m.position); l.rotation.y = ry; parent.add(l); }
    return m;
  };
  // ilk bandı taşıyan döşeme ağının altına kalan katman plakaları (çocuk ağ: seçim / sürükleme üst ağdan gelir)
  const compPlates = (m, shp, bands) => { for (let i = 1; i < bands.length; i++) { const b = bands[i], lg = new THREE.ExtrudeGeometry(shp, { depth: b.t, bevelEnabled: false }); lg.rotateX(Math.PI / 2); const lm = new THREE.Mesh(lg, mat(b.col)); lm.position.y = -b.top; lm.castShadow = lm.receiveShadow = true; m.add(lm); } };
  const cyl = (parent, r, hh, color, x, y, z, seg = 20, op, rz) => {
    const m = new THREE.Mesh(surfGeo('cyl', 2 * r, hh, 2 * (rz || r), color, sctx) || unitCyl, mat(color, op)); m.scale.set(r, hh, rz || r); m.position.set(x, y, z);
    m.receiveShadow = true; m.castShadow = !op && r * r * hh > 1200; parent.add(m); return m;
  };
  const sph = (parent, r, color, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(surfGeo('sphere', 2 * r * sx, 2 * r * sy, 2 * r * sz, color, sctx) || unitSph, mat(color)); m.scale.set(r * sx, r * sy, r * sz); m.position.set(x, y, z);
    m.receiveShadow = true; m.castShadow = r * r * r > 1200; parent.add(m); return m;
  };
  // parçalı mobilya malzemesi: mat (matte | gloss | metal | glass, #93: wood | fabric | stone … | tex:<id>); matCache'te tutulur ki sonraki build'de dispose edilsin
  const pmat = (c, kind) => partMat(c, kind, mat, sctx);
  // merge: parçalı eşyanın parçaları malzeme başına tek ağda birleşir (#perf: 19 bin parça = 19 bin çizim çağrısı); exGeo: aynı ekstrüzyon bir kez üçgenlenir
  const furnCtx = { merge: true, exGeo: new Map(), box, cyl, sph, mat, det, pmat, pgeo: (type, ex, ey, ez, kind) => surfGeo(type, ex, ey, ez, sf(kind, 0), sctx), unit: { box: unitBox, cyl: unitCyl, sph: unitSph } };
  // aydınlatma (#121): armatür listesi + hale / zemin lekesi (malzemeler renk başına bu kurulumda bir kez, sonraki kurulumda atılır)
  T3.fixList = []; T3.autoLights = [];
  const glowMats = new Map(), glowMat = (col, op, plane) => {
    const key = (plane ? 'p' : 's') + col + op; let m = glowMats.get(key); if (m) return m;
    const o2 = { map: glowTex(), color: new THREE.Color(col), transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending };
    m = plane ? new THREE.MeshBasicMaterial({ ...o2, polygonOffset: true, polygonOffsetFactor: -2 }) : new THREE.SpriteMaterial(o2);
    glowMats.set(key, m); extraMats.push(m); return m;
  };
  let patchGeo = null;
  // bir ışık noktası: havuz listesine girer + hale + zemin lekesi. x / z plan, ay dünya kotu; strip = şerit LED (len cm, ang plan açısı °)
  const glowAt = (o, fidx, q, x, z, ay, floorY, strip) => {
    const ent = { o, fidx, on: q.on, kind: q.kind, lm: q.lm, col: q.col, beam: q.beam, x, y: ay, z, fy: floorY, halos: [] }; T3.fixList.push(ent);
    if (!q.on) return;
    const t = lmToThree(q.lm), len = strip ? strip.len : 0, a = strip ? strip.ang * Math.PI / 180 : 0;
    // şerit: boyunca birkaç küçük hale (en çok 6); diğerleri tek hale (görünürlüğü syncFixVisuals yönetir)
    const n = len > 60 ? Math.min(6, Math.ceil(len / 50)) : 1, sz = (16 + Math.sqrt(q.lm) * 0.9) / Math.sqrt(n), spm = glowMat(q.col, 0.72);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? (i / (n - 1) - 0.5) * len * 0.9 : 0, sp = new THREE.Sprite(spm);
      sp.scale.set(sz, sz, 1); sp.position.set(x + u * Math.cos(a), ay - (q.kind === 'spot' ? 2 : 0), z + u * Math.sin(a)); sp.userData.fpDecal = true; sp.visible = false; sp.raycast = () => {}; S.add(sp); ent.halos.push(sp);
    }
    if (ay - floorY < 20 || ay - floorY > 900) return;
    if (!patchGeo) { patchGeo = new THREE.PlaneGeometry(1, 1); patchGeo.rotateX(-Math.PI / 2); }
    const pr = t.d * (q.kind === 'spot' ? 0.32 : 0.5), pm = new THREE.Mesh(patchGeo, glowMat(q.col, 0.22, true));
    pm.scale.set(pr * 2 + len, 1, pr * 2); pm.rotation.y = -a; pm.position.set(x, floorY + 1.3, z); pm.renderOrder = 2; pm.userData.fpDecal = true; pm.visible = false; pm.raycast = () => {}; S.add(pm); ent.patch = pm; // gerçek ışık atanınca gizlenir (duvar arkasına taşmasın, #128)
  };
  const fixGlow3D = (o, fidx, fy, floorY) => glowAt(o, fidx, lightP(o), o.x, o.y, fy + fixAnchor(o), floorY);
  // mobilya stüdyosunda yapılmış eşyanın ışıklı parçaları (ampul / spot / şerit LED): her biri ayrı bir ışık noktası
  const partGlow3D = (o, fidx, fy, floorY) => { for (const e of partLightSpots(o)) { glowAt(o, fidx, e.q, e.x, e.y, fy + e.z, floorY, e.q.strip ? e : null); T3.fixList[T3.fixList.length - 1].part = true; } };
  let elev = 0;
  T3.cutWalls = []; T3.cutExtras = []; const cutWallObjs = new Set();
  const furnBuilt = []; // aynı eşyalar sonra tek InstancedMesh'te çizilir (furnInstances3D)
  P.floors.forEach((f, fidx) => {
    if (!v3dShown(f)) return;
    elev = v3dElev(fidx); // görünen katlar gerçek kotunda; en alttaki görünen kat zeminde (#85)
    f = visFloor(f, false, true); // gizli katmanlar 3B'de de yok (#32); katman yükseltisi uygulanır // kat seçici: yalnızca seçili kat çizilir
    // zemin plakası: duvarların dış konturunu izleyen poligon — açılı planlarda AABB gibi taşmaz
    const slabCol = lt ? 0xded8cc : (fidx === 0 ? 0x171e29 : 0x232b38);
    // kat döşemesi malzemesi (issue #12): kullanıcı seçtiyse üst yüze doku/renk, yan yüzler düz
    const sKind = finishKind(f.slabFloor), custom = !!(sKind || f.slabColor);
    let slabMat = mat(slabCol), slabWater = null;
    if (custom) {
      const sc = f.slabColor || '#cbd5e1';
      let top = mat(sc);
      if (sKind && sKind !== 'glass') { // dokular det'ten bağımsız (#253)
        const fm = floorMat(sKind, sc, lt, { floorTex, texs }); extraMats.push(fm);
        if (sKind === 'water') { slabWater = fm; top = mat(waterBed(sc)); } else top = fm;
      }
      slabMat = [top, mat(shade(sc, -0.25))];          // ExtrudeGeometry: grup 0 = kapaklar, grup 1 = yanlar
    }
    // su (#39): kapak opak yatak, üstüne +0.3 cm'de ayrı yarı saydam yüzey (aynı düzlemde titremez; odalar +0.6'da)
    const addWater = (shp, y, wm) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(shp), wm); m.rotation.x = Math.PI / 2; m.position.y = y; m.receiveShadow = true; m.renderOrder = 2; S.add(m); };
    // döşeme boşlukları (issue #23): tamamen içinde kaldıkları plakada / oda zemininde Shape.holes ile gerçek delik
    // cam döşeme (#57): cam odalar alttaki plakayı (ve onu içeren odaları) boşluk gibi deler; cam panel + çerçeve + 100 cm derzler
    const glassRooms = f.rooms.filter(r => r.pts && r.pts.length >= 3 && finishKind(r.floor) === 'glass');
    // ±0'ın altına inen eğimli oda (süzgeç, eğimli zemin): kat döşemesinden kesilir, eğimi izleyen kendi döşeme bloğu boşluğu doldurur
    const dipRooms = f.rooms.filter(r => r.pts && r.pts.length >= 3 && !glassRooms.includes(r) && surfSloped(r) && roomSlabT(r) > 0 && r.hp.some(q => +q.z < 0));
    const glassCuts = [...glassRooms, ...dipRooms, ...(f.slabs || []).filter(s => s.pts && s.pts.length >= 3 && finishKind(s.floor) === 'glass')];
    const glassMat = fr => { const m = new THREE.MeshPhongMaterial({ color: fr ? 0xe8f2f7 : 0x9fd3ee, transparent: true, opacity: fr ? 0.65 : 0.35, shininess: 90, specular: 0xffffff, depthWrite: false, side: THREE.DoubleSide }); extraMats.push(m); return m; };
    const glassFloor = (pts, top, th, fr, holes) => {
      const shp = new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y)));
      for (const hh of holes || []) shp.holes.push(new THREE.Path(hh.map(q => new THREE.Vector2(q.x, q.y))));
      const geo = new THREE.ExtrudeGeometry(shp, { depth: th, bevelEnabled: false }); geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(geo, glassMat(fr)); m.position.y = top; m.renderOrder = 3; m.userData.glassFloor = true; S.add(m);
      const fc = lt ? 0x8e9aa8 : 0x94a3b8, fw = 6;
      pts.forEach((p, i) => { // çevre çerçevesi (alüminyum / çelik)
        const q = pts[(i + 1) % pts.length], Ln = dist(p, q); if (Ln < 1) return;
        box(S, Ln + fw, fw, fw, fc, (p.x + q.x) / 2, top - fw / 2, (p.y + q.y) / 2, -Math.atan2(q.y - p.y, q.x - p.x), 0, false);
      });
      if (!det) return m;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      let n = 0; const J = 100, MAXJ = 80;
      for (let x = Math.ceil((x0 + 1) / J) * J; x < x1 - 1 && n < MAXJ; x += J) for (const [a, b] of lineCutIntervals(pts, { x, y: 0 }, { x: 0, y: 1 })) { box(S, 3, 2, b - a, fc, x, top - 1, (a + b) / 2, 0, 0, false); n++; }
      for (let y = Math.ceil((y0 + 1) / J) * J; y < y1 - 1 && n < MAXJ; y += J) for (const [a, b] of lineCutIntervals(pts, { x: 0, y }, { x: 1, y: 0 })) { box(S, b - a, 2, 3, fc, (a + b) / 2, top - 1, y, 0, 0, false); n++; }
      return m;
    };
    const withHoles = (shp, pts, self) => {
      for (const h of voidHoles([...(f.voids || []), ...glassCuts.filter(r => r !== self)], pts)) shp.holes.push(new THREE.Path(h.map(q => new THREE.Vector2(q.x, q.y))));
      return shp;
    };
    for (const pts of slabPolys(f)) {
      if (sKind === 'glass') { glassFloor(pts, elev, 6, f.glass === 'frosted', voidHoles(f.voids, pts)); continue; } // tüm kat cam (#57)
      const shp = withHoles(new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y))), pts);
      const geo = new THREE.ExtrudeGeometry(shp, { depth: 20, bevelEnabled: false });
      geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(geo, slabMat);
      m.position.y = elev; m.receiveShadow = true;
      if (!custom) m.userData.slab = true;            // the render may swap it for the light slab (user materials stay)
      S.add(m);
      if (slabWater) addWater(shp, elev + 0.3, slabWater);
    }
    // serbest döşemeler (issue #22): duvar gerektirmeyen balkon/teras plakası; üst yüz = kat kotu + kot farkı.
    // +0.2 cm otomatik plakayla aynı düzlemde titremesin; çakışan döşemeler birbirini itmez (koyulan kotta kalır)
    const slabs = (f.slabs || []).filter(s => s.pts && s.pts.length >= 3);
    slabs.forEach((s, si) => {
      const cTop = hasComp(s) ? s.comp[0] : null, cBot = hasComp(s) ? s.comp[s.comp.length - 1] : null;
      const sp = slabP(s), t = sp.totalT, plateT = sp.st === 'solid' ? clamp(+s.t || 20, 5, 100) : sp.topT, sc = (cTop && cTop.col) || s.color || (lt ? '#c9c3b8' : '#3a4352'), kind = finishKind((cTop && cTop.fin) || s.floor);
      if (kind === 'glass') { glassFloor(s.pts, elev + (+s.off || 0) + 0.2, Math.min(clamp(+s.t || 20, 5, 100), 8), s.glass === 'frosted', voidHoles(f.voids, s.pts)).userData.slabId = s.id; return; } // cam köprü / balkon (#57)
      let top = mat(sc), water = null;
      if (kind) {
        const fm = floorMat(kind, sc, lt, { floorTex, texs }); extraMats.push(fm);
        if (kind === 'water') { water = fm; top = mat(waterBed(sc)); } else top = fm;
      }
      const holes = voidHoles([...(f.voids || []), ...glassCuts.filter(r => r !== s)], s.pts);
      const shp = new THREE.Shape(s.pts.map(p => new THREE.Vector2(p.x, p.y)));
      for (const h of holes) shp.holes.push(new THREE.Path(h.map(q => new THREE.Vector2(q.x, q.y))));
      const slope = surfSloped(s); // eğimli döşeme: yükseklik noktalarından üçgen ağı (sabit kalınlık)
      const sBands = hasComp(s) && !slope && sp.st === 'solid' ? compBands(s.comp, plateT) : null; // katmanlı döşeme (#236): katmanlar yan yüzde görünür
      let geo; if (slope) geo = surfGeo3D(s, t, voidHoles(f.voids, s.pts)); else { geo = new THREE.ExtrudeGeometry(shp, { depth: sBands ? sBands[0].t : plateT, bevelEnabled: false }); geo.rotateX(Math.PI / 2); }
      if (kind) txApplyUV(geo, txOf(s)); // doku yönü (#249)
      const sideMat = mat(cBot ? compLayerCol(cBot) : shade(sc, -0.25));
      const m = new THREE.Mesh(geo, [top, sBands ? mat(sBands[0].col) : sideMat]);
      m.position.y = elev + (+s.off || 0) + 0.2;
      if (sBands) compPlates(m, shp, sBands);
      m.receiveShadow = true; m.castShadow = true; m.userData.slabId = s.id;
      if (!slope && sp.st !== 'solid') {
        const rGeo = slabRibsGeo3D(s, holes, sp);
        if (rGeo) { const rm = new THREE.Mesh(rGeo, sideMat); rm.receiveShadow = true; rm.castShadow = true; rm.userData.slabRibs = true; m.add(rm); }
      }
      S.add(m); // 3B'de seçilebilir (#82)
      if (water && !slope) addWater(shp, m.position.y + 0.25, water);
    });
    // mobilya bir serbest döşemenin üstündeyse en yüksek döşemenin kotuna oturur
    // dış mekân eşyası araziye oturur (#149, P.ground.snap): zemin katta, yapı izinin / odaların dışındaki eşya toprak kotunda
    const tSnap = groundP(P).snap && fidx === groundFloorIdx() ? slabPolys(f) : null;
    const terrainDrop = o => !tSnap || o.k === 'stairs' || o.k === 'ramp' || o.k === 'roof' || o.mount === 'ceil' || tSnap.some(q => pointInPoly(o, q)) || f.rooms.some(r => pointInPoly(o, r.pts)) ? null : terrainZ(o.x, o.y) + zoneLiftAt(o) - floorElev(fidx);
    const zoneLiftAt = o => { if (!layersVis.site) return 0; let t = 0; for (const f0 of P.floors) if (v3dShown(f0)) for (const z of visFloor(f0).zones || []) if (z.zt !== 'parcel' && z.zt !== 'cut' && z.pts && z.pts.length > 2 && pointInPoly(o, z.pts)) t = Math.max(t, 2 + (+z.curb || 0)); return t; }; // patika / teras üstündeki eşya kaplamanın üstünde (zoneTopRel ile aynı)
    const furnOff = o => {
      let top = null;
      for (let i = 0; i < slabs.length; i++) if (pointInPoly(o, slabs[i].pts)) { const z = (+slabs[i].off || 0) + surfZAt(slabs[i], o.x, o.y); if (top === null || z > top) top = z; }
      if (top !== null) return top;
      for (let i = f.rooms.length - 1; i >= 0; i--) { const r = f.rooms[i]; if (surfSloped(r) && pointInPoly(o, r.pts)) return surfZAt(r, o.x, o.y); } // eğimli oda zemini
      const td = terrainDrop(o); if (td !== null) return td;
      return voidDrop(f, fidx, o);
    }; // boşluktaki eşya boşluğun dibine iner
    // çukur boşluk (v.dep): taban plakası + çevre perdeleri (döşemenin altından tabana)
    for (const v of f.voids || []) {
      const dep = v.type === 'roof' ? 0 : +v.dep || 0, gcd = !dep && v.type !== 'roof' && elev < groundDatum3D() + 1 ? +v.gc || 0 : 0; if (!(dep > 0 || gcd > 0) || !v.pts || v.pts.length < 3) continue;
      const shp = new THREE.Shape(v.pts.map(p => new THREE.Vector2(p.x, p.y))), geo = new THREE.ExtrudeGeometry(shp, { depth: 20, bevelEnabled: false });
      geo.rotateX(Math.PI / 2); const m = new THREE.Mesh(geo, slabMat); m.position.y = elev - (dep || gcd); m.receiveShadow = true; m.userData.voidId = v.id; S.add(m);
      if (!dep) continue; // toprağı delen boşlukta çevre perdesi yok: kazı yüzleri toprak (earthSides3D)
      const c = polyCentroid(v.pts), WT = 15;
      v.pts.forEach((p, i) => {
        const q = v.pts[(i + 1) % v.pts.length], Ln = dist(p, q); if (Ln < 1) return;
        let nx = -(q.y - p.y) / Ln, ny = (q.x - p.x) / Ln; const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2; if (nx * (c.x - mx) + ny * (c.y - my) > 0) { nx = -nx; ny = -ny; } // dışa doğru
        box(S, Ln + WT, dep + 20, WT, slabCol, mx + nx * WT / 2, elev - dep - 20 + (dep + 20) / 2, my + ny * WT / 2, -Math.atan2(q.y - p.y, q.x - p.x), 0, false);
      });
    }
    const roomLv = stackLevels(f.rooms, 'room'), furnLv = stackLevels(f.furn, 'furn');
    // gece otomatik oda ışığı adayları (#122): içinde aydınlatma elemanı olmayan oda (≥ 2 m²), tavanın 30 cm altında, 700 lm
    for (const r of f.rooms) if (r.pts && r.pts.length > 2 && polyArea(r.pts) > 20000 && !f.furn.some(o => isLit(o) && litOn(o) && pointInPoly(o, r.pts))) {
      const c = polyCentroid(r.pts); if (pointInPoly(c, r.pts)) T3.autoLights.push({ auto: true, id: 'r' + r.id, fidx, on: true, kind: 'point', lm: 700, col: kelvinHex(3000), beam: null, x: c.x, y: elev + floorH(f) - 30, z: c.y, fy: elev });
    }
    f.rooms.forEach((r, ri) => {
      if (!r.pts || r.pts.length < 3) return;
      if (roomInVoid(f, r)) return; // boşluğun içindeki oda (merdiven boşluğu) zemin çizmez: boşluk açık kalır
      if (glassRooms.includes(r)) { glassFloor(r.pts, elev + 0.6 + roomLv[ri] * 0.5, 4, r.glass === 'frosted', voidHoles(f.voids, r.pts)).userData.roomId = r.id; return; } // cam döşeme (#57)
      const shp = withHoles(new THREE.Shape(r.pts.map(p => new THREE.Vector2(p.x, p.y))), r.pts, r);
      const slope = surfSloped(r), rHoles = slope ? voidHoles(f.voids, r.pts) : null; // eğimli zemin (SURF-SLOPE)
      const geo = slope ? surfGeo3D(r, 0, rHoles) : new THREE.ShapeGeometry(shp);
      const cTop = hasComp(r) ? r.comp[0] : null, cBot = hasComp(r) ? r.comp[r.comp.length - 1] : null;
      const rCol = (cTop && cTop.col) || r.color || '#cbd5e1';
      let m;
      const kind = finishKind((cTop && cTop.fin) || r.floor);
      if (kind) {
        txApplyUV(geo, txOf(r)); // doku yönü (#249)
        const mm = floorMat(kind, rCol, lt, { floorTex, texs }); extraMats.push(mm);
        m = new THREE.Mesh(geo, mm);
        if (kind === 'water') { // su odası: altta opak yatak
          const bed = new THREE.Mesh(new THREE.ShapeGeometry(shp), mat(waterBed(rCol)));
          bed.rotation.x = Math.PI / 2; bed.position.y = elev + 0.35 + roomLv[ri] * 0.5; bed.receiveShadow = true; S.add(bed); m.renderOrder = 2;
        }
      } else {
        m = new THREE.Mesh(geo, mat(rCol, lt ? undefined : 0.78));
      }
      // çakışan odalar: 2B'deki sıraya göre kademeli yükseklik → titreme yok, üstteki üstte
      if (!slope) m.rotation.x = Math.PI / 2; m.position.y = elev + 0.6 + roomLv[ri] * 0.5; m.receiveShadow = true; m.userData.roomId = r.id; S.add(m);
      // döşeme kalınlığı (#63): kaplamanın 0.3 cm altında, aşağı doğru dolu plaka; yanları kat döşemesi renginde (balkon / teras alnı)
      const st = roomSlabT(r);
      if (st > 0) {
        const rBands = hasComp(r) && !slope ? compBands(r.comp, st) : null; // katmanlı oda döşemesi (#236)
        let sg; if (slope) sg = surfGeo3D(r, st, rHoles); else { sg = new THREE.ExtrudeGeometry(shp, { depth: rBands ? rBands[0].t : st, bevelEnabled: false }); sg.rotateX(Math.PI / 2); }
        const sm = new THREE.Mesh(sg, mat(rBands ? rBands[0].col : cBot ? compLayerCol(cBot) : (f.slabColor ? shade(f.slabColor, -0.25) : slabCol)));
        if (rBands) compPlates(sm, shp, rBands);
        sm.position.y = m.position.y - 0.3; sm.receiveShadow = true; sm.castShadow = true; sm.userData.roomId = r.id; S.add(sm);
      }
    });
    const belMemC = {}, belMem = c => belMemC[c] || (belMemC[c] = (m => (extraMats.push(m), m))(new THREE.MeshPhongMaterial({ color: c, transparent: true, opacity: BEL_MEM_OP, shininess: 40, specular: 0x444444, depthWrite: false, side: THREE.DoubleSide }))); // #183: yarı saydam körük yanı
    const cutPolys = [];
    for (const r of f.rooms || []) if (r.pts && r.pts.length > 2) cutPolys.push(r.pts);
    for (const s of f.slabs || []) if (s.pts && s.pts.length > 2) cutPolys.push(s.pts);
    const cutOn = !!ui.cut3d, clusterCentroids = cutOn ? wallClusterCentroids(f.walls) : []; // kesit kapalıyken dizin kurulmaz (oda × duvar maliyeti)
    const floorCutById = new Map(), wallById = new Map(), wallIdxById = new Map(), sWallStart = S.children.length;
    f.walls.forEach((w, wi) => { const wid = w.pid || w.id; wallById.set(wid, w); wallIdxById.set(wid, wi); });
    const regCutWall = (obj, wid, w, cc) => {
      if (!obj || !cutOn) return;
      const side = cutNormalSide(w, cutPolys, cc); if (!side) return;
      const ent = { obj, wallId: wid, nx: side.nx, nz: side.nz, cx: side.cx, cz: side.cz, inner: side.inner };
      T3.cutWalls.push(ent); cutWallObjs.add(obj);
      let arr = floorCutById.get(wid); if (!arr) floorCutById.set(wid, arr = []);
      arr.push(ent);
    };
    const opsOf = new Map(); for (const o of f.ops) { const a = opsOf.get(o.wall); if (a) a.push(o); else opsOf.set(o.wall, [o]); } // duvar başına açıklıklar (#108: duvar × açıklık taraması yok)
    f.walls.forEach((w, wi) => {
      const wsig = wallReuseSig(w, opsOf.get(w.id), elev), wold = wsig && reuseW && reuseW.get(w.id);
      if (wold && wold.sig === wsig) {
        const g0 = wold.g; g0.position.set((w.a.x + w.b.x) / 2, elev + wallElev(w), (w.a.y + w.b.y) / 2); g0.visible = true; // sürükleme / kesit görünümü grubu oynatmış olabilir
        reuseReset3D(g0); S.add(g0); regCutWall(g0, w.pid || w.id, w, clusterCentroids[wi]); wallKeep.set(w.id, wold); return;
      }
      const L = wLen(w), H = w.h, we = elev + wallElev(w), g = new THREE.Group(); if (wsig) wallKeep.set(w.id, { sig: wsig, g }); bellows3D(S, w, we, H, mat, box, det, lineMat, lt, belMem);
      { const fan = accFan(f, w); if (fan) { accFan3D(S, w, fan, we, H, mat, det, lineMat, lt); return; } } /* akordiyon yelpaze dolgusu */ g.userData = { wallId: w.pid || w.id }; g.position.set((w.a.x + w.b.x) / 2, we, (w.a.y + w.b.y) / 2); g.rotation.y = -wAng(w); S.add(g); regCutWall(g, w.pid || w.id, w, clusterCentroids[wi]);
      const hasPos = Array.isArray(w.angles) && w.angles.length > 0;
      const wCol = w.color || (hasPos ? (lt ? 0xdbeafe : 0xfde68a) : (lt ? 0xfaf8f5 : 0xe2e8f0));
      const curt = w.wt === 'curtain', rail = 5, frameCol = lt ? 0x8fa3b8 : 0x7c8a9c;
      const pin3 = () => { if (!hasPos) return; const pv = w[wallPivot(w)], pin = new THREE.Mesh(new THREE.CylinderGeometry(w.t * 0.55, w.t * 0.55, H + 4, 20), mat(lt ? 0x1d4ed8 : 0xd99b26)); pin.position.set(pv.x, we + H / 2, pv.y); pin.userData = { wallId: w.id }; S.add(pin); };
      if (isLowWall(w)) { const lops = opsOf.get(w.id) || []; lowWall3D(g, w, L, H, lops, box, det, lt, mat, unitBox); gates3D(g, w, L, H, lops, box, det, lt, mat, unitBox, we); pin3(); return; } // korkuluk / çit (#73) + bahçe kapıları
      const sloped = wallTopOn(w); // eğimli üst (#96): en üst parça profili izleyen prizma
      if (curt) {
        box(g, L, rail, w.t, frameCol, 0, rail / 2, 0);
        if (!sloped) box(g, L, rail, w.t, frameCol, 0, H - rail / 2, 0);
        else {
          const tpP = wallTopPts(w, 0, L, 1), tpM = wallTopPts(w, 0, L, -1);
          const botP = tpP.map(p => Math.max(rail, p[1] - rail)), botM = tpM.map(p => Math.max(rail, p[1] - rail));
          const rGeo = slopedWallPrismGeo(tpP, tpM, botP, botM, L, w.t);
          const rm = new THREE.Mesh(rGeo, mat(frameCol)); rm.castShadow = rm.receiveShadow = true; g.add(rm);
          if (det) g.add(new THREE.LineSegments(new THREE.EdgesGeometry(rGeo), lineMat));
        }
      } // alt & üst kuşak
      // ayrı boyanan / kaplanan yüzler: her duvar parçasının iki yanına ince bir "kaplama" yüzeyi (UV = cm, doku gerçek boyda)
      const wComp = hasComp(w);
      // katmanlı duvar (#236): her katman kendi kalınlığında ayrı kutu → uçta, üstte ve açıklık kenarlarında katmanlar görünür
      const wBands = wComp && !curt ? compBands(w.comp, w.t) : null;
      const skins = curt ? [] : [1, 2].map(i => {
        const fc = wallFace(w, i), fk = finishKind(fc.fin); if (!w['c' + i] && !fk && !(wComp && fc.col)) return null;
        const col = fc.col || (lt ? '#faf8f5' : '#e2e8f0'); let m;
        if (fk) { m = floorMat(fk, col, lt, { floorTex, texs }); extraMats.push(m); } else m = mat(col);
        return { m, z: (i === 1 ? 1 : -1) * (w.t / 2 + 0.15), flipV: !!texIdOf(fk), tx: fk ? wallTx(w, i) : null };
      }).filter(Boolean);
      const skin = (shp, shpM = shp) => { for (const k of skins) {
        const geo = new THREE.ShapeGeometry(k.z < 0 ? shpM : shp); if (k.tx) wallTxUV(geo, k.tx, L / 2 + (w.po || 0)); if (k.flipV) { const uv = geo.attributes.uv; for (let j = 0; j < uv.count; j++) uv.setY(j, -uv.getY(j)); }
        const m = new THREE.Mesh(geo, k.m); m.position.z = k.z; m.receiveShadow = true; g.add(m);
      } };
      const V2 = (x, y) => new THREE.Vector2(x, y);
      const seg = (s, e, y0, y1) => {
        if (sloped && y1 >= H - 0.01) {
          const tp = wallTopPts(w, s, e); if (e - s < 0.5 || tp.every(p => p[1] - y0 < 0.5)) return;
          if (curt) {
            const yb = Math.max(y0, rail);
            if (tp.every(p => p[1] - rail <= yb + 0.5)) return;
            const shp = new THREE.Shape([V2(s - L / 2, yb), V2(e - L / 2, yb), ...tp.slice().reverse().map(([d, hh]) => V2(d - L / 2, Math.max(yb, hh - rail)))]);
            const geo = new THREE.ExtrudeGeometry(shp, { depth: w.t * 0.3, bevelEnabled: false }); geo.translate(0, 0, -w.t * 0.15);
            const m = new THREE.Mesh(geo, mat(0x9fd3ee, lt ? 0.38 : 0.30)); m.receiveShadow = true; g.add(m);
            return;
          }
          const tpP = wallTopPts(w, s, e, 1), tpM = wallTopPts(w, s, e, -1), bev = wallTopHasBevel(w);
          const shp = new THREE.Shape([V2(s - L / 2, y0), V2(e - L / 2, y0), ...tpP.slice().reverse().map(([d, hh]) => V2(d - L / 2, Math.max(hh, y0)))]);
          const shpM = bev ? new THREE.Shape([V2(s - L / 2, y0), V2(e - L / 2, y0), ...tpM.slice().reverse().map(([d, hh]) => V2(d - L / 2, Math.max(hh, y0)))]) : shp;
          let geo;
          if (bev) geo = slopedWallPrismGeo(tpP, tpM, y0, y0, L, w.t);
          else if (wBands) {
            for (const b of wBands) {
              const lg = new THREE.ExtrudeGeometry(shp, { depth: b.t, bevelEnabled: false }); lg.translate(0, 0, b.z - b.t / 2);
              const lm = new THREE.Mesh(lg, mat(b.col)); lm.castShadow = lm.receiveShadow = true; g.add(lm);
              if (det) g.add(new THREE.LineSegments(new THREE.EdgesGeometry(lg), lineMat));
            }
            skin(shp); return;
          }
          else { geo = new THREE.ExtrudeGeometry(shp, { depth: w.t, bevelEnabled: false }); geo.translate(0, 0, -w.t / 2); }
          const m = new THREE.Mesh(geo, mat(wCol)); m.castShadow = m.receiveShadow = true; g.add(m); if (bev) skin(shp, shpM); else skin(shp);
          if (det) g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat));
          return;
        }
        if (curt) { y0 = Math.max(y0, rail); y1 = Math.min(y1, H - rail); if (e - s < 1 || y1 - y0 < 1) return; box(g, e - s, y1 - y0, w.t * 0.3, 0x9fd3ee, (s + e) / 2 - L / 2, (y0 + y1) / 2, 0, 0, lt ? 0.38 : 0.30, false); }
        else { if (e - s < 0.5 || y1 - y0 < 0.5) return; if (wBands) { for (const b of wBands) box(g, e - s, y1 - y0, b.t, b.col, (s + e) / 2 - L / 2, (y0 + y1) / 2, b.z); } else box(g, e - s, y1 - y0, w.t, wCol, (s + e) / 2 - L / 2, (y0 + y1) / 2, 0); if (skins.length) skin(new THREE.Shape([V2(s - L / 2, y0), V2(e - L / 2, y0), V2(e - L / 2, y1), V2(s - L / 2, y1)])); }
      };
      const ops = (opsOf.get(w.id) || []).slice().sort((a, c) => a.d - c.d); let pos = 0;
      ops.forEach(o => {
        const s = Math.max(pos, o.d - o.w / 2), e = Math.min(L, o.d + o.w / 2);
        seg(pos, s, 0, H);
        if (o.sill > 0) seg(s, e, 0, o.sill); seg(s, e, Math.min(H, o.sill + o.h), H);
        const span = e - s, xm = (s + e) / 2 - L / 2;
        if (span >= 1) {
          // her açıklık kendi grubunda: opId taşır ki 3B'de tıklanıp seçilebilsin, vurgulansın ve duvar boyunca sürüklenebilsin (#29)
          const og = new THREE.Group(); og.userData = { opId: o.id, elev: we }; g.add(og);
          const fCol = o.frameCol || shade(wCol, -0.22), fr = Math.min(6, Math.max(2, span * 0.07)); // kasa rengi (#41)
          const win = o.type === 'window', kc = win ? fCol : sf('wood', fCol); // kapı kasası ahşap dokulu (#93), op.frameCol boyar
          if (det && !curt) {
            // kasa: söveler + üst lento (+ pencere denizliği: açık taş)
            box(og, fr, o.h, w.t * 1.06, kc, s + fr / 2 - L / 2, o.sill + o.h / 2, 0, 0, 0, false);
            box(og, fr, o.h, w.t * 1.06, kc, e - fr / 2 - L / 2, o.sill + o.h / 2, 0, 0, 0, false);
            box(og, span, fr, w.t * 1.06, kc, xm, o.sill + o.h - fr / 2, 0, 0, 0, false);
            if (win) box(og, span + fr * 1.6, 4, w.t * 1.5, sf('stone', '#d9d4cc'), xm, Math.max(2, o.sill - 2), 0, 0, 0, false);
            else if (o.type !== 'arch') {
              // kapı pervazı (#93): iki yüzde söve + başlık profili, duvar yüzünün 2 cm önünde
              const pw = 7, pt = 2, pc = sf('wood', fCol);
              for (const zs of [-1, 1]) {
                const zf = zs * (w.t / 2 + pt / 2);
                box(og, pw, o.h + pw, pt, pc, s - pw / 2 - L / 2, o.sill + (o.h + pw) / 2, zf, 0, 0, false, false);
                box(og, pw, o.h + pw, pt, pc, e + pw / 2 - L / 2, o.sill + (o.h + pw) / 2, zf, 0, 0, false, false);
                box(og, span, pw, pt, pc, xm, o.sill + o.h + pw / 2, zf, 0, 0, false, false);
              }
            }
          }
          if (win && (!det || curt)) {
            box(og, span, o.h, w.t * 0.25, 0x9fd3ee, xm, o.sill + o.h / 2, 0, 0, 0.45, false);
            if (det && span > 100) box(og, 4, o.h, w.t * 0.34, frameCol, xm, o.sill + o.h / 2, 0, 0, 0, false); // orta kayıt
          } else if (win) {
            // pencere (#93): kasa içinde PVC / alüminyum çerçeve, 1–3 kanat (ara kayıtlar), kanat profilleri, çift cam, açılır kanatta kol
            const wf = sf('plastic', o.frameCol || '#e8eaed'), x0 = s - L / 2 + fr, x1 = e - L / 2 - fr, y0 = o.sill, y1 = o.sill + o.h - fr;
            const Wd = x1 - x0, Hd = y1 - y0, fw = Math.min(5, Wd * 0.08), fd = Math.min(7, w.t * 0.6), GL = sf('glass', 0x9fd3ee), gop = lt ? 0.3 : 0.24;
            if (Wd > 4 * fw && Hd > 4 * fw) {
              box(og, Wd, fw, fd, wf, (x0 + x1) / 2, y0 + fw / 2, 0, 0, 0, false); box(og, Wd, fw, fd, wf, (x0 + x1) / 2, y1 - fw / 2, 0, 0, 0, false);
              box(og, fw, Hd - 2 * fw, fd, wf, x0 + fw / 2, (y0 + y1) / 2, 0, 0, 0, false); box(og, fw, Hd - 2 * fw, fd, wf, x1 - fw / 2, (y0 + y1) / 2, 0, 0, 0, false);
              const n = Wd >= 160 ? 3 : Wd >= 90 ? 2 : 1, mw = 6, iw = (Wd - 2 * fw - (n - 1) * mw) / n, sy0 = y0 + fw, sy1 = y1 - fw, sH = sy1 - sy0, ym = (sy0 + sy1) / 2;
              const pw = Math.min(4.5, iw * 0.12), pd = fd - 1.5, hz = (o.side || 1) * (pd / 2 + 1.2);
              for (let i = 0; i < n; i++) {
                const sx0 = x0 + fw + i * (iw + mw), sxm = sx0 + iw / 2;
                if (i) box(og, mw, sH, fd, wf, sx0 - mw / 2, ym, 0, 0, 0, false);
                box(og, iw, pw, pd, wf, sxm, sy0 + pw / 2, 0, 0, 0, false); box(og, iw, pw, pd, wf, sxm, sy1 - pw / 2, 0, 0, 0, false);
                box(og, pw, sH - 2 * pw, pd, wf, sx0 + pw / 2, ym, 0, 0, 0, false); box(og, pw, sH - 2 * pw, pd, wf, sx0 + iw - pw / 2, ym, 0, 0, 0, false);
                for (const zs of [-1, 1]) box(og, iw - 2 * pw + 1, sH - 2 * pw + 1, 0.4, GL, sxm, ym, zs * 0.9, 0, gop, false);
                if (n === 3 && i === 1) continue; // ortadaki kanat sabit
                const hxw = n === 1 || i === 0 ? sx0 + iw - pw / 2 : sx0 + pw / 2;
                box(og, 2.4, 7, 0.8, sf('chrome', '#d6dbe1'), hxw, ym, hz, 0, 0, false);
                box(og, 1.4, 11, 1.4, sf('chrome', '#d6dbe1'), hxw, ym - 4, hz + Math.sign(hz) * 1.1, 0, 0, false);
              }
            }
          } else if (o.type === 'door' || o.type === 'double') {
            // closed: yapraklar boşluğu doldurur; open: menteşeden 90° açık döner
            const sd3 = o.side || 1, a90 = Math.PI / 2, lw = span * (o.type === 'double' ? 0.48 : 0.96);
            const leaf = (hx, ry, sgn) => {
              const lg = new THREE.Group(); lg.position.set(hx, 0, 0); lg.rotation.y = ry; og.add(lg);
              doorLeaf3D(lg, o, lw, o.h, sgn * lw / 2, 0, 0, sgn, furnCtx); // malzeme + renk (#41)
            };
            if (o.type === 'double') { leaf(s - L / 2, o.open ? -sd3 * a90 : 0, 1); leaf(e - L / 2, o.open ? sd3 * a90 : 0, -1); }
            else if (o.flip) leaf(e - L / 2, o.open ? sd3 * a90 : 0, -1);
            else leaf(s - L / 2, o.open ? -sd3 * a90 : 0, 1);
          } else if (o.type === 'slide') {
            // sürgülü kapı: 2B'deki gibi hafif ofsetli iki kayar panel + üst ray
            const pw = span * 0.55, pt = Math.max(2, Math.min(4, w.t * 0.25)), my = o.sill + o.h / 2;
            const sgn = o.flip ? -1 : 1;
            const pFixed = o.flip ? (e - pw / 2 - L / 2) : (s + pw / 2 - L / 2);
            const pSlide = o.open ? pFixed : (o.flip ? (s + pw / 2 - L / 2) : (e - pw / 2 - L / 2));
            if (doorMat(o) === 'glass') {
              const sc2 = o.glass === 'frosted' ? 0xe6eef4 : 0x7dd3fc, so2 = o.glass === 'frosted' ? 0.75 : 0.55;
              box(og, pw, o.h * 0.98, pt, sc2, pFixed, my, -sgn * pt * 0.65, 0, so2, false);
              box(og, pw, o.h * 0.98, pt, sc2, pSlide, my, sgn * pt * 0.65, 0, so2, false);
            } else { // ahşap / metal / cam bölmeli sürgü panelleri (#41): gömme kulp, çıkıntı yok
              doorLeaf3D(og, o, pw, o.h * 0.98 / 0.97, pFixed, o.sill, -sgn * 2.6, sgn, furnCtx, true);
              doorLeaf3D(og, o, pw, o.h * 0.98 / 0.97, pSlide, o.sill, sgn * 2.6, -sgn, furnCtx, true);
            }
            if (det) box(og, span, 6, w.t * 0.5, frameCol, xm, o.sill + o.h - 3, 0, 0, 0, false);
          }
        }
        pos = Math.max(pos, e);
      });
      seg(pos, L, 0, H);
      if (!curt && det) {
        // süpürgelik: kapı boşluklarını atlar, pencere altında devam eder
        const skirt = (s0, e0) => {
          if (e0 - s0 < 4) return;
          const sw2 = e0 - s0, sx2 = (s0 + e0) / 2 - L / 2, scf = shade(wCol, -0.16), sd = 1.6;
          for (const zs of [-1, 1]) box(g, sw2, 6, sd, scf, sx2, 3, zs * (w.t / 2 + sd / 2 - 0.2), 0, 0, false, false);
        };
        let p0 = 0;
        ops.filter(o => o.sill <= 2).forEach(o => { const s = Math.max(p0, o.d - o.w / 2), e = Math.min(L, o.d + o.w / 2); skirt(p0, s); p0 = Math.max(p0, e); });
        skirt(p0, L);
        if (!sloped) box(g, L, 3.5, w.t * 1.02, shade(wCol, -0.08), 0, H - 1.75, 0, 0, 0, false, false); // üst kapak (eğimli üstte yok)
      }
      if (curt) {
        // dikmeler: açıklıkların üstüne binmesin, eğimli duvar üstünde profile göre kısalır (#176)
        for (const x of mulPos(w, L, true)) { // modül / ara dikme (#71), eğri duvarda tüm yay boyunca (#202)
          if (ops.some(o => o.d - o.w / 2 < x + 4 && o.d + o.w / 2 > x - 4)) continue;
          const hx = sloped ? Math.min(wallTopAt(w, x), wallTopAt(w, clamp(x - 3, 0, L)), wallTopAt(w, clamp(x + 3, 0, L))) : H;
          const mh = hx - 2 * rail;
          if (mh > 1) box(g, 6, mh, w.t * 0.55, frameCol, x - L / 2, rail + mh / 2, 0, 0, 0, false);
        }
        // yatay kayıt / profiller (#250): eğimli üst ve açıklıklar etrafında temizce kesilir
        for (const y of curtainTransoms(w, H)) {
          for (const [s0, s1] of curtainTransomRuns(w, L, y, ops, rail)) {
            box(g, s1 - s0, 5, w.t * 0.55, frameCol, (s0 + s1) / 2 - L / 2, y, 0, 0, 0, false);
          }
        }
      }
      if (!curt && !sloped && typeof vfOn === 'function' && vfOn(w) && !w.arc) vfBuild3D(g, w, L, H, ops, box, det, lt, mat, unitBox); // giydirme cephe (#239)
      pin3();
    });
    // köşe birleşim dolgusu (issue #14, #178): duvar kutuları birleşimde düz biter, dış köşe yarığını bu prizma kapatır
    for (const j of wallJoints(f)) {
      const solid = j.walls.filter(isSolidWall); if (!solid.length) continue;
      const w0 = solid[0], jb = Math.max(...solid.map(wallElev)), hasPos = Array.isArray(w0.angles) && w0.angles.length > 0;
      const jCol = w0.color || (hasPos ? (lt ? 0xdbeafe : 0xfde68a) : (lt ? 0xfaf8f5 : 0xe2e8f0));
      const bev = solid.some(wallTopHasBevel);
      const zOf = p => Math.min(...solid.map(w => {
        const L = wLen(w) || 1, ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
        const d = clamp((p.x - w.a.x) * ux + (p.y - w.a.y) * uy, 0, L);
        const s = clamp(((p.x - w.a.x) * (-uy) + (p.y - w.a.y) * ux) / ((w.t || 20) / 2), -1.5, 1.5);
        const hP = wallTopFaceAt(w, d, 1), hM = wallTopFaceAt(w, d, -1);
        return wallElev(w) + (hP + hM) / 2 + (hP - hM) / 2 * s;
      }));
      const zs = bev ? j.poly.map(zOf) : null;
      const H = zs ? Math.max(...zs) - jb : Math.min(...solid.map(w => wallElev(w) + wallTopAt(w, dist(w.a, j) <= dist(w.b, j) ? 0 : wLen(w)))) - jb;
      if (H < 1) continue;
      if (zs && Math.max(...zs) - Math.min(...zs) >= 0.5) {
        const pos = [], tris = THREE.ShapeUtils.triangulateShape(j.poly.map(p => new THREE.Vector2(p.x, p.y)), []);
        const tri = (a, b, c) => pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        for (const t of tris) {
          const p0 = j.poly[t[0]], p1 = j.poly[t[1]], p2 = j.poly[t[2]];
          tri([p0.x, zs[t[0]], p0.y], [p2.x, zs[t[2]], p2.y], [p1.x, zs[t[1]], p1.y]);
          tri([p0.x, jb, p0.y], [p1.x, jb, p1.y], [p2.x, jb, p2.y]);
        }
        const area = j.poly.reduce((a, p, i) => { const q = j.poly[(i + 1) % j.poly.length]; return a + p.x * q.y - q.x * p.y; }, 0);
        for (let k = 0; k < j.poly.length; k++) {
          const k2 = (k + 1) % j.poly.length, a = j.poly[k], b = j.poly[k2], za = zs[k], zb = zs[k2];
          if (area >= 0) { tri([a.x, jb, a.y], [a.x, za, a.y], [b.x, zb, b.y]); tri([a.x, jb, a.y], [b.x, zb, b.y], [b.x, jb, b.y]); }
          else { tri([b.x, jb, b.y], [b.x, zb, b.y], [a.x, za, a.y]); tri([b.x, jb, b.y], [a.x, za, a.y], [a.x, jb, a.y]); }
        }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, mat(jCol)); m.position.y = elev; m.castShadow = m.receiveShadow = true; m.userData = { wallId: w0.pid || w0.id };
        S.add(m); continue;
      }
      const geo = new THREE.ExtrudeGeometry(new THREE.Shape(j.poly.map(p => new THREE.Vector2(p.x, p.y))), { depth: H, bevelEnabled: false });
      geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(geo, mat(jCol));
      m.position.y = elev + jb + H; m.castShadow = m.receiveShadow = true; m.userData = { wallId: w0.pid || w0.id };
      S.add(m);
    }
    for (let k = sWallStart; k < S.children.length; k++) {
      const ch = S.children[k], wid = ch.userData && ch.userData.wallId;
      if (!wid || cutWallObjs.has(ch)) continue;
      const entries = floorCutById.get(wid);
      if (entries && entries.length) T3.cutExtras.push({ obj: ch, entries });
      else if (wallById.has(wid)) regCutWall(ch, wid, wallById.get(wid), clusterCentroids[wallIdxById.get(wid)]);
    }
    furnCtx.roofVoids = (f.voids || []).filter(v => v.type === 'roof' && v.pts && v.pts.length > 2); // çatı açıklıkları (roof3D)
    f.furn.forEach((o, fi3) => {
      const fy = elev + furnOff(o) + furnElev(o), ry = -o.rot * Math.PI / 180;
      const sig = furnReuseSig(o, furnLv[fi3]), old = sig && reuse && reuse.get(o.id);
      let g;
      if (old && old.sig === sig) { // aynı eşya: grup aynen geri gelir (kopya katmanından da çıkar; furnInstances3D yeniden toplar)
        g = old.g; lodUnwrap3D(g); g.traverse(m => { if (m.isMesh) m.layers.set(0); }); reuseReset3D(g); g.scale.set(1, 1, 1);
      } else g = new THREE.Group();
      g.position.set(o.x, fy, o.y); g.rotation.y = ry; g.userData = { furnId: o.id, elev: fy }; S.add(g);
      if (g !== (old && old.g)) {
        // çakışan mobilya (ör. üst üste havuzlar = nehir): katman sırasına göre hafif yükseltilir, aynı yükseklikteki yüzeyler titremez
        let ig = g; if (furnLv[fi3]) { ig = new THREE.Group(); ig.position.y = furnLv[fi3] * 0.5; g.add(ig); }
        if (furnTilted(o)) ig = furnTiltGroup(ig, o); // tüm eksenlerde döndürülmüş eşya: en alt noktası zemine oturur
        furn3D(ig, o, furnCtx);
        if (isLightFix(o) || partLit(o)) ig.traverse(m => { m.castShadow = false; }); // armatür / ışıklı parça güneş gölgesi düşürmez (ışık kaynağıdır)
      }
      if (sig) furnKeep.set(o.id, { sig, g });
      if (isLightFix(o)) fixGlow3D(o, fidx, fy, elev + furnOff(o));
      else if (partLit(o)) partGlow3D(o, fidx, fy, elev + furnOff(o)); // ışıklı parçalı eşya (abajur kendi lambasını kapatmasın)
      if (!isLightFix(o)) furnBuilt.push({ o, g }); // ışıklı parçalar (litSwap) tek tek kalır, geri kalan ağlar kopyalanabilir
    });
    (f.sketches || []).forEach(sk => {
      if (!sk.pts || sk.pts.length < 2) return;
      let col = sk.color || '#1e293b';
      if (!lt && (col === '#1e293b' || col === '#0f172a' || col === '#000000')) col = '#e6edf5';
      const geo = new THREE.BufferGeometry().setFromPoints(sk.pts.map(p => new THREE.Vector3(p.x, elev + 1.5, p.y)));
      S.add(new THREE.Line(geo, mat(col))); // malzeme matCache ile T3.mats'te dispose edilir
    });
  });
  furnInstances3D(S, furnBuilt);
  furnLods3D(furnBuilt, mat, K.unit.box);
  if (reuseGeo.size) { const live = new Set(); S.traverse(o => { if (o.geometry) live.add(o.geometry); }); for (const gg of reuseGeo) if (!live.has(gg) && !keepGeo.has(gg)) gg.dispose(); }
  T3.furnKeep = { K, map: furnKeep }; T3.wallKeep = { K, map: wallKeep };
  const gMat = groundMat('cad'); if (gMat) extraMats.push(gMat); // proje zemini (#147); auto = eski tema rengi
  const tObj3 = terrainObj(), gi3 = groundFloorIdx(), gy3 = groundY3D(), gd3 = groundDatum3D();
  // arazide yapı izi de araziden kesilir (tepe zeminin içinden geçmesin), yanları toprakla kapanır (#149)
  const gCuts = groundCuts(false, tObj3 && P.floors[gi3] && v3dShown(P.floors[gi3]) ? slabPolys(visFloor(P.floors[gi3])).map(pts => ({ pts, bot: gy3 })) : []);
  const ground = groundMesh3D(gMat || mat(lt ? 0xd8d2c5 : 0x11161e), gCuts); S.add(ground); // ±0.00'da; bodrum katların ve çukurların üstü açık
  ground.visible = groundP(P).kind !== 'none';
  zones3D(S, { lt, det, extraMats, floorTex, texs, mat, gy: gy3, gd: gd3, tObj: tObj3 }); // arsa / dış zeminler (#150)
  { // subasman eteği ve kazı yanları (#148)
    const gp = groundP(P), gy = groundY3D(), gi = groundFloorIdx();
    if (gp.plinth > 20 && P.floors[gi] && v3dShown(P.floors[gi])) {
      const e = v3dElev(gi), dep = e - 20 - gy;
      if (dep > 0.5) for (const pts of slabPolys(visFloor(P.floors[gi]))) {
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y))), { depth: dep, bevelEnabled: false }); geo.rotateX(Math.PI / 2);
        const m = new THREE.Mesh(geo, mat(lt ? 0xb7b1a6 : 0x4a515d)); m.position.y = e - 20; m.castShadow = m.receiveShadow = true; m.userData.plinth = true; S.add(m);
      }
    }
    if (ground.visible) {
      const em = new THREE.MeshLambertMaterial({ color: lt ? 0x8d7259 : 0x4d3e31, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 }); extraMats.push(em);
      const es = earthSides3D(gCuts, tObj3 ? (x, y) => gd3 + terrainZ(x, y) - 1 : gy, em); if (es) S.add(es);
      for (const z of groundCutZones()) { // kazı bölgesinin tabanı: döşeme değil toprak (#243)
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(z.pts.map(p => new THREE.Vector2(p.x, p.y))), { depth: 20, bevelEnabled: false }); geo.rotateX(Math.PI / 2);
        const m = new THREE.Mesh(geo, em); m.position.y = gy - zoneCutDep(z); m.receiveShadow = true; m.userData.zoneId = z.id; S.add(m);
      }
    }
  }
  T3.ground = ground;                                 // the render swaps its material for a studio backdrop
  T3.fit = { cx, cz, sz, elev, x0: all.x0, x1: all.x1, z0: all.y0, z1: all.y1 };
  if (!keepCam) { T3.cam.position.set(cx + sz * 0.7, sz * 0.9 + elev * .3, cz + sz * 1.0); T3.ctl.target.set(cx, 80, cz); fitOrtho(); }
  T3.mats = extraMats; // önbellekte olmayan malzemeler: sonraki build3D'de (bir kare sonra) dispose edilir
  T3.texs = texs;
  T3.fixShadowEnts = []; T3.fixReal = new Set(); T3.walkCache = null; T3.walkSp = null; if (T3.walk) T3.walk._gOk = false;
  prune3DCache(T3.cache, S); // bu sahnede kullanılmayan önbellek girdileri bırakılır (canlı görünüm malzemeleri değiştirmeden ÖNCE)
  markScene3D();
  T3.ctl.update();
  if (T3.walk) applyWalkCam();
  syncFixVisuals(lightsActive3D());
  syncFixPool();
  if (T3.fix && T3.fix.pts[0].parent === S) assignFixLights();
  markShadows(); // sahne yeniden kuruldu: durağan gölgeler bir kez çizilir (#128)
  refreshSel3D(); applySecClip(); applyLive3D(); place3DSync(); fp3DPreview(); collabAvatars3D(); mirrors3D(S);
  if (ui.cut3d) { T3.cutDirty = true; updateCutaway3D(true); }
  T3.builtFor = P; T3.builtRev = terrRev; // enter3DBusy: bu plan ve içerik için kurulu mu
  markScene3D();
}

/* ---------- 3B seçim vurgusu & canlı güncelleme ---------- */
let h3 = [], b3t = null;
// 3B'de kapı/pencere sürükleme (#29): ışını duvarın düşey düzlemiyle kes, duvar ekseni boyunca konum (cm, a ucundan)
function opDragHit(ray, w, elev) {
  const L = wLen(w); if (L < 1) return null;
  const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, p = new THREE.Vector3();
  const vert = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(-uy, 0, ux), new THREE.Vector3(w.a.x, elev, w.a.y));
  if (Math.abs(ray.direction.dot(vert.normal)) < 0.05 || !ray.intersectPlane(vert, p)) { if (!ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -elev), p)) return null; }
  return { t: (p.x - w.a.x) * ux + (p.z - w.a.y) * uy };
}
function refreshSel3D() {
  if (!T3 || !T3.scene) return;
  for (const h of h3) { T3.scene.remove(h); h.geometry.dispose(); h.material.dispose(); }
  h3 = [];
  if (!ui.view3d || !sel.length) { arrows3D(); markScene3D(); return; }
  if (T3.sceneDirty) { T3.scene.updateMatrixWorld(true); T3.sceneDirty = false; }
  // tekil veya gruplu seçimde mobilya, duvar ve kapı/pencere üyeleri turuncu kutuyla vurgulanır (#29)
  const ids = new Set(sel), col = isLight() ? 0xd97706 : 0xfbbf24;
  for (const c of T3.scene.children) {
    const u = c.userData || {};
    if (ids.has(u.furnId) || (ids.has(u.wallId) && !c.isMesh) || ids.has(u.slabId) || ids.has(u.roomId)) h3.push(new THREE.BoxHelper(c, col));
    else if (!c.isMesh && u.wallId) for (const og of c.children) if (og.userData && ids.has(og.userData.opId)) h3.push(new THREE.BoxHelper(og, col));
  }
  for (const h of h3) T3.scene.add(h);
  arrows3D();
  markScene3D();
}
/* ---------- 3B boyut okları: tek seçili eşyanın dört yanında genişlik / uzunluk okları ----------
   Ok sürüklenince o kenar taşınır, karşı kenar yerinde kalır (furnResizeSide). Oklar her zaman görünür (derinlik testi yok),
   T3.arr = { meshes, geo, mat } her refreshSel3D'de yeniden kurulur ve atılır. */
// 2B köşeden boyutlandırma (#179): oneSided = karşı köşeyi sabit tut, değilse merkezden iki yana; sabit kalan noktayı döner
function furnResizeCorner(o, o0, idx, raw, st = 1, oneSided = false) {
  const sx = (idx === 1 || idx === 2) ? 1 : -1, sy = (idx === 2 || idx === 3) ? 1 : -1;
  const r = (+o0.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
  const dx = raw.x - o0.x, dy = raw.y - o0.y, lx = dx * c + dy * sn, ly = -dx * sn + dy * c;
  if (!oneSided) {
    o.w = Math.max(10, rnd(Math.abs(lx) * 2, st)); o.d = Math.max(10, rnd(Math.abs(ly) * 2, st));
    o.x = o0.x; o.y = o0.y;
  } else {
    const nw = Math.max(10, rnd(sx * lx + o0.w / 2, st)), nd = Math.max(10, rnd(sy * ly + o0.d / 2, st));
    const shx = (nw - o0.w) / 2 * sx, shy = (nd - o0.d) / 2 * sy;
    o.w = nw; o.d = nd;
    o.x = Math.round((o0.x + c * shx - sn * shy) * 100) / 100;
    o.y = Math.round((o0.y + sn * shx + c * shy) * 100) / 100;
  }
  if ((o.k === 'poly' || o.k === 'roof') && Array.isArray(o0.pts) && o0.w && o0.d) o.pts = o0.pts.map(p => ({ x: Math.round(p.x * (o.w / o0.w) * 10) / 10, y: Math.round(p.y * (o.d / o0.d) * 10) / 10 }));
  if (typeof isParamRoof === 'function' && isParamRoof(o)) o.h = roofHeight(o);
  if (!oneSided) return { x: o0.x, y: o0.y };
  const ax = -sx * o0.w / 2, ay = -sy * o0.d / 2;
  return { x: o0.x + c * ax - sn * ay, y: o0.y + sn * ax + c * ay };
}
// tek kenardan boyutlandır; key 'w+' | 'w-' | 'd+' | 'd-', v = yeni kenarın merkezden (o0) uzaklığı (yerel eksende, ok yönünde)
function furnResizeSide(o, o0, key, v, st = 1) {
  const ax = key[0], sg = key[1] === '+' ? 1 : -1, s0 = +o0[ax] || 10;
  const size = Math.max(10, rnd(v + s0 / 2, st)), sh = (size - s0) / 2 * sg;
  const r = (+o0.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
  o[ax] = size;
  if (ax === 'w') { o.x = o0.x + c * sh; o.y = o0.y + sn * sh; } else { o.x = o0.x - sn * sh; o.y = o0.y + c * sh; }
  if ((o.k === 'poly' || o.k === 'roof') && o0.pts && o0.w && o0.d) o.pts = o0.pts.map(p => ({ x: Math.round(p.x * (o.w / o0.w) * 10) / 10, y: Math.round(p.y * (o.d / o0.d) * 10) / 10 }));
  if (typeof isParamRoof === 'function' && isParamRoof(o)) o.h = roofHeight(o);
  return o;
}
// p (plan) → o0'ın yerel ekseninde, key okunun yönünde konum
function furnLocalAlong(o0, key, px, py) {
  const r = (+o0.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), dx = px - o0.x, dy = py - o0.y;
  return (key[0] === 'w' ? dx * c + dy * sn : -dx * sn + dy * c) * (key[1] === '+' ? 1 : -1);
}
// sürüklerken imlecin yanında ölçü (G × D)
function showSizeTip(e, o, key) {
  let t = document.getElementById('sizeTip');
  if (!e) { if (t) t.style.display = 'none'; return; }
  if (!t) { t = document.createElement('div'); t.id = 'sizeTip'; t.className = 'sizetip'; document.body.appendChild(t); }
  t.textContent = (key === '1' ? '◱ ' : key === 'c' ? '⊕ ' : key[0] === 'w' ? '↔ ' : '↕ ') + fmtLen(o.w) + ' × ' + fmtLen(o.d) + (key === '1' ? ` (${L('Tek taraflı', 'One-sided')})` : key === 'c' ? ` (${L('Merkezden', 'From centre')})` : '');
  t.style.left = (e.clientX + 14) + 'px'; t.style.top = (e.clientY + 14) + 'px'; t.style.display = '';
}
// ok yerleri (plan): [{ key, x, y, ux, uy }] — kenarın ortasından biraz dışarıda, dışarı bakan
function furnArrowSpots(o, gap) {
  const r = (+o.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), out = [];
  for (const [key, lx, ly] of [['w+', 1, 0], ['w-', -1, 0], ['d+', 0, 1], ['d-', 0, -1]]) {
    const ux = lx * c - ly * sn, uy = lx * sn + ly * c, e = (lx ? o.w : o.d) / 2 + gap;
    out.push({ key, x: o.x + ux * e, y: o.y + uy * e, ux, uy });
  }
  return out;
}
// serbest döşemenin 3B'de dikey sürüklenmesi (#235): mode 'top' = üst yüzü, 'bot' = alt yüzü, 'mv' = tüm döşemeyi dy (cm) kaydır.
// 'top' alt yüzü, 'bot' üst yüzü (off) sabit tutar; kalınlık 5..100, kot ±SLAB_OFF_MAX; st = adım (0 = yuvarlama yok, Shift)
function slabVDrag(o0, mode, dy, st = 0) {
  const off0 = +o0.off || 0, t0 = clamp(+o0.t || 20, 5, 100), bot = off0 - t0, q = v => st > 0 ? rnd(v, st) : Math.round(v * 10) / 10;
  let off = off0, t = t0;
  if (mode === 'mv') off = clamp(q(off0 + dy), -SLAB_OFF_MAX, SLAB_OFF_MAX);
  else if (mode === 'top') { t = clamp(clamp(q(off0 + dy), -SLAB_OFF_MAX, SLAB_OFF_MAX) - bot, 5, 100); off = clamp(bot + t, -SLAB_OFF_MAX, SLAB_OFF_MAX); t = clamp(off - bot, 5, 100); }
  else if (mode === 'bot') t = clamp(off0 - q(bot + dy), 5, 100);
  return { off: Math.round(off * 10) / 10, t: Math.round(t * 10) / 10 };
}
// sürükleme ipucu: kot (üst yüz) ve kalınlık
function showSlabTip(e, o) {
  let t = document.getElementById('sizeTip');
  if (!e) { if (t) t.style.display = 'none'; return; }
  if (!t) { t = document.createElement('div'); t.id = 'sizeTip'; t.className = 'sizetip'; document.body.appendChild(t); }
  t.textContent = '↕ ' + L('Kot ', 'Level ') + fmtLen(+o.off || 0) + ' · ' + L('Kalınlık ', 'Thickness ') + fmtLen(+o.t || 20);
  t.style.left = (e.clientX + 14) + 'px'; t.style.top = (e.clientY + 14) + 'px'; t.style.display = '';
}
// serbest döşeme okları (#235): üst yüz oku (üst yüzü çeker), alt yüz oku, ortada elmas = tüm döşemeyi yukarı / aşağı taşır.
// Yalnızca düz (solid, cam olmayan) döşemede kalınlık okları var; nervür / kaset / cam döşemede yalnızca taşıma elması.
function slabArrows3D(o) {
  if (isLocked(o) || !pickable(o.id) || !o.pts || o.pts.length < 3) return;
  const g = T3.scene.children.find(c => c.isMesh && c.userData && c.userData.slabId === o.id); if (!g) return;
  const sp = slabP(o), top = g.position.y, stretch = sp.st === 'solid' && finishKind(o.floor) !== 'glass', th = stretch ? clamp(+o.t || 20, 5, 100) : sp.totalT;
  let c = polyCentroid(o.pts); if (!pointInPoly(c, o.pts)) c = o.pts[0];
  let bb = 1e9, bx = -1e9; for (const p of o.pts) { bb = Math.min(bb, p.x); bx = Math.max(bx, p.x); }
  const sz = clamp((bx - bb) / 10, 14, 30), col = isLight() ? 0x2563eb : 0x38bdf8;
  const geo = new THREE.ConeGeometry(sz * 0.55, sz * 1.5, 14), geo2 = new THREE.OctahedronGeometry(sz * 0.6), mat = new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: 0.95 });
  const meshes = [], add = (key, gm, y, flip) => {
    const m = new THREE.Mesh(gm, mat); m.position.set(c.x, y, c.y); if (flip) m.rotation.x = Math.PI;
    m.renderOrder = 999; m.userData = { arrow: key, slabArrow: o.id }; T3.scene.add(m); meshes.push(m);
  };
  if (stretch) { add('top', geo, top + sz * 1.0, false); add('bot', geo, top - th - sz * 1.0, true); }
  add('mv', geo2, top - th / 2, false);
  T3.arr = { meshes, geo, geo2, mat }; markScene3D(); req3D();
}
/* Aynı eşyalar tek çizimde (#perf): parçaları, ölçüsü, rengi ve eğimi aynı olan eşyalar (yinelenen bahçe modülleri, ağaçlar,
   sandalyeler) her ağ için bir THREE.InstancedMesh'te toplanır: kopya sayısı kadar değil, ağ sayısı kadar çizim çağrısı.
   Asıl ağlar grubunda kalır (seçim kutusu, sürükleme, kat / gerçekçi görünüm sınıfı onları okur) ama INST_LAYER'a taşınır:
   kamera ve gölge onları çizmez, ışın da doğrudan bulmaz. InstancedMesh'e değen ışın, vurulan kopyanın asıl ağını döndürür
   (instRaycast3D), böylece tıklama / seçim eskisi gibi furnId taşıyan gruba çıkar. Canlı taşınan / boyutlanan eşya
   unInst3D ile kopyadan çıkar (asıl ağları yeniden çizilir); bırakınca sahne zaten yeniden kurulur. Işık armatürleri,
   ışık parçaları (litSwap) ve ayna kendi ağında kalır; çizgi / sprite içeren modeller, merdiven / rampa / çatı tek tek kalır. */
/* Yeniden kullanım imzası: eşyanın tamamı + çakışma katmanı. Bağlama bakan modeller (merdiven / rampa kat yüksekliğine,
   çatı çatı açıklıklarına, tavan armatürü tavana) ve ayna (yansıma kaplaması) her build'de yeniden kurulur. */
function furnReuseSig(o, lv) {
  if (o.k === 'stairs' || o.k === 'ramp' || o.k === 'roof' || isLightFix(o) || (o.parts || []).some(p => p.mat === 'mirror') || /mirror|vanity/.test(o.type || '')) return '';
  return JSON.stringify(o) + '|' + (lv || 0);
}
/* Duvar imzası (#108): duvarın tamamı + açıklıkları + kat kotu. Sahneye kendi grubunun dışında ağ ekleyen (akordiyon, körük,
   menteşe pimi), InstancedMesh kuran (korkuluk / çit, giydirme cephe) ya da her build'de yenilenen kaplama malzemesi kullanan
   (yüz kaplaması, katmanlar) duvarlar her zaman yeniden kurulur. */
function wallReuseSig(w, ops, elev) {
  if (isLowWall(w) || w.acc || w.bel || w.vf || w.f1 || w.f2 || w.comp || (Array.isArray(w.angles) && w.angles.length)) return '';
  return JSON.stringify(w) + '|' + JSON.stringify(ops || []) + '|' + elev;
}
// canlı görünüm kenar çizgilerini gizler; yeniden kullanılan grupta geri açılır
function reuseReset3D(g) { g.traverse(o => { if (o.isLineSegments) o.visible = true; }); }
/* Uzaktaki eşya tek kutu (#perf): kopyası olmayan, 4+ ağlı eşya bir "yakın" gruba sarılır; kameradan boyuna göre uzaktaysa
   (en az 25 m, boyunun 12 katı) yerine eşyanın renginde tek kutu çizilir. lod3D her karede çizimden önce seçer; görüntü
   alırken (ui.shot: render, ekran görüntüsü) ve 3B detay "Yüksek" iken hep tam ayrıntı. Kutu grubun içindedir: tıklama / seçim kutusu aynen çalışır.
   Değişince gölge bir kez yeniden çizilir. Işık parçası, ayna ve kopyalanmış eşya sarılmaz. */
function furnLods3D(list, mat, unitBox) {
  T3.lods = [];
  const inv = new THREE.Matrix4(), M = new THREE.Matrix4(), bb = new THREE.Box3(), mb = new THREE.Box3();
  for (const { o, g } of list) {
    if (g.userData.inst) continue;
    const ms = []; let ok = true;
    g.traverse(c => { if (c.isMesh) { if (c.userData.fpMirror || c.userData.litSwap) ok = false; ms.push(c); } else if (c.isSprite || c.isLight) ok = false; });
    if (!ok || ms.length < 4) continue;
    g.updateMatrixWorld(true); inv.copy(g.matrixWorld).invert(); bb.makeEmpty();
    for (const m of ms) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); mb.copy(m.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(inv, m.matrixWorld)); bb.union(mb); }
    if (bb.isEmpty()) continue;
    const hi = new THREE.Group(); hi.userData.lodHi = true;
    while (g.children.length) hi.add(g.children[0]);
    g.add(hi);
    const sz = bb.getSize(new THREE.Vector3()), lo = new THREE.Mesh(unitBox, mat(o.color || '#cbd5e1'));
    lo.scale.set(Math.max(sz.x, 1), Math.max(sz.y, 1), Math.max(sz.z, 1)); bb.getCenter(lo.position); lo.castShadow = lo.receiveShadow = true; lo.visible = false; lo.userData.lodLo = true;
    g.add(lo); g.updateMatrixWorld(true);
    const d = Math.max(2500, 12 * Math.max(o.w || 0, o.d || 0, o.h || 0));
    T3.lods.push({ hi, lo, c: lo.getWorldPosition(new THREE.Vector3()), d2: d * d, far: false });
  }
}
function lodUnwrap3D(g) {
  const hi = g.children.find(c => c.userData && c.userData.lodHi); if (!hi) return;
  for (const c of g.children.slice()) if (c.userData && c.userData.lodLo) g.remove(c);
  g.remove(hi); while (hi.children.length) g.add(hi.children[0]);
}
function lod3D(full) {
  const L = T3 && T3.lods; if (!L || !L.length) return;
  if (det3DMode() === 'high') full = true; // 3B detay: Yüksek → uzaktaki eşya da hiç kutuya dönmez
  const cp = T3.cam.position; let chg = false;
  for (const e of L) {
    const far = !full && cp.distanceToSquared(e.c) > e.d2;
    if (far !== e.far) { e.far = far; e.hi.visible = !far; e.lo.visible = far; chg = true; }
  }
  if (chg) markShadows();
}
const INST_LAYER = 31, INST_SKIP = new Set(['id', 'x', 'y', 'rot', 'label', 'name', 'icon', 'layer']);
function furnInstSig(o) {
  if (o.k === 'stairs' || o.k === 'ramp' || o.k === 'roof') return '';
  return JSON.stringify(o, (k, v) => INST_SKIP.has(k) ? undefined : v);
}
function instRaycast3D(raycaster, intersects) {
  const n0 = intersects.length;
  THREE.InstancedMesh.prototype.raycast.call(this, raycaster, intersects);
  for (let i = n0; i < intersects.length; i++) { const h = intersects[i], src = this.userData.instSrc[h.instanceId]; if (src) h.object = src; }
}
function furnInstances3D(S, list) {
  const sets = new Map();
  for (const e of list) { const k = furnInstSig(e.o); if (!k) continue; let a = sets.get(k); if (!a) sets.set(k, a = []); a.push(e); }
  for (const set of sets.values()) {
    if (set.length < 2) continue;
    const rows = [];
    for (const e of set) {
      e.g.updateMatrixWorld(true);
      const ms = []; let ok = true;
      e.g.traverse(c => {
        if (c === e.g || !ok) return;
        if (!c.visible) ok = false;
        else if (c.isMesh) { if (c.isInstancedMesh) ok = false; else ms.push(c); }
        else if (c.isLine || c.isPoints || c.isSprite || c.isLight) ok = false;
      });
      if (!ok || !ms.length) continue;
      if (rows.length && (ms.length !== rows[0].ms.length || ms.some((m, j) => m.geometry.attributes.position.count !== rows[0].ms[j].geometry.attributes.position.count))) continue;
      rows.push({ g: e.g, ms });
    }
    if (rows.length < 2) continue;
    for (let j = 0; j < rows[0].ms.length; j++) {
      const m0 = rows[0].ms[j]; if (m0.userData.fpMirror || m0.userData.litSwap) continue; // ayna ve ışık parçası kendi ağında kalır
      const im = new THREE.InstancedMesh(m0.geometry, m0.material, rows.length);
      rows.forEach((r, k) => im.setMatrixAt(k, r.ms[j].matrixWorld));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = m0.castShadow; im.receiveShadow = m0.receiveShadow; im.frustumCulled = false; // tek sınır küresi yok: kopyalar sahneye yayılır
      im.userData = { furnInst: rows[0].g.userData.furnId, instSrc: rows.map(r => r.ms[j]) }; im.raycast = instRaycast3D;
      S.add(im);
      rows.forEach((r, k) => { r.ms[j].layers.set(INST_LAYER); (r.g.userData.inst || (r.g.userData.inst = [])).push({ im, k, src: r.ms[j] }); });
    }
  }
}
let _instZero = null; // THREE çevrimdışıyken yüklenmemiş olabilir: ilk kullanımda kurulur
function unInst3D(g) {
  const L = g && g.userData && g.userData.inst; if (!L) return;
  _instZero = _instZero || new THREE.Matrix4().makeScale(0, 0, 0);
  for (const e of L) { e.im.setMatrixAt(e.k, _instZero); e.im.instanceMatrix.needsUpdate = true; e.src.layers.set(0); }
  g.userData.inst = null; markShadows();
}
function arrows3D() {
  if (T3.arr) { for (const m of T3.arr.meshes) T3.scene.remove(m); T3.arr.geo.dispose(); if (T3.arr.geo2) T3.arr.geo2.dispose(); T3.arr.mat.dispose(); T3.arr = null; }
  if (!ui.view3d || T3.walk || sel.length !== 1 || tool !== 'select') return;
  const fd = findAnyFloor(sel[0]); if (fd && fd.kind === 'slab') { slabArrows3D(fd.o); return; } if (!fd || fd.kind !== 'furn') return;
  const o = fd.o; if (isLocked(o) || furnTilted(o) || !pickable(o.id)) return;
  const g = T3.scene.children.find(c => c.userData && c.userData.furnId === o.id); if (!g) return;
  const sz = clamp(Math.min(o.w, o.d) / 5, 14, 30), ay = (g.userData.elev || 0) + clamp((+o.h || 0) / 2, 5, 150); // seçim kutusunun yan yüzlerinde (orta yükseklik)
  const geo = new THREE.ConeGeometry(sz * 0.55, sz * 1.5, 14), mat = new THREE.MeshBasicMaterial({ color: isLight() ? 0x2563eb : 0x38bdf8, depthTest: false, transparent: true, opacity: 0.95 });
  const up = new THREE.Vector3(0, 1, 0), meshes = [];
  for (const s of furnArrowSpots(o, sz * 1.2)) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(s.x, ay, s.y); m.quaternion.setFromUnitVectors(up, new THREE.Vector3(s.ux, 0, s.uy));
    m.renderOrder = 999; m.userData = { arrow: s.key, furnArrow: o.id };
    T3.scene.add(m); meshes.push(m);
  }
  T3.arr = { meshes, geo, mat }; markScene3D(); req3D();
}
// eşya eğimi: merkez (yarı yükseklik) etrafında Ry(ry)·Rx(rx), sonra en alt köşe zemine (eşyanın kotuna) indirilir
function furnTiltGroup(parent, o) {
  const M = partRotM(o.rx, o.ry, 0), r = Math.PI / 180, t = new THREE.Group(), c = new THREE.Group();
  t.position.y = Math.abs(M[2][0]) * o.w / 2 + Math.abs(M[2][1]) * o.d / 2 + Math.abs(M[2][2]) * o.h / 2;
  t.rotation.set(-(o.rx || 0) * r, 0, -(o.ry || 0) * r, 'ZYX');
  c.position.y = -o.h / 2; t.add(c); parent.add(t);
  return c;
}
function moveFurn3D(o) {
  if (!T3 || !ui.view3d) return;
  const g = T3.scene.children.find(c => c.userData && c.userData.furnId === o.id);
  unInst3D(g);
  if (g) { g.position.set(o.x, g.userData.elev || 0, o.y); g.rotation.y = -(o.rot || 0) * Math.PI / 180; g.updateMatrixWorld(true); }
  for (const h of h3) h.update();
  markScene3D(); markShadows();
}
function schedBuild3D(busy = false) {
  if (!T3 || !ui.view3d) return;
  clearTimeout(b3t); b3t = setTimeout(() => {
    if (!T3 || !ui.view3d) return;
    if (busy) withBusy(L('3B model hazırlanıyor…', 'Preparing the 3D model…'), () => { if (T3 && ui.view3d) build3D(true); });
    else build3D(true);
  }, 90);
}

/* ---------- 3B yerleştirme (kütüphaneden mobilya / kapı / pencere, 2B'ye dönmeden) ----------
   2B yer tutucu mantığı aynen kullanılır: ui.raw → updateGhost() (ızgara, oda merkezi, duvara yapışma) → placeAt().
   Mobilya: ışın etkin katın zemin düzlemine; kapı/pencere: imlecin altındaki ilk yüzey (duvar yüzü) → wallNear().
   Hayalet tek birim kutu + kenar çizgisidir, ölçeklenip taşınır (fare hareketinde ayırma yok). */
function place3DOn() { return !!(ui.view3d && T3 && tool === 'place' && placing); }
function place3DFloor() {
  const i = walkFloorIdx();
  if (i !== fi) { fi = i; sel = []; renderFloors(); render(); } // yerleştirme görünen katta yapılır
  return walkElev(i);
}
function place3DMove(e) {
  if (!place3DOn()) return;
  const r = T3.r, rect = r.domElement.getBoundingClientRect();
  T3.cam.updateMatrixWorld(); T3.scene.updateMatrixWorld();
  const rc = camRay(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1));
  const elev = place3DFloor(); let p = null;
  if (placing.type === 'op') {
    const h = rc.intersectObjects(T3.scene.children, true).find(x => x.object.isMesh && isShown3D(x.object) && !x.object.userData.ghost);
    if (h && h.point.y >= elev - 1 && h.point.y <= elev + floorH(F()) + 1) p = { x: h.point.x, y: h.point.z };
  }
  if (!p) { const v = new THREE.Vector3(); if (rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -elev), v)) p = { x: v.x, y: v.z }; }
  ui.raw = p; ui.shift = e.shiftKey; T3.ghostElev = elev;
  updateGhost(); place3DSync();
}
function place3DClick() {
  if (!place3DOn() || !ui.raw) return;
  const n = F()[placing.type === 'op' ? 'ops' : 'furn'].length;
  placeAt(ui.raw);
  if (F()[placing.type === 'op' ? 'ops' : 'furn'].length !== n) build3D(true); // eklendi → sahneyi tazele, araç açık kalır (art arda yerleştirme)
}
// kalıcı yarı saydam kutu (birim küp, ölçekle boyutlanır): 3B yerleştirme hayaleti ve yürüme başlangıç işareti; ışın görmez
function ghost3D() {
  if (!T3.ghost) {
    const geo = new THREE.BoxGeometry(1, 1, 1), g = new THREE.Group();
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.35, depthWrite: false }));
    const ln = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xf59e0b }));
    m.userData.ghost = ln.userData.ghost = true; m.raycast = ln.raycast = () => {}; // ışın hayaleti görmez
    g.add(m, ln); g.userData = { ghost: true }; T3.ghost = g;
  }
  if (T3.ghost.parent !== T3.scene) T3.scene.add(T3.ghost);
  return T3.ghost;
}
function place3DSync() {
  if (!T3 || !T3.scene) return;
  const o = place3DOn() ? ui.ghost : null;
  T3.r.domElement.style.cursor = place3DOn() ? 'crosshair' : '';
  if (!o) { if (T3.ghost && !ui.walkPick) { T3.ghost.visible = false; markScene3D(); } req3D(); return; }
  const g = ghost3D(), elev = T3.ghostElev || 0;
  if (placing.type === 'furn') {
    g.scale.set(Math.max(1, o.w), Math.max(1, o.h || 1), Math.max(1, o.d));
    g.position.set(o.x, elev + furnElev(o) + (o.h || 1) / 2, o.y); g.rotation.set(0, -(o.rot || 0) * Math.PI / 180, 0);
  } else {
    const w = F().walls.find(x => x.id === o.wall); if (!w) { g.visible = false; markScene3D(); req3D(); return; }
    const L = wLen(w), ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
    g.scale.set(o.w, o.h, (w.t || 20) + 4);
    g.position.set(w.a.x + ux * o.d, elev + (o.sill || 0) + o.h / 2, w.a.y + uy * o.d); g.rotation.set(0, -Math.atan2(uy, ux), 0);
  }
  g.visible = true; markScene3D(); req3D();
}

/* ---------- 3B'de sol çubuk araçları (duvar, oda, döşeme, ölçü, metin, kalem, silgi, kırp, ayna, kesit, yüzeye bağla…) ----------
   2B'ye dönmeden çalışırlar: işaretçi olayı ışınla plan noktasına çevrilir (imlecin altındaki ilk yüzey, yoksa katın zemin
   düzlemi) ve 2B işleyicilerine (cvDown / cvMove / cvUp / cvDbl) sahte bir olayla iletilir. Yakalama, açı kilidi, yazılan
   ölçü ve commit() böylece 2B ile birebir aynıdır; commit() sahneyi yeniden kurar. idsAt / pickDataId bu sırada ışının
   kestiği nesneleri döndürür (fp3DPick). Yakalama yarıçapları piksel / view.z olduğundan view.z geçici olarak imleçteki
   3B ölçeğe ayarlanır. Bir çizim sürmüyorsa etkin kat imlecin altındaki katı izler (üst kattaki çatı → alt kattaki duvar).
   Önizleme: tek kalıcı LineSegments (sabit tampon, hareket başına geometri ayrılmaz), katın 2 cm üstünde, derinlik testi kapalı. */
function fp3DOn() { return !!(ui.view3d && T3 && !T3.walk && tool !== 'select' && tool !== 'place' && tool !== 'pan' && !FP3D_2D_ONLY.has(tool)); }
const FP3D_ID_KEYS = ['opId', 'furnId', 'wallId', 'slabId', 'roomId'];
function fp3DIdOf(obj) {
  for (let o = obj; o; o = o.parent) { const u = o.userData; if (u) for (const k of FP3D_ID_KEYS) if (u[k]) return u[k]; }
  return null;
}
// görünen katlardan, y kotunun bulunduğu kat (tabanı y'nin altında kalan en yüksek kat)
function fp3DFloorAtY(y) {
  let best = -1;
  P.floors.forEach((f, i) => { if (v3dShown(f) && v3dElev(i) <= y + 2 && (best < 0 || v3dElev(i) >= v3dElev(best))) best = i; });
  return best < 0 ? walkFloorIdx() : best;
}
function fp3DBusy() { return !!(ui.draw || ui.polyPts || ui.dimStart || ui.secStart || ui.mAxis || ui.pen || (ui.dr && ui.dr.pts.length) || ui.drag); }
// 3B işaretçi olayı → 2B işleyicilerine verilecek olay; ışın hiçbir yere değmiyorsa null (keep: son plan noktası kullanılır)
function fp3DEvent(e, keep) {
  const rect = T3.r.domElement.getBoundingClientRect();
  T3.cam.updateMatrixWorld(); T3.scene.updateMatrixWorld();
  const rc = camRay(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1));
  const hits = rc.intersectObjects(T3.scene.children, true).filter(h => h.object.isMesh && isShown3D(h.object) && !h.object.userData.ghost && !h.object.userData.fpDecal && !(h.object.material && h.object.material.isShaderMaterial));
  const floorOf = h => { const id = fp3DIdOf(h.object), fd = id && findAnyFloor(id); return fd && fd.floorIdx != null ? fd.floorIdx : fp3DFloorAtY(h.point.y); };
  if (!fp3DBusy()) { // yarım çizim yokken etkin kat imlecin altındaki katı izler
    let h0 = hits[0];
    if (tool === 'attach' && ui.attRef) h0 = hits.find(h => { const id = fp3DIdOf(h.object); return id && findAnyFloor(id)?.kind === 'wall'; }) || h0; // 2. adım: çatının altındaki duvar
    let i = h0 ? floorOf(h0) : walkFloorIdx();
    if (!P.floors[i] || !v3dShown(P.floors[i])) i = walkFloorIdx();
    if (i !== fi) followSelFloor({ floorIdx: i });
  }
  const elev = v3dElev(fi), h0 = hits[0];
  let p = null, pt = null;
  if (h0 && h0.point.y >= elev - 1 && floorOf(h0) === fi) pt = h0.point;
  else { const v = new THREE.Vector3(); if (rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -elev), v)) pt = v; }
  if (pt) p = { x: pt.x, y: pt.z };
  else if (keep && ui.raw) p = { x: ui.raw.x, y: ui.raw.y };
  else return null;
  const ids = [];
  for (const h of hits) { const id = fp3DIdOf(h.object); if (id && !ids.includes(id) && find(id) && pickable(id)) ids.push(id); }
  const dd = pt ? T3.cam.position.distanceTo(pt) : T3.cam.position.distanceTo(T3.ctl.target);
  const z = clamp((rect.height || 1) / 2 / Math.max(1e-3, viewHalfH(T3.cam, dd)), MIN_ZOOM, MAX_ZOOM);
  return { fp: true, fpPt: p, fpIds: ids, fpZ: z, clientX: e.clientX, clientY: e.clientY, button: e.button || 0, buttons: e.buttons, detail: e.detail,
    shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, pointerId: e.pointerId, pointerType: 'mouse', target: cv,
    preventDefault() {}, stopPropagation() {} };
}
// 2B işleyicisini 3B olayıyla çalıştır
function fp3DCall(fn, e, keep) {
  if (!fp3DOn()) return false;
  const ev = fp3DEvent(e, keep); if (!ev) return false;
  const z0 = view.z, sel0 = sel.join(','); view.z = ev.fpZ; fp3DPick = ev.fpIds; T3.fpZ = ev.fpZ;
  try { fn(ev); } finally { view.z = z0; fp3DPick = null; }
  if (sel.join(',') !== sel0 && ui.view3d && T3) refreshSel3D();
  fp3DPreview(); return true;
}
let fp3DDrag = false, fp3DMv = null;
function fp3DDown(e) { fp3DMv = null; fp3DDrag = true; fp3DCall(cvDown, e); }
// hareketler kare başına bir kez işlenir (her fare olayında sahne ışınlanmaz)
function fp3DMoveSoon(e) {
  const first = !fp3DMv; fp3DMv = e;
  if (first) requestAnimationFrame(() => { const ev = fp3DMv; fp3DMv = null; if (ev && fp3DOn()) fp3DCall(cvMove, ev); });
}
function fp3DUp(e) {
  fp3DDrag = false;
  if (fp3DMv) { const ev = fp3DMv; fp3DMv = null; fp3DCall(cvMove, ev); }
  if (!fp3DCall(cvUp, e, true)) ui.drag = null;
}
// 3B'de çizim sürerken 2B tuş yoluna gidecek tuşlar: Enter (bitir / uygula), yazılan ölçü (rakam, Backspace, dikdörtgende x)
function fp3DTypedKey(e, k) {
  const drawing = (tool === 'wall' && ui.draw) || (tool === 'draft' && ui.dr && ui.dr.pts.length);
  if (e.key === 'Enter') return !!(drawing || (POLY_TOOLS.has(tool) && ui.polyPts));
  if (!drawing) return false;
  if (/^[0-9.,]$/.test(e.key) || e.key === 'Backspace' || (tool === 'draft' && (k === 'x' || k === '*'))) { keys3D.clear(); return true; }
  return false;
}
const FP3D_MAXV = 4096;
function fp3DPreview() {
  if (!T3 || !T3.scene) return;
  const on = fp3DOn();
  if (!place3DOn()) T3.r.domElement.style.cursor = on ? 'crosshair' : '';
  let ln = T3.fpPrev;
  if (!on) { if (ln && ln.visible) { ln.visible = false; req3D(); } return; }
  if (!ln) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FP3D_MAXV * 3), 3));
    ln = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false, transparent: true }));
    ln.renderOrder = 999; ln.frustumCulled = false; ln.raycast = () => {}; ln.userData.fpPrev = true; T3.fpPrev = ln;
  }
  if (ln.parent !== T3.scene) { T3.scene.add(ln); markScene3D(); }
  const a = ln.geometry.attributes.position, arr = a.array, y = v3dElev(fi) + 2; let n = 0;
  const put = q => { arr[n * 3] = q.x; arr[n * 3 + 1] = y; arr[n * 3 + 2] = q.y; n++; };
  const seg = (p, q) => { if (p && q && n + 2 <= FP3D_MAXV) { put(p); put(q); } };
  const path = pts => { for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]); };
  const c = ui.cur || ui.raw, d = ui.drag;
  if (d && d.start && ['rect', 'prect', 'box', 'shape'].includes(d.type)) { const q = d.cur || c; if (q) { const b = { x: q.x, y: d.start.y }, e2 = { x: d.start.x, y: q.y }; seg(d.start, b); seg(b, q); seg(q, e2); seg(e2, d.start); } }
  if (tool === 'wall' && ui.draw && ui.draw.start) seg(ui.draw.start, c);
  if (ui.polyPts && ui.polyPts.length) { path(ui.polyPts); seg(ui.polyPts[ui.polyPts.length - 1], c); }
  for (const s0 of [ui.dimStart, ui.secStart, ui.mAxis]) if (s0) seg(s0, c);
  if (ui.dr && ui.dr.pts.length) { path(ui.dr.pts); seg(ui.dr.pts[ui.dr.pts.length - 1], c); }
  if (ui.pen && ui.pen.pts) path(ui.pen.pts);
  if (c) { const r = 9 / (T3.fpZ || view.z); seg({ x: c.x - r, y: c.y }, { x: c.x + r, y: c.y }); seg({ x: c.x, y: c.y - r }, { x: c.x, y: c.y + r }); }
  a.needsUpdate = true; ln.geometry.setDrawRange(0, n); ln.visible = n > 0; req3D();
}

