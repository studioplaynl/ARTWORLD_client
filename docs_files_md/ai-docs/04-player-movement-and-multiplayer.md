# 04 — Player, Movement & Multiplayer

## Local Player & Avatar Lifecycle

### 1. Placeholder Spawn
World scenes (e.g., `src/routes/game/scenes/Artworld.js`) create a placeholder player and shadow in `create()`, then kick off avatar loading:
- **`PlayerDefault`** (`src/routes/game/class/PlayerDefault.js`, extends `Phaser.Physics.Arcade.Sprite`):
  - Constructor `(scene, x, y)` hardcodes texture `'avatar1'` (preloaded in `PreloadScene.js` from `./assets/spritesheets/cloud_breathing.png` as `68×68` frames) and plays `'stop'`.
  - Adds itself to the scene and Arcade physics (`body.onOverlap = true`, `depth = 101`, commonly overridden to `201` by the scene).
  - Interactive with expanded hit area `(-10, -10, width + 50, height + 50)`.
  - `pointerdown`: sets `ManageSession.playerIsAllowedToMove = true` (allows starting a drag on the avatar).
  - `pointerup`: sets `ShowItemsBar.set(true)` to open the local player's HUD bar (`ItemsBar.svelte`).
- **`PlayerDefaultShadow`** (`src/routes/game/class/PlayerDefaultShadow.js`, extends `Phaser.GameObjects.Sprite`):
  - Tinted black (`0x000000`, `alpha = 0.2`). In scene `update()` (when `!ManageSession.gameEditMode`), it tracks `this.player.{x,y} + this.playerShadowOffset` (typically `-8`).

### 2. Avatar Loading & Animations (`Player.js`)
`Player` (`src/routes/game/class/Player.js`, singleton) replaces the placeholder with the user's server spritesheet:
1. **`Player.loadPlayerAvatar(scene, placePlayerX, placePlayerY, userprofile)`**:
   - Sets `ManageSession.currentScene = scene` and defaults `userprofile` to `ManageSession.userProfile`.
   - If `!userprofile.url`, keeps the default `'avatar1'` placeholder (and subscribes to `Profile` once).
   - Builds cache key `scene.playerAvatarKey = "${userprofile.id}_${userprofile.update_time}"`.
   - Resolves starting position in Artworld coords from `(placePlayerX, placePlayerY)` or `get(PlayerPos)`, clamps out-of-bounds values (`|coord| > worldSize / 2`) to random `[-150, 150)`, converts to Phaser 2D coords, positions `scene.player`, and broadcasts `ManageSession.sendMoveMessage(scene, scene.player.x, scene.player.y)`.
   - If `!scene.textures.exists(scene.playerAvatarKey)`: calls `Player.loadAvatarSpritesheet(scene, key, url, onComplete)` (which loads via `HTMLImageElement` with `crossOrigin = 'anonymous'`, normalizes unresized spritesheets onto an offscreen canvas of `frameCount * targetSize` × `targetSize` using `AVATAR_SPRITESHEET_LOAD_SIZE = 150` to avoid mobile WebGL `MAX_TEXTURE_SIZE` limits, and registers via `scene.textures.addSpriteSheet`), subscribes to `Profile` once (`this.subscribedToProfile !== true`), and attaches the avatar on complete. Otherwise attaches immediately from Phaser's global `TextureManager`.
2. **`Player.attachAvatarToPlayer(scene)`**:
   - Derives frame count from texture base dimensions: `avatarFrames = Math.round(avatarWidth / avatarHeight)`.
   - Creates animations (if absent):
     - `scene.playerMovingKey = "moving_${scene.playerAvatarKey}"`: frames `0 .. avatarFrames - 1`, `frameRate: (avatarFrames + 2) * 2`, `repeat: -1`, `yoyo: true`.
     - `scene.playerStopKey = "stop_${scene.playerAvatarKey}"`: frame `0`.
   - Applies texture to both `scene.player` and `scene.playerShadow`, scales both to `displayWidth = AVATAR_BASE_SIZE` (`64`, `scaleY = scaleX`), sets circular physics body `setCircle(width / 1.1, width / 5, width / 5)`, and sends `ManageSession.sendMoveMessage(scene, scene.player.x, scene.player.y, 'stop')`.
3. **Live avatar refresh (`Player.subscribeToProfile()`)**:
   - Subscribes to `Profile` (`src/session.js`) after the first spritesheet load completes. On any non-null `Profile` update (e.g., saving a new avatar), syncs `ManageSession.userProfile` and re-runs `loadPlayerAvatar(ManageSession.currentScene, undefined, undefined, value)` to hot-swap the texture/animations in place.

---

## Input & Movement System (`InputHelper.js` + `Move.js`)

Scenes enable movement by calling `handlePlayerMovement(scene)` (`src/routes/game/helpers/InputHelper.js`), which also creates an invisible interactive background hit-catcher via `Background.bigRectangleScaled({ ..., name: 'touchBackgroundCheck' })` (sets `ManageSession.playerIsAllowedToMove = true` on `pointerdown`).

| Mode | Trigger | Handler | Network Sync & Behavior |
| :--- | :--- | :--- | :--- |
| **Drag-to-move** | `rexGestures.add.rotate()` (`drag1start` / `drag1` / `drag1end`) | `Move.moveByDragging()` | Inverted pan: subtracts `drag1Vector.{x,y} / get(PlayerZoom)` from `scene.player.{x,y}` each frame, clamped to `[AVATAR_BASE_SIZE/2, worldSize - AVATAR_BASE_SIZE/2]`. **No network send during drag**; on `drag1end`, calls `moveObjectToTarget(..., 0)` to send `'moveTo'` and update `PlayerPos`. Disabled when `ManageSession.gameEditMode === true`. |
| **Double-tap-to-move** | `rexGestures.add.tap({ time: 250, tapInterval: 350 })` (`tapsCount === 2`) | `Move.moveByTapping(scene)` | Requires `ManageSession.playerIsAllowedToMove`. Tweens `scene.player` to `activePointer.worldX/worldY` via `moveObjectToTarget()` with `moveSpeed = distance * 2` (`duration = moveSpeed * 0.5`). Not gated by `gameEditMode`. |
| **Store teleport** | `PlayerPos.subscribe` (in `Move` constructor) | `Move.moveByPositionStores(pos)` | Converts non-null Artworld `pos.{x,y}` to Phaser 2D, snaps `scene.player.{x,y}`, calls `Move.sendMovement(scene)`. Drives URL loads, back/forward, and visiting homes. |
| **Keyboard / Swipe** *(inactive)* | `Move.moveByKeyboard()`, `Move.moveByCursor()`, `Move.moveBySwiping()` | `Move.js` | Legacy methods (`speed = 175`, `ManageSession.updateMovementInterval = 30`). **Not called in any active scene** (only commented out in `TestCoordinates.js`). |

### Tweening, Bounds Clamping & Camera Shake (`Move.js`)
- **`Move.moveObjectToTarget(scene, container, target, distance)`**:
  - Plays `'moving'` on player + shadow.
  - Clamps `target.{x,y}` inside `[AVATAR_BASE_SIZE, worldSize - AVATAR_BASE_SIZE]` if outside `[0, worldSize]`, setting `ManageSession.cameraShake = true`.
  - Adds a Phaser tween (`duration = distance * 0.5`, `onComplete: playerMovementTweenEnd`) and immediately broadcasts `ManageSession.sendMoveMessage(scene, target.x, target.y, 'moveTo')`.
- **`Move.playerMovementTweenEnd()`**:
  - If `ManageSession.cameraShake` is true, shakes `scene.cameras.main` (`200` ms, intensity `0.005`; when `scene.gameCam.zoom < 1`, duration `×3` and intensity `(0.005 / zoom) * 2`) and clears the flag.
  - Writes rounded Artworld coordinates to `PlayerPos.set(...)` (updating URL/history) and plays `'stop'` locally (no `'stop'` RPC is sent; remote clients stop animation when their own tween finishes).
- **Menu auto-close**: `drag1start`, `tap`, `tappingstart`, `tapping` (double-tap), and `pinch` all call `closeRelevantMenus()` → `ShowItemsBar.set(false)`.
- **`gameEditMode` (`InputHelper.handleEditMode`)**: Enables `scene.input.on('drag' / 'dragend')` for repositioning scene objects (logging Artworld coords/scale/rotation) and disables drag-to-move in `handlePlayerMovement`.

---

## Camera, Zoom, Scaling & Minimap

### Camera & Zoom (`UIScene.js`, `InputHelper.js`, `playerState.js`)
- **Follow camera**: World scenes assign `this.gameCam = this.cameras.main`, set `this.gameCam.zoom = ManageSession.currentZoom`, and call `this.gameCam.startFollow(this.player)`.
- **Pinch-to-zoom**: `InputHelper.js` registers `scene.rexGestures.add.pinch()` → calls `PlayerZoom.pinch(dragScale.scaleFactor)`.
- **`PlayerZoom` store** (`src/routes/game/playerState.js`): Clamped to `[ZOOM_MIN, ZOOM_MAX]` (`0.3`–`3.0`), `ZOOM_STEP = 0.1`, `DEFAULT_ZOOM = 0.8`. Methods: `.pinch(factor)`, `.in()`, `.out()`, `.reset()`.
- **Sync to Phaser**: `UIScene.create()` subscribes to `PlayerZoom`, sets `ManageSession.currentZoom = zoom` and `ManageSession.currentScene.gameCam.zoom = zoom`. `UIScene`'s own `this.camUI` stays fixed at `zoom = 1`.

### Device Scaling & Fullscreen (`deviceDetection.js`, `gameConfig.js`, `UIScene.js`)
- `getDeviceType()` (`src/helpers/deviceDetection.js`) classifies user agent into `'tablet'`, `'mobile'`, or `'desktop'`.
- `gameConfig.js` selects `Phaser.Scale.FIT` for mobile/tablet and `Phaser.Scale.RESIZE` for desktop (`autoCenter: Phaser.Scale.CENTER_BOTH`, `fullscreenTarget: 'phaserId'`).
- `UIScene.create()` calls `this.scale.setGameSize(cssWidth, cssHeight)` using `getScreenDimensions()` and subscribes to `isFullscreen` (`src/storage.js`), re-applying `setGameSize` after a timeout (`300` ms entering fullscreen, `700` ms exiting) so mobile/tablet canvases resize cleanly.

### Minimap (`MiniMap.svelte`, `minimapConfig.js`, `UIScene.js`, `Move.js`)
- **Svelte HUD implementation**: Rendered in `src/routes/components/MiniMap.svelte` (fixed top-right at `MINIMAP_MARGIN = 16`, `MINIMAP_SIZE = 116` max side on desktop / `96` on narrow screens, aspect-ratio scaled from `SCENE_INFO`).
- **World visuals (`src/routes/game/minimapConfig.js` + `minimapManifest.json`)**:
  - 24 illustrated worlds use `256×256` progressive JPEG thumbnails in `/assets/minimaps/<Scene>.jpg` auto-discovered and built incrementally by `scripts/generateMinimapThumbnails.py` (hooked into `npm run dev` and `npm run build*`, generating `src/routes/game/minimapManifest.json`): 14 tiled worlds (column-major stitched) and 10 gradient+sprite worlds (vertical gradient + composited sprites, `UnderwaterWorld` sky band, `RobotWorld` splines, and return portals). Only missing or stale thumbnails are rebuilt unless `--force` is passed.
  - Resolves scene keys case-insensitively with redirect stub aliases (`WolkenWereld` → `CloudWorld`, `FlamingoWereld` → `FlamengoWereld`). Falls back to matching CSS `linear-gradient` (if an image fails to load) or a purple-dot CSS grid for the 8 dotted worlds (`DefaultUserHome`, shape worlds, challenges).
- **Live player dot, viewport rect & landmark markers**: `UIScene.update()` (guarded by `scene.sys?.isActive()`) throttles updates (`> 15` world px delta or scene/house change) to the display-only `LivePlayerPos` store (`src/routes/game/playerState.js`, also synced from `PlayerPos`) and scans scene landmarks every `≥ 800ms` into `MinimapMarkers` (portals, user houses, and `DefaultUserHome` artworks; merged with static `Artworld` portal markers from `getStaticMinimapMarkers`). `MiniMap.svelte` renders a pulsating red dot, a red camera viewport box (`viewport / $PlayerZoom`, clipped via `overflow: hidden`), and `pointer-events: none` marker dots inside a borderless `.minimap-surface`.
- **Click-to-move**: Clicking/tapping anywhere inside `.minimap-surface` calls `Move.moveToNormalizedPoint(u, v)` (handling both `pointerdown` and synthetic `click` with a 400ms dedup window). Resets drag flags, kills active player tweens, snaps when `distance < 5`, clamps inside `[AVATAR_BASE_SIZE, worldSize - AVATAR_BASE_SIZE]` (without camera shake), caps tween distance at `3000` (`duration = Math.max(120, distance * 0.5)`), broadcasts `'moveTo'`, and commits `PlayerPos` on arrival.
- **Route & HUD stability**: `UrlHelpers.parseQueryString()` and `updateQueryString()` ignore non-game routes (so opening/closing `#/drawing` preserves `PlayerZoom` and never pollutes app URLs). `SceneSwitcher` no longer sets an un-cleared `scene.isTransitioning = true` flag. `AdminMenu.svelte` desktop `<nav>` sets `pointer-events: none` so it never intercepts clicks on the minimap or zoom buttons.
- **Zoom controls**: `-`, `reset`, and `+` zoom buttons sit directly below the minimap in `MiniMap.svelte` on all devices. Old Phaser secondary camera minimap methods (`minimapCamera`) and `miniMapDimensions`/`miniMapPosition` stores were removed.

---

## Realtime Multiplayer & Nakama Streams (`ManageSession.js` + `Player.js`)

### Socket Lifecycle (`ManageSession.js`)
1. `GameOnboarding.launchGame()` calls `await ManageSession.createSocket()` then `await ManageSession.waitForConnection(10000)` (polls `socketIsConnected` every `100` ms).
2. `createSocket()` creates a Nakama socket (`client.createSocket(this.useSSL, this.verboseLogging)`), caches `this.userProfile = get(Profile)`, and connects with `get(Session)` (`createStatus = true`). On connect, sets `this.socketIsConnected = true` and calls `this.getStreamUsers('join')`.
3. `socket.onnotification`: forwards server notifications to `Notification.set(notif)` (`src/session.js`).
4. `socket.ondisconnect`: immediately calls `logout()` (`src/helpers/nakamaHelpers.js`) — no reconnect logic.

### Stream RPCs & Callbacks

| RPC / Callback | Where | Behavior |
| :--- | :--- | :--- |
| `socket.rpc('join', streamId)` | `ManageSession.getStreamUsers('join', location)` | Joins stream (defaults to `get(playerStreamID)`, i.e. `PlayerLocation.house \|\| PlayerLocation.scene`) and reconciles `allConnectedUsers`. |
| `socket.rpc('leave', oldStreamId)` | `SceneSwitcher.switchStream()` | Leaves old scene/house stream; on `payload === 'Success'`, destroys all sprites in `ManageSession.allConnectedUsers`, clears the array, and calls `getStreamUsers('join', targetStreamId)`. |
| `socket.rpc('get_users', streamId)` | `ManageSession.getStreamUsers('get_users')` | Fetches all users in stream except self. Queues unknown users into `createOnlinePlayerArray`; calls `deleteOnlinePlayer()` for users no longer present. |
| `socket.rpc('move_position', json)` | `ManageSession.sendMoveMessage(scene, posX, posY, action)` | Converts Phaser 2D `(posX, posY)` to Artworld coords, stores in `ManageSession.lastMoveCommand`, broadcasts `{ action, posX, posY, location }`. |
| `socket.onstreampresence` | `ManageSession.createSocket()` | On any `leaves` entry or any `joins` entry with `join.user_id !== this.userProfile.id`, calls `this.getStreamUsers('get_users')`. |
| `socket.onstreamdata` | `ManageSession.createSocket()` | Matches `data.user_id` in `allConnectedUsers` (requires `onlinePlayer.scene`): **`moveTo`** plays `movingKey`, tweens sprite to converted `(posX, posY)` (`duration = target.length() / 8`), plays `stopKey` on complete; **`stop`** sets `.posX/.posY` and plays `stopKey` (does not stop tween or snap `.x/.y`); **`physicsStop`** stops `this[updateOnlinePlayer]` tween, snaps `.x/.y` and `.posX/.posY`, plays `stopKey`. |

### Online Player Spawn & Teardown Pipeline
```
getStreamUsers()
  └─ pushes new user stubs → ManageSession.createOnlinePlayerArray
       └─ scene update() calls Player.parseNewOnlinePlayerArray(this)
            ├─ removes stub from createOnlinePlayerArray
            ├─ getAccount(user_id) → full profile (url, meta, username, display_name, update_time)
            └─ Player.createOnlinePlayer(scene, account)
                 ├─ dedupes against ManageSession.allConnectedUsers
                 ├─ spawns placeholder Sprite ('avatar1', depth 200) at converted meta.PosX/PosY
                 ├─ attaches interactive hit area + pointerup → SelectedOnlinePlayer.set(sprite)
                 ├─ Object.assign(sprite, account); sprite.user_id = account.id
                 ├─ pushes sprite to ManageSession.allConnectedUsers
                 └─ loads spritesheet `${user_id}_${update_time}` (150×150) → attachAvatarToOnlinePlayer()
                      (creates moving_<key>/stop_<key> anims, scales displayWidth = 62)
```
- **Removal**: `ManageSession.deleteOnlinePlayer(onlinePlayer)` destroys matching sprites and filters them out of `ManageSession.allConnectedUsers`.

---

## Interacting with Online Players (`SelectedOnlinePlayerBar.svelte`)

Clicking a remote player sprite sets `SelectedOnlinePlayer.set(onlinePlayer)` and `ShowItemsBar.set(false)` (`Player.js`).

`src/routes/components/SelectedOnlinePlayerBar.svelte` renders a floating bar (`#onlineUser`, bottom-right) when `$SelectedOnlinePlayer` is non-null:
- **On selection**: resolves home world from `meta.Azc || meta.azc || 'GreenSquare'` (legacy lowercase fallback), fetches the player's `'home'` object via `getObject('home', profileAzc, id)` + `convertImage(..., '50', '50')`, and enables `clickOutside` dismissal after a `500` ms delay so the opening click does not immediately close the bar.
- **Actions**:
  - **Visit home (`goHome()`)**: teleports local player near the house nameplate via `PlayerPos.set({ x: posX - 80, y: posY - 100 })` and `PlayerLocation.set({ scene: userHouseObject.key })`.
  - **Add friend**: calls `addFriend($SelectedOnlinePlayer.id)`.
  - **View likes (`toggleLiked()`)**: toggles `<LikedPage />` (`current === 'liked'`).
  - **Save home (`saveHome()`)**: calls `Addressbook.create($SelectedOnlinePlayer.user_id, $SelectedOnlinePlayer)` — note that this button is inside `{#if current === 'home'}` whose `toggleHome()` trigger is commented out, making it currently unreachable from the UI (the house button calls `goHome()` directly).

---

## Gotchas & Patterns for Agents

- **`this[updateOnlinePlayer]` tween keying bug (`ManageSession.js`)**: `updateOnlinePlayer` is a Phaser `Sprite` object, not a string key. Indexing `this[updateOnlinePlayer]` coerces it to `"[object Object]"`, so every remote player overwrites the same single tween slot on `ManageSession`, and `physicsStop` can stop another player's tween. Key by `updateOnlinePlayer.user_id` (e.g., a `Map`) if fixing.
- **Origin-relative tween duration in `onstreamdata` (`ManageSession.js`)**: `moveTo` computes `duration = new Phaser.Math.Vector2(moveToX, moveToY).length() / 8` — distance from Phaser `(0, 0)`, not from the remote player's current position to the target. Use `Phaser.Math.Distance.Between(onlinePlayer.x, onlinePlayer.y, moveToX, moveToY)` if fixing.
- **Scenes must call `Player.parseNewOnlinePlayerArray(this)` in `update()`**: `ManageSession.getStreamUsers()` only queues stubs; any scene that omits this call in `update()` will never render remote players. Note that scenes also skip calling it when `ManageSession.gameEditMode` is true.
- **Pass Phaser 2D coords to `ManageSession.sendMoveMessage()`**: `sendMoveMessage(scene, posX, posY, action)` converts `(posX, posY)` from Phaser 2D to Artworld coordinates internally before calling `move_position`. Passing Artworld coordinates double-converts them.
- **`touchBackgroundCheck` texture persists across scenes (`Background.js`)**: `Background.bigRectangleScaled` returns early if `scene.textures.exists('touchBackgroundCheck')` is already true, so subsequent scenes skip creating the invisible hit-catcher image. Drag-to-move still works because `rexGestures` `drag1start` (and `PlayerDefault` `pointerdown`) sets `playerIsAllowedToMove = true` directly.
- **Keyboard/swipe movement & `updateMovementInterval` are unused**: `Move.moveByKeyboard`, `Move.moveByCursor`, `Move.moveBySwiping`, and `ManageSession.updateMovementTimer/Interval` are dead code (and `moveByKeyboard` omits `this.sendMovement(scene)` on `cursors.right.isDown`).
- **`loadPlayerAvatar` parameter check & size mismatch (`Player.js`)**: `loadPlayerAvatar` checks `typeof placePlayerY !== 'undefined'` for *both* `placePlayerX` and `placePlayerY` — passing only `placePlayerX` ignores it. Also, local avatars scale to `AVATAR_BASE_SIZE` (`64`), while remote avatars hardcode `displayWidth = 62` in `attachAvatarToOnlinePlayer()`.
- **Drag-end broadcasts via dummy `Vector2` (`Move.js`)**: `moveByDragging('stop')` passes a temporary `Phaser.Math.Vector2` (not `scene.player`) to `moveObjectToTarget(..., 0)` solely to send `'moveTo'` and fire `playerMovementTweenEnd()` (which commits `PlayerPos`).
- **Socket disconnect forces logout**: `ManageSession.socket.ondisconnect` calls `logout()` directly; there is no automatic socket reconnection.
