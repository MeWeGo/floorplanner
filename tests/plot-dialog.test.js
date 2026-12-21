/* Print / PDF plot dialog tests (issues #35, #246).
   Guards paper sizing (ISO + custom), plot transforms (preset + custom scales),
   scale bar calculations, plotSheetSvg output, and plot dialog wiring. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { read, fnSrcOf } = require('./helpers/repo');

const js = read('app.js').replace(/\r\n/g, '\n');
const html = read('index.html');

const sliceConst = name => {
  const start = js.indexOf('const ' + name);
  assert.ok(start > 0, name + ' is gone');
  const end = js.indexOf('\n', start);
  return js.slice(start, end);
};

const sliceFn = name => fnSrcOf(js, name);

// Cut out and run for real
const {
  PAPERS, PLOT_TITLE_MM, PLOT_PAPER_MIN, PLOT_PAPER_MAX, PLOT_SCALE_MIN, PLOT_SCALE_MAX,
  paperMm, plotScaleDen, plotPageSize, plotPaperLabel, calcPlotTransform, plotBarCm, plotSheetSvg,
} = new Function(`
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const L = (tr, en) => en;
  const isEN = () => true;
  const esc = s => String(s || '');
  const fmtLen = v => Math.round(v) + ' cm';
  const P = { name: 'Site Plan', bg: null };
  const F = () => ({ name: 'Ground Floor' });
  const layersVis = { bg: false };
  const view = { x: 0, y: 0, z: 0.5 };
  const ui = { exporting: false, outline: false, plot: {} };
  const plotBounds = () => ({ x0: 0, y0: 0, x1: 2000, y1: 1000 });
  const layerStrings = () => ({ rooms: '', walls: '<line x1="0" y1="0" x2="2000" y2="0" stroke="#181d24" stroke-width="20"/>', ops: '', furn: '', roomLabels: '', dims: '', texts: '', sketches: '' });
  const defsSvg = () => '';
  const bgSvg = () => '', northOn = () => false;
  ${sliceConst('PAPERS')};
  ${sliceConst('PLOT_TITLE_MM')};
  ${sliceConst('PLOT_PAPER_MIN')};
  ${sliceConst('PLOT_SCALE_MIN')};
  ${sliceConst('plotNum')};
  ${sliceConst('plotStyle')};
  ${sliceConst('plotScaleDen')};
  ${sliceFn('paperMm')};
  ${sliceFn('plotPageSize')};
  ${sliceFn('plotPaperLabel')};
  ${sliceFn('calcPlotTransform')};
  ${sliceConst('plotBarCm')};
  ${sliceFn('plotSheetSvg')};
  return {
    PAPERS, PLOT_TITLE_MM, PLOT_PAPER_MIN, PLOT_PAPER_MAX, PLOT_SCALE_MIN, PLOT_SCALE_MAX,
    paperMm, plotScaleDen, plotPageSize, plotPaperLabel, calcPlotTransform, plotBarCm, plotSheetSvg,
  };
`)();

test('(1) PAPERS ISO sizes and paperMm orientation / fallback', () => {
  assert.deepStrictEqual(PAPERS.a4, [297, 210], 'A4 ISO dimensions 297x210 mm');
  assert.deepStrictEqual(PAPERS.a3, [420, 297], 'A3 ISO dimensions 420x297 mm');
  assert.deepStrictEqual(PAPERS.a2, [594, 420], 'A2 ISO dimensions 594x420 mm');
  assert.deepStrictEqual(PAPERS.a1, [841, 594], 'A1 ISO dimensions 841x594 mm');
  assert.deepStrictEqual(PAPERS.a0, [1189, 841], 'A0 ISO dimensions 1189x841 mm');

  // Portrait swaps width and height (e.g. A3 landscape 420x297 -> portrait 297x420)
  assert.deepStrictEqual(paperMm({ paper: 'a3', orient: 'portrait' }), { w: 297, h: 420 });
  assert.deepStrictEqual(paperMm({ paper: 'a3', orient: 'landscape' }), { w: 420, h: 297 });

  // Unknown paper falls back to a4
  assert.deepStrictEqual(paperMm({ paper: 'unknown', orient: 'landscape' }), { w: 297, h: 210 });
  assert.deepStrictEqual(paperMm({ paper: 'unknown', orient: 'portrait' }), { w: 210, h: 297 });
});

test('(2) calcPlotTransform scale factors and centered placement', () => {
  const paper = paperMm({ paper: 'a4', orient: 'landscape' }); // 297x210
  const bounds = { x0: 0, y0: 0, x1: 1000, y1: 500 }; // 1000x500 cm
  const margin = 10;
  const titleH = 16;

  // Scale '100' gives k = 0.1 mm per cm (so 100 cm real = 10 mm on paper)
  const t100 = calcPlotTransform(paper, '100', bounds, margin, true, titleH);
  assert.strictEqual(t100.k, 0.1);
  assert.strictEqual(t100.pw, 100, '1000 cm at 1:100 is 100 mm');
  assert.strictEqual(t100.ph, 50, '500 cm at 1:100 is 50 mm');
  assert.strictEqual(t100.overflow, false, 'plan fits within printable area');
  assert.strictEqual(t100.ox, 10 + (277 - 100) / 2, 'ox is centered: margin + (areaW - pw)/2');
  assert.strictEqual(t100.oy, 10 + (174 - 50) / 2, 'oy is centered: margin + (areaH - ph)/2');

  // Scale '50' gives k = 0.2
  const t50 = calcPlotTransform(paper, '50', bounds, margin, true, titleH);
  assert.strictEqual(t50.k, 0.2);

  // Scale '200' gives k = 0.05
  const t200 = calcPlotTransform(paper, '200', bounds, margin, true, titleH);
  assert.strictEqual(t200.k, 0.05);
});

test('(3) overflow detection, fit scaling, and uncentered placement', () => {
  const paper = paperMm({ paper: 'a4', orient: 'landscape' }); // 297x210, areaW = 277, areaH = 174
  const margin = 10;
  const titleH = 16;

  // Bounds 0..1000 x 0..500 at 1:50 is 200x100 mm -> fits in 277x174 -> no overflow
  const t50Normal = calcPlotTransform(paper, '50', { x0: 0, y0: 0, x1: 1000, y1: 500 }, margin, true, titleH);
  assert.strictEqual(t50Normal.overflow, false);

  // Bounds 0..3000 x 0..500 at 1:100 gives pw = 300 mm > 277 mm -> overflow true
  const t100Wide = calcPlotTransform(paper, '100', { x0: 0, y0: 0, x1: 3000, y1: 500 }, margin, true, titleH);
  assert.strictEqual(t100Wide.pw, 300);
  assert.strictEqual(t100Wide.overflow, true, '300 mm > 277 mm triggers overflow');

  // The same plan at 1:50 on A4 overflows when wider than printable area (600 mm > 277 mm)
  const t50Wide = calcPlotTransform(paper, '50', { x0: 0, y0: 0, x1: 3000, y1: 500 }, margin, true, titleH);
  assert.strictEqual(t50Wide.overflow, true);

  // 'fit' never overflows and fills either width or height exactly
  const tFitWide = calcPlotTransform(paper, 'fit', { x0: 0, y0: 0, x1: 3000, y1: 500 }, margin, true, titleH);
  assert.strictEqual(tFitWide.overflow, false);
  assert.ok(Math.abs(tFitWide.pw - tFitWide.areaW) < 1e-9, 'wide plan fills width exactly');
  assert.ok(tFitWide.ph <= tFitWide.areaH, 'height fits within areaH');

  const tFitTall = calcPlotTransform(paper, 'fit', { x0: 0, y0: 0, x1: 500, y1: 3000 }, margin, true, titleH);
  assert.strictEqual(tFitTall.overflow, false);
  assert.ok(Math.abs(tFitTall.ph - tFitTall.areaH) < 1e-9, 'tall plan fills height exactly');
  assert.ok(tFitTall.pw <= tFitWide.areaW, 'width fits within areaW');

  // center: false places the plan directly at the margin
  const tUncentered = calcPlotTransform(paper, '100', { x0: 0, y0: 0, x1: 1000, y1: 500 }, margin, false, titleH);
  assert.strictEqual(tUncentered.ox, margin, 'ox is placed at margin when uncentered');
  assert.strictEqual(tUncentered.oy, margin, 'oy is placed at margin when uncentered');
});

test('(4) plotBarCm picks first round length >= 25 mm on paper', () => {
  const rounds = [50, 100, 200, 500, 1000, 2000, 5000, 10000];

  assert.strictEqual(plotBarCm(0.1), 500, 'k 0.1 -> 500 cm (50 mm >= 25 mm)');
  assert.strictEqual(plotBarCm(0.2), 200, 'k 0.2 -> 200 cm (40 mm >= 25 mm)');
  assert.strictEqual(plotBarCm(0.05), 500, 'k 0.05 -> 500 cm (25 mm >= 25 mm)');

  // Verify behavior across various scales
  for (const k of [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2]) {
    const expected = rounds.find(c => c * k >= 25) || 10000;
    assert.strictEqual(plotBarCm(k), expected);
  }
});

test('(5) wiring asserts on app.js source and index.html', () => {
  // exportPrint() now just calls openPlotDialog()
  const fnExportPrint = sliceFn('exportPrint');
  assert.match(fnExportPrint, /openPlotDialog\(\)/, 'exportPrint() calls openPlotDialog()');
  assert.doesNotMatch(fnExportPrint, /window\.print/, 'exportPrint() should not call window.print directly');

  // index binding .onclick = exportPrint stays
  assert.ok(html.includes('id="bPrint"'), 'index.html has #bPrint');
  assert.match(js, /\$\('#bPrint'\)\.onclick\s*=\s*exportPrint/, 'exportPrint bound to #bPrint');

  // plotDialogHtml offers data-plot paper / orient / scale / area / margin / center
  const fnDialog = sliceFn('plotDialogHtml');
  for (const p of ['paper', 'orient', 'scale', 'area', 'margin', 'center']) {
    const offered = fnDialog.includes(`data-plot="${p}"`) ||
      (fnDialog.includes('data-plot="${k}"') && (fnDialog.includes(`'${p}'`) || fnDialog.includes(`"${p}"`)));
    assert.ok(offered, `plotDialogHtml offers data-plot ${p}`);
  }

  // data-plot-act win / print / svg buttons
  for (const act of ['win', 'print', 'svg']) {
    assert.ok(fnDialog.includes(`data-plot-act="${act}"`), `plotDialogHtml offers data-plot-act="${act}"`);
  }

  // shows an overflow warning
  assert.match(fnDialog, /t\.overflow/, 'plotDialogHtml checks t.overflow');
  assert.match(fnDialog, /⚠/, 'plotDialogHtml displays overflow warning symbol');

  // plotSheetSvg sizes in mm and clips with #plotclip
  const fnSheet = sliceFn('plotSheetSvg');
  assert.match(fnSheet, /width="\$\{paper\.w\}mm"/, 'svg width sized in mm');
  assert.match(fnSheet, /height="\$\{paper\.h\}mm"/, 'svg height sized in mm');
  assert.match(fnSheet, /<clipPath id="plotclip">/, 'clipPath named plotclip defined');
  assert.match(fnSheet, /clip-path="url\(#plotclip\)"/, 'plan clipped using url(#plotclip)');
  assert.match(fnSheet, /Math\.max\(m,\s*t\.ox\)/, 'clip box computed from plan and margin');
  assert.match(fnSheet, /Math\.min\(m\s*\+\s*t\.areaW,\s*t\.ox\s*\+\s*t\.pw\)/, 'clip box right edge clamped');

  // plotPrint writes @page size rule via plotPageSize with margin:0
  const fnPrint = sliceFn('plotPrint');
  assert.match(fnPrint, /@page\s*\{\s*size:\s*\$\{plotPageSize\(p,\s*paper\)\};\s*margin:\s*0\s*\}/, 'plotPrint writes @page size rule via plotPageSize with margin:0');

  // 'plotwin' tool starts 'plotbox' drag and pointerup stores ui.plot.win and reopens dialog
  assert.match(js, /case 'plotwin':\s*ui\.drag\s*=\s*\{\s*type:\s*'plotbox'/, 'plotwin tool starts plotbox drag');
  assert.match(js, /if\s*\(d\.type === 'plotbox'\)\s*\{[\s\S]*?ui\.plot\.win\s*=[\s\S]*?openPlotDialog\(\)/, 'pointerup stores ui.plot.win and reopens dialog');

  // HINTS and HINTS_EN have plotwin entry
  assert.match(js, /HINTS\s*=\s*\{[\s\S]*?\n\s*plotwin:/, 'HINTS has plotwin entry');
  assert.match(js, /HINTS_EN\s*=\s*\{[\s\S]*?\n\s*plotwin:/, 'HINTS_EN has plotwin entry');
});

test('(6) custom paper sizes beyond A0, orientation, clamping, and @page CSS (issue #246)', () => {
  // Oversized plotter sheet 1800x900 mm
  assert.deepStrictEqual(paperMm({ paper: 'custom', orient: 'landscape', customW: 1800, customH: 900 }), { w: 1800, h: 900 });
  assert.deepStrictEqual(paperMm({ paper: 'custom', orient: 'portrait', customW: 1800, customH: 900 }), { w: 900, h: 1800 });

  // Roll sheet 914x2000 mm respects orientation
  assert.deepStrictEqual(paperMm({ paper: 'custom', orient: 'portrait', customW: 914, customH: 2000 }), { w: 914, h: 2000 });
  assert.deepStrictEqual(paperMm({ paper: 'custom', orient: 'landscape', customW: 914, customH: 2000 }), { w: 2000, h: 914 });

  // Clamping & invalid fallbacks
  assert.deepStrictEqual(paperMm({ paper: 'custom', orient: 'landscape', customW: 99999, customH: 10 }), { w: PLOT_PAPER_MAX, h: PLOT_PAPER_MIN });
  assert.deepStrictEqual(paperMm({ paper: 'custom', orient: 'landscape', customW: -100, customH: '' }), { w: 1500, h: 1000 });

  // @page CSS size: ISO keeps name+orient, custom emits exact mm dimensions
  assert.strictEqual(plotPageSize({ paper: 'a3', orient: 'landscape' }), 'A3 landscape');
  assert.strictEqual(plotPageSize({ paper: 'a4', orient: 'portrait' }), 'A4 portrait');
  assert.strictEqual(plotPageSize({ paper: 'custom', orient: 'landscape', customW: 1800, customH: 900 }), '1800mm 900mm');
  assert.strictEqual(plotPageSize({ paper: 'custom', orient: 'portrait', customW: 1800, customH: 900 }), '900mm 1800mm');

  // Title-block label
  assert.strictEqual(plotPaperLabel({ paper: 'custom', orient: 'landscape', customW: 1800, customH: 900 }), 'Custom 1800×900 mm');
  assert.strictEqual(plotPaperLabel({ paper: 'a0', orient: 'landscape' }), 'A0 landscape');
});

test('(7) custom 1:N scale in calcPlotTransform and plotSheetSvg output (issue #246)', () => {
  const big = paperMm({ paper: 'custom', orient: 'landscape', customW: 1800, customH: 900 });
  const bounds = { x0: 0, y0: 0, x1: 2000, y1: 1000 };

  // 1:25 -> k = 0.4 mm/cm (2000 cm = 800 mm, 1000 cm = 400 mm -> fits on 1800x900)
  const t25 = calcPlotTransform(big, 'custom', bounds, 10, true, PLOT_TITLE_MM, 25);
  assert.strictEqual(t25.k, 0.4);
  assert.strictEqual(t25.pw, 800);
  assert.strictEqual(t25.ph, 400);
  assert.strictEqual(t25.overflow, false);

  // 1:1000 -> k = 0.01 mm/cm (2000 cm = 20 mm)
  const t1000 = calcPlotTransform(big, 'custom', bounds, 10, true, PLOT_TITLE_MM, 1000);
  assert.strictEqual(t1000.k, 0.01);
  assert.strictEqual(t1000.pw, 20);

  // Invalid / out-of-range custom scales clamp safely
  assert.strictEqual(plotScaleDen('custom', 0), 100);
  assert.strictEqual(plotScaleDen('custom', -50), 100);
  assert.strictEqual(plotScaleDen('custom', 99999), PLOT_SCALE_MAX);
  assert.strictEqual(plotScaleDen('custom', 0.2), PLOT_SCALE_MIN);
  assert.strictEqual(plotScaleDen('fit', 25), null);

  // plotSheetSvg emits physical mm dimensions, viewBox, scale transform, and title-block text
  const sh25 = plotSheetSvg({ paper: 'custom', orient: 'landscape', customW: 1800, customH: 900, scale: 'custom', customScale: 25, area: 'all', margin: 10, center: true });
  assert.ok(sh25.svg.includes('width="1800mm" height="900mm"'), 'custom sheet SVG width/height in mm');
  assert.ok(sh25.svg.includes('viewBox="0 0 1800 900"'), 'custom sheet SVG viewBox in mm');
  assert.ok(sh25.svg.includes('scale(0.4)'), '1:25 plan transform uses k = 0.4');
  assert.ok(sh25.svg.includes('Scale 1:25'), 'title block shows custom 1:25 scale');
  assert.ok(sh25.svg.includes('Custom 1800×900 mm'), 'title block shows custom sheet dimensions');

  const sh1000 = plotSheetSvg({ paper: 'custom', orient: 'portrait', customW: 1800, customH: 900, scale: 'custom', customScale: 1000, area: 'all', margin: 10, center: false });
  assert.ok(sh1000.svg.includes('width="900mm" height="1800mm"'), 'portrait custom sheet swaps width/height');
  assert.ok(sh1000.svg.includes('scale(0.01)'), '1:1000 plan transform uses k = 0.01');
  assert.ok(sh1000.svg.includes('Scale 1:1000'), 'title block shows custom 1:1000 scale');
  assert.ok(sh1000.svg.includes('Custom 900×1800 mm'), 'title block shows swapped custom dimensions');

  // Dialog HTML exposes custom paper and custom scale inputs
  const fnDialog = sliceFn('plotDialogHtml');
  assert.ok(fnDialog.includes('data-plot="customW"'), 'plotDialogHtml offers customW input');
  assert.ok(fnDialog.includes('data-plot="customH"'), 'plotDialogHtml offers customH input');
  assert.ok(fnDialog.includes('data-plot="customScale"'), 'plotDialogHtml offers customScale input');
});
