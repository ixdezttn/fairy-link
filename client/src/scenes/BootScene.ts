import Phaser from 'phaser';
import { Data, charKey, color, FONT } from '../core/data';
import { initI18n } from '../core/i18n';
import {
  makeBombTexture,
  makeCharacterTexture,
  makeDarknessSpotTexture,
  makeFrogTexture,
  makeIceTexture,
  makePoisonAppleTexture,
  makeSparkTexture,
  makeThornTexture,
  makeWildDwarfTexture,
} from '../core/placeholders';
import { queueThemeAudio } from '../core/audio';

/** 確保所有角色與干擾特效的佔位貼圖都已建立（已存在時會直接略過） */
export function ensureAllTextures(scene: Phaser.Scene): void {
  for (const c of Data.characters) makeCharacterTexture(scene, charKey(c.id), c.color, c.glyph);
  if (!scene.textures.exists('img_pumpkin')) {
    makeCharacterTexture(scene, charKey('pumpkin'), '#FF8A2B', '🎃');
  }
  if (!scene.textures.exists('img_frog')) {
    makeFrogTexture(scene, charKey('frog'));
  }
  if (!scene.textures.exists('img_bomb')) makeBombTexture(scene, 'img_bomb');
  if (!scene.textures.exists('img_thorn')) makeThornTexture(scene, 'img_thorn');
  if (!scene.textures.exists('img_ice')) makeIceTexture(scene, 'img_ice');
  if (!scene.textures.exists('img_wild_dwarf')) makeWildDwarfTexture(scene, 'img_wild_dwarf');
  if (!scene.textures.exists('img_poison_apple')) makePoisonAppleTexture(scene, 'img_poison_apple');
  makeDarknessSpotTexture(scene, 'img_darkness_spot');
  makeSparkTexture(scene, 'spark');
}

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    this.add
      .text(360, 640, 'Loading…', { fontFamily: FONT, fontSize: '36px', color: '#ffffff' })
      .setOrigin(0.5);
    this.load.json('cfg_game', 'config/game.json');
    this.load.json('cfg_balance', 'config/balance.json');
    this.load.json('cfg_characters', 'config/characters.json');
    this.load.json('cfg_attacks', 'config/attacks.json');
    this.load.json('loc_zh-TW', 'locales/zh-TW.json');
    this.load.json('loc_en', 'locales/en.json');
  }

  create(): void {
    Data.game = this.cache.json.get('cfg_game');
    Data.balance = this.cache.json.get('cfg_balance');
    Data.characters = this.cache.json.get('cfg_characters');
    Data.attacks = this.cache.json.get('cfg_attacks');
    initI18n({ 'zh-TW': this.cache.json.get('loc_zh-TW'), en: this.cache.json.get('loc_en') }, Data.game.defaultLocale);

    Data.themeBase = `themes/${Data.game.theme}`;
    this.load.json('cfg_theme', `${Data.themeBase}/theme.json`);
    this.load.once(Phaser.Loader.Events.COMPLETE, () => this.loadThemeAssets());
    this.load.start();
  }

  private loadThemeAssets(): void {
    Data.theme = this.cache.json.get('cfg_theme');
    const base = Data.themeBase;
    let queued = 0;

    for (const [id, path] of Object.entries(Data.theme.characters ?? {})) {
      if (path) {
        this.load.image(charKey(id), `${base}/${path}`);
        queued++;
      }
    }
    for (const [name, path] of Object.entries(Data.theme.images ?? {})) {
      if (path) {
        this.load.image(`img_${name}`, `${base}/${path}`);
        queued++;
      }
    }
    for (const path of Object.values(Data.theme.audio ?? {})) {
      if (path) queued++;
    }
    queueThemeAudio(this);

    if (queued === 0) {
      this.finish();
      return;
    }

    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      console.warn(`[theme] 找不到素材，改用佔位圖：${file.src}`);
    });
    this.load.once(Phaser.Loader.Events.COMPLETE, () => this.finish());
    this.load.start();
  }

  private finish(): void {
    ensureAllTextures(this);
    this.cameras.main.setBackgroundColor(color('background'));
    this.scene.start('Menu');
  }
}
