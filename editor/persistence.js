// persistence.js — save / load / new / duplicate for level JSON files.
//
// Browser security note (spec §1): browsers cannot silently overwrite arbitrary
// files. We use a two-tier strategy:
//
//   Tier 1 — File System Access API (Chrome/Edge):
//     First save prompts the user to pick a location via showSaveFilePicker().
//     The FileSystemFileHandle is cached in-memory per session, keyed by level
//     path (the URL that loaded it) or by ephemeral id for NEW/DUPLICATE. Every
//     subsequent SAVE on that level silently overwrites through the handle.
//
//   Tier 2 — Blob download fallback (Firefox/Safari):
//     If FSA is unavailable, generate a Blob and trigger a download. The user
//     saves it manually to src_scroll/levels/. Not a true "save-in-place" but
//     it's honest — no fake success.
//
// Dirty tracking lives in state.js as state.dirty. persistence flips it false
// on successful save; history.js flips it true on any action.
//
// Level discovery for the dropdown: probe fetch(level1.json), level2.json, ...
// stopping at first 404. No filesystem listing needed. NEW/DUPLICATE levels
// are in-memory only until the user manually places the downloaded file into
// src_scroll/levels/ and refreshes.

import { state, notify, loadLevel } from './state.js';
import * as History from './history.js';
import * as Selection from './selection.js';
import * as LocalStore from './localstore.js';

// File handle cache: mapping level-key → FileSystemFileHandle.
// Level-key = state.levelPath for pre-existing files, or a synthetic id
// (`new:<number>`) for NEW/DUPLICATE levels not yet saved anywhere.
const _handles = new Map();

// Directory handle for the levels folder Chief picks on first save.
// Once set, ALL saves silently write levelN.json into this folder — no
// per-file picker. Chief picks src_scroll/levels/ once, done.
let _saveDirHandle = null;
// ORDER 005 diagnostics: why the last folder pick failed (null = no error /
// user cancelled). Lets the UI say WHY instead of appearing to do nothing.
let _lastPickerError = null;

// Tracks which level numbers have already been confirmed for overwrite this
// session. The first save of each level always prompts; repeated saves of the
// same level within the same session skip the prompt (normal iteration loop).
const _sessionConfirmedOverwrites = new Set();

// Tier-1 available? Chrome/Edge yes, Firefox/Safari no.
export function hasFSA() {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}
// Does the browser support the directory-picker flow?
function _hasDirPicker() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

// Ensure we have a writable directory handle to save levels into.
// Chief picks the folder ONCE via the browser's native folder picker; the
// handle is cached for the whole session and every subsequent save writes
// directly, no additional prompts. Returns the handle or null on decline.
async function _ensureSaveDir() {
  // If we already have a handle, verify permission is still granted.
  if (_saveDirHandle) {
    try {
      const q = await _saveDirHandle.queryPermission({ mode: 'readwrite' });
      if (q === 'granted') return _saveDirHandle;
      const r = await _saveDirHandle.requestPermission({ mode: 'readwrite' });
      if (r === 'granted') return _saveDirHandle;
      // Permission revoked — clear and re-pick.
      _saveDirHandle = null;
    } catch { _saveDirHandle = null; }
  }
  // Reuse the folder picked in a PREVIOUS session before prompting again. The
  // handle is persisted in IndexedDB (localstore.js). It comes back with
  // permission state 'prompt', and requestPermission() only grants from a user
  // gesture — this function is only reached from the SAVE click, so that holds.
  const stored = await LocalStore.getDirHandle();
  if (stored) {
    try {
      let p = await stored.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted') p = await stored.requestPermission({ mode: 'readwrite' });
      if (p === 'granted') { _saveDirHandle = stored; return _saveDirHandle; }
    } catch { /* stale handle (folder moved/deleted) — fall through to picker */ }
    await LocalStore.clearDirHandle();
  }

  if (!_hasDirPicker()) { _lastPickerError = 'File System Access API not available in this browser'; return null; }
  try {
    // `id` groups these picks so browsers remember the last-chosen location
    // across editor sessions (Chrome does; result is: after the first pick,
    // future editor reboots open the picker directly at the levels folder).
    _saveDirHandle = await window.showDirectoryPicker({
      id: 'overcharge-levels',
      startIn: 'documents',
      mode: 'readwrite',
    });
    await LocalStore.setDirHandle(_saveDirHandle);
    _lastPickerError = null;
    return _saveDirHandle;
  } catch (err) {
    if (err && err.name === 'AbortError') { _lastPickerError = null; return null; }   // user cancelled
    console.error('[persistence] Directory picker failed:', err);
    _lastPickerError = (err && (err.message || err.name)) || 'unknown picker error';
    return null;
  }
}

// e.g. SecurityError when the editor is loaded inside an embedded webview.
export function lastPickerError() { return _lastPickerError; }

// Public: let the user re-pick the save folder (e.g. moved repo, wrong pick).
export async function chooseSaveFolder() {
  // Clear BOTH in-memory and IndexedDB handles so _ensureSaveDir always
  // shows the native picker — never silently restores the old location.
  _saveDirHandle = null;
  await LocalStore.clearDirHandle();
  return await _ensureSaveDir();
}
// Public: current save folder name for UI display.
// ORDER 005: expose the active folder handle (restore-if-possible, no picker)
// so button handlers can hard-require it before Git-file operations.
export async function currentSaveDir() {
  try { return await _ensureSaveDir(); } catch { return null; }
}

// ORDER 005: delete a level's JSON files from the Git folder and drop it from
// the order manifest. Working-tree deletion only — git history is the undo.
export async function deleteLevelFiles(number) {
  const dir = await _ensureSaveDir();
  if (!dir) return { ok: false, message: 'No Git folder set.' };
  let removed = [];
  const canonical = `level${number}.json`;
  try { await dir.removeEntry(canonical); removed.push(canonical); }
  catch (err) { if (err?.name !== 'NotFoundError') return { ok: false, message: `Could not delete ${canonical}: ${err.message}` }; }
  // Descriptive variants: any other JSON whose parsed number matches.
  try {
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file' || !/\.json$/i.test(entry.name)) continue;
      if (entry.name === canonical || entry.name === LEVELS_MANIFEST) continue;
      try {
        const data = JSON.parse(await (await entry.getFile()).text());
        if (data.number === number) { await dir.removeEntry(entry.name); removed.push(entry.name); }
      } catch { /* non-level JSON — leave it alone */ }
    }
  } catch { /* enumeration failed — canonical removal already done */ }
  try { await removeFromLevelOrder(number); } catch { /* manifest may not exist */ }
  if (removed.length === 0) return { ok: false, message: `No files for level ${number} found in the folder.` };
  return { ok: true, message: `Deleted ${removed.join(' + ')} from the Git folder.` };
}

export function saveFolderName() {
  return _saveDirHandle ? _saveDirHandle.name : null;
}

// A NAME IS NOT PERMISSION. `saveFolderName()` returns the cached handle's name
// even when the browser has revoked write access — which happens on every browser
// restart, and always in an incognito window. The COMMIT & PUSH pre-flight used
// the name alone, so it passed, the write then went nowhere, and Chief refreshed
// into an unchanged game. He lost a full night to this: edits lived in the editor
// only, the publish reported "remote SHA unchanged" because there was genuinely
// nothing to commit, and nothing in the chain said which link had failed.
//
// Returns: 'granted' | 'prompt' | 'none'.  Never throws — a permission check that
// throws would reintroduce the silent failure it exists to prevent.
export async function saveFolderReady() {
  if (!_saveDirHandle) return 'none';
  try {
    const q = await _saveDirHandle.queryPermission?.({ mode: 'readwrite' });
    return q === 'granted' ? 'granted' : 'prompt';
  } catch {
    return 'prompt';
  }
}

// ── Level discovery (dropdown population) ────────────────────────────────
// Two paths:
//   • Chief has picked a save folder (Chrome, cached directory handle) →
//     enumerate every *.json in that folder. This makes custom-named saves
//     like 847291_WIRED_SPIRE.json show up in the dropdown.
//   • No directory handle (fresh session, Firefox, Safari) → fall back to
//     probing levelN.json in src_scroll/levels/ so bundled levels always
//     appear even before Chief picks a folder.
// Each entry: { source, name, number, path?, handle? }.
export async function discoverLevels() {
  const found = [];

  // Tier 1: enumerate the chosen save folder.
  if (_saveDirHandle && typeof _saveDirHandle.values === 'function') {
    try {
      const q = await _saveDirHandle.queryPermission?.({ mode: 'read' });
      if (q === 'granted' || q === undefined) {
        for await (const entry of _saveDirHandle.values()) {
          if (entry.kind !== 'file' || !/\.json$/i.test(entry.name)) continue;
          try {
            const file = await entry.getFile();
            const text = await file.text();
            const data = JSON.parse(text);
            found.push({
              source:  'dir',
              handle:  entry,
              name:    data.name || entry.name.replace(/\.json$/i, ''),
              number:  data.number ?? 999,
              filename: entry.name,
            });
          } catch { /* malformed JSON — skip silently */ }
        }
      }
    } catch { /* handle revoked — fall through to bundled probe */ }
  }

  // Tier 2: bundled level probe. Only used to append levels not already
  // discovered from the save folder (so Chief's local edits win).
  const seen = new Set(found.map(f => (f.name || '') + '|' + (f.number || '')));
  for (let i = 1; i <= 20; i++) {
    const path = `src_scroll/levels/level${i}.json`;
    try {
      const res = await fetch(path, { cache: 'no-store' });
      if (!res.ok) break;
      const data = await res.json();
      const key = (data.name || `Level ${i}`) + '|' + (data.number ?? i);
      if (seen.has(key)) continue;
      found.push({
        source: 'bundled',
        path,
        name:   data.name || `Level ${i}`,
        number: data.number ?? i,
      });
    } catch { break; }
  }

  // ORDER 005: IndexedDB is NOT an authored-level source. Git-tracked JSON
  // (the chosen folder = the local clone's src_scroll/levels, or the served
  // committed copies) is the ONLY place levels live. Browser storage keeps
  // only preview/recovery/snapshot state.

  // Sort by the Git-tracked manifest order; unknown levels append after.
  const manifest = await loadLevelOrder();
  const pos = new Map(manifest.order.map((e, i) => [e.number, i]));
  found.sort((a, b) =>
    (pos.get(a.number) ?? 900 + (a.number || 0)) -
    (pos.get(b.number) ?? 900 + (b.number || 0)));
  return found;
}

// ── Level-order manifest (Git-tracked project data) ──────────────────────
// src_scroll/levels/levels.json is the ONE place level order lives. The
// Builder shows/edits it and the runtime's progression + [ / ] use it.
// Never inferred from browser state or filename accidents.
export const LEVELS_MANIFEST = 'levels.json';

export async function loadLevelOrder() {
  // Prefer the live file in the chosen Git folder, else the served copy.
  if (_saveDirHandle) {
    try {
      const fh   = await _saveDirHandle.getFileHandle(LEVELS_MANIFEST);
      const data = JSON.parse(await (await fh.getFile()).text());
      if (Array.isArray(data.order)) return data;
    } catch { /* fall through to fetch */ }
  }
  try {
    const res = await fetch('src_scroll/levels/' + LEVELS_MANIFEST, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.order)) return data;
    }
  } catch { /* no manifest yet */ }
  return { _schema: 'overcharge-levels-manifest@1', order: [] };
}

// Write the manifest into the chosen Git folder, then read it back to verify.
// Returns { ok, message }. Requires the folder — order edits are project data
// and MUST land in Git, so there is no browser-storage fallback by design.
export async function writeLevelOrder(manifest) {
  const dir = await _ensureSaveDir();
  if (!dir) return { ok: false, message: 'Set the FOLDER (src_scroll/levels in your Git clone) first.' };
  const json = JSON.stringify(manifest, null, 2);
  try {
    const fh = await dir.getFileHandle(LEVELS_MANIFEST, { create: true });
    const w  = await fh.createWritable();
    await w.write(json); await w.close();
    const back = await (await (await dir.getFileHandle(LEVELS_MANIFEST)).getFile()).text();
    if (back !== json) return { ok: false, message: 'Manifest write verification FAILED — file on disk does not match.' };
    return { ok: true, message: `Level order saved + verified (${LEVELS_MANIFEST}) — commit & push to publish.` };
  } catch (err) {
    return { ok: false, message: 'Manifest write failed: ' + err.message };
  }
}

// Ensure the given level is present in the manifest (appends at the end).
// Only writes when something changed AND a folder is set; returns quietly
// otherwise so plain saves never hard-fail on manifest bookkeeping.
export async function ensureInLevelOrder(L) {
  // A13.3: update name of an EXISTING entry only. New levels are NOT silently
  // appended — Chief adds them via an explicit action (addToLevelOrder).
  if (!L || L.number == null || !_saveDirHandle) return null;
  const manifest = await loadLevelOrder();
  const hit = manifest.order.find(e => e.number === L.number);
  if (!hit) return null;           // not registered yet — no silent append
  if (hit.name === (L.name || hit.name)) return null;
  hit.name = L.name || hit.name;
  return writeLevelOrder(manifest);
}

// Explicitly register a new level in the manifest. Called only on Chief action.
export async function addToLevelOrder(L) {
  if (!L || L.number == null || !_saveDirHandle) return null;
  const manifest = await loadLevelOrder();
  if (manifest.order.find(e => e.number === L.number)) return null; // already there
  manifest.order.push({ number: L.number, name: L.name || `LEVEL ${L.number}`, file: `level${L.number}.json` });
  return writeLevelOrder(manifest);
}

// Move a level up/down in the Git-tracked order. delta = -1 (earlier) | +1.
export async function moveLevelInOrder(number, delta) {
  const manifest = await loadLevelOrder();
  const i = manifest.order.findIndex(e => e.number === number);
  if (i < 0) return { ok: false, message: `Level ${number} is not in the manifest — SAVE it first.` };
  const j = i + delta;
  if (j < 0 || j >= manifest.order.length) return { ok: false, message: 'Already at that end of the order.' };
  [manifest.order[i], manifest.order[j]] = [manifest.order[j], manifest.order[i]];
  return writeLevelOrder(manifest);
}

export function removeFromLevelOrder(number) {
  return loadLevelOrder().then(manifest => {
    const before = manifest.order.length;
    manifest.order = manifest.order.filter(e => e.number !== number);
    if (manifest.order.length === before) return null;
    return writeLevelOrder(manifest);
  });
}

// Load a level entry produced by discoverLevels(). Returns the loaded level
// object or null on failure. Handles both directory-handle-backed entries
// and legacy bundled-path entries.
export async function loadLevelEntry(entry) {
  if (!entry) return null;
  try {
    let data;
    if (entry.source === 'dir' && entry.handle) {
      const file = await entry.handle.getFile();
      data = JSON.parse(await file.text());
      state.levelPath = 'dir:' + entry.filename;    // sentinel — save uses dir handle
    } else if (entry.path) {
      const res = await fetch(entry.path, { cache: 'no-store' });
      if (!res.ok) return null;
      data = await res.json();
      state.levelPath = entry.path;
    } else return null;
    state.level = data;
    state.camera.x = 0; state.camera.y = 0;
    state.dirty = false;
    notify();
    return data;
  } catch (err) { console.error('[persistence] loadLevelEntry failed:', err); return null; }
}

// ── ORDER 005 ────────────────────────────────────────────────────────────
// The IndexedDB level mirror is GONE. Git-tracked JSON in the chosen folder
// (the local clone's src_scroll/levels) is the only authored level store.
// The two-laptop flow is: Builder SAVE → git commit/push → other laptop
// pulls → Builder loads the same JSON. IndexedDB keeps only the folder
// handle (a machine-local capability, not level data) and edit snapshots.

// ── Save ─────────────────────────────────────────────────────────────────
// Returns { ok, method, message }. Never throws. Never fakes success.
export async function saveCurrentLevel() {
  const L = state.level;
  if (!L) return { ok: false, method: 'none', message: 'No level loaded.' };
  // AKI 27: the named Level 1 draft must NEVER save over canonical level1.json.
  if (state.levelPath === 'src_scroll/levels/level1_vertical.json')
    return { ok: false, method: 'review-draft', message: 'Review-only vertical draft: SAVE is disabled to protect level1.json.' };
  const json = JSON.stringify(L, null, 2);
  const filename = _levelFilename(L);

  // ── Preferred path: write into the chosen save folder ────────────────
  // Chief picks the folder once (via native folder picker). Subsequent
  // saves for every level silently write levelN.json into it. No per-file
  // picker after first pick.
  const dir = await _ensureSaveDir();
  if (dir) {
    try {
      // ── Overwrite guard ───────────────────────────────────────────────
      // Check whether the canonical file already exists BEFORE writing.
      // "canonical" is derived further down — compute it early for the check.
      const earlyCanonical = L.number != null ? `level${L.number}.json` : null;
      const checkFile = earlyCanonical || filename;
      const sessionKey = L.number != null ? L.number : checkFile;
      if (!_sessionConfirmedOverwrites.has(sessionKey)) {
        let alreadyExists = false;
        try {
          await dir.getFileHandle(checkFile);   // no { create: true } — throws if missing
          alreadyExists = true;
        } catch (existErr) {
          if (existErr && existErr.name !== 'NotFoundError') throw existErr;
        }
        if (alreadyExists) {
          const ok = await _confirmOverwrite(L.name || filename, checkFile);
          if (!ok) {
            return { ok: false, method: 'fsa-dir', message: 'Save cancelled — existing file kept.' };
          }
          _sessionConfirmedOverwrites.add(sessionKey);
        }
      }
      // ── A13.2: write canonical levelN.json ONLY ────────────────────────────────────
      // The runtime only loads level<N>.json. Descriptive-name twins diverge
      // silently when the level name changes and are never read by the game.
      const canonical = L.number != null ? `level${L.number}.json` : filename;
      const fh = await dir.getFileHandle(canonical, { create: true });
      const w  = await fh.createWritable();
      await w.write(json);
      await w.close();
      // ── ORDER 005: VERIFY the canonical file actually landed ─────────
      // Read the just-written file back and byte-compare. A save that did
      // not produce the exact canonical levelN.json is a FAILED save —
      // never report a fake "saved" state.
      const back = await (await (await dir.getFileHandle(canonical)).getFile()).text();
      if (back !== json) {
        return { ok: false, method: 'fsa-dir',
          message: `SAVE FAILED verification — ${canonical} on disk does not match the editor. Nothing marked saved.` };
      }
      state.dirty = false;
      state.lastSavedAt = Date.now();
      state.levelPath = 'dir:' + canonical;
      // Sync the manifest name if this level is already registered.
      // New levels are NOT auto-appended — Chief adds them explicitly (A13.3).
      try { await ensureInLevelOrder(L); } catch (err) { console.warn('[editor] manifest sync:', err.message); }
      notify();
      return { ok: true, method: 'fsa-dir',
        message: `Saved + verified: ${dir.name}/${canonical} — commit & push to publish.` };
    } catch (err) {
      // Permission revoked / disk full / whatever — clear the dir and try
      // the per-file picker below as a last-ditch effort.
      console.error('[persistence] Directory write failed, falling back:', err);
      _saveDirHandle = null;
    }
  }

  // ── Legacy tier: per-file showSaveFilePicker ────────────────────────
  // Only used if the browser doesn't support showDirectoryPicker
  // (Firefox/Safari today), OR Chief cancelled the folder pick above.
  const key = state.levelPath || `new:${L.number ?? 'x'}`;
  if (hasFSA()) {
    let handle = _handles.get(key);
    if (!handle) {
      try {
        handle = await window.showSaveFilePicker({
          id: 'overcharge-levels',
          startIn: 'documents',
          suggestedName: filename,
          types: [{ description: 'Level JSON', accept: { 'application/json': ['.json'] } }],
        });
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { ok: false, method: 'fsa', message: 'Save cancelled.' };
        }
      }
    }
    if (handle) {
      try {
        const w = await handle.createWritable();
        await w.write(json);
        await w.close();
        _handles.set(key, handle);
        state.dirty = false;
        state.lastSavedAt = Date.now();
        notify();
        return { ok: true, method: 'fsa',
          message: `Saved to ${handle.name} — WARNING: not the Git levels folder; use FOLDER so saves land in src_scroll/levels.` };
      } catch (err) {
        _handles.delete(key);
        console.error('[persistence] FSA write failed, falling back:', err);
      }
    }
  }

  // ── Final tier: Blob download ───────────────────────────────────────
  // Firefox/Safari, or when both prior paths failed. Chief manually places
  // the downloaded file into src_scroll/levels/.
  try {
    const blob = new Blob([json], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    // ORDER 005: a download is NOT a save into the Git folder. The editor
    // stays dirty and says so — no fake "saved" state.
    notify();
    return { ok: false, method: 'download',
      message: `Downloaded ${filename} only — NOT saved to Git. Place it in src_scroll/levels/ and commit, or set FOLDER.` };
  } catch (err) {
    console.error('[persistence] Blob download failed:', err);
    return { ok: false, method: 'error', message: 'Save failed: ' + err.message };
  }
}

// ── New Level ────────────────────────────────────────────────────────────
// Creates an empty level per canonical schema. Prompts user for name + number.
// Warns if current has unsaved changes.
export async function newLevel() {
  if (!await _confirmDiscardIfDirty('Discard unsaved changes and start a new level?')) return false;

  const number = _promptNumber('New level number:', _suggestNextNumber());
  if (number === null) return false;
  const name = (window.prompt('New level name:', `LEVEL ${number}`) || '').trim() || `LEVEL ${number}`;

  const empty = _canonicalEmptyLevel(name, number);
  _loadInMemory(empty, `new:${number}`);
  return true;
}

// ── Duplicate Level ──────────────────────────────────────────────────────
// Deep-clones current level so edits to the copy never mutate the original.
// Prompts for new name + number.
export async function duplicateLevel() {
  const L = state.level;
  if (!L) return false;
  if (!await _confirmDiscardIfDirty('Discard unsaved changes before duplicating?')) return false;

  const clone = structuredClone(L);
  const number = _promptNumber('New level number:', _suggestNextNumber());
  if (number === null) return false;
  const suggestedName = clone.name ? `${clone.name} (copy)` : `LEVEL ${number}`;
  const name = (window.prompt('New level name:', suggestedName) || '').trim() || suggestedName;
  clone.number = number;
  clone.name = name;

  _loadInMemory(clone, `new:${number}`);
  return true;
}

// ── Switch to a discovered level (dropdown change) ───────────────────────
// Accepts either an entry object from discoverLevels() OR a legacy string
// path (bundled fetch). If Chief has an unsaved-dirty state, prompts first.
export async function switchToLevel(entryOrPath) {
  const entry = (typeof entryOrPath === 'string')
    ? { source: 'bundled', path: entryOrPath }
    : entryOrPath;
  const key = entry.source === 'dir' ? ('dir:' + entry.filename) : entry.path;
  if (state.levelPath === key) return true;
  if (!await _confirmDiscardIfDirty('Discard unsaved changes and switch level?')) return false;
  const data = await loadLevelEntry(entry);
  if (!data) return false;
  History.clearAll();
  Selection.clearSelection();
  state.dirty = false;
  notify();
  return true;
}

// ── Load a level object directly (used by the generator) ────────────────
// Non-destructive: prompts to discard unsaved changes first. On accept,
// swaps in the given level as if it were a NEW/DUPLICATE. Chief can then
// SAVE AS or regenerate.
export async function loadInMemoryLevel(levelObj, opts = {}) {
  const label = opts.confirmMessage || 'Discard unsaved changes and load this level?';
  if (!await _confirmDiscardIfDirty(label)) return false;
  const key = opts.syntheticKey || `generated:${levelObj?.number ?? Date.now()}`;
  _loadInMemory(levelObj, key);
  return true;
}

// ── Helpers ──────────────────────────────────────────────────────────────

// Build the filename for a level. Preferred shape per Chief:
//   <seed>_<sanitized_name>.json     (for generator-produced levels)
// Fallback for hand-authored levels that never had a seed:
//   <number>_<sanitized_name>.json
// Sanitization: whitespace → underscore, only [A-Za-z0-9_-] survives, ≤64
// chars. Names with unusual characters degrade gracefully to a stub.
function _levelFilename(L) {
  const rawName = (L && L.name) ? String(L.name) : 'LEVEL';
  const cleanName = rawName
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 64) || 'LEVEL';
  // Seed comes from the generator (level.generated.seed). Hand-authored
  // levels use their level number as the ID slot.
  const idPart = (L && L.generated && typeof L.generated.seed === 'number')
    ? L.generated.seed
    : (L && L.number != null ? L.number : Date.now());
  return `${idPart}_${cleanName}.json`;
}
function _canonicalEmptyLevel(name, number) {
  return {
    name, number,
    cols: 100,
    tiles: new Array(14 * 100).fill(0),
    playerStart: { x: 64, y: 194 },
    decorations: [],
    sources:     [],
    gates:       [],
    switches:    [],
    checkpoints: [],
    platforms:   [],
    enemies:     [],
  };
}

function _loadInMemory(levelObj, syntheticKey) {
  state.level = levelObj;
  state.levelPath = null;                 // in-memory only; save assigns a real path
  state.dirty = true;                     // freshly created, unsaved
  state.camera.x = 0;
  state.camera.y = 0;
  History.clearAll();
  Selection.clearSelection();
  _handles.delete(syntheticKey);          // ensure first save prompts for location
  notify();
}

function _suggestNextNumber() {
  if (Array.isArray(state.availableLevels) && state.availableLevels.length > 0) {
    return Math.max(...state.availableLevels.map(l => l.number || 0)) + 1;
  }
  return (state.level?.number ?? 0) + 1;
}

function _promptNumber(msg, def) {
  const s = window.prompt(msg, String(def));
  if (s === null) return null;
  const n = parseInt(s.trim(), 10);
  if (!Number.isFinite(n) || n < 1) { window.alert('Level number must be a positive integer.'); return null; }
  return n;
}

// Overwrite-confirmation dialog. Uses the same <dialog id="confirm-dialog">
// as _confirmDiscardIfDirty; title and body are swapped to reflect context.
// Returns true if Chief chose to overwrite, false to cancel.
async function _confirmOverwrite(levelName, canonical) {
  const msg = `${canonical} already exists (${levelName}). Overwrite it?`;

  const dialog = typeof document !== 'undefined' && document.getElementById('confirm-dialog');
  const titleEl = typeof document !== 'undefined' && document.getElementById('confirm-title');
  const bodyEl  = typeof document !== 'undefined' && document.getElementById('confirm-body');
  const okBtn  = typeof document !== 'undefined' && document.getElementById('confirm-ok');
  const cxBtn  = typeof document !== 'undefined' && document.getElementById('confirm-cancel');

  if (!dialog || !okBtn || !cxBtn || typeof dialog.showModal !== 'function') {
    return window.confirm(msg);
  }

  if (titleEl) titleEl.textContent = 'Overwrite file?';
  if (bodyEl)  bodyEl.textContent  = msg;
  if (okBtn)   okBtn.textContent   = 'Overwrite';

  return new Promise((resolve) => {
    const cleanup = (v) => {
      okBtn.removeEventListener('click', onOk);
      cxBtn.removeEventListener('click', onCancel);
      dialog.removeEventListener('close', onClose);
      if (okBtn) okBtn.textContent = 'OK';   // restore default label
      try { if (dialog.open) dialog.close(); } catch {}
      resolve(v);
    };
    const onOk     = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onClose  = () => cleanup(false);   // Esc / backdrop dismiss = cancel
    okBtn.addEventListener('click', onOk);
    cxBtn.addEventListener('click', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

// In-page confirm using <dialog id="confirm-dialog"> so browser popup-block
// permissions can't silently kill our flows. Falls back to window.confirm
// only if the dialog element is missing from the page.
async function _confirmDiscardIfDirty(msg) {
  if (!state.dirty) return true;

  const dialog = typeof document !== 'undefined' && document.getElementById('confirm-dialog');
  const titleEl = typeof document !== 'undefined' && document.getElementById('confirm-title');
  const bodyEl  = typeof document !== 'undefined' && document.getElementById('confirm-body');
  const okBtn  = typeof document !== 'undefined' && document.getElementById('confirm-ok');
  const cxBtn  = typeof document !== 'undefined' && document.getElementById('confirm-cancel');

  if (!dialog || !okBtn || !cxBtn || typeof dialog.showModal !== 'function') {
    // Fallback for browsers without <dialog> support or missing DOM.
    return window.confirm(msg);
  }

  if (titleEl) titleEl.textContent = '⚠ UNSAVED CHANGES';
  if (bodyEl)  bodyEl.textContent  = msg;

  return new Promise((resolve) => {
    const cleanup = (v) => {
      okBtn.removeEventListener('click', onOk);
      cxBtn.removeEventListener('click', onCancel);
      dialog.removeEventListener('close', onClose);
      try { if (dialog.open) dialog.close(); } catch {}
      resolve(v);
    };
    const onOk     = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onClose  = () => cleanup(false);   // Esc / backdrop dismiss = cancel
    okBtn.addEventListener('click', onOk);
    cxBtn.addEventListener('click', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

// ── GitHub API direct publish ─────────────────────────────────────────────
// Pushes a level JSON directly to GitHub via the Contents API, so the editor
// works as a publish tool from any browser on any machine — no git, no local
// clone required. Token is stored in localStorage (never sent anywhere else).
const _GH_REPO   = 'kiotdstudios/overcharge';
const _GH_BRANCH = 'agent/orcha-gameplay';

export function getGitHubPat()      { return localStorage.getItem('overcharge_gh_pat') || ''; }
export function setGitHubPat(token) {
  if (token) localStorage.setItem('overcharge_gh_pat', token);
  else        localStorage.removeItem('overcharge_gh_pat');
}

// Save-in-flight lock — prevents overlapping PUTs from a double-click or a
// second save firing while one is still in flight. Exported so main.js can
// disable the SAVE button for the same window instead of just trusting state.
let _publishing = false;
export function isPublishing() { return _publishing; }

// Last SHA we successfully wrote per level number, so a 409 retry can tell
// "stale read of our own prior write" apart from "someone else changed it".
const _lastWrittenSha = new Map();

export async function pushLevelToGitHub(levelJson, levelNumber) {
  if (state.levelPath === 'src_scroll/levels/level1_vertical.json')
    return { ok: false, message: 'Review-only vertical draft: publishing over level1.json is disabled.' };
  const pat = getGitHubPat();
  if (!pat) return { ok: false, message: 'No GitHub token — click 🔑 TOKEN and paste your PAT (needs repo scope).' };
  if (_publishing) return { ok: false, message: 'A save is already in progress — wait for it to finish.' };

  _publishing = true;
  try {
    return await _pushLevelToGitHubOnce(levelJson, levelNumber, pat, /*retriesLeft*/ 1);
  } finally {
    _publishing = false;
  }
}

async function _fetchRemoteSha(apiUrl, headers) {
  // cache: 'no-store' + a unique query value defeats both the browser HTTP
  // cache and any intermediate cache in front of the GitHub API — the exact
  // gap that let a stale blob SHA cause spurious 409s (CHIEF_CACHE_BUG).
  const bust = `${apiUrl}?ref=${_GH_BRANCH}&_=${Date.now()}`;
  const r = await fetch(bust, { headers, cache: 'no-store' });
  if (r.ok) {
    const j = await r.json();
    return { ok: true, sha: j.sha, content: j.content };
  }
  if (r.status === 404) return { ok: true, sha: null, content: null };
  // Chief 2026-12-24: a dead token surfaced here as "GitHub API error 401 fetching SHA",
  // because this GET is the first request of every save. Name the real cause.
  const auth = _authFailureMessage(r.status);
  if (auth) return { ok: false, message: auth };
  return { ok: false, message: `GitHub API error ${r.status} reading the current version of the level.` };
}

// 401/403 mean the token, not the level, is the problem. Shared by the version
// read and the write so a bad token reads the same at either step. Returns null
// for any other status.
function _authFailureMessage(status) {
  if (status === 401) return 'Token rejected (401) — regenerate your PAT and update it with 🔑 TOKEN. Your edits are not lost.';
  if (status === 403) return `GitHub refused access (403) — the token needs write access to ${_GH_REPO} ` +
    '(classic: repo scope; fine-grained: Contents read and write), or the API rate limit was hit. Your edits are not lost.';
  return null;
}

async function _doPut(apiUrl, headers, levelJson, levelNumber, sha) {
  const bytes = new TextEncoder().encode(levelJson);
  const b64   = btoa(String.fromCharCode(...bytes));
  const body  = { message: `level${levelNumber}: save from Builder`, content: b64, branch: _GH_BRANCH };
  if (sha) body.sha = sha;
  const r = await fetch(apiUrl, { method: 'PUT', headers, body: JSON.stringify(body) });
  return { r, j: r.ok ? await r.json() : await r.json().catch(() => ({})) };
}

async function _pushLevelToGitHubOnce(levelJson, levelNumber, pat, retriesLeft) {
  const filename = `level${levelNumber}.json`;
  const apiUrl   = `https://api.github.com/repos/${_GH_REPO}/contents/src_scroll/levels/${filename}`;
  const headers  = { Authorization: `token ${pat}`, Accept: 'application/vnd.github.v3+json', 'Content-Type': 'application/json' };

  // Fetch current SHA fresh, no cache. Never reuse a blob SHA left over from
  // a previous save, from main, or from localStorage - GET and PUT branch
  // must both be _GH_BRANCH (agent/orcha-gameplay), and the SHA used in the
  // PUT must be the one this GET just returned.
  const meta = await _fetchRemoteSha(apiUrl, headers).catch(err => ({ ok: false, message: `Network error: ${err.message}` }));
  if (!meta.ok) return meta;

  let sha = meta.sha;
  let attempt;
  try {
    attempt = await _doPut(apiUrl, headers, levelJson, levelNumber, sha);
  } catch (err) {
    return { ok: false, message: `Push network error: ${err.message}` };
  }
  let { r, j } = attempt;

  while (!r.ok && r.status === 409 && retriesLeft > 0) {
    // Distinguish "our own GET was stale" (safe to retry with the sha we
    // just re-read) from "someone else's save landed since we read" (real
    // conflict - never silently overwrite it). Re-read with no cache.
    const recheck = await _fetchRemoteSha(apiUrl, headers).catch(() => null);
    if (!recheck || !recheck.ok) break;
    const priorWrite = _lastWrittenSha.get(levelNumber);
    const remoteMatchesOurLastWrite = priorWrite && recheck.sha === priorWrite;
    const remoteUnchangedFromOurRead = recheck.sha === sha; // still what we started from
    if (!remoteMatchesOurLastWrite && !remoteUnchangedFromOurRead) break; // genuine external change
    retriesLeft -= 1;
    sha = recheck.sha;
    try {
      attempt = await _doPut(apiUrl, headers, levelJson, levelNumber, sha);
    } catch (err) {
      return { ok: false, message: `Push network error: ${err.message}` };
    }
    ({ r, j } = attempt);
  }

  if (r.ok) {
    const sha7 = j.commit?.sha?.slice(0, 7) || '?';
    if (j.content?.sha) _lastWrittenSha.set(levelNumber, j.content.sha);
    return { ok: true, sha: sha7, message: `✓ Saved to ${_GH_BRANCH} (${sha7}) — Pages deployment pending` };
  }

  const auth = _authFailureMessage(r.status);
  if (auth) return { ok: false, message: auth };
  if (r.status === 409) {
    // Retries exhausted or a genuine external change was detected above.
    // Do NOT overwrite. Keep local edits dirty and surface an explicit conflict.
    return {
      ok: false, conflict: true,
      message: `⚠ Save conflict — ${filename} was changed remotely since you loaded it. ` +
        `Your edits are NOT lost but were NOT published. Reload the level to see the remote version, ` +
        `or export/back up your edits before overwriting.`,
    };
  }
  return { ok: false, message: `GitHub push failed ${r.status}: ${j.message || 'unknown error'}` };
}
