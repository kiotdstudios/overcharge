// MIOR villain exploration sheet #03: a quick blade fighter, deliberately
// distinct from the shielded Enforcer (#12). No authored level is changed here.
import { TILE, GRAVITY, STUN_DURATION, STUN_COOLDOWN } from './constants.js';
import { ray, blocked, hitPlayer } from './drone-weapons.js';
import { obstacleAhead, normaliseFacing } from './enforcer.js';
import { ChargePickup } from './electricity.js';
import { applyHitPose, drawReactSprite, drawHitBurst } from './enemy-hit-fx.js';

export const ELITE = Object.freeze({
  W: 24, H: 36, HP: 3, DROPS: 2,
  WALK: 68, DASH: 245, DASH_MAX: 192,
  SIGHT: 208, FEET_TOLERANCE: 18,
  TELEGRAPH: 0.48, SLASH: 0.32, RECOVER: 0.68,
  EVADE: 0.28, COOLDOWN: 1.2, HIT_FLASH: 0.25,
  DRAW_SIZE: 84, FEET_ANCHOR: 120 / 128,
  // Bolt hurtbox = drawn body: idle art rows 10-120 x cols 39-89 at 84/128
  // -> ~72 x 33 px over the 24 x 36 physics box (see hurtBox()).
  HURT_W: 30, HURT_H: 70,
  KNOCKBACK: 310, DEATH_HOLD: 0.35,
});

const CLIPS = Object.freeze({
  idle: [4, 6], walk: [6, 10], dash: [4, 13],
  attack: [6, 15], hit: [5, 14], death: [6, 10],
});
const cache = new Map();
export function eliteFramePath(clip, frame) {
  return `assets/sprites/elite-operative/${clip}/frame_${String(frame).padStart(3, '0')}.png`;
}
function frames(clip) {
  if (!cache.has(clip)) {
    const list = Array.from({ length: CLIPS[clip][0] }, (_, i) => {
      if (typeof Image === 'undefined') return null;
      const image = new Image(); image.src = eliteFramePath(clip, i); return image;
    });
    cache.set(clip, list);
  }
  return cache.get(clip);
}

export function eliteSeesPlayer(e, player, level) {
  if (!player || player.dead) return false;
  const ahead = (player.cx - e.cx) * e.facing;
  if (ahead < 0 || ahead > ELITE.SIGHT) return false;
  if (Math.abs(player.y + player.h - e.y - e.h) > ELITE.FEET_TOLERANCE) return false;
  const from = { x: e.cx, y: e.y + 16 };
  const dx = player.cx - from.x, dy = player.cy - from.y;
  const length = Math.hypot(dx, dy);
  return length === 0 ? !blocked(level, from.x, from.y)
    : ray(level, from, Math.atan2(dy, dx), length) >= length;
}

export class EliteOperative {
  constructor({ x, y, patrolLeft, patrolRight, speed = ELITE.WALK, facing = 1 }) {
    this.type = 'elite-operative';
    this.x = x; this.y = y; this.w = ELITE.W; this.h = ELITE.H;
    this.patrolLeft = patrolLeft ?? x - 64;
    this.patrolRight = patrolRight ?? x + ELITE.W + 64;
    this.speed = speed;
    this.facing = normaliseFacing(facing);
    this.vx = this.vy = 0;
    this.grounded = false;
    this.hp = this.maxHp = ELITE.HP;
    this.alive = true;
    this._t = this._cooldown = this._hitFlash = 0;
    this.mode = 'patrol';
    this.modeT = this.dashDist = this.attackCooldown = 0;
    this.deathT = -1;
    this.events = [];
    this.drops = [{ type: 'charge', value: ELITE.DROPS }];
    this._moved = false;
  }
  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  // What the hero's bolt tests against (the physics box is knee-to-shoulder of the art).
  hurtBox() {
    const w = Math.max(this.w, ELITE.HURT_W), h = Math.max(this.h, ELITE.HURT_H);
    return { x: this.cx - w / 2, y: this.y + this.h - h, w, h };
  }
  overlaps(x, y, w, h) {
    return this.x < x + w && this.x + this.w > x && this.y < y + h && this.y + this.h > y;
  }
  _mode(mode) { this.mode = mode; this.modeT = 0; }
  _emit(name, extra = {}) {
    this.events.push({ name, x: this.cx, y: this.cy, dir: this.facing, ...extra });
    if (this.events.length > 8) this.events.shift();
  }
  _floorStep(h, level) {
    const solid = (x, y) => level.solidAt(Math.floor(x / TILE), Math.floor(y / TILE));
    const before = this.y + this.h;
    this.vy += GRAVITY * h;
    const after = before + this.vy * h;
    for (let row = Math.floor(before / TILE); row <= Math.floor(after / TILE); row++) {
      if (row * TILE >= before - 0.01 &&
          (solid(this.x + 3, row * TILE) || solid(this.x + this.w - 3, row * TILE))) {
        this.y = row * TILE - this.h; this.vy = 0; return true;
      }
    }
    this.y += this.vy * h;
    return false;
  }
  _canMove(level, dir, distance) {
    const next = this.x + dir * distance;
    if (next < this.patrolLeft || next + this.w > this.patrolRight) return false;
    return obstacleAhead(level, this, dir, distance) === null;
  }
  update(dt, level, player) {
    if (!this.alive) { if (this.deathT >= 0) this.deathT += dt; return; }
    this._t += dt;
    this._cooldown = Math.max(0, this._cooldown - dt);
    this._hitFlash = Math.max(0, this._hitFlash - dt);
    const startX = this.x;
    let left = Math.min(dt, 0.25);
    while (left > 1e-9) {
      const h = Math.min(left, 1 / 120); left -= h;
      this.grounded = this._floorStep(h, level);
      this.modeT += h;
      this.attackCooldown = Math.max(0, this.attackCooldown - h);
      if (this.mode === 'patrol') {
        if (this.attackCooldown === 0 && eliteSeesPlayer(this, player, level)) {
          this._mode('telegraph'); this._emit('elite-telegraph');
        } else {
          const step = this.speed * h;
          if (this._canMove(level, this.facing, step)) this.x += this.facing * step;
          else if (this._canMove(level, -this.facing, step)) this.facing *= -1;
        }
      } else if (this.mode === 'telegraph' && this.modeT >= ELITE.TELEGRAPH) {
        this.dashDist = 0; this._mode('dash'); this._emit('elite-dash');
      } else if (this.mode === 'dash') {
        const step = Math.min(ELITE.DASH * h, ELITE.DASH_MAX - this.dashDist);
        if (step > 0 && this._canMove(level, this.facing, step)) {
          this.x += this.facing * step; this.dashDist += step;
        } else this.dashDist = ELITE.DASH_MAX;
        if (this.dashDist >= ELITE.DASH_MAX - 1e-9 ||
            (player && Math.abs(player.cx - this.cx) < 38 &&
             Math.abs(player.y + player.h - this.y - this.h) < ELITE.FEET_TOLERANCE)) {
          this._mode('slash'); this._emit('elite-slash');
        }
      } else if (this.mode === 'slash' && this.modeT >= ELITE.SLASH) this._mode('recover');
      else if (this.mode === 'recover' && this.modeT >= ELITE.RECOVER) {
        this.attackCooldown = ELITE.COOLDOWN; this._mode('patrol');
      } else if (this.mode === 'evade') {
        const step = 130 * h;
        if (this._canMove(level, -this.facing, step)) this.x -= this.facing * step;
        if (this.modeT >= ELITE.EVADE) { this.attackCooldown = ELITE.COOLDOWN; this._mode('patrol'); }
      }
    }
    this.vx = dt > 0 ? (this.x - startX) / dt : 0;
    this._moved = this.x !== startX;
  }
  hit(level) {
    if (!this.alive) return 'ignored';
    this.hp = Math.max(0, this.hp - 1);
    this._hitFlash = ELITE.HIT_FLASH;
    if (this.hp === 0) {
      this.alive = false; this.deathT = 0; this.vx = 0;
      this._emit('elite-defeat');
      if (level?.pickups) for (let i = 0; i < ELITE.DROPS; i++)
        level.pickups.push(new ChargePickup(this.cx + (i ? 8 : -8), this.cy, 1));
      return 'killed';
    }
    this._mode('evade'); this._emit('elite-hit');
    return 'hit';
  }
  tryContact(player, level) {
    if (!this.alive || this._cooldown > 0 || !player ||
        !this.overlaps(player.x, player.y, player.w, player.h)) return;
    const dir = player.cx <= this.cx ? -1 : 1;
    // Through hitPlayer so the hero's block and dash apply (combat-movement-v2).
    const r = hitPlayer(player, level, { x: this.cx, knockback: dir * ELITE.KNOCKBACK, kind: 'contact', attacker: this });
    if (r === 'dodged') return;
    this._cooldown = STUN_COOLDOWN;
    this._emit('elite-contact', { dir });
    if (this.mode === 'dash') this._mode('slash');
  }
  draw(ctx) {
    if (!this.alive && this.deathT > CLIPS.death[0] / CLIPS.death[1] + ELITE.DEATH_HOLD) return;
    const clip = !this.alive ? 'death'
      : this.mode === 'dash' ? 'dash'
      : this.mode === 'slash' ? 'attack'
      : this.mode === 'evade' ? (this.modeT < CLIPS.hit[0] / CLIPS.hit[1] ? 'hit' : 'dash')
      : this._moved ? 'walk' : 'idle';
    const [count, fps] = CLIPS[clip];
    const elapsed = clip === 'death' ? this.deathT : this.mode === 'patrol' ? this._t : this.modeT;
    const frame = clip === 'death' || clip === 'attack' || clip === 'hit'
      ? Math.min(count - 1, Math.floor(Math.max(0, elapsed) * fps))
      : Math.floor(Math.max(0, elapsed) * fps) % count;
    const image = frames(clip)[frame];
    const S = ELITE.DRAW_SIZE;
    ctx.save(); ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(this.cx), Math.round(this.y + this.h));
    applyHitPose(ctx, this);
    if (this.facing < 0) ctx.scale(-1, 1);
    if (!this.alive && this.deathT > count / fps)
      ctx.globalAlpha = Math.max(0, 1 - (this.deathT - count / fps) / ELITE.DEATH_HOLD);
    if (image?.complete && image.naturalWidth) {
      drawReactSprite(ctx, image, -S / 2, -S * ELITE.FEET_ANCHOR, S, S, this);
    } else {
      ctx.fillStyle = '#333540'; ctx.fillRect(-this.w / 2, -this.h, this.w, this.h);
      ctx.fillStyle = '#ff3349'; ctx.fillRect(2, -this.h + 8, 9, 2);
    }
    ctx.restore();
    drawHitBurst(ctx, this);
    if (this.alive && this.hp < this.maxHp) {
      ctx.fillStyle = '#24162f'; ctx.fillRect(this.x, this.y - 10, this.w, 3);
      ctx.fillStyle = '#e05d93'; ctx.fillRect(this.x, this.y - 10, this.w * this.hp / this.maxHp, 3);
    }
  }
  snapshotCombat() {
    return { vy: this.vy, facing: this.facing, grounded: this.grounded,
      mode: this.mode, modeT: this.modeT, dashDist: this.dashDist,
      attackCooldown: this.attackCooldown, deathT: this.deathT };
  }
}
