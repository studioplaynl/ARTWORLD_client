# Worlds, Scenes, Portals & In-Game Edit Mode

Phaser scenes are registered in two places: `SCENE_INFO` in `src/constants.js` (navigation metadata, world dimensions, and hub portals) and the `SCENES` array in `src/routes/game/gameConfig.js` (Phaser runtime registration).

---

## 1. Scene Registry & Taxonomy

All 41 scene classes in `src/routes/game/scenes/` are registered in `gameConfig.js`, but only navigable game worlds appear in `SCENE_INFO`.

| Category | Scenes | `SCENE_INFO` Size / `kind` | Notes |
| :--- | :--- | :--- | :--- |
| **System** (3) | `PreloadScene`, `GameOnboarding`, `UIScene` | Not in `SCENE_INFO` | Bootloader, onboarding flow, persistent HUD/minimap/edit-mode overlay. |
| **Hub** (1) | `Artworld` | `6144×6144`, `landingScene` | Main hub (`SCENE_INFO[1]`). Spawns portals from `SCENE_INFO[1].children`. |
| **User Home** (1) | `DefaultUserHome` | `4000×3000`, *(none)* | Personal customizable house (`SCENE_INFO[0]`). |
| **Challenges** (2) | `ChallengeAnimalGarden`, `ChallengeFlowerField` | `4000×1200`, `3000×2000` | Children of `Artworld` without `kind`. |
| **Home-Area Worlds** (28) | See grouping below | `5500×5500`, `homeArea` | Children of `Artworld`. Populate user houses via `ServerCall.getHomesFiltered`. |
| **External Links** (4) | `MarioSound`, `SongMaker`, `Kandinsky`, `MelodyMaker` | `externalLink` (no scene file) | In `SCENE_INFO[1].children` using `scene_external` + `externalUrl` instead of `scene`. |
| **Redirect Stubs** (2) | `WolkenWereld` → `CloudWorld`, `FlamingoWereld` → `FlamengoWereld` | Not in `SCENE_INFO` | One-line `this.scene.start(...)` redirects for legacy/alternate spellings. Note the active scene is spelled **`FlamengoWereld`**. |
| **Legacy / Demo** (3) | `Location1`, `Location3`, `Location4` | Not in `SCENE_INFO` | Early prototypes: `Location1` (demo art, `GraffitiWall`, `BouncingBird`), `Location3` (Tiled map `tuxemon-town.json`), `Location4` (static platforms + cross grid). |
| **Test** (1) | `TestCoordinates` | Not in `SCENE_INFO` | `600×600` interactive debugger displaying Phaser vs. Artworld pointer coordinates. |

### Active Home-Area Worlds by Rendering Style

1. **Classic Shape Worlds (5)**: `BlueSail`, `GreenSquare`, `RedStar`, `TurquoiseTriangle`, `YellowDiamond`.
   - Empty `preload()`, procedural dot grid (`Background.diamondAlternatedDots`), and a procedural `Background.circle` portal back to `Artworld`.
2. **Gradient + Placed Sprite Worlds (10)**:
   - *Manual `this.add.image` placement (6)*: `FireWorld`, `RobotWorld`, `SlimeWorld`, `MarsWorld`, `UnderwaterWorld`, `SeaWorld`.
     - `FireWorld` is the only world that reads `artworldPortal` and `background_assets` from `SCENE_INFO`.
     - `RobotWorld` additionally draws 6 editable `Phaser.Curves.Spline` paths (`createCurveWithHandles` / `updateCurveGraphics`).
   - *`PlaceElement.image()` placement (4)*: `CloudWorld`, `MoonWorld`, `PizzaWorld`, `WoestijnWereld`.
   - All 10 use `Background.gradientStretchedToFitWorld` (see texture-collision gotcha in §5).
3. **3×3 Tiled-Background Illustrated Worlds (13 — current standard)**: `UndergroundWorld`, `IjsWereld`, `IjscoWereld`, `BijenWereld`, `BergenWereld`, `PrismaWereld`, `JungleWereld`, `FlamengoWereld`, `RivierWereld`, `MoerasWereld`, `SalamanderWereld`, `VliegendeEilandenWereld`, `DennenbosWereld`.
   - Preload 9 JPEGs (`image_part_0.jpeg`..`image_part_8.jpeg`, `1833×1833` px each) and place them in a `3×3` grid in `makeWorldElements()`. (`UndergroundWorld` and `PrismaWereld` also place 1 extra sprite via `PlaceElement.image`.)

---

## 2. Artworld Hub Scene Pattern (`src/routes/game/scenes/Artworld.js`)

- **Dynamic portal preloading (`preload`)**: Iterates `SCENE_INFO[1].children`, loading each `child.locationImage` under key `${child.scene || child.scene_external}_image` (`this.load.svg` for `.svg`, `this.load.image` for `.png`/`.jpg`/`.jpeg`).
- **7×7 tiled background**: Preloads 49 tiles (`./assets/world_artworld/image_part_0..48.jpeg` as `artworld_background_0..48`) and places them in `loadBackgroundImageArray()` (`partSize = 877`, origin `0`, column-major `j` then `i`).
- **Dynamic portal spawning (`generateLocations`)**: Converts each `child.position` via `CoordinatesTranslator.artworldVectorToPhaser2D` and creates `this[${locationName}Location] = new GenerateLocation(...)` with `draggable: ManageSession.gameEditMode`, `locationDestination: child.scene || null`, `externalUrl: child.externalUrl || null`, and `size: child.size || 200`.
- **Liked drawings balloon (`loadAndPlaceLiked` + `likedBalloonAnimation`)**:
  - Calls `ServerCall.downloadAndPlaceArtByType({ type: 'downloadLikedDrawing', userId: '', serverObjectsHandler: ManageSession.likedStore, artSize: ART_DISPLAY_SIZE, artMargin })`.
  - Places `this.balloonContainer` (depth `602`) at Artworld `(worldSize.x / 1.5, 1200)` and tweens `x: '-=8000'` over `90000` ms (`repeat: -1`, `repeatDelay: 300`), calling `ServerCall.replaceLikedsInBalloonContainer()` on each repeat. In `gameEditMode`, the tween is omitted and `likedBalloon` is made draggable.
- **Player & shadow**: Spawns `PlayerDefault` (depth `201`) and `PlayerDefaultShadow` (depth `200`) at translated `get(PlayerPos)`, attaches `cameras.main` at `ManageSession.currentZoom`, and calls `Player.loadPlayerAvatar(this)`.

---

## 3. Standard Home-Area World Scene Pattern

Every home-area world follows this lifecycle (using `BergenWereld.js` / `DennenbosWereld.js` as the modern template):

1. **`preload()`**: Load the return-to-Artworld portal image and the 9 background tiles (`image_part_0..8.jpeg`) under a unique `this.backgroundImageKey` prefix (e.g. `'bergen_background_'`).
2. **`create()`**:
   - Toggle `this.physics.world.drawDebug` based on `ManageSession.gameEditMode`.
   - Look up `getSceneInfo(SCENE_INFO, this.scene.key)` → set `this.worldSize` and `ManageSession.worldSize`.
   - `handleEditMode(this)` — registers `drag` / `dragend` handlers for edit mode.
   - *(Shape/gradient worlds only)* Render procedural background (`Background.diamondAlternatedDots` or `Background.gradientStretchedToFitWorld`).
   - `handlePlayerMovement(this)` — adds invisible `touchBackgroundCheck` and `rexGestures` drag/tap/pinch listeners.
   - Spawn `PlayerDefault` (depth `201`) and `PlayerDefaultShadow` (depth `200`); configure `this.gameCam.zoom = ManageSession.currentZoom` and `this.gameCam.startFollow(this.player)`.
   - `await ServerCall.getHomesFiltered(this.scene.key, this)` — queries Nakama for user homes whose `Azc` matches `this.scene.key` and instantiates their `GenerateLocation` portals.
   - `this.makeWorldElements()` (places the `3×3` background tiles at `partSize = 1833` or decorative sprites) and `this.generateLocations()` (places the return portal to `'Artworld'`).
   - `this.loadAndPlaceLiked()` and `this.likedBalloonAnimation()`.
   - `Player.loadPlayerAvatar(this)`.
3. **`update()`**: Guarded by `if (!ManageSession.gameEditMode)`: calls `Player.parseNewOnlinePlayerArray(this)` and keeps `this.playerShadow` offset by `this.playerShadowOffset` (`-8` on X and Y).

### Depth Conventions

| Depth | Objects |
| :--- | :--- |
| `0` (default) | Background tiles, stretched gradients, standard scenery sprites, `GenerateLocation` containers. |
| `30–32` | Inside `GenerateLocation`: portal image & debug rects (`30`), nameplate (`31`), label text (`32`). |
| `40` | Spline edit handles (`RobotWorld`, `CurveWithHandles`). |
| `200` | `PlayerDefaultShadow`. |
| `201` | `PlayerDefault` (local player), `GenerateLocation.enterButtonHitArea`. |
| `202` | Foreground scenery that renders over the player (e.g. `RobotWorld` trees). |
| `498–499` | Artwork count badge on user homes (`numberBubble` `498`, `numberArt` `499`). |
| `500–501` | Portal enter prompt (`enterButton` & `enterShadow` `500`, invisible clickable `enterArea` `501`). |
| `602` | `balloonContainer` (floating liked-drawings balloon). |

---

## 4. Portals & Locations (`src/routes/game/class/GenerateLocation.js`)

`GenerateLocation` extends `Phaser.GameObjects.Container` and is used for hub portals, return portals, external links, and user houses.

- **Key config options**: `scene`, `x`, `y` (Phaser 2D coords), `type` (`'image' | 'isoTriangle' | 'isoBox'`), `locationImage`, `enterButtonImage`, `locationText`, `fontColor`, `size` (default `200`), `draggable`, `locationDestination`, `userHome` (defaults to `locationDestination`), `parentScene`, `internalUrl`, `externalUrl`, `appUrl`, `referenceName`, `numberOfArtworks`, `color1..3` (for isometric shapes).
- **Visuals & hit areas**:
  - `'image'` crops a 1 px border (`cropMargin = 1`) and scales proportionally to `displayWidth = width`.
  - `'isoBox'` expands `location.input.hitArea` to cover its taller isometric bounds.
  - Adds a grey nameplate (`greySquare_256`), centered `locationText`, and optional red-on-grey `numberOfArtworks` badge.
- **Enter confirmation flow**:
  - Triggered either by clicking `this.location` or by Arcade physics overlap with `this.scene.player` (`confirmEnterLocation`). Requires `this.getData('enteringPossible') === 'true'`.
  - Calls `initConfirm()`: applies an orange `rexOutlinePipeline` outline (`0xff8a50`, thickness `5`), reveals the bouncing `enterButton`, `enterShadow`, and clickable `enterArea` (placed on the scene at depth `500–501`, outside the container so they render above the player), and auto-hides after `4000` ms.
- **Destination handling (`enterArea` `pointerdown`)**:
  - `internalUrl`: Pauses scene and opens `${baseUrl}#/${internalUrl}` in `_parent`.
  - `externalUrl`: Pauses scene and opens `externalUrl` in `_parent`.
  - `appUrl`: Normalizes leading `/` and calls `svelte-spa-router` `push(appUrl)` (triggers a `window.location.reload()` after `300` ms if `/mariosound`).
  - `locationDestination` / `userHome`: Updates `PlayerLocation` store (`{ scene: DEFAULT_HOME, house: userHome }` for user houses, or `{ scene: locationDestination, house: userHome, parent: parentScene }` for worlds).
  - **Gotcha**: `GenerateLocation.js` calls `PlayerLocation.set(...)` in two separate `if (typeof this.locationDestination !== 'undefined')` blocks on the same `enterArea` click, firing the store twice.
- **Draggable edit mode**: When `draggable: true`, `enteringPossible` is set to `'false'`, `setLocationAsInteractive()` is skipped, `debugRect` and `debugRectXMargin` become visible, and `scene.input.setDraggable(this, true)` enables dragging via `InputHelper.handleEditMode`.

---

## 5. Backgrounds & Auxiliary World Classes

### `src/routes/game/class/Background.js` (singleton)

| Method | Behavior & Gotchas |
| :--- | :--- |
| `diamondAlternatedDots(scene)` | Checkerboard tilemap (`60×60` tiles, purple dot `0x7300ed` on white). Used by classic shape worlds, `DefaultUserHome`, and challenges. |
| `standardWithDots(scene)` | Uniform `80×80` dot tilemap. Used by `Location1`. |
| `repeatingDots(config)` | Places individual `'dot'` images in an offset grid. Used by `TestCoordinates`. |
| `gradientStretchedToFitWorld(config)` | Draws a vertical gradient into a `tileWidth×tileWidth` renderTexture and stretches it to `scene.worldSize`. **Gotcha**: Every gradient world passes the same `tileMapName: 'WorldBackgroundTileMap'`. Because Phaser's `TextureManager` is global across scenes and the method returns early if `scene.textures.exists(tileMapName)`, visiting one gradient world caches its gradient for all subsequent gradient worlds in that session. Use a unique `tileMapName` per world when adding or fixing one. |
| `gradientTileMap(config)` | Unused; comment warns it crashes Android devices when texture > `1024` px. |
| `circle(config)` / `rectangle(config)` / `triangle(config)` / `star(config)` | RenderTexture shape generators; `imageOnly: true` registers the texture key without adding a sprite. |
| `bigRectangleScaled(config)` | Creates an invisible interactive full-world hitbox (`touchBackgroundCheck`) that sets `ManageSession.playerIsAllowedToMove = true` on `pointerdown`. Called by `InputHelper.handlePlayerMovement`. |
| `createArtFrame(postFix)` | Generates cached black-border white-fill frame texture `artFrame_${postFix}` for artworks. |

### Auxiliary & Experimental Classes (`src/routes/game/class/`)

| Class | Status | Purpose |
| :--- | :--- | :--- |
| `PlaceElement.js` | **Active** | Places a single image at Artworld `(x, y)` with `scale`, `rotation`, `alpha`, `tint`, `flipX`, `depth`, and optional `draggable` in `gameEditMode`. Used in 6 worlds (`CloudWorld`, `MoonWorld`, `PizzaWorld`, `WoestijnWereld`, `UndergroundWorld`, `PrismaWereld`). |
| `GraffitiWall.js` | **Legacy / Demo** | Interactive `renderTexture` drawing wall (`SPACE` clears). Only used in `Location1`. |
| `BouncingBird.js` | **Legacy / Demo** | Animated isometric-box bird container. Only used in `Location1`. |
| `Exhibition.js` | **Unused / Experimental** | 3D perspective `Phaser.GameObjects.Mesh` outdoor billboard frames (`AbriBig`, `AbriSmall1`, `AbriSmall2`). Commented out in `Artworld.js`. |
| `CurveWithHandles.js` | **Unused / WIP** | Incomplete spline-path class (references `this.worldSize` / `this.add` on itself instead of `this.scene`). `RobotWorld` inlines its own `createCurveWithHandles` instead. |
| `R_UI.js` | **Unused** | Experimental `rexUI` `gridSizer`/`sizer` artwork table builder. |
| `ButtonClassExample.js` | **Unused** | Minimal Phaser `Container` button prototype. |

---

## 6. In-Game Edit Mode (`DebugFuntions.js` + `InputHelper.js` + `UIScene.js`)

Note the filename/class spelling: **`DebugFuntions.js`** (missing `c`). It is bound once globally in `UIScene.create()` via `DebugFuntions.keyboard(this)`.

### Activation & Lifecycle

- **Key combo**: `Shift`, `Alt`, `E`, `F` (keyCodes `[16, 18, 69, 70]`, `resetOnMatch: true`).
- Toggles `ManageSession.gameEditMode` and emits `'gameEditMode'` (`'on'` / `'off'`) on `UIScene`.
- `UIScene` draws/destroys a red `"edit mode"` badge at top-center and calls `ManageSession.currentScene.scene.restart()`. Restarting causes the active scene to re-run `create()` with physics debug boxes enabled and `GenerateLocation` / scenery elements set draggable.
- In edit mode, drag-to-move and `update()` online-player syncing are disabled; double-tap movement still works, and arrow keys pan the player/camera.

### Dragging & Console Output (`InputHelper.handleEditMode`)

- Dragging any draggable object updates its position (and updates `handle_*` spline control-point vectors in `RobotWorld`).
- On `dragend`, `ManageSession.selectedGameObject` is updated and the console prints copy-ready Artworld coordinates:
  ```text
  editMode info
  scene: <locationDestination> position: { x: <worldX>, y: <worldY> } scale: <scale> rotation: <rotation> width*scale: <w> height*scale: <h> name: <name>
  ```

### Edit Mode Keybindings (`DebugFuntions.js`)

| Key | Action | Notes / Gotchas |
| :--- | :--- | :--- |
| `Shift` + `=` / `Shift` + `-` | Scale `selectedGameObject` by `+0.01` / `-0.01` (min `0.01`). | Logs scale & scaled dimensions on keyup. |
| `=` / `-` *(no Shift)* | Intended to reset scale / position to initial values. | **Bug**: `DebugFuntions.js` reads `selectedGameObject_startScale` and `selectedGameObject_startPosition` (snake_case), while `ManageSession.js` and `InputHelper.js` use camelCase (`selectedGameObjectStartScale`, `selectedGameObjectStartPosition`), so these read `undefined`. |
| `R` / `T` | Rotate `selectedGameObject` by `+0.05` / `-0.05` rad. | `T` keyup also logs `userProfile` and `createOnlinePlayers`. |
| Arrow keys | Move `currentScene.player` & `playerShadow` by `±50` px. | Pans the camera in edit mode. |
| `U` | **Save selected user house position to Nakama (Admin)**. | Requires `selectedGameObject.locationDestination === 'DefaultUserHome'`. Converts `(x, y)` to Artworld coords, updates `selectedHomeObject.value.posX`/`posY`, and calls `updateObjectAdmin(...)`. |
| `A` | Log all active Phaser scenes. | Iterates `SCENE_INFO` + system scenes. |
| `D` | Log `textures.list`, texture events, and `currentScene.children`. | |
| `G` | Log `onlinePlayers`, `allConnectedUsers`, `onlinePlayersGroup`, and `player`. | |
| `I` | Log mouse world & Artworld coordinates. | **Bug**: Calls `phaser2DToArtworldX` for both X and Y (Y sign is inverted). |
| `H` | Toggle fullscreen. | |
| `Y` / `W` / `1` / `2` / `3` | Debug helpers (`getAccount`, `listObjects('addressbook')`, `listObjects('drawing')`, play moving anim, log stopmotion error cache). | |
| `S` | **Avoid**: Writes a hardcoded test `addressbook` object to Nakama. | |

---

## 7. Recipe: Adding or Modifying a World

Follow these steps in order to add a new `5500×5500` home-area world (matching the current 3×3 tiled standard):

1. **Prepare assets** in `public/assets/world_<slug>/`:
   - Slice the `5500×5500` (72 DPI) background into 9 `1833×1833` JPEGs named `image_part_0.jpeg` through `image_part_8.jpeg` (column-major order: `x = 1833 * j`, `y = 1833 * i`).
   - Add compressed PNGs for the hub portal (shown in `Artworld`) and the return portal (shown inside the new world).
2. **Create the scene file** `src/routes/game/scenes/<WorldName>.js`:
   - Copy `src/routes/game/scenes/BergenWereld.js` (or `DennenbosWereld.js`).
   - Update the class name, `super('<WorldName>')`, `folderPath`, unique `this.backgroundImageKey`, return portal texture key/path, and `generateLocations()` portal texture/size.
3. **Register in `src/constants.js`**:
   - Add an entry to `SCENE_INFO[1].children` (`Artworld.children`):
     ```js
     {
       scene: '<WorldName>',
       sizeX: 5500,
       sizeY: 5500,
       kind: 'homeArea',
       displayName: '<Display Name>',
       locationImage: './assets/world_<slug>/<hub_portal>.png',
       position: { x: 0, y: 0 },
       size: 231,
     }
     ```
4. **Register in `src/routes/game/gameConfig.js`**:
   - Import `<WorldName>` and append it to the `SCENES` array.
5. **Position portals and user houses in Edit Mode**:
   - Press `Shift+Alt+E+F` in `Artworld`, drag the new portal into place, and copy the logged `position: { x, y }` into `SCENE_INFO` in `src/constants.js`.
   - Enter `<WorldName>`, drag the return portal into place, and update the `Phaser.Math.Vector2(x, y)` in `<WorldName>.generateLocations()`.
   - As an admin, drag any user houses in `<WorldName>` to their target spots and press `U` after each drag to persist `posX`/`posY` to Nakama.
6. **Minimap thumbnail (automatic)**:
   - `npm run dev` and `npm run build*` automatically run `npm run generate:minimaps` (`scripts/generateMinimapThumbnails.py`), which auto-discovers tiled and gradient+sprite worlds from `SCENE_INFO`, builds only missing/stale thumbnails into `public/assets/minimaps/<WorldName>.jpg`, and updates `src/routes/game/minimapManifest.json`. Pass `--force` (`npm run generate:minimaps -- --force`) to rebuild all thumbnails.
7. **Provision accounts / QR sheets (production ops, if applicable)**:
   - Confirm you are targeting the intended Nakama server (`src/nakama_production.svelte` / register page banner) before creating accounts with `meta.Azc = '<WorldName>'` and printing QR sheets.

**Done when**: The portal renders in `Artworld` with no missing-texture warning, clicking it enters `<WorldName>` with all 9 tiles seamless, the return portal navigates back to `Artworld`, and user houses assigned to `<WorldName>` load via `ServerCall.getHomesFiltered`.
