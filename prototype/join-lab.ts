/**
 * Join Screen Lab (#50) — options for Michael to pick from on the phone.
 *
 * Screen 1 (the sheet): every candidate icon at its real size (r = 40 rings,
 * as JOIN in src/layout.ts), beside today's for comparison.
 *   Join icon:  today (rocket texture ×2.6) · A crisp rocket · B tap hand · C launcher + rocket
 *   Easy/Normal: today (∞ / ammo pips) · A 1+1 / equation · B small / big rock ·
 *                C one / three stars · D = A with green / magenta rings
 * Screens 2–4: the whole join screen with each title placement (A two copies,
 * one facing each seat · B once, sideways · C once, facing the bottom seat).
 * Top half tap: next screen. Bottom half tap (on a screen mock): join/unjoin
 * the bottom seat, to see "press to join" vs the picks.
 */
import Phaser from 'phaser';
import { COLORS, CSS, FONTS, STROKES } from '../src/tokens';
import { AMMO, GAME_HEIGHT as H, GAME_WIDTH as W, JOIN, seatPoint, type SeatEdge } from '../src/layout';
import { TEX, ensureAsteroidTexture, generateTextures } from '../src/objects/textures';
import { Starfield } from '../src/objects/Starfield';

type Obj = Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform;
type IconFn = (scene: Phaser.Scene, color: number) => Obj[];

const ROCKET = [
  { x: 0, y: -9 },
  { x: 4, y: 2 },
  { x: 0, y: 5 },
  { x: -4, y: 2 },
];

const ring = (scene: Phaser.Scene, color: number, r = 40) =>
  scene.add.graphics().lineStyle(STROKES.replay.width, color, 1).strokeCircle(0, 0, r);

const rocketPts = (s: number, dy: number) => ROCKET.map((p) => new Phaser.Math.Vector2(p.x * s, p.y * s + dy));

// ---- Join icons ----------------------------------------------------------

const joinToday: IconFn = (scene, color) => [
  ring(scene, color),
  scene.add.image(0, 0, color === COLORS.p1 ? TEX.rocketP1 : TEX.rocketP2).setScale(2.6),
];

/** A: the rocket redrawn as a vector at full size, with an exhaust flame. */
const joinRocket: IconFn = (scene, color) => {
  const g = scene.add.graphics();
  g.fillStyle(COLORS.ink, 0.85).fillTriangle(-5, 13, 5, 13, 0, 26);
  g.fillStyle(color, 1).fillPoints(rocketPts(3, 2), true);
  return [ring(scene, color), g];
};

/** B: a solid hand pressing with one finger, ripples off the fingertip. */
const joinHand: IconFn = (scene, color) => {
  const g = scene.add.graphics({ y: 5 });
  g.fillStyle(COLORS.ink, 1);
  g.fillRoundedRect(-10, -19, 10, 26, 5); // index finger
  g.fillRoundedRect(-12, -2, 26, 22, 7); // fist
  g.fillRoundedRect(-18, 3, 11, 10, 5); // thumb
  g.lineStyle(2, COLORS.sceneBg, 1); // folded-finger creases
  g.lineBetween(3, -2, 3, 7);
  g.lineBetween(9, -2, 9, 7);
  g.lineStyle(2.5, color, 1);
  for (const r of [7, 12]) {
    g.beginPath();
    g.arc(-5, -19, r, Math.PI * 1.15, Math.PI * 1.85);
    g.strokePath();
  }
  return [ring(scene, color), g];
};

/** C: the seat's launcher — anchor dot, dashed range arc, a rocket nocked. */
const joinLauncher: IconFn = (scene, color) => {
  const g = scene.add.graphics();
  const cy = 14;
  const R = 28;
  g.lineStyle(STROKES.rangeArc.width, color, STROKES.rangeArc.alpha);
  for (let a = Math.PI * 1.08; a < Math.PI * 1.92; a += 0.22) {
    g.beginPath();
    g.arc(0, cy, R, a, Math.min(a + 0.1, Math.PI * 1.92));
    g.strokePath();
  }
  g.fillStyle(color, 1).fillCircle(0, cy, 5);
  g.fillStyle(color, 1).fillPoints(rocketPts(1.9, 1), true);
  return [ring(scene, color), g];
};

// ---- Easy / Normal -------------------------------------------------------

const txt = (scene: Phaser.Scene, s: string, px: number, y = 0) =>
  scene.add.text(0, y, s, { fontFamily: FONTS.display, fontSize: `${px}px`, color: CSS.ink, align: 'center' }).setOrigin(0.5);

const easyToday: IconFn = (scene, color) => {
  const g = scene.add.graphics();
  const lobe = 20;
  const pts: Phaser.Math.Vector2[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * Math.PI * 2;
    const d = 1 + Math.sin(t) ** 2;
    pts.push(new Phaser.Math.Vector2((lobe * Math.cos(t)) / d, (lobe * Math.sin(t) * Math.cos(t)) / d));
  }
  g.lineStyle(STROKES.replay.width - 1, COLORS.ink, 1).strokePoints(pts, false);
  return [ring(scene, color), g];
};
const normalToday: IconFn = (scene, color) => {
  const g = scene.add.graphics().fillStyle(COLORS.ink, 1);
  for (let i = 0; i < AMMO.max; i++) g.fillCircle((i - (AMMO.max - 1) / 2) * 11, 0, 3.5);
  return [ring(scene, color), g];
};

const easyMath: IconFn = (scene, color) => [ring(scene, color), txt(scene, '1+1', 24)];
const normalMath: IconFn = (scene, color) => [ring(scene, color), txt(scene, '7x²÷3', 13, -9), txt(scene, '+√8y=?', 13, 9)];

const easyRock: IconFn = (scene, color) => {
  ensureAsteroidTexture(scene, 'standard', 10);
  return [ring(scene, color), scene.add.image(0, 0, TEX.asteroid('standard', 10))];
};
const normalRock: IconFn = (scene, color) => {
  ensureAsteroidTexture(scene, 'tough', 27);
  return [ring(scene, color), scene.add.image(0, 0, TEX.asteroid('tough', 27))];
};

const star = (g: Phaser.GameObjects.Graphics, x: number, y: number, r: number) => {
  const pts: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(new Phaser.Math.Vector2(x + rr * Math.cos(a), y + rr * Math.sin(a)));
  }
  g.fillPoints(pts, true);
};
const easyStars: IconFn = (scene, color) => {
  const g = scene.add.graphics().fillStyle(COLORS.ink, 1);
  star(g, 0, 1, 17);
  return [ring(scene, color), g];
};
const normalStars: IconFn = (scene, color) => {
  const g = scene.add.graphics().fillStyle(COLORS.ink, 1);
  star(g, -19, 5, 10);
  star(g, 19, 5, 10);
  star(g, 0, -11, 10);
  return [ring(scene, color), g];
};

const easyMathGreen: IconFn = (scene) => easyMath(scene, COLORS.health);
const normalMathPink: IconFn = (scene) => normalMath(scene, COLORS.danger);

// ---- Scene ---------------------------------------------------------------

const SCREENS = ['sheet', 'A', 'B', 'C'] as const;
type Screen = (typeof SCREENS)[number];

class JoinLab extends Phaser.Scene {
  private screen = 0;
  private bottomJoined = true;
  private layer!: Phaser.GameObjects.Container;
  private breathers: Phaser.GameObjects.Container[] = [];
  private starfield!: Starfield;
  private clock = 0;

  create(): void {
    generateTextures(this);
    this.starfield = new Starfield(this);
    this.layer = this.add.container(0, 0);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (SCREENS[this.screen] !== 'sheet' && p.y > H / 2) this.bottomJoined = !this.bottomJoined;
      else this.screen = (this.screen + 1) % SCREENS.length;
      this.draw();
    });
    this.draw();
  }

  update(_t: number, delta: number): void {
    this.clock += delta;
    this.starfield.update(delta);
    const breath = 1 + JOIN.pulseScale * Math.sin((this.clock / JOIN.pulseMs) * Math.PI * 2);
    for (const b of this.breathers) b.setScale(breath);
  }

  private icon(fn: IconFn, x: number, y: number, color: number, parent: Phaser.GameObjects.Container = this.layer) {
    const c = this.add.container(x, y, fn(this, color));
    parent.add(c);
    return c;
  }

  private label(s: string, x: number, y: number, px = 10, color: string = CSS.chromeMuted) {
    const t = this.add.text(x, y, s, { fontFamily: FONTS.body, fontSize: `${px}px`, color }).setOrigin(0.5);
    this.layer.add(t);
    return t;
  }

  private draw(): void {
    this.layer.removeAll(true);
    this.breathers = [];
    const screen: Screen = SCREENS[this.screen];
    if (screen === 'sheet') this.drawSheet();
    else this.drawScreen(screen);
  }

  private drawSheet(): void {
    const c = COLORS.p2;
    this.label('#50 · JOIN SCREEN OPTIONS', W / 2, 18, 14, CSS.ink);
    this.label('tap for the screen mocks', W / 2, 36);
    this.label('JOIN ICON', W / 2, 62, 11, CSS.accent);
    [joinToday, joinRocket, joinHand, joinLauncher].forEach((fn, i) => {
      const x = 48 + i * 88;
      this.icon(fn, x, 115, c);
      this.label(['today', 'A rocket', 'B hand', 'C launcher'][i], x, 167);
    });
    this.label('EASY  ·  NORMAL', W / 2, 192, 11, CSS.accent);
    const rows: [string, IconFn, IconFn][] = [
      ['today', easyToday, normalToday],
      ['A  sum', easyMath, normalMath],
      ['B  rock', easyRock, normalRock],
      ['C  stars', easyStars, normalStars],
      ['D  A +\ncolour', easyMathGreen, normalMathPink],
    ];
    rows.forEach(([name, e, n], i) => {
      const y = 245 + i * 98;
      this.label(name, 52, y, 11);
      this.icon(e, 165, y, c);
      this.icon(n, 285, y, c);
    });
  }

  private drawScreen(layout: Exclude<Screen, 'sheet'>): void {
    this.label(`title ${layout} · top tap: next · bottom tap: join/leave`, W / 2, 8, 9);
    // Seats: top unjoined (breathing, prompt); bottom per the toggle.
    for (const [edge, color, css, joined] of [
      ['top', COLORS.p1, CSS.p1, false],
      ['bottom', COLORS.p2, CSS.p2, this.bottomJoined],
    ] as const) {
      const root = edge === 'top' ? this.add.container(W, H).setAngle(180) : this.add.container(0, 0);
      this.layer.add(root);
      const ringC = this.icon(joinHand, JOIN.ring.x, JOIN.ring.y, color, root);
      if (joined) {
        ringC.setAlpha(JOIN.unpickedAlpha);
        this.icon(easyMath, JOIN.easy.x, JOIN.easy.y, color, root);
        this.icon(normalMath, JOIN.normal.x, JOIN.normal.y, color, root);
      } else {
        this.breathers.push(ringC);
        root.add(
          this.add.text(JOIN.ring.x, JOIN.ring.y - 72, 'PRESS TO JOIN', { fontFamily: FONTS.body, fontSize: '17px', color: css }).setOrigin(0.5)
        );
      }
    }
    const title = (x: number, y: number, angle: number, maxW: number) => {
      const t = this.add
        .text(x, y, 'STAR SLINGERS', { fontFamily: FONTS.display, fontSize: '32px', color: CSS.accent })
        .setOrigin(0.5)
        .setAngle(angle);
      if (t.width > maxW) t.setScale(maxW / t.width);
      t.postFX?.addGlow(COLORS.accent, 1.5, 0, false, 0.3, 8);
      this.layer.add(t);
    };
    const at = (edge: SeatEdge, p: { x: number; y: number }) => seatPoint(edge, p);
    if (layout === 'A') {
      const b = at('bottom', { x: W / 2, y: 440 });
      const t = at('top', { x: W / 2, y: 440 });
      title(b.x, b.y, 0, 320);
      title(t.x, t.y, 180, 320);
    } else if (layout === 'B') {
      title(W / 2, H / 2, -90, 250);
    } else {
      title(W / 2, H / 2, 0, 320);
    }
  }
}

const ready = document.fonts?.load('400 16px "Audiowide"') ?? Promise.resolve([]);
ready
  .catch(() => undefined)
  .then(
    () =>
      new Phaser.Game({
        type: Phaser.AUTO,
        parent: 'game',
        backgroundColor: COLORS.sceneBg,
        scale: { width: W, height: H, mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
        scene: [JoinLab],
      })
  );
