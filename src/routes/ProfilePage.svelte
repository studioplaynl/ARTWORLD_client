<script>
// @ts-nocheck

  /**
 * @file ProfilePage.svelte
 * @author Lindsey, Maarten
 *
 *  What is this file for?
 *  ======================
 *  ProfilePage.svelte displays to the user:
 *  in the items bar, more specifically the ProfilePage.svelte page
 *  username, AvatarSelector.svelte (edit avatar), HomeSelector.svelte (edit home image), list of artworks
 *
 *  The over all structure is:
 *  ItemsBar.svelte > click avatar icon > unfolds left side of itemsBar
 *  click avatar icon again > unfolds right side of itemsBar with:
 *  username, AvatarSelector.svelte (edit avatar), HomeSelector.svelte (edit home image), list of artworks
 */
  import { ArtworksStore, AvatarsStore } from '../storage';
  import {
    getAccount,
    convertImage,
    getObject,
    setDisplayName,
  } from '../helpers/nakamaHelpers';

  import { Session, Profile } from '../session';
  import { dlog } from '../helpers/debugLog';

  // import IconRenderer from './components/IconRenderer.svelte';
  import StatusComp from './components/VisibilityToggle.svelte';
  import DeleteComp from './components/DeleteButton.svelte';
  import PostSend from './components/PostSend.svelte';
  import AvatarSelector from './components/AvatarSelector.svelte';
  import ArtworkLoader from './components/ArtworkLoader.svelte';
  import HomeSelector from './components/HomeSelector.svelte';
  import {
    OBJECT_STATE_IN_TRASH,
    OBJECT_STATE_REGULAR,
    OBJECT_STATE_UNDEFINED,
  } from '../constants';
  import APP_VERSION from '../version_dev';
  import { hasSpecialCharacter, removeSpecialCharacters } from '../validations';

  export let params = {};
  export let userID = null;
  let avatar = '';
  let house = '';

  let loader = true;
  let useraccount = null;
  let username = '';
  let prevUserName = '';
  let id = null;
  let CurrentUser = false;
  let usernameEditable = false;
  let usernameIsEditting = false;
  let store = ArtworksStore;
  let activeRequestId = 0;

  $: sessionUserId = $Session?.user_id || null;
  $: targetProfileId = params?.user || userID || null;
  $: isAdminOrModerator =
    $Profile?.meta?.Role === 'admin' || $Profile?.meta?.Role === 'moderator';
  $: canManageProfileArt = CurrentUser || isAdminOrModerator;

  // remove forbidden characters from username reactively
  $: if (hasSpecialCharacter(username)) {
    username = removeSpecialCharacters(username);
  }

  // ART that is not in trash
  $: filteredArt = $ArtworksStore.filter(
    (el) =>
      // eslint-disable-next-line implicit-arrow-linebreak
      el.value.status === OBJECT_STATE_REGULAR ||
      el.value.status === OBJECT_STATE_UNDEFINED,
  );

  // ART that is in trash
  $: deletedArt = $ArtworksStore.filter(
    (el) => el.value.status === OBJECT_STATE_IN_TRASH,
  );

  function isCurrentUser() {
    return CurrentUser;
  }

  async function loadArtworks(targetId) {
    const adminOrMod =
      $Profile?.meta?.Role === 'admin' || $Profile?.meta?.Role === 'moderator';
    if (adminOrMod) {
      dlog('$Profile.meta.Role: ', $Profile?.meta?.Role);
      await ArtworksStore.loadArtworks(targetId);
    } else {
      await ArtworksStore.loadArtworks(targetId, 100);
    }
    store = ArtworksStore;
  }

  async function loadAvatars(targetId) {
    const adminOrMod =
      $Profile?.meta?.Role === 'admin' || $Profile?.meta?.Role === 'moderator';
    if (adminOrMod) {
      await AvatarsStore.loadAvatars(targetId);
    } else {
      await AvatarsStore.loadAvatars(targetId, 100);
    }
  }

  async function getUser(requestedUserId, currentSessionUserId) {
    const requestId = ++activeRequestId;
    loader = true;

    // Reset previous user's state immediately so switching profiles never shows stale data
    ArtworksStore.set([]);
    useraccount = null;
    avatar = '';
    house = '';
    username = '';
    prevUserName = '';
    usernameEditable = false;
    usernameIsEditting = false;
    store = ArtworksStore;

    const viewingOtherUser =
      Boolean(requestedUserId) && requestedUserId !== currentSessionUserId;
    CurrentUser = !viewingOtherUser;
    id = viewingOtherUser ? requestedUserId : currentSessionUserId;

    try {
      if (viewingOtherUser) {
        useraccount = await getAccount(id);
        if (requestId !== activeRequestId) return;

        avatar = useraccount?.url || '';

        const targetAzc =
          useraccount?.meta?.Azc || useraccount?.meta?.azc || 'GreenSquare';
        let houseObj = null;
        try {
          houseObj = await getObject('home', targetAzc, id);
        } catch (err) {
          dlog(err); // TypeError: failed to fetch
        }
        if (requestId !== activeRequestId) return;

        if (houseObj?.value?.url) {
          house = await convertImage(houseObj.value.url, '150', '150');
        } else {
          house = '';
        }
        if (requestId !== activeRequestId) return;
      } else {
        useraccount = await getAccount();
        if (requestId !== activeRequestId) return;
      }

      // Check if the user has a display_name; only the logged-in user can set their own display_name
      if (useraccount?.display_name && useraccount.display_name !== '') {
        usernameEditable = false;
        username = useraccount.display_name;
      } else {
        usernameEditable = CurrentUser;
        username = useraccount?.username || '';
      }
      // prevUserName to be able to cancel the edit of the username
      prevUserName = username;

      const tasks = [loadArtworks(id)];
      if (CurrentUser) {
        tasks.push(loadAvatars(id));
      }
      await Promise.all(tasks);
    } catch (err) {
      dlog('Error loading profile:', err);
    } finally {
      if (requestId === activeRequestId) {
        loader = false;
      }
    }
  }

  $: if (sessionUserId) {
    getUser(targetProfileId, sessionUserId);
  }

  // loadArtworks();

  // function goTo(evt) {
  //   if (evt.detail.key === 'voorbeeld' && evt.detail.row.value) {
  //     push(
  //       `/${evt.detail.row.collection}?userId=${evt.detail.row.user_id}&key=${evt.detail.row.key}`,
  //     );
  //   }
  // }
</script>

{#if !loader}
  <main>
    <div class="profilePageContainer">

      <!-- user name, avatar picker, house picker -->
      <div class="profilePage-top">
        <br />
        <br />
        <!-- username that can be edited if it has not been set before -->
        {#if CurrentUser && usernameEditable && !usernameIsEditting}
        <!-- the username is editable: show pen icon on the right -->
          <div class="usernameEditable">
            <div class="userName">
              <h2>{username}</h2>
            </div>
            <button
              type="button"
              class="icon-button"
              aria-label="Edit display name"
              on:click="{() => {
                usernameIsEditting = true;
              }}"
            >
              <img
                alt="edit display name"
                class="icon"
                src="/assets/SHB/svg/AW-icon-pen.svg"
              />
            </button>
          </div> <!-- end div class='usernameEditable' -->

          {:else if CurrentUser && usernameEditable && usernameIsEditting}
          <!-- the pen icon is pressed: user can change display_name -->
          <div class="usernameEditable">
            <div class="userName">
              <!-- <h1>{username}</h1> -->
              <input type="text" bind:value="{username}" />
            </div>

            <button
              type="button"
              class="icon-button"
              aria-label="Save display name"
              on:click="{() => {
                if (!CurrentUser) return;
                setDisplayName(username);
                usernameIsEditting = false;
                usernameEditable = false;
              }}"
            >
              <img
                alt="save display name"
                class="icon"
                src="/assets/SHB/svg/AW-icon-check.svg"
              />
            </button>

            <button
              type="button"
              class="icon-button"
              aria-label="Cancel edit display name"
              on:click="{() => {
                username = prevUserName;
                usernameIsEditting = false;
              }}"
            >
              <img
                alt="cancel edit display name"
                class="icon"
                src="/assets/SHB/svg/AW-icon-trash.svg"
              />
            </button>
          </div> <!-- end div class='usernameEditable' -->

        {:else}
          <h1>{username}</h1>
        {/if}
      <br />

<!-- avatar picker, house picker -->
        {#if CurrentUser}
          <span class="splitter"></span>
          <br />
          <AvatarSelector showHistory="{true}" />
          <span class="splitter"></span>
          <br />
          <HomeSelector />
        {:else}
          <span class="splitter"></span>
          {#if avatar}
            <img src="{avatar}" alt="avatar" />
          {/if}
          <span class="splitter"></span>
          {#if house}
            <img src="{house}" alt="house" />
          {/if}
        {/if}
      </div>

<!-- list of artworks, and trash can -->
      <div class="profilePage-bottom">
        <!-- Regular artworks -->
        <div class="artworks-container">
          {#each filteredArt as artwork (`${artwork.collection}-${artwork.key}`)}
            <div class="artwork-row">
              <ArtworkLoader
                row={artwork}
                artClickable={true}
              />
              
              <div class="artwork-actions">
                <PostSend row={artwork} />
                <StatusComp row={artwork} store={store} isCurrentUser={isCurrentUser} />
                <DeleteComp row={artwork} store={store} isCurrentUser={isCurrentUser} />
              </div>
            </div>
          {/each}
        </div>

        <!-- Deleted artworks -->
        {#if canManageProfileArt && deletedArt.length}
          <div class="trash-section">
            <img
              class="icon"
              src="assets/SHB/svg/AW-icon-trashcan.svg"
              alt="Trash can"
            />
            
            <div class="artworks-container deleted">
              {#each deletedArt as artwork (`${artwork.collection}-${artwork.key}`)}
                <div class="artwork-row">
                  <ArtworkLoader
                    row={artwork}
                    artClickable={true}
                  />
                  
                  <div class="artwork-actions">
                    <PostSend row={artwork} />
                    <StatusComp row={artwork} store={store} isCurrentUser={isCurrentUser} />
                    <DeleteComp row={artwork} store={store} isCurrentUser={isCurrentUser} />
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        <p>{APP_VERSION}</p>
      </div>
    </div>
  </main>
{:else}
  <div class="lds-dual-ring"></div>
{/if}

<style>
  .usernameEditable {
    display: flex;
    flex-direction: row;
    flex-wrap: nowrap;
    align-content: space-between;
    justify-content: space-between;
    align-items: center;
  }

  /* .userName{ */
    /* float: right; */
  /* } */

  .icon {
    max-width: 4rem;
    height: 4rem;
    float: left;
    margin-left: 0.3em;
    /* margin-top: 5px; */
  }

  .icon-button {
    background: transparent;
    border: none;
    padding: 0;
    margin: 0;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
  }

  :global(.deletedTable tbody tr) {
    opacity: 1;
    position: relative;
  }

  /* line across deleted item in trash */
  /* :global(.deletedTable tbody tr:after) {
    content: '';
    position: absolute;
    bottom: 50%;
    height: 2px;
    left: 0;
    right: 0;
    opacity: 1;
    background-color: gray;
  } */

  .profilePage-bottom {
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }

  .artworks-container {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .artwork-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.5rem;
  }

  .artwork-actions {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .trash-section {
    margin-top: 2rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .trash-section .icon {
    max-width: 4rem;
    height: 4rem;
    align-self: flex-start;
  }

  .deleted .artwork-row {
    border: 2px solid #ffcdd2;
    border-radius: 10px;
  }

  .profilePage-top {
    margin: 0 auto;
    display: flex;
    width: max-content;
    align-items: center;
    justify-content: space-evenly;
    text-align: center;
    flex-direction: column;
  }

  /* loader */
  .lds-dual-ring {
    width: 70px;
    height: 70px;
    position: relative;
    top: 40%;
  }
  .lds-dual-ring:after {
    content: ' ';
    display: block;
    width: 40px;
    height: 40px;
    margin: 8px;
    border-radius: 50%;
    border: 6px solid #7300ed;
    border-color: #7300ed transparent #7300ed transparent;
    animation: lds-dual-ring 1.2s linear infinite;
  }
  @keyframes lds-dual-ring {
    0% {
      transform: rotate(0deg);
    }
    100% {
      transform: rotate(360deg);
    }
  }

  .splitter {
    background-color: #7300eb;
    width: 100%;
    height: 2px;
  }
</style>
