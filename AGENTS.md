# AGENTS.md — Developer & AI-Agent Guide

Authoritative guide for anyone (human or AI) modifying **Kat Planı Çizici**, a client-side 2D/3D floor planner.

- **Live app:** <https://mewego.github.io/floorplanner/>
- **Repo:** <https://github.com/MeWeGo/floorplanner> (branch `main`; the deploy publishes only `index.html`, `js/`, `style.css`, `privacy.html` and the PWA files)

---

## 1. Project at a Glance

| Item | Value |
| :-- | :-- |
| Type | Static single-page web app — no backend, no build step, no package manager |
| Language | Vanilla JavaScript (global scope, `'use strict'`), HTML, CSS |
| UI language | **Bilingual: Turkish & English (`tr` / `en`)** — auto-detected from `navigator.language`, toggled via `#bLang`, saved in `localStorage['fp_lang']` |
| Rendering | 2D → SVG (re-rendered from state) · 3D → Three.js r128 + OrbitControls (CDN) |
| Storage | IndexedDB (`FloorPlannerDB`) + JSON import/export; `localStorage` for theme, language and Drive sync settings; optional Google Drive sync and share links ([docs/subsystems/storage-sync.md](docs/subsystems/storage-sync.md) *Project sync*) |
| Units | **Everything is centimetres.** Y axis points **down** (SVG convention). Feet and inches are a per-browser *display / input* unit only (#194) |

### Files

| File | Responsibility |
| :-- | :-- |
| `index.html` | DOM shell. Element **ids are the contract** with `app.js` (see §6) |
| `style.css` | CSS variables for chrome theming; layout; components |
| `js/*.js` ("app.js") | The entire application: plain scripts sharing one global scope, loaded in order by `index.html` (see §5 *App files*) |
| `mcp/server.js` | **Optional** zero-dependency MCP server (stdio) so AI agents can create/edit plans as JSON — see [docs/subsystems/storage-sync.md](docs/subsystems/storage-sync.md) |
| `mcp/bridge.js` | Optional local HTTP bridge: SSE plan sync + user request queue (the client lives in `app.js`) — see [docs/subsystems/storage-sync.md](docs/subsystems/storage-sync.md) |
| `mcp/README.md` | MCP client setup (Claude Desktop, OpenCode, Cursor) + tool reference |
| `revit/` | **Optional** pyRevit add-in that builds native Revit elements from the app's ⬇ Revit export (`revit/README.md`); never loaded by `app.js` |
| `presence/` | **Optional** Cloudflare Worker + Durable Objects (`worker.mjs`, `wrangler.toml`, `README.md`) for the live online-users badge (`PresenceRoom`), real-time simultaneous editing rooms (`CollabRoom`) and the community furniture store (`FurnStore`) |
| `opencode.jsonc` | Registers `mcp/server.js` as a project-local OpenCode MCP server |
| `tests/` | Zero-dependency test suite (`node --test tests/*.test.js`, `node tests/browser-smoke.js`) — see §10 |
| `tools/` | Zero-dependency dev scripts: `check.js` (all pre-commit checks in one command), `sync-blocks.js` (copies the shared marker blocks from `js/` into `mcp/server.js` and `presence/worker.mjs`) |
| `docs/subsystems/` | Per-subsystem notes (index in §8) |
| `.claude/settings.json` | Claude Code permission allowlist for the read-only / test commands above |
| `.github/workflows/` | `ci.yml` (tests) and `deploy.yml` (test-gated Pages publish) — see §12 |
| `sw.js`, `manifest.webmanifest`, `icon*.png`, `icon.svg` | Install as an app + offline (#203): hand-written service worker, web app manifest and icons; published by deploy.yml (which stamps the build id into `sw.js`) |
| `privacy.html` | Bilingual privacy policy (no script), linked from the ☁ Sync dialog and required by the Google OAuth consent screen; deployed next to the app |
| `archive/legacy-index.html` | Original prototype. **Do not edit**; kept for reference only, never deployed |
| `LICENSE.md` | PolyForm Noncommercial 1.0.0 + the `Required Notice` copyright line. Do not edit the license text |
| `README.md` | User-facing docs. Keep shortcuts / features in sync with the code |
| `.github/ISSUE_GUIDE.md` | How to write a GitHub issue (title, templates, rules, checklist) — see §13 |

---

## 2. Golden Rules (read first)

> **Product principle:** the app is made for **ease of use** by non-experts and is **optimised as far as possible while preserving every feature**. Prefer sensible defaults and automatic behaviour over new dialogs, modes and settings; keep pro-only extras behind advanced options. Keep hot paths cheap (render, mouse-move, 3D build): no per-frame allocation, do work lazily. Never remove an existing feature to simplify — streamline or tuck it away instead.

1. **No dependencies, no build.** Do not introduce npm, bundlers, frameworks or TypeScript. The app must work by double-clicking `index.html`. The only exception is the optional `mcp/` tooling, which is also zero-dependency Node and must never be loaded by `app.js`.
2. **Keep all UI text bilingual (`tr` / `en`)** using `L('Türkçe', 'English')` (labels, toasts, prompts, modal text, catalog items). Code identifiers and comments may be English or Turkish — match the surrounding code.
3. **State is the single source of truth.** Mutate `P` (project) → call `commit()` → call `refresh()`/`render()`. Never read geometry back from the DOM.
4. **Always `commit()` after a completed user action** (not on every mousemove) so undo/redo and autosave work.
5. **Never hardcode plan colors** in SVG builders — use `pal()` (see §7). Exports must stay on white paper.
6. **Do not break the export pipeline:** `exportSvg()` sets `ui.exporting = true` and `view.z = 0.5` while calling builders; builders must be pure functions of `(object, live)`.
7. **Preserve existing comments/docstrings** unrelated to your change.
8. Run `node tools/check.js --smoke` (= syntax, shared blocks, `node --test tests/*.test.js`, `node tests/browser-smoke.js`; `--smoke <text>` runs only matching smoke checks while iterating) before every commit, then verify visually what tests cannot judge (see §10).
9. **Docs live next to the code they describe.** AGENTS.md holds the rules and architecture; each subsystem has its own file in `docs/subsystems/` (index in §8). A change to a subsystem updates that file in the same commit.

---

## 3. Data Model

All persisted state lives in one object `P` (the *project*). It is JSON-serialisable and is exactly what gets saved to IndexedDB / exported as `.json`.

```jsonc
P = {
  "v": 2,                       // schema version
  "name": "Yeni Proje",
  "grid": 10,                   // grid step in cm (any number 1..10000)
  "gridType": "square",         // "square" | "triangle" | "dots" | "none"
  "wallT": 20,                  // default wall thickness (cm) for new walls
  "wallH": 270,                 // default wall height (cm) for new walls / floor pitch in 3D
  "bg": null | { "img": "<image id>", "x": 0, "y": 0, "w": 1200, "h": 800, "op": 0.5, "lock"?: true },   // image bytes in IndexedDB 'textures' (see *Storage* in docs/subsystems/storage-sync.md); old saves / links / JSON files carry "src": "<dataURL>" instead
  "layers": [ { "id": "0", "name": "Varsayılan", "color": "#64748b", "vis": true, "lock": false, "print": true, "z"?: 150 }, … ],   // drawing layers (issue #32); "0" = Default, cannot be deleted; z = layer height (cm, ±500)
  "activeLayer": "0",            // new objects are stamped with it (any object may carry "layer": id; absent = "0")
  "group"?: "Ahsen’s projects",   // optional project group (≤ 40 chars, cleanGroup in normalizeProject; absent = no group): gathers tabs and My Projects sections
  "qty"?: { "prices"?: { "fin:wood": 45, "op:door:90x210": 3500 }, "links"?: { "op:door:90x210": "https://…" } },   // optional unit prices and product links per quantities line (#199)
  "lib"?: { "shapes": […], "presets": […], "models"?: [ { id, name, w, d, h, tris, m:[{ c, o?, v, i }] } ] },   // project library; models = imported GLB meshes, furniture refers to one with "mdl": id
  "site"?: { "lat": 41.01, "lon": 28.98, "tz"?: 3, "north"?: 15, "dst"?: "eu|us|au|none" },   // optional project location + true north (° clockwise from plan up) for the 3D sun (#205)
  "lw": { "wall"?: 3, "op"?: 2, "furn"?: 0.5, "room"?: 1.5, "anno"?: 0.75 },   // optional line-weight multipliers (LW_STEPS), absent = ×1
  "textures": [ { "id": "…", "name": "…", "w": 60, "h": 60 }, … ],   // custom texture metadata (issue #40); image data lives in IndexedDB
  "floors": [ Floor, ... ]
}

Floor = {
  "id": "…", "name": "Zemin Kat", "slabFloor": "none", "slabColor": null,   // 3D slab finish (same kinds as room floors)
  "wallH"?: 350, "glass"?: "clear|frosted", "noSlab"?: true,   // optional per-floor wall height (#59; absent = P.wallH), glass kind when slabFloor is "glass" (#57) and noSlab = no automatic floor slab
  "walls":  [ { id, a:{x,y}, b:{x,y}, t, h, wt?:"solid|curtain|railing|fence", mul?:cm, mulN?:n (curtain mullions, #71), vf?:{ 1?:cfg, 2?:cfg } (ventilated facade cladding per face, #239: mat, pw, ph, pt, gap, col, ins?, prof?, air?, sp?, anc?), comp?:[{ role, t, col?, fin?, name? }] (compound layers, #236; also on slabs, rooms and roofs, thickness = layer sum), rs?:"bars|glass|cable|solid" (railing style; also on stairs / ramps), color?:"#hex" (paint; absent = theme default), c1?/c2?:"#hex", f1?/f2?:"tile|…|tex:<id>" (per-face paint / finish, see *Wall faces*), elev?:cm (base offset from the floor, may be negative; absent = 0), top?:[[t, h], …] | [[t, hP, hM], …] (sloped / transversely beveled top profile, #96/#176/#178; solid & curtain walls), pivot?:"a|b", angles?:[deg,…], posIdx?:0 } ],
  "ops":    [ { id, wall:<wallId>, d, w, h, sill, type, flip:0|1, side:1|-1, open?:0|90, mat?:"wood|glass|paneled|metal", color?:"#hex", frameCol?:"#hex", glass?:"clear|frosted" } ],   // doors & windows
  "furn":   [ { id, type, name, icon, k, w, d, h, color, x, y, rot, label, stepN?, stairType?:"straight|l|u|spiral", railing?:"none|left|right|both", rampType?:"accessible|vehicle|landscape",   // stair fields for k:"stairs" (#33); ramps (k:"ramp", #58) use rampType + railing
                pts?:[{x,y},…] (custom polygon / hexagonal footprint for Draw Roof, #175, local cm around x,y), faces?:[[[x,y,z],…],…], fbase?:{w,d,h} (k:"roof" only: IFC roof faces, local cm, z from the item base),
                parts?:[{ name?, type:"box|cyl|sphere|extrude", x, y, z, w, d, h, rot?, rx?, ry?, color?, mat?:"gloss|metal|glass", axis?:"x|y", pts? }], pbase?:{w,d,h}, partsV?:1, rx?, ry? (item tilt, see §8) } ],   // multi-part furniture (see §8)
  "rooms":  [ { id, name, color, wb?:"<sig>" (follows its walls, #201; legacy 1), floor:"none|wood|tile|carpet|marble|concrete|stone|grass|water|gravel|deck|asphalt|glass|tex:<id>", glass?:"clear|frosted", slabT?:20, pts:[{x,y},…], vars?:[{ label, poses:{id:pose}, base?, draft? }], vIdx?:0 } ],
  "slabs":  [ { id, name, floor:"concrete|…", glass?:"clear|frosted", color:null|"#hex", t:20, off:0, pts:[{x,y},…] } ],   // free slabs: balconies / terraces (issue #22)
  "zones":  [ { id, zt:"parcel|road|path|drive|lawn|patio|gravel|water|cut", dep?:cm (cut = ground excavation, #243), name?, pts:[{x,y},…], floor?, color?, curb?, setback?, sb?:[cm per edge] } ],   // site parcel + outdoor zones (#150): not rooms
  "voids":  [ { id, name, type:"stair|shaft|atrium", pts:[{x,y},…] } ],                     // holes in this floor's slab (issue #23)
  "sections": [ { id, name:"A", a:{x,y}, b:{x,y}, dir:1|-1 } ],
  "axes":     [ { id, name:"1"|"A", a:{x,y}, b:{x,y}, bub?:"a"|"b"|"none" } ],                // structural axes (aks), 2D only                            // section lines (issue #30); view direction = normal of a→b × dir
  "dims":   [ { id, a:{x,y}, b:{x,y}, off, auto?:1 } ],   // auto = made by 📐 Auto-dimension (#200), replaced on the next run
  "texts":  [ { id, x, y, text, size, color, rot, note?:{ by?, at?, done?, re?:[{ by?, at?, text }] } } ],   // note = a plan comment (pin), never exported
  "sketches": [ { id, pts:[{x,y},…], w, color } ],  // pen tool: freehand strokes (already simplified)
  "drafts": [ { id, shape:"pline|circle|arc", pts:[{x,y},…], closed?, w, dash?:"dashed|dotted|center", color?, fill?:"solid|hatch", fillCol? } ]   // 2D-only drafting (#83): never built in 3D
}
```
*(Any floor object above may carry `hidden?: true` (#174) to hide it from 2D, 3D, exports, picking and snapping until restored from the Hidden items panel.)*
`Floor.groups` = `[ { id, vars: [{ label, poses: {id: pose}, base?, draft? }], idx } ]` — adjustable layout records for grouped objects (see *Adjustable layouts* in [docs/subsystems/objects.md](docs/subsystems/objects.md)).

Key semantics:

- **Adjustable-angle (hinged) walls:** any wall may have `pivot` (`'a'` default or `'b'`) as its fixed point, `angles` (array of preset angles in degrees `0..360`), and `posIdx` (active position index). Clicking a hinged wall in 2D (`pointerup` without drag) or 3D (`Raycaster`) cycles `posIdx` (`1 → 2 → 3 → 1`) via `cycleWallPos(w)`. Dragging the `wrot` handle rotates the free end around `w[wallPivot(w)]` at constant length and updates `w.angles[w.posIdx]`.
- **Openings (`ops`)** are *parametric on a wall*: `d` = distance in cm from the wall's `a` end to the opening's **centre**. Moving/resizing/rotating a wall moves its openings automatically. Deleting a wall deletes its openings (`deleteIds`).
- `op.type` ∈ `door | double | slide | arch | window`. `side` (+1/−1) = which side the door swings to (local +Y = wall normal `(-uy, ux)`); `flip` mirrors the hinge / sliding direction. Clicking a door in 2D or 3D toggles `open` (`door`/`double` swing 90°, `slide` slides open).
- **Furniture** `k` ∈ `rect | round | stairs | bed | sofa` selects the 2D/3D shape. `rot` is degrees, clockwise on screen. "Back" of an item is local −Y (used by `magnet()`).
- **Rooms** are polygons. A room made by detection (`autoRoomAt`: the Auto Room tool, templates, **↻ Redetect**) carries `wb` = the signature of its last detected corners (`roomWbSig` / `roomWbSet`; `1` in older saves) and **follows its walls** (#201): `commit()` → `followRooms()` compares the active floor's wall signature (`wallSigOf`, kept in `wallSig`, not in `P`) with the last one and re-detects every bound room (`roomFollows`: not hidden, no own `vars`, not in a group with layouts) from a point inside its old outline (`roomRedetect`). A leak / failure keeps the old corners and toasts one bilingual warning, once per room until it is found again (`wbWarned`). A room whose corners no longer match its signature (dragged, pasted, rotated, mirrored or scaled on its own) loses `wb` on the next `commit()` and becomes free. `wallSigReset()` (restore / undo / redo, `loadProject`, `activateTab`) only moves the baseline. Manually drawn rooms have no `wb`; dragging a room corner / edge handle (`doHandle`) drops it; the room panel's **🔗 Follow its walls** (`roomwb`) toggles it (turning it on re-detects at once). Not built: live updates during the drag, slabs / zones following walls. Guard: smoke check "rooms that follow their walls".
- IDs are 7-char random strings from `uid()`; ids are unique across all kinds, so `find(id)` can search every array.
- Missing fields on old projects are defaulted in `loadProject()` (e.g. `gridType`, floor arrays). **When adding a field, add a default there** so old saves/JSON still load.

### Registries (constants near the top of `js/core.js`)

| Constant | Purpose |
| :-- | :-- |
| `CAT_DEFS` → `CATALOG`, `BYID` | Furniture catalogue `[id, catIndex, name, w, d, h3D, icon, shape, color]` |
| `OPENINGS`, `OPDEF` | Door/window presets |
| `CATS`, `LIBCATS` | Library categories (`LIBCATS[0]` = "Kapı & Pencere") |
| `FLOORS` | Floor-pattern names; patterns defined in `defsSvg()` |
| `KINDS` | Map array-name → kind (`walls→wall`, `ops→op`, …) used by `find`, selection, bbox |
| `TOOLS`, `HINTS` | Toolbar buttons and HUD hint text |
| `TEMPLATES` | Starter plans built through `tplCtx()` helpers |

---

## 4. Runtime State (module-level variables)

| Variable | Meaning |
| :-- | :-- |
| `P`, `fi` | Current project, current floor index (`F()` returns `P.floors[fi]`) |
| `hist[]`, `hi` | Undo stack of `JSON.stringify(P)` snapshots (max 150) and pointer |
| `view {x,y,z}` | Pan (px) and zoom (px per cm). World→screen: `s = w*z + view` |
| `tool`, `sel[]`, `placing` | Active tool, selected ids, item currently being placed |
| `ui` | Transient UI state: `snap, angle, dims, cur, raw, draw, typed, drag, space, cat, q, view3d, v3dFloor, dimStart, polyPts, calib, clip, ghost, exporting, btn, lastE, pen, shot` |
| `layersVis` | Layer visibility (`bg, rooms, walls, furn, furnLabel, furnIcon, dims, sketch, underlay, north, notes`) — view-only, not persisted. `furnLabel` / `furnIcon` (#84) hide only the label text / emoji in `furnSvg` (canvas and every 2D export); the furniture data is untouched |
| `underlay` | Floor underlay view settings `{ floor: 'prev' or a floor id, op }` (issue #26) — view-only, not persisted |
| `tabs[]`, `tabIdx` | Open project tabs (issue #17): `{ id, P, hist, hi, fi, view, sel }` per tab; the **active** tab's live state is the globals above |
| `T3` | Three.js context `{r, scene, cam, ctl, run}` (lazy-created) |

`tool` values: `select pan wall rect room poly slab void roofd place dim text note pen draft eraser trim mirror section calib` (`door`/`window`/`furn` toolbar buttons map to `tool='place'` with `placing`).

---

## 5. Architecture & Data Flow

```
 pointer / keyboard / panel input
            │
            ▼
   mutate P (walls, ops, furn, …)
            │
            ├── mid-drag ─────────► render()                    (no history)
            │
            └── action finished ──► commit()  ─► hist push + autosave (IndexedDB, debounced 350 ms)
                                       │
                                       ▼
                                   refresh() = render() + renderProps() + renderFloors() + updateTools()
```

### App files (`js/`, loaded in this order by `index.html`)

The app is plain classic scripts sharing **one global scope** (`'use strict'` at the top of each). Docs and tests call them together **"app.js"**: `read('app.js')` in `tests/helpers/repo.js` joins them in load order, so `fnSrcOf(read('app.js'), name)` finds a function in any file. The files are consecutive slices of the old single file, so the code order is unchanged.

| File | Contents (key functions) |
| :-- | :-- |
| `core.js` | safe storage, i18n (`L`), catalogue / openings, project state (`newProject`, `F`, `find`), geometry, IndexedDB, history (`commit`, `restore`, `loadProject`), change history, drawing layers, custom textures, door materials, project tabs |
| `plan-svg.js` | view (`w2s`, `applyView`, `zoomAt`), `pal`, grid, SVG builders (`wallSvg`, `opSvg`, `furnBody`, …), roofs, sloped wall tops, light symbols, stairs, ramps |
| `parts-engine.js` | the shared PARTS-ENGINE block |
| `ifc-import.js` / `dxf-import.js` / `dxf-export.js` | the shared IFC-IMPORT / DXF-IMPORT blocks and the DXF-EXPORT block |
| `plan-tools.js` | parts / furniture plan symbols, `furnSvg`, `dimSvg`, `textSvg`, drafting, line weights, `layerStrings` / `render`, snapping, stair alignment, accordion / bellows walls, `mk*` factories, wall length, trim, room detection, auto-dimensions, slabs, tools (`setTool`), `drawPreview` |
| `interaction.js` | pointer handlers (`cvDown` / `cvMove` / `cvUp`), overlap picking, object action registry, shapes, moving (`startMove` / `doMove`) |
| `panel.js` | properties panel (`renderProps`, `applyProp`) |
| `library.js` | library, presets, community store |
| `edit.js` | floors, clipboard, group editing, cross-floor groups, layouts, touch bar, keyboard, command line |
| `dialogs-ai.js` | `openModal`, ask dialogs, AI help, guided tour, AI bridge client |
| `bim-sync.js` | Revit / IFC export, IFC-or-Revit dialog, share links / QR, Google Drive sync |
| `collab.js` | online counter, live rooms, live walkers |
| `notes.js` | plan comments (💬 pins, replies, list) |
| `plan-check.js` | plan check rules (pure geometry) |
| `export-2d.js` | templates (starter and own), quantities, `exportSvg`, sections / elevations (`archPrims`), axes, plot dialog |
| `render3d.js` | 3D render export, lights (#121), night renders, render studio, sky, night mode, texture dialog |
| `furniture-studio.js` | the furniture studio |
| `view3d.js` | `show3D`, terrain, camera projection, walk mode, live view, 3D ground, `realLook`, mirrors |
| `tour-video.js` | 3D tour video recorder |
| `gltf.js` | GLB / glTF export and import, imported furniture models |
| `models3d.js` | `furn3D` models, model surfaces |
| `scene3d.js` | GPU cache, `build3D`, 3D selection, size arrows, placing and drawing tools in 3D |
| `boot.js` | `applyLangUI`, toolbar wiring, service worker, 3D prewarm, intro, the async startup |

**Load order is code order.** Code that runs while a file loads (a `const` initialiser, an IIFE, a call at top level) may only use what earlier files (or earlier lines of the same file) define: a function declaration is hoisted only inside its own file. Functions called later (event handlers, `render()`) can live anywhere. A new file needs a `<script>` tag in `index.html` and an entry in `sw.js` `SHELL` (`tests/syntax.test.js` and `tests/pwa.test.js` check both); `deploy.yml` copies the whole `js/` folder.

### Rendering pipeline
`render()` rebuilds SVG layer strings (`layerStrings(f, live=true)`) into fixed groups: `gBg, gGrid, gRooms, gWalls, gOps, gFurn, gDims, gTexts, gSketch, gSel, gPv` (z-order bottom → top). `gPv` (preview) is redrawn alone by `drawPreview()` on mouse-move. Hit-testing uses `data-id` (objects) and `data-h` (handles) attributes with `e.target.closest(...)`; invisible `stroke="transparent"` / `fill="transparent"` shapes provide generous hit areas.

**Once per frame.** Hot paths (pan, wheel zoom, `doMove` / `doHandle`, live panel `input`) call `scheduleRender()` instead of `render()`: one `requestAnimationFrame` draw per frame however many events arrive. `scheduleRender(false)` (pan) only runs `renderView()` = `applyView()` + `gridSvg()` — layers are in world coordinates, so the transform moves them (0.2 ms vs ~150 ms for a full render of a large plan). A synchronous `render()` cancels any pending frame, so `commit()` + `refresh()` on pointer-up always draws the final state. Only `gridSvg()` and `cullFurn2D()` read `view.x / view.y`; builders must not cull to the viewport (pan does not re-run them), which is why furniture culling toggles `display` on the existing nodes instead.

**Zoom preview + unchanged layers.** Building the layer strings is cheap (~1 ms on a large IFC plan); the browser parsing and repainting them is not (~15 ms+, worse in normal 2D than CAD because of fills, patterns and detailed furniture). So: `zoomAt` and the touch pinch call `zoomPreview()`, which only does `scheduleRender(false)` (transform + grid, like pan) and one full render `ZOOM_SETTLE` (140 ms) after the last step, so strokes and labels are sharpened once instead of on every wheel notch. `render()` writes every group through `setLayerHtml(id, html)`, which skips the DOM when the markup is unchanged (a furniture drag no longer re-parses walls, rooms and dimensions every frame). `#gFurn` goes through `setLayerItems(id, items)` with `layerStrings(…).furnParts` (one single-root chunk per item): when the count is unchanged only the chunks whose markup changed are re-parsed, so dragging one item in a 20 000-element furniture layer no longer re-parses all of it (~450 → ~95 ms a frame). `furnBox` (a rough circle per chunk) drives `cullFurn2D()`, run by `render()` and by every `renderView()` pan frame: chunks outside the view plus half a screen get `display: none` (they stay in the DOM, so queries and selection keep working; exports build from the strings). A drag frame on a large plan is now mostly the browser repainting the SVG (textured slab fills included); only a canvas / split-layer renderer would go further. Nothing else may write into `#defs` / `#gBg` … `#gSel` or edit their elements in place — the cache would go stale; write through `setLayerHtml` / `setLayerItems` or re-render. Guard: the smoke check "2D speed: …".

**Drag layer.** During a furniture-only move / resize, `render()` takes a fast path (`dragLive` in `plan-tools.js`): the dragged items, `#gSel` and `#gPv` live in `#cvLive` (an SVG over `#cv`, `pointer-events: none`, its own compositing layer, transform kept in step by `applyView`) and `#cv` is not touched, so the browser does not repaint the plan. Code that writes `#gSel` / `#gPv` must look them up by id (they move between `#world` and `#worldLive`). `applyView()` skips unchanged attributes (`setAttrIf`): re-setting the same `transform` on `#world` repainted the whole plan. Details: *Moving things* in [docs/subsystems/plan-2d.md](docs/subsystems/plan-2d.md).

When `live=false` (export, thumbnails) builders omit `data-id` and hit shapes.

---

## 6. DOM Contract (`index.html` ids used by `app.js`)

Do not rename without updating `app.js`:

`sUnits, lblUnits, pname, ptabs, bNew, bProjects, bSync, bSave, bOpen, bDl, dlMenu, dlHImg, dlHFile, bJson, bDxf, bIfc, bGlb, bRevit, bQty, bUndo, bRedo, bPng, bSvg, bPrint, b2d, bCad, b3d, b3dFit, b3dTop, b3dEye, b3dShot, b3dLive, b3dFloors, bInspect, bTheme, bAi, bHelp, fileOpen, fileBg, tools, lib, search, cats, items, cv, defs, world, gBg…gPv, v3d, hud, zIn, zOut, zFit, toast, props, floors, cSnap, cAngle, lblAngle, cDims, cOutline, lblOutline, sLayer, lblLayer, b3dN, b3dE, b3dS, b3dW, b3dStudio, b3dVideo, northHud, sGridType, sGrid, lblGridCustom, iGridCustom, coords, gridlbl, zoomlbl, onlineWrap, onlineCnt, modalbg, modal`.

Properties-panel inputs carry `data-k` (kind: `wall|op|furn|room|dim|text|proj|bg|layer`) and `data-p` (property). `applyProp()` handles `input` (live, no history) and `change` (commit).

---

## 7. Theming (Dark / Light)

- Chrome (panels, buttons) uses CSS variables in `style.css`: dark in `:root`, light in `[data-theme=light]`. `--stage-bg` / `--cv-bg` colour the stage, canvas, 3D container and thumbnails.
- Plan graphics use **`pal()`** in `app.js`, which returns a palette (`wall, stroke, gMin, gMaj, text, sub, halo, dim, glass, swing, roomOp, furnOp, wood, tile, carpet, marble, concrete, stone, …`).
  - `pal()` honours `ui.exporting`: when true it **always returns the light palette** so PNG/SVG/PDF are print-ready.
  - Door/window cut-outs are filled with `pal().bg` so they "erase" the wall; keep that in sync with `--cv-bg`.
- The theme button (`bTheme`) toggles `data-theme`, persists to `localStorage['fp_theme']`, calls `render()` and rebuilds 3D if open.
- `build3D()` reads `isLight()` for sky, ground, slab, wall colour and edge lines.

**Adding a new drawable?** Pull every colour from `pal()`, give text a `paint-order="stroke"` halo using `pal().halo`, and test in both themes.

---

## 8. Subsystem Notes

Each subsystem is documented in its own file under `docs/subsystems/`. **Read the file for the area you are about to change** (search it for the function names you touch), and update it in the same commit when behaviour, fields or guards change.

- [`docs/subsystems/plan-2d.md`](docs/subsystems/plan-2d.md) — **2D plan: drawing, snapping & editing**: Snapping · Grids · Wall corners (`wallJoints`, issue #14) · Numeric wall length · Trim / split / corner · Moving things · Handles · Mirror & scale · Layering / overlapping objects · Room detection · One-click dimensions · 2D drafting · Structural axes (aks) · Line weights · Drawing layers · Sections & elevations · Imperial units
- [`docs/subsystems/walls.md`](docs/subsystems/walls.md) — **Walls**: Wall types: curtain mullions, railings & fences · Curved walls · Accordion walls (stretch to fill a gap) · Bellows corridor (fill between a wall's first and current position) · Sloped wall tops · Wall faces: separate paint and finish per side · Compound layers (#236) · Ventilated facade cladding (#239) · Wall base offset · Per-floor wall height
- [`docs/subsystems/floors-site.md`](docs/subsystems/floors-site.md) — **Floors, slabs, ground & site**: Free slabs & floor voids · Floor slab on / off · Basements & floor levels · Sloped surfaces (height points) · 3D ground surface, datum & terrain · Site parcel & outdoor zones · Floor finishes & custom textures
- [`docs/subsystems/objects.md`](docs/subsystems/objects.md) — **Furniture, stairs, roofs, openings & library**: Parametric stairs · Ramps · Height above floor · Parametric roofs · Door materials · Multi-part furniture (programmable furniture, parts schema v1) · All-axis rotation (parts and furniture items) · Library presets · Library size filter · Community furniture store · Adjustable layouts & groups (vars)
- [`docs/subsystems/3d.md`](docs/subsystems/3d.md) — **3D view, rendering & lighting**: 3D selection → side panel · Live realistic 3D view · Realistic look: materials, textures, lighting · Model surfaces: sub-part materials & procedural textures · Light fixtures · Mirror reflections · Night mode · Sun from location, date and time · 3D interaction notes · 3D
- [`docs/subsystems/ui.md`](docs/subsystems/ui.md) — **App UI: dialogs, panels, tabs, commands**: Dialogs, menus and keyboard access · First-run guided tour · Properties panel: pinned actions, basic and advanced · Changes history · Command line · Cinematic entrance · Download menu · Project groups · Project tabs · Quantities & shopping list
- [`docs/subsystems/import-export.md`](docs/subsystems/import-export.md) — **Import & export (PNG/SVG/PDF, IFC, DXF, Revit)**: Export · Revit export + pyRevit add-in (floor planner → Revit) · IFC export (IFC4) · IFC import (Revit / BIM) · DXF import (AutoCAD / CAD drawings) · DXF export
- [`docs/subsystems/storage-sync.md`](docs/subsystems/storage-sync.md) — **Storage, offline, sync & MCP**: Storage · Install as an app & offline · Project sync: Google Drive, share links, windows · MCP server

## 9. Common Tasks (recipes)

### Add a furniture item
For a part-based item, also add a parts generator to `CAT_PARTS` in **both** `app.js` and `mcp/server.js` (put the generator inside the shared `PARTS-ENGINE` block). Append a row to `CAT_DEFS`: `['id', catIndex, 'Türkçe Ad', w, d, h3D, 'emoji', 'rect|round|bed|sofa|stairs', '#hexColor', 'English Name']`. Optionally reference it in a template via `c.fu('id', x, y, rot)`. For a new *shape kind*, extend `furnBody()` (2D) **and** the `build3D()` furniture branch.

### Add a door/window type
Add to `OPENINGS` (`id,name,en,w,h,sill,icon`), map its `id` to a `type` in `opType()`, draw it in `opSvg()` (use `pal()`), add a 3D representation in `build3D()` if needed, and add the option to the `type` `<select>` in `renderProps()`.

### Add a property to an object
1. Default it in the `mk*` factory **and** `loadProject()` (back-compat).
2. Add an input in `renderProps()` with `data-k`/`data-p` using `fld(L('TR', 'EN'), ...)`.
3. Use it in the SVG builder (and `build3D` if relevant).
4. `applyProp` already handles generic `o[p] = v`; add special cases only if needed.

### Add a tool
Add to `TOOLS` (`['id', 'icon', 'TR', 'Key', 'EN']`) + `HINTS` / `HINTS_EN`, handle it in the `pointerdown` `switch(tool)` (and `pointermove/up` if it drags), draw previews in `drawPreview()`, add a key in the `map` object in the `keydown` handler, document it in `helpModal()` and the README shortcut table.

### Add a grid type
Add `<option>` in `index.html#sGridType`; add patterns in `defsSvg()`, selection in `gridSvg()`, snapping in `snapToGrid()`, and (if angular) the angle step in `snapPt()` / label in `syncGridUI`.

### Add a template
Push an entry to `TEMPLATES` using `tplCtx()` helpers: `rect(x0,y0,x1,y1)` returns `[top,right,bottom,left]` walls, `W()` extra walls, `op(wall, d, openingId, extra)`, `fu()`, `room(x,y,name,color,floor)`. Door `side=1` on the outer rectangle swings **inward**. Check the thumbnail renders (templates modal).

### Change a shared block
Blocks between `/* TAG:BEGIN` and `/* TAG:END */` (PARTS-ENGINE, IFC-IMPORT, ROOF-PARAM, STORE-THUMB, …) are copied verbatim into `mcp/server.js` and / or `presence/worker.mjs`. Edit the copy in `js/`, then run `node tools/sync-blocks.js`, which rewrites the other copies (`--check` only reports; `tools/check.js` runs it). Never edit only the copy in `mcp/` or `presence/`: the next sync overwrites it.

### Bump schema
Increment `P.v` in `newProject()`, add a migration branch in `loadProject()`, keep reading older versions.

---

## 10. Verification Checklist

Run the suite first — it covers what used to be manual and is what CI enforces:

```bash
node --test tests/*.test.js     # fast, no browser: syntax, DOM contract, MCP, bridge
node tests/browser-smoke.js     # boots the app in headless Chromium and drives it
```

| File | Guards against |
| :-- | :-- |
| `tests/syntax.test.js` | a JS parse error; inline `<script>` creeping back; a broken `opencode.jsonc` |
| `tests/dom-contract.test.js` | **`$('#id')` lookups with no element** — the `#b3dFit` class of crash that once shipped to main; also duplicate ids |
| `tests/mcp.test.js` | tool surface shrinking, a broken plan round-trip, `CATALOG`/`OPENINGS` drifting from `app.js` |
| `tests/bridge.test.js` | plan store/revisioning, the request queue, SSE, **`FP_WAKE`** (a request reaches the agent, an unknown origin only queues), **snapshot save/restore** (AI pushes only, restore is a new rev, history survives a restart) and the **`Access-Control-Allow-Private-Network`** header the deployed page needs |
| `tests/render3d.test.js` | the 3D render export: oversampling maths (2–3×, ≤4K/12 MP), the **synchronous** `render()` → `toDataURL()` contract for the quick path, the render-vs-screenshot guarantees (no CAD outlines, studio backdrop, single shadow build, jittered passes) and viewport restore; sky backdrop defaults, inline-shader sky with sun-driven colours and horizon fog, toon materials, and their restore (#45) |
| `tests/camera-sync.test.js` | the 2D → 3D hand-off (issue #37) on the real `view3DFocus` / `orient3DFrom2D` / `keepCam3D`: the target lands on the 2D viewport centre or the selected object at the floor's 3D elevation, distance follows `view.z`, and a plain 2D ⇄ 3D round-trip keeps the orbit unless the user panned > 200 cm |
| `tests/camera-presets.test.js` | the real `set3DCam` / `eyeRoom`: eye preset inside the largest room at standing height (starts walk mode), fit / top framing, iso = parallel 35.26° from the south-east, facades through `camAlong` |
| `tests/wall-joints.test.js` | wall corners closing: miter/bevel maths of `wallJoints()` and that both 2D and 3D draw the fillers |
| `tests/wall-trim.test.js` | trim tool / split at intersection / join corner geometry and opening re-basing |
| `tests/snap-tracking.test.js` | object snap tracking: L→U closes exactly with/without angle lock, Shift disables it, guides reach the preview |
| `tests/snap-mid-underlay.test.js` | midpoint / centre / group-centre snap, ends still winning, no self-snap while dragging, underlay reference-floor choice and snap, panel + glyph wiring |
| `tests/slabs-voids.test.js` | free slabs / floor voids: which voids become holes (edge-touching stairwells too), data-model defaults, tools, 2D X notation, 3D extrusion + holes, MCP mirror |
| `tests/mirror-scale.test.js` | mirror / flip / scale maths on the real functions: openings keep swinging inward, polygon winding kept, furniture backs, readable text, double mirror = identity, scale with/without wall thickness, `parseScale` formats, panel / menu / key wiring |
| `tests/edit-3d.test.js` | 3D editing of walls and openings: opening groups carry `opId`, `opDragHit` maths (both wall directions), drag handlers ordered before OrbitControls, Alt / door toggle rules, plain-wall selection, highlight of walls and openings |
| `tests/section-elevation.test.js` | section / elevation engine on the real functions: line-polygon intervals, void subtraction, section frame direction, cut walls / slabs / openings for a 2-floor building, near side dropped, elevation faces and window holes, tool / kind / 3D clip / facade camera / modal wiring |
| `tests/drawing-layers.test.js` | custom drawing layers on the real functions: old projects stay unchanged, stamping rules, hidden / non-printing filter, lock / hide picking, and the 2D / 3D / export / selection wiring |
| `tests/stair-align.test.js` | stair alignment and 3D arrows on the real functions: corridor fit / free width, end stop at a crossing wall, door centring with swing clearance and reverse, no snap far away, direction kept on move, library stair defaults, one-sided resize on rotated items, arrow spots, stairwell link / follow / delete |
| `tests/stairs.test.js` | parametric stairs on the real functions: legacy defaults, riser count / landings / final height for all four types, treads inside the footprint, Blondel rule, railing sides, 2D / 3D / panel wiring |
| `tests/render-studio.test.js` | render studio: sun direction maths, the four styles and output sizes, material / ink / light swaps restored in `finally`, JPEG encoding, the 🎨 button and studio controls |
| `tests/plot-dialog.test.js` | plot dialog: ISO paper sizes / orientation, mm-per-cm for 1:50 / 1:100 / 1:200 / fit, centring and overflow, scale-bar choice, the print → dialog → window-pick wiring |
| `tests/wall-length.test.js` | numeric wall length on the real `applyWallLength`: direction kept, connected corners follow (or not), pivot end, openings kept in place / clamped, bad input rejected, and the label / keyboard / drag wiring |
| `tests/layers.test.js` | layer reordering (front/back/step past overlaps), 3D stack levels that stop coplanar overlaps from z-fighting |
| `tests/adaptive-grid.test.js` | site-plan zoom + adaptive grid (issue #38): the metric ladder, major grid legible at every zoom, minor hiding, major staying a multiple of `P.grid`, 2 km fitting at `MIN_ZOOM`, footer labels, and `snapToGrid` still following `P.grid` |
| `tests/shortcuts-3d.test.js` | keyboard parity in 3D: the ctrl layer exists, runs **before** walk-key capture, and undo/redo still route through `restore()` → `schedBuild3D()` |
| `tests/ai-bridge-ui.test.js` | the request-feedback UI: the pill's pending counter, no timer that hides a queued request, the reconnect probe after a bridge restart, the "go back" list |
| `tests/command-line.test.js` | command line (#43): accent / case folding, ranking, every `TOOLS` entry listed with its key, 3D rules (`in3d`), the `:` trigger placed after the input-field guard and before the 3D branch, palette key handling |
| `tests/library-presets.test.js` | library presets (#42): what a saved door / window / furniture preset copies (deep, with #41 extras), placement defs and factories, card sizes, last-used opening size, back-compat defaults, library wiring and undo, MCP mirror |
| `tests/finishes-doors.test.js` | outdoor finishes (grass, water, gravel, deck, asphalt) in 2D/3D (#39), custom floor textures (metadata in P, images in IndexedDB, JSON bundle/absorb) (#40), door materials (wood, glass, paneled, metal) and leaf/frame colors (#41) |
| `tests/walk-mode.test.js` | walk mode collision & controls (#46): wall-box slicing minus passable openings, circle-vs-box collision, sliding along walls, tunnelling prevention, door gap traversal, frame-rate independence, and source guards |
| `tests/walk-climb.test.js` | climbing in walk mode on the real functions: tread / ramp heights (rotation, `elev`), stepping up, a stair's side blocking, standing on the lower stair inside an upper-floor void; the 3D wheel handler registered before OrbitControls with a minimum step |
| `tests/furniture-perf.test.js` | large-plan furniture speed: `furnInstSig` (copies that differ only in place / name share an instance, any model change splits them, stairs / ramps / roofs never), and the merge / instancing / picking / un-instancing / `realClass` wiring; the smoke checks "3D instancing …", "multi-part furniture …" and "2D speed …" drive them for real |
| `tests/rebuild-3d.test.js` | 3D rebuild speed on large plans (#108): the `slabPolys` memo (content key, fresh copies, bounded) and `wallReuseSig` (any wall / opening / level change splits it; walls with own materials or extra meshes never reused); the smoke check "3D rebuild of a large plan …" compares incremental and full rebuilds |
| `tests/furniture-parts.test.js` | multi-part furniture: the `PARTS-ENGINE` block identical in `app.js` and `mcp/server.js`, lenient defaults (old items untouched), strict validation (sizes, box, heights, floating parts, `gid`), the billiards reference, 2D / 3D / preset / mirror wiring, and an MCP build of a billiards table as one item (a group id survives the round-trip) |
| `tests/parts-builder.test.js` | furniture studio: the starting draft for parts / plain / round / poly items, bilingual problem list, top + front preview with one clickable group per part, part groups (`gid` validation, Ctrl/Shift multi-select, group / ungroup / prune, group duplicate / mirror / delete / transforms, rigid group drag and bbox rotation), Apply refusing problems, committing once and keeping an item's scale, and the panel / keyboard / MCP wiring |
| `tests/sloped-wall-top.test.js` | sloped wall tops (#96) on the real functions: gable / shed / tilted-box profiles, flat attach, no surface, openings fitted, detach, profile validation and rebasing, tool / 3D / section / MCP wiring |
| `tests/lights.test.js` | light fixtures (#120, #121): `lmToThree` monotonic + clamped, `fixRank` (on only, spot / point split, distance and focus floor), `fixAnchor`, `fixDayFactor`, pool / tick / shadow / walk wiring; `LIGHT-PARAM` parity with `mcp/server.js`, `lightP` defaults / clamps / custom colour, `kelvinHex` warm → cool, `cleanLight`, `ceilElev`, the real `lightSvg` (all 12 types, on dot / off empty), catalogue / panel / export / IFC wiring, MCP `add_furniture` ceiling mount + clamps and `set_lights` by room |
| `tests/part-lights.test.js` | light parts in the furniture studio: `cleanPart` / `partIssues` light fields (defaults dropped, clamps, unknown kinds), the real `partLightP` / `partLightSpots` (defaults, custom colour, item on / off, rotation, spot height, strip length, scaling), studio / 3D / room wiring, MCP `add_component` with a strip and a rejected kind |
| `tests/parametric-roof.test.js` | parametric roofs (#115) on the real functions: `ROOF-PARAM` block parity with `mcp/server.js`, `roofP` defaults / clamps, faces for flat / gable / hip / shed in both ridge directions (planar, outward, volume = footprint × thickness, ridge height), off-centre ridge, pyramid hip, walls attaching under a gable, `cleanRoof`, **Fit to walls**, 2D covering lines, catalogue / preset / mirror / UV wiring, MCP `add_furniture` roof |
| `tests/wall-faces.test.js` | per-face wall paint / finish on the real helpers: fallback to the wall paint, swap, room / compass face names, cleanup, and the panel / 2D / 3D / mirror / split / texture wiring |
| `tests/surface-slope.test.js` | sloped surfaces on the real SURF-SLOPE block: drain point, corner tilt as one plane, edge points, concave room area kept, winding independence, cleanup, and the transform / 3D / furniture / walk / 2D / panel wiring |
| `tests/accordion-fan.test.js` | accordion fan fill on the real functions: straight by default, the fan sweeps the wedge around the hinge corner on the arc, more pleats when wider, closed thin leaf, straight-pleat fallback, `cleanAcc`, and the panel / 2D / 3D / joints / openings wiring |
| `tests/axes.test.js` | structural axes on the real helpers: number / letter naming and the next free name, spacing lists, grid layout and continued names, crossing + end snap points, and the kind / tool / snap / panel / command / floor / MCP wiring |
| `tests/line-weights.test.js` | line weights on the real `lwScale` / `cleanLw` / `lwK`: untouched defaults, halos / hit areas / handles kept, valid steps only, and the layer / CAD wall / panel / normalize / drafting-toolbar wiring |
| `tests/ground-surface.test.js` | 3D ground (#147), plinth / excavations / walk ground (#148) and terrain (#149): `GROUND-PARAM` parity, `groundP` / `cleanGround` defaults and clamps, `groundCuts`, outdoor `walkGroundAt`, `terrainZ`, build / live / render / anti-tiling / horizon / section / IFC wiring, MCP `set_ground` and `set_terrain` |
| `tests/fence-styles.test.js` | garden fence styles (#215) on the real functions: picket default, size switch only from the previous suggestion, cleanup, no posts for stone / hedge, distinct 2D and elevation markup per style, panel / section / surface wiring, MCP `add_wall` / `update_object` with `fs` |
| `tests/site-zones.test.js` | site parcel & outdoor zones (#150): `ZONE-PARAM` parity, `cleanZone` defaults / clamps, `zoneSetback` (uniform and per edge, both windings), kind / tool / 2D / 3D / walk / export wiring, IFC site elements, MCP `add_zone` |
| `tests/floor-slab-off.test.js` | the per-floor floor slab switch: `noSlab` empties `slabPolys` (3D, sections), panel checkbox + undo, MCP `add_floor` mirror |
| `tests/studio-catalog-model.test.js` | furniture studio opening a catalogue item: the real `furn3D` model becomes valid parts (lying cylinders kept), the draft box holds the model, the recentre offset keeps the footprint, stairs / ramps / roofs / poly fall back |
| `tests/detail-3d.test.js` | the 3D detail setting on the real `det3DMode` / `det3DFor` / `setDet3D`: Auto threshold, High / Fast overrides, bad stored values, save + one rebuild, `build3D` and ☰ list wiring |
| `tests/bookcase.test.js` | bookcase / shelf 3D models (#54): open front carcass, visible shelves, bookcase book rows gated by detail flag, dresser/nightstand drawer fronts kept |
| `tests/floor-levels.test.js` | basements & floor levels on the real `floorElev` / `floorPitch` (stacking, per-floor height, basement −290 / ground 0, a level mid-stack, the level above the top floor, bad values ignored), `voidDrop` (pit, open void, lowest floor, skipped kinds, stairwells), panel / 3D / walk / normalize wiring, IFC-IMPORT parity, MCP `add_floor { basement, level }` and `add_void { depth }` |
| `tests/glass-ramp-floorh.test.js` | glass floor / ramp / per-floor height (#57–#59) on the real functions: ramp slope % and code classes, railing defaults, `floorH` fallback and mixed-height `floorElev`, `mkWall` taking the floor height, glass holes + slab wiring in `build3D`, MCP catalogue / finish mirror |
| `tests/furn-elev.test.js` | height above floor (#61) on the real functions: `furnElev` defaults / cap, `CAT_ELEV` items and the app ↔ MCP mirror, catalogue default only when unset, dashed + tagged 2D, panel / clamp / preset / 3D wiring, the TV unit's 16:9 screen, MCP `elev` round trip and range |
| `tests/room-slab-variants.test.js` | room slab thickness and room layouts (#63, #66) on the real functions: `roomSlabT` defaults / caps, room poses carrying finish / colour / glass / thickness, slab and void poses unchanged, guarded restore, clickable room bodies, 3D room picking, MCP `slabThickness` range |
| `tests/axis-rotation.test.js` | all-axis rotation: part `rx` / `ry` cleaning, `partRotM` order, the Three.js `YZX` mapping equal to the plan matrix, tilted bounds (box / sphere / cylinder) and validation, hull, app / studio / MCP wiring |
| `tests/features-81-83.test.js` | live realistic 3D view wiring (#81), 3D selection following the floor, slab picking and the inspector drawer (#82), 2D drafting geometry on the real functions: arc through 3 points, lengths / areas / bounds, typed sizes, mirror keeping circles, 2D-only wiring and the MCP mirror (#83) |
| `tests/features-84-86.test.js` | furniture label / icon toggles on the real `furnSvg` (each hides only its own element, the item is untouched) (#84), 3D floor visibility helpers: subsets keep relative heights, a single floor is grounded, the last floor stays on, deleted floors are pruned, walk-floor fallback (#85), cross-floor group helpers and wiring: linked records, one commit per switch, mirrored layout actions, link / unlink, floor copies not linked (#86) |
| `tests/models-textures-3d.test.js` | detailed models and model surfaces (#93) on the real functions: mesh counts with / without detail, scaling with `w / d / h`, sub-part kinds per item, user colour tints, kinds → part `mat` in the studio conversion, `partMatOk` / template finishes / engine parity, `surfMat` caching and one shared texture per kind, `surfGeo` UV scale and reuse, disposal wiring |
| `tests/realistic-look.test.js` | realistic look (#87): floor textures carry relief / roughness maps and are cached and disposable, light + material-toned variants, `realLook` restore / dispose contract, reflection map encoding, render and live-view wiring, maquette style and atmosphere presets |
| `tests/texture-gen.test.js` | texture generator / dialog / MCP: the `TEXGEN` block identical in `app.js` and `mcp/server.js`, every pattern a valid seamless SVG with a cm viewBox, seeds reproducible, clamping, SVG data URLs through `dataUrlBlob` / `absorbTextures`, and `create_texture` / `add_texture` / `list_textures` over stdio (applyTo validated first, PNG aspect for the height) |
| `tests/touch-zoom.test.js` | touch pinch / two-finger pan on the real pointer handlers: zoom anchored at the midpoint, a second finger cancels a drag or a wall start, **after a pinch the remaining finger pans** and later touches work normally |
| `tests/walls-camera.test.js` | curtain mullion maths (#71), railing / fence types, defaults and posts (#73), perspective / orthographic wiring, aspect / frustum helpers and the iso preset (#74) |
| `tests/dxf-import.test.js` | DXF import on the real parser: block parity with `mcp/server.js`, the `plan.dxf` fixture (units, walls from line pairs / MLINE, T junction, door arc / window lines / door block openings, room named from its text, catalogue bed and chair array, MTEXT / Unicode / rotated text, aligned + rotated dimensions, ellipse / spline / bulge / hatch / solid drafts, BYBLOCK colour, hidden layer, dashed line type, paper space skipped), unit guessing, DWG / binary rejection, code-page decoding, `dxfPairWalls` / `dxfMergeWalls`, mirrored OCS arcs, rotated + scaled inserts, `walls: false` and the MCP `import_dxf` tool |
| `tests/dxf-export.test.js` | DXF export (#157) on the real block: R2000 sections / tables / unique handles / `$HANDSEED`, pure ASCII, Y flip and cm / mm / m scaling with `$INSUNITS`, layer names vs. the importer word lists (only `A-WALL` reads as walls), entities per kind, arc direction, mitered corners / T junction / jambs off the wall layer, several floors side by side, and a round trip through `dxfToProject` (walls, door side / flip, window, room name, catalogue furniture with rotation, dimension, Unicode text) |
| `tests/ifc-import.test.js` | IFC import on the real parser: block parity with `mcp/server.js`, STEP value decoding, rejected formats, the `tests/fixtures/*.ifc` models (IFC4 / mm and IFC2x3 / feet: storeys, walls, curved and curtain walls, doors / windows, rooms, slabs, voids), corner cleanup, file-open / drop wiring and the MCP `import_ifc` tool |
| `tests/ifc-stair-direction.test.js` | IFC stair climb direction from the body slope: a short, wide flight climbs along its run (not across), both directions, long flights unchanged |
| `tests/ifc-export.test.js` | IFC4 export round trip: a synthetic plan written by `ifcFromExchange` and read back by `ifcToProject` keeps storeys, wall lengths / thickness / height, curtain and railing walls, every door side / flip combination, window sill, slab holes, a Unicode + apostrophe room name with its finish, a catalogue sofa with its position and rotation; valid STEP lines and unique GlobalIds |
| `tests/revit-export.test.js` | Revit export: prisms / ellipsoids / lying cylinders / tilted parts keep their volume and face outward after the y flip, items land in feet with the plan rotation and tilt, button + command wiring, family map JSON, IronPython-safe syntax, and the Python add-in tests (`tests/revit-addin/`, mocked Revit API) when Python is installed |
| `tests/ifc-levels.test.js` | IFC helper levels: storeys closer than 100 cm merge (named by the busiest level), walls / items keep their real height as `elev` (−50 stays −50), a wall over two real storeys still splits, `mergeLevels: false`, half-space clipping lowers sloped wall tops and ignores vertical planes |
| `tests/project-sync.test.js` | project sync & share: QR encoder structure (finder patterns, versions, overflow) plus an OpenCV decode when Python + `cv2` are installed, `#fp=` link round trip and the `0.` fallback, `sanitizePlan` (attribute break-out characters, prototype keys, `bg` / `texData` URLs), `strHash`, and the real `gdSyncOnce` / `gdUpload` / `gdList` against a fake Drive (create, no-op, upload, adopt, conflict, empty project, trashed file) |
| `tests/outline-view.test.js` | 2D Outline / CAD wireframe view mode (`ui.outline`, `J`, `#bCad`, `#cOutline`): `pal()` dark/light adaptation, `wallHollowSvg()` double-line hollow walls and L/T joints, unfilled rooms/slabs/voids/openings/furniture with `furnCadSvg` block details and UI wiring |
| `tests/presence.test.js` | live online-users counter: Worker CORS / origin checks, Durable Object WebSocket Hibernation broadcast / close codes / dead socket cleanup / `/count` / message guard, tabs of one browser (same `?d=` id from `presenceDevId`, `localStorage['fp_dev']`) counted once, `wrangler.toml` SQLite DO config, and client URL/parse/DOM/reconnect logic |
| `tests/mcp-paths.test.js` | MCP file paths: `load_project` / `save_project` / `import_dxf` refuse paths outside the working directory (relative and absolute), wrong extensions, and work inside `FP_MCP_ROOTS` |
| `tests/collab.test.js` | simultaneous editing: `CollabRoom` Durable Object (`seed`, `patch`, `presence`, `drag`, `resync`, `asset` 400 KB limit, `?v=` viewer enforcement, the `?k=` edit key surviving a persisted reload, ephemeral vs persistent `ctx.storage`), pure `COLLAB-DIFF` (`collabDiff` / `collabApply` / `collabInvert` per-user undo, `collabRebaseMeta` keeping others' later entries), every shared field (`qty`, `site`, `ground`, `zones`) set / changed / cleared / undone in both directions and for late joiners, no `KINDS` list or project field missing from the room, an old worker without `zones`, `collabEndpoint`, `collabPeerEditing`, `collabComputeFollow`, and the `presence.walk` field (validated, clamped, `null` when invalid) |
| `tests/collab-walk-avatars.test.js` | live room walkers on the real `collabWalkPayload` / `collabAvatarPose` (rounding, floor id, `z` default, scene height from the floor, hidden / unknown floors, bad numbers), the render studio hiding figures, the 3D loop sending and gliding |
| `tests/furniture-store.test.js` | community furniture store: `FurnStore` + `/store/*` on a real in-memory SQLite (`node:sqlite`) with Google-style tokens signed by a test RSA key (wrong audience / issuer / expiry / key / tampering rejected, JWKS cached), publish → list → get → use, author-only edit / delete, 3 reports hide, admin unhide / ban, daily limit, origin rules, preset cleaning, the `STORE-THUMB` sanitiser and its app ↔ worker parity, MCP `store_search` / `store_place` against a local fake store, the Community tab / `storeEndpoint` / escaped cards |
| `tests/curved-walls.test.js` | curved walls (#202) on the real CURVED-WALL block: straight below 0.5 cm, arc radius / length, end and apex points, projection, `setBulge` / `cleanBulge` clamps, `expandCurved` pieces chaining a → b with every opening on exactly one piece (swept over 1 700 positions), `splitArcAt` keeping the circle, visFloor / mirror wiring, MCP `add_wall { bulge }` and `update_object` |
| `tests/compound-layers.test.js` | compound layers (#236) on the real COMP-LAYERS block: presets, `cleanComp` (sum = thickness, junk dropped, solid walls only), legacy untouched, proportional rescale, section bands from `archPrims` / `compBandsSvg` (wall, slab, roof), `wallFace` fallback, panel / 2D / 3D wiring, MCP `comp` |
| `tests/ventilated-facade.test.js` | ventilated facade cladding (#239) on the real VENT-FACADE block: auto defaults per material, derivation chain (air / anchor / spacing), manual overrides preserved, `cleanVf`, panel cells clipped around openings and capped, T / L profiles, section `vfcut` prims on the right side, plan / 3D builders, face swap / split wiring, MCP `vf` |
| `tests/review-fixes.test.js` | review fixes on #187–#205: a curved wall's openings clamped onto one piece, mullions / posts over the whole arc, piece `pid` / `po` for sections and 3D fillers, one id per background image, Turkish price keys, a followed room freed when moved on its own and warned once |
| `tests/history-merge.test.js` | changes history labels (diff, explicit label, language, 150-cap previous snapshot), `histJump` / menu marking / pruning, and `mergeAdjustable` (group + adjustable room, two groups with different layout counts, plain objects) |
| `tests/site-review.test.js` | site review fixes: per-edge setback 0 with a uniform setback, `cleanZone` keeping / dropping `sb`, terrain shape unchanged when far content grows the box, cache refresh on `terrRev`, panel `data-p` wiring, plinth shift, walk zones, items on zones |
| `tests/core-2d.test.js` | core 2D paths on the real functions (#193): `commit` / `undo` / `redo` / `restore` (JSON snapshots, duplicate skip, redo branch dropped, the 150-snapshot cap, collab guards), every template built with the real `tplCtx` / `mk*` helpers (walls, rooms, openings inside their wall, catalogue furniture), tab state (`syncTab`, `activateTab`, `tabsState`, `restoreTabs`). Room detection and the white-paper export need a canvas / DOM: smoke checks "room detection …" and "2D export uses the white-paper …" |
| `tests/plan-check.test.js` | plan check on the real functions: blocked door (passage and leaf swing), room without an entrance, tight passage, narrow door, ignored items, junk input, speed, and the starter templates staying free of warnings |
| `tests/plan-notes.test.js` | comments (live only, escaped, cleaned, news in a live room, skipped in bounds / DXF / templates), the north arrow, own templates, product link validation and CSV columns |
| `tests/tour-video.test.js` | tour video: camera paths inside rooms, recording lifecycle and restore, pause on a hidden tab, format fallback for a silent encoder |
| `tests/gltf.test.js` | GLB writer / reader on the real functions: valid container, round trip, damaged and unsupported files, simplification, model validation, 2D / 3D / BIM shapes |
| `tests/browser-smoke.js` | runtime crashes the static checks cannot see: boot, all templates, draw→undo→redo, `exportSvg`, AI + Help modals, theme switch, 3D build, a **real 3D capture** (a blank PNG fails), and **real key events in 3D** (`Ctrl+Z`/`Ctrl+Y`, walk keys not swallowed, walk mode collision: stops at closed doors, passes open ones, Q height locked, Esc restores orbit); **3D rebuild cost (#106)**: a 4-floor edit in 3D keeps the lights, shadow map and material cache, compiles no new shaders, keeps GPU memory flat across edits, 2D ⇄ 3D, theme, live view and render studio, and builds in < 400 ms |

`browser-smoke.js` opens the app with `?bridge=off&presence=off&store=off&tour=off`, so it is safe to run while `mcp/bridge.js` is up. `SMOKE_ONLY=<text> node tests/browser-smoke.js` runs only the checks whose name contains `<text>` (plus the boot check). It skips itself (exit 0) when no Chromium is found; set `CHROME_BIN` to point at one. In CI it always runs.

**Still verify by eye** (the suite cannot judge these):

1. **Both themes:** toggle 🌓 and confirm walls, openings, rooms, furniture, labels, grid and 3D are legible.
2. **Grid modes:** square / triangle / dots / off; presets `1 m`, `3 m`, `5 m` and **Özel…**.
3. **Exports:** PNG/SVG/PDF come out on white paper in dark mode; the **3D render** (`📸` or `🖼 PNG` while in 3D) matches the visible camera in both themes and is sharp, not upscaled.
4. **Old data:** open a JSON saved before your change.
5. **AI flow:** `node mcp/bridge.js`, then confirm the floating `AI` pill appears and a `push_to_browser` lands in the tab.

### Adding a test

Tests are **zero-dependency** (`node:test`, `node:assert`, global `fetch`/`WebSocket`). No `package.json`, no `npm install` — keep it that way so the app stays double-clickable. Put pure logic in `tests/helpers/` so it can be proven against synthetic input (see the `#b3dFit` regression test).

- **Run the real code, never a copy.** Cut functions out of `app.js` with `fnSrcOf(src, name)` (brace-aware; never `indexOf('
}')`) and run them in a `new Function` sandbox with small stubs. A hand-written "mirror" of an app function keeps passing after the app changes (the old camera tests did). If logic is buried inline in a big function, extract a small named helper first (e.g. `keepCam3D`).
- **Shared helpers** (`tests/helpers/repo.js`): `read`, `fnSrcOf(src, name)` (skips the parameter list and regex literals, keeps `async`; `syntax.test.js` proves it cuts every named function in `app.js` and `mcp/server.js`), `constLineOf(src, name)` (the line declaring `const name =`, whole-word match), `matchBracket(src, i)`, `markerBlock(src, 'PARTS-ENGINE' | 'IFC-IMPORT' | 'TEXGEN' | …)` for the blocks shared with `mcp/server.js`, `mcpClient()` (`call` / `tool` over stdio), `makeRng(seed)` (deterministic PRNG), `wallTopSrc`. Reuse them instead of copying slicers, const extractors or JSON-RPC clients into a test file, and give fixtures the fields real objects always have (furniture `rot`) rather than stubbing the function that reads them.
- **Source-text regexes** are a last resort for what neither a sandbox nor `browser-smoke.js` can reach (event-handler ordering, the synchronous capture contract). Don't add one that only re-checks an id (`dom-contract.test.js` covers every lookup) or a flow a smoke check already drives.

When you add a toolbar button or panel, add its id to `index.html` **and** to the `DOM contract` expectation list in `tests/dom-contract.test.js` if it is user-facing.

Headless screenshot (Windows, Edge) — useful for visual regression:

```powershell
$e="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
& $e --headless=new --window-size=1500,900 --virtual-time-budget=4500 `
  --screenshot="$PWD\shot.png" "file:///d:/Project/floorplanner/index.html"
# 3D needs: --enable-gpu --use-angle=swiftshader --enable-unsafe-swiftshader
```

To script UI state, create a temporary copy of `index.html` that appends a `<script>` after `js/boot.js` (e.g. click `[data-tpl="2"]`, set `document.documentElement.dataset.theme="light"`), screenshot it, then **delete the temp file** — never commit test pages or screenshots.

---

## 11. Pitfalls & Gotchas

- **Do not call `commit()` inside `render()` or per-mousemove** — it floods history.
- `render()` rewrites `innerHTML` of every layer; keep references to DOM nodes out of long-lived variables.
- `renderProps()` rebuilds the panel — don't call it while the user is typing in a panel input (use `render()` for live feedback; `renderProps()` only on `change`/selection change).
- Selection ids may refer to objects on **another floor** after switching floors — `find()` searches only the current floor; filter `sel` when changing floors/undoing (already done in `restore`).
- `ui.exporting` and `view.z` are temporarily mutated inside `exportSvg()`, `thumbSvg()`, `projectThumbSvg()`; they restore in `finally`. Preserve that pattern (these swap the global `P`/`fi` too).
- Wall length labels use `view.z` for font size; builders called outside the live canvas must set `view.z` first.
- **Never call `prompt()` / `confirm()` / `alert()`** (`tests/dialogs.test.js` fails): use `askText(title, def, { msg, validate, list, inputmode })` → text | `null`, `askNumber(...)`, or `askConfirm(msg, { title, ok, cancel, danger })` → `true` | `false` (the second button) | `null` (Esc / backdrop: change nothing). They return Promises, so the code after them runs later — re-find objects by reference when you continue (a re-render may have replaced arrays or DOM nodes) and `commit()` once inside the `then`. Smoke checks answer them by clicking `#ask [data-ask="ok"]` (see the `answer()` helper in the checks), not by stubbing `window.prompt`.
- `localStorage` writes can throw (quota/private mode) — keep them in `try/catch`.
- Only rooms made by detection (they carry `wb`) follow their walls, and only on `commit()` (*Rooms* in §3); manually drawn rooms, slabs and zones do not move with walls.
- Emoji icons in furniture/library depend on the OS font; always keep a text name.
- Heavy rooms: `detectRoom` allocates up to ~3.2 M pixels; avoid calling it in loops or on mousemove.

### Editing-tool caveats (for AI agents)
- The app scripts and other files may have **CRLF** line endings depending on the platform/git config (git warns "LF will be replaced by CRLF"). Exact-match edit tools can fail on multi-line targets — prefer **small single-line targets**, or do a scripted replace (Node/PowerShell) and re-run `node --check`.
- When rewriting via PowerShell, write files as **UTF-8 without BOM** (`[IO.File]::WriteAllText(path, text, (New-Object Text.UTF8Encoding $false))`). Turkish characters (ı ğ ş ç ö ü İ) must survive — console output may display them wrongly even when the file is correct; verify via a screenshot instead of the terminal.
- Backticks/`$` inside JS template literals are easy to corrupt through shell quoting — write a small `.js` fix script instead of one-liners, then delete it.

---

## 12. Git & Deployment

- Default branch: `main`. Remote: `origin` → `git@github.com:MeWeGo/floorplanner.git`.
- **Published files:** `index.html js/ style.css privacy.html manifest.webmanifest icon.svg icon-192.png icon-512.png icon-maskable-512.png` + `sw.js` with `__BUILD__` replaced by the commit id (`tests/pwa.test.js` checks the list against `sw.js` and the manifest).
- **Deployment is gated by CI.** `.github/workflows/deploy.yml` runs the whole test suite (`ci.yml`) and only then publishes to <https://mewego.github.io/floorplanner/>. A failing test on `main` leaves the live site on the previous good build.
- **Pages source must be "GitHub Actions"**, not "Deploy from a branch". The old branch mode published every push immediately, which is how a boot crash reached production. `configure-pages` asks to switch it (`enablement: true`); if the token lacks admin rights, set it once in **Settings ▸ Pages ▸ Source**.
- Workflow map:
  | File | Trigger | What it does |
  | :-- | :-- | :-- |
  | `ci.yml` | push to any non-`main` branch, all PRs, `workflow_call` | static tests + browser smoke |
  | `deploy.yml` | push to `main`, manual dispatch | calls `ci.yml`, then publishes |
- Commit style: short imperative subject (`Add triangle grid`, `Fix door swing on flipped walls`), body for rationale if non-obvious.
- Typical flow:
  ```bash
  node --test tests/*.test.js
  node tests/browser-smoke.js
  git add index.html js style.css tests .github README.md AGENTS.md
  git commit -m "<message>"
  git push
  ```
- Prefer a PR for risky changes: CI runs on the branch, and branch protection (if enabled) blocks a red merge. A direct push to `main` still cannot deploy broken code, but it does consume a failed deploy run.
- Do **not** commit: temp test pages, screenshots, scratch scripts, `node_modules`.
- Keep `archive/legacy-index.html` untouched.

---

## 13. GitHub Issues

Issues live at <https://github.com/MeWeGo/floorplanner/issues>. Every new issue must carry:

- exactly **one type label** — what kind of work it is;
- exactly **one priority label** — when it should be picked up.

Bugs also get a `severity:` label (impact). Severity is separate from priority: severity says how bad it is, priority says when to schedule it.

| Group | Label | Use for |
| :-- | :-- | :-- |
| Type | `bug` | Broken behaviour, regressions, crashes |
| Type | `enhancement` | New features and user-visible improvements |
| Type | `documentation` | README / AGENTS.md / help text only |
| Type | `question` | Clarification, design discussion, support |
| Priority | `priority: high` | Blocks a release or a core workflow; pick up next |
| Priority | `priority: medium` | Important, but a workaround exists; schedule after high |
| Priority | `priority: low` | Nice-to-have, polish, long-term ideas |
| Severity (bugs) | `severity: high` / `medium` / `low` | Impact if the bug is hit |

- `duplicate`, `invalid` and `wontfix` are closing states, not types. `accessibility`, `help wanted` and `good first issue` are optional extras.
- A high-severity bug is not automatically high priority (e.g. a rare crash on an unused path), and a low-severity bug can be high priority (e.g. a typo in the main toolbar).
- Do not invent labels — check `gh label list` first.
- Body: summary, current behaviour, repro steps (bugs) or scope / non-goals (features), acceptance criteria, test notes. **Follow [`.github/ISSUE_GUIDE.md`](.github/ISSUE_GUIDE.md)** for the title format, section templates, what to leave out (line numbers, mockups, exact UI text) and the pre-filing checklist.

```bash
gh issue create --title "..." \
  --label bug --label "severity: medium" --label "priority: high" \
  --body-file issue.md
```

---

## 14. Roadmap Ideas (not implemented)

Live supplier prices in the quantities list · sharing own templates · AI photorealistic renders · terrain from survey CSV / XYZ. (Each subsystem file also lists its own *Not built* items.)
