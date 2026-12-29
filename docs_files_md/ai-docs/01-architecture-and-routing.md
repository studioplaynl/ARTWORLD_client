# 01 — Architecture, Bootstrap & Routing

## Bootstrap Lifecycle

1. **`index.html`** renders the `#loader` splash screen (with a reload `#button` shown after `__LOADER_TIMEOUT__`: `1000` ms dev, `25000` ms prod) and loads `/src/main.js`.
2. **`src/main.js`** logs `APP_VERSION` (`src/version_dev.js`) and mounts `src/App.svelte` onto `document.body`.
3. **`src/App.svelte` (`onMount`)**:
   - Hides `#loader` (`.classList.add('hide')`).
   - Calls `restoreSession()` (`src/helpers/nakamaHelpers.js`), then `checkLoginExpired()`. If expired: calls `logout()` and sets `Error`. Otherwise sets `mounted = true`.
   - Reactive gate: `isLoggedIn = $Session !== null && $Profile && $Profile?.username`.
   - When `!isLoggedIn`: resets `PlayerLocation.set({ scene: null })` and `push('/login')`.
   - When `isLoggedIn && typeof game === 'undefined' && mounted`: runs `sessionCheck()` and `startGame()` (awaits `tick()` so `<div id="phaserId">` exists, then `game = new Phaser.Game(gameConfig)`).
4. **`PreloadScene`** (`src/routes/game/scenes/PreloadScene.js`, first entry in `gameConfig.js` `SCENES`):
   - Preloads shared UI icons, SVGs, spritesheet `'avatar1'`, and generates procedural textures (`greyCircle_64`, `purpleCircle_128`, `greySquare_256`, `purpleSquare_256`, `enterButtonHitArea`, `whiteSquare_256`).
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
| `PlayerLocation` (`playerState.js`) | `{ scene, house, parent? }` → `SceneSwitcher` (starts/switches Phaser scene & Nakama stream), `UrlHelpers` (updates URL), `UIScene` (clears loader), `App.svelte` (`<title>`). |
| `PlayerPos` (`playerState.js`) | `{ x, y }` in Artworld coords → `UrlHelpers` (updates `?x=&y=`), `App.svelte` (`<title>`). Written by Phaser player movement and `UrlHelpers.parseQueryString()`. |
| `PlayerZoom` (`playerState.js`) | Number (`0.3`–`3.0`, default `0.8`, helpers `.in()`, `.out()`, `.pinch()`, `.reset()`) → `UIScene` sets `ManageSession.currentScene.gameCam.zoom` and `ManageSession.currentZoom`; `UrlHelpers` updates `?zoom=`. |
| `PlayerUpdate` (`playerState.js`) | `{ forceHistoryReplace }` → `UrlHelpers.updateQueryString()` forces `replace` instead of `push` once, then resets to `true`. |
| `CurrentApp` (`session.js`) | Active app name (`'game'`, `'drawing'`, `'stopmotion'`, etc.) → `AppLoader.svelte` mounts/unmounts art app overlay; `App.svelte` updates `<title>`. Set by `UrlHelpers.parseURL()`. |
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

## URL ↔ Store ↔ SceneSwitcher Loop

### Two Kinds of Hash Routes
1. **Admin/Auth/Social routes** (`App.svelte` `routes` passed to `svelte-spa-router` `<Router>`):
   - `/login/:user?/:password?` (public)
   - `/users`, `/friends`, `/profile/:user?`, `/update/:user?` (`isLoggedIn`)
   - `/upload/:user?/:name?`, `/moderator` (`isModerator`)
   - `/admin`, `/register`, `/printSheet`, `/debug` (`isAdmin`)
   - Rendered as Svelte pages on top of the game; not in `APPS`.
2. **Game & Art App routes** (`constants.js` `APPS`, handled by `UrlHelpers.parseURL()` + `AppLoader.svelte`):
   - Valid `APPS`: `game` (`DEFAULT_APP`), `house`, `avatar`, `drawing`, `stopmotion`, `animalchallenge`, `flowerchallenge`, `mariosound`, `achievement`, `likes`, `liked`, `addressbook`.
   - Empty hash (`/#/`) auto-redirects to `/game?<querystring>`.
   - Opening an art app is done by navigating to its hash route (e.g., `/#/drawing` for new, `/#/drawing?userId=<uuid>&key=<key>` for existing/preview). `AppLoader.svelte` subscribes to `svelte-spa-router`'s `loc` store (`await tick()` then parses `$querystring`).

### Query Parameters & History (`UrlHelpers.js`, `playerState.js`)
- **Game query params**: `location` (scene key), `house` (owner UUID; only kept when `location === 'DefaultUserHome'`), `x`, `y` (rounded Artworld ints), `zoom`, `parent` (optional parent scene).
- **Art app query params**: `userId`, `key` (consumed by `AppLoader.svelte`).
- **Store → URL (`updateQueryString`)**: Subscribed at module load to `PlayerPos`, `PlayerZoom`, `PlayerLocation`. Uses `push` + `PlayerHistory.push()` only when `location` or `house` changed; uses `replace` + `PlayerHistory.replace()` for `x`/`y`/`zoom` updates. Setting `PlayerUpdate.set({ forceHistoryReplace: false })` forces the next URL write to `replace` and resets the flag to `true`.
- **URL → Store (`parseURL`, `parseQueryString`)**: Subscribed at module load to `svelte-spa-router`'s `location` and `querystring` stores. Rehydrates `CurrentApp`, `PlayerLocation`, `PlayerPos`, and `PlayerZoom` on direct load, refresh, or browser back/forward.
- **`PlayerHistory`** (`playerState.js`): Custom array store tracking visited paths (`push`, `replace`, `pop`, `previous`, `getAt`). `AppLoader.closeApp()` pops both `svelte-spa-router` (`pop()`) and `PlayerHistory.pop()` when length > 1, else pushes `/game?location=Artworld`.

### The 3 Scene/App Transitions (`SceneSwitcher.js`)
`SceneSwitcher` is a singleton that subscribes to `PlayerLocation` in its constructor and manages both Phaser scene lifecycles and Nakama stream switching (`switchStream` → `socket.rpc('leave', oldStream)` → destroys `ManageSession.allConnectedUsers` → `ManageSession.getStreamUsers('join', newStream)`):

1. **Scene → Scene** (`doSwitchScene()`):
   - Triggered by `PlayerLocation` change. Guards with `this.isTransitioning`, `this.lastTransition` dedupe, `targetScene === 'logout'`, and same-scene checks (allows `DefaultUserHome` → `DefaultUserHome` if `targetHouse !== scene.location`).
   - Calls `setLoader(true)`, clears `ShowHomeEditBar` when leaving homes, calls `scene.scene.start(targetScene, { user_id: targetHouse })` (which stops the previous scene), then `switchStream(scene, targetScene)`.
   - Stream key is `scene.location` (house UUID) when leaving `DefaultUserHome` and `targetHouse` when entering `DefaultUserHome`; otherwise the scene key.
2. **Scene → App** (`pauseSceneStartApp(scene, app)`):
   - Triggered by `UrlHelpers.parseURL()` when navigating to a valid non-`game` app.
   - Stores `this.pausedSceneKey` & `this.pausedScene`, calls `scene.game.loop.sleep()`, `scene.physics.pause()`, `scene.scene.pause()`, then `switchStream(scene, app)`.
3. **App → Scene** (`startSceneCloseApp(app)`):
   - Triggered by `UrlHelpers.parseURL()` when navigating back to `/game` from another app.
   - Resolves `this.pausedScene || ManageSession.currentScene`, calls `game.loop.wake()`, `scene.resume()` (or `scene.restart()` if not paused), `physics.resume()`, `input.enabled = true`, then `switchStream(app, sceneToResume)`, and clears paused refs.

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
- **Nested `SCENE_INFO` lookup bug in `parseQueryString()`**: `UrlHelpers.js` uses `SCENE_INFO.find(obj => obj.scene === currentLocation.scene)` to clamp `?x=&y=`, which only finds top-level entries (`DefaultUserHome`, `Artworld`). All child worlds in `SCENE_INFO[1].children` fail this lookup and skip setting `PlayerPos` from URL query params—use `getSceneInfo(SCENE_INFO, name)` (already defined in `UrlHelpers.js`) when fixing or looking up any child world.
- **`parseQueryString()` `NaN` clamp typo**: When `query.y` is `NaN`, `UrlHelpers.js` clamps `pos.y` against `minX`/`maxX` instead of `minY`/`maxY`.
- **`PlayerHistory.getAt()` mutates store array**: `get(PlayerHistoryStore).reverse()` reverses the underlying array in place; copy before reversing if calling or modifying it.
- **`SceneSwitcher.startSceneCloseApp()` fallback**: References `ManageSession.game.scene.getScene(...)`, but `ManageSession` does not set `this.game`; resumption depends on `this.pausedScene` or `ManageSession.currentScene` being set.
- **Exact event spelling**: Always emit/listen to `'homeElemetDeleted'` (missing `n`) unless updating both `App.svelte` and `ServerCall.js` together.
- **Preventing history pollution on programmatic teleports**: When updating `PlayerLocation` and `PlayerPos` together and you want a single `replace` instead of a new browser history entry, set `PlayerUpdate.set({ forceHistoryReplace: false })` before updating the stores.
