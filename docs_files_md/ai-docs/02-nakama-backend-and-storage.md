# 02 — Nakama Backend, RPCs & Storage Layer

## Nakama Client & Environment Swapping

`manageNpmScripts.js` runs before every `dev`/`build` script (`package.json`), deleting and regenerating `src/nakama.svelte` and `.env`:

| Script (`npm run …`) | Source template → `src/nakama.svelte` | Env file → `.env` | `SSL` | Port | Pre-build cleanup |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `dev` | `src/nakama_dev.svelte` | `.env.dev` | `false` | `'7350'` *(hardcoded)* | none |
| `build` | `src/nakama_production.svelte` | `.env.build` *(fallback: `.env.build_artworld`)* | `true` | `VITE_PORT` | deletes `public/index.{html,js,css}` |
| `build_artworld` | `src/nakama_production.svelte` | `.env.build_artworld` | `true` | `VITE_PORT` | deletes `public/index.{html,js,css}` |
| `build_betaworld` | `src/nakama_production.svelte` | `.env.build_betaworld` | `true` | `VITE_PORT` | deletes `public/index.{html,js,css}` |

- Edit `src/nakama_dev.svelte` or `src/nakama_production.svelte` rather than `src/nakama.svelte`.
- `src/nakama.svelte` uses `<script context="module">` to export `SSL` and `client = new Client(VITE_NAKAMA_SERVER_TOKEN, VITE_IP_ADDRESS, port, SSL)` (`@heroiclabs/nakama-js` 2.7).
- Imported directly by JS/Svelte modules: `src/helpers/nakamaHelpers.js` (`client`), `src/routes/game/ManageSession.js` (`client, SSL`), `src/routes/auth/Register.svelte` (`client`), `src/routes/admin/DebugPage.svelte` (`client, SSL`).
- Server IP constants in `src/constants.js`: `ARTWORLD_IP = '193.187.129.8'`, `BETAWORLD_IP = '128.140.42.65'`, `MODERATOR_LIKED_ID = '5264dc23-a339-40db-bb84-e0849ded4e68'`.

## Complete RPC & Client API Catalog (`src/helpers/nakamaHelpers.js`)

All Nakama RPC calls in the codebase live in `src/helpers/nakamaHelpers.js` and read the active session via `get(Session)`.

| Export | Nakama SDK / RPC ID | Parameters | Return Shape | Side Effects |
| :--- | :--- | :--- | :--- | :--- |
| `login` | `client.authenticateEmail(email, pw, false)` | `(email, _password)` | `Promise<Session>` | `setLoader(true/false)`, `Session.set`, `await getAccount()`, `push('/game?…')`; on error: `Error.set`, `push('/login?…')`, rejects. |
| `logout` | `client.sessionLogout(session)` | `()` | `Promise<void>` | Always clears `Profile.set(null)`, `Session.set(null)`, `localStorage.clear()`, `window.location.reload()`. |
| `checkLoginExpired` | *(local)* | `()` | `boolean \| null` | Checks `session.expires_at` *(inverted bug—see Gotchas)*. |
| `restoreSession` | `client.sessionRefresh(session)` | `()` | `Promise<void>` | `Session.set(newSession)`; calls `logout()` on failure. |
| `sessionCheck` | RPC `SessionCheck` | `()` | `Promise<void>` | Heartbeat/auth check with `{}` payload. |
| `getAccount` | `client.getAccount` / `client.getUsers` | `(id?)` | `Promise<User>` | Parses `user.metadata` → `user.meta`, converts `avatar_url` → `user.url` (`150×1800` png). Without `id`, calls `Profile.set(user)`. |
| `getUsersDisplayNames` | `client.getUsers` | `(userIds)` | `Promise<Map<string, string>>` | Batch-fetches `display_name` for unique user IDs (used by `Moderate.svelte` when sorting/rendering user columns). |
| `getFullAccount` | `get_full_account` | `(id?)` | `Promise<payload>` | Admin/self full account details (`{ id }` if provided). |
| `setFullAccount` | RPC `set_full_account` | `(id, username, display_name, email, metadata)` | `Promise<payload>` | `Success.set(true)`. |
| `createAccountAdmin` | RPC `create_account_admin` | `(payload)` | `Promise<payload>` | `Success.set(true)`. |
| `resetPasswordAdmin` | RPC `reset_password_admin` | `(id, email, password)` | `Promise<payload>` | Checks `response?.payload?.status !== 'succes'` → sets `Error` (never sets `Success` on failure). |
| `setAvatar` | `client.updateAccount` + `convertImage` | `(avatar_url)` | `Promise<previewUrl>` | Triggers `getAccount()` (unawaited), `Success.set(true)`, `setLoader(false)`. |
| `setDisplayName` | `client.updateAccount` | `(display_name)` | `Promise<void>` | Triggers `getAccount()` (unawaited), `Success.set(true)`, `setLoader(false)`. |
| `getAvatar` | `getFile(avatar_url)` | `(avatar_url)` | `Promise<url>` | Comment notes it only works reliably via `getAccount()`. |
| `uploadAvatar` | `upload_file` + `PUT` + `updateAccount` + `convertImage` | `(data)` | `Promise<location>` | `setLoader(true/false)`, increments version from `Profile.avatar_url`, triggers `getAccount()`, `Success.set(true)`. |
| `uploadImage` | `upload_file` + `PUT` + `updateObject` | `(name, type, img, status, version, displayName)` | `Promise<location>` | Stores `{ url, version, displayname: displayName }` in collection `type`. |
| `uploadHouse` | `getObject` + `upload_file` + `PUT` + `updateObject` | `(data)` | `Promise<location>` | Increments `version` (and `LastVersion`) on collection `'home'`, key `Profile.meta.Azc \|\| 'GreenSquare'`, public. |
| `setHome` | `getObject` + `updateObject` | `(Home_url)` | `Promise<url>` | Updates `value.url` on collection `'home'`, key `meta.Azc \|\| meta.azc \|\| 'GreenSquare'`, public. |
| `getUploadURL` | RPC `upload_file` | `(type, name, filetype, version = 0, targetUserId = null)` | `Promise<[putUrl, location]>` | Filename format: `${version ?? 0}_${name}.${filetype}`; passes optional `targetUserId` in payload for admin uploads. |
| `getFile` | RPC `download_file` | `(file_url)` | `Promise<url \| undefined>` | Returns presigned download URL (returns `undefined` on catch). |
| `deleteFile` | RPC `delete_file` | `(type, file, user)` | `Promise<void>` | Payload `{ type, name: file, user }`; `Success.set(true)`. |
| `convertImage` | RPC `convert_image` | `(path, height?, width?, format?)` | `Promise<url>` | Defaults: `height = 80`, `width = height`, `format = 'png'`. Returns `''` if `!path`; sets `Error` if `!payload.url`. |
| `updateObject` | `client.writeStorageObjects` | `(type, name, value, pub)` | `Promise<object>` | Awaits write; uses `isPublicPermission(pub)` (`pub === true \|\| pub === PERMISSION_READ_PUBLIC`) and sets `Success.set(true)`. |
| `updateTitle` | `getObject` / `listAllObjects` + `updateObject` / `updateObjectAdmin` | `(collection, key, name, userID?, existingObject?)` | `Promise<payload \| object>` | Uses `existingObject` if supplied (else `getObject`, falling back to `listAllObjects` for other users), strips `previewUrl`, preserves `permission_read`, and routes cross-user edits (`uid !== session.user_id`) through `updateObjectAdmin`. |
| `getObject` | `client.readStorageObjects` | `(collection, key, userID?)` | `Promise<StorageObject \| undefined>` | Defaults `user_id` to `session.user_id`; returns `objects.objects[0]`. |
| `listObjects` | `client.listStorageObjects` | `(type, userID, lim?, curs?)` | `Promise<StorageObjectList>` | Defaults `limit = 100`, `cursor = null`. |
| `listAllObjects` | RPC `list_all_storage_object` | `(type, id, limit?, cursor?, orderBy?, orderDir?)` | `Promise<StorageObject[]>` | Cross-user or full-collection listing with optional `orderBy`/`orderDir`; returns `objects.payload`. |
| `deleteObject` | `client.deleteStorageObjects` | `(collection, key)` | `Promise<true>` | Deletes caller's own object; `Success.set(true)`. |
| `updateObjectAdmin` | RPC `create_object_admin` | `(id, type, name, value, pub)` | `Promise<payload>` | Checks `payload.status === 'succes'` → `Success.set(true)` else `Error.set`. |
| `deleteObjectAdmin` | RPC `delete_object_admin` | `(id, type, name)` | `Promise<payload>` | Throws `payload.status` if `!== 'succes'`, else `Success.set(true)`. |
| `getAllHouses` | RPC `get_all_houses_object` | `(location, user_id)` | `Promise<payload>` | Fetches all houses for a world/location. |
| `ListAllUsers` | RPC `get_all_users` | `()` | `Promise<payload>` | Lists all users. |
| `ListAllArt` | RPC `get_all_art` | `(page, ammount)` | `Promise<payload>` | Payload key is spelled `ammount`. |
| `addFriend` | `client.addFriends` | `(id, usernames)` | `Promise<void>` | Wraps non-empty string args in arrays; `Success.set(true)`. |
| `removeFriend` | `client.deleteFriends` | `(id, usernames)` | `Promise<void>` | Wraps non-empty string args in arrays; `Success.set(true)`. |
| `ListFriends` | `client.listFriends` | `()` | `Promise<Friends>` | Lists caller's friends (`FRIENDSTATE_*` codes `0..3` in `constants.js`). |
| `sendMailToUser` | RPC `send_artpiece` | `(userId, data)` | `Promise<void>` | Merges `{ userId, ...data, username: profile.username }`; `Success.set(true)`. |
| `listAllNotifications` | `client.listNotifications` | `()` | `Promise<NotificationList>` | Limit `100`. |
| `setLoader` | *(DOM)* | `(state)` | `boolean` | Toggles `.hide` on `#loader`. |
| `getDateAndTimeFormatted` | *(local)* | `()` | `string` | ISO timestamp with `:` → `_` and ms stripped (`YYYY-MM-DDTHH_MM_SS`). |
| `getRandomName` | `fetch('/assets/woordenlijst.json')` | `()` | `Promise<string>` | Random `kleur + dier` name. |
| *(unauthenticated)* `FeaturedArtBackground.svelte` | `GET /api/featured-art` → RPC `get_featured_art` | `(limit?)` | `Promise<[{ url, collection }]>` | Nginx-proxied read-only RPC returning a type-balanced sample (`drawing`, `stopmotion`, `flowerchallenge`, `animalchallenge`; normalizing `bloem`/`dier` and URL prefixes) of locally cached `256px` WebP thumbnails (`/featured-art/<hash>.webp`, `3072×256` for 12-frame stopmotion/animalchallenge strips, `256px` Go PNG fallback in local dev) from `FEATURED_ART_CURATOR_ID` (`user1` fallback) `'liked'` collection. Strips all user metadata. Default limit `20` (`14` slots + `6` fallback spares), max `48`. |
| `syncFeaturedArt` | RPC `sync_featured_art` | `()` | `Promise<void>` | Fire-and-forget trigger for Nakama's background `featured_art` thumbnail cache sync (also triggered automatically on startup, `AfterWriteStorageObjects`/`AfterDeleteStorageObjects` hooks for `user1` likes, and debounced on `get_featured_art`). |

## Image Upload & Conversion Pipeline

1. **Presigned S3 Upload**: `getUploadURL(type, name, 'png', version)` invokes RPC `upload_file` → returns `[putUrl, storageLocation]`.
2. **HTTP PUT**: `fetch(putUrl, { method: 'PUT', headers: { 'Content-Type': 'multipart/form-data' }, body: blobOrData })`.
3. **Metadata Persistence**:
   - Artworks (`uploadImage`) & houses (`uploadHouse`): `updateObject(...)` writes `{ url: storageLocation, version, displayname }` (houses also store `username`, `LastVersion`).
   - Avatars (`uploadAvatar`): calls `client.updateAccount(session, { avatar_url: storageLocation })` (not a storage object).
4. **On-Demand Conversion (`convertImage`)**:
   - Calls RPC `convert_image` with `{ path, height, width, format }` (all dimensions stringified).
   - **Preview thumbnails** (`storage.js` `updatePreviewUrls`, `setAvatar`, `uploadAvatar`): `height = DEFAULT_PREVIEW_HEIGHT` (`80`), `width = 80 * STOPMOTION_MAX_FRAMES` (`960`), `'png'`.
   - **In-game avatar spritesheets** (`getAccount`): `height = AVATAR_SPRITESHEET_LOAD_SIZE` (`150`), `width = 150 * 12` (`1800`), `'png'`.
   - **Home thumbnails** (`myHome.get`/`create`): `80 × 80`.
5. **Preview URL Caching (`storage.js`)**:
   - `updatePreviewUrls(items)` in `createArtworksStore`, `homeGalleryStore`, `ArtworksStore`, and `AvatarsStore` reuses `previewUrl` **only from the in-memory store cache** when `key` and `update_time` match (never trusting a stale `previewUrl` that may have leaked into raw Nakama DB records).
   - Otherwise calls `convertImage`, caches the result on `item.value.previewUrl`, and sets `item.url = item.value.url.split('.')[0]`. `saveArtworkObject()` and `restoreFromTrash()`/`updatePublicRead()` explicitly strip `previewUrl` before writing back to Nakama.
   - Also converts `item.permission_read` to boolean (`=== PERMISSION_READ_PUBLIC`) in `createArtworksStore`, `homeGalleryStore`, and `ArtworksStore` (left numeric in `AvatarsStore`).

## Storage Collections & Data Schemas

### Collections
| Collection | Key Format | Typical `value` Fields | Notes |
| :--- | :--- | :--- | :--- |
| `drawing`, `stopmotion`, `animalchallenge`, `flowerchallenge` | Artwork name / timestamp | `{ url, version, displayname, status?, previewUrl? }` | `ARTWORK_TYPES` in `constants.js`. `ArtworksStore.loadArtworks` also queries legacy `'video'`, `'audio'`, `'picture'`. |
| `dier`, `bloem` | *(challenge aliases)* | Same as `stopmotion` / `drawing` | `ServerCall.js` merges `stopmotion` (`displayname === 'dier'`) + `animalchallenge` for `'dier'`, and `drawing` (`displayname === 'bloem'`) + `flowerchallenge` for `'bloem'`. `storage.js` also creates `homeGalleryStore('dier'/'bloem')`. |
| `home` | User's home world (`Profile.meta.Azc`, e.g. `'GreenSquare'`) | `{ url, version, LastVersion, username }` | Public (`permission_read = 2`). |
| `homeElement` | `${artworkKey}_${Date.now()}` | `{ collection, key, displayName, previewUrl, url, version, posX, posY, rotation, scale, width, height }` | Placed artwork instances inside a user's `DefaultUserHome`. |
| `avatar` | Avatar key | `{ url, version, displayname, previewUrl? }` | Active avatar pointer lives on account `avatar_url`. |
| `liked` | Artwork key | Parsed media/artwork metadata object | Public (`2`). Moderator picks live under `user_id = MODERATOR_LIKED_ID`. |
| `achievements` | Achievement ID (e.g. `'firstLogin'`) | `{}` or metadata | Public (`2`). |
| `addressbook` | Target `user_id` or scene name | Online player object or scene info (`{ user_id, ... }` / `{ scene, ... }`) | Public (`2`). |

### Permissions, States & Limits (`src/constants.js`)
- **Permissions**: `PERMISSION_READ_PRIVATE = 1` (owner + admins), `PERMISSION_READ_PUBLIC = 2` (public). Because `updatePreviewUrls` coerces `permission_read` to boolean, derived filters check `el.permission_read === 2 || el.permission_read === true`.
- **Trash / Object State (`value.status`)**: `OBJECT_STATE_REGULAR = ''`, `OBJECT_STATE_UNDEFINED = undefined`, `OBJECT_STATE_IN_TRASH = 'trash'`.
- **Home Element Limits**: Drawing `10` unique / `10` duplicates; Stopmotion `10` / `10`; Animal challenge `2` / `4`; Flower challenge `2` / `4`.
- **Art Sizing**: `IMAGE_BASE_SIZE = 2048`, `STOPMOTION_BASE_SIZE = 1024`, `STOPMOTION_MAX_FRAMES = 12`, `STOPMOTION_FPS = 5`, `AVATAR_BASE_SIZE = 64`, `AVATAR_SPRITESHEET_LOAD_SIZE = 150`, `ART_ICON_SIZE = 64`, `ART_PREVIEW_SIZE = 128`, `ART_DISPLAY_SIZE = 256`, `ART_DISPLAY_SIZE_LARGE = 512`.

## Svelte Store Layer

### `src/session.js`
- **`Session`**: Hydrated from `localStorage.getItem('Session')` as `new NakamaSession(token, refresh_token, created)`. Subscribed: truthy writes to `localStorage`; falsy removes `'Session'` and calls `push('/login')`.
- **`Profile`**: Hydrated from `localStorage.getItem('Profile')`. Subscribed: truthy writes to `localStorage`; falsy removes `'Profile'`.
- **Feedback / Routing / HUD stores** (in-memory writables): `Error` (logs via `dwarn`), `Notification`, `Success`, `CurrentApp`, `Tutorial` (`[]`), `History` (`[]`), `SelectedOnlinePlayer`, `ItemsBarCurrentView`, `ShowItemsBar` (`false`), `ShowHomeEditBar` (`false`), `HomeEditBarExpanded` (`false`), `homeIsOfSelf` (`false`).

### `src/storage.js`
- **UI State**: `activeDeleteButtonId`, `miniMapDimensions` (`{ x: 0, y: 0 }`), `miniMapPosition` (`1`), `isFullscreen` (`false`).
- **Artwork Store Factories**:
  - `fetchStorageObjects(type, id, limit)`: Shared helper calling `listAllObjects(type, id)` when `limit === undefined` and `listObjects(type, id, limit)` when `limit` is provided; `saveArtworkObject(row, cleanValue, isPublic)` routes cross-user writes to `updateObjectAdmin` and self writes to `updateObject`.
  - `createArtworksStore(type)`: Per-type writable store with `loadArtworks(id?, limit?)` (sorts newest `update_time` first, updates preview URLs), `fetchObjects`, `getArtwork(key)`, `restoreFromTrash`, `updatePublicRead` (both strip `previewUrl` before persisting), `updatePreviewUrls`, `delete` (admin/mod or cross-user → `deleteObjectAdmin`, self → `deleteFile`).
  - `useArtworksStore(type)`: Singleton cache (`stores[type]`) returning a `createArtworksStore(type)` instance.
  - `useFilteredArtworksStore(type)`: Returns `{ type, store, filteredArt, deletedArt, visibleArt, filteredAndVisibleArt }` as derived stores over `useArtworksStore(type)`.
  - `homeGalleryStore(type, isSelfHome = false)`: Paginated gallery wrapper (default page size `3`) exposing `homeGalleryVisibleArt`, `homeGalleryPaginatedArt`, `homeGalleryPageSize`, `homeGalleryCurrentPage`, `homeGalleryTotalPages`, and pagination helpers. When `isSelfHome = true`, wraps `useFilteredArtworksStore(type).filteredAndVisibleArt`; when `false`, owns an isolated `writable([])`.
  - Concrete gallery exports (used by `GalleryManager.js` via dynamic key `` `${selfHome ? 'My' : 'Other'}_${type}_GalleryStore` ``): `My_drawing_GalleryStore`, `Other_drawing_GalleryStore`, `My_stopmotion_GalleryStore`, `Other_stopmotion_GalleryStore`, `My_bloem_GalleryStore`, `Other_bloem_GalleryStore`, `My_dier_GalleryStore`, `Other_dier_GalleryStore`.
- **Home Elements (`HomeElements`, `homeElements_Store`, `homeElement_Selected`)**:
  - Grouped shape: `{ drawing: { byKey: { [artworkKey]: [newest, ...duplicates] } }, stopmotion: { byKey: {} }, ... }`.
  - `organize(elements, updateStore = true)` groups by `element.value.collection` and `element.value.key`, sorting each group by `update_time` descending.
  - `updateStoreSilently(key, newValue)` mutates the element's `value` in place and calls `organize(..., false)` (no Svelte reactivity—used during drag/scale in Phaser); `updateStoreReactively` calls `organize(..., true)`.
  - Helpers: `create`, `getFromServer(userId)`, `delete(key)`, `find(key)`, `getUnique(col)`, `getDuplicates(col)`, `getUniqueByKey`, `getDuplicatesByKey`, `getGroupByKey`, `getAllFlat`, `showContent`.
- **Legacy / Domain Singleton Stores**:
  - `ArtworksStore`: Aggregates all 7 types (`drawing`, `video`, `audio`, `stopmotion`, `picture`, `animalchallenge`, `flowerchallenge`) in parallel (`Promise.all` + monotonic `latestArtworksLoadId` race guard) into one flat array; uses `get(artworksStore)` in `getArtwork`, strips `previewUrl` in `restoreFromTrash`/`updatePublicRead`, and supports cross-user `saveArtworkObject`/`deleteObjectAdmin`.
  - `AvatarsStore`: Manages `'avatar'` collection (`list`, `getCurrent`, `loadAvatars`, `updatePreviewUrls`, `delete`).
  - `myHome` (`myHomeStore`): Current user's `'home'` object (`create`, `get`).
  - `Liked`, `Achievements`, `Addressbook`: Thin wrappers around Nakama collections (`Liked.get` awaits `listAllObjects`).
  - `ModeratorLiked`: Reads/writes collection `'liked'` for `MODERATOR_LIKED_ID`; exposes `subscribe` (bound to `moderatorLikedStore.subscribe`), `set`, `update`, `get(forceRefresh = false)`, `find`, `create` (`updateObjectAdmin` + `syncFeaturedArt()`), and `delete` (`deleteObjectAdmin` + `syncFeaturedArt()`).

### `src/stores/`
- **`src/stores/installPrompt.js`**: Captures `window` `beforeinstallprompt` event into `installPromptStore`, tracks `canInstall` and `installMethod` (`'default' | 'browser_menu' | 'not_available'`), and exports `checkInstallability()`, `installApp()`, `cleanup()`.
- **`src/stores/users.js`**: Exports `AllUsers` (`writable([])`) and `isValidUser(userId)` (calls `getAccount(userId)` and returns `boolean`).

## Known Bugs & Gotchas for Agents

1. **`'succes'` typo in admin RPC status checks** (`src/helpers/nakamaHelpers.js`): `updateObjectAdmin`, `deleteObjectAdmin`, and `resetPasswordAdmin` check `payload.status === 'succes'` (missing trailing `s`) to match the server RPC response—do not "fix" the spelling without changing the Nakama server.
2. **`checkLoginExpired()` comparison is inverted** (`src/helpers/nakamaHelpers.js`): `parseInt(\`${session.expires_at}000\`, 10) > Date.now()` returns `true` when the token is still valid (in the future), not when expired.
3. **`Addressbook.get()` returns `null` on cold cache** (`src/storage.js`): Does not `await` or return the `listAllObjects(...).then(...)` promise, so callers receive `null` while the store populates asynchronously.
4. **`myHome.get()` never hits its local cache** (`src/storage.js`): Checks `localHome.length > 0` on an object (`{ url: '' }`), which is always falsy.
5. **`Profile.meta.Azc` vs `meta.azc` inconsistency**: `setHome` and `myHome.get` check both `meta.Azc` and legacy lowercase `meta.azc` (fallback `'GreenSquare'`), whereas `uploadHouse` (`nakamaHelpers.js`) and `myHome.create` (`storage.js`) only read `meta.Azc`.
6. **`HomeElements.find(key)` only searches `drawing` and `stopmotion`** (`src/storage.js`): Ignores other collections (`animalchallenge`, `flowerchallenge`) even though `organize()` stores them.
7. **`Addressbook.delete(key)` mixes `value.user_id` and `key`** (`src/storage.js`): Checks existence via `element.value.user_id === key`, then filters by `element.key !== key`.
