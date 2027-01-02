// Player: movement, jumping, absorb (E) / charge (SPACE) / attack (K), charge meter
import {
  TILE, COLS, GRAVITY, PLAYER_SPEED, JUMP_FORCE,
  PLAYER_W, PLAYER_H, PLAYER_DUCK_H, MAX_CHARGE, MAX_BANKED_PIPS, START_PIP_SLOTS, ABSORB_RATE, DISCHARGE_RATE, chargeTransferRate, C,
  RUN_MULTIPLIER, CHARGE_SPRINT_MULTIPLIER, CHARGE_SPRINT_COST_PER_SECOND,
  CHARGE_JUMP_FORCE, CHARGE_JUMP_COST,
  STUN_DURATION, ATTACK_RADIUS, ATTACK_COOLDOWN, INTERACT_RADIUS,
  PROJECTILE_CHARGE_COST,
  BLOCK, DASH, DASH_JUMP, SKID, SPRINT_SPEED, TOP_GROUND_SPEED
} from './constants.js';
import * as Input from './input.js';
import { drawGlowRect, drawSparks, drawLightningArc } from './render.js';
import { ChargePickup, ElectricalSource, PowerGate, Switch } from './electricity.js';
import { ElectricBolt } from './entities.js';
import { boltVariant, muzzleFlash, BOLT_PALETTES, chargeStart, chargeGather, chargeFull, chargedMuzzle, drawBoltCharge } from './projectile-fx.js';
import { PlayerSprites } from './hero-sprites.js';
import { HERO_SIZE, HERO_FEET_Y } from './hero-render.js';
import { tileIsSolid, tileAllowsLanding, tileSupportsStanding, stairSurfaceY } from './terrain-policy.js';
import { COMBO, SHOCK, newCombo, comboStep, knockEnemy, canKnock, boxDistance } from './hero-combat.js';
import { contactPoint, drawWhiteFlash, drawTintFlash, WHITE_FLASH } from './hit-fx.js';

// Hero frames share an 80px display canvas and a measured foot anchor.
const SPRITE_W      = HERO_SIZE;
const SPRITE_H      = HERO_SIZE;
const SPRITE_FEET_Y = HERO_FEET_Y;
// Review switch: ?hero=hero-v3 draws that pack instead of DEFAULT_PACK (hero-v7 since
// task 10.7). Read once; an unknown name falls back to the default. hero-v7's foot anchor
// (124/128) equals v3's (496/512), so SPRITE_FEET_Y holds for both, and both draw on the
// same 80 px canvas. The gaitRoot passed below only ever replaces hero-v3's walk/run
// (framesFor checks pack === 'hero-v3'), so it is ignored on v7.
const HERO_PACK_PARAM = new URLSearchParams(globalThis.location?.search || '').get('hero') || undefined;

const COYOTE_TIME  = 0.1;   // seconds of grace after walking off an edge
const JUMP_BUFFER       = 0.1;   // pre-jump input buffer
const BOLT_LAUNCH_SPEED = 320;   // px/s — projectile velocity when L fires
// hero-v3 cast frame 000: the extended palm is ~18 rendered pixels from the
// sprite centre and ~46 pixels above the foot anchor (512px source at 80px).
const BOLT_HAND_X = 18;
const BOLT_HAND_ABOVE_FEET = 46;
// Soft aim assist (playtest 2026-12-27: "hard to hit enemies in the air or closer to the
// ground"). The shot leaves the hand at chest height, so a level shot flew over short ground
// enemies and under drones. Now L still picks one of 8 directions (held arrows / WASD, else
// the facing), and the shot bends toward the best enemy inside CONE rad of that direction,
// within RANGE px, with a clear line (no solid tile on the way): it aims at the middle of the
// enemy's drawn body. Best = smallest (angle off the aim / CONE) + (distance / RANGE) * 0.5.
// Cloaked snipers (_cloak > 0.5) are not picked. No enemy in the cone: the plain 8-way shot.
// HIT_PAD widens the bolt's hit test on every side of an enemy's body.
export const BOLT_AIM = Object.freeze({ CONE: 0.61, RANGE: 440, LOS_STEP: 8, HIT_PAD: 3, LOCK_FX: 0.3 });
// Charged bolt (hold L, Diel 2026-12-27). The press still fires a normal bolt at once; keep L down
// past HOLD and the hero starts pouring energy into a charge, RATE units a second through
// spendEnergy(), up to one full bar (MAX_CHARGE). Releasing with at least MIN of a bar fires the
// charged shot; less than that is refunded. He walks at WALK of normal speed while charging.
export const BOLT_CHARGE = Object.freeze({ HOLD: 0.18, RATE: 20, MIN: 0.2, WALK: 0.45, SPEED: 1.3, RECOIL: 110 });
const EVENTS_CAP     = 12;   // player.events length cap (combat-movement-v2)
const BLOCK_HIT_TIME = 0.2;  // s of block-hit clip after a blocked/perfect hit
const LAND_EVENT_SPEED = 120; // px/s fall speed above which a landing pushes hero-land (Req 7.2)
// Hurt look (Chief review 2026-12-24, fix 1; replaces the flat red 80x80 box from 34ebc25;
// Diel 2026-12-27 "the player itself should flash red"): a strong red silhouette of the current
// frame for WHITE_FLASH (0.08 s) when a hit lands, then the red tint flickering HURT_FLICKER_HZ
// times a second for the rest of _hurtFlash. No white pop, no box.
const HURT_TINT = '#ff3344';
const HURT_FLICKER_HZ = 15;

// Authored pixel FX: kept separate from the body animation so the beam can
// connect sources and gates at different distances without changing gameplay.
const loadFxFrames = (folder, prefix) => Array.from({ length: 4 }, (_, i) => {
  if (typeof Image === 'undefined') return null;
  const image = new Image();
  image.src = `assets/sprites/${folder}/${prefix}-${i + 1}.png`;
  return image;
});
const transferFrames = loadFxFrames('energy-transfer', 'fx');
const arrivalFrames = loadFxFrames('energy-arrival', 'impact');

function drawTransfer(ctx, x1, y1, x2, y2, time, phase = 0, width = 28) {
  const frame = transferFrames[Math.floor(time * 12 + phase) % transferFrames.length];
  if (!frame?.complete || !frame.naturalWidth) return;
  const dx = x2 - x1, dy = y2 - y1;
  const distance = Math.hypot(dx, dy);
  if (distance < 4) return;
  ctx.save();
  ctx.translate(Math.round(x1), Math.round(y1));
  ctx.rotate(Math.atan2(dy, dx));
  ctx.imageSmoothingEnabled = false;
  // The generated frame has a common 96px canvas; its electric ribbon lies
  // in this 32px-high center strip. Nearest-neighbor scaling keeps hard pixels.
  ctx.drawImage(frame, 0, 32, 96, 32, 0, -Math.round(width / 2), Math.round(distance), width);
  ctx.restore();
}

function drawArrival(ctx, x, y, time, alpha = 1, size = 32) {
  const frame = arrivalFrames[Math.floor(time * 14) % arrivalFrames.length];
  if (!frame?.complete || !frame.naturalWidth) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(frame, Math.round(x - size / 2), Math.round(y - size / 2), size, size);
  ctx.restore();
}

// Block guard (combat-movement-v2 Req 2.4): a crackling half-ellipse of electric lines
// just in front of the hitbox on the facing side. Palette from assets/fx/hit/README.md.
// Sized to the DRAWN hero, not the 30 px physics box (playtest 2026-12-27: the guard only
// covered his legs). The v7 block pose stands ~61 px over the feet with the fists ~22 px in
// front of centre, so the guard spans feet-62 .. feet-2 and bulges just past the fists.
export const GUARD = {
  GAP: 4,          // px from the hitbox front edge to the ellipse centre
  RX: 12,          // px forward bulge (front half of a 24 px wide ellipse)
  RY: 30,          // px half height (60 px: head to ankles of the drawn hero)
  LIFT: 32,        // px from the feet up to the ellipse centre
  SEGMENTS: 12,    // straight pieces per line
  JITTER: 3.5,     // px radial crackle (1 with reduced motion, 4.5 while flashing)
  FLICKER_FPS: 20, // crackle re-rolls per second (5 with reduced motion)
};
const GUARD_COLORS = ['#38B6FF', '#9FF6FF', '#FFFFFF']; // cyan, pale cyan, white core (flash only)
const guardNoise = (n, k) => { const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };

// cy: the ellipse centre (feet - GUARD.LIFT). flash: 0..1, 1 right after a blocked hit.
// reduced: prefers-reduced-motion.
function drawGuard(ctx, cx, cy, halfW, dir, t, flash, reduced) {
  const ex = cx + dir * (halfW + GUARD.GAP);
  const step = Math.floor(t * (reduced ? GUARD.FLICKER_FPS / 4 : GUARD.FLICKER_FPS));
  const jitter = reduced ? 1 : (flash > 0 ? 4.5 : GUARD.JITTER);
  const base = reduced ? 0.4 + 0.05 * guardNoise(step, 0) : 0.55 + 0.2 * guardNoise(step, 0);
  const lines = flash > 0 ? 3 : 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let l = 0; l < lines; l++) {
    ctx.globalAlpha = Math.min(1, base + (1 - base) * flash) * (l === 2 ? 0.9 : 1);
    ctx.strokeStyle = GUARD_COLORS[l];
    ctx.lineWidth = l === 0 ? 2 : 1;
    ctx.beginPath();
    for (let i = 0; i <= GUARD.SEGMENTS; i++) {
      const a = -Math.PI / 2 + Math.PI * i / GUARD.SEGMENTS;
      // Tips stay pinned so the lines meet top and bottom; the middle crackles.
      const j = (i === 0 || i === GUARD.SEGMENTS) ? 0 : (guardNoise(step + l * 31, i) * 2 - 1) * jitter;
      const r = 1 + j / GUARD.RX;
      const x = Math.round(ex + dir * GUARD.RX * Math.cos(a) * r);
      const y = Math.round(cy + GUARD.RY * Math.sin(a) + (l - 1) * 0.5 * Math.cos(a));
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// The combo finisher's lightning shock (SHOCK): a white-cyan flash at the palms, a fan of
// forked bolts and a flattened ring pushed out to SHOCK.RADIUS, and a bolt to each enemy it
// struck. fx = { x, y, dir, age, seed, targets: [{ x, y }] }, world px; age 0..SHOCK.FX_TIME.
const SHOCK_COLORS = ['#38B6FF', '#9FF6FF', '#FFFFFF'];
function jagged(ctx, x0, y0, x1, y1, segs, amp, seed) {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
  ctx.moveTo(Math.round(x0), Math.round(y0));
  for (let i = 1; i < segs; i++) {
    const f = i / segs, j = (guardNoise(seed, i) * 2 - 1) * amp * Math.sin(Math.PI * f);
    ctx.lineTo(Math.round(x0 + dx * f + nx * j), Math.round(y0 + dy * f + ny * j));
  }
  ctx.lineTo(Math.round(x1), Math.round(y1));
}
export function drawShock(ctx, fx, reduced = false) {
  if (!fx) return;
  const k = Math.min(1, Math.max(0, fx.age / SHOCK.FX_TIME));
  if (k >= 1) return;
  const { x, y, dir } = fx, fade = 1 - k;
  const step = Math.floor(fx.age * (reduced ? 8 : 30)) + (fx.seed || 0) * 97;
  const out = 1 - (1 - k) * (1 - k);                  // ease-out reach
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // palm flash
  const r = 8 + 12 * Math.min(1, k * 5);
  const g = typeof ctx.createRadialGradient === 'function' ? ctx.createRadialGradient(x, y, 0, x, y, r * 2) : null;
  if (g && typeof g.addColorStop === 'function') {
    g.addColorStop(0, `rgba(255,255,255,${(0.95 * fade).toFixed(3)})`);
    g.addColorStop(0.4, `rgba(159,246,255,${(0.6 * fade).toFixed(3)})`);
    g.addColorStop(1, 'rgba(56,182,255,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r * 2, 0, Math.PI * 2); ctx.fill();
  }
  // ring: an ellipse pushed out from the palms, front-weighted
  ctx.globalAlpha = 0.75 * fade;
  ctx.strokeStyle = SHOCK_COLORS[1];
  ctx.lineWidth = 2;
  ctx.beginPath();
  const rx = SHOCK.RADIUS * out, ry = rx * 0.72;
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI * 2 * i / 24, w = (guardNoise(step, i) * 2 - 1) * (reduced ? 0.5 : 2);
    const px = Math.round(x + dir * (rx * 0.25) + Math.cos(a) * (rx + w)), py = Math.round(y + Math.sin(a) * (ry + w));
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // forked bolts fanned forward, then bolts to each struck enemy (first 60 % of the burst)
  if (k < 0.6) {
    const n = reduced ? 3 : 6, base = dir > 0 ? 0 : Math.PI;
    for (let l = 0; l < 3; l++) {
      ctx.globalAlpha = (l === 0 ? 0.55 : l === 1 ? 0.9 : 0.85) * fade;
      ctx.strokeStyle = SHOCK_COLORS[l];
      ctx.lineWidth = l === 0 ? 3 : l === 1 ? 1.5 : 1;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = base + (i / (n - 1) - 0.5) * 2.1 + (guardNoise(step, 40 + i) - 0.5) * 0.25;
        const len = SHOCK.RADIUS * out * (0.65 + 0.35 * guardNoise(step, 60 + i));
        const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len * 0.8;
        jagged(ctx, x, y, ex, ey, 5, 7, step + i * 13);
        // one fork off the middle of every other bolt
        if (i % 2 === 0 && l < 2) {
          const mx = x + (ex - x) * 0.55, my = y + (ey - y) * 0.55, fa = a + (guardNoise(step, 80 + i) > 0.5 ? 0.6 : -0.6);
          jagged(ctx, mx, my, mx + Math.cos(fa) * len * 0.35, my + Math.sin(fa) * len * 0.35, 3, 4, step + i * 29);
        }
      }
      for (const [ti, t] of (fx.targets || []).entries()) jagged(ctx, x, y, t.x, t.y, 6, 6, step + 200 + ti * 7);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Lock-on tick when aim assist bends a shot: four corner brackets closing on the target.
function drawAimLock(ctx, lock) {
  const k = Math.min(1, lock.age / BOLT_AIM.LOCK_FX);
  if (k >= 1) return;
  const h = 14 - 6 * k, len = 5;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.9 * (1 - k);
  ctx.strokeStyle = '#9FF6FF';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const cx = Math.round(lock.x + sx * h) + 0.5, cy = Math.round(lock.y + sy * h) + 0.5;
    ctx.moveTo(cx, cy - sy * len); ctx.lineTo(cx, cy); ctx.lineTo(cx - sx * len, cy);
  }
  ctx.stroke();
  ctx.restore();
}

export class Player {
  constructor(x, y) {
    this.x       = x;
    this.y       = y;
    this.vx      = 0;
    this.vy      = 0;
    this.w       = PLAYER_W;
    this.h       = PLAYER_H;
    this.ducking = false;
    this.grounded = false;
    this.charge  = 0;

    // Interaction state
    this.absorbing    = false;
    this.absorbTarget = null;

    // Coyote + jump buffer
    this._coyote   = 0;
    this._jumpBuf  = 0;
    this._dropTimer = 0;  // >0 = skip one-way platforms (drop-through window)

    // Banked charge pips
    this.bankedPips  = 0;
    this.pipSlots    = START_PIP_SLOTS;  // unlocked bank capacity; HUD-only until CODEX 02's capacity upgrades
    this._pipBankFx  = 0;  // flash when a pip is banked
    this._pipSpendFx = 0;  // flash when a pip is spent
    this._pipSurgeT = 0;
    this._pipSurgeTarget = null;

    // Visual
    this._t          = 0;
    this._absorbFx   = 0;   // absorption arc timer
    this._dischargeFx = 0;  // discharge arc timer
    this._energyGlowFx = 0; // AKI_17: one-shot local glow when energy ACTUALLY arrives
    this._hurtFlash  = 0;   // flash duration on damage
    this._hurtWhiteT = 0;   // s left of the white silhouette at the start of a hurt (visual only)
    this._facingRight = true;
    this.dead        = false;  // true = hit with no charge + no pips → game over

    // Movement state
    this.running        = false;
    this._wallBlocked   = false;  // true this frame = tile/gate blocked horizontal, mutes jump anim
    this._ladder = null;
    this._ladderDirection = 0;
    this._ledgeClimb = null;
    this._grapple = null;
    this._stunTime      = 0;  // >0 → input frozen, red flash active
    this._attackCooldown = 0;
    this._attackFx      = 0;  // brief arc-flash timer on swing

    // Sprint feel — smooth ramp, squash kick, ghost trail
    this._sprintRamp      = 0;     // 0..1 — current sprint fraction (accelerates/decelerates)
    this._sprintSquash    = 0;     // >0: squash-and-stretch timer on sprint kick-in
    this._afterImages     = [];    // [{sx, sy, alpha}] ghost copies drawn behind player
    this._afterImageTimer = 0;     // time since last ghost was captured
    // Body feel (2026-12 L1 pass): procedural squash/stretch layered on the
    // sprite so landings, takeoffs, turns and ducks read with weight. Visual
    // only: never touches the hitbox or physics.
    this._landSquash  = 0;  // s remaining; strength scales with fall speed
    this._landAmt     = 0;
    this._jumpStretch = 0;
    this._turnSquash  = 0;
    this._duckSquash  = 0;
    this._fxPrevGround = true;
    this._fxPrevFacing = true;
    this._fxPrevDuck   = false;
    this._fxPeakVy     = 0;
    this.chargeSprinting = false;  // read by the foot-spark feedback layer
    this.chargeJumpCount = 0;      // increments only when a paid jump launches

    // Discharge state
    this.discharging       = false;
    this.dischargeTarget   = null;

    // Sprite animator
    this._sprites = new PlayerSprites({ gaitRoot: 'assets/sprites/hero-gait-v5', pack: HERO_PACK_PARAM });
    this._attackAnimationProjectile = false;

    // Context prompt shown near devices / enemies
    this.nearSource = null;
    this.nearDevice = null;  // gate or switch
    this.nearEnemy  = null;

    // Active projectile bolts fired by L
    this._bolts = [];
    // Aim assist lock-on tick { x, y, age } and the finisher shock FX / knockbacks in flight.
    this._aimLock = null;
    this._shockFx = null;
    this._knocks  = [];   // [{ e, dir, left }] px still to knock each enemy (SHOCK.KNOCK_SPEED)
    // Charged bolt state (BOLT_CHARGE). _boltHoldT < 0: L is not being tracked.
    this._boltHoldT      = -1;    // s L has been held since the press that fired
    this._boltCharging   = false; // past HOLD: energy is flowing into the charge
    this._boltCharge     = 0;     // energy units already drained into the charge
    this._boltChargeFull = false; // reached a full bar
    this._chargeShotFx   = 0;     // >0: hero flash after a charged release

    // ── Combat and Movement v2 (spec combat-movement-v2) ──────────────
    // Every field starts at zero/false. Respawn builds a new Player, so a
    // respawn never leaves block, dash, skid or a combo running (Req 13).
    // Block (hold I). _blockPressT = s since the I press; _blockReleasedT = s
    // since the last release. _blockReleasedT starts at Infinity so the very
    // first press of a life counts as "released long enough ago" and can be a
    // perfect block (the 0.3 s re-press lock only stops tap spamming, Req 3.2).
    this.blocking        = false;
    this._blockPressT    = 0;
    this._blockReleasedT = Infinity;
    this._blockPerfectOk = false;
    this.blockHitT       = 0;      // >0 → block-hit clip (set on blocked/perfect)
    this._blockVxLeft    = 0;      // vx the block code left last frame (push detection)
    // Dash (J)
    this.dashing  = false;
    this._dashT   = 0;
    this._dashDir = 0;
    this._dashCd  = 0;
    // Dash jump: _djGrace s left to turn a jump into a dash jump (dir _djGraceDir);
    // _djCarry = the carry speed now (0 = no dash jump), _djDir its way, _djT its age.
    this._djGrace = 0; this._djGraceDir = 0;
    this._djCarry = 0; this._djDir = 0; this._djT = 0;
    this._immuneT = 0;             // >0 → Attack hits are dodged (Req 1.2)
    // Skid
    this.skidding    = false;
    this._skidDecel  = 0;
    this._skidSparkT = 0;
    this._skidDir    = 0;          // sign of vx when the skid started
    this._turnT      = 0;          // >0 → turn clip (visual only), set after a reversal skid
    // Melee combo (hero-combat.js). _attackMove = last move fired (for the
    // sprite status); _arcT = s left on the melee lightning arc.
    this._combo         = newCombo();
    this._airStrikeUsed = false;
    this._attackMove    = null;
    this._arcT          = 0;
    // Sprite status only (task 6.2); physics never reads these.
    // _attackStarted: a K move or L bolt fired THIS frame, so a repeated move
    // name (jab after a combo reset) still restarts its clip.
    // _wasMoving: |vx| > 20 at the end of the previous frame (runStart edge).
    this._attackStarted = false;
    this._wasMoving     = false;
    // Feedback events drained by juice.observe; capped at EVENTS_CAP.
    this.events    = [];
    this._landFall = 0;            // last landing speed, read by pickHeroState
    this._justLanded = false;      // true only on the frame grounded turned true
    this._fallVy     = 0;          // vy this frame's free-fall move used (impact speed)
    this._groundedPrev = false;    // grounded at the end of the previous frame
  }

  // Push one feedback event { name, x, y, ...data } (x = centre, y = chest).
  // Oldest events are dropped beyond EVENTS_CAP so an undrained list stays small.
  _emit(name, data = {}) {
    this.events.push({ name, x: this.cx, y: this.y + this.h * 0.35, ...data });
    while (this.events.length > EVENTS_CAP) this.events.shift();
  }

  // ── Hit handler (spec combat-movement-v2, Req 1) ──────────────────
  // Every Enemy Attack hit comes here instead of calling stun()/scatter().
  // hit = { x, knockback, kind, attacker }; knockback is the signed velocity
  // the old call site passed to stun(). Returns, first match wins:
  //   dead                         → 'landed', no effect
  //   _immuneT > 0 (dash)          → 'dodged'
  //   blocking and from the front  → 'perfect' | 'blocked' (push away, event)
  //   otherwise                    → old stun + scatter, 'landed'
  receiveHit(level, hit = {}) {
    if (this.dead) return 'landed';
    if (this._immuneT > 0) return 'dodged';
    const facing = this._facingRight ? 1 : -1;
    const x = hit.x;
    // Missing x while blocking: treat as front (design, Error Handling).
    const front = !Number.isFinite(x) || x === this.cx || Math.sign(x - this.cx) === facing;
    if (this.blocking && front) {
      const perfect = this._blockPerfectOk && this._blockPressT <= BLOCK.PERFECT_WINDOW;
      this.vx = -facing * BLOCK.PUSH;
      this.blockHitT = BLOCK_HIT_TIME;
      this._emit(perfect ? 'hero-perfect-block' : 'hero-block', { kind: hit.kind });
      return perfect ? 'perfect' : 'blocked';
    }
    this.stun(STUN_DURATION, hit.knockback);
    this.scatter(level);
    // Feedback only (juice: impact-small + red/white sparks at the side that was hit).
    // dir is the way he is knocked: from the attacker toward the Hero.
    const dir = Math.sign(hit.knockback || 0) ||
      (Number.isFinite(x) ? (x > this.cx ? -1 : 1) : -facing);
    this._emit('hero-hurt', { x: this.cx - dir * this.w / 2, kind: hit.kind, dir });
    return 'landed';
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  // ── Update ────────────────────────────────────
  update(dt, level) {
    this.levelAbilities = level.abilities;
    this._t             += dt;
    this._justLanded     = false;
    this._attackStarted  = false;
    this._stunTime       = Math.max(0, this._stunTime       - dt);
    this._hurtFlash      = Math.max(0, this._hurtFlash      - dt);
    this._hurtWhiteT     = Math.max(0, this._hurtWhiteT     - dt);
    this._absorbFx       = Math.max(0, this._absorbFx       - dt);
    this._dischargeFx    = Math.max(0, this._dischargeFx    - dt);
    this._energyGlowFx   = Math.max(0, this._energyGlowFx   - dt);
    this._attackCooldown = Math.max(0, this._attackCooldown - dt);
    this._attackFx       = Math.max(0, this._attackFx       - dt);
    this._chargeShotFx   = Math.max(0, this._chargeShotFx   - dt);
    this._arcT           = Math.max(0, this._arcT           - dt);
    if (this._shockFx) { this._shockFx.age += dt; if (this._shockFx.age >= SHOCK.FX_TIME) this._shockFx = null; }
    if (this._aimLock) { this._aimLock.age += dt; if (this._aimLock.age >= BOLT_AIM.LOCK_FX) this._aimLock = null; }
    this._pipBankFx      = Math.max(0, this._pipBankFx      - dt);
    this._pipSpendFx     = Math.max(0, this._pipSpendFx     - dt);
    this._pipSurgeT      = Math.max(0, this._pipSurgeT      - dt);
    this._sprintSquash   = Math.max(0, this._sprintSquash   - dt);
    this._landSquash     = Math.max(0, this._landSquash     - dt);
    this._jumpStretch    = Math.max(0, this._jumpStretch    - dt);
    this._turnSquash     = Math.max(0, this._turnSquash     - dt);
    this._duckSquash     = Math.max(0, this._duckSquash     - dt);
    // combat-movement-v2 timers. Harmless while blocking/dashing are never set:
    // the block clocks only feed receiveHit's perfect test when blocking is true.
    this._immuneT        = Math.max(0, this._immuneT        - dt);
    this._dashCd         = Math.max(0, this._dashCd         - dt);
    this._djGrace        = Math.max(0, this._djGrace        - dt);
    this.blockHitT       = Math.max(0, this.blockHitT       - dt);
    this._turnT          = Math.max(0, this._turnT          - dt);
    if (this.blocking) this._blockPressT += dt;
    else               this._blockReleasedT += dt;
    // Decay after-image alphas; fully-faded ghosts are dropped
    for (const img of this._afterImages) img.alpha -= dt * 4;
    this._afterImages = this._afterImages.filter(img => img.alpha > 0);

    this._updateContext(level);       // context first — nearDevice/Enemy known before input
    this._handleMovement(dt, level);
    const movementStartX = this.x;
    this._applyPhysics(dt, level);
    // A dash that ran off a ledge ends on the same frame (Req 4.7), so no
    // airborne frame keeps the 720 px/s dash speed.
    if (this.dashing && !this.grounded) this._dashLeftGround();
    this._updateLanding();
    // Charge only for distance actually traveled, so pushing into a wall is free.
    if (this.chargeSprinting && dt > 0) {
      const fraction = Math.min(1, Math.abs(this.x - movementStartX) /
        (PLAYER_SPEED * CHARGE_SPRINT_MULTIPLIER * dt));
      if (fraction > 0) this.spendEnergy(CHARGE_SPRINT_COST_PER_SECOND * dt * fraction);
    }
    this._updateBodyFeel();
    this._updateAbsorb(dt, level);    // hold E near source  → absorb
    this._updateAttack(dt, level);    // K melee; L charged projectile
    this._updateKnocks(dt, level);    // finisher shock knockbacks in flight
    this._updateBolts(dt, level);     // advance + cull live bolts
    this._updatePipSpend(level);      // Q spends one reserve pip at a gate or switch
    this._updateDischarge(dt, level); // hold SPACE near gate/switch → gradual charge
    this._collectPickups(level);

    // NOTE: there is deliberately NO unconditional reserve-pull here.
    // A previous build called _applyBankReserve() every frame, which
    // fought the bank-on-full rule: absorb would set (bar=0, pips+1) and
    // the reserve would immediately undo it (bar=MAX, pips-1) in the same
    // frame — so pips could never accumulate. The reserve is now pulled
    // only at points of DEMAND (see _pullReserve callers).

    // Sprint after-image capture: drop a ghost every 50ms while at sprint speed
    if (this._sprintRamp > 0.7 || this.dashJumpBoost) {
      this._afterImageTimer += dt;
      if (this._afterImageTimer >= 0.05) {
        this._afterImages.unshift({
          sx: Math.round(this.cx - SPRITE_W / 2),
          sy: Math.round(this.y + this.h - SPRITE_FEET_Y),
          alpha: 0.3
        });
        if (this._afterImages.length > 3) this._afterImages.pop();
        this._afterImageTimer = 0;
      }
    } else {
      this._afterImageTimer = 0;
    }

    // Tick sprite animator — threshold at 20 avoids idle/walk flicker during decel
    const isMoving = Math.abs(this.vx) > 20;
    // runStart (Req 7.3, "starts running from standing still"): on the ground,
    // running (the sprint key with a direction held, so walking never triggers it),
    // moving this frame and not moving last frame, by the same |vx| > 20 test.
    const runStart = isMoving && !this._wasMoving && this.grounded && this.running;
    this._wasMoving = isMoving;
    // landSkid (visual only): this landing frame will start a skid on the next movement
    // step, by _updateSkid's own entry test (sprint speed, run direction released or
    // reversed; left wins when both are held). pickHeroState then shows skid, not land.
    const inDir = Input.heldAny('ArrowLeft', 'KeyA') ? -1 : Input.heldAny('ArrowRight', 'KeyD') ? 1 : 0;
    const landSkid = this._justLanded && this.grounded && !this.ducking && !this.dashing && !(this._stunTime > 0) &&
      Math.abs(this.vx) >= SPRINT_SPEED - SKID.ENTRY_SLACK && inDir !== Math.sign(this.vx);
    // Sprite status (task 6.2). Data flows one way: nothing in this class
    // reads the chosen animation (this._sprites.state) back (Req 7.7).
    this._sprites.update(dt, isMoving, this._facingRight, this.absorbing, this.running, !this.grounded, this.discharging, Math.abs(this.vx), this.vy, this._wallBlocked, {
      dead: this.dead, hurt: this._hurtFlash > 0, stunned: this._stunTime > 0,
      attacking: this._attackFx > 0, projectile: this._attackAnimationProjectile,
      attackStart: this._attackStarted, boltCharging: this._boltCharging,
      move: this._attackFx > 0 && !this._attackAnimationProjectile ? this._attackMove : null,
      dashing: this.dashing, blocking: this.blocking, blockHitT: this.blockHitT,
      skidding: this.skidding, turnT: this._turnT, runStart, landSkid,
      justLanded: this._justLanded, landFall: this._landFall,
      ducking: this.ducking,
      traversal: this._ladder ? (this._ladderDirection > 0 ? 'ladder-down' : 'ladder-up') :
        this._ledgeClimb ? 'ledge-climb' : this._grapple ? 'grapple' : null,
      traversalPaused: (!!this._ladder && this._ladderDirection === 0) || (!!this._grapple && this.vx === 0 && this.vy === 0),
    });
  }

  // ══ CANONICAL ENERGY MODEL (Order 004 authority) ══════════════════
  // A banked pip IS one stored full battery. Five entry points, and only five:
  //
  //   INGEST   giveEnergy(n)      bar fills → hits MAX → +1 pip, bar resets
  //                               to 0 → keeps filling. Returns accepted.
  //   BANK     bankPip()          +1 pip DIRECTLY, bar untouched. Returns bool.
  //                               Added for the chest (CHIEF_RULING_CHEST_PIP_RESERVE).
  //   SPEND    spendEnergy(n)     bar drains → hits 0 → pulls 1 pip → keeps
  //                               draining. Returns actually-spent.
  //   RESERVE  _pullReserve()     internal, DEMAND-DRIVEN only (see ruling 2).
  //   RESTORE  setEnergyState()   validated save/load write. Clamps + warns.
  //
  // NOTHING outside this block may assign to `charge` or `bankedPips`.
  // Every energy-gain path routes through giveEnergy() OR bankPip().
  // Every energy-loss path routes through spendEnergy().
  // Every affordability question routes through `usableEnergy` / canAfford().

  // Total energy the player can actually deliver right now. This is THE
  // authority — HUD prompts and gameplay both read it, so UI can never
  // disagree with what the interaction will actually do.
  get usableEnergy() { return this.charge + this.bankedPips * MAX_CHARGE; }

  canAfford(amount) { return this.usableEnergy >= amount - 1e-9; }

  // How much more energy the player can physically accept.
  get energyHeadroom() {
    return (MAX_CHARGE - this.charge) + (MAX_BANKED_PIPS - this.bankedPips) * MAX_CHARGE;
  }

  // ── INGEST ────────────────────────────────────────────────────────
  // Deposit energy: fill the active bar, and each time the bar tops out
  // convert that full bar into +1 banked pip and reset the bar to 0.
  // Returns the amount ACTUALLY accepted so callers (e.g. a source being
  // drained) can refund what wouldn't fit instead of destroying it.
  //
  // At the pip cap we stop accepting and leave the bar sitting at full —
  // energy is refused, never silently deleted (Chief directive §1).
  giveEnergy(amount) {
    let remain   = Math.max(0, amount);
    let accepted = 0;

    while (remain > 1e-9) {
      const space = MAX_CHARGE - this.charge;

      if (space > 1e-9) {
        // Room in the bar — pour in.
        const take = Math.min(remain, space);
        this.charge += take;
        remain      -= take;
        accepted    += take;
      }

      // Bar topped out? Convert it to a stored battery and start a new bar.
      if (this.charge >= MAX_CHARGE - 1e-9) {
        if (this.bankedPips < MAX_BANKED_PIPS) {
          this.bankedPips++;
          this.charge     = 0;
          this._pipBankFx = 0.5;      // pip rack flashes on bank
        } else {
          // Pip cap reached: hold the bar at full and refuse the rest.
          this.charge = MAX_CHARGE;
          break;
        }
      }
    }
    // AKI_17: fires only on real transfer, never on a refused/zero accept — "no charge
    // gained means no transfer burst" (order text). Covers every giveEnergy() caller:
    // absorb drain, pickups, future sources — one place, same authority block.
    if (accepted > 1e-9) this._energyGlowFx = 0.25;
    return accepted;
  }
  // ── BANK (chest reward) ───────────────────────────────────────────
  // CHIEF RULING 2026-09-18: "id rather the pip drop straight into the reserve
  // without touching the bar." A chest's reward 10 becomes ONE banked pip placed
  // directly in the reserve.
  //
  // Why this is a new AUTHORITY ENTRY POINT and not a bypass: routing 10 through
  // giveEnergy() reaches the same numbers, but visibly fills the bar, crosses
  // MAX_CHARGE, banks, and flushes the bar to 0 — which the player reads as
  // "I gained charge and then lost it." A pip appearing in the reserve reads as
  // "I gained a battery", which is what a chest is. Same block, same rules:
  // nothing outside this authority assigns to `charge` or `bankedPips`.
  //
  // Returns false at MAX_BANKED_PIPS so the CALLER can refuse the interaction
  // rather than destroying the reward. Per Chief's ruling the chest then does not
  // open at all, so the player keeps it and can come back after spending a pip.
  // THE BAR IS NEVER TOUCHED HERE — that invariant is the whole ruling and it is
  // asserted directly in _dev/chest.mjs.
  bankPip() {
    if (this.bankedPips >= MAX_BANKED_PIPS) return false;
    this.bankedPips++;
    this._pipBankFx = 0.5;        // same rack flash as a bar-overflow bank
    this._energyGlowFx = 0.4;     // AKI_17: pip bank is a bigger gain than a bar tick
    return true;
  }

  // ── SPEND-SIDE RESERVE ────────────────────────────────────────────
  // Pull one stored battery into the active bar. Called ONLY when
  // something actually demands energy and the bar is dry, so idle
  // walking never reshuffles the player's reserve.
  //
  // ORDER 004 RULING 2 (Kiro, 2026-09-11): §8's "eager" auto-refill on any
  // tick is REJECTED and the order is amended — pips are pulled on demand at
  // the moment of spend/damage, never on an idle tick. The unconditional
  // every-frame version was the regression fixed in b558d1b: it fought the
  // banking logic so pips could never accumulate. Do not reintroduce it.
  _pullReserve() {
    if (this.charge > 1e-9 || this.bankedPips <= 0) return false;
    this.bankedPips--;
    this.charge      = MAX_CHARGE;
    this._pipSpendFx = 0.45;
    return true;
  }

  // ── SPEND ─────────────────────────────────────────────────────────
  // The exact mirror of giveEnergy(), and the ONE way energy leaves the
  // player (Order 004 §9: drains, damage and future devices must not invent
  // their own arithmetic).
  //
  // Drains the active bar first; when the bar runs dry and a stored battery
  // exists, promotes that pip via _pullReserve() and keeps draining. Returns
  // the amount ACTUALLY spent, which is <= amount when the player simply does
  // not have it. Never produces a negative bar and never fabricates energy.
  //
  // Callers that must know whether the whole cost was met should compare the
  // return value, or ask canAfford() first.
  spendEnergy(amount) {
    let remain = Math.max(0, amount);
    let spent  = 0;

    while (remain > 1e-9) {
      if (this.charge <= 1e-9 && !this._pullReserve()) break;   // truly empty
      const take = Math.min(remain, this.charge);
      this.charge -= take;
      remain      -= take;
      spent       += take;
      if (this.charge < 1e-9) this.charge = 0;                  // kill FP dust
    }
    return spent;
  }

  // ── SPEND ONE WHOLE PIP ───────────────────────────────────────────
  // Withdraw exactly one stored battery (MAX_CHARGE) WITHOUT disturbing the
  // active bar. Used by the F-key shortcut, where a pip is indivisible at the
  // point of insertion (ratified partial-pip policy, ruling 3).
  //
  // Returns MAX_CHARGE when a pip was withdrawn, 0 when none was stored. The
  // caller owns that energy and must deliver it or return it via giveEnergy();
  // it is deliberately NOT left in the bar, so a pip spend can never be
  // mistaken for the bar draining.
  spendPip() {
    if (this.bankedPips <= 0) return 0;
    this.bankedPips--;
    return MAX_CHARGE;
  }

  // ── STATE RESTORE (save/load, checkpoint, level carry) ────────────
  // The only sanctioned way to write charge/bankedPips from outside.
  //
  // Order 004 §13 requires charge state to survive save/load. Round-tripping
  // the numbers was already correct, but nothing validated them: forcing
  // charge=999 / pips=99 produced energyHeadroom = -1929, which poisons every
  // downstream calculation (absorption requests, affordability, HUD widths).
  // Clamp into the legal envelope and warn loudly rather than accept an
  // impossible state.
  //
  // Returns true when the requested state was already legal, false when it had
  // to be corrected — so a caller/test can assert on silent corruption.
  setEnergyState(charge, bankedPips) {
    const rawC = Number(charge);
    const rawP = Number(bankedPips);

    const c = Number.isFinite(rawC) ? Math.min(MAX_CHARGE, Math.max(0, rawC)) : 0;
    // Pips are whole batteries by definition — a fractional pip is nonsense.
    const p = Number.isFinite(rawP)
      ? Math.min(MAX_BANKED_PIPS, Math.max(0, Math.floor(rawP)))
      : 0;

    const clean = (c === rawC) && (p === rawP);
    if (!clean) {
      console.warn(
        `[energy] restored state out of range — clamped charge ${rawC}->${c}, ` +
        `pips ${rawP}->${p} (MAX_CHARGE=${MAX_CHARGE}, MAX_BANKED_PIPS=${MAX_BANKED_PIPS})`
      );
    }

    this.charge     = c;
    this.bankedPips = p;
    return clean;
  }

  // ── Movement & jump ──────────────────────────
  _handleMovement(dt, level) {
    this.chargeSprinting = false;
    // A skid only survives a frame that reaches _updateSkid: every early return
    // below (stun, ledge climb, grapple, block, dash, ladder) ends it.
    const wasSkidding = this.skidding;
    this.skidding = false;
    // Stunned: bleed off velocity, ignore all input
    if (this._stunTime > 0) {
      this._ladder = null;
      this._ladderDirection = 0;
      this._ledgeClimb = null;
      this._grapple = null;
      this.vx *= 0.8;
      if (Math.abs(this.vx) < 5) this.vx = 0;
      this.running = false;
      this._endBlock();
      this._endDash();
      this._endDashJump();
      return;
    }
    if (this._ledgeClimb) { this._endBlock(); this._endDash(); this._endDashJump(); this.vx = this.vy = 0; this.running = false; return; }
    if (!Input.held('KeyG')) this._grapple = null;
    if (Input.pressed('KeyG')) {
      const candidates = (level.grappleAnchors || []).filter(a => a.y < this.cy - 20 &&
        Math.hypot(a.x - this.cx, a.y - this.cy) <= 240 && this._ropeClear(level, a));
      candidates.sort((a, b) => Math.hypot(a.x - this.cx, a.y - this.cy) - Math.hypot(b.x - this.cx, b.y - this.cy));
      this._grapple = candidates[0] || null;
    }
    if (this._grapple) {
      this._endBlock();
      this._endDash();
      this._endDashJump();
      this._ladder = null; this._ladderDirection = 0;
      this.running = false; this.grounded = false; this._coyote = 0; this._jumpBuf = 0;
      return;
    }
    // Block (hold I) returns before the dash, ladder, jump and run code.
    if (this._updateBlock(level)) return;
    // Dash (J) returns before the ladder, duck, jump and run code while it
    // runs. A jump press ends it and falls through to the jump code with
    // dashClamp set, so the take-off keeps |vx| <= SPRINT_SPEED.
    const dash = this._updateDash(dt, level);
    if (dash === true) return;
    const dashClamp = dash === 'clamp';
    const left  = Input.heldAny('ArrowLeft',  'KeyA');
    const right = Input.heldAny('ArrowRight', 'KeyD');
    const up = Input.heldAny('ArrowUp', 'KeyW', 'PadClimbUp', 'PadJump');
    const down = Input.heldAny('ArrowDown', 'KeyS');
    const ladder = (level.ladders || []).find(l =>
      this.cx >= l.x && this.cx <= l.x + l.w &&
      this.y + this.h >= l.y - 8 && this.y <= l.y + l.h);
    const feet = this.y + this.h;
    const canEnter = ladder && ((up && feet > ladder.y + 1) ||
      (down && feet < ladder.y + ladder.h - 1) || this._ladder === ladder);
    const centeredX = ladder ? ladder.x + (ladder.w - this.w) / 2 : this.x;
    let shaftClear = true;
    for (const object of [...level.gates.filter(g => !g.open), ...level.crates]) {
      if (centeredX < object.x + object.w && centeredX + this.w > object.x &&
          this.y < object.y + object.h && feet > object.y) shaftClear = false;
    }
    for (let ty = Math.floor(this.y / TILE); ty <= Math.floor((feet - 1) / TILE); ty++) {
      for (let tx = Math.floor(centeredX / TILE); tx <= Math.floor((centeredX + this.w - 1) / TILE); tx++) {
        if (level.solidAt(tx, ty)) shaftClear = false;
      }
    }
    if (canEnter && shaftClear && !(left || right)) {
      this._standIfClear(level);
      this._endDashJump();
      this._ladder = ladder;
      this._ladderDirection = up ? -1 : down ? 1 : 0;
      this.x = ladder.x + (ladder.w - this.w) / 2;
      this.vx = 0;
      this.vy = this._ladderDirection * 105;
      this.grounded = false;
      this.running = false;
      this._coyote = 0;
      this._jumpBuf = 0;
      return;
    }
    if (this._ladder && (left || right) && Input.pressedAny('ArrowUp', 'KeyW', 'PadJump')) {
      this.vy = JUMP_FORCE;
      this._emit('hero-takeoff', { x: this.cx, y: this.y + this.h, from: 'ladder', charge: false });
    }
    this._ladder = null;
    this._ladderDirection = 0;
    // Jump: Up / W only. SPACE is the charge button, K is attack.
    const jump = Input.pressedAny('ArrowUp', 'KeyW', 'PadJump');
    const dropping = down && jump && this.grounded && this._onOneWay(level);
    if (dropping) {
      this._dropTimer = 0.25;
      this.vy = Math.max(this.vy, 60);
      this.grounded = false;
      this._coyote = 0;
      this._jumpBuf = 0;
    }
    if (down && !dropping && (this.grounded || this.ducking)) this._duck();
    else if (!down) this._standIfClear(level);

    // Skid (Req 6): sets vx itself while it runs, so the run input is skipped.
    const skidNow = this._updateSkid(dt, level, left, right, wasSkidding);

    // One sprint button (tester notes 12-27): Shift (F still works). With charge
    // he charge sprints (150 px/s, spends charge) and a jump is a charge jump;
    // with none left it is the plain sprint ramp to 127.5 px/s and a plain jump.
    const charged    = Input.heldAny('ShiftLeft', 'ShiftRight', 'KeyF');
    const wasRampedUp = this._sprintRamp > 0.6;
    // Charging a bolt (hold L) roots him to a slow walk: no run, no charge sprint.
    this.chargeSprinting = !this._boltCharging && !this.ducking && !skidNow && charged && (left !== right) &&
      this.canAfford(CHARGE_SPRINT_COST_PER_SECOND * dt);
    this.running      = !this._boltCharging && !this.ducking && !skidNow && charged && (left || right);

    // Smooth acceleration: reaches full sprint in ~0.14s, slides out in ~0.25s
    const rampTarget = this.running ? 1 : 0;
    const rampRate   = this.running ? 7 : 4;
    this._sprintRamp += (rampTarget - this._sprintRamp) * rampRate * dt;
    this._sprintRamp  = Math.max(0, Math.min(1, this._sprintRamp));

    // Squash kick at the moment sprint engages (grounded only — no squash mid-air)
    if (!wasRampedUp && this._sprintRamp > 0.6 && this.grounded) {
      this._sprintSquash = 0.14;
    }

    let speed = PLAYER_SPEED * (this.chargeSprinting ? CHARGE_SPRINT_MULTIPLIER :
      1 + (RUN_MULTIPLIER - 1) * this._sprintRamp);
    if (this._boltCharging) speed = PLAYER_SPEED * BOLT_CHARGE.WALK;

    const vxIn = this.vx;   // last frame's resolved vx: 0 mid dash jump = hit a wall
    if (this.ducking) { this.vx *= 0.75; if (Math.abs(this.vx) < 5) this.vx = 0; }
    else if (skidNow) { /* _updateSkid set vx (and facing at the end) */ }
    else if (left)  { this.vx = -speed; this._facingRight = false; }
    else if (right) { this.vx =  speed; this._facingRight = true; }
    // Ground friction only — preserve horizontal momentum through jump arcs
    else if (this.grounded) { this.vx *= 0.75; if (Math.abs(this.vx) < 5) this.vx = 0; }
    // Jump pressed mid-dash (Req 4.8): this frame never charge sprints and
    // leaves at no more than Sprint speed, plain jump or charge jump alike.
    if (dashClamp) {
      this.chargeSprinting = false;
      this.vx = Math.max(-SPRINT_SPEED, Math.min(SPRINT_SPEED, this.vx));
    }
    if (this._djCarry > 0) this._steerDashJump(dt, left, right, vxIn);

    if (jump && !down && !this.ducking) this._jumpBuf = JUMP_BUFFER;
    this._jumpBuf = Math.max(0, this._jumpBuf - dt);

    if (this._jumpBuf > 0 && (this.grounded || this._coyote > 0)) {
      const chargeJump = charged && this.canAfford(CHARGE_JUMP_COST);
      if (chargeJump) {
        this.spendEnergy(CHARGE_JUMP_COST);
        this.chargeJumpCount++;
      }
      this.vy        = chargeJump ? CHARGE_JUMP_FORCE : JUMP_FORCE;
      this.grounded  = false;
      this._coyote   = 0;
      this._jumpBuf  = 0;
      // A jump ends a skid; vx keeps the skid speed (<= the entry speed, so
      // <= 150 and the air clamp holds).
      this.skidding  = false;
      const dashJump = this._djGrace > 0;
      if (dashJump) {
        this._djDir   = this._djGraceDir;
        this._djCarry = DASH_JUMP.SPEED;
        this._djT     = 0;
        this._djGrace = 0;
        this.vx = this._djDir * DASH_JUMP.SPEED;
        this._facingRight = this._djDir > 0;
        this._emit('hero-dash-jump', { x: this.cx, y: this.y + this.h, dir: this._djDir, charge: chargeJump });
      }
      // Take-off sparks at the feet (Req 7.1); juice drains it (task 8.1).
      this._emit('hero-takeoff', { x: this.cx, y: this.y + this.h, from: dashJump ? 'dash' : 'ground', charge: chargeJump });
    }
  }

  // ── Block (hold I), spec combat-movement-v2 Req 2, 3.2 ──────────────
  // Block while I is held, the Hero stands on ground, the level allows it
  // and he is not dashing. Returns true while blocking, so _handleMovement
  // skips the dash, ladder, jump and run code. Rules:
  //  • Block stands a ducking Hero up; under a low ceiling (cannot stand)
  //    there is no block. Block wins over duck while both keys are held.
  //  • Entering Block plants the feet (vx = 0), so Block never carries a run.
  //  • A direction key only turns him. The block push set by receiveHit is
  //    moved at full speed on its first frame and then decays with the old
  //    ground friction (vx *= 0.75 per frame), so it shows as a short slide.
  //  • Perfect is only possible from a fresh I press made at least
  //    REPRESS_LOCK after the block last ended. Landing with I already held,
  //    or re-blocking after a stun with I held, starts a Block that cannot be
  //    perfect.
  _updateBlock(level) {
    const want = Input.held('KeyI') && this.grounded && !this.dashing &&
      level.abilities?.block !== false && this._standIfClear(level);
    if (!want) { this._endBlock(); return false; }
    if (!this.blocking) {
      this.blocking        = true;
      this._blockPressT    = 0;
      this._blockPerfectOk = Input.pressed('KeyI') &&
        this._blockReleasedT >= BLOCK.REPRESS_LOCK - 1e-9;
      this.vx = 0;
      this._blockVxLeft = 0;
    }
    const left  = Input.heldAny('ArrowLeft',  'KeyA');
    const right = Input.heldAny('ArrowRight', 'KeyD');
    if (left !== right) this._facingRight = right;
    // vx changed since last frame → receiveHit just pushed: keep it one frame.
    if (this.vx === this._blockVxLeft) {
      this.vx *= 0.75;
      if (Math.abs(this.vx) < 5) this.vx = 0;
    }
    this._blockVxLeft = this.vx;
    this.running = false;
    this.chargeSprinting = false;
    this._sprintRamp = 0;
    this._ladder = null;
    this._ladderDirection = 0;
    this._jumpBuf = 0;
    return true;
  }

  // Leave Block (key released, airborne, stunned, traversal). Starts the
  // re-press lock clock that update() advances (Req 3.2).
  _endBlock() {
    if (!this.blocking) return;
    this.blocking = false;
    this._blockReleasedT = 0;
  }

  // ── Dash (J), spec combat-movement-v2 Req 4 ─────────────────────────
  // Called after the block code. Returns:
  //   true     dash running (or ended on its timer) this frame: skip the
  //            ladder, duck, jump and run code
  //   'clamp'  jump pressed mid-dash: the dash ended, run the normal code and
  //            clamp |vx| to SPRINT_SPEED before the jump code (Req 4.8)
  //   false    no dash: run the normal code
  // Rules and decisions:
  //  • Start on a J press while grounded, cooldown 0, abilities.dash on, not
  //    blocking (the block code already returned), not stunned (the stun code
  //    already returned), not ducking (a crouch under a low roof must not
  //    stand up) and not on a ladder or grapple. Direction: the held direction
  //    key (one side only), or else the facing (Req 4.1, 4.2).
  //  • vx is forced to ±720 every frame. The dash ends when _dashT reaches
  //    0.18 s; vx then drops to Sprint speed if the dash direction key is still
  //    held, else to walk speed, and the normal friction code takes over on the
  //    next frame. At 60 fps that is 11 frames × 12 px = 132 px.
  //  • A wall, closed gate or crate zeroes vx in _resolveX; the timer keeps
  //    running and the cooldown still applies. A dash stopped on its last
  //    frame ends with vx 0 (no exit speed). A dash does not push crates: it
  //    stops flush against them (all-or-nothing crate moves are only safe at
  //    walking deltas of a few px per frame).
  //  • Leaving the ground ends the dash on the same frame (see update() and
  //    _dashLeftGround): |vx| is clamped to SPRINT_SPEED and coyote time is
  //    cleared, so a jump can only start from a position that has floor under
  //    it, the same as today (Req 4.7, 5).
  //  • Down is ignored while dashing. The sprint ramp is frozen (neither
  //    raised nor dropped) and no sprint squash fires, so a dash from a walk
  //    does not leave sprint after-images behind; chargeSprinting stays false,
  //    so the dash costs no charge (Req 4.13).
  _updateDash(dt, level) {
    const left  = Input.heldAny('ArrowLeft',  'KeyA');
    const right = Input.heldAny('ArrowRight', 'KeyD');
    if (!this.dashing) {
      if (!Input.pressed('KeyJ') || !this.grounded || this._dashCd > 0 ||
          level.abilities?.dash === false || this.blocking || this._stunTime > 0 ||
          this.ducking || this._ladder || this._grapple || this._ledgeClimb) return false;
      const dir = left !== right ? (right ? 1 : -1) : (this._facingRight ? 1 : -1);
      this.dashing  = true;
      this._dashT   = 0;
      this._dashDir = dir;
      this._dashCd  = DASH.COOLDOWN;
      this._immuneT = DASH.TIME + DASH.IMMUNE_TAIL;
      this._facingRight = dir > 0;
      this.vx = dir * DASH.SPEED;
      this.running = false;
      this._jumpBuf = 0;
      this._emit('hero-dash', { dir });
      return true;
    }
    const dir = this._dashDir;
    if (!this.grounded) { this._dashLeftGround(); return false; }
    if (Input.pressedAny('ArrowUp', 'KeyW', 'PadJump')) {
      // Dash jump: the jump code below turns this jump into one (_djGrace).
      this._endDash();
      this._djGrace = DASH_JUMP.GRACE; this._djGraceDir = dir;
      this.vx = Math.max(-SPRINT_SPEED, Math.min(SPRINT_SPEED, this.vx));
      return 'clamp';
    }
    this._dashT += dt;
    this.running = false;
    this._jumpBuf = 0;
    if (this._dashT >= DASH.TIME - 1e-9) {
      const stillHeld = dir > 0 ? right : left;
      // vx is 0 here only when a wall, gate or crate stopped last frame's
      // move: the dash then ends standing, so the exit speed never nudges a
      // crate it was not allowed to push.
      const stopped = this.vx === 0;
      this._endDash();
      this.vx = stopped ? 0 : dir * (stillHeld ? SPRINT_SPEED : PLAYER_SPEED);
      // A jump just after the dash still counts as a dash jump (late press).
      if (!stopped) { this._djGrace = DASH_JUMP.GRACE; this._djGraceDir = dir; }
      return true;
    }
    this.vx = dir * DASH.SPEED;
    return true;
  }

  // The dash left the ground (ran off a ledge): end it and keep at most Sprint
  // speed. The coyote window stays, and a jump in it is a dash jump, so a dash
  // off a ledge can be jumped out of like a dash on the floor.
  _dashLeftGround() {
    const dir = this._dashDir;
    this._endDash();
    this.vx = Math.max(-SPRINT_SPEED, Math.min(SPRINT_SPEED, this.vx));
    this._djGrace = Math.max(DASH_JUMP.GRACE, this._coyote); this._djGraceDir = dir;
  }

  // Dash jump carry, once per airborne frame after the run input. Holds the
  // carry speed the dash jump's way (a held same-way key or no key keeps it),
  // eases it to TOP_GROUND_SPEED and then keeps that run momentum to the
  // landing (so a walk key does not drop him to 75 px/s mid-air). Ends on
  // landing (|vx| back under the ground cap), a reverse key (that frame's
  // normal steering stands) or a wall (last frame's resolved vx was 0).
  _steerDashJump(dt, left, right, vxIn) {
    const dir = this._djDir;
    const reverse = dir > 0 ? (left && !right) : (right && !left);
    if (this.grounded || reverse || vxIn === 0) {
      if (this.grounded) this.vx = Math.max(-TOP_GROUND_SPEED, Math.min(TOP_GROUND_SPEED, this.vx));
      this._endDashJump();
      return;
    }
    this._djT += dt;
    const k = Math.min(1, Math.max(0, (this._djT - DASH_JUMP.HOLD) / DASH_JUMP.DECAY));
    const v = DASH_JUMP.SPEED + (TOP_GROUND_SPEED - DASH_JUMP.SPEED) * k;
    this._djCarry = v;
    this.vx = dir * v;
  }

  _endDashJump() { this._djCarry = 0; this._djT = 0; }

  get dashJumping() { return this._djCarry > 0; }
  // Still above run speed (the trail and after-images show while it is).
  get dashJumpBoost() { return this._djCarry > TOP_GROUND_SPEED; }

  // End a dash without touching vx (stun, ledge-climb, grapple, jump, timer).
  _endDash() {
    this.dashing = false;
    this._dashT  = 0;
  }

  // ── Skid, spec combat-movement-v2 Req 6 ─────────────────────────────
  // Called by _handleMovement after the ladder, drop and duck code, before
  // the sprint ramp and run input. Returns true when this frame is a skid
  // frame (vx already set here; the run input is skipped). Rules:
  //  • Entry: grounded, not ducking (the dash code already returned), |vx| >=
  //    SPRINT_SPEED - SKID.ENTRY_SLACK (126.5; see constants.js) and the run
  //    input is none or opposite to vx. "Run input" uses the run code's
  //    precedence (left wins when both are held). Charge sprint (150) skids.
  //    Below the threshold the old vx *= 0.75 stop runs, unchanged (Req 6.6).
  //  • Braking: a = v0² / (2 × SKID.DISTANCE), so every skid covers ~24 px
  //    (22.0-22.5 px at 60 fps) in 0.32-0.38 s. It ends with vx = 0 when vx
  //    would flip sign or fall below 5 px/s.
  //  • Edge rule: if the centre after this frame's move would not be over
  //    standing floor at feet level (a solid or one-way tile top, a crate, a
  //    closed gate or a moving platform), vx = 0 and the skid ends where he is.
  //  • Pressing the skid's own direction again ends it and runs on that frame.
  //    Ducking, jumping, dashing, blocking, a stun or leaving the ground end it.
  //  • Reversal: facing stays the slide direction until the skid ends; then,
  //    if the opposite key is held, facing flips and _turnT = SKID.TURN_TIME
  //    (visual only). The next frame's normal input runs the other way.
  //  • A hero-skid { x: heel behind him, y: feet, dir } event on entry and
  //    every SKID.SPARK_EVERY s after (one per frame at most).
  //  • While skidding: no sprint, no charge sprint (no energy spent), so the
  //    sprint ramp decays as it does after a release.
  _updateSkid(dt, level, left, right, wasSkidding) {
    if (!this.grounded || this.ducking) return false;
    const input = left ? -1 : right ? 1 : 0;
    let dir;
    if (wasSkidding) {
      dir = this._skidDir;
      if (input === dir) return false;
    } else {
      dir = Math.sign(this.vx);
      if (Math.abs(this.vx) < SPRINT_SPEED - SKID.ENTRY_SLACK || input === dir) return false;
      this._skidDir    = dir;
      this._skidDecel  = this.vx * this.vx / (2 * SKID.DISTANCE);
      this._skidSparkT = SKID.SPARK_EVERY;   // first spark on the entry frame
    }
    const vx = this.vx - dir * this._skidDecel * dt;
    const done = Math.sign(vx) !== dir || Math.abs(vx) < 5 ||
      !this._standingFloorUnder(level, this.cx + vx * dt);
    if (done) {
      this.vx = 0;
      if (input === -dir) { this._facingRight = input > 0; this._turnT = SKID.TURN_TIME; }
      return true;
    }
    this.vx = vx;
    this.skidding = true;
    this._skidSparkT += wasSkidding ? dt : 0;
    if (this._skidSparkT >= SKID.SPARK_EVERY - 1e-9) {
      this._skidSparkT = Math.min(this._skidSparkT - SKID.SPARK_EVERY, SKID.SPARK_EVERY);
      this._emit('hero-skid', { x: this.cx - dir * this.w / 2, y: this.y + this.h, dir });
    }
    return true;
  }

  // Standing floor under x = px at the Hero's feet: a solid or one-way tile
  // whose top is within 2 px of the feet, or a crate, closed gate or moving
  // platform top there. Used by the skid edge rule.
  _standingFloorUnder(level, px) {
    const feet = this.y + this.h;
    const row = Math.floor((feet + 1) / TILE);
    if (Math.abs(row * TILE - feet) <= 2 &&
        tileSupportsStanding(level.tileAt(Math.floor(px / TILE), row))) return true;
    const top = o => px >= o.x && px <= o.x + o.w && Math.abs(o.y - feet) <= 2;
    const onStair = (level.stairs || []).some(s => px >= s.x && px <= s.x + s.w &&
      Math.abs(stairSurfaceY(s, px) - feet) <= 2 + Math.abs(px - (this.x + this.w / 2)) * s.h / s.w);
    if (onStair) return true;
    return (level.crates || []).some(top) ||
      (level.gates || []).some(g => !g.open && top(g)) ||
      (level.platforms || []).some(top);
  }

  _onOneWay(level) {
    const feet = this.y + this.h;
    const row = Math.round(feet / TILE);
    if (Math.abs(feet - row * TILE) > 2) return false;
    for (let tx = Math.floor(this.x / TILE); tx <= Math.floor((this.x + this.w - 1) / TILE); tx++)
      if (level.tileAt(tx, row) === 2) return true;
    return false;
  }

  // Watches state edges once per frame and arms the body-feel timers.
  _updateBodyFeel() {
    if (!this.grounded) this._fxPeakVy = Math.max(this._fxPeakVy, this.vy || 0);
    if (this.grounded && !this._fxPrevGround) {
      const v = this._fxPeakVy;
      if (v > 160) { this._landSquash = 0.16; this._landAmt = Math.min(0.22, 0.06 + (v - 160) / 3000); }
      this._fxPeakVy = 0;
    }
    if (!this.grounded && this._fxPrevGround && (this.vy || 0) < -150) this._jumpStretch = 0.18;
    if (this._facingRight !== this._fxPrevFacing && this.grounded && Math.abs(this.vx) > 20) this._turnSquash = 0.12;
    if (this.ducking && !this._fxPrevDuck) this._duckSquash = 0.14;
    this._fxPrevGround = this.grounded;
    this._fxPrevFacing = this._facingRight;
    this._fxPrevDuck   = this.ducking;
  }

  // Combined body scale [sx, sy] about the feet, plus a run lean in radians.
  bodyFeel() {
    let bx = 1, by = 1;
    if (this._landSquash > 0) {
      const k = Math.sin((this._landSquash / 0.16) * Math.PI);
      bx += this._landAmt * k; by -= this._landAmt * 0.8 * k;
    }
    if (this._jumpStretch > 0) {
      const k = Math.sin((this._jumpStretch / 0.18) * Math.PI);
      bx -= 0.08 * k; by += 0.12 * k;
    }
    if (!this.grounded && this._jumpStretch <= 0) {
      // Airborne: a touch tall while rising fast, a touch wide at the apex.
      const vy = this.vy || 0;
      const s = Math.max(-0.05, Math.min(0.06, -vy / 9000));
      bx -= s * 0.6; by += s;
    }
    if (this._turnSquash > 0) {
      const k = Math.sin((this._turnSquash / 0.12) * Math.PI);
      bx -= 0.12 * k; by += 0.03 * k;
    }
    if (this._duckSquash > 0) {
      const k = Math.sin((this._duckSquash / 0.14) * Math.PI);
      bx += 0.10 * k; by -= 0.10 * k;
    }
    let lean = 0;
    if (this.grounded && !this.ducking) {
      const sp = Math.abs(this.vx);
      if (sp > 40) lean = Math.min(0.07, sp / 4000) * (this._facingRight ? 1 : -1);
    }
    return [bx, by, lean];
  }

  _duck() {
    if (this.ducking) return;
    this.y += this.h - PLAYER_DUCK_H;
    this.h = PLAYER_DUCK_H;
    this.ducking = true;
  }

  _standIfClear(level) {
    if (!this.ducking) return true;
    const y = this.y - (PLAYER_H - this.h);
    if (!this._bodyClearAt(level, this.x, y, PLAYER_H)) return false;
    this.y = y;
    this.h = PLAYER_H;
    this.ducking = false;
    return true;
  }

  // ── Physics + AABB tilemap collision ─────────
  // Air speed clamp (spec combat-movement-v2 Req 4.7, 5.3): while airborne in
  // free physics, |vx| <= TOP_GROUND_SPEED (150, today's charge-sprint speed).
  // Applied before the horizontal move and again after collision, so neither
  // the distance moved on an airborne frame nor the end-of-frame vx exceeds it.
  // A no-op on today's play: walk/sprint/charge-sprint air steering is capped
  // at 150 already (recorded baseline _dev/fixtures/cmv2_motion_baseline.json).
  // Not clamped, by decision:
  //  • ledge climb, grapple pull and ladder: they return before free physics.
  //    The grapple pull runs up to 180 px/s but only toward a fixed anchor, so
  //    it cannot widen a jump; no shipped level places a grapple anchor. Its
  //    carry after release IS clamped (that frame is free physics).
  //  • a stun (_stunTime > 0): enemy knockback (±260/300/420 px/s, then
  //    vx *= 0.8 per frame) stays exactly as today, so a landed hit still
  //    equals the old stun + scatter (Req 1.4). Input is frozen while stunned,
  //    so the player cannot steer this speed into a longer jump.
  _clampAirVx() {
    if (this.grounded || this._stunTime > 0) return;
    // A dash jump lifts the cap to its carry (DASH_JUMP) until it ends.
    const cap = Math.max(TOP_GROUND_SPEED, this._djCarry || 0);
    if (this.vx >  cap) this.vx =  cap;
    if (this.vx < -cap) this.vx = -cap;
  }

  // Landing edge, once per frame after physics (Req 7.2). On the frame
  // grounded turns true: _justLanded (one frame), _landFall = the fall speed
  // the last move used, the air strike is given back, and above 120 px/s a
  // hero-land { fallSpeed } event is pushed at the feet. Ledge-climb and
  // ladder-top arrivals land with fallSpeed 0 (no event). The walking
  // floor-press (vy capped at 60 while grounded) never counts: grounded is
  // already true on the previous frame.
  _updateLanding() {
    if (this.grounded && !this._groundedPrev) {
      const fallSpeed = Math.max(0, this._fallVy);
      this._justLanded = true;
      this._landFall = fallSpeed;
      this._airStrikeUsed = false;
      if (fallSpeed > LAND_EVENT_SPEED)
        this._emit('hero-land', { x: this.cx, y: this.y + this.h, fallSpeed });
    }
    this._groundedPrev = this.grounded;
  }

  _applyPhysics(dt, level) {
    this._fallVy = 0;
    if (this._ledgeClimb) {
      const climb = this._ledgeClimb;
      climb.time += dt;
      const progress = Math.min(1, climb.time / 0.8);
      const y = climb.fromY + (climb.y - climb.fromY) * Math.min(1, progress / 0.7);
      const x = climb.fromX + (climb.x - climb.fromX) * Math.max(0, (progress - 0.7) / 0.3);
      if (!this._bodyClearAt(level, x, y)) { this._ledgeClimb = null; return; }
      this.x = x; this.y = y;
      if (progress === 1) { this._ledgeClimb = null; this.grounded = true; }
      return;
    }
    if (this._grapple) {
      const anchor = this._grapple;
      if (!this._ropeClear(level, anchor)) { this._grapple = null; return; }
      const dx = anchor.x - this.cx, dy = anchor.y - this.cy;
      const distance = Math.hypot(dx, dy);
      const speed = Math.min(180, Math.max(0, (distance - 24) / dt));
      this.vx = distance ? dx / distance * speed : 0;
      this.vy = distance ? dy / distance * speed : 0;
      this.x += this.vx * dt; this._resolveX(level);
      const previousFeet = this.y + this.h, intendedY = this.vy;
      this.y += this.vy * dt; this._resolveY(level, previousFeet, false);
      this._resolveCrates(level, previousFeet);
      if (this._wallBlocked || (intendedY !== 0 && this.vy === 0)) this._grapple = null;
      return;
    }
    if (this._ladder) {
      const ladder = this._ladder;
      const previousFeet = this.y + this.h;
      this.y = Math.max(ladder.y - this.h,
        Math.min(ladder.y + ladder.h - this.h, this.y + this.vy * dt));
      // Ladders pass through one-way landings, but never solid terrain or gates.
      const intendedVelocity = this.vy;
      this._resolveY(level, previousFeet, true);
      this._resolveCrates(level, previousFeet);
      if (intendedVelocity !== 0 && this.vy === 0) {
        this._ladder = null;
        this._ladderDirection = 0;
        return;
      }
      if ((this._ladderDirection < 0 && this.y <= ladder.y - this.h) ||
          (this._ladderDirection > 0 && this.y + this.h >= ladder.y + ladder.h)) {
        this._ladder = null;
        this._ladderDirection = 0;
        this.vy = 0;
        // Standing requires an actual supporting roof, not the ladder endpoint.
        this.grounded = false;
        const row = Math.floor((this.y + this.h) / TILE);
        for (let tx = Math.floor(this.x / TILE); tx <= Math.floor((this.x + this.w - 1) / TILE); tx++) {
          if (tileAllowsLanding(level.tileAt(tx, row), this.y + this.h, row * TILE)) this.grounded = true;
        }
      }
      return;
    }
    this.vy += GRAVITY * dt;
    this.vy = Math.min(this.vy, 700); // terminal velocity
    this._fallVy = this.vy;           // impact speed if this move lands (Req 7.2)
    this._clampAirVx();

    const wasGrounded = this.grounded;
    this.grounded = false;

    // Floor-press: when grounded, _resolveY must fire every frame so snapping stays active.
    // Without this, y+h lands exactly on a tile boundary — the tBot-1 check misses the
    // floor tile and gravity accumulates for 3-4 frames before snapping back, causing vibration.
    if (wasGrounded && this.vy > 60) this.vy = 60;

    // Drop-through one-way platforms: press Down/S while grounded to open a 0.25s window.
    // A small downward nudge gets the player moving before the window closes.
    // Drop window starts only from Down+jump on a one-way tile.
    this._dropTimer = Math.max(0, this._dropTimer - dt);
    const dropDown  = this._dropTimer > 0;

    // ── Horizontal ──
    // A dash moves 12 px per 1/60 s frame and up to 36 px at main.js's 0.05 s
    // dt cap, more than one 32 px tile, so it is sub-stepped in moves of at
    // most 8 px (under the 20 px body and any tile or gate width). Every other
    // move keeps the single step it had before.
    const hSteps = this.dashing ? Math.max(1, Math.ceil(Math.abs(this.vx * dt) / 8)) : 1;
    const prevX = this.x;
    for (let i = 0; i < hSteps; i++) {
      this.x += this.vx * dt / hSteps;
      this._resolveX(level);
      if (this.vx === 0) break;
    }

    // ── Vertical ──
    const prevBottom = this.y + this.h;
    this.y += this.vy * dt;
    this._resolveY(level, prevBottom, dropDown);
    this._resolveStairs(level, prevX, prevBottom, wasGrounded, dropDown);
    this._resolvePlatforms(level, prevBottom, dt);
    this._resolveCrates(level, prevBottom);   // crates are solid — land on top (D7)
    this._tryLedgeClimb(level);

    // Clamp to canvas bounds — ceiling at y=0 prevents jumping above all barriers
    if (this.x < 0) { this.x = 0; this.vx = 0; }
    if (this.x + this.w > level.pxW) { this.x = level.pxW - this.w; this.vx = 0; }
    if (this.y < 0) { this.y = 0; this.vy = 0; } // hard ceiling — no escaping over walls
    this._clampAirVx();

    // Coyote
    if (wasGrounded && !this.grounded) {
      this._coyote = COYOTE_TIME;
    } else {
      this._coyote = Math.max(0, this._coyote - dt);
    }
  }

  _bodyClearAt(level, x, y, h = this.h) {
    if (x < 0 || y < 0 || x + this.w > level.pxW || y + h > level.pxH) return false;
    for (let ty = Math.floor(y / TILE); ty <= Math.floor((y + h - 0.01) / TILE); ty++)
      for (let tx = Math.floor(x / TILE); tx <= Math.floor((x + this.w - 0.01) / TILE); tx++)
        if (level.solidAt(tx, ty)) return false;
    return ![...level.gates.filter(g => !g.open && !g.isExit), ...level.crates].some(o =>
      x < o.x + o.w && x + this.w > o.x && y < o.y + o.h && y + h > o.y);
  }

  _ropeClear(level, anchor) {
    const steps = Math.ceil(Math.hypot(anchor.x - this.cx, anchor.y - this.cy) / 4);
    for (let i = 1; i <= steps; i++) {
      const x = this.cx + (anchor.x - this.cx) * i / steps;
      const y = this.cy + (anchor.y - this.cy) * i / steps;
      if (level.solidAt(Math.floor(x / TILE), Math.floor(y / TILE))) return false;
      if (level.gates.some(g => !g.open && !g.isExit && g.blocks(x, y, 1, 1))) return false;
    }
    return true;
  }

  _tryLedgeClimb(level) {
    if (this.grounded || !this._wallBlocked || !Input.heldAny('ArrowUp', 'KeyW', 'PadJump') ||
        !Input.heldAny('ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD')) return;
    const tx = Math.floor((this._facingRight ? this.x + this.w + 0.01 : this.x - 0.01) / TILE);
    const feet = this.y + this.h;
    for (let ty = Math.floor(this.y / TILE) - 1; ty <= Math.floor(feet / TILE); ty++) {
      const top = ty * TILE;
      if (!level.solidAt(tx, ty) || feet - top < 6 || feet - top > 48) continue;
      const x = this._facingRight ? tx * TILE + 2 : (tx + 1) * TILE - this.w - 2;
      const y = top - this.h;
      if (!this._bodyClearAt(level, x, y) || !this._bodyClearAt(level, this.x, y)) continue;
      this._ledgeClimb = { fromX: this.x, fromY: this.y, x, y, time: 0 };
      this.vx = this.vy = 0; this.running = false; this._jumpBuf = 0; this._coyote = 0;
      break;
    }
  }

  _resolveX(level) {
    this._wallBlocked = false;  // reset each frame
    const tTop      = Math.floor(this.y / TILE);
    const tBot      = Math.floor((this.y + this.h - 1) / TILE);
    const groundRow = tBot + 1;  // tile row the player is standing on
    if (this.vx > 0) {
      const tRight = Math.floor((this.x + this.w - 1) / TILE);
      for (let ty = tTop; ty <= tBot; ty++) {
        if (level.tileBlocksX(tRight, ty, groundRow)) {
          // Corner-hop assist: jumping up, only the bottom tile blocks, ledge
          // above is clear, and feet are within 6px of the surface. Snap onto
          // the ledge so the player can hop over corners naturally.
          const tileTopY  = ty * TILE;
          const feetBelow = (this.y + this.h) - tileTopY;
          if (this.vy < 0 && ty === tBot && feetBelow > 0 && feetBelow <= 6 &&
              ty > 0 && !level.solidAt(tRight, ty - 1)) {
            this.y        = tileTopY - this.h;
            this.vy       = 0;
            this.grounded = true;
            // vx preserved — player steps onto the ledge
          } else {
            this.x        = tRight * TILE - this.w;
            this.vx       = 0;
            this._wallBlocked = true;
          }
          break;
        }
      }
    } else if (this.vx < 0) {
      const tLeft = Math.floor(this.x / TILE);
      for (let ty = tTop; ty <= tBot; ty++) {
        if (level.tileBlocksX(tLeft, ty, groundRow)) {
          const tileTopY  = ty * TILE;
          const feetBelow = (this.y + this.h) - tileTopY;
          if (this.vy < 0 && ty === tBot && feetBelow > 0 && feetBelow <= 6 &&
              ty > 0 && !level.solidAt(tLeft, ty - 1)) {
            this.y        = tileTopY - this.h;
            this.vy       = 0;
            this.grounded = true;
          } else {
            this.x  = (tLeft + 1) * TILE;
            this.vx = 0;
            this._wallBlocked = true;
          }
          break;
        }
      }
    }
    // Gate horizontal collision. Exit and chargeable gates stay X-only so the
    // player cannot jump over them — that is the single property protecting every
    // level's exit economy. `blockOnly` fences are Y-aware per
    // KIRO_RULING_BLOCKONLY_Y_AWARE, so a fence blocks only the rows it occupies
    // and a route below it stays open. Passing the player's Y box is what enables
    // that; the gate decides what to do with it, so the policy lives in ONE place.
    // The AABB blocks() is still used for vertical landing (standing on top).
    for (const gate of level.gates) {
      if (gate.blocksHorizontal(this.x, this.w, this.y, this.h)) {
        if (this.vx > 0)      this.x = gate.x - this.w;
        else if (this.vx < 0) this.x = gate.x + gate.w;
        else {
          // Stationary but inside gate column (e.g. landed from above) — push out
          const playerMid = this.x + this.w / 2;
          const gateMid   = gate.x + gate.w / 2;
          this.x = playerMid < gateMid ? gate.x - this.w : gate.x + gate.w;
        }
        this.vx = 0;
        this._wallBlocked = true;
      }
    }

    // ── Crate push (ORDER CRATE_TIMED, D6) ────────────────────────────
    // Walking into a crate pushes it. Resolved HERE, in the same pass gates use,
    // because the resolution order is what makes the guarantee hold:
    //   crate destination clear  → crate moves, player follows flush behind it
    //   crate blocked            → THE PLAYER is blocked instead
    // So a crate can never be shoved into a tile, a closed gate, another crate,
    // or off the level edge: it is impossible by construction, not by clamping
    // afterwards. No vertical push, no grab, no carry (D6).
    for (const crate of level.crates) {
      // Must overlap on BOTH axes — you can only push a crate you are beside.
      // (Y overlap alone would let a player standing ON a crate drag it.)
      const yOverlap = this.y < crate.y + crate.h && this.y + this.h > crate.y;
      const xOverlap = this.x < crate.x + crate.w && this.x + this.w > crate.x;
      if (!yOverlap || !xOverlap) continue;

      // A dash never pushes a crate: it stops flush, like a stuck crate.
      if (this.dashing && this.vx !== 0) {
        this.x = this.vx > 0 ? crate.x - this.w : crate.x + crate.w;
        this.vx = 0;
        continue;
      }
      if (this.vx > 0) {
        const intrusion = (this.x + this.w) - crate.x;       // how far we pushed in
        const moved     = crate.tryMoveX(intrusion, level);
        this.x = crate.x - this.w;                            // stand flush
        if (moved === 0) this.vx = 0;                         // crate stuck → we stop
      } else if (this.vx < 0) {
        const intrusion = (crate.x + crate.w) - this.x;
        const moved     = crate.tryMoveX(-intrusion, level);
        this.x = crate.x + crate.w;
        if (moved === 0) this.vx = 0;
      }
    }
  }

  // ── Walkable stairs (level.stairs, from stair flight decorations) ──
  // A one-way slope: the Hero walks up and down it without jumping. It only
  // catches feet that were on or above the slope last frame (so walking under
  // a flight passes through), and never pulls the Hero below a tile floor he
  // is already standing on (a landing that runs over the flight wins).
  _resolveStairs(level, prevX, prevBottom, wasGrounded, dropThrough) {
    const stairs = level.stairs;
    if (!stairs || !stairs.length || this.vy < 0 || dropThrough) return;
    const cx = this.x + this.w / 2, pcx = prevX + this.w / 2, feet = this.y + this.h;
    let best = null;
    for (const s of stairs) {
      if (cx < s.x || cx > s.x + s.w) continue;
      const surf = stairSurfaceY(s, cx);
      if (prevBottom > stairSurfaceY(s, pcx) + 2) continue;          // came from below
      if (feet < surf - (wasGrounded ? 16 : 0)) continue;              // still in the air above it
      if (this.grounded && surf > feet) continue;                      // a floor is already holding him
      if (best === null || surf < best) best = surf;
    }
    if (best === null) return;
    this.y = best - this.h; this.vy = 0; this.grounded = true;
  }

  // ── Standing on a crate (D7: crates are solid) ────────────────────
  // Mirrors _resolvePlatforms: land only when falling onto the top face, using
  // prevBottom from before this frame's y-move so a fast fall cannot tunnel.
  _resolveCrates(level, prevBottom) {
    for (const cr of level.crates) {
      const overlapX = this.x < cr.x + cr.w && this.x + this.w > cr.x;
      if (!overlapX) continue;
      const bottom = this.y + this.h;
      if (this.vy >= 0 && prevBottom <= cr.y + 8 && bottom >= cr.y && bottom <= cr.y + cr.h) {
        this.y        = cr.y - this.h;
        this.vy       = 0;
        this.grounded = true;
      }
    }
  }

  // ── Moving platform collision ──────────────
  // Must run after _resolveY so tilemap grounding takes priority
  _resolvePlatforms(level, prevBottom, dt) {
    for (const pl of level.platforms) {
      // Overlap check: player rect vs platform rect
      const overlapX = this.x < pl.x + pl.w && this.x + this.w > pl.x;
      if (!overlapX) continue;
      const playerBottom = this.y + this.h;
      const withinY = playerBottom >= pl.y && playerBottom <= pl.y + pl.h + 4;
      // prevBottom from before this frame's y-move — reliable even if _resolveY zeroed vy.
      // 8px tolerance: falling player can overshoot tile top by a few px within one frame.
      if (withinY && prevBottom <= pl.y + 8 && this.vy >= 0) {
        this.y        = pl.y - this.h;
        this.vy       = 0;
        this.grounded = true;
        // Carry player horizontally with the platform
        this.x += pl.vx * dt;
      }
    }
  }

  _resolveY(level, prevBottom, dropThrough) {
    const tLeft  = Math.floor(this.x / TILE);
    const tRight = Math.floor((this.x + this.w - 1) / TILE);
    if (this.vy >= 0) {
      const tBot = Math.floor((this.y + this.h) / TILE);
      for (let tx = tLeft; tx <= tRight; tx++) {
        const tile = level.tileAt(tx, tBot);
        if (tileIsSolid(tile)) {
          this.y        = tBot * TILE - this.h;
          this.vy       = 0;
          this.grounded = true;
          break;
        }
        // One-way: land if feet were anywhere at or above bottom of this tile last frame.
        // Using (tBot+1)*TILE instead of tBot*TILE prevents fall-through when
        // standing still — gravity nudges the player ~0.23px per frame which
        // rounds the tile index one row up, missing the narrow top-of-tile check.
        if (tile === 2 && tileAllowsLanding(tile, prevBottom, tBot * TILE, dropThrough)) {
          this.y        = tBot * TILE - this.h;
          this.vy       = 0;
          this.grounded = true;
          break;
        }
      }
      // Gate collisions
      for (const gate of level.gates) {
        if (!gate.open && gate.blocks(this.x, this.y, this.w, this.h)) {
          this.y        = gate.y - this.h;
          this.vy       = 0;
          this.grounded = true;
        }
      }
    } else {
      const tTop = Math.floor(this.y / TILE);
      for (let tx = tLeft; tx <= tRight; tx++) {
        if (level.solidAt(tx, tTop)) {
          this.y  = (tTop + 1) * TILE;
          this.vy = 0;
          break;
        }
      }
      // Gate ceiling: prevent jumping through a closed gate from below.
      // Without this, the player clips upward through the gate and gravity
      // snaps them on top of it (the "weird axis" on the exit platform).
      for (const gate of level.gates) {
        if (!gate.open && gate.blocks(this.x, this.y, this.w, this.h)) {
          this.y  = gate.y + gate.h;
          this.vy = 0;
        }
      }
    }
  }

  // ── Absorb (hold E near source) ──────────────
  // Routes 100% through giveEnergy(), so the fill → bank → reset loop is
  // identical to every other energy-gain path. Anything giveEnergy refuses
  // (pip cap reached) is refunded to the source rather than destroyed.
  _updateAbsorb(dt, level) {
    const holdE = Input.heldAny('KeyE');

    // Find closest in-range source
    this.nearSource = null;
    for (const src of [...level.sources, ...level.platforms.filter(pl => pl.kind === 'charge-platform')]) {
      if (!src.drained && src.inRange(this.cx, this.cy)) {
        this.nearSource = src;
        break;
      }
    }

    // No absorb while blocking (Req 2.2). nearSource is still found above so
    // the HUD prompt stays right.
    if (this.blocking) {
      this.absorbing    = false;
      this.absorbTarget = null;
      return;
    }

    // Note: headroom is total capacity (bar + remaining pip slots), NOT
    // just bar headroom. The old `MAX_CHARGE - this.charge` clamp stalled
    // absorption dead the instant the bar filled, which is why banking
    // never happened in live play.
    if (holdE && this.nearSource && this.energyHeadroom > 1e-9) {
      this.absorbing    = true;
      this.absorbTarget = this.nearSource;
      const request  = Math.min(ABSORB_RATE * chargeTransferRate(this.charge) * dt,
        this.nearSource.charge, this.energyHeadroom);
      const drained  = this.nearSource.drain(request);
      const accepted = this.giveEnergy(drained);
      // Refund whatever wouldn't fit — energy is conserved, never deleted.
      const refund = drained - accepted;
      if (refund > 1e-9) {
        this.nearSource.charge += refund;
        this.nearSource.drained = this.nearSource.charge <= 0;
      }
      this._absorbFx = 0.15;
    } else {
      this.absorbing    = false;
      this.absorbTarget = null;
    }
  }

  // K is the free close-range melee attack. L fires the charged projectile.
  // Keeping distinct keys avoids enemy proximity silently changing which
  // attack the player requested.
  //
  // K (spec combat-movement-v2, Req 8 and 9) runs the combo machine in
  // hero-combat.js every frame, so its recovery and window clocks tick even on
  // frames without a press. K is shut out (no press reaches the machine and a
  // buffered press is dropped, so nothing fires) while: stunned, blocking
  // (Req 2.2), melee is off (Req 8.10), on a ladder, ledge-climb or grapple
  // (those clips outrank attacks, so a hit there would be invisible), or the L
  // bolt's ATTACK_COOLDOWN is running (as today, L recovery blocks K). K no
  // longer sets ATTACK_COOLDOWN; the combo's own RECOVERY paces it. A K fire
  // wins the frame, so K and L never both fire (today's K-first order).
  // L keeps ATTACK_COOLDOWN exactly as before and is not blocked by a combo
  // recovery.
  _updateAttack(dt, level) {
    this._updateBoltCharge(dt, level);
    if (this._updateCombo(dt, level)) { this._cancelBoltCharge(); return; }
    if (this._stunTime > 0) return;
    if (this.blocking) return;        // no K or L while blocking (Req 2.2)
    if (this._attackCooldown > 0) return;
    if (level.abilities?.bolt === false || !Input.pressed('KeyL')) return;

    // Fire an electric bolt in aimed direction (8-directional)
    // Direction: held arrow/WASD keys at moment of L press; fallback = _facingRight.
    // Soft aim assist (BOLT_AIM) then bends it toward the best enemy near that direction.
    //
    // A projectile costs PROJECTILE_CHARGE_COST (1/4 of one unit). Spent through the same
    // spendEnergy() authority as every other energy-loss path (Order 004 §9),
    // so a banked pip promotes mid-cost exactly like a discharge would. No
    // charge, no shot fired — refusal is silent here, same as the discharge
    // guard above; HUD affordability messaging can follow later if needed.
    if (!this.canAfford(PROJECTILE_CHARGE_COST)) return;

    const handX = this.cx + (this._facingRight ? BOLT_HAND_X : -BOLT_HAND_X);
    const handY = this.y + this.h - BOLT_HAND_ABOVE_FEET;
    const [dx, dy] = this._boltAim(level, handX, handY);

    // The shot's colour is the charge band it was fired from (read before the cost is paid).
    const variant = boltVariant(this.charge, MAX_CHARGE, this.bankedPips);
    this.spendEnergy(PROJECTILE_CHARGE_COST);

    this._bolts.push(new ElectricBolt(handX, handY, dx * BOLT_LAUNCH_SPEED, dy * BOLT_LAUNCH_SPEED, { variant }));
    muzzleFlash(handX, handY, Math.atan2(dy, dx), BOLT_PALETTES[variant], { power: variant === 'banked' ? 1.4 : 1 });
    this._attackAnimationProjectile = true;
    this._attackStarted  = true;
    this._attackCooldown = ATTACK_COOLDOWN;
    this._attackFx       = 0.15;
    // Keep L down and this press becomes a charge (_updateBoltCharge).
    this._boltHoldT = 0;
  }

  // 8-way aim from held arrow / WASD keys; no direction held = the way he faces.
  // With a level and the launch point, soft aim assist (BOLT_AIM) bends that direction
  // toward the best target and leaves a lock-on tick on it.
  _boltAim(level = null, fromX = this.cx, fromY = this.cy) {
    // Right stick aim is independent of movement, duck and jump.
    // No right stick direction: face forward, as before with no keyboard direction.
    let dx = this._facingRight ? 1 : -1, dy = 0;
    const stick = Input.gamepadAim();
    if (stick) [dx, dy] = stick;
    else if (Input.inputDevice() === 'keyboard') {
      const aimUp    = Input.keyboardHeld('ArrowUp') || Input.keyboardHeld('KeyW');
      const aimDown  = Input.keyboardHeld('ArrowDown') || Input.keyboardHeld('KeyS');
      const aimLeft  = Input.keyboardHeld('ArrowLeft') || Input.keyboardHeld('KeyA');
      const aimRight = Input.keyboardHeld('ArrowRight') || Input.keyboardHeld('KeyD');
      dx = aimRight ? 1 : aimLeft ? -1 : dx;
      dy = aimUp ? -1 : aimDown ? 1 : 0;
      if (dx !== 0 && dy !== 0) { dx *= 0.7071; dy *= 0.7071; }
    }
    const t = this._aimTarget(level, fromX, fromY, dx, dy);
    if (!t) return [dx, dy];
    const vx = t.x - fromX, vy = t.y - fromY, l = Math.hypot(vx, vy) || 1;
    this._aimLock = { x: t.x, y: t.y, age: 0 };
    return [vx / l, vy / l];
  }

  // The enemy aim assist would pick from (fromX, fromY) for aim direction (dx, dy), as
  // { x, y, enemy } (the middle of its drawn body), or null.
  _aimTarget(level, fromX, fromY, dx, dy) {
    if (!level || !Array.isArray(level.enemies)) return null;
    const dl = Math.hypot(dx, dy) || 1, ux = dx / dl, uy = dy / dl;
    let best = null, bestScore = Infinity;
    for (const e of level.enemies) {
      if (!e || !e.alive || (e._cloak ?? 0) > 0.5) continue;
      const hb = typeof e.hurtBox === 'function' ? e.hurtBox() : e;
      const tx = hb.x + hb.w / 2, ty = hb.y + hb.h / 2;
      const vx = tx - fromX, vy = ty - fromY, dist = Math.hypot(vx, vy);
      if (dist < 1 || dist > BOLT_AIM.RANGE) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, (vx * ux + vy * uy) / dist)));
      if (ang > BOLT_AIM.CONE) continue;
      if (!this._clearShot(level, fromX, fromY, tx, ty)) continue;
      const score = ang / BOLT_AIM.CONE + (dist / BOLT_AIM.RANGE) * 0.5;
      if (score < bestScore) { bestScore = score; best = { x: tx, y: ty, enemy: e }; }
    }
    return best;
  }

  // No solid tile between the two points (sampled every LOS_STEP px).
  _clearShot(level, x0, y0, x1, y1) {
    if (typeof level.solidAt !== 'function') return true;
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / BOLT_AIM.LOS_STEP);
    for (let i = 1; i < n; i++) {
      const f = i / n;
      if (level.solidAt(Math.floor((x0 + (x1 - x0) * f) / TILE), Math.floor((y0 + (y1 - y0) * f) / TILE))) return false;
    }
    return true;
  }

  // Where the charge orb sits: just in front of his hands.
  get boltChargePoint() {
    const dir = this._facingRight ? 1 : -1;
    return { x: this.cx + dir * (BOLT_HAND_X + 6), y: this.y + this.h - BOLT_HAND_ABOVE_FEET - 2 };
  }
  get boltChargeFraction() { return Math.min(1, this._boltCharge / MAX_CHARGE); }

  // ── Charged bolt (hold L) ─────────────────────────────────────────
  // Runs every frame before the press test. Energy leaves only through spendEnergy() and an
  // aborted charge goes back through giveEnergy(), so the Order 004 energy authority holds.
  _updateBoltCharge(dt, level) {
    if (this._boltHoldT < 0) return;
    if (this.dead || this._stunTime > 0 || this.blocking || this.dashing || level.abilities?.bolt === false ||
        this._ladder || this._ledgeClimb || this._grapple) { this._cancelBoltCharge(); return; }
    if (!Input.held('KeyL')) {
      if (this._boltCharging && this._boltCharge >= BOLT_CHARGE.MIN * MAX_CHARGE - 1e-9) this._fireChargedBolt(level);
      else this._cancelBoltCharge();
      return;
    }
    this._boltHoldT += dt;
    if (this._boltHoldT < BOLT_CHARGE.HOLD) return;
    const at = this.boltChargePoint;
    if (!this._boltCharging) { this._boltCharging = true; chargeStart(at.x, at.y); }
    const want = Math.min(MAX_CHARGE - this._boltCharge, BOLT_CHARGE.RATE * dt);
    if (want > 1e-9) this._boltCharge += this.spendEnergy(want);
    if (!this._boltChargeFull && this._boltCharge >= MAX_CHARGE - 1e-6) {
      this._boltCharge = MAX_CHARGE;
      this._boltChargeFull = true;
      chargeFull(at.x, at.y);
    }
    chargeGather(at.x, at.y, this.boltChargeFraction, dt, this._boltChargeFull);
  }

  _cancelBoltCharge() {
    if (this._boltCharge > 0) this.giveEnergy(this._boltCharge);
    this._resetBoltCharge();
  }
  _resetBoltCharge() {
    this._boltHoldT = -1;
    this._boltCharging = false;
    this._boltCharge = 0;
    this._boltChargeFull = false;
  }

  _fireChargedBolt(level) {
    const f = this.boltChargeFraction;
    const at0 = this.boltChargePoint;
    const [dx, dy] = this._boltAim(level, at0.x, at0.y);
    if (dx) this._facingRight = dx > 0;
    const at = this.boltChargePoint;
    const sp = BOLT_LAUNCH_SPEED * BOLT_CHARGE.SPEED;
    this._bolts.push(new ElectricBolt(at.x, at.y, dx * sp, dy * sp, { charged: f }));
    chargedMuzzle(at.x, at.y, Math.atan2(dy, dx), f);
    // recoil: the shot shoves him back a step
    this.vx -= dx * BOLT_CHARGE.RECOIL * (0.4 + 0.6 * f);
    this._attackAnimationProjectile = true;
    this._attackStarted  = true;
    this._attackCooldown = ATTACK_COOLDOWN;
    this._attackFx       = 0.3;
    this._chargeShotFx   = 0.3;
    this._emit('hero-charged-bolt', { x: at.x, y: at.y, charge: f });
    this._resetBoltCharge();
  }


  // One frame of the K combo. Returns true when a move fired this frame.
  // On a fired move:
  //   - the air strike uses up this airborne period's strike (_updateLanding
  //     gives it back); no move here touches vx or vy (Req 9.4);
  //   - nearEnemy (ATTACK_RADIUS from the centre, every move including the air
  //     strike) takes one hit() with the source { x: cx, dirX: 0, move }
  //     (Req 8.7, 9.3); the Enforcer's shield judges it by x alone;
  //   - the third move ('uppercut') is the finisher shock (SHOCK): every live enemy
  //     whose body is within SHOCK.RADIUS of the burst takes the hit (nearEnemy
  //     first), and each one it landed on that canKnock() is knocked COMBO.PUSH
  //     px away at SHOCK.KNOCK_SPEED (_updateKnocks); 'hero-shock' carries the
  //     burst for juice and audio;
  //   - hero-hit { move, connected, result, defeated, ex, ey, dir, hitX, hitY }
  //     is pushed for juice (Req 8.9, 16.2-16.6); result is hit()'s return
  //     (undefined for Drain/Patrol and the drones, i.e. landed);
  //   - _attackFx = the move's recovery (the clip plays that long), and the
  //     lightning arc gets its own 0.15 s (_arcT), as long as today's swing.
  _updateCombo(dt, level) {
    const shut = this._stunTime > 0 || this.blocking || this.dead ||
      level.abilities?.melee === false || this._attackCooldown > 0 ||
      !!this._ladder || !!this._ledgeClimb || !!this._grapple;
    const c = shut ? { ...this._combo, buffered: false } : this._combo;
    const { c: next, fire } = comboStep(c, {
      pressed: !shut && Input.pressed('KeyK'),
      airborne: !this.grounded,
      airUsed: this._airStrikeUsed,
    }, dt);
    this._combo = next;
    if (!fire) return false;

    if (fire === 'air-strike') this._airStrikeUsed = true;
    let enemy = this.nearEnemy;
    let result;
    if (fire === 'uppercut') {
      ({ enemy, result } = this._shock(level, enemy));
    } else {
      result = enemy ? enemy.hit(level, { x: this.cx, dirX: 0, move: fire }) : undefined;
    }
    // Hit FX fields (Req 16.2-16.6): dir = from the Hero toward the enemy (the
    // sparks fly that way), hitX/hitY = the enemy's box edge nearest the Hero at
    // chest height (impact and clang are drawn there; defeat at ex, ey).
    const dir = enemy ? (Math.sign(enemy.cx - this.cx) || (this._facingRight ? 1 : -1)) : undefined;
    const at = enemy ? contactPoint(enemy, -dir) : null;
    this._emit('hero-hit', {
      move: fire, connected: !!enemy, result,
      defeated: !!enemy && !enemy.alive,
      ex: enemy?.cx, ey: enemy?.cy,
      dir, hitX: at?.x, hitY: at?.y,
    });
    this._attackAnimationProjectile = false;
    this._attackStarted = true;
    this._attackMove = fire;
    this._attackFx   = COMBO.RECOVERY[fire];
    this._arcT       = fire === 'uppercut' ? 0 : 0.15;   // the shock draws its own bolts
    return true;
  }

  // The finisher shock. Hits every target once and queues the knockbacks; returns the
  // primary target (nearEnemy if any, else the closest struck) and its hit() result.
  _shock(level, near) {
    const dir = this._facingRight ? 1 : -1;
    const bx = this.cx + dir * SHOCK.FORWARD, by = this.y + this.h - SHOCK.LIFT;
    const found = [];
    for (const e of level.enemies || []) {
      if (!e || !e.alive) continue;
      const hb = typeof e.hurtBox === 'function' ? e.hurtBox() : e;
      const d = boxDistance(hb, bx, by);
      if (e === near || d <= SHOCK.RADIUS) found.push({ e, d: e === near ? -1 : d, hb });
    }
    found.sort((a, b) => a.d - b.d);
    let enemy = null, result;
    const targets = [];
    for (const { e, hb } of found) {
      const r = e.hit(level, { x: this.cx, dirX: 0, move: 'uppercut' });
      if (!enemy) { enemy = e; result = r; }
      targets.push({ x: Math.round(hb.x + hb.w / 2), y: Math.round(Math.max(hb.y + 6, Math.min(hb.y + hb.h - 4, by))) });
      if (e.alive && r !== 'blocked' && r !== 'ignored' && canKnock(e)) {
        const kd = Math.sign(e.cx - this.cx) || dir;
        this._knocks = this._knocks.filter(k => k.e !== e);
        this._knocks.push({ e, dir: kd, left: COMBO.PUSH });
      }
    }
    this._shockFx = { x: bx, y: by, dir, age: 0, seed: Math.floor((this._t || 0) * 60) % 997, targets };
    this._emit('hero-shock', { x: bx, y: by, dir, radius: SHOCK.RADIUS, hits: targets.length, targets });
    return { enemy, result };
  }

  // Finisher knockbacks in flight: whole px each frame, so a knock always ends on a whole px.
  _updateKnocks(dt, level) {
    if (!this._knocks.length) return;
    const stepPx = Math.max(1, Math.ceil(SHOCK.KNOCK_SPEED * dt));
    for (const k of this._knocks) {
      if (!k.e.alive) { k.left = 0; continue; }
      const want = Math.min(k.left, stepPx);
      const got = knockEnemy(k.e, k.dir, want, level);
      k.left = got < want ? 0 : k.left - want;
    }
    this._knocks = this._knocks.filter(k => k.left > 0);
  }

  // ── Projectile bolt tick ──────────────────────────────────────────────────
  _updateBolts(dt, level) {
    for (const b of this._bolts) b.update(dt, level, level.enemies);
    this._bolts = this._bolts.filter(b => b.alive);
  }

  // ── Charge a device (hold SPACE near gate/switch) ────────────────
  //
  // Interaction model after ORDER SPACE_CHARGE (Chief, 2026-09-11):
  //  • SPACE is the charge button. Hold near a gate/switch to transfer energy
  //    gradually at DISCHARGE_RATE. Nothing completes a gate in one press.
  //  • E is absorb/interact at sources ONLY. Charging is SPACE-only — one
  //    mechanic, one binding (order §3; two bindings for one mechanic is what
  //    made the old E/F split confusing).
  //  • K is melee and never touches energy; L spends charge on a projectile.
  //  • The mechanic itself is UNCHANGED from Order 004 — same spendEnergy()
  //    authority, same dev.receive() path, same `needed` cap. Only the binding
  //    moved, which is exactly what the order asked for.
  //  • The bar drains first; the instant it runs dry with a pip stored,
  //    spendEnergy() promotes that pip via _pullReserve() in the SAME frame, so
  //    the transfer never visibly stalls at a pip boundary.
  //  • Affordability is asked via `usableEnergy` — same authority the HUD
  //    prompt uses, so UI and gameplay can never disagree.
  _updatePipSpend(level) {
    // Q is a charge action too, so Block freezes it (Req 2.2 "no charge").
    if (this.blocking) return;
    if (!Input.pressed('KeyQ') || this.bankedPips <= 0) return;
    const target = this.nearDevice instanceof PowerGate || this.nearDevice instanceof Switch
      ? this.nearDevice
      : [...(level?.gates || []), ...(level?.switches || [])]
          .find(device => device.inRange(this.cx, this.cy) && !device.blockOnly);
    if (!(target instanceof PowerGate || target instanceof Switch)) return;
    if (!target.inRange(this.cx, this.cy)) return;
    if (target.blockOnly || target.open || target.on) return;
    const needed = target.required - target.charged;
    if (needed <= 1e-9 || needed > MAX_CHARGE + 1e-9) return;
    const pip = this.spendPip();
    const opened = target.receive(needed);
    this.giveEnergy(pip - needed);
    this._pipSpendFx = 0.75;
    this._pipSurgeT = 0.75;
    this._pipSurgeTarget = target;
    target._pipFlash = 0.75;
    if (opened && target.isExit) target._justOpenedByPlayer = true;
  }

  _updateDischarge(dt, level) {
    // No SPACE charge while blocking (Req 2.2): no stream, no transfer.
    if (this.blocking) {
      this.discharging     = false;
      this.dischargeTarget = null;
      this.chargeViaCrate  = null;
      return;
    }
    const holdCharge = Input.heldAny('Space', 'PadTransfer');

    // NOTE: the old `this.nearSource` exclusion is deliberately GONE. It existed
    // only because E did double duty (absorb AND discharge), so one key could
    // not mean both at once. Now that charging is SPACE and absorbing is E, a
    // player standing between a source and a gate can legitimately do either.
    // Keeping the guard would have silently blocked SPACE-charging near a
    // source — the same class of bug as the old F-prompt suppression.
    // ── Resolve WHAT this SPACE hold is charging ──────────────────────
    // Either a device directly, or a device reached THROUGH a crate (D3).
    // `viaCrate` is the crate acting as the wire, purely so the render layer can
    // flash it; it plays no part in the arithmetic, because a crate has no
    // capacity (D1) and adds no rate penalty or loss — v1 is reach, not cost.
    let target   = this.nearDevice;
    let viaCrate = null;
    if (!target && this.nearCrate && this.crateBridge === 'ok' && this.crateTarget) {
      target   = this.crateTarget;
      viaCrate = this.nearCrate;
    }
    // Devices and valid crate bridges win over a nearby source. This keeps an
    // exit payable even when its streetlight overlaps the interaction radius.
    if (!target) target = this.nearChargeSource;
    // D4 / D5: a crate bridging NOTHING, or bridging AMBIGUOUSLY, leaves `target`
    // null — so the guard below refuses and the player keeps every unit of
    // energy. Refusal is silent in the arithmetic and LOUD in the HUD
    // (NOT CONNECTED / AMBIGUOUS CONTACT), never a silent no-op.

    if (!holdCharge || !this.grounded || !target || this.usableEnergy <= 1e-9) {
      this.discharging     = false;
      this.dischargeTarget = null;
      this.chargeViaCrate  = null;
      return;
    }

    const needed = target instanceof ElectricalSource
      ? target.max - target.charge
      : target.required - target.charged;
    if (needed <= 1e-9) {
      this.discharging     = false;
      this.dischargeTarget = null;
      this.chargeViaCrate  = null;
      return;
    }

    // Order 004 §9: the deduction goes through spendEnergy(), which drains the
    // bar and promotes a stored battery the instant the bar runs dry — so the
    // transfer never visibly stalls at a pip boundary and there is no second
    // copy of the drain arithmetic here. Capped by `needed` so a device is never
    // overcharged, and by what the player actually has.
    //
    // Crate-routed transfers use this SAME call and the SAME device.receive(),
    // so dormancy wake, _reactT, charged/open and conservation are identical to
    // charging the device directly. There is deliberately no second transfer
    // path for crates.
    const want       = Math.min(DISCHARGE_RATE * chargeTransferRate(this.charge) * dt, needed);
    const frameSpend = this.spendEnergy(want);

    if (frameSpend > 1e-9) {
      this.discharging      = true;
      this.dischargeTarget  = target;
      this.chargeViaCrate   = viaCrate;
      this._dischargeFx     = 0.15;
      const opened = target.receive(frameSpend);
      // A direct final charge should complete an exit while the player is still
      // standing beside it. Crate-routed or remote openings keep the normal
      // requirement to reach the portal.
      if (opened && target.isExit && !viaCrate) target._justOpenedByPlayer = true;
      // A chest latches open the moment its cost is met (D4). Duck-typed: only Chest
      // defines tryOpen, so gates and switches are untouched. tryOpen() returns false
      // at MAX_BANKED_PIPS and refunds its own accumulation, so a full-reserve player
      // is never billed for a chest that did not open (Chief's cap ruling).
      if (target.tryOpen) target.tryOpen(this, level);
      if (viaCrate) viaCrate._bridgeFx = 0.15;   // visual only
    } else {
      this.discharging     = false;
      this.dischargeTarget = null;
      this.chargeViaCrate  = null;
    }
  }

  // ── Collect dropped charge pickups ───────────
  // Also routes through giveEnergy() so a pickup that tops the bar out
  // banks a pip exactly like source absorption does.
  _collectPickups(level) {
    for (const p of level.pipPickups || []) {
      if (!p.done && p.inRange(this.cx, this.cy) && this.bankPip()) p.done = true;
    }
    for (const p of level.pickups) {
      if (p.done || !p.collectable) continue;
      if (!p.inRange(this.cx, this.cy)) continue;
      if (this.energyHeadroom <= 1e-9) continue;   // completely full — leave it on the ground
      const accepted = this.giveEnergy(p.value);
      if (accepted > 1e-9) p.done = true;
    }
  }

  // ── Update context prompts ────────────────────
  _updateContext(level) {
    // Nearest alive enemy within attack range
    this.nearEnemy = null;
    for (const e of level.enemies) {
      if (!e.alive) continue;
      const dx = e.cx - this.cx, dy = e.cy - this.cy;
      if (Math.sqrt(dx * dx + dy * dy) < ATTACK_RADIUS) {
        this.nearEnemy = e; break;
      }
    }

    this.nearDevice = null;
    for (const gate of level.gates) {
      if (!gate.open && !gate.blockOnly && gate.inRange(this.cx, this.cy)) {
        this.nearDevice = gate; break;
      }
    }
    if (!this.nearDevice) {
      for (const sw of level.switches) {
        if (!sw.on && sw.inRange(this.cx, this.cy)) {
          this.nearDevice = sw; break;
        }
      }
    }
    // Chests are resolved LAST, so a gate or switch in the same spot always wins the
    // SPACE hold. An already-opened chest is skipped, which is what makes the latch
    // read correctly: walking back past a looted chest offers no prompt (D4).
    if (!this.nearDevice && level.chests) {
      for (const ch of level.chests) {
        if (!ch.opened && ch.inRange(this.cx, this.cy)) {
          this.nearDevice = ch; break;
        }
      }
    }
    if (!this.nearDevice) {
      for (const pl of level.platforms) {
        if (pl.kind === 'charge-platform' && pl.charge < pl.required - 1e-9 && pl.inRange(this.cx, this.cy)) {
          this.nearDevice = pl; break;
        }
      }
    }

    // ── Crate proximity + bridge resolution (ORDER CRATE_TIMED, D3/D4/D5) ──
    // Resolved here, in the same pass as nearDevice, so the HUD and the SPACE
    // handler read ONE precomputed answer and cannot disagree about what a crate
    // is bridging this frame.
    //
    //   nearCrate    the crate the player is standing next to (or null)
    //   crateBridge  'ok' | 'none' | 'ambiguous'  (null when no crate nearby)
    //   crateTarget  the device energy would flow into, only when 'ok'
    //
    // A crate is only offered when the player is NOT already next to a device
    // directly: charging the device you are touching always wins over routing
    // through a crate, so a crate can never hijack a normal gate interaction.
    this.nearCrate   = null;
    this.crateBridge = null;
    this.crateTarget = null;
    if (!this.nearDevice) {
      for (const cr of level.crates) {
        const cx = Math.max(cr.x, Math.min(this.cx, cr.x + cr.w));
        const cy = Math.max(cr.y, Math.min(this.cy, cr.y + cr.h));
        const dx = this.cx - cx, dy = this.cy - cy;
        if (Math.sqrt(dx * dx + dy * dy) < INTERACT_RADIUS) {
          const b = cr.bridgeTarget(level);
          this.nearCrate   = cr;
          this.crateBridge = b.state;
          this.crateTarget = b.target;
          // D5 (Kiro veto): ambiguity is REFUSED and REPORTED, never guessed.
          // Warn once per entry into the ambiguous state, not every frame.
          if (b.state === 'ambiguous' && !cr._warnedAmbiguous) {
            cr._warnedAmbiguous = true;
            console.warn(`[crate] "${cr.id}" touches ${b.all.length} chargeable devices ` +
              `(${b.all.map(d => d.id).join(', ')}) — refusing to conduct. ` +
              `A crate must bridge exactly ONE device.`);
          }
          if (b.state !== 'ambiguous') cr._warnedAmbiguous = false;
          break;
        }
      }
    }
    this.nearChargeSource = null;
    if (!this.nearDevice && !this.crateTarget) {
      for (const src of level.sources) {
        if (src.charge < src.max - 1e-9 && src.inRange(this.cx, this.cy)) {
          this.nearChargeSource = src;
          break;
        }
      }
    }
  }

  // ── Stun: freeze input, knock back, flash red ───
  // knockbackVx: horizontal push velocity (negative = left, positive = right)
  stun(duration = STUN_DURATION, knockbackVx = 0) {
    this._stunTime  = Math.max(this._stunTime, duration);
    this._hurtFlash = duration;
    this._hurtWhiteT = WHITE_FLASH;
    if (knockbackVx !== 0) {
      this.vx = knockbackVx;
      this.vy = Math.min(this.vy, -150); // pop slightly upward on hit
    }
  }

  // ── Drop spent charge as recoverable pickups ─────────────────────
  // Conservation helper (Order 004 §7): the pickups dropped must sum to
  // EXACTLY the energy deducted. Whole units drop as normal 1-unit pickups;
  // any fractional remainder drops as one smaller pickup rather than being
  // rounded away (which would destroy energy) or rounded up (which would
  // create it).
  _dropCharge(level, amount, vx = null, vy = null) {
    let remain = amount;
    let dropped = 0;
    while (remain > 1e-9) {
      const v = Math.min(1, remain);
      level.pickups.push(vx === null
        ? new ChargePickup(this.cx, this.cy, v)
        : new ChargePickup(this.cx, this.cy, v, vx, vy));
      remain -= v;
      dropped += v;
    }
    return dropped;
  }

  // ── Charge scatter on hit ────────────────────────────────────────
  // Bar has charge   → drop 1 unit as a recoverable pickup.
  // Bar dry + pip    → spendEnergy pulls one stored battery (demand-driven
  //                    reserve) and takes the unit from it. Survives on reserve.
  // Nothing at all   → die.
  //
  // Order 004 §9: goes through spendEnergy(), so the reserve is reachable and
  // the amount dropped is exactly the amount actually deducted. The previous
  // `charge = Math.max(0, charge - 1)` bypassed the authority AND leaked
  // energy: with a bar of 0.5 it deducted 0.5 but still dropped a full 1-unit
  // pickup, creating 0.5 out of nothing. Normal full-unit hits behave
  // identically to before.
  scatter(level) {
    const lost = this.spendEnergy(1);
    if (lost > 1e-9) {
      const xDir = this._facingRight ? -1 : 1;
      const vx   = xDir * (110 + Math.random() * 70);
      const vy   = -170 - Math.random() * 60;
      this._dropCharge(level, lost, vx, vy);
    } else {
      // No bar, no pips → dead.
      this.dead = true;
    }
  }

  // ── Take damage (charge scatter) — kept for future use ──────────
  // Enemy contact does not call this today; stun() is used instead. Fixed here
  // because it is live code and a landmine.
  //
  // BUG (Order 004 gap 2): it read `this.charge` only, so a player holding
  // bar 0 + 3 pips took ZERO damage — usable energy 30 stayed 30. Same defect
  // class as the gate reporting POWER REQUIRED off the bar instead of
  // usableEnergy. Now routed through spendEnergy(), so the reserve is drained
  // and the pickups dropped sum to exactly what was lost.
  takeDamage(level, amount = 1) {
    const lost = this.spendEnergy(amount);
    this._hurtFlash = 0.4;
    this._hurtWhiteT = WHITE_FLASH;
    this._dropCharge(level, lost);
    return lost;
  }

  // ── Draw ──────────────────────────────────────
  draw(ctx) {
    const t           = this._t;
    const hurt        = this._hurtFlash > 0;
    const chargeRatio = this.charge / MAX_CHARGE;
    const handX = this.cx + (this._facingRight ? BOLT_HAND_X : -BOLT_HAND_X);
    const handY = this.y + this.h - BOLT_HAND_ABOVE_FEET;
    if (this._grapple) {
      ctx.save(); ctx.strokeStyle = '#392951'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(this.cx, this.cy); ctx.lineTo(this._grapple.x, this._grapple.y); ctx.stroke();
      ctx.strokeStyle = '#66cbe5'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
    }

    // Charge-based glow color
    let glowColor;
    if      (chargeRatio > 0.6) glowColor = '#44ddff';
    else if (chargeRatio > 0.3) glowColor = '#ffcc00';
    else                        glowColor = chargeRatio > 0 ? '#ff8800' : '#334455';

    // Absorption arc: source → player
    if (this.absorbing && this.absorbTarget && this._absorbFx > 0) {
      drawTransfer(ctx,
        this.absorbTarget.cx, this.absorbTarget.cy,
        handX, handY, t);
    }

    // Discharge arc: player → device
    // More arcs for bigger gates — endpoints spread across gate face
    if (this.discharging && this.dischargeTarget && this._dischargeFx > 0) {
      const tgt = this.dischargeTarget;
      // Arc count: 2 for small gates, 3 for required>=3, 4 for required>=5
      const arcCount = (tgt.required >= 5) ? 4 : (tgt.required >= 3) ? 3 : 2;
      for (let i = 0; i < arcCount; i++) {
        // Distribute end-points horizontally across gate face; oscillate vertically
        const tx = tgt.x + tgt.w * (i + 0.5) / arcCount;
        const ty = tgt.y + tgt.h / 2 + Math.sin(t * 7 + i * 2.3) * (tgt.h * 0.28);
        drawTransfer(ctx, handX, handY, tx, ty, t, i);
      }
    }

    // A reserve pip arrives in one burst. Reuse the authored pixel-electric
    // ribbon and impact frames at a larger scale; the timer outlives the gate's
    // closed state, so the surge remains visible through its opening flash.
    if (this._pipSurgeT > 0 && this._pipSurgeTarget) {
      const gate = this._pipSurgeTarget;
      const life = Math.min(1, this._pipSurgeT / 0.75);
      const impactX = gate.cx;
      const impactY = gate.cy;
      ctx.save();
      ctx.globalAlpha = Math.min(1, life * 1.4);
      for (let i = 0; i < 5; i++) {
        const spread = (i - 2) * Math.min(12, gate.h * 0.15);
        drawTransfer(ctx, handX, handY, impactX + spread * 0.45,
          impactY + spread, t, i, 38);
      }
      drawArrival(ctx, impactX, impactY, t, life, 72);
      ctx.restore();
    }

    // Attack arc: player → enemy on swing
    // Shown for the first 0.15 s of a K move (_arcT), not its whole recovery.
    if (this._arcT > 0 && this.nearEnemy && !this._attackAnimationProjectile) {
      drawLightningArc(ctx,
        this.cx, this.cy,
        this.nearEnemy.cx, this.nearEnemy.cy,
        '#ffffff', t);
    }
    if (this._shockFx || this._aimLock) {
      const reduced = !!(globalThis.matchMedia && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (this._shockFx) drawShock(ctx, this._shockFx, reduced);
      if (this._aimLock) drawAimLock(ctx, this._aimLock);
    }

    // One-shot pixel spark when energy actually arrives (absorb tick or pip bank).
    if (this._energyGlowFx > 0) {
      const reducedMotion = !!(globalThis.matchMedia && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches);
      const life = Math.min(1, this._energyGlowFx / 0.25);
      drawArrival(ctx, handX, handY, t, life * (reducedMotion ? 0.5 : 0.85));
    }

    // Sprite: centered horizontally on hitbox; feet row (y=78 in 92px frame) pinned to hitbox bottom
    // Rounding to integers prevents sub-pixel jitter from floating-point position
    const frame = this._sprites.currentFrame;
    const sx    = Math.round(this.cx - SPRITE_W / 2);
    const sy    = Math.round(this.y + this.h - SPRITE_FEET_Y);

    // Sprint after-images — ghost trail, drawn BEFORE the main sprite
    if (this._afterImages.length > 0 && frame && frame.complete && frame.naturalWidth > 0) {
      for (const img of this._afterImages) {
        ctx.save();
        ctx.globalAlpha = img.alpha;
        ctx.drawImage(frame, img.sx, img.sy, SPRITE_W, SPRITE_H);
        ctx.restore();
      }
    }

    ctx.save();

    // Hurt: the sprite flickers translucent, except during the opening white flash.
    const hurtWhite = hurt && this._hurtWhiteT > 0;
    if (hurt && !hurtWhite) {
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 30);
    }

    // Sprint squash/stretch — x-stretch, y-squash on kick-in, returns to rest
    if (this._sprintSquash > 0) {
      const progress = this._sprintSquash / 0.14;             // 1→0 over the timer
      const stretch  = Math.sin(progress * Math.PI) * 0.15;  // peaks in the middle
      const footX    = Math.round(this.cx);
      const footY    = Math.round(this.y + this.h);
      ctx.translate(footX, footY);
      ctx.scale(1 + stretch, 1 - stretch * 0.6);             // wider + shorter = lean in
      ctx.translate(-footX, -footY);
    }

    {
      const [bx, by, lean] = this.bodyFeel();
      if (bx !== 1 || by !== 1 || lean !== 0) {
        const footX = Math.round(this.cx);
        const footY = Math.round(this.y + this.h);
        ctx.translate(footX, footY);
        if (lean) ctx.rotate(lean);
        ctx.scale(bx, by);
        ctx.translate(-footX, -footY);
      }
    }

    if (frame && frame.complete && frame.naturalWidth > 0) {
      ctx.drawImage(frame, sx, sy, SPRITE_W, SPRITE_H);
      // Hurt overlay, drawn as the sprite's own silhouette in the same transform (so the
      // squash and lean apply), never as a box: strong red for the first WHITE_FLASH s, then a
      // red tint that flickers on and off and fades as the stun runs out.
      if (hurtWhite) {
        ctx.globalAlpha = 1;
        drawTintFlash(ctx, frame, sx, sy, SPRITE_W, SPRITE_H, HURT_TINT, 0.9);
      } else if (hurt && Math.floor(t * HURT_FLICKER_HZ * 2) % 2 === 0) {
        ctx.globalAlpha = 1;
        drawTintFlash(ctx, frame, sx, sy, SPRITE_W, SPRITE_H, HURT_TINT, 0.5 + 0.35 * Math.min(1, this._hurtFlash / 0.4));
      } else if (this._chargeShotFx > 0 || this._boltCharging) {
        // Charged bolt: he glows cyan as the charge builds, strobes at full, flashes on release.
        const k = this._chargeShotFx > 0 ? 0.75 * this._chargeShotFx / 0.3
          : this._boltChargeFull ? 0.22 + 0.16 * Math.sin(t * 32) : 0.18 * this.boltChargeFraction;
        ctx.globalAlpha = 1;
        drawTintFlash(ctx, frame, sx, sy, SPRITE_W, SPRITE_H, '#9ff6ff', k);
      }
    } else {
      // Fallback box while images load
      ctx.fillStyle = C.PLAYER;
      ctx.fillRect(this.x, this.y, this.w, this.h);
    }

    ctx.restore();

    // Block guard in front of the sprite (Req 2.4); flashes after a blocked hit.
    if (this.blocking && !this.dead) {
      const reduced = !!(globalThis.matchMedia && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches);
      const flash = this.blockHitT > 0 ? Math.min(1, this.blockHitT / BLOCK_HIT_TIME) : 0;
      drawGuard(ctx, this.cx, this.y + this.h - GUARD.LIFT, this.w / 2, this._facingRight ? 1 : -1, t, flash, reduced);
    }

    // Charge orb at the hands while L is held past BOLT_CHARGE.HOLD.
    if (this._boltCharging && !this.dead) {
      const at = this.boltChargePoint;
      drawBoltCharge(ctx, at.x, at.y, this.boltChargeFraction, t, {
        full: this._boltChargeFull, dir: this._facingRight ? 1 : -1,
        body: { x: this.x, y: this.y + this.h - 70, w: this.w, h: 70 },
      });
    }

    // Electric bolts — drawn in world space (same translate context as player)
    for (const b of this._bolts) b.draw(ctx);

  }
}
