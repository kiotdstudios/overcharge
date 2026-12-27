// MIOR enemy roster (order 2026-12-26, FSHQ self-DM). Thirteen enemy types built from the MIOR
// enemy sheet: every one has idle / move / attack / hit / death art and its own fight. One
// data-driven class; each type picks a "brain" (its fight) and a spec (its numbers).
// Colours stay red / orange / amber / cyan. No pink or magenta anywhere.
import { TILE, GRAVITY, STUN_DURATION, STUN_COOLDOWN } from './constants.js';
import { ray, blocked, beamHits, damage, drawPlasma, hitPlayer } from './drone-weapons.js';
import { obstacleAhead, normaliseFacing, isFrontHit } from './enforcer.js';
import { ChargePickup } from './electricity.js';
import { applyHitPose, drawReactSprite, drawHitBurst } from './enemy-hit-fx.js';
import { tintSilhouette } from './hit-fx.js';
import { HOSTILE_PALETTES, impact, fizzle, muzzleFlash, trackTrail, trailOf, drawTrail, pixGlow,
  jagged, hash01, nextShotSeed } from './projectile-fx.js';

// Measured from the generated art: canvas size, anchor (ax, ay), opaque box, muzzle pixel and
// clips { name: [frames, fps, loop, activeFrame, artOffsetX?] }. Ground units stand on ay, air units are
// centred on (ax, ay), static units sit on the bottom of their box.
export const MIOR_SPRITES = Object.freeze({
  "assault-drone": {"kind": "air", "canvas": 128, "ax": 62.5, "ay": 64.0, "bb": [36, 32, 89, 97], "muzzle": [70, 82], "clips": {"idle": [8, 5, true, null], "move": [8, 8, true, null], "attack": [8, 12, false, 3], "hit": [6, 14, false, null], "death": [7, 10, false, null]}},
  "boss": {"kind": "ground", "canvas": 192, "ax": 84.5, "ay": 189.0, "bb": [26, 59, 164, 188], "muzzle": [164, 92], "clips": {"idle": [8, 6, true, null], "move": [8, 8, true, null], "windup": [8, 10, false, null], "attack": [9, 12, false, 1], "phase2": [8, 8, true, null], "hit": [6, 16, false, null], "death": [10, 8, false, null]}},
  "combat-drone": {"kind": "air", "canvas": 128, "ax": 65.0, "ay": 66.0, "bb": [27, 30, 103, 103], "muzzle": [101, 62], "clips": {"idle": [8, 6, true, null], "move": [8, 10, true, null], "aim": [8, 10, false, null], "attack": [8, 14, false, 4], "hit": [6, 14, false, null], "death": [7, 10, false, null]}},
  "laser-turret": {"kind": "static", "canvas": 128, "ax": 63.0, "ay": 73.0, "bb": [3, 23, 123, 124], "muzzle": [123, 45], "clips": {"idle": [6, 6, true, null], "move": [8, 10, true, null], "charge": [8, 10, false, null], "attack": [6, 12, false, 1], "cool": [6, 8, false, null], "hit": [6, 16, false, null], "death": [10, 10, false, null]}},
  "power-suit": {"kind": "ground", "canvas": 128, "ax": 53.0, "ay": 126.0, "bb": [33, 14, 96, 125], "muzzle": null, "clips": {"idle": [4, 6, true, null], "move": [8, 8, true, null], "windup": [6, 8, false, null], "attack": [8, 12, false, 4], "hit": [6, 12, false, null], "death": [8, 8, false, null]}},
  "pulse-unit": {"kind": "air", "canvas": 128, "ax": 66.0, "ay": 62.0, "bb": [42, 27, 90, 98], "muzzle": [63, 67], "clips": {"idle": [8, 8, true, null], "move": [8, 10, true, null], "charge": [8, 10, false, null], "attack": [8, 12, false, 3], "hit": [6, 14, false, null], "death": [8, 10, false, null]}},
  "riot-guard": {"kind": "ground", "canvas": 128, "ax": 72.5, "ay": 125.0, "bb": [44, 34, 92, 124], "muzzle": null, "clips": {"idle": [4, 6, true, null], "move": [6, 8, true, null], "attack": [8, 12, false, 3], "block": [6, 8, false, null], "hit": [6, 14, false, null], "death": [8, 10, false, null]}},
  "scout-drone": {"kind": "air", "canvas": 128, "ax": 63.5, "ay": 63.0, "bb": [26, 24, 101, 103], "muzzle": [102, 62], "clips": {"idle": [8, 6, true, null], "move": [8, 10, true, null], "spot": [8, 10, false, null], "attack": [8, 14, false, 4], "hit": [6, 14, false, null], "death": [7, 10, false, null]}},
  "security-grunt": {"kind": "ground", "canvas": 128, "ax": 44.0, "ay": 125.0, "bb": [25, 22, 82, 125], "muzzle": [100, 49], "clips": {"idle": [4, 6, true, null], "move": [6, 10, true, null], "attack": [8, 12, false, 4], "hit": [6, 14, false, null], "death": [8, 9, false, null]}},
  "shock-unit": {"kind": "ground", "canvas": 128, "ax": 62.0, "ay": 124.0, "bb": [32, 31, 99, 123], "muzzle": null, "clips": {"idle": [4, 6, true, null], "move": [8, 10, true, null], "attack": [8, 12, false, 3], "hit": [6, 14, false, null], "death": [8, 10, false, null]}},
  "sniper": {"kind": "ground", "canvas": 128, "ax": 39.5, "ay": 125.0, "bb": [3, 7, 105, 125], "muzzle": [110, 38], "clips": {"reload": [8, 12, true, null, -12], "idle": [5, 6, true, null], "move": [8, 8, true, null], "attack": [9, 12, false, 2], "aim": [7, 8, false, null], "hit": [7, 14, false, null], "death": [8, 9, false, null]}},
  "tech-specialist": {"kind": "ground", "canvas": 128, "ax": 52.5, "ay": 125.0, "bb": [26, 15, 92, 125], "muzzle": [97, 55], "clips": {"idle": [5, 6, true, null], "move": [8, 10, true, null], "attack": [9, 12, false, 7], "deploy": [9, 10, false, 4], "hit": [6, 14, false, null], "death": [9, 9, false, null]}},
  "turret": {"kind": "static", "canvas": 128, "ax": 62.5, "ay": 74.0, "bb": [8, 24, 117, 124], "muzzle": [118, 46], "clips": {"idle": [6, 6, true, null], "move": [8, 10, true, null], "attack": [8, 14, false, 3], "hit": [6, 16, false, null], "death": [10, 10, false, null]}}
});

const P = HOSTILE_PALETTES;
// w/h = hitbox, height = drawn height of the opaque art, hp, drops (charge), speed, sight (px).
export const MIOR_SPECS = Object.freeze({
  'security-grunt':  { brain: 'gunner',  w: 22, h: 40, height: 64,  hp: 2,  drops: 1, speed: 52,  sight: 300, pal: 'blast',  burst: 3, gap: 0.09, shot: 430, aim: 0.42, cool: 1.1 },
  'riot-guard':      { brain: 'guard',   w: 26, h: 40, height: 64,  hp: 3,  drops: 2, speed: 46,  sight: 260, pal: 'blast' },
  'sniper':          { brain: 'sniper',  w: 22, h: 42, height: 68,  hp: 2,  drops: 2, speed: 34,  sight: 520, pal: 'laser',  track: 1.35, lock: 0.38, shot: 980, cool: 1.5, cloak: true, reload: 1.6, run: 2.4 },
  'tech-specialist': { brain: 'tech',    w: 22, h: 40, height: 64,  hp: 2,  drops: 2, speed: 48,  sight: 320, pal: 'blast',  cool: 1.6 },
  'scout-drone':     { brain: 'scout',   w: 26, h: 20, height: 34,  hp: 1,  drops: 1, speed: 70,  sight: 340, pal: 'blast',  fly: true, shot: 300, cool: 1.7 },
  'combat-drone':    { brain: 'gunship', w: 30, h: 24, height: 42,  hp: 2,  drops: 1, speed: 110, sight: 360, pal: 'plasma', fly: true, burst: 4, gap: 0.12, shot: 330, aim: 0.4, cool: 1.4 },
  'assault-drone':   { brain: 'missile', w: 36, h: 30, height: 54,  hp: 3,  drops: 2, speed: 60,  sight: 420, pal: 'blast',  fly: true, cool: 2.6 },
  'turret':          { brain: 'turret',  w: 36, h: 36, height: 56,  hp: 3,  drops: 1, speed: 0,   sight: 380, pal: 'blast',  burst: 5, gap: 0.08, shot: 460, aim: 0.6, cool: 1.2, static: true, arc: 1.2 },
  'laser-turret':    { brain: 'laser',   w: 36, h: 36, height: 56,  hp: 3,  drops: 2, speed: 0,   sight: 440, pal: 'laser',  charge: 1.0, beam: 0.7, cool: 1.3, static: true, arc: 1.1 },
  'power-suit':      { brain: 'brute',   w: 40, h: 56, height: 88,  hp: 6,  drops: 3, speed: 54,  sight: 320, pal: 'blast',  armor: true },
  'shock-unit':      { brain: 'shock',   w: 26, h: 42, height: 66,  hp: 3,  drops: 2, speed: 62,  sight: 280, pal: 'high' },
  'pulse-unit':      { brain: 'pulse',   w: 26, h: 24, height: 40,  hp: 2,  drops: 1, speed: 64,  sight: 230, pal: 'high',   fly: true, cool: 2.2 },
  'boss':            { brain: 'boss',    w: 72, h: 104, height: 152, hp: 24, drops: 5, speed: 40, sight: 560, pal: 'plasma', armor: true },
});
export const MIOR_TYPES = Object.freeze(Object.keys(MIOR_SPECS));
export function isMiorType(type) { return Object.prototype.hasOwnProperty.call(MIOR_SPECS, type); }

const CYAN = { core: '#ffffff', hot: '#b8f7ff', mid: '#44ddff', deep: '#1f6fd6' };
function palOf(name) { return name === 'high' ? CYAN : (P[name] || P.blast); }
export const MIOR_TUNE = Object.freeze({ HIT_FLASH: 0.22, DEATH_HOLD: 0.45, KNOCKBACK: 280, BACK_SIGHT: 0.35,
  ALERT: 3.5, ALERT_RADIUS: 380, MAX_SHOTS: 24,
  // Sniper cloak: seconds to fade out (vanish) and in (reveal), the body alpha left when fully
  // cloaked, and how long the vanish/reveal VFX plays.
  CLOAK_IN: 0.45, CLOAK_OUT: 0.1, CLOAK_FLOOR: 0.05, CLOAK_FX: 0.4 });
// Boss move set. Rockets leave the raised cannon (attack frames 3-4), climb, hang while their
// ground reticles light up, then dive on the locked spot and burst (BLAST_R area). The charge
// revs (REV), dashes (DASH px/s, up to DASH_MAX s) and ends in a stomp that throws shockwaves.
export const MIOR_BOSS = Object.freeze({
  ROCKET_FROM: [122, 38], CLIMB: 0.42, HANG: 0.26, DIVE: 560, DIVE_ACCEL: 1500, BLAST_R: 46,
  ROCKETS: 3, ROCKETS_2: 5, RAIN: 6, RAIN_SPREAD: 210, GAP: 56,
  REV: 0.6, REV_2: 0.42, DASH: 430, DASH_MAX: 0.85, STOMP: 0.45,
  BAND_NEAR: 140, BAND_FAR: 270 });
const FX_MAX = 420;
// Rocket and smoke colours: gunmetal body, KIOTD orange band, the blast palette for flame.
const ROCKET = { body: '#2a2e3f', lit: '#8a93b0', fin: '#151824', nose: '#c9cfe0', band: '#ff6b00' };
const SMOKE = ['#6b7088', '#4a4f66', '#33374a'];
const STONE = ['#24263a', '#3d4160', '#6e7496', '#a9aec8'];
function pixDisc(ctx, x, y, r) {
  r = Math.max(1, Math.round(r)); const cx = Math.round(x), cy = Math.round(y);
  for (let dy = -r; dy <= r; dy++) { const w = Math.round(Math.sqrt(r * r - dy * dy)); ctx.fillRect(cx - w, cy + dy, w * 2 + 1, 1); }
}

// Round additive glow (pixGlow is square, which reads as a box at large radii). sq flattens it.
function discGlow(ctx, x, y, r, color, alpha, sq = 1) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = color;
  ctx.translate(Math.round(x), Math.round(y)); if (sq !== 1) ctx.scale(1, sq);
  for (let i = 0; i < 3; i++) { ctx.globalAlpha = alpha * (0.45 + i * 0.3); pixDisc(ctx, 0, 0, r * (1 - i * 0.3)); }
  ctx.restore();
}
// ---- frames -------------------------------------------------------------------------------
const cache = new Map();
export function miorFramePath(type, clip, frame) {
  return `assets/sprites/mior/${type}/${clip}/frame_${String(frame).padStart(3, '0')}.png`;
}
function frames(type, clip) {
  const key = type + '/' + clip;
  if (!cache.has(key)) {
    const n = MIOR_SPRITES[type].clips[clip]?.[0] || 0;
    cache.set(key, Array.from({ length: n }, (_, i) => {
      if (typeof Image === 'undefined') return null;
      const img = new Image(); img.src = miorFramePath(type, clip, i); return img;
    }));
  }
  return cache.get(key);
}
// The hit flash is drawReactSprite (enemy-hit-fx.js): white pop, cyan tint, chroma split, glitch bands.

// ---- sensing ------------------------------------------------------------------------------
function clearLine(level, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  return len === 0 ? !blocked(level, a.x, a.y) : ray(level, a, Math.atan2(dy, dx), len) >= len;
}
// Range check (shorter behind a facing unit unless alerted), then a clear line eye-to-chest.
export function miorSees(e, p, level, range = e.spec.sight) {
  if (!p || p.dead) return false;
  const dx = p.cx - e.cx, dy = p.cy - e.cy;
  const behind = !e.spec.fly && !e.spec.static && Math.sign(dx) === -e.facing && dx !== 0;
  const reach = behind && e._alertT <= 0 ? range * MIOR_TUNE.BACK_SIGHT : range;
  if (Math.abs(dx) > reach || Math.abs(dy) > (e.spec.fly ? 260 : 170)) return false;
  return clearLine(level, e.eye(), { x: p.cx, y: p.cy });
}

export class MiorEnemy {
  constructor(d) {
    if (!isMiorType(d.type)) throw new Error('unknown MIOR enemy type ' + d.type);
    this.type = d.type;
    this.spec = MIOR_SPECS[d.type];
    this.art = MIOR_SPRITES[d.type];
    this.brain = this.spec.brain;
    this.x = d.x; this.y = d.y; this.w = this.spec.w; this.h = this.spec.h;
    this.patrolLeft = d.patrolLeft ?? d.x - (this.spec.static ? 0 : 96);
    this.patrolRight = d.patrolRight ?? d.x + this.w + (this.spec.static ? 0 : 96);
    this.speed = d.speed ?? this.spec.speed;
    this.facing = normaliseFacing(d.facing ?? 1);
    this.vx = this.vy = 0; this.grounded = false;
    this.hp = this.maxHp = d.hp ?? this.spec.hp;
    this.alive = true;
    this._t = hash01(Math.round(d.x), Math.round(d.y)) * 4;
    this._cooldown = this._hitFlash = this._hitT = this._alertT = 0;
    this.mode = 'patrol'; this.modeT = 0; this.attackCooldown = 0.6; this.deathT = -1;
    this._shots = 0; this._aimA = this.facing > 0 ? 0 : Math.PI; this._lockA = null;
    this._baseY = d.y; this._hoverX = null; this._hoverY = null; this._phase = 1; this._struck = false;
    this._blasts = []; this._laser = null; this._moved = false; this._shadowY = null;
    this._cloak = this.spec.cloak ? 1 : 0; this._cloakFx = null;
    this._fx = []; this._atk = null; this._next = null; this._seq = 0; this._fxT = 0;
    this.events = [];
    this.drops = [{ type: 'charge', value: d.drops ?? this.spec.drops }];
  }
  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  get scale() { const b = this.art.bb; return this.spec.height / (b[3] - b[1] + 1); }
  overlaps(x, y, w, h) { return this.x < x + w && this.x + this.w > x && this.y < y + h && this.y + this.h > y; }
  // What the hero's bolt tests against: the drawn body, not the short physics
  // box. The art stands 64-152 px over a 40-104 px box, so a chest-height bolt
  // used to fly through the torso above this.y without calling hit(). Full
  // art height, 70% of the art's width (trims gun barrels and empty canvas).
  hurtBox() {
    const b = this.art.bb, p = this._artToWorld(b[0], b[1]), q = this._artToWorld(b[2] + 1, b[3] + 1);
    const x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), half = (x1 - x0) * 0.35, mid = (x0 + x1) / 2;
    const left = Math.min(this.x, mid - half), right = Math.max(this.x + this.w, mid + half);
    const top = Math.min(this.y, p.y, q.y), bottom = Math.max(this.y + this.h, p.y, q.y);
    return { x: left, y: top, w: right - left, h: bottom - top };
  }
  // World point the art's anchor pixel is drawn at, and the art's anchor pixel itself.
  _anchor() {
    if (this.art.kind === 'air') return { wx: this.cx, wy: this.cy, ax: this.art.ax, ay: this.art.ay };
    if (this.art.kind === 'static') return { wx: this.cx, wy: this.y + this.h, ax: this.art.ax, ay: this.art.bb[3] + 1 };
    return { wx: this.cx, wy: this.y + this.h, ax: this.art.ax, ay: this.art.ay };
  }
  _artToWorld(px, py) {
    const a = this._anchor(), s = this.scale;
    return { x: a.wx + (px - a.ax) * s * this.facing, y: a.wy + (py - a.ay) * s };
  }
  muzzle() {
    const m = this.art.muzzle;
    if (!m) { const b = this.art.bb; return this._artToWorld(b[2] - 4, (b[1] + b[3]) / 2); }
    return this._artToWorld(m[0], m[1]);
  }
  eye() { return this.spec.fly || this.spec.static ? { x: this.cx, y: this.cy } : { x: this.cx, y: this.y + 10 }; }
  _mode(m) { this.mode = m; this.modeT = 0; this._shots = 0; this._struck = false; }
  _emit(name, extra = {}) {
    this.events.push({ name, x: this.cx, y: this.cy, dir: this.facing, enemy: this.type, ...extra });
    if (this.events.length > 10) this.events.shift();
  }
  _face(p) { if (p && !this.spec.static) { const d = Math.sign(p.cx - this.cx); if (d) this.facing = d; } }
  _floorStep(h, level) {
    const solid = (x, y) => level.solidAt(Math.floor(x / TILE), Math.floor(y / TILE));
    const before = this.y + this.h;
    this.vy += GRAVITY * h;
    const after = before + this.vy * h;
    for (let row = Math.floor(before / TILE); row <= Math.floor(after / TILE); row++) {
      if (row * TILE >= before - 0.01 && (solid(this.x + 3, row * TILE) || solid(this.x + this.w - 3, row * TILE))) {
        this.y = row * TILE - this.h; this.vy = 0; return true;
      }
    }
    this.y += this.vy * h;
    return false;
  }
  _canMove(level, dir, dist) {
    // Engaged units may chase a little past their patrol (a leash); ledges and walls still stop them.
    const next = this.x + dir * dist, leash = this.mode === 'patrol' ? 0 : 96;
    if (next < this.patrolLeft - leash || next + this.w > this.patrolRight + leash) return false;
    if (this.spec.fly) return !blocked(level, dir > 0 ? next + this.w : next, this.cy);
    return obstacleAhead(level, this, dir, dist) === null;
  }
  _walk(level, dir, speed, h) {
    const step = speed * h;
    if (this._canMove(level, dir, step)) { this.x += dir * step; return true; }
    return false;
  }
  _patrol(level, h) {
    if (this.spec.static) return;
    if (!this._walk(level, this.facing, this.speed * 0.8, h)) {
      if (this._canMove(level, -this.facing, this.speed * h)) this.facing *= -1;
    }
  }
  // Air units glide toward a point (hover bob added on top) without entering solid tiles.
  _glide(level, tx, ty, speed, h) {
    const dx = tx - this.cx, dy = ty - this.cy, d = Math.hypot(dx, dy);
    if (d < 1) return;
    const k = Math.min(1, speed * h / d), nx = this.x + dx * k, ny = this.y + dy * k;
    const L = this.patrolLeft - 160, R = this.patrolRight + 160;
    if (nx >= L && nx + this.w <= R && !blocked(level, nx + this.w / 2, ny + this.h / 2) &&
        !blocked(level, nx, ny) && !blocked(level, nx + this.w, ny + this.h)) { this.x = nx; this.y = ny; }
  }
  _alertNearby(level) {
    for (const o of level?.enemies || []) {
      if (o === this || !o.alive) continue;
      if (Math.hypot(o.cx - this.cx, o.cy - this.cy) <= MIOR_TUNE.ALERT_RADIUS) {
        if ('_alertT' in o) o._alertT = MIOR_TUNE.ALERT;
        if (o.attackCooldown > 0.3) o.attackCooldown = 0.3;
      }
    }
  }

  // ---- frame clock ----------------------------------------------------------------------
  _clipT(clip) { const c = this.art.clips[clip]; return c ? c[0] / c[1] : 0.4; }
  _activeT(clip) { const c = this.art.clips[clip]; return c ? (c[3] ?? Math.floor(c[0] / 2)) / c[1] : 0.2; }
  _has(clip) { return !!this.art.clips[clip]; }
  _clipFor() {
    if (!this.alive) return 'death';
    const m = this.mode, has = c => this._has(c) ? c : null;
    if (this._hitT > 0 && (!this.spec.armor || m === 'patrol' || m === 'recover')) return 'hit';
    switch (m) {
      case 'aim': return this.brain === 'turret' ? 'move' : has('aim') || 'idle';
      case 'track': case 'lock': return has('aim') || 'idle';
      case 'attack': case 'bash': case 'strike': case 'slam': return 'attack';
      case 'windup': return has('windup') || 'attack';
      case 'press': return has('block') || 'move';
      case 'spot': return has('spot') || 'idle';
      case 'deploy': return has('deploy') || 'attack';
      case 'charge': return has('charge') || 'idle';
      case 'cool': return has('cool') || 'idle';
      case 'reload': return this._moved ? has('reload') || 'move' : 'idle';
      case 'dash': return 'move';
      case 'rev': case 'stomp': return 'idle';
      case 'phase': return has('phase2') || 'hit';
      case 'reposition': case 'rush': case 'approach': return this._moved ? 'move' : 'idle';
      default: return this._moved || this.spec.fly ? (this.spec.fly && !this._moved ? 'idle' : 'move') : 'idle';
    }
  }

  update(dt, level, player) {
    if (!this.alive) {
      if (this.deathT >= 0) this.deathT += dt;
      this._updateBlasts(dt, level, player);
      return;
    }
    this._t += dt;
    this._cooldown = Math.max(0, this._cooldown - dt);
    this._hitFlash = Math.max(0, this._hitFlash - dt);
    this._alertT = Math.max(0, this._alertT - dt);
    const sx = this.x, sy = this.y;
    let left = Math.min(dt, 0.25);
    while (left > 1e-9) {
      const h = Math.min(left, 1 / 120); left -= h;
      if (!this.spec.fly && !this.spec.static) this.grounded = this._floorStep(h, level);
      this.modeT += h;
      this.attackCooldown = Math.max(0, this.attackCooldown - h);
      if (this._hitT > 0) { this._hitT = Math.max(0, this._hitT - h); if (!this.spec.armor && this.mode !== 'phase') continue; }
      this['brain_' + this.brain](h, level, player);
    }
    this._updateBlasts(dt, level, player);
    if (this.spec.cloak) this._cloakStep(dt);
    if (this.spec.fly) this._shadowY = this.y + this.h + ray(level, { x: this.cx, y: this.y + this.h }, Math.PI / 2, 420);
    if (this.mode === 'track' || this.mode === 'lock') this._sightLen = ray(level, this.muzzle(), this._lockA ?? this._aimA, 640);
    this.vx = dt > 0 ? (this.x - sx) / dt : 0;
    this._moved = Math.abs(this.x - sx) + Math.abs(this.y - sy) > 0.02;
    const clip = this._clipFor();
    if (clip !== this._animClip) { this._animClip = clip; this._animT = 0; } else this._animT += dt;
    const g0 = this._gaitT ?? this._t;
    this._gaitT = g0 + dt * (this.mode === 'dash' ? 2.6 : 1);
    if (this.brain === 'boss') this._bossAmbient(dt, g0);
  }
  _engaged(level, p) { return miorSees(this, p, level) || (this._alertT > 0 && p && !p.dead &&
    Math.abs(p.cx - this.cx) < this.spec.sight && Math.abs(p.cy - this.cy) < 200); }
  _aimAt(p, from = this.muzzle()) { return Math.atan2(p.cy - from.y, p.cx - from.x); }
  // Static guns sweep only inside their arc around the way they face.
  _clampArc(a) {
    const base = this.facing > 0 ? 0 : Math.PI, arc = this.spec.arc ?? Math.PI;
    let d = Math.atan2(Math.sin(a - base), Math.cos(a - base));
    d = Math.max(-arc, Math.min(arc, d)); return base + d;
  }
  _turn(target, rate, h) {
    const d = Math.atan2(Math.sin(target - this._aimA), Math.cos(target - this._aimA));
    this._aimA += Math.max(-rate * h, Math.min(rate * h, d));
  }
  _fire(kind, angle, speed, extra = {}) {
    if (this._blasts.length >= MIOR_TUNE.MAX_SHOTS) this._blasts.shift();
    const o = extra.from || this.muzzle();
    this._blasts.push({ kind, x: o.x, y: o.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      life: extra.life ?? 1.6, seed: nextShotSeed(), pal: extra.pal || this.spec.pal, ...extra, from: undefined });
    if (kind !== 'mine' && kind !== 'wave' && kind !== 'ring')
      muzzleFlash(o.x, o.y, angle, palOf(extra.pal || this.spec.pal), { power: kind === 'slug' ? 1.2 : 0.7, sound: null });
    this._emit('mior-fire', { kind, x: o.x, y: o.y });
  }
  _waves(level, speed = 250, life = 0.9) {
    const y = this.y + this.h;
    for (const dir of [-1, 1]) this._fire('wave', dir > 0 ? 0 : Math.PI, speed,
      { from: { x: this.cx + dir * this.w / 2, y }, life, ground: y });
  }
  _strikeBox(p, reach, feet = 30) {
    return p && !p.dead && Math.abs(p.cx - this.cx) <= reach && Math.abs(p.y + p.h - this.y - this.h) <= feet;
  }
  _airPatrol(level, h) {
    const tx = this.facing > 0 ? this.patrolRight - this.w / 2 : this.patrolLeft + this.w / 2;
    const bx = this.x, by = this.y;
    this._glide(level, tx, this._baseY + this.h / 2, this.speed * 0.6, h);
    if (Math.abs(this.cx - tx) < 3 || (bx === this.x && by === this.y)) this.facing *= -1;
  }

  // ---- brains ---------------------------------------------------------------------------
  // Security grunt: spots you, a short aim tell, then a three-round burst.
  brain_gunner(h, level, p) {
    const s = this.spec;
    if (this.mode === 'patrol') {
      if (this.attackCooldown === 0 && this._engaged(level, p)) { this._face(p); this._mode('aim'); this._emit('mior-telegraph', { kind: 'gun' }); }
      else this._patrol(level, h);
    } else if (this.mode === 'aim') { this._face(p); if (this.modeT >= s.aim) this._mode('attack'); }
    else if (this.mode === 'attack') {
      const t0 = this._activeT('attack');
      while (this._shots < s.burst && this.modeT >= t0 + this._shots * s.gap) {
        this._fire('bullet', this._aimAt(p) + (hash01(this._t * 100 | 0, this._shots) - 0.5) * 0.1, s.shot); this._shots++;
      }
      if (this._shots >= s.burst && this.modeT >= Math.max(this._clipT('attack'), t0 + s.burst * s.gap)) { this.attackCooldown = s.cool; this._mode('patrol'); }
    }
  }
  // Wall turret: yaws onto you inside its arc, glows, then a five-round burst.
  brain_turret(h, level, p) {
    const s = this.spec;
    if (this.mode === 'patrol') {
      if (this.attackCooldown === 0 && this._engaged(level, p)) { this._mode('aim'); this._emit('mior-telegraph', { kind: 'turret' }); }
    } else if (this.mode === 'aim') {
      if (p) this._turn(this._clampArc(this._aimAt(p)), 3.2, h);
      if (this.modeT >= s.aim) this._mode('attack');
    } else if (this.mode === 'attack') {
      if (p) this._turn(this._clampArc(this._aimAt(p)), 1.6, h);
      const t0 = this._activeT('attack');
      while (this._shots < s.burst && this.modeT >= t0 + this._shots * s.gap) { this._fire('bullet', this._aimA, s.shot); this._shots++; }
      if (this._shots >= s.burst && this.modeT >= Math.max(this._clipT('attack'), t0 + s.burst * s.gap)) { this.attackCooldown = s.cool; this._mode('patrol'); }
    }
  }
  // Sniper: cloaked (a faint shimmer) while it patrols, tracks and locks; only the red sight-line
  // gives it away. The slug decloaks it, then it sprints off reloading mid-stride, visible and
  // open, before vanishing again to line up the next shot. A hit also tears the cloak off.
  brain_sniper(h, level, p) {
    const s = this.spec;
    if (this.mode === 'patrol') {
      if (this.attackCooldown === 0 && this._engaged(level, p)) {
        this._face(p); this._aimA = this._aimAt(p); this._mode('track'); this._emit('mior-telegraph', { kind: 'sight' });
      } else this._patrol(level, h * 0.6);
    } else if (this.mode === 'track') {
      if (p && !p.dead) { this._face(p); this._turn(this._aimAt(p), 2.6, h); }
      if (!miorSees(this, p, level)) { this._lost = (this._lost || 0) + h; if (this._lost > 0.6) { this._lost = 0; this.attackCooldown = 0.5; this._mode('patrol'); } }
      else this._lost = 0;
      if (this.modeT >= s.track) { this._lockA = this._aimA; this._mode('lock'); this._emit('mior-telegraph', { kind: 'lock' }); }
    } else if (this.mode === 'lock') {
      if (this.modeT >= s.lock) this._mode('attack');
    } else if (this.mode === 'attack') {
      if (!this._shots && this.modeT >= this._activeT('attack')) {
        this._fire('slug', this._lockA ?? this._aimA, s.shot, { life: 0.9 }); this._shots = 1; this._decloak();
      }
      if (this.modeT >= this._clipT('attack')) { this._lockA = null; this._startReload(p); }
    } else if (this.mode === 'reload') {
      // Sprint away from the hero; turn back at a wall, ledge or the end of the leash.
      if (!this._walk(level, this.facing, this.speed * (s.run || 2.4), h)) this.facing *= -1;
      if (this.modeT >= (s.reload || 1.6)) { if (p && !p.dead) this._face(p); this.attackCooldown = 0.35; this._mode('patrol'); this._recloak(); }
    }
  }
  _startReload(p) {
    if (p && Number.isFinite(p.cx)) { const d = Math.sign(this.cx - p.cx); if (d) this.facing = d; }
    this._mode('reload');
  }
  // Cloak target: hidden in the sneaking modes and up to the shot; visible after it and while hurt.
  _cloaked() {
    if (!this.spec.cloak || !this.alive || this._hitT > 0) return false;
    const m = this.mode;
    return m === 'patrol' || m === 'track' || m === 'lock' || (m === 'attack' && !this._shots);
  }
  _cloakStep(dt) {
    const want = this._cloaked() ? 1 : 0;
    if (want && this._cloak < 1) this._cloak = Math.min(1, this._cloak + dt / MIOR_TUNE.CLOAK_IN);
    else if (!want && this._cloak > 0) this._cloak = Math.max(0, this._cloak - dt / MIOR_TUNE.CLOAK_OUT);
    if (this._cloakFx && this._t - this._cloakFx.t > MIOR_TUNE.CLOAK_FX) this._cloakFx = null;
  }
  _decloak() {
    if (!this.spec.cloak || this._cloak <= 0.02) return;
    this._cloakFx = { t: this._t, kind: 'reveal' }; this._emit('mior-decloak');
  }
  _recloak() {
    if (!this.spec.cloak) return;
    this._cloakFx = { t: this._t, kind: 'vanish' }; this._emit('mior-cloak');
  }
  // Tech specialist: lays proximity mines when you are close, lobs homing orbs when you are not.
  brain_tech(h, level, p) {
    const s = this.spec;
    if (this.mode === 'patrol') {
      if (this.attackCooldown === 0 && this._engaged(level, p)) {
        this._face(p);
        const mines = this._blasts.filter(b => b.kind === 'mine').length;
        this._mode(mines < 2 && Math.abs(p.cx - this.cx) < 190 ? 'deploy' : 'attack');
        this._emit('mior-telegraph', { kind: this.mode === 'deploy' ? 'mine' : 'orb' });
      } else this._patrol(level, h);
    } else if (this.mode === 'deploy') {
      if (!this._shots && this.modeT >= this._activeT('deploy')) {
        this._fire('mine', 0, 0, { from: { x: this.cx + this.facing * 16, y: this.y + this.h - 4 }, life: 16, arm: 0.6 }); this._shots = 1;
      }
      if (this.modeT >= this._clipT('deploy')) { this.attackCooldown = s.cool * 0.6; this._mode('patrol'); }
    } else if (this.mode === 'attack') {
      if (!this._shots && this.modeT >= this._activeT('attack')) { this._fire('orb', this._aimAt(p) - 0.5 * Math.sign(Math.cos(this._aimAt(p))), 170, { life: 3.4, turn: 2.3 }); this._shots = 1; }
      if (this.modeT >= this._clipT('attack')) { this.attackCooldown = s.cool; this._mode('patrol'); }
    }
  }
  // Scout drone: on sight it flashes, calls every enemy nearby onto you, then pecks with single shots.
  brain_scout(h, level, p) {
    const s = this.spec;
    if (this.mode === 'patrol') {
      if (this._engaged(level, p)) {
        this._face(p);
        if (this._alertT <= 0) { this._mode('spot'); this._emit('mior-telegraph', { kind: 'spot' }); }
        else if (this.attackCooldown === 0) this._mode('attack');
        else this._glide(level, p.cx - this.facing * 150, p.cy - 80, this.speed * 0.5, h);
      } else this._airPatrol(level, h);
    } else if (this.mode === 'spot') {
      if (this.modeT >= this._clipT('spot')) { this._alertT = MIOR_TUNE.ALERT; this._alertNearby(level); this._emit('mior-alert'); this.attackCooldown = 0.4; this._mode('patrol'); }
    } else if (this.mode === 'attack') {
      if (!this._shots && this.modeT >= this._activeT('attack')) { this._fire('bullet', this._aimAt(p), s.shot); this._shots = 1; }
      if (this.modeT >= this._clipT('attack')) { this.attackCooldown = s.cool; this._mode('patrol'); }
    }
  }
  // Combat drone: flies to a firing spot above and to the side of you, aims, plasma burst.
  brain_gunship(h, level, p) {
    const s = this.spec;
    if (this.mode === 'patrol') {
      if (this._engaged(level, p)) {
        this._face(p);
        if (this.attackCooldown === 0) { this._side = Math.sign(this.cx - p.cx) || 1; this._mode('reposition'); }
        else this._glide(level, p.cx + (this._side || 1) * 170, p.cy - 90, this.speed * 0.3, h);
      } else this._airPatrol(level, h);
    } else if (this.mode === 'reposition') {
      if (p) { this._face(p); this._glide(level, p.cx + this._side * 170, p.cy - 90, this.speed, h); }
      const there = p && Math.hypot(this.cx - (p.cx + this._side * 170), this.cy - (p.cy - 90)) < 12;
      if (there || this.modeT > 1.6) { this._mode('aim'); this._emit('mior-telegraph', { kind: 'plasma' }); }
    } else if (this.mode === 'aim') { this._face(p); if (this.modeT >= s.aim) this._mode('attack'); }
    else if (this.mode === 'attack') {
      const t0 = this._activeT('attack');
      while (this._shots < s.burst && this.modeT >= t0 + this._shots * s.gap) { this._fire('plasma', this._aimAt(p) + (this._shots - 1.5) * 0.06, s.shot); this._shots++; }
      if (this._shots >= s.burst && this.modeT >= Math.max(this._clipT('attack'), t0 + s.burst * s.gap)) { this.attackCooldown = s.cool; this._mode('patrol'); }
    }
  }
  // Assault drone: holds high and far, launches a homing missile pair.
  brain_missile(h, level, p) {
    const s = this.spec;
    if (this.mode === 'patrol') {
      if (this._engaged(level, p)) {
        this._face(p);
        this._glide(level, p.cx - this.facing * 220, p.cy - 130, this.speed, h);
        if (this.attackCooldown === 0) { this._mode('attack'); this._emit('mior-telegraph', { kind: 'missile' }); }
      } else this._airPatrol(level, h);
    } else if (this.mode === 'attack') {
      if (!this._shots && this.modeT >= this._activeT('attack')) {
        const base = this.facing > 0 ? 0 : Math.PI;
        for (const k of [-1, 1]) this._fire('missile', base - this.facing * 0.2 + k * 0.55, 120, { life: 3.6, turn: 2.6, accel: 220, max: 280 });
        this._shots = 1;
      }
      if (this.modeT >= this._clipT('attack')) { this.attackCooldown = s.cool; this._mode('patrol'); }
    }
  }
  // Laser turret: charges with a flickering sight-line that follows you, then locks into a beam.
  brain_laser(h, level, p) {
    const s = this.spec, o = this.muzzle();
    if (this.mode === 'patrol') {
      this._laser = null;
      if (this.attackCooldown === 0 && this._engaged(level, p)) { this._aimA = this._clampArc(this._aimAt(p, o)); this._mode('charge'); this._emit('mior-telegraph', { kind: 'laser' }); }
    } else if (this.mode === 'charge') {
      if (p) this._turn(this._clampArc(this._aimAt(p, o)), 1.8, h);
      this._laser = { angle: this._aimA, length: ray(level, o, this._aimA, 640), time: this.modeT, active: false };
      if (this.modeT >= s.charge) { this._mode('attack'); this._emit('mior-beam'); }
    } else if (this.mode === 'attack') {
      const len = ray(level, o, this._aimA, 640);
      this._laser = { angle: this._aimA, length: len, time: this.modeT, active: true };
      if (beamHits(o, this._aimA, len, p)) damage(this, p, level, Math.sign(Math.cos(this._aimA)) || 1);
      if (this.modeT >= s.beam) { this._laser = null; this._mode('cool'); }
    } else if (this.mode === 'cool') { if (this.modeT >= s.cool) { this.attackCooldown = 0.3; this._mode('patrol'); } }
  }
  // Riot guard: shield up and pressing forward (front shots are blocked), then a shield-bash lunge.
  // After the bash the shield is down for a beat; that is the opening.
  brain_guard(h, level, p) {
    if (this.mode === 'patrol') {
      if (this._engaged(level, p)) { this._face(p); this._mode('press'); this._emit('mior-telegraph', { kind: 'shield' }); }
      else this._patrol(level, h);
    } else if (this.mode === 'press') {
      this._face(p);
      if (!this._engaged(level, p)) { this._lost = (this._lost || 0) + h; if (this._lost > 1.5) { this._lost = 0; this._mode('patrol'); } return; }
      this._lost = 0;
      if (this.attackCooldown === 0 && this._strikeBox(p, 58, 26)) { this._mode('windup'); this._emit('mior-telegraph', { kind: 'bash' }); }
      else if (Math.abs(p.cx - this.cx) > 34) this._walk(level, this.facing, this.speed * 0.9, h);
    } else if (this.mode === 'windup') { if (this.modeT >= 0.3) { this._mode('bash'); this._emit('mior-bash'); } }
    else if (this.mode === 'bash') {
      this._walk(level, this.facing, 260, h);
      if (!this._struck && this._strikeBox(p, this.w / 2 + p.w / 2 + 12, 26)) { damage(this, p, level, this.facing); this._struck = true; this._emit('mior-impact'); }
      if (this.modeT >= 0.24) this._mode('recover');
    } else if (this.mode === 'recover') { if (this.modeT >= 0.75) { this.attackCooldown = 0.9; this._mode('press'); } }
  }
  // Power suit: lumbers in, a long wind-up, then a ground slam that throws shockwaves both ways.
  brain_brute(h, level, p) {
    if (this.mode === 'patrol') {
      if (this._engaged(level, p)) { this._face(p); this._mode('approach'); }
      else this._patrol(level, h);
    } else if (this.mode === 'approach') {
      this._face(p);
      if (!p || p.dead || !this._engaged(level, p)) { this._mode('patrol'); return; }
      if (this.attackCooldown === 0 && Math.abs(p.cx - this.cx) < 92) { this._mode('windup'); this._emit('mior-telegraph', { kind: 'slam' }); }
      else if (Math.abs(p.cx - this.cx) > 40) this._walk(level, this.facing, this.speed, h);
    } else if (this.mode === 'windup') { if (this.modeT >= 0.75) this._mode('slam'); }
    else if (this.mode === 'slam') {
      if (!this._struck && this.modeT >= this._activeT('attack')) {
        const fist = this._artToWorld(100, 124);
        this._struck = true; this._emit('mior-slam', { x: fist.x, y: this.y + this.h, heavy: true });
        this._slamFx(fist.x, this.y + this.h, 1);
        if (this._strikeBox(p, 72, 34)) damage(this, p, level, Math.sign(p.cx - this.cx) || this.facing);
        this._waves(level);
      }
      if (this.modeT >= this._clipT('attack')) this._mode('recover');
    } else if (this.mode === 'recover') { if (this.modeT >= 0.9) { this.attackCooldown = 1.2; this._mode('approach'); } }
  }
  // Shock unit: sprints at you crackling, then a close electric strike.
  brain_shock(h, level, p) {
    if (this.mode === 'patrol') {
      if (this.attackCooldown === 0 && this._engaged(level, p)) { this._face(p); this._mode('rush'); this._emit('mior-telegraph', { kind: 'rush' }); }
      else this._patrol(level, h);
    } else if (this.mode === 'rush') {
      this._face(p);
      const moved = this._walk(level, this.facing, this.speed * 3, h);
      if (this._strikeBox(p, 46, 26)) this._mode('strike');
      else if (!moved || this.modeT > 1.8) this._mode('recover');
    } else if (this.mode === 'strike') {
      if (!this._struck && this.modeT >= this._activeT('attack')) {
        this._struck = true;
        const hit = this._strikeBox(p, 60, 32);
        this._zap = { tx: p ? p.cx : this.cx + this.facing * 50, ty: p ? p.cy : this.cy, t: this._t };
        this._emit('mior-zap', { tx: p ? p.cx : this.cx + this.facing * 50, ty: p ? p.cy : this.cy, hit });
        if (hit) damage(this, p, level, this.facing);
      }
      if (this.modeT >= this._clipT('attack')) this._mode('recover');
    } else if (this.mode === 'recover') { if (this.modeT >= 0.8) { this.attackCooldown = 0.7; this._mode('patrol'); } }
  }
  // Pulse unit: hovers in, charges, releases an expanding ring you have to jump through or outrun.
  brain_pulse(h, level, p) {
    const s = this.spec;
    if (this.mode === 'patrol') {
      if (this._engaged(level, p)) {
        this._face(p);
        this._glide(level, p.cx - this.facing * 110, p.cy - 60, this.speed, h);
        if (this.attackCooldown === 0 && Math.hypot(p.cx - this.cx, p.cy - this.cy) < 200) { this._mode('charge'); this._emit('mior-telegraph', { kind: 'pulse' }); }
      } else this._airPatrol(level, h);
    } else if (this.mode === 'charge') { if (this.modeT >= 0.8) this._mode('attack'); }
    else if (this.mode === 'attack') {
      if (!this._shots && this.modeT >= this._activeT('attack')) {
        this._fire('ring', 0, 0, { from: { x: this.cx, y: this.cy }, life: 0.8, r: 10, vr: 230 }); this._emit('mior-pulse'); this._shots = 1;
      }
      if (this.modeT >= this._clipT('attack')) { this.attackCooldown = s.cool; this._mode('patrol'); }
    }
  }
  // Boss: a mech that rotates three attacks and never repeats one if it can help it.
  //   volley  - cannon wind-up, then a plasma spread (5-way + floor shockwaves in phase 2).
  //   rockets - the cannon swings up and launches a barrage; each rocket climbs, hangs while its
  //             ground reticle lights up around you, then dives on that spot and bursts.
  //   charge  - engine rev (body shakes, chevrons, dust), a dash with afterimages, then a stomp
  //             that sends shockwaves both ways.
  // Phase 2 (below half health): faster everything, rocket rain over the whole arena, heat vents.
  // Between attacks it strafes to hold a mid-range band instead of plodding straight at you.
  brain_boss(h, level, p) {
    const two = this._phase === 2, sp = this.speed * (two ? 1.45 : 1), B = MIOR_BOSS;
    if (this.mode === 'phase') { if (this.modeT >= this._clipT('phase2') + 0.2) { this.attackCooldown = 0.4; this._next = 'volley'; this._mode('approach'); } return; }
    if (this.mode === 'patrol') {
      if (this._engaged(level, p)) { this._face(p); this._mode('approach'); this._emit('mior-boss-wake'); }
    } else if (this.mode === 'approach') {
      this._face(p);
      if (!p || p.dead) return;
      const dx = Math.abs(p.cx - this.cx);
      if (this.attackCooldown === 0 && miorSees(this, p, level)) {
        this._atk = this._pickBossAttack(dx);
        if (this._atk === 'charge') { this._mode('rev'); this._emit('mior-boss-rev'); }
        else { this._mode('windup'); this._emit('mior-telegraph', { kind: this._atk === 'volley' ? 'boss' : 'rockets' }); }
      } else if (dx > B.BAND_FAR) this._walk(level, this.facing, sp, h);
      else if (dx < B.BAND_NEAR) this._walk(level, -this.facing, sp * 0.8, h);
      else { const sway = Math.sin(this._t * 1.6 + this._seq); if (Math.abs(sway) > 0.35) this._walk(level, this.facing * Math.sign(sway), sp * 0.45, h); }
    } else if (this.mode === 'windup') {
      if (this.modeT >= (this._atk === 'volley' ? (two ? 0.5 : 0.75) : (two ? 0.35 : 0.5))) this._mode('attack');
    } else if (this.mode === 'attack') {
      if (this._atk === 'volley') {
        if (!this._shots && this.modeT >= this._activeT('attack')) {
          const a = this._aimAt(p), n = two ? 5 : 3, step = two ? 0.15 : 0.17;
          for (let i = 0; i < n; i++) this._fire('plasma', a + (i - (n - 1) / 2) * step, two ? 300 : 260, { life: 2.2, big: true });
          if (two) { this._waves(level, 280, 1.0); this._emit('mior-slam', { y: this.y + this.h }); }
          this._emit('mior-boss-recoil'); this._shots = 1;
        }
      } else {
        const rain = this._atk === 'rain', n = rain ? B.RAIN : two ? B.ROCKETS_2 : B.ROCKETS, t0 = 3 / 12, gap = rain ? 0.07 : 0.085;
        while (this._shots < n && this.modeT >= t0 + this._shots * gap) { this._fireRocket(this._shots, n, rain); this._shots++; }
      }
      if (this.modeT >= this._clipT('attack')) this._mode('recover');
    } else if (this.mode === 'rev') {
      this._fxT += h;
      if (this._fxT > 0.14) { this._fxT = 0; this._emit('mior-boss-rev-dust', { y: this.y + this.h }); }
      if (this.modeT >= (two ? B.REV_2 : B.REV)) { this._face(p); this._mode('dash'); this._emit('mior-boss-charge', { dir: this.facing, y: this.y + this.h }); }
    } else if (this.mode === 'dash') {
      const moved = this._walk(level, this.facing, B.DASH * (two ? 1.15 : 1), h);
      this._fxT += h;
      if (this._fxT > 0.045) { this._fxT = 0; this._ghost(); }
      if (p && !p.dead && this.overlaps(p.x - 4, p.y, p.w + 8, p.h)) damage(this, p, level, this.facing);
      const past = !p || p.dead || (p.cx - this.cx) * this.facing < -90;
      if (!moved || past || this.modeT >= B.DASH_MAX) {
        this._mode('stomp'); this._waves(level, two ? 320 : 260, 1.0); this._slamFx(this.cx, this.y + this.h, 1.35);
        this._emit('mior-slam', { y: this.y + this.h }); this._emit('mior-boss-stomp', { y: this.y + this.h });
      }
    } else if (this.mode === 'stomp') { if (this.modeT >= B.STOMP) this._mode('recover'); }
    else if (this.mode === 'recover') { if (this.modeT >= (two ? 0.5 : 0.8)) { this.attackCooldown = two ? 0.7 : 1.1; this._mode('approach'); } }
  }
  // Weighted by range, the last attack heavily discounted so the fight keeps changing shape.
  _pickBossAttack(dx) {
    if (this._next) { const a = this._next; this._next = null; return a; }
    const two = this._phase === 2;
    const w = { volley: dx < 320 ? 1.1 : 0.5, rockets: dx > 190 ? 1.5 : 0.9, charge: dx < 360 ? (two ? 1.3 : 1) : 0.25 };
    if (two) w.rain = 1.2;
    if (this._atk && w[this._atk]) w[this._atk] *= 0.15;
    const keys = Object.keys(w), sum = keys.reduce((q, k) => q + w[k], 0);
    let r = hash01(Math.floor(this.x), this._seq++ + Math.floor(this._t * 7)) * sum;
    for (const k of keys) { r -= w[k]; if (r <= 0) return k; }
    return keys[keys.length - 1];
  }
  _fireRocket(i, n, rain) {
    const B = MIOR_BOSS, o = this._artToWorld(B.ROCKET_FROM[0], B.ROCKET_FROM[1]);
    const u = n > 1 ? i / (n - 1) - 0.5 : 0;
    const ang = rain ? -Math.PI / 2 + u * 0.5 : -Math.PI / 2 + this.facing * (0.42 + u * 0.8);
    const off = rain ? u * 2 * B.RAIN_SPREAD : (i - (n - 1) / 2) * B.GAP;
    this._fire('rocket', ang, rain ? 430 : 290, { from: o, life: 6, stage: 'climb', off, big: true, pal: 'blast',
      hang: (rain ? 0.62 : B.CLIMB) + i * (rain ? 0.13 : 0.06), puffT: 0 });
  }
  _ghost() {
    const img = this._frame(); if (!img) return;
    const a = this._anchor();
    this._pushFx({ kind: 'ghost', img, wx: a.wx, wy: a.wy, ax: a.ax, ay: a.ay, s: this.scale, facing: this.facing, size: this.art.canvas, t: 0, life: 0.24 });
  }
  _pushFx(f) { if (this._fx.length >= FX_MAX) this._fx.shift(); this._fx.push(f); }
  // Ground slam: a flash and flattened shock ring, a glowing crater with cracks, thrown rock
  // chunks that bounce, low dust rolling out both ways and a few sparks.
  _slamFx(x, gy, pw = 1) {
    const seed = nextShotSeed(), j = i => hash01(seed, i);
    this._pushFx({ kind: 'slamflash', x, y: gy, t: 0, life: 0.45, p: pw, seed });
    this._pushFx({ kind: 'crater', x, y: gy, t: 0, life: 2.6, p: pw, seed });
    const nd = Math.round(20 * pw);
    for (let i = 0; i < nd; i++) {
      const side = i % 2 ? 1 : -1, hot = j(i + 40) < 0.3;
      this._pushFx({ kind: 'debris', x: x + side * j(i + 10) * 10, y: gy - 2, gy, vx: side * (40 + j(i) * 150) * pw, vy: -(130 + j(i + 20) * 190) * pw,
        sz: 2 + Math.floor(j(i + 30) * 4), c: hot ? 'hot' : STONE[1 + Math.floor(j(i + 50) * 3)], t: 0, life: 0.9 + j(i + 60) * 0.5 });
    }
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1, q = j(i + 70);
      this._pushFx({ kind: 'puff', x: x + side * (6 + q * 16), y: gy - 4 - q * 4, vx: side * (70 + q * 110) * pw, vy: -(6 + j(i + 80) * 22),
        r0: 4, r1: (12 + q * 10) * pw, t: 0, life: 0.7 + j(i + 90) * 0.45, hot: 0, dust: true });
    }
    for (let i = 0; i < 6; i++) this._pushFx({ kind: 'ember', x: x + (j(i + 100) - 0.5) * 24, y: gy - 3, vx: (j(i + 110) - 0.5) * 120, vy: -(80 + j(i + 120) * 120), t: 0, life: 0.6 + j(i + 130) * 0.4 });
  }
  // Footstep thuds, and in phase 2 heat vents and embers off the back.
  _bossAmbient(dt, g0) {
    if (!this.alive) return;
    if (this._animClip === 'move') {
      const c = this.art.clips.move, f0 = Math.floor(g0 * c[1]) % c[0], f1 = Math.floor(this._gaitT * c[1]) % c[0];
      if (f0 !== f1 && (f1 === 2 || f1 === 6)) this._emit('mior-boss-step', { y: this.y + this.h, x: this.cx + this.facing * (f1 === 2 ? 14 : -14) });
    }
    if (this._phase === 2) {
      this._ventT = (this._ventT || 0) + dt;
      if (this._ventT > 0.09) {
        this._ventT = 0;
        const v = this._artToWorld(52 + hash01(this._seq, Math.floor(this._t * 40)) * 20, 64);
        this._pushFx({ kind: 'puff', x: v.x, y: v.y, vx: -this.facing * 14, vy: -38, r0: 2, r1: 7, t: 0, life: 0.7, hot: 0.12 });
        if (hash01(Math.floor(this._t * 30), 3) > 0.45)
          this._pushFx({ kind: 'ember', x: this.cx + (hash01(Math.floor(this._t * 50), 7) - 0.5) * this.w, y: this.y + this.h * 0.4, vx: (hash01(Math.floor(this._t * 50), 9) - 0.5) * 30, vy: -60, t: 0, life: 0.8 });
      }
    }
  }

  // ---- projectiles ----------------------------------------------------------------------
  _updateBlasts(dt, level, p) {
    this._stepFx(dt);
    for (const b of this._blasts) {
      b.life -= dt; b.age = (b.age || 0) + dt;
      if (b.kind === 'rocket') { this._stepRocket(b, dt, level, p); continue; }
      const pal = palOf(b.pal), hurt = dir => { damage(this, p, level, dir); impact(b.x, b.y, { nx: -dir, ny: 0, pal, surface: 'player', sound: null }); b.life = 0; b._hit = true; };
      if (b.kind === 'mine') {
        if (b.age < b.arm) continue;
        if (p && !p.dead && Math.abs(p.cx - b.x) < 30 && Math.abs(p.y + p.h - b.y) < 26) { b.kind = 'boom'; b.life = 0.3; b.age = 0; this._emit('mior-explode', { x: b.x, y: b.y });
          if (Math.hypot(p.cx - b.x, p.cy - b.y) < 46) damage(this, p, level, Math.sign(p.cx - b.x) || 1); }
        continue;
      }
      if (b.kind === 'boom') continue;
      if (b.kind === 'ring') {
        b.r += b.vr * dt;
        if (!b._hit && p && !p.dead) { const d = Math.hypot(p.cx - b.x, p.cy - b.y); if (Math.abs(d - b.r) < 14) { damage(this, p, level, Math.sign(p.cx - b.x) || 1); b._hit = true; } }
        continue;
      }
      if (b.kind === 'wave') {
        b.x += b.vx * dt;
        if (b.scarX === undefined) { b.scarX = b.x; b.scarN = 0; }
        while (Math.abs(b.x - b.scarX) >= 6) {
          b.scarX += Math.sign(b.vx) * 6; b.scarN++;
          this._pushFx({ kind: 'scar', x: b.scarX, y: b.ground, t: 0, life: 0.55, seed: b.seed + b.scarN });
          if (b.scarN % 3 === 0) {
            const q = hash01(b.seed, b.scarN), d = Math.sign(b.vx);
            this._pushFx({ kind: 'puff', x: b.scarX - d * 6, y: b.ground - 5, vx: -d * 20 + (q - 0.5) * 20, vy: -12 - q * 14, r0: 2, r1: 6 + q * 4, t: 0, life: 0.45 + q * 0.3, hot: 0 });
            this._pushFx({ kind: 'debris', x: b.scarX, y: b.ground - 6, gy: b.ground, vx: d * (20 + q * 60), vy: -(90 + q * 110), sz: 2, c: q < 0.4 ? 'hot' : STONE[2], t: 0, life: 0.6 });
          }
        }
        if (blocked(level, b.x, b.ground - 8) || !blocked(level, b.x, b.ground + 4)) { b.life = 0; continue; }
        if (!b._hit && p && !p.dead && Math.abs(p.cx - b.x) < 14 && p.y + p.h > b.ground - 22) { damage(this, p, level, Math.sign(b.vx) || 1); b._hit = true; }
        continue;
      }
      if ((b.kind === 'orb' || b.kind === 'missile') && p && !p.dead) {
        const want = Math.atan2(p.cy - b.y, p.cx - b.x), cur = Math.atan2(b.vy, b.vx);
        const d = Math.atan2(Math.sin(want - cur), Math.cos(want - cur)), turn = Math.max(-b.turn * dt, Math.min(b.turn * dt, d));
        let sp = Math.hypot(b.vx, b.vy); if (b.accel) sp = Math.min(b.max, sp + b.accel * dt);
        b.vx = Math.cos(cur + turn) * sp; b.vy = Math.sin(cur + turn) * sp;
      }
      const dist = Math.hypot(b.vx, b.vy) * dt, steps = Math.max(1, Math.ceil(dist / 3)), l = Math.hypot(b.vx, b.vy) || 1;
      for (let i = 0; i < steps && b.life > 0; i++) {
        b.x += b.vx * dt / steps; b.y += b.vy * dt / steps;
        if (blocked(level, b.x, b.y)) {
          impact(b.x, b.y, { nx: -b.vx / l, ny: -b.vy / l, pal, power: b.kind === 'missile' || b.big ? 1.1 : 0.7, sound: 'blast-wall' });
          if (b.kind === 'missile') this._emit('mior-explode', { x: b.x, y: b.y });
          b.life = 0; b._hit = true; break;
        }
        const pad = b.big ? 7 : 4;
        if (p && !p.dead && b.x >= p.x - pad && b.x <= p.x + p.w + pad && b.y >= p.y - pad && b.y <= p.y + p.h + pad) { hurt(Math.sign(b.vx) || 1); break; }
      }
      if (b.life > 0) trackTrail(b, b.x, b.y, b.kind === 'slug' ? 10 : 7);
      else if (!b._hit) fizzle(b.x, b.y, pal, { sound: null });
    }
    this._blasts = this._blasts.filter(b => b.life > 0);
  }

  // Rocket flight: climb (slowing), hang and lock a ground spot near the hero, dive on it.
  _stepRocket(b, dt, level, p) {
    const B = MIOR_BOSS;
    if (b.stage === 'climb') {
      const k = Math.exp(-2.6 * dt); b.vx *= k; b.vy = b.vy * k + 30 * dt;
      if (b.age >= b.hang) {
        const px = p && !p.dead ? p.cx : b.x, py = p && !p.dead ? p.y : b.y;
        b.tx = Math.max(this.patrolLeft - 120, Math.min(this.patrolRight + 120, px + b.off));
        b.ty = py + ray(level, { x: b.tx, y: py }, Math.PI / 2, 480);
        b.stage = 'lock'; b.lockT = 0; this._emit('mior-rocket-lock', { x: b.tx, y: b.ty });
      }
    } else if (b.stage === 'lock') {
      b.lockT += dt;
      const want = Math.atan2(b.ty - b.y, b.tx - b.x), cur = Math.atan2(b.vy, b.vx), d = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
      const sp = Math.max(20, Math.hypot(b.vx, b.vy) * Math.exp(-4 * dt)), na = cur + Math.max(-9 * dt, Math.min(9 * dt, d));
      b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
      if (b.lockT >= B.HANG) b.stage = 'dive';
    } else {
      const want = Math.atan2(b.ty - b.y, b.tx - b.x), cur = Math.atan2(b.vy, b.vx), d = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
      const sp = Math.min(B.DIVE, Math.hypot(b.vx, b.vy) + B.DIVE_ACCEL * dt), na = cur + Math.max(-6 * dt, Math.min(6 * dt, d));
      b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
    }
    const dist = Math.hypot(b.vx, b.vy) * dt, steps = Math.max(1, Math.ceil(dist / 3));
    for (let i = 0; i < steps && b.life > 0; i++) {
      b.x += b.vx * dt / steps; b.y += b.vy * dt / steps;
      const onTarget = b.stage === 'dive' && Math.hypot(b.tx - b.x, b.ty - b.y) < 6;
      const onHero = p && !p.dead && b.x >= p.x - 4 && b.x <= p.x + p.w + 4 && b.y >= p.y - 4 && b.y <= p.y + p.h + 4;
      if (onTarget || onHero || blocked(level, b.x, b.y)) { this._burstRocket(b, level, p); break; }
    }
    if (b.life <= 0 && !b._hit) this._burstRocket(b, level, p);
    if (b.life > 0) {
      trackTrail(b, b.x, b.y, 8);
      b.puffT += dt;
      const every = b.stage === 'dive' ? 0.018 : 0.03;
      while (b.puffT > every) {
        b.puffT -= every;
        const a = Math.atan2(b.vy, b.vx), j = hash01(b.seed, Math.floor(b.age * 300));
        this._pushFx({ kind: 'puff', x: b.x - Math.cos(a) * 11 + (j - 0.5) * 3, y: b.y - Math.sin(a) * 11 + (j - 0.5) * 3,
          vx: -Math.cos(a) * 18 + (j - 0.5) * 16, vy: -Math.sin(a) * 18 - 10, r0: 1.5, r1: 5 + j * 4, t: 0, life: 0.5 + j * 0.35, hot: 0.09 });
      }
    }
  }
  _burstRocket(b, level, p) {
    b.life = 0; b._hit = true;
    const gy = b.y + ray(level, { x: b.x, y: b.y - 2 }, Math.PI / 2, 40);
    this._pushFx({ kind: 'boom', x: b.x, y: b.y, t: 0, life: 0.62, seed: b.seed });
    if (gy - b.y < 36) this._pushFx({ kind: 'scorch', x: b.x, y: gy, t: 0, life: 2.6, seed: b.seed });
    impact(b.x, b.y, { nx: 0, ny: -1, pal: P.blast, power: 1.4, sound: null });
    if (p && !p.dead) {
      const qx = Math.max(p.x, Math.min(p.x + p.w, b.x)), qy = Math.max(p.y, Math.min(p.y + p.h, b.y));
      if (Math.hypot(qx - b.x, qy - b.y) <= MIOR_BOSS.BLAST_R) damage(this, p, level, Math.sign(p.cx - b.x) || 1);
    }
    this._emit('mior-explode', { x: b.x, y: b.y, big: true });
  }
  _stepFx(dt) {
    if (!this._fx || !this._fx.length) return;
    for (const f of this._fx) {
      f.t += dt;
      if (f.kind === 'debris') {
        f.vy += 760 * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.y > f.gy - f.sz) { f.y = f.gy - f.sz; f.vy *= -0.32; f.vx *= 0.55; if (Math.abs(f.vy) < 30) f.vy = 0; }
        continue;
      }
      if (f.kind === 'puff' || f.kind === 'ember') { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= Math.exp(-2 * dt); f.vy = f.kind === 'ember' ? f.vy * Math.exp(-1.5 * dt) : f.vy * Math.exp(-1.2 * dt) - 6 * dt; }
    }
    this._fx = this._fx.filter(f => f.t < f.life);
  }

  // ---- damage ---------------------------------------------------------------------------
  hit(level, source) {
    if (!this.alive) return 'ignored';
    if (this.mode === 'phase') { this._emit('mior-block'); return 'blocked'; }
    if (this.brain === 'guard' && this.mode !== 'bash' && this.mode !== 'recover' && isFrontHit(this, source)) {
      this._emit('mior-block'); if (this.mode === 'patrol') this._mode('press');
      return 'blocked';
    }
    this.hp = Math.max(0, this.hp - 1);
    this._hitFlash = MIOR_TUNE.HIT_FLASH;
    this._alertT = MIOR_TUNE.ALERT;
    if (this.hp === 0) {
      this.alive = false; this.deathT = 0; this.vx = 0; this._laser = null;
      this._blasts = this._blasts.filter(b => b.kind !== 'mine');
      this._emit('mior-death', { big: this.brain === 'boss' || this.brain === 'brute' });
      const n = this.drops[0]?.value || 0;
      if (level?.pickups) for (let i = 0; i < n; i++) level.pickups.push(new ChargePickup(this.cx + (i - (n - 1) / 2) * 10, this.cy, 1));
      this.drops = [];
      return 'killed';
    }
    if (this.brain === 'boss' && this._phase === 1 && this.hp <= this.maxHp / 2) {
      this._phase = 2; this._mode('phase'); this._emit('mior-boss-phase'); return 'hit';
    }
    if (!this.spec.static && source && Number.isFinite(source.x) && this.mode === 'patrol') {
      const d = Math.sign(source.x - this.cx); if (d) this.facing = d;
    }
    this._hitT = this._clipT('hit');
    if (this.spec.cloak) {
      this._decloak(); this._laser = null; this._lockA = null;
      this._startReload(source && Number.isFinite(source.x) ? { cx: source.x } : null);
      this._emit('mior-hit'); return 'hit';
    }
    if (!this.spec.armor && this.mode !== 'patrol') { this._laser = null; this._lockA = null; this.attackCooldown = Math.max(this.attackCooldown, 0.5); this._mode('patrol'); }
    this._emit('mior-hit');
    return 'hit';
  }
  tryContact(player, level) {
    if (!this.alive || this._cooldown > 0 || !player || player.dead || !this.overlaps(player.x, player.y, player.w, player.h)) return;
    const dir = player.cx <= this.cx ? -1 : 1;
    // Through hitPlayer so the hero's block and dash apply (combat-movement-v2).
    const r = hitPlayer(player, level, { x: this.cx, knockback: dir * MIOR_TUNE.KNOCKBACK, kind: 'contact', attacker: this });
    if (r === 'dodged') return;
    this._cooldown = STUN_COOLDOWN;
    this._emit('mior-contact', { dir });
  }

  // ---- drawing --------------------------------------------------------------------------
  draw(ctx) {
    const t = this._t, pal = palOf(this.spec.pal);
    const deathLen = this._clipT('death');
    const gone = !this.alive && this.deathT > deathLen + MIOR_TUNE.DEATH_HOLD;
    this._drawFx(ctx, t, 'under');
    if (!gone) {
      this._drawShadow(ctx);
      this._drawTells(ctx, pal, t);
      this._drawBody(ctx, deathLen);
      this._drawRev(ctx, t);
      this._drawSlamTell(ctx, t);
      this._drawOverlay(ctx, pal, t);
      this._drawCloakFx(ctx, t);
      drawHitBurst(ctx, this);
      if (this.alive && this._cloak < 0.5 && (this.hp < this.maxHp || (this.brain === 'boss' && this.mode !== 'patrol'))) this._drawHp(ctx);
    }
    this._drawFx(ctx, t, 'over');
    this._drawBlasts(ctx, t);
  }
  _drawShadow(ctx) {
    const gy = this.spec.fly ? this._shadowY : this.y + this.h;
    if (gy == null || !Number.isFinite(gy)) return;
    const far = this.spec.fly ? Math.min(1, (gy - this.y - this.h) / 260) : 0;
    const w = Math.round(this.w * (this.brain === 'boss' ? 1.1 : 0.9) * (1 - far * 0.5));
    ctx.save(); ctx.globalAlpha = (0.34 - far * 0.2) * (this.alive ? 1 : Math.max(0, 1 - this.deathT)) * (1 - this._cloak);
    ctx.fillStyle = '#05060c';
    ctx.fillRect(Math.round(this.cx - w / 2), Math.round(gy - 2), w, 3);
    ctx.fillRect(Math.round(this.cx - w / 2 + 3), Math.round(gy - 3), Math.max(0, w - 6), 5);
    ctx.restore();
  }
  _frame() {
    const clip = this._animClip || 'idle', c = this.art.clips[clip] || this.art.clips.idle;
    const [n, fps, loop] = c;
    const el = clip === 'death' ? Math.max(0, this.deathT) : clip === 'move' ? (this._gaitT ?? this._t) : clip === 'idle' ? this._t : (this._animT || 0);
    const f = loop ? Math.floor(el * fps) % n : Math.min(n - 1, Math.floor(el * fps));
    return frames(this.type, this.art.clips[clip] ? clip : 'idle')[f];
  }
  _drawBody(ctx, deathLen) {
    const img = this._frame(), a = this._anchor(), s = this.scale, size = this.art.canvas * s;
    const bob = this.spec.fly && this.alive ? Math.round(Math.sin(this._t * 3.1 + this.x * 0.01) * 3) : 0;
    ctx.save(); ctx.imageSmoothingEnabled = false;
    const rev = this.mode === 'rev' && this.alive ? Math.round((hash01(Math.floor(this._t * 40), 1) - 0.5) * 3) : 0;
    const squash = this.mode === 'stomp' && this.alive ? Math.max(0, 1 - this.modeT / 0.2) : 0;
    ctx.translate(Math.round(a.wx) + rev, Math.round(a.wy + bob));
    if (squash) ctx.scale(1 + 0.06 * squash, 1 - 0.07 * squash);
    applyHitPose(ctx, this);
    if (this.facing < 0) ctx.scale(-1, 1);
    if (!this.alive && this.deathT > deathLen) ctx.globalAlpha = Math.max(0, 1 - (this.deathT - deathLen) / MIOR_TUNE.DEATH_HOLD);
    const clipOff = this.art.clips[this._animClip]?.[4] || 0;
    const ox = (clipOff - a.ax) * s, oy = -a.ay * s;
    if (img?.complete && img.naturalWidth) {
      if (this._cloak > 0) this._drawCloaked(ctx, img, ox, oy, size);
      else drawReactSprite(ctx, img, ox, oy, size, size, this);
    } else {
      const ty = this.art.kind === 'air' ? -this.h / 2 : -this.h;
      ctx.fillStyle = this._hitFlash > 0 ? '#ffffff' : '#262a3c'; ctx.fillRect(-this.w / 2, ty, this.w, this.h);
      ctx.fillStyle = '#ff4a2a'; ctx.fillRect(this.w / 2 - 8, ty + 8, 6, 2);
    }
    ctx.restore();
  }
  // Active camo, in the body's local space. k = cloak (0 visible .. 1 hidden). The real sprite
  // fades to CLOAK_FLOOR; over it a cyan silhouette is drawn in scanline strips that slide a
  // pixel or two off true (heat-shimmer refraction), and mid-fade the strips tear wider.
  _drawCloaked(ctx, img, ox, oy, size) {
    const k = this._cloak, t = this._t, a0 = ctx.globalAlpha;
    const body = 1 - k * (1 - MIOR_TUNE.CLOAK_FLOOR);
    ctx.globalAlpha = a0 * body;
    drawReactSprite(ctx, img, ox, oy, size, size, this);
    const sil = tintSilhouette(img, CYAN.hot), edge = tintSilhouette(img, CYAN.mid);
    if (!sil || !edge) { ctx.globalAlpha = a0; return; }
    const n = img.naturalWidth, strip = 3, sc = size / n, seed = Math.floor(t * 14);
    const tear = 4 * k * (1 - k);            // 0 at both ends, peaks mid-transition
    const shimmer = 0.055 + 0.035 * Math.sin(t * 9 + this.x * 0.05);
    for (let y = 0, i = 0; y < n; y += strip, i++) {
      const j = hash01(seed, i), wob = Math.sin(t * 7 + i * 0.9) * 1.2 + (j - 0.5) * 6 * tear;
      const on = (i + Math.floor(t * 20)) % 3 !== 0;
      // Refraction edge: cyan ghost one pixel behind the shimmer strip.
      ctx.globalAlpha = a0 * k * shimmer * 0.6;
      ctx.drawImage(edge, 0, y, n, strip, ox + wob - 1.5, oy + y * sc, size, strip * sc);
      if (!on) continue;
      ctx.globalAlpha = a0 * k * (shimmer + 0.6 * tear);
      ctx.drawImage(sil, 0, y, n, strip, ox + wob, oy + y * sc, size, strip * sc);
    }
    ctx.globalAlpha = a0;
  }
  // Reveal / vanish burst in world space: a bright scan bar sweeps the body (down to reveal, up
  // to vanish), glitch slivers fly off its sides and a soft cyan bloom pops.
  _drawCloakFx(ctx, t) {
    const fx = this._cloakFx;
    if (!fx || !this.alive) return;
    const u = Math.min(1, (t - fx.t) / MIOR_TUNE.CLOAK_FX), fade = 1 - u;
    const top = this.hurtBox(), x0 = top.x, w = top.w, y0 = top.y, hgt = top.h;
    const sweep = fx.kind === 'reveal' ? u : 1 - u, by = y0 + hgt * sweep;
    ctx.save();
    pixGlow(ctx, this.cx, this.cy, 18 + 22 * u, CYAN.mid, 0.2 * fade);
    ctx.globalAlpha = 0.9 * fade; ctx.fillStyle = CYAN.core;
    ctx.fillRect(Math.round(x0 - 4), Math.round(by), Math.round(w + 8), 2);
    ctx.fillStyle = CYAN.mid; ctx.fillRect(Math.round(x0 - 8), Math.round(by) + 2, Math.round(w + 16), 1);
    const seed = Math.floor(fx.t * 100);
    for (let i = 0; i < 9; i++) {
      const r = hash01(seed, i), side = i % 2 ? 1 : -1, ly = y0 + hash01(seed, i + 20) * hgt;
      const lx = this.cx + side * (w * 0.35 + r * 26 * u), len = 3 + Math.round(r * 9);
      ctx.globalAlpha = fade * (0.5 + 0.5 * r); ctx.fillStyle = i % 3 ? CYAN.hot : CYAN.deep;
      ctx.fillRect(Math.round(lx - (side < 0 ? len : 0)), Math.round(ly), len, 1);
    }
    ctx.restore();
  }
  // Cosmetic layer. 'under': scorch decals and dash afterimages; 'over': smoke, embers, blasts.
  _drawFx(ctx, t, layer) {
    if (!this._fx || !this._fx.length) return;
    ctx.save();
    for (const f of this._fx) {
      const k = f.t / f.life, fade = 1 - k;
      if (layer === 'under') {
        if (f.kind === 'scorch') {
          const w = 26, y = Math.round(f.y);
          ctx.globalAlpha = 0.55 * Math.min(1, fade * 2.5); ctx.fillStyle = '#07080d';
          ctx.fillRect(Math.round(f.x - w / 2), y - 1, w, 2); ctx.fillRect(Math.round(f.x - w / 2 + 5), y - 2, w - 10, 1);
          if (f.t < 1.4) for (let i = 0; i < 5; i++) {
            if (hash01(f.seed + i, Math.floor(t * 12)) < 0.35) continue;
            ctx.globalAlpha = (1 - f.t / 1.4) * 0.9; ctx.fillStyle = i % 2 ? '#ff7733' : '#ffc070';
            ctx.fillRect(Math.round(f.x - w / 2 + 2 + hash01(f.seed, i) * (w - 4)), y - 2, 1, 1);
          }
        } else if (f.kind === 'crater') {
          this._drawCrater(ctx, f, k, t);
        } else if (f.kind === 'scar') {
          const y = Math.round(f.y), x = Math.round(f.x);
          ctx.globalAlpha = fade; ctx.fillStyle = k < 0.3 ? '#ffc070' : '#ff7733'; ctx.fillRect(x - 3, y - 1, 6, 1);
          ctx.globalAlpha = 0.6 * fade; ctx.fillStyle = '#b8330e'; ctx.fillRect(x - 3 + Math.round(hash01(f.seed, 1) * 3), y - 2, 2, 1);
        } else if (f.kind === 'ghost') {
          const sil = tintSilhouette(f.img, ROCKET.band);
          if (!sil) continue;
          ctx.save(); ctx.imageSmoothingEnabled = false; ctx.translate(Math.round(f.wx), Math.round(f.wy));
          if (f.facing < 0) ctx.scale(-1, 1);
          ctx.globalAlpha = 0.32 * fade; ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(sil, -f.ax * f.s, -f.ay * f.s, f.size * f.s, f.size * f.s); ctx.restore();
        }
        continue;
      }
      if (f.kind === 'puff') {
        const r = f.r0 + (f.r1 - f.r0) * Math.sqrt(k);
        if (f.t < f.hot) { ctx.globalAlpha = 0.9; ctx.fillStyle = f.t < f.hot * 0.5 ? '#fff4d6' : '#ffc070'; pixDisc(ctx, f.x, f.y, r * 0.8); continue; }
        if (f.dust) { ctx.globalAlpha = 0.6 * fade; ctx.fillStyle = k < 0.35 ? '#9aa0bd' : k < 0.7 ? '#767c99' : SMOKE[1]; pixDisc(ctx, f.x, f.y, r); continue; }
        ctx.globalAlpha = 0.5 * fade; ctx.fillStyle = SMOKE[k < 0.3 ? 0 : k < 0.65 ? 1 : 2]; pixDisc(ctx, f.x, f.y, r);
      } else if (f.kind === 'ember') {
        ctx.globalAlpha = fade; ctx.fillStyle = Math.floor(t * 20 + f.x) % 2 ? '#ffc070' : '#ff7733';
        ctx.fillRect(Math.round(f.x), Math.round(f.y), 1, 2);
      } else if (f.kind === 'boom') this._drawBoom(ctx, f, k, t);
      else if (f.kind === 'slamflash') this._drawSlamFlash(ctx, f, k, t);
      else if (f.kind === 'debris') {
        ctx.globalAlpha = Math.min(1, fade * 3);
        ctx.fillStyle = f.c === 'hot' ? (k < 0.25 ? '#fff4d6' : k < 0.5 ? '#ffc070' : k < 0.75 ? '#ff7733' : '#b8330e') : f.c;
        ctx.fillRect(Math.round(f.x), Math.round(f.y), f.sz, f.sz);
        if (f.c !== 'hot') { ctx.fillStyle = STONE[3]; ctx.fillRect(Math.round(f.x), Math.round(f.y), f.sz - 1 || 1, 1); }
      }
    }
    ctx.restore();
  }
  // Slam crater: a dark dent with jagged cracks running out both ways that glow white-hot,
  // cool through orange and then sit dark on the floor until they fade.
  _drawCrater(ctx, f, k, t) {
    const x = Math.round(f.x), y = Math.round(f.y), seed = f.seed, pw = f.p, fade = Math.min(1, (1 - k) * 3);
    const heat = Math.max(0, 1 - f.t / 0.9), grow = Math.min(1, f.t / 0.12);
    const hotC = heat > 0.7 ? '#fff4d6' : heat > 0.4 ? '#ffc070' : heat > 0.12 ? '#ff7733' : '#b8330e';
    const w = Math.round(20 * pw);
    ctx.globalAlpha = 0.7 * fade; ctx.fillStyle = '#07080d';
    ctx.fillRect(x - w, y - 1, w * 2, 2); ctx.fillRect(x - w + 4, y - 2, w * 2 - 8, 1);
    for (let c = 0; c < 6; c++) {
      const side = c % 2 ? 1 : -1, len = Math.round((30 + hash01(seed, c) * 34) * pw * grow);
      let cy = y - 1 - (c >> 1) % 2;
      for (let i = 0; i < len; i += 2) {
        if (hash01(seed + c, i) > 0.72) cy = Math.max(y - 3, Math.min(y, cy + (hash01(seed, c * 31 + i) > 0.5 ? 1 : -1)));
        const px = x + side * (w - 4 + i);
        ctx.globalAlpha = 0.75 * fade; ctx.fillStyle = '#07080d'; ctx.fillRect(px, cy, 2, 1);
        if (heat > 0 && i < len * (0.4 + 0.6 * heat)) { ctx.globalAlpha = heat * (1 - i / len * 0.6); ctx.fillStyle = hotC; ctx.fillRect(px, cy, 2, 1); }
      }
    }
    if (heat > 0) {
      discGlow(ctx, x, y - 1, 32 * pw, '#ff7733', 0.3 * heat, 0.35);
      ctx.globalAlpha = heat; ctx.fillStyle = hotC; ctx.fillRect(x - w + 3, y - 1, w * 2 - 6, 1);
      for (let i = 0; i < 4; i++) if (hash01(seed + i, Math.floor(t * 14)) > 0.4) {
        ctx.globalAlpha = heat; ctx.fillStyle = '#ffc070';
        ctx.fillRect(x + Math.round((hash01(seed, i + 9) - 0.5) * w * 2), y - 3 - Math.round(hash01(seed + i, Math.floor(t * 9)) * 3), 1, 1);
      }
    }
  }
  // Slam impact: white flash at the fist, a short light column, a flattened shock ring rolling
  // out along the floor and a bright ground line.
  _drawSlamFlash(ctx, f, k, t) {
    const B = P.blast, x = f.x, y = Math.round(f.y), pw = f.p, seed = f.seed;
    if (k < 0.16) {
      const q = 1 - k / 0.16;
      discGlow(ctx, x, y - 6, 90 * pw, B.hot, 0.4 * q, 0.6);
      ctx.globalAlpha = q; ctx.fillStyle = B.core; pixDisc(ctx, x, y - 6, (12 + 18 * (1 - q)) * pw);
      ctx.fillStyle = B.hot; ctx.fillRect(Math.round(x - 110 * pw), y - 3, Math.round(220 * pw), 3);
      ctx.fillStyle = B.core; ctx.fillRect(Math.round(x - 70 * pw), y - 2, Math.round(140 * pw), 1);
    }
    if (k < 0.28) {
      const q = 1 - k / 0.28, cw = Math.round((10 + 14 * q) * pw), ch = Math.round(110 * pw * (0.4 + 0.6 * q));
      ctx.globalAlpha = 0.45 * q; ctx.fillStyle = B.hot; ctx.fillRect(Math.round(x - cw / 2), y - ch, cw, ch);
      ctx.globalAlpha = 0.9 * q; ctx.fillStyle = B.core; ctx.fillRect(Math.round(x - cw / 6), Math.round(y - ch * 0.85), Math.max(2, Math.round(cw / 3)), Math.round(ch * 0.85));
    }
    // Rock spikes thrust up around the fist, then sink back into the floor.
    const up = k < 0.08 ? k / 0.08 : Math.max(0, 1 - (k - 0.08) / 0.75);
    if (up > 0) {
      ctx.globalAlpha = 1;
      const spikes = [[-22, 14, -1], [-12, 24, -1], [-4, 30, 0], [6, 26, 1], [15, 18, 1], [25, 11, 1], [-30, 8, -1]];
      for (let n = 0; n < spikes.length; n++) {
        const [ox, hh, lean] = spikes[n], hgt = Math.round(hh * pw * up * (0.8 + 0.4 * hash01(seed, n))), bx = Math.round(x + ox * pw);
        for (let r = 0; r < hgt; r++) {
          const wv = Math.max(1, Math.round((hgt - r) / hgt * 7 * pw)), sx = bx + Math.round(lean * r * 0.35) - (wv >> 1);
          ctx.fillStyle = STONE[0]; ctx.fillRect(sx, y - r - 1, wv, 1);
          ctx.fillStyle = STONE[2]; ctx.fillRect(sx + (lean >= 0 ? 0 : wv - 1), y - r - 1, 1, 1);
          if (r === hgt - 1) { ctx.fillStyle = STONE[3]; ctx.fillRect(sx, y - r - 1, wv, 1); }
        }
        ctx.fillStyle = k < 0.3 ? B.core : B.hot; ctx.fillRect(bx - 3, y - 3, 6, 3);
      }
    }
    for (let ring = 0; ring < 2; ring++) {
      const kk = (k - ring * 0.1) / 0.55; if (kk <= 0 || kk >= 1) continue;
      const e = 1 - Math.pow(1 - kk, 2.5), rx = (16 + 140 * e) * pw, ry = rx * 0.2, n = 56;
      ctx.globalAlpha = (1 - kk) * (ring ? 0.55 : 1);
      for (let i = 0; i < n; i++) {
        const an = i / n * 6.283, sy = Math.sin(an); if (sy > 0.2) continue;
        const px = Math.round(x + Math.cos(an) * rx), py = Math.round(y - 4 + sy * ry);
        ctx.fillStyle = ring ? B.mid : B.hot; ctx.fillRect(px - 1, py - 1, 3, 3);
        if (!ring) { ctx.fillStyle = B.core; ctx.fillRect(px, py, 1, 1); }
      }
    }
  }
  // Rocket burst: white flash, a fireball that cools from core to deep orange into rising smoke,
  // a pixel shock ring and thrown debris.
  _drawBoom(ctx, f, k, t) {
    const B = P.blast, x = f.x, y = f.y, ease = 1 - Math.pow(1 - k, 3), seed = f.seed || 1;
    if (k < 0.1) { pixGlow(ctx, x, y, 60, B.hot, 0.35 * (1 - k / 0.1)); ctx.globalAlpha = 1; ctx.fillStyle = B.core; pixDisc(ctx, x, y, 16 + 40 * k); }
    const r = 10 + 24 * ease;
    if (k < 0.55) {
      const h = 1 - k / 0.55;
      ctx.globalAlpha = Math.min(1, h * 1.6);
      ctx.fillStyle = B.deep; pixDisc(ctx, x, y - 4 * k, r);
      ctx.fillStyle = B.mid; pixDisc(ctx, x, y - 6 * k, r * (0.55 + 0.25 * h));
      ctx.fillStyle = B.hot; pixDisc(ctx, x, y - 8 * k, r * 0.5 * h);
      if (h > 0.5) { ctx.fillStyle = B.core; pixDisc(ctx, x, y - 8 * k, r * 0.3 * (h - 0.5) * 2); }
      pixGlow(ctx, x, y, r * 1.6, B.mid, 0.22 * h);
    }
    if (k > 0.3) {
      const s2 = (k - 0.3) / 0.7;
      for (let i = 0; i < 6; i++) {
        const an = i / 6 * 6.283 + seed, rr = r * 0.5 * (0.6 + hash01(seed, i) * 0.6);
        ctx.globalAlpha = 0.6 * (1 - s2); ctx.fillStyle = SMOKE[1 + (i % 2)];
        pixDisc(ctx, x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.6 - 26 * s2, 6 + 6 * s2);
      }
    }
    if (k < 0.5) {
      const rr = 14 + 66 * (k / 0.5), n = 28; ctx.globalAlpha = 1 - k / 0.5;
      for (let i = 0; i < n; i++) { const an = i / n * 6.283; ctx.fillStyle = i % 2 ? B.core : B.hot;
        ctx.fillRect(Math.round(x + Math.cos(an) * rr), Math.round(y + Math.sin(an) * rr * 0.55), 2, 2); }
    }
    for (let i = 0; i < 12; i++) {
      const an = -Math.PI * (0.1 + 0.8 * hash01(seed, i + 30)), v = 90 + 140 * hash01(seed, i + 50), tt = k * f.life;
      const dx = Math.cos(an) * v * tt, dy = Math.sin(an) * v * tt + 260 * tt * tt;
      ctx.globalAlpha = 1 - k; ctx.fillStyle = i % 3 ? B.hot : ROCKET.body;
      ctx.fillRect(Math.round(x + dx), Math.round(y + dy), 2, 2);
    }
  }
  _drawRocket(ctx, b, t) {
    const B = P.blast, a = Math.atan2(b.vy, b.vx), seed = b.seed || 1, dive = b.stage === 'dive';
    if (b.stage !== 'climb' && b.tx != null) {
      // Ground reticle at the locked spot: brackets close in as the rocket comes down.
      const d = Math.hypot(b.tx - b.x, b.ty - b.y), c = Math.max(0, Math.min(1, d / 320));
      const R = Math.round(9 + 16 * c), blink = Math.floor(t * (dive ? 18 : 9)) % 2 === 0;
      const x = Math.round(b.tx), y = Math.round(b.ty);
      ctx.save(); ctx.globalAlpha = blink ? 0.95 : 0.55;
      pixGlow(ctx, x, y - 2, R + 6, B.mid, 0.12);
      ctx.fillStyle = ROCKET.band;
      ctx.fillRect(x - R, y - 1, R * 2 + 1, 1);
      for (const sx of [-1, 1]) { ctx.fillRect(x + sx * R - (sx > 0 ? 0 : 0), y - 6, 1, 6); ctx.fillRect(x + sx * R - (sx > 0 ? 3 : 0), y - 6, 4, 1); }
      ctx.fillStyle = B.core; ctx.fillRect(x - 1, y - 3, 3, 3);
      ctx.fillStyle = ROCKET.band; for (let i = 0; i < 3; i++) ctx.fillRect(x - 2 + i * 2, y - 12 - i * 0 - (Math.floor(t * 10) % 3 === i ? 2 : 0), 1, 3);
      ctx.restore();
    }
    drawTrail(ctx, trailOf(b), B, seed, t, { skip: 2, width: 3, amp: 1, forks: false });
    ctx.save(); ctx.translate(Math.round(b.x), Math.round(b.y)); ctx.rotate(a);
    const fl = (dive ? 9 : 6) + Math.round(hash01(seed, Math.floor(t * 40)) * 4);
    pixGlow(ctx, -12, 0, dive ? 12 : 8, B.hot, 0.28);
    ctx.fillStyle = B.deep; ctx.fillRect(-10 - fl - 2, -2, fl + 2, 4);
    ctx.fillStyle = B.mid; ctx.fillRect(-10 - fl, -2, fl, 4);
    ctx.fillStyle = B.hot; ctx.fillRect(-10 - Math.round(fl * 0.7), -1, Math.round(fl * 0.7), 2);
    ctx.fillStyle = B.core; ctx.fillRect(-12, -1, 3, 2);
    ctx.fillStyle = ROCKET.fin; ctx.fillRect(-10, -5, 4, 2); ctx.fillRect(-10, 3, 4, 2); ctx.fillRect(-11, -4, 2, 8);
    ctx.fillStyle = ROCKET.body; ctx.fillRect(-9, -3, 15, 6);
    ctx.fillStyle = ROCKET.lit; ctx.fillRect(-8, -3, 13, 1);
    ctx.fillStyle = ROCKET.band; ctx.fillRect(-3, -3, 2, 6);
    ctx.fillStyle = ROCKET.nose; ctx.fillRect(6, -2, 3, 4); ctx.fillRect(9, -1, 2, 2);
    ctx.fillStyle = (dive && Math.floor(t * 20) % 2) ? B.core : B.mid; ctx.fillRect(11, 0, 1, 1);
    ctx.restore();
  }
  // Charge rev, drawn over the body so it reads: a hot glow building in the chest and engine,
  // and three chevrons marching ahead of the boss in the direction it is about to dash.
  _drawSlamTell(ctx, t) {
    if (this.brain !== 'brute' || this.mode !== 'windup' || !this.alive) return;
    const k = Math.min(1, this.modeT / 0.75), B = P.blast, g = this._artToWorld(30, 14), flick = 0.75 + 0.25 * Math.sin(t * 40);
    pixGlow(ctx, g.x, g.y, (8 + 14 * k) * flick, B.mid, 0.25 + 0.3 * k);
    pixGlow(ctx, g.x, g.y, 3 + 5 * k, B.hot, 0.4 + 0.5 * k);
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const an = hash01(i, Math.floor(t * 18)) * 6.283, rr = (10 + 8 * k) * (1 - ((t * 3 + i * 0.2) % 1));
      ctx.globalAlpha = k; ctx.fillStyle = i % 2 ? B.core : B.hot;
      ctx.fillRect(Math.round(g.x + Math.cos(an) * rr), Math.round(g.y + Math.sin(an) * rr), 1, 1);
    }
    const gy = Math.round(this.y + this.h), x0 = this.cx, reach = 72;
    discGlow(ctx, x0 + this.facing * reach * 0.55, gy - 1, reach * 0.55, B.mid, 0.12 + 0.18 * k, 0.12);
    for (let d = 8; d <= reach; d += 6) {
      const lit = Math.floor(t * 14 - d / 6) % 4 === 0;
      ctx.globalAlpha = (0.4 + 0.6 * k) * (lit ? 1 : 0.5) * (1 - d / reach * 0.4);
      ctx.fillStyle = lit ? B.core : '#ff6b00';
      ctx.fillRect(Math.round(x0 + this.facing * d) - 2, gy - 2, 4, 2);
    }
    ctx.restore();
  }
  _drawRev(ctx, t) {
    if (this.brain !== 'boss' || this.mode !== 'rev' || !this.alive) return;
    const k = Math.min(1, this.modeT / (this._phase === 2 ? MIOR_BOSS.REV_2 : MIOR_BOSS.REV)), B = P.blast;
    const c = this._artToWorld(96, 104);
    pixGlow(ctx, c.x, c.y, 14 + 16 * k, B.mid, 0.22 + 0.2 * k);
    pixGlow(ctx, c.x, c.y, 5 + 6 * k, B.hot, 0.35 + 0.3 * k);
    const gy = Math.round(this.y + this.h * 0.62), base = this.facing > 0 ? this.x + this.w + 10 : this.x - 10;
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const lit = Math.floor(t * 12) % 3 === i;
      ctx.globalAlpha = (lit ? 1 : 0.4) * (0.45 + 0.55 * k);
      ctx.fillStyle = lit ? B.hot : '#ff6b00';
      const cx = Math.round(base + this.facing * i * 16);
      for (let r = 0; r < 7; r++) ctx.fillRect(cx + this.facing * (r < 4 ? r : 6 - r) * 3, gy - 10 + r * 3, 3, 3);
    }
    ctx.restore();
  }
  // Wind-up tells: a pulsing glow at the gun / fist, plus the sniper's sight-line.
  _drawTells(ctx, pal, t) {
    if (!this.alive) return;
    const m = this.mode, tell = { aim: 1, track: 0.6, lock: 1.3, charge: 1, windup: 1.2, spot: 0.8, rush: 0.5, strike: 0.9, deploy: 0.6, phase: 1.6 }[m];
    if (this.brain === 'boss' && this._phase === 2) pixGlow(ctx, this.cx, this.cy, 70 + Math.sin(t * 6) * 6, '#ff4a2a', 0.08);
    if (this.brain === 'guard' && (m === 'press' || m === 'windup')) {
      const fx = this.cx + this.facing * (this.w / 2 + 3);
      ctx.save(); ctx.globalAlpha = 0.25 + 0.15 * Math.sin(t * 8); ctx.fillStyle = '#44ddff';
      ctx.fillRect(Math.round(fx - 1), Math.round(this.y + 4), 2, this.h - 8); ctx.restore();
    }
    if (!tell) return;
    const o = this.muzzle(), k = Math.min(1, this.modeT / 0.4), r = (5 + 5 * k) * tell + Math.sin(t * 30) * 1.5;
    pixGlow(ctx, o.x, o.y, r, pal.mid, 0.22);
    ctx.save(); ctx.fillStyle = pal.core; ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 40);
    ctx.fillRect(Math.round(o.x) - 1, Math.round(o.y) - 1, 3, 3); ctx.restore();
    if (this.brain === 'sniper' && (m === 'track' || m === 'lock')) {
      const a = this._lockA ?? this._aimA, len = this._sightLen ?? 400, L = P.laser;
      ctx.save(); ctx.translate(Math.round(o.x), Math.round(o.y)); ctx.rotate(a);
      if (m === 'lock') { ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 60); ctx.fillStyle = L.mid; ctx.fillRect(0, -1, len, 2); ctx.fillStyle = L.core; ctx.fillRect(0, 0, len, 1); }
      else { ctx.globalAlpha = 0.6; ctx.fillStyle = L.mid; for (let x = 0; x < len; x += 10) ctx.fillRect(x, 0, Math.min(6, len - x), 1); }
      ctx.fillStyle = L.hot; ctx.fillRect(len - 2, -2, 4, 4);
      ctx.restore();
    }
  }
  _drawOverlay(ctx, pal, t) {
    if (!this.alive) return;
    if (this._laser) this._drawBeam(ctx, t);
    if (this.brain === 'shock') {
      const C = CYAN, seed = Math.floor(t * 20);
      ctx.save(); ctx.fillStyle = C.mid; ctx.globalAlpha = this.mode === 'rush' ? 0.9 : 0.45;
      const n = this.mode === 'rush' || this.mode === 'strike' ? 3 : 1;
      for (let i = 0; i < n; i++) jagged(ctx, this.cx + (hash01(seed, i) - 0.5) * this.w, this.y + 6 + hash01(seed, i + 9) * (this.h - 12), hash01(seed, i + 3) * 6.28, 10, seed + i, t, { segs: 3, amp: 3, w: 1 });
      ctx.restore();
      const z = this._zap;
      if (z && t - z.t < 0.18) {
        const o = this.muzzle();
        ctx.save(); ctx.globalAlpha = 1 - (t - z.t) / 0.18;
        pixGlow(ctx, z.tx, z.ty, 16, C.mid, 0.25);
        for (const [col, w] of [[C.deep, 3], [C.mid, 2], [C.core, 1]]) { ctx.fillStyle = col; jagged(ctx, o.x, o.y, Math.atan2(z.ty - o.y, z.tx - o.x), Math.hypot(z.tx - o.x, z.ty - o.y), 7, z.t, { segs: 5, amp: 5, rate: 0, w }); }
        ctx.restore();
      }
    }
  }
  _drawBeam(ctx, t) {
    const b = this._laser, o = this.muzzle(), L = P.laser;
    ctx.save(); ctx.translate(Math.round(o.x), Math.round(o.y)); ctx.rotate(b.angle);
    if (!b.active) {
      const k = Math.min(1, b.time / (this.spec.charge || 1));
      ctx.globalAlpha = 0.3 + 0.5 * k * (0.6 + 0.4 * Math.sin(t * 50)); ctx.fillStyle = L.mid;
      for (let x = 0; x < b.length; x += 12) ctx.fillRect(x, 0, Math.min(5, b.length - x), 1);
      ctx.globalAlpha = 1; pixGlow(ctx, 0, 0, 4 + 10 * k, L.mid, 0.3);
    } else {
      const wob = Math.sin(t * 70) * 1.2;
      pixGlow(ctx, b.length, 0, 10 + wob * 2, L.mid, 0.25);
      ctx.fillStyle = L.deep; ctx.fillRect(0, -6 - wob, b.length, 12 + wob * 2);
      ctx.fillStyle = L.mid; ctx.fillRect(0, -4, b.length, 8);
      ctx.fillStyle = L.hot; ctx.fillRect(0, -2, b.length, 4);
      ctx.fillStyle = L.core; ctx.fillRect(0, -1, b.length, 2); ctx.fillRect(b.length - 3, -6, 4, 12);
      for (let i = 0; i < 3; i++) { const s = Math.floor(t * 30) + i; ctx.fillStyle = L.hot;
        ctx.fillRect(b.length - 2 - hash01(s, 1) * 10, (hash01(s, 2) - 0.5) * 18, 2, 2); }
    }
    ctx.restore();
  }
  _drawHp(ctx) {
    const boss = this.brain === 'boss', w = boss ? 120 : Math.max(22, this.w), x = Math.round(this.cx - w / 2), y = Math.round(this.y - (boss ? 18 : 9));
    ctx.fillStyle = '#1a0d0d'; ctx.fillRect(x - 1, y - 1, w + 2, boss ? 6 : 5);
    ctx.fillStyle = boss && this._phase === 2 ? '#ff4a2a' : '#ff7733'; ctx.fillRect(x, y, Math.round(w * this.hp / this.maxHp), boss ? 4 : 3);
    if (boss) { ctx.fillStyle = '#fff4d6'; ctx.fillRect(x + Math.round(w / 2), y - 1, 1, 6); }
  }
  _drawBlasts(ctx, t) {
    const plasma = [];
    for (const b of this._blasts) {
      const pal = palOf(b.pal), a = Math.atan2(b.vy, b.vx), seed = b.seed || 1;
      if (b.kind === 'plasma') { plasma.push(b); continue; }
      if (b.kind === 'rocket') { this._drawRocket(ctx, b, t); continue; }
      ctx.save();
      if (b.kind === 'bullet' || b.kind === 'slug') {
        const slug = b.kind === 'slug';
        drawTrail(ctx, trailOf(b), pal, seed, t, { skip: 3, width: slug ? 3 : 2, amp: 0, forks: false });
        ctx.translate(Math.round(b.x), Math.round(b.y)); ctx.rotate(a);
        ctx.fillStyle = pal.mid; ctx.fillRect(slug ? -14 : -6, -2, slug ? 18 : 9, 4);
        ctx.fillStyle = pal.core; ctx.fillRect(slug ? -12 : -4, -1, slug ? 16 : 7, 2);
      } else if (b.kind === 'orb') {
        const pulse = 1 + Math.sin(t * 22 + seed) * 0.25;
        drawTrail(ctx, trailOf(b), pal, seed, t, { skip: 4, width: 3, amp: 2, forks: false });
        pixGlow(ctx, b.x, b.y, 12 * pulse, pal.mid, 0.2);
        ctx.fillStyle = pal.deep; ctx.fillRect(Math.round(b.x) - 4, Math.round(b.y) - 4, 8, 8);
        ctx.fillStyle = pal.hot; ctx.fillRect(Math.round(b.x) - 3, Math.round(b.y) - 3, 6, 6);
        ctx.fillStyle = pal.core; ctx.fillRect(Math.round(b.x) - 1, Math.round(b.y) - 1, 3, 3);
      } else if (b.kind === 'missile') {
        drawTrail(ctx, trailOf(b), P.blast, seed, t, { skip: 2, width: 3, amp: 1, forks: false });
        pixGlow(ctx, b.x - Math.cos(a) * 6, b.y - Math.sin(a) * 6, 7, P.blast.hot, 0.25);
        ctx.translate(Math.round(b.x), Math.round(b.y)); ctx.rotate(a);
        ctx.fillStyle = '#2a2e3f'; ctx.fillRect(-6, -2, 10, 4); ctx.fillStyle = '#545a72'; ctx.fillRect(-5, -2, 8, 1);
        ctx.fillStyle = P.blast.mid; ctx.fillRect(4, -1, 3, 2); ctx.fillStyle = P.blast.core; ctx.fillRect(-9, -1, 3, 2);
      } else if (b.kind === 'mine') {
        const armed = b.age >= b.arm, on = armed ? Math.sin(t * 14) > 0 : Math.sin(t * 5) > 0.6;
        ctx.fillStyle = '#1b1f2e'; ctx.fillRect(Math.round(b.x) - 5, Math.round(b.y) - 2, 10, 4);
        ctx.fillStyle = '#3d4460'; ctx.fillRect(Math.round(b.x) - 4, Math.round(b.y) - 3, 8, 1);
        if (on) { ctx.fillStyle = pal.mid; ctx.fillRect(Math.round(b.x) - 1, Math.round(b.y) - 4, 2, 2); pixGlow(ctx, b.x, b.y - 3, 6, pal.mid, 0.25); }
      } else if (b.kind === 'boom') {
        const k = 1 - b.life / 0.3, r = 10 + 34 * k;
        pixGlow(ctx, b.x, b.y - 6, r, pal.mid, 0.3 * (1 - k));
        ctx.globalAlpha = 1 - k; ctx.fillStyle = pal.hot;
        for (let i = 0; i < 14; i++) { const an = i / 14 * 6.283 + seed, rr = r * (0.6 + hash01(seed, i) * 0.4);
          ctx.fillRect(Math.round(b.x + Math.cos(an) * rr) - 1, Math.round(b.y - 6 + Math.sin(an) * rr * 0.7) - 1, 3, 3); }
      } else if (b.kind === 'ring') {
        const k = 1 - Math.max(0, b.life) / 0.8, C = CYAN, n = Math.max(12, Math.floor(b.r * 0.7));
        ctx.globalAlpha = 0.85 * (1 - k * 0.7);
        for (let i = 0; i < n; i++) { const an = i / n * 6.283, j = Math.sin(t * 40 + i) * 1.5;
          const x = Math.round(b.x + Math.cos(an) * (b.r + j)), y = Math.round(b.y + Math.sin(an) * (b.r + j));
          ctx.fillStyle = C.deep; ctx.fillRect(x - 2, y - 2, 4, 4); ctx.fillStyle = i % 3 ? C.mid : C.core; ctx.fillRect(x - 1, y - 1, 2, 2); }
        pixGlow(ctx, b.x, b.y, b.r * 0.6, C.mid, 0.06);
      } else if (b.kind === 'wave') {
        const P2 = P.blast, gy = Math.round(b.ground), x = Math.round(b.x), d = Math.sign(b.vx) || 1, fade = Math.min(1, b.life / 0.25);
        const L = 34, tick = Math.floor(t * 30);
        ctx.globalAlpha = fade; discGlow(ctx, x - d * 10, gy - 4, 22, P2.mid, 0.22 * fade, 0.45);
        for (let c = 0; c < L; c += 2) {
          const u = c / L, shape = u < 0.18 ? u / 0.18 : Math.pow(1 - (u - 0.18) / 0.82, 1.4);
          const hgt = Math.max(1, Math.round(26 * shape * (0.7 + 0.5 * hash01(seed + c, tick >> 1))));
          const px = x - d * c - (d < 0 ? 1 : 0);
          ctx.fillStyle = STONE[0]; ctx.fillRect(px, gy - hgt, 2, hgt);
          ctx.fillStyle = STONE[1]; ctx.fillRect(px, gy - hgt, 2, Math.max(1, Math.round(hgt * 0.55)));
          ctx.fillStyle = (c >> 1) % 3 ? STONE[2] : STONE[3]; ctx.fillRect(px, gy - hgt, 2, 1);
          const seam = Math.max(2, Math.round(5 * shape));
          ctx.fillStyle = shape > 0.6 ? P2.core : shape > 0.3 ? P2.hot : P2.mid; ctx.fillRect(px, gy - seam, 2, seam);
        }
        for (let n = 0; n < 4; n++) {
          const q = hash01(seed + n, tick), hy = Math.round(gy - 22 - q * 14);
          ctx.fillStyle = n % 2 ? STONE[2] : P2.hot; ctx.fillRect(x - d * Math.round(4 + q * 10), hy, 2, 2);
        }
        ctx.fillStyle = P2.core; ctx.fillRect(x + (d > 0 ? 1 : -3), gy - 10, 2, 10);
      }
      ctx.restore();
    }
    if (plasma.length) drawPlasma(ctx, plasma, t);
  }

  snapshotCombat() {
    return { vy: this.vy, facing: this.facing, grounded: this.grounded, mode: this.mode, modeT: this.modeT,
      attackCooldown: this.attackCooldown, deathT: this.deathT, _hitT: this._hitT, _alertT: this._alertT,
      _shots: this._shots, _aimA: this._aimA, _lockA: this._lockA, _phase: this._phase, _struck: this._struck,
      _side: this._side, _lost: this._lost || 0, _zap: null, _cloak: this._cloak, _cloakFx: this._cloakFx ? { ...this._cloakFx } : null, _atk: this._atk, _next: this._next, _seq: this._seq, _fxT: this._fxT, drops: this.drops.map(d => ({ ...d })),
      _blasts: this._blasts.map(b => ({ ...b })), _laser: this._laser ? { ...this._laser } : null };
  }
}
