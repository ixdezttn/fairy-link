import type { Balance, CharacterDef } from '@shared/types';
import type { AttackDef, AttackType } from '@shared/protocol';

export interface ThemeDef {
  name: string;
  colors: Record<string, string>;
  images: Record<string, string | null>;
  characters: Record<string, string>;
  audio: Record<string, string | null>;
}

export interface GameConfig {
  theme: string;
  defaultLocale: 'zh-TW' | 'en';
  serverUrl?: string;
}

/** 啟動時從 public/ 讀進來的所有設定，整個遊戲共用 */
export const Data = {
  game: {} as GameConfig,
  balance: {} as Balance,
  characters: [] as CharacterDef[],
  attacks: [] as AttackDef[],
  theme: {} as ThemeDef,
  themeBase: '',
};

export function getAttackDef(id: AttackType): AttackDef | undefined {
  return Data.attacks.find((a) => a.id === id);
}

export function getChar(id: string): CharacterDef {
  if (id === 'pumpkin') {
    return {
      id: 'pumpkin',
      name: { 'zh-TW': '魔法南瓜', en: 'Pumpkin' },
      story: { 'zh-TW': '', en: '' },
      color: '#FF8A2B',
      glyph: '🎃',
      skill: Data.characters[0].skill,
    };
  }
  if (id === 'frog') {
    return {
      id: 'frog',
      name: { 'zh-TW': '青蛙王子', en: 'Frog Prince' },
      story: { 'zh-TW': '', en: '' },
      color: '#2ECC71',
      glyph: '🐸',
      skill: Data.characters[0].skill,
    };
  }
  const c = Data.characters.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown character: ${id}`);
  return c;
}

export const charKey = (id: string) => `char_${id}`;

/** '#FF00AA' → 0xFF00AA */
export function hex(color: string | undefined, fallback = 0xffffff): number {
  if (!color) return fallback;
  return parseInt(color.replace('#', ''), 16);
}

export function color(name: string): string {
  return Data.theme.colors?.[name] ?? '#ffffff';
}

export const FONT = '"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", "Heiti TC", sans-serif';

export const Store = {
  get best(): number {
    return Number(localStorage.getItem('fairylink.best') || 0);
  },
  set best(v: number) {
    localStorage.setItem('fairylink.best', String(v));
  },
  get lastHero(): string | null {
    return localStorage.getItem('fairylink.hero');
  },
  set lastHero(v: string | null) {
    if (v) localStorage.setItem('fairylink.hero', v);
  },
  get nickname(): string {
    return localStorage.getItem('fairylink.nickname') || '';
  },
  set nickname(v: string) {
    localStorage.setItem('fairylink.nickname', v.trim().slice(0, 16));
  },
  get aiDifficulty(): 'easy' | 'normal' | 'hard' {
    const v = localStorage.getItem('fairylink.aiDiff');
    return v === 'easy' || v === 'hard' ? v : 'normal';
  },
  set aiDifficulty(v: 'easy' | 'normal' | 'hard') {
    localStorage.setItem('fairylink.aiDiff', v);
  },
  get sessionId(): string {
    let id = sessionStorage.getItem('fairylink.sessionId');
    if (!id) {
      id = `p_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
      sessionStorage.setItem('fairylink.sessionId', id);
    }
    return id;
  },
};
