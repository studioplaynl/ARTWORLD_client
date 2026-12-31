<script>
  import { fly } from 'svelte/transition';
  import { location } from 'svelte-spa-router';
  import { locale, locales, init, addMessages, _ } from 'svelte-i18n';
  import { logout } from '../../helpers/nakamaHelpers';
  import { Session, Profile } from '../../session';
  import Navigation from '../game/helpers/Navigation';

  import en from '../../language/en/en.json';
  import nl from '../../language/nl/nl.json';
  import ru from '../../language/ru/ru.json';
  import ar from '../../language/ar/ar.json';

  let adminMenuToggle = false;
  let navEl;
  let lastLocation = $location;

  addMessages('NL', nl);
  addMessages('EN', en);
  addMessages('RU', ru);
  addMessages('AR', ar);

  init({
    fallbackLocale: 'NL',
    // initialLocale: getLocaleFromNavigator(),
  });

  $: role = $Profile?.meta?.Role ?? null;

  $: if ($location !== lastLocation) {
    lastLocation = $location;
    adminMenuToggle = false;
  }

  function closeMenu() {
    adminMenuToggle = false;
  }

  function handleKeydown(event) {
    if (event.key === 'Escape' && adminMenuToggle) {
      adminMenuToggle = false;
    }
  }

  function handleWindowClick(event) {
    if (adminMenuToggle && navEl && !navEl.contains(event.target)) {
      adminMenuToggle = false;
    }
  }

  let transition = { y: 200, duration: 500 };
  if (window.screen.width >= 600) {
    transition = { x: 200, duration: 500 };
  }
</script>

<svelte:window on:keydown={handleKeydown} on:click={handleWindowClick} />

<nav bind:this={navEl}>
  {#if adminMenuToggle}
    <div class="menucontainer" transition:fly="{transition}">
      <div class="nav">
        <select bind:value="{$locale}">
          {#each $locales as l}
            <option value="{l}">{l}</option>
          {/each}
        </select>
        <div class="userInfo">
          <ul class="menu">
            <li>
              <a
                href="/#/game"
                on:click|preventDefault={() => {
                  closeMenu();
                  Navigation.returnToGame();
                }}
              >{$_('nav.game')}</a>
            </li>
            {#if role === 'admin'}
              <li>
                <a
                  href="/#/admin"
                  on:click|preventDefault={() => {
                    closeMenu();
                    Navigation.goToPage('/admin');
                  }}
                >{$_('role.admin')}</a>
              </li>
              <li>
                <a
                  href="/#/moderator"
                  on:click|preventDefault={() => {
                    closeMenu();
                    Navigation.goToPage('/moderator');
                  }}
                >{$_('role.moderator')}</a>
              </li>
              <li>
                <a
                  href="/#/debug"
                  on:click|preventDefault={() => {
                    closeMenu();
                    Navigation.goToPage('/debug');
                  }}
                >Debug page</a>
              </li>
              <li>
                <a
                  href="/#/upload"
                  on:click|preventDefault={() => {
                    closeMenu();
                    Navigation.goToPage('/upload');
                  }}
                >{$_('nav.upload')}</a>
              </li>
            {:else if role === 'moderator'}
              <li>
                <a
                  href="/#/moderator"
                  on:click|preventDefault={() => {
                    closeMenu();
                    Navigation.goToPage('/moderator');
                  }}
                >{$_('role.moderator')}</a>
              </li>
              <li>
                <a
                  href="/#/upload"
                  on:click|preventDefault={() => {
                    closeMenu();
                    Navigation.goToPage('/upload');
                  }}
                >{$_('nav.upload')}</a>
              </li>
            {/if}
          </ul>
          {#if $Session == null}
            <button
              on:click={() => {
                closeMenu();
                Navigation.redirectToLogin();
              }}
            >{$_('nav.login')}</button>
          {:else}
            <a
              href="/#/profile"
              on:click|preventDefault={() => {
                closeMenu();
                Navigation.goToPage('/profile');
              }}
            >{$Session.username}</a>
            <button on:click={() => { closeMenu(); logout(); }}>{$_('nav.logout')}</button>
          {/if}
        </div>
      </div>
        <button
          on:click={closeMenu}
          class="close-button"
          aria-label="Close menu">
          <img src="/assets/SHB/svg/AW-icon-cross.svg" alt="close admin menu" class="icon" />
        </button>
    </div>
  {:else if role === 'admin' || role === 'moderator'}
    <button
      on:click|stopPropagation="{() => {
        adminMenuToggle = true;
      }}"
      class="open-button"
      aria-label="open admin menu">
          <img src="/assets/SHB/svg/AW-icon-menu.svg" alt="open admin menu" class="icon"/>
    </button>
  {/if}
</nav>

<style>
  .icon{
    margin: 0;
    padding: 0;
    width: 100%;
    height: auto;
  }

  button {
    /* border: 2px solid #7300eb; */
    /* background: transparent; */
    cursor: pointer;
    /* border-radius: 0; */
    appearance: none;
    /* padding: 0; */
    /* margin: 0; */
    box-sizing: border-box;
  }

  button:active {
    /* background-color: white; */
    background-color: #7300ed;
    border-radius: 50%;
    /* border: 2px solid #7300ed; */
    /* box-sizing: border-box; */
    /* box-shadow: 5px 5px 0px #7300ed; */
  }
  .open-button {
    width: 50px;
    height: 50px;
    border-radius: 50%;
    margin: 0 10px;
    box-shadow: 4px 4px #7300eb;
    pointer-events: all;
  }

  .close-button {
    width: 40px;
    height: 40px;
    cursor: pointer;
    float: right;
    border-radius: 45% 0 0 45%;
    background-color: white;
    box-shadow: -4px 4px #7300eb;
    color: #7300eb;
  }

  ul {
    list-style: none;
    width: 100%;
    padding: 0;
  }
  a {
    color: #7300eb;
    text-decoration: none;
    font-size: 25px;
    font-family: 'Oswald', sans-serif;
  }

  ul li a {
    text-align: center;
  }

  select {
    background-color: #7300eb;
    color: white;
    width: 100%;
  }

  @media screen and (min-width: 600px) {
    nav {
      position: fixed;
      top: 72px;
      right: 0px;
      z-index: 20;
      pointer-events: none;
    }

    .open-button {
      margin-top: 118px;
      margin-right: 16px;
    }

    .nav {
      background-color: white;
      box-shadow: -5px 0px #7300eb;
      padding: 25px;
      height: calc(100vh - 72px);
      float: right;
    }
  }

  @media screen and (max-width: 599px) {
    nav {
      position: fixed;
      top: 72px;
      left: 0;
      z-index: 20;
      width: 100vw;
      pointer-events: none;
    }

    .nav {
      background-color: white;
      box-shadow: 0px -4px #7300eb;
      padding: 25px;
    }
  }

  .menucontainer {
    pointer-events: all;
  }

  .userInfo {
    margin-top: 20px;
  }

  :global(body:has(.drawing-app-main-container)) .open-button {
    position: fixed;
    top: calc(4px + env(safe-area-inset-top));
    right: calc(10px + env(safe-area-inset-right));
    margin: 0;
    width: 36px;
    height: 36px;
    box-shadow: none;
  }
</style>
