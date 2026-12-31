# ARTWORLD_client — Upgrade & Feature Roadmap Advice

This document captures open architectural upgrades, cleanup work, and deferred ideas grounded in `ARTWORLD_client`'s codebase (`src/`, `package.json`, `docs_files_md/ai-docs/`). Completed items (admin/moderation artwork bug fixes, login featured-art grid, and core URL/session/gallery icon fixes) have been moved into the corresponding subsystem docs (`01`, `02`, `05`, `06`, `07`, `08`).

---

## Executive Priority Matrix

| Priority | Idea | Verdict | Effort | Value for Kids & Dev | Bottom Line |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | **UI Cleanup: Design Tokens & Svelte Primitives** | **Do it** | Low–Med (2–4 days) | **High** | Centralize the playful purple/pill aesthetic with CSS tokens, `44px` touch targets, and 6–8 Svelte primitives; drop `svelte-icons`. |
| **2** | **Navigation Facade Optimization** | **Investigate & tidy** | Low (1–2 days) | **Medium** | Keep `svelte-spa-router` and investigate wrapping navigation (`openApp()`, `closeApp()`, `goToScene()`, `goBack()`) in one small facade so components stop manually coordinating `push`/`pop`/`PlayerHistory`/`forceHistoryReplace`. |
| **3** | **Phaser 4+** | **Upgrade when convenient** | Small–Med (1–2 days) | **Medium** | Phaser `4.3.0` + `phaser4-rex-plugins` are stable. Adds native WebGL context-loss recovery on tablets; main task is adding `.render()` to `RenderTexture` calls. |
| **4** | **Svelte 5** | **Incremental upgrade** | Small–Med (2–5 days) | **Moderate** | Removes the Vite 6 override hack and unblocks modern Svelte libraries. Upgrade runtime in legacy-compat mode first; keep `svelte/store` for Phaser; migrate to runes gradually. |
| **5** | **3D Version in Three.js** | **Skip full rewrite** | Very High (6–12+ mos) | **Low / Negative ROI** | Kids' art is 2D and school hardware struggles with 3D WebGL. Optional middle ground: a 1–3 week standalone **3D Virtual Museum** overlay for exhibitions. |
| **Parked** | **Klecks drawing engine** | **Parked on separate branch** | Medium (1–2 wks) | **Very High** | Investigated hybrid Canvas2D frame engine + vendored MIT Klecks brushes; parked on another branch to revisit later. |
| **Super Low** | **AWS → Cloudflare R2** | **Super low priority / defer** | Medium (2–4 days) | **Low unless AWS bill is high** | Defer. When/if revisited, note it also requires replacing AWS Serverless Image Handler (`convert_image`) **and** cleaning up leaked CloudFront `previewUrl`s stored in Nakama DB objects. |

---

## 1. UI Cleanup: Design Tokens & Svelte Primitives

**Verdict:** **Do it** — formalize lightweight design tokens + 6–8 Svelte primitives · **Effort:** 2–4 days · **Value:** High

ARTWORLD already has a distinctive, playful neo-brutalist/cartoon identity — bright purple (`#7300ed`), white rounded pills, chunky hard offset shadows (`5px 5px 0px #7300ed`), soft lilac trays (`#e0c1ff`), and **144 custom SVG icons** (`public/assets/SHB/svg/AW-icon-*.svg`).

### Why the UI feels inconsistent today (and how to fix it in 2–4 days)
- **Brand color drift:** No CSS custom properties; the primary purple drifted into `#7300ed` (70×), `#7300eb` (34×), and `#7300EC` (`src/routes/components/AppItem.svelte:97`).
- **Broken global default:** `public/global.css` sets `button { background-color: #fff; color: white; }` (white text on white), forcing components to override it everywhere.
- **Copy-pasted CSS & tiny touch targets:** `.app-close` is duplicated across 7 files; close/trash buttons in `src/routes/components/AppContainer.svelte` are only `1.7rem` (~27px) vs `40–50px` elsewhere; `src/routes/components/Notifications.svelte` uses a sharp-cornered dark `#333` toast; `src/routes/components/AdminMenu.svelte` references an unloaded `'Oswald'` font and has a missing `#` on `color: 7300eb;`.

**Recommended cleanup:**
- Create `src/styles/tokens.css` (unified purple/surface/danger colors, radii, hard shadows, z-index layers, and `--aw-touch-min: 44px` for kids' fingers on tablets).
- Extract 6–8 tiny primitives in `src/routes/components/ui/`: `IconButton`, `ActionButton`, `FloatingPanel`, `AdminCard`, `DataTable`.
- Restyle `Notifications.svelte` as a white/purple pill toast and replace the 7 legacy `svelte-icons/md/*` icons with `AW-icon-*.svg` (dropping the unmaintained `svelte-icons` package).

---

## 2. Navigation Facade Optimization

**Verdict:** **Keep `svelte-spa-router` and investigate a small navigation facade** · **Effort:** 1–2 days · **Value:** Medium

### Architecture context
ARTWORLD uses `svelte-spa-router` (`^4.0.0`, ~27 files). Standard routes live in `src/App.svelte`, while game/art apps run through the **URL ↔ Store ↔ Phaser triad** (`src/routes/game/helpers/UrlHelpers.js`, `src/routes/game/class/SceneSwitcher.js`, `src/routes/components/AppLoader.svelte`, `src/routes/game/playerState.js`). See [01-architecture-and-routing.md](01-architecture-and-routing.md).

### Optimization to investigate
- **Navigation facade:** Wrap navigation (`openApp()`, `closeApp()`, `goToScene()`, `goBack()`) in one small facade module so ~10 components (`TopBar.svelte`, `AppLoader.svelte`, `AppItem.svelte`, `ItemsBar.svelte`, `SelectedOnlinePlayerBar.svelte`, `Friends.svelte`, `Mail.svelte`, `Liked.svelte`, etc.) stop manually coordinating `push`/`pop`/`PlayerHistory`/`PlayerLocation`/`PlayerPos`/`PlayerUpdate.set({ forceHistoryReplace: false })`.
- Audit any duplicate history pushes, timing-dependent `setTimeout` teleports (e.g., `TopBar.goHome()`), and inconsistent house teleport offsets across components.

---

## 3. Upgrade to Phaser 4+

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

## 4. Upgrade to Svelte 5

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

## 5. Making a 3D Version in Three.js

**Verdict:** **Skip full rewrite** — optionally prototype a **small standalone 3D Virtual Museum overlay** · **Effort:** 6–12+ months (full rewrite) vs. 1–3 weeks (museum room)

- **Why skip a full rewrite:** 41 Phaser scenes (~20k LOC), 808 2D assets (~95 MB), 100% 2D kids' art, Three.js lacks game engine batteries (physics/gestures/tweens/scene manager), 3D controls confuse young kids on touchscreens, and school Chromebooks/older iPads hit WebGL VRAM limits fast (`Background.js` already notes `>1024px` textures crashed Android even in 2D).
- **Smart middle ground:** One lightweight Three.js gallery room mounted as a Svelte overlay (pausing Phaser underneath, using plain `three` since Threlte v8 requires Svelte 5), pulling Nakama artworks at `512×512` with baked lighting and tap-to-glide guided camera controls.

---

## 6. Transition from AWS to Cloudflare R2 *(Super Low Priority)*

**Verdict:** **Super low priority / Defer** · **Effort:** 2–4 days (~90% backend/infra, ~10% client)

When/if revisited:
- `ARTWORLD_client` has zero AWS SDK/env vars; all storage runs through 4 Nakama Go RPCs (`upload_file`, `download_file`, `delete_file`, `convert_image`).
- Almost every rendered image uses **AWS Serverless Image Handler** (`convert_image`), so migrating off AWS also requires replacing `convert_image` (e.g., Cloudflare Worker + `/cdn-cgi/image` or self-hosted `imgproxy`).
- **Critical pitfall to fix before ever shutting down CloudFront:** Live CloudFront `previewUrl`s have leaked into Nakama Postgres DB objects (`storage.js`, `PlaceHomeElement.svelte`, `EditHome.svelte`, `HomeElementGroup.svelte`, `SendArtMail.svelte`, `PostSend.svelte`), and `storage.js`, `Mail.svelte`, and `HomeElementGroup.svelte` reuse them without calling `convertImage()`. Also switch upload `PUT` headers in `nakamaHelpers.js` / `Upload.svelte` from `'multipart/form-data'` to `'image/png'`.

---

## Recently Completed

- **Unidirectional Navigation Facade & Scene-Switching Revamp**: Replaced circular URL ↔ Store ↔ `PlayerHistory` subscriptions with `src/routes/game/helpers/Navigation.js`, `CanGoBack` (`history.state.awIndex`), and a serialized `SceneSwitcher.js`. Fixed user-home back-button double-entry bug, aligned in-game Back with Browser Back/Forward, added Browser Back auto-save for Art Apps, paused Phaser on `<Router>` pages, and centralized house-exterior teleports.
- **Top-Right Svelte Minimap (`MiniMap.svelte`)**: Replaced the disabled secondary Phaser camera minimap in `UIScene.js` with a Svelte HUD overlay (`src/routes/components/MiniMap.svelte`, `src/routes/game/minimapConfig.js`, `scripts/generateMinimapThumbnails.py`) featuring stitched world thumbnails, red viewport rectangle, pulsating red player dot (`LivePlayerPos`), click-to-move (`Move.moveToNormalizedPoint`), and always-visible zoom controls underneath.
