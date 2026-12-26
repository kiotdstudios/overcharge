// hud-kit.js: the shared look of every HUD panel (UI overhaul, 2026-12-25).
//
// One font, one panel shape, one palette, so the status plate, objective card,
// progress rail, controls dock and toasts read as a single interface instead of
// five unrelated boxes. Everything is drawn in world pixels (viewport.js presents
// the canvas at a uniform nearest-neighbour scale), so the pixel font is set at
// multiples of 8 px and every rect sits on whole pixels.
//
// Font: Silkscreen (SIL OFL 1.1, assets/fonts/silkscreen/OFL.txt), an 8 px
// pixel face. It loads through the FontFace API; until it arrives (and in the
// headless test runner, where there is no FontFace) canvas falls back to
// monospace, so nothing ever blocks on it.

export const HUD = Object.freeze({
  panel:     'rgba(6,8,22,0.86)',
  panelHi:   'rgba(14,18,44,0.92)',
  rim:       '#2c3463',
  rimHi:     '#4a5594',
  cyan:      '#44ddff',
  cyanDim:   '#2a7f99',
  violet:    '#a565ef',
  violetHi:  '#d2b4ff',
  amber:     '#ffb84a',
  amberDim:  '#8a6326',
  green:     '#5cf0a0',
  text:      '#e8eeff',
  textDim:   '#9aa4cc',
  label:     '#6c77a8',
  track:     '#1d2550',
  trackLine: '#2a3466',
  shadow:    'rgba(0,0,0,0.45)',
});

const FAMILY = 'Silkscreen';
let _fontState = 'idle';
export function loadHudFont() {
  if (_fontState !== 'idle') return;
  _fontState = 'loading';
  try {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) { _fontState = 'none'; return; }
    const faces = [
      new FontFace(FAMILY, 'url(assets/fonts/silkscreen/Silkscreen-Regular.ttf)', { weight: '400' }),
      new FontFace(FAMILY, 'url(assets/fonts/silkscreen/Silkscreen-Bold.ttf)', { weight: '700' }),
    ];
    Promise.all(faces.map(f => f.load().then(l => document.fonts.add(l))))
      .then(() => { _fontState = 'ready'; }, () => { _fontState = 'none'; });
  } catch { _fontState = 'none'; }
}
export function hudFontReady() { return _fontState === 'ready'; }

// size snaps to the 8 px grid of the face (8, 16, 24 ...); anything else blurs.
export function hudFont(size = 8, bold = false) {
  const s = Math.max(8, Math.round(size / 8) * 8);
  return `${bold ? 'bold ' : ''}${s}px ${FAMILY}, monospace`;
}

// Chamfered panel: top-left and bottom-right corners cut at 45 degrees. The
// shape every HUD box uses.
export function chamferPath(ctx, x, y, w, h, c = 5) {
  ctx.beginPath();
  ctx.moveTo(x + c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + c);
  ctx.closePath();
}

export function drawPanel(ctx, x, y, w, h, { c = 5, fill = HUD.panel, rim = HUD.rim, accent = null, glow = 0 } = {}) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  ctx.save();
  // drop shadow one pixel down-right keeps panels off busy backgrounds
  ctx.fillStyle = HUD.shadow;
  chamferPath(ctx, x + 2, y + 2, w, h, c); ctx.fill();
  ctx.fillStyle = fill;
  chamferPath(ctx, x, y, w, h, c); ctx.fill();
  ctx.strokeStyle = rim; ctx.lineWidth = 1;
  chamferPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, c); ctx.stroke();
  if (accent) {
    // lit chamfer edge plus a short top rule: the "powered" mark of a panel
    ctx.strokeStyle = accent;
    if (glow > 0) { ctx.shadowColor = accent; ctx.shadowBlur = glow; }
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y + c + 6); ctx.lineTo(x + 0.5, y + c + 0.5); ctx.lineTo(x + c + 0.5, y + 0.5); ctx.lineTo(x + c + 22, y + 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + w - 0.5, y + h - c - 6); ctx.lineTo(x + w - 0.5, y + h - c - 0.5); ctx.lineTo(x + w - c - 0.5, y + h - 0.5); ctx.lineTo(x + w - c - 14, y + h - 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

export function text(ctx, str, x, y, { size = 8, bold = false, color = HUD.text, align = 'left', glow = 0, glowColor = null, maxWidth } = {}) {
  ctx.save();
  ctx.font = hudFont(size, bold);
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  if (glow > 0) { ctx.shadowColor = glowColor || color; ctx.shadowBlur = glow; }
  if (maxWidth) ctx.fillText(str, Math.round(x), Math.round(y), maxWidth);
  else ctx.fillText(str, Math.round(x), Math.round(y));
  ctx.restore();
}

export function measure(ctx, str, size = 8, bold = false) {
  ctx.save(); ctx.font = hudFont(size, bold);
  const w = ctx.measureText(str).width || str.length * size * 0.75;
  ctx.restore();
  return Math.ceil(w);
}

// Pixel arrow glyphs for key caps (the face has no arrows).
function arrow(ctx, cx, cy, dir, color) {
  ctx.fillStyle = color;
  const pts = { left: [[0,0,1,5],[1,1,1,3],[2,2,1,1]], right: [[2,0,1,5],[1,1,1,3],[0,2,1,1]],
                up:   [[0,2,5,1],[1,1,3,1],[2,0,1,1]], down:  [[0,0,5,1],[1,1,3,1],[2,2,1,1]] }[dir];
  const ox = dir === 'left' || dir === 'right' ? cx - 1 : cx - 2, oy = dir === 'left' || dir === 'right' ? cy - 2 : cy - 1;
  for (const [x, y, w, h] of pts) ctx.fillRect(ox + x, oy + y, w, h);
}

// A key cap: 1 px rim, darker face, bright legend. label may be an arrow token.
export function keyCap(ctx, x, y, label, { color = HUD.text, rim = HUD.rimHi, h = 11 } = {}) {
  x = Math.round(x); y = Math.round(y);
  const arrows = { '<': 'left', '>': 'right', '^': 'up', 'v': 'down' };
  const isArrow = label in arrows;
  const w = isArrow ? 9 : Math.max(11, measure(ctx, label) + 6);
  ctx.save();
  ctx.fillStyle = '#0e1230'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#1b2150'; ctx.fillRect(x + 1, y + 1, w - 2, h - 3);
  ctx.strokeStyle = rim; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.restore();
  if (isArrow) arrow(ctx, x + Math.floor(w / 2), y + 5, arrows[label], color);
  else text(ctx, label, x + w / 2, y + 8, { color, align: 'center' });
  return w;
}
