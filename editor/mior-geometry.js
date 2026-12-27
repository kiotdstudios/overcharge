// Builder copy of the MIOR roster geometry (order 2026-12-27: "make sure all new assets and
// enemies are in the builder"). Source of truth: MIOR_SPECS (box w/h, drawn height, speed) and
// MIOR_SPRITES (art kind, canvas, anchor, opaque box) in src_scroll/mior-enemies.js.
// The editor cannot import that module: it pulls in src_scroll/electricity.js, which builds
// Image objects at load, and selection.js / tools.js run in Node suites that do not stub
// Image. _dev/mior_builder.mjs asserts every field here equals the runtime's.
export const MIOR_GEOMETRY = Object.freeze({
  "security-grunt": Object.freeze({W: 22, H: 40, HEIGHT: 64, KIND: "ground", CANVAS: 128, AX: 44, AY: 125, BB: [25,22,82,125], SPEED: 52, LABEL: "GRUNT"}),
  "riot-guard": Object.freeze({W: 26, H: 40, HEIGHT: 64, KIND: "ground", CANVAS: 128, AX: 72.5, AY: 125, BB: [44,34,92,124], SPEED: 46, LABEL: "RIOT GUARD"}),
  "sniper": Object.freeze({W: 22, H: 42, HEIGHT: 68, KIND: "ground", CANVAS: 128, AX: 39.5, AY: 125, BB: [3,7,105,125], SPEED: 34, LABEL: "SNIPER"}),
  "tech-specialist": Object.freeze({W: 22, H: 40, HEIGHT: 64, KIND: "ground", CANVAS: 128, AX: 52.5, AY: 125, BB: [26,15,92,125], SPEED: 48, LABEL: "TECH"}),
  "scout-drone": Object.freeze({W: 26, H: 20, HEIGHT: 34, KIND: "air", CANVAS: 128, AX: 63.5, AY: 63, BB: [26,24,101,103], SPEED: 70, LABEL: "SCOUT DRONE"}),
  "combat-drone": Object.freeze({W: 30, H: 24, HEIGHT: 42, KIND: "air", CANVAS: 128, AX: 65, AY: 66, BB: [27,30,103,103], SPEED: 110, LABEL: "COMBAT DRONE"}),
  "assault-drone": Object.freeze({W: 36, H: 30, HEIGHT: 54, KIND: "air", CANVAS: 128, AX: 62.5, AY: 64, BB: [36,32,89,97], SPEED: 60, LABEL: "ASSAULT DRONE"}),
  "turret": Object.freeze({W: 36, H: 36, HEIGHT: 56, KIND: "static", CANVAS: 128, AX: 62.5, AY: 74, BB: [8,24,117,124], SPEED: 0, LABEL: "TURRET"}),
  "laser-turret": Object.freeze({W: 36, H: 36, HEIGHT: 56, KIND: "static", CANVAS: 128, AX: 63, AY: 73, BB: [3,23,123,124], SPEED: 0, LABEL: "LASER TURRET"}),
  "power-suit": Object.freeze({W: 40, H: 56, HEIGHT: 88, KIND: "ground", CANVAS: 128, AX: 53, AY: 126, BB: [33,14,96,125], SPEED: 54, LABEL: "POWER SUIT"}),
  "shock-unit": Object.freeze({W: 26, H: 42, HEIGHT: 66, KIND: "ground", CANVAS: 128, AX: 62, AY: 124, BB: [32,31,99,123], SPEED: 62, LABEL: "SHOCK UNIT"}),
  "pulse-unit": Object.freeze({W: 26, H: 24, HEIGHT: 40, KIND: "air", CANVAS: 128, AX: 66, AY: 62, BB: [42,27,90,98], SPEED: 64, LABEL: "PULSE UNIT"}),
  "boss": Object.freeze({W: 72, H: 104, HEIGHT: 152, KIND: "ground", CANVAS: 192, AX: 84.5, AY: 189, BB: [26,59,164,188], SPEED: 40, LABEL: "MIOR BOSS"}),
});
export const MIOR_EDITOR_TYPES = Object.freeze(Object.keys(MIOR_GEOMETRY));
export function isMiorEditorType(type) { return Object.prototype.hasOwnProperty.call(MIOR_GEOMETRY, type); }
export function miorIdleFrame(type) { return `assets/sprites/mior/${type}/idle/frame_000.png`; }

// Same scale and anchor as MiorEnemy: the opaque art is drawn HEIGHT px tall. Ground units
// stand on the art's anchor pixel, air units are centred on it, static units sit on the
// bottom of their opaque box. Returns the world point the anchor goes to, the anchor pixel,
// the scale and the square draw size, for a box at (x, y).
export function miorDrawPlacement(type, x, y) {
  const g = MIOR_GEOMETRY[type];
  const s = g.HEIGHT / (g.BB[3] - g.BB[1] + 1), cx = x + g.W / 2;
  if (g.KIND === 'air') return { wx: cx, wy: y + g.H / 2, ax: g.AX, ay: g.AY, s, size: g.CANVAS * s };
  if (g.KIND === 'static') return { wx: cx, wy: y + g.H, ax: g.AX, ay: g.BB[3] + 1, s, size: g.CANVAS * s };
  return { wx: cx, wy: y + g.H, ax: g.AX, ay: g.AY, s, size: g.CANVAS * s };
}

// The level-JSON entry a MIOR palette click places, the same shape level1_mior uses.
// Ground and static units stand on the floor below the click; air units hover on the grid.
// Turrets do not move, so their patrol range is their own box.
export function miorSpawnObject(type, wx, wy, snapGrid, groundAt) {
  const g = MIOR_GEOMETRY[type];
  const x = snapGrid(wx), y = g.KIND === 'air' ? snapGrid(wy) : groundAt(wx, wy, g.H);
  const reach = g.KIND === 'static' ? 0 : 96;
  return { type, x, y, patrolLeft: x - reach, patrolRight: x + g.W + reach, facing: 1 };
}
