import Phaser from 'phaser';
import type { Rng } from '@shared/rng';
import { t } from '../core/i18n';
import type { Board, Tsum } from './Board';

/**
 * 技能模組。characters.json 的 skill.type 對應這裡的 key。
 * 新角色如果沿用現有技能類型，只需要改 JSON；要全新效果時才在這裡加一個函式。
 */
export interface SkillContext {
  scene: Phaser.Scene;
  board: Board;
  rng: Rng;
  mode: 'solo' | 'ai' | 'battle';
  mainType: string;
  params: Record<string, number>;
  /** 用技能消除角色（會計分、累積 Fever） */
  clear(tsums: Tsum[], stagger?: number): void;
  /** 對對手發動干擾 */
  sendAttack(type: string, amount: number): void;
  addShield(charges: number): void;
  /** 暫停倒數計時（單人與 AI 模式） */
  pauseTimer(durationMs: number): void;
  /** 開啟限時得分倍率加成 */
  addScoreBuff(multiplier: number, durationMs: number): void;
  /** 畫面中央副標題提示 */
  showBanner(text: string, col?: number): void;
}

export type SkillFn = (ctx: SkillContext) => void;

function randomNormals(ctx: SkillContext, n: number, filter?: (t: Tsum) => boolean): Tsum[] {
  const pool = ctx.board.normals().filter((t) => !filter || filter(t));
  return ctx.rng.shuffle([...pool]).slice(0, n);
}

function flashRect(scene: Phaser.Scene, x: number, y: number, w: number, h: number, col: number): void {
  const r = scene.add.rectangle(x, y, w, h, col, 0.45).setDepth(7).setBlendMode('ADD');
  scene.tweens.add({ targets: r, alpha: 0, duration: 500, onComplete: () => r.destroy() });
}

export const SkillRegistry: Record<string, SkillFn> = {
  /** 小紅帽：隨機消除 min～max 個 */
  randomClear(ctx) {
    const n = ctx.rng.int(ctx.params.min ?? 10, ctx.params.max ?? 15);
    ctx.clear(randomNormals(ctx, n), 30);
  },

  /** 灰姑娘：把某個點附近 count 個角色變成主角 */
  transform(ctx) {
    const others = ctx.board.normals();
    if (!others.length) return;
    const center = ctx.rng.pick(others);
    const list = others
      .filter((t) => t.type !== ctx.mainType && !t.isWild)
      .sort(
        (a, b) =>
          Phaser.Math.Distance.Squared(a.sprite.x, a.sprite.y, center.sprite.x, center.sprite.y) -
          Phaser.Math.Distance.Squared(b.sprite.x, b.sprite.y, center.sprite.x, center.sprite.y),
      )
      .slice(0, ctx.params.count ?? 10);
    list.forEach((t, i) => ctx.scene.time.delayedCall(i * 40, () => t.alive && ctx.board.setType(t, ctx.mainType)));
  },

  /** 白雪公主：變出 7 個萬用小矮人（可與任何角色相連） */
  wildDwarfs(ctx) {
    const count = ctx.params.count ?? 7;
    const preferred = randomNormals(ctx, count, (o) => !o.isWild && o.type !== ctx.mainType);
    const list =
      preferred.length >= count
        ? preferred
        : [...preferred, ...randomNormals(ctx, count - preferred.length, (o) => !o.isWild && !preferred.includes(o))];
    list.forEach((o, i) => {
      ctx.scene.time.delayedCall(i * 45, () => {
        if (o.alive) ctx.board.setWild(o);
      });
    });
  },

  /** 睡美人：百年沉睡（單人／AI 暫停計時 4 秒；線上即時對戰改為 4 秒得分 ×1.8 並消除 6 個） */
  timeFreeze(ctx) {
    const sec = ctx.params.seconds ?? 4;
    if (ctx.mode === 'battle') {
      const mult = ctx.params.onlineMult ?? 1.8;
      const clearN = ctx.params.onlineClear ?? 6;
      ctx.addScoreBuff(mult, sec * 1000);
      if (clearN > 0) ctx.clear(randomNormals(ctx, clearN), 35);
      return;
    }
    ctx.pauseTimer(sec * 1000);
  },

  /** 長髮公主：消除垂直一整列 */
  columnClear(ctx) {
    const w = ctx.params.width ?? 180;
    const normals = ctx.board.normals();
    if (!normals.length) return;
    const cx = ctx.rng.pick(normals).sprite.x;
    const { y, h } = ctx.board.rect;
    flashRect(ctx.scene, cx, y + h / 2, w, h + 60, 0xfff1a8);
    const list = normals.filter((t) => Math.abs(t.sprite.x - cx) <= w / 2).sort((a, b) => a.sprite.y - b.sprite.y);
    ctx.clear(list, 25);
  },

  /** 小美人魚：海之泡沫（將瓶中圓形區域化為泡沫消除，並留下 1 顆魔法炸彈） */
  bubblePop(ctx) {
    const radius = ctx.params.radius ?? 185;
    const { x, y, w, h } = ctx.board.rect;
    const cx = x + w * 0.5;
    const cy = y + h * 0.62;

    // 夢幻水藍泡沫特效
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI * 2) / 12;
      const bx = cx + Math.cos(ang) * (40 + (i % 3) * 45);
      const by = cy + Math.sin(ang) * (40 + (i % 3) * 45);
      const bub = ctx.scene.add
        .circle(bx, by, 18 + (i % 3) * 10, 0x80deea, 0.55)
        .setStrokeStyle(3, 0xffffff, 0.9)
        .setDepth(7);
      ctx.scene.tweens.add({
        targets: bub,
        y: by - 75,
        scale: 1.45,
        alpha: 0,
        duration: 520,
        delay: i * 18,
        onComplete: () => bub.destroy(),
      });
    }

    const targets = ctx.board.within(cx, cy, radius, (o) => o.kind === 'normal');
    ctx.clear(targets, 20);
    ctx.scene.time.delayedCall(320, () => ctx.board.addBomb(cx, cy, 1));
  },

  /** 小木偶：消除水平一整排 */
  rowClear(ctx) {
    const h = ctx.params.height ?? 160;
    const normals = ctx.board.normals();
    if (!normals.length) return;
    const sorted = [...normals].sort((a, b) => b.sprite.y - a.sprite.y);
    const cy = sorted[Math.floor(ctx.rng.next() * sorted.length * 0.5)].sprite.y;
    const { x, w } = ctx.board.rect;
    flashRect(ctx.scene, x + w / 2, cy, w + 40, h, 0xffd9a8);
    const list = normals.filter((t) => Math.abs(t.sprite.y - cy) <= h / 2).sort((a, b) => a.sprite.x - b.sprite.x);
    ctx.clear(list, 25);
  },

  /** 傑克：衝天魔豆藤（S 型蜿蜒藤蔓從瓶底竄向頂端，消除沿途角色） */
  beanstalk(ctx) {
    const halfW = (ctx.params.width ?? 165) / 2;
    const { x, y, w, h } = ctx.board.rect;
    const cx = x + w / 2;
    const phase = ctx.rng.next() * Math.PI * 2;
    const vineX = (py: number) => cx + Math.sin(((py - y) / h) * Math.PI * 2.2 + phase) * 115;

    // 繪製魔豆藤蔓軌跡
    const gfx = ctx.scene.add.graphics().setDepth(7);
    const pts: Phaser.Math.Vector2[] = [];
    for (let step = 0; step <= 24; step++) {
      const py = y + h - (step / 24) * (h + 40);
      pts.push(new Phaser.Math.Vector2(vineX(py), py));
    }
    gfx.lineStyle(34, 0x66bb6a, 0.72);
    gfx.strokePoints(pts, false, false);
    gfx.lineStyle(14, 0xc8e6c9, 0.9);
    gfx.strokePoints(pts, false, false);
    ctx.scene.tweens.add({ targets: gfx, alpha: 0, delay: 260, duration: 360, onComplete: () => gfx.destroy() });

    const targets = ctx.board
      .normals()
      .filter((o) => Math.abs(o.sprite.x - vineX(o.sprite.y)) <= halfW + o.radius * 0.35)
      .sort((a, b) => b.sprite.y - a.sprite.y); // 由下往上依序消除
    ctx.clear(targets, 22);
  },

  /** 阿拉丁：神燈三願（三種願望隨機實現一種） */
  threeWishes(ctx) {
    const wish = ctx.rng.int(1, 3);
    const { x, y, w, h } = ctx.board.rect;
    if (wish === 1) {
      ctx.showBanner(t('game.wish1'), 0x7c88ff);
      ctx.clear(randomNormals(ctx, ctx.params.clearCount ?? 18), 24);
    } else if (wish === 2) {
      ctx.showBanner(t('game.wish2'), 0xffca28);
      const count = ctx.params.bombs ?? 3;
      for (let i = 0; i < count; i++) {
        const bx = x + w * (0.25 + i * 0.25);
        const by = y + h * 0.55;
        ctx.scene.time.delayedCall(i * 110, () => ctx.board.addBomb(bx, by, 2));
      }
    } else {
      const mult = ctx.params.mult ?? 2.2;
      const sec = ctx.params.seconds ?? 6;
      ctx.showBanner(t('game.wish3'), 0xffd54f);
      ctx.addScoreBuff(mult, sec * 1000);
      ctx.board.addBomb(x + w / 2, y + h * 0.55, 2);
    }
  },

  /** 穿靴子的貓：侯爵的財寶（十字劍光消除 + 限時得分加成） */
  scoreBuff(ctx) {
    const mult = ctx.params.mult ?? 1.6;
    const sec = ctx.params.seconds ?? 8;
    const clearN = ctx.params.selfClear ?? 8;

    // 金色雙劍交叉斬擊光效
    const { x, y, w, h } = ctx.board.rect;
    const g = ctx.scene.add.graphics().setDepth(7);
    g.lineStyle(18, 0xffd54f, 0.85);
    g.lineBetween(x + 70, y + 150, x + w - 70, y + h - 120);
    g.lineBetween(x + w - 70, y + 150, x + 70, y + h - 120);
    ctx.scene.tweens.add({ targets: g, alpha: 0, duration: 420, onComplete: () => g.destroy() });

    ctx.addScoreBuff(mult, sec * 1000);
    if (clearN > 0) ctx.clear(randomNormals(ctx, clearN), 28);
  },

  /** 冰雪女王：冰凍對手，同時消除自己少量角色 */
  freezeOpponent(ctx) {
    ctx.sendAttack('freeze', ctx.params.count ?? 8);
    const n = ctx.params.selfClear ?? 0;
    if (n > 0) ctx.clear(randomNormals(ctx, n), 40);
  },

  /** 三隻小豬：護盾擋下接下來的干擾，同時消除自己少量角色 */
  shield(ctx) {
    ctx.addShield(ctx.params.charges ?? 1);
    const n = ctx.params.selfClear ?? 0;
    if (n > 0) ctx.clear(randomNormals(ctx, n), 40);
  },
};
