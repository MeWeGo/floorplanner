'use strict';

/* ---------- Dil arayüzü & Başlatma ---------- */
const DEFAULT_MAP_TR_EN = {
  'Yeni Proje': 'New Project', 'Stüdyo 1+0': 'Studio 1+0', 'Daire 2+1': 'Apartment 2+1', 'Ofis': 'Office',
  'Zemin Kat': 'Ground Floor', 'Yaşam & Yatak': 'Living & Bed', 'Banyo': 'Bathroom',
  'Yatak Odası 1': 'Bedroom 1', 'Yatak Odası 2': 'Bedroom 2', 'Salon & Mutfak': 'Living & Kitchen',
  'Açık Ofis': 'Open Office', 'Toplantı': 'Meeting Room', 'Dinlenme': 'Lounge'
};
const DEFAULT_MAP_EN_TR = Object.fromEntries(Object.entries(DEFAULT_MAP_TR_EN).map(([k, v]) => [v, k]));
function translateDefaultNames() {
  if (!P) return;
  const map = isEN() ? DEFAULT_MAP_TR_EN : DEFAULT_MAP_EN_TR;
  if (map[P.name]) { P.name = map[P.name]; $('#pname').value = P.name; }
  (P.floors || []).forEach(f => {
    if (map[f.name]) f.name = map[f.name];
    else if (isEN() && /^Kat (\d+)$/.test(f.name)) f.name = f.name.replace(/^Kat /, 'Floor ');
    else if (!isEN() && /^Floor (\d+)$/.test(f.name)) f.name = f.name.replace(/^Floor /, 'Kat ');
    (f.rooms || []).forEach(r => {
      if (map[r.name]) r.name = map[r.name];
      else if (isEN() && /^Oda (\d+)$/.test(r.name)) r.name = r.name.replace(/^Oda /, 'Room ');
      else if (!isEN() && /^Room (\d+)$/.test(r.name)) r.name = r.name.replace(/^Room /, 'Oda ');
    });
  });
}
function applyLangUI() {
  document.documentElement.lang = lang;
  document.title = L('Kat Planı Çizici', 'Floor Planner');
  $('#logoTxt').textContent = L('📐 Kat Planı', '📐 Floor Plan');
  $('#pname').title = L('Proje adı', 'Project name');
  $('#bNew').textContent = L('📄 Yeni', '📄 New');
  if (P) renderTabs();
  $('#bProjects').textContent = L('📁 Projelerim', '📁 My Projects');
  $('#bSync').textContent = L('☁ Eşitle', '☁ Sync'); gdUI();
  if (typeof collabRenderUI === 'function') collabRenderUI();
  $('#bSave').textContent = L('💾 Kaydet', '💾 Save');
  $('#bSave').title = L('Tarayıcıya kaydet (Ctrl+S)', 'Save to browser (Ctrl+S)');
  $('#bJson').title = L('JSON dosyası olarak indir', 'Download as JSON file');
  $('#bDxf').title = L('DXF olarak dışa aktar (AutoCAD, BricsCAD, LibreCAD, DraftSight): etkin kat, cm, katmanlı', 'Export as DXF (AutoCAD, BricsCAD, LibreCAD, DraftSight): active floor, cm, on layers');
  $('#bGlb').title = L('3B modeli GLB olarak indir (Blender, Unity, Sketchfab, Windows 3B Görüntüleyici)', 'Download the 3D model as GLB (Blender, Unity, Sketchfab, Windows 3D Viewer)');
  $('#bIfc').title = L('IFC4 olarak dışa aktar (Revit, ArchiCAD, BIM görüntüleyiciler): duvar, kapı / pencere, döşeme, oda, mobilya', 'Export as IFC4 (Revit, ArchiCAD, BIM viewers): walls, doors / windows, slabs, rooms, furniture');
  $('#bRevit').title = L('Revit için dışa aktar: duvar, kapı / pencere, döşeme, oda, mobilya — Revit\'te pyRevit + revit/ eklentisiyle açılır (eklentisiz: IFC)', 'Export for Revit: walls, doors / windows, floors, rooms, furniture — opened in Revit with pyRevit + the revit/ add-in (no add-in: use IFC)');
  $('#bOpen').textContent = L('📂 Aç', '📂 Open');
  $('#bOpen').title = L('Dosya aç: JSON, IFC (Revit, ArchiCAD…) ya da DXF (AutoCAD…) — dosyayı tuvale sürükleyip de bırakabilirsiniz', 'Open file: JSON, IFC (Revit, ArchiCAD…) or DXF (AutoCAD…) — you can also drag the file onto the canvas');
  $('#bUndo').title = L('Geri al (Ctrl+Z)', 'Undo (Ctrl+Z)');
  $('#bRedo').title = L('Yinele (Ctrl+Y)', 'Redo (Ctrl+Y)');
  if ($('#bHist')) $('#bHist').title = L('Değişiklik geçmişi – bir adıma tıklayıp oraya dönün', 'Changes history – click a step to go back to it');
  $('#bPrint').textContent = L('🖨 PDF / Yazdır', '🖨 PDF / Print');
  $('#bDl').textContent = L('⬇ İndir ▾', '⬇ Download ▾'); $('#bDl').title = L('İndir: görüntü (PNG, SVG, PDF) ya da dosya (JSON, DXF, IFC, Revit)', 'Download: an image (PNG, SVG, PDF) or a file (JSON, DXF, IFC, Revit)');
  $('#zIn').title = L('Yakınlaştır', 'Zoom in'); $('#zOut').title = L('Uzaklaştır', 'Zoom out'); $('#zFit').title = L('Sığdır (0)', 'Zoom to fit (0)');
  $('#dlHImg').textContent = L('Görüntü', 'Image'); $('#dlHFile').textContent = L('Dosya', 'File');
  $('#bQty').textContent = '📋 ' + L('Metraj / CSV', 'Quantities / CSV'); $('#bQty').title = L('Oda alanları, duvarlar, kapı / pencere ve mobilya adetleri; birim fiyat ve CSV', 'Room areas, walls, door / window and furniture counts; unit prices and CSV');
  $('#b2d').textContent = L('2B', '2D');
  $('#b2d').title = L('2B Katı Görünüm', '2D Solid View');
  if ($('#bCad')) {
    $('#bCad').textContent = 'CAD';
    $('#bCad').title = L('2B Çizgisel (CAD) Görünüm (J)', '2D Outline (CAD) View (J)');
  }
  $('#b3d').textContent = L('3B', '3D');
  if ($('#bElev')) {
    $('#bElev').textContent = L('📐 Görünüş', '📐 Elevation');
    $('#bElev').title = L('Ana tuvalde 2B / CAD görünüş ve kesit düzenleyici', 'Interactive 2D / CAD elevation & section view on main canvas');
  }
  if ($('#bElevSel')) { $('#bElevSel').textContent = L('↖ Seç', '↖ Select'); $('#bElevSel').title = L('Seç ve düzenle (V)', 'Select & edit (V)'); }
  if ($('#bElevPlace')) { $('#bElevPlace').textContent = L('＋ Yerleştir', '＋ Place'); $('#bElevPlace').title = L('Duvar yüzüne kapı / pencere yerleştir', 'Place door / window onto a wall face'); }
  if ($('#bElevFurn')) $('#bElevFurn').title = L('Mobilyaları göster / gizle', 'Show / hide furniture');
  if ($('#bElevFit')) $('#bElevFit').title = L('Sığdır (0)', 'Fit to view (0)');
  if ($('#bElevClose')) $('#bElevClose').title = L('2B plana dön (Esc)', 'Back to 2D plan (Esc)');
  if (typeof elevBuildTabs === 'function' && P) { elevBuildTabs(true); if (ui.viewElev) elevSyncBar(); }
  $('#bLang').textContent = isEN() ? '🌐 EN' : '🌐 TR';
  $('#bLang').title = L('Switch to English', 'Türkçe diline geç');
  $('#bTheme').title = L('Tema (Açık / Koyu)', 'Theme (Light / Dark)');
  $('#bHelp').textContent = L('❓ Yardım', '❓ Help');
  $('#bAi').title = L('AI ile düzenle (ajanınız planı canlı düzenler)', 'Edit with AI (your agent edits the plan live)');
  $('#search').placeholder = L('🔍 Mobilya ara...', '🔍 Search furniture...');
  $('#zFit').title = L('Sığdır (0)', 'Fit to view (0)');
  if ($('#bInspect')) $('#bInspect').title = L('Özellikler paneli', 'Properties panel');
  $('#lblSnap').textContent = L('Yakala (G)', 'Snap (G)');
  $('#lblDims').textContent = L('Duvar ölçüleri', 'Wall dimensions');
  if ($('#lblOutline')) $('#lblOutline').textContent = L('Çizgisel', 'Outline');
  if ($('#cOutline') && $('#cOutline').parentElement) $('#cOutline').parentElement.title = L('2B çizgisel / AutoCAD görünümü (J)', '2D outline / AutoCAD view (J)');
  $('#lblConn').textContent = L('Bitişik duvarlar', 'Connected walls');
  $('#cConn').title = L('Sürüklerken bitişik duvar uçları birlikte gelir (Alt basılıysa tersine döner)', 'Adjacent wall ends follow the drag (hold Alt to invert)');
  $('#lblBoxSel').textContent = L('Kutu Seçim', 'Box Select');
  const bsOpts = $('#sBoxSel') && $('#sBoxSel').options;
  if (bsOpts && bsOpts.length >= 3) {
    bsOpts[0].textContent = L('Tümü', 'All');
    bsOpts[1].textContent = L('Duvarlar', 'Walls');
    bsOpts[2].textContent = L('Mobilya', 'Furniture');
  }
  $('#lblGridType').textContent = L('Izgara Tipi', 'Grid Type');
  const gtOpts = $('#sGridType').options;
  if (gtOpts.length >= 4) {
    gtOpts[0].textContent = L('⊞ Kare', '⊞ Square');
    gtOpts[1].textContent = L('△ Üçgen (60°)', '△ Triangle (60°)');
    gtOpts[2].textContent = L('⁙ Noktalı', '⁙ Dots');
    gtOpts[3].textContent = L('∅ Kapalı (Serbest)', '∅ Off (Free)');
  }
  $('#lblGridStep').textContent = L('Adım', 'Step');
  $('#lblUnits').textContent = L('Birim', 'Units'); $('#sUnits').title = L('Uzunluk birimi (bu tarayıcı için): metre / santimetre ya da fit / inç', 'Length units (this browser): metres / centimetres or feet / inches');
  const gsCustom = $('#sGrid').querySelector('option[value="custom"]');
  if (gsCustom) gsCustom.textContent = L('Özel...', 'Custom...');
  $('#iGridCustom').title = L('Özel ızgara adımı (cm)', 'Custom grid step (cm)');
  $('#lbl3dFloor').textContent = L('Kat', 'Floor');
  if ($('#b3dFit')) $('#b3dFit').title = L('Sığdır', 'Fit');
  if ($('#b3dIso')) $('#b3dIso').title = L('İzometrik görünüş (paralel)', 'Isometric view (parallel)');
  syncProjUI();
  if ($('#b3dTop')) $('#b3dTop').title = L('Üstten görünüm', 'Top view');
  if ($('#b3dEye')) $('#b3dEye').title = L('Yürüme modu: tıklayıp nerede duracağını seç, göz hizasında gez (Esc: çık)', 'Walk mode: click where to stand, then walk at eye level (Esc: exit)');
  syncWalkUI();
  if ($('#lblLayer')) $('#lblLayer').textContent = L('Katman', 'Layer');
  if ($('#b3dFloors')) $('#b3dFloors').title = L('Katları ayrı ayrı göster / gizle · 3B detay', 'Show / hide individual floors · 3D detail');
  if ($('#b3dNight')) $('#b3dNight').title = L('🌙 Gece / gündüz: gece gökyüzü, ay ışığı ve yanan lambalar (canlı gerçekçi görünüm)', '🌙 Night / day: night sky, moonlight and the lamps on (live realistic view)');
  if ($('#b3dLights')) $('#b3dLights').title = L('💡 Gündüz ışıkları: gündüz lambaları aç / kapat (varsayılan kapalı)', '💡 Daytime lights: turn lamps on / off by day (off by default)');
  if ($('#b3dCut')) $('#b3dCut').title = L('Duvar kesiti: kamera ile odalar arasındaki duvarları gizle', 'Cutaway: hide the walls between the camera and the rooms');
  if ($('#s3dLowPow')) {
    const lp = $('#s3dLowPow');
    lp.title = L('Pil tasarrufu: Otomatik / Açık / Kapalı (3B çözünürlük, ayna ve 30 fps sınırı)', 'Battery saver: Auto / On / Off (3D pixel ratio, mirrors & 30 fps cap)');
    lp.setAttribute('aria-label', L('Pil tasarrufu', 'Battery saver'));
    if (lp.options.length >= 3) {
      lp.options[0].textContent = L('🔋 Otomatik', '🔋 Auto');
      lp.options[1].textContent = L('🔋 Açık', '🔋 On');
      lp.options[2].textContent = L('🔋 Kapalı', '🔋 Off');
    }
    syncLowPowUI();
  }
  syncCutUI();
  if ($('#b3dLive')) $('#b3dLive').title = L('🌤 Canlı gerçekçi görünüm: gökyüzü, güneş ve gölgeyle gez / yürü (güneş: 🎨 Render stüdyosu)', '🌤 Live realistic view: orbit / walk with sky, sun and shadows (sun: 🎨 Render studio)');
  if ($('#b3dVideo')) $('#b3dVideo').title = L('🎥 Gezinti videosu: çevresinde dön, oda oda gez ya da kendin gez', '🎥 Tour video: turn around the building, room by room, or move yourself');
  if ($('#b3dStudio')) $('#b3dStudio').title = L('🎨 Render stüdyosu: stil, güneş, çözünürlük', '🎨 Render studio: style, sun, resolution');
  for (const [id, k, tr, en] of [['b3dN', 'north', 'K', 'N'], ['b3dE', 'east', 'D', 'E'], ['b3dS', 'south', 'G', 'S'], ['b3dW', 'west', 'B', 'W']]) if ($('#' + id)) { $('#' + id).textContent = L(tr, en); $('#' + id).title = L(...ELEV_NAMES[k]); }
  if ($('#b3dShot')) $('#b3dShot').title = L('🎬 Render al (PNG) — Shift: hızlı görünüm', '🎬 Render (PNG) — Shift: quick capture');
  syncExportTitles();
  if ($('#s3dFloor')) $('#s3dFloor').dataset.opts = ''; // dil değişince seçenekleri yeniden yaz
  $('#lblAngle').textContent = (P && P.gridType === 'triangle') ? L('Açı 30°', 'Angle 30°') : L('Açı 15°', 'Angle 15°');
  if (!P && ($('#pname').value === 'Yeni Proje' || $('#pname').value === 'New Project')) $('#pname').value = L('Yeni Proje', 'New Project');
  presenceRender();
  translateDefaultNames();
  buildTools(); buildLib();
  if (P) { syncGridUI(); refresh(); sync3DFloors(); }
  if ($('#modalbg').style.display === 'flex') {
    if (ui.modal === 'help') helpModal();
    else if (ui.modal === 'ai') aiModal();
    else if (ui.modal === 'collab' && typeof collabModal === 'function') collabModal();
    else if (ui.modal === 'projects') projectsModal();
    else if (ui.modal === 'templates') templatesModal();
  }
}
function setLang(nl) {
  lang = nl === 'tr' ? 'tr' : 'en';
  try { localStorage.setItem('fp_lang', lang); } catch (e) { }
  applyLangUI();
}

$('#bNew').onclick = templatesModal; $('#bProjects').onclick = projectsModal;
$('#bSync').onclick = () => (gd.status === 'auth' ? gdConnect() : syncModal());
if ($('#bCollab')) $('#bCollab').onclick = () => collabModal();
$('#bSave').onclick = saveBrowser;
/* Tek İndir düğmesi: PNG / SVG / PDF ve JSON / IFC / Revit aynı menüde (düğmelerin kimlikleri ve işleyicileri aynı kaldı) */
function dlMenuOpen(on) {
  const m = $('#dlMenu'), b = $('#bDl'); if (!m || !b) return;
  if (on == null) on = m.hidden;
  m.hidden = !on; b.setAttribute('aria-expanded', String(on)); b.classList.toggle('on', on);
  if (on) { const r = b.getBoundingClientRect(); m.style.top = Math.round(r.bottom + 4) + 'px'; m.style.left = Math.round(Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8))) + 'px'; }
}
$('#bDl').onclick = e => { e.stopPropagation(); dlMenuOpen(); };
$('#dlMenu').addEventListener('click', e => { if (e.target.closest('button')) dlMenuOpen(false); }); // düğmenin kendi işi önce çalışır
document.addEventListener('pointerdown', e => { if (!e.target.closest('#dlMenu, #bDl')) dlMenuOpen(false); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#dlMenu').hidden) { dlMenuOpen(false); e.stopPropagation(); } }, true);
window.addEventListener('resize', () => dlMenuOpen(false));
$('#bJson').onclick = () => downloadJson(P);
$('#bDxf').onclick = () => downloadDxf();
$('#bQty').onclick = () => qtyModal(); // #199
$('#bRevit').onclick = () => exportBim('revit');
$('#bIfc').onclick = () => exportBim('ifc');
$('#bGlb').onclick = () => glbDownload();
$('#bOpen').onclick = () => $('#fileOpen').click(); $('#bHelp').onclick = helpModal; $('#bAi').onclick = () => aiModal();
$('#bUndo').onclick = undo; $('#bRedo').onclick = redo;
if ($('#bHist')) $('#bHist').onclick = e => { e.stopPropagation(); histMenuOpen(); }; // #208
document.addEventListener('pointerdown', e => { if (!(e.target.closest && e.target.closest('#histMenu, #bHist'))) { const m = $('#histMenu'); if (m && !m.hidden) histMenuOpen(false); } }, true);
document.addEventListener('keydown', e => { const m = $('#histMenu'); if (e.key === 'Escape' && m && !m.hidden) { histMenuOpen(false); e.stopPropagation(); } }, true);
window.addEventListener('resize', () => { const m = $('#histMenu'); if (m && !m.hidden) histMenuOpen(false); });
$('#bPng').onclick = e => (ui.view3d ? export3DRender(e && e.shiftKey) : exportPng()); $('#bPrint').onclick = exportPrint;
$('#bSvg').onclick = () => download(fname('svg'), new Blob([exportSvg().svg], { type: 'image/svg+xml' }));
$('#b2d').onclick = () => { ui.outline = false; show3D(false); syncViewSwitch(); render(); };
if ($('#bCad')) $('#bCad').onclick = () => setOutline(true);
$('#b3d').onclick = () => enter3DBusy();
elevBindDom();
$('#s3dFloor').onchange = () => { const v = $('#s3dFloor').value; if (v !== 'custom') v3dOnly(v); sync3DFloors(); if (T3 && T3.walk) walkToFloor(v3dShown(P.floors[T3.walk.fi] || {}) ? T3.walk.fi : walkFloorIdx()); if (T3 && ui.view3d) build3D(true); };
if ($('#b3dFloors')) $('#b3dFloors').onclick = () => v3dListToggle();
$('#b3dFit').onclick = () => set3DCam('fit');
$('#b3dIso').onclick = () => set3DCam('iso');
$('#b3dProj').onclick = () => { if (T3) setProjection(!(T3.ortho || T3.orthoAfterWalk)); };
$('#b3dTop').onclick = () => set3DCam('top');
$('#b3dEye').onclick = () => startWalkPick(); // önce nerede durulacağı seçilir (tekrar basış: en büyük oda)
$('#sLayer').onchange = e => { if (layerById(e.target.value)) { P.activeLayer = e.target.value; commit(); refresh(); } };
for (const [id, k] of [['b3dN', 'north'], ['b3dE', 'east'], ['b3dS', 'south'], ['b3dW', 'west']]) $('#' + id).onclick = () => set3DCam(k);
$('#b3dShot').onclick = e => export3DRender(e && e.shiftKey);
$('#b3dStudio').onclick = () => openRenderStudio();
$('#b3dVideo').onclick = () => vidModal();
$('#northHud').onclick = () => openSitePanel();
if ($('#b3dLive')) $('#b3dLive').onclick = () => setLive3D(!ui.live3d);
if ($('#b3dNight')) $('#b3dNight').onclick = () => setNight3D(!isNight3D());
if ($('#b3dLights')) $('#b3dLights').onclick = () => {
  if (ui.live3d && ui.studio && ui.studio.alt < 6) toast(L('Gece ışıklar otomatik açık · tek tek kapatmak için lambaya tıklayın', 'Lights are automatically on at night · click a lamp to switch it individually'));
  else setDayLights(!ui.dayLights);
};
if ($('#b3dCut')) $('#b3dCut').onclick = () => setCut3D(!ui.cut3d);
if ($('#s3dLowPow')) $('#s3dLowPow').onchange = e => setLowPower3D(e.target.value);
syncCutUI(); syncLowPowUI();
syncLiveUI();
$('#bLang').onclick = () => setLang(isEN() ? 'tr' : 'en');
$('#bTheme').onclick = () => {
  const d = document.documentElement;
  d.dataset.theme = d.dataset.theme === 'light' ? '' : 'light';
  localStorage.setItem('fp_theme', d.dataset.theme || '');
  render();
  if (ui.view3d && T3) build3D(true); // tema değişimi kamerayı sıfırlamasın
};
$('#pname').addEventListener('input', e => { P.name = e.target.value; renderTabs(); autosave(); });
$('#pname').addEventListener('change', commit);
$('#cSnap').onchange = e => { ui.snap = e.target.checked; };
$('#cConn').onchange = e => { ui.connWalls = e.target.checked; };
$('#sBoxSel').onchange = e => { ui.boxSel = e.target.value; };
$('#cAngle').onchange = e => { ui.angle = e.target.checked; };
$('#cDims').onchange = e => { ui.dims = e.target.checked; render(); };
if ($('#cOutline')) $('#cOutline').onchange = e => setOutline(e.target.checked);
$('#sUnits').onchange = e => setUnits(e.target.value); // #194
$('#sGrid').onchange = e => {
  if (e.target.value === 'custom') {
    $('#lblGridCustom').style.display = 'inline-flex';
    $('#iGridCustom').value = P.grid;
    $('#iGridCustom').focus();
    $('#iGridCustom').select();
  } else {
    $('#lblGridCustom').style.display = 'none';
    P.grid = +e.target.value;
    commit(); render();
  }
};
$('#iGridCustom').addEventListener('input', e => {
  const v = clamp(parseFloat(e.target.value) || 0, 1, 10000);
  if (v >= 1) { P.grid = v; render(); }
});
$('#iGridCustom').addEventListener('change', e => {
  const v = clamp(parseFloat(e.target.value) || 10, 1, 10000);
  P.grid = v; e.target.value = v; commit(); render();
});
$('#sGridType').onchange = e => {
  P.gridType = e.target.value;
  $('#lblAngle').textContent = P.gridType === 'triangle' ? L('Açı 30°', 'Angle 30°') : L('Açı 15°', 'Angle 15°');
  commit(); render();
};
$('#fileOpen').onchange = e => { openPlanFile(e.target.files[0]); e.target.value = ''; };
/* Plan dosyası aç: .json (kendi biçimimiz) ya da .ifc (Revit / ArchiCAD / BIM dışa aktarımı, IFC-IMPORT bloğu).
   Her ikisi de yeni sekmeye açılır (newTabSlot), mevcut iş korunur. Dosyayı tuvale sürükleyip bırakmak da aynı yoldan geçer. */
function openPlanInNewTab(o, msg) {
  freshIdIfTaken(o);
  newTabSlot();
  loadProject(o, msg);
  closeModal();
}
function openPlanFile(file) {
  if (!file) return;
  if (/\.(glb|gltf)$/i.test(file.name)) { openGlbFile(file); return; } // 3B model → kütüphane eşyası (js/gltf.js)
  const ifc = /\.ifc$/i.test(file.name), dxf = /\.dxf$/i.test(file.name);
  if (/\.dwg$/i.test(file.name)) { toast(L('DWG kapalı bir biçim: AutoCAD / BricsCAD / DraftSight / LibreCAD içinde “Farklı kaydet → DXF” ile kaydedip .dxf dosyasını açın', 'DWG is a closed format: save it as DXF in AutoCAD / BricsCAD / DraftSight / LibreCAD (Save As → DXF) and open the .dxf'), { label: 'OK', fn: () => {} }); return; }
  if (!ifc && !dxf && !/\.json$/i.test(file.name) && file.type !== 'application/json') { toast(L('Desteklenen dosyalar: .json, .ifc, .dxf, .glb ve .gltf', 'Supported files: .json, .ifc, .dxf, .glb and .gltf')); return; }
  if (ifc) toast(L('IFC okunuyor…', 'Reading IFC…'));
  if (dxf) { // baytlar okunur: eski DXF'ler UTF-8 değil, $DWGCODEPAGE kod sayfasındadır (dxfDecode)
    toast(L('DXF okunuyor…', 'Reading DXF…'));
    const rb = new FileReader();
    rb.onload = () => withBusy(L('Proje açılıyor…', 'Opening the project…'), () => {
      try { importDxfText(dxfDecode(new Uint8Array(rb.result)), file.name); } catch (er) { toast(L('DXF açılamadı: ', 'Could not open DXF: ') + dxfErr(er)); }
    });
    rb.onerror = () => toast(L('Dosya okunamadı: ', 'Could not read the file: ') + file.name);
    rb.readAsArrayBuffer(file); return;
  }
  const r = new FileReader();
  r.onload = () => withBusy(L('Proje açılıyor…', 'Opening the project…'), () => {
    try {
      if (ifc) { importIfcText(r.result, file.name); return; }
      const o = JSON.parse(r.result); if (!o.floors) throw new Error(L('geçersiz dosya', 'invalid file'));
      openPlanInNewTab(o, L('Dosya açıldı', 'File opened'));
    } catch (er) { toast(L('Dosya açılamadı: ', 'Could not open file: ') + er.message); }
  });
  r.onerror = () => toast(L('Dosya okunamadı: ', 'Could not read the file: ') + file.name);
  r.readAsText(file);
}
function importIfcText(text, fileName = '') {
  const { project, stats } = ifcToProject(text, { uid, L, colors: ROOMCOL, catalog: BYID, name: String(fileName).replace(/\.ifc$/i, '') || 'IFC' });
  newTabSlot(); loadProject(project);
  closeModal();
  toast(L(`IFC içe aktarıldı: ${stats.floors} kat, ${stats.walls} duvar, ${stats.ops} kapı/pencere, ${stats.rooms} oda, ${stats.slabs} döşeme`,
    `IFC imported: ${stats.floors} floor(s), ${stats.walls} walls, ${stats.ops} doors/windows, ${stats.rooms} rooms, ${stats.slabs} slabs`)
    + (stats.columns ? L(`, ${stats.columns} kolon`, `, ${stats.columns} column(s)`) : '') + (stats.railings ? L(`, ${stats.railings} korkuluk`, `, ${stats.railings} railing(s)`) : '') + (stats.components ? L(`, ${stats.components} bileşen`, `, ${stats.components} component(s)`) : '') + (stats.roofs ? L(`, ${stats.roofs} çatı`, `, ${stats.roofs} roof(s)`) : '') + (stats.stairs ? L(`, ${stats.stairs} merdiven`, `, ${stats.stairs} stair(s)`) : '') + (stats.ramps ? L(`, ${stats.ramps} rampa`, `, ${stats.ramps} ramp(s)`) : '') + (stats.roomsDetected ? L(` · ${stats.roomsDetected} oda duvarlardan algılandı`, ` · ${stats.roomsDetected} room(s) detected from walls`) : '') + (stats.rotated ? L(` · plan ${Math.abs(stats.rotated)}° döndürülüp eksenlere hizalandı`, ` · plan turned ${Math.abs(stats.rotated)}° to align with the axes`) : '')
    + (stats.skipped ? L(` · ${stats.skipped} öğe atlandı`, ` · ${stats.skipped} item(s) skipped`) : ''));
  return stats;
}
/* DXF içe aktarma (DXF-IMPORT bloğu): yeni sekmeye tek katlı plan. Birim tahmin edildiyse bildirimde
   "Birim…" düğmesi aynı sekmeye başka birimle yeniden içe aktarır (geri al bunu da geri alır). */
const DXF_UNIT_CHOICES = ['mm', 'cm', 'm', 'in', 'ft'];
function dxfErr(er) {
  const m = String(er && er.message || er);
  return m === 'DWG' ? L('bu bir DWG dosyası; CAD programında DXF olarak kaydedin', 'this is a DWG file; save it as DXF in your CAD program')
    : m === 'binary DXF' ? L('ikili DXF desteklenmiyor; ASCII DXF olarak kaydedin', 'binary DXF is not supported; save it as ASCII DXF') : m;
}
function importDxfText(text, fileName = '', units = null, same = false) {
  const name = String(fileName).replace(/\.dxf$/i, '') || 'DXF';
  const { project, stats } = dxfToProject(text, { uid, L, colors: ROOMCOL, catalog: BYID, name, units });
  if (!same) newTabSlot();
  loadProject(project);
  closeModal();
  const un = stats.units + (stats.unitsGuessed ? L(' (tahmin)', ' (guessed)') : '');
  const msg = L(`DXF içe aktarıldı (${un}): ${stats.walls} duvar, ${stats.ops} kapı/pencere, ${stats.rooms} oda, ${stats.furn} mobilya, ${stats.drafts} çizim, ${stats.texts} metin, ${stats.dims} ölçü, ${stats.layers} katman`,
    `DXF imported (${un}): ${stats.walls} walls, ${stats.ops} doors/windows, ${stats.rooms} rooms, ${stats.furn} furniture, ${stats.drafts} drafting, ${stats.texts} texts, ${stats.dims} dimensions, ${stats.layers} layers`)
    + (!stats.walls && stats.drafts ? L(' · duvar katmanı bulunamadı: Proje ▸ Çizim katmanları ▸ 🧱 ile bir katmanın çizgilerini duvara çevirin', ' · no wall layer found: Project ▸ Drawing layers ▸ 🧱 turns a layer’s lines into walls') : '')
    + (stats.truncated ? L(` · ${stats.truncated} nesne sınırı aştı`, ` · ${stats.truncated} object(s) over the limit`) : '')
    + (stats.skipped ? L(` · ${stats.skipped} öğe atlandı`, ` · ${stats.skipped} item(s) skipped`) : '');
  toast(msg, stats.unitsGuessed || units ? { label: L('Birim…', 'Units…'), fn: () => {
    askText(L('Çizim birimi', 'Drawing unit'), stats.units, { msg: 'mm, cm, m, in, ft', list: DXF_UNIT_CHOICES, validate: u => (DXF_UNIT_CHOICES.includes(String(u).trim().toLowerCase()) ? '' : L('Bilinmeyen birim', 'Unknown unit')) }).then(u => {
      const v = u && u.trim().toLowerCase(); if (v) importDxfText(text, fileName, v, true);
    });
  } } : null);
  return stats;
}
/* Katmandaki çizim çizgilerini duvara çevirir (DXF'de duvar katmanı adı tanınmadıysa): paralel çizgi çiftleri → duvar,
   aynı doğrudaki parçalar birleşir, köşeler kapanır; tamamen duvar olan çizgiler silinir. Tek commit (geri alınabilir). */
function layerDraftCount(lid) { return (F().drafts || []).filter(o => (o.layer || '0') === lid).length; }
function layerToWalls(lid) {
  const f = F(), src = (f.drafts || []).filter(o => (o.layer || '0') === lid && o.shape === 'pline' && !isLocked(o));
  const segs = [];
  for (const o of src) { const p = o.pts, n = p.length; for (let i = 0; i + 1 < n + (o.closed ? 1 : 0); i++) { const a = p[i], b = p[(i + 1) % n]; if (dist(a, b) >= 5) segs.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, src: o }); } }
  const pw = dxfPairWalls(segs, { tmin: DXF_WALL_T[0], tmax: DXF_WALL_T[1] });
  if (!pw.walls.length) { toast(L('Bu katmanda duvar olacak paralel çizgi çifti bulunamadı (4–80 cm aralıklı)', 'No parallel line pairs (4–80 cm apart) found on this layer')); return 0; }
  const nw = dxfMergeWalls(pw.walls.map(w => { const o = mkWall(w.a, w.b); o.t = w.t; if (lid !== '0') o.layer = lid; return o; }), { gap: DXF_WALL_GAP }).walls;
  ifcJoinWalls(nw);
  const gone = new Set(pw.used.map(s => s.src.id));
  f.drafts = f.drafts.filter(o => !gone.has(o.id));
  f.walls.push(...nw); sel = nw.map(w => w.id);
  commit(); refresh(); if (ui.view3d && T3) schedBuild3D();
  toast(L(`${nw.length} duvar oluşturuldu`, `${nw.length} wall(s) created`));
  return nw.length;
}
// Dosya sürükle-bırak: tuvale .json / .ifc / .dxf bırakmak onu açar (mobilya stüdyosunun blok sürüklemesi metin taşır, etkilenmez)
$('#stage').addEventListener('dragover', e => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
$('#stage').addEventListener('drop', e => { const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (!f) return; e.preventDefault(); openPlanFile(f); });
$('#fileBg').onchange = e => {
  const file = e.target.files[0]; if (!file) return; const r = new FileReader();
  r.onerror = () => toast(L('Görsel okunamadı: ', 'Could not read the image: ') + file.name);
  r.onload = async () => {
    // #187: uzun kenar BG_MAX'a indirilir, baytlar IndexedDB'ye gider; P.bg yalnız künye taşır
    let img; try { img = await downscaleImage(r.result, BG_MAX, file.type === 'image/png' ? 'image/png' : 'image/jpeg'); } catch (er) { toast(L('Görsel okunamadı: ', 'Could not read the image: ') + file.name); return; }
    const w = 1200; P.bg = bgAbsorb({ id: 'bg', src: img.data, x: 0, y: 0, w, h: Math.round(w * img.h / img.w), op: 0.5, lock: false }); sel = ['bg']; setTool('select'); commit(); fit(); refresh(); toast(L('Görsel eklendi – sürükleyerek taşıyabilir, köşe ve kenarlarından boyutlandırabilir veya sağ panelden konumunu ayarlayabilirsiniz', 'Image added – drag on canvas to move, drag corners or edges to resize, or adjust position in the right panel'));
  };
  r.readAsDataURL(file); e.target.value = '';
};
$('#tools').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
new ResizeObserver(() => { if (P && !ui.view3d) render(); if (T3 && ui.view3d) resize3D(); }).observe($('#stage'));
window.addEventListener('beforeunload', () => { if (P) { dbPut('state', P, 'auto').catch(() => {}); dbPut('state', tabsState(), 'tabs').catch(() => {}); } });
if (localStorage.getItem('fp_theme') === 'light') document.documentElement.dataset.theme = 'light';

/* ---------- Uygulama olarak yükleme ve çevrimdışı (#203) ----------
   sw.js yalnız http(s) üzerinde kaydedilir (file:// açılışında hiç denenmez), ?sw=off kapatır. Yeni bir sürüm
   yayınlanınca tarayıcı yeni çalışanı eskisinin yanına kurar; sayfa bunu bir kez söyler ve "Yenile" düğmesi yeni
   çalışanı devreye alıp sayfayı yeniden yükler. Çizim sürerken zorla yenilenmez. */
const SW_OFF = /[?&]sw=off\b/.test(location.search);
function swBoot() {
  if (SW_OFF || !/^https?:$/.test(location.protocol) || !('serviceWorker' in navigator)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
  const offer = w => {
    if (!w || !navigator.serviceWorker.controller) return; // ilk kurulum: güncelleme değil
    toast(L('🔄 Yeni sürüm hazır', '🔄 A new version is ready'), { label: L('Yenile', 'Reload'), ms: 30000, fn: () => { reloading = true; autosave(); w.postMessage('skip-waiting'); } });
  };
  navigator.serviceWorker.register('sw.js').then(reg => {
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing; if (!w) return;
      w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
    });
    // açık kalan sekme de yeni sürümü görsün: saatte bir ve sekmeye dönüldüğünde kontrol
    setInterval(() => reg.update().catch(() => { }), 3600e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => { }); });
  }).catch(() => { });
}
/* ---------- 3B ön ısıtma (#106) ----------
   İlk 3B girişinin bedeli (WebGL bağlamı, sahne, shader derleme) proje açıldıktan sonra boşta geçen zamana dağıtılır:
   her adım ayrı bir requestIdleCallback'te çalışır, böylece 2B tuval arada yanıt vermeye devam eder.
   WebGL / Three.js yoksa ya da kullanıcı o arada 3B'ye geçtiyse hiçbir şey yapılmaz. ?prewarm=off kapatır. */
const PREWARM_OFF = /[?&]prewarm=off\b/.test(location.search);
function idle3D(fn, ms) {
  if (window.requestIdleCallback) requestIdleCallback(fn, { timeout: ms || 4000 }); else setTimeout(fn, 400);
}
function prewarm3D() {
  if (PREWARM_OFF || T3 || !window.THREE || !THREE.OrbitControls) return;
  idle3D(() => {
    if (T3 || ui.view3d) return;
    try { init3D(); } catch (_) { return; }  // WebGL yoksa WebGLRenderer hata verir: sessizce vazgeç
    idle3D(() => {
      if (!T3 || ui.view3d || T3.warm) return;
      try {
        build3D(false);                                // önbelleği (malzeme, doku, birim geometri) doldurur
        idle3D(() => {
          if (!T3 || ui.view3d) return;
          try { T3.r.compile(T3.scene, T3.cam); T3.warm = true; } catch (_) {} // shader programları önceden derlenir
          flush3DLater();
        });
      } catch (_) {}
    });
  });
}

/* ---------- Sinematik giriş ----------
   #intro (index.html + style.css): ızgara ve sinema bantları sayfa boyanır boyanmaz görünür (yükleme perdesi).
   Plan çizimi ve başlık CSS'te duraklatılmıştır; introPlay() açılışın ağır ilk çizimi bittikten sonra .go ile başlatır.
   stroke-dashoffset animasyonu ana iş parçacığında çalışır: app.js'in yürütülmesi, ilk render ve 3B ön ısıtma
   çizimin ortasına denk gelince plan donup sıçrıyordu. Bu yüzden ağır işler önce, çizim sonra; 3B ön ısıtma da
   introAfter() ile giriş bitince başlar. Çıkış zamanı .go'dan sayılır (ilk ziyarette CDN geç gelse de kesilmez).
   Sekme oturumunda bir kez tam oynar (sessionStorage 'fp_intro'); sonraki yüklemelerde, ?intro=off ile ve
   azaltılmış hareket tercihinde hemen kaybolur. Tık / tuş atlatır ve o olay uygulamaya geçmez (altta şablon seçici
   olabilir). Bitince öğe DOM'dan kaldırılır: sıcak yollara hiçbir maliyeti yok. */
const INTRO_OFF = /[?&]intro=off\b/.test(location.search);
const INTRO_HOLD = 1900;   // ms, .go'dan: plan çizilir, başlık oturur
const intro = { el: null, done: true, calm: true, timer: 0, after: [] };
function introAfter(fn) { if (intro.done) fn(); else intro.after.push(fn); }
function introFinish() {
  const el = intro.el; if (intro.done || !el) return; intro.done = true; clearTimeout(intro.timer);
  window.removeEventListener('keydown', introSwallow, true);
  el.removeEventListener('pointerdown', introSwallow);
  el.classList.add('out'); if (intro.calm) el.classList.add('quick');
  if (!intro.calm) {
    document.body.classList.add('intro-enter');
    setTimeout(() => document.body.classList.remove('intro-enter'), 1100);
  }
  setTimeout(() => el.remove(), intro.calm ? 200 : 650);
  // ağır işler (3B ön ısıtma) panellerin girişi bittikten sonra
  const fns = intro.after.splice(0); setTimeout(() => fns.forEach(f => f()), intro.calm ? 0 : 1200);
}
function introSwallow(e) { e.preventDefault(); e.stopPropagation(); introFinish(); }
function introBoot() {
  const el = $('#intro'); if (!el) return;
  let seen = false; try { seen = !!sessionStorage.getItem('fp_intro'); sessionStorage.setItem('fp_intro', '1'); } catch (_) {}
  Object.assign(intro, { el, done: false, calm: INTRO_OFF || seen || matchMedia('(prefers-reduced-motion: reduce)').matches });
  $('#introName').textContent = L('Kat Planı', 'Floor Planner');
  $('#introSub').textContent = L('2B · 3B kat planı çizici', '2D · 3D floor planner');
  $('#introSkip').textContent = L('Geçmek için tıklayın', 'Click to skip');
  if (intro.calm) { introFinish(); return; }
  window.addEventListener('keydown', introSwallow, true);
  el.addEventListener('pointerdown', introSwallow);
}
// açılışın ağır kısmı (proje yükleme + ilk render) bitti: çizimi başlat, kesintisiz oynasın
function introPlay() {
  if (intro.done || !intro.el) return;
  intro.el.classList.add('go');
  intro.timer = setTimeout(introFinish, INTRO_HOLD);
}

applyLangUI();
introBoot();
(async () => {
  await migrateLegacyStorage();
  let saved = null, dbOk = true;
  try { saved = await dbGet('state', 'auto'); } catch (e) { dbOk = false; }
  if (!saved) { try { saved = JSON.parse(localStorage.getItem('fp_auto') || 'null'); } catch (e) { } }
  if (saved && saved.floors) { loadProject(saved); translateDefaultNames(); refresh(); }
  else { P = newProject(); loadProject(P); templatesModal(); }
  try { restoreTabs(await dbGet('state', 'tabs')); } catch (e) { }
  syncBoot();              // pencereler arası kanal, Google Drive oturumu, #fp / #fpd paylaşım linki
  setTimeout(() => { fit(); introPlay(); }, 50); // giriş çizimi ilk render bittikten sonra başlar
  aiBridgeBoot();          // connect to a running local bridge, if any
  presenceBoot();          // canlı kullanıcı sayısı göstergesi (ayarlıysa)
  collabBoot();            // canlı birlikte düzenleme (oda bağlantısı varsa)
  introAfter(prewarm3D);   // 3B'yi boşta hazırla: ilk 3B düğmesi bekletmesin (#106)
  swBoot();                // uygulama olarak yükleme + çevrimdışı (#203)
  // Depolama engelliyse uygulama bellekte çalışır; bunu bir kez söyle (#188)
  if (!dbOk && !localStorage.ok) setTimeout(() => toast(L('Tarayıcı depolaması engelli: çalışmanız bu sekmede kalır, kaydedilmez. Saklamak için ⬇ JSON indirin.', 'Browser storage is blocked: your work stays in this tab and is not saved. Use ⬇ JSON to keep a copy.')), 900);
})();
