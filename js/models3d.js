'use strict';

/* ---------- 3B malzeme & mobilya detayı ---------- */
// Renk yardımcıları: katalog renginden açık/koyu tonlar türetilir (t: -1..1)
function hex2rgb(h) {
  if (typeof h === 'number') return [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  let s = String(h || '#cbd5e1').replace('#', '');
  if (s.length === 3) s = s.split('').map(c => c + c).join('');
  const n = parseInt(s.slice(0, 6), 16) || 0x888888;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex, t) {
  const [r, g, b] = hex2rgb(hex), f = v => clamp(Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t)), 0, 255);
  return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}
// Oda zemin dokusu: 2B'deki desenlerin 3B karşılığı, oda rengiyle harmanlanır
function mixHex(a, b, t) {
  const x = hex2rgb(a), y = hex2rgb(b), f = i => Math.round(x[i] + (y[i] - x[i]) * t);
  return '#' + [f(0), f(1), f(2)].map(v => v.toString(16).padStart(2, '0')).join('');
}
function floorTexture(kind, color, lt, C, real) {
  const key = kind + '|' + color + '|' + (lt ? 'l' : 'd') + (real ? 'r' : '');
  if (C.floorTex[key]) return C.floorTex[key];
  const accent = { wood: '#b08968', tile: '#94a3b8', marble: '#e7e5e4', concrete: '#a8a29e', stone: '#a8a29e', grass: '#4d7c0f', water: '#0e7490', gravel: '#a8a29e', deck: '#9a6b3f', asphalt: '#3f3f46' }[kind] || '#9ca3af';
  const px = 256, cv = document.createElement('canvas'); cv.width = cv.height = px;
  const g = cv.getContext('2d');
  // oda rengi korunur ama malzeme tonuna doğru harmanlanır (pastel renkler bembeyaz olmasın)
  // real (#87): gerçekçi görünümde malzemenin kendi tonu baskın (ahşap ahşap gibi, mermer mermer gibi); halı oda rengini korur
  const realMix = { wood: 0.85, deck: 0.85, marble: 0.8, stone: 0.8, concrete: 0.8, tile: 0.6, carpet: 0.35 }[kind] || 0.7;
  const base = lt ? mixHex(color, accent, real ? realMix : 0.5) : mixHex(mixHex(color, accent, 0.55), '#0b0f14', 0.45);
  const line = lt ? shade(base, -0.3) : shade(base, 0.16);
  g.fillStyle = base; g.fillRect(0, 0, px, px);
  // kabartma haritası (#87): açık = yüzey, koyu = derz / çukur. Gerçekçi görünümde bump + pürüzlülük haritası olur.
  const hc = document.createElement('canvas'); hc.width = hc.height = px;
  const hg = hc.getContext('2d'); hg.fillStyle = '#c8c8c8'; hg.fillRect(0, 0, px, px);
  let relief = false, sd0 = 97;
  const rn = () => (sd0 = (sd0 * 16807) % 2147483647) / 2147483647; // sabit tohum: her kurulumda aynı doku
  if (kind === 'wood') {
    // parke: her tahtanın tonu farklı, lifli damar, pahlı derz; karo kenarında tahta aynı tonla devam eder
    relief = true;
    const ph = px / 8, plank = (x0, y, w) => {
      const tone = (rn() - 0.5) * 0.24, fib = [];
      for (let q = 0; q < 4; q++) fib.push([3 + rn() * (ph - 6), (rn() - 0.5) * 5, 0.16 + rn() * 0.2]);
      for (const ox of [0, -px]) {
        g.globalAlpha = 1; g.fillStyle = shade(base, tone); g.fillRect(x0 + ox, y, w, ph);
        g.strokeStyle = shade(base, tone - 0.2); g.lineWidth = 0.7;
        for (const [fy, wob, al] of fib) { g.globalAlpha = al; g.beginPath(); g.moveTo(x0 + ox, y + fy); g.bezierCurveTo(x0 + ox + w * 0.3, y + fy + wob, x0 + ox + w * 0.7, y + fy - wob, x0 + ox + w, y + fy + wob * 0.4); g.stroke(); }
        g.globalAlpha = 1; g.strokeStyle = line; g.lineWidth = 1.4; g.strokeRect(x0 + ox + 0.5, y + 0.5, w - 1, ph - 1);
        hg.strokeStyle = '#3c3c3c'; hg.lineWidth = 2.2; hg.strokeRect(x0 + ox, y, w, ph);
        hg.strokeStyle = '#909090'; hg.lineWidth = 1; hg.strokeRect(x0 + ox + 2, y + 2, w - 4, ph - 4);
      }
    };
    for (let i = 0; i < 8; i++) for (const x of (i % 2 ? [0, px * 0.5] : [px * 0.18, px * 0.68])) plank(x, i * ph, px * 0.5);
  } else if (kind === 'tile') {
    // seramik: hafif ton farkı, parlak yüzey geçişi, pahlı kenar ve gömük mat derz
    relief = true;
    const n = 2, sz = px / n, gr = 5;
    g.fillStyle = line; g.fillRect(0, 0, px, px);
    hg.fillStyle = '#404040'; hg.fillRect(0, 0, px, px);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = i * sz + gr / 2, y = j * sz + gr / 2, w = sz - gr;
      g.fillStyle = shade(base, (rn() - 0.5) * 0.06); g.fillRect(x, y, w, w);
      const gd = g.createLinearGradient(x, y, x + w, y + w); gd.addColorStop(0, 'rgba(255,255,255,0.10)'); gd.addColorStop(1, 'rgba(0,0,0,0.06)');
      g.fillStyle = gd; g.fillRect(x, y, w, w);
      hg.fillStyle = '#c8c8c8'; hg.fillRect(x, y, w, w);
      hg.strokeStyle = '#8a8a8a'; hg.lineWidth = 2; hg.strokeRect(x + 1, y + 1, w - 2, w - 2);
    }
  } else if (kind === 'carpet') {
    // halı: sık ilmek dokusu (ton + kabartma)
    relief = true;
    for (let y = 2; y < px; y += 4) for (let x = 2; x < px; x += 4) {
      const t = rn(), ox = (y / 4) % 2 ? 2 : 0;
      g.fillStyle = shade(base, (t - 0.5) * 0.22); g.globalAlpha = 0.85; g.beginPath(); g.arc(x + ox, y, 1.9, 0, 6.2832); g.fill();
      const v = Math.round(110 + t * 120); hg.fillStyle = `rgb(${v},${v},${v})`; hg.fillRect(x + ox - 2, y - 2, 4, 4);
    }
    g.globalAlpha = 1;
  } else if (kind === 'marble') {
    // damarlı mermer: üç katman (yumuşak geniş, orta, ince) — deterministik ki her build aynı görünsün
    relief = true;
    for (const [cnt, lw, al, amp] of [[3, 7, 0.10, 14], [5, 1.4, 0.42, 9], [7, 0.5, 0.5, 5]]) {
      g.strokeStyle = line; g.globalAlpha = al;
      for (let i = 0; i < cnt; i++) {
        g.lineWidth = lw * (0.7 + (i % 3) * 0.3); g.beginPath();
        let x = 0, y = (i * 53 + cnt * 17 + 20) % px; g.moveTo(x, y);
        while (x < px) { x += 14; y += Math.sin(x * 0.045 + i * 1.7 + cnt) * amp * 0.6 + (i % 2 ? 2.5 : -2); g.lineTo(x, y); }
        g.stroke();
      }
    }
    g.globalAlpha = 1; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, px / 2); g.lineTo(px, px / 2); g.moveTo(px / 2, 0); g.lineTo(px / 2, px); g.stroke();
    hg.strokeStyle = '#8c8c8c'; hg.lineWidth = 1.5;
    hg.beginPath(); hg.moveTo(0, px / 2); hg.lineTo(px, px / 2); hg.moveTo(px / 2, 0); hg.lineTo(px / 2, px); hg.stroke();
  } else if (kind === 'concrete') {
    // ince taneli şap: sabit tohumlu küçük benekler
    let sd = 7;
    const rnd01 = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 900; i++) { g.fillStyle = rnd01() > 0.5 ? line : shade(base, lt ? 0.12 : -0.12); g.globalAlpha = 0.25 + rnd01() * 0.3; g.fillRect(rnd01() * px, rnd01() * px, 1.5, 1.5); }
    g.globalAlpha = 1;
  } else if (kind === 'stone') {
    // dış mekan taşı: şaşırtmalı farklı ölçülü karolar, taş taş ton farkı, derin derz
    relief = true;
    const rows = [[0, 0.62], [0.3, 0.8], [0.15, 0.55, 0.85], [0.45]], rh = px / 4;
    rows.forEach((xs, i) => {
      const y = i * rh;
      xs.forEach((x, k) => { // her taş: bir sonraki ek yerine (satır sonunda karo kenarını aşarak) kadar
        const x0 = x * px, w = ((k + 1 < xs.length ? xs[k + 1] : xs[0] + 1) - x) * px, tone = (rn() - 0.5) * 0.2;
        for (const ox of [0, -px]) { g.fillStyle = shade(base, tone); g.fillRect(x0 + ox, y, w, rh); }
      });
    });
    let sdn = 31; const rnS = () => (sdn = (sdn * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 700; i++) { const v = rnS(); g.fillStyle = shade(base, (v - 0.5) * 0.5); g.globalAlpha = 0.22; g.fillRect(rnS() * px, rnS() * px, 2, 2); }
    g.globalAlpha = 1; g.strokeStyle = line; g.lineWidth = 4; hg.strokeStyle = '#383838'; hg.lineWidth = 5;
    rows.forEach((xs, i) => {
      const y = i * rh;
      for (const c of [g, hg]) { c.beginPath(); c.moveTo(0, y); c.lineTo(px, y); for (const x of xs) { c.moveTo(x * px, y); c.lineTo(x * px, y + rh); } c.stroke(); }
    });
  } else if (kind === 'grass' || kind === 'asphalt' || kind === 'gravel') {
    // dış mekan (#39): sabit tohumlu prosedürel doku — çim sapları, asfalt tanesi, çakıl taneleri
    let sd = kind === 'grass' ? 11 : kind === 'gravel' ? 23 : 5;
    const rnd01 = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    if (kind === 'grass') {
      // çok ölçekli çim dokusu: uzaktan da okunabilen kesintisiz yamalar + öbekler + ince saplar
      for (let i = 0; i < 36; i++) {
        const cx = rnd01() * px, cy = rnd01() * px, r = 22 + rnd01() * 34;
        g.fillStyle = shade(base, i % 2 ? (lt ? 0.22 : 0.26) : (lt ? -0.24 : -0.28));
        g.globalAlpha = 0.26 + rnd01() * 0.16;
        for (const ox of [-px, 0, px]) for (const oy of [-px, 0, px]) { g.beginPath(); g.arc(cx + ox, cy + oy, r, 0, 6.2832); g.fill(); }
      }
      for (let i = 0; i < 260; i++) {
        const x = rnd01() * px, y = rnd01() * px, r = 3 + rnd01() * 4;
        g.fillStyle = shade(base, -0.35); g.globalAlpha = 0.35; g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
        g.strokeStyle = shade(base, (rnd01() > 0.35 ? 0.32 : -0.32)); g.lineWidth = 2.2; g.globalAlpha = 0.55;
        for (let b = -1; b <= 1; b++) { const l = 7 + rnd01() * 7; g.beginPath(); g.moveTo(x, y); g.lineTo(x + b * 3.5 + (rnd01() - 0.5) * 2, y - l); g.stroke(); }
      }
      g.lineWidth = 1.6;
      for (let i = 0; i < 1800; i++) { const x = rnd01() * px, y = rnd01() * px, l = 4 + rnd01() * 6; g.strokeStyle = shade(base, (rnd01() - 0.48) * (lt ? 0.75 : 0.85)); g.globalAlpha = 0.65 + rnd01() * 0.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd01() - 0.5) * 4, y - l); g.stroke(); }
    } else if (kind === 'asphalt') {
      for (let i = 0; i < 2600; i++) { g.fillStyle = rnd01() > 0.5 ? shade(base, 0.35) : shade(base, -0.35); g.globalAlpha = 0.2 + rnd01() * 0.35; g.fillRect(rnd01() * px, rnd01() * px, 1.6, 1.6); }
    } else {
      for (let i = 0; i < 520; i++) { const r = 2 + rnd01() * 4.5; g.fillStyle = shade(base, (rnd01() - 0.5) * 0.7); g.globalAlpha = 0.9; g.beginPath(); g.ellipse(rnd01() * px, rnd01() * px, r, r * (0.6 + rnd01() * 0.4), rnd01() * 3.14, 0, 6.2832); g.fill(); }
    }
    g.globalAlpha = 1;
  } else if (kind === 'water') {
    // su: açık tonlu dalga çizgileri (malzeme yarı saydam ve parlak, bkz. floorMat)
    g.strokeStyle = shade(base, 0.45); g.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      g.globalAlpha = 0.25 + (i % 3) * 0.1; g.beginPath();
      for (let x = 0; x <= px; x += 8) { const y = i * px / 8 + 10 + Math.sin(x * 0.049 + i * 1.3) * 5; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
  } else if (kind === 'deck') {
    // ahşap deck: aralıklı tahtalar + damar + şaşırtmalı ekler
    for (let i = 0; i < 8; i++) {
      const y = i * px / 8; g.fillStyle = shade(base, ((i * 37) % 7 - 3) * 0.025); g.fillRect(0, y + 2, px, px / 8 - 4);
      g.strokeStyle = line; g.globalAlpha = 0.25; g.lineWidth = 1;
      for (let k = 0; k < 2; k++) { g.beginPath(); g.moveTo(0, y + 8 + k * 12); g.bezierCurveTo(px * 0.3, y + 6 + k * 12, px * 0.6, y + 11 + k * 12, px, y + 8 + k * 12); g.stroke(); }
      g.globalAlpha = 1; g.fillStyle = shade(base, -0.55); g.fillRect(0, y, px, 2.5); g.fillRect(0, y + px / 8 - 2, px, 2);
      g.fillRect((i % 2 ? 0.62 : 0.2) * px, y, 2.5, px / 8);
      relief = true; hg.fillStyle = '#262626'; hg.fillRect(0, y, px, 2.5); hg.fillRect(0, y + px / 8 - 2, px, 2); hg.fillRect((i % 2 ? 0.62 : 0.2) * px, y, 2.5, px / 8);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = 4;
  const rep = { wood: 180, tile: 120, marble: 240, concrete: 200, stone: 200, grass: 120, water: 320, gravel: 90, deck: 120, asphalt: 160 }[kind] || 80; // cm cinsinden karo boyu
  t.repeat.set(1 / rep, 1 / rep);
  C.floorTex[key] = t; C.texs.push(t);
  // gerçekçi görünüm (#87) için: tür / renk / tema bilgisi ve kabartma + pürüzlülük haritaları (kullanılmadıkça GPU'ya yüklenmez)
  t.fpKind = kind; t.fpColor = color; t.fpLt = !!lt; t.fpReal = !!real; t.fpBump = t; t.fpRough = null;
  if (relief) {
    const mk = c => { const x = new THREE.CanvasTexture(c); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = 4; x.repeat.copy(t.repeat); C.texs.push(x); return x; };
    const rc = document.createElement('canvas'); rc.width = rc.height = px;
    const rg = rc.getContext('2d'); rg.fillStyle = '#fff'; rg.fillRect(0, 0, px, px);
    rg.globalAlpha = 0.45; rg.globalCompositeOperation = 'difference'; rg.drawImage(hc, 0, 0); // 1 − 0,45·yükseklik: derz daha mat
    t.fpBump = mk(hc); t.fpRough = mk(rc);
  }
  return t;
}
// Özel doku (#40): kendi görseli, P.textures'taki w × h cm'de tekrarlanır; 2B ile aynı yön (flipY yok)
function customTexture(id, C) {
  const key = 'tex|' + id, m = texMeta(id), c = C.floorTex[key];
  if (c && c.image === TEX.get(id).img) { c.repeat.set(1 / m.w, 1 / m.h); return c; } // önbellekte (#106): tekrar boyu düzenlenmiş olabilir
  const t = new THREE.Texture(TEX.get(id).img);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.flipY = false; t.needsUpdate = true;
  t.repeat.set(1 / m.w, 1 / m.h);
  C.floorTex[key] = t; C.texs.push(t); return t;
}
// Doku yönü (#249): UV'ler plan cm'dir; o.tx varsa 2B patternTransform'un tersiyle döndürülüp kaydırılır (aynı yön / başlangıç)
function txApplyUV(geo, tx) {
  if (!tx || !geo || !geo.attributes.uv) return geo;
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) { const q = txPoint(uv.getX(i), uv.getY(i), tx); uv.setXY(i, q[0], q[1]); }
  uv.needsUpdate = true; return geo;
}
// Duvar yüzü (#249): kabuk UV'si (x = a ucundan d - L/2, y = taban üstü yükseklik, cm); shift = L/2 + parça ofseti → d. tx = { a, x, y } bu düzlemde
function wallTxUV(geo, tx, shift) {
  if (!tx || !geo || !geo.attributes.uv) return geo;
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) { const q = txPoint(uv.getX(i) + shift, uv.getY(i), tx); uv.setXY(i, q[0], q[1]); }
  uv.needsUpdate = true; return geo;
}
/* Eğimli yüzey geometrisi (SURF-SLOPE): üçgen ağının üstü (grup 0, UV = plan cm → kaplama gerçek boyda) ve t > 0 ise
   sabit kalınlıkta altı + çevre yanları (grup 1). y = yüzeyin normal üstüne göre yükseklik; mesh.position.y taban kotu.
   holes: delikler (boşluklar) — ağırlık merkezi içinde kalan üçgenler atlanır. */
function surfGeo3D(o, t, holes) {
  const { v: V, t: T, nb } = surfTinOf(o), pos = [], uv = [], top = [], rest = [];
  const inHole = (x, y) => (holes || []).some(h => pointInPoly({ x, y }, h));
  const tri = (out, a, b, c) => { for (const q of [a, b, c]) { out.push(q[0], q[1], q[2]); } };
  for (const [ia, ib, ic] of T) {
    const a = V[ia], b = V[ib], c = V[ic]; if (inHole((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3)) continue;
    const up = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0; // normal +y için plan saat yönü
    const [p, q] = up ? [b, c] : [c, b];
    tri(top, [a.x, a.z, a.y], [p.x, p.z, p.y], [q.x, q.z, q.y]);
    if (t > 0) tri(rest, [a.x, a.z - t, a.y], [q.x, q.z - t, q.y], [p.x, p.z - t, p.y]);
  }
  if (t > 0) { // çevre yanları: üst kenar yüzeyi izler, alt kenar t kadar aşağıda
    const B = V.slice(0, nb); // çevre sırasıyla sınır noktaları
    for (let i = 0; i < B.length; i++) {
      const a = B[i], b = B[(i + 1) % B.length];
      tri(rest, [a.x, a.z, a.y], [b.x, b.z, b.y], [b.x, b.z - t, b.y]); tri(rest, [a.x, a.z, a.y], [b.x, b.z - t, b.y], [a.x, a.z - t, a.y]);
    }
  }
  for (let i = 0; i < top.length; i += 3) { pos.push(top[i], top[i + 1], top[i + 2]); uv.push(top[i], top[i + 2]); }
  for (let i = 0; i < rest.length; i += 3) { pos.push(rest[i], rest[i + 1], rest[i + 2]); uv.push(rest[i], rest[i + 2]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.addGroup(0, top.length / 3, 0); if (rest.length) g.addGroup(top.length / 3, rest.length / 3, 1);
  g.computeVertexNormals(); return g;
}
// Kaplama malzemesi: yerleşik desen oda rengiyle harmanlanır, özel doku kendi rengiyle, su (#39) yarı saydam + parlak.
// kind önce finishKind() ile doğrulanmış olmalı
function floorMat(kind, color, lt, C) {
  const id = texIdOf(kind);
  if (id) return new THREE.MeshLambertMaterial({ map: customTexture(id, C), side: THREE.DoubleSide });
  const map = floorTexture(kind, color, lt, C);
  if (kind === 'water') return new THREE.MeshPhongMaterial({ map, transparent: true, opacity: 0.78, shininess: 80, specular: 0x5f8fb0, depthWrite: false, side: THREE.DoubleSide });
  return new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
}
// su yatağı: yarı saydam yüzeyin altındaki koyu, opak taban (su, arkadaki döşeme kenarlarını göstermesin)
const waterBed = c => mixHex(c, '#0c4a6e', 0.7);
/* ---------- Model yüzeyleri: alt parça malzemeleri ve prosedürel dokular (#93) ----------
   Mobilya ve doğrama alt parçaları renklerini sf(tür, renk) ile etiketler. Tür, CAD görünümünde Lambert / Phong
   malzemesini ve (detay seviyesinden bağımsız, #253) tek bir paylaşılan prosedürel dokuyu seçer; gerçekçi görünüm (realLook) aynı
   türden pürüzlülük / metal / kabartma değerini alır. Dokular renk taşımaz (açık gri desen): malzeme rengi (o.color,
   op.color, op.frameCol …) çarparak boyar, böylece her tür için sahnede tek bir CanvasTexture vardır ve kullanıcı rengi
   her iki temada da aynı çalışır. Kutu / silindir / küre UV'leri cm'ye göre ölçeklenir (surfGeo): desen parçanın
   boyundan bağımsız, gerçek ölçekte görünür. Hiçbir şey P'ye yazılmaz; doku, malzeme ve geometri build3D'de bırakılır. */
// tür → [pürüzlülük, metal, kabartma ölçeği, Phong parlaklığı (0 = Lambert)]
const SURF = {
  wood: [0.55, 0, 0.5, 0], fabric: [0.96, 0, 0.9, 0], leather: [0.48, 0, 0.35, 22], metal: [0.32, 0.85, 0.2, 70],
  chrome: [0.1, 1, 0, 120], ceramic: [0.1, 0, 0, 90], stone: [0.42, 0, 0.6, 30], marble: [0.16, 0, 0.25, 60],
  glass: [0.05, 0, 0, 100], plastic: [0.4, 0, 0, 30], paint: [0.24, 0.45, 0, 80], rubber: [0.9, 0, 0, 0],
  foliage: [0.82, 0, 1, 0], bark: [0.92, 0, 1.2, 0], rug: [0.97, 0, 0.8, 0], tile: [0.18, 0, 0.5, 70], water: [0.05, 0, 0, 100], ember: [1, 0, 0, 0],
  rooftile: [0.72, 0, 1, 0], shingle: [0.92, 0, 0.9, 0], seam: [0.34, 0.75, 0.4, 60], slate: [0.58, 0, 0.8, 18], roofcon: [0.9, 0, 0.6, 0], // çatı kaplamaları (#115)
  brick: [0.86, 0, 0.9, 0], rubble: [0.84, 0, 1.2, 0], // bahçe duvarları (#215)
};
// dokulu türler: desenin cm cinsinden tekrar boyu (0 = parçaya bir kez gerilir: halı deseni)
const SURF_TILE = { wood: 80, fabric: 14, leather: 30, metal: 50, stone: 50, marble: 110, foliage: 45, bark: 60, rug: 0, tile: 40, water: 160, rooftile: 120, shingle: 100, seam: 180, slate: 96, roofcon: 120, brick: 56, rubble: 100 };
// katalog modeli stüdyoda parçalara çevrilirken (furnModelParts) iç türler en yakın parça malzemesine (p.mat) düşer
const SURF_PART = { wood: 'wood', bark: 'wood', fabric: 'fabric', rug: 'fabric', leather: 'leather', metal: 'metal', chrome: 'chrome', ceramic: 'ceramic', tile: 'ceramic', stone: 'stone', brick: 'stone', rubble: 'stone', marble: 'marble', glass: 'glass', water: 'glass', plastic: 'plastic', paint: 'gloss', rubber: 'rubber', foliage: 'foliage' };
// katalog öğesinin varsayılan yüzeyi: furn3D'de etiketsiz dizgi renkler bu türü alır (kulplar, cam, kitaplar ayrıca etiketli / sayısal)
const FURN_SURF = { wardrobe: 'wood', dresser: 'wood', night: 'wood', shelf: 'wood', bookcase: 'wood', cabU: 'wood', tv: 'wood', tvw: 'plastic', shelfW: 'wood', art: 'wood', wmirror: 'wood', tableR: 'wood', ac: 'plastic', printer: 'plastic' };
const sf = (kind, c) => ({ fk: kind, c });                          // etiketli renk: box / cyl / sph renk yerine bunu da alır
const surfOf = c => c && typeof c === 'object' && c.fk ? c : null;
// doku tekrar boyu (cm) [u, v]: yerleşik tür ya da proje dokusu (tex:<id>, P.textures w × h); dokusuz tür → null
function surfTile(kind) {
  const id = texIdOf(kind);
  if (id) { const m = texMeta(id); return m && finishKind(kind) ? [m.w, m.h] : null; }
  const t = SURF_TILE[kind]; return t === undefined ? null : [t, t];
}
// prosedürel desen tuvali (256 px, gri tonlu, kenarlarda kesintisiz); tuval modül düzeyinde tutulur (GPU kaynağı değildir)
const _surfCv = {};
function surfCanvas(kind) {
  if (_surfCv[kind]) return _surfCv[kind];
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  let sd = 977 + kind.length * 7919 + kind.charCodeAt(0) * 131;
  const rn = () => (sd = (sd * 16807) % 2147483647) / 2147483647; // sabit tohum: her kurulumda aynı desen
  const lat = new Float32Array(128 * 128); for (let i = 0; i < lat.length; i++) lat[i] = rn();
  // döşenebilir değer gürültüsü: X × Y hücre (≤ 128), kenarlarda sarar
  const vn = (x, y, X, Y) => {
    const fx = x / N * X, fy = y / N * Y, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const at = (a, b) => lat[(((b % Y) + Y) % Y) * 128 + (((a % X) + X) % X)], su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), e = at(i + 1, j + 1);
    return (a + (b - a) * su) * (1 - sv) + (c + (e - c) * su) * sv;
  };
  const px = f => {
    const im = g.createImageData(N, N), D = im.data;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = Math.max(0, Math.min(255, Math.round(f(x, y)))), k = (y * N + x) * 4; D[k] = D[k + 1] = D[k + 2] = v; D[k + 3] = 255; }
    g.putImageData(im, 0, 0);
  };
  const wrap = (x, y, r, fn) => { for (const ox of [0, -N, N]) for (const oy of [0, -N, N]) if (x + ox > -r && x + ox < N + r && y + oy > -r && y + oy < N + r) fn(x + ox, y + oy); };
  const gray = v => { v = Math.max(0, Math.min(255, Math.round(v))); return `rgb(${v},${v},${v})`; };
  const TAU = Math.PI * 2;
  if (kind === 'wood') {
    // ince ahşap damarı: u boyunca hafifçe kıvrılan sık halkalar + uzun lifler (dalga değil, düz damar)
    px((x, y) => {
      const ring = Math.sin(TAU * (y / N * 16 + vn(x, y, 3, 6) * 0.9 + vn(x, y, 6, 12) * 0.25));
      return 228 + 14 * (vn(x, y, 2, 10) - 0.5) - 22 * Math.pow(Math.max(0, ring), 4) - 16 * Math.pow(vn(x, y, 2, 96), 2) + 5 * (rn() - 0.5);
    });
  } else if (kind === 'fabric') {
    // dokuma kumaş: çözgü / atkı iplikleri sırayla üstte, iplik kesitinde gölge
    const Tn = 8;
    px((x, y) => { const over = (Math.floor(x / Tn) + Math.floor(y / Tn)) & 1, a = over ? x % Tn : y % Tn; return 198 + 42 * Math.sin(Math.PI * (a + 0.5) / Tn) + 14 * (vn(x, y, 32, 32) - 0.5) + 8 * (rn() - 0.5); });
  } else if (kind === 'leather') {
    px((x, y) => 224 + 16 * (vn(x, y, 6, 6) - 0.5) - 34 * Math.sqrt(Math.abs(vn(x, y, 48, 48) - vn(x, y, 24, 24))) + 6 * (rn() - 0.5));
  } else if (kind === 'metal') {
    // fırçalanmış metal: u boyunca ince çizgiler
    px((x, y) => 224 + 22 * (vn(x, y, 2, 64) - 0.5) + 10 * (vn(x, y, 1, 32) - 0.5) + 7 * (rn() - 0.5));
  } else if (kind === 'marble') {
    px((x, y) => {
      const t = vn(x, y, 4, 4) * 2 + vn(x, y, 8, 8) + vn(x, y, 16, 16) * 0.5, m = Math.abs(Math.sin(TAU * (x / N + y / N) + t * 3));
      return 246 - 80 * Math.pow(1 - m, 14) - 14 * (vn(x, y, 6, 6) - 0.5);
    });
  } else if (kind === 'bark') {
    // ağaç kabuğu: silindir boyunca (v) dikey çatlaklar
    px((x, y) => { const f = Math.sin(TAU * (x / N * 9 + vn(x, y, 6, 3) * 1.2)); return 205 + 30 * (vn(x, y, 12, 4) - 0.5) - 90 * Math.pow(Math.max(0, f), 6) + 10 * (rn() - 0.5); });
  } else if (kind === 'water') {
    px((x, y) => 228 + 20 * Math.sin(TAU * (x / N * 3 + vn(x, y, 4, 4) * 1.5)) * Math.sin(TAU * (y / N * 2 + vn(x, y, 3, 3))));
  } else if (kind === 'stone') {
    // granit: yumuşak bulut + koyu / açık mineral benekleri
    px((x, y) => 214 + 22 * (vn(x, y, 8, 8) - 0.5) + 10 * (vn(x, y, 32, 32) - 0.5));
    for (let i = 0; i < 2600; i++) {
      const v = rn(), x = rn() * N, y = rn() * N, r = 0.6 + rn() * 1.5;
      g.fillStyle = v < 0.6 ? gray(70 + rn() * 70) : v < 0.85 ? gray(160 + rn() * 40) : gray(252); g.globalAlpha = 0.45 + rn() * 0.5;
      wrap(x, y, r, (a, b) => { g.beginPath(); g.arc(a, b, r, 0, TAU); g.fill(); });
    }
  } else if (kind === 'foliage') {
    // yaprak öbekleri: farklı açık / koyu tonda küçük elipsler
    g.fillStyle = gray(150); g.fillRect(0, 0, N, N);
    for (let i = 0; i < 1100; i++) {
      const x = rn() * N, y = rn() * N, rx = 4 + rn() * 6, ry = 2 + rn() * 3, a = rn() * Math.PI;
      g.fillStyle = gray(105 + rn() * 145); g.globalAlpha = 0.85;
      wrap(x, y, rx, (p, q) => { g.beginPath(); g.ellipse(p, q, rx, ry, a, 0, TAU); g.fill(); });
    }
  } else if (kind === 'brick') {
    // tuğla örgü (56 cm): 8 sıra × 2 tuğla (28 × 7 cm), her sıra yarım kayar; koyu derz, tuğla tonu hafif değişir
    g.fillStyle = gray(140); g.fillRect(0, 0, N, N);
    const R = 8, bh = N / R, bw = N / 2;
    for (let r = 0; r < R; r++) for (let c = -1; c < 2; c++) { const x = c * bw + (r & 1 ? bw / 2 : 0); g.fillStyle = gray(200 + rn() * 50); g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4); }
    const im = g.getImageData(0, 0, N, N), D = im.data;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = (y * N + x) * 4, n = 10 * (vn(x, y, 32, 32) - 0.5); D[k] += n; D[k + 1] += n; D[k + 2] += n; }
    g.putImageData(im, 0, 0);
  } else if (kind === 'rubble') {
    // moloz taş duvar (100 cm): 5 sırada farklı boyda yuvarlak köşeli taşlar, aralar koyu harç; taşlar kenarda sarar
    g.fillStyle = gray(110); g.fillRect(0, 0, N, N);
    const rows = 5, rh = N / rows;
    for (let r = 0; r < rows; r++) for (let x = rn() * 30, n = 0; x < N && n < 12; n++) {
      const sw0 = 30 + rn() * 44, sh = rh - 5 - rn() * 6, cx = x + sw0 / 2, cy = r * rh + rh / 2 + (rn() - 0.5) * 3, v = 170 + rn() * 70, pts = [];
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, c = Math.cos(a), s = Math.sin(a), j = 0.9 + rn() * 0.1; pts.push([Math.sign(c) * Math.pow(Math.abs(c), 0.55) * sw0 / 2 * j, Math.sign(s) * Math.pow(Math.abs(s), 0.55) * sh / 2 * j]); }
      g.fillStyle = gray(v); wrap(cx, cy, sw0, (a, b) => { g.beginPath(); pts.forEach(([px0, py0], i) => i ? g.lineTo(a + px0, b + py0) : g.moveTo(a + px0, b + py0)); g.closePath(); g.fill(); });
      x += sw0 + 4;
    }
  } else if (kind === 'tile') {
    // havuz mozaiği: 16 × 16 küçük karo + derz
    g.fillStyle = gray(165); g.fillRect(0, 0, N, N);
    const s = N / 16;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { g.fillStyle = gray(222 + rn() * 30); g.fillRect(i * s + 1, j * s + 1, s - 2, s - 2); }
  } else if (kind === 'rug') {
    // desenli halı: dış bordür, ince şerit, baklava ızgarası ve orta madalyon; üstüne ince dokuma
    const P0 = N * 0.07, B = N * 0.14;
    g.fillStyle = gray(232); g.fillRect(0, 0, N, N);
    g.fillStyle = gray(150); g.fillRect(0, 0, N, P0 * 1.4); g.fillRect(0, N - P0 * 1.4, N, P0 * 1.4); g.fillRect(0, 0, P0 * 1.4, N); g.fillRect(N - P0 * 1.4, 0, P0 * 1.4, N);
    g.strokeStyle = gray(245); g.lineWidth = 3; g.strokeRect(P0 * 0.7, P0 * 0.7, N - P0 * 1.4, N - P0 * 1.4);
    g.strokeStyle = gray(165); g.lineWidth = 2; g.strokeRect(B, B, N - 2 * B, N - 2 * B);
    g.fillStyle = gray(196);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const cx0 = B + (N - 2 * B) * (i + 0.5) / 5, cy0 = B + (N - 2 * B) * (j + 0.5) / 5, r = N * 0.035;
      g.beginPath(); g.moveTo(cx0, cy0 - r); g.lineTo(cx0 + r, cy0); g.lineTo(cx0, cy0 + r); g.lineTo(cx0 - r, cy0); g.closePath(); g.fill();
    }
    g.fillStyle = gray(140); g.beginPath(); g.ellipse(N / 2, N / 2, N * 0.2, N * 0.27, 0, 0, TAU); g.fill();
    g.fillStyle = gray(228); g.beginPath(); g.ellipse(N / 2, N / 2, N * 0.15, N * 0.21, 0, 0, TAU); g.fill();
    g.fillStyle = gray(120); g.beginPath(); g.moveTo(N / 2, N * 0.36); g.lineTo(N * 0.58, N / 2); g.lineTo(N / 2, N * 0.64); g.lineTo(N * 0.42, N / 2); g.closePath(); g.fill();
    const im = g.getImageData(0, 0, N, N), D = im.data;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = (y * N + x) * 4, f = ((x >> 1) + (y >> 1)) & 1 ? 0.93 : 1; D[k] *= f; D[k + 1] *= f; D[k + 2] *= f; }
    g.putImageData(im, 0, 0);
  } else if (kind === 'rooftile') {
    // kil kiremit (120 cm): 4 sıra × 4 oluklu kiremit; oluk gölgesi + her sıranın altında bindirme gölgesi, sıralar yarım kaydırılmaz
    px((x, y) => { const u = (x / N * 4) % 1, v = (y / N * 4) % 1; return 150 + 85 * Math.sin(Math.PI * u) - 70 * Math.pow(Math.max(0, v - 0.82) / 0.18, 1.5) + 12 * (vn(x, y, 8, 4) - 0.5) + 6 * (rn() - 0.5); });
  } else if (kind === 'shingle') {
    // asfalt şıngıl (100 cm): 4 sıra, sıra başına 3 dil, her sıra yarım dil kayar; dil araları ve sıra altı koyu, granül gürültü
    px((x, y) => { const row = Math.floor(y / N * 4), v = (y / N * 4) % 1, u = (x / N * 3 + row * 0.5) % 1, tone = lat[(row * 7 + Math.floor(x / N * 3 + row * 0.5)) % 128]; return 175 + 40 * tone - (u < 0.03 || u > 0.97 ? 90 : 0) - 60 * Math.pow(Math.max(0, v - 0.86) / 0.14, 1.4) + 26 * (rn() - 0.5); });
  } else if (kind === 'seam') {
    // kenet metal (180 cm): 4 dikiş (45 cm) eğim boyunca, dikişte parlak sırt + gölge; hafif fırçalama
    px((x, y) => { const u = (x / N * 4) % 1; return 214 + 9 * (vn(x, y, 64, 2) - 0.5) + (u < 0.035 ? 38 : u < 0.07 ? -55 : 0) - 10 * Math.sin(Math.PI * u); });
  } else if (kind === 'slate') {
    // arduvaz (96 cm): 4 sıra × 3 plaka, yarım kaydırılmış; plaka başına ton, ince yarıklar ve sıra altı gölge
    px((x, y) => { const row = Math.floor(y / N * 4), v = (y / N * 4) % 1, cu = x / N * 3 + (row & 1) * 0.5, u = cu % 1, tone = lat[(row * 13 + Math.floor(cu) * 5) % 128]; return 150 + 55 * tone + 14 * (vn(x, y, 24, 24) - 0.5) - (u < 0.025 || u > 0.975 ? 70 : 0) - 55 * Math.pow(Math.max(0, v - 0.88) / 0.12, 1.3); });
  } else if (kind === 'roofcon') {
    // beton teras (120 cm): 2 × 2 karo (60 cm) derz + bulutsu beton dokusu
    px((x, y) => { const u = (x / N * 2) % 1, v = (y / N * 2) % 1; return 212 + 18 * (vn(x, y, 10, 10) - 0.5) + 8 * (vn(x, y, 48, 48) - 0.5) - (u < 0.012 || v < 0.012 ? 60 : 0) + 6 * (rn() - 0.5); });
  }
  g.globalAlpha = 1;
  return (_surfCv[kind] = cv);
}
// paylaşılan doku: tür başına bir CanvasTexture (renk malzemede) ya da proje dokusu (tex:<id>); C.texs'e kaydedilir, build3D bırakır
function surfTexture(kind, C) {
  const id = texIdOf(kind), c0 = C.stex[kind];
  if (c0 && (!id || (TEX.get(id) && c0.image === TEX.get(id).img))) return c0; // önbellekte (#106)
  let t;
  if (id) { const e = TEX.get(id); if (!e || !e.ready) return null; t = new THREE.Texture(e.img); t.flipY = false; t.needsUpdate = true; }
  else t = new THREE.CanvasTexture(surfCanvas(kind));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.fpSurf = kind;
  C.stex[kind] = t; C.texs.push(t); return t;
}
// yüzey türünün malzemesi (CAD görünümü): tür + renk + saydamlık başına bir kez; m.userData.fk realLook'a türü taşır
function surfMat(kind, color, op, C) {
  const key = 'S|' + kind + '|' + color + '|' + (op || '');
  if (C.cache[key]) return C.cache[key];
  const id = texIdOf(kind), sp = SURF[kind] || (id ? [0.7, 0, 0.3, 0] : SURF.plastic);
  const map = surfTile(kind) ? surfTexture(kind, C) : null, tint = id && map ? 0xffffff : color, side = THREE.DoubleSide;
  const see = kind === 'glass' || kind === 'water' || op, tr = see ? { transparent: true, opacity: op || (kind === 'water' ? 0.72 : 0.35), depthWrite: !(kind === 'glass' || kind === 'water') } : {};
  let m;
  if (kind === 'ember') m = new THREE.MeshBasicMaterial({ color, side });     // köz: ışıktan bağımsız parlak
  else if (sp[3]) m = new THREE.MeshPhongMaterial({ color: tint, map, shininess: sp[3], specular: kind === 'chrome' ? 0xe5e9ee : kind === 'metal' ? 0x8f99a5 : sp[3] >= 80 ? 0x5a5a5a : 0x222222, side, ...tr });
  else m = new THREE.MeshLambertMaterial({ color: tint, map, side, ...tr });
  m.userData.fk = kind;
  C.cache[key] = m; if (C.made) C.made.push(m);
  return m;
}
// cm ölçekli UV'li birim geometri (dokulu türler için): ex / ey / ez = parçanın x / yükseklik / z boyu (cm).
// Ölçek mesh.scale'de kalır, yalnızca UV'ler desen tekrarına göre büyür; aynı tekrar oranları tek geometriyi paylaşır.
function surfGeo(type, ex, ey, ez, c, C) {
  const s = surfOf(c); if (!s) return null;
  const tl = surfTile(s.fk); if (!tl || !tl[0] || !tl[1]) return null;       // dokusuz ya da gerilen (halı) tür: birim UV
  const q = v => Math.max(0.125, Math.round(v * 8) / 8), [tu, tv] = tl;
  let S;
  if (type === 'box') S = [q(ez / tu), q(ey / tv), q(ex / tu), q(ez / tv), q(ex / tu), q(ey / tv)];       // yan (z, y) · üst (x, z) · ön (x, y)
  else if (type === 'cyl') S = [q(Math.PI * (ex + ez) / 2 / tu), q(ey / tv), q(ex / tu), q(ez / tv)];   // gövde (çevre, boy) · kapaklar
  else S = [q(Math.PI * (ex + ez) / 2 / tu), q(Math.PI * (ex + ey + ez) / 6 / tv)];
  const key = type + '|' + S.join(',');
  if (C.geo[key]) return C.geo[key];
  let geo;
  if (type === 'box') {
    geo = new THREE.BoxGeometry(1, 1, 1); const uv = geo.attributes.uv; // yüz sırası: +x, −x, +y, −y, +z, −z (4 köşe)
    for (let f = 0; f < 6; f++) { const su = f < 2 ? S[0] : f < 4 ? S[2] : S[4], sv = f < 2 ? S[1] : f < 4 ? S[3] : S[5]; for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); }
  } else if (type === 'cyl') {
    geo = new THREE.CylinderGeometry(1, 1, 1, 24); const uv = geo.attributes.uv, nT = 25 * 2; // gövde (24 + 1) × 2 köşe, sonra kapaklar
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (i < nT ? S[0] : S[2]), uv.getY(i) * (i < nT ? S[1] : S[3]));
  } else {
    geo = new THREE.SphereGeometry(1, 16, 12); const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * S[0], uv.getY(i) * S[1]);
  }
  (geo.userData || (geo.userData = {})).closed = true;
  C.geo[key] = geo; return geo;
}
// parça malzemesi (p.mat): eski türler (mat / parlak / metal / cam) eskisi gibi; #93 yüzey türleri ve proje dokuları (tex:<id>) surfMat'tan
function partMat(c, kind, mat, C) {
  if (!kind || kind === 'matte') return mat(c);
  if (kind === 'glass') return mat(c, 0.35);
  if (kind === 'mirror') return surfMat('chrome', c || '#dbeafe', 0, C);
  if (kind === 'gloss' || kind === 'metal') {
    const k = c + '|' + kind;
    if (!C.cache[k]) { C.cache[k] = new THREE.MeshPhongMaterial({ color: c, shininess: kind === 'metal' ? 90 : 45, specular: kind === 'metal' ? 0x9aa4b0 : 0x2a2a2a, side: THREE.DoubleSide }); if (C.made) C.made.push(C.cache[k]); }
    return C.cache[k];
  }
  return SURF[kind] || texIdOf(kind) ? surfMat(kind, c, 0, C) : mat(c);
}
// Katalog kimliğine göre parametrik mobilya: ölçüler o.w/d/h'den türetilir
// çatı 3B: her yüz kendi düzleminde üçgenlenir (dışbükey olmayan yüzler de), tek bir BufferGeometry
// kaplamanın varsayılan rengi: kullanıcı rengi değiştirmediyse kaplama seçilince renk de gelir
const ROOF_MAT_COL = { tile: '#b45309', shingle: '#57534e', metal: '#64748b', slate: '#475569', concrete: '#a8a29e', none: '#b45309' };
const ROOF_SURF = { tile: 'rooftile', shingle: 'shingle', metal: 'seam', slate: 'slate', concrete: 'roofcon' }; // kaplama → yüzey türü (#115)
// çatı yüzünün (Newell) normali: [nx, ny, nz], z yukarı
function roofFaceN(f) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
  return [nx, ny, nz];
}
// çatı açıklıkları (void type 'roof'): plan çokgenleri (çatının yerel cm'i) eğimli / yatay yüzlerden kesilir, dikey yüzler kalır.
// Dışbükey yüzde açıklık yüze kırpılır (mahyayı aşan açıklık iki yüzü de deler); içbükey yüzde (IFC çatısı) yalnızca tamamen içindeyse.
// Delik 0.3 cm içe çekilir ki yüz kenarına değmesin (earcut). Açıklık çevresine üst ile alt yüz arasında dikey kasa (lining) eklenir.
// Dönüş: { faces: [[yüz, delikler]], lining: [dörtgen] } (noktalar [x, y, z])
function roofCut(faces, holes) {
  const res = [], tops = [], area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
  const inPl = (x, y, pl) => pointInPoly({ x, y }, pl.map(q => ({ x: q[0], y: q[1] })));
  for (const f of faces) {
    const [nx, ny, nz] = roofFaceN(f), nl = Math.hypot(nx, ny, nz) || 1, hs = [];
    if (holes.length && Math.abs(nz) / nl > 0.05) {
      const pl = f.map(p => [p[0], p[1]]), sg = Math.sign(area(pl)) || 1, zAt = (x, y) => f[0][2] - (nx * (x - f[0][0]) + ny * (y - f[0][1])) / nz;
      let cv = true; for (let i = 0; i < pl.length && cv; i++) { const a = pl[i], b = pl[(i + 1) % pl.length], c = pl[(i + 2) % pl.length]; if (sg * ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) < -1e-6) cv = false; }
      for (const h of holes) {
        let c = h.map(q => [q.x, q.y]);
        if (cv) for (let i = 0; i < pl.length && c.length >= 3; i++) { const p = pl[i], q = pl[(i + 1) % pl.length], A = (q[1] - p[1]) * sg, B = -(q[0] - p[0]) * sg; c = roofClip(c, A, B, -(A * p[0] + B * p[1])); }
        else if (!c.every(q => inPl(q[0], q[1], pl))) continue;
        if (c.length < 3 || Math.abs(area(c)) < 1) continue;
        const cx = c.reduce((s, q) => s + q[0], 0) / c.length, cy = c.reduce((s, q) => s + q[1], 0) / c.length;
        hs.push(c.map(([x, y]) => { const d = Math.hypot(cx - x, cy - y) || 1, k = Math.min(0.3, d / 2) / d, px = x + (cx - x) * k, py = y + (cy - y) * k; return [px, py, zAt(px, py)]; }));
      }
      tops.push({ pl, zAt });
    }
    res.push([f, hs]);
  }
  const lining = [], span = (x, y) => { let lo = Infinity, hi = -Infinity; for (const t of tops) if (inPl(x, y, t.pl)) { const z = t.zAt(x, y); lo = Math.min(lo, z); hi = Math.max(hi, z); } return hi - lo > 0.5 ? [lo, hi] : null; };
  for (const h of holes) for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 10));
    for (let k = 0; k < n; k++) {
      const x0 = a.x + (b.x - a.x) * k / n, y0 = a.y + (b.y - a.y) * k / n, x1 = a.x + (b.x - a.x) * (k + 1) / n, y1 = a.y + (b.y - a.y) * (k + 1) / n, s0 = span(x0, y0), s1 = span(x1, y1);
      if (s0 && s1) lining.push([[x0, y0, s0[0]], [x1, y1, s1[0]], [x1, y1, s1[1]], [x0, y0, s0[1]]]);
    }
  }
  return { faces: res, lining };
}
// dünya çokgenini eşyanın yerel cm'ine (dönüş geri alınır): furnCorners'ın tersi
function roofLocalPts(o, pts) { const r = (o.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return pts.map(p => { const dx = p.x - o.x, dy = p.y - o.y; return { x: dx * c + dy * s, y: -dx * s + dy * c }; }); }
function roof3D(g, o, C) {
  const cOn = typeof hasComp === 'function' && hasComp(o), cTop = cOn ? o.comp[0] : null, cBot = cOn ? o.comp[o.comp.length - 1] : null;
  const pos = [], uv = [], bPos = [], kind = isParamRoof(o) ? ROOF_SURF[roofP(o).mat] : null, tl = kind ? surfTile(kind) : null;
  const holes = (C.roofVoids || []).map(v => roofLocalPts(o, v.pts)), cut = roofCut(roofFaces(o), holes);
  for (const [f0, hs] of [...cut.faces, ...cut.lining.map(q => [q, []])]) {
    // baskın normal eksenine izdüşür, ShapeUtils ile üçgenle (çatı açıklıkları delik olarak)
    const [nx, ny, nz] = roofFaceN(f0), f = hs.length ? f0.concat(...hs) : f0;
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), [i0, i1] = az >= ax && az >= ay ? [0, 1] : ax >= ay ? [1, 2] : [0, 2];
    const v2 = p => new THREE.Vector2(p[i0], p[i1]);
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(f0.map(v2), hs.map(h => h.map(v2))); } catch (e) { tris = []; }
    if (!tris.length && !hs.length) for (let i = 1; i + 1 < f0.length; i++) tris.push([0, i, i + 1]);
    const isBot = cOn && nz < -0.05;
    // UV (cm / desen tekrarı): u yüzün yatay doğrultusu (saçağa paralel), v eğim boyunca yukarı; yatay yüzde plan x / y
    const nl = Math.hypot(nx, ny, nz) || 1, hx = Math.hypot(nx, ny) / nl < 1e-3 ? [1, 0, 0] : [-ny / Math.hypot(nx, ny), nx / Math.hypot(nx, ny), 0];
    let sv = [ny * hx[2] - nz * hx[1], nz * hx[0] - nx * hx[2], nx * hx[1] - ny * hx[0]].map(v => v / nl); if (Math.hypot(nx, ny) / nl < 1e-3) sv = [0, -1, 0]; else if (sv[2] < 0) sv = sv.map(v => -v);
    for (const t of tris) for (const k of t) {
      const p = f[k];
      if (isBot) { bPos.push(p[0], p[2], p[1]); }
      else { pos.push(p[0], p[2], p[1]); if (tl) uv.push((p[0] * hx[0] + p[1] * hx[1]) / tl[0], (p[0] * sv[0] + p[1] * sv[1] + p[2] * sv[2]) / tl[1]); } // plan (x, y) → Three (x, z); z → yukarı
    }
  }
  const topCol = (cTop && compLayerCol(cTop)) || o.color || '#b45309';
  if (pos.length) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (tl) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, C.mat(kind ? sf(kind, topCol) : topCol)); m.castShadow = m.receiveShadow = true; g.add(m);
  }
  if (bPos.length) {
    const bGeo = new THREE.BufferGeometry(); bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3)); bGeo.computeVertexNormals();
    const bm = new THREE.Mesh(bGeo, C.mat(compLayerCol(cBot))); bm.castShadow = bm.receiveShadow = true; g.add(bm);
  }
}
function furn3D(g, o, C) {
  if (Array.isArray(o.parts) && o.parts.length) return parts3D(g, o, C); // çok parçalı mobilya (parts şeması v1)
  const gm = o.mdl && modelOf(o); if (gm) return model3D(g, o, C, gm); // içe aktarılan 3B model (js/gltf.js)
  const { box, cyl, sph } = C, ed = C.det;
  const w = o.w, d = o.d, h = o.h, col = o.color || '#cbd5e1';
  const sh = t => shade(col, t);
  // alt parça yüzeyleri (#93): sf(tür, renk) ahşap / kumaş / taş / krom … seçer; etiketsiz dizgi renkler öğenin varsayılan türünü (FURN_SURF) alır
  const dk = FURN_SURF[o.type], T = c => typeof c === 'string' && dk ? sf(dk, c) : c;
  const W = c => sf('wood', c), FB = c => sf('fabric', c), MT = c => sf('metal', c), PC = c => sf('ceramic', c), PL = c => sf('plastic', c), ST = c => sf('stone', c);
  const wood = '#b08968', woodD = '#8a6a4f', metal = MT('#a9b4c0'), steel = MT('#8e9aa8'), chrome = sf('chrome', '#d6dbe1');
  const white = '#f8fafc', dark = PL('#374151'), glass = 0x9fd3ee, GLS = sf('glass', 0x9fd3ee), rubber = sf('rubber', '#1f2937');
  // b: merkez y; bb: taban y
  const b = (bw, bh, bd, c, x, y, z, ry = 0, op, e) => box(g, bw, bh, bd, T(c), x, y, z, ry, op, e === undefined ? 0 : e);
  const bb = (bw, bh, bd, c, x, y0, z, ry = 0, e) => b(bw, bh, bd, c, x, y0 + bh / 2, z, ry, 0, e);
  const cy = (r, hh, c, x, y0, z, seg = 18, rz) => cyl(g, r, hh, T(c), x, y0 + hh / 2, z, seg, 0, rz);               // tabanı y0'da dik silindir
  const cx = (r, len, c, x, y, z, op) => { const m = cyl(g, r, len, T(c), x, y, z, 16, op); m.rotation.z = Math.PI / 2; return m; }; // x boyunca yatık
  const cz = (r, len, c, x, y, z, op) => { const m = cyl(g, r, len, T(c), x, y, z, 16, op); m.rotation.x = Math.PI / 2; return m; }; // derinlik (z) boyunca yatık
  const tilt = (m, a) => { m.rotation.order = 'YZX'; m.rotation.x = a; return m; }; // x ekseninde eğ (+: üstü öne); YZX = parça şemasının sırası
  // batarya: taban + gövde + kuğu boynu kol + ağız (+ kol); reach = ağzın uzanması, ax = uzanma ekseni
  const faucet = (x, y0, z, ht, reach, ax = 'z') => {
    cy(2.2, 2, chrome, x, y0, z, 14);
    cy(1.3, ht, chrome, x, y0 + 2, z, 12);
    const tx = ax === 'x' ? x + reach : x, tz = ax === 'z' ? z + reach : z;
    if (ax === 'x') cx(1.2, reach, chrome, x + reach / 2, y0 + 2 + ht, z); else cz(1.2, reach, chrome, x, y0 + 2 + ht, z + reach / 2);
    cy(1.1, 5, chrome, tx, y0 + ht - 3, tz, 10);
    if (ed) bb(ax === 'x' ? 1.4 : 6, 1.4, ax === 'x' ? 6 : 1.4, chrome, ax === 'x' ? x : x + 3.5, y0 + 2 + ht * 0.45, ax === 'x' ? z + 3.5 : z);
  };
  // delikli tabla: [x0, x1] × [z0, z1] tabla, aynı z aralığında artan sırada delikler [[hx0, hx1], …]; üst yüz top, kalınlık t
  const slabHoles = (x0, x1, z0, z1, top, t, c, holes, hz0, hz1) => {
    const piece = (a, e, c0, c1) => { if (e - a > 0.2 && c1 - c0 > 0.2) bb(e - a, t, c1 - c0, c, (a + e) / 2, top - t, (c0 + c1) / 2, 0, ed); };
    piece(x0, x1, z0, hz0); piece(x0, x1, hz1, z1);
    let p = x0; for (const [a, e] of holes) { piece(p, a, hz0, hz1); p = e; } piece(p, x1, hz0, hz1);
  };
  // gömme hazne: delik çevresinde 4 cidar + taban (dışarıdan da görünür); cidarlar tablanın biraz içinde ve altında, yüzeyler titremez
  const cavity = (hx0, hx1, hz0, hz1, top, depth, c, tw = 1) => {
    const yb = top - depth, mx = (hx0 + hx1) / 2, mz = (hz0 + hz1) / 2, iw = hx1 - hx0 - 0.3, id = hz1 - hz0 - 0.3;
    bb(iw + 2 * tw, tw, id + 2 * tw, c, mx, yb - tw, mz);
    for (const s of [-1, 1]) { bb(tw, depth - 0.3, id + 2 * tw, c, mx + s * (iw / 2 + tw / 2), yb, mz); bb(iw, depth - 0.3, tw, c, mx, yb, mz + s * (id / 2 + tw / 2)); }
    return yb;
  };
  // alt dolap önleri: n modül; drawer ise her modülün üstünde çekmece; araları 0,4 cm derz, kulplar krom
  const fronts = (x0, x1, y0, y1, zf, n, drawer, c) => {
    const mw = (x1 - x0) / n, gap = 0.4, dh = drawer ? (y1 - y0) * 0.24 : 0;
    for (let i = 0; i < n; i++) {
      const mx = x0 + (i + 0.5) * mw;
      if (drawer) { bb(mw - gap, dh - gap, 1.8, c, mx, y1 - dh, zf + 0.9); if (ed) bb(Math.min(16, mw * 0.4), 1.2, 1.8, chrome, mx, y1 - dh / 2 - 0.6, zf + 2.6); }
      bb(mw - gap, y1 - y0 - dh - gap, 1.8, c, mx, y0, zf + 0.9, 0, ed);
      if (ed) { const ph = Math.min(14, (y1 - y0 - dh) * 0.3), hx = n === 1 || i % 2 === 0 ? mx + mw / 2 - 5 : mx - mw / 2 + 5; bb(1.2, ph, 1.8, chrome, hx, y1 - dh - 4 - ph, zf + 2.6); }
    }
  };
  // açık kasa: iki yan + arka + taban (lavabo / evye altı; hazne içine sarkar), ön yüz zf'de
  const carcass = (x0, x1, y0, y1, z0, zf, c) => {
    const cw = x1 - x0, mx = (x0 + x1) / 2, dz = zf - z0;
    for (const s of [-1, 1]) bb(1.8, y1 - y0, dz, c, mx + s * (cw / 2 - 0.9), y0, z0 + dz / 2, 0, ed);
    bb(cw - 3.6, y1 - y0, 1.2, c, mx, y0, z0 + 0.6); bb(cw - 3.6, 1.8, dz - 1.2, c, mx, y0, z0 + 0.6 + dz / 2);
  };
  if (o.k === 'roof') { roof3D(g, o, C); return; }
  switch (o.k === 'ramp' ? 'ramp' : o.type) { // rampa 2B gibi k ile seçilir (#58)
    case 'sofa3': case 'sofa2': case 'armchair': {
      // kanepe (#93): ahşap ayaklar, döşemeli taban, kollar + rulo, oturma ve eğik sırt minderleri, kırlentler
      const n = Math.max(1, Math.round(w / 75)), legH = Math.min(12, h * 0.12), aw = clamp(w * 0.09, 10, 20), iw = w - 2 * aw;
      const up = FB(sh(-0.04)), seatY = legH + h * 0.2, armTop = h * 0.62;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cy(1.8, legH, W(woodD), sx * (w / 2 - 6), 0, sz * (d / 2 - 6), 10);
      bb(w, h * 0.2, d * 0.96, FB(sh(-0.16)), 0, legH, 0, 0, ed);
      bb(w, h - seatY, d * 0.2, up, 0, seatY, -d / 2 + d * 0.1, 0, ed);
      for (const sx of [-1, 1]) {
        bb(aw, armTop - seatY - (ed ? aw * 0.35 : 0), d * 0.9, up, sx * (w / 2 - aw / 2), seatY, d * 0.03, 0, ed);
        if (ed) cz(aw * 0.55, d * 0.9, up, sx * (w / 2 - aw / 2), armTop - aw * 0.55, d * 0.03);
      }
      const cw = iw / n;
      for (let i = 0; i < n; i++) {
        const x = -iw / 2 + (i + 0.5) * cw;
        bb(cw - 1, h * 0.15, d * 0.66, FB(sh(0.08)), x, seatY, d * 0.1, 0, ed && i === 0);
        if (ed) tilt(bb(cw - 2, h * 0.36, d * 0.16, FB(sh(0.12)), x, seatY + h * 0.14, -d * 0.24), -0.16);
      }
      if (ed && n > 1) for (const sx of [-1, 1]) tilt(bb(h * 0.34, h * 0.34, 10, FB(mixHex(col, '#f59e0b', 0.35)), sx * (iw / 2 - h * 0.2), seatY + h * 0.15, -d * 0.12, sx * 0.35), -0.25);
      break;
    }
    case 'chair': {
      // sandalye: arka ayaklar sırt dikmesine uzanır, kasnaklar, döşemeli oturak, iki sırt latası
      const t = Math.max(2.5, w * 0.07), seat = h * 0.46, lw = W(woodD), x0 = w / 2 - t / 2 - w * 0.03, z0 = d / 2 - t / 2 - d * 0.03;
      for (const sx of [-1, 1]) { bb(t, seat, t, lw, sx * x0, 0, z0); bb(t, h * 1.06, t, lw, sx * x0, 0, -z0); }
      bb(w * 0.94, h * 0.06, d * 0.92, W(col), 0, seat, 0, 0, ed);
      if (ed) {
        bb(w * 0.84, h * 0.05, d * 0.78, FB(mixHex(col, '#475569', 0.55)), 0, seat + h * 0.06, d * 0.03);
        for (const sx of [-1, 1]) bb(2, h * 0.1, 2 * z0 - t, lw, sx * x0, seat - h * 0.1, 0);
        bb(2 * x0 - t, h * 0.1, 2, lw, 0, seat - h * 0.1, z0);
      }
      bb(w * 0.86, h * 0.14, 2.5, W(col), 0, h * 0.9, -z0, 0, ed);
      bb(w * 0.86, h * 0.08, 2, W(col), 0, h * 0.68, -z0);
      break;
    }
    case 'ochair': {
      // ofis koltuğu: 5 kollu ayak + tekerlekler, gazlı amortisör, mekanizma, kabuk + minder, eğik sırt, kolçaklar
      const shell = PL('#1f2937'), base = PL('#111827'), seatY = h * 0.45, L = w * 0.44;
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2;
        bb(L, 3, 4.5, base, Math.cos(a) * L / 2, 3.5, Math.sin(a) * L / 2, -a);
        if (ed) sph(g, 2.6, rubber, Math.cos(a) * L * 0.95, 2.6, Math.sin(a) * L * 0.95);
      }
      cy(5, 6, base, 0, 3, 0, 16);
      cy(2.4, seatY - 12, chrome, 0, 6, 0, 12);
      bb(w * 0.3, 4, d * 0.3, base, 0, seatY - 6, 0);
      bb(w * 0.82, 3, d * 0.78, shell, 0, seatY - 2, 0);
      bb(w * 0.8, h * 0.07, d * 0.74, FB(col), 0, seatY + 1, 0, 0, ed);
      tilt(bb(w * 0.74, h - seatY - 10, 5, FB(sh(-0.1)), 0, seatY + 8, -d * 0.36, 0, ed), -0.12);
      if (ed) bb(5, h * 0.3, 3, shell, 0, seatY - 2, -d * 0.4);
      for (const sx of [-1, 1]) { bb(3, h * 0.2, 4, shell, sx * w * 0.38, seatY, d * 0.02); bb(5, 2.5, d * 0.36, base, sx * w * 0.38, seatY + h * 0.2, d * 0.02); }
      break;
    }
    case 'coffee': case 'table4': case 'table6': case 'table_o': case 'desk': case 'meet': case 'vanity': {
      const top = Math.max(3, Math.min(5, h * 0.07)), tw = W(col), lg = W(sh(-0.18));
      bb(w, top, d, tw, 0, h - top, 0, 0, ed);
      if (o.type === 'meet' || w > 220) {
        // toplantı masası: iki panel ayak + taban, bağlantı kirişi, kablo kanalı ve tabla üstü priz kapağı
        for (const sx of [-1, 1]) { bb(w * 0.05, h - top - 4, d * 0.7, lg, sx * w * 0.32, 4, 0); bb(w * 0.08, 4, d * 0.82, lg, sx * w * 0.32, 0, 0); }
        if (ed) { bb(w * 0.64, 6, 3, lg, 0, h * 0.35, 0); bb(w * 0.3, 4, d * 0.2, MT('#4b5563'), 0, h - top - 4, 0); bb(14, 0.6, 9, PL('#111827'), 0, h, 0); }
      } else {
        const t = Math.max(4, Math.min(7, w * 0.05)), ix = w / 2 - t * 1.6, iz = d / 2 - t * 1.6, ah = h * 0.1;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(t, h - top, t, lg, sx * ix, 0, sz * iz);
        if (ed) {
          for (const sx of [-1, 1]) bb(2.5, ah, 2 * iz - t, lg, sx * ix, h - top - ah, 0);
          for (const sz of [-1, 1]) bb(2 * ix - t, ah, 2.5, lg, 0, h - top - ah, sz * iz);
          if (o.type === 'coffee') bb(2 * ix + t, 2, 2 * iz + t, tw, 0, h * 0.18, 0);
        }
      }
      if (o.type === 'desk') {
        // çekmeceli keson (sağda) + ön çekmeceler + kulplar, arkada etek paneli
        const pw = Math.min(42, w * 0.3), px = w / 2 - pw / 2 - 2, ph = h - top, dh = (ph - 4) / 3;
        bb(pw, ph - 2, d * 0.86, W(sh(-0.05)), px, 2, 0, 0, ed);
        for (let i = 0; i < 3; i++) { bb(pw - 1, dh - 0.6, 1.8, W(sh(0.06)), px, 3 + i * dh, d * 0.43 + 0.9); if (ed) bb(10, 1.2, 1.8, chrome, px, 3 + i * dh + dh * 0.7, d * 0.43 + 2.6); }
        if (ed) bb(w - pw - 14, h * 0.4, 1.8, tw, -pw / 2 - 4, h * 0.3, -d * 0.4);
      }
      if (o.type === 'vanity') {
        // makyaj masası: iki sığ çekmece, masa üstü ayna (çerçeve + ayak), önde tabure
        for (const sx of [-1, 1]) { bb(w * 0.4, h * 0.12, 1.8, W(sh(0.06)), sx * w * 0.22, h - top - h * 0.13, d / 2 - 1); if (ed) bb(8, 1.2, 1.6, chrome, sx * w * 0.22, h - top - h * 0.07, d / 2 + 0.6); }
        bb(w * 0.5, h * 0.62, 2.5, W(sh(-0.1)), 0, h + 3, -d / 2 + 5, 0, ed);
        { const mg = bb(w * 0.44, h * 0.55, 0.5, sf('chrome', '#dbeafe'), 0, h + 3 + h * 0.035, -d / 2 + 6.5); if (mg && mg.userData) mg.userData.fpMirror = 1; } // düzlemsel yansıma (mirrors3D)
        bb(w * 0.18, 3, 14, W(sh(-0.1)), 0, h, -d / 2 + 8);
        if (ed) { cy(w * 0.17, h * 0.5, W(sh(-0.18)), 0, 0, d * 0.3, 18); cy(w * 0.18, h * 0.06, FB(mixHex(col, '#be185d', 0.35)), 0, h * 0.5, d * 0.3, 18); }
      }
      break;
    }
    case 'deskL': {
      // L masa: arkada ana tabla + solda dönüş kanadı; yan panel ayaklar, dönüş ucunda çekmeceli keson, etek paneli
      const top = Math.max(3, Math.min(5, h * 0.07)), tw = W(col), lg = W(sh(-0.18)), dm = Math.min(75, d * 0.5), wr = Math.min(70, w * 0.4), ph = h - top;
      bb(w, top, dm, tw, 0, ph, -d / 2 + dm / 2, 0, ed);
      bb(wr, top, d - dm, tw, -w / 2 + wr / 2, ph, -d / 2 + dm + (d - dm) / 2, 0, ed);
      bb(3, ph, dm * 0.9, lg, w / 2 - 2, 0, -d / 2 + dm / 2);
      bb(3, ph, dm * 0.9, lg, -w / 2 + 2, 0, -d / 2 + dm / 2);
      const pd = Math.min(50, (d - dm) * 0.8), pz = d / 2 - pd / 2 - 1, dh = (ph - 4) / 3;
      bb(wr - 2, ph, pd, W(sh(-0.05)), -w / 2 + wr / 2, 0, pz, 0, ed);
      for (let i = 0; i < 3; i++) {
        bb(1.8, dh - 0.6, pd - 2, W(sh(0.06)), -w / 2 + wr - 1 + 0.9, 2 + i * dh, pz);
        if (ed) bb(1.8, 1.2, 10, chrome, -w / 2 + wr + 1.6, 2 + i * dh + dh * 0.7, pz);
      }
      if (ed) bb(w - wr - 8, h * 0.42, 1.8, tw, wr / 2, h * 0.3, -d / 2 + 3);
      break;
    }
    case 'deskPC': {
      // bilgisayarlı masa: çelik T ayaklar + kiriş, tabla, kablo tavası, masa matı; kollu ana monitör + dikey yan monitör (ekranlar ember = ışıklı; Basic malzeme sRGB çevrilmez → renkler doğrusal uzayda koyu yazılır),
      // camlı oyun kasası (çerçeve, anakart, ekran kartı + RGB, ön fanlar), mekanik klavye + bilek desteği, mouse, ışık çubuğu + webcam
      const L2 = deskPCLayout(o), top = 3, ph = h - top, fr = MT('#3a4250'), blk = PL('#151922'), cas = PL('#1a1f29'), scr = c => sf('ember', c), rgb = '#1a9187';
      bb(w, top, d, W(col), 0, ph, 0, 0, ed);
      const lx = w / 2 - Math.min(10, w * 0.06);
      for (const sx of [-1, 1]) { bb(6, ph - 3, 8, fr, sx * lx, 3, 0); bb(8, 3, d * 0.85, MT('#424b59'), sx * lx, 0, 0); }
      bb(2 * lx - 6, 5, 6, fr, 0, ph - 5, 0);
      if (ed) bb(w * 0.6, 6, 12, MT('#1d222b'), -w * 0.08, ph - 12, -d / 2 + 10);
      // masa matı: klavye + mouse altında
      bb(Math.min(w * 0.6, 84), 0.4, Math.min(34, d * 0.42), FB('#181d26'), L2.kx + 8, h, L2.kz + 2);
      // monitörler: kol direği + VESA çubuğu; ana monitör yatay, yan monitör dikey ve kullanıcıya dönük
      const mH = L2.mw * 0.58, y0 = h + 12, yc = y0 + mH / 2, armX = L2.side ? L2.mx - L2.mw / 2 - 1 : L2.mx, pz = -d / 2 + 5;
      cy(2.1, yc - h, fr, armX, h, pz, 12);
      if (ed) {
        bb(9, 4, 8, fr, armX, h, pz);
        bb(4, 3, L2.mz - 3 - pz, fr, armX, yc - 1.5, (pz + L2.mz - 3) / 2);
        bb((L2.side ? L2.mx - L2.sx : 4) + 4, 3, 2, fr, L2.side ? (L2.mx + L2.sx) / 2 : L2.mx, yc - 1.5, L2.mz - 2.5);
      }
      bb(L2.mw, mH, 3, blk, L2.mx, y0, L2.mz, 0, ed);
      bb(L2.mw - 2.4, mH - 2.6, 0.3, scr('#030a14'), L2.mx, y0 + 1.3, L2.mz + 1.6);
      if (ed) {
        // ekranda kod satırları, üstte ışık çubuğu + webcam
        [[rgb, 0.42, 0.78], ['#243a99', 0.55, 0.66], ['#de4221', 0.3, 0.54]].forEach(([c, f, v]) => bb(L2.mw * f, 0.8, 0.12, scr(c), L2.mx - L2.mw * (0.4 - f / 2), y0 + mH * v, L2.mz + 1.8));
        bb(L2.mw * 0.68, 1.4, 2.4, MT('#2f3744'), L2.mx, y0 + mH, L2.mz + 0.4);
        bb(8, 2.4, 3, blk, L2.mx, y0 + mH + 1.4, L2.mz + 0.3);
      }
      if (L2.side) {
        const a = 0.35, sH = 46, sy = yc - sH / 2;
        bb(26, sH, 3, blk, L2.sx, sy, L2.mz + 2, a, ed);
        bb(23.6, sH - 2.6, 0.3, scr('#020812'), L2.sx + Math.sin(a) * 1.6, sy + 1.3, L2.mz + 2 + Math.cos(a) * 1.6, a);
      }
      // kasa: tabanda + tepede plakalar, sağ yan, arka, file ön (kumaş), sol temperli cam; içi camdan görünür
      const { tw, td, tx, tz } = L2, TH = 48;
      if (ed) {
        for (const yy of [h, h + TH - 1.5]) bb(tw, 1.5, td, cas, tx, yy, tz);
        bb(1.5, TH - 3, td - 3, cas, tx + tw / 2 - 0.75, h + 1.5, tz);
        bb(tw - 1.5, TH - 3, 1.5, cas, tx, h + 1.5, tz - td / 2 + 0.75);
        b(0.4, TH - 3, td - 3, sf('glass', '#4a6a82'), tx - tw / 2 + 0.3, h + TH / 2, tz, 0, 0.3);
        bb(0.8, TH * 0.66, td * 0.62, PL('#1e2d3b'), tx + tw / 2 - 2.2, h + TH * 0.24, tz - 3);
        bb(tw * 0.62, 5, td * 0.6, MT('#384254'), tx + 2, h + TH * 0.36, tz - 2);
        bb(0.4, 1, td * 0.5, scr(rgb), tx - tw * 0.31 + 1.8, h + TH * 0.36 + 3, tz - 2);
        bb(4, 12, 1.5, scr('#243a99'), tx + tw / 2 - 4, h + TH * 0.62, tz - 6);
        for (let i = 0; i < 3; i++) cz(5.6, 0.8, scr(i % 2 ? rgb : '#162264'), tx, h + TH * (0.2 + i * 0.29), tz + td / 2 - 2.6);
      } else bb(tw, TH, td - 1.5, cas, tx, h, tz - 0.75);
      bb(tw, TH, 1.5, FB('#11151d'), tx, h, tz + td / 2 - 0.75);
      // klavye + bilek desteği + mouse
      bb(33, 2, 11.5, MT('#252c38'), L2.kx, h + 0.4, L2.kz);
      if (ed) {
        bb(30.5, 0.8, 9, PL('#525d70'), L2.kx, h + 2.4, L2.kz);
        bb(5.5, 0.9, 3.8, scr(rgb), L2.kx - 10, h + 2.5, L2.kz - 1);
        bb(33, 1.5, 6, FB('#1e232d'), L2.kx, h + 0.4, L2.kz + 9.5);
      }
      sph(g, 3.3, PL('#2b3340'), L2.kx + 26, h + 1.8, L2.kz + 1, 1, 0.5, 1.7);
      break;
    }
    case 'bed1': case 'bed2': case 'bedK': {
      // yatak: ahşap karyola + ayaklar, şilte, sarkan yorgan + dönük çarşaf bandı, iki sıra yastık, döşemeli başlık, ayak tahtası
      const legH = h * 0.14, fr = h * 0.26, frame = W(woodD), matY = legH + fr * 0.55, matH = h * 0.36, mTop = matY + matH;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(5, legH, 5, frame, sx * (w / 2 - 4), 0, sz * (d / 2 - 4));
      bb(w, fr, d, frame, 0, legH, 0, 0, ed);
      bb(w * 0.95, matH, d * 0.93, FB(white), 0, matY, d * 0.02, 0, ed);
      bb(w * 0.99, h * 0.07, d * 0.66, FB(sh(0.06)), 0, mTop, d * 0.15, 0, ed);
      if (ed) {
        for (const sx of [-1, 1]) bb(1.2, matH * 0.8, d * 0.66, FB(sh(0.02)), sx * (w * 0.495 + 0.6), mTop - matH * 0.8, d * 0.15);
        bb(w * 0.99, h * 0.09, d * 0.09, FB('#ffffff'), 0, mTop, -d * 0.135);
      }
      const np = w > 120 ? 2 : 1, pw = w * 0.9 / np;
      for (let i = 0; i < np; i++) {
        const x = (i - (np - 1) / 2) * pw;
        bb(pw * 0.9, h * 0.18, d * 0.14, FB('#ffffff'), x, mTop, -d * 0.37, 0, ed);
        if (ed) tilt(bb(pw * 0.68, h * 0.15, d * 0.07, FB(sh(-0.12)), x, mTop + 1, -d * 0.27), -0.3);
      }
      bb(w + 6, h * 2, 6, frame, 0, 0, -d / 2 + 3, 0, ed);
      if (ed) { bb(w * 0.84, h * 0.9, 3, FB(mixHex(col, '#64748b', 0.4)), 0, h * 0.98, -d / 2 + 7.5); bb(w + 2, h * 0.7, 4, frame, 0, 0, d / 2 - 2); }
      break;
    }
    case 'bunk': {
      // ranza: 4 köşe dikmesi, iki kat karyola + şilte + yorgan + yastık, baş / ayak tahtaları, üst katta korkuluk, yanda merdiven
      const pw = 5.5, frame = W(woodD), lo = h * 0.08, hi = h * 0.56, ft = 10, mt = Math.min(14, h * 0.09), iw = w - 2 * pw, idp = d - 2 * pw;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(pw, h, pw, frame, sx * (w / 2 - pw / 2), 0, sz * (d / 2 - pw / 2), 0, ed);
      for (const y of [lo, hi]) {
        bb(w, ft, idp, frame, 0, y, 0, 0, ed);
        bb(iw - 1, mt, idp - 2, FB(white), 0, y + ft, 0);
        bb(iw, 3, idp * 0.6, FB(col), 0, y + ft + mt, idp * 0.18);
        if (ed) bb(iw * 0.7, 9, 28, FB('#ffffff'), 0, y + ft + mt, -idp / 2 + 18);
      }
      bb(iw, h * 0.22, 3, frame, 0, lo + ft, -d / 2 + pw / 2);
      for (const sz of [-1, 1]) bb(iw, h * 0.18, 3, frame, 0, hi + ft + mt, sz * (d / 2 - pw / 2));
      const gy = hi + ft + mt + 12, lz1 = d / 2 - pw - 4, lz0 = lz1 - 40;
      bb(3.5, 6, idp, frame, -(w / 2 - pw / 2), gy, 0);
      bb(3.5, 6, lz0 - (-d / 2 + pw), frame, w / 2 - pw / 2, gy, (lz0 - d / 2 + pw) / 2);
      for (const z of [lz0, lz1]) bb(3.5, hi + ft + mt + 8, 5, frame, w / 2 + 2, 0, z);
      if (ed) for (let i = 1; i <= 4; i++) cz(1.6, lz1 - lz0, W(wood), w / 2 + 2, (hi + ft) * i / 4.5, (lz0 + lz1) / 2);
      break;
    }
    case 'crib': {
      // bebek yatağı: köşe dikmeleri, alçak taban + şilte, dolu baş / ayak panelleri, uzun yanlarda üst / alt kayıt + çıtalar
      const pw = 4.5, fr = W(col), deck = h * 0.3, rail = 3.5, iw = w - 2 * pw, idp = d - 2 * pw;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(pw, h, pw, fr, sx * (w / 2 - pw / 2), 0, sz * (d / 2 - pw / 2), 0, ed);
      bb(iw, 3, idp, fr, 0, deck, 0);
      bb(iw - 1, 10, idp - 1, FB(white), 0, deck + 3, 0);
      if (ed) bb(iw - 2, 2, idp * 0.4, FB(mixHex(col, '#ffffff', 0.4)), 0, deck + 13, idp * 0.2);
      for (const sz of [-1, 1]) bb(iw, h - deck - 8, 2.5, fr, 0, deck, sz * (d / 2 - pw / 2), 0, ed);
      for (const sx of [-1, 1]) {
        const x = sx * (w / 2 - pw / 2);
        bb(rail, rail, idp, fr, x, h - rail, 0); bb(rail, rail, idp, fr, x, deck, 0);
        if (ed) { const n = clamp(Math.round(idp / 9), 4, 16); for (let i = 0; i < n; i++) bb(2, h - deck - 2 * rail, 2, fr, x, deck + rail, -idp / 2 + (i + 0.5) * idp / n); }
      }
      break;
    }
    case 'wardrobe': {
      bb(w, h * 0.96, d, sh(-0.06), 0, h * 0.02, 0, 0, ed);
      bb(w * 0.94, h * 0.06, d * 0.96, sh(-0.22), 0, 0, 0);
      const dw = w * 0.47;
      for (const sx of [-1, 1]) {
        bb(dw, h * 0.9, 2, sh(0.05), sx * dw * 0.52, h * 0.06, d / 2 + 1, 0, ed);
        bb(2.5, h * 0.18, 2.5, metal, sx * 5, h * 0.46, d / 2 + 3);
      }
      break;
    }
    case 'dresser': case 'night': case 'shelf': case 'bookcase': {
      if (o.type === 'dresser' || o.type === 'night') {
        bb(w, h * 0.96, d, sh(-0.06), 0, h * 0.02, 0, 0, ed);
        const nd = Math.max(2, Math.round(h / 28));
        for (let i = 0; i < nd; i++) {
          const dh = (h * 0.9) / nd;
          bb(w * 0.9, dh * 0.84, 2, sh(0.05), 0, h * 0.05 + i * dh + dh * 0.08, d / 2 + 1);
          bb(w * 0.2, 2.5, 2.5, metal, 0, h * 0.05 + i * dh + dh * 0.5, d / 2 + 3);
        }
      } else {
        const t = Math.min(2.5, w * 0.05);
        const iw = w - 2 * t;
        const plH = Math.max(2, h * 0.04);
        for (const sx of [-1, 1]) bb(t, h, d, sh(-0.06), sx * (w / 2 - t / 2), 0, 0, 0, ed);
        bb(iw, t, d, sh(-0.06), 0, h - t, 0, 0, ed);
        bb(iw, plH, d, sh(-0.08), 0, 0, 0, 0, ed);
        bb(iw, h - plH - t, 1.2, sh(-0.12), 0, plH, -d / 2 + 0.6);
        const ns = Math.max(2, Math.round(h / 40));
        const ch = (h - plH - t) / ns;
        for (let i = 1; i < ns; i++) bb(iw, 2, d - 1.5, sh(-0.16), 0, plH + i * ch, 0.6);
        if (o.type === 'bookcase' && ed) {
          const nb = Math.min(ns, 4);
          const bookCols = [0x7f5539, 0x4a5d6e, 0x8c7a4f, 0x6b3f3f];
          for (let i = 0; i < nb; i++) {
            const rw = iw * [0.68, 0.58, 0.74, 0.62][i % 4];
            const rh = (ch - 2) * [0.78, 0.72, 0.84, 0.75][i % 4];
            const rd = d * 0.7;
            const rx = (i % 2 === 0 ? -1 : 1) * (iw / 2 - rw / 2 - 0.5);
            const shelfY = i === 0 ? plH : plH + i * ch + 2;
            const rz = -d / 2 + 1.2 + rd / 2;
            bb(rw, rh, rd, bookCols[i % 4], rx, shelfY, rz);
          }
        }
      }
      break;
    }
    case 'fridge': {
      // buzdolabı: fırçalanmış metal gövde, derzli kapaklar, kromlu uzun kulplar + ayakları, geri çekik havalandırma ızgarası
      const kick = Math.min(6, h * 0.04), cut = h > 140 ? h * 0.62 : h * 0.92, two = cut < h * 0.85;
      bb(w * 0.98, h - kick, d * 0.94, MT(sh(0.02)), 0, kick, -d * 0.03, 0, ed);
      bb(w * 0.9, kick, d * 0.85, PL('#1f2937'), 0, 0, -d * 0.06);
      bb(w * 0.98, cut - kick - 0.6, 4, MT(sh(0.09)), 0, kick, d / 2 - 2, 0, ed);
      if (two) bb(w * 0.98, h - cut - 0.6, 4, MT(sh(0.09)), 0, cut, d / 2 - 2, 0, ed);
      const bar = (y0, len) => {
        bb(2, len, 2.5, chrome, -w * 0.4, y0, d / 2 + 3.2);
        if (ed) for (const t of [0.12, 0.88]) bb(1.6, 1.6, 3, chrome, -w * 0.4, y0 + len * t, d / 2 + 1.5);
      };
      bar(kick + cut * 0.3, cut * 0.5);
      if (two) bar(cut + (h - cut) * 0.15, (h - cut) * 0.6);
      break;
    }
    case 'dish': case 'wm': {
      const wmn = o.type === 'wm', zf = d * 0.46;
      bb(w * 0.98, h * 0.97, d * 0.96, wmn ? PL(sh(0.04)) : MT(sh(0.02)), 0, 0, -d * 0.02, 0, ed);
      if (wmn) {
        // çamaşır makinesi: üstte kumanda paneli + deterjan çekmecesi + düğme + ekran, krom halkalı lomboz kapak, içte tambur
        const panel = h * 0.14, py = h * 0.97 - panel, ry = h * 0.45;
        bb(w * 0.98, panel, 1, PL(sh(-0.04)), 0, py, zf + 0.5);
        bb(w * 0.3, panel * 0.6, 1.2, PL(sh(0.08)), -w * 0.3, py + panel * 0.2, zf + 1.2);
        if (ed) { cz(3.2, 2.5, chrome, w * 0.25, py + panel / 2, zf + 2); bb(w * 0.18, panel * 0.4, 0.6, PL('#0f172a'), 0, py + panel * 0.3, zf + 1.3); }
        cz(w * 0.3, 3, chrome, 0, ry, zf + 1.5);
        cz(w * 0.24, 1, sf('glass', 0x334155), 0, ry, zf + 3.2, 0.5);
        if (ed) cz(w * 0.22, 1, PL('#475569'), 0, ry, zf + 1.2);
      } else {
        // bulaşık makinesi: tam boy kapak, üstte siyah kumanda şeridi, yatay kulp, süpürgelik
        bb(w * 0.96, h * 0.78, 2, MT(sh(0.08)), 0, h * 0.08, zf + 1, 0, ed);
        bb(w * 0.98, h * 0.1, 2.2, PL('#1f2937'), 0, h * 0.86, zf + 1.1);
        if (ed) bb(w * 0.5, 1.6, 2, chrome, 0, h * 0.8, zf + 3);
        bb(w * 0.9, h * 0.07, 1.5, PL('#1f2937'), 0, 0, zf);
      }
      break;
    }
    case 'stove': {
      // ocak / fırın: cam seramik üst + 4 göz (+ ızgaralar), kumanda paneli + düğmeler, camlı fırın kapağı + kulp, çekmece
      const top = h - 3, kick = Math.min(6, h * 0.07), zf = d * 0.46, panel = h * 0.1, door = h * 0.52;
      bb(w, top - kick, d * 0.96, MT(sh(-0.02)), 0, kick, -d * 0.02, 0, ed);
      bb(w * 0.92, kick, d * 0.85, PL('#1f2937'), 0, 0, -d * 0.06);
      bb(w, 3, d, PC('#111827'), 0, top, 0, 0, ed);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const bx = sx * w * 0.23, bz = sz * d * 0.22;
        cy(w * 0.11, 1, PL('#374151'), bx, h, bz, 18);
        if (ed) { bb(w * 0.3, 1.2, 1.2, MT('#1f2937'), bx, h + 1, bz); bb(1.2, 1.2, d * 0.3, MT('#1f2937'), bx, h + 1, bz); }
      }
      bb(w, panel, 2, MT(sh(0.06)), 0, top - panel, zf + 1);
      if (ed) for (let i = 0; i < 4; i++) cz(2, 2.5, chrome, (i - 1.5) * w * 0.2, top - panel / 2, zf + 3);
      bb(w * 0.96, door, 2.5, MT(sh(0.06)), 0, kick + 2, zf + 1.25, 0, ed);
      bb(w * 0.66, door * 0.5, 0.6, PC('#0b1220'), 0, kick + 2 + door * 0.26, zf + 2.8);
      bb(w * 0.8, 2, 2, chrome, 0, kick + 2 + door * 0.88, zf + 5);
      if (ed) for (const sx of [-1, 1]) bb(1.6, 1.6, 2.5, chrome, sx * w * 0.36, kick + 2 + door * 0.88 + 0.2, zf + 3.4);
      const dy = kick + 3 + door, dh = top - panel - dy - 1;
      if (dh > 4) { bb(w * 0.96, dh, 2.5, MT(sh(0.06)), 0, dy, zf + 1.25); if (ed) bb(w * 0.4, 1.4, 1.6, chrome, 0, dy + dh * 0.6, zf + 3.3); }
      break;
    }
    case 'sinkK': case 'counter': case 'counter2': case 'island': {
      // alt dolap (#93): geri çekik süpürgelik, gövde, derzli kapak / çekmece önleri + kulplar, öne taşan taş tezgâh;
      // evye: tezgâhta gerçek delik + paslanmaz hazne + süzgeç, kuğu boynu batarya, oluklu damlalık
      const tt = 4, cabH = h - tt, kick = Math.min(10, h * 0.11), zf = d / 2 - 3, sink = o.type === 'sinkK', isl = o.type === 'island';
      const wt = isl ? sf('marble', mixHex(col, '#f4f1ec', 0.75)) : ST(mixHex(col, '#6b6460', 0.62)), body = W(sh(-0.08));
      bb(w - 2, kick, d - 12, PL('#2b2f36'), 0, 0, -4);
      if (sink) carcass(-w / 2, w / 2, kick, cabH, -d / 2, zf, body);
      else bb(w, cabH - kick, d - 3, body, 0, kick, -1.5, 0, ed);
      fronts(-w / 2 + 0.2, w / 2 - 0.2, kick + 0.2, cabH - 0.3, zf, Math.max(1, Math.round(w / 60)), !sink && h > 60, W(sh(0.04)));
      if (!sink) { bb(w + 1, tt, d + 1, wt, 0, cabH, 0.5, 0, ed); break; }
      const bx0 = -w / 2 + 5, bx1 = bx0 + Math.min(w * 0.42, 80), bz0 = -d / 2 + 9, bz1 = d / 2 - 6, steelS = MT('#c3c9d0');
      slabHoles(-w / 2 - 0.5, w / 2 + 0.5, -d / 2, d / 2 + 1, h, tt, wt, [[bx0, bx1]], bz0, bz1);
      const yb = cavity(bx0, bx1, bz0, bz1, h, 18, steelS, 0.8);
      if (ed) {
        cy(3, 0.4, chrome, (bx0 + bx1) / 2, yb, (bz0 + bz1) / 2, 16);
        const dx0 = bx1 + 3, dx1 = w / 2 - 4;
        if (dx1 - dx0 > 12) { bb(dx1 - dx0, 0.5, bz1 - bz0, steelS, (dx0 + dx1) / 2, h, (bz0 + bz1) / 2); for (let i = 1; i <= 4; i++) bb(dx1 - dx0 - 6, 0.25, 0.8, MT('#9aa3ad'), (dx0 + dx1) / 2, h + 0.5, bz0 + (bz1 - bz0) * i / 5); }
      }
      faucet((bx0 + bx1) / 2, h, -d / 2 + 5, 26, 18);
      break;
    }
    case 'basin': case 'basin2': {
      // lavabo: porselen tabla + gerçek hazne (taban, cidar, süzgeç), tek kollu batarya; tek lavabo ayaklı, çift lavabo dolaplı
      const dbl = o.type === 'basin2', ct = 3, pc = PC(col), inner = PC(shade(col, -0.04)), depth = Math.min(14, h * 0.17);
      const hz0 = -d / 2 + (dbl ? 11 : 10), hz1 = d / 2 - 4, hw = dbl ? Math.min(w * 0.3, 42) : w * 0.62;
      const holes = dbl ? [[-w / 4 - hw / 2, -w / 4 + hw / 2], [w / 4 - hw / 2, w / 4 + hw / 2]] : [[-hw / 2, hw / 2]];
      slabHoles(-w / 2, w / 2, -d / 2, d / 2, h, ct, pc, holes, hz0, hz1);
      let yb = h;
      for (const [a, e] of holes) {
        yb = cavity(a, e, hz0, hz1, h - ct + 0.3, depth, inner, 1.2);
        if (ed) cy(1.8, 0.4, chrome, (a + e) / 2, yb, (hz0 + hz1) / 2 + 1, 14);
        faucet((a + e) / 2, h, -d / 2 + 5, 12, 9);
      }
      if (dbl) {
        const kick = 8, zf = d / 2 - 3, top = yb - 1.2;
        bb(w - 2, kick, d - 10, PL('#2b2f36'), 0, 0, -3);
        carcass(-w / 2 + 1, w / 2 - 1, kick, top, -d / 2, zf, W(sh(-0.06)));
        fronts(-w / 2 + 1.2, w / 2 - 1.2, kick + 0.2, h - ct - 0.3, zf, 2, false, W(sh(-0.02)));
        for (const s of [-1, 1]) bb(1.8, h - ct - top, d - 3, W(sh(-0.06)), s * (w / 2 - 1.9), top, -1.5);
      } else cy(w * 0.15, Math.max(5, yb - 1.2), pc, 0, 0, -d * 0.08, 18, d * 0.13);
      break;
    }
    case 'wc': case 'bidet': {
      // klozet / bide: porselen ayak + oval hazne; klozette kapaklı oturak, rezervuar + kapak + krom basma plakası; bidede batarya
      // klozet h = rezervuar üstü (78); eski projelerde h ≈ 40 oturak yüksekliğiydi → toplam yükseklik oradan türetilir
      const pc = PC(col), wc = o.type === 'wc', H = wc && h < 60 ? h * 1.95 : h, seatH = wc ? H * 0.53 : h, zc = wc ? d * 0.12 : d * 0.06, rz = wc ? d * 0.37 : d * 0.4;
      bb(w * 0.46, seatH * 0.7, d * 0.42, pc, 0, 0, zc - d * 0.05, 0, ed);
      cy(w * 0.46, seatH * 0.36, pc, 0, seatH * 0.62, zc, 22, rz);
      if (wc) {
        cy(w * 0.47, 2, PL('#ffffff'), 0, seatH * 0.98, zc, 22, rz * 1.02);
        cy(w * 0.45, 1.6, PL('#ffffff'), 0, seatH * 0.98 + 2, zc, 22, rz * 0.98);
        bb(w * 0.5, seatH * 0.5, d * 0.2, pc, 0, seatH * 0.45, -d / 2 + d * 0.27);
        bb(w * 0.86, H - seatH * 0.9 - 2.5, d * 0.22, pc, 0, seatH * 0.9, -d / 2 + d * 0.12, 0, ed);
        bb(w * 0.9, 2.5, d * 0.25, pc, 0, H - 2.5, -d / 2 + d * 0.125);
        if (ed) bb(w * 0.3, 0.6, d * 0.1, chrome, 0, H, -d / 2 + d * 0.12);
      } else {
        cy(w * 0.47, 2.5, pc, 0, seatH - 2.5, zc, 22, rz);
        if (ed) cy(w * 0.32, 0.4, PC(shade(col, -0.1)), 0, seatH - 0.2, zc + d * 0.04, 22, rz * 0.62);
        faucet(0, seatH, -d / 2 + 7, 7, 8);
      }
      break;
    }
    case 'tub': {
      // küvet: kalın kenarlar (aynı zamanda etek), iç taban, eğik sırt dayanağı, süzgeç + taşma kapağı, kenarda batarya + iki vana
      const rw = clamp(Math.min(w, d) * 0.09, 5, 9), fl = h * 0.22, pc = PC(col), inner = PC(mixHex(col, '#ffffff', 0.72));
      for (const s of [-1, 1]) { bb(w, h, rw, pc, 0, 0, s * (d / 2 - rw / 2), 0, ed); bb(rw, h, d - 2 * rw, pc, s * (w / 2 - rw / 2), 0, 0, 0, ed); }
      bb(w - 2 * rw, fl, d - 2 * rw, inner, 0, 0, 0);
      if (ed) {
        const bh = h - fl, br = b(2.5, bh * 1.04, d - 2 * rw - 0.6, inner, w / 2 - rw - bh * 0.18 - 1.5, fl + bh / 2, 0); br.rotation.z = -0.36;
        cy(2.5, 0.5, chrome, -w / 2 + rw + 10, fl, 0, 14);
        cx(3, 0.6, chrome, -w / 2 + rw + 0.3, h * 0.75, 0);
        for (const s of [-1, 1]) cy(1.8, 4, chrome, -w / 2 + rw / 2, h, s * 7, 12);
      }
      faucet(-w / 2 + rw / 2, h, 0, 12, 14, 'x');
      break;
    }
    case 'shower': {
      // duş: porselen tekne + süzgeç, önde sabit cam + sürgü kapı, sağda yan cam, krom profiller + kulp; arka duvarda sürgü bar, ankastre vana, tepe duşu
      const tray = 6, gh = h - tray - 2, prof = sf('chrome', '#c9ced4'), op = 0.3, sx0 = -w * 0.15;
      bb(w, tray, d, PC(white), 0, 0, 0, 0, ed);
      bb(10, 0.3, 10, chrome, 0, tray, 0);
      b(1, gh, d - 4, GLS, w / 2 - 2, tray + gh / 2, 0, 0, op);
      b(w * 0.46, gh, 1, GLS, -w / 2 + 2 + w * 0.23, tray + gh / 2, d / 2 - 2, 0, op);
      b(w * 0.5, gh, 1, GLS, w / 2 - 3 - w * 0.25, tray + gh / 2, d / 2 - 3.4, 0, op);
      if (ed) {
        for (const [px, pz] of [[-w / 2 + 1.2, d / 2 - 2], [w / 2 - 2, d / 2 - 2], [w / 2 - 2, -d / 2 + 1.2]]) bb(2.5, gh, 2.5, prof, px, tray, pz);
        bb(w, 2.5, 2.5, prof, 0, h - 2.5, d / 2 - 2); bb(2.5, 2.5, d, prof, w / 2 - 2, h - 2.5, 0);
        bb(1.5, 30, 1.5, prof, w / 2 - 6 - w * 0.5 + 4, tray + gh * 0.45, d / 2 - 1.6);
      }
      cy(1.2, h * 0.72, prof, sx0, tray + h * 0.14, -d / 2 + 3, 10);
      bb(14, 7, 3, prof, sx0, tray + h * 0.42, -d / 2 + 2);
      if (ed) bb(1.5, 1.5, 6, prof, sx0 + 4, tray + h * 0.42 + 3, -d / 2 + 5.5);
      cz(1, 22, prof, sx0, tray + h * 0.86, -d / 2 + 3 + 11);
      cy(10, 1.2, prof, sx0, tray + h * 0.86 - 1.8, -d / 2 + 3 + 22, 24);
      break;
    }
    case 'plant': case 'tree': {
      // bitki: sırlı saksı + ayak + ağız + toprak, gövde, çok öbekli yaprak örtüsü; ağaç: malç halkası, kabuklu gövde + dallar, katmanlı taç
      const tree = o.type === 'tree', R = Math.min(w, d) / 2, bark = sf('bark', '#6b4f3a');
      const leaf = sf('foliage', sh(-0.08)), leafL = sf('foliage', sh(0.08)), leafD = sf('foliage', sh(-0.22));
      if (tree) {
        cy(R * 0.45, 2, sf('bark', '#5b4636'), 0, 0, 0, 20);
        cy(Math.max(3, R * 0.09), h * 0.55, bark, 0, 0, 0, 12);
        if (ed) for (const s of [-1, 1]) { const br = cy(Math.max(1.5, R * 0.045), h * 0.24, bark, s * R * 0.1, h * 0.36, 0, 8); br.rotation.z = -s * 0.55; }
        const cr = Math.min(R * 0.8, h * 0.24); // taç: yüksekliğe göre sınırlı, geniş ve dolgun
        sph(g, cr, leaf, 0, h * 0.66, 0, 1, 0.85, 1);
        if (ed) for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5 + 0.4; sph(g, cr * 0.62, i % 2 ? leafL : leafD, Math.cos(a) * cr * 0.62, h * (0.6 + (i % 3) * 0.05), Math.sin(a) * cr * 0.62); }
        sph(g, cr * 0.6, leafL, 0, h - cr * 0.6, 0);
      } else {
        const potH = h * 0.3, potR = R * 0.62, pot = PC('#b4532a');
        cy(potR * 0.8, potH * 0.12, PC('#8f3f1f'), 0, 0, 0, 20);
        cy(potR, potH * 0.9, pot, 0, potH * 0.1, 0, 20);
        cy(potR * 1.08, potH * 0.1, pot, 0, potH * 0.9, 0, 20);
        cy(potR * 0.95, 0.8, sf('stone', '#3f2d22'), 0, potH, 0, 20);
        cy(Math.max(1.2, potR * 0.08), (h - potH) * 0.5, bark, 0, potH, 0, 8);
        const fy = potH + (h - potH) * 0.55;
        sph(g, R * 0.6, leaf, 0, fy, 0, 1, 1.1, 1);
        if (ed) for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6; sph(g, R * 0.4, i % 2 ? leafL : leafD, Math.cos(a) * R * 0.4, potH + (h - potH) * (0.45 + (i % 2) * 0.25), Math.sin(a) * R * 0.4); }
        if (ed) sph(g, R * 0.34, leafL, 0, h - R * 0.34, 0);
      }
      break;
    }
    case 'tv': {
      // TV ünitesi: ayaklı alçak konsol + kapaklar; üstünde ayaklı, ince 16:9 ekran (kapalı, koyu)
      const legH = Math.min(10, h * 0.16), top = Math.max(2, Math.min(3, h * 0.06)), bodyH = h - legH - top;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(3, legH, 3, dark, sx * (w / 2 - 6), 0, sz * (d / 2 - 5));
      bb(w, bodyH, d, sh(-0.06), 0, legH, 0, 0, ed);
      bb(w + 1, top, d + 1, sh(-0.2), 0, h - top, 0, 0, ed);
      const nd = clamp(Math.round(w / 50), 2, 4), dw = w / nd;
      for (let i = 0; i < nd; i++) {
        const dx = (i + 0.5) * dw - w / 2;
        bb(dw - 1.5, bodyH - 3, 1.5, sh(0.06), dx, legH + 1.5, d / 2 + 0.75);
        bb(dw * 0.3, 1.2, 1.5, metal, dx, legH + bodyH - 6, d / 2 + 2);
      }
      const sw = Math.min(w * 0.8, 165), shh = sw * 9 / 16, gap = 9, sz = -d * 0.15;
      bb(sw * 0.3, 1.5, Math.min(22, d * 0.55), dark, 0, h, sz + 3);
      bb(Math.min(8, sw * 0.06), gap + shh * 0.3, 2.5, dark, 0, h, sz - 0.5);
      bb(sw, shh, 2.5, PL('#111827'), 0, h + gap, sz + 1, 0, ed);
      bb(sw - 2.4, shh - 2.4, 0.4, PC('#1e293b'), 0, h + gap + 1.2, sz + 2.4);
      break;
    }
    case 'tvw': { // duvar TV'si (#61): ince panel + arkada askı aparatı
      const t = Math.max(2, d * 0.5);
      bb(w * 0.3, h * 0.3, d - t, dark, 0, h * 0.35, -d / 2 + (d - t) / 2);
      bb(w, h, t, PL('#111827'), 0, 0, d / 2 - t / 2, 0, ed);
      bb(w - 2.4, h - 2.4, 0.4, PC('#1e293b'), 0, 1.2, d / 2 + 0.2);
      break;
    }
    case 'art': { // tablo: çerçeve + tuval + birkaç renk alanı
      bb(w, h, d, col, 0, 0, 0, 0, ed);
      bb(w * 0.86, h * 0.86, 0.6, FB('#f5efe6'), 0, h * 0.07, d / 2 + 0.3);
      bb(w * 0.34, h * 0.42, 0.3, FB('#c2410c'), -w * 0.16, h * 0.4, d / 2 + 0.7);
      bb(w * 0.3, h * 0.26, 0.3, FB('#1d4ed8'), w * 0.18, h * 0.18, d / 2 + 0.7);
      bb(w * 0.22, h * 0.22, 0.3, FB('#ca8a04'), w * 0.2, h * 0.56, d / 2 + 0.7);
      break;
    }
    case 'shelfW': { // duvar rafı: tabla + iki konsol (raf havadaysa)
      bb(w, h, d, col, 0, 0, 0, 0, ed);
      if (furnElev(o) >= 12) for (const sx of [-1, 1]) bb(2, 10, d * 0.8, metal, sx * w * 0.32, -10, -d * 0.1);
      break;
    }
    case 'ac': { // split klima iç ünitesi
      bb(w, h, d, col, 0, 0, 0, 0, ed);
      bb(w * 0.86, Math.max(1.5, h * 0.08), 1, '#94a3b8', 0, h * 0.12, d / 2 + 0.5);
      bb(w * 0.9, 0.6, 0.6, sh(-0.12), 0, h * 0.55, d / 2 + 0.3);
      bb(3, 1.2, 0.6, '#22c55e', w * 0.38, h * 0.35, d / 2 + 0.3);
      break;
    }
    case 'cabU': { // üst mutfak dolabı: gövde + kapaklar, kulplar altta
      bb(w, h, d, sh(-0.06), 0, 0, 0, 0, ed);
      const nd = w > 60 ? 2 : 1, dw = w / nd;
      for (let i = 0; i < nd; i++) {
        const dx = (i + 0.5) * dw - w / 2;
        bb(dw - 1, h - 1.5, 1.5, sh(0.05), dx, 0.75, d / 2 + 0.75);
        bb(Math.min(14, dw * 0.35), 1.2, 1.5, metal, dx, 5, d / 2 + 2);
      }
      break;
    }
    case 'wmirror': { // ayna: ince çerçeve + açık, hafif mavimsi cam
      bb(w, h, d, col, 0, 0, 0, 0, ed);
      const mg = bb(w - 4, h - 4, 0.4, sf('chrome', '#dbeafe'), 0, 2, d / 2 + 0.2); if (mg && mg.userData) mg.userData.fpMirror = 1; // ayna: düzlemsel yansıma (mirrors3D), yedek: krom
      break;
    }
    case 'rug': {
      // halı (#93): bordürlü, madalyonlu desen dokusu (renk o.color'dan) + kısa kenarlarda püskül; düşük detayda eski iki tonlu halı
      const th = Math.max(0.8, h);
      if (!ed) { b(w, th, d, sh(-0.1), 0, th / 2, 0); b(w * 0.9, th + 0.6, d * 0.86, col, 0, th / 2 + 0.2, 0); break; }
      b(w, th, d, sf('rug', col), 0, th / 2, 0);
      for (const s of [-1, 1]) bb(w * 0.96, 0.4, 5, FB('#f1ece2'), 0, 0, s * (d / 2 + 2.5));
      break;
    }
    case 'car': {
      // otomobil (#93): ön −y (2B'deki uzun kaput gibi). Gövde, eğik ön / arka cam, yan camlar, A / B / C dikmeleri, tavan,
      // lastik + jant, çamurluk kemerleri, farlar / stoplar, tamponlar, ızgara, aynalar, içeride koltuklar
      const paint = sf('paint', col), gl = sf('glass', 0x1e293b), trim = PL('#111827'), top = h, belt = h * 0.48;
      const r = Math.min(h * 0.21, d * 0.08), wz = d * 0.33, zA = -d * 0.2, zA2 = -d * 0.08, zC = d * 0.18, zC2 = d * 0.3, xs = w * 0.4;
      // eğik düzlem: (zb, yb) alt ucundan (zt, yt) üst ucuna; th = düzleme dik kalınlık, inward ±1 kalınlığı kabine doğru kaydırır
      const slant = (bw, zb, yb, zt, yt, th, c, x, inward, op) => {
        const dz = zt - zb, dy = yt - yb, Ln = Math.hypot(dz, dy), a = Math.atan2(dz, dy), k = inward * th / 2;
        const m = b(bw, Ln, th, c, x, (yb + yt) / 2 - Math.sin(a) * k, (zb + zt) / 2 + Math.cos(a) * k, 0, op); m.rotation.x = a; return m;
      };
      bb(w * 0.96, belt - r * 0.9, d * 0.98, paint, 0, r * 0.9, 0, 0, ed);
      bb(w * 0.82, 3, zC - zA2, paint, 0, top - 3, (zA2 + zC) / 2, 0, ed);
      slant(w * 0.8, zA, belt, zA2, top - 1.5, 1.2, gl, 0, 0, 0.55);
      slant(w * 0.8, zC2, belt, zC, top - 1.5, 1.2, gl, 0, 0, 0.55);
      const tA = (top - belt) * (zA2 - zA) / Math.hypot(zA2 - zA, top - belt), tC = (top - belt) * (zC2 - zC) / Math.hypot(zC2 - zC, top - belt);
      for (const s of [-1, 1]) {
        b(1, top - 3 - belt, zC - zA2, gl, s * xs, belt + (top - 3 - belt) / 2, (zA2 + zC) / 2, 0, 0.55);
        slant(1.5, zA, belt, zA2, top - 1.5, tA, paint, s * (xs + 0.8), 1);
        slant(1.5, zC2, belt, zC, top - 1.5, tC, paint, s * (xs + 0.8), -1);
        if (ed) bb(1.5, top - 3 - belt, 5, paint, s * (xs + 0.8), belt, (zA2 + zC) / 2 - d * 0.02);
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = sx * (w / 2 - w * 0.065), z = sz * wz;
        cx(r, w * 0.13, rubber, x, r, z);
        if (ed) { cx(r * 0.58, w * 0.135, chrome, x, r, z); bb(1, r * 0.35, r * 2.3, trim, sx * (w * 0.48 + 0.4), r * 1.7, z); }
      }
      for (const s of [-1, 1]) {
        bb(w * 0.18, h * 0.06, 1, sf('glass', 0xf8fafc), s * w * 0.32, belt - h * 0.12, -d * 0.49 - 0.5);
        bb(w * 0.2, h * 0.06, 1, PL('#dc2626'), s * w * 0.32, belt - h * 0.1, d * 0.49 + 0.5);
        bb(w * 0.98, h * 0.1, 6, trim, 0, r * 0.75, s * (d / 2 - 2));
      }
      if (ed) {
        bb(w * 0.4, h * 0.08, 1, trim, 0, belt - h * 0.17, -d * 0.49 - 0.4);
        for (const s of [-1, 1]) bb(10, 6, 4, paint, s * (w * 0.48 + 5), belt + 4, zA + 6);
        bb(w * 0.8, 6, d * 0.06, trim, 0, belt, zA + d * 0.05);
        for (const z of [-d * 0.03, d * 0.13]) { bb(w * 0.72, h * 0.08, d * 0.1, FB('#334155'), 0, belt, z); bb(w * 0.72, h * 0.22, d * 0.03, FB('#334155'), 0, belt, z + d * 0.065); }
      }
      break;
    }
    case 'pool': {
      // havuz (#93): taş kenar (bordür), mozaik kaplı taban, yarı saydam su yüzeyi, kromlu merdiven
      const cw = clamp(Math.min(w, d) * 0.06, 18, 40), ch = Math.max(h, 4) + 4, iw = w - 2 * cw, idp = d - 2 * cw, coping = ST('#e7e1d6');
      for (const s of [-1, 1]) { bb(w, ch, cw, coping, 0, 0, s * (d / 2 - cw / 2), 0, ed); bb(cw, ch, idp, coping, s * (w / 2 - cw / 2), 0, 0, 0, ed); }
      bb(iw, 1, idp, sf('tile', mixHex(col, '#0e7490', 0.55)), 0, 0, 0);
      b(iw, 1, idp, sf('water', mixHex(col, '#0369a1', 0.35)), 0, ch - 2.5, 0, 0, 0.7);
      if (ed && iw > 60 && idp > 120) {
        const x0 = w / 2 - cw, lz = d * 0.25;
        for (const s of [-1, 1]) {
          const z = lz + s * 22;
          cy(1.6, ch + 70, chrome, x0 - 8, 0, z, 10);
          cx(1.6, 16, chrome, x0, ch + 70, z);
          cy(1.6, 70, chrome, x0 + 8, ch, z, 10);
        }
        for (let i = 1; i <= 3; i++) bb(5, 1.5, 44, chrome, x0 - 8, i * 1.6, lz);
      }
      break;
    }
    case 'column': case 'colSq': {
      // kolon (#248): varsayılan düz (0..h, tam w × d, otomatik kaide/başlık yok); isteğe bağlı stil: plinth | base | chamfered | fluted
      const cs = typeof colStyleOf === 'function' ? colStyleOf(o) : (o.colStyle || 'plain');
      const sq = o.type === 'colSq';
      if (cs === 'plinth' || cs === 'base') {
        const ph = Math.min(h * 0.12, Math.max(8, h * 0.05)), topCap = cs === 'plinth';
        const shH = Math.max(4, h - (topCap ? 2 * ph : ph));
        if (sq) {
          bb(w * 1.25, ph, d * 1.25, sh(-0.1), 0, 0, 0, 0, ed);
          bb(w, shH, d, col, 0, ph, 0, 0, ed);
          if (topCap) bb(w * 1.25, ph, d * 1.25, sh(-0.1), 0, h - ph, 0, 0, ed);
        } else {
          cy(w * 0.625, ph, sh(-0.1), 0, 0, 0, 24, d * 0.625);
          cy(w * 0.5, shH, col, 0, ph, 0, 24, d * 0.5);
          if (topCap) cy(w * 0.625, ph, sh(-0.1), 0, h - ph, 0, 24, d * 0.625);
        }
      } else if (cs === 'chamfered') {
        if (sq) {
          const ch = Math.min(w, d) * 0.16, cd = ch * Math.SQRT2;
          bb(w, h, Math.max(2, d - 2 * ch), col, 0, 0, 0, 0, ed);
          bb(Math.max(2, w - 2 * ch), Math.max(1, h - 0.1), d, col, 0, 0.05, 0, 0, ed);
          for (const sx of [-1, 1]) for (const sz of [-1, 1])
            bb(cd, Math.max(1, h - 0.2), cd, sh(-0.04), sx * (w / 2 - ch), 0.1, sz * (d / 2 - ch), Math.PI / 4);
        } else {
          const bh = Math.min(h * 0.1, Math.max(6, h * 0.04));
          cy(w * 0.46, bh, sh(-0.08), 0, 0, 0, 8, d * 0.46);
          cy(w / 2, Math.max(2, h - 2 * bh), col, 0, bh, 0, 8, d / 2);
          cy(w * 0.46, bh, sh(-0.08), 0, h - bh, 0, 8, d * 0.46);
        }
      } else if (cs === 'fluted') {
        const ph = Math.min(h * 0.1, Math.max(8, h * 0.045)), mh = Math.min(h * 0.06, Math.max(5, h * 0.03));
        const sy0 = ph + mh, shH = Math.max(4, h - 2 * sy0);
        if (sq) {
          bb(w * 1.22, ph, d * 1.22, sh(-0.12), 0, 0, 0, 0, ed);
          bb(w * 1.08, mh, d * 1.08, sh(-0.06), 0, ph, 0, 0, ed);
          bb(w * 0.9, shH, d * 0.9, sh(-0.08), 0, sy0, 0, 0, ed);
          const rw = Math.max(2, w * 0.12), rd = Math.max(2, d * 0.12);
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(rw, shH, rd, col, sx * (w / 2 - rw / 2), sy0, sz * (d / 2 - rd / 2));
          for (const s of [-1, 1]) {
            bb(rw * 0.7, shH, rd * 0.5, col, 0, sy0, s * (d / 2 - rd * 0.25));
            bb(rw * 0.5, shH, rd * 0.7, col, s * (w / 2 - rw * 0.25), sy0, 0);
          }
          bb(w * 1.08, mh, d * 1.08, sh(-0.06), 0, h - ph - mh, 0, 0, ed);
          bb(w * 1.22, ph, d * 1.22, sh(-0.12), 0, h - ph, 0, 0, ed);
        } else {
          bb(w * 1.22, ph, d * 1.22, sh(-0.12), 0, 0, 0, 0, ed);
          cy(w * 0.54, mh, sh(-0.06), 0, ph, 0, 20, d * 0.54);
          cy(w * 0.43, shH, sh(-0.08), 0, sy0, 0, 20, d * 0.43);
          const nF = 12, rf = Math.max(1.2, Math.min(w, d) * 0.055);
          for (let i = 0; i < nF; i++) {
            const a = i * Math.PI * 2 / nF;
            cy(rf, shH, col, Math.cos(a) * w * 0.44, sy0, Math.sin(a) * d * 0.44, 8);
          }
          cy(w * 0.54, mh, sh(-0.06), 0, h - ph - mh, 0, 20, d * 0.54);
          bb(w * 1.22, ph, d * 1.22, sh(-0.12), 0, h - ph, 0, 0, ed);
        }
      } else {
        if (sq) bb(w, h, d, col, 0, 0, 0, 0, ed);
        else cy(w / 2, h, col, 0, 0, 0, 24, d / 2);
      }
      break;
    }
    case 'profile': case 'rafter': case 'purlin': {
      // yapı profili / mertek / aşık (#238): kesit dikdörtgenleri (I, U, C, L, kutu, dolu) boy (w) boyunca süpürülür
      const pm = profMatOf(o), mc = pm === 'timber' ? W(col) : pm === 'galv' ? MT(col) : pm === 'painted' ? sf('paint', col) : MT(col);
      for (const r of profRects(o)) bb(w, r[3] - r[1], r[2] - r[0], mc, 0, r[1], (r[0] + r[2]) / 2, 0, ed);
      break;
    }
    case 'beam': {
      // mimari kiriş (#247): betonarme / sıvalı / boyalı / ahşap / çelik dolu 3B gövde
      const sm = typeof beamMatOf === 'function' ? beamMatOf(o) : (o.smat || 'concrete');
      const mc = sm === 'timber' ? W(col) : sm === 'steel' ? MT(col) : sm === 'concrete' ? sf('roofcon', col) : sm === 'painted' ? sf('paint', col) : col;
      bb(w, h, d, mc, 0, 0, 0, 0, ed);
      break;
    }
    case 'fireplace': {
      // şömine (#93): taş söveler + lento arasında gömme ocak (koyu iç), öne taşan ocak taşı, ahşap şömine rafı,
      // içte kütükler + parlayan köz, üstte baca gövdesi
      const stone = ST(col), fbW = w * 0.5, fbH = h * 0.48, jw = (w - fbW) / 2, body = h * 0.9, hz = Math.min(30, d * 0.75);
      for (const s of [-1, 1]) bb(jw, body, d, stone, s * (w / 2 - jw / 2), 0, 0, 0, ed);
      bb(fbW, body - fbH, d, stone, 0, fbH, 0, 0, ed);
      bb(fbW, fbH, 3, PL('#1c1917'), 0, 0, -d / 2 + 1.5);
      for (const s of [-1, 1]) bb(1, fbH, d - 3, PL('#292524'), s * (fbW / 2 - 0.5), 0, 1.5);
      bb(w * 1.12, 5, hz + 10, ST(shade(col, -0.2)), 0, 0, d / 2 - hz / 2 + 5, 0, ed);
      bb(fbW - 2, 4.5, d - hz - 3, PL('#292524'), 0, 0, -d / 2 + 3 + (d - hz - 3) / 2);
      bb(w * 1.08, h * 0.06, d * 1.12, W(woodD), 0, body, d * 0.06, 0, ed);
      if (ed) {
        bb(fbW * 0.62, 1.2, d * 0.42, sf('ember', '#f97316'), 0, 5, -d * 0.02);
        const bark = sf('bark', '#5b4636');
        cx(4, fbW * 0.62, bark, 0, 9.5, -d * 0.1);
        cx(3.5, fbW * 0.55, bark, 0, 9, d * 0.12);
        cz(3, d * 0.45, bark, fbW * 0.12, 15, 0);
        bb(w * 0.6, h * 0.75, d * 0.8, stone, 0, body + h * 0.06, -d * 0.1, 0, ed);
      }
      break;
    }
    case 'printer': {
      bb(w, h * 0.7, d, sh(0.06), 0, 0, 0, 0, ed);
      bb(w * 0.8, h * 0.15, d * 0.6, sh(-0.12), 0, h * 0.52, -d * 0.1);
      b(w * 0.5, 3, 2, dark, 0, h * 0.32, d / 2 + 1);
      break;
    }
    case 'ramp': {
      // rampa (#58): eğimli kama (alt uç +d/2, üst uç −d/2), engelli rampasında tekmelik, korkuluklar yüzeye paralel
      const H = Math.max(0.5, h), shp = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(d / 2, H)]);
      const geo = new THREE.ExtrudeGeometry(shp, { depth: w, bevelEnabled: false });
      geo.rotateY(Math.PI / 2); geo.translate(-w / 2, 0, 0); // şekil u → three z = −u (üst uç −y), ekstrüzyon → x
      const wedge = new THREE.Mesh(geo, C.mat(col)); wedge.castShadow = true; wedge.receiveShadow = true; g.add(wedge);
      const th = Math.atan2(H, d), Ls = Math.hypot(d, H);
      const slope = (bw, bh, x, lift, c) => { // yüzeye paralel çubuk: merkez rampa ortası, yüzeyden 'lift' yukarıda
        const m = box(g, bw, bh, Ls, c, x, H / 2 + lift, 0, 0, 0, false); m.rotation.x = th; return m;
      };
      const type = rampType(o);
      if (type === 'accessible') for (const k of [-1, 1]) slope(5, 5, k * (w / 2 - 2.5), 2.5, sh(-0.12)); // tekmelik
      if (type === 'vehicle' && ed) for (let i = 1; i < Math.min(12, Math.round(d / 60)); i++) { // kaymaz oluklar
        const y = -d / 2 + i * d / Math.min(12, Math.round(d / 60)), z = H * (d / 2 - y) / d;
        const m = box(g, w - 10, 0.6, 3, sh(-0.18), 0, z + 0.3, y, 0, 0, false); m.rotation.x = th;
      }
      const sides = rampRailSides(o);
      if (sides.length) {
        const heights = type === 'accessible' ? [90, 70] : [90], nP = clamp(Math.round(d / 150), 1, 12);
        const rs = railStyle(o);
        for (const k of sides) {
          const x = k * (w / 2 - 6);
          if (rs === 'solid') { slope(8, 92, x, 46, sh(-0.08)); slope(10, 4, x, 92, sh(-0.2)); continue; } // dolu parapet + kapak
          for (let i = 0; i <= nP; i++) { const y = d / 2 - i * d / nP, z = H * (d / 2 - y) / d; bb(3, 92, 3, metal, x, z, y); }
          for (const hh of heights) slope(3.5, 4, x, hh, metal);
          if (rs === 'glass') { const m = slope(1.6, 78, x, 48, 0x9fd3ee); m.material = C.mat(0x9fd3ee, 0.35); }
          if (rs === 'cable') for (const hh of [20, 40, 60]) slope(1.2, 1.2, x, hh, metal);
        }
      }
      break;
    }
    case 'stairs': {
      // parametrik merdiven (#33): stairSteps() 2B ile ortak; döner merdivende açık basamak + orta direk
      const st = stairSteps(o), spiral = st.type === 'spiral', open = STAIR_OPEN.has(st.type);
      // dönel / kama basamak: çokgen prizma (plan y → three z; üstü s.z, açık türde 5 cm kalınlık)
      const prism = (pts, top, hh, c) => {
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(q => new THREE.Vector2(q.x, q.y))), { depth: hh, bevelEnabled: false }); geo.rotateX(Math.PI / 2);
        const m = new THREE.Mesh(geo, C.mat(c)); m.position.y = top; m.castShadow = m.receiveShadow = true; g.add(m); return m;
      };
      st.steps.forEach((s, i) => {
        if (s.poly) prism(s.poly, s.z, open ? 5 : s.z, s.landing ? sh(-0.06) : col);
        else if (open) bb(s.w, 5, s.d, col, s.x, s.z - 5, s.y, -s.a, ed && i === 0);
        else bb(s.w, s.z, s.d, s.landing ? sh(-0.06) : col, s.x, 0, s.y, -s.a, ed && i === 0);
      });
      if (spiral) cyl(g, Math.max(3, Math.min(w, d) * 0.07), h + 90, metal, 0, (h + 90) / 2, 0, 16);
      if (ed) for (const rail of stairRails(o, st)) {
        // dikmeler her 3 basamakta bir (+ son), aralarında eğimli küpeşte
        const pts = rail.pts.filter((p, i, a) => i % 3 === 0 || i === a.length - 1), rs = railStyle(o);
        // eğimli parça: küpeşte, cam panel, halat ya da dolu parapet (lift = basamaktan yükseklik, bh = parça yüksekliği)
        const piece = (p, q, lift, bh, bd, c, op) => {
          const dx = q.x - p.x, dz = q.y - p.y, dy = q.z - p.z, Lh = Math.hypot(dx, dz);
          const m = box(g, Math.hypot(Lh, dy) + 3, bh, bd, c, (p.x + q.x) / 2, (p.z + q.z) / 2 + lift, (p.y + q.y) / 2, 0, op || 0, false);
          m.rotation.order = 'YZX'; m.rotation.y = -Math.atan2(dz, dx); m.rotation.z = Math.atan2(dy, Lh); return m;
        };
        if (rs !== 'solid') for (const p of pts) bb(3, 92, 3, metal, p.x, p.z, p.y);
        for (let i = 0; i + 1 < pts.length; i++) {
          const p = pts[i], q = pts[i + 1];
          if (rs === 'solid') { piece(p, q, 46, 92, 8, sh(-0.08)); continue; }
          piece(p, q, 90, 4, 3.5, metal);
          if (rs === 'glass') piece(p, q, 48, 78, 1.6, 0x9fd3ee, 0.35);
          if (rs === 'cable') for (const hh of [25, 45, 65]) piece(p, q, hh, 1.2, 1.2, metal);
        }
      }
      break;
    }
    case 'lampCeil': case 'pendant': case 'chandelier': case 'downlight': case 'trackSpot': case 'sconce':
    case 'floorLamp': case 'tableLamp': case 'ledStrip': case 'bollard': case 'streetLamp': case 'wallOut': {
      // aydınlatma (#121): ampul / difüzör açıkken ışık renginde kendinden parlar (ember), kapalıyken mat beyaz; gündüz sönük/açık anlık değiştirilebilir
      const q = lightP(o), R = Math.min(w, d) / 2, offB = PL('#e5e7eb'), offS = FB(col);
      const bulb = q.on ? sf('ember', q.col) : offB, shade = q.on ? sf('ember', shade0(q.col)) : offS, dk2 = PL('#1f2937');
      const litM = (mesh, offSpec) => { if (q.on && C.mat && mesh && mesh.material) mesh.userData.litSwap = { on: mesh.material, off: C.mat(offSpec) }; return mesh; };
      if (o.type === 'lampCeil') { cy(R, h * 0.35, PL(white), 0, h * 0.65, 0, 28); litM(cy(R * 0.92, h * 0.65, bulb, 0, 0, 0, 28), offB); }
      else if (o.type === 'pendant') { cy(5, 2, dk2, 0, h - 2, 0, 16); cy(0.4, h * 0.62, dk2, 0, h * 0.36, 0, 6); cy(R * 0.9, h * 0.3, MT(col), 0, h * 0.08, 0, 24); litM(sph(g, Math.max(3, R * 0.28), bulb, 0, h * 0.1, 0), offB); }
      else if (o.type === 'chandelier') {
        const gold = MT(col), n = ed ? 6 : 4; cy(6, 2, gold, 0, h - 2, 0, 16); cy(1, h * 0.55, gold, 0, h * 0.43, 0, 8); cy(R * 0.85, 2, gold, 0, h * 0.3, 0, 32);
        for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, x = Math.cos(a) * R * 0.8, z = Math.sin(a) * R * 0.8; cy(2.5, 4, gold, x, h * 0.3, z, 10); litM(sph(g, 3.2, bulb, x, h * 0.3 + 7, z), offB); }
      }
      else if (o.type === 'downlight') { cy(R, h, PL(white), 0, 0.6, 0, 20); litM(cy(R * 0.7, 0.8, bulb, 0, 0, 0, 20), offB); }
      else if (o.type === 'trackSpot') {
        bb(w, 3, Math.min(d, 4), dk2, 0, h - 3, 0); const n = clamp(Math.round(w / 40), 2, 6);
        for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n; cy(0.8, h * 0.3, dk2, x, h - 3 - h * 0.3, 0, 6); cy(4, h * 0.42, PL(col), x, 0.6, 0, 14); litM(cy(3.2, 0.7, bulb, x, 0, 0, 14), offB); }
      }
      else if (o.type === 'sconce' || o.type === 'wallOut') {
        const out = o.type === 'wallOut'; bb(w * 0.55, h * 0.7, 2, out ? dk2 : MT('#a9b4c0'), 0, h * 0.15, -d / 2 + 1);
        if (out) { litM(bb(w * 0.7, h * 0.65, d * 0.6, bulb, 0, h * 0.18, d * 0.1), offB); bb(w * 0.8, 3, d * 0.75, dk2, 0, h * 0.83, d * 0.1); }
        else litM(cy(Math.min(w / 2, d) * 0.8, h * 0.6, shade, 0, h * 0.25, d * 0.05, 20), offS);
      }
      else if (o.type === 'floorLamp' || o.type === 'tableLamp') {
        const tbl = o.type === 'tableLamp', sh0 = tbl ? h * 0.42 : 30;
        if (tbl) sph(g, R * 0.42, PC(col), 0, R * 0.42, 0, 1, 1.1, 1); else cy(R * 0.6, 3, dk2, 0, 0, 0, 20);
        cy(tbl ? 1 : 1.2, h - sh0 - (tbl ? R * 0.6 : 3), MT('#a9b4c0'), 0, tbl ? R * 0.6 : 3, 0, 8);
        litM(cy(R, sh0, shade, 0, h - sh0, 0, 24), offS);
      }
      else if (o.type === 'ledStrip') litM(bb(w, h, d, bulb, 0, 0, 0), offB);
      else if (o.type === 'bollard') { cy(R, h - 12, dk2, 0, 0, 0, 16); litM(cy(R * 0.85, 8, bulb, 0, h - 12, 0, 16), offB); cy(R * 1.05, 4, dk2, 0, h - 4, 0, 16); }
      else { /* sokak lambası */ cy(R * 0.6, 20, dk2, 0, 0, 0, 16); cy(4, h - 46, dk2, 0, 20, 0, 10); cy(R * 0.95, 20, dk2, 0, h - 26, 0, 6); litM(cy(R * 0.8, 6, bulb, 0, h - 32, 0, 6), offB); cy(R, 6, dk2, 0, h - 6, 0, 6); }
      break;
    }
    default: {
      if (o.k === 'poly' && o.pts && o.pts.length >= 3) {
        const shp = new THREE.Shape(o.pts.map(p => new THREE.Vector2(p.x, -p.y)));
        const geo = new THREE.ExtrudeGeometry(shp, { depth: Math.max(2, h), bevelEnabled: false });
        geo.rotateX(-Math.PI / 2); g.add(new THREE.Mesh(geo, C.mat(col)));
      } else if (o.k === 'round') {
        cyl(g, w / 2, h, col, 0, h / 2, 0, 28, 0, d / 2);
      } else {
        b(w, h, d, col, 0, h / 2, 0, 0, 0, ed);
        if (o.k === 'sofa') b(w, h, d * .25, col, 0, h * .75, -d * .375);
        if (o.k === 'bed') b(w, h * 1.5, 10, 0xb08968, 0, h * .75, -d / 2 + 5);
      }
    }
  }
}
// Korkuluk / bahçe çiti 3B (#73): açık dikme + ray geometrisi, süpürgelik / üst kapak yok. g = duvar grubu (orta noktada, duvar yönünde)
function lowWall3D(g, w, L, H, ops, box, det, lt, mat, unitBox) {
  if (w.wt === 'fence' && fenceStyle(w) !== 'picket') { const r = fence3D(g, w, L, H, ops, box, det, lt); lowBars3D(g, r.bars, r.col, box, mat, unitBox); return; }
  const fence = w.wt === 'fence', spec = LOW_WALL[w.wt], X = x => x - L / 2;
  const col = w.color || (fence ? (lt ? '#a47148' : '#8b5e3c') : railStyle(w) === 'solid' ? (lt ? '#faf8f5' : '#e2e8f0') : (lt ? '#6b7280' : '#9ca3af'));
  const t = Math.max(2, +w.t || spec.t), ps = fence ? Math.max(8, t) : Math.max(4, Math.min(t, 6));
  if (railStyle(w) !== 'solid') for (const x of lowWallPosts(w, L, ops)) box(g, ps, H, ps, col, X(x), H / 2, 0, 0, undefined, det, true);
  const bars = [];
  for (const [s0, e0] of lowWallSolid(L, ops)) {
    const len = e0 - s0, xm = X((s0 + e0) / 2);
    if (fence) {
      for (const y of [H * 0.25, H * 0.75]) box(g, len, 8, t * 0.5, col, xm, y, -t * 0.15, 0, undefined, det, true);
      const step = Math.max(spec.bar, len / 150);
      for (let x = s0 + step / 2; x < e0 - 1; x += step) bars.push([step * 0.6, H - 8, 2, X(x), (H - 8) / 2 + 4, t * 0.2]);
    } else if (railStyle(w) === 'solid') { // dolu parapet: duvar gibi gövde + kapak, dikme yok
      box(g, len, H - 4, t, col, xm, (H - 4) / 2, 0, 0, undefined, det, true);
      box(g, len, 4, t * 1.15, shade(col, -0.12), xm, H - 2, 0, 0, undefined, det, false);
    } else if (railStyle(w) === 'glass') { // cam panel: alt pabuç + cam + küpeşte
      box(g, len, 5, Math.max(t, 6), shade(col, -0.1), xm, H - 2.5, 0, 0, undefined, det, true);
      box(g, len, 6, Math.max(3, t * 0.6), shade(col, -0.2), xm, 3, 0, 0, undefined, det, false);
      box(g, Math.max(1, len - 4), H - 13, 1.6, 0x9fd3ee, xm, 6 + (H - 13) / 2, 0, 0, lt ? 0.38 : 0.30, false, false);
    } else if (railStyle(w) === 'cable') { // yatay çubuk / halat: küpeşte + 4 ince yatay
      box(g, len, 5, Math.max(t, 6), shade(col, -0.1), xm, H - 2.5, 0, 0, undefined, det, true);
      for (let i = 1; i <= 4; i++) box(g, len, 1.2, 1.2, col, xm, 10 + (H - 18) * (i - 1) / 3, 0, 0, undefined, false, false);
    } else {
      box(g, len, 5, Math.max(t, 6), shade(col, -0.1), xm, H - 2.5, 0, 0, undefined, det, true);   // küpeşte
      box(g, len, 3, t * 0.6, col, xm, 10, 0, 0, undefined, det, false);                             // alt ray
      const step = Math.max(spec.bar, len / 120);
      for (let x = s0 + step; x < e0 - 2; x += step) bars.push([2, H - 15, 2, X(x), 11.5 + (H - 15) / 2 - 1.5, 0]);
    }
  }
  lowBars3D(g, bars, fence ? shade(col, 0.06) : col, box, mat, unitBox);
}
// ince çubuklar (çıtalar, balüstrler, ferforje): tek InstancedMesh, bir çağrıda çizilir
function lowBars3D(g, bars, bCol, box, mat, unitBox) {
  if (!bars.length) return;
  if (bars.length > 1 && mat && unitBox) {
    const im = new THREE.InstancedMesh(unitBox, mat(bCol), bars.length), m4 = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    bars.forEach(([bw, bh, bd, bx, by, bz], i) => { v.set(bx, by, bz); s.set(bw, bh, bd); m4.compose(v, q, s); im.setMatrixAt(i, m4); });
    im.instanceMatrix.needsUpdate = true; im.receiveShadow = true; im.castShadow = false; g.add(im);
  } else for (const [bw, bh, bd, bx, by, bz] of bars) box(g, bw, bh, bd, bCol, bx, by, bz, 0, undefined, false, false);
}
// Giydirme cephe 3B (#239): her yüz için yalıtım levhaları, hava boşluğunda T / L profiller (ayrıntı açıkken) ve açıklıklarda kırpılmış panel ızgarası; hepsi örneklenmiş kutular
function vfBuild3D(g, w, L, H, ops, box, det, lt, mat, unitBox) {
  const solid = vfSolidRects(L, H, ops);
  for (const side of [1, 2]) {
    const c = vfCfg(w, side); if (!c) continue;
    const sg = side === 1 ? 1 : -1, zAt = (a, b) => sg * (w.t / 2 + (a + b) / 2), X = r => (r.s0 + r.s1) / 2 - L / 2;
    if (c.ins > 0) lowBars3D(g, solid.map(r => [r.s1 - r.s0, r.z1 - r.z0, c.ins, X(r), (r.z0 + r.z1) / 2, zAt(0, c.ins)]), lt ? '#f1d36b' : '#a68a2b', box, mat, unitBox);
    if (det && c.air > 0) {
      const pd = Math.min(c.prof, c.air), pz = zAt(c.ins + c.air - pd, c.ins + c.air), bars = [], pc = lt ? '#64748b' : '#94a3b8', pr = vfProfiles(L, c, ops);
      for (const s of pr.t) for (const [z0, z1] of vfSpans(solid, s)) bars.push([0.8, z1 - z0, pd, s - L / 2, (z0 + z1) / 2, pz]);
      for (const s of pr.l) for (const [z0, z1] of vfSpans(solid, s)) bars.push([3, z1 - z0, pd, s - L / 2, (z0 + z1) / 2, pz]);
      lowBars3D(g, bars, pc, box, mat, unitBox);
    }
    lowBars3D(g, vfCells(L, H, c, ops).map(r => [r.s1 - r.s0, r.z1 - r.z0, c.pt, X(r), (r.z0 + r.z1) / 2, zAt(c.ins + c.air, c.ins + c.air + c.pt) ]), c.col, box, mat, unitBox);
  }
}
// Bahçe kapıları 3B: her kapı kendi grubunda (opId: tıklayınca açılır / kapanır, seçilir, sürüklenir), menteşe ve açılış yönü kapılarla aynı
function gates3D(g, w, L, H, ops, box, det, lt, mat, unitBox, we) {
  const ins = gateInset(w, L, ops), X = x => x - L / 2, a90 = Math.PI / 2;
  for (const o of ops) {
    if (!GATE_TYPES.has(o.type)) continue;
    const s = Math.max(0, o.d - o.w / 2) + ins, e = Math.min(L, o.d + o.w / 2) - ins, span = e - s;
    if (span < 10) continue;
    const og = new THREE.Group(); og.userData = { opId: o.id, elev: we }; g.add(og);
    const Hg = Math.max(30, Math.min(+o.h || H, H)), col = gateCol(o, w, lt), sd = o.side || 1;
    const leaf = (hx, z, ry, sgn, lw) => { const lg = new THREE.Group(); lg.position.set(hx, 0, z); lg.rotation.y = ry; og.add(lg); gateLeaf3D(lg, w, o, lw, Hg, sgn, col, box, det, lt, mat, unitBox); };
    if (o.type === 'double') { const lw = span / 2 - 0.5; leaf(X(s), 0, o.open ? -sd * a90 : 0, 1, lw); leaf(X(e), 0, o.open ? sd * a90 : 0, -1, lw); }
    else if (o.type === 'door') { if (o.flip) leaf(X(e), 0, o.open ? sd * a90 : 0, -1, span); else leaf(X(s), 0, o.open ? -sd * a90 : 0, 1, span); }
    else { // sürgülü: kanat çitin yanında, açılınca çit boyunca kayar (flip yok = a ucuna doğru, 2B ile aynı)
      const dir = o.flip ? 1 : -1, z = sd * (Math.max(2, +w.t || 8) / 2 + 3);
      leaf(X(s) + (o.open ? dir * span : 0), z, 0, 1, span);
      if (det) box(og, span * 2, 2, 5, sf('metal', '#4b5563'), X(s) + span / 2 + dir * span / 2, 1, z, 0, undefined, false, false); // yer rayı
    }
  }
}
// bir kanat: menteşe yerel 0'da, kanat sgn yönünde lw boyunda; çerçeve + çitin stilinde dolgu + mandal
function gateLeaf3D(lg, w, o, lw, Hg, sgn, col, box, det, lt, mat, unitBox) {
  const k = gateKind(w, o), xc = sgn * lw / 2, y0 = 3, hh = Hg - y0, fr = Math.min(5, lw / 8), dp = 4;
  const c = k === 'boards' || k === 'slats' || k === 'picket' ? sf('wood', col) : k === 'solid' ? col : sf('metal', col), bars = [];
  box(lg, fr, hh, dp, c, sgn * fr / 2, y0 + hh / 2, 0, 0, undefined, det, true);
  box(lg, fr, hh, dp, c, sgn * (lw - fr / 2), y0 + hh / 2, 0, 0, undefined, det, true);
  box(lg, lw, fr, dp, c, xc, y0 + fr / 2, 0, 0, undefined, det, true);
  box(lg, lw, fr, dp, c, xc, Hg - fr / 2, 0, 0, undefined, det, true);
  const iw = lw - 2 * fr, ih = hh - 2 * fr, ym = y0 + hh / 2;
  if (iw > 1 && ih > 1) {
    if (k === 'boards') { const n = Math.max(2, Math.round(iw / 11)), p = iw / n; for (let i = 0; i < n; i++) bars.push([p - 1.5, ih, 2.2, sgn * (fr + p * (i + 0.5)), ym, 0]); }
    else if (k === 'picket') { const n = Math.max(2, Math.round(iw / 13)), p = iw / n; for (let i = 0; i < n; i++) bars.push([Math.min(8, p - 3), ih + fr, 2.2, sgn * (fr + p * (i + 0.5)), ym + fr / 2, 0]); } // aralıklı dikmeler, üst kayıtın üstüne taşar
    else if (k === 'slats') { const n = Math.max(2, Math.round(ih / 15)), p = ih / n; for (let i = 0; i < n; i++) bars.push([iw, p - 2.5, 2.2, xc, y0 + fr + p * (i + 0.5), 0]); }
    else if (k === 'bars') { const n = Math.max(2, Math.round(iw / 12)); for (let i = 1; i < n; i++) bars.push([1.8, ih, 1.8, sgn * (fr + iw * i / n), ym, 0]); }
    else if (k === 'cable') for (let i = 1; i <= 3; i++) bars.push([iw, 1.2, 1.2, xc, y0 + fr + ih * i / 4, 0]);
    else if (k === 'mesh') box(lg, iw, ih, 0.6, 0x8b95a1, xc, ym, 0, 0, lt ? 0.42 : 0.34, false, false);
    else if (k === 'glass') box(lg, iw, ih, 1.6, 0x9fd3ee, xc, ym, 0, 0, lt ? 0.38 : 0.30, false, false);
    else box(lg, iw, ih, 2.5, col, xc, ym, 0, 0, undefined, det, true); // dolu
  }
  lowBars3D(lg, bars, c, box, mat, unitBox);
  if (det) box(lg, 2.5, 10, dp + 3, sf('metal', '#3f3f46'), sgn * (lw - fr - 2), y0 + hh * 0.55, 0, 0, undefined, false, false); // mandal
}
/* Bahçe çiti stilleri 3B (#215): yüzeyler sf() türleriyle (moloz taş, tuğla, taş harpuşta, ahşap, metal, bitki), w.color tonlar.
   Açıklıklar (bahçe kapısı) lowWallSolid ile boş kalır, ayaklar lowWallPosts konumlarında (uçlar dahil: kapı ayakları). */
const FENCE_COL = { stone: '#a8a29e', brick: '#b5523b', iron: '#b8b2a7', slats: '#8b5e3c', mesh: '#4b5563', hedge: '#3f6b35' };
function fence3D(g, w, L, H, ops, box, det, lt) {
  const st = fenceStyle(w), sp = FENCE_SPEC[st], X = x => x - L / 2, t = Math.max(2, +w.t || sp.t), col = w.color || FENCE_COL[st];
  const cope = '#d6d0c4', iron = '#2b2d31', bars = [], ps = fencePs(w);
  const posts = lowWallPosts(w, L, ops), runs = lowWallSolid(L, ops);
  const pier = (x, kind, c, h) => { box(g, ps, h, ps, sf(kind, c), X(x), h / 2, 0, 0, undefined, det, true); box(g, ps + 4, 5, ps + 4, sf('stone', cope), X(x), h + 2.5, 0, 0, undefined, det, true); };
  for (const [s0, e0] of runs) {
    const len = e0 - s0, xm = X((s0 + e0) / 2);
    if (st === 'stone' || st === 'brick') {
      box(g, len, H - 6, t, sf(st === 'stone' ? 'rubble' : 'brick', col), xm, (H - 6) / 2, 0, 0, undefined, det, true);
      box(g, len, 6, t + 4, sf('stone', st === 'stone' ? shade(col, 0.12) : cope), xm, H - 3, 0, 0, undefined, det, true); // harpuşta
    } else if (st === 'iron') {
      const b = Math.min(sp.base, H * 0.45);
      box(g, len, b - 4, t, sf('rubble', col), xm, (b - 4) / 2, 0, 0, undefined, det, true);
      box(g, len, 4, t + 3, sf('stone', cope), xm, b - 2, 0, 0, undefined, det, true);
      for (const y of [b + 8, H - 6]) box(g, len, 3, 3, sf('metal', iron), xm, y, 0, 0, undefined, false, false);
      for (let x = s0 + 6; x < e0 - 3; x += 12) bars.push([1.8, H - b - 2, 1.8, X(x), b + (H - b - 2) / 2, 0]);
    } else if (st === 'slats') {
      const n = Math.max(3, Math.round((H - 6) / 15)), pitch = (H - 6) / n;
      for (let i = 0; i < n; i++) bars.push([len, pitch - 2.5, 2.4, xm, 6 + pitch * (i + 0.5), t * 0.2]);
    } else if (st === 'mesh') {
      for (const y of [4, H - 2]) box(g, len, 3, 3, sf('metal', col), xm, y, 0, 0, undefined, false, false);
      box(g, Math.max(1, len - 2), H - 7, 0.6, 0x8b95a1, xm, 2 + (H - 4) / 2, 0, 0, lt ? 0.42 : 0.34, false, false); // tel örgü: yarı saydam panel
    } else { // yeşil çit: bitki gövdesi + yuvarlatılmış tepe
      box(g, len, H - 10, t, sf('foliage', col), xm, (H - 10) / 2, 0, 0, undefined, false, true);
      box(g, len, 12, t * 0.82, sf('foliage', shade(col, 0.08)), xm, H - 6, 0, 0, undefined, false, true);
    }
  }
  if (st === 'brick') for (const x of posts) pier(x, 'brick', shade(col, -0.06), H + 4);
  else if (st === 'iron') for (const x of posts) pier(x, 'rubble', col, H + 2);
  else if (st === 'slats') for (const x of posts) box(g, ps, H, ps, sf('wood', shade(col, -0.18)), X(x), H / 2, -t * 0.1, 0, undefined, det, true);
  else if (st === 'mesh') for (const x of posts) box(g, ps, H, ps, sf('metal', col), X(x), H / 2, 0, 0, undefined, det, true);
  return { bars, col: st === 'iron' ? sf('metal', iron) : sf('wood', col) };
}
