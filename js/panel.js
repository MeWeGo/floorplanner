'use strict';

/* ---------- Özellikler paneli ---------- */
// kat kotu (bodrum katlar): taban ve tavan kotu metre cinsinden; kat bir alttakiyle çakışırsa uyarı
function floorLevelHtml(f) {
  const e = floorElev(fi), top = e + floorH(f), m = cm => (cm / 100).toFixed(2), dn = P.floors[fi - 1];
  const gap = dn ? e - (floorElev(fi - 1) + floorH(dn)) : null; // alt katın tavanı ile bu katın tabanı arası (normalde 20 cm döşeme)
  return `<h4 data-g="floor">📏 ${L('Kat kotu', 'Floor level')} – ${esc(f.name)}</h4>`
    + fld(L('Taban kotu (m)', 'Floor level (m)'), 'floor', 'lvlB', m(e), { step: 0.05 })
    + fld(L('Tavan kotu (m)', 'Ceiling level (m)'), 'floor', 'lvlT', m(top), { step: 0.05 })
    + `<p class="muted" style="margin:0 0 6px">${L(`Bu kat ${fmtLevel(e)} ile ${fmtLevel(top)} arasında (±0.00 = zemin; eksi kot = toprak altı, bodrum).`, `This floor runs from ${fmtLevel(e)} to ${fmtLevel(top)} (±0.00 = ground; a negative level is underground, a basement).`)}</p>`
    + (gap != null && gap < 0 ? `<p class="muted" style="margin:0 0 6px;color:var(--danger,#e11d48)">⚠ ${L(`Alt katla ${Math.round(-gap)} cm çakışıyor.`, `Overlaps the floor below by ${Math.round(-gap)} cm.`)}</p>` : '')
    + (floorLvl(f) != null && fi > 0 ? `<div class="row"><button class="btn sm" data-act="floorlvlreset" title="${L('Kotu siler; kat alttakinin üstüne dizilir', 'Clears the level; the floor stacks on the one below')}">↺ ${L('Alt katın üstüne diz', 'Stack on the floor below')}</button></div>` : '');
}
const fld = (lbl, k, p, v, o = {}) => {
  if (o.sel) return `<label class="f"><span>${lbl}</span><select data-k="${k}" data-p="${p}">${Object.entries(o.sel).map(([a, b]) => `<option value="${a}" ${String(a) === String(v) ? 'selected' : ''}>${b}</option>`).join('')}</select></label>`;
  const type = o.type || 'number';
  if (isImp() && type === 'number' && / \(cm\)$/.test(lbl) && Number.isFinite(+v)) // #194: uzunluk alanı fit-inç yazılır ve okunur
    return `<label class="f"><span>${lbl.replace(/ \(cm\)$/, ' (ft-in)')}</span><input type="text" inputmode="text" data-len="1" data-k="${k}" data-p="${p}" value="${esc(fmtFtIn(+v, 8))}" spellcheck="false" autocomplete="off"></label>`;
  const val = type === 'number' ? Math.round(v * 100) / 100 : v;
  return `<label class="f"><span>${lbl}</span><input type="${type}" data-k="${k}" data-p="${p}" value="${esc(val)}" ${o.step ? `step="${o.step}"` : ''} ${o.min != null ? `min="${o.min}"` : ''} ${o.max != null ? `max="${o.max}"` : ''}></label>`;
};
const KIND_TR = { wall: '🧱 Duvar', op: '🚪 Kapı / Pencere', furn: '🛋️ Mobilya', room: '🏠 Oda', slab: '🔲 Döşeme', void: '🕳️ Döşeme Boşluğu', dim: '📏 Ölçü', section: '🔪 Kesit', axis: '⊹ Aks', text: '🔤 Metin', sketch: '✏️ Serbest Çizim', draft: '📐 2B Çizim', bg: '🖼 Arka Plan Görseli' };
const KIND_EN = { wall: '🧱 Wall', op: '🚪 Door / Window', furn: '🛋️ Furniture', room: '🏠 Room', slab: '🔲 Slab', void: '🕳️ Floor Void', dim: '📏 Dimension', section: '🔪 Section', axis: '⊹ Axis', text: '🔤 Text', sketch: '✏️ Freehand Sketch', draft: '📐 2D Drafting', bg: '🖼 Background Image' };
function bgFields(inProps = false) {
  if (!P.bg) return '';
  return fld(L('Konum X (cm)', 'Position X (cm)'), 'bg', 'x', P.bg.x, { step: 10 })
    + fld(L('Konum Y (cm)', 'Position Y (cm)'), 'bg', 'y', P.bg.y, { step: 10 })
    + fld(L('Genişlik (cm)', 'Width (cm)'), 'bg', 'w', P.bg.w, { min: 10, step: 10 })
    + fld(L('Yükseklik (cm)', 'Height (cm)'), 'bg', 'h', P.bg.h, { min: 10, step: 10 })
    + fld(L('Opaklık', 'Opacity'), 'bg', 'op', P.bg.op, { type: 'range', min: 0.05, max: 1, step: 0.05 })
    + `<label class="f"><span>${L('Konumu kilitle', 'Lock position')}</span><input type="checkbox" data-k="bg" data-p="lock" ${P.bg.lock ? 'checked' : ''}></label>`
    + `<div class="row">${inProps ? '' : `<button class="btn sm" data-act="bgsel">${L('✥ Seç / Taşı', '✥ Select & Move')}</button>`}<button class="btn sm" data-act="bgreset">${L('⌖ Sıfırla (0,0)', '⌖ Reset (0,0)')}</button><button class="btn sm" data-act="calib">${L('⚖️ Ölçeklendir', '⚖️ Calibrate')}</button><button class="btn sm" data-act="bgremove" style="color:var(--danger)">${L('🗑 Kaldır', '🗑 Remove')}</button></div>`;
}
function grpElevHtml(os) {
  if (!grpElevTarget(os).length) return '';
  const v = grpBaseElev(os);
  return fld(L('Grup zeminden kot (cm)', 'Group floor offset (cm)'), 'grp', 'elev', v, { step: 10 })
    + `<div class="row"><button class="btn sm" data-act="grpelev" data-dz="-10">−10</button><button class="btn sm" data-act="grpelev" data-dz="10">+10</button><button class="btn sm" data-act="grpelev" data-dz="50">+50</button>${v ? `<button class="btn sm" data-act="grpelev0">↺ 0</button>` : ''}</div>`;
}
function renderProps() {
  const el = $('#props'), os = selObjs(), bi = $('#bInspect');
  syncTouchBar();
  if (bi) bi.classList.toggle('on', os.length > 0); // dar ekran: seçim varken düğme vurgulanır (#82)
  if (tool === 'terrain') { el.innerHTML = terrainPanelHtml(); return; } // arazi düzenleme (#149)
  if (!os.length) { // kopyalanmış nesne varsa (başka sekmeden de) seçim olmadan yapıştırılabilsin: klavyesiz cihazlar
    const pc = ui.clip && ui.clip.length ? `<div class="row clipRow"><button class="btn sm primary" data-act="paste" title="Ctrl+V">📥 ${L('Yapıştır', 'Paste')} <span class="muted">(${ui.clip.length} ${L('nesne', ui.clip.length > 1 ? 'objects' : 'object')})</span></button></div>` : '';
    el.innerHTML = pc + projectPanel(); propsSections(el); return;
  }
  const kinds = [...new Set(os.map(x => x.kind))];
  const pCtx = actionCtx({ os, f: F() });
  const lockNote = pCtx.allLk ? `<p class="muted lockline">🔒 ${L('Kilitli: sürüklenmez, boyutlanmaz, silinmez. Alanlar yine düzenlenebilir.', 'Locked: no dragging, resizing or deleting. The fields below still edit it.')}</p>` : '';
  const actRow = list => list.length ? `<div class="row">${list.map(a => panelBtnHtml(a, pCtx)).join('')}</div>` : '';
  const acts = () => '<div class="acts-pin">' + propsBarHtml(pCtx) + floorBadgeHtml() + lockNote + selLayerHtml(os)
    + (kChips.length ? `<div class="row pchips">${kChips.map(a => panelBtnHtml(a, pCtx)).join('')}</div>` : '') + '</div>';
  const kChips = kindActionsFor(pCtx, 'panel').filter(a => !a.panelMore); // seyrek eylemler (devir 90°…) "⋯" menüsünde
  if (kinds.length > 1) {
    const gs = os.filter(x => GROUPABLE[x.kind]);
    const grp = gs.length >= 2 ? groupBtnHtml(gs) : '';
    const ungrp = gs.some(x => x.o.grp) ? `<div class="row"><button class="btn sm" data-act="ungroup">📦✕ ${L('Grubu çöz', 'Ungroup')}</button></div>` : '';
    const kc = kinds.map(kk => `<button class="btn sm" data-selkind="${kk}" title="${L('Yalnız bunları seç', 'Select only these')}">${(isEN() ? KIND_EN : KIND_TR)[kk] || kk} <b>${os.filter(x => x.kind === kk).length}</b></button>`).join('');
    el.innerHTML = `<h3>${os.length} ${L('nesne seçili', 'objects selected')}</h3><div class="row pkinds">${kc}</div><p class="muted">${L('Taşımak için sürükle, silmek için Del. Bir türe tıkla: yalnız onları seç.', 'Drag to move, press Del to delete. Click a kind to select only those.')}</p>${grp}${ungrp}${grpElevHtml(os)}${variantUIHtml()}${acts()}${hiddenPanelHtml(true)}`; propsTidy(el, 'multi'); return;
  }
  const k = kinds[0], o = os[0].o, n = os.length;
  let h = `<h3>${k === 'text' && n === 1 && o.note ? L('💬 Yorum', '💬 Comment') : (isEN() ? KIND_EN : KIND_TR)[k]}${n > 1 ? ` <span class="muted">(${n})</span>` : ''}</h3>`;
  if (k === 'wall') {
    if (n === 1) h += fld(L('Uzunluk (cm)', 'Length (cm)'), 'wall', 'len', wLen(o), { step: 1, min: 1 });
    if (n === 2 && (os[0].floor || F()) === (os[1].floor || F())) { // aynı kattaki iki duvar (3B'de kat dışı seçim olabilir)
      const wp = wallPairInfo(o, os[1].o);
      if (wp) {
        if (wp.parallel) h += fld(L('Eksen mesafesi (cm)', 'Centre distance (cm)'), 'pair', 'dist', wp.centre, { min: 0, step: 1 })
          + fld(L('Net aralık (cm)', 'Clear distance (cm)'), 'pair', 'clear', wp.clear, { min: 0, step: 1 });
        else h += fld(L('Aradaki açı (°)', 'Angle between (°)'), 'pair', 'ang', Math.round(wp.angle * 10) / 10, { min: 0, max: wp.shared ? 180 : 90, step: 1 });
      }
    }
    h += fld(L('Kalınlık (cm)', 'Thickness (cm)'), 'wall', 't', o.t, { min: 3, max: 100 }) + fld(L('Yükseklik (cm)', 'Height (cm)'), 'wall', 'h', o.h, { min: 50, max: FLOOR_H_MAX }) + fld(L('Taban kotu (cm)', 'Base offset (cm)'), 'wall', 'elev', wallElev(o), { min: -WALL_ELEV_MAX, max: WALL_ELEV_MAX, step: 5 });
    if (os.some(x => wallTopOn(x.o))) h += `<div class="row"><span class="muted">⌂ ${L('Üstü eğimli yüzeyi izliyor', 'Top follows a sloped surface')} (${Math.round(Math.min(...wallTopPts(o, 0, wLen(o)).map(q => q[1])))}–${Math.round(o.h)} cm)</span></div>`;
    if (F().walls.length > 1 && os.every(x => x.o.h === o.h)) h += `<div class="row"><button class="btn sm" data-act="wallhfloor" title="${L('Bu yüksekliği kattaki tüm duvarlara ve katın varsayılanına uygula', 'Apply this height to every wall on the floor and make it the floor default')}">⬆ ${L('Kattaki tüm duvarlara uygula', 'Apply to all walls on floor')}</button></div>`;
    h += fld(L('Duvar Tipi', 'Wall Type'), 'wall', 'wt', o.wt || 'solid', { sel: { solid: L('🧱 Dolu', '🧱 Solid'), curtain: L('🪟 Cam Cephe', '🪟 Curtain Wall'), railing: L('🛡 Korkuluk', '🛡 Railing / Balustrade'), fence: L('🌿 Bahçe çiti', '🌿 Garden Fence') } });
    { const on = os.every(x => isAccWall(x.o)), lk = n === 1 && on ? (o.acc.a ? 1 : 0) + (o.acc.b ? 1 : 0) : -1;
      h += `<label class="f"><span>${L('⇔ Akordiyon duvar', '⇔ Accordion wall')}</span><input type="checkbox" data-k="wall" data-p="acc" ${on ? 'checked' : ''} title="${L('Uçları değdiği duvarlara bağlanır; oda döndürülünce / taşınınca kalan boşlukta kendiliğinden uzar veya kısalır', 'Its ends stick to the walls they touch; when a room is rotated or moved it stretches or shrinks to fill the gap')}"></label>`;
      if (on) h += fld(L('Boşluğu doldur', 'Fill the gap'), 'wall', 'accFill', os.every(x => isAccFan(x.o)) ? 'fan' : 'straight', { sel: { straight: L('Düz duvar', 'Straight wall'), fan: L('Yelpaze', 'Fan') } });
      if (lk >= 0) h += `<p class="muted" style="margin:0 0 6px">${lk === 2 ? L('İki ucu da bağlı – boşluğu izler', 'Both ends attached – follows the gap') : L(`${lk}/2 uç bağlı: ucu başka bir duvarın ucuna getirin`, `${lk}/2 ends attached: put an end on another wall's end`)}</p>`; }
    { const on = os.every(x => isBelWall(x.o));
      h += `<label class="f"><span>${L('🪗 Körük koridor', '🪗 Bellows corridor')}</span><input type="checkbox" data-k="wall" data-p="bel" ${on ? 'checked' : ''} title="${L('Duvarın ilk konumu saklanır; duvar başka yere taşınınca (sürükleme, düzen, menteşe konumu) ilk ve son konum arası otobüs körüğü gibi kapalı bir koridorla dolar', 'The wall remembers its first position; when it moves (drag, layout, hinge position) the space between the first and the current position is closed like a bus bellows')}"></label>`;
      if (on && n === 1) {
        const sd = belSides(o);
        h += `<p class="muted" style="margin:0 0 6px">${sd.length ? L(`İlk konumla arası körükle kapalı (${sd.length === 2 ? 'iki yan' : 'yelpaze'})`, `Closed with bellows to the first position (${sd.length === 2 ? 'two sides' : 'fan'})`) : L('Duvarı yeni konuma taşıyın (sürükleyin, düzeni ya da menteşe konumunu değiştirin): ilk konumla arası körükle dolar', 'Move the wall to a new position (drag it, switch the layout or hinge position): the space to its first position fills with bellows')}</p>`;
        h += `<label class="f"><span>${L('Körük tavanı', 'Bellows roof')}</span><input type="checkbox" data-k="wall" data-p="belRoof" ${o.bel.roof !== 0 ? 'checked' : ''}></label>`;
        h += `<label class="f"><span>${L('Körük zemini', 'Bellows floor')}</span><input type="checkbox" data-k="wall" data-p="belFloor" ${o.bel.floor !== 0 ? 'checked' : ''}></label>`;
        { const bm = belMat(o, isLight());
          h += fld(L('Körük malzemesi', 'Bellows material'), 'wall', 'belMat', bm.kind, { sel: Object.fromEntries(Object.entries(BEL_MATS).map(([k, v]) => [k, L(...v)])) });
          if (bm.kind === 'membrane') h += `<p class="muted" style="margin:0 0 6px">${L('Yalnızca yan körükler yarı saydam; tavan ve zemin opak kalır.', 'Only the folded sides are see-through; the roof and floor stay opaque.')}</p>`;
          h += fld(L('🎨 Körük rengi', '🎨 Bellows colour'), 'wall', 'belCol', bm.col, { type: 'color' });
          if (bm.custom) h += `<div class="row"><button class="btn sm" data-act="belcolreset">↺ ${L('Varsayılan renk', 'Default colour')}</button></div>`; }
        h += `<div class="row"><button class="btn sm" data-act="belhome" title="${L('Şimdiki yeri ilk konum yap (körük kapanır)', 'Make the current place the first position (the bellows closes)')}">📍 ${L('İlk konum = şimdiki yer', 'First position = here')}</button></div>`;
      } }
    if (os.every(x => x.o.wt === 'railing')) h += fld(L('Korkuluk stili', 'Railing style'), 'wall', 'rs', railStyle(o), { sel: Object.fromEntries(Object.entries(RAIL_STYLES).map(([k, v]) => [k, L(...v)])) });
    if (os.every(x => x.o.wt === 'fence')) h += fld(L('Çit stili', 'Fence style'), 'wall', 'fs', fenceStyle(o), { sel: Object.fromEntries(Object.entries(FENCE_STYLES).map(([k, v]) => [k, L(...v)])) });
    if (os.every(x => x.o.wt === 'curtain')) {
      // dikme modülü + ara dikme adedi (#71): adet girilirse eşit bölmeler, modül girilirse adet yeniden hesaplanır
      const bays = curtainBays(o), fixed = o.mulN != null;
      h += fld(L('Dikme aralığı (cm)', 'Mullion spacing (cm)'), 'wall', 'mul', fixed ? Math.round(wLen(o) / bays) : (+o.mul || MUL_DEF), { min: 20, max: 1000, step: 10 });
      h += fld(L('Ara dikme adedi', 'Intermediate mullions'), 'wall', 'mulN', bays - 1, { min: 0, max: 200, step: 1 });
      h += `<p class="muted" style="margin:0 0 6px">${L(`${bays} eşit cam bölme · 0 = tek parça cam`, `${bays} equal glass bay(s) · 0 = one uninterrupted pane`)}</p>`;
      // yatay kayıt / profil aralığı + adedi (#250): 0 = ara yatay profil yok
      const trH = +o.h || curFloorH(), rows = curtainRows(o, trH), trFixed = o.trN != null;
      h += fld(L('Yatay profil aralığı (cm)', 'Transom spacing (cm)'), 'wall', 'tr', rows > 1 ? (trFixed ? Math.round(trH / rows) : (+o.tr || Math.round(trH / rows))) : 0, { min: 0, max: 1000, step: 10 });
      h += fld(L('Ara yatay profil adedi', 'Intermediate transoms'), 'wall', 'trN', rows - 1, { min: 0, max: 100, step: 1 });
      // serbest kotlar: her profil istenen yüksekliğe yazılır (görünüş editöründe sürüklenir); aralık / adet girilince yeniden eşit dağılır
      h += fld(L('Yatay profil kotları', 'Transom heights') + (isImp() ? ' (ft-in)' : ' (cm)'), 'wall', 'trY', curtainTransoms(o, trH).map(y => isImp() ? fmtFtIn(y, 8) : Math.round(y * 10) / 10).join(isImp() ? '; ' : ', '), { type: 'text' });
      const trFree = Array.isArray(o.trY) && o.trY.length;
      h += `<p class="muted" style="margin:0 0 6px">${rows > 1 ? L(`${rows} yatay cam sıra${trFree ? ' · serbest kotlar' : ''} · 0 = yatay profil yok`, `${rows} horizontal glass row(s)${trFree ? ' · custom heights' : ''} · 0 = no transoms`) : L('0 = ara yatay profil yok', '0 = no intermediate transoms')} · ${L('kotlar tabandan, görünüşte sürüklenebilir', 'heights from the base, drag them in an elevation')}</p>`;
      if (trFree) h += `<div class="row"><button class="btn sm" data-act="treven">↕ ${L('Eşit dağıt', 'Space evenly')}</button></div>`;
    }
    h += fld(L('🎨 Duvar boyası', '🎨 Wall paint'), 'wall', 'color', o.color || '#f5f1e8', { type: 'color' });
    h += `<div class="row swatches">${PAINTS.map(([c, tr, en]) => `<button class="btn sm swatch${o.color === c ? ' on' : ''}" data-act="paint" data-c="${c}" title="${L(tr, en)}" style="background:${c}"></button>`).join('')}<button class="btn sm" data-act="paint" data-c="" title="${L('Varsayılan renk', 'Default colour')}">${L('↺ Varsayılan', '↺ Default')}</button></div>`;
    if (os.every(x => isSolidWall(x.o))) h += wallFacesHtml(o, n, os);
    if (n === 1 && isSolidWall(o)) h += compPanelHtml('wall', o) + vfPanelHtml(o, n);
    if (n === 1) {
      // #202: eğrilik (sehim) ve yay boyu; orta tutamakla da bükülür
      h += fld(L('Eğrilik (cm)', 'Curvature (cm)'), 'wall', 'bulge', +o.bulge || 0, { step: 5 });
      if (isCurved(o)) h += `<div class="stat"><span>⌒ ${L('Yay boyu', 'Arc length')}</span><b>${fmtLen(wallLen(o))}</b></div>`;
      h += fld(L('Açı (°)', 'Angle (°)'), 'wall', 'deg', wallDeg(o), { step: 5, min: 0, max: 360 });
      h += fld(L('Sabit Nokta (Menteşe)', 'Fixed Point (Pivot)'), 'wall', 'pivot', wallPivot(o), {
        sel: {
          a: L(`A Ucu (${Math.round(o.a.x)}, ${Math.round(o.a.y)})`, `Point A (${Math.round(o.a.x)}, ${Math.round(o.a.y)})`),
          b: L(`B Ucu (${Math.round(o.b.x)}, ${Math.round(o.b.y)})`, `Point B (${Math.round(o.b.x)}, ${Math.round(o.b.y)})`)
        }
      });
      h += `<div class="stat"><span>${L('Üzerindeki açıklıklar', 'Openings on wall')}</span><b>${F().ops.filter(p => p.wall === o.id).length}</b></div>`;
      h += `<h4>📐 ${L('Açılı Konumlar (Tıkla & Değiştir)', 'Angle Positions (Click to Cycle)')}</h4>`;
      if (Array.isArray(o.angles) && o.angles.length) {
        const curIdx = clamp(o.posIdx ?? 0, 0, o.angles.length - 1);
        h += `<p class="muted" style="margin:0 0 6px">${L('Tuvalde duvara her tıkladığınızda sıradaki konuma geçer. Konum açılarını aşağıdan veya döndürme kolundan ayarlayın:', 'Clicking the wall on canvas cycles through positions. Adjust angles below or via the rotation handle:')}</p>`;
        o.angles.forEach((ang, idx) => {
          const isCur = idx === curIdx;
          h += `<div class="f" style="gap:4px">
            <button class="btn sm ${isCur ? 'primary' : ''}" data-act="wallposGo" data-idx="${idx}" style="flex:1;justify-content:flex-start" title="${L('Bu konuma geç', 'Switch to this position')}">${isCur ? '● ' : '○ '}${L('Konum', 'Pos')} ${idx + 1}</button>
            <input type="number" data-k="wallpos" data-p="${idx}" value="${Math.round(ang * 10) / 10}" step="5" min="0" max="360" style="width:68px" title="${L('Konum açısı (°)', 'Position angle (°)')}">
            <button class="btn sm" data-act="wallposSetCur" data-idx="${idx}" title="${L('Duvarın mevcut açısını bu konuma kaydet', 'Save current wall angle to this position')}">📍</button>
            <button class="btn sm" data-act="wallposDel" data-idx="${idx}" style="color:var(--danger)" title="${L('Bu konumu sil', 'Delete position')}">✕</button>
          </div>`;
        });
        h += `<div class="row" style="margin-top:6px">
          <button class="btn sm" data-act="wallposAdd">＋ ${L('Konum ekle', 'Add position')}</button>
          <button class="btn sm" data-act="wallposClear" style="color:var(--danger)">✕ ${L('Kaldır', 'Clear')}</button>
        </div>`;
      } else {
        h += `<p class="muted" style="margin:0 0 6px">${L('Duvarı sabit noktasından dönen 3 konumlu (veya istediğiniz sayıda) hareketli duvara dönüştürün; duvara tıkladıkça Konum 1 → 2 → 3 değişir.', 'Turn this wall into a hinged multi-position wall; clicking the wall cycles Position 1 → 2 → 3.')}</p>
        <div class="row"><button class="btn sm primary" data-act="wallposInit">📐 ${L('3 Konumlu Açılır Duvar Yap', 'Enable 3 Angle Positions')}</button></div>`;
      }
    }
    h += acts();
  } else if (k === 'op') {
    const hostW = F().walls.find(x => x.id === o.wall), onLow = !!hostW && isLowWall(hostW), gate = isGate(o, hostW);
    const tSel = onLow ? (isEN() ? { door: 'Single gate', double: 'Double gate', slide: 'Sliding gate', arch: 'Open gap (no gate)' } : { door: 'Tek kanatlı bahçe kapısı', double: 'Çift kanatlı bahçe kapısı', slide: 'Sürgülü bahçe kapısı', arch: 'Boş geçit (kapısız)' })
      : (isEN() ? { door: 'Door', double: 'Double door', slide: 'Sliding', arch: 'Archway', window: 'Window' } : { door: 'Kapı', double: 'Çift kapı', slide: 'Sürgülü', arch: 'Açıklık', window: 'Pencere' });
    if (onLow && o.type === 'window') tSel.window = L('Pencere', 'Window');
    h += fld(L('Tür', 'Type'), 'op', 'type', o.type, { sel: tSel });
    h += fld(L('Genişlik (cm)', 'Width (cm)'), 'op', 'w', o.w, { min: 20, max: 500 }) + fld(L('Yükseklik (cm)', 'Height (cm)'), 'op', 'h', o.h, { min: 20, max: 400 }) + (onLow && o.type !== 'window' ? '' : fld(L('Denizlik (cm)', 'Sill height (cm)'), 'op', 'sill', o.sill, { min: 0, max: 300 }));
    if (o.type === 'door' || o.type === 'double') h += `<label class="f"><span>${L('Açık (90°)', 'Open (90°)')}</span><input type="checkbox" data-k="op" data-p="open" ${o.open ? 'checked' : ''}></label>`;
    else if (o.type === 'slide') h += `<label class="f"><span>${L('Açık', 'Open')}</span><input type="checkbox" data-k="op" data-p="open" ${o.open ? 'checked' : ''}></label>`;
    if (gate) {
      h += fld(L('Kapı stili', 'Gate style'), 'op', 'gs', gateStyle(o), { sel: Object.assign({ '': L('Çite uysun', 'Match the fence') }, biOpts(GATE_STYLES)) });
      h += fld(L('Kapı rengi', 'Gate colour'), 'op', 'color', gateCol(o, hostW), { type: 'color' });
      h += `<div class="stat">${L('Kanat çitin stiline uyar. Açmak / kapatmak için kapıya tıklayın.', 'The gate matches the fence style. Click it to open or close it.')}</div>`;
    } else if (isDoorOp(o)) {
      const dm = doorMat(o);
      h += fld(L('Malzeme', 'Material'), 'op', 'mat', dm, { sel: biOpts(DOOR_MATS) });
      if (dm === 'glass' || dm === 'paneled') h += fld(L('Cam', 'Glass'), 'op', 'glass', o.glass === 'frosted' ? 'frosted' : 'clear', { sel: biOpts(GLASS_KINDS) });
      if (dm !== 'glass') h += fld(L('Kanat rengi', 'Leaf colour'), 'op', 'color', doorLeafCol(o), { type: 'color' });
    }
    if (o.type !== 'arch' && !onLow) h += fld(L('Kasa rengi', 'Frame colour'), 'op', 'frameCol', o.frameCol || '#c3c1bf', { type: 'color' });
    if (o.color || o.frameCol) h += `<div class="row"><button class="btn sm" data-act="opcolreset">${L('↺ Varsayılan renkler', '↺ Default colours')}</button></div>`;
    h += acts();
  } else if (k === 'furn') {
    h += fld(L('Etiket', 'Label'), 'furn', 'label', o.label || '', { type: 'text' });
    const isBm = isBeamFurn(o);
    h += fld(isBm ? L('Uzunluk (cm)', 'Length (cm)') : L('Genişlik (cm)', 'Width (cm)'), 'furn', 'w', o.w, { min: 5 })
      + fld(isBm ? L('Kiriş genişliği (cm)', 'Beam width (cm)') : L('Derinlik (cm)', 'Depth (cm)'), 'furn', 'd', o.d, { min: 5 })
      + (isParamRoof(o) ? '' : fld(isBm ? L('Kiriş yüksekliği (cm)', 'Beam depth (cm)') : L('Yükseklik 3B (cm)', '3D Height (cm)'), 'furn', 'h', o.h, { min: 1 }))
      + fld(L('Açı (°)', 'Angle (°)'), 'furn', 'rot', o.rot, { min: 0, max: 360 }) + fld(L('Renk', 'Color'), 'furn', 'color', o.color, { type: 'color' });
    if (isProfFurn(o)) {
      const pt = Math.round(profT(o) * 10) / 10;
      h += fld(L('Profil türü', 'Profile type'), 'furn', 'prof', profOf(o), { sel: biOpts(PROFILES) }) + fld(L('Malzeme', 'Material'), 'furn', 'pmat', profMatOf(o), { sel: biOpts(PROF_MATS) });
      if (profOf(o) !== 'rect') h += fld(L('Flanş / cidar kalınlığı (cm)', 'Flange / wall thickness (cm)'), 'furn', 'pt', pt, { min: 0.1, step: 0.1 });
      h += fld(L('Eğim (°) — uzun ucu aşağı', 'Slope (°) — long end goes down'), 'furn', 'ry', +o.ry || 0, { min: 0, max: 360, step: 5 });
    }
    if (isColFurn(o)) h += fld(L('Kolon stili', 'Column style'), 'furn', 'colStyle', colStyleOf(o), { sel: biOpts(COL_STYLES) });
    if (isBm) {
      const be = furnElev(o), bt = Math.round(be + (+o.h || 0));
      h += fld(L('Malzeme', 'Material'), 'furn', 'smat', beamMatOf(o), { sel: biOpts(BEAM_MATS) });
      if (n === 1) h += `<div class="stat"><span>${L('Kiriş kotu', 'Beam elevation')}</span><b>${L('Alt', 'Soffit')} +${Math.round(be)} · ${L('Üst', 'Top')} +${bt} cm</b></div>`;
    }
    if (!furnTilted(o)) h += `<label class="f" title="${L('Açıkken köşeden boyutlandırma karşı köşeyi sabit tutar (sürüklerken Alt tuşu geçici olarak tersini seçer)', 'When on, corner resizing keeps the opposite corner fixed (hold Alt while dragging to toggle temporarily)')}"><span>${L('Tek taraflı boyutlandır (Alt)', 'One-sided resize (Alt)')}</span><input type="checkbox" data-k="ui" data-p="oneSidedResize" ${ui.oneSidedResize ? 'checked' : ''}></label>`;
    h += fld(o.k === 'stairs' || o.k === 'ramp' ? L('Başlangıç kotu (cm)', 'Start level (cm)') : L('Yerden yükseklik (cm)', 'Height above floor (cm)'), 'furn', 'elev', furnElev(o), { min: -FURN_ELEV_MAX, max: FURN_ELEV_MAX, step: 5 }); // duvara asılan eşya (#61); merdiven / rampa: kattan yukarı (+) veya aşağı (−) başlar (#137)
    if (o.k !== 'stairs' && o.k !== 'ramp' && o.k !== 'roof') h += `<label class="f"><span>${L('Tavana sabit', 'On the ceiling')}</span><input type="checkbox" data-k="furn" data-p="mount" ${o.mount === 'ceil' ? 'checked' : ''} title="${L('Kat yüksekliği değişince tavanda kalır', 'Stays on the ceiling when the storey height changes')}"></label>`;
    if (isLightFix(o)) h += lightPanelHtml(o, n);
    else if (partLit(o)) h += partLightPanelHtml(o); // mobilya stüdyosunda eklenen ışıklı parçalar
    h += acts();
    if (!NO_TILT_K.has(o.k)) { // tüm eksenlerde döndürme: öne / arkaya (X) ve yana (Y) yatırma; 3B'de en alt nokta zemine oturur
      h += fld(L('Öne / arkaya yatır X (°)', 'Tilt forward / back X (°)'), 'furn', 'rx', +o.rx || 0, { min: 0, max: 360, step: 15 }) + fld(L('Yana yatır Y (°)', 'Tilt sideways Y (°)'), 'furn', 'ry', +o.ry || 0, { min: 0, max: 360, step: 15 });
    }
    if (o.k === 'ramp' && n === 1) {
      // rampa ayarları (#58): tür, korkuluk; canlı eğim (% ve 1:X) + yönetmelik rozeti
      const sl = rampSlope(o), [cc, ctr, cen] = RAMP_CLS[sl.cls];
      h += `<h4>${L('Rampa', 'Ramp')}</h4>` + fld(L('Tür', 'Type'), 'furn', 'rampType', rampType(o), { sel: biOpts(RAMP_TYPES) })
        + fld(L('Korkuluk', 'Railing'), 'furn', 'railing', rampRail(o), { sel: biOpts(STAIR_RAILS) })
        + (rampRail(o) !== 'none' ? fld(L('Korkuluk stili', 'Railing style'), 'furn', 'rs', railStyle(o), { sel: Object.fromEntries(Object.entries(RAIL_STYLES).map(([k, v]) => [k, L(...v)])) }) : '')
        + `<p class="muted" style="margin:0 0 6px">${L('Genişlik = G, uzunluk = D (yatay), kot farkı = Y alanları.', 'Width = W, length = D (horizontal), rise = H fields.')}</p>`
        + `<div class="stat"><span>${L('Eğim', 'Slope')}</span><b>${pctTxt(sl.pct)} · 1:${isFinite(sl.ratio) ? Math.round(sl.ratio * 10) / 10 : '∞'} · ${Math.round(sl.deg * 10) / 10}°</b></div>`
        + `<div class="stat"><span>${L('Uygunluk', 'Compliance')}</span><b style="color:${cc}">${L(ctr, cen)}</b></div>`;
    }
    if (isParamRoof(o) && n === 1) {
      // parametrik çatı (#115): tür, eğim, mahya konumu / yönü, kırma ucu, saçak, kalınlık, kaplama; yükseklik parametrelerden
      const q = roofP(o), rise = roofRise(o), sw = q.dir === 'd', hl = (sw ? o.d : o.w) / 2 || 1, hr = (sw ? o.w : o.d) / 2;
      h += `<h4>${L('Çatı', 'Roof')}</h4>` + fld(L('Tür', 'Type'), 'furn', 'roofType', q.type, { sel: biOpts(ROOF_TYPES) });
      if (!q.flat) h += fld(L('Eğim (°)', 'Pitch (°)'), 'furn', 'pitch', q.pitch, { min: 1, max: ROOF_PITCH_MAX, step: 1 })
        + fld(q.type === 'shed' ? L('Eğim yönü', 'Slope runs across') : L('Mahya yönü', 'Ridge runs along'), 'furn', 'ridgeDir', q.dir, { sel: { w: L('Genişlik (G)', 'Width (W)'), d: L('Derinlik (D)', 'Depth (D)') } });
      if (q.type === 'gable' || q.type === 'hip') h += fld(L('Mahya kaçıklığı (%)', 'Ridge offset (%)'), 'furn', 'ridge', Math.round(q.ridge * 100), { min: -45, max: 45, step: 5 });
      if (q.type === 'hip') h += fld(L('Kırma ucu (% yarı boy)', 'Hip end (% of half length)'), 'furn', 'hip', Math.round((q.hip == null ? Math.min(1, hr / hl) : q.hip) * 100), { min: 5, max: 100, step: 5 });
      h += fld(L('Saçak çıkıntısı (cm)', 'Eaves overhang (cm)'), 'furn', 'over', q.over, { min: 0, max: ROOF_OVER_MAX, step: 5 })
        + fld(L('Kalınlık (cm)', 'Thickness (cm)'), 'furn', 'th', q.th, { min: 2, max: 80 })
        + fld(L('Kaplama', 'Covering'), 'furn', 'rmat', q.mat, { sel: biOpts(ROOF_MATS) }) + compPanelHtml('furn', o)
        + `<div class="stat"><span>${L('Mahya yüksekliği', 'Ridge height')}</span><b>${Math.round(rise)} cm · ${L('toplam', 'total')} ${Math.round(rise + q.th)} cm</b></div>`
        + (q.flat || q.type === 'hip' || hasRoofPts(o) ? '' : fld(L('Mertek aralığı (cm)', 'Rafter spacing (cm)'), 'furn', 'fsp', +o.fsp || 60, { min: 20, max: 200, step: 5 }) + fld(L('Aşık aralığı (cm)', 'Purlin spacing (cm)'), 'furn', 'psp', +o.psp || 150, { min: 60, max: 400, step: 10 }))
        + `<p class="muted" style="margin:0 0 6px">${L('G × D = duvar hattı; saçak dışarı taşar. Yerden yükseklik = duvar üstü.', 'W × D = wall line; the eaves stick out. Height above floor = top of the walls.')}</p>`;
    }
    if (o.k === 'stairs' && n === 1) {
      // merdiven ayarları (#33): rıht sayısı, tür, korkuluk; rıht / basamak ve Blondel konfor kontrolü
      const st = stairSteps(o), bl = blondel(st.riser, st.tread), bc = bl.ok ? '#16a34a' : bl.warn ? '#d97706' : 'var(--danger)';
      h += `<h4>${L('Merdiven', 'Stairs')}</h4>` + fld(L('Tür', 'Type'), 'furn', 'stairType', st.type, { sel: biOpts(STAIR_TYPES) })
        + fld(L('Rıht sayısı', 'Number of risers'), 'furn', 'stepN', st.n, { min: 2, max: 60, step: 1 })
        + fld(L('Korkuluk', 'Railing'), 'furn', 'railing', o.railing || 'right', { sel: biOpts(STAIR_RAILS) })
        + ((o.railing || 'right') !== 'none' ? fld(L('Korkuluk stili', 'Railing style'), 'furn', 'rs', railStyle(o), { sel: Object.fromEntries(Object.entries(RAIL_STYLES).map(([k, v]) => [k, L(...v)])) }) : '')
        + `<div class="stat"><span>${L('Rıht yüksekliği', 'Riser height')}</span><b>${(Math.round(st.riser * 10) / 10)} cm</b></div>`
        + `<div class="stat"><span>${L('Basamak derinliği', 'Tread depth')}</span><b>${(Math.round(st.tread * 10) / 10)} cm</b></div>`
        + `<div class="stat" title="${L('Blondel kuralı: 2 × rıht + basamak ≈ 63 cm (60–64 rahat)', 'Blondel rule: 2 × riser + tread ≈ 63 cm (60–64 is comfortable)')}"><span>2r + t</span><b style="color:${bc}">${Math.round(bl.v * 10) / 10} cm ${bl.ok ? '✓' : bl.warn ? '≈' : '✗'}</b></div>`
        + `<div class="row"><button class="btn sm" data-act="stairwmode" title="${L('Hizalarken genişlik: boşluğa / kapıya eşit ya da merdivenin kendi genişliği (yerleştirirken S)', 'Width when aligning: fill the gap / door, or keep the stair width (S while placing)')}">↔ ${stairWidthMode() === 'fit' ? L('Genişlik: boşluğa eşit', 'Width: fit to space') : L('Genişlik: serbest', 'Width: free')}</button></div>`
        + (P.floors[fi + 1] && stairVoidOf(o) ? `<div class="stat"><span>${L('Üst katta boşluk', 'Stairwell above')}</span><b style="color:#16a34a">✓ ${L('merdiveni izler', 'follows the stair')}</b></div>` : '');
    }
    if (Array.isArray(o.parts) && o.parts.length && n === 1) { // çok parçalı mobilya: parça sayısı + doğrulama (düzenleme şimdilik MCP / JSON ile)
      const v = validateParts(o);
      h += `<div class="stat" title="${L('Bu mobilya parçalardan oluşur; ölçüleri değiştirince parçalar birlikte ölçeklenir', 'This item is built from parts; resizing it scales the parts with it')}"><span>🧩 ${L('Parçalar', 'Parts')}</span><b style="color:${v.ok ? '#16a34a' : 'var(--danger)'}">${v.count}${v.ok ? '' : ' ⚠'}</b></div>`;
    }
    if (o.k !== 'stairs' && o.k !== 'roof' && n === 1) h += `<div class="row"><button class="btn sm" data-act="parts" title="${L('Mobilyayı kutu, silindir ve kürelerden kurun: ayaklar, tabla, raflar…', 'Build the item from boxes, cylinders and spheres: legs, top, shelves…')}">🧩 ${Array.isArray(o.parts) && o.parts.length ? L('Parçaları düzenle', 'Edit parts') : L('Parçalardan kur', 'Build from parts')} · ${L('stüdyo', 'studio')}</button></div>`;
    if (o.type !== 'shape' && n === 1) h += `<div class="row"><button class="btn sm" data-act="savepreset" title="${L('Bu ölçü ve rengi kütüphaneye kaydet, tekrar tekrar yerleştir', 'Save this size and colour to the library and place it again')}">💾 ${L('Kütüphaneye kaydet', 'Save to library')}</button></div>`;
    if (n === 1) h += `<div class="row"><button class="btn sm" data-act="storepub" title="${L('Bu mobilyayı topluluk mağazasında paylaş: herkes kendi planında kullanabilir', 'Share this item in the community store: anyone can use it in their plans')}">🌐 ${L('Toplulukta yayınla', 'Publish to community')}</button></div>`;
    if (o.type === 'shape') h += `<div class="row"><button class="btn sm primary" data-act="saveshape">💾 ${L('Şekli kütüphaneye kaydet', 'Save shape to library')}</button></div>`;
  } else if (k === 'room') {
    h += fld(L('Ad', 'Name'), 'room', 'name', o.name, { type: 'text' }) + fld(L('Renk', 'Color'), 'room', 'color', o.color, { type: 'color' }) + fld(L('Zemin', 'Flooring'), 'room', 'floor', o.floor || 'none', { sel: floorOpts() }) + glassFld('room', o) + (o.floor === 'glass' ? '' : fld(L('Döşeme kalınlığı (cm)', 'Slab thickness (cm)'), 'room', 'slabT', roomSlabT(o), { min: 0, max: 200, step: 5 })) + `<div class="row"><button class="btn sm" data-act="texadd">${L('🎨 Doku oluştur / yükle…', '🎨 Create / upload texture…')}</button></div>` + (n === 1 ? texDirHtml('room', o, o.floor) : '');
    if (n === 1 && roomSlabT(o) > 0) h += compPanelHtml('room', o);
    if (n === 1) {
      const rb = bboxOf('room', o);
      if (rb) {
        h += fld(L('Konum X (cm)', 'Position X (cm)'), 'room', 'rx', Math.round(rb.x0), { step: 10 })
          + fld(L('Konum Y (cm)', 'Position Y (cm)'), 'room', 'ry', Math.round(rb.y0), { step: 10 })
          + fld(L('Genişlik (cm)', 'Width (cm)'), 'room', 'rw', Math.round(rb.x1 - rb.x0), { min: 20, step: 10 })
          + fld(L('Derinlik (cm)', 'Depth (cm)'), 'room', 'rd', Math.round(rb.y1 - rb.y0), { min: 20, step: 10 });
      }
      h += `<div class="stat"><span>${L('Alan', 'Area')}</span><b>${fmtArea(polyArea(o.pts))}</b></div><div class="stat"><span>${L('Çevre', 'Perimeter')}</span><b>${fmtLen(polyPerim(o.pts))}</b></div><div class="stat"><span>${L('Köşe sayısı', 'Vertices')}</span><b>${o.pts.length}</b></div>`;
    }
    if (n === 1 && o.floor !== 'glass') h += slopePanelHtml(o); // eğimli zemin
    h += acts();
    if (n === 1) { const ls = roomLights(o); if (ls.length) { const on = ls.filter(litOn).length; h += `<div class="stat"><span>💡 ${L('Işıklar', 'Lights')}</span><b>${on} / ${ls.length} ${L('açık', 'on')}</b></div>`; } }
  } else if (k === 'zone') { // arsa / dış zemin (#150)
    h += fld(L('Tür', 'Type'), 'zone', 'zt', o.zt, { sel: Object.fromEntries(Object.entries(ZONE_TYPES).map(([id, [tr, en]]) => [id, L(tr, en)])) }) + fld(L('Ad', 'Name'), 'zone', 'name', o.name || '', { type: 'text' });
    if (o.zt === 'parcel') {
      h += fld(L('Çekme mesafesi (cm)', 'Setback (cm)'), 'zone', 'setback', +o.setback || 0, { min: 0, max: ZONE_SB_MAX, step: 50 });
      if (n === 1 && o.pts.length <= 24) { h += `<h4>${L('Kenarlar', 'Edges')}</h4>`; o.pts.forEach((a, i) => { const b = o.pts[(i + 1) % o.pts.length]; h += `<div class="row" style="align-items:center;gap:6px"><span class="muted" style="min-width:5.5em">${i + 1}. ${fmtLen(Math.hypot(b.x - a.x, b.y - a.y))}</span><input type="number" min="0" step="50" data-k="zsb" data-p="sb" data-i="${i}" value="${Array.isArray(o.sb) ? o.sb[i] || 0 : +o.setback || 0}" style="width:6em" title="${L('Bu kenarın çekme mesafesi (cm)', 'Setback of this edge (cm)')}"><span class="muted">cm</span></div>`; }); }
    } else if (o.zt === 'cut') {
      h += fld(L('Kazı derinliği (cm)', 'Excavation depth (cm)'), 'zone', 'dep', zoneCutDep(o), { min: 10, max: ZONE_CUT_MAX, step: 10 });
    } else {
      h += fld(L('Kaplama', 'Finish'), 'zone', 'floor', zoneFinish(o), { sel: floorOpts() }) + `<div class="row"><button class="btn sm" data-act="texadd">${L('🎨 Doku oluştur / yükle…', '🎨 Create / upload texture…')}</button></div>` + (n === 1 ? texDirHtml('zone', o, zoneFinish(o)) : '')
        + fld(L('Renk tonu', 'Tint'), 'zone', 'color', o.color || (isLight() ? '#c9c3b8' : '#4b5563'), { type: 'color' })
        + fld(L('Bordür yüksekliği (cm)', 'Curb height (cm)'), 'zone', 'curb', +o.curb || 0, { min: 0, max: ZONE_CURB_MAX });
      if (o.color) h += `<div class="row"><button class="btn sm" data-act="zonecolreset">${L('↺ Varsayılan renk', '↺ Default colour')}</button></div>`;
    }
    if (n === 1) { let per = 0; for (let i = 0; i < o.pts.length; i++) { const a = o.pts[i], b = o.pts[(i + 1) % o.pts.length]; per += Math.hypot(b.x - a.x, b.y - a.y); } h += `<div class="stat"><span>${L('Alan', 'Area')}</span><b>${fmtArea(Math.abs(polyArea(o.pts)))}</b></div><div class="stat"><span>${L('Çevre', 'Perimeter')}</span><b>${fmtLen(per)}</b></div>`; }
    h += `<p class="muted" style="margin:6px 0">${o.zt === 'cut' ? L('Zemini doğal topraktan bu derinlikte oyar: 3B\'de, kesitte ve yürürken çukur olur; tabanı topraktır. Zemin kat izinin dışında çizin.', 'Cuts the ground this deep below the natural soil: a pit in 3D, in sections and when walking; its floor is earth. Draw it outside the ground-floor footprint.') : o.zt === 'parcel' ? L('Arsa sınırı yalnızca çizimdir: 3B\'de yere ince bir çizgi olarak düşer, oda alanlarına girmez.', 'The parcel is a drawing only: in 3D it is a thin line on the ground; it is not counted in room areas.') : L('3B\'de zemine (ya da araziye) oturan bir yüzey olur, üstünde yürünür; oda sayısına ve iç alan toplamına girmez.', 'In 3D this becomes a surface on the ground (or draped on the terrain) you can walk on; it is not counted as a room or in indoor area totals.')}</p>`;
    h += acts();
  } else if (k === 'slab' || k === 'void') {
    // serbest döşeme (#22) / döşeme boşluğu (#23): ad, tür/malzeme, konum-boyut, alan
    h += fld(L('Ad', 'Name'), k, 'name', o.name || '', { type: 'text' });
    if (k === 'slab') {
      const sp = slabP(o), isGlass = o.floor === 'glass';
      h += fld(L('Kaplama', 'Finish'), 'slab', 'floor', o.floor || 'none', { sel: floorOpts() }) + `<div class="row"><button class="btn sm" data-act="texadd">${L('🎨 Doku oluştur / yükle…', '🎨 Create / upload texture…')}</button></div>` + glassFld('slab', o) + (n === 1 ? texDirHtml('slab', o, o.floor) : '')
        + fld(L('Renk', 'Color'), 'slab', 'color', o.color || '#cbd5e1', { type: 'color' });
      if (!isGlass) h += fld(L('Döşeme türü', 'Slab type'), 'slab', 'st', sp.st, { sel: Object.fromEntries(Object.entries(SLAB_TYPES).map(([id, [tr, en]]) => [id, L(tr, en)])) });
      if (isGlass || sp.st === 'solid') {
        h += fld(L('Kalınlık (cm)', 'Thickness (cm)'), 'slab', 't', o.t ?? 20, { min: 5, max: 100 });
      } else {
        h += fld(L('Üst plak (cm)', 'Topping (cm)'), 'slab', 'topT', sp.topT, { min: SLAB_TOPT_MIN, max: SLAB_TOPT_MAX })
          + fld(L('Diş yüksekliği (cm)', 'Rib depth (cm)'), 'slab', 'ribH', sp.ribH, { min: SLAB_RIBH_MIN, max: SLAB_RIBH_MAX })
          + fld(L('Diş genişliği (cm)', 'Rib width (cm)'), 'slab', 'ribW', sp.ribW, { min: SLAB_RIBW_MIN, max: SLAB_RIBW_MAX })
          + fld(sp.st === 'waffle' ? L('Diş aralığı 1 (cm)', 'Rib spacing 1 (cm)') : L('Diş aralığı (cm)', 'Rib spacing (cm)'), 'slab', 'ribS', sp.ribS, { min: Math.max(SLAB_RIBS_MIN, sp.ribW + 5), max: SLAB_RIBS_MAX, step: 5 })
          + (sp.st === 'waffle' ? fld(L('Diş aralığı 2 (cm)', 'Rib spacing 2 (cm)'), 'slab', 'ribS2', sp.ribS2, { min: Math.max(SLAB_RIBS_MIN, sp.ribW + 5), max: SLAB_RIBS_MAX, step: 5 }) : '')
          + fld(L('Yön açısı (°)', 'Orientation (°)'), 'slab', 'ribAng', sp.ribAng, { min: 0, max: 180, step: 15 })
          + `<div class="stat"><span>${L('Toplam kalınlık', 'Total depth')}</span><b>${fmtLen(sp.totalT)}</b></div>`;
      }
      h += fld(L('Kot farkı (cm)', 'Level offset (cm)'), 'slab', 'off', o.off || 0, { min: -SLAB_OFF_MAX, max: SLAB_OFF_MAX });
      if (n === 1 && !isGlass && sp.st === 'solid') h += compPanelHtml('slab', o);
      if (n === 1 && !isGlass) h += slopePanelHtml(o); // eğimli döşeme (teras, rampa, eğimli zemin)
      if (o.color) h += `<div class="row"><button class="btn sm" data-act="slabcolreset">${L('↺ Varsayılan renk', '↺ Default colour')}</button></div>`;
    } else h += fld(L('Tür', 'Type'), 'void', 'type', o.type || 'stair', { sel: Object.fromEntries(Object.entries(VOID_TYPES).map(([id, [tr, en]]) => [id, L(tr, en)])) })
      + (isRoofVoid(o) ? `<p class="muted" style="margin:0 0 6px">${L('Bu kattaki çatıyı deler (çatı ışığı, teras çıkışı); kat döşemesine dokunmaz.', 'Cuts the roof on this floor (skylight, roof hatch); the floor slab stays closed.')}</p>` : fld(L('Çukur derinliği (cm)', 'Pit depth (cm)'), 'void', 'dep', +o.dep || 0, { min: 0, max: VOID_DEP_MAX, step: 10 })
      + `<p class="muted" style="margin:0 0 6px">${+o.dep > 0 ? L('Tabanı olan bir çukur (havuz, asansör kuyusu…): içine koyduğunuz eşya tabana oturur.', 'A pit with a floor (pool, lift pit…): items you put in it sit on its floor.') : L('0 = açık boşluk: içine koyduğunuz eşya alt katın döşemesine iner. Derinlik girince tabanlı çukur olur.', '0 = open void: items you put in it go down to the floor below. Enter a depth for a pit with a floor.')}</p>`
      + (+o.dep > 0 ? '' : fld(L('Toprağı oy (cm)', 'Cut the ground (cm)'), 'void', 'gc', +o.gc || 0, { min: 0, max: VOID_DEP_MAX, step: 10 }) + `<p class="muted" style="margin:0 0 6px">${L('Zemin katta açık boşluğun altındaki toprağı bu derinlikte oyar (avlu, ışık kuyusu). 0 = toprak olduğu gibi kalır. Kot farkı eksi olan döşemeler toprağı kendiliğinden oyar.', 'On the ground floor, cuts the 3D ground under an open void to this depth (courtyard, light well). 0 = ground stays as is. Slabs with a negative level offset cut the ground by themselves.')}</p>`));
    if (n === 1) {
      const rb = bboxOf(k, o);
      if (rb) h += fld(L('Konum X (cm)', 'Position X (cm)'), k, 'rx', Math.round(rb.x0), { step: 10 })
        + fld(L('Konum Y (cm)', 'Position Y (cm)'), k, 'ry', Math.round(rb.y0), { step: 10 })
        + fld(L('Genişlik (cm)', 'Width (cm)'), k, 'rw', Math.round(rb.x1 - rb.x0), { min: 20, step: 10 })
        + fld(L('Derinlik (cm)', 'Depth (cm)'), k, 'rd', Math.round(rb.y1 - rb.y0), { min: 20, step: 10 });
      h += `<div class="stat"><span>${L('Alan', 'Area')}</span><b>${fmtArea(Math.abs(polyArea(o.pts)))}</b></div>`;
    }
    h += `<p class="muted" style="margin:6px 0">${k === 'slab'
      ? L('3B\'de duvar gerekmeden gerçek kalınlıkta döşeme olur; üstündeki mobilya döşemeye oturur.', 'In 3D this becomes a solid slab of real thickness, no walls needed; furniture on it sits on its top.')
      : L('3B\'de bu kattaki döşemede (alt katın tavanında) delik açar — merdiven üst kata çıkabilir.', 'In 3D this cuts a hole through this floor\'s slab (the ceiling below) so stairs can rise through it.')}</p>`;
    h += acts();
  } else if (k === 'dim') {
    h += `<div class="stat"><span>${L('Ölçü', 'Length')}</span><b>${fmtLen(dist(o.a, o.b))}</b></div>` + fld(L('Ofset (cm)', 'Offset (cm)'), 'dim', 'off', o.off ?? 40) + acts();
  } else if (k === 'axis') {
    if (n === 1) h += fld(L('Aks adı', 'Axis name'), 'axis', 'name', o.name || '', { type: 'text' }) + `<div class="stat"><span>${L('Uzunluk', 'Length')}</span><b>${fmtLen(dist(o.a, o.b))}</b></div>`;
    h += fld(L('Balon', 'Bubble'), 'axis', 'bub', o.bub || 'both', { sel: { both: L('İki uçta', 'Both ends'), a: L('Başta', 'Start'), b: L('Sonda', 'End'), none: L('Yok', 'None') } });
    h += `<p class="muted" style="margin:0 0 6px">${L('Duvar uçları aks kesişimlerine yakalanır. Akslar yalnızca 2B planda ve çıktılarda görünür.', 'Wall ends snap to axis crossings. Axes show in the 2D plan and its exports only.')}</p>` + acts();
  } else if (k === 'section') {
    h += fld(L('Ad', 'Name'), 'section', 'name', o.name || '', { type: 'text' }) + `<div class="stat"><span>${L('Uzunluk', 'Length')}</span><b>${fmtLen(dist(o.a, o.b))}</b></div>`;
    h += `<p class="muted" style="margin:0 0 6px">${L('Oklar bakış yönünü gösterir. Kesit tüm katları keser.', 'The arrows show the viewing direction. The section cuts through every floor.')}</p>` + acts();
  } else if (k === 'text' && n === 1 && o.note) {
    h += notePanelHtml(o) + acts();
  } else if (k === 'text') {
    h += fld(L('Metin', 'Text'), 'text', 'text', o.text, { type: 'text' }) + fld(L('Boyut', 'Size'), 'text', 'size', o.size, { min: 6, max: 200 }) + fld(L('Açı (°)', 'Angle (°)'), 'text', 'rot', o.rot || 0) + fld(L('Renk', 'Color'), 'text', 'color', o.color, { type: 'color' }) + acts();
  } else if (k === 'sketch') {
    h += fld(L('Kalem kalınlığı (cm)', 'Stroke width (cm)'), 'sketch', 'w', o.w || 4, { min: 0.5, max: 60, step: 0.5 }) + fld(L('Renk', 'Color'), 'sketch', 'color', o.color || '#1e293b', { type: 'color' });
    if (n === 1) h += `<div class="stat"><span>${L('Nokta sayısı', 'Points')}</span><b>${(o.pts || []).length}</b></div>`;
    h += acts();
  } else if (k === 'draft') {
    // 2B teknik çizim (#83): ölçüler + çizgi stili; 3B'de hiçbir şey üretmez
    const stat = (a, b) => `<div class="stat"><span>${a}</span><b>${b}</b></div>`, opts = m => Object.fromEntries(Object.entries(m).map(([a, b]) => [a, L(b[0], b[1])]));
    if (n === 1) {
      const circ = o.shape === 'circle', A = o.shape === 'arc' && draftArc(o);
      h += stat(L('Tür', 'Type'), circ ? L('Daire', 'Circle') : o.shape === 'arc' ? L('Yay', 'Arc') : draftClosed(o) ? L('Kapalı çoklu çizgi', 'Closed polyline') : o.pts.length === 2 ? L('Çizgi', 'Line') : L('Çoklu çizgi', 'Polyline'));
      if (circ) h += fld(L('Yarıçap (cm)', 'Radius (cm)'), 'draft', 'r', dist(o.pts[0], o.pts[1]), { min: 1, step: 1 }) + stat(L('Çap', 'Diameter'), fmtLen(2 * dist(o.pts[0], o.pts[1])));
      if (A) h += stat(L('Yarıçap', 'Radius'), fmtLen(A.r));
      h += stat(circ ? L('Çevre', 'Circumference') : L('Uzunluk', 'Length'), fmtLen(draftLen(o)));
      if (draftClosed(o)) h += stat(L('Alan', 'Area'), fmtArea(draftArea(o)));
      if (o.shape === 'pline' && o.pts.length > 2) h += `<label class="f"><span>${L('Kapalı', 'Closed')}</span><input type="checkbox" data-k="draft" data-p="closed" ${o.closed ? 'checked' : ''}></label>`;
    }
    h += fld(L('Çizgi kalınlığı (cm)', 'Line weight (cm)'), 'draft', 'w', o.w || 2, { min: 0.5, max: 60, step: 0.5 }) + fld(L('Çizgi tipi', 'Line type'), 'draft', 'dash', o.dash || 'solid', { sel: opts(DRAFT_DASH) }) + fld(L('Renk', 'Color'), 'draft', 'color', o.color || '#1e293b', { type: 'color' });
    if (os.every(x => draftClosed(x.o))) h += fld(L('Dolgu', 'Fill'), 'draft', 'fill', o.fill || 'none', { sel: opts(DRAFT_FILL) }) + ((o.fill || 'none') !== 'none' ? fld(L('Dolgu rengi', 'Fill colour'), 'draft', 'fillCol', o.fillCol || o.color || '#1e293b', { type: 'color' }) : '');
    h += `<p class="muted" style="margin:6px 0">${L('Yalnızca 2B çizim: 3B görünümde yer almaz.', '2D drawing only: it does not appear in 3D.')}</p>` + acts();
  } else if (k === 'bg') {
    h += `<p class="muted" style="margin:0 0 8px">${L('Görseli tuvalde sürükleyerek taşıyabilir, köşelerinden boyutlandırabilirsiniz (Shift: serbest oran).', 'Drag the image on the canvas to reposition, or drag its corners to resize (Shift: free aspect ratio).')}</p>` + bgFields(true);
  }
  if (LAYER_ARR[k]) h += `<div class="row layer-row" title="${L('Çakışan nesnelerde çizim sırası (2B ve 3B)', 'Drawing order where objects overlap (2D and 3D)')}"><span class="muted">${L('Katman', 'Layer')}</span>${layerActionsFor(pCtx, 'panel').map(a => `<button class="btn sm" data-act="layer" data-dir="${a.dir}" title="${esc(actLabel(a, pCtx, 'panel'))} (${a.key})">${a.icon}</button>`).join('')}</div>`;
  const gsAll = os.filter(x => GROUPABLE[x.kind]);
  if (gsAll.length >= 2) h += groupBtnHtml(gsAll);
  if (gsAll.some(x => x.o.grp)) h += `<div class="row"><button class="btn sm" data-act="ungroup">📦✕ ${L('Grubu çöz', 'Ungroup')}</button></div>`;
  h += grpElevHtml(os);
  h += variantUIHtml();
  h += hiddenPanelHtml(true);
  el.innerHTML = h;
  propsTidy(el, k);
  propsGrid(el, k);
}
/* Daha kısa özellik paneli (#198): ortak eylemler (kopyala, çoğalt, sil, kilit, aynala…) başlığın hemen altında sabit
   durur; sonra o tür için temel alanlar (PROPS_BASIC: ölçü, tip, renk …) ve ölçüm satırları; geri kalan her şey sırası
   bozulmadan "⚙ Diğer ayarlar" açılır bölümüne gider. Bölümün açık / kapalı hâli türe göre hatırlanır
   (localStorage['fp_props_adv']). Hiçbir alan kaldırılmaz, davranış değişmez: yalnızca yer değiştirir. */
const PROPS_BASIC = {
  wall: ['len', 'dist', 'clear', 'ang', 't', 'h', 'wt', 'color'],
  op: ['type', 'w', 'h', 'sill'],
  furn: ['label', 'w', 'd', 'h', 'rot', 'color', 'colStyle', 'smat', 'prof', 'pmat', 'ry', 'roofType', 'pitch', 'stairType', 'stepN', 'rampType', 'lon', 'lm'],
  room: ['name', 'floor', 'color'],
  slab: ['floor', 'st', 't', 'topT', 'ribH', 'ribW', 'ribS', 'ribS2', 'ribAng', 'off'],
  text: ['text', 'size', 'color', 'rot'],
};
/* "Diğer ayarlar" bölümündeki alanları sırasını bozmadan alt başlıklarla gruplar: yalnız ilk geçişte
   değişen grup başına bir <h4 class="psub"> eklenir, tek grup varsa başlık konmaz. */
const PROPS_ADV_TITLES = {
  pos: ['Konum', 'Position'],
  look: ['Görünüm', 'Look'],
  struct: ['Yapı', 'Structure'],
  light: ['Işık', 'Light'],
  move: ['Hareket & düzenler', 'Movement & layouts'],
  slope: ['Eğim', 'Slope'],
  lib: ['Kütüphane', 'Library'],
};
const PROPS_ADV_GROUPS = {
  elev: 'pos', x: 'pos', y: 'pos', rot: 'pos', rx: 'pos', ry: 'pos', rw: 'pos', rd: 'pos',
  mount: 'pos', oneSidedResize: 'pos', bulge: 'pos', deg: 'pos', pivot: 'pos', off: 'pos', bub: 'pos',
  tiltx: 'pos', tilty: 'pos', upright: 'pos', wallstraight: 'pos', rot90: 'pos', swapwd: 'pos',
  bgsel: 'pos', bgreset: 'pos', calib: 'pos', layer: 'pos',
  color: 'look', mat: 'look', glass: 'look', frameCol: 'look', gs: 'look', floor: 'look',
  paint: 'look', c1: 'look', c2: 'look', f1: 'look', f2: 'look', wfaces: 'look',
  walltex: 'look', wtx: 'look', txa1: 'look', txa2: 'look', wallfaceswap: 'look', wallfacereset: 'look',
  texadd: 'look', txa: 'look', txedge: 'look', txreset: 'look', opcolreset: 'look', slabcolreset: 'look', zonecolreset: 'look',
  rmat: 'look', belMat: 'look', belCol: 'look', belcolreset: 'look', fs: 'look', rs: 'look', colStyle: 'look', smat: 'look', prof: 'look', pmat: 'look', pt: 'struct', fsp: 'struct', psp: 'struct', roofframe: 'struct', roofframeclr: 'struct',
  w: 'look', dash: 'look', fill: 'look', fillCol: 'look', op: 'look',
  wt: 'struct', t: 'struct', len: 'struct', h: 'struct', wallhfloor: 'struct', walldetach: 'struct',
  mul: 'struct', mulN: 'struct', tr: 'struct', trN: 'struct', trY: 'struct',
  stairType: 'struct', stepN: 'struct', railing: 'struct', stairwmode: 'struct',
  stairalign: 'struct', stairfit: 'struct', stairup: 'struct', stairvoid: 'struct',
  roofType: 'struct', pitch: 'struct', ridge: 'struct', ridgeDir: 'struct', hip: 'struct', over: 'struct', th: 'struct',
  rooffit: 'struct', roofhipauto: 'struct',
  rampType: 'struct', rampfit: 'struct', compl: 'struct', preset: 'struct', vfac: 'struct',
  slabT: 'struct', st: 'struct', topT: 'struct', ribH: 'struct', ribW: 'struct', ribS: 'struct', ribS2: 'struct', ribAng: 'struct', dep: 'struct', curb: 'struct', setback: 'struct', sb: 'struct', zt: 'struct',
  open: 'struct', type: 'struct', sill: 'struct', opflip: 'struct', opside: 'struct', closed: 'struct', r: 'struct',
  lon: 'light', lm: 'light', lk: 'light', lcol: 'light', beam: 'light',
  lmset: 'light', lightcolreset: 'light', roomlights: 'light',
  acc: 'move', accFill: 'move', bel: 'move', belRoof: 'move', belFloor: 'move', belhome: 'move',
  wallposGo: 'move', wallposSetCur: 'move', wallposDel: 'move', wallposAdd: 'move', wallposClear: 'move', wallposInit: 'move', wallposNext: 'move',
  group: 'move', ungroup: 'move', grpJoin: 'move', grpEdit: 'move', grpUnlink: 'move', gid: 'move', grpelev: 'move', grpelev0: 'move',
  varInit: 'move', varGo: 'move', varSave: 'move', varNew: 'move', varNext: 'move', varDel: 'move',
  slope: 'slope', hp: 'slope', z: 'slope', hpadd: 'slope', hpcorners: 'slope', hpflat: 'slope', hpdel: 'slope',
  parts: 'lib', savepreset: 'lib', storepub: 'lib', saveshape: 'lib',
};
/* Proje paneli: her <h4> bölümü (katmanlar, çizgi kalınlıkları, kat, döşeme, zemin, odalar…) katlanır bir bölüm olur,
   başlıktaki baştaki simge atılır; açık / kapalı hâli bölüm başına hatırlanır (localStorage['fp_props_sec']). Hiçbir alan
   kaldırılmaz; tıklama / değişiklik işleyicileri panele bağlı olduğu için alanlar aynen çalışır. */
function propsSecState() { try { return JSON.parse(localStorage.getItem('fp_props_sec') || '{}') || {}; } catch (e) { return {}; } }
const PSEC_G = {
  disp: () => L('Görünüm', 'Display'),
  floor: () => L('Kat', 'Floor') + ' – ' + F().name,
  mat: () => L('Dokular & 3B zemin', 'Textures & 3D ground'),
  qty: () => L('Odalar & liste', 'Rooms & schedule'),
};
function propsSections(el) {
  const st = propsSecState();
  let cur = null;
  for (const n of [...el.children]) {
    if (n.tagName === 'H4') {
      const g = n.dataset.g;
      if (g && cur && cur.dataset.g === g) { n.className = 'psub'; n.textContent = n.textContent.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s[–-]\s.*$/, '').trim(); cur.append(n); continue; }
      const txt = g && PSEC_G[g] ? PSEC_G[g]() : n.textContent.replace(/^[^\p{L}\p{N}]+/u, '').trim(), key = g || n.dataset.sk || txt.split(/\s[–-]\s/)[0].trim();
      let sub = null; // grubun ilk alt başlığı da bölümün içinde kalır
      if (g) { sub = document.createElement('h4'); sub.className = 'psub'; sub.textContent = n.textContent.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s[–-]\s.*$/, '').trim(); }
      cur = document.createElement('details'); cur.className = 'psec'; cur.dataset.sk = key; if (n.id) cur.id = n.id; if (g) cur.dataset.g = g; cur.open = !!st[key];
      const sm = document.createElement('summary'); sm.textContent = txt; cur.append(sm); if (sub) cur.append(sub);
      n.replaceWith(cur);
      const d = cur; d.addEventListener('toggle', () => { const s = propsSecState(); if (d.open) s[key] = 1; else delete s[key]; try { localStorage.setItem('fp_props_sec', JSON.stringify(s)); } catch (e) { } });
      continue;
    }
    if (cur && n.tagName !== 'H3') cur.append(n);
  }
}
/* Ölçü satırı: G × D × Y gibi birlikte düşünülen sayı alanları tek satırda, kısa etiket üstte, birim alanın içinde.
   Yalnız panelin üst düzeyindeki (temel) alanlara uygulanır; input düğümleri taşınır, işleyiciler aynen çalışır. */
const PROPS_GRID = { wall: [['len', 't', 'h']], op: [['w', 'h', 'sill']], furn: [['w', 'd', 'h']], slab: [['t', 'off'], ['topT', 'ribH'], ['ribW', 'ribS']], text: [['size', 'rot']] };
function propsGrid(el, k) {
  for (const grp of PROPS_GRID[k] || []) {
    const rows = grp.map(p => [...el.children].find(n => n.matches('label.f') && n.querySelector(`input[data-p="${p}"]:not([type=checkbox]):not([type=color])`))).filter(Boolean);
    if (rows.length < 2) continue;
    const g = document.createElement('div'); g.className = 'fgrid'; g.style.setProperty('--n', rows.length);
    rows[0].before(g);
    for (const r of rows) {
      const full = r.querySelector('span').textContent.trim(), m = full.match(/\(([^)]+)\)\s*$/);
      const c = document.createElement('label'); c.className = 'fg'; c.title = full;
      const t = document.createElement('span'); t.className = 'fgl'; t.textContent = full.replace(/\s*\([^)]*\)\s*$/, '').replace(/^[^\p{L}\p{N}]+/u, '');
      const w = document.createElement('span'); w.className = 'fgi'; w.append(r.querySelector('input'));
      if (m && m[1] !== 'ft-in') { const u = document.createElement('i'); u.textContent = m[1]; w.append(u); w.classList.add('u'); } // fit-inç değeri birimini zaten taşır
      c.append(t, w); g.append(c); r.remove();
    }
  }
}
function propsAdvState() { try { return JSON.parse(localStorage.getItem('fp_props_adv') || '{}') || {}; } catch (e) { return {}; } }
function propsTidy(el, k) {
  const pin = el.querySelector('.acts-pin'), h3 = el.querySelector(':scope > h3');
  if (pin && h3) h3.after(pin);
  const bar = pin && pin.querySelector(':scope > .pbar');
  if (bar && h3) { const t = document.createElement('span'); t.className = 'ptitle'; t.append(...h3.childNodes); h3.append(t, bar); }
  if (pin && !pin.querySelector(':scope > :not(.pbar)')) pin.remove(); // yalnız araç çubuğu vardı: boş çizgi kalmasın
  const basic = PROPS_BASIC[k]; if (!basic) return;
  const isBasic = n => {
    if (n === h3 || n === pin || n.tagName === 'H3') return true;
    if (n.classList && (n.classList.contains('stat') || n.classList.contains('swatches') || n.classList.contains('lockline') || n.classList.contains('pbasic'))) return true;
    const f = n.matches && n.matches('label.f') ? n.querySelector('[data-p]') : null;
    return !!(f && basic.includes(f.dataset.p));
  };
  const rest = [...el.children].filter(n => !isBasic(n));
  if (rest.length < 2) return; // tek bir ek satır için katlamaya değmez
  const st = propsAdvState(), d = document.createElement('details');
  d.className = 'props-adv'; d.dataset.advk = k; d.open = !!st[k];
  const sm = document.createElement('summary');
  sm.textContent = L('Diğer ayarlar', 'More settings');
  d.append(sm, ...rest);
  el.append(d);
  d.addEventListener('toggle', () => { const s = propsAdvState(); if (d.open) s[k] = 1; else delete s[k]; try { localStorage.setItem('fp_props_adv', JSON.stringify(s)); } catch (e) { } });
  propsAdvGroups(d);
}
/* "Diğer ayarlar": alanlar parçalara bölünür (anahtarlı bir alan + ardından gelen anahtarsız not / satırlar; bir <h4> sonraki
   parçaya başlık olarak yapışır), parçalar grup sırasına göre dizilir (grup içinde ilk sıra korunur) ve her gruba bir alt
   başlık konur. Kendi <h4> başlığıyla başlayan parçaya ikinci başlık eklenmez. Tek grup varsa hiçbir şey değişmez. */
function propsAdvGroups(d) {
  const keyOf = c => {
    const pEl = c.matches('[data-p]') ? c : c.querySelector('[data-p]'), aEl = c.matches('[data-act]') ? c : c.querySelector('[data-act]');
    const dc = c.tagName === 'DETAILS' ? [...c.classList].find(cl => PROPS_ADV_GROUPS[cl]) : null;
    const dp = pEl && PROPS_ADV_GROUPS[pEl.dataset.p] ? pEl.dataset.p : null, da = aEl && PROPS_ADV_GROUPS[aEl.dataset.act] ? aEl.dataset.act : null;
    return dc || dp || da;
  };
  const chunks = []; let pre = [], cur = null;
  for (const c of [...d.children]) {
    if (c.tagName === 'SUMMARY') continue;
    if (c.tagName === 'H4') { pre.push(c); continue; }
    const k = keyOf(c), g = k ? PROPS_ADV_GROUPS[k] : null;
    if (pre.length) { cur = { g, els: [...pre, c], open: !g }; chunks.push(cur); pre = []; continue; } // başlıklı parça: grubu ilk anahtarlı alandan
    if (g) { if (cur && cur.open) { cur.g = g; cur.open = false; cur.els.push(c); } else { cur = { g, els: [c] }; chunks.push(cur); } }
    else if (!cur) { cur = { g: null, els: [c], open: true }; chunks.push(cur); }
    else cur.els.push(c);
  }
  if (pre.length) chunks.push({ g: null, els: pre });
  const order = Object.keys(PROPS_ADV_TITLES);
  for (const c of chunks) if (!c.g) c.g = 'other';
  const groups = [...new Set(chunks.map(c => c.g))];
  if (groups.filter(g => g !== 'other').length < 2) return; // tek grup: başlık gereksiz
  groups.sort((a, b) => (a === 'other' ? 99 : order.indexOf(a)) - (b === 'other' ? 99 : order.indexOf(b)));
  for (const g of groups) {
    const cs = chunks.filter(c => c.g === g), t = PROPS_ADV_TITLES[g];
    if (t && cs[0].els[0].tagName !== 'H4') { const h = document.createElement('h4'); h.className = 'psub'; h.textContent = L(t[0], t[1]); d.append(h); }
    for (const c of cs) d.append(...c.els);
  }
}
// cam döşeme (#57): şeffaf / buzlu seçimi yalnızca zemin 'glass' iken görünür
// duvar alçalınca kapı / pencere duvarın üstünden taşmasın (#59): önce yükseklik, gerekirse denizlik düşer
function fitOpsToWall(f, w, top = 5) {
  let n = 0;
  for (const o of f.ops || []) {
    if (o.wall !== w.id) continue;
    const wh = wallTopOn(w) ? wallTopMin(w, o.d - o.w / 2, o.d + o.w / 2) : w.h; // eğimli üst (#96): açıklığın üstündeki en alçak nokta
    if ((+o.sill || 0) + o.h <= wh - (o.type === 'window' ? top : 0)) continue;
    const room = wh - (o.type === 'window' ? top : 0);
    o.h = Math.max(20, room - (+o.sill || 0));
    if ((+o.sill || 0) + o.h > room) o.sill = Math.max(0, room - o.h);
    n++;
  }
  return n;
}
// Doku yönü ve başlangıç çizgisi (#249): oda / döşeme / arsa bölgesi; yalnızca desenli bir kaplama varken
function texDirHtml(k, o, fin) {
  const fk = finishKind(fin); if (!fk || fk === 'glass') return '';
  const tx = txOf(o) || { a: 0, x: 0, y: 0 }, on = !!txOf(o);
  return `<details class="wfaces" ${on ? 'open' : ''}><summary>🧭 ${L('Doku yönü ve başlangıç çizgisi', 'Texture direction & start line')}</summary>`
    + fld(L('Açı (°)', 'Angle (°)'), k, 'txa', tx.a, { min: 0, max: 360, step: 5 })
    + fld(L('Başlangıç X (cm)', 'Start X (cm)'), k, 'txx', tx.x, { step: 1 }) + fld(L('Başlangıç Y (cm)', 'Start Y (cm)'), k, 'txy', tx.y, { step: 1 })
    + `<div class="row"><button class="btn sm" data-act="txa" data-v="0">0°</button><button class="btn sm" data-act="txa" data-v="45">45°</button><button class="btn sm" data-act="txa" data-v="90">90°</button><button class="btn sm primary" data-act="txedge" title="${L('Bir kenara tıkla: desen o kenara paralel olur ve oradan başlar', 'Click an edge: the pattern runs parallel to it and starts from it')}">📐 ${L('Kenara hizala', 'Align to edge')}</button>${on ? `<button class="btn sm" data-act="txreset">↺ ${L('Sıfırla', 'Reset')}</button>` : ''}</div></details>`;
}
// duvar yüzü doku yönü (#249): açı + başlangıç (x: a ucundan boyunca, y: tabandan yukarı); yalnızca kaplaması olan yüzde
function wallTexDirHtml(w, i, fin) {
  const fk = finishKind(fin); if (!fk) return '';
  const t = wallTx(w, i) || { a: 0, x: 0, y: 0 }, on = !!wallTx(w, i), s = String(i);
  return `<details class="wfaces" ${on ? 'open' : ''}><summary>🧭 ${L('Doku yönü ve başlangıç çizgisi', 'Texture direction & start line')}</summary>`
    + fld(L('Açı (°)', 'Angle (°)'), 'wall', 'txa' + s, t.a, { min: 0, max: 360, step: 5 })
    + fld(L('Başlangıç: a ucundan (cm)', 'Start: from end A (cm)'), 'wall', 'txx' + s, t.x, { step: 1 }) + fld(L('Başlangıç: tabandan (cm)', 'Start: from the base (cm)'), 'wall', 'txy' + s, t.y, { step: 1 })
    + `<div class="row"><button class="btn sm" data-act="wtx" data-face="${s}" data-v="a0">0°</button><button class="btn sm" data-act="wtx" data-face="${s}" data-v="a45">45°</button><button class="btn sm" data-act="wtx" data-face="${s}" data-v="a90">90°</button></div>`
    + `<div class="row"><button class="btn sm" data-act="wtx" data-face="${s}" data-v="endA" title="${L('Derz / plaka a ucundan başlar', 'Joints start at end A')}">⇤ ${L('A ucundan', 'From end A')}</button><button class="btn sm" data-act="wtx" data-face="${s}" data-v="endB" title="${L('Derz / plaka b ucundan başlar', 'Joints start at end B')}">${L('B ucundan', 'From end B')} ⇥</button><button class="btn sm" data-act="wtx" data-face="${s}" data-v="floor" title="${L('Sıra tabandan başlar', 'Courses start at the wall base')}">⤒ ${L('Tabandan', 'From the floor')}</button>${on ? `<button class="btn sm" data-act="wtx" data-face="${s}" data-v="reset">↺ ${L('Sıfırla', 'Reset')}</button>` : ''}</div></details>`;
}
function glassFld(k, o) {
  if (k !== 'floor' && o.floor !== 'glass') return '';
  return fld(L('Cam', 'Glass'), k, 'glass', o.glass === 'frosted' ? 'frosted' : 'clear', { sel: biOpts(GLASS_KINDS) });
}
// Katmanlı yapı paneli (#236): duvar / döşeme / oda zemini / çatı için sıralı katman listesi (ön ayar, ekle, sil, sırala; kalınlık, renk, kaplama)
function compKindOf(kind, o) { return kind === 'furn' ? (o.k === 'roof' ? 'roof' : null) : kind; }
function compPanelHtml(kind, o) {
  const ck = compKindOf(kind, o); if (!ck) return '';
  const on = hasComp(o), last = on ? o.comp.length - 1 : -1;
  const pk = ck === 'room' ? 'slab' : ck;
  const presets = Object.fromEntries([['', L('Ön ayar seç…', 'Pick a preset…')], ...Object.entries(COMP_PRESETS).filter(([, p]) => p.kind === pk).map(([id, p]) => [id, L(p.tr, p.en)])]);
  const finOpts = ck === 'wall' ? wallFinOpts() : floorOpts();
  let h = `<details class="compl" ${on ? 'open' : ''}><summary>🧱 ${L('Katmanlı yapı', 'Layered build-up')}${on ? ` · ${compTotalT(o.comp)} cm` : ''}</summary>`;
  h += fld(L('Ön ayar', 'Preset'), 'comp', 'preset', '', { sel: presets });
  if (on) {
    const side = ck === 'wall' ? [L('Yüz 1', 'Face 1'), L('Yüz 2', 'Face 2')] : ck === 'roof' ? [L('Dış', 'Outer'), L('İç', 'Inner')] : [L('Üst', 'Top'), L('Alt', 'Bottom')];
    o.comp.forEach((l, i) => {
      const fin = (i === 0 || i === last) ? `<select data-k="comp" data-p="fin" data-i="${i}" title="${L('Kaplama / doku (3B)', 'Finish / texture (3D)')}" style="max-width:84px">${'<option value="">—</option>' + Object.entries(finOpts).filter(([a]) => COMP_FIN_RE.test(a)).map(([a, b]) => `<option value="${a}" ${l.fin === a ? 'selected' : ''}>${b}</option>`).join('')}</select>` : '';
      h += `<div class="row comp-row" style="gap:3px;align-items:center;flex-wrap:wrap"><span class="muted" style="min-width:12px">${i + 1}</span>`
        + `<input type="color" data-k="comp" data-p="col" data-i="${i}" value="${compLayerCol(l)}" title="${L('Renk', 'Colour')}" style="width:26px;padding:0">`
        + `<select data-k="comp" data-p="role" data-i="${i}" style="max-width:112px">${Object.entries(COMP_ROLES).map(([a, r]) => `<option value="${a}" ${l.role === a ? 'selected' : ''}>${L(r.tr, r.en)}</option>`).join('')}</select>`
        + `<input type="number" data-k="comp" data-p="t" data-i="${i}" value="${l.t}" min="0.5" max="100" step="0.5" title="${L('Kalınlık (cm)', 'Thickness (cm)')}" style="width:54px">`
        + fin
        + `<button class="btn sm" data-act="compup" data-i="${i}" title="${L('Yukarı', 'Up')}" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn sm" data-act="compdn" data-i="${i}" title="${L('Aşağı', 'Down')}" ${i === last ? 'disabled' : ''}>↓</button><button class="btn sm" data-act="compdel" data-i="${i}" title="${L('Katmanı sil', 'Delete layer')}" style="color:var(--danger)">✕</button></div>`;
    });
    h += `<p class="muted" style="margin:0 0 6px">${side[0]} → ${side[1]} · ${L('toplam kalınlık katmanların toplamıdır', 'the total thickness is the sum of the layers')}</p>`;
  }
  h += `<div class="row"><button class="btn sm" data-act="compadd">＋ ${on ? L('Katman ekle', 'Add layer') : L('Katmanlara böl', 'Split into layers')}</button>${on ? `<button class="btn sm" data-act="compoff" style="color:var(--danger)" title="${L('Katmanları kaldırır, toplam kalınlık kalır', 'Removes the layers; the total thickness stays')}">✕ ${L('Tek blok yap', 'Make solid')}</button>` : ''}</div>`;
  return h + '</details>';
}
// Giydirme cephe paneli (#239): her yüz için aç / kapa, malzeme + panel ölçüsü; yalıtım, hava boşluğu, profil ve ankraj otomatik türer, "Ayrıntılar" altında elle değişir
function vfPanelHtml(o, n) {
  const on = vfOn(o), fl = Object.fromEntries([...Object.entries(VF_MATS).map(([k, m]) => [k, L(m.tr, m.en)]), ...(P.textures || []).map(t => ['tex:' + t.id, '🖼 ' + esc(t.name)])]);
  let h = `<details class="vfac" ${on ? 'open' : ''}><summary>🏢 ${L('Giydirme cephe kaplaması', 'Ventilated facade cladding')}</summary>`;
  for (const i of [1, 2]) {
    const c = vfCfg(o, i), nm = n === 1 ? wallFaceName(o, i) : L(`Yüz ${i}`, `Face ${i}`);
    h += `<label class="f"><span>${esc(nm)}</span><input type="checkbox" data-k="vf" data-p="on" data-i="${i}" ${c ? 'checked' : ''}></label>`;
    if (!c) continue;
    const a = key => c.auto[key] ? ` · ${L('otomatik', 'auto')}` : '', num = (key, lbl) => fld(lbl + a(key), 'vf', key, c[key], { min: VF_RANGE[key][0], max: VF_RANGE[key][1], step: key === 'pt' || key === 'gap' ? 0.1 : 1 }).replace('data-k="vf"', `data-k="vf" data-i="${i}"`);
    h += fld(L('Malzeme', 'Material'), 'vf', 'mat', c.mat, { sel: fl }).replace('data-k="vf"', `data-k="vf" data-i="${i}"`)
      + num('pw', L('Panel genişliği (cm)', 'Panel width (cm)')) + num('ph', L('Panel yüksekliği (cm)', 'Panel height (cm)')) + num('gap', L('Derz (cm)', 'Joint gap (cm)'))
      + fld(L('Renk', 'Colour'), 'vf', 'col', c.col, { type: 'color' }).replace('data-k="vf"', `data-k="vf" data-i="${i}"`)
      + `<details class="vfadv"><summary>⚙ ${L('Ayrıntılar: yalıtım, profil, ankraj', 'Details: insulation, profiles, anchors')}</summary>`
      + num('pt', L('Panel kalınlığı (cm)', 'Panel thickness (cm)')) + num('ins', L('Isı yalıtımı (cm)', 'Insulation (cm)')) + num('prof', L('Profil derinliği (cm)', 'Profile depth (cm)'))
      + num('air', L('Hava boşluğu (cm)', 'Air cavity (cm)')) + num('sp', L('T profil aralığı (cm)', 'T-profile spacing (cm)')) + num('anc', L('Ankraj boyu (cm)', 'Anchor length (cm)'))
      + `<p class="muted" style="margin:0 0 6px">${L(`Toplam ${c.total} cm dışa taşar. Yazdığın değer korunur; ↺ ile yeniden otomatik olur.`, `Sticks out ${c.total} cm in total. A value you type is kept; ↺ makes it automatic again.`)}</p>`
      + `<div class="row"><button class="btn sm" data-act="vfauto" data-i="${i}">↺ ${L('Otomatik hesapla', 'Back to auto')}</button></div></details>`;
  }
  return h + '</details>';
}
// duvar yüzleri paneli: iki yüz ayrı boya + kaplama (duvar kağıdı, fayans); hiçbiri ayarlı değilse kapalı başlar
function wallFacesHtml(o, n, os) {
  const on = os.some(x => wallFaced(x.o));
  let h = `<details class="wfaces" ${on ? 'open' : ''}><summary>🧻 ${L('Yüzleri ayrı boya / kapla', 'Paint / cover each face')}</summary>`;
  for (const i of [1, 2]) {
    const fc = wallFace(o, i), nm = n === 1 ? wallFaceName(o, i) : L(`Yüz ${i}`, `Face ${i}`);
    h += `<h4 style="margin:8px 0 4px">${esc(nm)}</h4>`
      + fld(L('Boya', 'Paint'), 'wall', 'c' + i, fc.col || '#f5f1e8', { type: 'color' })
      + fld(L('Kaplama', 'Finish'), 'wall', 'f' + i, o['f' + i] || 'none', { sel: wallFinOpts() })
      + `<div class="row"><button class="btn sm" data-act="walltex" data-face="${i}" title="${L('Duvar kağıdı, fayans… deseni oluşturur ya da görsel yükler ve bu yüze uygular', 'Creates a wallpaper / tile pattern or uploads an image and applies it to this face')}">${L('🎨 Doku oluştur / yükle…', '🎨 Create / upload texture…')}</button></div>`
      + (n === 1 ? wallTexDirHtml(o, i, fc.fin) : '');
  }
  h += `<div class="row"><button class="btn sm" data-act="wallfaceswap" title="${L('İki yüzün boya ve kaplamasını değiştirir', 'Swaps the paint and finish of the two faces')}">⇄ ${L('Yüzleri değiştir', 'Swap faces')}</button>`
    + (on ? `<button class="btn sm" data-act="wallfacereset" title="${L('Yüz boyaları ve kaplamaları silinir; duvar boyası iki yüze uygulanır', 'Clears face paints and finishes; the wall paint covers both faces')}">↺ ${L('İki yüz aynı', 'Same on both faces')}</button>` : '') + '</div>';
  return h + '</details>';
}
// eğim paneli (oda / serbest döşeme): yükseklik noktaları listesi, ekle / köşelere / düzle, en dik eğim
function slopePanelHtml(o) {
  const hp = o.hp || [], on = hp.length > 0, adding = ui.hpAdd === o.id;
  let h = `<details class="slope" ${on || adding ? 'open' : ''}><summary>⛰ ${L('Eğim (yükseklik noktaları)', 'Slope (height points)')}</summary>`
    + `<p class="muted" style="margin:4px 0 6px">${L('Yüzeye nokta ekle ve kotunu yaz: yüzey noktalar arasında düz eğimle bağlanır. Köşeye / kenara konan nokta kenarı da eğer; noktası olmayan köşeler ±0’da kalır.', 'Add points to the surface and type their height: the surface slopes evenly between them. A point on a corner / edge tilts that edge too; corners without a point stay at ±0.')}</p>`;
  hp.forEach((q, i) => {
    const corner = o.pts.findIndex(p => Math.hypot(p.x - q.x, p.y - q.y) < 1);
    const nm = corner >= 0 ? L(`Köşe ${corner + 1}`, `Corner ${corner + 1}`) : L(`Nokta ${i + 1}`, `Point ${i + 1}`);
    h += `<div class="row" style="align-items:center;gap:6px"><label class="f" style="flex:1"><span>${nm} (cm)</span><input type="number" step="1" min="${-SURF_Z_MAX}" max="${SURF_Z_MAX}" data-k="hp" data-p="z" data-i="${i}" value="${+q.z || 0}"></label><button class="btn sm" data-act="hpdel" data-i="${i}" title="${L('Noktayı sil', 'Delete point')}">🗑</button></div>`;
  });
  h += `<div class="row"><button class="btn sm${adding ? ' primary' : ''}" data-act="hpadd" title="${L('Sonra yüzeye tıkla (Esc = bitir)', 'Then click on the surface (Esc = done)')}">${adding ? L('✓ Bitti', '✓ Done') : L('＋ Nokta ekle', '＋ Add point')}</button>`
    + `<button class="btn sm" data-act="hpcorners" title="${L('Her köşeye bir nokta koyar (kot 0): yüzeyi tümden eğmek için', 'Puts a point on every corner (height 0): to tilt the whole surface')}">⛶ ${L('Köşelere nokta', 'Points on corners')}</button>`
    + (on ? `<button class="btn sm" data-act="hpflat" title="${L('Tüm noktaları siler, yüzey düzleşir', 'Removes every point, the surface goes flat')}">↧ ${L('Düzle', 'Flatten')}</button>` : '') + '</div>';
  if (adding) h += `<p class="muted" style="margin:4px 0 6px">👆 ${L('Yüzeye tıkla: köşeler, kenar ortaları ve ızgara yakalanır.', 'Click on the surface: corners, edge midpoints and the grid snap.')}</p>`;
  if (surfSloped(o)) { const m = surfMaxSlope(o); h += `<div class="stat"><span>${L('En dik eğim', 'Steepest slope')}</span><b>%${Math.round(m * 10) / 10}</b></div>`; }
  return h + '</details>';
}
/* ---------- ✅ Plan kontrolü ----------
   Uzman olmayanlar için kendiliğinden çalışan denetim: önü / kanadı kapalı kapı, girişi olmayan oda, 60 cm'den dar geçiş, dar kapı
   (kurallar ve ölçüler js/plan-check.js, saf işlev). Sonuç proje panelinde listelenir, satıra tıklamak yeri gösterir ve nesneleri seçer.
   Kayıt noktası başına bir kez hesaplanır (hist[hi]); çok büyük planda (PLAN_CHK_AUTO nesneden fazla) düğmeyle çalışır. */
const PLAN_CHK_AUTO = 6000, planChk = { key: null, P: null, res: [] };
function planCheckAll(force = false) {
  const key = hist[hi]; if (planChk.P === P && planChk.key === key) return planChk.res;
  if (!force && P.floors.reduce((s, f) => s + f.furn.length + f.walls.length, 0) > PLAN_CHK_AUTO) return null;
  planChk.P = P; planChk.key = key;
  return (planChk.res = P.floors.flatMap((f, i) => planCheckFloor(visFloor(f)).map(q => ({ ...q, i }))));
}
function planIssueText(q) {
  const nm = q.name || L('Oda', 'Room'), f = P.floors[q.i], by = (q.ids || []).slice(1).map(id => { const o = f.furn.find(x => x.id === id); return o && (o.label || o.name); }).filter(Boolean);
  if (q.code === 'doorBlocked') return [L('Kapının önü kapalı', 'A door is blocked'), by.length ? L('Engel: ', 'In the way: ') + [...new Set(by)].slice(0, 3).join(', ') : L('Kapının önünü boşaltın', 'Clear the space in front of it')];
  if (q.code === 'noDoor') return [L(`“${nm}” odasına giriş yok`, `No way into “${nm}”`), L('Bir kapı ya da açıklık ekleyin', 'Add a door or an opening')];
  if (q.code === 'narrow') return [L(`“${nm}” içinde dar geçiş`, `Tight passage in “${nm}”`), L('Buraya 60 cm’den dar bir aralıktan geçiliyor', 'You reach this spot through a gap under 60 cm')];
  return [L('Dar kapı', 'Narrow door') + ': ' + fmtLen(q.v), L('Rahat geçiş için en az 70 cm önerilir', 'At least 70 cm is advised')];
}
function planCheckHtml() {
  if (!P.floors.some(f => f.rooms.length || f.ops.length)) return '';
  const all = planCheckAll(), h = `<h4 data-sk="chk" id="chkH">✅ ${L('Plan kontrolü', 'Plan check')}${all && all.length ? ` (${all.length})` : ''}</h4>`;
  if (!all) return h + `<div class="row"><button class="btn sm" data-act="chkrun">${L('Planı denetle', 'Check the plan')}</button></div>`;
  if (!all.length) return h + `<p class="muted" style="margin:0 0 6px">✓ ${L('Kapılar, girişler ve geçişler uygun görünüyor.', 'Doors, entrances and passages look fine.')}</p>`;
  return h + all.slice(0, 30).map((q, k) => { const [a, b] = planIssueText(q); return `<button type="button" class="chk-row" data-act="chkgo" data-i="${k}">${q.sev === 'info' ? 'ℹ️' : '⚠️'} <span>${esc(a)}<small>${esc(b + (P.floors.length > 1 ? ' · ' + P.floors[q.i].name : ''))}</small></span></button>`; }).join('')
    + (all.length > 30 ? `<p class="muted" style="margin:0 0 6px">${L(`… ve ${all.length - 30} uyarı daha`, `… and ${all.length - 30} more`)}</p>` : '');
}
// 🧭 bölümünü göster: seçim kalkar, panel (dar ekranda çekmece) açılır, başlık görünür yere kayar
function openPropsAt(id) {
  sel = []; if (tool !== 'select') setTool('select'); refresh();
  if (!$('#props').getClientRects().length || $('#props').getBoundingClientRect().left >= innerWidth) toggleDrawer('props', true); // dar ekranda çekmece
  const h = document.getElementById(id); if (h) { h.open = true; h.scrollIntoView({ block: 'start' }); }
}
const openSitePanel = () => openPropsAt('siteH');
function projectPanel() {
  const f = F(); let h = `<h3>⚙️ ${L('Proje', 'Project')}</h3>`;
  h += `<label class="f"><span>${L('Grup', 'Group')}</span><input type="text" data-k="proj" data-p="group" list="grpList" maxlength="${GROUP_MAX}" value="${esc(projGroup(P))}" placeholder="${L('ör. Ahsen’in projeleri', 'e.g. Ahsen’s projects')}"></label><datalist id="grpList">${knownGroups().map(g => `<option value="${esc(g)}">`).join('')}</datalist>`;
  h += fld(L('Duvar kalınlığı (cm)', 'Wall thickness (cm)'), 'proj', 'wallT', P.wallT, { min: 3, max: 60 }) + fld(L('Duvar yüksekliği (cm)', 'Wall height (cm)'), 'proj', 'wallH', P.wallH, { min: FLOOR_H_MIN, max: FLOOR_H_MAX });
  h += `<div class="row"><button class="btn sm" data-act="wallhall" title="${L('Tüm katlardaki mevcut duvarları bu yüksekliğe getirir; kat bazlı yükseklikler sıfırlanır', 'Sets every existing wall on every floor to this height; per-floor heights are cleared')}">⬆ ${L('Mevcut tüm duvarlara uygula', 'Apply to all existing walls')}</button></div>`;
  h += `<div class="row"><button class="btn sm" data-act="autodims" title="${L('Her odanın enini ve boyunu, binanın dış yüzlerine de kapı / pencere, duvar ve toplam zincirlerini ekler; yeniden basınca yalnız otomatik ölçüler yenilenir', 'Adds the width and depth of each room, and opening, wall and overall chains outside the building; pressing it again only replaces the automatic dimensions')}">📐 ${L('Otomatik ölçülendir', 'Auto-dimension')}</button></div>`;
  h += planCheckHtml() + notesPanelHtml();
  h += layersPanelHtml();
  h += hiddenPanelHtml(false);
  h += lwPanelHtml();
  h += `<h4 data-g="disp">${L('Planda göster', 'Show on the plan')}</h4>` + [['bg', L('Arka plan görseli', 'Background image')], ['rooms', L('Odalar', 'Rooms')], ['walls', L('Duvarlar & açıklıklar', 'Walls & openings')], ['furn', L('Mobilya', 'Furniture')], ['furnLabel', L('　↳ Mobilya yazıları', '　↳ Furniture labels')], ['furnIcon', L('　↳ Mobilya simgeleri (emoji)', '　↳ Furniture icons (emoji)')], ['lightArea', L('　↳ Işık alanları', '　↳ Light areas')], ['dims', L('Ölçüler', 'Dimensions')], ['sketch', L('Çizimler (kalem & 2B çizim)', 'Sketches & 2D drafting')], ['notes', L('Yorumlar', 'Comments')], ...(P.site ? [['north', L('Kuzey oku', 'North arrow')]] : []), ['site', L('Arsa & dış zeminler', 'Site parcel & outdoor zones')], ...(groundP(P).tp.length ? [['terrain', L('Arazi: eş yükselti eğrileri & kotlar', 'Terrain: contours & spot heights')]] : [])].map(([k, l]) => `<label class="f"><span>${l}</span><input type="checkbox" data-k="layer" data-p="${k}" ${layersVis[k] ? 'checked' : ''}></label>`).join('');
  if (P.floors.length > 1) {
    // Kat izdüşümü (issue #26): aç/kapa, referans kat, opaklık
    const opts = [['prev', L('Bir alt kat', 'Floor below')], ...P.floors.filter(x => x !== f).map(x => [x.id, x.name])];
    h += `<label class="f"><span>${L('Kat izdüşümü', 'Floor underlay')}</span><input type="checkbox" data-k="layer" data-p="underlay" ${layersVis.underlay ? 'checked' : ''}></label>`;
    if (layersVis.underlay) {
      h += `<label class="f"><span>${L('Referans kat', 'Reference floor')}</span><select data-k="ul" data-p="floor">${opts.map(([v, n]) => `<option value="${esc(v)}" ${underlay.floor === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
      h += `<label class="f"><span>${L('İzdüşüm opaklığı', 'Underlay opacity')} %</span><input type="range" min="10" max="50" step="1" data-k="ul" data-p="op" value="${Math.round(underlay.op * 100)}"></label>`;
      if (!underlayFloor()) h += `<p class="muted" style="margin:0 0 6px">${L('Zemin katın altında kat yok — başka bir referans kat seç.', 'There is no floor below the ground floor — pick another reference floor.')}</p>`;
    }
  }
  h += `<h4 data-g="disp">${L('Arka plan görseli', 'Background image')}</h4>`;
  if (P.bg) h += bgFields(false);
  else h += `<p class="muted" style="margin:0 0 6px">${L('Kroki / mevcut plan görselini altlık olarak ekleyip üzerinden çizebilirsin.', 'Import a blueprint or floor plan image as an underlay to trace over.')}</p><div class="row"><button class="btn sm" data-act="bgadd">${L('🖼 Görsel ekle', '🖼 Add image')}</button></div>`;
  h += `<h4>${L('Kesit & görünüş', 'Sections & elevations')}</h4><div class="row"><button class="btn sm" data-act="archview">${L('📐 Görünüşler ve kesitler', '📐 Elevations & sections')}</button></div><p class="muted" style="margin:0 0 6px">${L('Dört cephe görünüşü kat kotlarıyla; kesit eklemek için 🔪 Kesit aracı (L).', 'Four facade elevations with floor levels; add a section with the 🔪 Section tool (L).')}</p>`;
  h += `<h4 data-g="floor">🏷 ${L('Kat adı', 'Floor name')}</h4>` + fld(L('Ad', 'Name'), 'floor', 'name', f.name, { type: 'text' });
  h += floorLevelHtml(f);
  h += `<h4 data-g="floor">${L('Kat yüksekliği', 'Floor height')} – ${esc(f.name)}</h4>` + fld(L('Duvar yüksekliği (cm)', 'Wall height (cm)'), 'floor', 'wallH', floorH(f), { min: FLOOR_H_MIN, max: FLOOR_H_MAX })
    + `<div class="row"><button class="btn sm" data-act="wallhfloor">⬆ ${L('Bu kattaki duvarlara uygula', 'Apply to walls on this floor')}</button>${f.wallH ? `<button class="btn sm" data-act="floorhreset" title="${L('Proje varsayılanına dön', 'Back to the project default')}">↺ ${P.wallH} cm</button>` : ''}</div>`
    + `<p class="muted" style="margin:0 0 6px">${L('Yeni duvarlar bu yüksekliği alır; 3B’de üst katlar bu yüksekliğe göre dizilir.', 'New walls get this height; in 3D the floors above stack on it.')}</p>`;
  h += `<h4 data-g="floor">${L('Kat döşemesi', 'Floor slab')} – ${esc(f.name)}</h4>`;
  h += `<label class="f"><span>${L('Döşemeyi göster', 'Show floor slab')}</span><input type="checkbox" data-k="floor" data-p="slabOn" ${f.noSlab ? '' : 'checked'}></label>`;
  if (f.noSlab) h += `<p class="muted" style="margin:0 0 6px">${L('Bu katın otomatik döşemesi 3B’de ve kesitlerde çizilmez; serbest döşemeler ve oda zeminleri kalır.', 'This floor’s automatic slab is not drawn in 3D or in sections; free slabs and room floors stay.')}</p>`;
  else h += fld(L('Malzeme', 'Material'), 'floor', 'slabFloor', f.slabFloor || 'none', { sel: floorOpts() }) + (f.slabFloor === 'glass' ? glassFld('floor', f) : '')
    + fld(L('Döşeme rengi', 'Slab colour'), 'floor', 'slabColor', f.slabColor || '#cbd5e1', { type: 'color' });
  if (f.slabColor && !f.noSlab) h += `<div class="row"><button class="btn sm" data-act="slabreset">${L('↺ Varsayılan renk', '↺ Default colour')}</button></div>`;
  if (!f.noSlab) h += `<p class="muted" style="margin:0 0 6px">${L('3B görünümde odası olmayan alanlar (balkon, antre, teras) da bu malzemeyle kaplanır.', 'In 3D, areas without a room (balcony, hallway, terrace) are finished with this material too.')}</p>`;
  h += texturesPanelHtml();
  h += groundPanelHtml();
  h += sitePanelHtml();
  const rooms = f.rooms; let tot = 0;
  h += `<h4 data-g="qty">${L('Odalar', 'Rooms')} – ${esc(f.name)}</h4>`;
  if (!rooms.length) h += `<p class="muted" style="margin:0">${L('Henüz oda yok. “Oda algıla” aracı ile kapalı alanlara tıkla.', 'No rooms yet. Click inside enclosed areas with the “Auto Room” tool.')}</p>`;
  rooms.forEach(r => { const a = polyArea(r.pts); tot += a; h += `<div class="stat" style="cursor:pointer" data-sel="${r.id}"><span>${esc(r.name)}</span><b>${fmtArea(a)}</b></div>`; });
  if (rooms.length) h += `<div class="stat"><span><b>${L('Toplam', 'Total')}</b></span><b>${fmtArea(tot)}</b></div>`;
  const wl = f.walls.reduce((s, w) => s + wLen(w), 0);
  h += `<h4 data-g="qty">${L('Özet', 'Summary')}</h4><div class="stat"><span>${L('Duvar sayısı / uzunluk', 'Walls / total length')}</span><b>${f.walls.length} / ${fmtLen(wl)}</b></div><div class="stat"><span>${L('Kapı', 'Doors')}</span><b>${f.ops.filter(o => o.type !== 'window').length}</b></div><div class="stat"><span>${L('Pencere', 'Windows')}</span><b>${f.ops.filter(o => o.type === 'window').length}</b></div>`;
  const cnt = {}; f.furn.forEach(x => { const nm = BYID[x.type] ? itemName(BYID[x.type]) : x.name; cnt[nm] = (cnt[nm] || 0) + 1; });
  if (Object.keys(cnt).length) h += `<h4 data-g="qty">${L('Mobilya listesi', 'Furniture list')}</h4>` + Object.entries(cnt).map(([k, v]) => `<div class="stat"><span>${esc(k)}</span><b>× ${v}</b></div>`).join('');
  return h;
}
// ışık ayarları (#120): aç / kapa, parlaklık (lümen + Loş / Normal / Parlak), renk sıcaklığı ya da özel renk, spot açısı
function lightPanelHtml(o, n) {
  const q = lightP(o), d = LIGHT_DEFS[o.type], tones = Object.fromEntries(Object.entries(LIGHT_TONES).map(([k, v]) => [k, L(...v) + ' · ' + k + ' K']));
  if (!tones[q.k]) tones[q.k] = q.k + ' K';
  let h = `<h4>💡 ${L('Işık', 'Light')}</h4><label class="f"><span>${L('Açık', 'On')}</span><input type="checkbox" data-k="furn" data-p="lon" ${q.on ? 'checked' : ''}></label>`
    + fld(L('Parlaklık (lm)', 'Brightness (lm)'), 'furn', 'lm', q.lm, { min: LIGHT_LM_MIN, max: LIGHT_LM_MAX, step: 50 })
    + `<div class="row">${Object.entries(LIGHT_LEVELS).map(([k, v]) => `<button class="btn sm${Math.round(d.lm * v[0]) === q.lm ? ' primary' : ''}" data-act="lmset" data-lv="${k}" title="${Math.round(d.lm * v[0])} lm">${L(v[1], v[2])}</button>`).join('')}</div>`
    + fld(L('Işık rengi', 'Light colour'), 'furn', 'lk', String(q.k), { sel: tones })
    + fld(L('Özel renk', 'Custom colour'), 'furn', 'lcol', q.col, { type: 'color' })
    + (q.custom ? `<div class="row"><button class="btn sm" data-act="lightcolreset">${L('↺ Renk sıcaklığına dön', '↺ Back to colour temperature')}</button></div>` : '');
  if (q.kind === 'spot') h += fld(L('Işık açısı (°)', 'Beam angle (°)'), 'furn', 'beam', q.beam, { min: LIGHT_BEAM_MIN, max: LIGHT_BEAM_MAX, step: 5 });
  if (ui.view3d && !lightsActive3D() && q.on) h += `<p class="muted">${L('Gündüz 3B’de ışıklar varsayılan kapalıdır (💡 ile açabilirsiniz).', 'Lights are off by default in daytime 3D (toggle 💡 to turn them on).')}</p>`;
  return h;
}
// ışıklı parçası olan eşya: aç / kapa + özet; parça ayarları (tür, lümen, renk) mobilya stüdyosunda
function partLightPanelHtml(o) {
  const ls = partLightSpots(o), lm = ls.reduce((a, e) => a + e.q.lm, 0), kinds = [...new Set(ls.map(e => L(...PB_LIGHTS[e.q.strip ? 'strip' : e.q.kind])))].join(', ');
  let h = `<h4>💡 ${L('Işık', 'Light')}</h4><label class="f"><span>${L('Açık', 'On')}</span><input type="checkbox" data-k="furn" data-p="lon" ${o.lon !== 0 ? 'checked' : ''}></label>`
    + `<div class="stat"><span>${esc(kinds)}</span><b>${ls.length} · ${lm} lm</b></div>`
    + `<p class="muted">${L('Işık türü, parlaklık ve rengi 🧩 Mobilya stüdyosunda parça parça ayarlanır.', 'Light type, brightness and colour are set per part in the 🧩 furniture studio.')}</p>`;
  if (ui.view3d && !lightsActive3D() && o.lon !== 0) h += `<p class="muted">${L('Gündüz 3B’de ışıklar varsayılan kapalıdır (💡 ile açabilirsiniz).', 'Lights are off by default in daytime 3D (toggle 💡 to turn them on).')}</p>`;
  return h;
}
// odadaki aydınlatma elemanları (#120): merkezi oda çokgeninin içinde olanlar
// kattaki tüm ışıklar: biri bile açıksa hepsi kapanır, yoksa hepsi açılır (tek geri alma adımı)
function toggleFloorLights() {
  const ls = F().furn.filter(isLit); if (!ls.length) return toast(L('Bu katta ışık yok', 'No lights on this floor'));
  const on = !ls.some(litOn); for (const o of ls) { if (on) delete o.lon; else o.lon = 0; }
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  toast(on ? L('💡 Işıklar açık', '💡 Lights on') : L('Işıklar kapalı', 'Lights off'));
}
function roomLights(r, f = F()) { return f.furn.filter(o => isLit(o) && pointInPoly({ x: o.x, y: o.y }, r.pts)); }
function affects3D(k, p) {
  // yalnızca 3B sahneyi gerçekten etkileyen özellikler yeniden insin
  if (k === 'wall' || k === 'op') return true;
  if (k === 'furn') return p !== 'label';
  if (k === 'room') return p === 'color' || p === 'floor' || p === 'glass' || p === 'slabT' || p.startsWith('tx');
  if (k === 'floor' || k === 'slab' || k === 'void' || k === 'zone') return p !== 'name';
  if (k === 'sketch') return p === 'w' || p === 'color';
  return false; // dim/text/bg/layer 3B'yi etkilemez
}
function applyProp(t, final) {
  if (t && t.dataset && t.dataset.k !== 'layer' && t.dataset.k !== 'ul' && t.dataset.k !== 'ui' && typeof collabReadOnly === 'function' && collabReadOnly()) {
    collabViewerToast();
    if (final) renderProps();
    return;
  }
  if (final && typeof collabSoftLockWarn === 'function' && sel.length) collabSoftLockWarn(sel);
  const render = final ? window.render : scheduleRender; // canlı giriş: karede bir çizim
  const k = t.dataset.k, p = t.dataset.p; let v = t.type === 'checkbox' ? t.checked : t.value;
  if (k === 'pair' && !final) return;
  if (t.type === 'number' || t.type === 'range') { v = parseFloat(v); if (isNaN(v)) { if (final && k === 'pair') { toast(L('Geçersiz değer', 'Invalid value')); renderProps(); } return; } }
  if (t.dataset.len) { v = parseLen(v, 'ft'); if (v == null || !Number.isFinite(v)) { if (final && k === 'pair') { toast(L('Geçersiz değer', 'Invalid value')); renderProps(); } return; } v = Math.round(v * 100) / 100; } // #194: fit-inç → cm
  if (k === 'pair') {
    const ws = selObjs().filter(x => x.kind === 'wall');
    if (ws.length !== 2) return;
    const w1 = ws[0].o, w2 = ws[1].o, f = ws[0].floor || F();
    if (f !== (ws[1].floor || F())) { toast(L('İki duvar aynı katta olmalı', 'Both walls must be on the same floor')); renderProps(); return; }
    if (isLocked(w1) || isLocked(w2)) { lockToast((isLocked(w1) ? 1 : 0) + (isLocked(w2) ? 1 : 0)); renderProps(); return; }
    const olds = p === 'ang' ? [] : [w2.a, w2.b], g0 = wallPairGeom(w1, w2);
    if (g0 && wallPairLinkLocked(f, w1, w2, p === 'ang' ? [w2[g0.fk]] : olds)) { toast(L('Bağlı kilitli bir duvar var: köşe açılmasın diye değiştirilmedi', 'A locked wall is connected: left unchanged so the corner stays closed')); renderProps(); return; }
    const ok = p === 'ang' ? applyWallPairAngle(w1, w2, v, f) : applyWallPairDistance(w1, w2, v, p === 'clear', f);
    if (!ok) {
      toast(p === 'ang' ? L('Geçersiz açı: 0–180° (ortak köşesi olmayan duvarlarda 0–90°)', 'Invalid angle: 0–180° (0–90° for walls without a shared corner)') : L('Geçersiz mesafe: 0 veya büyük olmalı', 'Invalid distance: must be 0 or greater'));
      renderProps();
      return;
    }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    return;
  }
  if (k === 'grplink') { if (final && v) linkGroupTo(v); return; }
  if (k === 'comp') { // katmanlı yapı (#236)
    const x = selObjs().find(q => hasComp(q.o) || q.kind === 'wall' || q.kind === 'slab' || q.kind === 'room' || (q.kind === 'furn' && q.o.k === 'roof')); if (!x) return;
    const o = x.o, ck = compKindOf(x.kind, o), i = +t.dataset.i;
    if (p === 'preset') { if (!final || !v) return; const pr = compPreset(v); if (!pr) return; o.comp = pr; cleanComp(o, ck); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
    const l = hasComp(o) ? o.comp[i] : null; if (!l) return;
    if (p === 't') { const n = +v; if (!(n > 0)) return; l.t = Math.round(clamp(n, 0.5, 100) * 10) / 10; syncCompThickness(o, ck); }
    else if (p === 'role') { if (COMP_ROLES[v]) { l.role = v; delete l.col; } }
    else if (p === 'col') { if (/^#[0-9a-f]{6}$/i.test(v)) l.col = v.toLowerCase(); }
    else if (p === 'fin') { if (v && COMP_FIN_RE.test(v)) l.fin = v; else delete l.fin; }
    render(); if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return;
  }
  if (k === 'vf') { // giydirme cephe (#239)
    const w = selObjs().find(q => q.kind === 'wall' && isSolidWall(q.o))?.o; if (!w) return;
    const i = +t.dataset.i === 2 ? 2 : 1;
    if (p === 'on') { if (!final) return; w.vf = w.vf || {}; if (v) w.vf[i] = { mat: ui.vfMat || 'ceramic' }; else delete w.vf[i]; }
    else {
      const r = w.vf && w.vf[i]; if (!r) return;
      if (p === 'mat') { if (!vfMatOk(v)) return; for (const key of ['pw', 'ph', 'pt', 'gap', 'ins', 'prof', 'air', 'sp', 'anc', 'col']) delete r[key]; r.mat = v; ui.vfMat = v; } // yeni malzeme: önceki malzemenin ölçüleri taşınmaz
      else if (p === 'col') r.col = v;
      else if (VF_RANGE[p]) { const n = +v; if (!Number.isFinite(n)) return; r[p] = n; if (p === 'anc') delete r.air; }
    }
    if (final || p === 'on') cleanVf(w);
    render(); if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return;
  }
  if (k === 'lyr') {
    const l = layerById(t.dataset.lid); if (!l) return;
    if (p === 'active') { if (t.checked) P.activeLayer = l.id; }
    else if (p === 'z') { const z = Math.round(clamp(+v || 0, -LAYER_Z_MAX, LAYER_Z_MAX)); if (z) l.z = z; else delete l.z; } // katman yükseltisi: 3B'yi yeniden kur
    else l[p] = v;
    if (final) { commit(); syncLayerUI(); if (p === 'z' && ui.view3d && T3) schedBuild3D(); } return;
  }
  if (k === 'sellayer') {
    if (!final || !v || !layerById(v)) return;
    for (const { o } of selObjs()) o.layer = v;
    sel = sel.filter(pickable); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (k === 'ui' && p === 'oneSidedResize') { ui.oneSidedResize = !!v; return; }
  if (k === 'layer') { layersVis[p] = v; render(); if (p === 'underlay') renderProps(); return; }
  if (k === 'ul') { if (p === 'op') underlay.op = clamp(v / 100, 0.1, 0.5); else { underlay.floor = v; renderProps(); } render(); return; }
  if (k === 'hp') { // eğim noktasının kotu (cm)
    const o = selObjs()[0]?.o, q = o && o.hp && o.hp[+t.dataset.i]; if (!q) return;
    q.z = Math.round(clamp(+v || 0, -SURF_Z_MAX, SURF_Z_MAX) * 10) / 10;
    render(); if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return;
  }
  if (k === 'site') { // konum ve kuzey (#205)
    const s = Object.assign({}, P.site);
    if (p === 'city') { const c = SITE_CITIES[v]; if (!c) { renderProps(); return; } s.lat = c[2]; s.lon = c[3]; s.tz = c[4]; delete s.dst; }
    else if (p === 'north' || p === 'dst') s[p] = v;
    P.site = s; cleanSite(P);
    if (!final) { northHud(); return; }
    layersVis.north = true; commit(); siteChanged(); renderProps(); return;
  }
  if (k === 'ground') { // 3B zemin (#147)
    const g = P.ground = Object.assign({}, P.ground);
    if (p === 'kind') g.kind = v; else if (p === 'color') g.color = v; else if (p === 'scale') g.scale = +v; else if (p === 'plinth') { const o0 = groundP(P).plinth; g.plinth = +v; const o1 = groundP({ ground: g }).plinth; if (o1 !== o0 && Array.isArray(g.tp)) g.tp = g.tp.map(q => Object.assign({}, q, { z: Math.round((q.z - (o1 - o0)) * 10) / 10 })); } else if (p === 'ci') g.ci = +v; else if (p === 'snap') g.snap = !!v; else if (p === 'clip') g.clip = !!v;
    cleanGround(P); if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return;
  }
  if (k === 'zsb') { // arsanın kenar çekme mesafesi (#150)
    const o = selObjs()[0]?.o; if (!o || o.zt !== 'parcel' || !Number.isFinite(v)) return;
    const n = o.pts.length; if (!Array.isArray(o.sb) || o.sb.length !== n) o.sb = o.pts.map(() => +o.setback || 0);
    o.sb[+t.dataset.i] = Math.max(0, Math.min(ZONE_SB_MAX, Math.round(v))); render(); if (final) { cleanZone(o); commit(); renderProps(); } return;
  }
  if (k === 'tp') { // arazi noktasının kotu (#149)
    const q = P.ground && P.ground.tp && P.ground.tp[+t.dataset.i]; if (!q || !Number.isFinite(v)) return;
    q.z = Math.round(clamp(v, -GROUND_TZ_MAX, GROUND_TZ_MAX) * 10) / 10; ui.tpSel = +t.dataset.i;
    render(); if (ui.view3d && T3) schedBuild3D(); if (final) { cleanGround(P); commit(); renderProps(); } return;
  }
  if (k === 'lw') { // çizgi kalınlığı (proje)
    const n = +v; P.lw = P.lw || {}; if (LW_STEPS.includes(n) && n !== 1) P.lw[p] = n; else delete P.lw[p]; cleanLw(P);
    render(); if (final) commit(); return;
  }
  if (k === 'tex') {
    const tm = texMeta(t.dataset.tid); if (!tm) return;
    if (p === 'name') { if (String(v).trim()) tm.name = String(v).trim().slice(0, 60); } else tm[p] = clamp(v, 1, 5000);
    render(); if (p !== 'name' && ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return;
  }
  if (k === 'furn' && p === 'elev') v = clamp(+v || 0, -FURN_ELEV_MAX, FURN_ELEV_MAX); // yerden yükseklik (#61)
  if (k === 'wall' && p === 'elev') v = clamp(Math.round(+v || 0), -WALL_ELEV_MAX, WALL_ELEV_MAX); // duvar taban kotu
  if (k === 'wall' && p === 'h') for (const x of selObjs()) if (x.kind === 'wall') delete x.o.top; // yükseklik yazmak eğimli üstü düzler (#96)
  if (k === 'room' && p === 'slabT') v = clamp(v, 0, 200); // 0 = ince yüzey (eski görünüm) (#63)
  if (k === 'floor' && p === 'wallH') { const n = +v; if (!(n > 0)) return; const hv = clamp(n, FLOOR_H_MIN, FLOOR_H_MAX); if (hv === P.wallH) delete F().wallH; else F().wallH = hv; if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return; }
  if (k === 'void' && p === 'dep') { // çukur derinliği: 0 = açık boşluk (alan silinir)
    const d = clamp(Math.round(+v || 0), 0, VOID_DEP_MAX); for (const { kind, o } of selObjs()) if (kind === 'void') { if (d) o.dep = d; else delete o.dep; }
    if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return;
  }
  if (k === 'void' && p === 'gc') { // toprağı deleme derinliği (#243): 0 = kapalı
    const d = clamp(Math.round(+v || 0), 0, VOID_DEP_MAX); for (const { kind, o } of selObjs()) if (kind === 'void') { if (d) o.gc = d; else delete o.gc; }
    if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return;
  }
  if (k === 'floor' && (p === 'lvlB' || p === 'lvlT')) { // kat kotu (m): taban = kat kotu, tavan = taban + duvar yüksekliği
    const n = parseFloat(String(v).replace(',', '.')); if (!Number.isFinite(n)) return; const f = F(), cm = Math.round(n * 100);
    if (p === 'lvlB') f.lvl = clamp(cm, -FLOOR_LVL_MAX, FLOOR_LVL_MAX);
    else { const hv = clamp(cm - floorElev(fi), FLOOR_H_MIN, FLOOR_H_MAX); if (hv === P.wallH) delete f.wallH; else f.wallH = hv; }
    if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); refresh(); } return;
  }
  if (k === 'floor' && p === 'name') { const n = String(v).trim().slice(0, 60); if (!n) { if (final) renderProps(); return; } F().name = n; renderFloors(); if (ui.view3d && T3) sync3DFloors(); if (final) { commit(); renderProps(); } return; } // kat adı
  if (k === 'floor' && p === 'slabOn') { if (v) delete F().noSlab; else F().noSlab = true; if (ui.view3d && T3) schedBuild3D(); commit(); renderProps(); return; } // kat döşemesi aç / kapat
  if (k === 'floor') { F()[p] = v; if (ui.view3d && T3) schedBuild3D(); if (final) { commit(); renderProps(); } return; }
  if (k === 'proj' && p === 'group') { if (final) setProjGroup(v); return; } // yazarken değil, bitince (Enter / alandan çıkış)
  if (k === 'proj') { P[p] = v; if (p === 'wallH' && ui.view3d && T3) schedBuild3D(); if (final) { commit(); } return; }
  if (k === 'bg' && P.bg) { P.bg[p] = v; if (p === 'lock' && v) sel = sel.filter(x => x !== 'bg'); render(); if (final) { commit(); if (p === 'lock') renderProps(); } return; }
  if (k === 'grp' && p === 'elev') {
    if (!final) return;
    const n = parseFloat(String(v).replace(',', '.'));
    if (!Number.isFinite(n)) { renderProps(); return; }
    if (applyGroupElev(selObjs(), n)) { render(); if (ui.view3d && T3) schedBuild3D(); commit(); renderProps(); }
    return;
  }
  if (k === 'wallpos') {
    const w = selObjs().find(x => x.kind === 'wall')?.o, idx = +p;
    if (w && Array.isArray(w.angles) && idx >= 0 && idx < w.angles.length) {
      const norm = Math.round(((v % 360) + 360) % 360 * 10) / 10;
      w.angles[idx] = norm; w.posIdx = idx; setWallDeg(w, norm, false);
      render(); if (final) { commit(); renderProps(); }
    }
    return;
  }
  const os = selObjs().filter(x => x.kind === k); if (!os.length) return;
  for (const { o } of os) {
    if (((k === 'wall' || k === 'slab') && p === 't') || (k === 'room' && p === 'slabT') || (k === 'furn' && p === 'th')) { if (hasComp(o) && +v > 0) { o[p] = v; scaleCompThickness(o, +v, k === 'furn' ? 'roof' : k); continue; } } // katmanlı: kalınlık oranla dağılır (#236)
    if (k === 'wall' && p === 'bulge') { setBulge(o, v); accFitOps(F(), o); continue; } // #202
    if (k === 'wall' && p === 'len') {
      if (final) applyWallLength(o, v, wallFree(o), ui.connWalls, os.find(x => x.o === o)?.floor || F()); // yazarken her tuşta değil: ara değerler kapıları sıkıştırmasın
    } else if (k === 'wall' && p === 'deg') {
      setWallDeg(o, v, true);
    } else if (k === 'wall' && p === 'pivot') {
      if (o.pivot !== v) {
        o.pivot = v === 'b' ? 'b' : 'a';
        if (Array.isArray(o.angles) && o.angles.length) {
          const curIdx = clamp(o.posIdx ?? 0, 0, o.angles.length - 1);
          const diff = wallDeg(o) - o.angles[curIdx];
          o.angles = o.angles.map(a => Math.round((((a + diff) % 360) + 360) % 360 * 10) / 10);
        }
      }
    } else if (POLY_KINDS.has(k) && (p === 'rx' || p === 'ry' || p === 'rw' || p === 'rd')) {
      const rb = bboxOf(k, o); if (!rb) continue;
      // sürüklemeyle aynı davranış: X/Y kaydırınca odanın içeriği de kayar
      const inner = k === 'room' && (p === 'rx' || p === 'ry') ? { fn: furnInRoom(o), tx: F().texts.filter(q => pointInPoly(q, o.pts)) } : null;
      if (p === 'rx') { const dx = v - rb.x0; o.pts = o.pts.map(q => ({ x: Math.round(q.x + dx), y: q.y })); xfHp(o, o, q => ({ x: q.x + dx, y: q.y })); if (inner) { inner.fn.forEach(q => q.x += dx); inner.tx.forEach(q => q.x += dx); } }
      else if (p === 'ry') { const dy = v - rb.y0; o.pts = o.pts.map(q => ({ x: q.x, y: Math.round(q.y + dy) })); xfHp(o, o, q => ({ x: q.x, y: q.y + dy })); if (inner) { inner.fn.forEach(q => q.y += dy); inner.tx.forEach(q => q.y += dy); } }
      else if (p === 'rw') { const w0 = rb.x1 - rb.x0 || 1, sc = Math.max(20, v) / w0; o.pts = o.pts.map(q => ({ x: Math.round(rb.x0 + (q.x - rb.x0) * sc), y: q.y })); xfHp(o, o, q => ({ x: rb.x0 + (q.x - rb.x0) * sc, y: q.y })); }
      else if (p === 'rd') { const h0 = rb.y1 - rb.y0 || 1, sc = Math.max(20, v) / h0; o.pts = o.pts.map(q => ({ x: q.x, y: Math.round(rb.y0 + (q.y - rb.y0) * sc) })); xfHp(o, o, q => ({ x: q.x, y: rb.y0 + (q.y - rb.y0) * sc })); }
    } else if (k === 'slab' && p === 't') { o.t = clamp(v, 5, 100); }
    else if (k === 'slab' && p === 'off') { o.off = clamp(v, -SLAB_OFF_MAX, SLAB_OFF_MAX); }
    else if (k === 'slab' && ['st', 'topT', 'ribH', 'ribW', 'ribS', 'ribS2', 'ribAng'].includes(p)) { o[p] = v; cleanSlabStruct(o); }
    else if (k === 'wall' && p === 'mul') { if (!final) continue; const m = clamp(Math.round(v), 20, 1000); delete o.mulN; if (m === MUL_DEF) delete o.mul; else o.mul = m; }
    else if (k === 'wall' && p === 'mulN') { if (!final) continue; o.mulN = clamp(Math.round(v), 0, 200); }
    else if (k === 'wall' && p === 'trY') { if (!final) continue; const ys = parseTrY(v, isImp()); if (ys == null) { toast(L('Kotları virgül ya da noktalı virgülle yazın: 90, 230', 'Type the heights separated by commas or semicolons: 90, 230')); continue; } delete o.tr; delete o.trN; const c = cleanTrY(ys); if (c) o.trY = c; else delete o.trY; }
    else if (k === 'wall' && p === 'tr') { if (!final) continue; delete o.trN; delete o.trY; const m = Math.round(v); if (m <= 0) delete o.tr; else o.tr = clamp(m, 20, 1000); }
    else if (k === 'wall' && p === 'trN') { if (!final) continue; delete o.tr; delete o.trY; const n = clamp(Math.round(v), 0, 100); if (n === 0) delete o.trN; else o.trN = n; }
    else if (k === 'wall' && p === 'wt') { const was = o.wt; setWallType(o, v); if (v === 'fence' && was !== 'fence' && ui.fenceFs) setFenceStyle(o, ui.fenceFs); } // yeni çit son seçilen stili alır
    else if (k === 'wall' && p === 'acc') { if (final) setAccWall(F(), o, !!v); }
    else if (k === 'wall' && p === 'accFill') { if (o.acc) { if (v === 'fan') o.acc.fill = 'fan'; else delete o.acc.fill; } }
    else if (k === 'wall' && p === 'bel') { if (final) setBelWall(F(), o, !!v); }
    else if (k === 'wall' && p === 'belRoof') { if (final && o.bel) { if (v) delete o.bel.roof; else o.bel.roof = 0; } }
    else if (k === 'wall' && p === 'belFloor') { if (final && o.bel) { if (v) delete o.bel.floor; else o.bel.floor = 0; } }
    else if (k === 'wall' && p === 'belMat') { if (final && o.bel) { if (BEL_MATS[v] && v !== 'rubber') o.bel.mat = v; else delete o.bel.mat; } }
    else if (k === 'wall' && p === 'belCol') { if (o.bel && /^#[0-9a-f]{6}$/i.test(v)) o.bel.col = v.toLowerCase(); }
    else if (k === 'furn' && p === 'color' && o.mdl) { o.color = v; o.tint = v; } // içe aktarılan 3B model kendi renkleriyle gelir; renk seçilince tümü boyanır
    else if (k === 'wall' && (p === 'c1' || p === 'c2')) { o[p] = v; }
    else if (k === 'wall' && (p === 'f1' || p === 'f2')) { if (!v || v === 'none') delete o[p]; else o[p] = v; }
    else if (k === 'wall' && p === 'color') { o.color = v; delete o.c1; delete o.c2; } // duvar boyası iki yüzü birden boyar
    else if (k === 'axis' && p === 'bub') { if (v === 'both' || !AXIS_BUBS.includes(v)) delete o.bub; else o.bub = v; }
    else if (k === 'wall' && p === 'fs') { setFenceStyle(o, v); ui.fenceFs = fenceStyle(o); }
    else if (k === 'wall' && p === 'rs') { if (v === 'bars' || !RAIL_STYLES[v]) delete o.rs; else o.rs = v; ui.railRs = v; }
    else if (k === 'furn' && isParamRoof(o) && (p === 'ridge' || p === 'hip')) { o[p] = clamp((+v || 0) / 100, p === 'hip' ? 0.05 : -0.45, p === 'hip' ? 1 : 0.45); }
    else if (k === 'furn' && isParamRoof(o) && p === 'rmat') { const was = ROOF_MAT_COL[roofP(o).mat]; o.rmat = v; if (ROOF_MAT_COL[v] && (!o.color || o.color === was)) o.color = ROOF_MAT_COL[v]; }
    else if (k === 'furn' && isParamRoof(o) && p === 'roofType') { if (ROOF_TYPES[v]) { const was = o.roofType; o.roofType = v; const m0 = roofP(o).mat; if (v === 'flat' && was !== 'flat') { o.over = 0; if (o.rmat === 'tile') o.rmat = 'concrete'; } else if (was === 'flat' && v !== 'flat') { if (!(o.over > 0)) o.over = 50; if (o.rmat === 'concrete') o.rmat = 'tile'; if (o.pitch == null) o.pitch = 30; } if (o.color === ROOF_MAT_COL[m0] && ROOF_MAT_COL[o.rmat]) o.color = ROOF_MAT_COL[o.rmat]; } }
    else if (k === 'furn' && p === 'pmat' && isProfFurn(o)) { const was = PROF_MAT_COL[profMatOf(o)]; o.pmat = v; if (PROF_MAT_COL[v] && (!o.color || o.color === was)) o.color = PROF_MAT_COL[v]; }
    else if (k === 'furn' && p === 'colStyle') { o.colStyle = v; cleanColStyle(o); }
    else if (k === 'furn' && p === 'smat' && isBeamFurn(o)) { const was = BEAM_MAT_COL[beamMatOf(o)]; o.smat = v; cleanBeam(o); if (BEAM_MAT_COL[v] && (!o.color || o.color === was)) o.color = BEAM_MAT_COL[v]; }
    else if (k === 'furn' && p === 'h') { o.h = Math.max(1, v); if (o.mount === 'ceil') o.elev = ceilElev(o, curFloorH()); }
    else if (k === 'furn' && p === 'mount') { if (v) { o.mount = 'ceil'; o.elev = ceilElev(o, curFloorH()); } else delete o.mount; }
    else if (k === 'furn' && p === 'elev') { o.elev = v; delete o.mount; } // elle yükseklik: tavana sabitlik biter
    else if (k === 'furn' && p === 'lon') { if (v) delete o.lon; else o.lon = 0; }
    else if (k === 'furn' && p === 'lk') { o.lk = +v; delete o.lcol; cleanLight(o); }
    else if (k === 'furn' && (p === 'lm' || p === 'beam' || p === 'lcol')) { o[p] = v; cleanLight(o); }
    else if (k === 'wall' && /^tx[axy][12]$/.test(p)) { const key = 'tx' + p[3]; o[key] = { a: 0, x: 0, y: 0, ...(o[key] || {}), [p[2]]: v }; if (final) cleanTx(o, key); } // duvar yüzü doku yönü (#249)
    else if (p === 'txa' || p === 'txx' || p === 'txy') { o.tx = { a: 0, x: 0, y: 0, ...(o.tx || {}), [p.slice(2)]: v }; if (final) cleanTx(o); } // doku yönü (#249)
    else if (k === 'furn' && (p === 'rx' || p === 'ry')) { const a = Math.round(((v % 360) + 360) % 360 * 100) / 100; if (a && a !== 360 && !NO_TILT_K.has(o.k)) o[p] = a; else delete o[p]; }
    else if (k === 'draft' && p === 'r') { if (o.shape === 'circle') { const c = o.pts[0], q = o.pts[1], m = dist(c, q) || 1, r = Math.max(1, v); o.pts[1] = { x: c.x + (q.x - c.x) / m * r, y: c.y + (q.y - c.y) / m * r }; } }
    else if (k === 'draft' && p === 'w') { o.w = clamp(v, 0.5, 60); }
    else if (k === 'op' && p === 'open') { o.open = v ? 90 : 0; }
    else if (k === 'op' && p === 'gs') { if (GATE_STYLES[v]) { o.gs = v; delete o.color; } else delete o.gs; } // kapı stili: renk stilin rengine döner
    else if (k === 'op' && p === 'type') {
      o[p] = v; if (v === 'window' && o.sill === 0) { o.sill = 90; o.h = 120; } if (v !== 'window' && o.sill > 0) { o.sill = 0; o.h = 210; }
      const hw = F().walls.find(x => x.id === o.wall); // çit / korkuluk: bahçe kapısı çitin boyunda; sürgülüye geçince boş çit olan yana kayar
      if (hw && isLowWall(hw) && v !== 'window') { o.sill = 0; o.h = Math.round(+hw.h || o.h); if (v === 'slide') o.flip = gateSlideFlip(wallLen(hw), o.d, o.w, F().ops.filter(x => x.wall === hw.id && x.id !== o.id)); }
    }
    else if (k === 'furn' && (p === 'w' || p === 'd')) { const v0 = Math.max(isProfFurn(o) ? 1 : 5, v), old = +o[p] || v0; o[p] = v0; if ((o.k === 'poly' || o.k === 'roof') && Array.isArray(o.pts) && old > 0) o.pts = o.pts.map(q => p === 'w' ? ({ x: Math.round(q.x * (v0 / old) * 10) / 10, y: q.y }) : ({ x: q.x, y: Math.round(q.y * (v0 / old) * 10) / 10 })); }
    else o[p] = v;
    if (k === 'furn') cleanProf(o); // profil / iskelet alanları (#238)
    if (k === 'furn' && isParamRoof(o)) cleanRoof(o); // sınırlar + yükseklik (#115)
  }
  render();
  if (ui.view3d && T3) {
    if (k === 'furn' && p === 'rot') os.forEach(x => moveFurn3D(x.o));
    else if (affects3D(k, p)) schedBuild3D();
  }
  if (final && k === 'op' && ['w', 'h', 'sill'].includes(p)) os.forEach(x => rememberOpSize(x.o));
  if (final && k === 'draft' && ['w', 'dash', 'color'].includes(p)) draftUi()[p] = v; // sonraki çizim aynı stille başlar
  if (k === 'zone') { for (const { o } of os) if (o.zt) cleanZone(o); if (p === 'zt') ui.zoneT = v; if (final && (p === 'zt' || p === 'color')) { commit(); return renderProps(); } } // arsa / dış zemin (#150): varsayılanlar düşer, son tür hatırlanır
  if (final) { commit(); if (['type', 'mat', 'floor', 'txa', 'txx', 'txy', 'len', 'deg', 'pivot', 'wt', 'acc', 'bel', 'belMat', 'belCol', 'mul', 'mulN', 'tr', 'trN', 'trY', 'stepN', 'stairType', 'railing', 'rampType', 'roofType', 'ridgeDir', 'pitch', 'th', 'hip', 'colStyle', 'smat', 'prof', 'pmat', 'mount', 'elev'].includes(p) || (k === 'furn' && (p === 'rx' || p === 'ry')) || (k === 'furn' && os.some(x => x.o.k === 'stairs' || x.o.k === 'ramp' || x.o.type === 'beam') && ['h', 'w', 'd'].includes(p)) || ((k === 'wall' || k === 'slab') && p === 'color') || (k === 'slab' && ['st', 'topT', 'ribH', 'ribW', 'ribS', 'ribS2', 'ribAng'].includes(p)) || (k === 'draft' && ['closed', 'fill', 'r'].includes(p))) renderProps(); }
}
$('#props').addEventListener('input', e => { if (e.target.dataset.p && e.target.type !== 'checkbox') applyProp(e.target, false); });
$('#props').addEventListener('change', e => { if (e.target.dataset.p) { applyProp(e.target, true); if (e.target.dataset.k === 'layer') renderProps(); } });
$('#props').addEventListener('click', e => onPropsClick(e));
function onPropsClick(e) {
  const s = e.target.closest('[data-sel]'); if (s) { sel = [s.dataset.sel]; refresh(); return; }
  const sk = e.target.closest('[data-selkind]');
  if (sk) { sel = selObjs().filter(x => x.kind === sk.dataset.selkind).map(x => x.o.id); refresh(); if (ui.view3d && typeof refreshSel3D === 'function') refreshSel3D(); return; }
  const pm = e.target.closest('[data-pmore]');
  if (pm) { const r = pm.getBoundingClientRect(); openCtxMenu({ clientX: r.right, clientY: r.bottom + 2 }, { panel: true, ids: sel.slice() }); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, os = selObjs(), f = F();
  if (a === 'grpelev' || a === 'grpelev0') {
    const target = a === 'grpelev0' ? 0 : grpBaseElev(os) + (+b.dataset.dz || 0);
    if (applyGroupElev(os, target)) { render(); if (ui.view3d && T3) schedBuild3D(); commit(); renderProps(); }
    return;
  }
  if (runObjAction(a, { os, f, data: b.dataset })) return;
  if (a === 'del') return deleteSel();
  if (a === 'savepreset') return savePresetSel();
  if (a === 'storepub') return storePublishSel();
  if (a === 'parts') { if (os.length === 1 && os[0].kind === 'furn') pbStart(os[0].o); return; }
  if (a === 'opcolreset') { os.forEach(x => { if (x.kind === 'op') { delete x.o.color; delete x.o.frameCol; } }); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a === 'txa' || a === 'txreset') { const x = os.length === 1 && os[0].o; if (!x) return; if (a === 'txreset') delete x.tx; else x.tx = { ...(x.tx || { x: 0, y: 0 }), a: +b.dataset.v }; cleanTx(x); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a === 'wtx') { // duvar yüzü doku yönü kısayolları (#249)
    const ws = os.filter(x => x.kind === 'wall'); if (ws.length !== 1) return;
    const w = ws[0].o, i = +b.dataset.face === 2 ? 2 : 1, key = 'tx' + i, v = b.dataset.v, t = { a: 0, x: 0, y: 0, ...(w[key] || {}) };
    if (v === 'reset') delete w[key]; else { if (v[0] === 'a') t.a = +v.slice(1); else if (v === 'endA') t.x = 0; else if (v === 'endB') t.x = Math.round(wLen(w)); else if (v === 'floor') t.y = 0; w[key] = t; cleanTx(w, key); }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'txedge') { const x = os.length === 1 && os[0].o; if (!x || !x.pts) return; ui.txPick = x.id; toast(L('Kaplamanın hizalanacağı kenara tıkla (Esc: vazgeç)', 'Click the edge to align the finish to (Esc: cancel)')); return; }
  if (a === 'vfauto') { // elle yazılan ölçüleri sil: panel, yalıtım, profil, ankraj yeniden türer (#239)
    const w = os.length === 1 && os[0].kind === 'wall' ? os[0].o : null, r = w && w.vf && w.vf[+b.dataset.i === 2 ? 2 : 1]; if (!r) return;
    for (const key of Object.keys(VF_RANGE)) delete r[key]; delete r.col; commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'compadd' || a === 'compoff' || a === 'compdel' || a === 'compup' || a === 'compdn') { // katmanlı yapı (#236)
    const x = os.length === 1 ? os[0] : null; if (!x) return; const o = x.o, ck = compKindOf(x.kind, o); if (!ck) return;
    const i = +b.dataset.i;
    if (a === 'compadd') {
      if (!hasComp(o)) { const t0 = ck === 'wall' ? o.t : ck === 'slab' ? o.t : ck === 'room' ? roomSlabT(o) : (isParamRoof(o) ? roofP(o).th : 20), half = Math.max(0.5, Math.round(t0 * 5) / 10); o.comp = [{ role: ck === 'wall' ? 'plaster' : ck === 'roof' ? 'finish' : 'finish', t: Math.min(half, 5) }, { role: ck === 'wall' ? 'brick' : 'concrete', t: Math.max(0.5, Math.round((t0 - Math.min(half, 5)) * 10) / 10) }]; }
      else if (o.comp.length < COMP_MAX) o.comp.push({ role: 'plaster', t: 2 });
    } else if (a === 'compoff') delete o.comp;
    else if (hasComp(o) && i >= 0 && i < o.comp.length) {
      if (a === 'compdel') { if (o.comp.length > 1) o.comp.splice(i, 1); else delete o.comp; }
      else { const j = a === 'compup' ? i - 1 : i + 1; if (j >= 0 && j < o.comp.length) [o.comp[i], o.comp[j]] = [o.comp[j], o.comp[i]]; }
    }
    if (hasComp(o)) syncCompThickness(o, ck);
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'texadd') { ui.txWall = 0; return openTexDialog(); }
  if (a === 'axgrid') return axisGridPrompt();
  if (a === 'autodims') return autoDimsRun(); // #200
  if (a.startsWith('note')) return noteAct(a, b.dataset.id);
  if (a === 'chkrun') { planCheckAll(true); renderProps(); return; }
  if (a === 'chkgo') { const q = (planCheckAll(true) || [])[+b.dataset.i]; if (q) planGoTo(q.i, q, (q.ids || []).map(id => String(id).split('~')[0])); return; }
  if (a === 'siteclear') { delete P.site; commit(); siteChanged(); refresh(); return; }
  if (a === 'wallstraight') { os.forEach(x => { if (x.kind === 'wall') { delete x.o.bulge; accFitOps(F(), x.o); } }); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; } // #202
  if (a === 'axcopy') { const axs = os.filter(x => x.kind === 'axis').map(x => x.o); if (!axs.length) return; if (P.floors.length < 2) return toast(L('Başka kat yok', 'There is no other floor')); axisCopyAll(axs); commit(); toast(L(`⧉ ${axs.length} aks ${P.floors.length - 1} kata kopyalandı`, `⧉ ${axs.length} axis/axes copied to ${P.floors.length - 1} floor(s)`)); return; }
  if (a === 'texdel') { const t = texMeta(b.dataset.tid); if (t) askConfirm(L(`“${t.name}” dokusu silinsin mi? Bu dokuyu kullanan yüzeyler düz renge döner.`, `Delete texture “${t.name}”? Surfaces using it go back to a solid colour.`), { ok: L('Sil', 'Delete'), danger: true }).then(ok => { if (ok === true) deleteTexture(t.id); }); return; }
  if (a === 'slabcolreset') { os.forEach(x => { if (x.kind === 'slab') x.o.color = null; }); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a === 'dup') return paste(true);
  if (a === 'lock') return toggleLockSel();
  if (a === 'hide') return hideSel();
  if (a === 'unhide') return unhideId(b.dataset.hid, true);
  if (a === 'unhideall') return unhideAll();
  if (a === 'copy') { copySel(); return renderProps(); }
  if (a === 'paste') return paste(false);
  if (a === 'pasteInPlace') return paste(false, 'place');
  if (a === 'flipH' || a === 'flipV') return flipSel(a === 'flipH' ? 'h' : 'v');
  if (a === 'archview') return showElev(true, 'elev:south');
  if (a === 'floorlvlreset') { delete F().lvl; commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; } // kat yeniden alttakinin üstüne dizilir
  if (a === 'wallhfloor' || a === 'wallhall' || a === 'floorhreset') {
    // duvar yüksekliğini topluca değiştir (#59)
    const fl = F(), w = os.find(x => x.kind === 'wall')?.o;
    if (a === 'floorhreset') { delete fl.wallH; commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; } // yalnızca varsayılan; duvarlar aynı kalır
    const H = a === 'wallhall' ? P.wallH : (w ? +w.h : floorH(fl)) || P.wallH;
    const floors = a === 'wallhall' ? P.floors : [fl];
    let n = 0;
    let nOp = 0;
    for (const x of floors) { for (const ww of x.walls) { if (ww.h !== H || ww.top) n++; ww.h = H; delete ww.top; nOp += fitOpsToWall(x, ww); } if (a === 'wallhall') delete x.wallH; }
    if (a === 'wallhfloor') { if (H === P.wallH) delete fl.wallH; else fl.wallH = H; }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
    toast(L(`${n} duvarın yüksekliği ${H} cm yapıldı`, `Updated the height of ${n} wall(s) to ${H} cm`) + (nOp ? L(` · ${nOp} açıklık sığdırıldı`, ` · ${nOp} opening(s) fitted`) : ''));
    return;
  }
  if (a === 'roofhipauto') { for (const { o } of os) if (isParamRoof(o)) delete o.hip; commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a === 'rooffit') { // ayak izi + yükseklik duvarlara, sonra alttaki duvarlar çatıya bağlanır (#96): beşik alınları kapanır
    const wf = roofWallFloor(); // bu katta duvar yoksa alt kattakiler (çatı katına konmuş çatı)
    if (!wf) { toast(L('Altında dolu duvar yok — çatıyı 🛖 Çatı çiz aracıyla istediğin yere çiz, ölçü ve yüksekliğini panelden yaz', 'No solid walls below — draw the roof anywhere with the 🛖 Draw roof tool and type its size and height in the panel')); return; }
    let n = 0, nw = 0; for (const { o } of os) if (isParamRoof(o) && roofFitWalls(o, wf.f, wf.dz)) { n++; const fs = surfFacesOn({ o, floorIdx: fi }, wf.i); for (const w of wf.f.walls) if (canAttachWall(w) && !isLocked(w) && pickable(w.id) && attachWallTop(w, fs, wf.f) && wallTopOn(w)) nw++; }
    if (!n) return;
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); toast(L('Çatı duvarlara oturtuldu', 'Roof fitted to the walls') + (nw ? L(` · ${nw} duvar çatıya uzatıldı`, ` · ${nw} wall(s) extended up to the roof`) : '')); return; }
  if (a === 'rampfit') { for (const { o } of os) if (o.k === 'ramp' && o.h > 0) o.d = Math.ceil(o.h / 0.08); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a === 'lmset') { const lv = LIGHT_LEVELS[b.dataset.lv]; if (!lv) return; for (const { o } of os) if (isLightFix(o)) { o.lm = Math.round(LIGHT_DEFS[o.type].lm * lv[0]); cleanLight(o); } commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a === 'lightcolreset') { for (const { o } of os) if (isLightFix(o)) delete o.lcol; commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a === 'roomlights') { const on = b.dataset.on === '1'; let n = 0; for (const { kind, o } of os) if (kind === 'room') for (const x of roomLights(o)) { if (on) delete x.lon; else x.lon = 0; n++; } if (n) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); } return; }
  if (a === 'stairwmode') { setStairWidthMode(stairWidthMode() === 'fit' ? 'free' : 'fit'); renderProps(); return; }
  if (a === 'stairalign') {
    let n = 0; for (const { o } of os) if (o.k === 'stairs' && !isLocked(o) && stairSnap(o, { x: o.x, y: o.y }, { prefRot: o.rot })) n++;
    if (!n) return toast(L('Yakında kapı ya da iki duvar arası boşluk yok', 'No door or gap between two walls nearby'));
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'stairvoid') { for (const { o } of os) if (o.k === 'stairs') linkStairVoid(o); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a === 'stairup') {
    const o = os[0] && os[0].o; if (!o || o.k !== 'stairs') return;
    if (!P.floors[fi + 1]) P.floors.push(newFloor(L('Kat ', 'Floor ') + P.floors.length));
    const up = P.floors[fi + 1], c = JSON.parse(JSON.stringify(o));
    c.id = uid(); delete c.grp; delete c.lock; delete c.elev; stairDefaults(c, floorPitch(fi + 1)); c.d = o.d; // uzunluk aynı: üst üste oturur
    up.furn.push(c); linkStairVoid(o);
    fi++; sel = [c.id]; commit(); refresh(); if (ui.view3d && T3) { sync3DFloors(); schedBuild3D(); }
    toast(L('🪜 Merdiven üst kata devam ediyor', '🪜 The stair continues to the floor above')); return;
  }
  if (a === 'stairfit') { for (const { o } of os) if (o.k === 'stairs') { o.h = stairFitH(o, curFloorPitch()); o.stepN = Math.round(o.h / 17.5); } commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return; }
  if (a.startsWith('lyr')) return layerAct(a, b.dataset.lid);
  const sco = os.length === 1 && os[0].kind === 'section' ? os[0].o : null;
  if (sco && a === 'secflip') { sco.dir = -(sco.dir || 1); commit(); refresh(); if (ui.secCut === sco.id) { applySecClip(); lookAtSection(sco); } return; }
  if (sco && a === 'secdraw') return showElev(true, 'sec:' + sco.id);
  if (sco && a === 'sec3d') {
    ui.secCut = ui.secCut === sco.id ? null : sco.id;
    if (ui.secCut && !ui.view3d) { with3D(() => { lookAtSection(sco); renderProps(); }); return; }
    applySecClip(); if (ui.secCut && ui.view3d) lookAtSection(sco);
    renderProps(); return;
  }
  if (a === 'mirror') return setTool('mirror');
  if (a === 'scale') return scaleSelPrompt();
  if (a === 'bgadd') return $('#fileBg').click();
  if (a === 'bgsel') { if (P.bg) { P.bg.lock = false; sel = ['bg']; setTool('select'); refresh(); } return; }
  if (a === 'bgreset') { if (P.bg) { P.bg.x = 0; P.bg.y = 0; commit(); refresh(); } return; }
  if (a === 'bgremove') { P.bg = null; sel = sel.filter(x => x !== 'bg'); commit(); return refresh(); }
  if (a === 'calib') return setTool('calib');
  if (a === 'layer') { reorderSel(b.dataset.dir); return; }
  if (a === 'corner') {
    const ws = os.filter(x => x.kind === 'wall');
    if (ws.length !== 2 || !joinCorner(ws[0].o, ws[1].o)) { toast(L('Paralel duvarlar köşe yapamaz', 'Parallel walls cannot form a corner')); return; }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'belcolreset') { let n = 0; for (const x of os) if (x.kind === 'wall' && x.o.bel && x.o.bel.col) { delete x.o.bel.col; n++; } if (n) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); } return; }
  if (a === 'belhome') { let n = 0; for (const x of os) if (x.kind === 'wall' && isBelWall(x.o)) { belReset(x.o); n++; } if (n) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); } return; }
  if (a === 'walldetach') { let n = 0; for (const x of os) if (x.kind === 'wall' && detachWallTop(x.o)) n++; if (n) { commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); } return; }
  if (a === 'splitx') {
    const w = os.find(x => x.kind === 'wall')?.o; if (!w) return;
    const cuts = wallCuts(w); let cur = w, base = 0;
    for (const c of cuts) { const nw = splitWallAt(cur, c - base); base = c; cur = nw; }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'zonecolreset') { for (const { o } of os) if (o.zt) delete o.color; commit(); if (ui.view3d && T3) schedBuild3D(); return refresh(); }
  if (a === 'terrainedit') { ui.tpSel = null; setTool('terrain'); return renderProps(); }
  if (a === 'terraindone') { ui.tpSel = null; setTool('select'); return refresh(); }
  if (a === 'tpdel') return terrainDelPoint(+b.dataset.i);
  if (a === 'terrainpre') return terrainPreset(b.dataset.v);
  if (a === 'terrainpad') return terrainPad();
  if (a === 'groundreset') { if (P.ground) { delete P.ground.color; delete P.ground.scale; cleanGround(P); } commit(); if (ui.view3d && T3) schedBuild3D(); return refresh(); }
  if (a === 'slabreset') { f.slabColor = null; commit(); if (ui.view3d && T3) schedBuild3D(); return refresh(); }
  if (a === 'treven') { // serbest yatay profilleri aynı adette eşit aralığa döndürür
    const ws = os.filter(x => x.kind === 'wall' && Array.isArray(x.o.trY)); if (!ws.length) return;
    for (const { o } of ws) { const n = curtainTransoms(o).length; delete o.trY; if (n > 0) o.trN = n; else delete o.trN; }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'wallfaceswap' || a === 'wallfacereset') {
    const ws = os.filter(x => x.kind === 'wall'); if (!ws.length) return;
    for (const { o } of ws) { if (a === 'wallfaceswap') wallFaceSwap(o); else for (const k of WALL_FACE_KEYS) delete o[k]; }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'walltex') { ui.txWall = +b.dataset.face === 2 ? 2 : 1; return openTexDialog(); }
  if (a === 'hpadd' || a === 'hpcorners' || a === 'hpdel' || a === 'hpflat') { // eğim noktaları (oda / serbest döşeme)
    const r = os.length === 1 && (os[0].kind === 'room' || os[0].kind === 'slab') ? os[0].o : null; if (!r) return;
    if (a === 'hpadd') { ui.hpAdd = ui.hpAdd === r.id ? null : r.id; if (ui.hpAdd) toast(L('Yüzeye tıklayarak nokta ekle (Esc = bitir)', 'Click on the surface to add points (Esc = done)')); renderProps(); return; }
    if (a === 'hpcorners') { r.hp = r.hp || []; for (const p of r.pts) if (!r.hp.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 1) && r.hp.length < SURF_HP_MAX) r.hp.push({ x: p.x, y: p.y, z: 0 }); }
    if (a === 'hpdel') { if (r.hp) r.hp.splice(+b.dataset.i, 1); cleanSurfHp(r); }
    if (a === 'hpflat') { delete r.hp; ui.hpAdd = null; }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'paint') {
    const ws = os.filter(x => x.kind === 'wall'); if (!ws.length) return;
    for (const { o } of ws) { if (b.dataset.c) o.color = b.dataset.c; else delete o.color; delete o.c1; delete o.c2; }
    commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); return;
  }
  if (a === 'grpUnlink') { const c = varContainer(); if (c && c.type === 'group') unlinkGroup(c.rec); return; }
  if (a === 'group') return groupSel();
  if (a === 'ungroup') return ungroupSel();
  if (a === 'grpJoin') { const c = varContainer(); if (c && c.type === 'merge') { const m = groupObjs(c.os); if (m) { commit(L('Grupları birleştir', 'Merge groups')); refresh(); if (ui.view3d && T3) schedBuild3D(); toast(L(`Tek ayarlanabilir grup – ${m.n} düzen`, `One adjustable group – ${m.n} layouts`)); } return; } if (c && c.type === 'join') { joinGroup(c.rec, c.os); sel = groupMemberIds(c.rec.id); commit(); refresh(); if (ui.view3d && T3) schedBuild3D(); toast(L('Gruba eklendi – düzenler korundu', 'Added to the group – layouts kept')); } return; }
  if (a === 'grpEdit') { const c = varContainer(); if (ui.grpEdit && (!c || c.type !== 'group' || c.rec.id === ui.grpEdit.id)) stopGrpEdit(); else if (c && c.type === 'group') startGrpEdit(c.rec); refresh(); return; }
  if (a === 'varInit' || a === 'varSave' || a === 'varNew' || a === 'varDel' || a === 'varGo' || a === 'varNext') return varAction(a, b.dataset.idx != null ? +b.dataset.idx : null);
  for (const { kind, o } of os) {
    if (kind === 'wall') {
      if (a === 'wallposInit') {
        const a0 = Math.round(wallDeg(o));
        o.pivot = o.pivot || 'a';
        o.angles = [a0, (a0 + 45) % 360, (a0 + 90) % 360];
        o.posIdx = 0;
      } else if (a === 'wallposAdd') {
        if (!Array.isArray(o.angles)) o.angles = [Math.round(wallDeg(o))];
        const last = o.angles[o.angles.length - 1] ?? Math.round(wallDeg(o));
        const nextAng = Math.round((last + 45) % 360);
        o.angles.push(nextAng); o.posIdx = o.angles.length - 1; setWallDeg(o, nextAng, false);
      } else if (a === 'wallposGo') {
        const idx = +b.dataset.idx;
        if (Array.isArray(o.angles) && idx >= 0 && idx < o.angles.length) { o.posIdx = idx; setWallDeg(o, o.angles[idx], false); }
      } else if (a === 'wallposSetCur') {
        const idx = +b.dataset.idx;
        if (Array.isArray(o.angles) && idx >= 0 && idx < o.angles.length) { o.angles[idx] = wallDeg(o); o.posIdx = idx; }
      } else if (a === 'wallposDel') {
        const idx = +b.dataset.idx;
        if (Array.isArray(o.angles)) {
          o.angles.splice(idx, 1);
          if (!o.angles.length) { delete o.angles; delete o.posIdx; }
          else { o.posIdx = clamp(o.posIdx ?? 0, 0, o.angles.length - 1); setWallDeg(o, o.angles[o.posIdx], false); }
        }
      } else if (a === 'wallposNext') {
        cycleWallPos(o);
      } else if (a === 'wallposClear') {
        delete o.angles; delete o.posIdx;
      }
    }
    if (a === 'rot90' && kind === 'furn') o.rot = (o.rot + 90) % 360;
    if ((a === 'tiltx' || a === 'tilty') && kind === 'furn' && !NO_TILT_K.has(o.k)) { const k = a === 'tiltx' ? 'rx' : 'ry', v = ((+o[k] || 0) + 90) % 360; if (v) o[k] = v; else delete o[k]; if (ui.view3d && T3) schedBuild3D(); }
    if (a === 'upright' && kind === 'furn') { delete o.rx; delete o.ry; if (ui.view3d && T3) schedBuild3D(); }
    if (a === 'swapwd' && kind === 'furn') { [o.w, o.d] = [o.d, o.w]; if ((o.k === 'poly' || o.k === 'roof') && o.pts) o.pts = o.pts.map(p => ({ x: p.y, y: p.x }));
      if (isParamRoof(o)) { if (o.ridgeDir === 'd') delete o.ridgeDir; else o.ridgeDir = 'd'; } // mahya ayak iziyle birlikte döner
      if (o.k === 'roof' && Array.isArray(o.faces)) { o.faces = o.faces.map(f => f.map(q => [q[1], q[0], q[2]]).reverse()); if (o.fbase) o.fbase = { w: o.fbase.d, d: o.fbase.w, h: o.fbase.h }; }
      if (Array.isArray(o.parts)) { o.parts = o.parts.map(q => Object.assign({}, q, { x: -q.y, y: q.x, rot: ((q.rot || 0) + 90) % 360 })); if (o.pbase) o.pbase = { w: o.pbase.d, d: o.pbase.w, h: o.pbase.h }; } }
    if (a === 'saveshape' && kind === 'furn') {
      askText(L('Şekil adı', 'Shape name'), o.name || L('Şekil', 'Shape')).then(nm => {
      if (nm) {
        P.lib = P.lib || { shapes: [] }; P.lib.shapes = P.lib.shapes || [];
        P.lib.shapes.push({ id: uid(), name: nm, en: nm, k: o.k, pts: o.pts ? JSON.parse(JSON.stringify(o.pts)) : undefined, w: o.w, d: o.d, h: o.h, color: o.color, icon: o.k === 'round' ? '⬤' : '⬡', ...(Array.isArray(o.parts) && o.parts.length ? { parts: clonePlain(o.parts), pbase: clonePlain(o.pbase), partsV: PARTS_V } : {}) });
        commit(); buildLib(); toast(L(`“${nm}” kütüphaneye eklendi (⬡ Kütüphanem)`, `“${nm}” added to the library (⬡ My Library)`));
      }
      });
      return;
    }
    if (a === 'opflip' && kind === 'op') o.flip = o.flip ? 0 : 1;
    if (a === 'opside' && kind === 'op') o.side = -(o.side || 1);
    if (a === 'redetect' && kind === 'room') { if (roomRedetect(o)) roomWbSet(o); else toast(L('Oda yeniden algılanamadı', 'Room could not be redetected')); }
    if (a === 'roomwb' && kind === 'room') { if (o.wb) delete o.wb; else if (roomRedetect(o)) roomWbSet(o); else toast(L('Oda duvarlardan algılanamadı: kapalı bir alan olmalı', 'The room could not be found from the walls: it must be enclosed')); }
    if (a === 'split' && kind === 'wall') {
      const m = { x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 }, nw = mkWall(m, o.b); nw.t = o.t; nw.h = o.h; nw.wt = o.wt; if (o.color) nw.color = o.color; if (o.mul) nw.mul = o.mul; if (o.rs) nw.rs = o.rs; if (o.fs) nw.fs = o.fs; const L = wLen(o), old = o.b;
      o.b = m; f.walls.push(nw);
      f.ops.forEach(op => { if (op.wall === o.id && op.d > L / 2) { op.wall = nw.id; op.d -= L / 2; } });
    }
  }
  commit(); refresh();
}

