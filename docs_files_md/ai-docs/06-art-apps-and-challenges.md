# Art Apps & In-Game Challenges

Full-screen Svelte creation overlays (`AppLoader.svelte`, Fabric.js editors, Web Audio sequencer), in-game Phaser challenge scenes (`ChallengeAnimalGarden`, `ChallengeFlowerField`), and artwork sharing/management controls.

---

## 1. AppLoader Lifecycle & Routing

Art apps render inside a full-screen Svelte overlay above the paused Phaser canvas (`#phaserId`). Navigation is driven by hash URLs.

### URL Contract & App Dispatch (`src/routes/components/AppLoader.svelte`)

| URL Pattern | Behavior |
| :--- | :--- |
| `/#/<app>` | Creates a new file (`newFile()`): random Dutch name via `getRandomName()`, key `${getDateAndTimeFormatted()}_${displayName}`, `status: PERMISSION_READ_PUBLIC`, `new: true`. |
| `/#/<app>?userId=UUID&key=KEY` | Loads existing artwork (`loadFile()` -> `getFileInformation()` -> `getObject()` + `getFile()`). |

- `AppLoader.svelte` subscribes to `loc` (`svelte-spa-router`), waits `await tick()`, and parses `$querystring` with `qs.parse()`.
- **Loader eligibility**: `isValidLoaderApp($CurrentApp)` requires `appName !== DEFAULT_APP` (`'game'`) and `isValidApp(appName)` from `src/constants.js`.
- **Owner vs. viewer**:
  - `userIsOwner = $Profile !== null && isValidQuery(parsedQuery) && $Profile.id === parsedQuery.userId`
  - If `(userIsOwner && currentFile.loaded) || currentFile.new`, mounts the editor for `$CurrentApp`:
    - `DrawingApp.svelte`: `drawing`, `house`, `flowerchallenge`
    - `StopMotionApp.svelte`: `stopmotion`, `avatar`, `animalchallenge`
    - `MarioSequencer.svelte`: `mariosound`
  - Otherwise, if `currentFile.loaded`, mounts read-only `src/routes/apps/Preview.svelte` (displays `file.url` + `file.displayName`).

### Overlay Chrome (`src/routes/components/AppContainer.svelte`)

- Opens when `$CurrentApp !== null && $CurrentApp !== DEFAULT_APP && isValidApp($CurrentApp)` (`position: fixed`, `z-index: 12`, `fly` transition).
- Top-left floating controls (`z-index: 13`):
  - **Close / Save** (`dispatch('close')` -> `saveData(true)`): renders a rotated `+` (×) icon when `changes === 0` and a checkmark icon when `changes > 0`.
  - **Clear canvas** (`dispatch('clearCanvasBegin')` -> `drawing.clearCanvas()`): shown only when `changes > 0`.

### Save & Close Flow (`AppLoader.svelte`)

1. **No canvas changes (`changes < 1`)**:
   - Skips image upload. If `andClose && currentFile.loaded`, calls `updateObject(currentFile.type, currentFile.key, { displayname, url: currentFile.awsUrl, version: '0' }, currentFile.status, userID)` to persist title edits, then calls `closeApp()`.
2. **With canvas changes (`changes >= 1`)**:
   - **New-key rule for `avatar` and `house`**: when editing an existing `avatar` or `house` (`currentFile.new === false`), `saveData()` rewrites `currentFile.key = ${getDateAndTimeFormatted()}_${displayName}` and sets `currentFile.new = true` so edits save as a new timestamped object rather than overwriting the prior asset.
   - Calls `await drawing.saveHandler()` to composite the canvas/frames into base64 PNG `data`.
   - Converts `data` with `dataURItoBlob(data)` and calls `uploadImage(key, type, blobData, status, 0, displayName)`.
   - **Post-save hooks** (inside `uploadImage().then(...)`):
     - `house` (`currentFile.new`): `setHome(url)` -> `myHome.create(newHomeUrl)`
     - `avatar` (`currentFile.new`): `setAvatar(url)` -> `AvatarsStore.loadAvatars()`
     - Other types: after `150ms` `setTimeout`, refreshes `useArtworksStore(type).loadArtworks($Profile.id)`.
   - If `andClose`, calls `closeApp()`: refreshes `getAccount(ManageSession.userProfile.id)` if `$CurrentApp === 'avatar'`, resets `currentFile`/`data`/`changes`, and calls `pop()` + `PlayerHistory.pop()` (or falls back to `push('/game?location=Artworld')` on deep links).

### Phaser Pause/Resume Integration (`src/routes/game/helpers/UrlHelpers.js`, `SceneSwitcher.js`)

- `UrlHelpers.parseURL()` (subscribed to `location`) sets `CurrentApp` for any valid app.
- Navigating from `game` to an art app calls `SceneSwitcher.pauseSceneStartApp(ManageSession.currentScene, appName)` -> `game.loop.sleep()`, `physics.pause()`, `scene.pause()`, and switches the Nakama presence stream to `appName`.
- Returning to `/game` calls `SceneSwitcher.startSceneCloseApp(previousAppName, ...)` -> `game.loop.wake()`, `scene.resume()` (or `restart()`), `physics.resume()`, `input.enabled = true`, and rejoins the scene's Nakama stream.

---

## 2. Drawing & Stop-Motion Editors

### `DrawingApp.svelte` (`src/routes/apps/DrawingApp.svelte`)

- **Engine**: Fabric.js via `fabric-with-erasing`.
- **Canvas resolution**: `baseSize` is `IMAGE_BASE_SIZE` (`2048`) for single-frame apps and `STOPMOTION_BASE_SIZE` (`1024`) when `stopMotion === true`.
- **Layered canvas stack**:
  - `drawingCanvas` (`fabric.Canvas`, `isDrawingMode: true`, native cursor hidden)
  - `antiFlickerCanvas` (`fabric.StaticCanvas`, briefly unhidden for `20ms` during `path:created` to mask `drawingCanvas.clear()` + async frame reload)
  - `cursorCanvas` (`fabric.StaticCanvas`, `pointer-events: none`, draws `mouseCursor` circle matching brush width/color)
  - Hidden `<canvas>` elements `loadCanvas` (imports/slices spritesheets) and `saveCanvas` (exports spritesheets)
  - Responsive square sizing (`canvasHeight`) with `setZoom(scaleRatio)` where `scaleRatio = Math.min((width * frames) / baseSize, height / baseSize)`.
- **Tools**:
  - **Brushes** (`applyBrush`): `PencilBrush`, `CircleBrush`, `SprayBrush`, `PatternBrush`.
  - **Eraser** (`switchMode('erase')`): `fabric.EraserBrush(drawingCanvas)`.
  - **Brush width slider**: piecewise linear (`brushSliderMin = 2`, `brushSliderMax = 1000`; first 90% maps to `2..192`, top 10% maps to `200..1000`).
  - **Color picker**: `src/routes/components/ColorPicker.svelte` (400×400 HSV wheel `<canvas>` + power-curve brightness slider, dispatches `colorChange`).
  - **Eyedropper** (`toggleEyedropperState`): disables drawing mode, samples `framesArray[currentFrame - 1]` on a temp canvas (transparent pixels return `#FFFFFF`), and displays a floating accept/reject confirmation bar (`showConfirmIcons`).
  - **Save tab**: edits `displayName` (sanitized via `removeSpecialCharacters`), downloads PNG (`downloadImage`), and for `stopMotion` downloads printable A4 flipbook sheets (`downloadFlipbook` -> `saveFlipbookHandler`, 2480×3508, 4×2 grid, min 3 sheets with frame/sheet numbering overlays).
- **Undo / Redo**:
  - Every `path:created` rasterizes `drawingCanvas` at zoom `1` into `framesArray[currentFrame - 1]`, pushes the PNG data URL to `drawingCanvasUndoArray` (`maxUndo = 10`), clears `drawingCanvasRedoArray`, and increments `changes`.
  - Switching frames (`switchingFrame()`) clears both undo and redo stacks.
- **Export / Binding Contract**:
  - Bound with `AppLoader`: `file`, `data`, `changes`, `displayName`.
  - Bound with `StopMotionApp`: `frames`, `currentFrame`, `stopMotion`, `framesArray`, `enableEditor`, `enableOnionSkinning`.
  - Exported methods: `saveHandler()`, `clearCanvas()`, `putDrawingCanvasIntoFramesArray(_frame)`, `getImageFromFramesArray(_currentFrame)`, `getEmptyFrameData()`, `saveFlipbookHandler(filename)`.
  - **Load / Save spritesheet math**:
    - On load (`file.url`): `frames = Math.floor(img.width / img.height)`; `createframeBuffer(img)` slices each square frame into `framesArray[i]`.
    - On save (`saveHandler()`): draws all `framesArray` entries side-by-side onto `saveCanvas` (`width = baseSize * frames`, `height = baseSize`) and sets `data = saveCanvas.toDataURL('image/png')`.

### `StopMotionApp.svelte` (`src/routes/apps/StopMotionApp.svelte`)

- Wraps `<Drawing stopMotion={true} ...>` and injects frame UI into `slot="stopmotion"`.
- Manages `frames` (`1` to `STOPMOTION_MAX_FRAMES = 12`), `currentFrame`, and `framesArray` (frame 0 initialized with `drawing.getEmptyFrameData()`).
- **Onion skinning**: `enableOnionSkinning` renders `framesArray[currentFrame - 2]` behind the canvas (suppressed during preview playback).
- **Playback**: `togglePlayPreview()` cycles `currentFrame` with `setInterval` at `1000 / STOPMOTION_FPS` (`STOPMOTION_FPS = 5`, i.e., `200ms`/frame) and sets `enableEditor = false` while playing.
- **Save**: delegates `saveHandler()` directly to `drawing.saveHandler()` (horizontal `1024 * frames` × `1024` PNG spritesheet).
- **Note on `Player.svelte`**: `src/routes/apps/Player.svelte` is **not** used for stop-motion playback (see Section 3). In-game stop-motion playback uses Phaser spritesheet animations created in `ServerCall.js` / `animalChallenge.js`.

---

## 3. Music & Experimental Apps

| File | Routed? | Status & Notes |
| :--- | :--- | :--- |
| `src/routes/apps/MarioSequencer.svelte` | **Yes** (`AppLoader` when `$CurrentApp === 'mariosound'`) | Self-contained Web Audio API (`AudioContext`) port of Mario Sequencer loading `MarioSequencer/wav/sound01..20.wav` and sprites. Does **not** bind `data`/`changes`/`saveHandler` to `AppLoader` (no Nakama save). `SCENE_INFO` also includes an `externalLink` portal (`MarioSound`) to the hosted upstream sequencer. |
| `src/routes/apps/Mandala.svelte` | **No** | Experimental 8-fold radial symmetry `<canvas>` prototype. Not imported anywhere; calls `load()` before mount and references undefined `getcanvas` / `dlog`. |
| `src/routes/apps/drawingChallenge.svelte` | **No** | Experimental multiplayer Fabric.js canvas broadcasting SVG `<g>` diffs via `ManageSession.socket.rpc('move_position', ...)` and listening to `socket.onstreamdata`. Not imported anywhere. |
| `src/routes/apps/Player.svelte` | **No** | Legacy media viewer for `audio`/`video`/`picture` routes reading `$location.split('/')[1]` and `params.{name, user}`. Not imported anywhere. |

---

## 4. In-Game Art Challenges

Both challenge scenes are children of `Artworld` in `SCENE_INFO` (`src/constants.js`), include a `plusSign` button to launch the corresponding art app and a `reloadSign` button (`this.scene.restart()`), and populate from **all users** via `ServerCall.downloadAndPlaceArtByType()` (`src/routes/game/class/ServerCall.js`).

### Collection & Filtering Rules

| Scene (`sizeX × sizeY`) | `ServerCall` `type` | Nakama Sources Merged (non-trash) | Cap & Prioritization | Plus Button Route |
| :--- | :--- | :--- | :--- | :--- |
| `ChallengeAnimalGarden` (`4000×1200`) | `'dier'` | `stopmotion` where `displayname.toLowerCase() === 'dier'` + all `animalchallenge` | Max **40**: up to 5 own + up to 20 from fellow home-area users (`filterFellowHomeAreaObjects`) + random others | `/animalchallenge` |
| `ChallengeFlowerField` (`3000×2000`) | `'bloem'` | `drawing` where `displayname.toLowerCase() === 'bloem'` + all `flowerchallenge` | Max **20** unique textures: up to 3 own + up to `Math.floor(20 - own) / 2` fellow home-area + random others | `/flowerchallenge` |

### Placement & Animation Behavior

- **`ChallengeAnimalGarden.js` + `src/routes/game/class/animalChallenge.js`**:
  - `ServerCall.downloadArtwork()` loads each entry as a Phaser spritesheet (`frameWidth`/`frameHeight = artSize`) and instantiates `new AnimalChallenge(scene, element, artSize)`.
  - `AnimalChallenge` registers `moving_${url}` (`frameRate = round(frames * 1.2 + 2)`, `yoyo: true`, `repeat: -1`) and `stop_${url}` (frame 0), spawns a physics sprite at a random interior position, and gives it random velocity.
  - `preUpdate()` bounces the sprite off world bounds with randomized perpendicular deflection, divides velocities `> 700` by 3, and flips `flipX` based on horizontal velocity direction.
  - Timers (`scene.time.addEvent`) alternate moving (`1–20s`) and resting (`1–5s`) via `stopAnimalMovement()` / `resumeAnimalMovement()`.
- **`ChallengeFlowerField.js`**:
  - Starts with `flowerKeyArray = ['flower']`; each downloaded artwork pushes its texture key into `scene.flowerKeyArray`.
  - `load.on('complete')` sets `flowerFliedStartMaking = true`; `update()` invokes `makeFlowerFlied()`, which destroys previous flowers/tweens and builds **6 perspective rows** (`flowerScaleFactor`: `0.1, 0.2, 0.3, 0.5, 0.7, 1.0`), picking random keys from `flowerKeyArray` and attaching a looping sine-eased sway tween (`8..18°`, `1000..1100ms`, `yoyo: true`).
  - Two red debug circles at `(40, 40)` and `(40, 85)` toggle optional sky/floor background graphics.

---

## 5. Artwork Actions, Sharing & Helper Components

### In-Game Phaser Controls (`src/routes/game/class/ArtworkOptions.js`)

Used by `ServerCall.createDrawing_Container()` and `ServerCall.createStopmotion_Container()` in `DefaultUserHome` (adds buttons directly inside each artwork's Phaser container, not a popup menu):
- `placeHeartButton(scene, x, y, keyImgUrl, mediaObject, artContainer)`: initializes texture (`heart` vs `heart_empty`) from `ManageSession.likedStore`; clicking toggles via `Liked.create(key, parsedMediaOject)` (persisting `previewUrl`, fixed from earlier `previewURl` typo) or `Liked.delete(key)`.
- `placePlayPauseButton(...)`: added to stop-motion containers; toggles the `stopmotion` sprite between `playAnim` and `stopAnim` (`alpha` `0.5` when paused).

### Svelte Artwork Management & Sharing Components (`src/routes/components/`)

| Component | Used In | Responsibility |
| :--- | :--- | :--- |
| `SendTo.svelte` | `ArtListView.svelte` | Copies/converts an artwork to compatible app types returned by `returnSameTypeApps(row.collection)` (`src/constants.js`, matching `artType` and `multiFrameDraw`: single-frame `drawing`/`house`/`flowerchallenge` or multi-frame `stopmotion`/`avatar`/`animalchallenge`). Downloads blob, uploads under a new random name/key (`PERMISSION_READ_PUBLIC`), waits `100ms`, and refreshes `useFilteredArtworksStore(target)`. Also embeds `SendArtMail.svelte`. |
| `SendArtMail.svelte` | `SendTo.svelte` | Fetches `ListFriends()` and sends artwork metadata via `sendMailToUser(friendId, { user_id, key, username, previewUrl, url })`. |
| `PostSend.svelte` | `ProfilePage.svelte` | Older `svelte-select` friend-picker variant of `SendArtMail` calling the same `sendMailToUser()`. |
| `VisibilityToggle.svelte` | `ArtListView.svelte`, `ProfilePage.svelte` | Toggles `permission_read` via `store.updatePublicRead(row, row.permission_read)` for active artworks, or restores trashed items via `store.restoreFromTrash(row, OBJECT_STATE_REGULAR)`. |
| `DeleteButton.svelte` | `ArtListView.svelte`, `ProfilePage.svelte`, `Moderate.svelte` | Two-stage delete: active items move to trash (`moveToTrash(row)` on `/moderator`, `store.restoreFromTrash(row, OBJECT_STATE_IN_TRASH)` elsewhere); trashed items open `ModalDialog` for permanent deletion (`removeFromTrash(row)` or `store.delete(row, role)`). |
| `ToggleLikeButton.svelte` | `Liked.svelte` | Reflects live `$Liked` state and toggles/unlikes an artwork (`Liked.create` / `Liked.delete` with inline check/cross confirmation), guarding busy state and `artKey`. |
| `DownloadButton.svelte` | `Moderate.svelte` | Fetches a presigned download URL via `getFile(row.value.url)` (`download_file` RPC), downloads as a Blob with sanitized filename (falling back to opening in a new tab), and disables button while downloading. |
| `ImagePicker.svelte` | `ProfilePage.svelte` | Lists user `avatar` or `house` artworks + `STOCK_AVATARS` / `STOCK_HOUSES`; supports selecting (`setAvatar` / `myHome.create`), creating (`/${dataType}`), editing (`/${dataType}?userId=...&key=...`), and deleting (falling back to stock blue asset if active). |
| `NameEdit.svelte` | `Moderate.svelte` | Inline title editor (`3..24` chars, strips special chars) calling `updateTitle(collection, key, title, user_id)`. |
| `SaveAnimation.svelte` | `Upload.svelte` | Full-screen `"Saving..."` overlay driven by `export let saving`. |
| `NameGenerator.svelte` | *Unused* | Legacy random `kleur + dier` input reading `/assets/woordenlijst.json`; superseded by `nakamaHelpers.getRandomName()`. |

---

## 6. Gotchas & Patterns for Agents

- **Duplicate `APPS` definitions**: `src/constants.js` is the authoritative registry (imported by `AppLoader.svelte`, `UrlHelpers.js`, `SendTo.svelte`; uses `artType` and includes `achievement`, `likes`, `liked`, `addressbook`). `src/routes/apps/apps.js` is an unused duplicate using `appType` — always update `src/constants.js`.
- **Editing `avatar` or `house` creates a new key**: `AppLoader.saveData()` deliberately assigns a fresh `${getDateAndTimeFormatted()}_${displayName}` key and flips `currentFile.new = true` when saving edits to `avatar` or `house`, leaving the previous version in storage and triggering `setAvatar`/`setHome`.
- **Challenge naming duality**: App routes and Nakama collections use `animalchallenge` / `flowerchallenge`, while challenge scenes pass `type: 'dier'` / `'bloem'` to `ServerCall.downloadAndPlaceArtByType()` so legacy `stopmotion`/`drawing` artworks titled `'dier'`/`'bloem'` still appear alongside dedicated challenge submissions.
- **Post-save hooks in `AppLoader.svelte` are not awaited**: Inside `uploadPromise`, `resolve(url)` runs *before* `setHomePromise`, `setAvatarPromise`, and `otherTypePromise` settle, so `closeApp()` executes concurrently with `setHome`, `setAvatar`, and `loadArtworks`.
- **No-change save `user_id` mismatch**: When `changes < 1`, `AppLoader.saveData(true)` passes `currentFile.user_id` to `updateObject()`, but `getFileInformation()` populates `currentFile.userId` (camelCase), making `userID` `undefined`.
- **Undo/Redo store `.length` checks in `DrawingApp.svelte`**: `drawingCanvasUndoArray.length === maxUndo` and `drawingCanvasRedoArray.length === 0` read `.length` on the writable store object rather than `$drawingCanvasUndoArray.length` / `$drawingCanvasRedoArray.length` (the `maxUndo` trim never triggers, and redo relies on the UI button's `disabled` attribute).
- **`artSize` inconsistency in `ServerCall.downloadAndPlaceArtByType()`**: Overrides `artSize` with `ART_DISPLAY_SIZE` (`256`) for `bloem` and for `dier` when `<= 40` animals, but passes the caller's `artSize` (`128`) when `> 40` animals.
- **Unused `saveToFile` wiring**: `AppLoader.svelte` listens for `on:saveToFile`, but `AppContainer.svelte` never dispatches it; downloads happen via the `save` tab inside `DrawingApp.svelte`.
- **Unrouted files in `src/routes/apps/`**: `Mandala.svelte`, `drawingChallenge.svelte`, `Player.svelte`, and `apps.js` are not wired into `AppLoader.svelte` or `App.svelte`.
