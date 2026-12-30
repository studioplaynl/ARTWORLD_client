# ARTWORLD_client — AI Agent Documentation

Multi-user 2D art-making web game for kids. Kids explore themed Phaser worlds, decorate personal homes, and create drawings/stop-motions/challenges in Svelte overlay apps backed by a Nakama server.

## Tech Stack & Build/Env Gotchas

- **Stack**: Svelte 4 (`svelte-spa-router` hash routing), Phaser 3.87 (WebGL + Arcade physics + `phaser3-rex-plugins`), Nakama JS SDK (`@heroiclabs/nakama-js` 2.7), Vite 6, Fabric.js (`fabric-with-erasing`), dual i18n (`svelte-i18n` + `i18next`).
- **Generated files overwritten on every script**: `manageNpmScripts.js` deletes and recreates `src/nakama.svelte` and `.env` on `npm run dev | build | build_artworld | build_betaworld`. Edit `src/nakama_dev.svelte`, `src/nakama_production.svelte`, or `.env.*` instead of the generated copies.
- **Version file**: `src/version.js` regenerates `src/version_dev.js` before every dev/build run.
- **Vite build target**: `vite.config.js` builds directly into `public/` with `emptyOutDir: false` (preserving `public/assets/`) and fixed bundle names (`index.js`, `[name].js`, `index.[ext]`). `manageNpmScripts.js` deletes only `public/index.{html,js,css}` before production builds.
- **Loader timeout rewrite**: `vite.config.js` defines `__LOADER_TIMEOUT__` as `1000` ms for dev; `postbuild.js` replaces `__LOADER_TIMEOUT__` in `public/index.html` with `25000` ms after production builds.
- **Featured-art proxy & static cache**: In production, Nginx proxies `/api/featured-art` to Nakama's `get_featured_art` RPC and serves `/featured-art/` directly from `/var/www/artworld/featured-art/` (shared volume with Nakama). Locally, `vite.config.js` proxies `/api/featured-art` to `localhost:7350` and serves `/featured-art/` from `../ARTWORLD_nakama_server/data/featured-art`.
- **Docs site**: `mkdocs.yml` compiles `docs_dir: 'docs_files_md'` into `site_dir: 'docs'` (Material theme).

## Directory Map (`src/`)

| Path | Responsibility |
| :--- | :--- |
| `src/main.js`, `src/App.svelte` | Entry point, auth gate, Phaser mount (`#phaserId`), Svelte overlay stack, `svelte-spa-router` routes. |
| `src/constants.js` | `SCENE_INFO` world hierarchy/sizes/portals, `APPS`, artwork sizes/limits, notification & friend codes. |
| `src/session.js`, `src/storage.js`, `src/stores/` | Reactive Svelte stores (`Session`, `Profile`, `CurrentApp`, UI flags, Nakama object caches, user list). |
| `src/nakama_dev.svelte`, `src/nakama_production.svelte` | Nakama client/SSL config templates copied to `src/nakama.svelte` by `manageNpmScripts.js`. |
| `src/helpers/` | Nakama RPC/storage/auth helpers (`nakamaHelpers.js`), device detection, debug logging (`dlog`/`dwarn`). |
| `src/language/{nl,en,ru,ar}/` | Translation JSON files consumed by both `svelte-i18n` (Svelte) and `i18next` (Phaser `UIScene`). |
| `src/routes/game/` | Phaser bootstrap (`gameConfig.js`), `ManageSession.js`, `playerState.js`, `scenes/`, `class/`, `helpers/`. |
| `src/routes/apps/` | Full-screen Svelte art/creation overlays (`DrawingApp`, `StopMotionApp`, `MarioSequencer`, `Preview`). |
| `src/routes/components/` | Persistent HUD overlays (`TopBar`, `ItemsBar`, `EditHome`, `AppLoader`, `SelectedOnlinePlayerBar`, `AdminMenu`, `Notifications`). |
| `src/routes/auth/`, `src/routes/admin/` | Login/QR/registration/profile-update and admin/moderator dashboards. |
| `src/routes/tutorials/` | Interactive onboarding/gesture tutorials (`TutLoader.svelte`). |

## Core Architectural Invariants & Cross-Cutting Gotchas

- **Svelte overlays sit above a single Phaser canvas**: `#phaserId` runs continuously while logged in; art apps (`AppLoader.svelte`) and admin/auth routes (`<Router>`) render over it. Opening an art app pauses the Phaser scene and game loop rather than destroying the `Phaser.Game` instance.
- **URL ↔ Store ↔ Phaser triad**: Game navigation (`PlayerLocation`, `PlayerPos`, `PlayerZoom`) and app switching (`CurrentApp`) are synchronized through the hash URL by `UrlHelpers.js` and `SceneSwitcher.js`. Always change game location/position via stores and art apps via hash URLs.
- **Dual coordinate systems**: Nakama, URLs, `SCENE_INFO`, and Svelte stores use **Artworld coordinates** (origin at world center, Y-up); Phaser uses **2D canvas coordinates** (origin at top-left, Y-down). Convert at the boundary with `CoordinatesTranslator.js`.
- **`Profile.meta.Azc` casing**: Normal user metadata uses capitalized `meta.Azc` (home world / location), but legacy accounts from a past server bug may have lowercase `meta.azc` (see `ItemsBar.svelte` and `Admin.svelte` fallbacks).
- **`ServerCall.js` is the Phaser-to-Nakama hub**: World objects, homes, artworks, likes, and Phaser `game.events` listeners for home elements are concentrated in `src/routes/game/class/ServerCall.js`.
- **Dual i18n systems**: Svelte UI uses `svelte-i18n`; Phaser `UIScene` initializes a separate `i18next` instance and syncs it on `locale.subscribe` (restarting the active Phaser scene on language change).
- **Global right-click override**: `App.svelte` intercepts `contextmenu` globally, calls `e.preventDefault()`, and re-dispatches `e.target.click()`.

## Feature Documentation Index

Read the matching doc before modifying or debugging its subsystem:

| Document | Covers | Read when... |
| :--- | :--- | :--- |
| [01-architecture-and-routing.md](01-architecture-and-routing.md) | Bootstrap lifecycle, Svelte ↔ Phaser bridge (`game.events` & stores), URL ↔ Store ↔ `SceneSwitcher` loop, `CoordinatesTranslator`, `ManageSession` singleton. | Tracing startup/onboarding, debugging hash routes or query params, fixing scene/app pause-resume, converting coordinates, or wiring Svelte ↔ Phaser events. |
| [02-nakama-backend-and-storage.md](02-nakama-backend-and-storage.md) | Nakama client/env swapping (`manageNpmScripts.js`), complete RPC/API catalog (`nakamaHelpers.js`), image upload/conversion pipeline, storage collections, `storage.js` & `stores/`. | Calling Nakama APIs/RPCs, uploading/converting art assets, reading/writing storage objects, or modifying `storage.js` caches. |
| [03-worlds-and-scenes.md](03-worlds-and-scenes.md) | Scene registry (`SCENE_INFO` + `gameConfig.js`), `Artworld` hub, home-area world patterns, `GenerateLocation` portals, backgrounds, `PlaceElement`, `gameEditMode` (`DebugFuntions.js`), world recipe. | Adding or modifying a world/portal, changing scene backgrounds or placement, or using `gameEditMode`. |
| [04-player-movement-and-multiplayer.md](04-player-movement-and-multiplayer.md) | Local player/avatar lifecycle (`Player.js`, `PlayerDefault`), drag/double-tap/store movement (`InputHelper.js`, `Move.js`), camera/zoom/minimap, Nakama streams, `OnlinePlayer`, `SelectedOnlinePlayerBar`. | Changing movement/controls or camera/zoom, debugging multiplayer streams/presence, modifying avatar animations, or editing online-player interactions. |
| [05-user-homes-and-customization.md](05-user-homes-and-customization.md) | Home exterior portals, `DefaultUserHome` interior, paginated art galleries (`GalleryManager.js`, `homeGalleryStore`), `HomeElements` + `EditHome.svelte` + `ServerCall.js`, scene cleanup. | Working on user houses, home galleries, `EditHome` decoration controls, `homeElement_*` events, or home ownership permissions. |
| [06-art-apps-and-challenges.md](06-art-apps-and-challenges.md) | `AppLoader`/`AppContainer`, `DrawingApp` (Fabric.js), `StopMotionApp`, `MarioSequencer`, `Preview`, `ChallengeAnimalGarden`/`ChallengeFlowerField`, artwork actions/sharing. | Modifying drawing/stop-motion/music tools, adding an art app, fixing save/load in `AppLoader`, or changing challenge scenes. |
| [07-social-ui-and-navigation.md](07-social-ui-and-navigation.md) | Always-on HUD (`TopBar`, `ItemsBar`, `Notifications`), social/profile views (`ProfilePage`, `Friends`, `Mail`, `Awards`, `Liked`, `AppGroup`), `TutLoader` tutorials/achievements, UI primitives, dual i18n. | Editing HUD bars, friend/mail/like/award views, notification handling, tutorials, or translations. |
| [08-auth-admin-and-moderation.md](08-auth-admin-and-moderation.md) | Login/QR auth (`Login`, `QRScanner`), session restore/expiry/logout, roles (`admin`/`moderator`/`kunstenaar`/`speler`) & route guards, `Register`/`Update`/`PrintQrCodesSheet`, `Admin`/`Moderate`/`Upload`/`DebugPage`/`AdminMenu`. | Changing login/logout/session expiry, role-gated routes, QR login/printing, or admin/moderation tools. |
| [upgrade-roadmap.md](upgrade-roadmap.md) | Open upgrade roadmap (UI tokens/primitives cleanup, navigation facade investigation, Phaser 4, Svelte 5, Three.js museum, parked Klecks branch, AWS → R2, Svelte minimap). | Planning upcoming upgrades, UI cleanup, or navigation facade optimization. |

## Documentation Status

| Step | Deliverable | Status |
| :--- | :--- | :--- |
| Step 1 | `index.md` + `01-architecture-and-routing.md` | done |
| Step 2 | `02-nakama-backend-and-storage.md` | done |
| Step 3 | `03-worlds-and-scenes.md` | done |
| Step 4 | `04-player-movement-and-multiplayer.md` | done |
| Step 5 | `05-user-homes-and-customization.md` | done |
| Step 6 | `06-art-apps-and-challenges.md` | done |
| Step 7 | `07-social-ui-and-navigation.md` | done |
| Step 8 | `08-auth-admin-and-moderation.md` | done |
| Step 9 | Cross-doc review & link/symbol audit | done |
