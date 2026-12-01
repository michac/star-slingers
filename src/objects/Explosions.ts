/**
 * Explosions — the scene's one owner of hit and kill effects. The kill burst
 * (B29), ported from the locked prototype `prototype/reference/explosion-lab.ts`:
 * `boom(x, y, radius)` fires a composed burst at a pop position — a flash
 * (white core under a transient magenta glow), a shockwave ring, debris, and
 * sparks. The hit burst (#53): `chip(x, y, angleDeg, kind)` throws a small cone
 * of rock chips or metal sparks out of a struck face on a damaging hit that
 * doesn't kill. The blocked mark (#53): `blocked(x, y)` draws a red ✕ where a
 * shot did nothing.
 *
 * Perf (carried from the shield pass): never new emitters per pop or hit —
 * every emitter here is created once at scene start, pooled/GPU-batched and
 * reused; one transient glow per kill and none per hit; glow `quality` stays
 * 0.3, no DPI. The burst graphics/particles live independently of the target
 * and self-clean, so a fresh rock may respawn before a burst finishes (fine —
 * the emitters are shared).
 */
import Phaser from 'phaser';
import { COLORS } from '../tokens';
import { BLOCKED_MARK, EXPLOSION, HIT_BURST, STAR_SHOWER } from '../layout';
import { TEX } from './textures';

/** What a hit burst is made of: rock chips (asteroids) or metal sparks (ships). */
export type ChipKind = 'rock' | 'metal';

/** Running counts of what has fired (the e2e `effects()` hook reads them). */
export interface EffectStats {
  booms: number;
  rockChips: number;
  metalChips: number;
  blocked: number;
  /** The latest hit burst: where, which way (degrees, the cone's centre), and what. */
  lastChip: { x: number; y: number; angleDeg: number; kind: ChipKind } | null;
}

export class Explosions {
  private readonly shardEmitter: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly sparkEmitter: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly showerEmitter: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly chipEmitter: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly hitSparkEmitter: Phaser.GameObjects.Particles.ParticleEmitter;
  /** The current hit burst's cone (degrees), read by the hit emitters' angle
   *  onEmit, so one shared emitter aims every hit without a config reload. */
  private coneFrom = 0;
  private readonly coneAngle = () => this.coneFrom + Math.random() * HIT_BURST.coneDeg * 2;
  readonly stats: EffectStats = { booms: 0, rockChips: 0, metalChips: 0, blocked: 0, lastChip: null };

  constructor(private readonly scene: Phaser.Scene) {
    this.shardEmitter = scene.add
      .particles(0, 0, TEX.shard, {
        lifespan: { ...EXPLOSION.debris.lifespan },
        speed: { ...EXPLOSION.debris.speed },
        angle: { min: 0, max: 360 },
        rotate: { min: 0, max: 360 },
        scale: { start: EXPLOSION.debris.scale.start, end: EXPLOSION.debris.scale.end },
        alpha: { start: 1, end: 0 },
        gravityY: EXPLOSION.debris.gravityY,
        emitting: false,
      })
      .setDepth(EXPLOSION.depth);

    this.sparkEmitter = scene.add
      .particles(0, 0, TEX.spark, {
        lifespan: { ...EXPLOSION.sparks.lifespan },
        speed: { ...EXPLOSION.sparks.speed },
        angle: { min: 0, max: 360 },
        scale: { start: EXPLOSION.sparks.scale.start, end: EXPLOSION.sparks.scale.end },
        alpha: { start: 1, end: 0 },
        blendMode: 'ADD',
        emitting: false,
      })
      .setDepth(EXPLOSION.depth);

    // Wave-clear confetti (B7): one persistent shared emitter, like the pop
    // ones — created once, never per-event. Longer-lived, downward gravity,
    // wider scale, and a confetti tint cycle across the two player colors + the
    // accent so the shower reads as celebratory rather than as another burst.
    this.showerEmitter = scene.add
      .particles(0, 0, TEX.spark, {
        lifespan: { ...STAR_SHOWER.lifespan },
        speed: { ...STAR_SHOWER.speed },
        angle: { min: STAR_SHOWER.angleDeg.min, max: STAR_SHOWER.angleDeg.max },
        scale: { start: STAR_SHOWER.scale.start, end: STAR_SHOWER.scale.end },
        alpha: { start: 1, end: 0 },
        gravityY: STAR_SHOWER.gravityY,
        tint: [COLORS.p1, COLORS.p2, COLORS.accent],
        blendMode: 'ADD',
        emitting: false,
      })
      .setDepth(EXPLOSION.depth);

    // Hit burst (#53): two more shared emitters, aimed per hit through the cone.
    const rock = HIT_BURST.rock;
    this.chipEmitter = scene.add
      .particles(0, 0, TEX.shard, {
        lifespan: { ...rock.shardLifespan },
        speed: { ...rock.shardSpeed },
        angle: { onEmit: this.coneAngle },
        rotate: { min: 0, max: 360 },
        scale: { start: rock.shardScale.start, end: rock.shardScale.end },
        alpha: { start: 1, end: 0 },
        gravityY: rock.gravityY,
        emitting: false,
      })
      .setDepth(EXPLOSION.depth);

    this.hitSparkEmitter = scene.add
      .particles(0, 0, TEX.spark, {
        lifespan: { ...HIT_BURST.sparks.lifespan },
        speed: { ...HIT_BURST.sparks.speed },
        angle: { onEmit: this.coneAngle },
        scale: { start: HIT_BURST.sparks.scale.start, end: HIT_BURST.sparks.scale.end },
        alpha: { start: 1, end: 0 },
        color: [COLORS.white, COLORS.spark], // white-hot, fading to the pale warm spark over its life
        blendMode: 'ADD',
        emitting: false,
      })
      .setDepth(EXPLOSION.depth);
  }

  /** Detonate at (x, y); flash + shockwave size off the asteroid's real radius. */
  boom(x: number, y: number, radius: number): void {
    this.stats.booms += 1;
    this.flash(x, y, radius);
    this.shockwave(x, y, radius);
    this.shardEmitter.emitParticleAt(x, y, EXPLOSION.debris.count);
    this.sparkEmitter.emitParticleAt(x, y, EXPLOSION.sparks.count);
  }

  /** A damaging hit that didn't kill (#53): a small burst at (x, y), flung
   *  inside HIT_BURST's cone round `angleDeg` (the struck face's outward
   *  normal). Rock chips are a few shards plus white sparks; metal is sparks. */
  chip(x: number, y: number, angleDeg: number, kind: ChipKind): void {
    this.coneFrom = angleDeg - HIT_BURST.coneDeg;
    if (kind === 'rock') {
      this.chipEmitter.emitParticleAt(x, y, HIT_BURST.rock.shards);
      this.hitSparkEmitter.emitParticleAt(x, y, HIT_BURST.rock.sparks);
      this.stats.rockChips += 1;
    } else {
      this.hitSparkEmitter.emitParticleAt(x, y, HIT_BURST.metal.sparks);
      this.stats.metalChips += 1;
    }
    this.stats.lastChip = { x, y, angleDeg, kind };
  }

  /** A blocked hit (#53): a red ✕ at (x, y) that pops in, holds, and fades —
   *  the shot did nothing. The one place the ✕ is drawn. */
  blocked(x: number, y: number): void {
    this.stats.blocked += 1;
    const { arm, width, depth, popFrom, popMs, holdMs, fadeMs } = BLOCKED_MARK;
    const g = this.scene.add.graphics({ x, y }).setDepth(depth);
    g.lineStyle(width, COLORS.blocked, 1);
    g.lineBetween(-arm, -arm, arm, arm);
    g.lineBetween(-arm, arm, arm, -arm);
    g.setScale(popFrom);
    this.scene.tweens.chain({
      targets: g,
      tweens: [
        { scale: 1, duration: popMs, ease: 'Back.Out' },
        { alpha: 0, delay: holdMs, duration: fadeMs },
      ],
      onComplete: () => g.destroy(),
    });
  }

  /** Wave-clear celebration (B7): rain confetti down over the whole playfield,
   *  seeding a batch at a spread of X positions across the field's top. */
  starShower(): void {
    const xs = STAR_SHOWER.spreadX;
    const per = Math.ceil(STAR_SHOWER.count / xs.length);
    for (const x of xs) {
      this.showerEmitter.emitParticleAt(x, STAR_SHOWER.seedY, per);
    }
  }

  /** A white core disc under a transient magenta glow that blows out fast. */
  private flash(x: number, y: number, radius: number): void {
    const g = this.scene.add.graphics({ x, y }).setDepth(EXPLOSION.depth);
    g.fillStyle(COLORS.white, 1);
    g.fillCircle(0, 0, radius * EXPLOSION.flash.sizeFactor);
    g.postFX?.addGlow(COLORS.danger, EXPLOSION.flash.glowStrength, 0, false, EXPLOSION.glowQuality, 22);
    g.setScale(EXPLOSION.flash.scaleFrom);
    this.scene.tweens.add({
      targets: g,
      scale: EXPLOSION.flash.scaleTo,
      alpha: 0,
      duration: EXPLOSION.flash.durationMs,
      ease: 'Quad.Out',
      onComplete: () => g.destroy(),
    });
  }

  /** A thin magenta ring expanding + fading — the classic shock front. */
  private shockwave(x: number, y: number, radius: number): void {
    const g = this.scene.add.graphics({ x, y }).setDepth(EXPLOSION.depth);
    g.lineStyle(EXPLOSION.shockwave.width, COLORS.danger, EXPLOSION.shockwave.alpha);
    g.strokeCircle(0, 0, radius);
    g.setScale(EXPLOSION.shockwave.scaleFrom);
    this.scene.tweens.add({
      targets: g,
      scale: EXPLOSION.shockwave.scaleTo,
      alpha: 0,
      duration: EXPLOSION.shockwave.durationMs,
      ease: 'Cubic.Out',
      onComplete: () => g.destroy(),
    });
  }
}
