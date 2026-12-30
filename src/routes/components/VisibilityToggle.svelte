<script>
  import {
    OBJECT_STATE_IN_TRASH,
    OBJECT_STATE_REGULAR,
  } from '../../constants';
  import { Profile, Error as ErrorStore } from '../../session';

  $: role = $Profile?.meta?.Role;
  export let row;
  export const col = null;
  export const rowIndex = null;
  export let isCurrentUser;
  export let store;
  const currentUser = isCurrentUser(); // Bool? Of user object?
  let isUpdating = false;

  const change = async () => {
    if (isUpdating) return;
    isUpdating = true;
    const previousPermission = row.permission_read;
    const nextPermission = !previousPermission;
    row.permission_read = nextPermission;

    try {
      await store.updatePublicRead(row, nextPermission);
    } catch (err) {
      row.permission_read = previousPermission;
      ErrorStore.set(
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to update visibility',
      );
    } finally {
      isUpdating = false;
    }
  };

  function restore() {
    store.restoreFromTrash(row, OBJECT_STATE_REGULAR);
  }
</script>

<main>
  <!-- currentUser => is dit mijn profiel of van iemand anders -->
    {#if currentUser || role === 'admin' || role === 'moderator'}
      {#if row.value.status !== OBJECT_STATE_IN_TRASH}
      <!-- toggle visibily -->
        <button type="button" disabled="{isUpdating}" on:click="{change}">
          <img
            src="{row.permission_read
              ? '/assets/SHB/svg/AW-icon-visible.svg'
              : '/assets/SHB/svg/AW-icon-invisible.svg'}"
            alt="Toggle visibility" />
        </button>
      {:else}
      <!-- take item out of trash -->
        <button type="button" on:click="{restore}">
          <img
            alt="undo trash, restore artwork"
            class="icon"
            src="/assets/svg/icon/undo_trashcan.svg"
          />
        </button>
      {/if}
    {/if}

</main>

<style>
  img{
    height: 60px;
  }
</style>
