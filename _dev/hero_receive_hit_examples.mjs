// combat-movement-v2 task 2.1: example checks for Player.receiveHit and player.events.
// The four results (dodged, blocked, perfect, landed), the dead no-op, the front rule,
// the block push and events, and that 'landed' equals the old stun(STUN_DURATION, kb)
// plus scatter(level) on a copy of the same Hero. Property suite: hero_hit_handler.mjs.
import { Player, flat } from './support/headless.mjs';
import { STUN_DURATION, BLOCK } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const level = flat();
function hero(setup = {}) {
  const p = new Player(200, 418);
  p.grounded = true;
  p.giveEnergy(5);
  Object.assign(p, setup);
  return p;
}
const usable = p => p.usableEnergy ?? (p.charge + p.bankedPips * 10);

// Fresh fields
{
  const p = new Player(0, 0);
  assert(p.blocking === false && p.dashing === false && p.skidding === false, 'new Player: not blocking, dashing or skidding');
  assert(p._dashCd === 0 && p._immuneT === 0 && p.blockHitT === 0 &&
    p._combo && p._combo.step === -1 && p._combo.recover === 0 && p._combo.window === 0 && !p._combo.buffered,
    'new Player: dash cooldown, immunity, blockHitT 0, no combo in progress');
  assert(Array.isArray(p.events) && p.events.length === 0, 'new Player: empty events');
  assert(p._blockReleasedT === Infinity && p._blockPerfectOk === false, 'new Player: first block press may be perfect (released long ago)');
}

// Dead: no effect
{
  const p = hero({ dead: true });
  const before = [p.vx, p._stunTime, usable(p), level.pickups.length];
  const r = p.receiveHit(level, { x: p.cx + 10, knockback: 300, kind: 'contact' });
  assert(r === 'landed', 'dead: returns landed');
  assert(p.vx === before[0] && p._stunTime === before[1] && usable(p) === before[2] && level.pickups.length === before[3], 'dead: no stun, knockback or charge loss');
}

// Dodged
{
  const p = hero({ _immuneT: 0.1, blocking: true });
  const e0 = usable(p);
  const r = p.receiveHit(level, { x: p.cx + 10, knockback: 300, kind: 'contact' });
  assert(r === 'dodged', 'immune: dodged (wins over blocking)');
  assert(p.vx === 0 && p._stunTime === 0 && usable(p) === e0 && p.events.length === 0, 'dodged: no stun, knockback, charge loss or event');
}

// Blocked (front, press too old)
{
  const p = hero({ blocking: true, _blockPerfectOk: true, _blockPressT: 0.5 });
  const e0 = usable(p);
  const r = p.receiveHit(level, { x: p.cx + 10, knockback: -300, kind: 'bash' });
  assert(r === 'blocked', 'blocking, front hit, press 0.5 s old: blocked');
  assert(p.vx === -BLOCK.PUSH && p._stunTime === 0 && usable(p) === e0, 'blocked: pushed back at 120 px/s, no stun, no charge loss');
  assert(p.events.length === 1 && p.events[0].name === 'hero-block' && p.blockHitT > 0, 'blocked: hero-block event and blockHitT set');
}

// Perfect
{
  const p = hero({ blocking: true, _blockPerfectOk: true, _blockPressT: 0.1, _facingRight: false });
  const r = p.receiveHit(level, { x: p.cx - 10, knockback: 300, kind: 'ram' });
  assert(r === 'perfect', 'facing left, hit from left, press 0.1 s: perfect');
  assert(p.vx === BLOCK.PUSH && p.events[0].name === 'hero-perfect-block', 'perfect: pushed right (away), hero-perfect-block event');
}
{
  const p = hero({ blocking: true, _blockPerfectOk: false, _blockPressT: 0.05 });
  assert(p.receiveHit(level, { x: p.cx + 5, knockback: -300 }) === 'blocked', 'perfect not allowed (re-press lock): blocked');
}
{
  const p = hero({ blocking: true, _blockPerfectOk: true, _blockPressT: 0 });
  assert(p.receiveHit(level, { x: p.cx, knockback: 300 }) === 'perfect', 'hit exactly level with centre counts as front');
  const q = hero({ blocking: true, _blockPerfectOk: true, _blockPressT: 0 });
  assert(q.receiveHit(level, { knockback: 300 }) === 'perfect', 'missing x while blocking counts as front');
}

// Behind while blocking → landed; landed equals old stun + scatter
function oldPath(setup, kb) {
  const p = hero(setup);
  const r0 = Math.random; Math.random = () => 0.5;
  p.stun(STUN_DURATION, kb); p.scatter(level);
  Math.random = r0;
  return p;
}
for (const [label, setup, x, kb] of [
  ['not blocking, hit from front', {}, 1, -300],
  ['blocking, hit from behind', { blocking: true, _blockPerfectOk: true, _blockPressT: 0 }, -1, 420],
  ['not blocking, no knockback', {}, -1, 0],
]) {
  const ref = oldPath(setup, kb);
  const p = hero(setup);
  const n0 = level.pickups.length;
  const r0 = Math.random; Math.random = () => 0.5;
  const r = p.receiveHit(level, { x: p.cx + x * 10, knockback: kb, kind: 'contact' });
  Math.random = r0;
  assert(r === 'landed', `${label}: landed`);
  assert(p.vx === ref.vx && p.vy === ref.vy && p._stunTime === ref._stunTime && p._hurtFlash === ref._hurtFlash &&
    usable(p) === usable(ref) && p.dead === ref.dead && level.pickups.length === n0 + 1,
    `${label}: same stun, knockback and scatter as the old path`);
  // Since task 10.7 (Chief fix 1) a landed hit pushes one feedback-only 'hero-hurt' event
  // (juice: impact + red/white sparks); dir is the way he is knocked, toward the hit side's far edge.
  const want = Math.sign(kb) || (x > 0 ? -1 : 1);
  const hev = p.events[0];
  assert(p.events.length === 1 && hev.name === 'hero-hurt' && hev.dir === want && hev.x === p.cx - want * p.w / 2,
    `${label}: one hero-hurt event, dir ${want}, at the side that was hit (${JSON.stringify(p.events.map(e => [e.name, e.dir]))})`);
}

// Events cap
{
  const p = hero();
  for (let i = 0; i < 20; i++) p._emit('e' + i, { i });
  assert(p.events.length === 12 && p.events[0].name === 'e8' && p.events[11].i === 19, 'events capped at 12, oldest dropped');
  assert(p.events[0].x === p.cx && typeof p.events[0].y === 'number', 'event carries x = cx and a chest y');
}

// Timers count down in update(); block clocks harmless when never blocking
{
  const p = hero({ _immuneT: 0.1, _dashCd: 0.5, blockHitT: 0.2 });
  for (let i = 0; i < 60; i++) p.update(1 / 60, level);
  assert(p._immuneT === 0 && p._dashCd === 0 && p.blockHitT === 0, 'immunity, dash cooldown and blockHitT count down to 0');
  assert(p._blockPressT === 0 && p._blockReleasedT === Infinity && p.blocking === false, 'block clocks idle while not blocking');
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
