// combat-movement-v2 task 3.1: example checks for Block (hold I) on a real headless Player.
// Hold I on ground blocks; a direction key turns without moving; no jump, K, L, absorb or
// charge while blocking; no block in the air; abilities.block:false disables it; the 0.3 s
// re-press lock; a block stands a ducking Hero up; a front hit gives blocked/perfect and the
// push slides then decays; a hit from behind lands and ends the block.
// Requirements 2.1, 2.2, 2.3, 2.8, 2.9, 3.2. Property suite: hero_block_dash.mjs (task 3.x).
import { Player, flat, held, step } from './support/headless.mjs';
import { BLOCK } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// A grounded Hero at rest on a flat floor, with energy so L / SPACE could fire.
function setup(abilities) {
  const level = flat();
  if (abilities) level.abilities = abilities;
  const p = new Player(200, 418);
  p.giveEnergy(20);
  held([]);
  for (let i = 0; i < 20; i++) step(p, level);
  return { p, level };
}
const run = (p, level, keys, n) => { held(keys); for (let i = 0; i < n; i++) step(p, level); };

// Hold I on ground → Block; first press of a life may be perfect
{
  const { p, level } = setup();
  assert(p.grounded && !p.blocking, 'setup: grounded, not blocking');
  run(p, level, ['KeyI'], 1);
  assert(p.blocking === true, 'hold I on ground: blocking');
  assert(p._blockPressT === 0 && p._blockPerfectOk === true, 'first press: press clock 0, perfect allowed');
  run(p, level, ['KeyI'], 6);
  assert(near(p._blockPressT, 6 / 60, 1e-9), 'press clock advances while blocking');
  run(p, level, [], 1);
  assert(!p.blocking && p._blockReleasedT === 0, 'release I: block ends, release clock restarts at 0');
}

// Direction keys turn without moving (Req 2.3)
{
  const { p, level } = setup();
  run(p, level, ['KeyI'], 1);
  const x0 = p.x;
  run(p, level, ['KeyI', 'ArrowLeft'], 30);
  assert(p.x === x0 && p._facingRight === false && p.vx === 0, 'I + Left: faces left, does not move');
  run(p, level, ['KeyI', 'ArrowRight'], 30);
  assert(p.x === x0 && p._facingRight === true && p.vx === 0, 'I + Right: faces right, does not move');
  run(p, level, ['KeyI', 'ArrowRight', 'ShiftLeft', 'KeyF'], 30);
  assert(p.x === x0 && !p.running && !p.chargeSprinting, 'I + sprint keys: no run, no charge sprint');
}

// Entering Block from a run plants the feet
{
  const { p, level } = setup();
  run(p, level, ['ArrowRight', 'ShiftLeft'], 30);
  assert(p.vx > 100, 'running before the block');
  run(p, level, ['KeyI', 'ArrowRight', 'ShiftLeft'], 1);
  const x0 = p.x;
  run(p, level, ['KeyI', 'ArrowRight', 'ShiftLeft'], 20);
  assert(p.blocking && p.vx === 0 && p.x === x0 && p._sprintRamp === 0, 'block from a run: vx 0, no slide, sprint ramp cleared');
}

// No jump while blocking, and no buffered jump after release (Req 2.2)
{
  const { p, level } = setup();
  run(p, level, ['KeyI'], 1);
  const y0 = p.y;
  run(p, level, ['KeyI', 'ArrowUp'], 1);
  run(p, level, ['KeyI'], 5);
  assert(p.grounded && p.y === y0 && p.vy === 0, 'jump key while blocking: no jump');
  run(p, level, [], 10);
  assert(p.grounded && p.y === y0, 'release after the jump press: no buffered jump');
}

// No K melee, no L bolt, no absorb, no discharge while blocking (Req 2.2)
{
  const { p, level } = setup();
  run(p, level, ['KeyI'], 1);
  const e0 = p.usableEnergy;
  run(p, level, ['KeyI', 'KeyK'], 1);
  assert(p._attackFx === 0 && p._attackCooldown === 0, 'K while blocking: no melee');
  run(p, level, ['KeyI'], 1);
  run(p, level, ['KeyI', 'KeyL'], 1);
  assert(p._bolts.length === 0 && p._attackFx === 0 && p.usableEnergy === e0, 'L while blocking: no bolt, no charge spent');
  run(p, level, ['KeyI', 'KeyE', 'Space', 'KeyQ'], 10);
  assert(!p.absorbing && !p.discharging && p.usableEnergy === e0, 'E / SPACE / Q while blocking: no absorb, no charge');
  run(p, level, [], 20);
  run(p, level, ['KeyK'], 1);
  assert(p._attackFx > 0, 'control: K after the block ends does attack');
}

// No block in the air; landing with I held blocks but cannot be perfect (Req 2.8)
{
  const { p, level } = setup();
  run(p, level, ['ArrowUp'], 1);
  run(p, level, ['KeyI'], 1);
  assert(!p.grounded && !p.blocking, 'airborne with I held: not blocking');
  let airBlock = false;
  for (let i = 0; i < 120 && !p.grounded; i++) { step(p, level); if (!p.grounded && p.blocking) airBlock = true; }
  assert(!airBlock, 'never blocks during the airborne frames');
  run(p, level, ['KeyI'], 1);
  assert(p.grounded && p.blocking && p._blockPerfectOk === false, 'lands with I held: blocks, but no perfect without a fresh press');
}

// abilities.block false disables Block (Req 2.9)
{
  const { p, level } = setup({ block: false });
  run(p, level, ['KeyI'], 10);
  assert(!p.blocking, 'abilities.block false: hold I does not block');
  run(p, level, ['KeyI', 'ArrowRight'], 10);
  assert(p.vx > 0, 'abilities.block false: still walks with I held');
}

// Re-press lock: within 0.3 s of release no perfect, after 0.3 s perfect allowed (Req 3.2)
{
  const { p, level } = setup();
  run(p, level, ['KeyI'], 5);
  run(p, level, [], 10);                 // released 10 frames (≈0.17 s)
  run(p, level, ['KeyI'], 1);
  assert(p.blocking && p._blockPerfectOk === false, 're-press 0.17 s after release: no perfect');
  run(p, level, [], 18);                 // released 18 frames (= 0.3 s)
  run(p, level, ['KeyI'], 1);
  assert(p.blocking && p._blockPerfectOk === true, 're-press 0.3 s after release: perfect allowed');
  run(p, level, [], 40);
  run(p, level, ['KeyI'], 1);
  assert(p._blockPerfectOk === true, 're-press long after release: perfect allowed');
}

// Block stands a ducking Hero up
{
  const { p, level } = setup();
  run(p, level, ['ArrowDown'], 5);
  assert(p.ducking, 'ducking with Down');
  run(p, level, ['ArrowDown', 'KeyI'], 1);
  assert(p.blocking && !p.ducking, 'I while ducking: stands up and blocks');
}

// Front hit while blocking: perfect / blocked, and the push slides then decays
{
  const { p, level } = setup();
  run(p, level, ['KeyI'], 3);
  const r = p.receiveHit(level, { x: p.cx + 20, knockback: -300, kind: 'bash' });
  assert(r === 'perfect', 'front hit 3 frames after a fresh press: perfect');
  assert(p.vx === -BLOCK.PUSH, 'push set to 120 px/s away from the attacker');
  const xs = [p.x];
  run(p, level, ['KeyI'], 1); xs.push(p.x);
  run(p, level, ['KeyI'], 1); xs.push(p.x);
  assert(near(xs[1] - xs[0], -BLOCK.PUSH / 60, 1e-6), 'first frame of the push moves at the full 120 px/s');
  assert(near(xs[2] - xs[1], -BLOCK.PUSH * 0.75 / 60, 1e-6), 'second frame decays with the old ground friction');
  run(p, level, ['KeyI'], 30);
  const slide = xs[0] - p.x;
  assert(p.vx === 0 && slide > 2 && slide < 9 && p.blocking, `push stops, a short slide (${slide.toFixed(2)} px), still blocking`);
  assert(p._stunTime === 0, 'no stun from a front hit');
  run(p, level, ['KeyI'], 10);
  assert(p.receiveHit(level, { x: p.cx + 20, knockback: -300 }) === 'blocked', 'front hit long after the press: blocked');
}

// Hit from behind while blocking lands, stuns and ends the block (Req 2.7)
{
  const { p, level } = setup();
  run(p, level, ['KeyI', 'ArrowRight'], 2);
  const r = p.receiveHit(level, { x: p.cx - 20, knockback: 300, kind: 'contact' });
  assert(r === 'landed' && p._stunTime > 0, 'hit from behind while blocking: landed and stunned');
  run(p, level, ['KeyI'], 1);
  assert(!p.blocking, 'stunned: block ends');
}

held([]);
console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
