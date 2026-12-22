/* Plan comments (js/notes.js), the 2D north arrow, own templates and product links in the quantities list, on the real functions. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf, constLineOf } = require('./helpers/repo');
const src = read('app.js').replace(/\r\n/g, '\n'), notes = read('js/notes.js').replace(/\r\n/g, '\n');

const N = new Function(`
  const L = (tr, en) => en, isEN = () => true, esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const layersVis = { notes: true }, view = { z: 0.5 }, ui = { exporting: false }, pal = () => ({ lt: true, text: '#111', halo: '#fff' }), P = null;
  ${notes.replace("'use strict';", '')}
  ${fnSrcOf(src, 'textSvg')}
  return { cleanNote, noteSvg, noteNews, noteAgo, noteCol, notesAll, textSvg, layersVis, ui };
`)();
const mk = (note, text = 'Move the sofa') => ({ id: 'n1', x: 100, y: 50, text, size: 24, color: '#1e293b', rot: 0, note });

test('comments: drawn live at a constant screen size, never in exports', () => {
  const t = mk({ by: 'Ada', at: 1 });
  const s = N.textSvg(t, true);
  assert.match(s, /data-id="n1"/); assert.match(s, /scale\(2\)/); assert.match(s, /Move the sofa/);
  assert.strictEqual(N.textSvg(t, false), ''); N.ui.exporting = true; assert.strictEqual(N.textSvg(t, true), ''); N.ui.exporting = false;
  N.layersVis.notes = false; assert.strictEqual(N.textSvg(t, true), ''); N.layersVis.notes = true;
  assert.match(N.textSvg({ ...t, note: undefined }, false), /<text/, 'plain texts still export');
  const bad = N.textSvg(mk({ by: '"><script>', at: 1 }, '<img onerror=x>'), true);
  assert.ok(!/<script|<img/.test(bad), 'escaped');
});

test('cleanNote: junk dropped, reply cap, plain texts untouched', () => {
  const a = mk({ by: 5, at: 'x', done: 1, re: [{ text: 'ok', by: ' Can ', at: 9 }, { text: '' }, null, 'x'], extra: 1 }); N.cleanNote(a);
  assert.deepStrictEqual(a.note, { done: true, re: [{ text: 'ok', by: 'Can', at: 9 }] });
  const b = mk('x'); N.cleanNote(b); assert.ok(!('note' in b));
  const c = { id: 't', text: 'T' }; N.cleanNote(c); assert.deepStrictEqual(c, { id: 't', text: 'T' });
  const d = mk({ re: Array.from({ length: 80 }, (_, i) => ({ text: 'r' + i })) }); N.cleanNote(d);
  assert.strictEqual(d.note.re.length, 50); assert.strictEqual(d.note.re[49].text, 'r79');
});

test('live room: a new comment or reply is news, a move or a resolve is not', () => {
  const proj = { floors: [{ id: 'f', texts: [mk({ by: 'Ada', re: [{ text: 'a' }] })] }] }, up = t => ({ floors: { f: { k: { texts: { upsert: [t] } } } } });
  assert.strictEqual(N.noteNews(proj, up({ ...mk({ by: 'Ada', re: [{ text: 'a' }] }), x: 500 })), null);
  assert.strictEqual(N.noteNews(proj, up(mk({ by: 'Ada', done: true, re: [{ text: 'a' }] }))), null);
  assert.deepStrictEqual(N.noteNews(proj, up(mk({ re: [{ text: 'a' }, { by: 'Can', text: 'yes' }] }))), { id: 'n1', by: 'Can', text: 'yes' });
  assert.deepStrictEqual(N.noteNews(proj, up({ ...mk({ by: 'Can' }, 'new'), id: 'n2' })), { id: 'n2', by: 'Can', text: 'new' });
  for (const p of [null, {}, { floors: { x: null } }, up(null), up({ id: 'q', text: 'plain' })]) assert.strictEqual(N.noteNews(proj, p), null);
});

test('comments stay out of the drawing bounds, DXF and templates', () => {
  const api = new Function(`
    const KINDS = { texts: 'text' }, F = () => null, uid = () => 'new', bundleTextures = p => p;
    const bboxOf = (k, o) => ({ x0: o.x, y0: o.y, x1: o.x, y1: o.y });
    ${fnSrcOf(src, 'contentBounds')} ${fnSrcOf(src, 'tplFromProject')}
    return { contentBounds, tplFromProject };`)();
  const plain = { id: 't', x: 0, y: 0, text: 'A' }, f = { texts: [plain, mk({})] };
  assert.deepStrictEqual(api.contentBounds(f), { x0: 0, y0: 0, x1: 0, y1: 0 });
  const proj = { id: 'secret1', group: 'g', name: 'Old', floors: [f] }, t = api.tplFromProject(proj, 'Flat', 7);
  assert.deepStrictEqual(t, { id: 'new', name: 'Flat', at: 7, project: { name: 'Flat', floors: [{ texts: [plain] }] } });
  assert.strictEqual(proj.floors[0].texts.length, 2, 'the open project is not touched');
  assert.strictEqual((read('js/dxf-export.js').match(/\bt\.note\b|\bo\.note\b/g) || []).length, 2);
});

test('north arrow: letter and needle turn with the site north', () => {
  const api = new Function(`const L = (tr, en) => en, P = { site: { north: 90 } }, siteP = P => ({ north: P.site.north }); ${fnSrcOf(src, 'northSvg')} return northSvg;`)();
  const s = api(10, 20, 30); assert.match(s, /translate\(10 20\)/); assert.match(s, /rotate\(90\)/);
  const m = /<text x="([-\d.]+)" y="([-\d.]+)"/.exec(s); assert.ok(+m[1] > 30 && Math.abs(+m[2]) < 0.01, 'N sits to the right for 90°');
});

test('product links: only http(s), shop name from the address, kept by cleanQty and written to the CSV', () => {
  const q = new Function(`
    const L = (tr, en) => en, isEN = () => true, r2 = v => Math.round(v * 100) / 100;
    ${fnSrcOf(src, 'qtyUrl')} ${['qtyLink', 'qtyShop', 'qtyPrice'].map(n => constLineOf(src, n)).join('\n')}
    ${fnSrcOf(src, 'cleanQty')} ${fnSrcOf(src, 'qtyCsv')}
    return { qtyUrl, qtyShop, cleanQty, qtyCsv };`)();
  assert.strictEqual(q.qtyUrl('www.ikea.com/p/1?x=2'), 'https://www.ikea.com/p/1?x=2'); assert.strictEqual(q.qtyShop('https://www.ikea.com/p'), 'ikea.com');
  for (const v of ['javascript:alert(1)', 'data:text/html,x', 'https://a.com/"><b>', 'ftp://a.com', 'https://user:pw@a.com', 'foo', '', null, 'https://a.com/' + 'x'.repeat(700)]) assert.strictEqual(q.qtyUrl(v), '', String(v).slice(0, 30));
  const P = { qty: { prices: { a: 5, b: -1 }, links: { a: 'https://shop.com/x', c: 'javascript:1', '<b>': 'https://a.com' } } }; q.cleanQty(P);
  assert.deepStrictEqual(P.qty, { prices: { a: 5 }, links: { a: 'https://shop.com/x' } });
  const E = { qty: { links: { c: 'nope' } } }; q.cleanQty(E); assert.ok(!('qty' in E));
  const csv = q.qtyCsv({ rooms: [], sections: [{ title: 'F', lines: [{ key: 'a', label: 'Sofa', qty: 2, unit: 'pcs' }] }] }, P);
  assert.match(csv, /Shop,Link/); assert.match(csv, /F,Sofa,2,pcs,5,10,shop\.com,https:\/\/shop\.com\/x/);
});
