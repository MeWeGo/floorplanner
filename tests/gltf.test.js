/* glTF 2.0 / GLB dışa ve içe aktarım testleri. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { read, fnSrcOf, constLineOf } = require('./helpers/repo');

const src = read('js/gltf.js');

// Tam js/gltf.js dosyasını küçük sahte yardımcılarla çalıştır
function loadGltf(extraEnv = {}) {
  const toasts = [];
  const env = {
    L: (tr, en) => en,
    uid: (() => { let n = 1; return () => 'id' + (n++); })(),
    toast: m => toasts.push(m),
    fname: ext => 'test.' + ext,
    INST_LAYER: 31,
    SURF: { wood: [0.55, 0, 0.5, 0], chrome: [0.1, 1, 0, 120] },
    ...extraEnv,
  };
  const keys = Object.keys(env);
  const exports = [
    'glbWrite', 'glbMeshes', 'glbExport', 'glbDownload',
    'glbParse', 'glbTris', 'glbSimplify', 'glbModel', 'glbTexColors', 'glbImport',
    'cleanModels', 'modelMesh', 'modelNormals', 'model3D', 'modelPlanSvg', 'modelFaces',
  ];
  const fn = new Function(...keys, `${src}\nreturn { ${exports.join(', ')} };`);
  const mod = fn(...keys.map(k => env[k]));
  mod._toasts = toasts;
  return mod;
}

const G = loadGltf();

// Sağ elli birim küp (0..1, 8 köşe, 12 üçgen, dışa bakan CCW)
function unitCubeData(x0 = 0, y0 = 0, z0 = 0, sx = 1, sy = 1, sz = 1) {
  const c = [
    [x0, y0, z0], [x0 + sx, y0, z0], [x0 + sx, y0 + sy, z0], [x0, y0 + sy, z0],
    [x0, y0, z0 + sz], [x0 + sx, y0, z0 + sz], [x0 + sx, y0 + sy, z0 + sz], [x0, y0 + sy, z0 + sz],
  ];
  const pos = new Float32Array(c.flat());
  const idx = new Uint16Array([
    0, 2, 1, 0, 3, 2, // -z
    4, 5, 6, 4, 6, 7, // +z
    0, 4, 7, 0, 7, 3, // -x
    1, 2, 6, 1, 6, 5, // +x
    0, 1, 5, 0, 5, 4, // -y
    3, 7, 6, 3, 6, 2, // +y
  ]);
  return { pos, idx };
}

function signedVolume(pos, idx) {
  let v = 0;
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v / 6;
}

function makeGlbFromJsonBin(jsonObj, binU8) {
  const jU8 = Buffer.from(JSON.stringify(jsonObj), 'utf8');
  const jPad = (4 - (jU8.length & 3)) & 3;
  const bPad = binU8 ? (4 - (binU8.length & 3)) & 3 : 0;
  const jLen = jU8.length + jPad;
  const bLen = binU8 ? binU8.length + bPad : 0;
  const total = 12 + 8 + jLen + (binU8 ? 8 + bLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jU8, 20);
  for (let i = 0; i < jPad; i++) out[20 + jU8.length + i] = 0x20;
  if (binU8) {
    const bo = 20 + jLen;
    dv.setUint32(bo, bLen, true);
    dv.setUint32(bo + 4, 0x004e4942, true);
    out.set(binU8, bo + 8);
  }
  return out;
}

test('js/gltf.js CRLF, strict mode ve fnSrcOf ile ayrıştırma', () => {
  assert.match(src, /^'use strict';/);
  assert.ok(src.includes('\r\n') && !/[^\r]\n/.test(src), 'CRLF satır sonu kullanılmalı');
  const names = new Set([...src.matchAll(/(?:^|\n)(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]));
  assert.ok(names.has('glbWrite') && names.has('glbParse') && names.has('modelFaces'));
  for (const n of names) {
    assert.doesNotThrow(() => new Function('return (' + fnSrcOf(src, n) + ')'), n);
  }
  // Saf yardımcıların constLineOf + fnSrcOf ile tek başına çalışması
  const pure = new Function(`
    ${constLineOf(src, 'GLB_COS40')}
    ${fnSrcOf(src, 'modelNormals')}
    return modelNormals;
  `)();
  assert.strictEqual(typeof pure, 'function');
});

test('write -> parse -> tris gidiş-dönüş (konum, renk, sarım), başlık / dolgu / min-max / dedup / KHR_texture_transform', () => {
  const cube = unitCubeData(1, 2, 3, 2, 1.5, 0.8);
  const srgbToLin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const c1 = [srgbToLin(0xaa / 255), srgbToLin(0x55 / 255), srgbToLin(0x22 / 255), 1];
  const c2 = [srgbToLin(0x33 / 255), srgbToLin(0x99 / 255), srgbToLin(0xcc / 255), 0.5];
  const texBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

  const glb1 = G.glbWrite([
    { name: 'A', pos: cube.pos, nor: null, uv: null, idx: cube.idx, mat: { color: c1, metal: 0.1, rough: 0.7, double: false, tex: { mime: 'image/png', bytes: texBytes, repeat: [1, 1], offset: [0, 0] } } },
    { name: 'A2', pos: cube.pos, nor: null, uv: null, idx: cube.idx, mat: { color: c1, metal: 0.1, rough: 0.7, double: false, tex: { mime: 'image/png', bytes: texBytes, repeat: [1, 1], offset: [0, 0] } } },
    { name: 'B', pos: cube.pos, nor: null, uv: null, idx: cube.idx, mat: { color: c2, metal: 0, rough: 0.2, double: true } },
  ], { name: 'TestPlan' });

  // Başlık ve chunk hizalama / dolgu doğrulaması
  const dv = new DataView(glb1.buffer, glb1.byteOffset, glb1.byteLength);
  assert.strictEqual(dv.getUint32(0, true), 0x46546c67);
  assert.strictEqual(dv.getUint32(4, true), 2);
  assert.strictEqual(dv.getUint32(8, true), glb1.byteLength);
  const jLen = dv.getUint32(12, true);
  assert.strictEqual(jLen % 4, 0);
  const bOff = 20 + jLen;
  const bLen = dv.getUint32(bOff, true);
  assert.strictEqual(bLen % 4, 0);
  assert.strictEqual(bOff + 8 + bLen, glb1.byteLength);

  const doc = G.glbParse(glb1);
  assert.strictEqual(doc.json.asset.generator, 'Kat Planı Çizici');
  assert.strictEqual(doc.json.extensionsUsed, undefined, 'repeat=[1,1], offset=[0,0] iken KHR_texture_transform yazılmamalı');
  assert.strictEqual(doc.json.images.length, 1, 'Aynı bytes referansı tek image olmalı');
  assert.strictEqual(doc.json.materials.length, 2, 'Özdeş malzemeler birleşmeli');
  assert.strictEqual(doc.json.materials[1].alphaMode, 'BLEND', 'a < 1 iken BLEND olmalı');
  assert.strictEqual(doc.json.materials[0].alphaMode, undefined);
  for (const bv of doc.json.bufferViews) assert.strictEqual((bv.byteOffset || 0) % 4, 0, 'bufferView 4-bayt hizalı olmalı');
  const posAcc = doc.json.accessors[doc.json.meshes[0].primitives[0].attributes.POSITION];
  assert.deepStrictEqual(posAcc.min.map(v => +v.toFixed(4)), [1, 2, 3]);
  assert.deepStrictEqual(posAcc.max.map(v => +v.toFixed(4)), [3, 3.5, 3.8]);
  const idxAcc = doc.json.accessors[doc.json.meshes[0].primitives[0].indices];
  assert.strictEqual(idxAcc.componentType, 5123, 'Küçük ağ UNSIGNED_SHORT kullanmalı');

  const tris = G.glbTris(doc);
  assert.strictEqual(tris.length, 2);
  assert.strictEqual(tris[0].color, '#aa5522');
  assert.strictEqual(tris[0].a, 1);
  assert.strictEqual(tris[1].color, '#3399cc');
  assert.ok(Math.abs(tris[1].a - 0.5) < 1e-5);
  assert.ok(Math.abs(signedVolume(tris[0].pos, tris[0].idx) - 4.8) < 1e-4, 'A+A2 iki küpün hacmi 2 * (2*1.5*0.8) = 4.8 olmalı');
  assert.ok(Math.abs(signedVolume(tris[1].pos, tris[1].idx) - 2.4) < 1e-4, 'B küpünün hacmi ve sarımı korunmalı');

  // KHR_texture_transform yalnızca repeat != 1 veya offset != 0 olduğunda eklenmeli
  const glb2 = G.glbWrite([
    { pos: cube.pos, nor: null, uv: new Float32Array(16), idx: cube.idx, mat: { color: [1, 1, 1, 1], metal: 0, rough: 0.8, double: false, tex: { mime: 'image/png', bytes: texBytes, repeat: [2, 1], offset: [0, 0] } } },
  ]);
  const doc2 = G.glbParse(glb2);
  assert.deepStrictEqual(doc2.json.extensionsUsed, ['KHR_texture_transform']);
  assert.deepStrictEqual(doc2.json.materials[0].pbrMetallicRoughness.baseColorTexture.extensions.KHR_texture_transform, { scale: [2, 1] });
});

test('glbWrite 65535+ köşeli ağda UNSIGNED_INT dizin seçer', () => {
  const n = 65537;
  const pos = new Float32Array(n * 3);
  pos[3] = 1; pos[7] = 1; pos[65536 * 3] = 1; pos[65536 * 3 + 1] = 1;
  const idx = new Uint32Array([0, 1, 65536]);
  const glb = G.glbWrite([{ pos, nor: null, uv: null, idx, mat: { color: [1, 1, 1, 1], metal: 0, rough: 1, double: false } }]);
  const doc = G.glbParse(glb);
  const iAcc = doc.json.accessors[doc.json.meshes[0].primitives[0].indices];
  assert.strictEqual(iAcc.componentType, 5125);
  const tris = G.glbTris(doc);
  assert.strictEqual(tris[0].idx[2], 65536);
});

test('elle kurulmuş GLB: TRIANGLE_STRIP, interleaved stride, döngülü olmayan hiyerarşi + dönme, quantised ints ve sparse', () => {
  // 1) TRIANGLE_STRIP (mode 5) + interleaved byteStride (pos @0 Int16 normalized + 4 bayt dolgu = stride 12) + sparse override
  // + hiyerarşi: kök düğüm Y ekseninde 90° döner ve [1, 0, 0] taşır
  const stride = 12;
  const vCount = 4;
  const buf = new Uint8Array(vCount * stride + 8 + 16);
  const dv = new DataView(buf.buffer);
  const verts = [
    [0, 0, 0],
    [32767, 0, 0],
    [0, 32767, 0],
    [32767, 32767, 0],
  ];
  verts.forEach((v, i) => {
    const o = i * stride;
    dv.setInt16(o, v[0], true);
    dv.setInt16(o + 2, v[1], true);
    dv.setInt16(o + 4, v[2], true);
    dv.setUint32(o + 8, 0xdeadbeef, true); // aradaki kullanılmayan baytlar
  });
  // Sparse: köşe 3'ün Z'sini +0.5 (16384) yap
  const spIdxOff = vCount * stride;
  dv.setUint16(spIdxOff, 3, true);
  const spValOff = spIdxOff + 8;
  dv.setInt16(spValOff, 32767, true);
  dv.setInt16(spValOff + 2, 32767, true);
  dv.setInt16(spValOff + 4, 16384, true);

  const s45 = Math.SQRT1_2;
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { translation: [1, 0, 0], rotation: [0, s45, 0, s45], children: [1] },
      { mesh: 0 },
    ],
    meshes: [{ primitives: [{ mode: 5, attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }],
    buffers: [{ byteLength: buf.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: vCount * stride, byteStride: stride },
      { buffer: 0, byteOffset: spIdxOff, byteLength: 2 },
      { buffer: 0, byteOffset: spValOff, byteLength: 6 },
    ],
    accessors: [{
      bufferView: 0, componentType: 5122, normalized: true, count: 4, type: 'VEC3',
      sparse: {
        count: 1,
        indices: { bufferView: 1, componentType: 5123 },
        values: { bufferView: 2 },
      },
    }],
  };
  const glb = makeGlbFromJsonBin(json, buf);
  const tris = G.glbTris(G.glbParse(glb));
  assert.strictEqual(tris.length, 1);
  assert.strictEqual(tris[0].idx.length, 6, '4 köşeli şerit 2 üçgen üretmeli');
  // Kök: 90° Y dönmesi + [1,0,0] ötelemesi → yerel (1, 1, 0.5) => (1 + 0.5, 1, -1)
  const p3x = tris[0].pos[9], p3y = tris[0].pos[10], p3z = tris[0].pos[11];
  assert.ok(Math.abs(p3x - 1.5) < 1e-3 && Math.abs(p3y - 1) < 1e-3 && Math.abs(p3z - (-1)) < 1e-3, `dönmüş + sparse konum (${p3x}, ${p3y}, ${p3z})`);
  // İkinci üçgenin sarımı şeridin tek indisinde ters çevrilmiş olmalı (aynı yönlü normaller)
  const t0 = [tris[0].idx[0], tris[0].idx[1], tris[0].idx[2]];
  const t1 = [tris[0].idx[3], tris[0].idx[4], tris[0].idx[5]];
  assert.deepStrictEqual(t0, [0, 1, 2]);
  assert.deepStrictEqual(t1, [2, 1, 3]);
});

test('.gltf metin dosyası (base64 data URI) ve tüm reddetme / kesme durumları', () => {
  const cube = unitCubeData();
  const glb = G.glbWrite([{ pos: cube.pos, nor: null, uv: null, idx: cube.idx, mat: { color: [0.2, 0.4, 0.8, 1], metal: 0, rough: 0.8, double: false } }]);
  const parsed = G.glbParse(glb);
  // .gltf metin formatı
  const gltfObj = JSON.parse(JSON.stringify(parsed.json));
  gltfObj.buffers = [{ byteLength: parsed.bin.byteLength, uri: 'data:application/octet-stream;base64,' + Buffer.from(parsed.bin).toString('base64') }];
  const trisGltf = G.glbTris(G.glbParse(JSON.stringify(gltfObj)));
  assert.strictEqual(trisGltf[0].idx.length, 36);

  // Reddedilen durumlar
  assert.throws(() => G.glbParse(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), /GLB/);
  const badVer = glb.slice(); new DataView(badVer.buffer).setUint32(4, 1, true);
  assert.throws(() => G.glbParse(badVer), /v2/);
  assert.throws(() => G.glbParse(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ byteLength: 12, uri: 'model.bin' }] })), /\.bin/);
  assert.throws(() => G.glbParse(JSON.stringify({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] })), /Draco/);
  assert.throws(() => G.glbParse(JSON.stringify({ asset: { version: '2.0' }, extensionsRequired: ['EXT_meshopt_compression'] })), /Meshopt/);

  // Dizi sınır aşımı, döngü ve geçersiz dizin
  assert.throws(() => G.glbTris({
    json: { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ children: [1] }, { children: [0] }] },
    bin: new Uint8Array(0),
  }), /Cycle|döngü/i);
  assert.throws(() => G.glbTris({
    json: {
      asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      buffers: [{ byteLength: 40 }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
        { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
      ],
    },
    bin: new Uint8Array(40),
  }), /bounds|sınır/i);

  // Rastgele birçok uzunlukta kesilmiş GLB: her zaman ya geçerli hata fırlatmalı ya da geçerli sonuç vermeli, asla asılı kalmamalı
  let seed = 1337;
  const rnd = n => ((seed = (seed * 16807) % 2147483647) % n);
  for (let k = 0; k < 40; k++) {
    const cut = k < 15 ? k : rnd(glb.length);
    const slice = glb.subarray(0, cut);
    assert.throws(() => G.glbParse(slice));
  }
});

test('glbSimplify sınırı ve 500k üçgen hızı (< 3 s)', () => {
  // 500 x 500 ızgara = 250.000 dörtgen = 500.000 üçgen
  const N = 500, V = (N + 1) * (N + 1);
  const pos = new Float32Array(V * 3);
  for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) {
    const i = (y * (N + 1) + x) * 3;
    pos[i] = x / N; pos[i + 1] = Math.sin(x * 0.05) * 0.05; pos[i + 2] = y / N;
  }
  const idx = new Uint32Array(N * N * 6);
  let k = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const a = y * (N + 1) + x, b = a + 1, c = a + N + 1, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b;
    idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  const t0 = Date.now();
  const out = G.glbSimplify([{ color: '#999999', a: 1, pos, idx }], 6000);
  const dt = Date.now() - t0;
  const tris = out.reduce((s, g) => s + g.idx.length / 3, 0);
  assert.ok(tris > 1000 && tris <= 6000, `üçgen sayısı (${tris}) 6000 altında ve yakın olmalı`);
  assert.ok(dt < 3000, `500k üçgen sadeleştirme 3 s altında olmalı (${dt} ms)`);
});

test('glbModel kodlama/çözme hatası (< %0.1) ve birim tahmini (m / cm / mm)', () => {
  const mkBoxGlb = (sx, sy, sz, name) => {
    const c = unitCubeData(0, 0, 0, sx, sy, sz);
    return G.glbWrite([{ pos: c.pos, nor: null, uv: null, idx: c.idx, mat: { color: [0.5, 0.5, 0.5, 1], metal: 0, rough: 0.8, double: false } }], { name });
  };
  // Metre (<= 10): 1.2 m x 0.8 m x 0.6 m => 120 x 60 x 80 cm
  const mdM = G.glbModel(mkBoxGlb(1.2, 0.8, 0.6, '<script>"Masa"`'), '<script>"Masa"`');
  assert.strictEqual(mdM.name, 'scriptMasa');
  assert.strictEqual(mdM.w, 120); assert.strictEqual(mdM.d, 60); assert.strictEqual(mdM.h, 80);

  // Santimetre (> 10 .. 50): 45 x 30 x 20 => 45 x 20 x 30 cm
  const mdCm = G.glbModel(mkBoxGlb(45, 30, 20), 'Sandalye');
  assert.strictEqual(mdCm.w, 45); assert.strictEqual(mdCm.d, 20); assert.strictEqual(mdCm.h, 30);

  // Milimetre (> 50): 1500 x 800 x 600 => 150 x 60 x 80 cm
  const mdMm = G.glbModel(mkBoxGlb(1500, 800, 600), 'Dolap');
  assert.strictEqual(mdMm.w, 150); assert.strictEqual(mdMm.d, 60); assert.strictEqual(mdMm.h, 80);

  // Kodlama / çözme hatası < %0.1
  const dec = G.modelMesh(mdM);
  assert.strictEqual(G.modelMesh(mdM), dec, 'WeakMap önbelleği aynı nesneyi dönmeli');
  const p = dec[0].pos;
  for (let i = 0; i < p.length; i++) {
    assert.ok(p[i] >= 0 && p[i] <= 1);
    const err = Math.min(Math.abs(p[i] - 0), Math.abs(p[i] - 1));
    assert.ok(err < 0.001, `quantize hatası < %0.1 (${err})`);
  }
});

test('cleanModels geçersiz girdileri reddeder', () => {
  const cube = unitCubeData();
  const good = G.glbModel(G.glbWrite([{ pos: cube.pos, nor: null, uv: null, idx: cube.idx, mat: { color: [1, 1, 1, 1], metal: 0, rough: 1, double: false } }]), 'Koltuk');
  const badIdx = JSON.parse(JSON.stringify(good));
  // İndisi geçerli köşe sayısının (8) ötesine taşı
  badIdx.m[0].i = Buffer.from(new Uint16Array([0, 1, 99]).buffer).toString('base64');
  const badScript = JSON.parse(JSON.stringify(good));
  badScript.id = '<script>';
  const badTris = JSON.parse(JSON.stringify(good));
  badTris.m[0].i = Buffer.from(new Uint16Array(12001 * 3).buffer).toString('base64');
  const badB64 = JSON.parse(JSON.stringify(good));
  badB64.m[0].v = 'not!base64';
  const cleaned = G.cleanModels([null, 'x', good, badIdx, badScript, badTris, badB64]);
  assert.strictEqual(cleaned.length, 1);
  assert.strictEqual(cleaned[0].id, good.id);
});

test('modelNormals küpte 24 köşe ve eksen normalleri üretir', () => {
  const c = unitCubeData();
  const res = G.modelNormals(c.pos, c.idx, 100, 80, 60);
  assert.strictEqual(res.pos.length / 3, 24);
  for (let i = 0; i < 24; i++) {
    const nx = res.nor[i * 3], ny = res.nor[i * 3 + 1], nz = res.nor[i * 3 + 2];
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    assert.ok(Math.abs(ax + ay + az - 1) < 1e-5 && Math.max(ax, ay, az) > 0.999, `eksen normali beklenir: ${nx},${ny},${nz}`);
  }
});

test('modelPlanSvg yalnızca sayılar ve #hex renkler içerir', () => {
  const c = unitCubeData();
  const md = G.glbModel(G.glbWrite([{ pos: c.pos, nor: null, uv: null, idx: c.idx, mat: { color: [0.5, 0.25, 0.1, 1], metal: 0, rough: 1, double: false } }]), 'Sehpa');
  const svg = G.modelPlanSvg({ w: 120, d: 80, tint: '"><script>' }, md, '" onclick="x');
  assert.ok(svg.includes('<polygon points="'));
  for (const m of svg.matchAll(/points="([^"]*)"/g)) assert.match(m[1], /^[-0-9., ]+$/);
  for (const m of svg.matchAll(/\b(?:fill|stroke)="([^"]*)"/g)) assert.match(m[1], /^#[0-9a-f]{3,6}$/i);
  assert.doesNotMatch(svg, /script|onclick|NaN|undefined/i);
});

test('modelFaces küpün dışa bakan normallerini ve hacmini korur', () => {
  const c = unitCubeData();
  const md = G.glbModel(G.glbWrite([{ pos: c.pos, nor: null, uv: null, idx: c.idx, mat: { color: [0.4, 0.6, 0.8, 1], metal: 0, rough: 1, double: false } }]), 'Kutu');
  const out = G.modelFaces({ w: 100, d: 80, h: 60 }, md);
  assert.strictEqual(out.length, 1);
  let vol = 0, minZ = Infinity, maxZ = -Infinity;
  for (const [a, b, d] of out[0].faces) {
    vol += a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0]);
    for (const p of [a, b, d]) { if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2]; }
  }
  vol /= 6;
  assert.ok(Math.abs(vol - 100 * 80 * 60) < 100, `küp hacmi ~480000 cm³ olmalı (${vol})`);
  assert.ok(Math.abs(minZ) < 0.05 && Math.abs(maxZ - 60) < 0.05, `z tabandan 0..60 olmalı (${minZ}..${maxZ})`);
});

test('glbMeshes sahne süzme, InstancedMesh, LOD, negatif ölçek ve birleştirme', async () => {
  // Minimal THREE r128 sahte sınıfları
  class Vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
  class Mat4 {
    constructor(e) { this.elements = e ? Float32Array.from(e) : new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); }
    multiplyMatrices(a, b) {
      const ae = a.elements, be = b.elements, te = this.elements;
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
        te[c * 4 + r] = ae[r] * be[c * 4] + ae[4 + r] * be[c * 4 + 1] + ae[8 + r] * be[c * 4 + 2] + ae[12 + r] * be[c * 4 + 3];
      return this;
    }
  }
  class Attr {
    constructor(arr, itemSize) { this.array = arr; this.itemSize = itemSize; this.count = arr.length / itemSize; }
    getX(i) { return this.array[i * this.itemSize]; }
    getY(i) { return this.array[i * this.itemSize + 1]; }
    getZ(i) { return this.array[i * this.itemSize + 2]; }
  }
  class Geo {
    constructor(pos, idx) {
      this.attributes = { position: new Attr(pos, 3) };
      this.index = idx ? new Attr(idx, 1) : null;
      this.groups = []; this.drawRange = { start: 0, count: Infinity };
    }
    computeBoundingBox() {
      const p = this.attributes.position;
      const mn = new Vec3(Infinity, Infinity, Infinity), mx = new Vec3(-Infinity, -Infinity, -Infinity);
      for (let i = 0; i < p.count; i++) {
        mn.x = Math.min(mn.x, p.getX(i)); mx.x = Math.max(mx.x, p.getX(i));
        mn.y = Math.min(mn.y, p.getY(i)); mx.y = Math.max(mx.y, p.getY(i));
        mn.z = Math.min(mn.z, p.getZ(i)); mx.z = Math.max(mx.z, p.getZ(i));
      }
      this.boundingBox = { min: mn, max: mx };
    }
  }
  const c = unitCubeData(0, 0, 0, 100, 100, 100);
  const mkMesh = (geo, mat, opts = {}) => ({
    isMesh: true, visible: opts.visible !== false, geometry: geo, material: mat,
    layers: { mask: opts.layer != null ? (1 << opts.layer) >>> 0 : 1 },
    matrixWorld: new Mat4(opts.m), userData: opts.ud || {}, children: opts.children || [],
  });
  const mRed = { color: { r: 0.8, g: 0.2, b: 0.2 }, side: 2 };
  const mBlue = { color: { r: 0.2, g: 0.2, b: 0.8 }, side: 0 };
  const mNoDepth = { color: { r: 1, g: 1, b: 1 }, depthTest: false };

  const ground = mkMesh(new Geo(unitCubeData(-20000, 0, -20000, 40000, 1, 40000).pos, c.idx), mBlue);
  const sky = mkMesh(new Geo(c.pos, c.idx), { isShaderMaterial: true });
  const hiMesh = mkMesh(new Geo(c.pos, c.idx), mRed);
  const loMesh = mkMesh(new Geo(c.pos, c.idx), mBlue, { ud: { lodLo: true } });
  const lodGroup = { visible: true, userData: { furnId: 'f1' }, children: [
    { visible: false, userData: { lodHi: true }, children: [hiMesh] },
    loMesh,
  ] };
  const instSrc = mkMesh(new Geo(c.pos, c.idx), mRed, { layer: 31 });
  const instMesh = {
    isMesh: true, isInstancedMesh: true, visible: true, count: 2,
    geometry: new Geo(c.pos, c.idx), material: mRed, layers: { mask: 1 },
    matrixWorld: new Mat4(), userData: { furnInst: 'f2' },
    getMatrixAt(k, out) {
      out.elements.set([1,0,0,0, 0,1,0,0, 0,0,1,0, k * 200, 0, 0, 1]);
    },
  };
  const negMesh = mkMesh(new Geo(c.pos, c.idx), mBlue, { m: [-1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] });
  const nonIdxPos = new Float32Array([0,0,0, 100,0,0, 0,100,0]);
  const nonIdx = mkMesh(new Geo(nonIdxPos, null), { color: { r: 0.1, g: 0.9, b: 0.1 } });
  const scene = {
    visible: true,
    updateMatrixWorld() {},
    children: [
      ground, sky, lodGroup, instSrc, instMesh, negMesh, nonIdx,
      mkMesh(new Geo(c.pos, c.idx), mNoDepth),
      { visible: true, isLine: true },
      { visible: true, userData: { avatar: 'p1' }, children: [mkMesh(new Geo(c.pos, c.idx), mRed)] },
      { visible: false, children: [mkMesh(new Geo(c.pos, c.idx), mRed)] },
    ],
  };

  const T3 = { r: { outputEncoding: 3001 }, ground, live: { sky } };
  const M = loadGltf({ THREE: { Matrix4: Mat4, sRGBEncoding: 3001, DoubleSide: 2 }, T3, P: { name: 'Ev' } });
  const meshes = await M.glbMeshes(scene);
  // mRed: lodHi (1) + 2 instances (2) -> 3 küp tek ağda birleşir (24 köşe)!
  const red = meshes.find(m => m.mat.color[0] > 0.7);
  assert.ok(red, 'kırmızı birleşik ağ bulunmalı');
  assert.strictEqual(red.pos.length / 3, 24, '1 lodHi + 2 instance birleşip 24 köşe olmalı (instSrc ve lodLo hariç)');
  const blue = meshes.find(m => m.mat.color[2] > 0.7);
  assert.ok(blue, 'negatif matrisli mavi ağ bulunmalı (dev zemin hariç)');
  assert.ok(signedVolume(blue.pos, blue.idx) > 0, 'negatif matris sarımı dışa çevrilmeli');
  const green = meshes.find(m => m.mat.color[1] > 0.8);
  assert.strictEqual(green.idx, null, 'indissiz geometri idx null kalmalı');
});

test('glbExport / glbDownload ve glbImport / model3D', async () => {
  const cube = unitCubeData();
  const glb = G.glbWrite([{ pos: cube.pos, nor: null, uv: null, idx: cube.idx, mat: { color: [0.6, 0.3, 0.2, 1], metal: 0, rough: 0.8, double: false } }]);
  const md = await G.glbImport(glb, 'TestModel');
  assert.strictEqual(md.name, 'TestModel');

  // model3D sahte THREE + C.pmat ile ve o.tint
  let downloaded = null, busyUsed = false;
  const madeGeos = [];
  const fakeTHREE = {
    BufferGeometry: class {
      constructor() { this.attributes = {}; this.index = null; madeGeos.push(this); }
      setAttribute(k, v) { this.attributes[k] = v; }
      setIndex(v) { this.index = v; }
      computeBoundingBox() {} computeBoundingSphere() {}
    },
    BufferAttribute: class { constructor(a, n) { this.array = a; this.itemSize = n; } },
    Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; } },
  };
  const grp = { items: [], add(m) { this.items.push(m); } };
  const pmatCalls = [];
  const M2 = loadGltf({
    THREE: fakeTHREE,
    T3: { scene: { visible: true, children: [], updateMatrixWorld() {} } },
    P: { name: 'P1' },
    with3D: fn => fn(),
    withBusy: (lbl, fn) => { busyUsed = true; return fn(); },
    download: (n, b) => { downloaded = { n, b }; },
  });
  M2.model3D(grp, { w: 100, d: 80, h: 60, tint: '#112233' }, { pmat: (c, k) => { pmatCalls.push([c, k]); return { c, k }; } }, md);
  assert.strictEqual(grp.items.length, 1);
  assert.strictEqual(pmatCalls[0][0], '#112233');
  assert.strictEqual(pmatCalls[0][1], undefined);

  await M2.glbDownload();
  assert.ok(busyUsed && downloaded && downloaded.n === 'test.glb');
  assert.ok(M2._toasts.some(t => t.includes('MB')));
});

test('glbTexColors, glbImport yedekleme, fan modu ve geometry.groups', async () => {
  // 1) TRIANGLE_FAN (mode 6) + COLOR_0 + skins yoksayma + baseColorTexture
  const pos = new Float32Array([0,0,0, 1,0,0, 1,1,0, 0,1,0]);
  const buf = new Uint8Array(pos.buffer.byteLength + 16);
  buf.set(new Uint8Array(pos.buffer), 0);
  buf.set([137, 80, 78, 71, 13, 10, 26, 10], pos.buffer.byteLength);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, skin: 0 }],
    skins: [{ joints: [0] }],
    meshes: [{ primitives: [{ mode: 6, attributes: { POSITION: 0, COLOR_0: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 0.5, 1], baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: 1, mimeType: 'image/png' }],
    buffers: [{ byteLength: buf.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.buffer.byteLength },
      { buffer: 0, byteOffset: pos.buffer.byteLength, byteLength: 8 },
    ],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' }],
  };
  const glb = makeGlbFromJsonBin(json, buf);
  const doc = G.glbParse(glb);
  const tris = G.glbTris(doc);
  assert.strictEqual(tris[0].idx.length, 6, '4 köşeli yelpaze 2 üçgen üretmeli');

  // Sahte createImageBitmap + 8x8 tuval ile glbTexColors (beyaz doku * [1, 0.5, 0.5] => factor rengi)
  const px = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < px.length; i += 4) { px[i] = 255; px[i + 1] = 255; px[i + 2] = 255; px[i + 3] = 255; }
  const Mtex = loadGltf({
    createImageBitmap: async () => ({ close() {} }),
    document: { createElement: () => ({ width: 8, height: 8, getContext: () => ({ clearRect() {}, drawImage() {}, getImageData: () => ({ data: px }) }) }) },
  });
  const cols = await Mtex.glbTexColors(doc);
  assert.strictEqual(cols[0], tris[0].color);
  // Çözme başarısız olursa factor rengine düşmeli
  const Mfail = loadGltf({
    createImageBitmap: async () => { throw new Error('decode fail'); },
    document: { createElement: () => ({ width: 8, height: 8, getContext: () => ({}) }) },
  });
  const mdFail = await Mfail.glbImport(glb, 'Yedek');
  assert.strictEqual(mdFail.m[0].c, tris[0].color);

  // 2) > 24 malzeme birleştirme + model3D 60 geometri önbelleği (dispose olmadan) + saydam glass
  const meshes26 = [];
  const c = unitCubeData();
  for (let i = 0; i < 26; i++) {
    meshes26.push({ pos: c.pos, nor: null, uv: null, idx: c.idx, mat: { color: [i / 25, 0.2, 0.3, i === 0 ? 0.5 : 1], metal: 0, rough: 0.8, double: false } });
  }
  const md24 = G.glbModel(G.glbWrite(meshes26), 'Coklu');
  assert.ok(md24.m.length <= 24);
  assert.ok(md24.m.some(g => g.o && g.o < 0.98));

  let disposed = 0;
  const fakeTHREE = {
    BufferGeometry: class {
      constructor() { this.attributes = {}; this.index = null; }
      setAttribute(k, v) { this.attributes[k] = v; }
      setIndex(v) { this.index = v; }
      computeBoundingBox() {} computeBoundingSphere() {}
      dispose() { disposed++; }
    },
    BufferAttribute: class { constructor(a, n) { this.array = a; this.itemSize = n; } },
    Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; } },
  };
  const Mc = loadGltf({ THREE: fakeTHREE });
  const pmatArgs = [];
  for (let i = 0; i < 65; i++) {
    Mc.model3D({ add() {} }, { w: 100 + i, d: 80, h: 60 }, { pmat: (col, mat) => { pmatArgs.push(mat); return {}; } }, md24);
  }
  assert.strictEqual(disposed, 0, 'Önbellekten düşen geometriler dispose edilmemeli');
  assert.ok(pmatArgs.includes('glass'), 'Saydam grup glass malzemesi almalı');
});
