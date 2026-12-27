// combat-movement-v2 task 3.2: example checks for the electric Dash (J) on a real headless Player.
// Distance on open floor, 0.8 s cooldown, no air dash, abilities.dash:false (level JSON and
// runtime), not while blocking / stunned / ducking, direction from the held key vs the facing,
// a wall stops him without tunnelling (also at main.js's 0.05 s dt cap), a crate is not pushed,
// receiveHit dodged during the dash and 0.05 s after, running off a ledge clamps |vx| <= Sprint
// speed and keeps a coyote dash jump, jumping mid-dash is a dash jump (DASH_JUMP, tester notes
// 12-27; full checks in dash_jump_sprint.mjs), and the dash costs no charge.
// Requirements 4.1-4.9, 4.11-4.13. Property suite: hero_block_dash.mjs (task 3.x).
import { Player, Level, flat, held, step } from './support/headless.mjs';
import { DASH, DASH_JUMP, SPRINT_SPEED, PLAYER_SPEED, TILE, TOP_GROUND_SPEED } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const COLS = 40, ROWS = 18, FLOOR = 14, SOLID = 16;
// Flat floor (rows >= 14), optional extra solid cells and a floor that ends at column `floorEnd`.
function levelWith({ solids = [], floorEnd = COLS, crates, abilities } = {}) {
  const tiles = Array.from({ length: COLS * ROWS }, (_, i) => {
    const r = Math.floor(i / COLS), c = i % COLS;
    return r >= FLOOR && c < floorEnd ? SOLID : 0;
  });
  for (const [c, r] of solids) tiles[r * COLS + c] = SOLID;
  return new Level({ cols: COLS, tiles, playerStart: { x: 64, y: 418 }, crates, abilities });
}
function setup(level = flat(), x = 200) {
  const p = new Player(x, 418);
  p.giveEnergy(20);
  held([]);
  for (let i = 0; i < 20; i++) step(p, level);
  return { p, level };
}
const run = (p, level, keys, n, dt) => { held(keys); for (let i = 0; i < n; i++) step(p, level, dt); };

// Open floor: one J press dashes ~0.18 s at 720 px/s (Req 4.1, 4.3, 4.4, 4.11)
{
  const { p, level } = setup();
  const x0 = p.x;
  p.events.length = 0;
  run(p, level, ['KeyJ'], 1);
  assert(p.dashing && p.vx === DASH.SPEED && p._dashDir === 1, 'J on ground: dashing right at 720 px/s');
  assert(p._dashCd === DASH.COOLDOWN, 'dash cooldown set to 0.8 s');
  assert(Math.abs(p._immuneT - (DASH.TIME + DASH.IMMUNE_TAIL)) < 1e-9, 'immunity set to 0.18 + 0.05 s');
  const ev = p.events.find(e => e.name === 'hero-dash');
  assert(ev && ev.dir === 1, 'hero-dash event pushed with dir 1');
  let frames = 1;
  held([]);
  while (p.dashing && frames < 60) { step(p, level); frames++; }
  const dist = p.x - x0;
  const nominal = DASH.SPEED * DASH.TIME; // 129.6
  assert(Math.abs(dist - nominal) <= DASH.SPEED / 60 + PLAYER_SPEED / 60 + 1e-6,
    `dash distance ${dist.toFixed(2)} px ~ ${nominal} px (within one 12 px frame)`);
  assert(frames * (1 / 60) <= DASH.TIME + 2 / 60, `dash lasts ${frames} frames (<= 0.18 s + 1 frame)`);
  assert(p.vx === PLAYER_SPEED, 'no key held at the end: vx drops to walk speed');
  run(p, level, [], 30);
  assert(p.vx === 0 && p.grounded, 'then the normal friction stops him');
}

// Direction key still held at the end → Sprint speed; held key picks the direction (Req 4.2)
{
  const { p, level } = setup();
  run(p, level, ['KeyJ', 'ArrowRight'], 1);
  run(p, level, ['ArrowRight'], 1);
  while (p.dashing) run(p, level, ['ArrowRight'], 1);
  assert(p.vx === SPRINT_SPEED, 'direction held at the end: vx drops to Sprint speed');
}
{
  const { p, level } = setup();
  assert(p._facingRight, 'setup: facing right');
  run(p, level, ['KeyJ', 'ArrowLeft'], 1);
  assert(p.dashing && p._dashDir === -1 && p.vx === -DASH.SPEED && !p._facingRight, 'facing right + Left held: dashes left');
}
{
  const { p, level } = setup();
  run(p, level, ['ArrowLeft'], 2); run(p, level, [], 30);
  assert(!p._facingRight && p.vx === 0, 'setup: standing, facing left');
  run(p, level, ['KeyJ'], 1);
  assert(p.dashing && p._dashDir === -1, 'no direction held: dashes in the facing direction');
}
{
  const { p, level } = setup();
  run(p, level, ['KeyJ', 'ArrowLeft', 'ArrowRight'], 1);
  assert(p.dashing && p._dashDir === 1, 'both directions held: dashes in the facing direction');
}

// Cooldown blocks a second dash for 0.8 s (Req 4.4)
{
  const { p, level } = setup(flat(80), 200);
  run(p, level, ['KeyJ'], 1);
  run(p, level, [], 29);                    // 0.5 s after the start
  run(p, level, ['KeyJ'], 1);
  assert(!p.dashing, 'J 0.5 s after a dash: no second dash');
  run(p, level, [], 18);                    // 0.8 s after the start
  run(p, level, ['KeyJ'], 1);
  assert(p.dashing, 'J 0.8 s after a dash: dashes again');
}

// No air dash (Req 4.9)
{
  const { p, level } = setup();
  run(p, level, ['ArrowUp'], 1);
  run(p, level, [], 5);
  assert(!p.grounded, 'setup: airborne');
  run(p, level, ['KeyJ'], 1);
  assert(!p.dashing && p._dashCd === 0, 'J in the air: no dash, no cooldown used');
}

// abilities.dash false (Req 4.12), from the level JSON and set at runtime
{
  const { p, level } = setup(levelWith({ abilities: { dash: false } }));
  assert(level.abilities.dash === false, 'level JSON abilities.dash:false reaches level.abilities');
  run(p, level, ['KeyJ'], 1);
  assert(!p.dashing, 'abilities.dash false (JSON): J does not dash');
}
{
  const { p, level } = setup();
  assert(level.abilities.dash === true, 'no abilities key: dash on');
  level.abilities.dash = false;
  run(p, level, ['KeyJ'], 1);
  assert(!p.dashing, 'abilities.dash false (runtime): J does not dash');
}

// Not while blocking, stunned or ducking
{
  const { p, level } = setup();
  run(p, level, ['KeyI'], 2);
  run(p, level, ['KeyI', 'KeyJ'], 1);
  assert(p.blocking && !p.dashing, 'J while blocking: no dash, still blocking');
}
{
  const { p, level } = setup();
  p.stun(0.5, 0);
  run(p, level, ['KeyJ'], 1);
  assert(!p.dashing && p._dashCd === 0, 'J while stunned: no dash');
}
{
  const { p, level } = setup();
  run(p, level, ['ArrowDown'], 3);
  run(p, level, ['ArrowDown', 'KeyJ'], 1);
  assert(p.ducking && !p.dashing, 'J while ducking: no dash (decision: a crouch never dashes)');
}

// A wall stops him without tunnelling; timer and cooldown keep running (Req 4.5)
for (const dt of [1 / 60, 0.05]) {
  // Hero x 200..220; a one-tile-thick wall at column 8 (x 256..288), rows 12-13.
  const level = levelWith({ solids: [[8, 12], [8, 13]] });
  const { p } = setup(level);
  run(p, level, ['KeyJ'], 1, dt);
  let inside = false, frames = 1;
  while (p.dashing && frames < 40) {
    if (p.x + p.w > 8 * TILE) inside = true;
    step(p, level, dt); frames++;
  }
  if (p.x + p.w > 8 * TILE) inside = true;
  assert(!inside && p.x + p.w === 8 * TILE, `dt ${dt.toFixed(3)}: wall stops him flush (x+w = ${p.x + p.w})`);
  assert(frames * dt <= DASH.TIME + 2 * dt, `dt ${dt.toFixed(3)}: dash timer keeps running against the wall`);
  assert(p._dashCd > 0, `dt ${dt.toFixed(3)}: cooldown still applies`);
}

// Crates: a dash stops flush at a crate and does not push it (decision, see player.js _updateDash)
{
  const level = levelWith({ crates: [{ id: 'c1', x: 260, y: 448 - 32, w: 32, h: 32 }] });
  const { p } = setup(level);
  const crate = level.crates[0];
  const cx0 = crate.x;
  run(p, level, ['KeyJ'], 1);
  while (p.dashing) step(p, level);
  assert(crate.x === cx0 && p.x + p.w <= crate.x + 1e-9, `dash into a crate: stops flush, crate not pushed (crate x ${crate.x})`);
  run(p, level, ['ArrowRight'], 10);
  assert(crate.x > cx0, 'control: walking into the crate still pushes it');
}

// receiveHit during the dash and 0.05 s after it ends → dodged (Req 4.6, 1.2)
{
  const { p, level } = setup();
  run(p, level, ['KeyJ'], 1);
  run(p, level, [], 4);
  assert(p.dashing && p.receiveHit(level, { x: p.cx + 10, knockback: -300, kind: 'contact' }) === 'dodged', 'hit mid-dash: dodged');
  while (p.dashing) step(p, level);
  assert(p.receiveHit(level, { x: p.cx + 10, knockback: -300 }) === 'dodged', 'hit on the frame the dash ends: dodged');
  run(p, level, [], 2);                       // 2 frames ≈ 0.033 s after the end
  assert(p._immuneT > 0 && p.receiveHit(level, { x: p.cx + 10, knockback: -300 }) === 'dodged', 'hit 0.03 s after the end: dodged');
  assert(p._stunTime === 0 && p.vx !== -300, 'dodged hits: no stun, no knockback');
  run(p, level, [], 3);                       // > 0.05 s after the end
  assert(p._immuneT === 0 && p.receiveHit(level, { x: p.cx + 10, knockback: -300 }) === 'landed', 'hit after the immunity tail: landed');
}

// Running off a ledge mid-dash ends it and clamps |vx| <= Sprint speed (Req 4.7); the coyote
// window stays and a jump in it is a dash jump (tester notes 12-27)
{
  const level = levelWith({ floorEnd: 9 });   // floor ends at x = 288
  const { p } = setup(level);
  run(p, level, ['KeyJ', 'ArrowRight'], 1);
  let frames = 1, airFast = false;
  while (p.grounded && frames < 30) { run(p, level, ['ArrowRight'], 1); frames++; }
  assert(!p.grounded && !p.dashing, 'ran off the ledge: dash ended');
  assert(Math.abs(p.vx) <= SPRINT_SPEED, `|vx| ${Math.abs(p.vx)} <= Sprint speed on the first airborne frame`);
  assert(p._coyote > 0, 'coyote time kept after dashing off a ledge');
  run(p, level, ['ArrowRight', 'ArrowUp'], 1);
  assert(p.vy < 0 && p.dashJumping && Math.abs(p.vx) === DASH_JUMP.SPEED, `jump right after dashing off: a coyote dash jump (vy ${p.vy}, vx ${p.vx})`);
  for (let i = 0; i < 90 && !p.grounded; i++) {
    run(p, level, ['ArrowRight', 'KeyF'], 1);
    if (!p.grounded && Math.abs(p.vx) > (p.dashJumping ? DASH_JUMP.SPEED : TOP_GROUND_SPEED)) airFast = true;
  }
  assert(!airFast, 'every airborne frame afterwards |vx| <= the carry while dash jumping, else <= 150');
}

// Jump mid-dash ends it and is a dash jump at DASH_JUMP.SPEED (was Req 4.8's Sprint clamp),
// plain and charge jump
for (const keys of [['ArrowRight'], ['ArrowRight', 'KeyF', 'ShiftLeft']]) {
  const { p, level } = setup();
  run(p, level, ['KeyJ', ...keys], 1);
  run(p, level, keys, 3);
  assert(p.dashing, 'setup: mid-dash');
  const jumps0 = p.chargeJumpCount;
  run(p, level, [...keys, 'ArrowUp'], 1);
  const label = keys.includes('KeyF') ? 'charge jump' : 'jump';
  assert(!p.dashing && p.vy < 0 && !p.grounded, `${label} mid-dash: dash ended, jumping`);
  assert(p.dashJumping && p.vx === DASH_JUMP.SPEED, `${label} mid-dash: dash jump take-off vx ${p.vx} = ${DASH_JUMP.SPEED}`);
  if (keys.includes('KeyF')) assert(p.chargeJumpCount === jumps0 + 1, 'charge jump mid-dash: charge jump launches');
}

// The dash costs no charge (Req 4.13), even with F + direction held
{
  const { p, level } = setup();
  const e0 = p.usableEnergy;
  run(p, level, ['KeyJ', 'ArrowRight', 'KeyF'], 1);
  let charging = false;
  while (p.dashing) { run(p, level, ['ArrowRight', 'KeyF'], 1); if (p.chargeSprinting) charging = true; }
  assert(p.usableEnergy === e0 && !charging, `dash with F held: usable energy unchanged (${e0} → ${p.usableEnergy})`);
  const { p: q, level: l2 } = setup();
  const e1 = q.usableEnergy;
  run(q, l2, ['KeyJ'], 1);
  while (q.dashing) step(q, l2);
  assert(q.usableEnergy === e1, 'plain dash: usable energy unchanged');
}

// Respawn state: a new Player has no dash and zero cooldown (Req 13)
{
  const p = new Player(0, 0);
  assert(!p.dashing && p._dashCd === 0 && p._immuneT === 0, 'new Player: not dashing, cooldown 0, not immune');
}

held([]);
console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
