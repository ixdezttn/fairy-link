import Phaser from 'phaser';
import { FONT } from './data';

/**
 * 佔位圖：主題包裡沒有提供圖片時，自動用 Canvas 畫一個 Q 版圓臉角色。
 * 換成正式美術後，這些佔位圖就不會被用到。
 */
export const TEX_SIZE = 128;

function shade(hexColor: string, amt: number): string {
  const n = parseInt(hexColor.replace('#', ''), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

export function makeCharacterTexture(scene: Phaser.Scene, key: string, baseColor: string, glyph: string): void {
  if (scene.textures.exists(key)) return;
  const s = TEX_SIZE;
  const r = s / 2;
  const tex = scene.textures.createCanvas(key, s, s);
  if (!tex) return;
  const ctx = tex.getContext();

  // 身體
  const grad = ctx.createRadialGradient(r * 0.75, r * 0.6, r * 0.1, r, r, r);
  grad.addColorStop(0, shade(baseColor, 60));
  grad.addColorStop(1, shade(baseColor, -10));
  ctx.fillStyle = shade(baseColor, -60);
  ctx.beginPath();
  ctx.arc(r, r, r - 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(r, r, r - 6, 0, Math.PI * 2);
  ctx.fill();

  // 高光
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(r * 0.65, r * 0.5, r * 0.3, r * 0.16, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // 符號（頭頂）
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(r * 0.55)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 4;
  ctx.fillText(glyph, r, r * 0.52);
  ctx.shadowBlur = 0;

  // 眼睛
  const eyeY = r * 1.12;
  for (const ex of [r * 0.68, r * 1.32]) {
    ctx.fillStyle = '#2b2233';
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, r * 0.09, r * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex + r * 0.03, eyeY - r * 0.05, r * 0.035, 0, Math.PI * 2);
    ctx.fill();
  }

  // 腮紅
  ctx.fillStyle = 'rgba(255,120,150,0.55)';
  for (const bx of [r * 0.45, r * 1.55]) {
    ctx.beginPath();
    ctx.ellipse(bx, r * 1.33, r * 0.12, r * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 嘴巴
  ctx.strokeStyle = '#2b2233';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(r, r * 1.28, r * 0.09, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  tex.refresh();
}

export function makeBombTexture(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const s = TEX_SIZE;
  const r = s / 2;
  const tex = scene.textures.createCanvas(key, s, s);
  if (!tex) return;
  const ctx = tex.getContext();
  const grad = ctx.createRadialGradient(r * 0.7, r * 0.75, 4, r, r * 1.1, r * 0.85);
  grad.addColorStop(0, '#8a7aa8');
  grad.addColorStop(1, '#2a1f3d');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(r, r * 1.1, r * 0.82, 0, Math.PI * 2);
  ctx.fill();
  // 引信
  ctx.strokeStyle = '#c9a26b';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(r * 1.25, r * 0.4);
  ctx.quadraticCurveTo(r * 1.5, r * 0.1, r * 1.75, r * 0.25);
  ctx.stroke();
  // 火花星星
  ctx.fillStyle = '#FFD54F';
  star(ctx, r * 1.75, r * 0.25, 12, 5);
  // 魔法星
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  star(ctx, r, r * 1.12, 22, 10);
  tex.refresh();
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

/** 小圓點粒子（消除特效用） */
export function makeSparkTexture(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, 32, 32);
  if (!tex) return;
  const ctx = tex.getContext();
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  tex.refresh();
}

/** 荊棘球佔位圖（干擾攻擊：不能主動連，靠鄰近消除或炸彈清掉） */
export function makeThornTexture(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const s = TEX_SIZE;
  const r = s / 2;
  const tex = scene.textures.createCanvas(key, s, s);
  if (!tex) return;
  const ctx = tex.getContext();

  // 尖刺外圈
  ctx.fillStyle = '#3d1e36';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const rad = i % 2 === 0 ? r - 2 : r * 0.74;
    const a = (i * Math.PI) / 8;
    const x = r + Math.cos(a) * rad;
    const y = r + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  // 紫黑色荊棘核心 + 小玫瑰點綴
  const grad = ctx.createRadialGradient(r * 0.75, r * 0.7, 4, r, r, r * 0.75);
  grad.addColorStop(0, '#7e3b6e');
  grad.addColorStop(1, '#381832');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(r, r, r * 0.72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e94e77';
  ctx.beginPath();
  ctx.arc(r, r, r * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffb3c6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(r, r, r * 0.16, 0, Math.PI * 1.5);
  ctx.stroke();

  tex.refresh();
}

/** 冰雪封印圖層（蓋在被冰凍的角色上方） */
export function makeIceTexture(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const s = TEX_SIZE;
  const r = s / 2;
  const tex = scene.textures.createCanvas(key, s, s);
  if (!tex) return;
  const ctx = tex.getContext();

  ctx.fillStyle = 'rgba(160, 235, 255, 0.52)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(r, r, r - 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 冰晶斜線反光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(r * 0.45, r * 0.85);
  ctx.lineTo(r * 0.85, r * 0.45);
  ctx.moveTo(r * 0.75, r * 1.35);
  ctx.lineTo(r * 1.35, r * 0.75);
  ctx.stroke();

  tex.refresh();
}

/** 萬用小矮人佔位圖（白雪公主技能：金邊彩虹光環，可與任何角色連線） */
export function makeWildDwarfTexture(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const s = TEX_SIZE;
  const r = s / 2;
  const tex = scene.textures.createCanvas(key, s, s);
  if (!tex) return;
  const ctx = tex.getContext();

  // 七彩金邊外環
  const ring = ctx.createLinearGradient(0, 0, s, s);
  ring.addColorStop(0, '#FF6F9F');
  ring.addColorStop(0.35, '#FFD54F');
  ring.addColorStop(0.7, '#4DD0E1');
  ring.addColorStop(1, '#B388FF');
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(r, r, r - 1, 0, Math.PI * 2);
  ctx.fill();

  // 暖膚色/奶油金圓臉內圈
  const body = ctx.createRadialGradient(r * 0.75, r * 0.65, 6, r, r, r - 8);
  body.addColorStop(0, '#FFFDF5');
  body.addColorStop(1, '#FFE0A3');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(r, r, r - 8, 0, Math.PI * 2);
  ctx.fill();

  // 小矮人紅色尖帽（上半部）
  ctx.fillStyle = '#E53935';
  ctx.beginPath();
  ctx.moveTo(r * 0.34, r * 0.72);
  ctx.quadraticCurveTo(r, r * 0.05, r * 1.66, r * 0.72);
  ctx.quadraticCurveTo(r, r * 0.58, r * 0.34, r * 0.72);
  ctx.fill();

  // 帽上金星
  ctx.fillStyle = '#FFD54F';
  ctx.font = `bold ${Math.round(r * 0.44)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', r, r * 0.44);

  // 眼睛與微笑白鬍子
  const eyeY = r * 1.05;
  for (const ex of [r * 0.7, r * 1.3]) {
    ctx.fillStyle = '#2b2233';
    ctx.beginPath();
    ctx.arc(ex, eyeY, r * 0.085, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(r, r * 1.38, r * 0.34, 0, Math.PI);
  ctx.fill();

  ctx.strokeStyle = '#2b2233';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(r, r * 1.24, r * 0.09, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  tex.refresh();
}

/** 壞皇后毒蘋果佔位圖（深紫紅蘋果 + 螢光綠毒液滴落與邪惡眼神，不可誤觸！） */
export function makePoisonAppleTexture(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const s = TEX_SIZE;
  const r = s / 2;
  const tex = scene.textures.createCanvas(key, s, s);
  if (!tex) return;
  const ctx = tex.getContext();

  // 深暗紅紫蘋果本體（與小紅帽的亮紅明顯區隔）
  const body = ctx.createRadialGradient(r * 0.7, r * 0.75, 6, r, r * 1.08, r * 0.85);
  body.addColorStop(0, '#B71C4B');
  body.addColorStop(1, '#4A0B26');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(r, r * 1.08, r * 0.82, 0, Math.PI * 2);
  ctx.fill();

  // 果梗
  ctx.strokeStyle = '#5D4037';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(r, r * 0.34);
  ctx.quadraticCurveTo(r * 1.1, r * 0.1, r * 1.25, r * 0.14);
  ctx.stroke();

  // 上半部螢光綠骷髏毒液覆蓋與水滴
  ctx.fillStyle = '#76FF03';
  ctx.beginPath();
  ctx.arc(r, r * 1.04, r * 0.81, Math.PI * 1.02, Math.PI * 1.98);
  // 往下滴落的毒液波浪
  ctx.lineTo(r * 1.78, r * 1.05);
  ctx.quadraticCurveTo(r * 1.55, r * 1.42, r * 1.35, r * 1.05);
  ctx.quadraticCurveTo(r * 1.15, r * 0.88, r, r * 1.28);
  ctx.quadraticCurveTo(r * 0.82, r * 0.88, r * 0.64, r * 1.18);
  ctx.quadraticCurveTo(r * 0.42, r * 1.4, r * 0.22, r * 1.04);
  ctx.closePath();
  ctx.fill();

  // 毒液骷髏雙眼與鼻孔（在綠色毒液區或下半部發出螢光黃眼）
  ctx.fillStyle = '#1B0714';
  ctx.beginPath();
  ctx.ellipse(r * 0.7, r * 0.84, r * 0.14, r * 0.16, -0.2, 0, Math.PI * 2);
  ctx.ellipse(r * 1.3, r * 0.84, r * 0.14, r * 0.16, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // 危險鋸齒壞笑嘴
  ctx.strokeStyle = '#76FF03';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(r, r * 1.32, r * 0.28, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  tex.refresh();
}

/** 青蛙詛咒佔位圖（翠綠鼓眼青蛙 + 小金皇冠） */
export function makeFrogTexture(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const s = TEX_SIZE;
  const r = s / 2;
  const tex = scene.textures.createCanvas(key, s, s);
  if (!tex) return;
  const ctx = tex.getContext();

  // 外框與青蛙綠圓臉
  ctx.fillStyle = '#196F3D';
  ctx.beginPath();
  ctx.arc(r, r * 1.06, r * 0.88, 0, Math.PI * 2);
  ctx.fill();

  const grad = ctx.createRadialGradient(r * 0.75, r * 0.8, 6, r, r * 1.06, r * 0.84);
  grad.addColorStop(0, '#7DCEA0');
  grad.addColorStop(1, '#27AE60');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(r, r * 1.06, r * 0.82, 0, Math.PI * 2);
  ctx.fill();

  // 兩顆突出的青蛙大眼泡
  for (const ex of [r * 0.56, r * 1.44]) {
    ctx.fillStyle = '#196F3D';
    ctx.beginPath();
    ctx.arc(ex, r * 0.52, r * 0.27, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#58D68D';
    ctx.beginPath();
    ctx.arc(ex, r * 0.52, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex, r * 0.52, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1B2631';
    ctx.beginPath();
    ctx.arc(ex, r * 0.52, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  // 頭頂迷你金皇冠
  ctx.fillStyle = '#FFD54F';
  ctx.strokeStyle = '#B7950B';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(r * 0.78, r * 0.36);
  ctx.lineTo(r * 0.74, r * 0.14);
  ctx.lineTo(r * 0.9, r * 0.25);
  ctx.lineTo(r, r * 0.08);
  ctx.lineTo(r * 1.1, r * 0.25);
  ctx.lineTo(r * 1.26, r * 0.14);
  ctx.lineTo(r * 1.22, r * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 奶油肚皮色下巴與寬寬微笑嘴
  ctx.fillStyle = 'rgba(234, 250, 241, 0.7)';
  ctx.beginPath();
  ctx.ellipse(r, r * 1.4, r * 0.48, r * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#145A32';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(r, r * 1.14, r * 0.28, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  tex.refresh();
}

/** 黑森林燭光聚光燈遮罩（中心溫暖燭光透明洞，外圍深邃黑夜，放大 2 倍使用） */
export function makeDarknessSpotTexture(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const w = 800;
  const h = 1000;
  const cx = w / 2;
  const cy = h / 2;
  const tex = scene.textures.createCanvas(key, w, h);
  if (!tex) return;
  const ctx = tex.getContext();

  const g = ctx.createRadialGradient(cx, cy, 45, cx, cy, 122);
  g.addColorStop(0, 'rgba(255, 210, 120, 0)');
  g.addColorStop(0.55, 'rgba(255, 180, 80, 0.18)');
  g.addColorStop(0.85, 'rgba(24, 14, 44, 0.86)');
  g.addColorStop(1, 'rgba(12, 7, 26, 0.96)');

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  tex.refresh();
}
