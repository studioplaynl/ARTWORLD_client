# 05 — User Homes & Customization

A player's home has two distinct representations: an **exterior portal** placed in their assigned `homeArea` world scene, and an **interior scene** (`DefaultUserHome`) containing paginated art galleries and freely positioned `homeElement` decorations.

---

## 1. Home Architecture Overview

### Exterior (Portal in a `homeArea` World)

- **Nakama storage**: Collection `home`, key = user's home-area world (`Profile.meta.Azc`, e.g. `GreenSquare`, `FireWorld`, `WoestijnWereld`), `value` = `{ url, posX, posY, ... }`.
- **Loading pipeline** (called from every `kind: 'homeArea'` world scene's `create()`):
  1. `ServerCall.getHomesFiltered(this.scene.key, this)` calls `getAllHouses(filter, null)` (`src/helpers/nakamaHelpers.js`) and stores the result on `scene.homes`.
  2. `ServerCall.generateHomes(scene)` iterates `scene.homes`, builds a cache-busted Phaser texture key `` `homeKey_${element.user_id}_${element.update_time}` ``, and calls `ServerCall.getHomeImages(url, element, index, homeImageKey, scene)`.
  3. `getHomeImages()` converts the image via `convertImage(url, '128', '128', 'png')` (or reuses an existing texture) and registers a load-error fallback entry (`loadFunction: 'getHomeImage'`, fallback `./assets/ball_grey.png`).
  4. `ServerCall.createHome(element, index, homeImageKey, scene)` spawns a `GenerateLocation` container (`src/routes/game/class/GenerateLocation.js`) at `CoordinatesTranslator.artworldToPhaser2D(safePosX, safePosY)` (guarding `posX`/`posY` with `Number.isFinite` fallback to `0`) with `size: 140`, `depth: 30`, `locationDestination: 'DefaultUserHome'`, `userHome: element.user_id`, and `numberOfArtworks = element.artworks.drawing + element.artworks.stopmotion`.
  5. If `numberOfArtworks < 1` or `ManageSession.gameEditMode` is true, `numberArt` and `numberBubble` are hidden and `setData('enteringPossible', 'false')` disables entering.
- **Live exterior image updates**:
  - When `element.user_id === ManageSession.userProfile.id`, `ServerCall.createHome()` stores the container in `ManageSession.playerHomeContainer` and subscribes to `myHomeStore` (`src/storage.js`).
  - Changing the house image in `HomeSelector.svelte` → `ImagePicker.svelte` (`dataType="house"`) calls `myHome.create(url)`, which updates the Nakama `home` object and sets `myHomeStore`.
  - The subscription invokes `ServerCall.updateHomeImage(scene, value)` to swap the texture of `ManageSession.playerHomeContainer.getByName('location')` in place.

### Interior (`DefaultUserHome` Scene)

- **Scene template**: `src/routes/game/scenes/DefaultUserHome.js` (`sizeX: 4000, sizeY: 3000` in `SCENE_INFO`).
- **Entry & routing**:
  - Entering a `GenerateLocation` portal (or navigating programmatically) sets `PlayerLocation.set({ scene: 'DefaultUserHome', house: userId })`.
  - `SceneSwitcher.doSwitchScene()` (`src/routes/game/class/SceneSwitcher.js`) starts `scene.scene.start('DefaultUserHome', { user_id: targetHouse })` and switches the Nakama realtime stream to `targetHouse` (the home owner's `user_id`). Switching directly between two different homes (`scene.location !== targetHouse`) is explicitly permitted.
  - Leaving to any non-home scene sets `ShowHomeEditBar.set(false)` in `SceneSwitcher.doSwitchScene()`.
- **Ownership & permissions**:
  - `init(data)` stores `this.location = data.user_id`.
  - `preload()` resets `homeElement_Selected.set('')`, then calls `this.selfHome = await ServerCall.checkIfHomeSelf(this.location)`.
  - `ServerCall.checkIfHomeSelf()` sets `ShowHomeEditBar.set(profile.id === _location)` and returns the boolean; `DefaultUserHome` mirrors it to `homeIsOfSelf.set(this.selfHome)` (consumed by `TopBar.svelte`).
- **Spawn position**: `create()` moves the player to Artworld coordinates `{ x: -1640, y: 800 }`.

---

## 2. Paginated Art Galleries (`GalleryManager.js` + `homeGalleryStore`)

`DefaultUserHome.preload()` loads `HomeElements.getFromServer(this.location)` **first**, then sequentially initializes two `GalleryManager` instances (`src/routes/game/class/GalleryManager.js`):
- `this.drawingGalleryManager` (`type: 'drawing'`, `pageSize: 3`, `CurrentPage: 1`)
- `this.stopmotionGalleryManager` (`type: 'stopmotion'`, `pageSize: 3`, `CurrentPage: 1`)

### Store Binding (`src/storage.js`)

`GalleryManager.initializeGalleries()` dynamically imports `../../../storage` and binds to:
- Owner (`selfHome === true`): `My_${type}_GalleryStore` → `homeGalleryStore(type, true)`, backed by `useFilteredArtworksStore(type).filteredAndVisibleArt` (active, non-trashed, public artworks, synced with the player's own artwork store).
- Visitor (`selfHome === false`): `Other_${type}_GalleryStore` → `homeGalleryStore(type, false)`, backed by a standalone `writable([])` populated via `listObjects(type, userId, limit)` when `limit` is provided (or `listAllObjects` when `limit === undefined`) with preview URL conversion.

Each gallery store exposes derived stores `homeGalleryVisibleArt`, `homeGalleryPaginatedArt`, `homeGalleryTotalPages`, and helpers `setHomeGalleryPageSize`, `setHomeGalleryCurrentPage`, `nextHomeGalleryPage`, `prevHomeGalleryPage`. (`My/Other_bloem_GalleryStore` and `My/Other_dier_GalleryStore` are also exported in `storage.js` but not instantiated in `DefaultUserHome`.)

### Rendering, Positioning & Pagination

1. **Phaser containers**: Constructor creates `this.homeGroup` and attaches it as `scene['homeGroup_' + type]`. `loadAndPlaceGallery()` builds `this.parentContainer` named `ParentContainer_${type}` with a grey frame, bottom toolbar (`appIcon` created directly with `'drawing-icon'` or `'animation-icon'` preloaded via `this.load.svg(..., { scale: 2 })` in `PreloadScene.js` and sized to `toolBarHeight * 0.8` without tint, `currentPage / totalPages` text, `backButton`, `nextButton`), and hides the gallery completely if `serverList.array.length === 0`.
2. **Saved gallery position**: Stored as a `homeElement` whose `value.collection === 'gallery_' + type`.
   - If missing and `selfHome === true`, `GalleryManager` auto-creates `gallery_${type}_1` via `HomeElements.create()` at `{ posX: 100, posY: 100 }` (drawing) or `{ posX: 100, posY: 1200 }` (stopmotion).
   - If missing for a visitor, falls back to `x = artMargin / 2`, `y = ART_DISPLAY_SIZE` (drawing) or `ART_DISPLAY_SIZE * 2.7` (stopmotion).
   - In `selfHome`, a draggable `moveIcon` appears when `HomeEditBarExpanded` is true. Dragging moves `parentContainer` (while setting `ManageSession.playerIsAllowedToMove = false`); `dragend` calls `updateGalleryPosition()`, which writes via `HomeElements.updateStoreSilently()` + `updateObject()`.
3. **Item placement**: Calls `ServerCall.handleServerArray({ type: 'downloadDrawingDefaultUserHome' | 'downloadStopmotionDefaultUserHome', ... })` → `ServerCall.createDrawing_Container()` / `ServerCall.createStopmotion_Container()`, placing framed artworks (plus heart button and stopmotion play/pause button) into `ParentContainer_${type}` and `homeGroup_${type}`.
4. **Pagination**: `createNavigationButton()` wires `backButton` (`-1`) and `nextButton` (`+1`, rotated `Math.PI`). Clicking updates `homeGallery_CurrentPage`, destroys child `Container`s in `parentContainer`, calls `update_Gallery_Store()`, and re-runs `loadAndPlaceGallery()`.

---

## 3. Custom Home Elements (`HomeElements` + `EditHome.svelte` + `ServerCall.js`)

### Data Model & Store Organization (`src/storage.js`, `src/constants.js`)

- **Nakama collection**: `homeElement`.
- **Key format**: `HomeElements.create(key, value)` generates `` `${key}_${Date.now()}` `` (source artwork key + timestamp), allowing multiple placed instances of the same artwork.
- **`value` schema** (created in `PlaceHomeElement.svelte` / `EditHome.svelte`, updated in `ServerCall.handleDragEnd()`):
  ```js
  {
    collection,  // source art collection: 'drawing' | 'stopmotion' | 'gallery_drawing' | 'gallery_stopmotion'
    key,         // source artwork key (used for byKey grouping)
    displayName,
    previewUrl,
    url,         // storage path used as Phaser texture key
    version,
    posX, posY,  // Artworld coordinates (center-origin, Y-up)
    rotation,    // radians
    scale,       // uniform container scale (clamped 0.1–10)
    width, height, // default 512 on create; updated to artSizeSaved * scale on scale drag
    flipX        // boolean (set on flipX toggle / dragend)
  }
  ```
- **`homeElements_Store` shape**: `HomeElements.organize(elements, updateStore = true)` groups elements by `element.value.collection` and `element.value.key`:
  ```js
  {
    drawing:    { byKey: { [sourceArtKey]: [newestElement, ...duplicates] } },
    stopmotion: { byKey: { [sourceArtKey]: [newestElement, ...duplicates] } },
    // gallery_drawing / gallery_stopmotion keys are also inserted dynamically if present
  }
  ```
  Each `byKey` array is sorted descending by `update_time`. `group[0]` is the unique/leader entry; `group.slice(1)` are duplicates. Helpers: `getUnique`, `getDuplicates`, `getUniqueByKey`, `getDuplicatesByKey`, `getGroupByKey`, `getAllFlat`.
- **Limits (`src/constants.js`)**:
  - `MAX_COUNT_HOME_ELEMENTS_DRAWING = 10`, `_DUPLICATES = 10`
  - `MAX_COUNT_HOME_ELEMENTS_STOPMOTION = 10`, `_DUPLICATES = 10`
  - `MAX_COUNT_HOME_ELEMENTS_ANIMAL_CHALLENGE = 2`, `_DUPLICATES = 4`
  - `MAX_COUNT_HOME_ELEMENTS_FLOWER_CHALLENGE = 2`, `_DUPLICATES = 4`

### Svelte UI Hierarchy

Mounted in `src/App.svelte`: `<EditHome on:deleteHomeElementPhaser={handleDeleteHomeElementPhaser} />`.

| State | Rendered UI |
| :--- | :--- |
| `$ShowHomeEditBar && !$HomeEditBarExpanded` | Floating pen button (`#editHomeOpenButton`, bottom-right) toggles `HomeEditBarExpanded`. |
| `$ShowHomeEditBar && $HomeEditBarExpanded` | Two-column panel (`flex-direction: row-reverse`): **Right column** lists placed `homeElements_Store` groups (`unique-element` + indented `duplicate-element` rows via `ArtworkLoader` with `deleteIcon={true}`, `duplicateIcon={true}`, `previewSize={50}`, `animateStopmotion={false}`). **Left column** (toggled by `+` button, `currentView === 'addHomeElement'`) renders `AppGroup` → `AppItem` → `ArtListView` → `PlaceHomeElement`. |

- **Placing**: `PlaceHomeElement.svelte` reads `get(PlayerPos)` and calls `HomeElements.create(row.key, { ...row metadata, posX, posY, rotation: 0, scale: 1, width: 512, height: 512 })`.
- **Two-step delete confirmation**: `ArtworkLoader.svelte` uses the shared `activeDeleteButtonId` store so only one delete button is armed (trash icon) at a time; clicking outside resets it; confirming dispatches `deleteArtworkInContext`.

### Svelte ↔ Phaser Interaction Loop

| Action | Svelte / Store Side | Phaser / `UIScene` / `ServerCall` Side |
| :--- | :--- | :--- |
| **Load / Add** | `HomeElements.getFromServer()` or `HomeElements.create()` calls `HomeElements.organize(..., true)` → notifies subscribers. | `DefaultUserHome.create()` subscribes to `HomeElements`, runs `cleanupHomeElements()` + `ServerCall.downloadAndPlaceHomeElements(store)`. Each `byKey` group downloads its texture once (`drawing_HomeElement` clamped to `IMAGE_BASE_SIZE`; `stopmotion_HomeElement` spritesheet clamped to `STOPMOTION_BASE_SIZE`), then creates containers via `createHomeElement_Drawing_Container` / `createHomeElement_Stopmotion_Container` in `homeElements_Drawing_Group` / `homeElements_Stopmotion_Group`. |
| **Select** | Clicking a row in `EditHome` (or a handle in Phaser) sets `homeElement_Selected.set(element)`. | `UIScene` subscribes to `homeElement_Selected` and emits `game.events.emit('homeElement_Selected', value)`. Each container runs `toggleHomeElement_Selected_Handler`: sets selected container depth to `30` (others `20`) and shows its red `editBorder`. |
| **Toggle Edit Controls** | Pen/close button toggles `HomeEditBarExpanded`. | `UIScene` subscribes to `HomeEditBarExpanded` and emits `game.events.emit('toggleHomeElement_Controls', value)`. Containers toggle `containerBackground` and 4 corner handles: `move` (top-left), `rotate` (top-right), `scale` (bottom-right), `more` (bottom-left; clicking `more` toggles `flipX`). |
| **Move / Scale / Rotate / FlipX** | No reactive rebuild during/after drag. | Corner handles disable player movement (`ManageSession.playerIsAllowedToMove = false`) while dragging: `move` applies zoom-compensated pointer delta; `scale` clamps `0.1`–`10` and updates `width`/`height`; `rotate` applies pointer angle delta; `flipX` toggles `artwork.setFlipX()`. On `dragend` (or flip click), `ServerCall.handleDragEnd()` converts Phaser → Artworld coords, skips if unchanged, calls `HomeElements.updateStoreSilently(key, newValue)` (no reactivity), and saves via `updateObject()`. |
| **Duplicate** | `EditHome.handleDuplicateHomeElement(row)` offsets `posX + 10, posY + 10` and calls `HomeElements.create(value.key, value)`. | Reactive store update rebuilds/adds the duplicated container; `HomeElements.create()` selects it once `updateObject()` resolves. |
| **Delete** | `EditHome.handleDeleteHomeElement(row)` calls `HomeElements.delete(row.key)` (Nakama delete + reactive store update) AND dispatches `deleteHomeElementPhaser` → `App.svelte` emits `game.events.emit('homeElemetDeleted', event.detail)`. | Containers listen for `'homeElemetDeleted'`, disable interactivity on child elements, and `destroy()` the container matching `container.name === event.key`. |

---

## 4. Scene Shutdown & Cleanup Pattern

`DefaultUserHome.create()` registers `this.events.on('shutdown', this.onShutdown, this)`. On scene exit, `onShutdown()` executes:
1. `await this.cleanupHomeElements()` — destroys all children in `homeElements_Drawing_Group`, `homeElements_Stopmotion_Group`, `homeElements_Animal_Group`, and `homeElements_Flower_Group`.
2. `this.drawingGalleryManager.unsubscribe()` and `this.stopmotionGalleryManager.unsubscribe()` — unsubscribes both gallery store listeners.
3. `this.unsubscribe_HomeElements()` — unsubscribes from `HomeElements` and nulls the handle.
4. `this.events.off('shutdown', this.onShutdown, this)` — detaches the shutdown listener.

---

## 5. Gotchas & Patterns for Agents

- **`homeElemetDeleted` event typo**: Spelled without the `n` in `src/App.svelte` (`handleDeleteHomeElementPhaser`) and `src/routes/game/class/ServerCall.js` (both `createHomeElement_Drawing_Container` and `createHomeElement_Stopmotion_Container`). Match this exact string unless renaming all three sites together.
- **Silent vs. reactive `HomeElements` updates**: Use `HomeElements.updateStoreSilently()` when persisting Phaser transforms (`dragend`, `flipX`, gallery drag). Calling `HomeElements.updateStoreReactively()` or `HomeElements.organize(..., true)` triggers `DefaultUserHome`'s subscription, tearing down and recreating every home element container.
- **`Profile.meta.Azc` casing & `.replace('Wereld', '')` mismatch**:
  - Legacy accounts may store lowercase `meta.azc` instead of `meta.Azc`. `myHome.get()` (`src/storage.js`) and `TopBar.svelte` fall back to `meta.azc` and then `'GreenSquare'`, whereas `myHome.create()` and `UIScene.js` read only `profile.meta.Azc`.
  - `TopBar.svelte` strips `'Wereld'` (`userAzc.replace('Wereld', '')`) before calling `getObject('home', storageKey, userInfo.id)`, whereas `myHome.get()`, `myHome.create()`, and `ServerCall.gotoPlayerHome()` pass `Azc` verbatim. Verify the exact Nakama `home` key when debugging `*Wereld` scenes.
- **`selfHome` vs. visitor differences**:
  - Only the owner (`profile.id === this.location`) gets `ShowHomeEditBar = true`, `homeIsOfSelf = true`, gallery `moveIcon`, and auto-creation of missing `gallery_*` `homeElement` records.
  - Owners use `My_*_GalleryStore` (shared reactive store); visitors use `Other_*_GalleryStore` (fresh fetch per visit).
- **Empty houses cannot be entered**: `ServerCall.createHome()` sets `enteringPossible` to `'false'` whenever `element.artworks.drawing + element.artworks.stopmotion < 1`.
- **Unremoved subscriptions / listeners**:
  - `ServerCall.createHomeElement_*_Container()` attaches listeners to the global `scene.game.events` (`toggleHomeElement_Controls`, `homeElement_Selected`, `homeElemetDeleted`) per container without removing them on container destroy or scene shutdown.
  - `GalleryManager.loadAndPlaceGallery()` subscribes to `HomeEditBarExpanded` on every render/page turn without unsubscribing.
  - `ServerCall.createHome()` subscribes to `myHomeStore` without unsubscribing on world scene shutdown; `ServerCall.updateHomeImage()` also initializes `previousHome` as a local variable (so its change-guard is a no-op) and reads `value.url` (preview URL) while checking `value.value.url` (storage path).
- **Unused / partial UI code**:
  - `src/routes/components/HomeElementGroup.svelte` is not imported anywhere; `EditHome.svelte` renders the grouped list inline. (Note: `HomeElementGroup.handleDuplicate` resets transform fields to defaults, whereas `EditHome.handleDuplicateHomeElement` preserves them.)
  - `EditHome.svelte` only enforces `MAX_COUNT_HOME_ELEMENTS_DRAWING` and `MAX_COUNT_HOME_ELEMENTS_STOPMOTION` (unique `byKey` counts); `MAX_COUNT_HOME_ELEMENTS_*_DUPLICATES` are defined in `constants.js` but not enforced, and `showFlowerChallengeApp` / `showAnimalChallengeApp` are hardcoded `false`.
  - `HomeSelector.svelte` assigns `houseUrl` once on script init (not reactive `$:`), so its thumbnail does not update live when `$myHome` changes until remounted.
  - In `GalleryManager.loadAndPlaceGallery()`, `this.group?.clear` references a non-existent property (the group is `this.homeGroup`), and reassigning `this.homeGroup = this.scene.add.group()` does not update `this.scene['homeGroup_' + this.type]`.
