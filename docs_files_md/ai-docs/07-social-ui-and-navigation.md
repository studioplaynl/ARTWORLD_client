# 07 — Social UI, HUD, Tutorials & Internationalization

Always-on Svelte HUD overlays, social/profile panels, onboarding tutorials, reusable UI primitives, and the dual i18n setup. All HUD overlays mount in `src/App.svelte` inside `{#if isLoggedIn}` above `#phaserId`, except `AdminMenu` and `Notifications` which render unconditionally.

---

## 1. Always-On HUD Components

### `TopBar.svelte` (`src/routes/components/TopBar.svelte`)
Fixed top-left navigation bar (`margin: 16px`, `max-width: calc(100vw - 156px)`) showing history and world breadcrumbs.

- **Back button (`goBack`)**: Visible when `$PlayerHistory.length > 1`. Calls `PlayerHistory.pop()` then `pop()` from `svelte-spa-router` so URL parsing moves the player back.
- **Home/Logo button (`goHome`)**: Clears `parentScenes`, sets `PlayerLocation.set({ scene: DEFAULT_SCENE })` (`'Artworld'`), then after `200ms` sets `PlayerUpdate.set({ forceHistoryReplace: false })` and `PlayerPos.set({ x: 0, y: 0 })`.
- **Breadcrumb pills**: Subscribes to `PlayerLocation`:
  - **Regular scenes**: Uses `findParentScenes(scene, SCENE_INFO)` (filtering out `'Artworld'`), renders clickable `.pill-button` parents and a non-clickable `.pill-text` current scene using `displayName` and `locationImage` from `SCENE_INFO`. Hidden on `Artworld`.
  - **Parent scene icon-only circle (`.pill-button.icon-only`)**: When `findScenePortalImage(scene)` is present, `.pill-button` renders as a `40×40` circular icon button (`padding: 0`, `.avatar-wrapper` `24×24` with `margin: 0`, `object-fit: contain`) without `.pill-button-text`, preserving the scene display name on `title` and `alt`.
  - **Inside `DefaultUserHome` (`currentLocation.house` set)**: Fetches house owner via `getAccount(currentLocation.house)`, resolves `userInfo.meta.Azc || userInfo.meta.azc || 'GreenSquare'`, sets `parentScenes = [userAzc]`, normalizes storage key (`userAzc.replace('Wereld', '')`), fetches house thumbnail via `getObject('home', storageKey, userInfo.id)` + `convertImage(..., '50', '50')`, and renders house image + owner avatar (`ArtworkLoader`) + `display_name || username`. Clicking the parent scene pill (`goToScene`) places the player outside that house (`posX - 80`, `posY - 100`).
- **Addressbook dropdown**: Code and markup exist in `TopBar.svelte` but are **commented out** (`//! turned off addressbook`).

### `MiniMap.svelte` (`src/routes/components/MiniMap.svelte`)
Fixed top-right (`top: 16px; right: 16px; z-index: 8`) minimap + zoom HUD, visible when `$CurrentApp === 'game'`, on a game route (`/` or `/game`), and on a scene defined in `SCENE_INFO`.

- **Minimap box**: Aspect-ratio sized from `SCENE_INFO` (`116px` max side on `≥ 500px`, `96px` on narrow screens; `min-height: 36px`), displaying 24 pre-generated world thumbnails (`/assets/minimaps/*.jpg` — 14 tiled + 10 composited gradient+sprite worlds), gradient fallback on image error, or dotted paper (`minimapConfig.js`), overlaid with `pointer-events: none` landmark markers (`MinimapMarkers` + static `Artworld` portals), a red camera viewport box (`viewport / $PlayerZoom`), and a pulsating red player dot (`$LivePlayerPos`).
- **Click-to-move**: Clicking/tapping anywhere inside the borderless `.minimap-surface` converts normalized `(u, v)` and calls `Move.moveToNormalizedPoint(u, v)` (supports both `pointerdown` and synthetic `click` with 400ms deduplication).
- **Zoom controls**: Always-visible `-`, `reset`, and `+` buttons (`PlayerZoom.out()`, `.reset()`, `.in()`) stacked directly beneath the minimap box. (In `AdminMenu.svelte`, desktop `<nav>` uses `pointer-events: none` with the closed toggle button offset below the minimap stack on `≥ 600px`, and the drawer uses `z-index: 20`.)

### `ItemsBar.svelte` (`src/routes/components/ItemsBar.svelte`)
Fixed bottom-left (`left: 16px; bottom: 16px; z-index: 10`) player menu.

- **Trigger**: When `!$ShowItemsBar` (and `$location !== '/login'`), renders `#itemsButton` showing `$Profile.url`. Clicking it (or clicking the local player in Phaser) sets `ShowItemsBar.set(true)`. Clicking outside closes it via `use:clickOutside` after a `500ms` guard (`enableclickOutsideListener`) to prevent the opening click from immediately dismissing it.
- **Initial data hydration** (runs on component init): Calls `getAccount()`, `Liked.get()`, `ModeratorLiked.get()`, `Achievements.get()`, and `myHome.get()`. On `ShowItemsBar` open, lazily fetches the player's `home` object (with `meta.Azc || meta.azc || 'GreenSquare'` fallback) for `goHome()`.
- **Left column actions** (`flex-direction: column-reverse`, bottom-to-top):
  - Avatar → `toggleView('profilePage')` (`ProfilePage.svelte`)
  - Home (`$myHome.url`) → `goHome()` (sets `PlayerLocation` to `userHouseObject.key` and `PlayerPos` to `posX - 40, posY - 50`)
  - Awards → `toggleView('awards')` (`Awards.svelte`)
  - Mail → `toggleView('mail')` (`Mail.svelte`)
  - Friends → `toggleView('friends')` (`Friends.svelte`)
  - Apps → `toggleView('appGroup')` (`AppGroup.svelte` with `showAvatarSelector`, `showHomeSelector`, `showAddNew`, `showVisibilityToggle`, `showDeleteButton`, `showSendTo`, `showDeletedArtContainer` all `true`)
  - Liked → `toggleView('liked')` (`Liked.svelte`)
  - Logout → `doLogout()` (clears `ItemsBarCurrentView` and calls `logout()`)
  - Fullscreen → `toggleFullscreen()` (toggles `document.documentElement.requestFullscreen()` / `document.exitFullscreen()` and updates `isFullscreen` store, which `UIScene` subscribes to for canvas resize).
- **Right column**: Driven by `$ItemsBarCurrentView` (`null` collapses the panel).

### `Notifications.svelte` (`src/routes/components/Notifications.svelte`)
Fixed snackbar (`z-index: 150`) driven by three stores from `src/session.js`:

- **`Success`**: Shows green `MdDone` icon for `1500ms`, then resets `$Success = false`.
- **`Error`**: Shows red `MdErrorOutline` icon for `4000ms` (clicking toggles `#errorMessage` text and pins it until clicked again). Also hooks `window.onunhandledrejection` and `window.onerror`; any rejection with `status === 401` or `state === 401` calls `Session.set(null)` (redirecting to `/login`).
- **`Notification`**: Displays icon for `4000ms` based on `notif.code` from `src/constants.js`:

| Constant | Code | Icon in `Notifications.svelte` |
| :--- | :---: | :--- |
| `NOTIFICATION_MESSAGE_RECEIVED_WHILE_OFFLINE_OR_NOT_IN_CHANNEL` | `-1` | `MdEmail` |
| `NOTIFICATION_FRIENDSHIP_REQUEST_RECEIVED` | `-2` | `MdPersonAdd` |
| `NOTIFICATION_MY_FRIENDSHIP_REQUEST_ACCEPTED` | `-3` | `MdPerson` |
| `NOTIFICATION_MY_GROUP_REQUEST_ACCEPTED` | `-4` | `MdGroupAdd` |
| `NOTIFICATION_GROUP_REQUEST_RECEIVED` | `-5` | `MdGroupAdd` |
| `NOTIFICATION_FRIEND_JOINED_GAME` | `-6` | `MdPerson` |
| `NOTIFICATION_SOCKET_CLOSED` | `-7` | *(none)* |
| `NOTIFICATION_ARTWORK_LIKE_RECEIVED` | `1` | `AW-icon-heart-full-red.svg` |
| `NOTIFICATION_ARTWORK_RECEIVED` | `2` | `AW-icon-post.svg` |
| `NOTIFICATION_INVITE_RECEIVED` | `3` | *(none)* |

---

## 2. Social & Profile Views

### `ProfilePage.svelte` (`src/routes/ProfilePage.svelte`)
Rendered inside `ItemsBar` (own profile) or via `/profile/:user?` (wrapped by `src/routes/admin/ProfileWrapper.svelte`).

- **Own vs other user**: Determined by `!!params.user || !!userID`. Sets `CurrentUser = false` when viewing another user; otherwise uses `$Session.user_id`.
- **One-time display name editing**: If `useraccount.display_name` is empty/falsy, `usernameEditable = true` and the player can click the pen icon to edit and save via `setDisplayName(username)`. Input is sanitized reactively via `hasSpecialCharacter` / `removeSpecialCharacters` (`src/validations.js`). Once saved, `usernameEditable` becomes `false` (only an admin clearing `display_name` makes it editable again).
- **Avatar & House pickers**: Own profile renders `<AvatarSelector showHistory={true} />` and `<HomeSelector />`; other users' profiles render static `<img>` tags.
- **Artwork gallery & Trash**: Loads `ArtworksStore.loadArtworks(targetId)` (unlimited for `admin`/`moderator`, `100` for regular users) and `AvatarsStore.loadAvatars(targetId)`. Splits `$ArtworksStore` into active `filteredArt` and trashed `deletedArt` (`OBJECT_STATE_IN_TRASH`, shown when `(CurrentUser || isAdminOrModerator) && deletedArt.length > 0`). Each row renders `ArtworkLoader` + `PostSend` + `VisibilityToggle` (imported as `StatusComp`) + `DeleteButton`. Footer displays `APP_VERSION` (`src/version_dev.js`).

### `Friends.svelte` & `friendaction.svelte` (`src/routes/Friends.svelte`, `src/routes/components/friendaction.svelte`)
Backed by Nakama's native Friends API (`ListFriends` → `client.listFriends`, `addFriend` → `client.addFriends`, `removeFriend` → `client.deleteFriends` in `src/helpers/nakamaHelpers.js`).

- **`FRIENDSTATE_*` codes** (`src/constants.js`):
  - `FRIENDSTATE_FRIENDS = 0` — mutual friends (shown in "All friends"; `friendaction` shows cancel/remove trash button).
  - `FRIENDSTATE_INVITATION_SENT = 1` — outgoing pending invite (collected into `friendRequestsPending`, **not rendered** in `Friends.svelte`; `friendaction` supports cancel).
  - `FRIENDSTATE_INVITATION_RECEIVED = 2` — incoming invite (shown in "Friend requests"; `friendaction` shows accept check + cancel trash buttons).
  - `FRIENDSTATE_BANNED = 3` — banned (ignored in UI).
- **Visiting a friend (`goTo`)**: Fetches `getAccount(friend.user.id)`, reads `friendAccount.metadata.Azc` (see gotcha below), fetches their `home` object, and moves the player to `posX - 80, posY - 100` (or `-80, -100` fallback).

### `Mail.svelte` & `PostSend.svelte` (`src/routes/Mail.svelte`, `src/routes/components/PostSend.svelte`)
- **Sending art mail**: `PostSend.svelte` lists friends via `ListFriends()` in a `svelte-select` dropdown and calls `sendMailToUser(value.id, data)`, which invokes the Nakama RPC `send_artpiece` with `{ userId, user_id, key, username, previewUrl, url }`.
- **Reading mail**: `Mail.svelte` calls `listAllNotifications()` (`client.listNotifications(session, 100)`) and splits results into `posts` (`code === NOTIFICATION_ARTWORK_RECEIVED`) and `likes` (`code === NOTIFICATION_ARTWORK_LIKE_RECEIVED`, converting `content.url` to a preview).
- **Visit sender's home**: Clicking a sender's username calls `goHome(notification.sender_id)` → `PlayerLocation.set({ scene: DEFAULT_HOME, house: id })`.

### `Liked.svelte`, `ToggleLikeButton.svelte` & `ModeratorLiked` (`src/routes/Liked.svelte`, `src/routes/components/ToggleLikeButton.svelte`, `src/storage.js`)
- **`Liked` store** (collection `'liked'`, user's own objects): `Liked.svelte` reacts to `$Liked` changes, converts previews in parallel (`Promise.all` with `loadRequestId` race guard, `convertedUrlCache`, and `DEFAULT_PREVIEW_HEIGHT * STOPMOTION_MAX_FRAMES` width for stop-motions), and renders `ArtworkLoader` + `ToggleLikeButton`. Clicking an artwork parses `userId` via `returnPartsOfArtUrl(row.url)`, fetches that author's `meta.Azc` and `home` object (with null guards on `friendHome?.value`), and teleports the player next to their house.
- **`ToggleLikeButton.svelte`**: Reflects live `$Liked` membership, handles async `Liked.create` / `Liked.delete` with inline check/cross confirmation and busy state.
- **`ModeratorLiked` store** (`src/storage.js`): Reads/writes collection `'liked'` for `MODERATOR_LIKED_ID` (`'5264dc23-a339-40db-bb84-e0849ded4e68'`), exposing `subscribe` (bound to `moderatorLikedStore.subscribe`), `get(forceRefresh)`, `create`, and `delete` (`create`/`delete` also call `syncFeaturedArt()` so the login thumbnail cache stays up to date). Hydrated by `ItemsBar.svelte` and `Moderate.svelte`, and used in Phaser scenes (e.g., featured artworks behind balloons).

### `SelectedOnlinePlayerBar.svelte` (`src/routes/components/SelectedOnlinePlayerBar.svelte`)
Fixed bottom-right (`right: 16px; bottom: 16px`) bar opened when clicking another online player in Phaser (`SelectedOnlinePlayer` store). Fetches the target's `home` object (`meta.Azc || meta.azc || 'GreenSquare'`) and provides buttons to visit their house (`goHome`), send a friend request (`addFriend`), or toggle `LikedPage`.

### `Addressbook` (`src/storage.js`)
Nakama collection `'addressbook'` (`Addressbook.get/create/delete`) intended for saving visited worlds or player homes. Currently **inactive in UI**: `TopBar.svelte`'s dropdown is commented out, and `SelectedOnlinePlayerBar.svelte`'s `toggleHome()` (which revealed `saveHome()`) is also commented out.

### `Awards.svelte` & `AchievementAnimation.svelte` (`src/routes/Awards.svelte`, `src/routes/components/AchievementAnimation.svelte`)
- **`Awards.svelte`**: Calls `Achievements.get()` on mount and lists every `$Achievements` entry (`collection: 'achievements'`) with `AW-icon-award.svg` and `X.key`.
- **`AchievementAnimation.svelte`**: Subscribes to `Achievements`. When `lastLength !== 0 && lastLength < value.length`, runs an `animejs` keyframe animation (`translateY: -150`, `rotateY: 360`, fade out over `1500ms`) on `#award`.

---

## 3. Tutorials & Achievements (`TutLoader.svelte`)

- **Source**: `src/routes/tutorials/TutLoader.svelte`, `src/routes/tutorials/gestures/tap.svelte`, `src/routes/tutorials/gestures/swipe.svelte`.
- **Note on `src/routes/game/class/Achievements.js`**: Entirely commented-out planning stub; all live achievement logic uses the `Achievements` store in `src/storage.js`.
- **Flow**:
  1. On mount, `TutLoader` calls `Achievements.get()`.
  2. When `$CurrentApp === 'game'`:
     - After `1500ms`: if `!Achievements.find('firstLogin')`, calls `Achievements.create('firstLogin', {})`.
     - After `4000ms`: if `!Achievements.find('onboardMove')`, populates `$Tutorial` with a 3-step sequence:
       1. `{ type: 'swipe', direction: 'right', element: 'phaserId', posX, posY, delay: 500 }`
       2. `{ type: 'tap', doubleTap: true, element: 'phaserId', posX, posY, delay: 1000 }`
       3. `{ type: 'achievement', name: 'onboardMove' }`
  3. **Sequencing**: Uses reactive `activeStep = sequence[current]`, keyed `{#key current}` blocks, and `on:complete={advanceStep}` events from `Tap` / `Swipe` (auto-completing trailing `achievement` steps via `Achievements.create(name, {})` and clearing `Tutorial.set([])` at the end), with `onDestroy` cleanup of subscriptions and timers.
  4. Both `tap.svelte` and `swipe.svelte` use `animejs` and switch between `pointinghand.svg` (mobile UA) and `cursor.svg` (desktop).

---

## 4. Reusable UI Primitives

| Component / Action | Path | Purpose & Key Props |
| :--- | :--- | :--- |
| `AppGroup` | `src/routes/components/AppGroup.svelte` | Composes optional `AvatarSelector`, `HomeSelector`, and up to four `AppItem` rows (`drawing`, `stopmotion`, `animalchallenge`, `flowerchallenge`). Forwards `showAddNew`, `showVisibilityToggle`, `showDeleteButton`, `showSendTo`, `showDeletedArtContainer`, `showPlaceHomeElement`, `artClickable`. |
| `AppItem` | `src/routes/components/AppItem.svelte` | Collapsible app row backed by `useFilteredArtworksStore(appName)`. Loads artworks on mount, `+` button pushes `/${appName}` and `PlayerHistory.push(...)`, expands to `<ArtListView dataType={appName} />`. |
| `IconRenderer` | `src/routes/components/IconRenderer.svelte` | Renders raw `{@html icon}` `<img>` for `collection` (`drawing`, `stopmotion`, `audio`, `video`, `animalchallenge`, `flowerchallenge`). |
| `ModalDialog` | `src/routes/components/ModalDialog.svelte` | Native `<dialog>` wrapper controlled by `bind:showModal`. Slots: `header`, `dialogText`, `actionButton`. Closes on backdrop click (`on:click|self`) or back button. |
| `StatusBox` | `src/routes/components/StatusBox.svelte` | Visibility toggle (`permission_read`) / trash restore button used in `Moderate.svelte`. For `admin`/`moderator`, calls `updateObjectAdmin` and `moveToArt(row)`; for regular users, calls `store.updatePublicRead` / `store.restoreFromTrash`. (`ProfilePage.svelte` uses the simpler `VisibilityToggle.svelte` instead.) |
| `AvatarSelector` | `src/routes/components/AvatarSelector.svelte` | Animates `$Profile.url` spritesheet at `STOPMOTION_FPS` (`5` fps, `75px` frames) via `setInterval`. Toggles `<ImagePicker dataType="avatar" />` when `!showHistory` (note inverted prop name: `showHistory={true}` means collapsed!). |
| `UserSelect` | `src/routes/components/UserSelect.svelte` | `svelte-select` dropdown populated by `ListAllUsers()` (`get_all_users` RPC). Binds selected user object to `export let user` (`itemId: 'user_id'`, `label: 'name'`). |
| `clickOutside` | `src/helpers/clickOutside.js` | Svelte `use:clickOutside` action. Attaches a capture-phase `document` click listener (`true`) and dispatches a `click_outside` `CustomEvent` when clicking outside `node`. |

---

## 5. Internationalization (i18n)

ARTWORLD uses **two separate i18n systems** synchronized via `svelte-i18n`'s `locale` store:

| Layer | Library | Initialized in | Locale Files | Supported Codes |
| :--- | :--- | :--- | :--- | :--- |
| Svelte UI | `svelte-i18n` (`$_('key')`) | `src/routes/components/AdminMenu.svelte` | `src/language/{nl,en,ru,ar}/{nl,en,ru,ar}.json` | `'NL'` (fallback), `'EN'`, `'RU'`, `'AR'` (uppercase) |
| Phaser (`UIScene`) | `i18next` (`i18next.t('key')`) | `src/routes/game/scenes/UIScene.js` | `src/language/{nl,en,ru,ar}/ui.json` | `'nl'` (default), `'en'`, `'ru'`, `'ar'` (lowercase) |

- **Switching language**: Only exposed inside `AdminMenu.svelte` (`<select bind:value="{$locale}">`), which is only accessible to `admin`/`moderator` roles.
- **Phaser sync**: `UIScene.create()` subscribes to `locale` from `svelte-i18n`, skips the first emission (`countDisplay === 0`), then calls `i18next.changeLanguage(value)` and `scene.restart()` whenever `value` changes.
- **Adding a new translation key**:
  1. For Svelte components: add the nested key to all four `src/language/<lang>/<lang>.json` files (`nl/nl.json`, `en/en.json`, `ru/ru.json`, `ar/ar.json`) and read with `import { _ } from 'svelte-i18n';` → `{$_('section.key')}`.
  2. For Phaser scenes: add the key to all four `src/language/<lang>/ui.json` files and read with `i18next.t('key')`.

---

## 6. Gotchas & Patterns for Agents

- **`Notifications.svelte` line 188 bug**: `{#if !!notification.code === 1}` evaluates `Boolean === 1` (always `false`), so notification body text (`username` / `key`) never renders when clicking a notification snackbar.
- **`Friends.svelte` `metadata` vs `meta` mismatch**: `goTo()` reads `friendAccount.metadata.Azc`, whereas `getAccount()` attaches parsed metadata at `account.meta` (used by `TopBar`, `Liked`, `ProfilePage`, `SelectedOnlinePlayerBar`).
- **`Mail.svelte` off-by-one loop**: `for (let i = messages.notifications.length - 1; i > 0; i--)` skips index `0` (the oldest notification).
- **`ItemsBar.svelte` prop typo for `AppGroup`**: Passes `showPlaceInHome={false}`, whereas `AppGroup.svelte` expects `showPlaceHomeElement`.
- **`AvatarSelector.svelte` inverted `showHistory` prop**: `showHistory={true}` renders the collapsed pen icon; `showHistory={false}` renders the expanded `ImagePicker` and close icon.
- **i18n locale case mismatch**: `AdminMenu.svelte` registers uppercase `'NL' | 'EN' | 'RU' | 'AR'` in `svelte-i18n`, while `UIScene.js` registers lowercase `'nl' | 'en' | 'ru' | 'ar'` in `i18next` and passes `$locale` directly to `i18next.changeLanguage(value)` without `.toLowerCase()`. Also, `en.json`, `ru.json`, and `ar.json` are missing several keys present in `nl.json` (`update.*`, `game.mainmenu.welcomeTo`, `nav.mariosound`, and `nav.friends` in `ru`/`ar`).
- **`SelectedOnlinePlayerBar.svelte` `LikedPage` shows self's likes**: Clicking the heart button renders `<LikedPage />` with no user prop, displaying the logged-in user's own `Liked` store rather than the selected player's likes.
