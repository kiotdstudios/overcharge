// Enforcer combat suite (spec .kiro/specs/enforcer-unit/): shield, defeat, contact.
//   Section 1  Property 8: shield rule                 Req 6.1, 6.2, 6.3, 6.7
//   Section 2  Property 9: defeat pays out once (added by task 4.5)
//   Section 3  Property 10: contact once per cooldown      Req 8.1, 8.2, 8.3, 8.4
//   Section 4  Combat examples (task 4.7)                  Req 6.5, 6.6, 6.7, 7.2
// Every Enforcer here is built through the real path: new Level({ enemies: [entry] }).
// Replay a failing property case with: $env:SEED='<seed>'; node _dev/enforcer_combat.mjs
// headless.mjs is imported first: it stubs browser globals (Image) that electricity.js,
// imported by enforcer.js, needs at import time.
import assert from 'node:assert/strict';
import { Level, Player, Input, held, step } from './support/headless.mjs';
import { Enforcer, ENFORCER } from '../src_scroll/enforcer.js';
import { STUN_DURATION, STUN_COOLDOWN, ATTACK_RADIUS, PLAYER_H } from '../src_scroll/constants.js';
import { ChargePickup } from '../src_scroll/electricity.js';
import { ElectricBolt } from '../src_scroll/entities.js';
import { int, float, pick, forAll } from './support/prng.mjs';
let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
// A flat 40x18 level (floor from row 14 down, same as headless flat()) holding the given enemies.
const COLS = 40;
const levelWith = enemies => new Level({
  cols: COLS,
  tiles: Array.from({ length: COLS * 18 }, (_, i) => Math.floor(i / COLS) >= 14 ? 16 : 0),
  playerStart: { x: 64, y: 418 },
  enemies,
});
const MODES = ['patrol', 'windup', 'rush', 'stagger', 'recover'];

// ---------------------------------------------------------------------------
// Section 1: Property 8, shield rule
// **Validates: Requirements 6.1, 6.2, 6.3, 6.7**
//
// Reference model (written from the glossary, does not call isFrontHit):
//   - no source (omitted or null): never a Front hit;
//   - bolt with dirX != 0: Front hit when it travels against his facing (dirX === -facing);
//   - melee, or a bolt with dirX 0: Front hit when source.x is on his facing side of his
//     centre, or exactly level with it.
// A hit lands (HP - 1) when the mode is stagger or it is not a Front hit; otherwise it is
// blocked: HP unchanged and exactly one new 'enforcer-block' event.
// ---------------------------------------------------------------------------
{
  const refFront = (centre, facing, src) => {
    if (src === undefined || src === null) return false;
    if (src.dirX !== 0) return src.dirX === -facing;
    const d = src.x - centre;
    return d === 0 || (facing > 0 ? d > 0 : d < 0);
  };

  const genCase = rng => {
    const ex = int(rng, 200, 1000);
    const facing = pick(rng, [-1, 1]);
    const mode = pick(rng, MODES);
    const hp = int(rng, 1, 4);
    const kind = pick(rng, ['melee', 'bolt', 'none']);
    const centre = ex + 15; // 30 px box
    // Source x relative to his centre: exactly level, an integer offset, or a fractional one.
    const offKind = rng() < 0.2 ? 'level' : pick(rng, ['int', 'frac', 'near']);
    const off = offKind === 'level' ? 0
      : offKind === 'int' ? int(rng, -240, 240)
      : offKind === 'near' ? pick(rng, [-1, 1]) * pick(rng, [0.5, 1, 0.001])
      : float(rng, -240, 240);
    let source;
    if (kind === 'melee') source = { x: centre + off, dirX: 0 };
    if (kind === 'bolt') source = { x: centre + off, dirX: pick(rng, [-1, 0, 1]) };
    if (kind === 'none') source = pick(rng, ['omitted', null]);
    return { ex, facing, mode, hp, kind, offKind, source };
  };

  const tally = { blocked: 0, landed: 0, killed: 0, level: 0, staggerFront: 0, none: 0 };
  const res = forAll('Property 8: shield rule', 200, genCase, c => {
    const level = levelWith([{ type: 'enforcer', x: c.ex, y: 14 * 32 - 46, patrolLeft: c.ex - 64, patrolRight: c.ex + 94, facing: c.facing }]);
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    e.mode = c.mode;
    e.hp = c.hp;
    e.facing = c.facing;
    assert.equal(e.cx, c.ex + 15, 'centre as generated');
    assert.ok(Array.isArray(level.pickups), 'headless level has a pickups array');

    const front = refFront(e.cx, c.facing, c.source === 'omitted' ? undefined : c.source);
    const wantBlocked = front && c.mode !== 'stagger';
    const blocksBefore = e.events.filter(ev => ev.name === 'enforcer-block').length;
    const eventsBefore = e.events.length;

    const out = c.source === 'omitted' ? e.hit(level) : e.hit(level, c.source);

    const newBlocks = e.events.filter(ev => ev.name === 'enforcer-block').length - blocksBefore;
    if (wantBlocked) {
      assert.equal(e.hp, c.hp, 'blocked hit leaves HP unchanged');
      assert.equal(newBlocks, 1, 'blocked hit pushes exactly one enforcer-block event');
      assert.equal(out, 'blocked', 'hit() reports blocked');
    } else {
      assert.equal(e.hp, c.hp - 1, 'landed hit lowers HP by exactly 1');
      assert.equal(newBlocks, 0, 'landed hit pushes no enforcer-block event');
      assert.equal(e.events.length, eventsBefore, 'landed hit pushes no event at all');
      assert.equal(out, e.hp === 0 ? 'killed' : 'hit', 'hit() reports hit or killed');
    }
    assert.equal(e.alive, e.hp > 0, 'alive === hp > 0');

    tally[wantBlocked ? 'blocked' : 'landed']++;
    if (out === 'killed') tally.killed++;
    if (c.offKind === 'level' && c.source && c.source !== 'omitted') tally.level++;
    if (front && c.mode === 'stagger') tally.staggerFront++;
    if (c.kind === 'none') tally.none++;
  });
  console.log(`Property 8 tally: ${JSON.stringify(tally)}`);
  check(res.runs === 200, `Property 8: shield rule (200 cases, seed ${res.seed})`);
  check(tally.blocked >= 40, `Property 8: at least 20% of cases are blocked (${tally.blocked}/200)`);
  check(tally.landed >= 40, `Property 8: at least 20% of cases land (${tally.landed}/200)`);
  check(tally.level > 0 && tally.staggerFront > 0 && tally.none > 0 && tally.killed > 0,
    'Property 8: cases include exactly-level sources, staggered front hits, no source and a kill');
}

// ---------------------------------------------------------------------------
// Section 2: Property 9, defeat pays out exactly once
// **Validates: Requirements 7.3, 7.4, 7.6, 7.7**
//
// A case is 1..20 hits on a fresh 4 HP Enforcer. Each hit is a front hit (blocked unless
// staggered), a back hit or a hit with no source; before some hits e.mode is set to a
// random mode, 'stagger' included. After a hit, a contact step may follow: once he is
// dead, tryContact is called with an overlapping stub Player that counts stun/scatter.
// Reference model: alive and (not front or mode is stagger) -> lands, HP - 1; at HP 0 he
// dies and exactly 3 ChargePickups (value 1 each, 3 in total) appear at (cx +- 14, cy).
// Once dead every hit returns 'ignored' and nothing (HP, alive, pickups, events) changes.
// ---------------------------------------------------------------------------
{
  // Overlapping stub Player (20x30 box inside his 30x46 box), counting stun and scatter.
  const stubPlayer = e => {
    const p = {
      x: e.x + 5, y: e.y + 8, w: 20, h: 30, dead: false, count: 0,
      get cx() { return this.x + this.w / 2; },
      get cy() { return this.y + this.h / 2; },
      stun() { p.count++; },
      scatter() { p.count++; },
    };
    return p;
  };

  // Guard against a vacuous contact check: the same stub on a live Enforcer IS stunned.
  {
    const level = levelWith([{ type: 'enforcer', x: 400, y: 14 * 32 - 46, patrolLeft: 300, patrolRight: 600 }]);
    const e = level.enemies[0];
    const p = stubPlayer(e);
    assert.ok(e.overlaps(p.x, p.y, p.w, p.h), 'stub Player overlaps him');
    e.tryContact(p, level);
    check(p.count === 2, 'Property 9 guard: the stub Player is stunned and scattered by a live Enforcer');
  }

  const genCase = rng => {
    const ex = int(rng, 200, 1000);
    const facing = pick(rng, [-1, 1]);
    const n = int(rng, 1, 20);
    const steps = [];
    for (let i = 0; i < n; i++) {
      const side = rng() < 0.45 ? 'front' : rng() < 0.85 ? 'back' : 'none';
      const kind = pick(rng, ['melee', 'bolt']);
      const dist = int(rng, 1, 120);          // px from his centre for melee / bolt x
      const mode = rng() < 0.4 ? pick(rng, [...MODES, 'stagger']) : undefined;
      const contact = rng() < 0.4 ? int(rng, 1, 3) : 0; // tryContact calls after this hit
      steps.push({ side, kind, dist, mode, contact });
    }
    return { ex, facing, steps };
  };

  // Source for a step, built from his current facing and centre.
  const sourceFor = (e, s) => {
    if (s.side === 'none') return undefined;
    const sign = s.side === 'front' ? e.facing : -e.facing;
    if (s.kind === 'melee') return { x: e.cx + sign * s.dist, dirX: 0 };
    return { x: e.cx + sign * s.dist, dirX: -sign }; // a bolt travelling toward him
  };

  const tally = { defeated: 0, hitsAfterDeath: 0, contactsAfterDeath: 0, blocked: 0, staggerFront: 0 };
  const res = forAll('Property 9: defeat pays out exactly once', 200, genCase, c => {
    const level = levelWith([{ type: 'enforcer', x: c.ex, y: 14 * 32 - 46, patrolLeft: c.ex - 64, patrolRight: c.ex + 94, facing: c.facing }]);
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    assert.equal(e.hp, 4, 'starts with 4 HP');
    assert.ok(Array.isArray(level.pickups), 'headless level has a pickups array');
    const pickups0 = level.pickups.length;
    const p = stubPlayer(e);

    let hp = 4, alive = true, payouts = 0, dead = null;
    const frozen = () => ({
      hp: e.hp, alive: e.alive, deathT: e.deathT, x: e.x, y: e.y,
      pickups: [...level.pickups], events: [...e.events],
    });
    const assertFrozen = (snap, label) => {
      assert.equal(e.hp, snap.hp, `${label}: HP unchanged after death`);
      assert.equal(e.alive, false, `${label}: still not alive`);
      assert.equal(e.deathT, snap.deathT, `${label}: deathT unchanged`);
      assert.equal(e.x, snap.x, `${label}: x unchanged`);
      assert.equal(e.y, snap.y, `${label}: y unchanged`);
      assert.equal(level.pickups.length, snap.pickups.length, `${label}: no new pickups after death`);
      snap.pickups.forEach((pk, i) => assert.equal(level.pickups[i], pk, `${label}: pickups untouched`));
      assert.equal(e.events.length, snap.events.length, `${label}: events length unchanged after death`);
      snap.events.forEach((ev, i) => assert.equal(e.events[i], ev, `${label}: events untouched`));
      assert.equal(p.count, 0, `${label}: dead Enforcer never stuns or scatters the Player`);
    };

    c.steps.forEach((s, i) => {
      if (s.mode !== undefined) e.mode = s.mode;
      const src = sourceFor(e, s);
      const front = s.side === 'front';
      const before = level.pickups.length;
      const out = src === undefined ? e.hit(level) : e.hit(level, src);

      let want;
      if (!alive) want = 'ignored';
      else if (front && e.mode !== 'stagger') want = 'blocked';
      else { hp -= 1; want = hp === 0 ? 'killed' : 'hit'; }
      if (alive && front && e.mode === 'stagger') tally.staggerFront++;
      if (want === 'blocked') tally.blocked++;
      if (want === 'ignored') tally.hitsAfterDeath++;

      const label = `hit ${i}`;
      assert.equal(out, want, `${label}: hit() returns ${want}`);
      assert.ok(e.hp >= 0, `${label}: hp >= 0`);
      assert.equal(e.alive, e.hp > 0, `${label}: alive === (hp > 0)`);
      assert.equal(e.hp, hp, `${label}: HP matches the reference model`);

      if (want === 'killed') {
        payouts++;
        alive = false;
        const added = level.pickups.slice(before);
        assert.equal(added.length, 3, `${label}: exactly 3 pickups at the defeating hit`);
        assert.equal(added.reduce((sum, pk) => sum + pk.value, 0), 3, `${label}: pickups worth 3 in total`);
        for (const pk of added) {
          assert.ok(pk instanceof ChargePickup, `${label}: each drop is a ChargePickup`);
          assert.ok(Math.abs(pk.x - e.cx) <= 14, `${label}: drop x within 14 px of his centre (${pk.x} vs ${e.cx})`);
          assert.equal(pk.y, e.cy, `${label}: drop y at his centre`);
        }
        dead = frozen();
      } else if (want === 'ignored') {
        assertFrozen(dead, label);
      } else {
        assert.equal(level.pickups.length, before, `${label}: no pickups before defeat`);
      }

      if (!alive) {
        for (let k = 0; k < s.contact; k++) {
          assert.ok(e.overlaps(p.x, p.y, p.w, p.h), 'stub Player still overlaps him');
          e.tryContact(p, level);
          tally.contactsAfterDeath++;
          assertFrozen(dead, `${label} contact ${k}`);
        }
      }
    });

    assert.ok(payouts <= 1, 'pays out at most once');
    assert.equal(level.pickups.length - pickups0, payouts * 3, 'pickup total is 3 if defeated, else 0');
    assert.equal(payouts === 1, !e.alive, 'paid out exactly when defeated');
    if (payouts) tally.defeated++;
  });
  console.log(`Property 9 tally: ${JSON.stringify(tally)}`);
  check(res.runs === 200, `Property 9: defeat pays out exactly once (200 cases, seed ${res.seed})`);
  check(tally.defeated >= 60, `Property 9: at least 30% of cases reach defeat (${tally.defeated}/200)`);
  check(tally.hitsAfterDeath > 0 && tally.contactsAfterDeath > 0,
    'Property 9: cases include hits and contacts after death');
  check(tally.blocked > 0 && tally.staggerFront > 0,
    'Property 9: cases include blocked front hits and staggered front hits that land');
}

// ---------------------------------------------------------------------------
// Section 3: Property 10, contact stuns at most once per cooldown and pushes away
// **Validates: Requirements 8.1, 8.2, 8.3, 8.4**
//
// A case is a flat level with one Enforcer on the floor and a fake Player (20x30, the real
// PLAYER_W x PLAYER_H) whose box follows a random path made of segments, each placed relative
// to his box at the start of the frame:
//   park     a fixed overlapping offset held for many frames (overlap persists across the cooldown);
//   drift    a straight line across and around him at a random velocity;
//   teleport a new random offset every frame;
//   above / below  overlapping horizontally but above or below him (sometimes exactly touching);
//   level    his centre exactly level with the Player's (the dir tie-break, Req 8.2);
//   edge     exactly touching his left or right side (touching is not overlapping).
// Each frame, as Level.update does: clock += dt; e.update(dt, level, player); e.tryContact(player, level).
// In some cases he is killed partway with back hits (e.hit with a melee source behind him).
// The fake Player records every stun(duration, kvx) and scatter(arg) with the simulated time,
// his alive flag, the reference overlap and his and the Player's centres at the moment of the call.
//
// Checks on every stun: duration === STUN_DURATION; he is alive; the boxes overlap (reference AABB
// written here, strict on every side); |kvx| === ENFORCER.KNOCKBACK (420) with sign
// (player.cx <= e.cx ? -1 : 1); the very next recorded call is scatter(level), and every scatter
// directly follows a stun; and the time since the previous stun from the same Enforcer is
// >= STUN_COOLDOWN.
//
// Cooldown timing, and why NO frame of slack is allowed: tryContact sets _cooldown = STUN_COOLDOWN
// at the stun, and only update() lowers it, by the full frame dt (timers are not capped at 0.25 s
// and are not sub-stepped), before that frame's tryContact. So the next stun can only happen on the
// first frame whose dts since the stun sum to >= STUN_COOLDOWN, and that sum is exactly the simulated
// time between the two calls. The only slack is EPS = 1e-9 s for float rounding (the countdown
// subtracts dts one by one while the clock adds them).
//
// Anti-vacuity (Req 8.1, the WHEN side): on a frame where he is alive, the boxes overlap and either
// he has never stunned or >= STUN_COOLDOWN + EPS has passed since his last stun, exactly one stun
// must happen on that frame.
// ---------------------------------------------------------------------------
{
  const PW = 20, PH = 30;   // PLAYER_W, PLAYER_H in constants.js
  const EW = 30, EH = 46;   // ENFORCER.W, ENFORCER.H
  const EPS = 1e-9;
  const FLOOR_Y = 14 * 32;

  // Overlap reference (independent of Enforcer.overlaps): strict on every side.
  const refOverlap = (e, p) => e.x < p.x + p.w && e.x + e.w > p.x && e.y < p.y + p.h && e.y + e.h > p.y;

  const genSegment = rng => {
    const kind = pick(rng, ['park', 'park', 'drift', 'drift', 'teleport', 'above', 'below', 'level', 'edge']);
    switch (kind) {
      case 'park':     return { kind, len: int(rng, 40, 220), ox: float(rng, -19.5, 29.5), oy: float(rng, -29.5, 45.5) };
      case 'drift':    return { kind, len: int(rng, 10, 120), ox: float(rng, -120, 120), oy: float(rng, -70, 70),
                                vx: float(rng, -160, 160), vy: float(rng, -50, 50) };
      case 'teleport': return { kind, len: int(rng, 1, 25) };
      case 'above':    return { kind, len: int(rng, 10, 80), ox: float(rng, -19, 29), oy: -PH - pick(rng, [0, int(rng, 1, 40)]) };
      case 'below':    return { kind, len: int(rng, 10, 80), ox: float(rng, -19, 29), oy: EH + pick(rng, [0, int(rng, 1, 20)]) };
      case 'level':    return { kind, len: int(rng, 5, 90), ox: (EW - PW) / 2, oy: float(rng, -29, 45) };
      case 'edge':     return { kind, len: int(rng, 5, 40), ox: pick(rng, [-PW, EW]), oy: float(rng, -29, 45) };
    }
  };

  const genCase = rng => {
    const ex = int(rng, 300, 800);
    const facing = pick(rng, [-1, 1]);
    const patrolLeft = ex - int(rng, 0, 160);
    const patrolRight = ex + EW + int(rng, 0, 160);
    const frames = int(rng, 150, 600);
    const segments = [];
    for (let total = 0; total < frames;) { const s = genSegment(rng); segments.push(s); total += s.len; }
    // Frame times: mostly a normal frame, sometimes exactly 1/60, rarely a long stall (> 0.25 s cap).
    const dts = Array.from({ length: frames }, () => {
      const r = rng();
      return r < 0.15 ? 1 / 60 : r < 0.97 ? float(rng, 0.004, 0.05) : float(rng, 0.1, 0.4);
    });
    // Per-frame random offsets for teleport segments, drawn up front so the case is plain data.
    const jumps = Array.from({ length: frames }, () => ({ ox: float(rng, -90, 110), oy: float(rng, -60, 80) }));
    const killAt = rng() < 0.35 ? int(rng, 0, frames - 1) : -1;
    return { ex, facing, patrolLeft, patrolRight, frames, segments, dts, jumps, killAt };
  };

  const tally = { cases2plus: 0, persistCases: 0, persistStuns: 0, stuns: 0, neg: 0, pos: 0,
                  levelStuns: 0, kills: 0, deadOverlapFrames: 0, forced: 0, stalls: 0, shoves: 0 };
  const res = forAll('Property 10: contact stuns at most once per cooldown and pushes away', 200, genCase, c => {
    const level = levelWith([{ type: 'enforcer', x: c.ex, y: FLOOR_Y - EH, patrolLeft: c.patrolLeft,
                               patrolRight: c.patrolRight, facing: c.facing }]);
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    e.update(1 / 60, level, null); // settle on the floor with no Player present
    assert.equal(e.y, FLOOR_Y - EH, 'standing on the floor');

    let clock = 0;
    const calls = [];
    const p = {
      x: 0, y: 0, w: PW, h: PH, dead: false,
      get cx() { return this.x + this.w / 2; },
      get cy() { return this.y + this.h / 2; },
      stun(duration, kvx) {
        calls.push({ name: 'stun', args: [duration, kvx], t: clock, alive: e.alive,
                     overlap: refOverlap(e, p), ecx: e.cx, pcx: p.cx, mode: e.mode, facing: e.facing });
      },
      scatter(arg) { calls.push({ name: 'scatter', arg, n: arguments.length, t: clock }); },
    };

    // Expand the segments into one offset per frame.
    const offsets = [];
    for (const s of c.segments) {
      for (let k = 0; k < s.len && offsets.length < c.frames; k++) {
        const i = offsets.length;
        if (s.kind === 'teleport') offsets.push(c.jumps[i]);
        else if (s.kind === 'drift') {
          const tt = k * 0.02; // drift in segment time, independent of dt
          offsets.push({ ox: s.ox + s.vx * tt, oy: s.oy + s.vy * tt });
        } else offsets.push({ ox: s.ox, oy: s.oy });
      }
    }

    let lastStun = -Infinity, stunsHere = 0, overlapSinceLast = true, persistHere = false;
    for (let i = 0; i < c.frames; i++) {
      if (i === c.killAt) {
        while (e.alive) e.hit(level, { x: e.cx - e.facing * 12, dirX: 0 }); // back hits always land
        tally.kills++;
      }
      p.x = e.x + offsets[i].ox;
      p.y = e.y + offsets[i].oy;
      const dt = c.dts[i];
      if (dt > 0.25) tally.stalls++;
      clock += dt;
      const before = calls.length;
      e.update(dt, level, p);
      // combat-movement-v2 task 7.2: a landed contact starts the Hunt (task 7.1), and the
      // Hunt's shield bash hits from inside update(), not tryContact. Those shove hits are a
      // different Attack hit (combat-movement-v2 Req 11.4: 300 knockback in his facing, one
      // per shove, hit box in front of him, not gated by the contact cooldown), so they are
      // checked here on their own and left out of the contact checks below. A shove sets
      // the contact cooldown, so it restarts the cooldown clock (lastStun) as a contact does.
      const fromUpdate = calls.slice(before);
      assert.ok(fromUpdate.length <= 2, `frame ${i}: at most one shove hit per frame (${fromUpdate.length / 2})`);
      for (let k = 0; k < fromUpdate.length; k += 2) {
        const s = fromUpdate[k], sc = fromUpdate[k + 1];
        assert.ok(s.name === 'stun' && sc && sc.name === 'scatter' && sc.arg === level, `frame ${i}: shove stun then scatter(level)`);
        assert.equal(s.mode, 'bash', `frame ${i}: a hit from update() only comes from the bash`);
        assert.equal(s.args[0], STUN_DURATION, `frame ${i}: shove stun duration is STUN_DURATION`);
        assert.equal(s.args[1], s.facing * ENFORCER.BASH_KNOCKBACK, `frame ${i}: shove knockback is facing * 300 (got ${s.args[1]})`);
        assert.ok(s.alive, `frame ${i}: shove only while he is alive`);
        lastStun = s.t;
        overlapSinceLast = true;
        tally.shoves++;
      }
      const mid = calls.length;
      const aliveNow = e.alive;
      const overlapNow = refOverlap(e, p);
      const mustStun = aliveNow && overlapNow && clock - lastStun >= STUN_COOLDOWN + EPS;
      e.tryContact(p, level);
      const added = calls.slice(mid);
      if (!aliveNow && overlapNow) tally.deadOverlapFrames++;

      // Calls come in stun, scatter pairs; nothing else.
      assert.equal(added.length % 2, 0, `frame ${i}: stun and scatter come in pairs (${added.map(x => x.name)})`);
      assert.ok(added.length <= 2, `frame ${i}: at most one stun per frame (${added.length / 2})`);
      for (let k = 0; k < added.length; k += 2) {
        const s = added[k], sc = added[k + 1];
        assert.equal(s.name, 'stun', `frame ${i}: first call of a pair is stun`);
        assert.equal(sc.name, 'scatter', `frame ${i}: stun is followed right away by scatter`);
        assert.equal(sc.n, 1, `frame ${i}: scatter gets exactly one argument`);
        assert.equal(sc.arg, level, `frame ${i}: scatter gets the level`);
        const [duration, kvx] = s.args;
        assert.equal(duration, STUN_DURATION, `frame ${i}: stun duration is STUN_DURATION`);
        assert.ok(s.alive, `frame ${i}: stun only while he is alive`);
        assert.ok(s.overlap, `frame ${i}: stun only while the boxes overlap`);
        assert.equal(Math.abs(kvx), ENFORCER.KNOCKBACK, `frame ${i}: |knockback| is 420 (got ${kvx})`);
        assert.equal(ENFORCER.KNOCKBACK, 420, 'KNOCKBACK constant is 420');
        const wantSign = s.pcx <= s.ecx ? -1 : 1;
        assert.equal(Math.sign(kvx), wantSign,
          `frame ${i}: knockback points away from his centre (player.cx ${s.pcx}, e.cx ${s.ecx}, kvx ${kvx})`);
        assert.ok(s.t - lastStun >= STUN_COOLDOWN - EPS,
          `frame ${i}: stun at ${s.t} is ${s.t - lastStun} s after the previous one (< STUN_COOLDOWN ${STUN_COOLDOWN})`);
        if (lastStun > -Infinity && overlapSinceLast && overlapNow) { persistHere = true; tally.persistStuns++; }
        if (s.pcx === s.ecx) tally.levelStuns++;
        tally[wantSign < 0 ? 'neg' : 'pos']++;
        lastStun = s.t;
        stunsHere++;
        overlapSinceLast = true;
      }
      if (mustStun) {
        assert.equal(added.length, 2, `frame ${i}: alive, overlapping and cooldown over (${clock - lastStun} s), so he must stun`);
        tally.forced++;
      }
      if (added.length === 0) overlapSinceLast = overlapSinceLast && overlapNow;
    }
    assert.equal(calls.filter(x => x.name === 'stun').length, calls.filter(x => x.name === 'scatter').length,
      'scatter count equals stun count');
    tally.stuns += stunsHere;
    if (stunsHere >= 2) tally.cases2plus++;
    if (persistHere) tally.persistCases++;
  });
  console.log(`Property 10 tally: ${JSON.stringify(tally)}`);
  check(res.runs === 200, `Property 10: contact stuns at most once per cooldown and pushes away (200 cases, seed ${res.seed})`);
  check(tally.cases2plus >= 60, `Property 10: at least 30% of cases have 2+ stuns (${tally.cases2plus}/200)`);
  check(tally.persistCases >= 10, `Property 10: some cases keep the overlap across a whole cooldown (${tally.persistCases})`);
  check(tally.neg > 0 && tally.pos > 0 && tally.levelStuns > 0,
    `Property 10: knockback in both directions and with centres exactly level (${tally.neg}/${tally.pos}/${tally.levelStuns})`);
  check(tally.kills > 0 && tally.deadOverlapFrames > 0,
    `Property 10: cases kill him and keep overlapping afterwards (${tally.kills} kills, ${tally.deadOverlapFrames} frames)`);
}

// ---------------------------------------------------------------------------
// Section 4: combat examples (task 4.7)                  Req 6.5, 6.6, 6.7, 7.2
// One Enforcer at x 400 on the floor of the flat level, patrol 300..600, facing east (+1),
// so his shield is on his right and his back on his left. Frames are 1/60 s. Unless a
// Player is needed, update() gets player null so he never sees anyone.
// ---------------------------------------------------------------------------
{
  const FLOOR_Y = 14 * 32;
  const DT = 1 / 60;
  const fresh = (facing = 1) => {
    const level = levelWith([{ type: 'enforcer', x: 400, y: FLOOR_Y - 46, patrolLeft: 300, patrolRight: 600, facing }]);
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    e.update(DT, level, null); // settle on the floor
    assert.equal(e.y, FLOOR_Y - 46, 'standing on the floor');
    assert.equal(e.mode, 'patrol', 'patrolling');
    return { level, e };
  };
  const blocks = e => e.events.filter(ev => ev.name === 'enforcer-block').length;
  const behind = e => ({ x: e.cx - e.facing * 20, dirX: 0 }); // melee source on his back side

  // Hit flash (Req 7.2): a landing hit sets 0.25 s; it reaches 0 after 0.25 s of updates,
  // not before (one frame of float tolerance: 15 frames is exactly 0.25 s).
  {
    const { level, e } = fresh();
    check(e._hitFlash === 0, 'flash: no flash before any hit');
    e.hit(level, { x: e.cx + 20, dirX: 0 }); // front melee, blocked
    check(e.hp === 4 && e._hitFlash === 0, 'flash: a blocked hit does not flash');
    check(e.hit(level, behind(e)) === 'hit' && e.hp === 3, 'flash: a back hit lands');
    check(e._hitFlash === 0.25 && ENFORCER.HIT_FLASH === 0.25, 'flash: a landing hit sets the flash to 0.25 s');
    let firstZero = -1;
    for (let n = 1; n <= 30 && firstZero < 0; n++) {
      e.update(DT, level, null);
      if (e._hitFlash === 0) firstZero = n;
    }
    check(firstZero === 15 || firstZero === 16, `flash: reaches 0 after 0.25 s of updates, not before (frame ${firstZero})`);
  }

  // Back-hit turn (Req 6.5): a back hit while patrolling turns him toward the source 0.3 s
  // later. Facing is unchanged at 0.3 - 1/60 s (17 frames) and has changed by 0.3 + 1/60 s
  // (19 frames). Frame 18 lands on the 0.3 s boundary and is not checked.
  {
    const { level, e } = fresh(1);
    check(e.turnOnBackHit === true && ENFORCER.TURN_ON_BACK_HIT === true, 'turn: the switch is on by default');
    check(e.hit(level, behind(e)) === 'hit', 'turn: a back hit lands');
    check(e.turnT === ENFORCER.TURN_DELAY && ENFORCER.TURN_DELAY === 0.3 && e.turnDir === -1,
      'turn: the turn is queued for 0.3 s, toward the source (west)');
    let early = true;
    for (let n = 1; n <= 17; n++) {
      e.update(DT, level, null);
      if (e.facing !== 1) early = false;
    }
    // combat-movement-v2 task 7.1 (Req 10.2): the landed back hit also starts the Hunt,
    // so he waits out the turn in chase (was: e.mode === 'patrol'). The 0.3 s timing is unchanged.
    check(early && e.phase === 'hunt' && e.mode === 'chase', 'turn: facing unchanged through 0.3 - 1/60 s (in the Hunt, chasing)');
    e.update(DT, level, null);
    e.update(DT, level, null);
    check(e.facing === -1 && e.turnT === 0, 'turn: facing toward the source by 0.3 + 1/60 s');
    check(e.x > 400 && e.x + e.w < 600, 'turn: he stayed inside his patrol range, so the patrol edge did not cause the turn');
  }

  // TURN_ON_BACK_HIT false: no turn. ENFORCER is frozen, so the switch is turned off on the
  // instance field the constructor copies from ENFORCER.TURN_ON_BACK_HIT.
  {
    const { level, e } = fresh(1);
    e.turnOnBackHit = false;
    check(e.hit(level, behind(e)) === 'hit' && e.hp === 3, 'no turn: the back hit still lands');
    check(e.turnT === 0, 'no turn: nothing is queued');
    let turned = false;
    for (let n = 1; n <= 40; n++) {
      e.update(DT, level, null);
      if (e.facing !== 1) turned = true;
    }
    check(!turned && e.turnT === 0, 'no turn: facing unchanged for 40 frames (0.67 s) after the back hit');
  }

  // A real ElectricBolt (Req 6.6). Fired level with his chest, it runs until it meets him.
  const fire = (level, e, x0, vx) => {
    const bolt = new ElectricBolt(x0, e.cy, vx, 0);
    let frames = 0, hitX = null;
    while (bolt.alive && frames < 120) {
      bolt.update(DT, level, level.enemies);
      frames++;
      if (!bolt.alive) hitX = bolt.cx;
    }
    return { bolt, frames, hitX };
  };
  {
    const { level, e } = fresh(1);
    const blocks0 = blocks(e);
    const { bolt, hitX } = fire(level, e, e.x + e.w + 120, -300); // from his right, flying west into the shield
    check(bolt.alive === false, 'bolt into the shield: the bolt is removed');
    check(hitX >= e.x && hitX <= e.x + e.w, `bolt into the shield: removed inside his box (cx ${hitX}), not by a wall or old age`);
    check(e.hp === 4 && e._hitFlash === 0, 'bolt into the shield: HP unchanged, no flash');
    check(blocks(e) - blocks0 === 1, 'bolt into the shield: exactly one enforcer-block event');
  }
  {
    const { level, e } = fresh(1);
    const blocks0 = blocks(e);
    const { bolt, hitX } = fire(level, e, e.x - 120, 300); // from his left, flying east into his back
    check(bolt.alive === false && hitX >= e.x && hitX <= e.x + e.w, 'bolt into his back: the bolt is removed inside his box');
    check(e.hp === 3 && e._hitFlash === 0.25, 'bolt into his back: HP - 1 and the hit flash');
    check(blocks(e) === blocks0, 'bolt into his back: no enforcer-block event');
  }

  // A real K melee from the real Player, driven through the headless key events: the Player
  // stands on the same floor 40 px (centre to centre) to one side, inside ATTACK_RADIUS but
  // not touching him. One settle frame with no keys, then one frame with K pressed.
  const melee = side => {
    const { level, e } = fresh(1);
    const p = new Player(e.cx + side * 40 - 10, FLOOR_Y - PLAYER_H);
    held([]);
    step(p, level);
    assert.ok(!e.overlaps(p.x, p.y, p.w, p.h), 'Player not touching him');
    assert.ok(Math.hypot(e.cx - p.cx, e.cy - p.cy) < ATTACK_RADIUS, 'Player inside ATTACK_RADIUS');
    const hp0 = e.hp, blocks0 = blocks(e);
    held(['KeyK']);
    step(p, level);
    held([]);
    Input.update();
    return { e, p, hp0, blocks0 };
  };
  {
    const { e, p, hp0, blocks0 } = melee(-1); // behind him (west)
    check(p.nearEnemy === e && p._attackFx > 0, 'K from behind: the real Player swung at him');
    check(hp0 === 4 && e.hp === 3 && blocks(e) === blocks0, 'K from behind: HP - 1, not blocked');
  }
  {
    const { e, p, hp0, blocks0 } = melee(1); // in front of him (east)
    check(p.nearEnemy === e && p._attackFx > 0, 'K from the front: the real Player swung at him');
    check(e.hp === hp0 && hp0 === 4 && blocks(e) - blocks0 === 1, 'K from the front: blocked, HP unchanged, one enforcer-block event');
  }

  // A hit with no source lands (Req 6.7), even while he faces whoever hit him.
  {
    const { level, e } = fresh(1);
    const blocks0 = blocks(e);
    check(e.hit(level) === 'hit' && e.hp === 3, 'no source: the hit lands (HP - 1)');
    check(e.hit(level, null) === 'hit' && e.hp === 2, 'no source (null): the hit lands (HP - 1)');
    check(blocks(e) === blocks0, 'no source: no enforcer-block event');
  }
}

console.log(`RESULTS: ${count} passed, 0 failed`);
