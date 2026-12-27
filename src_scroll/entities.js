// Enemy types: DrainEnemy, PatrolEnemy
// All enemies: contact stuns + scatters charge. Can be killed with the K attack.
// Drops are defined as an array — { type: 'charge', value: N } for now;
// new drop types (keys, upgrades, etc.) get added here later.
import { TILE, STUN_COOLDOWN, GRAVITY, CRATE_CONTACT_PAD, CRATE_SIZE, INTERACT_RADIUS, ABSORB_RADIUS } from './constants.js';
import { ChargePickup, PipPickup } from './electricity.js';
import { drawGlowRect } from './render.js';
import { hitPlayer, blocked as weaponBlocked } from './drone-weapons.js';
import { drawHpBar, WHITE_FLASH, contactPoint } from './hit-fx.js';
import { applyHitPose, drawReactSprite, drawHitBurst } from './enemy-hit-fx.js';
import { BOLT_PALETTES, HOSTILE_PALETTES, nextShotSeed, shotLook, impact, fizzle, shed, trackTrail, trailOf,
  drawTrail, drawCrackle, pixGlow, tintedFrame, hash01, CHARGE_ACCENT, chargedBurst, chargedWake, drawChargedShot } from './projectile-fx.js';

function _resolveDrops(drops, cx, cy, level) {
  for (const drop of drops) {
    if (drop.type === 'charge') {
      for (let i = 0; i < drop.value; i++) {
        const ox = (Math.random() - 0.5) * 28;
        level.pickups.push(new ChargePickup(cx + ox, cy, 1));
      }
    }
    // future: keys, powerups, etc. added here
  }
}

// ──────────────────────────────────────────────
// DrainEnemy: fast patrol, hp=2, drops 2 charge
// ──────────────────────────────────────────────
export class DrainEnemy {
  constructor({ x, y, patrolLeft, patrolRight, speed = 60 }) {
    this.x           = x;
    this.y           = y;
    this.w           = 22;
    this.h           = 24;
    this.vx          = speed;
    this.patrolLeft  = patrolLeft;
    this.patrolRight = patrolRight;
    this.speed       = speed;
    this._cooldown   = 0;
    this._t          = 0;
    this.alive       = true;
    this.hp          = 2;
    this.maxHp       = 2;
    this._hitFlash   = 0;

    // Drop table — extend with new types later
    this.drops = [{ type: 'charge', value: 2 }];
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  update(dt, level) {
    if (!this.alive) return;
    this._t        += dt;
    this._cooldown  = Math.max(0, this._cooldown - dt);
    this._hitFlash  = Math.max(0, this._hitFlash  - dt);
    this.x += this.vx * dt;
    if (this.x < this.patrolLeft)  { this.x = this.patrolLeft;  this.vx =  this.speed; }
    if (this.x + this.w > this.patrolRight) {
      this.x = this.patrolRight - this.w; this.vx = -this.speed;
    }
  }

  overlaps(px, py, pw, ph) {
    return !(this.x + this.w <= px || this.x >= px + pw ||
             this.y + this.h <= py || this.y >= py + ph);
  }

  // Called by player attack
  hit(level) {
    if (!this.alive) return;
    this.hp--;
    this._hitFlash = 0.25;
    this._whiteT = WHITE_FLASH;   // white silhouette for sprite drawers (Req 16.3)
    if (this.hp <= 0) {
      this.alive = false;
      _resolveDrops(this.drops, this.cx, this.cy, level);
    }
  }

  tryContact(player, level) {
    if (!this.alive || this._cooldown > 0) return;
    if (this.overlaps(player.x, player.y, player.w, player.h)) {
      const dir = player.cx <= this.cx ? -1 : 1;
      const r = hitPlayer(player, level, { x: this.cx, knockback: dir * 300, kind: 'contact', attacker: this });
      if (r !== 'dodged') this._cooldown = STUN_COOLDOWN;
    }
  }

  draw(ctx) {
    if (!this.alive) return;
    const t     = this._t;
    const flash = this._hitFlash > 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * 7);
    // Hit reaction pose (enemy-hit-fx.js) around the feet centre.
    ctx.save(); ctx.translate(this.x + this.w / 2, this.y + this.h); applyHitPose(ctx, this); ctx.translate(-(this.x + this.w / 2), -(this.y + this.h));

    drawGlowRect(ctx, this.x, this.y, this.w, this.h,
      flash ? '#ffffff' : '#2a0010',
      flash ? '#ffffff' : '#ff3355',
      flash ? 20 : 12 * pulse);

    ctx.fillStyle = flash
      ? `rgba(255,255,255,0.9)`
      : `rgba(255,50,80,${0.7 * pulse})`;
    ctx.fillRect(this.x + 3, this.y + 3, this.w - 6, this.h - 6);

    // Eye antennae
    ctx.fillStyle = flash ? '#ffffff' : '#ff88aa';
    ctx.fillRect(this.x + 4,          this.y - 4, 3, 5);
    ctx.fillRect(this.x + this.w - 7, this.y - 4, 3, 5);
    ctx.restore();
    drawHitBurst(ctx, this);
    drawHpBar(ctx, this);
  }
}

// ──────────────────────────────────────────────
// PatrolEnemy: slower patrol, hp=1, drops 1 charge
// ──────────────────────────────────────────────
export class PatrolEnemy {
  constructor({ x, y, patrolLeft, patrolRight, speed = 50 }) {
    this.x           = x;
    this.y           = y;
    this.w           = 20;
    this.h           = 26;
    this.vx          = speed;
    this.patrolLeft  = patrolLeft;
    this.patrolRight = patrolRight;
    this.speed       = speed;
    this._cooldown   = 0;
    this.alive       = true;
    this._t          = 0;
    this.hp          = 1;
    this.maxHp       = 1;
    this._hitFlash   = 0;

    this.drops = [{ type: 'charge', value: 1 }];
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  update(dt) {
    if (!this.alive) return;
    this._t        += dt;
    this._cooldown  = Math.max(0, this._cooldown - dt);
    this._hitFlash  = Math.max(0, this._hitFlash  - dt);
    this.x  += this.vx * dt;
    if (this.x < this.patrolLeft)  { this.x = this.patrolLeft;  this.vx =  this.speed; }
    if (this.x + this.w > this.patrolRight) {
      this.x = this.patrolRight - this.w; this.vx = -this.speed;
    }
  }

  overlaps(px, py, pw, ph) {
    return !(this.x + this.w <= px || this.x >= px + pw ||
             this.y + this.h <= py || this.y >= py + ph);
  }

  hit(level) {
    if (!this.alive) return;
    this.hp--;
    this._hitFlash = 0.25;
    this._whiteT = WHITE_FLASH;   // white silhouette for sprite drawers (Req 16.3)
    if (this.hp <= 0) {
      this.alive = false;
      _resolveDrops(this.drops, this.cx, this.cy, level);
    }
  }

  tryContact(player, level) {
    if (!this.alive || this._cooldown > 0) return;
    if (this.overlaps(player.x, player.y, player.w, player.h)) {
      const dir = player.cx <= this.cx ? -1 : 1;
      const r = hitPlayer(player, level, { x: this.cx, knockback: dir * 300, kind: 'contact', attacker: this });
      if (r !== 'dodged') this._cooldown = STUN_COOLDOWN;
    }
  }

  draw(ctx) {
    if (!this.alive) return;
    const t     = this._t;
    const flash = this._hitFlash > 0;
    const pulse = 0.6 + 0.4 * Math.sin(t * 5);
    // Hit reaction pose (enemy-hit-fx.js) around the feet centre.
    ctx.save(); ctx.translate(this.x + this.w / 2, this.y + this.h); applyHitPose(ctx, this); ctx.translate(-(this.x + this.w / 2), -(this.y + this.h));

    drawGlowRect(ctx, this.x, this.y, this.w, this.h,
      flash ? '#ffffff' : '#1a0d00',
      flash ? '#ffffff' : '#ff7733',
      flash ? 18 : 10 * pulse);

    ctx.fillStyle = flash
      ? `rgba(255,255,255,0.9)`
      : `rgba(255,120,50,${0.65 * pulse})`;
    ctx.fillRect(this.x + 3, this.y + 3, this.w - 6, this.h - 6);

    const ex = this.vx > 0 ? this.x + this.w - 5 : this.x + 3;
    ctx.fillStyle = flash ? '#ffffff' : '#ffaa66';
    ctx.fillRect(ex, this.y + 8, 3, 3);
    ctx.restore();
    drawHitBurst(ctx, this);
    drawHpBar(ctx, this);
  }
}

// The shared HP bar (white lag segment, fade-out after the last hit) is
// drawHpBar in hit-fx.js (combat-movement-v2 Req 16.7). It replaced the local
// _drawHpBar here, which drew at all HP (a full bar on every undamaged enemy).

// ──────────────────────────────────────────────
// Checkpoint: flag pole — saves respawn position
// ──────────────────────────────────────────────
// Sprite art (Chief-supplied 2026-09-12, "checkpoint_flag"): a 9-frame LED sign.
//   frame 0      = DARK / inactive panel   (byte-identical to the pack's
//                  powered_off_led_pane.png, verified by hash — one set covers
//                  both states, so there is no separate dead file to drift)
//   frames 1..8  = "GAME SAVED" lit, flickering
// All 9 frames are 128x128 with an identical opaque bbox of 17,10..103,117
// (87x108) — measured, so the anchor constants below are derived from real
// pixels rather than guessed padding.
const CP_FRAMES   = 9;
const CP_ART_H    = 56;            // on-screen height of the sign art (~1.9x player)
const CP_SRC      = 128;           // source canvas is square
const CP_BOX_H    = 108;           // measured art height inside the canvas
const CP_BOX_CX   = 60;            // measured art centre x inside the canvas
const CP_BOX_BOT  = 117;           // measured art bottom y inside the canvas
const CP_SCALE    = CP_ART_H / CP_BOX_H;
const CP_DEST     = Math.round(CP_SRC * CP_SCALE);        // dest square size
const CP_OFF_X    = Math.round(CP_BOX_CX  * CP_SCALE);    // centre-x offset
const CP_OFF_Y    = Math.round(CP_BOX_BOT * CP_SCALE);    // ground-align offset
const CP_FPS      = 8;             // matches the generator's flicker cadence

export class Checkpoint {
  constructor({ x, y, style = null }) {
    this.x         = x;   // world-space center x
    this.y         = y;   // top of player standing here (ground level)
    this.activated = false;
    this._animT    = 0;
    this._range    = 40;  // px horizontal trigger zone
    // Vertical trigger zone. One tile (32px) of slack so uneven footing, the hover bob
    // and sub-pixel landing jitter still count as standing at the flag, while any OTHER
    // floor in the same column does not. Level6's nearest wrong floor was 128px away, so
    // 32 leaves a 4x margin and is not a number tuned to one level.
    this._vRange   = 32;
    this._frame    = 0;   // 0 = dark; 1..8 cycle once activated
    // style "mior" (12-27): MIOR relay beacon, 32x96, frame 0 off, 1..6 lit. Additive.
    this.style = style === 'mior' ? 'mior' : null;
    this._nFrames = this.style === 'mior' ? 7 : CP_FRAMES;
    // Guarded so importing this module in a plain Node context (no Image stub)
    // can never throw — the draw path falls back to vector art if unloaded.
    this._imgs = typeof Image !== 'undefined'
      ? Array.from({ length: CP_FRAMES }, (_, i) => {
          const img = new Image();
          img.src = this.style === 'mior'
            ? `assets/objects/mior-props/checkpoint_beacon/frame_${String(Math.min(i, 6)).padStart(3, '0')}.png`
            : `assets/objects/checkpoint_flag/frame_${String(i).padStart(3, '0')}.png`;
          return img;
        })
      : [];
  }

  // CHIEF 2026-09-20 03:54: "im hitting the checkpoint on lvl 6 without even touching it;
  // checkpoint logic needs to change to player must run past checkpoint to activate it"
  //
  // The old test was `|player.cx - this.x| < 40 && player.grounded` — X ONLY, with no Y
  // component whatsoever. That was harmless while every level was one screen tall, because
  // being in the column basically meant being at the flag. On a vertical level it is
  // wrong: measured against Chief's level6, the flag at (640, 576) fires from SIX
  // different rooftops, as much as 384px above or below it. He never went near it.
  //
  // Same Y-unaware shape as the drone vision and the gate blocking before it. Fixing it
  // the same way: require the player to actually BE there, not merely share a column.
  //
  // `this.y` is the ground line the flag stands on (parity asserts checkpoint y+0 ===
  // surface), so the player's FEET must be at that line, not his centre or his head.
  tryActivate(player) {
    if (this.activated) return false;
    if (!player || !player.grounded) return false;
    if (Math.abs(player.cx - this.x) >= this._range) return false;
    // Vertical gate: feet within one tile of the flag's ground line. A player on any
    // other floor in the same column is no longer close enough to count as touching it.
    const feet = player.y + player.h;
    if (Math.abs(feet - this.y) > this._vRange) return false;
    this.activated = true;
    return true;
  }

  update(dt) {
    this._animT += dt;
    // Same model as the generator: frame 0 is the dead state, frames 1-8 cycle
    // only once the thing is live. An inactive checkpoint must never animate.
    if (!this.activated) { this._frame = 0; return; }
    this._frame += dt * CP_FPS;
    if (this._frame >= this._nFrames) this._frame = 1;   // cycle 1..8, never back to 0
    if (this._frame < 1)          this._frame = 1;
  }

  draw(ctx) {
    // ── Sprite path: Chief's checkpoint_flag art ──────────────────────
    const fi  = this.activated ? Math.floor(this._frame) % this._nFrames : 0;
    const img = this._imgs[fi];
    if (this.style === 'mior' && img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      if (this.activated) {
        const p = 0.75 + 0.25 * Math.sin(this._animT * 5);
        const g = ctx.createRadialGradient(this.x, this.y - 74, 2, this.x, this.y - 74, 46);
        g.addColorStop(0, `rgba(114,189,206,${(0.42 * p).toFixed(3)})`);
        g.addColorStop(1, 'rgba(114,189,206,0)');
        ctx.fillStyle = g; ctx.fillRect(this.x - 48, this.y - 122, 96, 96);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, Math.round(this.x - 16), Math.round(this.y - 96), 32, 96);
      ctx.restore();
      return;
    }
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      // NO glow (Chief 2026-09-12). The art already carries its own lighting —
      // an added canvas shadow just smeared a halo around the sign.
      ctx.shadowBlur = 0;
      ctx.drawImage(img, 0, 0, CP_SRC, CP_SRC,
        Math.round(this.x - CP_OFF_X), Math.round(this.y - CP_OFF_Y),
        CP_DEST, CP_DEST);
      ctx.restore();
      return;
    }

    // ── Fallback: original vector flag, if the art has not loaded ─────
    const t       = this._animT;
    const poleTop = this.y - 44;
    const poleBot = this.y + 4;
    ctx.save();

    // Pole
    ctx.strokeStyle = this.activated ? '#44ff88' : '#2a4a5a';
    ctx.lineWidth   = 3;
    ctx.shadowBlur  = this.activated ? 8 : 0;
    ctx.shadowColor = '#44ff88';
    ctx.beginPath();
    ctx.moveTo(this.x, poleBot);
    ctx.lineTo(this.x, poleTop);
    ctx.stroke();

    // Flag
    const pulse = this.activated ? 0.65 + 0.35 * Math.abs(Math.sin(t * 9)) : 0.35;
    ctx.shadowBlur  = this.activated ? 14 * pulse : 0;
    ctx.fillStyle   = this.activated
      ? `rgba(40,220,100,${pulse})`
      : 'rgba(30,60,80,0.7)';
    ctx.beginPath();
    ctx.moveTo(this.x,      poleTop);
    ctx.lineTo(this.x + 18, poleTop + 9);
    ctx.lineTo(this.x,      poleTop + 18);
    ctx.closePath();
    ctx.fill();

    // Base label
    ctx.shadowBlur = 0;
    ctx.fillStyle  = this.activated ? '#44ff88' : '#3a5570';
    ctx.font       = 'bold 8px monospace';
    ctx.textAlign  = 'center';
    ctx.fillText(this.activated ? 'SAVED' : 'CP', this.x, poleBot + 12);
    ctx.restore();
  }
}

// ── MovingPlatform ─────────────────────────────────────────────────────
// Slides horizontally between x1 and x2 at given speed.
// Player stands on top and rides with it.
const CHARGE_PLATFORM_ART = new Image();
CHARGE_PLATFORM_ART.src = 'assets/objects/night-city-props/charge-platform/base.png';

export class MovingPlatform {
  constructor({ x, y, w = 96, h, x1, x2, speed = 80, kind = '', charge = 2 }) {
    this.x  = x;
    this.y  = y;
    this.w  = w;
    this.kind = kind === 'charge-platform' ? kind : '';
    this.h  = Number.isFinite(h) ? h : (this.kind ? 20 : 12);
    this.x1 = Number.isFinite(x1) ? x1 : x - 64;
    this.x2 = Number.isFinite(x2) ? x2 : x + w + 64;
    this.speed = Math.abs(speed);
    this.direction = 1;
    this.max = this.kind ? Math.max(0.01, Number.isFinite(charge) ? charge : 2) : 0;
    this.charge = this.max;
    this.running = !this.kind || this.charge > 0;
    this.drained = this.kind && this.charge <= 0;
    this.vx = this.speed;
    this._t = 0;
    this._reactT = 0;
    this._absorbT = 0;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  get required() { return this.max; }
  get charged() { return this.charge; }

  inRange(px, py) {
    const dx = px - Math.max(this.x, Math.min(px, this.x + this.w));
    const dy = py - Math.max(this.y, Math.min(py, this.y + this.h));
    return Math.hypot(dx, dy) < Math.min(ABSORB_RADIUS, INTERACT_RADIUS);
  }

  promptAnchor() { return { aboveY: this.y - 16, y: this.y - 29 }; }

  drain(amount) {
    if (!this.kind || this.charge <= 0) return 0;
    const actual = Math.min(this.charge, Math.max(0, amount));
    if (actual > 0) {
      this.charge = Math.max(0, this.charge - actual);
      this.drained = this.charge <= 1e-9;
      this.running = false; // Taking any charge brakes the platform immediately.
      this.vx = 0;
      this._absorbT = 0.15;
    }
    return actual;
  }

  receive(amount) {
    if (!this.kind || this.charge >= this.max) return 0;
    const actual = Math.min(this.max - this.charge, Math.max(0, amount));
    this.charge = Math.min(this.max, this.charge + actual);
    this.drained = false;
    this._reactT = 0.15;
    if (this.charge >= this.max - 1e-9) {
      this.charge = this.max;
      this.running = true;
      this.vx = this.speed * this.direction;
    }
    return actual;
  }

  update(dt) {
    this._t += dt;
    this._reactT = Math.max(0, this._reactT - dt);
    this._absorbT = Math.max(0, this._absorbT - dt);
    if (this.kind && !this.running) { this.vx = 0; return; }
    this.vx = this.speed * this.direction;
    this.x += this.vx * dt;
    if (this.x <= this.x1) { this.x = this.x1; this.direction = 1; this.vx = this.speed; }
    if (this.x + this.w >= this.x2) { this.x = this.x2 - this.w; this.direction = -1; this.vx = -this.speed; }
  }

  draw(ctx) {
    if (this.kind) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (CHARGE_PLATFORM_ART.complete && CHARGE_PLATFORM_ART.naturalWidth > 0) {
        ctx.globalAlpha = this.running ? 1 : 0.72;
        ctx.drawImage(CHARGE_PLATFORM_ART, this.x, this.y, this.w, this.h);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = '#18243e'; ctx.fillRect(this.x, this.y, this.w, this.h);
        ctx.fillStyle = '#a251db'; ctx.fillRect(this.x, this.y, this.w, 2);
      }
      // Four pixel poses travel through the cyan conduit. During absorption the
      // pixels withdraw; while charging they race forward until the motor restarts.
      if (this.running || this._reactT > 0 || this._absorbT > 0) {
        const phase = Math.floor(this._t * 12) % 4;
        const span = Math.max(1, this.w - 16);
        ctx.fillStyle = this._absorbT > 0 ? '#b66cff' : '#00dfff';
        for (let i = 0; i < 4; i++) {
          const offset = ((i * 23 + phase * 7) % span);
          ctx.fillRect(Math.round(this.x + 8 + offset), this.y + 4 + (i % 2) * 2, 4, 2);
        }
        ctx.fillStyle = '#c8faff';
        ctx.fillRect(Math.round(this.x + 8 + (phase * 13) % span), this.y + 3, 2, 2);
      }
      ctx.restore();
      return;
    }
    // Main platform body
    ctx.fillStyle = '#2a3a4a';
    ctx.fillRect(this.x, this.y, this.w, this.h);
    // Bright top edge — makes it readable as a surface
    ctx.fillStyle = '#44aadd';
    ctx.fillRect(this.x, this.y, this.w, 3);
    // Side rails
    ctx.fillStyle = '#1a2a3a';
    ctx.fillRect(this.x,               this.y + 3, 6, this.h - 3);
    ctx.fillRect(this.x + this.w - 6,  this.y + 3, 6, this.h - 3);
  }
}

// ── DroneEnemy ─────────────────────────────────────────────────────────
// Hovers and patrols. Uses helicopter drone sprites.
// Switches to shooting animation when player is within 180px.
export class DroneEnemy {
  constructor({ x, y, patrolLeft, patrolRight, speed = 55 }) {
    this.x           = x;
    this.y           = y;
    this._baseY      = y;           // hover oscillates around this
    this.w           = 40;
    this.h           = 36;
    this.vx          = speed;
    this.patrolLeft  = patrolLeft;
    this.patrolRight = patrolRight;
    this.speed       = speed;
    this._cooldown   = 0;
    this.alive       = true;
    this._t          = 0;
    this.hp          = 2;
    this.maxHp       = 2;
    this._hitFlash   = 0;
    this.drops       = [{ type: 'charge', value: 2 }];

    // Load sprite frames
    const load = (anim, count) => Array.from({ length: count }, (_, i) => {
      const img = new Image();
      img.src = `assets/sprites/drone/${anim}/frame_${String(i).padStart(3,'0')}.png`;
      return img;
    });
    this._idleFrames     = load('idle', 9);
    this._shootFrames    = load('shooting', 9);
    this._frame          = 0;
    this._fps            = 12;
    this._shooting       = false;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  overlaps(px, py, pw, ph) {
    return !(this.x + this.w <= px || this.x >= px + pw ||
             this.y + this.h <= py || this.y >= py + ph);
  }

  // ── DRONE COMBAT DIAL (Chief 2026-09-17, vision decoupled ORCHA 12/14) ──
  // One place to retune. Distances in px, times in seconds.
  //
  // WHY visionX AND visionY, NOT ONE RADIUS:
  // Drones fly, the player walks, so in a side-scroller the threat sits
  // permanently ABOVE the target. A symmetric radius spends its whole budget on
  // vertical separation before horizontal distance matters at all. Level 3
  // measured: drone y=200, spawn y=482, centre-to-centre separation 280px against
  // a 220px radius -> the drone could NEVER see the player, at any horizontal
  // distance. Chief: "drone didnt try to chase me."
  //
  // Raising the radius to 320 was REJECTED (ORCHA 12): that also extends
  // horizontal reach to 320 and the drone aggros from off-screen, which is worse.
  // The axes have to be decoupled.
  static CFG = Object.freeze({
    // O10 — CHIEF'S DIAL. He said outright "will test and see how that feels", so
    // these three are expected to move. Keep them together and keep the relationship.
    visionX: 240,       // horizontal reach — roughly one screen-third
    visionY: 340,       // vertical tolerance — covers elevated drone (y=200)
                        // over grounded player (y=482); real gap is 280px
    CHASE_MULT: 1.35,   // chase speed = speed * this
    LEASH: 160,         // may chase this far past patrol bounds before stopping
    FIRE_ARC: 340,      // A13.5: = visionY. 300 left a 40px blind band where drone saw but never shot
    SHOT_CD: 1.1,       // seconds between blasts
    ALERT_TIME: 0.55,   // O9: telegraph. Alert shows for this long BEFORE the
                        // first shot, so being hit has a warning and reads as a
                        // lesson rather than as unfair
    DEAGGRO_TIME: 0.7,  // O9: how long the "lost him" tell stays visible
    B_W: 14, B_H: 6,    // blast size
    B_SPEED: 260,       // blast px/sec
    B_LIFE: 1.6,        // blast lifetime in seconds
  });

  update(dt, level, player) {
    const C = DroneEnemy.CFG;
    if (!this.alive) { this._updateBlasts(dt, level, player); return; }
    this._t        += dt;
    this._cooldown  = Math.max(0, this._cooldown - dt);
    this._hitFlash  = Math.max(0, this._hitFlash  - dt);
    this._shotCd    = Math.max(0, (this._shotCd ?? 0) - dt);

    // ── VISION -> ALERT -> CHASE -> SHOOT ─────────────────────────────
    // CHIEF 2026-09-19 10:38: "the drone does only chase a bit and stays locked to
    // the edge of the next platform ... it should follow the player until the player
    // gets out of its vision for more than x amount ... the drone stops and doesnt
    // move past a certain point".
    //
    // The LEASH clamp is GONE. It pinned the chase to patrolLeft-160 .. patrolRight+160
    // — on Level 3 that is x 240..720, which is the invisible wall he hit. The leash
    // existed for one reason: terrain used to stop at x=1216 with 62% void beyond, so
    // an unleashed drone would fly out over nothing. The 03:28 L3 finish extended
    // terrain to the full declared width (col 99 / x=3200), so that reason is gone and
    // the clamp is now pure obstruction.
    //
    // Replaced by a LEVEL-BOUNDS clamp, which protects the original concern (never
    // leave authored space) without capping pursuit anywhere inside the level.
    //
    // Pursuit also PERSISTS through DEAGGRO_TIME rather than ending the instant sight
    // breaks. Chief: the current timing "is perfect", so DEAGGRO_TIME is untouched at
    // 0.7s — it is now what governs how long he must stay out of sight, instead of
    // only how long the "lost him" tell renders. Without this the drone froze whenever
    // he passed behind any pillar for a single frame.
    //
    // O9 (Chief: "needs an alert animation to know it found u"): aggro is now a
    // THREE-phase state machine, not a boolean. On first sight the drone enters
    // ALERT and cannot fire for ALERT_TIME; only then does it start shooting. Being
    // hit therefore always has a warning, which is what makes Level 3's lesson read
    // as a lesson instead of as unfair. Contrast the F7 fence ruling where
    // immediacy won — here the warning IS the mechanic.
    const canSee   = !!player && this._sees(player, level);
    const wasAggro = this._aggro === true;

    if (canSee && !wasAggro) {
      this._alertT   = C.ALERT_TIME;      // just spotted him — telegraph first
      this._deaggroT = 0;
    } else if (!canSee && wasAggro) {
      this._deaggroT = C.DEAGGRO_TIME;    // lost him — distinct "gave up" tell
      this._alertT   = 0;
    }
    this._aggro    = canSee;
    this._alertT   = Math.max(0, (this._alertT   ?? 0) - dt);
    this._deaggroT = Math.max(0, (this._deaggroT ?? 0) - dt);
    // Armed only once the telegraph has elapsed.
    const armed = canSee && this._alertT <= 0;

    // `pursuing` is the chase gate: in sight, OR within the de-aggro grace window.
    // Firing stays gated on `armed` (which requires canSee), so the drone follows
    // through a brief break in sight but never shoots at where it guesses he is.
    //
    // `!!player` is LOAD-BEARING, not defensive noise. Without it the grace window
    // could enter this branch on a frame where the caller passed no player at all and
    // `player.cx` threw a TypeError mid-chase. My own suite caught that before it
    // shipped — the level-complete and death frames legitimately tick with no player.
    const pursuing = !!player && (canSee || this._deaggroT > 0);

    if (pursuing) {
      const dir = Math.sign(player.cx - this.cx) || 1;
      // Level bounds, not patrol bounds. `level.pxW` is the authored width; the
      // fallback keeps the old behaviour if a caller ever omits the level, rather
      // than letting the drone run to infinity.
      const minX = 0;
      const maxX = (level && level.pxW ? level.pxW : this.patrolRight + C.LEASH) - this.w;
      this.x  = Math.max(minX, Math.min(maxX, this.x + dir * this.speed * C.CHASE_MULT * dt));
      this.vx = dir * this.speed;                  // keeps the sprite facing correctly
      if (armed && this._shotCd <= 0 && Math.abs(player.cy - this.cy) < C.FIRE_ARC) {
        this._fire(dir, player);
        this._shotCd = C.SHOT_CD;
      }
    } else {
      // O12: smooth patrol return -- no instant clamp. If the drone chased past its
      // patrol bounds (up to LEASH px), move back at most speed*dt per frame.
      // A hard clamp here was the one-frame teleport Chief reported on de-aggro.
      if (this.x < this.patrolLeft) {
        this.vx = this.speed;
        this.x  = Math.min(this.x + this.speed * dt, this.patrolLeft);
      } else if (this.x + this.w > this.patrolRight) {
        this.vx = -this.speed;
        this.x  = Math.max(this.x - this.speed * dt, this.patrolRight - this.w);
      } else {
        this.x += this.vx * dt;
        if (this.x < this.patrolLeft)           { this.x = this.patrolLeft;           this.vx =  this.speed; }
        if (this.x + this.w > this.patrolRight) { this.x = this.patrolRight - this.w; this.vx = -this.speed; }
      }
    }

    this.y = this._baseY + Math.sin(this._t * 2.5) * 8;   // hover bob

    // The 9 shooting frames are for FIRING, not for noticing (ORCHA 12 §3), so the
    // shooting pose follows `armed`, never the alert phase.
    this._shooting = armed;
    this._frame += dt * this._fps;
    if (this._frame >= 9) this._frame = 0;

    this._updateBlasts(dt, level, player);
  }

  // Decoupled axes (ORCHA 12/14). NOT a radius — see the CFG comment for why a
  // symmetric radius is structurally wrong for a flying threat over a walking
  // target. Rectangular test: generous vertically, tight horizontally.
  //
  // O10 / ORCHA 18 — TERRAIN-BLOCKED and NARROW, per Chief: "notices me through the
  // floor - big no no; it should only notice me if im on the same horizontal axis as
  // me and x tiles away". Kiro's earlier "leave terrain-awareness alone" ruling is
  // REVERSED — he saw it matter in play.
  //
  // This is ONE loop scoped to drone sensing, not a general raycast engine. Do not
  // generalise it.
  _sees(player, level) {
    const C = DroneEnemy.CFG;
    if (Math.abs(player.cx - this.cx) >= C.visionX) return false;
    if (Math.abs(player.cy - this.cy) >= C.visionY) return false;
    return this._hasLineOfSight(player, level);
  }

  // Walks the line from drone centre to player centre sampling level.tileAt(). Any
  // solid sample between them breaks sight. Solidity uses the SAME rule as
  // Level.solidAt (v === 1 || v >= 10) so tile 2 one-way platforms stay see-through,
  // which is correct: you can see someone through a platform you can jump up into.
  //
  // Endpoints are deliberately skipped — the drone's own tile and the player's own
  // tile must never block, or a drone hugging a ceiling would blind itself.
  //
  // Fails OPEN when no level is supplied, so any caller without terrain data behaves
  // exactly as before rather than going silently blind. The suite always drives this
  // through Level.update, which does supply it.
  _hasLineOfSight(player, level) {
    if (!level || typeof level.tileAt !== 'function') return true;
    const x0 = this.cx, y0 = this.cy;
    const dx = player.cx - x0, dy = player.cy - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return true;
    const steps = Math.ceil(dist / 8);          // ~8px sampling, <= ~40 samples here
    for (let i = 1; i < steps; i++) {
      const t  = i / steps;
      const v  = level.tileAt(Math.floor((x0 + dx * t) / TILE), Math.floor((y0 + dy * t) / TILE));
      if (v === 1 || v >= 10) return false;
    }
    return true;
  }

  // O9 tell state, exposed so tests assert STATE rather than pixels — the same
  // reasoning as PowerGate.visualState (ORCHA 06).
  get alertState() {
    if (!this.alive)          return 'dead';
    if ((this._alertT ?? 0) > 0)   return 'alert';      // spotted, not yet firing
    if (this._aggro)          return 'engaged';         // armed and shooting
    if ((this._deaggroT ?? 0) > 0) return 'lost';       // gave up, still showing it
    return 'patrol';
  }

  // Blasts are AIMED, not purely horizontal. A flying drone shooting level would
  // send every shot over a grounded player's head — the third form of the same
  // flying-vs-walking mismatch. Velocity is normalised so the blast speed is
  // constant regardless of angle.
  _fire(dir, player) {
    const C = DroneEnemy.CFG;
    // Muzzle: offset along the FIRING DIRECTION, not blindly along X.
    // A blind `cx + dir*w/2` muzzle put the blast 8px right of centre while the aim
    // vector was computed FROM cx — so a near-vertical shot at a player directly
    // below travelled down x=544 while the player box spanned 512..536 and missed
    // by 8px, every time. Traced frame-by-frame; the blast passed clean beside him.
    let ax = dir, ay = 0;
    if (player) {
      const dx = player.cx - this.cx, dy = player.cy - this.cy;
      const len = Math.hypot(dx, dy) || 1;
      ax = dx / len; ay = dy / len;
    }
    const muzzle = this.w / 2;
    this._blasts = this._blasts || [];
    this._blasts.push({
      x: this.cx + ax * muzzle - C.B_W / 2,
      y: this.cy + ay * muzzle - C.B_H / 2,
      vx: ax * C.B_SPEED,
      vy: ay * C.B_SPEED,
      life: C.B_LIFE, dir, seed: nextShotSeed(),
    });
  }

  // Blasts live ON THE DRONE, not on the level. Self-contained: no level-schema
  // field and no level.js wiring, so an absent `enemies` array still means exactly
  // zero behavioural change for every existing level.
  _updateBlasts(dt, level, player) {
    if (!this._blasts || !this._blasts.length) return;
    const C = DroneEnemy.CFG;
    for (const b of this._blasts) {
      b.x += b.vx * dt;
      b.y += (b.vy || 0) * dt;      // aimed blasts descend; `|| 0` keeps old flat
                                    // blasts valid if any are mid-flight on reload
      b.life -= dt;
      const bx = b.x + C.B_W / 2, by = b.y + C.B_H / 2;
      trackTrail(b, bx, by, 7);
      // Blasts stop on walls, crates and closed gates now (they used to fly through), with an impact.
      if (weaponBlocked(level, bx, by)) {
        const l = Math.hypot(b.vx, b.vy || 0) || 1;
        impact(bx, by, { nx: -b.vx / l, ny: -(b.vy || 0) / l, pal: HOSTILE_PALETTES.blast, power: 0.8, sound: 'blast-wall' });
        b.life = 0; continue;
      }
      if (b.life <= 0) { fizzle(bx, by, HOSTILE_PALETTES.blast, { sound: null }); continue; }
      if (!player) continue;
      // A hit routes through the SAME player methods contact damage uses, so a
      // blast cannot invent its own energy path (single-authority rule).
      const hit = !(b.x + C.B_W <= player.x || b.x >= player.x + player.w ||
                    b.y + C.B_H <= player.y || b.y >= player.y + player.h);
      if (hit && this._cooldown <= 0) {
        // Routed through hitPlayer so block and dash apply (combat-movement-v2);
        // upstream's player impact plays only when the blast actually met the Hero.
        const r = hitPlayer(player, level, { x: this.cx, knockback: b.dir * 260, kind: 'shot', attacker: this });
        if (r !== 'dodged') {
          this._cooldown = STUN_COOLDOWN;
          const l = Math.hypot(b.vx, b.vy || 0) || 1;
          impact(bx, by, { nx: -b.vx / l, ny: -(b.vy || 0) / l, pal: HOSTILE_PALETTES.blast, power: 1, surface: 'player', sound: null });
        }
        b.life = 0;   // a blocked or dodged blast is still consumed, as before
      }
    }
    this._blasts = this._blasts.filter(b => b.life > 0);
  }

  drawBlasts(ctx) {
    if (!this._blasts || !this._blasts.length) return;
    const C = DroneEnemy.CFG;
    // Procedural blast. The PixelLab sprite (job 377c6617) GENERATED fine but their
    // MCP cannot return a COMPLETED image — every response carrying one fails with
    // "Value is not JSON serializable: dict". This matches the vector-fallback
    // pattern used throughout this codebase; drop the PNG in here when retrievable
    // and nothing else needs to change.
    // Projectile FX pass (2026-12-25): a hot slug oriented along its flight, with a stepped ember trail,
    // a flicker and a per-shot size, instead of one flat orange box.
    const p = HOSTILE_PALETTES.blast, t = this._t || 0;
    for (const b of this._blasts) {
      const seed = b.seed || 1, bx = b.x + C.B_W / 2, by = b.y + C.B_H / 2;
      const a = Math.atan2(b.vy || 0, b.vx), s = 0.9 + hash01(seed, 1) * 0.3;
      const fl = 1 + (hash01(seed, Math.floor(t * 30)) - 0.5) * 0.25;
      ctx.save();
      ctx.globalAlpha = Math.min(1, b.life * 4);      // fade as it expires
      drawTrail(ctx, trailOf(b), p, seed, t, { skip: 6, width: 4, amp: 1.5, forks: false });
      pixGlow(ctx, bx, by, 10 * s, p.mid, 0.14);
      ctx.translate(Math.round(bx), Math.round(by));
      ctx.rotate(a);
      const L = Math.round(C.B_W * s * fl), H = Math.round(C.B_H * s);
      ctx.fillStyle = p.deep; ctx.fillRect(-L / 2 - 3, -H / 2, L + 3, H);
      ctx.fillStyle = p.mid;  ctx.fillRect(-L / 2, -H / 2 + 1, L, H - 2);
      ctx.fillStyle = p.hot;  ctx.fillRect(-L / 4, -H / 2 + 1, L * 0.7, H - 2);
      ctx.fillStyle = p.core; ctx.fillRect(L / 4 - 1, -1, Math.max(3, L * 0.3), 2);
      ctx.restore();
    }
  }

  hit(level) {
    if (!this.alive) return;
    this.hp--;
    this._hitFlash = 0.25;
    this._whiteT = WHITE_FLASH;   // white silhouette for sprite drawers (Req 16.3)
    if (this.hp <= 0) {
      this.alive = false;
      _resolveDrops(this.drops, this.cx, this.cy, level);
    }
  }

  tryContact(player, level) {
    // `!player` guard: PRE-EXISTING latent crash, not introduced by the chase change.
    // Level.update calls e.tryContact(player, this) unconditionally, so any frame that
    // ticks the level without a player (level-complete, death, menu) dereferenced null
    // here. Found by a chase test that passes null for one frame to simulate a sight
    // break. Same class as the one in update(); both are guarded now.
    if (!this.alive || this._cooldown > 0 || !player) return;
    const dx = player.cx - this.cx, dy = player.cy - this.cy;
    this._shooting = Math.sqrt(dx*dx + dy*dy) < 180;
    if (this.overlaps(player.x, player.y, player.w, player.h)) {
      const dir = player.cx <= this.cx ? -1 : 1;
      const r = hitPlayer(player, level, { x: this.cx, knockback: dir * 300, kind: 'contact', attacker: this });
      if (r !== 'dodged') this._cooldown = STUN_COOLDOWN;
    }
  }

  // ── O9 ALERT TELL (Chief: "needs an alert animation to know it found u") ──
  // Procedural, per the ruling not to block on art — same precedent as the one-way
  // platform markers. If Chief supplies an alert sprite it drops in here.
  //
  // Three readable states, deliberately different in SHAPE not just colour: colour
  // alone has already misled twice on this project (switch_destroyed measured as the
  // greenest sprite, fence_dead brighter than the live frames).
  //   alert    a rising exclamation mark + expanding ring, before the first shot
  //   engaged  a steady underline bar, so "it is still on me" stays legible
  //   lost     a shrinking, fading ring — the drone gave up
  drawTell(ctx) {
    const C = DroneEnemy.CFG;
    const st = this.alertState;
    if (st === 'patrol' || st === 'dead') return;
    const cx = this.cx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (st === 'alert') {
      const p    = 1 - (this._alertT / C.ALERT_TIME);      // 0 -> 1 over the telegraph
      const rise = 10 * (1 - p);                            // pops up as it resolves
      const y    = this.y - 12 - rise;
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(this._t * 30);   // urgent flicker
      ctx.shadowBlur  = 12; ctx.shadowColor = '#ff3344';
      ctx.fillStyle   = '#ff4455';
      ctx.fillRect(cx - 2, y, 4, 9);                        // exclamation stem
      ctx.fillRect(cx - 2, y + 11, 4, 3);                   // exclamation dot
      ctx.globalAlpha = (1 - p) * 0.8;                      // ring expands and fades
      ctx.strokeStyle = '#ff3344'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, this.cy, 14 + p * 26, 0, Math.PI * 2); ctx.stroke();
    } else if (st === 'engaged') {
      ctx.globalAlpha = 0.85;
      ctx.shadowBlur  = 8; ctx.shadowColor = '#ff5522';
      ctx.fillStyle   = '#ff5522';
      ctx.fillRect(cx - 10, this.y - 7, 20, 3);             // steady "locked on" bar
    } else if (st === 'lost') {
      const p = this._deaggroT / C.DEAGGRO_TIME;            // 1 -> 0
      ctx.globalAlpha = p * 0.7;
      ctx.strokeStyle = '#66ddff'; ctx.lineWidth = 2;       // cool colour = disengaged
      ctx.beginPath(); ctx.arc(cx, this.cy, 6 + p * 12, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  draw(ctx) {
    // Blasts draw FIRST and outside the alive check, so a blast already in flight
    // still renders (and still lands) after the player kills the drone. Killing the
    // shooter mid-shot should not make an incoming blast silently vanish.
    this.drawBlasts(ctx);
    if (!this.alive) return;
    // Shooting pose while aggroed (Chief 2026-09-17). This line previously read
    //   const frames = this._idleFrames;  // shooting anim disabled until fixed
    // so all 9 shooting frames were loaded on every drone and never once drawn.
    const frames = (this._shooting && this._shootFrames) ? this._shootFrames : this._idleFrames;
    const fi     = Math.floor(this._frame) % 9;
    const img    = frames[fi];
    const flash  = this._hitFlash > 0;

    ctx.save();
    ctx.translate(this.x + this.w / 2, this.y + this.h); applyHitPose(ctx, this); ctx.translate(-(this.x + this.w / 2), -(this.y + this.h));
    // Flip horizontally when moving left
    if (this.vx < 0) {
      ctx.translate(this.x + this.w / 2, 0);
      ctx.scale(-1, 1);
      ctx.translate(-(this.x + this.w / 2), 0);
    }
    if (img && img.complete && img.naturalWidth > 0) {
      drawReactSprite(ctx, img, this.x, this.y, this.w, this.h, this);
    } else {
      ctx.fillStyle = '#884400';
      ctx.fillRect(this.x, this.y, this.w, this.h);
    }
    ctx.restore();

    // Tell draws AFTER ctx.restore() so the horizontal flip above cannot mirror it —
    // a mirrored exclamation mark reads as a glitch.
    this.drawTell(ctx);
    drawHitBurst(ctx, this);
    drawHpBar(ctx, this);
  }
}

// ── Crate (conductive, pushable) ───────────────────────────────────────
// ORDER CRATE_TIMED System 1, semantics ratified in docs/rulings/KIRO_RULING_CRATE_TIMED_V1.md.
//
// D1: a crate is a PURE CONDUIT with ZERO capacity. It never stores, buffers or
//     leaks energy — what enters passes straight through to the device it
//     bridges, or is refused at the door. It is a wire, not a power bank.
//     There is deliberately no `charge` field on this class.
// D6: pushed horizontally by walking into it. No lift, no carry, no grab.
// D7: solid to the player and to enemies; crates block each other.
export class Crate {
  constructor({ id, x, y, w = CRATE_SIZE, h = CRATE_SIZE }) {
    this.id       = id;
    this.x        = x;
    this.y        = y;
    this.w        = w;
    this.h        = h;
    this.vy       = 0;
    this.grounded = false;
    this._bridgeFx = 0;   // brief flash while energy is passing through
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  // ── D2: contact test — AABB overlap, crate box inflated by CRATE_CONTACT_PAD ──
  touches(dev) {
    const p = CRATE_CONTACT_PAD;
    return this.x - p          < dev.x + dev.w &&
           this.x + this.w + p > dev.x &&
           this.y - p          < dev.y + dev.h &&
           this.y + this.h + p > dev.y;
  }

  // ── D5 (Kiro VETO of first-in-order): resolve what this crate bridges ──
  // Returns { state, target, all } where state is:
  //   'ok'        exactly one eligible device      → conduct into it
  //   'none'      bridges nothing                  → refuse, HUD NOT CONNECTED
  //   'ambiguous' touching 2+ eligible devices     → REFUSE + warn (never guess)
  //
  // Delivery eligibility is GATES + SWITCHES ONLY. ElectricalSource has no
  // receive() method (only drain()), so including it would throw TypeError at
  // runtime — Kiro caught this on paper before implementation.
  // Absorb-through-crate is explicitly deferred to v2.
  //
  // Devices already finished (open gate / switch already on) are skipped: they
  // are not valid targets, and counting them would raise spurious ambiguity for
  // a crate parked next to something already solved.
  //
  // blockOnly gates are EXCLUDED. blockOnly means "switch-only gate; the player
  // cannot discharge into it directly" — letting a crate bridge into one would
  // launder energy around that authoring intent. Derived from the documented
  // meaning of blockOnly, not from the order text; flagged in the report.
  bridgeTarget(level) {
    const hits = [];
    for (const g of level.gates) {
      if (g.open || g.blockOnly) continue;
      if (this.touches(g)) hits.push(g);
    }
    for (const sw of level.switches) {
      if (sw.on) continue;
      if (this.touches(sw)) hits.push(sw);
    }
    if (hits.length === 0) return { state: 'none',      target: null,    all: hits };
    if (hits.length > 1)   return { state: 'ambiguous', target: null,    all: hits };
    return                        { state: 'ok',        target: hits[0], all: hits };
  }

  // ── D6: horizontal push, all-or-nothing ──
  // Returns the dx actually applied (0 = blocked). All-or-nothing is safe at
  // 60fps because per-frame deltas are a few px; it guarantees a crate can never
  // end up partially inside geometry.
  tryMoveX(dx, level) {
    if (dx === 0) return 0;
    const nx = this.x + dx;
    if (nx < 0 || nx + this.w > level.pxW) return 0;      // level edge
    if (this._blockedAt(nx, this.y, level)) return 0;
    this.x = nx;
    return dx;
  }

  _overlaps(nx, ny, r) {
    return nx < r.x + r.w && nx + this.w > r.x &&
           ny < r.y + r.h && ny + this.h > r.y;
  }

  _blockedAt(nx, ny, level) {
    const tL = Math.floor(nx / TILE);
    const tR = Math.floor((nx + this.w - 1) / TILE);
    const tT = Math.floor(ny / TILE);
    const tB = Math.floor((ny + this.h - 1) / TILE);
    for (let tx = tL; tx <= tR; tx++) {
      for (let ty = tT; ty <= tB; ty++) {
        if (level.solidAt(tx, ty)) return true;
      }
    }
    for (const g of level.gates) {                 // a CLOSED gate is a wall
      if (!g.open && this._overlaps(nx, ny, g)) return true;
    }
    for (const c of level.crates) {                // crates block each other
      if (c !== this && this._overlaps(nx, ny, c)) return true;
    }
    return false;
  }

  // ── Gravity + resting ──
  update(dt, level) {
    this._bridgeFx = Math.max(0, this._bridgeFx - dt);
    this.vy = Math.min(this.vy + GRAVITY * dt, 700);

    const prevBottom = this.y + this.h;
    this.y += this.vy * dt;
    this.grounded = false;

    if (this.vy >= 0) {
      const tL   = Math.floor(this.x / TILE);
      const tR   = Math.floor((this.x + this.w - 1) / TILE);
      const tBot = Math.floor((this.y + this.h - 1) / TILE);

      for (let tx = tL; tx <= tR; tx++) {                    // solid tiles
        if (level.solidAt(tx, tBot)) { this._land(tBot * TILE); break; }
      }
      if (!this.grounded) {                                  // one-way (tile 2), from above only
        for (let tx = tL; tx <= tR; tx++) {
          if (level.tileAt(tx, tBot) === 2) {
            const surf = tBot * TILE;
            if (prevBottom <= surf + 8) { this._land(surf); break; }
          }
        }
      }
      if (!this.grounded) {                                  // stack on another crate
        for (const c of level.crates) {
          if (c === this) continue;
          if (this.x < c.x + c.w && this.x + this.w > c.x &&
              prevBottom <= c.y + 8 && this.y + this.h >= c.y) { this._land(c.y); break; }
        }
      }
      if (!this.grounded) {                                  // rest on a mover (no carry — D6a)
        for (const pl of level.platforms) {
          if (this.x < pl.x + pl.w && this.x + this.w > pl.x &&
              prevBottom <= pl.y + 8 && this.y + this.h >= pl.y) { this._land(pl.y); break; }
        }
      }
    }
    if (this.y < 0) { this.y = 0; this.vy = 0; }
  }

  _land(surfaceY) {
    this.y        = surfaceY - this.h;
    this.vy       = 0;
    this.grounded = true;
  }

  // Solid AABB for player/enemy resolution (same shape as PowerGate.blocks)
  blocks(rx, ry, rw, rh) {
    return !(rx + rw <= this.x || rx >= this.x + this.w ||
             ry + rh <= this.y || ry >= this.y + this.h);
  }

  // Procedural art — no new asset dependency (same approach as MovingPlatform).
  draw(ctx) {
    const x = Math.round(this.x), y = Math.round(this.y);
    ctx.save();
    ctx.fillStyle = '#4a3a2a';                       // body
    ctx.fillRect(x, y, this.w, this.h);
    ctx.fillStyle = '#6a5238';                       // top face
    ctx.fillRect(x, y, this.w, 4);
    ctx.strokeStyle = '#2a1d12';                     // frame
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, this.w - 2, this.h - 2);
    ctx.beginPath();                                 // diagonal brace
    ctx.moveTo(x + 2, y + this.h - 2);
    ctx.lineTo(x + this.w - 2, y + 2);
    ctx.strokeStyle = '#3a2a1c';
    ctx.stroke();
    // Copper contacts — reads as "this thing conducts"
    ctx.fillStyle = '#cc8844';
    ctx.fillRect(x, y + this.h / 2 - 3, 3, 6);
    ctx.fillRect(x + this.w - 3, y + this.h / 2 - 3, 3, 6);
    if (this._bridgeFx > 0) {                        // energy passing through
      ctx.globalAlpha = Math.min(1, this._bridgeFx * 3);
      ctx.shadowBlur  = 16;
      ctx.shadowColor = '#cc44ff';
      ctx.fillStyle   = 'rgba(204,68,255,0.35)';
      ctx.fillRect(x, y, this.w, this.h);
    }
    ctx.restore();
  }
}

// ── Chest ──────────────────────────────────────────────────────────────
// docs/reference/ORCHA_CHEST_V1_SEMANTICS.md, fully ratified by Chief 2026-09-18, plus
// docs/rulings/CHIEF_RULING_CHEST_PIP_RESERVE.md which amended decision 7.
//
// D1 costs 2 charge to open (his override of my free-to-open proposal — and his
//    version is better: the player spends twice and is well rewarded, so
//    "spend to gain" is unmistakable. Level 2 margin goes 0 -> +8.)
// D3 rewards ONE BANKED PIP placed directly in the reserve. Reward 10 == MAX_CHARGE
//    == one pip, so no conversion arithmetic exists to get wrong.
// D4 opens ONCE and latches.
// D5 the `opened` flag is snapshotted, which gives exactly Chief's rule: die
//    before a checkpoint and it reopens; cross a checkpoint first and it stays open.
// D6 hold SPACE within INTERACT_RADIUS, like every other device.
// D7 reward routes through player.bankPip() — a new AUTHORITY ENTRY POINT, not a
//    bypass. The bar is never touched. That invariant IS the ruling.
//
// Art: assets/objects/chest/, geometry measured in its GEOMETRY.md. Sequence is
// closed -> opening/frame_000..008 -> open_empty, and it never loops back.
// frame_000 IS a real frame in this pack (hash-verified, unlike fence/switch/gate).
const CHEST_CANVAS  = 128;
const CHEST_SRC_X   = 12;   // content box, uniform on all 11 files
const CHEST_SRC_Y   = 12;
const CHEST_SRC_W   = 104;
const CHEST_SRC_H   = 104;
const CHEST_FRAMES  = 9;    // 000..008 — a real 9-frame animation here
const CHEST_FPS     = 12;
// On-screen draw size. Chief's dial, same pattern as GATE_DRAW_W/H.
const CHEST_DRAW_W  = 36;   // Chief resize: was 52 (3-block visual) -> 36 (2-block visual)
const CHEST_DRAW_H  = 36;
const _chestImg = (p) => { const i = new Image(); i.src = `assets/objects/chest/${p}`; return i; };
const CHEST_ART = {
  closed: _chestImg('closed.png'),
  empty:  _chestImg('open_empty.png'),
  opening: Array.from({ length: CHEST_FRAMES }, (_, k) => _chestImg(`opening/frame_${String(k).padStart(3,'0')}.png`)),
};
const NIGHT_CITY_CHEST_REWARDS = Object.freeze({
  'street-cache': 5,
  'relay-case': 10,
  'capacitor-vault': 20,
});
const NIGHT_CITY_CHEST_ART = Object.fromEntries(Object.keys(NIGHT_CITY_CHEST_REWARDS).map(variant => {
  const img = file => _chestImg(`night-city/${variant}/${file}.png`);
  return [variant, { closed: img('closed'), opening: [img('opening_1'), img('opening_2')], empty: img('open_empty') }];
}));

// Pixel-only charge overlays. Each chest has a different electrical path, so
// charging reads as current flowing through that chest rather than a generic glow.
function drawNightCityChestCharge(ctx, box, variant, frame) {
  const px = (x, y, w = 2, h = 2) => ctx.fillRect(box.dX + x, box.dY + y, w, h);
  if (variant === 'street-cache') {
    // Cyan circuit trace runs left-to-right across the small street cache.
    ctx.fillStyle = '#063c60';
    px(6, 26, 2, 15); px(40, 26, 2, 15);
    ctx.fillStyle = '#00d9ff';
    for (let i = 0; i < 4; i++) px(8 + ((i + frame) % 4) * 8, 24 + (i % 2) * 2, 5, 2);
    px(8, 32 + frame * 2, 3, 2); px(38, 38 - frame * 2, 3, 2);
    ctx.fillStyle = '#c2faff';
    px(12 + frame * 8, 24, 2, 2);
  } else if (variant === 'relay-case') {
    // Violet relay sparks rotate around the center lock in four distinct poses.
    const sparks = [[21, 10], [37, 25], [24, 37], [8, 25]];
    ctx.fillStyle = '#8a3cff';
    for (let i = 0; i < sparks.length; i++) {
      const [x, y] = sparks[(i + frame) % sparks.length];
      px(x, y, 2, 5); px(x - 2, y + 2, 6, 2);
    }
    ctx.fillStyle = '#f2b6ff';
    const [x, y] = sparks[frame];
    px(x, y + 2, 2, 2);
    px(21 + (frame % 2) * 3, 26, 3, 2);
  } else if (variant === 'capacitor-vault') {
    // Amber terminals alternate; a short cyan arc bridges the vault contacts.
    ctx.fillStyle = '#ff9e2c';
    px(8, 28 + (frame % 2) * 2, 3, 9);
    px(37, 28 + ((frame + 1) % 2) * 2, 3, 9);
    ctx.fillStyle = '#00ddff';
    const arc = [[12, 27], [18, 24], [25, 28], [32, 25]];
    for (let i = 0; i < arc.length; i++) {
      const [x, y] = arc[i];
      px(x, y + ((i + frame) % 2) * 2, 6, 2);
    }
    ctx.fillStyle = '#fff3b0';
    px(18 + frame * 4, 23 + (frame % 2) * 2, 2, 2);
  }
}

export class Chest {
  constructor({ id, x, y, cost = 2, reward, variant = null, opened = false }) {
    this.id     = id;
    this.x      = x;
    this.y      = y;
    this.w      = 32;          // hitbox; the sprite draws larger, like every device
    this.h      = 32;
    this.cost   = cost;
    this.variant = Object.hasOwn(NIGHT_CITY_CHEST_REWARDS, variant) ? variant : null;
    this.reward = Number.isFinite(reward) ? reward : (this.variant ? NIGHT_CITY_CHEST_REWARDS[this.variant] : 10);
    this.opened = opened;      // latched, and snapshotted (D4 + D5)
    this.charged = 0;          // accumulated toward `cost` while holding SPACE
    this._openT  = 0;          // animation clock, only runs after opening
    this._refusedFx = 0;       // brief tell when a full reserve refuses the open
    this._chargeFx = 0;        // only visible during an active transfer
    this._chargeFxT = 0;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  // `required` aliases `cost` so a chest flows through the EXISTING SPACE-charge
  // path in player._updateDischarge with no second transfer implementation. That
  // path already reads `target.required - target.charged` and calls
  // `target.receive(n)`, and its own comment states there is deliberately no second
  // transfer path for crates — the same reasoning applies here.
  get required() { return this.cost; }

  // Same content-box crop the gate uses: excludes the uniform 12px bottom pad so
  // the artwork grounds exactly on (y + h). Uniform across every frame, so this is
  // NOT per-frame bbox anchoring and §6.2 stays intact.
  spriteBox() {
    const drawSize = this.variant ? 48 : CHEST_DRAW_W;
    return {
      dX: Math.round(this.cx - drawSize / 2),
      dY: (this.y + this.h) - drawSize,
      dW: drawSize, dH: drawSize,
    };
  }

  // Exposed so tests assert STATE, not pixels (the PowerGate.visualState pattern).
  get visualState() {
    if (this.opened && this._openT >= CHEST_FRAMES / CHEST_FPS) return 'empty';
    if (this.opened) return 'opening';
    return 'closed';
  }

  frameFor(state) {
    if (this.variant) {
      const art = NIGHT_CITY_CHEST_ART[this.variant];
      if (state === 'empty') return art.empty;
      if (state === 'opening') return art.opening[Math.min(art.opening.length - 1, Math.floor(this._openT * CHEST_FPS * art.opening.length / CHEST_FRAMES))];
      return art.closed;
    }
    if (state === 'empty')   return CHEST_ART.empty;
    if (state === 'opening') return CHEST_ART.opening[Math.min(CHEST_FRAMES - 1, Math.floor(this._openT * CHEST_FPS))];
    return CHEST_ART.closed;
  }

  // Local hypot rather than importing electricity.js's private dist() — a second
  // cross-module dependency for one line of arithmetic is not worth it.
  inRange(px, py) { return Math.hypot(px - this.cx, py - this.cy) < INTERACT_RADIUS; }

  // Accept charge toward the cost. Returns the amount actually consumed so the
  // caller (player._updateDischarge) can spend exactly that through spendEnergy —
  // the chest never touches player energy itself.
  receive(amount) {
    if (this.opened) return 0;
    const take = Math.min(amount, this.cost - this.charged);
    if (take <= 0) return 0;
    this.charged += take;
    if (this.variant) this._chargeFx = 0.14;
    return take;
  }

  // Called when `charged` reaches `cost`. Returns true if the chest opened.
  //
  // CAP BEHAVIOUR (Chief's ruling): at MAX_BANKED_PIPS the pip is REFUSED and the
  // chest DOES NOT OPEN, so the reward is not destroyed and the player can return
  // after spending a pip. The accumulated `charged` is also rolled back, so he is
  // not billed 2 for nothing.
  tryOpen(player, level = null) {
    if (this.opened || this.charged < this.cost - 1e-9) return false;
    if (this.variant) {
      if (player.energyHeadroom + 1e-9 < this.reward) {
        this.charged = 0;
        this._refusedFx = 0.6;
        return false;
      }
      player.giveEnergy(this.reward);
    } else if (!player.bankPip()) {
      if (!level) level = this._level;
      if (!level) return false;
      level.pipPickups.push(new PipPickup(this.cx + 28, this.y + this.h - 12, this.id));
      this._refusedFx = 0.6;
    }
    this.opened = true;
    this._openT = 0;
    return true;
  }

  update(dt) {
    this._refusedFx = Math.max(0, this._refusedFx - dt);
    this._chargeFx = Math.max(0, this._chargeFx - dt);
    if (this._chargeFx > 0) this._chargeFxT += dt;
    if (this.opened) this._openT += dt;
  }

  get chargeFxFrame() { return Math.floor(this._chargeFxT * 12) % 4; }

  draw(ctx) {
    const sb = this.spriteBox();
    const img = this.frameFor(this.visualState);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (this._refusedFx > 0) {
      // Reserve-full refusal: red pulse, distinct in SHAPE from the charge bar so
      // it cannot be misread as progress.
      ctx.globalAlpha = Math.min(1, this._refusedFx * 2);
      ctx.fillStyle = '#ff4455';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CHARGE FULL', this.cx, sb.dY - 6);
      ctx.globalAlpha = 1;
    }
    if (img && img.complete && img.naturalWidth > 0) {
      if (this.variant) ctx.drawImage(img, sb.dX, sb.dY, sb.dW, sb.dH);
      else ctx.drawImage(img, CHEST_SRC_X, CHEST_SRC_Y, CHEST_SRC_W, CHEST_SRC_H, sb.dX, sb.dY, sb.dW, sb.dH);
    } else {
      drawGlowRect(ctx, this.x, this.y, this.w, this.h, '#2a1a00', '#ffaa22', 10);
    }
    if (this.variant && !this.opened && this._chargeFx > 0) {
      drawNightCityChestCharge(ctx, sb, this.variant, this.chargeFxFrame);
    }
    ctx.restore();
    // Charge progress toward the cost, above the sprite — never over the art, and
    // only while actually accumulating (the P4 lesson: an unconditional background
    // reads as a stray tile).
    if (!this.opened && this.charged > 0) {
      const bw = 40, bh = 5, bx = this.cx - bw / 2, by = sb.dY - 8;
      ctx.fillStyle = '#0e0018';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#ffcc00';
      ctx.fillRect(bx, by, Math.round(bw * (this.charged / this.cost)), bh);
    }
  }
}

// ── ElectricBolt (player projectile — L fires independently of melee range) ──
// Aim is 8-directional: caller derives vx/vy from held movement keys.
// No auto-aim — the player picks the direction.
const BOLT_SPEED    = 320;   // px/s
const BOLT_W        = 6;
const BOLT_H        = 6;
const BOLT_MAX_LIFE = 1.5;   // seconds before despawn
export const BOLT_HIT_PAD = 3;  // px: a bolt within this of an enemy's body hits it (player.js BOLT_AIM.HIT_PAD)
const BOLT_FRAME_SIZE = 48;
let boltFrames = null;
function getBoltFrames() {
  if (!boltFrames) boltFrames = Array.from({ length: 4 }, (_, i) => {
    const img = new Image();
    img.src = `assets/sprites/electric-bolt/frame_${String(i).padStart(2, '0')}.png`;
    return img;
  });
  return boltFrames;
}

// Projectile FX pass (Chief, 2026-12-25): the bolt now has a look per shot (charge-band colour, size,
// wobble, crackle, lightning trail), stops on crates and closed gates as well as terrain, and every end
// is an event: wall impact with a cooling scorch mark, enemy hit, kill burst, shield deflect, or a
// fizzle when it runs out of range. Flight speed, hitbox and damage are unchanged.
export class ElectricBolt {
  constructor(x, y, vx, vy, opts = {}) {
    this.x  = x - BOLT_W / 2;
    this.y  = y - BOLT_H / 2;
    this.vx = vx;
    this.vy = vy;
    this.w  = BOLT_W;
    this.h  = BOLT_H;
    this.alive = true;
    this._life = 0;
    this._t    = 0;   // sprite animation clock
    this.variant = BOLT_PALETTES[opts.variant] ? opts.variant : 'high';
    this.power   = this.variant === 'banked' ? 1.4 : 1;
    this.seed    = Number.isFinite(opts.seed) ? opts.seed : nextShotSeed();
    // Charged shot (hold L, Diel 2026-12-27): charged = 0..1 of a full bar. A charged shot is its own
    // projectile: bigger box, pierces every enemy in its path (each one once) for `damage` hits,
    // flies a little longer, and detonates where it stops, hitting enemies within `blast` px once.
    this.charged = Math.max(0, Math.min(1, Number(opts.charged) || 0));
    if (this.charged > 0) {
      const f = this.charged;
      this.variant = 'overcharge';
      this.power   = 1.6 + 1.4 * f;
      this.w = this.h = Math.round(10 + 14 * f);
      this.x = x - this.w / 2;
      this.y = y - this.h / 2;
      this.damage  = 1 + Math.round(4 * f);
      this.blast   = Math.round(36 + 44 * f);
      this.maxLife = BOLT_MAX_LIFE * (1 + 0.4 * f);
      this.struck  = [];  // enemies already pierced (plain array, so snapshots stay plain data)
      this.hits    = 0;   // total hit() calls that landed, pierce + blast
    } else {
      this.damage  = 1;
      this.maxLife = BOLT_MAX_LIFE;
    }
    this.look    = shotLook(this.seed, this.power);
    this._trailN = this.look.trail + (this.charged > 0 ? 10 : 0);
    this.endedBy = null;  // 'wall' | 'enemy' | 'kill' | 'shield' | 'range' once it is spent
    this._shedT  = 0;
    trackTrail(this, this.cx, this.cy, this._trailN);
  }
  get pal() { return BOLT_PALETTES[this.variant]; }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  update(dt, level, enemies) {
    if (!this.alive) return;
    this._life += dt;
    this._t    += dt;
    this._level = level; this._enemies = enemies;   // the charged blast needs them in _end
    if (this._life > this.maxLife) { this._end('range', this.cx, this.cy); return; }

    const ox = this.cx, oy = this.cy;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    trackTrail(this, this.cx, this.cy, this._trailN);
    this._shedT -= dt;
    if (this._shedT <= 0) {
      const ang = Math.atan2(this.vy, this.vx);
      if (this.charged > 0) {
        // a thick ember stream in both colours
        this._shedT = 0.018 + hash01(this.seed, Math.floor(this._t * 90)) * 0.02;
        shed(this.cx, this.cy, ang, this.pal, 2);
        shed(this.cx, this.cy, ang, CHARGE_ACCENT, 1);
        this._wakeT = (this._wakeT || 0) - 1;
        if (this._wakeT <= 0) { this._wakeT = 4; chargedWake(this.cx, this.cy, ang, this.charged); }
      } else {
        this._shedT = 0.05 + hash01(this.seed, Math.floor(this._t * 50)) * 0.06;
        shed(this.cx, this.cy, ang, this.pal);
      }
    }

    // solidAt takes tile coords (world_px / TILE)
    const TILE = 32;
    const tx = Math.floor(this.cx / TILE), ty = Math.floor(this.cy / TILE);
    if (level.solidAt(tx, ty)) {
      // Surface normal from the tile edge actually crossed, so sparks fly off the wall, not through it.
      const otx = Math.floor(ox / TILE), oty = Math.floor(oy / TILE);
      let nx = 0, ny = 0, hx = this.cx, hy = this.cy;
      if (tx !== otx && level.solidAt(tx, oty)) {
        nx = tx > otx ? -1 : 1; hx = nx < 0 ? tx * TILE : (tx + 1) * TILE;
        hy = oy + (hx - ox) * (this.vx ? this.vy / this.vx : 0);
      } else if (ty !== oty) {
        ny = ty > oty ? -1 : 1; hy = ny < 0 ? ty * TILE : (ty + 1) * TILE;
        hx = ox + (hy - oy) * (this.vy ? this.vx / this.vy : 0);
      } else {
        // Spawned inside the wall (point-blank): put the hit on the face toward the shooter, so it stays on screen.
        nx = -Math.sign(this.vx); ny = -Math.sign(this.vy);
        if (nx) hx = nx > 0 ? (tx + 1) * TILE : tx * TILE;
        if (ny && !nx) hy = ny > 0 ? (ty + 1) * TILE : ty * TILE;
      }
      this._end('wall', hx, hy, nx, ny);
      return;
    }
    // Crates and closed gates read as solid, so the bolt stops on them too.
    if ((level.crates?.length || level.gates?.length) && weaponBlocked({ solidAt: () => false, crates: level.crates, gates: level.gates }, this.cx, this.cy)) {
      const l = Math.hypot(this.vx, this.vy) || 1;
      this._end('wall', ox, oy, -this.vx / l, -this.vy / l);
      return;
    }

    if (this.charged > 0) { this._pierce(level, enemies); return; }

    for (const e of enemies) {
      if (!e.alive) continue;
      // Tall-art enemies (MIOR, Elite, Enforcer) expose hurtBox(): their drawn
      // body. Their physics box ends below the hero's chest-height bolt, so
      // testing it let a bolt pass visibly through them with no damage.
      const hb = typeof e.hurtBox === 'function' ? e.hurtBox() : e;
      // BOLT_HIT_PAD: the 6 px bolt counts as touching a body this close (its own half
      // size), so a shot that visibly grazes an enemy's edge lands.
      if (this.cx >= hb.x - BOLT_HIT_PAD && this.cx <= hb.x + hb.w + BOLT_HIT_PAD &&
          this.cy >= hb.y - BOLT_HIT_PAD && this.cy <= hb.y + hb.h + BOLT_HIT_PAD) {
        // The source lets the Enforcer's shield tell a bolt flying into his
        // face from one hitting his back. Other enemies ignore it. The bolt
        // is spent on any hit, blocked or not.
        const result = e.hit(level, { x: this.cx, dirX: Math.sign(this.vx) });
        // Upstream projectile impact visual (shield / kill / enemy); _end also sets alive = false.
        const l = Math.hypot(this.vx, this.vy) || 1;
        this._end(result === 'blocked' ? 'shield' : !e.alive ? 'kill' : 'enemy', this.cx, this.cy, -this.vx / l, -this.vy / l);
        // Hit FX (combat-movement-v2 Req 16.2): the bolt has no player, so the
        // same 'hero-hit' the combo emits goes onto level.fxEvents for
        // juice.observe. dir = travel direction (sparks fly that way); the
        // contact point is the box edge the bolt came in through.
        if (Array.isArray(level.fxEvents)) {
          const dir = Math.sign(this.vx) || (this.cx <= e.cx ? 1 : -1);
          const at = contactPoint(e, -dir);
          level.fxEvents.push({ name: 'hero-hit', move: 'bolt', connected: true, result,
            defeated: !e.alive, ex: e.cx, ey: e.cy, x: this.cx, y: this.cy, dir, hitX: at.x, hitY: at.y });
          while (level.fxEvents.length > 12) level.fxEvents.shift();
        }
        return;
      }
    }
  }

  // Charged shot vs enemies: box overlap with the drawn body, every enemy in the path once, up to
  // `damage` hits each. A front block (Enforcer shield, riot guard, boss phase) stops the shot there,
  // and it detonates on the shield.
  _pierce(level, enemies) {
    const l = Math.hypot(this.vx, this.vy) || 1, nx = -this.vx / l, ny = -this.vy / l;
    for (const e of enemies) {
      if (!e.alive || this.struck.includes(e)) continue;
      const hb = typeof e.hurtBox === 'function' ? e.hurtBox() : e;
      if (this.x > hb.x + hb.w || this.x + this.w < hb.x || this.y > hb.y + hb.h || this.y + this.h < hb.y) continue;
      this.struck.push(e);
      let result = null, landed = 0;
      // The hits land as one strike: an enemy that turns to face the shooter on the first hit
      // (riot guard, grunts in patrol) is judged on the facing it had when the shot arrived.
      const facing0 = e.facing;
      for (let i = 0; i < this.damage && e.alive; i++) {
        if (i > 0 && facing0 !== undefined) e.facing = facing0;
        const r = e.hit(level, { x: this.cx, dirX: Math.sign(this.vx) });
        if (r === 'blocked' || r === 'ignored') { if (!landed) result = r; break; }
        landed++; result = r;
      }
      this.hits += landed;
      this._hitFx(level, e, landed ? result : 'blocked');
      if (!landed) { this._end('shield', this.cx, this.cy, nx, ny); return; }
      impact(this.cx, this.cy, { nx, ny, pal: this.pal, power: this.power * 0.8, surface: !e.alive ? 'kill' : 'enemy' });
    }
  }

  _hitFx(level, e, result) {
    if (!Array.isArray(level?.fxEvents)) return;
    const dir = Math.sign(this.vx) || (this.cx <= e.cx ? 1 : -1);
    const at = contactPoint(e, -dir);
    // move 'bolt': the projectile impact is already drawn, so juice adds no melee impact clip.
    level.fxEvents.push({ name: 'hero-hit', move: 'bolt', charged: this.charged > 0, connected: true, result,
      defeated: !e.alive, ex: e.cx, ey: e.cy, x: this.cx, y: this.cy, dir, hitX: at.x, hitY: at.y });
    while (level.fxEvents.length > 12) level.fxEvents.shift();
  }

  _end(how, x, y, nx = 0, ny = -1) {
    this.alive = false;
    this.endedBy = how;
    if (this.charged > 0) {
      chargedBurst(x, y, this.charged, { nx, ny, radius: this.blast, surface: how === 'range' ? 'air' : how });
      // The blast: every live enemy whose body is within `blast` px takes one hit, except the
      // ones the shot already pierced.
      const level = this._level, enemies = this._enemies || [];
      for (const e of enemies) {
        if (!e.alive || this.struck.includes(e)) continue;
        const hb = typeof e.hurtBox === 'function' ? e.hurtBox() : e;
        const qx = Math.max(hb.x, Math.min(x, hb.x + hb.w)), qy = Math.max(hb.y, Math.min(y, hb.y + hb.h));
        if (Math.hypot(qx - x, qy - y) > this.blast) continue;
        this.struck.push(e);
        const r = e.hit(level, { x, dirX: Math.sign(e.cx - x) || 1 });
        if (r !== 'blocked' && r !== 'ignored') this.hits++;
        this._hitFx(level, e, r);
      }
      return;
    }
    if (how === 'range') fizzle(x, y, this.pal);
    else impact(x, y, { nx, ny, pal: this.pal, power: this.power, surface: how });
  }

  draw(ctx) {
    if (!this.alive) return;
    const frames = getBoltFrames();
    const frame = frames[Math.floor(this._t * 12) % frames.length];
    const L = this.look, p = this.pal, ang = Math.atan2(this.vy, this.vx);
    if (this.charged > 0) {
      drawChargedShot(ctx, this.cx, this.cy, ang, this.charged, this._t, this.seed, trailOf(this));
      // the bolt sprite rides inside the orb, spun and oversized, as the hot core
      if (frame.complete && frame.naturalWidth > 0) {
        const kick = this._t < 0.1 ? 1 + (1 - this._t / 0.1) * 0.8 : 1;
        const s = (0.85 + 0.45 * this.charged) * kick;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.45;
        ctx.translate(Math.round(this.cx), Math.round(this.cy));
        ctx.rotate(ang + Math.sin(this._t * 30) * 0.15);
        ctx.scale(s, s);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tintedFrame(frame, this.variant), -BOLT_FRAME_SIZE / 2, -BOLT_FRAME_SIZE / 2, BOLT_FRAME_SIZE, BOLT_FRAME_SIZE);
        ctx.restore();
      }
      return;
    }
    // Launch kick: the bolt leaves the hand oversized and settles in 90 ms; then a fast flicker pulse.
    const kick = this._t < 0.09 ? 1 + (1 - this._t / 0.09) * 0.55 : 1;
    const s = L.scale * kick * (1 + Math.sin(this._t * 42 + L.phase) * 0.06);
    const wob = Math.sin(this._t * L.wobFreq + L.phase) * L.wobAmp;   // visual only; the hitbox flies straight
    const hx = this.cx - Math.sin(ang) * wob, hy = this.cy + Math.cos(ang) * wob;
    drawTrail(ctx, trailOf(this), p, this.seed, this._t, { skip: 10 * L.scale, width: 3 + (this.power > 1 ? 1 : 0), amp: L.jag });
    pixGlow(ctx, hx, hy, 11 * s * this.power, p.mid, 0.12);
    ctx.save();
    ctx.translate(Math.round(this.cx), Math.round(this.cy));
    ctx.rotate(ang);
    ctx.translate(0, Math.round(wob));
    ctx.scale(s, s);
    ctx.imageSmoothingEnabled = false;
    if (frame.complete && frame.naturalWidth > 0) {
      ctx.drawImage(tintedFrame(frame, this.variant), -BOLT_FRAME_SIZE / 2, -BOLT_FRAME_SIZE / 2, BOLT_FRAME_SIZE, BOLT_FRAME_SIZE);
    } else {
      // A brief fallback while the four PNGs load; gameplay hitbox stays 6x6.
      ctx.fillStyle = p.hot;
      ctx.fillRect(-BOLT_W / 2, -BOLT_H / 2, BOLT_W, BOLT_H);
    }
    ctx.restore();
    drawCrackle(ctx, hx, hy, ang, p, this.seed, this._t, L.arcs, 9 * s * this.power);
  }
}
