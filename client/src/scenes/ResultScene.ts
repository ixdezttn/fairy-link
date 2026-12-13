import Phaser from 'phaser';
import { charKey, color, getChar, hex, Store, FONT } from '../core/data';
import { loc, t } from '../core/i18n';
import { playSfx } from '../core/audio';
import { Net } from '../net/NetClient';
import { createButton, makeText } from '../ui/widgets';
import { drawBackground } from './MenuScene';
import type { MatchStats } from './GameScene';

export class ResultScene extends Phaser.Scene {
  constructor() {
    super('Result');
  }

  create(stats: MatchStats): void {
    drawBackground(this);
    const isBattleOrAi = (stats.mode === 'battle' || stats.mode === 'ai') && Array.isArray(stats.players);

    if (isBattleOrAi) {
      this.renderBattleResult(stats);
    } else {
      this.renderSoloResult(stats);
    }
  }

  private renderSoloResult(stats: MatchStats): void {
    playSfx(this, 'win');
    const hero = getChar(stats.mainId);
    const isBest = stats.score > Store.best;
    if (isBest) Store.best = stats.score;

    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.1);
    g.fillRoundedRect(70, 158, 580, 760, 40);
    g.fillStyle(0xffffff, 0.98);
    g.fillRoundedRect(70, 150, 580, 760, 40);

    makeText(this, 360, 210, t('result.title'), 50, color('primary'));
    const img = this.add.image(360, 330, charKey(hero.id)).setDisplaySize(150, 150);
    this.tweens.add({ targets: img, y: 315, yoyo: true, repeat: -1, duration: 600, ease: 'Sine.inOut' });
    makeText(this, 360, 430, loc(hero.name), 30);

    makeText(this, 360, 490, t('result.score'), 28, '#9b88ad');
    const scoreText = makeText(this, 360, 560, '0', 84, color('text'));
    this.tweens.addCounter({
      from: 0,
      to: stats.score,
      duration: 900,
      ease: 'Cubic.out',
      onUpdate: (tw) => scoreText.setText(Math.round(tw.getValue() ?? 0).toLocaleString()),
    });
    if (isBest) {
      const nb = makeText(this, 360, 630, t('result.newBest'), 34, '#ff5c8a');
      this.tweens.add({ targets: nb, scale: 1.12, yoyo: true, repeat: -1, duration: 400 });
    }

    this.drawStatRows(700, stats);

    createButton(this, 360, 990, 440, 100, t('result.retry'), () =>
      this.scene.start('Game', { mainId: hero.id, mode: 'solo' }),
    );
    createButton(this, 245, 1120, 250, 88, t('result.change'), () => this.scene.start('Select'), {
      color: color('accent'),
      fontSize: 28,
    });
    createButton(this, 475, 1120, 190, 88, t('result.menu'), () => this.scene.start('Menu'), {
      color: '#ffffff',
      textColor: color('text'),
      fontSize: 26,
    });
  }

  private renderBattleResult(stats: MatchStats): void {
    const players = stats.players ?? [];
    const me = players.find((p) => p.sessionId === Net.myId) ?? players[0];
    const rival = players.find((p) => p.sessionId !== Net.myId) ?? players[1];

    if (stats.score > Store.best) Store.best = stats.score;

    const isDraw = stats.winnerId === 'draw' || !stats.winnerId;
    const isWin = !isDraw && stats.winnerId === Net.myId;
    playSfx(this, isDraw || isWin ? 'win' : 'lose');
    const bannerKey = isDraw ? 'result.draw' : isWin ? 'result.win' : 'result.lose';
    const bannerColor = isDraw ? '#7c5cff' : isWin ? '#ff5c8a' : '#7b6c8d';

    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.1);
    g.fillRoundedRect(55, 138, 610, 790, 40);
    g.fillStyle(0xffffff, 0.98);
    g.fillRoundedRect(55, 130, 610, 790, 40);

    const headline = makeText(this, 360, 205, t(bannerKey), 64, bannerColor);
    if (isWin) {
      this.tweens.add({ targets: headline, scale: 1.08, yoyo: true, repeat: -1, duration: 520 });
    }

    // 雙方對比卡
    if (me) this.drawFighterBox(205, 420, me.heroId, me.nickname, me.score, isWin);
    makeText(this, 360, 420, 'VS', 38, '#b29ec7');
    if (rival) this.drawFighterBox(515, 420, rival.heroId, rival.nickname, rival.score, !isDraw && !isWin);

    this.drawStatRows(680, stats);

    if (stats.mode === 'ai') {
      createButton(this, 360, 995, 440, 100, t('result.rematch'), () => {
        this.scene.start('Game', {
          mainId: stats.mainId,
          mode: 'ai',
          aiDifficulty: stats.aiDifficulty,
        });
      });
      createButton(
        this,
        245,
        1125,
        250,
        84,
        t('result.change'),
        () => this.scene.start('Select', { mode: 'ai', difficulty: stats.aiDifficulty }),
        { color: color('accent'), fontSize: 27 },
      );
      createButton(this, 475, 1125, 190, 84, t('result.menu'), () => this.scene.start('Menu'), {
        color: '#ffffff',
        textColor: color('text'),
        fontSize: 25,
      });
      return;
    }

    createButton(this, 360, 995, 440, 100, t('result.rematch'), () => {
      Net.send({ type: 'rematch' });
      this.scene.start('Lobby', { mode: 'room' });
    });

    createButton(
      this,
      360,
      1125,
      300,
      84,
      t('result.leave'),
      () => {
        Net.disconnect();
        const url = new URL(window.location.href);
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.toString());
        this.scene.start('Menu');
      },
      { color: '#ffffff', textColor: color('text'), fontSize: 27 },
    );
  }

  private drawFighterBox(x: number, y: number, heroId: string, name: string, score: number, highlight: boolean): void {
    const hero = getChar(heroId);
    const box = this.add.graphics();
    box.fillStyle(highlight ? 0xfff4f8 : 0xf7f3fb, 1);
    box.fillRoundedRect(x - 125, y - 135, 250, 270, 28);
    box.lineStyle(highlight ? 6 : 3, highlight ? hex(hero.color) : 0xe4daee, 1);
    box.strokeRoundedRect(x - 125, y - 135, 250, 270, 28);

    const img = this.add.image(x, y - 48, charKey(hero.id)).setDisplaySize(108, 108);
    if (highlight) {
      this.tweens.add({ targets: img, y: y - 60, yoyo: true, repeat: -1, duration: 550, ease: 'Sine.inOut' });
    }
    makeText(this, x, y + 36, name, 24);
    makeText(this, x, y + 86, score.toLocaleString(), 40, highlight ? color('primary') : color('text'));
  }

  private drawStatRows(startY: number, stats: MatchStats): void {
    const rows: [string, number][] = [
      [t('result.maxChain'), stats.maxChain],
      [t('result.maxCombo'), stats.maxCombo],
      [t('result.cleared'), stats.cleared],
      [t('result.skills'), stats.skills],
    ];
    rows.forEach(([label, v], i) => {
      const y = startY + i * 48;
      this.add.text(130, y, label, { fontFamily: FONT, fontSize: '26px', color: '#7a6a8a' }).setOrigin(0, 0.5);
      this.add
        .text(590, y, String(v), { fontFamily: FONT, fontSize: '28px', color: color('text'), fontStyle: 'bold' })
        .setOrigin(1, 0.5);
    });
  }
}
