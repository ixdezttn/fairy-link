import type { ClientMessage, RoomStateSnapshot, ServerMessage } from '@shared/protocol';
import { Data, Store } from '../core/data';

type Listener = (msg: ServerMessage) => void;

class MultiplayerClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  public state: RoomStateSnapshot | null = null;
  public lastErrorCode: string | null = null;
  private manualClose = false;
  private reconnectTimer?: number;
  private lastJoinParams: { nickname: string; heroId: string; code: string } | null = null;

  get myId(): string {
    return Store.sessionId;
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private resolveWsBase(): string {
    const envUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
    if (envUrl) return envUrl.replace(/\/$/, '');
    const cfgUrl = Data.game.serverUrl?.trim();
    if (cfgUrl) return cfgUrl.replace(/\/$/, '');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  connect(opts: { action: 'create' | 'join'; code?: string; nickname: string; heroId: string }): Promise<RoomStateSnapshot> {
    this.disconnect();
    this.manualClose = false;
    this.lastErrorCode = null;

    const params = new URLSearchParams({
      action: opts.action,
      sessionId: this.myId,
      nickname: opts.nickname,
      heroId: opts.heroId,
    });
    if (opts.code) params.set('code', opts.code);

    const url = `${this.resolveWsBase()}?${params.toString()}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onmessage = (ev) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(ev.data)) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'room_state') {
          this.state = msg.state;
          this.lastJoinParams = {
            nickname: opts.nickname,
            heroId: opts.heroId,
            code: msg.state.roomCode,
          };
          if (!settled) {
            settled = true;
            resolve(msg.state);
          }
        } else if (msg.type === 'error_msg') {
          this.lastErrorCode = msg.code;
          if (!settled) {
            settled = true;
            reject(new Error(msg.code));
          }
        }

        for (const fn of [...this.listeners]) fn(msg);
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error('CONNECT_FAILED'));
        }
      };

      ws.onclose = () => {
        if (!settled) {
          settled = true;
          reject(new Error(this.lastErrorCode || 'CONNECT_FAILED'));
          return;
        }
        if (!this.manualClose && this.lastJoinParams) {
          this.scheduleReconnect();
        }
      };
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.lastJoinParams) return;
    const p = this.lastJoinParams;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = undefined;
      if (this.manualClose || !this.lastJoinParams) return;
      this.connect({ action: 'join', code: p.code, nickname: p.nickname, heroId: p.heroId }).catch(() => {
        // 若重連失敗則停止重試
      });
    }, 1500);
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  disconnect(): void {
    this.manualClose = true;
    this.lastJoinParams = null;
    this.state = null;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

export const Net = new MultiplayerClient();
