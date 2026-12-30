# ARTWORLD_client — Upgrade & Feature Roadmap Advice

This document captures prioritized bug fixes, new features, and architectural upgrade advice grounded in `ARTWORLD_client`'s codebase (`src/`, `package.json`, `docs_files_md/ai-docs/`).

---

## Executive Priority Matrix

| Priority | Idea | Verdict | Effort | Value for Kids & Dev | Bottom Line |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | **Admin & Moderation Artwork Bugs** | **Done** | Medium (2–4 days) | **Very High** | Fixed all 19 bugs (10 critical + 9 medium/low) across `Moderate.svelte`, `ProfilePage.svelte`, `Upload.svelte`, `Update.svelte`, `Admin.svelte`, `storage.js`, `nakamaHelpers.js`, and shared components. |
| **2** | **Klecks drawing engine** | **Do it (Hybrid)** | Medium (1–2 wks) | **Very High** | Biggest UX win kids will actually feel. Build a lean Canvas2D frame engine + cherry-pick Klecks' MIT brushes instead of ripping out Klecks' UI. |
| **3** | **Login Screen Featured-Art Grid** | **Done** | Small–Med (1–3 days) | **High** | Implemented via `get_featured_art` Go RPC (`GET /api/featured-art`) and `FeaturedArtBackground.svelte` behind a frosted login card. See [08-auth-admin-and-moderation.md](08-auth-admin-and-moderation.md). |
| **4** | **UI Consistency (vs. Material UI)** | **Skip Material; use own tokens** | Low–Med (2–4 days) | **High** | Material looks too corporate and has Svelte 4/maintenance issues. Centralize the playful purple/pill aesthetic with CSS tokens + 6–8 Svelte primitives. |
| **5** | **Routing (vs. Ember)** | **Skip Ember; tidy current bridge** *(core bugs fixed)* | Low (1–2 days) | **Medium** | Ember is a full competing framework, not a router. Keep `svelte-spa-router`; core bugs in `UrlHelpers.js`, `playerState.js`, and `SceneSwitcher.js` are fixed, optional nav facade remains. |
| **6** | **Phaser 4+** | **Upgrade when convenient** | Small–Med (1–2 days) | **Medium** | Phaser `4.3.0` + `phaser4-rex-plugins` are stable. Adds native WebGL context-loss recovery on tablets; main task is adding `.render()` to `RenderTexture` calls. |
| **7** | **Svelte 5** | **Incremental upgrade** | Small–Med (2–5 days) | **Moderate** | Removes the Vite 6 override hack and unblocks modern Svelte libraries. Upgrade runtime in legacy-compat mode first; keep `svelte/store` for Phaser; migrate to runes gradually. |
| **8** | **3D Version in Three.js** | **Skip full rewrite** | Very High (6–12+ mos) | **Low / Negative ROI** | Kids' art is 2D and school hardware struggles with 3D WebGL. Optional middle ground: a 1–3 week standalone **3D Virtual Museum** overlay for exhibitions. |
| **Super Low** | **AWS → Cloudflare R2** | **Super low priority / defer** | Medium (2–4 days) | **Low unless AWS bill is high** | Defer. When/if revisited, note it also requires replacing AWS Serverless Image Handler (`convert_image`) **and** cleaning up leaked CloudFront `previewUrl`s stored in Nakama DB objects. |

---

## 1. Admin & Moderation Artwork Bugs *(Done)*

**Status:** **Fixed** — all 10 critical/functional bugs and 9 medium/low bugs were merged to `main` (without the Klecks drawing engine changes):
- **Moderation & Trash (`Moderate.svelte`, `ModalDialog.svelte`, `DeleteButton.svelte`, `DownloadButton.svelte`, `StatusBox.svelte`):** Replaced `delete trash[i]` with immutable filtering, fixed cursor/history pagination & tab resets, added monotonic `requestId` + `Promise.all` + keyed `{#each}`, stripped `previewUrl` from persisted DB values, wired `DownloadButton` to `getFile()`, fixed `ModalDialog` close/Enter/click handling, added full-size inspection/stop-motion playback & `animalchallenge`/`flowerchallenge` tabs.
- **Renaming, Profile & Upload (`nakamaHelpers.js`, `NameEdit.svelte`, `ProfilePage.svelte`, `Upload.svelte`, `storage.js`):** Routed cross-user renames and profile moderation through `updateObjectAdmin`, fixed `ProfilePage` admin private/trashed listing & index-`0` checks, fixed `Upload.svelte` filename/user/validation/error handling, fixed `ModeratorLiked.subscribe`, `Liked.get()`, and `ArtworkOptions.js` `previewUrl` typo.
- **Auth, Admin & UI polish (`App.svelte`, `Update.svelte`, `Admin.svelte`, `UserSelect.svelte`, `AdminMenu.svelte`, `ArtworkLoader.svelte`, `ArtListView.svelte`, `Liked.svelte`, `ToggleLikeButton.svelte`, `DebugPage.svelte`, `IconRenderer.svelte`):** Tightened route guards, preserved `meta` in `Update.svelte`, guarded null `meta`/system user, fixed `AdminMenu` i18n key (`nav.upload`), fixed `AW-icon-square-music.svg` double extension, and fixed `DebugPage` `on:click`.

See [08-auth-admin-and-moderation.md](08-auth-admin-and-moderation.md) for current behavior.

---

## 2. Drawing & Stop-Motion Engine → Klecks (`bitbof/klecks`)

**Verdict:** **Do it — Hybrid approach** (lean custom Canvas2D frame engine + vendored MIT Klecks brush modules) · **Effort:** 1–2 weeks · **Value:** Very High

### Why the current engine feels clunky
In `src/routes/apps/DrawingApp.svelte` (1,985 LOC), ARTWORLD uses `fabric-with-erasing` for all 6 art apps (`drawing`, `house`, `flowerchallenge`, `stopmotion`, `avatar`, `animalchallenge`), **but doesn't actually use Fabric's vector model**:
- **Per-stroke 2048×2048 PNG round-trip** (`DrawingApp.svelte:367–391`): On *every* `path:created`, it runs `toDataURL('image/png')`, clears the canvas, reloads it via `fabric.Image.fromURL()`, and flashes an `antiFlickerCanvas` for `20ms` to hide the flicker.
- **Heavy eyedropper & unbounded undo**: `getColorAtPoint` (`DrawingApp.svelte:125`) allocates a fresh 2048×2048 canvas on every `mousemove`, and line 935 checks `drawingCanvasUndoArray.length === maxUndo` on the store object instead of `$drawingCanvasUndoArray.length`, so undo never trims.
- **Limited brushes**: Only Fabric's basic `PencilBrush`, `CircleBrush`, `SprayBrush`, `PatternBrush`, and `EraserBrush` (no smoothing, no watercolor/smudge, no paint bucket).

### What Klecks gives you — and the catch
- **License & tech:** Klecks is **MIT-licensed**, and crucially **all 7 brushes are pure Canvas2D (`CanvasRenderingContext2D`)**, *not* WebGL (`glfx.ts` WebGL is only used for filters). That means **zero WebGL context conflict** with Phaser's `#phaserId` canvas.
- **Clean brush modules:** `pen` (circle/chalk/calligraphy/square + scatter), `blend` (watercolor mixing), `sketchy` (Harmony web lines), `smudge`, `pixel`, `chemy` (symmetry), and `eraser` all follow a clean `startLine` / `goLine` / `endLine` lifecycle decoupled from Klecks' UI.
- **The catch:** Klecks is **not published as a headless npm library**. Its embed API embeds the *entire* Klecks UI, and `KlApp` (~2,000 LOC) tightly wires DOM UI to its canvas/layer state. Ripping out Klecks' UI takes 2–4 weeks and still fights stop-motion's multi-frame model.

### Recommended Implementation Plan
1. **Replace Fabric with a ~300–400 LOC native Canvas2D frame engine** holding an array of in-memory `HTMLCanvasElement`s (one per frame) instead of base64 PNG strings:
   - Strokes draw directly to the active frame canvas — **zero per-stroke PNG serialization, zero `antiFlickerCanvas`, instant frame switching**.
   - Onion-skinning is just compositing `frameCanvases[currentFrame - 2]` at `0.2` alpha behind the canvas.
   - Eyedropper is a single `ctx.getImageData(x, y, 1, 1)` call (zero allocations).
   - Use **Pointer Events** (`pointerdown`/`pointermove`/`pointerup` + `setPointerCapture` + `touch-action: none`) for smooth iPad/touch/Apple Pencil pressure support.
   - Fast `ImageData`/dirty-rect undo stack per frame.
2. **Vendor Klecks' MIT brush & math files** (`src/app/script/klecks/brushes/` + stabilizer helpers) and expose them behind chunky, kid-friendly Svelte icons — plus a simple Canvas2D **Paint Bucket (flood fill)**.
3. **100% backward compatible**: Keep `src/routes/components/AppLoader.svelte`'s contract (`saveHandler()`, `clearCanvas()`, `changes`, `data`). Because Nakama only stores flat PNGs and horizontal PNG spritesheets (never Fabric JSON), every existing drawing, stop-motion, house, avatar, and printable flipbook continues working seamlessly.

*(Lighter alternative if only smooth markers/pens are needed without watercolor/smudge: custom Canvas2D engine + `perfect-freehand` (~3 KB), ~1 week.)*

---

## 3. Login Screen Featured-Art Grid *(Done)*

**Status:** **Implemented** (Option 1: Nginx-proxied `get_featured_art` Nakama Go RPC + `src/routes/auth/FeaturedArtBackground.svelte` + frosted card in `src/routes/auth/Login.svelte`).

See [08-auth-admin-and-moderation.md](08-auth-admin-and-moderation.md#emailpassword-login-srcroutesauthloginsvelte-srchelpersnakamahelpersjs) for the client UI/privacy behavior and [02-nakama-backend-and-storage.md](02-nakama-backend-and-storage.md) for the `get_featured_art` RPC details.

---

## 4. Google Material UI for More Consistency

**Verdict:** **Skip Material UI** — formalize lightweight design tokens + 6–8 Svelte primitives · **Effort:** 2–4 days · **Value:** High

### Why Material UI isn't a good fit
1. **Wrong vibe for a kids' art game:** ARTWORLD already has a distinctive, playful neo-brutalist/cartoon identity — bright purple (`#7300ed`), white rounded pills, chunky hard offset shadows (`5px 5px 0px #7300ed`), soft lilac trays (`#e0c1ff`), and **144 custom SVG icons** (`public/assets/SHB/svg/AW-icon-*.svg`). Material Design is built for text-heavy productivity apps and would clash with Phaser worlds and custom art, while still leaving ~70% of the UI (brush palettes, stop-motion filmstrips, HUD bars, home-edit drawers) completely custom.
2. **Poor technical fit on Svelte 4:**
   - Google's official `@material/web` has been in **maintenance mode** since mid-2024 (and has no official Material 3 Expressive web implementation).
   - Active Svelte Material 3 libraries (**SMUI v8+** and **`m3-svelte`**) **require Svelte 5**; Svelte 4 is stuck on legacy SMUI v7 (Material 2 + Sass pipeline).

### Why the UI feels inconsistent today (and how to fix it in 2–4 days)
- **Brand color drift:** No CSS custom properties; the primary purple drifted into `#7300ed` (70×), `#7300eb` (34×), and `#7300EC` (`src/routes/components/AppItem.svelte:97`).
- **Broken global default:** `public/global.css` sets `button { background-color: #fff; color: white; }` (white text on white), forcing components to override it everywhere.
- **Copy-pasted CSS & tiny touch targets:** `.app-close` is duplicated across 7 files; close/trash buttons in `src/routes/components/AppContainer.svelte` are only `1.7rem` (~27px) vs `40–50px` elsewhere; `src/routes/components/Notifications.svelte` uses a sharp-cornered dark `#333` toast; `src/routes/components/AdminMenu.svelte` references an unloaded `'Oswald'` font and has a missing `#` on `color: 7300eb;`.

**Recommended fix:**
- Create `src/styles/tokens.css` (unified purple/surface/danger colors, radii, hard shadows, z-index layers, and `--aw-touch-min: 44px` for kids' fingers on tablets).
- Extract 6–8 tiny primitives in `src/routes/components/ui/`: `IconButton`, `ActionButton`, `FloatingPanel`, `AdminCard`, `DataTable`.
- Restyle `Notifications.svelte` as a white/purple pill toast and replace the 7 legacy `svelte-icons/md/*` icons with `AW-icon-*.svg` (dropping the unmaintained `svelte-icons` package).

---

## 5. Routing & Ember.js

**Verdict:** **Rule out Ember; keep `svelte-spa-router` and tidy up the URL↔Store bridge** · **Effort:** 1–2 days · **Value:** Medium

### Why Ember is not an option
Ember.js (currently Ember 7.x / Polaris) is a **full competing frontend framework** (like Svelte, React, and Vue) — **not** a routing library you can plug into Svelte. Using Ember would require rewriting all 63 `.svelte` components from scratch.

### Architecture reality
ARTWORLD already uses `svelte-spa-router` (`^4.0.0`, ~27 files). Standard routes live in `src/App.svelte`, while game/art apps run through the **URL ↔ Store ↔ Phaser triad** (`src/routes/game/helpers/UrlHelpers.js`, `src/routes/game/class/SceneSwitcher.js`, `src/routes/components/AppLoader.svelte`, `src/routes/game/playerState.js`). See [01-architecture-and-routing.md](01-architecture-and-routing.md).

No web router (Ember, SvelteKit, `sv-router`) natively keeps a Phaser WebGL canvas alive, pauses its loop, swaps Nakama WebSocket streams, and `replaceState`s coordinates on drag.

### Cleanup Status
- **Fixed:**
  - `UrlHelpers.js`: `parseQueryString()` now uses recursive `getSceneInfo(SCENE_INFO, currentLocation.scene)` instead of top-level `SCENE_INFO.find(...)` so `?x=&y=` hydration works for all child worlds.
  - `UrlHelpers.js`: `NaN` fallback for `query.y` now clamps `pos.y` against `minY`/`maxY` instead of `minX`/`maxX`.
  - `UrlHelpers.js`: `findParentScenes()` checks `result.length > 0` before early-returning; `parseURL()` safely guards empty `parts[1]` and falsy `ManageSession.currentScene`.
  - `playerState.js`: `PlayerHistory.getAt()` copies the array (`[...get(PlayerHistoryStore)].reverse()`) instead of mutating the store in place.
  - `SceneSwitcher.js` + `ManageSession.js` + `App.svelte`: `ManageSession.game` is initialized and assigned in `startGame()`, with safe optional chaining in `startSceneCloseApp()`.
- **Optional next step:** Wrap navigation (`openApp()`, `closeApp()`, `goToScene()`, `goBack()`) in one small facade so ~10 components stop manually coordinating `push`/`pop`/`PlayerHistory`/`forceHistoryReplace`.

---

## 6. Upgrade to Phaser 4+

**Verdict:** **Viable now (good maintenance PR, medium priority)** · **Effort:** 1–2 days + device QA · **Value:** Medium

- **Status:** **Phaser `4.3.0`** ("Arrakis") is production-stable (Phaser 3 ended at `3.90.0`). **`phaser4-rex-plugins`** covers both active Rex plugins in this repo:
  1. `GesturesPlugin` (`src/routes/game/helpers/InputHelper.js`)
  2. `OutlinePipelinePlugin` → Phaser 4 Filter API `rexOutlineFilter` (`src/routes/game/class/GenerateLocation.js` — or swap to built-in `filters.internal.addGlow` to drop the outline plugin altogether).
- **Main benefit:** **Native WebGL context-loss recovery** (prevents black canvases when kids switch tabs or toggle art apps on iPads/Android tablets).
- **Breaking changes to update:**
  1. **`RenderTexture` explicit `.render()` (CRITICAL):** Phaser 4 buffers `.draw()`/`.erase()`/`.fill()`/`.clear()` and requires `.render()` before `.saveTexture()` or chained `.erase()` (`src/routes/game/class/Background.js` ~12 methods, `src/routes/game/scenes/PreloadScene.js`, plus legacy `Location1.js` / `GraffitiWall.js`).
  2. **Portal outline migration:** `src/routes/game/gameConfig.js` + `GenerateLocation.js` (`enableFilters()`).
  3. **Removed APIs in legacy/unused files:** `Location4.js:197` (`textures.generate()` removed) and unused `Exhibition.js` (`scene.add.mesh` removed) / `R_UI.js`.

---

## 7. Upgrade to Svelte 5

**Verdict:** **Do incrementally (runtime/tooling first in legacy mode, runes later)** · **Effort:** 1–2 days (runtime) + 2–3 days (`svelte-spa-router` v5) · **Value:** Moderate

You have **63 source `.svelte` files** (~16.3k LOC) plus generated `src/nakama.svelte`, and **48 plain `.js` Phaser files** importing `svelte/store`.

| Package | Current | Svelte 5 Status & Action |
| :--- | :--- | :--- |
| `@sveltejs/vite-plugin-svelte` | `^3.0.1` | Upgrade to **`^5.x`** — removes the `"vite": "$vite"` override hack in `package.json` for Vite 6. |
| `eslint-plugin-svelte` | `^2.39.0` | Upgrade to **`^3.x`** (works with existing ESLint 8.57 flat config). |
| `svelte-i18n` | `^4.0.0` | **Works as-is** (uses `svelte/store`). |
| `svelte-select` | `^5.8.3` | Upgrade to **`^6.x`** (only 2 files: `PostSend.svelte`, `UserSelect.svelte`). |
| `svelte-icons` | `^2.1.0` | **Drop it** (unmaintained; only 7 icons in 2 files + alias in `vite.config.js`). |
| `svelte-spa-router` | `^4.0.0` | **Biggest friction point:** v5.x drops store exports (`loc`, `location`, `querystring`) used in `UrlHelpers.js`, `AppLoader.svelte`, `nakamaHelpers.js`. Needs a small `hashchange` or `.svelte.js` wrapper. |

**Key guardrails:**
- **Keep `svelte/store`** for the Phaser ↔ Svelte boundary (48 `.js` files call `.subscribe()`/`get()`).
- Update `src/main.js` from `new App({ target })` to `mount(App, { target })`.
- Update `src/nakama_dev.svelte` and `src/nakama_production.svelte` (`<script module>`), never generated `src/nakama.svelte`.

---

## 8. Making a 3D Version in Three.js

**Verdict:** **Skip full rewrite** — optionally prototype a **small standalone 3D Virtual Museum overlay** · **Effort:** 6–12+ months (full rewrite) vs. 1–3 weeks (museum room)

- **Why skip a full rewrite:** 41 Phaser scenes (~20k LOC), 808 2D assets (~95 MB), 100% 2D kids' art, Three.js lacks game engine batteries (physics/gestures/tweens/scene manager), 3D controls confuse young kids on touchscreens, and school Chromebooks/older iPads hit WebGL VRAM limits fast (`Background.js` already notes `>1024px` textures crashed Android even in 2D).
- **Smart middle ground:** One lightweight Three.js gallery room mounted as a Svelte overlay (pausing Phaser underneath, using plain `three` since Threlte v8 requires Svelte 5), pulling Nakama artworks at `512×512` with baked lighting and tap-to-glide guided camera controls.

---

## 9. Transition from AWS to Cloudflare R2 *(Super Low Priority)*

**Verdict:** **Super low priority / Defer** · **Effort:** 2–4 days (~90% backend/infra, ~10% client)

When/if revisited:
- `ARTWORLD_client` has zero AWS SDK/env vars; all storage runs through 4 Nakama Go RPCs (`upload_file`, `download_file`, `delete_file`, `convert_image`).
- Almost every rendered image uses **AWS Serverless Image Handler** (`convert_image`), so migrating off AWS also requires replacing `convert_image` (e.g., Cloudflare Worker + `/cdn-cgi/image` or self-hosted `imgproxy`).
- **Critical pitfall to fix before ever shutting down CloudFront:** Live CloudFront `previewUrl`s have leaked into Nakama Postgres DB objects (`storage.js`, `PlaceHomeElement.svelte`, `EditHome.svelte`, `HomeElementGroup.svelte`, `SendArtMail.svelte`, `PostSend.svelte`), and `storage.js`, `Mail.svelte`, and `HomeElementGroup.svelte` reuse them without calling `convertImage()`. Also switch upload `PUT` headers in `nakamaHelpers.js` / `Upload.svelte` from `'multipart/form-data'` to `'image/png'`.

---

## Bonus: Rebuilding the Top-Right Minimap Cleanly

`src/routes/game/scenes/UIScene.js` has a commented-out secondary Phaser camera minimap (`cameras.add`/`remove`), which easily breaks across 41 differently-sized worlds, dynamic zoom, and mobile `Scale.FIT` vs desktop `Scale.RESIZE`.

Instead, build a **~80-line Svelte HUD component** in `src/routes/components/` subscribing to `$PlayerPos` + `$PlayerLocation`, reading world bounds and portal positions from `src/constants.js` (`SCENE_INFO`), and rendering a `120×120` SVG/div with a player dot and portal dots. Zero WebGL cost and immune to Phaser camera quirks.
