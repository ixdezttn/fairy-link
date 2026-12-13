/** 房間碼規則（4 碼英文與數字，排除容易看錯的 0、O、1、I） */
export const ROOM_CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;

export function generateRoomCode(rand: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_CHARS[Math.floor(rand() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^23456789ABCDEFGHJKLMNPQRSTUVWXYZ]/g, '').slice(0, ROOM_CODE_LENGTH);
}

/** 干擾攻擊種類（10 種童話主題） */
export type AttackType =
  | 'fog'
  | 'freeze'
  | 'thorns'
  | 'blow'
  | 'pumpkin'
  | 'mirror'
  | 'shrink'
  | 'poison_apple'
  | 'darkness'
  | 'frog_curse';

export const RANDOM_ATTACKS: readonly AttackType[] = [
  'fog',
  'freeze',
  'thorns',
  'blow',
  'pumpkin',
  'mirror',
  'shrink',
  'poison_apple',
  'darkness',
  'frog_curse',
];

export interface AttackDef {
  id: AttackType;
  name: { 'zh-TW': string; en: string };
  desc?: { 'zh-TW': string; en: string };
  icon: string;
  durationMs: number;
  count: number;
}

export interface PlayerSnapshot {
  sessionId: string;
  nickname: string;
  heroId: string;
  ready: boolean;
  score: number;
  combo: number;
  maxChain: number;
  maxCombo: number;
  cleared: number;
  skills: number;
  fillPercent: number;
  connected: boolean;
}

export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'finished';

export interface RoomStateSnapshot {
  roomCode: string;
  phase: RoomPhase;
  seed: number;
  timeLeftMs: number;
  winnerId: string | null; // null = 平手或尚未結束, 'draw' = 平手
  players: PlayerSnapshot[];
}

/** 客戶端 -> 伺服器訊息 */
export type ClientMessage =
  | { type: 'select_hero'; heroId: string }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'clear_event'; kind: 'chain' | 'bomb' | 'skill'; count: number; level?: number; fever: boolean }
  | { type: 'fever_start' }
  | { type: 'skill_attack'; attackType: AttackType; amount: number }
  | { type: 'skill_buff'; multiplier: number; durationMs: number }
  | { type: 'board_fill'; fillPercent: number }
  | { type: 'rematch' };

/** 伺服器 -> 客戶端訊息 */
export type ServerMessage =
  | { type: 'room_state'; state: RoomStateSnapshot }
  | { type: 'match_start'; seed: number; durationMs: number; players: PlayerSnapshot[] }
  | { type: 'incoming_attack'; id: string; fromId: string; attackType: AttackType; amount: number; warnMs: number }
  | { type: 'match_end'; winnerId: string | 'draw'; players: PlayerSnapshot[] }
  | { type: 'error_msg'; code: string; message: string };
