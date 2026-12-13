import type { Balance, CharacterDef } from '@shared/types';
import { RANDOM_ATTACKS, type AttackType, type PlayerSnapshot } from '@shared/protocol';
import { Rng } from '@shared/rng';
import { bombLevelFor, bombScore, chainScore, skillScore } from '@shared/scoring';
import { Data, getChar } from '../core/data';
import { loc, t } from '../core/i18n';

export type AiDifficulty = 'easy' | 'normal' | 'hard';

interface DifficultyProfile {
  minIntervalMs: number;
  maxIntervalMs: number;
  /** 連鎖長度權重池 */
  chainPool: readonly number[];
  bombDetonateChance: number;
  attackChanceScale: number;
}

const PROFILES: Record<AiDifficulty, DifficultyProfile> = {
  easy: {
    minIntervalMs: 2400,
    maxIntervalMs: 3800,
    chainPool: [3, 3, 3, 4, 4, 5, 5, 6, 7],
    bombDetonateChance: 0.55,
    attackChanceScale: 0.65,
  },
  normal: {
    minIntervalMs: 1600,
    maxIntervalMs: 2700,
    chainPool: [3, 3, 4, 4, 5, 5, 6, 6, 7, 8],
    bombDetonateChance: 0.8,
    attackChanceScale: 1.0,
  },
  hard: {
    minIntervalMs: 1050,
    maxIntervalMs: 1950,
    chainPool: [3, 4, 4, 5, 6, 6, 7, 7, 8, 9, 10],
    bombDetonateChance: 0.95,
    attackChanceScale: 1.0,
  },
};

/**
 * 本地電腦 AI 對手模擬器：
 * 使用與玩家完全相同的計分公式、Fever、炸彈與角色技能充能規則，
 * 同時會受玩家的干擾攻擊影響（減速／中斷連擊），並向玩家發送童話干擾預告。
 */
export class AiRival {
  public readonly sessionId = 'ai_rival';
  public readonly hero: CharacterDef;
  public readonly nickname: string;

  public score = 0;
  public combo = 0;
  public maxChain = 0;
  public maxCombo = 0;
  public cleared = 0;
  public skills = 0;

  private rng: Rng;
  private profile: DifficultyProfile;
  private elapsedMs = 0;
  private lastClearAt = -99999;
  private nextActionIn = 1800;
  private pendingBombs: number[] = [];
  private skillCharge = 0;
  private shield = 0;
  private fever = false;
  private feverGauge = 0;
  private feverLeftMs = 0;
  private buffMult = 1;
  private buffLeftMs = 0;
  private pausedLeftMs = 0;
  private attackSeq = 1;

  constructor(
    public readonly difficulty: AiDifficulty,
    private readonly balance: Balance,
    seed: number,
    private readonly onSendAttack: (id: string, type: AttackType, amount: number) => void,
    heroId?: string,
  ) {
    this.rng = new Rng((seed ^ 0x51a7beef) >>> 0);
    this.profile = PROFILES[difficulty];
    const chosenId = heroId ?? this.rng.pick(Data.characters).id;
    this.hero = getChar(chosenId);
    this.nickname = t('select.aiName', { name: loc(this.hero.name) });
    this.nextActionIn = this.rollInterval();
  }

  private rollInterval(): number {
    return this.rng.int(this.profile.minIntervalMs, this.profile.maxIntervalMs);
  }

  /** 玩家對 AI 送出干擾時，真的會拖慢 AI 節奏或消耗 AI 的護盾！ */
  receivePlayerInterference(power = 1): void {
    if (this.shield > 0) {
      this.shield--;
      return;
    }
    const stunMs = 900 + Math.min(3, power) * 550;
    this.nextActionIn += stunMs;
  }

  /** 睡美人的時光暫停也會讓 AI 一起沉睡 */
  pause(durationMs: number): void {
    this.pausedLeftMs = Math.max(this.pausedLeftMs, durationMs);
  }

  private get activeBonus(): number {
    return this.buffLeftMs > 0 ? this.buffMult : 1;
  }

  update(deltaMs: number): void {
    if (this.pausedLeftMs > 0) {
      this.pausedLeftMs = Math.max(0, this.pausedLeftMs - deltaMs);
      return;
    }

    this.elapsedMs += deltaMs;

    if (this.buffLeftMs > 0) {
      this.buffLeftMs -= deltaMs;
      if (this.buffLeftMs <= 0) this.buffMult = 1;
    }

    if (this.fever) {
      this.feverLeftMs -= deltaMs;
      if (this.feverLeftMs <= 0) {
        this.fever = false;
      }
    }

    this.nextActionIn -= deltaMs;
    if (this.nextActionIn <= 0) {
      this.performStep();
      const speedFactor = this.fever ? 0.82 : 1;
      this.nextActionIn = Math.round(this.rollInterval() * speedFactor);
    }
  }

  private performStep(): void {
    // 1. 技能集滿時優先施放主角專屬技能
    if (this.skillCharge >= this.hero.skill.chargeNeeded) {
      this.useHeroSkill();
      return;
    }

    // 2. 場上有炸彈時引爆炸彈
    if (this.pendingBombs.length > 0 && this.rng.next() <= this.profile.bombDetonateChance) {
      const lv = this.pendingBombs.shift()!;
      const hitCount = this.rng.int(8, 13 + lv * 2);
      this.registerCombo();
      this.score += bombScore(hitCount, lv, this.combo, this.fever, this.balance, this.activeBonus);
      this.onCleared(hitCount, true);
      this.maybeAttack(this.rng.pick(RANDOM_ATTACKS), 1);
      return;
    }

    // 3. 一般畫線消除
    const n = this.rng.pick(this.profile.chainPool);
    this.registerCombo();
    this.score += chainScore(n, this.combo, this.fever, this.balance, this.activeBonus);
    this.maxChain = Math.max(this.maxChain, n);
    this.onCleared(n, true);

    const bombLv = bombLevelFor(n, this.balance);
    if (bombLv > 0) {
      this.pendingBombs.push(bombLv);
      this.maybeAttack(this.rng.pick(RANDOM_ATTACKS), bombLv);
    }
  }

  private useHeroSkill(): void {
    this.skillCharge = 0;
    this.skills++;
    const sk = this.hero.skill;

    switch (sk.type) {
      case 'randomClear': {
        const count = this.rng.int(sk.params.min ?? 12, sk.params.max ?? 18);
        this.applySkillClear(count);
        break;
      }
      case 'columnClear':
      case 'rowClear':
      case 'beanstalk': {
        this.applySkillClear(this.rng.int(11, 16));
        break;
      }
      case 'bubblePop': {
        this.applySkillClear(this.rng.int(10, 15));
        this.pendingBombs.push(1);
        break;
      }
      case 'transform':
      case 'wildDwarfs': {
        // 灰姑娘變身或白雪公主小矮人後，拉出一條大連鎖
        const bigChain = this.rng.int(9, 13);
        this.registerCombo();
        this.score += chainScore(bigChain, this.combo, this.fever, this.balance, this.activeBonus);
        this.maxChain = Math.max(this.maxChain, bigChain);
        this.onCleared(bigChain, false);
        const lv = bombLevelFor(bigChain, this.balance);
        if (lv > 0) {
          this.pendingBombs.push(lv);
          this.maybeAttack(this.rng.pick(RANDOM_ATTACKS), lv);
        }
        break;
      }
      case 'timeFreeze': {
        this.buffMult = sk.params.onlineMult ?? 1.8;
        this.buffLeftMs = (sk.params.seconds ?? 4) * 1000;
        this.applySkillClear(sk.params.onlineClear ?? 6);
        break;
      }
      case 'threeWishes': {
        const w = this.rng.int(1, 3);
        if (w === 1) this.applySkillClear(sk.params.clearCount ?? 18);
        else if (w === 2) this.pendingBombs.push(2, 2, 2);
        else {
          this.buffMult = sk.params.mult ?? 2.2;
          this.buffLeftMs = (sk.params.seconds ?? 6) * 1000;
          this.pendingBombs.push(2);
        }
        break;
      }
      case 'scoreBuff': {
        this.buffMult = sk.params.mult ?? 1.6;
        this.buffLeftMs = (sk.params.seconds ?? 8) * 1000;
        if (sk.params.selfClear) this.applySkillClear(sk.params.selfClear);
        break;
      }
      case 'freezeOpponent': {
        this.onSendAttack(`ai_atk_${this.attackSeq++}`, 'freeze', sk.params.count ?? 8);
        if (sk.params.selfClear) this.applySkillClear(sk.params.selfClear);
        break;
      }
      case 'shield': {
        this.shield += sk.params.charges ?? 2;
        if (sk.params.selfClear) this.applySkillClear(sk.params.selfClear);
        break;
      }
      default: {
        this.applySkillClear(12);
      }
    }
  }

  private applySkillClear(count: number): void {
    this.registerCombo();
    this.score += skillScore(count, this.combo, this.fever, this.balance, this.activeBonus);
    this.onCleared(count, false);
  }

  private registerCombo(): void {
    const alive = this.elapsedMs - this.lastClearAt <= this.balance.comboWindowMs;
    this.combo = alive ? this.combo + 1 : 1;
    this.lastClearAt = this.elapsedMs;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
  }

  private onCleared(count: number, chargeSkill: boolean): void {
    this.cleared += count;
    if (chargeSkill) {
      // 約 1/5 機率是主角球（若剛變身或連鎖較多也會穩定累積）
      let mainCleared = 0;
      for (let i = 0; i < count; i++) {
        if (this.rng.next() < 0.24) mainCleared++;
      }
      this.skillCharge += mainCleared;
    }

    if (!this.fever) {
      this.feverGauge += count;
      if (this.feverGauge >= this.balance.feverGauge) {
        this.fever = true;
        this.feverGauge = 0;
        this.feverLeftMs = this.balance.feverSeconds * 1000;
        this.maybeAttack(this.rng.pick(RANDOM_ATTACKS), 2);
      }
    }
  }

  private maybeAttack(type: AttackType, amount: number): void {
    if (this.rng.next() <= this.profile.attackChanceScale) {
      this.onSendAttack(`ai_atk_${this.attackSeq++}`, type, amount);
    }
  }

  toSnapshot(): PlayerSnapshot {
    return {
      sessionId: this.sessionId,
      nickname: this.nickname,
      heroId: this.hero.id,
      ready: true,
      score: this.score,
      combo: this.combo,
      maxChain: this.maxChain,
      maxCombo: this.maxCombo,
      cleared: this.cleared,
      skills: this.skills,
      fillPercent: 85,
      connected: true,
    };
  }
}
