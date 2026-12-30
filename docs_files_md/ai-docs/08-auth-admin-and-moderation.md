# 08 — Auth, Admin & Moderation

## Authentication & Session Lifecycle

### Stores & Persistence (`src/session.js`)
- `Session` and `Profile` are Svelte `writable` stores hydrated from `localStorage` (`'Session'`, `'Profile'`) at module load.
- `Session` reconstructs a `NakamaSession(token, refresh_token, created)` from `@heroiclabs/nakama-js` when present in `localStorage`.
- Subscribing side effect: setting `Session` to a falsy value removes `localStorage['Session']` and immediately calls `push('/login')`. Setting `Profile` to falsy removes `localStorage['Profile']`.

### Email/Password Login (`src/routes/auth/Login.svelte`, `src/helpers/nakamaHelpers.js`)
- Route: `/#/login/:user?/:password?`.
- On mount, `Login.svelte` prefills `email` and `password` from `params.user` / `params.password`, falling back to hardcoded dev credentials (`'user1@vrolijkheid.nl'` / `'somesupersecretpassword'`). If `$Session?.token && checkLoginExpired() !== true`, it redirects immediately to `/game?${$querystring}`.
- Submitting calls `login(email, password)`:
  1. Shows `#loader` (`setLoader(true)`).
  2. Calls `client.authenticateEmail(email, password, false)` (`create = false`).
  3. On success: sets `Session`, awaits `getAccount()` (populates `Profile` with parsed `meta` and converted avatar `url`), pushes `/game?${get(querystring)}`, hides `#loader`.
  4. On failure: sets `Error` (`'invalid username'` for 401/404, else `'Unknown error, status ...'`), pushes `/login?${get(querystring)}`, rejects. `Login.svelte`'s `.catch()` resets inputs back to `params` or the dev fallback credentials.
- **Login screen utilities**:
  - Password visibility toggle (`showPassword` store).
  - Fullscreen button (`toggleFullscreen()` via `document.documentElement.requestFullscreen()` / `document.exitFullscreen()`).
  - Device-type badge (`getDeviceType()` from `src/helpers/deviceDetection.js` showing mobile/tablet vs laptop icon).
  - `clearCache()` (deletes all `window.caches` keys and reloads) is defined in `Login.svelte` but not wired to any UI button.
- **Featured-Art Grid (`src/routes/auth/FeaturedArtBackground.svelte`)**:
  - `Login.svelte` wraps `.register-form` inside `<FeaturedArtBackground>` in a frosted white card (`z-index: 2`, `rgba(255, 255, 255, 0.96)`, `backdrop-filter: blur(8px)`, `2px solid #7300eb`, `border-radius: 20px`), with `.qrModal` above it and `<main>`'s dotted CSS background as a zero-latency fallback.
  - `FeaturedArtBackground.svelte` mounts at `position: fixed; inset: 0; z-index: 0;` and renders a `5×3` landscape (`3×5` portrait) grid of `14` (`TOTAL_ART_CARDS`) art tiles surrounding the center `.login-cell`. On small screens (`<= 640px` portrait or `<= 960×540` / `<= 640px` landscape), it switches to 4 quarter-area tiles (`--art-size` ≈ half `--login-size`) arranged `2` above + `2` below in portrait and `2` left + `2` right in landscape, hiding tiles `5–14` via CSS.
  - On mount, it paints immediately from `localStorage` (`artworld_featured_art_v1`, stale-while-revalidate) and fetches `GET /api/featured-art` (Nginx-proxied to Nakama's `get_featured_art` Go RPC) with `AbortController`, retrying briefly on a cold server start and silently falling back to `<main>`'s dotted background on error (never triggering `Notifications.svelte`).
  - Nakama pre-downloads `user1`'s liked artworks (`drawing`, `stopmotion`, `flowerchallenge`, `animalchallenge`, normalizing `bloem`/`dier` aliases and URL prefixes) as `256px` WebP thumbnails (`3072×256` for 12-frame stopmotion/animalchallenge strips, with Go stdlib `256px` PNG fallback in local dev) into a shared volume (`FEATURED_ART_CACHE_DIR`, default `/nakama/data/featured-art`) served directly by Nginx at `/featured-art/` (and Vite dev middleware locally). Sync runs on Nakama startup, on `AfterWriteStorageObjects`/`AfterDeleteStorageObjects` hooks for `user1` likes, via `sync_featured_art` RPC from `ModeratorLiked`, and non-blockingly in the background on `/api/featured-art` hits.
  - `get_featured_art` returns a type-balanced sample (default `20` items: `14` slots + `6` spares); `FeaturedArtBackground.svelte` renders `alt=""` + `aria-hidden="true"` (no `user_id`, usernames, or S3 keys in the DOM or URLs), prioritizes static tiles (`fetchpriority="high"`), fades each tile in on `load`, swaps in spare/healthy fallback items on `error` so no holes remain, and animates horizontal spritesheets (`naturalWidth > naturalHeight * 1.3`) at `STOPMOTION_FPS`.

### QR Code Login (`src/routes/auth/QRScanner.svelte`)
- Toggled from `Login.svelte` via `qrscanState`; binds `email` and `password`.
- Requests rear camera via `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })`, draws frames to `<canvas id="canvas">` in a `requestAnimationFrame` loop, and decodes via `jsqr` (`inversionAttempts: 'dontInvert'`).
- When a QR code is detected whose `code.data` contains `'/#/login/'` (and `!redirect`):
  - Splits `code.data` on `'/'`, extracts `email = urlChunks[length - 2]` and `password = urlChunks[length - 1]`.
  - Calls `login(email, password)` and sets `redirect = true`.
- `onDestroy` sets `doRequest = false` and stops all `MediaStream` tracks.

### Session Restore, Expiry & Logout (`src/App.svelte`, `src/helpers/nakamaHelpers.js`)
- **`restoreSession()`**: called in `App.svelte` `onMount`. If `$Session` exists, calls `client.sessionRefresh(session)` and updates `Session`; on failure, calls `logout()`.
- **`checkLoginExpired()`**: intended to check `session.expires_at` against `Date.now()` (see Gotchas—currently broken).
- **`sessionCheck()`**: called in `App.svelte` right before `startGame()`; invokes Nakama RPC `'SessionCheck'`.
- **`logout()`**: calls `client.sessionLogout(get(Session))`, then in `finally` clears `Profile` (`null`), `Session` (`null`), `localStorage.clear()`, and calls `window.location.reload()`.

---

## Roles & Route Guards

### Role Values (`$Profile.meta.Role`)
- `'admin'` — full access to user management, registration, QR printing, debug page, moderation, and upload.
- `'moderator'` — access to moderation and artwork upload (`isModerator` includes both `'moderator'` and `'admin'`).
- `'kunstenaar'` — artist role selectable in `Register.svelte` / `Update.svelte`; no special client route guards.
- `'speler'` — default regular player role.

Reactive flags in `src/App.svelte`:
- `isLoggedIn = Boolean($Session !== null && $Profile?.username)`
- `isAdmin = isLoggedIn && $Profile?.meta?.Role === 'admin'`
- `isModerator = isLoggedIn && ($Profile?.meta?.Role === 'moderator' || $Profile?.meta?.Role === 'admin')`

### `svelte-spa-router` Route Table (`src/App.svelte`)

| Route | Component | Guard (`wrap` condition) |
| :--- | :--- | :--- |
| `/login/:user?/:password?` | `routes/auth/Login.svelte` | None (unwrapped, public) |
| `/friends` | `routes/Friends.svelte` | `isLoggedIn` |
| `/profile/:user?` | `routes/admin/ProfileWrapper.svelte` | `isLoggedIn` |
| `/upload/:user?/:name?` | `routes/admin/Upload.svelte` | `isModerator` |
| `/moderator` | `routes/admin/Moderate.svelte` | `isModerator` |
| `/admin` | `routes/admin/Admin.svelte` | `isAdmin` |
| `/register` | `routes/auth/Register.svelte` | `isAdmin` |
| `/printSheet` | `routes/auth/PrintQrCodesSheet.svelte` | `isAdmin` |
| `/debug` | `routes/admin/DebugPage.svelte` | `isAdmin` |
| `/update/:user?` | `routes/auth/Update.svelte` | `isAdmin` |
| `/users` | `routes/users.svelte` | `isAdmin` |

### `AdminMenu.svelte` (`src/routes/components/AdminMenu.svelte`)
- Mounted unconditionally in `App.svelte` outside `{#if isLoggedIn}`.
- **Initializes `svelte-i18n` for the entire app**: imports `nl.json`, `en.json`, `ru.json`, `ar.json`, registers `'NL'`, `'EN'`, `'RU'`, `'AR'` via `addMessages()`, and calls `init({ fallbackLocale: 'NL' })`.
- **Visibility**: uses reactive `$: role = $Profile?.meta?.Role ?? null`, rendering the toggle button when `role === 'admin' || role === 'moderator'`. Closes automatically on `Escape`, clicks outside `<nav>`, link clicks, and `$location` changes.
- **Contents when open**:
  - Language selector (`<select bind:value={$locale}>`) iterating `$locales`.
  - Navigation links: `/#/` (game); for `admin`: `/#/admin`, `/#/moderator`, `/#/debug`, `/#/upload`; for `moderator`: `/#/moderator`, `/#/upload` (`$_('nav.upload')`).
  - Account footer: `/#/profile` (`$Session.username`) + `logout` button when logged in, or `/#/login` button when `$Session == null`.

---

## User Registration, Account Updates & QR Sheet Printing

### Single & Batch Registration (`src/routes/auth/Register.svelte`)
- **Server guard banner**: compares `client.host` (`src/nakama.svelte`) against `ARTWORLD_IP` (`193.187.129.8`) and `BETAWORLD_IP` (`128.140.42.65`) in `src/constants.js` and renders `'ARTWORLD'`, `'BETA-WORLD'`, or `'server xxx'` in red.
- **Fields**: `username`, `email` (auto-updates to `${username}@vrolijkheid.nl` when not in batch mode), `password`, `role` (`speler` | `kunstenaar` | `moderator` | `admin`), `azc` (home world, populated from `SCENE_INFO` entries where `kind === 'homeArea'` and `displayName` is set, sorted alphabetically), plus random `STOCK_AVATARS` and `STOCK_HOUSES`.
- **Password generator (`genKidsPassword`)**: generates an 8-character string (`for (let i = 0; i <= 7; i++)`) from an alphabet that omits ambiguous characters (`0`, `O`, `o`, `l`, `q`, `S`, `k`) and weights digits higher.
- **QR canvas (`updateQrCanvas`)**: encodes `https://artworld.vrolijkheid.nl/#/login/${email}/${password}` via `qrcode` (`QRCode.toDataURL`) onto `<canvas id="qrCanvas" width="340" height="174">` alongside email, password, and `azc` display name.
- **Submit & Batch flow**:
  - Calls `createAccountAdmin(data)` (RPC `'create_account_admin'`) with `{ email, password, username, userId: $Session.user_id, azc, role, avatar: '/avatar/stock/...', home: '/home/stock/...' }`.
  - After a `1000` ms `setTimeout`, auto-downloads `${email}_${azc}.png`, appends `${username}\t${password}\t${azc}\n` to `batchUserPasteBoard`, copies to clipboard, increments `registerNextUser`, and recurses into `batchUserGenerator` for `user${fromUser}`..`user${toUser}`.
- Does not import `src/validations.js`; relies on HTML `required` attributes.

### Printable QR Code Sheets (`src/routes/auth/PrintQrCodesSheet.svelte`)
- Client-side canvas composer (`<canvas id="fullSheetCanvas" width="1190" height="1684">`) for printing up to 24 QR login cards per A4-proportioned sheet.
- Accepts multiple `image/png, image/jpeg` files, sorts alphabetically by filename, slices the first 24, and draws them in a 3-column × 8-row grid (`offsetX`: `50`, `420`, `800`; `startY`: `80`; `offsetY`: `192`).
- Derives download filename `${firstUserNumber}-${lastUserNumber}_${azc}_SHEET.png` by splitting the first/last filenames on `.`, `_`, and `@` (assumes `Register.svelte`'s `${email}_${azc}.png` naming format).

### Account Updates (`src/routes/auth/Update.svelte`, `src/validations.js`)
- Route: `/#/update/:user?`. Fetches target user via `getFullAccount(params.user)` (or current user when `params.user` is omitted; RPC `'get_full_account'`).
- **Validation (`src/validations.js`)**:
  - `isValidEmail(val)` — email regex.
  - `isValidPassword(val)` — 8–24 chars (`/^[^]{8,24}$/g`).
  - `hasSpecialCharacter(val)` — true if any char outside `a-zA-Z0-9`; `removeSpecialCharacters(str)` strips them (also used by `NameEdit.svelte`).
  - `isEmpty(val)`, `isEqual(val1, val2)`, `isValidPhone(val)` (accepts anything `/.*/g`), `isValidUrl(val)`.
- **Account edit**: updates `username`, `email`, and (when `$Profile.meta.Role === 'admin'`) `Displayname`, `meta.Role`, and `meta.Azc` (all scenes in `SCENE_INFO`, not limited to `homeArea`) via `setFullAccount(id, username, Displayname, email, meta)` (RPC `'set_full_account'`).
- **Password reset**: calls `resetPasswordAdmin(id, email, password)` (RPC `'reset_password_admin'`).
- **Storage object inspector**: allows creating/updating objects (`updateObjectAdmin`) and listing/deleting objects (`listObjects` / `deleteObjectAdmin`) for collections `home`, `location`, `world`, or custom `other`.

### User Listing (`src/routes/users.svelte`, `src/stores/users.js`)
- `users.svelte` calls `ListAllUsers()` (RPC `'get_all_users'`), drops index 0 via `list.shift()`, defaults missing `meta.Azc` to `'Unknown'`, splits into `Onlineusers` (`user.online`) and offline `users`, and links each row's edit button to `/update/${user.user_id}`.
- `src/stores/users.js` exports `AllUsers` (`writable([])`, currently unused across `src/`) and `isValidUser(userId)` (returns `Boolean(await getAccount(userId))`, catching errors as `false`).

---

## Admin, Moderation, Upload & Debug Tools

### Admin Dashboard (`src/routes/admin/Admin.svelte`)
- Fetches all users via `ListAllUsers()`, filters out `SYSTEM_USER_ID` (`00000000-0000-0000-0000-000000000000`), defaults missing `meta.Azc` to `'Unknown'` (including `'Unknown'` in the location filter), guards null `user.name`/`meta`, and logs legacy malformed profiles (`meta.azc || meta.role`).
- Provides client-side filtering by `searchTerm` (case-insensitive username substring), `selectedRole` (`admin`, `speler`, `kunstenaar`, `moderator`), and `selectedLocation` (all `SCENE_INFO` scenes + `'Unknown'`).
- Top action links: `/#/register` ("Add new user") and `/#/printSheet` ("Print QR Code Sheet"). Each row links to `/#/update/${user.user_id}`.

### Moderation (`src/routes/admin/Moderate.svelte`)
- Browses all users' artworks across 6 collections: `'drawing'` (default), `'stopmotion'`, `'animalchallenge'`, `'flowerchallenge'`, `'avatar'`, `'house'`.
- **Pagination & Sorting**: calls `listAllObjects(SelectedApp, undefined, limit, requestCursor, sortBy, sortDir)` (RPC `'list_all_storage_object'`, `limit = 50`), supporting sorting by `update_time`, `create_time`, `username`, and `display_name` (natural comparison via `compareNatural()`, plus batch display-name hydration via `getUsersDisplayNames()`). Tracks per-page request cursors in `cursorHistory[]` and resets cursor/history on tab or sort switch; uses a monotonic `activeRequestId` + `Promise.all` + keyed `{#each}` to prevent race conditions.
- **Previews & Lightbox**: animates multi-frame preview thumbnails (`stopmotion`, `animalchallenge`, `avatar`) at `STOPMOTION_FPS` without persisting `previewUrl` back into Nakama DB objects. Clicking a preview opens a full-size lightbox (`convertImage(512, ...)` with `getFile()` fallback) supporting stop-motion play/pause and frame stepping (`Escape`, `ArrowLeft`, `ArrowRight`).
- **Two lists & Bulk Actions**: splits fetched items into active `art` and `trash` (`item.value?.status === 'trash'`, shown under "Prullenmand" for moderators/admins), with multi-select checkboxes (`selectedArtIds`, `selectedTrashIds`) and a confirmation `ModalDialog` for bulk trash, restore, or permanent delete.
- **Row actions** (shared components in `src/routes/components/`):
  - `NameEdit.svelte`: inline rename (3–24 alphanumeric chars, auto-strips special chars, supports Cancel/Escape) via `updateTitle(collection, key, title, user_id, row)` (uses `updateObjectAdmin` for cross-user edits).
  - `StatusBox.svelte`: toggles `permission_read` (`PERMISSION_READ_PUBLIC` vs private) via `updateObjectAdmin`, or restores trashed items via `moveToArt(row)` (`value.status = ''`, stripping `previewUrl`).
  - `DownloadButton.svelte`: fetches a presigned download URL via `getFile(row.value.url)` (`download_file` RPC) and triggers a Blob download (with fallback to opening in a new tab).
  - `DeleteButton.svelte`: soft-deletes active items via `moveToTrash(row)` (`value.status = 'trash'` + `updateObjectAdmin`, stripping `previewUrl`), or opens `ModalDialog` to permanently delete trashed items via `removeFromTrash(row)` -> `deleteObjectAdmin(user_id, collection, key)` (RPC `'delete_object_admin'`).
- **Curator / Moderator likes (`MODERATOR_LIKED_ID`)**: `Moderate.svelte` includes a Like column (`toggleModeratorLike`) wired directly to `ModeratorLiked.create`/`delete` (using `updateObjectAdmin` / `deleteObjectAdmin` against `MODERATOR_LIKED_ID`, `'5264dc23-a339-40db-bb84-e0849ded4e68'`, plus `syncFeaturedArt()`), updating both the in-game `ModeratorLiked` gallery and the login screen's local `/featured-art/` thumbnail cache.

### Direct Artwork Upload (`src/routes/admin/Upload.svelte`)
- Allows moderators/admins to upload an image directly into another user's collection (`stopmotion`, `drawing`, `avatar`, `house`).
- Uses `UserSelect.svelte` (`svelte-select` populated by `ListAllUsers()` with `SYSTEM_USER_ID` filtered out).
- Validates file extension (`png`, `jpg`, `jpeg`, `gif` only) and target user, calls `getUploadURL(type, name, filetype, 0, user.user_id)` (RPC `'upload_file'`), `PUT`s the file to the returned presigned URL (checking `res.ok` inside `try/finally { saving = false }`), and registers the object via `updateObjectAdmin(user.user_id, type, name, { url: url[1], displayname: name }, true)`.
- Shows `SaveAnimation.svelte` while `saving` is true; closes via `pop()`.

### Debug Page & Profile Wrapper (`src/routes/admin/DebugPage.svelte`, `src/routes/admin/ProfileWrapper.svelte`)
- **`DebugPage.svelte`**: admin-only Nakama scratchpad containing:
  - Socket RPC buttons (`join`, `leave`, `kill`, `move_position`, `get_users`) over `['lab', 'home', 'library']` (note: `chat()` is commented out, so `socket` is not connected unless uncommented).
  - Raw storage object CRUD (`updateObjectAdmin`, `listAllObjects`, `deleteObjectAdmin`) for `home`, `location`, `world`, `addressbook`, or free-text collection names.
  - `convertImage(imgUrl, imgSize, imgSize, fileFormat)` test form.
- **`ProfileWrapper.svelte`**: thin route wrapper for `/#/profile/:user?` that renders `src/routes/ProfilePage.svelte` with `bind:params` and overlays a close button (`pop()`).

---

## Gotchas & Patterns for Agents

- **`checkLoginExpired()` is broken in two ways**: it is declared `async` (`src/helpers/nakamaHelpers.js`), so `if (checkLoginExpired() === true)` in `App.svelte` and `Login.svelte` compares a `Promise` to `true` (always `false`). Additionally, its check `parseInt(`${session.expires_at}000`, 10) > Date.now()` is inverted (`>` instead of `<`), returning `true` when the token is *not* expired. Session expiry is effectively enforced only when `restoreSession()`'s `client.sessionRefresh()` rejects.
- **`svelte-i18n` lives in `AdminMenu.svelte`**: `addMessages()` and `init()` run at module/component init inside `AdminMenu.svelte`. Never conditionally unmount `<AdminMenu />` in `App.svelte` behind `{#if isLoggedIn}` or role checks—`Login.svelte` and all other Svelte views depend on it for `$_()`.
- **Role & metadata key casing**: use `$Profile.meta.Role` and `$Profile.meta.Azc` (capitalized). Legacy accounts may have lowercase `meta.azc` or `meta.role`. `Update.svelte` calls `$Profile.meta.Role.toLowerCase()` without optional chaining in `update()`, which throws if `meta.Role` is missing.
- **`MODERATOR_LIKED_ID`**: hardcoded to a production user UUID in `src/constants.js` (with a commented-out test account UUID above it).
- **`ListAllUsers()` system user**: Nakama's `get_all_users` includes the system user (`00000000-0000-0000-0000-000000000000`), which `Admin.svelte`, `UserSelect.svelte`, and `users.svelte` filter out (`users.svelte` still uses `list.shift()`).
- **Unused `ListAllArt` RPC**: `nakamaHelpers.js` exports `ListAllArt(page, ammount)` (RPC `'get_all_art'`, note typo `ammount`), but `Moderate.svelte` uses `listAllObjects()` (RPC `'list_all_storage_object'`) instead.
- **Server status typo `'succes'`**: `updateObjectAdmin` and `deleteObjectAdmin` in `nakamaHelpers.js` check `payload.status === 'succes'` (single `s`, matching the Nakama server). Do not "fix" to `'success'` without updating the server.
- **`Register.svelte` sharp edges**:
  - `updateQrCanvas()` hardcodes `https://artworld.vrolijkheid.nl/#/login/...` even when `client.host === BETAWORLD_IP`.
  - `onSubmit()` unconditionally calls `batchUserGenerator(registerNextUser)` after 1000 ms; single-user submission relies on `fromUser = 0, toUser = 0` causing `incrementUser (1) > 0` to exit immediately (and triggers `alert('Please select an AZC')` if `azc === null`).
