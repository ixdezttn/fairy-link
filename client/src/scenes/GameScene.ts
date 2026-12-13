import Phaser from 'phaser';
import type { Balance, CharacterDef } from '@shared/types';
import type { AttackType, PlayerSnapshot, ServerMessage } from '@shared/protocol';
import { Rng } from '@shared/rng';
import { bombLevelFor, bombScore, chainScore, skillScore } from '@shared/scoring';
import { Data, charKey, color, getChar, hex, Store, FONT } from '../core/data';
import { loc, t } from '../core/i18n';
import { playBgm, playChainStepSfx, playClearSfx, playSfx, setFeverAudio } from '../core/audio';
import { Board, type Tsum } from '../game/Board';
import { AttackManager } from '../game/AttackManager';
import { AiRival, type AiDifficulty } from '../game/AiRival';
import { SkillRegistry, type SkillContext } from '../game/skills';
import { Net } from '../net/NetClient';
import { createMuteButton, makeText } from '../ui/widgets';
import { ensureAllTextures } from './BootScene';

type State = 'countdown' | 'playing' | 'ended';

export interface MatchStats {
  mode: 'solo' | 'ai' | 'battle';
  mainId: string;
  aiDifficulty?: AiDifficulty;
  score: number;
  maxChain: number;
  maxCombo: number;
  cleared: number;
  skills: number;
  winnerId?: string | 'draw';
  players?: PlayerSnapshot[];
}

const BOTTLE = { x: 50, y: 270, w: 620, h: 830 };

function colorDistSq(a: string, b: string): number {
  const na = parseInt(a.replace('#', ''), 16);
  const nb = parseInt(b.replace('#', ''), 16);
  const dr = ((na >> 16) & 255) - ((nb >> 16) & 255);
  const dg = ((na >> 8) & 255) - ((nb >> 8) & 255);
  const db = (na & 255) - (nb & 255);
  return dr * dr + dg * dg + db * db;
}

export class GameScene extends Phaser.Scene {
  private b!: Balance;
  private main!: CharacterDef;
  private mode: 'solo' | 'ai' | 'battle' = 'solo';
  private aiDifficulty: AiDifficulty = 'normal';
  private aiRival?: AiRival;
  private board!: Board;
  private attackMgr!: AttackManager;
  private rng!: Rng;
  private state: State = 'countdown';
  private unsubNet?: () => void;
  private fillReportAcc = 0;

  // 遊戲數值
  private timeLeft = 0;
  private score = 0;
  private rivalScore = 0;
  private rivalName = '';
  private rivalHeroId = '';
  private combo = 0;
  private lastClearAt = -99999;
  private fever = false;
  private feverGauge = 0;
  private feverLeft = 0;
  private timeFreezeLeft = 0;
  private scoreBuffMult = 1;
  private scoreBuffLeft = 0;
  private skillCharge = 0;
  private shield = 0;
  private stats!: MatchStats;

  // 連線
  private chain: Tsum[] = [];
  private chainGfx!: Phaser.GameObjects.Graphics;
  private highlightGfx!: Phaser.GameObjects.Graphics;
  private chainCount?: Phaser.GameObjects.Text;

  // HUD
  private bg!: Phaser.GameObjects.Rectangle;
  private scoreText!: Phaser.GameObjects.Text;
  private rivalScoreText?: Phaser.GameObjects.Text;
  private vsBarGfx?: Phaser.GameObjects.Graphics;
  private timeText!: Phaser.GameObjects.Text;
  private timeGfx!: Phaser.GameObjects.Graphics;
  private comboText!: Phaser.GameObjects.Text;
  private feverGfx!: Phaser.GameObjects.Graphics;
  private skillGfx!: Phaser.GameObjects.Graphics;
  private skillIcon!: Phaser.GameObjects.Image;
  private skillHint!: Phaser.GameObjects.Text;
  private shieldText!: Phaser.GameObjects.Text;
  private skillPulse?: Phaser.Tweens.Tween;

  constructor() {
    super('Game');
  }

  private get isVsMode(): boolean {
    return this.mode === 'battle' || this.mode === 'ai';
  }

  init(data: { mainId: string; mode?: 'solo' | 'ai' | 'battle'; seed?: number; aiDifficulty?: AiDifficulty }): void {
    const seed = data.seed ?? Date.now();
    this.b = Data.balance;
    this.main = getChar(data.mainId);
    this.mode = data.mode ?? 'solo';
    this.aiDifficulty = data.aiDifficulty ?? Store.aiDifficulty;
    this.aiRival = undefined;
    this.rng = new Rng(seed);
    this.state = 'countdown';
    this.timeLeft = this.b.matchSeconds * 1000;
    this.score = 0;
    this.rivalScore = 0;
    this.rivalName = '';
    this.rivalHeroId = Data.characters[0].id;
    this.combo = 0;
    this.lastClearAt = -99999;
    this.fever = false;
    this.feverGauge = 0;
    this.feverLeft = 0;
    this.timeFreezeLeft = 0;
    this.scoreBuffMult = 1;
    this.scoreBuffLeft = 0;
    this.skillCharge = 0;
    this.shield = 0;
    this.fillReportAcc = 0;
    this.chain = [];
    this.chainCount = undefined;
    this.skillPulse = undefined;
    this.rivalScoreText = undefined;
    this.vsBarGfx = undefined;

    if (this.mode === 'battle' && Net.state) {
      const rival = Net.state.players.find((p) => p.sessionId !== Net.myId);
      if (rival) {
        this.rivalName = rival.nickname;
        this.rivalHeroId = rival.heroId;
      }
    } else if (this.mode === 'ai') {
      this.aiRival = new AiRival(this.aiDifficulty, this.b, seed, (id, atkType, amt) => {
        if (this.state === 'playing') {
          this.attackMgr.enqueueWarning(id, atkType, amt, 2000);
        }
      });
      this.rivalName = this.aiRival.nickname;
      this.rivalHeroId = this.aiRival.hero.id;
    }

    this.stats = {
      mode: this.mode,
      mainId: data.mainId,
      aiDifficulty: this.aiDifficulty,
      score: 0,
      maxChain: 0,
      maxCombo: 0,
      cleared: 0,
      skills: 0,
    };
  }

  create(): void {
    ensureAllTextures(this);
    this.bg = this.add.rectangle(360, 640, 720, 1280, hex(color('background'))).setDepth(-10);
    if (this.textures.exists('img_background')) {
      this.add.image(360, 640, 'img_background').setDisplaySize(720, 1280).setDepth(-9);
    }

    // 瓶子裡的角色種類：主角 + 4 位來自不同色系群組（colorGroup）的隨機配角，確保顏色與外觀高度區隔
    const picked: CharacterDef[] = [this.main];
    const usedGroups = new Set<string>(this.main.colorGroup ? [this.main.colorGroup] : []);
    const candidates = this.rng.shuffle(Data.characters.filter((c) => c.id !== this.main.id));

    // 第一輪：優先從不同 colorGroup 挑出配角，且兼顧 RGB 距離
    for (const cand of candidates) {
      if (picked.length >= this.b.typesOnBoard) break;
      const grp = cand.colorGroup ?? cand.id;
      if (usedGroups.has(grp)) continue;
      usedGroups.add(grp);
      picked.push(cand);
    }

    // 第二輪：若 typesOnBoard > 群組數，再以顏色距離最遠者補齊
    while (picked.length < this.b.typesOnBoard) {
      const remaining = candidates.filter((c) => !picked.includes(c));
      if (!remaining.length) break;
      remaining.sort(
        (a, b) =>
          Math.min(...picked.map((p) => colorDistSq(p.color, b.color))) -
          Math.min(...picked.map((p) => colorDistSq(p.color, a.color))),
      );
      picked.push(remaining[0]);
    }
    const types = picked.map((c) => c.id);
    this.board = new Board(this, BOTTLE, types, this.rng, this.b);

    this.attackMgr = new AttackManager(this, this.board, this.main.id, {
      consumeShield: () => {
        if (this.shield > 0) {
          this.shield--;
          return true;
        }
        return false;
      },
      interruptChain: () => {
        this.chain = [];
        this.chainGfx.clear();
        this.highlightGfx.clear();
      },
      onNotice: (msg, col = 0xff6f9f) => this.banner(msg, col, 550, 0.52),
    });

    this.highlightGfx = this.add.graphics().setDepth(2.8);
    this.chainGfx = this.add.graphics().setDepth(3);
    this.buildHud();
    this.bindInput();
    playBgm(this);
    setFeverAudio(false);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      setFeverAudio(false);
    });

    if (this.mode === 'battle') {
      this.unsubNet = Net.subscribe((msg) => this.onServerMessage(msg));
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
        this.unsubNet?.();
        this.unsubNet = undefined;
        this.attackMgr.clearAll();
      });
    }

    // 開場倒數：先讓角色掉滿瓶子（2.5 秒與伺服器一致）
    this.time.delayedCall(1400, () => {
      playSfx(this, 'ready');
      this.banner(t('game.ready'), 0xffffff, 700);
    });
    this.time.delayedCall(2500, () => {
      if (this.state === 'countdown') {
        playSfx(this, 'go');
        this.banner(t('game.go'), hex(color('primary')), 600);
        this.state = 'playing';
      }
    });
  }

  private onServerMessage(msg: ServerMessage): void {
    if (msg.type === 'room_state') {
      const st = msg.state;
      if (st.phase === 'playing' && this.state === 'countdown') {
        this.state = 'playing';
      }
      if (st.phase === 'playing') {
        this.timeLeft = st.timeLeftMs;
      }
      const me = st.players.find((p) => p.sessionId === Net.myId);
      const rival = st.players.find((p) => p.sessionId !== Net.myId);
      if (me) this.score = Math.max(this.score, me.score);
      if (rival) {
        this.rivalScore = rival.score;
        this.rivalName = rival.nickname;
      }
    } else if (msg.type === 'incoming_attack') {
      if (this.state === 'playing') {
        this.attackMgr.enqueueWarning(msg.id, msg.attackType, msg.amount, msg.warnMs);
      }
    } else if (msg.type === 'match_end') {
      if (this.state !== 'ended') {
        this.finishBattleMatch(msg.winnerId, msg.players);
      }
    }
  }

  // ─────────────────────────── HUD ───────────────────────────

  private buildHud(): void {
    const D = 10;
    const panel = this.add.graphics().setDepth(D);
    panel.fillStyle(hex(color('panel')), 1);
    panel.fillRoundedRect(-20, -40, 760, 280, 40);
    panel.fillStyle(0x000000, 0.06);
    panel.fillRect(0, 236, 720, 6);

    this.timeGfx = this.add.graphics().setDepth(D);
    this.timeText = makeText(this, 95, 110, '60', 48).setDepth(D + 1);

    if (this.isVsMode) {
      makeText(this, 310, 44, t('game.score'), 23, '#9b88ad').setDepth(D);
      this.scoreText = makeText(this, 310, 98, '0', 64, color('text')).setDepth(D);
      this.comboText = makeText(this, 310, 152, '', 26, color('accent')).setDepth(D);

      // 對手即時分數卡（右上）
      const card = this.add.graphics().setDepth(D);
      card.fillStyle(0xffffff, 0.85);
      card.fillRoundedRect(490, 26, 205, 134, 24);
      this.add.image(535, 76, charKey(this.rivalHeroId)).setDisplaySize(58, 58).setDepth(D + 1);
      makeText(this, 622, 56, this.rivalName || 'Rival', 20, '#6f5c82').setDepth(D + 1);
      this.rivalScoreText = makeText(this, 622, 95, '0', 32, color('accent')).setDepth(D + 1);
      this.vsBarGfx = this.add.graphics().setDepth(D + 1);
    } else {
      makeText(this, 360, 52, t('game.score'), 26, '#9b88ad').setDepth(D);
      this.scoreText = makeText(this, 360, 112, '0', 72, color('text')).setDepth(D);
      this.comboText = makeText(this, 360, 178, '', 30, color('accent')).setDepth(D);

      this.add.image(625, 100, charKey(this.main.id)).setDisplaySize(96, 96).setDepth(D);
      makeText(this, 625, 165, loc(this.main.name), 20).setDepth(D);
    }

    this.feverGfx = this.add.graphics().setDepth(D);

    // 技能按鈕
    this.skillGfx = this.add.graphics().setDepth(D);
    this.skillIcon = this.add.image(360, 1185, charKey(this.main.id)).setDisplaySize(112, 112).setDepth(D + 1);
    this.skillIcon.setInteractive({ useHandCursor: true });
    this.skillIcon.on('pointerdown', () => this.tryUseSkill());
    makeText(this, 540, 1170, loc(this.main.skill.name), 26, this.main.color).setDepth(D);
    this.skillHint = makeText(this, 540, 1208, '', 22, '#9b88ad').setDepth(D);
    this.shieldText = makeText(this, 195, 1185, '', 26, '#c05a8a').setDepth(D);
    createMuteButton(this, 68, 1185, D + 1);

    this.drawHud();
  }

  private drawHud(): void {
    const ratio = Math.max(0, this.timeLeft / (this.b.matchSeconds * 1000));
    const g = this.timeGfx;
    g.clear();
    g.fillStyle(this.timeFreezeLeft > 0 ? 0xe8f7ff : 0xffffff, 1);
    g.fillCircle(95, 110, 62);
    g.lineStyle(12, 0xeadff0, 1);
    g.strokeCircle(95, 110, 54);
    const ringCol = this.timeFreezeLeft > 0 ? 0x38c6d9 : ratio < 0.17 ? 0xff5252 : hex(color('accent'));
    g.lineStyle(12, ringCol, 1);
    g.beginPath();
    g.arc(95, 110, 54, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio, false);
    g.strokePath();
    this.timeText.setText(String(Math.ceil(this.timeLeft / 1000)));

    this.scoreText.setText(this.score.toLocaleString());
    this.comboText.setText(this.combo >= 2 && this.isComboAlive() ? t('game.combo', { n: this.combo }) : '');

    if (this.isVsMode && this.rivalScoreText && this.vsBarGfx) {
      this.rivalScoreText.setText(this.rivalScore.toLocaleString());
      const total = Math.max(1, this.score + this.rivalScore);
      const myShare = this.score === 0 && this.rivalScore === 0 ? 0.5 : this.score / total;
      const vb = this.vsBarGfx;
      vb.clear();
      vb.fillStyle(0x7c5cff, 0.85);
      vb.fillRoundedRect(508, 134, 170, 12, 6);
      vb.fillStyle(0xff6f9f, 1);
      vb.fillRoundedRect(508, 134, Math.max(12, Math.min(170, 170 * myShare)), 12, 6);
    }

    // Fever 條
    const f = this.feverGfx;
    f.clear();
    f.fillStyle(0xffffff, 1);
    f.fillRoundedRect(180, 205, 360, 22, 11);
    const fr = this.fever ? this.feverLeft / (this.b.feverSeconds * 1000) : this.feverGauge / this.b.feverGauge;
    if (fr > 0) {
      f.fillStyle(this.fever ? 0xffc23d : 0xb18cff, 1);
      f.fillRoundedRect(180, 205, Math.max(22, 360 * fr), 22, 11);
    }

    // 技能條圓環
    const need = this.main.skill.chargeNeeded;
    const sr = Math.min(1, this.skillCharge / need);
    const s = this.skillGfx;
    s.clear();
    s.fillStyle(0xffffff, 1);
    s.fillCircle(360, 1185, 76);
    s.lineStyle(14, 0xeadff0, 1);
    s.strokeCircle(360, 1185, 68);
    s.lineStyle(14, hex(this.main.color), 1);
    s.beginPath();
    s.arc(360, 1185, 68, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sr, false);
    s.strokePath();
    this.skillHint.setText(sr >= 1 ? t('game.skillReady') : `${Math.min(this.skillCharge, need)} / ${need}`);
    const statusBadges: string[] = [];
    if (this.shield > 0) statusBadges.push(t('game.shield', { n: this.shield }));
    if (this.timeFreezeLeft > 0) statusBadges.push(t('game.timeFrozen', { n: Math.ceil(this.timeFreezeLeft / 1000) }));
    if (this.scoreBuffLeft > 0) statusBadges.push(t('game.scoreBuff', { m: this.scoreBuffMult }));
    this.shieldText.setText(statusBadges.join('\n'));

    if (sr >= 1 && !this.skillPulse) {
      this.skillPulse = this.tweens.add({
        targets: this.skillIcon,
        scale: this.skillIcon.scale * 1.12,
        yoyo: true,
        repeat: -1,
        duration: 380,
      });
    } else if (sr < 1 && this.skillPulse) {
      this.skillPulse.stop();
      this.skillPulse = undefined;
      this.skillIcon.setDisplaySize(112, 112);
    }
  }

  // ─────────────────────────── 輸入 ───────────────────────────

  private bindInput(): void {
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
      if (this.state !== 'playing') return;
      const tsum = this.board.tsumAt(p.worldX, p.worldY);
      if (!tsum) return;
      if (tsum.kind === 'bomb') {
        this.explodeBomb(tsum);
        return;
      }
      if (tsum.kind === 'poison') {
        this.triggerPoisonTrap(tsum);
        return;
      }
      if (tsum.kind !== 'normal') return; // 荊棘球不可拉線
      this.chain = [tsum];
      playChainStepSfx(this, 1);
    });

    this.input.on(Phaser.Input.Events.POINTER_MOVE, (p: Phaser.Input.Pointer) => {
      if (this.state !== 'playing' || !p.isDown || !this.chain.length) return;

      // 拉線途中若直接壓到毒蘋果核心，會引爆毒蘋果並斷線
      const hitPoison = this.board.tsumAt(p.worldX, p.worldY, 0.72, (cand) => cand.kind === 'poison');
      if (hitPoison) {
        this.triggerPoisonTrap(hitPoison);
        return;
      }

      const last = this.chain[this.chain.length - 1];
      const prev = this.chain.length >= 2 ? this.chain[this.chain.length - 2] : undefined;
      const baseType = this.chain.find((x) => !x.isWild)?.type;

      // 優先感應可合法連接的相鄰同色球（或往回退上一顆），提升快速滑動手感
      const tsum =
        this.board.tsumAt(p.worldX, p.worldY, 1.3, (cand) => {
          if (cand.kind !== 'normal' || cand === last) return false;
          if (cand === prev) return true;
          if (this.chain.includes(cand)) return false;
          if (baseType && !cand.isWild && cand.type !== baseType) return false;
          return this.board.isAdjacent(last, cand);
        }) ?? this.board.tsumAt(p.worldX, p.worldY);

      if (!tsum || tsum.kind !== 'normal' || tsum === last) return;
      if (prev && tsum === prev) {
        this.chain.pop();
        playChainStepSfx(this, this.chain.length);
        return;
      }
      if (this.chain.includes(tsum)) return;
      if (baseType && !tsum.isWild && tsum.type !== baseType) return;
      if (!this.board.isAdjacent(last, tsum)) return;
      this.chain.push(tsum);
      playChainStepSfx(this, this.chain.length);
    });

    const end = () => this.finishChain();
    this.input.on(Phaser.Input.Events.POINTER_UP, end);
    this.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, end);
    this.input.on(Phaser.Input.Events.GAME_OUT, end);
  }

  private finishChain(): void {
    const chain = this.chain.filter((x) => x.alive);
    this.chain = [];
    this.chainGfx.clear();
    this.highlightGfx.clear();
    if (this.state !== 'playing' || chain.length < this.b.chainMin) return;
    this.clearChain(chain);
  }

  /** 從目前鏈尾出發，找出所有可一路連通到的同色角色（與萬用小矮人） */
  private findReachable(last: Tsum, baseType: string): Tsum[] {
    const visited = new Set<Tsum>(this.chain);
    const queue: Tsum[] = [last];
    const reachable: Tsum[] = [];
    const normals = this.board.normals();

    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const cand of normals) {
        if (visited.has(cand)) continue;
        if (!cand.isWild && cand.type !== baseType) continue;
        if (!this.board.isAdjacent(cur, cand)) continue;
        visited.add(cand);
        reachable.push(cand);
        queue.push(cand);
      }
    }
    return reachable;
  }

  private drawChain(): void {
    const g = this.chainGfx;
    const hg = this.highlightGfx;
    g.clear();
    hg.clear();
    this.chain = this.chain.filter((x) => x.alive);
    if (!this.chain.length) return;
    const baseType = this.chain.find((x) => !x.isWild)?.type;
    const col = baseType ? hex(getChar(baseType).color) : 0xffca28;
    const last = this.chain[this.chain.length - 1];

    // 將目前可一路連通到的同類角色反白提示（已連進鏈中的保持清晰）
    if (baseType) {
      const reachable = this.findReachable(last, baseType);
      for (const r of reachable) {
        hg.fillStyle(0xffffff, 0.58);
        hg.fillCircle(r.sprite.x, r.sprite.y, r.radius * 1.02);
      }
    }

    const pts = this.chain.map((x) => new Phaser.Math.Vector2(x.sprite.x, x.sprite.y));
    if (pts.length >= 2) {
      g.lineStyle(26, 0xffffff, 0.95);
      g.strokePoints(pts, false, false);
      g.lineStyle(14, col, 1);
      g.strokePoints(pts, false, false);
    }
    for (const x of this.chain) {
      g.lineStyle(7, 0xffffff, 1);
      g.strokeCircle(x.sprite.x, x.sprite.y, x.radius + 3);
      g.lineStyle(4, col, 1);
      g.strokeCircle(x.sprite.x, x.sprite.y, x.radius + 3);
    }
    const label = this.chain.length;
    g.fillStyle(col, 1);
    g.fillCircle(last.sprite.x + last.radius * 0.7, last.sprite.y - last.radius * 0.7, 22);
    this.chainCount ??= makeText(this, 0, 0, '', 26, '#ffffff').setDepth(4);
    this.chainCount
      .setText(String(label))
      .setPosition(last.sprite.x + last.radius * 0.7, last.sprite.y - last.radius * 0.7);
  }

  // ─────────────────────────── 規則 ───────────────────────────

  private isComboAlive(): boolean {
    return this.time.now - this.lastClearAt <= this.b.comboWindowMs;
  }

  private registerCombo(): void {
    this.combo = this.isComboAlive() ? this.combo + 1 : 1;
    this.lastClearAt = this.time.now;
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
  }

  private addScore(pts: number, x: number, y: number): void {
    this.score += pts;
    const txt = this.add
      .text(x, y, `+${pts.toLocaleString()}`, {
        fontFamily: FONT,
        fontSize: pts >= 3000 ? '46px' : '34px',
        color: this.fever ? '#ffc23d' : '#ffffff',
        fontStyle: 'bold',
        stroke: '#4A3A5A',
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setDepth(8);
    this.tweens.add({ targets: txt, y: y - 70, alpha: 0, duration: 900, ease: 'Cubic.out', onComplete: () => txt.destroy() });
  }

  private get activeBonus(): number {
    return this.scoreBuffLeft > 0 ? this.scoreBuffMult : 1;
  }

  private onCleared(list: Tsum[], chargeSkill: boolean): void {
    this.stats.cleared += list.length;
    if (chargeSkill) {
      this.skillCharge += list.filter((x) => x.type === this.main.id || x.isWild).length;
    }
    if (!this.fever) {
      this.feverGauge += list.length;
      if (this.feverGauge >= this.b.feverGauge) this.startFever();
    }
  }

  private clearChain(chain: Tsum[]): void {
    const n = chain.length;
    const last = chain[n - 1];
    const lx = last.sprite.x;
    const ly = last.sprite.y;

    // 連 5 個以上可抵銷預告中的干擾
    this.attackMgr.tryCounterWithChain(n);

    // 冰凍角色第一次被連到只會碎冰解凍；未冰凍角色正常消除
    const frozenInChain = chain.filter((x) => x.frozen);
    const toRemove = chain.filter((x) => !x.frozen);
    // 緊鄰消除球的荊棘球與毒蘋果一併淨化清掉、緊鄰的冰凍球一併解凍
    const nearHazards = this.board.neighborsOf(chain, (t) => t.kind === 'thorn' || t.kind === 'poison');
    const nearFrozen = this.board.neighborsOf(chain, (t) => t.kind === 'normal' && t.frozen && !chain.includes(t));

    if (frozenInChain.length || nearFrozen.length) {
      this.board.unfreeze([...frozenInChain, ...nearFrozen]);
      playSfx(this, 'unfreeze');
    }
    if (nearHazards.length) {
      this.board.remove(nearHazards, 20);
    }

    const effectiveCount = Math.max(this.b.chainMin, toRemove.length || n);
    this.registerCombo();
    const feverNow = this.fever;
    this.addScore(chainScore(effectiveCount, this.combo, feverNow, this.b, this.activeBonus), lx, ly - 30);
    if (toRemove.length) {
      this.board.remove(toRemove, 28);
      this.onCleared(toRemove, true);
    }
    this.stats.maxChain = Math.max(this.stats.maxChain, n);
    playClearSfx(this, n);

    if (this.mode === 'battle') {
      Net.send({ type: 'clear_event', kind: 'chain', count: n, fever: feverNow });
    }

    const lv = bombLevelFor(n, this.b);
    if (lv > 0) {
      this.time.delayedCall(n * 28 + 60, () => this.board.addBomb(lx, ly, lv));
      const baseType = chain.find((x) => !x.isWild)?.type;
      const bCol = baseType ? hex(getChar(baseType).color) : 0xffca28;
      this.banner(t('game.chain', { n }), bCol, 500, 0.8);
      this.aiRival?.receivePlayerInterference(lv);
    }
  }

  private triggerPoisonTrap(apple: Tsum): void {
    this.chain = [];
    this.chainGfx.clear();
    this.board.detonatePoisonApple(apple);
    this.cameras.main.shake(260, 0.01);
    playSfx(this, 'attack');
    this.banner(t('game.poisonHit'), 0x76ff03, 550, 0.56);
  }

  private explodeBomb(bomb: Tsum): void {
    const radius = this.b.bombRadius[bomb.bombLevel - 1] ?? this.b.bombRadius[0];
    const { x, y } = bomb.sprite;
    const hitAll = this.board.within(x, y, radius, (o) => o !== bomb);
    const frozenTargets = hitAll.filter((o) => o.kind === 'normal' && o.frozen);
    const removeTargets = hitAll.filter(
      (o) => (o.kind === 'normal' && !o.frozen) || o.kind === 'thorn' || o.kind === 'poison',
    );

    this.board.remove([bomb]);
    if (frozenTargets.length) this.board.unfreeze(frozenTargets);

    const ring = this.add.circle(x, y, radius, 0xfff3b0, 0.6).setDepth(7).setScale(0.2).setBlendMode('ADD');
    this.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 380, onComplete: () => ring.destroy() });
    this.cameras.main.shake(180, 0.006);
    playSfx(this, 'bomb');

    this.registerCombo();
    const feverNow = this.fever;
    const scoredCount = removeTargets.length + frozenTargets.length;
    if (scoredCount > 0) {
      this.addScore(bombScore(scoredCount, bomb.bombLevel, this.combo, feverNow, this.b, this.activeBonus), x, y);
      if (removeTargets.length) {
        this.board.remove(removeTargets, 10);
        this.onCleared(
          removeTargets.filter((o) => o.kind === 'normal'),
          true,
        );
      }
      if (this.mode === 'battle') {
        Net.send({ type: 'clear_event', kind: 'bomb', count: scoredCount, level: bomb.bombLevel, fever: feverNow });
      }
      this.aiRival?.receivePlayerInterference(1);
    }
  }

  private tryUseSkill(): void {
    if (this.state !== 'playing' || this.skillCharge < this.main.skill.chargeNeeded) return;
    const fn = SkillRegistry[this.main.skill.type];
    if (!fn) return;

    this.skillCharge = 0;
    this.stats.skills++;
    this.finishChain();
    playSfx(this, 'skill');
    this.banner(loc(this.main.skill.name), hex(this.main.color), 700);

    const ctx: SkillContext = {
      scene: this,
      board: this.board,
      rng: this.rng,
      mode: this.mode,
      mainType: this.main.id,
      params: this.main.skill.params,
      clear: (list, stagger = 30) => {
        const alive = list.filter((x) => x.alive);
        if (!alive.length) return;
        this.board.unfreeze(alive.filter((x) => x.frozen));
        const nearHazards = this.board.neighborsOf(alive, (o) => o.kind === 'thorn' || o.kind === 'poison');
        const cx = alive.reduce((s, x) => s + x.sprite.x, 0) / alive.length;
        const cy = alive.reduce((s, x) => s + x.sprite.y, 0) / alive.length;
        this.registerCombo();
        const feverNow = this.fever;
        this.addScore(skillScore(alive.length, this.combo, feverNow, this.b, this.activeBonus), cx, cy);
        this.board.remove([...alive, ...nearHazards], stagger);
        this.onCleared(alive, false);
        if (this.mode === 'battle') {
          Net.send({ type: 'clear_event', kind: 'skill', count: alive.length, fever: feverNow });
        }
      },
      sendAttack: (type, amount) => this.sendAttack(type, amount),
      addShield: (n) => {
        this.shield += n;
      },
      pauseTimer: (durationMs) => {
        this.timeFreezeLeft = Math.max(this.timeFreezeLeft, durationMs);
        this.aiRival?.pause(durationMs);
        this.banner(t('game.timeFrozen', { n: Math.round(durationMs / 1000) }), 0x38c6d9, 650, 0.62);
      },
      addScoreBuff: (mult, durationMs) => {
        this.scoreBuffMult = mult;
        this.scoreBuffLeft = Math.max(this.scoreBuffLeft, durationMs);
        if (this.mode === 'battle') {
          Net.send({ type: 'skill_buff', multiplier: mult, durationMs });
        }
      },
      showBanner: (msg, col = 0xffca28) => {
        this.banner(msg, col, 700, 0.58);
      },
    };
    this.time.delayedCall(350, () => fn(ctx));
  }

  private startFever(): void {
    this.fever = true;
    this.feverGauge = 0;
    this.feverLeft = this.b.feverSeconds * 1000;
    this.banner(t('game.fever'), 0xffc23d, 900);
    playSfx(this, 'fever');
    setFeverAudio(true);
    this.tweens.addCounter({
      from: 0,
      to: 100,
      duration: 400,
      onUpdate: (tw) => {
        const c = Phaser.Display.Color.Interpolate.ColorWithColor(
          Phaser.Display.Color.ValueToColor(hex(color('background'))),
          Phaser.Display.Color.ValueToColor(hex(color('backgroundFever'))),
          100,
          tw.getValue() ?? 0,
        );
        this.bg.setFillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b));
      },
    });
    if (this.mode === 'battle') {
      Net.send({ type: 'fever_start' });
    }
    this.aiRival?.receivePlayerInterference(2);
  }

  private endFever(): void {
    this.fever = false;
    setFeverAudio(false);
    this.bg.setFillStyle(hex(color('background')));
  }

  private sendAttack(type: string, amount: number): void {
    if (this.mode === 'battle') {
      Net.send({ type: 'skill_attack', attackType: type as AttackType, amount });
      this.floatHint(t('game.attackSent'));
    } else if (this.mode === 'ai' && this.aiRival) {
      this.aiRival.receivePlayerInterference(2);
      this.floatHint(t('game.attackSent'));
    } else {
      this.floatHint(t('game.vsOnly'));
    }
  }

  // ─────────────────────────── 流程 ───────────────────────────

  update(_time: number, delta: number): void {
    this.board.update(delta, this.state !== 'ended');

    if (this.state === 'playing') {
      this.attackMgr.update(delta);

      if (this.timeFreezeLeft > 0) {
        this.timeFreezeLeft = Math.max(0, this.timeFreezeLeft - delta);
      } else {
        this.timeLeft -= delta;
      }

      if (this.scoreBuffLeft > 0) {
        this.scoreBuffLeft = Math.max(0, this.scoreBuffLeft - delta);
        if (this.scoreBuffLeft === 0) this.scoreBuffMult = 1;
      }

      if (this.aiRival) {
        this.aiRival.update(delta);
        this.rivalScore = this.aiRival.score;
      }

      if (this.mode === 'battle') {
        this.fillReportAcc += delta;
        if (this.fillReportAcc >= 500) {
          this.fillReportAcc = 0;
          Net.send({ type: 'board_fill', fillPercent: this.board.fillPercent });
        }
      }

      if (this.fever) {
        this.feverLeft -= delta;
        if (this.feverLeft <= 0) this.endFever();
      }
      if (this.combo > 0 && !this.isComboAlive()) this.combo = 0;

      if (this.mode === 'solo' && this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.endSoloMatch();
      } else if (this.mode === 'ai' && this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.endAiMatch();
      } else if (this.mode === 'battle' && this.timeLeft < 0) {
        this.timeLeft = 0;
      }
    }

    this.drawChain();
    if (!this.chain.length) this.chainCount?.setText('');
    this.drawHud();
  }

  private endSoloMatch(): void {
    this.state = 'ended';
    this.chain = [];
    this.chainGfx.clear();
    this.attackMgr.clearAll();
    if (this.fever) this.endFever();
    playSfx(this, 'timeup');
    this.banner(t('game.timeUp'), 0xff6f9f, 1200);
    this.stats.score = this.score;
    this.time.delayedCall(1800, () => this.scene.start('Result', { ...this.stats }));
  }

  private endAiMatch(): void {
    const ai = this.aiRival!;
    const myId = Net.myId;
    const meSnap: PlayerSnapshot = {
      sessionId: myId,
      nickname: Store.nickname || 'YOU',
      heroId: this.main.id,
      ready: true,
      score: this.score,
      combo: this.combo,
      maxChain: this.stats.maxChain,
      maxCombo: this.stats.maxCombo,
      cleared: this.stats.cleared,
      skills: this.stats.skills,
      fillPercent: this.board.fillPercent,
      connected: true,
    };
    const aiSnap = ai.toSnapshot();
    const winnerId: string | 'draw' =
      this.score > aiSnap.score ? myId : aiSnap.score > this.score ? aiSnap.sessionId : 'draw';
    this.finishBattleMatch(winnerId, [meSnap, aiSnap]);
  }

  private finishBattleMatch(winnerId: string | 'draw', players: PlayerSnapshot[]): void {
    this.state = 'ended';
    this.timeLeft = 0;
    this.chain = [];
    this.chainGfx.clear();
    this.attackMgr.clearAll();
    if (this.fever) this.endFever();
    playSfx(this, 'timeup');
    this.banner(t('game.timeUp'), 0xff6f9f, 1200);

    const me = players.find((p) => p.sessionId === Net.myId);
    if (me) {
      this.score = me.score;
      this.stats.maxChain = Math.max(this.stats.maxChain, me.maxChain);
      this.stats.maxCombo = Math.max(this.stats.maxCombo, me.maxCombo);
      this.stats.cleared = me.cleared || this.stats.cleared;
    }
    this.stats.score = this.score;
    this.stats.winnerId = winnerId;
    this.stats.players = players;

    this.time.delayedCall(1800, () => this.scene.start('Result', { ...this.stats }));
  }

  // ─────────────────────────── 特效 ───────────────────────────

  private banner(text: string, col: number, hold: number, scale = 1): void {
    const txt = this.add
      .text(360, 640, text, {
        fontFamily: FONT,
        fontSize: `${Math.round(88 * scale)}px`,
        color: '#' + col.toString(16).padStart(6, '0'),
        fontStyle: 'bold',
        stroke: '#4A3A5A',
        strokeThickness: 12,
      })
      .setOrigin(0.5)
      .setDepth(20)
      .setScale(0.3)
      .setAlpha(0);
    this.tweens.chain({
      targets: txt,
      tweens: [
        { scale: 1, alpha: 1, duration: 220, ease: 'Back.out' },
        { alpha: 0, y: 600, delay: hold, duration: 250 },
      ],
      onComplete: () => txt.destroy(),
    });
  }

  private floatHint(msg: string): void {
    const txt = makeText(this, 360, 1080, msg, 24, '#ffffff', {
      backgroundColor: '#4A3A5ACC',
      padding: { x: 16, y: 8 },
    }).setDepth(20);
    this.tweens.add({ targets: txt, alpha: 0, delay: 1300, duration: 400, onComplete: () => txt.destroy() });
  }
}
