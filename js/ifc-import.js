'use strict';

/* IFC-IMPORT:BEGIN ---------- IFC içe aktarma (Revit / ArchiCAD / BIM dışa aktarımı) ----------
   Saf JS, bağımlılıksız; DOM'a ve global duruma dokunmaz. ifcToProject(text, opts) bir IFC-SPF
   (ISO 10303-21 / STEP, IFC2x3 ve IFC4) metnini Kat Planı projesine çevirir: katlar
   (IfcBuildingStorey), duvarlar ve perde duvarlar, duvardaki kapı / pencere açıklıkları,
   odalar (IfcSpace), döşemeler (IfcSlab, çatılar hariç), döşeme boşlukları, kolonlar (IfcColumn),
   korkuluklar (IfcRailing), özel bileşenler / mobilyalar (proxy, furnishing, sanitary, assembly → çokgen şekil),
   çatılar (IfcRoof / ROOF döşemeleri → yüzleriyle 'roof' öğesi), merdivenler (IfcStair → parametrik merdiven) ve
   rampalar (IfcRamp → parametrik rampa); renkler (yüzey stilleri) ve malzeme adlarından kaplama / kapı malzemesi.
   Elemanlar gerçek kotlarına göre kata yerleşir; birden çok katı geçen duvar / kolon her katta parça olarak çizilir.
   Plan: x = X, y = -Y (SVG'de y aşağı), her şey cm. Bu blok mcp/server.js içinde birebir durur. */
const IFC_WALLS = new Set(['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCWALLELEMENTEDCASE', 'IFCCURTAINWALL']);
const IFC_DOORS = new Set(['IFCDOOR', 'IFCDOORSTANDARDCASE']);
const IFC_WINDOWS = new Set(['IFCWINDOW', 'IFCWINDOWSTANDARDCASE']);
const IFC_OPENINGS = new Set(['IFCOPENINGELEMENT', 'IFCOPENINGSTANDARDCASE']);
const IFC_SLABS = new Set(['IFCSLAB', 'IFCSLABSTANDARDCASE', 'IFCSLABELEMENTEDCASE']);
const IFC_COLUMNS = new Set(['IFCCOLUMN', 'IFCCOLUMNSTANDARDCASE']);
const IFC_RAILINGS = new Set(['IFCRAILING']);
// malzeme adı → kaplama / kapı malzemesi (Türkçe ve İngilizce Revit adları; sözcük bazlı, ilk eşleşen kazanır)
const IFC_FINISH = [[/^(glass|glazing|cam|kp_cam)$/, 'glass'], [/^(parke|parquet|wood|timber|ahsap|ahşap|oak|mese|meşe|laminat|laminate)$/, 'wood'], [/^(marble|mermer)$/, 'marble'],
  [/^(tile|tiles|seramik|fayans|ceramic|porcelain|porselen)$/, 'tile'], [/^(carpet|hali|halı)$/, 'carpet'], [/^(grass|cim|çim|lawn)$/, 'grass'], [/^(gravel|cakil|çakıl)$/, 'gravel'],
  [/^(asphalt|asfalt)$/, 'asphalt'], [/^(decking)$/, 'deck'], [/^(stone|tas|taş|granit|granite)$/, 'stone'], [/^(water)$/, 'water'],
  [/^(concrete|beton|betonarme|gazbeton|screed|sap|şap)$/, 'concrete']];
const IFC_DOOR_MAT = [[/^(glass|glazing|cam)$/, 'glass'], [/^(metal|steel|celik|çelik|aluminium|aluminum|aluminyum|iron|demir)$/, 'metal'], [/^(wood|timber|ahsap|ahşap|oak|mese|meşe|veneer)$/, 'wood']];
const ifcWords = s => String(s || '').toLowerCase().split(/[^a-z0-9çğıöşü]+/).filter(Boolean);
const ifcPick = (table, names) => { for (const w of ifcWords(names)) for (const [rx, v] of table) if (rx.test(w)) return v; return null; }; // ilk eşleşen sözcük (üst katman) kazanır
// gri / beyaz (doygunluk yok) → duvarda boya sayılmaz: Revit'in varsayılan malzemeleri planı gri şeritlerle doldurmasın
const ifcNeutral = hex => { const n = parseInt(String(hex).slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255; return Math.max(r, g, b) - Math.min(r, g, b) < 14; };
// korkuluk stili (rs) adı / malzemesinden: cam panel, yatay çubuk / halat, dolu parapet; yoksa dikmeli
const IFC_RAIL_STYLE = [[/^(glass|glazed|glazing|cam|camli|camlı)$/, 'glass'], [/^(cable|wire|kablo|halat|horizontal|yatay|rod)$/, 'cable'], [/^(parapet|solid|dolu|concrete|beton|betonarme|masonry|duvar|brick|tugla|tuğla)$/, 'solid']];
const IFC_LEVEL_MERGE = 100; // bundan yakın seviyeler (Revit yardımcı / referans seviyeleri) tek kat olur; = FLOOR_H_MIN
const IFC_ROOF_MAX_FACES = 600; // çatı yüzü sınırı: üstü taban izinden düz çatıya düşer (proje / geri al hafif kalsın)
const IFC_COMPONENTS = new Set(['IFCBUILDINGELEMENTPROXY', 'IFCFURNISHINGELEMENT', 'IFCFURNITURE', 'IFCSYSTEMFURNITUREELEMENT', 'IFCSANITARYTERMINAL', 'IFCELEMENTASSEMBLY', 'IFCFLOWTERMINAL', 'IFCELECTRICAPPLIANCE', 'IFCAUDIOVISUALAPPLIANCE', 'IFCLIGHTFIXTURE']);
// Revit ailesi → katalog öğesi (#88). Önce bileşik adlar (tam metinde), sonra tek sözcükler: SON eşleşen sözcük kazanır
// ("Dining Table" → table, "Yatak Odası Dolabı" → dolap). sofa / bed / table boyuta göre katalog çeşidine çevrilir.
const IFC_CAT_PHRASE = [[/outdoor\s*wall\s*light|exterior\s*wall\s*light|d[ıi]ş\s*aplik/, 'wallOut'], [/ceiling\s*(light|lamp)|tavan\s*lamba|plafonyer/, 'lampCeil'], [/pendant|sark[ıi]t/, 'pendant'], [/chandelier|avize/, 'chandelier'],
  [/track\s*(light|spot)|ray\s*spot/, 'trackSpot'], [/down\s*light|recessed\s*(light|spot)|g[öo]mme\s*spot|spot\s*light/, 'downlight'], [/sconce|aplik/, 'sconce'], [/floor\s*lamp|standing\s*lamp|lambader/, 'floorLamp'],
  [/table\s*lamp|desk\s*lamp|masa\s*lambas|abajur/, 'tableLamp'], [/led\s*(strip|tape)|led\s*şerit|şerit\s*led/, 'ledStrip'], [/bollard/, 'bollard'], [/street\s*(lamp|light)|sokak\s*lambas|lamp\s*post/, 'streetLamp'],
  [/coffee\s*table|sehpa/, 'coffee'], [/bedside|night\s*stand|komodin/, 'night'], [/office\s*chair|task\s*chair|ofis\s*(sandalye|koltu)|çalışma\s*(sandalye|koltu)/, 'ochair'],
  [/dish\s*washer|bulaşık|bulasik/, 'dish'], [/washing|washer|tumble|çamaşır|camasir/, 'wm'], [/arm\s*chair|berjer/, 'armchair'], [/water\s*closet/, 'wc'],
  [/book\s*(case|shelf)|kitapl[ıi]k/, 'bookcase'], [/sink\s*vanity|vanity\s*sink|pedestal|wash\s*(hand\s*)?basin/, 'basin'], [/bath\s*tub/, 'tub'], [/bunk|ranza/, 'bunk']];
const IFC_CAT_WORD = [[/^(wc|toilet|toilets|klozet[a-z0-9çğıöşü]*|tuvalet[a-z0-9çğıöşü]*|toiletpan|wcseat|alafranga)$/, 'wc'], [/^(bidet|bide)$/, 'bidet'], [/^(bath|tub|küvet[a-z0-9çğıöşü]*|kuvet[a-z0-9çğıöşü]*|jakuzi|jacuzzi)$/, 'tub'],
  [/^(shower|duş[a-z0-9çğıöşü]*|dus|dusakabin)$/, 'shower'], [/^(basin|lavabo[a-z0-9çğıöşü]*|lavatory)$/, 'basin'], [/^(sink|evye[a-z0-9çğıöşü]*|eviye[a-z0-9çğıöşü]*)$/, 'sinkK'],
  [/^(refrigerator|fridge|freezer|fridgefreezer|buzdolab[a-z0-9çğıöşü]*)$/, 'fridge'], [/^(cooker|stove|ocak[a-z0-9çğıöşü]*|range|hob|cooktop|oven|fırın[a-z0-9çğıöşü]*|firin[a-z0-9çğıöşü]*|electriccooker)$/, 'stove'],
  [/^(tv|television|televizyon[a-z0-9çğıöşü]*|display)$/, 'tv'], [/^(crib|cot|beşik[a-z0-9çğıöşü]*|besik[a-z0-9çğıöşü]*)$/, 'crib'], [/^(bed|beds|yata[kğ][a-z0-9çğıöşü]*|karyola[a-z0-9çğıöşü]*|baza)$/, 'bed'],
  [/^(sofa|sofas|couch|kanepe[a-z0-9çğıöşü]*|koltu[kğ][a-z0-9çğıöşü]*|settee|loveseat)$/, 'sofa'], [/^(wardrobe|gardrop[a-z0-9çğıöşü]*|gardırop[a-z0-9çğıöşü]*|dola[bp][a-z0-9çğıöşü]*|closet)$/, 'wardrobe'], [/^(dresser|şifonyer[a-z0-9çğıöşü]*|sifonyer[a-z0-9çğıöşü]*)$/, 'dresser'],
  [/^(desk|desks|workstation)$/, 'desk'], [/^(table|tables|masa[a-z0-9çğıöşü]*|dining)$/, 'table'], [/^(chair|chairs|sandalye[a-z0-9çğıöşü]*|stool|tabure[a-z0-9çğıöşü]*)$/, 'chair'],
  [/^(car|cars|otomobil[a-z0-9çğıöşü]*|araba[a-z0-9çğıöşü]*|sedan)$/, 'car'], [/^(tree|trees|ağa[cç][a-z0-9çğıöşü]*|agac[a-z0-9çğıöşü]*)$/, 'tree'], [/^(plant|planter|bitki[a-z0-9çğıöşü]*|saks[ıi][a-z0-9çğıöşü]*)$/, 'plant'], [/^(fireplace|şömine[a-z0-9çğıöşü]*|somine[a-z0-9çğıöşü]*)$/, 'fireplace']];
const ifcCatKey = names => {
  const s = String(names || '').toLowerCase(); for (const [rx, v] of IFC_CAT_PHRASE) if (rx.test(s)) return v;
  let hit = null; for (const w of ifcWords(s)) for (const [rx, v] of IFC_CAT_WORD) if (rx.test(w)) { hit = v; break; }
  return hit;
};
// oda zemin kaplaması özelliği (Pset_SpaceCommon.FloorFinish, Revit "Floor Finish" / "Zemin Kaplaması")
const IFC_FLOOR_PROP = /^(floor\s*finish|floorfinish|floor\s*covering|floorcovering|finish\s*floor|zemin\s*kaplama[a-z0-9çğıöşü]*|d[öo][şs]eme\s*kaplama[a-z0-9çğıöşü]*|zemin)$/i;
// STEP metnini varlıklara böler; parametreler ilk erişimde (ifcArgs) ayrıştırılır, büyük dosyalar hızlı açılır
function ifcParse(text) {
  text = String(text || '');
  if (/^PK/.test(text)) throw new Error('ifcZIP: unzip it or export a plain .ifc file');
  if (/^\s*<\?xml/.test(text)) throw new Error('ifcXML is not supported: export a plain .ifc (STEP) file');
  if (!/ISO-10303-21/.test(text.slice(0, 2000))) throw new Error('not an IFC (STEP) file');
  const sm = /FILE_SCHEMA\s*\(\s*\(\s*'([^']*)'/i.exec(text.slice(0, 20000));
  const db = { text, ents: new Map(), byType: new Map(), schema: sm ? sm[1].toUpperCase() : '' };
  const n = text.length;
  let i = text.search(/\bDATA\s*;/); if (i < 0) throw new Error('IFC file has no DATA section');
  i = text.indexOf(';', i) + 1;
  while (i < n) {
    let c = text.charCodeAt(i);
    if (c <= 32) { i++; continue; }
    if (c === 47 && text.charCodeAt(i + 1) === 42) { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c !== 35) { // '#' değilse: ENDSEC ya da bozuk satır → sonraki ';'
      if (text.startsWith('ENDSEC', i)) break;
      const e = text.indexOf(';', i); i = e < 0 ? n : e + 1; continue;
    }
    let j = i + 1, id = 0;
    while (j < n && (c = text.charCodeAt(j)) >= 48 && c <= 57) { id = id * 10 + c - 48; j++; }
    while (j < n && text.charCodeAt(j) <= 32) j++;
    if (text[j] !== '=') { const e = text.indexOf(';', j); i = e < 0 ? n : e + 1; continue; }
    j++; while (j < n && text.charCodeAt(j) <= 32) j++;
    const t0 = j; while (j < n && /[A-Za-z0-9_]/.test(text[j])) j++;
    const type = text.slice(t0, j).toUpperCase();
    while (j < n && text[j] !== '(') j++;
    const s = j + 1; let depth = 0, k = j;
    for (; k < n; k++) {
      const ch = text[k];
      if (ch === "'") { k++; while (k < n) { if (text[k] === "'") { if (text[k + 1] === "'") k += 2; else break; } else k++; } }
      else if (ch === '(') depth++;
      else if (ch === ')') { if (--depth === 0) break; }
    }
    db.ents.set(id, { t: type, s, e: k, a: null });
    let l = db.byType.get(type); if (!l) db.byType.set(type, l = []); l.push(id);
    const e = text.indexOf(';', k); i = e < 0 ? n : e + 1;
  }
  return db;
}
function ifcStr(s) {
  return s.replace(/''/g, "'")
    .replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (m, h) => { let o = ''; for (let k = 0; k + 4 <= h.length; k += 4) o += String.fromCharCode(parseInt(h.substr(k, 4), 16)); return o; })
    .replace(/\\X\\([0-9A-F]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S\\(.)/g, (m, ch) => String.fromCharCode(ch.charCodeAt(0) + 128))
    .replace(/\\\\/g, '\\');
}
// Parametre listesi: $ / * → null, #12 → { r: 12 }, .ENUM. → { e }, 'metin' → string, (..) → dizi, TİP(v) → { tv, v }
function ifcValues(text, s, e) {
  let i = s;
  const ws = () => { while (i < e && text.charCodeAt(i) <= 32) i++; };
  const val = () => {
    ws(); const c = text[i];
    if (c === '$' || c === '*') { i++; return null; }
    if (c === '#') { i++; const m = /^\d+/.exec(text.slice(i, i + 12)); i += m ? m[0].length : 0; return { r: m ? +m[0] : 0 }; }
    if (c === "'") {
      let j = i + 1; while (j < e) { if (text[j] === "'") { if (text[j + 1] === "'") j += 2; else break; } else j++; }
      const v = ifcStr(text.slice(i + 1, j)); i = j + 1; return v;
    }
    if (c === '.') { const j = text.indexOf('.', i + 1); const v = text.slice(i + 1, j); i = j + 1; return { e: v.toUpperCase() }; }
    if (c === '(') { i++; return list(); }
    if (c === '"') { const j = text.indexOf('"', i + 1); const v = text.slice(i + 1, j); i = j + 1; return v; }
    if (/[A-Za-z]/.test(c)) {
      const t0 = i; while (i < e && /[A-Za-z0-9_]/.test(text[i])) i++;
      const tv = text.slice(t0, i).toUpperCase(); ws();
      if (text[i] === '(') { i++; const a = list(); return { tv, v: a[0] }; }
      return { tv, v: null };
    }
    const m = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(text.slice(i, i + 40));
    if (m) { i += m[0].length; return +m[0]; }
    i++; return null;
  };
  const list = () => {
    const out = []; ws();
    if (text[i] === ')') { i++; return out; }
    for (;;) { out.push(val()); ws(); if (text[i] === ',') { i++; continue; } if (text[i] === ')') i++; return out; }
  };
  const out = [];
  ws(); if (i >= e) return out;
  for (;;) { out.push(val()); ws(); if (i < e && text[i] === ',') { i++; continue; } return out; }
}
function ifcToProject(text, opts = {}) {
  const db = ifcParse(text);
  const uid = opts.uid || (() => Math.random().toString(36).slice(2, 9));
  const tr = opts.L || ((a, b) => b);
  const colors = opts.colors || ['#bfdbfe', '#fde68a', '#bbf7d0', '#fecaca', '#e9d5ff', '#fed7aa', '#a5f3fc', '#fbcfe8'];
  const T = id => { const e = db.ents.get(id); return e ? e.t : ''; };
  const A = id => { const e = db.ents.get(id); if (!e) return []; if (!e.a) e.a = ifcValues(db.text, e.s, e.e); return e.a; };
  const R = v => (v && v.r) || 0;
  const num = v => (typeof v === 'number' ? v : v && typeof v.v === 'number' ? v.v : NaN);
  const ids = set => { const out = []; for (const t of set) out.push(...(db.byType.get(t) || [])); return out; };
  const stats = { schema: db.schema, floors: 0, walls: 0, ops: 0, rooms: 0, slabs: 0, voids: 0, columns: 0, railings: 0, components: 0, roofs: 0, stairs: 0, ramps: 0, skipped: 0, matched: 0, roomsDetected: 0, rotated: 0 };
  const cat = opts.catalog || null; // katalog (id → { id, name, en, w, d, h, icon, k, color }): verilirse tanınan aileler katalog öğesi olur

  /* --- Birimler: uzunluk → cm, düzlem açı → radyan --- */
  const PREFIX = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 100, DECA: 10, DECI: 0.1, CENTI: 0.01, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9 };
  const unitScale = (id, depth = 0) => {
    const t = T(id), a = A(id);
    if (t === 'IFCSIUNIT') return (a[2] && PREFIX[a[2].e]) || 1;
    if (t === 'IFCCONVERSIONBASEDUNIT' && depth < 4) { const m = A(R(a[3])); return (num(m[0]) || 1) * unitScale(R(m[1]), depth + 1); }
    return 1;
  };
  let cm = 100, rad = 1;
  const proj = (db.byType.get('IFCPROJECT') || [])[0];
  const ua = proj ? R(A(proj)[8]) : (db.byType.get('IFCUNITASSIGNMENT') || [])[0];
  for (const u of (ua ? A(ua)[0] : []) || []) {
    const a = A(R(u)), ut = a[1] && a[1].e;
    if (ut === 'LENGTHUNIT') cm = unitScale(R(u)) * 100;
    if (ut === 'PLANEANGLEUNIT') rad = unitScale(R(u));
  }

  /* --- Yerleşim matrisleri { o, x, y, z } --- */
  const I = () => ({ o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const app = (M, p) => [0, 1, 2].map(k => M.o[k] + M.x[k] * p[0] + M.y[k] * p[1] + M.z[k] * (p[2] || 0));
  const rot = (M, v) => [0, 1, 2].map(k => M.x[k] * v[0] + M.y[k] * v[1] + M.z[k] * v[2]);
  const mul = (A1, B) => ({ o: app(A1, B.o), x: rot(A1, B.x), y: rot(A1, B.y), z: rot(A1, B.z) });
  const pt = v => { const c = A(R(v))[0] || []; return [+c[0] || 0, +c[1] || 0, +c[2] || 0]; };
  const dir = (v, d) => { if (!R(v)) return d; const c = A(R(v))[0] || []; return norm([+c[0] || 0, +c[1] || 0, +c[2] || 0]); };
  const placeCache = new Map();
  const place = id => {
    if (!id) return I();
    if (placeCache.has(id)) return placeCache.get(id);
    placeCache.set(id, I()); // döngüye karşı
    const t = T(id), a = A(id); let M = I();
    if (t === 'IFCAXIS2PLACEMENT3D') {
      const z = dir(a[1], [0, 0, 1]); let x = dir(a[2], Math.abs(z[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1]);
      const dz = x[0] * z[0] + x[1] * z[1] + x[2] * z[2]; x = norm([x[0] - dz * z[0], x[1] - dz * z[1], x[2] - dz * z[2]]);
      M = { o: pt(a[0]), x, y: cross(z, x), z };
    } else if (t === 'IFCAXIS2PLACEMENT2D') {
      const x = dir(a[1], [1, 0, 0]); M = { o: pt(a[0]), x: [x[0], x[1], 0], y: [-x[1], x[0], 0], z: [0, 0, 1] };
    } else if (t === 'IFCLOCALPLACEMENT') M = mul(place(R(a[0])), place(R(a[1])));
    else if (/^IFCCARTESIANTRANSFORMATIONOPERATOR/.test(t)) {
      const x = dir(a[0], [1, 0, 0]), s = typeof a[3] === 'number' ? a[3] : 1;
      const z = dir(a[4], [0, 0, 1]); const y = dir(a[1], cross(z, x));
      M = { o: pt(a[2]), x: x.map(v => v * s), y: y.map(v => v * s), z: z.map(v => v * s) };
    }
    placeCache.set(id, M); return M;
  };

  /* --- Eğri ve profil noktaları (temsil koordinatlarında) --- */
  const ARC_STEP = Math.PI / 18;
  const curve = (id, depth = 0) => {
    const t = T(id), a = A(id); if (depth > 8) return [];
    if (t === 'IFCPOLYLINE') return (a[0] || []).map(pt);
    if (t === 'IFCINDEXEDPOLYCURVE') {
      const P0 = (A(R(a[0]))[0] || []).map(c => [+c[0] || 0, +c[1] || 0, +c[2] || 0]);
      if (!Array.isArray(a[1]) || !a[1].length) return P0;
      const out = [], push = p => { if (p && out[out.length - 1] !== p) out.push(p); };
      for (const sg of a[1]) {
        const ix = (sg && sg.v) || [];
        if (sg && sg.tv === 'IFCARCINDEX' && ix.length === 3 && P0[ix[0] - 1] && P0[ix[1] - 1] && P0[ix[2] - 1]) { // üç noktalı yay: dilimlenir (#88)
          push(P0[ix[0] - 1]); out.push(...ifcArc3(P0[ix[0] - 1], P0[ix[1] - 1], P0[ix[2] - 1], ARC_STEP)); push(P0[ix[2] - 1]);
        } else for (const k of ix) push(P0[k - 1]);
      }
      return out;
    }
    if (t === 'IFCCOMPOSITECURVE') {
      const out = [];
      for (const sg of a[0] || []) { const sa = A(R(sg)); let p = curve(R(sa[2]), depth + 1); if (sa[1] && sa[1].e === 'F') p = p.slice().reverse(); for (const q of p) { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 1e-9) out.push(q); } }
      return out;
    }
    if (t === 'IFCCIRCLE' || t === 'IFCELLIPSE') {
      const M = place(R(a[0])), r1 = +a[1] || 0, r2 = t === 'IFCELLIPSE' ? +a[2] || 0 : r1, out = [];
      for (let k = 0; k < 24; k++) { const g = k / 24 * 2 * Math.PI; out.push(app(M, [r1 * Math.cos(g), r2 * Math.sin(g), 0])); }
      return out;
    }
    if (t === 'IFCTRIMMEDCURVE') {
      const bt = T(R(a[0])), ba = A(R(a[0])), sense = !(a[3] && a[3].e === 'F');
      const trim = (tl, fn) => { for (const v of tl || []) if (v && v.tv === 'IFCPARAMETERVALUE') return fn(num(v), null); for (const v of tl || []) if (R(v)) return fn(NaN, pt(v)); return fn(NaN, null); };
      if (bt === 'IFCLINE') {
        const p0 = pt(ba[0]), va = A(R(ba[1])), d = dir(va[0], [1, 0, 0]), mg = +va[1] || 1;
        const at = (u, p) => p || [p0[0] + d[0] * mg * u, p0[1] + d[1] * mg * u, p0[2] + d[2] * mg * u];
        return [trim(a[1], at), trim(a[2], at)];
      }
      if (bt === 'IFCCIRCLE') {
        const M = place(R(ba[0])), r = +ba[1] || 0;
        const ang = (u, p) => { if (!isNaN(u)) return u * rad; if (!p) return 0; const dx = p[0] - M.o[0], dy = p[1] - M.o[1], dz = p[2] - M.o[2]; return Math.atan2(dx * M.y[0] + dy * M.y[1] + dz * M.y[2], dx * M.x[0] + dy * M.x[1] + dz * M.x[2]); };
        const g1 = trim(a[1], ang); let g2 = trim(a[2], ang);
        if (sense) { while (g2 <= g1 + 1e-9) g2 += 2 * Math.PI; } else { while (g2 >= g1 - 1e-9) g2 -= 2 * Math.PI; }
        const nSeg = Math.max(1, Math.ceil(Math.abs(g2 - g1) / ARC_STEP)), out = [];
        for (let k = 0; k <= nSeg; k++) { const g = g1 + (g2 - g1) * k / nSeg; out.push(app(M, [r * Math.cos(g), r * Math.sin(g), 0])); }
        return out;
      }
      return curve(R(a[0]), depth + 1);
    }
    if (t === 'IFCGEOMETRICCURVESET' || t === 'IFCGEOMETRICSET') { const out = []; for (const v of a[0] || []) out.push(...curve(R(v), depth + 1)); return out; }
    return [];
  };
  const profile = (id, depth = 0) => {
    const t = T(id), a = A(id); if (depth > 6) return [];
    const M = () => place(R(a[2]));
    if (/^IFC(ROUNDED)?RECTANGLE(HOLLOW)?PROFILEDEF$/.test(t)) { const x = (+a[3] || 0) / 2, y = (+a[4] || 0) / 2, m = M(); return [[-x, -y], [x, -y], [x, y], [-x, y]].map(p => app(m, p)); }
    if (t === 'IFCCIRCLEPROFILEDEF' || t === 'IFCCIRCLEHOLLOWPROFILEDEF' || t === 'IFCELLIPSEPROFILEDEF') {
      const r1 = +a[3] || 0, r2 = t === 'IFCELLIPSEPROFILEDEF' ? +a[4] || 0 : r1, m = M(), out = [];
      for (let k = 0; k < 16; k++) { const g = k / 16 * 2 * Math.PI; out.push(app(m, [r1 * Math.cos(g), r2 * Math.sin(g), 0])); }
      return out;
    }
    if (t === 'IFCARBITRARYCLOSEDPROFILEDEF' || t === 'IFCARBITRARYPROFILEDEFWITHVOIDS') return curve(R(a[2]));
    if (t === 'IFCDERIVEDPROFILEDEF') { const m = place(R(a[3])); return profile(R(a[2]), depth + 1).map(p => app(m, p)); }
    if (t === 'IFCCOMPOSITEPROFILEDEF') { const out = []; for (const v of a[2] || []) out.push(...profile(R(v), depth + 1)); return out; }
    if (/PROFILEDEF$/.test(t) && a[2] && R(a[2])) { // I / T / L / U / C / Z kesitleri: dış dikdörtgen (I: genişlik a[3], derinlik a[4]; diğerleri: derinlik a[3], genişlik a[4])
      const ish = /ISHAPE/.test(t), x = (+(ish ? a[3] : a[4]) || 2) / 2, y = (+(ish ? a[4] : a[3]) || 2) / 2, m = M();
      return [[-x, -y], [x, -y], [x, y], [-x, y]].map(p => app(m, p));
    }
    return [];
  };
  const loopPts = id => { const a = A(id); return T(id) === 'IFCPOLYLOOP' ? (a[0] || []).map(pt) : []; };
  // tabandaki yatay yüzlerin birleşimi → dış hat (her bağımsız bölge bir taban poligonu) + içteki halkalar (foot.holes): içbükey L / U
  // döşemeler dışbükey zarfa düşmez, üçgenlenmiş tabanlar tek poligon olur, profil içi boşluklar kaybolmaz (#88)
  const footFrom = (faces, foot) => {
    let z0 = Infinity; for (const f of faces) for (const p of f) z0 = Math.min(z0, p[2]);
    const bot = faces.filter(f => f.length >= 3 && f.every(p => Math.abs(p[2] - z0) < 0.5 / cm)); if (!bot.length) return;
    const loops = ifcOutline(bot, cm * 50).sort((p, q) => Math.abs(ifcArea(q)) - Math.abs(ifcArea(p))), outers = [];
    for (const lp of loops) {
      if (outers.some(o => ifcInPoly(lp[0], o))) (foot.holes = foot.holes || []).push(lp); else { outers.push(lp); foot.push(lp); }
    }
  };
  // Katı → dünya noktaları (out) ve, düşey çekilmişse, taban poligonları (foot)
  // fc (isteğe bağlı): yüz çokgenleri (dünya koordinatı) — yalnızca çatılar için toplanır
  // DIFFERENCE ile yarım uzay (IfcHalfSpaceSolid / IfcPolygonalBoundedHalfSpace): out[i0..] içinde silinen tarafta kalan
  // noktalar düşey olarak kesme düzlemine indirilir (Revit'te çatıya bağlanan duvar üstleri). Düşey düzlemler ve sınır dışı noktalar dokunulmaz.
  const clipHalf = (hid, M, out, i0) => {
    const t = T(hid); if (t !== 'IFCHALFSPACESOLID' && t !== 'IFCPOLYGONALBOUNDEDHALFSPACE' && t !== 'IFCBOXEDHALFSPACE') return;
    const h = A(hid), pl = R(h[0]); if (T(pl) !== 'IFCPLANE') return;
    const P = mul(M, place(R(A(pl)[0]))), n = norm(P.z); if (Math.abs(n[2]) < 0.05) return;
    const sgn = h[1] && h[1].e === 'F' ? 1 : -1; // AgreementFlag T: normal malzemeden dışarı bakar → malzeme (silinen) normalin tersi
    let B = null, poly = null;
    if (t === 'IFCPOLYGONALBOUNDEDHALFSPACE') { B = mul(M, place(R(h[2]))); poly = curve(R(h[3])).map(p => [p[0], p[1]]); if (poly.length < 3) return; }
    const dt = (v, w) => v[0] * w[0] + v[1] * w[1] + v[2] * w[2];
    for (let i = i0; i < out.length; i++) {
      const p = out[i], d = dt([p[0] - P.o[0], p[1] - P.o[1], p[2] - P.o[2]], n);
      if (d * sgn <= 0.01) continue;
      if (B) { const v = [p[0] - B.o[0], p[1] - B.o[1], p[2] - B.o[2]]; if (!ifcInPoly([dt(v, B.x) / (dt(B.x, B.x) || 1), dt(v, B.y) / (dt(B.y, B.y) || 1)], poly)) continue; }
      out[i] = [p[0], p[1], p[2] - d / n[2]];
    }
  };
  const solid = (id, M, out, foot, depth = 0, fc = null) => {
    const t = T(id), a = A(id); if (!t || depth > 10) return;
    if (t === 'IFCEXTRUDEDAREASOLID' || t === 'IFCEXTRUDEDAREASOLIDTAPERED') {
      const m = R(a[1]) ? mul(M, place(R(a[1]))) : M, d = dir(a[2], [0, 0, 1]), h = +a[3] || 0;
      const pr = profile(R(a[0])); const base = [], top = [];
      for (const p of pr) { const b = app(m, p), tp = app(m, [p[0] + d[0] * h, p[1] + d[1] * h, (p[2] || 0) + d[2] * h]); base.push(b); top.push(tp); out.push(b, tp); }
      if (fc && base.length >= 3) { fc.push(base.slice().reverse(), top); for (let i = 0; i < base.length; i++) { const j = (i + 1) % base.length; fc.push([base[i], base[j], top[j], top[i]]); } }
      const wd = norm(rot(m, d)); if (foot && Math.abs(wd[2]) > 0.9 && base.length >= 3) foot.push(wd[2] > 0 ? base : base.map(p => [p[0], p[1], p[2] + rot(m, d)[2] * h]));
      if (foot && Math.abs(wd[2]) > 0.9 && T(R(a[0])) === 'IFCARBITRARYPROFILEDEFWITHVOIDS') for (const ic of A(R(a[0]))[3] || []) { // profilin iç halkaları: döşeme boşluğu
        const hp = curve(R(ic)).map(p => app(m, p)); if (hp.length >= 3) (foot.holes = foot.holes || []).push(hp);
      }
    } else if (t === 'IFCREVOLVEDAREASOLID' || t === 'IFCREVOLVEDAREASOLIDTAPERED') { // döndürülmüş katı: profil eksen etrafında dilimlenir
      const m = R(a[1]) ? mul(M, place(R(a[1]))) : M, ax = A(R(a[2])), o = pt(ax[0]), d = dir(ax[1], [0, 0, 1]);
      const ang = (num(a[3]) || 0) * rad, n = Math.max(1, Math.ceil(Math.abs(ang) / ARC_STEP));
      for (const p of profile(R(a[0]))) for (let k = 0; k <= n; k++) {
        const g = ang * k / n, c = Math.cos(g), sn = Math.sin(g), v = [p[0] - o[0], p[1] - o[1], (p[2] || 0) - o[2]], dt = v[0] * d[0] + v[1] * d[1] + v[2] * d[2], cr = cross(d, v);
        out.push(app(m, [0, 1, 2].map(i => o[i] + v[i] * c + cr[i] * sn + d[i] * dt * (1 - c))));
      }
    } else if (t === 'IFCBOOLEANCLIPPINGRESULT' || t === 'IFCBOOLEANRESULT') {
      const i0 = out.length;
      solid(R(a[1]), M, out, foot, depth + 1, fc);
      if (a[0] && a[0].e === 'UNION') solid(R(a[2]), M, out, foot, depth + 1, fc);
      else if (a[0] && a[0].e === 'DIFFERENCE') clipHalf(R(a[2]), M, out, i0); // Revit: duvar üstü çatıya / eğik düzleme kırpılır
    } else if (t === 'IFCMAPPEDITEM') {
      const src = A(R(a[0])), m = mul(mul(M, place(R(a[1]))), place(R(src[0])));
      for (const it of A(R(src[1]))[3] || []) solid(R(it), m, out, foot, depth + 1, fc);
    } else if (t === 'IFCFACETEDBREP' || t === 'IFCFACETEDBREPWITHVOIDS' || t === 'IFCCLOSEDSHELL' || t === 'IFCOPENSHELL' || t === 'IFCSHELLBASEDSURFACEMODEL' || t === 'IFCFACEBASEDSURFACEMODEL' || t === 'IFCCONNECTEDFACESET') {
      const shells = t === 'IFCFACETEDBREP' || t === 'IFCFACETEDBREPWITHVOIDS' ? [a[0]] : t === 'IFCSHELLBASEDSURFACEMODEL' || t === 'IFCFACEBASEDSURFACEMODEL' ? a[0] || [] : null;
      if (shells) { for (const s of shells) solid(R(s), M, out, foot, depth + 1, fc); return; }
      const faces = [];
      for (const f of a[0] || []) {
        const bs = A(R(f))[0] || [], hasOuter = bs.some(b => T(R(b)) === 'IFCFACEOUTERBOUND');
        for (const b of bs) { const lp = loopPts(R(A(R(b))[0])).map(p => app(M, p)); if (!lp.length) continue; faces.push(lp); out.push(...lp); if (fc && lp.length >= 3 && (!hasOuter || T(R(b)) === 'IFCFACEOUTERBOUND')) fc.push(lp); } // çatı yüzü: delikler (iç sınır) atlanır
      }
      if (foot && faces.length) footFrom(faces, foot); // tabandaki yatay yüzler = taban poligonu (iç sınırlar delik)
    } else if (t === 'IFCPOLYGONALFACESET' || t === 'IFCTRIANGULATEDFACESET') {
      const cs = (A(R(a[0]))[0] || []).map(c => app(M, [+c[0] || 0, +c[1] || 0, +c[2] || 0])); out.push(...cs);
      if (fc || foot) {
        const tri = t === 'IFCTRIANGULATEDFACESET', idx = tri ? a[3] || [] : (a[2] || []).map(f => A(R(f))[0] || []), faces = [];
        const loop = ix => (ix || []).map(i => cs[(+i || 0) - 1]).filter(Boolean);
        for (const ix of idx) { const f = loop(ix); if (f.length >= 3) { faces.push(f); if (fc) fc.push(f); } }
        if (!tri) for (const f of a[2] || []) if (T(R(f)) === 'IFCINDEXEDPOLYGONALFACEWITHVOIDS') for (const ix of A(R(f))[1] || []) { const h = loop(ix); if (h.length >= 3) faces.push(h); } // iç halkalar
        if (foot && faces.length) footFrom(faces, foot);
      }
    } else if (t === 'IFCBOUNDINGBOX') {
      const c = pt(a[0]), x = +a[1] || 0, y = +a[2] || 0, z = +a[3] || 0;
      for (const p of [[0, 0, 0], [x, 0, 0], [0, y, 0], [x, y, 0], [0, 0, z], [x, 0, z], [0, y, z], [x, y, z]]) out.push(app(M, [c[0] + p[0], c[1] + p[1], c[2] + p[2]]));
    }
  };
  // Ürün geometrisi, plan koordinatlarında (cm, y aşağı): body = [x,y,z] noktaları, axis = eksen noktaları, foot = taban poligonları
  const toPlan = p => [p[0] * cm, -p[1] * cm, p[2] * cm];
  const geomCache = new Map();
  const geom = pid => {
    if (geomCache.has(pid)) return geomCache.get(pid);
    const a = A(pid), M = place(R(a[5])), g = { body: [], axis: [], foot: [], M };
    const repList = R(a[6]) ? A(R(a[6]))[2] || [] : [];
    const raw = [], foot = [], fp = [], box = [];
    for (const rv of repList) {
      const ra = A(R(rv)), ident = String(ra[1] || '').toLowerCase();
      if (ident === 'axis') { for (const it of ra[3] || []) { const c = curve(R(it)); if (c.length >= 2) { g.axis = c.map(p => toPlan(app(M, p))); break; } } continue; }
      if (ident === 'footprint') { for (const it of ra[3] || []) { const c = curve(R(it)); if (c.length >= 3) fp.push(c.map(p => app(M, p))); } continue; }
      if (ident === 'box') { for (const it of ra[3] || []) solid(R(it), M, box, null); continue; }
      if (ident && ident !== 'body' && ident !== 'facetation' && ident !== 'mappedrepresentation') continue;
      for (const it of ra[3] || []) solid(R(it), M, raw, foot);
    }
    g.body = (raw.length ? raw : box).map(toPlan);
    g.foot = (fp.length ? fp : foot).map(f => f.map(toPlan));
    g.holes = (foot.holes || []).map(f => f.map(toPlan));
    geomCache.set(pid, g); return g;
  };

  const facesOf = pid => {
    const a = A(pid), M = place(R(a[5])), fc = [], tmp = [];
    for (const rv of R(a[6]) ? A(R(a[6]))[2] || [] : []) {
      const ra = A(R(rv)), ident = String(ra[1] || '').toLowerCase();
      if (ident && ident !== 'body' && ident !== 'facetation' && ident !== 'mappedrepresentation') continue;
      for (const it of ra[3] || []) solid(R(it), M, tmp, null, 0, fc);
    }
    return fc.map(f => f.map(toPlan));
  };

  // korkuluğun gerçek izi: yüzlerin plandaki uzun kenarları doğrultu + konuma göre kümelenir; aynı çizgideki kenarlar (şeridin iki
  // yüzü, cam + küpeşte) tek bir kol olur, kolun orta çizgisi bir parça. Tek parça L / kırık breplerde de çalışır. → { segs, t } | null
  const railSegs = pid => {
    const edges = [];
    for (const f of facesOf(pid)) for (let i = 0; i < f.length; i++) {
      const p = f[i], q = f[(i + 1) % f.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 20) continue;
      let ang = Math.atan2(q[1] - p[1], q[0] - p[0]); if (ang < 0) ang += Math.PI; if (ang >= Math.PI - 1e-9) ang -= Math.PI;
      edges.push({ p, q, L, ang });
    }
    if (!edges.length) return null;
    edges.sort((x, y) => y.L - x.L);
    const groups = [];
    for (const e of edges) {
      let g = null;
      for (const c of groups) {
        let da = Math.abs(e.ang - c.ang); da = Math.min(da, Math.PI - da); if (da > 0.035) continue;
        const o1 = (e.p[0] - c.o[0]) * -c.u[1] + (e.p[1] - c.o[1]) * c.u[0], o2 = (e.q[0] - c.o[0]) * -c.u[1] + (e.q[1] - c.o[1]) * c.u[0];
        if (Math.abs(o1) > 15 || Math.abs(o2) > 15) continue;
        const s1 = (e.p[0] - c.o[0]) * c.u[0] + (e.p[1] - c.o[1]) * c.u[1], s2 = (e.q[0] - c.o[0]) * c.u[0] + (e.q[1] - c.o[1]) * c.u[1];
        if (Math.min(s1, s2) > c.s1 + 5 || Math.max(s1, s2) < c.s0 - 5) continue; // aynı çizgide ama ayrı kol
        g = c; g.s0 = Math.min(g.s0, s1, s2); g.s1 = Math.max(g.s1, s1, s2); g.f0 = Math.min(g.f0, o1, o2); g.f1 = Math.max(g.f1, o1, o2); break;
      }
      if (!g) { const u = [(e.q[0] - e.p[0]) / e.L, (e.q[1] - e.p[1]) / e.L]; groups.push({ ang: e.ang, u, o: e.p, s0: 0, s1: e.L, f0: 0, f1: 0 }); }
    }
    const segs = [], ts = [];
    for (const c of groups) {
      if (c.s1 - c.s0 < 30) continue;
      const m = (c.f0 + c.f1) / 2, ox = c.o[0] - c.u[1] * m, oy = c.o[1] + c.u[0] * m;
      segs.push([{ x: ox + c.u[0] * c.s0, y: oy + c.u[1] * c.s0 }, { x: ox + c.u[0] * c.s1, y: oy + c.u[1] * c.s1 }]); ts.push(c.f1 - c.f0);
    }
    if (!segs.length) return null;
    ts.sort((x, y) => x - y);
    return { segs, t: ts[ts.length >> 1] || 6 };
  };

  /* --- İlişkiler --- */
  const parent = new Map(), kids = new Map(), voidHost = new Map(), fillOf = new Map(), matOf = new Map(), typeOf = new Map();
  for (const r of db.byType.get('IFCRELCONTAINEDINSPATIALSTRUCTURE') || []) { const a = A(r); for (const e of a[4] || []) parent.set(R(e), R(a[5])); }
  for (const r of db.byType.get('IFCRELAGGREGATES') || []) { const a = A(r); for (const e of a[5] || []) { parent.set(R(e), R(a[4])); let l = kids.get(R(a[4])); if (!l) kids.set(R(a[4]), l = []); l.push(R(e)); } }
  for (const r of db.byType.get('IFCRELVOIDSELEMENT') || []) { const a = A(r); voidHost.set(R(a[5]), R(a[4])); }
  for (const r of db.byType.get('IFCRELFILLSELEMENT') || []) { const a = A(r); fillOf.set(R(a[5]), R(a[4])); }
  for (const r of db.byType.get('IFCRELASSOCIATESMATERIAL') || []) { const a = A(r); for (const e of a[4] || []) matOf.set(R(e), R(a[5])); }
  for (const r of db.byType.get('IFCRELDEFINESBYTYPE') || []) { const a = A(r); for (const e of a[4] || []) typeOf.set(R(e), R(a[5])); }
  const allKids = id => { const out = []; for (const c of kids.get(id) || []) out.push(c, ...allKids(c)); return out; };
  // özellik kümeleri (Pset): nesne → küme kimlikleri; propOf(id, /ad/) = ilk eşleşen tekil değer (metin)
  const psets = new Map();
  for (const r of db.byType.get('IFCRELDEFINESBYPROPERTIES') || []) { const a = A(r); for (const e of a[4] || []) { let l = psets.get(R(e)); if (!l) psets.set(R(e), l = []); l.push(R(a[5])); } }
  const propOf = (id, rx) => {
    for (const ps of psets.get(id) || []) {
      if (T(ps) !== 'IFCPROPERTYSET') continue;
      for (const pr of A(ps)[4] || []) { const pa = A(R(pr)); if (T(R(pr)) !== 'IFCPROPERTYSINGLEVALUE' || !rx.test(String(pa[0] || '').trim())) continue; const v = pa[2], sv = v && typeof v === 'object' ? v.v : v; if (sv != null && sv !== '') return String(sv); }
    }
    return '';
  };
  // zemin kaplamaları (IfcCovering FLOORING): mekâna ilişkiyle (IfcRelCoversSpaces / içerme) ya da konumla bağlanır
  const coverOf = new Map();
  for (const r of db.byType.get('IFCRELCOVERSSPACES') || []) { const a = A(r); for (const c of a[5] || []) { let l = coverOf.get(R(a[4])); if (!l) coverOf.set(R(a[4]), l = []); l.push(R(c)); } }
  const layerThick = id => {
    const m = matOf.get(id) || matOf.get(typeOf.get(id)); if (!m) return 0;
    let set = m; if (T(set) === 'IFCMATERIALLAYERSETUSAGE') set = R(A(set)[0]);
    if (T(set) !== 'IFCMATERIALLAYERSET') return 0;
    let s = 0; for (const l of A(set)[0] || []) s += +A(R(l))[1] || 0;
    return s * cm;
  };

  /* --- Renkler ve malzemeler: geometri öğesinin stili (IfcStyledItem → yüzey stili → RGB), yoksa malzemenin stili --- */
  const hx = v => Math.max(0, Math.min(255, Math.round((+v || 0) * 255))).toString(16).padStart(2, '0');
  const styleOf = (id, depth = 0) => { // → { col, tr, name } | null
    if (!id || depth > 5) return null; const t = T(id), a = A(id);
    if (t === 'IFCPRESENTATIONSTYLEASSIGNMENT' || t === 'IFCSURFACESTYLE') { for (const x of (t === 'IFCSURFACESTYLE' ? a[2] : a[0]) || []) { const r = styleOf(R(x), depth + 1); if (r) { if (t === 'IFCSURFACESTYLE' && !r.name) r.name = String(a[0] || ''); return r; } } return null; }
    if (t === 'IFCSURFACESTYLERENDERING' || t === 'IFCSURFACESTYLESHADING') { const c = R(a[0]); if (T(c) !== 'IFCCOLOURRGB') return null; const ca = A(c); return { col: '#' + hx(ca[1]) + hx(ca[2]) + hx(ca[3]), tr: num(a[1]) || 0, name: '' }; }
    return null;
  };
  const stylesOfList = list => { for (const x of list || []) { const r = styleOf(R(x)); if (r) return r; } return null; };
  const itemStyle = new Map();
  for (const id of db.byType.get('IFCSTYLEDITEM') || []) { const a = A(id); if (R(a[0]) && !itemStyle.has(R(a[0]))) { const r = stylesOfList(a[1]); if (r) itemStyle.set(R(a[0]), r); } }
  const matStyle = new Map();
  for (const id of db.byType.get('IFCMATERIALDEFINITIONREPRESENTATION') || []) {
    const a = A(id), m = R(a[3]); if (!m || matStyle.has(m)) continue;
    for (const rp of a[2] || []) for (const si of A(R(rp))[3] || []) { const r = stylesOfList(A(R(si))[1]); if (r && !matStyle.has(m)) matStyle.set(m, r); }
  }
  const matsOf = (id, depth = 0) => { // ürün / tip → IfcMaterial kimlikleri (katman, liste, bileşen, profil kümeleri açılır)
    const one = (m, d) => {
      const t = T(m), a = A(m); if (!m || d > 4) return [];
      if (t === 'IFCMATERIAL') return [m];
      if (t === 'IFCMATERIALLAYERSETUSAGE' || t === 'IFCMATERIALPROFILESETUSAGE') return one(R(a[0]), d + 1);
      if (t === 'IFCMATERIALLAYERSET' || t === 'IFCMATERIALPROFILESET') return (a[t === 'IFCMATERIALLAYERSET' ? 0 : 2] || []).flatMap(x => one(R(x), d + 1));
      if (t === 'IFCMATERIALLAYER') return one(R(a[0]), d + 1);
      if (t === 'IFCMATERIALPROFILE' || t === 'IFCMATERIALCONSTITUENT') return one(R(a[2]), d + 1);
      if (t === 'IFCMATERIALLIST') return (a[0] || []).flatMap(x => one(R(x), d + 1));
      if (t === 'IFCMATERIALCONSTITUENTSET') return (a[2] || []).flatMap(x => one(R(x), d + 1));
      return [];
    };
    return one(matOf.get(id) || matOf.get(typeOf.get(id)), depth);
  };
  const bodyItems = pid => {
    const out = [], a = A(pid);
    const walk = (it, d) => { if (!it || d > 6) return; out.push(it); const t = T(it), ia = A(it); if (t === 'IFCMAPPEDITEM') { for (const x of A(R(A(R(ia[0]))[1]))[3] || []) walk(R(x), d + 1); } else if (t === 'IFCBOOLEANRESULT' || t === 'IFCBOOLEANCLIPPINGRESULT') walk(R(ia[1]), d + 1); };
    for (const rv of R(a[6]) ? A(R(a[6]))[2] || [] : []) { const ra = A(R(rv)), ident = String(ra[1] || '').toLowerCase(); if (ident && ident !== 'body' && ident !== 'facetation' && ident !== 'mappedrepresentation') continue; for (const it of ra[3] || []) walk(R(it), 0); }
    return out;
  };
  // görünüm: col = ilk opak stil (cam şeffaf), glass = şeffaf stil var mı, names = malzeme + stil adları
  const looksCache = new Map();
  const looksOf = id => {
    if (!id) return { col: null, glass: false, names: '' };
    if (looksCache.has(id)) return looksCache.get(id);
    const sts = []; for (const it of bodyItems(id)) if (itemStyle.has(it)) sts.push(itemStyle.get(it));
    const ms = matsOf(id); if (!sts.length) for (const m of ms) if (matStyle.has(m)) sts.push(matStyle.get(m));
    const op = sts.find(x => x.tr < 0.5), names = ms.map(m => String(A(m)[0] || '')).concat(sts.map(x => x.name)).join(' ');
    const r = { col: (op || sts[0] || {}).col || null, glass: sts.some(x => x.tr >= 0.5), names };
    looksCache.set(id, r); return r;
  };
  // parçalardan (montaj / çatı) görünüm: ilk renkli parça
  const looksDeep = id => { let l = looksOf(id); if (l.col) return l; for (const c of kids.get(id) || []) { const k = looksDeep(c); if (k.col) return k; } return l; };

  /* --- Katlar --- */
  const allStoreys = (db.byType.get('IFCBUILDINGSTOREY') || []).map(id => {
    const a = A(id); return { id, name: String(a[2] || a[7] || ''), z: place(R(a[5])).o[2] * cm, elev: num(a[9]) * cm };
  });
  if (allStoreys.length > 1 && allStoreys.every(s => Math.abs(s.z - allStoreys[0].z) < 1) && allStoreys.some(s => !isNaN(s.elev) && Math.abs(s.elev - allStoreys[0].elev) > 1)) allStoreys.forEach(s => { s.z = isNaN(s.elev) ? 0 : s.elev; });
  allStoreys.sort((p, q) => p.z - q.z);
  // yardımcı seviyeler: IFC_LEVEL_MERGE'den yakın seviyeler tek kat olur (uygulamada kat ≥ 100 cm). Kotu ve adı grupta en çok eleman
  // barındıran seviyeden gelir; elemanlar gerçek kotlarını duvar / mobilya elev'i ve döşeme off'u olarak taşır, mesafe kaybolmaz.
  const nIn = new Map(); for (const p of parent.values()) nIn.set(p, (nIn.get(p) || 0) + 1);
  const groups = [];
  for (const s of allStoreys) { const g = groups[groups.length - 1]; if (opts.mergeLevels !== false && g && s.z - g[g.length - 1].z < IFC_LEVEL_MERGE) g.push(s); else groups.push([s]); }
  const storeys = groups.map(g => g.reduce((m, s) => ((nIn.get(s.id) || 0) > (nIn.get(m.id) || 0) ? s : m), g[0]));
  const SBY = new Map(); groups.forEach((g, i) => g.forEach(s => SBY.set(s.id, storeys[i])));
  const merged = allStoreys.length - storeys.length;
  const topOf = s => { const i = storeys.indexOf(s); return i >= 0 && i + 1 < storeys.length ? storeys[i + 1].z : Infinity; };
  const storeyAt = z => { if (!storeys.length) return null; let best = storeys[0]; for (const s of storeys) if (s.z <= z + 30) best = s; return best; };
  // kat: önce içerme ilişkisi; ama geometri o katın kot aralığı dışındaysa (Revit'te üst kata bağlı, eksi ofsetli eleman) gerçek kota göre
  const storeyOf = (id, z) => {
    let nom = null; for (let p = parent.get(id), k = 0; p && k < 30; p = parent.get(p), k++) if (SBY.has(p)) { nom = SBY.get(p); break; }
    if (nom && (isNaN(z) || (z >= nom.z - 30 && z < topOf(nom) - 30))) return nom;
    return storeyAt(isNaN(z) ? 0 : z) || nom;
  };
  // birden çok katı geçen eleman: kesiştiği her kat için { s, z0 (parçanın tabanı), h }; tek katlıysa storeyOf
  const spanOf = (id, z0, z1, h) => {
    const sp = storeys.filter(s => Math.min(z1, topOf(s)) - Math.max(z0, s.z) > 30);
    if (sp.length < 2) return [{ s: storeyOf(id, z0), z0, h }];
    return sp.map((s, i) => { const b0 = i ? Math.max(z0, s.z) : z0, top = topOf(s), t1 = top < Infinity && z1 > top - 20 ? top - 20 : z1; return { s, z0: b0, h: Math.max(10, Math.min(5000, Math.round(t1 - b0))) }; });
  };
  const bucket = new Map(); // storey id (ya da 0) → { walls, ops, rooms, slabs, voids, furn }
  const fl = s => { const k = s ? s.id : 0; let b = bucket.get(k); if (!b) bucket.set(k, b = { s, walls: [], ops: [], rooms: [], slabs: [], voids: [], furn: [] }); return b; };
  const nameOf = id => { const a = A(id); return String(a[2] || a[7] || '').trim().replace(/:\d+$/, ''); }; // Revit: "Aile:Tip:123456" → kimliksiz
  const typeName = id => (typeOf.get(id) ? nameOf(typeOf.get(id)) : '');
  // Revit çoğu zaman korkulukları IfcBuildingElementProxy olarak verir: adı / tipi korkuluk diyorsa korkuluk say
  const RAIL_RX = /(^|[^a-z])(railing|handrail|guardrail|balustrade|korkuluk|kork_|fence|parmakl)/i;
  const under = (id, types) => { for (let p = parent.get(id), k = 0; p && k < 30; p = parent.get(p), k++) if (types.has(T(p))) return p; return 0; };
  const STAIRISH = new Set(['IFCSTAIR', 'IFCRAMP']), ROOFISH = new Set(['IFCROOF']);
  const railProxy = new Set((db.byType.get('IFCBUILDINGELEMENTPROXY') || []).filter(id => RAIL_RX.test(nameOf(id) + ' ' + typeName(id))));
  const r1 = v => Math.round(v * 10) / 10;
  const zr = pts => { let a = Infinity, b = -Infinity; for (const p of pts) { if (p[2] < a) a = p[2]; if (p[2] > b) b = p[2]; } return [a, b]; };
  const polyOf = g => {
    let best = null, ba = 0;
    for (const f of g.foot) { const ar = Math.abs(ifcArea(f)); if (ar > ba) { ba = ar; best = f; } }
    const pts = best || (g.body.length >= 3 ? ifcHull(g.body) : null);
    return pts ? ifcCleanPoly(pts.map(p => ({ x: r1(p[0]), y: r1(p[1]) }))) : null;
  };

  /* --- Duvarlar --- */
  const wallsOf = new Map(); // IFC duvar id → plan duvarları
  const railsOfStair = new Map(); // merdiven / rampa id → içindeki korkuluk id'leri (merdivenin kendi korkuluğu olur)
  for (const id of [...ids(new Set([...IFC_WALLS, ...IFC_RAILINGS])), ...railProxy]) {
    const t = T(id); let g = geom(id);
    if ((IFC_RAILINGS.has(t) || railProxy.has(id)) && under(id, STAIRISH)) { const st = under(id, STAIRISH); railsOfStair.set(st, (railsOfStair.get(st) || []).concat(id)); continue; }
    const rail = IFC_RAILINGS.has(t) || railProxy.has(id) ? (/fence|[çc]it\b|garden|bah[çc]e|parmakl/i.test(nameOf(id) + ' ' + typeName(id)) ? 'fence' : 'railing') : '';
    if (!g.body.length && !g.axis.length) {
      const ch = kids.get(id) || [];
      if (ch.some(c => IFC_WALLS.has(T(c)))) continue; // yığma duvar: parçaları ayrıca gelir
      const body = []; for (const c of ch) body.push(...geom(c).body);
      g = { body, axis: [], foot: [] };
    }
    if (!g.body.length && g.axis.length < 2) { stats.skipped++; continue; }
    const [z0, z1] = g.body.length ? zr(g.body) : [g.axis[0][2], g.axis[0][2] + 270];
    let h = Math.max(10, Math.min(5000, Math.round(z1 - z0) || 270));
    if (rail && h > 200) h = 100; // eğimli merdiven korkuluğu: düz korkuluk yüksekliği
    const curtain = t === 'IFCCURTAINWALL';
    let axis = g.axis.map(p => ({ x: p[0], y: p[1] }));
    if (axis.length >= 2 && axis.length > 2) { // düz mü? (sapma < 1 cm)
      const a0 = axis[0], b0 = axis[axis.length - 1], L = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
      if (axis.every(p => Math.abs((p.x - a0.x) * (b0.y - a0.y) - (p.y - a0.y) * (b0.x - a0.x)) / L < 1)) axis = [a0, b0];
    }
    if (axis.length < 2) axis = ifcPca(g.body);
    if (!axis || axis.length < 2) { stats.skipped++; continue; }
    let th = 0;
    if (axis.length === 2 && g.body.length) { // gövdeden kalınlık ve gerçek orta çizgi
      const a0 = axis[0], b0 = axis[1], L = Math.hypot(b0.x - a0.x, b0.y - a0.y);
      if (L > 0.5) {
        const nx = -(b0.y - a0.y) / L, ny = (b0.x - a0.x) / L; let mn = Infinity, mx = -Infinity;
        for (const p of g.body) { const s = (p[0] - a0.x) * nx + (p[1] - a0.y) * ny; if (s < mn) mn = s; if (s > mx) mx = s; }
        if (mx - mn >= 0.5 && mx - mn <= 500) { th = mx - mn; const c = (mn + mx) / 2; axis = axis.map(p => ({ x: p.x + nx * c, y: p.y + ny * c })); }
      }
    }
    if (!th) th = layerThick(id);
    if (!th) th = curtain ? 10 : rail ? 6 : 20;
    th = rail ? Math.max(2, Math.min(10, Math.round(th * 2) / 2)) : Math.max(curtain ? 2 : 5, Math.min(300, Math.round(th * 2) / 2));
    const segs = [], look = looksDeep(id);
    let pairs = axis.slice(1).map((b0, k) => [axis[k], b0]);
    let rstyle = null;
    if (rail) { // korkuluk: gerçek iz (L / kırık) ve stil
      const rsg = railSegs(id); if (rsg && rsg.segs.length) { pairs = rsg.segs.map(([p, q]) => [p, q]); th = Math.max(2, Math.min(10, Math.round(rsg.t * 2) / 2)); }
      if (rail === 'railing') rstyle = ifcPick(IFC_RAIL_STYLE, nameOf(id) + ' ' + typeName(id) + ' ' + look.names) || (look.glass ? 'glass' : null);
    }
    for (const pc of rail ? [{ s: storeyOf(id, z0), z0, h }] : spanOf(id, z0, z1, h)) {
      const b = fl(pc.s);
      for (const [a0, b0] of pairs) {
        if (Math.hypot(b0.x - a0.x, b0.y - a0.y) < 1) continue;
        const w = { id: uid(), a: { x: r1(a0.x), y: r1(a0.y) }, b: { x: r1(b0.x), y: r1(b0.y) }, t: th, h: pc.h, wt: rail || (curtain ? 'curtain' : 'solid') };
        if (rstyle && rstyle !== 'bars') w.rs = rstyle;
        if (look.col && (rail || (!curtain && !ifcNeutral(look.col)))) w.color = look.col; // boya: gri / beyaz duvar varsayılan kalır
        const we = Math.round(pc.z0 - (pc.s ? pc.s.z : 0)); if (Math.abs(we) >= 3) w.elev = Math.max(-500, Math.min(500, we)); // taban kotu (kata göre)
        Object.defineProperty(w, '_z0', { value: pc.z0, enumerable: false, writable: true });
        b.walls.push(w); segs.push(w);
      }
    }
    if (curtain && segs.length) { // kayıtlar (#71): düşey IfcMember'lar duvar boyunca sayılır → mulN (varsayılan 120 cm modülden farklıysa)
      const ms = [];
      for (const c of allKids(id)) {
        if (T(c) !== 'IFCMEMBER') continue; const mb = geom(c).body; if (!mb.length) continue;
        const [m0, m1] = zr(mb); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0;
        for (const p of mb) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); cx += p[0]; cy += p[1]; }
        if (m1 - m0 > 1.5 * Math.max(x1 - x0, y1 - y0)) ms.push([cx / mb.length, cy / mb.length]); // düşey kayıt
      }
      if (ms.length) for (const w of segs) {
        const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, pos = [];
        for (const c of ms) { const sp = (c[0] - w.a.x) * ux + (c[1] - w.a.y) * uy, off = Math.abs((c[0] - w.a.x) * uy - (c[1] - w.a.y) * ux); if (off < 40 && sp > 12 && sp < L - 12) pos.push(sp); }
        pos.sort((p, q) => p - q); let n = 0, last = -Infinity; for (const sp of pos) if (sp - last > 5) { n++; last = sp; }
        if (n !== Math.max(1, Math.round(L / 120)) - 1) w.mulN = n;
      }
    }
    if (segs.length) { wallsOf.set(id, segs); if (rail) stats.railings += segs.length; else stats.walls += segs.length; } else stats.skipped++;
  }
  for (const b of bucket.values()) ifcJoinWalls(b.walls);

  /* --- Kapı / pencere / açıklık --- */
  const nearestWall = (walls, cx, cy) => {
    let best = null, bd = Infinity;
    for (const w of walls) { const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L2 = dx * dx + dy * dy || 1; const u = Math.max(0, Math.min(1, ((cx - w.a.x) * dx + (cy - w.a.y) * dy) / L2)); const d = Math.hypot(w.a.x + dx * u - cx, w.a.y + dy * u - cy); if (d < bd) { bd = d; best = w; } }
    return { w: best, d: bd };
  };
  const doorOps = fid => { // OperationType: kapının kendisinde (IFC4) ve tipinde / stilinde
    const ops = []; const a = A(fid); if (a[11] && a[11].e) ops.push(a[11].e);
    const ty = typeOf.get(fid); if (ty) { const ta = A(ty); for (const v of [ta[8], ta[10]]) if (v && v.e) ops.push(v.e); }
    return ops.join(' ');
  };
  const opTypeOf = (fid, width) => {
    if (IFC_WINDOWS.has(T(fid))) return 'window';
    const s = doorOps(fid);
    if (/SLIDING/.test(s)) return 'slide';
    if (/DOUBLE/.test(s)) return 'double';
    return width >= 150 ? 'double' : 'door';
  };
  const filled = new Set(fillOf.values());
  // Revit pencere / kapı ailelerini çoğu zaman IfcBuildingElementProxy olarak, IfcRelFillsElement olmadan verir: gövde merkezi
  // dolgusuz bir açıklığın içinde kalan proxy o açıklığın penceresi / kapısı olur (ayrıca şekil olarak eklenmez)
  const proxyFill = new Map(), usedProxy = new Set();
  {
    const cen = b => { let x = 0, y = 0, z = 0; for (const p of b) { x += p[0]; y += p[1]; z += p[2]; } return [x / b.length, y / b.length, z / b.length]; };
    const prox = (db.byType.get('IFCBUILDINGELEMENTPROXY') || []).filter(id => !railProxy.has(id) && geom(id).body.length).map(id => ({ id, c: cen(geom(id).body) }));
    for (const oid of ids(IFC_OPENINGS)) {
      if (filled.has(oid) || !prox.length) continue; const b = geom(oid).body; if (!b.length) continue;
      const [z0, z1] = zr(b); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of b) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      const oc = cen(b); let best = 0, bd = Infinity;
      for (const q of prox) {
        const c = q.c; if (usedProxy.has(q.id) || c[0] < x0 - 10 || c[0] > x1 + 10 || c[1] < y0 - 10 || c[1] > y1 + 10 || c[2] < z0 - 10 || c[2] > z1 + 10) continue;
        const dd = Math.hypot(c[0] - oc[0], c[1] - oc[1], c[2] - oc[2]); if (dd < bd) { bd = dd; best = q.id; }
      }
      if (best) { proxyFill.set(oid, best); usedProxy.add(best); }
    }
  }
  const jobs = [];
  for (const fid of ids(new Set([...IFC_DOORS, ...IFC_WINDOWS]))) jobs.push({ fid, oid: fillOf.get(fid) || 0 });
  for (const oid of ids(IFC_OPENINGS)) if (!filled.has(oid)) jobs.push({ fid: 0, oid, px: proxyFill.get(oid) || 0 });
  for (const { fid, oid, px = 0 } of jobs) {
    const host = oid ? voidHost.get(oid) : 0;
    if (oid && host && IFC_SLABS.has(T(host))) continue; // döşeme boşluğu: aşağıda
    let pts = oid ? geom(oid).body : []; if (!pts.length && fid) pts = geom(fid).body;
    if (!pts.length) { stats.skipped++; continue; }
    let cx = 0, cy = 0; for (const p of pts) { cx += p[0]; cy += p[1]; } cx /= pts.length; cy /= pts.length;
    const [z0, z1] = zr(pts);
    let cand = wallsOf.get(host);
    if (cand && cand.length > 1) { const inZ = cand.filter(w => z0 >= w._z0 - 30 && z0 < w._z0 + w.h); if (inZ.length) cand = inZ; }
    if (!cand && fid) { const cw = under(fid, IFC_WALLS); if (cw) cand = wallsOf.get(cw); } // giydirme cephenin içindeki (açıklıksız) kapı / pencere
    if (!cand) { const st = storeyOf(fid || oid, z0); cand = fl(st).walls; }
    const { w, d: dd } = nearestWall(cand, cx, cy);
    if (!w || dd > w.t / 2 + 60) { stats.skipped++; continue; }
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
    let mn = Infinity, mx = -Infinity; for (const p of pts) { const s = (p[0] - w.a.x) * ux + (p[1] - w.a.y) * uy; if (s < mn) mn = s; if (s > mx) mx = s; }
    const fa = fid ? A(fid) : [];
    let ow = mx - mn, oh = z1 - z0;
    if (!(ow > 5) && num(fa[9]) > 0) ow = num(fa[9]) * cm;
    if (!(oh > 5) && num(fa[8]) > 0) oh = num(fa[8]) * cm;
    ow = Math.max(10, Math.min(L, Math.round(ow))); oh = Math.max(10, Math.min(w.h, Math.round(oh)));
    let sill = Math.round(z0 - (w._z0 == null ? z0 : w._z0)); if (sill < 5) sill = 0;
    sill = Math.max(0, Math.min(w.h - oh, sill));
    const pxName = px ? nameOf(px) + ' ' + typeName(px) : '', pxDoor = /door|kap[ıi]/i.test(pxName), pxWin = /window|pencere/i.test(pxName);
    const type = fid ? opTypeOf(fid, ow) : px ? (pxDoor || (!pxWin && sill <= 5) ? (ow >= 150 ? 'double' : 'door') : 'window') : sill > 5 ? 'window' : 'arch';
    const d = Math.max(ow / 2, Math.min(L - ow / 2, (mn + mx) / 2));
    const st = storeyOf(fid || oid, z0), bk = [...bucket.values()].find(b => b.walls.includes(w)) || fl(st);
    // açılış yönü (#88): kapının yerel +Y ekseni = açıldığı taraf; SOL / SAĞ = +Y yönüne bakınca menteşenin tarafı (sol = yerel −X)
    let side = 1, flip = 0;
    if (fid && type !== 'window') {
      const Md = geom(fid).M, sy = Md.y[0] * -uy - Md.y[1] * ux; // plan: (X, −Y); duvar normali (−uy, ux)
      if (Math.abs(sy) > 0.3) side = sy > 0 ? 1 : -1;
      const os = doorOps(fid), lr = /LEFT/.test(os) && !/RIGHT/.test(os) ? -1 : /RIGHT/.test(os) && !/LEFT/.test(os) ? 1 : 0;
      if (lr) { const hx = (Md.x[0] * ux - Md.x[1] * uy) * lr; if (Math.abs(hx) > 0.3) flip = hx > 0 ? 1 : 0; } // menteşe b ucundaysa çevrik
    }
    const op = { id: uid(), wall: w.id, d: r1(d), w: ow, h: oh, sill, type, flip, side, open: 0 };
    if (fid || px) { // kapı / pencere malzemesi ve renkleri (#41 alanları)
      const lk = looksOf(fid || px);
      if (type !== 'window' && type !== 'arch') { const m = ifcPick(IFC_DOOR_MAT, lk.names) || (lk.glass && !lk.col ? 'glass' : null); if (m) op.mat = m; if (lk.col && m !== 'glass') op.color = lk.col; }
      else if (lk.col) op.frameCol = lk.col;
    }
    bk.ops.push(op);
    stats.ops++;
  }

  /* --- Odalar, döşemeler, döşeme boşlukları --- */
  const isFlooring = c => T(c) === 'IFCCOVERING' && ((A(c)[8] || {}).e === 'FLOORING' || ((A(typeOf.get(c) || 0)[9] || {}).e === 'FLOORING'));
  const finishOfCover = c => { const lk = looksDeep(c); return ifcPick(IFC_FINISH, nameOf(c) + ' ' + typeName(c) + ' ' + lk.names) || (lk.glass ? 'glass' : null); };
  for (const c of db.byType.get('IFCCOVERING') || []) { const sp = parent.get(c); if (sp && T(sp) === 'IFCSPACE') { let l = coverOf.get(sp); if (!l) coverOf.set(sp, l = []); if (!l.includes(c)) l.push(c); } }
  const slabVoided = new Set(); for (const [oid, host] of voidHost) if (IFC_SLABS.has(T(host))) slabVoided.add(host);
  for (const id of db.byType.get('IFCSPACE') || []) {
    const g = geom(id), pts = polyOf(g);
    if (!pts || pts.length < 3 || Math.abs(ifcArea(pts.map(p => [p.x, p.y]))) < 1000) { stats.skipped++; continue; }
    const a = A(id), b = fl(storeyOf(id, g.body.length ? zr(g.body)[0] : 0));
    const nm = String(a[7] || a[2] || '').trim() || tr('Oda ', 'Room ') + (b.rooms.length + 1);
    // zemin kaplaması (#88): özellik kümesi (FloorFinish), sonra mekâna bağlı döşeme kaplaması (IfcCovering FLOORING)
    let fin = ifcPick(IFC_FINISH, propOf(id, IFC_FLOOR_PROP));
    if (!fin) for (const c of coverOf.get(id) || []) { if (!isFlooring(c)) continue; fin = finishOfCover(c); if (fin) break; }
    b.rooms.push({ id: uid(), name: nm.slice(0, 80), color: colors[b.rooms.length % colors.length], floor: fin || 'none', pts }); stats.rooms++;
  }
  // IfcSpace'siz dışa aktarım (Revit'te "Export rooms" kapalı): duvarların çevrelediği kapalı alanlar oda olur
  for (const b of bucket.values()) {
    if (b.rooms.length || b.walls.length < 3) continue;
    for (const pts of ifcRooms(b.walls.filter(w => w.wt === 'solid' || w.wt === 'curtain'))) {
      b.rooms.push({ id: uid(), name: tr('Oda ', 'Room ') + (b.rooms.length + 1), color: colors[b.rooms.length % colors.length], floor: 'none', pts }); stats.rooms++; stats.roomsDetected++;
    }
  }
  // ilişkisiz zemin kaplamaları: merkezi hangi odanın içindeyse o odanın kaplaması
  for (const c of db.byType.get('IFCCOVERING') || []) {
    if (!isFlooring(c)) continue; const g = geom(c); if (!g.body.length) continue;
    const fin = finishOfCover(c); if (!fin) continue;
    let cx = 0, cy = 0; for (const p of g.body) { cx += p[0]; cy += p[1]; } cx /= g.body.length; cy /= g.body.length;
    const rm = fl(storeyOf(c, zr(g.body)[1])).rooms.find(r => r.floor === 'none' && ifcInPoly([cx, cy], r.pts.map(p => [p.x, p.y])));
    if (rm) rm.floor = fin;
  }
  for (const id of ids(IFC_SLABS)) {
    const a = A(id); if ((a[8] && a[8].e === 'ROOF') || under(id, STAIRISH) || under(id, ROOFISH)) continue; // çatı / merdiven sahanlığı: aşağıda
    let g = geom(id);
    if (!g.body.length) { const body = [], foot = [], holes = []; for (const c of kids.get(id) || []) { const cg = geom(c); body.push(...cg.body); foot.push(...cg.foot); holes.push(...(cg.holes || [])); } g = { body, foot, holes, axis: [] }; }
    const pts = polyOf(g); if (!pts || pts.length < 3) { stats.skipped++; continue; }
    const [z0, z1] = zr(g.body), st = storeyOf(id, z1), b = fl(st);
    // profilin / tabanın iç halkaları (#88): IfcRelVoidsElement yoksa merdiven / şaft boşluğu buradan gelir
    if (!slabVoided.has(id)) for (const hp of g.holes || []) {
      const vp = ifcCleanPoly(hp.map(p => ({ x: r1(p[0]), y: r1(p[1]) }))); if (vp.length < 3 || Math.abs(ifcArea(vp.map(p => [p.x, p.y]))) < 400) continue;
      b.voids.push({ id: uid(), name: '', type: 'shaft', pts: vp }); stats.voids++;
    }
    let off = Math.round(z1 - (st ? st.z : 0)); if (Math.abs(off) < 3) off = 0;
    const lk = looksOf(id), fin = ifcPick(IFC_FINISH, lk.names) || (lk.glass ? 'glass' : 'concrete');
    b.slabs.push({ id: uid(), name: String(a[2] || '').slice(0, 80) || tr('Döşeme ', 'Slab ') + (b.slabs.length + 1), floor: fin, color: lk.col && !ifcNeutral(lk.col) ? lk.col : null, t: Math.max(1, Math.min(200, Math.round(z1 - z0) || 20)), off: Math.max(-1000, Math.min(1000, off)), pts });
    stats.slabs++;
  }
  for (const [oid, host] of voidHost) {
    if (!IFC_SLABS.has(T(host)) || !IFC_OPENINGS.has(T(oid))) continue;
    const g = geom(oid), pts = polyOf(g); if (!pts || pts.length < 3) continue;
    const fid = [...fillOf].find(([, o]) => o === oid);
    const b = fl(storeyOf(host, g.body.length ? zr(g.body)[1] : 0));
    b.voids.push({ id: uid(), name: '', type: fid && /STAIR/.test(T(fid[0])) ? 'stair' : 'shaft', pts }); stats.voids++;
  }

  /* --- Kolonlar (yapı iskeleti) ve özel bileşenler / mobilyalar --- */
  const footOf = g => { // ince kesit (2 mm cidarlı T profil) temizlikte çökerse gövdenin dış zarfı
    let pts = polyOf(g); if ((!pts || pts.length < 3 || Math.abs(ifcArea(pts.map(p => [p.x, p.y]))) < 0.5) && g.body.length >= 3) pts = ifcHull(g.body).map(p => ({ x: r1(p[0]), y: r1(p[1]) }));
    if (!pts || pts.length < 3) return null; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } return { pts, x0, y0, x1, y1, ar: Math.abs(ifcArea(pts.map(p => [p.x, p.y]))) }; };
  // çokgen öğe: en küçük dikdörtgenin doğrultusunda (döndürülmüş eleman doğru en / boy / açı alır); pts yerel, merkez 0,0
  const polyItem = (ft, base) => {
    const rc = ifcRect(ft.pts.map(p => [p.x, p.y]));
    if (!rc) { const cx = r1((ft.x0 + ft.x1) / 2), cy = r1((ft.y0 + ft.y1) / 2); return Object.assign(base, { k: 'poly', w: Math.max(1, r1(ft.x1 - ft.x0)), d: Math.max(1, r1(ft.y1 - ft.y0)), x: cx, y: cy, rot: 0, pts: ft.pts.map(p => ({ x: r1(p.x - cx), y: r1(p.y - cy) })) }); }
    const th = rc.rot * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
    return Object.assign(base, { k: 'poly', w: Math.max(1, r1(rc.w)), d: Math.max(1, r1(rc.d)), x: r1(rc.cx), y: r1(rc.cy), rot: r1(((rc.rot % 360) + 360) % 360),
      pts: ft.pts.map(p => { const dx = p.x - rc.cx, dy = p.y - rc.cy; return { x: r1(dx * c + dy * sn), y: r1(-dx * sn + dy * c) }; }) });
  };
  const elevOf = (o, z, st) => { const el = Math.round(z - (st ? st.z : 0)); if (Math.abs(el) >= 3) o.elev = Math.max(-500, Math.min(500, el)); return o; }; // ±500 = FURN_ELEV_MAX (#61); eksi = birleşen alt seviye
  /* Bu uygulamanın kendi IFC dışa aktarımı: her eşya kendi ayarlarını FloorPlanner.Item (JSON) özelliğinde taşır. Varsa eşya
     ondan aynen kurulur (tür, ölçü, renk, merdiven / çatı / lamba alanları, parçalar); yer ve yön IFC yerleşiminden gelir, yani
     başka bir programda taşınan eşya yeni yerinde açılır. Yoksa (Revit, ArchiCAD …) aşağıdaki gövdeden tanıma çalışır.
     Değerler dosyadan gelir: tırnak / < > / ` atılır, prototip anahtarları düşer, derinlik ve boyut sınırlı. */
  const fpDone = new Set(), FP_DROP = new Set(['id', 'x', 'y', 'rot', 'elev', 'layer', 'grp', 'lock', '__proto__', 'constructor', 'prototype']);
  const fpClean = (v, d) => {
    if (d > 8) return undefined;
    if (typeof v === 'string') return v.replace(/["<>`]/g, '').slice(0, 4000);
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v === 'boolean' || v === null) return v;
    if (Array.isArray(v)) return v.slice(0, 5000).map(x => fpClean(x, d + 1)).filter(x => x !== undefined);
    if (typeof v !== 'object') return undefined;
    const o = {}; for (const k of Object.keys(v)) { if (d === 0 ? FP_DROP.has(k) : k === '__proto__' || k === 'constructor' || k === 'prototype') continue; const c = fpClean(v[k], d + 1); if (c !== undefined) o[k.replace(/["<>`]/g, '')] = c; }
    return o;
  };
  for (const id of psets.keys()) {
    const js = propOf(id, /^FloorPlannerItem$/); if (!js) continue;
    let o; try { o = fpClean(JSON.parse(js), 0); } catch (e) { continue; }
    if (!o || Array.isArray(o) || typeof o.type !== 'string' || !o.type || !['w', 'd', 'h'].every(k => +o[k] > 0 && +o[k] <= 1e5)) continue;
    const M = place(R(A(id)[5])), c = toPlan(M.o), th = Math.atan2(-M.x[1], M.x[0]) * 180 / Math.PI, st = storeyOf(id, c[2]);
    o.id = uid(); o.x = r1(c[0]); o.y = r1(c[1]); o.rot = r1((((th % 360) + 360) % 360) % 360);
    const el = Math.round(c[2] - (st ? st.z : 0)); if (el) o.elev = Math.max(-500, Math.min(500, el)); // serbest döşeme payı aşağıda düşülür
    if (typeof o.name !== 'string' || !o.name) o.name = nameOf(id) || o.type;
    fl(st).furn.push(o); fpDone.add(id);
    const k = o.k === 'stairs' ? 'stairs' : o.k === 'ramp' ? 'ramps' : o.k === 'roof' ? 'roofs' : 'components'; stats[k] = (stats[k] || 0) + 1;
    if (opts.catalog && opts.catalog[o.type]) stats.matched++;
  }
  // gövdesi FloorPlanner eşyasının içinde kalan parçalar (montaj çocukları) ayrıca gelmez
  const fpUnder = id => { for (let p = parent.get(id), k = 0; p && k < 30; p = parent.get(p), k++) if (fpDone.has(p)) return true; return false; };
  for (const id of ids(IFC_COLUMNS)) {
    if (fpDone.has(id) || fpUnder(id)) continue;
    const g = geom(id), ft = g.body.length ? footOf(g) : null; if (!ft || ft.ar < 0.5) { stats.skipped++; continue; }
    const [z0, z1] = zr(g.body), h0 = Math.max(10, Math.min(5000, Math.round(z1 - z0)));
    const rc = ifcRect(ft.pts.map(p => [p.x, p.y])), nm = nameOf(id).slice(0, 80);
    const round = !!rc && ft.pts.length >= 8 && Math.abs(rc.w - rc.d) <= Math.max(1, rc.w * 0.04) && ft.ar / (Math.PI * rc.w * rc.d / 4) > 0.9;
    const rect = !round && !!rc && ft.ar / (rc.w * rc.d) > 0.95;
    for (const pc of spanOf(id, z0, z1, h0)) {
      const base = { id: uid(), type: round ? 'column' : 'colSq', name: nm || tr(round ? 'Kolon' : 'Kare Kolon', round ? 'Round Column' : 'Square Column'), icon: '', h: pc.h, color: looksOf(id).col || '#64748b', label: '' };
      const o = round || rect ? Object.assign(base, { k: round ? 'round' : 'rect', w: r1(rc.w), d: r1(rc.d), x: r1(rc.cx), y: r1(rc.cy), rot: round ? 0 : r1(rc.rot) }) : polyItem(ft, Object.assign(base, { type: 'shape', icon: '⬡' }));
      fl(pc.s).furn.push(elevOf(o, pc.z0, pc.s)); stats.columns++;
    }
  }
  // bileşenin ayrı katıları (eşlenen öğeler açılır; montajın parçaları dahil): her biri { pts (plan, cm), st (stil) }
  const leavesOf = pid => {
    const out = [];
    const one = id => {
      const a = A(id), M = place(R(a[5]));
      const go = (it, m, d, sty) => {
        if (!it || d > 5) return; const st0 = itemStyle.get(it) || sty;
        if (T(it) === 'IFCMAPPEDITEM') { const ia = A(it), src = A(R(ia[0])), mm = mul(mul(m, place(R(ia[1]))), place(R(src[0]))); for (const x of A(R(src[1]))[3] || []) go(R(x), mm, d + 1, st0); return; }
        const pts = []; solid(it, m, pts, null); if (pts.length >= 3) out.push({ pts: pts.map(toPlan), st: st0 || null });
      };
      for (const rv of R(a[6]) ? A(R(a[6]))[2] || [] : []) { const ra = A(R(rv)), ident = String(ra[1] || '').toLowerCase(); if (ident && ident !== 'body' && ident !== 'facetation' && ident !== 'mappedrepresentation') continue; for (const it of ra[3] || []) go(R(it), M, 0, null); }
      for (const c of kids.get(id) || []) one(c);
    };
    one(pid); return out;
  };
  // birden çok katı → tek öğe, katı başına bir parça (kutu; dikdörtgen olmayan taban → extrude): ayrı katlardaki bantlar tek dev blok olmaz
  const partsItem = (lv, base, st) => {
    const all = lv.flatMap(l => l.pts), rc = ifcRect(all.map(p => [p[0], p[1]])); if (!rc) return null;
    const [z0, z1] = zr(all), th = rc.rot * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
    const loc = (x, y) => { const dx = x - rc.cx, dy = y - rc.cy; return { x: dx * c + dy * sn, y: -dx * sn + dy * c }; };
    const parts = [];
    for (const l of lv) {
      const lr = ifcRect(l.pts.map(p => [p[0], p[1]])); if (!lr) continue;
      const [lz0, lz1] = zr(l.pts), hl = ifcHull(l.pts), ar = Math.abs(ifcArea(hl)), q = { type: 'box', z: r1(lz0 - z0), h: Math.max(0.5, r1(lz1 - lz0)) };
      if (lr.w * lr.d < 1e-6 || ar / (lr.w * lr.d) > 0.9) { const lc = loc(lr.cx, lr.cy); Object.assign(q, { x: r1(lc.x), y: r1(lc.y), w: Math.max(0.5, r1(lr.w)), d: Math.max(0.5, r1(lr.d)) }); const rr = r1((((lr.rot - rc.rot) % 360) + 360) % 360); if (rr) q.rot = rr; }
      else { // dikdörtgen olmayan: dış zarf yükseltilir
        const lp = hl.map(p => loc(p[0], p[1])); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of lp) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; Object.assign(q, { type: 'extrude', x: r1(cx), y: r1(cy), w: r1(x1 - x0), d: r1(y1 - y0), pts: lp.map(p => ({ x: r1(p.x - cx), y: r1(p.y - cy) })) });
      }
      if (l.st && l.st.col) q.color = l.st.col;
      if (l.st && l.st.tr >= 0.5) q.mat = 'glass';
      parts.push(q);
    }
    if (parts.length < 2) return null;
    const w = Math.max(1, r1(rc.w)), d = Math.max(1, r1(rc.d)), h = Math.max(1, Math.round(z1 - z0));
    return elevOf(Object.assign(base, { k: 'rect', w, d, h, x: r1(rc.cx), y: r1(rc.cy), rot: r1(((rc.rot % 360) + 360) % 360), parts, pbase: { w, d, h }, partsV: 1 }), z0, st); // partsV = PARTS_V
  };
  // katalog eşleme (#88): ad / tip / PredefinedType sözcükleri → katalog öğesi; sofa / bed / table boyuta göre çeşitlenir
  const catFor = (id, ft) => {
    if (!cat) return null;
    const en = [...A(id), ...A(typeOf.get(id) || 0)].filter(v => v && v.e && !/^(NOTDEFINED|USERDEFINED)$/.test(v.e)).map(v => v.e).join(' ');
    let key = ifcCatKey(nameOf(id) + ' ' + typeName(id) + ' ' + String(A(id)[4] || '') + ' ' + en); if (!key && T(id) === 'IFCLIGHTFIXTURE') key = 'lampCeil'; if (!key) return null; // tanınmayan armatür: tavan lambası
    const rc = ifcRect(ft.pts.map(p => [p.x, p.y])) || { w: ft.x1 - ft.x0, d: ft.y1 - ft.y0 }, lg = Math.max(rc.w, rc.d), sh = Math.min(rc.w, rc.d);
    const round = ft.pts.length >= 8 && Math.abs(rc.w - rc.d) <= Math.max(2, rc.w * 0.06) && ft.ar / (Math.PI * rc.w * rc.d / 4) > 0.9;
    if (key === 'sofa') key = lg >= 190 ? 'sofa3' : lg >= 130 ? 'sofa2' : 'armchair';
    else if (key === 'bed') key = sh >= 170 && cat.bedK ? 'bedK' : sh >= 125 ? 'bed2' : 'bed1';
    else if (key === 'table') key = round ? 'tableR' : lg >= 170 ? 'table6' : 'table4';
    return cat[key] || null;
  };
  // katalog öğesi: yön ürünün yerleşim ekseninden (IFC +Y = arka = uygulamada yerel −y), ölçüler gövdenin o eksendeki uzanımı
  const catItem = (id, g, def, z0, z1, st) => {
    const th = Math.atan2(-g.M.x[1], g.M.x[0]), c = Math.cos(th), sn = Math.sin(th); let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of g.body) { const s1 = p[0] * c + p[1] * sn, s2 = -p[0] * sn + p[1] * c; a0 = Math.min(a0, s1); a1 = Math.max(a1, s1); b0 = Math.min(b0, s2); b1 = Math.max(b1, s2); }
    let w = a1 - a0, d = b1 - b0, sm = (a0 + a1) / 2, tm = (b0 + b1) / 2, x = sm * c - tm * sn, y = sm * sn + tm * c, rot = th * 180 / Math.PI;
    const rc = ifcRect(g.body.map(p => [p[0], p[1]]));
    if (rc && w * d > rc.w * rc.d * 1.15) { w = rc.w; d = rc.d; x = rc.cx; y = rc.cy; rot = rc.rot; } // yerleşim ekseni gövdeyle hizalı değil: en küçük dikdörtgen
    if ((w < d) !== (def.w < def.d) && Math.max(w, d) > Math.min(w, d) * 1.25 && Math.max(def.w, def.d) > Math.min(def.w, def.d) * 1.25) { [w, d] = [d, w]; rot += 90; } // uzun kenar katalogdaki uzun kenara
    const lk = looksDeep(id);
    return elevOf({ id: uid(), type: def.id, name: (nameOf(id) || tr(def.name, def.en || def.name)).slice(0, 80), icon: def.icon, k: def.k, w: Math.max(5, r1(w)), d: Math.max(5, r1(d)), h: Math.max(1, Math.min(5000, Math.round(z1 - z0))),
      color: lk.col && !ifcNeutral(lk.col) ? lk.col : def.color, x: r1(x), y: r1(y), rot: r1(((rot % 360) + 360) % 360), label: '' }, z0, st);
  };
  const compIds = ids(IFC_COMPONENTS), compSet = new Set(compIds);
  for (const id of compIds) {
    if (fpDone.has(id) || fpUnder(id)) continue;
    let up = false; for (let p = parent.get(id), k = 0; p && k < 30; p = parent.get(p), k++) if (compSet.has(p)) { up = true; break; }
    if (up || railProxy.has(id) || usedProxy.has(id) || under(id, STAIRISH) || under(id, ROOFISH)) continue; // usedProxy: açıklığın penceresi / kapısı oldu // montajın parçası (montaj tek şekil gelir) ya da korkuluk (duvar olarak geldi)
    let g = geom(id);
    if (!g.body.length) { const body = [], foot = []; for (const c of kids.get(id) || []) { const cg = geom(c); body.push(...cg.body); foot.push(...cg.foot); } g = { body, foot, axis: [] }; }
    const ft = g.body.length ? footOf(g) : null; if (!ft || ft.ar < 0.5 || ft.ar > 4e6) { stats.skipped++; continue; } // ince profiller (5 cm T) de gelir
    const [z0, z1] = zr(g.body), st = storeyOf(id, z0), t = T(id), furnish = t !== 'IFCBUILDINGELEMENTPROXY' && t !== 'IFCELEMENTASSEMBLY';
    const nm = nameOf(id);
    const def = furnish ? catFor(id, ft) : null; // özel mimari elemanlar (proxy / montaj) şekil olarak kalır
    if (def) { fl(st).furn.push(catItem(id, g, def, z0, z1, st)); stats.components++; stats.matched++; continue; }
    if (t === 'IFCFLOWTERMINAL') { stats.skipped++; continue; } // tanınmayan tesisat ucu (menfez, sprinkler …) plana eklenmez
    const base = { id: uid(), type: 'shape', name: (nm || tr('Bileşen', 'Component')).slice(0, 80), icon: '⬡', h: Math.max(1, Math.min(5000, Math.round(z1 - z0))), color: looksDeep(id).col || (furnish ? '#bcaaa4' : '#94a3b8'), label: '' };
    const lv = leavesOf(id), multi = lv.length >= 2 && lv.length <= 256 ? partsItem(lv, base, st) : null; // en çok PARTS_MAX parça
    fl(st).furn.push(multi || elevOf(polyItem(ft, base), z0, st)); stats.components++;
  }

  /* --- Çatılar: IfcRoof (+ parçaları) ve ROOF tipli döşemeler → yüzleriyle 'roof' öğesi --- */
  const roofIds = ids(new Set(['IFCROOF'])).filter(id => !under(id, ROOFISH));
  for (const id of ids(IFC_SLABS)) { const a = A(id); if (a[8] && a[8].e === 'ROOF' && !under(id, ROOFISH)) roofIds.push(id); }
  for (const id of roofIds) {
    if (fpDone.has(id) || fpUnder(id)) continue;
    let faces = facesOf(id); if (!faces.length) for (const c of allKids(id)) faces.push(...facesOf(c));
    let g = geom(id); if (!g.body.length) { const body = []; for (const c of allKids(id)) body.push(...geom(c).body); g = { body, foot: [], axis: [] }; }
    const pts = faces.length ? faces.flat() : g.body; if (pts.length < 3) { stats.skipped++; continue; }
    const [z0, z1] = zr(pts), st = storeyOf(id, z0);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    if (x1 - x0 < 1 || y1 - y0 < 1) { stats.skipped++; continue; }
    const cx = r1((x0 + x1) / 2), cy = r1((y0 + y1) / 2);
    if (faces.length > IFC_ROOF_MAX_FACES || !faces.length) { // çok karmaşık: taban izinin dışbükey zarfı, kalınlık = yükseklik
      const hl = ifcHull(pts), zt = z1 - z0; faces = [hl.map(p => [p[0], p[1], z0]).reverse(), hl.map(p => [p[0], p[1], z1])];
      for (let i = 0; i < hl.length; i++) { const j = (i + 1) % hl.length; faces.push([[hl[i][0], hl[i][1], z0], [hl[j][0], hl[j][1], z0], [hl[j][0], hl[j][1], z0 + zt], [hl[i][0], hl[i][1], z0 + zt]]); }
    }
    const h = Math.max(1, Math.round(z1 - z0)), w = r1(x1 - x0), d = r1(y1 - y0);
    const o = { id: uid(), type: 'roof', name: (nameOf(id) || tr('Çatı', 'Roof')).slice(0, 80), icon: '', k: 'roof', w, d, h, color: looksDeep(id).col || '#b45309', x: cx, y: cy, rot: 0, label: '',
      faces: faces.map(f => f.map(p => [r1(p[0] - cx), r1(p[1] - cy), r1(p[2] - z0)])), fbase: { w, d, h } };
    fl(st).furn.push(elevOf(o, z0, st)); stats.roofs++;
  }

  /* --- Merdivenler: IfcStair (kolları / sahanlıkları dahil) → parametrik merdiven (k: 'stairs') --- */
  // kolun çıkış yönü: alçak uçtan yükseğe (merdiven ve rampa). Revit kolda yön vermez (yerleşim ekseni yok, yürüme çizgisi yok),
  // yön gövdeden çıkar: noktalara z = a·x + b·y düzlemi oturtulur, eğim (a, b) en dik çıkan dikdörtgen kenarını seçer. Kısa kollar
  // (3 rıht: 55 cm koşu, 255 cm genişlik) böylece enine dönmez; eğim yoksa (tek basamak) eski kural: uzun eksen boyunca.
  const climb = pts => {
    const rc = ifcRect(pts.map(p => [p[0], p[1]])); if (!rc) return null;
    const th = rc.rot * Math.PI / 180; let ux = Math.cos(th), uy = Math.sin(th);
    let mx = 0, my = 0, mz = 0; for (const p of pts) { mx += p[0]; my += p[1]; mz += p[2]; } mx /= pts.length; my /= pts.length; mz /= pts.length;
    let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
    for (const p of pts) { const x = p[0] - mx, y = p[1] - my, z = p[2] - mz; sxx += x * x; sxy += x * y; syy += y * y; sxz += x * z; syz += y * z; }
    const det = sxx * syy - sxy * sxy, ga = det ? (sxz * syy - syz * sxy) / det : 0, gb = det ? (syz * sxx - sxz * sxy) / det : 0;
    const g1 = ga * ux + gb * uy, g2 = -ga * uy + gb * ux; // eğimin dikdörtgen eksenlerindeki bileşenleri
    if (Math.max(Math.abs(g1), Math.abs(g2)) >= 0.05) return Math.abs(g1) >= Math.abs(g2) ? (g1 > 0 ? { x: ux, y: uy } : { x: -ux, y: -uy }) : (g2 > 0 ? { x: -uy, y: ux } : { x: uy, y: -ux });
    if (rc.d > rc.w) [ux, uy] = [-uy, ux];
    let sa = 0, na = 0, sb = 0, nb = 0; for (const p of pts) { const t = (p[0] - rc.cx) * ux + (p[1] - rc.cy) * uy; if (t < 0) { sa += p[2]; na++; } else { sb += p[2]; nb++; } }
    return na && nb && sa / na > sb / nb ? { x: -ux, y: -uy } : { x: ux, y: uy };
  };
  // yerel çerçeve: −y = çıkış yönü u (furn rot: ekranda saat yönü); w / d / merkez bu çerçevedeki uzanımlar
  const frameOf = (body, u) => {
    const ex = { x: -u.y, y: u.x }, ey = { x: -u.x, y: -u.y }; let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of body) { const s1 = p[0] * ex.x + p[1] * ex.y, s2 = p[0] * ey.x + p[1] * ey.y; a0 = Math.min(a0, s1); a1 = Math.max(a1, s1); b0 = Math.min(b0, s2); b1 = Math.max(b1, s2); }
    const sm = (a0 + a1) / 2, tm = (b0 + b1) / 2, rot = Math.atan2(u.x, -u.y) * 180 / Math.PI;
    return { ex, ey, b0, b1, w: a1 - a0, d: b1 - b0, x: r1(sm * ex.x + tm * ey.x), y: r1(sm * ex.y + tm * ey.y), rot: r1(((rot % 360) + 360) % 360) };
  };
  // merdiven / rampa korkulukları: çıkış yönüne göre hangi yanda (sağ = yerel +x) ve stil (cam / halat / parapet)
  const railInfo = (sid, fr) => {
    const rails = railsOfStair.get(sid) || []; let L = false, Rr = false; const names = [];
    for (const rid of rails) {
      const b = geom(rid).body; if (!b.length) continue; let cx = 0, cy = 0; for (const p of b) { cx += p[0]; cy += p[1]; } cx /= b.length; cy /= b.length;
      const lx = (cx - fr.x) * fr.ex.x + (cy - fr.y) * fr.ex.y; if (lx >= 0) Rr = true; else L = true;
      names.push(nameOf(rid), typeName(rid), looksDeep(rid).names, looksDeep(rid).glass ? 'glass' : '');
    }
    const side = L && Rr ? 'both' : Rr ? 'right' : L ? 'left' : 'none', rs = rails.length ? ifcPick(IFC_RAIL_STYLE, names.join(' ')) : null;
    return { side, rs: rs && rs !== 'bars' ? rs : null };
  };
  const stairIds = ids(new Set(['IFCSTAIR'])).filter(id => !under(id, STAIRISH));
  for (const id of ids(new Set(['IFCSTAIRFLIGHT']))) if (!under(id, STAIRISH)) stairIds.push(id);
  for (const id of stairIds) {
    if (fpDone.has(id) || fpUnder(id)) continue;
    const parts = [id, ...allKids(id)], body = [];
    for (const c of parts) body.push(...geom(c).body);
    if (body.length < 3) { stats.skipped++; continue; }
    const [z0, z1] = zr(body), st = storeyOf(id, z0), H = Math.max(20, Math.round(z1 - z0));
    // kolların çıkış yönleri: uzun eksen boyunca alçak uçtan yükseğe
    const flights = parts.filter(c => T(c) === 'IFCSTAIRFLIGHT');
    const dirs = flights.map(c => ({ c, z: zr(geom(c).body.length ? geom(c).body : [[0, 0, Infinity]])[0], u: geom(c).body.length >= 3 ? climb(geom(c).body) : null })).filter(f => f.u).sort((p, q) => p.z - q.z);
    const u = (dirs[0] && dirs[0].u) || climb(body) || { x: 0, y: -1 };
    const shape = String(((A(id)[8] || {}).e) || '');
    let type = /SPIRAL/.test(shape) ? 'spiral' : /CURVED/.test(shape) ? 'curve' : /HALF_WINDING|TWO_QUARTER_WINDING/.test(shape) ? 'uw' : /QUARTER_WINDING/.test(shape) ? 'lw' : /HALF_TURN|U_SHAPED|TWO_QUARTER/.test(shape) ? 'u' : /QUARTER|L_SHAPED/.test(shape) ? 'l' : /STRAIGHT/.test(shape) ? 'straight' : '';
    if (!type && dirs.length >= 2) { const v = dirs[dirs.length - 1].u, dt = u.x * v.x + u.y * v.y; type = dt < -0.7 ? 'u' : dt < 0.7 ? 'l' : 'straight'; }
    if (!type) type = 'straight';
    const fr = frameOf(body, u); // −y = ilk kolun çıkış yönü
    let risers = 0; for (const c of flights) { const n = +A(c)[8]; if (n > 0) risers += n; }
    const o = { id: uid(), type: 'stairs', name: (nameOf(id) || tr('Merdiven', 'Stairs')).slice(0, 80), icon: '🪜', k: 'stairs', w: Math.max(40, r1(fr.w)), d: Math.max(40, r1(fr.d)), h: H, color: looksDeep(id).col || '#e2e8f0',
      x: fr.x, y: fr.y, rot: fr.rot, label: '',
      stepN: Math.max(2, Math.min(60, risers || Math.round(H / 17.5))), stairType: type, railing: 'none' };
    { const ri = railInfo(id, fr); o.railing = ri.side; if (ri.rs) o.rs = ri.rs; }
    if (type === 'spiral') { o.w = o.d = Math.max(o.w, o.d); }
    fl(st).furn.push(elevOf(o, z0, st)); stats.stairs++;
  }

  /* --- Rampalar: IfcRamp / IfcRampFlight → parametrik rampa (k: 'ramp'); her kol ayrı rampa (uygulama rampası düz) --- */
  const rampIds = ids(new Set(['IFCRAMP'])).filter(id => !under(id, STAIRISH));
  for (const id of ids(new Set(['IFCRAMPFLIGHT']))) if (!under(id, STAIRISH)) rampIds.push(id);
  for (const id of rampIds) {
    if (fpDone.has(id) || fpUnder(id)) continue;
    const fls = T(id) === 'IFCRAMP' ? allKids(id).filter(c => T(c) === 'IFCRAMPFLIGHT') : [];
    const runs = fls.length ? fls.map(c => ({ c, body: geom(c).body })) : [{ c: id, body: [id, ...allKids(id)].flatMap(c => geom(c).body) }];
    const nm = nameOf(id);
    for (const { c, body } of runs) {
      if (body.length < 3) { stats.skipped++; continue; }
      const fr = frameOf(body, climb(body) || { x: 0, y: -1 }), { ey, b0, b1 } = fr;
      // yükselme = üst yüzeyin iki uç arasındaki farkı (plaka kalınlığı sayılmaz); alt uç ey ekseninde büyük taraf
      const L = b1 - b0 || 1; let zLo = -Infinity, zHi = -Infinity;
      for (const p of body) { const s2 = p[0] * ey.x + p[1] * ey.y; if (s2 > b1 - L * 0.1) zLo = Math.max(zLo, p[2]); if (s2 < b0 + L * 0.1) zHi = Math.max(zHi, p[2]); }
      const [z0, z1] = zr(body); if (!isFinite(zLo)) zLo = z0; if (!isFinite(zHi)) zHi = z1;
      const st = storeyOf(c, zLo), w = Math.max(40, r1(fr.w));
      const label = nm + ' ' + (c !== id ? nameOf(c) : '') + ' ' + typeName(id);
      const o = { id: uid(), type: 'ramp', name: (nameOf(c) || nm || tr('Rampa', 'Ramp')).slice(0, 80), icon: '♿', k: 'ramp', w, d: Math.max(50, r1(L)), h: Math.max(1, Math.round(zHi - zLo)), color: looksDeep(c).col || looksDeep(id).col || '#d6d3d1',
        x: fr.x, y: fr.y, rot: fr.rot, label: '',
        rampType: ifcWords(label).some(x => /^(car|cars|vehicle|garage|garaj|parking|otopark|araç|arac)$/.test(x)) || w >= 250 ? 'vehicle' : 'accessible', railing: 'none' };
      { const ri = railInfo(id, fr); o.railing = ri.side; if (ri.rs) o.rs = ri.rs; }
      fl(st).furn.push(elevOf(o, zLo, st)); stats.ramps++;
    }
  }

  /* --- Kat listesi, ortak öteleme, kat yükseklikleri --- */
  let floors = [];
  const ordered = storeys.map(s => bucket.get(s.id)).filter(Boolean); if (bucket.has(0)) ordered.unshift(bucket.get(0));
  for (const b of ordered) {
    if (!b.walls.length && !b.rooms.length && !b.slabs.length && !b.furn.length) continue;
    floors.push({ b, f: { id: uid(), name: (b.s && b.s.name) || tr('Kat ', 'Floor ') + (floors.length + 1), walls: b.walls, ops: b.ops, furn: b.furn, rooms: b.rooms, slabs: b.slabs, voids: b.voids, sections: [], dims: [], texts: [], sketches: [], groups: [], slabFloor: 'none', slabColor: null } });
  }
  if (!floors.length) throw new Error('no walls, rooms or slabs found in the IFC file');
  let mnx = Infinity, mny = Infinity;
  const eachPt = fn => { for (const { f } of floors) { for (const w of f.walls) { fn(w.a); fn(w.b); } for (const k of ['rooms', 'slabs', 'voids']) for (const o of f[k]) o.pts.forEach(fn); for (const o of f.furn) fn(o); } };
  // döndürülmüş model (#88: ortak koordinat / gerçek kuzey): baskın duvar doğrultusu plan eksenlerine hizalanır
  if (opts.align !== false) {
    let sC = 0, sS = 0, sL = 0;
    for (const { f } of floors) for (const w of f.walls) { if (w.wt !== 'solid' && w.wt !== 'curtain') continue; const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L = Math.hypot(dx, dy), th = Math.atan2(dy, dx) * 4; sC += L * Math.cos(th); sS += L * Math.sin(th); sL += L; }
    const ang = sL ? Math.atan2(sS, sC) / 4 : 0, deg = ang * 180 / Math.PI;
    if (sL && Math.hypot(sC, sS) / sL > 0.6 && Math.abs(deg) >= 0.5) {
      const c = Math.cos(-ang), sn = Math.sin(-ang);
      eachPt(p => { const x = p.x, y = p.y; p.x = x * c - y * sn; p.y = x * sn + y * c; });
      for (const { f } of floors) for (const o of f.furn) o.rot = r1((((o.rot || 0) - deg) % 360 + 360) % 360);
      stats.rotated = r1(deg);
    }
  }
  eachPt(p => { mnx = Math.min(mnx, p.x); mny = Math.min(mny, p.y); });
  const sx = Math.floor(mnx / 100) * 100, sy = Math.floor(mny / 100) * 100;
  eachPt(p => { p.x = r1(p.x - sx); p.y = r1(p.y - sy); });
  const hs = []; for (const { f } of floors) for (const w of f.walls) if (w.wt === 'solid') hs.push(w.h);
  hs.sort((p, q) => p - q);
  const wallH = Math.max(100, Math.min(3000, hs.length ? hs[hs.length >> 1] : 270));
  const ts = new Map(); for (const { f } of floors) for (const w of f.walls) if (w.wt === 'solid') ts.set(w.t, (ts.get(w.t) || 0) + 1);
  const wallT = [...ts].sort((p, q) => q[1] - p[1])[0]?.[0] || 20;
  floors.forEach(({ b, f }, k) => {
    const nx = floors[k + 1]; if (!b.s || !nx || !nx.b.s) return;
    const fh = Math.round(nx.b.s.z - b.s.z - 20);
    if (fh >= 100 && fh <= 3000 && fh !== wallH) f.wallH = fh;
  });
  // bodrum katlı model: zemin altındaki kat varsa her kat gerçek kotunu alır (Floor.lvl, ±0 = zemin); yoksa eskisi gibi dizilir
  if (floors.some(({ b }) => b.s && b.s.z < -50)) floors.forEach(({ b, f }) => { if (b.s && Number.isFinite(b.s.z)) f.lvl = Math.round(b.s.z); });
  /* Eşya kotu, altındaki serbest döşemeye göre: IFC'deki kot kata göre mutlaktır, uygulama ise eşyayı (3B, kesit, IFC / Revit
     dışa aktarımı) merkezinin altındaki son döşemenin off'u kadar zaten yükseltir — 45 cm yükseltilmiş döşemede eşya 90 cm'de
     yüzüyordu, tavana asılı sarkıt bir üst kata taşıyordu. Aynı kural: dizideki son içeren döşeme. */
  for (const { f } of floors) for (const o of f.furn) {
    let off = 0; for (let i = f.slabs.length - 1; i >= 0; i--) if (ifcInPoly([o.x, o.y], f.slabs[i].pts.map(p => [p.x, p.y]))) { off = +f.slabs[i].off || 0; break; }
    if (!off) continue;
    const e = r1((+o.elev || 0) - off); if (Math.abs(e) < 1) delete o.elev; else o.elev = Math.max(-500, Math.min(500, e));
  }
  /* Kendi döşemesi olan kat (odalarının çoğu IFC döşemesinin üstünde): uygulamanın otomatik döşemesi kapanır (Floor.noSlab),
     yoksa 3B'de ve dışa aktarımda iki döşeme üst üste biner. Odası yoksa döşeme alanı duvar kutusunun yarısını geçmeli. */
  for (const { f } of floors) {
    if (!f.slabs.length) continue;
    const sp = f.slabs.map(s => s.pts.map(p => [p.x, p.y])), on = q => sp.some(s => ifcInPoly(q, s));
    const rc = f.rooms.map(r => { let x = 0, y = 0; for (const p of r.pts) { x += p.x; y += p.y; } return [x / r.pts.length, y / r.pts.length]; });
    let cover;
    if (rc.length) cover = rc.filter(on).length / rc.length >= 0.6;
    else {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const w of f.walls) for (const p of [w.a, w.b]) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      cover = x1 > x0 && sp.reduce((s, q) => s + Math.abs(ifcArea(q)), 0) >= 0.5 * (x1 - x0) * (y1 - y0);
    }
    if (cover) f.noSlab = true;
  }
  stats.floors = floors.length; stats.levelsMerged = merged;
  const pa = proj ? A(proj) : [];
  const nm = String(pa[5] || pa[2] || '').trim();
  const name = (!nm || /^(project name|proje ad[ıi]|default)$/i.test(nm) ? String(opts.name || 'IFC') : nm).slice(0, 80);
  return { project: { v: 2, name, grid: 10, gridType: 'square', wallT, wallH, bg: null, lib: { shapes: [] }, textures: [], floors: floors.map(x => x.f) }, stats };
}
const ifcArea = pts => { let s = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
// Düzlem dışbükey zarf (Andrew), [x, y] dizisi döner
function ifcHull(pts) {
  const p = pts.map(q => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// Eksen bilgisi olmayan duvar: dışbükey zarfın en küçük alanlı dikdörtgeni, uzun kenarı boyunca orta çizgi
function ifcPca(pts) {
  const rc = ifcRect(pts); if (!rc) return null;
  const L = Math.max(rc.w, rc.d); if (L < 1) return null;
  const th = rc.rot * Math.PI / 180; let ux = Math.cos(th), uy = Math.sin(th); if (rc.d > rc.w) [ux, uy] = [-uy, ux]; // uzun kenar = duvar doğrultusu
  return [{ x: rc.cx - ux * L / 2, y: rc.cy - uy * L / 2 }, { x: rc.cx + ux * L / 2, y: rc.cy + uy * L / 2 }];
}
// En küçük alanlı dikdörtgen: { cx, cy, w, d, rot } (rot: derece, -45..45; w doğrultusu rot yönünde) — kolon kesitleri için
function ifcRect(pts) {
  const h = ifcHull(pts); if (h.length < 2) return null;
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const p = h[i], q = h[(i + 1) % h.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1e-6) continue;
    const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L; let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const r of h) { const s = r[0] * ux + r[1] * uy, t = -r[0] * uy + r[1] * ux; a0 = Math.min(a0, s); a1 = Math.max(a1, s); b0 = Math.min(b0, t); b1 = Math.max(b1, t); }
    const ar = (a1 - a0) * (b1 - b0); if (!best || ar < best.ar - 1e-9) best = { ar, ux, uy, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uy, a0, a1, b0, b1 } = best;
  const sc = (a0 + a1) / 2, tc = (b0 + b1) / 2, cx = ux * sc - uy * tc, cy = uy * sc + ux * tc;
  let w = a1 - a0, d = b1 - b0, rot = Math.atan2(uy, ux) * 180 / Math.PI;
  while (rot > 45) { rot -= 90; [w, d] = [d, w]; }
  while (rot <= -45) { rot += 90; [w, d] = [d, w]; }
  return { cx, cy, w, d, rot: Math.abs(rot) < 0.05 ? 0 : rot };
}
// Yinelenen ve aynı doğrultudaki köşeleri atar
function ifcCleanPoly(pts) {
  let out = [];
  for (const p of pts) { const l = out[out.length - 1]; if (!l || Math.hypot(l.x - p.x, l.y - p.y) > 0.5) out.push(p); }
  if (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= 0.5) out.pop();
  for (let ch = true; ch && out.length > 3;) {
    ch = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const L = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      if (Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / L < 0.5) { out.splice(i, 1); ch = true; break; }
    }
  }
  return out;
}
// Köşe ve T birleşimleri: yakın uçları iki duvarın orta çizgilerinin kesişimine taşır (wallJoints ≤ 1 cm uçları birleştirir)
function ifcJoinWalls(walls) {
  const ends = []; for (const w of walls) ends.push({ w, k: 'a' }, { w, k: 'b' });
  const dirOf = w => { const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1; return { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L, L }; };
  const meet = (w1, w2) => { // iki doğrunun kesişimi
    const d1 = dirOf(w1), d2 = dirOf(w2), den = d1.x * d2.y - d1.y * d2.x;
    if (Math.abs(den) < 0.1) return null;
    const t = ((w2.a.x - w1.a.x) * d2.y - (w2.a.y - w1.a.y) * d2.x) / den;
    return { x: w1.a.x + d1.x * t, y: w1.a.y + d1.y * t };
  };
  const done = new Set(), r1 = v => Math.round(v * 10) / 10;
  for (let i = 0; i < ends.length; i++) {
    const e1 = ends[i]; if (done.has(e1)) continue;
    const p1 = e1.w[e1.k]; let best = null, bd = Infinity;
    for (let j = 0; j < ends.length; j++) {
      const e2 = ends[j]; if (e2.w === e1.w || done.has(e2)) continue;
      const p2 = e2.w[e2.k], d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      if (d < bd) { bd = d; best = e2; }
    }
    if (best && bd < Math.max(e1.w.t, best.w.t) * 0.75 + 1) {
      const X = meet(e1.w, best.w), tol = Math.max(e1.w.t, best.w.t) * 1.5 + 1;
      const p2 = best.w[best.k];
      if (X && Math.hypot(X.x - p1.x, X.y - p1.y) < tol && Math.hypot(X.x - p2.x, X.y - p2.y) < tol) { p1.x = p2.x = r1(X.x); p1.y = p2.y = r1(X.y); }
      else if (bd > 0) { p1.x = p2.x = r1((p1.x + p2.x) / 2); p1.y = p2.y = r1((p1.y + p2.y) / 2); }
      done.add(e1); done.add(best); continue;
    }
    // T birleşimi: uç başka bir duvarın gövdesine yakın ama ona ulaşmıyorsa orta çizgisine uzat
    for (const w of walls) {
      if (w === e1.w) continue;
      const d = dirOf(w), s = (p1.x - w.a.x) * d.x + (p1.y - w.a.y) * d.y;
      if (s < 0 || s > d.L) continue;
      const off = Math.abs((p1.x - w.a.x) * d.y - (p1.y - w.a.y) * d.x);
      if (off > w.t / 2 + 0.5 && off < w.t / 2 + Math.max(w.t, e1.w.t) * 0.75 + 1) {
        const X = meet(e1.w, w); if (X && Math.hypot(X.x - p1.x, X.y - p1.y) < w.t + e1.w.t) { p1.x = r1(X.x); p1.y = r1(X.y); done.add(e1); }
        break;
      }
    }
  }
  return walls;
}
// Nokta poligonun içinde mi ([x, y] dizileri)
function ifcInPoly(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}
// Aynı düzlemdeki yüzlerin birleşiminin sınır halkaları: yalnızca tek yüzde geçen kenarlar zincirlenir (q: koordinat → tam sayı çarpanı)
function ifcOutline(faces, q) {
  const K = p => Math.round(p[0] * q) + ',' + Math.round(p[1] * q), edges = new Map();
  for (const f of faces) for (let i = 0; i < f.length; i++) {
    const a = f[i], b = f[(i + 1) % f.length], ka = K(a), kb = K(b); if (ka === kb) continue;
    const k = ka < kb ? ka + '|' + kb : kb + '|' + ka, e = edges.get(k);
    if (e) e.n++; else edges.set(k, { a, b, ka, kb, n: 1 });
  }
  const adj = new Map(), link = (k, e) => { let l = adj.get(k); if (!l) adj.set(k, l = []); l.push(e); };
  for (const e of edges.values()) if (e.n === 1) { link(e.ka, e); link(e.kb, e); }
  const loops = [], used = new Set();
  for (const e0 of edges.values()) {
    if (e0.n !== 1 || used.has(e0)) continue;
    const loop = [e0.a]; let at = e0.kb, pt = e0.b; used.add(e0);
    for (let guard = 0; guard < 200000 && at !== e0.ka; guard++) {
      loop.push(pt);
      const nx = (adj.get(at) || []).find(x => !used.has(x)); if (!nx) break;
      used.add(nx); if (nx.ka === at) { at = nx.kb; pt = nx.b; } else { at = nx.ka; pt = nx.a; }
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}
// Üç noktadan geçen yayın ara noktaları (uçlar hariç); doğrusal noktalar → orta nokta
function ifcArc3(a, m, b, step) {
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1])); if (Math.abs(d) < 1e-12) return [m];
  const a2 = a[0] * a[0] + a[1] * a[1], m2 = m[0] * m[0] + m[1] * m[1], b2 = b[0] * b[0] + b[1] * b[1];
  const cx = (a2 * (m[1] - b[1]) + m2 * (b[1] - a[1]) + b2 * (a[1] - m[1])) / d, cy = (a2 * (b[0] - m[0]) + m2 * (a[0] - b[0]) + b2 * (m[0] - a[0])) / d;
  const r = Math.hypot(a[0] - cx, a[1] - cy), g1 = Math.atan2(a[1] - cy, a[0] - cx); let g2 = Math.atan2(b[1] - cy, b[0] - cx);
  if ((m[0] - a[0]) * (b[1] - m[1]) - (m[1] - a[1]) * (b[0] - m[0]) > 0) { while (g2 <= g1) g2 += 2 * Math.PI; } else { while (g2 >= g1) g2 -= 2 * Math.PI; }
  const n = Math.max(2, Math.ceil(Math.abs(g2 - g1) / step)), out = [];
  for (let k = 1; k < n; k++) { const g = g1 + (g2 - g1) * k / n; out.push([cx + r * Math.cos(g), cy + r * Math.sin(g), a[2] || 0]); }
  return out;
}
// Poligonu içe doğru d kadar öteler (köşeler gönye); sonuç bozulursa poligon olduğu gibi döner
function ifcInset(pts, d) {
  const n = pts.length, ar = ifcArea(pts.map(p => [p.x, p.y])), sg = ar > 0 ? 1 : -1, out = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const l1 = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1, l2 = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    const n1 = { x: -(p1.y - p0.y) / l1 * sg, y: (p1.x - p0.x) / l1 * sg }, n2 = { x: -(p2.y - p1.y) / l2 * sg, y: (p2.x - p1.x) / l2 * sg };
    const k = 1 + n1.x * n2.x + n1.y * n2.y; // gönye: (n1 + n2) / (1 + n1·n2)
    if (k < 0.2) out.push({ x: p1.x + (n1.x + n2.x) / 2 * d, y: p1.y + (n1.y + n2.y) / 2 * d });
    else out.push({ x: p1.x + (n1.x + n2.x) / k * d, y: p1.y + (n1.y + n2.y) / k * d });
  }
  const a2 = ifcArea(out.map(p => [p.x, p.y]));
  return a2 * sg > 0 && Math.abs(a2) < Math.abs(ar) && Math.abs(a2) > Math.abs(ar) * 0.3 ? out : pts;
}
// Duvar orta çizgilerinin çevrelediği kapalı alanlar (IfcSpace yoksa oda algılama): parçalar kesişimlerde bölünür,
// açıkta kalan uçlar budanır, düzlemsel grafın iç yüzleri izlenir; her yüz yarım duvar kalınlığı içe alınır → [{x, y}, …] listesi
function ifcRooms(walls) {
  const segs = walls.filter(w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 1);
  if (segs.length < 3 || segs.length > 1500) return [];
  const nodes = new Map();
  const node = (x, y) => { // 2 cm ızgara, komşu hücrelerde 1,5 cm içindeki düğüm aynı sayılır
    const gx = Math.round(x / 2), gy = Math.round(y / 2);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const o = nodes.get((gx + i) + ',' + (gy + j)); if (o && Math.hypot(o.x - x, o.y - y) < 1.5) return o; }
    const o = { x, y, out: [] }; nodes.set(gx + ',' + gy, o); return o;
  };
  const link = (p, q) => { if (p === q || p.out.some(e => e.to === q)) return; p.out.push({ to: q, ang: Math.atan2(q.y - p.y, q.x - p.x) }); q.out.push({ to: p, ang: Math.atan2(p.y - q.y, p.x - q.x) }); };
  for (const s of segs) {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = Math.hypot(dx, dy), ts = [0, 1];
    for (const o of segs) {
      if (o === s) continue;
      const ex = o.b.x - o.a.x, ey = o.b.y - o.a.y, Lo = Math.hypot(ex, ey), den = dx * ey - dy * ex;
      if (Math.abs(den) < 0.02 * L * Lo) continue; // paralel
      const t = ((o.a.x - s.a.x) * ey - (o.a.y - s.a.y) * ex) / den, u = ((o.a.x - s.a.x) * dy - (o.a.y - s.a.y) * dx) / den;
      const tt = (o.t / 2 + 3) / L, tu = (s.t / 2 + 3) / Lo; // uç, diğer duvarın gövdesine değiyorsa birleşmiş say
      if (t > -tt && t < 1 + tt && u > -tu && u < 1 + tu) ts.push(t);
    }
    ts.sort((p, q) => p - q);
    let prev = null;
    for (const t of ts) { const nd = node(s.a.x + dx * t, s.a.y + dy * t); if (prev) link(prev, nd); prev = nd; }
  }
  const all = [...nodes.values()];
  for (let ch = true; ch;) { ch = false; for (const nd of all) if (nd.out.length === 1) { const o = nd.out[0].to; o.out = o.out.filter(e => e.to !== nd); nd.out = []; ch = true; } } // açık uçlar
  for (const nd of all) nd.out.sort((p, q) => p.ang - q.ang);
  const seen = new Set(), rooms = [], ts2 = segs.map(w => w.t).sort((p, q) => p - q), half = (ts2[ts2.length >> 1] || 20) / 2;
  for (const nd of all) for (const e0 of nd.out) {
    if (seen.has(e0)) continue;
    const face = []; let from = nd, e = e0, ok = true;
    for (let guard = 0; guard < 5000; guard++) {
      seen.add(e); face.push(from);
      const v = e.to, i = v.out.findIndex(x => x.to === from); if (i < 0) { ok = false; break; }
      const nx = v.out[(i - 1 + v.out.length) % v.out.length]; // ters kenardan saat yönünde sonraki = yüz solda kalır
      from = v; e = nx;
      if (from === nd && e === e0) break;
      if (guard === 4999) ok = false;
    }
    if (!ok || face.length < 3) continue;
    const ar = ifcArea(face.map(p => [p.x, p.y])); if (ar < 10000) continue; // iç yüzler pozitif; dış sınır negatif; 1 m² altı atılır
    const pts = ifcCleanPoly(ifcInset(ifcCleanPoly(face.map(p => ({ x: p.x, y: p.y }))), half).map(p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })));
    if (pts.length >= 3) rooms.push(pts);
  }
  return rooms;
}
/* IFC-IMPORT:END */
