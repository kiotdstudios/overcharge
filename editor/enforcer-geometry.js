// Builder-side copy of the Enforcer's box and art anchor (spec enforcer-unit,
// Req 11.5, 11.6). The source of truth is ENFORCER in src_scroll/enforcer.js.
// The editor cannot import that module: it pulls in src_scroll/electricity.js,
// which creates Image objects at module load, and selection.js / tools.js are
// imported by many Node suites in _dev/ that do not stub Image. So the numbers
// are duplicated here, and _dev/enforcer_builder.mjs (task 9.6) must assert that
// every field below equals the same field of ENFORCER.
export const ENFORCER_GEOMETRY = Object.freeze({
  W: 30, H: 46,             // collision box; JSON stores only x,y (top-left)
  DRAW_SIZE: 104,           // px square the 128 art is drawn into
  FEET_ANCHOR: 126 / 128,   // fraction of DRAW_SIZE from the art top to his feet
  ART_OFFSET_X: -2,         // facing-relative px from the box centre to the art centre
  IDLE_FRAME: 'assets/sprites/enforcer/idle/frame_000.png',
});

// Same rule as normaliseFacing in src_scroll/enforcer.js: any negative number
// (or numeric string) is west (-1), everything else is east (+1).
export function enforcerFacing(v) {
  return Number(v) < 0 ? -1 : 1;
}

// The level-JSON entry the "+ Enforcer" spawn button places (Req 11.3, 11.10).
// main.js _doSpawn passes its own grid snap and ground search, so the object
// built here is exactly what the Builder writes, and the suite can test it
// without a DOM. groundAt(worldX, worldY, objH) returns the top y that puts a
// box of height objH on the floor below the click.
export function enforcerSpawnObject(wx, wy, snapGrid, groundAt) {
  const { W, H } = ENFORCER_GEOMETRY;
  const px = snapGrid(wx), py = groundAt(wx, wy, H);
  return { type: 'enforcer', x: px, y: py, patrolLeft: px - 64, patrolRight: px + 64 + W, speed: 45, facing: 1 };
}
