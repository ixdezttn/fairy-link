import Phaser from 'phaser';
import { Data } from './data';

/**
 * 音效與音樂系統：
 * 1. 若 theme.json 有設定外部音檔（如 mp3/ogg）且已載入成功，優先播放外部素材。
 * 2. 若未提供外部音檔，自動使用 Web Audio API 即時合成清脆的音階、魔法鈴聲、炸彈與童話八音盒 BGM。
 * 3. 支援一鍵靜音（儲存於 localStorage）與行動裝置第一次觸控自動解鎖 AudioContext。
 */

const MUTE_KEY = 'fairylink.muted';

export type SfxName =
  | 'button'
  | 'chain'
  | 'clear'
  | 'bomb'
  | 'skill'
  | 'fever'
  | 'ready'
  | 'go'
  | 'timeup'
  | 'warning'
  | 'attack'
  | 'counter'
  | 'unfreeze'
  | 'win'
  | 'lose';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = localStorage.getItem(MUTE_KEY) === '1';
  private unlockBound = false;

  // BGM 排程器
  private bgmPlaying = false;
  private bgmFever = false;
  private bgmTimer?: number;
  private bgmStep = 0;

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(scene?: Phaser.Scene): boolean {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.02);
    }
    if (scene) {
      scene.sound.mute = this.muted;
    }
    if (!this.muted) {
      this.ensureContext();
    }
    return this.muted;
  }

  /** 綁定全域第一次點擊/觸控解鎖（相容 iOS Safari / Chrome Autoplay 限制） */
  bindAutoUnlock(): void {
    if (this.unlockBound) return;
    this.unlockBound = true;
    const unlock = () => {
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      this.master.connect(this.ctx.destination);
      this.noiseBuf = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 0.6;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private tone(opts: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    delay?: number;
    attack?: number;
    duration: number;
    gain: number;
  }): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master || this.muted) return;

    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const att = opts.attack ?? 0.006;
    const dur = opts.duration;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(opts.freq, t0);
    if (opts.endFreq && opts.endFreq !== opts.freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), t0 + dur);
    }

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(opts.gain, t0 + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(opts: {
    delay?: number;
    duration: number;
    gain: number;
    filterType?: BiquadFilterType;
    freq?: number;
    endFreq?: number;
    q?: number;
  }): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master || !this.noiseBuf || this.muted) return;

    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType ?? 'bandpass';
    filter.frequency.setValueAtTime(opts.freq ?? 1200, t0);
    if (opts.endFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), t0 + opts.duration);
    }
    if (opts.q) filter.Q.value = opts.q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t0);
    src.stop(t0 + opts.duration + 0.02);
  }

  /** MIDI 音高轉頻率 */
  private mtof(midi: number): number {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  /**
   * 畫線連接音階：隨連鎖長度（1, 2, 3...）沿大調音階逐顆爬升，清脆水晶木琴音色
   */
  playChainStep(scene: Phaser.Scene, chainLength: number): void {
    if (this.muted) return;
    if (scene.cache.audio.exists('sfx_chain')) {
      const detune = Math.min(18, Math.max(0, chainLength - 1)) * 100;
      scene.sound.play('sfx_chain', { volume: 0.5, detune });
      return;
    }

    // C 大調音階爬升：C5, D5, E5, F5, G5, A5, B5, C6, D6, E6, F6, G6, A6, B6, C7
    const majorOffsets = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];
    const idx = Math.max(0, Math.min(majorOffsets.length - 1, chainLength - 1));
    const freq = this.mtof(72 + majorOffsets[idx]);

    // 主音（溫潤清脆）+ 高八度水晶泛音
    this.tone({ freq, type: 'triangle', duration: 0.16, gain: 0.22, attack: 0.004 });
    this.tone({ freq: freq * 2, type: 'sine', duration: 0.09, gain: 0.11, attack: 0.003 });
  }

  /** 消除完成音效：依連鎖長度決定華麗度 */
  playClear(scene: Phaser.Scene, chainLength = 3): void {
    if (this.muted) return;
    if (scene.cache.audio.exists('sfx_clear')) {
      scene.sound.play('sfx_clear', { volume: 0.7 });
      return;
    }

    const base = chainLength >= 7 ? 76 : 72; // 7 連鎖以上升調更明亮
    const notes = chainLength >= 7 ? [0, 4, 7, 12, 16] : [0, 4, 7, 12];
    notes.forEach((semi, i) => {
      const f = this.mtof(base + semi);
      this.tone({ freq: f, type: 'triangle', delay: i * 0.038, duration: 0.22, gain: 0.2 });
      this.tone({ freq: f * 2, type: 'sine', delay: i * 0.038, duration: 0.14, gain: 0.08 });
    });
  }

  play(scene: Phaser.Scene, name: SfxName, volume = 0.7): void {
    if (this.muted) return;
    const key = `sfx_${name}`;
    if (scene.cache.audio.exists(key)) {
      scene.sound.play(key, { volume });
      return;
    }

    switch (name) {
      case 'button': {
        this.tone({ freq: 660, endFreq: 880, type: 'sine', duration: 0.075, gain: 0.16, attack: 0.003 });
        break;
      }
      case 'chain': {
        this.playChainStep(scene, 1);
        break;
      }
      case 'clear': {
        this.playClear(scene, 4);
        break;
      }
      case 'bomb': {
        // 低頻衝擊 + 爆裂白噪音 + 魔法星塵尾韻
        this.tone({ freq: 185, endFreq: 38, type: 'sine', duration: 0.36, gain: 0.42, attack: 0.004 });
        this.tone({ freq: 110, endFreq: 32, type: 'triangle', duration: 0.32, gain: 0.28, attack: 0.005 });
        this.noise({ duration: 0.34, gain: 0.32, filterType: 'lowpass', freq: 1800, endFreq: 160 });
        [79, 84, 88, 91].forEach((m, i) => {
          this.tone({ freq: this.mtof(m), type: 'sine', delay: 0.06 + i * 0.03, duration: 0.18, gain: 0.09 });
        });
        break;
      }
      case 'skill': {
        // 童話豎琴滑音
        const harp = [60, 64, 67, 71, 72, 76, 79, 84, 88];
        harp.forEach((m, i) => {
          const f = this.mtof(m);
          this.tone({ freq: f, type: 'triangle', delay: i * 0.036, duration: 0.35, gain: 0.17 });
          this.tone({ freq: f * 2, type: 'sine', delay: i * 0.036, duration: 0.2, gain: 0.07 });
        });
        break;
      }
      case 'fever': {
        // 午夜魔法鐘聲展開
        const fanfare = [72, 76, 79, 83, 84, 88, 91];
        fanfare.forEach((m, i) => {
          const f = this.mtof(m);
          this.tone({ freq: f, type: 'triangle', delay: i * 0.05, duration: 0.42, gain: 0.2 });
          this.tone({ freq: f * 1.5, type: 'sine', delay: i * 0.05, duration: 0.24, gain: 0.08 });
        });
        break;
      }
      case 'ready': {
        this.tone({ freq: this.mtof(67), type: 'triangle', duration: 0.18, gain: 0.2 });
        this.tone({ freq: this.mtof(67), type: 'triangle', delay: 0.22, duration: 0.18, gain: 0.2 });
        break;
      }
      case 'go': {
        [72, 76, 79, 84].forEach((m) => {
          this.tone({ freq: this.mtof(m), type: 'triangle', duration: 0.38, gain: 0.16 });
        });
        break;
      }
      case 'timeup': {
        this.tone({ freq: 880, type: 'triangle', duration: 0.16, gain: 0.22 });
        this.tone({ freq: 880, type: 'triangle', delay: 0.19, duration: 0.16, gain: 0.22 });
        this.tone({ freq: 1174.66, type: 'triangle', delay: 0.38, duration: 0.45, gain: 0.26 });
        break;
      }
      case 'warning': {
        // 收到對手干擾預告
        this.tone({ freq: 587.33, endFreq: 698.46, type: 'sawtooth', duration: 0.11, gain: 0.1 });
        this.tone({ freq: 587.33, endFreq: 698.46, type: 'sawtooth', delay: 0.14, duration: 0.13, gain: 0.11 });
        break;
      }
      case 'attack': {
        // 干擾生效惡作劇滑音
        this.tone({ freq: 520, endFreq: 210, type: 'triangle', duration: 0.28, gain: 0.22 });
        this.noise({ duration: 0.2, gain: 0.14, filterType: 'bandpass', freq: 900, endFreq: 350, q: 2 });
        break;
      }
      case 'counter': {
        // 成功抵銷或護盾擋下
        [76, 83, 88].forEach((m, i) => {
          this.tone({ freq: this.mtof(m), type: 'sine', delay: i * 0.04, duration: 0.24, gain: 0.22 });
        });
        break;
      }
      case 'unfreeze': {
        // 碎冰清脆聲
        this.noise({ duration: 0.12, gain: 0.18, filterType: 'highpass', freq: 3200 });
        this.tone({ freq: 1760, endFreq: 2480, type: 'sine', duration: 0.11, gain: 0.14 });
        this.tone({ freq: 2093, type: 'sine', delay: 0.05, duration: 0.13, gain: 0.12 });
        break;
      }
      case 'win': {
        const notes = [
          { m: 72, d: 0, l: 0.14 },
          { m: 76, d: 0.14, l: 0.14 },
          { m: 79, d: 0.28, l: 0.14 },
          { m: 84, d: 0.44, l: 0.5 },
        ];
        for (const n of notes) {
          this.tone({ freq: this.mtof(n.m), type: 'triangle', delay: n.d, duration: n.l, gain: 0.22 });
          this.tone({ freq: this.mtof(n.m - 12), type: 'sine', delay: n.d, duration: n.l, gain: 0.12 });
        }
        break;
      }
      case 'lose': {
        const notes = [76, 74, 72, 69];
        notes.forEach((m, i) => {
          this.tone({ freq: this.mtof(m), type: 'triangle', delay: i * 0.16, duration: 0.28, gain: 0.16 });
        });
        break;
      }
    }
  }

  /** 啟動背景八音盒旋律（若主題包有提供 bgm 音檔則優先使用音檔） */
  startBgm(scene: Phaser.Scene): void {
    scene.sound.mute = this.muted;
    if (scene.cache.audio.exists('sfx_bgm')) {
      this.stopSynthBgm();
      if (!scene.sound.get('sfx_bgm')?.isPlaying) {
        scene.sound.play('sfx_bgm', { loop: true, volume: 0.4 });
      }
      return;
    }

    if (this.bgmPlaying) return;
    this.bgmPlaying = true;
    this.bgmStep = 0;

    // 16 拍溫馨童話八音盒樂句（0 代表休止延音）
    const melody = [72, 76, 79, 76, 81, 79, 76, 0, 74, 77, 81, 77, 79, 76, 72, 0];
    const bass = [60, 0, 67, 0, 65, 0, 60, 0, 62, 0, 65, 0, 67, 0, 60, 0];

    const tick = () => {
      if (!this.bgmPlaying) return;
      const stepMs = this.bgmFever ? 185 : 260;

      if (!this.muted && this.ctx && this.ctx.state === 'running') {
        const idx = this.bgmStep % melody.length;
        const shift = this.bgmFever ? 2 : 0; // Fever 時升全音並加快，營造高潮感
        const m = melody[idx];
        const b = bass[idx];
        if (m > 0) {
          const f = this.mtof(m + shift);
          this.tone({ freq: f, type: 'sine', duration: 0.34, gain: 0.055, attack: 0.008 });
          this.tone({ freq: f * 2, type: 'sine', duration: 0.14, gain: 0.018, attack: 0.005 });
        }
        if (b > 0) {
          this.tone({ freq: this.mtof(b + shift), type: 'triangle', duration: 0.42, gain: 0.04, attack: 0.01 });
        }
        this.bgmStep++;
      }

      this.bgmTimer = window.setTimeout(tick, stepMs);
    };

    tick();
  }

  setBgmFever(fever: boolean): void {
    this.bgmFever = fever;
  }

  stopSynthBgm(): void {
    this.bgmPlaying = false;
    this.bgmFever = false;
    if (this.bgmTimer) {
      clearTimeout(this.bgmTimer);
      this.bgmTimer = undefined;
    }
  }
}

export const AudioMgr = new SoundEngine();

export function playSfx(scene: Phaser.Scene, name: SfxName, volume = 0.7): void {
  AudioMgr.play(scene, name, volume);
}

export function playChainStepSfx(scene: Phaser.Scene, chainLength: number): void {
  AudioMgr.playChainStep(scene, chainLength);
}

export function playClearSfx(scene: Phaser.Scene, chainLength: number): void {
  AudioMgr.playClear(scene, chainLength);
}

export function playBgm(scene: Phaser.Scene): void {
  AudioMgr.bindAutoUnlock();
  AudioMgr.startBgm(scene);
}

export function setFeverAudio(fever: boolean): void {
  AudioMgr.setBgmFever(fever);
}

/** 依照 theme.json 的 audio 設定排入載入佇列 */
export function queueThemeAudio(scene: Phaser.Scene): void {
  AudioMgr.bindAutoUnlock();
  for (const [name, path] of Object.entries(Data.theme.audio ?? {})) {
    if (path) scene.load.audio(`sfx_${name}`, `${Data.themeBase}/${path}`);
  }
}
