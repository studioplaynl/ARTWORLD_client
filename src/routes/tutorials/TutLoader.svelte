<script>
    /**
 * @file TutLoader.svelte
 * @author Lindsey, Maarten
 *
 *  What is this file for?
 *  ======================
 *  TutLoader.svelte shows a tutorial if certain Achievements are not yet unlocked
 *
 */
  import { onMount, onDestroy } from 'svelte';
  import Tap from './gestures/tap.svelte';
  import Swipe from './gestures/swipe.svelte';

  import { Tutorial, CurrentApp } from '../../session';
  import { Achievements } from '../../storage';
  import { dlog } from '../../helpers/debugLog';

  let current = 0;
  let sequence = [];

  const unsubscribeTutorial = Tutorial.subscribe((value) => {
    if (value && value.length > 0) {
      sequence = value;
      current = 0;
    } else {
      sequence = [];
      current = 0;
    }
  });

  function advanceStep() {
    current += 1;
    while (current < sequence.length && sequence[current]?.type === 'achievement') {
      Achievements.create(sequence[current].name, {});
      current += 1;
    }
    if (current >= sequence.length) {
      Tutorial.set([]);
    }
  }

  let firstLoginTimer;
  let onboardTimer;

  onMount(() => {
    Achievements.get()
      .then((result) => {
        dlog('achievements result', result);

        if ($CurrentApp === 'game') {
          firstLoginTimer = setTimeout(() => {
            if (!Achievements.find('firstLogin')) {
              Achievements.create('firstLogin', {});
            }
          }, 1500);

          onboardTimer = setTimeout(() => {
            dlog('current loaded', $Achievements);
            if (!Achievements.find('onboardMove')) {
              $Tutorial = [
                {
                  type: 'swipe',
                  direction: 'right',
                  element: 'phaserId',
                  posX: window.innerWidth / 2,
                  posY: window.innerHeight / 2 - 100,
                  delay: 500,
                },
                {
                  type: 'tap',
                  doubleTap: true,
                  element: 'phaserId',
                  posX: window.innerWidth / 2 - 150,
                  posY: window.innerHeight / 2 - 200,
                  delay: 500,
                },
                { type: 'achievement', name: 'onboardMove' },
              ];
            }
          }, 4000);
        }
      })
      .catch((error) => {
        dlog('Error:', error);
      });
  });

  onDestroy(() => {
    unsubscribeTutorial();
    clearTimeout(firstLoginTimer);
    clearTimeout(onboardTimer);
  });

  $: activeStep = sequence[current];
</script>

{#if activeStep}
  {#if activeStep.type === 'tap'}
    {#key current}
      <Tap
        num="{current}"
        element="{activeStep.element}"
        doubleTap="{activeStep.doubleTap}"
        posY="{activeStep.posY}"
        posX="{activeStep.posX}"
        delay="{activeStep.delay}"
        on:complete="{advanceStep}"
      />
    {/key}
  {:else if activeStep.type === 'swipe'}
    {#key current}
      <Swipe
        element="{activeStep.element}"
        direction="{activeStep.direction}"
        posY="{activeStep.posY}"
        posX="{activeStep.posX}"
        delay="{activeStep.delay}"
        on:complete="{advanceStep}"
      />
    {/key}
  {/if}
{/if}
