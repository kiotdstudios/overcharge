// main.js — editor bootstrap. Wires DOM to state/renderer/tools/assets modules.

import {
  state, subscribe, notify,
  loadManifest, loadLevel, preloadManifestImages,
  setTool, setShowGrid, resetZoom, zoomCamera,
  setGuardsOn, setMagneticSnap, setSnapOverride,
  screenToWorld, levelRows, TILE_SIZE, tileIsSolid, tileSupportsStanding,
  snapPoint, effectiveSnap,
  getTile, tileAssetIdFor,
  manifestItemById,
  setLevelBackground, currentLevelBackground, setLevelAbility,
  BG_OFFSET_LAYERS, currentBackgroundOffsets, currentBackgroundLayersHidden,
  DEFAULT_SECTION_ROWS, DEFAULT_SECTION_COLS, MAX_LEVEL_ROWS,
} from './state.js';
import { render } from './renderer.js';
import { tileUnderMouse } from './tools.js';
import { mountAssetBrowser } from './assets.js';
import { TOOLS, middleMousePan, wheelZoom } from './tools.js';
import * as History from './history.js';
import * as Clipboard from './clipboard.js';
import * as Selection from './selection.js';
import * as Persistence from './persistence.js';
import * as Generator   from './generator.js';
import * as Actions     from './actions.js';
import { levelChecksum, logLevelSource } from '../src_scroll/levelsig.js';
// AKI_26 1.7: the ladder's climbable volume is keyed off this exact src
// string in src_scroll/level.js, so the Builder's "is this climbable?"
// badge can never drift from what the runtime actually treats as a ladder.
import { CLIMBABLE_LADDER_SRC } from '../src_scroll/level.js';
// AKI 27 Task 3 — namespace import, NOT a named one, on purpose: CHARGE_TABLE
// is CODEX 02 task 4 and is not in constants.js yet, and a named import of a
// missing export is a link-time error that would take the whole Builder down
// (see _dev/module_parse.mjs). Namespace access means defaultChargeFor() picks
// the shared table up the moment Codex exports it, with no edit here.
import { defaultChargeFor } from './charge-defaults.js';
import { BUILD } from './buildinfo.js';
import * as SnapUI from './snapshotui.js';
import { mountWorkspace } from './workspace.js';
import { facadeAction } from './facade.js';
import { validateLevelShape } from './level-shape.js';
import { sourceFields, enemyFields } from './inspector-fields.js';
import { enforcerSpawnObject } from './enforcer-geometry.js';
import { eliteSpawnObject } from './elite-geometry.js';
import { isMiorEditorType, miorSpawnObject } from './mior-geometry.js';
import * as PlatformPath from './platform-path.js';

mountWorkspace();
document.getElementById('btn-landable-facade')?.addEventListener('click', () => {
  if (!state.level) return;
  const cells = Selection.selectedTiles().map(cell => {
    const value = state.level.tiles[cell.row * state.level.cols + cell.col];
    const asset = state.manifest?.items?.find(item => item.id === tileAssetIdFor(value));
    return { ...cell, path: asset?.path };
  });
  const action = facadeAction(state.level, cells, notify);
  if (action) History.apply(action);
});

// Default level to load on first boot. After that, the dropdown drives switching.
// AKI 27 review-only draft: opt in explicitly; never list it in levels.json.
const DRAFT_LEVEL_URL = 'src_scroll/levels/level1_vertical.json';
const _draftRequested = new URLSearchParams(window.location.search).get('level') === 'level1_vertical';
const DEFAULT_LEVEL_URL = _draftRequested ? DRAFT_LEVEL_URL : 'src_scroll/levels/level1.json';

// ── DOM refs ─────────────────────────────────────────────────────────────
const canvas   = document.getElementById('editor-canvas');
const ctx      = canvas.getContext('2d');
const sidebar  = document.getElementById('asset-browser');
const toolBtns = document.querySelectorAll('[data-tool]');
const zoomInBtn  = document.getElementById('zoom-in');
const zoomOutBtn = document.getElementById('zoom-out');
const zoomResetBtn = document.getElementById('zoom-reset');
const gridToggle = document.getElementById('grid-toggle');
const levelInfo  = document.getElementById('level-info');
const levelSelect  = document.getElementById('level-select');
const btnNew       = document.getElementById('btn-new');
const btnDuplicate = document.getElementById('btn-duplicate');
const btnSave      = document.getElementById('btn-save');
const btnPlay      = document.getElementById('btn-play');
const btnTest      = document.getElementById('btn-test');
const btnUndo      = document.getElementById('btn-undo');
const btnRedo      = document.getElementById('btn-redo');
const saveFlash    = document.getElementById('save-flash');
const btnChooseFolder  = document.getElementById('btn-choose-folder');
const saveFolderName   = document.getElementById('save-folder-name');
const editorRoot     = document.getElementById('editor-root');
const btnInspHide    = document.getElementById('btn-inspector-hide');
const inspShowTab    = document.getElementById('inspector-show-tab');
const guardsToggle   = document.getElementById('guards-toggle');
const magneticToggle = document.getElementById('magnetic-toggle');
const snapSelect     = document.getElementById('snap-select');
const tpBgSelect       = document.getElementById('tp-bg-select');
const tpBgImg          = document.getElementById('tp-bg-img');
const tpBgDesc         = document.getElementById('tp-bg-desc');
const btnLayerFront    = document.getElementById('btn-layer-front');
const btnLayerForward  = document.getElementById('btn-layer-forward');
const btnLayerBackward = document.getElementById('btn-layer-backward');
const btnLayerBack     = document.getElementById('btn-layer-back');
const btnRotate        = document.getElementById('btn-rotate');
const btnFlip          = document.getElementById('btn-flip');

// ── Inspector collapse ────────────────────────────────────────────────────
// UI-only layout toggle. Selection/state is untouched — CSS just hides the
// panel and expands the main grid column. Persists across the session via
// sessionStorage (cleared when the tab closes; spec allows session-only).
const INSP_KEY = 'overcharge.editor.inspectorCollapsed';
function setInspectorCollapsed(collapsed) {
  if (!editorRoot) return;
  editorRoot.classList.toggle('inspector-collapsed', collapsed);
  try { sessionStorage.setItem(INSP_KEY, collapsed ? '1' : '0'); } catch {}
  // Grid column change doesn't fire a window resize event — force canvas
  // to re-measure so pan/zoom hit-testing stays accurate.
  fitCanvas();
  // Trigger a redraw
  import('./state.js').then(m => m.notify());
}
function toggleInspector() {
  setInspectorCollapsed(!editorRoot.classList.contains('inspector-collapsed'));
}
btnInspHide?.addEventListener('click', () => setInspectorCollapsed(true));
inspShowTab?.addEventListener('click', () => setInspectorCollapsed(false));

// Redraw flag — hoisted here so the ResizeObserver below can reference it
// without hitting a TDZ. Actual redraw loop wiring lives further down.
let needsRedraw = true;

// -- A6: Divergence tracking -------------------------------------------
// Store the committed level at load time so content comparisons work
// regardless of state.dirty (which only tracks edits this session).
// Recovery restores and any non-loadLevel() path show up correctly here.
let _committedLevel = null;
let _committedChecksum = null;

function _captureCommittedBaseline(level) {
  if (!level) { _committedLevel = null; _committedChecksum = null; return; }
  try {
    _committedLevel    = JSON.parse(JSON.stringify(level));
    _committedChecksum = levelChecksum(level);
  } catch { _committedLevel = null; _committedChecksum = null; }
}

// Human-readable game-terms diff: '2 gates -> 1, 30 decorations -> 2'.
function _gameDiff(committed, current) {
  if (!committed || !current) return null;
  var fields = [
    ['gates', 'gate'], ['decorations', 'decoration'],
    ['switches', 'switch'], ['enemies', 'enemy'], ['checkpoints', 'checkpoint'],
    ['chests', 'chest'], ['npcs', 'npc'],
  ];
  var parts = [];
  for (var _fi = 0; _fi < fields.length; _fi++) {
    var key = fields[_fi][0]; var label = fields[_fi][1];
    var a = (committed[key] || []).length;
    var b = (current[key] || []).length;
    if (a !== b) parts.push(a + ' ' + label + (a !== 1 ? 's' : '') + ' -> ' + b);
  }
  return parts.length ? parts.join(', ') : null;
}

// Returns switches whose linkedId does not match any gate in the level.
function _danglingLinks(level) {
  if (!level) return [];
  var gateIds = new Set((level.gates || []).map(function(g) { return g.id; }).filter(Boolean));
  return (level.switches || []).filter(function(sw) { return sw.linkedId && !gateIds.has(sw.linkedId); });
}

// Shared reload-from-git: REVERT button + inline parity button both call this.
// Includes game-terms diff in confirm so Chief sees exactly what is discarded.
async function _doReloadFromGit() {
  var num = state.level && state.level.number != null ? state.level.number : null;
  if (num == null) return;
  var diff = (_committedLevel && state.level) ? _gameDiff(_committedLevel, state.level) : null;
  var diffLine = diff ? ('\n\nThis will discard: ' + diff + '.') : '';
  var msg = 'Reload level ' + num + ' from the committed Git JSON (src_scroll/levels/level' + num + '.json), '
            + 'discarding any unsaved editor changes?' + diffLine + '\n\nSnapshots in history are NOT affected.';
  if (!window.confirm(msg)) return;
  state.dirty = false;
  var committed = (state.availableLevels || []).find(function(l) { return l.source !== 'dir' && l.number === num; });
  var ok = await Persistence.switchToLevel(committed || ('src_scroll/levels/level' + num + '.json'));
  if (ok && state.level) _captureCommittedBaseline(state.level);
  state.availableLevels = await Persistence.discoverLevels();
  refreshLevelSelect();
  showSaveFlash({ ok: ok, message: ok ? ('Reloaded level ' + num + ' from Git.') : ('Could not load level ' + num + ' from Git.') });
}
// Match canvas backing-store size to its current CSS box. Called on window
// resize, inspector-collapse toggle, and by a ResizeObserver so any future
// layout change auto-syncs — preventing CSS-vs-backing coordinate skew.
// Uses Math.round (not floor) so the backing is one pixel closer to CSS
// when the box has a fractional width.
function fitCanvas() {
  const r = canvas.getBoundingClientRect();
  canvas.width  = Math.max(100, Math.round(r.width));
  canvas.height = Math.max(100, Math.round(r.height));
}
window.addEventListener('resize', fitCanvas);

// ResizeObserver ensures fitCanvas fires on ANY layout change — grid template
// toggle, devtools open/close, sidebar drag (future) — not just window resize.
// Note: canvasCoords in tools.js also scales CSS→backing dynamically, so even
// if fitCanvas hasn't run yet, clicks still map correctly.
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => { fitCanvas(); needsRedraw = true; });
  ro.observe(canvas);
}

// ── Tool button wiring ────────────────────────────────────────────────────
toolBtns.forEach(btn => btn.addEventListener('click', () => setTool(btn.dataset.tool)));

// Zoom buttons
zoomInBtn ?.addEventListener('click', () => zoomCamera(1.25, canvas.width/2, canvas.height/2));
zoomOutBtn?.addEventListener('click', () => zoomCamera(1/1.25, canvas.width/2, canvas.height/2));
zoomResetBtn?.addEventListener('click', () => resetZoom());
gridToggle?.addEventListener('change', () => setShowGrid(gridToggle.checked));
guardsToggle?.addEventListener('change', () => setGuardsOn(guardsToggle.checked));
magneticToggle?.addEventListener('change', () => setMagneticSnap(magneticToggle.checked));
snapSelect?.addEventListener('change', (e) => {
  const v = e.target.value;
  setSnapOverride(v === 'auto' ? 'auto' : Number(v));
});

// ── Layer ordering wiring ─────────────────────────────────────────────────
// Operates on the current decoration selection. Bring/Send are undoable via
// Actions.reorderDecorations. No-ops silently when nothing selected.
function _applyLayerOp(op) {
  const decs = Selection.selectedDecorations();
  if (decs.length === 0) return;
  const a = Actions.reorderDecorations(decs, op);
  if (a) History.apply(a);
}
btnLayerFront   ?.addEventListener('click', () => _applyLayerOp('bring-to-front'));
btnLayerForward ?.addEventListener('click', () => _applyLayerOp('bring-forward'));
btnLayerBackward?.addEventListener('click', () => _applyLayerOp('send-backward'));
btnLayerBack    ?.addEventListener('click', () => _applyLayerOp('send-to-back'));
function _setSelectedTileLayer(layer) {
  const action = Actions.setDecorationTileLayer(Selection.selectedDecorations(), layer);
  if (action) History.apply(action);
}
document.getElementById('btn-behind-tiles')?.addEventListener('click', () => _setSelectedTileLayer('back'));
document.getElementById('btn-above-tiles')?.addEventListener('click', () => _setSelectedTileLayer('front'));

// ── Rotate wiring ─────────────────────────────────────────────────────────
// Rotates the currently-selected tiles AND decorations by ±90°. Gameplay
// markers (spawn/source/gate/switch/checkpoint/enemy) have no rotation
// semantic yet and are ignored. Tiles + decorations rotate as two adjacent
// undo entries — Ctrl+Z once reverts decorations, twice reverts tiles.
function _applyRotate(delta) {
  const decs  = Selection.selectedDecorations();
  const cells = Selection.selectedTiles();
  let applied = false;
  if (decs.length > 0) {
    const a = Actions.rotateDecorations(decs, delta);
    if (a) { History.apply(a); applied = true; }
  }
  if (cells.length > 0) {
    const a = Actions.rotateTiles(cells, delta);
    if (a) { History.apply(a); applied = true; }
  }
  if (!applied) console.info('[editor] rotate — nothing rotatable in selection');
}
btnRotate?.addEventListener('click', () => _applyRotate(90));

// Chief 2026-09-26: flip button beside rotate. Mirrors horizontally. Deliberately mirrors
// BOTH tiles and decorations, because Rot does both and a Flip that ignored a selected prop
// would read as broken.
function _applyFlip() {
  const decs  = Selection.selectedDecorations();
  const cells = Selection.selectedTiles();
  const npcs  = Selection.selectedNpcs();
  let applied = false;
  if (decs.length > 0) {
    const a = Actions.flipDecorations(decs);
    if (a) { History.apply(a); applied = true; }
  }
  if (cells.length > 0) {
    const a = Actions.flipTiles(cells);
    if (a) { History.apply(a); applied = true; }
  }
  if (npcs.length > 0) {
    // NPCs mirror via the SAME facing field renderer.js and src_scroll/npc.js
    // already read ('left'/'right') — no separate flipX flag needed. The
    // Character tab's facing <select> edits this exact field, so Flip and
    // that dropdown always agree. No History entry (facing edits elsewhere
    // in the inspector are also undo-exempt, same precedent).
    for (const npc of npcs) npc.facing = (npc.facing === 'left') ? 'right' : 'left';
    state.dirty = true;
    notify();
    applied = true;
  }
  if (!applied) console.info('[editor] flip — nothing flippable in selection');
}
btnFlip?.addEventListener('click', () => _applyFlip());

// ── Arrow-key nudge ───────────────────────────────────────────────────────
// Moves every selected object (decorations + gameplay markers + playerStart —
// anything selectedRefs() returns) by one step per press. Plain arrow = 1px
// fine control; Shift+arrow = TILE_SIZE (32px), matching the gameplay snap
// grid so a nudge can re-align something that drifted off-grid. Multiple
// selected objects move together as one undo entry via makeComposite, same
// pattern as the mouse-drag move commit in tools.js.
function _applyNudge(dx, dy) {
  const refs = Selection.selectedRefs();
  if (refs.length === 0) return false;
  const actions = [];
  for (const { ref } of refs) {
    const a = Actions.moveObject(ref, dx, dy);
    if (a) actions.push(a);
  }
  if (actions.length === 0) return false;
  History.apply(actions.length === 1 ? actions[0] : History.makeComposite(actions, 'nudge'));
  return true;
}

// ── Level workflow wiring ─────────────────────────────────────────────────
function syncDirtyAfterHistory() {
  if (!_committedChecksum || !state.level || _isLocalOnly()) return;
  try {
    if (levelChecksum(state.level) === _committedChecksum) {
      state.dirty = false;
      notify();
    }
  } catch {}
}
function undoLevelEdit() { if (History.undo()) syncDirtyAfterHistory(); }
function redoLevelEdit() { if (History.redo()) syncDirtyAfterHistory(); }
btnUndo?.addEventListener('click', undoLevelEdit);
btnRedo?.addEventListener('click', redoLevelEdit);

// (FIX ALL grammar button removed — Chief ruling 2026-09-19: rule deleted)
btnNew?.addEventListener('click', async () => {
  await SnapUI.autoSnapshot(SnapUI.REASON.BEFORE_NEW);
  await Persistence.newLevel();
});
btnDuplicate?.addEventListener('click', async () => {
  await SnapUI.autoSnapshot(SnapUI.REASON.BEFORE_REPLACE);
  await Persistence.duplicateLevel();
});

// -- Verticality: ADD SECTION ABOVE / RIGHT (docs/archive/orders/AKI_NEXT_TASK_VERTICALITY.md) --
// ABOVE-only per Chief's ruling: floor stays the death plane at the bottom.
// Each click is exactly one undoable action. Inputs default to the section
// size constants (one screen) and are clamped to >=1 before use.
const sectionRowsInput  = document.getElementById('section-rows-input');
const sectionColsInput  = document.getElementById('section-cols-input');
const sectionExpandStatus = document.getElementById('section-expand-status');
const btnAddSectionAbove = document.getElementById('btn-add-section-above');
const btnAddSectionRight = document.getElementById('btn-add-section-right');
const btnRemoveSectionAbove = document.getElementById('btn-remove-section-above');
const btnRemoveSectionRight = document.getElementById('btn-remove-section-right');
if (sectionRowsInput) sectionRowsInput.value = String(DEFAULT_SECTION_ROWS);
if (sectionColsInput) sectionColsInput.value = String(DEFAULT_SECTION_COLS);

function _sectionAmount(input, fallback) {
  const n = Math.floor(Number(input?.value));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
btnAddSectionAbove?.addEventListener('click', () => {
  const L = state.level;
  if (!L) return;
  const addedRows = _sectionAmount(sectionRowsInput, DEFAULT_SECTION_ROWS);
  const curRows = levelRows();
  const action = Actions.addSectionAbove(L, addedRows);
  if (!action) {
    if (sectionExpandStatus) sectionExpandStatus.textContent =
      `Rejected: ${curRows + addedRows} rows exceeds cap of ${MAX_LEVEL_ROWS}.`;
    return;
  }
  History.apply(action);
  if (sectionExpandStatus) sectionExpandStatus.textContent =
    `Added ${addedRows} rows above -- now ${levelRows()} rows x ${L.cols} cols. Move spawn manually if needed.`;
});
btnAddSectionRight?.addEventListener('click', () => {
  const L = state.level;
  if (!L) return;
  const addedCols = _sectionAmount(sectionColsInput, DEFAULT_SECTION_COLS);
  const action = Actions.addSectionRight(L, addedCols);
  if (!action) return;
  History.apply(action);
  if (sectionExpandStatus) sectionExpandStatus.textContent =
    `Added ${addedCols} cols right -- now ${levelRows()} rows x ${L.cols} cols.`;
});
btnRemoveSectionAbove?.addEventListener('click', () => {
  const L = state.level;
  if (!L) return;
  const rows = _sectionAmount(sectionRowsInput, DEFAULT_SECTION_ROWS);
  const issue = Actions.removeSectionAboveIssue(L, rows);
  if (issue) {
    if (sectionExpandStatus) sectionExpandStatus.textContent = `Not removed: ${issue}`;
    return;
  }
  History.apply(Actions.removeSectionAbove(L, rows));
  if (sectionExpandStatus) sectionExpandStatus.textContent =
    `Removed ${rows} empty rows from top -- now ${levelRows()} rows x ${L.cols} cols. Undo restores them.`;
});
btnRemoveSectionRight?.addEventListener('click', () => {
  const L = state.level;
  if (!L) return;
  const cols = _sectionAmount(sectionColsInput, DEFAULT_SECTION_COLS);
  const issue = Actions.removeSectionRightIssue(L, cols);
  if (issue) {
    if (sectionExpandStatus) sectionExpandStatus.textContent = `Not removed: ${issue}`;
    return;
  }
  History.apply(Actions.removeSectionRight(L, cols));
  if (sectionExpandStatus) sectionExpandStatus.textContent =
    `Removed ${cols} empty columns from right -- now ${levelRows()} rows x ${L.cols} cols. Undo restores them.`;
});

// ── Test Level ────────────────────────────────────────────────────────────
// Hand the current in-memory level to the game runtime for a playable
// preview. Serializes state.level to localStorage under a known key, then
// opens index.html?test=1 in a new tab. The game (src_scroll/main.js)
// detects the query param and loads the level def from localStorage instead
// of the compiled-in LEVEL1. No disk save required — perfect for iterating.
const TEST_LEVEL_KEY = 'overcharge.testLevel';
btnTest?.addEventListener('click', () => {
  if (!state.level) return;
  try {
    localStorage.setItem(TEST_LEVEL_KEY, JSON.stringify(state.level));
  } catch (err) {
    console.error('[editor] Could not stash test level:', err);
    return;
  }
  // Parity trace: log the EXACT payload the game is about to read back, with
  // the same shared checksum the runtime prints. Chief can diff at a glance.
  logLevelSource('[editor] TEST HANDOFF',
    state.dirty
      ? `localStorage['${TEST_LEVEL_KEY}']  (LOCAL UNSAVED editor state — NOT the committed JSON)`
      : `localStorage['${TEST_LEVEL_KEY}']  (clean — identical to committed ${state.levelPath || 'JSON'})`,
    state.level);
  // Cache-busting param so any code changes I ship land immediately.
  const url = 'index.html?test=1&t=' + Date.now();
  window.open(url, '_blank', 'noopener');
});

// ── ▶ PLAY: open game in dev mode (plays local save if present) ─────────
btnPlay?.addEventListener('click', () => {
  window.open('index.html?dev=1&t=' + Date.now(), '_blank', 'noopener');
});

// ── Generator modal wiring ────────────────────────────────────────────────
const genDialog     = document.getElementById('gen-dialog');
const btnGenerate   = document.getElementById('btn-generate');
const genStyle      = document.getElementById('gen-style');
const genLength     = document.getElementById('gen-length');
const genComplexity = document.getElementById('gen-complexity');
const genProps      = document.getElementById('gen-props');
const genElectrical = document.getElementById('gen-electrical');
const genCheckpoint = document.getElementById('gen-checkpoint');
const genEnemies    = document.getElementById('gen-enemies');
const genSeedInput  = document.getElementById('gen-seed');
const genSeedCopy   = document.getElementById('gen-seed-copy');
const genCancel     = document.getElementById('gen-cancel');
const genClose      = document.getElementById('gen-close');
const genGo         = document.getElementById('gen-go');
const genRegenerate = document.getElementById('gen-regenerate');
const genStatus     = document.getElementById('gen-status');

function collectGenOpts() {
  const seedStr = (genSeedInput?.value || '').trim();
  const seedNum = seedStr ? parseInt(seedStr, 10) : null;
  return {
    style:      genStyle?.value      || 'Balanced',
    length:     genLength?.value     || 'Medium',
    complexity: genComplexity?.value || 'Moderate',
    props:      !!genProps?.checked,
    electrical: !!genElectrical?.checked,
    checkpoint: !!genCheckpoint?.checked,
    enemies:    !!genEnemies?.checked,
    seed:       (Number.isFinite(seedNum) && seedNum > 0) ? seedNum : null,
  };
}
async function runGeneration(opts) {
  try {
    const result = Generator.generateLevel(opts);
    // Close the generator dialog BEFORE the persistence layer may open the
    // confirm-discard dialog. Two <dialog>.showModal() calls stacked without
    // closing the first throws InvalidStateError in most browsers.
    const wasOpen = genDialog && genDialog.open;
    if (wasOpen) try { genDialog.close(); } catch {}
    await SnapUI.autoSnapshot(SnapUI.REASON.BEFORE_GENERATE);
    const ok = await Persistence.loadInMemoryLevel(result.level, {
      confirmMessage: 'Discard unsaved changes and load a generated level?',
    });
    // Reopen the generator dialog so Chief can immediately regenerate or copy the seed.
    if (wasOpen && genDialog && !genDialog.open) try { genDialog.showModal(); } catch {}
    if (ok) {
      // Reflect seed back into the input so Chief can copy or regenerate deterministically.
      if (genSeedInput) genSeedInput.value = String(result.seed);
      genStatus.textContent = `✓ ${result.name} · seed ${result.seed} · ${result.retries} internal retries`;
    } else if (genStatus) {
      genStatus.textContent = 'Cancelled — no changes.';
    }
  } catch (err) {
    console.error('[generator]', err);
    if (genStatus) genStatus.textContent = `✗ ${err.message}`;
  }
}
btnGenerate?.addEventListener('click', () => {
  if (!genDialog) return;
  if (genStatus) genStatus.textContent = '';
  genDialog.showModal();
});
genCancel?.addEventListener('click', () => genDialog.close());
genClose ?.addEventListener('click', () => genDialog.close());
genGo?.addEventListener('click', async () => {
  await runGeneration(collectGenOpts());
});
genRegenerate?.addEventListener('click', async () => {
  // Regenerate = ignore any manually entered seed, use fresh random seed.
  if (genSeedInput) genSeedInput.value = '';
  await runGeneration(collectGenOpts());
});
genSeedCopy?.addEventListener('click', async () => {
  const v = genSeedInput?.value || '';
  if (!v) return;
  try { await navigator.clipboard.writeText(v); genStatus.textContent = `Copied seed ${v}`; }
  catch { genStatus.textContent = `Seed: ${v} (clipboard unavailable)`; }
});
// Chief: Ctrl+S used to call Persistence.saveCurrentLevel() directly, a
// completely different path from the SAVE button — it never even checked
// for a GitHub token, so a remote collaborator with a token set (the
// cross-machine Builder->GitHub workflow) who reflexively hit Ctrl+S got a
// silent local-only blob download instead of a real publish, with nothing
// in the UI explaining why the keyboard shortcut behaved differently from
// the button right next to it. Both now funnel through this one function,
// so Ctrl+S and clicking SAVE are always exactly the same operation.
async function performSave() {
  const ghStatus = document.getElementById('gh-pub-status');

  // If a GitHub token is set, push directly to GitHub — no local folder needed.
  // This is the cross-machine workflow: edit on any device, SAVE publishes live.
  if (Persistence.getGitHubPat() && state.level?.number != null) {
    // Serialize: a double-click or a second SAVE firing mid-flight must not
    // race two PUTs against the same file. Disable the button for the whole
    // request, always re-enable in finally (AKI_SAVE_409_HANDOFF item 3).
    if (Persistence.isPublishing()) return;
    if (btnSave) btnSave.disabled = true;
    if (ghStatus) { ghStatus.style.display = ''; ghStatus.style.color = '#8aaabb'; ghStatus.textContent = '↑ pushing to GitHub…'; }
    const wasDirty = state.dirty;
    const json = JSON.stringify(state.level, null, 2);
    let gr;
    try {
      gr = await Persistence.pushLevelToGitHub(json, state.level.number);
    } finally {
      if (btnSave) btnSave.disabled = false;
    }
    if (ghStatus) {
      ghStatus.style.color = gr.ok ? '#44ff88' : '#ff5566';
      ghStatus.textContent = gr.message;
      // Keep the result until another SAVE replaces it; Chief needs time to copy.
    }
    if (gr.ok) {
      // Only clear dirty if nothing changed the level while the save was in
      // flight — an edit made mid-save must not be silently marked clean.
      const stillMatches = JSON.stringify(state.level, null, 2) === json;
      state.dirty = stillMatches ? false : wasDirty;
      if (stillMatches) await SnapUI.snapshotOnSaveIfChanged();
      showSaveFlash({ ok: true, message: 'Saved + pushed to GitHub Pages' });
    } else {
      // 409 conflict or any other failure: never clear dirty, never overwrite
      // silently. Local edits are preserved exactly as they were.
      state.dirty = wasDirty;
      showSaveFlash({ ok: false, message: gr.message });
    }
    _updateFolderDisplay();
    return;
  }

  // No token — fall back to local folder save.
  const r = await Persistence.saveCurrentLevel();
  if (r && r.ok) await SnapUI.snapshotOnSaveIfChanged();
  showSaveFlash(r);
  if (r.ok) {
    try { state.availableLevels = await Persistence.discoverLevels(); refreshLevelSelect(); } catch {}
  }
  _updateFolderDisplay();
}
btnSave?.addEventListener('click', performSave);
// ── COMMIT & PUSH TO GITHUB ────────────────────────────────────────────────
// HONEST SCOPE (Order 005 doctrine: never fake success). The Builder is a static
// page — it CANNOT run git. So this button does the part it genuinely can, then
// hands over the exact command instead of pretending to have published:
//   1. SAVE the level into the Git folder with read-back verification. Pushing
//      without saving first would publish stale bytes, so a failed save aborts.
//   2. Copy the commit+push one-liner to the clipboard and show it.
// It never reports "pushed". The wording says what actually happened.
const btnCommitPush = document.getElementById('btn-commit-push');
const commitPushOut = document.getElementById('commit-push-out');
btnCommitPush?.addEventListener('click', async () => {
  const num  = state.level?.number;
  const name = state.level?.name || 'level';

  // A8: Pre-flight 1 — no save folder means publish will find nothing.
  // Chief hit this exact case: PUBLISH ran, found nothing, he then moved a
  // generator — having received false confirmation that the publish worked.
  // A8 + A14.3: check PERMISSION, not just that a folder name is cached. A stale
  // handle keeps its name after a browser restart (and always in incognito), so
  // the old name-only check passed while every write went nowhere.
  const _folderState = await Persistence.saveFolderReady();
  if (_folderState !== 'granted') {
    if (commitPushOut) {
      commitPushOut.style.display = 'block';
      commitPushOut.style.color   = '#ff8888';
      commitPushOut.textContent = _folderState === 'none'
        ? 'NO FOLDER SET — nothing was saved and nothing will publish.\n\n' +
          'Click \u{1F4C1} FOLDER and pick:\n' +
          '  Documents\\GitHub\\overcharge\\src_scroll\\levels\n\n' +
          'It must be the "overcharge" clone, not overcharge-aki or overcharge-orcha.'
        : 'FOLDER PERMISSION LOST — your edits are in the editor ONLY.\n\n' +
          'Chrome drops write access on restart, and never grants it in an incognito ' +
          'window. Nothing has been written to disk, so there is nothing to publish.\n\n' +
          'Click \u{1F4C1} FOLDER, re-pick src_scroll/levels, and allow the prompt. ' +
          'Then SAVE, then publish.';
    }
    return;
  }

  // A8: Pre-flight 2 — nothing new since the last publish.
  // If the level checksum matches the committed baseline and there are no
  // unsaved edits, running the git command would produce an empty commit.
  const _a8Sum    = state.level ? levelChecksum(state.level) : null;
  const _a8Synced = !state.dirty && !_isLocalOnly()
                  && !!_committedChecksum && !!_a8Sum && _a8Sum === _committedChecksum;
  if (_a8Synced) {
    if (commitPushOut) {
      commitPushOut.style.display = 'block';
      commitPushOut.style.color   = '#8aaabb';
      commitPushOut.textContent   =
        'NOTHING TO PUBLISH \u2014 level ' + (num ?? '?') + ' (' + name + ') ' +
        'is already in sync with the committed JSON.\n\n' +
        'Make a change and SAVE first, then publish.';
    }
    return;
  }

  // A8: Capture the game-terms diff NOW (before save), so we can report
  // what was actually committed in human terms ("1 source moved", etc.).
  const _a8Diff = (_committedLevel && state.level)
    ? _gameDiff(_committedLevel, state.level)
    : null;

  // Step 1 — a verified save. No save, no publish.
  const r = await Persistence.saveCurrentLevel();
  if (r && r.ok) await SnapUI.snapshotOnSaveIfChanged();
  showSaveFlash(r);
  _updateFolderDisplay();
  if (!r || !r.ok) {
    if (commitPushOut) {
      commitPushOut.style.display = 'block';
      commitPushOut.style.color   = '#ff8888';
      commitPushOut.textContent   =
        'NOT PUBLISHED — the save failed, so there is nothing new to commit.\n' +
        (r?.message || 'Set the FOLDER to your Git clone\'s src_scroll/levels and try again.');
    }
    return;
  }
  try { state.availableLevels = await Persistence.discoverLevels(); refreshLevelSelect(); } catch {}

  // Step 2 — hand over the command. Stages the whole levels folder so the
  // canonical level<N>.json AND levels.json all go together;
  // committing only one of them is how the manifest drifts from the files.
  const msg = `level${num ?? ''}: ${name} from Builder`;
  const cmd = [
    'cd "%USERPROFILE%\\Documents\\GitHub\\overcharge"',
    'git add src_scroll/levels',
    `git commit -m "${msg}"`,
    'git push origin agent/orcha-gameplay',
  ].join(' && ');

  let copied = false;
  try { await navigator.clipboard.writeText(cmd); copied = true; } catch { /* clipboard blocked */ }

  if (commitPushOut) {
    commitPushOut.style.display = 'block';
    commitPushOut.style.color   = '#8fb';
    commitPushOut.textContent   = '';

    // A8: state what will be published in game terms.
    if (_a8Diff) {
      const diffEl = document.createElement('div');
      diffEl.style.cssText = 'color:#ffcc44;font-family:monospace;font-size:11px;margin:0 0 6px';
      diffEl.textContent   = 'level' + (num ?? '') + ': ' + _a8Diff;
      commitPushOut.appendChild(diffEl);
    }

    const statusEl = document.createElement('div');
    statusEl.textContent = 'SAVED + VERIFIED — publishing…';
    commitPushOut.appendChild(statusEl);

    // A14.1: Recovery fallback — shown only when the auto-push did not land.
    // A web page cannot run git. This hands off to the registered Windows
    // protocol handler (overcharge://push → push_overcharge.bat).
    // Do NOT render this alongside the primary button — it looks like a second
    // required step. Appears only in FAILED / SAVED states.
    const _buildFallback = () => {
      const a = document.createElement('a');
      a.href        = 'overcharge://push';
      a.textContent = "didn't publish? click here";
      a.title       = 'Runs push_overcharge.bat via the overcharge:// protocol handler.';
      a.style.cssText = 'display:inline-block;margin:6px 0 2px;font-size:11px;color:#8fb;opacity:0.8;';
      commitPushOut.appendChild(a);
      const fb = document.createElement('div');
      fb.style.cssText = 'font-size:11px;opacity:0.65;white-space:pre-wrap;margin-top:3px';
      fb.textContent   = `Manual fallback:\n${cmd}\n` +
        (copied ? '(copied to your clipboard)' : '(clipboard blocked — select and copy the text above)');
      commitPushOut.appendChild(fb);
    };

    // Capture remote HEAD before the push so we can detect when the push lands.
    // Uses the public GitHub API — no auth needed for this repo.
    let _prePushSha = null;
    try {
      const _pr = await fetch(
        'https://api.github.com/repos/kiotdstudios/overcharge/branches/agent/orcha-gameplay',
        { headers: { Accept: 'application/vnd.github.v3+json' } }
      );
      if (_pr.ok) { _prePushSha = (await _pr.json()).commit.sha; }
    } catch { /* offline or rate-limited — proceed without polling */ }

    // Silently fire the protocol. The rewritten bat does pull --rebase + push
    // with no Y/N prompt (Kiro rewrote it). Fire-and-forget from the browser.
    let _protocolFired = false;
    try {
      const _autoLink = document.createElement('a');
      _autoLink.href = 'overcharge://push';
      _autoLink.style.display = 'none';
      document.body.appendChild(_autoLink);
      _autoLink.click();
      _autoLink.remove();
      _protocolFired = true;
    } catch { /* handler not installed */ }

    if (!_protocolFired) {
      // A14.2: SAVED — not published (protocol not installed / threw)
      commitPushOut.style.color = '#ffcc44';
      statusEl.textContent      = 'SAVED — not published';
      _buildFallback();
      return;
    }

    // A14.2: Poll GitHub API for up to 45 s to confirm the push landed.
    // When the SHA changes we have a real git commit hash — not an assumption.
    let _published = false;
    let _newSha    = null;
    if (_prePushSha) {
      for (let _i = 0; _i < 15; _i++) {
        await new Promise(_res => setTimeout(_res, 3000));
        try {
          const _pr = await fetch(
            'https://api.github.com/repos/kiotdstudios/overcharge/branches/agent/orcha-gameplay',
            { headers: { Accept: 'application/vnd.github.v3+json' } }
          );
          if (_pr.ok) {
            const _j = await _pr.json();
            if (_j.commit.sha && _j.commit.sha !== _prePushSha) {
              _published = true; _newSha = _j.commit.sha.slice(0, 7); break;
            }
          }
        } catch { /* transient — keep polling */ }
      }
    }

    // A14.2: Report final state — one of three, never assumed.
    commitPushOut.textContent = '';
    if (_a8Diff) {
      const diffEl = document.createElement('div');
      diffEl.style.cssText = 'color:#ffcc44;font-family:monospace;font-size:11px;margin:0 0 6px';
      diffEl.textContent   = 'level' + (num ?? '') + ': ' + _a8Diff;
      commitPushOut.appendChild(diffEl);
    }
    if (_published) {
      // A14.1: Fallback link is ABSENT on success.
      commitPushOut.style.color = '#8fb';
      const s = document.createElement('div');
      s.textContent = 'PUBLISHED ' + _newSha;
      commitPushOut.appendChild(s);
    } else if (_prePushSha) {
      // Protocol fired, polled 45 s, SHA never changed.
      commitPushOut.style.color = '#ff8888';
      const s = document.createElement('div');
      s.textContent = 'PUBLISH FAILED — remote SHA unchanged after 45s';
      commitPushOut.appendChild(s);
      _buildFallback();
    } else {
      // Protocol fired but GitHub API was unreachable — cannot confirm.
      commitPushOut.style.color = '#ffcc44';
      const s = document.createElement('div');
      s.textContent = 'SAVED — push fired (GitHub API unreachable, outcome unknown)';
      commitPushOut.appendChild(s);
      _buildFallback();
    }
  }
});

// ── GitHub token setup ───────────────────────────────────────────────────
// One-time: click 🔑 TOKEN, paste a GitHub PAT (repo scope), Enter.
// After that every SAVE also pushes level JSON to GitHub — visible on any
// device and on GitHub Pages within ~60 s.
const btnGhToken  = document.getElementById('btn-gh-token');
const ghPatInput  = document.getElementById('gh-pat-input');
function _updateTokenBtn() {
  if (!btnGhToken) return;
  const has = !!Persistence.getGitHubPat();
  btnGhToken.textContent = has ? 'GitHub connected ✓' : 'Connect GitHub';
  btnGhToken.style.color = has ? '#44ff88'     : '';
}
_updateTokenBtn();
btnGhToken?.addEventListener('click', () => {
  if (!ghPatInput) return;
  const showing = ghPatInput.style.display !== 'none';
  ghPatInput.style.display = showing ? 'none' : '';
  if (!showing) { ghPatInput.value = Persistence.getGitHubPat() || ''; ghPatInput.focus(); }
});
ghPatInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const val = ghPatInput.value.trim();
    Persistence.setGitHubPat(val);
    ghPatInput.style.display = 'none';
    _updateTokenBtn();
    const ghStatus = document.getElementById('gh-pub-status');
    if (ghStatus) {
      ghStatus.style.display = '';
      ghStatus.style.color   = val ? '#44ff88' : '#ff5566';
      ghStatus.textContent   = val ? 'Token saved — next SAVE will publish to GitHub Pages' : 'Token cleared';
      setTimeout(() => { ghStatus.style.display = 'none'; ghStatus.textContent = ''; }, 4000);
    }
  }
  if (e.key === 'Escape') { ghPatInput.style.display = 'none'; }
});

// Let Chief pick (or re-pick) the save folder. Once set, all future saves
// write directly into that folder — no more Downloads downloads.
btnChooseFolder?.addEventListener('click', async () => {
  // No showDirectoryPicker (Firefox, Safari) — fall straight into a save-as so
  // the button still does something useful instead of dying silently.
  if (typeof window.showDirectoryPicker !== 'function') {
    if (typeof window.showSaveFilePicker !== 'function') {
      showSaveFlash({ ok: false, message: 'File System Access API unavailable — open this editor in Chrome or Edge.' });
      return;
    }
    showSaveFlash({ ok: true, message: 'Firefox mode — saving now. Navigate to src_scroll/levels/ when the dialog opens.' });
    const r = await Persistence.saveCurrentLevel();
    showSaveFlash(r);
    return;
  }
  const handle = await Persistence.chooseSaveFolder();
  if (handle) {
    showSaveFlash({ ok: true, message: `Save folder set: ${handle.name} — SAVE now writes directly there.` });
  } else {
    const why = Persistence.lastPickerError();
    showSaveFlash({ ok: false, message: why
      ? `Folder picker failed: ${why} — if this page is embedded, open it in a full Chrome/Edge tab.`
      : 'No folder chosen — SAVE will FAIL until the Git levels folder (src_scroll/levels) is set.' });
  }
  _updateFolderDisplay();
});
function _updateFolderDisplay() {
  if (!saveFolderName) return;
  const name = Persistence.saveFolderName();
  if (name) {
    saveFolderName.textContent = name + '/';
    saveFolderName.className = 'set';
    saveFolderName.title = 'Saves write to this folder. Click 📁 FOLDER to change.';
  } else {
    saveFolderName.textContent = 'no folder set';
    saveFolderName.className = '';
    saveFolderName.title = 'Click 📁 FOLDER to pick the git levels folder (src_scroll/levels/)';
  }
}
_updateFolderDisplay();
// ORDER 005: REVERT reloads the level from Git-tracked JSON, discarding
// in-memory edits. There is no IndexedDB copy to discard anymore.
const btnRevertLocal = document.getElementById('btn-revert-local');
// A6: delegate to _doReloadFromGit which shows game-terms diff in the confirm.
btnRevertLocal?.addEventListener('click', () => _doReloadFromGit());
// manifest (src_scroll/levels/levels.json). Requires the FOLDER so the edit
// lands in the clone and can be committed; never stored in the browser.
async function _moveOrder(delta) {
  const num = state.level?.number;
  if (num == null) { showSaveFlash({ ok: false, message: 'No level loaded.' }); return; }
  const r = await Persistence.moveLevelInOrder(num, delta);
  showSaveFlash(r);
  if (r.ok) { state.availableLevels = await Persistence.discoverLevels(); refreshLevelSelect(); }
}
document.getElementById('btn-order-up')  ?.addEventListener('click', () => _moveOrder(-1));
document.getElementById('btn-order-down')?.addEventListener('click', () => _moveOrder(+1));


// ── Delete level handler ──────────────────────────────────────────────────
// ORDER 005: deletes the level's JSON files from the chosen Git folder
// (canonical level<N>.json + descriptive variant) and removes it from the
// order manifest. Requires the FOLDER; git history remains the undo.
const btnDeleteLevel = document.getElementById('btn-delete-level');
btnDeleteLevel?.addEventListener('click', async () => {
  const num = state.level?.number;
  if (num == null) {
    showSaveFlash({ ok: false, message: 'No level loaded.' });
    return;
  }
  const dir = await Persistence.currentSaveDir();
  if (!dir) {
    showSaveFlash({ ok: false, message: 'Set the FOLDER (src_scroll/levels in your Git clone) first — deletion edits Git files.' });
    return;
  }
  const title = 'DELETE LEVEL FILES?';
  const body  = `Delete level ${num}'s JSON from the Git folder (level${num}.json + its named variant) and remove it from the level order?

The working-tree files are removed; git history still has them until you commit. Snapshots are NOT affected.`;
  const dlg = document.getElementById('confirm-dialog');
  if (dlg) {
    const titleEl = document.getElementById('confirm-title');
    const bodyEl  = document.getElementById('confirm-body');
    if (titleEl) titleEl.textContent = title;
    if (bodyEl)  bodyEl.textContent  = body;
    dlg.showModal();
    const ok = await new Promise(res => {
      const onOk     = () => { dlg.close(); cleanup(); res(true); };
      const onCancel = () => { dlg.close(); cleanup(); res(false); };
      const cleanup  = () => {
        document.getElementById('confirm-ok')?.removeEventListener('click', onOk);
        document.getElementById('confirm-cancel')?.removeEventListener('click', onCancel);
      };
      document.getElementById('confirm-ok')?.addEventListener('click', onOk);
      document.getElementById('confirm-cancel')?.addEventListener('click', onCancel);
    });
    if (!ok) return;
  } else if (!window.confirm(body)) return;

  const del = await Persistence.deleteLevelFiles(num);
  if (!del.ok) { showSaveFlash(del); return; }
  state.dirty = false;   // its files are gone by explicit choice
  state.availableLevels = await Persistence.discoverLevels();
  const next = (state.availableLevels || []).find(l => l.number !== num) || state.availableLevels?.[0];
  if (next) await Persistence.switchToLevel(next);
  else await Persistence.newLevel();
  state.availableLevels = await Persistence.discoverLevels();
  refreshLevelSelect();
  _statusSnapCount = null;
  refreshStatusStrip();
  showSaveFlash({ ok: true, message: `Level ${num} files deleted from the Git folder — commit the deletion to publish it.` });
});

levelSelect?.addEventListener('change', async (e) => {
  // Value is an index into state.availableLevels; the array is (re)populated
  // by refreshLevelSelect from Persistence.discoverLevels().
  const idx = Number(e.target.value);
  const list = state.availableLevels || [];
  const entry = list[idx];
  const priorValue = levelSelect._priorValue || '';
  if (!entry) return;
  // Loading another level replaces everything on screen - snapshot first.
  await SnapUI.autoSnapshot(SnapUI.REASON.BEFORE_LOAD);
  const ok = await Persistence.switchToLevel(entry);
  if (!ok) e.target.value = priorValue;
  else {
    levelSelect._priorValue = e.target.value;
    // A6: capture committed baseline for server-fetched levels.
    if (!_isLocalOnly() && state.level) _captureCommittedBaseline(state.level);
  }
});

document.getElementById('btn-copy-save-result')?.addEventListener('click', async (e) => {
  const status = document.getElementById('gh-pub-status');
  const messageNode = status?.textContent ? status : saveFlash;
  const message = messageNode?.textContent || '';
  if (!message) { e.currentTarget.textContent = 'NO RESULT YET'; return; }
  const button = e.currentTarget;
  try {
    await navigator.clipboard.writeText(message);
    button.textContent = 'Copied';
  } catch {
    // Clipboard permissions can differ across browsers: leave native copy usable.
    const range = document.createRange();
    range.selectNodeContents(messageNode);
    const selection = window.getSelection();
    selection.removeAllRanges(); selection.addRange(range);
    button.textContent = 'SELECTED — PRESS CTRL+C';
  }
});

function showSaveFlash(result) {
  if (!saveFlash) return;
  saveFlash.className = 'show' + (result.ok ? '' : ' err');
  saveFlash.textContent = result.ok ? `✓ ${result.message}` : `✗ ${result.message}`;
  const copyButton = document.getElementById('btn-copy-save-result');
  if (copyButton) copyButton.textContent = 'Copy result';
}

// ── Tile readout (CHIEF 2026-09-26) ───────────────────────────────────────
// "when u click on a tile the name of the tile is at the top to the right of the
//  'no folder set' text"
// Shows the tile you clicked on the canvas. Also updates when you pick a tile in the
// asset browser, because the question "what am I painting with" is the same question.
const tileReadout = document.getElementById('tile-readout');

// Friendly name from the asset id. Manifest name if it has one, else the raw id —
// never a bare number, which is what the level JSON stores and what nobody can read.
function _tileDisplayName(assetId) {
  if (!assetId) return null;
  const item = state.manifest?.items?.find(i => i.id === assetId);
  return (item && (item.name || item.label)) || assetId;
}

function _setTileReadout(html) {
  if (tileReadout) tileReadout.innerHTML = html || '';
}

// Canvas click → whatever occupies that cell.
function _reportClickedTile(e) {
  if (!tileReadout || !state.level) return;
  const { col, row } = tileUnderMouse(e, canvas);
  const rows = levelRows();
  if (col < 0 || col >= state.level.cols || row < 0 || row >= rows) {
    // Outside the level is a real answer, not an error. Saying so beats a stale name
    // from three clicks ago that he would read as current.
    _setTileReadout(`<span class="tr-num">off-grid  r${row} c${col}</span>`);
    return;
  }
  const v = getTile(col, row);
  const cell = `<span class="tr-num">r${row} c${col}</span>`;
  if (!tileIsSolid(v)) { _setTileReadout(`<span class="tr-id">empty</span> ${cell}`); return; }
  const id = tileAssetIdFor(v);
  const name = _tileDisplayName(id);
  // Value AND id are both shown: the value is what the JSON stores and what Chief needs
  // when matching Level 1's edge convention; the name is what he can actually recognise.
  // Most tiles carry no manifest `name`, so name === id — printing both would read as
  // "env_rt_tile_mid_a env_rt_tile_mid_a". Only show the id when it adds something.
  const idPart = (name === id) ? '' : ` <span class="tr-id">${id}</span>`;
  _setTileReadout(`${name}${idPart} <span class="tr-num">#${v} · ${cell}</span>`);
}

// Asset-browser pick → what you are about to paint with.
export function reportSelectedTile() {
  if (!tileReadout) return;
  const sel = state.selectedAsset;
  if (state.selectedTile > 0) {
    const id = tileAssetIdFor(state.selectedTile);
    const nm = _tileDisplayName(id);
    const idPart = (nm === id) ? '' : ` <span class="tr-id">${id}</span>`;
    _setTileReadout(`${nm}${idPart} <span class="tr-num">#${state.selectedTile} · selected</span>`);
  } else if (sel) {
    _setTileReadout(`${sel.name || sel.id} <span class="tr-id">${sel.id}</span> <span class="tr-num">selected</span>`);
  }
}
// ── Canvas mouse events → active tool ─────────────────────────────────────
canvas.addEventListener('mousedown', (e) => {
  // A sidebar search/input can retain focus after choosing an asset. Once the
  // user returns to the canvas, keyboard shortcuts should target the editor.
  if (document.activeElement?.matches?.('input, textarea, select')) document.activeElement.blur();
  if (state.pendingSpawn) { _doSpawn(e, canvas); return; }
  // AKI_26 1.3: platform path-edit mode is an overlay on top of whatever tool
  // is active (same idea as state.dragMove) -- it takes priority so clicks
  // add/drag waypoints instead of whatever TOOLS[state.tool] would normally do.
  if (PlatformPath.isActive() && PlatformPath.handleMouseDown(e, canvas)) return;
  // CHIEF 2026-09-26: report the clicked tile's name in the toolbar. Read BEFORE the tool
  // runs, so a Place/Erase click reports what was actually there when he clicked rather
  // than what the tool just changed it into. Deliberately outside the tool dispatch so it
  // works with every tool, including ones added later.
  _reportClickedTile(e);
  TOOLS[state.tool]?.onMouseDown?.(e, canvas);
});
canvas.addEventListener('mousemove', (e) => {
  if (PlatformPath.isActive() && PlatformPath.handleMouseMove(e, canvas)) return;
  TOOLS[state.tool]?.onMouseMove?.(e, canvas);
});
window.addEventListener('mouseup',   (e) => {
  if (PlatformPath.isActive() && PlatformPath.handleMouseUp(e, canvas)) return;
  TOOLS[state.tool]?.onMouseUp?.  (e, canvas);
});
canvas.addEventListener('contextmenu', (e) => {
  if (PlatformPath.isActive() && PlatformPath.handleContextMenu(e, canvas)) return;
});

middleMousePan(canvas);
wheelZoom(canvas);

// Note: asset drag from sidebar → canvas is handled entirely in tools.js
// (startAssetDrag) via pointer events, called from assets.js on pointerdown.
// HTML5 native drag-and-drop was removed here because it was unreliable
// across browsers.

// ── Keyboard shortcuts ────────────────────────────────────────────────────
window.addEventListener('keydown', async (e) => {
  // Native text selection takes precedence over the canvas copy shortcut.
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && window.getSelection()?.toString()) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;

  const ctrl = e.ctrlKey || e.metaKey;
  const shift = e.shiftKey;

  if (ctrl) {
    if (e.key === 'z' || e.key === 'Z') {
      if (shift) { e.preventDefault(); redoLevelEdit(); return; }
      e.preventDefault(); undoLevelEdit(); return;
    }
    if (e.key === 'y' || e.key === 'Y') { e.preventDefault(); redoLevelEdit(); return; }
    if (e.key === 'c' || e.key === 'C') { e.preventDefault(); Clipboard.copy(); return; }
    if (e.key === 'x' || e.key === 'X') { e.preventDefault(); Clipboard.cut(); return; }
    if (e.key === 'v' || e.key === 'V') { e.preventDefault(); Clipboard.paste(); return; }
    if (e.key === 'd' || e.key === 'D') { e.preventDefault(); Clipboard.duplicate(); return; }
    if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      await performSave();
      return;
    }
    if (e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      Selection.clearSelection();
      const L = state.level;
      if (L) {
        if (Array.isArray(L.decorations)) for (const d of L.decorations) Selection.selectDecoration(d, true);
        for (let r = 0; r < L.tiles.length / L.cols; r++) {
          for (let c = 0; c < L.cols; c++) {
            if (L.tiles[r * L.cols + c] !== 0) Selection.selectTile(c, r, true);
          }
        }
      }
      return;
    }
  }

  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); Clipboard.deleteSelection(); return; }
  if (e.key === 'Escape') {
    if (state.pendingSpawn) { state.pendingSpawn = null; _refreshSpawnStatus(); return; }
    Selection.clearSelection();
    return;
  }
  if (e.key === '1') setTool('pointer');
  if (e.key === '2') setTool('select');
  if (e.key === '3') setTool('place');
  if (e.key === '4') setTool('erase');
  if (e.key === '5') setTool('pan');
  if (e.key === '6') setTool('rect');
  if (e.key === 'g' || e.key === 'G') { gridToggle.checked = !state.showGrid; setShowGrid(gridToggle.checked); }
  if (e.key === '0') resetZoom();
  if (e.key === 'i' || e.key === 'I') { e.preventDefault(); toggleInspector(); }
  // Layer ordering shortcuts
  if (e.key === ']') { e.preventDefault(); _applyLayerOp(shift ? 'bring-to-front' : 'bring-forward'); }
  if (e.key === '[') { e.preventDefault(); _applyLayerOp(shift ? 'send-to-back'  : 'send-backward'); }
  // Rotate — R = 90° CW, Shift+R = 90° CCW
  if (!ctrl && (e.key === 'r' || e.key === 'R')) { e.preventDefault(); _applyRotate(shift ? -90 : 90); }
    if (!ctrl && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); _applyFlip(); }
  if (!ctrl && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const step = shift ? TILE_SIZE : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp'   ? -step : e.key === 'ArrowDown'  ? step : 0;
    if (_applyNudge(dx, dy)) e.preventDefault();
  }
});

// beforeunload — warn on unsaved changes (Ctrl+R, tab close, etc.)
window.addEventListener('beforeunload', (e) => {
  if (state.dirty) { e.preventDefault(); e.returnValue = ''; return ''; }
});

// ── UI refresh (subscribes to every state change) ─────────────────────────
// Last asset-browser selection we reported. refreshUI() runs on EVERY state change
// (camera zoom, dirty flag, undo depth...), so reporting the selection unconditionally
// would wipe the clicked-tile name a few milliseconds after Chief clicked, since the click
// itself triggers a notify. Only speak when the selection actually changed.
let _lastSelKey = null;

function refreshUI() {
  const selKey = `${state.selectedTile}|${state.selectedAsset?.id || ''}`;
  if (selKey !== _lastSelKey) {
    _lastSelKey = selKey;
    // At boot the default paint tile IS a selection, so the readout starts by naming what
    // a Place click would lay down. That is accurate and useful, so it is not suppressed.
    if (state.selectedTile > 0 || state.selectedAsset) reportSelectedTile();
  }
  // Live zoom readout on the reset button (Chief: number must change with ±).
  // Click still resets to 100%.
  if (zoomResetBtn) zoomResetBtn.textContent = Math.round(state.camera.zoom * 100) + '%';
  // Active tool button highlight
  toolBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.tool === state.tool));
  const cur = TOOLS[state.tool];
  if (cur) canvas.style.cursor = cur.cursor;

  // Undo / Redo enabled state
  if (btnUndo) btnUndo.disabled = !History.canUndo();
  if (btnRedo) btnRedo.disabled = !History.canRedo();

  // Save button — brighter when dirty
  if (btnSave) {
    btnSave.disabled = !state.level;
    btnSave.classList.toggle('primary', true);   // always primary style
  }

  // Level dropdown — keep in sync with state.levelPath. If current is in-memory-only
  // (levelPath is null after NEW/DUPLICATE), show a synthetic option at the top.
  refreshLevelSelect();

  // Level info bar
  refreshLevelInfo();

  // (grammar violation panel removed — Chief ruling 2026-09-19: rule deleted)
}

function refreshLevelSelect() {
  if (!levelSelect) return;
  const list = state.availableLevels || [];
  const isInMemory = state.level && !state.levelPath;

  // Rebuild options only when the set of entries changes (avoid focus loss).
  // Option `value` is the entry's index in availableLevels — kept simple
  // because entries can be directory-handle-backed with no stable string key.
  const desiredSig = (isInMemory ? '__inmemory__|' : '')
                   + list.map(l => (l.source || 'x') + ':' + (l.filename || l.path || l.levelKey || '')).join('|');
  const currentSig = levelSelect._sig || '';
  if (currentSig !== desiredSig) {
    levelSelect.innerHTML = '';
    if (isInMemory) {
      const o = document.createElement('option');
      o.value = '__inmemory__';
      o.textContent = `(unsaved) ${state.level.name || 'new level'}`;
      levelSelect.appendChild(o);
    }
    list.forEach((l, i) => {
      const o = document.createElement('option');
      o.value = String(i);
      // Two rows can share a level number: the copy committed in git and
      // Chief's own newer save. Spell out which is which, and which one the
      // game will actually load, or it just looks like a duplicate.
      const src = l.source === 'dir' ? '📂' : '📦';
      const tag = l.source === 'dir'
        ? '  (Git folder file — commit & push to publish)'
        : '  (committed in Git)';
      o.textContent = `${src} ${l.number ?? '?'} — ${l.name}${tag}`;
      levelSelect.appendChild(o);
    });
    levelSelect._sig = desiredSig;
  }
  // Sync selected value based on current levelPath / in-memory flag.
  if (isInMemory) {
    levelSelect.value = '__inmemory__';
  } else {
    const path = state.levelPath || '';
    const idx = list.findIndex(l =>
      (l.source === 'dir' && ('dir:' + l.filename) === path) ||
      (l.source === 'bundled' && l.path === path));
    levelSelect.value = idx >= 0 ? String(idx) : '';
    levelSelect._priorValue = levelSelect.value;
  }
}

function refreshLevelInfo() {
  if (!levelInfo) return;
  const L = state.level;
  if (!L) { levelInfo.textContent = 'no level loaded'; return; }
  const rows = Math.floor(L.tiles.length / L.cols);
  const selCount = Selection.selectionCount();
  const selPart = selCount > 0 ? ` · sel: ${selCount}` : '';
  const histPart = ` · hist: ${History.depth()}`;
  const dirtyPart = state.dirty ? '<span class="dirty-star">●</span>' : '';
  levelInfo.innerHTML = `${L.name || '?'} · #${L.number ?? '?'} · ${L.cols}×${rows} · zoom ${state.camera.zoom.toFixed(2)}x${selPart}${histPart}${dirtyPart}`;
}

// (needsRedraw declared earlier — hoisted for ResizeObserver access)

// ── Dev build label ───────────────────────────────────────────────────────
// Two servers on two worktrees were serving two different editors with
// nothing on screen to tell them apart. This makes the open build obvious.
(function showBuildLabel() {
  const el = document.getElementById('build-label');
  if (!el) return;
  const dirtyTag = BUILD.dirty
    ? ' <span style="color:#ff8800">(uncommitted)</span>'
    : '';
  el.innerHTML =
    `BRANCH: <span style="color:#44ccff">${BUILD.branch}</span>` +
    ` · BASE SHA: <span style="color:#8aaabb" title="SHA at build time — not necessarily HEAD">${BUILD.shaShort}</span>${dirtyTag}` +
    `<br>worktree: <span style="color:#8aaabb">${BUILD.worktree}</span>`;
  el.title = `full SHA ${BUILD.shaFull}\nbuild info generated ${BUILD.generated}\n` +
             `Regenerate with: node scripts/build_info.mjs`;
  console.info(`[editor] BUILD  branch=${BUILD.branch}  sha=${BUILD.shaShort}` +
               `${BUILD.dirty ? ' (uncommitted changes)' : ''}  worktree=${BUILD.worktree}`);
})();

// ── Parity status strip ───────────────────────────────────────────────────
// Chief §2: make it impossible to confuse "what I am testing" with
// "what the game will load".
const parityStatus = document.getElementById('parity-status');
// A6: event delegation for the inline RELOAD FROM GIT button injected into parity strip.
parityStatus && parityStatus.addEventListener('click', function(e) {
  if (e.target && e.target.id === 'btn-parity-reload') _doReloadFromGit();
});

// ORDER 005: the level on screen came from a Git-folder file (dir:) rather
// than the served committed copy — meaning it may be ahead of what's pushed.
const _isLocalOnly = () => String(state.levelPath || '').startsWith('dir:');

function refreshParityStatus() {
  if (!parityStatus || !state.level) return;
  var sum = levelChecksum(state.level);

  // A6: dangling linkedId warning.
  var dangling = _danglingLinks(state.level);
  var danglingHtml = dangling.length > 0
    ? ('<div style="color:#ff4466;margin-top:4px;font-family:monospace">&#9888; DANGLING LINK: ' +
       dangling.map(function(sw) { return '"' + (sw.id||'?') + '" -> "' + sw.linkedId + '" (gate not found)'; }).join(', ') +
       ' &#8212; fence puzzle will silently break.</div>')
    : '';

  // A6: content-based comparison to committed baseline.
  var diverged = !!_committedChecksum && sum !== _committedChecksum;
  var diff = diverged && _committedLevel ? _gameDiff(_committedLevel, state.level) : null;

  if (diverged) {
    var diffLine = diff
      ? ('<br><span style="color:#ff8800;font-family:monospace;font-size:10px">' + diff + '</span>')
      : '';
    parityStatus.innerHTML =
      '<span style="color:#ff4444">\u25CF LOCAL STATE DIVERGES FROM COMMITTED</span>' +
      '<span style="color:#556"> \u2502 </span>' +
      '<span style="color:#8aaabb">GAME USES COMMITTED LEVEL JSON</span>' +
      diffLine +
      '<br><button id="btn-parity-reload" style="margin-top:4px;padding:2px 9px;font-size:10px;' +
      'font-family:monospace;background:#0a1a0a;border:1px solid #44ff88;color:#44ff88;' +
      'cursor:pointer;border-radius:2px">\u21BA RELOAD FROM GIT</button>' +
      danglingHtml;
    parityStatus.title = 'In-memory level differs from committed JSON. ' + (diff || 'Content has changed.');
  } else if (state.dirty) {
    parityStatus.innerHTML =
      '<span style="color:#ff8800">\u25CF TESTING LOCAL UNSAVED LEVEL</span>' +
      '<span style="color:#556"> \u2502 </span>' +
      '<span style="color:#8aaabb">GAME USES COMMITTED LEVEL JSON</span>' +
      '<span style="color:#556"> \u2502 </span>' +
      '<span style="color:#44ccff">editor checksum ' + sum + '</span>' +
      danglingHtml;
    parityStatus.title = 'Your edits are local only. The game still loads the committed JSON until you SAVE and commit.';
  } else if (_isLocalOnly()) {
    parityStatus.innerHTML =
      '<span style="color:#ffee00">\u25CF LOCAL SAVE \u2014 NOT COMMITTED</span>' +
      '<span style="color:#556"> \u2502 </span>' +
      '<span style="color:#ffee00">GAME PLAYS THIS SAVE IN YOUR BROWSER ONLY</span>' +
      '<span style="color:#556"> \u2502 </span>' +
      '<span style="color:#44ccff">checksum ' + sum + '</span>' +
      danglingHtml;
    parityStatus.title = 'Saved locally only. Others still get the committed JSON until published.';
  } else {
    parityStatus.innerHTML =
      '<span style="color:#44ff88">\u25CF IN SYNC WITH COMMITTED LEVEL JSON</span>' +
      '<span style="color:#556"> \u2502 </span>' +
      '<span style="color:#8aaabb">GAME USES COMMITTED LEVEL JSON</span>' +
      '<span style="color:#556"> \u2502 </span>' +
      '<span style="color:#44ccff">checksum ' + sum + '</span>' +
      danglingHtml;
    parityStatus.title = 'Editor state matches the level file it was loaded from.';
  }
}

// ── Level status strip (top of Tools Panel) ───────────────────────────
// Shows: level name+number, dirty state, checksum, snapshot count.
// Answers: "I am editing Level N, SAVED/UNSAVED, checksum X, Y backups".
let _statusSnapCount = null;   // cached to avoid async on every keystroke
let _statusSnapTimer = null;
async function _fetchSnapCount() {
  try {
    const { listForLevel, levelKeyOf } = await import('./snapshots.js');
    const rows = await listForLevel(levelKeyOf(state.level));
    _statusSnapCount = rows.length;
  } catch { _statusSnapCount = null; }
  refreshStatusStrip();
}
function refreshStatusStrip() {
  const nameEl  = document.getElementById('lss-name');
  const stateEl = document.getElementById('lss-state');
  const snapEl  = document.getElementById('lss-snaps');
  if (!nameEl) return;
  if (!state.level) { nameEl.textContent = 'No level loaded'; if (stateEl) stateEl.textContent = ''; return; }
  const L = state.level;
  const num  = L.number != null ? '#' + L.number : '';
  const name = L.name || 'Untitled';
  nameEl.innerHTML = `<span>${name}</span> <span style="color:#667;font-size:10px">${num}</span>`;
  if (stateEl) {
    const sum = levelChecksum(L);
    const dirtyMark = state.dirty
      ? '<span class="lss-dirty">● UNSAVED</span>'
      : '<span class="lss-saved">✓ SAVED</span>';
    const local = _isLocalOnly()
      ? ' <span style="color:#ffee00">· LOCAL</span>'
      : '';
    stateEl.innerHTML = `${dirtyMark}${local} <span class="lss-chk">· ${sum}</span>`;
  }
  if (snapEl) {
    snapEl.innerHTML = _statusSnapCount != null
      ? `<span class="lss-snaps">📷 ${_statusSnapCount} snapshot${_statusSnapCount !== 1 ? 's' : ''}</span>`
      : '';
  }
  // Sync the snapshots chip count in the §1 LEVEL nav row
  const chipCount = document.getElementById('snaps-chip-count');
  if (chipCount) chipCount.textContent = _statusSnapCount != null ? `(${_statusSnapCount})` : '';
  // Debounce the async snap count fetch (don't hit IDB on every keystroke)
  if (_statusSnapCount === null) {
    clearTimeout(_statusSnapTimer);
    _statusSnapTimer = setTimeout(_fetchSnapCount, 800);
  }
}

subscribe(() => { needsRedraw = true; refreshUI(); refreshParityStatus(); refreshStatusStrip(); });
// Sprite images loaded async — trigger a canvas repaint when they finish loading.
window.addEventListener('_editorRepaint', () => { needsRedraw = true; });
function frame() {
  if (needsRedraw) { render(ctx, canvas); needsRedraw = false; }
  requestAnimationFrame(frame);
}

// ── UPLOAD LEVEL ─────────────────────────────────────────────────────────
// Import an OVERCHARGE .json level from disk. Runs through the same
// _loadInMemory path the generator uses, so the uploaded level lands in
// state as DIRTY / UNSAVED — Chief must explicitly SAVE to commit.
//
// Validation happens BEFORE any state is mutated; malformed JSON leaves
// the current editor state untouched (Chief directive).
const btnUpload   = document.getElementById('btn-upload');
const uploadInput = document.getElementById('upload-input');

function _validateLevelShape(obj) {
  return validateLevelShape(obj, MAX_LEVEL_ROWS);
}

function _normalizeUploadedLevel(obj) {
  // Match the runtime normalizer + editor conventions. Missing collections
  // default to []. Preserves ALL supported fields (rotation, snap, family,
  // etc.) — we spread the original to avoid dropping unknown-yet-valid keys.
  return {
    ...obj,
    name:         obj.name || 'UPLOADED',
    number:       Number.isFinite(obj.number) ? obj.number : (state.level?.number ?? 1),
    decorations:  obj.decorations || [],
    sources:      obj.sources     || [],
    gates:        obj.gates       || [],
    switches:     obj.switches    || [],
    checkpoints:  obj.checkpoints || [],
    platforms:    obj.platforms   || [],
    enemies:      obj.enemies     || [],
    npcs:         obj.npcs        || [],
  };
}

btnUpload?.addEventListener('click', () => uploadInput?.click());
uploadInput?.addEventListener('change', async () => {
  const file = uploadInput.files && uploadInput.files[0];
  uploadInput.value = '';  // allow re-picking the same file next time
  if (!file) return;
  try {
    const text = await file.text();
    let parsed;
    try { parsed = JSON.parse(text); }
    catch (e) { throw new Error('invalid JSON: ' + e.message); }
    const err = _validateLevelShape(parsed);
    if (err) throw new Error('rejected — ' + err);
    const normalized = _normalizeUploadedLevel(parsed);
    await SnapUI.autoSnapshot(SnapUI.REASON.BEFORE_IMPORT);
    const ok = await Persistence.loadInMemoryLevel(normalized, {
      confirmMessage: `Discard unsaved changes and load "${normalized.name}" from ${file.name}?`,
      syntheticKey:   'upload:' + file.name,
    });
    if (ok) {
      saveFlash.textContent = `↑ Uploaded ${file.name} — DIRTY / UNSAVED. Review, then SAVE to commit.`;
      saveFlash.style.color = '#44ccff';
      setTimeout(() => { saveFlash.textContent = ''; saveFlash.style.color = ''; }, 5000);
    }
  } catch (e) {
    console.warn('[editor] upload rejected:', e.message);
    saveFlash.textContent = `✗ Upload rejected: ${e.message}`;
    saveFlash.style.color = '#ff8888';
    setTimeout(() => { saveFlash.textContent = ''; saveFlash.style.color = ''; }, 6000);
  }
});

// ── AUTO-RECOVERY ────────────────────────────────────────────────────────
// Chief's directive: on meaningful editor changes, save a local recovery
// snapshot. On refresh/startup, if a recovery exists, show a prompt with
// RESTORE / DISCARD. Never silently replace the committed level.
//
// The snapshot lives in localStorage under a single slot. It contains the
// dirty in-memory level as JSON plus the source path we started from (so
// Chief can tell what the recovery is relative to). Save is debounced.
const RECOVERY_KEY   = 'overcharge.editor.recovery';
const RECOVERY_DEBOUNCE_MS = 600;
let _recoverySaveTimer = null;
let _recoverySuppress  = true;   // true during bootstrap — avoid writing the freshly-loaded snapshot

function _saveRecoverySnapshot() {
  if (_recoverySuppress) return;
  if (!state.level || !state.dirty) return;
  try {
    const payload = {
      savedAt:    new Date().toISOString(),
      sourcePath: state.levelPath || null,
      levelName:  state.level.name || 'LEVEL',
      level:      state.level,
    };
    localStorage.setItem(RECOVERY_KEY, JSON.stringify(payload));
  } catch (e) {
    console.warn('[editor] Could not persist recovery snapshot:', e.message);
  }
}

function _clearRecoverySnapshot() {
  try { localStorage.removeItem(RECOVERY_KEY); } catch {}
}

function _readRecoverySnapshot() {
  try {
    const raw = localStorage.getItem(RECOVERY_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || !p.level) return null;
    return p;
  } catch { return null; }
}

// Debounced writer — wired to subscribe() below (after bootstrap sets up).
function _scheduleRecoverySave() {
  clearTimeout(_recoverySaveTimer);
  _recoverySaveTimer = setTimeout(_saveRecoverySnapshot, RECOVERY_DEBOUNCE_MS);
}

// Also drop a synchronous snapshot on tab close so we don't lose the last
// few ms of edits between debounce fires.
window.addEventListener('beforeunload', () => {
  if (state.dirty) _saveRecoverySnapshot();
});

// Recovery dialog wiring — presented from bootstrap() when a snapshot is found.
async function _promptRecovery(snap) {
  const dialog  = document.getElementById('recovery-dialog');
  const detail  = document.getElementById('recovery-details');
  const btnR    = document.getElementById('recovery-restore');
  const btnD    = document.getElementById('recovery-discard');
  if (!dialog || !btnR || !btnD) return false;   // no dialog → skip prompt
  detail.textContent = `An unsaved editor session was found (saved ${snap.savedAt}, level "${snap.levelName}"). Restore it, or discard and keep the committed level?`;
  return new Promise(resolve => {
    const cleanup = () => {
      btnR.removeEventListener('click', onRestore);
      btnD.removeEventListener('click', onDiscard);
      try { dialog.close(); } catch {}
    };
    const onRestore = () => { cleanup(); resolve(true); };
    const onDiscard = () => { cleanup(); resolve(false); };
    btnR.addEventListener('click', onRestore);
    btnD.addEventListener('click', onDiscard);
    try { dialog.showModal(); }
    catch { resolve(window.confirm('Restore unsaved editor session?')); }
  });
}

async function _handleRecoveryOnBoot() {
  const snap = _readRecoverySnapshot();
  if (!snap) return;
  const restore = await _promptRecovery(snap);
  if (restore) {
    // Validate before applying — a corrupt snapshot must NOT wipe committed state.
    const err = _validateLevelShape(snap.level);
    if (err) {
      console.warn('[editor] Recovery snapshot rejected —', err);
      _clearRecoverySnapshot();
      return;
    }
    const normalized = _normalizeUploadedLevel(snap.level);
    // Force-load: recovery has its own confirm dialog; bypass the "dirty" prompt.
    state.dirty = false;
    // Crash recovery is about to replace the committed level that just loaded.
    // Snapshot it first: recovery and snapshots are separate systems, and one
    // must never destroy the other's evidence.
    await SnapUI.autoSnapshot(SnapUI.REASON.BEFORE_RECOVERY);
    await Persistence.loadInMemoryLevel(normalized, {
      confirmMessage: '',   // never actually shown; state.dirty=false forces bypass
      syntheticKey:   'recovery:' + (snap.savedAt || Date.now()),
    });
    saveFlash.textContent = `↺ Restored unsaved level from ${snap.savedAt}`;
    saveFlash.style.color = '#44ccff';
    setTimeout(() => { saveFlash.textContent = ''; saveFlash.style.color = ''; }, 5000);
  } else {
    _clearRecoverySnapshot();
  }
}

// ── DEV QA quick-action buttons ────────────────────────────────
document.getElementById('qa-play')?.addEventListener('click', () => {
  window.open('index.html?dev=1&t=' + Date.now(), '_blank', 'noopener');
});
document.getElementById('qa-test')?.addEventListener('click', () => btnTest?.click());
document.getElementById('qa-snapshot')?.addEventListener('click', () => document.getElementById('btn-snapshot')?.click());
document.getElementById('qa-history')?.addEventListener('click', () => document.getElementById('btn-history')?.click());

// ── EXPORT / IMPORT BACKUP in Tools Panel ──────────────────────────
document.getElementById('btn-export-backups')?.addEventListener('click', () => {
  // Delegate to the history-export button inside the history dialog
  document.getElementById('history-export')?.click();
});
document.getElementById('btn-import-backups')?.addEventListener('click', () => {
  document.getElementById('import-backups-input')?.click();
});
document.getElementById('import-backups-input')?.addEventListener('change', async e => {
  // Delegate to the history-import-input handler via a synthetic click on it
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  // Transfer the file to the history-import-input and fire its handler
  const dt = new DataTransfer();
  dt.items.add(f);
  const hi = document.getElementById('history-import-input');
  if (hi) {
    hi.files = dt.files;
    hi.dispatchEvent(new Event('change'));
  }
});


// ── Spawn mode ──────────────────────────────────────────────────────────────
// state.pendingSpawn = null | { kind } where kind is one of:
//   'drain-enemy', 'patrol-enemy', 'drone-enemy' (legacy), 'sky-sentry', 'wheel-drone', 'enforcer',
//   'source', 'source-hvac', 'switch', 'gate', 'checkpoint', 'platform', 'crate', 'chest'
// Set by spawn buttons. Cleared after placement or Escape.

state.pendingSpawn = null;
canvas.addEventListener('asset-spawn', e => {
  state.pendingSpawn = { kind: e.detail.asset.spawnsKind, asset: e.detail.asset };
  _doSpawn(e.detail, canvas);
});

const _spawnStatus   = document.getElementById('spawn-status');

function _refreshSpawnStatus() {
  if (!_spawnStatus) return;
  if (state.pendingSpawn) {
    _spawnStatus.textContent = '\u25cf Click canvas to place: ' + state.pendingSpawn.kind.toUpperCase();
    _spawnStatus.classList.add('active');
    if (canvas) canvas.style.cursor = 'crosshair';
  } else {
    _spawnStatus.textContent = '';
    _spawnStatus.classList.remove('active');
    const cur = TOOLS[state.tool];
    if (cur && canvas) canvas.style.cursor = cur.cursor;
  }
}

function _groundAt(worldX, worldY, objH) {
  const L = state.level;
  if (!L) return Math.round(worldY);
  const col  = Math.floor(worldX / TILE_SIZE);
  const rows = levelRows();
  const startRow = Math.max(0, Math.floor(worldY / TILE_SIZE));
  for (let r = startRow; r < rows; r++) {
    if (col >= 0 && col < L.cols) {
      const v = L.tiles[r * L.cols + col];
      if (tileSupportsStanding(v)) return r * TILE_SIZE - objH;
    }
  }
  return Math.round(worldY);
}

function _snapGrid(v) { return Math.round(v / TILE_SIZE) * TILE_SIZE; }

// Short world label for a prop source, matching the existing GEN / HVAC convention.
// Chief 2026-09-26: deriving the label from the asset id and truncating to 10 chars printed
// "STREETLIGH" over his lamp — a word cut mid-letter. Known props get a hand-picked short
// name; anything Aki adds later falls back to its FIRST WORD, which is never cut mid-word.
function _propLabel(assetId) {
  const SHORT = {
    prop_ncp_fuse_box:        'FUSE',
    prop_ncp_neon_sign:       'NEON',
    prop_ncp_security_camera: 'CAM',
    prop_ncp_streetlight:     'LAMP',
    prop_ncp_vending_machine: 'VEND',
    prop_ncp_plug_sign:      'PLUG',
    prop_mior_power_node:     'NODE',
    prop_mior_neon_sign_box:  'SIGN',
    prop_mior_street_lamp:    'LAMP',
    prop_mior_ac_unit_big:    'AC',
    prop_mior_alarm_beacon:   'BEACON',
    prop_mior_billboard_safer_tomorrow: 'BOARD',
    prop_mior_mior_van:       'VAN',
  };
  if (SHORT[assetId]) return SHORT[assetId];
  return String(assetId || 'PROP').replace(/^prop_ncp_/, '').split('_')[0].toUpperCase();
}

function _doSpawn(e, canvas) {
  const L = state.level;
  if (!L || !state.pendingSpawn) return;
  const r  = canvas.getBoundingClientRect();
  const sx = (e.clientX - r.left) * (canvas.width  / (r.width  || 1));
  const sy = (e.clientY - r.top)  * (canvas.height / (r.height || 1));
  const { x: wx, y: wy } = screenToWorld(sx, sy);
  const kind = state.pendingSpawn.kind;
  let obj = null, arr = null, arrLabel = null;

  if (kind === 'drain-enemy') {
    const w = 22, h = 24, px = Math.round(wx), py = _groundAt(wx, wy, h);
    obj = { type: 'drain', x: px, y: py, patrolLeft: px - 64, patrolRight: px + 64 + w, speed: 60 };
    arr = L.enemies || (L.enemies = []); arrLabel = 'add_enemy';
  } else if (kind === 'patrol-enemy') {
    const w = 20, h = 26, px = Math.round(wx), py = _groundAt(wx, wy, h);
    obj = { type: 'patrol', x: px, y: py, patrolLeft: px - 64, patrolRight: px + 64 + w, speed: 50 };
    arr = L.enemies || (L.enemies = []); arrLabel = 'add_enemy';
  } else if (kind === 'drone-enemy' || kind === 'sky-sentry') {
    // Grid-snapped like every other object (Chief 2026-09-12). NOT ground-snapped:
    // the drone is a HOVERING enemy, so it legitimately sits above the floor —
    // but its position should still land on the grid so patrols line up.
    const w = 40, px = _snapGrid(wx), py = _snapGrid(wy);
    obj = { type: 'sky-sentry', x: px, y: py, patrolLeft: px - 64, patrolRight: px + 64 + w, speed: 55 };
    arr = L.enemies || (L.enemies = []); arrLabel = 'add_enemy';
  } else if (kind === 'wheel-drone') {
    const w = 38, h = 34, px = _snapGrid(wx), py = _groundAt(wx, wy, h);
    obj = { type: 'wheel-drone', x: px, y: py, patrolLeft: px - 64, patrolRight: px + 64 + w, speed: 55 };
    arr = L.enemies || (L.enemies = []); arrLabel = 'add_enemy';
  } else if (kind === 'enforcer') {
    // Grounded like the Wheel Drone: 30x46 box, feet on the floor below the click,
    // patrol 64 px either side of the box, facing east (spec enforcer-unit Req 11.3, 11.10).
    obj = enforcerSpawnObject(wx, wy, _snapGrid, _groundAt);
    arr = L.enemies || (L.enemies = []); arrLabel = 'add_enemy';
  } else if (kind === 'elite-operative') {
    obj = eliteSpawnObject(wx, wy, _snapGrid, _groundAt);
    arr = L.enemies || (L.enemies = []); arrLabel = 'add_enemy';
  } else if (isMiorEditorType(kind)) {
    // MIOR roster (12-27): the palette entry's spawnsKind IS the runtime type. Ground and
    // static units stand on the floor below the click, drones hover on the grid.
    obj = miorSpawnObject(kind, wx, wy, _snapGrid, _groundAt);
    arr = L.enemies || (L.enemies = []); arrLabel = 'add_enemy';
  } else if (kind === 'source') {
    // Chief directive 2026-09-12: a standard generator gives 4 energy, period.
    // Other source types (e.g. ambient street lamps at ~0.5) set their own
    // `charge` — the field is per-source data, editable in the inspector.
    // AKI 27 Task 3: the default is the charge table's (3.9: generator 8),
    // which re-tiers Chief's 2026-09-12 "a generator gives 4" directive.
    obj = { x: _snapGrid(wx), y: _snapGrid(wy), label: 'GEN', charge: defaultChargeFor('source') };
    arr = L.sources || (L.sources = []); arrLabel = 'add_source';
  } else if (kind === 'source-hvac') {
    // HVAC powered source — same energy budget as a standard generator,
    // different art + fan animation. kind:'hvac' drives drawHvac in electricity.js.
    // AKI 27 Task 3: default from the charge table (3.9: AC / HVAC unit 3),
    // no longer tied to the generator's number.
    obj = { x: _snapGrid(wx), y: _snapGrid(wy), label: 'HVAC', charge: defaultChargeFor('source-hvac'), kind: 'hvac' };
    arr = L.sources || (L.sources = []); arrLabel = 'add_source';
  } else if (kind === 'source-prop') {
    // CHIEF 2026-09-26: "the new electric HVAC unit and the other electric props ... are new
    // absorbable assests; i put the lamp on lvl 1 but doesnt let me absorb it".
    // He had placed it as a DECORATION, which is inert art. Absorption is driven entirely by
    // entries in level.sources — player.js walks that array, calls inRange() then drain().
    // So a prop has to BE a source to be absorbable. Making decorations absorbable instead
    // would mean a second drain path, which is exactly what the single-energy-authority rule
    // forbids.
    //
    // Self-describing on purpose: the runtime never loads ASSET_MANIFEST.json, so the sprite
    // folder and frame geometry must live in the level JSON.
    const a = state.pendingSpawn.asset || {};
    // "assets/objects/night-city-props/streetlight/00.png" -> ".../streetlight/"
    const dir = String(a.path || '').replace(/[^/]*$/, '');
    // CHIEF 2026-09-27: "i cant move the neon sign up; its like its locked to this one
    // spot". It was. Every source-prop ran through _groundAt(), which pins an object to
    // the nearest surface — right for a streetlight or a vending machine, which stand on
    // pavement, and wrong for a sign, a fuse box or a camera, which bolt to a wall.
    //
    // Data-driven off `mount` in ASSET_MANIFEST.json, not a hardcoded id list here, so
    // Aki can ship a new wall prop without touching editor code. The flag is COPIED INTO
    // the level object because the runtime never reads the manifest, and because the
    // grounding assertions need to know this one is allowed to float.
    const wallMounted = a.mount === 'wall';
    const propPos = snapPoint(wx, wy, effectiveSnap(1));
    obj = {
      x: propPos.x,
      y: wallMounted ? propPos.y : _groundAt(propPos.x + 14, wy, 28),
      label: _propLabel(a.id),
      // AKI 27 Task 3: per-prop default from the charge table (3.9), keyed by
      // palette asset id, not one flat 4 for every prop.
      charge: defaultChargeFor(a.id),  // Per-source and editable in the inspector.
      kind: 'prop',
      sprite: dir,
      frames: a.frame_count  || 8,
      artW:   a.frame_width  || 64,
      artH:   a.frame_height || 64,
      // MIOR props (12-27) carry named clips; the runtime reads them from the level object.
      ...(a.anim && typeof a.anim === 'object' ? { anim: JSON.parse(JSON.stringify(a.anim)) } : {}),
    };
    if (wallMounted) obj.mount = 'wall';
    arr = L.sources || (L.sources = []); arrLabel = 'add_source';
  } else if (kind === 'switch') {
    obj = { id: 'sw_' + Date.now(), x: _snapGrid(wx), y: _snapGrid(wy), required: 1, linkedId: null, label: '' };
    arr = L.switches || (L.switches = []); arrLabel = 'add_switch';
  } else if (kind === 'gate') {
    obj = { id: 'gate_' + Date.now(), x: _snapGrid(wx), y: _snapGrid(wy), w: 32, h: 96, required: 1, isExit: false, blockOnly: false, label: 'GATE' };
    arr = L.gates || (L.gates = []); arrLabel = 'add_gate';
  } else if (kind === 'checkpoint') {
    // Chief 2026-09-12: objects must snap to the grid and sit ON ground tiles,
    // not hover. Checkpoint.y is the STANDING-GROUND line (see LEVEL_SCHEMA), so
    // objH = 0 puts it exactly on the surface rather than a body-height above it.
    obj = { id: 'cp_' + Date.now(), x: _snapGrid(wx), y: _groundAt(wx, wy, 0) };
    arr = L.checkpoints || (L.checkpoints = []); arrLabel = 'add_checkpoint';
  } else if (kind === 'platform') {
    const w = 96, px = _snapGrid(wx), py = _snapGrid(wy);
    obj = { x: px, y: py, w, h: 12, x1: px - 64, x2: px + 64 + w, speed: 80 };
    if (state.pendingSpawn.asset?.platformKind === 'charge-platform') {
      obj.kind = 'charge-platform';
      obj.h = 20;
      obj.charge = defaultChargeFor('charge-platform');  // 3.9: charge platform 2
    }
    arr = L.platforms || (L.platforms = []); arrLabel = 'add_platform';
  } else if (kind === 'wall-switch') {
    // Wall switch: style:'wall' preset — hitbox 22×22, art 56×56 (ORDER AKI 06)
    obj = { id: 'sw_' + Date.now(), x: _snapGrid(wx), y: _snapGrid(wy), required: 1, linkedId: null, label: '', style: 'wall' };
    arr = L.switches || (L.switches = []); arrLabel = 'add_switch';
  } else if (kind === 'fence') {
    // New placements use the full 128x64 three-strand fence proportions.
    // Existing saved fences keep their authored collision dimensions.
    obj = { id: 'gate_' + Date.now(), x: _snapGrid(wx), y: _snapGrid(wy), w: 128, h: 64, required: 1, isExit: false, blockOnly: true, label: 'FENCE', style: 'fence' };
    arr = L.gates || (L.gates = []); arrLabel = 'add_gate';
  } else if (kind === 'crate') {
    const cw = 32, ch = 32, px = _snapGrid(wx), py = _groundAt(wx, wy, ch);
    obj = { id: 'crate_' + Date.now(), x: px, y: py, w: cw, h: ch };
    arr = L.crates || (L.crates = []); arrLabel = 'add_crate';
  } else if (kind === 'chest') {
    // Chest: runtime hitbox 32x32, display 36x36. x = grid-snapped,
    // y = grounded so content bottom sits on the floor tile. Default cost/reward
    // from Chief's ratification (cost 2, reward 10 — full pip).
    const CHEST_H = 32; // Match the runtime hitbox and ground anchor.
    const px = _snapGrid(wx), py = _groundAt(wx, wy, CHEST_H);
    const asset = state.pendingSpawn.asset || {};
    const variant = asset.chestVariant || null;
    obj = { id: 'chest_' + Date.now(), x: px, y: py, cost: 2, reward: variant ? asset.defaultReward : 10 };
    if (variant) obj.variant = variant;
    arr = L.chests || (L.chests = []); arrLabel = 'add_chest';
  } else if (kind === 'npc') {
    // NPC: x,y = FEET anchor (bottom-centre), grounded like checkpoint/player-start
    // (see docs/reference/LEVEL_SCHEMA.md "NPC" section). Dialogue starts DISABLED with no lines —
    // placing an NPC must never make it start talking before Chief authors a line
    // in the Inspector (Order 22 explicit requirement: no silent/hardcoded content).
    const px = _snapGrid(wx), py = _groundAt(wx, wy, 0);
    const asset = state.pendingSpawn.asset || {};
    obj = {
      id: 'npc_' + Date.now(), assetId: asset.id || null,
      greetingAssetId: (asset.raw && asset.raw.greetingAssetId) || null,
      walkAssetId: (asset.raw && asset.raw.walkAssetId) || null,
      poweredAssetId: (asset.raw && asset.raw.poweredAssetId) || null,
      poweredIdleAssetId: (asset.raw && asset.raw.poweredIdleAssetId) || null,
      x: px, y: py, facing: 'right',
      patrol: { rangePx: 0, speedPxPerSec: 22, turnPauseSec: 0.55 },
      dialogue: {
        enabled: false, trigger: 'player_proximity', radiusPx: 112,
        triggerMode: 'enter', cooldownMs: 6000, oncePerLevel: false,
        durationMs: 3500, lines: [], selectionMode: 'sequential',
      },
    };
    // Size parity with Level 1: art with no displayHeightPx (the 176px smoke-break workers) would
    // otherwise place at full 176px canvas scale, ~2x the hero. Level 1 authors these at 0.5455
    // (96px canvas); apply the same 96px canvas for any such tall canvas. Assets that declare
    // displayHeightPx already self-normalise and are left alone.
    const _rawH = Number(asset.raw && (asset.raw.frame_height || asset.raw.height));
    if (!(Number(asset.raw && asset.raw.displayHeightPx) > 0) && _rawH > 128) {
      obj.scale = Math.round((96 / _rawH) * 10000) / 10000;
    }
    arr = L.npcs || (L.npcs = []); arrLabel = 'add_npc';
  } else if (kind === 'player-start') {
    // playerStart is a single {x,y} field on the level root, not an array entry.
    // Placing it always moves the existing spawn — exactly one per level.
    const PLAYER_HIT_H = 30;   // matches PLAYER_H in src_scroll/constants.js
    const px = _snapGrid(wx);
    const py = _groundAt(px + 10, wy, PLAYER_HIT_H);
    const action = Actions.setPlayerStart(L, px, py);
    if (action) History.apply(action);
    if (L.playerStart) Selection.selectByKind('playerStart', L.playerStart);
    state.pendingSpawn = null;
    _refreshSpawnStatus();
    return;
  }

  if (obj && arr !== null) {
    const action = Actions.addToArray(arr, obj, arrLabel);
    if (action) History.apply(action);
    const kindMap = {
      'drain-enemy': 'enemy', 'patrol-enemy': 'enemy', 'drone-enemy': 'enemy',
      'sky-sentry': 'enemy', 'wheel-drone': 'enemy', 'enforcer': 'enemy', 'elite-operative': 'enemy',
      'source': 'source', 'switch': 'switch', 'gate': 'gate',
      'wall-switch': 'switch', 'fence': 'gate',
      'checkpoint': 'checkpoint', 'platform': 'platform', 'crate': 'crate',
      'chest': 'chest', 'npc': 'npc',
    };
    Selection.selectByKind(kindMap[kind] || (isMiorEditorType(kind) ? 'enemy' : undefined), obj);
  }
  state.pendingSpawn = null;
  _refreshSpawnStatus();
}

[
  ['spawn-drain',      'drain-enemy'],
  ['spawn-patrol',     'patrol-enemy'],
  ['spawn-drone',      'sky-sentry'],
  ['spawn-wheel-drone', 'wheel-drone'],
  ['spawn-enforcer',   'enforcer'],
  ['spawn-elite-operative', 'elite-operative'],
  ['spawn-source',     'source'],
  ['spawn-source-hvac', 'source-hvac'],
  ['spawn-switch',     'switch'],
  ['spawn-gate',       'gate'],
  ['spawn-checkpoint', 'checkpoint'],
  ['spawn-platform',   'platform'],
  ['spawn-crate',      'crate'],
  ['spawn-wall-switch', 'wall-switch'],
  ['spawn-fence',       'fence'],
  ['spawn-player-start', 'player-start'],
  ['spawn-chest',        'chest'],
].forEach(([id, kind]) => {
  document.getElementById(id)?.addEventListener('click', () => {
    state.pendingSpawn = { kind };
    _refreshSpawnStatus();
  });
});

// ── Asset-panel spawn intercept ────────────────────────────────────────────
// If the user clicks a manifest asset whose entry has spawnsKind set, convert
// it to spawn-placement mode instead of tile-painting mode. Keeps all spawn
// logic in main.js (where pendingSpawn lives) rather than assets.js.
subscribe(function _assetSpawnIntercept() {
  const raw = state.selectedAsset?.raw;
  if (!raw?.spawnsKind) return;
  // Consume: clear selectedAsset, enter pendingSpawn mode.
  // CHIEF 2026-09-26: the electric props all share ONE spawnsKind ('source-prop'), so the
  // kind alone no longer says WHAT to place — a streetlight and a vending machine are
  // different art at different sizes. Carry the manifest entry through so _doSpawn can write
  // a self-describing source: src_scroll never loads ASSET_MANIFEST.json, so the sprite path
  // and frame geometry have to travel in the level JSON or the runtime cannot draw it.
  state.selectedAsset = null;
  state.pendingSpawn = { kind: raw.spawnsKind, asset: raw };
  _refreshSpawnStatus();
  // No notify() needed — subscribe fires after notify, so state is already consistent.
});

// ── Selected-object property editor ────────────────────────────────────────
// Shows editable fields for the first selected gameplay object.
// Changes mutate the ref in-place and mark dirty (no undo — too granular).

const _selPanel   = document.getElementById('tp-selected');
const _selSection = document.getElementById('tp-selected-section');

// NPC inspector — custom HTML (see note above on why it skips the generic
// fields[] renderer). "Preview Bubble" sets state.npcPreview, consumed by
// renderer.js's _drawNpcs; it does NOT touch any runtime Npc instance (the
// Builder never instantiates src_scroll/npc.js — Test Mode launches the real
// game in a separate tab/localStorage handoff, there is no live object in
// this page to poke). This is a documented simplification: Preview Bubble
// shows the exact same drawSpeechBubble() art the runtime uses, on the exact
// npc ref, right on the Builder canvas — it just doesn't exercise proximity/
// cooldown/once-per-level trigger logic, which has its own test coverage in
// _dev against npc.js directly.
function _npcManifestOptions(currentId) {
  const items = (state.manifest && Array.isArray(state.manifest.items))
    ? state.manifest.items.filter(it => it.category === 'npc' && it.raw?.spawnsKind === 'npc')
    : [];
  if (currentId && !items.some(it => it.id === currentId)) {
    // Keep whatever is already on the ref selectable even if the manifest
    // doesn't (yet) carry it tagged as category 'npc' — never silently
    // blank out a valid reference just because of a tagging gap.
    items.unshift({ id: currentId, name: currentId + ' (untagged)' });
  }
  return items;
}

// AKI_26 1.4: "a dropdown of the level's charged objects by id and label" --
// charged objects are L.sources (every source has `charge`; AC units and
// other powered props are authored as sources too, per LEVEL_SCHEMA). If
// linkedObjectId already points at a source id that no longer exists (the
// source was deleted after linking), keep it selectable rather than
// silently blanking out a reference Chief authored on purpose.
function _chargedObjectOptions(currentId) {
  const sources = (state.level && Array.isArray(state.level.sources)) ? state.level.sources : [];
  const items = sources.map(s => ({ id: s.id, label: `${s.label || s.id} (${s.id})` }));
  if (currentId && !items.some(it => it.id === currentId)) {
    items.unshift({ id: currentId, label: currentId + ' (missing — was it deleted?)' });
  }
  return items;
}

// Escapes free text before it goes into innerHTML templating below. Every
// NPC field that can carry arbitrary user text (id, dialogue lines) is
// author-controlled but still untrusted input (ORDER 23 TASK B: "no HTML
// injection") — a line like `<img onerror=...>` or an id containing `"`
// must render as literal text, never break out of its attribute/tag.
function _escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// ORDER 23 TASK B: the Inspector is now visibly tabbed — Character (id,
// sprite, position, facing, scale) vs Custom Dialogue (the "what does this
// NPC say" authoring surface, optional/disabled by default). Persisted at
// module scope so flipping between two NPCs keeps you on the tab you were
// using — re-selecting a different worker to keep editing dialogue
// shouldn't bounce you back to Character every time.
let _npcInspectorTab = 'character';
let _renderedNpcRef = null;

function _renderLadderInspector(ref) {
  // ORDER 26 ITEM 1.7: ladder decoration gets a dedicated mini-inspector
  // (badge + x/y + resize-by-tile-height), reusing the generic
  // prop-row/prop-label/prop-input classes for visual consistency with
  // every other kind's panel below. Every other decoration kind is left
  // completely alone -- this is NOT a general decoration inspector.
  _selSection.style.display = '';
  const tiles = Math.max(1, Math.round((ref.h || 0) / TILE_SIZE));
  _selPanel.innerHTML = `
    <div class="prop-type-badge" style="color:#7fe8a0;border-color:#7fe8a055">🪜 CLIMBABLE LADDER</div>
    <div class="prop-row"><span class="prop-label">x</span><input class="prop-input" id="ladder-x-input" type="number" step="1" value="${Math.round(ref.x)}"></div>
    <div class="prop-row"><span class="prop-label">y</span><input class="prop-input" id="ladder-y-input" type="number" step="1" value="${Math.round(ref.y)}"></div>
    <div class="prop-row"><span class="prop-label">height (tiles)</span><input class="prop-input" id="ladder-h-tiles-input" type="number" step="1" min="1" value="${tiles}"></div>
    <div class="prop-row"><span class="prop-label">height (px)</span><span style="color:#88aacc;font-family:monospace;font-size:11px">${Math.round(ref.h || 0)}</span></div>
    <div class="prop-row" style="color:#889;font-size:10px;line-height:1.4">Top needs a supporting tile for the player to stand on arrival.</div>
  `;
  const xInput = document.getElementById('ladder-x-input');
  const yInput = document.getElementById('ladder-y-input');
  const hTilesInput = document.getElementById('ladder-h-tiles-input');
  if (xInput) xInput.addEventListener('change', () => {
    const v = Number(xInput.value);
    if (Number.isFinite(v)) { ref.x = v; state.dirty = true; notify(); }
  });
  if (yInput) yInput.addEventListener('change', () => {
    const v = Number(yInput.value);
    if (Number.isFinite(v)) { ref.y = v; state.dirty = true; notify(); }
  });
  if (hTilesInput) hTilesInput.addEventListener('change', () => {
    const v = Math.max(1, Math.round(Number(hTilesInput.value)));
    if (Number.isFinite(v)) { ref.h = v * TILE_SIZE; state.dirty = true; notify(); }
  });
}
function _renderNpcInspector(ref) {
  _renderedNpcRef = ref;
  ref.dialogue = ref.dialogue || {
    enabled: false, trigger: 'player_proximity', radiusPx: 112, triggerMode: 'enter',
    cooldownMs: 6000, oncePerLevel: false, durationMs: 3500, lines: [], selectionMode: 'sequential',
  };
  const d = ref.dialogue;
  ref.patrol = ref.patrol || { rangePx: 0, speedPxPerSec: 22, turnPauseSec: 0.55 };
  const patrol = ref.patrol;
  if (!Array.isArray(d.lines)) d.lines = [];
  // AKI_26 1.4: reactive dialogue. poweredLines is optional and the SAME line
  // shape as lines -- absent/empty means "no reactive set authored", not an
  // error; old NPCs (saved before this order) have neither field and must
  // keep behaving exactly as they do today (always `lines`). linkedObjectId
  // stays undefined/null until Chief picks one from the dropdown below.
  if (!Array.isArray(d.poweredLines)) d.poweredLines = [];

  const tabBtn = (key, label) => `<button class="npc-tab-btn" data-tab="${key}" style="flex:1;padding:6px 4px;background:${_npcInspectorTab === key ? '#1d4a56' : '#121824'};color:${_npcInspectorTab === key ? '#8fe3ff' : '#789'};border:1px solid #2a3448;border-bottom:${_npcInspectorTab === key ? '2px solid #8fe3ff' : '1px solid #2a3448'};cursor:pointer;font-family:monospace;font-size:11px">${label}</button>`;

  const assetOpts = _npcManifestOptions(ref.assetId)
    .map(it => `<option value="${_escapeHtml(it.id)}" ${it.id === ref.assetId ? 'selected' : ''}>${_escapeHtml(it.name || it.id)}</option>`)
    .join('');

  const dialogueEmptyButEnabled = d.enabled && d.lines.length === 0;

  const characterTabHtml = `
    <div class="prop-row"><span class="prop-label">id</span><input class="prop-input" id="npc-id" type="text" value="${_escapeHtml(ref.id)}"></div>
    <div class="prop-row"><span class="prop-label">assetId</span><select class="prop-select" id="npc-assetId">${assetOpts}</select></div>
    <div class="prop-row"><span class="prop-label">x</span><input class="prop-input" id="npc-x" type="number" step="1" value="${Number.isFinite(ref.x) ? ref.x : 0}"></div>
    <div class="prop-row"><span class="prop-label">y</span><input class="prop-input" id="npc-y" type="number" step="1" value="${Number.isFinite(ref.y) ? ref.y : 0}"></div>
    <div class="prop-row"><span class="prop-label">facing</span>
      <select class="prop-select" id="npc-facing">
        <option value="right" ${ref.facing !== 'left' ? 'selected' : ''}>right</option>
        <option value="left" ${ref.facing === 'left' ? 'selected' : ''}>left</option>
      </select>
    </div>
    <div class="prop-row"><span class="prop-label">pace range</span><input class="prop-input" id="npc-patrol-range" type="number" min="0" step="1" value="${patrol.rangePx ?? 0}"></div>
    <div class="prop-row"><span class="prop-label">pace speed</span><input class="prop-input" id="npc-patrol-speed" type="number" min="0" step="1" value="${patrol.speedPxPerSec ?? 22}"></div>
    <div class="prop-row"><span class="prop-label">turn pause</span><input class="prop-input" id="npc-patrol-pause" type="number" min="0" step="0.1" value="${patrol.turnPauseSec ?? 0.55}"></div>
    <div class="prop-row"><span class="prop-label">scale</span><input class="prop-input" id="npc-scale" type="number" min="0.1" max="4" step="0.01" value="${Number.isFinite(ref.scale) ? ref.scale : 1}"></div>
    <div style="font-size:10px;color:#567;margin-top:4px;line-height:1.4">Scale multiplies this asset's display size (not a hitbox). 1 = its manifest display height when set, otherwise native PNG size.</div>
  `;

  const linesHtml = d.lines.length ? d.lines.map((l, i) => `
    <div class="prop-row npc-line-row" data-idx="${i}" style="gap:4px">
      <input class="prop-input npc-line-text" type="text" value="${_escapeHtml(l.text)}" style="flex:1">
      <button class="npc-line-up" title="Move up" ${i === 0 ? 'disabled' : ''} style="flex:0;width:22px;padding:2px;background:#1a2030;color:#9ab;border:1px solid #2a3448;cursor:pointer">&#8593;</button>
      <button class="npc-line-down" title="Move down" ${i === d.lines.length - 1 ? 'disabled' : ''} style="flex:0;width:22px;padding:2px;background:#1a2030;color:#9ab;border:1px solid #2a3448;cursor:pointer">&#8595;</button>
      <button class="npc-line-del" title="Delete" style="flex:0;width:22px;padding:2px;background:#3a1a1a;color:#f99;border:1px solid #552;cursor:pointer">&times;</button>
    </div>
  `).join('') : `<div style="font-size:10px;color:#567;padding:4px 0">No lines yet — add one below.</div>`;

  // AKI_26 1.4: "Lines while powered" is a second, independent list -- same
  // row shape/markup as the lines-while-not-powered list above, but with its
  // own class prefix (npc-powered-line-*) so the two lists wire up
  // separately below and editing one can never touch the other's rows.
  const poweredLinesHtml = d.poweredLines.length ? d.poweredLines.map((l, i) => `
    <div class="prop-row npc-powered-line-row" data-idx="${i}" style="gap:4px">
      <input class="prop-input npc-powered-line-text" type="text" value="${_escapeHtml(l.text)}" style="flex:1">
      <button class="npc-powered-line-up" title="Move up" ${i === 0 ? 'disabled' : ''} style="flex:0;width:22px;padding:2px;background:#1a2030;color:#9ab;border:1px solid #2a3448;cursor:pointer">&#8593;</button>
      <button class="npc-powered-line-down" title="Move down" ${i === d.poweredLines.length - 1 ? 'disabled' : ''} style="flex:0;width:22px;padding:2px;background:#1a2030;color:#9ab;border:1px solid #2a3448;cursor:pointer">&#8595;</button>
      <button class="npc-powered-line-del" title="Delete" style="flex:0;width:22px;padding:2px;background:#3a1a1a;color:#f99;border:1px solid #552;cursor:pointer">&times;</button>
    </div>
  `).join('') : `<div style="font-size:10px;color:#567;padding:4px 0">No powered lines yet — add one below.</div>`;

  const linkedOpts = _chargedObjectOptions(d.linkedObjectId)
    .map(it => `<option value="${_escapeHtml(it.id)}" ${it.id === d.linkedObjectId ? 'selected' : ''}>${_escapeHtml(it.label)}</option>`)
    .join('');

  const dialogueTabHtml = `
    <div class="prop-row"><span class="prop-label">dialogue on</span><input id="npc-d-enabled" type="checkbox" style="flex:0;width:16px;height:16px;cursor:pointer" ${d.enabled ? 'checked' : ''}></div>
    <div class="prop-row"><span class="prop-label">Linked object</span>
      <select class="prop-select" id="npc-d-linked">
        <option value="" ${!d.linkedObjectId ? 'selected' : ''}>(none)</option>
        ${linkedOpts}
      </select>
    </div>
    <div style="font-size:10px;color:#567;margin:2px 0 4px">While the linked object holds charge, this NPC speaks the "while powered" lines below instead of its normal lines. Leave unset for an NPC that never reacts to power.</div>
    <div style="font-size:12px;color:#cdd;font-weight:bold;margin:8px 0 4px">What does this NPC say when I get close? (normal / unpowered)</div>
    <div id="npc-lines-list" style="display:flex;flex-direction:column;gap:3px">${linesHtml}</div>
    <button id="npc-line-add" style="margin-top:4px;width:100%;padding:5px;background:#1a2030;color:#8fe3ff;border:1px dashed #2a3448;border-radius:3px;cursor:pointer;font-family:monospace;font-size:11px">+ Add line</button>
    ${dialogueEmptyButEnabled ? '<div style="font-size:10px;color:#f99;margin-top:4px">Dialogue is on but has no lines — it will never show. Add at least one line or turn it off.</div>' : ''}
    <div style="font-size:12px;color:#cdd;font-weight:bold;margin:12px 0 4px">Lines while powered</div>
    <div id="npc-powered-lines-list" style="display:flex;flex-direction:column;gap:3px">${poweredLinesHtml}</div>
    <button id="npc-powered-line-add" style="margin-top:4px;width:100%;padding:5px;background:#1a2030;color:#8fe3ff;border:1px dashed #2a3448;border-radius:3px;cursor:pointer;font-family:monospace;font-size:11px">+ Add powered line</button>
    ${(!d.linkedObjectId && d.poweredLines.length > 0) ? '<div style="font-size:10px;color:#f99;margin-top:4px">Powered lines are authored but no object is linked above — they will never show.</div>' : ''}
    <div class="prop-row" style="margin-top:8px"><span class="prop-label">radiusPx</span><input class="prop-input" id="npc-d-radius" type="number" min="8" step="1" value="${d.radiusPx ?? 112}"></div>
    <div class="prop-row"><span class="prop-label">durationMs</span><input class="prop-input" id="npc-d-duration" type="number" min="500" max="30000" step="100" value="${d.durationMs ?? 3500}"></div>
    <div class="prop-row"><span class="prop-label">cooldownMs</span><input class="prop-input" id="npc-d-cooldown" type="number" min="0" step="100" value="${d.cooldownMs ?? 6000}"></div>
    <div class="prop-row"><span class="prop-label">oncePerLevel</span><input id="npc-d-once" type="checkbox" style="flex:0;width:16px;height:16px;cursor:pointer" ${d.oncePerLevel ? 'checked' : ''}></div>
    <div class="prop-row"><span class="prop-label">repeat</span>
      <select class="prop-select" id="npc-d-selmode">
        <option value="sequential" ${d.selectionMode !== 'random' ? 'selected' : ''}>sequential (cycle in order)</option>
        <option value="random" ${d.selectionMode === 'random' ? 'selected' : ''}>random</option>
      </select>
    </div>
    <div style="display:flex;gap:4px;margin-top:6px">
      <button id="npc-preview-btn" style="flex:1;padding:6px;background:#163a44;color:#8fe3ff;border:1px solid #8fe3ff;border-radius:3px;cursor:pointer;font-family:monospace">Preview Bubble</button>
      <button id="npc-preview-powered-btn" style="flex:1;padding:6px;background:#163a44;color:#8fe3ff;border:1px solid #8fe3ff;border-radius:3px;cursor:pointer;font-family:monospace">Preview Powered</button>
    </div>
  `;

  _selPanel.innerHTML = `
    <div class="prop-type-badge" style="color:#bbf6ff;border-color:#bbf6ff55">NPC</div>
    <div style="display:flex;margin-bottom:8px">${tabBtn('character', 'Character')}${tabBtn('dialogue', 'Custom Dialogue')}</div>
    <div id="npc-tab-body">${_npcInspectorTab === 'dialogue' ? dialogueTabHtml : characterTabHtml}</div>
  `;

  const $ = (id) => _selPanel.querySelector('#' + id);
  const $all = (sel) => Array.from(_selPanel.querySelectorAll(sel));
  const commit = () => { state.dirty = true; notify(); };

  _selPanel.querySelectorAll('.npc-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      _npcInspectorTab = btn.getAttribute('data-tab');
      _renderNpcInspector(ref);
    });
  });

  if (_npcInspectorTab === 'character') {
    $('npc-id').addEventListener('change', (e) => { ref.id = e.target.value; commit(); });
    $('npc-assetId').addEventListener('change', (e) => {
      ref.assetId = e.target.value;
      const item = manifestItemById(ref.assetId);
      ref.greetingAssetId = item?.raw?.greetingAssetId || null;
      ref.walkAssetId = item?.raw?.walkAssetId || null;
      ref.poweredAssetId = item?.raw?.poweredAssetId || null;
      ref.poweredIdleAssetId = item?.raw?.poweredIdleAssetId || null;
      commit();
    });
    $('npc-x').addEventListener('change', (e) => { ref.x = Number(e.target.value); commit(); });
    $('npc-y').addEventListener('change', (e) => { ref.y = Number(e.target.value); commit(); });
    $('npc-facing').addEventListener('change', (e) => { ref.facing = e.target.value; commit(); });
    $('npc-scale').addEventListener('change', (e) => {
      const v = Number(e.target.value);
      ref.scale = Number.isFinite(v) && v > 0 ? v : 1;
      commit();
    });
    $('npc-patrol-range').addEventListener('change', (e) => { patrol.rangePx = Math.max(0, Number(e.target.value) || 0); commit(); });
    $('npc-patrol-speed').addEventListener('change', (e) => { patrol.speedPxPerSec = Math.max(0, Number(e.target.value) || 0); commit(); });
    $('npc-patrol-pause').addEventListener('change', (e) => { patrol.turnPauseSec = Math.max(0, Number(e.target.value) || 0); commit(); });
    return;
  }

  // Custom Dialogue tab wiring.
  $('npc-d-enabled').addEventListener('change', (e) => { d.enabled = e.target.checked; commit(); _renderNpcInspector(ref); });
  $('npc-d-radius').addEventListener('change', (e) => {
    const v = Number(e.target.value);
    d.radiusPx = Number.isFinite(v) && v >= 8 ? v : 112;
    commit();
  });
  $('npc-d-duration').addEventListener('change', (e) => {
    const v = Number(e.target.value);
    d.durationMs = Number.isFinite(v) ? Math.max(500, Math.min(30000, v)) : 3500;
    commit();
  });
  $('npc-d-cooldown').addEventListener('change', (e) => {
    const v = Number(e.target.value);
    d.cooldownMs = Number.isFinite(v) && v >= 0 ? v : 6000;
    commit();
  });
  $('npc-d-once').addEventListener('change', (e) => { d.oncePerLevel = e.target.checked; commit(); });
  $('npc-d-selmode').addEventListener('change', (e) => { d.selectionMode = e.target.value; commit(); });
  // AKI_26 1.4: linked-object placeholder follows the same convention used
  // everywhere else in this file -- an empty-string option value DELETES the
  // key rather than storing '' or null, so an unlinked NPC round-trips
  // byte-identical to an NPC saved before this order ever existed.
  $('npc-d-linked').addEventListener('change', (e) => {
    if (e.target.value === '') delete d.linkedObjectId;
    else d.linkedObjectId = e.target.value;
    commit();
    _renderNpcInspector(ref); // re-render: the "no object linked" warning depends on this
  });

  $all('.npc-line-text').forEach((input) => {
    // Keep the model current while the field has focus. In particular, a
    // separate editor notification must not restore the previous line text.
    input.addEventListener('input', (e) => {
      const idx = Number(e.target.closest('.npc-line-row').getAttribute('data-idx'));
      d.lines[idx] = { id: d.lines[idx]?.id || `L${idx + 1}`, text: e.target.value };
      commit();
    });
    input.addEventListener('change', (e) => {
      const idx = Number(e.target.closest('.npc-line-row').getAttribute('data-idx'));
      const text = e.target.value.trim();
      if (!text) {
        // Blank line text is invalid, not silently kept — drop it rather
        // than save a dialogue entry with nothing to show. This is a
        // structural change (a row disappears) so it needs a full
        // re-render to update the DOM.
        d.lines.splice(idx, 1);
        commit();
        _renderNpcInspector(ref);
      } else {
        // Keep this edit in place; replacing the input would lose focus.
        // Structural add/remove/reorder actions rebuild the rows separately.
        d.lines[idx] = { id: d.lines[idx]?.id || `L${idx + 1}`, text };
        commit();
      }
    });
  });
  $all('.npc-line-up').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const idx = Number(e.target.closest('.npc-line-row').getAttribute('data-idx'));
      if (idx > 0) { const t = d.lines[idx - 1]; d.lines[idx - 1] = d.lines[idx]; d.lines[idx] = t; commit(); _renderNpcInspector(ref); }
    });
  });
  $all('.npc-line-down').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const idx = Number(e.target.closest('.npc-line-row').getAttribute('data-idx'));
      if (idx < d.lines.length - 1) { const t = d.lines[idx + 1]; d.lines[idx + 1] = d.lines[idx]; d.lines[idx] = t; commit(); _renderNpcInspector(ref); }
    });
  });
  $all('.npc-line-del').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const idx = Number(e.target.closest('.npc-line-row').getAttribute('data-idx'));
      d.lines.splice(idx, 1);
      commit();
      _renderNpcInspector(ref);
    });
  });
  $('npc-line-add').addEventListener('click', () => {
    d.lines.push({ id: `L${d.lines.length + 1}`, text: 'New line' });
    commit();
    _renderNpcInspector(ref);
    const newInput = $all('.npc-line-text').at(-1);
    newInput?.focus();
    newInput?.select();
  });
  $('npc-preview-btn').addEventListener('click', () => {
    const text = (d.lines[0] && d.lines[0].text) || '(no lines yet)';
    state.npcPreview = { ref, text, until: Date.now() + Math.max(500, d.durationMs || 3500) };
    needsRedraw = true;
  });

  // AKI_26 1.4: "Lines while powered" -- identical wiring to the npc-line-*
  // block above (including the Order 25 focus fix: `input` keeps the model
  // current without rebuilding the DOM, `change` only rebuilds on a
  // structural edit like dropping an emptied row), aimed at d.poweredLines
  // and the npc-powered-line-* classes instead.
  $all('.npc-powered-line-text').forEach((input) => {
    input.addEventListener('input', (e) => {
      const idx = Number(e.target.closest('.npc-powered-line-row').getAttribute('data-idx'));
      d.poweredLines[idx] = { id: d.poweredLines[idx]?.id || `P${idx + 1}`, text: e.target.value };
      commit();
    });
    input.addEventListener('change', (e) => {
      const idx = Number(e.target.closest('.npc-powered-line-row').getAttribute('data-idx'));
      const text = e.target.value.trim();
      if (!text) {
        d.poweredLines.splice(idx, 1);
        commit();
        _renderNpcInspector(ref);
      } else {
        d.poweredLines[idx] = { id: d.poweredLines[idx]?.id || `P${idx + 1}`, text };
        commit();
      }
    });
  });
  $all('.npc-powered-line-up').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const idx = Number(e.target.closest('.npc-powered-line-row').getAttribute('data-idx'));
      if (idx > 0) { const t = d.poweredLines[idx - 1]; d.poweredLines[idx - 1] = d.poweredLines[idx]; d.poweredLines[idx] = t; commit(); _renderNpcInspector(ref); }
    });
  });
  $all('.npc-powered-line-down').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const idx = Number(e.target.closest('.npc-powered-line-row').getAttribute('data-idx'));
      if (idx < d.poweredLines.length - 1) { const t = d.poweredLines[idx + 1]; d.poweredLines[idx + 1] = d.poweredLines[idx]; d.poweredLines[idx] = t; commit(); _renderNpcInspector(ref); }
    });
  });
  $all('.npc-powered-line-del').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const idx = Number(e.target.closest('.npc-powered-line-row').getAttribute('data-idx'));
      d.poweredLines.splice(idx, 1);
      commit();
      _renderNpcInspector(ref);
    });
  });
  $('npc-powered-line-add').addEventListener('click', () => {
    d.poweredLines.push({ id: `P${d.poweredLines.length + 1}`, text: 'New powered line' });
    commit();
    _renderNpcInspector(ref);
    const newInput = $all('.npc-powered-line-text').at(-1);
    newInput?.focus();
    newInput?.select();
  });
  $('npc-preview-powered-btn').addEventListener('click', () => {
    const text = (d.poweredLines[0] && d.poweredLines[0].text) || '(no powered lines yet)';
    state.npcPreview = { ref, text, until: Date.now() + Math.max(500, d.durationMs || 3500) };
    needsRedraw = true;
  });
}

function _refreshSelectedProps() {
  if (!_selPanel || !_selSection) return;
  const sel = state.selection;
  let kind = null, ref = null;
  for (const [k, kname] of [
    ['enemies','enemy'],['switches','switch'],['checkpoints','checkpoint'],
    ['platforms','platform'],['sources','source'],['gates','gate'],['crates','crate'],
    ['chests','chest'],['npcs','npc'],['decorations','decoration'],
  ]) {
    if (sel[k] && sel[k].size > 0) { kind = kname; ref = [...sel[k]][0]; break; }
  }
  // playerStart is a boolean flag, not a Set — handle separately.
  if (!kind && sel.playerStart && state.level?.playerStart) {
    kind = 'playerStart'; ref = state.level.playerStart;
  }
  if (!kind || !ref) { _selSection.style.display = 'none'; _selPanel.innerHTML = ''; return; }
  _selSection.style.display = '';

  // NPC gets a fully custom inspector, not the generic flat-field renderer
  // below: dialogue.* fields are nested (ref.dialogue.radiusPx, etc.) and the
  // generic renderer only ever mutates ref[key] at the top level. Lines[] is
  // a textarea split on newlines rather than N separate line-editor rows —
  // simplest UI that still lets Chief add/remove/reorder lines freely.
  if (kind === 'npc') {
    // Any notification can arrive mid-edit (including one unrelated to this
    // field). Preserve the focused control until selection or focus changes.
    const active = document.activeElement;
    if (ref === _renderedNpcRef && active && _selPanel.contains(active) &&
        active.matches('input, textarea, select')) return;
    _renderNpcInspector(ref);
    return;
  }

  // AKI_26 1.7: decorations have no general inspector today (every other
  // decoration keeps that exactly as-is -- out of this item's scope). The
  // ladder gets a narrow, dedicated panel: Chief needs to resize it by
  // tile height and confirm it is climbable, nothing else.
  if (kind === 'decoration') {
    if (ref.src !== CLIMBABLE_LADDER_SRC) { _selSection.style.display = 'none'; _selPanel.innerHTML = ''; return; }
    _renderLadderInspector(ref);
    return;
  }

  let badge = '', color = '#cdd', fields = [];
  if (kind === 'enemy') {
    const type = ref.type || 'patrol';
    color = type === 'drain' ? '#ff3355' : isMiorEditorType(type) ? '#ff5a3c' : ['enforcer', 'elite-operative'].includes(type) ? '#ff4466' : ['drone', 'sky-sentry', 'wheel-drone'].includes(type) ? '#ff5577' : '#ff7733';
    badge = 'ENEMY · ' + type.toUpperCase();
    fields = enemyFields(ref);
  } else if (kind === 'switch') {
    color = '#ff8800'; badge = 'SWITCH';
    const gateIds = (state.level?.gates || []).map(g => g.id||'').filter(Boolean);
    fields = [
      { label:'id',       key:'id',       text:true },
      { label:'required', key:'required', num:true, min:0 },
      { label:'linkedId', key:'linkedId', sel:true, opts:['(none)',...gateIds] },
      // ORDER FENCE_SHORT_CIRCUIT: 'wall' renders the wall-switch art and
      // SHORT-CIRCUITS on charge (burns out, stays destroyed) instead of lighting
      // up. Pair it with a blockOnly gate set to style 'fence'.
      { label:'style',    key:'style',    sel:true, opts:['(default)','wall'] },
      { label:'label',    key:'label',    text:true },
    ];
  } else if (kind === 'checkpoint') {
    color = '#44ff88'; badge = 'CHECKPOINT';
    fields = [
      { label:'id',       key:'id', text:true },
      { label:'x center', key:'x',  num:true },
      { label:'y ground', key:'y',  num:true },
    ];
  } else if (kind === 'platform') {
    color = '#44aadd'; badge = ref.kind === 'charge-platform' ? 'CHARGE PLATFORM' : 'PLATFORM';
    // AKI_26 1.3: a platform with a `path` (>=2 waypoints) is edited via the
    // canvas path tool, not x1/x2 fields -- "Platforms with no path keep the
    // old inspector" (order text). hasPath also gates the Edit/Remove-Path
    // buttons appended below, after the generic field loop.
    const hasPath = Array.isArray(ref.path);
    fields = [
      { label:'x', key:'x', num:true }, { label:'y',key:'y', num:true },
      { label:'w', key:'w', num:true, min:16 }, { label:'h',key:'h', num:true, min:4 },
      ...(hasPath ? [] : [
        { label:'x1',key:'x1',num:true }, { label:'x2',key:'x2',num:true },
      ]),
      { label:'speed',key:'speed',num:true,min:1 },
      ...(hasPath ? [{ label:'pathMode', key:'pathMode', sel:true, opts:['pingpong','loop'] }] : []),
      { label:'kind',key:'kind',sel:true,opts:['(standard)','charge-platform'] },
      ...(ref.kind === 'charge-platform' ? [{ label:'charge',key:'charge',num:true,min:0.01 }] : []),
    ];
  } else if (kind === 'source') {
    color = '#ffee00'; badge = 'SOURCE';
    fields = sourceFields(ref);
  } else if (kind === 'gate') {
    const isTimed = !!ref.timed;
    color = ref.isExit ? '#ff44ff' : (ref.blockOnly ? '#ff8800' : (isTimed ? '#ff44aa' : '#44ccff'));
    badge = ref.isExit ? 'GATE · EXIT' : (ref.blockOnly ? 'GATE · BARRIER' : (isTimed ? 'GATE · TIMED' : 'GATE'));
    fields = [
      { label:'id',        key:'id',        text:true },
      { label:'label',     key:'label',     text:true },
      { label:'required',  key:'required',  num:true, min:0 },
      { label:'w',         key:'w',         num:true, min:1 },
      { label:'h',         key:'h',         num:true, min:1 },
      { label:'isExit',    key:'isExit',    bool:true },
      { label:'blockOnly', key:'blockOnly', bool:true },
      { label:'timed',     key:'timed',     bool:true },
      ...(isTimed ? [{ label:'duration', key:'duration', num:true, min:1 }] : []),
      // ORDER FENCE_SHORT_CIRCUIT: 'fence' renders the live/dead fence art.
      // Only valid on a blockOnly gate — the runtime warns and ignores it
      // otherwise, so the dropdown is only offered when blockOnly is set.
      ...(ref.blockOnly ? [{ label:'style', key:'style', sel:true, opts:['(default)','fence'] }] : []),
    ];
  } else if (kind === 'crate') {
    color = '#aa55ff'; badge = 'CRATE';
    fields = [
      { label:'id', key:'id', text:true },
      { label:'x',  key:'x',  num:true },
      { label:'y',  key:'y',  num:true },
      { label:'w',  key:'w',  num:true, min:1 },
      { label:'h',  key:'h',  num:true, min:1 },
    ];
  } else if (kind === 'chest') {
    color = '#e8aa33'; badge = 'CHEST';
    fields = [
      { label:'id',     key:'id',     text:true },
      { label:'x',      key:'x',      num:true },
      { label:'y',      key:'y',      num:true },
      { label:'cost',   key:'cost',   num:true, min:0 },
      { label:'reward', key:'reward', num:true, min:0 },
      { label:'variant', key:'variant', sel:true, opts:['(legacy)','street-cache','relay-case','capacitor-vault'] },
    ];
  } else if (kind === 'playerStart') {
    // Spawn point: only x/y matter. Moving it via inspector or by dragging
    // the sprite on canvas both land here (drag goes through moveObject;
    // inspector edits land here). No id, no label — one per level always.
    color = '#ffffff'; badge = 'SPAWN POINT';
    fields = [
      { label:'x', key:'x', num:true },
      { label:'y', key:'y', num:true },
    ];
  }

  let html = `<div class="prop-type-badge" style="color:${color};border-color:${color}55">${badge}</div>`;
  for (const f of fields) {
    if (f.ro) {
      html += `<div class="prop-row"><span class="prop-label">${f.label}</span><span style="color:#88aacc;font-family:monospace;font-size:11px">${ref[f.key]??''}</span></div>`;
    } else if (f.bool) {
      html += `<div class="prop-row"><span class="prop-label">${f.label}</span><input class="prop-input" data-key="${f.key}" data-vtype="bool" type="checkbox"${ref[f.key]?' checked':''} style="flex:0;width:16px;height:16px;cursor:pointer"></div>`;
    } else if (f.sel) {
      // Any parenthesised label — '(none)', '(default)' — is a PLACEHOLDER meaning
      // "field unset", and maps to ''. Previously only '(none)' was special-cased,
      // so adding a '(default)' option would have written the literal string
      // "(default)" into the level JSON and the runtime would see an unknown style.
      const isPlaceholder = o => /^\(.*\)$/.test(o);
      const opts = f.opts.map(o=>{const v=isPlaceholder(o)?'':o;const s=(ref[f.key]===v||(ref[f.key]==null&&isPlaceholder(o)))?'selected':'';return`<option value="${v}" ${s}>${o}</option>`;}).join('');
      html += `<div class="prop-row"><span class="prop-label">${f.label}</span><select class="prop-select" data-key="${f.key}" data-vtype="sel">${opts}</select></div>`;
    } else {
      const t = f.num ? 'number' : 'text';
      const extra = (f.min!=null?` min="${f.min}"`:'') + (f.num?' step="1"':'');
      html += `<div class="prop-row"><span class="prop-label">${f.label}</span><input class="prop-input" data-key="${f.key}" data-vtype="${t}" type="${t}" value="${ref[f.key]??''}"${extra}></div>`;
    }
  }
  // AKI_26 1.3: platform path-mode controls -- action buttons, not bound
  // fields, so they're appended as raw HTML and wired separately below
  // (not through the generic [data-key] change-listener loop).
  if (kind === 'platform') {
    const hasPath = Array.isArray(ref.path);
    const editing = state.pathEditTarget === ref;
    if (hasPath) {
      html += `<div class="prop-row"><button id="btn-path-edit" class="prop-btn" style="flex:1">${editing ? 'Done Editing Path' : 'Edit Path (click = add point, drag = move, right-click = delete)'}</button></div>`;
      html += `<div class="prop-row"><button id="btn-path-remove" class="prop-btn" style="flex:1">Remove Path (back to x1 / x2)</button></div>`;
    } else {
      html += `<div class="prop-row"><button id="btn-path-add" class="prop-btn" style="flex:1">Add Path (convert from x1 / x2)</button></div>`;
    }
  }
  _selPanel.innerHTML = html;
  if (kind === 'platform') {
    const hasPath = Array.isArray(ref.path);
    _selPanel.querySelector('#btn-path-add')?.addEventListener('click', () => {
      // Seed a sensible starting 2-point path from today's x1/x2 sweep so
      // converting doesn't throw away the platform's existing route.
      const x1 = ref.x1 ?? ref.x; const x2 = ref.x2 ?? (ref.x + (ref.w || 96));
      ref.path = [{ x: x1, y: ref.y }, { x: x2, y: ref.y }];
      ref.pathMode = 'pingpong';
      state.dirty = true;
      PlatformPath.beginPathEdit(ref);
    });
    _selPanel.querySelector('#btn-path-remove')?.addEventListener('click', () => {
      if (state.pathEditTarget === ref) PlatformPath.endPathEdit();
      delete ref.path;
      delete ref.pathMode;
      state.dirty = true;
      notify();
    });
    _selPanel.querySelector('#btn-path-edit')?.addEventListener('click', () => {
      if (state.pathEditTarget === ref) PlatformPath.endPathEdit();
      else PlatformPath.beginPathEdit(ref);
    });
  }
  _selPanel.querySelectorAll('[data-key]').forEach(el => {
    el.addEventListener('change', () => {
      const vt = el.dataset.vtype;
      if (vt === 'number') ref[el.dataset.key] = Number(el.value);
      else if (vt === 'bool') ref[el.dataset.key] = el.checked;
      else if (vt === 'sel') {
        // Placeholder selected -> DELETE the key rather than storing null. An
        // absent `style` is what makes a level byte-identical to a pre-fence one;
        // writing `style: null` would show up in every diff and in the manifest.
        if (el.value === '') delete ref[el.dataset.key];
        else ref[el.dataset.key] = el.value;
        // AKI 27 Task 3: switching a plain platform to 'charge-platform' in the
        // Inspector revealed a charge field with NOTHING in it -- the key only
        // ever got written on placement. The default now comes from the same
        // charge table the palette uses. Only fills an ABSENT value: a number
        // Chief (or a level file) already set is never overwritten.
        if (el.dataset.key === 'kind' && ref.kind === 'charge-platform' && ref.charge == null) {
          ref.charge = defaultChargeFor('charge-platform');
        }
      }
      else ref[el.dataset.key] = el.value;
      state.dirty = true; notify();
    });
  });
}

subscribe(() => _refreshSelectedProps());
subscribe(() => _refreshBgInspector());

// ── §7 Background inspector ────────────────────────────────────────────────
const _BG_BASE = 'assets/bg/night-city-rail/night-city-rail-v1/';
const _BG_PACK_INFO = {
  'night-city-rail': {
    img:  _BG_BASE + '01-sky.png',
    desc: 'Night City Rail — 4 parallax layers: sky, track, train, front skyline',
    // AKI_18: source image per offset-able layer, used only for the Builder's
    // approximate stacked preview. src_scroll/background.js owns the real
    // filenames/factors at runtime — this list exists purely for the thumbnail.
    layers: {
      sky:   _BG_BASE + '01-sky.png',
      mid:   _BG_BASE + '03-midground-skyline.png',
      track: _BG_BASE + '04-elevated-track.png',
      front: _BG_BASE + '06-dark-front-skyline.png',
    },
  },
  // MIOR District (12-27): src_scroll/background.js initMior owns the real layers.
  'mior-district': {
    img:  'assets/bg/mior-district/far.png',
    desc: 'MIOR District — 3 parallax layers: far city, mid towers, near skyline',
    layers: {
      sky:   'assets/bg/mior-district/far.png',
      mid:   'assets/bg/mior-district/mid.png',
      front: 'assets/bg/mior-district/near.png',
    },
  },
};

// AKI_18: preview-box height in CSS px (matches #tp-bg-stack in editor.html)
// divided by the game's logical height — converts a level-space pixel
// offset into a proportional shift inside the small stacked preview.
const _BG_STACK_H = 90;
const _BG_GAME_H  = 450;

function _bgOffsetRowsHtml() {
  return BG_OFFSET_LAYERS.map(({ key, label }) => `
    <div class="tp-bg-offset-row" data-layer="${key}">
      <label class="tp-bg-hide-label" title="Hide this layer">
        <input type="checkbox" class="tp-bg-hide-input" data-layer="${key}">
      </label>
      <span class="tp-bg-offset-label">${label}</span>
      <button type="button" class="tp-bg-offset-step" data-layer="${key}" data-delta="-8">−8</button>
      <input type="number" class="tp-bg-offset-input" data-layer="${key}" step="1">
      <button type="button" class="tp-bg-offset-step" data-layer="${key}" data-delta="8">+8</button>
    </div>`).join('');
}

function _applyBackgroundOffset(key, value) {
  const n = Math.round(Number(value) || 0);
  const action = Actions.setBackgroundOffset(state.level, key, n);
  if (action) History.apply(action);
  else _refreshBgInspector(); // value unchanged (e.g. re-typed same number) — resync inputs
}

function _applyBackgroundLayerHidden(key, hidden) {
  const action = Actions.setBackgroundLayerHidden(state.level, key, hidden);
  if (action) History.apply(action);
  else _refreshBgInspector(); // no-op (checkbox already matched state) — resync
}

function _wireBgOffsetControls() {
  const rows = document.getElementById('tp-bg-offset-rows');
  if (!rows) return;
  rows.innerHTML = _bgOffsetRowsHtml();
  rows.querySelectorAll('.tp-bg-offset-input').forEach(inp => {
    inp.addEventListener('change', () => _applyBackgroundOffset(inp.dataset.layer, inp.value));
  });
  rows.querySelectorAll('.tp-bg-offset-step').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.layer;
      const cur = currentBackgroundOffsets()[key] || 0;
      _applyBackgroundOffset(key, cur + Number(btn.dataset.delta));
    });
  });
  rows.querySelectorAll('.tp-bg-hide-input').forEach(box => {
    box.addEventListener('change', () => _applyBackgroundLayerHidden(box.dataset.layer, box.checked));
  });
  document.getElementById('btn-bg-offsets-reset')?.addEventListener('click', () => {
    for (const { key } of BG_OFFSET_LAYERS) {
      const action = Actions.setBackgroundOffset(state.level, key, 0);
      if (action) History.apply(action);
    }
  });
}

function _refreshBgInspector() {
  if (!tpBgSelect || !tpBgImg || !tpBgDesc) return;
  const active = currentLevelBackground();
  tpBgSelect.value = active || '';
  const info = active ? _BG_PACK_INFO[active] : null;
  const offsetsBox = document.getElementById('tp-bg-offsets');
  if (info) {
    tpBgImg.src = info.img;
    tpBgImg.style.display = 'block';
    tpBgDesc.textContent = info.desc;
  } else {
    tpBgImg.src = '';
    tpBgImg.style.display = 'none';
    tpBgDesc.textContent = 'No background — solid dark fill at runtime.';
  }
  if (!offsetsBox) return;
  if (!info) { offsetsBox.style.display = 'none'; return; }
  offsetsBox.style.display = 'block';
  const offsets = currentBackgroundOffsets();
  const hiddenMap = currentBackgroundLayersHidden();
  const scale = _BG_STACK_H / _BG_GAME_H;
  for (const { key } of BG_OFFSET_LAYERS) {
    const img = document.getElementById('tp-bg-layer-' + key);
    if (img) {
      img.src = info.layers[key] || '';
      img.style.transform = `translateY(${(offsets[key] || 0) * scale}px)`;
      img.style.display   = hiddenMap[key] ? 'none' : '';
    }
    const inp = document.querySelector(`.tp-bg-offset-input[data-layer="${key}"]`);
    if (inp && document.activeElement !== inp) inp.value = offsets[key] || 0;
    const box = document.querySelector(`.tp-bg-hide-input[data-layer="${key}"]`);
    if (box) box.checked = !!hiddenMap[key];
  }
}
if (tpBgSelect) {
  tpBgSelect.addEventListener('change', () => setLevelBackground(tpBgSelect.value || null));
}
for (const name of ['melee', 'bolt']) {
  const box = document.getElementById(`level-ability-${name}`);
  box?.addEventListener('change', () => setLevelAbility(name, box.checked));
  subscribe(() => { if (box) box.checked = state.level?.abilities?.[name] !== false; });
}
_wireBgOffsetControls();

// AKI_26 1.6: per-level Bolt/Melee ability checkboxes (Level Actions panel).
// Missing abilities / missing key both mean "on" per the shared data
// contract with Codex, so both boxes default checked and a fresh level with
// no `abilities` key at all shows both ticked.
const abilityBoltInput  = document.getElementById('ability-bolt-input');
const abilityMeleeInput = document.getElementById('ability-melee-input');
function _applyLevelAbility(key, enabled) {
  const action = Actions.setLevelAbility(state.level, key, enabled);
  if (action) History.apply(action);
  else _refreshAbilitiesInspector(); // no-op (checkbox already matched state) -- resync
}
abilityBoltInput?.addEventListener('change', () => _applyLevelAbility('bolt', abilityBoltInput.checked));
abilityMeleeInput?.addEventListener('change', () => _applyLevelAbility('melee', abilityMeleeInput.checked));
function _refreshAbilitiesInspector() {
  const abilities = state.level?.abilities;
  if (abilityBoltInput)  abilityBoltInput.checked  = !(abilities && abilities.bolt === false);
  if (abilityMeleeInput) abilityMeleeInput.checked = !(abilities && abilities.melee === false);
}
subscribe(() => _refreshAbilitiesInspector());
_refreshAbilitiesInspector();

// ── Tools Panel: collapsible sections ──────────────────────────────
document.querySelectorAll('.tp-hdr').forEach(hdr => {
  hdr.addEventListener('click', () => {
    const body = document.getElementById('tp-' + hdr.dataset.sec);
    if (!body) return;
    const hidden = body.classList.toggle('hidden');
    hdr.classList.toggle('collapsed', hidden);
  });
});

// ── §1 LEVEL nav: prev/next buttons ─────────────────────────────────────────
// Step through the level-select options with guard (same path as the change handler).
document.getElementById('btn-level-prev')?.addEventListener('click', () => {
  if (!levelSelect || levelSelect.options.length === 0) return;
  const cur = Number(levelSelect.value);
  const idx = Math.max(0, cur - 1);
  if (idx === cur) return;
  levelSelect.value = String(idx);
  levelSelect.dispatchEvent(new Event('change'));
});
document.getElementById('btn-level-next')?.addEventListener('click', () => {
  if (!levelSelect || levelSelect.options.length === 0) return;
  const cur = Number(levelSelect.value);
  const max = levelSelect.options.length - 1;
  const idx = Math.min(max, cur + 1);
  if (idx === cur) return;
  levelSelect.value = String(idx);
  levelSelect.dispatchEvent(new Event('change'));
});

// §1 LEVEL nav readout: clicking the readout shows the native level-select briefly
document.getElementById('level-nav-readout')?.addEventListener('click', () => levelSelect?.focus());

// §1 Snapshots chip: opens the same history dialog as btn-history
document.getElementById('btn-snaps-chip')?.addEventListener('click', () => {
  document.getElementById('btn-history')?.click();
});

// ── Icon rail navigation ──────────────────────────────────────────────────────
// Each rail button has data-rail="<anchor-id>"; clicking scrolls the inspector
// panel to that anchor and marks the button active.
document.querySelectorAll('#tools-icon-rail [data-rail]').forEach(btn => {
  btn.addEventListener('click', () => {
    const anchorId = btn.dataset.rail;
    const anchor   = document.getElementById(anchorId);
    const panel    = document.getElementById('tools-panel-content');
    if (anchor && panel) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    // Active state — one button lit at a time
    document.querySelectorAll('#tools-icon-rail [data-rail]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  });
});

// Hook the debounced saver into the state change stream. Fires only when
// state.dirty is true — clean loads don't overwrite the previous recovery.
subscribe(() => { if (state.dirty) _scheduleRecoverySave(); });
// A6 save honesty: warn once when the first dirty edit is made and no save folder is set.
// Only fires when FSA is available — without it, download IS the correct save path.
var _warnedNoFolder = false;
subscribe(function() {
  if (state.dirty && !_warnedNoFolder && !Persistence.getGitHubPat() && Persistence.hasFSA() && !Persistence.saveFolderName()) {
    _warnedNoFolder = true;
    showSaveFlash({ ok: false, message: '\u26A0 No save folder set \u2014 SAVE will DOWNLOAD to Downloads, not write to your Git clone. Set \uD83D\uDCC1 FOLDER first.' });
  }
  if (!state.dirty) _warnedNoFolder = false;
});
// Persistence.save*() flips state.dirty = false on success — clear the
// recovery slot when a level is successfully saved to disk.
subscribe(() => { if (!state.dirty && !_recoverySuppress) _clearRecoverySnapshot(); });

// ── Bootstrap ────────────────────────────────────────────────────────────
async function bootstrap() {
  fitCanvas();
  // Restore inspector-collapsed state from this session (spec §nice-to-have)
  try { if (sessionStorage.getItem(INSP_KEY) === '1') editorRoot.classList.add('inspector-collapsed'); } catch {}
  mountAssetBrowser(sidebar);
  try {
    await loadManifest('assets/ASSET_MANIFEST.json');
    // Preload every non-animated asset image so placeTool can read
    // naturalWidth/naturalHeight synchronously as a dimension fallback.
    await preloadManifestImages();
    state.availableLevels = await Persistence.discoverLevels();
    await loadLevel(DEFAULT_LEVEL_URL);
    // A6: capture committed baseline immediately after the clean server fetch.
    _captureCommittedBaseline(state.level);
    // Prefer a previous session's local save over the committed copy.
    // ORDER 005: no IndexedDB restore — the fetched Git JSON is the truth.
    History.clearAll();
    Selection.clearSelection();
    state.dirty = false;
    setTool('pointer');   // everyday editing default per Chief
    refreshUI();
    frame();
    // Present recovery prompt if a snapshot exists. Suppression flag stays
    // true until after the prompt resolves so we don't overwrite the
    // recovery with the freshly-loaded default level.
    logLevelSource('[editor] BUILDER', DEFAULT_LEVEL_URL + (_draftRequested ? '  (review-only draft; SAVE disabled)' : '  (authoritative committed JSON)'), state.level);
    // Snapshot system: wire the UI, then record the freshly-loaded level as the
    // baseline so an immediate SAVE of an unmodified level does not create a
    // pointless "on save" snapshot.
    SnapUI.initSnapshotUI();
    SnapUI.seedBaseline(state.level);
    // Review draft must not be replaced by a recovery snapshot from ordinary Level 1.
    if (!_draftRequested) await _handleRecoveryOnBoot();
    _recoverySuppress = false;
    console.info(`[editor] Boot OK — ${state.availableLevels.length} level(s), FSA save: ${Persistence.hasFSA() ? 'yes' : 'no (download-only)'}`);
  } catch (err) {
    console.error('Editor bootstrap failed:', err);
    ctx.fillStyle = '#f44';
    ctx.font = '14px monospace';
    ctx.fillText('Bootstrap failed: ' + err.message, 20, 40);
    ctx.fillText('Check console.', 20, 60);
  }
}
bootstrap();
