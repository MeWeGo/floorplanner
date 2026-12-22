'use strict';

/* ---------- Modal ---------- */
/* ---------- Uygulama içi soru pencereleri (#196) ve erişilebilir pencereler (#195) ----------
   askText / askConfirm tarayıcının prompt() / confirm() penceresinin yerine geçer: temaya uyar, iki dillidir,
   Enter onaylar, Esc / İptal / arka plan hiçbir şey değiştirmeden kapatır, odak pencerenin içinde kalır ve kapanınca
   açan düğmeye döner. Söz (Promise) döndürür: askText → metin | null, askConfirm → true | false (İptal) | null (Esc).
   Açık bir #modal'ın üstünde ayrı bir katmanda (#askbg) açılır, alttaki pencereye dokunmaz. */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
const focusablesIn = root => [...root.querySelectorAll(FOCUSABLE)].filter(el => !el.closest('[hidden]') && el.getClientRects().length);
function trapTab(e, root) {
  if (e.key !== 'Tab') return;
  const f = focusablesIn(root); if (!f.length) { e.preventDefault(); return; }
  const i = f.indexOf(document.activeElement);
  if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
}
let askOpen = null;
function askDialog(o) {
  return new Promise(res => {
    if (askOpen) askOpen.done(null);
    const opener = document.activeElement;
    let bg = $('#askbg'); if (!bg) { bg = document.createElement('div'); bg.id = 'askbg'; document.body.appendChild(bg); }
    bg.innerHTML = `<div id="ask" role="${o.input ? 'dialog' : 'alertdialog'}" aria-modal="true" aria-labelledby="askT"${o.msg ? ' aria-describedby="askM"' : ''}>
      <h3 id="askT">${esc(o.title)}</h3>${o.msg ? `<p id="askM">${esc(o.msg)}</p>` : ''}
      ${o.input ? `<input id="askI" type="text" autocomplete="off" spellcheck="false" value="${esc(o.def == null ? '' : o.def)}"${o.list ? ' list="askL"' : ''}${o.inputmode ? ` inputmode="${o.inputmode}"` : ''} aria-labelledby="askT"${o.msg ? ' aria-describedby="askM askE"' : ' aria-describedby="askE"'}>${o.list ? `<datalist id="askL">${o.list.map(v => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}<p id="askE" class="ask-err" role="alert"></p>` : ''}
      <div class="ask-btns"><button type="button" class="btn" data-ask="no">${esc(o.cancel || L('İptal', 'Cancel'))}</button><button type="button" class="btn ${o.danger ? 'danger' : 'primary'}" data-ask="ok">${esc(o.ok || L('Tamam', 'OK'))}</button></div>
    </div>`;
    bg.style.display = 'flex';
    const box = bg.firstElementChild, inp = box.querySelector('#askI');
    const key = e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(null); }
      else if (e.key === 'Enter' && !(e.target.dataset && e.target.dataset.ask === 'no') && !e.isComposing) { e.preventDefault(); ok(); }
      else trapTab(e, box);
    };
    const done = v => {
      if (!askOpen || askOpen.res !== res) return;
      askOpen = null; document.removeEventListener('keydown', key, true);
      bg.style.display = 'none'; bg.innerHTML = '';
      try { if (opener && opener.focus && document.contains(opener)) opener.focus({ preventScroll: true }); } catch (e) { }
      res(v);
    };
    const ok = () => {
      if (!inp) return done(true);
      const er = o.validate ? o.validate(inp.value) : '';
      if (er) { box.querySelector('#askE').textContent = er; inp.setAttribute('aria-invalid', 'true'); inp.focus(); return; }
      done(inp.value);
    };
    document.addEventListener('keydown', key, true);
    box.addEventListener('click', e => { const b = e.target.closest('[data-ask]'); if (b) { if (b.dataset.ask === 'ok') ok(); else done(o.input ? null : false); } });
    bg.onmousedown = e => { if (e.target === bg) done(null); };
    askOpen = { res, done };
    (inp || box.querySelector('[data-ask="ok"]')).focus();
    if (inp) inp.select();
  });
}
// metin sorar: onaylanınca metin, vazgeçilince null. opts: { msg, ok, validate(v) → hata metni | '', list, inputmode }
const askText = (title, def = '', opts = {}) => askDialog({ ...opts, title, def, input: true });
// onay sorar: true = onay düğmesi, false = İptal / ikinci seçenek, null = Esc / arka plan. opts: { title, ok, cancel, danger }
const askConfirm = (msg, opts = {}) => askDialog({ ...opts, title: opts.title || L('Emin misiniz?', 'Are you sure?'), msg });
const askNumber = (title, def, opts = {}) => askText(title, def, { inputmode: 'decimal', validate: v => (parseFloat(String(v).replace(',', '.')) > 0 ? '' : L('Sıfırdan büyük bir sayı girin', 'Enter a number greater than zero')), ...opts });
/* #195: #modal bir iletişim penceresidir (role, aria-modal, başlığıyla adlandırılır). Açılınca odak içine girer, Tab
   pencerede döner, Esc kapatır (bir giriş alanındayken de), kapanınca odak pencereyi açan düğmeye döner. Yeniden
   çizimde (aynı pencere yeni içerikle) açan düğme korunur. */
let modalOpener = null;
function openModal(html, kind = null) {
  const m = $('#modal'), bg = $('#modalbg');
  if (bg.style.display !== 'flex') modalOpener = document.activeElement;
  ui.modal = kind; m.innerHTML = html; bg.style.display = 'flex';
  m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.tabIndex = -1;
  const h = m.querySelector('h2, h3');
  if (h) { if (!h.id) h.id = 'modalT'; m.setAttribute('aria-labelledby', h.id); } else m.removeAttribute('aria-labelledby');
  m.querySelectorAll('[data-close]:not([aria-label])').forEach(b => b.setAttribute('aria-label', L('Kapat', 'Close')));
  a11yLabels(m);
  if (!m.contains(document.activeElement)) m.focus({ preventScroll: true });
}
function modalRestoreFocus() {
  const o = modalOpener; modalOpener = null;
  try { if (o && o.focus && document.contains(o) && o !== document.body) o.focus({ preventScroll: true }); } catch (e) { }
}
function closeModal() {
  if (ui.modal === 'tex' && ui.txStudio) { ui.txStudio = null; ui.modal = 'parts'; $('#modalbg').style.display = 'none'; pbRedraw(); return; }
  const wasStudio = ui.modal === 'studio';
  ui.txWall = 0; if (ui.modal === 'parts') fsClose();
  if (ui.modal === 'arch') { $('#modal').classList.remove('arch-modal'); if (ui.arch) { ui.arch.drag = null; ui.arch.tool = 'select'; } }
  ui.modal = null; $('#modalbg').style.display = 'none';
  if (wasStudio && ui.view3d && T3 && ui.cut3d) { T3.cutDirty = true; req3D(); }
  modalRestoreFocus();
}
$('#modal').addEventListener('keydown', e => { if (e.key === 'Tab') trapTab(e, $('#modal')); });
$('#modalbg').addEventListener('mousedown', e => { if (e.target.id === 'modalbg') closeModal(); });
$('#modal').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeModal(); });
/* ---------- AI (MCP) help: copy-ready prompt for the user's agent ---------- */
function copyText(text) {
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true, fallback);
    }
  } catch (e) { }
  return Promise.resolve(fallback());
}
function aiSetupPrompt() {
  return isEN()
    ? 'Set up live editing for my floor planner so you can change my plan directly:\n1. In the project folder, run the bridge in the background and keep it running — do not close it. If you are OpenCode, start it with wake enabled so requests I type in the app start a turn for you: "FP_WAKE=1 node mcp/bridge.js" (Windows PowerShell: "$env:FP_WAKE=\'1\'; node mcp/bridge.js"). Any other agent runs plain "node mcp/bridge.js" — then I will ask you to check the queue.\n2. Tell me when it is running; my floor planner page (https://mewego.github.io/floorplanner/ or the local copy) connects to it automatically.\n3. Then call pull_from_browser to read my current plan. Apply every change with push_to_browser — it appears in my open tab and is saved automatically. Read anything I type in the app panel with get_user_requests (ack them with ack_user_requests).'
    : 'Kat planımı doğrudan düzenleyebilmen için canlı köprüyü kur:\n1. Proje klasöründe köprüyü arka planda çalıştır ve açık bırak — kapatma. OpenCode kullanıyorsan uyandırma açık başlat, böylece uygulamaya yazdığım istekler senin için bir tur başlatır: "FP_WAKE=1 node mcp/bridge.js" (Windows PowerShell: "$env:FP_WAKE=\'1\'; node mcp/bridge.js"). Başka bir ajan kullanıyorsan "node mcp/bridge.js" yeterli — o zaman kuyruğu kontrol etmeni ben söylerim.\n2. Çalıştığını bana söyle; kat planı sayfam (https://mewego.github.io/floorplanner/ veya yerel kopya) ona kendiliğinden bağlanır.\n3. Sonra pull_from_browser ile güncel planımı oku. Her değişikliği push_to_browser ile uygula — açık sekmemde görünür ve otomatik kaydedilir. Uygulama panelinde yazdıklarımı get_user_requests ile oku (işleyince ack_user_requests ile kapat).';
}
/* ---------- İlk açılış turu (#197) ----------
   Yeni bir tarayıcıda şablon (ya da boş proje) seçilince beş adım: duvar çiz, oda yap, kapı ekle, mobilya koy, 3B'ye bak.
   Her adım gerçek düğmeyi halkayla gösterir ve iş yapılınca (commit / 3B açılınca tourCheck) kendiliğinden ilerler;
   "Atla" turu kapatır ve bir daha kendiliğinden açmaz (localStorage['fp_tour'] = skip | done), Yardım'daki düğme yeniden
   başlatır. Kutucuk modal değildir: çizim, klavye ve dokunmatik çalışmaya devam eder. Hiçbir şey P'ye yazılmaz. */
const TOUR_STEPS = [
  { t: ['Duvar çizin', 'Draw walls'], d: ['🧱 Duvar aracını seçin, köşeleri tıklayarak duvar çizin. Bitirmek için Esc ya da çift tık.', 'Pick the 🧱 Wall tool and click to place the corners. Press Esc or double-click to finish.'], at: ['#tools [data-tool="wall"]'], n: f => f.walls.length },
  { t: ['Oda yapın', 'Make a room'], d: ['🏠 Oda algıla aracını seçin ve duvarların içine tıklayın: alanı ve adı olan bir oda oluşur.', 'Pick 🏠 Auto Room and click inside the walls: you get a room with its area and name.'], at: ['#tools [data-tool="room"]'], n: f => f.rooms.length },
  { t: ['Kapı ekleyin', 'Add a door'], d: ['🚪 Kapı aracını seçin ve bir duvarın üstüne tıklayın.', 'Pick the 🚪 Door tool and click on a wall.'], at: ['#tools [data-tool="door"]'], n: f => f.ops.length },
  { t: ['Mobilya koyun', 'Place furniture'], d: ['Kütüphaneden bir eşya seçip plana tıklayın (R döndürür).', 'Pick an item in the library and click in the plan (R turns it).'], at: ['#lib', '#bLib', '#tools [data-tool="furn"]'], n: f => f.furn.length },
  { t: ['3B olarak görün', 'See it in 3D'], d: ['3B düğmesine basın; sürükleyerek döndürün, 👁 ile içinde gezin.', 'Press 3D; drag to orbit, use 👁 to walk inside.'], at: ['#b3d'], v3d: true },
];
const TOUR_OFF = /[?&]tour=off\b/.test(location.search); // test tarayıcısı: tur kendiliğinden açılmaz
const tourSeen = () => TOUR_OFF || !!localStorage.getItem('fp_tour');
let tour = null;
function tourTarget(st) { for (const s of st.at) { const el = document.querySelector(s); if (el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden') return el; } return null; }
function startTour(force) {
  if (!force && tourSeen()) return;
  tour = { i: 0, base: 0, tick: 0 }; tourStep(0);
  tour.tick = setInterval(tourPlace, 500); // araç çubuğu kayınca / pencere boyutu değişince yer tutsun
  window.addEventListener('resize', tourPlace);
}
function endTour(how) {
  if (!tour) return;
  clearInterval(tour.tick); window.removeEventListener('resize', tourPlace); tour = null;
  localStorage.setItem('fp_tour', how || 'done');
  $('#tourBox')?.remove(); $('#tourRing')?.remove();
}
function tourStep(i) {
  if (!tour) return;
  tour.i = i;
  if (i >= TOUR_STEPS.length) { tourDone(); return; }
  const st = TOUR_STEPS[i]; tour.base = st.n ? st.n(F()) : 0;
  let box = $('#tourBox');
  if (!box) {
    box = document.createElement('div'); box.id = 'tourBox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-live', 'polite'); box.setAttribute('aria-labelledby', 'tourT');
    document.body.appendChild(box);
    box.addEventListener('click', e => { const b = e.target.closest('[data-tour]'); if (!b) return; if (b.dataset.tour === 'skip') endTour('skip'); else if (b.dataset.tour === 'next') tourStep(tour.i + 1); else endTour('done'); });
  }
  box.innerHTML = `<div class="tour-n">${L('Adım', 'Step')} ${i + 1} / ${TOUR_STEPS.length}</div><h4 id="tourT">${L(...st.t)}</h4><p>${L(...st.d)}</p>
    <div class="tour-btns"><button type="button" class="btn sm" data-tour="skip">${L('Turu atla', 'Skip tour')}</button><button type="button" class="btn sm" data-tour="next">${L('Sonraki ›', 'Next ›')}</button></div>`;
  tourPlace();
}
function tourDone() {
  const box = $('#tourBox'); if (!box) return;
  $('#tourRing')?.remove();
  box.innerHTML = `<h4 id="tourT">🎉 ${L('Hazırsınız', 'You are all set')}</h4><p>${L('Kalanı ❓ Yardım’da: kısayollar, dışa aktarma ve daha fazlası. Turu oradan yeniden açabilirsiniz.', 'The rest is in ❓ Help: shortcuts, exports and more. You can restart the tour from there.')}</p><div class="tour-btns"><button type="button" class="btn sm primary" data-tour="end">${L('Tamam', 'OK')}</button></div>`;
  box.style.left = Math.max(16, (innerWidth - box.offsetWidth) / 2) + 'px'; box.style.top = Math.max(16, innerHeight / 2 - box.offsetHeight / 2) + 'px';
  localStorage.setItem('fp_tour', 'done');
}
function tourPlace() {
  if (!tour || tour.i >= TOUR_STEPS.length) return;
  const box = $('#tourBox'), el = tourTarget(TOUR_STEPS[tour.i]); if (!box) return;
  let ring = $('#tourRing'); if (!ring) { ring = document.createElement('div'); ring.id = 'tourRing'; document.body.appendChild(ring); }
  if (!el) { ring.hidden = true; box.style.left = '16px'; box.style.top = Math.max(16, innerHeight - box.offsetHeight - 70) + 'px'; return; }
  const r = el.getBoundingClientRect(), pad = 4;
  ring.hidden = false; Object.assign(ring.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  const bw = box.offsetWidth, bh = box.offsetHeight, gap = 12;
  // sağına sığarsa sağına, yoksa altına, yoksa üstüne; ekrandan taşmaz (telefon dahil)
  let x = r.right + gap, y = r.top;
  if (x + bw > innerWidth - 8) { x = r.left; y = r.bottom + gap; if (y + bh > innerHeight - 8) y = r.top - bh - gap; }
  box.style.left = clamp(x, 8, Math.max(8, innerWidth - bw - 8)) + 'px'; box.style.top = clamp(y, 8, Math.max(8, innerHeight - bh - 8)) + 'px';
}
// iş yapıldıysa sonraki adıma geç: commit() ve 3B açılışı çağırır
function tourCheck() {
  if (!tour || tour.i >= TOUR_STEPS.length) return;
  const st = TOUR_STEPS[tour.i];
  if (st.v3d ? ui.view3d : st.n(F()) > tour.base) setTimeout(() => tour && tourStep(tour.i + 1), 250);
}
$('#modal').addEventListener('click', e => { if (e.target.closest('#helpTour')) { closeModal(); startTour(true); } }); // #197: Yardım'dan turu yeniden başlat
function helpModal() {
  const rows = isEN() ? [
    [':', 'Command line: run any tool or action by name (English or Turkish), shortcut keys shown'],
    ['J', 'Toggle 2D Outline / CAD wireframe view (hollow walls, unfilled furniture CAD blocks)'],
    ['V / H', 'Select / Pan (hold Space for temporary pan)'],
    ['W', 'Draw wall (type number + Enter: exact length in cm)'],
    ['Q', 'Draw railing (balcony, terrace, stair opening; style in the panel)'],
    ['R', 'Rect room (draws 4 walls + room)'],
    ['O', 'Auto-detect room inside enclosed walls'],
    ['P', 'Draw custom polygon room'],
    ['K', 'Slab: draw a balcony / terrace floor without walls (click corners or drag a rectangle)'],
    ['Y', 'Void: cut a stairwell / shaft / atrium through the floor slab'],
    ['S', 'Shapes: triangle / quad / N-gon / ellipse / freeform — draw as wall outlines or name & save as custom library items'],
    ['D / N', 'Place Door / Window'],
    ['F', 'Open Furniture library'],
    ['M', 'Add Dimension line'],
    ['T', 'Add Text label'],
    ['💬 Comment', 'Leave a note on the plan: reply, mark as resolved; everyone in a live room sees it; never printed'],
    ['✅ Plan check', 'Side panel, nothing selected: blocked doors, rooms without a door, tight passages; click a row to go there'],
    ['🎥 (3D): tour video', 'Turn around the building, room by room, or record while you move'],
    ['📦 GLB', '⬇ Download ▸ GLB saves the 3D model; open or drop a .glb / .gltf file to add it as furniture'],
    ['B', 'Pen: freehand sketch on the plan (drag to draw, release to finish)'],
    ['U', 'Draft: 2D-only line, polyline, rectangle, circle and arc with snapping; type a length / radius + Enter (never shown in 3D)'],
    ['E', 'Eraser (click object to delete)'],
    ['X', 'Trim (click the overhanging part of a crossing wall)'],
    ['I', 'Mirror the selection about an axis (click two points)'],
    ['L', 'Section line (click both ends) → 3D cutaway / 2D section drawing'],
    ['Z', 'Axis (click both ends): named 1, 2, 3 / A, B, C bubbles; walls snap to crossings; ⊞ axis grid in the panel'],
    ['A', 'Attach walls to a sloped surface: click a roof or tilted item, then the walls'],
    ['Shift+H / Shift+V', 'Flip the selection horizontally / vertically'],
    ['Ctrl+click', 'Select the object underneath (repeat to go deeper)'],
    ['Right-click', 'List the objects under the cursor + layer order'],
    ['Ctrl+] / Ctrl+[', 'Bring forward / send backward (+Shift: to front / to back)'],
    ['C', 'Calibrate background image scale'],
    ['G', 'Toggle grid & endpoint snap'],
    ['Shift', 'Hold to disable snap • multi-select in Select mode'],
    ['[ ]', 'Rotate selection by 15° (multi-selections turn as one rigid layout)'],
    ['R (while placing)', 'Rotate furniture 90° / flip door hinge'],
    ['S (while placing)', 'Flip door swing direction'],
    ['Arrow keys', 'Nudge selection / background image by 1 cm (Shift: 10 cm)'],
    ['WASD / Q / E (3D)', 'Walk around in 3D view (Q/E: down/up, Shift: faster)'],
    ['💡 Lights', 'Lighting category: ceiling, pendant, chandelier, spots, sconce, floor / table lamps, LED strip, outdoor lights • panel: on / off, Dim / Normal / Bright (lumens), warm / neutral / cool or custom colour • ceiling lights follow the storey height • room panel: All on / All off • 3D: click a lamp to switch it (Alt+click selects)'],
    ['🌙 (3D): night', 'Night sky, moonlight and the lamps on (live realistic view) • rooms without a lamp get a soft automatic light • F in walk mode: flashlight • 🌙 again: back to day • Render studio: Night atmosphere, Dusk exterior / Night interior presets, renders with more lights, lamp shadows and glow'],
    ['👁 (3D): walk mode', 'Walk through at eye level: WASD / arrows walk, Shift runs, drag to look around, walls block, open doors and arches let you through, click a door to open it • Esc: back to the orbit camera'],
    ['Ctrl+Z / Ctrl+Y (3D)', 'Undo / redo while staying in the 3D view (Del also works there; Ctrl+A / C / V / D / G / S too)'],
    ['3D: click / drag furniture', 'Select & highlight • drag to move on the floor (Shift: no grid snap) • resize via the side panel'],
    ['Wall type: Curtain Wall', 'Select a wall → Wall Type → 🪟 Curtain Wall: glass facade with aluminum frame in 2D & 3D'],
    ['3D: Floor selector', 'Menu at the top-left of the 3D view — show all floors stacked, or isolate one floor at ground level'],
    ['3D: 🎬 render', 'Render the current 3D view to a high-resolution PNG — studio backdrop, no CAD outlines, anti-aliased (Shift-click: quick capture of what is on screen). The top-bar 🖼 PNG does the same while in 3D'],
    ['Ctrl+C/V/D', 'Copy / Paste (exact XY on another floor) / Duplicate'],
    ['Ctrl+Shift+V', 'Paste in place (exact original XY coordinates on any floor)'],
    ['Ctrl+Z / Ctrl+Y', 'Undo / Redo'],
    ['Ctrl+A', 'Select all on current floor'],
    ['Ctrl+S', 'Save project to browser (IndexedDB)'],
    ['📂 Open: IFC', 'Import a Revit / ArchiCAD / BIM model: export it as IFC (Revit: File ▸ Export ▸ IFC) and open the .ifc or drop it on the canvas — floors, walls, doors & windows, rooms and slabs come in; furniture, roofs and stairs do not'],
    ['Del', 'Delete selected objects'],
    ['0 / + / −', 'Fit to screen / Zoom in / Zoom out'],
    ['Double-click', 'Rename room or edit text'],
    ['Click door', 'Open / close door (90°)'],
    ['Click room / group', 'Cycle saved layouts (1a → 1b → 1c)'],
    ['Alt + drag wall', 'Move wall without pulling connected walls'],
    ['Drag a room', 'Room + furniture & texts inside move together (single room)'],
    ['Ctrl+G / Ctrl+Shift+G', 'Group / ungroup selected objects'],
  ] : [
    [':', 'Komut satırı: araç ya da eylemi adıyla çalıştır (Türkçe veya İngilizce), kısayolları gösterir'],
    ['J', '2B Çizgisel / AutoCAD görünümünü aç/kapa (içi boş duvarlar, dolgusuz CAD blokları)'],
    ['V / H', 'Seç / Kaydır (Boşluk basılı: geçici kaydır)'],
    ['W', 'Duvar çiz (rakam + Enter: tam uzunluk)'],
    ['Q', 'Korkuluk çiz (balkon, teras, merdiven boşluğu; stil panelden)'],
    ['R', 'Oda (dikdörtgen duvar)'],
    ['O', 'Kapalı alandan oda algıla'],
    ['P', 'Çokgen oda çiz'],
    ['K', 'Döşeme: duvarsız balkon / teras döşemesi çiz (köşelere tıkla ya da dikdörtgen sürükle)'],
    ['Y', 'Boşluk: döşemede merdiven boşluğu / şaft / galeri aç'],
    ['S', 'Şekiller: üçgen / dörtgen / N-gen / elips / serbest — duvar silüesi çizer ya da adlandırıp kütüphaneye kaydeder'],
    ['D / N', 'Kapı / Pencere'],
    ['F', 'Mobilya kütüphanesi'],
    ['M', 'Ölçü ekle'],
    ['T', 'Metin'],
    ['💬 Yorum', 'Plana not bırak: yanıtla, çözüldü işaretle; canlı odadaki herkes görür; çıktılara girmez'],
    ['✅ Plan kontrolü', 'Yan panel, seçim yokken: önü kapalı kapı, girişi olmayan oda, dar geçiş; satıra tıkla, yerini göster'],
    ['🎥 (3B): gezinti videosu', 'Çevresinde dön, oda oda gez ya da kendin gezerken kaydet'],
    ['📦 GLB', '⬇ İndir ▸ GLB 3B modeli kaydeder; .glb / .gltf dosyasını aç ya da bırak: eşya olarak eklenir'],
    ['B', 'Kalem: plana serbest elle çizim (sürükle, bırak tamamlar)'],
    ['U', 'Çizim: yalnızca 2B çizgi, çoklu çizgi, dikdörtgen, daire ve yay; yakalama ile, uzunluk / yarıçap yaz + Enter (3B görünümde yer almaz)'],
    ['E', 'Sil'],
    ['X', 'Kırp (kesişen duvarın taşan ucuna tıkla)'],
    ['I', 'Seçimi bir eksene göre aynala (iki noktaya tıkla)'],
    ['L', 'Kesit çizgisi (iki uca tıkla) → 3B kesit / 2B kesit çizimi'],
    ['Z', 'Aks (iki uca tıkla): 1, 2, 3 / A, B, C balonları; duvarlar kesişimlere yakalanır; panelde ⊞ aks ızgarası'],
    ['A', 'Duvarları eğimli yüzeye bağla: çatıya ya da eğik öğeye, sonra duvarlara tıkla'],
    ['Shift+H / Shift+V', 'Seçimi yatay / dikey aynala'],
    ['Ctrl+tık', 'Alttaki nesneyi seç (tekrarla: daha alttaki)'],
    ['Sağ tık', 'İmlecin altındaki nesneler + katman sırası'],
    ['Ctrl+] / Ctrl+[', 'Bir öne / bir arkaya (+Shift: en öne / en arkaya)'],
    ['C', 'Arka plan ölçekle'],
    ['G', 'Yakalamayı aç/kapa'],
    ['Shift', 'Basılıyken yakalama kapalı • seçimde çoklu seçim'],
    ['[ ]', 'Seçimi 15° döndür (çoklu seçimler tek parça düzen olarak döner)'],
    ['R (yerleştirirken)', 'Mobilyayı döndür / kapı menteşesini çevir'],
    ['S (yerleştirirken)', 'Kapı açılış yönünü çevir'],
    ['Ok tuşları', 'Seçileni / arka plan görselini 1 cm kaydır (Shift: 10 cm)'],
    ['WASD / Q / E (3B)', '3B görünümde gezin (Q/E: alçal/yüksel, Shift: hızlı)'],
    ['💡 Işıklar', 'Aydınlatma kategorisi: tavan, sarkıt, avize, spotlar, aplik, lambader / masa lambası, LED şerit, dış mekân ışıkları • panel: aç / kapa, Loş / Normal / Parlak (lümen), sıcak / nötr / soğuk ya da özel renk • tavan lambaları kat yüksekliğini izler • oda paneli: Hepsini aç / kapat • 3B: lambaya tıklayınca aç / kapa (Alt+tık seçer)'],
    ['🌙 (3B): gece', 'Gece gökyüzü, ay ışığı ve yanan lambalar (canlı gerçekçi görünüm) • lambası olmayan odalara yumuşak otomatik ışık • yürürken F: el feneri • 🌙 tekrar: gündüz • Render stüdyosu: Gece atmosferi, Alacakaranlık (dış) / Gece (iç) hazır ayarları; render daha çok ışık, lamba gölgesi ve ışık taşmasıyla'],
    ['👁 (3B): yürüme modu', 'Göz hizasında gezin: WASD / oklar yürür, Shift koşar, sürükleyerek etrafa bakın; duvarlar durdurur, açık kapı ve kemerlerden geçilir, kapıya tıklayınca açılır • Esc: yörünge kamerasına dön'],
    ['Ctrl+Z / Ctrl+Y (3B)', '3B görünümden çıkmadan geri al / yinele (Del de çalışır; Ctrl+A / C / V / D / G / S dahil)'],
    ['3B: mobilyaya tıkla / sürükle', 'Seç & vurgula • zeminde sürükle (Shift: ızgara yok) • boyutu sağ panelden değiştir'],
    ['Duvar tipi: Cam Cephe', 'Duvar seç → Duvar Tipi → 🪟 Cam Cephe: 2B ve 3B içinde alüminyum çerçeveli cam cephe'],
    ['3B: Kat seçici', '3B görünümün sol üstündeki menü — tüm katlar üst üste ya da tek kat yer seviyesinde'],
    ['3B: 🎬 render', '3B görünümü yüksek çözünürlüklü PNG olarak render eder — stüdyo fonu, CAD çizgileri yok, kenarlar yumuşatılmış (Shift: ekrandaki görünümü hızlıca kaydeder). 3B açıkken üstteki 🖼 PNG de aynısını yapar'],
    ['Ctrl+C/V/D', 'Kopyala / Yapıştır (başka katta özgün X/Y konumu) / Çoğalt'],
    ['Ctrl+Shift+V', 'Yerine yapıştır (her katta özgün X/Y konumuna)'],
    ['Ctrl+Z / Ctrl+Y', 'Geri al / Yinele'],
    ['Ctrl+A', 'Tümünü seç'],
    ['Ctrl+S', 'Tarayıcıya kaydet'],
    ['📂 Aç: IFC', 'Revit / ArchiCAD / BIM modeli içe aktarın: IFC olarak dışa aktarın (Revit: Dosya ▸ Dışa aktar ▸ IFC) ve .ifc dosyasını açın ya da tuvale bırakın — katlar, duvarlar, kapı ve pencereler, odalar ve döşemeler gelir; mobilya, çatı ve merdivenler gelmez'],
    ['Del', 'Sil'],
    ['0 / + / −', 'Sığdır / Yakınlaştır / Uzaklaştır'],
    ['Çift tık', 'Oda / metin adını düzenle'],
    ['Kapıya tıkla', 'Kapıyı aç / kapat (90°)'],
    ['Oda / gruba tıkla', 'Kayıtlı düzenler arasında geç (1a → 1b → 1c)'],
    ['Alt + duvar sürükle', 'Bitişik duvarları çekmeden taşı'],
    ['Odayı sürükle', 'Oda + içindeki mobilya ve metinler birlikte taşınır (tek oda)'],
    ['Ctrl+G / Ctrl+Shift+G', 'Seçili nesneleri grupla / çöz'],
  ];
  const aiBlock = `<h3 style="margin:0 0 6px">${L('🤖 AI ile düzenleme', '🤖 Edit with AI')}</h3>
  <p class="muted" style="margin:0 0 8px">${L(
    'Yapay zekâ aracınız (OpenCode, Claude Desktop, Cursor…) planı doğrudan düzenleyebilir. Aşağıdaki istemi yapıştırın — köprüyü kendisi başlatır, bu sayfa da ona otomatik bağlanır. Sonra soldaki <b>AI</b> düğmesinden istek yazmanız yeterli.',
    'Your AI agent (OpenCode, Claude Desktop, Cursor…) can edit the plan directly. Paste the prompt below — it starts the bridge and this page connects to it automatically. After that, just type requests in the <b>AI</b> panel (bottom-left).'
  )}</p>
  <pre id="aiPromptText" style="margin:0 0 8px;padding:10px 12px;background:var(--panel2);border:1px solid var(--line);border-radius:4px;font:11.5px/1.55 var(--font-mono);white-space:pre-wrap;user-select:text">${esc(aiSetupPrompt())}</pre>
  <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 8px">
    <button class="btn sm" data-ai-prompt>${L('📋 Ajan istemini kopyala', '📋 Copy agent prompt')}</button>
    <span class="muted" id="aiPromptState"></span>
  </div>
  <p class="muted" style="margin:0 0 14px;opacity:.75">${L(
    'Bu yol ajan tarafında Node.js ve proje klasörünü gerektirir; planınız yine bu sekmede (kendi depolama alanınızda) kalır.',
    'This needs Node.js and the project folder on the agent side; your plan still stays in this tab (in your own storage).'
  )}</p>`;
  openModal(`<h2>${L('Kısayollar & İpuçları', 'Shortcuts & Tips')} <button class="btn sm" data-close>✕</button></h2>
  <div class="row" style="margin:0 0 12px"><button class="btn sm primary" data-act="tour" id="helpTour">▶ ${L('Rehberli turu başlat', 'Start the guided tour')}</button></div>
  ${aiBlock}
  <h3 style="margin:22px 0 8px">${L('Klavye kısayolları', 'Keyboard shortcuts')}</h3>
  <table class="kb">${rows.map(r => `<tr><td><kbd>${r[0]}</kbd></td><td>${r[1]}</td></tr>`).join('')}</table>
  <p class="muted">${L(
    'İpucu: Hızlı başlamak için <b>R</b> ile bir oda çiz, <b>D</b>/<b>N</b> ile kapı pencere ekle, <b>F</b> ile mobilyaları yerleştir. Mobilyalar duvara yaklaşınca otomatik yapışır ve döner. Üstteki <b>3B</b> düğmesi planı üç boyutlu gösterir.',
    'Tip: Press <b>R</b> to draw a rectangular room, <b>D</b>/<b>N</b> to add doors and windows, and <b>F</b> to place furniture. Furniture automatically snaps and aligns to nearby walls. Click <b>3D</b> in the top bar for an interactive 3D preview.'
  )}</p>`, 'help');
  const aiBtn = document.querySelector('#modal [data-ai-prompt]');
  if (aiBtn) aiBtn.onclick = async () => {
    if (!BRIDGE_OFF && !brgEs) { brgWant(); brgProbe(); } // #192: istem kopyalandı, köprü gelince bağlan
    const ok = await copyText(aiSetupPrompt());
    const st = document.getElementById('aiPromptState');
    if (st) st.textContent = ok
      ? L('Kopyalandı — aracınıza yapıştırın ✓', 'Copied — paste it into your agent ✓')
      : L('Kopyalanamadı — metni seçip elle kopyalayın', 'Copy failed — select the text and copy it manually');
  };
}
/* ---------- AI: photo/chat import prompt + dry-run check + live editing (mcp/bridge.js) ---------- */
function aiPlanPrompt() {
  const cat = CATALOG.map(c => `${c.id} (${c.en || c.name})`).join(', ');
  const example = {
    v: 2,
    name: 'Studio',
    wallT: 20,
    wallH: 270,
    floors: [{
      name: 'Ground Floor',
      walls: [
        { id: 'w1', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, t: 20, h: 270 },
        { id: 'w2', a: { x: 400, y: 0 }, b: { x: 400, y: 300 }, t: 20, h: 270 },
        { id: 'w3', a: { x: 400, y: 300 }, b: { x: 0, y: 300 }, t: 20, h: 270 },
        { id: 'w4', a: { x: 0, y: 300 }, b: { x: 0, y: 0 }, t: 20, h: 270 },
      ],
      ops: [
        { id: 'd1', wall: 'w3', d: 200, w: 90, h: 210, sill: 0, type: 'door', side: 1, flip: 0 },
        { id: 'win1', wall: 'w1', d: 200, w: 120, h: 120, sill: 90, type: 'window', side: 1, flip: 0 },
      ],
      rooms: [
        { id: 'r1', name: 'Living Room', pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] },
      ],
      furn: [
        { id: 'f1', type: 'sofa3', x: 200, y: 70, rot: 0, w: 210, d: 90 },
      ],
    }],
  };
  return [
    'Convert the floor plan in my attached photo/PDF (or my description below) into a Floor Planner JSON.',
    'Reply ONLY with one JSON object inside a fenced json code block — no prose outside the code block.',
    '',
    'Coordinate system & rules:',
    '- All coordinates and dimensions are in centimetres (cm).',
    '- Origin (0, 0) is top-left; X increases right, Y increases down.',
    '- Shared wall corners must meet at exact identical {x, y} coordinates.',
    '- Every id (walls, ops, rooms, furn) must be a short unique string.',
    '',
    'JSON schema (use only these fields):',
    '- Root: { v: 2, name, wallT, wallH, floors: [Floor, ...] }',
    '- Floor: { name, walls: [...], ops: [...], rooms: [...], furn: [...] }',
    '- Wall: { id, a: { x, y }, b: { x, y }, t, h }  (t = thickness, h = height; both > 0)',
    '- Opening (op): { id, wall, d, w, h, sill, type, side, flip }',
    '  - wall = id of a wall on the same floor',
    '  - d = distance in cm from wall end a to the opening centre (0 <= d <= wall length)',
    '  - type in: door | double | slide | arch | window',
    '  - side: 1 or -1 (door swing side), flip: 0 or 1 (hinge flip)',
    '- Room: { id, name, pts: [{ x, y }, ...] }  (at least 3 points)',
    '- Furniture: { id, type, x, y, rot, w, d }  (rot in degrees clockwise; type from the list below)',
    '',
    'Allowed furniture type ids: ' + cat,
    '',
    'Worked example (400 x 300 cm room with a door and a window):',
    '```json',
    JSON.stringify(example, null, 2),
    '```',
    '',
    `Label rooms and the project name in ${L('Turkish', 'English')}.`,
  ].join('\n');
}
// Yapay zekâdan gelen asgari JSON planını 2B ve 3B çizim için eksik alanlarla tamamlar
function hydrateAiPlan(plan) {
  if (!plan || !Array.isArray(plan.floors)) return plan;
  plan.v = plan.v || 2;
  plan.wallT = +plan.wallT > 0 ? +plan.wallT : 20;
  plan.wallH = +plan.wallH > 0 ? +plan.wallH : 270;
  plan.floors.forEach((f, idx) => {
    if (!f.id) f.id = uid();
    if (!f.name) f.name = L('Kat ', 'Floor ') + (idx + 1);
    for (const k in KINDS) f[k] = Array.isArray(f[k]) ? f[k] : [];
    const fh = +f.wallH > 0 ? +f.wallH : plan.wallH;
    for (const w of f.walls) {
      if (!w.id) w.id = uid();
      if (!(w.t > 0)) w.t = plan.wallT;
      if (!(w.h > 0)) w.h = fh;
    }
    const wallById = new Map(f.walls.map(w => [w.id, w]));
    for (const op of f.ops) {
      if (!op.id) op.id = uid();
      const host = wallById.get(op.wall);
      if (host) {
        const L0 = wallLen(host), ow = +op.w || 0;
        op.d = L0 >= ow ? clamp(+op.d || 0, ow / 2, L0 - ow / 2) : L0 / 2;
      }
      op.side = op.side === -1 ? -1 : 1;
      op.flip = op.flip ? 1 : 0;
      if (op.sill == null) op.sill = op.type === 'window' ? 90 : 0;
      if (op.h == null) op.h = op.type === 'window' ? 120 : 210;
      if (op.open == null) op.open = 0;
    }
    f.rooms.forEach((r, ri) => {
      if (!r.id) r.id = uid();
      if (!r.name) r.name = L('Oda ', 'Room ') + (ri + 1);
      if (!r.color) r.color = ROOMCOL[ri % ROOMCOL.length];
      if (!r.floor) r.floor = 'none';
    });
    f.furn = f.furn.map(o => {
      const def = typeof BYID !== 'undefined' && typeof o.type === 'string' && Object.prototype.hasOwnProperty.call(BYID, o.type) ? BYID[o.type] : null;
      if (def) {
        const base = mkFurn(def, o.x, o.y, o.rot || 0);
        Object.assign(base, o, { k: base.k, id: o.id || base.id });
        if (base.mount === 'ceil') base.elev = ceilElev(base, fh);
        return base;
      }
      if (!o.id) o.id = uid();
      if (!o.name) o.name = o.type || L('Kutu', 'Box');
      if (o.icon == null) o.icon = '';
      if (!o.k) o.k = 'rect';
      if (!(o.w > 0)) o.w = 60;
      if (!(o.d > 0)) o.d = 60;
      if (!(o.h > 0)) o.h = 80;
      if (!o.color) o.color = '#cbd5e1';
      if (o.rot == null) o.rot = 0;
      if (o.label == null) o.label = '';
      return o;
    });
  });
  return plan;
}
function renderAiCheckResult(box, res) {
  if (!box || !res) return;
  const ec = res.errors.length, wc = res.warnings.length;
  const sumCls = ec ? 'err' : wc ? 'warn' : 'ok';
  const sumTxt = !ec && !wc
    ? L('✓ 0 hata, 0 uyarı — içe aktarmaya hazır.', '✓ 0 errors, 0 warnings — ready to import.')
    : L(`${ec} hata, ${wc} uyarı`, `${ec} error(s), ${wc} warning(s)`);
  const row = (cls, it) => `<li class="${cls}"><code class="ai-check-path">${esc(it.path || '(root)')}</code>${esc(it.msg)}</li>`;
  const MAX_ROWS = 50;
  const all = res.errors.map(it => ['ai-check-err', it]).concat(res.warnings.map(it => ['ai-check-warn', it]));
  let rows = all.slice(0, MAX_ROWS).map(([cls, it]) => row(cls, it)).join('');
  const more = all.length - MAX_ROWS;
  if (more > 0) rows += `<li class="ai-check-more muted">${esc(L(`+${more} daha`, `+${more} more`))}</li>`;
  box.innerHTML = `<p class="ai-check-sum ${sumCls}">${esc(sumTxt)}</p>${rows ? `<ul class="ai-check-list">${rows}</ul>` : ''}`;
}
function aiModal() {
  openModal(`<h2>${L('🤖 AI ile düzenle', '🤖 Edit with AI')} <button class="btn sm" data-close>✕</button></h2>
  <section class="ai-sec">
    <h3>${L('📷 Herhangi bir yapay zekâ sohbetiyle fotoğraftan plan', '📷 Plan from a photo with any AI chatbot')}</h3>
    <p class="muted" style="margin:0 0 8px">${L(
      'ChatGPT, Gemini, Claude gibi bir sohbete kat planı fotoğrafı veya PDF ekleyip istemi yapıştırın; gelen JSON yanıtını aşağıya yapıştırıp denetleyin (API anahtarı veya bağlantı gerekmez).',
      'Attach a floor plan photo or PDF in any AI chat (ChatGPT, Gemini, Claude…), paste the prompt, then paste the JSON reply below to check and import (no API key or network needed).'
    )}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 8px">
      <button type="button" class="btn" id="aiPlanCopy">${L('📋 Yapay zekâ istemini kopyala', '📋 Copy AI prompt')}</button>
      <span class="muted" id="aiPlanCopyState"></span>
    </div>
    <pre id="aiPlanPromptText" style="display:none;margin:0 0 8px;padding:10px 12px;background:var(--panel2);border:1px solid var(--line);border-radius:4px;font:11.5px/1.55 var(--font-mono);white-space:pre-wrap;max-height:140px;overflow:auto">${esc(aiPlanPrompt())}</pre>
    <textarea id="aiPlanInput" class="ai-plan-ta" rows="6" spellcheck="false" aria-label="${esc(L('Yapay zekâ yanıtını buraya yapıştırın', 'Paste the AI answer here'))}" placeholder="${esc(L('Yapay zekâ yanıtını buraya yapıştırın', 'Paste the AI answer here'))}"></textarea>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button type="button" class="btn" id="aiPlanCheck">${L('Denetle', 'Check')}</button>
      <button type="button" class="btn primary" id="aiPlanImport" disabled>${L('Yeni sekme olarak içe aktar', 'Import as new tab')}</button>
    </div>
    <div id="aiPlanResult" class="ai-check-res" aria-live="polite"></div>
  </section>
  <section class="ai-sec">
    <h3>${L('🔌 Yapay zekâ ajanıyla canlı düzenleme (MCP)', '🔌 Live editing with an AI agent (MCP)')}</h3>
    <p class="muted" id="aiLiveState" style="margin:0 0 10px"></p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 10px">
      <button class="btn" id="aiLivePrompt">${L('📋 Ajan istemini kopyala', '📋 Copy agent prompt')}</button>
      <button class="btn" id="aiLiveRetry">${L('🔌 Bağlanmayı dene', '🔌 Try to connect')}</button>
      <span class="muted" id="aiLiveState2"></span>
    </div>
    <pre id="aiLivePromptText" style="display:none;margin:0 0 12px;padding:10px 12px;background:var(--panel2);border:1px solid var(--line);border-radius:4px;font:11.5px/1.55 var(--font-mono);white-space:pre-wrap;max-height:160px;overflow:auto">${esc(aiSetupPrompt())}</pre>
    <p class="muted" style="margin:0 0 8px">${L(
      'İstemi yapay zekâ aracınıza yapıştırın; köprüyü kendisi başlatır ve bu sayfa ona otomatik bağlanır. Sonra soldaki AI düğmesinden istek yazabilir veya doğrudan sohbette söyleyebilirsiniz — değişiklikler bu planda anında görünür ve otomatik kaydedilir.',
      'Paste the prompt into your AI agent; it starts the bridge and this page connects automatically. After that, type requests in the AI panel (bottom-left) or just tell the agent in chat — changes appear in this plan immediately and are saved automatically.'
    )}</p>
    <p class="muted" style="margin:0 0 8px">${L(
      'İstekler bir kuyruğa girer. Köprü FP_WAKE=1 ile başlatıldıysa ajanınız kendiliğinden uyanır; AI düğmesindeki turuncu sayaç kalıcıysa ajanınıza “uygulamadaki istekleri kontrol et” deyin.',
      'Requests go into a queue. If the bridge was started with FP_WAKE=1 your agent is woken automatically; if the orange counter stays, tell your agent “check the app requests”.'
    )}</p>
    <p class="muted" style="margin:0">${L(
      'Canlı bağlantı Node.js ve proje klasörünü gerektirir (ajan tarafında). Planınız bu sekmede kalır; köprü yalnızca JSON alışverişi yapar.',
      'Live editing needs Node.js and the project folder on the agent side. Your plan stays in this tab; the bridge only exchanges JSON.'
    )}</p>
  </section>`, 'ai');

  const setState = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  let lastChecked = null;

  $('#aiPlanCopy').onclick = async () => {
    const ok = await copyText(aiPlanPrompt());
    const pre = $('#aiPlanPromptText');
    if (pre) pre.style.display = ok ? 'none' : 'block';
    if (ok) toast(L('Yapay zekâ istemi kopyalandı', 'AI prompt copied'));
    setState('aiPlanCopyState', ok
      ? L('Kopyalandı ✓', 'Copied ✓')
      : L('Kopyalanamadı — metni seçip elle kopyalayın', 'Copy failed — select the text below'));
  };
  $('#aiPlanInput').oninput = () => {
    lastChecked = null;
    $('#aiPlanImport').disabled = true;
  };
  $('#aiPlanCheck').onclick = () => {
    const res = checkPlanJson($('#aiPlanInput').value);
    lastChecked = res;
    $('#aiPlanImport').disabled = !(res.plan && res.errors.length === 0);
    renderAiCheckResult($('#aiPlanResult'), res);
  };
  $('#aiPlanImport').onclick = () => {
    if (!lastChecked || !lastChecked.plan || lastChecked.errors.length) return;
    const clean = hydrateAiPlan(sanitizePlan(lastChecked.plan));
    openPlanInNewTab(clean, L('Yapay zekâ planı içe aktarıldı', 'AI plan imported'));
  };

  $('#aiLivePrompt').onclick = async () => {
    const ok = await copyText(aiSetupPrompt());
    const pre = $('#aiLivePromptText');
    if (pre) pre.style.display = ok ? 'none' : 'block';
    setState('aiLiveState2', ok
      ? L('Kopyalandı ✓ — ajanınıza yapıştırın', 'Copied ✓ — paste it into your agent')
      : L('Kopyalanamadı — metni seçip elle kopyalayın', 'Copy failed — select the text below'));
  };
  $('#aiLiveRetry').onclick = async () => {
    $('#aiLiveRetry').disabled = true;
    brgWant();
    const ok = await brgConnect();
    if (!ok) brgStartProbe();
    $('#aiLiveRetry').disabled = false;
    if (!ok) setState('aiLiveState2', L('Bağlanamadı — köprü çalışmıyor ya da tarayıcı izin istedi.', 'Could not connect — bridge not running, or the browser needs permission.'));
    else { setState('aiLiveState2', ''); brgInitialSync(); }
    aiSyncLiveRow();
  };
  aiSyncLiveRow();
  // pencere açılınca köprü aranmaya başlar (#192): ajan sonra başlatılsa da sayfa kendiliğinden bağlanır
  if (!BRIDGE_OFF && !brgEs) { brgWant(); brgProbe(); }
}
/* ---------- AI köprüsü istemcisi / AI bridge client ----------
   Makes the app itself talk to the local bridge (mcp/bridge.js), so the page on
   GitHub Pages (or file://) can be edited live by an agent — no localhost URL:
     - probes http://127.0.0.1:8787, connects over SSE when the agent started it
     - applies pushed plans via loadProject() → autosave stores them in this origin
     - mirrors local edits back, so the agent can pull the user's latest work
     - floating AI pill + request queue (get_user_requests)
   ------------------------------------------------------------------------- */
const BRIDGE_BASE = 'http://127.0.0.1:8787';
// ?bridge=off: bu sekme köprüye hiç bağlanmaz (test tarayıcısı canlı AI planını ezmesin; kullanıcı için de bir kaçış yolu)
const BRIDGE_OFF = (() => { try { return new URLSearchParams(location.search).get('bridge') === 'off'; } catch (e) { return false; } })();
const BRIDGE_SEEN = 'fp_bridge_rev';
const bridgeTab = Math.random().toString(36).slice(2) + Date.now().toString(36);
let brgRev = 0, brgConnected = false, brgHydrated = false, brgApplying = false;
let brgPushTimer = null, brgProbeTimer = null, brgEs = null;
let brgPending = 0;              // queued requests the agent has not picked up yet
let brgAckAt = 0;                // when the queue last went from >0 to 0 (agent picked it up)
let brgWake = false;             // bridge can start an agent turn by itself (FP_WAKE=1)

function brgUrl(p) { return BRIDGE_BASE + p; }

async function brgFetch(p, opt, ms) {
  if (BRIDGE_OFF) throw new Error('bridge disabled (?bridge=off)');
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), ms || 2500) : null;
  try {
    return await fetch(brgUrl(p), Object.assign({ cache: 'no-store' }, opt || {}, ctl ? { signal: ctl.signal } : {}));
  } finally { if (t) clearTimeout(t); }
}

function brgSchedulePush() {
  clearTimeout(brgPushTimer);
  brgPushTimer = setTimeout(brgPush, 700);
}

async function brgPush() {
  if (brgApplying || !brgHydrated || typeof P === 'undefined' || !P) return;
  try {
    const res = await brgFetch('/__plan.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: P, tab: bridgeTab }),
    }, 8000);
    if (!res.ok) return;
    const j = await res.json();
    if (j && j.rev) { brgRev = j.rev; localStorage.setItem(BRIDGE_SEEN, String(brgRev)); brgTick(); }
  } catch (e) { /* offline — stay quiet */ }
}

function brgApply(remotePlan, newRev, kind) {
  if (!remotePlan || !remotePlan.floors) return;
  brgApplying = true;
  try { loadProject(remotePlan); }
  catch (e) { console.warn('[ai-bridge] could not apply plan', e); }
  if (newRev) { brgRev = newRev; localStorage.setItem(BRIDGE_SEEN, String(brgRev)); }
  // the agent's plan replaces whatever the starter-screen offered
  try { if (ui.modal === 'templates' || ui.modal === 'help' || ui.modal === 'projects' || ui.modal === 'parts') closeModal(); } catch (e) { } // parça taslağı eski plana aitti
  if (ui.view3d && typeof schedBuild3D === 'function') schedBuild3D();
  setTimeout(() => { brgApplying = false; }, 700);
  toast(kind === 'restore'
    ? L('↩ Kayıtlı sürüm geri yüklendi', '↩ Saved version restored')
    : L('🤖 AI planı uygulandı', '🤖 AI plan applied'));
  if (brgPanelOpen() && typeof aiRefreshSnapshots === 'function') aiRefreshSnapshots();
  brgTick();
}

async function brgInitialSync() {
  if (brgHydrated) return;
  let j = null;
  try {
    const res = await brgFetch('/__plan.json');
    if (res.ok) j = await res.json();
  } catch (e) { return; }                    // bridge not running
  const seenRaw = localStorage.getItem(BRIDGE_SEEN);
  const seen = seenRaw === null ? null : Number(seenRaw);
  brgRev = (j && j.rev) || 0;
  brgHydrated = true;

  const hasRemote = !!(j && j.plan && j.plan.floors);
  // A brand-new browser (no record of ever syncing) should adopt the agent's
  // plan, but never throw away real local work.
  const pristine = !P || !P.floors || !P.floors.some(f => (f.walls || []).length);
  if (hasRemote && (seen === null ? pristine : brgRev > seen)) {
    brgApply(j.plan, brgRev);                // came from the agent
  } else if (hasRemote && seen === brgRev) {
    localStorage.setItem(BRIDGE_SEEN, String(brgRev));   // already in sync, nothing to do
  } else {
    localStorage.setItem(BRIDGE_SEEN, String(brgRev));
    brgPush();                               // our plan is the newest — share it
  }
  brgTick();
}

async function brgSync() {
  let j = null;
  try {
    const res = await brgFetch('/__plan.json');
    if (!res.ok) return;
    j = await res.json();
  } catch (e) { return; }
  if (!j || !j.plan) { brgPush(); return; }
  if ((j.rev || 0) > brgRev) brgApply(j.plan, j.rev);
  else { brgRev = j.rev || brgRev; localStorage.setItem(BRIDGE_SEEN, String(brgRev)); brgTick(); }
}

/* --- connection lifecycle --- */
async function brgConnect() {
  if (BRIDGE_OFF) return false;
  if (brgEs) return true;
  try {
    const res = await brgFetch('/health');
    if (!res.ok) return false;
  } catch (e) { return false; }
  try {
    const es = new EventSource(brgUrl('/__events') + '?tab=' + encodeURIComponent(bridgeTab));
    brgEs = es;
    es.addEventListener('plan', ev => {
      try {
        const msg = JSON.parse(ev.data);
        if (!msg || msg.tab === bridgeTab) return;
        if (!brgHydrated) return;                 // initial sync catches up
        if (!msg.plan || !msg.plan.floors) return;
        if (msg.rev && msg.rev <= brgRev) return;
        brgApply(msg.plan, msg.rev, msg.tab === 'restore' ? 'restore' : 'ai');
      } catch (e) { }
    });
    es.addEventListener('requests-changed', () => { brgRefreshPending(); });
    es.addEventListener('request', () => { brgRefreshPending(); });
    es.onopen = () => {
      brgWanted = true; brgFails = 0; localStorage.setItem(BRIDGE_USED, '1'); // bir dahaki açılışta da ara
      brgSetConnected(true);
      if (!brgHydrated) brgInitialSync(); else brgSync();
      brgRefreshPending();
    };
    es.onerror = () => { brgSetConnected(false); };
  } catch (e) { return false; }
  brgSetConnected(true);
  return true;
}

function brgDisconnect() {
  if (brgEs) { try { brgEs.close(); } catch (e) { } brgEs = null; }
  brgSetConnected(false);
}

/* #192: look for the bridge only when the user wants it. A fresh browser makes no request to 127.0.0.1 at boot
   (the Local Network Access prompt and a failed request every 10 s for everyone who never uses AI); the probe
   starts when the AI dialog opens or 🔌 is pressed, and at boot only for a browser that connected before
   (BRIDGE_USED, or the older BRIDGE_SEEN revision). Once wanted it keeps looking — the bridge can be started,
   restarted or stopped at any time — with a backoff (10 s → 1 min → 5 min), and not while the tab is hidden. */
const BRIDGE_USED = 'fp_bridge_used';
const BRIDGE_DELAYS = [10000, 60000, 300000];
let brgWanted = false, brgFails = 0;
const brgProbeDelay = fails => BRIDGE_DELAYS[Math.min(Math.max(0, fails | 0), BRIDGE_DELAYS.length - 1)];
const brgUsedBefore = store => { try { return !!(store.getItem(BRIDGE_USED) || store.getItem(BRIDGE_SEEN)); } catch (e) { return false; } };
function brgWant() { brgWanted = true; brgFails = 0; brgStopProbe(); }
function brgStartProbe() {
  if (BRIDGE_OFF || !brgWanted) return;
  if (brgProbeTimer || brgEs) return;
  brgProbeTimer = setTimeout(async () => {
    brgProbeTimer = null;
    if (brgEs) return;
    if (document.hidden) { brgStartProbe(); return; } // gizli sekme denemez; görünür olunca hemen dener
    if (await brgConnect()) { brgFails = 0; return; }
    brgFails++; brgStartProbe();
  }, brgProbeDelay(brgFails));
}
function brgProbe() {
  brgConnect().then(ok => { if (ok) brgFails = 0; else brgStartProbe(); });
}
function brgStopProbe() { clearTimeout(brgProbeTimer); brgProbeTimer = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && brgWanted && !brgEs && brgProbeTimer) { brgStopProbe(); brgProbe(); } });

/* mirror local edits to the bridge (debounced) — the agent's pull_from_browser sees them */
const aiOrigAutosave = autosave;
autosave = function () {
  const r = aiOrigAutosave.apply(this, arguments);
  if (!brgApplying && brgHydrated) brgSchedulePush();
  return r;
};

function brgSetConnected(ok) {
  brgConnected = !!ok;
  if (!ok && brgEs) { try { brgEs.close(); } catch (e) { } brgEs = null; }
  if (!brgConnected) brgStartProbe();        // the bridge may come back — keep looking
  if (brgConnected && !aiBridgePill()) aiBridgeBuild();
  if (aiBridgePill()) aiBridgePaint();
  aiSyncLiveRow();
}

/* ---------- AI pill + request panel (DOM) ---------- */
const AI_PILL_ID = 'aiBridgePill';
const aiBridgePill = () => document.getElementById(AI_PILL_ID);
const brgPanelOpen = () => { const p = document.getElementById('aiBridgePanel'); return !!p && p.style.display !== 'none'; };

function aiIsLight() { return document.documentElement.dataset.theme === 'light'; }
function aiPal() {
  return aiIsLight()
    ? { bg: '#ffffff', fg: '#1e293b', sub: '#64748b', bd: '#d6dbe3', ok: '#16a34a', off: '#94a3b8' }
    : { bg: '#1b2027', fg: '#e5e9f0', sub: '#94a3b8', bd: '#333b47', ok: '#4ade80', off: '#64748b' };
}

function aiBridgeBuild() {
  if (aiBridgePill()) return;
  const host = document.createElement('div');
  host.id = 'aiBridgeHost';
  host.style.cssText = 'position:fixed;left:64px;bottom:64px;z-index:95;font:12px/1.45 "Plus Jakarta Sans",system-ui,sans-serif';

  const panel = document.createElement('div');
  panel.id = 'aiBridgePanel';
  panel.style.cssText = 'display:none;position:absolute;left:0;bottom:calc(100% + 8px);width:320px;max-height:min(70vh,520px);overflow:auto;border-radius:12px;padding:10px;box-shadow:0 12px 34px rgba(0,0,0,.34)';
  panel.innerHTML = `
    <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">
      <b>${L('AI köprüsü', 'AI bridge')}</b>
      <button type="button" data-ai-close style="margin-left:auto;border:0;background:transparent;color:inherit;cursor:pointer;font:inherit;opacity:.6">✕</button>
    </div>
    <div data-ai-status style="font-weight:600;margin-bottom:2px"></div>
    <div data-ai-detail style="font-size:11px;opacity:.75;margin-bottom:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div>
    <div style="font-weight:600;font-size:11px;margin:0 0 4px">${L('Bekleyen istekler', 'Pending requests')}</div>
    <div data-ai-reqs style="max-height:110px;overflow:auto;margin-bottom:8px;font-size:11.5px"></div>
    <div style="font-weight:600;font-size:11px;margin:0 0 4px;display:flex;align-items:center;gap:6px">
      ${L('Son kayıtlar', 'Recent saves')}
      <span data-ai-snapinfo style="margin-left:auto;font-weight:400;font-size:10px;opacity:.55"></span>
    </div>
    <div data-ai-snaps style="max-height:96px;overflow:auto;margin-bottom:8px;font-size:11.5px"></div>
    <div style="display:flex;gap:6px">
      <input data-ai-input placeholder="${L('AI isteği yazın…', 'Ask the AI…')}" maxlength="2000"
        style="flex:1;min-width:0;border-radius:8px;padding:6px 8px;font:inherit;outline:none">
      <button type="button" data-ai-send style="border:0;border-radius:8px;padding:6px 10px;cursor:pointer;font:inherit;font-weight:700">${L('Gönder', 'Send')}</button>
    </div>
    <div data-ai-sendstate style="font-size:10.5px;opacity:.65;margin-top:6px">${L('Aracı: get_user_requests', 'Agent tool: get_user_requests')}</div>`;
  host.appendChild(panel);

  const pill = document.createElement('button');
  pill.type = 'button';
  pill.id = AI_PILL_ID;
  pill.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;cursor:pointer;font:inherit;box-shadow:0 4px 14px rgba(0,0,0,.28)';
  pill.innerHTML = '<span data-ai-dot style="width:8px;height:8px;border-radius:50%;flex:0 0 auto"></span>'
    + '<span style="font-weight:700;letter-spacing:.3px">AI</span>'
    + '<span data-ai-pending style="display:none;min-width:16px;height:16px;padding:0 5px;border-radius:999px;font-weight:700;font-size:10.5px;line-height:16px;text-align:center"></span>'
    + '<span data-ai-rev style="opacity:.6;font-variant-numeric:tabular-nums"></span>';
  host.appendChild(pill);
  document.body.appendChild(host);

  pill.onclick = () => {
    const open = panel.style.display === 'none';
    panel.style.display = open ? 'block' : 'none';
    if (open) { aiRefreshRequests(); aiRefreshDetail(); brgRefreshPending(); aiRefreshSnapshots(); }
  };
  panel.querySelector('[data-ai-close]').onclick = () => { panel.style.display = 'none'; };
  panel.querySelector('[data-ai-send]').onclick = () => aiSendRequest();
  panel.querySelector('[data-ai-input]').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); aiSendRequest(); }
  });
  aiBridgePaint();
  brgTick();
  if (typeof MutationObserver === 'function') {
    new MutationObserver(aiBridgePaint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  placeAiPill();
  window.addEventListener('resize', placeAiPill);
}

function placeAiPill() {
  const host = document.getElementById('aiBridgeHost');
  if (!host) return;
  let h = 54;
  const f = document.querySelector('footer');
  if (f) {
    const r = f.getBoundingClientRect();
    if (r.height > 0 && r.height < innerHeight * 0.6) h = Math.round(r.height);
  }
  host.style.bottom = (h + 10) + 'px';
  const panel = document.getElementById('aiBridgePanel');
  if (panel) panel.style.maxHeight = Math.max(180, Math.round(host.getBoundingClientRect().top - 16)) + 'px';
}

function aiBridgePaint() {
  const host = document.getElementById('aiBridgeHost');
  if (!host) return;
  const c = aiPal();
  const pill = aiBridgePill();
  const panel = document.getElementById('aiBridgePanel');
  host.style.color = c.fg;
  pill.style.background = c.bg;
  pill.style.border = '1px solid ' + c.bd;
  pill.style.color = c.fg;
  pill.querySelector('[data-ai-dot]').style.background = brgConnected ? c.ok : c.off;
  pill.title = aiPendingTitle();
  const badge = pill.querySelector('[data-ai-pending]');
  if (badge) {
    badge.style.background = aiIsLight() ? '#d97706' : '#fbbf24';
    badge.style.color = aiIsLight() ? '#fff' : '#1a1200';
  }
  panel.style.background = c.bg;
  panel.style.border = '1px solid ' + c.bd;
  panel.style.color = c.fg;
  const inp = panel.querySelector('[data-ai-input]');
  if (inp) { inp.style.background = aiIsLight() ? '#f8fafc' : '#232a33'; inp.style.border = '1px solid ' + c.bd; inp.style.color = c.fg; }
  const send = panel.querySelector('[data-ai-send]');
  if (send) { send.style.background = aiIsLight() ? '#2563eb' : '#7aa2ff'; send.style.color = aiIsLight() ? '#fff' : '#0b1220'; }
  const det = panel.querySelector('[data-ai-detail]');
  if (det) det.style.color = c.sub;
  const ss = panel.querySelector('[data-ai-sendstate]');
  if (ss) ss.style.color = brgPending ? (aiIsLight() ? '#b45309' : '#fbbf24') : c.sub;
  aiSyncStatusText();
  aiSyncSendState();
}

function brgTick() {
  const pill = aiBridgePill();
  if (!pill) return;
  const rv = pill.querySelector('[data-ai-rev]');
  if (rv) rv.textContent = brgRev ? ' · rev ' + brgRev : '';
  aiBridgePaint();
}

/* --- request feedback ------------------------------------------------------
   A queued request is passive: the bridge stores it, but nothing can wake the
   agent's model up. The app therefore has to be honest about the state —
   "waiting for your agent" stays visible until get_user_requests/ack runs,
   instead of a 5-second toast that makes it look like the request vanished. */
async function brgRefreshPending() {
  try {
    const res = await brgFetch('/__requests', null, 2500);
    if (!res.ok) return;
    const j = await res.json();
    brgWake = !!j.wake;
    brgSetPending((j.requests || []).length);
  } catch (e) { /* bridge offline — keep the last known count */ }
}

function aiPendingTitle() {
  if (!brgConnected) return L('AI köprüsü kapalı', 'AI bridge offline');
  if (!brgPending) return L('AI köprüsü bağlı — tıklayarak istek gönderin', 'AI bridge connected — click to send a request');
  return brgWake
    ? L('AI köprüsü bağlı — ' + brgPending + ' istek, ajan uyandırılıyor', 'AI bridge connected — waking your agent for ' + brgPending + ' request(s)')
    : L('AI köprüsü bağlı — ' + brgPending + ' istek ajanınızı bekliyor', 'AI bridge connected — ' + brgPending + ' request(s) waiting for your agent');
}

function brgSetPending(n) {
  const had = brgPending;
  brgPending = Math.max(0, n | 0);
  if (had > 0 && !brgPending) { brgAckAt = Date.now(); setTimeout(aiSyncSendState, 8000); }   // clear the "picked up" note
  const pill = aiBridgePill();
  const badge = pill && pill.querySelector('[data-ai-pending]');
  if (badge) {
    badge.textContent = brgPending ? String(brgPending) : '';
    badge.style.display = brgPending ? '' : 'none';
  }
  if (pill && brgConnected) pill.title = aiPendingTitle();
  aiSyncSendState();
  if (brgPanelOpen()) aiRefreshRequests();
}

function aiSyncSendState() {
  const panel = document.getElementById('aiBridgePanel');
  if (!panel) return;
  const st = panel.querySelector('[data-ai-sendstate]');
  if (!st) return;
  if (!brgConnected) {
    st.textContent = L('Köprü kapalı — ajanınız mcp/bridge.js çalıştırsın', 'Bridge offline — have your agent start mcp/bridge.js');
  } else if (brgPending) {
    st.textContent = brgWake
      ? L('⏳ ' + brgPending + ' istek — ajanınız uyandırılıyor…', '⏳ ' + brgPending + ' request(s) — waking your agent…')
      : L(
        '⏳ ' + brgPending + ' istek ajanınızı bekliyor — sohbette "uygulamadaki istekleri kontrol et" deyin',
        '⏳ ' + brgPending + ' request(s) waiting — tell your agent "check the app requests"'
      );
  } else if (brgAckAt && Date.now() - brgAckAt < 8000) {
    st.textContent = L('✓ Ajanınız isteği aldı — planda göreceksiniz', '✓ Your agent picked it up — watch the plan');
  } else {
    st.textContent = L('Aracı: get_user_requests', 'Agent tool: get_user_requests');
  }
}

function aiSyncStatusText() {
  const panel = document.getElementById('aiBridgePanel');
  if (!panel) return;
  const st = panel.querySelector('[data-ai-status]');
  if (!st) return;
  st.textContent = brgConnected
    ? L('Bağlı — AI planı canlı düzenleyebilir', 'Connected — the AI can edit live')
    : L('Bağlı değil — aracınız köprüyü başlatsın', 'Not connected — have your agent start the bridge');
}

async function aiRefreshDetail() {
  const panel = document.getElementById('aiBridgePanel');
  if (!panel) return;
  const det = panel.querySelector('[data-ai-detail]');
  if (!det) return;
  try {
    const j = await (await brgFetch('/health', null, 2000)).json();
    det.textContent = (j.planName ? '"' + j.planName + '" · ' : '')
      + L('rev', 'rev') + ' ' + j.rev + ' · ' + j.clients + L(' sekme', ' tab(s)');
  } catch (e) { det.textContent = BRIDGE_BASE; }
}

async function aiRefreshRequests() {
  const panel = document.getElementById('aiBridgePanel');
  if (!panel) return;
  const box = panel.querySelector('[data-ai-reqs]');
  if (!box) return;
  let list = [];
  try { list = (await (await brgFetch('/__requests', null, 2000)).json()).requests || []; } catch (e) { }
  const c = aiPal();
  box.innerHTML = '';
  if (!list.length) {
    box.innerHTML = '<div style="padding:6px 2px;opacity:.65">' + L('Bekleyen istek yok', 'No pending requests') + '</div>';
    return;
  }
  for (const r of list) {
    const row = document.createElement('div');
    row.style.cssText = 'padding:5px 2px;border-bottom:1px dashed ' + c.bd;
    const d = new Date(r.at);
    const when = document.createElement('span');
    when.textContent = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + '  ';
    when.style.cssText = 'opacity:.55';
    const txt = document.createElement('span');
    txt.textContent = r.text;
    row.append(when, txt);
    box.appendChild(row);
  }
}

/* --- saved versions --------------------------------------------------------
   The bridge writes a JSON snapshot around every AI edit (before + after), so
   "go back" works even when the agent deleted the whole plan by accident, and
   even without an agent: the list below restores through the same endpoint. */
async function aiRefreshSnapshots() {
  const panel = document.getElementById('aiBridgePanel');
  if (!panel) return;
  const box = panel.querySelector('[data-ai-snaps]');
  const info = panel.querySelector('[data-ai-snapinfo]');
  if (!box) return;
  let list = [];
  try { list = (await (await brgFetch('/__snapshots', null, 2500)).json()).snapshots || []; } catch (e) { }
  const c = aiPal();
  box.innerHTML = '';
  if (info) info.textContent = list.length ? list.length + L(' sürüm', ' saved') : '';
  if (!list.length) {
    box.innerHTML = '<div style="padding:6px 2px;opacity:.65">'
      + L('Kayıt yok — her AI düzenlemesinde otomatik alınır', 'No saves yet — one is taken on every AI edit') + '</div>';
    return;
  }
  for (const s of list.slice(0, 8)) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:4px 2px;border-bottom:1px dashed ' + c.bd;
    const d = new Date(s.at);
    const when = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    const kind = s.reason === 'before-ai' ? L('AI öncesi', 'before AI')
      : s.reason === 'after-ai' ? L('AI sonrası', 'after AI')
        : s.reason === 'before-restore' ? L('geri alış öncesi', 'before restore') : s.reason;
    const txt = document.createElement('span');
    txt.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    txt.textContent = when + ' · ' + (s.label || kind) + ' · ' + s.walls + 'w ' + s.furn + 'f ' + s.rooms + 'r';
    txt.title = new Date(s.at).toLocaleString() + ' · ' + kind + (s.label ? ' · ' + s.label : '')
      + L('\n' + s.walls + ' duvar, ' + s.furn + ' eşya, ' + s.rooms + ' oda', '\n' + s.walls + ' walls, ' + s.furn + ' furniture, ' + s.rooms + ' rooms');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '↩';
    btn.title = L('Bu sürüme dön', 'Restore this version');
    btn.style.cssText = 'border:1px solid ' + c.bd + ';background:transparent;color:inherit;border-radius:6px;padding:1px 6px;cursor:pointer;font:inherit';
    btn.onclick = () => aiRestoreSnapshot(s.id);
    row.append(txt, btn);
    box.appendChild(row);
  }
}

async function aiRestoreSnapshot(id) {
  if ((await askConfirm(L('Bu kayıtlı sürüme geri dönülsün mü?', 'Restore this saved version?'), { ok: L('Geri dön', 'Restore') })) !== true) return;
  try {
    const res = await brgFetch('/__snapshots/restore', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
    }, 8000);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    // the SSE broadcast may already have applied it — only apply if it has not
    if (j && j.plan && j.rev > brgRev) brgApply(j.plan, j.rev, 'restore');
    aiRefreshSnapshots();
  } catch (e) {
    toast(L('Geri yüklenemedi', 'Could not restore'));
  }
}

async function aiSendRequest() {
  const panel = document.getElementById('aiBridgePanel');
  if (!panel) return;
  const inp = panel.querySelector('[data-ai-input]');
  const st = panel.querySelector('[data-ai-sendstate]');
  const text = (inp.value || '').trim();
  if (!text) return;
  try {
    const res = await brgFetch('/__requests', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
    }, 5000);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    inp.value = '';
    await brgRefreshPending();
    if (!brgPending) st.textContent = L('Gönderildi ✓ — aracınıza "uygulamadaki istekleri kontrol et" deyin',
      'Sent ✓ — ask your agent to check the app requests');
    aiRefreshRequests();
  } catch (e) {
    st.textContent = L('Gönderilemedi — köprü kapalı', 'Could not send — bridge offline');
  }
}

/* boot: try once now, then keep probing in the background while the app is open */
function aiBridgeBoot() { if (!BRIDGE_OFF && brgUsedBefore(localStorage)) { brgWanted = true; brgProbe(); } }

/* status row inside the AI modal (updated live) */
function aiSyncLiveRow() {
  const el = document.getElementById('aiLiveState');
  if (!el) return;
  el.textContent = brgConnected
    ? L('Bağlı ✓ — ajanınız planı doğrudan düzenleyebilir (değişiklikler otomatik kaydedilir).',
      'Connected ✓ — your agent can edit the plan directly (changes save automatically).')
    : L('Bağlı değil. Ajanınıza aşağıdaki istemi verin; köprüyü başlattığında bu sayfa kendiliğinden bağlanır.',
      'Not connected. Give your agent the prompt below; once it starts the bridge this page connects by itself.')
      + (location.protocol === 'file:' ? ' ' + L('Bu sayfa file:// üzerinden açık: köprü güvenlik için bunu reddeder. Köprü çalışırken http://127.0.0.1:8787/ adresini açın (ya da köprüyü FP_ALLOW_FILE=1 ile başlatın).',
        'This page is opened from file://, which the bridge refuses for safety. With the bridge running, open http://127.0.0.1:8787/ instead (or start the bridge with FP_ALLOW_FILE=1).') : '');
  const btn = document.getElementById('aiLiveRetry');
  if (btn) btn.style.display = brgConnected ? 'none' : '';
}

function projectThumbSvg(proj) {
  const sv = P, sf = fi, z = view.z, sd = ui.dims;
  P = proj; fi = 0; ui.dims = false; view.z = 0.5;
  try {
    const f = proj.floors[0]; if (!f) return '<svg viewBox="0 0 100 60"></svg>';
    const b = contentBounds(f) || { x0: 0, y0: 0, x1: 1000, y1: 700 };
    const LS = layerStrings(f, false);
    return `<svg viewBox="${b.x0 - 30} ${b.y0 - 30} ${Math.max(100, b.x1 - b.x0 + 60)} ${Math.max(100, b.y1 - b.y0 + 60)}"><defs>${defsSvg()}</defs>${LS.rooms}${LS.walls}${LS.ops}${LS.furn}${LS.roomLabels}</svg>`;
  } catch (e) { return '<svg viewBox="0 0 100 60"></svg>'; }
  finally { P = sv; fi = sf; view.z = z; ui.dims = sd; }
}
async function saveBrowser() {
  try {
    const defName = L('Yeni Proje', 'New Project');
    const name = (P.name || defName).trim() || defName;
    P.name = name; $('#pname').value = name;
    await dbPut('projects', { name, updatedAt: Date.now(), project: JSON.parse(JSON.stringify(P)) });
    const msg = isEN() ? `“${name}” saved to browser (IndexedDB)` : `“${name}” tarayıcıya (IndexedDB) kaydedildi`;
    saveDriveStep(msg);
  } catch (e) { toast(L('Kaydedilemedi: ', 'Save failed: ') + e.message); }
}
/* Kaydet + Google Drive: bağlıysa hemen eşitler; oturum süresi dolduysa bildirimde "yeniden bağlan" düğmesi;
   hiç bağlanmamışsa (ve bu adreste Drive kullanılabiliyorsa) oturum başına bir kez "Drive'a da kaydet" önerir. */
function saveDriveStep(msg) {
  if (gd.token && !gdWanted(P.id)) { toast(msg, { label: L('☁ Bu projeyi Drive ile eşitle', '☁ Sync this project with Drive'), fn: () => { gdPick(P.id, true); gdSync(true); } }); return; }
  if (gd.token) { gdSync(true); toast(msg + L(' · Google Drive ile eşitleniyor…', ' · syncing with Google Drive…')); return; }
  if (!gdUsable()) { toast(msg); return; }
  if (gdCfg().on) { toast(msg, { label: L("☁ Drive'a yeniden bağlan", "☁ Reconnect Google Drive"), fn: gdConnect }); return; }
  if (ui.saveDriveHint) { toast(msg); return; }
  ui.saveDriveHint = true;
  toast(msg, { label: L("☁ Google Drive'a da kaydet", "☁ Also save to Google Drive"), fn: syncModal });
}
function download(name, blob) { if (!blob) { toast(L('Dosya oluşturulamadı', 'Could not create the file')); return; } const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
const fname = ext => (P.name || 'plan').replace(/[^\w\-çğıöşüÇĞİÖŞÜ ]+/g, '_') + '.' + ext;
function downloadJson(proj = P) { download(fname('json'), new Blob([JSON.stringify(bundleTextures(proj), null, 2)], { type: 'application/json' })); }
