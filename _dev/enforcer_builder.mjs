// Builder suite for the Enforcer (spec enforcer-unit, task 9.6; Req 11.3, 11.4, 11.6, 11.7, 11.9, 11.10).
// Covers: the Manifest entry, the "+ Enforcer" button, the spawn object on a flat level,
// undo/redo of the placement, the 30x46 selection box, the inspector's facing field,
// the Builder copy of the runtime geometry (editor/enforcer-geometry.js vs ENFORCER),
// and Property 12 (Builder save and load keep the Enforcer) through the real
// persistence.js save path into a mock folder and back out through loadLevelEntry.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { flat } from './support/headless.mjs';
import { mulberry32, resolveSeed, int, float, pick, forAll } from './support/prng.mjs';
import { inspect } from 'node:util';
import { ENFORCER, normaliseFacing } from '../src_scroll/enforcer.js';
// Browser stubs on top of headless.mjs, as in save_publish.mjs / enemy_builder.mjs.
globalThis.sessionStorage = { getItem: () => null, setItem() {} };
globalThis.window.confirm = () => true;
globalThis.window.showSaveFilePicker = async () => { throw new Error('stub'); };
Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true, writable: true });
const S = await import('../editor/state.js');
const Selection = await import('../editor/selection.js');
const Tools = await import('../editor/tools.js');
const History = await import('../editor/history.js');
const Actions = await import('../editor/actions.js');
const Persistence = await import('../editor/persistence.js');
const { ENFORCER_GEOMETRY, enforcerFacing, enforcerSpawnObject } = await import('../editor/enforcer-geometry.js');
const { enemyFields } = await import('../editor/inspector-fields.js');

let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
const mainSrc = fs.readFileSync('editor/main.js', 'utf8');

// ── Builder helpers ────────────────────────────────────────────────────────
// _snapGrid and _groundAt are private to main.js. These are line-for-line copies; the
// text checks below pin main.js to the same rule, and the drag re-anchor in tools.js
// (real Builder code) cross-checks that the spawn lands with feet on the floor.
const snapGrid = v => Math.round(v / S.TILE_SIZE) * S.TILE_SIZE;
function groundAt(worldX, worldY, objH) {
  const L = S.state.level;
  if (!L) return Math.round(worldY);
  const col = Math.floor(worldX / S.TILE_SIZE), rows = S.levelRows();
  for (let r = Math.max(0, Math.floor(worldY / S.TILE_SIZE)); r < rows; r++) {
    if (col >= 0 && col < L.cols && S.tileSupportsStanding(L.tiles[r * L.cols + col])) return r * S.TILE_SIZE - objH;
  }
  return Math.round(worldY);
}
const FLOOR_TOP = 14 * S.TILE_SIZE;   // flat(): rows 14+ are solid -> floor top at y=448
function freshLevel(extra = {}) {
  const f = flat();
  S.state.level = { cols: f.cols, tiles: f.tiles.slice(), enemies: [], decorations: [], ...extra };
  S.state.levelPath = null;
  History.clearAll();
  Selection.clearSelection();
}
// What _doSpawn does for 'enforcer': build the object, add it with an undoable action, select it.
function spawnEnforcer(wx, wy) {
  const L = S.state.level;
  const obj = enforcerSpawnObject(wx, wy, snapGrid, groundAt);
  History.apply(Actions.addToArray(L.enemies || (L.enemies = []), obj, 'add_enemy'));
  Selection.selectByKind('enemy', obj);
  return obj;
}

// ── Builder geometry equals the runtime numbers (task 9.3 duplicate) ──────
for (const k of ['W', 'H', 'DRAW_SIZE', 'FEET_ANCHOR', 'ART_OFFSET_X']) {
  check(ENFORCER_GEOMETRY[k] === ENFORCER[k], `ENFORCER_GEOMETRY.${k} (${ENFORCER_GEOMETRY[k]}) equals ENFORCER.${k} (${ENFORCER[k]})`);
}
for (const v of [1, -1, 0, '-1', 'x', undefined, null, -0.5, 2, NaN]) {
  check(enforcerFacing(v) === normaliseFacing(v), `enforcerFacing(${inspect(v)}) equals normaliseFacing`);
}
const facingRun = forAll('enforcerFacing matches normaliseFacing', 200, rng => pick(rng, [
  () => float(rng, -1000, 1000),
  () => int(rng, -5, 5),
  () => String(float(rng, -50, 50)),
  () => ` ${int(rng, -9, 9)} `,
  () => Array.from({ length: int(rng, 0, 4) }, () => pick(rng, ['-', '1', 'a', ' ', '.', 'e', '0'])).join(''),
  () => pick(rng, [-0, Infinity, -Infinity, '', '-0', '-Infinity', '1e3', '-1e-3']),
])(), v => assert.equal(enforcerFacing(v), normaliseFacing(v), `input ${inspect(v)}`));
check(facingRun.runs === 200, `enforcerFacing equals normaliseFacing on 200 random numbers/strings (seed ${facingRun.seed})`);

// ── Manifest entry (Req 11.1, read by the palette) ─────────────────────────
const manifest = JSON.parse(fs.readFileSync('assets/ASSET_MANIFEST.json', 'utf8'));
const entries = manifest.assets.filter(a => a.id === 'enforcer');
check(entries.length === 1, 'manifest has exactly one enforcer entry');
const m = entries[0];
check(m.name === 'Enforcer' && m.category === 'enemy', 'manifest name "Enforcer", category "enemy"');
check(JSON.stringify(m.tags) === JSON.stringify(['enemy', 'mior', 'enforcer', 'spawn']), 'manifest tags enemy, mior, enforcer, spawn');
check(m.path === ENFORCER_GEOMETRY.IDLE_FRAME && fs.existsSync(m.path), 'manifest path is the idle frame 000 and the file exists');
const png = fs.readFileSync(m.path);
check(png.readUInt32BE(16) === m.frame_width && png.readUInt32BE(20) === m.frame_height, `manifest frame size ${m.frame_width}x${m.frame_height} matches the PNG`);
check(m.spawnsKind === 'enforcer', 'manifest spawnsKind is "enforcer"');
check(m.boundingRect?.w === ENFORCER.W && m.boundingRect?.h === ENFORCER.H, 'manifest boundingRect is 30x46');
check(m.generation?.eligible === false, 'manifest generation.eligible is false');
check(typeof m.notes === 'string' && /anchor/i.test(m.notes), 'manifest notes describe the anchor');

// ── Button in editor.html (Req 11.2) ───────────────────────────────────────
const html = fs.readFileSync('editor.html', 'utf8');
const buttons = [...html.matchAll(/<button\b[^>]*\bid="([^"]+)"[^>]*>([^<]*)<\/button>/g)].map(b => ({ id: b[1], text: b[2].trim(), tag: b[0] }));
const bi = buttons.findIndex(b => b.id === 'spawn-enforcer');
check(bi >= 0 && buttons.filter(b => b.id === 'spawn-enforcer').length === 1, 'editor.html has exactly one #spawn-enforcer button');
check(buttons[bi].text === '+ Enforcer', 'the button reads "+ Enforcer"');
check(/class="tp-btn"/.test(buttons[bi].tag), 'the button uses the tp-btn class like the other spawn buttons');
check(bi > 0 && buttons[bi - 1].id === 'spawn-wheel-drone', 'the button sits right after "+ Wheel Drone"');

// ── main.js wiring (text checks: main.js needs a DOM to run) ───────────────
check(/\['spawn-enforcer',\s*'enforcer'\]/.test(mainSrc), 'spawn button list maps spawn-enforcer to kind "enforcer"');
check(/'enforcer':\s*'enemy'/.test(mainSrc), 'kindMap selects a placed Enforcer as an enemy');
check(/kind === 'enforcer'\)\s*\{[\s\S]{0,400}?obj = enforcerSpawnObject\(wx, wy, _snapGrid, _groundAt\);/.test(mainSrc), '_doSpawn builds the Enforcer with enforcerSpawnObject');
check(/function _snapGrid\(v\) \{ return Math\.round\(v \/ TILE_SIZE\) \* TILE_SIZE; \}/.test(mainSrc), "main.js _snapGrid is the suite's grid rule");
check(/fields = enemyFields\(ref\);/.test(mainSrc), 'the enemy inspector renders enemyFields(ref)');

// ── Spawn object on a flat level (Req 11.3, 11.10) ─────────────────────────
freshLevel();
const obj = spawnEnforcer(203, 120);   // click mid-air above the floor, off the grid
check(obj.type === 'enforcer', 'spawn type is "enforcer"');
check(obj.x === 192 && obj.x % S.TILE_SIZE === 0, `spawn x is grid-snapped (203 -> ${obj.x})`);
check(obj.y + ENFORCER.H === FLOOR_TOP, `spawn feet sit on the floor top (y ${obj.y} + 46 = ${FLOOR_TOP})`);
check(obj.patrolLeft === obj.x - 64 && obj.patrolRight === obj.x + 64 + ENFORCER.W, 'patrol range is 64 px either side of the 30 px box');
check(obj.speed === 45 && obj.facing === 1, 'spawn speed 45, facing 1');
check(JSON.stringify(Object.keys(obj).sort()) === JSON.stringify(['facing', 'patrolLeft', 'patrolRight', 'speed', 'type', 'x', 'y']), 'spawn object has no extra fields');
const before = obj.y;
Tools.__testReanchor(new Map([[obj, { x: obj.x, y: obj.y }]]));
check(obj.y === before, "tools.js drag re-anchor agrees the spawn is already grounded");
const seenH = [];
enforcerSpawnObject(100, 50, snapGrid, (x, y, h) => { seenH.push(h); return 0; });
check(seenH.length === 1 && seenH[0] === ENFORCER.H, 'the ground search is asked for a 46 px tall box');

// ── Undo and redo (Req 11.9) ──────────────────────────────────────────────
check(S.state.level.enemies.length === 1 && S.state.level.enemies[0] === obj && S.state.dirty, 'placement adds one enemy and marks the level dirty');
History.undo();
check(S.state.level.enemies.length === 0, 'undo removes the Enforcer');
History.redo();
check(S.state.level.enemies.length === 1 && S.state.level.enemies[0] === obj, 'redo puts the same Enforcer back');

// ── Selection box (Req 11.6) ──────────────────────────────────────────────
const box = Selection.boundingRect('enemy', obj);
check(box.x === obj.x && box.y === obj.y && box.w === 30 && box.h === 46, `selection box is 30x46 at the entry's top-left (${box.w}x${box.h})`);
Selection.selectByKind('enemy', obj);   // what kindMap['enforcer'] = 'enemy' does after a placement
check(Selection.selectedRefs().some(s => s.kind === 'enemy' && s.ref === obj), 'the placed Enforcer is selected as an enemy');

// ── Inspector fields (Req 11.4) ───────────────────────────────────────────
const fields = enemyFields(obj);
const facingField = fields.filter(f => f.key === 'facing');
check(facingField.length === 1 && facingField[0].num === true, 'Enforcer inspector has one numeric facing field');
check(facingField[0].label === 'facing (-1 W, 1 E)', 'facing field label explains -1 W, 1 E');
check(['type', 'x', 'y', 'patrolLeft', 'patrolRight', 'speed'].every(k => fields.some(f => f.key === k)), 'Enforcer inspector keeps the shared enemy fields');
for (const t of ['patrol', 'drain', 'sky-sentry', 'wheel-drone', undefined]) {
  check(!enemyFields({ type: t }).some(f => f.key === 'facing'), `no facing field for enemy type ${t ?? '(none)'}`);
}

// ── Property 12: Builder save and load keep the Enforcer ──────────────────
// **Validates: Requirements 11.7**
// Place through the spawn path at a random grid position, edit patrolLeft/patrolRight/
// speed/facing the way the inspector does (ref[key] = Number(input.value)), SAVE through
// persistence.saveCurrentLevel into a mock folder, then load the file back with
// persistence.loadLevelEntry and compare.
function mockDir() {
  const files = { 'levels.json': JSON.stringify({ _schema: 'overcharge-levels-manifest@1', order: [] }) };
  const fileHandle = name => ({
    kind: 'file', name,
    async getFile() { return { async text() { if (files[name] == null) throw Object.assign(new Error('not found'), { name: 'NotFoundError' }); return files[name]; } }; },
    async createWritable() { let buf = ''; return { async write(d) { buf = d; }, async close() { files[name] = buf; } }; },
  });
  return {
    name: 'mock-levels', _files: files,
    async queryPermission() { return 'granted'; },
    async requestPermission() { return 'granted'; },
    async getFileHandle(name, opts = {}) {
      if (!opts.create && files[name] == null) throw Object.assign(new Error(name + ' not found'), { name: 'NotFoundError' });
      return fileHandle(name);
    },
  };
}
const dir = mockDir();
globalThis.window.showDirectoryPicker = async () => dir;
check(await Persistence.chooseSaveFolder() === dir, 'persistence uses the mock save folder');

async function forAllAsync(name, runs, gen, prop) {
  const seed = resolveSeed();
  const rng = mulberry32(seed);
  for (let i = 0; i < runs; i++) {
    const c = gen(rng, i);
    try { await prop(c); }
    catch (err) {
      throw new Error(`Property "${name}" failed at case ${i} of ${runs} (seed ${seed}; replay with SEED=${seed})\n` +
        `  case: ${inspect(c, { depth: 6, breakLength: 120 })}\n  error: ${err?.message ?? err}`, { cause: err });
    }
  }
  return { seed, runs };
}
const KEYS = ['type', 'x', 'y', 'patrolLeft', 'patrolRight', 'speed', 'facing'];
const p12 = await forAllAsync('Builder save and load keep the Enforcer', 200, (rng, i) => {
  const col = int(rng, 2, 37);
  const x = col * S.TILE_SIZE;
  return {
    number: 1000 + i,
    wx: x + float(rng, -15.9, 15.9),
    wy: float(rng, 0, FLOOR_TOP - 1),
    edits: {
      patrolLeft: int(rng, x - 400, x),
      patrolRight: int(rng, x + 30, x + 430),
      speed: int(rng, 1, 200),
      facing: pick(rng, [-1, 1, -1, 1, 0, 2, -3, int(rng, -9, 9)]),
    },
  };
}, async c => {
  freshLevel({ number: c.number, name: `ENFORCER PBT ${c.number}` });
  const e = spawnEnforcer(c.wx, c.wy);
  assert.equal(e.x % S.TILE_SIZE, 0, 'spawn x on the grid');
  const inspectorKeys = new Set(enemyFields(e).filter(f => f.num).map(f => f.key));
  for (const [k, v] of Object.entries(c.edits)) {
    assert.ok(inspectorKeys.has(k), `${k} is an inspector number field`);
    e[k] = Number(String(v));   // the inspector's change handler for vtype "number"
  }
  const expected = Object.fromEntries(KEYS.map(k => [k, e[k]]));
  const r = await Persistence.saveCurrentLevel();
  assert.ok(r.ok, `save ok: ${r.message}`);
  const filename = `level${c.number}.json`;
  const loaded = await Persistence.loadLevelEntry({ source: 'dir', handle: await dir.getFileHandle(filename), filename });
  assert.ok(loaded && S.state.level === loaded, 'loadLevelEntry put the saved level into the Builder');
  assert.equal(loaded.enemies.length, 1, 'one enemy after load');
  const got = Object.fromEntries(KEYS.map(k => [k, loaded.enemies[0][k]]));
  assert.deepStrictEqual(got, expected);
});
check(p12.runs === 200, `Property 12: 200 placed-edited-saved-loaded Enforcers keep type, x, y, patrolLeft, patrolRight, speed, facing (seed ${p12.seed})`);

console.log(`RESULTS: ${count} passed, 0 failed`);
