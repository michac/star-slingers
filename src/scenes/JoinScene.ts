/**
 * JoinScene — the join screen every boot opens on (#20, restyled in #50). The
 * title sits once in the middle, upright for the phone held the normal way.
 * Each seat has a join panel in its own half (P1's is P2's layout rotated
 * 180°): a breathing ring in the seat's colour with a + and "TAP TO JOIN"
 * above it. A tap anywhere in that half joins the seat: the prompt goes, the
 * + becomes a −, and two pick buttons appear beside the ring: Easy (one star)
 * and Normal (three stars), labelled EASY / HARD. Picking one makes the seat
 * ready; tapping the ring again leaves. Once every joined seat is ready, a
 * numeral countdown starts the run with just those seats (lineup.ts). A seat
 * that joins mid-countdown cancels it until that seat picks too; a seat that
 * leaves restarts it from the top. The text is only a hint: the +/− and the
 * one-vs-three stars carry the meaning for a non-reader. Everything is drawn
 * at its shown size (Graphics, not a scaled-up texture), so it stays sharp.
 *
 * All timing runs off update(delta), not tweens, so the e2e suite's fixed
 * timestep drives it (TweenManager is wall-clock driven).
 */
import Phaser from 'phaser';
import { COLORS, CSS, FONTS, STROKES } from '../tokens';
import { GAME_HEIGHT, GAME_WIDTH, JOIN, seatPoint, type SeatEdge } from '../layout';
import { starPoints } from '../objects/draw';
import { generateTextures } from '../objects/textures';
import { Starfield } from '../objects/Starfield';
import type { PlayerId } from '../objects/Rocket';
import { SEAT_DEFS, toLineup, type Lineup, type SeatDef } from '../lineup';

type Pt = { x: number; y: number };

/** One seat's panel: its container (rotated 180° for P1) and parts. */
interface Panel {
  player: PlayerId;
  edge: SeatEdge;
  ring: Phaser.GameObjects.Container;
  /** The +'s upright bar: hidden while joined, leaving a −. */
  plusBar: Phaser.GameObjects.Graphics;
  prompt: Phaser.GameObjects.Text;
  easy: Phaser.GameObjects.Container;
  normal: Phaser.GameObjects.Container;
  countdown: Phaser.GameObjects.Text;
}

const within = (p: Pt, c: { x: number; y: number; r: number }) =>
  Phaser.Math.Distance.Between(p.x, p.y, c.x, c.y) <= c.r + JOIN.hitPad;

/** A pick button's tap area: its circle, plus the EASY / HARD label under it
 *  (seat frame, so "under" is +y), as wide as the button. */
const withinPick = (p: Pt, c: { x: number; y: number; r: number }) =>
  within(p, c) ||
  (Math.abs(p.x - c.x) <= c.r && p.y >= c.y && p.y <= c.y + JOIN.pickLabel.dy + JOIN.pickLabel.fontPx);

export class JoinScene extends Phaser.Scene {
  /** Per seat: not joined (undefined), joined and picking (null), or picked. */
  private picks: Partial<Lineup> = {};
  private panels: Panel[] = [];
  /** Countdown left (ms) while every joined seat is ready; null otherwise. */
  private countdownLeft: number | null = null;
  private clockMs = 0;
  /** When (clockMs) each joined seat joined: a ring tap only leaves after
   *  JOIN.leaveGraceMs, so a double-tap or a two-finger slap stays joined. */
  private joinedAt: Partial<Record<PlayerId, number>> = {};
  private starfield!: Starfield;
  private title!: Phaser.GameObjects.Text;

  constructor() {
    super('Join');
  }

  create(): void {
    this.picks = {};
    this.joinedAt = {};
    this.countdownLeft = null;
    this.clockMs = 0;
    generateTextures(this); // every code-drawn texture; this scene uses only the starfield's tiles (idempotent across scenes)
    this.starfield = new Starfield(this); // first, so it sits under the panels
    this.title = this.buildTitle();
    this.panels = SEAT_DEFS.map((def) => this.buildPanel(def));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onDown(p));
    this.refresh();

    // Deterministic handle for the headless e2e suite (e2e/).
    if (import.meta.env.DEV) {
      (this as unknown as { __debug: object }).__debug = {
        picks: () => ({ ...this.picks }),
        // World-space panel layout (P1's mirrored) + its rotation, for touches.
        panel: (player: PlayerId) => {
          const panel = this.panels.find((p) => p.player === player)!;
          const at = (c: { x: number; y: number; r: number }) => ({ ...seatPoint(panel.edge, c), r: c.r });
          const prompt = panel.prompt.getWorldTransformMatrix();
          return {
            angle: panel.ring.parentContainer.angle,
            ring: at(JOIN.ring),
            easy: at(JOIN.easy),
            normal: at(JOIN.normal),
            easyVisible: panel.easy.visible,
            countdown: panel.countdown.visible ? panel.countdown.text : null,
            prompt: panel.prompt.visible ? panel.prompt.text : null,
            // Where the prompt lands on screen and which way it turns (degrees).
            promptAt: { x: prompt.tx, y: prompt.ty, angle: Phaser.Math.RadToDeg(prompt.rotationNormalized) },
            glyph: panel.plusBar.visible ? '+' : '−',
            labels: {
              easy: (panel.easy.getByName('label') as Phaser.GameObjects.Text).text,
              normal: (panel.normal.getByName('label') as Phaser.GameObjects.Text).text,
            },
          };
        },
        title: () => ({ text: this.title.text, angle: this.title.angle, x: this.title.x, y: this.title.y }),
        // Skip the screen: start the run with this lineup straight away.
        startRun: (l: Partial<Lineup>) => this.startRun(l),
      };
    }
  }

  update(_time: number, delta: number): void {
    this.clockMs += delta;
    this.starfield.update(delta);
    // The unjoined rings breathe; a joined seat's ring holds still.
    const breath = 1 + JOIN.pulseScale * Math.sin((this.clockMs / JOIN.pulseMs) * Math.PI * 2);
    for (const panel of this.panels) panel.ring.setScale(this.picks[panel.player] === undefined ? breath : 1);

    // picks holds only the joined seats (leaving deletes the key).
    const joined = Object.values(this.picks);
    const allReady = joined.length > 0 && joined.every((pick) => pick !== null);
    if (!allReady) {
      if (this.countdownLeft !== null) {
        this.countdownLeft = null;
        this.refresh();
      }
      return;
    }
    const shown = this.countdownSeconds();
    this.countdownLeft = this.countdownLeft === null ? JOIN.countdownMs : this.countdownLeft - delta;
    if (this.countdownLeft <= 0) {
      this.startRun(this.picks);
      return;
    }
    // Redraw only when the numeral changes (once a second), not every frame.
    if (this.countdownSeconds() !== shown) this.refresh();
  }

  private countdownSeconds(): number | null {
    return this.countdownLeft === null ? null : Math.ceil(this.countdownLeft / 1000);
  }

  /** The lineup travels as scene data, so Try again's restart keeps it. The
   *  fresh payload also replaces a previous run's retry wave: Phaser keeps a
   *  scene's last start data only when it's given none. */
  private startRun(l: Partial<Lineup>): void {
    this.scene.start('Sandbox', { lineup: toLineup(l) });
  }

  /** A tap belongs to the seat whose half it lands in. Unjoined: join. Joined:
   *  the ring leaves (once the join grace has passed), a pick button picks,
   *  anything else does nothing. A join or a leave changes who plays, so it
   *  restarts the countdown; a changed pick doesn't. */
  private onDown(pointer: Phaser.Input.Pointer): void {
    const edge: SeatEdge = pointer.y >= JOIN.halfY ? 'bottom' : 'top';
    const { player } = this.panels.find((p) => p.edge === edge)!;
    const at = seatPoint(edge, pointer);
    const pick = this.picks[player];
    if (pick === undefined) {
      this.picks[player] = null;
      this.joinedAt[player] = this.clockMs;
      this.countdownLeft = null;
    } else if (within(at, JOIN.ring)) {
      if (this.clockMs - (this.joinedAt[player] ?? 0) < JOIN.leaveGraceMs) return;
      delete this.picks[player];
      this.countdownLeft = null;
    } else if (withinPick(at, JOIN.easy)) {
      this.picks[player] = 'easy';
    } else if (withinPick(at, JOIN.normal)) {
      this.picks[player] = 'normal';
    } else {
      return;
    }
    this.refresh();
  }

  /** Redraw every panel's state: buttons shown once joined, the pick lit, the
   *  countdown numeral while it runs. */
  private refresh(): void {
    const seconds = this.countdownSeconds();
    for (const panel of this.panels) {
      const pick = this.picks[panel.player];
      const joined = pick !== undefined;
      panel.easy.setVisible(joined).setAlpha(pick === 'normal' ? JOIN.unpickedAlpha : 1);
      panel.normal.setVisible(joined).setAlpha(pick === 'easy' ? JOIN.unpickedAlpha : 1);
      panel.ring.setAlpha(joined ? JOIN.unpickedAlpha : 1);
      panel.plusBar.setVisible(!joined);
      panel.prompt.setVisible(!joined);
      const counting = seconds !== null && joined;
      panel.countdown.setVisible(counting).setText(counting ? String(seconds) : '');
    }
  }

  /** The title, once, upright: not in a seat panel, so it never turns. */
  private buildTitle(): Phaser.GameObjects.Text {
    const { title } = JOIN;
    const t = this.add
      .text(title.x, title.y, 'STAR SLINGERS', { fontFamily: FONTS.display, fontSize: `${title.fontPx}px`, color: CSS.accent })
      .setOrigin(0.5);
    if (t.width > title.maxWidth) t.setScale(title.maxWidth / t.width);
    // postFX is undefined under headless software WebGL (and canvas).
    t.postFX?.addGlow(COLORS.accent, title.glow.strength, 0, false, title.glow.quality, title.glow.distance);
    return t;
  }

  private buildPanel({ player, edge, color, colorCss }: SeatDef): Panel {
    // P1's panel = P2's layout rotated 180° about the field centre: a
    // container at (W, H) turned 180° maps local (x, y) to (W − x, H − y),
    // the same map as seatPoint.
    const root = edge === 'top'
      ? this.add.container(GAME_WIDTH, GAME_HEIGHT).setAngle(180)
      : this.add.container(0, 0);
    /** A Graphics at (x, y) with the seat-colour outline of radius r. */
    const outlined = (x: number, y: number, r: number) => {
      const g = this.add.graphics({ x, y });
      g.lineStyle(STROKES.replay.width, color, 1);
      g.strokeCircle(0, 0, r);
      return g;
    };
    // Join ring: the seat's colour round a +. The − is drawn with the outline;
    // the upright bar is its own Graphics so it can hide once joined (a −,
    // "tap to leave").
    const { ring: r, glyph } = JOIN;
    /** A rounded ink bar w × h centred on g's origin. */
    const bar = (g: Phaser.GameObjects.Graphics, w: number, h: number) =>
      g.fillStyle(COLORS.ink, 1).fillRoundedRect(-w / 2, -h / 2, w, h, glyph.bar / 2);
    const plusBar = bar(this.add.graphics(), glyph.bar, glyph.arm * 2);
    const ring = this.add.container(r.x, r.y, [bar(outlined(0, 0, r.r), glyph.arm * 2, glyph.bar), plusBar]);
    const prompt = this.add
      .text(r.x, r.y + JOIN.prompt.dy, 'TAP TO JOIN', { fontFamily: FONTS.body, fontSize: `${JOIN.prompt.fontPx}px`, color: colorCss })
      .setOrigin(0.5);

    // A pick button: outline, its stars, and its hint label underneath.
    const pickButton = (at: { x: number; y: number; r: number }, label: string, stars: readonly { x: number; y: number; r: number }[]) => {
      const g = outlined(0, 0, at.r).fillStyle(COLORS.ink, 1);
      for (const s of stars) g.fillPoints(starPoints(s.x, s.y, s.r, s.r * JOIN.stars.innerRatio, 5), true);
      const text = this.add
        .text(0, JOIN.pickLabel.dy, label, { fontFamily: FONTS.body, fontSize: `${JOIN.pickLabel.fontPx}px`, color: CSS.ink })
        .setOrigin(0.5)
        .setName('label');
      return this.add.container(at.x, at.y, [g, text]);
    };
    const easy = pickButton(JOIN.easy, 'EASY', JOIN.stars.easy);
    const normal = pickButton(JOIN.normal, 'HARD', JOIN.stars.normal);

    const countdown = this.add
      .text(JOIN.countdownAt.x, JOIN.countdownAt.y, '', {
        fontFamily: FONTS.display,
        fontSize: `${JOIN.countdownFontPx}px`,
        color: colorCss,
      })
      .setOrigin(0.5);

    root.add([ring, prompt, easy, normal, countdown]);
    return { player, edge, ring, plusBar, prompt, easy, normal, countdown };
  }
}
