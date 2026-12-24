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
  const o = { x: e.cx, y: e.y + ENFORCER.CHEST_Y };
  const dx = player.cx - o.x, dy = (player.y + ENFORCER.CHEST_Y) - o.y;
  const len = Math.hypot(dx, dy);
  // ray() reports a zero-length line as clear even when its only point is
  // blocked, so test that point directly.
  if (len === 0) return !blocked(level, o.x, o.y);
  return ray(level, o, Math.atan2(dy, dx), len) >= len;
}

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
    this.mode        = 'patrol'; // 'patrol' | 'windup' | 'rush' | 'stagger' | 'recover'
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
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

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
        if (this.mode === 'patrol') this.facing = this.turnDir;
      }
    }
    this.modeT += h;
    switch (this.mode) {
      case 'patrol':  this._patrolStep(h, level, player); break;
      case 'windup':  if (this._timeUp(ENFORCER.WINDUP)) { this.rushDist = 0; this._setMode('rush'); } break;
      case 'rush':    this._rushStep(h, level); break;
      case 'stagger': if (this._timeUp(ENFORCER.STAGGER)) this._backToPatrol(); break;
      case 'recover': if (this._timeUp(ENFORCER.RECOVER)) this._backToPatrol(); break;
    }
    this.vx = this.facing * (this.mode === 'rush' ? ENFORCER.RUSH_SPEED
                           : this.mode === 'patrol' ? this.speed : 0);
  }

  // Every state change goes through here so modeT always restarts at 0.
  _setMode(mode) {
    this.mode = mode;
    this.modeT = 0;
  }

  // 1e-9 absorbs the float drift of adding 1/120 many times.
  _timeUp(duration) { return this.modeT >= duration - 1e-9; }

  // Stagger / Recover end (Req 5.7, 5.8): patrol again with the rush cooldown.
  _backToPatrol() {
    this.rushCd = ENFORCER.RUSH_COOLDOWN;
    this._setMode('patrol');
  }

  // Queue a sound/effect event for juice.observe(): { name, x, y, ...data } in
  // world px. Capped at EVENTS_MAX, oldest dropped first, so a headless rig
  // that never drains the list cannot grow it without bound.
  _emit(name, data = {}) {
    this.events.push({ name, x: this.cx, y: this.y + ENFORCER.CHEST_Y, ...data });
    while (this.events.length > ENFORCER.EVENTS_MAX) this.events.shift();
  }

  // Would a walk/rush step of `step` px in `dir` be refused? Leaving the patrol
  // range or meeting an Obstacle both refuse it.
  _refused(level, dir, step) {
    const next = this.x + dir * step;
    if (next < this.patrolLeft || next + this.w > this.patrolRight) return true;
    const box = { x: this.x, y: this.y, w: this.w, h: this.h, grounded: this.grounded };
    return obstacleAhead(level, box, dir, step) !== null;
  }

  // Rush (Req 5.1, 5.2, 5.5, 5.6): step min(RUSH_SPEED*h, RUSH_MAX - rushDist).
  // An Obstacle ahead -> Stagger without moving, plus the impact event at his
  // front edge. Leaving the patrol range -> clamp to the edge and Recover.
  // 256 px covered -> Recover. Touching the Player is tryContact's job (5.4).
  _rushStep(h, level) {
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
    if (next < this.patrolLeft || next + this.w > this.patrolRight) {
      // Clamp to the edge, never moving backwards (he may already sit past
      // the edge if the range is narrower than his box).
      const x0 = this.x;
      this.x = dir > 0 ? Math.max(x0, Math.min(next, this.patrolRight - this.w))
                       : Math.min(x0, Math.max(next, this.patrolLeft));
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
    if (this.hp === 0) {
      this.alive = false;
      this.deathT = 0;
      this.turnT = 0;
      this._dropCharge(level);
      return 'killed';
    }
    // Back-hit turn (Req 6.5): only for a real back hit, and only in patrol.
    // update() applies it when turnT reaches 0, if he is still in patrol.
    if (this.turnOnBackHit && !front && this.mode === 'patrol') {
      this.turnT = ENFORCER.TURN_DELAY;
      this.turnDir = source ? (Math.sign(source.x - this.cx) || -this.facing) : -this.facing;
    }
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

  // Contact (Req 5.4, 7.6, 8.1-8.5): same as the other enemies in entities.js
  // but with KNOCKBACK 420, pushed away from his centre. One stun per
  // STUN_COOLDOWN; a rush that touches the Player ends in recover.
  tryContact(player, level) {
    if (!this.alive || this._cooldown > 0 || !player) return;
    if (!this.overlaps(player.x, player.y, player.w, player.h)) return;
    const dir = player.cx <= this.cx ? -1 : 1;
    player.stun(STUN_DURATION, dir * ENFORCER.KNOCKBACK);
    player.scatter(level);
    this._cooldown = STUN_COOLDOWN;
    this.bashT = ENFORCER.BASH_TIME;
    this._emit('enforcer-bash', { dir });
    if (this.mode === 'rush') this._setMode('recover');
  }

  // World-space draw, called by Level.draw for every enemy, dead or alive
  // (Req 4.4, 7.2, 7.5, 7.8, 8.5, 10.3, 10.5, 10.6, 10.8). The animation is
  // chosen by enforcerAnimFrame(). Origin = his feet centre; west mirrors the
  // east-facing art. Frames that have not loaded draw a placeholder box.
  draw(ctx) {
    const pick = enforcerAnimFrame(this);
    if (!pick) return; // death played and held: stop drawing (Req 7.5)
    const S = ENFORCER.DRAW_SIZE;
    const img = enforcerFrames(pick.anim)[pick.frame];
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(this.cx), Math.round(this.y + this.h));
    if (this.facing < 0) ctx.scale(-1, 1); // local +x = facing side from here on
    if (pick.alpha < 1) ctx.globalAlpha = pick.alpha;
    // Hit flash, same flicker as drawBody in city-drones.js (Req 7.2). update()
    // stops counting _hitFlash down once he is dead, so time it from deathT.
    const flashing = this.alive ? this._hitFlash > 0 : this.deathT < ENFORCER.HIT_FLASH;
    if (flashing) ctx.globalAlpha = pick.alpha * (.55 + .45 * Math.cos(this._t * 40));
    if (img && img.complete && img.naturalWidth) {
      ctx.drawImage(img, -S / 2 + ENFORCER.ART_OFFSET_X, -S * ENFORCER.FEET_ANCHOR, S, S);
    } else {
      // Placeholder (Req 10.6): dark grey collision box, red stripe on the facing side.
      ctx.fillStyle = '#3b3a44';
      ctx.fillRect(-this.w / 2, -this.h, this.w, this.h);
      ctx.fillStyle = '#e0303a';
      ctx.fillRect(this.w / 2 - 5, -this.h, 5, this.h);
    }
    ctx.globalAlpha = 1;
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
    // HP bar, same as drawBody in city-drones.js (Req 7.8).
    if (this.alive && this.hp < this.maxHp) {
      ctx.fillStyle = '#24162f'; ctx.fillRect(this.x, this.y - 10, this.w, 3);
      ctx.fillStyle = '#e05d93'; ctx.fillRect(this.x, this.y - 10, this.w * this.hp / this.maxHp, 3);
    }
  }

  // Checkpoint fields on top of the shared enemy snapshot in Level.snapshot,
  // which already stores x, y, vx, hp, alive, _cooldown, _hitFlash, _t
  // (Req 9.1, 9.2). `grounded` is included although _step() rewrites it from
  // _fall() before reading it, so a restored Enforcer reads the saved value
  // until his next update (draw, tests). Everything else he owns is fixed
  // after construction (speed, patrol range, w, h, maxHp, drops, turnOnBackHit) or is
  // transient: `events` is cleared by Level.restore so a rewind never replays
  // a sound.
  snapshotCombat() {
    return {
      vy: this.vy, facing: this.facing, grounded: this.grounded,
      mode: this.mode, modeT: this.modeT,
      rushDist: this.rushDist, rushCd: this.rushCd,
      turnT: this.turnT, turnDir: this.turnDir,
      deathT: this.deathT, bashT: this.bashT, blockFxT: this.blockFxT,
    };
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
});

export function enforcerFramePath(anim, i) {
  return `assets/sprites/enforcer/${anim}/frame_${String(i).padStart(3, '0')}.png`;
}

// Frames per animation, built on first use (from draw), never at import time,
// so Node suites can import this module without an Image stub.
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
  if (e.mode === 'patrol' && e._moved) return { anim: 'walk', frame: loopFrame('walk', e._t), alpha: 1 };
  return { anim: 'idle', frame: loopFrame('idle', e._t), alpha: 1 };
}
