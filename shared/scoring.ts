import type { Balance } from './types';

/** 計分公式（前後端共用，對戰時由伺服器用同一套公式驗證分數） */

export function comboMultiplier(combo: number, b: Balance): number {
  return 1 + Math.min(Math.max(0, combo - 1) * b.comboStep, b.comboMaxBonus);
}

function finalize(base: number, combo: number, fever: boolean, b: Balance, bonus: number): number {
  return Math.round(base * comboMultiplier(combo, b) * (fever ? b.feverMultiplier : 1) * bonus);
}

/** 連線消除 n 個 */
export function chainScore(n: number, combo: number, fever: boolean, b: Balance, bonus = 1): number {
  const s = b.scoring;
  const base = s.perTsum * n + s.longChainBonus * Math.max(0, n - 3) ** 2;
  return finalize(base, combo, fever, b, bonus);
}

/** 炸彈炸掉 count 個 */
export function bombScore(count: number, level: number, combo: number, fever: boolean, b: Balance, bonus = 1): number {
  const base = b.scoring.bombPerTsum * count * (1 + 0.25 * (level - 1));
  return finalize(base, combo, fever, b, bonus);
}

/** 技能消除 count 個 */
export function skillScore(count: number, combo: number, fever: boolean, b: Balance, bonus = 1): number {
  return finalize(b.scoring.skillPerTsum * count, combo, fever, b, bonus);
}

/** 連鎖長度對應的炸彈等級（0 表示不產生炸彈） */
export function bombLevelFor(n: number, b: Balance): number {
  let lv = 0;
  b.bombLevels.forEach((th, i) => {
    if (n >= th) lv = i + 1;
  });
  return lv;
}
