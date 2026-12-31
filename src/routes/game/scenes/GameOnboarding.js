import { get } from 'svelte/store';
import { Profile } from '../../../session';
import ManageSession from '../ManageSession';
import { listObjects } from '../../../helpers/nakamaHelpers';
import { DEFAULT_SCENE, DEFAULT_WORLD_SPAWN } from '../../../constants';
import { dlog } from '../../../helpers/debugLog';
import { checkIfLocationLooksLikeAHouse } from '../helpers/UrlHelpers';
import Navigation from '../helpers/Navigation';

import * as Phaser from 'phaser';

export default class GameOnboarding extends Phaser.Scene {
  constructor() {
    super('GameOnboarding');
  }

  async create() {
    const profile = get(Profile);
    const initial = Navigation.resolveInitialGameState(profile);

    let targetScene = initial.scene;
    let targetHouse = initial.house;

    if (targetHouse && checkIfLocationLooksLikeAHouse(targetHouse)) {
      try {
        await listObjects('home', targetHouse, 1);
      } catch (err) {
        // No objects found for this ID, switch to default scene via replace (no extra history entry)
        dlog(`This ID (${targetHouse}) has no objects, switching to default scene`);
        targetScene = DEFAULT_SCENE;
        targetHouse = null;
        if (!initial.isDeepLinkedOverlay) {
          Navigation.navigateToWorld(DEFAULT_SCENE, {
            x: DEFAULT_WORLD_SPAWN.x,
            y: DEFAULT_WORLD_SPAWN.y,
            replace: true,
          });
        }
      }
    }

    await this.launchGame(targetScene, targetHouse);
  }

  async launchGame(targetScene, targetHouse) {
    dlog('Launch: ', targetScene, targetHouse);

    try {
      dlog('START CREATE SOCKET');
      await ManageSession.createSocket();
      await ManageSession.waitForConnection();

      this.scene.start(targetScene, targetHouse ? { user_id: targetHouse } : undefined);
      this.scene.launch('UIScene');

      await Navigation.setPhaserReady({
        scene: targetScene,
        house: targetHouse || null,
      });
    } catch (error) {
      dlog('Failed to launch game:', error);
      throw error;
    }
  }
}
