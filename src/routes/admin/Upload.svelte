<script>
  import Navigation from '../game/helpers/Navigation';
  import { getUploadURL, updateObjectAdmin } from '../../helpers/nakamaHelpers';
  import SaveAnimation from '../components/SaveAnimation.svelte';
  import UserSelect from '../components/UserSelect.svelte';
  import { dlog } from '../../helpers/debugLog';
  import { Error as ErrorStore } from '../../session';

  const ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif'];

  let filesVar;
  let type = 'stopmotion';
  let name = '';
  let user;

  let saving = false;
  let errorMessage = '';

  function getFileExtension(file) {
    const filename = file?.name || '';
    const lastDot = filename.lastIndexOf('.');
    if (lastDot !== -1 && lastDot < filename.length - 1) {
      return filename.slice(lastDot + 1).toLowerCase();
    }
    return 'png';
  }

  function checkFileType(ext) {
    return ALLOWED_EXTENSIONS.includes(ext);
  }

  async function upload() {
    if (saving) return;
    errorMessage = '';

    const trimmedName = (name || '').trim();
    const file = filesVar && filesVar[0];

    if (!user || !user.user_id) {
      errorMessage = 'Please select a user.';
      ErrorStore.set(errorMessage);
      return;
    }
    if (!type) {
      errorMessage = 'Please select a file type.';
      ErrorStore.set(errorMessage);
      return;
    }
    if (!trimmedName) {
      errorMessage = 'Please enter a name.';
      ErrorStore.set(errorMessage);
      return;
    }
    if (!file) {
      errorMessage = 'Please select a file to upload.';
      ErrorStore.set(errorMessage);
      return;
    }

    const filetype = getFileExtension(file);
    if (!checkFileType(filetype)) {
      errorMessage = "Sorry, can't upload file, use other file format.";
      ErrorStore.set(errorMessage);
      return;
    }

    saving = true;
    try {
      dlog(filesVar);
      const version = 0;
      const [uploadUrl, location] = await getUploadURL(
        type,
        trimmedName,
        filetype,
        version,
        user.user_id,
      );

      dlog(uploadUrl, location);
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type || 'image/png',
        },
        body: file,
      });

      if (!res.ok) {
        throw new Error(`Upload failed (${res.status} ${res.statusText})`);
      }

      const value = {
        url: location,
        version,
        displayname: trimmedName,
      };
      const pub = true;
      dlog(user.user_id);
      dlog(type);
      dlog(trimmedName);
      dlog(value);
      dlog(pub);

      const result = await updateObjectAdmin(
        user.user_id,
        type,
        trimmedName,
        value,
        pub,
      );
      if (result?.status !== 'succes') {
        throw new Error(result?.status || 'Failed to save object metadata');
      }
    } catch (err) {
      dlog('Upload failed:', err);
      errorMessage = err?.message || 'Upload failed. Please try again.';
      ErrorStore.set(errorMessage);
    } finally {
      saving = false;
    }
  }
</script>

<div class="box">
  <div class="container">
    <label for="userId">Username:</label>
    <UserSelect bind:user="{user}" />
    <label for="fileType">Filetype:</label>
    <select id="fileType" bind:value="{type}">
      <option value="stopmotion">stopmotion</option>
      <option value="drawing">drawing</option>
      <option value="avatar">avatar</option>
      <option value="house">house</option>
    </select>
    <label for="fileName">Name:</label>
    <input id="fileName" type="text" bind:value="{name}" />

    <label for="fileUpload">File to upload:</label>
    <input id="fileUpload" type="file" bind:files="{filesVar}" />
    {#if errorMessage}
      <p class="error-message">{errorMessage}</p>
    {/if}
    <button on:click="{upload}" disabled="{saving}">Upload</button>
  </div>

  <button
    class="app-close"
    on:click="{() => {
      Navigation.closePage();
    }}"
    aria-label="Close"
  >
    <img alt="Close" src="assets/SHB/svg/AW-icon-cross.svg" />
  </button>
</div>

<SaveAnimation saving="{saving}" />

<style>
  input {
    width: 100%;
  }

  button {
    background-color: #7300ed;
  }

  button:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .error-message {
    color: #c62828;
    margin: 8px 0;
  }

  /* Add padding to containers */
  .container {
    padding: 16px;
  }

  select {
    width: 100%;
    padding: 10px;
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
    border-radius: 50%;
    width: 40px;
    height: 40px;
  }

  .app-close > img {
    width: 40px;
  }

  @media only screen and (max-width: 640px) {
    .app-close {
      top: unset;
      bottom: 120px;
    }
  }
</style>
