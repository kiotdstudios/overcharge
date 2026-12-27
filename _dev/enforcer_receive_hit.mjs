// combat-movement-v2 task 2.3: example checks that Enforcer.tryContact goes through
// Player.receiveHit (Req 1.1, 1.5, 1.6, 3.3, 3.4), with a real headless Player.
// Block and dash input is task 3.x, so the Player's block/dash fields are set directly.
//   rush into a blocking Hero (old press)   -> recover, cooldown, no stun
//   rush into a fresh press (perfect)       -> stagger + enforcer-impact, cooldown, no stun
//   rush into a dashing Hero (_immuneT > 0) -> keeps rushing, no cooldown, no stun, no event
//   rush into a plain Hero                  -> landed as before: stun 420 knockback, scatter, recover
//   patrol contact blocked / perfect        -> cooldown only, mode stays patrol
// headless.mjs first: it stubs Image, which electricity.js (imported by enforcer.js) needs.
import { Player, flat } from './support/headless.mjs';
import { Enforcer, ENFORCER } from '../src_scroll/enforcer.js';
import { STUN_DURATION, STUN_COOLDOWN, BLOCK } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const FLOOR_Y = 14 * 32;

// Enforcer at x 200 facing right; the Hero overlaps his right edge, facing left (toward him).
function rig(mode, heroSetup = {}) {
  const level = flat();
  const e = new Enforcer({ x: 200, y: FLOOR_Y - ENFORCER.H, patrolLeft: 0, patrolRight: 1280, facing: 1 });
  e._setMode(mode);
  e.rushDist = 0;
  const p = new Player(0, 0);
  p.x = e.x + e.w - 4;
  p.y = FLOOR_Y - p.h;
  p.grounded = true;
  p._facingRight = false;
  p.giveEnergy(5);
  Object.assign(p, heroSetup);
  level.enemies = [e];
  return { level, e, p };
}
const usable = p => p.usableEnergy ?? (p.charge + p.bankedPips * 10);
const names = e => e.events.map(v => v.name);

// Blocked rush -> recover
{
  const { level, e, p } = rig('rush', { blocking: true, _blockPerfectOk: true, _blockPressT: 0.5 });
  const e0 = usable(p);
  e.tryContact(p, level);
  assert(e.mode === 'recover', 'blocked rush: Enforcer goes to recover');
  assert(e._cooldown === STUN_COOLDOWN && e.bashT === ENFORCER.BASH_TIME, 'blocked rush: contact cooldown and bash clip');
  assert(names(e).join() === 'enforcer-bash' && e.events[0].blocked === true, 'blocked rush: enforcer-bash event marked blocked');
  assert(p._stunTime === 0 && usable(p) === e0 && p.vx === BLOCK.PUSH, 'blocked rush: Hero not stunned, keeps charge, pushed away at 120 px/s');
  assert(p.events.some(v => v.name === 'hero-block'), 'blocked rush: hero-block event');
}

// Perfect-blocked rush -> stagger
{
  const { level, e, p } = rig('rush', { blocking: true, _blockPerfectOk: true, _blockPressT: 0.05 });
  const e0 = usable(p);
  e.tryContact(p, level);
  assert(e.mode === 'stagger' && e.modeT === 0, 'perfect-blocked rush: Enforcer staggers');
  assert(e._cooldown === STUN_COOLDOWN && e.bashT === 0, 'perfect-blocked rush: cooldown, no bash clip (stagger shows the hit clip)');
  const ev = e.events[0];
  assert(names(e).join() === 'enforcer-impact' && ev.obstacle === 'perfect-block' && ev.x === e.x + e.w && ev.dir === 1,
    'perfect-blocked rush: enforcer-impact at his front edge, like a wall stagger');
  assert(p._stunTime === 0 && usable(p) === e0, 'perfect-blocked rush: Hero not stunned, keeps charge');
  assert(p.events.some(v => v.name === 'hero-perfect-block'), 'perfect-blocked rush: hero-perfect-block event');
  // A stagger after a perfect block lasts STAGGER, then patrol with the rush cooldown.
  for (let i = 0; i < Math.ceil(ENFORCER.STAGGER * 60) + 2; i++) e.update(1 / 60, level, p);
  assert(e.mode === 'patrol', 'perfect-blocked rush: stagger ends back in patrol');
}

// Dodged rush -> passes through
{
  const { level, e, p } = rig('rush', { _immuneT: 0.2 });
  const e0 = usable(p), n0 = level.pickups.length;
  e.tryContact(p, level);
  assert(e.mode === 'rush', 'dodged rush: Enforcer keeps rushing');
  assert(e._cooldown === 0 && e.bashT === 0 && e.events.length === 0, 'dodged rush: no cooldown, no bash, no event');
  assert(p._stunTime === 0 && p.vx === 0 && usable(p) === e0 && level.pickups.length === n0, 'dodged rush: Hero not stunned, not pushed, no scatter');
  // Rush on through the immune Hero: every overlapping frame is dodged, he keeps going.
  const x0 = e.x;
  for (let i = 0; i < 6; i++) { e.update(1 / 60, level, p); e.tryContact(p, level); }
  assert(e.mode === 'rush' && e.x > x0 && p._stunTime === 0, 'dodged rush: several frames later still rushing past him, Hero untouched');
}

// Landed rush -> as before
{
  const { level, e, p } = rig('rush');
  const ref = new Player(0, 0);
  Object.assign(ref, { x: p.x, y: p.y, grounded: true, _facingRight: false }); ref.giveEnergy(5);
  const r0 = Math.random; Math.random = () => 0.5;
  ref.stun(STUN_DURATION, 1 * ENFORCER.KNOCKBACK); ref.scatter(flat());
  const n0 = level.pickups.length;
  // Task 7.1 replaced the empty _enterHuntHook with _enterHunt (Req 10.1): spy on it.
  let hook = 0; const enter = e._enterHunt.bind(e); e._enterHunt = () => { hook++; enter(); };
  e.tryContact(p, level);
  Math.random = r0;
  assert(e.mode === 'recover', 'landed rush: Enforcer goes to recover');
  assert(e._cooldown === STUN_COOLDOWN && e.bashT === ENFORCER.BASH_TIME, 'landed rush: cooldown and bash clip');
  assert(names(e).join() === 'enforcer-bash' && e.events[0].blocked === undefined && e.events[0].dir === 1, 'landed rush: plain enforcer-bash event');
  assert(p._stunTime === ref._stunTime && p.vx === ref.vx && p.vy === ref.vy && usable(p) === usable(ref) && level.pickups.length === n0 + 1,
    'landed rush: same stun, 420 knockback and scatter as the old stun + scatter path');
  assert(hook === 1 && e.phase === 'hunt', 'landed rush: Hunt entry called once, phase hunt');
}

// Hook only on landed
{
  let hook = 0;
  for (const setup of [{ blocking: true, _blockPerfectOk: true, _blockPressT: 0.5 },
                       { blocking: true, _blockPerfectOk: true, _blockPressT: 0 }, { _immuneT: 0.1 }]) {
    const { level, e, p } = rig('rush', setup);
    const enter = e._enterHunt.bind(e); e._enterHunt = () => { hook++; enter(); };
    e.tryContact(p, level);
    if (e.phase !== 'patrol') hook++;
  }
  assert(hook === 0, 'Hunt entry not called on blocked / perfect / dodged, phase stays patrol');
}

// Patrol contact (not rushing)
{
  const { level, e, p } = rig('patrol', { blocking: true, _blockPerfectOk: true, _blockPressT: 0.05 });
  e.tryContact(p, level);
  assert(e.mode === 'patrol' && e._cooldown === STUN_COOLDOWN && e.events.length === 0 && p._stunTime === 0,
    'perfect-blocked patrol contact: cooldown only, still patrolling');
}
{
  const { level, e, p } = rig('patrol', { blocking: true, _blockPerfectOk: true, _blockPressT: 0.5 });
  e.tryContact(p, level);
  assert(e.mode === 'patrol' && e._cooldown === STUN_COOLDOWN && names(e).join() === 'enforcer-bash' && p._stunTime === 0,
    'blocked patrol contact: cooldown and bash, still patrolling');
}
{
  const { level, e, p } = rig('patrol');
  e.tryContact(p, level);
  // Task 7.1 (Req 10.1): a landed contact now starts the Hunt, so he chases
  // instead of patrolling on (was: e.mode === 'patrol').
  assert(e.phase === 'hunt' && e.mode === 'chase' && e._cooldown === STUN_COOLDOWN && p._stunTime === STUN_DURATION,
    'landed patrol contact: Hero stunned, cooldown, Enforcer enters the Hunt (chase)');
}
// Blocking but facing away: the hit is from behind and lands
{
  const { level, e, p } = rig('rush', { blocking: true, _blockPerfectOk: true, _blockPressT: 0, _facingRight: true });
  e.tryContact(p, level);
  assert(e.mode === 'recover' && p._stunTime === STUN_DURATION, 'blocking with his back to the rush: lands, Enforcer recovers');
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
