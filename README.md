<div align="center">

# 📐 Floor Planner · Kat Planı Çizici

**Draw a floor plan in 2D, walk through it in 3D, all in your browser.**

No install · No account · No backend · Works offline · English & Türkçe

[**🚀 Open the app**](https://mewego.github.io/floorplanner/) · [🐞 Issues](https://github.com/MeWeGo/floorplanner/issues) · [🛠 Developer guide](AGENTS.md)

</div>

---

## ✨ What it does

- **Draw fast.** Drag a rectangle to get walls and a room in one go. Right-angle (`⊥`) and parallel (`∥`) guides snap segments exactly to nearby walls, even odd-angled ones. Click inside any closed area and the room is detected for you, with its area. Type a number while drawing to get an exact length, or select two walls to set the distance or angle between them numerically.
- **Drop in doors, windows and furniture.** Doors and windows snap onto walls; garden gates in several styles (wood, pickets, wrought iron, slats, mesh, sliding driveway gate) and a plain fence gap are in **Structure & Outdoor**; they snap onto fences, stand on their own with a short fence, and open with a click. Furniture sticks to walls and turns to face the room. More than 60 items are included: living room, bedroom, kitchen, bath, office, outdoor, stairs and lighting.
- **See it in 3D.** One click builds the model. Orbit around it, toggle **✂️ Cutaway** to hide front outer walls blocking the camera, or press **👁** and **walk through it**: open doors, climb stairs, switch lamps on. Record a **🎥 tour video** of the model. There is also a live realistic view with sun, shadows, night mode, and an automatic **🔋 Battery saver** option for tablets and weak devices.
- **Design with AI.** Tell an AI agent *"add a 12 m² bathroom with a shower"* and watch it edit the plan in the tab you already have open. Every AI edit can be undone. → [Design with AI](#-design-with-ai)
- **Check the plan.** The panel warns by itself about a blocked door, a room without a door or a passage that is too tight, and shows you where.
- **Multiple floors, stairs, roofs, terrain.** Add basements and upper floors. Stairs open a stairwell by themselves, and roofs fit to the walls in one click. You can also lay out the site around the building: ground, slopes, parcel and paths.
- **Make your own furniture.** The **🧩 Furniture studio** builds pieces from parts, and any **GLB / glTF** 3D model can be added as furniture. Share your pieces, or use other people's, in the **🌐 Community** store.
- **Export anywhere.** PNG, SVG, a print or PDF at true scale (1:50, 1:100 …), 3D renders up to 4K, a quantities list with prices and product links as CSV, and **DXF** (AutoCAD), **GLB** (Blender, Unity), **IFC** (Revit, ArchiCAD) and native **Revit** export. You can open **IFC** and **DXF** files too.
- **Your data stays yours.** Plans autosave in your browser. Optionally sync them to your own Google Drive, share a link or QR code, or edit live with others in **👥 Live** rooms and leave **💬 comments** on the plan. Save a plan you reuse as your own template.

Plus: undo history, project tabs, layers, sections and elevations, dimensions, a 2D drafting tool, dark and light themes, feet and inches, and a full touch UI for phones and tablets. Press **`:`** and type to find any command.

---

## 🚀 Get started

1. Open **<https://mewego.github.io/floorplanner/>**. A short guided tour shows you the basics.
2. Press **`R`** and drag to draw a room.
3. Press **`D`** / **`N`** and click a wall to add a door / window.
4. Press **`F`** and pick furniture from the left panel.
5. Click **3B** to see it in 3D.

To install it as an app, use **Install app** in Chrome, Edge or Safari (or *Add to Home Screen* on a phone). It keeps working without internet.

**Run locally:** clone the repo and double-click `index.html`, or serve the folder with any static server (`python -m http.server 8080`).

---

## 🤖 Design with AI

Two ways to work with AI (click **🤖 AI** in the top bar or press `:` and type `ai`):

**1. Plan from a photo with any AI chatbot (no install, no API key):**
1. Press **📋 Copy AI prompt** and paste it into ChatGPT, Gemini, Claude, etc. along with a floor plan photo/PDF or description.
2. Paste the AI's JSON reply into the box and click **Check** to validate geometry, openings, ids and coordinates.
3. Click **Import as new tab** to open it cleanly in a new tab.

**2. Live editing with an AI agent (MCP):** Works with any MCP client (Claude Code, Claude Desktop, OpenCode, Cursor …).

1. Click **🤖 AI** in the top bar.
2. Press **📋 Copy agent prompt** and paste it into your agent.
3. The agent starts a small local bridge, and your open tab connects to it automatically.

After that, the agent's changes show up live, and it can read your edits too. While you're connected, an **AI** pill has an **Ask AI** box. Every AI edit is snapshotted, so **↩ restore** takes you back. Setup details and the tool list are in [`mcp/README.md`](mcp/README.md). This part needs Node ≥ 16; the app itself doesn't.

---

## ⌨️ Main shortcuts

| Key | Action | Key | Action |
| :-- | :-- | :-- | :-- |
| `W` | Walls | `V` / `H` | Select / Pan |
| `R` | Room from rectangle | `M` | Dimension |
| `O` | Detect room | `T` | Text |
| `D` / `N` | Door / Window | `E` | Eraser |
| `F` | Furniture | `G` | Snap on / off |
| `K` / `Y` | Slab / Floor void | `J` | CAD outline view |
| `L` | Section line | `:` | Command line (find anything) |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo (after a delete the toast also offers ↶ Undo) | `[` / `]` | Rotate 15° |
| `Ctrl+C` / `V` / `D` | Copy / Paste / Duplicate (`Ctrl+Shift+V`: paste in place) | `0` | Fit view |
| `WASD` *(3D)* | Fly / walk | `Esc` | Cancel / leave |

Every other shortcut is listed under **❓ Help** in the app. Right-click (or press and hold on touch) any object for its actions.

---

## 🗂️ Project

A static web app in plain JavaScript, with SVG for 2D and [Three.js](https://threejs.org/) for 3D. There is no build step, no framework and no dependencies.

| Path | What |
| :-- | :-- |
| `index.html`, `js/`, `style.css` | The whole app (plain scripts, no build) |
| `mcp/` | Optional AI server and bridge (zero-dependency Node) |
| `revit/` | Optional pyRevit add-in for the Revit export |
| `presence/` | Optional Cloudflare Worker: online count, live rooms, community store |
| `tests/` | `node --test tests/*.test.js` and `node tests/browser-smoke.js` |
| [`AGENTS.md`](AGENTS.md) | Architecture, data model and conventions. **Read this before contributing** |

Pushes to `main` deploy to GitHub Pages once the tests pass.

**Contributing:** fork the repo, read `AGENTS.md`, run the tests, then open a pull request (add screenshots for UI changes).

---

## 📄 License

Source-available for **noncommercial use** under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Personal, educational, research, charity and government use is fine, including modifying and sharing the code. Commercial use needs permission: [ask through GitHub](https://github.com/MeWeGo). Three.js is MIT-licensed. By contributing, you agree your contribution is released under the same terms and that the author may also offer it under other terms.
