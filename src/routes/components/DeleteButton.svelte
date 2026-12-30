<script>
  import ModalDialog from './ModalDialog.svelte';
  import { location } from 'svelte-spa-router';
  import { Profile } from '../../session';
  import { OBJECT_STATE_IN_TRASH } from '../../constants';
  // eslint-disable-next-line no-unused-vars
  import { dlog } from '../../helpers/debugLog';

  export const col = null;
  export const rowIndex = null;
  export let row;
  $: role = $Profile?.meta?.Role;
  export let isCurrentUser;
  export let removeFromTrash = null;
  export let moveToTrash = null;
  export let store;

  let showModal = false;
  let isDeleting = false;

  $: isInTrash = row?.value?.status === OBJECT_STATE_IN_TRASH;
  $: itemLabel = row?.value?.displayname || row?.key || 'this artwork';

  async function Trash() {
    if (
      (role === 'admin' || role === 'moderator') &&
      $location === '/moderator'
    ) {
      if (typeof moveToTrash === 'function') {
        await moveToTrash(row);
      }
    } else if (store && typeof store.restoreFromTrash === 'function') {
      await store.restoreFromTrash(row, OBJECT_STATE_IN_TRASH);
    }
  }

  async function Delete() {
    if (
      (role === 'admin' || role === 'moderator') &&
      $location === '/moderator'
    ) {
      if (typeof removeFromTrash === 'function') {
        await removeFromTrash(row);
      }
    } else if (store && typeof store.delete === 'function') {
      await store.delete(row, role);
    }
  }

  async function confirmAction() {
    if (isDeleting) return;
    isDeleting = true;
    showModal = false;
    try {
      if (isInTrash) {
        await Delete();
      } else {
        await Trash();
      }
    } finally {
      isDeleting = false;
    }
  }
</script>

<main>
    {#if isCurrentUser() || role === 'admin' || role === 'moderator'}
      {#if !isInTrash}
        <button
          type="button"
          class="clear-button-styles"
          on:click="{() => {
            showModal = true;
          }}"
        >
          <img
            class="trash"
            src="/assets/SHB/svg/AW-icon-trashcan.svg"
            alt="Put item in trash can"
          />
        </button>
      {:else}
        <button
          type="button"
          class="clear-button-styles"
          on:click="{() => {
            showModal = true;
          }}"
        >
          <img
            class="trash"
            src="/assets/svg/icon/trashcan_red.svg"
            alt="Permanently delete item"
          />
        </button>
      {/if}
    {/if}

<ModalDialog bind:showModal>
	<h2 slot="header">
		{#if isInTrash}
			⚠️ DELETE PERMANENTLY ⚠️
		{:else}
			Move to Trash?
		{/if}
	</h2>

	<p slot="dialogText" class="confirm-text">
		{#if isInTrash}
			Are you sure you want to permanently delete
			<strong>{itemLabel}</strong>{#if row?.username} ({row.username}){/if}?
			This cannot be undone.
		{:else}
			Are you sure you want to move
			<strong>{itemLabel}</strong>{#if row?.username} ({row.username}){/if}
			to the trash?
		{/if}
	</p>

    <button
      slot="actionButton"
      type="button"
      class="actionButton"
      disabled={isDeleting}
      on:click={confirmAction}
    >
      <img
        class="actionButtonIcon"
        src={isInTrash
          ? '/assets/svg/icon/trashcan_red.svg'
          : '/assets/SHB/svg/AW-icon-trashcan.svg'}
        alt={isInTrash ? 'Permanently delete item' : 'Move item to trash'}
      />
    </button>

</ModalDialog>
</main>

<style>
  .trash {
    width: 40px;
    cursor: pointer;
  }

  .confirm-text {
    margin: 0.5rem 0 1.25rem;
    color: #333;
    white-space: normal;
    line-height: 1.4;
  }

  .actionButton {
    background-color: white;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .actionButtonIcon {
    width: 7rem;
    height: 7rem;
    border-radius: 50%;
  }
</style>
