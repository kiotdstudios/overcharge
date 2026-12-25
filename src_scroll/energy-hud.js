import { MAX_CHARGE, MAX_BANKED_PIPS, START_PIP_SLOTS } from './constants.js';
import { HUD, drawPanel, chamferPath, text, loadHudFont } from './hud-kit.js';

// Presentation only: the player remains the authority for charge and banking.
// slots is the number of pip icons to animate against (the player's unlocked capacity,
// never fewer than what is actually banked -- see drawEnergyHUD).
export function pipPulse(count, slots, t, reduced = false) {
  slots = Math.max(1, Math.min(MAX_BANKED_PIPS, Math.floor(slots || MAX_BANKED_PIPS)));
  count = Math.max(0, Math.min(slots, Math.floor(count || 0)));
  const strength = count / slots;
  const wave = reduced ? 0.5 : (1 - Math.cos(t * Math.PI * 2 * (0.45 + strength * 0.65))) / 2;
  return { count, slots, wave, glow: count ? 3 + strength * 5 + wave * (3 + strength * 15) : 0,
    alpha: count ? 0.82 + wave * 0.18 : 0 };
}

// Charge bar colours: red when low, yellow in the middle, cyan when high. This is the first iteration's
// scheme (ddbf42a, steps at 30% and 60%); Chief asked for it back because the colour change makes spending
// and absorbing easy to read. The banked pips stay violet so the bar and the reserve read as different things.
// Each band has a body, a bright top and a light edge, like the cyan set the bar already used.
export const CHARGE_BANDS = Object.freeze({
  mediumFrom: 0.3,   // above this fraction: yellow
  highFrom: 0.6,     // above this fraction: cyan
});
const BAND_COLORS = Object.freeze({
  low:    { body: 'rgb(150,34,48)',  bright: 'rgb(255,68,68)',  edge: 'rgb(255,170,170)' },
  medium: { body: 'rgb(170,128,10)', bright: 'rgb(255,204,0)',  edge: 'rgb(255,236,150)' },
  high:   { body: 'rgb(20,146,182)', bright: 'rgb(44,225,255)', edge: 'rgb(175,249,255)' },
});
export function chargeBand(fill) {
  const f = Math.max(0, Math.min(1, Number.isFinite(fill) ? fill : 0));
  return f > CHARGE_BANDS.highFrom ? 'high' : f > CHARGE_BANDS.mediumFrom ? 'medium' : 'low';
}
export function chargeColors(fill) { return { ...BAND_COLORS[chargeBand(fill)] }; }

// Integer horizontal/vertical segments keep the electrical filaments pixel crisp.
function sparkLine(ctx, x, y, length, seed, amplitude, color) {
  ctx.fillStyle = color;
  let lastY = y;
  for (let step = 0; step < length; step += 4) {
    const offset = Math.round(Math.sin((step + seed) * 1.73) * amplitude);
    const nextY = y + offset;
    ctx.fillRect(x + step, Math.min(lastY, nextY), 1, Math.abs(nextY - lastY) + 1);
    ctx.fillRect(x + step, nextY, Math.min(4, length - step), 1);
    lastY = nextY;
  }
}

// ── STATUS PLATE (UI overhaul 2026-12-25) ───────────────────────────────────────
// One panel, top-left: portrait, CHARGE as 25 segments (one per unit, so the
// player can count what a gate costs), BANK as battery cells. Replaces the
// separate 72 px avatar box and the 254 x 94 energy box, which did not line up
// and took a quarter of the screen height.
let _portrait = null;
function portraitImage() {
  if (!_portrait && typeof Image !== 'undefined') _portrait = Object.assign(new Image(), { src: 'assets/sprites/hero-v3/idle/east/frame_000.png' });
  return _portrait;
}

export const PLATE = Object.freeze({ seg: 6, gap: 1, barH: 8, portrait: 40, col: 52, h: 50 });
export function plateSize(slots = 1) {
  const barW = MAX_CHARGE * (PLATE.seg + PLATE.gap) - PLATE.gap;
  return { w: PLATE.col + barW + 9, h: PLATE.h, barW };
}

function drawPortrait(ctx, x, y, size, rim, t, reduced) {
  ctx.save();
  chamferPath(ctx, x, y, size, size, 4); ctx.clip();
  const g = ctx.createLinearGradient(0, y, 0, y + size);
  g.addColorStop(0, '#1d1840'); g.addColorStop(1, '#070816');
  ctx.fillStyle = g; ctx.fillRect(x, y, size, size);
  // faint scanlines inside the frame, like a comms feed
  ctx.fillStyle = 'rgba(68,221,255,0.06)';
  for (let yy = y + 1; yy < y + size; yy += 2) ctx.fillRect(x, yy, size, 1);
  const img = portraitImage();
  if (img?.complete && img.naturalWidth > 0) {
    ctx.imageSmoothingEnabled = false;
    const sx = 210, sy = 78, sw = 120, sh = 135;          // hero-v3 head and shoulders
    const dh = size - 2, dw = Math.round(dh * sw / sh);
    ctx.drawImage(img, sx, sy, sw, sh, Math.round(x + (size - dw) / 2), y + 3, dw, dh);
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = rim; ctx.lineWidth = 1;
  chamferPath(ctx, x + 0.5, y + 0.5, size - 1, size - 1, 4); ctx.stroke();
  ctx.restore();
}

function drawCell(ctx, x, y, filled, glow, flash, alpha) {
  // battery cell: 12 x 9 body + 2 x 3 nub
  ctx.save();
  if (filled) {
    ctx.globalAlpha = alpha;
    ctx.shadowColor = '#9951d0'; ctx.shadowBlur = glow;
    ctx.fillStyle = '#5b33a0'; ctx.fillRect(x, y, 12, 9);
    ctx.shadowBlur = 0;
    ctx.fillStyle = HUD.violet; ctx.fillRect(x + 1, y + 1, 10, 4);
    ctx.fillStyle = HUD.violetHi; ctx.fillRect(x + 1, y + 1, 10, 1);
    ctx.fillStyle = '#5b33a0'; ctx.fillRect(x + 12, y + 3, 2, 3);
    if (flash > 0) { ctx.globalAlpha = flash; ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 12, 9); }
  } else {
    ctx.fillStyle = HUD.track; ctx.fillRect(x, y, 12, 9);
    ctx.strokeStyle = HUD.rim; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, 11, 8);
    ctx.fillStyle = HUD.rim; ctx.fillRect(x + 12, y + 3, 2, 3);
  }
  ctx.restore();
}

export function drawEnergyHUD(ctx, player, t, { x = 8, y = 8, reducedMotion = false } = {}) {
  loadHudFont();
  const reduced = reducedMotion || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // Only the slots the player can use, never fewer than what is banked (Chief: "don't include
  // pip UI if the player doesn't have it").
  const slots = Math.min(MAX_BANKED_PIPS, Math.max(player.pipSlots || START_PIP_SLOTS, player.bankedPips, 1));
  const p = pipPulse(player.bankedPips, slots, t, reduced);
  const fill = Math.max(0, Math.min(1, player.charge / MAX_CHARGE));
  const colors = chargeColors(fill);
  const units = Math.floor(fill * MAX_CHARGE + 1e-9);
  const { w, h, barW } = plateSize(slots);
  const absorbing = !!player.absorbing;
  const lowPulse = reduced ? 1 : 0.55 + 0.45 * Math.sin(t * 6) ** 2;

  ctx.save(); ctx.translate(Math.round(x), Math.round(y));
  ctx.imageSmoothingEnabled = false;
  drawPanel(ctx, 0, 0, w, h, { accent: absorbing ? colors.bright : HUD.cyan, glow: absorbing && !reduced ? 6 : 0 });

  // portrait, its rim lit in the current charge colour
  const rim = units > 0 ? colors.bright : HUD.rimHi;
  drawPortrait(ctx, 5, 5, PLATE.portrait, rim, t, reduced);

  const cx = PLATE.col;
  // ── CHARGE ──
  const label = absorbing ? 'ABSORBING' : units === 0 ? 'NO CHARGE' : 'CHARGE';
  text(ctx, label, cx, 13, { color: absorbing ? colors.edge : units === 0 ? HUD.label : HUD.textDim });
  text(ctx, `${units}`, cx + barW - 20, 13, { bold: true, color: units === 0 ? HUD.label : colors.bright, align: 'right',
    glow: absorbing && !reduced ? 4 : 0 });
  text(ctx, `/${MAX_CHARGE}`, cx + barW, 13, { color: HUD.label, align: 'right' });

  const barY = 16, segW = PLATE.seg, step = PLATE.seg + PLATE.gap, bh = PLATE.barH;
  for (let i = 0; i < MAX_CHARGE; i++) {
    const sx = cx + i * step;
    if (i < units) {
      ctx.fillStyle = colors.body; ctx.fillRect(sx, barY, segW, bh);
      ctx.fillStyle = colors.bright; ctx.fillRect(sx, barY, segW, 3);
      ctx.fillStyle = colors.edge; ctx.fillRect(sx, barY, segW, 1);
    } else {
      ctx.fillStyle = HUD.track; ctx.fillRect(sx, barY, segW, bh);
      ctx.fillStyle = HUD.trackLine; ctx.fillRect(sx, barY + bh - 1, segW, 1);
    }
  }
  if (units > 0) {
    // the leading segment glows so the edge of the charge is easy to find
    const lx = cx + (units - 1) * step;
    ctx.save();
    ctx.shadowColor = colors.bright; ctx.shadowBlur = absorbing ? 8 : 4;
    ctx.globalAlpha = fill <= CHARGE_BANDS.mediumFrom ? lowPulse : 1;
    ctx.fillStyle = colors.edge; ctx.fillRect(lx, barY, segW, bh);
    ctx.restore();
    if (absorbing && !reduced) {
      // a shimmer runs along the filled run while power flows in
      const k = (t * 1.6) % 1, at = Math.floor(k * units);
      ctx.save(); ctx.globalAlpha = 0.65; ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx + at * step, barY + 1, segW, 2);
      ctx.restore();
      ctx.save(); ctx.shadowColor = colors.bright; ctx.shadowBlur = 5;
      sparkLine(ctx, lx + segW + 1, barY + 4, Math.min(18, cx + barW - lx - segW - 1), Math.floor(t * 12), 2, colors.edge);
      ctx.restore();
    }
  }

  // ── BANK ──
  const rowY = 38;
  text(ctx, p.count === slots && slots > 1 ? 'FULL' : 'BANK', cx, rowY, { color: p.count ? HUD.violetHi : HUD.textDim });
  const cellX = cx + 34;
  for (let i = 0; i < slots; i++) {
    const filled = i < p.count;
    const flash = !reduced && filled && i === p.count - 1 ? Math.min(1, Math.max(0, player._pipBankFx || 0) * 2) : 0;
    drawCell(ctx, cellX + i * 18, rowY - 8, filled, filled ? p.glow * 0.6 : 0, flash, filled ? p.alpha : 1);
  }
  text(ctx, `${p.count}`, cx + barW - 20, rowY, { bold: true, color: p.count ? HUD.violetHi : HUD.label, align: 'right' });
  text(ctx, `/${slots}`, cx + barW, rowY, { color: HUD.label, align: 'right' });

  // spending a pip flashes the plate rim, never the whole panel
  if (!reduced && player._pipSpendFx > 0) {
    ctx.save(); ctx.globalAlpha = Math.min(.8, player._pipSpendFx * 2);
    ctx.strokeStyle = HUD.violetHi; chamferPath(ctx, 0.5, 0.5, w - 1, h - 1, 5); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  return { w, h };
}
