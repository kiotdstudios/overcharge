// projectile-fx.js - gives every projectile a life (Chief, 2026-12-25: "projectiles have no life no
// dynamics they shoot and then disappear nothing happens on collision and they all look the same").
//
// Visual only, like juice.js: nothing here changes player, enemy or level state. Projectiles call the
// emitters (muzzleFlash, impact, fizzle, shed); main.js ticks updateProjectileFx(dt), draws scorch decals
// under the actors and sparks over them, and drains the event queue into juice (shake, hit-stop) and the
// audio bus.
//
// Variation:
//  * The hero's bolt takes the colour of his charge band when fired (the same red / amber / cyan the HUD
//    bar shows, violet and bigger when a bank cell is full), so the shot reads the state of the meter.
//  * Every shot gets a seed: size, wobble, crackle arcs and trail forks differ shot to shot.
//  * Hostile shots stay hot red / orange (drone blast, wheel plasma, sentry laser). No pink, no magenta.
// Every effect dies: sparks last under half a second, scorch marks cool and fade in a few seconds.
// Nothing ambient and nothing that drifts down the screen (the "snow" ruling).

export const PROJECTILE_FX_LIMITS = Object.freeze({ sparks: 320, rings: 32, flashes: 32, arcs: 32, decals: 28, events: 48 });

const pal = o => Object.freeze(o);
export const BOLT_PALETTES = Object.freeze({
  low:    pal({ core: '#fff2ec', hot: '#ffb3a3', mid: '#ff4f3f', deep: '#a31f2c' }),
  medium: pal({ core: '#fffbe6', hot: '#ffe9a0', mid: '#ffcc00', deep: '#b8790a' }),
  high:   pal({ core: '#ffffff', hot: '#b8f7ff', mid: '#44ddff', deep: '#1f6fd6' }),
  banked: pal({ core: '#ffffff', hot: '#e4ccff', mid: '#a565ef', deep: '#4c25b8' }),
  // the charged shot (hold L): white-hot core, electric cyan body, deep blue rim
  overcharge: pal({ core: '#ffffff', hot: '#e6fdff', mid: '#6ff0ff', deep: '#2f63ff' }),
});
export const HOSTILE_PALETTES = Object.freeze({
  blast:  pal({ core: '#fff4d6', hot: '#ffc070', mid: '#ff7733', deep: '#b8330e' }),
  plasma: pal({ core: '#fff1ba', hot: '#ffb660', mid: '#ff4a2a', deep: '#9c1a1a' }),
  laser:  pal({ core: '#fff0ed', hot: '#ff9a84', mid: '#ff3b3b', deep: '#a5122b' }),
});

// Same thresholds as CHARGE_BANDS in energy-hud.js (30% / 60%); _dev/projectile_fx.mjs keeps them in step.
export function boltVariant(charge, maxCharge, bankedPips = 0) {
  if (bankedPips > 0) return 'banked';
  const f = Math.max(0, Math.min(1, maxCharge > 0 ? charge / maxCharge : 0));
  return f > 0.6 ? 'high' : f > 0.3 ? 'medium' : 'low';
}

// ── deterministic noise ───────────────────────────────────────────────────────
export function hash01(a, b = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
let _shot = 0x51ed;
export function nextShotSeed() { _shot = (_shot + 0x6d2b79f5) | 0; return Math.floor(hash01(_shot, 77) * 0x7fffffff); }
let _r = 0x2f6b1d;
function rnd() { _r = (_r + 0x6d2b79f5) | 0; return hash01(_r, 13); }
const range = (a, b) => a + (b - a) * rnd();

// Per-shot look: everything a shot needs to differ from the last one.
export function shotLook(seed, power = 1) {
  return Object.freeze({
    scale:   (0.9 + hash01(seed, 1) * 0.28) * (power > 1 ? 1.18 : 1),
    wobAmp:  0.6 + hash01(seed, 2) * 2.2,
    wobFreq: 14 + hash01(seed, 3) * 16,
    phase:   hash01(seed, 4) * Math.PI * 2,
    arcs:    2 + Math.floor(hash01(seed, 5) * 3),
    trail:   7 + Math.floor(hash01(seed, 6) * 5),
    jag:     2 + hash01(seed, 7) * 3,
  });
}

// ── state ─────────────────────────────────────────────────────────────────────
const S = { sparks: [], rings: [], flashes: [], arcs: [], decals: [], events: [], time: 0, reduced: false };
const _trails = new WeakMap();
const cap = (arr, n) => { while (arr.length > n) arr.shift(); };
const fewer = n => Math.max(1, Math.round(n * (S.reduced ? 0.4 : 1)));

function pushEvent(ev) { if (!ev.name && !ev.shake && !ev.stop) return; S.events.push(ev); cap(S.events, PROJECTILE_FX_LIMITS.events); }
export function drainProjectileEvents() { const out = S.events; S.events = []; return out; }
export function projectileFxCounts() {
  return { sparks: S.sparks.length, rings: S.rings.length, flashes: S.flashes.length, arcs: S.arcs.length,
    decals: S.decals.length, events: S.events.length };
}
export function clearProjectileFx() {
  for (const k of ['sparks', 'rings', 'flashes', 'arcs', 'decals', 'events']) S[k].length = 0;
}

// Positions a projectile has passed through, newest first. Kept off the projectile so checkpoint
// snapshots ({...b}) stay plain data.
export function trackTrail(obj, x, y, n = 8) {
  let tr = _trails.get(obj);
  if (!tr) _trails.set(obj, tr = []);
  tr.unshift({ x, y });
  if (tr.length > n) tr.length = n;
  return tr;
}
export function trailOf(obj) { return _trails.get(obj) || []; }

function sparks(x, y, angle, spread, n, p, speed, { gravity = 340, life = 0.32, size = 1, drag = 0.9 } = {}) {
  for (let i = 0; i < fewer(n); i++) {
    const a = angle + (rnd() - 0.5) * spread, s = speed * range(0.35, 1);
    S.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * range(0.55, 1.15), max: life,
      size: rnd() < 0.25 ? size + 1 : size, gravity, drag, pal: p });
  }
  cap(S.sparks, PROJECTILE_FX_LIMITS.sparks);
}
function ring(x, y, r0, r1, life, p) { S.rings.push({ x, y, r0, r1, life, max: life, pal: p }); cap(S.rings, PROJECTILE_FX_LIMITS.rings); }
function flash(x, y, r, life, p) { S.flashes.push({ x, y, r, life, max: life, pal: p }); cap(S.flashes, PROJECTILE_FX_LIMITS.flashes); }
function arc(x, y, angle, len, life, p, seed) { S.arcs.push({ x, y, angle, len, life, max: life, pal: p, seed }); cap(S.arcs, PROJECTILE_FX_LIMITS.arcs); }

// ── emitters ──────────────────────────────────────────────────────────────────
export function muzzleFlash(x, y, angle, p = BOLT_PALETTES.high, { power = 1, sound = 'bolt-fire' } = {}) {
  flash(x, y, 6 + 3 * power, 0.08, p);
  ring(x, y, 2, 9 + 4 * power, 0.12, p);
  sparks(x, y, angle, 1.1, 6 + 2 * power, p, 170, { gravity: 0, life: 0.16, drag: 0.85 });
  arc(x, y, angle + range(-0.7, 0.7), 8 + 4 * power, 0.07, p, Math.floor(rnd() * 1e6));
  pushEvent({ name: sound, x, y, pitch: range(0.93, 1.08) });
}

// surface: 'wall' (terrain, crates, closed gates), 'enemy', 'kill', 'shield', 'player'
export function impact(x, y, { nx = 0, ny = -1, pal: p = BOLT_PALETTES.high, power = 1, surface = 'wall', sound } = {}) {
  const out = Math.atan2(ny, nx);
  const big = surface === 'kill' ? 1.7 : surface === 'enemy' ? 1.25 : 1;
  const k = power * big;
  // No flash on the hero (Diel 12-27: it read as a red square over him); his sprite flashes red instead.
  if (surface !== 'player') flash(x, y, 11 + 7 * k, 0.12, p);
  ring(x, y, 3, 20 + 14 * k, 0.28, p);
  ring(x, y, 2, 9 + 6 * k, 0.16, p);
  if (surface === 'kill') { ring(x, y, 6, 48 + 12 * power, 0.45, p); flash(x, y, 26, 0.16, p); }
  const spread = surface === 'wall' ? 2.2 : surface === 'shield' ? 1.2 : Math.PI * 1.6;
  sparks(x, y, out, spread, Math.round(18 * k), p, 140 + 140 * k, { life: 0.38 });
  // a few hot chunks that fly further and arc down
  sparks(x, y, out - Math.PI / 2 * Math.sign(nx || 1) * 0.3, spread * 0.8, Math.round(5 * k), p, 230 + 70 * k,
    { life: 0.46, size: 2, gravity: 520, drag: 0.94 });
  const seed = Math.floor(rnd() * 1e6);
  const along = out + Math.PI / 2;
  const nArcs = surface === 'wall' ? 2 + Math.round(k) : 3 + Math.round(k);
  for (let i = 0; i < nArcs; i++) {
    const a = surface === 'wall' ? along + (i % 2 ? Math.PI : 0) + range(-0.45, 0.45) : out + range(-1.6, 1.6);
    arc(x, y, a, range(14, 26) * Math.min(1.6, k), range(0.2, 0.34), p, seed + i * 31);
  }
  if (surface === 'wall') {
    S.decals.push({ x, y, nx, ny, life: 4.5, max: 4.5, pal: p, seed, size: Math.min(1.6, k) });
    cap(S.decals, PROJECTILE_FX_LIMITS.decals);
  }
  const shake = surface === 'kill' ? 3.5 : surface === 'enemy' ? 2 : surface === 'shield' ? 1.2 : k > 1.2 ? 1 : 0;
  const stop = surface === 'kill' ? 0.07 : surface === 'enemy' ? 0.035 : 0;
  const name = sound !== undefined ? sound : surface === 'kill' ? 'bolt-kill' : surface === 'enemy' ? 'bolt-hit'
    : surface === 'wall' ? 'bolt-wall' : null;
  pushEvent({ name, x, y, shake, stop, surface, pitch: range(0.9, 1.1) });
}

// A shot that ran out of range breaks up in the air instead of blinking out.
export function fizzle(x, y, p = BOLT_PALETTES.high, { sound = 'bolt-fizzle' } = {}) {
  ring(x, y, 2, 10, 0.18, p);
  sparks(x, y, 0, Math.PI * 2, 7, p, 70, { gravity: 0, life: 0.28, drag: 0.86 });
  const seed = Math.floor(rnd() * 1e6);
  for (let i = 0; i < 3; i++) arc(x, y, range(0, Math.PI * 2), range(5, 10), 0.14, p, seed + i);
  pushEvent({ name: sound, x, y, pitch: range(0.9, 1.1) });
}

// Embers shed from a projectile in flight (called from update, at most a few per second per shot).
export function shed(x, y, angle, p, n = 1) {
  sparks(x, y, angle + Math.PI, 0.9, n, p, 50, { gravity: 0, life: 0.2, drag: 0.86 });
}

// ── tick ──────────────────────────────────────────────────────────────────────
export function updateProjectileFx(dt) {
  S.time += dt;
  S.reduced = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const ps = S.sparks;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.life -= dt;
    if (p.life <= 0) { ps.splice(i, 1); continue; }
    p.vy += p.gravity * dt;
    const d = Math.pow(p.drag, dt * 60);
    p.vx *= d; p.vy *= d;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (const k of ['rings', 'flashes', 'arcs', 'decals']) {
    const arr = S[k];
    for (let i = arr.length - 1; i >= 0; i--) { arr[i].life -= dt; if (arr[i].life <= 0) arr.splice(i, 1); }
  }
}

// ── drawing helpers (shared with the projectiles themselves) ──────────────────
// Pixel line: hard 1 px steps, no anti-aliasing, so it matches the art.
export function pixLine(ctx, x0, y0, x1, y1, w = 1) {
  const dx = x1 - x0, dy = y1 - y0, n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  const o = Math.floor(w / 2);
  for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + dx * i / n) - o, Math.round(y0 + dy * i / n) - o, w, w);
}

// A jagged lightning segment from (x, y) along `angle`, re-rolled `rate` times a second.
export function jagged(ctx, x, y, angle, len, seed, t, { segs = 4, amp = 3, rate = 30, w = 1 } = {}) {
  const tick = Math.floor(t * rate);
  const cx = Math.cos(angle), cy = Math.sin(angle), px = -cy, py = cx;
  let lx = x, ly = y;
  for (let i = 1; i <= segs; i++) {
    const f = i / segs, j = i === segs ? (hash01(seed + i, tick) - 0.5) * amp : (hash01(seed + i, tick) - 0.5) * 2 * amp;
    const nx = x + cx * len * f + px * j, ny = y + cy * len * f + py * j;
    pixLine(ctx, lx, ly, nx, ny, w);
    lx = nx; ly = ny;
  }
}

// Stepped, additive halo: three nested squares, so the glow stays pixel art instead of a blur.
export function pixGlow(ctx, x, y, r, color, alpha = 0.16) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = color;
  for (let i = 0; i < 3; i++) {
    const rr = Math.round(r * (1 - i * 0.3));
    ctx.globalAlpha = alpha * (0.6 + i * 0.35);
    ctx.fillRect(Math.round(x) - rr, Math.round(y) - rr, rr * 2, rr * 2);
  }
  ctx.restore();
}

// Lightning ribbon through a trail (newest first). Thick and deep at the head, thin and hot behind.
export function drawTrail(ctx, trail, p, seed, t, { skip = 10, width = 3, amp = 3, forks = true } = {}) {
  if (!trail || trail.length < 2) return;
  const head = trail[0];
  const pts = [];
  for (let i = 0; i < trail.length; i++) {
    const q = trail[i];
    if (i > 0 && Math.hypot(q.x - head.x, q.y - head.y) < skip) continue;
    pts.push(q);
  }
  if (pts.length < 2) return;
  const tick = Math.floor(t * 24);
  const jit = pts.map((q, i) => {
    if (i === 0) return q;
    const a = pts[i - 1], dx = q.x - a.x, dy = q.y - a.y, l = Math.hypot(dx, dy) || 1;
    const j = (hash01(seed + i * 17, tick) - 0.5) * 2 * amp * Math.min(1, i / 2);
    return { x: q.x + (-dy / l) * j, y: q.y + (dx / l) * j };
  });
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = jit.length - 1;
  for (let i = 0; i < n; i++) {
    const k = 1 - i / n, a = jit[i], b = jit[i + 1];
    ctx.globalAlpha = 0.35 * k; ctx.fillStyle = p.deep; pixLine(ctx, a.x, a.y, b.x, b.y, Math.max(1, Math.round(width * k + 0.5)));
    ctx.globalAlpha = 0.7 * k;  ctx.fillStyle = p.mid;  pixLine(ctx, a.x, a.y, b.x, b.y, Math.max(1, Math.round((width - 1) * k)));
    if (i < n / 2) { ctx.globalAlpha = 0.9 * k; ctx.fillStyle = p.hot; pixLine(ctx, a.x, a.y, b.x, b.y, 1); }
    if (forks && hash01(seed + i * 5, tick) > 0.72) {
      ctx.globalAlpha = 0.6 * k; ctx.fillStyle = p.hot;
      const ang = Math.atan2(b.y - a.y, b.x - a.x) + (hash01(seed + i, tick + 1) > 0.5 ? 1 : -1) * (0.6 + hash01(seed, i) * 0.6);
      jagged(ctx, b.x, b.y, ang, 5 + hash01(seed + i, 9) * 6, seed + i * 3, t, { segs: 2, amp: 2 });
    }
  }
  ctx.restore();
}

// Crackle arcs around a projectile's head, re-rolled 20 times a second.
export function drawCrackle(ctx, x, y, angle, p, seed, t, n = 3, r = 9) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const tick = Math.floor(t * 20);
  for (let i = 0; i < n; i++) {
    if (hash01(seed + i * 11, tick) < 0.25) continue;      // arcs blink in and out
    const side = i % 2 ? 1 : -1;
    const a = angle + Math.PI + side * (0.5 + hash01(seed + i, tick) * 1.7);
    ctx.globalAlpha = 0.75; ctx.fillStyle = i === 0 ? p.core : p.hot;
    jagged(ctx, x, y, a, r * (0.8 + hash01(seed - i, tick) * 0.8), seed + i * 7, t, { segs: 3, amp: 2.5, rate: 20 });
  }
  ctx.restore();
}

// Recolour the hero's cyan bolt sprite to another band by mapping its brightness onto that palette's
// ramp. Cached per frame and variant; falls back to the original art when there is no DOM (tests).
const _tint = new Map();
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export function tintedFrame(img, variant) {
  if (variant === 'high' || !img || !img.complete || !img.naturalWidth || typeof document === 'undefined') return img;
  let m = _tint.get(img);
  if (!m) _tint.set(img, m = {});
  if (variant in m) return m[variant] || img;
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
    const p = BOLT_PALETTES[variant] || BOLT_PALETTES.high;
    const ramp = [p.deep, p.mid, p.hot, p.core].map(hexRgb);
    for (let i = 0; i < px.length; i += 4) {
      if (!px[i + 3]) continue;
      const lum = (0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]) / 255;
      const rgb = ramp[lum < 0.32 ? 0 : lum < 0.58 ? 1 : lum < 0.84 ? 2 : 3];
      px[i] = rgb[0]; px[i + 1] = rgb[1]; px[i + 2] = rgb[2];
    }
    g.putImageData(d, 0, 0);
    m[variant] = c;
    return c;
  } catch { m[variant] = null; return img; }
}

// ── charged bolt (hold L) ─────────────────────────────────────────────────────
// Diel 2026-12-27: "allow player to charge projectile attack, can charge up to 1 full bar, attack
// animation needs to look different too, not just bigger but definitely more effects". Holding L
// pours up to one full bar into a shot. While it charges, sparks are pulled into an orb at the hand,
// rings tighten around it and a charge ring fills; the released shot is a white-hot plasma orb in a
// double helix of cyan and gold arcs that pierces, and it detonates in a shockwave where it stops.
export const CHARGE_ACCENT = pal({ core: '#fffbe8', hot: '#ffe680', mid: '#ffb21e', deep: '#b86a00' });
const OVER = BOLT_PALETTES.overcharge;
let _gatherT = 0, _humT = 0, _rumbleT = 0;

// Pixel disc: filled rows, no anti-aliasing.
export function pixDisc(ctx, x, y, r) {
  const R = Math.max(0, Math.round(r)), X = Math.round(x), Y = Math.round(y);
  for (let dy = -R; dy <= R; dy++) {
    const w = Math.round(Math.sqrt(Math.max(0, R * R - dy * dy)));
    ctx.fillRect(X - w, Y + dy, w * 2 + 1, 1);
  }
}
// Round stepped halo (pixGlow is square, which reads as a box at this size): three nested discs.
export function discGlow(ctx, x, y, r, color, alpha = 0.12) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = color;
  for (let i = 0; i < 3; i++) { ctx.globalAlpha = alpha * (0.5 + i * 0.35); pixDisc(ctx, x, y, r * (1 - i * 0.28)); }
  ctx.restore();
}
// Dotted pixel ring from angle a0 over `sweep` radians.
function pixRing(ctx, x, y, r, n, w = 1, a0 = 0, sweep = Math.PI * 2) {
  for (let i = 0; i < n; i++) {
    const a = a0 + sweep * i / n;
    ctx.fillRect(Math.round(x + Math.cos(a) * r) - (w >> 1), Math.round(y + Math.sin(a) * r) - (w >> 1), w, w);
  }
}

export function chargeStart(x, y) {
  _gatherT = 0; _humT = 0; _rumbleT = 0;
  ring(x, y, 22, 3, 0.22, OVER);
  sparks(x, y, 0, Math.PI * 2, 6, OVER, 60, { gravity: 0, life: 0.18, drag: 0.8 });
  pushEvent({ name: 'bolt-charge-start', x, y });
}

// One frame of gathering: sparks spawn on a ring and fly into the orb, a hum ticks up in pitch.
// f = 0..1 of a full bar, full = the cap is reached.
export function chargeGather(x, y, f, dt, full = false) {
  _gatherT -= dt;
  while (_gatherT <= 0) {
    _gatherT += full ? 0.022 : 0.05 - 0.025 * f;
    const a = rnd() * Math.PI * 2, r = 20 + 22 * f + rnd() * 10, sp = 150 + 160 * f;
    const p = rnd() < 0.3 ? CHARGE_ACCENT : OVER;
    S.sparks.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: -Math.cos(a) * sp, vy: -Math.sin(a) * sp,
      life: r / sp, max: r / sp * 1.2, size: rnd() < 0.3 ? 2 : 1, gravity: 0, drag: 1, pal: p });
  }
  cap(S.sparks, PROJECTILE_FX_LIMITS.sparks);
  _humT -= dt;
  if (_humT <= 0) { _humT = full ? 0.16 : 0.1; pushEvent({ name: 'bolt-charge-tick', x, y, pitch: 1 + f * 1.1, full }); }
  if (full) {
    _rumbleT -= dt;
    if (_rumbleT <= 0) { _rumbleT = 0.22; pushEvent({ name: null, x, y, shake: 0.7 }); }
    if (rnd() < dt * 9) arc(x, y, rnd() * Math.PI * 2, range(12, 22), 0.08, rnd() < 0.5 ? OVER : CHARGE_ACCENT, Math.floor(rnd() * 1e6));
  }
}

// The cap is reached: a bright snap so the player feels "ready" without looking at the bar.
export function chargeFull(x, y) {
  flash(x, y, 22, 0.14, OVER);
  ring(x, y, 4, 34, 0.3, OVER);
  ring(x, y, 3, 22, 0.22, CHARGE_ACCENT);
  sparks(x, y, 0, Math.PI * 2, 16, OVER, 210, { gravity: 0, life: 0.24, drag: 0.86 });
  sparks(x, y, 0, Math.PI * 2, 8, CHARGE_ACCENT, 160, { gravity: 0, life: 0.2, drag: 0.86 });
  const seed = Math.floor(rnd() * 1e6);
  for (let i = 0; i < 6; i++) arc(x, y, i / 6 * Math.PI * 2 + range(-0.3, 0.3), range(14, 24), 0.16, i % 2 ? CHARGE_ACCENT : OVER, seed + i * 13);
  pushEvent({ name: 'bolt-charge-full', x, y, shake: 1.4 });
}

// Release: a muzzle blast many times the normal one, with a cone of sparks and a recoil kick.
export function chargedMuzzle(x, y, angle, f = 1) {
  const k = 0.6 + f;
  flash(x, y, 14 + 14 * k, 0.12, OVER);
  flash(x + Math.cos(angle) * 10, y + Math.sin(angle) * 10, 10 + 8 * k, 0.09, CHARGE_ACCENT);
  ring(x, y, 4, 24 + 20 * k, 0.24, OVER);
  ring(x, y, 2, 14 + 10 * k, 0.16, CHARGE_ACCENT);
  ring(x + Math.cos(angle) * 18, y + Math.sin(angle) * 18, 2, 12 + 6 * k, 0.14, OVER);
  sparks(x, y, angle, 0.7, Math.round(14 * k), OVER, 320 + 120 * f, { gravity: 0, life: 0.22, drag: 0.86 });
  sparks(x, y, angle, 1.3, Math.round(8 * k), CHARGE_ACCENT, 220, { gravity: 0, life: 0.2, drag: 0.86 });
  sparks(x, y, angle + Math.PI, 1.6, Math.round(6 * k), OVER, 120, { gravity: 0, life: 0.16, drag: 0.8 });
  const seed = Math.floor(rnd() * 1e6);
  for (let i = 0; i < 3 + Math.round(3 * f); i++) arc(x, y, angle + range(-0.9, 0.9), range(16, 30) * k, range(0.08, 0.14), i % 2 ? CHARGE_ACCENT : OVER, seed + i * 7);
  pushEvent({ name: 'bolt-charged-fire', x, y, shake: 1.5 + 2.5 * f, stop: 0.02 + 0.03 * f, pitch: 1.12 - 0.2 * f });
}

// Wake of a charged shot in flight: a ring left behind like a sonic boom, and a pair of side arcs.
export function chargedWake(x, y, angle, f = 1) {
  ring(x, y, 3, 10 + 10 * f, 0.22, rnd() < 0.35 ? CHARGE_ACCENT : OVER);
  if (rnd() < 0.5) arc(x, y, angle + Math.PI + (rnd() < 0.5 ? 1 : -1) * range(0.6, 1.3), range(10, 18) * (0.6 + f), 0.1, OVER, Math.floor(rnd() * 1e6));
}

// Detonation where a charged shot stops (wall, shield or end of range): shockwave rings, a flash,
// a full circle of sparks and arcs, and a scorch mark when it hit a surface.
export function chargedBurst(x, y, f = 1, { nx = 0, ny = 0, radius = 60, surface = 'wall' } = {}) {
  const k = 0.7 + f;
  flash(x, y, 18 + 16 * k, 0.18, OVER);
  flash(x, y, 12 + 8 * k, 0.12, CHARGE_ACCENT);
  ring(x, y, 4, radius, 0.42, OVER);
  ring(x, y, 3, radius * 0.7, 0.32, CHARGE_ACCENT);
  ring(x, y, 2, radius * 0.4, 0.2, OVER);
  ring(x, y, radius * 0.9, radius * 0.2, 0.3, OVER);   // an implosion ring that snaps back in
  sparks(x, y, 0, Math.PI * 2, Math.round(30 * k), OVER, 220 + 160 * f, { life: 0.42, gravity: 160 });
  sparks(x, y, 0, Math.PI * 2, Math.round(14 * k), CHARGE_ACCENT, 170 + 120 * f, { life: 0.5, size: 2, gravity: 420, drag: 0.93 });
  const seed = Math.floor(rnd() * 1e6);
  const nArcs = 6 + Math.round(4 * f);
  for (let i = 0; i < nArcs; i++) arc(x, y, i / nArcs * Math.PI * 2 + range(-0.25, 0.25), range(0.45, 0.8) * radius, range(0.22, 0.38), i % 3 ? OVER : CHARGE_ACCENT, seed + i * 31);
  if (surface === 'wall' && (nx || ny)) {
    S.decals.push({ x, y, nx, ny, life: 6, max: 6, pal: OVER, seed, size: 1.6 + f });
    cap(S.decals, PROJECTILE_FX_LIMITS.decals);
  }
  pushEvent({ name: 'bolt-charged-burst', x, y, shake: 3 + 3.5 * f, stop: 0.05 + 0.04 * f, surface, pitch: range(0.92, 1.04) });
}

// The gathering orb at the hand, drawn every frame while L is held. Deterministic in t, so it
// needs no state: in-falling motes, rings that tighten on the orb, orbiting arcs, filaments to the
// hero's body, a charge ring that fills clockwise (the readout), and at full a strobing halo.
//   body = { x, y, w, h } the hero's box, for the aura and filaments; dir = facing (+1 / -1)
export function drawBoltCharge(ctx, x, y, f, t, { full = false, body = null, dir = 1, seed = 7 } = {}) {
  const reduced = S.reduced;
  const pulse = 0.5 + 0.5 * Math.sin(t * (full ? 30 : 12 + 10 * f));
  const r = 2.5 + 6.5 * f + pulse * (full ? 1.5 : 0.8);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'lighter';

  // hero aura: a glow on the body and energy licking up his sides
  if (body) {
    const bx = body.x + body.w / 2;
    const tick = Math.floor(t * 16);
    const nLick = 2 + Math.round(3 * f);
    for (let i = 0; i < nLick; i++) {
      if (hash01(seed + i * 9, tick) < 0.35) continue;
      const side = i % 2 ? 1 : -1;
      const sx = bx + side * (body.w / 2 + 2 + hash01(seed + i, tick) * 4);
      const sy = body.y + body.h - hash01(seed + i * 3, tick) * body.h * 0.4;
      ctx.globalAlpha = 0.45 + 0.4 * f; ctx.fillStyle = i % 3 ? OVER.hot : CHARGE_ACCENT.hot;
      jagged(ctx, sx, sy, -Math.PI / 2 + side * 0.15, 10 + 18 * f, seed + i * 5, t, { segs: 3, amp: 2, rate: 16 });
    }
    // motes rise off him (they go up and die, never drift down)
    const nMote = reduced ? 3 : 4 + Math.round(8 * f);
    for (let i = 0; i < nMote; i++) {
      const ph = (t * (0.9 + hash01(seed, i) * 0.8) + hash01(seed + 5, i)) % 1;
      const mx = body.x - 4 + hash01(seed + 2, i) * (body.w + 8) + Math.sin(t * 6 + i) * 2;
      const my = body.y + body.h - ph * (body.h + 18);
      ctx.globalAlpha = (1 - ph) * (0.5 + 0.4 * f);
      ctx.fillStyle = i % 4 === 0 ? CHARGE_ACCENT.mid : OVER.mid;
      ctx.fillRect(Math.round(mx), Math.round(my), 1, i % 3 ? 1 : 2);
    }
    // filaments from his chest into the orb
    if (f > 0.15) {
      ctx.globalAlpha = 0.35 + 0.45 * f; ctx.fillStyle = OVER.hot;
      const ax = bx + dir * 2, ay = body.y + body.h * 0.42;
      const len = Math.hypot(x - ax, y - ay), ang = Math.atan2(y - ay, x - ax);
      jagged(ctx, ax, ay, ang, len, seed + 77, t, { segs: 4, amp: 2 + 2 * f, rate: 22 });
      if (f > 0.55) { ctx.fillStyle = CHARGE_ACCENT.hot; jagged(ctx, ax, ay + 4, ang, len, seed + 91, t, { segs: 4, amp: 3, rate: 18 }); }
    }
  }

  // outer halo, bigger and harder as the charge climbs
  discGlow(ctx, x, y, 8 + 12 * f + (full ? 3 * pulse : 0), OVER.deep, 0.1 + 0.08 * f);
  if (f > 0.5) discGlow(ctx, x, y, 5 + 7 * f, CHARGE_ACCENT.deep, 0.08 + 0.06 * f);

  // in-falling motes: each slides from the rim to the orb and loops, in a slow swirl
  const nIn = reduced ? 4 : 6 + Math.round(12 * f);
  for (let i = 0; i < nIn; i++) {
    const sp = 1.6 + hash01(seed + 11, i) * 1.4 + f * 1.5;
    const ph = (t * sp + hash01(seed + 13, i)) % 1;
    const a = hash01(seed + 17, i) * Math.PI * 2 + t * (1.5 + f * 2) * (i % 2 ? 1 : -1) + ph * 1.2;
    const rr = r + 3 + (1 - ph) * (18 + 20 * f);
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    ctx.globalAlpha = 0.25 + 0.75 * ph;
    ctx.fillStyle = ph > 0.8 ? OVER.core : i % 3 ? OVER.hot : CHARGE_ACCENT.hot;
    pixLine(ctx, px, py, px - Math.cos(a) * (2 + 3 * ph), py - Math.sin(a) * (2 + 3 * ph), 1);
  }

  // tightening rings: two dotted rings shrink onto the orb on a loop
  for (let j = 0; j < 2; j++) {
    const ph = (t * (1.3 + f * 1.4) + j * 0.5) % 1;
    const rr = r + 2 + (1 - ph) * (20 + 18 * f);
    ctx.globalAlpha = ph * (0.35 + 0.5 * f);
    ctx.fillStyle = j ? CHARGE_ACCENT.mid : OVER.mid;
    pixRing(ctx, x, y, rr, Math.max(10, Math.round(rr * 1.2)), 1, t * (j ? -2 : 2));
  }

  // orbiting arcs that whip around the orb
  const nOrb = 1 + Math.round(3 * f) + (full ? 2 : 0);
  for (let i = 0; i < nOrb; i++) {
    const a = t * (7 + 3 * f) * (i % 2 ? -1 : 1) + i * (Math.PI * 2 / nOrb);
    ctx.globalAlpha = 0.7; ctx.fillStyle = i % 2 ? CHARGE_ACCENT.hot : OVER.hot;
    jagged(ctx, x + Math.cos(a) * (r + 1), y + Math.sin(a) * (r + 1), a + Math.PI / 2, 6 + 8 * f, seed + i * 23, t, { segs: 3, amp: 2, rate: 24 });
  }

  // the orb itself: deep rim, mid body, hot inner, white core, with a hot spot that rolls round
  ctx.globalAlpha = 0.55; ctx.fillStyle = OVER.deep; pixDisc(ctx, x, y, r + 2);
  ctx.globalAlpha = 0.9;  ctx.fillStyle = OVER.mid;  pixDisc(ctx, x, y, r + 0.5);
  ctx.globalAlpha = 1;    ctx.fillStyle = OVER.hot;  pixDisc(ctx, x, y, r * 0.65);
  ctx.fillStyle = OVER.core; pixDisc(ctx, x, y, Math.max(1, r * 0.35));
  const hs = t * 9;
  ctx.fillStyle = CHARGE_ACCENT.core;
  ctx.fillRect(Math.round(x + Math.cos(hs) * r * 0.55) - 1, Math.round(y + Math.sin(hs) * r * 0.55) - 1, 2, 2);

  // the readout: a 20-dot ring that fills clockwise from the top; blinks white at full
  const RR = 13 + 8 * f, N = 20, lit = Math.floor(f * N + 1e-6);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.45; ctx.fillStyle = '#0b1230';
  pixRing(ctx, x, y, RR, N, 2, -Math.PI / 2);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 1;
  ctx.fillStyle = full ? (pulse > 0.5 ? OVER.core : CHARGE_ACCENT.hot) : OVER.hot;
  if (lit > 0) pixRing(ctx, x, y, RR, lit, 2, -Math.PI / 2, Math.PI * 2 * lit / N);
  if (full) {
    ctx.globalAlpha = 0.5 + 0.5 * pulse; ctx.fillStyle = CHARGE_ACCENT.mid;
    pixRing(ctx, x, y, RR + 3, 28, 1, -t * 3);
  }
  ctx.restore();
}

// A charged shot in flight. trail = positions newest first; f = charge 0..1; angle = travel.
export function drawChargedShot(ctx, x, y, angle, f, t, seed, trail) {
  const p = OVER, A = CHARGE_ACCENT;
  const pulse = 0.5 + 0.5 * Math.sin(t * 38);
  const r = 4 + 6 * f + pulse;
  // two lightning ribbons through the trail: a fat cyan one and a thin gold one that weaves round it
  drawTrail(ctx, trail, p, seed, t, { skip: 7, width: 4 + Math.round(2 * f), amp: 3 + 3 * f });
  drawTrail(ctx, trail, A, seed + 101, t, { skip: 9, width: 2, amp: 6 + 4 * f, forks: false });
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'lighter';
  // double helix: two strands wound around the flight line behind the orb
  const back = angle + Math.PI, cx = Math.cos(back), cy = Math.sin(back), px = -cy, py = cx;
  const L = 44 + 40 * f, amp = 6 + 5 * f;
  for (let s = 0; s < 2; s++) {
    ctx.fillStyle = s ? A.mid : p.mid;
    let lx = null, ly = null;
    for (let i = 0; i <= 24; i++) {
      const d = L * i / 24, k = 1 - i / 24;
      const o = Math.sin(d * 0.22 - t * 24 + s * Math.PI) * amp * (0.35 + 0.65 * k);
      const hx = x + cx * d + px * o, hy = y + cy * d + py * o;
      ctx.globalAlpha = 0.95 * k;
      if (lx !== null) pixLine(ctx, lx, ly, hx, hy, k > 0.55 ? 2 : 1);
      lx = hx; ly = hy;
    }
  }
  // halo
  discGlow(ctx, x, y, 12 + 10 * f + pulse * 2, p.deep, 0.16);
  discGlow(ctx, x, y, 7 + 5 * f, A.deep, 0.12);
  // bow shock: a bright chevron pushed ahead of the orb
  ctx.globalAlpha = 0.5 + 0.4 * pulse; ctx.fillStyle = p.core;
  pixRing(ctx, x, y, r + 4, 9, 1, angle - 1.0, 2.0);
  ctx.globalAlpha = 0.35; ctx.fillStyle = p.mid;
  pixRing(ctx, x, y, r + 7, 11, 1, angle - 0.8, 1.6);
  // orb
  ctx.globalAlpha = 0.6; ctx.fillStyle = p.deep; pixDisc(ctx, x, y, r + 2);
  ctx.globalAlpha = 1;   ctx.fillStyle = p.mid;  pixDisc(ctx, x, y, r + 0.5);
  ctx.fillStyle = p.hot;  pixDisc(ctx, x, y, r * 0.7);
  ctx.fillStyle = p.core; pixDisc(ctx, x, y, r * 0.42);
  // satellites: sparks orbiting the orb
  const nSat = 3 + Math.round(3 * f);
  for (let i = 0; i < nSat; i++) {
    const a = t * (11 + i) * (i % 2 ? 1 : -1) + i * 2.1, rr = r + 4 + (i % 3) * 2;
    ctx.globalAlpha = 0.9; ctx.fillStyle = i % 2 ? A.core : p.core;
    ctx.fillRect(Math.round(x + Math.cos(a) * rr) - 1, Math.round(y + Math.sin(a) * rr * 0.7) - 1, 2, 2);
  }
  ctx.restore();
  // crackle in both colours
  drawCrackle(ctx, x, y, angle, p, seed, t, 4 + Math.round(3 * f), 14 + 10 * f);
  drawCrackle(ctx, x, y, angle, A, seed + 57, t, 2 + Math.round(2 * f), 10 + 8 * f);
}

// ── world drawing ─────────────────────────────────────────────────────────────
// Scorch marks: a hot glow that cools in the first second and a dark blot that fades over the rest.
export function drawProjectileDecals(ctx) {
  if (!S.decals.length) return;
  ctx.save();
  for (const d of S.decals) {
    const k = d.life / d.max, heat = Math.max(0, (k - 0.62) / 0.38);
    const r = 6 + 3 * d.size;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.7 * Math.min(1, k * 2.2);
    ctx.fillStyle = '#03040b';
    for (let i = 0; i < 18; i++) {
      const a = hash01(d.seed, i) * Math.PI * 2, rr = hash01(d.seed, i + 40) * r;
      ctx.fillRect(Math.round(d.x + Math.cos(a) * rr) - 1, Math.round(d.y + Math.sin(a) * rr) - 1, 2, 2);
    }
    // crack lines radiating along the surface
    ctx.globalAlpha = 0.55 * Math.min(1, k * 2);
    for (let i = 0; i < 3; i++) {
      const a = Math.atan2(d.ny, d.nx) + Math.PI / 2 + (i - 1) * 1.2 + (hash01(d.seed, i + 90) - 0.5);
      jagged(ctx, d.x, d.y, a, r + 3 + hash01(d.seed, i + 7) * 5, d.seed + i, 0, { segs: 2, amp: 2 });
    }
    if (heat > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = heat;
      ctx.fillStyle = heat > 0.6 ? d.pal.hot : d.pal.mid;
      for (let i = 0; i < 8; i++) {
        const a = hash01(d.seed, i + 20) * Math.PI * 2, rr = hash01(d.seed, i + 60) * (r - 1);
        ctx.fillRect(Math.round(d.x + Math.cos(a) * rr), Math.round(d.y + Math.sin(a) * rr), i < 3 ? 2 : 1, i < 3 ? 2 : 1);
      }
      // the hot crack lines glow while the mark is still hot
      ctx.globalAlpha = 0.8 * heat; ctx.fillStyle = d.pal.mid;
      for (let i = 0; i < 3; i++) {
        const a = Math.atan2(d.ny, d.nx) + Math.PI / 2 + (i - 1) * 1.2 + (hash01(d.seed, i + 90) - 0.5);
        jagged(ctx, d.x, d.y, a, (r + 3 + hash01(d.seed, i + 7) * 5) * heat, d.seed + i, 0, { segs: 2, amp: 2 });
      }
      // leftover charge crawls over the mark for a moment
      if (heat > 0.45) {
        ctx.globalAlpha = heat; ctx.fillStyle = d.pal.hot;
        const tick = Math.floor(S.time * 14);
        if (hash01(d.seed, tick) > 0.45) jagged(ctx, d.x, d.y, hash01(d.seed + 3, tick) * Math.PI * 2, r + 4, d.seed + tick, S.time, { segs: 3, amp: 3 });
      }
      pixGlow(ctx, d.x, d.y, r + 3, d.pal.mid, 0.16 * heat);
    }
  }
  ctx.restore();
}

export function drawProjectileFx(ctx) {
  if (!S.sparks.length && !S.rings.length && !S.flashes.length && !S.arcs.length) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'lighter';
  for (const f of S.flashes) {
    const k = f.life / f.max, r = Math.round(f.r * (0.6 + 0.4 * k));
    ctx.globalAlpha = k;
    ctx.fillStyle = f.pal.mid; ctx.fillRect(Math.round(f.x) - r, Math.round(f.y) - 1, r * 2, 3); ctx.fillRect(Math.round(f.x) - 1, Math.round(f.y) - r, 3, r * 2);
    // round hot core (was a square, which read as a box)
    ctx.fillStyle = f.pal.hot; pixDisc(ctx, f.x, f.y, r * 0.5);
    ctx.fillStyle = f.pal.core; pixDisc(ctx, f.x, f.y, 2);
  }
  for (const g of S.rings) {
    const k = g.life / g.max, e = 1 - k * k, r = g.r0 + (g.r1 - g.r0) * e;
    const n = Math.max(10, Math.round(r * 1.4));
    ctx.globalAlpha = 0.85 * k;
    ctx.fillStyle = k > 0.55 ? g.pal.hot : g.pal.mid;
    const w = k > 0.5 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      ctx.fillRect(Math.round(g.x + Math.cos(a) * r), Math.round(g.y + Math.sin(a) * r), w, w);
    }
  }
  for (const a of S.arcs) {
    const k = a.life / a.max;
    ctx.globalAlpha = Math.min(1, k * 1.8);
    ctx.fillStyle = k > 0.5 ? a.pal.core : a.pal.hot;
    jagged(ctx, a.x, a.y, a.angle, a.len * (0.7 + 0.3 * (1 - k)), a.seed, S.time, { segs: 4, amp: 3, rate: 30 });
  }
  for (const p of S.sparks) {
    const k = Math.max(0, Math.min(1, p.life / p.max));
    ctx.globalAlpha = Math.min(1, k * 1.8);
    ctx.fillStyle = k > 0.75 ? p.pal.core : k > 0.45 ? p.pal.hot : k > 0.2 ? p.pal.mid : p.pal.deep;
    const tail = 0.022 + 0.01 * p.size;          // streak length follows speed, so fast sparks read as streaks
    pixLine(ctx, p.x - p.vx * tail, p.y - p.vy * tail, p.x, p.y, p.size);
  }
  ctx.restore();
}
