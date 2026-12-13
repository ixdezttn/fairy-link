import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { SelectScene } from './scenes/SelectScene';
import { LobbyScene } from './scenes/LobbyScene';
import { GameScene } from './scenes/GameScene';
import { ResultScene } from './scenes/ResultScene';
import { TutorialScene } from './scenes/TutorialScene';

// 固定邏輯解析度 720×1280（直式），依螢幕等比例縮放
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#2a1f3d',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 720,
    height: 1280,
  },
  physics: {
    default: 'matter',
    matter: {
      gravity: { x: 0, y: 1.4 },
      positionIterations: 8,
      velocityIterations: 6,
      debug: false,
    },
  },
  input: { activePointers: 2 },
  scene: [BootScene, MenuScene, SelectScene, LobbyScene, GameScene, ResultScene, TutorialScene],
});

if (import.meta.env.DEV) (window as unknown as { __game: Phaser.Game }).__game = game;
