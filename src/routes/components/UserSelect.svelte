<script>
  import Select from 'svelte-select';
  import { onMount } from 'svelte';
  import { ListAllUsers } from '../../helpers/nakamaHelpers';
  import { dlog } from '../../helpers/debugLog';

  const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

  let items = [];
  export let user;
  let loading = true;

  const optionIdentifier = 'user_id';
  const labelIdentifier = 'name';

  onMount(async () => {
    try {
      const allUsers = await ListAllUsers();
      items = (Array.isArray(allUsers) ? allUsers : []).filter(
        (item) =>
          item &&
          item.user_id &&
          item.user_id !== SYSTEM_USER_ID &&
          typeof item.name === 'string' &&
          item.name.trim() !== '',
      );
    } catch (err) {
      dlog('Failed to load users in UserSelect:', err);
      items = [];
    } finally {
      loading = false;
    }
  });

  function handleSelect(event) {
    user = event.detail;
  }

  function handleClear() {
    user = '';
  }
</script>

{#if loading}
  <p>Loading...</p>
{:else}
<Select
  items="{items}" 
  itemId="{optionIdentifier}"
  label="{labelIdentifier}"
  on:select="{handleSelect}"
  on:clear="{handleClear}"
/>
{/if}
<style>
</style>
