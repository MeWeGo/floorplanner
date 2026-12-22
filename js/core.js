'use strict';
/* ===================== Kat Planı Çizici =====================
   Birimler: tüm koordinatlar santimetre (cm). Y ekseni aşağı doğru. */

const $ = s => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 9);
const pid = () => uid() + uid(); // kalıcı proje kimliği (P.id): eşitleme ve paylaşım projeyi adından bağımsız tanır
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rnd = (v, n = 1) => Math.round(v / n) * n;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/* Birimler (#194): görünüm ve giriş metrik (m / cm) ya da emperyal (fit-inç) olabilir; tarayıcı başına saklanır
   (localStorage['fp_units']). Proje, MCP ve dosyalar her zaman santimetredir: yalnız gösterim ve okunuş değişir. */
let units = 'metric';
const isImp = () => units === 'imperial';
// cm → 12' 6" (en yakın 1/den inç; 1 ft altı yalnız inç)
function fmtFtIn(cm, den = 1) {
  const neg = cm < 0, inch = Math.round(Math.abs(cm) / 2.54 * den) / den, ft = Math.floor(inch / 12 + 1e-9), r = +(inch - ft * 12).toFixed(3);
  let num = Math.round((r % 1) * den), dd = den; while (num && num % 2 === 0 && dd % 2 === 0) { num /= 2; dd /= 2; } // 4/8 → 1/2
  const ri = r === Math.floor(r) ? String(r) : den >= 2 ? (Math.floor(r) ? Math.floor(r) + ' ' : '') + num + '/' + dd : r.toFixed(1);
  return (neg ? '−' : '') + (ft ? ft + "' " + ri + '"' : ri + '"');
}
const fmtLen = cm => (isImp() ? fmtFtIn(cm) : (cm / 100).toFixed(2) + ' m');
const fmtArea = c2 => (isImp() ? (c2 / 929.0304).toFixed(1) + ' ft²' : (c2 / 10000).toFixed(2) + ' m²');
// metin → cm. 12'6", 12' 6, 12ft 6in, 6", 6in, 1/2", 150cm, 1.5m, 30mm; birimsiz sayı = bare ('ft' | 'in' | 'cm' | 'm')
function parseLen(s, bare = 'cm') {
  let t = String(s == null ? '' : s).trim().toLowerCase().replace(/,/g, '.').replace(/[″“”]/g, '"').replace(/[′‘’]/g, "'");
  if (!t) return null;
  let sign = 1; if (/^[-−]/.test(t)) { sign = -1; t = t.slice(1).trim(); }
  const frac = x => { x = x.trim(); let m = /^(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?$/.exec(x); if (m) return +m[1] + (m[2] ? m[2] / m[3] : 0); m = /^(\d+)\/(\d+)$/.exec(x); return m && +m[2] ? m[1] / m[2] : NaN; };
  const fm = /^(.*?)\s*(?:'|ft|feet|foot)\s*(.*)$/.exec(t);
  if (fm) { const ft = fm[1] ? frac(fm[1]) : 0, rest = fm[2].replace(/\s*(?:"|inches|inch|in)\s*$/, ''), inch = rest ? frac(rest) : 0; return ft >= 0 && inch >= 0 ? sign * (ft * 30.48 + inch * 2.54) : null; }
  const im = /^(.*?)\s*(?:"|inches|inch|in)$/.exec(t); if (im) { const v = frac(im[1]); return v >= 0 ? sign * v * 2.54 : null; }
  const um = /^(.*?)\s*(mm|cm|m)$/.exec(t); if (um) { const v = frac(um[1]); return v >= 0 ? sign * v * { mm: 0.1, cm: 1, m: 100 }[um[2]] : null; }
  const v = frac(t); return v >= 0 ? sign * v * ({ mm: 0.1, cm: 1, m: 100, ft: 30.48, in: 2.54 }[bare] || 1) : null;
}
// çizerken yazılan uzunluk: metrikte cm, emperyalde birimsiz sayı fit (12'6" de olur)
const typedCm = s => (isImp() ? parseLen(s, 'ft') : parseFloat(s));
const typedUnit = () => (isImp() ? '' : ' cm');
// dışa aktarma ölçek çubuğu: 2 m ya da 6 ft
const scaleBarSpec = () => (isImp() ? { len: 182.88, mid: "3'", end: "6'" } : { len: 200, mid: '1 m', end: '2 m' });

/* ---------- Güvenli tarayıcı depolaması (#188) ----------
   Depolama engellendiğinde (gizli pencere ayarları, site verisi kapalı, sandbox iframe) window.localStorage'a
   erişmek bile SecurityError fırlatır ve uygulama açılmazdı. Bu sarmalayıcı hiçbir zaman hata atmaz; depolama
   yoksa değerler bu oturum için bellekte tutulur. Aynı adla genel kapsamda tanımlandığı için (window özelliği
   yapılandırılabilir, sözcüksel bağlama onu gölgeler) koddaki her localStorage / sessionStorage çağrısı buradan geçer. */
function safeStore(name) {
  let s = null;
  try { s = window[name]; const k = '__fp_probe'; s.setItem(k, '1'); s.removeItem(k); } catch (e) { s = null; }
  const mem = new Map();
  return {
    ok: !!s,
    getItem(k) { k = String(k); if (mem.has(k)) return mem.get(k); try { return s ? s.getItem(k) : null; } catch (e) { return null; } },
    setItem(k, v) { k = String(k); v = String(v); try { if (s) { s.setItem(k, v); mem.delete(k); return; } } catch (e) { } mem.set(k, v); },
    removeItem(k) { k = String(k); mem.delete(k); try { if (s) s.removeItem(k); } catch (e) { } },
  };
}
const localStorage = safeStore('localStorage');
const sessionStorage = safeStore('sessionStorage');

/* ---------- Dil (i18n: TR / EN) ---------- */
let lang = (() => {
  try {
    const s = localStorage.getItem('fp_lang');
    if (s === 'tr' || s === 'en') return s;
  } catch (e) { }
  return /^tr\b/i.test((typeof navigator !== 'undefined' && navigator.language) || '') ? 'tr' : 'en';
})();
units = localStorage.getItem('fp_units') === 'imperial' ? 'imperial' : 'metric'; // #194
const isEN = () => lang === 'en';
const L = (tr, en) => (lang === 'en' ? en : tr);
const itemName = d => (lang === 'en' && d.en ? d.en : d.name);

/* ---------- Katalog ---------- */
// [id, kategori, ad, genişlik, derinlik, yükseklik(3B), ikon, şekil, renk, ad_en]
const CATS = ['Oturma', 'Yatak Odası', 'Mutfak', 'Banyo', 'Ofis', 'Yapı & Dış', 'Aydınlatma'];
const CATS_EN = ['Living', 'Bedroom', 'Kitchen', 'Bathroom', 'Office', 'Structure & Outdoor', 'Lighting'];
const CAT_DEFS = [
  ['sofa3', 0, '3 Kişilik Koltuk', 210, 90, 85, '🛋️', 'sofa', '#a5b4fc', '3-Seat Sofa'],
  ['sofa2', 0, '2 Kişilik Koltuk', 160, 90, 85, '🛋️', 'sofa', '#a5b4fc', '2-Seat Sofa'],
  ['armchair', 0, 'Berjer', 85, 85, 85, '💺', 'sofa', '#c4b5fd', 'Armchair'],
  ['coffee', 0, 'Orta Sehpa', 100, 55, 40, '▭', 'rect', '#d6b88f', 'Coffee Table'],
  ['billiard', 0, 'Bilardo Masası', 280, 155, 85, '🎱', 'rect', '#5b3a24', 'Billiards Table'],
  ['tv', 0, 'TV Ünitesi', 180, 40, 50, '📺', 'rect', '#9ca3af', 'TV Unit'],
  ['table4', 0, '4 Kişilik Masa', 140, 80, 75, '🍽️', 'rect', '#d6b88f', '4-Seat Table'],
  ['table6', 0, '6 Kişilik Masa', 180, 90, 75, '🍽️', 'rect', '#d6b88f', '6-Seat Table'],
  ['tableR', 0, 'Yuvarlak Masa', 110, 110, 75, '⭕', 'round', '#d6b88f', 'Round Table'],
  ['chair', 0, 'Sandalye', 45, 45, 45, '🪑', 'rect', '#e5c9a0', 'Chair'],
  ['bookcase', 0, 'Kitaplık', 100, 35, 200, '📚', 'rect', '#b08968', 'Bookcase'],
  ['rug', 0, 'Halı', 200, 140, 2, '▦', 'rect', '#fca5a5', 'Rug'],
  ['plant', 0, 'Bitki', 40, 40, 90, '🪴', 'round', '#86efac', 'Plant'],
  ['tvw', 0, 'Duvar TV', 140, 6, 80, '📺', 'rect', '#111827', 'Wall TV'],
  ['art', 0, 'Tablo', 80, 3, 60, '🖼️', 'rect', '#8a6a4f', 'Wall Art'],
  ['shelfW', 0, 'Duvar Rafı', 100, 25, 4, '▭', 'rect', '#b08968', 'Wall Shelf'],
  ['ac', 0, 'Klima', 90, 25, 30, '❄️', 'rect', '#f8fafc', 'Air Conditioner'],
  ['bed2', 1, 'Çift Kişilik Yatak', 160, 200, 50, '🛏️', 'bed', '#fde68a', 'Double Bed'],
  ['bed1', 1, 'Tek Kişilik Yatak', 100, 200, 50, '🛏️', 'bed', '#fde68a', 'Single Bed'],
  ['bedK', 1, 'King Yatak', 180, 200, 50, '🛏️', 'bed', '#fde68a', 'King Bed'],
  ['bunk', 1, 'Ranza', 100, 200, 160, '🛏️', 'bed', '#fdba74', 'Bunk Bed'],
  ['crib', 1, 'Bebek Yatağı', 70, 130, 90, '🍼', 'rect', '#fbcfe8', 'Crib'],
  ['night', 1, 'Komodin', 45, 40, 50, '▫', 'rect', '#d6b88f', 'Nightstand'],
  ['wardrobe', 1, 'Gardrop', 200, 60, 220, '🚪', 'rect', '#b08968', 'Wardrobe'],
  ['dresser', 1, 'Şifonyer', 120, 45, 90, '🗄️', 'rect', '#b08968', 'Dresser'],
  ['vanity', 1, 'Makyaj Masası', 100, 45, 75, '🪞', 'rect', '#d6b88f', 'Vanity Table'],
  ['fridge', 2, 'Buzdolabı', 70, 70, 180, '🧊', 'rect', '#cbd5e1', 'Refrigerator'],
  ['stove', 2, 'Ocak / Fırın', 60, 60, 90, '🔥', 'rect', '#94a3b8', 'Stove / Oven'],
  ['sinkK', 2, 'Evye', 120, 60, 90, '🚰', 'rect', '#cbd5e1', 'Kitchen Sink'],
  ['dish', 2, 'Bulaşık Mak.', 60, 60, 90, '🍽', 'rect', '#cbd5e1', 'Dishwasher'],
  ['counter', 2, 'Tezgâh 120', 120, 60, 90, '▭', 'rect', '#e2e8f0', 'Counter 120'],
  ['counter2', 2, 'Tezgâh 60', 60, 60, 90, '▭', 'rect', '#e2e8f0', 'Counter 60'],
  ['island', 2, 'Ada Tezgâh', 180, 90, 90, '▭', 'rect', '#e2e8f0', 'Kitchen Island'],
  ['wm', 2, 'Çamaşır Mak.', 60, 60, 85, '🧺', 'rect', '#cbd5e1', 'Washing Machine'],
  ['cabU', 2, 'Üst Dolap', 80, 35, 70, '🗄️', 'rect', '#e2e8f0', 'Wall Cabinet'],
  ['wc', 3, 'Klozet', 38, 72, 78, '🚽', 'rect', '#f1f5f9', 'Toilet'],
  ['basin', 3, 'Lavabo', 60, 45, 85, '🚰', 'rect', '#f1f5f9', 'Washbasin'],
  ['basin2', 3, 'Çift Lavabo', 120, 50, 85, '🚰', 'rect', '#f1f5f9', 'Double Washbasin'],
  ['shower', 3, 'Duş Teknesi', 90, 90, 200, '🚿', 'rect', '#bae6fd', 'Shower'],
  ['tub', 3, 'Küvet', 170, 75, 55, '🛁', 'rect', '#bae6fd', 'Bathtub'],
  ['bidet', 3, 'Bide', 40, 55, 40, '🚽', 'rect', '#f1f5f9', 'Bidet'],
  ['wmirror', 3, 'Ayna', 60, 3, 90, '🪞', 'rect', '#cbd5e1', 'Mirror'],
  ['desk', 4, 'Çalışma Masası', 140, 70, 75, '🖥️', 'rect', '#d6b88f', 'Office Desk'],
  ['deskL', 4, 'L Masa', 180, 140, 75, '🖥️', 'rect', '#d6b88f', 'L-Shaped Desk'],
  ['deskPC', 4, 'Bilgisayarlı Masa', 160, 80, 75, '💻', 'rect', '#5b4636', 'Computer Desk'],
  ['ochair', 4, 'Ofis Koltuğu', 60, 60, 100, '💺', 'round', '#94a3b8', 'Office Chair'],
  ['meet', 4, 'Toplantı Masası', 300, 110, 75, '🗣️', 'rect', '#d6b88f', 'Meeting Table'],
  ['shelf', 4, 'Raf Ünitesi', 120, 35, 180, '📚', 'rect', '#b08968', 'Shelving Unit'],
  ['printer', 4, 'Yazıcı', 50, 45, 40, '🖨️', 'rect', '#cbd5e1', 'Printer'],
  ['stairs', 5, 'Merdiven', 100, 300, 270, '🪜', 'stairs', '#e2e8f0', 'Stairs'],
  ['ramp', 5, 'Rampa', 120, 500, 35, '♿', 'ramp', '#cbd5e1', 'Ramp'],
  ['roof', 5, 'Çatı', 1000, 800, 251, '🏠', 'roof', '#b45309', 'Roof'],
  ['column', 5, 'Kolon', 40, 40, 270, '', 'round', '#64748b', 'Round Column'],
  ['colSq', 5, 'Kare Kolon', 40, 40, 270, '', 'rect', '#64748b', 'Square Column'],
  ['beam', 5, 'Kiriş', 300, 25, 45, '', 'rect', '#94a3b8', 'Beam'],
  ['profile', 5, 'Yapı Profili (U / C / I / L)', 300, 10, 20, '', 'rect', '#64748b', 'Structural Profile (U / C / I / L)'],
  ['rafter', 5, 'Mertek', 400, 5, 10, '', 'rect', '#b08968', 'Rafter'],
  ['purlin', 5, 'Aşık', 400, 10, 15, '', 'rect', '#b08968', 'Purlin'],
  ['car', 5, 'Araba', 180, 450, 150, '🚗', 'rect', '#fca5a5', 'Car'],
  ['table_o', 5, 'Bahçe Masası', 120, 80, 75, '⛱️', 'rect', '#d6b88f', 'Patio Table'],
  ['tree', 5, 'Ağaç', 200, 200, 400, '🌳', 'round', '#86efac', 'Tree'],
  ['pool', 5, 'Havuz', 400, 800, 5, '🏊', 'rect', '#7dd3fc', 'Swimming Pool'],
  ['fireplace', 5, 'Şömine', 120, 40, 120, '🔥', 'rect', '#94a3b8', 'Fireplace'],
  // aydınlatma (#120): ışık alanları LIGHT_DEFS'te; tavan armatürleri kat yüksekliğini izler (mount: 'ceil')
  ['lampCeil', 6, 'Tavan Lambası', 40, 40, 12, '💡', 'round', '#f8fafc', 'Ceiling Light'],
  ['pendant', 6, 'Sarkıt Lamba', 40, 40, 70, '💡', 'round', '#334155', 'Pendant Light'],
  ['chandelier', 6, 'Avize', 80, 80, 70, '✨', 'round', '#d4af37', 'Chandelier'],
  ['downlight', 6, 'Gömme Spot', 12, 12, 4, '🔆', 'round', '#f1f5f9', 'Recessed Spot'],
  ['trackSpot', 6, 'Ray Spot', 120, 10, 15, '🔦', 'rect', '#1f2937', 'Track Spots'],
  ['sconce', 6, 'Aplik', 25, 12, 25, '🕯️', 'rect', '#e2e8f0', 'Wall Sconce'],
  ['floorLamp', 6, 'Lambader', 45, 45, 165, '💡', 'round', '#e7d8bf', 'Floor Lamp'],
  ['tableLamp', 6, 'Masa Lambası', 30, 30, 50, '💡', 'round', '#e7d8bf', 'Table Lamp'],
  ['ledStrip', 6, 'LED Şerit', 200, 3, 2, '➖', 'rect', '#fef3c7', 'LED Strip'],
  ['bollard', 6, 'Bahçe Aydınlatma Babası', 20, 20, 80, '🏮', 'round', '#374151', 'Garden Bollard'],
  ['streetLamp', 6, 'Sokak Lambası', 40, 40, 400, '🏮', 'round', '#374151', 'Street Lamp'],
  ['wallOut', 6, 'Dış Aplik', 20, 20, 30, '🏮', 'rect', '#374151', 'Outdoor Wall Light'],
];
const CATALOG = CAT_DEFS.map(a => ({ id: a[0], cat: a[1], name: a[2], w: a[3], d: a[4], h: a[5], icon: a[6], k: a[7], color: a[8], en: a[9] }));
const BYID = Object.fromEntries(CATALOG.map(c => [c.id, c]));
// yerden yükseklik (#61): duvara asılan eşyalar bu yükseklikte gelir; alan isteğe bağlı, yoksa 0 (yerde)
const CAT_ELEV = { tvw: 80, art: 120, shelfW: 150, ac: 220, cabU: 145, wmirror: 110, sconce: 170, wallOut: 220, tableLamp: 75 };
/* STRUCT-PARAM:BEGIN — yapısal eleman parametreleri (#248, #247, #238): saf JS, mcp/server.js ile birebir aynı. */
const COL_STYLES = {
  plain: ['Düz', 'Plain'],
  plinth: ['Kaideli & başlıklı', 'Plinth & capital'],
  base: ['Yalnızca kaideli', 'Base plinth only'],
  chamfered: ['Pahlı', 'Chamfered / Beveled'],
  fluted: ['Yivli / klasik', 'Fluted / Classical'],
};
const isColFurn = o => !!(o && (o.type === 'column' || o.type === 'colSq'));
const colStyleOf = o => o && COL_STYLES[o.colStyle] ? o.colStyle : 'plain';
function cleanColStyle(o) {
  if (!o) return;
  if (!isColFurn(o) || !COL_STYLES[o.colStyle] || o.colStyle === 'plain') delete o.colStyle;
}
const BEAM_MATS = {
  concrete: ['Betonarme', 'Concrete'],
  plaster: ['Sıvalı', 'Plaster'],
  painted: ['Boyalı', 'Painted'],
  timber: ['Ahşap', 'Timber'],
  steel: ['Çelik', 'Steel'],
};
const BEAM_MAT_COL = { concrete: '#94a3b8', plaster: '#e2e8f0', painted: '#cbd5e1', timber: '#b08968', steel: '#64748b' };
const isBeamFurn = o => !!(o && o.type === 'beam');
const beamMatOf = o => o && BEAM_MATS[o.smat] ? o.smat : 'concrete';
function cleanBeam(o) {
  if (!o) return;
  if (isBeamFurn(o)) {
    if (!BEAM_MATS[o.smat] || o.smat === 'concrete') delete o.smat;
  }
}
/* Yapısal profiller ve çatı iskeleti (#238): catalogId profile | rafter (mertek) | purlin (aşık). Boy = w, kesit = d (genişlik) × h (yükseklik).
   o.prof (i|u|c|l|box|rect; yok = türün varsayılanı), o.pt (flanş / cidar kalınlığı cm), o.pmat (steel|galv|painted|timber), o.fr (iskeleti üreten çatının id'si).
   Eğim için mevcut ry eğimi kullanılır (+x ucu aşağı iner). */
const PROFILES = {
  i: ['I / H profil', 'I / H beam'],
  u: ['U profil', 'U channel'],
  c: ['C profil', 'C channel'],
  l: ['L köşebent', 'L angle'],
  box: ['Kutu profil', 'Box section'],
  rect: ['Dolu dikdörtgen', 'Solid rectangle'],
};
const PROF_MATS = { steel: ['Çelik', 'Steel'], galv: ['Galvaniz', 'Galvanised'], painted: ['Boyalı çelik', 'Painted steel'], timber: ['Ahşap', 'Timber'] };
const PROF_MAT_COL = { steel: '#64748b', galv: '#cbd5e1', painted: '#b91c1c', timber: '#b08968' };
const PROF_DEF = { profile: { prof: 'i', pmat: 'steel' }, rafter: { prof: 'rect', pmat: 'timber' }, purlin: { prof: 'rect', pmat: 'timber' } };
const isProfFurn = o => !!(o && typeof o.type === 'string' && Object.prototype.hasOwnProperty.call(PROF_DEF, o.type));
const profOf = o => o && PROFILES[o.prof] ? o.prof : (isProfFurn(o) ? PROF_DEF[o.type].prof : 'rect');
const profMatOf = o => o && PROF_MATS[o.pmat] ? o.pmat : (isProfFurn(o) ? PROF_DEF[o.type].pmat : 'steel');
// flanş / cidar kalınlığı: yoksa kesitin %8'i (en az 0.3 cm); her zaman kesite sığar
function profT(o) {
  const m = Math.max(0.2, Math.min(+o.d || 0, +o.h || 0) / 2 - 0.05), v = +o.pt;
  return Math.max(0.1, Math.min(m, v > 0 ? v : Math.max(0.3, Math.min(+o.d || 0, +o.h || 0) * 0.08)));
}
// kesit dikdörtgenleri [z0, y0, z1, y1] (yerel cm: z = enine, merkez 0; y = 0 … h); kesit boy (w) boyunca süpürülür
function profRects(o) {
  const d = Math.max(1, +o.d || 1), h = Math.max(1, +o.h || 1), t = profT(o), hd = d / 2, p = profOf(o), tw = Math.max(0.2, t * 0.7);
  if (p === 'i') return [[-hd, 0, hd, t], [-hd, h - t, hd, h], [-tw / 2, t, tw / 2, h - t]];
  if (p === 'u') return [[-hd, 0, -hd + t, h], [-hd + t, 0, hd, t], [-hd + t, h - t, hd, h]];
  if (p === 'c') { const lip = Math.max(0.1, Math.min(h * 0.2, h / 2 - t)); return [[-hd, 0, -hd + t, h], [-hd + t, 0, hd, t], [-hd + t, h - t, hd, h], [hd - t, t, hd, t + lip], [hd - t, h - t - lip, hd, h - t]]; }
  if (p === 'l') return [[-hd, 0, -hd + t, h], [-hd + t, 0, hd, t]];
  if (p === 'box') return [[-hd, 0, hd, t], [-hd, h - t, hd, h], [-hd, t, -hd + t, h - t], [hd - t, t, hd, h - t]];
  return [[-hd, 0, hd, h]];
}
function cleanProf(o) {
  if (!o) return;
  if (o.k === 'roof') { for (const [k, a, b] of [['fsp', 20, 200], ['psp', 60, 400]]) if (o[k] != null) { const v = +o[k]; if (v > 0 && isFinite(v)) o[k] = Math.max(a, Math.min(b, Math.round(v))); else delete o[k]; } return; } // çatı iskeleti aralıkları
  if (!isProfFurn(o)) { delete o.prof; delete o.pt; delete o.pmat; return; }
  const df = PROF_DEF[o.type];
  if (!PROFILES[o.prof] || o.prof === df.prof) delete o.prof;
  if (!PROF_MATS[o.pmat] || o.pmat === df.pmat) delete o.pmat;
  if (o.pt != null) { const v = +o.pt; if (v > 0 && isFinite(v)) o.pt = Math.round(profT(Object.assign({}, o, { pt: v })) * 10) / 10; else delete o.pt; }
}
// çatı iskeleti (#238): beşik / tek eğimli, mahya yönü w ya da d, saçaklı. Mertekler mahyadan saçağa eğimli, düzlemin altında; aşıklar mahya boyunca yatay, mertek altında.
// Her öğe { type, x, y, rot, w, d, h, ry?, elev } (x, y plan cm; elev = çatı tabanına göre en alt nokta + çatı kotu). Kırma / özel çokgenli çatılar için null
function roofFraming(roof, opt) {
  opt = opt || {};
  if (!roof || roof.k !== 'roof' || !isParamRoof(roof) || hasRoofPts(roof) || (Array.isArray(roof.faces) && roof.faces.length)) return null;
  const q = roofP(roof); if (q.flat || q.type === 'hip') return null;
  const num = (v, df, a, b) => { v = +v; return isFinite(v) && v > 0 ? Math.max(a, Math.min(b, v)) : df; };
  const rd = v => Math.round(v * 10) / 10, sw = q.dir === 'd', W = Math.max(1, sw ? +roof.d || 0 : +roof.w || 0), D = Math.max(1, sw ? +roof.w || 0 : +roof.d || 0);
  const rsp = num(opt.rafterSpacing, 60, 20, 200), psp = num(opt.purlinSpacing, 150, 60, 400);
  const rw = num(opt.rafterW, 5, 1, 30), rh = num(opt.rafterH, 10, 2, 40), pw = num(opt.purlinW, 10, 2, 40), ph = num(opt.purlinH, 15, 3, 50);
  const hd = D / 2, X = W / 2 + q.over, Y = hd + q.over, base = +roof.elev || 0, pl = roofPlanes(q, W, D), R = Math.PI / 180;
  const cr = Math.cos((+roof.rot || 0) * R), sr = Math.sin((+roof.rot || 0) * R), out = [];
  const toPlan = (xi, yi) => { const lx = sw ? -yi : xi, ly = sw ? xi : yi; return [roof.x + lx * cr - ly * sr, roof.y + lx * sr + ly * cr]; }; // iç çerçeve (x' mahya boyunca) → plan
  const ang = (lx, ly) => (((Math.atan2(lx * sr + ly * cr, lx * cr - ly * sr) / R) % 360) + 360) % 360;
  const sides = [];
  if (q.type === 'shed') sides.push({ uy: 1, y0: -Y, run: 2 * Y, s0: q.over, wall: D, b: pl[0][1], c: pl[0][2] });
  else { const yr = q.ridge * D; sides.push({ uy: -1, y0: yr, run: yr + Y, s0: 0, wall: yr + hd, b: pl[0][1], c: pl[0][2] }, { uy: 1, y0: yr, run: Y - yr, s0: 0, wall: hd - yr, b: pl[1][1], c: pl[1][2] }); }
  const withR = opt.rafters !== false, withP = opt.purlins !== false, nr = Math.max(2, Math.ceil((2 * X - rw) / rsp) + 1);
  for (const sd of sides) {
    const z0 = sd.b * sd.y0 + sd.c, m = Math.abs(sd.b), th = Math.atan(m), ct = Math.cos(th), st = Math.sin(th), L = sd.run / ct, sm = sd.run / 2;
    if (withR) {
      const rot = rd(ang(sw ? -sd.uy : 0, sw ? 0 : sd.uy)), sc = sm - st * rh / 2, zc = z0 - m * sm - ct * rh / 2;
      for (let i = 0; i < nr; i++) {
        const p = toPlan(-X + rw / 2 + i * (2 * X - rw) / (nr - 1), sd.y0 + sd.uy * sc);
        out.push({ type: 'rafter', x: rd(p[0]), y: rd(p[1]), rot, w: rd(L), d: rw, h: rh, ry: rd(th / R), elev: rd(base + zc - (st * L / 2 + ct * rh / 2)) });
      }
    }
    if (withP) {
      const n = Math.max(1, Math.floor(sd.wall / psp + 1e-6)) + 1, rot = rd(ang(sw ? 0 : 1, sw ? 1 : 0));
      for (let k = 0; k < n; k++) {
        const s = sd.s0 + (k === n - 1 ? sd.wall : k * psp);
        if (q.type !== 'shed' && sd.uy > 0 && k === 0) continue;               // mahya aşığı bir kez
        const top = z0 - m * s - rh / ct, p = toPlan(0, sd.y0 + sd.uy * s);
        out.push({ type: 'purlin', x: rd(p[0]), y: rd(p[1]), rot, w: rd(2 * X), d: pw, h: ph, elev: rd(base + top - ph) });
      }
    }
  }
  return out;
}
/* STRUCT-PARAM:END */
/* GROUND-PARAM:BEGIN — proje zemini (#147): saf JS, mcp/server.js ile birebir aynı (tests/ground-surface.test.js karşılaştırır).
   P.ground = { kind?, color?, scale?, plinth?, tp?, ci?, snap?, clip? } isteğe bağlı; yok = 'auto' (CAD'de tema rengi, gerçekçi görünümde çim: eski görünüm).
   kind: hazır yüzeyler, 'studio' (nötr açık zemin), 'none' (zemin gizli) ya da proje dokusu 'tex:<id>'. color = ton (#rrggbb),
   scale = dokunun bir tekrarı (cm). groundP() tek okuyucu, cleanGround() normalizeProject'te geçersizleri ve varsayılanları siler. */
const GROUND_KINDS = ['auto', 'grass', 'soil', 'sand', 'gravel', 'asphalt', 'concrete', 'stone', 'snow', 'water', 'studio', 'none'];
const GROUND_COL = { grass: '#78b84a', soil: '#8a6748', sand: '#e2cfa3', gravel: '#b3ada3', asphalt: '#5a5e64', concrete: '#c9c5bd', stone: '#a29b90', snow: '#f4f7fa', water: '#3f86ae', studio: '#ece9e2' };
const GROUND_TILE = { grass: 240, soil: 320, sand: 360, gravel: 140, asphalt: 420, concrete: 300, stone: 240, snow: 480, water: 600, studio: 400 }; // cm / tekrar
const GROUND_SCALE_MIN = 20, GROUND_SCALE_MAX = 5000;
const GROUND_TP_MAX = 200, GROUND_TZ_MAX = 5000, GROUND_CI = [10, 20, 25, 50, 100, 200, 250, 500], GROUND_CI_DEF = 50; // arazi (#149): kot noktaları, eş yükselti aralığı
const GROUND_PLINTH_DEF = 20, GROUND_PLINTH_MAX = 300; // subasman (#148): ±0.00'ın toprağın üstündeki yüksekliği (cm); 20 = eski görünüm
function groundP(P) {
  const g = P && P.ground && typeof P.ground === 'object' ? P.ground : {}, k = typeof g.kind === 'string' ? g.kind : '';
  const kind = GROUND_KINDS.includes(k) || /^tex:[\w-]{1,32}$/.test(k) ? k : 'auto';
  const color = typeof g.color === 'string' && /^#[0-9a-f]{6}$/i.test(g.color) ? g.color.toLowerCase() : null;
  const sc = +g.scale, scale = Number.isFinite(sc) && sc > 0 ? Math.round(Math.max(GROUND_SCALE_MIN, Math.min(GROUND_SCALE_MAX, sc))) : null;
  const pl = +g.plinth, plinth = Number.isFinite(pl) && g.plinth !== null && g.plinth !== '' ? Math.round(Math.max(0, Math.min(GROUND_PLINTH_MAX, pl))) : GROUND_PLINTH_DEF;
  const tp = Array.isArray(g.tp) ? g.tp.filter(q => q && Number.isFinite(+q.x) && Number.isFinite(+q.y) && Number.isFinite(+q.z)).slice(0, GROUND_TP_MAX)
    .map(q => ({ x: Math.round(+q.x * 10) / 10, y: Math.round(+q.y * 10) / 10, z: Math.round(Math.max(-GROUND_TZ_MAX, Math.min(GROUND_TZ_MAX, +q.z)) * 10) / 10 })) : [];
  const ci = GROUND_CI.includes(+g.ci) ? +g.ci : GROUND_CI_DEF, snap = g.snap === true;
  return { kind, color, scale, plinth, tp, ci, snap, clip: g.clip === true };
}
function cleanGround(P) {
  if (!P || P.ground == null) return;
  const g = groundP(P), o = {};
  if (g.kind !== 'auto') o.kind = g.kind;
  if (g.color && g.kind !== 'none') o.color = g.color;
  if (g.scale && g.kind !== 'none' && g.scale !== GROUND_TILE[g.kind]) o.scale = g.scale;
  if (g.plinth !== GROUND_PLINTH_DEF) o.plinth = g.plinth;
  if (g.tp.length) o.tp = g.tp; // arazi kot noktaları: plan cm, z = ±0.00'a göre cm
  if (g.ci !== GROUND_CI_DEF) o.ci = g.ci;
  if (g.snap) o.snap = true; // dış mekân eşyası araziye oturur
  if (g.clip) o.clip = true; // zemin yalnızca arsa sınırının içinde (#243)
  if (Object.keys(o).length) P.ground = o; else delete P.ground;
}
/* GROUND-PARAM:END */
/* SITE-SUN:BEGIN — proje konumu ve güneş konumu (#205): saf JS, mcp/server.js ile birebir aynı (tests/site-sun.test.js karşılaştırır).
   P.site = { lat, lon, tz, north, dst } isteğe bağlı: enlem / boylam (°), saat dilimi (standart saatin UTC farkı, saat),
   north = gerçek kuzeyin plan yukarısından (−y) saat yönünde açısı (°). Yok = kuzey plan yukarısı, konum yok.
   dst = yaz saati kuralı (eu | us | au | none); yoksa listedeki şehirlerde şehrin kuralı, başka yerde yaz saati yok.
   sunPosition = NOAA'nın kısaltılmış güneş formülü (yaklaşık ±0.5°), bağımlılık yok. */
const SITE_CITIES = {
  istanbul: ['İstanbul', 'Istanbul', 41.01, 28.98, 3], ankara: ['Ankara', 'Ankara', 39.93, 32.86, 3], izmir: ['İzmir', 'Izmir', 38.42, 27.14, 3],
  antalya: ['Antalya', 'Antalya', 36.9, 30.7, 3], trabzon: ['Trabzon', 'Trabzon', 41, 39.72, 3], diyarbakir: ['Diyarbakır', 'Diyarbakir', 37.91, 40.24, 3],
  london: ['Londra', 'London', 51.51, -0.13, 0, 'eu'], berlin: ['Berlin', 'Berlin', 52.52, 13.4, 1, 'eu'], paris: ['Paris', 'Paris', 48.86, 2.35, 1, 'eu'],
  dubai: ['Dubai', 'Dubai', 25.2, 55.27, 4], newyork: ['New York', 'New York', 40.71, -74.01, -5, 'us'], losangeles: ['Los Angeles', 'Los Angeles', 34.05, -118.24, -8, 'us'],
  tokyo: ['Tokyo', 'Tokyo', 35.68, 139.69, 9], sydney: ['Sidney', 'Sydney', -33.87, 151.21, 10, 'au'],
};
const SITE_DST = { none: ['Yok', 'None'], eu: ['Avrupa', 'Europe'], us: ['Kuzey Amerika', 'North America'], au: ['Güneydoğu Avustralya', 'South-east Australia'] };
const SITE_DEF = { lat: 41.01, lon: 28.98, tz: 3, north: 0 };
function siteP(P) {
  const s = (P && P.site) || {}, n = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);
  const has = Number.isFinite(+s.lat) && s.lat !== null && Number.isFinite(+s.lon) && s.lon !== null;
  const tz = n(s.tz, has ? Math.round(+s.lon / 15) || 0 : SITE_DEF.tz);
  const city = has && Object.values(SITE_CITIES).find(c => c[2] === +s.lat && c[3] === +s.lon && c[4] === tz);
  const dst = has && Object.prototype.hasOwnProperty.call(SITE_DST, s.dst) ? s.dst : (city && city[5]) || 'none';
  return { has, lat: has ? +s.lat : SITE_DEF.lat, lon: has ? +s.lon : SITE_DEF.lon, tz, north: n(s.north, 0), dst };
}
// yaz saati (saat, 0 | 1): kural + yerel tarih + yerel saat; geçişler gece 2'de sayılır
function dstOffset(rule, y, m, d, hour) {
  const sun = (mo, k) => { // ayın k. pazarı (k = 0: son pazar)
    if (!k) { const last = new Date(Date.UTC(y, mo, 0)); return last.getUTCDate() - last.getUTCDay(); }
    return 1 + (7 - new Date(Date.UTC(y, mo - 1, 1)).getUTCDay()) % 7 + (k - 1) * 7;
  };
  const at = (mo, k) => mo * 100 + sun(mo, k), now = m * 100 + d + (+hour >= 2 ? 0.5 : 0), after = q => now >= q + 0.5;
  if (rule === 'eu') return after(at(3, 0)) && !after(at(10, 0)) ? 1 : 0;
  if (rule === 'us') return after(at(3, 2)) && !after(at(11, 1)) ? 1 : 0;
  if (rule === 'au') return after(at(10, 1)) || !after(at(4, 1)) ? 1 : 0;
  return 0;
}
function cleanSite(P) {
  const s = P && P.site; if (!s || typeof s !== 'object') { if (P) delete P.site; return; }
  const o = {}, r = (v, k) => Math.round(v * k) / k, ok = v => v !== null && v !== '' && Number.isFinite(+v);
  if (ok(s.lat) && ok(s.lon)) { o.lat = r(Math.max(-90, Math.min(90, +s.lat)), 1e4); o.lon = r(Math.max(-180, Math.min(180, +s.lon)), 1e4); }
  if (ok(s.tz)) o.tz = r(Math.max(-12, Math.min(14, +s.tz)), 4);
  if (ok(s.north)) { const n = r(((+s.north % 360) + 360) % 360, 10); if (n) o.north = n; }
  if (o.lat !== undefined && Object.prototype.hasOwnProperty.call(SITE_DST, s.dst)) o.dst = s.dst;
  if (Object.keys(o).length) P.site = o; else delete P.site;
}
// güneşin gerçek azimutu (kuzeyden saat yönünde) ve ufuktan yüksekliği, derece; t = UTC milisaniye
function sunPosition(lat, lon, t) {
  const rad = Math.PI / 180, d = t / 864e5 + 2440587.5 - 2451545;
  const g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad, e = (23.439 - 3.6e-7 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const H = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * rad - ra, la = lat * rad;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
  return { az: ((az / rad) % 360 + 360) % 360, alt: alt / rad };
}
// proje konumunda yerel tarih (YYYY-AA-GG) + saat (0–24, ondalık) → plan azimutu (kuzey açısı eklenmiş), yükseklik
function siteSun(site, date, hour) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || '')); if (!m) return null;
  const dst = dstOffset(site.dst, +m[1], +m[2], +m[3], hour), t = Date.UTC(+m[1], +m[2] - 1, +m[3]) + (+hour - site.tz - dst) * 36e5, p = sunPosition(site.lat, site.lon, t);
  return { az: ((p.az + site.north) % 360 + 360) % 360, alt: p.alt, trueAz: p.az, dst };
}
/* SITE-SUN:END */
/* ZONE-PARAM:BEGIN — arsa sınırı ve dış mekân zeminleri (#150): saf JS, mcp/server.js ile birebir aynı (tests/site-zones.test.js karşılaştırır).
   Floor.zones = [{ id, zt, name?, pts, floor?, color?, curb?, setback?, sb? }] — sıradan bir tür (KINDS.zones = 'zone'), yani seçme,
   taşıma, döndürme, aynalama, kopyalama, geri alma, katman hazır gelir. zt: 'parcel' (arsa: sınır + çekme mesafesi, yüzeyi yok) ya da
   bir dış zemin (yol, yaya yolu, araç yolu, çim / bahçe, avlu, çakıl, su). Oda değildir: oda sayısına ve iç alan toplamına girmez. */
const ZONE_TYPES = { parcel: ['Arsa sınırı', 'Site parcel', 'none'], road: ['Yol', 'Road', 'asphalt'], path: ['Yaya yolu / kaldırım', 'Path / sidewalk', 'stone'], drive: ['Araç yolu', 'Driveway', 'concrete'],
  lawn: ['Çim / bahçe', 'Lawn / garden', 'grass'], patio: ['Avlu / teras', 'Courtyard / patio', 'deck'], gravel: ['Çakıl alan', 'Gravel yard', 'gravel'], water: ['Havuz / gölet', 'Pond / water', 'water'],
  cut: ['Kazı (toprağı oy)', 'Excavation (cut the ground)', 'none'] }; // cut (#243): 3B toprakta, kesitte ve yürürken dep kadar çukur; yüzeyi / bordürü yok
const ZONE_CURB_MAX = 50, ZONE_SB_MAX = 5000, ZONE_CUT_DEF = 100, ZONE_CUT_MAX = 1000; // kazı derinliği (cm, doğal topraktan aşağı)
const zoneFinish = o => o.floor || (ZONE_TYPES[o.zt] || ZONE_TYPES.lawn)[2]; // kaplama: kendi seçimi, yoksa türünün varsayılanı
function cleanZone(o) {
  if (!o || typeof o !== 'object') return;
  if (!ZONE_TYPES[o.zt]) o.zt = 'lawn';
  o.pts = Array.isArray(o.pts) ? o.pts.filter(p => p && Number.isFinite(+p.x) && Number.isFinite(+p.y)).map(p => ({ x: Math.round(+p.x * 10) / 10, y: Math.round(+p.y * 10) / 10 })) : [];
  if (typeof o.name !== 'string' || !o.name.trim()) delete o.name; else o.name = o.name.slice(0, 60);
  if (typeof o.floor !== 'string' || !o.floor || o.floor === (ZONE_TYPES[o.zt] || [])[2]) delete o.floor;
  if (typeof o.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(o.color)) delete o.color;
  if (o.zt === 'cut') { const d = +o.dep; o.dep = Math.round(Math.max(10, Math.min(ZONE_CUT_MAX, Number.isFinite(d) && d > 0 ? d : ZONE_CUT_DEF))); delete o.floor; delete o.color; } else delete o.dep;
  const c = +o.curb; if (Number.isFinite(c) && c > 0 && o.zt !== 'parcel' && o.zt !== 'cut') o.curb = Math.round(Math.min(ZONE_CURB_MAX, c)); else delete o.curb;
  const sb = +o.setback; if (o.zt === 'parcel' && Number.isFinite(sb) && sb > 0) o.setback = Math.round(Math.min(ZONE_SB_MAX, sb)); else delete o.setback;
  if (o.zt === 'parcel' && Array.isArray(o.sb) && o.sb.length === o.pts.length && o.sb.some(v => (+v || 0) !== (+o.setback || 0))) o.sb = o.sb.map(v => Math.round(Math.max(0, Math.min(ZONE_SB_MAX, +v || 0)))); else delete o.sb;
}
// çekme hattı: her kenar kendi mesafesi kadar (sb[i], yoksa setback) içeri kayar, komşu kenar çizgileri kesiştirilir (dışbükey / hafif içbükey arsa)
function zoneSetback(o) {
  const P0 = o.pts || [], n = P0.length; if (n < 3) return null;
  const d = i => Array.isArray(o.sb) && o.sb.length === n ? Math.max(0, +o.sb[i] || 0) : +o.setback || 0; if (![...Array(n).keys()].some(i => d(i) > 0)) return null;
  let A = 0; for (let i = 0; i < n; i++) { const a = P0[i], b = P0[(i + 1) % n]; A += a.x * b.y - b.x * a.y; } const sg = A > 0 ? 1 : -1; // plan y aşağı: içe normal işarete göre
  const lines = P0.map((a, i) => { const b = P0[(i + 1) % n], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L * sg, ny = (b.x - a.x) / L * sg; return { x: a.x + nx * d(i), y: a.y + ny * d(i), dx: (b.x - a.x) / L, dy: (b.y - a.y) / L }; });
  const out = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n], l2 = lines[i], den = l1.dx * l2.dy - l1.dy * l2.dx;
    if (Math.abs(den) < 1e-9) { out.push({ x: l2.x, y: l2.y }); continue; }
    const t = ((l2.x - l1.x) * l2.dy - (l2.y - l1.y) * l2.dx) / den; out.push({ x: Math.round((l1.x + l1.dx * t) * 10) / 10, y: Math.round((l1.y + l1.dy * t) * 10) / 10 });
  }
  return out;
}
/* ZONE-PARAM:END */
/* SLAB-STRUCT:BEGIN — yapısal döşeme türleri (#237): saf JS, mcp/server.js ile birebir aynı (tests/slab-struct.test.js karşılaştırır).
   Floor.slabs[i] isteğe bağlı yapısal alanlar: st ('solid' varsayılan, yok = düz plak | 'ribbed' nervür | 'waffle' kaset),
   topT (üst plak kalınlığı, cm), ribH (diş yüksekliği, cm), ribW (diş genişliği, cm), ribS (diş aralığı, cm),
   ribS2 (kaset ikinci aralığı, cm; yok = ribS ile kare kaset), ribAng (yön açısı, 0..180°). */
const SLAB_TYPES = { solid: ['Plak (düz)', 'Solid'], ribbed: ['Nervür (dişli)', 'Ribbed (one-way)'], waffle: ['Kaset', 'Waffle (coffered)'] };
const SLAB_TOPT_DEF = 7, SLAB_TOPT_MIN = 3, SLAB_TOPT_MAX = 50;
const SLAB_RIBH_DEF = 25, SLAB_RIBH_MIN = 5, SLAB_RIBH_MAX = 150;
const SLAB_RIBW_DEF = 15, SLAB_RIBW_MIN = 5, SLAB_RIBW_MAX = 60;
const SLAB_RIBS_DEF = 60, SLAB_RIBS_MIN = 20, SLAB_RIBS_MAX = 400;
const SLAB_RIB_MAX = 140;
function slabP(s) {
  const st = s && SLAB_TYPES[s.st] ? s.st : 'solid';
  const cl = (v, lo, hi, d) => { const n = +v; return Number.isFinite(n) && v !== null && v !== '' ? Math.round(Math.max(lo, Math.min(hi, n)) * 10) / 10 : d; };
  const topT = cl(s && s.topT, SLAB_TOPT_MIN, SLAB_TOPT_MAX, SLAB_TOPT_DEF);
  const ribH = cl(s && s.ribH, SLAB_RIBH_MIN, SLAB_RIBH_MAX, SLAB_RIBH_DEF);
  const ribW = cl(s && s.ribW, SLAB_RIBW_MIN, SLAB_RIBW_MAX, SLAB_RIBW_DEF);
  const sMin = Math.max(SLAB_RIBS_MIN, ribW + 5);
  const ribS = cl(s && s.ribS, sMin, SLAB_RIBS_MAX, Math.max(sMin, SLAB_RIBS_DEF));
  const hasS2 = st === 'waffle' && s && s.ribS2 != null && s.ribS2 !== '' && Number.isFinite(+s.ribS2);
  const ribS2 = hasS2 ? cl(s.ribS2, sMin, SLAB_RIBS_MAX, ribS) : ribS;
  const rawA = +(s && s.ribAng);
  const normA = Number.isFinite(rawA) ? Math.round((((rawA % 180) + 180) % 180) * 10) / 10 : 0;
  const ribAng = normA >= 180 ? 0 : normA;
  const solidT = cl(s && s.t, 5, 100, 20);
  const totalT = st === 'solid' ? solidT : Math.round((topT + ribH) * 10) / 10;
  return { st, topT, ribH, ribW, ribS, ribS2, ribAng, totalT };
}
function cleanSlabStruct(s) {
  if (!s || typeof s !== 'object') return;
  const sp = slabP(s);
  if (sp.st === 'solid') {
    delete s.st; delete s.topT; delete s.ribH; delete s.ribW; delete s.ribS; delete s.ribS2; delete s.ribAng;
    return;
  }
  s.st = sp.st;
  if (sp.topT !== SLAB_TOPT_DEF) s.topT = sp.topT; else delete s.topT;
  if (sp.ribH !== SLAB_RIBH_DEF) s.ribH = sp.ribH; else delete s.ribH;
  if (sp.ribW !== SLAB_RIBW_DEF) s.ribW = sp.ribW; else delete s.ribW;
  const sDef = Math.max(SLAB_RIBS_MIN, sp.ribW + 5, SLAB_RIBS_DEF);
  if (sp.ribS !== sDef) s.ribS = sp.ribS; else delete s.ribS;
  if (sp.st === 'waffle' && sp.ribS2 !== sp.ribS) s.ribS2 = sp.ribS2; else delete s.ribS2;
  if (sp.ribAng) s.ribAng = sp.ribAng; else delete s.ribAng;
}
function slabRibAxes(pts, sp) {
  if (!pts || pts.length < 3 || sp.st === 'solid') return [];
  const rad = sp.ribAng * Math.PI / 180, c = Math.cos(rad), sn = Math.sin(rad);
  const axis = (dir, n, spacing) => {
    let v0 = Infinity, v1 = -Infinity;
    for (const p of pts) { const v = p.x * n.x + p.y * n.y; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const span = v1 - v0; if (span < 1) return null;
    const step = Math.max(spacing, span / SLAB_RIB_MAX), mid = (v0 + v1) / 2, hw = sp.ribW / 2;
    const kMax = Math.floor((span / 2 + hw - 0.5) / step);
    const vs = [];
    for (let k = -kMax; k <= kMax; k++) { const v = mid + k * step; if (v + hw > v0 + 0.5 && v - hw < v1 - 0.5) vs.push(v); }
    return { dir, n, vs, step, v0, v1 };
  };
  const d1 = { x: c, y: sn }, n1 = { x: -sn, y: c };
  const out = [];
  const a1 = axis(d1, n1, sp.ribS); if (a1 && a1.vs.length) out.push(a1);
  if (sp.st === 'waffle') {
    const a2 = axis(n1, d1, sp.ribS2); if (a2 && a2.vs.length) out.push(a2);
  }
  return out;
}
function slabSectionRibIvs(s, O, u, slabIvs) {
  const sp = slabP(s);
  if (sp.st === 'solid' || !slabIvs || !slabIvs.length) return [];
  const axes = slabRibAxes(s.pts, sp);
  if (!axes.length) return [];
  const hw = sp.ribW / 2, raw = [];
  for (const ax of axes) {
    const un = u.x * ax.n.x + u.y * ax.n.y, vO = O.x * ax.n.x + O.y * ax.n.y;
    if (Math.abs(un) > 1e-4) {
      for (const v of ax.vs) {
        const a = (v - hw - vO) / un, b = (v + hw - vO) / un;
        raw.push(a < b ? [a, b] : [b, a]);
      }
    } else if (ax.vs.some(v => Math.abs(vO - v) <= hw + 1e-4)) {
      for (const iv of slabIvs) raw.push([iv[0], iv[1]]);
    }
  }
  if (!raw.length) return [];
  raw.sort((a, b) => a[0] - b[0]);
  const merged = [raw[0].slice()];
  for (let i = 1; i < raw.length; i++) {
    const last = merged[merged.length - 1];
    if (raw[i][0] <= last[1] + 0.05) last[1] = Math.max(last[1], raw[i][1]);
    else merged.push(raw[i].slice());
  }
  const out = [];
  for (const [a0, a1] of slabIvs) {
    for (const [b0, b1] of merged) {
      const c0 = Math.max(a0, b0), c1 = Math.min(a1, b1);
      if (c1 - c0 > 0.2) out.push([c0, c1]);
    }
  }
  return out;
}
/* SLAB-STRUCT:END */
/* LIGHT-PARAM:BEGIN — aydınlatma elemanları (#120): saf JS, mcp/server.js ile birebir aynı (tests/lights.test.js karşılaştırır).
   Alanların hepsi isteğe bağlı, eski projeler değişmez: lon (0 = kapalı; yoksa açık), lm (lümen), lk (Kelvin) ya da lcol (özel renk),
   beam (spot açısı). Tek okuyucu lightP(o); temizleyici cleanLight(o). Tavan montajı mount: 'ceil' (kat yüksekliğini izler) ayrı bir alan. */
const LIGHT_DEFS = {
  lampCeil: { kind: 'point', lm: 1200, mount: 'ceil' }, pendant: { kind: 'point', lm: 800, mount: 'ceil' }, chandelier: { kind: 'point', lm: 2400, mount: 'ceil' },
  downlight: { kind: 'spot', lm: 600, mount: 'ceil', beam: 40 }, trackSpot: { kind: 'spot', lm: 1200, mount: 'ceil', beam: 30 },
  sconce: { kind: 'point', lm: 500, mount: 'wall' }, floorLamp: { kind: 'point', lm: 1000, mount: 'floor' }, tableLamp: { kind: 'point', lm: 450, mount: 'floor' },
  ledStrip: { kind: 'strip', lm: 900, mount: 'ceil' }, bollard: { kind: 'point', lm: 300, mount: 'floor' }, streetLamp: { kind: 'point', lm: 3000, mount: 'floor' },
  wallOut: { kind: 'point', lm: 600, mount: 'wall' },
};
const LIGHT_LM_MIN = 100, LIGHT_LM_MAX = 10000, LIGHT_K_MIN = 2200, LIGHT_K_MAX = 6500, LIGHT_K_DEF = 2700, LIGHT_BEAM_MIN = 10, LIGHT_BEAM_MAX = 120;
const LIGHT_TONES = { 2700: ['Sıcak', 'Warm'], 4000: ['Nötr', 'Neutral'], 6000: ['Soğuk', 'Cool'] };
const LIGHT_LEVELS = { dim: [0.5, 'Loş', 'Dim'], normal: [1, 'Normal', 'Normal'], bright: [2, 'Parlak', 'Bright'] }; // varsayılan lümenin katı
const isLightFix = o => !!(o && LIGHT_DEFS[o.type]);
// renk sıcaklığı → #rrggbb (Tanner Helland yaklaşımı)
function kelvinHex(k) {
  const t = Math.max(1000, Math.min(40000, +k || LIGHT_K_DEF)) / 100, c = v => Math.max(0, Math.min(255, Math.round(v)));
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return '#' + [r, g, b].map(v => c(v).toString(16).padStart(2, '0')).join('');
}
// → { kind, on, lm, k, col, beam, custom } ; aydınlatma değilse null
function lightP(o) {
  const d = o && LIGHT_DEFS[o.type]; if (!d) return null;
  const cl = (v, a, b) => Math.max(a, Math.min(b, v));
  const lm = +o.lm > 0 ? cl(Math.round(+o.lm), LIGHT_LM_MIN, LIGHT_LM_MAX) : d.lm;
  const k = +o.lk > 0 ? cl(Math.round(+o.lk), LIGHT_K_MIN, LIGHT_K_MAX) : LIGHT_K_DEF;
  const custom = typeof o.lcol === 'string' && /^#[0-9a-f]{6}$/i.test(o.lcol);
  return { kind: d.kind, on: o.lon !== 0, lm, k, col: custom ? o.lcol.toLowerCase() : kelvinHex(k), custom,
    beam: d.kind === 'spot' ? (+o.beam > 0 ? cl(Math.round(+o.beam), LIGHT_BEAM_MIN, LIGHT_BEAM_MAX) : d.beam) : null };
}
// geçersiz / varsayılan alanları siler, sınırları uygular (panel, normalizeProject, MCP)
function cleanLight(o) {
  if (!isLightFix(o)) return o;
  const d = LIGHT_DEFS[o.type], q = lightP(o);
  if (o.lon !== 0) delete o.lon;
  if (+o.lm > 0 && q.lm !== d.lm) o.lm = q.lm; else delete o.lm;
  if (+o.lk > 0 && q.k !== LIGHT_K_DEF) o.lk = q.k; else delete o.lk;
  if (q.custom) o.lcol = q.col; else delete o.lcol;
  if (d.kind === 'spot' && +o.beam > 0 && q.beam !== d.beam) o.beam = q.beam; else delete o.beam;
  return o;
}
// tavana sabit eşya (mount: 'ceil'): kotu = kat yüksekliği − eşya yüksekliği; f = eşyanın katı, H = o katın duvar yüksekliği
function ceilElev(o, H) { return Math.max(0, Math.round((+H || 0) - (+o.h || 0))); }
/* LIGHT-PARAM:END */
/* Işık veren parçalar (mobilya stüdyosu): parçanın light alanı (point = ampul, spot = aşağı koni, strip = şerit LED) eşyayı
   da bir ışık kaynağı yapar. Açık / kapalı eşyanın lon alanıdır (katalog armatürleriyle aynı); parça başına lm / lk / lcol / beam. */
function partLightP(p, o) {
  if (!p || !PART_LIGHTS.includes(p.light)) return null;
  const d = PART_LIGHT_DEF[p.light], cl = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v)));
  const lm = +p.lm > 0 ? cl(p.lm, LIGHT_LM_MIN, LIGHT_LM_MAX) : d.lm, k = +p.lk > 0 ? cl(p.lk, LIGHT_K_MIN, LIGHT_K_MAX) : LIGHT_K_DEF;
  const custom = typeof p.lcol === 'string' && /^#[0-9a-f]{6}$/i.test(p.lcol);
  return { kind: p.light === 'spot' ? 'spot' : 'point', strip: p.light === 'strip', on: !o || o.lon !== 0, lm, k, col: custom ? p.lcol.toLowerCase() : kelvinHex(k), custom,
    beam: p.light === 'spot' ? (+p.beam > 0 ? cl(p.beam, LIGHT_BEAM_MIN, LIGHT_BEAM_MAX) : d.beam) : null };
}
const partLit = o => !!(o && Array.isArray(o.parts) && o.parts.some(p => p && PART_LIGHTS.includes(p.light)));
const isLit = o => isLightFix(o) || partLit(o); // katalog armatürü ya da ışıklı parçası olan eşya
const litOn = o => isLightFix(o) ? lightP(o).on : o.lon !== 0;
// eşyanın ışıklı parçaları plan koordinatında: { q, x, y, z (eşya tabanından cm), len (şerit boyu), ang (şeridin plan açısı, °) }
function partLightSpots(o) {
  const s = partsScale(o), r = (+o.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), out = [];
  for (const p of o.parts || []) {
    const q = partLightP(p, o); if (!q) continue;
    const lx = p.x * s.sx, ly = p.y * s.sy, pw = p.w * s.sx, pd = p.d * s.sy;
    out.push({ q, x: o.x + lx * c - ly * sn, y: o.y + lx * sn + ly * c, z: (q.kind === 'spot' ? p.z : p.z + p.h / 2) * s.sz,
      len: q.strip ? Math.max(pw, pd) : 0, ang: (+p.rot || 0) + (+o.rot || 0) + (pw >= pd ? 0 : 90) });
  }
  return out;
}
const FURN_ELEV_MAX = 500, furnElev = o => (o && +o.elev ? Math.max(-FURN_ELEV_MAX, Math.min(FURN_ELEV_MAX, +o.elev)) : 0); // eksi: döşemenin altında (IFC'de birleşen alt seviye)
// duvar taban kotu: kata göre cm (eksi olabilir, yoksa 0). Tek okuyucu; IFC'de birleşen yardımcı seviyelerin kotunu korur
const WALL_ELEV_MAX = 500, wallElev = w => (w && +w.elev ? Math.max(-WALL_ELEV_MAX, Math.min(WALL_ELEV_MAX, +w.elev)) : 0);
// tüm eksenlerde döndürme: eşyanın isteğe bağlı rx / ry eğimi (derece; yok = dik). Merdiven, rampa ve çatı eğilmez
const NO_TILT_K = new Set(['stairs', 'ramp', 'roof']), furnTilted = o => !!(o && !NO_TILT_K.has(o.k) && (+o.rx || +o.ry));
const OPENINGS = [
  { id: 'door', name: 'Kapı', en: 'Door', w: 90, h: 210, sill: 0, icon: '🚪' },
  { id: 'double', name: 'Çift Kanatlı Kapı', en: 'Double Door', w: 160, h: 210, sill: 0, icon: '🚪' },
  { id: 'slide', name: 'Sürgülü Kapı', en: 'Sliding Door', w: 180, h: 210, sill: 0, icon: '↔️' },
  { id: 'arch', name: 'Açıklık / Kemer', en: 'Archway / Opening', w: 120, h: 210, sill: 0, icon: '⛩️' },
  { id: 'gate', name: 'Bahçe Kapısı', en: 'Garden Gate', w: 100, h: 110, sill: 0, icon: '🏡' },
  { id: 'gate2', name: 'Çift Kanatlı Bahçe Kapısı', en: 'Double Garden Gate', w: 300, h: 110, sill: 0, icon: '🏡' },
  { id: 'gateslide', name: 'Sürgülü Bahçe Kapısı', en: 'Sliding Garden Gate', w: 400, h: 110, sill: 0, icon: '↔️' },
  { id: 'gatewood', name: 'Ahşap Bahçe Kapısı', en: 'Wooden Garden Gate', w: 100, h: 120, sill: 0, icon: '🚪', extra: { gs: 'wood' } },
  { id: 'gatepicket', name: 'Çıtalı Bahçe Kapısı', en: 'Picket Garden Gate', w: 100, h: 110, sill: 0, icon: '🏡', extra: { gs: 'picket' } },
  { id: 'gateiron', name: 'Ferforje Bahçe Kapısı', en: 'Wrought-Iron Gate', w: 110, h: 150, sill: 0, icon: '⚜️', extra: { gs: 'iron' } },
  { id: 'gate2iron', name: 'Çift Kanatlı Ferforje Kapı', en: 'Double Wrought-Iron Gate', w: 320, h: 170, sill: 0, icon: '⚜️', extra: { gs: 'iron' } },
  { id: 'gateslats', name: 'Modern Çıtalı Kapı', en: 'Modern Slatted Gate', w: 110, h: 180, sill: 0, icon: '▤', extra: { gs: 'slats' } },
  { id: 'gatemesh', name: 'Tel Bahçe Kapısı', en: 'Wire Mesh Gate', w: 100, h: 150, sill: 0, icon: '🕸️', extra: { gs: 'mesh' } },
  { id: 'gateslidemetal', name: 'Sürgülü Araç Kapısı', en: 'Sliding Driveway Gate', w: 450, h: 160, sill: 0, icon: '🚗', extra: { gs: 'metal' } },
  { id: 'gap', name: 'Çit Boşluğu (Geçit)', en: 'Fence Gap (Opening)', w: 100, h: 110, sill: 0, icon: '⬚' },
  { id: 'window', name: 'Pencere', en: 'Window', w: 120, h: 120, sill: 90, icon: '🪟' },
  { id: 'window2', name: 'Geniş Pencere', en: 'Wide Window', w: 200, h: 140, sill: 70, icon: '🪟' },
  { id: 'wsmall', name: 'Küçük Pencere', en: 'Small Window', w: 60, h: 60, sill: 130, icon: '🪟' },
];
const OPDEF = Object.fromEntries(OPENINGS.map(o => [o.id, o]));
const FLOORS = { none: 'Düz renk', wood: 'Parke', tile: 'Fayans', carpet: 'Halı', marble: 'Mermer', concrete: 'Beton şap', stone: 'Dış mekan taşı', grass: 'Çim', water: 'Su', gravel: 'Çakıl', deck: 'Ahşap deck', asphalt: 'Asfalt', glass: 'Cam döşeme' };
const FLOORS_EN = { none: 'Solid color', wood: 'Wood parquet', tile: 'Tile', carpet: 'Carpet', marble: 'Marble', concrete: 'Polished concrete', stone: 'Outdoor stone', grass: 'Grass', water: 'Water', gravel: 'Gravel', deck: 'Wood deck', asphalt: 'Asphalt', glass: 'Glass floor' };
// Duvar boyası paleti (issue #12): [hex, TR, EN]
const PAINTS = [['#ffffff', 'Beyaz', 'White'], ['#f5f1e8', 'Kırık beyaz', 'Off-white'], ['#d6d3d1', 'Açık gri', 'Light grey'], ['#e7d8bf', 'Bej', 'Beige'], ['#b7c4a8', 'Adaçayı', 'Sage'], ['#9fb7c9', 'Gök mavisi', 'Sky blue'], ['#2f4058', 'Gece mavisi', 'Midnight blue'], ['#c8826b', 'Kiremit', 'Terracotta']];
const getFloors = () => (lang === 'en' ? FLOORS_EN : FLOORS);
const ROOMCOL = ['#bfdbfe', '#fde68a', '#bbf7d0', '#fecaca', '#e9d5ff', '#fed7aa', '#a5f3fc', '#fbcfe8'];

/* ---------- Proje durumu ---------- */
let P, fi = 0;
let hist = [], hi = -1;
const view = { x: 0, y: 0, z: 0.5 };
/* Uzaklaştırma sınırı (issue #38): 0.002 · ~1000 px = ~5 km. Böylece vaziyet
   planları, parsel sınırları ve çok binalı yerleşimler bütünüyle görülebilir. */
const MIN_ZOOM = 0.002, MAX_ZOOM = 40; // 40 px/cm: 1 mm = 4 px (detay çizimi); sınırda kısa bir uyarı çıkar
let tool = 'select', sel = [], placing = null;
const ui = { snap: true, angle: true, dims: true, outline: false, cur: null, raw: null, draw: null, typed: '', drag: null, space: false, cat: 0, q: '', view3d: false, viewElev: false, cut3d: false, dimStart: null, polyPts: null, calib: null, clip: null, boxSel: 'all', connWalls: true, oneSidedResize: false, shape: { kind: 'tri', n: 6, mode: 'object' }, shot: false };
const layersVis = { site: true, terrain: true, bg: true, rooms: true, walls: true, furn: true, furnLabel: true, furnIcon: true, lightArea: false, dims: true, sketch: true, underlay: true, north: true, notes: true }; // furnLabel / furnIcon (#84): yalnızca görünüm, veriye dokunmaz
// Kat izdüşümü (issue #26): hangi kat altlık olarak gösterilir ('prev' = bir alt kat) ve opaklığı — görünüm ayarı, projeye kaydedilmez
const underlay = { floor: 'prev', op: 0.2 };

// kat bazlı duvar yüksekliği (#59): Floor.wallH yoksa proje varsayılanı; kat aralığı = yükseklik + 20 cm döşeme
const floorH = f => (f && +f.wallH > 0 ? +f.wallH : P.wallH);
const curFloorH = () => floorH(P && P.floors ? P.floors[fi] : null);
// oda döşeme kalınlığı (#63): alan isteğe bağlı, yoksa 20 cm; 0 = eski ince yüzey
const ROOM_SLAB_T = 20, roomSlabT = r => (r && r.slabT != null && +r.slabT >= 0 ? Math.min(200, +r.slabT) : ROOM_SLAB_T);
// odanın kendi düzenleri ya da içinde olduğu grubun düzenleri var mı (#66)
const grpHasVars = (gid, min = 1) => !!gid && ((P.floors[fi] && P.floors[fi].groups) || []).some(g => g.id === gid && (g.vars || []).length >= min);
const FLOOR_LVL_MAX = 50000, VOID_DEP_MAX = 1000; // kat kotu ±500 m; döşeme boşluğunun çukur derinliği en çok 10 m
const FLOOR_H_MIN = 100, FLOOR_H_MAX = 3000, SLAB_OFF_MAX = 3000; // kat yüksekliği (en çok 30 m) ve döşeme kot farkı (±30 m)
// { key: [tr, en] } → <select> seçenekleri (merdiven / rampa / cam alanları)
const biOpts = m => Object.fromEntries(Object.entries(m).map(([kk, v]) => [kk, L(...v)]));
const newFloor = name => ({ id: uid(), name, walls: [], ops: [], furn: [], rooms: [], slabs: [], voids: [], zones: [], sections: [], axes: [], dims: [], texts: [], sketches: [], drafts: [], groups: [], slabFloor: 'none', slabColor: null });
const newProject = () => ({ v: 2, id: pid(), name: L('Yeni Proje', 'New Project'), grid: 10, gridType: 'square', wallT: 20, wallH: 270, bg: null, lib: { shapes: [] }, textures: [], floors: [newFloor(L('Zemin Kat', 'Ground Floor'))] });
const F = () => P.floors[fi];
const KINDS = { walls: 'wall', ops: 'op', furn: 'furn', rooms: 'room', slabs: 'slab', voids: 'void', zones: 'zone', sections: 'section', axes: 'axis', dims: 'dim', texts: 'text', sketches: 'sketch', drafts: 'draft' };
// Köşe listesiyle (pts) tanımlanan türler; POLY_KINDS kapalı poligonlar (köşe/kenar tutamaçları)
// a/b uçlu çizgi türleri: duvar, ölçü, kesit çizgisi (#30) — taşı/döndür/aynala/ölçekle bunları birlikte işler
const AB_KINDS = new Set(['wall', 'dim', 'section', 'axis']);
const PTS_KINDS = new Set(['room', 'sketch', 'slab', 'void', 'draft', 'zone']), POLY_KINDS = new Set(['room', 'slab', 'void', 'zone']);
// Döşeme boşluğu türleri (issue #23)
const VOID_TYPES = { stair: ['Merdiven boşluğu', 'Stairwell'], shaft: ['Şaft', 'Shaft'], atrium: ['Galeri boşluğu', 'Atrium / void'], roof: ['Çatı açıklığı', 'Roof opening'] };
function find(id, f = F()) {
  if (typeof id === 'string' && id.includes('~')) id = id.split('~')[0]; // eğri duvar parçası (#202) → asıl duvar
  if (id === 'bg' && P && P.bg) { P.bg.id = 'bg'; return { kind: 'bg', arr: null, o: P.bg }; }
  for (const arr in KINDS) { const o = f[arr].find(x => x.id === id); if (o) return { kind: KINDS[arr], arr, o }; }
  return null;
}
const selObjs = () => sel.map(id => find(id) || (ui.view3d ? findAnyFloor(id) : null)).filter(Boolean);
function toggleSel3D(cur, ids, add) {
  const uniq = [...new Set(ids)];
  if (!add) return uniq;
  if (uniq.length && uniq.every(id => cur.includes(id))) return cur.filter(id => !uniq.includes(id));
  return [...cur, ...uniq.filter(id => !cur.includes(id))];
}
function findAnyFloor(id) {
  // 3B tüm katları çizer; kimlikler katlar arası zaten benzersizdir
  if (id === 'bg' && P && P.bg) { P.bg.id = 'bg'; return { kind: 'bg', arr: null, o: P.bg, floor: F(), floorIdx: fi }; }
  for (let i = 0; i < P.floors.length; i++) {
    const fl = P.floors[i];
    for (const arr in KINDS) { const o = fl[arr].find(x => x.id === id); if (o) return { kind: KINDS[arr], arr, o, floor: fl, floorIdx: i }; }
  }
  return null;
}
// 3B'de başka kattaki bir nesne seçilince etkin kat onu izler: yan panel, düzenleme ve silme o katta çalışır (#82)
function followSelFloor(fd) {
  if (!fd || fd.floorIdx == null || fd.floorIdx === fi) return false;
  fi = fd.floorIdx; render(); renderFloors(); syncLayerUI();
  return true;
}
// 3B'de seçim hangi katta: panelde küçük rozet (tek katlı projede gereksiz)
function floorBadgeHtml() {
  if (!ui.view3d || P.floors.length < 2) return '';
  const fls = new Set(selObjs().map(x => x.floorIdx).filter(v => v != null));
  const txt = fls.size > 1 ? L('Birden fazla kat', 'Multiple floors') : esc(F().name);
  return `<p class="muted flbadge">📍 ${L('Kat', 'Floor')}: <b>${txt}</b></p>`;
}
function groupMemberIdsAny(grp) {
  const ids = [];
  for (const fl of P.floors) for (const k in KINDS) for (const o of fl[k]) if (o.grp === grp) ids.push(o.id);
  return ids;
}

/* ---------- Geometri ---------- */
function segProj(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1e-9;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1);
  const q = { x: a.x + dx * t, y: a.y + dy * t };
  return { t, q, d: dist(p, q) };
}
const wLen = w => dist(w.a, w.b);
/* CURVED-WALL:BEGIN ---------- Eğri duvarlar (#202) ----------
   İsteğe bağlı w.bulge (cm, işaretli sehim): a → b kirişinin ortasından duvar normaline (−uy, ux) doğru yayın tepe
   noktasına uzaklık; |bulge| ≤ kiriş / 2 (en çok yarım daire), yok = düz duvar (eski projeler aynı). Duvarın uçları,
   kalınlığı, yüksekliği ve tipi aynı kalır. Kapı / pencerenin d'si yay boyunca ölçülür.
   Çizim için tek yol: expandCurved(f) eğri duvarı düz parçalara böler (her açıklık kendi düz parçasına oturur, gerisi
   7,5°'lik dilimler) ve açıklıkları o parçalara taşır; visFloor bunu çağırdığı için 2B, köşe dolguları, 3B, kesit /
   görünüş, yürüme, DXF / IFC / Revit dışa aktarma ve oda algılama ek kod gerektirmez. Parçalar id~k kimliği ve pid
   (asıl duvar) taşır; seçim ve 3B tıklama asıl duvara döner (find, wallSvg, build3D). */
const BULGE_MIN = 0.5;
const isCurved = w => !!(w && w.bulge && Math.abs(+w.bulge) >= BULGE_MIN && Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 1);
function wallArc(w) {
  if (!isCurved(w)) return null;
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy, ny = ux;
  const h = L / 2, s = Math.max(-h, Math.min(h, +w.bulge)), r = (h * h + s * s) / (2 * Math.abs(s));
  const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2, k = s - Math.sign(s) * r;
  const c = { x: mx + nx * k, y: my + ny * k }, apex = { x: mx + nx * s, y: my + ny * s };
  const a0 = Math.atan2(w.a.y - c.y, w.a.x - c.x), th = 2 * Math.asin(Math.min(1, h / r));
  // dönüş yönü: yayın ortası tepe noktasına düşen yön
  const mid = dir => ({ x: c.x + r * Math.cos(a0 + dir * th / 2), y: c.y + r * Math.sin(a0 + dir * th / 2) });
  const dir = Math.hypot(mid(1).x - apex.x, mid(1).y - apex.y) <= Math.hypot(mid(-1).x - apex.x, mid(-1).y - apex.y) ? 1 : -1;
  return { c, r, a0, sweep: dir * th, len: r * th, s };
}
// yay boyunca d (cm, a ucundan) noktası ve teğet açısı (derece, a → b yönünde)
function arcAt(A, d) {
  const f = A.len ? Math.max(0, Math.min(1, d / A.len)) : 0, an = A.a0 + A.sweep * f, sg = Math.sign(A.sweep) || 1;
  return { x: A.c.x + A.r * Math.cos(an), y: A.c.y + A.r * Math.sin(an), ang: Math.atan2(Math.cos(an) * sg, -Math.sin(an) * sg) * 180 / Math.PI };
}
// noktanın yay üstündeki izdüşümü: { t (0..1), d (yay boyu), q (nokta), dist }
function arcProject(A, p) {
  const sg = Math.sign(A.sweep) || 1, tw = 2 * Math.PI;
  let dl = (Math.atan2(p.y - A.c.y, p.x - A.c.x) - A.a0) * sg; dl = ((dl % tw) + tw) % tw;
  const th = Math.abs(A.sweep);
  let t = dl <= th ? dl / th : (dl - th < tw - dl ? 1 : 0);
  const q = arcAt(A, t * A.len);
  return { t, d: t * A.len, q: { x: q.x, y: q.y }, dist: Math.hypot(p.x - q.x, p.y - q.y), ang: q.ang };
}
// duvar boyu: eğri duvarda yay uzunluğu (açıklıkların d'si buna göre)
const wallLen = w => { const A = wallArc(w); return A ? A.len : Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y); };
// eğri duvarın orta çizgisi (2B seçim vurgusu, ölçü etiketi): n + 1 nokta
function arcPts(A, n) { const out = []; for (let i = 0; i <= n; i++) out.push(arcAt(A, A.len * i / n)); return out; }
function expandCurved(f) {
  if (!f || !f.walls || !f.walls.some(isCurved)) return f;
  const g = Object.assign({}, f), walls = [], ops = [], byWall = new Map();
  for (const o of f.ops || []) { if (!byWall.has(o.wall)) byWall.set(o.wall, []); byWall.get(o.wall).push(o); }
  g._curved = [];
  for (const w of f.walls) {
    const A = wallArc(w);
    if (!A) { walls.push(w); continue; }
    g._curved.push(w);
    const os = byWall.get(w.id) || [];
    const spans = os.map(o => { const ow = Math.min(+o.w || 0, A.len), od = clamp(+o.d || 0, ow / 2, A.len - ow / 2); return [od - ow / 2, od + ow / 2, o]; });
    const n = Math.max(4, Math.ceil(Math.abs(A.sweep) / (Math.PI / 24)));
    let br = [];
    // dilim noktaları açıklığın içine ve kenarına 1 cm’den yakın düşmez (yoksa açıklık iki parçaya bölünür ve kaybolur)
    for (let i = 1; i < n; i++) { const d = A.len * i / n; if (!spans.some(([s0, s1]) => d > s0 - 1 && d < s1 + 1)) br.push(d); }
    for (const [s0, s1] of spans) br.push(s0, s1);
    br.push(0, A.len); br = br.map(d => clamp(d, 0, A.len)); br.sort((p, q) => p - q); br = br.filter((d, i) => !i || d - br[i - 1] > 0.5); br[br.length - 1] = A.len;
    const placed = new Set(), B = w.wt === 'curtain' ? curtainBays(w) : 0, posts = w.wt === 'railing' || w.wt === 'fence' ? lowWallPosts(w, A.len, os) : null;
    for (let k = 0; k + 1 < br.length; k++) {
      const d0 = br[k], d1 = br[k + 1], p0 = arcAt(A, d0), p1 = arcAt(A, d1);
      if (d1 - d0 < 0.25) continue;
      const sw = Object.assign({}, w, { id: w.id + '~' + k, pid: w.id, po: d0, arc: { d0, d1, len: A.len, B, posts }, a: { x: p0.x, y: p0.y }, b: { x: p1.x, y: p1.y } });
      for (const key of ['bulge', 'top', 'angles', 'pivot', 'posIdx', 'acc', 'bel', 'mul', 'mulN']) delete sw[key];
      walls.push(sw);
      const ch = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      for (const [s0, s1, o] of spans) if (!placed.has(o) && s0 >= d0 - 0.5 && s1 <= d1 + 0.5 && placed.add(o)) ops.push(Object.assign({}, o, { wall: sw.id, d: ch / 2, w: Math.min(o.w, ch) }));
    }
  }
  const cw = new Set(g._curved.map(w => w.id));
  for (const o of f.ops || []) if (!cw.has(o.wall)) ops.push(o);
  g.walls = walls; g.ops = ops;
  return g;
}
// 2B: eğri duvarın yay boyu etiketi (tepe noktasının dışında)
function curvedDimSvg(w) {
  const A = wallArc(w); if (!A || A.len < 30) return '';
  const C = pal(), m = arcAt(A, A.len / 2), fs = clamp(13 / view.z, 9, 40), out = Math.sign(A.s), L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const nx = -(w.b.y - w.a.y) / L, ny = (w.b.x - w.a.x) / L, off = w.t / 2 + fs * 0.9;
  let ang = m.ang; if (ang > 90 || ang <= -90) ang += 180;
  return `<text transform="translate(${m.x + nx * out * off} ${m.y + ny * out * off}) rotate(${ang})" text-anchor="middle" dominant-baseline="middle" font-size="${fs}" fill="${C.sub}" stroke="${C.halo}" stroke-width="${fs * 0.25}" paint-order="stroke" font-family="Segoe UI,sans-serif" pointer-events="none">⌒ ${fmtLen(A.len)}${wallTag(w)}</text>`;
}
// eğriliği bırakınca / alandan: |bulge| ≤ kiriş / 2, çok küçükse düz
function setBulge(w, v) {
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), b = Math.round(Math.max(-L / 2, Math.min(L / 2, +v || 0)) * 10) / 10;
  if (Math.abs(b) < BULGE_MIN) delete w.bulge; else w.bulge = b;
}
// kayıtlı / dış kaynaklı eğrilik (normalizeProject, MCP): sayı değilse sil, değilse sınırla
function cleanBulge(w) { if (!w || w.bulge == null) return; if (!Number.isFinite(+w.bulge)) { delete w.bulge; return; } setBulge(w, +w.bulge); }
/* CURVED-WALL:END */
const wAng = w => Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
const wallPivot = w => w.pivot === 'b' ? 'b' : 'a';
const wallFree = w => w.pivot === 'b' ? 'a' : 'b';
function wallDeg(w) {
  const pv = w[wallPivot(w)], fr = w[wallFree(w)];
  const d = Math.atan2(fr.y - pv.y, fr.x - pv.x) * 180 / Math.PI;
  return Math.round(((d % 360) + 360) % 360 * 10) / 10;
}
function setWallDeg(w, deg, syncPos = false) {
  const L = wLen(w) || 100, pv = w[wallPivot(w)], fk = wallFree(w);
  const norm = Math.round((((+deg || 0) % 360) + 360) % 360 * 10) / 10;
  const rad = norm * Math.PI / 180;
  w[fk] = { x: Math.round((pv.x + Math.cos(rad) * L) * 100) / 100, y: Math.round((pv.y + Math.sin(rad) * L) * 100) / 100 };
  if (syncPos && Array.isArray(w.angles) && w.angles.length) {
    const idx = clamp(w.posIdx ?? 0, 0, w.angles.length - 1);
    w.posIdx = idx; w.angles[idx] = norm;
  }
}
function cycleWallPos(w) {
  if (!Array.isArray(w.angles) || w.angles.length < 2) return false;
  w.posIdx = ((w.posIdx ?? 0) + 1) % w.angles.length;
  setWallDeg(w, w.angles[w.posIdx], false);
  return true;
}
// Duvar birleşimleri (issue #14): uçları çakışan duvarlar için köşe dolgusu poligonu.
// Duvar gövdeleri birleşim noktasında düz (butt) biter; bu poligon dış köşeyi miter
// noktasına kadar doldurur (çok dar açılarda pah kırar). 2B ve 3B aynı veriyi kullanır.
function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// Duvar tipleri: dolu / cam cephe / korkuluk / bahçe çiti (#71, #73)
const WALL_TYPES = ['solid', 'curtain', 'railing', 'fence'];
const MUL_DEF = 120;                                   // cam cephe dikme modülü (cm), alan yoksa
const LOW_WALL = { railing: { h: 100, t: 6, post: 120, bar: 12 }, fence: { h: 110, t: 8, post: 200, bar: 15 } };
function isLowWall(w) { return !!LOW_WALL[w && w.wt]; }
// korkuluk stili (rs): dikmeli (varsayılan) / cam panel / yatay çubuk-halat / dolu parapet; çit kendi çıtalı görünümünü korur
const RAIL_STYLES = { bars: ['Dikmeli', 'Vertical bars'], glass: ['Cam panel', 'Glass panel'], cable: ['Yatay çubuk / halat', 'Horizontal bars / cable'], solid: ['Dolu parapet', 'Solid parapet'] };
function railStyle(w) { return w && (w.wt === 'railing' || w.k === 'stairs' || w.k === 'ramp') && RAIL_STYLES[w.rs] ? w.rs : 'bars'; } // korkuluk duvarı, merdiven ve rampa
/* Bahçe çiti stili (fs, #215): ahşap dikmeli (varsayılan: alanı olmayan eski çitler aynen açılır) / taş bahçe duvarı / ayaklı tuğla
   duvar / taş kaide + ferforje / yatay çıta / tel örgü panel / yeşil çit. fenceStyle() tek okuyucudur. FENCE_SPEC: stile geçerken
   önerilen yükseklik h ve kalınlık t (duvar hâlâ önceki stilin ölçüsündeyse), post = dikme / ayak aralığı (0 = yok), ps = ayak
   kalınlığı / çit kalınlığı, pmin = en ince ayak, base = kaide yüksekliği. */
const FENCE_STYLES = { picket: ['Ahşap dikmeli', 'Wood pickets'], stone: ['Taş bahçe duvarı', 'Stone garden wall'], brick: ['Tuğla duvar, ayaklı', 'Brick wall with piers'], iron: ['Taş kaide + ferforje', 'Stone base + iron pickets'], slats: ['Yatay çıta (mahremiyet)', 'Horizontal privacy slats'], mesh: ['Tel örgü / panel', 'Wire mesh / panel'], hedge: ['Yeşil çit (bitki)', 'Hedge'] };
const FENCE_SPEC = {
  picket: { h: 110, t: 8, post: 200 }, stone: { h: 150, t: 35, post: 0 }, brick: { h: 160, t: 25, post: 300, ps: 1.5 },
  iron: { h: 170, t: 30, post: 250, ps: 1.25, base: 50 }, slats: { h: 180, t: 8, post: 180, pmin: 9 }, mesh: { h: 150, t: 5, post: 250 }, hedge: { h: 140, t: 60, post: 0 }
};
function fenceStyle(w) { return w && w.wt === 'fence' && FENCE_STYLES[w.fs] ? w.fs : 'picket'; }
// stil değiştir: yükseklik / kalınlık önceki stilin önerisindeyse yenisine geçer (elle girilmiş ölçü korunur)
function setFenceStyle(w, v) {
  if (!w || w.wt !== 'fence') return;
  const a = FENCE_SPEC[fenceStyle(w)], k = FENCE_STYLES[v] ? v : 'picket', b = FENCE_SPEC[k];
  if (w.h === a.h) w.h = b.h; if (w.t === a.t) w.t = b.t;
  if (k === 'picket') delete w.fs; else w.fs = k;
}
function cleanFence(w) { if (w && w.fs != null && (w.wt !== 'fence' || !FENCE_STYLES[w.fs] || w.fs === 'picket')) delete w.fs; }
/* Bahçe kapıları: çit / korkuluk üstündeki door / double / slide açıklığı açılıp kapanan bir kanattır (2B, 3B, yürüme modu tıklaması
   kapı gibi açar), arch boş geçittir. Kanat çitin stilini izler (gateKind), rengi op.color ya da çitin rengi (gateCol). */
const GATE_TYPES = new Set(['door', 'double', 'slide']);
const isGate = (o, w) => !!o && !!w && isLowWall(w) && GATE_TYPES.has(o.type);
// kapı stili (op.gs, isteğe bağlı; yok = çitin stiline uyar): kanadın dolgusu ve varsayılan rengi
const GATE_STYLES = { wood: ['Ahşap tahta', 'Wood planks'], picket: ['Ahşap çıtalı', 'Wood pickets'], iron: ['Ferforje', 'Wrought iron'], slats: ['Modern yatay çıta', 'Modern horizontal slats'], mesh: ['Tel', 'Wire mesh'], metal: ['Dolu metal', 'Solid metal'], glass: ['Cam', 'Glass'] };
const GATE_STYLE_KIND = { wood: 'boards', picket: 'picket', iron: 'bars', slats: 'slats', mesh: 'mesh', metal: 'solid', glass: 'glass' };
const GATE_STYLE_COL = { wood: '#8b5e3c', picket: '#a47148', iron: '#2b2d31', slats: '#6b4a2f', mesh: '#4b5563', metal: '#374151', glass: '#6b7280' };
const gateStyle = o => o && Object.prototype.hasOwnProperty.call(GATE_STYLES, o.gs) ? o.gs : '';
function gateKind(w, o) {
  if (gateStyle(o)) return GATE_STYLE_KIND[o.gs];
  if (w.wt === 'railing') return railStyle(w);
  const s = fenceStyle(w); return s === 'iron' ? 'bars' : s === 'slats' ? 'slats' : s === 'mesh' ? 'mesh' : 'boards';
}
function gateCol(o, w, lt = true) {
  if (o && o.color) return o.color;
  if (gateStyle(o)) return GATE_STYLE_COL[o.gs];
  if (w.wt === 'railing') return w.color || (railStyle(w) === 'solid' ? (lt ? '#faf8f5' : '#e2e8f0') : (lt ? '#6b7280' : '#9ca3af'));
  const s = fenceStyle(w);
  if (s === 'iron') return '#2b2d31';
  if (s === 'mesh') return w.color || '#4b5563';
  if (s === 'picket') return w.color || (lt ? '#a47148' : '#8b5e3c');
  return s === 'slats' ? (w.color || '#8b5e3c') : '#8b5e3c';
}
// kanadın kapı ayaklarından iç payı (ayak yarısı + 1 cm); ayaksız taş duvar / yeşil çit / dolu parapette 1 cm
function gateInset(w, L, ops) {
  if (!lowWallPosts(w, L, ops).length || (w.wt === 'railing' && railStyle(w) === 'solid')) return 1;
  const t = Math.max(2, +w.t || LOW_WALL[w.wt].t);
  return (w.wt === 'fence' ? (fenceStyle(w) === 'picket' ? Math.max(8, t) : fencePs(w)) : Math.max(4, Math.min(t, 6))) / 2 + 1;
}
// sürgülü bahçe kapısı hangi yana kaysın: kapının iki yanındaki boş çit uzun olan yana (diğer açıklıklar ve duvar ucu sınır);
// eşitse a ucuna (flip 0). ops = aynı duvardaki diğer açıklıklar. Elle ↔ Yön her zaman üstündür (yalnız yerleştirirken / türe geçerken seçilir)
function gateSlideFlip(L, d, w, ops) {
  const s = d - w / 2, e = d + w / 2, runs = lowWallSolid(L, ops);
  const room = x => { const r = runs.find(r => r[0] <= x + 0.5 && r[1] >= x - 0.5); return r ? r : null; };
  const ra = room(s), rb = room(e), A = ra ? s - ra[0] : 0, B = rb ? rb[1] - e : 0;
  return B > A + 1 ? 1 : 0;
}
// kesit / görünüş için kapı kanatları, duvar boyunca cm: kapalı = boşluğu dolduran kanat(lar), açık kanat = menteşede ince kenar
// (bakana dik döner), açık sürgü = kaydığı yer; side = kanadın duvardan hangi yana çıktığı (sürgü çitin yanında)
function gateLeaves(w, L, ops, o) {
  const ins = gateInset(w, L, ops), s = Math.max(0, o.d - o.w / 2) + ins, e = Math.min(L, o.d + o.w / 2) - ins, sp = e - s;
  if (sp < 10) return [];
  if (o.type === 'slide') { const k = o.open ? (o.flip ? 1 : -1) * sp : 0; return [{ a: s + k, b: e + k, side: true }]; }
  if (!o.open) return o.type === 'double' ? [{ a: s, b: s + sp / 2 }, { a: s + sp / 2, b: e }] : [{ a: s, b: e }];
  return (o.type === 'double' ? [s, e] : [o.flip ? e : s]).map(h => h === e ? { a: h - 4, b: h, edge: true } : { a: h, b: h + 4, edge: true });
}
// kapı kanatlarının plandaki dörtgenleri (şu anki hâli: kapalı / açık), cm: Revit dışa aktarımı DirectShape olarak kurar
function gatePlanQuads(w, L, ops, o) {
  const ins = gateInset(w, L, ops), s = Math.max(0, o.d - o.w / 2) + ins, e = Math.min(L, o.d + o.w / 2) - ins, sp = e - s;
  if (sp < 10) return [];
  const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, sd = o.side || 1;
  const along = (a, b, k0, k1) => [[a, k0], [b, k0], [b, k1], [a, k1]].map(([d, k]) => ({ x: w.a.x + ux * d - uy * k, y: w.a.y + uy * d + ux * k }));
  if (o.type === 'slide') { const sh = o.open ? (o.flip ? 1 : -1) * sp : 0, z = sd * (Math.max(2, +w.t || 8) / 2 + 3); return [along(s + sh, e + sh, z - 2, z + 2)]; }
  const lw = o.type === 'double' ? sp / 2 - 0.5 : sp;
  return (o.type === 'double' ? [[s, 1], [e, -1]] : [[o.flip ? e : s, o.flip ? -1 : 1]]).map(([h, g]) => o.open ? along(h, h + g * 4, 0, sd * lw) : along(h, h + g * lw, -2, 2));
}
const fencePs = w => { const sp = FENCE_SPEC[fenceStyle(w)]; return Math.max(sp.pmin || 5, (+w.t || 8) * (sp.ps || 1)); }; // 2B / 3B ayak kalınlığı
function isSolidWall(w) { return !w.wt || w.wt === 'solid'; }
// cam cephe bölme sayısı: mulN (ara dikme adedi) varsa o + 1, yoksa uzunluk / modül (#71)
function curtainBays(w) {
  if (w.mulN != null && +w.mulN >= 0) return Math.max(1, Math.round(+w.mulN) + 1);
  const L = wallLen(w) || 1, m = +w.mul > 0 ? +w.mul : MUL_DEF;
  return Math.max(1, Math.round(L / m));
}
// cam cephe yatay kayıt (transom) sıra sayısı (#250): trN (ara yatay profil adedi) varsa o + 1,
// yoksa tr (aralık cm) varsa round(H / tr), ikisi de yoksa 1 (ara yatay profil yok — eski projeler değişmez)
function curtainRows(w, H = +w.h || 270) {
  if (!w) return 1;
  if (Array.isArray(w.trY) && w.trY.length) return curtainTransoms(w, H).length + 1;
  if (w.trN != null && +w.trN >= 0) return Math.max(1, Math.min(101, Math.round(+w.trN) + 1));
  if (w.tr != null && +w.tr > 0) return Math.max(1, Math.min(101, Math.round(H / +w.tr)));
  return 1;
}
// serbest yatay profil kotları: trY (cm, duvar tabanından, artan) varsa tr / trN'nin önüne geçer; duvar boyunun üstünde kalanlar çizilmez
const TR_Y_MAX = 100;
function cleanTrY(v) {
  if (!Array.isArray(v)) return null;
  const out = [...new Set(v.map(x => Math.round(+x * 10) / 10).filter(y => Number.isFinite(y) && y >= 1 && y <= 2000))].sort((a, b) => a - b).slice(0, TR_Y_MAX);
  return out.length ? out : null;
}
// panelde yazılan kot listesi → cm dizisi ("90, 230" · "90; 230" · imperial: 3' ; 7' 6"); boş = profil yok, hatalı = null
function parseTrY(s, imp) {
  const t = String(s == null ? '' : s).trim(); if (!t) return [];
  const parts = t.split(imp ? /[;,]/ : /;|,\s+|\s+/).map(x => x.trim()).filter(Boolean), out = [];
  for (const x of parts) { const v = parseLen(x, imp ? 'ft' : 'cm'); if (v == null || !Number.isFinite(v)) return null; out.push(v); }
  return out;
}
function curtainTransoms(w, H = +w.h || 270) {
  if (w && Array.isArray(w.trY) && w.trY.length) return w.trY.filter(y => y > 0 && y < H);
  const nR = curtainRows(w, H), out = [];
  for (let i = 1; i < nR; i++) out.push(H * i / nR);
  return out;
}
// tek bir yatay kaydın [0, L] boyunca görünür aralıkları: eğimli üstün altında ve açıklıkların dışında kalır (#250)
function curtainTransomRuns(w, L, y, ops = [], rail = 5) {
  const H = +w.h || 270;
  if (!(L > 0) || y <= rail + 1 || y >= H - rail - 1) return [];
  let runs;
  if (typeof wallTopOn === 'function' && wallTopOn(w)) {
    const tp = wallTopPts(w, 0, L), thr = y + rail;
    runs = [];
    for (let i = 0; i + 1 < tp.length; i++) {
      const [d0, h0] = tp[i], [d1, h1] = tp[i + 1];
      if (d1 <= d0) continue;
      let a = null, b = null;
      if (h0 >= thr && h1 >= thr) { a = d0; b = d1; }
      else if (h0 >= thr && h1 < thr) { a = d0; b = d0 + (d1 - d0) * (thr - h0) / (h1 - h0); }
      else if (h0 < thr && h1 >= thr) { a = d0 + (d1 - d0) * (thr - h0) / (h1 - h0); b = d1; }
      if (a != null && b > a + 0.01) {
        if (runs.length && a <= runs[runs.length - 1][1] + 0.05) runs[runs.length - 1][1] = Math.max(runs[runs.length - 1][1], b);
        else runs.push([a, b]);
      }
    }
  } else runs = [[0, L]];
  for (const o of ops || []) {
    const sy0 = (+o.sill || 0) - 2, sy1 = (+o.sill || 0) + (+o.h || 0) + 2;
    if (y <= sy0 || y >= sy1) continue;
    const ox0 = (+o.d || 0) - (+o.w || 0) / 2, ox1 = (+o.d || 0) + (+o.w || 0) / 2;
    const next = [];
    for (const [r0, r1] of runs) {
      if (ox1 <= r0 || ox0 >= r1) { next.push([r0, r1]); continue; }
      if (ox0 > r0) next.push([r0, ox0]);
      if (ox1 < r1) next.push([ox1, r1]);
    }
    runs = next;
  }
  return runs.filter(([a, b]) => b - a >= 2);
}
function cleanCurtain(w) {
  if (!w) return;
  if (w.wt !== 'curtain') { delete w.mul; delete w.mulN; delete w.tr; delete w.trN; delete w.trY; return; }
  if (w.trY != null) { const c = cleanTrY(w.trY); if (c) { w.trY = c; delete w.tr; delete w.trN; return; } delete w.trY; }
  if (w.trN != null) {
    const n = Number.isFinite(+w.trN) ? clamp(Math.round(+w.trN), 0, 100) : -1;
    delete w.tr;
    if (n > 0) w.trN = n; else delete w.trN;
  } else if (w.tr != null) {
    const m = Number.isFinite(+w.tr) ? Math.round(+w.tr) : 0;
    if (m > 0) w.tr = clamp(m, 20, 1000); else delete w.tr;
  }
}
/* COMP-LAYERS:BEGIN — katmanlı duvar, döşeme ve çatı yapısı (#236); app.js ve mcp/server.js aynı bloğu paylaşır */
const COMP_MAX = 12;
const COMP_ROLES = {
  cladding:   { tr: 'Dış kaplama',      en: 'Exterior cladding',  col: '#d6c7b2', hatch: 'solid' },
  plaster:    { tr: 'Sıva',             en: 'Plaster / Render',   col: '#ece7df', hatch: 'dots' },
  insul:      { tr: 'Isı yalıtımı',     en: 'Insulation',         col: '#f6d365', hatch: 'insul' },
  brick:      { tr: 'Tuğla / duvar',    en: 'Brick / Masonry',    col: '#c26b4a', hatch: 'brick' },
  concrete:   { tr: 'Betonarme',        en: 'Concrete',           col: '#9ca3af', hatch: 'concrete' },
  stud:       { tr: 'U-C profil + yün', en: 'Stud + Rockwool',    col: '#cbd5e1', hatch: 'stud' },
  drywall:    { tr: 'Alçıpan',          en: 'Drywall / Gypsum',   col: '#f1f5f9', hatch: 'dots' },
  screed:     { tr: 'Şap',              en: 'Screed',             col: '#b8bec7', hatch: 'dots' },
  waterproof: { tr: 'Su yalıtımı',      en: 'Waterproofing',      col: '#334155', hatch: 'solid' },
  timber:     { tr: 'Ahşap / karkas',   en: 'Timber / Framing',   col: '#b08968', hatch: 'wood' },
  finish:     { tr: 'Kaplama / döşeme', en: 'Surface finish',     col: '#c79b6d', hatch: 'solid' },
  air:        { tr: 'Hava boşluğu',     en: 'Air cavity',         col: '#e0f2fe', hatch: 'none' },
};
const COMP_PRESETS = {
  wall_brick_insul: {
    kind: 'wall', tr: 'Mantolamalı tuğla (29 cm)', en: 'Insulated brick (29 cm)',
    layers: [
      { role: 'plaster', t: 2, col: '#ece7df' },
      { role: 'insul', t: 6, col: '#f6d365' },
      { role: 'brick', t: 19, col: '#c26b4a' },
      { role: 'plaster', t: 2, col: '#f5f1e8' },
    ],
  },
  wall_drywall: {
    kind: 'wall', tr: 'Alçıpan bölme (12.5 cm)', en: 'Drywall partition (12.5 cm)',
    layers: [
      { role: 'drywall', t: 1.5, col: '#f1f5f9' },
      { role: 'stud', t: 9.5, col: '#cbd5e1' },
      { role: 'drywall', t: 1.5, col: '#f1f5f9' },
    ],
  },
  wall_concrete: {
    kind: 'wall', tr: 'Yalıtımlı beton (32 cm)', en: 'Insulated concrete (32 cm)',
    layers: [
      { role: 'cladding', t: 2, col: '#d6c7b2' },
      { role: 'insul', t: 8, col: '#f6d365' },
      { role: 'concrete', t: 20, col: '#9ca3af' },
      { role: 'plaster', t: 2, col: '#f5f1e8' },
    ],
  },
  slab_floor: {
    kind: 'slab', tr: 'Standart döşeme (24 cm)', en: 'Standard floor slab (24 cm)',
    layers: [
      { role: 'finish', t: 2, col: '#c79b6d', fin: 'wood' },
      { role: 'screed', t: 5, col: '#b8bec7' },
      { role: 'concrete', t: 15, col: '#9ca3af' },
      { role: 'plaster', t: 2, col: '#ece7df' },
    ],
  },
  slab_terrace: {
    kind: 'slab', tr: 'Yalıtımlı teras (32 cm)', en: 'Insulated terrace (32 cm)',
    layers: [
      { role: 'finish', t: 2, col: '#cbd5e1', fin: 'tile' },
      { role: 'screed', t: 5, col: '#b8bec7' },
      { role: 'waterproof', t: 1, col: '#334155' },
      { role: 'insul', t: 8, col: '#f6d365' },
      { role: 'concrete', t: 15, col: '#9ca3af' },
      { role: 'plaster', t: 1, col: '#ece7df' },
    ],
  },
  roof_pitched: {
    kind: 'roof', tr: 'Eğimli çatı (26 cm)', en: 'Pitched roof build-up (26 cm)',
    layers: [
      { role: 'finish', t: 3, col: '#b45309' },
      { role: 'air', t: 3, col: '#e0f2fe' },
      { role: 'waterproof', t: 1, col: '#334155' },
      { role: 'insul', t: 12, col: '#f6d365' },
      { role: 'timber', t: 5, col: '#b08968' },
      { role: 'drywall', t: 2, col: '#f1f5f9' },
    ],
  },
  roof_flat: {
    kind: 'roof', tr: 'Düz sıcak çatı (30 cm)', en: 'Flat warm roof (30 cm)',
    layers: [
      { role: 'finish', t: 4, col: '#a8a29e', fin: 'gravel' },
      { role: 'waterproof', t: 1, col: '#334155' },
      { role: 'insul', t: 10, col: '#f6d365' },
      { role: 'concrete', t: 13, col: '#9ca3af' },
      { role: 'plaster', t: 2, col: '#ece7df' },
    ],
  },
};
const hasComp = o => !!(o && Array.isArray(o.comp) && o.comp.length > 0);
function compTotalT(comp) {
  if (!Array.isArray(comp) || !comp.length) return 0;
  return Math.round(comp.reduce((s, l) => s + (+l.t || 0), 0) * 10) / 10;
}
function compPreset(id) {
  const p = COMP_PRESETS[id];
  return p ? p.layers.map(l => Object.assign({}, l)) : null;
}
function compLayerCol(l) {
  return (l && /^#[0-9a-f]{6}$/i.test(l.col)) ? l.col : ((COMP_ROLES[l && l.role] || COMP_ROLES.concrete).col);
}
function compLayerHatch(l) {
  return (COMP_ROLES[l && l.role] || COMP_ROLES.concrete).hatch || 'solid';
}
function syncCompThickness(o, kind) {
  if (!hasComp(o)) return;
  const tot = compTotalT(o.comp);
  if (!(tot > 0)) return;
  if (kind === 'wall') o.t = clamp(tot, 3, 100);
  else if (kind === 'slab') o.t = clamp(tot, 5, 100);
  else if (kind === 'room') o.slabT = clamp(tot, 0, 200);
  else if (kind === 'roof' || o.k === 'roof') {
    o.th = clamp(tot, 2, 80);
    if (typeof isParamRoof === 'function' && isParamRoof(o) && typeof roofHeight === 'function') o.h = roofHeight(o);
  }
}
function scaleCompThickness(o, newT, kind) {
  if (!hasComp(o) || !(newT > 0)) return;
  const oldT = compTotalT(o.comp); if (!(oldT > 0)) return;
  const k = newT / oldT;
  let big = 0;
  o.comp.forEach((l, i) => {
    l.t = Math.max(0.5, Math.round(l.t * k * 10) / 10);
    if (l.t > o.comp[big].t) big = i;
  });
  const diff = Math.round((newT - compTotalT(o.comp)) * 10) / 10;
  if (Math.abs(diff) >= 0.1 && o.comp[big].t + diff >= 0.5) o.comp[big].t = Math.round((o.comp[big].t + diff) * 10) / 10;
  syncCompThickness(o, kind);
}
const COMP_FIN_RE = /^(wood|tile|carpet|marble|concrete|stone|grass|water|gravel|deck|asphalt|tex:[\w-]{1,32})$/;
function cleanComp(o, kind) {
  if (!o || o.comp == null) return;
  if (kind === 'wall' && o.wt && o.wt !== 'solid') { delete o.comp; return; }
  const src = typeof o.comp === 'string' ? compPreset(o.comp) : o.comp;
  if (!Array.isArray(src) || !src.length) { delete o.comp; return; }
  const out = [];
  for (const raw of src) {
    if (!raw || typeof raw !== 'object' || out.length >= COMP_MAX) continue;
    const t = Math.round((+raw.t || 0) * 10) / 10;
    if (!(t > 0)) continue;
    const role = Object.prototype.hasOwnProperty.call(COMP_ROLES, raw.role) ? raw.role : 'concrete';
    const l = { role, t: clamp(t, 0.5, 100) };
    if (typeof raw.name === 'string' && raw.name.trim()) l.name = raw.name.trim().slice(0, 40);
    if (typeof raw.col === 'string' && /^#[0-9a-f]{6}$/i.test(raw.col)) l.col = raw.col.toLowerCase();
    if (typeof raw.fin === 'string' && COMP_FIN_RE.test(raw.fin)) l.fin = raw.fin;
    out.push(l);
  }
  if (!out.length) { delete o.comp; return; }
  o.comp = out;
  syncCompThickness(o, kind);
}
/* COMP-LAYERS:END */
/* VENT-FACADE:BEGIN — giydirme (havalandırmalı) cephe kaplaması (#239); app.js ve mcp/server.js aynı bloğu paylaşır */
// w.vf = { 1?: cfg, 2?: cfg }: duvarın yüz 1 (+n) ve yüz 2 (−n) tarafı. cfg yalnız kullanıcının yazdığı değerleri tutar (yoksa otomatik).
const VF_MATS = {
  ceramic: { tr: 'Seramik / porselen', en: 'Ceramic / porcelain', col: '#c9b8a3', pt: 1.2, pw: 60, ph: 60, gap: 0.8, prof: 4 },
  stone:   { tr: 'Doğal taş',          en: 'Natural stone',       col: '#b8b2a7', pt: 3,   pw: 60, ph: 40, gap: 0.8, prof: 5 },
  acp:     { tr: 'Kompozit panel (ACP)', en: 'Composite panel (ACP)', col: '#8fa3b8', pt: 0.4, pw: 120, ph: 60, gap: 1.5, prof: 3 },
  timber:  { tr: 'Ahşap / HPL çıta',   en: 'Timber / HPL slats',  col: '#a97c50', pt: 2,   pw: 14, ph: 270, gap: 1, prof: 3 },
};
const VF_RANGE = { pw: [5, 400], ph: [5, 600], pt: [0.2, 10], gap: [0, 5], ins: [0, 30], air: [1, 20], prof: [1, 15], sp: [20, 300], anc: [2, 60] };
const VF_INS = 10, VF_MAX_CELLS = 3000;
const vfMatOk = m => typeof m === 'string' && (Object.prototype.hasOwnProperty.call(VF_MATS, m) || /^tex:[\w-]{1,32}$/.test(m));
const vfOn = w => !!(w && w.vf && typeof w.vf === 'object' && (w.vf[1] || w.vf[2]) && (!w.wt || w.wt === 'solid'));
function vfRaw(w, side) { return vfOn(w) && w.vf[side] && typeof w.vf[side] === 'object' ? w.vf[side] : null; }
// Çözülmüş ölçüler: yazılan değer kazanır, yoksa malzemeye göre türetilir. air = profil derinliği + 1; ankraj = yalıtım + hava boşluğu;
// ankraj elle yazıldıysa ve hava boşluğu yazılmadıysa hava boşluğu ankrajdan türer; T profil aralığı = panel genişliği + derz.
function vfCfg(w, side) {
  const r = vfRaw(w, side); if (!r) return null;
  const k = VF_MATS[r.mat] || VF_MATS.ceramic, auto = {}, c = { side, mat: vfMatOk(r.mat) ? r.mat : 'ceramic', manual: [] };
  const pick = (key, def) => { if (r[key] != null && Number.isFinite(+r[key])) { c[key] = +r[key]; c.manual.push(key); } else { c[key] = def; auto[key] = true; } };
  pick('pw', k.pw); pick('ph', k.ph); pick('pt', k.pt); pick('gap', k.gap); pick('ins', VF_INS); pick('prof', k.prof);
  const airDef = r.anc != null && Number.isFinite(+r.anc) ? Math.max(VF_RANGE.air[0], +r.anc - c.ins) : Math.round((c.prof + 1) * 10) / 10;
  pick('air', airDef);
  pick('sp', Math.round((c.pw + c.gap) * 10) / 10);
  pick('anc', Math.round((c.ins + c.air) * 10) / 10);
  c.col = typeof r.col === 'string' && /^#[0-9a-f]{6}$/i.test(r.col) ? r.col.toLowerCase() : k.col; c.auto = auto;
  c.total = Math.round((c.ins + c.air + c.pt) * 10) / 10;
  return c;
}
// Kaplama + yalıtım + hava boşluğunun duvar yüzünden toplam dışa taşması (cm)
const vfDepth = (w, side) => { const c = vfCfg(w, side); return c ? c.total : 0; };
// Açıklık dikdörtgenlerini bir dikdörtgenden çıkarır: kalan parçalar (düz kapı / pencere / kemer = dikdörtgen)
function vfSubtract(rect, holes) {
  let out = [rect];
  for (const h of holes) {
    const next = [];
    for (const r of out) {
      if (h.s1 <= r.s0 || h.s0 >= r.s1 || h.z1 <= r.z0 || h.z0 >= r.z1) { next.push(r); continue; }
      if (h.s0 > r.s0) next.push({ s0: r.s0, s1: h.s0, z0: r.z0, z1: r.z1 });
      if (h.s1 < r.s1) next.push({ s0: h.s1, s1: r.s1, z0: r.z0, z1: r.z1 });
      const a = Math.max(r.s0, h.s0), b = Math.min(r.s1, h.s1);
      if (h.z0 > r.z0) next.push({ s0: a, s1: b, z0: r.z0, z1: h.z0 });
      if (h.z1 < r.z1) next.push({ s0: a, s1: b, z0: h.z1, z1: r.z1 });
    }
    out = next;
  }
  return out.filter(r => r.s1 - r.s0 > 0.5 && r.z1 - r.z0 > 0.5);
}
const vfHoles = (ops, L) => (ops || []).map(o => ({ s0: Math.max(0, o.d - o.w / 2), s1: Math.min(L, o.d + o.w / 2), z0: Math.max(0, +o.sill || 0), z1: (+o.sill || 0) + (+o.h || 0) }));
// Yalıtımın kapladığı alan (duvar yüzü − açıklıklar)
function vfSolidRects(L, H, ops) { return vfSubtract({ s0: 0, s1: L, z0: 0, z1: H }, vfHoles(ops, L)); }
// Panel ızgarası: duvar tabanından ve a ucundan başlar, açıklıklarda kırpılır, her panel derz kadar içeri çekilir; çok sık ızgara VF_MAX_CELLS ile sınırlı
function vfCells(L, H, c, ops) {
  let pw = Math.max(VF_RANGE.pw[0], c.pw), ph = Math.max(VF_RANGE.ph[0], c.ph);
  const cols = Math.ceil(L / pw), rows = Math.ceil(H / ph);
  if (cols * rows > VF_MAX_CELLS) { const k = Math.sqrt(cols * rows / VF_MAX_CELLS); pw *= k; ph *= k; }
  const holes = vfHoles(ops, L), g = c.gap / 2, out = [];
  for (let s = 0; s < L - 0.5; s += pw) for (let z = 0; z < H - 0.5; z += ph) {
    const r = { s0: s + g, s1: Math.min(L, s + pw) - g, z0: z + g, z1: Math.min(H, z + ph) - g };
    if (r.s1 - r.s0 < 0.5 || r.z1 - r.z0 < 0.5) continue;
    for (const q of vfSubtract(r, holes)) out.push(q);
  }
  return out;
}
// Taşıyıcı profiller: T profiller panel modülünde (açıklık içindekiler atlanır), L profiller duvar uçlarında ve açıklık söve kenarlarında
function vfProfiles(L, c, ops) {
  const holes = vfHoles(ops, L), inHole = s => holes.some(h => s > h.s0 + 0.5 && s < h.s1 - 0.5);
  const t = [], l = [0, L];
  for (let s = c.sp; s < L - 1; s += c.sp) if (!inHole(s)) t.push(Math.round(s * 10) / 10);
  for (const h of holes) { if (h.s0 > 1) l.push(h.s0); if (h.s1 < L - 1) l.push(h.s1); }
  return { t, l: [...new Set(l.map(v => Math.round(v * 10) / 10))].sort((a, b) => a - b) };
}
// Dikey bir kaymanın yüksekliği boyunca yalıtılmış (açıklık olmayan) aralıklar
const vfSpans = (rects, s) => rects.filter(r => s >= r.s0 - 0.01 && s <= r.s1 + 0.01).map(r => [r.z0, r.z1]);
// Kullanıcı verisini temizler: yalnız solid duvarda; geçersiz yüz / malzeme düşer; yazılan ölçüler aralığa çekilir
function cleanVf(w) {
  if (!w || w.vf == null) return;
  if (w.wt && w.wt !== 'solid') { delete w.vf; return; }
  if (!w.vf || typeof w.vf !== 'object') { delete w.vf; return; }
  const out = {};
  for (const side of [1, 2]) {
    const r = w.vf[side]; if (!r || typeof r !== 'object') continue;
    const c = { mat: vfMatOk(r.mat) ? r.mat : 'ceramic' };
    for (const key of Object.keys(VF_RANGE)) {
      if (r[key] == null || r[key] === '') continue;
      const n = +r[key]; if (!Number.isFinite(n)) continue;
      c[key] = Math.round(Math.max(VF_RANGE[key][0], Math.min(VF_RANGE[key][1], n)) * 10) / 10;
    }
    if (typeof r.col === 'string' && /^#[0-9a-f]{6}$/i.test(r.col)) c.col = r.col.toLowerCase();
    out[side] = c;
  }
  if (out[1] || out[2]) w.vf = out; else delete w.vf;
}
/* VENT-FACADE:END */
// korkuluk / çit dikme konumları (a ucundan cm; uçlar dahil), açıklık aralıkları atlanır
function lowWallSolid(L, ops) {
  const out = []; let p = 0;
  for (const o of ops.slice().sort((a, b) => a.d - b.d)) { const s = Math.max(p, o.d - o.w / 2), e = Math.min(L, o.d + o.w / 2); if (s - p > 1) out.push([p, s]); p = Math.max(p, e); }
  if (L - p > 1) out.push([p, L]);
  return out;
}
// eğri duvar parçası: yay boyundaki konumlardan bu parçaya düşenler, parça boyuna ölçekli (uç ortak: sonraki parçada)
function arcPiecePos(w, L, xs) { const { d0, d1, len } = w.arc, k = L / ((d1 - d0) || 1); return xs.filter(x => x >= d0 - 0.01 && (x < d1 - 0.01 || d1 >= len - 0.01)).map(x => clamp((x - d0) * k, 0, L)); }
// giydirme cephe dikmeleri: parça boyunca konumlar (ends = uç dikmeleri de)
function mulPos(w, L, ends = false) {
  if (w.arc) { const B = w.arc.B || 1, xs = []; for (let i = ends ? 0 : 1; i <= (ends ? B : B - 1); i++) xs.push(w.arc.len * i / B); return arcPiecePos(w, L, xs); }
  const nB = curtainBays(w), out = []; for (let i = ends ? 0 : 1; i <= (ends ? nB : nB - 1); i++) out.push(L * i / nB); return out;
}
function lowWallPosts(w, L, ops = []) {
  if (w.arc && w.arc.posts) return arcPiecePos(w, L, w.arc.posts); // eğri duvar parçası (#202): dikmeler tüm yay boyunca
  const spec = LOW_WALL[w.wt] || LOW_WALL.railing, gap = w.wt === 'fence' ? FENCE_SPEC[fenceStyle(w)].post : spec.post, out = [];
  if (!gap) return out; // taş duvar, yeşil çit: dikme yok
  for (const [s, e] of lowWallSolid(L, ops)) { const n = Math.max(1, Math.ceil((e - s) / gap - 1e-6)); for (let i = 0; i <= n; i++) out.push(s + (e - s) * i / n); }
  return out;
}
function wallJoints(f, tol = 1) {
  /* Bellek (#perf): köşe dolguları duvar sayısının karesiyle hesaplanır (büyük planda kare başına ~3 ms) ve her çizimde
     (eşya sürüklerken de) yeniden isteniyordu. Sonuç, duvar dizisinin üzerinde saklanır; aynı duvar nesneleri aynı uç /
     kalınlık / tiple duruyorsa yeniden kullanılır. Geri al / yükle yeni dizi kurar, yani eski sonuç asla yeni nesnelere taşmaz. */
  const W = Array.isArray(f.walls) ? f.walls : null;
  let sig = '';
  if (W) {
    for (const w of W) sig += w.a.x + ',' + w.a.y + ',' + w.b.x + ',' + w.b.y + ',' + w.t + ',' + (w.wt || '') + ',' + (w.acc && w.acc.fill || '') + ';';
    const m = W._fpJ;
    if (m && m.tol === tol && m.sig === sig && m.refs.length === W.length && m.refs.every((w, i) => w === W[i])) return m.out;
  }
  const ends = [];
  for (const w of f.walls) {
    const L = wLen(w); if (L < 0.5 || isLowWall(w) || isAccFan(w)) continue; // yelpaze yaprağı köşe dolgusu almaz
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
    ends.push({ w, p: w.a, d: { x: ux, y: uy } }, { w, p: w.b, d: { x: -ux, y: -uy } }); // d: birleşimden duvarın içine
  }
  const used = new Set(), out = [];
  for (let i = 0; i < ends.length; i++) {
    if (used.has(i)) continue;
    const grp = [ends[i]]; used.add(i);
    for (let j = i + 1; j < ends.length; j++) if (!used.has(j) && dist(ends[i].p, ends[j].p) <= tol) { grp.push(ends[j]); used.add(j); }
    if (grp.length < 2) continue;
    const O = ends[i].p, maxT = Math.max(...grp.map(e => e.w.t));
    grp.forEach(e => e.ang = Math.atan2(e.d.y, e.d.x));
    grp.sort((a, b) => a.ang - b.ang);
    const pts = [];
    for (const e of grp) { const n = { x: -e.d.y, y: e.d.x }, h = e.w.t / 2; pts.push({ x: O.x + n.x * h, y: O.y + n.y * h }, { x: O.x - n.x * h, y: O.y - n.y * h }); }
    for (let k = 0; k < grp.length; k++) {
      const e1 = grp[k], e2 = grp[(k + 1) % grp.length]; if (e1 === e2) continue;
      // e1'in +n kenarı ile e2'nin -n kenarının kesişimi = aralarındaki köşe (miter) noktası
      const n1 = { x: -e1.d.y, y: e1.d.x }, n2 = { x: -e2.d.y, y: e2.d.x };
      const p1 = { x: O.x + n1.x * e1.w.t / 2, y: O.y + n1.y * e1.w.t / 2 }, p2 = { x: O.x - n2.x * e2.w.t / 2, y: O.y - n2.y * e2.w.t / 2 };
      const den = e1.d.x * e2.d.y - e1.d.y * e2.d.x; if (Math.abs(den) < 1e-6) continue; // aynı doğrultu
      const s = ((p2.x - p1.x) * e2.d.y - (p2.y - p1.y) * e2.d.x) / den;
      const M = { x: p1.x + e1.d.x * s, y: p1.y + e1.d.y * s };
      if (dist(M, O) > maxT * 2.5) continue;          // çok dar açı: miter yerine pah
      const s1 = (M.x - O.x) * e1.d.x + (M.y - O.y) * e1.d.y, s2 = (M.x - O.x) * e2.d.x + (M.y - O.y) * e2.d.y;
      if (s1 < -0.01 || s2 < -0.01) pts.push(M);      // yalnızca duvar ucunun DIŞINA taşan köşeler
    }
    const poly = convexHull(pts);
    if (poly.length >= 3 && polyArea(poly) > 0.5) out.push({ x: O.x, y: O.y, poly, walls: grp.map(e => e.w) });
  }
  if (W) Object.defineProperty(W, '_fpJ', { value: { tol, sig, refs: W.slice(), out }, configurable: true, writable: true });
  return out;
}
function polyArea(pts) { let s = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p.x * q.y - q.x * p.y; } return Math.abs(s) / 2; }
function polyCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], c = p.x * q.y - q.x * p.y; a += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c; }
  if (Math.abs(a) < 1e-6) return pts[0];
  return { x: cx / (3 * a), y: cy / (3 * a) };
}
function polyPerim(pts) { let s = 0; for (let i = 0; i < pts.length; i++) s += dist(pts[i], pts[(i + 1) % pts.length]); return s; }
/* SURF-SLOPE:BEGIN — eğimli yüzey (oda zemini / serbest döşeme). Yüzey "yükseklik noktaları" taşır: o.hp = [{ x, y, z }]
   (plan cm, z = yüzeyin normal üstünden cm, + yukarı). Nokta köşeye konursa köşe, kenara konursa kenar, içe konursa iç nokta olur;
   noktası olmayan köşeler 0'da kalır. Yüzey bu noktalardan geçen üçgen ağıdır (TIN: kulak kesme + iç noktalar + Delaunay
   çevirmeleri), yani noktalar arasında düz eğim. Saf JS: DOM / THREE yok. surfTinOf / surfZAt tek okuyuculardır. */
const SURF_Z_MAX = 500, SURF_HP_MAX = 64;
const surfSloped = o => !!(o && Array.isArray(o.hp) && o.hp.some(q => +q.z));
function cleanSurfHp(o) {
  if (!o || o.hp == null) return;
  const hp = Array.isArray(o.hp) ? o.hp.filter(q => q && isFinite(+q.x) && isFinite(+q.y)).slice(0, SURF_HP_MAX)
    .map(q => ({ x: Math.round(+q.x * 10) / 10, y: Math.round(+q.y * 10) / 10, z: Math.round(Math.max(-SURF_Z_MAX, Math.min(SURF_Z_MAX, +q.z || 0)) * 10) / 10 })) : [];
  if (hp.length) o.hp = hp; else delete o.hp;
}
function surfTin(pts, hp) {
  const cr = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
  const segD = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
  const pip = (p, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i].y > p.y) !== (P[j].y > p.y) && p.x < (P[j].x - P[i].x) * (p.y - P[i].y) / (P[j].y - P[i].y) + P[i].x) c = !c; return c; };
  const V = (pts || []).map(p => ({ x: +p.x, y: +p.y, z: 0 }));
  if (V.length < 3) return { v: V, t: [], nb: V.length };
  let ar = 0; for (let i = 0; i < V.length; i++) { const a = V[i], b = V[(i + 1) % V.length]; ar += a.x * b.y - b.x * a.y; }
  if (ar < 0) V.reverse();
  const inner = [];
  for (const q of hp || []) {
    const p = { x: +q.x, y: +q.y, z: +q.z || 0 };
    const vi = V.findIndex(v => near(v, p)); if (vi >= 0) { V[vi].z = p.z; continue; }
    const ei = V.findIndex((a, i) => segD(p, a, V[(i + 1) % V.length]) < 1);
    if (ei >= 0) { V.splice(ei + 1, 0, p); continue; }
    const ii = inner.findIndex(r => near(r, p));
    if (ii >= 0) inner[ii].z = p.z; else if (pip(p, V)) inner.push(p);
  }
  // kulak kesme (sınır noktaları dahil, kenar üstü noktalar üçgen köşesi olarak kalır)
  const idx = V.map((_, i) => i), T = [];
  for (let guard = 0; idx.length > 3 && guard < 20000; guard++) {
    const n = idx.length; let cut = -1;
    for (let k = 0; k < n && cut < 0; k++) {
      const ia = idx[(k + n - 1) % n], ib = idx[k], ic = idx[(k + 1) % n], a = V[ia], b = V[ib], c = V[ic];
      if (cr(a, b, c) <= 1e-9) continue;
      let ok = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue; const q = V[j];
        if (near(q, a) || near(q, b) || near(q, c)) continue;
        if (cr(a, b, q) >= -1e-9 && cr(b, c, q) >= -1e-9 && cr(c, a, q) >= -1e-9) { ok = false; break; }
      }
      if (ok) cut = k;
    }
    if (cut < 0) { let bv = Infinity; for (let k = 0; k < n; k++) { const v = Math.abs(cr(V[idx[(k + n - 1) % n]], V[idx[k]], V[idx[(k + 1) % n]])); if (v < bv) { bv = v; cut = k; } } idx.splice(cut, 1); continue; } // tıkanma: dejenere köşe atılır
    T.push([idx[(cut + n - 1) % n], idx[cut], idx[(cut + 1) % n]]); idx.splice(cut, 1);
  }
  if (idx.length === 3 && cr(V[idx[0]], V[idx[1]], V[idx[2]]) > 1e-9) T.push(idx.slice());
  const nb = V.length; // sınır noktaları V[0 .. nb-1] (çevre sırasıyla), iç noktalar sonra
  // iç noktalar: içinde kaldığı üçgen 3'e (kenar üstündeyse iki komşu üçgen 2'şer parçaya) bölünür
  for (const p of inner) {
    let best = -1, bw = null, bm = -Infinity;
    T.forEach((t, ti) => {
      const a = V[t[0]], b = V[t[1]], c = V[t[2]], A = cr(a, b, c); if (A <= 1e-12) return;
      const w = [cr(b, c, p) / A, cr(c, a, p) / A, cr(a, b, p) / A], m = Math.min(...w);
      if (m > bm) { bm = m; best = ti; bw = w; }
    });
    if (best < 0 || bm < -1e-6) continue;
    const pi = V.length; V.push(p);
    const k0 = bw.indexOf(Math.min(...bw));
    if (bw[k0] < 1e-6) {
      const t = T[best], u = t[(k0 + 1) % 3], v = t[(k0 + 2) % 3];
      const split = ti => { const q = T[ti], k = q.findIndex((x, j) => x !== u && x !== v), o = q[k], a = q[(k + 1) % 3], b = q[(k + 2) % 3]; T[ti] = [o, a, pi]; T.push([o, pi, b]); };
      const other = T.findIndex((q, ti) => ti !== best && q.includes(u) && q.includes(v));
      split(best); if (other >= 0) split(other);
    } else { const [a, b, c] = T[best]; T[best] = [a, b, pi]; T.push([b, c, pi], [c, a, pi]); }
  }
  // Delaunay çevirmeleri: iç kenar, dörtgen dışbükeyse ve çember koşulu bozuksa çevrilir (dış sınır kenarları hiç çevrilmez)
  const inC = (a, b, c, d) => { const ax = a.x - d.x, ay = a.y - d.y, bx = b.x - d.x, by = b.y - d.y, cx = c.x - d.x, cy = c.y - d.y; return (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay); };
  for (let it = 0; it < 4000; it++) {
    const E = new Map(); let done = true;
    T.forEach((t, ti) => { for (let k = 0; k < 3; k++) { const u = t[k], v = t[(k + 1) % 3], key = u < v ? u + ',' + v : v + ',' + u; if (!E.has(key)) E.set(key, []); E.get(key).push([ti, k]); } });
    for (const L of E.values()) {
      if (L.length !== 2) continue;
      const [[t1, k1], [t2, k2]] = L, A = T[t1], B = T[t2], u = A[k1], v = A[(k1 + 1) % 3], p = A[(k1 + 2) % 3], q = B[(k2 + 2) % 3];
      if (inC(V[u], V[v], V[p], V[q]) > 1e-6 && cr(V[p], V[u], V[q]) > 1e-9 && cr(V[q], V[v], V[p]) > 1e-9) { T[t1] = [p, u, q]; T[t2] = [q, v, p]; done = false; break; }
    }
    if (done) break;
  }
  return { v: V, t: T, nb };
}
const _surfTinCache = new Map();
function surfTinOf(o) {
  const key = JSON.stringify([o.pts, o.hp]); let r = _surfTinCache.get(key);
  if (!r) { r = surfTin(o.pts, o.hp); if (_surfTinCache.size > 300) _surfTinCache.clear(); _surfTinCache.set(key, r); }
  return r;
}
// (x, y)'deki yüzey yüksekliği (cm, yüzeyin normal üstüne göre); eğimsiz yüzey / dışarısı = 0
function surfZAt(o, x, y) {
  if (!surfSloped(o)) return 0;
  const { v: V, t: T } = surfTinOf(o); let best = 0, bm = -Infinity;
  for (const t of T) {
    const a = V[t[0]], b = V[t[1]], c = V[t[2]], A = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); if (A <= 1e-12) continue;
    const wa = ((c.x - b.x) * (y - b.y) - (c.y - b.y) * (x - b.x)) / A, wb = ((a.x - c.x) * (y - c.y) - (a.y - c.y) * (x - c.x)) / A, wc = 1 - wa - wb, m = Math.min(wa, wb, wc);
    if (m > bm) { bm = m; best = wa * a.z + wb * b.z + wc * c.z; }
    if (m >= 0) break;
  }
  return Math.round(best * 100) / 100;
}
// en dik üçgenin eğimi (%) ve yönü (aşağı doğru, plan birim vektörü) — panel ve 2B okları için
function surfTriSlope(a, b, c) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (Math.abs(nz) < 1e-9) return null;
  const gx = -nx / nz, gy = -ny / nz, g = Math.hypot(gx, gy); // z = gx·x + gy·y + c
  return { pct: g * 100, dx: g ? -gx / g : 0, dy: g ? -gy / g : 0 };
}
function surfMaxSlope(o) { if (!surfSloped(o)) return 0; const { v: V, t: T } = surfTinOf(o); let m = 0; for (const t of T) { const s = surfTriSlope(V[t[0]], V[t[1]], V[t[2]]); if (s && s.pct > m) m = s.pct; } return m; }
/* SURF-SLOPE:END */
// yükseklik noktaları çokgenle birlikte taşınır / döner / yansır / ölçeklenir (g = kaynak, fn = nokta dönüşümü)
function xfHp(o, g, fn) { if (g && Array.isArray(g.hp)) o.hp = g.hp.map(q => ({ ...fn(q), z: q.z })); }
// Döşeme boşlukları (issue #23): poligonun içinde kalan boşluklar delik olur. Kenara dayanan boşluk da sayılır
// (merdiven boşluğu çoğu zaman oda köşesine yakalanır); delik 0.5 cm içe çekilir ki dış sınıra değmesin (earcut).
// Boşluğun içine sonradan konan serbest döşeme / cam oda delinmez: boşluğu doldurur. Boşluğun içindeki sıradan oda (merdiven
// boşluğuna otomatik çıkan oda, "Merdiven boşluğu" adı) doldurmaz: zemini çizilmez, boşluk açık kalır (roomInVoid).
function polyInPoly(inner, outer, tol = 1.5) {
  const near = q => outer.some((a, i) => segProj(q, a, outer[(i + 1) % outer.length]).d < tol);
  return inner.length > 0 && inner.every(q => pointInPoly(q, outer) || near(q));
}
// çatı açıklığı (type 'roof'): yalnızca o kattaki çatıları deler (çatı ışığı, teras çıkışı); kat döşemesine, odalara, yürümeye dokunmaz
function isRoofVoid(v) { return !!v && v.type === 'roof'; }
function roomInVoid(f, r) {
  return !!(r && r.pts && r.pts.length > 2 && finishKind(r.floor) !== 'glass' && (f.voids || []).some(v => v.type !== 'roof' && v.pts && v.pts.length > 2 && polyInPoly(r.pts, v.pts)));
}
function voidHoles(voids, pts) {
  const near = q => pts.some((a, i) => segProj(q, a, pts[(i + 1) % pts.length]).d < 1.5);
  const out = [];
  for (const v of voids || []) {
    if (!v.pts || v.pts.length < 3 || v.type === 'roof' || polyInPoly(pts, v.pts)) continue;
    const c = polyCentroid(v.pts);
    if (!pointInPoly(c, pts) || !v.pts.every(q => pointInPoly(q, pts) || near(q))) continue;
    out.push(v.pts.map(q => { const d = dist(q, c) || 1, k = Math.min(0.5, d / 2) / d; return { x: q.x + (c.x - q.x) * k, y: q.y + (c.y - q.y) * k }; }));
  }
  return out;
}
/* Döşeme boşluğuna konan eşya boşluğun dibine oturur: çukurda (v.dep) derinlik kadar aşağı, açık boşlukta alt katın döşemesine
   (alt kat yoksa toprağa, 20 cm). Merdiven / rampa / çatı, tavana sabit eşya ve merdiven boşlukları (v.stair) hariç. f = kat, i = katın sırası. */
function voidDrop(f, i, o) {
  if (!f || !o || o.k === 'stairs' || o.k === 'ramp' || o.k === 'roof' || o.mount === 'ceil') return 0;
  for (const v of f.voids || []) {
    if (v.stair || v.type === 'roof' || !v.pts || v.pts.length < 3 || !pointInPoly(o, v.pts)) continue;
    if ((f.rooms || []).some(r => r.pts && r.pts.length > 2 && finishKind(r.floor) === 'glass' && pointInPoly(o, r.pts) && polyInPoly(r.pts, v.pts))) continue; // boşluğu dolduran cam zeminde durur
    if (+v.dep > 0) return -v.dep;
    return i > 0 ? -floorPitch(i - 1) : -20;
  }
  return 0;
}
function pointInPoly(p, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { if (((pts[i].y > p.y) !== (pts[j].y > p.y)) && (p.x < (pts[j].x - pts[i].x) * (p.y - pts[i].y) / (pts[j].y - pts[i].y) + pts[i].x)) c = !c; } return c; }
function opPos(op, f) {
  const w = (f || F()).walls.find(x => x.id === op.wall); if (!w) return null;
  { const A = wallArc(w); if (A) { const q = arcAt(A, op.d); return { x: q.x, y: q.y, ang: q.ang, t: w.t, w }; } } // #202: yay üstünde
  const L = wLen(w) || 1, ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
  return { x: w.a.x + ux * op.d, y: w.a.y + uy * op.d, ang: wAng(w) * 180 / Math.PI, t: w.t, w };
}
function furnCorners(f) {
  const r = f.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  let x0 = -f.w / 2, x1 = f.w / 2, y0 = -f.d / 2, y1 = f.d / 2;
  if (furnTilted(f)) { const h = furnTiltPts(f), xs = h.map(q => q[0]), ys = h.map(q => q[1]); x0 = Math.min(...xs); x1 = Math.max(...xs); y0 = Math.min(...ys); y1 = Math.max(...ys); } // eğik eşya: gerçek 2B izi
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({ x: f.x + x * c - y * s, y: f.y + x * s + y * c }));
}
function bboxOf(kind, o) {
  let pts;
  if (AB_KINDS.has(kind)) pts = [o.a, o.b];
  else if (kind === 'furn') pts = furnCorners(o);
  else if (kind === 'draft') pts = draftOutline(o); // daire / yay: gerçek dış hat (#83)
  else if (PTS_KINDS.has(kind)) pts = o.pts;
  else if (kind === 'op') { const p = opPos(o); pts = p ? [p] : []; }
  else if (kind === 'bg') pts = [{ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y }, { x: o.x + o.w, y: o.y + o.h }, { x: o.x, y: o.y + o.h }];
  else pts = [{ x: o.x, y: o.y }];
  if (!pts.length) return null;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
function selectionBounds(os = selObjs()) {
  let bb = null;
  for (const { kind, o } of os) {
    const b = bboxOf(kind, o); if (!b) continue;
    bb = bb ? { x0: Math.min(bb.x0, b.x0), y0: Math.min(bb.y0, b.y0), x1: Math.max(bb.x1, b.x1), y1: Math.max(bb.y1, b.y1) } : { ...b };
  }
  return bb;
}
function rotatePoint(p, c, rad) {
  const dx = p.x - c.x, dy = p.y - c.y, cs = Math.cos(rad), sn = Math.sin(rad);
  return { x: Math.round((c.x + dx * cs - dy * sn) * 100) / 100, y: Math.round((c.y + dx * sn + dy * cs) * 100) / 100 };
}
function rotateSelection(deg, os = unlocked(selObjs()), bb = selectionBounds(os), origAll = null) {
  if (!bb) return false;
  const c = { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 }, rad = deg * Math.PI / 180;
  let changed = false;
  for (const { kind, o } of os) {
    const g = origAll?.get(o.id) || o;
    if (AB_KINDS.has(kind)) {
      o.a = rotatePoint(g.a, c, rad); o.b = rotatePoint(g.b, c, rad);
      if (kind === 'wall' && Array.isArray(g.angles) && g.angles.length) o.angles = g.angles.map(a => Math.round((((a + deg) % 360) + 360) % 360 * 10) / 10);
      changed = true;
    } else if (PTS_KINDS.has(kind)) {
      o.pts = g.pts.map(p => rotatePoint(p, c, rad)); xfHp(o, g, p => rotatePoint(p, c, rad)); changed = true;
    } else if (kind === 'furn' || kind === 'text') {
      const p = rotatePoint(g, c, rad);
      o.x = p.x; o.y = p.y; o.rot = ((g.rot || 0) + deg + 360) % 360; changed = true;
    }
  }
  return changed;
}
// Aynalama (issue #28): p'yi o noktasından geçen, u birim yönlü eksene göre yansıt
function reflectPoint(p, o, u) {
  const dx = p.x - o.x, dy = p.y - o.y, t = dx * u.x + dy * u.y;
  return { x: Math.round((o.x + 2 * t * u.x - dx) * 100) / 100, y: Math.round((o.y + 2 * t * u.y - dy) * 100) / 100 };
}
const normDeg = a => Math.round(((a % 360) + 360) % 360 * 10) / 10;
// Seçimi eksene göre yansıt. Duvar a/b yansır (d aynı kalır), kapı/pencere açılma yönü (side) ters döner;
// mobilyanın sırtı aynı duvara bakmaya devam eder; poligonların sarım yönü korunur; metin okunur kalır.
function mirrorObjs(os, o, u, opsOf = w => F().ops.filter(op => op.wall === w.id)) {
  const ax = Math.atan2(u.y, u.x) * 180 / Math.PI, R = p => reflectPoint(p, o, u);
  let changed = false;
  for (const { kind, o: m } of os) {
    if (AB_KINDS.has(kind)) {
      m.a = R(m.a); m.b = R(m.b);
      if (kind === 'dim') m.off = -(m.off || 0);
      else if (kind === 'section') m.dir = -(m.dir || 1); // yansıyan çizgi ters döner: bakış yönü de yansısın
      else {
        if (Array.isArray(m.angles) && m.angles.length) m.angles = m.angles.map(a => normDeg(2 * ax - a));
        if (m.bulge) m.bulge = -m.bulge; // #202: yansıyan yay öbür yana bükülür
        for (const op of opsOf(m)) op.side = -(op.side || 1);
        if (wallFaced(m) || (typeof hasComp === 'function' && hasComp(m)) || (typeof vfOn === 'function' && vfOn(m))) wallFaceSwap(m); // yansıma yüzleri yer değiştirir: boya / kaplama aynı tarafta kalsın
        if (Array.isArray(m.top)) m.top = m.top.map(p => p.length >= 3 ? [p[0], p[2], p[1]] : p); // +n / -n eğimli üst yüzleri yer değiştirir (#178)
      }
    } else if (PTS_KINDS.has(kind)) { m.pts = kind === 'draft' && m.shape === 'circle' ? m.pts.map(R) : m.pts.map(R).reverse(); xfHp(m, m, R); } // daire: [merkez, çember noktası] sırası korunur
    else if (kind === 'furn') {
      const p = R(m); m.x = p.x; m.y = p.y; m.rot = normDeg(2 * ax - (m.rot || 0) + 180);
      if ((m.k === 'poly' || m.k === 'roof') && Array.isArray(m.pts)) m.pts = m.pts.map(q => ({ x: -q.x, y: q.y })).reverse();
      if (m.k === 'roof' && Array.isArray(m.faces)) m.faces = m.faces.map(f => f.map(q => [-q[0], q[1], q[2]]).reverse());
      if (isParamRoof(m) && m.ridgeDir === 'd') m.rot = normDeg(m.rot + 180); // mahya d boyunca: kaçıklık / tek eğim yerel x'te, yerel y'ye göre simetrik → 180° = x aynası
      if (m.ry) m.ry = (360 - m.ry) % 360; // yerel x aynası: Y eğimi ters döner, X eğimi aynı kalır
      if (Array.isArray(m.parts)) m.parts = m.parts.map(q => { const r = Object.assign({}, q, { x: -q.x }); if (q.rot) r.rot = (360 - q.rot) % 360; if (q.ry) r.ry = (360 - q.ry) % 360; if (q.pts) r.pts = q.pts.map(t => ({ x: -t.x, y: t.y })).reverse(); return r; });
    } else if (kind === 'text') {
      const p = R(m); m.x = p.x; m.y = p.y;
      let r = normDeg(2 * ax - (m.rot || 0)); if (r > 90 && r < 270) r = normDeg(r + 180); m.rot = r;
    } else continue;
    changed = true;
  }
  return changed;
}
// Ölçekleme (#28 ve çoklu seçim tutamaçları g0..g3): orig(id) = başlangıç kopyası, tx/ty = nokta dönüşümü
function scaleObjs(os, orig, tx, ty, sx, sy, scaleT = false) {
  for (const { kind, o: mo } of os) {
    const g = orig(mo.id); if (!g) continue;
    if (AB_KINDS.has(kind)) {
      mo.a = { x: tx(g.a.x), y: ty(g.a.y) }; mo.b = { x: tx(g.b.x), y: ty(g.b.y) };
      if (kind === 'wall') {
        if (scaleT && g.t) { mo.t = clamp(Math.round(g.t * Math.sqrt(sx * sy)), 3, 200); if (typeof hasComp === 'function' && hasComp(mo)) scaleCompThickness(mo, mo.t, 'wall'); }
        if (g.bulge) { const gl = dist(g.a, g.b) || 1, nx = -(g.b.y - g.a.y) / gl, ny = (g.b.x - g.a.x) / gl; setBulge(mo, g.bulge * Math.hypot(sx * nx, sy * ny) * (Math.sign(sx * sy) || 1)); } // #202
        // menteşeli duvar: açı ön ayarlarını yeni yönelime göre kaydır (eski preset'e sıçramasın)
        if (Array.isArray(g.angles) && g.angles.length) {
          const od = Math.atan2(g.b.y - g.a.y, g.b.x - g.a.x) * 180 / Math.PI, nd = Math.atan2(mo.b.y - mo.a.y, mo.b.x - mo.a.x) * 180 / Math.PI;
          const diff = Math.round((nd - od) * 10) / 10;
          if (Math.abs(diff) > 0.05) mo.angles = g.angles.map(a => Math.round((((a + diff) % 360) + 360) % 360 * 10) / 10);
        }
        // duvara bağlı kapı/pencereler de ölçeklensin: merkez noktayı ölçekle, yeni duvara projekte et
        const L0 = dist(g.a, g.b) || 1, L1 = wLen(mo) || 1, ux = (mo.b.x - mo.a.x) / L1, uy = (mo.b.y - mo.a.y) / L1;
        if (isCurved(g) || isCurved(mo)) { const A0 = wallLen(g) || 1, A1 = wallLen(mo) || 1; for (const o2 of F().ops.filter(op => op.wall === mo.id)) { const og = orig(o2.id) || o2; o2.d = clamp(og.d / A0 * A1, Math.min(o2.w / 2, A1 / 2), Math.max(A1 - o2.w / 2, A1 / 2)); } }
        else for (const o2 of F().ops.filter(op => op.wall === mo.id)) {
          const og = orig(o2.id) || o2, t0 = clamp(og.d / L0, 0, 1), px = tx(g.a.x + (g.b.x - g.a.x) * t0), py = ty(g.a.y + (g.b.y - g.a.y) * t0);
          const pr = clamp(((px - mo.a.x) * ux + (py - mo.a.y) * uy) / L1, 0, 1);
          o2.d = clamp(pr * L1, Math.min(o2.w / 2, L1 / 2), Math.max(L1 - o2.w / 2, L1 / 2));
        }
      }
    }
    else if (PTS_KINDS.has(kind)) { mo.pts = g.pts.map(q => ({ x: tx(q.x), y: ty(q.y) })); xfHp(mo, g, q => ({ x: tx(q.x), y: ty(q.y) })); }
    else if (kind === 'furn') {
      mo.x = tx(g.x); mo.y = ty(g.y);
      const rot = ((g.rot || 0) % 180 + 180) % 180, swap = rot >= 45 && rot < 135;
      mo.w = Math.max(10, Math.round(g.w * (swap ? sy : sx)));
      mo.d = Math.max(10, Math.round(g.d * (swap ? sx : sy)));
      if ((g.k === 'poly' || g.k === 'roof') && g.pts) mo.pts = g.pts.map(p => ({ x: Math.round(p.x * (mo.w / g.w) * 10) / 10, y: Math.round(p.y * (mo.d / g.d) * 10) / 10 }));
      if (isParamRoof(mo)) mo.h = roofHeight(mo);
    } else if (kind === 'text') { mo.x = tx(g.x); mo.y = ty(g.y); }
    else if (kind === 'bg') { mo.x = tx(g.x); mo.y = ty(g.y); mo.w = Math.max(20, Math.round(g.w * sx)); mo.h = Math.max(20, Math.round(g.h * sy)); }
  }
}
// Seçimi bbox merkezine göre s katı ölçekle; duvar kalınlığı varsayılan olarak korunur
function scaleSelection(sc, scaleT = false, os = unlocked(selObjs())) {
  const bb = selectionBounds(os); if (!bb || !(sc > 0)) return false;
  const c = { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 }, snap = new Map();
  for (const { o } of os) snap.set(o.id, JSON.parse(JSON.stringify(o)));
  for (const op of F().ops) if (!snap.has(op.id)) snap.set(op.id, { d: op.d });
  const tx = x => Math.round((c.x + (x - c.x) * sc) * 10) / 10, ty = y => Math.round((c.y + (y - c.y) * sc) * 10) / 10;
  scaleObjs(os, id => snap.get(id), tx, ty, sc, sc, scaleT);
  return true;
}
const XFORM_KINDS = new Set(['wall', 'dim', 'furn', 'text', 'room', 'slab', 'void', 'sketch', 'draft', 'axis', 'zone']);
function afterXform() { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); }
function flipSel(dir) {
  const all = selObjs().filter(x => XFORM_KINDS.has(x.kind)), os = unlocked(all), bb = selectionBounds(os);
  if (os.length < all.length) lockToast(all.length - os.length);
  if (!bb) return;
  const c = { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 };
  if (mirrorObjs(os, c, dir === 'h' ? { x: 0, y: 1 } : { x: 1, y: 0 })) afterXform();
}
// "1.5", "150%", "=450" (seçim genişliği 450 cm olsun) veya "300:450" (referans uzunluk → hedef uzunluk)
function parseScale(str, width) {
  const t = String(str || '').trim().replace(',', '.'); let m;
  if ((m = t.match(/^=\s*([\d.]+)$/))) return width > 0 ? parseFloat(m[1]) / width : NaN;
  if ((m = t.match(/^([\d.]+)\s*:\s*([\d.]+)$/))) return parseFloat(m[2]) / parseFloat(m[1]);
  if ((m = t.match(/^([\d.]+)\s*%$/))) return parseFloat(m[1]) / 100;
  return parseFloat(t);
}
async function scaleSelPrompt() {
  const os = selObjs().filter(x => XFORM_KINDS.has(x.kind) || x.kind === 'bg'), bb = selectionBounds(os); if (!bb) return;
  const w0 = bb.x1 - bb.x0, okSc = v => { const s = parseScale(v, w0); return s > 0.01 && s < 100; };
  const v = await askText(L('Ölçekle', 'Scale'), '1.5', { msg: L('Çarpan (1.5 / 150%), hedef genişlik (=450 cm) veya referans:hedef (300:450)', 'Factor (1.5 / 150%), target width (=450 cm) or reference:target (300:450)'), validate: v => (okSc(v) ? '' : L('Geçersiz ölçek', 'Invalid scale')) });
  if (v == null) return;
  const sc = parseScale(v, w0);
  if (!(sc > 0.01 && sc < 100) || Math.abs(sc - 1) < 1e-6) return;
  let scaleT = false;
  if (os.some(x => x.kind === 'wall')) {
    const r = await askConfirm(L('Duvar kalınlıkları da ölçeklensin mi?', 'Scale wall thickness too?'), { title: L('Duvar kalınlığı', 'Wall thickness'), ok: L('Kalınlığı da ölçekle', 'Scale thickness too'), cancel: L('Kalınlığı koru', 'Keep thickness') });
    if (r === null) return; scaleT = r;
  }
  if (scaleSelection(sc, scaleT, os)) { afterXform(); toast(L('Ölçeklendi ×', 'Scaled ×') + Math.round(sc * 1000) / 1000); }
}
function contentBounds(f = F()) {
  let b = null;
  for (const arr in KINDS) for (const o of f[arr]) {
    if (o.note) continue; // yorum iğnesi çizimin sınırını büyütmez (çıktıya girmez)
    const bb = bboxOf(KINDS[arr], o); if (!bb) continue;
    b = b ? { x0: Math.min(b.x0, bb.x0), y0: Math.min(b.y0, bb.y0), x1: Math.max(b.x1, bb.x1), y1: Math.max(b.y1, bb.y1) } : bb;
  }
  return b;
}

/* ---------- IndexedDB + Yerel Depolama ---------- */
const DB_NAME = 'FloorPlannerDB', DB_VER = 2;   // 2: 'textures' deposu (#40)
let _dbProm = null;
function openDB() {
  if (_dbProm) return _dbProm;
  _dbProm = new Promise((res, rej) => {
    let idb = null;
    try { idb = window.indexedDB; } catch (e) { }
    if (!idb) return rej(new Error(L('IndexedDB kullanılamıyor', 'IndexedDB is not available')));
    const req = idb.open(DB_NAME, DB_VER);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'name' });
      if (!db.objectStoreNames.contains('state')) db.createObjectStore('state');
      if (!db.objectStoreNames.contains('textures')) db.createObjectStore('textures', { keyPath: 'id' }); // özel doku görselleri, P dışında
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error || new Error(L('Tarayıcı veritabanı açılamadı', 'Could not open the browser database')));
    req.onblocked = () => rej(new Error(L('Tarayıcı veritabanı başka bir sekmede kilitli', 'The browser database is blocked by another tab')));
  });
  // Başarısız bir açılış kalıcı olarak saklanmaz: sonraki çağrı yeniden dener (#188)
  _dbProm.catch(() => { _dbProm = null; });
  return _dbProm;
}
async function dbPut(store, val, key) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite');
    const st = tx.objectStore(store);
    const r = key !== undefined ? st.put(val, key) : st.put(val);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbGet(store, key) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readonly');
    const r = tx.objectStore(store).get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbGetAll(store) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readonly');
    const r = tx.objectStore(store).getAll();
    r.onsuccess = () => res(r.result || []);
    r.onerror = () => rej(r.error);
  });
}
async function dbDel(store, key) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite');
    const r = tx.objectStore(store).delete(key);
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}
async function migrateLegacyStorage() {
  try {
    const raw = localStorage.getItem('fp_projects');
    if (raw) {
      const all = JSON.parse(raw);
      for (const [name, proj] of Object.entries(all)) {
        if (proj && proj.floors) await dbPut('projects', { name, updatedAt: Date.now(), project: proj });
      }
      localStorage.removeItem('fp_projects');
    }
    const auto = localStorage.getItem('fp_auto');
    if (auto) {
      const p = JSON.parse(auto);
      if (p && p.floors) await dbPut('state', p, 'auto');
      localStorage.removeItem('fp_auto');
    }
  } catch (e) { }
}

/* COLLAB-DIFF:BEGIN — nesne düzeyinde fark, uygulama ve kişi bazlı geri alma */
const COLLAB_META_KEYS = ['name', 'grid', 'gridType', 'wallT', 'wallH', 'activeLayer', 'layers', 'lw', 'lib', 'textures', 'qty', 'site', 'ground'];
const COLLAB_FLOOR_META = ['name', 'slabFloor', 'slabColor', 'wallH', 'lvl', 'glass', 'noSlab', 'groups'];
const COLLAB_ARR_KEYS = ['walls', 'ops', 'furn', 'rooms', 'slabs', 'voids', 'zones', 'sections', 'axes', 'dims', 'texts', 'sketches', 'drafts'];
const collabClone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const collabEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const collabVal = v => (v && typeof v === 'object' && v.__del ? undefined : v);

/* Proje alanları bütün değer olarak gider ({ prices: {…} } gibi). from → to farkını cur üstüne işler: başkasının aynı alandaki
   öteki anahtarlara yaptığı değişiklik kalır. Diziler ve tekil değerler bütün olarak to olur. */
function collabMerge3(cur, from, to) {
  if (collabEq(cur, from)) return to;
  const map = v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v));
  if (!map(cur) || !map(from) || !map(to)) return to;
  const a = from || {}, b = to || {}, out = Object.assign({}, cur);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype' || collabEq(a[k], b[k])) continue;
    const m = collabMerge3(out[k], a[k], b[k]);
    if (m === undefined) delete out[k]; else out[k] = m;
  }
  return to === undefined && !Object.keys(out).length ? undefined : out;
}

// Yamanın proje alanlarını proj'un şimdiki değeriyle birleştirir; fromMeta = yamanın dayandığı değerler
function collabRebaseMeta(proj, fromMeta, patch) {
  if (!patch || !patch.meta || typeof patch.meta !== 'object') return patch;
  const meta = {};
  for (const [k, v] of Object.entries(patch.meta)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const m = collabMerge3(proj[k], collabVal((fromMeta || {})[k]), collabVal(v));
    meta[k] = m === undefined ? { __del: true } : collabClone(m);
  }
  return Object.assign({}, patch, { meta });
}

function collabDiff(prev, next) {
  if (!prev || !next) return null;
  const patch = {};
  const meta = {};
  for (const k of COLLAB_META_KEYS) {
    if (!collabEq(prev[k], next[k])) meta[k] = next[k] === undefined ? { __del: true } : collabClone(next[k]);
  }
  if (Object.keys(meta).length) patch.meta = meta;

  const pFloors = prev.floors || [], nFloors = next.floors || [];
  const pOrder = pFloors.map(f => f.id), nOrder = nFloors.map(f => f.id);
  if (!collabEq(pOrder, nOrder)) patch.floorOrder = nOrder;

  const pMap = new Map(pFloors.map(f => [f.id, f]));
  const nMap = new Map(nFloors.map(f => [f.id, f]));
  const floors = {};

  for (const pf of pFloors) {
    if (!nMap.has(pf.id)) floors[pf.id] = { remove: true };
  }
  for (const nf of nFloors) {
    const pf = pMap.get(nf.id) || { id: nf.id };
    const fMeta = {};
    for (const mk of COLLAB_FLOOR_META) {
      if (!collabEq(pf[mk], nf[mk])) fMeta[mk] = nf[mk] === undefined ? { __del: true } : collabClone(nf[mk]);
    }
    const kDiff = {};
    for (const arr of COLLAB_ARR_KEYS) {
      const pList = pf[arr] || [], nList = nf[arr] || [];
      const oldById = new Map(pList.map(o => [o.id, o]));
      const newById = new Map(nList.map(o => [o.id, o]));
      const remove = [];
      for (const o of pList) if (!newById.has(o.id)) remove.push(o.id);
      const upsert = [];
      for (const o of nList) {
        const old = oldById.get(o.id);
        if (!old || !collabEq(old, o)) upsert.push(collabClone(o));
      }
      if (upsert.length || remove.length) {
        const kd = {};
        if (upsert.length) kd.upsert = upsert;
        if (remove.length) kd.remove = remove;
        kDiff[arr] = kd;
      }
    }
    const fp = {};
    if (Object.keys(fMeta).length) fp.meta = fMeta;
    if (Object.keys(kDiff).length) fp.k = kDiff;
    if (Object.keys(fp).length) floors[nf.id] = fp;
  }
  if (Object.keys(floors).length) patch.floors = floors;
  return Object.keys(patch).length ? patch : null;
}

function collabBlankFloor(id) {
  return {
    id, name: '', walls: [], ops: [], furn: [], rooms: [], slabs: [], voids: [], zones: [],
    sections: [], axes: [], dims: [], texts: [], sketches: [], drafts: [], groups: [],
    slabFloor: 'none', slabColor: null,
  };
}

function collabApply(proj, patch) {
  if (!proj || typeof proj !== 'object' || !patch || typeof patch !== 'object') return proj;
  if (patch.meta && typeof patch.meta === 'object') {
    for (const [k, v] of Object.entries(patch.meta)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (v && typeof v === 'object' && v.__del) delete proj[k];
      else proj[k] = collabClone(v);
    }
  }
  if (!Array.isArray(proj.floors)) proj.floors = [];
  if (patch.floors && typeof patch.floors === 'object') {
    for (const [fid, fp] of Object.entries(patch.floors)) {
      if (!fp || typeof fp !== 'object' || fid === '__proto__' || fid === 'constructor' || fid === 'prototype') continue;
      if (fp.remove) {
        proj.floors = proj.floors.filter(f => f.id !== fid);
        continue;
      }
      let fl = proj.floors.find(f => f.id === fid);
      if (!fl) { fl = collabBlankFloor(fid); proj.floors.push(fl); }
      if (fp.meta && typeof fp.meta === 'object') {
        for (const [mk, mv] of Object.entries(fp.meta)) {
          if (mk === '__proto__' || mk === 'constructor' || mk === 'prototype') continue;
          if (mv && typeof mv === 'object' && mv.__del) delete fl[mk];
          else fl[mk] = collabClone(mv);
        }
      }
      if (fp.k && typeof fp.k === 'object') {
        for (const arr of COLLAB_ARR_KEYS) {
          const kd = fp.k[arr];
          if (!kd || typeof kd !== 'object') continue;
          let list = Array.isArray(fl[arr]) ? fl[arr].slice() : [];
          if (Array.isArray(kd.remove) && kd.remove.length) {
            const rem = new Set(kd.remove);
            list = list.filter(o => o && !rem.has(o.id));
          }
          if (Array.isArray(kd.upsert) && kd.upsert.length) {
            const idx = new Map(list.map((o, i) => [o && o.id, i]));
            for (const item of kd.upsert) {
              if (!item || typeof item !== 'object' || typeof item.id !== 'string') continue;
              const copy = collabClone(item);
              if (idx.has(item.id)) list[idx.get(item.id)] = copy;
              else { idx.set(item.id, list.length); list.push(copy); }
            }
          }
          fl[arr] = list;
        }
      }
    }
  }
  if (Array.isArray(patch.floorOrder)) {
    const byId = new Map(proj.floors.map(f => [f.id, f]));
    const next = [];
    for (const fid of patch.floorOrder) {
      if (byId.has(fid)) { next.push(byId.get(fid)); byId.delete(fid); }
    }
    for (const f of byId.values()) next.push(f);
    proj.floors = next;
  }
  return proj;
}

function collabInvert(prev, patch) {
  if (!prev || !patch) return null;
  const inv = {};
  if (patch.meta) {
    inv.meta = {};
    for (const k of Object.keys(patch.meta)) {
      inv.meta[k] = prev[k] === undefined ? { __del: true } : collabClone(prev[k]);
    }
  }
  const pFloors = prev.floors || [];
  const pMap = new Map(pFloors.map(f => [f.id, f]));
  let restoreOrder = false;
  if (patch.floors) {
    inv.floors = {};
    for (const [fid, fp] of Object.entries(patch.floors)) {
      const pf = pMap.get(fid);
      if (fp.remove) {
        if (!pf) continue;
        restoreOrder = true;
        const fMeta = {};
        for (const mk of COLLAB_FLOOR_META) {
          if (pf[mk] !== undefined) fMeta[mk] = collabClone(pf[mk]);
        }
        const kDiff = {};
        for (const arr of COLLAB_ARR_KEYS) {
          if (pf[arr] && pf[arr].length) kDiff[arr] = { upsert: collabClone(pf[arr]) };
        }
        inv.floors[fid] = { meta: fMeta, k: kDiff };
      } else if (!pf) {
        inv.floors[fid] = { remove: true };
      } else {
        const out = {};
        if (fp.meta) {
          out.meta = {};
          for (const mk of Object.keys(fp.meta)) {
            out.meta[mk] = pf[mk] === undefined ? { __del: true } : collabClone(pf[mk]);
          }
        }
        if (fp.k) {
          out.k = {};
          for (const [arr, kd] of Object.entries(fp.k)) {
            const oldById = new Map((pf[arr] || []).map(o => [o.id, o]));
            const upsert = [], remove = [];
            for (const item of kd.upsert || []) {
              const old = oldById.get(item.id);
              if (old) upsert.push(collabClone(old));
              else remove.push(item.id);
            }
            for (const rid of kd.remove || []) {
              const old = oldById.get(rid);
              if (old) upsert.push(collabClone(old));
            }
            if (upsert.length || remove.length) {
              out.k[arr] = {};
              if (upsert.length) out.k[arr].upsert = upsert;
              if (remove.length) out.k[arr].remove = remove;
            }
          }
          if (!Object.keys(out.k).length) delete out.k;
        }
        if (Object.keys(out).length) inv.floors[fid] = out;
      }
    }
    if (!Object.keys(inv.floors).length) delete inv.floors;
  }
  if (patch.floorOrder && (restoreOrder || !patch.floors || Object.values(patch.floors).every(fp => !fp.remove && pMap.has(Object.keys(patch.floors)[0])))) {
    const addedOnly = patch.floors && Object.entries(patch.floors).some(([fid, fp]) => !fp.remove && !pMap.has(fid));
    if (!addedOnly || restoreOrder) inv.floorOrder = pFloors.map(f => f.id);
  }
  return Object.keys(inv).length ? inv : null;
}
/* Gelen yamadan sonra odadaki durum: cur (yama uygulanmış P) içinden henüz commit edilmemiş kendi değişikliklerim (pending =
   collabDiff(base, P)) çıkarılır. Çıkarılmazsa sonraki commit fark görmez ve yazılmakta olan değer odaya hiç gitmez. */
function collabRoomSnap(base, cur, pending, patch) {
  const snap = collabClone(cur);
  if (!pending) return snap;
  collabApply(snap, collabInvert(base, pending));
  return collabApply(snap, patch); // aynı nesneye / alana gelen değişiklik geri kalır
}
/* COLLAB-DIFF:END */

/* ---------- Geçmiş & kayıt ---------- */
let saveTimer = null;
let terrRev = 0; // içerik sürümü: commit() ve canlı ortak düzenleme yamaları artırır (arazi önbelleği, #149)
function commit(label) {
  terrRev++;
  if (typeof collab !== 'undefined' && collab.applying) return;
  if (typeof collabReadOnly === 'function' && collabReadOnly()) return;
  if (typeof grpEditAbsorb === 'function') grpEditAbsorb(); // grup düzenleme modunda yeni çizilenler gruba katılır
  for (const fl of P.floors) syncAccWalls(fl, true); // akordiyon duvarlar bağlı uçları izler (düzen pozundan önce)
  followRooms(); // #201: duvarlarını izleyen odalar duvar değişikliğinden sonra yeniden algılanır
  if (typeof syncActiveVars === 'function') syncActiveVars();
  stampLayers(); // yeni nesneler etkin katmana (#32)
  for (const fl of P.floors) for (const o of fl.furn) if (isParamRoof(o)) o.h = roofHeight(o); // çatı yüksekliği parametrelerden (boyutlandırma / ölçek sonrası) (#115)
  syncStairVoids(); // merdivene bağlı üst kat boşlukları merdiveni izler
  syncCeilMounts(); // tavana sabit eşyalar (armatürler) kat yüksekliğini izler (#120)
  const s = JSON.stringify(P);
  if (hist[hi] === s) return;
  const prev = hist[hi];
  hist = hist.slice(0, hi + 1); hist.push(s); if (hist.length > 150) hist.shift();
  while (hist.length > 30 && hist.length * s.length > 12e7) hist.shift(); // çok büyük proje (IFC, içe aktarılmış modeller): bellek sınırı, en az 30 adım
  hi = hist.length - 1;
  histNote(s, label, prev); // #208: adım adı (verilmediyse farktan) + zaman
  if (typeof collabOnCommit === 'function') collabOnCommit(s);
  autosave(); updateUndo();
  if (fp3DOn()) schedBuild3D(); // 3B'de çizim aracıyla eklenen / değişen nesne sahnede görünsün
  if (tour) tourCheck(); // #197: ilk açılış turu yapılanı görünce ilerler
}
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try { await dbPut('state', JSON.parse(JSON.stringify(P)), 'auto'); await dbPut('state', tabsState(), 'tabs'); syncNoteSave(); }
    catch (e) {
      try { localStorage.setItem('fp_auto', JSON.stringify(P)); }
      catch (e2) { toast(L('Otomatik kayıt başarısız', 'Autosave failed')); }
    }
  }, 350);
}
const GRID_PRESETS = ['5', '10', '25', '50', '100', '300', '500', '2.54', '15.24', '30.48', '91.44']; // emperyal: 1 in, 6 in, 1 ft, 3 ft (#194)
// birim seçimine göre ızgara adımı seçenekleri (metrik ya da emperyal adımlar)
function syncUnitsUI() {
  const s = $('#sUnits'); if (s) s.value = units;
  for (const o of $('#sGrid').options) { const imp = /\.\d/.test(o.value); if (o.value !== 'custom') o.hidden = imp !== isImp() && String(P && P.grid) !== o.value; }
}
function setUnits(u) {
  units = u === 'imperial' ? 'imperial' : 'metric';
  localStorage.setItem('fp_units', units);
  syncUnitsUI(); applyView(); refresh(); buildLib();
  toast(isImp() ? L('Birimler: fit-inç', 'Units: feet and inches') : L('Birimler: metre / cm', 'Units: metres / cm'));
}
function syncGridUI() {
  const g = String(P.grid);
  if (GRID_PRESETS.includes(g)) {
    $('#sGrid').value = g;
    $('#lblGridCustom').style.display = 'none';
  } else {
    $('#sGrid').value = 'custom';
    $('#lblGridCustom').style.display = 'inline-flex';
    $('#iGridCustom').value = P.grid;
  }
  $('#sGridType').value = P.gridType || 'square';
  syncUnitsUI();
  $('#lblAngle').textContent = P.gridType === 'triangle' ? L('Açı 30°', 'Angle 30°') : L('Açı 15°', 'Angle 15°');
}
function restore(s) {
  P = JSON.parse(s); P.gridType = P.gridType || 'square';
  wallSigReset(); // #201: geri alınan durum odaların duvar izlemesi için yeni taban
  fi = clamp(fi, 0, P.floors.length - 1);
  sel = sel.filter(id => find(id));
  $('#pname').value = P.name; syncGridUI();
  refresh(); buildLib(); // kütüphane ön ayarları / şekiller de geri alınır (#42)
  if (ui.view3d && T3) schedBuild3D(); // undo/redo sonrası 3B sahnesi tazelensin
  if (ui.modal === 'arch') { archRedraw(); archRenderProps(); } // kesit/görünüş penceresi açıksa tazelensin
}
function undo() { if (typeof collab !== 'undefined' && collab.room) { collabUndo(); return; } if (hi > 0) { hi--; restore(hist[hi]); autosave(); updateUndo(); } }
function redo() { if (typeof collab !== 'undefined' && collab.room) { collabRedo(); return; } if (hi < hist.length - 1) { hi++; restore(hist[hi]); autosave(); updateUndo(); } }
function updateUndo() {
  if (typeof collab !== 'undefined' && collab.room) {
    $('#bUndo').disabled = collab.role !== 'editor' || !collab.undoStack.length;
    $('#bRedo').disabled = collab.role !== 'editor' || !collab.redoStack.length;
    syncTouchBar();
    return;
  }
  $('#bUndo').disabled = hi <= 0; $('#bRedo').disabled = hi >= hist.length - 1; syncTouchBar();
  const hm = $('#histMenu'); if (hm && !hm.hidden) histMenuOpen(true); // açık geçmiş listesi güncel kalır (#208)
}
/* ---------- Değişiklik geçmişi (#208) ----------
   hist[] anlık görüntüleri isimsizdir; adlar iki yerden gelir: commit(label) verdiyse histNames (anlık görüntü metni → { l, t }),
   yoksa iki komşu görüntünün farkından (histDiffLabel, sonuç önbellekte). Paralel dizi tutulmaz: sekmeler, dokunmatik geri alma,
   dışarıdan gelen sürümler hist'i nasıl değiştirirse değiştirsin adlar görüntünün kendisine bağlı kalır. */
const histNames = new Map(), histDiffCache = new Map();
function histNote(s, label, prev) {
  const e = histNames.get(s) || {}; e.t = e.t || Date.now(); if (prev !== undefined && e.p === undefined) e.p = prev; if (label) e.l = String(label).slice(0, 80); histNames.set(s, e);
  if (histNames.size > 600) histPrune();
}
// hiçbir sekmenin geçmişinde olmayan görüntülerin adları atılır (bellek düz kalır)
function histPrune() {
  const live = new Set(hist); for (const t of (typeof tabs !== 'undefined' && tabs) || []) for (const s of t.hist || []) live.add(s);
  for (const k of histNames.keys()) if (!live.has(k)) histNames.delete(k);
  for (const k of histDiffCache.keys()) if (!live.has(k)) histDiffCache.delete(k);
}
const HIST_KIND = {
  wall: ['duvar', 'wall', 'walls'], op: ['kapı / pencere', 'opening', 'openings'], furn: ['eşya', 'item', 'items'], room: ['oda', 'room', 'rooms'],
  slab: ['döşeme', 'slab', 'slabs'], void: ['boşluk', 'void', 'voids'], zone: ['alan', 'zone', 'zones'], section: ['kesit', 'section', 'sections'],
  axis: ['aks', 'axis', 'axes'], dim: ['ölçü', 'dimension', 'dimensions'], text: ['yazı', 'text', 'texts'], sketch: ['kalem çizimi', 'sketch', 'sketches'], draft: ['çizgi', 'drafting line', 'drafting lines'],
};
const HIST_POS = new Set(['x', 'y', 'a', 'b', 'pts', 'rot', 'd', 'hp', 'bel']);
const histCap = s => s.charAt(0).toLocaleUpperCase(lang === 'tr' ? 'tr' : 'en') + s.slice(1);
function histKindName(k, n) { const d = HIST_KIND[k] || ['nesne', 'object', 'objects']; return L(d[0], n === 1 ? d[1] : d[2]); }
// iki proje görüntüsü arasındaki farkı kısa bir eylem adına çevirir (saf: P'ye dokunmaz)
function histDiffLabel(a, b) {
  if (!a) return L('Başlangıç', 'Initial state');
  let A, B; try { A = JSON.parse(a); B = JSON.parse(b); } catch (_) { return L('Değişiklik', 'Change'); }
  const fa = A.floors || [], fb = B.floors || [];
  if (fb.length > fa.length) return L('Kat ekle', 'Add floor');
  if (fb.length < fa.length) return L('Kat sil', 'Delete floor');
  const add = {}, del = {}, mov = {}, ed = {}; let n = 0;
  const bump = (m, k) => { m[k] = (m[k] || 0) + 1; n++; };
  fb.forEach((f, i) => {
    const g = fa[i] || {};
    for (const [arr, k] of Object.entries(KINDS)) {
      const old = new Map((g[arr] || []).map(o => [o.id, o])), now = new Set();
      for (const o of f[arr] || []) {
        now.add(o.id); const p = old.get(o.id);
        if (!p) { bump(add, k); continue; }
        let pos = false, other = false;
        for (const key of new Set([...Object.keys(o), ...Object.keys(p)])) if (JSON.stringify(o[key]) !== JSON.stringify(p[key])) { if (HIST_POS.has(key)) pos = true; else other = true; }
        if (other) bump(ed, k); else if (pos) bump(mov, k);
      }
      for (const id of old.keys()) if (!now.has(id)) bump(del, k);
    }
  });
  if (!n) {
    if (A.name !== B.name) return L('Projeyi yeniden adlandır', 'Rename project');
    if (fb.some((f, i) => f.name !== (fa[i] || {}).name)) return L('Katı yeniden adlandır', 'Rename floor');
    if (JSON.stringify(A.layers) !== JSON.stringify(B.layers) || A.activeLayer !== B.activeLayer) return L('Katmanlar', 'Layers');
    if (JSON.stringify(A.lib) !== JSON.stringify(B.lib)) return L('Kütüphane', 'Library');
    return L('Proje ayarları', 'Project settings');
  }
  const one = (m, tr, en) => { const ks = Object.keys(m); if (ks.length !== 1) return null; const c = m[ks[0]], nm = histKindName(ks[0], c); return c === 1 ? L(histCap(nm) + ' ' + tr, en + ' ' + nm) : L(c + ' ' + nm + ' ' + tr, en + ' ' + c + ' ' + nm); };
  const parts = [[add, 'ekle', 'Add'], [del, 'sil', 'Delete'], [mov, 'taşı', 'Move'], [ed, 'düzenle', 'Edit']].filter(([m]) => Object.keys(m).length);
  if (parts.length === 1) { const r = one(...parts[0]); if (r) return r; const [, tr, en] = parts[0]; return L(n + ' nesne ' + tr, en + ' ' + n + ' objects'); }
  // bir kapı / eşya eklemek ya da silmek komşu nesneleri de dokundurur (duvar, oda düzeni): ana eylem eklenen / silinen nesnedir
  if (Object.keys(add).length === 1 && !Object.keys(del).length) return one(add, 'ekle', 'Add');
  if (Object.keys(del).length === 1 && !Object.keys(add).length) return one(del, 'sil', 'Delete');
  return L(n + ' nesne değişti', n + ' objects changed');
}
// i. adımın adı (commit(label) > fark), önbellekli
function histLabel(i, h = hist) {
  const s = h[i], e = histNames.get(s); if (e && e.l) return e.l;
  const prev = e && e.p !== undefined ? e.p : i > 0 ? h[i - 1] : null, c = histDiffCache.get(s); // önceki görüntü kayıtlıysa o (150 sınırında baş kayar)
  if (c && c.p === prev && c.lang === lang) return c.l;
  const l = histDiffLabel(prev, s); histDiffCache.set(s, { p: prev, l, lang }); return l;
}
function histAgo(t) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return L('az önce', 'just now');
  const m = Math.round(s / 60); if (m < 60) return L(m + ' dk önce', m + ' min ago');
  const h = Math.round(m / 60); return L(h + ' sa önce', h + ' h ago');
}
// geçmişte i. adıma atla; sonraki adımlar yeni bir düzenlemeye kadar yinelenebilir kalır
function histJump(i) {
  if (typeof collab !== 'undefined' && collab.room) { toast(L('Canlı odada geçmiş listesi kullanılamaz — Geri al / Yinele kullanın', 'The history list is not available in a live room — use Undo / Redo')); return false; }
  i = Math.round(+i); if (!(i >= 0 && i < hist.length) || i === hi) return false;
  hi = i; restore(hist[hi]); autosave(); updateUndo();
  return true;
}
function histMenuHtml() {
  const rows = [];
  for (let i = hist.length - 1; i >= 0; i--) {
    const e = histNames.get(hist[i]), cls = i === hi ? ' cur' : i > hi ? ' fut' : '';
    rows.push(`<button class="btn hist-row${cls}" data-hist="${i}"${i === hi ? ' aria-current="step"' : ''}><span class="hist-n">${i + 1}</span><span class="hist-l">${esc(histLabel(i))}</span><span class="hist-t">${i === hi ? L('şu an', 'now') : esc(histAgo(e && e.t))}</span></button>`);
  }
  return `<div class="dl-h">${L('Değişiklik geçmişi', 'Changes history')} · ${hist.length}</div><div class="hist-list">${rows.join('')}</div>`;
}
function histMenuOpen(on) {
  let m = $('#histMenu'); const b = $('#bHist'); if (!b) return;
  if (on == null) on = !m || m.hidden;
  if (on && typeof collab !== 'undefined' && collab.room) { histJump(-1); on = false; }
  if (!m) {
    if (!on) return;
    m = document.createElement('div'); m.id = 'histMenu'; m.className = 'dl-menu hist-menu'; m.hidden = true; document.body.appendChild(m);
    m.addEventListener('click', e => { const r = e.target.closest('[data-hist]'); if (!r) return; histJump(r.dataset.hist); histMenuOpen(true); });
  }
  m.hidden = !on; b.setAttribute('aria-expanded', String(on)); b.classList.toggle('on', on);
  if (!on) return;
  m.innerHTML = histMenuHtml();
  const r = b.getBoundingClientRect(); m.style.top = Math.round(r.bottom + 4) + 'px'; m.style.left = Math.round(Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8))) + 'px';
  const cur = m.querySelector('.cur'); if (cur) cur.scrollIntoView({ block: 'nearest' });
}
/* ---------- Çizim katmanları (issue #32) ----------
   P.layers = [{ id, name, color, vis, lock, print }], P.activeLayer = id. '0' = Varsayılan katman, silinemez.
   Nesnede layer alanı yoksa '0' sayılır (eski projeler değişmeden açılır). commit() etkin katman '0' değilse
   katmansız (= yeni) nesneleri etkin katmana damgalar; ilk özel katman eklenirken mevcut nesneler önce '0'a yazılır. */
const LAYER_COLS = ['#64748b', '#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777'];
const defaultLayer = () => ({ id: '0', name: L('Varsayılan', 'Default'), color: '#64748b', vis: true, lock: false, print: true });
const layerById = id => (P.layers || []).find(l => l.id === (id || '0'));
// Gizli tekil ögeler (#174) veya gizli (ya da baskıda çıkmayan) katmanlardaki nesneler olmadan katın sığ kopyası; hepsi görünürse kat aynen döner
function visFloor(f, print = false, lift = false) {
  if (lift) return liftLayers(visFloor(f, print));
  f = expandCurved(f); // #202: eğri duvar → düz parçalar (2B, 3B, kesit, dışa aktarma)
  if (f.walls && f.walls.some(w => w.acc && (wLen(w) < 1 || w.acc.fill === 'fan'))) { // kapanmış akordiyon duvar (boşluk yok) çizilmez; yelpazede kapı / pencere yok
    const g = Object.assign({}, f); g.walls = f.walls.filter(w => !(w.acc && wLen(w) < 1));
    const wl = new Set(g.walls.filter(w => !isAccFan(w)).map(w => w.id)); g.ops = f.ops.filter(o => wl.has(o.wall)); f = g;
  }
  const hide = P.layers && P.layers.length > 1 ? new Set(P.layers.filter(l => !l.vis || (print && l.print === false)).map(l => l.id)) : null;
  if (!(hide && hide.size)) {
    let hasHidden = false;
    for (const k in KINDS) if ((f[k] || []).some(o => o && o.hidden)) { hasHidden = true; break; }
    if (!hasHidden) return f;
  }
  const ok = o => o && !o.hidden && (!(hide && hide.size) || !hide.has(o.layer || '0')), g = Object.assign({}, f);
  for (const k in KINDS) g[k] = (f[k] || []).filter(ok);
  const wl = new Set(g.walls.map(w => w.id)); g.ops = g.ops.filter(o => wl.has(o.wall));
  return g;
}
/* Katman yükseltisi: P.layers[i].z (cm, ±LAYER_Z_MAX; yok = 0). O katmandaki her şey 3B'de, kesit / görünüşlerde, yürüyüşte
   ve IFC / Revit çıktısında bu kadar yukarı (eksi: aşağı) kayar; nesnelerin kendi değerleri değişmez, 2B plan aynı kalır.
   liftLayers kaydırılan nesnelerin sığ kopyalarını döndürür: duvar → elev, eşya → elev, serbest döşeme → off,
   oda → köşelerinde eşit kot noktaları (eğimli yüzey motoru, SURF-SLOPE) — yani oda zemini de bir platform olarak kalkar. */
const LAYER_Z_MAX = 500;
const layerZ = id => { const l = layerById(id), z = l ? +l.z : 0; return z ? Math.max(-LAYER_Z_MAX, Math.min(LAYER_Z_MAX, z)) : 0; };
function liftLayers(f) {
  if (!P.layers || P.layers.length < 2 || !P.layers.some(l => +l.z)) return f;
  const g = Object.assign({}, f), dz = o => layerZ(o.layer);
  g.walls = (f.walls || []).map(w => dz(w) ? Object.assign({}, w, { elev: Math.round(+w.elev || 0) + dz(w) }) : w);
  g.furn = (f.furn || []).map(o => dz(o) ? Object.assign({}, o, { elev: (+o.elev || 0) + dz(o) }) : o);
  g.slabs = (f.slabs || []).map(s => dz(s) ? Object.assign({}, s, { off: (+s.off || 0) + dz(s) }) : s);
  g.rooms = (f.rooms || []).map(r => {
    const z = dz(r); if (!z || !r.pts || r.pts.length < 3 || r.floor === 'glass') return r;
    const hp = (Array.isArray(r.hp) ? r.hp : []).map(q => ({ x: q.x, y: q.y, z: (+q.z || 0) + z }));
    for (const p of r.pts) if (!hp.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 1)) hp.push({ x: p.x, y: p.y, z });
    return hp.length > SURF_HP_MAX ? r : Object.assign({}, r, { hp });
  });
  return g;
}
// Seçilebilir mi: gizli ögeler (#174) ile gizli ve kilitli katmanlardaki nesneler tıklanamaz, kutuyla seçilemez, silinemez
function pickable(id) {
  const fd = find(id) || findAnyFloor(id); if (!fd) return true; // 3B: başka kattaki nesne de katman kilidine uyar (#82)
  if (fd.o.hidden) return false;
  if (fd.kind === 'op' && fd.o.wall) {
    const fl = fd.floor || (P && P.floors && P.floors.find(x => (x.ops || []).some(o => o.id === id)));
    if (fl && (fl.walls || []).some(w => w.id === fd.o.wall && w.hidden)) return false;
  }
  const l = layerById(fd.o.layer); return !l || (l.vis && !l.lock);
}
// Tekil öge gizleme & Gizli ögeler paneli (#174)
function hiddenItems() {
  const out = [];
  if (!P || !Array.isArray(P.floors)) return out;
  P.floors.forEach((f, floorIdx) => {
    for (const arr in KINDS) for (const o of f[arr] || []) if (o && o.hidden) {
      out.push({ id: o.id, kind: KINDS[arr], arr, o, floor: f, floorIdx, label: objLabel(o.id) });
    }
  });
  return out;
}
function hideIds(ids) {
  const hideSet = new Set(); let n = 0;
  for (const id of ids || []) {
    if (!id || id === 'bg') continue;
    const fd = find(id) || findAnyFloor(id);
    if (!fd || fd.kind === 'bg') continue;
    if (!fd.o.hidden) { fd.o.hidden = true; n++; }
    hideSet.add(id);
    if (fd.kind === 'wall') for (const op of (fd.floor || F()).ops || []) if (op.wall === id) hideSet.add(op.id);
  }
  if (!n) return 0;
  sel = sel.filter(id => !hideSet.has(id));
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  toast(L(`🙈 ${n} öge gizlendi`, `🙈 Hid ${n} item(s)`));
  return n;
}
function hideSel() { return hideIds(sel); }
function unhideId(id, select = false) {
  const fd = find(id) || findAnyFloor(id); if (!fd || !fd.o.hidden) return false;
  delete fd.o.hidden;
  if (select && (find(id) || ui.view3d) && pickable(id)) sel = [id];
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  return true;
}
function unhideAll() {
  let n = 0;
  for (const f of P.floors) for (const arr in KINDS) for (const o of f[arr] || []) if (o && o.hidden) { delete o.hidden; n++; }
  if (!n) return 0;
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  toast(L(`👁 ${n} gizli öge tekrar açıldı`, `👁 Showed ${n} hidden item(s)`));
  return n;
}
function hiddenPanelHtml(compact = false) {
  const items = hiddenItems();
  if (!items.length) return '';
  const multi = P.floors.length > 1;
  const body = items.map(it =>
    `<div class="row" style="align-items:center;gap:6px;margin:2px 0;justify-content:space-between">`
    + `<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(it.label)}">${esc(it.label)}${multi ? ` <small class="muted">(${esc(it.floor.name)})</small>` : ''}</span>`
    + `<button class="btn sm" data-act="unhide" data-hid="${esc(it.id)}" title="${L('Tekrar göster', 'Show item')}">👁 ${L('Göster', 'Show')}</button>`
    + `</div>`
  ).join('') + `<div class="row" style="margin-top:4px"><button class="btn sm primary" data-act="unhideall">👁 ${L('Gizli ögeleri aç', 'Show hidden items')}</button></div>`;
  if (compact) return `<details class="hidden-items"><summary>🙈 ${L('Gizli ögeler', 'Hidden items')} (${items.length})</summary>${body}</details>`;
  return `<h4>🙈 ${L('Gizli ögeler', 'Hidden items')} (${items.length})</h4>` + body;
}
function stampLayers(all = false) {
  const act = all ? '0' : (P.activeLayer || '0'); if (act === '0' && !all) return;
  for (const f of P.floors) for (const k in KINDS) for (const o of f[k] || []) if (!o.layer) o.layer = act;
}
function syncLayerUI() {
  const s = $('#sLayer'); if (!s || !P) return;
  s.innerHTML = (P.layers || [defaultLayer()]).map(l => `<option value="${esc(l.id)}">${l.vis ? '' : '🚫 '}${l.lock ? '🔒 ' : ''}${esc(l.name)}</option>`).join('');
  s.value = P.activeLayer || '0';
}
function layersPanelHtml() {
  let h = `<h4>${L('Çizim katmanları', 'Drawing layers')}</h4>`;
  for (const l of P.layers) {
    const lid = esc(l.id), on = (P.activeLayer || '0') === l.id;
    h += `<div class="row lyr" style="gap:4px;align-items:center;margin:2px 0;flex-wrap:nowrap">`
      + `<input type="radio" name="actlayer" data-k="lyr" data-p="active" data-lid="${lid}" ${on ? 'checked' : ''} title="${L('Etkin katman (yeni nesneler buraya)', 'Active layer (new objects go here)')}">`
      + `<input type="color" data-k="lyr" data-p="color" data-lid="${lid}" value="${esc(l.color || '#64748b')}" style="width:22px;height:22px;padding:0;border:0;flex:none">`
      + `<input type="text" data-k="lyr" data-p="name" data-lid="${lid}" value="${esc(l.name)}" style="flex:1;min-width:0">`
      + `<button class="btn sm" data-act="lyrvis" data-lid="${lid}" title="${L('Göster / gizle (2B, 3B, çıktı)', 'Show / hide (2D, 3D, export)')}">${l.vis ? '👁' : '🚫'}</button>`
      + `<button class="btn sm" data-act="lyrlock" data-lid="${lid}" title="${L('Kilitle (seçilemez, silinemez)', 'Lock (cannot be selected or deleted)')}">${l.lock ? '🔒' : '🔓'}</button>`
      + `<button class="btn sm" data-act="lyrprint" data-lid="${lid}" title="${L('Çıktıya dahil (PNG / SVG / PDF)', 'Include in exports (PNG / SVG / PDF)')}">${l.print === false ? '⛔' : '🖨'}</button>`
      + (layerDraftCount(l.id) ? `<button class="btn sm" data-act="lyrwalls" data-lid="${lid}" title="${L('Bu katmandaki paralel çizgi çiftlerini duvara çevir (DXF)', 'Turn this layer’s parallel line pairs into walls (DXF)')}">🧱</button>` : '')
      + (l.id === '0' ? '' : `<button class="btn sm" data-act="lyrdel" data-lid="${lid}" style="color:var(--danger)" title="${L('Katmanı sil (nesneler Varsayılan katmana geçer)', 'Delete layer (objects move to Default)')}">🗑</button>`)
      + `</div>`
      + `<label class="f" style="margin:0 0 6px 22px" title="${L('Bu katmandaki duvar, eşya, döşeme ve odalar 3B’de, kesitlerde ve yürüyüşte birlikte bu kadar yükselir (eksi = alçalır); 2B plan değişmez', 'The walls, items, slabs and rooms on this layer move up by this much together in 3D, sections and walk mode (minus = down); the 2D plan stays the same')}"><span>↕ ${L('Katman yüksekliği (cm)', 'Layer height (cm)')}</span><input type="number" data-k="lyr" data-p="z" data-lid="${lid}" value="${+l.z || 0}" min="${-LAYER_Z_MAX}" max="${LAYER_Z_MAX}" step="10"></label>`;
  }
  return h + `<div class="row"><button class="btn sm" data-act="lyradd">${L('＋ Katman ekle', '＋ Add layer')}</button></div>`;
}
// Seçim panelinde "Katman" listesi (yalnızca birden fazla katman varken)
function selLayerHtml(os) {
  if (!P.layers || P.layers.length < 2 || !os.length) return '';
  const cur = new Set(os.map(x => x.o.layer || '0')), one = cur.size === 1 ? [...cur][0] : '';
  return `<label class="f"><span>${L('Katman', 'Layer')}</span><select data-k="sellayer" data-p="layer">${one ? '' : `<option value="" selected>${L('(karışık)', '(mixed)')}</option>`}${P.layers.map(l => `<option value="${esc(l.id)}" ${one === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>`;
}
function layerAct(a, lid) {
  const l = layerById(lid);
  if (a === 'lyrwalls') { layerToWalls(lid || '0'); return; }
  if (a === 'lyradd') {
    stampLayers(true); // mevcut katmansız nesneler Varsayılan'da kalsın
    const id = uid(); P.layers.push({ id, name: L('Katman ', 'Layer ') + P.layers.length, color: LAYER_COLS[P.layers.length % LAYER_COLS.length], vis: true, lock: false, print: true });
    P.activeLayer = id;
  } else if (!l) return;
  else if (a === 'lyrvis') l.vis = !l.vis;
  else if (a === 'lyrlock') l.lock = !l.lock;
  else if (a === 'lyrprint') l.print = l.print === false;
  else if (a === 'lyrdel') {
    if (l.id === '0') return;
    askConfirm(L(`“${l.name}” katmanı silinsin mi? Nesneleri Varsayılan katmana geçer.`, `Delete layer “${l.name}”? Its objects move to Default.`), { ok: L('Sil', 'Delete'), danger: true }).then(ok => { if (ok === true) layerAct('lyrdelok', l.id); });
    return;
  }
  else if (a === 'lyrdelok') {
    for (const f of P.floors) for (const k in KINDS) for (const o of f[k] || []) if (o.layer === l.id) o.layer = '0';
    P.layers = P.layers.filter(x => x !== l); if (P.activeLayer === l.id) P.activeLayer = '0';
  }
  sel = sel.filter(pickable);
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
}
/* ---------- Özel zemin dokuları (issue #40) ----------
   Proje yalnızca künyeyi taşır: P.textures = [{ id, name, w, h }] (w/h = gerçek tekrar ölçüsü, cm).
   Görsel verisi P'nin DIŞINDA durur — IndexedDB 'textures' deposu (id → dataURL) + bellekteki TEX önbelleği —
   böylece 150 geri-al anlık görüntüsü ve her otomatik kayıt resmi tekrar tekrar kopyalamaz.
   Kaplama alanında 'tex:<id>' olarak seçilir (oda, serbest döşeme, kat döşemesi). ⬇ JSON veriyi texData
   içinde paketler; içe aktarım onu yeniden IndexedDB'ye yazar ve P'den çıkarır. */
const TEX = new Map();            // id → { data, url, img, ready }
const TEX_MAX = 1024;             // yüklenen görselin en uzun kenarı (px)
const texIdOf = kind => typeof kind === 'string' && kind.startsWith('tex:') ? kind.slice(4) : null;
const texMeta = id => ((P && P.textures) || []).find(t => t.id === id) || null;
// kaplama gerçekten çizilebilir mi: yerleşik desen ya da künyesi + görseli hazır özel doku; değilse null (düz renk)
function finishKind(kind) {
  if (!kind || kind === 'none') return null;
  const id = texIdOf(kind);
  if (!id) return FLOORS[kind] ? kind : null;
  const e = TEX.get(id); return texMeta(id) && e && e.ready ? kind : null;
}
/* Doku yönü ve başlangıç çizgisi (#249): oda / döşeme / arsa bölgesinde o.tx = { a: derece, x, y } — desenin eksenleri a kadar
   (saat yönü, ekranda) döner ve desen (x, y) noktasından başlar. tx yoksa ya da hepsi 0 ise önceki davranış (genel eksenler, 0,0).
   2B: desene patternTransform (finishPolySvg); 3B: geometri UV'leri aynı dönüşümün tersiyle (txApplyUV). */
const TX_MAX = 100000;
function cleanTx(o, key = 'tx') {
  if (!o || typeof o !== 'object') return;
  const t = o[key];
  if (!t || typeof t !== 'object') { delete o[key]; return; }
  const a = ((+t.a || 0) % 360 + 360) % 360, x = +t.x || 0, y = +t.y || 0;
  const r = (v, m) => Math.round(Math.max(-TX_MAX, Math.min(TX_MAX, v)) * m) / m;
  const n = { a: r(a, 100) % 360, x: r(x, 10), y: r(y, 10) };
  if (!n.a && !n.x && !n.y) delete o[key]; else o[key] = n;
}
const txOf = (o, key = 'tx') => { const t = o && o[key]; return t && (t.a || t.x || t.y) ? t : null; };
// duvar yüzü (#249): w.tx1 / w.tx2 = { a, x, y } — x duvarın a ucundan boyunca (cm), y duvar tabanından yukarı (cm); yüz kaplaması yoksa yok sayılır
const wallTx = (w, i) => txOf(w, 'tx' + i);
// seçilen kenar p → q: desen kenara paralel, başlangıç p noktasında
const txFromEdge = (p, q) => ({ a: ((Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI) % 360 + 360) % 360, x: p.x, y: p.y });
// plan noktası → desen koordinatı (3B UV): R(-a) · (p - başlangıç)
function txPoint(x, y, tx) {
  const r = tx.a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), dx = x - tx.x, dy = y - tx.y;
  return [dx * c + dy * s, -dx * s + dy * c];
}
const finishPat = kind => { const id = texIdOf(kind); return id ? 'p-tex-' + id : 'p-' + kind; };
// kaplama seçicisi: yerleşik desenler + projenin özel dokuları
function floorOpts() {
  const o = { ...getFloors() };
  for (const t of (P.textures || [])) o['tex:' + t.id] = '🖼 ' + esc(t.name);
  return o;
}
function dataUrlBlob(d) {
  const i = d.indexOf(','), head = d.slice(0, i), mime = (head.match(/data:([^;,]+)/) || [])[1] || 'image/png';
  if (!/;base64/i.test(head)) return new Blob([decodeURIComponent(d.slice(i + 1))], { type: mime }); // üretilen SVG dokular
  const bin = atob(d.slice(i + 1)), a = new Uint8Array(bin.length);
  for (let j = 0; j < bin.length; j++) a[j] = bin.charCodeAt(j);
  return new Blob([a], { type: mime });
}
// tuvalde kısa blob: adresi kullanılır (her render'da yüz KB'lık dataURL'yi DOM'a yazmamak için); dışa aktarımda dataURL
function cacheTex(id, data) {
  let e = TEX.get(id);
  if (e && e.data === data) return e;
  if (e && e.url && e.url.startsWith('blob:')) URL.revokeObjectURL(e.url);
  e = { data, url: data, img: new Image(), ready: false };
  try { e.url = URL.createObjectURL(dataUrlBlob(data)); } catch (er) { }
  e.img.onload = () => { e.ready = true; if (P) render(); if (ui.view3d && T3) schedBuild3D(); if (ui.modal === 'parts') pbLive(); };
  e.img.src = data;
  TEX.set(id, e); return e;
}
/* Arka plan görseli (#187): baytlar da dokular gibi P'nin dışında (IndexedDB 'textures' + TEX) durur;
   P.bg yalnız künyedir { id: 'bg', img: <görsel id>, x, y, w, h, op, lock }. Eskiden src'deki birkaç MB'lık
   dataURL her geri-al anlık görüntüsüne, her otomatik kayda ve her render karşılaştırmasına giriyordu.
   Eski kayıtlar (src içinde dataURL) normalizeProject'te bgAbsorb ile bir kez dışarı taşınır; link, canlı oda
   ve eski sürümler için bgInline görseli yeniden src'ye koyar. */
const BG_MAX = 4096;              // yüklenen arka planın en uzun kenarı (px): çizim ve ölçek ayarı için yeterli
const bgData = b => (b ? (typeof b.src === 'string' && b.src) || ((b.img && TEX.get(b.img)) || {}).data || '' : '');
function bgAbsorb(b) {
  if (!b || typeof b.src !== 'string' || !b.src.startsWith('data:image/')) return b;
  // kimlik görselin içeriğinden: aynı görsel (canlı odada her arka plan değişikliği yeniden gelir) yeni kopya açmaz, eşlerde aynı kimlik
  const id = 'bg' + strHash(b.src).replace(':', 'x'), had = TEX.has(id); cacheTex(id, b.src);
  if (had) { b.img = id; delete b.src; return b; }
  dbPut('textures', { id, data: b.src }).catch(() => { });
  b.img = id; delete b.src; return b;
}
// görsel src'ye gömülü kopya (paylaşım linki, canlı oda); görsel yoksa null
function bgInline(b) {
  const d = bgData(b); if (!b || !d) return null;
  const o = { ...b, src: d }; delete o.img; return o;
}
const texRefIds = proj => [...((proj && proj.textures) || []).map(t => t.id), ...(proj && proj.bg && proj.bg.img ? [proj.bg.img] : [])];
// projenin dokularını (ve arka plan görselini) IndexedDB'den önbelleğe al (açılış, sekme geçişi, dosya açma)
async function ensureTextures(proj = P) {
  for (const id of texRefIds(proj)) {
    if (TEX.has(id)) continue;
    try { const r = await dbGet('textures', id); if (r && r.data) cacheTex(id, r.data); } catch (e) { }
  }
}
// ⬇ JSON: görsel verisi dosyayla birlikte gider, böylece başka bilgisayarda da açılır
function bundleTextures(proj) {
  const texData = {};
  for (const t of proj.textures || []) { const e = TEX.get(t.id); if (e) texData[t.id] = e.data; }
  // arka plan görseli dosyada src içinde gömülü gider (eski sürümler de açar); açılışta bgAbsorb yeniden dışarı alır
  if (proj.bg && proj.bg.img) { const b = bgInline(proj.bg); if (b) proj = { ...proj, bg: b }; }
  return Object.keys(texData).length ? { ...proj, texData } : proj;
}
// 📂 Aç: texData → önbellek + IndexedDB; P'ye (ve geri-al geçmişine) girmez
function absorbTextures(obj) {
  if (!obj || !obj.texData || typeof obj.texData !== 'object') return obj;
  for (const [id, data] of Object.entries(obj.texData)) {
    if (!/^[\w-]{1,32}$/.test(id) || typeof data !== 'string' || !data.startsWith('data:image/')) continue;
    cacheTex(id, data); dbPut('textures', { id, data }).catch(() => { });
  }
  delete obj.texData; return obj;
}
function downscaleImage(src, max = TEX_MAX, mime = 'image/jpeg') {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.width, im.height)), w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h);
      res({ data: c.toDataURL(mime, 0.9), w, h });
    };
    im.onerror = () => rej(new Error(L('görsel okunamadı', 'could not read the image')));
    im.src = src;
  });
}
// "60", "60x30", "60 × 30", "60*30" → { w, h } (cm)
function parseTexSize(s) {
  const m = String(s || '').replace(/,/g, '.').match(/(\d+(?:\.\d+)?)(?:\s*[x×*\/]\s*(\d+(?:\.\d+)?))?/i);
  if (!m || !(+m[1] > 0)) return null;
  return { w: clamp(+m[1], 1, 5000), h: clamp(+(m[2] || m[1]), 1, 5000) };
}
function addTexture(name, w, h, data) {
  const id = uid(); cacheTex(id, data);
  dbPut('textures', { id, data }).catch(() => toast(L('Doku tarayıcıya kaydedilemedi', 'The texture could not be stored in the browser')));
  P.textures = P.textures || []; P.textures.push({ id, name: String(name).slice(0, 60), w, h });
  // mobilya stüdyosundan açıldıysa seçili parçalara, yoksa seçili oda / döşemeye uygulanır
  if (ui.txStudio && ui.pb) { if (pbSetLook(ui.txStudio, { mat: 'tex:' + id })) fsPush(); }
  else if (ui.txWall) for (const { kind, o } of selObjs()) { if (kind === 'wall') o['f' + ui.txWall] = 'tex:' + id; }
  else for (const { o } of txTargets()) o.floor = 'tex:' + id;
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  toast(L(`“${name}” dokusu eklendi`, `Texture “${name}” added`));
  return id;
}
function deleteTexture(id) {
  const t = texMeta(id); if (!t) return;
  const k = 'tex:' + id; let n = 0;
  for (const f of P.floors) {
    for (const o of [...f.rooms, ...f.slabs]) { if (o.floor === k) { o.floor = 'none'; n++; } if (Array.isArray(o.comp)) for (const l of o.comp) if (l.fin === k) { delete l.fin; n++; } }
    for (const w of f.walls) { for (const fk of ['f1', 'f2']) if (w[fk] === k) { delete w[fk]; n++; } if (Array.isArray(w.comp)) for (const l of w.comp) if (l.fin === k) { delete l.fin; n++; } }
    for (const o of f.furn || []) if (Array.isArray(o.comp)) for (const l of o.comp) if (l.fin === k) { delete l.fin; n++; }
    if (f.slabFloor === k) { f.slabFloor = 'none'; n++; }
  }
  P.textures = P.textures.filter(x => x.id !== id);
  // görsel IndexedDB'de kalır: geri al künyeyi geri getirince doku da geri gelir
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  toast(L(`“${t.name}” silindi — ${n} yüzey düz renge döndü`, `“${t.name}” removed — ${n} surface(s) reset to solid colour`));
}
// 2B desenleri: patternUnits=userSpaceOnUse → bir tekrar tam w × h cm
function texPatterns() {
  let s = '';
  for (const t of (P.textures || [])) {
    const e = TEX.get(t.id); if (!e || !e.ready) continue;
    s += `<pattern id="p-tex-${t.id}" width="${t.w}" height="${t.h}" patternUnits="userSpaceOnUse"><image href="${ui.exporting ? e.data : e.url}" width="${t.w}" height="${t.h}" preserveAspectRatio="none"/></pattern>`;
  }
  return s;
}
function texturesPanelHtml() {
  const ts = P.textures || [];
  let h = `<h4 data-g="mat">${L('Özel dokular', 'Custom textures')}</h4>`;
  if (!ts.length) h += `<p class="muted" style="margin:0 0 6px">${L('Karo / parke / tuğla deseni oluştur, kendi görselini yükle ya da AI’dan iste; oda, döşeme ve kat döşemesi kaplama listesinde çıkar.', 'Create a tile / parquet / brick pattern, upload your own image or ask the AI; it shows up in the finish list of rooms, slabs and the floor slab.')}</p>`;
  for (const t of ts) {
    const e = TEX.get(t.id), thumb = e ? `<img src="${e.url}" alt="" style="width:26px;height:26px;object-fit:cover;border-radius:4px;flex:none">` : `<span style="width:26px;flex:none;text-align:center" title="${L('Görsel bu tarayıcıda yok', 'Image not in this browser')}">⚠</span>`;
    h += `<div class="row tex-row">${thumb}<input type="text" data-k="tex" data-p="name" data-tid="${t.id}" value="${esc(t.name)}">`
      + `<input type="number" data-k="tex" data-p="w" data-tid="${t.id}" value="${t.w}" min="1" title="${L('Tekrar genişliği (cm)', 'Repeat width (cm)')}">×`
      + `<input type="number" data-k="tex" data-p="h" data-tid="${t.id}" value="${t.h}" min="1" title="${L('Tekrar yüksekliği (cm)', 'Repeat height (cm)')}">`
      + `<button class="btn sm" data-act="texdel" data-tid="${t.id}" title="${L('Dokuyu sil', 'Delete texture')}">✕</button></div>`;
  }
  return h + `<div class="row"><button class="btn sm" data-act="texadd">${L('🎨 Doku oluştur / yükle…', '🎨 Create / upload texture…')}</button></div>`;
}
/* TEXGEN:BEGIN — procedural floor textures. Pure JS (no DOM, no globals), pasted VERBATIM into
   app.js and mcp/server.js; tests/texture-gen.test.js fails if the two copies differ.
   texGen(spec) → { svg, w, h, name, spec }: a seamless SVG tile whose viewBox is in cm, so one
   repeat is exactly w × h cm (that is what P.textures[].w / .h store). texGenUrl(svg) → data: URL. */
const TEXGEN_PATTERNS = {
  tile: ['Karo', 'Tiles'], brick: ['Tuğla', 'Brick'], plank: ['Parke / tahta', 'Planks'], basket: ['Hasır örgü parke', 'Basket weave'],
  hex: ['Altıgen karo', 'Hex tiles'], checker: ['Dama', 'Checkerboard'], terrazzo: ['Terrazzo', 'Terrazzo'], stripe: ['Çizgili', 'Stripes'],
};
// w × h = one unit (tile, brick, plank) in cm; joint = grout / mortar / seam width in cm
const TEXGEN_DEF = {
  tile: { w: 60, h: 60, joint: 0.4, color: '#e7e5e4', color2: '#a8a29e' },
  brick: { w: 24, h: 7, joint: 1, color: '#b45309', color2: '#d6d3d1' },
  plank: { w: 120, h: 18, joint: 0.3, color: '#b08968', color2: '#6b4a2e' },
  basket: { w: 30, h: 10, joint: 0.3, color: '#c8a27a', color2: '#6b4a2e' },
  hex: { w: 20, h: 20, joint: 0.4, color: '#f5f5f4', color2: '#78716c' },
  checker: { w: 40, h: 40, joint: 0, color: '#f5f5f4', color2: '#292524' },
  terrazzo: { w: 60, h: 60, joint: 0, color: '#e7e5e4', color2: '#57534e' },
  stripe: { w: 100, h: 10, joint: 0, color: '#e2e8f0', color2: '#94a3b8' },
};
const texgenHex = (c, d) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase()
  : typeof c === 'string' && /^#[0-9a-f]{3}$/i.test(c) ? ('#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]).toLowerCase() : d;
function texgenMix(a, b, t) {
  const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const texgenShade = (c, k) => k >= 0 ? texgenMix(c, '#ffffff', Math.min(1, k)) : texgenMix(c, '#000000', Math.min(1, -k));
function texgenRng(seed) { // mulberry32: same seed → same texture in the app and in the MCP server
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function texGenClean(spec) {
  const s = spec && typeof spec === 'object' ? spec : {};
  const pattern = TEXGEN_PATTERNS[s.pattern] ? s.pattern : 'tile', d = TEXGEN_DEF[pattern];
  const num = (v, def, lo, hi) => { const n = +v; return Number.isFinite(n) && v !== '' && v != null ? Math.min(hi, Math.max(lo, n)) : def; };
  const w = num(s.w, d.w, 1, 500), h = num(s.h, d.h, 1, 500);
  return {
    pattern, w, h,
    joint: num(s.joint, d.joint, 0, Math.min(w, h) / 3),
    color: texgenHex(s.color, d.color), color2: texgenHex(s.color2, d.color2),
    vary: num(s.vary, 0.12, 0, 0.6),
    seed: Math.round(num(s.seed, 1, 0, 999999)),
    name: typeof s.name === 'string' ? s.name.trim().slice(0, 60) : '',
  };
}
function texGen(spec) {
  const s = texGenClean(spec), { pattern, w, h, joint: j, color, color2, vary } = s, rnd = texgenRng(s.seed + 7);
  const f = v => +v.toFixed(3), vc = () => texgenShade(color, (rnd() * 2 - 1) * vary);
  let W, H, out = '';
  const rect = (x, y, rw, rh, fill, op) => { if (rw > 0 && rh > 0) out += `<rect x="${f(x)}" y="${f(y)}" width="${f(rw)}" height="${f(rh)}" fill="${fill}"${op ? ` opacity="${op}"` : ''}/>`; };
  // a unit that crosses the right / bottom edge is drawn again one period earlier, so the tile is seamless
  const wrapRect = (x, y, rw, rh, fill, op) => {
    for (const dx of x + rw > W + 1e-6 ? [0, -W] : [0]) for (const dy of y + rh > H + 1e-6 ? [0, -H] : [0]) rect(x + dx, y + dy, rw, rh, fill, op);
  };
  const unit = (x, y, uw, uh, fill) => wrapRect(x + j / 2, y + j / 2, uw - j, uh - j, fill);
  const grain = (x, y, uw, uh, fill, along) => { // a few thin darker lines along the board
    const n = 2 + Math.floor(rnd() * 2), gc = texgenShade(fill, -0.14);
    for (let i = 0; i < n; i++) {
      const t = 0.2 + rnd() * 0.6, len = 0.35 + rnd() * 0.55, st = rnd() * (1 - len);
      if (along === 'x') wrapRect(x + j / 2 + (uw - j) * st, y + j / 2 + (uh - j) * t, (uw - j) * len, Math.max(0.08, (uh - j) * 0.02), gc, 0.55);
      else wrapRect(x + j / 2 + (uw - j) * t, y + j / 2 + (uh - j) * st, Math.max(0.08, (uw - j) * 0.02), (uh - j) * len, gc, 0.55);
    }
  };
  if (pattern === 'tile' || pattern === 'checker') {
    W = 4 * w; H = 4 * h; rect(0, 0, W, H, j > 0 ? color2 : color);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const base = pattern === 'checker' && (r + c) % 2 ? color2 : color;
      const fill = pattern === 'checker' ? texgenShade(base, (rnd() * 2 - 1) * vary * 0.5) : vc();
      if (j > 0) unit(c * w, r * h, w, h, fill); else rect(c * w, r * h, w, h, fill);
    }
  } else if (pattern === 'brick' || pattern === 'plank') {
    const cols = pattern === 'brick' ? 4 : 2, offs = pattern === 'brick' ? [0, 0.5, 0, 0.5] : [0, 0.5, 0.25, 0.75];
    W = cols * w; H = 4 * h; rect(0, 0, W, H, color2);
    for (let r = 0; r < 4; r++) for (let c = 0; c < cols; c++) {
      const x = c * w + offs[r] * w, fill = vc();
      unit(x, r * h, w, h, fill);
      if (pattern === 'plank') grain(x, r * h, w, h, fill, 'x');
    }
  } else if (pattern === 'basket') {
    const n = Math.max(2, Math.round(w / h)), B = n * h; W = H = 2 * B; rect(0, 0, W, H, color2);
    for (let bi = 0; bi < 2; bi++) for (let bj = 0; bj < 2; bj++) for (let k = 0; k < n; k++) {
      const fill = vc(), bx = bi * B, by = bj * B;
      if ((bi + bj) % 2 === 0) { unit(bx, by + k * h, B, h, fill); grain(bx, by + k * h, B, h, fill, 'x'); }
      else { unit(bx + k * h, by, h, B, fill); grain(bx + k * h, by, h, B, fill, 'y'); }
    }
  } else if (pattern === 'hex') {
    // pointy-top hexagons, w = across the flats; period w × √3·w
    const sd = w / Math.sqrt(3), r0 = Math.max(0.01, sd - j / Math.sqrt(3)); W = w; H = 3 * sd; rect(0, 0, W, H, j > 0 ? color2 : color);
    for (const [cx, cy] of [[0, 0], [W, 0], [0, H], [W, H], [W / 2, 1.5 * sd]]) {
      const pts = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; pts.push(f(cx + r0 * Math.cos(a)) + ',' + f(cy + r0 * Math.sin(a))); }
      out += `<polygon points="${pts.join(' ')}" fill="${vc()}"/>`;
    }
  } else if (pattern === 'terrazzo') {
    W = w; H = h; rect(0, 0, W, H, color);
    const cols = [color2, texgenMix(color2, color, 0.5), texgenShade(color, -0.25), texgenShade(color, 0.6)];
    const n = Math.min(500, Math.round(W * H / 30));
    for (let i = 0; i < n; i++) {
      const cx = rnd() * W, cy = rnd() * H, r = 0.4 + rnd() * rnd() * 2.2, k = 3 + Math.floor(rnd() * 3), a0 = rnd() * 6.283, fill = cols[Math.floor(rnd() * cols.length)];
      const ring = []; for (let q = 0; q < k; q++) { const a = a0 + q * 6.283 / k + (rnd() - 0.5) * 0.8, rr = r * (0.6 + rnd() * 0.4); ring.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
      for (const dx of cx + r > W ? [0, -W] : [0]) for (const dy of cy + r > H ? [0, -H] : [0])
        out += `<polygon points="${ring.map(p => f(cx + dx + p[0]) + ',' + f(cy + dy + p[1])).join(' ')}" fill="${fill}"/>`;
    }
  } else { // stripe: bands of height h, alternating colour / colour 2
    W = w; H = 4 * h;
    for (let r = 0; r < 4; r++) rect(0, r * h, W, h, texgenShade(r % 2 ? color2 : color, (rnd() * 2 - 1) * vary * 0.4));
  }
  const k = Math.min(16, 1024 / Math.max(W, H)), px = Math.max(1, Math.round(W * k)), py = Math.max(1, Math.round(H * k));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${py}" viewBox="0 0 ${f(W)} ${f(H)}" preserveAspectRatio="none">${out}</svg>`;
  const nm = s.name || (TEXGEN_PATTERNS[pattern][1] + ' ' + (pattern === 'hex' ? f(w) : f(w) + '×' + f(h)));
  return { svg, w: f(W), h: f(H), name: nm, spec: s };
}
const texGenUrl = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
/* TEXGEN:END */
/* ---------- Kapı malzemesi ve rengi (issue #41) ----------
   op.mat: 'wood' | 'glass' | 'paneled' | 'metal'. Alan yoksa sürgülü kapı cam, diğer kapılar ahşap kalır,
   böylece eski projeler aynı görünür. op.color = kanat rengi (tam camda yok), op.frameCol = kasa / pervaz
   rengi (her açıklıkta), op.glass = 'clear' | 'frosted' (tam cam ve cam bölmelide). */
const DOOR_MATS = { wood: ['Ahşap / lake', 'Wood / lacquer'], glass: ['Tam cam', 'Full glass'], paneled: ['Cam bölmeli (Fransız)', 'Glass-paneled (French)'], metal: ['Metal / çelik', 'Metal / steel'] };
const GLASS_KINDS = { clear: ['Şeffaf', 'Clear'], frosted: ['Buzlu', 'Frosted'] };
const DOOR_LEAF = { wood: '#b08968', paneled: '#f5f5f4', metal: '#334155', glass: '#cbd5e1' };
const isDoorOp = o => o.type === 'door' || o.type === 'double' || o.type === 'slide';
const doorMat = o => DOOR_MATS[o.mat] ? o.mat : (o.type === 'slide' ? 'glass' : 'wood');
const doorLeafCol = o => o.color || DOOR_LEAF[doorMat(o)];
const doorGlass = o => o.glass === 'frosted' ? { c: 0xe6eef4, op: 0.72 } : { c: 0x9fd3ee, op: 0.38 };
/* Bir kapı kanadı (3B): merkez (cx, y0 + H/2, cz), genişlik lw; sgn = kolun olduğu yan (+1 sağ / −1 sol).
   flush: sürgülü panellerde çıkıntılı kol yok. Parça sayısı kanat başına ≤ 12 (kabartma tablalar, iki yüzde kol + rozet, menteşeler). */
function doorLeaf3D(par, o, lw, H, cx, y0, cz, sgn, C, flush = false) {
  const { box, cyl, det } = C, m = doorMat(o), col = doorLeafCol(o), gl = doorGlass(o), lh = H * 0.97;
  // alt parça yüzeyleri (#93): ahşap kanat / kayıtlar renkle boyanan ahşap damarı, cam, fırçalanmış metal; kol, rozet ve menteşeler krom / saten
  const steel = sf('chrome', '#c7cdd4'), satin = sf('metal', '#9aa6b2'), wd = c => sf('wood', c), GL = sf('glass', gl.c);
  const hx = cx + sgn * (lw / 2 - 9), hy = y0 + H * 0.47;
  // kapı kolu: iki yüzde rozet plakası + kanadın ortasına doğru uzanan yatay kol
  const lever = c => {
    if (!det || flush) return;
    for (const zs of [-1, 1]) {
      box(par, 4.5, 16, 0.8, c, hx, hy - 3, cz + zs * 2.4, 0, 0, false);
      const hd = cyl(par, 1.1, 11, c, hx - sgn * 4.5, hy, cz + zs * 4.4, 12); hd.rotation.z = Math.PI / 2;
    }
  };
  // menteşeler: kanadın menteşe kenarında üç saten blok (sürgü panellerde yok)
  const hinges = () => { if (!det || flush) return; const x = cx - sgn * (lw / 2 - 0.6); for (const y of [18, H * 0.5, H - 22]) box(par, 1.4, 10, 4.8, satin, x, y0 + y, cz, 0, 0, false); };
  if (m === 'glass') {
    box(par, lw, lh, 1.2, GL, cx, y0 + H / 2, cz, 0, gl.op, false);
    if (!det) return;
    // üst/alt pivot menteşe blokları + iki yüzde dikey paslanmaz boru kulp
    const px = cx - sgn * (lw / 2 - 6);
    box(par, 10, 5, 3, steel, px, y0 + 4, cz, 0, 0, false); box(par, 10, 5, 3, steel, px, y0 + lh - 3, cz, 0, 0, false);
    if (!flush) for (const zs of [-1, 1]) {
      cyl(par, 1.2, H * 0.45, steel, hx, y0 + H * 0.5, cz + zs * 4.6, 10);
      for (const dy of [-0.2, 0.2]) box(par, 1.4, 1.4, 3.6, steel, hx, y0 + H * (0.5 + dy), cz + zs * 2.6, 0, 0, false);
    }
  } else if (m === 'paneled') {
    // çerçeve (dikmeler + kayıtlar) kanat renginde, ortada cam; orta kayıt + (detayda) dikey kayıt camı 2 × 2 bölmeye ayırır
    const fw = Math.min(10, lw * 0.14), T = 4, iw = lw - 2 * fw, fc = wd(col);
    box(par, fw, lh, T, fc, cx - lw / 2 + fw / 2, y0 + lh / 2, cz, 0, 0, det);
    box(par, fw, lh, T, fc, cx + lw / 2 - fw / 2, y0 + lh / 2, cz, 0, 0, det);
    box(par, iw, fw * 1.2, T, fc, cx, y0 + lh - fw * 0.6, cz, 0, 0, det);
    box(par, iw, fw * 2.2, T, fc, cx, y0 + fw * 1.1, cz, 0, 0, det);
    box(par, iw, fw * 0.8, T, fc, cx, y0 + H * 0.5, cz, 0, 0, false);
    const gy0 = y0 + fw * 2.2, gy1 = y0 + lh - fw * 1.2;
    box(par, iw, gy1 - gy0, 1.2, GL, cx, (gy0 + gy1) / 2, cz, 0, gl.op, false);
    if (det) box(par, 2.4, gy1 - gy0, 2.6, fc, cx, (gy0 + gy1) / 2, cz, 0, 0, false);
    lever(steel); hinges();
  } else if (m === 'metal') {
    box(par, lw, lh, 4.5, sf('metal', col), cx, y0 + H / 2, cz, 0, 0, det);
    if (det) for (const fy of [0.3, 0.7]) box(par, lw * 0.86, 1.2, 4.9, sf('metal', shade(col, 0.2)), cx, y0 + H * fy, cz, 0, 0, false);
    lever(steel); hinges();
  } else {
    // ahşap kanat: iki yüzde kabartma tablalar (üst uzun + alt kısa) ve çevre pervazı
    box(par, lw, lh, 4, wd(col), cx, y0 + H / 2, cz, 0, 0, det);
    if (det) {
      const pc = wd(o.color ? shade(col, 0.12) : '#c49a73'), pw = lw * 0.66;
      for (const zs of [-1, 1]) {
        box(par, pw, H * 0.42, 1.2, pc, cx, y0 + H * 0.71, cz + zs * 2.4, 0, 0, false);
        box(par, pw, H * 0.28, 1.2, pc, cx, y0 + H * 0.25, cz + zs * 2.4, 0, 0, false);
      }
    }
    lever(steel); hinges();
  }
}
function normalizeProject(P) {
  if (P && 'group' in P) { const g = cleanGroup(P.group); if (g) P.group = g; else delete P.group; }
  if (typeof P.id !== 'string' || !/^[\w-]{6,40}$/.test(P.id)) P.id = uid() + uid(); // eski projeler bir kez kimlik alır
  if (!P.floors || !P.floors.length) P.floors = [newFloor(L('Zemin Kat', 'Ground Floor'))];
  P.grid = P.grid || 10; P.gridType = P.gridType || 'square'; P.wallT = P.wallT || 20; P.wallH = P.wallH || 270;
  P.lib = Object.assign({ shapes: [] }, P.lib || {}); P.lib.shapes = P.lib.shapes || [];
  if (P.lib.models !== undefined) { const m = cleanModels(P.lib.models); if (m.length) P.lib.models = m; else delete P.lib.models; } // içe aktarılan 3B modeller (js/gltf.js)
  P.lib.presets = (Array.isArray(P.lib.presets) ? P.lib.presets : []).filter(p => p && p.id && (p.kind === 'op' || p.kind === 'furn') && +p.w > 0); // #42
  if (P.bg) { P.bg.id = 'bg'; if (P.bg.src) bgAbsorb(P.bg); } // #187: eski kayıtlardaki gömülü görsel dışarı
  P.textures = (Array.isArray(P.textures) ? P.textures : []).filter(t => t && /^[\w-]{1,32}$/.test(t.id))
    .map(t => ({ id: t.id, name: String(t.name || t.id).slice(0, 60), w: clamp(+t.w || 60, 1, 5000), h: clamp(+t.h || +t.w || 60, 1, 5000) }));
  if (!Array.isArray(P.layers) || !P.layers.length) P.layers = [defaultLayer()];
  for (const l of P.layers) if (l && 'z' in l) { const z = Math.round(Math.max(-LAYER_Z_MAX, Math.min(LAYER_Z_MAX, +l.z || 0))); if (z) l.z = z; else delete l.z; } // katman yükseltisi
  if (!P.layers.some(l => l.id === '0')) P.layers.unshift(defaultLayer());
  P.layers.forEach(l => { l.vis = l.vis !== false; l.lock = !!l.lock; l.print = l.print !== false; l.name = l.name || l.id; });
  if (!P.layers.some(l => l.id === P.activeLayer)) P.activeLayer = '0';
  if (P.layers.length > 1) { const ids = new Set(P.layers.map(l => l.id)); P.floors.forEach(f => { for (const k in KINDS) for (const o of f[k] || []) if (!ids.has(o.layer)) o.layer = '0'; }); }
  cleanLw(P); // çizgi kalınlıkları
  cleanGround(P); // 3B zemin (#147)
  cleanSite(P); // konum + plan kuzeyi (#205)
  cleanQty(P); // metraj birim fiyatları (#199)
  P.floors.forEach(f => { for (const t of f.texts || []) cleanNote(t); }); // plan yorumları (js/notes.js)
  P.floors.forEach(f => { for (const k in KINDS) f[k] = f[k] || []; for (const k in KINDS) for (const o of f[k]) if (o) { if (o.hidden) o.hidden = true; else delete o.hidden; } f.groups = f.groups || []; f.slabFloor = f.slabFloor || 'none'; if (f.slabColor === undefined) f.slabColor = null; for (const o of f.ops) if (o.open == null) o.open = 0; for (const w of f.walls) { if (!w.wt) w.wt = 'solid'; if (typeof cleanCurtain === 'function') cleanCurtain(w); cleanFence(w); cleanAcc(w); cleanBel(w); cleanWallFaces(w); if (typeof cleanComp === 'function') cleanComp(w, 'wall'); if (typeof cleanVf === 'function') cleanVf(w); cleanBulge(w); if (w.top != null) { const tp = cleanWallTop(w.top); if (tp) { w.top = tp; w.h = Math.max(...tp.flatMap(p => p.length >= 3 ? [p[1], p[2]] : [p[1]])); } else delete w.top; } }
    for (const s of f.slabs) { if (!(s.t > 0)) s.t = 20; s.floor = s.floor || 'concrete'; s.off = +s.off || 0; cleanSurfHp(s); cleanSlabStruct(s); cleanTx(s); if (typeof cleanComp === 'function') cleanComp(s, 'slab'); }
    for (const r of f.rooms) { cleanSurfHp(r); cleanTx(r); if (typeof cleanComp === 'function') cleanComp(r, 'room'); }
    for (const z of f.zones || []) { cleanZone(z); cleanTx(z); } // arsa / dış zemin (#150)
    if (f.lvl != null) { const n = typeof f.lvl === 'number' || (typeof f.lvl === 'string' && f.lvl.trim()) ? +f.lvl : NaN; if (Number.isFinite(n)) f.lvl = clamp(Math.round(n), -FLOOR_LVL_MAX, FLOOR_LVL_MAX); else delete f.lvl; } // kat kotu
    for (const v of f.voids) { if (!VOID_TYPES[v.type]) v.type = 'stair'; if (v.type === 'roof') delete v.dep; if (v.dep != null) { const d = clamp(Math.round(+v.dep || 0), 0, VOID_DEP_MAX); if (d) v.dep = d; else delete v.dep; } if (v.type === 'roof') delete v.gc; else if (v.gc != null) { const g = clamp(Math.round(+v.gc || 0), 0, VOID_DEP_MAX); if (g) v.gc = g; else delete v.gc; } } // çukur derinliği
    for (const o of f.furn) { cleanParts(o); cleanRoof(o); if (o.k === 'roof' && typeof cleanComp === 'function') cleanComp(o, 'roof'); cleanLight(o); if (typeof cleanColStyle === 'function') cleanColStyle(o); if (typeof cleanBeam === 'function') cleanBeam(o); if (typeof cleanProf === 'function') cleanProf(o); if (typeof o.fr !== 'string') delete o.fr; if (o.mount !== undefined && o.mount !== 'ceil') delete o.mount; } }); // parçalı mobilya: alanı olmayan eski öğelere dokunulmaz
  return P;
}
/* ---------- AI JSON plan doğrulaması (kuru çalıştırma; saf işlev, DOM'a ve globallere dokunmaz) ---------- */
function extractPlanJson(text) {
  if (typeof text !== 'string') return '';
  let s = text.trim();
  const fences = [...s.matchAll(/(?:^|\n)[ \t]*```(?:json)?[ \t]*\r?\n([\s\S]*?)```/gi)];
  const cand = fences.filter(m => m[1].includes('{'));
  const hit = cand.length
    ? cand.reduce((best, m) => (m[1].length > best[1].length || (m[1].length === best[1].length && /```json/i.test(m[0]) && !/```json/i.test(best[0])) ? m : best))
    : null;
  if (hit) s = hit[1];
  else s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  return a >= 0 && b >= a ? s.slice(a, b + 1) : '';
}
function jsonSyntaxLoc(src, err) {
  const msg = String((err && err.message) || err || '');
  const lm = /\bline\s+(\d+)\s+column\s+(\d+)/i.exec(msg);
  if (lm) return { line: +lm[1], col: +lm[2], msg };
  const pm = /\bposition\s+(\d+)/i.exec(msg);
  if (pm) {
    const pos = Math.min(+pm[1], src.length), lines = src.slice(0, pos).split('\n');
    return { line: lines.length, col: lines[lines.length - 1].length + 1, msg };
  }
  return { line: 0, col: 0, msg };
}
function checkPlanJson(text) {
  const errors = [], warnings = [];
  const err = (path, msg) => errors.push({ path, msg });
  const warn = (path, msg) => warnings.push({ path, msg });
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const COORD_WARN = 100000, COORD_ERR = 1000000, NEAR_CM = 2;
  const OP_TYPES = new Set(['door', 'double', 'slide', 'arch', 'window']);

  if (typeof text !== 'string' || !text.trim()) {
    err('', L('Yapıştırılan metin boş.', 'Pasted text is empty.'));
    return { plan: null, errors, warnings };
  }
  const rawJson = extractPlanJson(text);
  if (!rawJson) {
    err('', L('Metinde bir JSON nesnesi ({…}) bulunamadı.', 'No JSON object ({…}) found in the pasted text.'));
    return { plan: null, errors, warnings };
  }
  let raw;
  try { raw = JSON.parse(rawJson); } catch (e) {
    const loc = jsonSyntaxLoc(rawJson, e);
    err('', loc.line
      ? L(`JSON sözdizimi hatası (satır ${loc.line}, sütun ${loc.col}): ${loc.msg}`, `JSON syntax error (line ${loc.line}, column ${loc.col}): ${loc.msg}`)
      : L(`JSON sözdizimi hatası: ${loc.msg}`, `JSON syntax error: ${loc.msg}`));
    return { plan: null, errors, warnings };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    err('', L('Kök JSON değeri bir nesne olmalıdır.', 'Root JSON value must be an object.'));
    return { plan: null, errors, warnings };
  }

  let plan;
  if (Array.isArray(raw.floors)) {
    plan = raw;
    if (!plan.floors.length) err('floors', L('En az bir kat gereklidir.', 'At least one floor is required.'));
  } else if (Array.isArray(raw.walls)) {
    plan = {
      v: 2,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : L('Yapay Zekâ Planı', 'AI Plan'),
      wallT: isNum(raw.wallT) && raw.wallT > 0 ? raw.wallT : 20,
      wallH: isNum(raw.wallH) && raw.wallH > 0 ? raw.wallH : 270,
      floors: [raw],
    };
  } else {
    err('', L('JSON nesnesi "floors" veya "walls" dizisi içermelidir.', 'JSON object must contain a "floors" or "walls" array.'));
    return { plan: null, errors, warnings };
  }

  if (plan.wallT !== undefined && (!isNum(plan.wallT) || !(plan.wallT > 0))) err('wallT', L('Varsayılan duvar kalınlığı (wallT) sıfırdan büyük bir sayı olmalıdır.', 'Default wall thickness (wallT) must be a positive number.'));
  if (plan.wallH !== undefined && (!isNum(plan.wallH) || !(plan.wallH > 0))) err('wallH', L('Varsayılan duvar yüksekliği (wallH) sıfırdan büyük bir sayı olmalıdır.', 'Default wall height (wallH) must be a positive number.'));

  const seenIds = new Set();
  const checkId = (o, path) => {
    if (o.id == null) return;
    if (typeof o.id !== 'string' || !o.id.trim()) { err(path + '.id', L('Kimlik (id) boş olmayan bir metin olmalıdır.', 'Id must be a non-empty string.')); return; }
    if (seenIds.has(o.id)) err(path + '.id', L(`Yinelenen kimlik "${o.id}".`, `Duplicate id "${o.id}".`));
    else seenIds.add(o.id);
  };
  const checkCoord = (v, path) => {
    if (!isNum(v)) { err(path, L('Koordinat sonlu bir sayı olmalıdır.', 'Coordinate must be a finite number.')); return false; }
    if (Math.abs(v) > COORD_ERR) { err(path, L(`Koordinat (${v}) ±${COORD_ERR} cm sınırını aşıyor.`, `Coordinate (${v}) exceeds ±${COORD_ERR} cm.`)); return false; }
    if (Math.abs(v) > COORD_WARN) warn(path, L(`Koordinat (${v}) ±${COORD_WARN} cm sınırının dışında.`, `Coordinate (${v}) is beyond ±${COORD_WARN} cm.`));
    return true;
  };
  const checkPt = (pt, path) => {
    if (!pt || typeof pt !== 'object' || Array.isArray(pt)) { err(path, L('Nokta {x, y} nesnesi olmalıdır.', 'Point must be an {x, y} object.')); return false; }
    const okX = checkCoord(pt.x, path + '.x'), okY = checkCoord(pt.y, path + '.y');
    return okX && okY;
  };

  plan.floors.forEach((f, fi) => {
    const fp = `floors[${fi}]`;
    if (!f || typeof f !== 'object' || Array.isArray(f)) { err(fp, L('Kat bir nesne olmalıdır.', 'Floor must be an object.')); return; }
    checkId(f, fp);

    const wallMap = new Map();
    const wallEnds = [];
    if (f.walls != null && !Array.isArray(f.walls)) {
      err(`${fp}.walls`, L('"walls" bir dizi olmalıdır.', '"walls" must be an array.'));
    } else if (Array.isArray(f.walls)) {
      f.walls.forEach((w, wi) => {
        const wp = `${fp}.walls[${wi}]`;
        if (!w || typeof w !== 'object' || Array.isArray(w)) { err(wp, L('Duvar bir nesne olmalıdır.', 'Wall must be an object.')); return; }
        checkId(w, wp);
        const okA = checkPt(w.a, `${wp}.a`), okB = checkPt(w.b, `${wp}.b`);
        if (!isNum(w.t) || !(w.t > 0)) err(`${wp}.t`, L('Duvar kalınlığı (t) sıfırdan büyük bir sayı olmalıdır.', 'Wall thickness (t) must be a positive number.'));
        else if (w.t > 1000) err(`${wp}.t`, L(`Duvar kalınlığı (${w.t}) 1000 cm sınırını aşıyor.`, `Wall thickness (${w.t}) exceeds 1000 cm.`));
        if (!isNum(w.h) || !(w.h > 0)) err(`${wp}.h`, L('Duvar yüksekliği (h) sıfırdan büyük bir sayı olmalıdır.', 'Wall height (h) must be a positive number.'));
        else if (w.h > 10000) err(`${wp}.h`, L(`Duvar yüksekliği (${w.h}) 10000 cm sınırını aşıyor.`, `Wall height (${w.h}) exceeds 10000 cm.`));
        if (okA && okB) {
          const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
          if (len < 1e-6) err(wp, L('Duvar uzunluğu sıfır olamaz.', 'Wall has zero length.'));
          else wallEnds.push({ wi, a: w.a, b: w.b });
          if (typeof w.id === 'string' && w.id.trim() && !wallMap.has(w.id)) wallMap.set(w.id, { w, len });
        }
      });
    }

    // Birbirine neredeyse değen ama tam birleşmeyen duvar uçları (< 2 cm; uzamsal karma)
    const endBuckets = new Map();
    for (const w2 of wallEnds) {
      for (const e2 of ['a', 'b']) {
        const p2 = w2[e2], cx = Math.floor(p2.x / NEAR_CM), cy = Math.floor(p2.y / NEAR_CM);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const list = endBuckets.get((cx + dx) + ',' + (cy + dy));
            if (!list) continue;
            for (const hit of list) {
              const d = Math.hypot(hit.pt.x - p2.x, hit.pt.y - p2.y);
              if (d > 1e-6 && d < NEAR_CM) {
                warn(`${fp}.walls[${w2.wi}].${e2}`, L(
                  `Duvar ucu walls[${hit.wi}].${hit.end} noktasıyla tam birleşmiyor (${d.toFixed(2)} cm fark).`,
                  `Wall endpoint nearly meets walls[${hit.wi}].${hit.end} (${d.toFixed(2)} cm gap).`
                ));
              }
            }
          }
        }
      }
      for (const e2 of ['a', 'b']) {
        const pt = w2[e2], key = Math.floor(pt.x / NEAR_CM) + ',' + Math.floor(pt.y / NEAR_CM);
        let list = endBuckets.get(key);
        if (!list) { list = []; endBuckets.set(key, list); }
        list.push({ wi: w2.wi, end: e2, pt });
      }
    }

    if (f.ops != null && !Array.isArray(f.ops)) {
      err(`${fp}.ops`, L('"ops" bir dizi olmalıdır.', '"ops" must be an array.'));
    } else if (Array.isArray(f.ops)) {
      f.ops.forEach((op, oi) => {
        const opPath = `${fp}.ops[${oi}]`;
        if (!op || typeof op !== 'object' || Array.isArray(op)) { err(opPath, L('Açıklık bir nesne olmalıdır.', 'Opening must be an object.')); return; }
        checkId(op, opPath);
        if (typeof op.type !== 'string' || !OP_TYPES.has(op.type)) {
          err(`${opPath}.type`, L(`Bilinmeyen açıklık türü "${op.type ?? ''}" (door|double|slide|arch|window olmalı).`, `Unknown opening type "${op.type ?? ''}" (expected door|double|slide|arch|window).`));
        }
        if (!isNum(op.w) || !(op.w > 0)) err(`${opPath}.w`, L('Açıklık genişliği (w) sıfırdan büyük bir sayı olmalıdır.', 'Opening width (w) must be a positive number.'));
        if (op.h !== undefined && (!isNum(op.h) || !(op.h > 0))) err(`${opPath}.h`, L('Açıklık yüksekliği (h) sıfırdan büyük bir sayı olmalıdır.', 'Opening height (h) must be a positive number.'));
        if (op.sill !== undefined && (!isNum(op.sill) || op.sill < 0)) err(`${opPath}.sill`, L('Parapet yüksekliği (sill) negatif olmayan bir sayı olmalıdır.', 'Sill height (sill) must be a non-negative number.'));
        const okD = isNum(op.d);
        if (!okD) err(`${opPath}.d`, L('Açıklık konumu (d) sonlu bir sayı olmalıdır.', 'Opening offset (d) must be a finite number.'));
        const host = typeof op.wall === 'string' ? wallMap.get(op.wall) : null;
        if (!host) {
          err(`${opPath}.wall`, L(`Açıklık aynı kattaki bir duvar kimliğine ("${op.wall ?? ''}") bağlanmalıdır.`, `Opening references unknown wall id "${op.wall ?? ''}" on this floor.`));
        } else {
          if (okD && (op.d < 0 || op.d > host.len)) {
            err(`${opPath}.d`, L(`Açıklık konumu d (${op.d}) duvar uzunluğu (0..${Math.round(host.len * 10) / 10} cm) dışında.`, `Opening offset d (${op.d}) is outside wall length (0..${Math.round(host.len * 10) / 10} cm).`));
          }
          if (isNum(op.w) && op.w > host.len) {
            warn(`${opPath}.w`, L(`Açıklık genişliği (${op.w} cm) duvar uzunluğundan (${Math.round(host.len * 10) / 10} cm) büyük.`, `Opening width (${op.w} cm) is wider than its wall (${Math.round(host.len * 10) / 10} cm).`));
          }
        }
      });
    }

    if (f.rooms != null && !Array.isArray(f.rooms)) {
      err(`${fp}.rooms`, L('"rooms" bir dizi olmalıdır.', '"rooms" must be an array.'));
    } else if (Array.isArray(f.rooms)) {
      f.rooms.forEach((r, ri) => {
        const rp = `${fp}.rooms[${ri}]`;
        if (!r || typeof r !== 'object' || Array.isArray(r)) { err(rp, L('Oda bir nesne olmalıdır.', 'Room must be an object.')); return; }
        checkId(r, rp);
        if (!Array.isArray(r.pts) || r.pts.length < 3) {
          err(`${rp}.pts`, L('Oda en az 3 köşe noktası (pts) içermelidir.', 'Room must have at least 3 points (pts).'));
        } else {
          r.pts.forEach((pt, pi) => checkPt(pt, `${rp}.pts[${pi}]`));
        }
      });
    }

    if (f.furn != null && !Array.isArray(f.furn)) {
      err(`${fp}.furn`, L('"furn" bir dizi olmalıdır.', '"furn" must be an array.'));
    } else if (Array.isArray(f.furn)) {
      f.furn.forEach((o, ki) => {
        const fup = `${fp}.furn[${ki}]`;
        if (!o || typeof o !== 'object' || Array.isArray(o)) { err(fup, L('Mobilya bir nesne olmalıdır.', 'Furniture item must be an object.')); return; }
        checkId(o, fup);
        checkCoord(o.x, `${fup}.x`);
        checkCoord(o.y, `${fup}.y`);
        if (o.rot !== undefined && !isNum(o.rot)) err(`${fup}.rot`, L('Döndürme açısı (rot) sonlu bir sayı olmalıdır.', 'Rotation (rot) must be a finite number.'));
        if (o.w !== undefined) {
          if (!isNum(o.w) || !(o.w > 0)) err(`${fup}.w`, L('Genişlik (w) sıfırdan büyük bir sayı olmalıdır.', 'Width (w) must be a positive number.'));
          else if (o.w > 10000) err(`${fup}.w`, L(`Genişlik (${o.w}) 10000 cm sınırını aşıyor.`, `Width (${o.w}) exceeds 10000 cm.`));
        }
        if (o.d !== undefined) {
          if (!isNum(o.d) || !(o.d > 0)) err(`${fup}.d`, L('Derinlik (d) sıfırdan büyük bir sayı olmalıdır.', 'Depth (d) must be a positive number.'));
          else if (o.d > 10000) err(`${fup}.d`, L(`Derinlik (${o.d}) 10000 cm sınırını aşıyor.`, `Depth (${o.d}) exceeds 10000 cm.`));
        }
        if (o.h !== undefined) {
          if (!isNum(o.h) || !(o.h > 0)) err(`${fup}.h`, L('Yükseklik (h) sıfırdan büyük bir sayı olmalıdır.', 'Height (h) must be a positive number.'));
          else if (o.h > 10000) err(`${fup}.h`, L(`Yükseklik (${o.h}) 10000 cm sınırını aşıyor.`, `Height (${o.h}) exceeds 10000 cm.`));
        }
        if (typeof o.type !== 'string' || !o.type || !(typeof BYID === 'object' && BYID && Object.prototype.hasOwnProperty.call(BYID, o.type))) {
          warn(`${fup}.type`, L(`Bilinmeyen mobilya türü "${o.type ?? ''}" — genel kutu olarak yerleştirilecek.`, `Unknown furniture type "${o.type ?? ''}" — will become a generic box.`));
        }
      });
    }
  });

  return { plan, errors, warnings };
}
function loadProject(obj, msg) {
  if (typeof collab !== 'undefined' && !collab.applying && collab.room) collabLeave(true);
  P = normalizeProject(absorbTextures(obj));
  ensureTextures(P);
  fi = 0; sel = []; ui.draw = null; ui.dimStart = null; ui.polyPts = null; placing = null;
  hist = [JSON.stringify(P)]; hi = 0;
  $('#pname').value = P.name; syncGridUI();
  setTool('select'); fit(); syncTab(); refresh(); updateUndo(); autosave(); buildLib(); wallSigReset(); // #201
  if (msg) toast(msg);
}
/* ---------- Proje sekmeleri (issue #17) ----------
   Açık projeler sekmelerde durur; her sekme kendi P / geri-al geçmişi / kat / görünüm
   / seçimini taşır. Etkin sekmenin durumu her zamanki gibi global değişkenlerdedir;
   geçişte stashTab() globalleri sekmeye yazar, sekmeden geri yükler. Pano (ui.clip)
   globaldir, bu yüzden projeler arası kopyala-yapıştır kendiliğinden çalışır. */
let tabs = [], tabIdx = 0;
/* Proje grupları: P.group (isteğe bağlı, ≤ 40 karakter; yok = grupsuz, eski projeler aynı kalır). Sekme çubuğunda aynı gruptaki
   sekmeler renkli bir çipin ardında toplanır (çip tıklanınca katlanır; katlı gruplar fp_tabgrp_off'ta, yalnız görünüm),
   Projelerim'de her grup ayrı bölümdür. Renk adın özetinden gelir, her yerde aynıdır. */
const GROUP_MAX = 40;
function cleanGroup(v) { return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : ''; } // = GROUP_MAX; işlev: normalizeProject dosyada önce gelir
const projGroup = p => cleanGroup(p && p.group);
function groupColor(name) { let h = 0; for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.codePointAt(0)) % 360; return `hsl(${h} 62% 55%)`; }
const lsArr = k => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
const lsPut = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
// bilinen grup adları: açık sekmeler + daha önce kullanılanlar (öneri listesi için)
function knownGroups() {
  const s = new Set(lsArr('fp_groups').map(cleanGroup).filter(Boolean));
  tabs.forEach((t, i) => { const g = projGroup(i === tabIdx ? P : t.P); if (g) s.add(g); });
  if (projGroup(P)) s.add(projGroup(P));
  return [...s].sort((a, b) => a.localeCompare(b));
}
function rememberGroup(g) { if (!g) return; const a = lsArr('fp_groups').filter(x => x !== g); a.unshift(g); lsPut('fp_groups', a.slice(0, 30)); }
// etkin projenin grubunu değiştirir (geri alınabilir, kaydedilir, eşitlenir)
function setProjGroup(v) {
  const g = cleanGroup(v); if (g === projGroup(P)) return;
  if (g) { P.group = g; rememberGroup(g); } else delete P.group;
  commit(); renderTabs(); if (!sel.length) renderProps();
}
async function groupPrompt() {
  const v = await askText(L('Proje grubu', 'Project group'), projGroup(P), { msg: L(`“${P.name}” hangi grupta olsun? (ör. Ahsen’in projeleri) — boş bırakın: grupsuz`, `Which group should “${P.name}” be in? (e.g. Ahsen’s projects) — leave empty for no group`), list: knownGroups() });
  if (v != null) setProjGroup(v);
}
const tabGrpOff = () => new Set(lsArr('fp_tabgrp_off'));
function toggleTabGroup(g) { const s = tabGrpOff(); if (s.has(g)) s.delete(g); else s.add(g); lsPut('fp_tabgrp_off', [...s]); renderTabs(); }
const tabSnapshot = () => ({ P, hist, hi, fi, view: { ...view }, sel: sel.slice() });
function syncTab() {
  if (!tabs[tabIdx]) tabs[tabIdx] = { id: uid() };
  Object.assign(tabs[tabIdx], tabSnapshot());
  renderTabs();
}
function isPristine(p) {
  return !p || (!p.bg && (p.floors || []).every(f => ['walls', 'furn', 'rooms', 'dims', 'texts', 'sketches', 'drafts'].every(k => !(f[k] || []).length)));
}
// Bir proje açılmadan önce çağrılır: mevcut sekmede iş varsa yanına yeni boş sekme açar
function newTabSlot() {
  if (!P || isPristine(P)) return;
  syncTab(); tabs.splice(tabIdx + 1, 0, { id: uid() }); tabIdx++;
}
function activateTab(i) {
  const t = tabs[i]; if (!t || !t.P) return;
  tabIdx = i; P = normalizeProject(t.P); ensureTextures(P);
  hist = t.hist && t.hist.length ? t.hist : [JSON.stringify(P)]; hi = clamp(t.hi ?? hist.length - 1, 0, hist.length - 1);
  fi = clamp(t.fi || 0, 0, P.floors.length - 1);
  ui.draw = null; ui.typed = ''; ui.dimStart = null; ui.polyPts = null; ui.calib = null; ui.drag = null; ui.pen = null; placing = null;
  sel = (t.sel || []).filter(id => find(id));
  $('#pname').value = P.name; syncGridUI();
  if (t.view) Object.assign(view, t.view); else fit();
  if (tool === 'place') setTool('select');
  refresh(); updateUndo(); renderTabs(); autosave(); buildLib(); wallSigReset(); // #201
  if (ui.viewElev) archRedraw(true);
  if (ui.view3d && T3) schedBuild3D(true);
}
function switchTab(i) {
  if (i === tabIdx || !tabs[i]) return;
  if (typeof collab !== 'undefined' && !collab.applying && collab.room) collabLeave(true);
  syncTab(); activateTab(i);
}
function switchTabBusy(i) {
  if (i === tabIdx || !tabs[i]) return Promise.resolve();
  const id = tabs[i].id; // sırada beklerken sekme kapanırsa dizin kayar: kimlikle çöz
  return withBusy(L('Proje açılıyor…', 'Opening the project…'), () => {
    const j = tabs.findIndex(t => t.id === id); if (j < 0) return;
    switchTab(j);
    if (ui.view3d && T3) { clearTimeout(b3t); build3D(true); } // 3B aynı perdede kurulur (ikinci perde / boşluk olmasın)
  });
}
async function savedCopyMatches(p) {
  try { const it = await dbGet('projects', p.name); return !!it && JSON.stringify(it.project) === JSON.stringify(p); } catch (e) { return false; }
}
async function closeTab(i) {
  if (!tabs[i]) return;
  if (i === tabIdx) syncTab();
  const p = tabs[i].P;
  if (!isPristine(p) && !(await savedCopyMatches(p))
    && (await askConfirm(L(`“${p.name}” kaydedilmemiş. Sekme kapatılırsa değişiklikler kaybolur. Kapatılsın mı?`, `“${p.name}” is not saved. Closing the tab discards its changes. Close it?`), { ok: L('Kapat', 'Close'), danger: true })) !== true) return;
  if (tabs.length === 1) { tabs = []; tabIdx = 0; loadProject(newProject()); return; }
  tabs.splice(i, 1);
  if (i === tabIdx) activateTab(Math.min(i, tabs.length - 1));
  else { if (i < tabIdx) tabIdx--; renderTabs(); autosave(); }
}
// IndexedDB 'state'/'tabs': yalnızca projeler kalıcıdır (geçmiş değil); etkin proje 'auto' anahtarında
function tabsState() {
  return { active: tabIdx, tabs: tabs.length > 1 ? tabs.map((t, i) => ({ id: t.id, P: JSON.parse(JSON.stringify(i === tabIdx ? P : t.P)) })) : [] };
}
function restoreTabs(st) {
  if (!st || !Array.isArray(st.tabs) || st.tabs.length < 2) return;
  const act = clamp(st.active | 0, 0, st.tabs.length - 1), live = tabSnapshot();
  tabs = st.tabs.filter(t => t && t.P && t.P.floors).map(t => ({ id: t.id || uid(), P: normalizeProject(t.P), hist: [JSON.stringify(t.P)], hi: 0, fi: 0, view: null, sel: [] }));
  if (!tabs.length) { tabs = [{ id: uid(), ...live }]; tabIdx = 0; renderTabs(); return; }
  tabIdx = Math.min(act, tabs.length - 1);
  Object.assign(tabs[tabIdx], live);   // etkin sekmenin otoritesi 'auto' (ve AI köprüsü) kaydıdır
  renderTabs();
}
function renderTabs() {
  const el = $('#ptabs'); if (!el) return;
  const pOf = i => (i === tabIdx ? P : tabs[i].P), off = tabGrpOff(), order = [], by = new Map();
  tabs.forEach((t, i) => { const g = projGroup(pOf(i)); if (!by.has(g)) { by.set(g, []); order.push(g); } by.get(g).push(i); });
  order.sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0)); // grupsuzlar önce, gruplar ilk görüldükleri sırayla
  const tab = i => tabHtml(tabs[i], i, projGroup(pOf(i)));
  let h = '';
  for (const g of order) {
    const ids = by.get(g);
    if (!g) { h += ids.map(tab).join(''); continue; }
    const shut = off.has(g), shown = shut ? ids.filter(i => i === tabIdx) : ids;
    h += `<button class="ptab-grp" data-tabgrp="${esc(g)}" style="--gc:${groupColor(g)}" title="${esc(g)} — ${shut ? L('göstermek için tıkla', 'click to show') : L('katlamak için tıkla', 'click to fold')}">${shut ? '▸' : '▾'} ${esc(g)} <span class="ptg-n">${ids.length}</span></button>`;
    h += shown.map(tab).join('');
  }
  el.innerHTML = h + `<button class="ptab-add" data-tabnew title="${L('Yeni proje sekmesi', 'New project tab')}">＋</button>`;
}
function tabHtml(t, i, g) { // g = grubu (renk çizgisi)
    const nm = (i === tabIdx ? P && P.name : t.P && t.P.name) || L('Yeni Proje', 'New Project');
    return `<div class="ptab${i === tabIdx ? ' on' : ''}${g ? ' ingrp' : ''}" data-tab="${i}"${g ? ` style="--gc:${groupColor(g)}"` : ''} title="${esc(nm)} — ${L('çift tık: yeniden adlandır', 'double-click: rename')}"><span class="ptn">📐 ${esc(nm)}</span><button class="ptx" data-tabclose="${i}" title="${L('Projeyi kapat', 'Close project')}">×</button></div>`;
}
$('#ptabs').addEventListener('click', e => {
  const gc = e.target.closest('[data-tabgrp]'); if (gc) { toggleTabGroup(gc.dataset.tabgrp); return; }
  const c = e.target.closest('[data-tabclose]'); if (c) { e.stopPropagation(); closeTab(+c.dataset.tabclose); return; }
  if (e.target.closest('[data-tabnew]')) { templatesModal(); return; }
  const t = e.target.closest('[data-tab]'); if (t) switchTabBusy(+t.dataset.tab);
});
$('#ptabs').addEventListener('contextmenu', e => { // sağ tık: grubu değiştir
  const t = e.target.closest('[data-tab]'); if (!t) return;
  e.preventDefault(); switchTabBusy(+t.dataset.tab).then(groupPrompt);
});
$('#ptabs').addEventListener('dblclick', e => {
  const t = e.target.closest('[data-tab]'); if (!t || e.target.closest('[data-tabclose]')) return;
  switchTabBusy(+t.dataset.tab).then(() => askText(L('Proje adı', 'Project name'), P.name).then(nm => { if (nm && nm.trim()) { P.name = nm.trim(); $('#pname').value = P.name; commit(); renderTabs(); } }));
});
let toastT;
// act = { label, fn }: isteğe bağlı tek düğme (tıklanabilir bildirim daha uzun kalır)
function toast(m, act) {
  const t = $('#toast'); t.textContent = m; t.classList.toggle('act', !!act);
  if (act) { const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = act.label; b.onclick = () => { t.classList.remove('show'); act.fn(); }; t.append(' ', b); }
  t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), act ? act.ms || 6000 : 2600);
}
let busyDepth = 0, busyQ = Promise.resolve(), busyRunning = false;
// Ağır eşzamanlı işten önce #busy perdesini boyar, bitince gizler. Çağrılar sırayla çalışır (art arda iki sekme tıklaması
// tersine dönmez); çalışan bir işin içinden gelen çağrı beklemeden çalışır (kilitlenme olmasın). Arka plandaki sekmede
// requestAnimationFrame gelmez: o zaman yalnızca zamanlayıcı beklenir.
function withBusy(label, fn) {
  if (busyRunning) return Promise.resolve().then(fn);
  let el = document.getElementById('busy');
  if (!el) {
    el = document.createElement('div'); el.id = 'busy'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    const card = document.createElement('div'); card.className = 'busy-card';
    const spin = document.createElement('span'); spin.className = 'busy-spin'; spin.setAttribute('aria-hidden', 'true');
    const lbl = document.createElement('span'); lbl.className = 'busy-lbl';
    card.appendChild(spin); card.appendChild(lbl); el.appendChild(card); document.body.appendChild(el); el._lbl = lbl;
  }
  const lbl = el._lbl || (el.querySelector && el.querySelector('.busy-lbl')); el._lbl = lbl;
  if (lbl) lbl.textContent = label || '';
  busyDepth++; el.classList.add('on');
  const painted = () => new Promise(r => { const go = () => setTimeout(r, 0); if (document.hidden) go(); else requestAnimationFrame(go); });
  const p = busyQ.then(painted).then(() => { busyRunning = true; try { return fn(); } finally { busyRunning = false; } });
  busyQ = p.catch(() => {});
  const done = () => { if (--busyDepth <= 0) { busyDepth = 0; el.classList.remove('on'); } };
  return p.then(v => { done(); return v; }, e => { done(); throw e; });
}
// Tarayıcı bir kare boyayana dek bekler (gizli sekmede requestAnimationFrame gelmez: yalnız zamanlayıcı)
function afterPaint() { return new Promise(r => { const go = () => setTimeout(r, 0); if (document.hidden) go(); else requestAnimationFrame(go); }); }
// İskelet yükleme: veri ağdan / tarayıcı deposundan gelene dek gerçek içeriğin biçiminde gri yer tutucular.
// kind: 'item' (kütüphane kartı), 'card' (Projelerim kartı), 'row' (Drive listesi satırı), 'detail' (mağaza ayrıntısı).
// Kap ekran okuyucuya tek bir "Yükleniyor…" durumu olarak okunur; içindeki şekillerde metin yoktur.
function skelHtml(kind, n = 4) {
  const ln = (w, cls = '') => `<span class="skel skel-ln${cls}" style="width:${w}%"></span>`;
  const one = {
    item: () => `<div class="item skel-item"><span class="skel skel-th"></span>${ln(70)}${ln(45, ' skel-sm')}</div>`,
    card: () => `<div class="card skel-card"><span class="skel skel-th"></span>${ln(55, ' skel-b')}${ln(80, ' skel-sm')}<div class="skel-btns"><span class="skel"></span><span class="skel"></span><span class="skel"></span></div></div>`,
    row: () => `<div class="gd-row">${ln(60)}${ln(22, ' skel-sm')}</div>`,
    detail: () => `<div class="st-detail"><span class="skel st-big"></span><div>${ln(50)}${ln(70)}${ln(60)}${ln(85, ' skel-sm')}</div></div>`,
  }[kind];
  const wrap = { item: 'st-full skel-items', card: 'cards', row: 'gd-list', detail: '' }[kind];
  return `<div class="skel-wrap ${wrap}" role="status" aria-label="${L('Yükleniyor…', 'Loading…')}">${Array.from({ length: n }, one).join('')}</div>`;
}

