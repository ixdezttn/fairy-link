import Phaser from 'phaser';
import { normalizeRoomCode, type PlayerSnapshot, type RoomStateSnapshot, type ServerMessage } from '@shared/protocol';
import { Data, charKey, color, getChar, hex, Store, FONT } from '../core/data';
import { loc, t } from '../core/i18n';
import { Net } from '../net/NetClient';
import { playChainStepSfx } from '../core/audio';
import { createButton, makeText, toast } from '../ui/widgets';
import { drawBackground } from './MenuScene';

export interface LobbyInitData {
  mode: 'create' | 'join' | 'room';
  prefillCode?: string;
}

export class LobbyScene extends Phaser.Scene {
  private initMode: 'create' | 'join' | 'room' = 'create';
  private prefillCode = '';
  private domRoot?: HTMLDivElement;
  private unsub?: () => void;
  private uiGroup?: Phaser.GameObjects.Container;
  private busy = false;

  constructor() {
    super('Lobby');
  }

  init(data?: LobbyInitData): void {
    this.initMode = data?.mode ?? 'create';
    this.prefillCode = normalizeRoomCode(data?.prefillCode ?? '');
    this.busy = false;
  }

  create(): void {
    drawBackground(this);
    this.cleanupDom();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cleanupDom();
      this.unsub?.();
      this.unsub = undefined;
    });

    this.unsub = Net.subscribe((msg) => this.onServerMessage(msg));

    if (this.initMode === 'room' && Net.state) {
      this.renderWaitingRoom(Net.state);
    } else {
      this.renderEntryForm();
    }
  }

  // ─────────────── 1. 暱稱 / 房間碼表單（HTML Overlay 支援手機原生輸入法） ───────────────

  private renderEntryForm(): void {
    this.uiGroup?.destroy();
    this.uiGroup = this.add.container(0, 0);

    const isJoin = this.initMode === 'join';
    const title = makeText(this, 360, 110, t(isJoin ? 'lobby.joinTitle' : 'lobby.createTitle'), 52, color('primary'), {
      stroke: '#ffffff',
      strokeThickness: 10,
    });
    const backBtn = createButton(
      this,
      105,
      110,
      155,
      64,
      t('common.back'),
      () => {
        Net.disconnect();
        this.clearUrlRoomParam();
        this.scene.start('Menu');
      },
      { fontSize: 26, color: '#ffffff', textColor: color('text') },
    );

    const card = this.add.graphics();
    card.fillStyle(0x000000, 0.08);
    card.fillRoundedRect(70, 236, 580, isJoin ? 620 : 470, 36);
    card.fillStyle(0xffffff, 0.98);
    card.fillRoundedRect(70, 230, 580, isJoin ? 620 : 470, 36);

    this.uiGroup.add([title, backBtn, card]);

    // 建立置中對齊 Canvas 的 HTML 輸入層
    const root = document.createElement('div');
    root.style.cssText = `
      position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
      pointer-events: none; z-index: 20; font-family: ${FONT};
    `;

    const defaultNick = Store.nickname || `Player${Math.floor(100 + Math.random() * 900)}`;
    const box = document.createElement('div');
    box.style.cssText = `
      pointer-events: auto; width: min(76vw, 340px); display: flex; flex-direction: column;
      gap: 14px; margin-top: ${isJoin ? '-4vh' : '-10vh'};
    `;

    const makeField = (labelTxt: string, placeholder: string, val: string, maxLen: number, upper = false) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
      const lbl = document.createElement('label');
      lbl.textContent = labelTxt;
      lbl.style.cssText = 'font-weight:700;font-size:15px;color:#5a466e;';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = val;
      inp.maxLength = maxLen;
      inp.placeholder = placeholder;
      inp.autocomplete = 'off';
      inp.style.cssText = `
        padding: 12px 16px; border-radius: 16px; border: 2px solid #eadff0;
        font-size: ${upper ? '22px' : '17px'}; font-weight: 700; color: #4A3A5A;
        text-align: center; outline: none; background: #fff9fc;
        letter-spacing: ${upper ? '6px' : '0'}; text-transform: ${upper ? 'uppercase' : 'none'};
      `;
      inp.addEventListener('focus', () => (inp.style.borderColor = '#FF6F9F'));
      inp.addEventListener('blur', () => (inp.style.borderColor = '#eadff0'));
      wrap.append(lbl, inp);
      return { wrap, inp };
    };

    const nickField = makeField(t('lobby.nickname'), t('lobby.nicknamePlaceholder'), defaultNick, 14);
    box.appendChild(nickField.wrap);

    let codeInput: HTMLInputElement | undefined;
    if (isJoin) {
      const cf = makeField(t('lobby.roomCodeInput'), t('lobby.codePlaceholder'), this.prefillCode, 4, true);
      codeInput = cf.inp;
      box.appendChild(cf.wrap);
    }

    const submitBtn = document.createElement('button');
    submitBtn.textContent = t(isJoin ? 'lobby.joinBtn' : 'lobby.createBtn');
    submitBtn.style.cssText = `
      margin-top: 8px; padding: 14px 20px; border-radius: 999px; border: none;
      background: ${isJoin ? color('accent') : color('primary')}; color: #fff;
      font-size: 19px; font-weight: 800; cursor: pointer;
      box-shadow: 0 5px 0 rgba(0,0,0,0.16);
    `;

    const submit = async () => {
      if (this.busy) return;
      const nickname = nickField.inp.value.trim() || defaultNick;
      Store.nickname = nickname;
      const heroId = Store.lastHero && Data.characters.some((c) => c.id === Store.lastHero) ? Store.lastHero : Data.characters[0].id;

      if (isJoin) {
        const code = normalizeRoomCode(codeInput?.value || '');
        if (code.length !== 4) {
          toast(this, t('lobby.errCode'));
          return;
        }
        await this.connectToRoom('join', nickname, heroId, code);
      } else {
        await this.connectToRoom('create', nickname, heroId);
      }
    };

    submitBtn.addEventListener('click', submit);
    nickField.inp.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    codeInput?.addEventListener('keydown', (e) => e.key === 'Enter' && submit());

    box.appendChild(submitBtn);
    root.appendChild(box);
    document.body.appendChild(root);
    this.domRoot = root;
  }

  private async connectToRoom(action: 'create' | 'join', nickname: string, heroId: string, code?: string): Promise<void> {
    this.busy = true;
    toast(this, t('lobby.connecting'));
    try {
      const state = await Net.connect({ action, code, nickname, heroId });
      this.busy = false;
      this.cleanupDom();
      this.setUrlRoomParam(state.roomCode);
      this.renderWaitingRoom(state);
    } catch (err) {
      this.busy = false;
      const errCode = err instanceof Error ? err.message : 'CONNECT_FAILED';
      const msgKey =
        errCode === 'ROOM_NOT_FOUND'
          ? 'lobby.errNotFound'
          : errCode === 'ROOM_FULL'
            ? 'lobby.errFull'
            : errCode === 'IN_PROGRESS'
              ? 'lobby.errInProgress'
              : 'lobby.errConnect';
      toast(this, t(msgKey));
    }
  }

  // ─────────────── 2. 房間等候室（雙人卡片、分享連結、選角、準備） ───────────────

  private renderWaitingRoom(state: RoomStateSnapshot): void {
    this.cleanupDom();
    this.uiGroup?.destroy();
    const g = this.add.container(0, 0);
    this.uiGroup = g;

    const backBtn = createButton(
      this,
      105,
      70,
      155,
      58,
      t('common.back'),
      () => {
        Net.disconnect();
        this.clearUrlRoomParam();
        this.scene.start('Menu');
      },
      { fontSize: 24, color: '#ffffff', textColor: color('text') },
    );

    const header = makeText(this, 415, 70, t('lobby.roomTitle', { code: state.roomCode }), 42, color('primary'), {
      stroke: '#ffffff',
      strokeThickness: 10,
    });

    const copyBtn = createButton(
      this,
      360,
      142,
      330,
      56,
      t('lobby.copyLink'),
      () => this.copyInviteLink(state.roomCode),
      { fontSize: 24, color: color('accent') },
    );

    g.add([backBtn, header, copyBtn]);

    // 玩家 1 與玩家 2 座位卡
    const me = state.players.find((p) => p.sessionId === Net.myId) ?? state.players[0];
    const rival = state.players.find((p) => p.sessionId !== Net.myId);

    g.add(this.buildSeatCard(195, 300, me, true));
    g.add(this.buildSeatCard(525, 300, rival, false));

    // 下方主角快速選擇區（12 位角色 4×3 網格 + 選中主角技能說明）
    const myHeroId = me?.heroId ?? Data.characters[0].id;
    const myHero = getChar(myHeroId);
    const pickTitle = makeText(this, 360, 448, t('lobby.pickHero'), 22, '#6d5b7f');
    const skillInfo = makeText(
      this,
      360,
      484,
      `${loc(myHero.name)} · ${loc(myHero.skill.name)}：${loc(myHero.skill.desc)}`,
      19,
      myHero.color,
      { wordWrap: { width: 660, useAdvancedWrap: true }, align: 'center' },
    );
    g.add([pickTitle, skillInfo]);

    Data.characters.forEach((c, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const x = 102 + col * 172;
      const y = 608 + row * 178;
      const selected = c.id === myHeroId;
      const cw = 156;
      const ch = 164;

      const cardGfx = this.add.graphics();
      cardGfx.fillStyle(0x000000, 0.08);
      cardGfx.fillRoundedRect(x - cw / 2, y - ch / 2 + 4, cw, ch, 22);
      cardGfx.fillStyle(0xffffff, 1);
      cardGfx.fillRoundedRect(x - cw / 2, y - ch / 2, cw, ch, 22);
      cardGfx.lineStyle(selected ? 7 : 3, selected ? hex(c.color) : 0xeadff0, 1);
      cardGfx.strokeRoundedRect(x - cw / 2, y - ch / 2, cw, ch, 22);

      const icon = this.add.image(x, y - 24, charKey(c.id)).setDisplaySize(80, 80);
      const nm = makeText(this, x, y + 36, loc(c.name), 21);
      const sk = makeText(this, x, y + 62, loc(c.skill.name), 15, c.color);

      const zone = this.add.zone(x, y, cw, ch).setInteractive({ useHandCursor: true });
      zone.on('pointerup', () => {
        Store.lastHero = c.id;
        playChainStepSfx(this, idx + 1);
        Net.send({ type: 'select_hero', heroId: c.id });
      });

      g.add([cardGfx, icon, nm, sk, zone]);
    });

    // 準備按鈕
    const isReady = Boolean(me?.ready);
    const readyBtn = createButton(
      this,
      360,
      1190,
      440,
      96,
      t(isReady ? 'lobby.cancelReady' : 'lobby.ready'),
      () => Net.send({ type: 'set_ready', ready: !isReady }),
      { color: isReady ? '#8e7da0' : color('primary') },
    );
    g.add(readyBtn);
  }

  private buildSeatCard(x: number, y: number, p: PlayerSnapshot | undefined, isSelf: boolean): Phaser.GameObjects.Container {
    const c = this.add.container(x, y);
    const w = 298;
    const h = 226;
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.08);
    bg.fillRoundedRect(-w / 2, -h / 2 + 5, w, h, 28);
    bg.fillStyle(0xffffff, 1);
    bg.fillRoundedRect(-w / 2, -h / 2, w, h, 28);

    if (!p) {
      bg.lineStyle(4, 0xdfd3ea, 1);
      bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 28);
      const waitTxt = makeText(this, 0, 0, t('lobby.waitingRival'), 25, '#a393b5');
      c.add([bg, waitTxt]);
      return c;
    }

    const hero = getChar(p.heroId);
    bg.lineStyle(p.ready ? 7 : 4, p.ready ? 0x3ccf7e : hex(hero.color), 1);
    bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 28);

    const img = this.add.image(-92, -16, charKey(hero.id)).setDisplaySize(86, 86);
    const nameStr = `${p.nickname}${isSelf ? t('lobby.you') : ''}`;
    const nameTxt = this.add
      .text(-36, -42, nameStr, {
        fontFamily: FONT,
        fontSize: '21px',
        color: color('text'),
        fontStyle: 'bold',
      })
      .setOrigin(0, 0.5);
    const heroTxt = this.add
      .text(-36, -8, loc(hero.name), {
        fontFamily: FONT,
        fontSize: '20px',
        color: hero.color,
        fontStyle: 'bold',
      })
      .setOrigin(0, 0.5);

    const badgeCol = !p.connected ? '#e57373' : p.ready ? '#2ebd6b' : '#b39ddb';
    const badgeStr = !p.connected ? t('lobby.offline') : t(p.ready ? 'lobby.stateReady' : 'lobby.stateNotReady');
    const statusTxt = makeText(this, 0, 74, badgeStr, 21, '#ffffff', {
      backgroundColor: badgeCol,
      padding: { x: 22, y: 6 },
    });

    c.add([bg, img, nameTxt, heroTxt, statusTxt]);
    return c;
  }

  private onServerMessage(msg: ServerMessage): void {
    if (msg.type === 'room_state') {
      if (msg.state.phase === 'lobby' && !this.domRoot) {
        this.renderWaitingRoom(msg.state);
      }
    } else if (msg.type === 'match_start') {
      this.cleanupDom();
      const me = msg.players.find((p) => p.sessionId === Net.myId) ?? msg.players[0];
      this.scene.start('Game', {
        mainId: me.heroId,
        mode: 'battle',
        seed: msg.seed,
      });
    }
  }

  private copyInviteLink(code: string): void {
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    const link = url.toString();
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).then(() => toast(this, t('lobby.copied')));
    } else {
      toast(this, `${code}: ${link}`);
    }
  }

  private setUrlRoomParam(code: string): void {
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    window.history.replaceState({}, '', url.toString());
  }

  private clearUrlRoomParam(): void {
    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }
  }

  private cleanupDom(): void {
    if (this.domRoot) {
      this.domRoot.remove();
      this.domRoot = undefined;
    }
  }
}
