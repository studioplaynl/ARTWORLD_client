<script>
  import { onDestroy } from 'svelte';
  import { push } from 'svelte-spa-router';
  import {
    PERMISSION_READ_PUBLIC,
    STOPMOTION_FPS,
    STOPMOTION_MAX_FRAMES,
  } from '../../constants';
  import {
    convertImage,
    getFile,
    listAllObjects,
    deleteObjectAdmin,
    updateObjectAdmin,
    getUsersDisplayNames,
  } from '../../helpers/nakamaHelpers';
  import { Profile, Error as ErrorStore } from '../../session';
  import { ModeratorLiked } from '../../storage';
  import { returnPartsOfArtUrl } from '../game/helpers/UrlHelpers';
  import StatusComp from '../components/StatusBox.svelte';
  import DeleteComp from '../components/DeleteButton.svelte';
  import DownloadComp from '../components/DownloadButton.svelte';
  import NameEdit from '../components/NameEdit.svelte';
  import ModalDialog from '../components/ModalDialog.svelte';

  const APP_TABS = [
    { id: 'drawing', label: 'Drawing' },
    { id: 'stopmotion', label: 'Stopmotion' },
    { id: 'animalchallenge', label: 'Animal Challenge' },
    { id: 'flowerchallenge', label: 'Flower Challenge' },
    { id: 'avatar', label: 'Avatar' },
    { id: 'house', label: 'House' },
  ];

  const TYPE_ICONS = {
    drawing: {
      src: 'assets/SHB/svg/AW-icon-square-drawing.svg',
      alt: 'Drawing',
    },
    stopmotion: {
      src: 'assets/SHB/svg/AW-icon-square-animation.svg',
      alt: 'Stopmotion',
    },
    animalchallenge: {
      src: 'assets/svg/apps/animalChallenge-icon.svg',
      alt: 'Animal Challenge',
    },
    flowerchallenge: {
      src: 'assets/svg/apps/flowerChallenge-icon.svg',
      alt: 'Flower Challenge',
    },
    avatar: {
      src: 'assets/svg/apps/avatar2-square-app.svg',
      alt: 'Avatar',
    },
    house: {
      src: 'assets/svg/apps/house-square-app.svg',
      alt: 'House',
    },
    audio: {
      src: 'assets/SHB/svg/AW-icon-square-music.svg',
      alt: 'Audio',
    },
    video: {
      src: 'assets/SHB/svg/AW-icon-play.svg',
      alt: 'Video',
    },
  };

  let SelectedApp = 'drawing';
  let sortBy = 'update_time'; // 'update_time' | 'create_time'
  let sortDir = 'desc'; // 'desc' | 'asc'
  let nextCursor;
  let cursorHistory = [undefined];
  let activeRequestId = 0;
  const limit = 50;

  $: canGoBack = cursorHistory.length > 1;
  $: canGoNext = nextCursor !== undefined;

  let art = [];
  let trash = [];
  let CurrentUser;
  let likeBusyKeys = new Set();

  $: likedByUser1Keys = new Set(
    Array.isArray($ModeratorLiked)
      ? $ModeratorLiked.map((item) => item?.key).filter(Boolean)
      : [],
  );

  ModeratorLiked.get(true).catch((err) => {
    ErrorStore.set(
      typeof err === 'string'
        ? err
        : err?.message || 'Failed to load user1 likes',
    );
  });

  // Bulk selection & confirmation state
  let selectedArtIds = new Set();
  let selectedTrashIds = new Set();
  let bulkAction = null; // 'trash' | 'delete' | 'restore'
  let showBulkModal = false;
  let isBulkProcessing = false;

  function rowId(item) {
    return `${item.user_id}:${item.collection}:${item.key}`;
  }

  $: selectedArtRows = art.filter((item) => selectedArtIds.has(rowId(item)));
  $: selectedTrashRows = trash.filter((item) =>
    selectedTrashIds.has(rowId(item)),
  );
  $: allArtSelected = art.length > 0 && selectedArtRows.length === art.length;
  $: someArtSelected = selectedArtRows.length > 0 && !allArtSelected;
  $: allTrashSelected =
    trash.length > 0 && selectedTrashRows.length === trash.length;
  $: someTrashSelected = selectedTrashRows.length > 0 && !allTrashSelected;
  $: bulkTargetRows =
    bulkAction === 'trash' ? selectedArtRows : selectedTrashRows;

  function toggleArtSelection(item) {
    const id = rowId(item);
    const next = new Set(selectedArtIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedArtIds = next;
  }

  function toggleAllArt() {
    if (allArtSelected) {
      selectedArtIds = new Set();
    } else {
      selectedArtIds = new Set(art.map((item) => rowId(item)));
    }
  }

  function toggleTrashSelection(item) {
    const id = rowId(item);
    const next = new Set(selectedTrashIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedTrashIds = next;
  }

  function toggleAllTrash() {
    if (allTrashSelected) {
      selectedTrashIds = new Set();
    } else {
      selectedTrashIds = new Set(trash.map((item) => rowId(item)));
    }
  }

  function openBulkModal(action) {
    if (isBulkProcessing) return;
    bulkAction = action;
    showBulkModal = true;
  }

  async function executeBulkAction() {
    if (isBulkProcessing || !bulkAction) return;
    const rowsToProcess = [...bulkTargetRows];
    if (rowsToProcess.length === 0) {
      showBulkModal = false;
      return;
    }

    isBulkProcessing = true;
    showBulkModal = false;
    try {
      if (bulkAction === 'trash') {
        await Promise.all(rowsToProcess.map((row) => moveToTrash(row)));
        selectedArtIds = new Set();
      } else if (bulkAction === 'delete') {
        await Promise.all(rowsToProcess.map((row) => removeFromTrash(row)));
        selectedTrashIds = new Set();
      } else if (bulkAction === 'restore') {
        await Promise.all(rowsToProcess.map((row) => moveToArt(row)));
        selectedTrashIds = new Set();
      }
    } finally {
      isBulkProcessing = false;
      bulkAction = null;
    }
  }

  // Lightbox / full-size inspection state
  let inspectedItem = null;
  let inspectedImageUrl = '';
  let inspectedLoading = false;
  let inspectedImageLoaded = false;
  let inspectedError = '';
  let lightboxRequestId = 0;

  // Stop-motion playback state for lightbox
  let isMultiFrame = false;
  let frameCount = 1;
  let currentFrame = 0;
  let isPlaying = true;
  let playbackTimer = null;

  const columns = [
    { label: 'Type', center: true },
    { label: 'Preview', center: false },
    { label: 'Title', center: false },
    { label: 'Date', center: false, sortKey: 'date' },
    { label: 'Username', center: false, sortKey: 'username' },
    { label: 'Name', center: false, sortKey: 'display_name' },
    { label: 'Like', center: true },
    { label: 'Status', center: true },
    { label: 'Download', center: true },
    { label: 'Delete', center: true },
  ];

  $: isTextSort = sortBy === 'username' || sortBy === 'display_name';

  function pad2(n) {
    return n < 10 ? `0${n}` : `${n}`;
  }

  function formatDate(timestamp) {
    if (!timestamp) return '—';
    const d = new Date(timestamp);
    if (Number.isNaN(d.getTime())) return '—';
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())} ${pad2(d.getDate())}/${pad2(
      d.getMonth() + 1,
    )}/${d.getFullYear()}`;
  }

  function getItemDate(item) {
    if (!item) return null;
    if (sortBy === 'create_time') {
      return item.create_time || item.update_time;
    }
    return item.update_time;
  }

  function getSortTimestamp(item, field) {
    const raw = field === 'create_time'
      ? (item?.create_time || item?.update_time)
      : item?.update_time;
    if (!raw) return 0;
    const ms = new Date(raw).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }

  function sortRows(rows, field, dir) {
    const factor = dir === 'asc' ? 1 : -1;
    if (field === 'username') {
      return [...rows].sort((a, b) => {
        const ua = (a?.username || '').toLowerCase();
        const ub = (b?.username || '').toLowerCase();
        const cmp = ua.localeCompare(ub);
        if (cmp !== 0) return cmp * factor;
        return getSortTimestamp(b, 'update_time') - getSortTimestamp(a, 'update_time');
      });
    }
    if (field === 'display_name') {
      return [...rows].sort((a, b) => {
        const da = (a?.display_name || '').trim().toLowerCase();
        const db = (b?.display_name || '').trim().toLowerCase();
        if (!da && db) return 1;
        if (da && !db) return -1;
        const cmp = da.localeCompare(db);
        if (cmp !== 0) return cmp * factor;
        return (a?.username || '')
          .toLowerCase()
          .localeCompare((b?.username || '').toLowerCase());
      });
    }
    return [...rows].sort(
      (a, b) => (getSortTimestamp(a, field) - getSortTimestamp(b, field)) * factor,
    );
  }

  function buildModeratorLikePayload(item) {
    const url = item?.value?.url || item?.url || '';
    const parts = url ? returnPartsOfArtUrl(url) : null;
    return {
      user_id: item?.user_id || parts?.userId || '',
      collection: item?.collection || parts?.artType || '',
      key: item.key,
      version: item?.version ?? item?.value?.version ?? 0,
      url,
    };
  }

  async function toggleModeratorLike(item) {
    if (!item?.key || likeBusyKeys.has(item.key)) return;
    const nextBusy = new Set(likeBusyKeys);
    nextBusy.add(item.key);
    likeBusyKeys = nextBusy;

    try {
      if (likedByUser1Keys.has(item.key)) {
        await ModeratorLiked.delete(item.key);
      } else {
        await ModeratorLiked.create(item.key, buildModeratorLikePayload(item));
      }
    } catch (err) {
      ErrorStore.set(
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to update user1 like',
      );
    } finally {
      const doneBusy = new Set(likeBusyKeys);
      doneBusy.delete(item.key);
      likeBusyKeys = doneBusy;
    }
  }

  function getTypeIcon(collection) {
    return TYPE_ICONS[collection] || null;
  }

  function isMultiFrameCollection(collection) {
    return (
      collection === 'stopmotion' ||
      collection === 'animalchallenge' ||
      collection === 'avatar'
    );
  }

  function stopPlayback() {
    if (playbackTimer !== null) {
      clearInterval(playbackTimer);
      playbackTimer = null;
    }
  }

  function startPlayback() {
    stopPlayback();
    if (!isMultiFrame || frameCount <= 1) return;
    isPlaying = true;
    playbackTimer = setInterval(() => {
      currentFrame = (currentFrame + 1) % frameCount;
    }, 1000 / STOPMOTION_FPS);
  }

  function togglePlayback() {
    if (!isMultiFrame || frameCount <= 1) return;
    if (isPlaying) {
      isPlaying = false;
      stopPlayback();
    } else {
      startPlayback();
    }
  }

  function stepFrame(delta) {
    if (!isMultiFrame || frameCount <= 1) return;
    isPlaying = false;
    stopPlayback();
    currentFrame = (currentFrame + delta + frameCount) % frameCount;
  }

  function closeLightbox() {
    lightboxRequestId += 1;
    stopPlayback();
    inspectedItem = null;
    inspectedImageUrl = '';
    inspectedLoading = false;
    inspectedImageLoaded = false;
    inspectedError = '';
    isMultiFrame = false;
    frameCount = 1;
    currentFrame = 0;
    isPlaying = true;
  }

  async function openLightbox(item) {
    stopPlayback();
    const reqId = ++lightboxRequestId;
    inspectedItem = item;
    inspectedImageUrl = '';
    inspectedLoading = true;
    inspectedImageLoaded = false;
    inspectedError = '';
    isMultiFrame = false;
    frameCount = 1;
    currentFrame = 0;
    isPlaying = true;

    try {
      let url = '';
      if (item?.value?.url) {
        url = await convertImage(
          item.value.url,
          512,
          512 * STOPMOTION_MAX_FRAMES,
          'png',
        );
        if (!url) {
          url = await getFile(item.value.url);
        }
      }
      if (reqId !== lightboxRequestId) return;
      if (url) {
        inspectedImageUrl = url;
      } else {
        inspectedError = 'Failed to load full-size artwork.';
      }
    } catch (err) {
      if (reqId !== lightboxRequestId) return;
      inspectedError =
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to load full-size artwork.';
    } finally {
      if (reqId === lightboxRequestId) {
        inspectedLoading = false;
      }
    }
  }

  function handleLightboxImageLoad(event) {
    const img = event.currentTarget;
    inspectedImageLoaded = true;
    if (
      img.naturalHeight > 0 &&
      img.naturalWidth > img.naturalHeight &&
      Math.floor(img.naturalWidth / img.naturalHeight) >= 2
    ) {
      isMultiFrame = true;
      frameCount = Math.max(2, Math.round(img.naturalWidth / img.naturalHeight));
      currentFrame = 0;
      startPlayback();
    } else {
      isMultiFrame = false;
      frameCount = 1;
      currentFrame = 0;
      stopPlayback();
    }
  }

  function handleLightboxImageError() {
    inspectedImageLoaded = false;
    inspectedError = 'Failed to render artwork image.';
    stopPlayback();
  }

  function handleWindowKeydown(event) {
    if (!inspectedItem) return;
    if (event.key === 'Escape') {
      closeLightbox();
    } else if (isMultiFrame && event.key === 'ArrowRight') {
      event.preventDefault();
      stepFrame(1);
    } else if (isMultiFrame && event.key === 'ArrowLeft') {
      event.preventDefault();
      stepFrame(-1);
    }
  }

  // Stop-motion playback state for preview thumbnails
  let previewAnimTick = 0;
  let previewFrameCounts = {};
  const previewAnimTimer = setInterval(() => {
    previewAnimTick += 1;
  }, 1000 / STOPMOTION_FPS);

  function handlePreviewLoad(item, event) {
    const img = event.currentTarget;
    if (
      img &&
      img.naturalHeight > 0 &&
      img.naturalWidth > img.naturalHeight * 1.3
    ) {
      const count = Math.max(
        2,
        Math.round(img.naturalWidth / img.naturalHeight),
      );
      previewFrameCounts = { ...previewFrameCounts, [rowId(item)]: count };
    }
  }

  onDestroy(() => {
    stopPlayback();
    clearInterval(previewAnimTimer);
  });

  function isSameRow(item, row) {
    return (
      Boolean(item) &&
      item.key === row.key &&
      item.user_id === row.user_id &&
      item.collection === row.collection
    );
  }

  async function removeFromTrash(row) {
    try {
      await deleteObjectAdmin(row.user_id, row.collection, row.key);
      trash = trash.filter((item) => item && !isSameRow(item, row));
      if (selectedTrashIds.has(rowId(row))) {
        const next = new Set(selectedTrashIds);
        next.delete(rowId(row));
        selectedTrashIds = next;
      }
    } catch (err) {
      ErrorStore.set(
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to delete artwork',
      );
    }
  }

  async function moveToTrash(row) {
    const updatedValue = { ...row.value, status: 'trash' };
    delete updatedValue.previewUrl;
    try {
      const result = await updateObjectAdmin(
        row.user_id,
        row.collection,
        row.key,
        updatedValue,
        row.permission_read,
      );
      if (!result || result.status !== 'succes') {
        return;
      }
      const updatedRow = { ...row, value: updatedValue };
      art = art.filter((item) => item && !isSameRow(item, row));
      trash = [...trash.filter(Boolean), updatedRow];
      if (selectedArtIds.has(rowId(row))) {
        const next = new Set(selectedArtIds);
        next.delete(rowId(row));
        selectedArtIds = next;
      }
    } catch (err) {
      ErrorStore.set(
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to move artwork to trash',
      );
    }
  }

  async function moveToArt(row) {
    const updatedValue = { ...row.value, status: '' };
    delete updatedValue.previewUrl;
    try {
      const result = await updateObjectAdmin(
        row.user_id,
        row.collection,
        row.key,
        updatedValue,
        row.permission_read,
      );
      if (!result || result.status !== 'succes') {
        return;
      }
      const updatedRow = { ...row, value: updatedValue };
      trash = trash.filter((item) => item && !isSameRow(item, row));
      art = [...art.filter(Boolean), updatedRow];
      if (selectedTrashIds.has(rowId(row))) {
        const next = new Set(selectedTrashIds);
        next.delete(rowId(row));
        selectedTrashIds = next;
      }
    } catch (err) {
      ErrorStore.set(
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to restore artwork',
      );
    }
  }

  function isCurrentUser() {
    return CurrentUser;
  }

  async function getArt(move) {
    if (move === 'back') {
      if (cursorHistory.length <= 1) return;
      cursorHistory = cursorHistory.slice(0, -1);
    } else if (move === 'next') {
      if (nextCursor === undefined) return;
      cursorHistory = [...cursorHistory, nextCursor];
    }

    const requestId = ++activeRequestId;
    const requestCursor = cursorHistory[cursorHistory.length - 1];
    nextCursor = undefined;
    art = [];
    trash = [];
    selectedArtIds = new Set();
    selectedTrashIds = new Set();

    let objects;
    try {
      objects = await listAllObjects(
        SelectedApp,
        undefined,
        limit,
        requestCursor,
        sortBy,
        sortDir,
      );
    } catch (err) {
      if (requestId !== activeRequestId) return;
      ErrorStore.set(
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to load artworks',
      );
      return;
    }

    if (requestId !== activeRequestId) return;

    const isOffsetSort = sortBy === 'username' || sortBy === 'display_name';
    const nextPageCursor =
      Array.isArray(objects) && objects.length >= limit
        ? isOffsetSort
          ? (Number(requestCursor) || 0) + objects.length
          : (objects[objects.length - 1]?.[sortBy] ||
            objects[objects.length - 1]?.update_time)
        : undefined;

    if (!Array.isArray(objects)) {
      nextCursor = nextPageCursor;
      return;
    }

    const missingDisplayNameIds = objects
      .filter((item) => item && item.display_name === undefined && item.user_id)
      .map((item) => item.user_id);

    let displayNameMap = new Map();
    if (missingDisplayNameIds.length > 0) {
      try {
        displayNameMap = await getUsersDisplayNames(missingDisplayNameIds);
      } catch {
        displayNameMap = new Map();
      }
    }

    const processed = await Promise.all(
      objects.map(async (item) => {
        if (item.display_name === undefined && item.user_id) {
          item.display_name = displayNameMap.get(item.user_id) || '';
        }
        if (item.value?.json) item.url = item.value.json.split('.')[0];
        if (item.value?.url) item.url = item.value.url.split('.')[0];
        item.permission_read = item.permission_read === PERMISSION_READ_PUBLIC;
        try {
          if (isMultiFrameCollection(item.collection)) {
            item.previewUrl = await convertImage(
              item.value?.url,
              64,
              64 * STOPMOTION_MAX_FRAMES,
              'png',
            );
          } else {
            item.previewUrl = await convertImage(item.value?.url, '64', '64');
          }
        } catch {
          item.previewUrl = '';
        }
        return item;
      }),
    );

    if (requestId !== activeRequestId) return;

    const nextArt = [];
    const nextTrash = [];
    for (const item of processed) {
      if (item.value?.status === 'trash') {
        nextTrash.push(item);
      } else {
        nextArt.push(item);
      }
    }

    art = sortRows(nextArt, sortBy, sortDir);
    trash = sortRows(nextTrash, sortBy, sortDir);
    nextCursor = nextPageCursor;
  }

  getArt();

  function handleChange(e) {
    SelectedApp = e;
    cursorHistory = [undefined];
    nextCursor = undefined;
    getArt();
  }

  function changeSort(nextBy, nextDir) {
    const defaultDir =
      nextBy === 'username' || nextBy === 'display_name' ? 'asc' : 'desc';
    const resolvedDir =
      nextDir !== undefined
        ? nextDir
        : sortBy === nextBy
          ? sortDir
          : defaultDir;
    if (sortBy === nextBy && sortDir === resolvedDir) return;
    sortBy = nextBy;
    sortDir = resolvedDir;
    cursorHistory = [undefined];
    nextCursor = undefined;
    getArt();
  }

  function handleHeaderSort(sortKey) {
    if (sortKey === 'date') {
      if (sortBy === 'update_time' || sortBy === 'create_time') {
        toggleSortDir();
      } else {
        changeSort('update_time', 'desc');
      }
      return;
    }
    if (sortBy === sortKey) {
      toggleSortDir();
    } else {
      changeSort(sortKey, 'asc');
    }
  }

  function toggleSortDir() {
    changeSort(sortBy, sortDir === 'desc' ? 'asc' : 'desc');
  }
</script>

<svelte:window on:keydown={handleWindowKeydown} />

<div class="box">
  <div class="moderate-scroll">
    <h1>kunstwerken</h1>
    <div class="buttonbox">
      <button
        class="nav-btn"
        class:unactive="{!canGoBack}"
        disabled="{!canGoBack}"
        aria-label="Previous page"
        on:click="{() => {
          if (canGoBack) getArt('back');
        }}"
      >
        &lt;
      </button>
      {#each APP_TABS as tab (tab.id)}
        <button
          class:unactive="{SelectedApp !== tab.id}"
          on:click="{() => {
            handleChange(tab.id);
          }}"
        >
          {tab.label}
        </button>
      {/each}
      <button
        class="nav-btn"
        class:unactive="{!canGoNext}"
        disabled="{!canGoNext}"
        aria-label="Next page"
        on:click="{() => {
          if (canGoNext) getArt('next');
        }}"
      >
        &gt;
      </button>
    </div>

    <div class="sort-bar">
      <span class="sort-label">Sort by:</span>
      <button
        type="button"
        class="sort-btn"
        class:unactive={sortBy !== 'update_time'}
        on:click={() => changeSort('update_time')}
      >
        Modification date
      </button>
      <button
        type="button"
        class="sort-btn"
        class:unactive={sortBy !== 'create_time'}
        on:click={() => changeSort('create_time')}
      >
        Creation date
      </button>
      <button
        type="button"
        class="sort-btn"
        class:unactive={sortBy !== 'username'}
        on:click={() => changeSort('username')}
      >
        Username
      </button>
      <button
        type="button"
        class="sort-btn"
        class:unactive={sortBy !== 'display_name'}
        on:click={() => changeSort('display_name')}
      >
        Name
      </button>
      <button
        type="button"
        class="sort-btn sort-dir-btn"
        on:click={toggleSortDir}
        aria-label="Toggle sort direction"
      >
        {#if isTextSort}
          {sortDir === 'asc' ? 'A–Z ↑' : 'Z–A ↓'}
        {:else}
          {sortDir === 'desc' ? 'Newest ↓' : 'Oldest ↑'}
        {/if}
      </button>
    </div>

  {#if selectedArtRows.length > 0}
    <div class="bulk-bar">
      <span class="bulk-count">{selectedArtRows.length} selected</span>
      <button
        type="button"
        class="bulk-btn bulk-danger"
        disabled={isBulkProcessing}
        on:click={() => openBulkModal('trash')}
      >
        Move {selectedArtRows.length} to Trash
      </button>
      <button
        type="button"
        class="bulk-btn bulk-secondary"
        disabled={isBulkProcessing}
        on:click={() => {
          selectedArtIds = new Set();
        }}
      >
        Clear selection
      </button>
    </div>
  {/if}

  <div class="art-list">
    <div class="header">
      <span class="select-col">
        <input
          type="checkbox"
          class="row-checkbox"
          checked={allArtSelected}
          indeterminate={someArtSelected}
          disabled={art.length === 0 || isBulkProcessing}
          aria-label="Select all artworks on this page"
          on:change={toggleAllArt}
        />
      </span>
      {#each columns as column}
        {#if column.sortKey === 'date'}
          <button
            type="button"
            class="header-sort-btn"
            on:click={() => handleHeaderSort('date')}
            title="Sort by date"
          >
            {sortBy === 'create_time' ? 'Created' : 'Modified'}
            {#if sortBy === 'update_time' || sortBy === 'create_time'}
              {sortDir === 'desc' ? '↓' : '↑'}
            {/if}
          </button>
        {:else if column.sortKey}
          <button
            type="button"
            class="header-sort-btn"
            on:click={() => handleHeaderSort(column.sortKey)}
            title="Sort by {column.label}"
          >
            {column.label}
            {#if sortBy === column.sortKey}
              {sortDir === 'asc' ? '↑' : '↓'}
            {/if}
          </button>
        {:else}
          <span class:center-col={column.center}>{column.label}</span>
        {/if}
      {/each}
    </div>

    {#each art as item (`${item.user_id}:${item.collection}:${item.key}`)}
      {@const typeIcon = getTypeIcon(item.collection)}
      {@const isSelected = selectedArtIds.has(rowId(item))}
      {@const isLikedByUser1 = likedByUser1Keys.has(item.key)}
      {@const isLikeBusy = likeBusyKeys.has(item.key)}
      {@const previewFrames = previewFrameCounts[rowId(item)] || 1}
      {@const previewFrame =
        previewFrames > 1 ? previewAnimTick % previewFrames : 0}
      <div class="art-row" class:selected={isSelected}>
        <span class="select-col">
          <input
            type="checkbox"
            class="row-checkbox"
            checked={isSelected}
            disabled={isBulkProcessing}
            aria-label="Select {item.value?.displayname || item.key}"
            on:change={() => toggleArtSelection(item)}
          />
        </span>
        <span class="type-icon">
          {#if typeIcon}
            <img class="icon" src={typeIcon.src} alt={typeIcon.alt} />
          {/if}
        </span>
        <span class="preview">
          <button
            type="button"
            class="preview-btn"
            on:click={() => openLightbox(item)}
            aria-label="Inspect {item.value?.displayname || 'artwork'}"
          >
            {#if item.previewUrl}
              <img
                src={item.previewUrl}
                alt={item.value?.displayname || 'Preview'}
                class:animated-spritesheet={previewFrames > 1}
                style={previewFrames > 1
                  ? `--frame-count: ${previewFrames}; --current-frame: ${previewFrame};`
                  : ''}
                on:load={(e) => handlePreviewLoad(item, e)}
              />
            {/if}
          </button>
        </span>
        <span class="title">
          <NameEdit
            row={item}
            isCurrentUser={isCurrentUser}
          />
        </span>
        <span class="date">
          {formatDate(getItemDate(item))}
        </span>
        <span class="username" title={item.username || ''}>
          <a href="/#/profile/{item.user_id}">{item.username}</a>
        </span>
        <span class="name" title={item.display_name || ''}>
          {item.display_name || ''}
        </span>
        <span class="like">
          <button
            type="button"
            class="clear-button-styles like-btn"
            disabled={isLikeBusy}
            aria-pressed={isLikedByUser1}
            title={isLikedByUser1 ? 'Unlike as user1' : 'Like as user1'}
            aria-label={isLikedByUser1 ? 'Unlike as user1' : 'Like as user1'}
            on:click={() => toggleModeratorLike(item)}
          >
            <img
              src={isLikedByUser1
                ? 'assets/SHB/svg/AW-icon-heart-full-red.svg'
                : 'assets/SHB/svg/AW-icon-heart.svg'}
              alt={isLikedByUser1 ? 'Liked by user1' : 'Not liked by user1'}
            />
          </button>
        </span>
        <span class="status">
          <StatusComp
            row={item}
            moveToArt={moveToArt}
            isCurrentUser={isCurrentUser}
          />
        </span>
        <span class="download">
          <DownloadComp row={item} />
        </span>
        <span class="delete">
          <DeleteComp
            row={item}
            removeFromTrash={removeFromTrash}
            moveToTrash={moveToTrash}
            isCurrentUser={isCurrentUser}
          />
        </span>
      </div>
    {/each}
  </div>

  <div class="pagination-row">
    <button
      class="nav-btn"
      class:unactive="{!canGoBack}"
      disabled="{!canGoBack}"
      aria-label="Previous page"
      on:click="{() => {
        if (canGoBack) getArt('back');
      }}"
    >
      &lt;
    </button>
    <button
      class="nav-btn"
      class:unactive="{!canGoNext}"
      disabled="{!canGoNext}"
      aria-label="Next page"
      on:click="{() => {
        if (canGoNext) getArt('next');
      }}"
    >
      &gt;
    </button>
  </div>

  {#if CurrentUser || $Profile?.meta?.Role == 'moderator' || $Profile?.meta?.Role == 'admin'}
    <h1>Prullenmand</h1>
    {#if selectedTrashRows.length > 0}
      <div class="bulk-bar">
        <span class="bulk-count">{selectedTrashRows.length} selected</span>
        <button
          type="button"
          class="bulk-btn bulk-danger"
          disabled={isBulkProcessing}
          on:click={() => openBulkModal('delete')}
        >
          Permanently Delete {selectedTrashRows.length}
        </button>
        <button
          type="button"
          class="bulk-btn"
          disabled={isBulkProcessing}
          on:click={() => openBulkModal('restore')}
        >
          Restore {selectedTrashRows.length}
        </button>
        <button
          type="button"
          class="bulk-btn bulk-secondary"
          disabled={isBulkProcessing}
          on:click={() => {
            selectedTrashIds = new Set();
          }}
        >
          Clear selection
        </button>
      </div>
    {/if}
    <div class="art-list">
      <div class="header">
        <span class="select-col">
          <input
            type="checkbox"
            class="row-checkbox"
            checked={allTrashSelected}
            indeterminate={someTrashSelected}
            disabled={trash.length === 0 || isBulkProcessing}
            aria-label="Select all trashed artworks on this page"
            on:change={toggleAllTrash}
          />
        </span>
        {#each columns as column}
          {#if column.sortKey === 'date'}
            <button
              type="button"
              class="header-sort-btn"
              on:click={() => handleHeaderSort('date')}
              title="Sort by date"
            >
              {sortBy === 'create_time' ? 'Created' : 'Modified'}
              {#if sortBy === 'update_time' || sortBy === 'create_time'}
                {sortDir === 'desc' ? '↓' : '↑'}
              {/if}
            </button>
          {:else if column.sortKey}
            <button
              type="button"
              class="header-sort-btn"
              on:click={() => handleHeaderSort(column.sortKey)}
              title="Sort by {column.label}"
            >
              {column.label}
              {#if sortBy === column.sortKey}
                {sortDir === 'asc' ? '↑' : '↓'}
              {/if}
            </button>
          {:else}
            <span class:center-col={column.center}>{column.label}</span>
          {/if}
        {/each}
      </div>

      {#each trash as item (`${item.user_id}:${item.collection}:${item.key}`)}
        {@const typeIcon = getTypeIcon(item.collection)}
        {@const isSelected = selectedTrashIds.has(rowId(item))}
        {@const isLikedByUser1 = likedByUser1Keys.has(item.key)}
        {@const isLikeBusy = likeBusyKeys.has(item.key)}
        {@const previewFrames = previewFrameCounts[rowId(item)] || 1}
        {@const previewFrame =
          previewFrames > 1 ? previewAnimTick % previewFrames : 0}
        <div class="art-row" class:selected={isSelected}>
          <span class="select-col">
            <input
              type="checkbox"
              class="row-checkbox"
              checked={isSelected}
              disabled={isBulkProcessing}
              aria-label="Select {item.value?.displayname || item.key}"
              on:change={() => toggleTrashSelection(item)}
            />
          </span>
          <span class="type-icon">
            {#if typeIcon}
              <img class="icon" src={typeIcon.src} alt={typeIcon.alt} />
            {/if}
          </span>
          <span class="preview">
            <button
              type="button"
              class="preview-btn"
              on:click={() => openLightbox(item)}
              aria-label="Inspect {item.value?.displayname || 'artwork'}"
            >
              {#if item.previewUrl}
                <img
                  src={item.previewUrl}
                  alt={item.value?.displayname || 'Preview'}
                  class:animated-spritesheet={previewFrames > 1}
                  style={previewFrames > 1
                    ? `--frame-count: ${previewFrames}; --current-frame: ${previewFrame};`
                    : ''}
                  on:load={(e) => handlePreviewLoad(item, e)}
                />
              {/if}
            </button>
          </span>
          <span class="title">
            <NameEdit
              row={item}
              isCurrentUser={isCurrentUser}
            />
          </span>
          <span class="date">
            {formatDate(getItemDate(item))}
          </span>
          <span class="username" title={item.username || ''}>
            <a href="/#/profile/{item.user_id}">{item.username}</a>
          </span>
          <span class="name" title={item.display_name || ''}>
            {item.display_name || ''}
          </span>
          <span class="like">
            <button
              type="button"
              class="clear-button-styles like-btn"
              disabled={isLikeBusy}
              aria-pressed={isLikedByUser1}
              title={isLikedByUser1 ? 'Unlike as user1' : 'Like as user1'}
              aria-label={isLikedByUser1 ? 'Unlike as user1' : 'Like as user1'}
              on:click={() => toggleModeratorLike(item)}
            >
              <img
                src={isLikedByUser1
                  ? 'assets/SHB/svg/AW-icon-heart-full-red.svg'
                  : 'assets/SHB/svg/AW-icon-heart.svg'}
                alt={isLikedByUser1 ? 'Liked by user1' : 'Not liked by user1'}
              />
            </button>
          </span>
          <span class="status">
            <StatusComp
              row={item}
              moveToArt={moveToArt}
              isCurrentUser={isCurrentUser}
            />
          </span>
          <span class="download">
            <DownloadComp row={item} />
          </span>
          <span class="delete">
            <DeleteComp
              row={item}
              removeFromTrash={removeFromTrash}
              moveToTrash={moveToTrash}
              isCurrentUser={isCurrentUser}
            />
          </span>
        </div>
      {/each}
    </div>
  {/if}

    <div class="buttonbox">
      <button
        class="nav-btn"
        class:unactive="{!canGoBack}"
        disabled="{!canGoBack}"
        aria-label="Previous page"
        on:click="{() => {
          if (canGoBack) getArt('back');
        }}"
      >
        &lt;
      </button>
      {#each APP_TABS as tab (tab.id)}
        <button
          class:unactive="{SelectedApp !== tab.id}"
          on:click="{() => {
            handleChange(tab.id);
          }}"
        >
          {tab.label}
        </button>
      {/each}
      <button
        class="nav-btn"
        class:unactive="{!canGoNext}"
        disabled="{!canGoNext}"
        aria-label="Next page"
        on:click="{() => {
          if (canGoNext) getArt('next');
        }}"
      >
        &gt;
      </button>
    </div>
  </div>
  <button
    class="app-close"
    on:click="{() => {
      push('/');
    }}"
    aria-label="Close"
  >
    <img alt="Close" src="assets/SHB/svg/AW-icon-cross.svg" />
  </button>
</div>

<ModalDialog bind:showModal={showBulkModal}>
  <h2 slot="header">
    {#if bulkAction === 'delete'}
      ⚠️ DELETE {bulkTargetRows.length} ITEMS PERMANENTLY ⚠️
    {:else if bulkAction === 'restore'}
      Restore {bulkTargetRows.length} items?
    {:else}
      Move {bulkTargetRows.length} items to Trash?
    {/if}
  </h2>

  <div slot="dialogText" class="bulk-confirm-body">
    <p>
      {#if bulkAction === 'delete'}
        Are you sure you want to permanently delete
        <strong>{bulkTargetRows.length}</strong> selected
        {bulkTargetRows.length === 1 ? 'artwork' : 'artworks'}?
        This cannot be undone.
      {:else if bulkAction === 'restore'}
        Restore <strong>{bulkTargetRows.length}</strong> selected
        {bulkTargetRows.length === 1 ? 'artwork' : 'artworks'} from trash?
      {:else}
        Move <strong>{bulkTargetRows.length}</strong> selected
        {bulkTargetRows.length === 1 ? 'artwork' : 'artworks'} to the trash?
      {/if}
    </p>
    {#if bulkTargetRows.length > 0}
      <ul class="bulk-confirm-list">
        {#each bulkTargetRows.slice(0, 5) as row (rowId(row))}
          <li>
            {row.value?.displayname || row.key}
            {#if row.username}({row.username}){/if}
          </li>
        {/each}
        {#if bulkTargetRows.length > 5}
          <li class="bulk-confirm-more">
            ...and {bulkTargetRows.length - 5} more
          </li>
        {/if}
      </ul>
    {/if}
  </div>

  <button
    slot="actionButton"
    type="button"
    class="bulk-action-confirm"
    disabled={isBulkProcessing}
    on:click={executeBulkAction}
  >
    {#if bulkAction === 'delete'}
      <img
        class="bulk-action-icon"
        src="/assets/svg/icon/trashcan_red.svg"
        alt="Confirm permanent delete"
      />
    {:else if bulkAction === 'restore'}
      <img
        class="bulk-action-icon"
        src="/assets/SHB/svg/AW-icon-check.svg"
        alt="Confirm restore"
      />
    {:else}
      <img
        class="bulk-action-icon"
        src="/assets/SHB/svg/AW-icon-trashcan.svg"
        alt="Confirm move to trash"
      />
    {/if}
  </button>
</ModalDialog>

{#if inspectedItem}
  {@const inspectedIcon = getTypeIcon(inspectedItem.collection)}
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
  <div class="lightbox-backdrop" on:click|self={closeLightbox}>
    <div
      class="lightbox-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Artwork inspection"
    >
      <div class="lightbox-header">
        <div class="lightbox-meta">
          {#if inspectedIcon}
            <img
              class="lightbox-type-icon"
              src={inspectedIcon.src}
              alt={inspectedIcon.alt}
            />
          {/if}
          <div class="lightbox-titles">
            <h2>{inspectedItem.value?.displayname || inspectedItem.key || 'Untitled'}</h2>
            <p class="lightbox-sub">
              <a
                href="/#/profile/{inspectedItem.user_id}"
                on:click={closeLightbox}
              >
                {inspectedItem.username || inspectedItem.user_id}{#if inspectedItem.display_name}
                  ({inspectedItem.display_name}){/if}
              </a>
              <span class="lightbox-dot">&bull;</span>
              <span class="lightbox-collection">{inspectedItem.collection}</span>
              {#if getItemDate(inspectedItem)}
                <span class="lightbox-dot">&bull;</span>
                <span>{formatDate(getItemDate(inspectedItem))}</span>
              {/if}
            </p>
          </div>
        </div>
        <div class="lightbox-actions">
          <button
            type="button"
            class="clear-button-styles like-btn"
            disabled={likeBusyKeys.has(inspectedItem.key)}
            aria-pressed={likedByUser1Keys.has(inspectedItem.key)}
            title={likedByUser1Keys.has(inspectedItem.key) ? 'Unlike as user1' : 'Like as user1'}
            aria-label={likedByUser1Keys.has(inspectedItem.key) ? 'Unlike as user1' : 'Like as user1'}
            on:click={() => toggleModeratorLike(inspectedItem)}
          >
            <img
              src={likedByUser1Keys.has(inspectedItem.key)
                ? 'assets/SHB/svg/AW-icon-heart-full-red.svg'
                : 'assets/SHB/svg/AW-icon-heart.svg'}
              alt={likedByUser1Keys.has(inspectedItem.key) ? 'Liked by user1' : 'Not liked by user1'}
            />
          </button>
          <button
            type="button"
            class="lightbox-close"
            on:click={closeLightbox}
            aria-label="Close preview"
          >
            <img alt="Close" src="assets/SHB/svg/AW-icon-cross.svg" />
          </button>
        </div>
      </div>

      <div class="lightbox-stage">
        {#if inspectedLoading}
          <p class="lightbox-status">Loading full-size artwork...</p>
        {:else if inspectedError}
          <p class="lightbox-status lightbox-error">{inspectedError}</p>
        {:else if inspectedImageUrl}
          <div
            class="lightbox-viewport"
            class:multi-frame={isMultiFrame}
          >
            <img
              src={inspectedImageUrl}
              alt={inspectedItem.value?.displayname || 'Full-size artwork'}
              class:spritesheet={isMultiFrame}
              class:static-image={!isMultiFrame}
              class:hidden-until-loaded={!inspectedImageLoaded}
              style="--frame-count: {frameCount}; --current-frame: {currentFrame};"
              on:load={handleLightboxImageLoad}
              on:error={handleLightboxImageError}
            />
          </div>
        {/if}
      </div>

      {#if isMultiFrame && frameCount > 1}
        <div class="lightbox-controls">
          <button
            type="button"
            on:click={() => stepFrame(-1)}
            aria-label="Previous frame"
          >
            &lt;
          </button>
          <button
            type="button"
            on:click={togglePlayback}
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            on:click={() => stepFrame(1)}
            aria-label="Next frame"
          >
            &gt;
          </button>
          <span class="frame-indicator">
            Frame {currentFrame + 1} / {frameCount} ({STOPMOTION_FPS} fps)
          </span>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .box {
    max-height: calc(100vh - 120px);
    max-width: min(1240px, 95vw);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
    box-sizing: border-box;
  }

  .moderate-scroll {
    overflow-y: auto;
    overflow-x: auto;
    overscroll-behavior: contain;
    padding-right: 4px;
  }

  .art-list {
    width: 100%;
    border: 1px solid #ccc;
    border-radius: 4px;
    margin: 1rem 0;
  }

  .header {
    display: grid;
    grid-template-columns: 36px 44px 64px 180px 145px 120px 130px 60px 68px 76px 68px;
    padding: 0.5rem;
    background: #f5f5f5;
    font-weight: bold;
    border-bottom: 1px solid #ccc;
    gap: 0.5rem;
    align-items: center;
  }

  .header .center-col {
    text-align: center;
  }

  .header-sort-btn {
    background: transparent;
    color: inherit;
    font-weight: bold;
    padding: 0;
    margin: 0;
    border: none;
    border-radius: 0;
    text-align: left;
    cursor: pointer;
  }

  .header-sort-btn:hover {
    text-decoration: underline;
  }

  .art-row {
    display: grid;
    grid-template-columns: 36px 44px 64px 180px 145px 120px 130px 60px 68px 76px 68px;
    padding: 0.35rem 0.5rem;
    border-bottom: 1px solid #eee;
    gap: 0.5rem;
    align-items: center;
  }

  .type-icon,
  .like,
  .status,
  .download,
  .delete {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  button.like-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    background-color: transparent;
    border: none;
    padding: 0;
  }

  button.like-btn:not(:disabled):active,
  button.like-btn:focus {
    background-color: transparent;
  }

  .name {
    color: #555;
  }

  .like-btn img {
    width: 26px;
    height: 26px;
    display: block;
  }

  .like-btn:disabled {
    opacity: 0.5;
    cursor: wait;
  }

  .sort-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.5rem 0;
  }

  .sort-label {
    font-size: 0.9rem;
    font-weight: 600;
    color: #555;
  }

  .sort-btn {
    padding: 0.35rem 0.85rem;
    font-size: 0.85rem;
    margin: 0;
  }

  .sort-dir-btn {
    background-color: #f3ebff;
    color: #7300ed;
    border: 1px solid #7300ed;
  }

  .art-row:hover {
    background: #f9f9f9;
  }

  .art-row.selected {
    background: #f3ebff;
  }

  .select-col {
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: visible;
  }

  .row-checkbox {
    width: 18px;
    height: 18px;
    margin: 0;
    cursor: pointer;
    accent-color: #7300ed;
  }

  .bulk-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.6rem;
    padding: 0.6rem 0.85rem;
    margin: 0.5rem 0;
    background: #f3ebff;
    border: 2px solid #7300ed;
    border-radius: 10px;
  }

  .bulk-count {
    font-weight: bold;
    color: #3d007a;
    margin-right: 0.25rem;
  }

  .bulk-btn {
    padding: 0.4rem 0.9rem;
    border: none;
    border-radius: 20px;
    color: #fff;
    font-weight: 600;
    cursor: pointer;
  }

  .bulk-btn.bulk-danger {
    background-color: #d32f2f;
  }

  .bulk-btn.bulk-secondary {
    background-color: #666;
  }

  .bulk-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .bulk-confirm-body {
    margin: 0.5rem 0 1.25rem;
    color: #333;
  }

  .bulk-confirm-body p {
    margin: 0 0 0.5rem;
    line-height: 1.4;
  }

  .bulk-confirm-list {
    margin: 0.25rem 0 0;
    padding-left: 1.25rem;
    max-height: 140px;
    overflow-y: auto;
    font-size: 0.9rem;
    color: #555;
  }

  .bulk-confirm-more {
    list-style: none;
    margin-left: -1.25rem;
    font-style: italic;
  }

  .bulk-action-confirm {
    background-color: white;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .bulk-action-icon {
    width: 7rem;
    height: 7rem;
    border-radius: 50%;
  }

  .preview-btn {
    position: relative;
    padding: 0;
    margin: 0;
    border: 1px solid #e5e5e5;
    background: #fafafa;
    cursor: zoom-in;
    display: block;
    width: 64px;
    height: 64px;
    overflow: hidden;
    border-radius: 4px;
  }

  .preview-btn:hover {
    opacity: 0.85;
    outline: 2px solid #7300ed;
  }

  .preview-btn img {
    width: 64px;
    height: 64px;
    object-fit: cover;
    object-position: center;
    display: block;
  }

  .preview-btn img.animated-spritesheet {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    width: calc(100% * var(--frame-count, 1));
    max-width: none;
    object-fit: fill;
    transform: translateX(
      calc(-100% * var(--current-frame, 0) / var(--frame-count, 1))
    );
  }

  .type-icon img {
    width: 24px;
    height: 24px;
    display: block;
  }

  .art-row span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  button {
    background-color: #7300ed;
  }

  .app-close {
    position: absolute;
    right: 15px;
    top: 15px;
    z-index: 13;
    box-shadow: 5px 5px 0px #7300ed;
    cursor: pointer;
    padding: 0;
    margin: 0;
    border-radius: 50%;
    width: 40px;
    height: 40px;
  }

  .app-close > img {
    width: 40px;
  }

  @media only screen and (max-width: 640px) {
    .app-close {
      top: unset;
      bottom: 120px;
    }
  }

  .buttonbox {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 0.5rem;
    margin: 1rem 0;
  }

  .pagination-row {
    display: flex;
    flex-direction: row;
    justify-content: center;
    align-items: center;
    gap: 0.5rem;
    margin: 0.75rem 0 1.25rem;
  }

  .buttonbox button,
  .pagination-row button {
    margin: 0;
  }

  button.nav-btn {
    width: 38px;
    height: 38px;
    padding: 0;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  button.unactive {
    background-color: #e0e0e0;
    color: #555;
  }

  button.unactive:disabled {
    background-color: #e0e0e0;
    color: #999;
    cursor: not-allowed;
  }

  .lightbox-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
  }

  .lightbox-modal {
    background: #fff;
    border-radius: 10px;
    max-width: min(600px, 95vw);
    max-height: 92vh;
    width: auto;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.35);
  }

  .lightbox-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid #e5e5e5;
  }

  .lightbox-meta {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
  }

  .lightbox-type-icon {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
  }

  .lightbox-titles {
    min-width: 0;
  }

  .lightbox-titles h2 {
    margin: 0;
    font-size: 1.05rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .lightbox-sub {
    margin: 0.15rem 0 0;
    font-size: 0.85rem;
    color: #555;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .lightbox-collection {
    text-transform: capitalize;
  }

  .lightbox-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  .lightbox-close {
    padding: 0;
    margin: 0;
    border-radius: 50%;
    width: 34px;
    height: 34px;
    flex-shrink: 0;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .lightbox-close img {
    width: 34px;
    height: 34px;
  }

  .lightbox-stage {
    padding: 1rem;
    background: #f5f5f5;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: min(320px, 80vw);
    min-height: 240px;
  }

  .lightbox-status {
    margin: 0;
    color: #444;
    font-size: 0.95rem;
  }

  .lightbox-error {
    color: #c00;
  }

  .lightbox-viewport {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .lightbox-viewport.multi-frame {
    width: min(512px, 80vw);
    aspect-ratio: 1 / 1;
    overflow: hidden;
    background: #fff;
    border-radius: 4px;
  }

  .lightbox-viewport img.hidden-until-loaded {
    opacity: 0;
  }

  .lightbox-viewport img.static-image {
    display: block;
    max-width: min(512px, 85vw);
    max-height: 65vh;
    width: auto;
    height: auto;
    object-fit: contain;
    background: #fff;
    border-radius: 4px;
  }

  .lightbox-viewport img.spritesheet {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    width: calc(100% * var(--frame-count, 1));
    max-width: none;
    object-fit: fill;
    transform: translateX(
      calc(-100% * var(--current-frame, 0) / var(--frame-count, 1))
    );
  }

  .lightbox-controls {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    border-top: 1px solid #e5e5e5;
    background: #fff;
  }

  .lightbox-controls button {
    padding: 0.35rem 0.75rem;
    color: #fff;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-weight: 600;
  }

  .frame-indicator {
    margin-left: 0.5rem;
    font-size: 0.9rem;
    color: #333;
    font-variant-numeric: tabular-nums;
  }
</style>
