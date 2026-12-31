<script>
  import { location } from 'svelte-spa-router';
  import { onMount } from 'svelte';
  import { CanGoBack, PlayerLocation } from '../game/playerState';
  import { DEFAULT_APP, DEFAULT_SCENE, SCENE_INFO } from '../../constants';
  import { getAccount, getObject, convertImage } from '../../helpers/nakamaHelpers';
  import { findParentScenes } from '../game/helpers/UrlHelpers';
  import Navigation from '../game/helpers/Navigation';
  import { CurrentApp } from '../../session';
  import ArtworkLoader from './ArtworkLoader.svelte';

  let currentLocation = '';
  let userInfo = null;
  let homeImageUrl = '';
  let avatarUrl = '';
  let parentScenes = [];
  let addressbookEntries = [];
  let showAddressbook = false;
  let addressbookContainer;

  function handleClickOutside(event) {
    if (addressbookContainer && !addressbookContainer.contains(event.target) && showAddressbook) {
      showAddressbook = false;
    }
  }

  const updatePillPosition = () => {
    const topbar = document.querySelector('.topbar');
    if (!topbar) return;
    const allPills = document.querySelectorAll('.pill-button, .pill-text, .pill-container');

    if (allPills.length === 0) {
      topbar.classList.add('no-pills');
    } else {
      topbar.classList.remove('no-pills');
    }

    const lastPill = allPills[allPills.length - 1];
    if (lastPill) {
      const position = (lastPill.offsetLeft / topbar.offsetWidth) * 100;
      topbar.style.setProperty('--last-pill-position', `${position}%`);
    }
  };

  $: isGameRoute = $location === '/' || $location === '/game' || $location === '';
  $: visible = Boolean($CurrentApp === DEFAULT_APP && isGameRoute);

  onMount(async () => {
    PlayerLocation.subscribe(async (value) => {
      console.log('PlayerLocation value:', value);
      currentLocation = value;

      if (currentLocation.scene === 'DefaultUserHome' && currentLocation.house) {
        try {
          // Get the house owner's info to find their Azc
          userInfo = await getAccount(currentLocation.house);
          
          // Handle both Azc and azc cases, including when meta might be undefined
          let userAzc = 'GreenSquare';  // Default value
          if (userInfo && userInfo.meta) {
            if (userInfo.meta.Azc) {
              userAzc = userInfo.meta.Azc;
            } else if (userInfo.meta.azc) {
              userAzc = userInfo.meta.azc;
            } else {
            }
          } else {
          }
          
          // Set parent scenes: [Azc]
          parentScenes = [userAzc];
          currentLocation = { scene: value.scene, house: value.house };

          if (userInfo && userInfo.url) {
            avatarUrl = userInfo.url;
          }

          // Fetch home thumbnail using exact Azc key (with legacy stripped-Wereld fallback)
          let userHouseObject = null;
          try {
            userHouseObject = await getObject('home', userAzc, userInfo.id);
          } catch (err) {
            const fallbackKey = userAzc.replace('Wereld', '');
            if (fallbackKey !== userAzc) {
              userHouseObject = await getObject('home', fallbackKey, userInfo.id);
            }
          }

          if (userHouseObject && userHouseObject.value) {
            homeImageUrl = await convertImage(userHouseObject.value.url, '50', '50');
          }
        } catch (error) {
          console.error('Error getting house owner info:', error, {
            house: currentLocation.house,
          });
          currentLocation = { house: value.house };
        }
      } else {
        // Handle regular scenes (non-DefaultUserHome)
        const allParentScenes = findParentScenes(currentLocation.scene, SCENE_INFO);
        if (allParentScenes.length > 0) {
          parentScenes = allParentScenes.filter(scene => scene !== 'Artworld');
          currentLocation = {scene: value.scene};
        } else if (currentLocation.scene === DEFAULT_SCENE) {
          currentLocation = {scene: value.scene};
        }
      }

      // Add scene to addressbook if applicable
      // addToAddressbook();
    });

    // Initial measurements
    setTimeout(updatePillPosition, 0);
    setTimeout(updatePillPosition, 100);
    setTimeout(updatePillPosition, 500);

    // Update on resize
    window.addEventListener('resize', updatePillPosition);

    // Cleanup
    return () => {
      window.removeEventListener('resize', updatePillPosition);
    };
  });

  // Add more reactive triggers
  $: if (parentScenes) {
    setTimeout(updatePillPosition, 0);
  }

  $: if (currentLocation) {
    setTimeout(updatePillPosition, 0);
  }

  //! addressbook
  // onDestroy(() => {
  //   // Clean up click listener
  //   document.removeEventListener('click', handleClickOutside);
  // });

  /** We send the player to the middle of artworld so there is a fixed orientation point
  //  We set the Position after the Location
  //  when we set the position we force the urlparser to do a replace on the history and url,
  //  with PlayerUpdate.set({ forceHistoryReplace: false });
  */
  function goHome() {
    parentScenes = [];
    Navigation.navigateToWorld(DEFAULT_SCENE, { x: 0, y: 0 });
  }

  function goBack() {
    Navigation.goBack();
  }

  async function goToScene(scene) {
    if (currentLocation.scene === 'DefaultUserHome' && currentLocation.house) {
      await Navigation.goToUserHouseExterior(currentLocation.house);
    } else {
      Navigation.navigateToWorld(scene);
    }
  }

  function findSceneDisplayName(sceneName) {
    // First check root level
    if (SCENE_INFO.find(s => s.scene === sceneName)?.displayName) {
      return SCENE_INFO.find(s => s.scene === sceneName).displayName;
    }
    
    // Then check children
    const artworld = SCENE_INFO.find(s => s.scene === 'Artworld');
    if (artworld?.children) {
      const child = artworld.children.find(c => c.scene === sceneName);
      return child?.displayName;
    }
    
    return null;
  }

  function findScenePortalImage(sceneName) {
    // First check root level
    if (SCENE_INFO.find(s => s.scene === sceneName)?.locationImage) {
      return SCENE_INFO.find(s => s.scene === sceneName).locationImage;
    }
    
    // Then check children
    const artworld = SCENE_INFO.find(s => s.scene === 'Artworld');
    if (artworld?.children) {
      const child = artworld.children.find(c => c.scene === sceneName);
      return child?.locationImage;
    }
    
    return null;
  }

  //! async function addToAddressbook() {
  //   console.log('Attempting to add scene to addressbook:', currentLocation.scene);
    
  //   if (currentLocation.scene !== 'DefaultUserHome' && 
  //       currentLocation.scene !== DEFAULT_SCENE && 
  //       currentLocation.scene !== 'undefined') {
  //     const sceneInfo = {
  //       scene: currentLocation.scene,
  //       displayName: findSceneDisplayName(currentLocation.scene),
  //       portalImage: findScenePortalImage(currentLocation.scene)
  //     };
      
  //     console.log('Adding scene info to addressbook:', sceneInfo);
  //     // Use the scene name as the key
  //     Addressbook.create(currentLocation.scene, sceneInfo);
  //   }
  // }

  // // Filter out undefined entries when displaying
  // $: filteredAddressbookEntries = addressbookEntries.filter(entry => 
  //   entry?.value?.scene && 
  //   entry.value.scene !== 'undefined' && 
  //   (entry.value.displayName || entry.value.scene !== 'undefined')
  // );

  // function toggleAddressbook() {
  //   showAddressbook = !showAddressbook;
  //   console.log('Toggling addressbook dropdown:', showAddressbook);
  // }
</script>

{#if visible}
<div class="topbar">
  <!-- go back in history button -->
  <button on:click="{goBack}" class="back-button" class:hidden="{!$CanGoBack}">
    <img
      class="TopIcon"
      id="back"
      src="/assets/SHB/svg/AW-icon-previous.svg"
      alt="Go back"
    />
  </button>

  <!-- go back to artworld 0,0 button -->
  <button on:click="{goHome}">
    <img
      class="TopIcon"
      id="logo"
      src="assets/SHB/svg/AW-icon-logo-A.svg"
      alt="Homepage"
    />
  </button>

  <!-- a scene below the current one, styled as pill text
  clickable, takes us to that scene, if it is present in the history, it takes that position-->

  {#if parentScenes.length > 0}
    {#each parentScenes as scene}
      {#if scene}
        <button
          class="pill-button"
          class:icon-only={Boolean(findScenePortalImage(scene))}
          title={findSceneDisplayName(scene) || scene}
          on:click={() => goToScene(scene)}
        >
          {#if findScenePortalImage(scene)}
            <div class="avatar-wrapper">
              <div class="avatar-container">
                <img
                  class="pill-button-icon"
                  src={findScenePortalImage(scene)}
                  alt={findSceneDisplayName(scene) || scene}
                />
              </div>
            </div>
          {:else}
            <span class="pill-button-text">
              {findSceneDisplayName(scene) || scene}
            </span>
          {/if}
        </button>
      {/if}
    {/each}
{/if}
  <!-- dont show artworld icon, because that is visible by default-->
  {#if currentLocation.scene !== DEFAULT_SCENE}
    {#if currentLocation.scene === 'DefaultUserHome'}
      <div class="pill-container" title={userInfo ? (userInfo.display_name || userInfo.username) : ''}>
        {#if homeImageUrl}
        <div class="avatar-wrapper">
          <div class="avatar-container">
            <img
              class="pill-button-icon"
              src={homeImageUrl}
              alt="House"
            />
          </div>
        </div>
        {/if}
        {#if avatarUrl}
        <div class="avatar-wrapper">
          <div class="avatar-container">
            <ArtworkLoader
              row={{ img: avatarUrl }}
              artClickable={false}
              previewSize={24}
            />
          </div>
        </div>
      {/if}
        {#if userInfo}
          <span class="pill-button-text">
            {userInfo.display_name || userInfo.username}
          </span>
        {/if}
      </div>
    {:else}
      <div class="pill-text" title={findSceneDisplayName(currentLocation.scene) || currentLocation.scene}>
        {#if findScenePortalImage(currentLocation.scene)}
          <div class="avatar-wrapper">
            <div class="avatar-container">
              <img
                class="pill-button-icon"
                src={findScenePortalImage(currentLocation.scene)}
                alt="Scene Portal"
              />
            </div>
          </div>
        {/if}
        <span class="pill-button-text">
          {findSceneDisplayName(currentLocation.scene) || currentLocation.scene}
        </span>
      </div>
    {/if}
  {/if}
  <!-- Move the addressbook container here -->
  <!-- <div class="addressbook-container">
    <button on:click={toggleAddressbook}>
      <img
        alt="Addressbook"
        class="icon"
        src="assets/SHB/svg/AW-icon-addressbook-vert-2.svg"
      />
    </button>
    
    {#if showAddressbook}
      <div class="addressbook-dropdown" transition:fade>
        {#if filteredAddressbookEntries.length === 0}
          <div class="empty-state">
            <p>No saved locations yet</p>
          </div>
        {:else}
          {#each filteredAddressbookEntries as entry}
            <button class="pill-button" on:click={() => {
              PlayerLocation.set({ scene: entry.value.scene });
              showAddressbook = false;  // Close dropdown after selection
            }}>
              {#if entry.value.portalImage}
                <div class="avatar-wrapper">
                  <div class="avatar-container">
                    <img
                      class="pill-button-icon"
                      src={entry.value.portalImage}
                      alt="Scene Portal"
                    />
                  </div>
                </div>
              {/if}
              <span class="pill-button-text">
                {entry.value.displayName || entry.value.scene}
              </span>
            </button>
          {/each}
        {/if}
      </div>
    {/if}
  </div> -->
</div>
{/if}

<style>

  button {
    border: 0;
    background: transparent;
    cursor: pointer;
    border-radius: 50%;
    appearance: none;
    -webkit-appearance: none;
    -moz-appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    padding: 0;
    position: relative;
    z-index: 2;
  }
  button:active,
  button:not(:disabled):active {
    outline: none;
    background: transparent;
    transform: scale(1.05);
  }
  button:focus {
    outline: none;
  }

  * {
    box-sizing: border-box;
    padding: 0;
    margin: 0;
    -webkit-user-select: none;
    -moz-user-select: none;
    -ms-user-select: none;
    user-select: none;
  }

  .topbar {
    margin: 16px;
    display: flex;
    align-items: center;
    max-width: calc(100vw - 156px);
    flex-wrap: nowrap;
    gap: 6px;
    position: relative;
    min-height: 40px;
  }

  .topbar::-webkit-scrollbar {
    display: none;
  }

  .pill-button, .pill-text, .pill-container {
    border-radius: 9999px;
    padding: 0.5em 1em;
    background-color: white;
    border: 2px solid #7300ed;
    display: inline-flex;
    align-items: center;
    justify-content: flex-start;
    height: 40px;
    line-height: 40px;
    margin: 0;
  }

  .pill-button:not(.icon-only),
  .pill-text,
  .pill-container {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
  }

  .avatar-wrapper {
    width: 28px;
    height: 28px;
    margin-right: 8px;
    flex-shrink: 0;
  }

  .avatar-container {
    width: 100%;
    height: 100%;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .pill-button {
    width: auto;
    cursor: pointer;
    appearance: none;
    -webkit-appearance: none;
    -moz-appearance: none;
  }

  .pill-text {
    margin-left: 0;
  }

  .pill-button-text {
    color: #7300ed;
    font-size: 14px;
    line-height: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 0 1 auto;
  }

  .pill-button-icon {
    max-width: 100%;
    max-height: 100%;
    width: auto;
    height: auto;
    object-fit: contain;
  }

  .pill-button-icon.avatar {
    margin-left: 4px;
    border-radius: 50%;
  }

  /* Adjust the existing button styles */
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-right: 6px;
  }

  button:last-child {
    margin-right: 0;
  }

  .topbar-second {
    display: flex;
    flex-direction: row;
    gap: 5px;
    align-items: center;
  }

  /* Update button styles to work better in vertical layout */
  .topbar-second button {
    margin: 0;
    padding: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .topbar-second .TopIcon2{
    width: 2rem;
    height: 2rem;
    max-width: 32px; /* Slightly smaller for vertical layout */
    max-height: 32px;
  }

  .TopIcon {
    width: 100%;
    height: 100%;
    max-width: 40px;
    max-height: 40px;
    border-radius: 50%;
  }

  #logo {
    box-shadow: 5px 5px 0px #7300ed;
    margin-right: 6px;
    margin-bottom: 2px;
  }

  .back-button {
    width: 2rem;
    height: 2rem;
    margin-right: 6px;
    flex-shrink: 0;
    transition: width 0.3s ease, margin-right 0.3s ease, opacity 0.3s ease;
  }

  .topbar > button:not(.pill-button) {
    flex-shrink: 0;
  }

  .back-button.hidden {
    width: 0;
    margin-right: 0;
    opacity: 0;
    pointer-events: none;
  }

  .addressbook-container {
    position: relative;
  }
  
  .addressbook-dropdown {
    position: absolute;
    top: 100%;
    left: 50%;
    transform: translateX(-50%);
    background: white;
    border-radius: 8px;
    padding: 8px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.1);
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 200px;
    max-width: 300px;
    z-index: 1000;
  }
  
  .addressbook-dropdown .pill-button {
    width: 100%;
    justify-content: flex-start;
  }

  .empty-state {
    padding: 16px;
    text-align: center;
    color: #666;
  }

  .debug-info {
    font-size: 10px;
    color: #666;
    white-space: pre-wrap;
    word-break: break-all;
  }

  /* Add media query for small screens or when near screen edge */
  @media (max-width: 768px) {
    .addressbook-dropdown {
      left: auto;
      right: 0;
      transform: none;
    }
  }

  /* Adjust the connecting line */
  .topbar:has(.pill-button, .pill-text, .pill-container)::before {
    content: '';
    position: absolute;
    left: 46px;
    right: calc(100% - var(--last-pill-position, 80%));
    top: 20px;
    height: 3px;
    background-color: #7300ed;
    z-index: 1;
  }

  /* Ensure buttons and pills are above the line, including their active states */
  .topbar > button,
  .pill-button,
  .pill-text,
  .pill-container,
  .topbar > button:active,
  .pill-button:active {
    position: relative;
    z-index: 2;
    background-color: white; /* Ensure background is opaque */
  }

  button:active,
  button:not(:disabled):active,
  .pill-button:active {
    position: relative;
    z-index: 2;
    outline: none;
    background: white; /* Ensure background stays white */
    transform: scale(1.05);
  }

  /* Add this to help visualize where pills end */
  .pill-button:last-of-type {
    position: relative;
  }

  /* Debug outline to see where the topbar is */
  /* .topbar > * {
    outline: 1px solid blue;
  } */

  button:has(#logo) {
    background: transparent;
    box-shadow: none;
  }

  /* Icon-only circular pills for parent scenes */
  .pill-button.icon-only {
    padding: 0;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .pill-button.icon-only .avatar-wrapper {
    margin: 0;
    width: 24px;
    height: 24px;
  }

  .topbar.no-pills::before {
    display: none;
  }

  @media (max-width: 499px) {
    .topbar {
      margin: 16px 0 16px 12px;
      gap: 5px;
      max-width: calc(100vw - 136px);
    }

    .topbar > button:not(.pill-button),
    #logo {
      margin-right: 0;
    }

    .pill-button.icon-only {
      width: 34px;
      height: 34px;
    }

    .pill-button.icon-only .avatar-wrapper {
      width: 20px;
      height: 20px;
    }

    .pill-button:not(.icon-only),
    .pill-text,
    .pill-container {
      padding: 0 10px;
    }

    .avatar-wrapper {
      width: 24px;
      height: 24px;
      margin-right: 6px;
    }

    .pill-container .avatar-wrapper {
      width: 22px;
      height: 22px;
      margin-right: 4px;
    }

    .pill-button-text {
      font-size: 13px;
    }
  }
</style>