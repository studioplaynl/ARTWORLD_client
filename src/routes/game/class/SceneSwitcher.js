import ManageSession from '../ManageSession';
import { dlog, dwarn } from '../../../helpers/debugLog';
import { DEFAULT_HOME } from '../../../constants';
import { Error, ShowHomeEditBar } from '../../../session';
import { setLoader } from '../../../helpers/nakamaHelpers';

/**
 * Serialized Phaser scene & Nakama realtime stream controller.
 * Driven explicitly by Navigation.js (no direct store subscriptions).
 *
 * Handles:
 *  - Scene → Scene transitions (including Home A → Home B)
 *  - Game ↔ Art App pause/resume + stream switching (including App A → App B)
 *  - Game ↔ <Router> page pause/resume + clean stream leave/rejoin
 */
class SceneSwitcher {
  constructor() {
    this.activeLocation = { scene: null, house: null };
    this.activeStreamKey = null;
    this.pausedForOverlay = false;
    this.pausedSceneKey = null;
    this.pausedScene = null;
    this._queue = Promise.resolve();
  }

  getStreamKey(scene, house = null) {
    if (!scene) return null;
    if (scene === DEFAULT_HOME && house) {
      return house;
    }
    return scene;
  }

  setInitialActive({ scene, house = null }) {
    this.activeLocation = { scene, house: house || null };
    this.activeStreamKey = this.getStreamKey(scene, house);
    this.pausedForOverlay = false;
    this.pausedSceneKey = null;
    this.pausedScene = null;
  }

  getDebugState() {
    return {
      activeLocation: { ...this.activeLocation },
      activeStreamKey: this.activeStreamKey,
      pausedForOverlay: this.pausedForOverlay,
      pausedSceneKey: this.pausedSceneKey,
    };
  }

  _enqueue(task) {
    this._queue = this._queue
      .then(() => task())
      .catch((err) => {
        dwarn('SceneSwitcher queued task error:', err);
      });
    return this._queue;
  }

  enterGame({ scene, house = null }) {
    const normalizedHouse = scene === DEFAULT_HOME ? house || null : null;
    return this._enqueue(() => this._doEnterGame({ scene, house: normalizedHouse }));
  }

  pauseForApp(appName) {
    return this._enqueue(() => this._doPauseForOverlay(appName));
  }

  pauseForPage() {
    return this._enqueue(() => this._doPauseForOverlay(null));
  }

  ensureGameAwake() {
    const scene = this.pausedScene || ManageSession.currentScene;
    if (!scene || this.pausedForOverlay) return;
    if (scene.game?.loop?.sleeping) {
      scene.game.loop.wake();
    }
    if (scene.scene?.isPaused?.()) {
      scene.scene.resume();
    }
    scene.physics?.resume?.();
    if (scene.input) scene.input.enabled = true;
  }

  async _doEnterGame({ scene: targetScene, house: targetHouse }) {
    if (!targetScene || targetScene === 'logout') return;
    if (targetScene === DEFAULT_HOME && !targetHouse) return;

    const targetStreamKey = this.getStreamKey(targetScene, targetHouse);
    const sameLocation =
      this.activeLocation.scene === targetScene &&
      this.activeLocation.house === targetHouse;

    // Case 1: Returning from an Art App or <Router> page to the exact same paused scene
    if (this.pausedForOverlay && sameLocation) {
      const sceneToResume =
        this.pausedScene ||
        ManageSession.currentScene ||
        (this.pausedSceneKey && ManageSession.game?.scene?.getScene(this.pausedSceneKey));

      if (sceneToResume) {
        dlog('SceneSwitcher: resuming paused scene:', sceneToResume.scene.key);
        sceneToResume.game?.loop?.wake();
        if (sceneToResume.scene?.isPaused?.()) {
          sceneToResume.scene.resume();
        }
        sceneToResume.physics?.resume?.();
        if (sceneToResume.input) {
          sceneToResume.input.enabled = true;
        }
      }

      this.pausedForOverlay = false;
      this.pausedScene = null;
      this.pausedSceneKey = null;

      await this.switchStream(targetStreamKey);
      return;
    }

    // Case 2: Already active on the exact same scene & house (position/zoom change only)
    if (!this.pausedForOverlay && sameLocation) {
      return;
    }

    // Case 3: Switching to a different scene or a different user's home
    const currentScene =
      this.pausedScene ||
      ManageSession.currentScene ||
      (this.activeLocation.scene &&
        ManageSession.game?.scene?.getScene(this.activeLocation.scene));

    if (!currentScene) {
      dwarn('SceneSwitcher: no currentScene available to start', targetScene);
      return;
    }

    if (this.pausedForOverlay) {
      currentScene.game?.loop?.wake();
      if (currentScene.scene?.isPaused?.()) {
        currentScene.scene.resume();
      }
      this.pausedForOverlay = false;
      this.pausedScene = null;
      this.pausedSceneKey = null;
    }

    if (targetScene !== DEFAULT_HOME) {
      ShowHomeEditBar.set(false);
    }

    setLoader(true);

    try {
      dlog(
        'SceneSwitcher: switching',
        this.activeLocation.scene,
        this.activeLocation.house,
        '→',
        targetScene,
        targetHouse,
      );

      if (targetScene === DEFAULT_HOME && targetHouse) {
        currentScene.scene.start(targetScene, { user_id: targetHouse });
      } else {
        currentScene.scene.start(targetScene);
      }

      this.activeLocation = { scene: targetScene, house: targetHouse };

      await this.switchStream(targetStreamKey);
    } finally {
      setLoader(false);
    }
  }

  async _doPauseForOverlay(overlayStreamKey) {
    if (!this.pausedForOverlay) {
      const scene =
        ManageSession.currentScene ||
        (this.activeLocation.scene &&
          ManageSession.game?.scene?.getScene(this.activeLocation.scene));

      if (scene) {
        this.pausedSceneKey = scene.scene?.key || this.activeLocation.scene;
        this.pausedScene = scene;
        dlog('SceneSwitcher: pausing scene for overlay:', this.pausedSceneKey);

        scene.game?.loop?.sleep();
        scene.physics?.pause?.();
        if (scene.scene && !scene.scene.isPaused()) {
          scene.scene.pause();
        }
      }
      this.pausedForOverlay = true;
    }

    await this.switchStream(overlayStreamKey);
  }

  async switchStream(nextStreamKey) {
    const prevStreamKey = this.activeStreamKey;
    if (prevStreamKey === nextStreamKey) return;

    if (!ManageSession.socket || !ManageSession.socketIsConnected) {
      this.activeStreamKey = nextStreamKey;
      return;
    }

    if (prevStreamKey) {
      try {
        const data = await ManageSession.socket.rpc('leave', prevStreamKey);
        if (data?.id === 'leave' && data?.payload === 'Success') {
          dlog('SceneSwitcher: left stream:', prevStreamKey);
        }
      } catch (err) {
        dwarn('SceneSwitcher: leave stream error:', prevStreamKey, err);
        Error.set('Something went wrong with the Socket', err);
      }

      // Clear connected online players from the previous stream
      ManageSession.allConnectedUsers.forEach((element) => {
        try {
          element.destroy();
        } catch (e) {
          // Ignore already-destroyed sprites after scene shutdown
        }
      });
      ManageSession.allConnectedUsers.length = 0;
    }

    this.activeStreamKey = nextStreamKey;

    if (nextStreamKey) {
      try {
        dlog('SceneSwitcher: joining stream:', nextStreamKey);
        await ManageSession.getStreamUsers('join', nextStreamKey);
        dlog('SceneSwitcher: joined stream:', nextStreamKey);
      } catch (err) {
        dwarn('SceneSwitcher: join stream error:', nextStreamKey, err);
        Error.set('Something went wrong with the Socket', err);
      }
    }
  }
}

export default new SceneSwitcher();
