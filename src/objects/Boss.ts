/**
 * Boss (B5) — the command ship, wave 6's boss. Slides in from the right, parks at center, and
 * holds stationary. The BossEncounter drives the fight: the escorts' shield
 * web (B34) is the boss's only protection — any charged FIRE round that
 * physically reaches it through a gap chips 1 HP — and when the charge fills the encounter calls
 * `fireBeam()` at the fleet ship it hits.
 *
 * HP and the charge countdown are read off the two off-boss gauges (BossBars,
 * owned by the encounter), so the center stays uncluttered. Not a missile
 * target: plain FIRE rounds and SPECIAL missiles do nothing to it (#22).
 */
import Phaser from 'phaser';
import { COLORS } from '../tokens';
import { BOSS_LAYOUT, FLEET } from '../layout';
import { BOSS } from '../waves';
import { TEX } from './textures';

/** What a rocket did to the boss (#53): a plain round, a missile, or any
 *  round before it has parked is blocked (the scene draws the ✕); a charged
 *  round chips a point ('damaged': hit sparks and a white flash) or takes its
 *  last ('downed'). */
export type BossHit = 'blocked' | 'damaged' | 'downed';

export class Boss {
  readonly sprite: Phaser.Physics.Arcade.Sprite;
  readonly radius = BOSS_LAYOUT.radius;
  private hp = BOSS.hp;
  private active = false;
  private entering = false;
  private flashMs = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    /** HP reached 0. */
    private readonly onDefeated: () => void
  ) {
    const { x, y } = BOSS_LAYOUT.park;
    this.sprite = scene.physics.add.sprite(x, y, TEX.boss).setDepth(2);
    this.sprite.setData('ref', this);
    const body = this.sprite.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setCircle(this.radius);

    this.park();
  }

  /** Hittable (and charging) once it has finished entering; false again once dead. */
  get isEntered(): boolean {
    return this.active && !this.entering;
  }
  get currentHp(): number {
    return this.hp;
  }

  /** Slide in from the right; the encounter starts charging once entered. */
  activate(): void {
    this.active = true;
    this.entering = true;
    this.hp = BOSS.hp;
    const { x, y } = BOSS_LAYOUT.park;
    this.sprite
      .setVisible(true)
      .setScale(1)
      .setAlpha(1)
      .clearTint()
      .setPosition(BOSS_LAYOUT.enterFromX, y)
      .setRotation(Math.atan2(FLEET.facePoint.y - y, FLEET.facePoint.x - x) + Math.PI / 2);
    (this.sprite.body as Phaser.Physics.Arcade.Body).enable = true;
    this.scene.tweens.add({
      targets: this.sprite,
      x,
      duration: BOSS_LAYOUT.enterMs,
      ease: 'Sine.easeOut',
      onComplete: () => {
        this.entering = false;
      },
    });
  }

  /** DEV/test: finish the slide-in instantly. The entrance is a wall-clock
   *  tween (Phaser's TweenManager ignores the fixed-timestep delta), so the
   *  headless test harness can't advance it by stepping; this snaps to the
   *  parked, entered state the tween's onComplete would otherwise reach. */
  snapEntered(): void {
    if (!this.active) return; // parked, or mid death tween: leave that tween alone
    this.scene.tweens.killTweensOf(this.sprite);
    this.sprite.setPosition(BOSS_LAYOUT.park.x, BOSS_LAYOUT.park.y);
    this.entering = false;
  }

  /** The hit flash's countdown, on the encounter's update delta. */
  update(deltaMs: number): void {
    if (this.flashMs <= 0) return;
    this.flashMs -= deltaMs;
    if (this.flashMs <= 0) this.sprite.clearTint();
  }

  takeHit(charged: boolean): BossHit {
    // B34: the web, not a boss ring/state gate, protects the command ship.
    // A charged round that reaches it through a missing link always chips 1 HP.
    if (!charged || !this.isEntered) return 'blocked';
    this.hp -= 1;
    if (this.hp > 0) {
      this.sprite.setTintFill(COLORS.white);
      this.flashMs = BOSS_LAYOUT.hitFlashMs;
      return 'damaged';
    }
    this.clearFlash(); // a mid-flash kill fades out in its real colours
    this.active = false;
    (this.sprite.body as Phaser.Physics.Arcade.Body).enable = false;
    this.scene.tweens.add({
      targets: this.sprite,
      scale: 1.8,
      alpha: 0,
      duration: 280,
      onComplete: () => this.defeated(),
    });
    return 'downed';
  }

  /** A bright beam flashes from the boss to the ship it hits when a charge fires. */
  fireBeam(target: { x: number; y: number }): void {
    const g = this.scene.add.graphics().setDepth(1);
    g.lineStyle(6, COLORS.danger, 0.9);
    g.lineBetween(this.sprite.x, this.sprite.y, target.x, target.y);
    this.scene.tweens.add({ targets: g, alpha: 0, duration: 260, onComplete: () => g.destroy() });
  }

  /** DEV/test: defeat now, skipping the wall-clock death tween (park() kills it). */
  forceDefeat(): void {
    if (!this.active) return;
    this.defeated();
  }

  /** Off the field (the encounter's skips and jumps). */
  park(): void {
    this.scene.tweens.killTweensOf(this.sprite);
    this.clearFlash();
    this.active = false;
    this.entering = false;
    this.sprite.setVisible(false);
    const body = this.sprite.body as Phaser.Physics.Arcade.Body;
    body.stop();
    body.enable = false;
  }

  /** End a hit flash now (a kill, a park, or the fight lost mid-flash). */
  clearFlash(): void {
    this.flashMs = 0;
    this.sprite.clearTint();
  }

  private defeated(): void {
    this.park();
    this.onDefeated();
  }
}
