import Phaser from 'phaser';
import { Data, charKey, color, hex, FONT } from '../core/data';
import { loc, t } from '../core/i18n';
import { playSfx } from '../core/audio';
import { createButton, makeText } from '../ui/widgets';
import { drawBackground } from './MenuScene';

type Tab = 'basic' | 'heroes' | 'attacks';

const VIEW_TOP = 222;
const VIEW_BOTTOM = 1262;
const CARD_X = 30;
const CARD_W = 660;

/** 干擾圖示：有對應貼圖的用貼圖，其餘用 emoji */
const ATTACK_TEXTURES: Record<string, string> = {
  freeze: 'img_ice',
  thorns: 'img_thorn',
  pumpkin: 'char_pumpkin',
  poison_apple: 'img_poison_apple',
  frog_curse: 'char_frog',
};

export class TutorialScene extends Phaser.Scene {
  private tab: Tab = 'basic';
  private content!: Phaser.GameObjects.Container;
  private contentHeight = 0;
  private scrollY = 0;
  private dragStartY: number | null = null;
  private dragStartScroll = 0;
  private tabGfx: { tab: Tab; bg: Phaser.GameObjects.Graphics; txt: Phaser.GameObjects.Text }[] = [];
  private scrollBar!: Phaser.GameObjects.Graphics;

  constructor() {
    super('Tutorial');
  }

  init(data?: { tab?: Tab }): void {
    this.tab = data?.tab ?? 'basic';
    this.scrollY = 0;
    this.tabGfx = [];
  }

  create(): void {
    drawBackground(this);

    // 內容區（可上下捲動）
    this.content = this.add.container(0, VIEW_TOP);
    const maskShape = this.make.graphics({ x: 0, y: 0 }, false);
    maskShape.fillStyle(0xffffff, 1);
    maskShape.fillRect(0, VIEW_TOP, 720, VIEW_BOTTOM - VIEW_TOP);
    this.content.setMask(maskShape.createGeometryMask());
    this.scrollBar = this.add.graphics().setDepth(5);

    // 上方標題列（蓋在內容上方）
    const header = this.add.graphics().setDepth(10);
    header.fillStyle(hex(color('background')), 1);
    header.fillRect(0, 0, 720, VIEW_TOP - 8);
    const title = makeText(this, 400, 70, t('tut.title'), 52, color('primary'), {
      stroke: '#ffffff',
      strokeThickness: 10,
    }).setDepth(11);
    const back = createButton(this, 100, 70, 150, 60, t('common.back'), () => this.scene.start('Menu'), {
      fontSize: 25,
      color: '#ffffff',
      textColor: color('text'),
    }).setDepth(11);
    void title;
    void back;

    this.buildTabs();
    this.renderTab();
    this.bindScroll();
  }

  // ─────────────────────────── 分頁 ───────────────────────────

  private buildTabs(): void {
    const tabs: { tab: Tab; key: string }[] = [
      { tab: 'basic', key: 'tut.tabBasic' },
      { tab: 'heroes', key: 'tut.tabHeroes' },
      { tab: 'attacks', key: 'tut.tabAttacks' },
    ];
    tabs.forEach((item, i) => {
      const x = 145 + i * 215;
      const y = 160;
      const bg = this.add.graphics().setDepth(11);
      const txt = makeText(this, x, y, t(item.key), 26).setDepth(12);
      const zone = this.add.zone(x, y, 200, 60).setInteractive({ useHandCursor: true }).setDepth(12);
      zone.on('pointerup', () => {
        if (this.tab === item.tab) return;
        playSfx(this, 'button');
        this.tab = item.tab;
        this.scrollY = 0;
        this.renderTab();
      });
      this.tabGfx.push({ tab: item.tab, bg, txt });
    });
  }

  private refreshTabs(): void {
    this.tabGfx.forEach((item, i) => {
      const x = 145 + i * 215;
      const y = 160;
      const on = item.tab === this.tab;
      item.bg.clear();
      item.bg.fillStyle(0x000000, 0.08);
      item.bg.fillRoundedRect(x - 100, y - 30 + 4, 200, 60, 30);
      item.bg.fillStyle(on ? hex(color('primary')) : 0xffffff, 1);
      item.bg.fillRoundedRect(x - 100, y - 30, 200, 60, 30);
      if (!on) {
        item.bg.lineStyle(3, 0xeadff0, 1);
        item.bg.strokeRoundedRect(x - 100, y - 30, 200, 60, 30);
      }
      item.txt.setColor(on ? '#ffffff' : color('text'));
    });
  }

  private renderTab(): void {
    this.refreshTabs();
    this.content.removeAll(true);
    let y = 10;

    if (this.tab === 'basic') {
      for (let i = 1; i <= 6; i++) {
        y += this.addCard(y, { title: t(`tut.b${i}.title`), body: t(`tut.b${i}.body`) }) + 18;
      }
    } else if (this.tab === 'heroes') {
      for (const c of Data.characters) {
        y +=
          this.addCard(y, {
            iconKey: charKey(c.id),
            title: `${loc(c.name)}　${loc(c.skill.name)}`,
            titleColor: c.color,
            subtitle: `${loc(c.story)}　·　${t('tut.heroCharge', { n: c.skill.chargeNeeded })}`,
            body: loc(c.skill.desc),
            borderColor: hex(c.color),
          }) + 14;
      }
    } else {
      y += this.addCard(y, { title: t('tut.a0.title'), body: t('tut.a0.body'), borderColor: 0xff6f9f }) + 18;
      for (const a of Data.attacks) {
        const texKey = ATTACK_TEXTURES[a.id];
        y +=
          this.addCard(y, {
            iconKey: texKey && this.textures.exists(texKey) ? texKey : undefined,
            iconEmoji: texKey && this.textures.exists(texKey) ? undefined : a.icon,
            title: loc(a.name),
            titleColor: '#8E44AD',
            body: a.desc ? loc(a.desc) : '',
          }) + 14;
      }
    }

    this.contentHeight = y + 20;
    this.applyScroll();
  }

  /** 新增一張說明卡片，回傳卡片高度 */
  private addCard(
    y: number,
    opts: {
      title: string;
      body: string;
      subtitle?: string;
      iconKey?: string;
      iconEmoji?: string;
      titleColor?: string;
      borderColor?: number;
    },
  ): number {
    const hasIcon = Boolean(opts.iconKey || opts.iconEmoji);
    const textX = CARD_X + (hasIcon ? 136 : 30);
    const textW = CARD_W - (textX - CARD_X) - 28;

    const titleTxt = this.add.text(textX, y + 22, opts.title, {
      fontFamily: FONT,
      fontSize: '27px',
      color: opts.titleColor ?? color('text'),
      fontStyle: 'bold',
      wordWrap: { width: textW, useAdvancedWrap: true },
    });
    let cursor = y + 22 + titleTxt.height + 6;

    let subTxt: Phaser.GameObjects.Text | undefined;
    if (opts.subtitle) {
      subTxt = this.add.text(textX, cursor, opts.subtitle, {
        fontFamily: FONT,
        fontSize: '18px',
        color: '#9b88ad',
        wordWrap: { width: textW, useAdvancedWrap: true },
      });
      cursor += subTxt.height + 6;
    }

    const bodyTxt = this.add.text(textX, cursor, opts.body, {
      fontFamily: FONT,
      fontSize: '21px',
      color: '#5a486e',
      lineSpacing: 6,
      wordWrap: { width: textW, useAdvancedWrap: true },
    });
    cursor += bodyTxt.height;

    const h = Math.max(hasIcon ? 140 : 0, cursor - y + 24);

    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.07);
    bg.fillRoundedRect(CARD_X, y + 5, CARD_W, h, 26);
    bg.fillStyle(0xffffff, 0.97);
    bg.fillRoundedRect(CARD_X, y, CARD_W, h, 26);
    bg.lineStyle(opts.borderColor ? 4 : 3, opts.borderColor ?? 0xeadff0, 1);
    bg.strokeRoundedRect(CARD_X, y, CARD_W, h, 26);

    const items: Phaser.GameObjects.GameObject[] = [bg];
    if (opts.iconKey) {
      const iconBg = this.add.circle(CARD_X + 70, y + 70, 52, 0xfff4f8);
      const icon = this.add.image(CARD_X + 70, y + 70, opts.iconKey).setDisplaySize(92, 92);
      items.push(iconBg, icon);
    } else if (opts.iconEmoji) {
      const iconBg = this.add.circle(CARD_X + 70, y + 70, 52, 0xf3ecfb);
      const icon = this.add
        .text(CARD_X + 70, y + 70, opts.iconEmoji, { fontFamily: FONT, fontSize: '54px' })
        .setOrigin(0.5);
      items.push(iconBg, icon);
    }
    items.push(titleTxt, bodyTxt);
    if (subTxt) items.push(subTxt);
    this.content.add(items);
    return h;
  }

  // ─────────────────────────── 捲動 ───────────────────────────

  private get maxScroll(): number {
    return Math.max(0, this.contentHeight - (VIEW_BOTTOM - VIEW_TOP));
  }

  private applyScroll(): void {
    this.scrollY = Phaser.Math.Clamp(this.scrollY, 0, this.maxScroll);
    this.content.y = VIEW_TOP - this.scrollY;

    // 右側捲軸
    const g = this.scrollBar;
    g.clear();
    if (this.maxScroll <= 0) return;
    const viewH = VIEW_BOTTOM - VIEW_TOP;
    const barH = Math.max(60, (viewH * viewH) / this.contentHeight);
    const barY = VIEW_TOP + (this.scrollY / this.maxScroll) * (viewH - barH);
    g.fillStyle(0xb39ddb, 0.55);
    g.fillRoundedRect(704, barY, 8, barH, 4);
  }

  private bindScroll(): void {
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
      if (p.worldY < VIEW_TOP) return;
      this.dragStartY = p.worldY;
      this.dragStartScroll = this.scrollY;
    });
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (p: Phaser.Input.Pointer) => {
      if (this.dragStartY === null || !p.isDown) return;
      this.scrollY = this.dragStartScroll - (p.worldY - this.dragStartY);
      this.applyScroll();
    });
    const endDrag = () => {
      this.dragStartY = null;
    };
    this.input.on(Phaser.Input.Events.POINTER_UP, endDrag);
    this.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, endDrag);
    this.input.on(
      Phaser.Input.Events.POINTER_WHEEL,
      (_p: Phaser.Input.Pointer, _objs: unknown, _dx: number, dy: number) => {
        this.scrollY += dy * 0.8;
        this.applyScroll();
      },
    );
  }
}
