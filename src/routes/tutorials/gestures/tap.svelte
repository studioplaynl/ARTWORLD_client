<script>
  import anime from 'animejs';
  import { onMount, onDestroy, createEventDispatcher } from 'svelte';

  export let posX = 0;
  export let posY = 0;
  export let element;
  export let hide = false;
  export let doubleTap = false;
  export let delay = 0;
  export let num = 0;

  const dispatch = createEventDispatcher();
  let completed = false;
  let targetEl = null;
  let startTimer;

  const mobile =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent,
    );

  let keyframes = [{ scale: 0.9 }, { scale: 1.0 }];

  let cirleKeyframes = [{ scale: 20 }, { scale: 0 }];

  if (doubleTap) {
    keyframes = [
      { scale: 0.9 },
      { scale: 1.0 },
      { scale: 0.9 },
      { scale: 1.0 },
    ];

    cirleKeyframes = [{ scale: 20 }, { scale: 0 }, { scale: 20 }];
  }

  function complete() {
    if (completed) return;
    completed = true;
    hide = true;
    dispatch('complete');
  }

  function animate() {
    anime({
      targets: `#cursor${num}`,
      scale: 1.2,
      keyframes,
      loop: true,
      duration: 500,
      delay: 1000,
    });

    anime({
      targets: `#circle${num}`,
      scale: 1.2,
      keyframes: cirleKeyframes,
      loop: true,
      duration: 500,
      delay: 1000,
      easing: 'easeOutQuart',
    });

    anime({
      targets: `#box${num}`,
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

<div id="box{num}" class="cursorBox">
  {#if mobile}
    <img
      id="cursor{num}"
      class="cursor"
      src="assets/svg/pointinghand.svg"
      alt="Pointing hand"
    />
  {:else}
    <img
      id="cursor{num}"
      class="cursor"
      src="assets/svg/cursor.svg"
      alt="Cursor"
    />
  {/if}
  <div id="circle{num}" class="circle"></div>
</div>

<style>
  img {
    width: 100px;
    position: absolute;
    left: -30px;
    top: -20px;
    z-index: 1;
    pointer-events: none;
  }

  .circle {
    background-color: rgba(100, 100, 100, 0.4);
    position: absolute;
    left: -1px;
    top: -1px;
    width: 2px;
    height: 2px;
    border-radius: 50%;
    pointer-events: none;
  }

  .cursorBox {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 150;
    pointer-events: none;
  }
</style>
