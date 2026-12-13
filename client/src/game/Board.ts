import Phaser from 'phaser';
import type { Balance } from '@shared/types';
import { Rng } from '@shared/rng';
import { charKey, hex, color } from '../core/data';
import { TEX_SIZE } from '../core/placeholders';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Tsum {
  id: number;
  sprite: Phaser.Physics.Matter.Image;
  type: string;
  baseRadius: number;
  radius: number;
  shrunk: boolean;
  kind: 'normal' | 'bomb' | 'thorn' | 'poison';
  bombLevel: number;
  frozen: boolean;
  isWild: boolean;
  iceSprite?: Phaser.GameObjects.Image;
  alive: boolean;
}

/**
 * 瓶子：負責物理牆壁、角色生成、冰凍/荊棘/毒蘋果/縮小/反重力/青蛙狀態、查詢與移除。
 */
export class Board {
  tsums: Tsum[] = [];
  extraTypes: string[] = [];
  invertedGravity = false;
  private ceilingBody?: MatterJS.BodyType;
  private nextId = 1;
  private spawnAcc = 0;
  private readonly spawnInterval = 45;

  constructor(
    private scene: Phaser.Scene,
    public rect: Rect,
    public types: string[],
    private rng: Rng,
    private balance: Balance,
  ) {
    this.buildWalls();
    this.drawBottle();
  }

  get bottom(): number {
    return this.rect.y + this.rect.h;
  }

  private buildWalls(): void {
    const { x, y, w } = this.rect;
    const b = this.bottom;
    const T = 60;
    const top = y - 520;
    const opts = { isStatic: true, friction: 0.05, label: 'wall' };
    const m = this.scene.matter;
    m.add.rectangle(x - T / 2, (top + b + T) / 2, T, b + T - top, opts);
    m.add.rectangle(x + w + T / 2, (top + b + T) / 2, T, b + T - top, opts);
    m.add.rectangle(x + w / 2, b + T / 2, w + T * 2, T, opts);
    m.add.rectangle(x + 22, b - 22, 130, 40, { ...opts, angle: Math.PI / 4 });
    m.add.rectangle(x + w - 22, b - 22, 130, 40, { ...opts, angle: -Math.PI / 4 });
  }

  private drawBottle(): void {
    const { x, y, w, h } = this.rect;
    const g = this.scene.add.graphics().setDepth(0);
    g.fillStyle(0x000000, 0.08);
    g.fillRoundedRect(x - 14, y - 30 + 10, w + 28, h + 44, 56);
    g.fillStyle(hex(color('bottle')), 0.88);
    g.fillRoundedRect(x - 14, y - 30, w + 28, h + 44, 56);
    g.lineStyle(10, hex(color('bottleBorder')), 1);
    g.strokeRoundedRect(x - 14, y - 30, w + 28, h + 44, 56);
  }

  get count(): number {
    return this.tsums.length;
  }

  get fillPercent(): number {
    return Math.min(100, Math.round((this.count / this.balance.tsumCount) * 100));
  }

  update(delta: number, allowSpawn = true): void {
    for (const t of this.tsums) {
      if (t.iceSprite && t.alive) {
        t.iceSprite.setPosition(t.sprite.x, t.sprite.y);
        t.iceSprite.setRotation(t.sprite.rotation);
      }
    }

    if (!allowSpawn || this.invertedGravity) return;
    this.spawnAcc += delta;
    while (this.spawnAcc >= this.spawnInterval) {
      this.spawnAcc -= this.spawnInterval;
      const cap = this.balance.tsumCount + (this.extraTypes.length > 0 ? 4 : 0);
      if (this.count < cap) this.spawn();
      else {
        this.spawnAcc = 0;
        break;
      }
    }
  }

  private createBody(x: number, y: number, key: string, r: number): Phaser.Physics.Matter.Image {
    const img = this.scene.matter.add.image(x, y, key, undefined, {
      friction: 0.02,
      frictionAir: 0.012,
      restitution: 0.12,
      density: 0.0015,
    });
    const w = img.width || TEX_SIZE;
    img.setCircle(w / 2 - 1);
    img.setScale((r * 2) / w);
    img.setDepth(1);
    return img;
  }

  private resolveCharTexture(type: string): string {
    if (type === 'pumpkin' && this.scene.textures.exists('img_pumpkin')) return 'img_pumpkin';
    if (type === 'frog' && this.scene.textures.exists('img_frog')) return 'img_frog';
    return charKey(type);
  }

  spawn(type?: string): Tsum {
    const b = this.balance;
    const r = b.tsumRadius * (1 + (this.rng.next() * 2 - 1) * b.tsumRadiusVariance);
    const pool = this.extraTypes.length ? [...this.types, ...this.extraTypes] : this.types;
    const t = type ?? this.rng.pick(pool);
    const x = this.rect.x + r + this.rng.next() * (this.rect.w - r * 2);
    const y = this.invertedGravity
      ? this.rect.y + this.rect.h - r - 20
      : this.rect.y - 60 - this.rng.next() * 80;
    const sprite = this.createBody(x, y, this.resolveCharTexture(t), r);
    sprite.setAngle(this.rng.int(-30, 30));
    const tsum: Tsum = {
      id: this.nextId++,
      sprite,
      type: t,
      baseRadius: r,
      radius: r,
      shrunk: false,
      kind: 'normal',
      bombLevel: 0,
      frozen: false,
      isWild: false,
      alive: true,
    };
    this.tsums.push(tsum);
    return tsum;
  }

  spawnThorn(): Tsum {
    const r = this.balance.tsumRadius * 0.96;
    const x = this.rect.x + r + this.rng.next() * (this.rect.w - r * 2);
    const y = this.invertedGravity ? this.rect.y + this.rect.h - 80 : this.rect.y - 50 - this.rng.next() * 70;
    const sprite = this.createBody(x, y, 'img_thorn', r);
    sprite.setDepth(2);
    const tsum: Tsum = {
      id: this.nextId++,
      sprite,
      type: 'thorn',
      baseRadius: r,
      radius: r,
      shrunk: false,
      kind: 'thorn',
      bombLevel: 0,
      frozen: false,
      isWild: false,
      alive: true,
    };
    this.tsums.push(tsum);
    return tsum;
  }

  /** 壞皇后毒蘋果：誤觸會噴出昏睡毒霧，鄰近消除或 8 秒到期自動淨化消失 */
  spawnPoisonApple(ttlMs = 8000): Tsum {
    const r = this.balance.tsumRadius * 0.98;
    const x = this.rect.x + r + this.rng.next() * (this.rect.w - r * 2);
    const y = this.invertedGravity ? this.rect.y + this.rect.h - 80 : this.rect.y - 50 - this.rng.next() * 70;
    const sprite = this.createBody(x, y, 'img_poison_apple', r);
    sprite.setDepth(2.2);
    const tsum: Tsum = {
      id: this.nextId++,
      sprite,
      type: 'poison',
      baseRadius: r,
      radius: r,
      shrunk: false,
      kind: 'poison',
      bombLevel: 0,
      frozen: false,
      isWild: false,
      alive: true,
    };
    this.tsums.push(tsum);

    this.scene.time.delayedCall(ttlMs, () => {
      if (tsum.alive) this.remove([tsum]);
    });
    return tsum;
  }

  /** 玩家誤觸毒蘋果：爆出綠紫色毒煙並冰凍周圍 3 顆角色 */
  detonatePoisonApple(apple: Tsum): void {
    if (!apple.alive) return;
    const { x, y } = apple.sprite;
    this.remove([apple]);

    const gas = this.scene.add.circle(x, y, 145, 0x76ff03, 0.45).setDepth(7).setScale(0.2);
    this.scene.tweens.add({ targets: gas, scale: 1.15, alpha: 0, duration: 480, onComplete: () => gas.destroy() });

    const near = this.normals()
      .filter((t) => !t.frozen)
      .sort(
        (a, b) =>
          Phaser.Math.Distance.Squared(x, y, a.sprite.x, a.sprite.y) -
          Phaser.Math.Distance.Squared(x, y, b.sprite.x, b.sprite.y),
      )
      .slice(0, 3);
    this.freezeList(near);
  }

  addBomb(x: number, y: number, level: number): Tsum {
    const r = this.balance.tsumRadius * (0.95 + level * 0.07);
    const sprite = this.createBody(x, y, 'img_bomb', r);
    sprite.setDepth(2);
    const tsum: Tsum = {
      id: this.nextId++,
      sprite,
      type: 'bomb',
      baseRadius: r,
      radius: r,
      shrunk: false,
      kind: 'bomb',
      bombLevel: level,
      frozen: false,
      isWild: false,
      alive: true,
    };
    this.tsums.push(tsum);
    this.scene.tweens.add({
      targets: sprite,
      alpha: { from: 0, to: 1 },
      duration: 200,
    });
    return tsum;
  }

  freezeList(targets: Tsum[]): number {
    for (const t of targets) {
      if (t.frozen || !t.alive) continue;
      t.frozen = true;
      const ice = this.scene.add
        .image(t.sprite.x, t.sprite.y, 'img_ice')
        .setScale((t.radius * 2.08) / TEX_SIZE)
        .setDepth(2.5);
      t.iceSprite = ice;
    }
    return targets.length;
  }

  freezeRandom(count: number): number {
    const candidates = this.normals().filter((t) => !t.frozen);
    const targets = this.rng.shuffle([...candidates]).slice(0, count);
    return this.freezeList(targets);
  }

  unfreeze(list: Tsum[]): void {
    for (const t of list) {
      if (!t.frozen) continue;
      t.frozen = false;
      if (t.iceSprite) {
        const ice = t.iceSprite;
        t.iceSprite = undefined;
        this.scene.tweens.add({
          targets: ice,
          scale: ice.scale * 1.4,
          alpha: 0,
          duration: 220,
          onComplete: () => ice.destroy(),
        });
      }
      this.burst(t.sprite.x, t.sprite.y);
    }
  }

  /** 顛倒魔鏡：瓶內重力上下反轉，角色全部浮向瓶頂天花板 */
  setInvertedGravity(inverted: boolean): void {
    if (this.invertedGravity === inverted) return;
    this.invertedGravity = inverted;

    if (inverted) {
      const { x, y, w } = this.rect;
      this.ceilingBody = this.scene.matter.add.rectangle(x + w / 2, y - 16, w + 120, 44, {
        isStatic: true,
        friction: 0.05,
        label: 'ceiling',
      });
      this.scene.matter.world.setGravity(0, -1.15);
      for (const t of this.tsums) {
        if (t.alive) t.sprite.setVelocity((Math.random() - 0.5) * 3, -4);
      }
    } else {
      if (this.ceilingBody) {
        this.scene.matter.world.remove(this.ceilingBody);
        this.ceilingBody = undefined;
      }
      this.scene.matter.world.setGravity(0, 1.4);
      for (const t of this.tsums) {
        if (t.alive) t.sprite.setVelocity((Math.random() - 0.5) * 2, 3);
      }
    }
  }

  /** 縮小魔藥：隨機將數顆角色縮小成迷你尺寸一段時間 */
  shrinkRandom(count: number, durationMs: number): void {
    const pool = this.normals().filter((t) => !t.shrunk);
    const targets = this.rng.shuffle([...pool]).slice(0, count);
    for (const t of targets) {
      t.shrunk = true;
      t.radius = t.baseRadius * 0.6;
      const w = t.sprite.width || TEX_SIZE;
      t.sprite.setScale((t.radius * 2) / w);
      if (t.iceSprite) t.iceSprite.setScale((t.radius * 2.08) / TEX_SIZE);
      this.burst(t.sprite.x, t.sprite.y);

      this.scene.time.delayedCall(durationMs, () => {
        if (!t.alive || !t.shrunk) return;
        t.shrunk = false;
        t.radius = t.baseRadius;
        const w2 = t.sprite.width || TEX_SIZE;
        t.sprite.setScale((t.radius * 2) / w2);
        if (t.iceSprite) t.iceSprite.setScale((t.radius * 2.08) / TEX_SIZE);
      });
    }
  }

  /** 青蛙詛咒：優先把對手的主角球變成青蛙，打亂技能充能節奏 */
  curseToFrogs(mainType: string, count: number): void {
    const mains = this.rng.shuffle(this.normals().filter((t) => t.type === mainType && !t.isWild));
    const others = this.rng.shuffle(this.normals().filter((t) => t.type !== mainType && t.type !== 'frog' && !t.isWild));
    const targets = [...mains, ...others].slice(0, count);
    targets.forEach((t, i) => {
      this.scene.time.delayedCall(i * 45, () => {
        if (t.alive) this.setType(t, 'frog');
      });
    });
  }

  /** 找出緊鄰被消除角色的障礙球（荊棘／毒蘋果）或冰凍球 */
  neighborsOf(sources: Tsum[], filter: (t: Tsum) => boolean): Tsum[] {
    const set = new Set<Tsum>();
    for (const src of sources) {
      for (const other of this.tsums) {
        if (other === src || !other.alive || !filter(other)) continue;
        const d = Phaser.Math.Distance.Between(src.sprite.x, src.sprite.y, other.sprite.x, other.sprite.y);
        if (d <= (src.radius + other.radius) * 1.38) set.add(other);
      }
    }
    return [...set];
  }

  /** 大野狼吹氣：給瓶中所有角色施加風力搖晃 */
  applyGust(): void {
    for (const t of this.tsums) {
      if (!t.alive) continue;
      const vx = (Math.random() - 0.5) * 18;
      const vy = -(6 + Math.random() * 12);
      t.sprite.setVelocity(vx, vy);
      t.sprite.setAngularVelocity((Math.random() - 0.5) * 0.35);
    }
  }

  tsumAt(px: number, py: number, hitFactor = 1.2, filter?: (t: Tsum) => boolean): Tsum | undefined {
    let best: Tsum | undefined;
    let bestD = Infinity;
    for (const t of this.tsums) {
      if (filter && !filter(t)) continue;
      const d = Phaser.Math.Distance.Between(px, py, t.sprite.x, t.sprite.y);
      if (d <= t.radius * hitFactor && d < bestD) {
        best = t;
        bestD = d;
      }
    }
    return best;
  }

  isAdjacent(a: Tsum, b: Tsum): boolean {
    const d = Phaser.Math.Distance.Between(a.sprite.x, a.sprite.y, b.sprite.x, b.sprite.y);
    return d <= (a.radius + b.radius) * this.balance.linkRangeFactor;
  }

  within(cx: number, cy: number, radius: number, filter?: (t: Tsum) => boolean): Tsum[] {
    return this.tsums.filter(
      (t) =>
        (!filter || filter(t)) &&
        Phaser.Math.Distance.Between(cx, cy, t.sprite.x, t.sprite.y) <= radius + t.radius * 0.5,
    );
  }

  normals(): Tsum[] {
    return this.tsums.filter((t) => t.kind === 'normal');
  }

  setType(t: Tsum, type: string): void {
    if (t.kind !== 'normal') return;
    t.type = type;
    t.isWild = false;
    t.sprite.setTexture(this.resolveCharTexture(type));
    const s = this.scene.add.image(t.sprite.x, t.sprite.y, 'spark').setDepth(5).setScale(3).setBlendMode('ADD');
    this.scene.tweens.add({ targets: s, alpha: 0, scale: 5, duration: 350, onComplete: () => s.destroy() });
  }

  setWild(t: Tsum): void {
    if (t.kind !== 'normal') return;
    t.isWild = true;
    t.sprite.setTexture('img_wild_dwarf');
    const s = this.scene.add.image(t.sprite.x, t.sprite.y, 'spark').setDepth(5).setScale(3.2).setBlendMode('ADD');
    this.scene.tweens.add({ targets: s, alpha: 0, scale: 5.5, duration: 380, onComplete: () => s.destroy() });
  }

  remove(list: Tsum[], stagger = 0): void {
    list.forEach((t, i) => {
      if (!t.alive) return;
      t.alive = false;
      if (t.iceSprite) {
        t.iceSprite.destroy();
        t.iceSprite = undefined;
      }
      const idx = this.tsums.indexOf(t);
      if (idx >= 0) this.tsums.splice(idx, 1);
      const { x, y, rotation, scaleX } = t.sprite;
      const key = t.sprite.texture.key;
      t.sprite.destroy();

      const ghost = this.scene.add.image(x, y, key).setScale(scaleX).setRotation(rotation).setDepth(4);
      this.scene.tweens.add({
        targets: ghost,
        scale: scaleX * 1.35,
        alpha: 0,
        delay: i * stagger,
        duration: 220,
        ease: 'Back.in',
        onComplete: () => ghost.destroy(),
      });
      this.scene.time.delayedCall(i * stagger, () => this.burst(x, y));
    });
  }

  private burst(x: number, y: number): void {
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * Math.PI * 2;
      const p = this.scene.add.image(x, y, 'spark').setDepth(6).setBlendMode('ADD').setScale(0.8 + Math.random());
      this.scene.tweens.add({
        targets: p,
        x: x + Math.cos(a) * (40 + Math.random() * 40),
        y: y + Math.sin(a) * (40 + Math.random() * 40),
        alpha: 0,
        duration: 380,
        onComplete: () => p.destroy(),
      });
    }
  }
}
