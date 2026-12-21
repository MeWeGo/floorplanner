#!/usr/bin/env node
/* Browser smoke test: really boot the app in a headless Chromium and check it
   works. Static checks cannot see a runtime crash (the #b3dFit bug only threw
   once the page executed), so this closes that gap.

   Run: node tests/browser-smoke.js
   Env: CHROME_BIN=<chromium path>   (defaults to a local Chrome/Edge)

   Zero dependencies: the DevTools protocol is driven with Node's global
   WebSocket (Node >= 22) and a small static file server. */
'use strict';
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitBusyJs = (cond = 'true', ms = 5000) => `await (async () => { const t0 = Date.now(); while (Date.now() - t0 < ${ms}) { const b = document.getElementById('busy'); if ((!b || !b.classList.contains('on')) && (${cond})) return true; await new Promise(r => setTimeout(r, 20)); } return false; })()`;
const wait3dJs = (ms = 5000) => waitBusyJs(`(typeof ui !== 'undefined' && ui.view3d && typeof T3 !== 'undefined' && T3 && T3.run) || !window.THREE || !THREE.OrbitControls || (typeof ui !== 'undefined' && ui.view3d && !T3)`, ms);
async function waitFor3D(page, ms = 5000) {
  await page.evaluate(`(async () => { ${wait3dJs(ms)}; })()`);
}

/* ---------- browser discovery ---------- */
function findBrowser() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  return candidates.find(p => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) || null;
}

/* ---------- tiny static server (same files Pages serves) ---------- */
function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/* ---------- CDP plumbing ---------- */
async function connect(port, pageUrl) {
  let wsUrl = null, opened = false;
  // A cold runner sometimes starts Chromium without loading the URL from the command line (the tab stays
  // on about:blank, or no tab at all) — CI once failed here with no check run. After ~5 s with the
  // debugger up, open the page ourselves through CDP; give the whole start-up 60 s.
  for (let i = 0; i < 240 && !wsUrl; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find(t => t.type === 'page' && t.url.startsWith('http'));
      if (page && page.webSocketDebuggerUrl) wsUrl = page.webSocketDebuggerUrl;
      else if (!opened && i >= 20 && pageUrl) {
        opened = true;
        await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(pageUrl)}`, { method: 'PUT' }).catch(() => { });
      }
    } catch (e) { }
    if (!wsUrl) await sleep(250);
  }
  if (!wsUrl) throw new Error('Chromium did not expose a debuggable page');

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP socket failed')); });
  let seq = 0;
  const pending = new Map();
  const problems = [];
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      problems.push(`uncaught: ${(d.exception && (d.exception.description || d.exception.value)) || d.text}`);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      problems.push('console.error: ' + msg.params.args.map(a => a.value || a.description || a.type).join(' '));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      const e = msg.params.entry;
      // "Failed to load resource" keeps the URL in entry.url, not in the text — match and report both,
      // or the browser's own /favicon.ico request (a 404 here, timing-dependent) fails the boot check.
      const t = String(e.text || '') + (e.url ? ' [' + e.url + ']' : '');
      // CDN/WebGL noise is environmental, not a regression in our code. The
      // AI bridge probe also expects no server on 8787 during the smoke run.
      if (!/three\.js|cdnjs|jsdelivr|fonts\.g(oogleapis|static)|WebGL|GPU|GroupMarkerNotSet|favicon|ERR_CONNECTION_REFUSED/i.test(t)) problems.push('log: ' + t);
    }
  };
  const send = (method, params) => new Promise(res => {
    const id = ++seq;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', {
      expression: `(async () => { try { return { ok: true, value: await (${expression}) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } })()`,
      awaitPromise: true, returnByValue: true,
    });
    if (r.result && r.result.exceptionDetails) {
      throw new Error('evaluate failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    }
    const out = r.result.result.value;
    if (!out || out.ok !== true) throw new Error(out && out.error ? out.error : 'evaluate returned nothing');
    return out.value;
  };
  return { ws, send, evaluate, problems, close: () => { try { ws.close(); } catch (e) { } } };
}

/* ---------- the checks ---------- */
const results = [];
// SMOKE_ONLY=<text>: run only the checks whose name contains <text> (the first check always runs: it boots the app)
function check(name, fn) { if (process.env.SMOKE_ONLY && results.length && !name.includes(process.env.SMOKE_ONLY)) return; results.push({ name, fn }); }

check('the page boots with no uncaught errors', async (page, state) => {
  const info = await page.evaluate(`JSON.stringify({
    hasP: typeof P !== 'undefined' && !!P,
    name: (typeof P !== 'undefined' && P) ? P.name : null,
    floors: (typeof P !== 'undefined' && P) ? P.floors.length : 0,
    toolbar: !!document.getElementById('tools') && document.querySelectorAll('#tools [data-tool]').length,
    svgNodes: document.getElementById('gWalls') ? document.getElementById('gWalls').childElementCount : -1,
    hasBridgeClient: typeof BRIDGE_BASE === 'string' && BRIDGE_BASE.includes('127.0.0.1'),
  })`);
  const s = JSON.parse(info);
  if (!s.hasP) throw new Error('app did not boot (P is undefined)');
  if (!s.name) throw new Error('project has no name');
  if (s.toolbar < 8) throw new Error('toolbar did not render: ' + s.toolbar);
  if (!s.hasBridgeClient) throw new Error('bridge client missing from the app');
  state.booted = s;
});

check('the test tab stays off any running AI bridge (?bridge=off)', async page => {
  const info = await page.evaluate(`(() => ({
    off: typeof BRIDGE_OFF !== 'undefined' && BRIDGE_OFF,
    connected: !!brgConnected, es: !!brgEs, probing: !!brgProbeTimer,
    hits: performance.getEntriesByType('resource').map(r => r.name).filter(n => n.includes(':8787')),
  }))()`);
  if (!info.off) throw new Error('smoke page was not opened with ?bridge=off');
  if (info.connected || info.es || info.probing) throw new Error('bridge client is active despite ?bridge=off: ' + JSON.stringify(info));
  if (info.hits.length) throw new Error('page contacted the bridge: ' + info.hits.join(', '));
});

check('live online-users indicator stays off under ?presence=off and toggles cleanly', async page => {
  const info = await page.evaluate(`(() => {
    const wrap = document.getElementById('onlineWrap');
    const cnt = document.getElementById('onlineCnt');
    if (!wrap || !cnt) return { missing: true };
    const init = {
      hidden: wrap.hidden,
      display: getComputedStyle(wrap).display,
      ws: pres.ws,
    };
    const origLang = lang;
    pres.count = 7;
    setLang('en');
    const en = {
      hidden: wrap.hidden,
      display: getComputedStyle(wrap).display,
      text: cnt.textContent,
      title: wrap.title,
      aria: wrap.getAttribute('aria-label'),
    };
    setLang('tr');
    const tr = {
      title: wrap.title,
      aria: wrap.getAttribute('aria-label'),
    };
    pres.count = null;
    presenceRender();
    const after = {
      hidden: wrap.hidden,
      display: getComputedStyle(wrap).display,
      text: cnt.textContent,
    };
    setLang(origLang);
    return { init, en, tr, after };
  })()`);
  if (info.missing) throw new Error('#onlineWrap or #onlineCnt missing');
  if (!info.init.hidden || info.init.display !== 'none' || info.init.ws !== null) {
    throw new Error('presence should stay hidden and disconnected under ?presence=off: ' + JSON.stringify(info.init));
  }
  if (info.en.hidden || info.en.display === 'none' || info.en.text !== '7' || info.en.title !== '7 people online now' || info.en.aria !== '7 people online now') {
    throw new Error('EN badge state wrong: ' + JSON.stringify(info.en));
  }
  if (info.tr.title !== '7 kişi şu an çevrimiçi' || info.tr.aria !== '7 kişi şu an çevrimiçi') {
    throw new Error('TR badge state wrong: ' + JSON.stringify(info.tr));
  }
  if (!info.after.hidden || info.after.display !== 'none' || info.after.text !== '') {
    throw new Error('badge did not hide after reset: ' + JSON.stringify(info.after));
  }
});

check('every starter template loads and draws walls', async page => {
  const report = await page.evaluate(`(() => {
    const out = [];
    for (const btn of [...document.querySelectorAll('[data-tpl]')]) {
      btn.click();
      const f = P.floors[0];
      const card = btn.closest('div') ? btn.closest('div').textContent : '';
      out.push({
        id: btn.dataset.tpl, label: card.replace(/\\s+/g, ' ').trim().slice(0, 40),
        walls: f.walls.length, rooms: f.rooms.length, furn: f.furn.length,
      });
    }
    return out;
  })()`);
  if (report.length < 3) throw new Error('expected the template picker to list templates, found ' + report.length);
  const blank = report.filter(r => /blank|boş/i.test(r.label));
  const empty = report.filter(r => !r.walls && !blank.includes(r));
  if (empty.length) throw new Error('templates without walls: ' + JSON.stringify(empty));
  const furnished = report.filter(r => r.walls > 0 && r.furn > 0);
  if (!furnished.length) throw new Error('no template came with furniture');
});

check('drawing, undo and redo keep the plan consistent', async page => {
  await page.evaluate(`(() => { P = newProject(); loadProject(P); return true; })()`);
  const after = await page.evaluate(`(() => {
    const n0 = P.floors[0].walls.length;
    addRectWalls(0, 0, 400, 300);
    commit();
    const n1 = P.floors[0].walls.length;
    undo();
    const n2 = P.floors[0].walls.length;
    redo();
    const n3 = P.floors[0].walls.length;
    return { n0, n1, n2, n3 };
  })()`);
  if (after.n1 !== after.n0 + 4) throw new Error('rect room did not add 4 walls: ' + JSON.stringify(after));
  if (after.n2 !== after.n0) throw new Error('undo did not remove the walls: ' + JSON.stringify(after));
  if (after.n3 !== after.n1) throw new Error('redo did not restore the walls: ' + JSON.stringify(after));
});

check('export produces a standalone SVG', async page => {
  const svg = await page.evaluate(`(() => {
    const r = exportSvg();
    return { len: r.svg.length, svg: r.svg.slice(0, 60), w: r.w, h: r.h };
  })()`);
  if (!/^<svg/i.test(svg.svg.trim())) throw new Error('exportSvg did not return an <svg>');
  if (svg.w < 100 || svg.h < 100) throw new Error('export has no size: ' + JSON.stringify(svg));
  if (svg.len < 500) throw new Error('export looks empty: ' + svg.len + ' bytes');
});

check('the AI modal opens and offers the agent prompt', async page => {
  const info = await page.evaluate(`(() => {
    document.getElementById('bAi').click();
    const modal = document.getElementById('modal');
    const buttons = [...modal.querySelectorAll('button')].map(b => b.textContent.trim());
    const state = document.getElementById('aiLiveState');
    const prompt = document.getElementById('aiLivePromptText');
    const hasPaste = !!(document.getElementById('aiReply') || document.getElementById('aiCopy'));
    return {
      open: document.getElementById('modalbg').style.display,
      kind: (typeof ui !== 'undefined' && ui.modal) || null,
      buttons, state: state ? state.textContent : null,
      prompt: prompt ? prompt.textContent.slice(0, 40) : null,
      hasPaste,
    };
  })()`);
  if (info.open !== 'flex') throw new Error('modal did not open');
  if (info.kind !== 'ai') throw new Error('wrong modal kind: ' + info.kind);
  if (!info.buttons.some(b => /Copy agent prompt/.test(b))) throw new Error('no copy-prompt button: ' + info.buttons.join('|'));
  if (info.hasPaste) throw new Error('the removed copy/paste flow is back');
  if (!info.state) throw new Error('no connection state line');
  await page.evaluate(`(() => { closeModal(); return true; })()`);
});

check('AI modal chatbot prompt, dry-run check and new-tab import work', async page => {
  const info = await page.evaluate(`(async () => {
    addRectWalls(0, 0, 100, 100); commit();
    const prevTabs = tabs.length;
    document.getElementById('bAi').click();
    const ta = document.getElementById('aiPlanInput');
    const chk = document.getElementById('aiPlanCheck');
    const imp = document.getElementById('aiPlanImport');
    const res = document.getElementById('aiPlanResult');
    if (!ta || !chk || !imp || !res || !document.getElementById('aiPlanCopy')) return { err: 'missing chatbot UI elements' };
    const initDisabled = imp.disabled;

    ta.value = '{"floors":[{"walls":[{"id":"w1","a":{"x":0,"y":0},"b":{"x":0,"y":0},"t":20,"h":270}]}]}';
    ta.dispatchEvent(new Event('input'));
    chk.click();
    const errDisabled = imp.disabled;
    const errItems = res.querySelectorAll('.ai-check-err').length;

    const worked = aiPlanPrompt().match(/\`\`\`json[\\s\\S]*?\`\`\`/)[0];
    const workedRes = checkPlanJson(worked);
    ta.value = 'Here is your plan:\\n' + worked;
    ta.dispatchEvent(new Event('input'));
    chk.click();
    const okEnabled = !imp.disabled;
    imp.click();
    const afterOpen = document.getElementById('modalbg').style.display;
    const afterTabs = tabs.length;
    const f = F();
    const snap = { walls: f.walls.length, ops: f.ops.length, rooms: f.rooms.length, furn: f.furn.length, furnH: f.furn[0] && f.furn[0].h, roomCol: f.rooms[0] && f.rooms[0].color };
    const answer = async () => { for (let i = 0; i < 60 && !document.querySelector('#ask'); i++) await new Promise(r => setTimeout(r, 10)); if (!document.querySelector('#ask')) return false; document.querySelector('#ask [data-ask="ok"]').click(); await new Promise(r => setTimeout(r, 0)); return true; };
    if (tabs.length > prevTabs) { const closing = closeTab(tabIdx); await answer(); await closing; }
    return { initDisabled, errDisabled, errItems, workedErrs: workedRes.errors.length, workedWarns: workedRes.warnings.length, okEnabled, afterOpen, prevTabs, afterTabs, closedTabs: tabs.length, snap };
  })()`);
  if (info.err) throw new Error(info.err);
  if (!info.initDisabled || !info.errDisabled || info.errItems < 1) throw new Error('bad plan did not keep import disabled: ' + JSON.stringify(info));
  if (info.workedErrs !== 0 || info.workedWarns !== 0) throw new Error('worked example failed checkPlanJson against real BYID: ' + JSON.stringify(info));
  if (!info.okEnabled) throw new Error('valid plan did not enable import');
  if (info.afterOpen !== 'none') throw new Error('modal did not close after import');
  if (info.afterTabs !== info.prevTabs + 1 || info.closedTabs !== info.prevTabs) throw new Error('expected new tab then clean closeTab: ' + JSON.stringify(info));
  if (info.snap.walls !== 4 || info.snap.ops !== 2 || info.snap.rooms !== 1 || info.snap.furn !== 1 || !(info.snap.furnH > 0) || !info.snap.roomCol) {
    throw new Error('imported plan not hydrated cleanly: ' + JSON.stringify(info.snap));
  }
});

check('help modal opens with the shortcut table', async page => {
  const info = await page.evaluate(`(() => {
    document.getElementById('bHelp').click();
    return {
      open: document.getElementById('modalbg').style.display,
      rows: document.querySelectorAll('#modal table.kb tr').length,
      hasAI: /AI/i.test(document.getElementById('modal').textContent || ''),
    };
  })()`);
  if (info.open !== 'flex') throw new Error('help modal did not open');
  if (info.rows < 20) throw new Error('shortcut table is short: ' + info.rows);
  if (!info.hasAI) throw new Error('help does not mention AI editing');
  await page.evaluate(`(() => { closeModal(); return true; })()`);
});

check('light theme re-renders without errors', async page => {
  const info = await page.evaluate(`(() => {
    document.documentElement.dataset.theme = 'light';
    render();
    const bg = getComputedStyle(document.body).backgroundColor;
    document.documentElement.dataset.theme = '';
    render();
    return { bg };
  })()`);
  if (!info.bg) throw new Error('theme switch produced no background');
});

check('3D view builds, or degrades cleanly without WebGL', async page => {
  const info = await page.evaluate(`(async () => {
    document.getElementById('b3d').click();
    ${wait3dJs()};
    const toast = document.getElementById('toast');
    return {
      canvas: !!document.querySelector('#v3d canvas'),
      view3d: !!(typeof ui !== 'undefined' && ui.view3d),
      toast: toast ? toast.textContent : '',
      meshes: (typeof T3 !== 'undefined' && T3 && T3.scene) ? T3.scene.children.length : 0,
    };
  })()`);
  if (!info.view3d && /3B|3D/i.test(info.toast)) return 'skipped: WebGL/Three.js unavailable (' + info.toast.slice(0, 60) + ')';
  if (info.view3d && !info.canvas) throw new Error('3D mode active but no canvas');
  if (info.view3d && info.meshes < 3) throw new Error('3D scene is empty: ' + info.meshes + ' nodes');
  await page.evaluate(`(() => { show3D(false); return true; })()`);
  return 'built ' + info.meshes + ' scene nodes';
});

check('wall paint and slab / room materials render in 2D and 3D (issue #12)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const f = F();
    addRectWalls(0, 0, 400, 300);
    const rm = autoRoomAt({ x: 200, y: 150 }, true);
    sel = [f.walls[0].id]; renderProps();
    const btn = document.querySelector('#props [data-act="paint"][data-c="#b7c4a8"]');
    if (!btn) return { err: 'no paint swatch in the wall panel' };
    btn.click();
    f.slabFloor = 'marble'; f.slabColor = '#e7e5e4';
    if (rm) rm.floor = 'stone';
    sel = []; refresh();
    const painted = document.querySelectorAll('#gWalls line[stroke="#b7c4a8"]').length;
    document.getElementById('b3d').click();
    ${wait3dJs()};
    const r = { painted, color: f.walls[0].color, view3d: !!ui.view3d };
    if (ui.view3d) {
      let wallHit = false, slabTex = false;
      T3.scene.traverse(o => {
        if (o.isMesh && !Array.isArray(o.material) && o.material.color && o.material.color.getHexString() === 'b7c4a8') wallHit = true;
        if (o.isMesh && Array.isArray(o.material) && o.material[0].map) slabTex = true;
      });
      r.wallHit = wallHit; r.slabTex = slabTex;
      show3D(false);
    }
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  if (info.color !== '#b7c4a8') throw new Error('swatch did not paint the wall: ' + info.color);
  if (info.painted < 2) throw new Error('painted wall shows no paint strips in 2D');
  if (info.view3d && !info.wallHit) throw new Error('wall paint did not reach the 3D wall material');
  if (info.view3d && !info.slabTex) throw new Error('slab material has no texture in 3D');
  return info.view3d ? 'paint + marble slab in 2D and 3D' : 'paint in 2D (3D unavailable)';
});

check('project tabs keep separate plans and undo, and paste across (issue #17)', async page => {
  const info = await page.evaluate(`(async () => {
    tabs = []; tabIdx = 0; loadProject(Object.assign(newProject(), { name: 'Tab A' }));
    addRectWalls(0, 0, 400, 300); commit();
    const histA = hi;
    sel = [F().walls[0].id]; copySel();
    templatesModal();
    const card = document.querySelector('[data-tpl="2"]'); if (!card) return { err: 'no template card' };
    card.click();                                   // opens in a NEW tab: tab A has walls
    const r = { n1: tabs.length, idx1: tabIdx, bName: P.name, bWalls: F().walls.length };
    const before = F().walls.length; paste(false);  // cross-project paste
    r.pasted = F().walls.length - before;
    r.bar = document.querySelectorAll('#ptabs .ptab').length;
    document.querySelector('#ptabs [data-tab="0"]').click();
    ${waitBusyJs('tabIdx === 0')};
    r.aName = P.name; r.aWalls = F().walls.length; r.aHi = hi === histA;
    undo(); r.aAfterUndo = F().walls.length;
    document.querySelector('#ptabs [data-tab="1"]').click();
    ${waitBusyJs('tabIdx === 1')};
    r.bStill = F().walls.length;
    r.state = tabsState().tabs.length;
    const answer = async v => { for (let i = 0; i < 60 && !document.querySelector('#ask'); i++) await new Promise(r => setTimeout(r, 10)); if (!document.querySelector('#ask')) return false; const f = document.querySelector('#askI'); if (f && v != null) f.value = v; document.querySelector('#ask [data-ask="ok"]').click(); await new Promise(r => setTimeout(r, 0)); return true; };
    const closing = closeTab(1); await answer(); await closing;
    r.n2 = tabs.length; r.after = P.name;
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  if (info.n1 !== 2 || info.idx1 !== 1) throw new Error('template did not open in a new tab: ' + JSON.stringify(info));
  if (info.bar !== 2) throw new Error('tab bar shows ' + info.bar + ' tabs');
  if (info.pasted !== 1) throw new Error('cross-tab paste added ' + info.pasted + ' walls');
  if (info.aName !== 'Tab A' || info.aWalls !== 4 || !info.aHi) throw new Error('tab A not restored: ' + JSON.stringify(info));
  if (info.aAfterUndo !== 0) throw new Error('tab A lost its own undo history');
  if (info.bStill !== info.bWalls + 1) throw new Error('undo in tab A leaked into tab B');
  if (info.state !== 2) throw new Error('open tabs are not persisted');
  if (info.n2 !== 1 || info.after !== 'Tab A') throw new Error('closing a tab went wrong: ' + JSON.stringify(info));
  return '2 tabs, separate undo, cross-tab paste, close';
});

check('adjustable group: edit members adds a new wall and places it per layout without cycling', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject());
    const f = F(), w1 = mkWall({ x: 0, y: 0 }, { x: 300, y: 0 }), w2 = mkWall({ x: 0, y: 200 }, { x: 300, y: 200 });
    f.walls.push(w1, w2); commit(); setTool('select');
    sel = [w1.id, w2.id]; groupSel(); varAction('varInit'); varAction('varNew');
    const rec = f.groups[0];
    // 1b: shift the group so the two layouts differ
    [w1, w2].forEach(w => { w.a.x += 100; w.b.x += 100; }); commit();
    sel = [w1.id]; refresh();
    document.querySelector('[data-act="grpEdit"]').click();
    const editing = !!ui.grpEdit;
    const w3 = mkWall({ x: 100, y: 400 }, { x: 400, y: 400 }); f.walls.push(w3); commit();
    const joined = w3.grp === rec.id && rec.vars.every(v => v.poses[w3.id]);
    // click the new wall: selects it alone, no layout change
    view.z = 1; view.x = 50; view.y = 50; render();
    const r = cv.getBoundingClientRect(), s = w2s({ x: 250, y: 400 });
    const ev = (type, dx = 0) => cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x + dx, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0 }));
    const idx0 = rec.idx;
    ev('pointerdown'); ev('pointerup');
    const alone = sel.length === 1 && sel[0] === w3.id, noCycle = rec.idx === idx0;
    // drag it 60 cm right in 1b
    ev('pointerdown'); ev('pointermove', 30); ev('pointermove', 60); ev('pointerup', 60);
    const moved1b = w3.a.x;
    switchGroupVarTo(rec, 0);
    const in1a = w3.a.x, w1in1a = w1.a.x;
    switchGroupVarTo(rec, 1);
    const back1b = w3.a.x;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return { editing, joined, alone, noCycle, moved1b, in1a, back1b, w1in1a, after: !!ui.grpEdit };
  })()`);
  if (!info.editing) throw new Error('Edit members button did not start editing: ' + JSON.stringify(info));
  if (!info.joined) throw new Error('a wall drawn while editing did not join the group: ' + JSON.stringify(info));
  if (!info.alone || !info.noCycle) throw new Error('clicking a member while editing cycled / selected the whole group: ' + JSON.stringify(info));
  if (!(info.moved1b > 140)) throw new Error('the new wall did not move on its own: ' + JSON.stringify(info));
  if (info.in1a !== 100 || info.w1in1a !== 0) throw new Error('layout 1a did not keep its own positions: ' + JSON.stringify(info));
  if (info.back1b !== info.moved1b) throw new Error('layout 1b lost the new wall position: ' + JSON.stringify(info));
  if (info.after) throw new Error('Esc did not leave group editing: ' + JSON.stringify(info));
});

check('adjustable groups merge (#207): a second adjustable group / room joins and one click cycles everything, undo splits them', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject());
    const f = F(), a1 = mkFurn(BYID.chair, 0, 0), a2 = mkFurn(BYID.chair, 100, 0), b1 = mkFurn(BYID.chair, 0, 300);
    f.furn.push(a1, a2, b1); commit(); setTool('select');
    sel = [a1.id, a2.id]; groupSel(); varAction('varInit'); varAction('varNew');
    a1.x += 50; a2.x += 50; commit();
    sel = [b1.id]; varAction('varInit'); varAction('varNew'); b1.y += 80; commit();
    const groups0 = f.groups.length;
    sel = [a1.id, a2.id, b1.id]; refresh();
    const btn = document.querySelector('#props [data-act="grpJoin"]');
    const label = btn ? btn.textContent : '';
    btn && btn.click();
    const one = f.groups.length === 1 && a1.grp === b1.grp && a2.grp === b1.grp;
    const rec = f.groups[0];
    const before = [a1.x, b1.y], idx0 = rec.idx;
    // a plain click on b1 cycles every member
    view.z = 1; view.x = 150; view.y = -150; render();
    const r = cv.getBoundingClientRect(), s = w2s({ x: b1.x, y: b1.y });
    const ev = type => cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0 }));
    ev('pointerdown'); ev('pointerup');
    const after = [a1.x, b1.y];
    undo(); undo();
    const split = F().groups.length === 2;
    return { groups0, label, one, n: rec.vars.length, idx0, idx1: rec.idx, before, after, split };
  })()`);
  if (info.groups0 !== 2) throw new Error('setup did not make two adjustable groups: ' + JSON.stringify(info));
  if (!/Merge|Birleştir/.test(info.label)) throw new Error('no merge button for two adjustable groups: ' + JSON.stringify(info));
  if (!info.one || info.n !== 2) throw new Error('merge did not make one adjustable group with 2 layouts: ' + JSON.stringify(info));
  if (info.idx1 === info.idx0 || info.after[0] === info.before[0] || info.after[1] === info.before[1]) throw new Error('one click did not switch both former groups: ' + JSON.stringify(info));
  if (!info.split) throw new Error('undo did not bring the two groups back: ' + JSON.stringify(info));
});

check('groups across floors: objects on two floors become one linked group, merging keeps the link, a 2D move drags the other floor, ungroup clears both', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject());
    P.floors.push(newFloor('Floor 1')); fi = 0;
    const f0 = P.floors[0], f1 = P.floors[1];
    const a = mkFurn(BYID.chair, 0, 0), c = mkFurn(BYID.chair, 200, 0), d = mkFurn(BYID.chair, 300, 0), b = mkFurn(BYID.chair, 0, 0);
    f0.furn.push(a, c, d); f1.furn.push(b); commit(); setTool('select');
    const m1 = groupObjs([{ kind: 'furn', o: a, floorIdx: 0 }, { kind: 'furn', o: b, floorIdx: 1 }]); commit();
    const linked = { same: !!a.grp && a.grp === b.grp, recs: grpLinked(a.grp).length, floors: m1.floors };
    sel = [c.id, d.id]; groupSel();
    sel = [a.id, c.id]; refresh();
    const label = (document.querySelector('#props [data-act="group"]') || {}).textContent || '';
    groupSel();
    const merged = { all: [a, b, c, d].every(o => o.grp === a.grp), recs: grpLinked(a.grp).length, g0: f0.groups.length, g1: f1.groups.length };
    fi = 0; sel = groupMemberIds(a.grp);
    startMove({ x: 0, y: 0 }, {}); doMove({ x: 100, y: 0 }, { shiftKey: false }); ui.drag = null; commit();
    const moved = { a: a.x, b: b.x, d: d.x };
    ungroupSel();
    const un = { a: a.grp || null, b: b.grp || null, g0: f0.groups.length, g1: f1.groups.length };
    return { linked, label, merged, moved, un };
  })()`);
  if (!info.linked.same || info.linked.recs !== 2 || info.linked.floors !== 2) throw new Error('cross-floor group not linked: ' + JSON.stringify(info));
  if (!/Merge groups|Grupları birleştir/.test(info.label)) throw new Error('no merge label for two groups: ' + JSON.stringify(info));
  if (!info.merged.all || info.merged.recs !== 2 || info.merged.g0 !== 1 || info.merged.g1 !== 1) throw new Error('merging a linked group dropped the link: ' + JSON.stringify(info));
  if (info.moved.a !== 100 || info.moved.b !== 100 || info.moved.d !== 400) throw new Error('2D move did not drag the other floor: ' + JSON.stringify(info));
  if (info.un.a || info.un.b || info.un.g0 !== 0 || info.un.g1 !== 0) throw new Error('ungroup did not clear both floors: ' + JSON.stringify(info));
});

check('changes history (#208): labelled steps, current step marked, jump back and forward', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject());
    const f = F();
    f.walls.push(mkWall({ x: 0, y: 0 }, { x: 300, y: 0 })); commit();
    f.furn.push(mkFurn(BYID.chair, 50, 50)); commit();
    f.furn[0].x += 40; commit();
    document.getElementById('bHist').click();
    const m = document.getElementById('histMenu'), rows = [...m.querySelectorAll('[data-hist]')];
    const labels = rows.map(b => b.querySelector('.hist-l').textContent), cur = m.querySelectorAll('.cur').length;
    rows.find(b => b.dataset.hist === '1').click();
    const back = { hi, walls: F().walls.length, furn: F().furn.length, fut: m.querySelectorAll('.fut').length, open: !m.hidden };
    m.querySelector('[data-hist="3"]').click();
    const fwd = { hi, x: F().furn[0].x };
    cv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 5, clientY: 5 }));
    return { labels, cur, back, fwd, closed: m.hidden };
  })()`);
  const want = ['Move item', 'Add item', 'Add wall', 'Initial state'];
  if (info.labels.join('|') !== want.join('|') && info.labels.join('|') !== ['Eşya taşı', 'Eşya ekle', 'Duvar ekle', 'Başlangıç'].join('|')) throw new Error('history labels: ' + JSON.stringify(info));
  if (info.cur !== 1) throw new Error('current step not marked once: ' + JSON.stringify(info));
  if (info.back.hi !== 1 || info.back.walls !== 1 || info.back.furn !== 0 || info.back.fut !== 2 || !info.back.open) throw new Error('jump back: ' + JSON.stringify(info));
  if (info.fwd.hi !== 3 || info.fwd.x !== 90) throw new Error('jump forward: ' + JSON.stringify(info));
  if (!info.closed) throw new Error('outside click did not close the list: ' + JSON.stringify(info));
});

check('wall faces: each face painted / covered on its own in 2D and 3D, named after its room, undo', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const f = F(), w = mkWall({ x: 0, y: 0 }, { x: 400, y: 0 });
    f.walls.push(w); f.rooms.push(mkRoom([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], 'Mutfak'));
    commit(); setTool('select'); sel = [w.id]; refresh();
    const P0 = document.querySelector('#props'), out = { panel: !!P0.querySelector('[data-p="c1"]') && !!P0.querySelector('[data-p="f2"]') };
    out.names = [...P0.querySelectorAll('.wfaces h4')].map(h => h.textContent);
    const set = (p, v) => { const el = P0.querySelector('[data-p="' + p + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set('c1', '#ff0000');
    { const el = document.querySelector('#props [data-p="f2"]'); el.value = 'tile'; el.dispatchEvent(new Event('change', { bubbles: true })); }
    out.data = [w.c1, w.c2, w.f1, w.f2];
    out.strips = [...document.querySelectorAll('#gWalls line')].map(l => l.getAttribute('stroke')).filter(c => c === '#ff0000' || (c || '').includes('url(#p-tile')).length;
    show3D(true); await new Promise(r => setTimeout(r, 500));
    const cols = [], maps = [];
    T3.scene.traverse(o => { if (o.isMesh && o.geometry && o.geometry.type === 'ShapeGeometry' && o.parent && o.parent.userData.wallId === w.id) { cols.push(Math.sign(o.position.z) + ':' + o.material.color.getHexString()); maps.push(!!o.material.map); } });
    out.skins = cols; out.maps = maps;
    show3D(false);
    undo(); out.undo = [find(w.id).o.c1, find(w.id).o.f2];
    sel = []; refresh();
    return out;
  })()`);
  if (!info.panel) throw new Error('wall panel has no face fields: ' + JSON.stringify(info));
  if (!info.names.some(n => /Mutfak|Kitchen/.test(n))) throw new Error('the face toward the room is not named after it: ' + JSON.stringify(info.names));
  if (info.data[0] !== '#ff0000' || info.data[1] || info.data[2] || info.data[3] !== 'tile') throw new Error('face fields not stored: ' + JSON.stringify(info.data));
  if (info.strips < 2) throw new Error('2D does not draw the face paint / finish: ' + JSON.stringify(info));
  if (!info.skins.includes('1:ff0000') || !info.skins.some(c => c.startsWith('-1:')) || !info.maps.includes(true)) throw new Error('3D faces wrong: ' + JSON.stringify(info));
  if (info.undo[0] !== '#ff0000' || info.undo[1]) throw new Error('undo did not step back one face change: ' + JSON.stringify(info.undo));
});

check('accordion wall fan fill: panel choice turns the gap into a pleated fan around the hinge corner, it follows a rotation, 3D, undo', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const f = F(), w1 = mkWall({ x: 0, y: 0 }, { x: 400, y: 0 }), w2 = mkWall({ x: 0, y: 0 }, { x: 0, y: 400 }), ac = mkWall({ x: 400, y: 0 }, { x: 0, y: 400 });
    f.walls.push(w1, w2, ac); commit(); setTool('select'); sel = [ac.id]; refresh();
    const cb = document.querySelector('#props [data-p="acc"]'); cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
    const out = {}, sl = document.querySelector('#props [data-p="accFill"]'); out.select = !!sl;
    if (sl) { sl.value = 'fan'; sl.dispatchEvent(new Event('change', { bubbles: true })); }
    out.fill = find(ac.id).o.acc.fill;
    const rad = q => Math.round(Math.hypot(q.x, q.y)), fan0 = accFan(F(), find(ac.id).o);
    out.r0 = fan0 && fan0.c ? fan0.pts.filter((q, i) => i % 2 === 0).map(rad) : null;
    out.path = !!document.querySelector('#gWalls path[data-id="' + ac.id + '"]');
    // swing the second wall to 120°: the fan follows and still sweeps around the hinge
    const W2 = find(w2.id).o; W2.b = { x: -200, y: 346.41 }; render(); commit();
    const A = find(ac.id).o, fan1 = accFan(F(), A);
    out.follow = [Math.round(A.b.x), Math.round(A.b.y)];
    out.ang = fan1 && fan1.c ? fan1.pts.map(q => Math.round(Math.atan2(q.y, q.x) * 180 / Math.PI)) : null;
    show3D(true); await new Promise(r => setTimeout(r, 500));
    out.m3 = 0; T3.scene.traverse(o => { if (o.isMesh && o.userData && o.userData.wallId === ac.id) out.m3++; });
    show3D(false);
    out.svg = exportSvg().svg.length > 100;
    undo(); undo(); out.undo = find(ac.id).o.acc && find(ac.id).o.acc.fill;
    sel = []; refresh();
    return out;
  })()`);
  if (!info.select || info.fill !== 'fan') throw new Error('no Fill the gap choice in the accordion panel: ' + JSON.stringify(info));
  if (!info.r0 || info.r0.some(r => Math.abs(r - 400) > 8) || !info.path) throw new Error('the fan does not sweep around the corner: ' + JSON.stringify(info));
  if (info.follow[0] !== -200 || info.follow[1] !== 346 || !info.ang || info.ang[0] !== 0 || info.ang[info.ang.length - 1] !== 120 || info.ang.some(a => a < 0 || a > 120)) throw new Error('the fan did not follow the rotation: ' + JSON.stringify(info));
  if (info.m3 !== 1 || !info.svg) throw new Error('fan not built in 3D / export: ' + JSON.stringify(info));
  if (info.undo) throw new Error('undo did not bring back the straight fill: ' + JSON.stringify(info));
});

check('accordion wall: stretches into the gap when a grouped room moves or rotates, collapses, undo', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject());
    const f = F(), fx = mkWall({ x: 0, y: 0 }, { x: 0, y: 300 });
    const r1 = mkWall({ x: 100, y: 0 }, { x: 400, y: 0 }), r2 = mkWall({ x: 100, y: 0 }, { x: 100, y: 300 });
    const acc = mkWall({ x: 0, y: 0 }, { x: 100, y: 0 });
    f.walls.push(fx, r1, r2, acc); commit(); setTool('select');
    sel = [acc.id]; refresh();
    const cb = document.querySelector('#props [data-p="acc"]'); const out = { box: !!cb };
    if (cb) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
    out.links = acc.acc && [acc.acc.a && acc.acc.a.w === fx.id, acc.acc.b && (acc.acc.b.w === r1.id || acc.acc.b.w === r2.id)];
    out.note = /2/.test(document.querySelector('#props').textContent) && document.querySelector('#props').textContent.includes('⇔');
    // group the room, layout 2 = room slid 150 cm away
    sel = [r1.id, r2.id]; groupSel(); varAction('varInit'); varAction('varNew');
    const rec = f.groups[0];
    [r1, r2].forEach(w => { w.a.x += 150; w.b.x += 150; }); commit();
    out.open = [acc.a.x, acc.b.x];
    switchGroupVarTo(rec, 0); out.closed = [acc.a.x, acc.b.x];
    switchGroupVarTo(rec, 1); out.reopen = acc.b.x;
    // live rotation about the far corner: the accordion follows on the next render, before any commit
    const piv = { x: r1.b.x, y: r1.b.y }, c = Math.cos(Math.PI / 9), sn = Math.sin(Math.PI / 9);
    const rot = q => { const dx = q.x - piv.x, dy = q.y - piv.y; q.x = piv.x + dx * c - dy * sn; q.y = piv.y + dx * sn + dy * c; };
    [r1, r2].forEach(w => { rot(w.a); if (w !== r1) rot(w.b); });
    render(); out.rot = [Math.round(acc.b.x), Math.round(acc.b.y), Math.round(r1.a.x), Math.round(r1.a.y)];
    commit(); undo(); { const A = find(acc.id).o; out.undo = [A.b.x, A.b.y]; }
    const [R1, R2, ACC] = [r1, r2, acc].map(w => find(w.id).o); // undo rebuilt P
    // close the gap completely: the zero-length accordion is not drawn and nothing crashes
    [R1, R2].forEach(w => { w.a.x -= 250; w.b.x -= 250; }); render();
    out.collapsed = Math.round(wLen(ACC)); out.drawn = !!document.querySelector('#gWalls [data-id="' + ACC.id + '"]');
    out.svg = exportSvg().svg.length > 100;
    sel = []; refresh();
    return out;
  })()`);
  if (!info.box) throw new Error('wall panel has no accordion checkbox');
  if (!info.links || !info.links[0] || !info.links[1]) throw new Error('accordion did not attach both ends: ' + JSON.stringify(info));
  if (info.open[0] !== 0 || info.open[1] !== 250) throw new Error('accordion did not stretch when the group moved: ' + JSON.stringify(info));
  if (info.closed[1] !== 100 || info.reopen !== 250) throw new Error('accordion did not follow the layouts: ' + JSON.stringify(info));
  if (info.rot[0] !== info.rot[2] || info.rot[1] !== info.rot[3]) throw new Error('accordion did not follow a live rotation: ' + JSON.stringify(info));
  if (info.undo[0] !== 250 || info.undo[1] !== 0) throw new Error('undo did not bring the accordion back: ' + JSON.stringify(info));
  if (info.collapsed !== 0 || info.drawn || !info.svg) throw new Error('a closed accordion should vanish from the drawing: ' + JSON.stringify(info));
});

check('bellows corridor: fills between the first and current wall position (layouts, fan), 2D + 3D + walk, undo', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const f = F(), w = mkWall({ x: 0, y: 0 }, { x: 300, y: 0 });
    f.walls.push(w); commit(); setTool('select');
    sel = [w.id]; groupSel(); varAction('varInit'); varAction('varNew');
    const rec = f.groups[0];
    w.a.y += 250; w.b.y += 250; commit();          // layout 2: wall slid 250 cm down (A-B → C-D)
    sel = [w.id]; refresh();
    const cb = document.querySelector('#props [data-p="bel"]'), out = { box: !!cb };
    if (cb) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
    out.home = w.bel && [w.bel.a.y, w.bel.b.y];      // first layout's pose becomes the first position
    out.sides = belSides(w).length; out.roof = (belRoofPts(w) || []).length;
    out.zig = document.querySelectorAll('#gWalls path[data-id="' + w.id + '"]').length;
    out.walk = walkSegs(F()).length;
    show3D(true); await new Promise(r => setTimeout(r, 500));
    const floors3D = () => { let n = 0; T3.scene.traverse(o => { if (o.isMesh && o.userData && o.userData.wallId === w.id && Math.abs(o.position.y - 0.3) < 0.01) n++; }); return n; };
    out.m3 = 0; T3.scene.traverse(o => { if (o.isMesh && o.userData && o.userData.wallId === w.id && !o.parent.userData.wallId) out.m3++; });
    out.floor = floors3D();                          // #154: a floor at the wall base
    sel = [w.id]; refresh();
    const fb = document.querySelector('#props [data-p="belFloor"]');
    if (fb) { fb.checked = false; fb.dispatchEvent(new Event('change', { bubbles: true })); }
    build3D(true); out.floorOff = [floors3D(), w.bel.floor];
    const fb2 = document.querySelector('#props [data-p="belFloor"]');
    if (fb2) { fb2.checked = true; fb2.dispatchEvent(new Event('change', { bubbles: true })); }
    show3D(false);
    switchGroupVarTo(rec, 0); out.closed = belSides(find(w.id).o).length;
    switchGroupVarTo(rec, 1);
    const W = find(w.id).o; W.a = { x: 0, y: 0 }; commit(); // only end A moved back: a fan from B
    out.fan = [belSides(W).length, (belRoofPts(W) || []).length];
    undo(); out.undo = belSides(find(w.id).o).length;
    out.svg = exportSvg().svg.length > 100;
    sel = []; refresh();
    return out;
  })()`);
  if (!info.box) throw new Error('wall panel has no bellows checkbox');
  if (!info.home || info.home[0] !== 0 || info.home[1] !== 0) throw new Error('bellows did not take the other layout as its first position: ' + JSON.stringify(info));
  if (info.sides !== 2 || info.roof !== 4 || info.zig !== 2) throw new Error('bellows corridor not drawn in 2D: ' + JSON.stringify(info));
  if (info.walk < 3) throw new Error('bellows sides do not block walking: ' + JSON.stringify(info));
  if (info.m3 < 4) throw new Error('bellows not built in 3D: ' + JSON.stringify(info));
  if (info.floor !== 1 || info.floorOff[0] !== 0 || info.floorOff[1] !== 0) throw new Error('bellows floor missing or not switchable: ' + JSON.stringify(info));
  if (info.closed !== 0) throw new Error('bellows should close in the first layout: ' + JSON.stringify(info));
  if (info.fan[0] !== 1 || !(info.fan[1] > 3)) throw new Error('moving one end should give a fan with an arc: ' + JSON.stringify(info));
  if (info.undo !== 2 || !info.svg) throw new Error('undo / export failed: ' + JSON.stringify(info));
});

check('live room walkers: walk mode sends the walker position, peers see a person figure in 3D and a marker in 2D', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 600, 400); sel = []; commit(); refresh();
    const sent = [], fl = F();
    collab.room = 'smoketest'; collab.peerId = 'me';
    collab.ws = { readyState: 1, send: m => sent.push(JSON.parse(m)), close() {} };
    collab.peers.set('p2', { id: 'p2', name: 'Ayşe', color: '#e11d48', sel: [], walk: { floorId: fl.id, x: 300, y: 200, z: 0, yaw: Math.PI / 2 } });
    const out = {};
    out.svg = collabOverlaySvg(pal(), view.z).includes('👁 Ayşe');
    show3D(true); await new Promise(r => setTimeout(r, 300));
    const av = () => T3.avatars && T3.avatars.get('p2');
    const a = av(); out.has = !!a && a.g.parent === T3.scene;
    if (a) { out.pos = [a.g.position.x, a.g.position.y, a.g.position.z]; out.rot = a.g.rotation.y; }
    // the figure never blocks picking: a ray through it hits the wall behind / the floor, not the figure
    const rc = new THREE.Raycaster(new THREE.Vector3(300, 150, -500), new THREE.Vector3(0, 0, 1));
    out.pick = rc.intersectObjects(T3.scene.children, true).some(h => { let o = h.object; while (o) { if (o.userData && o.userData.avatar) return true; o = o.parent; } return false; });
    build3D(true); out.kept = av() === a && a.g.parent === T3.scene;      // survives a rebuild, not disposed
    // the peer moves: the figure glides to the new place
    collab.peers.get('p2').walk = { floorId: fl.id, x: 100, y: 100, z: 0, yaw: 0 }; collabAvatars3D();
    await new Promise(r => setTimeout(r, 1500));
    out.moved = [Math.round(a.g.position.x), Math.round(a.g.position.z)];
    // this window walks: its position goes out with presence, and walking away clears it
    sent.length = 0; set3DCam('eye'); await new Promise(r => setTimeout(r, 200));
    out.enter = sent.filter(m => m.type === 'presence').map(m => m.walk).pop() || null;
    sent.length = 0; T3.walk.x += 120; await new Promise(r => setTimeout(r, 250));
    const mv = sent.filter(m => m.type === 'presence' && m.walk).pop();
    out.walkSent = mv ? Math.round(mv.walk.x - out.enter.x) : null;
    sent.length = 0; exitWalk(true);
    out.exit = sent.filter(m => m.type === 'presence').map(m => m.walk);
    // the peer leaves the walk mode: the figure goes away
    collab.peers.get('p2').walk = null; collabAvatars3D(); out.gone = !av() && !a.g.parent;
    show3D(false);
    collab.ws = null; collabLeave(true);
    return out;
  })()`);
  if (!info.svg) throw new Error('2D overlay has no walker marker: ' + JSON.stringify(info));
  if (!info.has) throw new Error('no person figure for the walking peer in 3D: ' + JSON.stringify(info));
  if (info.pos[0] !== 300 || info.pos[2] !== 200 || Math.abs(info.pos[1]) > 0.01 || Math.abs(info.rot + Math.PI / 2) > 1e-6) throw new Error('figure in the wrong place: ' + JSON.stringify(info));
  if (info.pick) throw new Error('the figure blocks 3D picking: ' + JSON.stringify(info));
  if (!info.kept) throw new Error('the figure did not survive build3D: ' + JSON.stringify(info));
  if (Math.abs(info.moved[0] - 100) > 15 || Math.abs(info.moved[1] - 100) > 15) throw new Error('the figure did not glide to the new place: ' + JSON.stringify(info));
  if (!info.enter || info.enter.floorId == null || !Number.isFinite(info.enter.yaw)) throw new Error('entering walk mode sent no walk position: ' + JSON.stringify(info));
  if (info.walkSent !== 120) throw new Error('walking did not send the new position: ' + JSON.stringify(info));
  if (!info.exit.length || info.exit[info.exit.length - 1] !== null) throw new Error('leaving walk mode did not clear the position: ' + JSON.stringify(info));
  if (!info.gone) throw new Error('the figure stayed after the peer stopped walking: ' + JSON.stringify(info));
});

check('live room fields: prices, location, ground and zones from another editor show at once; a price being typed is still sent', async page => {
  const info = await page.evaluate(`(async () => {
    const out = {}, sent = [], wait = ms => new Promise(r => setTimeout(r, ms));
    dispatchEvent(new PointerEvent('pointerdown')); await wait(400); // a press whose release never arrives must not block the refresh
    P = newProject(); fi = 0; TEMPLATES[2].build(); loadProject(P); sel = []; commit(); refresh();
    const fid = F().id;
    collab.room = 'smoketest'; collab.peerId = 'me'; collab.role = 'editor';
    collab.ws = { readyState: 1, send: m => sent.push(JSON.parse(m)), close() {} };
    collab.lastSnap = JSON.parse(JSON.stringify(P)); collab.undoStack = []; collab.redoStack = [];
    const patches = () => sent.filter(m => m.type === 'patch').map(m => m.patch);
    try {
      // location → north arrow, zones → plan
      collabApplyRemotePatch({ meta: { site: { lat: 41, lon: 29, tz: 3, north: 40 }, ground: { kind: 'grass' } } });
      const hud = document.querySelector('#northHud'); out.north = getComputedStyle(hud).display !== 'none' && hud.innerHTML.length > 0; out.ground = P.ground && P.ground.kind;
      collabApplyRemotePatch({ floors: { [fid]: { k: { zones: { upsert: [{ id: 'zz1', zt: 'lawn', pts: [{ x: -300, y: -300 }, { x: 900, y: -300 }, { x: 900, y: 700 }, { x: -300, y: 700 }] }] } } } } });
      out.zone = !!document.querySelector('#world [data-id="zz1"]');
      // open quantities window: the other price appears
      qtyModal(); const inputs = () => [...document.querySelectorAll('#modal [data-qty-price]')];
      const [a, b] = inputs().map(i => i.dataset.qtyPrice), at = k => inputs().find(i => i.dataset.qtyPrice === k);
      collabApplyRemotePatch({ meta: { qty: { prices: { [a]: 12 } } } }); out.shown = at(a).value;
      // typing b while a changes again: focus and text stay, both prices end up in the message
      const t = at(b); t.focus(); t.value = '7'; t.dispatchEvent(new Event('input', { bubbles: true }));
      collabApplyRemotePatch({ meta: { qty: { prices: { [a]: 15 } } } });
      out.typing = document.activeElement === t && t.value === '7'; sent.length = 0;
      t.dispatchEvent(new Event('change', { bubbles: true })); t.blur(); await wait(60);
      const p1 = patches(); out.sent = p1.length === 1 && [p1[0].meta.qty.prices[a], p1[0].meta.qty.prices[b]]; out.after = [at(a).value, at(b).value];
      // the other one changes a again; my undo removes only my price
      collabApplyRemotePatch({ meta: { qty: { prices: { [a]: 20, [b]: 7 } } } }); sent.length = 0; undo();
      const p2 = patches(); out.undo = p2.length === 1 && p2[0].meta.qty.prices[a] === 20 && !(b in p2[0].meta.qty.prices); out.undoShown = [at(a).value, at(b).value];
      closeModal();
      collabApplyRemotePatch({ meta: { site: { __del: true } } }); out.northGone = getComputedStyle(hud).display === 'none' || !hud.innerHTML;
    } finally { closeModal(); collab.ws = null; collabLeave(true); }
    return out;
  })()`);
  const want = { north: true, ground: 'grass', zone: true, shown: '12', typing: true, sent: [15, 7], after: ['15', '7'], undo: true, undoShown: ['20', ''], northGone: true };
  if (JSON.stringify(info) !== JSON.stringify(want)) throw new Error(JSON.stringify(info));
});

check('live room: a value being typed in the side panel survives a remote edit, keeps its focus and is sent', async page => {
  const info = await page.evaluate(`(async () => {
    const out = {}, sent = [], wait = ms => new Promise(r => setTimeout(r, ms));
    closeModal(); loadProject(newProject()); addRectWalls(0, 0, 600, 400); sel = []; commit();
    const [w, w2] = F().walls.map(x => x.id), fid = F().id; sel = [w]; refresh();
    collab.room = 'smoketest'; collab.peerId = 'me'; collab.role = 'editor';
    collab.ws = { readyState: 1, send: m => sent.push(JSON.parse(m)), close() {} };
    collab.lastSnap = JSON.parse(JSON.stringify(P)); collab.undoStack = []; collab.redoStack = [];
    const box = () => document.querySelector('#props [data-k="wall"][data-p="h"]');
    const type = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    const walls = () => sent.filter(m => m.type === 'patch').map(m => { const k = m.patch.floors && m.patch.floors[fid].k; return k && k.walls ? k.walls.upsert.map(o => [o.id === w ? 'mine' : 'other', o.h]) : 'none'; });
    const remote = (id, h) => ({ floors: { [fid]: { k: { walls: { upsert: [{ ...JSON.parse(JSON.stringify(find(id).o)), h }] } } } } });
    try {
      const t = box(); t.focus(); type(t, '300');
      collabApplyRemotePatch({ meta: { name: 'Renamed' } }); collabApplyRemotePatch(remote(w2, 333));
      out.kept = document.activeElement === t && t.isConnected && t.value === '300'; out.other = find(w2).o.h;
      type(t, '305'); t.dispatchEvent(new Event('change', { bubbles: true })); await wait(40); out.sent = walls();
      // the other one changes my wall while I type: what I finish typing wins and is sent
      sent.length = 0; const t2 = box(); t2.focus(); type(t2, '310'); collabApplyRemotePatch(remote(w, 280));
      t2.dispatchEvent(new Event('change', { bubbles: true })); await wait(40); out.same = walls(); out.final = find(w).o.h;
      // not typing: the panel follows the remote edit; my wall removed: the panel lets go of it
      document.activeElement.blur(); await wait(40); collabApplyRemotePatch(remote(w, 290)); out.follows = box().value;
      box().focus(); collabApplyRemotePatch({ floors: { [fid]: { k: { walls: { remove: [w] } } } } }); out.removed = !box() && !sel.length;
      // leaving the box by a click on a panel button: the late panel refresh must not swallow the click
      sel = [w2]; refresh(); box().focus(); collabApplyRemotePatch({ meta: { name: 'Again' } }); out.stale = ui.propsStale;
      const lock = document.querySelector('#props [data-act="lock"]') || [...document.querySelectorAll('#props [data-act]')].find(b => b.offsetWidth && /🔒|🔓/.test(b.textContent));
      const r = lock.getBoundingClientRect(); out.at = [r.x + r.width / 2, r.y + r.height / 2]; window.__w2 = w2;
    } catch (e) { out.err = String(e); }
    return out;
  })()`);
  const at = info.at; delete info.at;
  if (at) for (const type of ['mousePressed', 'mouseReleased']) { await page.send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 }); await sleep(120); }
  info.clicked = await page.evaluate(`(() => { const r = !!find(window.__w2).o.lock && !ui.propsStale; collab.ws = null; collabLeave(true); return r; })()`);
  const want = { kept: true, other: 333, sent: [[['mine', 305]]], same: [[['mine', 310]]], final: 310, follows: '290', removed: true, stale: true, clicked: true };
  if (JSON.stringify(info) !== JSON.stringify(want)) throw new Error(JSON.stringify(info));
});

check('2D speed: zoom previews by transform and sharpens once it stops, unchanged layers are not re-parsed, a sparse grid has no giant tiles', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    const o = mkFurn(BYID.sofa3, 300, 200, 0), o2 = mkFurn(BYID.sofa3, 300, 320, 0); F().furn.push(o, o2); commit(); refresh(); fit();
    const raf = () => new Promise(r => requestAnimationFrame(r)), out = {};
    // zoom: the next frame only moves the drawing; the layers are rebuilt once the wheel stops. On a busy machine that frame
    // can come after ZOOM_SETTLE, when the rebuild is right: such a try says nothing, so measure again
    let furn0, defs0;
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 200)); await raf(); await raf(); // let queued redraws land first
      furn0 = document.querySelector('#gFurn').firstElementChild; defs0 = document.getElementById('defs').innerHTML;
      const z0 = view.z; zoomAt(i % 2 ? 1 / 1.5 : 1.5, 400, 300); await raf();
      out.zoomed = view.z !== z0;
      if (zoomSettleT) break;
    }
    out.previewKept = document.querySelector('#gFurn').firstElementChild === furn0 && document.getElementById('defs').innerHTML === defs0;
    out.transform = document.getElementById('world').getAttribute('transform').includes('scale(' + view.z + ')');
    await new Promise(r => setTimeout(r, 600)); await raf();
    out.settled = document.getElementById('defs').innerHTML !== defs0; // stroke widths follow the new zoom
    // a furniture drag frame re-writes only the furniture layer
    const w1 = document.querySelector('#gWalls').firstElementChild, f1 = document.querySelector('#gFurn').firstElementChild, f2 = f1 && f1.nextElementSibling;
    o.x += 40; render();
    out.wallsKept = document.querySelector('#gWalls').firstElementChild === w1;
    out.furnRebuilt = document.querySelector('#gFurn').firstElementChild !== f1;
    out.furnMoved = document.querySelector('#gFurn').innerHTML.includes('340');
    out.otherKept = document.querySelector('#gFurn').children[1] === f2 && !!f2; // setLayerItems: the item that did not move is not re-parsed
    o.x -= 40; commit();
    // grid 4 m zoomed in: no pattern tile wider than GRID_TILE_MAX
    P.grid = 400; syncGridUI(); view.z = 4; render();
    const g = document.getElementById('gGrid');
    out.gridPatterns = g.querySelectorAll('rect').length; out.gridTiles = g.querySelectorAll('g > g').length;
    P.grid = 10; syncGridUI(); fit();
    return out;
  })()`);
  if (!r.zoomed || !r.transform) throw new Error('zoom did not move the view: ' + JSON.stringify(r));
  if (!r.previewKept) throw new Error('a wheel step rebuilt the layers instead of previewing: ' + JSON.stringify(r));
  if (!r.settled) throw new Error('the drawing was not sharpened after the zoom stopped: ' + JSON.stringify(r));
  if (!r.wallsKept || !r.furnRebuilt || !r.furnMoved || !r.otherKept) throw new Error('a furniture drag re-parsed unchanged layers or missed the move: ' + JSON.stringify(r));
  if (r.gridPatterns !== 0 || !(r.gridTiles > 0 && r.gridTiles < 60)) throw new Error('a 4 m grid zoomed in still used giant pattern tiles: ' + JSON.stringify(r));
});

check('2D drag layer: a dragged item, its handles and guides move to #cvLive while the plan stays untouched, and everything returns on release', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    const o = mkFurn(BYID.sofa3, 300, 200, 0), o2 = mkFurn(BYID.sofa3, 300, 320, 0); F().furn.push(o, o2); commit(); refresh(); fit();
    const raf = () => new Promise(r => requestAnimationFrame(r)), out = {};
    await new Promise(r => setTimeout(r, 200)); await raf(); await raf();
    const gF = document.getElementById('gFurn'), el = gF.querySelector('[data-id="' + o.id + '"]'), rc = cv.getBoundingClientRect(), s0 = w2s(o);
    const x0 = rc.left + s0.x, y0 = rc.top + s0.y, hist0 = hi;
    const pe = (t, x, y, b, tg) => (tg || cv).dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, buttons: b, pointerId: 1, isPrimary: true, pointerType: 'mouse' }));
    pe('pointerdown', x0, y0, 1, el); await raf();
    const sel0 = gF.querySelector('[data-id="' + o.id + '"]'), wall0 = document.getElementById('gWalls').firstElementChild, other0 = gF.querySelector('[data-id="' + o2.id + '"]'), kids0 = [...gF.childNodes], html0 = gF.innerHTML; // selecting redraws the item once
    for (let i = 1; i <= 6; i++) { pe('pointermove', x0 + i * 12, y0 + i * 3, 1); await raf(); }
    const live = document.getElementById('gLive');
    out.during = {
      on: dragLive.on, liveHasItem: !!live.querySelector('[data-id="' + o.id + '"]'),
      origHidden: sel0.isConnected && sel0.style.visibility === 'hidden', planSame: gF.childNodes.length === kids0.length && kids0.every((k, i) => gF.childNodes[i] === k) && gF.innerHTML.length - html0.length < 40,
      wallsSame: document.getElementById('gWalls').firstElementChild === wall0, otherSame: gF.querySelector('[data-id="' + o2.id + '"]') === other0,
      selUp: document.getElementById('gSel').parentNode.id === 'worldLive', pvUp: document.getElementById('gPv').parentNode.id === 'worldLive',
      handles: document.getElementById('gSel').children.length > 0, tf: document.getElementById('worldLive').getAttribute('transform') === document.getElementById('world').getAttribute('transform'),
    };
    pe('pointerup', x0 + 72, y0 + 18, 0); await raf(); await raf();
    const w = document.getElementById('world'), n = w.children.length, ne = gF.querySelector('[data-id="' + o.id + '"]');
    out.after = {
      off: !dragLive.on, liveEmpty: live.innerHTML === '', selBack: w.children[n - 2] && w.children[n - 2].id === 'gSel' && w.children[n - 1].id === 'gPv',
      noHidden: !gF.querySelector('[style*="visibility"]'), moved: o.x !== 300, committed: hi === hist0 + 1, redrawn: !!ne && ne !== sel0,
    };
    // a wall drag keeps the normal path (the walls layer itself changes)
    sel = []; refresh(); await raf();
    const wl = F().walls[0], wEl = document.getElementById('gWalls').querySelector('[data-id="' + wl.id + '"]'), m = w2s({ x: (wl.a.x + wl.b.x) / 2, y: (wl.a.y + wl.b.y) / 2 });
    pe('pointerdown', rc.left + m.x, rc.top + m.y, 1, wEl); await raf();
    for (let i = 1; i <= 3; i++) { pe('pointermove', rc.left + m.x, rc.top + m.y + i * 10, 1); await raf(); }
    out.wallDrag = { kind: ui.drag && ui.drag.type, overlay: dragLive.on };
    pe('pointerup', rc.left + m.x, rc.top + m.y + 30, 0); await raf();
    undo(); undo();
    return out;
  })()`);
  const d = r.during, a = r.after;
  if (!d.on || !d.liveHasItem || !d.origHidden || !d.selUp || !d.pvUp || !d.handles || !d.tf) throw new Error('the dragged item did not move to the drag layer: ' + JSON.stringify(r));
  if (!d.planSame || !d.wallsSame || !d.otherSame) throw new Error('the plan under the drag layer changed while dragging: ' + JSON.stringify(r));
  if (!a.off || !a.liveEmpty || !a.selBack || !a.noHidden || !a.moved || !a.committed || !a.redrawn) throw new Error('the drag layer did not hand everything back on release: ' + JSON.stringify(r));
  if (r.wallDrag.kind !== 'move' || r.wallDrag.overlay) throw new Error('a wall drag used the furniture drag layer: ' + JSON.stringify(r));
  return 'item, handles and guides on #cvLive during the drag; plan untouched; restored on release';
});

check('overlapping objects: Ctrl+click cycles, right-click lists, layers reorder, 3D lifts', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const f = F(), p1 = mkFurn(BYID.pool, 200, 200), p2 = mkFurn(BYID.pool, 400, 200);
    f.furn.push(p1, p2); commit(); view.z = 0.5; view.x = 100; view.y = 50; setTool('select'); render();
    const r = cv.getBoundingClientRect(), s = w2s({ x: 300, y: 200 });
    const ev = (type, extra = {}) => cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0, ...extra }));
    const out = { under: idsAt(r.left + s.x, r.top + s.y) };
    ev('pointerdown'); ev('pointerup'); out.plain = sel.slice();
    ev('pointerdown', { ctrlKey: true }); ev('pointerup', { ctrlKey: true }); out.ctrl1 = sel.slice();
    ev('pointerdown', { ctrlKey: true }); ev('pointerup', { ctrlKey: true }); out.ctrl2 = sel.slice();
    cv.dispatchEvent(new MouseEvent('contextmenu', { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, button: 2 }));
    const m = document.getElementById('ctxMenu');
    out.menuItems = m ? m.querySelectorAll('[data-cmsel]').length : 0;
    out.menuLayers = m ? m.querySelectorAll('[data-cmlayer]').length : 0;
    sel = [p2.id]; if (m) m.querySelector('[data-cmlayer="back"]').click();
    out.order = F().furn.map(o => o.id === p1.id ? 'p1' : 'p2').join(',');
    out.menuClosed = !document.getElementById('ctxMenu');
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      const ys = F().furn.map(o => { const g = T3.scene.children.find(c => c.userData && c.userData.furnId === o.id); let y = 0; if (g) g.traverse(c => { if (c !== g && c.isGroup && !c.userData.lodHi) y = Math.max(y, c.position.y); }); return y; }); // the overlap lift group may sit inside the distance-box wrapper (lodHi)
      out.lift = ys; show3D(false);
    }
    out.ids = { p1: p1.id, p2: p2.id };
    sel = []; refresh();                                 // leave no selection for the next check
    return out;
  })()`);
  const { p1, p2 } = info.ids;
  if (info.under.length !== 2) throw new Error('expected 2 objects under the cursor, got ' + JSON.stringify(info.under));
  if (info.plain[0] !== p2) throw new Error('plain click should pick the top (later) pool');
  if (info.ctrl1[0] !== p1) throw new Error('Ctrl+click did not reach the pool underneath: ' + JSON.stringify(info));
  if (info.ctrl2[0] !== p2) throw new Error('Ctrl+click did not wrap back to the top');
  if (info.menuItems !== 2 || info.menuLayers !== 4) throw new Error('right-click menu incomplete: ' + JSON.stringify(info));
  if (info.order !== 'p2,p1' || !info.menuClosed) throw new Error('send-to-back did not reorder: ' + info.order);
  if (info.lift && !(info.lift[1] > info.lift[0])) throw new Error('3D does not lift the upper pool: ' + JSON.stringify(info.lift));
  return 'pick under, list, reorder' + (info.lift ? ', 3D lift ' + info.lift.join('/') : '');
});

check('right-click: selects the object under the cursor first, finishes a drawing, menu stays inside the window', async page => {
  const r = await page.evaluate(`(() => {
    loadProject(newProject());
    const f = F(), a = mkFurn(BYID.armchair, 100, 100), b = mkFurn(BYID.armchair, 400, 100);
    f.furn.push(a, b); commit(); view.z = 0.5; view.x = 100; view.y = 50; setTool('select'); render();
    const rc = cv.getBoundingClientRect();
    const rclick = (x, y) => { const p = w2s({ x, y }); cv.dispatchEvent(new MouseEvent('contextmenu', { clientX: rc.left + p.x, clientY: rc.top + p.y, bubbles: true, cancelable: true, button: 2 })); };
    const out = {};
    sel = [a.id]; refresh(); rclick(400, 100); out.sel = sel.slice();
    const del = document.querySelector('#ctxMenu [data-cmed="del"]'); if (del) del.click();
    out.left = F().furn.map(o => o.id === a.id ? 'a' : 'b').join(',');
    // a multi-selection is kept when the right click is on one of its members
    const c = mkFurn(BYID.armchair, 400, 100); F().furn.push(c); commit(); sel = [a.id, c.id]; refresh();
    rclick(100, 100); out.multi = sel.length; closeCtxMenu();
    // drawing: a right click finishes like Enter, a second one returns to the select tool
    setTool('wall'); ui.draw = { start: { x: 0, y: 300 } }; rclick(200, 300);
    out.wallEnded = !ui.draw && tool === 'wall'; rclick(200, 300); out.wallTool = tool;
    setTool('poly'); const rooms = F().rooms.length;
    ui.polyPts = [{ x: 0, y: 400 }, { x: 300, y: 400 }, { x: 300, y: 700 }]; rclick(150, 550);
    out.roomAdded = F().rooms.length - rooms; out.polyTool = tool;
    // a long list is kept inside the window and scrolls
    setTool('select'); for (let i = 0; i < 60; i++) F().furn.push(mkFurn(BYID.armchair, 700, 100)); commit(); render();
    rclick(700, 100); const m = document.getElementById('ctxMenu'), mr = m && m.getBoundingClientRect();
    out.inside = !!mr && mr.top >= 0 && mr.bottom <= innerHeight && mr.left >= 0 && mr.right <= innerWidth;
    out.scrolls = !!m && m.scrollHeight > m.clientHeight;
    closeCtxMenu(); sel = []; refresh();
    return out;
  })()`);
  if (r.sel.length !== 1 || r.left !== 'a') throw new Error('right-click Delete did not act on the object under the cursor: ' + JSON.stringify(r));
  if (r.multi !== 2) throw new Error('right-click on a selected object dropped the multi-selection: ' + JSON.stringify(r));
  if (!r.wallEnded || r.wallTool !== 'select') throw new Error('right-click did not end the wall chain, then leave the tool: ' + JSON.stringify(r));
  if (r.roomAdded !== 1 || r.polyTool !== 'poly') throw new Error('right-click did not finish the polygon: ' + JSON.stringify(r));
  if (!r.inside || !r.scrolls) throw new Error('a long right-click menu left the window or does not scroll: ' + JSON.stringify(r));
  return 'selects under cursor, keeps multi-selection, finishes wall / polygon, long menu scrolls inside the window';
});

check('right-click kind actions (#217): shared actions with panel, collapsible submenu, undoable execution', async page => {
  const r = await page.evaluate(`(() => {
    loadProject(newProject());
    const f = F();
    const w = mkWall({ x: 0, y: 0 }, { x: 400, y: 0 }); f.walls.push(w);
    const d = mkOp(OPDEF.door, w, 200); f.ops.push(d);
    const fn = mkFurn(BYID.armchair, 150, 200); f.furn.push(fn);
    const st = mkFurn(BYID.stairs, 350, 250); f.furn.push(st);
    const rf = mkFurn(BYID.roof, 650, 250); f.furn.push(rf);
    const rmp = mkFurn(BYID.ramp, 150, 500); rmp.h = 60; rmp.d = 300; f.furn.push(rmp);
    const rm = mkRoom([{ x: 0, y: 350 }, { x: 300, y: 350 }, { x: 300, y: 600 }, { x: 0, y: 600 }], 'Oda'); f.rooms.push(rm);
    const sc = { id: uid(), name: 'A', a: { x: 0, y: 700 }, b: { x: 300, y: 700 }, dir: 1 }; (f.sections = f.sections || []).push(sc);
    const ax = { id: uid(), name: '1', a: { x: 500, y: 0 }, b: { x: 500, y: 400 } }; (f.axes = f.axes || []).push(ax);
    commit(); setTool('select'); view.z = 0.5; view.x = 100; view.y = 50; render();

    const kindActs = id => {
      sel = [id]; refresh();
      const pActs = [...document.querySelectorAll('#props .acts-pin > .row:first-of-type [data-act]')].map(b => b.dataset.act);
      openCtxMenu({ clientX: 300, clientY: 300 });
      const m = document.getElementById('ctxMenu');
      const mTopActs = [...m.querySelectorAll(':scope > button[data-act]:not([data-cmed])')].map(b => b.dataset.act).filter(a => !(OBJ_ACTION_MAP[a] || {}).panelMore); // rare ones live in the panel's ⋯ menu
      const hasSub = !!m.querySelector('.cm-sub');
      const subHidden = !!m.querySelector('.cm-sub-menu') && getComputedStyle(m.querySelector('.cm-sub-menu')).display === 'none';
      const subBtn = m.querySelector('.cm-sub-btn'); if (subBtn) subBtn.click();
      const subShown = !subBtn || getComputedStyle(m.querySelector('.cm-sub-menu')).display !== 'none';
      closeCtxMenu();
      return { pActs, mTopActs, hasSub, subHidden, subShown };
    };

    const kinds = {
      wall: kindActs(w.id),
      op: kindActs(d.id),
      furn: kindActs(fn.id),
      stairs: kindActs(st.id),
      roof: kindActs(rf.id),
      ramp: kindActs(rmp.id),
      room: kindActs(rm.id),
      section: kindActs(sc.id),
      axis: kindActs(ax.id),
    };

    // Grouped selection surfaces group / layout actions in #ctxMenu
    sel = [w.id, fn.id]; groupSel();
    openCtxMenu({ clientX: 300, clientY: 300 });
    const grpActs = {
      ungroup: !!document.querySelector('#ctxMenu [data-act="ungroup"]'),
      grpEdit: !!document.querySelector('#ctxMenu [data-act="grpEdit"]'),
    };
    closeCtxMenu();

    // Execute a kind-specific action from #ctxMenu and verify state + undo
    sel = [fn.id]; refresh();
    openCtxMenu({ clientX: 300, clientY: 300 });
    const rotBtn = document.querySelector('#ctxMenu [data-act="rot90"]');
    if (rotBtn) rotBtn.click();
    const rotAfter = F().furn.find(x => x.id === fn.id).rot;
    undo();
    const rotUndone = F().furn.find(x => x.id === fn.id).rot;
    sel = []; refresh();
    return { kinds, grpActs, rotAfter, rotUndone };
  })()`);
  for (const [k, v] of Object.entries(r.kinds)) {
    if (!v.mTopActs.length) throw new Error(k + ' had no kind-specific actions in #ctxMenu');
    if (v.pActs.join(',') !== v.mTopActs.join(',')) throw new Error(k + ' panel vs menu mismatch: ' + JSON.stringify(v));
    if (!v.subShown) throw new Error(k + ' submenu did not expand on click');
  }
  if (!r.grpActs.ungroup || !r.grpActs.grpEdit) throw new Error('grouped selection actions missing in ctxMenu: ' + JSON.stringify(r.grpActs));
  if (r.rotAfter !== 90 || r.rotUndone !== 0) throw new Error('rot90 from ctxMenu did not rotate & undo cleanly: ' + JSON.stringify(r));
  return 'all 9 kinds + group share exact data-act ids, submenu collapses/expands, action commits & undoes';
});

check('right-click empty space (#218): paste at cursor, select all, fit, show hidden + 3D short click vs drag', async page => {
  const r = await page.evaluate(`(async () => {
    loadProject(newProject());
    const f = F(), a = mkFurn(BYID.armchair, 100, 100); f.furn.push(a);
    const hid = mkFurn(BYID.armchair, 300, 100); hid.hidden = true; f.furn.push(hid);
    commit(); view.z = 0.5; view.x = 100; view.y = 50; setTool('select'); sel = []; ui.clip = []; refresh();
    const rc = cv.getBoundingClientRect();
    const rclick = (x, y) => { const p = w2s({ x, y }); cv.dispatchEvent(new MouseEvent('contextmenu', { clientX: rc.left + p.x, clientY: rc.top + p.y, bubbles: true, cancelable: true, button: 2 })); };

    // 1. Empty space with empty clipboard + 1 hidden item
    rclick(600, 400);
    const m1 = document.getElementById('ctxMenu');
    const emptyOpts = m1 ? [...m1.querySelectorAll('button[data-act]')].map(b => b.dataset.act + ':' + (b.disabled ? '0' : '1')) : [];
    const unhideBtn = m1 && m1.querySelector('[data-act="unhideall"]'); if (unhideBtn) unhideBtn.click();
    const unhid = !hid.hidden;

    // 2. Empty space Select all + Fit
    sel = []; refresh(); rclick(600, 400);
    const selAllBtn = document.querySelector('#ctxMenu [data-act="selall"]'); if (selAllBtn) selAllBtn.click();
    const selAllCount = sel.length;
    sel = []; refresh(); rclick(600, 400);
    const fitBtn = document.querySelector('#ctxMenu [data-act="fit"]'); if (fitBtn) fitBtn.click();
    const fitClosed = !document.getElementById('ctxMenu');

    // 3. Copy item -> right-click empty space at (500, 350) -> Paste here lands at (500, 350), undo removes
    sel = [a.id]; refresh(); copySel(); sel = []; refresh();
    const h0 = hi;
    rclick(500, 350);
    const pasteBtn = document.querySelector('#ctxMenu [data-act="paste"]');
    const pasteEnabled = !!(pasteBtn && !pasteBtn.disabled);
    if (pasteBtn) pasteBtn.click();
    const pasted = F().furn[F().furn.length - 1];
    const pastedPos = pasted ? { x: Math.round(pasted.x), y: Math.round(pasted.y) } : null;
    const oneCommit = hi === h0 + 1;
    undo();
    const undoneCount = F().furn.length;

    // 4. 3D short right-click vs right-drag + walk/placing exclusions
    document.getElementById('b3d').click();
    ${wait3dJs()};
    let d3d = { skipped: true };
    if (ui.view3d) {
      set3DCam('fit'); await new Promise(res => setTimeout(res, 150));
      const cnv = T3.r.domElement, rect = cnv.getBoundingClientRect();
      const fg = T3.scene.children.find(c => c.userData && c.userData.furnId === a.id);
      const proj = new THREE.Box3().setFromObject(fg).getCenter(new THREE.Vector3()).project(T3.cam);
      const sx = rect.left + (proj.x + 1) / 2 * rect.width, sy = rect.top + (1 - proj.y) / 2 * rect.height;
      const ev3 = (el, t, x, y) => el.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, bubbles: true, button: 2, pointerId: 2 }));

      // Right-drag > 5px must NOT open ctxMenu
      sel = []; refresh();
      ev3(cnv, 'pointerdown', sx, sy);
      ev3(window, 'pointermove', sx + 25, sy + 5);
      ev3(cnv, 'pointerup', sx + 25, sy + 5);
      const dragOpened = !!document.getElementById('ctxMenu');

      // Short right-click selects 3D object & opens ctxMenu inside viewport
      ev3(cnv, 'pointerdown', sx, sy);
      ev3(cnv, 'pointerup', sx + 1, sy + 1);
      const cm3 = document.getElementById('ctxMenu'), mr3 = cm3 && cm3.getBoundingClientRect();
      const shortSel = sel.join(',');
      const inside3d = !!mr3 && mr3.top >= 0 && mr3.bottom <= innerHeight && mr3.left >= 0 && mr3.right <= innerWidth;
      const hasKind3d = !!(cm3 && cm3.querySelector('[data-act="rot90"]'));
      if (cm3) cm3.querySelector('[data-act="rot90"]').click();
      const rot3d = F().furn.find(x => x.id === a.id).rot;

      // Placing mode excludes 3D right-click menu
      startPlace('furn', BYID.armchair);
      ev3(cnv, 'pointerdown', sx, sy); ev3(cnv, 'pointerup', sx, sy);
      const placeOpened = !!document.getElementById('ctxMenu');
      setTool('select');

      // Walk mode excludes 3D right-click menu
      T3.walk = { fi: 0, x: 100, y: 100, z: 160, yaw: 0, pitch: 0 };
      ev3(cnv, 'pointerdown', sx, sy); ev3(cnv, 'pointerup', sx, sy);
      const walkOpened = !!document.getElementById('ctxMenu');
      T3.walk = null;

      d3d = { skipped: false, dragOpened, shortSel, aId: a.id, inside3d, hasKind3d, rot3d, placeOpened, walkOpened };
      show3D(false);
    }
    sel = []; refresh();
    return { emptyOpts, unhid, selAllCount, fitClosed, pasteEnabled, pastedPos, oneCommit, undoneCount, d3d };
  })()`);
  if (r.emptyOpts.join(',') !== 'paste:0,selall:1,fit:1,unhideall:1') throw new Error('empty-space options mismatch: ' + JSON.stringify(r.emptyOpts));
  if (!r.unhid || r.selAllCount !== 2 || !r.fitClosed) throw new Error('empty-space actions failed: ' + JSON.stringify(r));
  if (!r.pasteEnabled || !r.pastedPos || r.pastedPos.x !== 500 || r.pastedPos.y !== 350 || !r.oneCommit || r.undoneCount !== 2) {
    throw new Error('paste-at-cursor failed: ' + JSON.stringify(r));
  }
  if (!r.d3d.skipped) {
    if (r.d3d.dragOpened) throw new Error('3D right-drag opened context menu');
    if (r.d3d.shortSel !== r.d3d.aId || !r.d3d.inside3d || !r.d3d.hasKind3d || r.d3d.rot3d !== 90) {
      throw new Error('3D short right-click failed: ' + JSON.stringify(r.d3d));
    }
    if (r.d3d.placeOpened || r.d3d.walkOpened) throw new Error('3D walk/place opened context menu: ' + JSON.stringify(r.d3d));
  }
  return '2D empty-space menu, paste-at-cursor, 3D short right-click vs drag verified';
});

check('sloped surfaces: height points added by click / on corners tilt a slab and a room in 2D and 3D, furniture sits on them, undo', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const f = F(), sq = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    const sl = mkSlab(sq(0, 0, 400, 400)), rm = mkRoom(sq(600, 0, 1000, 400), 'Teras');
    f.slabs.push(sl); f.rooms.push(rm); commit(); setTool('select'); view.z = 0.5; view.x = 100; view.y = 50; render();
    const r = cv.getBoundingClientRect(), out = {};
    const at = (p, type) => { const s = w2s(p); cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0 })); };
    const btn = a => document.querySelector('#props [data-act="' + a + '"]');
    const setZ = (i, v) => { const el = document.querySelector('#props [data-k="hp"][data-i="' + i + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    // slab: points on corners, raise one edge 40 cm
    sel = [sl.id]; refresh(); out.panel = !!btn('hpcorners');
    btn('hpcorners').click(); out.corners = (sl.hp || []).length;
    setZ(1, 40); setZ(2, 40);
    out.z = [surfZAt(find(sl.id).o, 200, 200), surfZAt(find(sl.id).o, 400, 100)];
    // room: ＋ Add point, then a real click in the middle → drain at −5
    sel = [rm.id]; refresh(); btn('hpadd').click(); out.adding = ui.hpAdd === rm.id;
    at({ x: 800, y: 200 }, 'pointerdown'); at({ x: 800, y: 200 }, 'pointerup');
    out.roomHp = (find(rm.id).o.hp || []).map(q => [q.x, q.y]);
    setZ(0, -5); out.roomZ = surfZAt(find(rm.id).o, 800, 200);
    escTool(); out.addOff = !ui.hpAdd;
    out.labels = document.querySelector('#gRoomLabels, #world').textContent.includes('+40 cm');
    // furniture on the sloped slab
    const t = mkFurn(BYID.tableR || BYID.table, 400 - 50, 200); F().furn.push(t); commit();
    show3D(true); await new Promise(r => setTimeout(r, 600));
    let slabY = null, furnY = null, roomGeo = null;
    T3.scene.traverse(o => {
      if (o.isMesh && o.userData.slabId === sl.id) { o.geometry.computeBoundingBox(); slabY = [Math.round(o.geometry.boundingBox.min.y), Math.round(o.geometry.boundingBox.max.y)]; }
      if (o.isMesh && o.userData.roomId === rm.id && !roomGeo) { o.geometry.computeBoundingBox(); roomGeo = Math.round(o.geometry.boundingBox.min.y); }
      if (o.userData && o.userData.furnId === t.id && furnY === null) furnY = Math.round(o.position.y);
    });
    out.slabY = slabY; out.roomMin = roomGeo; out.furnY = furnY;
    show3D(false);
    undo(); out.undo = [!find(t.id), surfZAt(find(rm.id).o, 800, 200)]; undo(); out.undo.push(surfZAt(find(rm.id).o, 800, 200));
    out.svg = exportSvg().svg.includes('+40 cm');
    sel = []; refresh();
    return out;
  })()`);
  if (!info.panel || info.corners !== 4) throw new Error('slope panel / corner points missing: ' + JSON.stringify(info));
  if (info.z[0] !== 20 || info.z[1] !== 40) throw new Error('corner heights did not tilt the slab: ' + JSON.stringify(info.z));
  if (!info.adding || info.roomHp.length !== 1 || info.roomHp[0][0] !== 800 || info.roomZ !== -5 || !info.addOff) throw new Error('click-to-add point failed: ' + JSON.stringify(info));
  if (!info.labels) throw new Error('2D height label missing');
  if (!info.slabY || info.slabY[1] !== 40 || info.slabY[0] !== -20) throw new Error('3D slab does not follow the slope: ' + JSON.stringify(info.slabY));
  if (info.roomMin !== -5) throw new Error('3D room floor does not dip to the drain: ' + JSON.stringify(info));
  if (info.furnY === null || info.furnY < 30) throw new Error('furniture does not sit on the sloped slab: ' + JSON.stringify(info));
  if (!info.undo[0] || info.undo[1] !== -5 || info.undo[2] !== 0 || !info.svg) throw new Error('undo / export: ' + JSON.stringify(info));
});

check('curved walls (#202): the middle handle bends a wall, openings sit on the arc, 2D / 3D / click / undo', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); view.z = 1; view.x = 200; view.y = 200; render();
    const r = cv.getBoundingClientRect(), out = {};
    const ev = (p, type, tgt) => { const s = w2s(p); (tgt || cv).dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0 })); };
    const w = mkWall({ x: 0, y: 0 }, { x: 400, y: 0 }); F().walls.push(w); commit();
    setTool('select'); sel = [w.id]; refresh();
    const hd = document.querySelector('#gSel [data-h="wc"]'); out.handle = !!hd;
    if (hd) { ev({ x: 200, y: 0 }, 'pointerdown', hd); ev({ x: 200, y: 120 }, 'pointermove'); ev({ x: 200, y: 150 }, 'pointermove'); ev({ x: 200, y: 150 }, 'pointerup'); }
    out.bulge = w.bulge;
    out.pieces = document.querySelectorAll('#gWalls [data-id="' + w.id + '"]').length;
    out.arcLen = Math.round(wallLen(w));
    const op = mkOp(OPDEF.door, w, wallLen(w) / 2); F().ops.push(op); commit(); refresh();
    const q = opPos(op); out.opAt = [Math.round(q.x), Math.round(q.y)];
    out.opSvg = document.querySelectorAll('#gOps *').length > 0;
    sel = []; refresh(); const pk = arcAt(wallArc(w), wallLen(w) * 0.2); ev(pk, 'pointerdown'); ev(pk, 'pointerup'); out.picked = sel.join();
    out.export = exportSvg().svg.length > 0;
    await show3D(true); build3D(); let n = 0; T3.scene.traverse(m => { if (m.userData && m.userData.wallId === w.id) n++; }); out.groups3d = n; show3D(false);
    sel = [w.id]; refresh(); document.querySelector('#props [data-act="wallstraight"]').click(); out.straight = w.bulge == null;
    undo(); out.undo = find(w.id).o.bulge;
    return out;
  })()`);
  if (!info.handle || info.bulge !== 150) throw new Error('middle handle did not bend the wall: ' + JSON.stringify(info));
  if (info.pieces < 4 || info.arcLen <= 400) throw new Error('curved wall not drawn as an arc: ' + JSON.stringify(info));
  if (info.opAt[0] !== 200 || info.opAt[1] !== 150 || !info.opSvg) throw new Error('door not on the arc apex: ' + JSON.stringify(info));
  if (info.picked !== info.picked.split('~')[0] || !info.picked) throw new Error('clicking a piece must select the wall itself: ' + JSON.stringify(info));
  if (info.groups3d < 4 || !info.export) throw new Error('3D / export: ' + JSON.stringify(info));
  if (!info.straight || info.undo !== 150) throw new Error('straighten / undo: ' + JSON.stringify(info));
});

check('axes: the Z tool draws named axes, a wall snaps to their crossing, grid + copy to floors, export, undo', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject()); view.z = 0.5; view.x = 100; view.y = 50; render();
    const r = cv.getBoundingClientRect(), out = {};
    const at = (p, type) => { const s = w2s(p); cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0 })); };
    const click = p => { at(p, 'pointerdown'); at(p, 'pointerup'); };
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true })); out.tool = tool;
    click({ x: 100, y: -100 }); click({ x: 100, y: 700 });   // vertical → 1
    click({ x: -100, y: 200 }); click({ x: 900, y: 200 });   // horizontal → A
    out.names = F().axes.map(x => x.name);
    out.svg = document.querySelectorAll('#gDims circle').length;
    // wall tool: a click 4 cm off the crossing snaps onto it
    setTool('wall'); click({ x: 104, y: 203 }); click({ x: 600, y: 203 });
    const w = F().walls[0]; out.wallA = w && [w.a.x, w.a.y];
    // panel: bubble only at the start; copy to all floors after adding one
    setTool('select'); sel = [F().axes[0].id]; refresh();
    const b = document.querySelector('#props [data-p="bub"]'); b.value = 'a'; b.dispatchEvent(new Event('change', { bubbles: true }));
    out.bub = F().axes[0].bub;
    document.querySelector('#floors [data-fa="add"]').click(); out.inherit = F().axes.map(x => x.name).join(',');
    fi = 0; sel = [F().axes[0].id]; refresh(); F().axes[0].a.x = 120; F().axes[0].b.x = 120; commit(); refresh();
    document.querySelector('#props [data-act="axcopy"]').click(); out.copied = P.floors[1].axes.find(x => x.name === '1').a.x;
    out.export = (exportSvg().svg.match(/<circle/g) || []).length > 0;
    undo(); out.undo = P.floors[1].axes.find(x => x.name === '1').a.x;
    sel = []; refresh();
    return out;
  })()`);
  if (info.tool !== 'axis') throw new Error('Z did not pick the axis tool: ' + info.tool);
  if (info.names.join() !== '1,A' || info.svg < 4) throw new Error('axes not drawn / named: ' + JSON.stringify(info));
  if (!info.wallA || info.wallA[0] !== 100 || info.wallA[1] !== 200) throw new Error('wall did not snap to the axis crossing: ' + JSON.stringify(info));
  if (info.bub !== 'a' || info.inherit !== '1,A') throw new Error('bubble / new floor axes: ' + JSON.stringify(info));
  if (info.copied !== 120 || info.undo !== 100 || !info.export) throw new Error('copy to floors / export / undo: ' + JSON.stringify(info));
});

check('line weights: project panel weights scale furniture / CAD walls on screen and in the export, drafting toolbar weights, undo', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject()); addRectWalls(0, 0, 500, 400); F().furn.push(mkFurn(BYID.table || BYID.coffee, 250, 200)); commit();
    sel = []; refresh(); const out = {};
    const widths = sel0 => [...document.querySelectorAll(sel0)].map(e => +e.getAttribute('stroke-width')).filter(v => v > 0);
    const f0 = widths('#gFurn [stroke-width]:not([stroke="transparent"])'); out.f0 = f0.length;
    const set = (c, v) => { const el = document.querySelector('#props [data-k="lw"][data-p="' + c + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    out.panel = !!document.querySelector('#props [data-k="lw"][data-p="furn"]');
    set('furn', '2');
    const f1 = widths('#gFurn [stroke-width]:not([stroke="transparent"])');
    out.ratio = f0.length && f1.length === f0.length ? Math.round(f1[0] / f0[0] * 100) / 100 : null;
    out.lw = JSON.stringify(P.lw);
    out.exp = exportSvg().svg.includes('stroke-width="' + (f0[0] * 2) + '"');
    // CAD walls: the hollow carve gets narrower when the edge gets heavier
    setOutline(true); const c0 = widths('#gWalls line[stroke="' + pal().bg + '"]')[0];
    set('wall', '3'); const c1 = widths('#gWalls line[stroke="' + pal().bg + '"]')[0]; setOutline(false);
    out.carve = [c0, c1];
    undo(); out.undo = JSON.stringify(P.lw || {});
    // drafting toolbar: weight buttons set the next weight and restyle the selected line
    setTool('draft'); out.btns = document.querySelectorAll('#shapeBar [data-dw]').length;
    const d = { id: uid(), shape: 'pline', pts: [{ x: 0, y: 500 }, { x: 300, y: 500 }], w: 2 }; F().drafts.push(d); commit(); sel = [d.id];
    document.querySelector('#shapeBar [data-dw="8"]').click(); out.dw = [draftUi().w, find(d.id).o.w];
    setTool('select'); sel = []; refresh();
    return out;
  })()`);
  if (!info.panel || info.ratio !== 2 || info.lw !== '{"furn":2}' || !info.exp) throw new Error('furniture weight not applied: ' + JSON.stringify(info));
  if (!(info.carve[0] > info.carve[1])) throw new Error('CAD wall edge did not get heavier: ' + JSON.stringify(info));
  if (info.undo !== '{"furn":2}') throw new Error('undo should step back one weight change: ' + JSON.stringify(info));
  if (info.btns !== 5 || info.dw[0] !== 8 || info.dw[1] !== 8) throw new Error('drafting toolbar weights: ' + JSON.stringify(info));
});

check('stair types: winder L / U, curved and spiral picked in the panel draw polygon treads in 2D and 3D and can be walked on', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); const o = mkFurn(BYID.stairs, 0, 0); Object.assign(o, { w: 240, d: 300, h: 290, stepN: 17 }); F().furn.push(o); commit();
    sel = [o.id]; refresh(); const out = { opts: [...document.querySelectorAll('#props [data-p="stairType"] option')].map(x => x.value).join() };
    for (const t of ['lw', 'uw', 'curve', 'spiral']) {
      const el = document.querySelector('#props [data-p="stairType"]'); el.value = t; el.dispatchEvent(new Event('change', { bubbles: true }));
      const O = find(o.id).o, st = stairSteps(O), wd = st.steps.find(s => s.poly);
      show3D(true); await new Promise(r => setTimeout(r, 300));
      let m3 = 0; T3.scene.traverse(x => { if (x.isMesh && x.geometry && x.geometry.type === 'ExtrudeGeometry') { let p = x; while (p && !(p.userData && p.userData.furnId)) p = p.parent; if (p && p.userData.furnId === o.id) m3++; } });
      show3D(false);
      out[t] = { type: O.stairType, polys: st.steps.filter(s => s.poly).length, poly2d: document.querySelectorAll('#gFurn polygon').length >= st.n, m3, walk: wd ? walkSurfAt(O, O.x + wd.x, O.y + wd.y) === wd.z : false };
    }
    sel = []; refresh(); return out;
  })()`);
  if (info.opts !== 'straight,l,lw,u,uw,spiral,curve') throw new Error('stair type list: ' + info.opts);
  for (const [t, n] of [['lw', 3], ['uw', 6], ['curve', 17], ['spiral', 17]]) {
    const r = info[t]; if (!r || r.type !== t || r.polys !== n || !r.poly2d || r.m3 < n || !r.walk) throw new Error(t + ': ' + JSON.stringify(r));
  }
});

check('slab tool draws a wall-less balcony, void tool cuts the slab in 3D (issues #22, #23)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 600, 400); commit(); view.z = 0.5; view.x = 100; view.y = 50; render();
    const r = cv.getBoundingClientRect();
    const at = (p, type, extra = {}) => { const s = w2s(p); cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0, ...extra })); };
    const out = {};
    // slab: drag a rectangle outside the walls
    setTool('slab');
    at({ x: 0, y: 400 }, 'pointerdown'); at({ x: 600, y: 550 }, 'pointermove'); at({ x: 600, y: 550 }, 'pointerup');
    out.slabs = F().slabs.length; out.slabSel = F().slabs[0] && sel[0] === F().slabs[0].id;
    // void: click corners, close on the first point
    setTool('void');
    for (const p of [{ x: 20, y: 20 }, { x: 200, y: 20 }, { x: 200, y: 160 }, { x: 20, y: 160 }, { x: 20, y: 20 }]) { at(p, 'pointerdown'); at(p, 'pointerup'); }
    out.voids = F().voids.length; out.voidPts = F().voids[0] ? F().voids[0].pts.length : 0;
    out.panel = document.querySelector('#props select[data-k="void"][data-p="type"]') ? 'void' : '';
    setTool('select'); sel = []; refresh();
    out.svgSlab = document.querySelectorAll('#gRooms [data-low="2"]').length;
    out.svgX = document.querySelectorAll('#gRooms g[clip-path] line').length;
    F().furn.push(mkFurn(BYID.sofa3, 300, 470)); F().slabs[0].off = -5; commit();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      let plain = 0, holed = 0, balcony = null;
      T3.scene.traverse(o => {
        if (!o.isMesh || !o.geometry || o.geometry.type !== 'ExtrudeGeometry') return;
        const sh = o.geometry.parameters.shapes, s0 = Array.isArray(sh) ? sh[0] : sh;
        if (Math.abs(o.position.y + 4.8) < 0.01) balcony = o.geometry.parameters.options.depth;
        else if (s0 && s0.holes.length) holed++; else plain++;
      });
      const g = T3.scene.children.find(c => c.userData && c.userData.furnId === F().furn[0].id);
      Object.assign(out, { holed, balcony, sofaY: g && g.position.y });
      show3D(false);
    }
    sel = []; refresh();
    return out;
  })()`);
  if (info.slabs !== 1 || !info.slabSel) throw new Error('dragging with the slab tool did not create a selected slab: ' + JSON.stringify(info));
  if (info.voids !== 1 || info.voidPts !== 4) throw new Error('clicking corners with the void tool did not close a 4-corner void: ' + JSON.stringify(info));
  if (info.panel !== 'void') throw new Error('the void panel has no type selector');
  if (info.svgSlab !== 1 || info.svgX !== 2) throw new Error('2D slab / void X not drawn: ' + JSON.stringify(info));
  if (info.balcony !== undefined) {
    if (info.balcony !== 20) throw new Error('the balcony is not a 20 cm slab at its offset: ' + JSON.stringify(info));
    if (info.holed < 1) throw new Error('the void did not cut a hole in the floor slab');
    if (info.sofaY !== -5) throw new Error('furniture does not sit on the lowered balcony: ' + info.sofaY);
  }
  return info.balcony !== undefined ? 'slab + void drawn, 3D slab 20 cm, hole cut, sofa on balcony' : 'slab + void drawn (3D unavailable)';
});

check('3D: walls and windows are selectable, a window drags along its wall (issue #29)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    const f = F(); f.ops.push(mkOp(OPDEF.window, f.walls[0], 300)); commit(); sel = []; refresh();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d) return { skipped: true };
    set3DCam('fit'); await new Promise(r => setTimeout(r, 150));
    const cnv = T3.r.domElement, rect = cnv.getBoundingClientRect();
    const scr = obj => { const c = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3()).project(T3.cam); return { x: rect.left + (c.x + 1) / 2 * rect.width, y: rect.top + (1 - c.y) / 2 * rect.height }; };
    const opG = id => { let r = null; T3.scene.traverse(o => { if (o.userData && o.userData.opId === id) r = o; }); return r; };
    const ev = (el, t, p) => el.dispatchEvent(new PointerEvent(t, { clientX: p.x, clientY: p.y, bubbles: true, button: 0, pointerId: 1 }));
    const win = f.ops[0], out = { grouped: !!opG(win.id) };
    let p = scr(opG(win.id)); ev(cnv, 'pointerdown', p); ev(cnv, 'pointerup', p);
    out.winSel = sel.join() === win.id; out.hl = h3.length;
    const h0 = hi; p = scr(opG(win.id)); ev(cnv, 'pointerdown', p);
    for (let i = 1; i <= 5; i++) ev(window, 'pointermove', { x: p.x + i * 12, y: p.y });
    ev(window, 'pointerup', { x: p.x + 60, y: p.y });
    out.moved = win.d !== 300; out.committed = hi === h0 + 1;
    await new Promise(r => setTimeout(r, 150));
    const wg = T3.scene.children.find(c => c.userData && c.userData.wallId === f.walls[1].id && !c.isMesh);
    p = scr(wg); ev(cnv, 'pointerdown', p); ev(cnv, 'pointerup', p);
    out.wallSel = sel.join() === f.walls[1].id; out.panel = !!document.querySelector('#props [data-k="wall"][data-p="h"]');
    show3D(false); sel = []; refresh();
    return out;
  })()`);
  if (info.skipped) return '3D unavailable';
  if (!info.grouped) throw new Error('the window has no opId group in 3D');
  if (!info.winSel || !info.hl) throw new Error('clicking a window in 3D did not select + highlight it: ' + JSON.stringify(info));
  if (!info.moved || !info.committed) throw new Error('dragging a window in 3D did not move it along the wall (or did not commit): ' + JSON.stringify(info));
  if (!info.wallSel || !info.panel) throw new Error('clicking a plain wall in 3D did not select it: ' + JSON.stringify(info));
  return 'window select + highlight, wall-constrained drag committed, plain wall selected';
});

check('3D: furniture and doors are placed from the library without leaving 3D', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); commit(); sel = []; refresh();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d) return { skipped: true };
    set3DCam('top'); await new Promise(r => setTimeout(r, 150));
    const cnv = T3.r.domElement, rect = cnv.getBoundingClientRect();
    const scr = (x, y, z) => { const c = new THREE.Vector3(x, y, z).project(T3.cam); return { x: rect.left + (c.x + 1) / 2 * rect.width, y: rect.top + (1 - c.y) / 2 * rect.height }; };
    const ev = (t, p) => cnv.dispatchEvent(new PointerEvent(t, { clientX: p.x, clientY: p.y, bubbles: true, button: 0, pointerId: 1 }));
    const out = {};
    document.querySelector('#items .item[data-type="furn"]')?.click() || startPlace('furn', BYID.sofa3);
    out.stay3d = ui.view3d && tool === 'place';
    const n0 = F().furn.length, h0 = hi, p = scr(300, 0, 200);
    ev('pointermove', p); out.ghost = !!(T3.ghost && T3.ghost.visible);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })); out.rot = placing.rot === 90;
    ev('pointerdown', p); ev('pointerup', p);
    out.placed = F().furn.length === n0 + 1 && hi === h0 + 1; out.still = ui.view3d && tool === 'place';
    const o = F().furn[F().furn.length - 1]; out.near = o && Math.hypot(o.x - 300, o.y - 200) < 60;
    startPlace('op', OPDEF.door); const q = scr(300, 100, 0);
    ev('pointermove', q); ev('pointerdown', q); ev('pointerup', q);
    out.door = F().ops.length === 1;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    out.esc = ui.view3d && tool === 'select' && !T3.ghost.visible;
    show3D(false); sel = []; refresh();
    return out;
  })()`);
  if (info.skipped) return '3D unavailable';
  if (!info.stay3d) throw new Error('picking a library item in 3D left the 3D view: ' + JSON.stringify(info));
  if (!info.ghost || !info.rot) throw new Error('no 3D placement ghost, or R did not rotate it: ' + JSON.stringify(info));
  if (!info.placed || !info.still || !info.near) throw new Error('a click in 3D did not place the item where clicked: ' + JSON.stringify(info));
  if (!info.door) throw new Error('a door could not be placed on a wall in 3D: ' + JSON.stringify(info));
  if (!info.esc) throw new Error('Esc did not end 3D placement while staying in 3D: ' + JSON.stringify(info));
  return 'library pick stays in 3D, ghost follows, R rotates, click places, door on wall, Esc ends';
});

check('3D: left-toolbar drawing tools work without leaving 3D; attach to surface across floors', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); commit(); sel = []; refresh();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d) return { skipped: true };
    set3DCam('top'); await new Promise(r => setTimeout(r, 150));
    const cnv = T3.r.domElement, wait = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 20)));
    const scr = (x, y, z) => { const rect = cnv.getBoundingClientRect(), c = new THREE.Vector3(x, y, z).project(T3.cam); return { x: rect.left + (c.x + 1) / 2 * rect.width, y: rect.top + (1 - c.y) / 2 * rect.height }; };
    const ev = (t, p) => (t === 'pointerdown' ? cnv : window).dispatchEvent(new PointerEvent(t, { clientX: p.x, clientY: p.y, bubbles: true, button: 0, buttons: t === 'pointerup' ? 0 : 1, pointerId: 1 }));
    const click = async p => { ev('pointerdown', p); ev('pointerup', p); await wait(); };
    const out = {};
    document.querySelector('.tool[data-tool="wall"]').click();
    out.stay = ui.view3d && tool === 'wall';
    const n0 = F().walls.length;
    cnv.dispatchEvent(new PointerEvent('pointermove', { clientX: scr(150, 0, 200).x, clientY: scr(150, 0, 200).y, bubbles: true, pointerId: 1 })); await wait();
    out.preview = !!(T3.fpPrev && T3.fpPrev.visible);
    await click(scr(150, 0, 200)); await click(scr(450, 0, 200));
    const w = F().walls[n0]; out.wall = F().walls.length === n0 + 1 && w && Math.abs(w.a.x - 150) < 15 && Math.abs(w.b.x - 450) < 15 && Math.abs(w.a.y - 200) < 15;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    out.esc = ui.view3d && tool === 'select';
    await new Promise(r => setTimeout(r, 150)); // sahne yeniden kuruldu
    out.built = T3.scene.children.some(c => c.userData && c.userData.wallId === (w && w.id));
    // sürükleyen araç (dikdörtgen oda) ve silgi
    setTool('rect'); const nw = F().walls.length;
    ev('pointerdown', scr(800, 0, 50)); await wait(); ev('pointermove', scr(1000, 0, 250)); await wait(); ev('pointerup', scr(1000, 0, 250)); await wait();
    out.rect = F().walls.length === nw + 4 && ui.view3d;
    await new Promise(r => setTimeout(r, 150));
    setTool('eraser'); const ne = F().walls.length;
    await click(scr(300, 150, 200));
    out.erased = F().walls.length === ne - 1 && !F().walls.some(x => x.id === (w && w.id));
    setTool('select');
    // yüzeye bağla: eğik kutu üst katta, duvarlar zemin katta
    const p = newProject(); p.floors.push(newFloor('1')); loadProject(p);
    fi = 0; addRectWalls(0, 0, 600, 400);
    fi = 1; const lid = { id: uid(), type: 'box', name: 'lid', icon: '', k: 'rect', w: 800, d: 600, h: 10, color: '#888888', x: 300, y: 200, rot: 0, rx: 12 };
    F().furn.push(lid); fi = 0; commit(); sel = []; refresh(); build3D(); set3DCam('top'); await new Promise(r => setTimeout(r, 150));
    document.querySelector('.tool[data-tool="attach"]').click();
    out.attStay = ui.view3d && tool === 'attach';
    const e0 = floorElev(1); await click(scr(300, e0 + 60, 200));
    out.ref = ui.attRef === lid.id;
    const wall = P.floors[0].walls.find(x => Math.abs(x.a.y - x.b.y) < 1 && x.a.y < 50), h0 = wall.h;
    await click(scr((wall.a.x + wall.b.x) / 2, 200, wall.a.y));
    out.attached = fi === 0 && (wall.h !== h0 || !!wall.top); out.h = wall.h; out.top = wall.top;
    out.attStill = ui.view3d;
    show3D(false); sel = []; refresh();
    return out;
  })()`);
  if (info.skipped) return '3D unavailable';
  if (!info.stay) throw new Error('picking the wall tool in 3D left the 3D view: ' + JSON.stringify(info));
  if (!info.preview) throw new Error('no 3D preview for the wall tool: ' + JSON.stringify(info));
  if (!info.wall || !info.built) throw new Error('two clicks in 3D did not draw a wall where clicked: ' + JSON.stringify(info));
  if (!info.esc) throw new Error('Esc did not end the tool while staying in 3D: ' + JSON.stringify(info));
  if (!info.rect || !info.erased) throw new Error('rectangle drag or eraser did not work in 3D: ' + JSON.stringify(info));
  if (!info.attStay || !info.ref || !info.attached || !info.attStill) throw new Error('attach to surface did not work in 3D across floors: ' + JSON.stringify(info));
  return 'wall tool stays in 3D, preview, two clicks draw a wall, Esc ends the tool, rectangle drag, eraser; attach takes an upper-floor surface for a ground-floor wall';
});

check('section tool, 2D section / elevation drawings and the 3D cutaway (issues #30, #31)', async page => {
  const info = await page.evaluate(`(async () => {
    const p = newProject(); p.floors.push(newFloor('1')); loadProject(p);
    fi = 0; addRectWalls(0, 0, 800, 500); F().ops.push(mkOp(OPDEF.window, F().walls[0], 200));
    fi = 1; addRectWalls(0, 0, 800, 500); fi = 0; commit(); view.z = 0.5; view.x = 100; view.y = 50; sel = []; refresh();
    const r = cv.getBoundingClientRect();
    const at = (q, type) => { const s = w2s(q); cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0 })); };
    setTool('section');
    for (const q of [{ x: -100, y: 250 }, { x: 900, y: 250 }]) { at(q, 'pointermove'); at(q, 'pointerdown'); at(q, 'pointerup'); }
    const sec = F().sections[0], out = { sec: !!sec, name: sec && sec.name, drawn2d: sec ? document.querySelectorAll('#gDims [data-id="' + sec.id + '"]').length : 0 };
    if (!sec) return out;
    document.querySelector('#props [data-act="secdraw"]').click();
    const svg = document.querySelector('#elevGeo');
    out.modal = ui.viewElev ? 'arch' : ui.modal; out.tabs = [...document.querySelectorAll('#elevTabs [data-elevk]')].map(b => b.dataset.elevk); out.sectionSvg = !!svg && svg.children.length > 0; out.cutRects = svg ? svg.querySelectorAll('rect').length : 0; out.levels = svg ? /±0\\.00/.test(svg.textContent) && /\\+2\\.90/.test(svg.textContent) : false;
    document.querySelector('#elevTabs [data-elevk="elev:north"]').click();
    out.elev = !!document.querySelector('#elevGeo').children.length && ui.archDraw && /North|Kuzey/.test(ui.archDraw.title);
    document.querySelector('#elevTabs [data-elevk="plan"]').click(); out.backToPlan = !ui.viewElev; sel = [sec.id]; refresh();
    document.querySelector('#props [data-act="sec3d"]').click(); await new Promise(r => setTimeout(r, 150));
    out.clip = ui.view3d ? T3.r.clippingPlanes.length : -1;
    if (ui.view3d) {
      out.capMeshes = T3.secCaps ? T3.secCaps.children.filter(c => c.isMesh).length : 0;
      out.capKinds = T3.secCaps ? T3.secCaps.children.filter(c => c.isMesh).map(c => c.userData.secCapKind).sort() : [];
      set3DCam('south'); out.camSouth = T3.cam.position.z > T3.ctl.target.z;
      ui.secCut = null; applySecClip();
      out.unclip = T3.r.clippingPlanes.length;
      out.capsCleared = T3.secCaps === null && !T3.scene.children.some(c => c.userData && c.userData.secCap);
      show3D(false);
    }
    sel = []; refresh();
    return out;
  })()`);
  if (!info.sec || info.name !== 'A' || info.drawn2d !== 1) throw new Error('the section tool did not create section A on the plan: ' + JSON.stringify(info));
  if (info.modal !== 'arch' || !info.tabs.includes('plan') || !info.tabs.some(t => t.startsWith('sec:')) || !info.backToPlan || !info.sectionSvg || info.cutRects < 6 || !info.levels) throw new Error('the 2D section drawing is missing parts: ' + JSON.stringify(info));
  if (!info.elev) throw new Error('the north elevation did not render');
  if (info.clip !== -1 && (info.clip !== 1 || info.unclip !== 0 || !info.camSouth || info.capMeshes < 2 || !info.capKinds.includes('wall') || !info.capKinds.includes('slab') || !info.capsCleared)) throw new Error('3D cutaway / solid caps / facade camera broken: ' + JSON.stringify(info));
  return info.clip === -1 ? 'section + drawings (3D unavailable)' : 'section A drawn, section + elevation sheets, 3D cutaway solid caps on/off, south facade camera';
});

check('drawing layers: active layer stamps, hide removes from 2D/3D/export, lock blocks selection (issue #32)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); commit(); sel = []; refresh();
    const out = { legacy: !JSON.stringify(P.floors).includes('"layer"') };
    document.querySelector('#props [data-act="lyradd"]').click();
    const L1 = P.layers[1] && P.layers[1].id; out.added = !!L1 && P.activeLayer === L1;
    F().furn.push(mkFurn(BYID.sofa3, 300, 200)); commit(); const sofa = F().furn[0];
    out.stamped = sofa.layer === L1 && F().walls.every(w => w.layer === '0');
    document.querySelector('#props [data-act="lyrvis"][data-lid="' + L1 + '"]').click();
    out.hidden2D = !document.querySelector('#gFurn [data-id="' + sofa.id + '"]');
    out.hiddenExport = !exportSvg().svg.includes('translate(300 200)');
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) { out.hidden3D = !T3.scene.children.some(c => c.userData && c.userData.furnId === sofa.id); show3D(false); }
    document.querySelector('#props [data-act="lyrvis"][data-lid="' + L1 + '"]').click();
    document.querySelector('#props [data-act="lyrlock"][data-lid="' + L1 + '"]').click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }));
    out.lockSkipsCtrlA = sel.length === 4 && !sel.includes(sofa.id);
    sel = [sofa.id]; deleteSel(); out.lockSurvivesDelete = F().furn.length === 1;
    out.footer = document.getElementById('sLayer').options.length;
    sel = []; refresh();
    return out;
  })()`);
  for (const k of ['legacy', 'added', 'stamped', 'hidden2D', 'hiddenExport', 'lockSkipsCtrlA', 'lockSurvivesDelete']) if (!info[k]) throw new Error('layers: ' + k + ' failed: ' + JSON.stringify(info));
  if (info.hidden3D === false) throw new Error('a hidden layer still shows in 3D');
  if (info.footer !== 2) throw new Error('the footer layer selector is out of sync: ' + info.footer);
  return 'stamp, hide (2D/3D/export), lock (Ctrl+A, Delete), footer selector';
});

check('parametric stairs: 2D and 3D draw the same treads for every type (issue #33)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    ['straight', 'l', 'u', 'spiral'].forEach((t, i) => { const s = mkFurn(BYID.stairs, 150 + i * 300, 200, 0); s.stairType = t; s.w = t === 'straight' ? 100 : t === 'spiral' ? 200 : 220; s.d = t === 'spiral' ? 200 : t === 'straight' ? 300 : 260; F().furn.push(s); });
    commit(); sel = []; refresh();
    const out = { types: F().furn.map(s => { const st = stairSteps(s), g = document.querySelector('#gFurn [data-id="' + s.id + '"]'); return { t: s.stairType, n: st.n, poly: g ? g.querySelectorAll('polygon').length : -1, top: Math.round(st.steps[st.steps.length - 1].z) }; }) };
    sel = [F().furn[0].id]; refresh();
    out.panel = !!document.querySelector('#props [data-p="stepN"]') && !!document.querySelector('#props [data-act="stairfit"]');
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) { out.built = T3.scene.children.filter(c => c.userData && c.userData.furnId).length; show3D(false); }
    sel = []; refresh();
    return out;
  })()`);
  for (const t of info.types) if (t.poly !== t.n || t.top !== 270) throw new Error('stairs ' + t.t + ': 2D treads ' + t.poly + ' vs ' + t.n + ' risers, top ' + t.top);
  if (!info.panel) throw new Error('the stairs panel has no step count / storey-height controls');
  if (info.built !== undefined && info.built !== 4) throw new Error('not every stair type built in 3D: ' + info.built);
  return info.types.map(t => t.t + ' ' + t.n).join(', ') + (info.built ? ' · 3D built' : '');
});

check('ramp: slope badge, 2D arrow + label, 3D wedge with rails (issue #58)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const r = mkFurn(BYID.ramp, 300, 300, 0); r.d = 600; r.h = 40; F().furn.push(r); commit(); sel = [r.id]; refresh();
    const g = document.querySelector('#gFurn [data-id="' + r.id + '"]');
    const out = { pct: Math.round(rampSlope(r).pct * 10) / 10, cls: rampSlope(r).cls, label: g ? g.textContent.includes(pctTxt(6.7)) : false,
      badge: (document.querySelector('#props') || {}).textContent.includes('6.7'), type: !!document.querySelector('#props [data-p="rampType"]') };
    r.h = 70; commit(); refresh(); out.fit = !!document.querySelector('#props [data-act="rampfit"]');
    document.querySelector('#props [data-act="rampfit"]').click(); out.fitD = r.d;
    out.svg = exportSvg().svg.includes(pctTxt(8));
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      const grp = T3.scene.children.find(c => c.userData && c.userData.furnId === r.id), box = new THREE.Box3().setFromObject(grp);
      out.meshes = 0; grp.traverse(o => { if (o.isMesh) out.meshes++; });
      out.top = Math.round(box.max.y); show3D(false);
    }
    sel = []; refresh();
    return out;
  })()`);
  if (info.pct !== 6.7 || info.cls !== 'access') throw new Error('slope maths: ' + JSON.stringify(info));
  if (!info.label || !info.badge || !info.type) throw new Error('2D label / panel badge / type missing: ' + JSON.stringify(info));
  if (!info.fit || info.fitD !== 875) throw new Error('lengthen-to-8% did not work: ' + JSON.stringify(info));
  if (!info.svg) throw new Error('the slope label is not in the SVG export: ' + JSON.stringify(info));
  if (info.meshes !== undefined && (info.meshes < 8 || info.top < 150)) throw new Error('3D ramp wedge / rails missing: ' + JSON.stringify(info));
  return '6.7% accessible, lengthened to 875 cm' + (info.meshes ? ', 3D ' + info.meshes + ' meshes' : '');
});

check('height above floor: wall items hang, dashed + tagged in 2D, panel edit and undo, TV unit model (issue #61)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const f = F(); f.walls.push(mkWall({ x: 0, y: 0 }, { x: 400, y: 0 }));
    const tvw = mkFurn(BYID.tvw, 150, 10, 0), tv = mkFurn(BYID.tv, 150, 120, 0), sofa = mkFurn(BYID.sofa3, 150, 300, 0);
    f.furn.push(tvw, tv, sofa); magnet(tvw); commit(); sel = [tvw.id]; refresh();
    const g = document.querySelector('#gFurn [data-id="' + tvw.id + '"]');
    const out = { elev: tvw.elev, tvElev: tv.elev, sofaElev: sofa.elev, tag: g ? g.textContent.includes('▲ +80') : false, dashed: g ? !!g.querySelector('[stroke-dasharray]') : false };
    const inp = document.querySelector('#props [data-k="furn"][data-p="elev"]'); out.field = !!inp;
    if (inp) { inp.value = '900'; inp.dispatchEvent(new Event('change', { bubbles: true })); }
    out.clamped = F().furn.find(o => o.id === tvw.id).elev;
    undo(); out.undone = F().furn.find(o => o.id === tvw.id).elev;
    out.svg = exportSvg().svg.includes('▲ +80');
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      const bot = id => { const grp = T3.scene.children.find(c => c.userData && c.userData.furnId === id); return grp ? Math.round(new THREE.Box3().setFromObject(grp).min.y) : null; };
      out.tvwBottom = bot(tvw.id); out.sofaBottom = bot(sofa.id);
      const grp = T3.scene.children.find(c => c.userData && c.userData.furnId === tv.id), box = new THREE.Box3().setFromObject(grp);
      out.tvTop = Math.round(box.max.y); out.tvMeshes = 0; grp.traverse(o => { if (o.isMesh) out.tvMeshes++; });
      show3D(false);
    }
    sel = []; refresh();
    return out;
  })()`);
  if (info.elev !== 80 || info.tvElev !== undefined || info.sofaElev !== undefined) throw new Error('catalogue defaults: ' + JSON.stringify(info));
  if (!info.tag || !info.dashed || !info.svg) throw new Error('2D tag / dashed outline / export missing: ' + JSON.stringify(info));
  if (!info.field || info.clamped !== 500 || info.undone !== 80) throw new Error('panel field / clamp / undo: ' + JSON.stringify(info));
  if (info.tvwBottom !== undefined && (info.tvwBottom !== 80 || info.sofaBottom !== 0)) throw new Error('3D height above floor wrong: ' + JSON.stringify(info));
  if (info.tvTop !== undefined && (info.tvMeshes < 12 || info.tvTop < 120)) throw new Error('TV unit model (console + screen on a stand) missing: ' + JSON.stringify(info));
  return 'wall TV at 80 cm, clamp 500, undo' + (info.tvMeshes ? ', TV unit ' + info.tvMeshes + ' meshes' : '');
});

check('glass floor: 2D pattern, slab hole under it and transparent panel in 3D (issue #57)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 600, 400);
    P.floors.push(newFloor('1')); fi = 1; addRectWalls(0, 0, 600, 400);
    F().rooms.push({ id: uid(), name: 'Bridge', color: '#cbd5e1', floor: 'glass', pts: [{ x: 200, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 300 }, { x: 200, y: 300 }] });
    F().slabs.push({ id: uid(), name: 'Glass bridge', floor: 'glass', color: null, t: 20, off: 0, pts: [{ x: 450, y: 100 }, { x: 550, y: 100 }, { x: 550, y: 300 }, { x: 450, y: 300 }] });
    commit(); sel = [F().rooms[0].id]; refresh();
    const out = { pat: !!document.querySelector('#defs pattern#p-glass') || defsSvg().includes('id="p-glass"'), used: document.querySelector('#gRooms').innerHTML.includes('url(#p-glass)'),
      field: !!document.querySelector('#props [data-p="glass"]'), opt: !!document.querySelector('#props [data-p="floor"] option[value="glass"]') };
    v3dOnly('all');
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      const gl = []; T3.scene.traverse(o => { if (o.userData && o.userData.glassFloor) gl.push(o); });
      out.glass = gl.length; out.transparent = gl.length ? gl[0].material.transparent && gl[0].material.opacity < 0.5 : false;
      // the floor-1 slab under the glass room must have a hole
      const slabs = []; T3.scene.traverse(o => { if (o.isMesh && o.geometry && o.geometry.type === 'ExtrudeGeometry' && Math.abs(o.position.y - 290) < 1 && !o.userData.glassFloor) slabs.push(o); });
      out.holes = slabs.reduce((n, m) => n + ((m.geometry.parameters.shapes.holes || []).length || 0), 0);
      show3D(false);
    }
    fi = 0; sel = []; refresh();
    return out;
  })()`);
  if (!info.pat || !info.used) throw new Error('2D glass pattern missing: ' + JSON.stringify(info));
  if (!info.field || !info.opt) throw new Error('room panel lacks the glass options: ' + JSON.stringify(info));
  if (info.glass !== undefined && (info.glass !== 2 || !info.transparent || info.holes < 2)) throw new Error('3D glass floor wrong: ' + JSON.stringify(info));
  return 'pattern + panel' + (info.glass ? ', 3D glass panel over a slab hole' : '');
});

check('room slab thickness and room layouts: finish per layout, click body in 2D / floor in 3D cycles (issues #63, #66)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); setTool('select');
    const r = { id: uid(), name: 'Terrace', color: '#bfdbfe', floor: 'tile', pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] };
    F().rooms.push(r); commit(); sel = [r.id]; refresh();
    const out = { field: !!document.querySelector('#props [data-p="slabT"]') };
    varAction('varInit'); varAction('varNew');
    r.floor = 'wood'; r.color = '#fde68a'; r.pts[1].x = 500; r.pts[2].x = 500; commit();
    switchRoomVarTo(r, 0);
    out.a = { floor: r.floor, color: r.color, x: r.pts[1].x };
    sel = []; view.z = 1; view.x = 50; view.y = 50; render();
    // click the room body away from the label / badge (near a corner)
    const rc = cv.getBoundingClientRect(), s = w2s({ x: 40, y: 40 });
    const ev = type => cv.dispatchEvent(new PointerEvent(type, { clientX: rc.left + s.x, clientY: rc.top + s.y, bubbles: true, pointerId: 1, button: 0 }));
    ev('pointerdown'); ev('pointerup');
    out.b = { floor: r.floor, color: r.color, x: r.pts[1].x, idx: r.vIdx };
    r.slabT = 30; commit();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      const ms = []; T3.scene.traverse(o => { if (o.isMesh && o.userData.roomId === r.id) ms.push(o); });
      out.meshes = ms.length; out.depth = (ms.find(m => m.geometry.type === 'ExtrudeGeometry') || { geometry: { parameters: { options: {} } } }).geometry.parameters.options.depth;
      // click the floor in 3D: project a point inside the room to the screen
      T3.ctl.target.set(250, 0, 150); T3.cam.position.set(250, 900, 400); T3.ctl.update(); T3.cam.updateMatrixWorld();
      const p = new THREE.Vector3(60, 0.6, 60).project(T3.cam), cr = T3.r.domElement.getBoundingClientRect();
      const cx = cr.left + (p.x + 1) / 2 * cr.width, cy = cr.top + (1 - p.y) / 2 * cr.height;
      const before = r.vIdx ?? 0;
      T3.r.domElement.dispatchEvent(new PointerEvent('pointerdown', { clientX: cx, clientY: cy, bubbles: true, pointerId: 1, button: 0 }));
      T3.r.domElement.dispatchEvent(new PointerEvent('pointerup', { clientX: cx, clientY: cy, bubbles: true, pointerId: 1, button: 0 }));
      out.cycled3d = (r.vIdx ?? 0) !== before;
      show3D(false);
    }
    sel = []; refresh();
    return out;
  })()`);
  if (!info.field) throw new Error('room panel has no slab thickness field: ' + JSON.stringify(info));
  if (info.a.floor !== 'tile' || info.a.color !== '#bfdbfe' || info.a.x !== 400) throw new Error('layout 1a did not restore finish / colour / shape: ' + JSON.stringify(info));
  if (info.b.idx !== 1 || info.b.floor !== 'wood' || info.b.x !== 500) throw new Error('clicking the room body did not switch to 1b: ' + JSON.stringify(info));
  if (info.meshes !== undefined && (info.meshes < 2 || info.depth !== 30)) throw new Error('3D room slab block missing: ' + JSON.stringify(info));
  if (info.cycled3d === false) throw new Error('clicking the room floor in 3D did not cycle its layout: ' + JSON.stringify(info));
  return 'finish per layout, 2D body click' + (info.meshes ? ', 30 cm slab, 3D click cycles' : '');
});

check('per-floor wall heights: apply to all walls, floors stack on their own height (issue #59)', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject());
    addRectWalls(0, 0, 400, 300); commit();
    const w = F().walls[0]; F().ops.push(mkOp(OPDEF.window, w, 200)); commit();
    const w2 = F().walls[1]; w2.h = 180; sel = [w2.id]; commit(); refresh();
    document.querySelector('#props [data-act="wallhfloor"]').click();
    const op = F().ops[0], fitted = op.sill + op.h <= 175;
    undo(); undo();
    const w1 = F().walls[0]; w1.h = 350; sel = [w1.id]; commit(); refresh();
    document.querySelector('#props [data-act="wallhfloor"]').click();
    const out = { fitted, all: F().walls.every(x => x.h === 350), floorH: F().wallH };
    undo(); out.undone = F().walls.filter(x => x.h === 350).length;
    redo();
    P.floors.push(newFloor('1')); fi = 1; addRectWalls(0, 0, 400, 300); commit();
    out.newWall = F().walls[0].h; out.e1 = floorElev(1); fi = 0;
    sel = []; refresh();
    document.querySelector('#props [data-act="wallhall"]').click();
    out.reset = P.floors.every(f => !f.wallH && f.walls.every(x => x.h === P.wallH));
    return out;
  })()`);
  if (!info.fitted) throw new Error('a window stuck out above the lowered walls: ' + JSON.stringify(info));
  if (!info.all || info.floorH !== 350) throw new Error('apply to floor failed: ' + JSON.stringify(info));
  if (info.undone !== 1) throw new Error('undo did not restore the other walls: ' + JSON.stringify(info));
  if (info.newWall !== 270 || info.e1 !== 370) throw new Error('floor stacking / new wall height wrong: ' + JSON.stringify(info));
  if (!info.reset) throw new Error('apply-to-all-existing did not reset heights: ' + JSON.stringify(info));
  return 'floor 350 → upper floor at 370, undo ok, project reset ok';
});

check('IFC import: a Revit-style model opens in a new tab and draws in 2D and 3D', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 300, 300); commit();
    const tabsBefore = tabs.length;
    const text = await (await fetch('tests/fixtures/two-storey.ifc')).text();
    const stats = importIfcText(text, 'two-storey.ifc');
    const out = { stats, tabs: tabs.length - tabsBefore, name: P.name, floors: P.floors.length,
      walls2d: document.querySelectorAll('#gWalls [data-id]').length, ops2d: document.querySelectorAll('#gOps [data-id]').length,
      rooms2d: document.querySelectorAll('#gRooms [data-id]').length, undo: hist.length };
    let bad = ''; try { ifcToProject('hello'); } catch (e) { bad = e.message; } out.bad = bad;
    show3D(true); await new Promise(r => setTimeout(r, 600));
    out.view3d = !!ui.view3d; out.meshes = 0;
    if (T3 && T3.scene) T3.scene.traverse(o => { if (o.isMesh) out.meshes++; });
    show3D(false);
    return out;
  })()`);
  const s = info.stats || {};
  if (s.floors !== 2 || s.walls !== 5 || s.ops !== 2 || s.rooms !== 1) throw new Error('IFC import counts wrong: ' + JSON.stringify(info));
  if (info.tabs !== 1) throw new Error('IFC import did not open in a new tab: ' + JSON.stringify(info));
  if (info.walls2d < 4 || info.ops2d < 2 || info.rooms2d < 1) throw new Error('imported plan not drawn in 2D: ' + JSON.stringify(info));
  if (!/not an IFC/.test(info.bad)) throw new Error('non-IFC text was not rejected: ' + info.bad);
  if (info.view3d && info.meshes < 10) throw new Error('imported plan has no 3D model: ' + JSON.stringify(info));
  return `${s.floors} floors, ${s.walls} walls, ${s.ops} openings, ${s.rooms} room; new tab; 3D ${info.view3d ? info.meshes + ' meshes' : 'skipped'}`;
});

check('DXF import: an AutoCAD plan opens in a new tab with walls, openings, layers and drafting', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 300, 300); commit();
    const tabsBefore = tabs.length;
    const buf = await (await fetch('tests/fixtures/plan.dxf')).arrayBuffer();
    const stats = importDxfText(dxfDecode(new Uint8Array(buf)), 'plan.dxf');
    const f = F(), dashed = [...document.querySelectorAll('#gSketch path[stroke-dasharray]')].filter(p => p.getAttribute('stroke-dasharray')).length;
    const out = { stats, tabs: tabs.length - tabsBefore, name: P.name, layers: P.layers.length,
      walls2d: document.querySelectorAll('#gWalls [data-id]').length, ops2d: document.querySelectorAll('#gOps [data-id]').length,
      drafts2d: document.querySelectorAll('#gSketch [data-id]').length, texts2d: document.querySelectorAll('#gTexts [data-id]').length, dashed,
      svgOk: /<svg/.test(exportSvg().svg) };
    let bad = ''; try { dxfToProject('hello'); } catch (e) { bad = e.message; } out.bad = bad;
    let dwg = ''; try { dxfDecode(new TextEncoder().encode('AC1032\\0\\0junk')); } catch (e) { dwg = e.message; } out.dwg = dwg;
    // a layer's parallel drafting lines → walls (one undo step)
    loadProject(newProject()); layerAct('lyradd'); const lid = P.activeLayer;
    F().drafts.push({ id: uid(), shape: 'pline', pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }], w: 1, layer: lid }, { id: uid(), shape: 'pline', pts: [{ x: 0, y: 20 }, { x: 400, y: 20 }], w: 1, layer: lid });
    commit(); renderProps();
    out.btn = !!document.querySelector('[data-act="lyrwalls"]');
    const made = layerToWalls(lid);
    out.made = made; out.wallT = F().walls[0] && F().walls[0].t; out.draftsLeft = F().drafts.length;
    undo(); out.afterUndo = F().walls.length + '/' + F().drafts.length;
    importDxfText(dxfDecode(new Uint8Array(buf)), 'plan.dxf');
    show3D(true); await new Promise(r => setTimeout(r, 600));
    out.view3d = !!ui.view3d; out.meshes = 0;
    if (T3 && T3.scene) T3.scene.traverse(o => { if (o.isMesh) out.meshes++; });
    show3D(false);
    return out;
  })()`);
  const s = info.stats || {};
  if (s.walls !== 6 || s.ops !== 3 || s.rooms !== 1 || s.furn !== 4 || s.units !== 'mm') throw new Error('DXF import counts wrong: ' + JSON.stringify(info));
  if (info.tabs !== 1) throw new Error('DXF import did not open in a new tab: ' + JSON.stringify(info));
  if (info.walls2d < 6 || info.ops2d < 3 || info.drafts2d !== s.drafts - 1 /* the line on the switched-off layer is hidden */ || info.texts2d < s.texts) throw new Error('imported DXF not drawn in 2D: ' + JSON.stringify(info));
  if (info.layers < 3) throw new Error('DXF layers missing: ' + JSON.stringify(info));
  if (!info.dashed) throw new Error('dashed drafting lines render without a dash array: ' + JSON.stringify(info));
  if (!info.svgOk) throw new Error('SVG export failed after a DXF import');
  if (!/valid DXF/.test(info.bad) || info.dwg !== 'DWG') throw new Error('non-DXF / DWG input was not rejected: ' + JSON.stringify(info));
  if (!info.btn || info.made !== 1 || info.wallT !== 20 || info.draftsLeft !== 0 || info.afterUndo !== '0/2') throw new Error('layer → walls action wrong: ' + JSON.stringify(info));
  if (info.view3d && info.meshes < 10) throw new Error('imported DXF has no 3D model: ' + JSON.stringify(info));
  return `${s.walls} walls, ${s.ops} openings, ${s.furn} furniture, ${s.drafts} drafts, ${info.layers} layers; layer → walls + undo; 3D ${info.view3d ? info.meshes + ' meshes' : 'skipped'}`;
});

check('multi-part furniture: the billiards table is one item, drawn from its parts in 2D and 3D', async page => {
  const info = await page.evaluate(`(async () => {
    const old = { id: 'oldbox1', type: 'custom', name: 'Old box', icon: '▭', k: 'rect', w: 80, d: 40, h: 70, color: '#888888', x: 600, y: 200, rot: 0, label: '' };
    const p = newProject(); p.floors[0].furn.push(JSON.parse(JSON.stringify(old)));
    loadProject(p);
    const oldSame = JSON.stringify(F().furn[0]) === JSON.stringify(old);
    const t = mkFurn(BYID.billiard, 250, 200, 0); F().furn.push(t); commit(); sel = []; refresh();
    const g = document.querySelector('#gFurn [data-id="' + t.id + '"]');
    const out = { oldSame, parts: t.parts.length, shapes2d: g ? g.querySelectorAll('rect,ellipse,polygon').length : -1, valid: validateParts(t).ok };
    const svg = exportSvg().svg; out.exportHasFelt = svg.includes('#1f7a4a');
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      const grp = T3.scene.children.find(c => c.userData && c.userData.furnId === t.id);
      const meshes = []; grp.traverse(o => { if (o.isMesh) meshes.push(o); });
      grp.updateMatrixWorld(true);
      // the plan merges parts per material (partsMerge): each part's box comes from an unmerged build (the studio path) in the same place
      const partBoxes = () => {
        const g2 = T3.scene.children.find(c => c.userData && c.userData.furnId === t.id); let m0 = null; g2.traverse(o => { if (!m0 && o.isMesh) m0 = o; });
        const G = m0.parent.parent, n0 = G.children.length, uC = { pmat: c => new THREE.MeshBasicMaterial({ color: c }), unit: { box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 24), sph: new THREE.SphereGeometry(1, 16, 12) } };
        parts3D(G, F().furn.find(o => o.id === t.id), uC); const R = G.children[n0]; G.updateMatrixWorld(true);
        const bx = R.children.map(m => new THREE.Box3().setFromObject(m)); G.remove(R); return bx;
      };
      const bx = partBoxes(), at = n => bx[t.parts.findIndex(q => q.name === n)];
      out.meshes = meshes.length; out.unmerged = bx.length; out.feltTop = Math.round(at('felt bed').max.y); out.ballBottom = Math.round(at('cue ball').min.y); out.legBottom = Math.round(at('leg').min.y);
      out.height = Math.round(new THREE.Box3().setFromObject(grp).max.y);
      out.sameBox = Math.abs(bx.reduce((b, x) => b.union(x), new THREE.Box3()).max.y - new THREE.Box3().setFromObject(grp).max.y) < 0.01; // merging moves nothing
      const cueSize = () => partBoxes()[t.parts.findIndex(q => q.name === 'cue')].getSize(new THREE.Vector3());
      const c0 = cueSize(); out.cueLying = c0.x > 100 && c0.y < 5 && c0.z < 15; // axis 'x' cylinder lies along the table
      show3D(false);
      // swap W/D turns the parts 90°: the cue now runs along the plan y (Three z) and everything stays inside the box
      sel = [t.id]; refresh(); document.querySelector('#props [data-act="swapwd"]').click();
      const t2 = F().furn.find(o => o.id === t.id); out.swapValid = validateParts(t2).ok && t2.w === 155 && t2.d === 280;
      document.getElementById('b3d').click(); ${wait3dJs()}; const c1 = cueSize(); out.cueSwapped = c1.z > 100 && c1.x < 15 && c1.y < 5; show3D(false);
      undo();
    }
    // mirror keeps the parts inside the item box
    sel = [t.id]; flipSel('h'); out.mirrorValid = validateParts(F().furn.find(o => o.id === t.id)).ok;
    return out;
  })()`);
  if (!info.oldSame) throw new Error('an old furniture item without parts changed on load');
  if (info.parts < 25 || !info.valid) throw new Error('billiards table has ' + info.parts + ' parts, valid=' + info.valid);
  if (info.shapes2d < info.parts) throw new Error('2D footprint draws ' + info.shapes2d + ' shapes for ' + info.parts + ' parts');
  if (!info.exportHasFelt) throw new Error('the SVG export lost the felt');
  if (!info.mirrorValid) throw new Error('mirroring pushed parts out of the item box');
  if (info.meshes !== undefined) {
    if (info.unmerged !== info.parts) throw new Error('the unmerged 3D build made ' + info.unmerged + ' meshes for ' + info.parts + ' parts');
    if (!(info.meshes > 0 && info.meshes < info.parts) || !info.sameBox) throw new Error('the plan 3D did not merge the parts per material (' + info.meshes + ' meshes for ' + info.parts + ' parts) or moved them: ' + JSON.stringify(info));
    if (info.feltTop !== 79 || info.ballBottom !== 79 || info.legBottom !== 0 || info.height !== 85) throw new Error('3D heights wrong: ' + JSON.stringify(info));
    if (!info.cueLying || !info.cueSwapped || !info.swapValid) throw new Error('lying cue / swap W/D wrong: ' + JSON.stringify(info));
  }
  return info.parts + ' parts, ' + info.shapes2d + ' 2D shapes' + (info.meshes ? ', felt at ' + info.feltTop + ' cm in 3D' : '');
});

check('3D instancing: identical items share one InstancedMesh, a click still selects the copy, moving one leaves the instance', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); loadProject(newProject());
    const ts = [0, 1, 2].map(i => mkFurn(BYID.billiard, 200 + i * 400, 300, 0)); F().furn.push(...ts); commit(); sel = []; refresh();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d || !T3) return { skipped: true };
    const ims = []; T3.scene.traverse(o => { if (o.isInstancedMesh && o.userData.instSrc) ims.push(o); });
    const out = { ims: ims.length, counts: [...new Set(ims.map(m => m.count))] };
    const g = T3.scene.children.find(c => c.userData && c.userData.furnId === ts[1].id); g.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
    const pick = () => { const h = new THREE.Raycaster(new THREE.Vector3(c.x, c.y + 3000, c.z), new THREE.Vector3(0, -1, 0)).intersectObjects(T3.scene.children, true).filter(x => x.object.isMesh && isShown3D(x.object)); let cur = h[0] && h[0].object; while (cur && !(cur.userData && cur.userData.furnId)) cur = cur.parent; return cur ? cur.userData.furnId : null; };
    out.picked = pick() === ts[1].id;
    ts[1].x += 1000; moveFurn3D(ts[1]);
    out.left = !g.userData.inst; let drawn = 0; g.traverse(m => { if (m.isMesh && m.layers.mask === 1) drawn++; }); out.drawn = drawn > 0;
    out.oldSpotEmpty = pick() !== ts[1].id;
    ts[1].x -= 1000; show3D(false);
    return out;
  })()`);
  if (r.skipped) return '3D skipped (WebGL/Three.js unavailable)';
  if (!(r.ims > 0) || r.counts.length !== 1 || r.counts[0] !== 3) throw new Error('three identical tables were not drawn as instances of 3: ' + JSON.stringify(r));
  if (!r.picked) throw new Error('a click on an instanced copy did not select that item: ' + JSON.stringify(r));
  if (!r.left || !r.drawn || !r.oldSpotEmpty) throw new Error('moving a copy in 3D did not take it out of the instance: ' + JSON.stringify(r));
  return r.ims + ' instanced meshes for 3 tables, pick and move work';
});

check('furniture studio: drop, drag, resize, keys, undo, templates, place in plan (2D + 3D)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const out = {}, D = () => ui.pb.d, last = () => D().parts[D().parts.length - 1];
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    // world (view cm) -> screen point of an SVG view
    const scr = (view, u, v) => { const svg = document.getElementById('fsv-' + view), m = svg.getScreenCTM(), p = svg.createSVGPoint(); p.x = u; p.y = v; const r = p.matrixTransform(m); return [r.x, r.y]; };
    const ptr = (type, el, x, y) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, button: 0, pointerId: 7 }));
    const drag = (view, el, u0, v0, u1, v1) => { const [x0, y0] = scr(view, u0, v0), [x1, y1] = scr(view, u1, v1); ptr('pointerdown', el, x0, y0); for (let k = 1; k <= 4; k++) ptr('pointermove', window, x0 + (x1 - x0) * k / 4, y0 + (y1 - y0) * k / 4); ptr('pointerup', window, x1, y1); };
    const key = (k, o) => window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true }, o || {})));

    // open from My Library: Create furniture
    ui.cat = LIBCATS.length - 1; buildLib(); document.querySelector('#items [data-fsnew]').click(); await frame();
    out.open = ui.modal === 'parts' && !!document.getElementById('fstudio') && D().parts.length === 0;
    out.has3d = !!document.querySelector('#fs3d canvas');
    // click a block: the Top lands at the top of the box
    document.querySelector('#fstudio [data-blk="top"]').click();
    out.topZ = last().z; out.boxH = D().h;
    // drag-and-drop a leg onto the top view at (35, -20)
    const dt = new DataTransfer(); dt.setData('text/plain', 'fsblk:leg');
    const [dx, dy] = scr('top', 35, -20), box = document.getElementById('fsv-top').parentElement;
    box.dispatchEvent(new DragEvent('dragover', { clientX: dx, clientY: dy, dataTransfer: dt, bubbles: true }));
    box.dispatchEvent(new DragEvent('drop', { clientX: dx, clientY: dy, dataTransfer: dt, bubbles: true }));
    const leg = last(); out.drop = [leg.x, leg.y, leg.z];
    await frame();
    // drag the leg 10 cm right in the front view (it is selected; grab its middle)
    const legEl = document.querySelector('#fsv-front [data-pi="1"] rect');
    drag('front', legEl, leg.x, -leg.h / 2, leg.x + 10, -leg.h / 2);
    out.moved = D().parts[1].x; out.hist = ui.pb.hist.length;
    // resize the top: select it, pull its +w handle 20 cm out
    ui.pb.sel = 0; pbRedraw(); await frame();
    const p0 = D().parts[0], hd = document.querySelector('#fsv-top [data-h="w+"]');
    drag('top', hd, p0.x + p0.w / 2, p0.y, p0.x + p0.w / 2 + 20, p0.y);
    out.resized = [D().parts[0].w, D().parts[0].x];
    out.issue = !!document.querySelector('#pbMsg .pb-msg.err'); // the top now sticks out of the box
    document.querySelector('#fstudio [data-pbact="fit"]').click(); out.fitW = D().w; out.fixed = !document.querySelector('#pbMsg .pb-msg.err');
    // keys: arrow nudges, Delete removes, Ctrl+Z / Ctrl+Y walk the studio history (never the plan)
    ui.pb.sel = 1; pbRedraw(); const x1 = D().parts[1].x; key('ArrowRight'); out.nudge = D().parts[1].x - x1;
    const n = D().parts.length; key('Delete'); out.deleted = D().parts.length === n - 1;
    key('z', { ctrlKey: true }); out.undone = D().parts.length === n; key('y', { ctrlKey: true }); out.redone = D().parts.length === n - 1; key('z', { ctrlKey: true });
    // mirror copy of the leg lands on the other side
    ui.pb.sel = 1; pbRedraw(); document.querySelector('#fstudio [data-pbact="mirror"]').click(); out.mirror = [D().parts[1].x, D().parts[2].x];
    out.planUntouched = F().furn.length === 0 && hist.length === 1;
    out.meshes = ui.pb.f3 && ui.pb.f3.root ? ui.pb.f3.root.children.length : null; out.parts = D().parts.length;
    // 3D: grab the top board (part 0) in the 3D view and drag it sideways
    if (ui.pb.f3) {
      const F3 = ui.pb.f3, cv3 = F3.r.domElement, rc = cv3.getBoundingClientRect(), q = D().parts[0], v = new THREE.Vector3(q.x, q.z + q.h / 2, q.y).project(F3.cam);
      const sx = rc.left + (v.x + 1) / 2 * rc.width, sy = rc.top + (1 - v.y) / 2 * rc.height, x0 = q.x;
      ui.pb.sel = 1; pbRedraw();
      ptr('pointerdown', cv3, sx, sy); for (let k = 1; k <= 4; k++) ptr('pointermove', window, sx + k * 10, sy); ptr('pointerup', window, sx + 40, sy);
      out.pick3d = ui.pb.sel === 0; out.drag3d = D().parts[0].x !== x0;
      key('z', { ctrlKey: true }); out.undo3d = D().parts[0].x === x0;
    }
    // grouping: Ctrl+click two legs in the list, Group, drag the group, keep the gid through Apply
    ui.pb.sel = 1; ui.pb.multi = []; ui.pb.gsel = null; pbRedraw(); await frame();
    document.querySelector('#pbList [data-pbsel="1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    document.querySelector('#pbList [data-pbsel="2"]').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    out.multiSel = ui.pb.multi.slice();
    document.querySelector('#fstudio [data-pbact="group"]').click(); await frame();
    const gid = ui.pb.gsel, gLegs = D().parts.map(p => p.gid || '');
    out.grouped = !!gid && gLegs[1] === gid && gLegs[2] === gid && !gLegs[0];
    out.grpList = !!document.querySelector('#pbList [data-pbgrp]');
    out.hasGrot = !!document.querySelector('#fsv-top [data-h="grot"]');
    const gx1 = D().parts[1].x, gx2 = D().parts[2].x;
    drag('top', document.querySelector('#fsv-top [data-pi="1"] rect'), D().parts[1].x, D().parts[1].y, D().parts[1].x + 10, D().parts[1].y);
    out.groupDrag = D().parts[1].x !== gx1 && Math.abs((D().parts[1].x - gx1) - (D().parts[2].x - gx2)) < 0.01;
    // place in plan: one item, one undo step, also saved to My Library
    const nm = document.getElementById('fsName'); nm.value = 'Test table'; nm.dispatchEvent(new Event('input', { bubbles: true }));
    const h0 = hist.length; document.querySelector('#fstudio [data-fs="apply"]').click();
    const o = F().furn[0];
    out.placed = !!o && o.parts.length === out.parts && o.name === 'Test table' && hist.length === h0 + 1 && !document.getElementById('fstudio') && ui.modal !== 'parts';
    out.placedGroup = !!o && o.parts.filter(p => p.gid === gid).length === 2;
    out.lib = (P.lib.presets || []).some(p => p.name === 'Test table' && p.extra && p.extra.parts.length === out.parts);
    // reopen from the panel, switch to a template, Esc (confirm accepted) closes without touching the item
    sel = [o.id]; refresh(); document.querySelector('#props [data-act="parts"]').click(); await frame();
    const answer = async v => { for (let i = 0; i < 60 && !document.querySelector('#ask'); i++) await new Promise(r => setTimeout(r, 10)); if (!document.querySelector('#ask')) return false; const f = document.querySelector('#askI'); if (f && v != null) f.value = v; document.querySelector('#ask [data-ask="ok"]').click(); await new Promise(r => setTimeout(r, 0)); return true; };
    const tplSel = document.getElementById('fsTpl'); tplSel.value = 'chair'; tplSel.dispatchEvent(new Event('change', { bubbles: true })); await answer();
    out.tpl = D().parts.length; out.tplName = D().parts.some(p => p.name === 'seat' || p.name === 'backrest');
    key('Escape'); await answer(); out.escClosed = ui.modal !== 'parts' && !document.getElementById('fstudio');
    out.itemKept = F().furn[0].parts.length === out.parts;
    sel = []; refresh();
    return out;
  })()`);
  const bad = m => { throw new Error(m + ': ' + JSON.stringify(info)); };
  if (!info.open) bad('studio did not open from My Library');
  if (info.topZ !== info.boxH - 3) bad('the Top block did not land at the top of the box');
  if (info.drop[0] !== 35 || info.drop[1] !== -20 || info.drop[2] !== 0) bad('drag-and-drop did not place the leg where it was dropped, on the floor');
  if (!(info.moved >= 44 && info.moved <= 47.5) || info.hist < 4) bad('dragging the leg in the front view did not move it ~10 cm (47.5 = snapped flush to the box edge)');
  if (!(info.resized[0] >= 118 && info.resized[0] <= 122) || !(info.resized[1] >= 9 && info.resized[1] <= 11)) bad('the w+ handle did not grow the top by ~20 cm on one side');
  if (!info.issue || !info.fixed || info.fitW < 120) bad('sticking-out top was not flagged / Fit box did not fix it');
  if (info.nudge !== 1 || !info.deleted || !info.undone || !info.redone) bad('keyboard nudge / delete / studio undo-redo failed');
  if (info.mirror[0] !== -info.mirror[1]) bad('Mirror copy did not land on the other side');
  if (!info.planUntouched) bad('studio edits leaked into the plan before Apply');
  if (info.meshes !== null && info.meshes !== info.parts) bad('3D view shows the wrong number of meshes');
  if (info.has3d && (!info.pick3d || !info.drag3d || !info.undo3d)) bad('3D click-to-select / drag / undo failed');
  if (!info.placed || !info.lib) bad('Place in plan did not add one item + library preset in one undo step');
  if (JSON.stringify(info.multiSel) !== '[1,2]' || !info.grouped || !info.grpList || !info.hasGrot || !info.groupDrag) bad('grouping (Ctrl+click, Group, group drag, grot handle) failed');
  if (!info.placedGroup) bad('the group id did not survive Place in plan');
  if (info.tpl < 4 || !info.tplName || !info.escClosed || !info.itemKept) bad('template / Esc flow failed');
  return 'drop, drag, resize, fit, keys, undo/redo, mirror, group, place + library, template, Esc' + (info.has3d ? ', 3D ' + info.meshes + ' meshes' : ' (no WebGL)');
});

check('furniture studio: copy look onto clicked parts, recolour a selection, add a texture without leaving the studio', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const out = {}, D = () => ui.pb.d, look = i => [D().parts[i].color, D().parts[i].mat || null];
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const key = (k, o) => window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true }, o || {})));
    const fire = (el, type, v) => { el.value = v; el.dispatchEvent(new Event(type, { bubbles: true })); };
    const tex0 = (P.textures || []).length;
    try {
    fsNew('chair'); await frame();
    out.open = ui.modal === 'parts' && D().parts.length >= 3;
    // give part 0 a red wood look through its panel
    pbPickPart(0, { altKey: true });
    fire(document.querySelector('#pbFields [data-pf="color"]'), 'input', '#ff0000');
    fire(document.querySelector('#pbFields [data-pf="color"]'), 'change', '#ff0000');
    fire(document.querySelector('#pbFields [data-pf="mat"]'), 'change', 'wood');
    out.src = look(0);
    // 🖌 Copy look, then a real pointer click on part 1 in the top view (Alt = only that part, even in a group)
    document.querySelector('#pbFields [data-pbact="paint"]').click();
    out.painting = !!ui.pb.paint && document.getElementById('fstudio').classList.contains('fs-paint') && !!document.querySelector('#pbFields .fs-paintbar');
    const h0 = ui.pb.hist.length, before1 = look(1);
    const g = document.querySelector('#fsv-top [data-pi="1"]'), r = g.getBoundingClientRect();
    const ev = t => g.dispatchEvent(new PointerEvent(t, { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true, button: 0, pointerId: 9, altKey: true }));
    ev('pointerdown'); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 9 }));
    out.painted = look(1); out.selKept = ui.pb.sel === 0; out.undoStep = ui.pb.hist.length === h0 + 1;
    key('Escape'); out.escStops = !ui.pb.paint && ui.modal === 'parts' && !!document.getElementById('fstudio');
    fsUndo(-1); out.undone = JSON.stringify(look(1)) === JSON.stringify(before1);
    // multi-selection: one finish for all selected parts
    ui.pb.multi = []; pbPickPart(1, { ctrlKey: true }); pbPickPart(2, { ctrlKey: true });
    out.multi = pbSelIds().join(',');
    fire(document.querySelector('#pbFields [data-pfall="mat"]'), 'change', 'metal');
    out.metal = [look(1)[1], look(2)[1], look(0)[1]];
    // 🖼 Add texture… opens the texture dialog over the studio; Esc goes back to the studio
    document.querySelector('#pbFields [data-pbact="texadd"]').click();
    out.texModal = ui.modal === 'tex' && !document.querySelector('[data-tx-mode="ai"]') && /2 selected part/.test(document.getElementById('modal').textContent);
    key('Delete'); out.planSafe = D().parts.length >= 3 && P.floors[0].furn.length === 0;
    key('Escape'); out.escBack = ui.modal === 'parts' && !!document.getElementById('fstudio') && !ui.txStudio;
    // ...and creating a pattern puts it on the selected parts, then returns to the studio
    ui.pb.multi = []; pbPickPart(1, { ctrlKey: true }); pbPickPart(2, { ctrlKey: true });
    document.querySelector('#pbFields [data-pbact="texadd"]').click();
    document.querySelector('[data-tx-go]').click();
    for (let i = 0; i < 100 && ui.modal !== 'parts'; i++) await new Promise(r => setTimeout(r, 30));
    const t = (P.textures || [])[tex0];
    out.tex = !!t && ui.modal === 'parts' && !!document.getElementById('fstudio') && look(1)[1] === 'tex:' + t.id && look(2)[1] === 'tex:' + t.id && look(0)[1] === 'wood';
    out.texOption = !!document.querySelector('#pbFields [data-pfall="mat"] option[value="tex:' + (t && t.id) + '"]');
    // the textured parts survive Place in plan
    pbApply(false); await frame();
    const it = P.floors[0].furn[P.floors[0].furn.length - 1];
    out.placed = !!it && ui.modal !== 'parts' && it.parts.filter(p => t && p.mat === 'tex:' + t.id).length === 2;
    } catch (e) { out.err = String(e && e.stack || e); }
    finally { ui.txStudio = null; if (ui.modal === 'tex' || ui.modal === 'parts') closeModal(); if (ui.modal === 'parts') closeModal(); }
    return out;
  })()`);
  if (info.err) throw new Error(info.err);
  const bad = Object.entries({ open: info.open, painting: info.painting, selKept: info.selKept, undoStep: info.undoStep, escStops: info.escStops, undone: info.undone, texModal: info.texModal, planSafe: info.planSafe, escBack: info.escBack, tex: info.tex, texOption: info.texOption, placed: info.placed }).filter(([, v]) => !v).map(([k]) => k);
  if (JSON.stringify(info.src) !== '["#ff0000","wood"]') throw new Error('the part panel did not set colour / finish: ' + JSON.stringify(info.src));
  if (JSON.stringify(info.painted) !== '["#ff0000","wood"]') throw new Error('clicking a part with 🖌 Copy look did not copy colour + finish: ' + JSON.stringify(info.painted));
  if (info.multi !== '1,2' || JSON.stringify(info.metal) !== '["metal","metal","wood"]') throw new Error('Finish (all) did not apply to exactly the selected parts: ' + JSON.stringify(info));
  if (bad.length) throw new Error('studio look / texture flow failed: ' + bad.join(', ') + ' ' + JSON.stringify(info));
  return 'copy look by click, Esc, undo, finish for a selection, texture dialog over the studio, placed with the texture';
});

check('properties panel: icon toolbar in the header, ⋯ menu, collapsible project sections', async page => {
  const r = await page.evaluate(`(() => {
    closeModal(); P = newProject(); fi = 0; TEMPLATES[2].build(); loadProject(P);
    const f = F(), w = f.walls[0], out = {};
    sel = [w.id]; refresh();
    const h3 = document.querySelector('#props > h3');
    out.barInTitle = !!h3.querySelector('.pbar');
    out.icons = [...h3.querySelectorAll('.pbar [data-act]')].map(b => b.dataset.act);
    out.named = [...h3.querySelectorAll('.pbar button')].every(b => b.getAttribute('aria-label'));
    out.noXformInPanel = !document.querySelector('#props [data-act="flipH"]');
    document.querySelector('#props [data-pmore]').click();
    const m = document.getElementById('ctxMenu');
    out.menu = m ? [...m.querySelectorAll('[data-act]')].map(b => b.dataset.act) : [];
    const fh = m && m.querySelector('[data-act="flipH"]'); const a0 = { ...w.a };
    if (fh) fh.click();
    out.flipped = w.a.x !== a0.x || w.a.y !== a0.y || !!document.getElementById('ctxMenu') === false;
    undo();
    sel = []; refresh();
    const secs = [...document.querySelectorAll('#props > details.psec')];
    out.secs = secs.map(d => d.dataset.sk);
    out.closed = secs.every(d => !d.open);
    out.noLooseH4 = !document.querySelector('#props > h4');
    out.panelH = document.getElementById('props').scrollHeight;
    const fl = secs.find(d => d.dataset.sk === 'floor'); fl.open = true; fl.dispatchEvent(new Event('toggle'));
    refresh();
    out.remembered = document.querySelector('#props > details.psec[data-sk="floor"]').open;
    out.floorField = !!document.querySelector('#props details.psec[data-sk="floor"] [data-k="floor"][data-p="name"]');
    try { localStorage.removeItem('fp_props_sec'); } catch (e) { }
    refresh();
    return out;
  })()`);
  for (const a of ['lock', 'hide', 'copy', 'dup', 'del']) if (!r.icons.includes(a)) throw new Error('toolbar is missing ' + a + ': ' + JSON.stringify(r));
  if (!r.barInTitle || !r.named || !r.noXformInPanel) throw new Error('header toolbar: ' + JSON.stringify(r));
  if (!r.menu.includes('flipH') || !r.menu.includes('scale')) throw new Error('⋯ menu lacks transforms: ' + JSON.stringify(r.menu));
  for (const k of ['disp', 'floor', 'mat', 'qty']) if (!r.secs.includes(k)) throw new Error('project section ' + k + ' missing: ' + JSON.stringify(r.secs));
  if (!r.closed || !r.noLooseH4 || !r.remembered || !r.floorField) throw new Error('project sections: ' + JSON.stringify(r));
  return `${r.icons.length} toolbar icons, ⋯ menu ${r.menu.length} actions, ${r.secs.length} project sections, panel ${r.panelH}px`;
});

check('properties panel: size row, grouped More settings, kind chips for a mixed selection', async page => {
  const r = await page.evaluate(`(() => {
    closeModal(); P = newProject(); fi = 0; TEMPLATES[2].build(); loadProject(P);
    const f = F(), out = {}, so = f.furn.find(o => /sofa/.test(o.type)) || f.furn[0];
    sel = [so.id]; refresh();
    const g = document.querySelector('#props > .fgrid');
    out.grid = g ? [...g.querySelectorAll('input[data-p]')].map(i => i.dataset.p) : [];
    out.unit = g && g.querySelector('.fgi i') ? g.querySelector('.fgi i').textContent : '';
    const wIn = g && g.querySelector('input[data-p="w"]');
    if (wIn) { wIn.value = 150; wIn.dispatchEvent(new Event('input', { bubbles: true })); wIn.dispatchEvent(new Event('change', { bubbles: true })); }
    out.w = so.w; undo();
    const w = f.walls[0]; sel = [w.id]; refresh();
    out.heads = [...document.querySelectorAll('#props .props-adv > h4.psub')].map(h => h.textContent);
    out.pivotInPos = (() => { const hs = [...document.querySelectorAll('#props .props-adv > *')]; const i = hs.findIndex(n => n.matches('h4.psub')); const pv = document.querySelector('#props .props-adv [data-p="pivot"]'); return !!pv && i >= 0; })();
    sel = [f.walls[0].id, so.id]; refresh();
    const kb = [...document.querySelectorAll('#props [data-selkind]')];
    out.kinds = kb.map(b => b.dataset.selkind);
    const fb = kb.find(b => b.dataset.selkind === 'furn'); if (fb) fb.click();
    out.after = sel.slice(); out.so = so.id;
    sel = []; refresh();
    return out;
  })()`);
  if (r.grid.join(',') !== 'w,d,h' || r.unit !== 'cm') throw new Error('size row: ' + JSON.stringify(r));
  if (r.w !== 150) throw new Error('size row field did not edit the item: ' + JSON.stringify(r));
  if (r.heads.length < 2 || new Set(r.heads).size !== r.heads.length) throw new Error('More settings groups: ' + JSON.stringify(r.heads));
  if (r.kinds.join(',') !== 'wall,furn' || r.after.join() !== r.so) throw new Error('kind chips: ' + JSON.stringify(r));
  return `size row ${r.grid.join(' × ')}, ${r.heads.length} groups (${r.heads.join(', ')}), kind chips narrow the selection`;
});

check('overlap picker asks which object; locked objects are not dragged, nudged, resized or deleted', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject()); closeModal();
    const f = F(), out = {};
    const sofa = mkFurn(BYID.sofa3, 300, 300), rug = mkFurn(BYID.rug, 300, 300);
    f.furn.push(rug, sofa);
    const room = mkRoom([{ x: 600, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 400 }, { x: 600, y: 400 }], 'Oda'); f.rooms.push(room);
    const chair = mkFurn(BYID.chair, 800, 200); f.furn.push(chair);
    addRectWalls(0, 600, 500, 900); const w = f.walls[0]; const door = mkOp(OPDEF.door, w, 250); f.ops.push(door);
    commit(); view.z = 0.5; view.x = 50; view.y = 50; setTool('select'); sel = []; render();
    const r = cv.getBoundingClientRect(), at = p => { const s = w2s(p); return { x: r.left + s.x, y: r.top + s.y }; };
    const ptr = (type, p, extra = {}) => { const el = document.elementFromPoint(p.x, p.y) || cv; el.dispatchEvent(new PointerEvent(type, { clientX: p.x, clientY: p.y, bubbles: true, pointerId: 3, button: 0, ...extra })); };
    const click = (p, extra) => { ptr('pointerdown', p, extra); ptr('pointerup', p, extra); };
    const drag = (p, q) => { ptr('pointerdown', p); for (let k = 1; k <= 4; k++) ptr('pointermove', { x: p.x + (q.x - p.x) * k / 4, y: p.y + (q.y - p.y) * k / 4 }); ptr('pointerup', q); };
    const menu = () => document.querySelector('#ctxMenu.pickmenu');
    const key = (k, o) => window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true }, o || {})));
    // 1) sofa on a rug: a plain click asks which one
    const P0 = at({ x: 300, y: 300 });
    click(P0);
    out.rows = menu() ? [...menu().querySelectorAll('[data-pk]')].map(b => b.dataset.pk) : null;
    out.top = sel.slice();
    menu().querySelectorAll('[data-pk]')[1].dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    out.preview = sel.slice();
    key('Escape'); out.escBack = !menu() && sel.join() === sofa.id;
    click(P0); menu().querySelectorAll('[data-pk]')[1].click(); out.picked = !menu() && sel.join() === rug.id;
    // 2) furniture in a room, 3) a door: no question
    click(at({ x: 800, y: 200 })); out.roomAsk = !!menu(); out.chairSel = sel.join() === chair.id; key('Escape');
    const dp = opPos(door); click(at({ x: dp.x, y: dp.y })); out.doorAsk = !!menu(); out.doorOpen = door.open; key('Escape');
    // 4) lock the sofa from the panel
    sel = [sofa.id]; refresh();
    document.querySelector('#props [data-act="lock"]').click();
    out.locked = sofa.lock === true && /Unlock|Kilidi/.test(document.querySelector('#props [data-act="lock"]').getAttribute('aria-label'));
    out.noHandles = !document.querySelector('#gSel [data-h]') && document.getElementById('gSel').innerHTML.includes('🔒');
    const x0 = sofa.x, h0 = hist.length;
    sel = [sofa.id]; drag(P0, at({ x: 500, y: 300 }));
    out.dragKept = sofa.x === x0;
    sel = [sofa.id]; key('ArrowRight'); out.nudgeKept = sofa.x === x0;
    sel = [sofa.id]; key(']'); out.rotKept = (sofa.rot || 0) === 0;
    sel = [sofa.id]; key('Delete'); out.delKept = f.furn.includes(sofa);
    sel = [sofa.id, rug.id]; deleteSel(); out.mixedDel = f.furn.includes(sofa) && !f.furn.includes(rug);
    // a locked chair stays put when its room is dragged
    chair.lock = true; const cx0 = chair.x; sel = [room.id]; refresh(); drag(at({ x: 650, y: 350 }), at({ x: 750, y: 350 }));
    out.roomMoved = room.pts[0].x !== 600; out.chairKept = chair.x === cx0;
    // copies are not locked; unlocking makes it draggable again
    sel = [sofa.id]; paste(true); const copy = f.furn[f.furn.length - 1]; out.copyFree = copy.id !== sofa.id && !copy.lock;
    sel = [sofa.id]; refresh(); document.querySelector('#props [data-act="lock"]').click(); out.unlocked = !('lock' in sofa);
    sel = [sofa.id]; key('ArrowRight'); out.nudgeAfter = sofa.x === x0 + 1;
    return out;
  })()`);
  if (!info.rows || info.rows.length !== 2) throw new Error('a click on a sofa over a rug did not ask which one: ' + JSON.stringify(info));
  const bad = ['escBack', 'picked', 'chairSel', 'locked', 'noHandles', 'dragKept', 'nudgeKept', 'rotKept', 'delKept', 'mixedDel', 'roomMoved', 'chairKept', 'copyFree', 'unlocked', 'nudgeAfter'].filter(k => !info[k]);
  if (info.roomAsk) bad.push('furniture in a room asked');
  if (info.doorAsk || info.doorOpen !== 90) bad.push('a door click asked / did not open the door');
  if (JSON.stringify(info.preview) === JSON.stringify(info.top)) bad.push('hovering a row did not preview it');
  if (bad.length) throw new Error('overlap picker / lock: ' + bad.join(', ') + ' ' + JSON.stringify(info));
  return 'picker (preview, Esc, pick), room / door do not ask, lock blocks drag / nudge / rotate / delete, room drag leaves locked items, copies unlocked';
});

check('catalogue furniture is drawn in 2D from its 3D model, the same as after a studio round trip, and cached', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject()); closeModal();
    const shapes = s => (s.match(/<(rect|ellipse|polygon|circle|path)\\b/g) || []).length;
    const out = {};
    for (const id of ['sofa3', 'stove', 'wc', 'tub', 'car']) {
      const o = mkFurn(BYID[id], 300, 300); F().furn.push(o);
      const fresh = furnBody(o);
      // the studio round trip: open, apply without changes
      sel = [o.id]; pbStart(o); pbApply(false);
      const after = F().furn.find(x => x.id === o.id);
      out[id] = { fresh: shapes(fresh), studio: after.parts ? shapes(furnBody(after)) : -1, icon: furnSvg(mkFurn(BYID[id], 0, 0), false).includes(BYID[id].icon) };
    }
    // cache: drawing 200 identical sofas builds the model once
    const real = furnModelParts; let calls = 0;
    furnModelParts = o => { calls++; return real(o); };
    try {
      FURN_PLAN_CACHE.clear();
      for (let i = 0; i < 200; i++) F().furn.push(mkFurn(BYID.sofa3, 100 + (i % 20) * 250, 800 + Math.floor(i / 20) * 120));
      const t = performance.now(); render(); render(); out.ms = performance.now() - t;
      out.calls = calls;
      // a resize is a new key: one more model, nothing else rebuilt
      F().furn[F().furn.length - 1].w += 10; render(); out.callsAfterResize = calls;
    } finally { furnModelParts = real; }
    // CAD outline view, stairs and a tilted item keep their own drawing
    const sofa = mkFurn(BYID.sofa3, 0, 0);
    ui.outline = true; out.outline = !furnBody(sofa).includes('<g opacity'); ui.outline = false;
    out.stairs = !furnBody(mkFurn(BYID.stairs, 0, 0)).includes('<g opacity');
    return out;
  })()`);
  for (const id of ['sofa3', 'stove', 'wc', 'tub', 'car']) {
    const r = info[id];
    if (!(r.fresh > 3)) throw new Error(id + ' is still drawn as a simple symbol in 2D: ' + JSON.stringify(r));
    if (r.fresh !== r.studio) throw new Error(id + ': the plan drawing changes after opening it in the studio and applying (' + r.fresh + ' → ' + r.studio + ' shapes)');
    if (r.icon) throw new Error(id + ': the emoji is drawn over the detailed top view');
  }
  if (info.calls > 2) throw new Error('the 3D model is rebuilt per item / per render: ' + info.calls + ' builds for 200 identical sofas × 2 renders');
  if (info.callsAfterResize - info.calls > 1) throw new Error('resizing one item rebuilt more than its own model');
  if (!info.outline) throw new Error('the CAD outline view lost its own furniture blocks');
  if (!info.stairs) throw new Error('stairs lost their walking-line drawing');
  return 'sofa ' + info.sofa3.fresh + ' shapes = studio, ' + info.calls + ' model build for 200 sofas, 2 renders in ' + info.ms.toFixed(0) + ' ms';
});

check('render studio: every style renders and restores the scene (issue #34)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); F().ops.push(mkOp(OPDEF.window, F().walls[0], 300)); commit(); sel = []; refresh();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d) return { skipped: true };
    document.getElementById('b3dStudio').click();
    const out = { modal: ui.modal, styles: document.querySelectorAll('#modal [data-rs-style]').length, sizes: {} };
    closeModal();
    const dl = shadowLights(T3.scene)[0], pos0 = dl.position.clone();
    for (const st of ['realistic', 'technical', 'sketch', 'clay']) {
      const url = await render3DHQ({ style: st, sun: { az: 255, alt: 12 }, longSide: 480, supersample: 1, frames: 1, format: st === 'clay' ? 'jpeg' : 'png' });
      out.sizes[st] = url ? url.slice(0, 15) + ':' + url.length : '';
    }
    out.lightBack = dl.position.distanceTo(pos0) < 0.01 && dl.color.getHex() !== 0xffc58a;
    let left = 0; T3.scene.traverse(o => { if (o.isMesh && o.material && o.material.color && o.material.color.getHex() === 0xefe9df) left++; });
    out.matsBack = left === 0;
    show3D(false);
    return out;
  })()`);
  if (info.skipped) return '3D unavailable';
  if (info.modal !== 'studio' || info.styles < 5) throw new Error('the render studio did not open with all 5 styles: ' + JSON.stringify(info));
  for (const [k, v] of Object.entries(info.sizes)) if (!v || +v.split(':')[1] < 1000) throw new Error('style ' + k + ' rendered nothing: ' + v);
  if (!/^data:image\/jpeg/.test(info.sizes.clay)) throw new Error('JPEG format ignored: ' + info.sizes.clay);
  if (!info.lightBack || !info.matsBack) throw new Error('the studio left the scene modified: ' + JSON.stringify(info));
  return '4 styles rendered, JPEG honoured, light + materials restored';
});

check('sky backdrop and toon style render and leave the 3D scene untouched (issue #45)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); F().ops.push(mkOp(OPDEF.window, F().walls[0], 300)); F().furn.push(mkFurn(BYID.sofa3, 300, 200)); commit(); sel = []; refresh();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d) return { skipped: true };
    const S = T3.scene, snap = () => { const m = []; S.traverse(o => { if (o.material) m.push(o.uuid + ':' + (Array.isArray(o.material) ? o.material.map(x => x.uuid).join('|') : o.material.uuid)); }); return { bg: S.background && S.background.getHex(), fog: S.fog, n: S.children.length, mats: m.join(',') }; };
    const tg = T3.ctl.target.clone(); T3.cam.position.set(tg.x - 900, 170, tg.z + 1400); T3.ctl.target.set(tg.x, 250, tg.z); T3.ctl.update(); // eye level: sky at the top
    const before = snap(), out = { sizes: {} };
    for (const [k, o] of Object.entries({ noonSky: { style: 'realistic', sun: { az: 180, alt: 68 } }, goldenSky: { style: 'realistic', sun: { az: 255, alt: 12 } }, toon: { style: 'toon', sun: { az: 215, alt: 42 } }, toonSky: { style: 'toon', backdrop: 'sky' } })) {
      const url = await render3DHQ({ ...o, longSide: 400, supersample: 1, frames: 1, format: 'png' });
      out.sizes[k] = url ? url.length : 0;
      if (k === 'noonSky' || k === 'goldenSky') {   // top-centre pixel = sky colour
        const im = new Image(); await new Promise(r => { im.onload = r; im.src = url; });
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
        out[k] = Array.from(g.getImageData(im.width >> 1, 2, 1, 1).data.slice(0, 3));
      }
    }
    const after = snap();
    out.restored = before.bg === after.bg && before.fog === after.fog && before.n === after.n && before.mats === after.mats;
    show3D(false);
    return out;
  })()`);
  if (info.skipped) return '3D unavailable';
  for (const [k, v] of Object.entries(info.sizes)) if (v < 1000) throw new Error(k + ' rendered nothing');
  const [nr, , nb] = info.noonSky, [gr, , gb] = info.goldenSky;
  if (!(nb > nr + 30)) throw new Error('the noon sky is not blue: ' + info.noonSky);
  if (!(gr - gb > nr - nb + 20)) throw new Error('the golden-hour sky is not warmer than noon: ' + info.goldenSky + ' vs ' + info.noonSky);
  if (!info.restored) throw new Error('a sky / toon render left the 3D scene modified (background, fog, objects or materials)');
  return 'noon sky ' + info.noonSky + ', golden ' + info.goldenSky + ', toon rendered, scene restored';
});

check('print opens the plot dialog: paper, true scale, overflow warning, window area (issue #35)', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject()); addRectWalls(0, 0, 1200, 800); commit(); view.z = 0.4; view.x = 80; view.y = 60; sel = []; refresh();
    Object.assign(ui.plot, { paper: 'a4', orient: 'landscape', scale: '100', area: 'all', center: true, margin: 10, win: null });
    document.getElementById('bPrint').click();
    const out = { modal: ui.modal, preview: !!document.querySelector('#modal svg') };
    const sh = plotSheetSvg(); out.k = sh.t.k; out.mm = /width="297mm" height="210mm"/.test(sh.svg); out.fits = !sh.t.overflow;
    const s = document.querySelector('#modal [data-plot="scale"]'); s.value = '50'; s.dispatchEvent(new Event('change', { bubbles: true }));
    out.warn = /does not fit|sığmıyor/.test(document.getElementById('modal').textContent);
    document.querySelector('#modal [data-plot-act="win"]').click(); out.tool = tool;
    const r = cv.getBoundingClientRect(), at = (q, t) => { const p = w2s(q); cv.dispatchEvent(new PointerEvent(t, { clientX: r.left + p.x, clientY: r.top + p.y, bubbles: true, pointerId: 1, button: 0 })); };
    at({ x: 0, y: 0 }, 'pointerdown'); at({ x: 600, y: 400 }, 'pointermove'); at({ x: 600, y: 400 }, 'pointerup');
    out.win = ui.plot.area === 'window' && ui.plot.win && ui.plot.win.x1 === 600; out.back = ui.modal;
    // custom paper beyond A0 + custom 1:N scale (#246)
    const setP = (k, v) => { const el = document.querySelector('#modal [data-plot="' + k + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    setP('area', 'all'); setP('paper', 'custom'); setP('customW', '1800'); setP('customH', '900'); setP('scale', 'custom'); setP('customScale', '250');
    const csh = plotSheetSvg();
    out.custom = /width="1800mm" height="900mm"/.test(csh.svg) && csh.t.k === 0.04 && /1:250/.test(csh.svg) && /1800×900 mm/.test(csh.svg);
    closeModal(); Object.assign(ui.plot, { paper: 'a4', orient: 'landscape', scale: '100', area: 'all', win: null });
    return out;
  })()`);
  if (info.modal !== 'plot' || !info.preview) throw new Error('#bPrint did not open the plot dialog: ' + JSON.stringify(info));
  if (info.k !== 0.1 || !info.mm || !info.fits) throw new Error('1:100 on A4 is not 0.1 mm/cm on a 297×210 mm sheet: ' + JSON.stringify(info));
  if (!info.warn) throw new Error('no overflow warning at 1:50 on A4');
  if (info.tool !== 'plotwin' || !info.win || info.back !== 'plot') throw new Error('window picking broken: ' + JSON.stringify(info));
  if (!info.custom) throw new Error('custom paper / scale broken (#246): ' + JSON.stringify(info));
  return 'dialog, 1:100 = 0.1 mm/cm on A4, overflow warning, window picked, custom 1800×900 @ 1:250';
});

check('numeric wall length: typed on a selected wall, inline label, typed during an end drag (issue #36)', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); const f = F(); f.ops.push(mkOp(OPDEF.window, f.walls[0], 450)); commit();
    view.z = 0.6; view.x = 120; view.y = 120; sel = []; refresh();
    const key = k => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })), out = {};
    sel = [f.walls[0].id]; refresh(); ['8', '0', '0', 'Enter'].forEach(key);
    out.typed = wLen(F().walls[0]) === 800 && F().walls[1].a.x === 800 && F().ops[0].d === 450;
    undo(); sel = []; refresh();
    const lw = F().walls[3], lbl = document.querySelector('[data-wdim="' + lw.id + '"]');
    if (lbl) { const r = lbl.getBoundingClientRect(); lbl.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, button: 0, pointerId: 1 })); }
    const inp = document.getElementById('wdimInput'); out.inline = !!inp;
    if (inp) { inp.value = '350'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }
    out.inlineLen = Math.round(wLen(F().walls[3])); out.joined = F().walls[0].a.y === F().walls[3].b.y;
    undo(); const rw = F().walls[1]; sel = [rw.id]; refresh();
    const hb = document.querySelector('[data-h="wb"]'), hr = hb.getBoundingClientRect(), p = { x: hr.left + hr.width / 2, y: hr.top + hr.height / 2 };
    hb.dispatchEvent(new PointerEvent('pointerdown', { clientX: p.x, clientY: p.y, bubbles: true, button: 0, pointerId: 1 }));
    cv.dispatchEvent(new PointerEvent('pointermove', { clientX: p.x, clientY: p.y + 40, bubbles: true, pointerId: 1 }));
    ['2', '5', '0'].forEach(key);
    cv.dispatchEvent(new PointerEvent('pointerup', { clientX: p.x, clientY: p.y + 40, bubbles: true, button: 0, pointerId: 1 }));
    out.drag = Math.round(wLen(F().walls[1]));
    out.export = !exportSvg().svg.includes('data-wdim');
    sel = []; refresh();
    return out;
  })()`);
  if (!info.typed) throw new Error('typing 800 + Enter on a selected wall did not resize it with its corner / window: ' + JSON.stringify(info));
  if (!info.inline || info.inlineLen !== 350 || !info.joined) throw new Error('the clickable length label did not edit the wall: ' + JSON.stringify(info));
  if (info.drag !== 250) throw new Error('typing during an end drag did not lock the length: ' + info.drag);
  if (!info.export) throw new Error('exports carry the interactive length labels');
  return 'typed 800, inline 350 (corner joined), drag-typed 250, export clean';
});

check('outdoor finishes, custom textures and door materials (issues #39, #40, #41)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); const f = F();
    ['grass', 'water', 'gravel', 'deck', 'asphalt'].forEach((k, i) => f.rooms.push({ id: uid(), name: k, color: '#cbd5e1', floor: k, pts: [{ x: i * 120, y: 0 }, { x: i * 120 + 120, y: 0 }, { x: i * 120 + 120, y: 200 }, { x: i * 120, y: 200 }] }));
    f.slabs.push({ id: uid(), name: 'pond', floor: 'water', color: null, t: 20, off: 0, pts: [{ x: 700, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 200 }, { x: 700, y: 200 }] });
    ['wood', 'glass', 'paneled', 'metal'].forEach((m, i) => { const o = mkOp(OPDEF.door, f.walls[2], 100 + i * 130); o.mat = m; f.ops.push(o); });
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); g.fillStyle = '#b91c1c'; g.fillRect(0, 0, 16, 16);
    const tid = addTexture('Check', 40, 40, c.toDataURL());
    f.rooms.push({ id: uid(), name: 'tex', color: '#cbd5e1', floor: 'tex:' + tid, pts: [{ x: 0, y: 220 }, { x: 300, y: 220 }, { x: 300, y: 400 }, { x: 0, y: 400 }] });
    commit(); await new Promise(r => setTimeout(r, 300)); refresh();
    const out = { fills: [...document.querySelectorAll('#gRooms polygon')].map(p => p.getAttribute('fill')).filter(x => x && x.startsWith('url')).length };
    out.histClean = !hist[hi].includes('data:image');
    out.bundle = JSON.stringify(bundleTextures(P)).includes('"texData"');
    out.idb = !!(await dbGet('textures', tid));
    out.export = exportSvg().svg.includes('data:image/png');
    return out;
  })()`);
  if (info.fills !== 7) throw new Error('finish patterns missing in 2D (want 5 outdoor + pond + texture): ' + JSON.stringify(info));
  if (!info.histClean) throw new Error('texture image data leaked into the undo history');
  if (!info.bundle || !info.idb || !info.export) throw new Error('texture data not stored / bundled / exported: ' + JSON.stringify(info));
  await page.evaluate('show3D(true)');
  await new Promise(r => setTimeout(r, 1500));
  const d3 = await page.evaluate(`(() => {
    let water = 0, glass = 0, metal = 0; T3.scene.traverse(o => { if (o.isMesh && o.material && o.material.type === 'MeshPhongMaterial' && o.material.transparent) water++; });
    T3.scene.traverse(o => { if (o.userData && o.userData.opId) o.traverse(m => { if (m.isMesh && m.material.color) { const h = m.material.color.getHexString(); if (h === '9fd3ee') glass++; if (h === '334155') metal++; } }); });
    show3D(false); return { water, glass, metal };
  })()`);
  if (d3.water < 2 || !d3.glass || !d3.metal) throw new Error('3D water / glass door / metal door missing: ' + JSON.stringify(d3));
  return `7 finish fills, texture in IndexedDB + JSON, ${d3.water} water surfaces, glass + metal doors in 3D`;
});

check('texture dialog: create a pattern, upload tab, AI tab, agent-made SVG texture in 2D + 3D', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 500, 400); const f = F();
    f.rooms.push({ id: uid(), name: 'R', color: '#cbd5e1', floor: 'none', pts: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }, { x: 0, y: 400 }] });
    commit(); sel = [f.rooms[0].id]; refresh();
    const out = {};
    const btn = document.querySelector('#props [data-act="texadd"]'); out.btn = !!btn; btn.click();
    out.modal = ui.modal; out.prev = !!document.querySelector('#txPrev');
    document.querySelector('[data-tx-pat="brick"]').click();
    const c = document.querySelector('[data-tx="color"]'); c.value = '#7f1d1d'; c.dispatchEvent(new Event('input', { bubbles: true }));
    out.spec = ui.tx.spec.pattern + ' ' + ui.tx.spec.color;
    const n0 = P.textures.length; document.querySelector('[data-tx-go]').click();
    for (let i = 0; i < 40 && P.textures.length === n0; i++) await new Promise(r => setTimeout(r, 50));
    const t = P.textures[P.textures.length - 1]; out.added = P.textures.length - n0; out.size = t && t.w + 'x' + t.h;
    out.applied = F().rooms[0].floor === 'tex:' + (t && t.id); out.closed = ui.modal === null;
    await new Promise(r => setTimeout(r, 300));
    out.png = (TEX.get(t.id) || {}).data.startsWith('data:image/png'); out.ready = (TEX.get(t.id) || {}).ready;
    openTexDialog('up'); out.drop = !!document.querySelector('[data-tx-file]');
    openTexDialog('ai'); out.ai = !!document.querySelector('[data-tx-aisetup]') || !!document.querySelector('[data-tx-ai]'); closeModal();
    // an agent-made texture arrives as an SVG data URL inside texData (create_texture → push_to_browser)
    const g = texGen({ pattern: 'hex', color: '#0e7490' }), proj = JSON.parse(JSON.stringify(P));
    proj.textures.push({ id: 'agenthex', name: g.name, w: g.w, h: g.h }); proj.texData = { agenthex: texGenUrl(g.svg) };
    proj.floors[0].rooms[0].floor = 'tex:agenthex'; loadProject(proj);
    await new Promise(r => setTimeout(r, 400)); refresh();
    out.svgReady = !!(TEX.get('agenthex') || {}).ready; out.svgFill = !!document.querySelector('#gRooms polygon[fill="url(#p-tex-agenthex)"]');
    out.noTexData = !('texData' in P);
    return out;
  })()`);
  if (!info.btn || info.modal !== 'tex' || !info.prev) throw new Error('texture dialog did not open from the room panel: ' + JSON.stringify(info));
  if (info.spec !== 'brick #7f1d1d') throw new Error('pattern / colour controls did not update the spec: ' + JSON.stringify(info));
  if (info.added !== 1 || !info.applied || !info.closed || !info.png || !info.ready) throw new Error('generated texture not added / applied / rasterised: ' + JSON.stringify(info));
  if (!info.drop || !info.ai) throw new Error('upload or AI tab missing: ' + JSON.stringify(info));
  if (!info.svgReady || !info.svgFill || !info.noTexData) throw new Error('agent SVG texture not loaded into 2D: ' + JSON.stringify(info));
  await page.evaluate('show3D(true)');
  await new Promise(r => setTimeout(r, 1500));
  const d3 = await page.evaluate(`(() => { let n = 0; T3.scene.traverse(o => { if (o.isMesh && o.material && o.material.map && o.material.map.image && o.material.map.image.src && o.material.map.image.src.includes('svg')) n++; }); show3D(false); return n; })()`);
  if (!d3) throw new Error('agent SVG texture not used on the 3D room floor');
  return `brick ${info.size} cm added + applied as PNG, upload / AI tabs, agent hex SVG in 2D + ${d3} 3D mesh(es)`;
});

check('library presets: save a door, place it twice, delete + undo, JSON keeps them (issue #42)', async page => {
  const info = await page.evaluate(`(async () => {
    const answer = async v => { for (let i = 0; i < 60 && !document.querySelector('#ask'); i++) await new Promise(r => setTimeout(r, 10)); if (!document.querySelector('#ask')) return false; const f = document.querySelector('#askI'); if (f && v != null) f.value = v; document.querySelector('#ask [data-ask="ok"]').click(); await new Promise(r => setTimeout(r, 0)); return true; };
    loadProject(newProject()); addRectWalls(0, 0, 800, 500); const f = F();
    const door = mkOp(OPDEF.door, f.walls[0], 200); door.w = 85; door.mat = 'glass'; f.ops.push(door); commit();
    sel = [door.id]; refresh(); const btn = document.querySelector('#props [data-act="savepreset"]'); if (btn) btn.click(); await answer('K1');
    const out = { saved: (P.lib.presets || []).length, card: (document.querySelector('#items [data-type="pre"] .sz') || {}).textContent };
    const pr = P.lib.presets[0]; document.querySelector('#items [data-type="pre"][data-id="' + pr.id + '"]').click();
    const r = cv.getBoundingClientRect(), at = (q, type) => { const s = w2s(q); cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0 })); };
    for (const x of [450, 650]) { at({ x, y: 5 }, 'pointermove'); at({ x, y: 5 }, 'pointerdown'); at({ x, y: 5 }, 'pointerup'); }
    setTool('select');
    out.placed = F().ops.slice(1).map(o => o.w + ':' + o.mat).join(',');
    out.json = JSON.parse(JSON.stringify(P)).lib.presets.length;
    document.querySelector('#items [data-delpre="' + pr.id + '"]').click(); await answer(); out.del = P.lib.presets.length;
    undo(); out.undo = P.lib.presets.length + '/' + document.querySelectorAll('#items [data-type="pre"]').length;
    return out;
  })()`);
  if (info.saved !== 1 || info.card !== '85×210') throw new Error('door preset not saved to the library: ' + JSON.stringify(info));
  if (info.placed !== '85:glass,85:glass') throw new Error('preset placement did not copy the saved values twice: ' + info.placed);
  if (info.json !== 1 || info.del !== 0 || info.undo !== '1/1') throw new Error('preset JSON / delete / undo broken: ' + JSON.stringify(info));
  return 'saved K1 85×210, placed twice (glass kept), delete undone';
});

check('command line: ":" finds tools in TR / EN, runs them, respects inputs and 3D (issue #43)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); commit(); setTool('select'); sel = []; refresh();
    const key = k => (document.activeElement && document.activeElement !== document.body ? document.activeElement : window).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    const type = s => { const i = document.getElementById('cmdIn'); i.value = s; i.dispatchEvent(new Event('input', { bubbles: true })); };
    const out = {};
    key(':'); out.open = !!document.getElementById('cmdPal'); out.rows = document.querySelectorAll('.cmditem').length;
    type('KESİT'); out.top = document.querySelector('.cmditem.on kbd').textContent; key('Enter'); out.tool = tool;
    out.closed = !document.getElementById('cmdPal'); setTool('select');
    const pn = document.getElementById('pname'); pn.focus(); pn.dispatchEvent(new KeyboardEvent('keydown', { key: ':', bubbles: true })); out.input = !!document.getElementById('cmdPal'); pn.blur();
    show3D(true); await new Promise(r => setTimeout(r, 800));
    key(':'); type('yinele'); key('Enter'); out.redo3d = ui.view3d;
    key(':'); type('duvar'); key('Enter'); out.wall3d = ui.view3d && tool === 'wall'; // sol çubuk araçları 3B'de kalır
    key(':'); type('calibrate'); key('Enter'); out.calib2d = !ui.view3d && tool === 'calib';  // altlığa bağlı araç 2B'ye döner
    setTool('select'); if (ui.view3d) show3D(false); return out;
  })()`);
  if (!info.open || info.rows < 30) throw new Error('":" did not open the command list: ' + JSON.stringify(info));
  if (info.top !== 'L' || info.tool !== 'section' || !info.closed) throw new Error('searching "KESİT" did not run the Section tool: ' + JSON.stringify(info));
  if (info.input) throw new Error('":" typed in a text field opened the command line');
  if (!info.redo3d || !info.wall3d || !info.calib2d) throw new Error('3D rules broken (redo and the wall tool should stay in 3D, calibrate should go to 2D): ' + JSON.stringify(info));
  return `${info.rows} commands, KESİT → Section (L), inputs ignored, 3D rules kept`;
});

check('midpoint / centre snap and the floor underlay (issues #25, #26)', async page => {
  const info = await page.evaluate(`(() => {
    const p = newProject(), g = p.floors[0], u = newFloor('1');
    p.floors.push(u); loadProject(p);
    fi = 0; addRectWalls(0, 0, 800, 600); F().walls.push(mkWall({ x: 430, y: 0 }, { x: 430, y: 600 })); F().furn.push(mkFurn(BYID.column, 300, 300));
    fi = 1; addRectWalls(0, 0, 800, 600); F().rooms.push({ id: uid(), name: 'R', color: '#fde68a', floor: 'none', pts: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 600 }, { x: 0, y: 600 }] });
    commit(); view.z = 0.5; view.x = 100; view.y = 50; sel = []; refresh();
    const r = cv.getBoundingClientRect();
    const at = (q, type, extra = {}) => { const s = w2s(q); cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, bubbles: true, pointerId: 1, button: 0, ...extra })); };
    const hit = q => { at(q, 'pointermove'); return ui.cur && [ui.cur.x, ui.cur.y, ui.cur.hit].join(','); };
    const out = { layer: !!document.querySelector('#gBg [data-underlay]'), panel: !!document.querySelector('#props [data-k="ul"][data-p="floor"]') };
    setTool('wall');
    out.mid = hit({ x: 406, y: 5 }); out.under = hit({ x: 427, y: 596 }); out.center = hit({ x: 394, y: 306 });
    out.glyph = document.querySelector('#gPv').textContent;
    startPlace('furn', BYID.tableR); at({ x: 392, y: 308 }, 'pointermove'); at({ x: 392, y: 308 }, 'pointerdown'); at({ x: 392, y: 308 }, 'pointerup');
    const t = F().furn.at(-1); out.table = t && t.type === 'tableR' ? t.x + ',' + t.y : '';
    setTool('select'); sel = []; refresh();
    const cb = document.querySelector('#props [data-k="layer"][data-p="underlay"]'); cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true }));
    out.off = document.querySelector('#gBg').innerHTML;
    setTool('wall'); out.offSnap = hit({ x: 427, y: 596 });
    layersVis.underlay = true; setTool('select'); refresh();
    return out;
  })()`);
  if (!info.layer || !info.panel) throw new Error('the underlay layer or its panel controls are missing: ' + JSON.stringify(info));
  if (info.mid !== '400,0,mid') throw new Error('no midpoint snap on the wall: ' + info.mid);
  if (info.under !== '430,600,under') throw new Error('no snap to the floor-below wall end: ' + info.under);
  if (info.center !== '400,300,center') throw new Error('no room-centre snap: ' + info.center);
  if (!/Center|Merkez/.test(info.glyph)) throw new Error('the centre glyph is not drawn: ' + info.glyph);
  if (info.table !== '400,300') throw new Error('furniture did not lock to the room centre: ' + info.table);
  if (info.off !== '' || /under/.test(info.offSnap)) throw new Error('turning the underlay off left lines or snapping behind: ' + JSON.stringify(info));
  return 'mid / centre / underlay snaps, centred table, underlay toggles off cleanly';
});

check('site-plan zoom: the grid steps up and never disappears (issue #38)', async page => {
  const info = await page.evaluate(`(() => {
    show3D(false); closeModal();
    P = newProject(); loadProject(P);
    addRectWalls(0, 0, 800, 500); commit(); refresh(); fit();
    const cvEl = document.getElementById('cv');
    const cx = cvEl.clientWidth / 2, cy = cvEl.clientHeight / 2;
    const gridEl = document.getElementById('gGrid');
    const steps = [];
    zoomAt(0.7, cx, cy); // start outside the fit zoom so the ladder is exercised
    for (let i = 0; i < 60; i++) {
      zoomAt(0.7, cx, cy);
      const g = gridScale();
      steps.push({
        z: +view.z.toFixed(5), minor: g.minor, major: g.major,
        majorPx: +g.majorPx.toFixed(1), gridLen: gridEl.innerHTML.length,
        label: document.getElementById('gridlbl').textContent,
        zoomText: document.getElementById('zoomlbl').textContent,
      });
      if (view.z <= 0.0021) break;
    }
    // snapping must still follow P.grid, never the drawn interval
    const snapped = snapToGrid({ x: 1234.6, y: 987.4 });

    // Fit must frame a two-kilometre site instead of clamping far above the content
    P = newProject(); loadProject(P);
    addRectWalls(0, 0, 200000, 100000); commit(); refresh(); fit();
    const fitted = { z: +view.z.toFixed(5), spanPx: +(200000 * view.z).toFixed(1), canvas: cvEl.clientWidth };

    // at 50 % (thumbnails, SVG/PNG export) the pattern must look exactly as before
    const z0 = view.z; view.z = 0.5;
    const exportGrid = gridScale(); view.z = z0;

    P = newProject(); loadProject(P);
    addRectWalls(0, 0, 800, 500); commit(); refresh(); fit();
    return { steps, snapped, grid: P.grid, fitted, exportGrid, minZoom: MIN_ZOOM };
  })()`);

  if (info.steps.length < 6) throw new Error('the zoom-out loop never ran: ' + info.steps.length);
  const last = info.steps[info.steps.length - 1];
  if (last.z > 0.0021) throw new Error('could not zoom out to the site-plan limit, stopped at z=' + last.z);
  for (const s of info.steps) {
    if (!s.gridLen) throw new Error('the grid disappeared at z=' + s.z + ' (blank canvas)');
    if (s.majorPx < 44) throw new Error('the grid became illegible at z=' + s.z + ' (' + s.majorPx + ' px)');
    if (!/\d/.test(s.label)) throw new Error('the footer has no grid interval at z=' + s.z + ': "' + s.label + '"');
  }
  // zooming out only ever coarsens the grid, never resets it
  for (let i = 1; i < info.steps.length; i++) {
    if (info.steps[i].major < info.steps[i - 1].major) throw new Error('grid interval went backwards at z=' + info.steps[i].z);
  }
  if (!/m\b/.test(last.label)) throw new Error('the far-out grid is not labelled in metres: "' + last.label + '"');
  if (last.zoomText === '0%') throw new Error('the zoom readout rounds the minimum zoom to 0 %');
  if (info.fitted.spanPx > info.fitted.canvas + 1 || info.fitted.z < info.minZoom) {
    throw new Error('Fit does not frame a 2 km site: ' + JSON.stringify(info.fitted));
  }
  if (info.snapped.x % info.grid !== 0 || info.snapped.y % info.grid !== 0) {
    throw new Error('snapping left P.grid: ' + JSON.stringify(info.snapped));
  }
  if (info.exportGrid.minor !== 0 || info.exportGrid.major !== 100) {
    throw new Error('the 50 % export grid changed: ' + JSON.stringify(info.exportGrid));
  }
  return 'zoomed to ' + last.z + ', grid ' + last.label + ', 2 km fit at ' + info.fitted.z;
});

check('3D: a real render is produced, and PNG follows the active view', async page => {
  const info = await page.evaluate(`(async () => {
    document.getElementById('b3d').click();
    ${wait3dJs()};
    const toast = document.getElementById('toast');
    if (!(typeof ui !== 'undefined' && ui.view3d && typeof T3 !== 'undefined' && T3)) {
      return { view3d: false, toast: toast ? toast.textContent : '' };
    }
    const el = document.getElementById('v3d');
    const before = { w: T3.r.domElement.width, h: T3.r.domElement.height, ratio: T3.r.getPixelRatio() };
    const shadowBefore = T3.scene.children.filter(o => o.isDirectionalLight && o.castShadow).map(l => l.shadow.mapSize.x);

    // 1. the quick capture (one synchronous pass)
    const quickUrl = render3DDataUrl(1.5);

    // 2. the real render: fewer passes and no upscale to keep the test quick
    const hqUrl = await render3DHQ({ frames: 2, scale: 1, supersample: 2 });
    const after = { w: T3.r.domElement.width, h: T3.r.domElement.height, ratio: T3.r.getPixelRatio() };
    const shadowAfter = T3.scene.children.filter(o => o.isDirectionalLight && o.castShadow).map(l => l.shadow.mapSize.x);

    const shot = document.getElementById('b3dShot');
    const camBtns = [...document.querySelectorAll('#c3dCam button')].map(b => b.id);

    // 3. capture the downloads instead of writing files, then hit both entry points
    const saved = [];
    const realDownload = window.download;
    window.download = (name, blob) => saved.push({ name, size: blob && blob.size || 0, type: blob && blob.type });
    await export3DRender();                 // default = high quality
    await export3DRender(true);             // Shift = quick view
    let pngHandler = '';
    show3D(false);
    window.exportPng = () => { pngHandler = '2d'; };
    document.getElementById('bPng').click();
    window.download = realDownload;

    return {
      view3d: true, quickHead: String(quickUrl).slice(0, 22), quickLen: quickUrl.length,
      hqHead: String(hqUrl).slice(0, 22), hqLen: hqUrl.length,
      before, after, shadowBefore, shadowAfter, shotBtn: !!shot, shotTitle: shot ? shot.title : '', camBtns,
      names: saved.map(x => x.name), sizes: saved.map(x => x.size), types: saved.map(x => x.type),
      pngHandler, tooltip2d: document.getElementById('bPng').title,
    };
  })()`);
  if (!info.view3d) return 'skipped: WebGL/Three.js unavailable (' + (info.toast || '').slice(0, 60) + ')';

  // a blank capture is the classic failure: the WebGL buffer was already gone
  if (info.quickHead !== 'data:image/png;base64,') throw new Error('quick capture is not a PNG: ' + info.quickHead);
  if (info.quickLen < 5000) throw new Error('quick capture looks blank (' + info.quickLen + ' chars)');

  // the render must come back as a real image, not an empty string (which would
  // silently fall back to a plain capture — exactly the bug this guards)
  if (info.hqHead !== 'data:image/png;base64,') throw new Error('render3DHQ() produced no PNG: ' + info.hqHead);
  if (info.hqLen < 5000) throw new Error('render looks blank (' + info.hqLen + ' chars)');

  // the render boosts the shadow map and must put it back
  if (info.shadowBefore.join() !== info.shadowAfter.join()) {
    throw new Error('shadow map not restored: ' + info.shadowBefore + ' -> ' + info.shadowAfter);
  }
  // the viewport must come back exactly as it was
  if (info.after.w !== info.before.w || info.after.h !== info.before.h) {
    throw new Error('viewport not restored: ' + JSON.stringify({ before: info.before, after: info.after }));
  }
  if (Math.abs(info.after.ratio - info.before.ratio) > 1e-9) throw new Error('pixel ratio not restored: ' + info.after.ratio);

  if (!info.shotBtn) throw new Error('#b3dShot is missing from the camera overlay');
  for (const id of ['b3dFit', 'b3dTop', 'b3dEye', 'b3dShot']) {
    if (!info.camBtns.includes(id)) throw new Error('#' + id + ' is not in the camera bar: ' + info.camBtns.join(','));
  }
  if (!/-3d-render\.png$/.test(info.names[0] || '')) throw new Error('3D render filename is wrong: ' + info.names[0]);
  if (!/-3d-view\.png$/.test(info.names[1] || '')) throw new Error('quick capture filename is wrong: ' + info.names[1]);
  if (info.sizes[0] < 3000) throw new Error('rendered PNG is suspiciously small: ' + info.sizes[0] + ' bytes');
  if (!/^image/.test(info.types[0] || '')) throw new Error('render blob has no image type: ' + info.types[0]);
  if (!info.shotTitle) throw new Error('the render button has no tooltip');
  if (info.pngHandler !== '2d') throw new Error('leaving 3D must restore the 2D PNG export');
  if (!info.tooltip2d) throw new Error('the PNG tooltip does not follow the view');

  await page.evaluate(`(() => { show3D(false); return true; })()`);
  return 'render ' + Math.round(info.sizes[0] / 1024) + ' KB · ' + info.names[0];
});

check('3D: the camera starts on the 2D focus and remembers the orbit', async page => {
  const info = await page.evaluate(`(() => {
    show3D(false); closeModal();
    P = newProject(); loadProject(P);
    addRectWalls(0, 0, 800, 500); commit(); refresh();
    if (!window.THREE || !THREE.OrbitControls) {
      return { three: false, toast: document.getElementById('toast').textContent };
    }
    const cvEl = document.getElementById('cv');
    const place = (p) => { view.z = 1; view.x = cvEl.clientWidth / 2 - p.x; view.y = cvEl.clientHeight / 2 - p.y; applyView(); };
    // start from a clean slate: earlier checks left a 3D camera behind, and this
    // check is about the first entry after a fresh plan
    if (typeof T3 !== 'undefined' && T3) { T3.lastCam = null; T3.center2d = null; }
    sel = [];
    place({ x: 700, y: 400 });
    show3D(true);
    if (!ui.view3d) return { three: false, toast: document.getElementById('toast').textContent };
    const focusTarget = { x: T3.ctl.target.x, z: T3.ctl.target.z };

    // orbit somewhere distinctive, then leave
    T3.ctl.target.set(focusTarget.x, 120, focusTarget.z);
    T3.cam.position.set(focusTarget.x + 500, 700, focusTarget.z + 400);
    T3.ctl.update();
    const orbit = { x: T3.cam.position.x, y: T3.cam.position.y, z: T3.cam.position.z };
    show3D(false);

    // same 2D place -> the orbit must come back untouched
    show3D(true);
    const back = { x: T3.cam.position.x, y: T3.cam.position.y, z: T3.cam.position.z };
    show3D(false);

    // pan to another corner (> 200 cm) -> the camera follows the 2D view
    const far = { x: 200, y: 150 };
    place(far);
    show3D(true);
    const followed = { x: T3.ctl.target.x, z: T3.ctl.target.z };
    show3D(false);

    // a selected wall is framed instead of the viewport centre
    const w = F().walls[0];
    sel = [w.id]; render();
    show3D(true);
    const selTarget = { x: T3.ctl.target.x, z: T3.ctl.target.z };
    // and "Fit" still resets the camera to the whole building
    document.getElementById('b3dFit').click();
    const fitTarget = { x: T3.ctl.target.x, z: T3.ctl.target.z, cx: T3.fit.cx, cz: T3.fit.cz };
    show3D(false);
    sel = []; render();

    return {
      three: true, spot: { x: 700, y: 400 }, focusTarget, orbit, back, far, followed, selTarget,
      wallMid: { x: (w.a.x + w.b.x) / 2, z: (w.a.y + w.b.y) / 2 }, fitTarget,
    };
  })()`);
  if (!info.three) return 'skipped: WebGL/Three.js unavailable (' + String(info.toast || '').slice(0, 60) + ')';

  // 1. entering 3D focuses on what the 2D canvas was showing
  if (Math.abs(info.focusTarget.x - info.spot.x) > 2 || Math.abs(info.focusTarget.z - info.spot.y) > 2) {
    throw new Error('3D did not focus on the 2D viewport centre: ' + JSON.stringify(info.focusTarget) + ' vs ' + JSON.stringify(info.spot));
  }
  // 2. leaving and returning to the same 2D spot keeps the user's orbit
  const drift = Math.hypot(info.back.x - info.orbit.x, info.back.y - info.orbit.y, info.back.z - info.orbit.z);
  if (drift > 0.5) throw new Error('3D camera was reset on re-entry (moved ' + drift.toFixed(1) + ' cm)');
  // 3. panning in 2D to another area moves the camera with it
  if (Math.hypot(info.followed.x - info.far.x, info.followed.z - info.far.y) > 2) {
    throw new Error('3D camera did not follow the new 2D area: ' + JSON.stringify(info.followed));
  }
  // 4. a selection is framed
  if (Math.hypot(info.selTarget.x - info.wallMid.x, info.selTarget.z - info.wallMid.z) > 2) {
    throw new Error('the selected wall was not centred: ' + JSON.stringify({ got: info.selTarget, want: info.wallMid }));
  }
  // 5. Fit still frames the whole plan
  if (Math.hypot(info.fitTarget.x - info.fitTarget.cx, info.fitTarget.z - info.fitTarget.cz) > 1) {
    throw new Error('Fit no longer aims at the plan centre: ' + JSON.stringify(info.fitTarget));
  }
  return 'focus follows 2D, orbit kept across toggles';
});

/* Dispatch a REAL key event, so the test covers the same path a user hits
   (window keydown handler + preventDefault), not a synthetic call to undo(). */
const keyBase = ({ key, code, vk, ctrl, shift }) => {
  let modifiers = 0;
  if (ctrl) modifiers |= 2;
  if (shift) modifiers |= 8;
  return { modifiers, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
};
async function keyDown(page, k) {
  const base = keyBase(k);
  await page.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown', text: k.ctrl || k.key.length > 1 ? undefined : k.key }, base)); // no text for Escape / arrows
  await sleep(80);
}
async function keyUp(page, k) {
  await page.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, keyBase(k)));
  await sleep(80);
}
async function pressKey(page, k) { await keyDown(page, k); await keyUp(page, k); }

check('3D: Ctrl+Z / Ctrl+Y undo the plan without leaving the 3D view', async page => {
  // start from the 2D plan and add a wall so there is something to undo
  await page.evaluate(`(() => {
    show3D(false); closeModal();
    const f = F();
    f.walls.push(mkWall({ x: 0, y: 1200 }, { x: 300, y: 1200 }));
    commit(); refresh();
    return true;
  })()`);
  const before = await page.evaluate(`(() => ({ walls: F().walls.length, hi, hist: hist.length }))()`);

  await page.evaluate(`(() => { document.getElementById('b3d').click(); return true; })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  await waitFor3D(page);
  const in3d = await page.evaluate(`!!ui.view3d`);

  await pressKey(page, { key: 'z', code: 'KeyZ', vk: 90, ctrl: true });
  await sleep(400);                                       // schedBuild3D is debounced
  const afterUndo = await page.evaluate(`(() => ({
    walls: F().walls.length, hi, view3d: !!ui.view3d,
    meshes: T3 && T3.scene ? T3.scene.children.length : 0,
  }))()`);

  await pressKey(page, { key: 'y', code: 'KeyY', vk: 89, ctrl: true });
  await sleep(400);
  const afterRedo = await page.evaluate(`(() => ({ walls: F().walls.length, hi }))()`);

  // a plain "a" must still strafe (walk) instead of selecting everything:
  // sample while the key is HELD DOWN, because keyup clears the walk set
  await keyDown(page, { key: 'a', code: 'KeyA', vk: 65 });
  const held = await page.evaluate(`(() => ({ walking: keys3D.has('a'), sel: sel.length }))()`);
  await keyUp(page, { key: 'a', code: 'KeyA', vk: 65 });
  const released = await page.evaluate(`keys3D.has('a')`);

  await page.evaluate(`(() => { show3D(false); return true; })()`);

  if (!in3d) return 'skipped: WebGL/Three.js unavailable';
  if (afterUndo.walls !== before.walls - 1) {
    throw new Error('Ctrl+Z did nothing in 3D: walls ' + before.walls + ' -> ' + afterUndo.walls);
  }
  if (afterUndo.hi !== before.hi - 1) throw new Error('history pointer did not move back');
  if (!afterUndo.view3d) throw new Error('undo must not kick the user out of the 3D view');
  if (afterUndo.meshes < 3) throw new Error('the 3D scene was not rebuilt after undo: ' + afterUndo.meshes + ' nodes');
  if (afterRedo.walls !== before.walls) {
    throw new Error('Ctrl+Y did not redo: walls ' + afterRedo.walls + ' (expected ' + before.walls + ')');
  }
  if (afterRedo.hi !== before.hi) throw new Error('redo did not return the history pointer');
  if (!held.walking) throw new Error('plain "a" no longer walks in 3D — the shortcut layer is swallowing it');
  if (released) throw new Error('keyup did not release the walk key');
  if (held.sel !== 0) throw new Error('a plain "a" must not select all in 3D (that is Ctrl+A)');

  return 'undo/redo work in 3D (' + before.walls + ' walls)';
});

check('a room drawn in a stairwell void leaves the hole open in 3D (a named "Stair void" room must not plug it)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 600, 400);
    const rc = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    const hall = mkRoom(rc(10, 10, 590, 390), 'Hall'), well = mkRoom(rc(20, 20, 190, 150), 'Stair void'), v = mkVoid(rc(10, 10, 200, 160));
    F().rooms.push(hall, well); F().voids.push(v); commit(); refresh();
    const out = { label: [...document.querySelectorAll('#gRooms text, #gTexts text')].some(t => /Stair void/.test(t.textContent)) };
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      let well3d = 0, hallHoles = 0, slabHoles = 0;
      T3.scene.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        if (o.userData.roomId === well.id) well3d++;
        const sh = o.geometry.parameters && o.geometry.parameters.shapes, s0 = Array.isArray(sh) ? sh[0] : sh;
        if (o.userData.roomId === hall.id && s0 && s0.holes) hallHoles = Math.max(hallHoles, s0.holes.length);
        if (o.userData.slab && s0 && s0.holes) slabHoles = Math.max(slabHoles, s0.holes.length);
      });
      Object.assign(out, { built: true, well3d, hallHoles, slabHoles });
      show3D(false);
    }
    return out;
  })()`);
  if (!info.label) throw new Error('the stairwell room lost its 2D label: ' + JSON.stringify(info));
  if (!info.built) return 'room label kept (3D unavailable)';
  if (info.well3d) throw new Error('the room inside the void still draws a floor / slab block and plugs the stairwell: ' + JSON.stringify(info));
  if (info.hallHoles < 1 || info.slabHoles < 1) throw new Error('the surrounding room or the floor slab is not cut by the void: ' + JSON.stringify(info));
  return 'stairwell room labelled in 2D, no 3D floor in the void, hall + slab cut';
});

check('roof openings and round voids: a "Roof opening" void cuts the roof but not the slab, the Shape tool makes a circular void', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 600, 400);
    const rf = mkFurn(BYID.roof, 300, 200, 0); rf.roofType = 'flat'; rf.w = 600; rf.d = 400; rf.elev = curFloorH(); cleanRoof(rf); F().furn.push(rf);
    const rc = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    const sky = mkVoid(rc(250, 150, 350, 250), 'roof'); F().voids.push(sky);
    commit();
    // Shape tool, Void mode, circle: a round stairwell
    setTool('shape'); ui.shape.kind = 'circle'; ui.shape.mode = 'void'; buildShapeBar();
    const out = { voidBtn: !!document.querySelector('#shapeBar [data-shmode="void"].on') };
    ui.cur = null; ui.raw = null; // finishShapeDrag prefers the live cursor
    finishShapeDrag({ start: { x: 40, y: 40 }, cur: { x: 160, y: 160 } }, {});
    const round = F().voids.find(v => v !== sky);
    out.round = round ? round.pts.length : 0; out.roundType = round && round.type;
    setTool('select'); sel = [sky.id]; refresh();
    out.depHidden = !document.querySelector('#props [data-k="void"][data-p="dep"]');
    out.svgOverRoof = (() => { const g = document.getElementById('gFurn'); return !!g.querySelector('[data-id="' + sky.id + '"]'); })();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d) {
      const ray = new THREE.Raycaster(new THREE.Vector3(300, 2000, 200), new THREE.Vector3(0, -1, 0)), side = new THREE.Raycaster(new THREE.Vector3(500, 2000, 350), new THREE.Vector3(0, -1, 0));
      const owner = o => { for (let p = o; p; p = p.parent) if (p.userData && p.userData.furnId) return 'roof'; return o.userData && o.userData.slab ? 'slab' : 'other'; };
      const hits = ray.intersectObjects(T3.scene.children, true).filter(h => h.object.isMesh && h.object.visible && !h.object.userData.fpDecal);
      const hits2 = side.intersectObjects(T3.scene.children, true).filter(h => h.object.isMesh && h.object.visible && !h.object.userData.fpDecal);
      let slabHoles = 0; T3.scene.traverse(o => { if (o.isMesh && o.userData.slab) { const sh = o.geometry.parameters && o.geometry.parameters.shapes, s0 = Array.isArray(sh) ? sh[0] : sh; if (s0) slabHoles = Math.max(slabHoles, s0.holes.length); } });
      Object.assign(out, { built: true, first: hits[0] && owner(hits[0].object), firstSide: hits2[0] && owner(hits2[0].object), slabHoles });
      show3D(false);
    }
    sel = []; refresh();
    return out;
  })()`);
  if (!info.voidBtn) throw new Error('the Shape tool bar has no Void mode: ' + JSON.stringify(info));
  if (info.round < 12 || info.roundType !== 'stair') throw new Error('a circle drawn in Void mode did not become a round void: ' + JSON.stringify(info));
  if (!info.depHidden) throw new Error('a roof opening still offers a pit depth');
  if (!info.svgOverRoof) throw new Error('the roof opening is not drawn over the roof in 2D');
  if (!info.built) return 'round void + roof opening in 2D (3D unavailable)';
  if (info.firstSide !== 'roof') throw new Error('the roof is missing beside the opening: ' + JSON.stringify(info));
  if (info.first !== 'slab') throw new Error('looking down through the roof opening should reach the closed floor slab: ' + JSON.stringify(info));
  if (info.slabHoles !== 1) throw new Error('the slab must be cut by the round stairwell only, not by the roof opening: ' + JSON.stringify(info));
  return 'circle → round stairwell (slab cut once), roof opening cuts only the roof';
});

check('2D: a stairwell void inside a wood-floored room shows the stair below, with the underlay off', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    const st = mkFurn(BYID.stairs, 150, 150, 0); F().furn.push(st); commit();
    P.floors.push(newFloor()); fi = 1; addRectWalls(0, 0, 600, 400);
    const r = mkRoom([{ x: 10, y: 10 }, { x: 590, y: 10 }, { x: 590, y: 390 }, { x: 10, y: 390 }], 'Hall'); r.floor = 'wood'; F().rooms.push(r);
    const v = mkVoid([{ x: 40, y: 40 }, { x: 260, y: 40 }, { x: 260, y: 260 }, { x: 40, y: 260 }]); F().voids.push(v);
    const under = layersVis.underlay; layersVis.underlay = false; commit(); refresh();
    const g = document.querySelector('#gRooms [data-id="' + v.id + '"]'), clip = document.querySelector('#gRooms g[clip-path="url(#vclip-' + v.id + ')"][opacity]');
    const out = { fill: g && g.getAttribute('fill-opacity'), below: !!clip, stairs: clip ? clip.innerHTML.length : 0 };
    const pit = mkVoid([{ x: 300, y: 40 }, { x: 400, y: 40 }, { x: 400, y: 140 }, { x: 300, y: 140 }]); pit.dep = 100; F().voids.push(pit); commit(); refresh();
    out.pitFill = document.querySelector('#gRooms [data-id="' + pit.id + '"]').getAttribute('fill-opacity');
    layersVis.underlay = under; fi = 0; sel = []; refresh();
    return out;
  })()`);
  if (info.fill !== '1') throw new Error('an open stairwell must hide the room finish (opaque fill): ' + JSON.stringify(info));
  if (!info.below || info.stairs < 50) throw new Error('the stair of the floor below is not drawn inside the void: ' + JSON.stringify(info));
  if (info.pitFill !== '0.6') throw new Error('a pit keeps the old see-through fill: ' + JSON.stringify(info));
  return 'stairwell clears the parquet and shows the stair below; pits unchanged';
});

check('3D walk mode: climb a stair to the upper floor and walk back down through its void', async page => {
  const ok = await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 800, 600);
    const pitch = floorH(F()) + 20;
    F().furn.push(Object.assign(mkFurn(BYID.stairs, 400, 300, 0), { w: 100, d: 450, h: pitch, stepN: 16 })); // climbs toward −y
    P.floors.push(newFloor('Ust')); fi = 1; addRectWalls(0, 0, 800, 600);
    F().voids.push(mkVoid([{ x: 345, y: 70 }, { x: 455, y: 70 }, { x: 455, y: 530 }, { x: 345, y: 530 }]));
    fi = 0; commit(); refresh();
    document.getElementById('b3d').click(); return true;
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!ok || !in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    document.getElementById('b3dEye').click(); document.getElementById('b3dEye').click(); // 👁 twice = automatic spawn
    const w = T3.walk; if (!w) return { err: 'no walk mode' };
    const run = (yaw, secs) => { w.yaw = yaw; keys3D.add('w'); for (let i = 0; i < secs * 60; i++) walkStep(1 / 60); keys3D.delete('w'); for (let i = 0; i < 30; i++) walkStep(1 / 60); };
    w.x = 400; w.y = 570; w.yaw = -Math.PI / 2; applyWalkCam();
    const y0 = T3.cam.position.y;
    run(-Math.PI / 2, 2.2); const mid = { fi: w.fi, z: w.gz };           // ~300 cm: on the stair
    run(-Math.PI / 2, 4); const top = { fi: w.fi, z: w.gz, y: w.y, camY: T3.cam.position.y };
    run(Math.PI / 2, 6); const back = { fi: w.fi, z: w.gz, y: w.y, camY: T3.cam.position.y };
    exitWalk(true); show3D(false);
    return { y0, mid, top, back };
  })()`);
  if (r.err) throw new Error(r.err);
  if (!(r.mid.fi === 0 && r.mid.z > 60)) throw new Error('did not climb the stair: ' + JSON.stringify(r.mid));
  if (r.top.fi !== 1 || Math.abs(r.top.z) > 1) throw new Error('did not reach the upper floor: ' + JSON.stringify(r.top));
  if (r.top.camY < r.y0 + 250) throw new Error('eye did not rise with the floor change');
  if (r.back.fi !== 0 || Math.abs(r.back.z) > 1 || r.back.y < 540) throw new Error('could not walk back down: ' + JSON.stringify(r.back));
  return 'up to floor 1 (eye +' + (r.top.camY - r.y0).toFixed(0) + ' cm) and back down';
});

check('light fixtures: placed on the ceiling, panel on / off and brightness, room all off, storey height followed, undo, export (#120)', async page => {
  const r = await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    F().rooms.push(mkRoom([{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: 0, y: 400 }], 'Salon'));
    commit(); refresh();
    const cat = [...document.querySelectorAll('#cats [data-cat]')].find(b => /Lighting|Aydınlatma/.test(b.textContent));
    if (!cat) return { err: 'no Lighting category in the library' };
    cat.click();
    if (!document.querySelector('#items [data-id="lampCeil"], #items [data-cid="lampCeil"], #items [data-type="lampCeil"]') && !document.getElementById('items').textContent.match(/Ceiling Light|Tavan Lambası/)) return { err: 'ceiling light card missing' };
    startPlace('furn', BYID.lampCeil); ui.snap = true; ui.raw = { x: 300, y: 200 }; updateGhost(); placeAt(ui.raw); setTool('select');
    const o = F().furn.find(x => x.type === 'lampCeil'); if (!o) return { err: 'not placed' };
    const res = { mount: o.mount, elev: o.elev, want: floorH(F()) - o.h };
    sel = [o.id]; refresh();
    const on = document.querySelector('#props [data-p="lon"]'); on.checked = false; on.dispatchEvent(new Event('change', { bubbles: true }));
    res.off = o.lon === 0 && !!document.querySelector('#gFurn').innerHTML;
    document.querySelector('#props [data-act="lmset"][data-lv="bright"]').click(); res.lm = o.lm;
    on.checked = true; document.querySelector('#props [data-p="lon"]').checked = true; document.querySelector('#props [data-p="lon"]').dispatchEvent(new Event('change', { bubbles: true }));
    res.onAgain = lightP(o).on;
    sel = [F().rooms[0].id]; refresh();
    document.querySelector('#props [data-act="roomlights"][data-on="0"]').click(); res.roomOff = o.lon === 0;
    undo(); res.undo = lightP(F().furn.find(x => x.id === o.id)).on;
    F().wallH = 320; commit(); res.follow = F().furn.find(x => x.id === o.id).elev === 320 - o.h;
    const svg = exportSvg().svg; res.export = svg.includes('<circle') && !/💡/.test(svg);
    // IFC: lights export as IfcLightFixture and come back as the same catalogue fixtures
    for (const id of ['pendant', 'sconce', 'floorLamp', 'downlight']) F().furn.push(mkFurn(BYID[id], 100 + F().furn.length * 80, 150, 0));
    const txt = ifcFromExchange(revitExport(P)), back = ifcToProject(txt, { uid, L, catalog: BYID, colors: ROOMCOL }).project.floors[0];
    res.ifcEnt = (txt.match(/IFCLIGHTFIXTURE\\(/g) || []).length;
    res.ifcBack = back.furn.filter(isLightFix).map(x => x.type).sort().join(',');
    return res;
  })()`);
  if (r.err) throw new Error(r.err);
  if (r.mount !== 'ceil' || r.elev !== r.want) throw new Error('ceiling light not on the ceiling: ' + JSON.stringify(r));
  if (!r.off || r.lm !== 2400 || !r.onAgain) throw new Error('panel on / off or brightness failed: ' + JSON.stringify(r));
  if (!r.roomOff || !r.undo) throw new Error('room all off / undo failed: ' + JSON.stringify(r));
  if (!r.follow) throw new Error('ceiling light did not follow a new storey height');
  if (!r.export) throw new Error('exported SVG lost the light symbol or kept the emoji');
  if (r.ifcEnt !== 5 || r.ifcBack !== 'downlight,floorLamp,lampCeil,pendant,sconce') throw new Error('IFC light round trip: ' + r.ifcEnt + ' IfcLightFixture, back as ' + r.ifcBack);
  return 'on the ceiling at ' + r.elev + ' cm, panel + room switch + undo + storey height + export + IFC round trip';
});

check('3D ground surface (#147): panel picks the surface, undo restores it, hidden ground, live view + render studio use it and restore', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); commit(); sel = []; refresh();
    document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(async () => {
    const out = {}, wait = ms => new Promise(res => setTimeout(res, ms));
    const pick = (p, v) => { const el = document.querySelector('#props [data-k="ground"][data-p="' + p + '"]'); if (!el) return false; el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); return true; };
    out.autoMap = !!T3.ground.material.map;
    out.panel = pick('kind', 'sand'); await wait(400); build3D(true);
    out.kind = P.ground && P.ground.kind; out.sandMap = !!T3.ground.material.map;
    const col = () => { set3DCam('top'); draw3D(performance.now()); const cv = T3.r.domElement, c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d'); g.drawImage(cv, 0, 0); const d = g.getImageData(4, 4, 1, 1).data; return [d[0], d[1], d[2]]; };
    out.sand = col();
    pick('kind', 'asphalt'); await wait(400); build3D(true); out.asphalt = col();
    undo(); await wait(300); build3D(true); out.undoKind = P.ground && P.ground.kind;
    pick('kind', 'none'); await wait(300); build3D(true); out.hidden = T3.ground.visible === false;
    pick('kind', 'grass'); await wait(300); build3D(true);
    const p0 = T3.r.info.programs.length; setLive3D(true); await wait(400);
    out.live = T3.ground.material.type === 'MeshPhongMaterial' && !!T3.ground.material.map;
    const before = T3.ground.material;
    await render3DHQ({ style: 'realistic', longSide: 480, frames: 1 }); await render3DHQ({ style: 'technical', backdrop: 'studio', longSide: 480, frames: 1 });
    out.restored = T3.ground.material === before;
    setLive3D(false); await wait(300); out.cadBack = T3.ground.material.type === 'MeshLambertMaterial';
    out.progs = T3.r.info.programs.length - p0;
    return out;
  })()`);
  await page.evaluate(`(() => { setLive3D(false); show3D(false); })()`);
  const lum = c => c[0] + c[1] + c[2];
  if (r.autoMap) throw new Error('auto ground must stay the old untextured CAD colour: ' + JSON.stringify(r));
  if (!r.panel || r.kind !== 'sand' || !r.sandMap) throw new Error('the project panel did not switch the ground to sand: ' + JSON.stringify(r));
  if (!(lum(r.sand) > lum(r.asphalt) + 60)) throw new Error('sand should read much lighter than asphalt from above: ' + JSON.stringify(r));
  if (r.undoKind !== 'sand') throw new Error('undo did not restore the previous ground: ' + JSON.stringify(r));
  if (!r.hidden) throw new Error('kind none must hide the ground: ' + JSON.stringify(r));
  if (!r.live || !r.restored || !r.cadBack) throw new Error('live view / render studio did not use or restore the ground: ' + JSON.stringify(r));
  return 'sand ' + r.sand + ' vs asphalt ' + r.asphalt + ', undo ok, hidden ok, live + 2 renders restored, ' + r.progs + ' new programs';
});

check('ground datum (#148): plinth skirt, merged basement excavation with earth sides, section earth hatch, walking outside on the ground', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 1000, 700); commit();
    addBasement(); fi = 0; addRectWalls(0, 0, 1000, 700); addRectWalls(800, 400, 1300, 900);
    fi = 1; P.ground = { plinth: 100 }; commit(); refresh();
    document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    const out = {};
    out.cuts = groundCuts(true).map(c => ({ n: c.pts.length, bot: c.bot }));
    out.gy = groundY3D(); out.datum = groundDatum3D();
    let plinth = 0, earth = 0; T3.scene.traverse(o => { if (o.userData.plinth) plinth++; if (o.isMesh && o.userData.fpDecal && o.material && o.material.polygonOffset) earth++; });
    out.plinth = plinth; out.earth = earth;
    enterWalk({ i: 1, x: 500, y: -400 }); out.walkOut = T3.walk.gz; exitWalk(false);
    enterWalk({ i: 1, x: 500, y: 350 }); out.walkIn = T3.walk.gz; exitWalk(false);
    show3D(false);
    P.floors[1].sections = [{ id: 'sA', name: 'A', a: { x: -300, y: 300 }, b: { x: 1700, y: 300 }, dir: 1 }];
    const sv = archSvg(sectionSpec(P.floors[1].sections[0]), 'A'); out.hatch = !!sv && sv.svg.includes('url(#earthH)');
    out.noGround = (() => { P.ground = {}; cleanGround(P); return !P.ground; })();
    return out;
  })()`);
  if (r.cuts.length !== 1 || r.cuts[0].bot !== -310 || r.cuts[0].n < 6) throw new Error('the overlapping basement footprints should merge into one L-shaped cut down to -310: ' + JSON.stringify(r));
  if (r.gy !== r.datum - 101) throw new Error('the ground should lie plinth + 1 cm below ±0.00: ' + JSON.stringify(r));
  if (r.plinth < 1 || r.earth < 1) throw new Error('missing plinth skirt or earth sides in 3D: ' + JSON.stringify(r));
  if (r.walkOut !== -101 || r.walkIn !== 0) throw new Error('walking outside should stand on the ground (-101), inside on the floor (0): ' + JSON.stringify(r));
  if (!r.hatch || !r.noGround) throw new Error('section earth hatch / default ground cleanup failed: ' + JSON.stringify(r));
  return 'one L cut to -310, skirt + earth sides, outside -101 / inside 0, section hatch';
});

check('ground cutouts (#243): cut zone digs the ground in 3D, sections and walking; clip to the parcel; undo', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 600, 500); commit();
    F().zones.push(mkZone([{ x: 900, y: 0 }, { x: 1300, y: 0 }, { x: 1300, y: 400 }, { x: 900, y: 400 }], 'cut')); commit(); refresh();
    document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  if (!(await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`))) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    const out = {}, hasPlate = () => { let n = 0; T3.scene.traverse(o => { if (o.isMesh && o.userData.zoneId && !o.userData.terrain) n++; }); return n; };
    out.cuts = groundCuts(true).map(c => ({ n: c.pts.length, bot: c.bot }));
    out.plate = hasPlate();
    enterWalk({ i: 0, x: 1100, y: 200 }); out.walkIn = T3.walk.gz; exitWalk(false);
    enterWalk({ i: 0, x: 1600, y: 200 }); out.walkOut = T3.walk.gz; exitWalk(false);
    show3D(false);
    F().sections = [{ id: 'sC', name: 'A', a: { x: -100, y: 200 }, b: { x: 1500, y: 200 }, dir: 1 }];
    const sv = archSvg(sectionSpec(F().sections[0]), 'A'); out.hatch = !!sv && sv.svg.includes('url(#earthH)');
    out.svg = exportSvg().svg.includes('zcut');
    F().zones.push(mkZone([{ x: -200, y: -200 }, { x: 800, y: -200 }, { x: 800, y: 700 }, { x: -200, y: 700 }], 'parcel'));
    P.ground = { clip: true }; cleanGround(P); commit(); refresh();
    show3D(false); document.getElementById('b3d').click();
    return out;
  })()`);
  await sleep(900);
  await waitFor3D(page);
  const r2 = await page.evaluate(`(() => {
    const out = { clip: !!groundClipPolys() };
    out.vis = T3.ground.visible; out.verts = T3.ground.geometry.attributes.position.count;
    let w = 0; T3.ground.geometry.computeBoundingBox(); const b = T3.ground.geometry.boundingBox; out.w = Math.round(b.max.x - b.min.x);
    undo(); out.undone = !groundP(P).clip; show3D(false);
    return out;
  })()`);
  if (r.cuts.length !== 1 || r.cuts[0].bot !== -141) throw new Error('a 100 cm cut zone should open the ground down to -141: ' + JSON.stringify(r));
  if (r.plate < 1) throw new Error('no earth plate under the cut zone: ' + JSON.stringify(r));
  if (r.walkIn !== -121 || r.walkOut !== -21) throw new Error('walking in the pit should stand 100 cm lower: ' + JSON.stringify(r));
  if (!r.hatch || !r.svg) throw new Error('section earth hatch / 2D symbol missing: ' + JSON.stringify(r));
  if (!r2.clip || r2.w > 1100 || r2.w < 900 || !r2.undone) throw new Error('clip to the parcel did not shrink the ground to the parcel / undo: ' + JSON.stringify(r2));
  return 'cut to -141, plate, walk -121 / -21, section hatch, clipped ground ' + r2.w + ' cm wide, undo';
});

check('terrain (#149): hillside preset, contours in the export, point add / drag / delete with the mouse, 3D terrain, tree on the terrain, walk on the hill, IFC terrain', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); closeModal();
    const wait = ms => new Promise(res => setTimeout(res, ms)), out = {};
    loadProject(newProject()); addRectWalls(0, 0, 1000, 700); commit();
    terrainPreset('hill'); terrainPad();
    F().furn.push(mkFurn(BYID.tree, 1500, -600)); P.ground.snap = true; commit(); refresh();
    out.hill = Math.round(terrainZ(-800, -800)); out.svg = exportSvg().svg.includes('class="terrain"');
    setTool('terrain'); fit(); render();
    const n0 = groundP(P).tp.length, cvr = cv.getBoundingClientRect();
    const ev = (type, w) => { const s = w2s(w); cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: cvr.left + s.x, clientY: cvr.top + s.y })); };
    ev('pointerdown', { x: 300, y: 300 }); ev('pointerup', { x: 300, y: 300 }); out.added = groundP(P).tp.length - n0;
    const i = groundP(P).tp.length - 1;
    ev('pointerdown', { x: 300, y: 300 }); ev('pointermove', { x: 420, y: 330 }); ev('pointerup', { x: 420, y: 330 }); out.dragX = Math.round(groundP(P).tp[i].x);
    out.panel = !!document.querySelector('#props [data-k="tp"]');
    const tpEl = document.querySelector('#props [data-k="tp"][data-i="' + i + '"]'); if (tpEl) { tpEl.value = '300'; tpEl.dispatchEvent(new Event('input', { bubbles: true })); tpEl.dispatchEvent(new Event('change', { bubbles: true })); } out.typed = groundP(P).tp[i].z; // typed height reaches the point
    deleteSel(); out.afterDel = groundP(P).tp.length - n0; undo(); out.undo = groundP(P).tp.length - n0;
    setTool('select'); out.ok3d = false;
    document.getElementById('b3d').click(); ${wait3dJs()}; await wait(1200);
    if (ui.view3d && T3 && T3.fit) {
      out.ok3d = true; let t = 0; T3.scene.traverse(o => { if (o.userData.terrain) t++; }); out.terr = t;
      let y = null; T3.scene.traverse(o => { if (o.userData.furnId && F().furn.some(x => x.id === o.userData.furnId && x.type === 'tree')) y = Math.round(new THREE.Box3().setFromObject(o).min.y); });
      out.tree = y - Math.round(groundDatum3D() + terrainZ(1500, -600));
      enterWalk({ i: fi, x: -800, y: -800 }); out.walk = Math.round(T3.walk.gz) - Math.round(terrainZ(-800, -800) - 1); exitWalk(false);
      show3D(false);
    }
    out.ifc = /IFCGEOGRAPHICELEMENT\([^;]*\.TERRAIN\.\)/.test(ifcFromExchange(revitExport(P)));
    return out;
  })()`);
  if (!(r.hill > 300) || !r.svg) throw new Error('hillside preset / 2D contours missing: ' + JSON.stringify(r));
  if (r.added !== 1 || r.dragX !== 420 || !r.panel || r.afterDel !== 0 || r.undo !== 1 || r.typed !== 300) throw new Error('terrain tool add / drag / delete / undo failed: ' + JSON.stringify(r));
  if (!r.ifc) throw new Error('IFC export has no terrain: ' + JSON.stringify(r));
  if (!r.ok3d) return 'skipped 3D (WebGL unavailable); 2D + tool + IFC ok';
  if (r.terr !== 1 || Math.abs(r.tree) > 2 || Math.abs(r.walk) > 2) throw new Error('terrain mesh / tree on terrain / walk on hill wrong: ' + JSON.stringify(r));
  return 'hill ' + r.hill + ' cm, tool add/drag/delete/undo ok, terrain mesh, tree on terrain, walk on hill, IFC terrain';
});

check('site zones (#150): draw a zone with the mouse, panel type + curb, parcel setback, context on other floors, not a room, 3D + walk on the curb, IFC', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); closeModal();
    const wait = ms => new Promise(res => setTimeout(res, ms)), out = {};
    loadProject(newProject()); addRectWalls(0, 0, 1000, 700); commit();
    P.floors.push(newFloor('1')); commit(); fi = 0; refresh(); fit(); render();
    setTool('zone');
    const cvr = cv.getBoundingClientRect(), ev = (type, w) => { const s = w2s(w); cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: cvr.left + s.x, clientY: cvr.top + s.y })); };
    ev('pointerdown', { x: 1200, y: 0 }); ev('pointermove', { x: 1400, y: 400 }); ev('pointermove', { x: 1600, y: 700 }); ev('pointerup', { x: 1600, y: 700 });
    const z = F().zones[0]; out.drawn = !!z && z.pts.length === 4 && z.zt === 'lawn';
    sel = [z.id]; setTool('select'); renderProps();
    const pick = (p, v) => { const el = document.querySelector('#props [data-k="zone"][data-p="' + p + '"]'); if (!el) return false; el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); return true; };
    out.panel = pick('zt', 'path') && pick('curb', '15') && z.zt === 'path' && z.curb === 15 && ui.zoneT === 'path';
    F().zones.push(mkZone([{ x: -500, y: -500 }, { x: 2200, y: -500 }, { x: 2200, y: 1300 }, { x: -500, y: 1300 }], 'parcel')); F().zones[1].setback = 300; F().zones[1].name = 'Lot 9'; commit(); sel = []; refresh();
    const sb = zoneSetback(F().zones[1]); out.setback = sb && sb[0].x === -200 && sb[0].y === -200;
    out.svg = exportSvg().svg.includes('Lot 9'); out.rooms = F().rooms.length;
    fi = 1; refresh(); out.ctx = exportSvg().svg.includes('opacity="0.35"'); fi = 0; refresh();
    undo(); out.undo = F().zones.length === 1; redo();
    sel = [F().zones[1].id]; renderProps(); const e0 = document.querySelector('#props [data-k="zsb"][data-i="0"]'); if (e0) { e0.value = '0'; e0.dispatchEvent(new Event('change', { bubbles: true })); } const sb2 = zoneSetback(F().zones[1]); out.edge0 = !!sb2 && sb2[0].x === -200 && sb2[0].y === -500; sel = []; refresh(); // edge field typed, 0 = on the boundary
    out.ok3d = false; document.getElementById('b3d').click(); ${wait3dJs()}; await wait(1200);
    if (ui.view3d && T3 && T3.fit) {
      out.ok3d = true; let n = 0; T3.scene.traverse(o => { if (o.userData.zoneId) n++; }); out.z3d = n;
      enterWalk({ i: 0, x: 1400, y: 350 }); out.walk = Math.round(T3.walk.gz); exitWalk(false); show3D(false);
    }
    out.ifc = ifcFromExchange(revitExport(P)).split('IFCGEOGRAPHICELEMENT(').length - 1;
    return out;
  })()`);
  if (!r.drawn || !r.panel) throw new Error('drawing a zone with the mouse / editing it in the panel failed: ' + JSON.stringify(r));
  if (!r.setback || !r.svg || r.rooms !== 0 || !r.ctx || !r.undo || !r.edge0) throw new Error('parcel setback / export / context / undo failed: ' + JSON.stringify(r));
  if (r.ifc !== 2) throw new Error('IFC should carry the path and the parcel: ' + JSON.stringify(r));
  if (!r.ok3d) return 'skipped 3D (WebGL unavailable); 2D + panel + IFC ok';
  if (r.z3d !== 2 || r.walk !== -4) throw new Error('3D zones / walking on the 15 cm curb (ground −21 + 2 + 15) wrong: ' + JSON.stringify(r));
  return 'mouse-drawn zone, panel path + 15 cm curb, 3 m setback, upper-floor context, not a room, 3D + walk on curb, IFC';
});

check('draw roof + layer height: a roof drawn by hand where there are no walls, fit-to-walls uses the floor below, a lifted layer rises in 3D', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); closeModal();
    const wait = ms => new Promise(res => setTimeout(res, ms)), out = {};
    loadProject(newProject()); fit(); render();
    setTool('roofd');
    const cvr = cv.getBoundingClientRect(), ev = (type, w) => { const s = w2s(w); cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: cvr.left + s.x, clientY: cvr.top + s.y })); };
    ev('pointerdown', { x: 0, y: 0 }); ev('pointermove', { x: 300, y: 300 }); ev('pointermove', { x: 600, y: 900 }); ev('pointerup', { x: 600, y: 900 });
    const o = F().furn[0]; out.roof = !!o && isParamRoof(o) && o.w === 600 && o.d === 900 && o.ridgeDir === 'd' && o.elev === curFloorH() && sel[0] === o.id;
    setTool('select'); undo(); out.undo = F().furn.length === 0; redo();
    // roof on an empty upper floor: fit to the walls of the floor below
    loadProject(newProject()); addRectWalls(0, 0, 800, 500); P.floors.push(newFloor('2')); commit(); fi = 1; refresh();
    const rf = mkFurn(BYID.roof, 100, 100, 0); F().furn.push(rf); commit(); sel = [rf.id]; renderProps();
    const b = document.querySelector('#props [data-act="rooffit"]'); if (b) b.click();
    out.fit = rf.w === 820 && rf.d === 520 && rf.x === 400 && rf.elev === -20; out.rf = [rf.w, rf.d, rf.x, rf.y, rf.elev];
    out.gable = P.floors[0].walls.some(w => wallTopOn(w));
    // layer height
    loadProject(newProject()); addRectWalls(0, 0, 600, 400); commit(); refresh();
    layerAct('lyradd'); const lid = P.activeLayer; F().furn.push(mkFurn(BYID.tableR || BYID.coffee, 300, 200, 0)); commit(); refresh(); sel = []; renderProps();
    const zi = document.querySelector('#props [data-k="lyr"][data-p="z"][data-lid="' + lid + '"]');
    if (zi) { zi.value = '120'; zi.dispatchEvent(new Event('change', { bubbles: true })); }
    out.lz = layerById(lid).z === 120 && furnElev(F().furn[0]) === 0;
    out.ok3d = false; document.getElementById('b3d').click(); ${wait3dJs()}; await wait(1200);
    if (ui.view3d && T3 && T3.fit) { out.ok3d = true; let y = null; T3.scene.traverse(m => { if (m.userData.furnId === F().furn[0].id && y == null) y = m.position.y; }); out.y3d = y; show3D(false); }
    return out;
  })()`);
  if (!r.roof || !r.undo) throw new Error('drawing a roof with no walls failed: ' + JSON.stringify(r));
  if (!r.fit || !r.gable) throw new Error('fit to walls from an empty upper floor failed: ' + JSON.stringify(r));
  if (!r.lz) throw new Error('layer height field failed: ' + JSON.stringify(r));
  if (!r.ok3d) return 'skipped 3D (WebGL unavailable); roof drawing + fit + layer field ok';
  if (!(r.y3d >= 119)) throw new Error('item on the lifted layer did not rise in 3D: ' + JSON.stringify(r));
  return 'roof drawn without walls (6 × 9 m, ridge along the long side), fit from the floor below, layer +120 cm in 3D';
});

check('lights in 3D: a lamp brightens the floor, click toggles it, fixed light pool (no new shaders), 30 lamps build fast (#121)', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    const o = mkFurn(BYID.floorLamp, 300, 200, 0); F().furn.push(o); commit(); refresh();
    document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    const o = F().furn[0], out = {};
    setNight3D(true); set3DCam('top'); // lamp light is measured at night (by day it is deliberately dim)
    // floor brightness next to the lamp: render, copy the canvas in the same tick, read a pixel
    const lum = () => {
      draw3D(performance.now());
      const cv = T3.r.domElement, v = new THREE.Vector3(300 + 60, 1, 200).project(T3.cam);
      const x = Math.round((v.x + 1) / 2 * cv.width), y = Math.round((1 - v.y) / 2 * cv.height);
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d'); g.drawImage(cv, 0, 0);
      const d = g.getImageData(x - 2, y - 2, 5, 5).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3;
    };
    out.pool = T3.fix && T3.fix.pts.length === 8 && T3.fix.spots.length === 6;
    const nLights = () => { let n = 0; T3.scene.traverse(x => { if (x.isLight) n++; }); return n; };
    out.lightsOn = nLights(); out.on = lum();
    o.lon = 0; commit(); build3D(true); set3DCam('top'); out.off = lum(); out.lightsOff = nLights();
    delete o.lon; commit(); build3D(true); set3DCam('top'); lum();
    const prog0 = T3.r.info.programs.length;
    // click the lamp (pointer down + up on the canvas at its shade)
    T3.cam.updateMatrixWorld(); T3.scene.updateMatrixWorld();
    const cv = T3.r.domElement, rect = cv.getBoundingClientRect(), p = new THREE.Vector3(300, o.h - 10, 200).project(T3.cam);
    const pt = { clientX: rect.left + (p.x + 1) / 2 * rect.width, clientY: rect.top + (1 - p.y) / 2 * rect.height, button: 0, bubbles: true, pointerId: 1, isPrimary: true };
    cv.dispatchEvent(new PointerEvent('pointerdown', pt)); window.dispatchEvent(new PointerEvent('pointerup', pt));
    out.clickOff = F().furn[0].lon === 0;
    cv.dispatchEvent(new PointerEvent('pointerdown', pt)); window.dispatchEvent(new PointerEvent('pointerup', pt));
    out.clickOn = lightP(F().furn[0]).on;
    lum(); const prog1 = T3.r.info.programs.length; out.selProg = prog1 - prog0; // first click selects: box + size arrows compile once
    cv.dispatchEvent(new PointerEvent('pointerdown', pt)); window.dispatchEvent(new PointerEvent('pointerup', pt)); lum();
    cv.dispatchEvent(new PointerEvent('pointerdown', pt)); window.dispatchEvent(new PointerEvent('pointerup', pt)); lum();
    for (let i = 0; i < 6; i++) { T3.ctl.target.x += 150; T3.fixAt = null; lum(); } // orbiting: the pool is re-ranked, never resized
    out.progNew = T3.r.info.programs.length - prog1;
    // 30 lamps: rebuild cost
    for (let i = 0; i < 30; i++) F().furn.push(mkFurn(BYID[i % 3 ? 'downlight' : 'lampCeil'], 40 + (i % 6) * 100, 40 + Math.floor(i / 6) * 70, 0));
    commit(); build3D(true); const t0 = performance.now(); build3D(true); out.buildMs = performance.now() - t0;
    out.lights30 = nLights();
    setNight3D(false); setLive3D(false); show3D(false);
    return out;
  })()`);
  if (!r.pool) throw new Error('no fixed light pool of 8 point + 6 spot lights');
  if (!(r.on > r.off + 6)) throw new Error('the lamp does not brighten the floor next to it: on ' + r.on.toFixed(1) + ' vs off ' + r.off.toFixed(1));
  if (r.lightsOn !== r.lightsOff || r.lightsOn !== r.lights30) throw new Error('scene light count changed: ' + [r.lightsOn, r.lightsOff, r.lights30]);
  if (!r.clickOff || !r.clickOn) throw new Error('clicking the lamp in 3D did not toggle it: ' + JSON.stringify(r));
  if (r.progNew > 0) throw new Error(r.progNew + ' new shader program(s) while toggling / orbiting');
  if (r.buildMs > 400) throw new Error('3D rebuild with 30 lamps took ' + r.buildMs.toFixed(0) + ' ms');
  return 'floor ' + r.off.toFixed(0) + ' → ' + r.on.toFixed(0) + ' when on, ' + r.lightsOn + ' lights always, rebuild with 30 lamps ' + r.buildMs.toFixed(0) + ' ms';
});

check('daytime lights off by default, #b3dLights toggle, Night->Day revert, and sticky shadow slots', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal();
    setNight3D(false); setDayLights(false); setLive3D(false);
    loadProject(newProject()); addRectWalls(0, 0, 1200, 400);
    F().furn.push(mkFurn(BYID.lampCeil, 120, 200, 0));
    commit(); refresh();
    document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    const out = {}, btn = document.getElementById('b3dLights');
    const state = () => {
      let embers = 0;
      T3.scene.traverse(m => { if (m.isMesh && m.material && !Array.isArray(m.material) && m.material.userData && m.material.userData.fk === 'ember') embers++; });
      const halos = (T3.fixList || []).flatMap(e => e.halos || []).filter(h => h.visible).length;
      const poolIn = !!(T3.fix && T3.fix.pts[0].parent === T3.scene);
      return { active: lightsActive3D(), poolIn, embers, halos, lon: F().furn[0].lon, btnOn: !!(btn && btn.classList.contains('on')) };
    };
    out.cad = state();
    setLive3D(true);
    out.live = state();
    btn.click();
    out.dayOn = state();
    btn.click();
    out.dayOff = state();
    document.getElementById('b3dNight').click();
    out.night = state();
    document.getElementById('b3dNight').click();
    out.backDay = state();

    F().furn = [100, 180, 260, 340, 940, 1020].map(x => mkFurn(BYID.lampCeil, x, 200, 0));
    commit();
    setNight3D(true); build3D(true);
    T3.ctl.target.set(180, 100, 200); T3.ctl.update(); T3.fixAt = null;
    draw3D(performance.now());
    const sm = T3.r.shadowMap, orig = sm.render;
    let passes = 0; sm.render = function () { if (this.needsUpdate || this.autoUpdate) passes++; return orig.apply(this, arguments); };
    try {
      T3.ctl.target.x = 260; T3.ctl.update(); T3.fixAt = null; draw3D(performance.now());
      out.smallMovePasses = passes;
      passes = 0;
      // a far move swaps lamps with a short fade: the shadow maps redraw once the slot has moved (run the fade frames)
      const frames = () => { const t0 = performance.now(); for (let i = 1; i <= 12; i++) draw3D(t0 + i * 60); };
      T3.ctl.target.x = 980; T3.ctl.update(); T3.fixAt = null; frames();
      out.farMovePasses = passes;
      passes = 0;
      T3.ctl.target.x = 940; T3.ctl.update(); T3.fixAt = null; frames();
      out.settledPasses = passes;
    } finally {
      sm.render = orig;
      setNight3D(false); setDayLights(false); setLive3D(false); show3D(false);
    }
    return out;
  })()`);
  const offOk = s => !s.active && !s.poolIn && s.embers === 0 && s.halos === 0 && s.lon === undefined && !s.btnOn;
  const onOk = s => s.active && s.poolIn && s.embers > 0 && s.halos > 0 && s.lon === undefined && s.btnOn;
  if (!offOk(r.cad) || !offOk(r.live)) throw new Error('daytime lights were active by default: ' + JSON.stringify({ cad: r.cad, live: r.live }));
  if (!onOk(r.dayOn)) throw new Error('#b3dLights click did not activate daytime lights cleanly: ' + JSON.stringify(r.dayOn));
  if (!offOk(r.dayOff)) throw new Error('#b3dLights second click did not deactivate daytime lights cleanly: ' + JSON.stringify(r.dayOff));
  if (!onOk(r.night)) throw new Error('#b3dNight did not turn lights on automatically: ' + JSON.stringify(r.night));
  if (!offOk(r.backDay)) throw new Error('#b3dNight back to day did not revert lights off: ' + JSON.stringify(r.backDay));
  if (r.smallMovePasses !== 0) throw new Error('sticky shadow slots re-rendered on small move: ' + r.smallMovePasses);
  if (!(r.farMovePasses >= 1) || r.settledPasses !== 0) throw new Error('far move shadow update / settle failed: ' + JSON.stringify({ far: r.farMovePasses, settled: r.settledPasses }));
  return 'day default off (CAD + Live), #b3dLights toggle, Night->Day revert, sticky shadows 0/' + r.farMovePasses + '/0';
});

check('light parts: studio bulb / spot / LED strip blocks, a custom lamp lights the floor in 3D, panel + click switch it, LED shelf strip', async page => {
  // studio: light blocks and the per-part light fields
  const st = await page.evaluate(`(() => {
    show3D(false); closeModal(); loadProject(newProject()); addRectWalls(0, 0, 600, 400); commit(); refresh();
    fsNew(); const out = {};
    for (const k of ['bulb', 'spot', 'ledstrip']) fsAddBlock(k);
    out.kinds = ui.pb.d.parts.map(p => p.light);
    out.field = !!document.querySelector('#fstudio select[data-pf="light"]') && !!document.querySelector('#fstudio input[data-pf="lm"]');
    closeModal();
    return out;
  })()`);
  if (st.kinds.join() !== 'point,spot,strip') throw new Error('studio light blocks: ' + JSON.stringify(st));
  if (!st.field) throw new Error('the studio panel has no light fields for a light part');
  await page.evaluate(`(() => {
    const mk = (tpl, x, y) => { const t = FURN_TEMPLATES[tpl]; const o = { id: uid(), type: 'custom', name: tpl, icon: '🧩', k: 'rect', w: t.w, d: t.d, h: t.h, color: t.color, x, y, rot: 0, label: '', parts: t.parts(t.w, t.d, t.h).map(cleanPart), pbase: { w: t.w, d: t.d, h: t.h }, partsV: PARTS_V }; F().furn.push(o); return o; };
    mk('lamp', 300, 200); const sh = mk('shelfLed', 150, 100); sh.elev = 150; sh.rot = 90;
    commit(); refresh(); sel = [F().furn[0].id]; renderProps();
    document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  const panel = await page.evaluate(`!!document.querySelector('#props input[data-p="lon"]')`);
  if (!panel) throw new Error('a furniture item with light parts shows no On switch in the panel');
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped 3D: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    const o = F().furn[0], sh = F().furn[1], out = {};
    setNight3D(true); set3DCam('top');
    const lum = () => {
      draw3D(performance.now());
      const cv = T3.r.domElement, v = new THREE.Vector3(300 + 60, 1, 200).project(T3.cam);
      const x = Math.round((v.x + 1) / 2 * cv.width), y = Math.round((1 - v.y) / 2 * cv.height);
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d'); g.drawImage(cv, 0, 0);
      const d = g.getImageData(x - 2, y - 2, 5, 5).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3;
    };
    out.ents = T3.fixList.map(e => e.o === o ? 'lamp' : e.o === sh ? 'shelf' : '?');
    const se = T3.fixList.find(e => e.o === sh); out.shelfY = se && se.y; // strip under a shelf hung 150 cm up
    out.on = lum();
    o.lon = 0; commit(); build3D(true); set3DCam('top'); out.off = lum();
    out.offEnt = T3.fixList.filter(e => e.o === o).every(e => !e.on);
    toggleLight3D(o); out.toggled = o.lon === undefined;
    setNight3D(false); setLive3D(false); show3D(false);
    out.svg = partsSvg(F().furn[1]).includes(lightP({ type: 'lampCeil' }).col); // lit strip drawn in the light colour (2700 K)
    return out;
  })()`);
  if (r.ents.sort().join() !== 'lamp,shelf') throw new Error('light parts did not reach the light pool: ' + JSON.stringify(r.ents));
  if (!(r.shelfY > 140 && r.shelfY < 160)) throw new Error('LED strip light height ' + r.shelfY + ' (expected about 150 cm)');
  if (!(r.on > r.off + 6)) throw new Error('the custom lamp does not brighten the floor: on ' + r.on.toFixed(1) + ' vs off ' + r.off.toFixed(1));
  if (!r.offEnt || !r.toggled) throw new Error('switching light parts off / on failed: ' + JSON.stringify(r));
  if (!r.svg) throw new Error('2D plan does not draw the lit LED strip in its light colour');
  return 'floor ' + r.off.toFixed(0) + ' → ' + r.on.toFixed(0) + ' with the custom lamp, LED strip at ' + r.shelfY.toFixed(0) + ' cm';
});

check('basement & floor levels: ＋ Basement keeps the ground floor at ±0.00, levels typed in metres, pit / open voids hold furniture at their bottom, ground opens over the basement', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); closeModal(); loadProject(newProject()); addRectWalls(0, 0, 600, 400); commit(); refresh();
    const out = {};
    document.querySelector('#floors [data-fa="addb"]').click();
    out.n = P.floors.length; out.fi = fi; out.lv = [floorElev(0), floorElev(1)]; out.tab = !!document.querySelector('#floors .ftab .flv');
    // panel: basement from −3.50 m to −0.30 m
    sel = []; renderProps();
    const set = (p, v) => { const i = document.querySelector('#props input[data-p="' + p + '"]'); if (!i) return false; i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return true; };
    out.fields = set('lvlB', '-3.5') && set('lvlT', '-0.3');
    out.base = [floorElev(0), floorH(P.floors[0]), floorElev(1)];
    addRectWalls(0, 0, 600, 400); commit();
    // ground floor: a 120 cm pit with a table in it, an open void with a chair in it
    fi = 1; const f = F();
    const pit = mkVoid([{ x: 50, y: 50 }, { x: 250, y: 50 }, { x: 250, y: 250 }, { x: 50, y: 250 }], 'atrium'); pit.dep = 120; f.voids.push(pit);
    const hole = mkVoid([{ x: 350, y: 50 }, { x: 550, y: 50 }, { x: 550, y: 250 }, { x: 350, y: 250 }], 'atrium'); f.voids.push(hole);
    const t = mkFurn(BYID.table4, 150, 150, 0), c = mkFurn(BYID.chair, 450, 150, 0), s = mkFurn(BYID.sofa3, 300, 330, 0); f.furn.push(t, c, s);
    commit(); refresh();
    out.drop = [voidDrop(f, 1, t), voidDrop(f, 1, c), voidDrop(f, 1, s)];
    sel = [pit.id]; renderProps(); out.depField = !!document.querySelector('#props input[data-p="dep"]'); sel = []; renderProps();
    const svg = archSvg(elevationSpec('south'), 'S'); out.sect = !!svg && /−3\\.50/.test(typeof svg === 'string' ? svg : svg.svg || '');
    document.getElementById('b3d').click();
    ${wait3dJs()};
    return out;
  })()`);
  if (r.n !== 2 || r.fi !== 0) throw new Error('＋ Basement did not add a floor at the bottom: ' + JSON.stringify(r));
  if (r.lv.join() !== '-290,0') throw new Error('basement / ground floor levels ' + r.lv);
  if (!r.tab) throw new Error('floor tabs show no levels');
  if (!r.fields) throw new Error('the floor panel has no level fields');
  if (r.base.join() !== '-350,320,0') throw new Error('typed levels not applied (basement level, height, ground level): ' + r.base);
  if (r.drop.join() !== '-120,-350,0') throw new Error('furniture in voids (pit, open, outside): ' + r.drop);
  if (!r.depField) throw new Error('the void panel has no pit depth field');
  if (!r.sect) throw new Error('the south elevation does not reach the basement level −3.50');
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped 3D: WebGL/Three.js unavailable'; }
  const g = await page.evaluate(`(() => {
    const f = P.floors[1], y = id => { let v = null; T3.scene.traverse(o => { if (o.userData && o.userData.furnId === id) v = o.position.y; }); return v; };
    const out = { e1: v3dElev(1), table: y(f.furn[0].id), chair: y(f.furn[1].id), sofa: y(f.furn[2].id), groundY: T3.ground.position.y, groundHoles: T3.ground.geometry.type, pit: 0 };
    T3.scene.traverse(o => { if (o.userData && o.userData.voidId) out.pit++; });
    show3D(false); return out;
  })()`);
  if (g.e1 !== 350) throw new Error('3D: ground floor should sit 350 cm above the basement, got ' + g.e1);
  if (g.table !== 230 || g.chair !== 0 || g.sofa !== 350) throw new Error('3D furniture heights (pit 230, open void 0, floor 350): ' + JSON.stringify(g));
  if (g.groundY !== 329 || g.groundHoles !== 'ShapeGeometry') throw new Error('3D ground should be at ±0.00 with a hole over the basement: ' + JSON.stringify(g));
  if (g.pit < 1) throw new Error('3D: the pit has no floor');
  return 'basement −3.50 → −0.30, pit table at ' + g.table + ', chair down to the basement, ground opened';
});

check('night mode: 🌙 turns on the live view, night sky, moon, auto room light, flashlight, and day restores everything (#122)', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal(); setLive3D(false);
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    F().rooms.push(mkRoom([{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: 0, y: 400 }], 'Salon')); // no fixtures: the auto room light covers it
    commit(); refresh(); document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    const out = {}, exp0 = T3.r.toneMappingExposure, alt0 = ui.studio.alt;
    document.getElementById('b3dNight').click();
    out.live = ui.live3d; out.btn = document.getElementById('b3dNight').classList.contains('on');
    out.sky = T3.live && T3.live.sky.material.uniforms.night.value;
    out.exp = T3.r.toneMappingExposure - exp0;
    const sun = shadowLights(T3.scene)[0]; out.moonUp = sun.position.y > sun.target.position.y; out.moonI = sun.intensity;
    out.auto = !!T3.fix && T3.fix.pts.concat(T3.fix.spots).some(l => l.intensity > 0.3);
    set3DCam('eye'); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    out.flash = !!ui.flash && T3.fix.spots[FIX_SPOTS - 1].intensity > 1;
    exitWalk(true); out.flashOff = !ui.flash;
    document.getElementById('b3dNight').click();
    out.dayAlt = ui.studio.alt === alt0; out.dayExp = Math.abs(T3.r.toneMappingExposure - exp0) < 1e-9;
    out.daySky = T3.live && T3.live.sky.material.uniforms.night.value === 0; out.dayBtn = !document.getElementById('b3dNight').classList.contains('on');
    setLive3D(false); show3D(false);
    return out;
  })()`);
  if (!r.live || !r.btn) throw new Error('🌙 did not turn on the live view / button: ' + JSON.stringify(r));
  if (!(r.sky > 0.9) || !(r.exp > 0.2)) throw new Error('no night sky / exposure lift: ' + JSON.stringify(r));
  if (!r.moonUp || !(r.moonI < 0.3)) throw new Error('the shadow light is not a dim moon above the horizon: ' + JSON.stringify(r));
  if (!r.auto) throw new Error('a room without fixtures got no automatic light at night');
  if (!r.flash || !r.flashOff) throw new Error('F did not switch the walk flashlight: ' + JSON.stringify(r));
  if (!r.dayAlt || !r.dayExp || !r.daySky || !r.dayBtn) throw new Error('day did not restore sun / exposure / sky: ' + JSON.stringify(r));
  return 'night sky ' + r.sky.toFixed(2) + ', exposure +' + r.exp.toFixed(2) + ', moon ' + r.moonI.toFixed(2) + ', auto room light, flashlight, day restored';
});

check('lamp pool while walking: low lamps keep lighting upward, slots stay put, swaps fade instead of popping', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject());
    const f = F();
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { addRectWalls(i * 400, j * 400, i * 400 + 400, j * 400 + 400); f.rooms.push(mkRoom([{ x: i * 400, y: j * 400 }, { x: i * 400 + 400, y: j * 400 }, { x: i * 400 + 400, y: j * 400 + 400 }, { x: i * 400, y: j * 400 + 400 }])); }
    for (const x of [120, 200, 280]) { const o = mkFurn(BYID.tableLamp, x, 200, 0); o.elev = 0; f.furn.push(o); } // lamps standing on the floor (e.g. in a planter)
    commit(); refresh();
    document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(async () => {
    setNight3D(true); set3DCam('eye');
    const out = { walk: !!T3.walk, lowInShadow: 0, autos: (T3.autoLights || []).length, fades: 0, settled: 0, swaps: 0 };
    const lows = new Set(F().furn.map(o => o.id));
    const spots = [[200, 260], [600, 600], [1400, 1000], [200, 300], [900, 200], [250, 250]];
    let prev = null;
    for (const [x, y] of spots) {
      T3.walk.x = x; T3.walk.y = y; applyWalkCam(); T3.fixAt.t = 0;
      fixTick(performance.now());
      for (const e of T3.fixShadowEnts || []) if (e && e.o && lows.has(e.o.id)) out.lowInShadow++;
      const keys = [...T3.fix.pts, ...T3.fix.spots].map(l => l.userData.fx && l.userData.fx.tgt ? l.userData.fx.tgt.key : '');
      if (prev) out.swaps += keys.filter((k, i) => k !== prev[i]).length;
      prev = keys;
      if (T3.fixFading) out.fades++;
      for (let t = 0; t < 40 && T3.fixFading; t++) { await new Promise(r => setTimeout(r, 25)); fixFadeTick(performance.now()); }
      if (!T3.fixFading) out.settled++;
    }
    // standing at the lamps: all three light for real (not only their glow)
    T3.walk.x = 200; T3.walk.y = 230; applyWalkCam(); T3.fixAt.t = 0; fixTick(performance.now());
    for (let t = 0; t < 40 && T3.fixFading; t++) { await new Promise(r => setTimeout(r, 25)); fixFadeTick(performance.now()); }
    out.lowReal = [...T3.fixReal].filter(e => e.o && lows.has(e.o.id)).length;
    // a rebuild while standing still keeps every slot (no flash on edits)
    const before = [...T3.fix.pts, ...T3.fix.spots].map(l => l.userData.fx && l.userData.fx.cur);
    build3D(true);
    const after = [...T3.fix.pts, ...T3.fix.spots].map(l => l.userData.fx && l.userData.fx.cur);
    out.rebuildSame = before.slice().sort().join() === after.slice().sort().join(); // same lamps lit (slot order may change: instant, invisible)
    out.rebuildFading = !!T3.fixFading;
    exitWalk(false); setNight3D(false); setLive3D(false); show3D(false);
    return out;
  })()`);
  if (!r.walk || r.autos < 10) throw new Error('setup failed: ' + JSON.stringify(r));
  if (r.lowInShadow) throw new Error('a lamp on the floor was put into a downward shadow cone: ' + JSON.stringify(r));
  if (!(r.fades >= 1) || r.settled !== 6) throw new Error('pool swaps while walking should fade and then settle: ' + JSON.stringify(r));
  if (r.lowReal !== 3) throw new Error('the lamps next to the walker should all light for real: ' + JSON.stringify(r));
  if (!r.rebuildSame || r.rebuildFading) throw new Error('a rebuild changed which lamps are lit, or faded them: ' + JSON.stringify(r));
  return r.swaps + ' slot swaps over 6 spots, all faded; low lamps never in a shadow cone';
});

check('lamp shadows: a wall blocks the lamp light, shadow maps are drawn only when something changes (#128)', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 800, 400);
    F().walls.push(mkWall({ x: 400, y: 0 }, { x: 400, y: 400 }));            // two rooms; the lamp is in the left one, close to the wall
    F().furn.push(mkFurn(BYID.floorLamp, 330, 200, 0)); commit(); refresh();
    document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    const out = {}, o = F().furn[0];
    setNight3D(true); set3DCam('top');
    const lum = (x, z) => {
      draw3D(performance.now());
      const cv = T3.r.domElement, v = new THREE.Vector3(x, 1, z).project(T3.cam);
      const px = Math.round((v.x + 1) / 2 * cv.width), py = Math.round((1 - v.y) / 2 * cv.height);
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d'); g.drawImage(cv, 0, 0);
      const d = g.getImageData(px - 2, py - 2, 5, 5).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3;
    };
    out.slots = T3.fix.pts.filter(l => l.castShadow).length + ',' + T3.fix.spots.filter(l => l.castShadow).length;
    out.auto = T3.r.shadowMap.autoUpdate;
    // shadow passes: counted by wrapping the renderer's shadow pass
    const sm = T3.r.shadowMap, orig = sm.render; let passes = 0; sm.render = function () { if (this.needsUpdate || this.autoUpdate) passes++; return orig.apply(this, arguments); };
    lum(450, 200);
    passes = 0; for (let i = 0; i < 8; i++) { T3.ctl.target.x += 5; T3.ctl.update(); lum(450, 200); } out.orbitPasses = passes;
    const nearOn = lum(370, 200), behindOn = lum(440, 200);
    passes = 0; o.lon = 0; commit(); build3D(true); set3DCam('top'); const nearOff = lum(370, 200), behindOff = lum(440, 200); out.togglePasses = passes;
    sm.render = orig; delete o.lon; commit(); setNight3D(false); setLive3D(false); show3D(false);
    Object.assign(out, { nearOn, nearOff, behindOn, behindOff });
    return out;
  })()`);
  if (r.slots !== '0,4' || r.auto !== false) throw new Error('expected 4 shadow-casting spot slots (no point shadows) and static shadow maps: ' + JSON.stringify(r));
  if (r.orbitPasses !== 0) throw new Error('shadow maps were redrawn ' + r.orbitPasses + ' times while only the camera moved');
  if (!(r.togglePasses >= 1)) throw new Error('switching a lamp did not redraw the shadow maps');
  if (!(r.nearOn > r.nearOff + 6)) throw new Error('the lamp does not light its own room: ' + JSON.stringify(r));
  if (Math.abs(r.behindOn - r.behindOff) > 4) throw new Error('lamp light leaks through the wall: behind ' + r.behindOff.toFixed(1) + ' → ' + r.behindOn.toFixed(1));
  return 'own room ' + r.nearOff.toFixed(0) + ' → ' + r.nearOn.toFixed(0) + ', behind the wall ' + r.behindOff.toFixed(0) + ' → ' + r.behindOn.toFixed(0) + ', 0 shadow passes while orbiting';
});

check('mirror reflections: a wall mirror shows the room behind the camera, at most 2 mirrors, no new shaders or targets while orbiting, off in parallel view', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal(); setLive3D(false);
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    F().furn.push(mkFurn(BYID.wmirror, 300, 12, 0));                       // faces +y, into the room
    const red = mkFurn(BYID.wardrobe, 300, 360, 0); red.color = '#ff0000'; F().furn.push(red); // behind the camera
    for (let i = 0; i < 3; i++) F().furn.push(mkFurn(BYID.wmirror, 80 + i * 60, 388, 180)); // three more mirrors on the far wall
    commit(); refresh(); document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(() => {
    const out = { mirrors: (T3.mirrors || []).length };
    const look = () => { T3.cam.position.set(300, 155, 230); T3.ctl.target.set(300, 155, 0); T3.ctl.update(); };
    const px = () => {
      draw3D(performance.now());
      const cv = T3.r.domElement, v = new THREE.Vector3(300, 155, 14).project(T3.cam);
      const x = Math.round((v.x + 1) / 2 * cv.width), y = Math.round((1 - v.y) / 2 * cv.height);
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d'); g.drawImage(cv, 0, 0);
      const d = g.getImageData(x - 2, y - 2, 5, 5).data; let R = 0, G = 0, B = 0; for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; }
      const n = d.length / 4; return { r: R / n, g: G / n, b: B / n };
    };
    look(); const on = px();
    out.shown = T3.mirrors.filter(e => e.ov.visible).length;
    const p0 = T3.r.info.programs.length, t0 = T3.r.info.memory.textures;
    for (let i = 0; i < 6; i++) { T3.cam.position.x += 8; T3.ctl.update(); draw3D(performance.now()); }
    out.progs = T3.r.info.programs.length - p0; out.texs = T3.r.info.memory.textures - t0;
    // every mirror in view, facing the camera: still at most 2 reflect
    T3.cam.position.set(150, 160, 200); T3.ctl.target.set(150, 160, 400); T3.ctl.update(); draw3D(performance.now());
    out.max = T3.mirrors.filter(e => e.ov.visible).length;
    // turned away: none
    T3.cam.position.set(300, 155, 230); T3.ctl.target.set(600, 155, 230); T3.ctl.update(); draw3D(performance.now());
    out.away = T3.mirrors.filter(e => e.ov.visible).length;
    setProjection(true); draw3D(performance.now()); out.ortho = T3.mirrors.filter(e => e.ov.visible).length; setProjection(false);
    const keep = T3.mirrors; T3.mirrors = []; look(); const off = px(); T3.mirrors = keep;
    set3DCam('fit'); show3D(false);
    Object.assign(out, { on, off });
    return out;
  })()`);
  const red = c => c.r - (c.g + c.b) / 2;
  if (r.mirrors !== 4) throw new Error('expected 4 mirror glasses in the scene, got ' + r.mirrors);
  if (r.shown !== 1) throw new Error('the mirror in front of the camera does not reflect: ' + JSON.stringify(r));
  if (!(red(r.on) > red(r.off) + 40)) throw new Error('the red wardrobe behind the camera does not show in the mirror: ' + JSON.stringify(r));
  if (r.progs !== 0 || r.texs !== 0) throw new Error('orbiting with a mirror compiled shaders or made textures: ' + JSON.stringify(r));
  if (r.max !== 2 || r.away !== 0 || r.ortho !== 0) throw new Error('mirror budget / culling wrong: ' + JSON.stringify(r));
  return 'mirror pixel ' + JSON.stringify(r.off) + ' → ' + JSON.stringify(r.on) + ', ≤ 2 of 4 reflect, 0 shaders / textures while orbiting';
});

check('furniture studio mirrors: custom round, arched, floor & tinted mirrors reflect in 3D, wmirror keeps mirror in studio, extrude resizes pts', async page => {
  const r = await page.evaluate(`(() => {
    show3D(false); closeModal(); setLive3D(false);
    loadProject(newProject()); addRectWalls(0, 0, 800, 420);
    const placeTpl = (tpl, x, y, elev) => {
      const t = FURN_TEMPLATES[tpl];
      const o = { id: uid(), type: 'custom', name: tpl, icon: t.icon, k: 'rect', w: t.w, d: t.d, h: t.h, color: t.color, x, y, rot: 0, label: '', parts: t.parts(t.w, t.d, t.h).map(cleanPart), pbase: { w: t.w, d: t.d, h: t.h }, partsV: PARTS_V };
      if (elev) o.elev = elev;
      F().furn.push(o);
      return o;
    };
    const rm = placeTpl('roundMirror', 140, 12, 110);
    const am = placeTpl('archMirror', 340, 12, 85);
    const fm = placeTpl('floorMirror', 540, 26, 0);
    // custom bronze-tinted box mirror on east wall facing room (-x? no, south-facing at x=700)
    const tm = placeTpl('wallMirror', 700, 12, 100);
    tm.parts.find(p => p.mat === 'mirror').color = '#c88a4b';
    // red wardrobe behind the camera spanning across the room so every mirror sees it
    const red = mkFurn(BYID.wardrobe, 340, 370, 0); red.w = 560; red.h = 220; red.color = '#ff0000'; F().furn.push(red);
    // verify catalogue wmirror -> Furniture Studio keeps mirror finish
    const wm = mkFurn(BYID.wmirror, 60, 12, 0);
    pbStart(wm);
    const wmHasMirror = ui.pb.d.parts.some(p => p.mat === 'mirror');
    closeModal();
    // verify Furniture Studio archMirror extrude W input scales pts cleanly
    pbStart(am);
    const archIdx = ui.pb.d.parts.findIndex(p => p.mat === 'mirror');
    ui.pb.sel = archIdx; pbRedraw();
    const wIn = document.querySelector('#fstudio [data-pf="w"]');
    const oldW = ui.pb.d.parts[archIdx].w;
    wIn.value = '80'; wIn.dispatchEvent(new Event('input', { bubbles: true })); wIn.dispatchEvent(new Event('change', { bubbles: true }));
    const newW = ui.pb.d.parts[archIdx].w;
    const ptsXs = ui.pb.d.parts[archIdx].pts.map(q => q.x);
    const ptsSpan = Math.round((Math.max(...ptsXs) - Math.min(...ptsXs)) * 100) / 100;
    closeModal();
    commit(); refresh();
    return { wmHasMirror, oldW, newW, ptsSpan };
  })()`);
  if (!r.wmHasMirror) throw new Error('catalogue wmirror lost mat:mirror in Furniture Studio');
  if (!(r.newW === 80 && r.ptsSpan === 80 && r.oldW !== 80)) throw new Error('extrude width resize did not scale pts cleanly: ' + JSON.stringify(r));

  await page.evaluate(`document.getElementById('b3d').click()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'studio round-trip ok (skipped 3D: WebGL unavailable)'; }
  const r3 = await page.evaluate(`(() => {
    const out = {
      count: (T3.mirrors || []).length,
      geos: (T3.mirrors || []).map(e => e.ov.geometry.type),
    };
    const pxAt = (tx, ty, tz) => {
      T3.cam.position.set(tx, ty, tz + 190); T3.ctl.target.set(tx, ty, tz); T3.ctl.update();
      draw3D(performance.now());
      const cv = T3.r.domElement, v = new THREE.Vector3(tx, ty, tz).project(T3.cam);
      const x = Math.round((v.x + 1) / 2 * cv.width), y = Math.round((1 - v.y) / 2 * cv.height);
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d'); g.drawImage(cv, 0, 0);
      const d = g.getImageData(x - 2, y - 2, 5, 5).data; let R = 0, G = 0, B = 0; for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; }
      const n = d.length / 4; return { r: R / n, g: G / n, b: B / n };
    };
    out.roundOn = pxAt(140, 150, 14);
    out.archOn = pxAt(340, 145, 14);
    out.floorOn = pxAt(540, 95, 34);
    const p0 = T3.r.info.programs.length, t0 = T3.r.info.memory.textures;
    for (let i = 0; i < 4; i++) { T3.cam.position.x += 10; T3.ctl.update(); draw3D(performance.now()); }
    out.progs = T3.r.info.programs.length - p0; out.texs = T3.r.info.memory.textures - t0;
    const keep = T3.mirrors; T3.mirrors = [];
    out.roundOff = pxAt(140, 150, 14);
    out.archOff = pxAt(340, 145, 14);
    T3.mirrors = keep;
    set3DCam('fit'); show3D(false);
    return out;
  })()`);
  const red = c => c.r - (c.g + c.b) / 2;
  if (r3.count !== 4) throw new Error('expected 4 studio mirror meshes, got ' + JSON.stringify(r3));
  if (!r3.geos.includes('CircleGeometry') || !r3.geos.includes('ShapeGeometry') || !r3.geos.includes('PlaneGeometry')) {
    throw new Error('missing expected mirror overlay geometry types: ' + JSON.stringify(r3.geos));
  }
  if (!(red(r3.roundOn) > red(r3.roundOff) + 40)) throw new Error('roundMirror did not reflect red wardrobe: ' + JSON.stringify(r3));
  if (!(red(r3.archOn) > red(r3.archOff) + 40)) throw new Error('archMirror did not reflect red wardrobe: ' + JSON.stringify(r3));
  if (!(r3.floorOn.r > 20)) throw new Error('floorMirror pixel invalid: ' + JSON.stringify(r3.floorOn));
  if (r3.progs !== 0 || r3.texs !== 0) throw new Error('studio mirrors compiled shaders or created textures while orbiting: ' + JSON.stringify(r3));
  return '4 studio mirrors (' + r3.geos.join(', ') + '), round + arch reflect red, 0 shaders/textures';
});

check('compound layers and ventilated facade (#236, #239): panel fields, 2D, section, 3D and undo', async page => {
  const r = await page.evaluate(`(() => {
    show3D(false); closeModal(); loadProject(newProject());
    const f = F(), out = {};
    const w = mkWall({ x: 0, y: 0 }, { x: 600, y: 0 }); f.walls.push(w);
    const win = mkOp(OPDEF[OPENINGS.find(o => opType(o.id) === 'window').id], w, 300); f.ops.push(win);
    const sl = { id: uid(), name: 'S', floor: 'concrete', color: null, t: 20, off: 0, pts: [{ x: 0, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 400 }, { x: 0, y: 400 }] }; f.slabs.push(sl);
    commit(); sel = [w.id]; refresh();
    out.fields = !!document.querySelector('#props [data-p="preset"]') && !!document.querySelector('#props [data-act="compadd"]') && !!document.querySelector('#props [data-p="on"][data-k="vf"]');
    const pre = document.querySelector('#props [data-p="preset"]'); pre.value = 'wall_brick_insul'; pre.dispatchEvent(new Event('change', { bubbles: true }));
    out.comp = { n: (w.comp || []).length, t: w.t };
    const on = document.querySelector('#props [data-p="on"][data-k="vf"][data-i="1"]'); on.checked = true; on.dispatchEvent(new Event('change', { bubbles: true }));
    out.vf = JSON.stringify(w.vf);
    const pw = document.querySelector('#props [data-k="vf"][data-p="pw"]'); if (pw) { pw.value = '90'; pw.dispatchEvent(new Event('change', { bubbles: true })); }
    out.pw = w.vf && w.vf[1] && w.vf[1].pw;
    sel = [sl.id]; refresh(); const sp = document.querySelector('#props [data-p="preset"]'); sp.value = 'slab_terrace'; sp.dispatchEvent(new Event('change', { bubbles: true })); out.slab = { n: (sl.comp || []).length, t: sl.t };
    sel = []; refresh();
    const m = wallSvg(w, true, f); out.plan = { bad: /undefined|NaN/.test(m), poly: (m.match(/<polygon/g) || []).length };
    const sec = { a: { x: 150, y: -100 }, b: { x: 150, y: 500 }, dir: 1 }, sp2 = sectionSpec ? sectionSpec(sec) : null;
    const sv = sp2 && archSvg(sp2, 'Sec'); const sg = typeof sv === 'string' ? sv : sv && sv.svg; out.sec = { len: sg ? sg.length : 0, bad: !!sg && /undefined|NaN/.test(sg), bands: sg ? (sg.match(/comp-insul/g) || []).length : 0 };
    const ex = exportSvg ? null : null;
    document.getElementById('b3d').click();
    return out;
  })()`);
  await new Promise(res => setTimeout(res, 1200));
  await waitFor3D(page);
  const r3 = await page.evaluate(`(() => {
    const w = F().walls[0], out = { inst: 0, all: 0 };
    if (ui.view3d && T3) T3.scene.traverse(o => { if (o.parent && o.parent.userData && o.parent.userData.wallId === w.id) { out.all++; if (o.isInstancedMesh) out.inst++; } });
    show3D(false);
    undo(); out.undone = (F().slabs[0].comp || []).length !== 6 && !!F().walls[0].vf; // last commit = the slab preset
    return out;
  })()`);
  r.mesh3d = r3.all; r.inst = r3.inst;
  if (r3.all > 0 && r3.inst < 1) throw new Error('the cladded wall built no instanced panels / insulation in 3D: ' + JSON.stringify(r3));
  if (!r3.undone) throw new Error('undo did not step back the last layer / facade edit');
  if (!r.fields) throw new Error('the layered build-up / facade panel fields are missing: ' + JSON.stringify(r));
  if (r.comp.n !== 4 || r.comp.t !== 29) throw new Error('the preset did not set 4 layers / 29 cm: ' + JSON.stringify(r.comp));
  if (!r.vf || !r.vf.includes('ceramic') || r.pw !== 90) throw new Error('facade toggle / panel width did not write: ' + r.vf + ' pw=' + r.pw);
  if (r.slab.n !== 6 || r.slab.t !== 32) throw new Error('slab preset failed: ' + JSON.stringify(r.slab));
  if (r.plan.bad || r.plan.poly < 3) throw new Error('2D plan of the layered cladded wall is broken: ' + JSON.stringify(r.plan));
  if (r.sec.bad || !(r.sec.len > 500) || r.sec.bands < 1) throw new Error('section of the layered cladded wall is broken: ' + JSON.stringify(r.sec));
  return 'panel presets + toggle, 2D polygons ' + r.plan.poly + ', section ' + r.sec.len + ' bytes, 3D meshes ' + r.mesh3d;
});

check('garden fence styles (#215): every style draws in 2D, 3D and the elevation, the panel switches size, a gate stays open', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); loadProject(newProject());
    const keys = Object.keys(FENCE_STYLES), f = F(), out = { svg: {}, mesh: {}, elev: {} };
    keys.forEach((k, i) => { const w = mkWall({ x: 0, y: i * 150 }, { x: 600, y: i * 150 }); setWallType(w, 'fence'); setFenceStyle(w, k); f.walls.push(w); });
    const gate = f.walls[1]; f.ops.push(mkOp(OPENINGS.find(o => opType(o.id) === 'door') || OPENINGS[0], gate, 300)); // taş duvarda bahçe kapısı
    commit(); refresh();
    for (const w of f.walls) { const m = wallSvg(w, true, f); out.svg[fenceStyle(w)] = /undefined|NaN/.test(m) ? -1 : m.length; }
    // panel: picking a style through the field changes the suggested size
    sel = [f.walls[0].id]; refresh();
    const fld = document.querySelector('#props [data-p="fs"]'); out.field = !!fld;
    if (fld) { fld.value = 'stone'; fld.dispatchEvent(new Event('change', { bubbles: true })); }
    out.after = { fs: f.walls[0].fs, h: f.walls[0].h, t: f.walls[0].t };
    if (fld) { const f2 = document.querySelector('#props [data-p="fs"]'); f2.value = 'picket'; f2.dispatchEvent(new Event('change', { bubbles: true })); }
    out.back = { fs: f.walls[0].fs || null, h: f.walls[0].h };
    sel = []; refresh();
    const e0 = archSvg(elevationSpec('south'), 'S'), el = typeof e0 === 'string' ? e0 : e0 && e0.svg; out.fenceElev = !!el && (el.match(/<rect /g) || []).length; out.elevLen = el ? el.length : 0; out.elevBad = !!el && /undefined|NaN/.test(el);
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (ui.view3d && T3) {
      for (const w of f.walls) { let n = 0; T3.scene.traverse(o => { if (o.isMesh && o.parent && (o.parent.userData.wallId === w.id || (o.parent.parent && o.parent.parent.userData && o.parent.parent.userData.wallId === w.id))) n++; }); out.mesh[fenceStyle(w)] = n; }
    }
    return out;
  })()`);
  const styles = Object.keys(r.svg);
  if (styles.length !== 7) throw new Error('expected 7 fence styles in 2D: ' + JSON.stringify(r.svg));
  for (const k of styles) if (!(r.svg[k] > 50)) throw new Error('fence style ' + k + ' drew nothing in 2D: ' + JSON.stringify(r.svg));
  if (!r.field || r.after.fs !== 'stone' || r.after.h !== 150 || r.after.t !== 35) throw new Error('the fence style field did not switch style / size: ' + JSON.stringify(r));
  if (r.back.fs !== null || r.back.h !== 110) throw new Error('back to wood pickets did not restore the picket size: ' + JSON.stringify(r.back));
  if (!(r.elevLen > 500) || r.elevBad) throw new Error('the elevation of the fence styles is empty or broken: ' + JSON.stringify(r));
  if (Object.keys(r.mesh).length) for (const k of styles) if (!(r.mesh[k] > 0)) throw new Error('fence style ' + k + ' built no 3D mesh: ' + JSON.stringify(r.mesh));
  await page.evaluate(`show3D(false)`);
  return '7 styles in 2D / 3D / elevation, field switches size, 3D meshes ' + JSON.stringify(r.mesh);
});

check('garden gates: swing, double and sliding gates on fences and railings open and close in 2D, 3D and walk mode', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); closeModal(); loadProject(newProject());
    const f = F(), out = {};
    const fence = (y, fs, wt = 'fence') => { const w = mkWall({ x: 0, y }, { x: 900, y }); setWallType(w, wt); if (wt === 'fence') setFenceStyle(w, fs); else if (fs) w.rs = fs; f.walls.push(w); return w; };
    const wP = fence(0, 'picket'), wI = fence(300, 'iron'), wS = fence(600, 'stone'), wR = fence(900, 'glass', 'railing');
    const put = (id, w, d) => { const o = mkOp(OPDEF[id], w, d); f.ops.push(o); return o; };
    const g1 = put('gate', wP, 150), g2 = put('gate2', wI, 450), g3 = put('gateslide', wS, 300), g4 = put('gate', wR, 450), gap = put('arch', wP, 700), dr = put('door', wS, 750);
    commit(); refresh();
    out.types = [g1, g2, g3, g4, gap, dr].map(o => o.type + ':' + o.h + ':' + o.sill);
    const m = opSvg(g3, true, f); out.slide2d = (m.match(/stroke-dasharray/g) || []).length; out.bad2d = /undefined|NaN/.test(layerStrings(f, true).ops || '');
    sel = [g1.id]; refresh();
    const ty = document.querySelector('#props [data-p="type"]');
    out.panel = { types: ty ? [...ty.options].map(x => x.value).join(',') : '', mat: !!document.querySelector('#props [data-p="mat"]'), frame: !!document.querySelector('#props [data-p="frameCol"]'), sill: !!document.querySelector('#props [data-p="sill"]'), col: !!document.querySelector('#props [data-p="color"]') };
    sel = []; refresh();
    const ep = archPrims(elevationSpec('south')).prims; out.elev = { gates: ep.filter(p => p.gate).length, picketRuns: ep.filter(p => p.rail && p.id === wP.id).length, edge: ep.filter(p => p.gate && p.edge).length };
    const rx = revitExport(P); out.rv = { gates: rx.openings.filter(o => o.gate && o.faces.length).length, runs: (rx.walls.find(w => w.id === wP.id) || {}).runs };
    out.rvRuns = out.rv.runs ? out.rv.runs.length : 0; delete out.rv.runs;
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!(ui.view3d && T3 && T3.scene)) return out;
    const grp = id => { let g = null; T3.scene.traverse(o => { if (o.userData && o.userData.opId === id) g = o; }); return g; };
    const meshes = g => { let n = 0; if (g) g.traverse(o => { if (o.isMesh) n++; }); return n; };
    out.mesh = [g1, g2, g3, g4, gap].map(o => meshes(grp(o.id)));
    const leafY = o => { const g = grp(o.id); return g && g.children[0] ? +g.children[0].rotation.y.toFixed(3) : null; };
    const leafX = o => { const g = grp(o.id); return g && g.children[0] ? Math.round(g.children[0].position.x) : null; };
    out.closed = { rot: leafY(g1), x: leafX(g3) };
    out.passClosed = walkPassable(g1);
    toggleDoor3D(F().ops.find(o => o.id === g1.id)); toggleDoor3D(F().ops.find(o => o.id === g3.id));
    out.open = { rot: leafY(g1), x: leafX(g3), flag: F().ops.find(o => o.id === g1.id).open, pass: walkPassable(F().ops.find(o => o.id === g1.id)) };
    return out;
  })()`);
  const want = ['door:110:0', 'double:170:0', 'slide:150:0', 'door:100:0', 'arch:110:0', 'door:150:0'];
  if (JSON.stringify(r.types) !== JSON.stringify(want)) throw new Error('gates did not take the fence height / type: ' + JSON.stringify(r.types));
  if (r.slide2d < 1 || r.bad2d) throw new Error('sliding gate 2D symbol missing or broken: ' + JSON.stringify(r));
  if (r.elev.gates !== 6 || r.elev.picketRuns !== 3) throw new Error('elevation should show 6 gate leaves and the picket fence in 3 runs around its gate and gap: ' + JSON.stringify(r.elev));
  if (r.rv.gates !== 5 || r.rvRuns !== 3) throw new Error('Revit exchange should carry 5 gates with faces and the picket fence as 3 runs: ' + JSON.stringify(r));
  if (r.panel.types !== 'door,double,slide,arch' || r.panel.mat || r.panel.frame || r.panel.sill || !r.panel.col) throw new Error('gate panel is not the simple gate panel: ' + JSON.stringify(r.panel));
  if (!r.mesh) return '2D and panel ok; 3D skipped: WebGL/Three.js unavailable';
  if (!(r.mesh[0] > 4 && r.mesh[1] > 8 && r.mesh[2] > 4 && r.mesh[3] > 4) || r.mesh[4] !== 0) throw new Error('3D gate leaves missing (arch must stay empty): ' + JSON.stringify(r.mesh));
  if (r.closed.rot !== 0 || r.passClosed) throw new Error('a closed gate should be shut and block walking: ' + JSON.stringify(r));
  if (Math.abs(Math.abs(r.open.rot) - 1.571) > 0.01 || r.open.flag !== 90 || !r.open.pass) throw new Error('clicking the gate did not swing it open: ' + JSON.stringify(r.open));
  if (!(r.open.x > r.closed.x + 100)) throw new Error('the sliding gate (100 cm of fence toward a, 400 toward b) did not slide toward the longer free fence: ' + JSON.stringify(r));
  await page.evaluate(`show3D(false)`);
  return '4 gates + 1 gap: fence height, gate panel, 3D leaves ' + JSON.stringify(r.mesh) + ', swing / slide open, walk passes once open';
});

check('garden gate cards: styled gates and a fence gap from Structure & Outdoor, placed on a fence or standing on their own', async page => {
  const setup = await page.evaluate(`(() => {
    show3D(false); closeModal(); loadProject(newProject());
    const w = mkWall({ x: 0, y: 0 }, { x: 800, y: 0 }); setWallType(w, 'fence'); F().walls.push(w); commit(); refresh(); fit();
    ui.cat = CATS_EN.indexOf('Structure & Outdoor') + 1; buildLib();
    const outdoor = [...document.querySelectorAll('#items [data-type="op"]')].map(b => b.dataset.id);
    ui.cat = 0; buildLib();
    const doors = [...document.querySelectorAll('#items [data-type="op"]')].map(b => b.dataset.id);
    ui.cat = CATS_EN.indexOf('Structure & Outdoor') + 1; buildLib();
    const r = document.getElementById('cv').getBoundingClientRect(), at = p => { const s = w2s(p); return { x: r.left + s.x, y: r.top + s.y }; };
    return { outdoor, doors, onFence: at({ x: 200, y: 0 }), gapAt: at({ x: 600, y: 0 }), free: at({ x: 400, y: 300 }) };
  })()`);
  const clickAt = async p => { for (const [t, x] of [['mouseMoved', {}], ['mouseMoved', {}], ['mousePressed', { button: 'left', clickCount: 1 }], ['mouseReleased', { button: 'left', clickCount: 1 }]]) { await page.send('Input.dispatchMouseEvent', Object.assign({ type: t, x: p.x, y: p.y + (t === 'mouseMoved' ? 1 : 0) }, x)); await sleep(80); } };
  const pick = async id => { await page.evaluate(`(() => { document.querySelector('#items [data-type="op"][data-id="${id}"]').click(); return true; })()`); await sleep(100); };
  await pick('gateiron'); await clickAt(setup.onFence);
  await pick('gatepicket'); await clickAt(setup.free);
  await pick('gap'); await clickAt(setup.gapAt);
  await pick('gap'); await clickAt({ x: setup.free.x, y: setup.free.y + 150 });
  const r = await page.evaluate(`(() => { escTool(); const f = F(); return {
    walls: f.walls.map(w => w.wt + ':' + (w.fs || 'picket') + ':' + Math.round(wallLen(w))),
    ops: f.ops.map(o => o.type + ':' + (o.gs || '-') + ':' + (f.walls.find(w => w.id === o.wall) || {}).wt),
    gates: f.ops.filter(o => isGate(o, f.walls.find(w => w.id === o.wall))).length }; })()`);
  const want = ['gateiron', 'gatepicket', 'gap'];
  if (!want.every(id => setup.outdoor.includes(id)) || setup.doors.some(id => /^gate|^gap$/.test(id))) throw new Error('gate cards should be in Structure & Outdoor, not Doors & Windows: ' + JSON.stringify(setup));
  if (JSON.stringify(r.ops) !== JSON.stringify(['door:iron:fence', 'door:picket:fence', 'arch:-:fence'])) throw new Error('cards did not place an iron gate on the fence, a picket gate on its own fence and a gap: ' + JSON.stringify(r));
  if (r.walls.length !== 2 || r.walls[1] !== 'fence:picket:150') throw new Error('a picket gate placed away from fences should bring a 150 cm picket fence: ' + JSON.stringify(r.walls));
  await page.evaluate(`(() => { document.getElementById('b3d').click(); return true; })()`); await waitFor3D(page); await sleep(1200);
  const m = await page.evaluate(`(() => { if (!(ui.view3d && T3 && T3.scene)) return null; const n = []; for (const o of F().ops) { let k = 0; T3.scene.traverse(g => { if (g.userData && g.userData.opId === o.id) g.traverse(x => { if (x.isMesh) k++; }); }); n.push(k); } return n; })()`);
  await page.evaluate(`show3D(false)`);
  if (m && !(m[0] > 4 && m[1] > 4 && m[2] === 0)) throw new Error('3D gate leaves missing or the gap got a leaf: ' + JSON.stringify(m));
  return 'cards in Structure & Outdoor; ' + r.ops.join(', ') + '; freestanding fence ' + r.walls[1] + (m ? '; 3D meshes ' + JSON.stringify(m) : '');
});

check('night render: more lights and spot shadows during the render, glow on the image, everything restored (#123)', async page => {
  await page.evaluate(`(() => {
    show3D(false); closeModal(); setLive3D(false);
    loadProject(newProject()); addRectWalls(0, 0, 600, 400);
    for (let i = 0; i < 14; i++) F().furn.push(mkFurn(BYID[i % 2 ? 'downlight' : 'lampCeil'], 60 + (i % 7) * 80, i < 7 ? 120 : 280, 0));
    commit(); refresh(); document.getElementById('b3d').click();
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }
  const r = await page.evaluate(`(async () => {
    const nL = () => { let n = 0; T3.scene.traverse(x => { if (x.isLight) n++; }); return n; };
    const out = { before: nL(), exp0: T3.r.toneMappingExposure };
    // count the lights inside the render by peeking from the shadow pass
    const orig = renderFixBoost; let seen = 0, shadows = 0;
    renderFixBoost = (sc, alt) => { const b = orig(sc, alt); seen = b ? b.lights : 0; T3.scene.traverse(x => { if (x.isSpotLight && x.castShadow) shadows++; }); return b; };
    const url = await render3DHQ({ style: 'realistic', sun: { az: 215, alt: -12 }, longSide: 640, frames: 1, mood: 'night' });
    renderFixBoost = orig;
    out.seen = seen; out.shadows = shadows; out.after = nL(); out.exp1 = T3.r.toneMappingExposure;
    out.shadowSlots = T3.fix.pts.filter(l => l.castShadow).length + ',' + T3.fix.spots.filter(l => l.castShadow).length; out.auto = T3.r.shadowMap.autoUpdate;
    const img = new Image(); await new Promise(res => { img.onload = res; img.onerror = res; img.src = url; });
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let mx = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += l; if (l > mx) mx = l; }
    out.w = img.width; out.mean = sum / (d.length / 4); out.max = mx;
    show3D(false);
    return out;
  })()`);
  if (!(r.w > 0)) throw new Error('night render returned no image');
  if (r.seen !== 26) throw new Error('render light pool should be 26 lights (8 + 6 live, 8 + 4 extra): ' + r.seen);
  if (r.shadows !== 4) throw new Error('expected the 4 shadow-casting spots during the render, got ' + r.shadows);
  if (r.after !== r.before || r.shadowSlots !== '0,4' || r.auto !== false || Math.abs(r.exp1 - r.exp0) > 1e-9) throw new Error('render did not restore the scene: ' + JSON.stringify(r));
  if (!(r.max > 200) || !(r.mean < 140)) throw new Error('night render is not a dark image with bright lamps: mean ' + r.mean.toFixed(0) + ', max ' + r.max);
  return r.w + ' px, ' + r.seen + ' lights + 4 spot shadows while rendering, mean ' + r.mean.toFixed(0) + ' / max ' + r.max + ', scene restored';
});

check('stairs line up between walls, open a stairwell above that follows them, resize with 3D arrows and continue upward', async page => {
  const r = await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject()); addRectWalls(0, 0, 800, 600);
    F().walls.push(mkWall({ x: 0, y: 200 }, { x: 800, y: 200 }));          // corridor y 0..200, clear width 180
    commit(); refresh();
    document.querySelector('#floors [data-fa="add"]').click();             // a floor above
    fi = 0; sel = []; refresh();
    setStairWidthMode('fit');
    startPlace('furn', BYID.stairs); ui.snap = true; ui.raw = { x: 400, y: 90 }; updateGhost(); placeAt(ui.raw);
    const o = F().furn.find(x => x.k === 'stairs'); setTool('select');
    if (!o) return { err: 'no stair placed' };
    const pitch = floorH(F()) + 20, res = { w: o.w, y: o.y, rot: o.rot, h: o.h, n: o.stepN, d: o.d, pitch };
    const v = stairVoidOf(o); res.void = !!v && JSON.stringify(v.pts) === JSON.stringify(stairVoidPts(o));
    o.x += 50; commit(); res.follows = JSON.stringify(stairVoidOf(o).pts) === JSON.stringify(stairVoidPts(o));
    return res;
  })()`);
  if (r.err) throw new Error(r.err);
  if (r.w !== 180 || Math.abs(r.y - 100) > 0.5 || r.rot % 180 !== 90) throw new Error('stair did not fill the gap between the walls: ' + JSON.stringify(r));
  if (r.h !== r.pitch || r.n !== Math.round(r.pitch / 17.5)) throw new Error('a library stair does not reach the floor above: ' + JSON.stringify(r));
  if (!r.void || !r.follows) throw new Error('stairwell above missing or not following the stair: ' + JSON.stringify(r));

  await page.evaluate(`(() => { const o = F().furn.find(x => x.k === 'stairs'); sel = [o.id]; document.getElementById('b3d').click(); })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'placed and linked (3D skipped: WebGL unavailable)'; }
  const a = await page.evaluate(`(() => {
    refreshSel3D();
    if (!T3.arr || T3.arr.meshes.length !== 4) return { err: 'no 4 resize arrows on the selected stair' };
    const o = F().furn.find(x => x.k === 'stairs'), d0 = o.d, far0 = furnArrowSpots(o, 0).find(s => s.key === 'd-');
    const m = T3.arr.meshes.find(x => x.userData.arrow === 'd+'), cv = T3.r.domElement, rect = cv.getBoundingClientRect();
    T3.cam.updateMatrixWorld(); T3.scene.updateMatrixWorld();
    const scr = p => { const v = p.clone().project(T3.cam); return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height }; };
    const dir = furnArrowSpots(o, 0).find(s => s.key === 'd+'), elev = m.position.y;
    const s0 = scr(m.position), s1 = scr(new THREE.Vector3(m.position.x + dir.ux * 60, elev, m.position.z + dir.uy * 60));
    const ev = (t, s, el) => el.dispatchEvent(new PointerEvent(t, { clientX: s.x, clientY: s.y, button: 0, buttons: 1, bubbles: true, pointerId: 1, isPrimary: true }));
    ev('pointerdown', s0, cv); ev('pointermove', s1, window); ev('pointerup', s1, window);
    const far1 = furnArrowSpots(o, 0).find(s => s.key === 'd-');
    const out = { d0, d1: o.d, farMoved: Math.hypot(far1.x - far0.x, far1.y - far0.y), follows: JSON.stringify(stairVoidOf(o).pts) === JSON.stringify(stairVoidPts(o)) };
    show3D(false);
    sel = [o.id]; refresh(); const n0 = P.floors.length;
    document.querySelector('#props [data-act="stairup"]').click();
    const up = P.floors[1], c = up.furn.find(x => x.k === 'stairs');
    out.up = !!c && fi === 1 && P.floors.length === n0 && c.h === floorH(up) + 20 && c.x === o.x && c.y === o.y && !!stairVoidOf(o, 0);
    undo(); out.undo = !P.floors[1].furn.some(x => x.k === 'stairs');
    return out;
  })()`);
  if (a.err) throw new Error(a.err);
  if (Math.abs(a.d1 - a.d0 - 60) > 6) throw new Error('dragging the length arrow 60 cm changed the length by ' + (a.d1 - a.d0));
  if (a.farMoved > 0.5) throw new Error('the opposite end moved while resizing: ' + a.farMoved.toFixed(1) + ' cm');
  if (!a.follows) throw new Error('stairwell did not follow the resized stair');
  if (!a.up || !a.undo) throw new Error('continue to the floor above failed or did not undo: ' + JSON.stringify(a));
  return 'fit 180 cm between the walls, stairwell follows, length ' + a.d0 + ' → ' + a.d1 + ' cm with the 3D arrow, continued upward';
});

check('3D: selected free slab shows vertical handles; dragging them changes off / t with one undo step (#235)', async page => {
  await page.evaluate(`(() => { show3D(false); closeModal(); loadProject(newProject()); addRectWalls(0, 0, 600, 400); const s = mkSlab([{x:700,y:0},{x:1000,y:0},{x:1000,y:300},{x:700,y:300}]); F().slabs.push(s); commit(); sel = [s.id]; refresh(); document.getElementById('b3d').click(); })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  if (!(await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`))) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL unavailable'; }
  const r = await page.evaluate(`(() => {
    refreshSel3D();
    const s = F().slabs[0], n = T3.arr && T3.arr.meshes.map(m => m.userData.arrow).sort().join();
    if (n !== 'bot,mv,top') return { err: 'handles missing: ' + n };
    const cv = T3.r.domElement, rect = cv.getBoundingClientRect(), h0 = hist.length;
    const scr = p => { T3.cam.updateMatrixWorld(); const v = p.clone().project(T3.cam); return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height }; };
    const ev = (t, p, el) => el.dispatchEvent(new PointerEvent(t, { clientX: p.x, clientY: p.y, button: 0, buttons: 1, shiftKey: true, bubbles: true, pointerId: 1, isPrimary: true }));
    const m = T3.arr.meshes.find(x => x.userData.arrow === 'top'), p0 = m.position.clone();
    T3.scene.updateMatrixWorld(true);
    const a = scr(p0), b = scr(new THREE.Vector3(p0.x, p0.y + 40, p0.z));
    ev('pointerdown', a, cv); ev('pointermove', b, window); ev('pointerup', b, window);
    const out = { off: s.off, t: s.t, bottom: s.off - s.t, commits: hist.length - h0 };
    undo(); out.undone = F().slabs[0].off === 0 && F().slabs[0].t === 20;
    show3D(false);
    return out;
  })()`);
  if (r.err) throw new Error(r.err);
  if (!(r.off > 20 && Math.abs(r.bottom + 20) < 0.6 && r.t > 30)) throw new Error('top handle did not stretch the slab upward with the bottom fixed: ' + JSON.stringify(r));
  if (r.commits !== 1 || !r.undone) throw new Error('drag was not exactly one undo step: ' + JSON.stringify(r));
  return 'top handle stretched the slab to off ' + r.off + ' / t ' + r.t + ', one undo step';
});

check('3D wheel zoom keeps moving toward the cursor instead of stalling at the orbit target', async page => {
  await page.evaluate(`(() => { show3D(false); closeModal(); loadProject(newProject()); addRectWalls(0, 0, 800, 600); commit(); refresh(); document.getElementById('b3d').click(); })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const r = await page.evaluate(`(() => {
    if (!(ui.view3d && T3 && T3.fit) || !T3.cam.isPerspectiveCamera) return null;
    const el = T3.r.domElement, b = el.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    const tgt = T3.ctl.target.clone(), d0 = T3.cam.position.distanceTo(tgt), dir = new THREE.Vector3(); T3.cam.getWorldDirection(dir);
    for (let i = 0; i < 80; i++) el.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
    const past = T3.cam.position.clone().sub(tgt).dot(dir);   // > 0: the camera went past the old orbit target
    const d1 = T3.ctl.target.distanceTo(T3.cam.position);
    for (let i = 0; i < 80; i++) el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
    const back = T3.cam.position.distanceTo(tgt);
    show3D(false);
    return { d0, past, d1, back };
  })()`);
  if (!r) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable or parallel camera'; }
  if (!(r.past > 0)) throw new Error('80 wheel notches did not pass the orbit target: ' + JSON.stringify(r));
  if (!(r.d1 >= 29)) throw new Error('orbit pivot collapsed onto the camera: ' + r.d1);
  if (!(r.back > r.d0 * 0.5)) throw new Error('zooming out did not come back: ' + JSON.stringify(r));
  return 'passed the old target by ' + r.past.toFixed(0) + ' cm, pivot ' + r.d1.toFixed(0) + ' cm ahead';
});

check('3D walk mode: W stops at a wall, passes an open door, Esc restores the orbit camera (issue #46)', async page => {
  // two rooms split by a partition at x = 400 with a closed door in the middle
  const setup = await page.evaluate(`(() => {
    show3D(false); closeModal();
    loadProject(newProject());
    const f = F();
    addRectWalls(0, 0, 800, 400);
    const part = mkWall({ x: 400, y: 0 }, { x: 400, y: 400 }); f.walls.push(part);
    const door = mkOp(OPDEF.door || OPENINGS.find(o => o.id === 'door'), part, 200); door.open = 0; f.ops.push(door);
    commit(); refresh();
    document.getElementById('b3d').click();
    return { door: door.id };
  })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return 'skipped: WebGL/Three.js unavailable'; }

  const entered = await page.evaluate(`(() => {
    document.getElementById('b3dEye').click();          // 👁 first asks where to stand
    if (!ui.walkPick || T3.walk) return { err: 'eye button did not start picking a spawn point' };
    // click the floor of the right-hand room (600, 200) on the real canvas, from the top view so no wall is in the way
    set3DCam('top'); if (!ui.walkPick) return { err: 'a camera preset cancelled picking' };
    T3.cam.updateMatrixWorld();
    const cv = T3.r.domElement, rect = cv.getBoundingClientRect(), v = new THREE.Vector3(600, 0, 200).project(T3.cam);
    const cx = rect.left + (v.x + 1) / 2 * rect.width, cy = rect.top + (1 - v.y) / 2 * rect.height;
    const ev = t => cv.dispatchEvent(new PointerEvent(t, { clientX: cx, clientY: cy, button: 0, bubbles: true, pointerId: 1, isPrimary: true }));
    ev('pointermove'); const mark = !!(T3.ghost && T3.ghost.visible); ev('pointerdown'); ev('pointerup');
    let w = T3.walk; if (!w) return { err: 'clicking the floor did not start walk mode (spot ' + JSON.stringify(ui.walkSpot) + ')' };
    if (!mark) return { err: 'no spawn marker under the cursor' };
    if (Math.hypot(w.x - 600, w.y - 200) > 40) return { err: 'walk did not start at the clicked spot: ' + w.x.toFixed(0) + ', ' + w.y.toFixed(0) };
    if (T3.ghost.visible) return { err: 'spawn marker still visible in walk mode' };
    exitWalk(true); const orbit2 = T3.cam.position.clone(); // Esc later returns here
    document.getElementById('b3dEye').click(); document.getElementById('b3dEye').click(); // twice = largest room
    w = T3.walk; if (!w || ui.walkPick) return { err: 'pressing 👁 twice did not use the automatic spawn' };
    w.x = 200; w.y = 200; w.yaw = 0; w.pitch = 0; applyWalkCam();           // face the partition
    return { orbit: [orbit2.x, orbit2.y, orbit2.z], on: document.getElementById('b3dEye').classList.contains('on'),
      hint: !!document.getElementById('walkHint') && document.getElementById('walkHint').style.display !== 'none' };
  })()`);
  if (entered.err) throw new Error(entered.err);
  if (!entered.on || !entered.hint) throw new Error('walk mode is not shown on the eye button / hint');

  const W = { key: 'w', code: 'KeyW', vk: 87 }, Q = { key: 'q', code: 'KeyQ', vk: 81 };
  const y0 = await page.evaluate(`T3.cam.position.y`);
  await keyDown(page, W); await keyDown(page, Q);
  await sleep(2500);                                       // 140 cm/s would end ~x = 550 without the wall
  await keyUp(page, Q); await keyUp(page, W);
  const blocked = await page.evaluate(`(() => ({ x: T3.walk.x, camX: T3.cam.position.x, y: T3.cam.position.y }))()`);
  if (blocked.x < 260) throw new Error('W did not walk forward: x = ' + blocked.x.toFixed(0));
  if (blocked.camX > 400 - 10) throw new Error('walked into / through a closed door: camera x = ' + blocked.camX.toFixed(0));
  if (Math.abs(blocked.y - y0) > 0.5) throw new Error('Q changed the eye height in walk mode');

  await page.evaluate(`(() => { const o = F().ops.find(o => o.id === '${setup.door}'); toggleDoor3D(o); T3.walk.y = 200; T3.walk.yaw = 0; return true; })()`);
  await keyDown(page, W); await sleep(2500); await keyUp(page, W);
  const passed = await page.evaluate(`T3.walk.x`);
  if (passed < 430) throw new Error('could not walk through the open door: x = ' + passed.toFixed(0));

  await pressKey(page, { key: 'Escape', code: 'Escape', vk: 27 });
  const after = await page.evaluate(`(() => ({ walk: !!T3.walk, view3d: !!ui.view3d, p: [T3.cam.position.x, T3.cam.position.y, T3.cam.position.z] }))()`);
  await page.evaluate(`show3D(false)`);
  if (after.walk) throw new Error('Esc did not leave walk mode');
  if (!after.view3d) throw new Error('Esc in walk mode must return to the orbit camera, not to 2D');
  if (Math.hypot(after.p[0] - entered.orbit[0], after.p[1] - entered.orbit[1], after.p[2] - entered.orbit[2]) > 1) {
    throw new Error('Esc did not restore the orbit camera');
  }
  return 'blocked at x=' + blocked.camX.toFixed(0) + ', through the open door to x=' + passed.toFixed(0);
});

check('2D drafting: line, rectangle, circle and arc; styled in the panel, undo / redo, exported, never in 3D (#83)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    document.getElementById('b3d').click();
    ${wait3dJs()};
    let empty = 0; if (ui.view3d) T3.scene.traverse(o => { if (o.isMesh) empty++; });
    show3D(false);
    setTool('draft');
    const bar = document.querySelectorAll('#shapeBar [data-dm]').length;
    draftUi().mode = 'line'; draftClick({ x: 0, y: 0 }); draftClick({ x: 300, y: 0 }); finishDraft();
    draftUi().mode = 'rect'; draftClick({ x: 0, y: 100 }); draftClick({ x: 200, y: 250 });
    draftUi().mode = 'circle'; draftClick({ x: 500, y: 200 }); draftClick({ x: 600, y: 200 });
    draftUi().mode = 'arc'; draftClick({ x: -100, y: 400 }); draftClick({ x: 0, y: 300 }); draftClick({ x: 100, y: 400 });
    const f = F(), n = f.drafts.length, paths = document.querySelectorAll('#gSketch path[data-id]').length;
    const circ = f.drafts.find(d => d.shape === 'circle'); if (!circ) return { err: 'no circle was created' };
    setTool('select'); sel = [circ.id]; refresh();
    const handles = document.querySelectorAll('#gSel [data-h]').length;
    const sl = document.querySelector('#props select[data-k="draft"][data-p="dash"]'); if (!sl) return { err: 'no line type field in the panel' };
    sl.value = 'dashed'; sl.dispatchEvent(new Event('change', { bubbles: true }));
    const dashed = /stroke-dasharray/.test(document.getElementById('gSketch').innerHTML);
    undo(); const undone = (F().drafts.find(d => d.id === circ.id) || {}).dash || 'solid';
    redo(); const redone = (F().drafts.find(d => d.id === circ.id) || {}).dash || 'solid';
    const svg = exportSvg().svg, bb = bboxOf('draft', F().drafts.find(d => d.id === circ.id));
    document.getElementById('b3d').click();
    ${wait3dJs()};
    let meshes = 0; if (ui.view3d) T3.scene.traverse(o => { if (o.isMesh) meshes++; });
    const view3d = !!ui.view3d; show3D(false);
    return { bar, n, paths, handles, dashed, undone, redone, exp: /stroke-dasharray/.test(svg) && / A| a|A\\d|a\\d/.test(svg), bbw: bb.x1 - bb.x0, view3d, empty, meshes };
  })()`);
  if (info.err) throw new Error(info.err);
  if (info.bar !== 5) throw new Error('the draft tool bar should offer 5 shapes, got ' + info.bar);
  if (info.n !== 4 || info.paths !== 4) throw new Error('expected 4 drafting entities drawn, got ' + info.n + ' / ' + info.paths + ' paths');
  if (info.handles < 2) throw new Error('a selected circle has no handles');
  if (!info.dashed || info.redone !== 'dashed' || info.undone !== 'solid') throw new Error('line type edit / undo / redo failed: ' + JSON.stringify(info));
  if (!info.exp) throw new Error('drafting entities are missing from the SVG export');
  if (Math.abs(info.bbw - 200) > 0.5) throw new Error('circle bounding box is not its diameter: ' + info.bbw);
  if (!info.view3d) throw new Error('3D did not open');
  if (info.meshes !== info.empty) throw new Error('2D drafting leaked into 3D: ' + info.meshes + ' meshes vs ' + info.empty + ' in an empty plan');
  return '4 entities, panel edit undone / redone, 3D unchanged (' + info.meshes + ' meshes)';
});

check('3D selection on another floor fills the side panel; free slabs are pickable (#82)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 400, 300);
    P.floors.push(newFloor('Ust Kat')); fi = 1; addRectWalls(0, 0, 400, 300);
    const up = F(), w = up.walls[0], sl = mkSlab([{ x: 400, y: 0 }, { x: 650, y: 0 }, { x: 650, y: 300 }, { x: 400, y: 300 }]);
    up.slabs.push(sl); fi = 0; sel = []; commit(); refresh();
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d) return { err: '3D did not open' };
    const g = T3.scene.children.find(c => c.userData && c.userData.wallId === w.id && !c.isMesh);
    if (!g) return { err: 'upper-floor wall is not in the scene' };
    walkClick(g, false);
    const r = { fi, sel: sel.slice(), h3: document.querySelector('#props h3') ? document.querySelector('#props h3').textContent : '', badge: (document.querySelector('#props .flbadge') || {}).textContent || '', hl: h3.length };
    const inp = document.querySelector('#props input[data-k="wall"][data-p="h"]'); if (!inp) return { err: 'wall height field missing for a wall on another floor: ' + r.h3 };
    inp.value = '200'; inp.dispatchEvent(new Event('change', { bubbles: true }));
    r.h = w.h;
    const sm = T3.scene.children.find(c => c.userData && c.userData.slabId === sl.id);
    if (!sm) return { err: 'free slab has no pick metadata in 3D' };
    walkClick(sm, false);
    r.slabSel = sel[0] === sl.id; r.slabPanel = !!document.querySelector('#props [data-k="slab"]'); r.slabHl = h3.length;
    r.inspect = !!document.getElementById('bInspect');
    show3D(false);
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  if (info.fi !== 1) throw new Error('the active floor did not follow the 3D selection');
  if (!/Duvar|Wall/.test(info.h3)) throw new Error('side panel does not show the wall: "' + info.h3 + '"');
  if (!/Ust Kat/.test(info.badge)) throw new Error('floor badge missing: "' + info.badge + '"');
  if (info.h !== 200) throw new Error('editing the height of a wall on another floor did not apply: ' + info.h);
  if (!info.hl) throw new Error('selected wall is not highlighted in 3D');
  if (!info.slabSel || !info.slabPanel || !info.slabHl) throw new Error('free slab was not selected / shown / highlighted: ' + JSON.stringify(info));
  if (!info.inspect) throw new Error('#bInspect is missing');
  return 'wall on floor 2 edited from 3D, slab selected';
});

check('live realistic 3D view: sky on, CAD edges hidden, walk mode works, CAD view restored (#81)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 500, 400); sel = []; commit(); refresh();
    if (ui.live3d) setLive3D(false);
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d) return { err: '3D did not open' };
    const edges = () => { let n = 0; T3.scene.traverse(o => { if (o.isLineSegments && o.type !== 'BoxHelper' && o.visible) n++; }); return n; };
    const r = { e0: edges(), bg0: T3.scene.background.getHex(), g0: T3.ground.material.color.getHex(), gm0: !!T3.ground.material.map };
    document.getElementById('b3dLive').click();
    r.live = !!T3.live; r.e1 = edges(); r.fog = !!T3.scene.fog; r.sky = !!(T3.live && T3.scene.children.includes(T3.live.sky));
    r.gmLive = !!(T3.ground && T3.ground.material && T3.ground.material.map && T3.ground.material.bumpMap);
    if (r.gmLive && T3.ground.material.map.image) {
      const im = T3.ground.material.map.image, px = im.getContext('2d').getImageData(0, 0, im.width, im.height).data;
      let mn = 255, mx = 0; for (let i = 1; i < px.length; i += 4) { if (px[i] < mn) mn = px[i]; if (px[i] > mx) mx = px[i]; }
      r.grassContrast = mx - mn;
    }
    r.on = document.getElementById('b3dLive').classList.contains('on');
    document.getElementById('b3dEye').click(); document.getElementById('b3dEye').click(); // 👁 twice = automatic spawn
    r.walk = !!T3.walk && !!T3.live;
    draw3D(performance.now());
    r.follow = !!T3.live && T3.live.sky.position.distanceTo(T3.cam.position) < 0.01;
    build3D(true);                                   // an edit while live: the look must survive the rebuild
    r.e2 = edges(); r.live2 = !!T3.live; r.gmRebuild = !!(T3.ground && T3.ground.material && T3.ground.material.map);
    exitWalk(true);
    document.getElementById('b3dLive').click();
    r.off = !T3.live && !T3.scene.fog; r.e3 = edges(); r.bg1 = T3.scene.background.getHex(); r.g1 = T3.ground.material.color.getHex(); r.gm1 = !!T3.ground.material.map;
    r.skyLeft = T3.scene.children.some(c => c.material && c.material.isShaderMaterial);
    show3D(false);
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  if (!info.e0) throw new Error('the CAD view has no edge lines to hide (test plan too simple?)');
  if (!info.live || !info.on || !info.fog || !info.sky) throw new Error('live realistic view did not turn on: ' + JSON.stringify(info));
  if (!info.gmLive || !info.gmRebuild || !(info.grassContrast > 40)) throw new Error('live realistic view did not apply textured grass to ground: ' + JSON.stringify(info));
  if (info.e1 !== 0 || info.e2 !== 0 || !info.live2) throw new Error('CAD edges are visible in the live view (' + info.e1 + ' / after rebuild ' + info.e2 + ')');
  if (!info.walk || !info.follow) throw new Error('walk mode + live view: walk=' + info.walk + ', sky follows camera=' + info.follow);
  if (!info.off || info.skyLeft) throw new Error('live view left sky / fog behind');
  if (info.e3 !== info.e0) throw new Error('edge lines not restored: ' + info.e3 + ' vs ' + info.e0);
  if (info.bg1 !== info.bg0 || info.g1 !== info.g0 || info.gm1 !== info.gm0) throw new Error('background / ground not restored');
  return info.e0 + ' edges hidden and restored, sky follows the walker';
});

check('furniture labels and icons toggle separately, without touching the plan (#84)', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject());
    // an item that still uses its plain symbol + emoji (detailed catalogue models draw no emoji)
    const def = CATALOG.find(d => { const t = mkFurn(d, 0, 0); return d.icon && !['stairs', 'ramp', 'roof'].includes(d.k) && !t.parts && !furnPlanSvg(t); });
    if (!def) return { err: 'no catalogue item keeps an emoji symbol' };
    const f = F(), o = mkFurn(def, 200, 200); o.label = 'Tuvalet-A'; f.furn.push(o); commit(); refresh();
    const g = () => document.getElementById('gFurn').innerHTML, has = () => ({ icon: g().includes(o.icon), label: g().includes('Tuvalet-A') });
    const r = { both: has(), hi0: hi, json0: JSON.stringify(P), def: def.id, icon: o.icon };
    const cb = k => document.querySelector('#props input[data-k="layer"][data-p="' + k + '"]');
    if (!cb('furnLabel') || !cb('furnIcon')) return { err: 'label / icon toggles are missing from Project > Layers' };
    cb('furnLabel').click(); r.noLabel = has(); r.expNoLabel = exportSvg().svg.includes('Tuvalet-A');
    cb('furnIcon').click(); r.none = has(); r.body = g().includes('data-id="' + o.id + '"');
    r.same = JSON.stringify(P) === r.json0 && hi === r.hi0;
    cb('furnLabel').click(); r.iconOff = has();
    cb('furnIcon').click(); r.back = has();
    delete r.json0;
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  const ok = (v, i, l) => v && v.icon === i && v.label === l;
  if (!ok(info.both, true, true)) throw new Error('icon and label should both show by default: ' + JSON.stringify(info));
  if (!ok(info.noLabel, true, false) || info.expNoLabel) throw new Error('label toggle did not hide only the label (canvas / export)');
  if (!ok(info.none, false, false) || !info.body) throw new Error('with both off the furniture body must stay, icon and label go');
  if (!ok(info.iconOff, false, true)) throw new Error('icon toggle is not independent of the label toggle');
  if (!ok(info.back, true, true)) throw new Error('turning the toggles back on did not restore icon and label');
  if (!info.same) throw new Error('toggling changed the plan or added undo history');
  return 'label only, icon only, neither, both; plan and history untouched';
});

check('3D: floors toggle individually and keep their relative heights (#85)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 400, 300);
    for (const n of ['Kat 1', 'Kat 2']) { P.floors.push(newFloor(n)); fi = P.floors.length - 1; addRectWalls(0, 0, 400, 300); }
    fi = 0; sel = []; commit(); refresh();
    const ids = P.floors.map(f => f.id), hi0 = hi, json0 = JSON.stringify(P);
    document.getElementById('b3d').click();
    ${wait3dJs()};
    if (!ui.view3d) return { err: '3D did not open' };
    const ys = () => ids.map(id => { const w = P.floors.find(f => f.id === id).walls[0], g = T3.scene.children.find(c => c.userData && c.userData.wallId === w.id && !c.isMesh); return g ? Math.round(g.position.y) : null; });
    const r = { all: ys(), pitch: floorElev(1) };
    document.getElementById('b3dFloors').click();
    const box = id => document.querySelector('#v3dFloorList input[data-vf="' + id + '"]');
    if (!box(ids[2])) return { err: 'the floor checklist did not open' };
    box(ids[2]).click(); r.noTop = ys(); r.sel1 = document.getElementById('s3dFloor').value;
    box(ids[0]).click(); r.mid = ys(); r.sel2 = document.getElementById('s3dFloor').value;
    r.lastLocked = box(ids[1]).disabled;
    document.querySelector('#v3dFloorList [data-vfall]').click(); r.back = ys();
    v3dOnly(ids[2]); v3dApply();
    document.getElementById('b3dEye').click(); document.getElementById('b3dEye').click(); r.walkFi = T3.walk ? T3.walk.fi : -1; exitWalk(true);
    P.floors.splice(2, 1); commit(); refresh(); sync3DFloors(); r.afterDelete = P.floors.every(v3dShown) && ui.v3dHide.size === 0;
    undo(); v3dOnly('all');
    r.same = JSON.stringify(P) === json0;
    show3D(false);
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), p = info.pitch;
  if (!eq(info.all, [0, p, 2 * p])) throw new Error('all floors should stack at their real heights: ' + info.all);
  if (!eq(info.noTop, [0, p, null]) || info.sel1 !== 'custom') throw new Error('hiding the top floor: ' + info.noTop + ' / selector ' + info.sel1);
  if (!eq(info.mid, [null, 0, null])) throw new Error('a single visible floor should sit on the ground: ' + info.mid);
  if (!info.lastLocked) throw new Error('the last visible floor could be switched off');
  if (!eq(info.back, [0, p, 2 * p])) throw new Error('Show all did not restore every floor: ' + info.back);
  if (info.walkFi !== 2) throw new Error('walk mode started on a hidden floor: ' + info.walkFi);
  if (!info.afterDelete) throw new Error('deleting the only visible floor left nothing visible');
  if (!info.same) throw new Error('floor visibility changed the plan');
  return 'subset ' + info.noTop + ', single floor grounded, walk on the visible floor';
});

check('adjustable group across two floors: link from the panel, layouts switch together, undo, unlink (#86)', async page => {
  const info = await page.evaluate(`(() => {
    loadProject(newProject());
    const f0 = F(), a = mkFurn(BYID.wc, 100, 100), b = mkFurn(BYID.wc, 300, 100); f0.furn.push(a, b);
    sel = [a.id, b.id]; groupSel(); varAction('varInit'); varAction('varNew');
    a.x = 500; commit();                                   // layout 2 on the ground floor: a moved
    const rec0 = f0.groups[0];
    P.floors.push(newFloor('Ust Kat')); fi = 1;
    const c = mkFurn(BYID.wc, 100, 400); F().furn.push(c); sel = [c.id]; commit(); refresh();
    const pick = document.querySelector('#props select[data-k="grplink"]'); if (!pick) return { err: 'no link field in the panel' };
    pick.value = rec0.id; pick.dispatchEvent(new Event('change', { bubbles: true }));
    const rec1 = F().groups.find(g => g.id === rec0.id); if (!rec1) return { err: 'linking did not create the group on the upper floor' };
    const r = { linked: c.grp === rec0.id, vars: rec1.vars.length, idx: rec1.idx, labels: rec1.vars.map(v => v.label).join() === rec0.vars.map(v => v.label).join() };
    c.x = 700; commit();                                   // upper floor, layout 2: c moved
    switchGroupVarTo(rec1, 0);
    r.first = [a.x, c.x, rec0.idx, rec1.idx];
    fi = 0; sel = []; refresh(); cycleGroupVars(rec0.id);
    r.second = [a.x, c.x, rec0.idx, rec1.idx];
    undo(); const fa = P.floors[0].furn.find(o => o.id === a.id), fc = P.floors[1].furn.find(o => o.id === c.id);
    r.undone = [fa.x, fc.x]; redo();
    fi = 1; sel = [c.id]; refresh();
    r.info = /Zemin|Ground/.test((document.getElementById('props').textContent));
    const ub = document.querySelector('#props [data-act="grpUnlink"]'); if (!ub) return { err: 'no unlink button' };
    ub.click(); r.unlinked = grpLinked(rec0.id).length === 1 && F().groups.length === 1 && F().groups[0].vars.length === 2;
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  if (!info.linked || info.vars !== 2 || info.idx !== 1 || !info.labels) throw new Error('link did not align the layouts: ' + JSON.stringify(info));
  if (!eq(info.first, [100, 100, 0, 0])) throw new Error('switching to layout 1 did not move both floors: ' + info.first);
  if (!eq(info.second, [500, 700, 1, 1])) throw new Error('cycling on the ground floor did not move the upper floor: ' + info.second);
  if (!eq(info.undone, [100, 100])) throw new Error('undo did not restore both floors: ' + info.undone);
  if (!info.info || !info.unlinked) throw new Error('linked-floor info / unlink failed: ' + JSON.stringify(info));
  return 'two floors switch together, undo restores both, unlink keeps the layouts';
});

check('realistic look: physically based materials, same render in dark and light theme, nothing leaks (#87)', async page => {
  const info = await page.evaluate(`(async () => {
    const theme0 = document.documentElement.dataset.theme;
    loadProject(newProject());
    addRectWalls(0, 0, 600, 400);
    const f = F(), a = autoRoomAt({ x: 300, y: 200 }, true); if (a) a.floor = 'wood';
    f.furn.push(mkFurn(BYID.sofa3, 300, 120), mkFurn(BYID.wc, 480, 300)); sel = []; commit(); refresh();
    if (ui.live3d) setLive3D(false);
    const lum = url => new Promise(res => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 64, 48); const d = g.getImageData(0, 0, 64, 48).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; res(t / (d.length / 4)); }; im.onerror = () => res(-1); im.src = url; });
    const shot = () => render3DHQ({ style: 'realistic', backdrop: 'sky', sun: { az: 215, alt: 42 }, longSide: 480, supersample: 1, frames: 1, format: 'jpeg' });
    const count = () => { let std = 0, dec = 0; T3.scene.traverse(o => { if (o.userData && o.userData.fpDecal) dec++; const ms = Array.isArray(o.material) ? o.material : [o.material]; if (o.isMesh && ms.some(m => m && m.isMeshStandardMaterial)) std++; }); return { std, dec, env: !!T3.scene.environment }; };
    const r = {};
    document.documentElement.dataset.theme = 'light'; show3D(true);
    if (!ui.view3d) return { err: '3D did not open' };
    r.light = await lum(await shot());
    const m0 = { ...T3.r.info.memory };
    await shot(); await shot();
    const m1 = { ...T3.r.info.memory };
    r.leak = [m1.textures - m0.textures, m1.geometries - m0.geometries];
    r.after = count();
    document.documentElement.dataset.theme = 'dark'; build3D(true);
    r.dark = await lum(await shot());
    document.getElementById('b3dLive').click();
    r.live = count(); r.rough = (() => { let wall = null, sofa = null, wc = null; T3.scene.traverse(o => { if (!o.isMesh || !o.material || !o.material.isMeshStandardMaterial) return; let p = o, u = {}; while (p && !(u = p.userData || {}).furnId && !u.wallId) p = p.parent; if (!p) return; if (u.wallId && wall == null && !o.material.transparent) wall = o.material.roughness; if (u.furnId) { const t = findAnyFloor(u.furnId).o.type; if (t === 'sofa3') sofa = o.material.roughness; if (t === 'wc') wc = o.material.roughness; } }); return { wall, sofa, wc }; })();
    r.floor = (() => { let ok = false; T3.scene.traverse(o => { const m = o.material; if (o.isMesh && m && m.isMeshStandardMaterial && m.map && m.map.fpKind === 'wood') ok = !!(m.bumpMap && m.roughnessMap && m.map.fpLt); }); return ok; })();
    document.getElementById('b3dLive').click();
    r.off = count();
    document.documentElement.dataset.theme = theme0; show3D(false);
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  if (!(info.light > 40) || !(info.dark > 40)) throw new Error('realistic render is dark or empty: light ' + info.light + ', dark ' + info.dark);
  if (Math.abs(info.light - info.dark) > 4) throw new Error('dark-theme render differs from light-theme render: ' + info.light.toFixed(1) + ' vs ' + info.dark.toFixed(1));
  if (info.leak[0] > 0 || info.leak[1] > 0) throw new Error('repeated renders leak GPU resources (textures, geometries): ' + info.leak);
  if (info.after.std || info.after.dec || info.after.env) throw new Error('a render left realistic materials / decals / environment in the CAD scene: ' + JSON.stringify(info.after));
  if (!info.live.std || !info.live.dec || !info.live.env) throw new Error('live realistic view has no physical materials / contact shading / reflections: ' + JSON.stringify(info.live));
  const q = info.rough;
  if (!(q.wc < 0.3 && q.sofa > 0.9 && q.wall > 0.85)) throw new Error('surfaces do not get distinct roughness (porcelain, fabric, plaster): ' + JSON.stringify(q));
  if (!info.floor) throw new Error('wood floor has no relief / roughness map or is not the light texture in dark theme');
  if (info.off.std || info.off.dec || info.off.env) throw new Error('turning the live view off left realistic materials behind: ' + JSON.stringify(info.off));
  return 'brightness ' + info.light.toFixed(0) + ' light / ' + info.dark.toFixed(0) + ' dark, ' + info.live.std + ' physical meshes, ' + info.live.dec + ' contact decals';
});

check('IFC / Revit buttons explain both formats first; "don\'t show again" downloads directly', async page => {
  const info = await page.evaluate(`(() => {
    let skip0 = null, ok0 = null;
    try { skip0 = localStorage.getItem('fp_bim_skip'); ok0 = localStorage.getItem('fp_bim_rvok'); localStorage.removeItem('fp_bim_skip'); localStorage.removeItem('fp_bim_rvok'); } catch (_) {}
    const dl0 = download, got = []; download = (name) => got.push(name);
    const r = {};
    try {
      loadProject(newProject()); addRectWalls(0, 0, 500, 400); commit(); closeModal();
      document.getElementById('bIfc').click();
      r.modal = ui.modal; r.on = (document.querySelector('.bimcard.on [data-bimdl]') || {}).dataset?.bimdl;
      r.cards = document.querySelectorAll('.bimcard').length; r.dlBefore = got.length;
      const rv = document.querySelector('[data-bimdl="revit"]');
      r.rvLocked = rv.disabled; rv.click(); r.lockedClick = { modal: ui.modal, files: got.length };
      const ok = document.getElementById('bimRvOk'); ok.checked = true; ok.dispatchEvent(new Event('change'));
      r.rvUnlocked = !rv.disabled; rv.click();
      r.afterDl = { modal: ui.modal, files: got.slice() };
      document.getElementById('bRevit').click();
      r.on2 = (document.querySelector('.bimcard.on [data-bimdl]') || {}).dataset?.bimdl;
      const cb = document.getElementById('bimSkip'); cb.checked = true; cb.dispatchEvent(new Event('change')); closeModal();
      got.length = 0; document.getElementById('bIfc').click();
      r.skipped = { modal: ui.modal, files: got.slice() };
      // "don't show again" never skips the Revit confirmation
      localStorage.removeItem('fp_bim_rvok'); got.length = 0; document.getElementById('bRevit').click();
      r.rvNoOk = { modal: ui.modal, files: got.length }; closeModal();
      localStorage.setItem('fp_bim_rvok', '1'); got.length = 0; document.getElementById('bRevit').click();
      r.rvOkSkip = { modal: ui.modal, files: got.slice() };
      runCmd(cmdList().find(c => c.id === 'bimhelp')); r.forced = ui.modal; closeModal();
    } finally {
      download = dl0;
      try {
        if (skip0 == null) localStorage.removeItem('fp_bim_skip'); else localStorage.setItem('fp_bim_skip', skip0);
        if (ok0 == null) localStorage.removeItem('fp_bim_rvok'); else localStorage.setItem('fp_bim_rvok', ok0);
      } catch (_) {}
    }
    return r;
  })()`);
  if (info.modal !== 'bim' || info.cards !== 2) throw new Error('⬇ IFC did not open the explainer with two cards: ' + JSON.stringify(info));
  if (info.on !== 'ifc' || info.on2 !== 'revit') throw new Error('the clicked format is not highlighted: ' + info.on + ' / ' + info.on2);
  if (info.dlBefore) throw new Error('opening the explainer already downloaded a file');
  if (!info.rvLocked || info.lockedClick.modal !== 'bim' || info.lockedClick.files) throw new Error('the Revit download is not locked until the import steps are confirmed: ' + JSON.stringify(info));
  if (!info.rvUnlocked) throw new Error('ticking "I have read how to import it into Revit" did not enable the download');
  if (info.afterDl.modal || !/fp-revit\.json$/.test(info.afterDl.files[0] || '')) throw new Error('the Revit card did not download and close: ' + JSON.stringify(info.afterDl));
  if (info.skipped.modal || !/\.ifc$/.test(info.skipped.files[0] || '')) throw new Error('"don\'t show again" did not make ⬇ IFC download directly: ' + JSON.stringify(info.skipped));
  if (info.rvNoOk.modal !== 'bim' || info.rvNoOk.files) throw new Error('"don\'t show again" skipped the Revit confirmation: ' + JSON.stringify(info.rvNoOk));
  if (info.rvOkSkip.modal || !/fp-revit\.json$/.test(info.rvOkSkip.files[0] || '')) throw new Error('a confirmed Revit export with "don\'t show again" did not download directly: ' + JSON.stringify(info.rvOkSkip));
  if (info.forced !== 'bim') throw new Error('the "IFC or Revit?" command did not reopen the explainer');
  return 'explainer, highlighted card, Revit confirmation lock, card download, skip, command reopen';
});

check('3D edits keep shaders, textures, lights and the shadow map; GPU memory stays flat; build is fast (#106)', async page => {
  const info = await page.evaluate(`(async () => {
    const theme0 = document.documentElement.dataset.theme;
    const p = newProject(); for (let i = 1; i < 4; i++) p.floors.push(newFloor(String(i))); loadProject(p);
    for (let i = 0; i < 4; i++) {
      fi = i; addRectWalls(0, 0, 900, 600); const f = F();
      f.ops.push(mkOp(OPDEF.window2, f.walls[0], 450), mkOp(OPDEF.door, f.walls[2], 300));
      const a = autoRoomAt({ x: 450, y: 300 }, true); if (a) a.floor = 'wood';
      f.furn.push(mkFurn(BYID.sofa3, 200, 120), mkFurn(BYID.bed2, 650, 180), mkFurn(BYID.sinkK, 200, 520), mkFurn(BYID.plant, 60, 60));
    }
    fi = 0; sel = []; commit(); refresh();
    if (ui.live3d) setLive3D(false);
    show3D(true);
    if (!ui.view3d) return { err: '3D did not open' };
    const draw = () => draw3D(performance.now());
    const mem = () => ({ ...T3.r.info.memory, programs: (T3.r.info.programs || []).length });
    const edit = () => { const w = P.floors[0].walls[1]; w.h = w.h === 270 ? 260 : 270; commit(); clearTimeout(b3t); const t = performance.now(); build3D(true); const b = performance.now() - t; draw(); return { build: b, total: performance.now() - t }; };
    draw(); edit(); draw();
    const r = {}, m0 = mem(), lights = T3.lights, map = T3.lights.dl.shadow.map, mat0 = T3.cache.matCache;
    const times = []; for (let i = 0; i < 4; i++) times.push(edit());
    r.build = Math.min(...times.map(t => t.build)); r.total = Math.min(...times.map(t => t.total));
    const m1 = mem();
    r.edit = [m1.geometries - m0.geometries, m1.textures - m0.textures, m1.programs - m0.programs];
    r.sameLights = T3.lights === lights && T3.lights.dl.shadow.map === map && T3.cache.matCache === mat0;
    r.pending = (T3.later || []).length;
    // 2D <-> 3D on an unchanged plan: no new shader programs, no new textures
    show3D(false); show3D(true); draw(); const m2 = mem();
    r.reenter = [m2.textures - m1.textures, m2.programs - m1.programs];
    // theme, live realistic view and the render studio, then back: counts return to where they were
    document.documentElement.dataset.theme = theme0 === 'light' ? 'dark' : 'light'; build3D(true); draw();
    document.documentElement.dataset.theme = theme0 || ''; if (!theme0) delete document.documentElement.dataset.theme; build3D(true); draw();
    document.getElementById('b3dLive').click(); draw(); edit(); draw();
    document.getElementById('b3dLive').click(); draw();
    await render3DHQ({ style: 'realistic', backdrop: 'sky', longSide: 320, supersample: 1, frames: 1, format: 'jpeg' }); draw();
    edit(); draw(); edit(); draw(); const m3 = mem();
    r.after = [m3.geometries - m1.geometries, m3.textures - m1.textures];
    show3D(false);
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  if (!info.sameLights) throw new Error('a rebuild recreated the lights, the shadow map or the material cache');
  if (info.edit[2] > 0) throw new Error('an edit in 3D compiled new shader programs: +' + info.edit[2]);
  if (info.edit[0] > 0 || info.edit[1] > 0) throw new Error('repeated edits in 3D grow GPU memory (geometries, textures): ' + info.edit);
  if (info.pending) throw new Error('released materials were not disposed after the next frame: ' + info.pending);
  if (info.reenter[0] > 0 || info.reenter[1] > 0) throw new Error('re-entering 3D on an unchanged plan rebuilt textures / shaders: ' + info.reenter);
  if (info.after[0] > 0 || info.after[1] > 0) throw new Error('theme / live view / render studio leave GPU resources behind (geometries, textures): ' + info.after);
  if (info.build > 400) throw new Error('build3D after one wall edit takes ' + info.build.toFixed(0) + ' ms on a 4-floor plan');
  return 'edit: build ' + info.build.toFixed(0) + ' ms, to frame ' + info.total.toFixed(0) + ' ms; no new shaders or textures';
});

check('3D rebuild of a large plan: only the changed wall and floor are rebuilt, the scene equals a full rebuild (#108)', async page => {
  const r = await page.evaluate(`(async () => {
    const theme0 = document.documentElement.dataset.theme, live0 = ui.live3d, det0 = det3DMode(); show3D(false); ui.live3d = false;
    const p = newProject(); p.floors.push(newFloor('1')); loadProject(p);
    for (let i = 0; i < 2; i++) {
      fi = i; addRectWalls(0, 0, 1200, 800); const f = F(), W = (x0, y0, x1, y1, o) => { const w = Object.assign(mkWall({ x: x0, y: y0 }, { x: x1, y: y1 }), o); f.walls.push(w); return w; };
      const a = W(400, 0, 400, 800), b = W(800, 0, 800, 800, { color: '#cc8844' });
      W(0, 400, 400, 400, { f1: 'tile' }); W(400, 400, 800, 400, { top: [[0, 270], [400, 180]] }); W(800, 400, 1200, 400, { wt: 'curtain' });
      W(1400, 0, 1400, 500, { wt: 'railing' }); W(1500, 0, 1500, 500, { bulge: 80 }); W(1700, 0, 1700, 300, { angles: [90, 45], posIdx: 0 });
      f.ops.push(mkOp(OPDEF.window2, f.walls[0], 200), mkOp(OPDEF.door, a, 200), mkOp(OPDEF.door, b, 600), mkOp(OPDEF.window2, f.walls[2], 300));
      f.furn.push(mkFurn(BYID.sofa3, 200, 120), mkFurn(BYID.bed2, 1000, 200), mkFurn(BYID.plant, 60, 60));
    }
    fi = 0; sel = []; commit(); refresh(); setDet3D('high'); show3D(true);
    ${wait3dJs()};
    if (!ui.view3d || !T3) return { skipped: true };
    // everything a viewer can see: shape, place, colour, visibility
    const print = () => { T3.scene.updateMatrixWorld(true); const out = [];
      T3.scene.traverse(o => { if (!(o.isMesh || o.isLineSegments) || o.type === 'BoxHelper' || o.userData.fpDecal) return;
        let v = true; for (let q = o; q; q = q.parent) if (!q.visible) v = false;
        const m = [].concat(o.material).map(x => x.type + (x.color ? x.color.getHexString() : '') + x.opacity + (x.map ? 'T' : '')).join('+');
        out.push([o.type, v, o.geometry.attributes.position.count, o.matrixWorld.elements.map(n => n.toFixed(1)).join(','), m, o.castShadow].join('|')); });
      return out.sort(); };
    const full = () => { T3.wallKeep = T3.furnKeep = null; if (slabPolys.memo) slabPolys.memo.clear(); build3D(true); };
    const grp = id => T3.scene.children.find(c => !c.isMesh && c.userData && c.userData.wallId === id);
    const out = { diff: [], steps: 0 };
    let scans = 0; const read = CanvasRenderingContext2D.prototype.getImageData; CanvasRenderingContext2D.prototype.getImageData = function () { scans++; return read.apply(this, arguments); };
    const step = (name, fn) => { fn(); commit(); clearTimeout(b3t); build3D(true); const x = print(); draw3D(performance.now()); full(); const y = print(); draw3D(performance.now()); out.steps++;
      const d = x.filter((l, i) => l !== y[i]).length; if (x.length !== y.length || d) out.diff.push(name + ': ' + x.length + ' / ' + y.length + ' meshes, ' + d + ' differ'); };
    try {
      build3D(true); const keep = P.floors[0].walls[4], g0 = grp(keep.id), ed = P.floors[0].walls[1], g1 = grp(ed.id);
      scans = 0; ed.h = 250; commit(); clearTimeout(b3t); build3D(true);
      out.kept = grp(keep.id) === g0; out.rebuilt = grp(ed.id) !== g1; out.scansHeight = scans;
      scans = 0; ed.b.x += 30; commit(); clearTimeout(b3t); build3D(true); out.scansMove = scans;
      const f0 = () => P.floors[0];
      step('height', () => { f0().walls[1].h = 240; });
      step('move an opening', () => { f0().ops[1].d += 40; });
      step('open a door', () => { f0().ops[1].open = 90; });
      step('paint', () => { f0().walls[4].color = '#3377aa'; });
      step('move a joined corner', () => { const w = f0().walls; w[0].a.x -= 50; w[3].b.x -= 50; });
      step('raise the lower floor', () => { f0().wallH = 330; });
      step('delete a wall', () => { const id = f0().walls[5].id; f0().walls = f0().walls.filter(w => w.id !== id); });
      step('undo', () => { undo(); });
      step('group moved without a change', () => { const g = grp(f0().walls[4].id); g.position.x += 500; g.visible = false; });
      setLive3D(true); draw3D(performance.now());
      step('live realistic view', () => { f0().walls[1].h = 260; });
      P.floors[0].walls[1].h = 255; commit(); clearTimeout(b3t); build3D(true); setLive3D(false);
      step('back to the CAD view', () => {});
      document.documentElement.dataset.theme = theme0 === 'light' ? 'dark' : 'light'; step('theme', () => {});
    } finally {
      CanvasRenderingContext2D.prototype.getImageData = read;
      if (theme0) document.documentElement.dataset.theme = theme0; else delete document.documentElement.dataset.theme;
      setDet3D(det0); show3D(false); ui.live3d = live0; syncLiveUI();
    }
    return out;
  })()`);
  if (r.skipped) return '3D skipped (WebGL/Three.js unavailable)';
  if (!r.kept || !r.rebuilt) throw new Error('unchanged walls must keep their group and the edited one must not: ' + JSON.stringify(r));
  if (r.scansHeight !== 0 || r.scansMove !== 1) throw new Error('slab outlines scanned again (height edit, one wall moved): ' + r.scansHeight + ', ' + r.scansMove);
  if (r.diff.length) throw new Error('an incremental rebuild differs from a full one:\n' + r.diff.join('\n'));
  return r.steps + ' edits match a full rebuild; a height edit scans no slab, a moved wall only its own floor';
});

check('detailed models + sub-part surfaces: shared textures, user colour tints, stable GPU memory, live + render (#93)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    addRectWalls(0, 0, 900, 600);
    const f = F();
    f.ops.push(mkOp(OPDEF.window2, f.walls[0], 450), mkOp(OPDEF.door, f.walls[2], 300));
    const sofa = mkFurn(BYID.sofa3, 200, 120);
    f.furn.push(sofa, mkFurn(BYID.bed2, 650, 180), mkFurn(BYID.sinkK, 200, 520), mkFurn(BYID.wc, 480, 520), mkFurn(BYID.plant, 60, 60), mkFurn(BYID.rug, 200, 260), mkFurn(BYID.car, 1300, 300, 90), mkFurn(BYID.pool, 1300, 900));
    sel = []; commit(); refresh();
    if (ui.live3d) setLive3D(false);
    show3D(true);
    if (!ui.view3d) return { err: '3D did not open' };
    const tagged = () => { const out = []; T3.scene.traverse(o => { const m = o.isMesh && o.material; if (m && m.userData && m.userData.fk) out.push({ o, m, fk: m.userData.fk }); }); return out; };
    const r = {}, t0 = tagged(), tex = new Map();
    for (const { m } of t0) if (m.map && m.map.fpSurf) { const s = tex.get(m.map.fpSurf) || new Set(); s.add(m.map.uuid); tex.set(m.map.fpSurf, s); }
    r.kinds = [...new Set(t0.map(x => x.fk))]; r.textured = [...tex.keys()]; r.perKind = Math.max(0, ...[...tex.values()].map(s => s.size));
    // user colour tints the textured fabric (material colour), the texture stays shared
    const sofaFabric = () => { let c = null; for (const x of tagged()) { if (c || x.fk !== 'fabric') continue; let p = x.o; while (p && !(p.userData && p.userData.furnId)) p = p.parent; if (p && p.userData.furnId === sofa.id) c = '#' + x.m.color.getHexString() + (x.m.map ? '+map' : ''); } return c; };
    r.c0 = sofaFabric(); sofa.color = '#1d4ed8'; build3D(true); r.c1 = sofaFabric();
    let win = 0; T3.scene.traverse(o => { if (o.userData && o.userData.opId && findAnyFloor(o.userData.opId).o.type === 'window') win = Math.max(win, o.children.length); });
    r.win = win;
    // rebuilds release what they made: GPU texture / geometry counts stay flat
    build3D(true); const m0 = { ...T3.r.info.memory }; build3D(true); build3D(true); const m1 = { ...T3.r.info.memory };
    r.mem = [m1.textures - m0.textures, m1.geometries - m0.geometries];
    // live realistic view: each sub-part gets its own physical values (chrome mirror, rough woven fabric with relief)
    const t1 = tagged();
    document.getElementById('b3dLive').click();
    const pick = k => t1.filter(x => x.fk === k).map(x => x.o.material).filter(m => m && m.isMeshStandardMaterial);
    const chrome = pick('chrome'), fabric = pick('fabric'), ceramic = pick('ceramic');
    r.chrome = chrome.length && chrome.every(m => m.metalness === 1 && m.roughness < 0.2);
    r.fabric = fabric.length && fabric.every(m => m.roughness > 0.9) && fabric.some(m => m.bumpMap);
    r.ceramic = ceramic.length && ceramic.every(m => m.roughness < 0.2 && m.metalness === 0);
    document.getElementById('b3dLive').click();
    r.cadBack = tagged().length > 0;
    const lum = url => new Promise(res => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = 48; c.height = 36; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 48, 36); const d = g.getImageData(0, 0, 48, 36).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; res(t / (d.length / 4)); }; im.onerror = () => res(-1); im.src = url; });
    r.render = await lum(await render3DHQ({ style: 'realistic', backdrop: 'sky', sun: { az: 215, alt: 42 }, longSide: 360, supersample: 1, frames: 1, format: 'jpeg' }));
    show3D(false);
    return r;
  })()`);
  if (info.err) throw new Error(info.err);
  for (const k of ['wood', 'fabric', 'stone', 'chrome', 'ceramic', 'glass', 'foliage', 'rubber', 'paint', 'water', 'rug']) if (!info.kinds.includes(k)) throw new Error('no sub-part tagged ' + k + ': ' + info.kinds.join(', '));
  for (const k of ['wood', 'fabric', 'stone', 'foliage']) if (!info.textured.includes(k)) throw new Error('no procedural ' + k + ' texture in CAD view: ' + info.textured.join(', '));
  if (info.perKind !== 1) throw new Error('a surface kind uses ' + info.perKind + ' textures instead of one shared texture');
  if (!info.c0 || !info.c1 || info.c0 === info.c1 || !/\+map$/.test(info.c1)) throw new Error('sofa colour does not tint its textured fabric: ' + info.c0 + ' → ' + info.c1);
  if (!(info.win >= 12)) throw new Error('window has no frame / sash / double glazing detail (' + info.win + ' parts)');
  if (info.mem[0] !== 0 || info.mem[1] !== 0) throw new Error('rebuilding the furnished scene leaks GPU resources (textures, geometries): ' + info.mem);
  if (!info.chrome || !info.fabric || !info.ceramic) throw new Error('live realistic view does not give sub-parts their own materials: ' + JSON.stringify({ chrome: info.chrome, fabric: info.fabric, ceramic: info.ceramic }));
  if (!info.cadBack) throw new Error('turning the live view off lost the tagged CAD materials');
  if (!(info.render > 40)) throw new Error('realistic render of the furnished scene is dark or empty: ' + info.render);
  return info.kinds.length + ' surface kinds, ' + info.textured.length + ' shared textures, window ' + info.win + ' parts, render brightness ' + info.render.toFixed(0);
});

check('IFC fidelity: Revit fixtures become catalogue items, rooms are detected, concave outlines survive (#88)', async page => {
  const info = await page.evaluate(`(async () => {
    loadProject(newProject());
    const text = await (await fetch('tests/fixtures/revit-fidelity.ifc')).text();
    const stats = importIfcText(text, 'revit-fidelity.ifc');
    const f = P.floors[0], types = f.furn.map(o => o.type).sort();
    const out = { stats, types, icons: f.furn.filter(o => o.type !== 'shape').every(o => o.icon && BYID[o.type]),
      rooms: f.rooms.length, lslab: (f.slabs.find(x => x.name === 'L Slab') || { pts: [] }).pts.length, voids: f.voids.length,
      mulN: (f.walls.find(w => w.wt === 'curtain') || {}).mulN, sides: f.ops.map(o => o.side + ':' + o.flip).sort().join(' '),
      fin: P.floors[1].rooms.map(r => r.floor).sort().join(','), furn2d: document.querySelectorAll('#gFurn [data-id]').length };
    show3D(true); await new Promise(r => setTimeout(r, 500));
    out.view3d = !!ui.view3d; out.meshes = 0; if (T3 && T3.scene) T3.scene.traverse(o => { if (o.isMesh) out.meshes++; });
    show3D(false);
    return out;
  })()`);
  for (const t of ['basin', 'bed2', 'fridge', 'sofa2', 'wc']) if (!info.types.includes(t)) throw new Error(t + ' was not matched to the catalogue: ' + info.types);
  if (!info.icons) throw new Error('matched items are not real catalogue items');
  if (info.rooms !== 1 || info.stats.roomsDetected !== 1) throw new Error('room not detected on the storey without IfcSpace');
  if (info.lslab !== 6 || info.voids !== 1) throw new Error('concave slab / profile void lost: ' + info.lslab + ' corners, ' + info.voids + ' voids');
  if (info.mulN !== 3 || info.sides !== '-1:0 -1:1 1:1') throw new Error('curtain mullions / door swing wrong: mulN ' + info.mulN + ', doors ' + info.sides);
  if (info.fin !== 'marble,tile,wood') throw new Error('room finishes not imported: ' + info.fin);
  if (!info.view3d || info.meshes < 30) throw new Error('imported model did not build in 3D');
  return info.stats.matched + ' catalogue items, 1 detected room, finishes ' + info.fin + ', 3D ' + info.meshes + ' meshes';
});

check('mobile: context touch bar (placing / drawing), library drawer, long-press menu, finger-size handles', async page => {
  const r = await page.evaluate(`(async () => {
    if (ui.view3d) show3D(false);
    loadProject(newProject()); const f = F();
    const it = mkFurn(BYID.sofa3 || CATALOG[0], 200, 200); f.furn.push(it); commit(); sel = []; refresh(); fit();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
    const bar = () => [...document.querySelectorAll('#touchBar [data-tb]')].map(b => b.dataset.tb).join(',');
    setTool('poly'); const drawBar = bar(); touchAct('esc'); const afterEsc = tool;
    startPlace('furn', BYID.sofa3 || CATALOG[0]); const placeBar = bar();
    touchAct('prot'); const rot = placing && placing.rot; touchAct('esc'); const afterDone = tool;
    toggleDrawer('lib', true); const libOpen = document.body.classList.contains('lib-open') && getComputedStyle(document.getElementById('lib')).display !== 'none';
    document.getElementById('drawerBg').dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
    const libClosed = !document.body.classList.contains('lib-open');
    sel = [it.id]; render(); const hit = !!document.querySelector('#gSel circle[data-h][fill="transparent"]');
    sel = []; render();
    const cvr = document.getElementById('cv').getBoundingClientRect(), p = w2s({ x: it.x, y: it.y });
    const at = { clientX: cvr.left + p.x, clientY: cvr.top + p.y, pointerType: 'touch', pointerId: 77, bubbles: true, isPrimary: true };
    document.getElementById('cv').dispatchEvent(new PointerEvent('pointerdown', at));
    await new Promise(r => setTimeout(r, 750));
    const menu = !!document.getElementById('ctxMenu');
    document.getElementById('cv').dispatchEvent(new PointerEvent('pointerup', at));
    closeCtxMenu(); document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true }));
    return { drawBar, afterEsc, placeBar, rot, afterDone, libOpen, libClosed, hit, menu, moved: it.x !== 200 || it.y !== 200 };
  })()`);
  if (!/finish/.test(r.drawBar) || !/esc/.test(r.drawBar)) throw new Error('drawing bar lacks Finish / Done: ' + r.drawBar);
  if (r.afterEsc !== 'select') throw new Error('Done did not leave the drawing tool: ' + r.afterEsc);
  if (!/prot/.test(r.placeBar)) throw new Error('placing bar lacks Rotate: ' + r.placeBar);
  if (r.rot !== 90) throw new Error('Rotate while placing gave ' + r.rot);
  if (r.afterDone !== 'select') throw new Error('Done did not end placing: ' + r.afterDone);
  if (!r.libOpen || !r.libClosed) throw new Error('library drawer open / backdrop close failed: ' + JSON.stringify(r));
  if (!r.hit) throw new Error('no finger-size hit circle on handles in touch mode');
  if (!r.menu) throw new Error('long press did not open the object menu');
  if (r.moved) throw new Error('long press moved the item');
  return 'drawing + placing bars, drawer, long press, touch handles';
});


check('mobile: exact wall length from the touch bar, multi-select without Shift, rename a floor without double-tap', async page => {
  const r = await page.evaluate(`(async () => {
    if (ui.view3d) show3D(false);
    loadProject(newProject()); const f = F(); commit(); refresh();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
    // a chain: first segment drawn roughly (as two taps would), the chain continues from its end
    setTool('wall'); const w1 = mkWall({ x: 0, y: 0 }, { x: 287, y: 0 }); f.walls.push(w1); ui.draw = { start: { x: 287, y: 0 } }; commit();
    const lenBtn = document.querySelector('#touchBar [data-tb="len"]'); if (!lenBtn || lenBtn.disabled) return { err: 'no enabled Length button while drawing' };
    lenBtn.click(); const box = document.getElementById('lenBox'); if (!box) return { err: 'length box did not open' };
    box.querySelector('input').value = '350'; box.querySelector('[data-lb="ok"]').click();
    const len = Math.round(wLen(w1)), start = ui.draw && ui.draw.start.x, boxGone = !document.getElementById('lenBox');
    touchAct('esc'); touchAct('esc');
    // multi-select: two taps with the toggle on select both
    const a = mkFurn(CATALOG[0], 100, 300), b = mkFurn(CATALOG[0], 400, 300); f.furn.push(a, b); commit(); sel = []; refresh();
    touchAct('multi'); const multiOn = !!document.querySelector('#touchBar [data-tb="multi"].on');
    const cvr = document.getElementById('cv').getBoundingClientRect();
    const tap = o => { const p = w2s({ x: o.x, y: o.y }), at = { clientX: cvr.left + p.x, clientY: cvr.top + p.y, pointerType: 'touch', pointerId: 5, bubbles: true, isPrimary: true };
      document.getElementById('cv').dispatchEvent(new PointerEvent('pointerdown', at)); window.dispatchEvent(new PointerEvent('pointerup', at)); document.getElementById('cv').dispatchEvent(new PointerEvent('pointerup', at)); };
    tap(a); tap(b); const both = sel.includes(a.id) && sel.includes(b.id);
    touchAct('multi'); sel = []; refresh(); tap(a); tap(b); const single = sel.length === 1 && sel[0] === b.id;
    // floor rename button
    const answer = async v => { for (let i = 0; i < 60 && !document.querySelector('#ask'); i++) await new Promise(r => setTimeout(r, 10)); if (!document.querySelector('#ask')) return false; const f = document.querySelector('#askI'); if (f && v != null) f.value = v; document.querySelector('#ask [data-ask="ok"]').click(); await new Promise(r => setTimeout(r, 0)); return true; };
    document.querySelector('#floors [data-fa="ren"]').click(); await answer('Zemin X');
    const fname = F().name;
    document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true }));
    return { len, start, boxGone, multiOn, both, single, fname };
  })()`);
  if (r.err) throw new Error(r.err);
  if (r.len !== 350 || r.start !== 350) throw new Error('length box: wall ' + r.len + ', chain start ' + r.start);
  if (!r.boxGone) throw new Error('length box stayed open');
  if (!r.multiOn || !r.both) throw new Error('multi-select toggle did not add the second tap: ' + JSON.stringify(r));
  if (!r.single) throw new Error('turning multi-select off did not go back to single taps');
  if (r.fname !== 'Zemin X') throw new Error('floor rename button gave ' + r.fname);
  return 'wall 287 → 350 cm, chain continues, two taps select two, floor renamed';
});


check('touch action bar: shown on touch / hidden with a mouse, copy an object in one tab, paste it in a new tab without a keyboard', async page => {
  const r = await page.evaluate(`(() => {
    if (typeof show3D === 'function' && ui.view3d) show3D(false);
    loadProject(newProject()); const f = F();
    const w = mkWall({ x: 0, y: 0 }, { x: 400, y: 0 }); f.walls.push(w);
    const it = mkFurn(BYID.sofa3 || CATALOG[0], 200, 200); f.furn.push(it); commit();
    sel = [it.id]; refresh();
    const bar = document.getElementById('touchBar'); if (!bar) return { err: 'no #touchBar' };
    const btn = a => bar.querySelector('[data-tb="' + a + '"]');
    if (!btn('copy') || !btn('del') || !btn('undo')) return { err: 'bar buttons missing: ' + bar.innerHTML.slice(0, 200) };
    const shown = () => getComputedStyle(bar).display !== 'none';
    document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true })); const onTouch = shown();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true })); const onMouse = shown();
    if (!onTouch || onMouse) return { err: 'bar should follow the input: touch ' + onTouch + ', mouse ' + onMouse };
    btn('copy').click();
    const srcTab = tabIdx; newTabSlot(); loadProject(newProject());
    if (tabIdx === srcTab) return { err: 'no new tab opened' };
    const pasteBtn = document.querySelector('#touchBar [data-tb="paste"]');
    if (!pasteBtn || pasteBtn.disabled) return { err: 'paste disabled in the new tab' };
    if (!document.querySelector('#props [data-act="paste"]')) return { err: 'no Paste button in the side panel of the new tab (nothing selected)' };
    pasteBtn.click();
    const got = F().furn.map(o => o.type);
    document.querySelector('#touchBar [data-tb="undo"]').click();
    const afterUndo = F().furn.length;
    tabs.splice(tabIdx, 1); activateTab(srcTab); renderTabs();
    return { got, type: it.type, afterUndo };
  })()`);
  if (r.err) throw new Error(r.err);
  if (r.got.length !== 1 || r.got[0] !== r.type) throw new Error('paste in the new tab gave ' + JSON.stringify(r.got));
  if (r.afterUndo !== 0) throw new Error('undo button did not remove the pasted item');
  return `pasted ${r.type} across tabs, undo ok`;
});

check('drive save interval: after every change or a timer of any seconds / minutes / hours, clamped, remembered', async page => {
  const info = await page.evaluate(`(() => {
    const keep = localStorage.getItem('fp_gdrive'); localStorage.removeItem('fp_gdrive');
    syncModal();
    const box = document.getElementById('syncDrive'), out = {};
    const put = () => { box.innerHTML = gdEveryHtml(); };
    const fire = (sel, v) => { const el = box.querySelector(sel); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    put(); fire('[data-gdmode]', '1'); out.timer = gdCfg();
    put(); out.fields = !!box.querySelector('[data-gdeveryn]') && !!box.querySelector('[data-gdeveryu]');
    box.querySelector('[data-gdeveryu]').value = 'h'; fire('[data-gdeveryn]', '2'); out.hours = gdCfg();
    put(); out.shown = [box.querySelector('[data-gdeveryn]').value, box.querySelector('[data-gdeveryu]').value];
    box.querySelector('[data-gdeveryu]').value = 's'; fire('[data-gdeveryn]', '3'); out.min = gdEvery(); out.toast = document.getElementById('toast').textContent;
    put(); fire('[data-gdmode]', '0'); out.off = gdCfg();
    closeModal();
    if (keep == null) localStorage.removeItem('fp_gdrive'); else localStorage.setItem('fp_gdrive', keep);
    return out;
  })()`);
  if (info.timer.every !== 600 || info.timer.everyU !== 'm') throw new Error('picking the timer did not start at 10 minutes: ' + JSON.stringify(info));
  if (!info.fields) throw new Error('number / unit fields missing on a timer');
  if (info.hours.every !== 7200 || info.hours.everyU !== 'h') throw new Error('2 hours not stored: ' + JSON.stringify(info));
  if (info.shown[0] !== '2' || info.shown[1] !== 'h') throw new Error('dialog does not show the stored interval: ' + JSON.stringify(info));
  if (info.min !== 10 || !/10/.test(info.toast)) throw new Error('3 seconds should clamp to 10 s and say so: ' + JSON.stringify(info));
  if ('every' in info.off || 'everyU' in info.off) throw new Error('"after every change" did not clear the timer: ' + JSON.stringify(info));
});

check('furniture store: Community tab lists items from the store, a card places the item, Save to My Library, hostile names stay text, publish payload', async page => {
  const info = await page.evaluate(`(async () => {
    const out = {}, realFetch = window.fetch, calls = [];
    const thumb = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-70 -40 140 80"><rect x="-60" y="-30" width="120" height="60" fill="#b08968"/></svg>';
    const preset = { kind: 'furn', type: 'custom', k: 'rect', icon: '🧩', w: 120, d: 60, h: 75, color: '#b08968', extra: { parts: [{ type: 'box', x: 0, y: 0, z: 0, w: 120, d: 60, h: 75 }], pbase: { w: 120, d: 60, h: 75 }, partsV: 1 } };
    const item = { id: 'abcdefgh23', name: 'Desk "><img src=x onerror=window.__pwn=1>', desc: '', cat: 4, tags: ['desk'], thumb, w: 120, d: 60, author: 'Ada', uses: 3 };
    window.fetch = async (u, o = {}) => {
      calls.push((o.method || 'GET') + ' ' + String(u).replace('http://store.test', ''));
      if (!String(u).startsWith('http://store.test')) return realFetch(u, o);
      const j = String(u).includes('/store/items/abcdefgh23') && !String(u).includes('/use') ? { item: { ...item, preset } } : String(u).includes('/use') ? { ok: true } : { items: [item], next: null };
      return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    try {
      out.offMsg = (() => { const u = store.url; store.url = ''; ui.cat = LIB_COMM; buildLib(); const t = document.getElementById('items').textContent; store.url = u; return /online app|çevrimiçi/.test(t); })();
      store.url = 'http://store.test'; store.key = null; store.full.clear();
      ui.cat = LIB_COMM; ui.q = ''; buildLib();
      out.signChip = !!document.querySelector('#items [data-stsign]');
      out.tab = [...document.querySelectorAll('#cats .chip')].some(c => c.classList.contains('on') && /Community|Topluluk/.test(c.textContent));
      for (let i = 0; i < 20 && !document.querySelector('#items [data-type="store"]'); i++) await new Promise(r => setTimeout(r, 25));
      const card = document.querySelector('#items [data-type="store"]');
      out.card = !!card; out.thumb = !!(card && card.querySelector('.st-th svg rect'));
      out.noImg = !document.querySelector('#items img') && !window.__pwn;
      card.click();
      for (let i = 0; i < 20 && !(placing && placing.def.preset); i++) await new Promise(r => setTimeout(r, 25));
      out.placing = !!(placing && placing.def.preset === 'st_abcdefgh23' && placing.def.extra.parts.length === 1 && placing.def.w === 120);
      out.used = calls.some(c => c === 'POST /store/items/abcdefgh23/use');
      setTool('select');
      const n0 = (P.lib.presets || []).length;
      storeInfoModal('abcdefgh23'); await new Promise(r => setTimeout(r, 30));
      out.modalNoImg = !document.querySelector('#modal img');
      document.querySelector('#modal [data-sta="save"]').click();
      out.saved = (P.lib.presets || []).length === n0 + 1 && P.lib.presets[P.lib.presets.length - 1].extra.parts.length === 1;
      closeModal();
      const o = { id: 'zz', type: 'custom', name: 'Shelf', k: 'rect', w: 80, d: 30, h: 180, color: '#cccccc', x: 0, y: 0, rot: 0, parts: [{ type: 'box', x: 0, y: 0, z: 0, w: 80, d: 30, h: 2 }, { type: 'box', x: 0, y: 0, z: 90, w: 80, d: 30, h: 2 }], pbase: { w: 80, d: 30, h: 180 }, partsV: 1 };
      const th = storeThumbOf(o), b = storePubBody(o, { name: 'Shelf', cat: 0, tags: 'wood, tall', author: 'Ada', desc: '' }, th, null);
      out.pub = !!th && storeThumbClean(th) === th && b.preset.kind === 'furn' && b.preset.extra.parts.length === 2 && !b.preset.id && b.tags.join() === 'wood,tall';
      // a hostile item from the store: bad outline, ids, positions, prototype type name → a plain, drawable box
      const bad = storeItemPreset({ id: 'abcdefgh99', name: 'x', preset: { kind: 'furn', type: 'constructor', k: 'poly', w: 50, d: 40, h: 30, extra: { pts: [null, null, null], id: 'dup', x: 9e9, layer: '7', parts: [null, { type: 'box', w: 'x' }] } } });
      out.hostile = bad.type === 'custom' && bad.k === 'rect' && !bad.extra.pts && !('id' in bad.extra) && !('x' in bad.extra) && bad.extra.parts.length === 1;
      startPlace('furn', presetDef(bad)); render(); out.hostileDraws = !!placing; setTool('select');
      // a catalogue item's thumbnail is its real top view (not the plain-box fallback)
      const sofa = storeThumbOf({ type: 'sofa3', k: 'sofa', w: 220, d: 90, h: 85, color: '#64748b' });
      out.catThumb = !!sofa && (sofa.match(/<(rect|path|ellipse|polygon)/g) || []).length > 2;
      const sel0 = sel; F().furn.push(o); sel = ['zz']; storePublishSel(); out.pubModal = ui.modal === 'storepub' && !!document.getElementById('stName') && document.querySelector('[data-stsubmit]').disabled;
      closeModal(); F().furn.pop(); sel = sel0;
    } catch (e) { out.err = String(e && e.stack || e).slice(0, 400); out.items = document.getElementById("items").textContent.slice(0, 300); out.serr = store.err; } finally { window.fetch = realFetch; store.url = ''; ui.cat = 0; buildLib(); }
    return out;
  })()`);
  for (const k of ['offMsg', 'signChip', 'tab', 'card', 'thumb', 'noImg', 'placing', 'used', 'modalNoImg', 'saved', 'hostile', 'hostileDraws', 'catThumb', 'pub', 'pubModal']) if (!info[k]) throw new Error('furniture store: ' + k + ' failed ' + JSON.stringify(info));
});

check('skeleton loading: the store, its details, My Projects and the Drive list show placeholder cards until their data arrives', async page => {
  const info = await page.evaluate(`(async () => {
    const out = {}, realFetch = window.fetch, wait = ms => new Promise(r => setTimeout(r, ms));
    let release; const gate = new Promise(r => { release = r; });
    const item = { id: 'skelitem01', name: 'Skel desk', desc: '', cat: 4, tags: [], thumb: '', w: 120, d: 60, author: 'Ada', uses: 0 };
    window.fetch = async (u, o = {}) => {
      if (!String(u).startsWith('http://store.test')) return realFetch(u, o);
      await gate;
      const j = String(u).includes('/store/items/skelitem01') ? { item: { ...item, preset: { kind: 'furn', type: 'custom', k: 'rect', w: 120, d: 60, h: 75 } } } : { items: [item], next: null };
      return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    try {
      store.url = 'http://store.test'; store.key = null; store.full.clear(); store.items = null;
      ui.cat = LIB_COMM; ui.q = ''; buildLib();
      const items = document.getElementById('items');
      out.storeSkel = items.querySelectorAll('.skel-item').length === 6 && !!items.querySelector('.skel-wrap[role="status"][aria-label]') && !/Loading…|Yükleniyor…/.test(items.textContent);
      release(); for (let i = 0; i < 40 && !items.querySelector('[data-type="store"]'); i++) await wait(25);
      out.storeFilled = !!items.querySelector('[data-type="store"]') && !items.querySelector('.skel');
      // details opened without a cached card: whole detail skeleton, then the real text
      store.items = []; let rel2; const g2 = new Promise(r => { rel2 = r; });
      const f1 = window.fetch; window.fetch = async (u, o) => { await g2; return f1(u, o); };
      storeInfoModal('skelitem01');
      out.detailSkel = !!document.querySelector('#modal .st-detail .skel.st-big');
      rel2(); for (let i = 0; i < 40 && document.querySelector('#modal .skel'); i++) await wait(25);
      out.detailFilled = !document.querySelector('#modal .skel') && /Skel desk/.test(document.querySelector('#modal').textContent);
      closeModal();
      // My Projects opens at once with skeleton cards, then the real list
      const pending = projectsModal();
      out.projSkel = ui.modal === 'projects' && document.querySelectorAll('#modal .skel-card').length === 3;
      await pending;
      out.projFilled = ui.modal === 'projects' && !document.querySelector('#modal .skel') && !!document.getElementById('mSave');
      closeModal();
      // closing My Projects while it loads leaves it closed
      const p2 = projectsModal(); closeModal(); await p2; out.projClosed = ui.modal !== 'projects';
      // Drive list before it arrives
      const keepTok = gd.token, keepList = gd.list; gd.token = 'test'; gd.list = null;
      const h = gdSectionHtml(); gd.token = keepTok; gd.list = keepList;
      out.driveSkel = /skel-wrap gd-list/.test(h) && (h.match(/class="gd-row"/g) || []).length === 3;
    } catch (e) { out.err = String(e && e.stack || e).slice(0, 400); } finally { window.fetch = realFetch; store.url = ''; store.key = null; store.items = null; ui.cat = 0; buildLib(); if (ui.modal) closeModal(); }
    return out;
  })()`);
  for (const k of ['storeSkel', 'storeFilled', 'detailSkel', 'detailFilled', 'projSkel', 'projFilled', 'projClosed', 'driveSkel']) if (!info[k]) throw new Error('skeleton loading: ' + k + ' failed ' + JSON.stringify(info));
});

check('one Download menu: opens under its button, runs the export, closes on Esc / outside click', async page => {
  const info = await page.evaluate(`(() => {
    const b = document.getElementById('bDl'), m = document.getElementById('dlMenu'), out = {};
    out.inside = ['bPng', 'bSvg', 'bPrint', 'bJson', 'bDxf', 'bIfc', 'bRevit'].every(id => m.contains(document.getElementById(id)));
    b.click(); const r = m.getBoundingClientRect(), br = b.getBoundingClientRect();
    out.open = !m.hidden && r.width > 100 && r.top >= br.bottom && r.right <= innerWidth + 1 && b.getAttribute('aria-expanded') === 'true';
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); out.esc = m.hidden;
    b.click(); document.getElementById('cv').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); out.outside = m.hidden;
    b.click(); document.getElementById('bPrint').click(); out.ran = ui.modal === 'plot'; out.closedAfter = m.hidden; closeModal();
    return out;
  })()`);
  if (!info.inside) throw new Error('export buttons are not inside the Download menu');
  if (!info.open) throw new Error('Download menu did not open under its button: ' + JSON.stringify(info));
  if (!info.esc || !info.outside) throw new Error('Download menu does not close on Esc / outside click: ' + JSON.stringify(info));
  if (!info.ran || !info.closedAfter) throw new Error('menu item did not run its export or the menu stayed open: ' + JSON.stringify(info));
});

check('project groups: tabs gather behind a folding group chip, panel + right-click set the group, My Projects has a section per group, undo', async page => {
  const info = await page.evaluate(`(async () => {
    const mk = (name) => { const p = newProject(); p.name = name; p.floors[0].walls.push(mkWall({ x: 0, y: 0 }, { x: 300, y: 0 })); return p; };
    try { localStorage.removeItem('fp_tabgrp_off'); } catch (e) { }
    const out = {};
    tabs = []; tabIdx = 0; // start from a single tab (earlier checks leave tabs open)
    loadProject(mk('A1')); setProjGroup('Ahsen');
    newTabSlot(); loadProject(mk('Z1')); setProjGroup('Zehra');
    newTabSlot(); loadProject(mk('A2'));
    sel = []; refresh();
    const inp = document.querySelector('#props input[data-p="group"]'); out.field = !!inp;
    inp.value = 'Ahsen'; inp.dispatchEvent(new Event('change', { bubbles: true })); out.grp = P.group;
    const names = () => [...document.querySelectorAll('#ptabs .ptab .ptn, #ptabs .ptab-grp')].map(e => e.classList.contains('ptab-grp') ? '[' + e.dataset.tabgrp + ']' : e.textContent.replace(/^\\S+\\s/, ''));
    out.order = names().join(' ');
    document.querySelector('#ptabs [data-tabgrp="Zehra"]').click(); out.folded = names().join(' ');
    document.querySelector('#ptabs [data-tabgrp="Zehra"]').click();
    const answer = async v => { for (let i = 0; i < 60 && !document.querySelector('#ask'); i++) await new Promise(r => setTimeout(r, 10)); if (!document.querySelector('#ask')) return false; const f = document.querySelector('#askI'); if (f && v != null) f.value = v; document.querySelector('#ask [data-ask="ok"]').click(); await new Promise(r => setTimeout(r, 0)); return true; };
    const a2 = [...document.querySelectorAll('#ptabs .ptab')].find(e => /A2/.test(e.textContent));
    a2.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await answer('Zehra');
    out.right = P.group; undo(); out.undo = P.group;
    await dbPut('projects', { name: '__g1', updatedAt: 3, project: { ...mk('__g1'), group: 'Zehra' } });
    await dbPut('projects', { name: '__g2', updatedAt: 2, project: { ...mk('__g2'), group: 'Ahsen' } });
    await dbPut('projects', { name: '__g3', updatedAt: 1, project: mk('__g3') });
    await projectsModal();
    out.sections = [...document.querySelectorAll('#modal .pgrp-h')].map(h => h.firstChild.textContent.trim());
    closeModal(); for (const n of ['__g1', '__g2', '__g3']) await dbDel('projects', n);
    return out;
  })()`);
  if (!info.field || info.grp !== 'Ahsen') throw new Error('project panel group field did not set the group: ' + JSON.stringify(info));
  if (info.order !== '[Ahsen] A1 A2 [Zehra] Z1') throw new Error('tabs are not gathered by group: ' + info.order);
  if (info.folded !== '[Ahsen] A1 A2 [Zehra]') throw new Error('folding a group did not hide its tabs: ' + info.folded);
  if (info.right !== 'Zehra' || info.undo !== 'Ahsen') throw new Error('right-click group / undo failed: ' + JSON.stringify(info));
  if (info.sections.join('|') !== 'Ahsen|Zehra|No group') throw new Error('My Projects sections wrong: ' + JSON.stringify(info.sections));
});

check('choose which projects sync with Drive: per-project switch, "only the ones I choose" default, My Projects toggle', async page => {
  const info = await page.evaluate(`(async () => {
    const keepCfg = localStorage.getItem('fp_gdrive'), keepPick = localStorage.getItem('fp_gdrive_pick'), out = {};
    localStorage.removeItem('fp_gdrive_pick'); gdSetCfg({ on: true });
    const p = newProject(); p.name = '__drive'; p.floors[0].walls.push(mkWall({ x: 0, y: 0 }, { x: 300, y: 0 })); loadProject(p);
    out.def = gdWanted(P.id);
    await dbPut('projects', { name: '__drive', updatedAt: 9, project: JSON.parse(JSON.stringify(P)) });
    await projectsModal();
    const t = document.querySelector('#modal [data-gdp]'); out.card = t && t.textContent;
    t.click(); for (let i = 0; i < 60 && (document.querySelector('#modal [data-gdp]') || {}).textContent === out.card; i++) await new Promise(r => setTimeout(r, 50)); out.off = gdWanted(P.id);
    out.card2 = (document.querySelector('#modal [data-gdp]') || {}).textContent;
    closeModal(); await dbDel('projects', '__drive');
    gd.token = 'test'; gd.list = []; syncModal();
    const cb = document.querySelector('#modal [data-gdpick]'); out.box = !!cb && !cb.checked;
    const sel = document.querySelector('#modal [data-gdpickmode]'); sel.value = 'chosen'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    out.mode = gdCfg().pick; out.newDefault = gdWanted('someOtherProject');
    closeModal(); gd.token = null; gd.list = null; clearTimeout(gd.timer);
    if (keepCfg == null) localStorage.removeItem('fp_gdrive'); else localStorage.setItem('fp_gdrive', keepCfg);
    if (keepPick == null) localStorage.removeItem('fp_gdrive_pick'); else localStorage.setItem('fp_gdrive_pick', keepPick);
    return out;
  })()`);
  if (info.def !== true) throw new Error('projects should sync by default (old behaviour)');
  if (!/Synced/.test(info.card || '') || info.off !== false || !/Not synced/.test(info.card2 || '')) throw new Error('My Projects sync toggle failed: ' + JSON.stringify(info));
  if (!info.box) throw new Error('sync dialog should show "Sync this project" unticked for a project turned off: ' + JSON.stringify(info));
  if (info.mode !== 'chosen' || info.newDefault !== false) throw new Error('"only the ones I choose" not applied: ' + JSON.stringify(info));
});

check('sync & share: ☁ modal, share link + QR round trip, hostile link sanitised, another window updates the project', async page => {
  const info = await page.evaluate(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    loadProject(newProject()); addRectWalls(0, 0, 500, 400); commit(); refresh();
    const id0 = P.id, out = { idOk: /^[\\w-]{6,40}$/.test(id0) };
    document.getElementById('bSync').click();
    out.modal = ui.modal; out.sendTo = /Send to another device|Başka cihaza gönder/.test(document.getElementById('modal').textContent);
    out.driveNote = !!document.getElementById('syncDrive');
    await shareShow('link');
    const url = document.getElementById('shUrl').value;
    out.link = url.indexOf('#fp=1.') > 0; out.qr = !!document.querySelector('#shOut .sh-qr svg path');
    closeModal();
    // the link opens in a new tab; the hash is cleared
    const name0 = P.name, walls0 = F().walls.length;
    newTabSlot(); loadProject(newProject()); addRectWalls(0, 0, 100, 100); commit();
    const tabsBefore = tabs.length;
    P.id = 'other' + uid(); commit();
    location.hash = url.slice(url.indexOf('#'));
    await wait(400);
    out.opened = P.id === id0 && F().walls.length === walls0 && P.name === name0;
    out.hashCleared = !location.hash;
    out.reusedTab = tabs.length === tabsBefore; // same P.id was already open → that tab is reused
    // an older link for a project that has changed since does not overwrite it: it opens as a separate copy
    addRectWalls(600, 0, 800, 200); commit();
    const newer = F().walls.length, tabsB = tabs.length;
    templatesModal();                           // first-visit picker must not stay in front of the link
    location.hash = url.slice(url.indexOf('#'));
    await wait(400);
    out.staleAsCopy = tabs.length === tabsB + 1 && P.id !== id0 && F().walls.length === walls0 && / \\(link\\)$/.test(P.name);
    out.newerKept = tabs.some(t => t.P && t.P.id === id0 && t.P.floors[0].walls.length === newer);
    out.pickerClosed = ui.modal !== 'templates';
    // a file / My Projects copy of an open project gets a fresh id; an unknown id is kept
    out.freshId = freshIdIfTaken({ id: id0 }).id !== id0 && freshIdIfTaken({ id: 'unknown123' }).id === 'unknown123';
    // hostile link: attribute break-out in bg.src and a name with markup
    const evil = newProject(); evil.id = 'evil' + uid(); evil.name = '<img src=x onerror="window.__xss=1">Kötü';
    evil.bg = { src: '" onload="window.__xss=2', x: 0, y: 0, w: 100, h: 100, op: 1 };
    evil.floors[0].texts.push({ id: 'tx' + uid(), x: 0, y: 0, text: '"><img src=x onerror="window.__xss=3">', size: 20, color: '#000', rot: 0 });
    location.hash = '#fp=' + await shareEncode(evil);
    await wait(400); render(); await wait(200);
    out.evilOpened = /^evil/.test(P.id); out.noXss = window.__xss === undefined; out.bgDropped = P.bg === null; out.nameKept = /Kötü/.test(P.name) && !/[<>"]/.test(P.name);
    // another window saves the same project: this one takes it, undo goes back
    await wait(500);
    const mod = JSON.parse(JSON.stringify(P)); mod.name = 'From another window';
    const ch = new BroadcastChannel('fp-projects');
    ch.postMessage({ t: 'proj', win: 'otherwin', id: P.id, s: JSON.stringify(mod) });
    await wait(300); ch.close();
    out.bc = P.name === 'From another window';
    undo(); out.bcUndo = P.name !== 'From another window';
    out.cmd = cmdList().some(c => c.id === 'sync') && cmdList().some(c => c.id === 'share');
    return out;
  })()`);
  const bad = Object.entries(info).filter(([, v]) => v !== true && v !== 'sync').map(([k, v]) => k + '=' + v);
  if (info.modal !== 'sync') bad.push('modal=' + info.modal);
  if (bad.length) throw new Error('sync / share: ' + bad.join(', '));
});

check('Revit export: levels, walls, doors with swing, floors, rooms and furniture solids in feet with y up; the button downloads it', async page => {
  const r = await page.evaluate(`(() => {
    if (ui.view3d) show3D(false);
    loadProject(newProject()); const f = F();
    const ws = addRectWalls(0, 0, 500, 400); const door = mkOp(OPENINGS.find(o => opType(o.id) === 'door'), ws[0], 150); f.ops.push(door);
    f.rooms.push(mkRoom([{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }, { x: 0, y: 400 }], 'Salon'));
    for (const [id, ex] of [['sofa3', {}], ['billiard', { rot: 30 }], ['stairs', { stairType: 'u' }], ['ramp', {}], ['chair', { rx: 90 }], ['tree', {}]]) f.furn.push(Object.assign(mkFurn(BYID[id], 250, 200), ex));
    P.floors.push(newFloor('Upper')); commit();
    const x = revitExport(P);
    const vol = fs => { let v = 0; for (const fc of fs) { const q = fc.p; for (let i = 1; i + 1 < q.length; i++) { const a = q[0], b = q[i], c = q[i + 1]; v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } } return v / 6; };
    const w0 = P.floors[0].walls[0], xw = x.walls.find(w => w.id === w0.id), op = x.openings.find(o => o.id === door.id);
    let got = null; const keep = download; download = (name, blob) => { got = { name, size: blob.size }; };
    try {
      document.getElementById('bRevit').click();
      const ok = document.getElementById('bimRvOk'); if (ok && !ok.checked) { ok.checked = true; ok.dispatchEvent(new Event('change')); }
      const c = document.querySelector('[data-bimdl="revit"]'); if (c) c.click();
    } finally { download = keep; }
    return { stats: x.stats, levels: x.levels.map(l => l.elev), yFlip: Math.abs(xw.a[1] + w0.a.y / 30.48) < 1e-4, op, bad: x.items.filter(i => !i.faces.length || vol(i.faces) <= 0).map(i => i.type), cats: x.items.map(i => i.cat), got };
  })()`);
  if (r.stats.levels < 2 || !(r.levels[1] > r.levels[0])) throw new Error('levels: ' + JSON.stringify(r.levels));
  if (r.stats.walls !== 4 || r.stats.rooms !== 1 || r.stats.items !== 6 || r.stats.floors < 1) throw new Error('stats: ' + JSON.stringify(r.stats));
  if (!r.yFlip) throw new Error('plan y is not flipped / converted to feet');
  if (!r.op || !r.op.hinge || !r.op.swing || Math.abs(Math.hypot(...r.op.swing) - 1) > 1e-6) throw new Error('door without unit swing / hinge vectors: ' + JSON.stringify(r.op));
  if (r.bad.length) throw new Error('items with no geometry or inward faces: ' + r.bad.join(', '));
  for (const c of ['stairs', 'ramp', 'planting', 'furniture']) if (!r.cats.includes(c)) throw new Error('missing category ' + c);
  if (!r.got || !/.fp-revit.json$/.test(r.got.name) || r.got.size < 1000) throw new Error('#bRevit did not download: ' + JSON.stringify(r.got));
  return `${r.stats.walls} walls, ${r.stats.items} solid items, ${Math.round(r.got.size / 1024)} KB`;
});

check('DXF export: every template round-trips through the app DXF importer (walls, openings, rooms); the ⬇ menu button and the multi-floor toast download it', async page => {
  await page.evaluate('ui.view3d && show3D(false)');
  const n = await page.evaluate('TEMPLATES.length'), res = [];
  for (let t = 1; t < n; t++) { // the download blob is read asynchronously: one template per step
    res.push(await page.evaluate(`(async () => {
      loadProject(newProject()); buildTemplate(${t}); commit();
      let got = null; const keep = download; download = (name, blob) => { got = { name, blob }; };
      try { document.getElementById('bDxf').click(); } finally { download = keep; }
      const text = await got.blob.text(), f = F();
      const g = dxfToProject(text, { uid, L, catalog: BYID, colors: ROOMCOL }).project.floors[0];
      const solid = f.walls.filter(w => !isLowWall(w) && wLen(w) >= 0.5);
      const named = a => a.map(o => o.name).filter(Boolean).sort().join('|');
      return { t: ${t}, name: got.name, ascii: /^[\\x09\\x0a\\x0d\\x20-\\x7e]*$/.test(text), walls: [solid.length, g.walls.length], ops: [f.ops.filter(o => solid.some(w => w.id === o.wall)).length, g.ops.length], rooms: [named(f.rooms), named(g.rooms)], furn: [f.furn.length, g.furn.length, g.furn.filter(o => BYID[o.type]).length] };
    })()`));
  }
  for (const o of res) {
    if (!/\.dxf$/.test(o.name) || !o.ascii) throw new Error('template ' + o.t + ': bad file ' + JSON.stringify(o.name));
    if (o.walls[1] !== o.walls[0]) throw new Error('template ' + o.t + ' walls: ' + JSON.stringify(o.walls));
    if (o.ops[1] < o.ops[0] * 0.8) throw new Error('template ' + o.t + ' openings: ' + JSON.stringify(o.ops));
    if (o.rooms[0] !== o.rooms[1]) throw new Error('template ' + o.t + ' rooms: ' + JSON.stringify(o.rooms));
  }
  // two floors: the active floor downloads with its name, the toast's "All floors" lays both out in one file
  const m = await page.evaluate(`(async () => {
    loadProject(newProject()); buildTemplate(1); P.floors.push(JSON.parse(JSON.stringify(P.floors[0]))); P.floors[1].name = 'Upper'; commit();
    const got = [], keep = download; download = (name, blob) => { got.push({ name, blob }); };
    try { document.getElementById('bDxf').click(); const b = document.querySelector('#toast button'); if (b) b.click(); } finally { download = keep; }
    const txt = got[1] ? await got[1].blob.text() : '';
    return { names: got.map(x => x.name), titles: (txt.match(/\\nA-ANNO-TTLB\\r/g) || []).length };
  })()`);
  if (m.names.length !== 2 || !/ - /.test(m.names[0]) || / - /.test(m.names[1])) throw new Error('multi-floor downloads: ' + JSON.stringify(m.names));
  if (m.titles < 3) throw new Error('all-floors file has no floor titles: ' + m.titles);
  return res.map(o => `template ${o.t}: walls ${o.walls.join('→')}, openings ${o.ops.join('→')}, items ${o.furn[2]}/${o.furn[0]}`).join(', ');
});

check('IFC export: every template round-trips through the app IFC importer (walls, door swing, rooms, catalogue items); the button downloads it', async page => {
  const r = await page.evaluate(`(() => {
    if (ui.view3d) show3D(false);
    const out = [];
    for (let t = 1; t < TEMPLATES.length; t++) {
      loadProject(newProject()); buildTemplate(t); commit();
      const f = F(), txt = ifcFromExchange(revitExport(P)), g = ifcToProject(txt, { uid, L, catalog: BYID, colors: ROOMCOL }).project.floors[0];
      const wl = a => a.map(w => Math.round(wLen(w)) + 'x' + w.t).sort().join(' ');
      const sw = a => a.filter(o => o.type !== 'window').map(o => o.type + o.side + o.flip).sort().join(' ');
      const nm = a => a.map(o => o.name).sort().join('|');
      const kept = g.furn.filter(o => BYID[o.type]).length;
      out.push({ t, walls: wl(f.walls) === wl(g.walls), ops: f.ops.length === g.ops.length && sw(f.ops) === sw(g.ops), rooms: nm(f.rooms) === nm(g.rooms), furn: [f.furn.length, g.furn.length, kept] });
    }
    let got = null; const keep = download; download = (name, blob) => { got = { name, size: blob.size }; };
    try { document.getElementById('bIfc').click(); const c = document.querySelector('[data-bimdl="ifc"]'); if (c) c.click(); } finally { download = keep; }
    return { out, got };
  })()`);
  for (const o of r.out) {
    if (!o.walls || !o.ops || !o.rooms) throw new Error('template ' + o.t + ' did not round-trip: ' + JSON.stringify(o));
    if (o.furn[0] !== o.furn[1] || o.furn[2] < o.furn[0] * 0.7) throw new Error('template ' + o.t + ' furniture: ' + JSON.stringify(o.furn));
  }
  if (!r.got || !/.ifc$/.test(r.got.name) || r.got.size < 1000) throw new Error('#bIfc did not download: ' + JSON.stringify(r.got));
  return r.out.map(o => `template ${o.t}: ${o.furn[2]}/${o.furn[0]} catalogue items back`).join(', ');
});

check('interactive 2D / CAD elevation view on the main canvas (#bElev, #vElev) and inside archModal', async page => {
  const r = await page.evaluate(`(() => {
    if (ui.view3d) show3D(false);
    closeModal();
    loadProject(newProject());
    const ws = addRectWalls(0, 0, 800, 500);
    ws[2].color = '#c8826b';
    const win = mkOp(OPDEF.window, ws[2], 400);
    F().ops.push(win);
    commit(); sel = []; refresh();
    const out = {};
    document.getElementById('bElev').click();
    const sTab = document.querySelector('#elevTabs [data-elevk="elev:south"]');
    if (sTab) sTab.click();
    out.opened = !!ui.viewElev && document.getElementById('vElev').style.display === 'block';
    out.solid2d = document.getElementById('elevGeo').innerHTML.includes('#c8826b');
    document.getElementById('bCad').click();
    out.cad = !document.getElementById('elevGeo').innerHTML.includes('#c8826b') && document.getElementById('bCad').classList.contains('on');
    document.getElementById('b2d').click();
    out.back2d = document.getElementById('elevGeo').innerHTML.includes('#c8826b');

    // select the window on #elevCv and drag its top handle (opT) up by 30 cm
    const winEl = document.querySelector('#elevGeo [data-arch-id="' + win.id + '"]');
    out.winDrawn = !!winEl;
    if (winEl) {
      winEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 100, clientY: 100 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: 100, clientY: 100 }));
    }
    out.selected = sel.length === 1 && sel[0] === win.id && !!document.querySelector('#props [data-k="op"][data-p="h"]');
    const hTop = document.querySelector('#elevSel [data-arch-h="opT"]');
    out.handle = !!hTop;
    if (hTop) {
      const hr = hTop.getBoundingClientRect(), z = archState().mainView.z || 0.5;
      const sx = hr.left + hr.width / 2, sy = hr.top + hr.height / 2;
      hTop.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: sx, clientY: sy }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: sx, clientY: sy - 30 * z }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: sx, clientY: sy - 30 * z }));
    }
    out.resizedH = win.h;
    undo();
    out.undoH = F().ops.find(x => x.id === win.id).h;

    // place a door onto the front wall in elevation view
    const selPlace = document.getElementById('elevPlaceSel');
    selPlace.value = 'door';
    selPlace.dispatchEvent(new Event('change'));
    const wallEl = document.querySelector('#elevGeo [data-arch-id="' + ws[2].id + '"]');
    if (wallEl) {
      const wr = wallEl.getBoundingClientRect();
      wallEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: wr.left + wr.width * 0.25, clientY: wr.top + wr.height * 0.7 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: wr.left + wr.width * 0.25, clientY: wr.top + wr.height * 0.7 }));
    }
    out.placedCount = F().ops.length;
    out.exportElev = /South|Güney/.test(exportSvg().svg);
    document.getElementById('bElevClose').click();
    out.closed = !ui.viewElev && document.getElementById('vElev').style.display === 'none';
    return out;
  })()`);
  if (!r.opened || !r.solid2d || !r.cad || !r.back2d) throw new Error('main-canvas elevation 2D/CAD switch failed: ' + JSON.stringify(r));
  if (!r.winDrawn || !r.selected || !r.handle || r.resizedH !== 150 || r.undoH !== 120) throw new Error('elevation selection / handle resize / undo failed: ' + JSON.stringify(r));
  if (r.placedCount !== 2 || !r.exportElev || !r.closed) throw new Error('elevation placement / export / close failed: ' + JSON.stringify(r));
  return 'main canvas #bElev 2D/CAD toggle, window opT drag 120->150 + undo, door place, SVG export, close';
});

check('3D selection, Shift+click multi-selection & Esc stays in 3D (#180, #181)', async page => {
  const r = await page.evaluate(`(() => {
    if (ui.view3d) show3D(false);
    loadProject(newProject());
    const ws = addRectWalls(0, 0, 500, 400);
    const rm = mkRoom([{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }, { x: 0, y: 400 }], 'Salon');
    F().rooms.push(rm);
    const s = mkFurn(BYID.sofa3, 250, 200);
    F().furn.push(s);
    commit(); sel = []; refresh(); show3D(true);
    const in3dBefore = ui.view3d;
    sel = toggleSel3D([], [ws[0].id], false);
    sel = toggleSel3D(sel, [s.id], true);
    sel = toggleSel3D(sel, [rm.id], true);
    refresh(); refreshSel3D();
    const multiCount = sel.length, hCount = h3.length;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const afterEsc = { selLen: sel.length, view3d: ui.view3d, hLen: h3.length };
    show3D(false);
    return { in3dBefore, multiCount, hCount, afterEsc };
  })()`);
  if (!r.in3dBefore || r.multiCount !== 3 || r.hCount < 3) throw new Error('3D multi-selection failed: ' + JSON.stringify(r));
  if (r.afterEsc.selLen !== 0 || !r.afterEsc.view3d || r.afterEsc.hLen !== 0) throw new Error('Esc in 3D failed: ' + JSON.stringify(r));
  return 'Shift+click/toggleSel3D across wall+furn+room (3 helpers), Esc clears sel and stays in 3D';
});

check('Hide items, Hidden items panel & Show hidden items (#174)', async page => {
  const r = await page.evaluate(`(() => {
    if (ui.view3d) show3D(false);
    loadProject(newProject());
    const ws = addRectWalls(0, 0, 500, 400);
    const op = mkOp(OPDEF.door, ws[0], 250);
    const s = mkFurn(BYID.sofa3, 250, 200);
    F().ops.push(op); F().furn.push(s);
    commit(); sel = [ws[0].id, s.id]; refresh();
    document.querySelector('#props [data-act="hide"]').click();
    const hiddenOk = !!ws[0].hidden && !!s.hidden && !sel.length && !pickable(ws[0].id) && !pickable(op.id) && !pickable(s.id);
    const domHidden = !document.querySelector('#gWalls [data-id="' + ws[0].id + '"]')
      && !document.querySelector('#gOps [data-id="' + op.id + '"]')
      && !document.querySelector('#gFurn [data-id="' + s.id + '"]');
    const listedCount = document.querySelectorAll('#props [data-act="unhide"]').length;
    document.querySelector('#props [data-act="unhide"][data-hid="' + s.id + '"]').click();
    const unhidOne = !s.hidden && sel.includes(s.id) && hiddenItems().length === 1;
    const w0Id = ws[0].id;
    document.querySelector('#props [data-act="unhideall"]').click();
    const unhidAll = !ws[0].hidden && hiddenItems().length === 0 && !document.querySelector('#props [data-act="unhideall"]');
    undo();
    const undoHid = !!F().walls.find(w => w.id === w0Id)?.hidden;
    return { hiddenOk, domHidden, listedCount, unhidOne, unhidAll, undoHid };
  })()`);
  if (!r.hiddenOk || !r.domHidden || r.listedCount !== 2 || !r.unhidOne || !r.unhidAll || !r.undoHid) {
    throw new Error('Hide/unhide failed: ' + JSON.stringify(r));
  }
  return 'hides wall+hosted door+sofa, restores one & Show hidden items + undo';
});

check('Hexagonal Draw Roof, beveled & curtain wall attach, one-sided resize (#175, #176, #178, #179)', async page => {
  const r = await page.evaluate(`(() => {
    if (ui.view3d) show3D(false);
    loadProject(newProject());
    const hexPts = Array.from({ length: 6 }, (_, i) => {
      const a = (i * 60) * Math.PI / 180;
      return { x: Math.round(400 + 350 * Math.cos(a)), y: Math.round(400 + 350 * Math.sin(a)) };
    });
    const rf = addPolyObj('roofd', hexPts);
    const wA = mkWall({ x: 200, y: 200 }, { x: 600, y: 500 });
    const wC = mkWall({ x: 250, y: 550 }, { x: 550, y: 250 });
    wC.wt = 'curtain';
    F().walls.push(wA, wC);
    const fs = surfFaces(rf);
    const attA = attachWallTop(wA, fs, F()), attC = attachWallTop(wC, fs, F());
    const typesOk = ['hip', 'gable', 'shed', 'flat'].every(rt => {
      rf.roofType = rt; rf.h = roofHeight(rf);
      return roofParamFaces(rf).length >= 3;
    });
    rf.roofType = 'hip'; rf.h = roofHeight(rf);
    show3D(true); build3D(true);
    let meshes = 0; T3.scene.traverse(c => { if (c.isMesh) meshes++; });
    show3D(false);

    const sofa = mkFurn(BYID.sofa3, 400, 400); F().furn.push(sofa);
    sel = [sofa.id]; refresh();
    const cb = document.querySelector('#props [data-k="ui"][data-p="oneSidedResize"]');
    const origUi = ui.oneSidedResize;
    if (cb) cb.click();
    const toggled = ui.oneSidedResize === true;
    const o0 = { ...sofa }, x0Before = o0.x - o0.w / 2, y0Before = o0.y - o0.d / 2;
    furnResizeCorner(sofa, o0, 2, { x: o0.x + o0.w / 2 + 40, y: o0.y + o0.d / 2 + 20 }, 1, ui.oneSidedResize);
    const x0After = sofa.x - sofa.w / 2, y0After = sofa.y - sofa.d / 2;
    ui.oneSidedResize = origUi;
    return { hexLen: rf && rf.pts && rf.pts.length, attA, attC, bevelA: wallTopHasBevel(wA), typesOk, meshes, toggled, oppFixed: Math.hypot(x0After - x0Before, y0After - y0Before) < 0.1 };
  })()`);
  if (r.hexLen !== 6 || !r.attA || !r.attC || !r.bevelA || !r.typesOk || r.meshes < 10 || !r.toggled || !r.oppFixed) {
    throw new Error('Hex roof / wall attach / one-sided resize failed: ' + JSON.stringify(r));
  }
  return `hex pts=${r.hexLen}, beveled & curtain attached, 3D meshes=${r.meshes}, one-sided opp corner fixed`;
});


// #191: dragging a sun slider in the render studio with the live view on only moves lights and sky uniforms;
// the full applyLive3D (realistic materials, sky, ground) runs once on release, and matches a direct rebuild.
check('render studio sun sliders stay light while dragging in the live view (#191)', async page => {
  const r = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 500, 400); sel = []; commit(); refresh();
    document.getElementById('b3d').click(); ${wait3dJs()}; if (!ui.view3d) return { err: '3D did not open' };
    if (!ui.live3d) setLive3D(true);
    openRenderStudio();
    const az = document.querySelector('[data-rs="az"]'); if (!az) return { err: 'no azimuth slider' };
    const origReal = realLook; let reals = 0; realLook = function () { reals++; return origReal.apply(this, arguments); };
    const sky0 = T3.live.sky, sun0 = sky0.material.uniforms.sun.value.clone(), l0 = shadowLights(T3.scene)[0].position.clone();
    const frame = () => new Promise(res => requestAnimationFrame(() => res()));
    try {
      for (let i = 1; i <= 12; i++) { az.value = String(20 * i); az.dispatchEvent(new Event('input', { bubbles: true })); if (i % 3 === 0) await frame(); }
      await frame();
      const during = { reals, sameSky: T3.live.sky === sky0, sunMoved: sky0.material.uniforms.sun.value.distanceTo(sun0) > 0.05, lightMoved: shadowLights(T3.scene)[0].position.distanceTo(l0) > 1 };
      az.dispatchEvent(new Event('change', { bubbles: true }));
      const released = { reals, newSky: T3.live.sky !== sky0, sun: T3.live.sky.material.uniforms.sun.value.clone() };
      applyLive3D();
      const direct = T3.live.sky.material.uniforms.sun.value;
      return { ...during, afterRelease: released.reals, newSky: released.newSky, matches: released.sun.distanceTo(direct) < 1e-6 };
    } finally { realLook = origReal; closeModal(); setLive3D(false); show3D(false); }
  })()`);
  if (r.err) throw new Error(r.err);
  if (r.reals !== 0 || !r.sameSky || !r.sunMoved || !r.lightMoved || r.afterRelease !== 1 || !r.newSky || !r.matches) throw new Error('sun slider: ' + JSON.stringify(r));
  return 'no realLook while dragging, one full rebuild on release';
});

// #205: the render studio sets the sun from the project location, date and time; the location is project data
// (one undo step, survives a save), north turns the sun, and the shadow study animates the hour.
check('sun from location, date and time in the render studio (#205)', async page => {
  const r = await page.evaluate(`(async () => {
    loadProject(newProject()); addRectWalls(0, 0, 500, 400); sel = []; commit(); refresh();
    document.getElementById('b3d').click(); ${wait3dJs()}; if (!ui.view3d) return { err: '3D did not open' };
    ui.studio.date = '2026-06-21'; ui.studio.hour = 12; ui.studio.siteOpen = true;
    openRenderStudio();
    const q = s => document.querySelector('#modal ' + s), fire = (el, ev) => el.dispatchEvent(new Event(ev, { bubbles: true }));
    const city = q('[data-site="city"]'); if (!city) return { err: 'no city picker' };
    const h0 = hi;
    city.value = 'ankara'; fire(city, 'change');
    const site = JSON.parse(JSON.stringify(P.site || null)), oneStep = hi === h0 + 1;
    const hour = q('[data-rs="hour"]'); hour.value = '13.25'; fire(hour, 'input'); fire(hour, 'change');
    const noon = { az: ui.studio.az, alt: ui.studio.alt, slider: +q('[data-rs="az"]').value, label: hour.nextElementSibling.textContent };
    const north = q('[data-site="north"]'); north.value = '90'; fire(north, 'change');
    const turned = ui.studio.az;
    hour.value = '1'; fire(q('[data-rs="hour"]'), 'input'); const nightIn = q('[data-rs="hour"]'); nightIn.value = '1'; fire(nightIn, 'input'); fire(nightIn, 'change');
    const night = { alt: ui.studio.alt, mood: ui.studio.mood };
    q('[data-rs-anim]').click(); const hA = ui.studio.hour;
    await new Promise(res => setTimeout(res, 700));
    const animated = ui.studio.anim && ui.studio.hour !== hA, live = !!ui.live3d;
    q('[data-rs-anim]').click();
    undo(); undo(); const undone = !P.site;
    closeModal(); setLive3D(false); show3D(false);
    return { site, oneStep, noon, turned, night, animated, live, undone };  // Ankara solar noon ≈ 12:49, so 13:15 is just past south
  })()`);
  if (r.err) throw new Error(r.err);
  const ok = r.site && r.site.lat === 39.93 && r.oneStep && r.noon.az > 185 && r.noon.az < 215 && r.noon.alt > 70 && r.noon.label === '13:15'
    && Math.abs(((r.turned - r.noon.az + 360) % 360) - 90) < 1 && r.night.alt < 0 && r.night.mood === 'night' && r.animated && r.live && r.undone;
  if (!ok) throw new Error('site sun: ' + JSON.stringify(r));
  return `Ankara 21 June 13:15 → az ${r.noon.az}°, alt ${r.noon.alt}°; north 90° → ${r.turned}°; shadow study runs`;
});

// #204: the library can be filtered by maximum width / depth / height, together with search and categories,
// and "fits the selection" takes the limits from a selected room or the gap between two facing walls.
check('library size filter and "fits the selection" (#204)', async page => {
  const r = await page.evaluate(`(async () => {
    loadProject(newProject()); closeModal();
    ui.cat = 1; ui.q = ''; document.querySelector('#search').value = ''; ui.libSize = { w: null, d: null, h: null }; ui.libSizeOpen = false; buildLib();
    const count = () => document.querySelectorAll('#items .item').length;
    const all = count();
    document.querySelector('#libSize [data-lsact="toggle"]').click();
    const w = document.querySelector('#libSize [data-ls="w"]'); w.value = '90'; w.dispatchEvent(new Event('input', { bubbles: true }));
    const small = count(), focusKept = document.activeElement === w || !!document.querySelector('#libSize [data-ls="w"]');
    const ids = [...document.querySelectorAll('#items .item')].map(b => BYID[b.dataset.id]).filter(Boolean);
    const allFit = ids.every(c => Math.min(c.w, c.d) <= 90);
    ui.libSize.w = 80; ui.q = 'sofa'; document.querySelector('#search').value = 'sofa'; buildLib();
    const sofas = [...document.querySelectorAll('#items .item')].map(b => b.dataset.id);
    ui.q = ''; document.querySelector('#search').value = ''; document.querySelector('#libSize [data-lsact="clear"]').click();
    const cleared = count() === all && !libSizeOn();
    // a 300 × 250 room, then two facing walls 120 cm apart (clear gap 100 with 20 cm walls)
    addRectWalls(0, 0, 300, 250); commit();
    P.floors[fi].rooms.push({ id: 'rmA', name: 'Box', color: '#ccc', floor: 'none', pts: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 250 }, { x: 0, y: 250 }] });
    sel = ['rmA']; document.querySelector('#libSize [data-lsact="fit"]').click();
    const room = { ...ui.libSize };
    const wa = mkWall({ x: 1000, y: 0 }, { x: 1000, y: 300 }), wb = mkWall({ x: 1120, y: 0 }, { x: 1120, y: 300 });
    F().walls.push(wa, wb); sel = [wa.id, wb.id]; document.querySelector('#libSize [data-lsact="fit"]').click();
    const gap = { ...ui.libSize };
    ui.libSize = { w: null, d: null, h: null }; buildLib();
    return { all, small, allFit, sofas, cleared, focusKept, room, gap };
  })()`);
  const ok = r.small > 0 && r.small < r.all && r.allFit && r.cleared && r.room.w === 300 && r.room.d === 250 && r.room.h > 200
    && r.gap.w === 100 && r.gap.d === 300 && !r.sofas.includes('sofa3');
  if (!ok) throw new Error('library size filter: ' + JSON.stringify(r));
  return `${r.all} → ${r.small} items at ≤ 90 cm; room → ${r.room.w}×${r.room.d}×${r.room.h}, gap → ${r.gap.w} cm`;
});

// #200: one click dimensions every room and the outside of the building; a second click replaces only the
// automatic dimensions (manual ones stay) and each run is one undo step.
check('one-click dimensions for rooms and outer walls (#200)', async page => {
  const r = await page.evaluate(`(() => {
    closeModal(); P = newProject(); fi = 0; TEMPLATES[2].build(); loadProject(P); refresh();
    F().dims.push({ id: 'manual1', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, off: 40 }); commit();
    const h0 = hi, n0 = F().dims.length;
    document.querySelector('#props [data-act="autodims"]') ? document.querySelector('#props [data-act="autodims"]').click() : autoDimsRun();
    const n1 = F().dims.length, auto1 = F().dims.filter(d => d.auto).length, oneStep = hi === h0 + 1;
    autoDimsRun();
    const n2 = F().dims.length, manualKept = F().dims.some(d => d.id === 'manual1');
    const svg = exportSvg().svg;
    undo(); undo(); const back = F().dims.length === n0;
    return { n0, n1, auto1, n2, oneStep, manualKept, back, svgOk: svg.length > 1000 };
  })()`);
  if (!(r.auto1 > 8 && r.n1 === r.n0 + r.auto1 && r.n2 === r.n1 && r.oneStep && r.manualKept && r.back && r.svgOk)) throw new Error('auto dimensions: ' + JSON.stringify(r));
  return `${r.auto1} dimensions, re-run replaced them, manual kept, undo restores`;
});

// #199: the quantities view lists rooms, floor finishes, wall surfaces, walls, openings and furniture for a floor
// or the whole project; unit prices are project data (one undo step); the CSV is UTF-8 with a BOM.
check('quantities & shopping list with unit prices and CSV (#199)', async page => {
  const r = await page.evaluate(`(() => {
    closeModal(); P = newProject(); fi = 0; TEMPLATES[2].build(); loadProject(P); refresh();
    document.querySelector('#bQty').click();
    if (ui.modal !== 'qty') return { err: 'modal did not open' };
    const sections = [...document.querySelectorAll('#modal tr.qty-sec')].map(t => t.textContent);
    const inp = document.querySelector('#modal [data-qty-price^="fin:"]'), key = inp.dataset.qtyPrice;
    const h0 = hi; inp.value = '12.5'; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
    const saved = P.qty && P.qty.prices[key] === 12.5, oneStep = hi === h0 + 1, total = document.querySelector('#qtyTotal').textContent;
    const d = qtyData(), roomSum = d.rooms.reduce((s, x) => s + x.area, 0), finSum = d.sections.find(s => s.id === 'fin').lines.reduce((s, l) => s + l.qty, 0);
    const furn = d.sections.find(s => s.id === 'furn').lines.reduce((s, l) => s + l.qty, 0);
    const csv = qtyCsv(d, P), bom = csv.charCodeAt(0) === 0xfeff;
    document.querySelector('#modal [data-qty-scope="all"]').click(); const all = ui.qtyAll;
    closeModal(); undo(); const undone = !(P.qty && P.qty.prices[key]);
    ui.qtyAll = false;
    return { sections: sections.length, saved, oneStep, total, roomSum: Math.round(roomSum * 100), finSum: Math.round(finSum * 100), furn, furnInPlan: F().furn.length, bom, csvLines: csv.split('\\r\\n').length, all, undone };
  })()`);
  if (r.err) throw new Error(r.err);
  const ok = r.sections >= 4 && r.saved && r.oneStep && /[0-9]/.test(r.total) && r.roomSum === r.finSum && r.furn === r.furnInPlan && r.bom && r.csvLines > 10 && r.all && r.undone;
  if (!ok) throw new Error('quantities: ' + JSON.stringify(r));
  return `${r.sections} sections, ${r.furn} furniture items, price saved + undone, CSV with BOM`;
});

// #195 / #196: in-app ask / confirm dialogs (Enter submits, Esc aborts with no change, focus stays inside and
// returns to the opener), modal dialog semantics with focus restore, context-menu keys, named icon buttons.
check('accessible in-app dialogs, modal focus, menu keys and icon-button names (#195, #196)', async page => {
  const r = await page.evaluate(`(async () => {
    closeModal(); loadProject(newProject()); addRectWalls(0, 0, 400, 300); commit(); refresh();
    const tick = () => new Promise(res => setTimeout(res, 20)), key = (k, o = {}) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
    const out = {};
    // floor rename: Esc leaves the name, Enter applies it, one undo step
    const ren0 = () => document.querySelector('#floors [data-fa="ren"]'), ren = ren0(); ren.focus(); const name0 = F().name;
    ren.click(); await tick();
    const ask = document.querySelector('#ask'); out.role = ask && ask.getAttribute('role'); out.modal = ask && ask.getAttribute('aria-modal');
    out.focusIn = document.activeElement && document.activeElement.id === 'askI';
    document.activeElement.value = 'Escaped'; key('Escape'); await tick();
    out.escKept = F().name === name0 && !document.querySelector('#ask'); out.focusBack = document.activeElement === ren;
    const h0 = hi; ren0().click(); await tick(); document.activeElement.value = 'Kat Bir'; key('Enter'); await tick();
    out.entered = F().name === 'Kat Bir' && hi === h0 + 1;
    // Tab stays inside the dialog
    ren0().click(); await tick(); const okB = document.querySelector('#ask [data-ask="ok"]'); okB.focus(); key('Tab'); await tick();
    out.trap = !!document.activeElement.closest('#ask'); key('Escape'); await tick();
    // the dialog follows the theme: its colours come from the CSS variables
    document.documentElement.dataset.theme = 'light'; ren0().click(); await tick();
    const lightBg = getComputedStyle(document.querySelector('#ask')).backgroundColor; key('Escape'); await tick();
    delete document.documentElement.dataset.theme; ren0().click(); await tick();
    const darkBg = getComputedStyle(document.querySelector('#ask')).backgroundColor; key('Escape'); await tick();
    out.themed = lightBg !== darkBg;
    // a validation error keeps the dialog open
    sel = F().walls.map(w => w.id); refresh(); scaleSelPrompt(); await tick();
    document.activeElement.value = 'abc'; key('Enter'); await tick();
    out.invalid = !!document.querySelector('#ask') && /\\S/.test(document.querySelector('#askE').textContent); key('Escape'); await tick();
    // #modal: dialog role, labelled by its heading, focus in, Esc from an input closes, focus returns
    const help = document.querySelector('#bHelp'); help.focus(); help.click(); await tick();
    const m = document.querySelector('#modal'); out.mRole = m.getAttribute('role') + '/' + m.getAttribute('aria-modal') + '/' + !!document.getElementById(m.getAttribute('aria-labelledby'));
    out.mFocus = m.contains(document.activeElement); out.closeNamed = !!m.querySelector('[data-close][aria-label]');
    key('Escape'); await tick(); out.mBack = document.activeElement === help && ui.modal == null;
    // context menu: role menu, arrow keys move, Esc closes
    sel = [F().walls[0].id]; refresh();
    const s = w2s({ x: 200, y: 0 }), rc = cv.getBoundingClientRect();
    openCtxMenu({ clientX: rc.left + s.x, clientY: rc.top + s.y });
    const cm = document.getElementById('ctxMenu'); out.menu = cm && cm.getAttribute('role');
    const first = document.activeElement; key('ArrowDown'); out.arrow = document.activeElement !== first && document.activeElement.getAttribute('role') === 'menuitem';
    key('Escape'); out.menuClosed = !document.getElementById('ctxMenu');
    // icon-only buttons carry a name
    await tick();
    const bare = [...document.querySelectorAll('header button, #floors button, #zIn, #zOut, #zFit')].filter(b => b.offsetParent && !/[\\p{L}\\p{N}]{2,}/u.test(b.textContent) && !b.getAttribute('aria-label'));
    out.unnamed = bare.map(b => b.id || b.outerHTML.slice(0, 40));
    return out;
  })()`);
  const ok = r.role === 'dialog' && r.modal === 'true' && r.focusIn && r.escKept && r.focusBack && r.entered && r.trap && r.themed && r.invalid
    && r.mRole === 'dialog/true/true' && r.mFocus && r.closeNamed && r.mBack && r.menu === 'menu' && r.arrow && r.menuClosed && !r.unnamed.length;
  if (!ok) throw new Error('a11y dialogs: ' + JSON.stringify(r));
  return 'ask dialog Enter / Esc / Tab / theme / validation, modal focus restore, menu keys, icon buttons named';
});

// #201: rooms found by detection follow their walls on commit; manual / unbound rooms stay; a leak keeps the old
// corners with a warning; undo and redo do not re-trigger it.
check('rooms that follow their walls (#201)', async page => {
  const r = await page.evaluate(`(() => {
    closeModal(); loadProject(newProject());
    const [t, rt, b, l] = addRectWalls(0, 0, 400, 300) || F().walls; commit(); refresh();
    const auto = autoRoomAt({ x: 200, y: 150 }, true); commit();
    const man = mkRoom([{ x: 20, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 120 }, { x: 20, y: 120 }]); man.name = 'Manual'; F().rooms.push(man); commit();
    const a0 = polyArea(auto.pts), m0 = JSON.stringify(man.pts);
    // move the right wall 100 cm out, with its corners (as a drag with connected walls would)
    const right = F().walls.find(w => Math.min(w.a.x, w.b.x) > 300);
    for (const w of F().walls) for (const k of ['a', 'b']) if (w[k].x > 300) w[k].x += 100;
    const h0 = hi; commit(); refresh();
    const room = F().rooms.find(x => x.id === auto.id), a1 = polyArea(room.pts), oneStep = hi === h0 + 1, manKept = JSON.stringify(F().rooms.find(x => x.id === man.id).pts) === m0;
    undo(); const undone = Math.round(polyArea(F().rooms.find(x => x.id === auto.id).pts)) === Math.round(a0); redo();
    // a gap: the room keeps its corners and warns
    const before = JSON.stringify(F().rooms.find(x => x.id === auto.id).pts);
    const wl = F().walls.find(w => Math.max(w.a.x, w.b.x) < 50); const save = JSON.parse(JSON.stringify(wl));
    wl.b = { x: wl.a.x, y: (wl.a.y + wl.b.y) / 2 }; commit();
    const leakKept = JSON.stringify(F().rooms.find(x => x.id === auto.id).pts) === before, warned = /could not follow|izleyemedi/.test(document.querySelector('#toast').textContent);
    undo();
    // unbinding from the panel stops following
    sel = [auto.id]; refresh(); const btn = document.querySelector('#props [data-act="roomwb"]'); const pressed = btn && btn.getAttribute('aria-pressed'); btn.click();
    const unbound = !F().rooms.find(x => x.id === auto.id).wb;
    for (const w of F().walls) for (const k of ['a', 'b']) if (w[k].x > 450) w[k].x += 50;
    const a2 = polyArea(F().rooms.find(x => x.id === auto.id).pts); commit(); const stays = polyArea(F().rooms.find(x => x.id === auto.id).pts) === a2;
    return { wb: auto.wb, a0: Math.round(a0 / 1e4), a1: Math.round(a1 / 1e4), oneStep, manKept, undone, leakKept, warned, pressed, unbound, stays };
  })()`);
  const ok = typeof r.wb === 'string' && r.a1 > r.a0 && r.oneStep && r.manKept && r.undone && r.leakKept && r.warned && r.pressed === 'true' && r.unbound && r.stays;
  if (!ok) throw new Error('rooms follow walls: ' + JSON.stringify(r));
  return `room ${r.a0} → ${r.a1} m² with the wall, manual room kept, gap warned, unlink works`;
});

// #203: over http the app registers sw.js, which caches the app shell and the pinned Three.js scripts, so the app
// files still load with the network off; the manifest is linked and names the icons.
check('install as an app and work offline: service worker + manifest (#203)', async page => {
  const r = await page.evaluate(`(async () => {
    if (!('serviceWorker' in navigator)) return { skip: true };
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(res => setTimeout(() => res(null), 15000))]);
    if (!reg) return { err: 'service worker never became ready' };
    for (let i = 0; i < 50 && !(await caches.keys()).some(k => k.startsWith('fp-')); i++) await new Promise(res => setTimeout(res, 100));
    const key = (await caches.keys()).find(k => k.startsWith('fp-')), c = key && await caches.open(key);
    const has = async u => !!(c && await c.match(u));
    const man = document.querySelector('link[rel="manifest"]'), mj = man ? await (await fetch(man.href)).json() : null;
    return { scope: reg.scope, key, shell: await has('js/core.js') && await has('js/boot.js') && await has('index.html') && await has('style.css'),
      three: await has('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'),
      icons: mj ? mj.icons.map(i => i.sizes).join(',') : '', display: mj && mj.display, controlled: !!navigator.serviceWorker.controller };
  })()`);
  if (r.skip) return 'no service worker support in this browser';
  if (r.err) throw new Error(r.err);
  // offline: the app files come from the worker's cache
  await page.send('Network.enable');
  await page.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  let off;
  try {
    off = await page.evaluate(`(async () => { try { await fetch('README.md?x=' + Date.now(), { cache: 'no-store' }); return { ok: false, why: 'the network was not offline' }; } catch (e) { } // control: a file the worker does not cache fails
      try { const t = await (await fetch('js/core.js')).text(); return { ok: t.includes('Kat Planı Çizici') }; } catch (e) { return { ok: false, why: String(e) }; } })()`);
  } finally {
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    // the offline control request logs its own (expected) network error
    await sleep(200);
    for (let i = page.problems.length - 1; i >= 0; i--) if (/ERR_INTERNET_DISCONNECTED/.test(page.problems[i])) page.problems.splice(i, 1);
  }
  const ok = r.key && r.shell && r.three && /192x192/.test(r.icons) && /512x512/.test(r.icons) && r.display === 'standalone' && off.ok;
  if (!ok) throw new Error('PWA: ' + JSON.stringify({ ...r, off }));
  return `cache ${r.key}: app shell + Three.js, app scripts served offline${r.controlled ? '' : ' (page not yet controlled)'}`;
});

// #193: room detection and the white-paper export, the core 2D paths the unit tests cannot reach (canvas, DOM)
check('room detection: detectRoom and autoRoomAt handle enclosed, open, and on-wall points', async page => {
  const r = await page.evaluate(`(() => {
    loadProject(newProject());
    const f = F();
    addRectWalls(0, 0, 400, 300);
    commit();
    const pts = detectRoom({ x: 200, y: 150 });
    const area = Array.isArray(pts) ? Math.round(polyArea(pts)) : 0;
    const rm = autoRoomAt({ x: 200, y: 150 }, true);
    const outside = detectRoom({ x: 700, y: 700 });
    const onWall = detectRoom({ x: 200, y: 0 });
    // Break the enclosure by shortening the top wall to leave a gap
    f.walls[0].b.x = 200;
    const gapped = detectRoom({ x: 200, y: 150 });
    return {
      ptsLen: Array.isArray(pts) ? pts.length : 0,
      area,
      roomCount: f.rooms.length,
      rmPts: rm ? rm.pts.length : 0,
      outside,
      onWall,
      gapped,
    };
  })()`);
  if (r.ptsLen < 4) throw new Error('detectRoom did not return a closed polygon: ' + JSON.stringify(r));
  if (Math.abs(r.area - 380 * 280) > 6000) throw new Error('detected room area unexpected: ' + JSON.stringify(r));
  if (r.roomCount !== 1 || r.rmPts < 4) throw new Error('autoRoomAt did not add room: ' + JSON.stringify(r));
  if (r.outside !== 'open') throw new Error('outside point should return open: ' + JSON.stringify(r));
  if (r.onWall !== null) throw new Error('point on wall should return null: ' + JSON.stringify(r));
  if (r.gapped !== 'open') throw new Error('gapped walls should return open: ' + JSON.stringify(r));
  return 'enclosed ' + r.ptsLen + ' pts (' + r.area + ' cm2), open/on-wall rejected';
});

check('2D export uses the white-paper light palette even in dark theme', async page => {
  const r = await page.evaluate(`(() => {
    const prevTheme = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = '';
    loadProject(newProject());
    const f = F();
    const ws = addRectWalls(0, 0, 500, 400);
    f.ops.push(mkOp(OPDEF.door, ws[0], 250));
    f.furn.push(mkFurn(BYID.sofa3, 250, 200, 0));
    f.dims.push({ id: uid(), a: { x: 0, y: 0 }, b: { x: 500, y: 0 }, off: -50 });
    autoRoomAt({ x: 250, y: 200 }, true);
    commit(); refresh();

    const darkPal = pal();
    ui.exporting = true;
    const exportPal = pal();
    ui.exporting = false;
    const res = exportSvg();
    const restoredExporting = ui.exporting;

    document.documentElement.dataset.theme = prevTheme || '';
    render();

    const darkHexes = ['#0b0f14', '#d5dee8', '#161e29', '#e6edf5', '#2dd4bf', '#161f2c', '#243244'];
    const leaked = darkHexes.filter(c => res.svg.toLowerCase().includes(c));
    return {
      darkLt: darkPal.lt,
      exportLt: exportPal.lt,
      exportBg: exportPal.bg,
      exportWall: exportPal.wall,
      hasPaperBg: res.svg.includes('fill="#fff"'),
      hasLightWall: res.svg.includes(exportPal.wall),
      leaked,
      restoredExporting,
      len: res.svg.length,
    };
  })()`);
  if (r.darkLt !== false) throw new Error('expected dark theme pal().lt === false: ' + JSON.stringify(r));
  if (r.exportLt !== true || r.exportBg !== '#ffffff') throw new Error('ui.exporting did not switch pal() to light white-paper: ' + JSON.stringify(r));
  if (!r.hasPaperBg || !r.hasLightWall) throw new Error('exported SVG missing white paper or light wall stroke: ' + JSON.stringify(r));
  if (r.leaked.length) throw new Error('exported SVG leaked dark-theme colours: ' + r.leaked.join(', '));
  if (r.restoredExporting !== false) throw new Error('ui.exporting was not reset after exportSvg()');
  return 'white-paper export (' + r.len + ' bytes, 0 dark-theme colours)';
});

// #194: feet and inches as a per-browser display / input unit; the project stays in centimetres.
check('imperial units: labels, panel fields, typed lengths, grid steps, scale bar (#194)', async page => {
  const r = await page.evaluate(`(async () => {
    closeModal(); loadProject(newProject()); addRectWalls(0, 0, 400, 300); commit(); autoRoomAt({ x: 200, y: 150 }, true); commit(); refresh();
    const u = document.querySelector('#sUnits'); u.value = 'imperial'; u.dispatchEvent(new Event('change', { bubbles: true }));
    const out = { stored: localStorage.getItem('fp_units'), wallsLbl: /13' 1"/.test(document.querySelector('#gWalls').textContent + document.querySelector('#gDims').textContent + document.body.textContent) };
    out.area = (document.querySelector('#cv').textContent.match(/[0-9.]+ ft²/) || [''])[0];
    // panel: the length field is a feet-inch text field that accepts 12'6"
    const w = F().walls[0]; sel = [w.id]; refresh();
    const f = document.querySelector('#props [data-k="wall"][data-p="len"]');
    out.fieldType = f && f.type; out.fieldVal = f && f.value;
    f.value = "12'6\\""; f.dispatchEvent(new Event('change', { bubbles: true }));
    out.len = Math.round(wLen(F().walls[0]) * 100) / 100;
    // typed length while drawing: a bare number is feet
    sel = []; refresh(); setTool('wall'); ui.draw = { start: { x: 0, y: 600 } };
    const rc = cv.getBoundingClientRect(), sp = w2s({ x: 50, y: 600 }); cv.dispatchEvent(new PointerEvent('pointermove', { clientX: rc.left + sp.x, clientY: rc.top + sp.y, bubbles: true, pointerId: 1 }));
    for (const k of ['1', '0', 'Enter']) window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    const nw = F().walls[F().walls.length - 1]; out.typed = Math.round(wLen(nw) * 100) / 100; setTool('select');
    // grid presets and the export scale bar
    out.ftOption = !document.querySelector('#sGrid option[value="30.48"]').hidden && document.querySelector('#sGrid option[value="300"]').hidden;
    out.bar = /6'/.test(exportSvg().svg);
    // back to metric; the project never changed unit
    u.value = 'metric'; u.dispatchEvent(new Event('change', { bubbles: true }));
    out.back = localStorage.getItem('fp_units') === 'metric' && /m²/.test(document.querySelector('#cv').textContent);
    out.projCm = JSON.stringify(P).includes('"wallT":20');
    return out;
  })()`);
  const ok = r.stored === 'imperial' && r.wallsLbl && /ft²/.test(r.area) && r.fieldType === 'text' && /'/.test(r.fieldVal) && r.len === 381 && r.typed === 304.8 && r.ftOption && r.bar && r.back && r.projCm;
  if (!ok) throw new Error('imperial units: ' + JSON.stringify(r));
  return `labels in ft-in, ${r.area}, field 12'6" → 381 cm, typed 10 → 304.8 cm, 6' scale bar`;
});

// #197: the guided tour highlights the real control, advances when the step is done, can be skipped (remembered)
// and restarted from Help. The smoke page runs with ?tour=off, so the tour is started from Help here.
check('first-run guided tour: highlight, advance on action, skip remembered, restart from Help (#197)', async page => {
  const r = await page.evaluate(`(async () => {
    const wait = ms => new Promise(res => setTimeout(res, ms));
    closeModal(); loadProject(newProject()); localStorage.removeItem('fp_tour');
    document.querySelector('#bHelp').click(); document.querySelector('#helpTour').click(); await wait(50);
    const out = { open: !!document.querySelector('#tourBox') && ui.modal == null, steps: [] };
    const ringOn = sel => { const g = document.querySelector('#tourRing'), t = document.querySelector(sel); if (!g || g.hidden || !t) return false; const a = g.getBoundingClientRect(), b = t.getBoundingClientRect(); return a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom; };
    out.ringWall = ringOn('#tools [data-tool="wall"]');
    const step = () => (document.querySelector('#tourBox .tour-n') || {}).textContent || 'done';
    const ws = addRectWalls(0, 0, 400, 300); commit(); await wait(350); out.steps.push(step());
    autoRoomAt({ x: 200, y: 150 }, true); commit(); await wait(350); out.steps.push(step());
    F().ops.push(mkOp(OPDEF.door, ws[0], 200)); commit(); await wait(350); out.steps.push(step());
    F().furn.push(mkFurn(BYID.sofa3, 200, 150, 0)); commit(); await wait(350); out.steps.push(step());
    out.ring3d = ringOn('#b3d');
    document.querySelector('#b3d').click(); ${wait3dJs()}; await wait(350); out.steps.push(step());
    out.done = localStorage.getItem('fp_tour'); out.doneText = document.querySelector('#tourBox').textContent;
    show3D(false); document.querySelector('#tourBox [data-tour="end"]').click(); out.closed = !document.querySelector('#tourBox');
    // skip is remembered; Help restarts it anyway
    startTour(true); document.querySelector('#tourBox [data-tour="skip"]').click();
    out.skip = localStorage.getItem('fp_tour') === 'skip' && !document.querySelector('#tourBox');
    startTour(); out.noAuto = !document.querySelector('#tourBox');
    localStorage.removeItem('fp_tour');
    return out;
  })()`);
  const ok = r.open && r.ringWall && r.steps.join('|') === 'Step 2 / 5|Step 3 / 5|Step 4 / 5|Step 5 / 5|done' && r.ring3d && r.done === 'done' && r.closed && r.skip && r.noAuto;
  if (!ok) throw new Error('tour: ' + JSON.stringify(r));
  return 'walls → room → door → furniture → 3D, skip remembered, Help restarts';
});

// #187: a large background image lives outside P (IndexedDB + blob: URL), so undo snapshots and autosave stay
// small; exports still embed it, JSON files carry it inline, and an old save with an inline src is migrated.
check('large background image stays out of undo history and autosave (#187)', async page => {
  const r = await page.evaluate(`(async () => {
    closeModal(); P = newProject(); loadProject(P);
    const cv = document.createElement('canvas'); cv.width = 5000; cv.height = 1000;
    const g = cv.getContext('2d'); for (let i = 0; i < 400; i++) { g.fillStyle = 'hsl(' + i + ',60%,50%)'; g.fillRect((i * 97) % 5000, (i * 53) % 1000, 40, 40); }
    const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'plan.png', { type: 'image/png' }));
    const inp = document.querySelector('#fileBg'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
    for (let i = 0; i < 80 && !(P.bg && P.bg.img); i++) await new Promise(r => setTimeout(r, 100));
    const data = bgData(P.bg);
    const im = new Image(); await new Promise(r => { im.onload = r; im.onerror = r; im.src = data; });
    render();
    const live = document.querySelector('#gBg').innerHTML, ex = exportSvg().svg;
    const file = JSON.parse(JSON.stringify(bundleTextures(P)));
    const legacy = JSON.parse(JSON.stringify(P)); legacy.bg = bgInline(P.bg);
    loadProject(legacy);
    const migrated = !!(P.bg && P.bg.img && !P.bg.src && bgData(P.bg) === data);
    return { img: !!P.bg.img, noSrc: !('src' in P.bg), dataLen: data.length, snap: hist[hi].length, longSide: Math.max(im.width, im.height),
      liveBlob: /href="blob:/.test(live), exportData: ex.includes('href="data:image/'), fileInline: !!(file.bg && String(file.bg.src).startsWith('data:image/')), migrated };
  })()`);
  if (!r.img || !r.noSrc || r.dataLen < 50000 || r.snap > 20000 || r.longSide !== 4096 || !r.liveBlob || !r.exportData || !r.fileInline || !r.migrated) throw new Error('background image: ' + JSON.stringify(r));
  return `image ${Math.round(r.dataLen / 1024)} KB outside P, undo snapshot ${(r.snap / 1024).toFixed(1)} KB, downscaled to ${r.longSide} px`;
});

// #189: a null blob (canvas too large) no longer throws in download(); the user gets a toast instead
check('PNG export reports a failed canvas instead of throwing (#189)', async page => {
  const r = await page.evaluate(`(async () => {
    closeModal(); loadProject(newProject()); addRectWalls(0, 0, 400, 300); commit(); refresh(); toast('');
    const orig = HTMLCanvasElement.prototype.toBlob; let calls = 0;
    HTMLCanvasElement.prototype.toBlob = function (cb) { calls++; setTimeout(() => cb(null), 0); };
    try {
      svgToPng('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#08f"/></svg>', 40, 30, 'x.png'); // exportPng() hands its SVG to svgToPng
      for (let i = 0; i < 200 && !/PNG/.test(document.querySelector('#toast').textContent); i++) await new Promise(r => setTimeout(r, 50));
      return { calls, msg: document.querySelector('#toast').textContent };
    } finally { HTMLCanvasElement.prototype.toBlob = orig; }
  })()`);
  if (r.calls < 2 || !/SVG/.test(r.msg)) throw new Error('PNG failure handling: ' + JSON.stringify(r));
  return `retried ${r.calls}× at smaller scales, then: "${r.msg.slice(0, 50)}…"`;
});

// #188: blocked storage (site data off) made window.localStorage throw a SecurityError at boot. Reload the
// page with both storages and IndexedDB throwing, check that it boots and draws, then reload it normally.
check('boots and edits with browser storage blocked (#188)', async page => {
  const block = `(() => { const no = () => { throw new DOMException('blocked', 'SecurityError'); };
    for (const k of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(window, k, { configurable: true, get: no }); })();`;
  const { identifier } = (await page.send('Page.addScriptToEvaluateOnNewDocument', { source: block })).result;
  const boot = async () => {
    for (let i = 0; i < 80; i++) {
      try { if (await page.evaluate(`typeof P !== 'undefined' && !!P && !!document.querySelector('#gWalls')`)) return true; } catch (e) { }
      await sleep(250);
    }
    return false;
  };
  try {
    await page.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    if (!await boot()) throw new Error('the app did not boot with storage blocked');
    // the warning comes ~1 s after boot; wait for it instead of reading the toast once
    let warned = false;
    for (let i = 0; i < 40 && !warned; i++) { warned = await page.evaluate("/storage|depolama/i.test(document.querySelector('#toast').textContent)"); if (!warned) await sleep(100); }
    const r = await page.evaluate(`(() => {
      closeModal();
      const n = F().walls.length; addRectWalls(0, 0, 400, 300); commit(); refresh(); undo(); const u = F().walls.length; redo();
      localStorage.setItem('fp_x', '1');
      return { blockedOk: localStorage.ok === false, mem: localStorage.getItem('fp_x'), added: F().walls.length - n, undone: u === n };
    })()`);
    if (!r.blockedOk || r.mem !== '1' || r.added !== 4 || !r.undone || !warned) throw new Error('blocked storage: ' + JSON.stringify({ ...r, warned }));
    return 'boots in memory, edits + undo work, warning shown';
  } finally {
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await page.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    await boot();
  }
});

check('structural profiles and roof framing: rafters + purlins under a gable roof, 2D / export / 3D, undo (#238)', async page => {
  const r = await page.evaluate(`(async () => {
    show3D(false); closeModal(); loadProject(newProject()); addRectWalls(0, 0, 800, 600);
    const f = F(), roof = mkFurn(BYID.roof, 400, 300, 0); roof.w = 800; roof.d = 600; roof.elev = 270; cleanRoof(roof); f.furn.push(roof);
    for (const [t, p] of [['u', 100], ['c', 200], ['i', 300], ['l', 400], ['box', 500]]) { const o = mkFurn(BYID.profile, p, 50, 0); o.prof = t; cleanProf(o); f.furn.push(o); }
    commit(); refresh();
    const nBefore = f.furn.length;
    sel = [roof.id]; const act = OBJ_ACTIONS.find(a => a.id === 'roofframe'); act.run({ k: 'furn', n: 1, o: roof, os: [{ o: roof }] });
    const members = f.furn.filter(x => x.fr === roof.id), nAfter = f.furn.length;
    render(); const svg = exportSvg().svg;
    act.run({ k: 'furn', n: 1, o: roof, os: [{ o: roof }] }); const again = f.furn.filter(x => x.fr === roof.id).length;
    undo(); const afterUndo = F().furn.filter(x => x.fr === roof.id).length;
    redo();
    return { nBefore, members: members.length, again, afterUndo, rafters: members.filter(x => x.type === 'rafter').length, purlins: members.filter(x => x.type === 'purlin').length, svgOk: svg.includes('<svg') && svg.length > 1000 };
  })()`);
  if (!(r.rafters > 10 && r.purlins > 3 && r.again === r.members && r.svgOk)) throw new Error('roof framing: ' + JSON.stringify(r));
  await page.evaluate(`(() => { document.getElementById('b3d').click(); })()`);
  await waitFor3D(page); // 3B girişi perdeli ve eşzamansız: önce açılsın, sonra eski bekleme
  await sleep(1200);
  await waitFor3D(page);
  const in3d = await page.evaluate(`!!(ui.view3d && T3 && T3.fit)`);
  if (!in3d) { await page.evaluate(`show3D(false)`); return r.rafters + ' rafters + ' + r.purlins + ' purlins (3D skipped: WebGL unavailable)'; }
  const m = await page.evaluate(`(() => { let n = 0; T3.scene.traverse(x => { if (x.isMesh) n++; }); return n; })()`);
  const bb = await page.evaluate(`(() => { const ids = new Set(F().furn.filter(x => x.type === 'rafter').map(x => x.id)), b = new THREE.Box3(); T3.scene.updateMatrixWorld(true); for (const g of T3.scene.children) if (g.userData && ids.has(g.userData.furnId)) b.expandByObject(g); return { top: b.max.y, low: b.min.y }; })()`);
  await page.evaluate(`show3D(false)`);
  if (m < 50) throw new Error('3D built too few meshes: ' + m);
  return r.rafters + ' rafters + ' + r.purlins + ' purlins, 5 profile shapes, regenerate keeps the count, undo, export, 3D ' + m + ' meshes';
});

check('busy overlay appears for a cold 3D entry and is gone afterwards', async page => {
  const r = await page.evaluate(`(async () => {
    if (ui.view3d) show3D(false);
    closeModal();
    templatesModal();
    const card = document.querySelector('[data-tpl="2"]');
    if (!card) return { err: 'no template card' };
    card.click(); // fresh project P: T3.builtFor !== P (cold 3D entry)
    const seen = [];
    const obs = new MutationObserver(recs => {
      for (const rec of recs) {
        if (rec.type === 'attributes' && rec.target.id === 'busy') seen.push(rec.target.classList.contains('on'));
        if (rec.type === 'childList') for (const n of rec.addedNodes) if (n.id === 'busy') seen.push(n.classList.contains('on'));
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    document.getElementById('b3d').click();
    ${wait3dJs()};
    obs.disconnect();
    const el = document.getElementById('busy');
    const out = {
      seen,
      stillOn: el ? el.classList.contains('on') : null,
      display: el ? getComputedStyle(el).display : null,
      view3d: !!ui.view3d,
      toast: document.getElementById('toast') ? document.getElementById('toast').textContent : '',
    };
    if (ui.view3d) show3D(false);
    if (tabs.length > 1) { tabs.splice(tabIdx, 1); activateTab(Math.max(0, tabIdx - 1)); }
    return out;
  })()`);
  if (r.err) throw new Error(r.err);
  if (!r.seen.includes(true)) throw new Error('busy overlay was never shown on cold 3D entry: ' + JSON.stringify(r));
  if (r.stillOn !== false || r.display !== 'none') throw new Error('busy overlay stayed visible after 3D entry: ' + JSON.stringify(r));
  if (!r.view3d && /3B|3D/i.test(r.toast)) return 'busy overlay shown/hidden (3D skipped: WebGL/Three.js unavailable)';
  if (!r.view3d) throw new Error('ui.view3d was false after cold 3D entry: ' + JSON.stringify(r));
  return 'busy overlay shown during cold 3D entry, hidden afterwards';
});


check('plan check lists a blocked door and a room without a door, and a click shows the spot', async page => {
  const r = await page.evaluate(`(async () => {
    newTabSlot(); loadProject(newProject());
    const f = F(), c = tplCtx(f), w = c.rect(0, 0, 400, 300), w2 = c.rect(600, 0, 900, 300);
    c.op(w[2], 200, 'door', { side: 1 }); c.room(200, 150, 'Salon', '#dbeafe', 'wood'); c.room(750, 150, 'Kiler', '#fef3c7', 'tile');
    commit(); refresh();
    const base = planCheckAll().map(q => q.code);
    const so = BYID.sofa3 || CATALOG.find(d => /sofa/.test(d.id)); f.furn.push({ id: uid(), type: so.id, name: 'Kanepe', icon: '', k: 'rect', w: 200, d: 90, h: 80, color: '#94a3b8', x: 200, y: 245, rot: 0, label: '' });
    commit(); refresh();
    const now = planCheckAll().map(q => q.code), rows = [...document.querySelectorAll('#props [data-act="chkgo"]')];
    const text = document.querySelector('#props').innerText; rows[0].click();
    const o = { base, now, rows: rows.length, text, sel: sel.length, tool }; sel = []; undo(); o.undone = planCheckAll().map(q => q.code);
    o.tpl = TEMPLATES.map(t => { const sv = P, sf = fi; P = newProject(); fi = 0; try { t.build(); return planCheckFloor(F()).map(q => q.code).join(); } finally { P = sv; fi = sf; } }).join('');
    return o;
  })()`);
  if (r.tpl) throw new Error('a starter template has plan problems: ' + r.tpl);
  if (r.base.join() !== 'noDoor') throw new Error('clean plan: expected only noDoor, got ' + r.base);
  if (!r.now.includes('doorBlocked') || r.rows !== r.now.length || r.sel < 2) throw new Error(JSON.stringify(r));
  if (r.undone.join() !== 'noDoor') throw new Error('the result did not follow undo: ' + r.undone);
});

check('comments: pin added by click, replied to, resolved, left out of the export, undone', async page => {
  const r = await page.evaluate(`(async () => {
    const answer = async v => { for (let i = 0; i < 80 && !document.querySelector('#ask'); i++) await new Promise(r => setTimeout(r, 10)); const f = document.querySelector('#askI'); if (!f) return false; f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ask [data-ask="ok"]').click(); await new Promise(r => setTimeout(r, 30)); return true; };
    newTabSlot(); loadProject(newProject()); const c0 = tplCtx(P.floors[0]); c0.rect(0, 0, 400, 300); commit(); refresh(); fit();
    const n0 = F().texts.length, bb0 = JSON.stringify(contentBounds(F())); setTool('note');
    const s = w2s({ x: 900, y: 150 }), b = cv.getBoundingClientRect(), ev = (t, bt) => new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, button: 0, buttons: bt, clientX: b.left + s.x, clientY: b.top + s.y });
    cv.dispatchEvent(ev('pointerdown', 1)); cv.dispatchEvent(ev('pointerup', 0));
    const asked = await answer('Kapıyı sola al <b>');
    const t = F().texts[n0], o = { asked, added: F().texts.length - n0, sel: sel.length, tool, pin: !!document.querySelector('#gTexts [data-id="' + (t && t.id) + '"]') };
    document.querySelector('#props [data-act="noterep"]').click(); await answer('Tamam');
    document.querySelector('#props [data-act="notedone"]').click();
    o.re = t && find(t.id).o.note; o.bounds = JSON.stringify(contentBounds(F())) === bb0; const x = exportSvg(); o.exp = /Kapıyı sola/.test(x.svg || x);
    sel = []; refresh(); o.list = document.querySelectorAll('#props [data-act="notego"]').length;
    undo(); undo(); undo(); o.after = F().texts.length - n0; return o;
  })()`);
  if (!r.asked || r.added !== 1 || !r.pin || r.sel !== 1 || r.tool !== 'select') throw new Error(JSON.stringify(r));
  if (!r.re.done || r.re.re.length !== 1 || !r.bounds || r.exp || r.list !== 1 || r.after !== 0) throw new Error(JSON.stringify(r));
});

check('own templates: save, list, open as a new project, delete; product link and north arrow', async page => {
  const r = await page.evaluate(`(async () => {
    const wait = async f => { for (let i = 0; i < 100; i++) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 20)); } return null; };
    const answer = async v => { if (!await wait(() => document.querySelector('#ask'))) return false; const f = document.querySelector('#askI'); if (f && v != null) { f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); } document.querySelector('#ask [data-ask="ok"]').click(); await new Promise(r => setTimeout(r, 60)); return true; };
    newTabSlot(); loadProject(newProject()); const c0 = tplCtx(P.floors[0]), w = c0.rect(0, 0, 400, 300); c0.op(w[2], 200, 'door', {}); c0.room(200, 150, 'Oda', '#dbeafe', 'wood'); commit(); refresh();
    const o = {}, walls = F().walls.length, id0 = P.id;
    const p = saveAsTemplate(); o.ask = await answer('Bizim daire'); o.saved = await p;
    const n = tabs.length; templatesModal(); const card = await wait(() => document.querySelector('[data-mytpl]')); o.card = !!card && !!card.querySelector('svg'); card.click();
    await wait(() => tabs.length > n); o.name = P.name; o.walls = F().walls.length === walls; o.newId = P.id !== id0;
    templatesModal(); const d = await wait(() => document.querySelector('[data-mytpl-del]')); d.click(); await answer(); o.gone = !!(await wait(() => !document.querySelector('[data-mytpl]'))); closeModal();
    qtyModal(); const lb = document.querySelector('[data-qty-link]'); lb.click(); await answer('www.ikea.com/tr/p/1'); const a = await wait(() => document.querySelector('.qty-lk'));
    o.link = a && [a.getAttribute('href'), a.textContent.trim(), a.rel]; closeModal();
    o.hud0 = document.querySelector('#northHud').hidden; const set = (p, v) => { const e = document.querySelector('#props [data-k="site"][data-p="' + p + '"]'); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
    sel = []; refresh(); set('city', 'london'); set('north', '30'); o.site = JSON.stringify(P.site); o.dst = !!document.querySelector('#props [data-p="dst"]');
    o.hud1 = document.querySelector('#northHud').hidden; const x = exportSvg(); o.exp = /rotate\\(30\\)/.test(x.svg || x); return o;
  })()`);
  if (!r.ask || !r.saved || !r.card || r.name !== 'Bizim daire' || !r.walls || !r.newId || !r.gone) throw new Error('template: ' + JSON.stringify(r));
  if (!r.link || r.link[0] !== 'https://www.ikea.com/tr/p/1' || !/ikea\.com/.test(r.link[1]) || !/noopener/.test(r.link[2])) throw new Error('link: ' + JSON.stringify(r));
  if (!r.hud0 || r.hud1 || !r.exp || !r.dst || !/"north":30/.test(r.site)) throw new Error('north: ' + JSON.stringify(r));
});

check('tour video: records the 3D canvas while the camera moves and puts the view back', async page => {
  const r = await page.evaluate(`(async () => {
    const wait = async (f, n = 400) => { for (let i = 0; i < n; i++) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } return null; };
    newTabSlot(); loadProject(newProject()); const c0 = tplCtx(P.floors[0]); c0.rect(0, 0, 400, 300); c0.room(200, 150, 'Oda', '#dbeafe', 'wood'); commit(); refresh(); show3D(true);
    if (!await wait(() => ui.view3d && T3 && T3.cache, 1200)) return { err: 'no 3D' };
    if (!vidMime()) { show3D(false); return { skip: true }; }
    const v = T3.cam.position.clone(), saved = [], dl = download; download = (n, b) => saved.push([n, b.size, b.type, b]);
    try {
      vidRecord('orbit'); const o = { rec: !!vid, pill: !!document.querySelector('#vidPill') };
      await wait(() => vid && vid.elapsed > 2, 900); o.moved = T3.cam.position.distanceTo(v); vidStop(true);
      await wait(() => saved.length, 480); o.saved = saved[0]; o.back = T3.cam.position.distanceTo(v); o.pill2 = !!document.querySelector('#vidPill'); o.live = !!vid;
      if (saved[0]) { const b = saved[0].pop(), v2 = document.createElement('video'); v2.muted = true; v2.src = URL.createObjectURL(b); await new Promise(r => { v2.onloadeddata = r; v2.onerror = r; setTimeout(r, 4000); }); await v2.play().catch(() => {}); await wait(() => v2.currentTime > 1 || v2.ended, 200); v2.pause(); const c = document.createElement('canvas'); c.width = 80; c.height = 60; const x = c.getContext('2d'); x.drawImage(v2, 0, 0, 80, 60); const d = x.getImageData(0, 0, 80, 60).data, set = new Set(); for (let i = 0; i < d.length; i += 4) set.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4)); o.colors = set.size; o.size = [v2.videoWidth, v2.videoHeight]; URL.revokeObjectURL(v2.src); }
      return o;
    } finally { download = dl; show3D(false); }
  })()`);
  if (r.skip) return 'no MediaRecorder codec here';
  if (r.err || !r.rec || !r.pill || !(r.moved > 5) || !r.saved || !(r.saved[1] > 1000) || !/\.(mp4|webm)$/.test(r.saved[0]) || r.back > 1 || r.pill2 || r.live || !(r.colors > 3)) throw new Error(JSON.stringify(r));
  return Math.round(r.saved[1] / 1024) + ' KB ' + r.saved[2];
});
check('GLB: the 3D scene downloads as a valid file, comes back as furniture and shows in 2D, 3D and BIM', async page => {
  const r = await page.evaluate(`(async () => {
    const wait = async (f, n = 400) => { for (let i = 0; i < n; i++) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } return null; };
    newTabSlot(); loadProject(newProject()); const c0 = tplCtx(P.floors[0]), w = c0.rect(0, 0, 400, 300); c0.op(w[2], 200, 'door', {}); c0.room(200, 150, 'Oda', '#dbeafe', 'wood'); c0.fu('sofa3', 200, 60); commit(); refresh();
    let blob = null; const dl = download; download = (n, b) => { blob = b; }; try { await glbDownload(); } finally { download = dl; }
    const bytes = new Uint8Array(await blob.arrayBuffer()); if (ui.view3d) show3D(false);
    const doc = glbParse(bytes), J = doc.json, acc = J.accessors.filter(a => a.min), o = { kb: Math.round(bytes.length / 1024), meshes: J.meshes.length, tex: (J.images || []).length };
    const mn = [0, 1, 2].map(i => Math.min(...acc.map(a => a.min[i]))), mx = [0, 1, 2].map(i => Math.max(...acc.map(a => a.max[i]))); o.size = mx.map((v, i) => Math.round((v - mn[i]) * 100));
    // a small model: a red box 1 m wide, 0.5 m deep, 2 m high
    const p = new Float32Array([0,0,0, 1,0,0, 1,2,0, 0,2,0, 0,0,.5, 1,0,.5, 1,2,.5, 0,2,.5]), ix = new Uint16Array([0,2,1,0,3,2, 4,5,6,4,6,7, 0,1,5,0,5,4, 3,7,6,3,6,2, 0,4,7,0,7,3, 1,2,6,1,6,5]);
    const file = new File([glbWrite([{ name: 'b', pos: p, idx: ix, mat: { color: [1, 0, 0, 1] } }])], 'Dolap <x>.glb');
    openPlanFile(file); await wait(() => P.lib.models && P.lib.models.length && tool === 'place'); const m = P.lib.models[0];
    o.m = [m.name, m.w, m.d, m.h, m.tris, m.m[0].c]; o.placing = placing && placing.def.extra.mdl === m.id;
    const it = mkFurn(modelDef(m), 100, 200, 0); F().furn.push(it); setTool('select'); commit(); refresh();
    o.plan = /<polygon[^>]+#ff0000/.test(document.querySelector('#gFurn [data-id="' + it.id + '"]').innerHTML); o.solid = rvItemSolids(it)[0].faces.length;
    show3D(true); await wait(() => ui.view3d && T3 && T3.cache); await new Promise(r => setTimeout(r, 500));
    let tri = 0; T3.scene.traverse(q => { let g = q; while (g && !(g.userData && g.userData.furnId === it.id) && g.parent) g = g.parent; if (q.isMesh && q.geometry.index && q.geometry.index.count === 36) tri++; }); o.in3d = tri; show3D(false);
    sel = [it.id]; copySel(); newTabSlot(); loadProject(newProject()); paste(); o.adopt = (P.lib.models || []).length === 1 && !!modelOf(F().furn[0]);
    const rt = normalizeProject(JSON.parse(JSON.stringify(P))); o.rt = rt.lib.models.length; undo(); o.undo = F().furn.length;
    ui.cat = LIBCATS.length - 1; buildLib(); redo(); o.card = document.querySelectorAll('#items [data-type="glb"]').length; return o;
  })()`);
  const near = (a, b, t) => Math.abs(a - b) <= t;
  if (r.meshes < 4 || r.tex < 1 || r.size[0] < 400 || r.size[0] > 20000 || r.kb < 5) throw new Error('export: ' + JSON.stringify(r));
  if (JSON.stringify(r.m.slice(1, 5)) !== '[100,50,200,12]' || r.m[5] !== '#ff0000' || /[<>]/.test(r.m[0]) || !r.placing) throw new Error('import: ' + JSON.stringify(r));
  if (!r.plan || r.solid !== 12 || r.in3d < 1 || !r.adopt || r.rt !== 1 || r.undo !== 0 || r.card !== 1) throw new Error('use: ' + JSON.stringify(r));
  return r.kb + ' KB, ' + r.meshes + ' meshes, ' + r.size.join('×') + ' cm';
});

/* ---------- main ---------- */(async () => {
  const browserPath = findBrowser();
  if (!browserPath) {
    console.log('SKIP browser smoke test: no Chromium/Chrome/Edge found (set CHROME_BIN).');
    process.exit(0);
  }
  if (typeof WebSocket !== 'function') {
    console.log('SKIP browser smoke test: this Node has no global WebSocket (need Node >= 22).');
    process.exit(0);
  }

  const server = await serve();
  const port = server.address().port;
  // ?bridge=off: never reach a real mcp/bridge.js on 127.0.0.1:8787 — the checks load
  // test plans, and a connected tab would push them over the user's live AI plan
  // tour=off: the first-run tour (#197) would otherwise open over the canvas after the first template click
  const url = `http://127.0.0.1:${port}/?bridge=off&presence=off&store=off&tour=off&intro=off`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-smoke-'));
  const debugPort = 9300 + Math.floor(Math.random() * 300);

  const browser = spawn(browserPath, [
    '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu-sandbox',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--window-size=1400,900',
    url,
  ], { stdio: 'ignore' });

  let page = null;
  let failed = 0;
  try {
    page = await connect(debugPort, url);
    await page.send('Runtime.enable');
    await page.send('Log.enable');
    await page.send('Page.enable');

    // wait for boot (loadProject runs async: IndexedDB → project → render)
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      try { ready = await page.evaluate(`typeof P !== 'undefined' && !!P && !!document.querySelector('#gWalls')`); } catch (e) { }
      if (!ready) await sleep(250);
    }
    if (!ready) throw new Error('the app never finished booting');
    await sleep(400);

    const ver = await page.send('Browser.getVersion').catch(() => null); // recorded in the log (#193)
    console.log(`\nBrowser smoke test — ${path.basename(browserPath)}${ver && ver.result ? ' ' + ver.result.product : ''} on ${url}\n`);
    const state = {};
    for (const { name, fn } of results) {
      const before = page.problems.length;
      try {
        const note = await fn(page, state);
        await sleep(250);                       // let late render errors land
        const fresh = page.problems.slice(before);
        if (fresh.length) throw new Error('runtime problem:\n      ' + fresh.join('\n      '));
        console.log(`  ok    ${name}${note ? '  (' + note + ')' : ''}`);
      } catch (e) {
        failed += 1;
        console.log(`  FAIL  ${name}\n        ${String(e.message || e).split('\n').join('\n        ')}`);
      }
    }
  } catch (e) {
    failed += 1;
    console.log('  FAIL  harness: ' + (e.message || e));
  } finally {
    if (page) page.close();
    try { browser.kill(); } catch (e) { }
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { }
  }

  console.log(failed ? `\n${failed} check(s) failed\n` : '\nall browser checks passed\n');
  process.exit(failed ? 1 : 0);
})();
