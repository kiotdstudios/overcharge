// juice.js - the shared feedback layer: particles, screen shake and hit-stop.
//
// Design rules (docs/design/GAME_DESIGN_V2.md section 9):
//  * It only LISTENS. It never changes player, level or physics state, so switching it off
//    (?juice=off) leaves the game exactly as it was.
//  * It derives events by watching state each frame (observe), so it needs no hooks inside
//    player.js. When player events exist (KIRO_ORDER_CODEX_01 C5) they can call the same
//    public methods (dust, landing, sparks, ...).
//  * Every effect returns to rest: particles die, shake decays to 0, hit-stop expires.
//  * prefers-reduced-motion: no shake, no hit-stop, fewer and calmer particles.
//  * Pure module: no DOM access. main.js passes in reducedMotion and the draw context.

import { FX, fxDuration, drawFx } from './hit-fx.js';

export const JUICE_LIMITS = Object.freeze({
  maxParticles: 400,
  maxShake: 6,          // px, hard ceiling so nothing can ever lurch the camera
  maxHitStop: 0.12,     // s, hard ceiling
});

// Night City palette: cool cyan/violet power colours and grey-blue dust.
const COLORS = Object.freeze({
  dust:   ['#7d8aa6', '#a3aec6', '#5b6785'],
  spark:  ['#9ff4ff', '#44ddff', '#ffffff'],
  power:  ['#ffc070', '#ffe0a0', '#ffffff'],
  gate:   ['#b66cff', '#44ddff', '#ffffff'],
  gold:   ['#ffd45a', '#fff1a8', '#ffffff'],
  green:  ['#44ff88', '#a8ffcc', '#ffffff'],
  hurt:   ['#ff4455', '#ff8a96', '#ffffff'],
  // blue-white electric, matching the hit FX art in assets/fx/hit (dash trail, guard, heel sparks)
  electric: ['#9ff6ff', '#38b6ff', '#ffffff'],
  // the Enforcer's hunt attacks: red wind-up glints and the slam crackle
  enforcer: ['#ff3344', '#ff9a8a', '#ffffff'],
});

// combat-movement-v2 feedback numbers (design "Juice and audio" table).
// Movement sparks (take-off, landing, skid) were retuned on 2026-12-24 (Chief review fix 4:
// "1-3 px dots" too small to read). They are now 'hot' particles (see moveSparks / draw):
// 3-4 px cyan with a white-hot core, a third of them 2x5 streaks along their motion, an
// additive glow, longer life. Old counts: take-off 5, landing 2 + fall/80 (max 10), skid 2.
export const HERO_FX = Object.freeze({
  TAKEOFF_SPARKS: 8,
  LAND_SPARKS_BASE: 4, LAND_SPARKS_PER: 60, LAND_SPARKS_MAX: 14,
  // landing ring: hot sparks shooting left and right along the floor, per side
  LAND_RING_BASE: 2, LAND_RING_PER: 150, LAND_RING_MAX: 5,
  SKID_SPARKS: 4,           // per hero-skid event (every SKID.SPARK_EVERY = 0.03 s)
  SKID_DUST: 1,             // grey puff per hero-skid event
  HURT_SPARKS: 10,          // red/white sparks at a landed enemy hit (hero-hurt), with impact-small
  SKID_SOUND_EVERY: 0.09,   // s, the hero-skid sound is emitted at most this often
  DASH_TRAIL: 3,            // particles per frame while player.dashing
  DASH_JUMP_SPARKS: 10,     // burst at a dash jump take-off
  BLOCK_SPARKS: 6,
  PERFECT_SPARKS: 14, PERFECT_HITSTOP: 0.06,
  HIT_SPARKS: 8, UPPERCUT_HITSTOP: 0.05,
  // Hit VFX (task 8.6, design "Hit VFX" table, Req 16.2-16.6)
  HIT_HITSTOP: 0.03,        // every other landed hit (jab, cross, air strike, bolt)
  CLANG_SPARKS: 10,         // shield block: blue-white, no hit-stop
  DEFEAT_SPARKS: 16, DEFEAT_SHAKE: 2, DEFEAT_SHAKE_T: 0.15,
  // combo finisher shock ('hero-shock'): sparks from the palms, per struck enemy, and a shake
  SHOCK_SPARKS: 16, SHOCK_HIT_SPARKS: 6, SHOCK_SHAKE: 2,
});

export function createJuice(opts = {}) {
  const rng = opts.rng || Math.random;
  const state = {
    enabled: opts.enabled !== false,
    reducedMotion: !!opts.reducedMotion,
    particles: [],
    shakeAmp: 0, shakeT: 0, shakeDur: 0,
    hitStopT: 0,
    time: 0,
    // observe() memory
    seen: null,
    listeners: [],
  };

  // Other systems (the audio bus) subscribe here. Events fire even when the visuals are switched off,
  // so ?juice=off does not silence the game.
  function emit(name, data = {}) { for (const fn of state.listeners) fn(name, data); }

  const pick = arr => arr[Math.floor(rng() * arr.length) % arr.length];
  const range = (a, b) => a + (b - a) * rng();

  function add(p) {
    if (!state.enabled) return;
    if (state.particles.length >= JUICE_LIMITS.maxParticles) state.particles.shift();
    state.particles.push(p);
  }

  // Reduced motion keeps a little feedback (so actions still read) but at 40% of the count.
  const count = n => Math.max(1, Math.round(n * (state.reducedMotion ? 0.4 : 1)));

  function burst({ x, y, n = 8, colors = COLORS.spark, speed = 80, spread = Math.PI * 2, angle = -Math.PI / 2,
                   life = 0.4, size = 2, gravity = 0, drag = 0.9 }) {
    for (let i = 0; i < count(n); i++) {
      const a = angle + (rng() - 0.5) * spread;
      const s = speed * range(0.4, 1);
      add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * range(0.7, 1.2), max: life,
            size, color: pick(colors), gravity, drag });
    }
  }

  // ---- named effects -------------------------------------------------------------------
  function dust(x, y, dir = 0, strength = 1) {
    // dir: -1 left, 1 right, 0 both. Low, grey puffs kicked sideways along the ground.
    const sides = dir === 0 ? [-1, 1] : [dir];
    for (const side of sides) {
      for (let i = 0; i < count(3 + 3 * strength); i++) {
        add({ x: x + side * range(0, 5), y, vx: side * range(15, 55) * (0.6 + strength * 0.5),
              vy: -range(8, 30), life: range(0.25, 0.5), max: 0.5, size: strength > 1 ? 3 : 2,
              color: pick(COLORS.dust), gravity: 40, drag: 0.86 });
      }
    }
  }

  function landing(x, y, fallSpeed) {
    if (fallSpeed >= 120) emit('land', { x, y, fallSpeed });
    // Below 220 px/s (a step down) nothing: feedback must scale with the fall.
    if (fallSpeed < 220) return;
    const strength = Math.min(2, (fallSpeed - 220) / 380);       // 0..2
    dust(x, y, 0, strength);
    if (fallSpeed > 520) shake(1 + 2.5 * Math.min(1, (fallSpeed - 520) / 300), 0.18);
  }

  function jump(x, y) { emit('jump', { x, y }); dust(x, y, 0, 0.4); }

  function sparks(x, y, dirAngle = -Math.PI / 2, n = 6) {
    burst({ x, y, n, colors: COLORS.spark, speed: 90, spread: Math.PI, angle: dirAngle, life: 0.3, drag: 0.88 });
  }

  // MIOR roster (mior-enemies.js): embers for hits and deaths, dust and shake for slams, a cyan
  // spray for pulse rings and zaps. No gravity on any of it (nothing falls).
  const EMBER = ['#ff7733', '#ffc070', '#fff4d6'];
  function miorFx(ev, e, out) {
    const feet = (e.y ?? ev.y) + (e.h || 0);
    switch (ev.name) {
      case 'mior-block': sparks(ev.x + (ev.dir || 1) * 12, ev.y, out, 6); break;
      case 'mior-hit': burst({ x: ev.x, y: ev.y, n: 7, colors: EMBER, speed: 95, life: 0.25 }); break;
      case 'mior-contact': sparks(ev.x, ev.y, out, 6); break;
      case 'mior-death':
        burst({ x: ev.x, y: ev.y, n: ev.big ? 34 : 16, colors: EMBER, speed: ev.big ? 180 : 120, life: 0.55, size: ev.big ? 3 : 2 });
        shake(ev.big ? 4 : 1.5, ev.big ? 0.35 : 0.14); if (ev.big) hitStop(0.06); break;
      case 'mior-slam':
        if (ev.heavy) { dust(ev.x, ev.y ?? feet, 0, 2.6); burst({ x: ev.x, y: (ev.y ?? feet) - 4, n: 18, colors: EMBER, speed: 190, spread: Math.PI * 0.7, angle: -Math.PI / 2, life: 0.45, size: 2 }); shake(5, 0.32); hitStop(0.05); }
        else { dust(ev.x, ev.y ?? feet, 0, 2); shake(3.5, 0.25); }
        break;
      case 'mior-bash': dust(ev.x, feet, ev.dir || 0, 0.6); break;
      case 'mior-impact': shake(2, 0.15); break;
      case 'mior-explode':
        if (ev.big) { burst({ x: ev.x, y: ev.y, n: 30, colors: EMBER, speed: 200, life: 0.5, size: 3 }); dust(ev.x, ev.y, 0, 1.5); shake(3.4, 0.24); hitStop(0.02); }
        else { burst({ x: ev.x, y: ev.y, n: 18, colors: EMBER, speed: 140, life: 0.4, size: 3 }); shake(2.2, 0.18); }
        break;
      case 'mior-zap': if (ev.hit) sparks(ev.tx, ev.ty, out + Math.PI, 10); break;
      case 'mior-pulse': burst({ x: ev.x, y: ev.y, n: 14, colors: COLORS.spark, speed: 160, life: 0.35 }); break;
      case 'mior-alert': burst({ x: ev.x, y: ev.y - 8, n: 8, colors: COLORS.power, speed: 70, spread: Math.PI / 2, life: 0.35 }); break;
      case 'mior-boss-phase': burst({ x: ev.x, y: ev.y, n: 40, colors: EMBER, speed: 210, life: 0.7, size: 3 }); shake(5, 0.5); hitStop(0.1); break;
      case 'mior-beam': shake(1.5, 0.2); break;
      case 'mior-fire': if (ev.kind === 'slug') shake(1.2, 0.08); else if (ev.kind === 'rocket') { shake(1.4, 0.08); burst({ x: ev.x, y: ev.y, n: 5, colors: EMBER, speed: 70, spread: Math.PI / 2, angle: Math.PI / 2, life: 0.3 }); } break;
      // Boss: footstep thuds, engine rev dust, the charge kick-off, the stomp and cannon recoil.
      case 'mior-boss-step': dust(ev.x, ev.y ?? feet, 0, 0.5); shake(1.1, 0.07); break;
      case 'mior-boss-rev-dust': dust(ev.x, ev.y ?? feet, -(ev.dir || 1), 0.6); break;
      case 'mior-boss-charge': dust(ev.x, ev.y ?? feet, -(ev.dir || 1), 2); shake(2.6, 0.2); break;
      case 'mior-boss-stomp': dust(ev.x, ev.y ?? feet, 0, 2.5); burst({ x: ev.x, y: (ev.y ?? feet) - 4, n: 16, colors: EMBER, speed: 150, spread: Math.PI * 0.9, angle: -Math.PI / 2, life: 0.4 }); hitStop(0.05); break;
      case 'mior-boss-recoil': shake(2, 0.12); break;
      // Sniper camo: the reveal throws a cyan spray outward, the vanish sucks a thin one upward.
      case 'mior-decloak': burst({ x: ev.x, y: ev.y, n: 16, colors: COLORS.spark, speed: 130, life: 0.32 }); break;
      case 'mior-cloak': burst({ x: ev.x, y: ev.y, n: 10, colors: COLORS.spark, speed: 60, spread: Math.PI / 3, angle: -Math.PI / 2, life: 0.4, drag: 0.9 }); break;
    }
  }

  function chargeJump(x, y) {
    // Two low, outward-moving pixel waves plus a crackle at the launch feet.
    burst({ x, y: y - 3, n: 12, colors: COLORS.spark, speed: 105,
      spread: Math.PI * 0.85, angle: -Math.PI / 2, life: 0.32, size: 2 });
    for (const side of [-1, 1]) {
      for (let i = 0; i < count(5); i++) {
        add({ x: x + side * i * 3, y: y - (i % 2) * 2,
          vx: side * (72 + i * 8), vy: -5 - i * 2, life: 0.22 + i * 0.02,
          max: 0.34, size: 2, kind: 'wave', direction: side,
          color: pick(COLORS.spark), gravity: 0, drag: 0.96 });
      }
    }
  }

  function chargeSprint(x, y, direction) {
    // Short stepped bolts trail behind the moving feet; no smooth glow overlay.
    for (let i = 0; i < count(5); i++) {
      add({ x: x - direction * range(1, 12), y: y - range(1, 9),
        vx: -direction * range(38, 105), vy: -range(5, 35),
        life: range(0.13, 0.28), max: 0.28, size: i % 3 === 0 ? 3 : 2,
        kind: 'bolt', direction: -direction,
        color: pick(COLORS.spark), gravity: 35, drag: 0.9 });
    }
  }

  // A stream of sparks travelling from `from` to `to` (absorb: object -> hero, charge: hero -> object).
  function stream(from, to, rate = 1, colors = COLORS.spark) {
    const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1;
    const speed = 150 + 120 * rate;
    for (let i = 0; i < count(1 + rate); i++) {
      add({ x: from.x + range(-3, 3), y: from.y + range(-3, 3),
            vx: dx / len * speed + range(-20, 20), vy: dy / len * speed + range(-30, 10),
            life: Math.min(0.5, len / speed + 0.05), max: 0.5, size: 2, color: pick(colors),
            gravity: 0, drag: 1 });
    }
  }

  function gateBurst(x, y) {
    emit('gate-open', { x, y });
    burst({ x, y, n: 28, colors: COLORS.gate, speed: 170, life: 0.7, gravity: 60, size: 3 });
    shake(3, 0.28);
    hitStop(0.07);
  }
  function checkpointBurst(x, y) { emit('checkpoint', { x, y }); burst({ x, y, n: 14, colors: COLORS.green, speed: 110, life: 0.6, gravity: -20 }); }
  function chestBurst(x, y) { emit('chest-open', { x, y }); burst({ x, y, n: 20, colors: COLORS.gold, speed: 130, life: 0.6, gravity: 80, size: 3 }); shake(2, 0.2); }
  function dryPuff(x, y) { emit('source-dry', { x, y }); burst({ x, y, n: 8, colors: COLORS.power, speed: 60, life: 0.35, gravity: 20 }); }
  function hurt(x, y) { emit('hurt', { x, y }); burst({ x, y, n: 12, colors: COLORS.hurt, speed: 140, life: 0.4, size: 3 }); shake(3, 0.2); hitStop(0.05); }

  // A landed enemy hit on the Hero (player 'hero-hurt' { x: the side that was hit, y: chest,
  // dir: the way he is knocked }). Replaces hurt()'s round burst for that hit, so the 'hurt'
  // sound, shake and hit-stop happen once: impact-small at the contact point and red/white
  // sparks spraying the way he is knocked.
  function heroHurt(ev) {
    const dir = ev.dir < 0 ? -1 : 1;
    emit('hurt', { x: ev.x, y: ev.y });
    playFx('impact-small', ev.x, ev.y, { flip: dir < 0 });
    burst({ x: ev.x, y: ev.y, n: HERO_FX.HURT_SPARKS, colors: COLORS.hurt, speed: 150, spread: Math.PI * 0.9,
      angle: dir > 0 ? -0.3 : Math.PI + 0.3, life: 0.4, size: 3, gravity: 160, drag: 0.9 });
    shake(3, 0.2);
    hitStop(0.05);
  }

  // Movement sparks ('hot' particles, drawn with a white core, a glow and some as streaks).
  // angle/spread in radians; o.gravity px/s^2 pulls them down so a spray arcs.
  function moveSparks(x, y, angle, n, o = {}) {
    const { spread = Math.PI * 0.8, speed = 120, life = 0.45, gravity = 0, drag = 0.9 } = o;
    for (let i = 0; i < count(n); i++) {
      const a = angle + (rng() - 0.5) * spread;
      const s = speed * range(0.5, 1);
      add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * range(0.7, 1.15), max: life,
        size: i % 2 ? 3 : 4, kind: 'hot', streak: i % 3 === 0, color: pick(COLORS.electric.slice(0, 2)),
        gravity, drag });
    }
  }

  // ---- combat-movement-v2: Hero and Enforcer hunt events ---------------------------------
  // Electric sparks: the same burst as sparks() but blue-white.
  const zap = (x, y, angle, n, o = {}) => burst({ x, y, n, colors: COLORS.electric, speed: 95, spread: Math.PI * 0.8,
    angle, life: 0.28, drag: 0.88, ...o });

  // A sprite effect from assets/fx/hit (hit-fx.js FX), centred on (x, y). It shares the
  // particle list and its cap. update() advances it (held still during a hit-stop, so the
  // impact's first frame holds through the freeze) and removes it after its last frame.
  // Not reduced by reducedMotion: it does not move the camera and lasts about half a second.
  function playFx(name, x, y, { scale = 1, flip = false } = {}) {
    if (!FX[name]) return;
    add({ kind: 'fx', name, x, y, t: 0, scale, flip, dur: fxDuration(name) });
  }

  // A Hero hit on an Enemy: the combo's 'hero-hit' (player.events) or a bolt's
  // (level.fxEvents). Design "Hit VFX" table:
  //   blocked  (the Enforcer's shield) clang at the contact point (the shield edge facing the
  //            Hero), 10 blue-white sparks glancing back toward the Hero, no hit-stop. The clang
  //            art sprays up-right, so it is flipped when the Hero is on the shield's left.
  //   landed   impact-small (impact-large for the uppercut) at the contact point, 8 sparks away
  //            from the Hero, hit-stop 0.03 s (0.05 s uppercut).
  //   defeated the defeat burst at the Enemy centre REPLACES the impact (one burst, not two), with
  //            16 sparks instead of 8 and shake(2, 0.15); the landed hit-stop still applies.
  // 'ignored' (a hit on a dead Enforcer) and whiffs play nothing. The white flash is not set
  // here: the Enemy's own hit() sets _whiteT, so juice stays a listener (and ?juice=off keeps it).
  function onHeroHit(ev, player) {
    if (!ev.connected || ev.result === 'ignored') return;
    const heroX = player ? player.x + player.w / 2 : ev.x;
    const ex = ev.ex ?? ev.x, ey = ev.ey ?? ev.y;
    const dir = ev.dir ? Math.sign(ev.dir) : (ex >= heroX ? 1 : -1);  // from the Hero toward the Enemy
    const away = dir > 0 ? 0 : Math.PI;
    const hx = ev.hitX ?? ex, hy = ev.hitY ?? ey;
    if (ev.result === 'blocked') {
      playFx('clang', hx, hy, { flip: dir > 0 });
      zap(hx, hy, away + Math.PI, HERO_FX.CLANG_SPARKS, { speed: 110 });
      return;
    }
    if (ev.defeated || ev.result === 'killed') {
      playFx('defeat', ex, ey);
      zap(ex, ey, away, HERO_FX.DEFEAT_SPARKS, { speed: 150, spread: Math.PI * 2, life: 0.4, size: 3 });
      shake(HERO_FX.DEFEAT_SHAKE, HERO_FX.DEFEAT_SHAKE_T);
    } else if (ev.move !== 'bolt') {
      // A landed bolt already shows the projectile impact (ElectricBolt._end -> projectile-fx
      // impact), so the bolt skips impact-small and the landed sparks; it keeps the hit-stop.
      playFx(ev.move === 'uppercut' ? 'impact-large' : 'impact-small', hx, hy);
      zap(hx, hy, away, HERO_FX.HIT_SPARKS, { speed: 120 });
    }
    hitStop(ev.move === 'uppercut' ? HERO_FX.UPPERCUT_HITSTOP : HERO_FX.HIT_HITSTOP);
  }

  // One Hero event (player.events). Emits for the audio bus (the skid sound rate-limited), then
  // the visuals. The take-off and landing dust, shake and 'jump'/'land' sounds already come from
  // observe()'s own grounded/vy watch, so these two events only ADD sparks.
  function onHeroEvent(ev, player, s) {
    const facing = player && player._facingRight === false ? -1 : 1;
    if (ev.name !== 'hero-skid') emit(ev.name, ev);
    switch (ev.name) {
      case 'hero-takeoff':
        // a fan pushed down and out from the feet, then falling back
        moveSparks(ev.x, ev.y - 1, -Math.PI / 2, HERO_FX.TAKEOFF_SPARKS, { spread: Math.PI * 1.2, speed: 130, gravity: 260 });
        return;
      case 'hero-land': {
        const f = ev.fallSpeed || 0;
        const n = Math.min(HERO_FX.LAND_SPARKS_MAX, Math.floor(HERO_FX.LAND_SPARKS_BASE + f / HERO_FX.LAND_SPARKS_PER));
        moveSparks(ev.x, ev.y - 1, -Math.PI / 2, n, { spread: Math.PI * 1.1, speed: 110 + f * 0.15, gravity: 300 });
        // the ring: a short horizontal spray along the floor both ways, faster for a harder landing
        const ring = Math.min(HERO_FX.LAND_RING_MAX, Math.floor(HERO_FX.LAND_RING_BASE + f / HERO_FX.LAND_RING_PER));
        for (const side of [-1, 1])
          moveSparks(ev.x + side * 4, ev.y - 1, side > 0 ? -0.08 : Math.PI + 0.08, ring,
            { spread: 0.25, speed: 90 + f * 0.3, life: 0.35, gravity: 60, drag: 0.94 });
        return;
      }
      case 'hero-skid': {
        if (s.skidSndT <= 1e-9) { emit(ev.name, ev); s.skidSndT = HERO_FX.SKID_SOUND_EVERY; }
        // backward and up from the heel in an arc that gravity brings down (dir = slide direction)
        const d = (ev.dir || facing) > 0 ? 1 : -1;
        // 0.85 rad above the floor at up to 160 px/s: the arc peaks about 15-20 px up, then falls
        moveSparks(ev.x, ev.y - 1, d > 0 ? Math.PI + 0.85 : -0.85, HERO_FX.SKID_SPARKS,
          { spread: 0.6, speed: 160, life: 0.42, gravity: 420 });
        for (let i = 0; i < count(HERO_FX.SKID_DUST); i++)
          add({ x: ev.x - d * range(0, 4), y: ev.y - 1, vx: -d * range(10, 35), vy: -range(6, 18),
            life: range(0.3, 0.5), max: 0.5, size: 3, color: pick(COLORS.dust), gravity: 20, drag: 0.88 });
        return;
      }
      case 'hero-hurt': heroHurt(ev); s.hurtByEvent = true; return;
      case 'hero-dash': return;   // the trail itself streams from player.dashing
      case 'hero-dash-jump':      // a burst kicked back off the feet; the trail streams from player.dashJumpBoost
        zap(ev.x - (ev.dir || 1) * 6, ev.y - 6, (ev.dir || 1) > 0 ? Math.PI : 0, HERO_FX.DASH_JUMP_SPARKS, { spread: 0.9, speed: 140, life: 0.3 });
        shake(1, 0.08);
        return;
      case 'hero-block':
      case 'hero-perfect-block': {
        const gx = player ? player.x + player.w / 2 + facing * (player.w / 2 + 3) : ev.x;
        const out = facing > 0 ? 0 : Math.PI;
        if (ev.name === 'hero-block') { zap(gx, ev.y, out, HERO_FX.BLOCK_SPARKS); return; }
        zap(gx, ev.y, out, HERO_FX.PERFECT_SPARKS, { speed: 150, spread: Math.PI * 1.2, life: 0.4, size: 3 });
        hitStop(HERO_FX.PERFECT_HITSTOP);
        shake(1.5, 0.1);
        return;
      }
      case 'hero-hit': onHeroHit(ev, player); return;
      case 'hero-shock': {
        // the combo finisher: a ring of sparks from the palms, a spray at each struck enemy
        const out = (ev.dir || facing) > 0 ? 0 : Math.PI;
        zap(ev.x, ev.y, out, HERO_FX.SHOCK_SPARKS, { speed: 190, spread: Math.PI * 1.6, life: 0.32, size: 3 });
        for (const t of ev.targets || []) zap(t.x, t.y, out, HERO_FX.SHOCK_HIT_SPARKS, { speed: 140, spread: Math.PI });
        shake(HERO_FX.SHOCK_SHAKE, 0.12);
        return;
      }
    }
  }

  // The Enforcer's hunt attacks (Req 11.12): wind-up glints, the slam, a Shockwave hit.
  // The event itself was already emitted for the audio bus by observe().
  function onEnforcerHuntEvent(ev, e, facing) {
    const front = facing > 0 ? (e.x ?? ev.x) + (e.w || 0) : (e.x ?? ev.x);
    const feetY = (e.y ?? ev.y) + (e.h || 0);
    const out = facing > 0 ? 0 : Math.PI;
    const red = (x, y, angle, n, o = {}) => burst({ x, y, n, colors: COLORS.enforcer, speed: 70,
      spread: Math.PI * 0.6, angle, life: 0.3, drag: 0.88, ...o });
    if (ev.name === 'enforcer-bash-windup') red(front, ev.y, out, 4, { speed: 45, life: 0.22 });
    else if (ev.name === 'enforcer-slam-windup') {
      for (let i = 0; i < 3; i++) red((e.x ?? ev.x) + (e.w || 0) * (i + 1) / 4, feetY, -Math.PI / 2, 2,
        { speed: 60, spread: 0.5, life: 0.45, gravity: -30 });
    } else if (ev.name === 'enforcer-slam') {
      const x = ev.x ?? front, y = ev.y ?? feetY, dir = ev.dir || facing;
      dust(x, y, dir, 1.2);
      red(x, y - 2, dir > 0 ? -0.35 : Math.PI + 0.35, 10, { speed: 140, spread: 0.7 });
      shake(2, 0.15);
    } else if (ev.name === 'enforcer-wave-hit') {
      sparks(ev.x, (ev.y ?? feetY) - 8, -Math.PI / 2, ev.result === 'landed' ? 10 : 6);
    }
  }

  // The electric trail: a few blue-white bolts behind him every frame he dashes.
  function dashTrail(player) {
    const dir = Math.sign(player.vx || 0) || (player._facingRight === false ? -1 : 1);
    const bx = player.x + player.w / 2 - dir * player.w / 2;
    for (let i = 0; i < count(HERO_FX.DASH_TRAIL); i++) {
      add({ x: bx - dir * range(0, 6), y: player.y + range(4, player.h - 2),
        vx: -dir * range(20, 70), vy: range(-20, 20), life: range(0.12, 0.24), max: 0.24,
        size: 2, kind: i === 0 ? 'bolt' : undefined, direction: -dir,
        color: pick(COLORS.electric), gravity: 0, drag: 0.86 });
    }
  }

  function shake(amp, dur = 0.2) {
    if (!state.enabled || state.reducedMotion) return;
    amp = Math.min(JUICE_LIMITS.maxShake, Math.max(0, amp));
    if (amp > state.shakeAmp * (state.shakeT / (state.shakeDur || 1))) {   // never weaken a bigger shake in progress
      state.shakeAmp = amp; state.shakeT = dur; state.shakeDur = dur;
    }
  }
  function hitStop(sec) {
    if (!state.enabled || state.reducedMotion) return;
    state.hitStopT = Math.min(JUICE_LIMITS.maxHitStop, Math.max(state.hitStopT, sec));
  }

  // ---- per-frame -----------------------------------------------------------------------
  function update(dt) {
    state.time += dt;
    const held = state.hitStopT > 0;           // sprite FX hold their frame during a hit-stop
    if (state.hitStopT > 0) state.hitStopT = Math.max(0, state.hitStopT - dt);
    if (state.shakeT > 0) {
      state.shakeT = Math.max(0, state.shakeT - dt);
      if (state.shakeT === 0) state.shakeAmp = 0;
    }
    const ps = state.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      if (p.kind === 'fx') {
        if (!held) p.t += dt;
        if (p.done || p.t >= p.dur) ps.splice(i, 1);
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) { ps.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      const d = Math.pow(p.drag, dt * 60);
      p.vx *= d; p.vy *= d;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
  }

  // True while a hit-stop freeze is running. main.js should skip the world update then.
  function frozen() { return state.enabled && state.hitStopT > 0; }

  // Whole-pixel camera offset. Deterministic from the clock, so tests and recordings repeat.
  function shakeOffset() {
    if (!state.enabled || state.shakeT <= 0) return { x: 0, y: 0 };
    const k = state.shakeT / (state.shakeDur || 1);               // 1 -> 0
    const a = state.shakeAmp * k;
    return { x: Math.round(Math.sin(state.time * 91) * a), y: Math.round(Math.cos(state.time * 77) * a) };
  }

  function draw(ctx) {
    if (!state.enabled || !state.particles.length) return;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (const p of state.particles) {
      if (p.kind === 'fx') {
        ctx.globalAlpha = 1;
        if (!drawFx(ctx, p.name, p.x, p.y, p.t, { scale: p.scale, flip: p.flip })) p.done = true;
        continue;
      }
      const k = Math.max(0, Math.min(1, p.life / p.max));
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.fillStyle = p.color;
      const s = Math.max(1, Math.round(p.size * (0.5 + 0.5 * k)));
      const px = Math.round(p.x), py = Math.round(p.y);
      if (p.kind === 'bolt') {
        // Three connected, hard-edged steps read as a tiny lightning bolt at game scale.
        ctx.fillRect(px, py, 2, 2);
        ctx.fillRect(px + p.direction * 2, py - 2, 3, 2);
        ctx.fillRect(px + p.direction * 4, py - 4, 2, 3);
      } else if (p.kind === 'wave') {
        ctx.fillRect(px, py, 6, 2);
        ctx.fillRect(px + p.direction * 4, py - 2, 3, 2);
      } else if (p.kind === 'hot') {
        // Movement spark: a soft additive glow, the cyan body (a 2x5 streak along its motion,
        // or a 3-4 px square), and a white-hot core. Shrinks by at most 1 px as it dies.
        const hs = Math.max(2, p.size - (k < 0.4 ? 1 : 0));
        const along = Math.abs(p.vx) >= Math.abs(p.vy);
        const w = p.streak ? (along ? 5 : 2) : hs, h = p.streak ? (along ? 2 : 5) : hs;
        const x0 = Math.round(p.x - w / 2), y0 = Math.round(p.y - h / 2);
        const a = ctx.globalAlpha;
        const op = ctx.globalCompositeOperation;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a * 0.3;
        ctx.fillRect(x0 - 2, y0 - 2, w + 4, h + 4);
        ctx.globalCompositeOperation = op;
        ctx.globalAlpha = a;
        ctx.fillRect(x0, y0, w, h);
        ctx.fillStyle = '#ffffff';
        if (p.streak) ctx.fillRect(along ? x0 + 1 : x0, along ? y0 : y0 + 1, along ? w - 2 : 1, along ? 1 : h - 2);
        else ctx.fillRect(x0 + 1, y0 + 1, Math.max(1, w - 2), Math.max(1, h - 2));
      } else {
        ctx.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
      }
    }
    ctx.restore();
  }

  // Tell the audio bus to end any absorb/charge loop. Called when play stops (level complete, game over,
  // title), on a level change, on a checkpoint rewind and when the module is switched off. Without it the
  // charge hum started at the exit gate kept playing into the next level, because observe() only runs
  // while the game state is PLAYING and so never saw the player stop charging.
  function stopLoops() {
    const s = state.seen;
    if (!s) return;
    if (s.absorbOn) { s.absorbOn = false; emit('absorb', { active: false, rate: 0 }); }
    if (s.chargeOn) { s.chargeOn = false; emit('charge', { active: false, rate: 0 }); }
  }

  // Watches the game and fires the effects. Reads only; never writes to player or level.
  function observe(player, level, dt) {
    if (!player || !level) return;
    const feetX = player.x + player.w / 2, feetY = player.y + player.h;
    let s = state.seen;
    if (!s || s.level !== level) {
      stopLoops();                       // a new level must never inherit the last level's hum
      s = state.seen = { level, grounded: !!player.grounded, vy: player.vy || 0, hurt: player._hurtFlash || 0,
                         laddered: !!player._ladder, gates: new Map(), cps: new Map(), chests: new Map(),
                         drained: new Map(), streamT: 0, sprintT: 0, acT: 0, peakFall: 0,
                         chargeJumpCount: 0,
                         absorbOn: false, chargeOn: false, absorbRate: 0, chargeRate: 0 };
    }
    // Enemies that push their own events (the Enforcer): emit each by name for the audio bus, add the
    // matching effect, then clear the list. Emitting does not depend on `enabled`; the effects do.
    for (const e of level.enemies || []) {
      if (!Array.isArray(e.events) || !e.events.length) continue;
      const facing = e.facing < 0 ? -1 : 1;
      for (const ev of e.events) {
        emit(ev.name, ev);
        const out = (ev.dir ?? facing) < 0 ? Math.PI : 0;       // out of the shield, toward the facing side
        if (ev.name === 'enforcer-block') sparks(ev.x, ev.y, out, 6);
        else if (ev.name === 'enforcer-impact') { sparks(ev.x, ev.y, out + Math.PI, 12); shake(1.5, 0.12); }
        else if (ev.name === 'enforcer-bash') dust(ev.x, (e.y ?? ev.y) + (e.h || 0), ev.dir || 0, 0.4);
        else if (ev.name === 'elite-telegraph') sparks(ev.x, ev.y, out, 4);
        else if (ev.name === 'elite-dash') dust(ev.x, (e.y ?? ev.y) + (e.h || 0), -facing, 0.25);
        else if (ev.name === 'elite-slash') sparks(ev.x, ev.y, out, 9);
        else if (ev.name === 'elite-hit' || ev.name === 'elite-contact' || ev.name === 'elite-defeat') sparks(ev.x, ev.y, out, 7);
        else if (ev.name.startsWith('mior-')) miorFx(ev, e, out);
        else onEnforcerHuntEvent(ev, e, facing);
      }
      e.events.length = 0;
    }
    // The Hero's own events (combat-movement-v2): drained the same way.
    s.skidSndT = Math.max(0, (s.skidSndT || 0) - dt);
    if (Array.isArray(player.events) && player.events.length) {
      for (const ev of player.events) onHeroEvent(ev, player, s);
      player.events.length = 0;
    }
    // Bolt hits (Req 16.2): ElectricBolt has no player, so it queues its 'hero-hit' on the level.
    if (Array.isArray(level.fxEvents) && level.fxEvents.length) {
      for (const ev of level.fxEvents) onHeroEvent(ev, player, s);
      level.fxEvents.length = 0;
    }
    if ((player.dashing || player.dashJumpBoost) && state.enabled) dashTrail(player);
    // landing / jumping
    if (!player.grounded) s.peakFall = Math.max(s.peakFall, player.vy || 0);
    if (player.grounded && !s.grounded) { landing(feetX, feetY, Math.max(s.vy, s.peakFall)); s.peakFall = 0; }
    if (!player.grounded && s.grounded && (player.vy || 0) < -150) jump(feetX, feetY);
    if ((player.chargeJumpCount || 0) !== s.chargeJumpCount) {
      chargeJump(feetX, feetY);
      s.chargeJumpCount = player.chargeJumpCount || 0;
    }
    s.sprintT -= dt;
    if (player.chargeSprinting && Math.abs(player.vx || 0) > 1 && s.sprintT <= 0) {
      chargeSprint(feetX, feetY, Math.sign(player.vx));
      s.sprintT = 0.055;
    }
    s.grounded = !!player.grounded;
    s.vy = player.vy || 0;
    // hurt
    // A hurt that came with a 'hero-hurt' event this frame already had its effect (heroHurt);
    // the _hurtFlash watch covers the rest (takeDamage and any stun without an event).
    const hurtNow = player._hurtFlash || 0;
    if (hurtNow > s.hurt + 0.05 && !s.hurtByEvent) hurt(feetX, player.y + player.h / 2);
    s.hurt = hurtNow;
    s.hurtByEvent = false;
    // absorb / charge loops for the audio bus: report changes only, never every frame
    const rate = 1 + (player.usableEnergy || 0) / 25;           // mirrors the charge-speed formula
    const absorbOn = !!(player.absorbing && player.absorbTarget), chargeOn = !!(player.discharging && player.dischargeTarget);
    if (absorbOn !== s.absorbOn || (absorbOn && Math.abs(rate - s.absorbRate) > 0.05)) { emit('absorb', { active: absorbOn, rate }); s.absorbOn = absorbOn; s.absorbRate = rate; }
    if (chargeOn !== s.chargeOn || (chargeOn && Math.abs(rate - s.chargeRate) > 0.05)) { emit('charge', { active: chargeOn, rate }); s.chargeOn = chargeOn; s.chargeRate = rate; }
    // absorb / charge streams (rate-aware: more bursts when the transfer is fast)
    s.streamT -= dt;
    if (s.streamT <= 0) {
      s.streamT = 0.04;
      const chest = { x: feetX, y: player.y + player.h * 0.45 };
      if (player.absorbing && player.absorbTarget) {
        const t = player.absorbTarget;
        stream({ x: t.cx ?? t.x, y: t.cy ?? t.y }, chest, 1 + (player.usableEnergy || 0) / 25, COLORS.spark);
      }
      if (player.discharging && player.dischargeTarget) {
        const t = player.dischargeTarget;
        stream(chest, { x: t.cx ?? t.x, y: t.cy ?? t.y }, 1 + (player.usableEnergy || 0) / 25, COLORS.power);
      }
    }
    // gates opening, checkpoints, chests, sources running dry: one burst per transition
    for (const g of level.gates || []) {
      const was = s.gates.get(g);
      if (was === false && g.open) gateBurst(g.x + g.w / 2, g.y + g.h / 2);
      s.gates.set(g, !!g.open);
    }
    for (const c of level.checkpoints || []) {
      const was = s.cps.get(c);
      if (was === false && c.activated) checkpointBurst(c.x, c.y - 10);
      s.cps.set(c, !!c.activated);
    }
    for (const c of level.chests || []) {
      const was = s.chests.get(c);
      if (was === false && c.opened) chestBurst(c.x + 16, c.y + 10);
      s.chests.set(c, !!c.opened);
    }
    for (const src of level.sources || []) {
      const was = s.drained.get(src);
      if (was === false && src.drained) dryPuff(src.cx ?? src.x, src.cy ?? src.y);
      s.drained.set(src, !!src.drained);
    }
    s.acT -= dt;
    if (s.acT <= 0) {
      s.acT = 0.18;
      for (const src of level.sources || []) {
        if (src.kind !== 'hvac' || !src.powered) continue;
        burst({ x: src.cx, y: src.y + src.h, n: 2, colors: ['#91bcca', '#b1d1d7'],
          speed: 18, angle: Math.PI / 2, spread: 0.6, life: 0.65, size: 1 });
      }
    }
  }

  return {
    // effects
    dust, landing, jump, sparks, chargeJump, chargeSprint, stream, burst, playFx,
    gateBurst, checkpointBurst, chestBurst, dryPuff, hurt, shake, hitStop,
    // loop
    update, draw, observe, frozen, shakeOffset,
    // control
    on(fn) { state.listeners.push(fn); return () => { state.listeners = state.listeners.filter(f => f !== fn); }; },
    setEnabled(v) { state.enabled = !!v; if (!v) this.clear(); },
    setReducedMotion(v) { state.reducedMotion = !!v; if (v) { state.shakeT = 0; state.shakeAmp = 0; state.hitStopT = 0; } },
    stopLoops,
    clear() { stopLoops(); state.particles.length = 0; state.shakeT = 0; state.shakeAmp = 0; state.hitStopT = 0; state.seen = null; },
    // inspection (tests and the dev overlay)
    get particleCount() { return state.particles.length; },
    // copies of the live sprite effects: { name, x, y, t, scale, flip }
    get fxParticles() {
      return state.particles.filter(p => p.kind === 'fx')
        .map(({ name, x, y, t, scale, flip }) => ({ name, x, y, t, scale, flip }));
    },
    get enabled() { return state.enabled; },
    get reducedMotion() { return state.reducedMotion; },
    get shakeAmplitude() { return state.shakeT > 0 ? state.shakeAmp * state.shakeT / (state.shakeDur || 1) : 0; },
    get hitStopRemaining() { return state.hitStopT; },
  };
}
