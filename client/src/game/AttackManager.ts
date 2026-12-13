import Phaser from 'phaser';
import type { AttackType } from '@shared/protocol';
import { getAttackDef, FONT } from '../core/data';
import { loc, t } from '../core/i18n';
import { playSfx } from '../core/audio';
import type { Board } from './Board';

interface PendingWarning {
  id: string;
  attackType: AttackType;
  amount: number;
  remainingMs: number;
  totalMs: number;
  badge: Phaser.GameObjects.Container;
  bar: Phaser.GameObjects.Graphics;
}

const MAX_ACTIVE_EFFECTS = 3;

/**
 * 干擾攻擊管理器（共 10 種童話主題干擾）：
 * - 收到攻擊後先顯示 2 秒預告倒數（此期間玩家若單次連 5 個以上即可抵銷最舊的一筆預告）
 * - 預告結束時：若有護盾則消耗 1 層護盾擋下；若生效中持續型干擾已達上限則略過；否則觸發干擾效果。
 */
export class AttackManager {
  private warnings: PendingWarning[] = [];
  private fogOverlay?: Phaser.GameObjects.Container;
  private fogLeftMs = 0;
  private pumpkinLeftMs = 0;
  private mirrorLeftMs = 0;
  private mirrorFrame?: Phaser.GameObjects.Graphics;
  private darknessLeftMs = 0;
  private darknessSpot?: Phaser.GameObjects.Image;
  private darknessMaskGfx?: Phaser.GameObjects.Graphics;
  private darknessElapsed = 0;

  constructor(
    private scene: Phaser.Scene,
    private board: Board,
    private mainType: string,
    private hooks: {
      consumeShield: () => boolean;
      interruptChain: () => void;
      onNotice: (msg: string, col?: number) => void;
    },
  ) {}

  get activeEffectCount(): number {
    let n = 0;
    if (this.fogLeftMs > 0) n++;
    if (this.pumpkinLeftMs > 0) n++;
    if (this.mirrorLeftMs > 0) n++;
    if (this.darknessLeftMs > 0) n++;
    if (this.board.tsums.some((x) => x.frozen)) n++;
    if (this.board.tsums.some((x) => x.kind === 'thorn' || x.kind === 'poison')) n++;
    if (this.board.tsums.some((x) => x.shrunk)) n++;
    return n;
  }

  get hasPendingWarning(): boolean {
    return this.warnings.length > 0;
  }

  enqueueWarning(id: string, attackType: AttackType, amount: number, warnMs = 2000): void {
    const def = getAttackDef(attackType);
    const label = def ? `${def.icon} ${loc(def.name)}` : attackType;

    const bg = this.scene.add.graphics();
    bg.fillStyle(0x3a1c4a, 0.92);
    bg.fillRoundedRect(-155, -24, 310, 48, 24);
    bg.lineStyle(3, 0xff6f9f, 1);
    bg.strokeRoundedRect(-155, -24, 310, 48, 24);

    const bar = this.scene.add.graphics();
    const txt = this.scene.add
      .text(0, -3, `${label}!`, {
        fontFamily: FONT,
        fontSize: '21px',
        color: '#ffffff',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    const badge = this.scene.add.container(360, 290 + this.warnings.length * 56, [bg, bar, txt]).setDepth(16);
    this.scene.tweens.add({ targets: badge, scale: { from: 0.5, to: 1 }, duration: 180, ease: 'Back.out' });
    playSfx(this.scene, 'warning');

    this.warnings.push({
      id,
      attackType,
      amount,
      remainingMs: warnMs,
      totalMs: warnMs,
      badge,
      bar,
    });
    this.layoutBadges();
  }

  tryCounterWithChain(chainLength: number): boolean {
    if (chainLength < 5 || this.warnings.length === 0) return false;
    const w = this.warnings.shift()!;
    w.badge.destroy();
    this.layoutBadges();
    playSfx(this.scene, 'counter');
    this.hooks.onNotice(t('game.countered'), 0x4cd97b);
    return true;
  }

  update(delta: number): void {
    // 預告倒數
    for (let i = this.warnings.length - 1; i >= 0; i--) {
      const w = this.warnings[i];
      w.remainingMs -= delta;
      const ratio = Math.max(0, w.remainingMs / w.totalMs);
      w.bar.clear();
      w.bar.fillStyle(0xffc23d, 1);
      w.bar.fillRoundedRect(-130, 13, 260 * ratio, 6, 3);

      if (w.remainingMs <= 0) {
        this.warnings.splice(i, 1);
        w.badge.destroy();
        this.layoutBadges();
        this.triggerAttack(w.attackType, w.amount);
      }
    }

    // 1. 巫婆迷霧計時
    if (this.fogLeftMs > 0) {
      this.fogLeftMs -= delta;
      if (this.fogLeftMs <= 0) {
        this.fogLeftMs = 0;
        if (this.fogOverlay) {
          const ov = this.fogOverlay;
          this.fogOverlay = undefined;
          this.scene.tweens.add({ targets: ov, alpha: 0, duration: 350, onComplete: () => ov.destroy() });
        }
      }
    }

    // 2. 南瓜混入計時
    if (this.pumpkinLeftMs > 0) {
      this.pumpkinLeftMs -= delta;
      if (this.pumpkinLeftMs <= 0) {
        this.pumpkinLeftMs = 0;
        this.board.extraTypes = [];
      }
    }

    // 3. 顛倒魔鏡計時
    if (this.mirrorLeftMs > 0) {
      this.mirrorLeftMs -= delta;
      if (this.mirrorLeftMs <= 0) {
        this.mirrorLeftMs = 0;
        this.board.setInvertedGravity(false);
        if (this.mirrorFrame) {
          const mf = this.mirrorFrame;
          this.mirrorFrame = undefined;
          this.scene.tweens.add({ targets: mf, alpha: 0, duration: 280, onComplete: () => mf.destroy() });
        }
      }
    }

    // 4. 黑森林燭光聚光燈跟隨與計時
    if (this.darknessLeftMs > 0) {
      this.darknessLeftMs -= delta;
      this.darknessElapsed += delta;
      this.updateDarknessSpot();

      if (this.darknessLeftMs <= 0) {
        this.darknessLeftMs = 0;
        this.removeDarkness();
      }
    }
  }

  private layoutBadges(): void {
    this.warnings.forEach((w, idx) => {
      w.badge.setY(295 + idx * 54);
    });
  }

  private triggerAttack(attackType: AttackType, amount: number): void {
    if (this.hooks.consumeShield()) {
      playSfx(this.scene, 'counter');
      this.hooks.onNotice(t('game.blocked'), 0x6ec6ff);
      return;
    }

    const isInstant = attackType === 'blow' || attackType === 'frog_curse';
    if (!isInstant && this.activeEffectCount >= MAX_ACTIVE_EFFECTS) {
      return;
    }

    playSfx(this.scene, 'attack');
    const def = getAttackDef(attackType);
    if (def) {
      this.hooks.onNotice(`${def.icon} ${loc(def.name)}`, 0xff7597);
    }

    switch (attackType) {
      case 'fog': {
        this.applyFog(def?.durationMs ?? 4000);
        break;
      }
      case 'freeze': {
        const count = Math.max(3, amount >= 3 ? amount : (def?.count ?? 5) + (amount - 1) * 2);
        this.board.freezeRandom(count);
        break;
      }
      case 'thorns': {
        const count = Math.min(6, (def?.count ?? 4) + Math.max(0, amount - 1));
        for (let i = 0; i < count; i++) this.board.spawnThorn();
        break;
      }
      case 'blow': {
        this.hooks.interruptChain();
        this.board.applyGust();
        this.scene.cameras.main.shake(320, 0.012);
        break;
      }
      case 'pumpkin': {
        this.pumpkinLeftMs = def?.durationMs ?? 6000;
        if (!this.board.extraTypes.includes('pumpkin')) {
          this.board.extraTypes.push('pumpkin');
        }
        const dropCount = def?.count ?? 4;
        for (let i = 0; i < dropCount; i++) this.board.spawn('pumpkin');
        break;
      }
      case 'mirror': {
        this.applyMirror(def?.durationMs ?? 3800);
        break;
      }
      case 'shrink': {
        const count = (def?.count ?? 8) + Math.max(0, amount - 1) * 2;
        this.board.shrinkRandom(count, def?.durationMs ?? 5000);
        break;
      }
      case 'poison_apple': {
        const count = Math.min(4, (def?.count ?? 3) + Math.max(0, amount - 2));
        const ttl = def?.durationMs ?? 8000;
        for (let i = 0; i < count; i++) this.board.spawnPoisonApple(ttl);
        break;
      }
      case 'darkness': {
        this.applyDarkness(def?.durationMs ?? 4500);
        break;
      }
      case 'frog_curse': {
        const count = (def?.count ?? 5) + Math.max(0, amount - 1);
        this.board.curseToFrogs(this.mainType, count);
        break;
      }
    }
  }

  private applyFog(durationMs: number): void {
    this.fogLeftMs = Math.max(this.fogLeftMs, durationMs);
    if (this.fogOverlay) return;

    const { x, y, w, h } = this.board.rect;
    const c = this.scene.add.container(x + w / 2, y + h * 0.56).setDepth(9).setAlpha(0);
    const g = this.scene.add.graphics();
    g.fillStyle(0x4b356b, 0.86);
    g.fillRoundedRect(-w / 2 + 12, -190, w - 24, 380, 48);
    g.fillStyle(0x7c5da3, 0.55);
    g.fillCircle(-140, -60, 120);
    g.fillCircle(120, 40, 135);
    g.fillCircle(0, -10, 150);
    const label = this.scene.add
      .text(0, 0, '🌫️', { fontFamily: FONT, fontSize: '64px' })
      .setOrigin(0.5)
      .setAlpha(0.75);
    c.add([g, label]);
    this.scene.tweens.add({ targets: c, alpha: 1, duration: 300 });
    this.fogOverlay = c;
  }

  private applyMirror(durationMs: number): void {
    this.mirrorLeftMs = Math.max(this.mirrorLeftMs, durationMs);
    this.board.setInvertedGravity(true);
    if (this.mirrorFrame) return;

    const { x, y, w, h } = this.board.rect;
    const g = this.scene.add.graphics().setDepth(8.5).setAlpha(0);
    g.lineStyle(12, 0xba68c8, 0.9);
    g.strokeRoundedRect(x - 14, y - 30, w + 28, h + 44, 56);
    g.lineStyle(4, 0xffe082, 0.95);
    g.strokeRoundedRect(x - 6, y - 22, w + 12, h + 28, 48);
    this.scene.tweens.add({ targets: g, alpha: 1, duration: 240 });
    this.mirrorFrame = g;
  }

  private applyDarkness(durationMs: number): void {
    this.darknessLeftMs = Math.max(this.darknessLeftMs, durationMs);
    if (this.darknessSpot) return;

    const { x, y, w, h } = this.board.rect;
    const maskGfx = this.scene.make.graphics({ x: 0, y: 0 }, false);
    maskGfx.fillStyle(0xffffff, 1);
    maskGfx.fillRoundedRect(x - 8, y - 24, w + 16, h + 32, 50);

    const spot = this.scene.add
      .image(x + w / 2, y + h * 0.6, 'img_darkness_spot')
      .setScale(2.1)
      .setDepth(9.2)
      .setAlpha(0);
    spot.setMask(maskGfx.createGeometryMask());
    this.scene.tweens.add({ targets: spot, alpha: 1, duration: 280 });

    this.darknessMaskGfx = maskGfx;
    this.darknessSpot = spot;
    this.darknessElapsed = 0;
  }

  private updateDarknessSpot(): void {
    if (!this.darknessSpot) return;
    const { x, y, w, h } = this.board.rect;
    const p = this.scene.input.activePointer;
    const inBottle = p.worldX >= x - 20 && p.worldX <= x + w + 20 && p.worldY >= y - 30 && p.worldY <= y + h + 20;

    let tx: number;
    let ty: number;
    if (inBottle && (p.isDown || p.worldX > 0)) {
      tx = Phaser.Math.Clamp(p.worldX, x + 60, x + w - 60);
      ty = Phaser.Math.Clamp(p.worldY, y + 60, y + h - 60);
    } else {
      const tSec = this.darknessElapsed / 1000;
      tx = x + w * 0.5 + Math.cos(tSec * 2.1) * 165;
      ty = y + h * 0.58 + Math.sin(tSec * 2.9) * 185;
    }

    this.darknessSpot.x = Phaser.Math.Linear(this.darknessSpot.x, tx, 0.28);
    this.darknessSpot.y = Phaser.Math.Linear(this.darknessSpot.y, ty, 0.28);
  }

  private removeDarkness(immediate = false): void {
    const spot = this.darknessSpot;
    const maskGfx = this.darknessMaskGfx;
    this.darknessSpot = undefined;
    this.darknessMaskGfx = undefined;
    if (!spot) return;
    if (immediate) {
      spot.clearMask(true);
      maskGfx?.destroy();
      spot.destroy();
      return;
    }
    this.scene.tweens.add({
      targets: spot,
      alpha: 0,
      duration: 300,
      onComplete: () => {
        spot.clearMask(true);
        maskGfx?.destroy();
        spot.destroy();
      },
    });
  }

  clearAll(): void {
    for (const w of this.warnings) w.badge.destroy();
    this.warnings = [];
    if (this.fogOverlay) {
      this.fogOverlay.destroy();
      this.fogOverlay = undefined;
    }
    if (this.mirrorFrame) {
      this.mirrorFrame.destroy();
      this.mirrorFrame = undefined;
    }
    this.board.setInvertedGravity(false);
    this.removeDarkness(true);
    this.fogLeftMs = 0;
    this.pumpkinLeftMs = 0;
    this.mirrorLeftMs = 0;
    this.darknessLeftMs = 0;
    this.board.extraTypes = [];
  }
}
