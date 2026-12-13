/** 共用型別：前端與（之後的）伺服器共用 */

export type Locale = 'zh-TW' | 'en';

/** 多語系文字，例如 { "zh-TW": "小紅帽", "en": "Little Red Riding Hood" } */
export type LocalizedText = Partial<Record<Locale, string>> & { 'zh-TW': string };

export interface SkillDef {
  /** 對應程式裡的技能模組 ID（client/src/game/skills.ts） */
  type: string;
  name: LocalizedText;
  desc: LocalizedText;
  /** 集滿技能條需要消除幾個「自己主角」 */
  chargeNeeded: number;
  params: Record<string, number>;
}

export interface CharacterDef {
  id: string;
  name: LocalizedText;
  story: LocalizedText;
  /** 佔位圖用的主色 */
  color: string;
  /** 視覺色系群組：同群組角色不會同時出現在同一局瓶子裡 */
  colorGroup?: string;
  /** 佔位圖上的符號 */
  glyph: string;
  skill: SkillDef;
}

export interface Balance {
  matchSeconds: number;
  tsumCount: number;
  tsumRadius: number;
  tsumRadiusVariance: number;
  typesOnBoard: number;
  chainMin: number;
  linkRangeFactor: number;
  bombLevels: number[];
  bombRadius: number[];
  feverGauge: number;
  feverSeconds: number;
  feverMultiplier: number;
  comboWindowMs: number;
  comboStep: number;
  comboMaxBonus: number;
  scoring: {
    perTsum: number;
    longChainBonus: number;
    bombPerTsum: number;
    skillPerTsum: number;
  };
}
