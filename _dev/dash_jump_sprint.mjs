// Tester notes 12-27: one sprint button (Shift, F still works) that charge sprints while the
// Hero has charge and is the plain sprint when he has none, and the dash jump (DASH_JUMP).
import fs from 'node:fs';
import { Player, Level, flat, held, step } from './support/headless.mjs';
import {
  DASH, DASH_JUMP, SPRINT_SPEED, TOP_GROUND_SPEED, CHARGE_JUMP_FORCE, JUMP_FORCE, STUN_DURATION, GRAVITY,
} from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }
const DT = 1 / 60;
// vy at the end of the take-off frame (gravity already applied once)
const VY_JUMP = JUMP_FORCE + GRAVITY * DT, VY_CHARGE = CHARGE_JUMP_FORCE + GRAVITY * DT;
const near = (a, b) => Math.abs(a - b) < 1e-6;
const run = (p, level, keys, n) => { const log = []; held(keys); for (let i = 0; i < n; i++) { step(p, level, DT); log.push(...p.events.splice(0)); } return log; };
function setup(energy = 20, level = flat(80), x = 200) {
  const p = new Player(x, 418);
  if (energy) p.giveEnergy(energy);
  held([]);
  for (let i = 0; i < 20; i++) step(p, level, DT);
  p.events.length = 0;
  return { p, level };
}
function wallLevel(col) {
  const cols = 80;
  const tiles = Array.from({ length: cols * 18 }, (_, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    return r >= 14 || (c === col && r >= 6) ? 16 : 0;
  });
  return new Level({ cols, tiles, playerStart: { x: 64, y: 418 } });
}
// Jump distance on flat floor: x travelled from take-off to landing.
function airDistance(p, level, keys, max = 200) {
  const x0 = p.x; let n = 0;
  held(keys); step(p, level, DT); n++;
  while (!p.grounded && n < max) { step(p, level, DT); n++; }
  return { dist: Math.abs(p.x - x0), frames: n };
}

console.log('\n1. One sprint button');
{
  const { p, level } = setup(20);
  const e0 = p.usableEnergy;
  run(p, level, ['ShiftLeft', 'ArrowRight'], 60);
  assert(p.chargeSprinting && p.vx === TOP_GROUND_SPEED, `Shift with charge: charge sprint at ${p.vx} px/s`);
  assert(p.usableEnergy < e0, `Shift charge sprint spends charge (${e0} -> ${p.usableEnergy.toFixed(3)})`);
}
{
  const { p, level } = setup(0);
  run(p, level, ['ShiftLeft', 'ArrowRight'], 60);
  assert(!p.chargeSprinting && p.running, 'Shift with no charge: plain sprint');
  assert(p.vx > SPRINT_SPEED - 1.5 && p.vx <= SPRINT_SPEED, `plain sprint ramps to ${p.vx.toFixed(2)} (<= ${SPRINT_SPEED})`);
}
{
  const { p, level } = setup(20);
  run(p, level, ['KeyF', 'ArrowRight'], 30);
  assert(p.chargeSprinting && p.vx === TOP_GROUND_SPEED, 'F still works as the sprint key');
}
{
  // a little charge: the charge sprint runs it dry, then he keeps sprinting without stopping
  const { p, level } = setup(0);
  p.setEnergyState(0.1, 0);
  let sawCharge = false, sawPlain = false, minVx = Infinity;
  held(['ShiftLeft', 'ArrowRight']);
  for (let i = 0; i < 120; i++) {
    step(p, level, DT);
    if (p.chargeSprinting) sawCharge = true; else if (sawCharge) { sawPlain = true; minVx = Math.min(minVx, p.vx); }
  }
  assert(sawCharge && sawPlain, 'charge runs out mid-sprint: charge sprint, then plain sprint');
  assert(p.usableEnergy < 0.01, `the charge is spent (${p.usableEnergy.toFixed(4)})`);
  assert(minVx > 100 && p.vx > SPRINT_SPEED - 1.5, `no stall on the hand-over (min vx ${minVx.toFixed(1)}, end ${p.vx.toFixed(1)})`);
}
{
  const { p, level } = setup(20);
  const j0 = p.chargeJumpCount;
  run(p, level, ['ShiftLeft', 'ArrowUp'], 1);
  assert(p.chargeJumpCount === j0 + 1 && near(p.vy, VY_CHARGE), 'Shift + jump with charge: charge jump');
  const q = setup(0).p;
  run(q, level, ['ShiftLeft', 'ArrowUp'], 1);
  assert(q.chargeJumpCount === 0 && near(q.vy, VY_JUMP), 'Shift + jump with no charge: plain jump, nothing spent');
}
{
  const { p, level } = setup(20);
  const e0 = p.usableEnergy;
  run(p, level, ['ArrowRight'], 60);
  assert(p.vx === 75 && p.usableEnergy === e0, 'walking (no sprint key) spends nothing');
}

console.log('\n2. Dash jump');
{
  const { p, level } = setup(0);
  run(p, level, ['KeyJ', 'ArrowRight'], 1);
  run(p, level, ['ArrowRight'], 3);
  assert(p.dashing, 'setup: mid-dash');
  const log = run(p, level, ['ArrowRight', 'ArrowUp'], 1);
  assert(!p.dashing && near(p.vy, VY_JUMP) && p.vx === DASH_JUMP.SPEED && p.dashJumping, `jump mid-dash: dash jump at ${p.vx} px/s`);
  assert(log.filter(e => e.name === 'hero-dash-jump').length === 1, 'one hero-dash-jump event');
  assert(log.find(e => e.name === 'hero-takeoff')?.from === 'dash', "hero-takeoff from 'dash'");
  // carry holds, then eases to 150
  const trace = [];
  held(['ArrowRight']);
  for (let i = 0; i < 60 && !p.grounded; i++) { step(p, level, DT); trace.push(Math.abs(p.vx)); }
  const holdN = Math.floor(DASH_JUMP.HOLD / DT) - 1;
  assert(trace.slice(0, holdN).every(v => v === DASH_JUMP.SPEED), `carry holds ${DASH_JUMP.SPEED} for the first ${holdN} frames`);
  let mono = true; for (let i = 1; i < trace.length; i++) if (trace[i] > trace[i - 1] + 1e-9) mono = false;
  assert(mono, 'carry never speeds back up');
  assert(trace.length && trace[trace.length - 1] >= TOP_GROUND_SPEED - 1e-9 && Math.max(...trace) <= DASH_JUMP.SPEED,
    `carry stays between 150 and ${DASH_JUMP.SPEED}, run momentum to the landing (last ${trace[trace.length - 1]?.toFixed(1)})`);
  run(p, level, ['ArrowRight'], 2);
  assert(p.grounded && !p.dashJumping && Math.abs(p.vx) <= TOP_GROUND_SPEED, `landed: carry ended, |vx| ${Math.abs(p.vx)} <= 150`);
}
{
  // farther than a sprint jump with the sprint key held all the way, but bounded
  const a = setup(0); run(a.p, a.level, ['ShiftLeft', 'ArrowRight'], 40);
  const sprintJump = airDistance(a.p, a.level, ['ShiftLeft', 'ArrowRight', 'ArrowUp']);
  const b = setup(0); run(b.p, b.level, ['KeyJ', 'ArrowRight'], 1); run(b.p, b.level, ['ArrowRight'], 2);
  const dashJump = airDistance(b.p, b.level, ['ArrowRight', 'ArrowUp']);
  assert(dashJump.dist > sprintJump.dist * 1.5, `dash jump ${dashJump.dist.toFixed(0)} px vs plain sprint jump ${sprintJump.dist.toFixed(0)} px (> 1.5x)`);
  assert(dashJump.dist < 230, `plain dash jump stays under 230 px (${dashJump.dist.toFixed(0)})`);
  const c = setup(20); run(c.p, c.level, ['ShiftLeft', 'ArrowRight'], 40);
  const chargeJump = airDistance(c.p, c.level, ['ShiftLeft', 'ArrowRight', 'ArrowUp']);
  const d = setup(20); run(d.p, d.level, ['KeyJ', 'ArrowRight'], 1); run(d.p, d.level, ['ArrowRight'], 2);
  const chargedDash = airDistance(d.p, d.level, ['ShiftLeft', 'ArrowRight', 'ArrowUp']);
  assert(chargedDash.dist > chargeJump.dist + 40, `charged dash jump ${chargedDash.dist.toFixed(0)} px vs charge-sprint jump ${chargeJump.dist.toFixed(0)} px (> +40)`);
}
{
  // late press: within GRACE after the dash ends
  const { p, level } = setup(0);
  run(p, level, ['KeyJ', 'ArrowRight'], 1);
  while (p.dashing) run(p, level, ['ArrowRight'], 1);
  run(p, level, ['ArrowRight'], 3);
  run(p, level, ['ArrowRight', 'ArrowUp'], 1);
  assert(p.dashJumping && p.vx === DASH_JUMP.SPEED, `jump 3 frames after the dash: still a dash jump`);
  const q = setup(0);
  run(q.p, q.level, ['KeyJ', 'ArrowRight'], 1);
  while (q.p.dashing) run(q.p, q.level, ['ArrowRight'], 1);
  run(q.p, q.level, ['ArrowRight'], Math.ceil(DASH_JUMP.GRACE / DT) + 2);
  run(q.p, q.level, ['ArrowRight', 'ArrowUp'], 1);
  assert(!q.p.dashJumping && Math.abs(q.p.vx) <= TOP_GROUND_SPEED && q.p.vy < 0, 'jump after the grace: a normal jump');
}
{
  // reversing ends the carry
  const { p, level } = setup(0);
  run(p, level, ['KeyJ', 'ArrowRight'], 1); run(p, level, ['ArrowRight'], 2);
  run(p, level, ['ArrowRight', 'ArrowUp'], 1);
  run(p, level, ['ArrowLeft'], 1);
  assert(!p.dashJumping && p.vx < 0 && Math.abs(p.vx) <= TOP_GROUND_SPEED, `reverse mid-air: carry ends, vx ${p.vx}`);
  // no key keeps it
  const q = setup(0);
  run(q.p, q.level, ['KeyJ', 'ArrowRight'], 1); run(q.p, q.level, ['ArrowRight'], 2);
  run(q.p, q.level, ['ArrowUp'], 1); run(q.p, q.level, [], 5);
  assert(q.p.dashJumping && q.p.vx === DASH_JUMP.SPEED, 'keys released mid-air: carry kept');
}
{
  // a wall ends the carry
  const level = wallLevel(14);   // wall at x = 448
  const { p } = setup(0, level, 250);
  run(p, level, ['KeyJ', 'ArrowRight'], 1); run(p, level, ['ArrowRight'], 1);
  run(p, level, ['ArrowRight', 'ArrowUp'], 1);
  let n = 0; while (p.dashJumping && n < 60) { run(p, level, ['ArrowRight'], 1); n++; }
  assert(!p.dashJumping && p.x + p.w <= 448 + 1e-6, `wall: carry ends, flush at ${(p.x + p.w).toFixed(1)}`);
}
{
  // a stun ends the carry
  const { p, level } = setup(0);
  run(p, level, ['KeyJ', 'ArrowRight'], 1); run(p, level, ['ArrowRight'], 2);
  run(p, level, ['ArrowRight', 'ArrowUp'], 1);
  p.stun(STUN_DURATION, -260);
  run(p, level, ['ArrowRight'], 1);
  assert(!p.dashJumping, 'stun mid-air: carry ends');
}
{
  // dash jump + charge (Shift held, charge left): charge jump height and the carry
  const { p, level } = setup(20);
  run(p, level, ['KeyJ', 'ArrowRight'], 1); run(p, level, ['ArrowRight'], 2);
  run(p, level, ['ShiftLeft', 'ArrowRight', 'ArrowUp'], 1);
  assert(p.dashJumping && near(p.vy, VY_CHARGE), 'Shift + dash jump with charge: charged dash jump');
}
{
  // no air dash still, and the dash keeps its cooldown
  const { p, level } = setup(0);
  run(p, level, ['ArrowUp'], 1); run(p, level, [], 5);
  run(p, level, ['KeyJ', 'ArrowRight'], 1);
  assert(!p.dashing, 'no dash in the air');
  const q = setup(0);
  run(q.p, q.level, ['KeyJ', 'ArrowRight'], 1); run(q.p, q.level, ['ArrowRight'], 2);
  run(q.p, q.level, ['ArrowRight', 'ArrowUp'], 1);
  assert(q.p._dashCd > 0 && q.p._dashCd <= DASH.COOLDOWN, 'dash cooldown still running after the dash jump');
}

console.log('\n3. Controls');
{
  const ui = fs.readFileSync(new URL('../src_scroll/ui.js', import.meta.url), 'utf8');
  assert(ui.includes("[['SHIFT'], 'SPRINT']"), "dock shows SHIFT SPRINT");
  assert(ui.includes("'DASH JUMP'"), 'dock shows the dash jump');
  assert(!ui.includes("[['F', '+'"), 'dock no longer lists F as its own button');
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
