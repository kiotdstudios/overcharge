// Player: movement, jumping, absorb (E) / charge (SPACE) / attack (K), charge meter
import {
  TILE, COLS, GRAVITY, PLAYER_SPEED, JUMP_FORCE,
  PLAYER_W, PLAYER_H, PLAYER_DUCK_H, MAX_CHARGE, MAX_BANKED_PIPS, START_PIP_SLOTS, ABSORB_RATE, DISCHARGE_RATE, chargeTransferRate, C,
  RUN_MULTIPLIER, CHARGE_SPRINT_MULTIPLIER, CHARGE_SPRINT_COST_PER_SECOND,
  CHARGE_JUMP_FORCE, CHARGE_JUMP_COST,
  STUN_DURATION, ATTACK_RADIUS, ATTACK_COOLDOWN, INTERACT_RADIUS,
  PROJECTILE_CHARGE_COST
} from './constants.js';
import * as Input from './input.js';
import { drawGlowRect, drawSparks, drawLightningArc } from './render.js';
import { ChargePickup, ElectricalSource, PowerGate, Switch } from './electricity.js';
import { ElectricBolt } from './entities.js';
import { boltVariant, muzzleFlash, BOLT_PALETTES } from './projectile-fx.js';
import { PlayerSprites } from './hero-sprites.js';
import { HERO_SIZE, HERO_FEET_Y } from './hero-render.js';
import { tileIsSolid, tileAllowsLanding } from './terrain-policy.js';

// Hero frames share an 80px display canvas and a measured foot anchor.
const SPRITE_W      = HERO_SIZE;
const SPRITE_H      = HERO_SIZE;
const SPRITE_FEET_Y = HERO_FEET_Y;

const COYOTE_TIME  = 0.1;   // seconds of grace after walking off an edge
const JUMP_BUFFER       = 0.1;   // pre-jump input buffer
const BOLT_LAUNCH_SPEED = 320;   // px/s — projectile velocity when L fires
// hero-v3 cast frame 000: the extended palm is ~18 rendered pixels from the
// sprite centre and ~46 pixels above the foot anchor (512px source at 80px).
const BOLT_HAND_X = 18;
const BOLT_HAND_ABOVE_FEET = 46;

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
    this._sprites = new PlayerSprites({ gaitRoot: 'assets/sprites/hero-gait-v5' });
    this._attackAnimationProjectile = false;

    // Context prompt shown near devices / enemies
    this.nearSource = null;
    this.nearDevice = null;  // gate or switch
    this.nearEnemy  = null;

    // Active projectile bolts fired by L
    this._bolts = [];
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  // ── Update ────────────────────────────────────
  update(dt, level) {
    this.levelAbilities = level.abilities;
    this._t             += dt;
    this._stunTime       = Math.max(0, this._stunTime       - dt);
    this._hurtFlash      = Math.max(0, this._hurtFlash      - dt);
    this._absorbFx       = Math.max(0, this._absorbFx       - dt);
    this._dischargeFx    = Math.max(0, this._dischargeFx    - dt);
    this._energyGlowFx   = Math.max(0, this._energyGlowFx   - dt);
    this._attackCooldown = Math.max(0, this._attackCooldown - dt);
    this._attackFx       = Math.max(0, this._attackFx       - dt);
    this._pipBankFx      = Math.max(0, this._pipBankFx      - dt);
    this._pipSpendFx     = Math.max(0, this._pipSpendFx     - dt);
    this._pipSurgeT      = Math.max(0, this._pipSurgeT      - dt);
    this._sprintSquash   = Math.max(0, this._sprintSquash   - dt);
    this._landSquash     = Math.max(0, this._landSquash     - dt);
    this._jumpStretch    = Math.max(0, this._jumpStretch    - dt);
    this._turnSquash     = Math.max(0, this._turnSquash     - dt);
    this._duckSquash     = Math.max(0, this._duckSquash     - dt);
    // Decay after-image alphas; fully-faded ghosts are dropped
    for (const img of this._afterImages) img.alpha -= dt * 4;
    this._afterImages = this._afterImages.filter(img => img.alpha > 0);

    this._updateContext(level);       // context first — nearDevice/Enemy known before input
    this._handleMovement(dt, level);
    const movementStartX = this.x;
    this._applyPhysics(dt, level);
    // Charge only for distance actually traveled, so pushing into a wall is free.
    if (this.chargeSprinting && dt > 0) {
      const fraction = Math.min(1, Math.abs(this.x - movementStartX) /
        (PLAYER_SPEED * CHARGE_SPRINT_MULTIPLIER * dt));
      if (fraction > 0) this.spendEnergy(CHARGE_SPRINT_COST_PER_SECOND * dt * fraction);
    }
    this._updateBodyFeel();
    this._updateAbsorb(dt, level);    // hold E near source  → absorb
    this._updateAttack(dt, level);    // K melee; L charged projectile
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
    if (this._sprintRamp > 0.7) {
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
    this._sprites.update(dt, isMoving, this._facingRight, this.absorbing, this.running, !this.grounded, this.discharging, Math.abs(this.vx), this.vy, this._wallBlocked, {
      dead: this.dead, hurt: this._hurtFlash > 0, stunned: this._stunTime > 0,
      attacking: this._attackFx > 0, projectile: this._attackAnimationProjectile,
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
    // Stunned: bleed off velocity, ignore all input
    if (this._stunTime > 0) {
      this._ladder = null;
      this._ladderDirection = 0;
      this._ledgeClimb = null;
      this._grapple = null;
      this.vx *= 0.8;
      if (Math.abs(this.vx) < 5) this.vx = 0;
      this.running = false;
      return;
    }
    if (this._ledgeClimb) { this.vx = this.vy = 0; this.running = false; return; }
    if (!Input.held('KeyG')) this._grapple = null;
    if (Input.pressed('KeyG')) {
      const candidates = (level.grappleAnchors || []).filter(a => a.y < this.cy - 20 &&
        Math.hypot(a.x - this.cx, a.y - this.cy) <= 240 && this._ropeClear(level, a));
      candidates.sort((a, b) => Math.hypot(a.x - this.cx, a.y - this.cy) - Math.hypot(b.x - this.cx, b.y - this.cy));
      this._grapple = candidates[0] || null;
    }
    if (this._grapple) {
      this._ladder = null; this._ladderDirection = 0;
      this.running = false; this.grounded = false; this._coyote = 0; this._jumpBuf = 0;
      return;
    }
    const left  = Input.heldAny('ArrowLeft',  'KeyA');
    const right = Input.heldAny('ArrowRight', 'KeyD');
    const up = Input.heldAny('ArrowUp', 'KeyW');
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
    if (this._ladder && (left || right) && Input.pressedAny('ArrowUp', 'KeyW')) {
      this.vy = JUMP_FORCE;
    }
    this._ladder = null;
    this._ladderDirection = 0;
    // Jump: Up / W only. SPACE is the charge button, K is attack.
    const jump = Input.pressedAny('ArrowUp', 'KeyW');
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

    const shift      = Input.heldAny('ShiftLeft', 'ShiftRight');
    const charged    = Input.held('KeyF');
    const wasRampedUp = this._sprintRamp > 0.6;
    this.chargeSprinting = !this.ducking && charged && (left !== right) &&
      this.canAfford(CHARGE_SPRINT_COST_PER_SECOND * dt);
    this.running      = !this.ducking && (shift || this.chargeSprinting) && (left || right);

    // Smooth acceleration: reaches full sprint in ~0.14s, slides out in ~0.25s
    const rampTarget = this.running ? 1 : 0;
    const rampRate   = this.running ? 7 : 4;
    this._sprintRamp += (rampTarget - this._sprintRamp) * rampRate * dt;
    this._sprintRamp  = Math.max(0, Math.min(1, this._sprintRamp));

    // Squash kick at the moment sprint engages (grounded only — no squash mid-air)
    if (!wasRampedUp && this._sprintRamp > 0.6 && this.grounded) {
      this._sprintSquash = 0.14;
    }

    const speed = PLAYER_SPEED * (this.chargeSprinting ? CHARGE_SPRINT_MULTIPLIER :
      1 + (RUN_MULTIPLIER - 1) * this._sprintRamp);

    if (this.ducking) { this.vx *= 0.75; if (Math.abs(this.vx) < 5) this.vx = 0; }
    else if (left)  { this.vx = -speed; this._facingRight = false; }
    else if (right) { this.vx =  speed; this._facingRight = true; }
    // Ground friction only — preserve horizontal momentum through jump arcs
    else if (this.grounded) { this.vx *= 0.75; if (Math.abs(this.vx) < 5) this.vx = 0; }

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
    }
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
  _applyPhysics(dt, level) {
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
    this.x += this.vx * dt;
    this._resolveX(level);

    // ── Vertical ──
    const prevBottom = this.y + this.h;
    this.y += this.vy * dt;
    this._resolveY(level, prevBottom, dropDown);
    this._resolvePlatforms(level, prevBottom, dt);
    this._resolveCrates(level, prevBottom);   // crates are solid — land on top (D7)
    this._tryLedgeClimb(level);

    // Clamp to canvas bounds — ceiling at y=0 prevents jumping above all barriers
    if (this.x < 0) { this.x = 0; this.vx = 0; }
    if (this.x + this.w > level.pxW) { this.x = level.pxW - this.w; this.vx = 0; }
    if (this.y < 0) { this.y = 0; this.vy = 0; } // hard ceiling — no escaping over walls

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
    if (this.grounded || !this._wallBlocked || !Input.heldAny('ArrowUp', 'KeyW') ||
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
  _updateAttack(dt, level) {
    if (this._stunTime > 0) return;
    if (this._attackCooldown > 0) return;
    if (level.abilities?.melee !== false && Input.pressed('KeyK')) {
      this._attackAnimationProjectile = false;
      // The source tells the Enforcer's shield where the hit came from
      // (dirX 0 = melee, judged by x alone). Other enemies ignore it.
      if (this.nearEnemy) this.nearEnemy.hit(level, { x: this.cx, dirX: 0 });
      this._attackCooldown = ATTACK_COOLDOWN;
      this._attackFx = 0.15;
      return;
    }
    if (level.abilities?.bolt === false || !Input.pressed('KeyL')) return;

    // Fire an electric bolt in aimed direction (8-directional)
    // Direction: held arrow/WASD keys at moment of L press; fallback = _facingRight.
    // No auto-aim — player picks direction manually.
    //
    // A projectile costs PROJECTILE_CHARGE_COST (1/4 of one unit). Spent through the same
    // spendEnergy() authority as every other energy-loss path (Order 004 §9),
    // so a banked pip promotes mid-cost exactly like a discharge would. No
    // charge, no shot fired — refusal is silent here, same as the discharge
    // guard above; HUD affordability messaging can follow later if needed.
    if (!this.canAfford(PROJECTILE_CHARGE_COST)) return;

    const aimUp    = Input.heldAny('ArrowUp',    'KeyW');
    const aimDown  = Input.heldAny('ArrowDown',  'KeyS');
    const aimLeft  = Input.heldAny('ArrowLeft',  'KeyA');
    const aimRight = Input.heldAny('ArrowRight', 'KeyD');

    let dx = aimRight ? 1 : aimLeft ? -1 : (this._facingRight ? 1 : -1);
    let dy = aimUp ? -1 : aimDown ? 1 : 0;

    // Normalize diagonal so speed is consistent in every direction
    if (dx !== 0 && dy !== 0) { dx *= 0.7071; dy *= 0.7071; }

    // The shot's colour is the charge band it was fired from (read before the cost is paid).
    const variant = boltVariant(this.charge, MAX_CHARGE, this.bankedPips);
    this.spendEnergy(PROJECTILE_CHARGE_COST);

    const handX = this.cx + (this._facingRight ? BOLT_HAND_X : -BOLT_HAND_X);
    const handY = this.y + this.h - BOLT_HAND_ABOVE_FEET;
    this._bolts.push(new ElectricBolt(handX, handY, dx * BOLT_LAUNCH_SPEED, dy * BOLT_LAUNCH_SPEED, { variant }));
    muzzleFlash(handX, handY, Math.atan2(dy, dx), BOLT_PALETTES[variant], { power: variant === 'banked' ? 1.4 : 1 });
    this._attackAnimationProjectile = true;
    this._attackCooldown = ATTACK_COOLDOWN;
    this._attackFx       = 0.15;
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
    const holdCharge = Input.heldAny('Space');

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
    if (this._attackFx > 0 && this.nearEnemy && !this._attackAnimationProjectile) {
      drawLightningArc(ctx,
        this.cx, this.cy,
        this.nearEnemy.cx, this.nearEnemy.cy,
        '#ffffff', t);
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

    // Hurt flash: tint red with rapid flicker
    if (hurt) {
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
    } else {
      // Fallback box while images load
      ctx.fillStyle = C.PLAYER;
      ctx.fillRect(this.x, this.y, this.w, this.h);
    }

    ctx.restore();

    // Hurt red overlay on top of sprite — alpha fades as stun expires
    if (hurt) {
      ctx.save();
      ctx.globalAlpha  = 0.5 * Math.min(1, this._hurtFlash);
      ctx.fillStyle    = '#ff3333';
      ctx.fillRect(sx, sy, SPRITE_W, SPRITE_H);
      ctx.restore();
    }

    // Electric bolts — drawn in world space (same translate context as player)
    for (const b of this._bolts) b.draw(ctx);

  }
}
