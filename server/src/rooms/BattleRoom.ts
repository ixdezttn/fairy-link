import type { WebSocket } from 'ws';
import type { Balance, CharacterDef } from '@shared/types';
import { bombLevelFor, bombScore, chainScore, skillScore } from '@shared/scoring';
import { Rng } from '@shared/rng';
import {
  RANDOM_ATTACKS,
  type AttackType,
  type ClientMessage,
  type PlayerSnapshot,
  type RoomPhase,
  type RoomStateSnapshot,
  type ServerMessage,
} from '@shared/protocol';

interface PlayerConn extends PlayerSnapshot {
  ws: WebSocket | null;
  lastClearAt: number;
  clearTimestamps: number[];
  buffMult: number;
  buffUntil: number;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

const COUNTDOWN_MS = 2500;
const ATTACK_WARN_MS = 2000;
const RECONNECT_GRACE_MS = 15000;
const ROOM_IDLE_TTL_MS = 10 * 60 * 1000;

export class BattleRoom {
  public phase: RoomPhase = 'lobby';
  public seed = Date.now();
  public timeLeftMs = 0;
  public winnerId: string | null = null;
  public lastActivityAt = Date.now();

  private players = new Map<string, PlayerConn>();
  private rng = new Rng();
  private tickTimer?: ReturnType<typeof setInterval>;
  private countdownTimer?: ReturnType<typeof setTimeout>;
  private attackSeq = 1;

  constructor(
    public readonly roomCode: string,
    private readonly balance: Balance,
    private readonly characters: CharacterDef[],
    private readonly onEmpty: (code: string) => void,
  ) {
    this.timeLeftMs = balance.matchSeconds * 1000;
  }

  get playerCount(): number {
    return this.players.size;
  }

  hasSession(sessionId: string): boolean {
    return this.players.has(sessionId);
  }

  canJoin(sessionId?: string): { ok: true } | { ok: false; code: string; message: string } {
    if (sessionId && this.players.has(sessionId)) return { ok: true };
    if (this.players.size >= 2) return { ok: false, code: 'ROOM_FULL', message: 'Room is full' };
    if (this.phase === 'playing' || this.phase === 'countdown') {
      return { ok: false, code: 'IN_PROGRESS', message: 'Match already in progress' };
    }
    return { ok: true };
  }

  addOrReconnectPlayer(sessionId: string, nickname: string, heroId: string, ws: WebSocket): void {
    this.lastActivityAt = Date.now();
    const validHero = this.characters.some((c) => c.id === heroId) ? heroId : this.characters[0].id;
    const cleanName = (nickname || 'Guest').trim().slice(0, 16) || 'Guest';

    const existing = this.players.get(sessionId);
    if (existing) {
      if (existing.disconnectTimer) {
        clearTimeout(existing.disconnectTimer);
        existing.disconnectTimer = undefined;
      }
      existing.ws = ws;
      existing.connected = true;
      this.broadcastState();
      return;
    }

    const player: PlayerConn = {
      sessionId,
      nickname: cleanName,
      heroId: validHero,
      ready: false,
      score: 0,
      combo: 0,
      maxChain: 0,
      maxCombo: 0,
      cleared: 0,
      skills: 0,
      fillPercent: 0,
      connected: true,
      ws,
      lastClearAt: -99999,
      clearTimestamps: [],
      buffMult: 1,
      buffUntil: 0,
    };
    this.players.set(sessionId, player);
    this.broadcastState();
  }

  handleDisconnect(sessionId: string, ws: WebSocket): void {
    const p = this.players.get(sessionId);
    if (!p || p.ws !== ws) return;
    p.ws = null;
    p.connected = false;
    p.ready = false;
    this.broadcastState();

    p.disconnectTimer = setTimeout(() => {
      this.removePlayer(sessionId);
    }, RECONNECT_GRACE_MS);
  }

  private removePlayer(sessionId: string): void {
    const p = this.players.get(sessionId);
    if (!p) return;
    if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
    this.players.delete(sessionId);

    // 若比賽進行中有人逾時未重連，判定留在場上的對手獲勝
    if (this.phase === 'playing' || this.phase === 'countdown') {
      const survivor = [...this.players.values()][0];
      this.finishMatch(survivor ? survivor.sessionId : 'draw');
    } else {
      this.broadcastState();
    }

    if (this.players.size === 0) {
      this.dispose();
      this.onEmpty(this.roomCode);
    }
  }

  handleMessage(sessionId: string, msg: ClientMessage): void {
    this.lastActivityAt = Date.now();
    const p = this.players.get(sessionId);
    if (!p) return;

    switch (msg.type) {
      case 'select_hero': {
        if (this.phase !== 'lobby') return;
        if (this.characters.some((c) => c.id === msg.heroId)) {
          p.heroId = msg.heroId;
          p.ready = false;
          this.broadcastState();
        }
        break;
      }

      case 'set_ready': {
        if (this.phase !== 'lobby') return;
        p.ready = Boolean(msg.ready);
        this.broadcastState();
        if (this.players.size === 2 && [...this.players.values()].every((x) => x.ready && x.connected)) {
          this.startMatch();
        }
        break;
      }

      case 'clear_event': {
        if (this.phase !== 'playing') return;
        this.onClearEvent(p, msg);
        break;
      }

      case 'fever_start': {
        if (this.phase !== 'playing') return;
        this.sendAttackFrom(p.sessionId, this.rng.pick(RANDOM_ATTACKS), 2);
        break;
      }

      case 'skill_attack': {
        if (this.phase !== 'playing') return;
        const amt = Math.max(1, Math.min(12, Math.round(msg.amount || 6)));
        const validType: AttackType = RANDOM_ATTACKS.includes(msg.attackType) ? msg.attackType : 'freeze';
        this.sendAttackFrom(p.sessionId, validType, amt);
        break;
      }

      case 'skill_buff': {
        if (this.phase !== 'playing') return;
        const mult = Math.max(1, Math.min(2.5, Number(msg.multiplier) || 1));
        const dur = Math.max(500, Math.min(10000, Math.round(msg.durationMs || 0)));
        p.buffMult = mult;
        p.buffUntil = Date.now() + dur;
        p.skills += 1;
        break;
      }

      case 'board_fill': {
        p.fillPercent = Math.max(0, Math.min(100, Math.round(msg.fillPercent || 0)));
        break;
      }

      case 'rematch': {
        if (this.phase === 'finished') {
          this.resetToLobby();
        }
        p.ready = false;
        this.broadcastState();
        break;
      }
    }
  }

  private startMatch(): void {
    this.clearTimers();
    this.phase = 'countdown';
    this.seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    this.rng = new Rng(this.seed ^ 0x9e3779b9);
    this.timeLeftMs = this.balance.matchSeconds * 1000;
    this.winnerId = null;

    for (const p of this.players.values()) {
      p.score = 0;
      p.combo = 0;
      p.maxChain = 0;
      p.maxCombo = 0;
      p.cleared = 0;
      p.skills = 0;
      p.fillPercent = 0;
      p.lastClearAt = -99999;
      p.clearTimestamps = [];
      p.buffMult = 1;
      p.buffUntil = 0;
    }

    this.broadcast({
      type: 'match_start',
      seed: this.seed,
      durationMs: this.timeLeftMs,
      players: this.snapshotPlayers(),
    });
    this.broadcastState();

    this.countdownTimer = setTimeout(() => {
      this.phase = 'playing';
      let lastTick = Date.now();
      this.tickTimer = setInterval(() => {
        const now = Date.now();
        const dt = now - lastTick;
        lastTick = now;
        this.timeLeftMs = Math.max(0, this.timeLeftMs - dt);
        this.broadcastState();
        if (this.timeLeftMs <= 0) {
          this.evaluateWinner();
        }
      }, 250);
    }, COUNTDOWN_MS);
  }

  private onClearEvent(
    p: PlayerConn,
    msg: Extract<ClientMessage, { type: 'clear_event' }>,
  ): void {
    const now = Date.now();
    const count = Math.round(msg.count);
    // 防作弊：單次數量與每秒消除頻率檢查
    if (!Number.isFinite(count) || count < 1 || count > this.balance.tsumCount) return;
    if (msg.kind === 'chain' && count < this.balance.chainMin) return;

    p.clearTimestamps = p.clearTimestamps.filter((ts) => now - ts < 1000);
    if (p.clearTimestamps.length >= 12) return; // 每秒最多 12 次消除事件
    p.clearTimestamps.push(now);

    const comboAlive = now - p.lastClearAt <= this.balance.comboWindowMs;
    p.combo = comboAlive ? p.combo + 1 : 1;
    p.lastClearAt = now;
    p.maxCombo = Math.max(p.maxCombo, p.combo);
    p.cleared += count;

    const fever = Boolean(msg.fever);
    const bonus = now < p.buffUntil ? p.buffMult : 1;
    let gained = 0;
    if (msg.kind === 'chain') {
      gained = chainScore(count, p.combo, fever, this.balance, bonus);
      p.maxChain = Math.max(p.maxChain, count);
      const lv = bombLevelFor(count, this.balance);
      if (lv > 0) {
        this.sendAttackFrom(p.sessionId, this.rng.pick(RANDOM_ATTACKS), lv);
      }
    } else if (msg.kind === 'bomb') {
      const lv = Math.max(1, Math.min(3, Math.round(msg.level ?? 1)));
      gained = bombScore(count, lv, p.combo, fever, this.balance, bonus);
      this.sendAttackFrom(p.sessionId, this.rng.pick(RANDOM_ATTACKS), 1);
    } else if (msg.kind === 'skill') {
      gained = skillScore(count, p.combo, fever, this.balance, bonus);
      p.skills += 1;
    }

    p.score += gained;
    this.broadcastState();
  }

  private sendAttackFrom(fromId: string, attackType: AttackType, amount: number): void {
    const rival = [...this.players.values()].find((x) => x.sessionId !== fromId);
    if (!rival || !rival.ws) return;
    const payload: ServerMessage = {
      type: 'incoming_attack',
      id: `atk_${this.attackSeq++}`,
      fromId,
      attackType,
      amount,
      warnMs: ATTACK_WARN_MS,
    };
    this.send(rival.ws, payload);
  }

  private evaluateWinner(): void {
    const list = [...this.players.values()];
    let winner: string | 'draw' = 'draw';
    if (list.length === 1) {
      winner = list[0].sessionId;
    } else if (list.length >= 2) {
      if (list[0].score > list[1].score) winner = list[0].sessionId;
      else if (list[1].score > list[0].score) winner = list[1].sessionId;
    }
    this.finishMatch(winner);
  }

  private finishMatch(winner: string | 'draw'): void {
    this.clearTimers();
    this.phase = 'finished';
    this.winnerId = winner;
    for (const p of this.players.values()) p.ready = false;
    this.broadcast({
      type: 'match_end',
      winnerId: winner,
      players: this.snapshotPlayers(),
    });
    this.broadcastState();
  }

  private resetToLobby(): void {
    this.clearTimers();
    this.phase = 'lobby';
    this.winnerId = null;
    this.timeLeftMs = this.balance.matchSeconds * 1000;
    for (const p of this.players.values()) {
      p.ready = false;
      p.score = 0;
      p.combo = 0;
    }
  }

  isExpired(now = Date.now()): boolean {
    return this.players.size === 0 || (this.phase === 'lobby' && now - this.lastActivityAt > ROOM_IDLE_TTL_MS);
  }

  private snapshotPlayers(): PlayerSnapshot[] {
    return [...this.players.values()].map((p) => ({
      sessionId: p.sessionId,
      nickname: p.nickname,
      heroId: p.heroId,
      ready: p.ready,
      score: p.score,
      combo: p.combo,
      maxChain: p.maxChain,
      maxCombo: p.maxCombo,
      cleared: p.cleared,
      skills: p.skills,
      fillPercent: p.fillPercent,
      connected: p.connected,
    }));
  }

  getSnapshot(): RoomStateSnapshot {
    return {
      roomCode: this.roomCode,
      phase: this.phase,
      seed: this.seed,
      timeLeftMs: Math.round(this.timeLeftMs),
      winnerId: this.winnerId,
      players: this.snapshotPlayers(),
    };
  }

  broadcastState(): void {
    this.broadcast({ type: 'room_state', state: this.getSnapshot() });
  }

  private broadcast(msg: ServerMessage): void {
    for (const p of this.players.values()) {
      if (p.ws) this.send(p.ws, msg);
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private clearTimers(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = undefined;
    }
    if (this.countdownTimer) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = undefined;
    }
  }

  dispose(): void {
    this.clearTimers();
    for (const p of this.players.values()) {
      if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
    }
  }
}
