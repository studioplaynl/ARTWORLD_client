<script>
  import { onMount } from 'svelte';
  import Navigation from './game/helpers/Navigation';
  import { listAllNotifications, convertImage } from '../helpers/nakamaHelpers';
  import {
    NOTIFICATION_ARTWORK_LIKE_RECEIVED,
    NOTIFICATION_ARTWORK_RECEIVED,
  } from '../constants';
  import { dlog } from '../helpers/debugLog';
  import ArtworkLoader from './components/ArtworkLoader.svelte';

  let messages = {
    notifications: [],
  };
  let posts = [];
  let likes = [];

  onMount(async () => {
    messages = await listAllNotifications();
    for (let i = messages.notifications.length - 1; i > 0; i--) {
      if (
        messages.notifications[i].code === NOTIFICATION_ARTWORK_LIKE_RECEIVED
      ) {
        // eslint-disable-next-line no-await-in-loop
        messages.notifications[i].previewUrl = await convertImage(
          messages.notifications[i].content.url,
        );

        likes = [...likes, messages.notifications[i]];
      }
      if (messages.notifications[i].code === NOTIFICATION_ARTWORK_RECEIVED) {
        posts = [...posts, messages.notifications[i]];
      }
    }
  });

  function goHome(id) {
    dlog('id: ', id);
    Navigation.navigateToHome(id);
  }
</script>

<div>
  <div class="post">
    <div class="icon header">
      <img
        class="icon"
        src="assets/SHB/svg/AW-icon-post.svg"
        alt="Someone sent you an artwork"
      />
    </div>
    {#each posts as notification}
      <div class="notification">
        <div class="icon">
          <img
            class="icon"
            src="assets/SHB/svg/AW-icon-post.svg"
            alt="Someone sent you an artwork"
          />
        </div>
        <button class="font-size" on:click={() => goHome(notification.sender_id)}>
          {notification.content.username}
        </button>
        <ArtworkLoader
          row={{
            value: { previewUrl: notification.content.previewUrl },
            user_id: notification.sender_id,
            collection: 'notification'
          }}
          artClickable={false}
        />
      </div>
    {/each}
  </div>

  <div class="likes">
    <div class="icon header">
      <img
        class="icon"
        src="assets/SHB/svg/AW-icon-heart-full-red.svg"
        alt="Someone liked your artwork"
      />
    </div>
    {#each likes as notification}
      <div class="notification">
        <div class="icon">
          <img
            class="icon"
            src="assets/SHB/svg/AW-icon-heart-full-red.svg"
            alt="Someone liked your artwork"
          />
        </div>
        <button class="font-size" type="button" on:click={() => goHome(notification.sender_id)}>
          {notification.content.username}
        </button>
        <ArtworkLoader
          row={{
            value: { previewUrl: notification.previewUrl },
            user_id: notification.sender_id,
            collection: 'notification'
          }}
          artClickable={false}
        />
      </div>
    {/each}
  </div>
</div>

<style>
  .notification {
    display: flex;
    align-items: center;
    margin: 3px;
    border: 2px solid lightgrey;
    border-radius: 10px;
  }

  .notification img {
    width: 50px;
  }

  .icon.header .icon {
    width: 50px;
    max-width: 50px;
  }

  .icon.header {
    margin: 0 auto;
  }

  button {
    /*  purple */
    color: #7300ed;
    background-color: transparent;
    border: none;
    cursor: pointer;
    font-size: 1.5em;
    margin: 0 10px;
  }

  .font-size {
    font-size: 1em;
  }
</style>
