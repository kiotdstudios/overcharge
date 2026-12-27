// Saved tile meaning is independent of artwork, rotation and palette pack.
export function tileIsSolid(value) { return value === 1 || value >= 10; }
export function tileSupportsStanding(value) { return value === 2 || tileIsSolid(value); }
// Walkable stair flight (level.stairs): the walk line is the diagonal of the
// decoration box, rising to the right unless the art is flipped.
export function stairSurfaceY(stair, x) {
  const t = Math.max(0, Math.min(1, (x - stair.x) / stair.w));
  return stair.rises > 0 ? stair.y + stair.h * (1 - t) : stair.y + stair.h * t;
}
export function tileAllowsLanding(value, previousFeet, surfaceY, dropThrough = false) {
  return tileIsSolid(value) || (value === 2 && !dropThrough && previousFeet <= surfaceY + 8);
}
