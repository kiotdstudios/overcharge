// OVERCHARGE LAB — a playable animation sandbox.
//
// WHY THIS EXISTS: Hero Lab previews frames. It cannot show whether idle→walk→run
// reads correctly while actually moving, whether the jump pose matches the real arc,
// or whether a one-shot attack corrupts movement state on the way out. This page puts
// the same animator under a controllable body so those transitions can be judged.
//
// ISOLATION (ORCHA order §3): this file and overcharge-lab.html are the only new code.
// `hero-sprites.js`, `hero-render.js` and `constants.js` are imported READ-ONLY and are
// not modified. Nothing in the live game imports this page. Deleting both files is a
// complete removal with no other edits required.
//
// Physics constants come from the production `constants.js` ON PURPOSE: a sandbox tuned
// to different numbers would validate animations against a jump the game does not have.
// RUN_MULT is lab-local because production has no run state yet.

// Versioned so a browser holding the pre-v6 copies cannot keep serving them —
// the lab page itself is versioned in overcharge-lab.html, but its imports were
// not, and these two files changed shape (packs, anchors, fall/land).
import { PlayerSprites, HERO_STATES, HERO_PACKS, DEFAULT_PACK, isStandIn } from '../src_scroll/hero-sprites.js?v=10';
import { drawHeroFrame } from '../src_scroll/hero-render.js?v=10';
import { GRAVITY, JUMP_FORCE, PLAYER_SPEED, PLAYER_W, PLAYER_H, TILE } from '../src_scroll/constants.js';
// THE REAL INPUT MODULE, not a reimplementation. Chief: "i need this to have the real
// actual game controls". The original build followed the order's control table (A/D,
// Space to jump) which CONTRADICTS the shipped game — Space is CHARGE and jump is W or
// ArrowUp. Hand-rolled key handling is how that drift happened, so the lab now shares
// production's `Input` exactly: same key codes, same held/pressed edge semantics.
import * as Input from '../src_scroll/input.js';
// Deco animation playback is the SAME stateless module production uses for animated
// decorations — reused read-only here so a placed vending machine or neon sign plays
// its real powered/absorbing/drained cycle, not a frozen frame 0.
import { loadDecoAnimations, animationFor, framesFor, phaseFor, frameAt } from '../src_scroll/deco-anim.js';

const RUN_MULT   = 2.1;    // lab-only: production has no run state to match
const HERO_DRAW  = 80;     // game-scale display, same as Hero Lab's 80px preview
const COYOTE     = 0.10;   // lab-only convenience so jump tests are not frame-perfect
const JUMP_BUF   = 0.12;
const HURT_TIME  = 0.45;
// ── Ledge grab, LAB ONLY ─────────────────────────────────────────────────────
// Chief asked for the ledge mechanic in the lab. `ledge-climb` art exists (8 frames,
// 10fps, non-looping) and production has NO mechanic for it — the lab is where that gets
// prototyped before anything is proposed for the game. Nothing here is wired into
// production; `hero-sprites.js` already accepts `status.traversal`, which is the only
// hook used.
const LEDGE_REACH = 10;    // px in front of the body that counts as touching a wall

// WHERE THE BODY HANGS, derived from the art instead of guessed.
//
// Chief: "either the animation needs to be different or this climbing mechanic needs to be
// improved." The animation was fine; the placement was wrong. `drawHeroFrame` anchors on
// the FEET and scales the whole 512px canvas, and ledge-climb frame 0 has its content top
// (the raised hands) at source row 69. So the hands land
//   HERO_DRAW * (496 - 69) / 512 = 66.7px
// above the feet. The first version hung the body with its head 6px BELOW the lip, which
// put the hands 42.7px ABOVE it — the character reached into empty air a tile and a third
// over the ledge, which is exactly what it looked like.
//
// Hanging correctly means HANDS ON THE LIP and the body below it.
// Measured PER PACK, because the two packs have different canvases and
// different hang frames. Both land in the same place to within half a pixel,
// which is the check that v6's regenerated climb matches v3's geometry:
//   hero-v3  (496 - 69) / 512  -> 66.72px above the feet
//   hero-v6  (126 - 20) / 128  -> 66.25px above the feet
//   hero-v7  (124 - 18) / 128  -> 66.25px above the feet  (measured 2026-12-24 the same way:
//            ledge-climb east and west frame_000 content top = row 18; _kiro_tools/measure_v7.mjs)
// HAND_ABOVE_FEET and LEDGE_HANG_Y are derived below, once the pack is known.
// _dev/hero_pack.mjs checks this table.
const LEDGE_FRAME0_TOP = { 'hero-v3': 69, 'hero-v6': 20, 'hero-v7': 18 };
// An attack must LATCH, not be read from the held key. A quick tap fires keydown and
// keyup inside one frame, so clearing the flag on keyup meant the animator never saw a
// rising edge and the strike silently never played. Caught by the smoke test tapping J.
const ATTACK_LATCH = 0.12;

// ── Test room ────────────────────────────────────────────────────────────────
// 30 x 17 tiles at 32px = 960 x 544, matching the 16:9 canvas closely enough that
// nothing is cropped. Deliberately NOT loaded from level JSON (order §6): the lab
// must not acquire a dependency on Builder-authored content.
//
//   '#' solid   '.' empty
// Requirements met: a long flat baseline for sustained walk/run, a low platform for
// jump and landing inspection, and a safe drop so fall→landing can be watched.
const ROOM = [
  '..............................',
  '..............................',
  '..............................',
  '..............................',
  '..............................',
  '..............................',
  '.....................####.....',   // high ledge — the safe drop is off its left edge
  '.....................#..#.....',
  '..........####.......#..#.....',   // low platform — jump/landing AND the ledge-grab
  '..............................',   // test: its left lip at col 10 is catchable, which
  '......................#.......',   // keeps the corridor clear. An earlier version added
  '......................#.......',   // a 5-tall wall here and it blocked the whole level.
  '####################....######',   // flat baseline, with a gap to fall into
  '####################....######',
  '####################....######',
  '####################....######',
  '##############################',
];
const COLS = ROOM[0].length, ROWS = ROOM.length;

// MUTABLE copy of the ASCII map. Chief: "this doesnt let me out of the hole if i fall in
// and i keep having to reset so i wanna be able to do some quick edits". The room needs to
// be editable at runtime, so the strings above are the pristine template and this grid is
// what collision and rendering actually read.
//
// IN MEMORY ONLY. Nothing here can reach a level file — the lab has no save path and never
// imports the editor's persistence layer. Reload restores the template.
let grid = null;
function restoreRoom() {
  grid = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (ROOM[r][c] === '#') grid[r*COLS + c] = 1;
}
restoreRoom();

// Out of bounds: solid at the sides and ceiling so the player cannot leave the room, open
// below so a fall still reads as a fall.
const solidAt = (c, r) => (c < 0 || c >= COLS || r < 0) ? true
                        : (r >= ROWS) ? false
                        : grid[r*COLS + c] === 1;
const setTile = (c, r, v) => {
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
  if (grid[r*COLS + c] === v) return false;
  grid[r*COLS + c] = v;
  markDirty();            // the level list shows * so an unsaved edit is never invisible
  return true;
};
// Defined before the level system exists during module init, so keep it indirect.
let markDirty = () => {};

const SPAWN = { x: 3 * TILE, y: 11 * TILE };

// ── State ────────────────────────────────────────────────────────────────────
// WHICH SPRITE PACK. Chief asked which sheets the lab is showing, and the answer is worth
// stating in code because four generations now exist:
//
//   assets/sprites/hero-v7/        28 clips, own frame counts <- DEFAULT here (= the game's DEFAULT_PACK)
//   assets/sprites/hero-v6/        16 states, 16 frames each <- opt-in with ?pack=v6, tactical
//   assets/sprites/hero-v3/        16 states, 8 frames each  <- opt-in with ?pack=v3
//   assets/sprites/hero-gait-v4/   revised walk + run only   <- opt-in with ?gait=4 (v3 only)
//   assets/sprites/walking|running|jumping|idle_2.0   <- what the GAME still renders,
//                                                        through src_scroll/sprites.js
//
// The lab STILL does not show the same character the game draws — that migration has not
// shipped. hero-v6 is hero-v3's character restyled tactical with a teal chest emblem,
// generated at hero-v3's TRUE 128px resolution (v3 is the same art upscaled 4x), so the
// smaller canvas costs no detail.
// The pack is switchable LIVE from the Sprite pack panel (Chief: "make a toggle
// between hero v3 and v6"). No reload, so position, zoom, placed props and unsaved
// tile edits all survive the switch. Everything below that depends on the pack
// is reassigned together inside setPack(), and nothing else may cache it.
//
// Choice order: ?pack=v3|v6|v7 in the URL, then the last choice saved in this
// browser, then the game's DEFAULT_PACK (hero-v7 since 2026-12-24, so the lab opens on the
// hero the game draws). ?gait=4 only ever replaced v3's walk/run, so it implies v3.
const qs = new URLSearchParams(location.search);
const useGait4 = qs.get('gait') === '4';
const PACK_KEY = 'overcharge.lab.pack';
const LAB_PACKS = ['hero-v7', 'hero-v6', 'hero-v3'];   // V cycles in this order
function initialPack() {
  if (useGait4) return 'hero-v3';
  const q = qs.get('pack');
  for (const p of LAB_PACKS) if (q === p || q === p.replace('hero-', '')) return p;
  try { const saved = localStorage.getItem(PACK_KEY); if (HERO_PACKS[saved] && LEDGE_FRAME0_TOP[saved] !== undefined) return saved; } catch {}
  return LEDGE_FRAME0_TOP[DEFAULT_PACK] !== undefined ? DEFAULT_PACK : 'hero-v6';
}
let HERO_PACK, sprite, PACK_SPEC, FOOT_ANCHOR, HAND_ABOVE_FEET, LEDGE_HANG_Y;
function buildPack(pack) {
  HERO_PACK = pack;
  sprite = new PlayerSprites({
    pack,
    gaitRoot: useGait4 && pack === 'hero-v3' ? 'assets/sprites/hero-gait-v4' : null,
  });
  // Geometry from the pack's own numbers, so switching cannot move the character.
  PACK_SPEC       = HERO_PACKS[pack];
  FOOT_ANCHOR     = PACK_SPEC.footAnchor / PACK_SPEC.cell;
  HAND_ABOVE_FEET = HERO_DRAW * (PACK_SPEC.footAnchor - LEDGE_FRAME0_TOP[pack]) / PACK_SPEC.cell;
  LEDGE_HANG_Y    = HAND_ABOVE_FEET - PLAYER_H;   // body top, relative to the lip
}
buildPack(initialPack());
const canvas = document.getElementById('lab');
const ctx    = canvas.getContext('2d');

const p = {
  x: SPAWN.x, y: SPAWN.y, vx: 0, vy: 0,
  grounded: false, facingRight: true,
  coyote: 0, jumpBuf: 0, hurtT: 0,
  absorbing: false, discharging: false,
  attackT: 0, projectile: false,
  ledge: null,        // { c, r, dir } while hanging or climbing
  climbing: false,    // the clip is playing; on its last frame the player lands on top
};
// PRODUCTION KEY MAP, read straight off player.js:
//   move    heldAny ArrowLeft/KeyA  ·  ArrowRight/KeyD
//   jump    pressedAny ArrowUp/KeyW          <- NOT Space
//   run     heldAny ShiftLeft/ShiftRight
//   drop    pressedAny ArrowDown/KeyS when grounded
//   absorb  held KeyE
//   charge  held Space                        <- shows the discharge animation
//   melee   pressed KeyK
//   bolt    pressed KeyL
//   reset   KeyR
// KeyH is LAB-ONLY: nothing damages the player here, so hurt would never play.
const LEFT = ['ArrowLeft','KeyA'], RIGHT = ['ArrowRight','KeyD'], JUMP = ['ArrowUp','KeyW'];
let showHitbox = false;     // B toggles it; off so nothing overlays the character
let override = null;        // forced state name, or null for gameplay
let playing  = true;        // override playback
let lastT    = null;
let fps      = 0, fpsAcc = 0, fpsFrames = 0;
let clockSec = 0;           // seconds elapsed, for placed-prop/enemy animation timing

// ── Camera (lab-only, no production equivalent) ───────────────────────────────────
// Production scrolls a fixed-scale viewport (camera.js). The lab instead zooms around
// the player so a frame-by-frame pose or a placed prop can be inspected up close
// without the hero shrinking to nothing on a 960x540 canvas.
const ZOOM_MIN = 0.5, ZOOM_MAX = 3, ZOOM_STEP = 0.15;
let zoom = 1;
function setZoom(z) { zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z)); syncZoomLabel(); }
// Per axis: if the whole room fits on screen, CENTRE THE ROOM. Otherwise follow the
// player, clamped so the room edge never pulls in past the canvas edge.
// Chief: "this player window needs to be centered". Centring purely on the player
// slid a zoomed-out room off to one side with a void beside it.
function axisOrigin(view, world, focus) {
  const span = world * zoom;
  if (span <= view) return (view - span) / 2;
  const o = view / 2 - focus * zoom;
  return Math.min(0, Math.max(view - span, o));
}
function cameraOrigin() {
  const cx = p.x + PLAYER_W / 2, cy = p.y + PLAYER_H / 2;
  return {
    ox: axisOrigin(canvas.width,  COLS * TILE, cx),
    oy: axisOrigin(canvas.height, ROWS * TILE, cy),
  };
}
// Screen (client px) -> world. Shared by tile-edit painting and prop placement so both
// agree with what is actually drawn, instead of assuming a 1:1 canvas-to-world mapping
// that only held true at zoom === 1.
function screenToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const sx = (clientX - rect.left) * (canvas.width / rect.width);
  const sy = (clientY - rect.top) * (canvas.height / rect.height);
  const { ox, oy } = cameraOrigin();
  return { x: (sx - ox) / zoom, y: (sy - oy) / zoom };
}

// ── Placement (lab-only) ─────────────────────────────────────────────
// Drop live instances of anything in ASSET_MANIFEST.json that actually animates, so a
// prop or enemy can be judged in motion next to the hero instead of as a static
// Hero-Lab-style frame. Pulled from the manifest, not hand-listed, so a new animated
// asset shows up here with no code change — same philosophy as deco-anim.js.
let placeable = { props: [], enemies: [] };   // filled by loadPlaceables()
let armed     = null;                          // placeable entry currently armed to drop
const placed  = [];                            // { kind:'prop'|'enemy', asset, x, y }
const droneFrameCache = new Map();             // type -> Image[8], loaded once, shared

function droneFrames(type) {
  if (!droneFrameCache.has(type)) {
    const tpl = `../assets/sprites/city-drones/${type}/frame_`;
    droneFrameCache.set(type, Array.from({ length: 8 }, (_, i) => {
      const img = new Image();
      img.src = `${tpl}${String(i).padStart(3, '0')}.png`;
      return img;
    }));
  }
  return droneFrameCache.get(type);
}

async function loadPlaceables() {
  await loadDecoAnimations('../assets/ASSET_MANIFEST.json');
  try {
    const res = await fetch('../assets/ASSET_MANIFEST.json', { cache: 'no-store' });
    const raw = await res.json();
    const list = raw.assets || [];
    // Prop branch: anything with >1 real frame, driven by deco-anim.js exactly as
    // production decorations are — same frameAt(), same per-instance phase offset.
    placeable.props = list.filter(a => (Number(a.frame_count) || 1) > 1 && a.category !== 'enemy');
    // Enemy branch: city-drones.js hand-loads these 8 frames per type outside the
    // manifest's frame_count (left at 1 there for placement-palette reasons — see
    // each entry's notes). Same source files, idle-cycled here since the lab has no
    // level/AI to drive them for real.
    placeable.enemies = list.filter(a => a.category === 'enemy' && (a.tags || []).includes('drone'));
  } catch (err) {
    console.warn('[overcharge-lab] placement palette unavailable:', err.message);
  }
  buildPlacementPanel();
}

function reset() {
  Object.assign(p, {
    x: SPAWN.x, y: SPAWN.y, vx: 0, vy: 0, grounded: false, facingRight: true,
    coyote: 0, jumpBuf: 0, hurtT: 0,
    absorbing: false, discharging: false, attackT: 0, projectile: false,
    ledge: null, climbing: false,
  });
}

// ── Input ────────────────────────────────────────────────────────────────────
// The production Input module already owns keydown/keyup, arrow-scroll prevention and
// the clear-on-blur that stops a stuck sprint. Nothing to add here except preventing
// the page scrolling on the keys it does not already guard.
// Guarded so the module can be IMPORTED outside a browser. `_dev/module_parse.mjs`
// imports every module in Node to prove none of them is syntactically dead, and a
// bare top-level addEventListener throws there. hero-lab.js has the same problem for
// the same reason; no need to add a third.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', e => {
    if (['INPUT','SELECT','TEXTAREA','BUTTON'].includes(e.target.tagName)) return;
    if (['KeyW','KeyA','KeyS','KeyD','KeyE','KeyK','KeyL','KeyH','KeyR','KeyB'].includes(e.code)) e.preventDefault();
  }, { passive: false });
}

// One-shots are read as EDGES from Input.pressed() inside step(), not latched here.
// The previous build latched them on its own keydown handler, which is what let a tap
// get lost. Input's two-frame snapshot makes the edge survive to exactly one step().

// ── Collision ────────────────────────────────────────────────────────────────
// Axis-separated AABB against the tile grid. Simple on purpose (order §6) — this is
// not production collision and must never be mistaken for it.
function hits(x, y) {
  const c0 = Math.floor(x / TILE), c1 = Math.floor((x + PLAYER_W - 1) / TILE);
  const r0 = Math.floor(y / TILE), r1 = Math.floor((y + PLAYER_H - 1) / TILE);
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) if (solidAt(c, r)) return true;
  return false;
}

function moveAxis(dx, dy) {
  if (dx) {
    const nx = p.x + dx;
    if (!hits(nx, p.y)) p.x = nx;
    else { p.vx = 0; const step = Math.sign(dx); while (!hits(p.x + step, p.y)) p.x += step; }
  }
  if (dy) {
    const ny = p.y + dy;
    if (!hits(p.x, ny)) { p.y = ny; p.grounded = false; }
    else {
      const step = Math.sign(dy);
      while (!hits(p.x, p.y + step)) p.y += step;
      if (dy > 0) p.grounded = true;
      p.vy = 0;
    }
  }
}

// ── Simulation ───────────────────────────────────────────────────────────────
// Is there a grabbable lip in front of the player's head?
// A ledge is a solid tile whose own top is OPEN — so the player's hands can clear it.
// Searching a 2-row band around head height keeps the grab from being frame-perfect,
// which is the difference between a mechanic that feels good and one that feels broken.
function findLedge(facing) {
  const frontX = facing > 0 ? p.x + PLAYER_W + LEDGE_REACH - 1 : p.x - LEDGE_REACH;
  const c = Math.floor(frontX / TILE);

  // THE FLOOR IS NOT A LEDGE, and this took two attempts to get right.
  //
  // Every floor tile is "solid with an open top", so the first version grabbed the ground
  // on the way down from any jump. Excluding the player's own column was not enough
  // either: the floor is CONTINUOUS, so the column beside the player is floor too — the
  // player jumped at x=160, faced west, and hung off the baseline one tile to its left.
  //
  // The rule that actually separates the two cases: if there is ground under your feet you
  // are LANDING, not hanging. A real ledge grab happens over empty space.
  const colL = Math.floor(p.x / TILE);
  const colR = Math.floor((p.x + PLAYER_W - 1) / TILE);
  if (c >= colL && c <= colR) return null;                 // directly beneath = ground
  const feetRow = Math.floor((p.y + PLAYER_H) / TILE);
  if (solidAt(colL, feetRow) || solidAt(colR, feetRow)) return null;   // about to land

  const headRow = Math.floor(p.y / TILE);
  for (const r of [headRow, headRow + 1]) {
    if (!solidAt(c, r)) continue;        // need a wall face here
    if (solidAt(c, r - 1)) continue;     // ...whose top is open, or it is not a lip
    // The body must STRADDLE the lip: feet below it, head at or above it. Anything else is
    // either standing on top or nowhere near.
    if (p.y + PLAYER_H <= r * TILE) continue;
    if (p.y > r * TILE + TILE) continue;
    return { c, r, dir: facing };
  }
  return null;
}

function step(dt) {
  const running = Input.heldAny('ShiftLeft', 'ShiftRight');
  const left = Input.heldAny(...LEFT), right = Input.heldAny(...RIGHT);
  const dir = (right ? 1 : 0) - (left ? 1 : 0);

  // Escape hatches FIRST. The ledge block below short-circuits the rest of step(), and an
  // earlier version put these after it — so while hanging, R did nothing and the player was
  // stuck with no way out. That is the exact frustration the lab is meant to remove.
  if (Input.pressed('KeyR')) { reset(); return; }
  if (Input.pressed('KeyB')) showHitbox = !showHitbox;

  // ── LEDGE: hanging or climbing short-circuits normal movement ──────────────
  if (p.ledge) {
    const { c, r } = p.ledge;
    const lipY   = r * TILE;
    const hangY  = lipY + LEDGE_HANG_Y;        // hands on the lip, body below
    const standY = lipY - PLAYER_H;            // final: stood on top of the lip
    const hangX  = p.ledge.dir > 0 ? c * TILE - PLAYER_W : (c + 1) * TILE;
    p.vx = 0; p.vy = 0;                        // no gravity while attached
    p.facingRight = p.ledge.dir > 0;

    if (p.climbing) {
      sprite.update(dt, false, p.facingRight, false, false, false, false, 0, 0, false,
        { traversal: 'ledge-climb' });
      // TRAVEL with the clip rather than snapping at the end. The first version held the
      // body at the hang spot for all 8 frames and teleported it on the last one, so the
      // character mimed a climb on the spot and then jumped. Now position follows the
      // clip's progress, and x eases in only over the second half — a real mantle is
      // "pull up, then over", not a diagonal slide.
      const prog = Math.min(1, (sprite._current._frame + 1) / sprite._current.frames.length);
      p.y = hangY + (standY - hangY) * prog;
      const xProg = Math.max(0, (prog - 0.5) * 2);
      p.x = hangX + (c * TILE - hangX) * xProg;
      if (sprite._current.done) {
        p.x = c * TILE; p.y = standY;          // commit the exact final cell
        p.ledge = null; p.climbing = false; p.grounded = true;
      }
      return;
    }

    p.x = hangX;
    p.y = hangY;

    // Hanging. Up/W climbs, Down/S drops, and letting go restores normal fall.
    if (Input.pressedAny(...JUMP)) {
      p.climbing = true;
      sprite.setState('ledge-climb', p.facingRight);
      sprite._current.reset();
      return;
    }
    if (Input.pressedAny('ArrowDown', 'KeyS')) {
      p.ledge = null;
      p.y += 2;                                // nudge clear so it cannot re-grab instantly
      return;
    }
    // Hold the first frame while hanging — the clip is the CLIMB, not the hang.
    sprite.setState('ledge-climb', p.facingRight);
    sprite._current._frame = 0;
    sprite._current._t = 0;
    sprite._current.done = false;
    return;
  }

  p.absorbing   = Input.held('KeyE');
  p.discharging = Input.held('Space');     // production: hold Space to push charge out
  p.hurtT   = Math.max(0, p.hurtT - dt);
  p.attackT = Math.max(0, p.attackT - dt);

  if (Input.pressed('KeyH')) p.hurtT = HURT_TIME;                       // lab-only
  if (Input.pressed('KeyK')) { p.attackT = ATTACK_LATCH; p.projectile = false; } // production melee
  if (Input.pressed('KeyL')) { p.attackT = ATTACK_LATCH; p.projectile = true;  } // production projectile
  if (Input.pressedAny(...JUMP)) p.jumpBuf = JUMP_BUF;

  const speed = PLAYER_SPEED * (running ? RUN_MULT : 1);
  p.vx = dir * speed;
  if (dir) p.facingRight = dir > 0;

  // Coyote time and jump buffering are lab conveniences so a jump test does not
  // require frame-perfect input. They do not exist in production.
  p.coyote  = p.grounded ? COYOTE : Math.max(0, p.coyote - dt);
  p.jumpBuf = Math.max(0, p.jumpBuf - dt);
  if (p.jumpBuf > 0 && p.coyote > 0) { p.vy = JUMP_FORCE; p.grounded = false; p.coyote = 0; p.jumpBuf = 0; }

  p.vy = Math.min(p.vy + GRAVITY * dt, 700);

  const wasGrounded = p.grounded;
  moveAxis(p.vx * dt, 0);
  moveAxis(0, p.vy * dt);
  if (!wasGrounded && p.grounded) p.vy = 0;

  // Grab only while airborne and FALLING. Requiring vy > 0 means a jump arcs past a lip
  // on the way up and catches it on the way down, which is what players expect — grabbing
  // on the rise makes a jump feel like it is snagging on the scenery.
  if (!p.grounded && p.vy > 0) {
    const facing = dir !== 0 ? dir : (p.facingRight ? 1 : -1);
    const hit = findLedge(facing);
    if (hit) { p.ledge = hit; p.climbing = false; p.vy = 0; }
  }

  // Fell out of the room — the pit is intentional, so recover rather than hang.
  if (p.y > ROWS * TILE + 120) reset();

  sprite.update(
    dt,
    dir !== 0,                 // moving
    p.facingRight,             // right
    p.absorbing,               // absorbing
    running,                   // running
    !p.grounded,               // airborne
    p.discharging,             // discharging
    Math.abs(p.vx),            // speed, drives gait fps
    p.vy,                      // vy, picks the jump pose
    false,                     // wallBlocked — no wall mechanic in the lab
    { hurt: p.hurtT > 0, attacking: p.attackT > 0, projectile: p.projectile }
  );
}

// ── Override panel ───────────────────────────────────────────────────────────
// Every canonical state gets a button. A state the active pack does not really
// have still gets one, marked with a trailing asterisk and a tooltip, because the
// frames it plays are a stand-in (v6 grapple = its jump clip). Hiding them would
// make the panel differ between packs; marking them keeps it honest.
const GROUPS = {
  Movement:  ['idle','walk','run','jump','fall','land','hurt','stunned','death'],
  Combat:    ['energy-strike','projectile-cast','absorb','discharge'],
  Traversal: ['ladder-up','ladder-down','ledge-climb','wall-slide','grapple'],
};
const LABEL = { idle:'Idle', walk:'Walk', run:'Run', jump:'Jump', fall:'Fall', land:'Land',
  hurt:'Hurt', stunned:'Stunned', death:'Death',
  'energy-strike':'Strike', 'projectile-cast':'Cast', absorb:'Absorb',
  discharge:'Discharge', 'ladder-up':'Ladder up', 'ladder-down':'Ladder dn',
  'ledge-climb':'Ledge', 'wall-slide':'Wall slide', grapple:'Grapple' };

const ovButtons = [];
const host = document.getElementById('override-groups');
for (const [group, states] of Object.entries(GROUPS)) {
  const wrap = document.createElement('div'); wrap.className = 'grp';
  const h = document.createElement('h3'); h.textContent = group; wrap.append(h);
  const grid = document.createElement('div'); grid.className = 'states';
  for (const s of states) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.state = s;
    b.addEventListener('click', () => setOverride(s));
    grid.append(b); ovButtons.push(b);
  }
  wrap.append(grid); host.append(wrap);
}
// Labels depend on the pack (stand-ins get a *), so they are rewritten on every switch.
function labelOverrideButtons() {
  for (const b of ovButtons) {
    const s = b.dataset.state;
    const sub = isStandIn(HERO_PACK, s);
    b.textContent = LABEL[s] + (sub ? '*' : '');
    b.title = sub ? `${HERO_PACK} has no ${s} clip — plays its ${PACK_SPEC.alias[s]} frames as a stand-in` : '';
  }
}
labelOverrideButtons();

const btnOff = document.getElementById('ov-off');
const btnPlay = document.getElementById('ov-play');
function syncOv() {
  btnOff.setAttribute('aria-pressed', String(override === null));
  ovButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.state === override)));
  btnPlay.textContent = playing ? 'Pause' : 'Play';
}
function setOverride(s) {
  override = s;
  sprite.setState(s, p.facingRight);
  sprite._current.reset();
  playing = true;
  syncOv();
}

// ── Pack switch ──────────────────────────────────────────────────────
// Swaps the whole animator and the geometry derived from it, carrying the current
// state and the same RELATIVE point in the clip across. v3 clips are 8 frames and
// v6 are 16, so "frame 3 of 8" becomes "frame 6 of 16" and a held pose, an override
// or a ledge climb continues from the same moment in the motion instead of restarting.
function setPack(pack) {
  if (!HERO_PACKS[pack] || pack === HERO_PACK) return;
  const prev = sprite._current, prevState = sprite.state;
  const phase = prev.frames.length ? prev._frame / prev.frames.length : 0;
  buildPack(pack);
  sprite.setState(prevState, p.facingRight);
  const a = sprite._current;
  a._frame = Math.min(a.frames.length - 1, Math.round(phase * a.frames.length));
  a._t = 0;
  a.done = prev.done;
  try { localStorage.setItem(PACK_KEY, pack); } catch {}
  // Keep the URL honest without reloading, so a refresh keeps the choice.
  const u = new URL(location.href);
  u.searchParams.set('pack', pack.replace('hero-', ''));
  history.replaceState(null, '', u);
  labelOverrideButtons();
  syncPackButtons();
}

const packBtns = [...document.querySelectorAll('#pack-toggle button[data-pack]')];
function syncPackButtons() {
  for (const b of packBtns) b.setAttribute('aria-pressed', String(b.dataset.pack === HERO_PACK));
  const note = document.getElementById('pack-note');
  if (note) note.innerHTML = HERO_PACK === 'hero-v7'
    ? '<b>hero-v7</b> — the game\'s hero (default since 2026-12-24), its own frame count per clip, 128px.'
    : HERO_PACK === 'hero-v6'
    ? '<b>hero-v6</b> — tactical restyle, 16 frames a state, 128px.'
    : '<b>hero-v3</b> — the original lab character, 8 frames a state, 512px.'
      + (useGait4 ? ' Walk/run replaced by <b>hero-gait-v4</b>.' : '');
}
for (const b of packBtns) b.addEventListener('click', () => { setPack(b.dataset.pack); b.blur(); });
syncPackButtons();
// V cycles v7 -> v6 -> v3, so the comparison can be made without taking eyes off the hero.
window.addEventListener('keydown', e => {
  if (e.code !== 'KeyV' || e.repeat || e.target.closest?.('input, select, textarea')) return;
  setPack(LAB_PACKS[(LAB_PACKS.indexOf(HERO_PACK) + 1) % LAB_PACKS.length]);
});
btnOff.addEventListener('click', () => { override = null; playing = true; syncOv(); });
btnPlay.addEventListener('click', () => { playing = !playing; syncOv(); });
document.getElementById('ov-replay').addEventListener('click', () => { sprite._current.reset(); playing = true; syncOv(); });
syncOv();

// ── Camera UI ───────────────────────────────────────────────────────────
const zoomResetBtn = document.getElementById('zoom-reset');
function syncZoomLabel() { zoomResetBtn.textContent = Math.round(zoom * 100) + '%'; }
document.getElementById('zoom-out').addEventListener('click', () => { setZoom(zoom - ZOOM_STEP); canvas.focus(); });
document.getElementById('zoom-in').addEventListener('click', () => { setZoom(zoom + ZOOM_STEP); canvas.focus(); });
zoomResetBtn.addEventListener('click', () => { setZoom(1); canvas.focus(); });
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  setZoom(zoom + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP));
}, { passive: false });
syncZoomLabel();

// ── Placement UI ─────────────────────────────────────────────────────
const placementHost = document.getElementById('placement-groups');
const placeButtons = [];
function buildPlacementPanel() {
  placementHost.innerHTML = '';
  placeButtons.length = 0;
  const groups = [['Props', placeable.props, 'prop'], ['Enemies', placeable.enemies, 'enemy']];
  for (const [label, assets, kind] of groups) {
    if (!assets.length) continue;
    const wrap = document.createElement('div'); wrap.className = 'grp';
    const h = document.createElement('h3'); h.textContent = label; wrap.append(h);
    const grid = document.createElement('div'); grid.className = 'states';
    for (const asset of assets) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = asset.name || asset.id;
      b.addEventListener('click', () => {
        armed = (armed && armed.asset === asset) ? null : { asset, kind };
        syncPlacement();
      });
      b._asset = asset; b._kind = kind;
      grid.append(b); placeButtons.push(b);
    }
    wrap.append(grid); placementHost.append(wrap);
  }
  syncPlacement();
}
function syncPlacement() {
  placeButtons.forEach(b => b.setAttribute('aria-pressed', String(!!armed && armed.asset === b._asset)));
}
document.getElementById('place-clear').addEventListener('click', () => { placed.length = 0; canvas.focus(); });
loadPlaceables();

// A placed prop/enemy's on-screen box, used for both drawing and hit-testing removal.
// Props sit at native frame_width/frame_height, matching how the Builder places them in
// a real level (editor/main.js, artW/artH defaults). Enemies draw at the fixed 64x64
// production renders them at (city-drones.js) regardless of their 384x384 source.
function placedBox(inst) {
  const w = inst.kind === 'enemy' ? 64 : (inst.asset.frame_width || 64);
  const h = inst.kind === 'enemy' ? 64 : (inst.asset.frame_height || 64);
  return { x: inst.x - w / 2, y: inst.y - h, w, h };   // click point = bottom-centre anchor
}

function drawPlaced(t) {
  for (const inst of placed) {
    const box = placedBox(inst);
    let img = null;
    if (inst.kind === 'enemy') {
      const frames = droneFrames(inst.asset.spawnsKind || inst.asset.id);
      img = frames[Math.floor(t * 8) % 8];        // fixed idle cycle; the lab has no AI
    } else {
      const anim = animationFor(inst.asset.path);
      if (anim) {
        const frames = framesFor(anim);
        img = frameAt({ frames, fps: anim.fps, loop: anim.loop, phase: phaseFor(inst.x, inst.y, frames.length) }, t);
      }
    }
    if (img && img.complete && img.naturalWidth) ctx.drawImage(img, box.x, box.y, box.w, box.h);
    else { ctx.fillStyle = 'rgba(0,229,208,.25)'; ctx.fillRect(box.x, box.y, box.w, box.h); }
  }
}

// ── Render ───────────────────────────────────────────────────────────────────
// Full-canvas clear in IDENTITY space, before the zoom transform is applied, so the
// background always covers the whole backing resolution regardless of camera position.
function clearCanvas() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Chief: plain white, so the dark navy hero reads with maximum contrast.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawRoom() {
  // Faint grid so pose alignment against tile boundaries is readable. Light grey
  // on the white background; the old near-black stroke was tuned for a dark canvas.
  ctx.strokeStyle = '#e2e7ea'; ctx.lineWidth = 1;
  for (let c = 0; c <= COLS; c++) { ctx.beginPath(); ctx.moveTo(c*TILE, 0); ctx.lineTo(c*TILE, ROWS*TILE); ctx.stroke(); }
  for (let r = 0; r <= ROWS; r++) { ctx.beginPath(); ctx.moveTo(0, r*TILE); ctx.lineTo(COLS*TILE, r*TILE); ctx.stroke(); }

  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (!solidAt(c, r)) continue;
    const x = c*TILE, y = r*TILE;
    ctx.fillStyle = '#123240';
    ctx.fillRect(x, y, TILE, TILE);
    // Teal cap on surface tiles — reads as a test chamber and marks where feet land.
    if (!solidAt(c, r-1)) { ctx.fillStyle = '#00e5d0'; ctx.fillRect(x, y, TILE, 2); }
  }
}

function drawHud() {
  const a = sprite._current;
  const st = sprite.state;
  const [stFps, loop] = HERO_STATES[st] ?? [0, false];
  const rows = [
    ['STATE',    st + (override ? '  <span class="warn">(override)</span>' : '')
                    + (isStandIn(HERO_PACK, st)
                        ? `  <span class="warn">stand-in: ${PACK_SPEC.alias[st]} frames</span>` : '')],
    ['FACING',   sprite.dir === 'east' ? 'east / right' : 'west / left'],
    ['FRAME',    `${a._frame + 1} / ${a.frames.length}   ${loop ? 'loop' : 'one-shot'}`],
    ['ANIM FPS', `${a.fps.toFixed(1)}  (base ${stFps}${sprite.fpsScale !== 1 ? ` x${sprite.fpsScale} for ${a.frames.length}f` : ''})`],
    ['POS',      `x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)}`],
    ['VEL',      `vx ${p.vx.toFixed(1)}  vy ${p.vy.toFixed(1)}`],
    ['GROUNDED', p.grounded ? 'yes' : '<span class="warn">no</span>'],
    ['RENDER',   `${fps.toFixed(0)} fps`],
    ['LEDGE',    p.ledge ? (p.climbing ? '<span class="warn">climbing</span>'
                                       : '<span class="warn">hanging — ↑/W climb, ↓/S drop</span>') : 'no'],
    ['PACK',     useGait4 ? '<span class="warn">hero-gait-v4</span> walk/run'
                          : HERO_PACK === 'hero-v7'
                            ? 'hero-v7 (game default), per-clip frames'
                            : HERO_PACK === 'hero-v6'
                            ? '<span class="warn">hero-v6</span> tactical, 16f'
                            : 'hero-v3, 8f'],
    ['TILE EDIT', editMode ? '<span class="warn">ON — click to paint</span>' : 'off'],
    ['HITBOX',   showHitbox ? '<span class="warn">shown (B)</span>' : 'hidden'],
  ];
  document.getElementById('hud').innerHTML =
    rows.map(([k, v]) => `<b>${k.padEnd(9, ' ')}</b> ${v}`).join('<br>');
}

function frame(t) {
  const dt = lastT === null ? 0 : Math.min((t - lastT) / 1000, 0.1);
  lastT = t;
  clockSec += dt;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.25) { fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; }

  if (override) {
    // Inspection mode: freeze the body, drive the animator directly. Facing still
    // follows the move keys so east/west can be compared without leaving override.
    if (Input.heldAny(...LEFT))  p.facingRight = false;
    if (Input.heldAny(...RIGHT)) p.facingRight = true;
    sprite.setState(override, p.facingRight);
    if (playing) sprite._current.update(dt);
  } else {
    step(dt);
  }

  clearCanvas();
  const { ox, oy } = cameraOrigin();
  ctx.setTransform(zoom, 0, 0, zoom, ox, oy);

  drawRoom();
  drawPlaced(clockSec);
  drawHeroFrame(ctx, sprite.currentFrame, p.x + PLAYER_W / 2, p.y + PLAYER_H, HERO_DRAW, FOOT_ANCHOR);

  // Hitbox outline. OFF by default — Chief: "remove the weird box on top of the
  // charcter". The 20x30 body sits inside an 80px sprite, so the outline landed across
  // the character's middle and read as a glitch rather than as information. Kept behind
  // a key because the art-to-collision relationship is genuinely useful when something
  // looks mis-anchored, but it is not something to stare at while testing movement.
  if (showHitbox) {
    ctx.strokeStyle = 'rgba(0,229,208,.45)'; ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(p.x) + .5, Math.round(p.y) + .5, PLAYER_W - 1, PLAYER_H - 1);
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawHud();
  // MUST be last, exactly as production does it: this copies cur -> prev so that
  // Input.pressed() reports a true one-frame edge. Call it earlier and every
  // pressed() read in the same frame returns false.
  Input.update();
  requestAnimationFrame(frame);
}

// ── Tile edit ────────────────────────────────────────────────────────────────
// Chief: "this doesnt let me out of the hole if i fall in and i keep having to reset so i
// wanna be able to do some quick edits ... i dont need a full asset bank whatevrr this
// teal tile is is fine". So: one brush, no palette. Left-click places, right-click erases,
// drag paints a run, and movement keeps working so you can build a step and walk out.
//
// Strictly in memory. The lab has no save path and does not import the editor's
// persistence layer, so nothing here can reach a level file.
let editMode = false;
let painting = 0;            // 0 none, 1 placing, -1 erasing

const btnEdit    = document.getElementById('te-toggle');
const btnSwatch  = document.getElementById('te-swatch');
const btnFillRow = document.getElementById('te-fillrow');
const btnRestore = document.getElementById('te-restore');

function syncEdit() {
  btnEdit.textContent = 'Edit: ' + (editMode ? 'ON' : 'OFF');
  btnEdit.setAttribute('aria-pressed', String(editMode));
  canvas.style.cursor = editMode ? 'crosshair' : 'default';
}
// ── LAB LEVEL SYSTEM ─────────────────────────────────────────────────────────
// Chief: "this LAB needs its own seprate level system".
//
// Deliberately NOT the game's level system. These are named rooms with their own tiles
// and spawn, stored in localStorage and exportable as JSON. Nothing here can read or
// write `src_scroll/levels/` — the lab must never gain a path into Chief's level data,
// which is the one thing in this project that cannot be regenerated. Keeping the two
// systems apart is the point, not a limitation.
//
// Fixed 30x17 geometry for v1 so every lab level fits the canvas exactly; a stored level
// whose shape does not match is refused rather than misread.
const LV_KEY = 'overcharge.lab.levels.v1';
const status = document.getElementById('te-status');
function say(msg, warn = false) {
  status.innerHTML = warn ? `<span style="color:#ffd166">${msg}</span>` : msg;
  clearTimeout(say._t);
  say._t = setTimeout(() => { status.textContent = ''; }, 5000);
}

let levels = [];        // [{ id, name, cols, rows, tiles:number[], spawn:{x,y} }]
let activeId = null;
let dirty = false;      // unsaved tile edits, shown as * in the list

const templateTiles = () => { const g = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (ROOM[r][c] === '#') g[r*COLS+c] = 1;
  return Array.from(g); };

// A brand new level gets a floor, not a void. An empty room drops the player forever and
// the first thing anyone would do is paint a floor anyway.
function blankTiles() {
  const g = new Uint8Array(COLS * ROWS);
  for (let c = 0; c < COLS; c++) { g[(ROWS-1)*COLS + c] = 1; g[(ROWS-2)*COLS + c] = 1; }
  return Array.from(g);
}

const newId = () => 'lv_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const active = () => levels.find(l => l.id === activeId) || null;

function persist() {
  try { localStorage.setItem(LV_KEY, JSON.stringify({ activeId, levels })); return true; }
  catch (e) { say('Could not save: ' + e.message, true); return false; }
}

function loadAll() {
  try {
    const raw = localStorage.getItem(LV_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (Array.isArray(d.levels)) {
        levels = d.levels.filter(l => l && l.cols === COLS && l.rows === ROWS
                                   && Array.isArray(l.tiles) && l.tiles.length === COLS * ROWS);
        const dropped = d.levels.length - levels.length;
        if (dropped > 0) say(`${dropped} saved level(s) had a different shape and were skipped.`, true);
        activeId = levels.some(l => l.id === d.activeId) ? d.activeId : (levels[0]?.id ?? null);
      }
    }
  } catch (e) { say('Saved levels unreadable — starting fresh.', true); levels = []; }

  if (levels.length === 0) {
    levels = [{ id: newId(), name: 'Test Room', cols: COLS, rows: ROWS,
                tiles: templateTiles(), spawn: { x: SPAWN.x, y: SPAWN.y } }];
    activeId = levels[0].id;
    persist();
  }
}

function applyActive() {
  const l = active(); if (!l) return;
  grid = new Uint8Array(l.tiles);
  SPAWN.x = l.spawn.x; SPAWN.y = l.spawn.y;
  reset();
  dirty = false;
  renderList();
}

function renderList() {
  const sel = document.getElementById('lv-select');
  sel.replaceChildren();
  for (const l of levels) {
    const o = document.createElement('option');
    o.value = l.id;
    o.textContent = (l.id === activeId && dirty ? '* ' : '') + l.name;
    sel.append(o);
  }
  sel.value = activeId ?? '';
}

function saveActive() {
  const l = active(); if (!l) return;
  l.tiles = Array.from(grid);
  if (persist()) { dirty = false; renderList(); say(`Saved "${l.name}" — ${grid.reduce((a,v)=>a+v,0)} tiles.`); }
}

document.getElementById('lv-select').addEventListener('change', e => {
  if (dirty && !confirm('This level has unsaved edits. Switch anyway?')) { renderList(); return; }
  activeId = e.target.value; persist(); applyActive(); canvas.focus();
});
document.getElementById('lv-save').addEventListener('click', () => { saveActive(); canvas.focus(); });
document.getElementById('lv-new').addEventListener('click', () => {
  const name = prompt('New lab level name:', 'Room ' + (levels.length + 1));
  if (!name) return;
  levels.push({ id: newId(), name, cols: COLS, rows: ROWS, tiles: blankTiles(),
                spawn: { x: 3 * TILE, y: (ROWS - 4) * TILE } });
  activeId = levels[levels.length - 1].id; persist(); applyActive();
  say(`Created "${name}" with a floor to stand on.`); canvas.focus();
});
document.getElementById('lv-dup').addEventListener('click', () => {
  const l = active(); if (!l) return;
  const name = prompt('Duplicate as:', l.name + ' copy'); if (!name) return;
  levels.push({ id: newId(), name, cols: COLS, rows: ROWS,
                tiles: Array.from(grid), spawn: { ...l.spawn } });
  activeId = levels[levels.length - 1].id; persist(); applyActive();
  say(`Duplicated to "${name}".`); canvas.focus();
});
document.getElementById('lv-rename').addEventListener('click', () => {
  const l = active(); if (!l) return;
  const name = prompt('Rename to:', l.name); if (!name) return;
  l.name = name; persist(); renderList(); say('Renamed.'); canvas.focus();
});
document.getElementById('lv-del').addEventListener('click', () => {
  const l = active(); if (!l) return;
  if (levels.length === 1) { say('That is the only lab level — make another first.', true); return; }
  if (!confirm(`Delete "${l.name}"? This cannot be undone.`)) return;
  levels = levels.filter(x => x.id !== l.id);
  activeId = levels[0].id; persist(); applyActive(); say(`Deleted "${l.name}".`); canvas.focus();
});
document.getElementById('lv-spawn').addEventListener('click', () => {
  const l = active(); if (!l) return;
  l.spawn = { x: Math.round(p.x / TILE) * TILE, y: Math.round(p.y / TILE) * TILE };
  SPAWN.x = l.spawn.x; SPAWN.y = l.spawn.y;
  persist(); say(`Spawn set to (${l.spawn.x}, ${l.spawn.y}) — R returns here.`); canvas.focus();
});
document.getElementById('lv-reset-room').addEventListener('click', () => {
  if (!confirm('Replace this level\'s tiles with the built-in template?')) return;
  grid = new Uint8Array(templateTiles()); dirty = true; renderList();
  say('Template loaded — press 💾 to keep it.'); canvas.focus();
});

// Export / import so a lab level can leave this browser. JSON only, and import validates
// shape before touching anything.
document.getElementById('lv-export').addEventListener('click', () => {
  const l = active(); if (!l) return;
  const payload = { _schema: 'overcharge-lab-level@1', ...l, tiles: Array.from(grid) };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = l.name.replace(/[^\w.-]+/g, '_') + '.lab.json';
  a.click(); URL.revokeObjectURL(a.href);
  say('Exported ' + a.download);
});
document.getElementById('lv-import').addEventListener('click', () => {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.addEventListener('change', async () => {
    const f = inp.files?.[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d.cols !== COLS || d.rows !== ROWS || !Array.isArray(d.tiles) || d.tiles.length !== COLS * ROWS)
        return say('That file is not a lab level of this shape — ignored.', true);
      levels.push({ id: newId(), name: d.name || f.name.replace(/\.lab\.json$/, ''),
                    cols: COLS, rows: ROWS, tiles: d.tiles.map(v => v ? 1 : 0),
                    spawn: d.spawn && Number.isFinite(d.spawn.x) ? d.spawn : { x: 3*TILE, y: (ROWS-4)*TILE } });
      activeId = levels[levels.length - 1].id; persist(); applyActive();
      say(`Imported "${levels[levels.length-1].name}".`);
    } catch (e) { say('Import failed: ' + e.message, true); }
  });
  inp.click();
});

btnEdit.addEventListener('click', () => { editMode = !editMode; syncEdit(); canvas.focus(); });
btnSwatch.addEventListener('click', () => { editMode = true; syncEdit(); canvas.focus(); });
// The specific thing Chief asked for: fall in a pit, one click, floor appears under you.
btnFillRow.addEventListener('click', () => {
  const r = Math.min(ROWS - 1, Math.floor((p.y + PLAYER_H + 1) / TILE));
  const c = Math.floor((p.x + PLAYER_W / 2) / TILE);
  for (let i = c - 2; i <= c + 2; i++) setTile(i, r, 1);
  canvas.focus();
});

// Screen pixels -> grid cell, via the shared camera transform so painting stays
// aligned with what is drawn at any zoom level (was a raw CSS-scale ratio before zoom
// existed; that only held true at zoom === 1).
function cellAt(ev) {
  const { x, y } = screenToWorld(ev.clientX, ev.clientY);
  return { c: Math.floor(x / TILE), r: Math.floor(y / TILE) };
}

canvas.tabIndex = 0;
canvas.addEventListener('contextmenu', e => { if (editMode) e.preventDefault(); });
canvas.addEventListener('pointerdown', e => {
  canvas.focus();
  if (editMode) {
    e.preventDefault();
    painting = e.button === 2 ? -1 : 1;
    const { c, r } = cellAt(e);
    setTile(c, r, painting === 1 ? 1 : 0);
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  // Placement, tile-edit OFF only — armed button drops a new instance; otherwise a
  // click on an existing instance removes it. Topmost (last-placed) wins the hit test.
  const world = screenToWorld(e.clientX, e.clientY);
  if (armed) {
    placed.push({ kind: armed.kind, asset: armed.asset, x: world.x, y: world.y });
    return;
  }
  for (let i = placed.length - 1; i >= 0; i--) {
    const box = placedBox(placed[i]);
    if (world.x >= box.x && world.x <= box.x + box.w && world.y >= box.y && world.y <= box.y + box.h) {
      placed.splice(i, 1);
      return;
    }
  }
});
canvas.addEventListener('pointermove', e => {
  if (!editMode || !painting) return;
  const { c, r } = cellAt(e);
  setTile(c, r, painting === 1 ? 1 : 0);
});
const endPaint = () => { painting = 0; };
canvas.addEventListener('pointerup', endPaint);
canvas.addEventListener('pointercancel', endPaint);
window.addEventListener('blur', endPaint);

// Test handle. The lab is a dev page that nothing in the game imports, so exposing its
// internals costs nothing and makes the ledge mechanic testable DETERMINISTICALLY.
// Driving it through a 2.7s walk and a jump depended on rAF timing, which a throttled
// headless browser does not deliver reliably — the mechanic was fine and the test was
// flaky, which is the worst kind of red.
window.__lab = {
  player: p,
  // Getters, not values: the pack can be switched live, which replaces the animator.
  get sprite() { return sprite; },   // so tests can read which file is on screen
  get pack() { return HERO_PACK; },
  setPack,
  findLedge,
  setTile, solidAt, restoreRoom,
  TILE, PLAYER_W, PLAYER_H,
  // lab level system, for tests
  levels: () => levels.map(l => ({ id: l.id, name: l.name })),
  activeId: () => activeId,
  isDirty: () => dirty,
  saveActive, applyActive,
  switchTo: (id) => { activeId = id; persist(); applyActive(); },
  spawn: () => ({ ...SPAWN }),
  state: () => ({ state: sprite.state, ledge: p.ledge, climbing: p.climbing,
                  x: p.x, y: p.y, vy: p.vy, grounded: p.grounded }),
  // Put the body beside a lip and let the real step() decide. No teleport-into-hanging:
  // the grab must be earned by the same code the player exercises.
  placeBeside(c, r, dir = 1) {
    p.ledge = null; p.climbing = false;
    p.x = dir > 0 ? c * TILE - PLAYER_W : (c + 1) * TILE;
    p.y = r * TILE - 4;
    p.vx = 0; p.vy = 60;            // falling, which is when a grab is allowed
    p.grounded = false;
    p.facingRight = dir > 0;
  },
};

markDirty = () => { if (!dirty) { dirty = true; renderList(); } };

syncEdit();
loadAll();
applyActive();
window.addEventListener('beforeunload', e => {
  // Losing a room you spent time on because you closed the tab is exactly the kind of
  // silent data loss this project has already paid for twice.
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});
requestAnimationFrame(frame);
