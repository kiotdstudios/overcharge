// Hero melee: the K combo (jab, cross, uppercut), the air strike and the
// uppercut push. Pure logic with no Player, canvas or audio code, so the suites
// in _dev/ can drive it without a level. player.js calls comboStep once per
// frame and pushEnemy when an uppercut lands.
// Spec: .kiro/specs/combat-movement-v2/ (Requirements 8 and 9).
//
// This module imports only constants.js, so Node can load it without the
// Image stub in _dev/support/headless.mjs.

import { TILE } from './constants.js';

// Every combo number in one place (Req 8.6; the numbers are RECOMMENDED).
//   RECOVERY : seconds after a move fires before the next one can fire;
//   WINDOW   : seconds after a recovery ends in which K continues the Combo;
//   BUFFER   : a press in the last BUFFER s of a recovery fires when it ends;
//   PUSH     : px the finisher shock knocks an enemy back (Req 8.8; was 40 for
//              the old uppercut, raised after playtest so the knockback buys
//              the player room to attack).
// The third move keeps the id 'uppercut' (clips, juice and saves key on it),
// but it plays as a short lightning shock, see SHOCK.
export const COMBO = Object.freeze({
  MOVES: Object.freeze(['jab', 'cross', 'uppercut']),
  RECOVERY: Object.freeze({ jab: 0.22, cross: 0.25, uppercut: 0.45, 'air-strike': 0.3 }),
  WINDOW: 0.4, BUFFER: 0.15, PUSH: 104,
});

// The combo finisher (playtest 2026-12-27: "change the uppercut to a small
// lightning shock that adds a knockback"). A burst centred FORWARD px in front
// of the Hero at LIFT px above his feet (the drawn chest) hits every live enemy
// whose body is within RADIUS px of that centre, and knocks each one that took
// the hit COMBO.PUSH px away at KNOCK_SPEED px/s (whole px per frame).
//   FX_TIME : s the burst is drawn.
export const SHOCK = Object.freeze({
  RADIUS: 78, FORWARD: 24, LIFT: 34, KNOCK_SPEED: 660, FX_TIME: 0.34,
});

// Closest distance from (x, y) to box b ({ x, y, w, h }); 0 inside it.
export function boxDistance(b, x, y) {
  const dx = Math.max(b.x - x, 0, x - (b.x + b.w));
  const dy = Math.max(b.y - y, 0, y - (b.y + b.h));
  return Math.hypot(dx, dy);
}

// Combo state.
//   step     : index in MOVES of the last ground move fired, -1 = none.
//              After an uppercut it stays 2, so the next press is a jab.
//              After an air strike it is reset to -1, so the next ground press
//              is a jab (the air strike is not part of the ground chain).
//   recover  : seconds of recovery left, 0 = free to fire.
//   window   : seconds of Combo window left, 0 = closed.
//   buffered : a press came in the last BUFFER s of the recovery.
//   move     : the last move fired (kept for the animation), null = none.
export function newCombo() {
  return { step: -1, recover: 0, window: 0, buffered: false, move: null };
}

// One frame of the combo machine. Pure: returns { c, fire } with a NEW state
// object and never mutates `c`. `fire` is the move that fires this frame
// ('jab' | 'cross' | 'uppercut' | 'air-strike') or null.
//   pressed  : K went down this frame;
//   airborne : the Hero is off the ground;
//   airUsed  : an air strike already fired in this airborne period (Req 9.2);
//              the caller owns that flag and resets it on landing.
// Order within a frame:
//   1. recover counts down; the frame it reaches 0 the window opens at WINDOW
//      (not counted down on that frame). Otherwise the window counts down.
//   2. a press with 0 < recover <= BUFFER (after step 1) is buffered; a press
//      earlier in the recovery is ignored.
//   3. with recover === 0 and (pressed or buffered): airborne fires
//      'air-strike' once per airborne period, else nothing; on the ground the
//      move is MOVES[step + 1] while the window is open and step < 2,
//      otherwise 'jab'.
//   4. a fired move sets step, recover = RECOVERY[move], window = 0 and
//      clears the buffer.
export function comboStep(c, { pressed = false, airborne = false, airUsed = false } = {}, dt = 0) {
  const s = { ...newCombo(), ...c };
  const h = Number.isFinite(dt) && dt > 0 ? dt : 0;

  if (s.recover > 0) {
    s.recover = Math.max(0, s.recover - h);
    if (s.recover === 0) s.window = COMBO.WINDOW;
  } else {
    s.window = Math.max(0, s.window - h);
  }

  if (pressed && s.recover > 0) {
    if (s.recover <= COMBO.BUFFER) s.buffered = true;
    return { c: s, fire: null };
  }
  if (s.recover > 0 || !(pressed || s.buffered)) return { c: s, fire: null };

  let move;
  let step;
  if (airborne) {
    if (airUsed) {
      s.buffered = false; // a used-up air press is dropped, never kept for landing
      return { c: s, fire: null };
    }
    move = 'air-strike';
    step = -1;
  } else {
    step = s.window > 0 && s.step < 2 ? s.step + 1 : 0;
    move = COMBO.MOVES[step];
  }
  s.step = step;
  s.move = move;
  s.recover = COMBO.RECOVERY[move];
  s.window = 0;
  s.buffered = false;
  return { c: s, fire: move };
}

// Grounded Enemy (glossary): Drain, Patrol, Wheel Drone or Enforcer, never a
// Sky Sentry. How each Level.enemies instance is told apart (no instanceof, so
// this module does not import entities.js):
//   Enforcer      type 'enforcer';
//   Wheel Drone   type 'wheel-drone' (extends DrainEnemy);
//   Sky Sentry    type 'sky-sentry' (level entries 'drone' and 'sky-sentry');
//   DrainEnemy and PatrolEnemy set no `type` at all, so an untyped enemy is
//   grounded unless it has the hover base `_baseY` of the legacy DroneEnemy
//   (which Level no longer builds, but the class still exists).
// Raw level entries also work: 'drain' and 'patrol' are grounded.
// Any other type is treated as not grounded, so an unknown enemy is never pushed.
const GROUNDED_TYPES = new Set(['drain', 'patrol', 'wheel-drone', 'enforcer']);
export function isGroundedEnemy(e) {
  if (!e) return false;
  if (e.type === undefined || e.type === null) return !('_baseY' in e);
  return GROUNDED_TYPES.has(e.type);
}

// Push `enemy` up to `dist` px in direction `dir` (sign used; 0 = no push),
// 1 px at a time, and return the px actually moved (0..dist). Each step stops
// before it would:
//   - put a solid tile at the leading edge, 2 px from the top or bottom;
//   - overlap a crate or a closed gate;
//   - leave the floor: no solid tile 2 px below the leading foot;
//   - leave [patrolLeft, patrolRight] (a missing or non-numeric bound is
//     unlimited).
// Same probes as obstacleAhead in enforcer.js, with the ledge check always on.
// Only `enemy.x` changes. A Sky Sentry (or any non-Grounded Enemy) is never
// pushed. An enemy whose feet are not on a solid tile (for example one standing
// on a one-way platform, which solidAt does not count) cannot be pushed: that is
// the safe side of the ledge rule.
export function pushEnemy(enemy, dir, dist, level) {
  if (!enemy || !level || !isGroundedEnemy(enemy)) return 0;
  const d = Math.sign(Number(dir) || 0);
  const total = Number(dist);
  if (d === 0 || !(total > 0)) return 0;
  const left = Number.isFinite(enemy.patrolLeft) ? enemy.patrolLeft : -Infinity;
  const right = Number.isFinite(enemy.patrolRight) ? enemy.patrolRight : Infinity;
  const solid = (x, y) => level.solidAt(Math.floor(x / TILE), Math.floor(y / TILE));
  const { y, w, h } = enemy;
  const overlaps = (nx, o) => nx < o.x + o.w && nx + w > o.x && y < o.y + o.h && y + h > o.y;

  let moved = 0;
  while (moved < total) {
    const s = Math.min(1, total - moved);
    const next = enemy.x + d * s;
    if (next < left || next + w > right) break;
    const edge = d > 0 ? next + w : next;
    if (solid(edge, y + 2) || solid(edge, y + h - 2)) break;
    if ((level.crates || []).some(cr => overlaps(next, cr))) break;
    if ((level.gates || []).some(g => !g.open && overlaps(next, g))) break;
    if (!solid(edge, y + h + 2)) break;
    enemy.x = next;
    moved += s;
  }
  return moved;
}

// Can the finisher shock knock this enemy back? Grounded Enemies (pushEnemy
// rules), the MIOR roster except turrets (static) and the boss, and the Elite
// Operative. The legacy hover drones and the Sky Sentry are hit but not moved:
// they fly back to a fixed anchor, so a shove would only snap back.
export function canKnock(e) {
  if (!e || e.alive === false) return false;
  if (isGroundedEnemy(e)) return true;
  if (e.spec && typeof e.spec === 'object') return !e.spec.static && e.brain !== 'boss' && e.type !== 'boss';
  return e.type === 'elite-operative';
}

// Knock `enemy` up to `dist` px in direction `dir` and return the px moved.
// Grounded Enemies go through pushEnemy (patrol bounds included). Others step
// 1 px at a time and stop before a solid tile at the leading edge, a crate or
// a closed gate and, unless they fly, before the floor runs out under the
// leading foot. Their patrol range grows to cover where they land, so a MIOR
// unit is never left outside its own leash and stuck there.
export function knockEnemy(enemy, dir, dist, level) {
  if (!enemy || !level) return 0;
  if (isGroundedEnemy(enemy)) return pushEnemy(enemy, dir, dist, level);
  if (!canKnock(enemy)) return 0;
  const d = Math.sign(Number(dir) || 0);
  const total = Number(dist);
  if (d === 0 || !(total > 0)) return 0;
  const solid = (x, y) => level.solidAt(Math.floor(x / TILE), Math.floor(y / TILE));
  const fly = !!enemy.spec?.fly;
  const { y, w, h } = enemy;
  const overlaps = (nx, o) => nx < o.x + o.w && nx + w > o.x && y < o.y + o.h && y + h > o.y;
  let moved = 0;
  while (moved < total) {
    const s = Math.min(1, total - moved);
    const next = enemy.x + d * s;
    const edge = d > 0 ? next + w : next;
    if (solid(edge, y + 2) || solid(edge, y + h - 2)) break;
    if ((level.crates || []).some(cr => overlaps(next, cr))) break;
    if ((level.gates || []).some(g => !g.open && overlaps(next, g))) break;
    if (!fly && !solid(edge, y + h + 2)) break;
    enemy.x = next;
    moved += s;
  }
  if (moved > 0) {
    if (Number.isFinite(enemy.patrolLeft)) enemy.patrolLeft = Math.min(enemy.patrolLeft, enemy.x);
    if (Number.isFinite(enemy.patrolRight)) enemy.patrolRight = Math.max(enemy.patrolRight, enemy.x + w);
  }
  return moved;
}
