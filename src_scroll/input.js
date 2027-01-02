// Two-frame input snapshot: keyboard and standard Web Gamepad API share actions.
// No synthetic DOM key events: pad releases cannot clear real held keys.
const keys = Object.create(null);
let padKeys = Object.create(null);
const prev = Object.create(null);
let activePad = null;
let padIndex = null;
let device = 'keyboard';
let stickAim = null;
let padNeedsNeutral = false;
let wasInterrupted = false;
let padActivity = false;
let inactive = false;

const DEADZONE = 0.35;
const TRIGGER = 0.35;

globalThis.window?.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (!e.repeat) device = 'keyboard';
  // Prevent arrow keys from scrolling the page.
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyF','KeyP','KeyK','KeyL','KeyQ'].includes(e.code)) {
    e.preventDefault();
  }
});
globalThis.window?.addEventListener('keyup', e => { keys[e.code] = false; });

function _clearAll() {
  for (const k in keys) keys[k] = false;
  padKeys = Object.create(null);
  stickAim = null;
  padNeedsNeutral = true;
  wasInterrupted = true;
}
globalThis.window?.addEventListener('blur', _clearAll);
globalThis.document?.addEventListener('visibilitychange', () => { if (document.hidden) _clearAll(); });

export function gamepadFamily(id = '') {
  return !/xbox|xinput|045e/i.test(id) && /dualsense|dualshock|playstation|sony|054c|wireless controller/i.test(id)
    ? 'playstation' : 'xbox';
}

function button(pad, i, threshold = 0.5) {
  const b = pad.buttons?.[i];
  return !!b && (b.pressed || b.value >= threshold);
}

function axis(pad, i) {
  const value = pad.axes?.[i];
  return Number.isFinite(value) ? value : 0;
}

function direction(x, y) {
  if (Math.hypot(x, y) < DEADZONE) return null;
  const angle = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * Math.PI / 4;
  return [Math.round(Math.cos(angle) * 10000) / 10000, Math.round(Math.sin(angle) * 10000) / 10000];
}

function readPad(pad) {
  const x = axis(pad, 0), y = axis(pad, 1);
  const jump = button(pad, 0), duck = button(pad, 1);
  const aim = direction(axis(pad, 2), axis(pad, 3));
  return { aim, actions: {
    ArrowLeft: x <= -DEADZONE || button(pad, 14),
    ArrowRight: x >= DEADZONE || button(pad, 15),
    PadClimbUp: y <= -DEADZONE,
    ArrowDown: y >= DEADZONE || button(pad, 13) || duck,
    PadJump: jump,
    PadConfirm: jump,
    PadBack: duck,
    KeyK: button(pad, 2),
    KeyQ: button(pad, 3),
    KeyJ: button(pad, 4),
    KeyL: button(pad, 5),
    KeyE: button(pad, 6, TRIGGER),
    PadTransfer: button(pad, 7, TRIGGER),
    KeyH: button(pad, 8) || button(pad, 17), // View/Create, or touchpad when exposed
    Escape: button(pad, 9),
    ShiftLeft: button(pad, 10),
    KeyI: button(pad, 11),
    KeyG: button(pad, 12), // D-pad up; left stick up/down climbs ladders
  }};
}

function clearPad() {
  if (padIndex !== null) {
    wasInterrupted = true;
    if (device !== 'keyboard') device = 'keyboard';
  }
  padIndex = null;
  activePad = null;
  padKeys = Object.create(null);
  stickAim = null;
}

// Poll before simulation. Keep one standard-mapped pad until it disconnects.
// Unsupported layouts are ignored rather than accidentally firing an action.
export function pollGamepad() {
  padActivity = false;
  if (globalThis.document?.hidden || globalThis.document?.hasFocus?.() === false) {
    if (!inactive) _clearAll();
    inactive = true;
    return;
  }
  inactive = false;
  let pads;
  try { pads = Array.from(globalThis.navigator?.getGamepads?.() || []); }
  catch { clearPad(); return; }
  const valid = p => p && p.connected !== false && p.mapping === 'standard';
  const existing = pads.find(p => valid(p) && p.index === padIndex);
  if (!existing && padIndex !== null) { clearPad(); padNeedsNeutral = true; }
  const pad = existing || pads.find(valid);
  if (!pad) return;
  padIndex = pad.index;
  activePad = pad;
  const { actions, aim } = readPad(pad);
  if (padNeedsNeutral) {
    if (!Object.values(actions).some(Boolean) && !aim) padNeedsNeutral = false;
    return;
  }
  padActivity = Object.keys(actions).some(k => actions[k] && !padKeys[k]) ||
    (!!aim && (!stickAim || aim[0] !== stickAim[0] || aim[1] !== stickAim[1]));
  if (padActivity) device = gamepadFamily(pad.id);
  padKeys = actions;
  stickAim = aim;
}

export function inputDevice() { return device; }
export function gamepadUsedThisFrame() { return padActivity; }
export function gamepadAim() { return device !== 'keyboard' ? stickAim : null; }
export function keyboardHeld(code) { return !!keys[code]; }
export function consumeInterruption() {
  const result = wasInterrupted;
  wasInterrupted = false;
  return result;
}

const LABELS = {
  playstation: { PadJump:'CROSS', PadConfirm:'CROSS', PadBack:'CIRCLE', ArrowDown:'CIRCLE',
    KeyK:'SQUARE', KeyQ:'TRIANGLE', KeyJ:'L1', KeyL:'R1', KeyE:'L2', Space:'R2',
    KeyH:'CREATE', Escape:'OPTIONS', ShiftLeft:'L3', KeyI:'R3', KeyG:'D-PAD UP',
    Move:'LS / D-PAD', Climb:'LS', Aim:'RS' },
  xbox: { PadJump:'A', PadConfirm:'A', PadBack:'B', ArrowDown:'B',
    KeyK:'X', KeyQ:'Y', KeyJ:'LB', KeyL:'RB', KeyE:'LT', Space:'RT',
    KeyH:'VIEW', Escape:'MENU', ShiftLeft:'LS CLICK', KeyI:'RS CLICK', KeyG:'D-PAD UP',
    Move:'LS / D-PAD', Climb:'LS', Aim:'RS' },
};
export function promptKey(code, keyboardLabel) {
  return LABELS[device]?.[code] || keyboardLabel;
}

// Optional haptics. The browser/controller owns support; failure is harmless.
export function vibrate(duration, weak = 0.15, strong = 0.1) {
  if (device === 'keyboard' || !activePad) return;
  try {
    const actuator = activePad.vibrationActuator;
    if (actuator?.playEffect) {
      Promise.resolve(actuator.playEffect('dual-rumble', {
        startDelay: 0, duration, weakMagnitude: weak, strongMagnitude: strong,
      })).catch(() => {});
    }
  } catch { /* optional feedback never blocks gameplay */ }
}

export function update() {
  for (const k of new Set([...Object.keys(prev), ...Object.keys(keys), ...Object.keys(padKeys)])) {
    prev[k] = held(k);
  }
}

export function held(code)     { return !!(keys[code] || padKeys[code]); }
export function pressed(code)  { return held(code) && !prev[code]; }
export function released(code) { return !held(code) && !!prev[code]; }
export function heldAny(...cc) { return cc.some(c => held(c)); }
export function pressedAny(...cc) { return cc.some(c => pressed(c)); }
