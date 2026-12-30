<script>
  import anime from 'animejs';
  import { onMount, onDestroy, createEventDispatcher } from 'svelte';

  export let posX = 0;
  export let posY = 0;
  let left = 0;
  let top = 0;
  export let element;
  export let hide = false;
  export let direction = 'top';
  export let delay = 0;

  const dispatch = createEventDispatcher();
  let completed = false;
  let targetEl = null;
  let startTimer;

  const mobile =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent,
    );

  if (direction) {
    if (direction === 'left') {
      left = -200;
      top = 0;
    } else if (direction === 'right') {
      left = 200;
      top = 0;
    } else if (direction === 'top') {
      left = 0;
      top = -200;
    } else if (direction === 'down') {
      left = 0;
      top = 200;
    }
  }

  const keyframes = [
    { scale: 1.0 },
    { scale: 1.0, translateX: left, translateY: top },
    { scale: 1.2 },
  ];

  const cirleKeyframes = [
    { scale: 10 },
    { scale: 10, translateX: left / 10, translateY: top / 10 },
    { opacity: 0 },
  ];

  function complete() {
    if (completed) return;
    completed = true;
    hide = true;
    dispatch('complete');
  }

  function animate() {
    anime({
      targets: '#cursor, #hand',
      scale: 1.2,
      keyframes,
      loop: true,
      duration: 1500,
      delay: 1000,
      easing: 'easeInSine',
    });

    anime({
      targets: '#circle',
      scale: 1.2,
      keyframes: cirleKeyframes,
      loop: true,
      duration: 1500,
      delay: 1000,
      easing: 'easeInSine',
    });

    anime({
      targets: '#box',
      translateX: posX,
      translateY: posY,
      loop: false,
      duration: 500,
      delay: 500,
      easing: 'easeInOutBack',
    });
  }

  onMount(() => {
    startTimer = setTimeout(() => {
      targetEl = document.getElementById(element);
      if (targetEl) {
        const pos = targetEl.getBoundingClientRect();
        if (posX === 0) posX = Number(pos.left) + Number(targetEl.offsetWidth) / 2;
        if (posY === 0) posY = Number(pos.top) + Number(targetEl.offsetHeight) / 2;
        targetEl.addEventListener('pointerup', complete, { once: true });
        targetEl.addEventListener('touchend', complete, { once: true });
        targetEl.addEventListener('click', complete, { once: true });
      }
      if (!hide) animate();
    }, delay);
  });

  onDestroy(() => {
    clearTimeout(startTimer);
    if (targetEl) {
      targetEl.removeEventListener('pointerup', complete);
      targetEl.removeEventListener('touchend', complete);
      targetEl.removeEventListener('click', complete);
    }
  });
</script>

<div id="box">
  {#if mobile}
    <img id="cursor" src="assets/svg/pointinghand.svg" alt="Pointing hand" />
  {:else}
    <img id="cursor" src="assets/svg/cursor.svg" alt="Cursur" />
  {/if}
  <div id="circle"></div>
</div>

<style>
  img {
    width: 100px;
    position: absolute;
    left: -30px;
    top: -20px;
    z-index: 1;
  }

  #circle {
    background-color: rgba(100, 100, 100, 0.4);
    position: absolute;
    left: -1px;
    top: -1px;
    width: 2px;
    height: 2px;
    border-radius: 50%;
    /*   border: 2px solid rgba(100,100,100,0.4); */
  }

  #box {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 150;
    pointer-events: none;
  }
</style>
