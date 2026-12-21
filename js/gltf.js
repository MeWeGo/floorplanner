'use strict';

/* ---------- GLB / glTF 2.0 dışa ve içe aktarım ---------- */
const GLB_MAGIC = 0x46546c67;
const GLB_VER = 2;
const GLB_JSON = 0x4e4f534a;
const GLB_BIN = 0x004e4942;
const GLB_COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const GLB_NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const GLB_COS40 = Math.cos(40 * Math.PI / 180);
const GLB_MAX_DEPTH = 64;
const GLB_MODEL_MAX = 20; // proje başına model: P her kayıt noktasında ve canlı odada (tek mesaj ≤ 2 MB) taşınır
const GLB_TRIS_MAX = 6000;
const GLB_GEO_MAX = 60;
const GLB_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const GLB_B64_DEC = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) t[GLB_B64.charCodeAt(i)] = i;
  return t;
})();
const GLB_MESH_CACHE = new WeakMap();
const GLB_SVG_CACHE = new WeakMap();
const GLB_GEO_CACHE = new Map();

const _glbL = (tr, en) => (typeof L === 'function' ? L(tr, en) : en);
const _glbClamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _glbR = (v, k = 1e4) => Math.round(v * k) / k;
const _glbSrgbLin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const _glbLinSrgb = c => {
  c = _glbClamp(c, 0, 1);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
};
const _glbLinHex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(_glbClamp(_glbLinSrgb(v), 0, 1) * 255).toString(16).padStart(2, '0')).join('');
const _glbHexRgb = h => {
  const s = String(h || '#888888').replace('#', '');
  const n = parseInt(s.length === 3 ? s[0] + s[0] + s[1] + s[1] + s[2] + s[2] : s.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
function _glbCleanName(name) {
  const s = typeof name === 'string' ? name.replace(/["<>`\x00-\x1f\x7f]/g, '').trim().slice(0, 60) : '';
  return s || _glbL('3B Model', '3D Model');
}
function _glbU8(x) {
  if (x instanceof Uint8Array) return x;
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  return null;
}
function _glbB64Enc(u8) {
  let out = '';
  for (let i = 0; i < u8.length; i += 3) {
    const a = u8[i], b = i + 1 < u8.length ? u8[i + 1] : 0, c = i + 2 < u8.length ? u8[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += GLB_B64[(n >> 18) & 63] + GLB_B64[(n >> 12) & 63]
      + (i + 1 < u8.length ? GLB_B64[(n >> 6) & 63] : '=')
      + (i + 2 < u8.length ? GLB_B64[n & 63] : '=');
  }
  return out;
}
function _glbB64Dec(str) {
  if (typeof str !== 'string' || (str.length & 3) !== 0) return null;
  if (!str.length) return new Uint8Array(0);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(str)) return null;
  const pad = str.endsWith('==') ? 2 : str.endsWith('=') ? 1 : 0;
  const len = (str.length >> 2) * 3 - pad;
  const out = new Uint8Array(len);
  for (let i = 0, j = 0; i < str.length; i += 4) {
    const a = GLB_B64_DEC[str.charCodeAt(i)], b = GLB_B64_DEC[str.charCodeAt(i + 1)];
    const c = str[i + 2] === '=' ? 0 : GLB_B64_DEC[str.charCodeAt(i + 2)];
    const d = str[i + 3] === '=' ? 0 : GLB_B64_DEC[str.charCodeAt(i + 3)];
    if (a < 0 || b < 0 || c < 0 || d < 0) return null;
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (j < len) out[j++] = (n >> 16) & 255;
    if (j < len) out[j++] = (n >> 8) & 255;
    if (j < len) out[j++] = n & 255;
  }
  return out;
}
function _glbUtf8Enc(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const s = unescape(encodeURIComponent(str)), u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
function _glbUtf8Dec(u8) {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(u8);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return decodeURIComponent(escape(s));
}
function _glbDataUri(uri) {
  if (typeof uri !== 'string') return null;
  const m = /^data:([^;,]*)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(uri.trim());
  if (!m) return null;
  const bytes = _glbB64Dec(m[2].replace(/\s+/g, ''));
  return bytes ? { mime: m[1] || 'application/octet-stream', bytes } : null;
}

/* ---------- BÖLÜM A: GLB DIŞA AKTARIM ---------- */
function glbWrite(meshes, opts = {}) {
  const list = Array.isArray(meshes) ? meshes : [];
  const parts = [], bufferViews = [], accessors = [], materials = [], textures = [], images = [];
  const nodes = [], gltfMeshes = [], imgMap = new Map(), texMap = new Map(), matMap = new Map();
  let binLen = 0, usedTexXform = false, hasSampler = false;

  const pushBin = (u8, target) => {
    const pad = (4 - (binLen & 3)) & 3;
    binLen += pad;
    const off = binLen;
    parts.push({ off, u8 });
    binLen += u8.byteLength;
    const bv = { buffer: 0, byteOffset: off, byteLength: u8.byteLength };
    if (target) bv.target = target;
    bufferViews.push(bv);
    return bufferViews.length - 1;
  };
  const f32Bytes = (arr, stride) => {
    const u8 = new Uint8Array(arr.length * 4), dv = new DataView(u8.buffer);
    let mn = stride === 3 ? [Infinity, Infinity, Infinity] : null;
    let mx = stride === 3 ? [-Infinity, -Infinity, -Infinity] : null;
    for (let i = 0; i < arr.length; i++) {
      const v = Math.fround(arr[i]);
      dv.setFloat32(i * 4, v, true);
      if (mn) {
        const k = i % 3;
        if (v < mn[k]) mn[k] = v;
        if (v > mx[k]) mx[k] = v;
      }
    }
    return { u8, mn, mx };
  };
  const getImage = tex => {
    if (imgMap.has(tex.bytes)) return imgMap.get(tex.bytes);
    const bv = pushBin(tex.bytes, 0);
    images.push({ bufferView: bv, mimeType: tex.mime || 'image/png' });
    const id = images.length - 1;
    imgMap.set(tex.bytes, id);
    return id;
  };
  const getTex = imgIdx => {
    if (texMap.has(imgIdx)) return texMap.get(imgIdx);
    hasSampler = true;
    textures.push({ sampler: 0, source: imgIdx });
    const id = textures.length - 1;
    texMap.set(imgIdx, id);
    return id;
  };
  const getMat = m0 => {
    const m = m0 || {};
    const c = Array.isArray(m.color) ? m.color : [1, 1, 1, 1];
    const col = [0, 1, 2, 3].map(i => +c[i] === +c[i] ? _glbClamp(+c[i], 0, 1) : 1);
    const metal = Number.isFinite(+m.metal) ? _glbClamp(+m.metal, 0, 1) : 0;
    const rough = Number.isFinite(+m.rough) ? _glbClamp(+m.rough, 0, 1) : 0.85;
    const dbl = !!m.double;
    const em = Array.isArray(m.emissive) ? [0, 1, 2].map(i => _glbClamp(+m.emissive[i] || 0, 0, 1)) : null;
    const hasEm = em && (em[0] > 1e-6 || em[1] > 1e-6 || em[2] > 1e-6);
    const tex = m.tex && m.tex.bytes instanceof Uint8Array && m.tex.bytes.byteLength ? m.tex : null;
    const imgIdx = tex ? getImage(tex) : -1;
    const rep = tex && Array.isArray(tex.repeat) ? [+tex.repeat[0] || 1, +tex.repeat[1] || 1] : [1, 1];
    const off = tex && Array.isArray(tex.offset) ? [+tex.offset[0] || 0, +tex.offset[1] || 0] : [0, 0];
    const key = [
      col.map(v => v.toFixed(5)).join(','), metal.toFixed(4), rough.toFixed(4), dbl ? 1 : 0,
      hasEm ? em.map(v => v.toFixed(5)).join(',') : '',
      imgIdx, imgIdx >= 0 ? rep.map(v => v.toFixed(6)).join(',') + '|' + off.map(v => v.toFixed(6)).join(',') : ''
    ].join('|');
    if (matMap.has(key)) return matMap.get(key);
    const def = {
      pbrMetallicRoughness: { baseColorFactor: col, metallicFactor: metal, roughnessFactor: rough }
    };
    if (col[3] < 0.9999) def.alphaMode = 'BLEND';
    if (dbl) def.doubleSided = true;
    if (hasEm) def.emissiveFactor = em;
    if (imgIdx >= 0) {
      const ti = { index: getTex(imgIdx) };
      const hasScale = Math.abs(rep[0] - 1) > 1e-6 || Math.abs(rep[1] - 1) > 1e-6;
      const hasOff = Math.abs(off[0]) > 1e-6 || Math.abs(off[1]) > 1e-6;
      if (hasScale || hasOff) {
        const xf = {};
        if (hasOff) xf.offset = off;
        if (hasScale) xf.scale = rep;
        ti.extensions = { KHR_texture_transform: xf };
        usedTexXform = true;
      }
      def.pbrMetallicRoughness.baseColorTexture = ti;
    }
    materials.push(def);
    const id = materials.length - 1;
    matMap.set(key, id);
    return id;
  };

  for (let mi = 0; mi < list.length; mi++) {
    const item = list[mi];
    if (!item || !item.pos || item.pos.length < 9) continue;
    const vCount = (item.pos.length / 3) | 0;
    const { u8: pU8, mn, mx } = f32Bytes(item.pos.subarray(0, vCount * 3), 3);
    const pBv = pushBin(pU8, 34962);
    const attrs = { POSITION: accessors.length };
    accessors.push({ bufferView: pBv, componentType: 5126, count: vCount, type: 'VEC3', min: mn, max: mx });

    if (item.nor && item.nor.length >= vCount * 3) {
      const { u8: nU8 } = f32Bytes(item.nor.subarray(0, vCount * 3), 0);
      const nBv = pushBin(nU8, 34962);
      attrs.NORMAL = accessors.length;
      accessors.push({ bufferView: nBv, componentType: 5126, count: vCount, type: 'VEC3' });
    }
    if (item.uv && item.uv.length >= vCount * 2) {
      const { u8: uU8 } = f32Bytes(item.uv.subarray(0, vCount * 2), 0);
      const uBv = pushBin(uU8, 34962);
      attrs.TEXCOORD_0 = accessors.length;
      accessors.push({ bufferView: uBv, componentType: 5126, count: vCount, type: 'VEC2' });
    }
    const prim = { attributes: attrs, material: getMat(item.mat) };
    if (item.idx && item.idx.length >= 3) {
      const iLen = item.idx.length - (item.idx.length % 3);
      let maxIdx = 0;
      for (let k = 0; k < iLen; k++) if (item.idx[k] > maxIdx) maxIdx = item.idx[k];
      const use32 = vCount > 65535 || maxIdx >= 65535;
      const iU8 = new Uint8Array(iLen * (use32 ? 4 : 2)), dv = new DataView(iU8.buffer);
      if (use32) for (let k = 0; k < iLen; k++) dv.setUint32(k * 4, item.idx[k], true);
      else for (let k = 0; k < iLen; k++) dv.setUint16(k * 2, item.idx[k], true);
      const iBv = pushBin(iU8, 34963);
      prim.indices = accessors.length;
      accessors.push({ bufferView: iBv, componentType: use32 ? 5125 : 5123, count: iLen, type: 'SCALAR' });
    }
    const meshObj = { primitives: [prim] };
    if (item.name) meshObj.name = String(item.name);
    gltfMeshes.push(meshObj);
    const nodeObj = { mesh: gltfMeshes.length - 1 };
    if (item.name) nodeObj.name = String(item.name);
    nodes.push(nodeObj);
  }

  const binPad = (4 - (binLen & 3)) & 3;
  const binTotal = binLen + binPad;
  const gltf = {
    asset: { version: '2.0', generator: 'Kat Planı Çizici' },
    scene: 0,
    scenes: [{ name: opts && opts.name ? String(opts.name) : 'Plan', nodes: nodes.map((_, i) => i) }],
  };
  if (nodes.length) gltf.nodes = nodes;
  if (gltfMeshes.length) gltf.meshes = gltfMeshes;
  if (materials.length) gltf.materials = materials;
  if (textures.length) gltf.textures = textures;
  if (images.length) gltf.images = images;
  if (hasSampler) gltf.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  if (accessors.length) gltf.accessors = accessors;
  if (bufferViews.length) gltf.bufferViews = bufferViews;
  if (binTotal > 0) gltf.buffers = [{ byteLength: binTotal }];
  if (usedTexXform) gltf.extensionsUsed = ['KHR_texture_transform'];

  const jsonU8 = _glbUtf8Enc(JSON.stringify(gltf));
  const jsonPad = (4 - (jsonU8.byteLength & 3)) & 3;
  const jsonTotal = jsonU8.byteLength + jsonPad;
  const totalLen = 12 + 8 + jsonTotal + (binTotal > 0 ? 8 + binTotal : 0);

  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, GLB_VER, true);
  dv.setUint32(8, totalLen, true);
  dv.setUint32(12, jsonTotal, true);
  dv.setUint32(16, GLB_JSON, true);
  out.set(jsonU8, 20);
  for (let i = 0; i < jsonPad; i++) out[20 + jsonU8.byteLength + i] = 0x20;
  if (binTotal > 0) {
    const bo = 20 + jsonTotal;
    dv.setUint32(bo, binTotal, true);
    dv.setUint32(bo + 4, GLB_BIN, true);
    const base = bo + 8;
    for (const p of parts) out.set(p.u8, base + p.off);
  }
  return out;
}

// Doku görselini PNG baytlarına çevir (Three r128 varsayılan flipY = true ise dikey çevir)
async function _glbTexBytes(map, cache) {
  if (!map || !map.image) return null;
  const img = map.image, flipY = map.flipY !== false;
  let byImg = cache.get(img);
  if (!byImg) { byImg = { t: null, f: null }; cache.set(img, byImg); }
  const k = flipY ? 't' : 'f';
  if (byImg[k] !== null) return byImg[k];
  try {
    const w = img.naturalWidth || img.videoWidth || img.width || 0;
    const h = img.naturalHeight || img.videoHeight || img.height || 0;
    if (!(w > 0 && h > 0) || typeof document === 'undefined') { byImg[k] = undefined; return null; }
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) { byImg[k] = undefined; return null; }
    if (flipY) { ctx.translate(0, h); ctx.scale(1, -1); }
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
    if (!blob) { byImg[k] = undefined; return null; }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    byImg[k] = bytes;
    return bytes;
  } catch (_) {
    byImg[k] = undefined;
    return null;
  }
}

function _glbIsSkipNode(obj) {
  if (!obj) return true;
  const u = obj.userData || {};
  if (u.avatar || u.ghost || u.lodLo || u.fpDecal || u.secCap || u.arrow || u.furnArrow || u.slabArrow) return true;
  if (obj.type === 'BoxHelper' || obj.isBoxHelper) return true;
  if (obj.isLine || obj.isSprite || obj.isPoints || obj.isLight) return true;
  if (typeof T3 !== 'undefined' && T3) {
    if (T3.ghost === obj || (T3.live && T3.live.sky === obj)) return true;
  }
  if (typeof h3 !== 'undefined' && Array.isArray(h3) && h3.includes(obj)) return true;
  return false;
}

function _glbIsHugeGround(obj, M) {
  const isG = (typeof T3 !== 'undefined' && T3 && T3.ground === obj) || !!(obj.userData && obj.userData.isGround);
  const g = obj.geometry;
  if (!g || !g.attributes || !g.attributes.position) return isG;
  if (!g.boundingBox && typeof g.computeBoundingBox === 'function') g.computeBoundingBox();
  const bb = g.boundingBox;
  if (!bb) return isG;
  const e = M.elements;
  const sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]), sz = Math.hypot(e[8], e[9], e[10]);
  const dx = (bb.max.x - bb.min.x) * sx, dy = (bb.max.y - bb.min.y) * sy, dz = (bb.max.z - bb.min.z) * sz;
  const span = Math.max(dx, dz);
  if (isG) return span >= 15000;
  return span >= 30000 && dy < 5 && g.attributes.position.count <= 64;
}

function _glbDet3(e) {
  return e[0] * (e[5] * e[10] - e[6] * e[9])
    - e[4] * (e[1] * e[10] - e[2] * e[9])
    + e[8] * (e[1] * e[6] - e[2] * e[5]);
}

// normal matrisi = transpose(inverse(upper3x3(M)))
function _glbNormMat3(e) {
  const a00 = e[0], a01 = e[4], a02 = e[8];
  const a10 = e[1], a11 = e[5], a12 = e[9];
  const a20 = e[2], a21 = e[6], a22 = e[10];
  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;
  let det = a00 * b01 + a01 * b11 + a02 * b21;
  if (!det) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  det = 1 / det;
  return [
    b01 * det, (-a22 * a01 + a02 * a21) * det, (a12 * a01 - a02 * a11) * det,
    b11 * det, (a22 * a00 - a02 * a20) * det, (-a12 * a00 + a02 * a10) * det,
    b21 * det, (-a21 * a00 + a01 * a20) * det, (a11 * a00 - a01 * a10) * det,
  ];
}

function _glbBakePrim(geo, start, count, M, nm, flipWind) {
  const a = geo.attributes, Pa = a && a.position;
  if (!Pa || count < 3) return null;
  const Na = a.normal && a.normal.itemSize >= 3 ? a.normal : null;
  const Ua = a.uv && a.uv.itemSize >= 2 ? a.uv : null;
  const e = M.elements, S = 0.01;
  const tx = (x, y, z) => (e[0] * x + e[4] * y + e[8] * z + e[12]) * S;
  const ty = (x, y, z) => (e[1] * x + e[5] * y + e[9] * z + e[13]) * S;
  const tz = (x, y, z) => (e[2] * x + e[6] * y + e[10] * z + e[14]) * S;
  const tn = (x, y, z) => {
    const nx = nm[0] * x + nm[1] * y + nm[2] * z;
    const ny = nm[3] * x + nm[4] * y + nm[5] * z;
    const nz = nm[6] * x + nm[7] * y + nm[8] * z;
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };

  if (!geo.index) {
    const triN = Math.floor(count / 3), vc = triN * 3;
    if (!vc) return null;
    const pos = new Float32Array(vc * 3);
    const nor = Na ? new Float32Array(vc * 3) : null;
    const uv = Ua ? new Float32Array(vc * 2) : null;
    for (let t = 0; t < triN; t++) {
      const b0 = start + t * 3, ord = flipWind ? [b0, b0 + 2, b0 + 1] : [b0, b0 + 1, b0 + 2];
      for (let c = 0; c < 3; c++) {
        const si = ord[c], di = t * 3 + c;
        const x = Pa.getX(si), y = Pa.getY(si), z = Pa.getZ(si);
        pos[di * 3] = tx(x, y, z); pos[di * 3 + 1] = ty(x, y, z); pos[di * 3 + 2] = tz(x, y, z);
        if (nor) { const q = tn(Na.getX(si), Na.getY(si), Na.getZ(si)); nor[di * 3] = q[0]; nor[di * 3 + 1] = q[1]; nor[di * 3 + 2] = q[2]; }
        if (uv) { uv[di * 2] = Ua.getX(si); uv[di * 2 + 1] = Ua.getY(si); }
      }
    }
    return { pos, nor, uv, idx: null, vc };
  }

  const I = geo.index.array, end = Math.min(I.length, start + count);
  const triN = Math.floor((end - start) / 3);
  if (triN < 1) return null;
  const full = start === 0 && triN * 3 === I.length;
  if (full) {
    const vc = Pa.count;
    const pos = new Float32Array(vc * 3);
    const nor = Na ? new Float32Array(vc * 3) : null;
    const uv = Ua ? new Float32Array(vc * 2) : null;
    for (let i = 0; i < vc; i++) {
      const x = Pa.getX(i), y = Pa.getY(i), z = Pa.getZ(i);
      pos[i * 3] = tx(x, y, z); pos[i * 3 + 1] = ty(x, y, z); pos[i * 3 + 2] = tz(x, y, z);
      if (nor) { const q = tn(Na.getX(i), Na.getY(i), Na.getZ(i)); nor[i * 3] = q[0]; nor[i * 3 + 1] = q[1]; nor[i * 3 + 2] = q[2]; }
      if (uv) { uv[i * 2] = Ua.getX(i); uv[i * 2 + 1] = Ua.getY(i); }
    }
    const idx = vc > 65535 ? new Uint32Array(triN * 3) : new Uint16Array(triN * 3);
    for (let t = 0; t < triN; t++) {
      const k = t * 3, i0 = I[k], i1 = I[k + 1], i2 = I[k + 2];
      idx[k] = i0; idx[k + 1] = flipWind ? i2 : i1; idx[k + 2] = flipWind ? i1 : i2;
    }
    return { pos, nor, uv, idx, vc };
  }

  const remap = new Int32Array(Pa.count).fill(-1), srcIdx = [];
  const rawIdx = new Uint32Array(triN * 3);
  for (let t = 0; t < triN; t++) {
    const k = start + t * 3, ord = flipWind ? [I[k], I[k + 2], I[k + 1]] : [I[k], I[k + 1], I[k + 2]];
    for (let c = 0; c < 3; c++) {
      const vi = ord[c];
      let ni = remap[vi];
      if (ni < 0) { ni = srcIdx.length; remap[vi] = ni; srcIdx.push(vi); }
      rawIdx[t * 3 + c] = ni;
    }
  }
  const vc = srcIdx.length;
  const pos = new Float32Array(vc * 3);
  const nor = Na ? new Float32Array(vc * 3) : null;
  const uv = Ua ? new Float32Array(vc * 2) : null;
  for (let i = 0; i < vc; i++) {
    const si = srcIdx[i], x = Pa.getX(si), y = Pa.getY(si), z = Pa.getZ(si);
    pos[i * 3] = tx(x, y, z); pos[i * 3 + 1] = ty(x, y, z); pos[i * 3 + 2] = tz(x, y, z);
    if (nor) { const q = tn(Na.getX(si), Na.getY(si), Na.getZ(si)); nor[i * 3] = q[0]; nor[i * 3 + 1] = q[1]; nor[i * 3 + 2] = q[2]; }
    if (uv) { uv[i * 2] = Ua.getX(si); uv[i * 2 + 1] = Ua.getY(si); }
  }
  const idx = vc > 65535 ? rawIdx : new Uint16Array(rawIdx);
  return { pos, nor, uv, idx, vc };
}

async function glbMeshes(scene) {
  if (!scene) return [];
  if (typeof scene.updateMatrixWorld === 'function') scene.updateMatrixWorld(true);
  const srgbCode = typeof THREE !== 'undefined' && THREE.sRGBEncoding ? THREE.sRGBEncoding : 3001;
  const isSrgbOut = typeof T3 !== 'undefined' && T3 && T3.r ? T3.r.outputEncoding === srgbCode : true;
  const dblSide = typeof THREE !== 'undefined' && THREE.DoubleSide !== undefined ? THREE.DoubleSide : 2;
  const texCache = new WeakMap(), mapIds = new WeakMap(), matDescCache = new Map(), rawPieces = [];
  let nextMapId = 1;
  const mapKeyId = mp => { let id = mapIds.get(mp); if (!id) mapIds.set(mp, id = nextMapId++); return id; };

  const toLinear = c => (isSrgbOut ? c : _glbSrgbLin(c));
  const matInfo = async m => {
    if (!m || m.isShaderMaterial || m.depthTest === false) return null;
    if (matDescCache.has(m)) return matDescCache.get(m);
    const c = m.color || { r: 1, g: 1, b: 1 };
    const a = m.transparent ? _glbClamp(m.opacity != null ? m.opacity : 1, 0, 1) : 1;
    const col = [toLinear(_glbClamp(c.r || 0, 0, 1)), toLinear(_glbClamp(c.g || 0, 0, 1)), toLinear(_glbClamp(c.b || 0, 0, 1)), a];
    let metal = 0, rough = 0.88, emissive = null;
    const fk = m.userData && m.userData.fk;
    if (m.isMeshStandardMaterial) {
      metal = Number.isFinite(m.metalness) ? _glbClamp(m.metalness, 0, 1) : 0;
      rough = Number.isFinite(m.roughness) ? _glbClamp(m.roughness, 0, 1) : 0.8;
    } else if (fk && typeof SURF !== 'undefined' && SURF[fk]) {
      rough = SURF[fk][0]; metal = SURF[fk][1];
    } else if (m.isMeshPhongMaterial) {
      metal = (m.shininess || 0) >= 80 ? 0.85 : 0;
      rough = _glbClamp(1 - Math.sqrt((m.shininess || 30) / 128), 0.1, 0.9);
    } else if (m.isMeshBasicMaterial) {
      rough = 1; emissive = [col[0], col[1], col[2]];
    }
    if (!emissive && m.emissive && (m.emissive.r > 0 || m.emissive.g > 0 || m.emissive.b > 0)) {
      const ei = m.emissiveIntensity != null ? m.emissiveIntensity : 1;
      emissive = [_glbClamp(toLinear(m.emissive.r) * ei, 0, 1), _glbClamp(toLinear(m.emissive.g) * ei, 0, 1), _glbClamp(toLinear(m.emissive.b) * ei, 0, 1)];
    }
    let tex = null;
    if (m.map) {
      const bytes = await _glbTexBytes(m.map, texCache);
      if (bytes) {
        const rep = m.map.repeat ? [+m.map.repeat.x || 1, +m.map.repeat.y || 1] : [1, 1];
        const off = m.map.offset ? [+m.map.offset.x || 0, +m.map.offset.y || 0] : [0, 0];
        tex = { mime: 'image/png', bytes, repeat: rep, offset: off };
      }
    }
    const mat = { color: col, metal, rough, double: m.side === dblSide };
    if (emissive) mat.emissive = emissive;
    if (tex) mat.tex = tex;
    const key = [
      col.map(v => v.toFixed(4)).join(','), metal.toFixed(3), rough.toFixed(3), mat.double ? 1 : 0,
      emissive ? emissive.map(v => v.toFixed(4)).join(',') : '',
      tex ? mapKeyId(m.map) + '|' + tex.repeat.join(',') + '|' + tex.offset.join(',') : ''
    ].join('|');
    const res = { mat, key };
    matDescCache.set(m, res);
    return res;
  };

  const jobs = [];
  const visit = (obj, vis) => {
    if (_glbIsSkipNode(obj)) return;
    const isHi = !!(obj.userData && obj.userData.lodHi);
    const ownVis = isHi ? vis : (vis && obj.visible !== false);
    if (!ownVis) return;

    if (obj.isMesh && obj.geometry && obj.geometry.attributes && obj.geometry.attributes.position) {
      const onDefaultLayer = !obj.layers || (obj.layers.mask & 1) !== 0;
      if (onDefaultLayer && !_glbIsHugeGround(obj, obj.matrixWorld)) {
        const geo = obj.geometry, posAttr = geo.attributes.position;
        const tot = geo.index ? geo.index.count : posAttr.count;
        const dr = geo.drawRange || { start: 0, count: Infinity };
        const d0 = Math.max(0, dr.start || 0), d1 = Math.min(tot, dr.count === Infinity ? tot : d0 + dr.count);
        const groups = geo.groups && geo.groups.length ? geo.groups : [{ start: 0, count: tot, materialIndex: 0 }];
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];

        const emitWithMat = M => {
          const det = _glbDet3(M.elements);
          if (Math.abs(det) < 1e-12) return;
          const nm = _glbNormMat3(M.elements), flip = det < 0;
          for (const g of groups) {
            const s = Math.max(d0, g.start), e = Math.min(d1, g.start + g.count);
            if (e - s < 3) continue;
            const m = mats[g.materialIndex] || mats[0];
            if (!m || m.isShaderMaterial || m.depthTest === false) continue;
            const baked = _glbBakePrim(geo, s, e - s, M, nm, flip);
            if (baked) jobs.push({ m, baked, name: obj.name || '' });
          }
        };

        if (obj.isInstancedMesh && obj.count > 0 && typeof THREE !== 'undefined') {
          const lm = new THREE.Matrix4(), wm = new THREE.Matrix4();
          for (let k = 0; k < obj.count; k++) {
            obj.getMatrixAt(k, lm);
            wm.multiplyMatrices(obj.matrixWorld, lm);
            emitWithMat(wm);
          }
        } else {
          emitWithMat(obj.matrixWorld);
        }
      }
    }
    if (obj.children) for (let i = 0; i < obj.children.length; i++) visit(obj.children[i], ownVis);
  };
  visit(scene, true);

  for (const j of jobs) {
    const mi = await matInfo(j.m);
    if (!mi) continue;
    rawPieces.push({ name: j.name, mat: mi.mat, key: mi.key, ...j.baked });
  }

  // Aynı malzemeli ağları 65000 köşe sınırının altında kalacak biçimde birleştir
  const buckets = new Map();
  for (const p of rawPieces) {
    const bk = p.key + '|' + (p.idx ? 1 : 0) + '|' + (p.nor ? 1 : 0) + '|' + (p.uv ? 1 : 0);
    let arr = buckets.get(bk);
    if (!arr) buckets.set(bk, arr = []);
    arr.push(p);
  }
  const out = [];
  const flushBatch = batch => {
    if (!batch.length) return;
    if (batch.length === 1) {
      const p = batch[0];
      out.push({ name: p.name, pos: p.pos, nor: p.nor, uv: p.uv, idx: p.idx, mat: p.mat });
      return;
    }
    let nv = 0, ni = 0;
    const hasNor = !!batch[0].nor, hasUv = !!batch[0].uv, hasIdx = !!batch[0].idx;
    for (const p of batch) { nv += p.vc; if (hasIdx) ni += p.idx.length; }
    const pos = new Float32Array(nv * 3);
    const nor = hasNor ? new Float32Array(nv * 3) : null;
    const uv = hasUv ? new Float32Array(nv * 2) : null;
    const idx = hasIdx ? (nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni)) : null;
    let vo = 0, io = 0;
    for (const p of batch) {
      pos.set(p.pos, vo * 3);
      if (nor) nor.set(p.nor, vo * 3);
      if (uv) uv.set(p.uv, vo * 2);
      if (idx) {
        const src = p.idx;
        for (let i = 0; i < src.length; i++) idx[io++] = src[i] + vo;
      }
      vo += p.vc;
    }
    out.push({ name: batch[0].name, pos, nor, uv, idx, mat: batch[0].mat });
  };
  for (const arr of buckets.values()) {
    let batch = [], vc = 0;
    for (const p of arr) {
      if (batch.length && vc + p.vc >= 65000) { flushBatch(batch); batch = []; vc = 0; }
      batch.push(p); vc += p.vc;
      if (vc >= 65000) { flushBatch(batch); batch = []; vc = 0; }
    }
    flushBatch(batch);
  }
  return out;
}

async function glbExport() {
  const go = async () => {
    if (typeof T3 === 'undefined' || !T3 || !T3.scene) throw new Error(_glbL('3B sahne hazır değil', '3D scene is not ready'));
    const meshes = await glbMeshes(T3.scene);
    return glbWrite(meshes, { name: (typeof P !== 'undefined' && P && P.name) || 'plan' });
  };
  if (typeof with3D === 'function') return await with3D(go);
  return await go();
}

async function glbDownload() {
  try {
    const run = () => glbExport();
    const bytes = typeof withBusy === 'function'
      ? await withBusy(_glbL('GLB hazırlanıyor…', 'Preparing GLB…'), run)
      : await run();
    if (!bytes || !bytes.byteLength) throw new Error(_glbL('GLB oluşturulamadı', 'Could not create GLB'));
    download(fname('glb'), new Blob([bytes], { type: 'model/gltf-binary' }));
    const mb = (bytes.byteLength / 1048576).toFixed(2);
    toast(_glbL(`GLB dosyası hazır (${mb} MB)`, `GLB file ready (${mb} MB)`));
  } catch (e) {
    if (typeof toast === 'function') toast(_glbL('GLB dışa aktarılamadı: ', 'GLB export failed: ') + ((e && e.message) || e));
  }
}

/* ---------- BÖLÜM B: GLB / glTF İÇE AKTARIM ---------- */
function glbParse(bytes) {
  let json, bin = new Uint8Array(0), buffers = [];
  if (typeof bytes === 'string') {
    try { json = JSON.parse(bytes); } catch (_) { throw new Error(_glbL('Geçersiz glTF JSON dosyası', 'Invalid glTF JSON file')); }
    if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error(_glbL('Geçersiz glTF JSON dosyası', 'Invalid glTF JSON file'));
    const ver = json.asset && String(json.asset.version || '');
    if (ver && !ver.startsWith('2.')) throw new Error(_glbL('Desteklenmeyen glTF sürümü (yalnızca 2.0)', 'Unsupported glTF version (only 2.0)'));
    const bs = Array.isArray(json.buffers) ? json.buffers : [];
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (!b || typeof b.uri !== 'string') throw new Error(_glbL('Harici .bin tamponları desteklenmiyor', 'External .bin buffers are not supported'));
      const d = _glbDataUri(b.uri);
      if (!d) throw new Error(_glbL('Harici .bin tamponları desteklenmiyor', 'External .bin buffers are not supported'));
      if (b.byteLength != null && d.bytes.byteLength < b.byteLength) throw new Error(_glbL('glTF tamponu eksik (kesilmiş)', 'Truncated glTF buffer'));
      buffers.push(d.bytes);
    }
    if (buffers.length) bin = buffers[0];
  } else {
    const u8 = _glbU8(bytes);
    if (!u8) throw new Error(_glbL('Geçersiz GLB verisi', 'Invalid GLB data'));
    if (u8.byteLength >= 4) {
      const m0 = new DataView(u8.buffer, u8.byteOffset, 4).getUint32(0, true);
      if (m0 !== GLB_MAGIC) throw new Error(_glbL('Geçerli bir GLB dosyası değil', 'Not a valid GLB file'));
    }
    if (u8.byteLength < 12) throw new Error(_glbL('GLB dosyası eksik (kesilmiş)', 'Truncated GLB file'));
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const ver = dv.getUint32(4, true), total = dv.getUint32(8, true);
    if (ver !== GLB_VER) throw new Error(_glbL('Desteklenmeyen GLB sürümü (yalnızca v2)', 'Unsupported GLB version (only v2)'));
    if (total < 20 || total > u8.byteLength) throw new Error(_glbL('GLB dosyası eksik (kesilmiş)', 'Truncated GLB file'));
    let off = 12, seenJson = false, seenBin = false;
    while (off < total) {
      if (off + 8 > total) throw new Error(_glbL('GLB dosyası eksik (kesilmiş)', 'Truncated GLB file'));
      const cLen = dv.getUint32(off, true), cType = dv.getUint32(off + 4, true);
      off += 8;
      if (cLen > total - off) throw new Error(_glbL('GLB dosyası eksik (kesilmiş)', 'Truncated GLB file'));
      const chunk = u8.subarray(off, off + cLen);
      off += cLen;
      if (cType === GLB_JSON && !seenJson) {
        seenJson = true;
        try { json = JSON.parse(_glbUtf8Dec(chunk)); } catch (_) { throw new Error(_glbL('GLB JSON bölümü bozuk', 'Corrupt GLB JSON chunk')); }
      } else if (cType === GLB_BIN && !seenBin) {
        seenBin = true;
        bin = chunk;
      }
    }
    if (!seenJson || !json || typeof json !== 'object' || Array.isArray(json)) throw new Error(_glbL('GLB JSON bölümü eksik', 'Missing GLB JSON chunk'));
    const bs = Array.isArray(json.buffers) ? json.buffers : [];
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (!b || typeof b !== 'object') throw new Error(_glbL('Geçersiz glTF tamponu', 'Invalid glTF buffer'));
      if (b.uri !== undefined) {
        const d = _glbDataUri(b.uri);
        if (!d) throw new Error(_glbL('Harici .bin tamponları desteklenmiyor', 'External .bin buffers are not supported'));
        if (b.byteLength != null && d.bytes.byteLength < b.byteLength) throw new Error(_glbL('GLB dosyası eksik (kesilmiş)', 'Truncated GLB file'));
        buffers.push(d.bytes);
      } else {
        if (i !== 0 || !seenBin) throw new Error(_glbL('Harici .bin tamponları desteklenmiyor', 'External .bin buffers are not supported'));
        if (b.byteLength != null && bin.byteLength < b.byteLength) throw new Error(_glbL('GLB dosyası eksik (kesilmiş)', 'Truncated GLB file'));
        buffers.push(bin);
      }
    }
  }

  const req = Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
  if (req.includes('KHR_draco_mesh_compression')) throw new Error(_glbL('Draco sıkıştırmalı GLB desteklenmiyor', 'Draco-compressed GLB is not supported'));
  if (req.includes('EXT_meshopt_compression')) throw new Error(_glbL('Meshopt sıkıştırmalı GLB desteklenmiyor', 'Meshopt-compressed GLB is not supported'));
  return { json, bin, buffers };
}

function _glbReadVal(dv, off, ct, norm) {
  switch (ct) {
    case 5120: { const v = dv.getInt8(off); return norm ? Math.max(v / 127, -1) : v; }
    case 5121: { const v = dv.getUint8(off); return norm ? v / 255 : v; }
    case 5122: { const v = dv.getInt16(off, true); return norm ? Math.max(v / 32767, -1) : v; }
    case 5123: { const v = dv.getUint16(off, true); return norm ? v / 65535 : v; }
    case 5125: { const v = dv.getUint32(off, true); return norm ? v / 4294967295 : v; }
    case 5126: return dv.getFloat32(off, true);
    default: throw new Error(_glbL('Desteklenmeyen veri türü', 'Unsupported componentType'));
  }
}

function _glbReadAccessor(json, bufs, accIdx, needType, asUint) {
  const accs = json.accessors || [], bvs = json.bufferViews || [];
  if (!Number.isInteger(accIdx) || accIdx < 0 || accIdx >= accs.length) throw new Error(_glbL('Geçersiz accessor dizini', 'Invalid accessor index'));
  const acc = accs[accIdx];
  if (!acc || typeof acc !== 'object') throw new Error(_glbL('Geçersiz accessor', 'Invalid accessor'));
  const nc = GLB_NC[acc.type], cs = GLB_COMP[acc.componentType];
  if (!nc || !cs) throw new Error(_glbL('Geçersiz accessor türü', 'Invalid accessor type'));
  if (needType && acc.type !== needType) throw new Error(_glbL('Beklenen accessor türü uyumsuz', 'Unexpected accessor type'));
  if (asUint && (acc.componentType === 5126 || acc.componentType === 5120 || acc.componentType === 5122 || acc.normalized)) {
    throw new Error(_glbL('Geçersiz dizin veri türü', 'Invalid index componentType'));
  }
  const count = acc.count;
  if (!Number.isInteger(count) || count < 0 || count * nc > 5e7) throw new Error(_glbL('Geçersiz accessor eleman sayısı', 'Invalid accessor count'));
  const norm = !!acc.normalized;
  const out = asUint ? new Uint32Array(count * nc) : new Float32Array(count * nc);

  if (acc.bufferView != null) {
    if (!Number.isInteger(acc.bufferView) || acc.bufferView < 0 || acc.bufferView >= bvs.length) throw new Error(_glbL('Geçersiz bufferView dizini', 'Invalid bufferView index'));
    const bv = bvs[acc.bufferView];
    if (!bv || typeof bv !== 'object' || !Number.isInteger(bv.buffer) || bv.buffer < 0 || bv.buffer >= bufs.length) throw new Error(_glbL('Geçersiz buffer dizini', 'Invalid buffer index'));
    const buf = bufs[bv.buffer];
    const bvOff = bv.byteOffset || 0, bvLen = bv.byteLength, accOff = acc.byteOffset || 0;
    if (!Number.isInteger(bvOff) || bvOff < 0 || !Number.isInteger(bvLen) || bvLen < 0 || bvOff + bvLen > buf.byteLength) throw new Error(_glbL('bufferView sınır dışında', 'bufferView out of bounds'));
    if (!Number.isInteger(accOff) || accOff < 0 || accOff > bvLen) throw new Error(_glbL('Accessor ofseti sınır dışında', 'Accessor offset out of bounds'));
    const elemSz = nc * cs, stride = bv.byteStride != null ? bv.byteStride : elemSz;
    if (!Number.isInteger(stride) || stride < elemSz) throw new Error(_glbL('Geçersiz byteStride', 'Invalid byteStride'));
    if (count > 0 && accOff + (count - 1) * stride + elemSz > bvLen) throw new Error(_glbL('Accessor veri sınırını aşıyor', 'Accessor exceeds bufferView bounds'));
    const dv = new DataView(buf.buffer, buf.byteOffset + bvOff, bvLen);
    for (let i = 0; i < count; i++) {
      const base = accOff + i * stride;
      for (let k = 0; k < nc; k++) out[i * nc + k] = _glbReadVal(dv, base + k * cs, acc.componentType, norm);
    }
  }

  if (acc.sparse) {
    const sp = acc.sparse;
    if (!sp || typeof sp !== 'object' || !Number.isInteger(sp.count) || sp.count < 0 || sp.count > count) throw new Error(_glbL('Geçersiz seyrek accessor', 'Invalid sparse accessor'));
    if (sp.count > 0) {
      const si = sp.indices, sv = sp.values;
      if (!si || !sv || !Number.isInteger(si.bufferView) || !Number.isInteger(sv.bufferView)) throw new Error(_glbL('Geçersiz seyrek accessor bölümü', 'Invalid sparse accessor views'));
      if (si.bufferView < 0 || si.bufferView >= bvs.length || sv.bufferView < 0 || sv.bufferView >= bvs.length) throw new Error(_glbL('Seyrek bufferView sınır dışında', 'Sparse bufferView out of bounds'));
      const ics = GLB_COMP[si.componentType];
      if (si.componentType !== 5121 && si.componentType !== 5123 && si.componentType !== 5125) throw new Error(_glbL('Geçersiz seyrek dizin türü', 'Invalid sparse index componentType'));
      const ibv = bvs[si.bufferView], vbv = bvs[sv.bufferView];
      if (!ibv || !vbv || !Number.isInteger(ibv.buffer) || !Number.isInteger(vbv.buffer) || ibv.buffer < 0 || ibv.buffer >= bufs.length || vbv.buffer < 0 || vbv.buffer >= bufs.length) throw new Error(_glbL('Seyrek buffer sınır dışında', 'Sparse buffer out of bounds'));
      const ibuf = bufs[ibv.buffer], vbuf = bufs[vbv.buffer];
      const ibOff = ibv.byteOffset || 0, ibLen = ibv.byteLength, vbOff = vbv.byteOffset || 0, vbLen = vbv.byteLength;
      const siOff = si.byteOffset || 0, svOff = sv.byteOffset || 0, elemSz = nc * cs;
      if (ibOff < 0 || ibLen < 0 || ibOff + ibLen > ibuf.byteLength || vbOff < 0 || vbLen < 0 || vbOff + vbLen > vbuf.byteLength) throw new Error(_glbL('Seyrek tampon sınır dışında', 'Sparse bufferView out of bounds'));
      if (siOff < 0 || siOff + sp.count * ics > ibLen || svOff < 0 || svOff + sp.count * elemSz > vbLen) throw new Error(_glbL('Seyrek veri sınır dışında', 'Sparse data out of bounds'));
      const idv = new DataView(ibuf.buffer, ibuf.byteOffset + ibOff, ibLen);
      const vdv = new DataView(vbuf.buffer, vbuf.byteOffset + vbOff, vbLen);
      for (let i = 0; i < sp.count; i++) {
        const dst = _glbReadVal(idv, siOff + i * ics, si.componentType, false);
        if (!Number.isInteger(dst) || dst < 0 || dst >= count) throw new Error(_glbL('Seyrek dizin sınır dışında', 'Sparse index out of bounds'));
        for (let k = 0; k < nc; k++) out[dst * nc + k] = _glbReadVal(vdv, svOff + i * elemSz + k * cs, acc.componentType, norm);
      }
    }
  }
  return out;
}

function _glbMat4Mul(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    o[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return o;
}
function _glbNodeMat(n) {
  if (Array.isArray(n.matrix)) {
    if (n.matrix.length !== 16 || !n.matrix.every(Number.isFinite)) throw new Error(_glbL('Geçersiz düğüm matrisi', 'Invalid node matrix'));
    return Float64Array.from(n.matrix);
  }
  const t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
  let x = +r[0] || 0, y = +r[1] || 0, z = +r[2] || 0, w = r[3] != null ? +r[3] : 1;
  const ql = Math.hypot(x, y, z, w) || 1;
  x /= ql; y /= ql; z /= ql; w /= ql;
  const sx = +s[0] === 0 ? 0 : (+s[0] || 1), sy = +s[1] === 0 ? 0 : (+s[1] || 1), sz = +s[2] === 0 ? 0 : (+s[2] || 1);
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return new Float64Array([
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    +t[0] || 0, +t[1] || 0, +t[2] || 0, 1
  ]);
}

function glbTris(doc) {
  if (!doc || !doc.json || typeof doc.json !== 'object') throw new Error(_glbL('Geçersiz glTF belgesi', 'Invalid glTF document'));
  const json = doc.json;
  const bufs = Array.isArray(doc.buffers) && doc.buffers.length ? doc.buffers : [doc.bin ? _glbU8(doc.bin) : new Uint8Array(0)];
  const mats = Array.isArray(json.materials) ? json.materials : [];
  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  const scenes = Array.isArray(json.scenes) ? json.scenes : [];
  const scIdx = json.scene != null ? json.scene : (scenes.length ? 0 : -1);
  if (scIdx < 0) return [];
  if (!Number.isInteger(scIdx) || scIdx < 0 || scIdx >= scenes.length) throw new Error(_glbL('Geçersiz sahne dizini', 'Invalid scene index'));
  const sc = scenes[scIdx];
  if (!sc || typeof sc !== 'object') return [];

  const buckets = new Map();
  const getBucket = mi => {
    const key = mi == null ? -1 : mi;
    if (key >= 0 && (!Number.isInteger(key) || key >= mats.length)) throw new Error(_glbL('Geçersiz malzeme dizini', 'Invalid material index'));
    if (buckets.has(key)) return buckets.get(key);
    const m = key >= 0 ? (mats[key] || {}) : {};
    const pbr = m.pbrMetallicRoughness || {};
    const bcf = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [1, 1, 1, 1];
    const color = _glbLinHex(+bcf[0] === +bcf[0] ? +bcf[0] : 1, +bcf[1] === +bcf[1] ? +bcf[1] : 1, +bcf[2] === +bcf[2] ? +bcf[2] : 1);
    const a = m.alphaMode === 'OPAQUE' ? 1 : _glbClamp(bcf[3] != null && Number.isFinite(+bcf[3]) ? +bcf[3] : 1, 0, 1);
    const b = { key, color, a, pos: [], idx: [], vc: 0 };
    buckets.set(key, b);
    return b;
  };

  const visiting = new Set();
  const idMat = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const walk = (ni, parentMat, depth) => {
    if (depth > GLB_MAX_DEPTH) throw new Error(_glbL('Düğüm hiyerarşisi çok derin', 'Node hierarchy exceeds max depth'));
    if (!Number.isInteger(ni) || ni < 0 || ni >= nodes.length) throw new Error(_glbL('Geçersiz düğüm dizini', 'Invalid node index'));
    if (visiting.has(ni)) throw new Error(_glbL('Düğüm hiyerarşisinde döngü var', 'Cycle in node hierarchy'));
    visiting.add(ni);
    const n = nodes[ni] || {};
    const wm = _glbMat4Mul(parentMat, _glbNodeMat(n));
    if (n.mesh != null) {
      if (!Number.isInteger(n.mesh) || n.mesh < 0 || n.mesh >= meshes.length) throw new Error(_glbL('Geçersiz ağ dizini', 'Invalid mesh index'));
      const msh = meshes[n.mesh];
      const flip = _glbDet3(wm) < 0;
      for (const prim of (msh && msh.primitives) || []) {
        const mode = prim.mode != null ? prim.mode : 4;
        if (mode >= 0 && mode <= 3) continue;
        if (mode < 4 || mode > 6) throw new Error(_glbL('Desteklenmeyen primitive modu', 'Unsupported primitive mode'));
        const attrs = prim.attributes || {};
        if (attrs.POSITION == null) continue;
        const pArr = _glbReadAccessor(json, bufs, attrs.POSITION, 'VEC3', false);
        const vCount = (pArr.length / 3) | 0;
        if (!vCount) continue;
        let rawIdx;
        if (prim.indices != null) {
          rawIdx = _glbReadAccessor(json, bufs, prim.indices, 'SCALAR', true);
          for (let i = 0; i < rawIdx.length; i++) if (rawIdx[i] >= vCount) throw new Error(_glbL('Üçgen dizini sınır dışında', 'Vertex index out of bounds'));
        } else {
          rawIdx = new Uint32Array(vCount);
          for (let i = 0; i < vCount; i++) rawIdx[i] = i;
        }
        const bk = getBucket(prim.material);
        const vo = bk.vc;
        for (let i = 0; i < vCount; i++) {
          const x = pArr[i * 3], y = pArr[i * 3 + 1], z = pArr[i * 3 + 2];
          bk.pos.push(
            wm[0] * x + wm[4] * y + wm[8] * z + wm[12],
            wm[1] * x + wm[5] * y + wm[9] * z + wm[13],
            wm[2] * x + wm[6] * y + wm[10] * z + wm[14]
          );
        }
        bk.vc += vCount;
        const pushTri = (a, b, c) => {
          if (a === b || b === c || a === c) return;
          bk.idx.push(vo + a, vo + (flip ? c : b), vo + (flip ? b : c));
        };
        if (mode === 4) {
          for (let i = 0; i + 2 < rawIdx.length; i += 3) pushTri(rawIdx[i], rawIdx[i + 1], rawIdx[i + 2]);
        } else if (mode === 5) {
          for (let i = 0; i + 2 < rawIdx.length; i++) {
            if (i & 1) pushTri(rawIdx[i + 1], rawIdx[i], rawIdx[i + 2]);
            else pushTri(rawIdx[i], rawIdx[i + 1], rawIdx[i + 2]);
          }
        } else {
          for (let i = 1; i + 1 < rawIdx.length; i++) pushTri(rawIdx[0], rawIdx[i], rawIdx[i + 1]);
        }
      }
    }
    if (Array.isArray(n.children)) for (const ch of n.children) walk(ch, wm, depth + 1);
    visiting.delete(ni);
  };
  for (const ni of sc.nodes || []) walk(ni, idMat, 0);

  const out = [];
  for (const b of buckets.values()) {
    if (!b.idx.length) continue;
    const g = { color: b.color, a: b.a, pos: new Float32Array(b.pos), idx: new Uint32Array(b.idx) };
    Object.defineProperty(g, 'mat', { value: b.key });
    out.push(g);
  }
  return out;
}

function glbSimplify(groups, maxTris = 6000) {
  if (!Array.isArray(groups) || !groups.length) return [];
  let totalTris = 0, maxV = 0;
  for (const g of groups) {
    if (!g || !g.idx || !g.pos) continue;
    totalTris += (g.idx.length / 3) | 0;
    const vc = (g.pos.length / 3) | 0;
    if (vc > maxV) maxV = vc;
  }
  if (totalTris <= maxTris) return groups;

  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const g of groups) {
    const p = g.pos;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6);

  // Hızlı yeniden kullanılabilir açık-adresli karma tabloları (adım başına ayırma yok)
  let vCap = 1024;
  while (vCap < Math.min(maxV * 2, 1 << 22)) vCap <<= 1;
  const vMask = vCap - 1;
  const htX = new Int32Array(vCap), htY = new Int32Array(vCap), htZ = new Int32Array(vCap);
  const htCid = new Int32Array(vCap), htVSt = new Int32Array(vCap);
  const cid = new Int32Array(maxV), vSt = new Int32Array(maxV);

  let tCap = 1024;
  while (tCap < Math.max(256, maxTris * 4)) tCap <<= 1;
  const tMask = tCap - 1;
  const tA = new Int32Array(tCap), tB = new Int32Array(tCap), tC = new Int32Array(tCap), tSt = new Int32Array(tCap);
  let vGen = 1, tGen = 1;

  const countAt = res => {
    const inv = res / span;
    let total = 0;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi], pos = g.pos, idx = g.idx, nIdx = idx.length;
      if (nIdx < 3) continue;
      vGen++; tGen++;
      let nCid = 0;
      const getC = v => {
        if (vSt[v] === vGen) return cid[v];
        vSt[v] = vGen;
        const ix = Math.floor((pos[v * 3] - minX) * inv);
        const iy = Math.floor((pos[v * 3 + 1] - minY) * inv);
        const iz = Math.floor((pos[v * 3 + 2] - minZ) * inv);
        let h = (((ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791)) >>> 0) & vMask;
        while (htVSt[h] === vGen) {
          if (htX[h] === ix && htY[h] === iy && htZ[h] === iz) return (cid[v] = htCid[h]);
          h = (h + 1) & vMask;
        }
        htVSt[h] = vGen; htX[h] = ix; htY[h] = iy; htZ[h] = iz;
        const id = nCid++;
        htCid[h] = id; cid[v] = id;
        return id;
      };
      for (let i = 0; i + 2 < nIdx; i += 3) {
        const c0 = getC(idx[i]), c1 = getC(idx[i + 1]), c2 = getC(idx[i + 2]);
        if (c0 === c1 || c1 === c2 || c0 === c2) continue;
        let a = c0, b = c1, c = c2, tmp;
        if (a > b) { tmp = a; a = b; b = tmp; }
        if (b > c) { tmp = b; b = c; c = tmp; }
        if (a > b) { tmp = a; a = b; b = tmp; }
        let th = (((a * 73856093) ^ (b * 19349663) ^ (c * 83492791)) >>> 0) & tMask;
        let dup = false;
        while (tSt[th] === tGen) {
          if (tA[th] === a && tB[th] === b && tC[th] === c) { dup = true; break; }
          th = (th + 1) & tMask;
        }
        if (dup) continue;
        tSt[th] = tGen; tA[th] = a; tB[th] = b; tC[th] = c;
        if (++total > maxTris) return total;
      }
    }
    return total;
  };

  let lo = 1, hi = 2, best = 1;
  if (countAt(1) > maxTris) { lo = 0.5; hi = 1; best = 0.5; }
  else while (hi <= 65536 && countAt(hi) <= maxTris) { best = hi; lo = hi; hi *= 2; }
  for (let it = 0; it < 16; it++) {
    const mid = 0.5 * (lo + hi);
    if (countAt(mid) <= maxTris) { best = mid; lo = mid; } else hi = mid;
  }

  // Seçilen ızgara çözünürlüğünde küme merkezlerini ve yeni üçgenleri kur
  const inv = best / span, out = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi], pos = g.pos, idx = g.idx, vc = (pos.length / 3) | 0;
    if (idx.length < 3 || !vc) continue;
    vGen++; tGen++;
    let nCid = 0;
    const sumX = [], sumY = [], sumZ = [], cnt = [];
    for (let v = 0; v < vc; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const ix = Math.floor((x - minX) * inv), iy = Math.floor((y - minY) * inv), iz = Math.floor((z - minZ) * inv);
      let h = (((ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791)) >>> 0) & vMask;
      while (htVSt[h] === vGen && (htX[h] !== ix || htY[h] !== iy || htZ[h] !== iz)) h = (h + 1) & vMask;
      let id;
      if (htVSt[h] === vGen) id = htCid[h];
      else {
        htVSt[h] = vGen; htX[h] = ix; htY[h] = iy; htZ[h] = iz;
        id = nCid++; htCid[h] = id; sumX.push(0); sumY.push(0); sumZ.push(0); cnt.push(0);
      }
      cid[v] = id; sumX[id] += x; sumY[id] += y; sumZ[id] += z; cnt[id]++;
    }
    const outIdx = [];
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const c0 = cid[idx[i]], c1 = cid[idx[i + 1]], c2 = cid[idx[i + 2]];
      if (c0 === c1 || c1 === c2 || c0 === c2) continue;
      let a = c0, b = c1, c = c2, tmp;
      if (a > b) { tmp = a; a = b; b = tmp; }
      if (b > c) { tmp = b; b = c; c = tmp; }
      if (a > b) { tmp = a; a = b; b = tmp; }
      let th = (((a * 73856093) ^ (b * 19349663) ^ (c * 83492791)) >>> 0) & tMask;
      let dup = false;
      while (tSt[th] === tGen) {
        if (tA[th] === a && tB[th] === b && tC[th] === c) { dup = true; break; }
        th = (th + 1) & tMask;
      }
      if (dup) continue;
      tSt[th] = tGen; tA[th] = a; tB[th] = b; tC[th] = c;
      outIdx.push(c0, c1, c2);
    }
    if (!outIdx.length) continue;
    const remap = new Int32Array(nCid).fill(-1), outPos = [];
    for (let i = 0; i < outIdx.length; i++) {
      const c = outIdx[i];
      let nc = remap[c];
      if (nc < 0) {
        nc = outPos.length / 3; remap[c] = nc;
        const n = cnt[c] || 1;
        outPos.push(sumX[c] / n, sumY[c] / n, sumZ[c] / n);
      }
      outIdx[i] = nc;
    }
    const ng = { color: g.color, a: g.a, pos: new Float32Array(outPos), idx: new Uint32Array(outIdx) };
    if (g.mat !== undefined) Object.defineProperty(ng, 'mat', { value: g.mat });
    out.push(ng);
  }
  return out;
}

function _glbBuildFromDoc(doc, name, opts = {}) {
  const colors = opts && (opts.colors || (Array.isArray(opts) ? opts : null));
  let groups = glbTris(doc);
  if (colors) {
    groups = groups.map(g => {
      const c = g.mat != null && colors[g.mat];
      if (!c || !/^#[0-9a-f]{6}$/i.test(c)) return g;
      const ng = { color: c.toLowerCase(), a: g.a, pos: g.pos, idx: g.idx };
      Object.defineProperty(ng, 'mat', { value: g.mat });
      return ng;
    });
  }
  const maxTris = Math.min(GLB_TRIS_MAX, opts && +opts.maxTris > 0 ? +opts.maxTris : 6000);
  groups = glbSimplify(groups, maxTris);
  if (!groups.length) throw new Error(_glbL('Modelde üçgen geometri bulunamadı', 'No triangle geometry found in model'));

  // En fazla 24 malzeme grubu: en küçük grubu en yakın renktekiyle birleştir (tek saydam grubu koru)
  const work = groups.map(g => ({ color: g.color, a: g.a, pos: g.pos, idx: g.idx }));
  while (work.length > 24) {
    let si = 0, bestScore = Infinity;
    for (let i = 0; i < work.length; i++) {
      const op = work[i].a < 0.98;
      const sameOp = work.some((x, j) => j !== i && (x.a < 0.98) === op);
      const sc = (sameOp ? 0 : 1e9) + work[i].idx.length;
      if (sc < bestScore) { bestScore = sc; si = i; }
    }
    const sm = work.splice(si, 1)[0], [sr, sg, sb] = _glbHexRgb(sm.color), smOp = sm.a < 0.98;
    let ti = 0, bestD = Infinity;
    for (let i = 0; i < work.length; i++) {
      const [r, g, b] = _glbHexRgb(work[i].color);
      const pen = (work[i].a < 0.98) !== smOp ? 1e6 : 0;
      const d = (r - sr) * (r - sr) + (g - sg) * (g - sg) + (b - sb) * (b - sb) + pen;
      if (d < bestD) { bestD = d; ti = i; }
    }
    const tg = work[ti], vo = (tg.pos.length / 3) | 0;
    const np = new Float32Array(tg.pos.length + sm.pos.length);
    np.set(tg.pos, 0); np.set(sm.pos, tg.pos.length);
    const ni = new Uint32Array(tg.idx.length + sm.idx.length);
    ni.set(tg.idx, 0);
    for (let k = 0; k < sm.idx.length; k++) ni[tg.idx.length + k] = sm.idx[k] + vo;
    tg.pos = np; tg.idx = ni;
  }

  // Kullanılmayan köşeleri temizle ve > 65535 köşeli grupları böl
  const chunks = [];
  for (const g of work) {
    const vc = (g.pos.length / 3) | 0, remap = new Int32Array(vc).fill(-1);
    let cPos = [], cIdx = [], cVc = 0;
    const flush = () => {
      if (!cIdx.length) return;
      chunks.push({ color: g.color, a: g.a, pos: new Float32Array(cPos), idx: new Uint16Array(cIdx) });
      remap.fill(-1); cPos = []; cIdx = []; cVc = 0;
    };
    for (let t = 0; t + 2 < g.idx.length; t += 3) {
      const a = g.idx[t], b = g.idx[t + 1], c = g.idx[t + 2];
      let need = 0;
      if (remap[a] < 0) need++;
      if (b !== a && remap[b] < 0) need++;
      if (c !== a && c !== b && remap[c] < 0) need++;
      if (cVc + need > 65535) flush();
      for (const v of [a, b, c]) {
        let nv = remap[v];
        if (nv < 0) {
          nv = cVc++; remap[v] = nv;
          cPos.push(g.pos[v * 3], g.pos[v * 3 + 1], g.pos[v * 3 + 2]);
        }
        cIdx.push(nv);
      }
    }
    flush();
  }

  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const c of chunks) {
    const p = c.pos;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  const dx = maxX - minX, dy = maxY - minY, dz = maxZ - minZ, biggest = Math.max(dx, dy, dz);
  const scale = biggest > 50 ? 0.1 : biggest > 10 ? 1 : 100;
  const w = _glbClamp(Math.round(dx * scale * 10) / 10, 1, 2000);
  const d = _glbClamp(Math.round(dz * scale * 10) / 10, 1, 2000);
  const h = _glbClamp(Math.round(dy * scale * 10) / 10, 1, 2000);

  let tris = 0;
  const m = chunks.map(c => {
    const vc = (c.pos.length / 3) | 0, vb = new Uint8Array(vc * 6), vdv = new DataView(vb.buffer);
    for (let i = 0; i < vc; i++) {
      const qx = dx > 1e-9 ? Math.round(_glbClamp((c.pos[i * 3] - minX) / dx, 0, 1) * 65535) : 32768;
      const qy = dy > 1e-9 ? Math.round(_glbClamp((c.pos[i * 3 + 1] - minY) / dy, 0, 1) * 65535) : 0;
      const qz = dz > 1e-9 ? Math.round(_glbClamp((c.pos[i * 3 + 2] - minZ) / dz, 0, 1) * 65535) : 32768;
      vdv.setUint16(i * 6, qx, true);
      vdv.setUint16(i * 6 + 2, qy, true);
      vdv.setUint16(i * 6 + 4, qz, true);
    }
    const ib = new Uint8Array(c.idx.length * 2), idv = new DataView(ib.buffer);
    for (let i = 0; i < c.idx.length; i++) idv.setUint16(i * 2, c.idx[i], true);
    tris += (c.idx.length / 3) | 0;
    const grp = { c: c.color, v: _glbB64Enc(vb), i: _glbB64Enc(ib) };
    if (c.a < 0.98) grp.o = Math.round(c.a * 100) / 100;
    return grp;
  });

  const id = 'm_' + (typeof uid === 'function' ? uid() + uid() : Math.random().toString(36).slice(2, 10));
  return { id: id.slice(0, 32), name: _glbCleanName(name), w, d, h, tris, m };
}

function glbModel(bytes, name, opts) {
  return _glbBuildFromDoc(glbParse(bytes), name, opts);
}

async function glbTexColors(doc) {
  const out = {};
  if (!doc || !doc.json || !Array.isArray(doc.json.materials)) return out;
  if (typeof createImageBitmap !== 'function' || typeof Blob !== 'function') return out;
  const json = doc.json, texs = json.textures || [], imgs = json.images || [], bvs = json.bufferViews || [];
  const bufs = Array.isArray(doc.buffers) && doc.buffers.length ? doc.buffers : [doc.bin ? _glbU8(doc.bin) : new Uint8Array(0)];
  let cv = null, ctx = null;
  const getCtx = () => {
    if (ctx) return ctx;
    if (typeof document !== 'undefined') cv = document.createElement('canvas');
    else if (typeof OffscreenCanvas !== 'undefined') cv = new OffscreenCanvas(8, 8);
    if (!cv) return null;
    cv.width = 8; cv.height = 8;
    ctx = cv.getContext('2d', { willReadFrequently: true }) || cv.getContext('2d');
    return ctx;
  };
  for (let mi = 0; mi < json.materials.length; mi++) {
    try {
      const m = json.materials[mi], pbr = m && m.pbrMetallicRoughness;
      const ti = pbr && pbr.baseColorTexture && pbr.baseColorTexture.index;
      if (!Number.isInteger(ti) || !texs[ti]) continue;
      const si = texs[ti].source, imgDef = Number.isInteger(si) ? imgs[si] : null;
      if (!imgDef) continue;
      let bytes = null, mime = imgDef.mimeType || 'image/png';
      if (Number.isInteger(imgDef.bufferView) && bvs[imgDef.bufferView]) {
        const bv = bvs[imgDef.bufferView], buf = bufs[bv.buffer], off = bv.byteOffset || 0, len = bv.byteLength;
        if (buf && off >= 0 && len > 0 && off + len <= buf.byteLength) bytes = buf.subarray(off, off + len);
      } else if (typeof imgDef.uri === 'string') {
        const d = _glbDataUri(imgDef.uri);
        if (d) { bytes = d.bytes; if (!imgDef.mimeType) mime = d.mime; }
      }
      if (!bytes || !bytes.byteLength) continue;
      const c2 = getCtx();
      if (!c2) break;
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
      c2.clearRect(0, 0, 8, 8);
      c2.drawImage(bmp, 0, 0, 8, 8);
      if (typeof bmp.close === 'function') bmp.close();
      const px = c2.getImageData(0, 0, 8, 8).data;
      let sr = 0, sg = 0, sb = 0;
      for (let k = 0; k < px.length; k += 4) {
        sr += _glbSrgbLin(px[k] / 255);
        sg += _glbSrgbLin(px[k + 1] / 255);
        sb += _glbSrgbLin(px[k + 2] / 255);
      }
      const n = px.length / 4 || 1, bcf = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [1, 1, 1, 1];
      out[mi] = _glbLinHex(
        (sr / n) * (+bcf[0] === +bcf[0] ? +bcf[0] : 1),
        (sg / n) * (+bcf[1] === +bcf[1] ? +bcf[1] : 1),
        (sb / n) * (+bcf[2] === +bcf[2] ? +bcf[2] : 1)
      );
    } catch (_) { }
  }
  return out;
}

async function glbImport(bytes, name) {
  const doc = glbParse(bytes);
  let colors = {};
  try { colors = await glbTexColors(doc); } catch (_) { colors = {}; }
  return _glbBuildFromDoc(doc, name, { colors });
}

function cleanModels(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    if (out.length >= GLB_MODEL_MAX) break;
    try {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      if (typeof raw.id !== 'string' || !/^[\w-]{1,32}$/.test(raw.id)) continue;
      if (typeof raw.name !== 'string') continue;
      const name = raw.name.replace(/["<>`\x00-\x1f\x7f]/g, '').trim().slice(0, 60);
      if (!name) continue;
      const w = raw.w, d = raw.d, h = raw.h;
      if (![w, d, h].every(v => typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 2000)) continue;
      if (!Array.isArray(raw.m) || raw.m.length < 1 || raw.m.length > 24) continue;
      const ms = [];
      let tris = 0, ok = true;
      for (const g of raw.m) {
        if (!g || typeof g !== 'object' || Array.isArray(g)) { ok = false; break; }
        if (typeof g.c !== 'string' || !/^#[0-9a-f]{6}$/i.test(g.c)) { ok = false; break; }
        let oVal;
        if (g.o !== undefined) {
          if (typeof g.o !== 'number' || !Number.isFinite(g.o) || g.o <= 0 || g.o > 1) { ok = false; break; }
          if (g.o < 0.98) oVal = g.o;
        }
        const vb = _glbB64Dec(g.v), ib = _glbB64Dec(g.i);
        if (!vb || !ib || !vb.byteLength || !ib.byteLength || vb.byteLength % 6 !== 0 || ib.byteLength % 6 !== 0) { ok = false; break; }
        const vc = vb.byteLength / 6, ic = ib.byteLength / 2, idv = new DataView(ib.buffer, ib.byteOffset, ib.byteLength);
        for (let k = 0; k < ic; k++) if (idv.getUint16(k * 2, true) >= vc) { ok = false; break; }
        if (!ok) break;
        tris += ib.byteLength / 6;
        if (tris > GLB_TRIS_MAX) { ok = false; break; }
        const cg = { c: g.c.toLowerCase(), v: g.v, i: g.i };
        if (oVal !== undefined) cg.o = oVal;
        ms.push(cg);
      }
      if (!ok || tris < 1) continue;
      out.push({ id: raw.id, name, w, d, h, tris, m: ms });
    } catch (_) { }
  }
  return out;
}

function modelMesh(model) {
  if (!model || !Array.isArray(model.m)) return [];
  const hit = GLB_MESH_CACHE.get(model);
  if (hit) return hit;
  const out = model.m.map(g => {
    const vb = _glbB64Dec(g.v) || new Uint8Array(0), ib = _glbB64Dec(g.i) || new Uint8Array(0);
    const vdv = new DataView(vb.buffer, vb.byteOffset, vb.byteLength);
    const idv = new DataView(ib.buffer, ib.byteOffset, ib.byteLength);
    const nv = (vb.byteLength / 6) | 0, ni = (ib.byteLength / 2) | 0;
    const pos = new Float32Array(nv * 3), idx = new Uint16Array(ni);
    for (let i = 0; i < nv; i++) {
      pos[i * 3] = vdv.getUint16(i * 6, true) / 65535;
      pos[i * 3 + 1] = vdv.getUint16(i * 6 + 2, true) / 65535;
      pos[i * 3 + 2] = vdv.getUint16(i * 6 + 4, true) / 65535;
    }
    for (let i = 0; i < ni; i++) idx[i] = idv.getUint16(i * 2, true);
    return { c: g.c, o: g.o != null && g.o < 0.98 ? g.o : 1, pos, idx };
  });
  GLB_MESH_CACHE.set(model, out);
  return out;
}

// 40° üzerindeki yüz açılarında köşeleri ayırıp gerçek ölçülere göre alan-ağırlıklı normaller üret
function modelNormals(pos, idx, w, h, d) {
  const nVert = (pos.length / 3) | 0, nTri = (idx.length / 3) | 0;
  const sx = new Float32Array(nVert), sy = new Float32Array(nVert), sz = new Float32Array(nVert);
  for (let i = 0; i < nVert; i++) {
    sx[i] = (pos[i * 3] - 0.5) * w;
    sy[i] = pos[i * 3 + 1] * h;
    sz[i] = (pos[i * 3 + 2] - 0.5) * d;
  }
  const fnx = new Float32Array(nTri), fny = new Float32Array(nTri), fnz = new Float32Array(nTri);
  const wnx = new Float32Array(nTri), wny = new Float32Array(nTri), wnz = new Float32Array(nTri);
  const deg = new Int32Array(nVert);
  for (let t = 0; t < nTri; t++) {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    deg[a]++; deg[b]++; deg[c]++;
    const ex1 = sx[b] - sx[a], ey1 = sy[b] - sy[a], ez1 = sz[b] - sz[a];
    const ex2 = sx[c] - sx[a], ey2 = sy[c] - sy[a], ez2 = sz[c] - sz[a];
    const cx = ey1 * ez2 - ez1 * ey2, cy = ez1 * ex2 - ex1 * ez2, cz = ex1 * ey2 - ey1 * ex2;
    wnx[t] = cx; wny[t] = cy; wnz[t] = cz;
    const l = Math.hypot(cx, cy, cz);
    if (l > 1e-12) { fnx[t] = cx / l; fny[t] = cy / l; fnz[t] = cz / l; } else { fny[t] = 1; }
  }
  const adjOff = new Int32Array(nVert + 1);
  for (let i = 0; i < nVert; i++) adjOff[i + 1] = adjOff[i] + deg[i];
  const adjTri = new Int32Array(adjOff[nVert]), adjCor = new Uint8Array(adjOff[nVert]), cur = adjOff.slice();
  for (let t = 0; t < nTri; t++) {
    for (let c = 0; c < 3; c++) {
      const v = idx[t * 3 + c], p = cur[v]++;
      adjTri[p] = t; adjCor[p] = c;
    }
  }

  const outPos = [], outNor = [], outIdx = new Uint32Array(nTri * 3), seen = new Uint8Array(adjOff[nVert]);
  let outVc = 0;
  for (let v = 0; v < nVert; v++) {
    const a0 = adjOff[v], a1 = adjOff[v + 1];
    for (let i = a0; i < a1; i++) {
      if (seen[i]) continue;
      seen[i] = 1;
      const q = [i];
      let nx = 0, ny = 0, nz = 0;
      for (let qi = 0; qi < q.length; qi++) {
        const p = q[qi], t = adjTri[p];
        nx += wnx[t]; ny += wny[t]; nz += wnz[t];
        outIdx[t * 3 + adjCor[p]] = outVc;
        for (let j = a0; j < a1; j++) {
          if (seen[j]) continue;
          const t2 = adjTri[j];
          if (fnx[t] * fnx[t2] + fny[t] * fny[t2] + fnz[t] * fnz[t2] >= GLB_COS40) { seen[j] = 1; q.push(j); }
        }
      }
      const nl = Math.hypot(nx, ny, nz);
      if (nl > 1e-12) { nx /= nl; ny /= nl; nz /= nl; } else { const t = adjTri[i]; nx = fnx[t]; ny = fny[t]; nz = fnz[t]; }
      outPos.push(sx[v], sy[v], sz[v]);
      outNor.push(nx, ny, nz);
      outVc++;
    }
  }
  return {
    pos: new Float32Array(outPos),
    nor: new Float32Array(outNor),
    idx: outVc <= 65535 ? new Uint16Array(outIdx) : outIdx,
  };
}

function model3D(g, o, C, model) {
  const groups = modelMesh(model);
  if (!groups.length) return;
  const w = +o.w || model.w || 100, h = +o.h || model.h || 100, d = +o.d || model.d || 100;
  const key = model.id + '|' + w + '|' + h + '|' + d;
  let geos = GLB_GEO_CACHE.get(key);
  if (!geos) {
    geos = groups.map(grp => {
      const nm = modelNormals(grp.pos, grp.idx, w, h, d);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(nm.pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nm.nor, 3));
      geo.setIndex(new THREE.BufferAttribute(nm.idx, 1));
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      return geo;
    });
    if (GLB_GEO_CACHE.size >= GLB_GEO_MAX) GLB_GEO_CACHE.delete(GLB_GEO_CACHE.keys().next().value);
    GLB_GEO_CACHE.set(key, geos);
  }
  const tint = typeof o.tint === 'string' && /^#[0-9a-f]{6}$/i.test(o.tint) ? o.tint : null;
  for (let i = 0; i < groups.length; i++) {
    const grp = groups[i], opaque = !(grp.o < 0.98);
    const col = opaque && tint ? tint : grp.c;
    const mat = C.pmat(col, opaque ? undefined : 'glass');
    const m = new THREE.Mesh(geos[i], mat);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
}

function _glbHull2D(pts) {
  if (pts.length < 3) return pts;
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function modelPlanSvg(o, model, stroke, outline = false) {
  let hulls = GLB_SVG_CACHE.get(model);
  if (!hulls) {
    const groups = modelMesh(model), list = [];
    for (const grp of groups) {
      const p = grp.pos, nv = (p.length / 3) | 0, pts = [];
      let minY = 1;
      for (let i = 0; i < nv; i++) {
        pts.push([p[i * 3] - 0.5, p[i * 3 + 2] - 0.5]);
        if (p[i * 3 + 1] < minY) minY = p[i * 3 + 1];
      }
      const hull = _glbHull2D(pts);
      if (hull.length < 3) continue;
      let area = 0;
      for (let i = 0; i < hull.length; i++) {
        const a = hull[i], b = hull[(i + 1) % hull.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
      area = Math.abs(area) * 0.5;
      if (area < 1e-6) continue;
      list.push({ hull, c: /^#[0-9a-f]{6}$/i.test(grp.c) ? grp.c.toLowerCase() : '#cbd5e1', o: grp.o, area, minY });
    }
    list.sort((a, b) => b.area - a.area);
    hulls = list.slice(0, 12).sort((a, b) => (Math.abs(a.minY - b.minY) > 0.02 ? a.minY - b.minY : b.area - a.area));
    GLB_SVG_CACHE.set(model, hulls);
  }
  const w = +o.w || model.w || 100, d = +o.d || model.d || 100;
  const sk = typeof stroke === 'string' && /^#[0-9a-f]{3,6}$/i.test(stroke) ? stroke : '#334155';
  const tint = typeof o.tint === 'string' && /^#[0-9a-f]{6}$/i.test(o.tint) ? o.tint.toLowerCase() : null;
  const r1 = v => Math.round(v * 10) / 10;
  return hulls.map(h => {
    const fill = !(h.o < 0.98) && tint ? tint : h.c;
    const pts = h.hull.map(([u, v]) => r1(u * w) + ',' + r1(v * d)).join(' ');
    return `<polygon points="${pts}" fill="${fill}" fill-opacity="${outline ? 0 : 0.85}" stroke="${sk}" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  }).join('');
}

/* ---------- Uygulamaya bağlantı ----------
   İçe aktarılan model P.lib.models içinde bir kez durur; eşya ona o.mdl = <model id> ile bağlanır (kopyalar veriyi çoğaltmaz).
   Model bulunamazsa eşya düz kutu olarak kalır. Başka sekmeye yapıştırınca model de gider (modelsAdopt). */
function modelOf(o) {
  const l = o && o.mdl && P && P.lib && P.lib.models;
  return (Array.isArray(l) && l.find(m => m.id === o.mdl)) || null;
}
const modelDef = m => ({ id: 'glb', name: m.name, en: m.name, icon: '📦', k: 'rect', w: m.w, d: m.d, h: m.h, color: '#cbd5e1', extra: { mdl: m.id } });
function modelsAdopt(objs) {
  for (const o of objs) {
    if (!o || !o.mdl || modelOf(o)) continue;
    const m = tabs.map(t => ((t.P && t.P.lib && t.P.lib.models) || []).find(x => x.id === o.mdl)).find(Boolean);
    if (m) (P.lib.models = P.lib.models || []).push(JSON.parse(JSON.stringify(m)));
  }
}
async function openGlbFile(file) {
  if (typeof collabReadOnly === 'function' && collabReadOnly()) { collabViewerToast(); return null; }
  if (file.size > 80 * 1048576) { toast(L('Model çok büyük (en çok 80 MB)', 'The model is too large (80 MB at most)')); return null; }
  const proj = P;
  try {
    const raw = await file.arrayBuffer(), gltf = /\.gltf$/i.test(file.name);
    const m = await withBusy(L('Model okunuyor…', 'Reading the model…'), () => glbImport(gltf ? new TextDecoder().decode(raw) : new Uint8Array(raw), file.name.replace(/\.[^.]+$/, '')));
    if (P !== proj) return null; // beklerken sekme değişti
    const l = P.lib.models = P.lib.models || [];
    if (l.length >= GLB_MODEL_MAX) { toast(L(`Bir projede en çok ${GLB_MODEL_MAX} model olur: ⬡ Kütüphanem’den birini silin`, `A project holds at most ${GLB_MODEL_MAX} models: delete one in ⬡ My library`)); return null; }
    l.push(m); commit(); buildLib(); startPlace('furn', modelDef(m));
    toast(L(`“${m.name}” kütüphanene eklendi (${Math.round(m.w)}×${Math.round(m.d)}×${Math.round(m.h)} cm): yerleştirmek için plana tıkla`, `“${m.name}” added to your library (${Math.round(m.w)}×${Math.round(m.d)}×${Math.round(m.h)} cm): click the plan to place it`));
    return m;
  } catch (e) { toast(L('Model açılamadı: ', 'Could not open the model: ') + ((e && e.message) || e)); return null; }
}
function modelDelete(id) {
  const m = ((P.lib && P.lib.models) || []).find(x => x.id === id); if (!m) return;
  const n = P.floors.reduce((s, f) => s + f.furn.filter(o => o.mdl === id).length, 0);
  askConfirm(L(`“${m.name}” modeli silinsin mi?`, `Delete the model “${m.name}”?`) + (n ? L(` Plandaki ${n} eşya düz kutuya döner.`, ` ${n} item(s) in the plan turn into plain boxes.`) : ''), { ok: L('Sil', 'Delete'), danger: true }).then(ok => {
    const i = P.lib.models ? P.lib.models.findIndex(x => x.id === id) : -1; if (ok !== true || i < 0) return;
    P.lib.models.splice(i, 1); if (placing && placing.def.extra && placing.def.extra.mdl === id) setTool('select');
    commit(); buildLib(); refresh(); if (ui.view3d && T3) schedBuild3D();
  });
}

function modelFaces(o, model) {
  const groups = modelMesh(model);
  const w = +o.w || model.w || 100, d = +o.d || model.d || 100, h = +o.h || model.h || 100;
  const tint = typeof o.tint === 'string' && /^#[0-9a-f]{6}$/i.test(o.tint) ? o.tint.toLowerCase() : null;
  return groups.map(grp => {
    const p = grp.pos, idx = grp.idx, faces = [];
    const pt = i => [_glbR((p[i * 3] - 0.5) * w), _glbR(-(p[i * 3 + 2] - 0.5) * d), _glbR(p[i * 3 + 1] * h)];
    for (let t = 0; t + 2 < idx.length; t += 3) faces.push([pt(idx[t]), pt(idx[t + 1]), pt(idx[t + 2])]);
    return { faces, c: !(grp.o < 0.98) && tint ? tint : grp.c, o: grp.o };
  });
}
