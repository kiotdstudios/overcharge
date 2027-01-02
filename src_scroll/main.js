// OVERCHARGE — scroll edition
// Camera follows player horizontally; checkpoints save respawn; one wide level.
//
// LEVEL DATA PIPELINE (single source of truth):
//   src_scroll/levels/level<N>.json  ← the ONE authoritative level definition.
//   Editor loads it, saves back to it. Runtime fetches it at boot.
//   There is NO hand-authored JS mirror. Do not reintroduce one.
import * as Input from './input.js';
import { clear } from './render.js';
import { Level }  from './level.js';
import { init as bgInit, update as bgUpdate } from './background.js';
import { loadDecoAnimations } from './deco-anim.js';
import { Player } from './player.js';
import { drawHUD, drawWorldPrompts, drawLevelComplete, drawTitleScreen, drawGameOver, showEasterEggCard, toggleControls, drawPause } from './ui.js';
import { HUD, drawPanel, text as hudText } from './hud-kit.js';
import { W, H, C, MAX_CHARGE, MAX_BANKED_PIPS, AC_HUM_RADIUS } from './constants.js';
import { initViewport, viewW, viewH, safeInsetX } from './viewport.js';
import { maxCamY, camYForSpawn, nextCamY } from './camera.js';
import { logLevelSource } from './levelsig.js';
import { unlockFootsteps, playFootstep } from './footsteps.js';
import { createJuice } from './juice.js';
import { updateProjectileFx, drawProjectileFx, drawProjectileDecals, drainProjectileEvents, clearProjectileFx } from './projectile-fx.js';
import { createAudio } from './audio.js';
import { createAchievements } from './achievements.js';

window.addEventListener('keydown', unlockFootsteps, { once: true });

// Feedback layer (docs/design/GAME_DESIGN_V2.md section 9). It only listens to the game, so ?juice=off
// removes the particles, shake and hit-stop, and ?audio=off removes the synthesised sound,
// leaving the game exactly as before. prefers-reduced-motion turns shake and hit-stop off.
const _fxParams = new URLSearchParams(globalThis.location?.search || '');
const juice = createJuice({
  enabled: _fxParams.get('juice') !== 'off',
  reducedMotion: !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
});
const sfx = createAudio({ enabled: _fxParams.get('audio') !== 'off' });
// TESTING BUILD — Chief (2026-10-17): "the achievement needs to reset each
// time i refresh until i finish the game and publish it" — he's sending this
// link out to testers and wants every tester to see the unlock on their own
// playthrough instead of it getting stuck earned after someone else's visit
// (achievements persist per-browser via localStorage, so without this it
// would only ever unlock once per machine, forever). Flip this to false the
// moment the finished game actually ships, to restore normal persistence.
const _TESTING_RESET_ACHIEVEMENTS = true;
const achievements = createAchievements({ resetOnLoad: _TESTING_RESET_ACHIEVEMENTS });
juice.on(sfx.handle);
juice.on(name => {
  if (name === 'gate-open' || name === 'source-dry') Input.vibrate(140, 0.35, 0.25);
});
window.addEventListener('keydown', () => sfx.unlock(), { once: true });
// Pointer/keyboard can also unlock audio in browsers that require a trusted gesture.
window.addEventListener('pointerdown', () => { unlockFootsteps(); sfx.unlock(); }, { once: true });

// ── Editor-driven test mode ──────────────────────────────────────────────
// When launched with `?test=1`, load the level def from localStorage under
// the shared key `overcharge.testLevel` — the editor's ▶ TEST button writes
// the current in-memory level here before opening this tab. Any failure
// falls through to the JSON pipeline so a broken localStorage state never
// blocks launching the normal game.
const TEST_LEVEL_KEY = 'overcharge.testLevel';
function _tryLoadTestLevel() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('test') !== '1') return null;
    const raw = localStorage.getItem(TEST_LEVEL_KEY);
    if (!raw) return null;
    const def = JSON.parse(raw);
    if (!def || !Array.isArray(def.tiles) || !def.playerStart) return null;
    _normalizeLevelDef(def, 'TEST', 0);
    logLevelSource('[game] BUILDER TEST',
      `localStorage['${TEST_LEVEL_KEY}']  (UNSAVED editor preview — not the committed JSON)`, def);
    return def;
  } catch (err) {
    console.warn('[game] Test mode requested but level load failed:', err);
    return null;
  }
}

// Editor-saved levels may omit empty collections; the Level constructor
// tolerates missing arrays but consumers assume they exist. Normalize here.
function _normalizeLevelDef(def, defaultName, defaultNumber) {
  def.sources     = def.sources     || [];
  def.gates       = def.gates       || [];
  def.switches    = def.switches    || [];
  def.checkpoints = def.checkpoints || [];
  def.platforms   = def.platforms   || [];
  def.enemies     = def.enemies     || [];
  def.decorations = def.decorations || [];
  def.name        = def.name || defaultName;
  def.number      = def.number ?? defaultNumber;
  return def;
}

// Fetch a level JSON from the levels directory. Path is resolved relative
// to the served HTML (index.html), so this works identically local and on
// GitHub Pages (no bundler, static files served as-is).
async function _loadJsonLevel(path, fallbackName, fallbackNumber) {
  // no-store: GitHub Pages caches for ~10 min browser-side; a freshly pushed
  // level must show up on plain refresh, not only after the cache expires.
  const res = await fetch(path, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Level fetch failed: ${path} (HTTP ${res.status})`);
  const def = await res.json();
  if (!def || !Array.isArray(def.tiles) || !def.playerStart) {
    throw new Error(`Level malformed: ${path} — missing tiles/playerStart`);
  }
  return _normalizeLevelDef(def, fallbackName, fallbackNumber);
}

// LEVEL_DEFS filled by _bootAsync — see bottom of file. Kept the same
// single-element array shape as the previous JS-import version so runtime
// gameplay (advanceLevel / loadLevel(idx)) is unchanged.
let LEVEL_DEFS   = null;
let _TEST_LEVEL  = null;
let _bgEnabled   = false;   // set by _bootAsync from the level JSON `background` field

// ── Canvas + viewport ──────────────────────────
// Sizing lives in viewport.js. It COVERS the browser viewport (no black
// pillarbox bars), keeps scaling uniform + nearest-neighbour, and reveals
// more WORLD horizontally on wider screens instead of stretching. Level
// geometry is untouched — only the visible window changes.
const canvas = document.getElementById('game');
const ctx    = canvas.getContext('2d');
initViewport(canvas, ctx);

// Parallax background — see _bootAsync. It is DATA-DRIVEN off the level JSON
// (`background` field). Level 1 does not request one, so no procedural city
// appears in either boot path. See the note in _bootAsync for the history.

// ── State ──────────────────────────────────────
const STATES = { TITLE: 0, PLAYING: 1, LEVEL_COMPLETE: 2, GAME_OVER: 3 };
let state           = STATES.TITLE;   // startup default; test mode auto-starts below
let currentLevelIdx = 0;
let level  = null;
let player = null;
// Read-only browser acceptance hook, available only for the isolated QA fixture.
export function mechanicsSnapshot() {
  if (_TEST_LEVEL?.name !== 'HERO MECHANICS QA' || !player) return null;
  return { x: player.x, y: player.y, grounded: player.grounded, animation: player._sprites.state,
    ladder: !!player._ladder, climbing: !!player._ledgeClimb, grappling: !!player._grapple,
    charge: player.usableEnergy, vx: player.vx, vy: player.vy,
    chargeSprinting: player.chargeSprinting, chargeJumpCount: player.chargeJumpCount };
}
let t      = 0;
let paused = false;
let hapticDelay = 0;
let completeTimer = 0;
let _levelCompleteChimePlayed = false;   // one-shot: fires right as the completion card strikes in
// Keep the gate and its electrical opening fully visible before the completion card.
const EXIT_REVEAL_SECONDS = 4;
const COMPLETE_CARD_REVEAL_SECONDS = 1.15;

// Camera
let camX = 0;
let camY = 0;

// Checkpoint respawn
let respawnX = 0;
let respawnY = 0;
let _cpFlash = 0;   // seconds to show "CHECKPOINT SAVED" message

// ── VERTICAL CAMERA — CHIEF RULING 2026-09-19 18:30 decision 3 ────────────────
// "yes follow the player continuosly".
//
// The math lives in src_scroll/camera.js as PURE functions; this file only wires it
// to game state. That split exists for one reason: main.js boots the game at import
// time, so anything defined here cannot be driven by a test. A suite that
// re-implemented the deadzone locally would assert a copy and keep passing while the
// real camera broke.
function _maxCamY()       { return maxCamY(level.pxH, viewH()); }
function _camYForSpawn(y) { return camYForSpawn(y, level.pxH, viewH()); }

function _updateCamera() {
  const target = player.x - viewW() / 2 + player.w / 2;
  camX = Math.max(0, Math.min(target, level.pxW - viewW()));
  // Delegated so the suite exercises the SAME code the game runs. Returns 0 whenever
  // the level fits the viewport, which is every shipped level, so those are unchanged.
  camY = nextCamY(camY, player.y + player.h / 2, viewH(), level.pxH);
}

// ── Checkpoint snapshot ──────────────────────────
// The full "restore state on death" model. We keep a single snapshot
// object with the level's mutable state AND the player's charge/pip
// state at snapshot time. Taken at level load (fallback = initial state)
// and refreshed on each checkpoint activation.
let _snap = null;

function _takeSnapshot() {
  _snap = {
    level: level.snapshot(),
    player: { charge: player.charge, bankedPips: player.bankedPips },
    respawnX, respawnY,
  };
}

function _applySnapshot() {
  if (!_snap) return false;
  level.restore(_snap.level);
  player = new Player(_snap.respawnX, _snap.respawnY);
  // Order 004: restore through the validating authority, never raw assignment.
  // A corrupt/edited snapshot can no longer install an impossible energy state.
  player.setEnergyState(_snap.player.charge, _snap.player.bankedPips);
  respawnX = _snap.respawnX;
  respawnY = _snap.respawnY;
  camX = Math.max(0, Math.min(respawnX - viewW() / 2, level.pxW - viewW()));
  camY = _camYForSpawn(respawnY);
  _cpFlash = 0;
  return true;
}

function loadLevel(idx, carryCharge = false) {
  const savedCharge = carryCharge && player ? player.charge : 0;
  const savedPips   = carryCharge && player ? player.bankedPips : 0;
  const def = LEVEL_DEFS[idx % LEVEL_DEFS.length];
  level  = new Level(def);
  player = new Player(level.playerStart.x, level.playerStart.y);
  // Order 004: level-to-level charge carry also goes through the authority.
  if (carryCharge) player.setEnergyState(savedCharge, savedPips);
  level.complete = false;
  completeTimer  = 0;
  respawnX = level.playerStart.x;
  respawnY = level.playerStart.y;
  camX     = Math.max(0, Math.min(respawnX - viewW() / 2, level.pxW - viewW()));
  camY     = _camYForSpawn(respawnY);
  _cpFlash = 0;
  // Initial snapshot = clean level + initial player state. If Chief dies
  // before touching any checkpoint, _applySnapshot restores this.
  _takeSnapshot();
}

function startGame() {
  currentLevelIdx = 0;
  loadLevel(0);
  state = STATES.PLAYING;
}

function advanceLevel() {
  currentLevelIdx = (currentLevelIdx + 1) % LEVEL_DEFS.length;
  loadLevel(currentLevelIdx, true);
  state = STATES.PLAYING;
}

function _respawn() {
  _applySnapshot();
  juice.clear();
  clearProjectileFx();
}

// ── Loop ───────────────────────────────────────
let lastTime = null;
function loop(now) {
  requestAnimationFrame(loop);
  if (lastTime === null) lastTime = now;
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  Input.pollGamepad();
  if (Input.gamepadUsedThisFrame()) { unlockFootsteps(); sfx.unlock(); }
  if (Input.consumeInterruption() && state === STATES.PLAYING) player._cancelBoltCharge();
  if (!paused) t += dt;
  _update(dt);
  _render();
  Input.update();
}

function _update(dt) {
  if (state === STATES.PLAYING && Input.pressed('Escape')) {
    paused = !paused;
    if (paused) {
      player._cancelBoltCharge();
      juice.stopLoops();
      sfx.setLoop('ac_hum', false);
    }
    return;
  }
  if (paused) {
    if (Input.pressedAny('PadConfirm', 'Enter')) paused = false;
    return;
  }
  // Absorb and charge hums only belong to live play. Level complete, game over and the title all end them.
  if (state !== STATES.PLAYING) { juice.stopLoops(); sfx.setLoop('ac_hum', false); }
  switch (state) {
    case STATES.TITLE:
      if (Input.pressedAny('Space', 'Enter', 'PadConfirm')) startGame();
      break;

    case STATES.PLAYING:
      juice.update(dt);
      updateProjectileFx(dt);
      if (juice.frozen()) break;          // hit-stop: hold the world for a few frames
      const energyBefore = player.usableEnergy;
      player.update(dt, level);
      hapticDelay = Math.max(0, hapticDelay - dt);
      // Actual energy movement, not merely holding the triggers. Rate limit
      // short pulses and use the current fill to make absorption feel stronger.
      if (hapticDelay === 0 && player.absorbing && player.usableEnergy > energyBefore + 1e-6) {
        Input.vibrate(65, 0.10 + Math.min(1, player.charge / MAX_CHARGE) * 0.25, 0.08);
        hapticDelay = 0.12;
      } else if (hapticDelay === 0 && player.discharging && player.usableEnergy < energyBefore - 1e-6) {
        Input.vibrate(65, 0.18, 0.12);
        hapticDelay = 0.12;
      }
      if (player._sprites.footfall && player.grounded) playFootstep();
      level.update(dt, player, viewW());
      for (const npc of level.npcs) {
        if (npc._justRelieved && npc.linkedObjectId) achievements.unlock('good_neighbor');
      }
      const shown = achievements.update(dt);
      if (shown) {
        if (shown.egg) { sfx.play('egg-complete'); showEasterEggCard(shown, t, shown.seconds); }
        else sfx.play('achievement');
      }
      {
        // Closest powered AC unit wins: the hum fades with distance instead of
        // snapping on/off, so walking away is heard, not just toggled.
        let acGain = 0;
        for (const src of level.sources) {
          if (src.kind !== 'hvac' || !src.powered) continue;
          const d = Math.hypot(player.cx - src.cx, player.cy - src.cy);
          acGain = Math.max(acGain, 1 - d / AC_HUM_RADIUS);
        }
        acGain = Math.max(0, Math.min(1, acGain));
        sfx.setLoop('ac_hum', acGain > 0, 1, acGain);
      }
      juice.observe(player, level, dt);
      // Projectile impacts (projectile-fx.js) ask for shake / hit-stop and a sound; juice owns the
      // first two (so reduced motion and ?juice=off still apply), the audio bus the third.
      for (const ev of drainProjectileEvents()) {
        if (ev.shake) juice.shake(ev.shake, 0.14);
        if (ev.stop) juice.hitStop(ev.stop);
        sfx.handle(ev.name, ev);
      }
      _updateCamera();
      _cpFlash = Math.max(0, _cpFlash - dt);

      // Checkpoint activation — first cross snapshots the whole level +
      // player state so death fully rewinds to this moment.
      for (const cp of level.checkpoints) {
        if (cp.tryActivate(player)) {
          respawnX = cp.x;
          respawnY = cp.y;
          _cpFlash = 2.5;
          _takeSnapshot();
        }
      }

      // Dev shortcuts
      // Chief: "f2 and p dont work as dev keys anymore put them back" — these
      // two were briefly gated behind _DEV_MODE (localhost/?dev=1 only); back
      // to working in every build, same as before that change.
      if (Input.pressed('F2')) advanceLevel();

      // Dev P now feeds energy through the SAME rule the game uses
      // (fill bar first, roll to pip when bar tops out). No shortcut
      // that bypasses the charge model.
      if (Input.pressed('KeyP')) player.giveEnergy(2);
      if (Input.pressed('KeyH')) toggleControls();   // show / hide the controls dock (ui.js)

      // Fall off level → respawn at last checkpoint (not a full game over).
      // _respawn() restores the full snapshot: level state + player
      // charge/pip, not just position.
      // DEATH PLANE — was `H + 60`, the VIEWPORT bottom. On any level taller than the
      // screen that killed the player at y=638 while he was still inside real geometry,
      // making every tall level unplayable. It must be the LEVEL's own bottom.
      // Chief 18:39 confirms the semantics: sections are added ABOVE only, the existing
      // floor stays the bottom, and falling past it is death.
      if (player.y > level.pxH + 60) _respawn();

      // Hit with no charge and no pips → game over
      if (player.dead) state = STATES.GAME_OVER;

      // No charge path remaining → actual fail state
      if (level.isFailState(player)) state = STATES.GAME_OVER;

      if (level.complete) {
        state = STATES.LEVEL_COMPLETE;
        completeTimer = 0;
        _levelCompleteChimePlayed = false;
      }
      break;

    case STATES.LEVEL_COMPLETE:
      completeTimer += dt;
      level.update(dt, player);
      // The gate already had its own 'gate-open' sound; this is the level's own fanfare,
      // timed to the completion card's center-strike impact (Chief: level completion needs
      // its own sfx, distinct from the objective/achievement chime).
      if (!_levelCompleteChimePlayed && completeTimer >= EXIT_REVEAL_SECONDS) {
        sfx.play('level-complete');
        _levelCompleteChimePlayed = true;
      }
      if (completeTimer > EXIT_REVEAL_SECONDS + COMPLETE_CARD_REVEAL_SECONDS && Input.pressedAny('Space', 'Enter', 'PadConfirm')) advanceLevel();
      break;

    case STATES.GAME_OVER:
      // R restores from checkpoint snapshot; Space returns to title.
      if (Input.pressedAny('KeyR', 'PadConfirm')) { _respawn(); player.dead = false; state = STATES.PLAYING; }
      else if (Input.pressedAny('Space', 'PadBack')) state = STATES.TITLE;
      break;
  }

  // Dev level switcher — runs in ALL states (title, game-over, complete, etc.)
  // so Chief can flip between levels regardless of game state.
  if (_DEV_MODE && _DEV_LEVELS.length > 1) {
    if (Input.pressed('BracketLeft'))  _devSwitchLevel(_devIdx - 1);
    if (Input.pressed('BracketRight')) _devSwitchLevel(_devIdx + 1);
  }
}

function _render() {
  // When background DOM layers are active, clear to transparent so they show through.
  // Otherwise fill with the solid background colour.
  if (_bgEnabled) { ctx.clearRect(0, 0, viewW(), H); } else { clear(ctx, viewW(), H, C.BG); }
  switch (state) {
    case STATES.TITLE:
      drawTitleScreen(ctx, t);
      break;
    case STATES.PLAYING:
      _drawScrollGame();
      if (drawHUD(ctx, player, level, t)) sfx.play('achievement');   // onboarding objective ticked: same chime as an achievement
      achievements.draw(ctx, viewW());
      _drawDevBar();
      _drawCpFlash();
      if (paused) drawPause(ctx);
      break;
    case STATES.LEVEL_COMPLETE:
      _drawScrollGame();
      if (drawHUD(ctx, player, level, t)) sfx.play('achievement');
      if (completeTimer >= EXIT_REVEAL_SECONDS)
        drawLevelComplete(ctx, level, completeTimer - EXIT_REVEAL_SECONDS, t);
      break;
    case STATES.GAME_OVER:
      _drawScrollGame();
      drawGameOver(ctx, t, player);
      break;
  }
}

function _drawScrollGame() {
  if (_bgEnabled) bgUpdate(camX);   // parity: driven by level data, not by test-vs-normal
  // Scanlines — fixed, not scrolled
  ctx.save();
  ctx.globalAlpha = 0.03;
  ctx.fillStyle   = '#000';
  for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, viewW(), 1);
  ctx.restore();
  // World: translate by camera before drawing level + player
  ctx.save();
  ctx.translate(-Math.round(camX), -Math.round(camY));
  const _shake = juice.shakeOffset();          // whole-pixel screen shake, (0, 0) at rest
  ctx.translate(_shake.x, _shake.y);
  // Clip placed art and world sprites to the authored level, not the viewport.
  // The player, collisions and saved object positions stay untouched.
  ctx.beginPath();
  ctx.rect(0, 0, level.pxW, level.pxH);
  ctx.clip();
  level.draw(ctx, t, { x: camX, y: camY + 156, w: viewW(), h: viewH() - 156 });
  if (juice.enabled) drawProjectileDecals(ctx);   // scorch marks sit under the actors
  player.draw(ctx);
  if (juice.enabled) drawProjectileFx(ctx);       // impact sparks, rings and arcs over them
  juice.draw(ctx);
  // Street litter is the front-most world object (Chief, 2026-10-16): it never hides behind a lamp,
  // an NPC or the hero. Level.draw() no longer draws it; Level.drawLitter() is called here, last.
  level.drawLitter(ctx);
  // World-anchored prompts belong INSIDE the camera transform — they position
  // themselves on world objects, so drawing them in screen space offset them by
  // camX. Screen-space HUD (charge meter, banner, pips) stays in drawHUD().
  drawWorldPrompts(ctx, player, t, level._lastBubbleRects);
  ctx.restore();
}

// The full-width control strip that lived here is now the controls dock in ui.js
// (UI overhaul 2026-12-25). Only the dev-only hints remain, small, bottom-right.
function _drawDevBar() {
  if (!_DEV_MODE) return;
  const hints = _DEV_LEVELS.length > 1 ? 'F2 SKIP   [ PREV   ] NEXT' : 'F2 SKIP   P +CHARGE';
  hudText(ctx, `DEV  ${hints}`, viewW() - safeInsetX() - 8, H - 4, { color: HUD.label, align: 'right' });
}

function _drawCpFlash() {
  if (_cpFlash <= 0) return;
  const alpha = Math.min(1, _cpFlash * 1.5);
  const w = 168, h = 22, x = Math.round(viewW() / 2 - w / 2), y = Math.round(H / 2 - 64);
  ctx.save();
  ctx.globalAlpha = alpha;
  drawPanel(ctx, x, y, w, h, { accent: HUD.green, glow: 6 });
  ctx.fillStyle = HUD.green;
  for (const [dx, dy] of [[0,3],[1,4],[2,5],[3,4],[4,3],[5,2],[6,1],[7,0]]) ctx.fillRect(x + 12 + dx, y + 8 + dy, 1, 2);
  hudText(ctx, 'CHECKPOINT SAVED', x + 26, y + 15, { bold: true, color: HUD.green, glow: 4 });
  ctx.restore();
}

// ── Which level am I actually playing? ───────────
// ORDER 005: the committed src_scroll/levels JSON is the ONLY authored source.
// The IndexedDB "local save" path is GONE — the two-laptop flow is
// Builder SAVE → git commit/push → other laptop pulls → same level.
// Priority: ?test=1 preview (unsaved editor state)  >  committed JSON.
// (?committed=1 is accepted for old bookmarks but is now the default behavior.)

// ── Level-order manifest ──────────────────────────
// src_scroll/levels/levels.json is Git-tracked project data listing level
// order. The runtime's progression and the dev [ / ] switcher follow it.
// Missing/invalid manifest falls back to a sequential level1..N probe.
async function _loadLevelOrder() {
  try {
    const res = await fetch('src_scroll/levels/levels.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data.order) || data.order.length === 0) return null;
    return data.order;
  } catch { return null; }
}

// Load every committed level in manifest order (fallback: sequential probe).
async function _loadOrderedLevels() {
  const order = await _loadLevelOrder();
  const defs = [];
  if (order) {
    for (const e of order) {
      const file = e.file || ('level' + e.number + '.json');
      try {
        defs.push({ num: e.number, def: await _loadJsonLevel('src_scroll/levels/' + file, e.name || ('LEVEL ' + e.number), e.number) });
      } catch (err) {
        console.warn('[game] manifest level missing, skipped:', file, err.message);
      }
    }
  } else {
    for (let n = 1; n <= 9; n++) {
      try { defs.push({ num: n, def: await _loadJsonLevel('src_scroll/levels/level' + n + '.json', 'LEVEL ' + n, n) }); }
      catch { break; }
    }
  }
  return defs;
}

// Chief must never have to guess which version is on screen.
function _showLevelSourceBadge(kind, detail) {
  try {
    const el = document.createElement('div');
    el.id = 'level-source-badge';
    el.style.cssText = [
      'position:fixed', 'left:8px', 'top:8px', 'z-index:9999',
      'font:11px/1.4 monospace', 'padding:5px 9px',
      'background:rgba(6,8,14,.88)', 'border-radius:3px',
      'pointer-events:none', 'white-space:pre',
    ].join(';');
    // `testbed` is deliberately alarm-coloured: it is not a level and must not be
    // mistaken for one. Unknown kinds still fall back to neutral grey.
    const colors = { local: '#ffee00', committed: '#44ff88', test: '#ff8800', testbed: '#ff4466' };
    el.style.color  = colors[kind] || '#c8d8f0';
    el.style.border = '1px solid ' + (colors[kind] || '#556');
    el.textContent  = detail;
    // badge removed: was overlapping HUD pip panel (Chief request)
    void el;
  } catch { /* badge is informational — never block boot */ }
}

// ── Dev-mode multi-level switcher ───────────────────────────────────────
// Activated on localhost or ?dev=1.  [ / ] switch levels.  ?level=N to jump.
const _DEV_MODE = (() => {
  try {
    const p = new URLSearchParams(window.location.search);
    return location.hostname === 'localhost' || location.hostname === '127.0.0.1'
        || p.get('dev') === '1';
  } catch { return false; }
})();
let _DEV_LEVELS = [];   // [{num, def, kind}] populated by _discoverDevLevels
let _devIdx     = 0;    // index into _DEV_LEVELS currently shown

// ── Dev-only ENGINE TESTBEDS (Kiro ruling ANSWERS_ORCHA_01 Q5) ──────────
// Mechanics that no shipped level exercises were previously verified ONLY by
// headless suites — "verified" meant simulated, and nobody had ever SEEN the
// crate bridge or the fence short. Brief §2 point 2 says only Chief playing it
// counts, so a mechanic a human cannot reach cannot satisfy definition-of-done.
//
// HARD CONSTRAINTS, all deliberate:
//  • `levels.json` is NOT touched. It stays the player-facing progression and the
//    single authored source under Order 005.
//  • This manifest is fetched ONLY when _DEV_MODE is already true, so a normal
//    Pages visitor never requests it.
//  • A missing/invalid file is a NO-OP, not an error. It is dev scaffolding and
//    the game must boot identically without it — boot smoke is run with it absent.
async function _loadDevTestbeds() {
  let res;
  try {
    res = await fetch('src_scroll/levels/_dev_levels.json', { cache: 'no-store' });
  } catch (err) {
    // Network-level failure. Absent scaffolding must never break boot.
    return [];
  }
  if (!res.ok) return [];                         // absent is fine, and expected in prod
  // NOT wrapped in a silent catch. An earlier version swallowed every error here
  // and a BOM-prefixed manifest failed JSON.parse with NO message at all — the dev
  // manifest was fetched, rejected, and reported nothing, so it looked like the
  // feature simply did not work. Same honest-refusal doctrine as D4: a broken dev
  // manifest must SAY it is broken.
  let data;
  try {
    data = JSON.parse(await res.text());
  } catch (err) {
    console.warn('[game] dev testbed manifest is present but UNPARSEABLE — ignoring it:',
      err.message, '(a UTF-8 BOM will do this; write the file without one)');
    return [];
  }
  if (!Array.isArray(data.order)) {
    console.warn('[game] dev testbed manifest has no `order` array — ignoring it');
    return [];
  }
  const out = [];
  for (const e of data.order) {
    if (!e || !e.file) continue;
    try {
      out.push({
        num: e.number,
        def: await _loadJsonLevel('src_scroll/levels/' + e.file,
                                  e.name || ('TESTBED ' + e.number), e.number),
        kind: 'testbed',
      });
    } catch (err) {
      console.warn('[game] dev testbed missing, skipped:', e.file, err.message);
    }
  }
  return out;
}

async function _discoverDevLevels() {
  // ORDER 005: committed JSON only, in Git-tracked manifest order.
  _DEV_LEVELS = (await _loadOrderedLevels())
    .map(({ num, def }) => ({ num, def, kind: 'committed' }));
  // Engine testbeds appended after the real levels — dev builds only.
  const testbeds = await _loadDevTestbeds();
  if (testbeds.length) {
    _DEV_LEVELS = _DEV_LEVELS.concat(testbeds);
    console.info('[game] DEV testbeds available:', testbeds.length,
      '— reachable with [ and ] past the last real level, or ?level=' + testbeds[0].num);
  }
}

function _devSwitchLevel(idx) {
  if (!_DEV_LEVELS.length) return;
  _devIdx = ((idx % _DEV_LEVELS.length) + _DEV_LEVELS.length) % _DEV_LEVELS.length;
  const entry = _DEV_LEVELS[_devIdx];
  LEVEL_DEFS = [entry.def];
  loadLevel(0);
  state = STATES.PLAYING;
  const old = document.getElementById('level-source-badge');
  if (old) old.remove();
  // The badge must never claim a testbed is a committed level. Kiro's Q5 ruling
  // requires a player who somehow lands here to be in no doubt, so the wording is
  // explicit rather than a subtle colour change.
  if (entry.kind === 'testbed') {
    _showLevelSourceBadge('testbed',
      'DEV \u00b7 ENGINE TESTBED \u2014 NOT A LEVEL \u00b7 ' + (entry.def?.name || entry.num)
      + ' (' + (_devIdx + 1) + '/' + _DEV_LEVELS.length + ')'
      + '\nnot in levels.json \u00b7 [ prev   ] next');
  } else {
    _showLevelSourceBadge('committed',
      'DEV \u00b7 LEVEL ' + entry.num + ' (' + (_devIdx + 1) + '/' + _DEV_LEVELS.length + ') [COMMITTED \u00b7 MANIFEST ORDER]'
      + '\n[ prev   ] next  \u2014 ?level=N to jump');
  }
}

// ── Boot: fetch level JSON, then launch ──────────
// Runtime and editor share ONE authoritative source per level (level<N>.json).
// The runtime no longer imports a hand-authored JS mirror. If Chief updates
// a level in the editor and saves it back to src_scroll/levels/level<N>.json,
// the next runtime launch picks it up automatically.
//
// Progression note: LEVEL_DEFS keeps the same single-Level-1 array the
// runtime has always used. Adding levels to game progression is a gameplay
// change, not a data-pipeline change, and requires its own Chief directive.
function _drawFatalLevelLoadError(msg) {
  clear(ctx, viewW(), H, C.BG);
  ctx.fillStyle = '#ff4466';
  ctx.font      = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('LEVEL LOAD FAILED', viewW() / 2, H / 2 - 20);
  ctx.fillStyle = '#c8d8f0';
  ctx.font      = '11px monospace';
  ctx.fillText(msg.slice(0, 90), viewW() / 2, H / 2 + 6);
  ctx.fillStyle = '#7ab4ff';
  ctx.fillText('Check console for details.', viewW() / 2, H / 2 + 30);
}

function _drawBootingScreen() {
  clear(ctx, viewW(), H, C.BG);
  ctx.fillStyle = '#7ab4ff';
  ctx.font      = 'bold 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('LOADING\u2026', viewW() / 2, H / 2);
}

async function _bootAsync() {
  _drawBootingScreen();
  _TEST_LEVEL = _tryLoadTestLevel();
  // AKI 27 review-only Level 1 draft. A named allowlist avoids fetching arbitrary
  // level paths; normal progression and levels.json remain untouched.
  const draftParam = new URLSearchParams(window.location.search).get('level');
  if (!_TEST_LEVEL && _DEV_MODE && draftParam === 'level1_vertical') {
    _TEST_LEVEL = await _loadJsonLevel('src_scroll/levels/level1_vertical.json', 'NEON RISE — VERTICAL DRAFT', 1);
    logLevelSource('[game] AKI 27 DRAFT', 'src_scroll/levels/level1_vertical.json', _TEST_LEVEL);
  }
  // MIOR District level (12-27): built from Chief's mockups, reviewable on Pages via
  // ?level=level1_mior. Not DEV-gated and not in levels.json, so progression is untouched.
  if (!_TEST_LEVEL && draftParam === 'level1_mior') {
    _TEST_LEVEL = await _loadJsonLevel('src_scroll/levels/level1_mior.json', 'MIOR DISTRICT', 1);
    logLevelSource('[game] MIOR DISTRICT', 'src_scroll/levels/level1_mior.json', _TEST_LEVEL);
  }
  if (!_TEST_LEVEL && new URLSearchParams(window.location.search).get('fixture') === 'hero-mechanics') {
    _TEST_LEVEL = await _loadJsonLevel('assets/fixtures/hero-mechanics.json', 'HERO MECHANICS QA', 0);
    logLevelSource('[game] HERO MECHANICS FIXTURE', 'assets/fixtures/hero-mechanics.json', _TEST_LEVEL);
  }
  if (_TEST_LEVEL) {
    LEVEL_DEFS = [_TEST_LEVEL];
    _showLevelSourceBadge('test', draftParam === 'level1_vertical' && _DEV_MODE
      ? 'DEV \u00b7 AKI 27 VERTICAL DRAFT \u2014 not in levels.json'
      : draftParam === 'level1_mior' ? 'MIOR DISTRICT \u2014 new level from the mockups'
      : 'BUILDER TEST PREVIEW \u2014 unsaved editor level');
  } else {
    // ORDER 005: load ALL committed levels in Git-tracked manifest order.
    // Progression (level complete → advanceLevel) walks this same order.
    const ordered = await _loadOrderedLevels();
    if (!ordered.length) {
      console.error('[game] FATAL: no committed levels could be loaded');
      _drawFatalLevelLoadError('no committed level JSON found');
      return; // do NOT start the loop with nothing to play.
    }
    LEVEL_DEFS = ordered.map(e => e.def);

    // Honor ?level=N on the published (Pages) build so sharing a deep link
    // actually starts on the requested level instead of always NEON RISE.
    // Rotate LEVEL_DEFS so loadLevel(0) starts at the right place and
    // [ ] / advanceLevel progression continues from there.
    const _lvlParam = parseInt(new URLSearchParams(window.location.search).get('level') || '0', 10);
    if (_lvlParam >= 1) {
      const _lvlIdx = ordered.findIndex(e => e.num === _lvlParam);
      if (_lvlIdx > 0) {
        LEVEL_DEFS = [...ordered.slice(_lvlIdx), ...ordered.slice(0, _lvlIdx)].map(e => e.def);
      }
    }

    const first = (_lvlParam >= 1 && ordered.find(e => e.num === _lvlParam)) || ordered[0];
    logLevelSource('[game] NORMAL GAME',
      'src_scroll/levels (committed JSON \u00b7 manifest order \u00b7 ' + ordered.length + ' level(s))', first.def);
    _showLevelSourceBadge('committed',
      'COMMITTED \u00b7 ' + (first.def.name || 'LEVEL ' + first.num)
      + ' \u00b7 ' + ordered.length + ' level(s) in manifest order');
  }

  // ── Parallax background: DATA-DRIVEN, never implicit ──────────────────
  // PARITY BUGFIX (Chief §3): bgInit() used to be called whenever we were
  // NOT in test mode. background.js builds a large procedural DOM city
  // (sky / far / mid / near silhouettes, rain, lightning) and inserts it
  // behind the canvas. Result: the normal game rendered a neon city behind
  // Level 1 while Builder TEST rendered none — identical level JSON, wildly
  // different picture. That is the "old Level 1 with the city background".
  //
  // The city is NOT part of any level's authored data, so it must not appear
  // implicitly. It is now opt-in per level via the JSON `background` field.
  // Level 1 does not set it, so neither boot path shows a city. background.js
  // itself is untouched and stays available for levels that ask for it.
  // Dev mode: discover all levels, update badge with dev context
  if (_DEV_MODE && !_TEST_LEVEL) {
    await _discoverDevLevels();
    const _devParams = new URLSearchParams(window.location.search);
    const _startN    = parseInt(_devParams.get('level') || '0', 10);
    if (_DEV_LEVELS.length) {
      const startEntry = _startN
        ? (_DEV_LEVELS.find(e => e.num === _startN) || _DEV_LEVELS[0])
        : _DEV_LEVELS[0];
      _devIdx = Math.max(0, _DEV_LEVELS.indexOf(startEntry));
      LEVEL_DEFS = [_DEV_LEVELS[_devIdx].def];
      const old = document.getElementById('level-source-badge');
      if (old) old.remove();
      const _de = _DEV_LEVELS[_devIdx];
      _showLevelSourceBadge('committed',
        'DEV \u00b7 LEVEL ' + _de.num + ' (' + (_devIdx + 1) + '/' + _DEV_LEVELS.length + ') [COMMITTED \u00b7 MANIFEST ORDER]'
        + '\n[ prev   ] next  \u2014 ?level=N to jump');
    }
  }

  // Decoration animation data comes from assets/ASSET_MANIFEST.json and must be
  // resolved BEFORE any Level is constructed, because the Level constructor is where a
  // decoration decides whether it has frames. Awaited, but failure-tolerant: if the
  // manifest cannot be read, deco-anim logs and every decoration stays static, which is
  // exactly the behaviour that shipped before animation existed.
  await loadDecoAnimations();

  const bgKind = LEVEL_DEFS[0] && LEVEL_DEFS[0].background;
  if (bgKind) {
    const _bgW = ((LEVEL_DEFS[0] && LEVEL_DEFS[0].cols) || 100) * 32;
    // AKI_18: per-layer vertical offsets travel with the level JSON
    // (backgroundOffsets, optional) so Builder/TEST/normal game all agree.
    bgInit(_bgW, LEVEL_DEFS[0].backgroundOffsets, LEVEL_DEFS[0].backgroundLayersHidden, bgKind);
    console.info(`[game] parallax background ENABLED by level data (background="${bgKind}")`);
  } else {
    console.info('[game] parallax background OFF — level JSON declares no "background" field');
  }
  _bgEnabled = !!bgKind;

  if (_TEST_LEVEL) startGame();       // auto-start in TEST so Chief lands in-level
  requestAnimationFrame(loop);
}

_bootAsync();
