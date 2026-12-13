import Phaser from 'phaser';
import { Data, charKey, color, getChar, hex, Store, FONT } from '../core/data';
import { loc, t } from '../core/i18n';
import { createButton, makeText } from '../ui/widgets';
import { playChainStepSfx, playSfx } from '../core/audio';
import type { AiDifficulty } from '../game/AiRival';
import { drawBackground } from './MenuScene';

const COLS = 4;
const CARD_W = 156;
const CARD_H = 172;

export class SelectScene extends Phaser.Scene {
  private mode: 'solo' | 'ai' = 'solo';
  private difficulty: AiDifficulty = 'normal';
  private selected = '';
  private cards: { id: string; frame: Phaser.GameObjects.Graphics; x: number; y: number }[] = [];
  private diffFrames: { diff: AiDifficulty; bg: Phaser.GameObjects.Graphics; txt: Phaser.GameObjects.Text }[] = [];

  // 下方選中主角詳情面板元件
  private detailBox?: Phaser.GameObjects.Graphics;
  private detailAvatar?: Phaser.GameObjects.Image;
  private detailName?: Phaser.GameObjects.Text;
  private detailStory?: Phaser.GameObjects.Text;
  private detailSkill?: Phaser.GameObjects.Text;
  private detailDesc?: Phaser.GameObjects.Text;

  constructor() {
    super('Select');
  }

  init(data?: { mode?: 'solo' | 'ai'; difficulty?: AiDifficulty }): void {
    this.mode = data?.mode === 'ai' ? 'ai' : 'solo';
    this.difficulty = data?.difficulty ?? Store.aiDifficulty;
  }

  create(): void {
    drawBackground(this);
    this.cards = [];
    this.diffFrames = [];

    const ids = Data.characters.map((c) => c.id);
    this.selected = Store.lastHero && ids.includes(Store.lastHero) ? Store.lastHero : ids[0];

    const isAi = this.mode === 'ai';
    makeText(this, 395, 72, t(isAi ? 'select.aiTitle' : 'select.title'), isAi ? 46 : 52, color('primary'), {
      stroke: '#ffffff',
      strokeThickness: 10,
    });
    createButton(this, 100, 72, 150, 60, t('common.back'), () => this.scene.start('Menu'), {
      fontSize: 25,
      color: '#ffffff',
      textColor: color('text'),
    });

    if (isAi) {
      this.buildDifficultyBar();
    }

    const startY = isAi ? 298 : 258;
    const rowStep = isAi ? 188 : 198;

    Data.characters.forEach((c, i) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const x = 102 + col * 172;
      const y = startY + row * rowStep;

      const frame = this.add.graphics();
      const img = this.add.image(x, y - 24, charKey(c.id)).setDisplaySize(86, 86);
      makeText(this, x, y + 40, loc(c.name), 22);
      makeText(this, x, y + 66, loc(c.skill.name), 16, c.color);

      const hit = this.add.zone(x, y, CARD_W, CARD_H).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => {
        this.selected = c.id;
        this.refresh();
        playChainStepSfx(this, (i % 12) + 1);
        this.tweens.add({ targets: img, scale: img.scale * 1.16, yoyo: true, duration: 120 });
      });
      this.cards.push({ id: c.id, frame, x, y });
    });

    this.buildDetailPanel(isAi ? 968 : 950);
    this.refresh();

    createButton(this, 360, 1188, 420, 98, t('select.start'), () => {
      Store.lastHero = this.selected;
      if (isAi) Store.aiDifficulty = this.difficulty;
      this.scene.start('Game', {
        mainId: this.selected,
        mode: this.mode,
        aiDifficulty: this.difficulty,
      });
    });
  }

  private buildDetailPanel(cy: number): void {
    this.detailBox = this.add.graphics();
    this.detailAvatar = this.add.image(126, cy, charKey(this.selected)).setDisplaySize(122, 122);
    this.tweens.add({
      targets: this.detailAvatar,
      y: cy - 8,
      yoyo: true,
      repeat: -1,
      duration: 650,
      ease: 'Sine.inOut',
    });

    this.detailName = this.add
      .text(210, cy - 72, '', {
        fontFamily: FONT,
        fontSize: '30px',
        color: color('text'),
        fontStyle: 'bold',
      })
      .setOrigin(0, 0.5);

    this.detailStory = this.add
      .text(210, cy - 38, '', {
        fontFamily: FONT,
        fontSize: '18px',
        color: '#8e7da0',
      })
      .setOrigin(0, 0.5);

    this.detailSkill = this.add
      .text(210, cy + 2, '', {
        fontFamily: FONT,
        fontSize: '23px',
        color: color('primary'),
        fontStyle: 'bold',
      })
      .setOrigin(0, 0.5);

    this.detailDesc = this.add
      .text(210, cy + 52, '', {
        fontFamily: FONT,
        fontSize: '20px',
        color: '#5a486e',
        wordWrap: { width: 455, useAdvancedWrap: true },
      })
      .setOrigin(0, 0.5);
  }

  private buildDifficultyBar(): void {
    const options: { diff: AiDifficulty; labelKey: string; activeCol: number }[] = [
      { diff: 'easy', labelKey: 'select.easy', activeCol: 0x4cc97a },
      { diff: 'normal', labelKey: 'select.normal', activeCol: 0xff8a4c },
      { diff: 'hard', labelKey: 'select.hard', activeCol: 0xe94e77 },
    ];

    options.forEach((opt, idx) => {
      const x = 165 + idx * 195;
      const y = 158;
      const w = 180;
      const h = 58;
      const bg = this.add.graphics();
      const txt = makeText(this, x, y, t(opt.labelKey), 24);
      const zone = this.add.zone(x, y, w, h).setInteractive({ useHandCursor: true });
      zone.on('pointerup', () => {
        this.difficulty = opt.diff;
        Store.aiDifficulty = opt.diff;
        playSfx(this, 'button');
        this.refreshDifficultyBar(options);
      });
      this.diffFrames.push({ diff: opt.diff, bg, txt });
    });

    this.refreshDifficultyBar(options);
  }

  private refreshDifficultyBar(options: { diff: AiDifficulty; activeCol: number }[]): void {
    const w = 180;
    const h = 58;
    this.diffFrames.forEach((item, idx) => {
      const x = 165 + idx * 195;
      const y = 158;
      const on = item.diff === this.difficulty;
      const col = options[idx].activeCol;
      item.bg.clear();
      item.bg.fillStyle(0x000000, 0.08);
      item.bg.fillRoundedRect(x - w / 2, y - h / 2 + 4, w, h, 29);
      item.bg.fillStyle(on ? col : 0xffffff, 1);
      item.bg.fillRoundedRect(x - w / 2, y - h / 2, w, h, 29);
      if (!on) {
        item.bg.lineStyle(3, 0xeadff0, 1);
        item.bg.strokeRoundedRect(x - w / 2, y - h / 2, w, h, 29);
      }
      item.txt.setColor(on ? '#ffffff' : color('text'));
    });
  }

  private refresh(): void {
    Data.characters.forEach((c, i) => {
      const { frame: g, x, y } = this.cards[i];
      const on = c.id === this.selected;
      g.clear();
      g.fillStyle(0x000000, 0.08);
      g.fillRoundedRect(x - CARD_W / 2, y - CARD_H / 2 + 5, CARD_W, CARD_H, 24);
      g.fillStyle(0xffffff, 1);
      g.fillRoundedRect(x - CARD_W / 2, y - CARD_H / 2, CARD_W, CARD_H, 24);
      g.lineStyle(on ? 7 : 3, on ? hex(c.color) : 0xeadff0, 1);
      g.strokeRoundedRect(x - CARD_W / 2, y - CARD_H / 2, CARD_W, CARD_H, 24);
    });

    const hero = getChar(this.selected);
    const cy = this.mode === 'ai' ? 968 : 950;
    if (this.detailBox) {
      this.detailBox.clear();
      this.detailBox.fillStyle(0x000000, 0.08);
      this.detailBox.fillRoundedRect(30, cy - 105 + 6, 660, 210, 32);
      this.detailBox.fillStyle(0xffffff, 1);
      this.detailBox.fillRoundedRect(30, cy - 105, 660, 210, 32);
      this.detailBox.lineStyle(5, hex(hero.color), 1);
      this.detailBox.strokeRoundedRect(30, cy - 105, 660, 210, 32);
    }
    this.detailAvatar?.setTexture(charKey(hero.id)).setDisplaySize(122, 122);
    this.detailName?.setText(loc(hero.name));
    this.detailStory?.setText(loc(hero.story));
    this.detailSkill?.setText(t('select.skill', { name: loc(hero.skill.name) })).setColor(hero.color);
    this.detailDesc?.setText(loc(hero.skill.desc));
  }
}
