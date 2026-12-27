// Builder copy of src_scroll/elite-operative.js ELITE geometry.
export const ELITE_GEOMETRY = Object.freeze({
  W: 24, H: 36, DRAW_SIZE: 84, FEET_ANCHOR: 120 / 128,
  IDLE_FRAME: 'assets/sprites/elite-operative/idle/frame_000.png',
});
export function eliteSpawnObject(wx, wy, snapGrid, groundAt) {
  const { W, H } = ELITE_GEOMETRY;
  const x = snapGrid(wx), y = groundAt(wx, wy, H);
  return { type: 'elite-operative', x, y, patrolLeft: x - 96,
    patrolRight: x + 96 + W, speed: 68, facing: 1 };
}
