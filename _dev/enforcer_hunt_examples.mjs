// combat-movement-v2 task 7.1: example checks for the Enforcer's Hunt core
// (Req 10.1, 10.2, 10.4, 10.5, 10.6, 10.7, 11.1-11.3, 11.11, 12.1-12.3), with a
// real headless Player (receiveHit is the real one). The Player is placed by hand
// and not stepped, so every run is deterministic; the Enforcer is driven with
// e.update(dt, level, player) then e.tryContact(player, level), as Level.update does.
// The slam body is task 7.3; here it only has to end. The bash (task 7.2) has its own
// suite, _dev/enforcer_bash_examples.mjs.
// headless.mjs first: it stubs Image, which electricity.js (imported by enforcer.js) needs.
import { Player, Level, flat } from './support/headless.mjs';
import { Enforcer, ENFORCER, seesHunt, chooseAttack } from '../src_scroll/enforcer.js';
import { STUN_COOLDOWN } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const DT = 1 / 60;
const FLOOR_Y = 14 * 32; // 448, top of the floor
const near = (a, b, tol) => Math.abs(a - b) <= tol;

function enforcer(level, x, { patrolLeft = 400, patrolRight = 800, facing = 1 } = {}) {
  const e = new Enforcer({ x, y: FLOOR_Y - ENFORCER.H, patrolLeft, patrolRight, facing });
  level.enemies = [e];
  return e;
}
// A Hero standing on the floor with his centre at cx (feet on the Enforcer's floor), or
// `lift` px above it.
function hero(cx, lift = 0) {
  const p = new Player(0, 0);
  p.x = cx - p.w / 2;
  p.y = FLOOR_Y - p.h - lift;
  p.grounded = lift === 0;
  p.giveEnergy(5);
  return p;
}
const run = (e, level, p, frames, each) => {
  for (let i = 0; i < frames; i++) {
    e.update(DT, level, p);
    if (p) e.tryContact(p, level);
    if (each) each(i);
  }
};
function hunting(e) { e._enterHunt(); return e; }

// --- Constants (design "Enforcer") -----------------------------------------
assert(ENFORCER.HUNT_SPEED === 72 && ENFORCER.HUNT_SIGHT_X === 320 && ENFORCER.HUNT_LOSE === 3 &&
  ENFORCER.HUNT_EXTRA === 192 && ENFORCER.ATTACK_CD === 0.8 && ENFORCER.BASH_RANGE === 56 &&
  ENFORCER.SLAM_RANGE === 200 && ENFORCER.FAST_WINDUP === 0.4, 'Hunt constants match the design');
{
  const e = new Enforcer({ x: 0, y: 0, patrolLeft: 0, patrolRight: 100 });
  assert(e.phase === 'patrol' && e.lostT === 0 && e.attackCd === 0 && e.lastAttack === null &&
    e.shove === 0 && Array.isArray(e.waves) && e.waves.length === 0 && e.windupTime === ENFORCER.WINDUP,
    'new fields start at patrol / 0 / null / [] / 0.6');
}

// --- chooseAttack table (Req 11.1-11.3) -------------------------------------
{
  const rows = [
    [0, null, 'bash'], [56, 'slam', 'bash'], [-40, 'ram', 'bash'],
    [56.01, null, 'slam'], [120, 'bash', 'slam'], [200, 'ram', 'slam'], [-150, null, 'slam'],
    [120, 'slam', 'ram'], [200, 'slam', 'ram'],
    [200.01, null, 'ram'], [500, 'slam', 'ram'], [-320, 'bash', 'ram'],
  ];
  const bad = rows.filter(([d, last, want]) => chooseAttack(d, last) !== want);
  assert(bad.length === 0, `chooseAttack: bash <= 56, slam <= 200 (ram after a slam), ram beyond (${JSON.stringify(bad)})`);
}

// --- seesHunt (Req 10.6): either side, 320 px, feet within 16 -------------
{
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const ecx = e.cx;
  assert(seesHunt(e, hero(ecx + 300), level), 'seesHunt: Hero 300 px ahead is seen');
  assert(seesHunt(e, hero(ecx - 300), level), 'seesHunt: Hero 300 px BEHIND is seen too (either side)');
  assert(seesHunt(e, hero(ecx - 320), level) && !seesHunt(e, hero(ecx + 321), level), 'seesHunt: 320 px is the limit');
  assert(seesHunt(e, hero(ecx + 100, 16), level) && !seesHunt(e, hero(ecx + 100, 17), level), 'seesHunt: feet within 16 px');
  const dead = hero(ecx + 50); dead.dead = true;
  assert(!seesHunt(e, dead, level) && !seesHunt(e, null, level), 'seesHunt: a dead or missing Hero is not seen');
  const tiles = Array.from({ length: 40 * 18 }, (_, i) => Math.floor(i / 40) >= 14 ? 16 : 0);
  tiles[13 * 40 + 22] = 16; // a one-tile wall at column 22 (x 704..736), on the floor
  const walled = new Level({ cols: 40, tiles, playerStart: { x: 64, y: 418 } });
  const e2 = enforcer(walled, 600);
  assert(!seesHunt(e2, hero(800), walled), 'seesHunt: a wall on the chest line blocks sight');
}

// --- Hunt entry (Req 10.1, 10.2, 10.7) --------------------------------------
{
  // Landed ram -> Hunt. The rush ends in recover as a Hunt attack, then chase.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(e.x + e.w + 6);
  e._setMode('rush'); e.rushDist = 0;
  e.tryContact(p, level);
  assert(e.phase === 'hunt' && e.mode === 'recover' && e._cooldown === STUN_COOLDOWN && p._stunTime > 0,
    'landed ram: Hero stunned, Enforcer recovers and enters the Hunt');
  assert(e.attackCd === ENFORCER.ATTACK_CD && e.lastAttack === 'ram', 'landed ram: counts as his first Hunt attack (cooldown 0.8, last ram)');
  let chaseAt = -1;
  run(e, level, p, 40, i => { if (chaseAt < 0 && e.mode === 'chase') chaseAt = i + 1; });
  assert(near(chaseAt * DT, ENFORCER.RECOVER, DT + 1e-9) && e.phase === 'hunt', `landed ram: recover ends in chase after 0.5 s (frame ${chaseAt})`);
}
{
  // Landed patrol contact -> chase at once.
  const level = flat();
  const e = enforcer(level, 600);
  const p = hero(e.cx + 4);
  e.tryContact(p, level);
  assert(e.phase === 'hunt' && e.mode === 'chase', 'landed patrol contact: chase at once');
}
{
  // Blocked / dodged contact -> no Hunt.
  for (const [tag, setup] of [['blocked', { blocking: true, _blockPerfectOk: true, _blockPressT: 0.5, _facingRight: false }],
                              ['dodged', { _immuneT: 0.2 }]]) {
    const level = flat();
    const e = enforcer(level, 600);
    const p = Object.assign(hero(e.x + e.w + 6), setup);
    e._setMode('rush'); e.rushDist = 0;
    e.tryContact(p, level);
    assert(e.phase === 'patrol', `${tag} ram: no Hunt`);
  }
}
{
  // A dead Hero reports 'landed' with no effect: no Hunt.
  const level = flat();
  const e = enforcer(level, 600);
  const p = hero(e.cx); p.dead = true;
  e.tryContact(p, level);
  assert(e.phase === 'patrol', 'contact with a dead Hero: no Hunt');
}
{
  // Hero hit from behind -> Hunt; from the front -> blocked, no Hunt; a kill -> no Hunt.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  assert(e.hit(level, { x: e.cx + 20, dirX: 0 }) === 'blocked' && e.phase === 'patrol', 'front hit in patrol: blocked, no Hunt');
  assert(e.hit(level, { x: e.cx - 20, dirX: 0 }) === 'hit' && e.phase === 'hunt' && e.mode === 'chase', 'hit from behind: lands, Hunt, chase');
  e.turnT = 0;
  assert(e.hit(level, { x: e.cx + 20, dirX: 0 }) === 'blocked' && e.hp === 3, 'front hit while chasing: still blocked by the shield (Req 10.7)');
  e._setMode('stagger');
  assert(e.hit(level, { x: e.cx + 20, dirX: 0 }) === 'hit', 'front hit in a Hunt stagger: lands, as on patrol');
  const k = new Enforcer({ x: 600, y: FLOOR_Y - ENFORCER.H, patrolLeft: 400, patrolRight: 800 });
  k.hp = 1;
  assert(k.hit(level, null) === 'killed' && k.phase === 'patrol', 'killing blow: no Hunt');
}
{
  // Hit during a phase-one wind-up: the wind-up keeps its 0.6 s, then rush, recover, chase.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(e.cx + 150);
  run(e, level, p, 1);
  assert(e.mode === 'windup' && e.windupTime === ENFORCER.WINDUP, 'phase one: Hero seen -> wind-up of 0.6 s');
  e.hit(level, { x: e.cx - 20, dirX: 0 });
  assert(e.phase === 'hunt' && e.mode === 'windup', 'hit mid wind-up: Hunt, the wind-up carries on');
}

// --- Chase (Req 10.4, 10.5) -------------------------------------------------
{
  // Walks toward the Hero at 72 px/s and turns to face him.
  const level = flat();
  const e = hunting(enforcer(level, 600, { facing: 1 }));
  const p = hero(e.cx - 300);
  e.attackCd = 99; // no attack: just the walk
  run(e, level, null, 0);
  const x0 = e.x;
  run(e, level, p, 30);
  assert(e.facing === -1, 'chase: turns to face the Hero (west)');
  assert(near(x0 - e.x, ENFORCER.HUNT_SPEED * 0.5, 1e-6), `chase: 0.5 s covers 36 px at 72 px/s (moved ${(x0 - e.x).toFixed(4)})`);
  assert(e.vx === -ENFORCER.HUNT_SPEED, 'chase: vx is facing * 72');
}
{
  // Stops at his Hunt range edge: patrol 400..800 -> Hunt range 208..992.
  const level = flat();
  const e = hunting(enforcer(level, 900, { facing: 1 }));
  const p = hero(1250);
  e.attackCd = 99;
  let maxRight = 0;
  run(e, level, p, 240, () => { maxRight = Math.max(maxRight, e.x + e.w); });
  // A refused step leaves him up to one sub-step (72/120 = 0.6 px) short of the edge.
  assert(near(e.x + e.w, e.huntRight, ENFORCER.HUNT_SPEED / 120 + 1e-9) && maxRight <= e.huntRight + 1e-9 && e.huntRight === 992,
    `chase: stops at the Hunt range edge 992 (right edge ${(e.x + e.w).toFixed(3)})`);
  assert(e.phase === 'hunt' && e.mode === 'chase', 'chase: still hunting at the edge');
}
{
  // Refuses a ledge: a 3-tile gap at columns 25-27 (x 800..896); the Hero waits across it.
  const cols = 40;
  const tiles = Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 ? 16 : 0);
  for (let c = 25; c <= 27; c++) for (let r = 14; r < 18; r++) tiles[r * cols + c] = 0;
  const level = new Level({ cols, tiles, playerStart: { x: 64, y: 418 } });
  const e = hunting(enforcer(level, 700, { patrolLeft: 500, patrolRight: 780, facing: 1 }));
  const p = hero(960);
  e.attackCd = 99;
  let ok = true;
  run(e, level, p, 240, () => { if (e.x + e.w > 800 + 1e-9 || e.y !== FLOOR_Y - ENFORCER.H) ok = false; });
  assert(ok && e.x + e.w > 790, `chase: walks up to the ledge and stops, never past it, still on his floor (right edge ${(e.x + e.w).toFixed(2)})`);
}
{
  // A crate in the way is an Obstacle.
  const level = flat();
  level.crates = [{ id: 'c', x: 700, y: FLOOR_Y - 32, w: 32, h: 32 }];
  const e = hunting(enforcer(level, 600, { facing: 1 }));
  const p = hero(900);
  e.attackCd = 99;
  // 2 s: the crate also blocks his sight, so after 3 s the Hunt would end and he would patrol away.
  run(e, level, p, 120);
  assert(e.phase === 'hunt' && e.x + e.w <= 700 + 1e-9 && e.x + e.w > 699, `chase: stops at a crate (right edge ${(e.x + e.w).toFixed(2)})`);
}

// --- Attack start, fast ram, attack cooldown (Req 11.1-11.3, 11.9, 11.11) ----
{
  const level = flat();
  const e = hunting(enforcer(level, 600, { facing: 1 }));
  const p = hero(e.cx + 260); // > 200: ram
  run(e, level, p, 1);
  assert(e.mode === 'windup' && e.windupTime === ENFORCER.FAST_WINDUP, 'Hunt, Hero seen 260 px away, cooldown 0: fast ram wind-up');
  assert(e.events.some(v => v.name === 'enforcer-windup'), 'fast ram: enforcer-windup event');
  let rushAt = -1;
  run(e, level, p, 40, i => { if (rushAt < 0 && e.mode === 'rush') rushAt = i + 1; });
  assert(near((rushAt + 1) * DT, ENFORCER.FAST_WINDUP, DT + 1e-6), `fast ram: wind-up lasts 0.4 s (rush on frame ${rushAt + 1})`);
}
{
  // A slam at 120 px ends in recover with the attack bookkeeping, then chase. Until task 7.3
  // this checked a placeholder slam that ended on its first frame; the real slam (task 7.3)
  // stands through its 0.5 s wind-up first, so the end is now read after that wind-up. Its
  // timing, Shockwave and hits are in _dev/enforcer_slam_examples.mjs. The bash is real since
  // task 7.2 (1.1 s, two shoves): its checks are in _dev/enforcer_bash_examples.mjs.
  for (const [d, want] of [[120, 'slam']]) {
    const level = flat();
    const e = hunting(enforcer(level, 600, { facing: 1 }));
    const p = hero(e.cx + d);
    e.update(DT, level, p);
    assert(e.mode === 'slam', `${want} at ${d} px: the slam starts`);
    p.y -= 100; p.grounded = false; // out of the wave's way and out of sight: only the bookkeeping is read
    run(e, level, p, Math.round(ENFORCER.SLAM_WINDUP / DT));
    p.y += 100; p.grounded = true;
    assert(e.mode === 'recover' && e.lastAttack === want && e.attackCd > ENFORCER.ATTACK_CD - DT - 1e-9 && e.attackCd <= ENFORCER.ATTACK_CD,
      `${want} at ${d} px: after the 0.5 s wind-up it ends in recover, lastAttack ${want}, attack cooldown 0.8 (${e.attackCd.toFixed(4)})`);
    // During the cooldown he does not start another attack.
    let started = false;
    for (let i = 0; i < 60; i++) {
      const cd = e.attackCd, mode = e.mode;
      e.update(DT, level, p);
      if (mode === 'chase' && e.mode !== 'chase' && cd > DT) started = true;
    }
    assert(!started, `${want}: no attack starts while the attack cooldown runs`);
  }
}
{
  // After a slam, a mid-range Hero gets a fast ram (Req 11.2).
  const level = flat();
  const e = hunting(enforcer(level, 600, { facing: 1 }));
  e.lastAttack = 'slam';
  const p = hero(e.cx + 120);
  e.update(DT, level, p);
  assert(e.mode === 'windup' && e.windupTime === ENFORCER.FAST_WINDUP, 'last attack slam, Hero 120 px away: fast ram, not a second slam');
}

// --- Leaving the Hunt (Req 12.1-12.3) ---------------------------------------
{
  // Out of sight for 3 s -> return -> walk back -> patrol with rushCd 1.0.
  const level = flat();
  const e = hunting(enforcer(level, 700, { patrolLeft: 400, patrolRight: 600, facing: 1 }));
  const p = hero(e.cx, 100); // straight above: feet 100 px off his, never seen
  let returnAt = -1, patrolAt = -1, rushCdAt = -1, maxX = 0;
  run(e, level, p, 600, i => {
    if (returnAt < 0 && e.phase === 'return') returnAt = i + 1;
    if (returnAt >= 0 && patrolAt < 0 && e.phase === 'patrol') { patrolAt = i + 1; rushCdAt = e.rushCd; }
    if (returnAt >= 0 && patrolAt < 0) maxX = Math.max(maxX, e.x);
  });
  assert(near(returnAt * DT, ENFORCER.HUNT_LOSE, DT + 1e-9), `3 s without sight: phase return (frame ${returnAt})`);
  assert(patrolAt > returnAt && e.x + e.w <= 600 + 1e-9 && e.x >= 400, 'return: walks back inside the patrol range, then patrol');
  const walkS = (patrolAt - returnAt) * DT, dist = 730 - 600;
  assert(near(walkS, dist / e.speed, 2 * DT), `return: walks at his patrol speed (${dist} px in ${walkS.toFixed(3)} s)`);
  assert(maxX <= 700 + 1e-9, 'return: never walks away from the patrol range');
  assert(rushCdAt > ENFORCER.RUSH_COOLDOWN - DT - 1e-9 && rushCdAt <= ENFORCER.RUSH_COOLDOWN, `back in patrol: rushCd 1.0 (${rushCdAt.toFixed(4)} after the rest of that frame)`);
}
{
  // Sight resets the lost clock: in sight every other second, he never leaves.
  const level = flat();
  const e = hunting(enforcer(level, 600));
  e.attackCd = 99;
  const up = hero(e.cx + 100, 100), down = hero(e.cx + 100);
  for (let i = 0; i < 400; i++) { const p = Math.floor(i / 120) % 2 ? down : up; e.update(DT, level, p); p.x = e.cx + 100 - p.w / 2; }
  assert(e.phase === 'hunt', 'sight seen again within 3 s: the Hunt goes on');
}
{
  // Hero dies -> return at once.
  const level = flat();
  const e = hunting(enforcer(level, 700, { patrolLeft: 400, patrolRight: 600 }));
  const p = hero(e.cx - 200);
  e.attackCd = 99;
  run(e, level, p, 5);
  p.dead = true;
  run(e, level, p, 1);
  assert(e.phase === 'return' && e.mode === 'patrol', 'Hero dead: leaves the Hunt at once (return)');
}
{
  // A landed hit during the return re-enters the Hunt.
  const level = flat();
  const e = hunting(enforcer(level, 700, { patrolLeft: 400, patrolRight: 600 }));
  e._leaveHunt();
  assert(e.phase === 'return', 'return: set up');
  e.hit(level, null);
  assert(e.phase === 'hunt' && e.mode === 'chase', 'landed hit during the return: back in the Hunt');
}
{
  // A missing Player counts as not seen.
  const level = flat();
  const e = hunting(enforcer(level, 500));
  run(e, level, null, Math.ceil(ENFORCER.HUNT_LOSE / DT) + 2);
  assert(e.phase !== 'hunt', 'no Player at all: the Hunt ends after 3 s');
}

// --- Old snapshots restore ---------------------------------------------------
{
  const level = flat();
  const e = hunting(enforcer(level, 600));
  e.attackCd = 0.3; e.lastAttack = 'slam';
  const snap = level.snapshot();
  for (const k of ['phase', 'lostT', 'attackCd', 'lastAttack', 'shove', 'windupTime']) delete snap.enemies[0][k];
  level.restore(snap);
  // Task 7.4: a snapshot from before the Hunt existed describes a phase-one Enforcer,
  // so restoring it resets the Hunt fields (Enforcer.restoreCombat). More cases in
  // _dev/enforcer_hunt_checkpoint_examples.mjs.
  assert(e.phase === 'patrol' && e.attackCd === 0 && e.lastAttack === null, 'an old snapshot without the Hunt fields puts him back in phase one (patrol, no attack state)');
  e._enterHunt(); e.attackCd = 0.3; e.lastAttack = 'slam';
  const fresh = level.snapshot();
  e.phase = 'patrol'; e.attackCd = 0; e.lastAttack = null;
  level.restore(fresh);
  assert(e.phase === 'hunt' && e.attackCd === 0.3 && e.lastAttack === 'slam', 'a new snapshot restores phase, attackCd and lastAttack');
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
