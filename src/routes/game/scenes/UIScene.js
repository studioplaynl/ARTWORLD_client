import i18next from 'i18next';
import { locale } from 'svelte-i18n';
import nl from '../../../language/nl/ui.json';
import en from '../../../language/en/ui.json';
import ru from '../../../language/ru/ui.json';
import ar from '../../../language/ar/ui.json';
import ManageSession from '../ManageSession';
import DebugFuntions from '../class/DebugFuntions';
import { dlog } from '../../../helpers/debugLog';
import {
  homeElement_Selected,
  Liked,
  isFullscreen,
} from '../../../storage';
import { Profile, HomeEditBarExpanded } from '../../../session';
import { getDeviceType, getScreenDimensions } from '../../../helpers/deviceDetection';
import { PlayerZoom, PlayerLocation, LivePlayerPos, MinimapMarkers } from '../playerState';
import { DEFAULT_HOME } from '../../../constants';
import CoordinatesTranslator from '../class/CoordinatesTranslator';
import { setLoader } from '../../../helpers/nakamaHelpers';


import * as Phaser from 'phaser';

i18next.init({
  lng: 'nl',
  resources: {
    en: {
      translation: en,
    },
    nl: {
      translation: nl,
    },
    ru: {
      translation: ru,
    },
    ar: {
      translation: ar,
    },
  },
});

let latestValue = null;

export default class UIScene extends Phaser.Scene {
  // currentLanguage;

  constructor() {
    super('UIScene');
    this.currentZoom = 1;

    // Debug Text mobile
    this.debugText = '';
    this.debugTextField = {};
    this.gameEditModeSignGraphic = {};

    this._lastMarkerScanTime = -Infinity;
    this._lastMarkerLocation = null;
    this._lastMarkerSignature = null;
  }

  async create() {
    const scene = ManageSession.currentScene;

    // we scale the game to the screen size in case we are on mobile
    // there we use .FIT scale mode but when we do fullscreen we resize the game to fill the screen
    const screenDimensions = getScreenDimensions() 
    this.scale.setGameSize(screenDimensions.cssWidth, screenDimensions.cssHeight);
    isFullscreen.subscribe((fullscreen) => {
      let timeout = null;
      if (fullscreen) { timeout = 300; } else { timeout = 700; }
        // Add a timeout to delay the resizing
        setTimeout(() => {
          const screenDimensions = getScreenDimensions();
          this.scale.setGameSize(screenDimensions.cssWidth, screenDimensions.cssHeight);
        }, timeout); // Adjust the timeout duration as needed
    });
    let countDisplay = 0;
    locale.subscribe((value) => {
      if (countDisplay === 0) {
        countDisplay++;
        return;
      }
      if (countDisplay > 0) {
        i18next.changeLanguage(value);
      }
      if (latestValue !== value) {
        scene.restart();
      }
      latestValue = value;
    });

    // ......... INPUT .....................................................................................
    // keyboard events caught for debug functions, edit mode
    this.input.keyboard.createCursorKeys();
    // .......... end INPUT ................................................................................

    // ......... DEBUG FUNCTIONS ...........................................................................
    this.events.on('gameEditMode', this.gameEditModeSign, this); // show edit mode indicator
    this.events.on('gameEditMode', this.editElementsScene, this); // make elements editable

    // keyboard events caught for debug functions, edit mode
    DebugFuntions.keyboard(this);
    // ......... end DEBUG FUNCTIONS .......................................................................

    this.camUI = this.cameras.main.setSize(this.sys.game.canvas.width, this.sys.game.canvas.height).setName('UICam');
    // zoom has to be 1 for the UI to be correct
    this.camUI.zoom = 1;

    //subscribe to zoom changes and pass it on the the current scene
    PlayerZoom.subscribe((zoom) => {
      if (!zoom) return;
      if (zoom === undefined) return;

      if (!ManageSession.currentScene) return;
      if (ManageSession.currentScene.gameCam === undefined) return;

      ManageSession.currentZoom = zoom;
      if (ManageSession.currentScene) {
        ManageSession.currentScene.gameCam.zoom = zoom;
      }
    });

    // to see the home location of the current user
    Profile.subscribe((value) => {
      if (!value) return;
      ManageSession.userHomeLocation = value.meta.Azc;
    });

    // Subscription and Event Emitter
    HomeEditBarExpanded.subscribe((value) => {
      if (!this.scene || value === undefined) return;
      this.game.events.emit('toggleHomeElement_Controls', value);
    });

    // this is the selected homeElement in homeEdit svelte Menu
    // when an image is selected we highlight the container in the scene
    // and make the container draggable etc
    homeElement_Selected.subscribe((value) => {
      if (!ManageSession.currentScene) return;
      // we emit a phaser game event
      this.game.events.emit('homeElement_Selected', value);
    });
    
    // Central Phaser Liked subscription
    // stored in ManageSession.lkedStore for central access
    Liked.subscribe((value) => {
      ManageSession.likedStore = value;
    });
    Liked.get();

    PlayerLocation.subscribe((value) => {
      if (!value) return;
      if (!ManageSession.currentScene) return;
      setLoader(false);
    });

    // to make the UI scene always on top of other scenes
    this.scene.bringToTop();
  } // create

  update(time) {
    const scene = ManageSession.currentScene;
    if (
      !scene ||
      !scene.sys?.isActive() ||
      !scene.player ||
      !scene.worldSize?.x ||
      !scene.worldSize?.y
    ) {
      return;
    }

    const locationKey = `${scene.scene?.key || ''}:${scene.location || ''}`;
    const { x, y } = scene.player;
    if (typeof x === 'number' && typeof y === 'number') {
      const dx = Math.abs(x - (this._lastReportedX ?? -Infinity));
      const dy = Math.abs(y - (this._lastReportedY ?? -Infinity));
      if (locationKey !== this._lastReportedLocation || dx > 15 || dy > 15) {
        this._lastReportedLocation = locationKey;
        this._lastReportedX = x;
        this._lastReportedY = y;
        LivePlayerPos.set({
          x: Math.round(CoordinatesTranslator.phaser2DToArtworldX(scene.worldSize.x, x)),
          y: Math.round(CoordinatesTranslator.phaser2DToArtworldY(scene.worldSize.y, y)),
        });
      }
    }

    const now = typeof time === 'number' ? time : performance.now();
    const locationChanged = locationKey !== this._lastMarkerLocation;
    if (locationChanged || now - this._lastMarkerScanTime >= 800) {
      if (locationChanged) {
        this._lastMarkerLocation = locationKey;
        this._lastMarkerSignature = null;
      }
      this._lastMarkerScanTime = now;
      this.scanMinimapMarkers(scene);
    }
  }

  scanMinimapMarkers(scene) {
    const worldW = scene.worldSize?.x;
    const worldH = scene.worldSize?.y;
    if (!worldW || !worldH) return;

    const round3 = (val) => Math.round(Math.max(0, Math.min(1, val)) * 1000) / 1000;
    const markers = [];
    const seen = new Set();

    const addMarker = (obj, kind) => {
      if (!obj || obj.active === false) return;
      if (typeof obj.x !== 'number' || typeof obj.y !== 'number') return;
      if (!Number.isFinite(obj.x) || !Number.isFinite(obj.y)) return;

      const u = round3(obj.x / worldW);
      const v = round3(obj.y / worldH);
      const key = `${kind}:${u}:${v}`;
      if (seen.has(key)) return;
      seen.add(key);
      markers.push({ u, v, kind });
    };

    const children = scene.children?.list;
    if (Array.isArray(children)) {
      for (let i = 0; i < children.length; i++) {
        const obj = children[i];
        if (!obj) continue;
        if (obj.locationDestination !== undefined || obj.userHome !== undefined) {
          const kind = obj.locationDestination === DEFAULT_HOME ? 'house' : 'portal';
          addMarker(obj, kind);
        }
      }
    }

    if (scene.scene?.key === DEFAULT_HOME) {
      const artGroups = [
        scene.homeElements_Drawing_Group,
        scene.homeElements_Stopmotion_Group,
        scene.homeElements_Animal_Group,
        scene.homeElements_Flower_Group,
        scene.drawingGroup,
        scene.stopmotionGroup,
      ];
      for (let g = 0; g < artGroups.length; g++) {
        const group = artGroups[g];
        if (!group?.getChildren) continue;
        const items = group.getChildren();
        for (let i = 0; i < items.length; i++) {
          addMarker(items[i], 'art');
        }
      }
    }

    const signature = markers.map((m) => `${m.kind}:${m.u}:${m.v}`).join('|');
    if (signature !== this._lastMarkerSignature) {
      this._lastMarkerSignature = signature;
      MinimapMarkers.set(markers);
    }
  }


  editElementsScene(arg) {
    const scene = ManageSession.currentScene;
    dlog('editElementsScene arg:', arg);

    switch (arg) {
      case 'on':
        // ManageSession.gameEditMode is already set in Debugkeys
        // we restart the scene with the new flag
        scene.scene.restart();
        break;

      case 'off':
        // ManageSession.gameEditMode is already set in Debugkeys
        // we restart the scene with the new flag
        scene.scene.restart();
        break;

      default:
        break;
    }
  }

  reloadHomeElements(){
    // const value = get(homeElements_Store);
    this.game.events.emit('homeElements_show');
  }

  gameEditModeSign(arg) {
    const { width } = this.sys.game.canvas;
    // let height = this.sys.game.canvas.height

    switch (arg) {
      case 'on':
        this.gameEditModeSignGraphic = this.add.graphics();
        this.gameEditModeSignGraphic.fillStyle(0xff0000, 1);
        //  32px radius on the corners
        this.gameEditModeSignGraphic.fillRoundedRect(width / 2, 20, 100, 40, 8);
        this.gameEditModeSignText = this.add.text(width / 2 + 50, 20 + 20, 'edit mode').setOrigin(0.5);
        break;

      case 'off':
        dlog('gameEditMode received', arg);
        this.gameEditModeSignGraphic.destroy();
        this.gameEditModeSignText.destroy();
        break;

      default:
        break;
    }
  } // end gameEditModeSign

  isSmallScreen() {
    const deviceType = getDeviceType();
    return deviceType === 'mobile' || deviceType === 'tablet';
  }
}
