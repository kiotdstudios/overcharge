// HUD: charge meter, context prompts, level banner
import { MAX_CHARGE, MAX_BANKED_PIPS, C, W, H } from './constants.js';
import { drawGlowRect, drawText } from './render.js';
import { drawEnergyHUD } from './energy-hud.js';
import { HUD, drawPanel, chamferPath, text as hudText, measure, keyCap, hudFont, loadHudFont } from './hud-kit.js';
import { viewW, safeInsetX } from './viewport.js';
import { isNightCityStreetlight } from './source-visuals.js';
import { PowerGate, Switch } from './electricity.js';
import { inputDevice, promptKey } from './input.js';

// SCREEN-SPACE HUD only. Called after the camera transform has been restored,
// so everything in here is positioned in viewport pixels.
// Returns true the one frame an onboarding objective's checkbox just ticked, so main.js
// can fire the "achievement" chime for it (Chief: objective completion should sound just
// like earning an achievement). false the rest of the time, including the easter-egg card
// branch, which has its own completion sound (sfx.play('egg-complete')) wired in main.js.
// UI overhaul (2026-12-25): one design language for the whole HUD (hud-kit.js).
//   top-left   status plate (portrait, CHARGE segments, BANK cells), controls dock under it
//   top-right  objective card (or the Easter egg card), level tag under it
//   top-centre level intro title for the first few seconds of a level
//   bottom     route rail (hero, lamps, exit)
// The old full-width control strip is gone; the dock shows for the first 14 s of
// a level, then folds to an [H] CONTROLS chip. H toggles it.
const HUD_M = 8;
export function drawHUD(ctx, player, level, t) {
  loadHudFont();
  const left = safeInsetX() + HUD_M;
  const plate = drawEnergyHUD(ctx, player, t, { x: left, y: HUD_M }) || { h: 50 };
  _drawLevelIntro(ctx, level, t);
  let objectiveJustCompleted = false;
  let rightBottom = HUD_M;
  if (_easterEggActive(level, t)) rightBottom = _drawEasterEggCard(ctx, t) || rightBottom;
  else {
    objectiveJustCompleted = _drawLevelOneObjective(ctx, player, level, t);
    if (_lastObjectiveBottom) rightBottom = _lastObjectiveBottom;
  }
  _drawLevelBanner(ctx, level, t, rightBottom);
  _drawControlsDock(ctx, level, t, left, HUD_M + plate.h + 6, plate.w || 235);
  if (level.cols > 25) _drawProgressBar(ctx, player, level);
  return objectiveJustCompleted;
}

// ── Level intro title (top centre, first 3.6 s of a level) ─────────────────────
const _introAt = new WeakMap();
function _levelAge(level, t) {
  if (!_introAt.has(level)) _introAt.set(level, t);
  return t - _introAt.get(level);
}
function _drawLevelIntro(ctx, level, t) {
  const age = _levelAge(level, t);
  const DUR = 3.6;
  if (!level?.name || age < 0 || age > DUR) return;
  const reduced = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const a = Math.max(0, Math.min(1, age / 0.3, (DUR - age) / 0.7));
  const k = reduced ? 1 : Math.min(1, age / 0.45);
  const cx = Math.round(viewW() / 2), y0 = 62;
  const name = String(level.name).toUpperCase();
  const w = Math.max(200, measure(ctx, name, 24, true) + 60);
  ctx.save();
  ctx.globalAlpha = a;
  const rw = Math.round(w * k);
  // dark band between the rules keeps the title legible over busy scenery
  const band = ctx.createLinearGradient(cx - rw / 2, 0, cx + rw / 2, 0);
  band.addColorStop(0, 'rgba(5,6,18,0)'); band.addColorStop(0.18, 'rgba(5,6,18,0.72)');
  band.addColorStop(0.82, 'rgba(5,6,18,0.72)'); band.addColorStop(1, 'rgba(5,6,18,0)');
  ctx.fillStyle = band; ctx.fillRect(cx - Math.round(rw / 2), y0 + 1, rw, 41);
  ctx.fillStyle = HUD.cyan;   ctx.fillRect(cx - Math.round(rw / 2), y0, rw, 1);
  ctx.fillStyle = HUD.violet; ctx.fillRect(cx - Math.round(rw / 2), y0 + 42, rw, 1);
  hudText(ctx, `LEVEL ${level.number}`, cx, y0 + 13, { color: HUD.cyan, align: 'center' });
  hudText(ctx, name, cx, y0 + 36, { size: 24, bold: true, color: HUD.text, align: 'center', glow: reduced ? 0 : 10, glowColor: HUD.violet });
  ctx.restore();
}

// ── Controls dock (under the status plate) ─────────────────────────────────────
let _dockMode = 'auto';          // 'auto' = shown for the first DOCK_AUTO s of a level, then folded
let _dockShown = false;
const DOCK_AUTO = 14;
export function toggleControls() { _dockMode = _dockShown ? 'off' : 'on'; return _dockMode; }
export function controlsDockMode() { return _dockMode; }
function _dockRows(level) {
  const ab = level?.abilities || {};
  if (inputDevice() !== 'keyboard') {
    const k = (code) => [promptKey(code, '')];
    const move = [[k('Move'), 'MOVE'], [k('PadJump'), 'JUMP'], [k('ArrowDown'), 'DUCK'],
      [k('Climb'), 'CLIMB'], [k('ShiftLeft'), 'SPRINT'], [k('KeyG'), 'GRAPPLE']];
    const power = [[k('KeyE'), 'ABSORB'], [k('Space'), 'CHARGE'], [k('KeyQ'), 'PIP'],
      [[...k('ShiftLeft'), '+', ...k('PadJump')], 'CHARGE JUMP']];
    if (ab.block !== false) power.push([k('KeyI'), 'BLOCK']);
    if (ab.dash !== false) power.push([k('KeyJ'), 'DASH'], [[...k('KeyJ'), '+', ...k('PadJump')], 'DASH JUMP']);
    if (ab.melee) power.push([k('KeyK'), 'MELEE']);
    if (ab.bolt) power.push([k('KeyL'), 'BOLT'], [k('Aim'), 'AIM']);
    power.push([k('Escape'), 'PAUSE']);
    return [move, power];
  }
  const r2 = [[['E'], 'ABSORB'], [['SPACE'], 'CHARGE'], [['SHIFT', '+', '^'], '+2 TILES']];
  // combat-movement-v2 (Req 17.1): block and dash are on unless the level turns them off.
  if (ab.block !== false) r2.push([['I'], 'BLOCK']);
  if (ab.dash !== false) r2.push([['J'], 'DASH'], [['J', '+', '^'], 'DASH JUMP']);
  if (ab.melee) r2.push([['K'], 'MELEE']);
  if (ab.bolt) r2.push([['L'], 'BOLT']);
  r2.push([['Q'], 'PIP'], [['ESC'], 'PAUSE']);
  return [[[['<', '>'], 'MOVE'], [['^', 'W'], 'JUMP'], [['v', 'S'], 'DUCK'], [['SHIFT'], 'SPRINT'], [['G'], 'GRAPPLE']], r2];
}
function _drawKeyItem(ctx, x, y, keys, label, draw) {
  let cx = x;
  for (const k of keys) {
    if (k === '+') { if (draw) hudText(ctx, '+', cx + 1, y + 8, { color: HUD.label }); cx += 7; continue; }
    if (draw) cx += keyCap(ctx, cx, y, k) + 2;
    else cx += (k.length === 1 && '<>^v'.includes(k) ? 9 : Math.max(11, measure(ctx, k) + 6)) + 2;
  }
  cx += 2;
  if (draw) hudText(ctx, label, cx, y + 8, { color: HUD.textDim });
  return cx + measure(ctx, label) - x;
}
function _drawControlsDock(ctx, level, t, x, y, maxW = 235) {
  const age = _levelAge(level, t);
  const toggle = promptKey('KeyH', 'H');
  const toggleW = Math.max(11, measure(ctx, toggle) + 6);
  const auto = age < DOCK_AUTO;
  _dockShown = _dockMode === 'on' || (_dockMode === 'auto' && auto);
  if (!_dockShown) {
    const cw = toggleW + 4 + measure(ctx, 'CONTROLS') + 8;
    ctx.save(); ctx.globalAlpha = 0.85;
    drawPanel(ctx, x, y, cw, 15, { c: 3, accent: HUD.cyanDim, glow: 0 });
    const w = keyCap(ctx, x + 2, y + 2, toggle);
    hudText(ctx, 'CONTROLS', x + 2 + w + 4, y + 10, { color: HUD.textDim });
    ctx.restore();
    return;
  }
  const fade = _dockMode === 'on' ? 1 : Math.max(0, Math.min(1, (DOCK_AUTO - age) / 0.8, age / 0.4));
  // Wrap the key items so the dock is never wider than the status plate above it.
  const items = _dockRows(level).flat();
  const rows = [[]];
  let rowW = -10;
  for (const it of items) {
    const iw = _drawKeyItem(ctx, 0, 0, it[0], it[1], false) + 10;
    if (rows[rows.length - 1].length && rowW + iw > maxW - 16) { rows.push([]); rowW = -10; }
    rows[rows.length - 1].push(it); rowW += iw;
  }
  const widths = rows.map(r => r.reduce((s, [k, l]) => s + _drawKeyItem(ctx, 0, 0, k, l, false) + 10, -10));
  const w = Math.max(maxW, Math.max(...widths) + 16), rowH = 15, h = rows.length * rowH + 21;
  ctx.save();
  ctx.globalAlpha = fade;
  drawPanel(ctx, x, y, w, h, { accent: HUD.cyanDim });
  hudText(ctx, 'CONTROLS', x + 8, y + 12, { color: HUD.label });
  const hw = measure(ctx, 'HIDE');
  hudText(ctx, 'HIDE', x + w - 8, y + 12, { color: HUD.label, align: 'right' });
  keyCap(ctx, x + w - 8 - hw - toggleW - 4, y + 4, toggle, { color: HUD.textDim, rim: HUD.rim });
  rows.forEach((row, ri) => {
    let cx = x + 8;
    const ry = y + 17 + ri * rowH;
    for (const [k, l] of row) cx += _drawKeyItem(ctx, cx, ry, k, l, true) + 10;
  });
  ctx.restore();
}


// Level 1's two short onboarding objectives are derived from live gameplay state.
// A checkpoint restore therefore rewinds the checklist along with sources and gates.
export function levelOneObjective(level, player) {
  if (level?.number !== 1) return null;
  const lamps = level.sources?.filter(isNightCityStreetlight) || [];
  const exit = level.gates?.find(gate => gate.isExit);
  if (!lamps.length || !exit) return null;
  if (!lamps.some(lamp => lamp.charge < lamp.max - 1e-9)) {
    return { stage: 0, title: 'NEED TO POWER UP', task: 'Try absorbing power from a street lamp', checked: false };
  }
  const remaining = Math.max(0, exit.required - exit.charged);
  return { stage: 1, title: 'POWER THE EXIT', task: 'Absorb enough energy to exit gate',
    checked: !!exit.open || player.usableEnergy >= remaining - 1e-9 };
}

// Keep the checked first step visible long enough to read before the next prompt
// charges in. Time comes from the game clock, so pause and frame rate are respected.
export function advanceLevelOneObjectivePresentation(state, objective, t) {
  if (!state || objective.stage < state.stage) {
    return { stage: objective.stage, enteredAt: t, checked: objective.checked,
      sparkAt: -Infinity, nextAt: null, justCompleted: false };
  }
  state.justCompleted = false;   // reset every call; set below only on a genuine fresh completion
  if (state.nextAt !== null && objective.stage === state.stage) {
    state.nextAt = null;
    state.checked = objective.checked;
    state.sparkAt = -Infinity;
  }
  if (objective.stage > state.stage && state.nextAt === null) {
    state.checked = true;
    state.sparkAt = t;
    state.nextAt = t + 0.8;
    state.justCompleted = true;   // finished this stage's task, moving to the next one
  }
  if (state.nextAt !== null && t >= state.nextAt) {
    state.stage = objective.stage;
    state.enteredAt = t;
    state.checked = objective.checked;
    state.sparkAt = objective.checked ? t : -Infinity;
    state.nextAt = null;
  } else if (state.nextAt === null && state.checked !== objective.checked) {
    const becameChecked = objective.checked && !state.checked;
    state.checked = objective.checked;
    if (state.checked) state.sparkAt = t;
    if (becameChecked) state.justCompleted = true;   // the last objective (no further stage) just got checked
  }
  return state;
}

const _objectivePresentations = new WeakMap();
let _lastObjectiveBottom = 0;
function _drawLevelOneObjective(ctx, player, level, t) {
  _lastObjectiveBottom = 0;
  const objective = levelOneObjective(level, player);
  if (!objective) return false;
  const state = advanceLevelOneObjectivePresentation(_objectivePresentations.get(level), objective, t);
  _objectivePresentations.set(level, state);
  const second = state.stage === 1;
  const title = second ? 'POWER THE EXIT' : 'NEED TO POWER UP';
  const task = second ? 'Absorb enough energy to exit gate' : 'Try absorbing power from a street lamp';
  const reducedMotion = !!(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const reveal = reducedMotion ? 1 : Math.min(1, Math.max(0, (t - state.enteredAt) / 0.42));
  const accent = second ? HUD.violet : HUD.amber;
  const accentHi = second ? HUD.violetHi : '#ffd68a';
  const w = Math.max(232, measure(ctx, title, 16, true) + 24, measure(ctx, task) + 40);
  const h = 56;
  const x = viewW() - safeInsetX() - HUD_M - w, y = HUD_M;
  _lastObjectiveBottom = y + h;
  // Stage 2 progress (2026-12 L1 pass): how much of the exit's requirement the
  // player is carrying or has already put in, as a rule plus a readout.
  let _need = 0, _have = 0;
  if (second) {
    const exit = level.gates?.find(g => g.isExit);
    if (exit && exit.required > 0) {
      _need = exit.required;
      _have = Math.min(_need, (exit.charged || 0) + Math.max(0, player.usableEnergy || 0));
    }
  }
  ctx.save();
  ctx.beginPath(); ctx.rect(x - 2, y - 2, (w + 6) * reveal, h + 6); ctx.clip();
  drawPanel(ctx, x, y, w, h, { accent, glow: reducedMotion ? 0 : 3 });
  hudText(ctx, `OBJECTIVE ${second ? 2 : 1}/2`, x + 10, y + 13, { color: accent });
  if (_need > 0) {
    const done = _have >= _need;
    hudText(ctx, `${Math.floor(_have)}/${_need}`, x + w - 10, y + 13, { bold: true, color: done ? HUD.cyan : accentHi, align: 'right' });
    hudText(ctx, 'ENERGY', x + w - 14 - measure(ctx, `${Math.floor(_have)}/${_need}`, 8, true), y + 13, { color: HUD.label, align: 'right' });
  }
  hudText(ctx, title, x + 10, y + 32, { size: 16, bold: true, color: accentHi, glow: reducedMotion ? 0 : 4, glowColor: accent });
  const boxX = x + 10, boxY = y + 37;
  ctx.fillStyle = HUD.track; ctx.fillRect(boxX, boxY, 9, 9);
  ctx.strokeStyle = state.checked ? HUD.cyan : HUD.rimHi;
  ctx.lineWidth = 1;
  ctx.strokeRect(boxX + 0.5, boxY + 0.5, 8, 8);
  if (state.checked) {
    ctx.fillStyle = HUD.cyan;
    ctx.fillRect(boxX + 2, boxY + 4, 1, 2); ctx.fillRect(boxX + 3, boxY + 5, 1, 2);
    ctx.fillRect(boxX + 4, boxY + 4, 1, 2); ctx.fillRect(boxX + 5, boxY + 3, 1, 2); ctx.fillRect(boxX + 6, boxY + 2, 1, 2);
  }
  hudText(ctx, task, x + 24, y + 45, { color: state.checked ? '#7ecbd7' : HUD.text });
  // progress rule along the bottom edge
  const rx = x + 10, rw = w - 20, ry = y + h - 6;
  ctx.fillStyle = HUD.track; ctx.fillRect(rx, ry, rw, 2);
  if (_need > 0) {
    ctx.fillStyle = _have >= _need ? HUD.cyan : accent;
    ctx.fillRect(rx, ry, Math.round(rw * (_have / _need)), 2);
  } else if (state.checked) { ctx.fillStyle = HUD.cyan; ctx.fillRect(rx, ry, rw, 2); }
  // Square pixel sparks radiate from the checkbox only when it becomes checked.
  const age = t - state.sparkAt;
  if (!reducedMotion && age >= 0 && age < 0.55) {
    const distance = 5 + age * 31;
    ctx.globalAlpha = 1 - age / 0.55;
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      ctx.fillStyle = i % 2 ? HUD.violet : HUD.cyan;
      ctx.fillRect(Math.round(boxX + 4 + Math.cos(angle) * distance),
        Math.round(boxY + 4 + Math.sin(angle) * distance), 3, 3);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // The reveal edge flickers in pixel steps, then disappears once fully charged in.
  if (!reducedMotion && reveal > 0 && reveal < 1) {
    ctx.save();
    ctx.fillStyle = second ? HUD.violet : HUD.cyan;
    const edge = x + Math.round(w * reveal);
    for (let i = 0; i < 4; i++) ctx.fillRect(edge + (i % 2) * 3, y + 8 + i * 12, 3, 4);
    ctx.restore();
  }
  return state.justCompleted;
}

// WORLD-SPACE prompts. MUST be called INSIDE the camera translate (see
// main.js::_drawScrollGame), because every prompt in here anchors to a world
// object — `src.cx`, `e.cx`, `dev.cx`, `cr.cx`.
//
// This used to be called from drawHUD, which runs AFTER ctx.restore() undoes the
// camera translate. The prompts were therefore drawn at world-x as if it were
// screen-x, i.e. shifted right by exactly camX — invisible at level start where
// camX is 0, and increasingly wrong the further right the player walked. Chief
// hit it as "POWER REQUIRED / ABSORB ENERGY text is waaay to the right".
export function drawWorldPrompts(ctx, player, t, bubbleRects) {
  _drawContextPrompts(ctx, player, t, bubbleRects);
}

function _drawLevelBanner(ctx, level, t, top = HUD_M) {
  const x = viewW() - safeInsetX() - HUD_M;   // right edge of the HUD safe area
  const y = top + 13;
  const name = String(level.name || '').toUpperCase();
  hudText(ctx, name, x, y, { color: HUD.textDim, align: 'right' });
  hudText(ctx, `LV ${level.number}`, x - measure(ctx, name) - 6, y, { bold: true, color: HUD.cyanDim, align: 'right' });
}

// ── Context prompts ───────────────────────────
//
// Bindings after ORDER SPACE_CHARGE (Chief, 2026-09-11):
//   Source                                       → [E] ABSORB
//   Gate (player has enough usable charge)       → [SPACE] CHARGE
//   Gate (player does NOT have enough)           → POWER REQUIRED / ABSORB MORE ENERGY
//   Enemy                                        → [K] ATTACK
//
// "[E] ABSORB" is NEVER shown on a gate — it appears only under nearSource.
// The old "[F] SPEND PIP" prompt is GONE: F is unbound and no button completes
// a gate in one press.
// Reported bug (Chief screenshot): the streetlamp woman's dialogue bubble and
// that same lamp's "[E] ABSORB" prompt both anchor near the lamp and landed
// on top of each other — two independent systems (npc.js bubbles, this file's
// context prompts) with no mutual awareness. Rather than hardcode a fix for
// that one lamp, any one-line world prompt can call this first: if its own
// (cx, cy) text box would overlap a currently-drawn bubble, it lifts clear
// above the highest bubble it collides with. No bubbles active (the common
// case) or no collision: returns cy unchanged.
function _clearOfBubbles(ctx, cx, cy, text, bubbleRects) {
  if (!bubbleRects || !bubbleRects.length) return cy;
  const fontSize = parseInt((/(\d+)px/.exec(ctx.font) || [])[1], 10) || 11;
  const halfW = ctx.measureText(text).width / 2 + 4;
  // textBaseline is left at its default ('alphabetic') for every prompt that
  // calls this, so cy is the text's baseline: the glyphs sit roughly from
  // cy - fontSize (ascent) to cy + fontSize * 0.25 (descent).
  const rect = { bx: cx - halfW, by: cy - fontSize, w: halfW * 2, h: fontSize * 1.25 };
  let highestTop = null;
  for (const b of bubbleRects) {
    const overlap = rect.bx < b.bx + b.w && rect.bx + rect.w > b.bx && rect.by < b.by + b.h && rect.by + rect.h > b.by;
    if (overlap) highestTop = highestTop === null ? b.by : Math.min(highestTop, b.by);
  }
  // Place the prompt's own bottom edge `gap` px above the collided bubble's
  // top edge, converting back from box-top to baseline the same way `rect.by`
  // above converted from baseline to box-top.
  const gap = 8;
  return highestTop === null ? cy : highestTop - gap - fontSize * 0.25;
}

function _drawContextPrompts(ctx, player, t, bubbleRects) {
  const pulse = 0.7 + 0.3 * Math.sin(t * 4);

  // ── Near a source: [E] ABSORB ──
  if (player.nearSource && !player.nearSource.drained) {
    const src = player.nearSource;
    const cx  = src.cx;
    // O5.2 (ORCHA 08): was `src.y - 22` — the 28x28 HITBOX top, while the sprite
    // is 64x64 anchored at (y+h)-62, so the prompt landed on the artwork. Chief:
    // "same for generator".
    // promptAnchor() uses the CANVAS top, a STABLE reference. Finding B: content
    // top varies 6px across the pack (7,7,6,3,2,1,4,5,7) because the arcs reach
    // upward — real animation. Anchoring to the live per-frame top would make
    // this prompt bounce 6px at 8fps, i.e. new jitter caused by fixing overlap.
    const cy  = typeof src.promptAnchor === 'function' ? src.promptAnchor().aboveY : src.y - 22;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle   = '#ffe040';
    ctx.font        = hudFont(8, true);
    ctx.textAlign   = 'center';
    ctx.shadowBlur  = 8;
    ctx.shadowColor = '#ffcc00';
    const prompt = `[${promptKey('KeyE', 'E')}] ABSORB`;
    ctx.fillText(prompt, cx, _clearOfBubbles(ctx, cx, cy, prompt, bubbleRects));
    ctx.restore();
  }

  // ── Near an enemy: [K] ATTACK ──
  // No longer "overrides" the gate prompt: charge is SPACE and attack is K, so
  // both prompts can coexist truthfully. Kept visually distinct instead.
  if (player.nearChargeSource) {
    const src = player.nearChargeSource;
    const anchor = typeof src.promptAnchor === 'function' ? src.promptAnchor() : null;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#b981f3';
    ctx.font = hudFont(8, true);
    ctx.textAlign = 'center';
    const chargeCy = anchor ? anchor.belowY : src.y + src.h + 12;
    const prompt = `[${promptKey('Space', 'SPACE')}] CHARGE`;
    ctx.fillText(prompt, src.cx, _clearOfBubbles(ctx, src.cx, chargeCy, prompt, bubbleRects));
    ctx.restore();
  }

  if (player.nearEnemy && player.nearEnemy.alive && player.levelAbilities?.melee !== false) {
    const e = player.nearEnemy;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle   = '#ff4466';
    ctx.font        = hudFont(8, true);
    ctx.textAlign   = 'center';
    ctx.shadowBlur  = 8;
    ctx.shadowColor = '#ff2244';
    ctx.fillText(`[${promptKey('KeyK', 'K')}] MELEE  (${e.hp}/${e.maxHp} HP)`, e.cx, e.y - 12);
    ctx.restore();
  }


  // ── Near a device (gate/switch) ──
  // The [SPACE] CHARGE prompt is NO LONGER suppressed by nearSource. That
  // suppression existed because E meant both "absorb" and "discharge", so one
  // key could not advertise both. Charging is SPACE now, so a player standing
  // between a generator and a gate correctly sees BOTH [E] ABSORB and
  // [SPACE] CHARGE. This mirrors the gameplay guard removed in
  // player.js _updateDischarge — UI and gameplay stay in agreement.
  if (!player.nearEnemy && player.nearDevice && !player.nearDevice.open && !player.nearDevice.on) {
    const dev       = player.nearDevice;
    const cx        = dev.cx;
    // O5.2 (ORCHA 03/08): was `dev.y - 20` — the HITBOX top. The gate hitbox is
    // 32x64 while its art is 94x105 starting at (y+h)-105, so this printed
    // [SPACE] CHARGE straight across the sprite. Chief: "text in general need to
    // change its sitting on top of the art asset".
    // promptAnchor() places it clear of the DRAWN bounds and of the bar/EXIT
    // group, and flips below when there is no room above (ORCHA 07).
    const cy        = typeof dev.promptAnchor === 'function'
      ? dev.promptAnchor().y
      : dev.y - 20;                     // legacy devices without the accessor
    const needed    = dev.required - dev.charged;
    // SINGLE AUTHORITY: player.usableEnergy is the same getter the gameplay
    // interaction uses. UI can never disagree with what holding SPACE will
    // actually accomplish.
    const hasEnough = player.canAfford(needed);

    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.textAlign   = 'center';
    ctx.font        = hudFont(8, true);

    // lineOff: extra upshift applied only to multi-line prompts so the second
    // line never lands on the gate's own EXIT label (which sits ~1px below cy).
    let lineOff = 0;

    if (player.discharging) {
      // Live feedback while actively holding SPACE at the device
      ctx.fillStyle   = '#cc44ff';
      ctx.shadowBlur  = 10;
      ctx.shadowColor = '#cc44ff';
      ctx.fillText('CHARGING...', cx, cy);
    } else if (hasEnough) {
      ctx.fillStyle   = '#cc44ff';
      ctx.shadowBlur  = 8;
      ctx.shadowColor = '#cc44ff';
      ctx.fillText(`[${promptKey('Space', 'SPACE')}] CHARGE`, cx, cy);
    } else {
      // Two-line prompt — shift both lines up so line 2 clears the gate's EXIT label.
      lineOff = 14;
      ctx.save();
      ctx.shadowBlur = 0;
      drawPanel(ctx, cx - 74, cy - lineOff - 13, 148, 33, { fill: 'rgba(18,6,14,0.88)', rim: '#6a2a3a', accent: '#ff4444' });
      ctx.restore();
      ctx.fillStyle   = '#ff4444';
      ctx.shadowBlur  = 8;
      ctx.shadowColor = '#ff4444';
      ctx.fillText('POWER REQUIRED', cx, cy - lineOff);
      ctx.font        = hudFont(8, true);
      ctx.fillStyle   = '#ff8888';
      ctx.fillText('ABSORB MORE ENERGY', cx, cy - lineOff + 12);
    }

    // Reserve readout. NOT a key prompt any more — F is unbound and nothing
    // inserts a whole pip on demand. It stays as information because banked
    // pips still feed the bar automatically while charging (spendEnergy →
    // _pullReserve), so the player needs to know the reserve is there and is
    // being counted by the affordability check above.
    if (player.bankedPips > 0 && (dev instanceof PowerGate || dev instanceof Switch)) {
      const pipPulse = 0.7 + 0.3 * Math.sin(t * 5);
      ctx.globalAlpha = pulse * pipPulse;
      ctx.fillStyle   = '#ffcc00';
      ctx.font        = hudFont(8, true);
      ctx.shadowBlur  = 8;
      ctx.shadowColor = '#ffaa00';
      ctx.fillText(`[${promptKey('KeyQ', 'Q')}] SPEND PIP (${player.bankedPips})`, cx, cy - lineOff + 26);
    }
    ctx.restore();
  }

  // ── Crate prompts (ORDER CRATE_TIMED — D3 / D4 / D5) ──────────────
  // Reads the state resolved once in Player._updateContext, so the HUD can never
  // disagree with what holding SPACE will actually do.
  //
  // Doctrine here is honest refusal over silent no-op: when a crate cannot
  // conduct, the player is told WHY, not left pressing a key that does nothing.
  //   'ok'         [SPACE] CHARGE VIA CRATE -> <device id>
  //   'none'       NOT CONNECTED / TOUCH IT TO A GATE
  //   'ambiguous'  AMBIGUOUS CONTACT / TOUCHING <n> DEVICES
  if (!player.nearEnemy && !player.nearDevice && player.nearCrate) {
    const cr = player.nearCrate;
    const cx = cr.cx;
    const cy = cr.y - 12;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.textAlign   = 'center';
    ctx.font        = hudFont(8, true);

    if (player.crateBridge === 'ok' && player.crateTarget) {
      if (player.discharging) {
        ctx.fillStyle   = '#cc44ff';
        ctx.shadowBlur  = 10;
        ctx.shadowColor = '#cc44ff';
        ctx.fillText('CHARGING VIA CRATE...', cx, cy);
      } else {
        const needed = player.crateTarget.required - player.crateTarget.charged;
        ctx.fillStyle   = player.canAfford(needed) ? '#cc44ff' : '#ff4444';
        ctx.shadowBlur  = 8;
        ctx.shadowColor = ctx.fillStyle;
        ctx.fillText(`[${promptKey('Space', 'SPACE')}] CHARGE VIA CRATE`, cx, cy);
        ctx.font      = hudFont(8, true);
        ctx.fillStyle = '#aa88cc';
        ctx.fillText(`-> ${player.crateTarget.id}`, cx, cy + 11);
      }
    } else if (player.crateBridge === 'ambiguous') {
      // D5 (Kiro veto): never guess which device gets the energy — say so.
      ctx.fillStyle   = '#ffaa22';
      ctx.shadowBlur  = 8;
      ctx.shadowColor = '#ffaa22';
      ctx.fillText('AMBIGUOUS CONTACT', cx, cy);
      ctx.font      = hudFont(8, true);
      ctx.fillStyle = '#ddaa66';
      ctx.fillText('TOUCH ONLY ONE DEVICE', cx, cy + 11);
    } else {
      ctx.fillStyle   = '#8899aa';
      ctx.shadowBlur  = 6;
      ctx.shadowColor = '#8899aa';
      ctx.fillText('NOT CONNECTED', cx, cy);
      ctx.font      = hudFont(8, true);
      ctx.fillStyle = '#667788';
      ctx.fillText('PUSH IT TO A GATE', cx, cy + 11);
    }
    ctx.restore();
  }
}

// ── Level progress bar (scroll levels) — bottom-center ───────────
function _drawProgressBar(ctx, player, level) {
  const w = Math.round(Math.min(420, Math.max(220, viewW() * 0.36)));
  const x = Math.round(viewW() / 2 - w / 2);
  const y = H - 13;
  const at = v => x + Math.round(w * Math.max(0, Math.min(1, v / level.pxW)));
  const pct = Math.max(0, Math.min(1, player.cx / level.pxW));
  ctx.save();
  drawPanel(ctx, x - 10, y - 6, w + 20, 15, { c: 3 });
  ctx.fillStyle = HUD.track; ctx.fillRect(x, y, w, 3);
  ctx.fillStyle = HUD.cyanDim; ctx.fillRect(x, y, Math.round(w * pct), 3);
  // Energy sources double the rail as a route map: lit = still has charge, dim = drained.
  for (const src of (level.sources || [])) {
    if (!Number.isFinite(src.cx)) continue;
    const sx = at(src.cx);
    ctx.fillStyle = HUD.trackLine; ctx.fillRect(sx - 2, y - 1, 5, 5);
    ctx.fillStyle = src.drained ? '#2e3656' : HUD.amber; ctx.fillRect(sx - 1, y, 3, 3);
  }
  // Exit at the real gate's position (falls back to the rail end).
  const exit = (level.gates || []).find(g => g.isExit);
  const ex = exit ? at(exit.cx) : x + w;
  const open = !!(exit && exit.open);
  ctx.shadowBlur = 6; ctx.shadowColor = open ? HUD.green : HUD.violet;
  ctx.fillStyle = open ? HUD.green : HUD.violet;
  ctx.fillRect(ex - 1, y - 3, 3, 9);
  ctx.shadowBlur = 0;
  hudText(ctx, open ? 'OPEN' : 'EXIT', ex, y - 8, { bold: true, color: open ? HUD.green : HUD.violetHi, align: 'center' });
  // Hero marker
  const mx = x + Math.round(w * pct);
  ctx.shadowBlur = 6; ctx.shadowColor = HUD.cyan;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(mx - 1, y - 3, 3, 9);
  ctx.shadowBlur = 0;
  ctx.restore();
}

// ── Level complete overlay ────────────────────
export function drawLevelComplete(ctx, level, timer, t) {
  const w = viewW();
  const panelW = Math.min(720, w - 36);
  const x = (w - panelW) / 2;
  const y = 98;
  const panelH = 374;
  const reducedMotion = !!(globalThis.matchMedia && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // The gate has already had four seconds on screen. Start the card with a
  // center strike, then reveal it in broken scanline bands. All positions are
  // derived from timer, so the effect is a one-shot and never flickers at rest.
  const impactX = Math.round(w / 2), impactY = Math.round(y + panelH / 2);
  ctx.save();
  ctx.fillStyle = `rgba(3,5,14,${Math.min(0.76, timer * 1.9)})`;
  ctx.fillRect(0, 0, w, H);
  if (!reducedMotion && timer < 0.78) {
    const boltEnd = Math.min(1, Math.max(0, (timer - 0.05) / 0.17));
    if (timer >= 0.05 && timer < 0.34) {
      const points = [[impactX - 34, 0], [impactX - 21, 54], [impactX + 5, 94],
        [impactX - 8, 142], [impactX + 17, 185], [impactX, impactY]];
      const count = Math.max(1, Math.ceil(boltEnd * (points.length - 1)));
      ctx.strokeStyle = '#39cfff'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(...points[0]);
      for (let i = 1; i <= count; i++) ctx.lineTo(...points[i]);
      ctx.stroke();
      ctx.strokeStyle = '#ebffff'; ctx.lineWidth = 2;
      ctx.stroke();
    }
    const age = timer - 0.22;
    if (age >= 0 && age < 0.56) {
      const progress = age / 0.56;
      ctx.fillStyle = `rgba(220,250,255,${(1 - progress) * 0.5})`;
      ctx.fillRect(0, 0, w, H);
      for (let i = 0; i < 24; i++) {
        const angle = i * 2.39996;
        const distance = (18 + (i % 5) * 9) * (0.3 + progress * 2.5);
        const px = Math.round(impactX + Math.cos(angle) * distance);
        const py = Math.round(impactY + Math.sin(angle) * distance);
        ctx.fillStyle = i % 3 ? '#45dfff' : '#d94aff';
        ctx.fillRect(px, py, i % 4 ? 4 : 7, i % 4 ? 2 : 3);
      }
    }
  }
  ctx.restore();
  if (timer < (reducedMotion ? 0.18 : 0.4)) return;

  const reveal = reducedMotion ? Math.min(1, (timer - 0.18) / 0.25)
    : Math.min(1, (timer - 0.4) / 0.65);
  const alpha = Math.min(1, reveal * 3);
  const pulse = reducedMotion ? 0.65 : 0.65 + 0.35 * Math.sin(timer * 5);
  ctx.save();
  if (!reducedMotion && reveal < 1) {
    ctx.beginPath();
    for (let band = 0; band < 24; band++) {
      const threshold = (band * 11 % 24) / 24;
      if (reveal >= threshold) {
        const shift = Math.round((1 - reveal) * ((band * 7 % 5) - 2) * 9);
        ctx.rect(x + shift, y + band * panelH / 24, panelW, panelH / 24 + 1);
      }
    }
    ctx.clip();
  }
  ctx.globalAlpha = alpha;
  const wash = ctx.createLinearGradient(0, y, 0, y + panelH);
  wash.addColorStop(0, '#101330');
  wash.addColorStop(0.55, '#111028');
  wash.addColorStop(1, '#090e20');
  ctx.fillStyle = wash;
  ctx.fillRect(x, y, panelW, panelH);
  ctx.strokeStyle = '#5b3b91';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, panelW - 2, panelH - 2);

  // A charged circuit around the card, with deterministic short lightning
  // branches. The reduced-motion version keeps the circuit lit without motion.
  const circuitY = y + 111;
  ctx.strokeStyle = '#44ddff';
  ctx.shadowColor = '#44ddff';
  ctx.shadowBlur = reducedMotion ? 0 : 12 + 9 * pulse;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + 22, circuitY);
  ctx.lineTo(x + panelW - 22, circuitY);
  ctx.stroke();
  for (let side = 0; side < 2; side++) {
    const bx = side ? x + panelW - 28 : x + 28;
    ctx.fillStyle = side ? '#cc44ff' : '#44ddff';
    ctx.fillRect(bx - 8, circuitY - 8, 16, 16);
    if (!reducedMotion) {
      ctx.strokeStyle = side ? '#cc44ff' : '#8cf0ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx, circuitY);
      for (let i = 1; i <= 5; i++) {
        const sx = bx + (side ? -1 : 1) * i * 12;
        const sy = circuitY - i * 14 + Math.sin(timer * 13 + i * 2.1 + side) * 7;
        ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
  }
  ctx.shadowBlur = 0;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#aebddd';
  ctx.font = hudFont(16, true);
  ctx.fillText('CIRCUIT CLOSED  //  POWER RESTORED', w / 2, y + 49, panelW - 28);
  ctx.shadowColor = '#cc44ff';
  ctx.shadowBlur = reducedMotion ? 0 : 22 * pulse;
  ctx.fillStyle = '#efe5ff';
  ctx.font = hudFont(panelW >= 520 ? 40 : 24, true);
  ctx.fillText('LEVEL COMPLETE', w / 2, y + 200, panelW - 24);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#7de6ff';
  ctx.font = hudFont(24, true);
  ctx.fillText(`LV ${level.number}  //  ${level.name}`, w / 2, y + 249, panelW - 30);
  ctx.fillStyle = '#586b90';
  ctx.fillRect(x + 48, y + 281, panelW - 96, 2);
  ctx.fillStyle = '#cbaaff';
  ctx.font = hudFont(16);
  ctx.globalAlpha = alpha * (reducedMotion ? 1 : 0.72 + 0.28 * Math.sin(timer * 4));
  ctx.fillText(`[${promptKey('PadConfirm', 'SPACE / ENTER')}] CONTINUE`, w / 2, y + 333, panelW - 24);
  ctx.restore();
}

// ── Title screen ──────────────────────────────
// CHIEF 2026-09-19 17:17: "on this screen add lighting flashing; lets make this
// more dynamic".
//
// WHY THIS IS DRAWN ON THE CANVAS AND NOT REUSED FROM background.js:
// background.js already has a lightning system (tickLightning), but it drives a DOM
// element sitting BEHIND the canvas, and it is data-driven off the level's
// `background` field — Level 1 does not request one. The title screen also paints an
// OPAQUE `#07090f` over the full frame, so even if that layer were running it would
// be invisible here. So the storm is canvas-native. What IS reused is its RHYTHM:
// the double-flash shape and the multi-second irregular gap are taken from
// tickLightning so the title reads as the same weather as the game, not a second
// unrelated effect.
//
// EVERYTHING IS DERIVED FROM `t`, WITH NO MUTABLE STATE AND NO Math.random().
// drawTitleScreen only receives accumulated time, so a seeded hash keyed on the
// strike index gives bolts that look random but are reproducible — which is the only
// reason this is testable at all. A Math.random() bolt could not be asserted.
// STORM_H is the FULL canvas height, not the old 450 title-backdrop box. Chief asked
// for bolts reaching `top of the screen to bottom`, and 450 is not the bottom - H is
// 578. Safe to extend because C.BG (what clear() paints below 450) is '#07090f', the
// exact same colour as the title backdrop, so the boundary was never visible and
// widening the fill changes no pixel. Verified against constants.js, not assumed.
const STORM_H = H;
// ── CHIEF'S DIAL. Say "more" or "less" and these three are what move. ──
// Tuned by sweeping, not guessed. At these values, measured over 5 minutes of idling:
//   128 bolts, gaps 1.0s min / 2.3s avg / 5.5s max, longest fully-dark stretch 2.3s,
//   and only 2.6% of frames above half brightness — dramatic, never a strobe.
// The first pass used 2.6 / 1.7 and left a 14.5s dead stretch, which is too static for
// a title Chief asked to make "more dynamic".
const STRIKE_PERIOD = 1.8;   // one strike opportunity per this many seconds
const STRIKE_JITTER = 0.95;  // how far into the window a strike can land
const NEAR_THRESHOLD = 0.20; // below this a cycle is distant rumble, no visible bolt
// LOAD-BEARING INVARIANT: STRIKE_JITTER + FLASH_DUR must stay under STRIKE_PERIOD, or a
// late strike is cut off mid-flash when the cycle rolls over. Current margin is 0.30s.
// Asserted in _dev/title_storm.mjs — do not tune the period down without re-running it.
const FLASH_DUR = 0.55;
// CHIEF 2026-09-20 03:28 dials, same block so `more/less` is a one-line change:
//   PAIR_RARITY      higher = rarer double strikes. 0.84 -> about 1 strike in 6.
//   FULL_REACH_CHANCE fraction of bolts that drop the FULL screen height. 0.22 -> ~1 in 5,
//                     which is the `a few varying top to bottom` he asked for. The rest
//                     stop in the sky between 40% and 80% of the drop.
const PAIR_RARITY       = 0.84;
const FULL_REACH_CHANCE = 0.22;

// Deterministic 0..1 hash. Same integer-mix style as the tile variant hash.
function _h(n) {
  let x = (n | 0) * 2654435761;
  x = (x ^ (x >>> 15)) * 2246822519;
  x = (x ^ (x >>> 13)) * 3266489917;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// The storm's whole state at time t. Exported for the suite — asserting a number is
// worth more than eyeballing a canvas.
// Dial exposed so the suite can assert the truncation invariant against the REAL
// numbers instead of hard-coding a copy of them that can drift.
export const STORM_DIAL = Object.freeze({ STRIKE_PERIOD, STRIKE_JITTER, NEAR_THRESHOLD, FLASH_DUR, PAIR_RARITY, FULL_REACH_CHANCE });

export function titleStormState(t) {
  const cycle = Math.floor(t / STRIKE_PERIOD);
  // Strike lands at an irregular offset inside its cycle, so gaps vary rather than
  // ticking like a metronome. A fixed offset would read as mechanical.
  const at    = cycle * STRIKE_PERIOD + _h(cycle) * STRIKE_JITTER;
  const age   = t - at;
  let flash = 0;
  if (age >= 0) {
    // Double-flash, shaped after tickLightning's 55/80/140ms steps but continuous:
    // hard strike, brief dark gap, weaker second hit, then a soft afterglow.
    if      (age < 0.06) flash = 1;
    else if (age < 0.10) flash = 0.08;
    else if (age < 0.17) flash = 0.5;
    else if (age < FLASH_DUR) flash = 0.5 * Math.pow(1 - (age - 0.17) / (FLASH_DUR - 0.17), 2);
  }
  // Some cycles are distant rumble only — no bolt, just a dim sky lift. Keeps it from
  // feeling like a loop.
  const near = _h(cycle * 7 + 11) > NEAR_THRESHOLD;
  return { cycle, age, flash: near ? flash : flash * 0.22, near, seed: cycle };
}

// One jagged bolt, fully determined by `seed`.
//
// CHIEF 2026-09-19 17:45: "make sure at least 1 or two lightning bolts reaches from
// top of the screen to bottom". The first version stopped at endY 150..270 — barely
// past the logo — so nothing ever struck THROUGH the frame. Bolts now span y=0 to the
// full screen height, and every near strike fires one or two of them.
// One jagged bolt. `reach` is the fraction of screen height it spans (0..1).
//
// CHIEF 2026-09-20 03:28: "all lightning is from top to bottom i said a few varying top
// to bottom ... a lot of 2 strikes at once that should be rare and at different lengths
// not both top to bottom".
//
// I over-corrected the 17:45 note. He asked for one or two bolts to REACH the bottom;
// I made EVERY bolt full height and 55% of strikes a pair, so the variation he wanted
// was gone in both dimensions. Length is now a parameter, and only a minority of bolts
// get the full drop.
function _drawBolt(ctx, seed, w, alpha, reach) {
  const endY = STORM_H * reach;
  // Segment count scales with length so short bolts are not over-tessellated and long
  // ones still jag tightly. 16 over the full drop was tuned earlier; keep that density.
  const segs = Math.max(6, Math.round(16 * reach));
  const x0   = 70 + _h(seed * 31 + 3) * (w - 140);
  const drift = (_h(seed * 7 + 1) - 0.5) * 150 * reach;   // lean, scaled to the drop
  const pts  = [];
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const spread = 54 * (1 - 0.45 * f);
    const x = x0 + (_h(seed * 101 + i * 13) - 0.5) * spread + f * drift;
    pts.push({
      x: Math.max(8, Math.min(w - 8, x)),          // never wander off-frame
      y: f * endY,                                 // starts at the top, ends at `reach`
    });
  }
  const stroke = (lw, col, a) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.globalAlpha = a;
    ctx.stroke();
  };
  // Wide soft halo under a tight white core reads as light rather than as a drawn line.
  ctx.shadowBlur = 26; ctx.shadowColor = '#7fd4ff';
  stroke(9, 'rgba(90,190,255,0.26)', alpha * 0.8);
  stroke(3.4, 'rgba(170,225,255,0.85)', alpha * 0.9);
  stroke(1.6, '#f2fbff', alpha);
  // Branches fork off mid-points and taper away. Spread across the bolt's length so
  // the lower half gets them too, not just the top.
  const forks = _h(seed * 53 + 9) > 0.4 ? 3 : 2;
  for (let b = 0; b < forks; b++) {
    const i0 = 3 + Math.floor(_h(seed * 71 + b * 19) * (segs - 5));
    const p   = pts[Math.min(i0, pts.length - 2)];
    const dir = _h(seed * 91 + b) > 0.5 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    let bx = p.x, by = p.y;
    for (let k = 0; k < 5; k++) {
      // Forks need the SAME clamp as the trunk. Without it they ran up to 98px past
      // the edge and got hard-clipped by the canvas, so a fork near the frame border
      // ended in a straight cut instead of tapering. Found by the frame-bounds
      // assertion once it sampled wide enough to reach cycle 1979.
      bx = Math.max(6, Math.min(w - 6, bx + dir * (10 + _h(seed * 37 + b * 7 + k) * 24)));
      by += 14 + _h(seed * 43 + k + b) * 24;
      ctx.lineTo(bx, by);
    }
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#cfefff'; ctx.globalAlpha = alpha * 0.65;
    ctx.stroke();
  }
  // Ground glow ONLY for a bolt that actually reaches the ground. A short bolt that
  // dies in the sky must not light up the floor — that was the tell that would have
  // made varying lengths look broken rather than deliberate.
  if (reach >= 0.92) {
    const land = pts[pts.length - 1];
    const rg = ctx.createRadialGradient(land.x, STORM_H, 0, land.x, STORM_H, 170);
    rg.addColorStop(0, `rgba(150,210,255,${0.30 * alpha})`);
    rg.addColorStop(1, 'rgba(150,210,255,0)');
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    ctx.fillStyle = rg;
    ctx.fillRect(land.x - 170, STORM_H - 150, 340, 150);
  }
  ctx.globalAlpha = 1;
}

export function drawTitleScreen(ctx, t) {
  const w = viewW();
  const S = titleStormState(t);

  ctx.fillStyle = '#07090f';
  ctx.fillRect(0, 0, w, STORM_H);

  // Sky lift: the flash washes the whole backdrop, brightest at the top where the
  // bolt is, so the light appears to come from somewhere.
  if (S.flash > 0.01) {
    const g = ctx.createLinearGradient(0, 0, 0, STORM_H);
    g.addColorStop(0,    `rgba(120,180,255,${0.30 * S.flash})`);
    g.addColorStop(0.45, `rgba(70,130,210,${0.12 * S.flash})`);
    g.addColorStop(1,    'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, STORM_H);
  }

  // RAIN REMOVED — CHIEF 2026-09-19 17:45 "take away the rain effect". It was 90
  // deterministic streaks drawn here. Deleted outright rather than left behind a flag.

  // BOLT COUNT AND LENGTH — CHIEF 2026-09-20 03:28.
  // "all lightning is from top to bottom i said a few varying top to bottom also there
  //  are a lot of 2 strikes at once that should be rare and at different lengths not
  //  both top to bottom"
  //
  // Three corrections to my 17:45 over-shoot:
  //  1 LENGTH VARIES. Most bolts die in the sky; only a MINORITY drop the full height.
  //    Chief asked for "a few" reaching bottom, not all of them.
  //  2 PAIRS ARE RARE. Was 55% of strikes, which is not "at once occasionally", it is
  //    the norm. Now ~1 in 6.
  //  3 A PAIR IS NEVER TWO FULL-HEIGHT BOLTS. The second is explicitly forced short, so
  //    a double strike reads as one big bolt plus a smaller one, never two identical
  //    curtains.
  if (S.near && S.age >= 0 && S.age < 0.20) {
    const a = S.age < 0.06 ? 1 : (S.age < 0.10 ? 0.12 : 0.55);
    const pair = _h(S.seed * 211 + 17) > PAIR_RARITY;
    // Primary reach: FULL_REACH_CHANCE of strikes go top-to-bottom, the rest stop in the
    // sky somewhere between 40% and 80% of the drop.
    const r0 = _h(S.seed * 409 + 23) < FULL_REACH_CHANCE
      ? 1
      : 0.40 + _h(S.seed * 577 + 31) * 0.40;
    _drawBolt(ctx, S.seed * 1000, w, a, r0);
    if (pair) {
      // Secondary is always clearly shorter than the primary, and never full height.
      const r1 = Math.min(r0 * 0.65, 0.30 + _h(S.seed * 733 + 41) * 0.35);
      _drawBolt(ctx, S.seed * 1000 + 337, w, a * 0.8, r1);
    }
  }

  // Logo. The chromatic split WIDENS on the flash — the glitch reacts to the storm
  // instead of running at a constant amplitude, which is what sells it as one effect.
  const split = 2 + S.flash * 4.5;
  const offsets = [[-split, 0, 'rgba(255,40,80,0.7)'], [split, 0, 'rgba(40,220,255,0.7)'], [0, 0, '#ffffff']];
  ctx.font = hudFont(64, true);
  ctx.textAlign = 'center';
  for (const [dx, dy, color] of offsets) {
    ctx.fillStyle   = color;
    ctx.shadowBlur  = dx === 0 ? 30 + S.flash * 45 : 0;
    ctx.shadowColor = '#44ddff';
    ctx.fillText('OVERCHARGE', w / 2 + dx, 200 + dy);
  }
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#3a5570';
  ctx.font      = hudFont(16);
  ctx.fillText('Explore. Steal the current. Solve the circuit.', w / 2, 245);

  const pulse = 0.6 + 0.4 * Math.sin(t * 3);
  ctx.globalAlpha = pulse;
  ctx.fillStyle   = '#44ddff';
  ctx.font        = hudFont(16);
  ctx.fillText(`[${promptKey('PadConfirm', 'SPACE')}] to start`, w / 2, 310);
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#1e2e3e';
  ctx.font      = hudFont(8);
  ctx.fillText('KIOTD STUDIOS', w / 2, 430);
}

// Pause preserves the current stage and charge; only input can resume it.
export function drawPause(ctx) {
  const w = viewW(), x = w / 2, y = H / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(5,8,15,0.72)';
  ctx.fillRect(0, 0, w, H);
  drawPanel(ctx, x - 150, y - 54, 300, 108, { accent: HUD.cyan, glow: 8 });
  hudText(ctx, 'PAUSED', x, y - 8, { size: 24, bold: true, align: 'center', color: HUD.cyan });
  hudText(ctx, `[${promptKey('Escape', 'ESC')}] RESUME`, x, y + 21, { size: 8, align: 'center' });
  hudText(ctx, `[${promptKey('PadConfirm', 'ENTER')}] CONTINUE`, x, y + 35, { size: 8, align: 'center', color: HUD.textDim });
  ctx.restore();
}

// ── Game over screen ──────────────────────────
export function drawGameOver(ctx, t, player = null) {
  ctx.fillStyle = 'rgba(5,8,15,0.92)';
  ctx.fillRect(0, 0, viewW(), 450);

  ctx.shadowBlur  = 20;
  ctx.shadowColor = '#ff3355';
  ctx.fillStyle   = '#ff3355';
  ctx.font        = hudFont(48, true);
  ctx.textAlign   = 'center';
  ctx.fillText('DISCHARGED', viewW() / 2, 200);
  ctx.shadowBlur  = 0;

  ctx.fillStyle = '#5a7a8a';
  ctx.font      = hudFont(16);
  ctx.fillText(player?.dead ? 'All charge lost.' : 'Not enough charge to power the exit.', viewW() / 2, 240);

  const pulse = 0.6 + 0.4 * Math.sin(t * 3);
  ctx.globalAlpha = pulse;
  ctx.fillStyle   = '#cc4466';
  ctx.font        = hudFont(16);
  ctx.fillText(`[${promptKey('PadConfirm', 'R')}] Retry  [${promptKey('PadBack', 'SPACE')}] Title`, viewW() / 2, 300);
  ctx.globalAlpha = 1;
}

// ── Easter egg complete card (Chief, 2026-10-16) ───────────────────────────────
// "should be a card like the objective top right, so the objective would be replaced by the easter egg
// completion animation for at least 6 to 9 seconds." A finished Easter egg takes over the objective card's
// place for 8 seconds with a small version of the level complete strike: lightning into the card, a flash,
// pixel sparks, a scanline reveal, a charged circuit line, a pulsing glow, a checked box. Then the objective
// charges back in. Everything is derived from the game clock `t`, so pause and frame rate are respected.
const EGG_SECONDS = 8;
let _egg = null;
export function showEasterEggCard(card, t, seconds = EGG_SECONDS) {
  _egg = { title: String(card?.title || 'EASTER EGG'), text: String(card?.text || ''), icon: card?.icon ? String(card.icon) : null, at: t,
    seconds: Math.min(9, Math.max(6, Number(seconds) || EGG_SECONDS)) };
}
export function clearEasterEggCard() { _egg = null; }
export function easterEggCardState(t) {
  if (!_egg) return { active: false, ended: false };
  const age = t - _egg.at;
  if (age < 0) return { active: false, ended: false };
  if (age >= _egg.seconds) return { active: false, ended: true };
  return { active: true, ended: false, age, left: _egg.seconds - age, seconds: _egg.seconds, card: _egg };
}
function _easterEggActive(level, t) {
  const s = easterEggCardState(t);
  if (s.active) return true;
  if (s.ended) { _egg = null; _objectivePresentations.delete(level); }   // the objective charges back in
  return false;
}
// The achievement's icon art (assets/ui/achievements/*.png), loaded once. Returns null until the image is ready.
const _eggIcons = new Map();
function _eggIcon(src) {
  if (!src) return null;
  let img = _eggIcons.get(src);
  if (!img) { img = new Image(); img.src = src; _eggIcons.set(src, img); }
  return (img.complete && img.naturalWidth) ? img : null;
}
export function preloadEasterEggIcon(src) { _eggIcon(src); }
// Pop-up scale for the icon: 0 -> a bit past 1 -> 1 (ease out back), over `dur` seconds.
export function eggIconScale(pa, dur = 0.42, overshoot = 2.2) {
  if (pa <= 0) return 0;
  if (pa >= dur) return 1;
  const p = pa / dur - 1;
  return 1 + (overshoot + 1) * p * p * p + overshoot * p * p;
}
function _drawEasterEggCard(ctx, t) {
  const s = easterEggCardState(t);
  if (!s.active) return;
  const { age, left, card } = s;
  const reduced = !!(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const w = 302, h = 82;
  const x = viewW() - safeInsetX() - w - HUD_M, y = HUD_M;
  const cx = Math.round(x + w / 2), cy = Math.round(y + h / 2);
  const fade = Math.min(1, left / 0.6);
  const reveal = reduced ? 1 : Math.min(1, Math.max(0, (age - 0.28) / 0.55));
  const pulse = reduced ? 0.7 : 0.65 + 0.35 * Math.sin(age * 5);
  ctx.save();
  ctx.globalAlpha = fade;
  // 1. The strike: a bolt from the top of the screen into the card, a cyan-white flash, radiating pixel sparks.
  if (!reduced && age < 0.9) {
    if (age >= 0.04 && age < 0.34) {
      const end = Math.min(1, (age - 0.04) / 0.16);
      const pts = [[cx - 30, 0], [cx - 18, 14], [cx + 4, 26], [cx - 6, 38], [cx + 12, 46], [cx, cy]];
      const n = Math.max(1, Math.ceil(end * (pts.length - 1)));
      ctx.strokeStyle = '#39cfff'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i <= n; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
      ctx.strokeStyle = '#ebffff'; ctx.lineWidth = 2; ctx.stroke();
    }
    const fa = age - 0.2;
    if (fa >= 0 && fa < 0.5) {
      const p = fa / 0.5;
      ctx.fillStyle = `rgba(220,250,255,${(1 - p) * 0.16})`;
      ctx.fillRect(0, 0, viewW(), H);
      for (let i = 0; i < 22; i++) {
        const a = i * 2.39996, d = (14 + (i % 5) * 8) * (0.3 + p * 2.6);
        ctx.fillStyle = i % 3 ? '#ffd36a' : (i % 2 ? '#45dfff' : '#d94aff');
        ctx.fillRect(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), i % 4 ? 4 : 6, i % 4 ? 2 : 3);
      }
    }
  }
  // 2. The card, revealed in broken scanline bands like the level complete card.
  if (reveal > 0) {
    ctx.beginPath();
    if (reveal < 1) {
      for (let b = 0; b < 12; b++) {
        if (reveal >= (b * 5 % 12) / 12) {
          const shift = Math.round((1 - reveal) * ((b * 7 % 5) - 2) * 7);
          ctx.rect(x + shift, y + b * h / 12, w, h / 12 + 1);
        }
      }
    } else ctx.rect(x, y, w, h);
    ctx.clip();
    drawPanel(ctx, x, y, w, h, { fill: 'rgba(8,6,22,0.94)', rim: `rgba(255,207,106,${0.35 + 0.35 * pulse})`, accent: '#ffcf6a' });
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffcf6a'; ctx.font = hudFont(8, true);
    const icon = _eggIcon(s.card.icon);
    const L = s.card.icon ? 76 : 13;                       // left edge of the text column
    ctx.fillText('EASTER EGG COMPLETE', x + L, y + 13, 170);
    ctx.textAlign = 'right'; ctx.fillStyle = '#7de6ff';
    ctx.fillText('CIRCUIT CLOSED', x + w - 10, y + 13, 110);
    // the charged circuit line with a travelling pulse
    ctx.textAlign = 'left';
    ctx.strokeStyle = '#44ddff'; ctx.lineWidth = 2;
    if (!reduced) { ctx.shadowColor = '#44ddff'; ctx.shadowBlur = 5 + 6 * pulse; }
    ctx.beginPath(); ctx.moveTo(x + L, y + 20); ctx.lineTo(x + w - 10, y + 20); ctx.stroke();
    ctx.shadowBlur = 0;
    if (!reduced) {
      const px = x + L + ((age * 0.55) % 1) * (w - L - 10);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(px) - 2, y + 18, 5, 4);
    }
    // the icon pops up (or the gold diamond if the art is missing) and the achievement name
    const popAt = 0.78;                                      // just after the card has finished revealing
    const pa = age - popAt;
    let tx = 40;
    if (icon) {
      tx = L;
      const S = reduced ? 1 : eggIconScale(pa);
      if (S > 0) {
        const size = 64, icx = Math.round(x + 40), icy = Math.round(y + 41 + (reduced ? 0 : Math.sin(age * 3) * 1.2));
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        if (!reduced) { ctx.shadowColor = '#44ddff'; ctx.shadowBlur = 8 + 6 * pulse; }
        ctx.translate(icx, icy); ctx.scale(S, S);
        ctx.drawImage(icon, -size / 2, -size / 2, size, size);
        ctx.restore();
        // a ring and a few pixel sparks leave the icon as it lands
        if (!reduced && pa >= 0 && pa < 0.55) {
          const q = pa / 0.55;
          ctx.save(); ctx.globalAlpha = fade * (1 - q);
          ctx.strokeStyle = '#ffcf6a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(icx, icy, 16 + q * 30, 0, Math.PI * 2); ctx.stroke();
          for (let i = 0; i < 8; i++) { const ang = i * Math.PI / 4 + 0.4; ctx.fillStyle = i % 2 ? '#ffffff' : '#44ddff'; ctx.fillRect(Math.round(icx + Math.cos(ang) * (18 + q * 34)), Math.round(icy + Math.sin(ang) * (18 + q * 34)), 3, 3); }
          ctx.restore();
        }
      }
    } else {
      const dx = x + 21, dy = y + 40, r = 7 + (reduced ? 0 : 1.5 * Math.sin(age * 6));
      ctx.fillStyle = '#ffcf6a';
      ctx.beginPath(); ctx.moveTo(dx, dy - r); ctx.lineTo(dx + r, dy); ctx.lineTo(dx, dy + r); ctx.lineTo(dx - r, dy); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2a1840'; ctx.fillRect(dx - 1, dy - 3, 2, 4); ctx.fillRect(dx - 1, dy + 2, 2, 2);
    }
    if (!reduced) { ctx.shadowColor = '#cc44ff'; ctx.shadowBlur = 10 * pulse; }
    ctx.fillStyle = '#f4ecff'; ctx.font = hudFont(16, true);
    ctx.fillText(card.title, x + tx, y + 46, w - tx - 12);
    ctx.shadowBlur = 0;
    // the checked box and the achievement text
    const bx = x + tx + 1, by = y + 56;
    ctx.strokeStyle = '#44ddff'; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, 11, 11);
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx + 2, by + 6); ctx.lineTo(bx + 5, by + 9); ctx.lineTo(bx + 10, by + 2); ctx.stroke();
    ctx.fillStyle = '#9fe4ee'; ctx.font = hudFont(8);
    ctx.fillText(card.text, bx + 18, y + 66, w - tx - 30);    // time left, as a thin bar
    ctx.fillStyle = 'rgba(255,207,106,0.55)';
    ctx.fillRect(x + 3, y + h - 3, Math.round((w - 3) * Math.max(0, left / s.seconds)), 1);
    // pixel sparks pop off the box once, like the objective check
    const sa = age - 0.95;
    if (!reduced && sa >= 0 && sa < 0.55) {
      const dist = 5 + sa * 31;
      ctx.globalAlpha = fade * (1 - sa / 0.55);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        ctx.fillStyle = i % 2 ? '#ffcf6a' : '#44ddff';
        ctx.fillRect(Math.round(bx + 6 + Math.cos(a) * dist), Math.round(by + 6 + Math.sin(a) * dist), 3, 3);
      }
    }
  }
  ctx.restore();
  return y + h;
}
