# 01 — Architecture, Bootstrap & Routing

## Bootstrap Lifecycle

1. **`index.html`** renders the `#loader` splash screen (with a reload `#button` shown after `__LOADER_TIMEOUT__`: `1000` ms dev, `25000` ms prod) and loads `/src/main.js`.
2. **`src/main.js`** logs `APP_VERSION` (`src/version_dev.js`) and mounts `src/App.svelte` onto `document.body`.
3. **`src/App.svelte` (`onMount`)**:
   - Hides `#loader` (`.classList.add('hide')`).
   - Calls `restoreSession()` (`src/helpers/nakamaHelpers.js`), then `checkLoginExpired()`. If expired: calls `logout()` and sets `Error`. Otherwise sets `mounted = true`.
   - Reactive gate: `isLoggedIn = Boolean($Session !== null && $Profile?.username)`.
   - When `!isLoggedIn`: resets `PlayerLocation.set({ scene: null })` and `push('/login')`.
   - When `isLoggedIn && typeof game === 'undefined' && mounted`: runs `sessionCheck()` and `startGame()` (awaits `tick()` so `<div id="phaserId">` exists, sets `game = new Phaser.Game(gameConfig)` and `ManageSession.game = game`).
4. **`PreloadScene`** (`src/routes/game/scenes/PreloadScene.js`, first entry in `gameConfig.js` `SCENES`):
   - Preloads shared UI icons, SVGs (`this.load.svg` including `drawing-icon` and `animation-icon` at `scale: 2`), spritesheet `'avatar1'`, and generates procedural textures (`greyCircle_64`, `purpleCircle_128`, `greySquare_256`, `purpleSquare_256`, `enterButtonHitArea`, `whiteSquare_256`).
   - `Preloader.Loading(this)` sets `this.scene.loadingDone = true` on completion; `PreloadScene.update()` consumes it and calls `this.scene.launch('GameOnboarding')`.
5. **`GameOnboarding`** (`src/routes/game/scenes/GameOnboarding.js`):
   - Calls `parseQueryString()` to hydrate `PlayerLocation`, `PlayerPos`, `PlayerZoom` from the URL.
   - If `PlayerLocation.scene` is still `null`, falls back to `$Profile.meta.PosX/PosY` and `$Profile.meta.Location` (detected as a house if `checkIfLocationLooksLikeAHouse()` returns true, otherwise validated via `checkIfSceneIsAllowed()`).
   - If `PlayerPos` is still `null`, randomizes `x, y` in `[-150, 150)`.
   - Invalid scene falls back to `DEFAULT_SCENE` (`'Artworld'`) and calls `PlayerHistory.pop()`.
   - If targeting a house (`targetHouse`), verifies the house has objects via `listObjects('home', targetHouse, 1)`; on error, falls back to `DEFAULT_SCENE`.
   - Calls `updateLastValidState()`, then `launchGame()`:
     - `await ManageSession.createSocket()` + `await ManageSession.waitForConnection()` (10s timeout).
     - `this.scene.start(targetScene, { user_id: targetHouse })` and `this.scene.launch('UIScene')`.
6. **`UIScene`** (`src/routes/game/scenes/UIScene.js`):
   - Runs concurrently on top of the active world scene (`this.scene.bringToTop()`).
   - Initializes `i18next` and syncs with `svelte-i18n` `locale` (calling `scene.restart()` on language changes).
   - Handles fullscreen resize (`isFullscreen` store), keyboard debug/edit hooks (`DebugFuntions.keyboard(this)`), and bridges Svelte stores to Phaser (see below).
   - Note: `createMinimap()` is currently a no-op (`checkAndCreateMinimap()` is commented out).

## Svelte ↔ Phaser Bridge

### DOM Layering & Input
- When `isLoggedIn` is true, `App.svelte` renders `<main><div id="phaserId"></div></main>` followed by persistent Svelte overlays: `Itemsbar`, `SelectedOnlinePlayerBar`, `EditHome`, `AppLoader`, `TopBar`, `AchievementAnimation`, `TutLoader`, then `AdminMenu`, `<Router routes={routes} />`, and `Notifications` on top.
- `gameConfig.js` sets `input.windowEvents: false` so clicks on Svelte overlays do not propagate to Phaser.
- `gameConfig.js` selects `Phaser.Scale.FIT` on mobile/tablet and `Phaser.Scale.RESIZE` on desktop (`getDeviceType()`).

### Svelte Stores Driving Phaser (and vice versa)

| Store (File) | Direction & Consumer |
| :--- | :--- |
| `PlayerLocation` (`playerState.js`) | `{ scene, house }` (read-only output driven by `Navigation.js`) → `TopBar`, `MiniMap`, `UIScene` (clears loader), `App.svelte` (`<title>`). |
| `PlayerPos` (`playerState.js`) | `{ x, y }` in Artworld coords (driven by `Navigation.js` / `Move.js` via `syncPositionFromGame`) → `App.svelte` (`<title>`), `MiniMap`, scene spawns. |
| `PlayerZoom` (`playerState.js`) | Number (`0.3`–`3.0`, default `0.8`, helpers `.in()`, `.out()`, `.pinch()`, `.reset()` sync URL via `replaceState`) → `UIScene` sets `ManageSession.currentScene.gameCam.zoom` and `ManageSession.currentZoom`. |
| `CanGoBack` (`playerState.js`) | Boolean derived from `window.history.state.awIndex > 0` → `TopBar.svelte` Back button visibility; keeps in-game Back and browser Back identical. |
| `CurrentApp` (`session.js`) | Active app name (`'game'`, `'drawing'`, `'stopmotion'`, etc., or `null` on `<Router>` pages) → `AppLoader.svelte` mounts/unmounts art app overlay; `App.svelte` updates `<title>`. Driven by `Navigation.js`. |
| `Profile` (`session.js`) | Persisted in `localStorage` → `UIScene` syncs `ManageSession.userHomeLocation = value.meta.Azc`. |
| `ShowItemsBar` (`session.js`) | Boolean → toggled from Phaser (`PlayerDefault.js` sets `true`, `Player.js` & `InputHelper.js` set `false`) to show/hide `ItemsBar.svelte`. |
| `HomeEditBarExpanded` (`session.js`) | Boolean → `UIScene` emits `game.events.emit('toggleHomeElement_Controls', value)`. |
| `homeElement_Selected` (`storage.js`) | Selected home element → `UIScene` emits `game.events.emit('homeElement_Selected', value)`. |
| `Liked` (`storage.js`) | `UIScene` subscribes and mirrors into `ManageSession.likedStore`, calling `Liked.get()`. |

### Phaser Events (`game.events` vs `scene.events`)

| Event | Bus | Emitter | Listener(s) |
| :--- | :--- | :--- | :--- |
| `homeElemetDeleted` *(exact spelling—missing `n`)* | `game.events` | `App.svelte` (`EditHome` `on:deleteHomeElementPhaser`) | `ServerCall.js` |
| `homeElement_Selected` | `game.events` | `UIScene.js` (`homeElement_Selected.subscribe`) | `ServerCall.js` |
| `toggleHomeElement_Controls` | `game.events` | `UIScene.js` (`HomeEditBarExpanded.subscribe`) | `ServerCall.js` |
| `homeElements_show` | `game.events` | `UIScene.reloadHomeElements()` | *(currently no active listeners)* |
| `gameEditMode` (`'on'` / `'off'`) | `UIScene` `scene.events` | `DebugFuntions.js` (keyboard toggle) | `UIScene.js` (`gameEditModeSign`, `editElementsScene` → restarts current scene) |

## Unidirectional Navigation (`Navigation.js` → Stores → `SceneSwitcher.js`)

### Three Route Modes (`src/routes/game/helpers/Navigation.js`)
1. **`game` routes** (`/` or `/game?location=...&[house=...]&x=...&y=...&zoom=...`):
   - Active Phaser world or `DefaultUserHome`. `CurrentApp = 'game'`, `AppLoader` closed, `<Router>` empty.
   - Fresh portal entry into a non-home world defaults to `(0, 0)`; fresh entry into `DefaultUserHome` defaults to `(-1640, 800)` (near the galleries). Back/Forward/Reload restores the URL's saved `(x, y)`.
2. **`app` routes** (`constants.js` `LOADER_APPS`: `house`, `avatar`, `drawing`, `stopmotion`, `animalchallenge`, `flowerchallenge`, `mariosound`):
   - Opens `AppLoader.svelte` overlay (`/drawing` for new, `/drawing?userId=<uuid>&key=<key>` for existing/preview).
   - Pauses Phaser (`SceneSwitcher.pauseForApp(appName)`) and switches Nakama stream to `appName`.
   - Leaving an Art App via Browser Back or `AdminMenu` awaits `AppLoader`'s registered `beforeLeaveApp` hook (auto-saving if `changes > 0`) **before** unmounting the editor.
3. **`page` routes** (`App.svelte` `<Router>`): `/login/:user?/:password?`, `/friends`, `/profile/:user?`, `/upload/:user?/:name?`, `/moderator`, `/admin`, `/register`, `/printSheet`, `/debug`, `/update/:user?`, `/users`.
   - Sets `CurrentApp = null` (closing any open art app), pauses Phaser (`SceneSwitcher.pauseForPage()`, leaving the active stream cleanly), and resumes on return to `/game`.
   - Unknown/ghost hashes redirect via `replace` to the last valid game URL (or `Artworld`).

### Single History Stack (`window.history` + `awIndex`)
- **Locations/apps/pages push; movement/zoom replace**: `navigateToWorld()`, `navigateToHome()`, `openApp()`, and `goToPage()` push 1 entry (or replace if already on the same location). `syncPositionFromGame()` and `syncZoomFromGame()` update the URL via `history.replaceState` directly—never pushing history entries and never re-entering route resolution.
- **In-game Back === Browser Back**: Every history entry is stamped with `history.state.awIndex` (`0` at boot/post-login, incremented on push, preserved on replace). `CanGoBack` is `awIndex > 0`, and `TopBar` Back calls `Navigation.goBack()` (`window.history.back()`).
- **Pure helpers (`UrlHelpers.js`)**: Exports `getSceneInfo`, `getAllScenes`, `findParentScenes`, `checkIfSceneIsAllowed`, `resolveCanonicalSceneName`, `checkIfLocationLooksLikeAHouse`, and `returnPartsOfArtUrl` with zero side effects.

### Serialized Scene & Stream Transitions (`SceneSwitcher.js`)
`SceneSwitcher` is a singleton driven explicitly by `Navigation.js` through a serialized promise queue (no store subscriptions):
1. **`enterGame({ scene, house })`**: Resumes the paused scene if returning to the same `{ scene, house }`, or starts the target scene (clearing `ShowHomeEditBar` when leaving homes) and switches Nakama stream from `activeStreamKey` → `house || scene`.
2. **`pauseForApp(appName)`**: Sleeps the Phaser loop, pauses physics & scene (if not already paused), and switches Nakama stream from `activeStreamKey` → `appName` (supports both `Game → App` and `App A → App B`).
3. **`pauseForPage()`**: Pauses Phaser and leaves `activeStreamKey` cleanly (`activeStreamKey = null`).

## Coordinate System Conversion (`CoordinatesTranslator.js`)

| System | Origin | Y-Axis | Used In |
| :--- | :--- | :--- | :--- |
| **Artworld** | Center of world (`[-sizeX/2, +sizeX/2]`, `[-sizeY/2, +sizeY/2]`) | Up (+Y is north) | URL `?x=&y=`, `PlayerPos`, `SCENE_INFO` portals, Nakama `move_position` RPC, `Profile.meta.PosX/PosY`. |
| **Phaser 2D** | Top-left (`[0, sizeX]`, `[0, sizeY]`) | Down (+Y is south) | Phaser game objects, physics, tweens, cameras. |

Exact formulas (`src/routes/game/class/CoordinatesTranslator.js`):
- `artworldToPhaser2DX(worldX, x)` = `x + worldX / 2`
- `artworldToPhaser2DY(worldY, y)` = `worldY / 2 - y`
- `phaser2DToArtworldX(worldX, x)` = `x - worldX / 2`
- `phaser2DToArtworldY(worldY, y)` = `-(y - worldY / 2)`
- Vector wrappers: `artworldVectorToPhaser2D(worldSize, vec)` and `phaser2DVectorToArtworld(worldSize, vec)` return new `Phaser.Math.Vector2` instances.

## `ManageSession.js` Singleton Role

`src/routes/game/ManageSession.js` exports a singleton instance (`export default new ManageSession()`) that acts as the shared mutable state bag between Phaser scenes and Svelte:
- **Scene & world refs**: `currentScene`, `worldSize`, `currentZoom`, `userProfile`, `userHomeLocation`, `playerHomeContainer`, `gameEditMode`, `selectedGameObject` (+ start scale/position for reset).
- **Network & multiplayer refs**: `socket`, `socketIsConnected`, `allConnectedUsers`, `createOnlinePlayerArray`, `removedConnectedUsers`, `createSocket()`, `waitForConnection()`, `getStreamUsers()`, `sendMoveMessage()`, `deleteOnlinePlayer()`. (See [04-player-movement-and-multiplayer.md](04-player-movement-and-multiplayer.md) for stream/movement details.)
- **Movement/input flags**: `playerIsAllowedToMove`, `isClicking`, `movingByDragging`, `cursorKeyIsDown`, `target`, `swipeAmount`, `lastMoveCommand`.
- **Cached data**: `likedStore`, `homeElements`, `addressbook`, `resolveErrorObjectArray`.

## Common Patterns & Gotchas

- **Import-time side effects**: Importing `UrlHelpers.js` or `SceneSwitcher.js` immediately registers global store subscriptions (`location`, `querystring`, `PlayerPos`, `PlayerZoom`, `PlayerLocation`). Keep them as singletons; do not re-instantiate `SceneSwitcher`.
- **Nested `SCENE_INFO` lookups**: `UrlHelpers.parseQueryString()` uses recursive `getSceneInfo(SCENE_INFO, currentLocation.scene)` to clamp `?x=&y=` across both top-level and child worlds (with `minY`/`maxY` clamping for `query.y`), `findParentScenes()` checks `result.length > 0`, and `parseURL()` guards empty `parts[1]` and falsy `ManageSession.currentScene`.
- **Exact event spelling**: Always emit/listen to `'homeElemetDeleted'` (missing `n`) unless updating both `App.svelte` and `ServerCall.js` together.
- **Preventing history pollution on programmatic teleports**: When updating `PlayerLocation` and `PlayerPos` together and you want a single `replace` instead of a new browser history entry, set `PlayerUpdate.set({ forceHistoryReplace: false })` before updating the stores.
