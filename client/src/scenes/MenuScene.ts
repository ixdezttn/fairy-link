import Phaser from 'phaser';
import { normalizeRoomCode } from '@shared/protocol';
import { Data, charKey, color, Store } from '../core/data';
import { t, toggleLocale } from '../core/i18n';
import { createButton, createMuteButton, makeText } from '../ui/widgets';
import { playBgm } from '../core/audio';
import { Net } from '../net/NetClient';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create(): void {
    // 若玩家是點擊分享連結 (?room=K7Q2) 進來，直接導向加入房間畫面
    const urlCode = normalizeRoomCode(new URLSearchParams(window.location.search).get('room') || '');
    if (urlCode.length === 4 && !Net.isConnected) {
      this.scene.start('Lobby', { mode: 'join', prefillCode: urlCode });
      return;
    }

    drawBackground(this);
    playBgm(this);

    // 標題
    const title = makeText(this, 360, 255, t('title'), 92, color('primary'), {
      stroke: '#ffffff',
      strokeThickness: 14,
    });
    makeText(this, 360, 345, t('subtitle'), 38, color('accent'));
    this.tweens.add({ targets: title, scale: 1.04, yoyo: true, repeat: -1, duration: 1200, ease: 'Sine.inOut' });

    // 12 位童話角色雙排遊行
    const chars = Data.characters;
    const perRow = Math.ceil(chars.length / 2);
    chars.forEach((c, i) => {
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const countInRow = row === 0 ? perRow : chars.length - perRow;
      const span = 560;
      const startX = 360 - span / 2;
      const x = countInRow > 1 ? startX + (col * span) / (countInRow - 1) : 360;
      const baseY = row === 0 ? 465 : 570;
      const img = this.add.image(x, baseY, charKey(c.id)).setDisplaySize(80, 80);
      this.tweens.add({
        targets: img,
        y: baseY - 22,
        yoyo: true,
        repeat: -1,
        duration: 520,
        delay: i * 85,
        ease: 'Sine.inOut',
      });
    });

    createButton(this, 360, 720, 460, 98, t('menu.solo'), () => this.scene.start('Select', { mode: 'solo' }));
    createButton(this, 360, 845, 460, 98, t('menu.ai'), () => this.scene.start('Select', { mode: 'ai' }), {
      color: '#FF8A4C',
    });
    createButton(this, 240, 975, 220, 94, t('menu.create'), () => this.scene.start('Lobby', { mode: 'create' }), {
      color: color('accent'),
      fontSize: 30,
    });
    createButton(this, 480, 975, 220, 94, t('menu.join'), () => this.scene.start('Lobby', { mode: 'join' }), {
      color: color('accent'),
      fontSize: 30,
    });

    createButton(this, 360, 1100, 460, 84, t('menu.tutorial'), () => this.scene.start('Tutorial'), {
      color: '#ffffff',
      textColor: color('text'),
      fontSize: 30,
    });

    makeText(this, 360, 1190, t('menu.best', { score: Store.best.toLocaleString() }), 28);

    // 音效開關（左上）+ 語言切換（右上）
    createMuteButton(this, 80, 70);
    createButton(
      this,
      590,
      70,
      220,
      68,
      t('lang.switch'),
      () => {
        toggleLocale();
        this.scene.restart();
      },
      { fontSize: 26, color: '#ffffff', textColor: color('text') },
    );

    makeText(this, 360, 1240, 'v1.0 battle edition', 20, '#b8a9c9');
  }
}

/** 共用背景：主題包有背景圖就用，沒有就畫星星點點 */
export function drawBackground(scene: Phaser.Scene): void {
  scene.cameras.main.setBackgroundColor(color('background'));
  if (scene.textures.exists('img_background')) {
    scene.add.image(360, 640, 'img_background').setDisplaySize(720, 1280);
    return;
  }
  const g = scene.add.graphics();
  const rnd = new Phaser.Math.RandomDataGenerator(['fairy']);
  for (let i = 0; i < 40; i++) {
    g.fillStyle(rnd.pick([0xffd6e7, 0xe5dcff, 0xfff0b3]), 0.8);
    g.fillCircle(rnd.between(0, 720), rnd.between(0, 1280), rnd.between(4, 14));
  }
}
