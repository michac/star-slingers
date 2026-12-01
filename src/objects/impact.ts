/**
 * Where a hit lands on a round target, for the hit burst and the blocked ✕
 * (#53): a point on the target's rim and the outward surface normal there
 * (degrees, Phaser's y-down convention), so debris leaves the struck face.
 */

export interface Impact {
  x: number;
  y: number;
  angleDeg: number;
}

/** The rim point facing (fx, fy), and its outward normal: a blast centre's
 *  side of the target, or the fallback for a shot whose line misses the
 *  circle. A point at the centre faces left (the way the fleet is). */
export function impactFacing(cx: number, cy: number, r: number, fx: number, fy: number): Impact {
  const a = fx === cx && fy === cy ? Math.PI : Math.atan2(fy - cy, fx - cx);
  return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, angleDeg: (a * 180) / Math.PI };
}

/** Where a shot at (px, py) moving along (vx, vy) entered a target of radius
 *  r centred on (cx, cy): the first point where its line meets the circle,
 *  traced back along its path (the overlap fires once the shot is already
 *  inside). A glancing shot whose line misses the circle (Arcade's bodies
 *  overlap a little wider) takes the rim point nearest the shot. */
export function impactFromShot(cx: number, cy: number, r: number, px: number, py: number, vx: number, vy: number): Impact {
  const len = Math.hypot(vx, vy);
  if (len === 0) return impactFacing(cx, cy, r, px, py);
  const ux = vx / len;
  const uy = vy / len;
  // |p + t·u − c|² = r²  →  t² + 2bt + c = 0
  const dx = px - cx;
  const dy = py - cy;
  const b = dx * ux + dy * uy;
  const c = dx * dx + dy * dy - r * r;
  const disc = b * b - c;
  if (disc < 0) return impactFacing(cx, cy, r, px, py);
  const t = -b - Math.sqrt(disc); // the entry (the smaller root)
  const x = px + t * ux;
  const y = py + t * uy;
  return { x, y, angleDeg: (Math.atan2(y - cy, x - cx) * 180) / Math.PI };
}
