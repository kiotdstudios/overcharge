// Bolt vs tall-art enemies (Diel 2026-12-27: "projectile effect didn't hurt anyone").
// The hero's L bolt flies at BOLT_HAND_ABOVE_FEET (46 px) over his feet. MIOR,
// Elite and Enforcer art stands 64-152 px tall over a 36-104 px physics box, so
// the bolt visibly struck the torso and passed over the box: no hit() call, no
// damage. Each now exposes hurtBox() (its drawn body) and ElectricBolt tests it.
import assert from 'node:assert/strict';
import { flat } from './support/headless.mjs';
import { ElectricBolt } from '../src_scroll/entities.js';
import { MiorEnemy, MIOR_TYPES, MIOR_SPECS } from '../src_scroll/mior-enemies.js';
import { EliteOperative } from '../src_scroll/elite-operative.js';
import { Enforcer } from '../src_scroll/enforcer.js';

const HAND = 46, FLOOR = 448, DT = 1 / 60;
let pass = 0, fail = 0;
const check = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL', m); } };

function shoot(make, label) {
  const level = flat(60);
  const e = make();
  level.enemies = [e];
  const air = e.spec?.fly || e.art?.kind === 'air';
  // Hero stands 140 px to the left on the same floor (air units: hand level with the body), facing right.
  const y = air ? e.cy : FLOOR - HAND;
  const bolt = new ElectricBolt(e.x - 140, y, 320, 0);
  const hp0 = e.hp;
  for (let f = 0; f < 120 && bolt.alive; f++) bolt.update(DT, level, level.enemies);
  check(bolt.endedBy === 'enemy' || bolt.endedBy === 'kill', `${label}: bolt at hand height lands (endedBy ${bolt.endedBy})`);
  check(e.hp === hp0 - 1, `${label}: one HP taken (${hp0} -> ${e.hp})`);
  return e;
}

for (const type of MIOR_TYPES) {
  const s = MIOR_SPECS[type];
  const air = !!s.fly;
  // Facing away from the hero (into the back), so a guard's front block is not what is measured.
  const e = shoot(() => new MiorEnemy({ type, x: 900, y: air ? FLOOR - 120 : FLOOR - s.h, facing: 1 }), type);
  const hb = e.hurtBox();
  check(hb.y <= e.y && hb.y + hb.h >= e.y + e.h && hb.x <= e.x && hb.x + hb.w >= e.x + e.w, `${type}: hurtBox contains the physics box`);
}
shoot(() => new EliteOperative({ x: 900, y: FLOOR - 36, facing: 1 }), 'elite-operative');
shoot(() => new Enforcer({ x: 900, y: FLOOR - 46, facing: 1 }), 'enforcer');

// The regression itself: the old point-in-physics-box test misses a grunt at hand height.
{
  const g = new MiorEnemy({ type: 'security-grunt', x: 900, y: FLOOR - 40 });
  const handY = FLOOR - HAND;
  check(handY < g.y, 'grunt: hand height is above the 40 px physics box (why the bolt passed through)');
  const hb = g.hurtBox();
  check(handY >= hb.y && handY <= hb.y + hb.h, 'grunt: hand height is inside the drawn-body hurtBox');
}

console.log(`bolt_hurtbox: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
