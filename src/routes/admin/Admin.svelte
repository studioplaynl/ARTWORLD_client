<script>
  import Navigation from '../game/helpers/Navigation';
  import { ListAllUsers } from '../../helpers/nakamaHelpers';
  import { dlog } from '../../helpers/debugLog';
  import { SCENE_INFO } from '../../constants';

  const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

  let users = [];
  let loadError = '';
  let searchTerm = '';
  let selectedRole = '';
  let selectedLocation = '';

  function getAllScenes(obj, options = {}) {
    let scenes = [];

    Object.keys(obj || {}).forEach((key) => {
      const value = obj[key];
      if (typeof value === 'object' && value !== null) {
        if (value.scene) {
          scenes.push(
            options.lowercase ? value.scene.toLowerCase() : value.scene,
          );
        }
        scenes = scenes.concat(getAllScenes(value, options));
      }
    });

    return scenes;
  }

  const Locaties = [...new Set([...getAllScenes(SCENE_INFO), 'Unknown'])];

  ListAllUsers()
    .then((list) => {
      const rawUsers = Array.isArray(list) ? list : [];
      users = rawUsers
        .filter((user) => user && user.user_id !== SYSTEM_USER_ID)
        .map((user) => {
          const meta =
            user.meta && typeof user.meta === 'object' ? { ...user.meta } : {};
          if (!meta.Azc) meta.Azc = 'Unknown';
          if (meta.azc || meta.role) {
            dlog('Incorrect Profile formatting!!! ', user);
          }
          return {
            ...user,
            name: user.name ?? '',
            meta,
          };
        });
      loadError = '';
    })
    .catch((err) => {
      dlog('Failed to load users:', err);
      users = [];
      loadError = 'Failed to load users.';
    });

  const roles = ['admin', 'speler', 'kunstenaar', 'moderator'];

  $: filteredUsers = users.filter((user) => {
    const userName = (user?.name ?? '').toLowerCase();
    const matchesSearch =
      searchTerm === '' || userName.includes(searchTerm.toLowerCase());
    const matchesRole =
      selectedRole === '' || (user?.meta?.Role ?? '') === selectedRole;
    const matchesLocation =
      selectedLocation === '' ||
      (user?.meta?.Azc ?? 'Unknown') === selectedLocation;

    return matchesSearch && matchesRole && matchesLocation;
  });
</script>

<div class="box">
  <h1>All Users</h1>
  
  <div class="top-controls">
    <div class="buttons">
      <a href="/#/register"><button>Add new user</button></a>
      <a href="/#/printSheet"><button>Print QR Code Sheet</button></a>
    </div>

    <div class="filters">
      <input
        type="text"
        placeholder="Search by username..."
        bind:value={searchTerm}
      />
      <select bind:value={selectedRole}>
        <option value="">All Roles</option>
        {#each roles as role}
          <option value={role}>{role}</option>
        {/each}
      </select>
      <select bind:value={selectedLocation}>
        <option value="">All Locations</option>
        {#each Locaties as location}
          <option value={location}>{location}</option>
        {/each}
      </select>
    </div>
  </div>

  {#if loadError}
    <p class="load-error">{loadError}</p>
  {/if}

  <div class="user-list">
    <div class="header">
      <span>Username</span>
      <span>House Location</span>
      <span>Last Location</span>
      <span>Role</span>
      <span>Edit</span>
    </div>
    {#each filteredUsers as user (user.user_id)}
      <div class="user-row">
        <div class="cell username-cell" data-tooltip={user.name || '-'}>
          <span class="cell-text">{user.name || '-'}</span>
        </div>
        <div class="cell" data-tooltip={user.meta?.Azc || 'Unknown'}>
          <span class="cell-text">{user.meta?.Azc || 'Unknown'}</span>
        </div>
        <div class="cell" data-tooltip={user.meta?.Location || '-'}>
          <span class="cell-text">{user.meta?.Location || '-'}</span>
        </div>
        <div class="cell" data-tooltip={user.meta?.Role || '-'}>
          <span class="cell-text">{user.meta?.Role || '-'}</span>
        </div>
        <div class="cell edit-cell">
          <a href="/#/update/{user.user_id}" aria-label="Edit {user.name || 'user'}">
            <svg class="icon" viewBox="0 0 576 512" aria-hidden="true">
              <path
                d="M402.6 83.2l90.2 90.2c3.8 3.8 3.8 10 0 13.8L274.4 405.6l-92.8
                  10.3c-12.4 1.4-22.9-9.1-21.5-21.5l10.3-92.8L388.8 83.2c3.8-3.8
                  10-3.8 13.8 0zm162-22.9l-48.8-48.8c-15.2-15.2-39.9-15.2-55.2
                  0l-35.4 35.4c-3.8 3.8-3.8 10 0 13.8l90.2 90.2c3.8 3.8 10 3.8
                  13.8 0l35.4-35.4c15.2-15.3 15.2-40 0-55.2zM384 346.2V448H64V128h229.8c3.2
                  0 6.2-1.3 8.5-3.5l40-40c7.6-7.6 2.2-20.5-8.5-20.5H48C21.5 64 0
                  85.5 0 112v352c0 26.5 21.5 48 48 48h352c26.5 0 48-21.5
                  48-48V306.2c0-10.7-12.9-16-20.5-8.5l-40 40c-2.2 2.3-3.5 5.3-3.5 8.5z"
              />
            </svg>
          </a>
        </div>
      </div>
    {/each}
  </div>

  <button
    type="button"
    class="app-close"
    aria-label="Close"
    on:click={() => Navigation.closePage()}
  >
    <img alt="Close" src="assets/SHB/svg/AW-icon-cross.svg" />
  </button>
</div>

<style>
  * {
    box-sizing: border-box;
  }

  h1 {
    display: inline;
  }

  button {
    background-color: #7300ed;
    float: right;
    margin: 5px;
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
    border: none;
    background: transparent;
    float: none;
    border-radius: 50%;
    width: 40px;
    height: 40px;
  }

  .app-close > img {
    width: 40px;
  }

  /* @media only screen and (max-width: 640px) {
    .app-close {
      top: unset;
      bottom: 120px;
    }
  } */

  .top-controls {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    margin: 1rem 0;
  }

  .buttons {
    display: flex;
    gap: 0.5rem;
    justify-content: flex-end;
  }

  .buttons button {
    background-color: #7300ed;
    color: white;
    border: none;
    padding: 0.5rem 1rem;
    border-radius: 4px;
    cursor: pointer;
  }

  .filters {
    display: flex;
    gap: 1rem;
  }

  .filters input,
  .filters select {
    padding: 0.5rem;
    border: 1px solid #ccc;
    border-radius: 4px;
  }

  .load-error {
    color: #c0392b;
    margin: 0.5rem 0;
  }

  .user-list {
    width: 100%;
    border: 1px solid #ccc;
    border-radius: 4px;
    overflow: visible;
  }

  .header {
    display: grid;
    grid-template-columns: 150px 150px 150px 100px 40px;
    padding: 0.5rem;
    background: #f5f5f5;
    font-weight: bold;
    border-bottom: 1px solid #ccc;
    gap: 0.5rem;
  }

  .user-row {
    display: grid;
    grid-template-columns: 150px 150px 150px 100px 40px;
    padding: 0.35rem 0.5rem;
    border-bottom: 1px solid #eee;
    gap: 0.5rem;
    overflow: visible;
  }

  .user-row:hover {
    background: #f9f9f9;
  }

  .user-row .icon {
    width: 20px;
    height: 20px;
    fill: #7300ed;
  }

  .header span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: left;
    justify-self: start;
    line-height: 1.2;
    cursor: default;
    min-width: 0;
    width: 100%;
  }

  .user-row .cell {
    position: relative;
    min-width: 0;
    width: 100%;
    text-align: left;
    justify-self: start;
    line-height: 1.2;
    cursor: default;
    overflow: visible;
  }

  .user-row .cell-text {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    width: 100%;
    user-select: text;
  }

  .user-row .cell[data-tooltip]:hover::after {
    content: attr(data-tooltip);
    position: absolute;
    bottom: calc(100% + 4px);
    left: 0;
    background: white;
    color: #222;
    padding: 4px 8px;
    border: 1px solid #ccc;
    border-radius: 4px;
    font-size: 14px;
    white-space: normal;
    width: max-content;
    max-width: 240px;
    word-break: break-word;
    z-index: 1000;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.15);
    pointer-events: none;
  }

  .user-row .username-cell,
  .header span:first-child {
    color: #7300ed;
  }
</style>
