// combat-movement-v2 task 5.2: example checks for the K combo and the air strike wired into
// the real headless Player (Player._updateCombo / _updateAttack).
// K, K, K inside the windows -> jab, cross, uppercut, three hit() calls with { x: hero.cx,
// dirX: 0, move }; a late K starts a new jab; a press in the last 0.15 s of a recovery fires
// when it ends, an earlier one is ignored, a stun drops the buffered press; K in the air ->
// one air strike per jump with the same x/y/vx/vy trace as the jump without K; the uppercut
// pushes a Drain 40 px and stops at a wall; an uppercut blocked by the Enforcer's shield does
// not push; abilities.melee false and blocking stop combo hits; the L bolt keeps its cooldown
// and a K + L frame fires only K.
// Requirements 8.1-8.10, 9.1-9.4. Pure combo machine: hero_combo.mjs (task 5.1 / 5.x).
import { Player, Level, held, Input } from './support/headless.mjs';
import { COMBO } from '../src_scroll/hero-combat.js';
import { ATTACK_COOLDOWN } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const COLS = 40, FLOOR_Y = 14 * 32, DT = 1 / 60;
// Flat floor (rows 14+ solid); optional solid wall column `wallCol` on rows 12-13.
function mk({ enemies = [], wallCol = null, abilities } = {}) {
  const tiles = Array.from({ length: COLS * 18 }, (_, i) => {
    const row = Math.floor(i / COLS), col = i % COLS;
    if (row >= 14) return 16;
    if (wallCol !== null && col === wallCol && row >= 12) return 16;
    return 0;
  });
  const level = new Level({ cols: COLS, tiles, playerStart: { x: 64, y: 418 }, enemies });
  if (abilities) level.abilities = abilities;
  return level;
}
// Player-only frame: enemies stay where they are (no patrol, no contact), so every check
// isolates the Hero's attack code.
const pstep = (p, level) => { p.update(DT, level); Input.update(); };
function setup(opts) {
  const level = mk(opts);
  const p = new Player(200, FLOOR_Y - 30);
  p.giveEnergy(20);
  held([]);
  for (let i = 0; i < 20; i++) pstep(p, level);
  return { p, level };
}
// A spy enemy: records each hit() source and the Hero's cx at that moment.
function spy(p, x, y = FLOOR_Y - 24) {
  const e = { x, y, w: 22, h: 24, alive: true, hp: 99, maxHp: 99, calls: [],
    get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
    hit(level, src) { this.calls.push({ src, heroCx: p.cx }); this.hp--; },
    update() {}, draw() {} };
  return e;
}
// Run `frames` frames; K is down on the frames listed in `kFrames` (up on the others).
// Returns the hero-hit events with the frame each fired on.
function runK(p, level, kFrames, frames, extra = []) {
  const fired = [];
  for (let f = 0; f < frames; f++) {
    held(kFrames.includes(f) ? ['KeyK', ...extra] : extra);
    p.events.length = 0;
    pstep(p, level);
    for (const ev of p.events) if (ev.name === 'hero-hit') fired.push({ f, ...ev });
  }
  held([]);
  return fired;
}

// jab -> cross -> uppercut inside the windows; hit() source is { x: hero.cx, dirX: 0, move }
{
  const { p, level } = setup();
  const e = spy(p, 239); level.enemies.push(e);
  const fired = runK(p, level, [0, 20, 40], 80);
  assert(fired.map(h => h.move).join() === 'jab,cross,uppercut', `K at 0, 20, 40: jab, cross, uppercut (${fired.map(h => h.move)})`);
  assert(e.calls.length === 3, 'three hit() calls, one per move');
  assert(e.calls.every((c, i) => c.src.x === c.heroCx && c.src.dirX === 0 && c.src.move === COMBO.MOVES[i]),
    'every source: x === hero.cx, dirX 0, move named');
  assert(fired.every(h => h.connected === true), 'hero-hit connected:true with an enemy in range');
  assert(p._attackMove === 'uppercut', '_attackMove is the last move fired');
}

// _attackFx = the move's recovery; the melee arc timer is 0.15 s
{
  const { p, level } = setup();
  const e = spy(p, 239); level.enemies.push(e);
  held(['KeyK']); pstep(p, level); held([]);
  assert(Math.abs(p._attackFx - COMBO.RECOVERY.jab) < 1e-9, '_attackFx set to the jab recovery (0.22 s)');
  assert(Math.abs(p._arcT - 0.15) < 1e-9 && p._attackAnimationProjectile === false, 'arc timer 0.15 s, not the projectile clip');
}

// A late K (after the window) is a new jab; a whiff still fires (connected false)
{
  const { p, level } = setup();
  const fired = runK(p, level, [0, 14 + 24 + 5], 60);
  assert(fired.map(h => h.move).join() === 'jab,jab', `K after the 0.4 s window: jab again (${fired.map(h => h.move)})`);
  assert(fired.every(h => h.connected === false && h.result === undefined), 'no enemy in range: connected false');
}

// Buffer: a press in the last 0.15 s of the jab recovery fires the cross when it ends
{
  const { p, level } = setup();
  const fired = runK(p, level, [0, 11], 40);
  assert(fired.length === 2 && fired[1].move === 'cross' && fired[1].f === 14,
    `K 11 frames into the jab: cross fires at the end of recovery, frame 14 (${fired.map(h => h.move + '@' + h.f)})`);
}
{
  const { p, level } = setup();
  const fired = runK(p, level, [0, 2], 60);
  assert(fired.length === 1, 'K 2 frames into the jab (recovery left > 0.15 s): ignored');
}
{
  const { p, level } = setup();
  const fired = [];
  for (let f = 0; f < 40; f++) {
    held(f === 0 || f === 11 ? ['KeyK'] : []);
    if (f === 12) p._stunTime = 1;
    p.events.length = 0; pstep(p, level);
    for (const ev of p.events) if (ev.name === 'hero-hit') fired.push(ev.move);
  }
  held([]);
  assert(fired.join() === 'jab', 'a buffered press is dropped when the Hero is stunned before it fires');
}

// Air strike: once per jump, through hit(), and the motion trace is unchanged (Req 9.1-9.4)
{
  const jump = withK => {
    const { p, level } = setup();
    const e = spy(p, 239, FLOOR_Y - 60); level.enemies.push(e);
    const trace = [], fired = [];
    for (let f = 0; f < 150; f++) {
      const keys = [];
      if (f === 0 || f === 75) keys.push('ArrowUp');           // two jumps
      if (withK && f % 2 === 1 && f < 140) keys.push('KeyK');  // K tapped every other frame
      held(keys);
      p.events.length = 0; pstep(p, level);
      for (const ev of p.events) if (ev.name === 'hero-hit') fired.push({ f, move: ev.move, grounded: p.grounded });
      trace.push([p.x, p.y, p.vx, p.vy].join());
    }
    held([]);
    return { trace, fired, e };
  };
  const a = jump(true), b = jump(false);
  const air = a.fired.filter(h => h.move === 'air-strike');
  assert(air.length === 2 && air[0].f < 75 && air[1].f >= 75, `one air strike per jump (${air.map(h => h.f)})`);
  assert(air.every(h => !h.grounded), 'air strikes fire only while airborne');
  assert(a.e.calls.filter(c => c.src.move === 'air-strike').length === 2, 'each air strike calls hit() once with move air-strike');
  assert(a.trace.every((t, i) => t === b.trace[i]), 'x, y, vx, vy trace identical to the same jumps without K');
}

// The finisher (uppercut id, now a lightning shock) knocks a Drain COMBO.PUSH px away from the Hero
{
  const { p, level } = setup({ enemies: [{ type: 'drain', x: 239, y: FLOOR_Y - 24, patrolLeft: 0, patrolRight: 1200, speed: 0 }] });
  const d = level.enemies[0]; d.hp = d.maxHp = 10;
  const fired = runK(p, level, [0, 20, 40], 80);
  assert(fired.map(h => h.move).join() === 'jab,cross,uppercut', 'combo on a Drain');
  assert(d.x === 239 + COMBO.PUSH && d.hp === 7, `finisher shock knocked the Drain ${COMBO.PUSH} px (x ${d.x}), three hits landed`);
}
// ... but not into a wall (solid column at x 288..320)
{
  const { p, level } = setup({ wallCol: 9, enemies: [{ type: 'drain', x: 239, y: FLOOR_Y - 24, patrolLeft: 0, patrolRight: 1200, speed: 0 }] });
  const d = level.enemies[0]; d.hp = d.maxHp = 10;
  runK(p, level, [0, 20, 40], 80);
  assert(d.x > 239 && d.x + d.w <= 288, `uppercut next to a wall: pushed short of it (x ${d.x}, right edge ${d.x + d.w})`);
}

// An uppercut blocked by the Enforcer's shield does not push him
{
  const { p, level } = setup({ enemies: [{ type: 'enforcer', x: 240, y: FLOOR_Y - 46, patrolLeft: 100, patrolRight: 600, facing: -1 }] });
  const en = level.enemies[0];
  const x0 = en.x, hp0 = en.hp;
  assert(Math.hypot(en.cx - p.cx, en.cy - p.cy) < 65 && p.cx < en.cx, 'Enforcer in range, Hero on his front (west) side');
  const fired = runK(p, level, [0, 20, 40], 80);
  const up = fired.find(h => h.move === 'uppercut');
  assert(up && up.result === 'blocked' && up.connected, 'uppercut into his shield: result blocked');
  assert(en.x === x0 && en.hp === hp0, 'blocked uppercut: no push, no HP lost');
}

// abilities.melee false: no combo hits
{
  const { p, level } = setup({ abilities: { melee: false } });
  const e = spy(p, 239); level.enemies.push(e);
  const fired = runK(p, level, [0, 20, 40], 80);
  assert(fired.length === 0 && e.calls.length === 0 && p._attackFx === 0, 'abilities.melee false: no hits, no hero-hit');
}

// Blocking: no combo hits
{
  const { p, level } = setup();
  const e = spy(p, 239); level.enemies.push(e);
  const fired = runK(p, level, [1, 21, 41], 80, ['KeyI']);
  assert(p.blocking && fired.length === 0 && e.calls.length === 0, 'holding I: K throws nothing');
}

// L bolt keeps ATTACK_COOLDOWN; a K + L frame fires only K
{
  const { p, level } = setup();
  held(['KeyK', 'KeyL']); pstep(p, level);
  assert(p._bolts.length === 0 && p._attackMove === 'jab', 'K + L on one frame: the jab fires, no bolt');
  held([]); pstep(p, level);
  held(['KeyL']); pstep(p, level);
  assert(p._bolts.length === 1 && p._attackAnimationProjectile, 'L right after a jab: the bolt fires');
  held([]); for (let i = 0; i < 9; i++) pstep(p, level);
  held(['KeyL']); pstep(p, level);
  assert(p._bolts.length <= 1 && p._attackCooldown > 0, 'L again inside ATTACK_COOLDOWN: no second bolt');
  held([]); for (let i = 0; i < Math.ceil(ATTACK_COOLDOWN * 60); i++) pstep(p, level);
  const n = p._bolts.length;
  held(['KeyL']); pstep(p, level);
  assert(p._bolts.length === n + 1, 'L after the cooldown: fires again');
  held([]);
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
