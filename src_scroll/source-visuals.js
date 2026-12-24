// source-visuals.js — Shared world-space source geometry and art for runtime and Builder.
// sourceBox()  — canonical bounding rect for any source kind (used by selection + draw)
// drawHvac()   — HVAC unit renderer (kind:'hvac')
// drawLight()  — Street-lamp renderer (kind:'light')
// drawLightPool() — Light glow cone
const images = new Map();
function image(path) {
  if (!images.has(path)) {
    const img = new Image();
    // Some Node test mocks for Image are minimal (no addEventListener) because
    // their suites never used to trigger a real load callback. Stay defensive
    // so eager preloading (added for the HVAC flicker fix below) can't crash a
    // suite that only cares about geometry/data, never actual rendering.
    if (typeof img.addEventListener === 'function') {
      img.addEventListener('load', () => {
        if (typeof window !== 'undefined' && window.dispatchEvent)
          window.dispatchEvent(new Event('_editorRepaint'));
      });
    }
    img.src = path;
    images.set(path, img);
  }
  return images.get(path);
}

export function sourceBox(source) {
  // Prop sources (CHIEF 2026-09-26) carry their own art size, so geometry is derived from
  // the source rather than hardcoded per kind. Anchored so the art's BOTTOM sits on the
  // hitbox bottom (y + h) and it is horizontally centred on the hitbox — same contract the
  // generator uses, which is what makes a 192px streetlight and a 64px camera both stand on
  // the floor instead of floating by their own height.
  if (source.kind === 'prop') {
    const w = source.artW || 64, h = source.artH || 64;
    // Streetlight frames are 444px canvases with 11px below the visible base.
    // Keep legacy JSON grounded without changing its source hitbox or coordinates.
    const pad = /\/streetlight\/$/.test(source.sprite || '') ? h * (source.drained ? 12 : 11) / 444 : 0;
    return { dX: (source.x + (source.w || 28) / 2) - w / 2, dY: source.y + (source.h || 28) - h + pad, dW: w, dH: h };
  }
  if (source.kind === 'light') return { dX: source.x - 10, dY: source.y - 60, dW: 48, dH: 88 };
  return source.kind === 'hvac'
    // The new square frames have a small transparent base margin. Keep the visible
    // feet on the hitbox bottom so existing rooftop placements remain grounded.
    ? { dX: source.x + 14 - 39, dY: source.y + 28 - 78 + 4, dW: 78, dH: 78 }
    : { dX: source.x - 18, dY: source.y - 34, dW: 64, dH: 64 };
}

export function lightIntensity(source) {
  return source.drained || source.charge <= 0
    ? 0
    : 0.2 + 0.8 * Math.min(1, source.charge / (source.max || source.charge));
}

export function drawLight(ctx, source) {
  const b = sourceBox(source), intensity = lightIntensity(source);
  ctx.save();
  ctx.fillStyle = '#393f52'; ctx.fillRect(source.x + 10, b.dY + 12, 7, 76);
  ctx.fillStyle = '#768392'; ctx.fillRect(source.x + 10, b.dY + 12, 2, 76);
  const img = image('assets/tilesets/purple_rooftop/tiles/rt_tile_light_a.png');
  if (img.complete && img.naturalWidth) ctx.drawImage(img, b.dX, b.dY, 48, 24);
  else { ctx.fillStyle = '#55516d'; ctx.fillRect(b.dX, b.dY, 48, 24); }
  ctx.fillStyle = intensity ? `rgba(255,221,150,${intensity})` : '#424554';
  ctx.fillRect(b.dX + 7, b.dY + 17, 34, 4);
  ctx.fillStyle = '#12232d'; ctx.fillRect(source.x + 3, source.y + 4, 22, 20);
  ctx.strokeStyle = '#9ec5c9'; ctx.strokeRect(source.x + 3, source.y + 4, 22, 20);
  ctx.fillStyle = intensity ? '#baf1d1' : '#586879'; ctx.fillRect(source.x + 11, source.y + 9, 5, 9);
  ctx.restore();
}

export function drawLightPool(ctx, source) {
  const intensity = lightIntensity(source);
  if (!intensity) return;
  const x = source.x + 14, y = source.y - 40;
  ctx.save();
  const glow = ctx.createRadialGradient(x, y, 3, x, y, 125);
  glow.addColorStop(0, `rgba(255,204,116,${0.24 * intensity})`);
  glow.addColorStop(1, 'rgba(255,204,116,0)');
  ctx.fillStyle = glow; ctx.fillRect(x - 125, y - 125, 250, 250);
  ctx.restore();
}

export function isNightCityStreetlight(source) {
  return source.kind === 'prop' && /\/night-city-props\/streetlight\/$/.test(source.sprite || '');
}

// The Night City lamp's bulb sits right of its pole. Derive both the bulb and
// pavement positions from sourceBox, so moving the source in Builder moves its
// light with it. Intensity is charge-driven; the runtime may supply a smoothed
// _lightLevel so the final pool fades instead of snapping off on depletion.
export function streetlightPoolIntensity(source) {
  if (!isNightCityStreetlight(source)) return 0;
  const stored = Number.isFinite(source._lightLevel)
    ? source._lightLevel
    : (source.charge > 0 ? source.charge / (source.max > 0 ? source.max : source.charge) : 0);
  return Math.max(0, Math.min(1, stored));
}

export function drawStreetlightPool(ctx, source) {
  const intensity = streetlightPoolIntensity(source);
  if (intensity <= 0.001) return;
  const b = sourceBox(source);
  // Measured from the 444px streetlight art: lamp head ≈ x 330, y 55.
  const headX = b.dX + b.dW * (330 / 444);
  const headY = b.dY + b.dH * (55 / 444);
  const groundY = source.y + (source.h || 28);
  const poolRadius = b.dW * 0.47;
  ctx.save();
  // A faint downward beam connects the fixture to its pool. The bright head
  // and pavement pools provide the readable lighting; the beam stays subtle.
  const beam = ctx.createLinearGradient(headX, headY, headX, groundY);
  beam.addColorStop(0, `rgba(80,224,255,${(0.11 * intensity).toFixed(3)})`);
  beam.addColorStop(1, 'rgba(80,224,255,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(headX - 7, headY + 4);
  ctx.lineTo(headX + 7, headY + 4);
  ctx.lineTo(headX + poolRadius * 0.75, groundY);
  ctx.lineTo(headX - poolRadius * 0.75, groundY);
  ctx.closePath();
  ctx.fill();

  const bulb = ctx.createRadialGradient(headX, headY, 2, headX, headY, 29);
  bulb.addColorStop(0, `rgba(175,247,255,${(0.38 * intensity).toFixed(3)})`);
  bulb.addColorStop(1, 'rgba(58,189,255,0)');
  ctx.fillStyle = bulb;
  ctx.fillRect(headX - 29, headY - 29, 58, 58);

  ctx.translate(headX, groundY - 4);
  ctx.scale(1, 0.32);
  const pool = ctx.createRadialGradient(0, 0, 4, 0, 0, poolRadius);
  pool.addColorStop(0, `rgba(100,226,255,${(0.31 * intensity).toFixed(3)})`);
  pool.addColorStop(0.55, `rgba(55,173,255,${(0.16 * intensity).toFixed(3)})`);
  pool.addColorStop(1, 'rgba(40,130,255,0)');
  ctx.fillStyle = pool;
  ctx.fillRect(-poolRadius, -poolRadius, poolRadius * 2, poolRadius * 2);
  ctx.restore();
}

// Dust motes drifting down through a lit streetlight's beam (2026-12 L1
// dynamism pass). Deterministic from the source's own clock and position, so
// no state and no randomness; scaled by the same intensity as the pool, so a
// drained lamp's motes fade out with its light.
const MOTE_COUNT = 12;
export function drawStreetlightMotes(ctx, source) {
  const intensity = streetlightPoolIntensity(source);
  if (intensity <= 0.02) return;
  const b = sourceBox(source);
  const headX = b.dX + b.dW * (330 / 444);
  const headY = b.dY + b.dH * (55 / 444);
  const groundY = source.y + (source.h || 28);
  const span = groundY - headY - 12;
  if (span <= 8) return;
  const half = b.dW * 0.47 * 0.75;
  const t = source._t || 0;
  const seed = (Math.round(source.x) * 73 + Math.round(source.y) * 31) % 997;
  ctx.save();
  for (let i = 0; i < MOTE_COUNT; i++) {
    const h = ((seed + i * 211) * 2654435761 >>> 0) / 4294967296;
    const h2 = ((seed + i * 97 + 13) * 2246822519 >>> 0) / 4294967296;
    const period = 5 + h * 4;
    const ph = ((t / period) + h2) % 1;
    const y = headY + 12 + ph * span;
    const k = ph;                       // beam widens toward the ground
    const lane = (h2 * 2 - 1) * 0.8;
    const x = headX + lane * (7 + half * k) + Math.sin(t * (0.7 + h) + i * 1.9) * 3;
    const fade = Math.min(1, ph / 0.15, (1 - ph) / 0.2);
    const a = 0.85 * intensity * fade * (0.6 + 0.4 * Math.sin(t * 3 + i));
    if (a <= 0.01) continue;
    ctx.fillStyle = `rgba(190,245,255,${a.toFixed(3)})`;
    const sz = h > 0.6 ? 3 : 2;
    ctx.fillRect(Math.round(x), Math.round(y), sz, sz);
  }
  ctx.restore();
}

// Nine authored frames (8 fan phases + 1 stopped/dark) share one HVAC cabinet.
// Fetch all nine together, the moment this module loads, instead of lazily one
// at a time as the fan phase first reaches each index. Lazy per-frame fetching
// is what read as a blink/flash the first time an HVAC unit ever appeared on
// screen: each not-yet-requested frame drew nothing until its own network
// request finished, so the unit flickered in and out as the fan spun through
// frames whose images hadn't been asked for yet.
const HVAC_FRAME_COUNT = 9;
const hvacFramePaths = Array.from({ length: HVAC_FRAME_COUNT }, (_, i) =>
  `assets/objects/night-city-props/hvac/${String(i).padStart(2, '0')}.png`);
// Only eager-preload when a real (or mocked) Image constructor exists. Several
// Node test suites import this module transitively without ever installing an
// Image mock, because they never render anything — they must not pay for, or
// crash on, a constructor that isn't there. In that case drawHvac() below just
// falls back to its original per-draw lazy image() lookup, unchanged from before.
const hvacFrames = typeof Image !== 'undefined' ? hvacFramePaths.map(image) : null;

export function drawHvac(ctx, source) {
  const b = sourceBox(source);
  // powered is only defined on live ElectricalSource objects; the Builder passes plain data.
  const drained = source.powered === undefined ? (source.drained ?? source.charge <= 0) : !source.powered;
  // Eight authored fan phases share one cabinet; the ninth is a stopped, dark
  // unit. The existing fan phase eases to a halt as the source loses charge.
  const phase = ((source._fanPhase || 0) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const frame = drained && (source._fanSpeed || 0) < 0.05
    ? 8 : Math.floor(phase * 8 / (Math.PI * 2)) % 8;
  const img = hvacFrames ? hvacFrames[frame] : image(hvacFramePaths[frame]);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (img.complete && img.naturalWidth) {
    ctx.drawImage(img, b.dX, b.dY, b.dW, b.dH);
    source._hvacLastFrame = frame;
  } else if (hvacFrames && source._hvacLastFrame !== undefined) {
    // That one frame is still loading (e.g. a slow connection on the very first
    // paint) — hold the last frame that *did* paint instead of drawing nothing,
    // so there is still no visible blink even in that edge case.
    ctx.drawImage(hvacFrames[source._hvacLastFrame], b.dX, b.dY, b.dW, b.dH);
  }
  ctx.restore();
}

// drawSourceReaction() — AKI_17: shared "being drained" + "ran dry" feedback for every
// source kind (generic/generator, hvac, prop). Reads only _absorbT (existing per-tick
// "being absorbed" tell, set in ElectricalSource.drain) and _dryFlash (new one-shot timer
// set exactly on the active→drained transition) — never mutates source state, never touches
// charge/drained/position. Readable against the Night City Rail background: modest radii,
// no full-screen flash, no shake. Reduced-motion collapses the pulse to a steady low glow
// and the dry-flash ring to a flat low-alpha ring instead of animating outward.
export function drawSourceReaction(ctx, source, reducedMotion = false) {
  // The streetlight already communicates charge through its fading beam and pool.
  // A second radial reaction reads as a large pop-up glow over the scene.
  const absorbing = !isNightCityStreetlight(source) && (source._absorbT || 0) > 0;
  const dryFlash  = source._dryFlash || 0;
  if (!absorbing && dryFlash <= 0) return;
  const b  = sourceBox(source);
  const cx = b.dX + b.dW / 2, cy = b.dY + b.dH / 2;

  if (absorbing) {
    const pulse = reducedMotion ? 0.35 : 0.35 + 0.25 * Math.sin((source._t || 0) * 18);
    const r     = Math.max(b.dW, b.dH) * 0.75;
    ctx.save();
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    glow.addColorStop(0, `rgba(140,220,255,${(0.5 * pulse).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(140,220,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  }

  if (dryFlash > 0) {
    // 0.5s one-shot "settled" ring at the moment the source ran dry.
    const life = Math.min(1, dryFlash / 0.5);
    const r    = Math.max(b.dW, b.dH) * (reducedMotion ? 0.55 : 0.55 + 0.5 * (1 - life));
    ctx.save();
    ctx.globalAlpha  = reducedMotion ? 0.5 * life : 0.8 * life;
    ctx.strokeStyle  = '#ffb347';
    ctx.lineWidth    = 2;
    ctx.shadowBlur   = reducedMotion ? 0 : 10;
    ctx.shadowColor  = '#ffb347';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
