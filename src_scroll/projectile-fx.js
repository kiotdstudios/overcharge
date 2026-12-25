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
  flash(x, y, 11 + 7 * k, 0.12, p);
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
    const q = Math.round(r * 0.55);
    ctx.fillStyle = f.pal.hot; ctx.fillRect(Math.round(f.x) - q, Math.round(f.y) - q, q * 2, q * 2);
    ctx.fillStyle = f.pal.core; ctx.fillRect(Math.round(f.x) - 2, Math.round(f.y) - 2, 4, 4);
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
