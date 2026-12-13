import Phaser from 'phaser';
import { FONT, hex, color } from '../core/data';
import { AudioMgr, playSfx } from '../core/audio';

export interface ButtonOpts {
  color?: string;
  textColor?: string;
  fontSize?: number;
  disabled?: boolean;
}

/** 圓角按鈕（觸控與滑鼠通用） */
export function createButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  onClick: () => void,
  opts: ButtonOpts = {},
): Phaser.GameObjects.Container {
  const fill = hex(opts.color ?? color('primary'));
  const g = scene.add.graphics();
  const draw = (pressed: boolean) => {
    g.clear();
    g.fillStyle(0x000000, 0.18);
    g.fillRoundedRect(-w / 2, -h / 2 + 6, w, h, h / 2);
    g.fillStyle(opts.disabled ? 0xbdb3c7 : fill, 1);
    g.fillRoundedRect(-w / 2, -h / 2 + (pressed ? 4 : 0), w, h, h / 2);
    g.fillStyle(0xffffff, 0.22);
    g.fillRoundedRect(-w / 2 + 12, -h / 2 + 6 + (pressed ? 4 : 0), w - 24, h * 0.32, h * 0.16);
  };
  draw(false);
  const txt = scene.add
    .text(0, 0, label, {
      fontFamily: FONT,
      fontSize: `${opts.fontSize ?? 34}px`,
      color: opts.textColor ?? '#ffffff',
      fontStyle: 'bold',
    })
    .setOrigin(0.5);
  const c = scene.add.container(x, y, [g, txt]);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: !opts.disabled });
  c.on('pointerdown', () => {
    draw(true);
    txt.y = 4;
  });
  const release = () => {
    draw(false);
    txt.y = 0;
  };
  c.on('pointerout', release);
  c.on('pointerup', () => {
    release();
    playSfx(scene, 'button');
    onClick();
  });
  return c;
}

/** 音效／音樂靜音切換圓鈕 */
export function createMuteButton(scene: Phaser.Scene, x: number, y: number, depth = 15): Phaser.GameObjects.Container {
  const r = 34;
  const g = scene.add.graphics();
  const draw = () => {
    g.clear();
    g.fillStyle(0x000000, 0.12);
    g.fillCircle(0, 4, r);
    g.fillStyle(0xffffff, 0.96);
    g.fillCircle(0, 0, r);
  };
  draw();

  const icon = scene.add
    .text(0, 0, AudioMgr.isMuted() ? '🔇' : '🔊', {
      fontFamily: FONT,
      fontSize: '30px',
    })
    .setOrigin(0.5);

  const c = scene.add.container(x, y, [g, icon]).setDepth(depth);
  c.setSize(r * 2, r * 2);
  c.setInteractive({ useHandCursor: true });
  c.on('pointerup', () => {
    const muted = AudioMgr.toggleMute(scene);
    icon.setText(muted ? '🔇' : '🔊');
    if (!muted) playSfx(scene, 'button');
  });
  return c;
}

export function makeText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  str: string,
  size: number,
  col: string = color('text'),
  style: Partial<Phaser.Types.GameObjects.Text.TextStyle> = {},
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, str, {
      fontFamily: FONT,
      fontSize: `${size}px`,
      color: col,
      fontStyle: 'bold',
      ...style,
    })
    .setOrigin(0.5);
}

/** 短暫提示訊息 */
export function toast(scene: Phaser.Scene, msg: string): void {
  const t = makeText(scene, 360, 1180, msg, 28, '#ffffff', {
    backgroundColor: '#4A3A5ACC',
    padding: { x: 24, y: 12 },
  }).setDepth(100);
  scene.tweens.add({ targets: t, alpha: 0, y: 1140, delay: 1400, duration: 400, onComplete: () => t.destroy() });
}
