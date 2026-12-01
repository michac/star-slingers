/**
 * boss.spec.ts — the boss fight: co-op escort locks, shield-web gaps + regen, the web's drawn edge,
 * the beam's top-most target and its crosshair (#27), the command ship's drop, ?boss.
 * Shared harness and the console gate: ./helpers.ts.
 */
import { test, expect, SCENE, debug, gotoGame, shot, stepGame, stepUntil, fire, escortsAlive, hitEscort, escortLocks, enterBoss, shieldLinks, healthBars, fleetStates, loseShips, failVisible, effects, effectsDelta, NO_EFFECTS, chipDir, type Page } from './helpers';

import { BOSS_DROPS } from '../src/waves';
import { BOSS_LAYOUT } from '../src/layout';

/* eslint-disable @typescript-eslint/no-explicit-any */

const bossPhase = (page: Page) => page.evaluate(`${SCENE}.__debug.bossPhase()`) as Promise<string>;
const bossHp = (page: Page) => page.evaluate(`${SCENE}.__debug.bossHp()`) as Promise<number>;

test('boss co-op locks, shield-web gaps + regen', async ({ page }) => {
  await gotoGame(page);

  // Deterministic B34 boss test: the complete diamond has four physical links.
  // Downing one two-player escort removes its two links for 6s, pauses charge,
  // and lets a charged shot reach the always-vulnerable command ship.
  await enterBoss(page);
  const hpStart = await bossHp(page);
  await shot(page, 'smoke-boss-charging.png');
  expect(await bossPhase(page)).toBe('charging');
  expect(await shieldLinks(page)).toBe(4);
  // A segment across the lower-left side intersects the intact web.
  expect(await page.evaluate(`${SCENE}.__debug.webBlocks(100, 400, 180, 400)`)).toBe(true);

  // Every ship needs BOTH colors. A P1 double-tap consumes both rockets but
  // leaves escort 0 awaiting amber; the reverse order clears escort 2, the
  // left-side node. That opens the incoming horizontal path from the launchers.
  await hitEscort(page, 0, 'p1');
  await hitEscort(page, 0, 'p1');
  expect(await escortsAlive(page)).toBe(4);
  expect((await escortLocks(page))[0]).toBe(1);
  await stepGame(page, 16, 1);
  expect(await healthBars(page)).toEqual([]); // locks and the web aren't hp (#23)
  await hitEscort(page, 2, 'p2');
  await hitEscort(page, 2, 'p1');
  await stepGame(page, 16, 1);
  expect(await escortsAlive(page)).toBe(3);
  expect(await shieldLinks(page)).toBe(2);
  expect(await page.evaluate(`${SCENE}.__debug.webBlocks(60, 370, 200, 370)`)).toBe(false);

  // Ordinary gap shots remain harmless; a railgun through the same missing
  // links damages the boss.
  await fire(page, 60, 370, 350, 0);
  await stepGame(page, 16, 30);
  expect(await bossHp(page)).toBe(hpStart);
  await page.evaluate(() => {
    const s = (window as any).__game.scene.keys['Sandbox'];
    const r = s.rockets.fire('rocket-p1', 60, 370, 350, 0);
    r.setData('charged', true);
  });
  const dropped = await stepUntil(page, `s.__debug.bossHp() < ${hpStart}`, 80);
  expect(dropped.done).toBe(true);
  expect(await bossHp(page)).toBeLessThan(hpStart);

  // The open gap freezes the charge rather than letting a beam race the team.
  await stepGame(page, 16, 240);
  expect(await page.evaluate(`${SCENE}.__debug.bossCharge()`)).toBe(0);
  expect(await escortsAlive(page)).toBe(3);

  // The downed node regenerates after 6s with both locks reset, restoring all
  // four links; charge then resumes and can still fire at the fleet.
  const regenerated = await stepUntil(page, 's.__debug.escortsAlive() === 4', 100);
  expect(regenerated.done).toBe(true);
  expect(await escortsAlive(page)).toBe(4);
  // Only the regenerated node resets; surviving escorts retain any real hits.
  expect((await escortLocks(page))[2]).toBe(0);
  expect(await shieldLinks(page)).toBe(4);
  const fired = await stepUntil(page, `s.__debug.fleet()[0] !== 'shielded'`, 350);
  expect(fired.done).toBe(true);
});

test('the boss beam hits the top-most live ship, and the beam that takes the last ship fails the run', async ({ page }) => {
  await gotoGame(page);
  await enterBoss(page);
  // A completed charge fires the beam (the charge timer itself is the case above).
  const beam = () => page.evaluate(`${SCENE}.bossEncounter.bossFires()`);
  await beam();
  expect(await fleetStates(page)).toEqual(['exposed', 'shielded', 'shielded', 'shielded']);
  await beam();
  expect(await fleetStates(page)).toEqual(['lost', 'shielded', 'shielded', 'shielded']);
  await beam(); // the top ship is gone: the next one down takes it
  expect(await fleetStates(page)).toEqual(['lost', 'exposed', 'shielded', 'shielded']);

  await loseShips(page, 1, 2);
  await beam();
  expect(await bossPhase(page)).toBe('charging');
  await beam();
  expect(await fleetStates(page)).toEqual(['lost', 'lost', 'lost', 'lost']);
  expect(await bossPhase(page)).toBe('lost');
  expect(await failVisible(page)).toBe(true);
});

test('a pulsing crosshair marks the ship the beam will hit while the charge fills; the boss drops its pods (#27)', async ({ page }) => {
  await gotoGame(page);
  const mark = () => page.evaluate(`${SCENE}.bossEncounter.beamTarget`) as Promise<number>;
  // The mark's stroke alpha, from its drawn lineStyle command: [LINE_STYLE, width, color, alpha, …].
  const alpha = () => page.evaluate(`${SCENE}.bossEncounter.targetMark.commandBuffer[3]`) as Promise<number>;
  expect(await mark()).toBe(-1); // no boss, no mark
  await debug(page, 'jumpToWave(6)');
  await stepGame(page, 16, 1);
  expect(await mark()).toBe(-1); // still sliding in: no gauges, no mark
  await debug(page, 'snapBossIn()');
  await stepGame(page, 16, 1);
  expect(await mark()).toBe(0); // the top-most live ship
  // It pulses: its stroke brightens and fades over BOSS_LAYOUT.targetMark.pulseMs.
  const seen = new Set<number>();
  for (let n = 0; n < 6; n++) {
    seen.add(Math.round((await alpha()) * 100));
    await stepGame(page, 16, 6);
  }
  expect(seen.size).toBeGreaterThan(2);
  // The beam hits the marked ship, and the mark moves down when that ship is lost.
  await page.evaluate(`${SCENE}.bossEncounter.bossFires()`);
  expect((await fleetStates(page))[0]).toBe('exposed');
  await loseShips(page, 0);
  await stepGame(page, 16, 1);
  expect(await mark()).toBe(1);
  // Defeated: the mark goes, and the command ship drops its pods (#26's stand-in pair until #42).
  await debug(page, 'defeatBoss()');
  await stepGame(page, 16, 2);
  expect(await mark()).toBe(-1);
  expect(await debug(page, 'pods()')).toMatchObject({ phase: 'live', kinds: [...BOSS_DROPS.commandShip] });
});

test('the boss takes 1 HP from a charged round only: plain rounds and missiles do nothing', async ({ page }) => {
  await gotoGame(page);
  await enterBoss(page);
  const hpStart = await bossHp(page);
  // Down escort 2 (the left node) so a horizontal path from x=60 reaches the boss.
  await hitEscort(page, 2, 'p2');
  await hitEscort(page, 2, 'p1');
  await stepGame(page, 16, 1);
  expect(await page.evaluate(`${SCENE}.__debug.webBlocks(60, 370, 200, 370)`)).toBe(false);
  // Each shot straight right along y=370 into the boss; the missile is held on
  // that line (an arming run longer than the flight) so it reaches the boss.
  const shoot = (opts: string, afterFire = '') =>
    page.evaluate(`(() => { const r = ${SCENE}.rockets.fire('rocket-p1', 60, 370, 350, 0, 'p1', ${opts}); ${afterFire} })()`);
  // Spent ON the boss (~16 steps away), not at the screen edge (~50).
  const spentOnBoss = async () => {
    const spent = await stepUntil(page, `s.rockets.group.countActive(true) === 0`, 40);
    expect(spent.done).toBe(true);
    expect(spent.steps).toBeLessThan(25);
  };
  await shoot('{}');
  await spentOnBoss();
  expect(await bossHp(page)).toBe(hpStart);
  await shoot('{ missile: true, target: null }', "r.setData('armAt', 1e9);");
  await spentOnBoss();
  expect(await bossHp(page)).toBe(hpStart);
  await shoot('{ charged: true }');
  await spentOnBoss();
  expect(await bossHp(page)).toBe(hpStart - 1); // 1 HP per charged hit, not DAMAGE.charged
});

/** Fire a charged P1 round inward along the boss→escort line from just outside
 *  escort `i`, slow enough that the escort overlap lands before the round
 *  reaches the web's node (where its links end). Steps until the round is
 *  spent (≤80 steps) and reports what it did. */
const chargedAtEscort = (page: Page, i: number) =>
  page.evaluate((i) => {
    const w = window as any;
    const s = w.__game.scene.keys['Sandbox'];
    const e = s.bossEncounter.escorts[i].sprite;
    const b = s.bossEncounter.boss.sprite;
    const len = Math.hypot(e.x - b.x, e.y - b.y);
    const ux = (e.x - b.x) / len, uy = (e.y - b.y) / len;
    const r = s.rockets.fire('rocket-p1', e.x + ux * 30, e.y + uy * 30, -ux * 250, -uy * 250, 'p1', { charged: true });
    let steps = 0;
    for (; steps < 80 && r.active; steps++) w.__step();
    return { steps, locks: s.__debug.escortLocks()[i], escortsAlive: s.__debug.escortsAlive(), bossHp: s.__debug.bossHp() };
  }, i) as Promise<{ steps: number; locks: number; escortsAlive: number; bossHp: number }>;

test('a charged round that downs an escort carries on through the gap into the boss', async ({ page }) => {
  await gotoGame(page);
  await enterBoss(page);
  const hpStart = await bossHp(page);
  // Escort 2 already has P2's lock; a charged P1 round completes it.
  await hitEscort(page, 2, 'p2');
  expect((await escortLocks(page))[2]).toBe(2);
  const result = await chargedAtEscort(page, 2);
  expect(result.escortsAlive).toBe(3);
  expect(result.bossHp).toBe(hpStart - 1);
});

test('a charged round that only adds an escort lock stops there', async ({ page }) => {
  await gotoGame(page);
  await enterBoss(page);
  const hpStart = await bossHp(page);
  const result = await chargedAtEscort(page, 2);
  expect(result.locks).toBe(1); // P1's lock added, escort still up
  expect(result.steps).toBeLessThan(10); // spent on the escort, not flying on
  expect(result.bossHp).toBe(hpStart);
});

test('#53: an escort lock and a boss chip throw metal sparks; a duplicate lock, a plain round on the boss and the web show the blocked ✕', async ({ page }) => {
  await gotoGame(page);
  await enterBoss(page);

  // A first lock on escort 2 is a hit that counts: metal sparks.
  let before = await effects(page);
  expect((await chargedAtEscort(page, 2)).locks).toBe(1);
  let after = await effects(page);
  expect(effectsDelta(before, after)).toEqual({ ...NO_EFFECTS, metalChips: 1 });
  expect(after.lastChip!.kind).toBe('metal');
  // The same seat again is a duplicate lock: the ✕, no sparks.
  before = after;
  expect((await chargedAtEscort(page, 2)).locks).toBe(1);
  expect(effectsDelta(before, await effects(page))).toEqual({ ...NO_EFFECTS, blocked: 1 });

  // A plain round into the middle of a live web link: the web takes it, with the ✕.
  before = await effects(page);
  const webSpent = await page.evaluate(() => {
    const w = window as any;
    const s = w.__game.scene.keys['Sandbox'];
    const b = s.bossEncounter.boss.sprite;
    const l = s.__debug.webLinks().links[0];
    const mx = (l.ax + l.bx) / 2, my = (l.ay + l.by) / 2;
    const len = Math.hypot(mx - b.x, my - b.y);
    const ux = (mx - b.x) / len, uy = (my - b.y) / len;
    const r = s.rockets.fire('rocket-p1', mx + ux * 40, my + uy * 40, -ux * 250, -uy * 250, 'p1', {});
    let steps = 0;
    for (; steps < 40 && r.active; steps++) w.__step();
    return { steps, bossHp: s.__debug.bossHp() };
  });
  expect(webSpent.steps).toBeLessThan(15); // spent at the link, ~10 steps out
  expect(effectsDelta(before, await effects(page))).toEqual({ ...NO_EFFECTS, blocked: 1 });

  // Through a gap (escort 2 downed), a plain round on the boss is the ✕, and a
  // charged one chips it: metal sparks on its left rim, flung back left.
  await hitEscort(page, 2, 'p2');
  await stepGame(page, 16, 1);
  const hpStart = await bossHp(page);
  const shoot = async (opts: string) => {
    await page.evaluate(`void ${SCENE}.rockets.fire('rocket-p1', 60, 370, 350, 0, 'p1', ${opts})`);
    expect((await stepUntil(page, `s.rockets.group.countActive(true) === 0`, 40)).done).toBe(true);
  };
  before = await effects(page);
  await shoot('{}');
  expect(effectsDelta(before, await effects(page))).toEqual({ ...NO_EFFECTS, blocked: 1 });
  before = await effects(page);
  await shoot('{ charged: true }');
  after = await effects(page);
  expect(await bossHp(page)).toBe(hpStart - 1);
  expect(effectsDelta(before, after)).toEqual({ ...NO_EFFECTS, metalChips: 1 });
  expect(chipDir(after).x).toBeLessThan(-0.9);
  // The chip flashes the boss white, briefly (BOSS_LAYOUT.hitFlashMs, on the update clock).
  const tinted = () => page.evaluate(`${SCENE}.bossEncounter.boss.sprite.isTinted`) as Promise<boolean>;
  expect(await tinted()).toBe(true);
  await stepGame(page, 16, Math.ceil(BOSS_LAYOUT.hitFlashMs / 16) + 1);
  expect(await tinted()).toBe(false);
});

test('#53: a detonator blast that gives an escort a lock throws metal sparks; one on a lock that seat already has shows the ✕', async ({ page }) => {
  await gotoGame(page);
  await enterBoss(page);
  // A P2 bomb blown up right on escort 0 (the others are out of its reach).
  const blastOnEscort0 = () =>
    page.evaluate(`(() => { const e = ${SCENE}.bossEncounter.escorts[0].sprite; ${SCENE}.detonate(${SCENE}.rockets.fire('rocket-p2', e.x, e.y, 0, 0, 'p2', { bomb: true })); })()`);
  let before = await effects(page);
  await blastOnEscort0();
  expect((await escortLocks(page))[0]).toBe(2);
  const after = await effects(page);
  expect(effectsDelta(before, after)).toEqual({ ...NO_EFFECTS, booms: 1, metalChips: 1 }); // the bomb's own boom, plus the lock's sparks
  expect(after.lastChip!.kind).toBe('metal');
  before = after;
  await blastOnEscort0();
  expect((await escortLocks(page))[0]).toBe(2);
  expect(effectsDelta(before, await effects(page))).toEqual({ ...NO_EFFECTS, booms: 1, blocked: 1 });
});

test('boss shield web blocks rockets at the drawn edge', async ({ page }) => {
  await gotoGame(page);

  // A link stops a rocket exactly when the drawn rocket touches the drawn
  // stroke (#8): centre distance <= reach = the rocket's half-extent across the
  // link + web width / 2. The 8x14 rocket reaches 7 nose-on (long axis along
  // the link normal) but only 4 side-on (long axis along the link). Each group
  // fields real rockets on BOTH sides of all four links, rotated nose-on or
  // side-on to that link, and runs ONE real frame; the scene's own global web
  // check (endWhere -> BossEncounter.blocksRocket -> ShieldWeb.blocks) must
  // spend exactly the probes marked blocked:
  //  - clear / touch: stationary nose-on, 0.5 outside / inside reach. Both
  //    sides of every diagonal link means some probe sits where a mis-anchored
  //    sweep would point into the link.
  //  - side-clear / side-touch: the same, side-on.
  //  - cross: nose-on, starts 5 outside reach and flies straight through the
  //    link in one 16ms step (30 units), ending outside reach on the far side,
  //    so only a sweep over this frame's motion can catch it.
  //  - graze: side-on, flies 20 units parallel to the link 0.5 outside reach;
  //    the sweep must not widen the reach.
  // Links are re-read before each group's frame; one frame turns the web ~0.3
  // deg, moving a probe's distance to its link by <= ~0.11 (graze, 10 units
  // off-midpoint): under the 0.5 margins.
  await enterBoss(page);
  expect(await bossPhase(page)).toBe('charging');

  const probe = await page.evaluate(() => {
    const w = window as any;
    const s = w.__game.scene.keys['Sandbox'];
    const activeBefore = s.rockets.group.countActive(true);
    const wrong: string[] = [];
    let linkCount = 0;
    // off: centre offset beyond reach; along: offset along the link; vn: speed
    // toward the link, vt: speed along it (px/s).
    const groups = [
      { label: 'clear', facing: 'nose', blocked: false, off: 0.5, along: 0, vn: 0, vt: 0 },
      { label: 'touch', facing: 'nose', blocked: true, off: -0.5, along: 0, vn: 0, vt: 0 },
      { label: 'side-clear', facing: 'side', blocked: false, off: 0.5, along: 0, vn: 0, vt: 0 },
      { label: 'side-touch', facing: 'side', blocked: true, off: -0.5, along: 0, vn: 0, vt: 0 },
      { label: 'cross', facing: 'nose', blocked: true, off: 5, along: 0, vn: 1875, vt: 0 },
      { label: 'graze', facing: 'side', blocked: false, off: 0.5, along: -10, vn: 0, vt: 1250 },
    ];
    for (const g of groups) {
      // Re-read every group: each group's frame turns the web a little more.
      const { width, links } = s.__debug.webLinks();
      linkCount = links.length;
      const probes: { name: string; r: any }[] = [];
      for (const [i, l] of links.entries()) {
        const len = Math.hypot(l.bx - l.ax, l.by - l.ay);
        const tx = (l.bx - l.ax) / len, ty = (l.by - l.ay) / len;
        const nx = -ty, ny = tx;
        const mx = (l.ax + l.bx) / 2, my = (l.ay + l.by) / 2;
        for (const side of [1, -1]) {
          const r = s.rockets.fire('rocket-p1', mx, my, 0, 0);
          // The texture's long axis is local +y, which a rotation θ points
          // along (-sin θ, cos θ): aim it along the normal (nose) or link (side).
          const [ax, ay] = g.facing === 'nose' ? [nx, ny] : [tx, ty];
          r.setRotation(Math.atan2(-ax, ay));
          const half = (g.facing === 'nose' ? r.displayHeight : r.displayWidth) / 2;
          const d = half + width / 2 + g.off;
          r.body.reset(mx + side * nx * d + tx * g.along, my + side * ny * d + ty * g.along);
          r.body.setVelocity(-side * nx * g.vn + tx * g.vt, -side * ny * g.vn + ty * g.vt);
          probes.push({ name: `link ${i} side ${side > 0 ? '+' : '-'} ${g.label}`, r });
        }
      }
      w.__step(1, 16);
      for (const { name, r } of probes) {
        const blocked = !r.active;
        if (blocked !== g.blocked) wrong.push(`${name}: blocked=${blocked}`);
        if (r.active) s.rockets.recycle(r);
      }
    }
    return { links: linkCount, wrong, activeBefore, activeAfter: s.rockets.group.countActive(true) };
  });
  expect(probe.links).toBe(4);
  expect(probe.wrong).toEqual([]);
  expect(probe.activeAfter).toBe(probe.activeBefore); // probes never leak into later play
});

test('?boss shortcut boots into the fight', async ({ page }) => {
  // A fresh load with ?boss must boot straight into the boss fight (phase
  // 'charging'), skipping waves 1-5: the command ship is wave 6.
  await gotoGame(page, '?boss');
  await page.waitForFunction(
    () => (window as any).__game?.scene.keys['Sandbox']?.__debug?.bossPhase?.() === 'charging',
    undefined,
    { timeout: 10_000 }
  );
  expect(await bossPhase(page)).toBe('charging');
  expect(await page.evaluate(`${SCENE}.__debug.wave()`)).toBe(6);
});
