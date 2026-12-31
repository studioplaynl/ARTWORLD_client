<script>
  import { onDestroy, tick } from 'svelte';
  import { parse } from 'qs';
  import { querystring, loc } from 'svelte-spa-router';
  import Drawing from '../apps/DrawingApp.svelte';
  import Stopmotion from '../apps/StopMotionApp.svelte';
  import Mariosound from '../apps/MarioSequencer.svelte';
  import { CurrentApp, Profile, Error } from '../../session';
  import { AvatarsStore, myHome, useArtworksStore } from '../../storage';
  import ManageSession from '../game/ManageSession';
  import { dlog } from '../../helpers/debugLog';
  import {
    getAccount,
    getObject,
    setLoader,
    getFile,
    getRandomName,
    uploadImage,
    setHome,
    setAvatar,
    getDateAndTimeFormatted,
    updateObject,
  } from '../../helpers/nakamaHelpers';
  import Navigation from '../game/helpers/Navigation';
  import { PERMISSION_READ_PUBLIC, isLoaderApp } from '../../constants';
  import AppContainer from './AppContainer.svelte';
  import Preview from '../apps/Preview.svelte';
  
  /**
   * - Check userId === $Profile.userId : edit; preview only
   * /drawing?userId=UUID&key=KEY ---> Object met oa URL
   * /house?userId=UUID&key=KEY
   * /avatar?userId=UUID&key=KEY
   * /stopmotion?userId=UUID&key=KEY
   * /sound?userId=UUID&key=KEY
   */

  // for saving the stopmotion data in a promise
  let drawing;
  let parsedQuery = {};

  $: userIsOwner =
    $Profile !== null &&
    isValidQuery(parsedQuery) &&
    $Profile.id === parsedQuery.userId;

  // Object containing info about the current file
  // Loaded from the server..
  export let currentFile = {
    loaded: false,
  };

  let displayName = ''; // synced with drawing app; to be able to edit and store the name

  // Object containing the current Apps rendered data (whatever needs saving)
  let data = null; // synced with drawing app
  let changes = 0; // synced with drawing app
  let isSaving = false;

  // keep the displayName updated in currentFile, always up to date for saving etc
  $: {
    currentFile.displayName = displayName;
  }

  /** Register async auto-save hook so Browser Back / AdminMenu navigation saves before unmounting */
  async function handleBeforeLeaveApp() {
    if (isSaving) return;

    if ($CurrentApp === 'avatar' && ManageSession.userProfile?.id) {
      getAccount(ManageSession.userProfile.id);
    }

    if (changes > 0 && drawing?.saveHandler) {
      await saveData(false);
    } else if (changes < 1 && currentFile.loaded && userIsOwner) {
      await saveData(false);
    }

    currentFile = { loaded: false };
    data = null;
    changes = 0;
  }

  Navigation.registerBeforeLeaveApp(handleBeforeLeaveApp);

  /** Subscribe to 'loc', as changes to location AND querystring should trigger this evaluation */
  const unsubscribe = loc.subscribe(async () => {
    // We need to wait a tick, as sometimes querystring and locations dont match yet
    await tick();

    // Update the parsedQuery (used in various places)
    parsedQuery = parse($querystring);
    if (
      isValidLoaderApp($CurrentApp) && // Dont run on the game
      isValidQuery(parsedQuery) // AND when the query is valid (to open an existing file)
    ) {
      loadFile();
    } else if (isValidLoaderApp($CurrentApp)) {
      newFile();
    }
  });

  /** App may be loaded if it is a real AppLoader art app */
  function isValidLoaderApp(appName) {
    return isLoaderApp(appName);
  }

  /** Query is valid if it contains both userId & key */
  function isValidQuery(query) {
    return 'userId' in query && 'key' in query;
  }

  onDestroy(() => {
    unsubscribe();
    Navigation.registerBeforeLeaveApp(null);
  });

  /** Close the app, and send user to previous location OR default game scene */
  async function closeApp() {
    if ($CurrentApp === 'avatar' && ManageSession.userProfile?.id) {
      getAccount(ManageSession.userProfile.id);
    }

    // Reset local variables before navigating so beforeLeaveApp is a no-op
    currentFile = { loaded: false };
    data = null;
    changes = 0;

    Navigation.closeApp();
  }

  /** Save the current data to the appropriate targets
   * @param {boolean} andClose Should the AppContainer close afterwards?
   */
  async function saveData(andClose) {
    if (isSaving) return;

    if (changes < 1) {
      if (currentFile.loaded && userIsOwner) {
        setLoader(true);
        try {
          const tempValue = {
            displayname: displayName,
            url: currentFile.awsUrl,
            version: '0',
          };
          const userID = currentFile.userId;
          await updateObject(
            currentFile.type,
            currentFile.key,
            tempValue,
            currentFile.status,
            userID,
          );
          dlog('saved object metadata only:', currentFile.type, currentFile.key);
        } catch (error) {
          Error.set(error);
        } finally {
          setLoader(false);
        }
      } else {
        dlog('no changes saved');
      }

      if (andClose) {
        closeApp();
      }
      return;
    }

    if (!drawing?.saveHandler) {
      if (andClose) closeApp();
      return;
    }

    isSaving = true;
    setLoader(true);

    try {
      // save as a new file when having edited Avatar or House
      if ($CurrentApp === 'avatar' || $CurrentApp === 'house') {
        if (currentFile.new === false) {
          currentFile.key = `${getDateAndTimeFormatted()}_${displayName}`;
          currentFile.new = true;
        }
      }

      // create the data to save
      await drawing.saveHandler();
      dlog('currentFile.status', currentFile.status);

      const blobData = dataURItoBlob(data);
      const url = await uploadImage(
        currentFile.key,
        currentFile.type,
        blobData,
        currentFile.status,
        0,
        currentFile.displayName,
      );
      currentFile.uploadUrl = url;

      // Await post-save hooks so UI/home/avatar stores stay in sync
      try {
        if (currentFile.new && currentFile.type === 'house') {
          await setHome(url);
          await myHome.create(url);
        } else if (currentFile.new && currentFile.type === 'avatar') {
          await setAvatar(url);
          await AvatarsStore.loadAvatars();
        } else if (currentFile.type !== 'avatar' && currentFile.type !== 'house') {
          const store = useArtworksStore(currentFile.type);
          await store.loadArtworks($Profile.id);
        }
      } catch (postSaveErr) {
        dlog('post-save hook error:', postSaveErr);
      }

      dlog('artwork saved:', currentFile);
      changes = 0;
      data = null;
    } catch (error) {
      dlog('Upload ERROR:', error);
      Error.set(error);
      return;
    } finally {
      isSaving = false;
      setLoader(false);
    }

    if (andClose) {
      closeApp();
    }
  }

  async function newFile() {
    changes = 0;
    data = null;
    const saveToCollection = $CurrentApp;
    displayName = await getRandomName();
    const tempKey = await getDateAndTimeFormatted();
    currentFile = {
      userId: $Profile.id,
      loaded: false,
      new: true,
      displayName,
      key: `${tempKey}_${displayName}`,
      type: saveToCollection,
      status: PERMISSION_READ_PUBLIC,
    };
  }

  async function loadFile() {
    changes = 0;
    data = null;
    currentFile.loaded = false;

    const userId = parsedQuery?.userId ?? null;
    const key = parsedQuery?.key ?? null;
    const loadFromCollection = $CurrentApp;

    currentFile = await getFileInformation(loadFromCollection, userId, key);
    dlog('currentFile loaded: ', currentFile);
  }

  // Utility functions
  /** Load file information from server and return object with */
  async function getFileInformation(collectionName, userId, key) {
    if (userId && key) {
      try {
        const loadingObject = await getObject(collectionName, key, userId);

        // TODO: Het kan zijn dat een object leeg terugkomt. Dan staan wellicht de permissies fout.

        if (loadingObject) {
          // dlog('loadingObject', loadingObject);
          const file = await getFile(loadingObject.value.url);
          // dlog('loadingObject', loadingObject);
          // set the displayName, so it can also be changed in the Drawing app
          displayName = loadingObject.value.displayname;
          dlog(
            'loadingObject.permission_read: ',
            loadingObject.permission_read,
          );
          return {
            key,
            userId,
            loaded: true,
            new: false,
            displayName: loadingObject.value.displayname,
            type: loadingObject.collection,
            // status: loadingObject.permission_read === PERMISSION_READ_PUBLIC,
            status: loadingObject.permission_read,
            url: file,
            awsUrl: loadingObject.value.url,
            frames: 1,
          };
        }
      } catch (error) {
        dlog('error', error);
        return {
          key,
          userId,
          loaded: false,
          new: false,
        };
      }
    }

    return {
      loaded: false,
      new: false,
    };
  }

  async function saveToFile() {
    if ($CurrentApp === 'stopmotion' || $CurrentApp === 'avatar' || $CurrentApp === 'animalchallenge') {
      await drawing.saveHandler();
      downloadImage();
    } else if ($CurrentApp === 'drawing' || $CurrentApp === 'house' || $CurrentApp === 'flowerchallenge') {
      downloadImage();
    }
  }

  function downloadImage() {
    const filename = `${$Profile.username}_${currentFile.key}.png`;
    const a = document.createElement('a');
    a.download = filename;
    a.href = data;
    document.body.appendChild(a);
    a.click();
  }

  function dataURItoBlob(dataURI) {
    // const binary = Buffer.from(dataURI.split(',')[1], 'base64');
    const binary = atob(dataURI.split(',')[1]);
    const array = [];
    for (let i = 0; i < binary.length; i++) {
      array.push(binary.charCodeAt(i));
    }
    return new Blob([new Uint8Array(array)], { type: 'image/png' });
  }
  async function clearCanvas() {
    drawing.clearCanvas();
  }
</script>

<AppContainer
  open="{$CurrentApp !== null && isLoaderApp($CurrentApp)}"
  on:close="{() => saveData(true)}"
  on:saveToFile="{() => saveToFile()}"
  on:clearCanvasBegin="{() => clearCanvas()}"
  {changes}
>
  {#if (userIsOwner && currentFile.loaded) || currentFile.new}
    {#if $CurrentApp === 'drawing' || $CurrentApp === 'house' || $CurrentApp === 'flowerchallenge'}
      <Drawing
        file="{currentFile}"
        bind:data="{data}"
        bind:changes="{changes}"
        bind:displayName="{displayName}"
        bind:this="{drawing}"
        on:save="{saveData}"
      />
    {:else if $CurrentApp === 'stopmotion' || $CurrentApp === 'avatar' || $CurrentApp === 'animalchallenge'}
      <Stopmotion
        file="{currentFile}"
        bind:data="{data}"
        bind:changes="{changes}"
        bind:displayName="{displayName}"
        bind:drawing="{drawing}"
        on:save="{saveData}"
      />
    {:else if $CurrentApp === 'mariosound'}
      <Mariosound />
    {/if}
    <!-- if the file is loaded but the player is not the owner then we see a big preview -->
  {:else if currentFile.loaded}
    <Preview file="{currentFile}" />
  {/if}
</AppContainer>
