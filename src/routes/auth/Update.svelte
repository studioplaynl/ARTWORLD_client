<script>
  import { onMount } from 'svelte';
  import { _ } from 'svelte-i18n';
  import Navigation from '../game/helpers/Navigation';
  import { Session, Profile, Error } from '../../session';
  import {
    isValidEmail,
    isValidPassword,
    hasSpecialCharacter,
    isEmpty,
    isEqual,
  } from '../../validations';
  import {
    getFullAccount,
    setFullAccount,
    updateObjectAdmin,
    deleteObjectAdmin,
    listObjects,
    resetPasswordAdmin,
  } from '../../helpers/nakamaHelpers';
  import { dlog } from '../../helpers/debugLog';
  import { SCENE_INFO } from '../../constants';

  export let params = {};

  let email = '';
  let username = 'user';
  let Displayname;
  let password = 'somesupersecretpassword';
  let passwordCheck = 'somesupersecretpassword';
  let role = 'speler';
  let azc = 'GreenSquare';
  let id = '';
  let meta = {};
  let accountLoaded = false;
  let loadError = '';

  $: emailValid = !isEmpty(email) && isValidEmail(email);
  $: usernameValid = !isEmpty(username) && !hasSpecialCharacter(username);
  $: passwordValid = !isEmpty(password) && isValidPassword(password);
  $: passwordCheckValid = passwordValid && isEqual(password, passwordCheck);
  $: formValid =
    accountLoaded &&
    Boolean(id) &&
    emailValid &&
    usernameValid;

  // location
  let type;
  let other;
  let name;
  let value = JSON.stringify(
    {
      posX: 123,
      posY: 123,
    },
    null,
    2,
  );
  let pub = true;

  onMount(async () => {
    if (!params?.user) {
      Navigation.goToPage('/users');
      return;
    }

    try {
      const account = await getFullAccount(params.user);
      if (!account || !account.user_id) {
        loadError = 'User account not found';
        Error.set(loadError);
        return;
      }
      username = account.name || '';
      role = account.meta?.Role || 'speler';
      azc = account.meta?.Azc ?? 'null';
      email = account.email || '';
      id = account.user_id;
      meta = { ...(account.meta || {}) };
      Displayname = account.display_name || '';
      accountLoaded = true;
    } catch (err) {
      dlog('Failed to load account', err);
      loadError = 'Failed to load user account';
      Error.set(loadError);
    }
  });

  // lists all the scenes in the SCENE_INFO object
  // it has an option of lowercase: true to return all the scenes in lowercase
  function getAllScenes(obj, options = {}) {
    let scenes = [];
    
    for (let key in obj) {
      if (typeof obj[key] === 'object' && obj[key] !== null) {
        if (obj[key].scene) {
          scenes.push(options.lowercase ? obj[key].scene.toLowerCase() : obj[key].scene);
        }
        scenes = scenes.concat(getAllScenes(obj[key], options));
      }
    }
    
    return scenes;
  }

  const Locaties = getAllScenes(SCENE_INFO);

  async function update() {
    if (!accountLoaded || !id) return;

    const updatedMeta = { ...meta };
    if ($Profile?.meta?.Role?.toLowerCase() === 'admin') {
      updatedMeta.Azc = azc;
      updatedMeta.Role = role;
    }
    meta = updatedMeta;
    dlog('meta', updatedMeta);
    await setFullAccount(id, username, Displayname, email, updatedMeta);
  }

  async function onSubmit() {
    if (formValid) {
      await update();
    }
  }

  async function addLocation() {
    if (!accountLoaded || !id) return;
    const targetType = type === 'other' ? other : type;
    let parsedValue;
    try {
      parsedValue = typeof value === 'string' ? JSON.parse(value) : value;
    } catch (err) {
      dlog('Invalid JSON value', err);
      Error.set('Value must be valid JSON');
      return;
    }
    await updateObjectAdmin(id, targetType, name, parsedValue, pub);
  }

  let whereList;
  let otherWhere;
  let locationsList = [];

  async function getLocations() {
    if (!accountLoaded || !id) return;
    const targetWhere = whereList === 'other' ? otherWhere : whereList;
    const limit = 100;
    const objects = await listObjects(targetWhere, id, limit);
    locationsList = objects.objects;
    dlog(locationsList);
  }

  async function deleteObject(_id, _type, _name) {
    await deleteObjectAdmin(_id, _type, _name);
  }

  async function resetPassword() {
    if (!accountLoaded || !id || !passwordCheckValid) return;
    await resetPasswordAdmin(id, email, password);
  }
</script>

<div class="box">
  <div class="registerForm">
    <form on:submit|preventDefault="{onSubmit}">
      <div class="container">
        <h1>{$_('update.title')}</h1>
        {#if loadError}
          <p class="error-message">{loadError}</p>
        {/if}

        <hr />
        <label for="username">
          <b>{$_('register.username')}</b>
        </label>
        <input
          type="text"
          placeholder="Enter Username"
          name="username"
          id="username"
          bind:value="{username}"
          class:invalid="{!usernameValid}"
          required
        />

        <label for="email">
          <b>{$_('register.email')}</b>
        </label>
        <input
          type="text"
          placeholder="Enter Email"
          name="email"
          id="email"
          bind:value="{email}"
          class:invalid="{!emailValid}"
          required
        />

        {#if $Profile?.meta?.Role === 'admin'}
          <hr />
          <label for="displayName">
            <b>Display name</b>
          </label>
          <input
            type="text"
            placeholder="Enter Displayname"
            name="Displayname"
            id="Displayname"
            bind:value="{Displayname}"
          />

          <label for="Role">
            <b>{$_('register.role')}</b>
          </label>
          <select name="Role" bind:value="{role}" required>
            <option value="speler">{$_('role.speler')}</option>
            <option value="kunstenaar">{$_('role.artist')}</option>
            <option value="moderator">{$_('role.moderator')}</option>
            <option value="admin">{$_('role.admin')}</option>
          </select>

          <label for="AZC">
            <b>{$_('register.location')}</b>
          </label>
          <select name="AZC" bind:value="{azc}" required>
            <option value="null">{$_('register.none')}</option>
            {#each Locaties as locatie}
              <option value="{locatie}">{locatie}</option>
            {/each}
          </select>

        {/if}
        <button type="submit" class="registerbtn" disabled="{!formValid}"
          >Update</button
        >
      </div>
    </form>
    <div class="password-form">
      <h1>Password reset</h1>
      <label for="psw">
        <b>{$_('register.password')}</b>
      </label>
      <input
        type="text"
        placeholder="Enter Password"
        name="psw"
        id="psw"
        bind:value="{password}"
        class:invalid="{!passwordValid}"
        required
      />

      <label for="psw-repeat">
        <b>{$_('register.repeatPassword')}</b>
      </label>
      <input
        type="text"
        placeholder="Repeat Password"
        name="psw-repeat"
        id="psw-repeat"
        bind:value="{passwordCheck}"
        class:invalid="{!passwordCheckValid}"
        required
      />
      <button
        on:click="{resetPassword}"
        disabled="{!accountLoaded || !id || !passwordCheckValid}"
        >Reset password</button
      >
    </div>

    <div>
      <h1>{$_('update.addLocation')}</h1>

      <label for="addLocation">type</label>
      <select id="addLocation" bind:value="{type}">
        <option value="home">home</option>
        <option value="location">location</option>
        <option value="world">world</option>
        <option value="other">other</option>
      </select>

      {#if type === 'other'}
        <label for="otherAddLocation">other</label>
        <input id="otherAddLocation" type="text" bind:value="{other}" />
      {/if}

      <label for="value">Value</label>
      <textarea id="value" bind:value="{value}"></textarea>

      <label for="name">name</label>
      <input id="name" type="text" bind:value="{name}" />

      <label for="public">Public</label>
      <input id="public" type="checkbox" bind:checked="{pub}" />

      <br />

      <button on:click="{addLocation}" disabled="{!accountLoaded || !id}"
        >creeer</button
      >
    </div>
    <div>
      <h1>{$_('update.userLocation')}</h1>
      <select bind:value="{whereList}">
        <option value="home">home</option>
        <option value="location">location</option>
        <option value="world">world</option>
        <option value="other">other</option>
      </select>

      {#if whereList === 'other'}
        <label for="userLocationOther">other</label>
        <input id="userLocationOther" type="text" bind:value="{otherWhere}" />
      {/if}

      <button on:click="{getLocations}" disabled="{!accountLoaded || !id}"
        >Get</button
      >
      {#each locationsList as location}
        <div
          class:blueBack="{location.user_id === $Session?.user_id}"
          class="redBack"
        >
          <p>userID: {location.user_id}</p>
          <p>key:{location.key}</p>
          <p>
            value: {JSON.stringify(location.value)}
          </p>
          <button
            on:click="{async () => {
              await deleteObject(
                location.user_id,
                location.collection,
                location.key,
              );
              getLocations();
            }}"
          >
            delete
          </button>
          <button
            on:click="{async () => {
              // await deleteObject(
              // location.user_id,
              // location.collection,
              // location.key
              // );
              type = location.collection;
              name = location.key;
              value = JSON.stringify(location.value, null, 2);

              getLocations();
            }}"
          >
            update
          </button>
        </div>
      {/each}
    </div>
  </div>

  <button
    type="button"
    class="app-close"
    on:click="{() => {
      Navigation.closePage({ fallback: '/admin' });
    }}"
  >
    <img alt="Close" src="assets/SHB/svg/AW-icon-cross.svg" />
  </button>
</div>

<style>
  * {
    box-sizing: border-box;
  }
  .registerForm {
    max-width: 400px;
    margin: 0 auto;
  }

  /* Add padding to containers */
  .container {
    padding: 16px;
  }

  /* Full-width input fields */
  input[type='text'],
  input[type='text'],
  textarea {
    width: 100%;
    padding: 15px;
    margin: 5px 0 22px 0;
    display: inline-block;
    background: #f1f1f1;
  }

  input[type='text']:focus,
  input[type='text']:focus {
    background-color: #ddd;
    outline: none;
  }

  .invalid {
    border-color: red;
  }

  select {
    width: 100%;
    padding: 15px;
    margin: 5px 0 22px 0;
    display: inline-block;
    background: #f1f1f1;
  }

  /* Overwrite default styles of hr */
  hr {
    border: 1px solid #f1f1f1;
    margin-bottom: 25px;
  }

  /* Set a style for the submit/register button */
  .registerbtn {
    background-color: #7300eb;
    border-radius: 25px;
    color: white;
    padding: 16px 20px;
    margin: 8px 0;
    border: none;
    cursor: pointer;
    width: 100%;
    opacity: 0.9;
  }

  .registerbtn:hover {
    opacity: 1;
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

  select {
    width: 100%;
    padding: 10px;
  }
</style>
