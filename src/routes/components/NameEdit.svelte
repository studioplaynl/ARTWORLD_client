<script>
  import { updateTitle } from '../../helpers/nakamaHelpers';
  import {
    hasSpecialCharacter,
    removeSpecialCharacters,
  } from '../../validations';
  import { Profile } from '../../session';
  import { clickOutside } from '../../helpers/clickOutside';

  export const col = null;
  export let row;
  export let isCurrentUser;

  let edit = false;
  let isSaving = false;
  const minLength = 3;
  const maxLength = 24;

  $: currentDisplayName = String(row?.value?.displayname ?? '');
  let title = '';
  $: if (!edit) {
    title = currentDisplayName;
  }

  $: titleIsTooShort = (title ?? '').length < minLength;
  $: titleIsTooLong = (title ?? '').length > maxLength;
  $: titleIsInvalid = (title ?? '').length > 0 && hasSpecialCharacter(title ?? '');

  // Prevent special characters and overflow while editing
  $: if (edit && typeof title === 'string') {
    let next = title;
    if (next.length > 0 && hasSpecialCharacter(next)) {
      next = removeSpecialCharacters(next);
    }
    if (next.length > maxLength) {
      next = next.slice(0, maxLength);
    }
    if (next !== title) {
      title = next;
    }
  }

  $: canEdit =
    (typeof isCurrentUser === 'function' && isCurrentUser())
    || $Profile?.meta?.Role === 'admin'
    || $Profile?.meta?.Role === 'moderator';

  function startEdit() {
    title = currentDisplayName;
    edit = true;
  }

  function cancel() {
    if (isSaving) return;
    title = currentDisplayName;
    edit = false;
  }

  function handleKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
    }
  }

  async function update() {
    if (isSaving || titleIsInvalid || titleIsTooShort || titleIsTooLong) return;
    if (!row || !row.value) return;

    const nextTitle = typeof title === 'string' ? title : '';
    const previousTitle = row.value.displayname;
    if (nextTitle === previousTitle) {
      edit = false;
      return;
    }

    isSaving = true;
    row.value.displayname = nextTitle;
    try {
      const result = await updateTitle(
        row.collection,
        row.key,
        nextTitle,
        row.user_id,
        row,
      );
      if (result && result.status && result.status !== 'succes') {
        row.value.displayname = previousTitle;
        return;
      }
      edit = false;
    } catch (err) {
      row.value.displayname = previousTitle;
    } finally {
      isSaving = false;
    }
  }

  function clickOutsideForm() {
    update();
  }
</script>

<div class="name-edit">
  {#if canEdit}
    {#if !edit}
      <button
        type="button"
        class="clear-button-styles name-display"
        class:untitled="{!currentDisplayName}"
        on:click="{startEdit}"
      >
        {currentDisplayName || 'Untitled'}
      </button>
    {:else}
      <form
        on:submit|preventDefault="{update}"
        use:clickOutside
        on:click_outside="{clickOutsideForm}"
      >
        <input
          type="text"
          bind:value="{title}"
          on:keydown="{handleKeydown}"
          disabled="{isSaving}"
          aria-label="Edit title"
        />
        <button
          type="submit"
          class="clear-button-styles action-btn"
          disabled="{isSaving || titleIsTooShort || titleIsTooLong || titleIsInvalid}"
          aria-label="Save title"
          title="Save"
        >
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"></path>
          </svg>
        </button>
        <button
          type="button"
          class="clear-button-styles action-btn cancel-btn"
          on:click="{cancel}"
          disabled="{isSaving}"
          aria-label="Cancel edit"
          title="Cancel"
        >
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59
              6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
            ></path>
          </svg>
        </button>
      </form>
      {#if titleIsTooShort}
        <div class="warning" role="alert">At least {minLength} characters</div>
      {:else if titleIsTooLong}
        <div class="warning" role="alert">Too long (over {maxLength} characters)</div>
      {:else if titleIsInvalid}
        <div class="warning" role="alert">No special characters</div>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .name-edit {
    position: relative;
    width: 100%;
    min-width: 0;
    white-space: normal;
  }

  .name-display {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
    cursor: pointer;
  }

  .name-display.untitled {
    font-style: italic;
    opacity: 0.7;
  }

  .icon {
    width: 22px;
    height: 22px;
    display: block;
    fill: currentColor;
  }

  form {
    display: flex;
    align-items: center;
    gap: 2px;
    width: 100%;
    min-width: 0;
  }

  form input {
    flex: 1 1 auto;
    min-width: 0;
    width: 100%;
    margin: 0;
  }

  .action-btn {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    cursor: pointer;
  }

  .action-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .cancel-btn {
    color: #666;
  }

  .warning {
    position: static;
    margin-top: 0.25rem;
    font-size: 0.75rem;
    line-height: 1.25;
    text-align: left;
    width: 100%;
    white-space: normal;
    word-break: break-word;
    color: #c62828;
  }

  button,
  input {
    color: #7300eb;
  }
</style>
