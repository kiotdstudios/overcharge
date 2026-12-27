// Enforcer: MIOR villain sheet entry 12, "brute unit with heavy armor".
// A slow ground enemy carrying a riot shield on his facing side. The shield
// blocks front hits (K melee and L bolts); back hits always land. When he sees
// the Player on his floor he winds up (0.6 s, red glow) and rushes forward. A
// rush that ends on a wall, ledge edge, crate or closed gate leaves him
// staggered for 1.2 s with his guard down, and every hit lands. 4 HP, drops
// 3 charge when defeated. Level JSON: an `enemies` entry with type "enforcer".
// Spec: .kiro/specs/enforcer-unit/ (Chief approved the v1 rules 2026-12-24).

import { TILE, GRAVITY, STUN_DURATION, STUN_COOLDOWN } from './constants.js';
import { ray, blocked } from './drone-weapons.js';
// electricity.js builds Image objects at import time, so Node scripts must
// import _dev/support/headless.mjs (which stubs Image) before this module.
import { ChargePickup } from './electricity.js';
import { drawHpBar, WHITE_FLASH } from './hit-fx.js';
import { applyHitPose, drawReactSprite, drawHitBurst } from './enemy-hit-fx.js';

// Every tuning number Chief approved, in one place. Tests import these too.
export const ENFORCER = Object.freeze({
  W: 30, H: 46, HP: 4, DROPS: 3,
  WALK_SPEED: 45, RUSH_SPEED: 260, RUSH_MAX: 256,
  SIGHT_X: 192, SIGHT_FEET_Y: 16,
  WINDUP: 0.6, STAGGER: 1.2, RECOVER: 0.5, RUSH_COOLDOWN: 1.0,
  KNOCKBACK: 420, HIT_FLASH: 0.25,
  // Req 6.5 is RECOMMENDED, not yet approved: set false to switch it off.
  TURN_ON_BACK_HIT: true, TURN_DELAY: 0.3,
  CHEST_Y: 18,      // px below the top of the box used for the sight line
  // Bolt hurtbox = drawn body height: idle art rows 4-125 at 104/128 -> ~99 px
  // over the 46 px physics box (see hurtBox()). Width stays W so a bolt still
  // meets the shield at his box edge (Req 6.6).
  HURT_W: 30, HURT_H: 96,
  DRAW_SIZE: 104,   // px square the 128 art is drawn into: idle ~120 rows -> ~98 px, 1.5x the hero's ~65.6 px
  FEET_ANCHOR: 126 / 128, // (lowest opaque row 125 across idle+walk + 1) / 128, see assets/sprites/enforcer/README.md
  EVENTS_MAX: 8,
  // Drawing only (task 8.1). The art's body centre sits 2 source px east of the
  // frame centre (idle x 34-98 of 128, README "Anchor and size"); that is 1.6
  // screen px, rounded to 2 so the frame stays on whole pixels. Negative = back
  // toward his centre; it is in facing-relative space, so the mirror keeps it.
  ART_OFFSET_X: -2,
  SHIELD_X: 26,     // screen px from his centre to the shield's front edge (idle bbox right edge 98)
  BASH_TIME: 0.3,   // bashT set by tryContact; the bash anim plays over it
  BLOCK_FX_TIME: 0.15, // blockFxT set by a blocked hit
  DEATH_HOLD: 0.4,  // s the last death frame stays (fading out) before he stops drawing
  // Hunt (phase two), combat-movement-v2 Req 10-12. CONFIRMED by Chief 2026-12-24
  // unless the spec marks them RECOMMENDED.
  HUNT_SPEED: 72, HUNT_SIGHT_X: 320, HUNT_LOSE: 3.0, HUNT_EXTRA: 192,
  ATTACK_CD: 0.8, BASH_RANGE: 56, SLAM_RANGE: 200,
  BASH_WINDUP: 0.25, BASH_ACTIVE: 0.1, BASH_GAP: 0.2, BASH_LUNGE: 16, BASH_REACH: 28, BASH_KNOCKBACK: 300,
  SLAM_WINDUP: 0.5, WAVE_SPEED: 240, WAVE_MAX: 224, WAVE_H: 16, WAVE_W: 20,
  FAST_WINDUP: 0.4, HUNT_GLOW: 1.0,
});

// -1 for any negative number (or numeric string), +1 for everything else.
export function normaliseFacing(v) {
  return Number(v) < 0 ? -1 : 1;
}

// Front hit (glossary): source is { x, dirX }. No source counts as a back hit
// (Req 6.7). A moving bolt is a front hit when it travels against his facing;
// melee and a bolt with no horizontal speed use the position rule, where being
// exactly level with his centre counts as front.
export function isFrontHit(e, source) {
  if (!source) return false;
  const dirX = Number(source.dirX) || 0;
  if (dirX !== 0) return Math.sign(dirX) === -e.facing;
  return Math.sign(source.x - e.cx) === e.facing || source.x === e.cx;
}

// Sight box (Req 3.1-3.4): Player alive, centre 0..SIGHT_X px ahead on the
// facing side, feet within SIGHT_FEET_Y px, and a clear chest-to-chest line.
// The line is walked by ray() from drone-weapons.js, whose blocked() checks
// solid tiles, crates and closed gates.
export function seesPlayer(e, player, level) {
  if (!player || player.dead) return false;
  const ahead = (player.cx - e.cx) * e.facing;
  if (!(ahead >= 0 && ahead <= ENFORCER.SIGHT_X)) return false;
  if (Math.abs((player.y + player.h) - (e.y + e.h)) > ENFORCER.SIGHT_FEET_Y) return false;
  return chestLineClear(e, player, level);
}

// Chest-to-chest line from his centre to the Player's, CHEST_Y below each top,
// walked by ray() (solid tiles, crates, closed gates). Shared by both sight rules.
function chestLineClear(e, player, level) {
  const o = { x: e.cx, y: e.y + ENFORCER.CHEST_Y };
  const dx = player.cx - o.x, dy = (player.y + ENFORCER.CHEST_Y) - o.y;
  const len = Math.hypot(dx, dy);
  // ray() reports a zero-length line as clear even when its only point is
  // blocked, so test that point directly.
  if (len === 0) return !blocked(level, o.x, o.y);
  return ray(level, o, Math.atan2(dy, dx), len) >= len;
}

// Hunt sight (combat-movement-v2 Req 10.6): Player alive, centre within
// HUNT_SIGHT_X px on EITHER side, feet within SIGHT_FEET_Y px, clear chest line.
export function seesHunt(e, player, level) {
  if (!player || player.dead) return false;
  if (!(Math.abs(player.cx - e.cx) <= ENFORCER.HUNT_SIGHT_X)) return false;
  if (Math.abs((player.y + player.h) - (e.y + e.h)) > ENFORCER.SIGHT_FEET_Y) return false;
  return chestLineClear(e, player, level);
}

// Hunt attack choice (Req 11.1-11.3), pure. `d` = centre-to-centre distance in
// px (its sign is ignored), `lastAttack` = null | 'bash' | 'slam' | 'ram'.
export function chooseAttack(d, lastAttack) {
  const dist = Math.abs(d);
  if (dist <= ENFORCER.BASH_RANGE) return 'bash';
  if (dist <= ENFORCER.SLAM_RANGE) return lastAttack === 'slam' ? 'ram' : 'slam';
  return 'ram';
}

// Source x for an Attack hit that travels in direction `dir` (-1 / +1) into the
// Hero (a ram, a bash shove, a Shockwave): a point 1 px from his centre on the
// side the hit comes from. Player.receiveHit's front test then follows the
// travel direction, not how far the two centres have crossed (task 11.1 clip 15:
// a ram that first registered 0.3 px past the Hero's centre was read as a hit
// from behind and landed through a raised guard). `fallback` is used when the
// player has no finite cx (fake players in older suites).
export function approachX(player, dir, fallback) {
  const cx = player?.cx;
  return Number.isFinite(cx) ? cx - dir : fallback;
}

// Does a Hero who is blocking toward an attacker moving in `dir` stand in the
// box `b` = { x, y, w, h }? Front = he faces against `dir` (approachX's rule).
export function guardMeets(player, dir, b) {
  if (!player || player.dead || !player.blocking) return false;
  if ((player._facingRight ? 1 : -1) !== -dir) return false;
  return player.x < b.x + b.w && player.x + player.w > b.x &&
         player.y < b.y + b.h && player.y + player.h > b.y;
}

// Which Hunt attack a mode belongs to, read when that attack ends (Req 11.11).
const ATTACK_OF_MODE = Object.freeze({ windup: 'ram', rush: 'ram', bash: 'bash', slam: 'slam' });

// One bash shove: wind-up + active + gap = 0.55 s, so the two-shove bash lasts 1.1 s.
export const SHOVE_TIME = ENFORCER.BASH_WINDUP + ENFORCER.BASH_ACTIVE + ENFORCER.BASH_GAP;

// What stops the box `box` = { x, y, w, h, grounded } moving `step` px in
// direction `dir` (-1 / +1)? Same probes as WheelDrone._step in city-drones.js:
//   'solid' : a solid tile at the leading edge, 2 px from the top or bottom;
//   'crate' / 'gate' : a crate or closed gate overlapping the moved box;
//   'ledge' : box.grounded is truthy and there is no solid tile 2 px below
//             the leading foot.
// `grounded` is read from the box itself: update() passes `landed` for this
// sub-step (true when he stood on or landed on ground). The patrol range is NOT
// checked here; the patrol edge is not an Obstacle (Req 5.6 versus 5.2).
export function obstacleAhead(level, box, dir, step) {
  const solid = (x, y) => level.solidAt(Math.floor(x / TILE), Math.floor(y / TILE));
  const next = box.x + dir * step;
  const edge = dir > 0 ? next + box.w : next;
  if (solid(edge, box.y + 2) || solid(edge, box.y + box.h - 2)) return 'solid';
  const hits = o => next < o.x + o.w && next + box.w > o.x && box.y < o.y + o.h && box.y + box.h > o.y;
  if ((level.crates || []).some(hits)) return 'crate';
  if ((level.gates || []).some(g => !g.open && hits(g))) return 'gate';
  if (box.grounded && !solid(edge, box.y + box.h + 2)) return 'ledge';
  return null;
}

export class Enforcer {
  constructor({ x, y, patrolLeft, patrolRight, speed = ENFORCER.WALK_SPEED, facing = 1 }) {
    this.type        = 'enforcer';
    this.x           = x;
    this.y           = y;
    this.w           = ENFORCER.W;
    this.h           = ENFORCER.H;
    this.patrolLeft  = patrolLeft;
    this.patrolRight = patrolRight;
    this.speed       = speed;
    this.facing      = normaliseFacing(facing);
    this.vx          = this.facing * this.speed; // the shared snapshot reads vx
    this.vy          = 0;
    this.grounded    = false; // set by each sub-step's fall-and-land check
    this.alive       = true;
    this.hp          = ENFORCER.HP;
    this.maxHp       = ENFORCER.HP;
    this._t          = 0;
    this._cooldown   = 0; // contact cooldown
    this._hitFlash   = 0;
    this.mode        = 'patrol'; // 'patrol' | 'windup' | 'rush' | 'stagger' | 'recover', Hunt adds 'chase' | 'bash' | 'slam'
    this.modeT       = 0;
    this.rushDist    = 0;
    this.rushCd      = 0;
    this.turnT       = 0; // seconds until a pending back-hit turn, 0 = none
    this.turnDir     = this.facing;
    // Req 6.5 switch, copied from ENFORCER (never from the level entry) so a
    // test can turn it off on one instance; the frozen ENFORCER stays the
    // only place to change it for the game.
    this.turnOnBackHit = ENFORCER.TURN_ON_BACK_HIT;
    this.deathT      = -1; // seconds since death, -1 while alive
    this.bashT       = 0;
    this.blockFxT    = 0;
    this.drops       = [{ type: 'charge', value: ENFORCER.DROPS }];
    this.events      = []; // drained by juice.observe()
    this._moved      = false; // drawing only, see update()
    // Hunt (combat-movement-v2 Req 10-12). `phase` sits next to `mode`:
    //   'patrol' : phase one, the enforcer-unit rules (sight box, wind-up, rush)
    //   'hunt'   : modes chase -> bash | slam | windup -> rush -> recover | stagger -> chase
    //   'return' : mode 'patrol', walking back into [patrolLeft, patrolRight]
    this.phase       = 'patrol';
    this.lostT       = 0;    // seconds the Hunt has not seen the Hero
    this.attackCd    = 0;    // seconds until the next Hunt attack may start
    this.lastAttack  = null; // null | 'bash' | 'slam' | 'ram'
    this.shove       = 0;    // bash shove index, 0 or 1 (task 7.2)
    // Shield bash state (task 7.2), all in the checkpoint snapshot:
    this._bashStage   = 'windup'; // 'windup' | 'active' | 'gap' of the current shove
    this._bashLunge   = 0;        // px lunged in the current shove (0..BASH_LUNGE)
    this._bashHit     = false;    // the current shove has delivered its Attack hit
    this._bashPerfect = false;    // a shove of this bash met a Perfect block -> stagger
    this.waves       = [];   // live Shockwaves (task 7.3)
    this.windupTime  = ENFORCER.WINDUP; // 0.6 phase-one rush, FAST_WINDUP 0.4 fast ram
  }

  // Hunt range (glossary): the patrol range widened by HUNT_EXTRA on each side.
  get huntLeft()  { return this.patrolLeft - ENFORCER.HUNT_EXTRA; }
  get huntRight() { return this.patrolRight + ENFORCER.HUNT_EXTRA; }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  // What the hero's bolt tests against: his drawn ~98 px frame, not the 46 px box.
  hurtBox() {
    const w = Math.max(this.w, ENFORCER.HURT_W), h = Math.max(this.h, ENFORCER.HURT_H);
    return { x: this.cx - w / 2, y: this.y + this.h - h, w, h };
  }

  // Requests every frame of every animation now (combat-movement-v2 Req 16.1),
  // called by the Level constructor. Before this, each animation's Images were
  // created the first time it was drawn, so his first hit drew the placeholder
  // box (dark grey, red stripe) until the `hit` frames decoded: the "red block"
  // Chief saw. The Images are shared module-wide (enforcerFrames caches them),
  // so several Enforcers request each file once. No-op without Image (Node).
  preload() {
    if (typeof Image !== 'function') return;
    for (const anim of Object.keys(ENFORCER_ANIMS)) enforcerFrames(anim);
  }

  overlaps(px, py, pw, ph) {
    return !(this.x + this.w <= px || this.x >= px + pw ||
             this.y + this.h <= py || this.y >= py + ph);
  }

  // Frame update. Timers run once per frame; movement runs in sub-steps of at
  // most 1/120 s with dt capped at 0.25 s, the same as the Wheel Drone, so a
  // tab stall cannot tunnel him through a floor or wall.
  update(dt, level, player) {
    if (!this.alive) {
      if (this.deathT >= 0) this.deathT += dt;
      // A Shockwave already sent keeps travelling after his death, so it still
      // resolves (hits or stops) the same way it would have; it just cannot
      // start a Hunt any more (_enterHunt ignores a dead Enforcer).
      let left = Math.min(dt, 0.25);
      while (left > 0 && this.waves.length) {
        const h = Math.min(left, 1 / 120);
        left -= h;
        this._wavesStep(h, level, player);
      }
      return;
    }
    this._t        += dt;
    this._cooldown  = Math.max(0, this._cooldown - dt);
    this._hitFlash  = Math.max(0, this._hitFlash - dt);
    this.bashT      = Math.max(0, this.bashT - dt);
    this.blockFxT   = Math.max(0, this.blockFxT - dt);
    const x0 = this.x;
    let remaining = Math.min(dt, 0.25);
    while (remaining > 0) {
      const h = Math.min(remaining, 1 / 120);
      remaining -= h;
      this._step(h, level, player);
      // Shockwaves run every sub-step whatever his phase or mode (a wave sent
      // before he leaves the Hunt still travels and can still hit).
      if (this.waves.length) this._wavesStep(h, level, player);
    }
    // Drawing only: patrol shows walk when he moved this frame, idle when he
    // stood (boxed in, speed 0). Not in the snapshot; it is rewritten every frame.
    this._moved = this.x !== x0;
  }

  // One sub-step: gravity and landing, the pending back-hit turn, then the
  // current state's behaviour (state diagram in design.md).
  // modeT ordering: modeT gains h BEFORE the state logic runs, and _setMode()
  // resets it to 0. So a sub-step that changes state ends with modeT === 0, and
  // a timed state (windup / stagger / recover) ends on the k-th sub-step after
  // the one that entered it, where k * h first reaches its duration.
  _step(h, level, player) {
    this.grounded = this._fall(h, level);
    if (this.turnT > 0) {
      this.turnT -= h;
      if (this.turnT <= 0) {
        this.turnT = 0;
        if (this.mode === 'patrol' || this.mode === 'chase') this.facing = this.turnDir;
      }
    }
    this.modeT += h;
    this.attackCd = Math.max(0, this.attackCd - h);
    const sees = this.phase === 'hunt' ? this._huntSight(h, level, player) : false;
    switch (this.mode) {
      case 'patrol':
        if (this.phase === 'return') this._returnStep(h, level);
        else this._patrolStep(h, level, player);
        break;
      case 'chase':   this._chaseStep(h, level, player, sees); break;
      case 'windup':  if (this._timeUp(this.windupTime)) { this.rushDist = 0; this._setMode('rush'); } break;
      case 'rush':    this._rushStep(h, level, player); break;
      case 'bash':    this._bashStep(h, level, player); break;
      case 'slam':    this._slamStep(); break;
      case 'stagger': if (this._timeUp(ENFORCER.STAGGER)) this._backToPatrol(); break;
      case 'recover': if (this._timeUp(ENFORCER.RECOVER)) this._backToPatrol(); break;
    }
    this.vx = this.facing * (this.mode === 'rush' ? ENFORCER.RUSH_SPEED
                           : this.mode === 'patrol' ? this.speed
                           : this.mode === 'chase' ? ENFORCER.HUNT_SPEED : 0);
  }

  // Every state change goes through here so modeT always restarts at 0.
  // While hunting, entering recover or stagger from a Hunt attack's mode ends
  // that attack: attack cooldown ATTACK_CD and lastAttack (Req 11.11).
  _setMode(mode) {
    if (this.phase === 'hunt' && (mode === 'recover' || mode === 'stagger')) {
      const kind = ATTACK_OF_MODE[this.mode];
      if (kind) { this.attackCd = ENFORCER.ATTACK_CD; this.lastAttack = kind; }
    }
    this.mode = mode;
    this.modeT = 0;
  }

  // 1e-9 absorbs the float drift of adding 1/120 many times.
  _timeUp(duration) { return this.modeT >= duration - 1e-9; }

  // Stagger / Recover end (Req 5.7, 5.8): patrol again with the rush cooldown.
  // While hunting they end in chase instead (combat-movement-v2 design).
  _backToPatrol() {
    if (this.phase === 'hunt') { this._setMode('chase'); return; }
    this.rushCd = ENFORCER.RUSH_COOLDOWN;
    this._setMode('patrol');
  }

  // Hunt entry (Req 10.1, 10.2): one of his Attack hits landed on the Hero, or
  // a Hero hit landed on him. Resets the lost-sight clock. Mid-attack (windup,
  // rush, bash, slam, stagger, recover) the mode is left alone and ends in
  // chase; from patrol (phase one or return) he starts chasing at once.
  _enterHunt() {
    if (!this.alive) return;
    this.phase = 'hunt';
    this.lostT = 0;
    if (this.mode === 'patrol') this._setMode('chase');
  }

  // Hunt end (Req 12.1, 12.2): walk back into the patrol range.
  _leaveHunt() {
    this.phase = 'return';
    this.lostT = 0;
    this._setMode('patrol');
  }

  // Once per sub-step while hunting: the Hero's death or HUNT_LOSE s without
  // sight ends the Hunt. A missing Player counts as not seen. Returns the sight.
  _huntSight(h, level, player) {
    if (player && player.dead) { this._leaveHunt(); return false; }
    const sees = seesHunt(this, player, level);
    if (sees) this.lostT = 0;
    else {
      this.lostT += h;
      if (this.lostT >= ENFORCER.HUNT_LOSE - 1e-9) { this._leaveHunt(); return false; }
    }
    return sees;
  }

  // Chase (Req 10.4, 10.5, 11.1-11.3, 11.11): face the Hero; with the attack
  // cooldown at 0 and the Hero seen, start the attack chooseAttack() picks.
  // Otherwise step toward him at HUNT_SPEED (never past his centre, so he does
  // not flip back and forth on top of him). A step that leaves the Hunt range
  // or meets an Obstacle (ledge included) is refused and he stands.
  _chaseStep(h, level, player, sees) {
    if (!player) return;
    const dx = player.cx - this.cx;
    if (this.turnT > 0) return; // a back-hit turn is pending: hold still, keep facing (Req 6.5)
    this.facing = Math.sign(dx) || this.facing;
    if (sees && this.attackCd === 0) {
      this._startAttack(chooseAttack(dx, this.lastAttack));
      return;
    }
    const step = Math.min(ENFORCER.HUNT_SPEED * h, Math.abs(dx));
    // A step into a Hero guarding toward him is refused too (task 11.2): he stops at
    // the guard, so his bash hit box meets it, instead of walking into the Hero's body
    // and past his centre, where body contact reads as a hit from behind.
    if (step > 0 && !this._refused(level, this.facing, step, this.huntLeft, this.huntRight) &&
        !this._intoGuard(player, step)) {
      this.x += this.facing * step;
    }
  }

  // Start a Hunt attack. 'ram' is the existing wind-up and rush with the short
  // FAST_WINDUP (Req 11.9). 'bash' is the two-shove shield bash (_bashStep);
  // 'slam' is the ground slam (_slamStep). Each start emits its wind-up event
  // for juice (Req 11.12): enforcer-windup, enforcer-bash-windup (per shove),
  // enforcer-slam-windup.
  _startAttack(kind) {
    switch (kind) {
      case 'ram':
        this.windupTime = ENFORCER.FAST_WINDUP;
        this._emit('enforcer-windup');
        this._setMode('windup');
        break;
      case 'bash':
        this.shove = 0;
        this._bashPerfect = false;
        this._setMode('bash');
        this._startShove();
        break;
      case 'slam':
        this._emit('enforcer-slam-windup');
        this._setMode('slam');
        break;
    }
  }

  // Ground slam (Req 11.5, 11.10, 11.11): stands still (vx 0) for SLAM_WINDUP,
  // facing where chase left him, then sends one Shockwave from his front edge
  // along his floor (his feet y), emits 'enforcer-slam' { x, y, dir } and
  // recovers. _setMode() then sets attackCd 0.8 and lastAttack 'slam'. A slam
  // never staggers him: a Perfect block of its wave happens far from him.
  _slamStep() {
    if (!this._timeUp(ENFORCER.SLAM_WINDUP)) return;
    const x = this.facing > 0 ? this.x + this.w : this.x;
    const y = this.y + this.h;
    // A new array, never push(): see _wavesStep on why waves are never mutated in place.
    this.waves = [...this.waves, { x, y, dir: this.facing, dist: 0, hitDone: false }];
    this._emit('enforcer-slam', { x, y, dir: this.facing });
    this._setMode('recover');
  }

  // The Shockwave's box: WAVE_W x WAVE_H standing on its floor y, with its
  // leading (front) edge at w.x, so it trails behind the front.
  static waveBox(w) {
    const W = ENFORCER.WAVE_W;
    return { x: w.dir > 0 ? w.x - W : w.x, y: w.y - ENFORCER.WAVE_H, w: W, h: ENFORCER.WAVE_H };
  }

  // One sub-step for every live Shockwave (Req 11.5-11.8):
  //   1. probe the move with obstacleAhead (solid tile at the leading edge, crate,
  //      closed gate, ledge = no solid tile 2 px below the leading edge): any
  //      Obstacle removes the wave on the spot, before it moves or hits. So a
  //      slam flush against a wall sends a wave that dies at once, with no hit;
  //   2. move min(WAVE_SPEED * h, WAVE_MAX - dist), so it never passes 224 px;
  //   3. hit test: the Hero is alive, grounded, his feet within 2 px of the wave's
  //      floor y and his box overlaps the wave box -> one Attack hit through
  //      receiveHit, x = the wave front, knockback dir * 300, kind 'wave'.
  //      A dodge does not use the wave's hit up (same rule as the bash shove);
  //      any other result sets hitDone, the contact cooldown (Req 1.6) and emits
  //      'enforcer-wave-hit'; a landed hit refreshes the Hunt (Req 10.1). After
  //      its hit the wave keeps travelling until it stops;
  //   4. removed once it has covered WAVE_MAX.
  // The array and each wave are replaced, never mutated in place, so a
  // checkpoint snapshot that ends up holding the same array or objects (a
  // shallow Object.assign restore) is never changed by later frames.
  _wavesStep(h, level, player) {
    const keep = [];
    for (const old of this.waves) {
      const move = Math.min(ENFORCER.WAVE_SPEED * h, ENFORCER.WAVE_MAX - old.dist);
      const box = { ...Enforcer.waveBox(old), grounded: true };
      if (move > 0 && obstacleAhead(level, box, old.dir, move) !== null) continue;
      const w = { ...old };
      w.x += w.dir * move;
      w.dist += move;
      if (!w.hitDone) this._waveContact(w, level, player);
      if (w.dist < ENFORCER.WAVE_MAX - 1e-9) keep.push(w);
    }
    this.waves = keep;
  }

  _waveContact(w, level, player) {
    if (!player || player.dead || !player.grounded) return;
    if (Math.abs(player.y + player.h - w.y) > 2) return;
    const b = Enforcer.waveBox(w);
    const overlap = player.x < b.x + b.w && player.x + player.w > b.x &&
                    player.y < b.y + b.h && player.y + player.h > b.y;
    if (!overlap) return;
    // Source x = the side the wave travels in from (approachX), not its front,
    // so the front test never depends on how far the front has crossed him.
    const r = this._hitHero(player, level, w.dir * ENFORCER.BASH_KNOCKBACK, 'wave', approachX(player, w.dir, w.x));
    if (r === 'dodged') return;
    w.hitDone = true;
    this._cooldown = STUN_COOLDOWN;
    this._emit('enforcer-wave-hit', { x: w.x, y: w.y, dir: w.dir, result: r });
    if (r === 'landed' && !player.dead) this._enterHunt();
  }

  // Start one bash shove's wind-up (Req 11.12: the wind-up sound per shove).
  _startShove() {
    this._bashStage = 'windup';
    this._bashLunge = 0;
    this._bashHit = false;
    this._emit('enforcer-bash-windup', { shove: this.shove });
  }

  // Shield bash (Req 11.4, 11.10). Two shoves; each one is, timed from the
  // shove's start (t = modeT - shove * SHOVE):
  //   windup  0    .. 0.25 s : stands still, guard up
  //   active  0.25 .. 0.35 s : lunges BASH_LUNGE px in total (BASH_LUNGE /
  //                            BASH_ACTIVE px/s), each sub-step refused by an
  //                            Obstacle (ledge included) or the Hunt range edge;
  //                            the hit box [front edge, front edge + BASH_REACH]
  //                            x his box height delivers one Attack hit
  //   gap     0.35 .. 0.55 s : stands still
  // After the second gap: recover, or stagger if either shove got 'perfect'.
  // _setMode() then sets attackCd 0.8 and lastAttack 'bash' (Req 11.11).
  // The sub-step that crosses into active only switches stage and starts the
  // bash clip (bashT); the lunge runs on the following 12 sub-steps at 1/120 s.
  _bashStep(h, level, player) {
    const B = ENFORCER;
    const t = this.modeT - this.shove * SHOVE_TIME;
    if (this._bashStage === 'windup') {
      if (t >= B.BASH_WINDUP - 1e-9) { this._bashStage = 'active'; this.bashT = B.BASH_TIME; }
      return;
    }
    if (this._bashStage === 'active') {
      const step = Math.min(B.BASH_LUNGE / B.BASH_ACTIVE * h, B.BASH_LUNGE - this._bashLunge);
      if (step > 1e-12) {
        // A refused step is lost, not carried over, so a wall cuts the lunge short.
        // A Hero guarding toward him also refuses it (_intoGuard): the shove meets the guard.
        this._bashLunge += step;
        if (!this._refused(level, this.facing, step, this.huntLeft, this.huntRight) &&
            !this._intoGuard(player, step)) this.x += this.facing * step;
      }
      if (!this._bashHit) this._bashContact(level, player);
      if (t >= B.BASH_WINDUP + B.BASH_ACTIVE - 1e-9) this._bashStage = 'gap';
      return;
    }
    if (t < SHOVE_TIME - 1e-9) return; // gap
    if (this.shove === 0) {
      this.shove = 1;
      this._startShove();
      return;
    }
    this._setMode(this._bashPerfect ? 'stagger' : 'recover');
  }

  // The active shove's hit box against the Hero. One Attack hit per shove:
  //   dodged  -> nothing; the shove stays live, so it can still hit later in the
  //              same active window if the Dash immunity runs out (same rule as
  //              tryContact, where a dodge starts no cooldown)
  //   perfect -> the bash ends in stagger (after the second shove's gap)
  //   blocked / landed -> 'enforcer-bash' event (thump + dust, as tryContact);
  //              landed also refreshes the Hunt (Req 10.1)
  // Every non-dodged result sets the contact cooldown so tryContact cannot add
  // a second hit on the same frames. The shove itself ignores that cooldown:
  // the bash is two Attack hits 0.55 s apart (Req 11.4) and STUN_COOLDOWN is
  // 1.2 s, so obeying it would cancel the second shove after any first one.
  _bashContact(level, player) {
    if (!player || player.dead) return;
    const front = this.facing > 0 ? this.x + this.w : this.x;
    const bx = this.facing > 0 ? front : front - ENFORCER.BASH_REACH;
    const overlap = player.x < bx + ENFORCER.BASH_REACH && player.x + player.w > bx &&
                    player.y < this.y + this.h && player.y + player.h > this.y;
    if (!overlap) return;
    // The shove pushes forward, so its source is the side it comes from (approachX).
    const r = this._hitHero(player, level, this.facing * ENFORCER.BASH_KNOCKBACK, 'bash',
                            approachX(player, this.facing, this.cx));
    if (r === 'dodged') return;
    this._bashHit = true;
    this._cooldown = STUN_COOLDOWN;
    if (r === 'perfect') { this._bashPerfect = true; return; }
    this._emit('enforcer-bash', r === 'blocked' ? { dir: this.facing, blocked: true, shove: this.shove }
                                                : { dir: this.facing, shove: this.shove });
    if (r === 'landed' && !player.dead) this._enterHunt();
  }

  // One Attack hit on the Hero through Player.receiveHit (combat-movement-v2
  // Req 1.1). Fake players in older suites have no receiveHit: they get the
  // pre-receiveHit stun + scatter, counted as 'landed'.
  // `x` is the hit's source x: his centre for plain body contact, approachX()
  // for a ram, a bash shove or a Shockwave.
  _hitHero(player, level, knockback, kind, x = this.cx) {
    if (typeof player.receiveHit === 'function') {
      return player.receiveHit(level, { x, knockback, kind, attacker: this });
    }
    player.stun(STUN_DURATION, knockback);
    player.scatter(level);
    return 'landed';
  }

  // Return (Req 12.1, 12.3): walk at `speed` toward the nearest point of the
  // patrol range; once his box is inside it (or covers a range narrower than
  // his box), patrol again with the rush cooldown. A refused step (Obstacle,
  // ledge) leaves him standing, still returning; a landed hit re-enters the Hunt.
  _returnStep(h, level) {
    const L = this.patrolLeft, R = this.patrolRight;
    const outL = this.x < L - 1e-9, outR = this.x + this.w > R + 1e-9;
    if ((!outL && !outR) || (outL && outR)) {
      this.phase = 'patrol';
      this.rushCd = ENFORCER.RUSH_COOLDOWN;
      return;
    }
    const dir = outL ? 1 : -1;
    this.facing = dir;
    const gap = outL ? L - this.x : this.x + this.w - R;
    const step = Math.min(this.speed * h, gap);
    const box = { x: this.x, y: this.y, w: this.w, h: this.h, grounded: this.grounded };
    if (step > 0 && obstacleAhead(level, box, dir, step) === null) this.x += dir * step;
  }

  // Queue a sound/effect event for juice.observe(): { name, x, y, ...data } in
  // world px. Capped at EVENTS_MAX, oldest dropped first, so a headless rig
  // that never drains the list cannot grow it without bound.
  _emit(name, data = {}) {
    this.events.push({ name, x: this.cx, y: this.y + ENFORCER.CHEST_Y, ...data });
    while (this.events.length > ENFORCER.EVENTS_MAX) this.events.shift();
  }

  // Would a step of `step` px along his facing put his box into a Hero who is
  // blocking toward him (guardMeets)? Used by the rush (only while the contact
  // cooldown runs), the chase walk and the bash lunge (task 11.2).
  _intoGuard(player, step) {
    return guardMeets(player, this.facing, { x: this.x + this.facing * step, y: this.y, w: this.w, h: this.h });
  }

  // Would a walk/rush step of `step` px in `dir` be refused? Leaving the range
  // [L, R] (the patrol range unless given) or meeting an Obstacle both refuse it.
  _refused(level, dir, step, L = this.patrolLeft, R = this.patrolRight) {
    const next = this.x + dir * step;
    if (next < L || next + this.w > R) return true;
    const box = { x: this.x, y: this.y, w: this.w, h: this.h, grounded: this.grounded };
    return obstacleAhead(level, box, dir, step) !== null;
  }

  // Rush (Req 5.1, 5.2, 5.5, 5.6): step min(RUSH_SPEED*h, RUSH_MAX - rushDist).
  // An Obstacle ahead -> Stagger without moving, plus the impact event at his
  // front edge. Leaving the patrol range -> clamp to the edge and Recover.
  // 256 px covered -> Recover. Touching the Player is tryContact's job (5.4),
  // with one exception (Req 1.3, 3.4): while the contact cooldown runs,
  // tryContact skips him, so a step that would overlap a Hero blocking toward
  // him ends the rush in Recover without moving and without a hit. He cannot
  // walk through a raised guard (task 11.1 clip 15).
  _rushStep(h, level, player) {
    const step = Math.min(ENFORCER.RUSH_SPEED * h, ENFORCER.RUSH_MAX - this.rushDist);
    if (step <= 0) { this._setMode('recover'); return; }
    const dir = this.facing;
    const box = { x: this.x, y: this.y, w: this.w, h: this.h, grounded: this.grounded };
    const obstacle = obstacleAhead(level, box, dir, step);
    if (obstacle !== null) {
      this._emit('enforcer-impact', { x: dir > 0 ? this.x + this.w : this.x, dir, obstacle });
      this._setMode('stagger');
      return;
    }
    const next = this.x + dir * step;
    if (this._cooldown > 0 && this._intoGuard(player, step)) {
      this._setMode('recover');
      return;
    }
    // The rush range is the patrol range in phase one and the Hunt range in the Hunt.
    const hunting = this.phase === 'hunt';
    const L = hunting ? this.huntLeft : this.patrolLeft;
    const R = hunting ? this.huntRight : this.patrolRight;
    if (next < L || next + this.w > R) {
      // Clamp to the edge, never moving backwards (he may already sit past
      // the edge if the range is narrower than his box).
      const x0 = this.x;
      this.x = dir > 0 ? Math.max(x0, Math.min(next, R - this.w))
                       : Math.min(x0, Math.max(next, L));
      this.rushDist += Math.abs(this.x - x0);
      this._setMode('recover');
      return;
    }
    this.x = next;
    this.rushDist += step;
    if (this.rushDist >= ENFORCER.RUSH_MAX - 1e-9) this._setMode('recover');
  }

  // Copy of the Wheel Drone's fall-and-land loop (WheelDrone._step in
  // city-drones.js). Returns true when he stood on or landed on ground.
  _fall(h, level) {
    const solid = (x, y) => level.solidAt(Math.floor(x / TILE), Math.floor(y / TILE));
    const oldBottom = this.y + this.h;
    this.vy += GRAVITY * h;
    const bottom = oldBottom + this.vy * h;
    for (let row = Math.floor(oldBottom / TILE); row <= Math.floor(bottom / TILE); row++) {
      if (row * TILE >= oldBottom - 0.01 &&
          (solid(this.x + 3, row * TILE) || solid(this.x + this.w - 3, row * TILE))) {
        this.y = row * TILE - this.h;
        this.vy = 0;
        return true;
      }
    }
    this.y += this.vy * h;
    return false;
  }

  // Patrol (Req 2.1-2.3, 2.5, 4.1, 4.3): with the rush cooldown at 0 and the
  // Player seen, face him and wind up. Otherwise walk `facing * speed * h`. A
  // step that would leave [patrolLeft, patrolRight] or meet an Obstacle turns
  // him around instead, but only when the other way is open: if both ways are
  // refused (a range narrower than his box, or boxed in) he keeps his facing
  // and stands still, so the mirrored sprite does not flicker every sub-step.
  _patrolStep(h, level, player) {
    this.rushCd = Math.max(0, this.rushCd - h);
    if (this.rushCd === 0 && seesPlayer(this, player, level)) {
      this.facing = Math.sign(player.cx - this.cx) || this.facing;
      this.windupTime = ENFORCER.WINDUP;
      this._emit('enforcer-windup');
      this._setMode('windup');
      return;
    }
    const step = this.speed * h;
    if (!this._refused(level, this.facing, step)) {
      this.x += this.facing * step;
    } else if (!this._refused(level, -this.facing, step)) {
      this.facing = -this.facing;
    }
  }

  // Shield rule (Req 6.1-6.3, 6.5, 6.7, 7.2-7.4, 7.6, 7.7). `source` is
  // { x, dirX }: melee passes { x: player.cx, dirX: 0 }, bolts pass
  // { x: bolt.cx, dirX: sign(bolt.vx) }. No source counts as a back hit.
  // Returns 'ignored' | 'blocked' | 'hit' | 'killed' for tests; callers ignore it.
  hit(level, source) {
    if (!this.alive) return 'ignored'; // also makes the drop happen only once
    const front = isFrontHit(this, source);
    if (front && this.mode !== 'stagger') {
      this._emit('enforcer-block', { x: this.facing > 0 ? this.x + this.w : this.x });
      this.blockFxT = ENFORCER.BLOCK_FX_TIME;
      return 'blocked';
    }
    this.hp = Math.max(0, this.hp - 1);
    this._hitFlash = ENFORCER.HIT_FLASH;
    this._whiteT = WHITE_FLASH; // white silhouette (combat-movement-v2 Req 16.3); not on a block
    if (this.hp === 0) {
      this.alive = false;
      this.deathT = 0;
      this.turnT = 0;
      this._dropCharge(level);
      return 'killed';
    }
    // Back-hit turn (Req 6.5): only for a real back hit, and only in patrol or
    // chase. update() applies it when turnT reaches 0, if he is still in one of
    // them. A landed hit starts the Hunt below, and chase holds his facing while
    // the turn is pending, so the Hero keeps the same 0.3 s on his back.
    if (this.turnOnBackHit && !front && (this.mode === 'patrol' || this.mode === 'chase')) {
      this.turnT = ENFORCER.TURN_DELAY;
      this.turnDir = source ? (Math.sign(source.x - this.cx) || -this.facing) : -this.facing;
    }
    this._enterHunt(); // combat-movement-v2 Req 10.2: a landed Hero hit starts the Hunt
    return 'hit';
  }

  // Same spread as _resolveDrops in entities.js: DROPS one-unit pickups at the
  // centre, each nudged up to 14 px sideways.
  _dropCharge(level) {
    if (!level?.pickups) return;
    for (let i = 0; i < ENFORCER.DROPS; i++) {
      const ox = (Math.random() - 0.5) * 28;
      level.pickups.push(new ChargePickup(this.cx + ox, this.cy, 1));
    }
  }

  // Contact (Req 5.4, 7.6, 8.1-8.5; combat-movement-v2 Req 1.1, 1.5, 1.6,
  // 3.3, 3.4): KNOCKBACK 420, pushed away from his centre, routed through
  // Player.receiveHit so block and dash work against him. Acts on the result:
  //   dodged  -> nothing: no cooldown, no bash, no event; a rush keeps going
  //              and the Hero passes through him
  //   perfect -> cooldown; a rush ends in stagger with the same
  //              'enforcer-impact' event as a wall stagger (obstacle: 'perfect-block')
  //   blocked -> cooldown, bash clip, 'enforcer-bash' { blocked: true };
  //              a rush ends in recover
  //   landed  -> as before: cooldown, bash clip, 'enforcer-bash'; a rush ends
  //              in recover; and he enters the Hunt (Req 10.1)
  // Outside a rush (patrol contact) perfect and blocked only set the cooldown
  // (blocked also plays the bash, since his shove met the shield).
  tryContact(player, level) {
    if (!this.alive || this._cooldown > 0 || !player) return;
    if (!this.overlaps(player.x, player.y, player.w, player.h)) return;
    const dir = player.cx <= this.cx ? -1 : 1;
    const rushing = this.mode === 'rush';
    // During a bash the shove's own hit box does the hitting (_bashContact);
    // body contact still counts, gated by the shared _cooldown above.
    // Source x: a ram is judged by the side it travels in from (approachX), as
    // long as the Hero's centre is not behind his back edge (a Hero overlapping
    // his back while he rushes away keeps the centre rule). Plain body contact
    // keeps his centre. The knockback direction is unchanged (centre rule).
    const ahead = (player.cx - this.cx) * this.facing;
    const srcX = rushing && ahead >= -this.w / 2 ? approachX(player, this.facing, this.cx) : this.cx;
    const r = this._hitHero(player, level, dir * ENFORCER.KNOCKBACK, rushing ? 'ram' : 'contact', srcX);
    if (r === 'dodged') return;
    this._cooldown = STUN_COOLDOWN;
    if (r === 'perfect') {
      if (rushing) {
        this._emit('enforcer-impact', { x: this.facing > 0 ? this.x + this.w : this.x,
                                        dir: this.facing, obstacle: 'perfect-block' });
        this._setMode('stagger');
      }
      return;
    }
    this.bashT = ENFORCER.BASH_TIME;
    this._emit('enforcer-bash', r === 'blocked' ? { dir, blocked: true } : { dir });
    // Hunt entry (Req 10.1) BEFORE the rush ends, so a landed rush counts as
    // his first Hunt attack (attack cooldown, lastAttack 'ram'). A dead Hero
    // reports 'landed' with no effect; that never starts a Hunt.
    if (r === 'landed' && !player.dead) this._enterHunt();
    if (rushing) this._setMode('recover');
  }

  // World-space draw, called by Level.draw for every enemy, dead or alive
  // (Req 4.4, 7.2, 7.5, 7.8, 8.5, 10.3, 10.5, 10.6, 10.8). The animation is
  // chosen by enforcerAnimFrame(). Origin = his feet centre; west mirrors the
  // east-facing art. Frames that have not loaded draw a placeholder box.
  // Hunt additions (combat-movement-v2 task 7.5, Req 10.3, 15.1-15.3): the red
  // visor glow while hunting, the slam clip (bash stand-in until its frames
  // load) and his Shockwaves, drawn last.
  draw(ctx) {
    const pick = enforcerAnimFrame(this);
    if (!pick) { this._drawWaves(ctx); return; } // death played and held: only his live Shockwaves (Req 7.5)
    const S = ENFORCER.DRAW_SIZE;
    let anim = pick.anim, frame = pick.frame;
    let img = enforcerFrames(anim)[frame];
    // Stand-in: slam frames not loaded (yet, or missing) -> the bash clip at the
    // same index (bash f003 is its full reach, like the slam's impact f003).
    if (anim === 'slam' && !frameReady(img)) {
      anim = 'bash';
      frame = Math.min(ENFORCER_ANIMS.bash.frames - 1, frame);
      img = enforcerFrames(anim)[frame];
    }
    const loaded = frameReady(img);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(this.cx), Math.round(this.y + this.h));
    applyHitPose(ctx, this);               // knock / lean / squash on a landed hit (enemy-hit-fx.js)
    if (this.facing < 0) ctx.scale(-1, 1); // local +x = facing side from here on
    if (pick.alpha < 1) ctx.globalAlpha = pick.alpha;
    if (loaded) {
      const dx = -S / 2 + ENFORCER.ART_OFFSET_X, dy = -S * ENFORCER.FEET_ANCHOR;
      // The frame, plus the hit reaction (enemy-hit-fx.js) or, with no reaction running,
      // the white silhouette while _whiteT > 0 (Req 7.2, 16.3), same rectangle, inside the mirror.
      // The _hitFlash 'hit' clip choice is unchanged.
      drawReactSprite(ctx, img, dx, dy, S, S, this);
    } else {
      // Placeholder (Req 10.6): dark grey collision box, red stripe on the facing side.
      ctx.fillStyle = '#3b3a44';
      ctx.fillRect(-this.w / 2, -this.h, this.w, this.h);
      ctx.fillStyle = '#e0303a';
      ctx.fillRect(this.w / 2 - 5, -this.h, 5, this.h);
    }
    ctx.globalAlpha = 1;
    // Hunt glow (combat-movement-v2 Req 10.3): while hunting, an additive red
    // glow over his visor light, alpha huntGlowAlpha(_t) = 0.35 + 0.25*sin(_t*12).
    // Two filled arcs (no gradient, no offscreen canvas) at the visor position
    // of the frame actually drawn (ENFORCER_VISOR), mapped through the same
    // 128 -> DRAW_SIZE rectangle as the image. It is inside the mirror, so it
    // follows his facing. Not drawn on the placeholder (no art, no visor).
    if (this.alive && this.phase === 'hunt' && loaded) {
      const v = ENFORCER_VISOR[anim]?.[frame];
      if (v) {
        const k = S / 128;
        const gx = Math.round(-S / 2 + ENFORCER.ART_OFFSET_X + (v[0] + 0.5) * k);
        const gy = Math.round(-S * ENFORCER.FEET_ANCHOR + (v[1] + 0.5) * k);
        const a = huntGlowAlpha(this._t);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = '#ff2a1a';
        ctx.globalAlpha = a * 0.5;
        ctx.beginPath(); ctx.arc(gx, gy, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff6a48';
        ctx.globalAlpha = a;
        ctx.beginPath(); ctx.arc(gx, gy, 3, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
    }
    // Wind-up glow (Req 4.4): two additive red ellipses over his body, pulsing
    // with 0.35 + 0.35*sin(_t*30). Pure canvas, no offscreen tint buffer: it
    // also lights the background just around him, which reads as a glow.
    if (this.alive && this.mode === 'windup') {
      const a = 0.35 + 0.35 * Math.sin(this._t * 30);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#ff2a1a';
      ctx.globalAlpha = a * 0.45;
      ctx.beginPath(); ctx.ellipse(0, -S * 0.45, 30, 50, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = a * 0.55;
      ctx.beginPath(); ctx.ellipse(0, -S * 0.42, 20, 36, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    // Block spark at the shield's front edge, chest height, shrinking over
    // blockFxT (juice adds its own sparks from the enforcer-block event).
    if (this.alive && this.blockFxT > 0) {
      const k = Math.min(1, this.blockFxT / ENFORCER.BLOCK_FX_TIME);
      const sx = ENFORCER.SHIELD_X, sy = -(this.h - ENFORCER.CHEST_Y), r = Math.round(2 + 6 * k);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = k;
      ctx.fillStyle = '#7fe8ff';
      ctx.fillRect(sx - r, sy - 1, r * 2, 2);
      ctx.fillRect(sx - 1, sy - r, 2, r * 2);
      ctx.fillStyle = '#fffbe0';
      ctx.fillRect(sx - 2, sy - 2, 4, 4);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    drawHitBurst(ctx, this);
    // HP bar (Req 7.8): the shared bar in hit-fx.js, same as every other enemy
    // (combat-movement-v2 Req 16.7: white lag segment, fade-out after the last hit).
    drawHpBar(ctx, this);
    this._drawWaves(ctx);
  }

  // Live Shockwaves, world space, drawn whether he is alive or not (a wave
  // sent before his death keeps travelling, see update()).
  _drawWaves(ctx) {
    for (const w of this.waves) drawShockwave(ctx, w);
  }

  // Checkpoint fields on top of the shared enemy snapshot in Level.snapshot,
  // which already stores x, y, vx, hp, alive, _cooldown, _hitFlash, _t
  // (Req 9.1, 9.2; combat-movement-v2 Req 12.4). `grounded` is included although
  // _step() rewrites it from _fall() before reading it, so a restored Enforcer
  // reads the saved value until his next update (draw, tests). `vx` is rewritten
  // at the end of every sub-step. Audit (task 7.4) of everything else he owns:
  //   fixed after construction: type, w, h, speed, patrolLeft, patrolRight,
  //     maxHp, drops, turnOnBackHit;
  //   transient: `events` (cleared by Level.restore so a rewind never replays a
  //     sound) and `_moved` (drawing only, rewritten by every update()).
  // Every other field that changes in update(), hit(), tryContact() or is read
  // by enforcerAnimFrame() is in the object below.
  snapshotCombat() {
    return {
      vy: this.vy, facing: this.facing, grounded: this.grounded,
      mode: this.mode, modeT: this.modeT,
      rushDist: this.rushDist, rushCd: this.rushCd,
      turnT: this.turnT, turnDir: this.turnDir,
      deathT: this.deathT, bashT: this.bashT, blockFxT: this.blockFxT,
      // Hunt state (combat-movement-v2 Req 12.4). `waves` is deep-copied here so
      // the snapshot never shares a wave with the live Enforcer; Level.restore
      // deep-copies it again on the way back, like _plasma.
      phase: this.phase, lostT: this.lostT, attackCd: this.attackCd,
      lastAttack: this.lastAttack, shove: this.shove, windupTime: this.windupTime,
      waves: this.waves.map(w => ({ ...w })),
      // Mid-bash state (task 7.2), so a restore resumes the same shove.
      _bashStage: this._bashStage, _bashLunge: this._bashLunge,
      _bashHit: this._bashHit, _bashPerfect: this._bashPerfect,
    };
  }

  // Called by Level.restore after Object.assign(this, saved). A snapshot taken
  // before the Hunt existed has no `phase` key, so Object.assign would leave
  // whatever the live Enforcer had, possibly mid-Hunt with live Shockwaves.
  // Such a snapshot describes a phase-one Enforcer: put every Hunt field back to
  // its constructor default (phase 'patrol', no waves, no bash in progress), and
  // a Hunt-only mode (which an old snapshot cannot have saved) back to patrol.
  restoreCombat(saved) {
    if (!saved || 'phase' in saved) return;
    this.phase = 'patrol';
    this.lostT = 0;
    this.attackCd = 0;
    this.lastAttack = null;
    this.shove = 0;
    this._bashStage = 'windup';
    this._bashLunge = 0;
    this._bashHit = false;
    this._bashPerfect = false;
    this.waves = [];
    this.windupTime = ENFORCER.WINDUP;
    if (this.mode === 'chase' || this.mode === 'bash' || this.mode === 'slam') {
      this.mode = 'patrol';
      this.modeT = 0;
    }
  }
}

// Frame counts and timing for assets/sprites/enforcer/<anim>/frame_NNN.png (128x128, east-facing,
// mirrored for west). windup 8/13 = 0.62 s (WINDUP 0.6), bash 8/27 = 0.30 s (bash anim 0.3 s),
// hit 6/16 = 0.375 s, death 8/10 = 0.8 s, walk 8 fps ~ 45 px/s foot travel. See the README there.
export const ENFORCER_ANIMS = Object.freeze({
  idle:   Object.freeze({ frames: 4, fps: 6,  loop: true }),
  walk:   Object.freeze({ frames: 6, fps: 8,  loop: true }),
  windup: Object.freeze({ frames: 8, fps: 13, loop: false }),
  rush:   Object.freeze({ frames: 8, fps: 14, loop: true }),
  bash:   Object.freeze({ frames: 8, fps: 27, loop: false }),
  hit:    Object.freeze({ frames: 6, fps: 16, loop: false }),
  death:  Object.freeze({ frames: 8, fps: 10, loop: false }),
  slam:   Object.freeze({ frames: 9, fps: 14, loop: false }), // 0.64 s; shield hits the floor on f003, held f004
});

export function enforcerFramePath(anim, i) {
  return `assets/sprites/enforcer/${anim}/frame_${String(i).padStart(3, '0')}.png`;
}

// Frames per animation, built on first use (Enforcer.preload from the Level
// constructor, or draw), never at import time, so Node suites can import this
// module without an Image stub.
const _frames = new Map();
export function enforcerFrames(anim) {
  let list = _frames.get(anim);
  if (!list) {
    list = Array.from({ length: ENFORCER_ANIMS[anim].frames }, (_, i) => {
      const img = new Image();
      img.src = enforcerFramePath(anim, i);
      return img;
    });
    _frames.set(anim, list);
  }
  return list;
}

// Looping frame from a running clock, or a one-shot frame from the time since
// it started, held on its last frame.
function loopFrame(anim, t) {
  const a = ENFORCER_ANIMS[anim];
  return Math.floor(Math.max(0, t) * a.fps) % a.frames;
}
function onceFrame(anim, elapsed) {
  const a = ENFORCER_ANIMS[anim];
  return Math.min(a.frames - 1, Math.floor(Math.max(0, elapsed) * a.fps));
}

// Pure: which animation and frame draw(ctx) shows for Enforcer `e`, plus the
// alpha for the death fade. Returns null when nothing is drawn. First match:
//   dead      -> death, once from deathT; the last frame stays DEATH_HOLD s
//                fading out, then null (Req 7.5)
//   bashT > 0 -> bash, once over BASH_TIME (Req 8.5)
//   stagger   -> hit, played once from modeT and held on its last frame (Req 10.8)
//   _hitFlash -> hit, once over HIT_FLASH
//   windup    -> windup, once from modeT, held (f004-f007 are the hold)
//   rush      -> rush, loop on _t
//   bash      -> (bashT is 0: a shove's wind-up) bash f000, the guard-up brace.
//                Each shove's active start sets bashT = BASH_TIME, so the row
//                above plays the bash clip once per shove over its active 0.1 s
//                + gap 0.2 s (the clip is 8/27 = 0.296 s) (Req 15.2)
//   slam      -> slam f000-f002 spread evenly over the SLAM_WINDUP 0.5 s, so
//                the impact frame f003 is first shown on the sub-step the
//                Shockwave spawns (Req 15.1)
//   slam follow-through: recover straight after a slam -> slam f003-f008 at
//                14 fps from modeT (0.43 s, inside the 0.5 s recover), then idle.
//                "Straight after a slam" = hunting, lastAttack 'slam' and
//                attackCd + modeT === ATTACK_CD: the slam's end sets attackCd 0.8
//                and modeT 0 together and both then move by h per sub-step, so
//                a recover not started by a slam (a stale lastAttack) never
//                matches. No new state, so nothing extra in the snapshot.
//   chase     -> walk at 1.6x its fps (loop on _t * 1.6) when he moved this
//                frame, else idle (Req 15.3)
//   patrol    -> walk, loop on _t; idle when he did not move this frame
//   recover   -> idle, loop on _t
export function enforcerAnimFrame(e) {
  if (!e.alive) {
    const t = Math.max(0, e.deathT);
    const a = ENFORCER_ANIMS.death;
    const played = a.frames / a.fps;
    if (t >= played + ENFORCER.DEATH_HOLD) return null;
    const alpha = t <= played ? 1 : 1 - (t - played) / ENFORCER.DEATH_HOLD;
    return { anim: 'death', frame: onceFrame('death', t), alpha };
  }
  if (e.bashT > 0) return { anim: 'bash', frame: onceFrame('bash', ENFORCER.BASH_TIME - e.bashT), alpha: 1 };
  if (e.mode === 'stagger') return { anim: 'hit', frame: onceFrame('hit', e.modeT), alpha: 1 };
  if (e._hitFlash > 0) return { anim: 'hit', frame: onceFrame('hit', ENFORCER.HIT_FLASH - e._hitFlash), alpha: 1 };
  if (e.mode === 'windup') return { anim: 'windup', frame: onceFrame('windup', e.modeT), alpha: 1 };
  if (e.mode === 'rush') return { anim: 'rush', frame: loopFrame('rush', e._t), alpha: 1 };
  if (e.mode === 'bash') return { anim: 'bash', frame: 0, alpha: 1 };
  if (e.mode === 'slam') {
    const raise = SLAM_IMPACT_FRAME; // f000-f002 over the wind-up
    return { anim: 'slam', frame: Math.min(raise - 1, Math.floor(e.modeT / (ENFORCER.SLAM_WINDUP / raise) + 1e-9)), alpha: 1 };
  }
  if (slamFollowThrough(e)) {
    const f = SLAM_IMPACT_FRAME + Math.floor(e.modeT * ENFORCER_ANIMS.slam.fps + 1e-9);
    if (f < ENFORCER_ANIMS.slam.frames) return { anim: 'slam', frame: f, alpha: 1 };
  }
  if (e.mode === 'chase' && e._moved) return { anim: 'walk', frame: loopFrame('walk', e._t * ENFORCER_HUNT_WALK_RATE), alpha: 1 };
  if (e.mode === 'patrol' && e._moved) return { anim: 'walk', frame: loopFrame('walk', e._t), alpha: 1 };
  return { anim: 'idle', frame: loopFrame('idle', e._t), alpha: 1 };
}

// Hunt drawing constants (task 7.5).
export const ENFORCER_HUNT_WALK_RATE = 1.6; // chase walk plays at 1.6x the walk fps (Req 15.3)
export const SLAM_IMPACT_FRAME = 3;         // slam f003: shield bottom edge on the floor (README "Ground slam")

function slamFollowThrough(e) {
  return e.phase === 'hunt' && e.mode === 'recover' && e.lastAttack === 'slam' &&
         Math.abs(e.attackCd + e.modeT - ENFORCER.ATTACK_CD) < 1e-6;
}

// Visor light centre per animation frame, in source px of the 128 east-facing
// frame: the centroid of the largest red (R > 150, R > 2G, R > 2B) 8-connected
// blob, measured from the shipped PNGs on 2026-12-24 (task 7.5). The Hunt glow
// is drawn here, so it follows the head through every clip. If the art is
// regenerated, re-measure (the asset audit does not check this table).
export const ENFORCER_VISOR = Object.freeze({
  idle:   [[77, 23], [75, 22], [74, 21], [75, 22]],
  walk:   [[69, 20], [70, 20], [68, 20], [67, 20], [70, 20], [68, 20]],
  windup: [[72, 24], [77, 28], [82, 37], [85, 45], [86, 49], [86, 49], [86, 49], [86, 49]],
  rush:   [[90, 32], [91, 29], [92, 25], [92, 26], [90, 32], [91, 29], [92, 25], [92, 27]],
  bash:   [[65, 20], [67, 21], [84, 28], [100, 36], [96, 34], [84, 27], [72, 22], [67, 20]],
  hit:    [[53, 17], [44, 17], [47, 20], [54, 25], [56, 26], [56, 26]],
  death:  [[73, 26], [76, 34], [79, 42], [80, 45], [84, 52], [85, 52], [86, 55], [86, 56]],
  slam:   [[60, 18], [53, 17], [77, 29], [95, 44], [95, 44], [92, 40], [81, 29], [72, 22], [68, 19]],
});

// Hunt glow alpha (Req 10.3): 0.35 + 0.25 * sin(t * 12), times HUNT_GLOW, in [0, 1].
export function huntGlowAlpha(t) {
  return Math.max(0, Math.min(1, (0.35 + 0.25 * Math.sin(t * 12)) * ENFORCER.HUNT_GLOW));
}

const frameReady = img => !!(img && img.complete && img.naturalWidth);

// Small deterministic hash in [0, 1) for the Shockwave crackle (no Math.random,
// so drawing never disturbs a seeded run).
function hash01(a, b) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// Shockwave look (Req 11.5 drawing): code only, no sprite. In world space, on
// the wave's floor line w.y, inside Enforcer.waveBox(w) (WAVE_W x WAVE_H, front
// at w.x):
//   3 jagged vertical crackle lines, additive: the front one white-hot with a
//     red rim, the two behind it red and shorter. Heights and the zig-zag come
//     from hash01 of the line and a flicker step, floor(dist / 6) (a new shape
//     every 6 px = 40 times a second at 240 px/s). Timing from w.dist, not his
//     clock, so the crackle keeps moving after he dies.
//   4 grey dust pixels kicked up behind it (normal blending).
// Fades to 50 % over its WAVE_MAX travel. Every rectangle sits on whole pixels.
export function drawShockwave(ctx, w) {
  const W = ENFORCER.WAVE_W, H = ENFORCER.WAVE_H;
  const step = Math.floor(w.dist / 6);
  const fade = 1 - 0.5 * Math.min(1, w.dist / ENFORCER.WAVE_MAX);
  const floor = Math.round(w.y);
  const front = Math.round(w.x);
  const back = -w.dir; // +1 / -1: from the front toward the trailing edge
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const base = front + back * (2 + i * 7);
    const tall = Math.round(H * (i === 0 ? 0.7 + 0.3 * hash01(i, step) : 0.35 + 0.4 * hash01(i + 7, step)));
    ctx.globalAlpha = fade * (i === 0 ? 1 : 0.75);
    for (let y = 0; y < tall; y += 2) {
      const jx = Math.round((hash01(i * 31 + y, step) - 0.5) * 4);
      const x = base + jx;
      ctx.fillStyle = '#ff3a2a';
      ctx.fillRect(x - 1, floor - y - 2, 3, 2);
      if (i === 0) { ctx.fillStyle = '#fff4e8'; ctx.fillRect(x, floor - y - 2, 1, 2); }
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#8a8790';
  for (let k = 0; k < 4; k++) {
    ctx.globalAlpha = fade * 0.8;
    const dx = Math.round(4 + hash01(k + 50, step) * (W - 4));
    const dy = Math.round(1 + hash01(k + 90, step) * 4);
    ctx.fillRect(front + back * dx, floor - dy, 1, 1);
  }
  ctx.restore();
}
