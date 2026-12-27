// Game-wide constants — change here, reflects everywhere
export const W = 800;
// Chief 2026-09-12: map grown vertically by 4 tiles (450 -> 578, ROWS 14 -> 18).
// The 4 new rows are SKY at the top; all level content shifted down 128px, so the
// ground keeps its distance from the bottom of the screen. viewport.js locks the
// vertical axis (full world height always visible at a uniform scale), so the
// taller world scales to fit rather than cropping. 578 preserves the original 2px
// slack: floor(578/32) = 18, exactly as floor(450/32) was 14.
export const H = 578;
export const TILE = 32;
export const COLS = 25;   // W / TILE
export const ROWS = 18;   // H / TILE (floor) — was 14, +4 per Chief 2026-09-12

// MAX_ROWS — CHIEF RULING 2026-09-19 18:30 decision 6. He took the suggested 54
// (3 screens at 32px) and said he will raise it later if he wants, so it lives in ONE
// named constant. Guards against authoring a level taller than anyone can navigate.
// ROWS above stays the DEFAULT/fallback height; level.rows is the per-level truth.
export const MAX_ROWS = 54;

// Physics
export const GRAVITY      = 900;
export const PLAYER_SPEED = 75;
export const JUMP_FORCE   = -430;
export const PLAYER_W     = 20;
export const PLAYER_H     = 30;
// Ducking is 12px shorter: a 30px standing target becomes 18px tall.
export const PLAYER_DUCK_H = 18;

// Electricity
export const MAX_CHARGE      = 25;    // Chief 2026-10-09: raised from 10 to 25
export const ABSORB_RATE     = 3;     // units per second while holding E near source
export const DISCHARGE_RATE  = 3;     // units per second while holding SPACE near device
export const chargeTransferRate = held => 1 + Math.max(0, Math.min(MAX_CHARGE, held)) / MAX_CHARGE;
// Chief 2026-10-11: L-fired electric bolt costs 1/4 of ONE charge unit.
// K remains free melee. Spent
// through the same spendEnergy() authority as discharge, so it drains the bar
// then promotes a banked pip on the same frame if the bar runs dry mid-cost.
export const PROJECTILE_CHARGE_COST = 0.25;
export const ABSORB_RADIUS   = 56;    // px from source center
export const INTERACT_RADIUS = 50;    // px from device center
export const AC_HUM_RADIUS   = 360;   // px — distance over which the AC hum fades to silent
export const PICKUP_LIFETIME = 6;     // seconds before pickup vanishes
export const PICKUP_GRAVITY  = 300;

// Colors
export const C = {
  BG:             '#07090f',
  GROUND:         '#131d2a',
  GROUND_EDGE:    '#1f3550',
  PLATFORM:       '#122030',
  PLATFORM_EDGE:  '#2a506e',
  PLAYER:         '#dce8ff',
  PLAYER_GLOW:    '#7ab4ff',
  SOURCE:         '#ffe040',
  SOURCE_GLOW:    '#ffcc00',
  SOURCE_DARK:    '#2a2a1a',
  GATE:           '#cc44ff',
  GATE_GLOW:      '#9910dd',
  SWITCH_OFF:     '#ff8800',
  SWITCH_ON:      '#44ff88',
  PICKUP:         '#40e0ff',
  CHARGE_LOW:     '#ff4444',
  CHARGE_MED:     '#ffcc00',
  CHARGE_HIGH:    '#44ddff',
  DRAIN_ENEMY:    '#ff3355',
  PATROL_ENEMY:   '#ff7733',
  UI_BG:          'rgba(5,8,15,0.85)',
  TEXT:           '#c8d8f0',
};

// Movement multipliers
export const RUN_MULTIPLIER = 1.7;  // sprint (Shift) with no charge — sprint speed factor
export const CHARGE_SPRINT_MULTIPLIER = 2; // sprint (Shift) while he has charge; relative to walking speed
export const CHARGE_SPRINT_COST_PER_SECOND = 0.25;
export const CHARGE_JUMP_COST = 0.5;
// Add exactly two 32px grid blocks to the ordinary jump's theoretical peak.
export const CHARGE_JUMP_FORCE = -Math.sqrt(JUMP_FORCE ** 2 + 2 * GRAVITY * 2 * TILE);
export const WALK_FPS       = 4;    // idle/walk animation fps
export const RUN_FPS        = 11;   // run animation fps

// Derived ground speeds (spec combat-movement-v2, Req 5.1). Derived, not new tuning:
// SPRINT_SPEED is the Shift sprint (127.5 px/s), TOP_GROUND_SPEED the charge sprint
// (150 px/s) and also the airborne |vx| clamp (Req 5.3).
export const SPRINT_SPEED     = PLAYER_SPEED * RUN_MULTIPLIER;           // 127.5
export const TOP_GROUND_SPEED = PLAYER_SPEED * CHARGE_SPRINT_MULTIPLIER; // 150

// Block, hold I (spec combat-movement-v2, Req 2.5, 3.1, 3.2). PUSH px/s back on a
// blocked hit; PERFECT_WINDOW s after the press; REPRESS_LOCK s since the last
// release before a press may be perfect.
export const BLOCK = Object.freeze({ PUSH: 120, PERFECT_WINDOW: 0.15, REPRESS_LOCK: 0.3 });

// Electric dash, J (spec combat-movement-v2, Req 4.3, 4.4). SPEED px/s for TIME s;
// COOLDOWN s; immune for TIME + IMMUNE_TAIL s.
export const DASH = Object.freeze({ SPEED: 720, TIME: 0.18, COOLDOWN: 0.8, IMMUNE_TAIL: 0.05 });

// Dash jump (tester notes 12-27): Up / W during a dash, within GRACE s after it ends,
// or in the coyote window after dashing off a ledge. The take-off carries SPEED px/s
// for HOLD s, eases down to TOP_GROUND_SPEED over DECAY s and keeps that to the landing
// (the air clamp is lifted to the carry meanwhile). Reversing, a wall, landing or a stun ends it.
// Normal jump at 150 px/s covers ~143 px; a dash jump ~208 px, ~247 px with charge.
export const DASH_JUMP = Object.freeze({ SPEED: 285, HOLD: 0.3, DECAY: 0.35, GRACE: 0.1 });

// Skid at sprint stop/turn (spec combat-movement-v2, Req 6.1-6.5). DISTANCE px covered;
// heel-spark event every SPARK_EVERY s. ENTRY_SLACK px/s: a skid starts at
// |vx| >= SPRINT_SPEED - ENTRY_SLACK (126.5), because the Shift sprint ramp only
// approaches 127.5 (127.4999... after 10 s; 126.5 after 32 frames = 0.53 s held).
// TURN_TIME s of turn clip after a reversal skid (hero-v7 turn: 5 frames at 40 fps). Visual
// only (Req 7.7). Was 0.25 (20 fps): the run restarts at ~91 px/s on the frame after the skid
// stops, so a 0.25 s standing pivot glided ~27 px (Chief review 2026-12-24, fix 2). At 0.125 s
// the glide is ~12 px. A speed gate (turn only below 40 px/s) was rejected: |vx| passes 40 on
// the first run frame, so the pivot would show for one frame.
export const SKID = Object.freeze({ DISTANCE: 24, SPARK_EVERY: 0.03, ENTRY_SLACK: 1, TURN_TIME: 0.125 });


// Enemy contact
export const STUN_DURATION    = 0.75; // seconds player input is frozen on enemy hit
export const STUN_COOLDOWN    = 1.2;  // minimum time between hits from same enemy

// Banked charge pips
export const MAX_BANKED_PIPS = 5;  // max pips player can hold (global ceiling; CODEX 02 enforcement pending)
// Display/forward-compat only for now: the HUD only draws pip slots the player actually has, so it
// does not show four empty "locked" circles on a fresh save. The live banking cap stays MAX_BANKED_PIPS
// until CODEX 02 (docs/orders/KIRO_ORDER_CODEX_02.md) wires real capacity upgrades to this same field.
export const START_PIP_SLOTS = 1;

// Player attack
export const ATTACK_RADIUS   = 65;   // px — melee swing reach
export const ATTACK_COOLDOWN = 0.35; // seconds between attacks

// ── Conductive crate (ORDER CRATE_TIMED, ratified D2) ─────────────────────────
// Contact inflation for the crate/device AABB test. A crate resting flush against
// a device has exactly 0px gap and float positions after a push make
// exact-equality unreliable, so the crate box is inflated by this much on all
// sides. 2px is below a quarter tile, so it can never bridge a VISIBLE gap — a
// crate must look like it is touching. Kiro ratified 2px specifically.
export const CRATE_CONTACT_PAD = 2;

// Default crate footprint when the level JSON omits w/h — exactly one tile.
export const CRATE_SIZE = 32;
