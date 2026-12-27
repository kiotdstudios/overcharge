// MIOR BUILDER (order 2026-12-27): "make sure all new assets and enemies are in the builder".
// Every MIOR enemy, power prop, decoration, building piece and the district background has a
// Builder palette path, and the Builder's copy of the roster geometry matches the runtime.
import fs from 'node:fs';
import './support/headless.mjs';
import { MIOR_SPRITES, MIOR_SPECS, MIOR_TYPES, MiorEnemy } from '../src_scroll/mior-enemies.js';
import { MIOR_GEOMETRY, MIOR_EDITOR_TYPES, isMiorEditorType, miorSpawnObject, miorDrawPlacement } from '../editor/mior-geometry.js';
import { defaultChargeFor, AKI27_CHARGE_KEY_BY_PALETTE } from '../editor/charge-defaults.js';
import { enemyFields } from '../editor/inspector-fields.js';
globalThis.sessionStorage = { getItem:()=>null, setItem(){} };
let pass = 0, fail = 0;
const ok = (c, label, detail = '') => { if (c) pass++; else { fail++; console.log('FAIL', label, detail); } };
const manifest = JSON.parse(fs.readFileSync('assets/ASSET_MANIFEST.json', 'utf8'));
const byId = id => manifest.assets.find(a => a.id === id);

// 1. Builder geometry is an exact copy of the runtime's.
ok(MIOR_EDITOR_TYPES.join('|') === MIOR_TYPES.join('|'), 'Builder lists the same 13 MIOR types as the runtime');
for (const t of MIOR_TYPES) {
  const g = MIOR_GEOMETRY[t], s = MIOR_SPECS[t], a = MIOR_SPRITES[t];
  ok(g.W === s.w && g.H === s.h && g.HEIGHT === s.height && g.SPEED === s.speed, `${t}: box, height and speed match MIOR_SPECS`);
  ok(g.KIND === a.kind && g.CANVAS === a.canvas && g.AX === a.ax && g.AY === a.ay && g.BB.join() === a.bb.join(), `${t}: art anchor matches MIOR_SPRITES`);
  // The Builder draws the idle frame where the runtime does.
  const e = new MiorEnemy({ type: t, x: 200, y: 300, patrolLeft: 100, patrolRight: 400, facing: 1 });
  const d = miorDrawPlacement(t, 200, 300), r = e._anchor();
  ok(Math.abs(d.wx - r.wx) < 1e-9 && Math.abs(d.wy - r.wy) < 1e-9 && d.ax === r.ax && d.ay === r.ay && Math.abs(d.s - e.scale) < 1e-9,
    `${t}: Builder draw anchor equals runtime _anchor()`, JSON.stringify({ d, r }));
}

// 2. Palette: one placeable enemy entry per type, spawn kind = runtime type, box = runtime box.
for (const t of MIOR_TYPES) {
  const a = byId('mior-' + t);
  ok(!!a, `palette entry mior-${t} exists`);
  if (!a) continue;
  ok(a.category === 'enemy' && a.spawnsKind === t, `mior-${t} spawns a ${t}`);
  ok(a.boundingRect.w === MIOR_SPECS[t].w && a.boundingRect.h === MIOR_SPECS[t].h, `mior-${t} boundingRect = runtime box`);
  ok(fs.existsSync(a.path), `mior-${t} thumbnail exists`, a.path);
  ok((a.tags || []).includes('mior_district'), `mior-${t} is under the MIOR District chip`);
}

// 3. Spawn objects: ground and static units on the floor, drones on the grid where clicked.
const snap = v => Math.round(v / 32) * 32, FLOOR = 448;
const groundAt = (wx, wy, h) => FLOOR - h;
for (const t of MIOR_TYPES) {
  const o = miorSpawnObject(t, 203, 290, snap, groundAt), g = MIOR_GEOMETRY[t];
  ok(o.type === t && o.x === 192 && o.facing === 1, `${t}: spawn object type, x and facing`);
  if (g.KIND === 'air') ok(o.y === 288, `${t}: drone hovers at the clicked grid row`, String(o.y));
  else ok(o.y + g.H === FLOOR, `${t}: feet on the floor`, String(o.y));
  if (g.KIND === 'static') ok(o.patrolLeft === o.x && o.patrolRight === o.x + g.W, `${t}: turret patrol is its own box`);
  else ok(o.patrolLeft < o.x && o.patrolRight > o.x + g.W, `${t}: patrol spans both sides`);
  const e = new MiorEnemy(o);
  ok(e.w === g.W && e.h === g.H && e.x === o.x && e.y === o.y, `${t}: spawn object builds the runtime enemy`);
  ok(enemyFields(o).some(f => f.key === 'facing'), `${t}: inspector shows facing`);
}
ok(!isMiorEditorType('enforcer') && !isMiorEditorType('patrol'), 'older enemy types are not MIOR');

// 4. MIOR power props are absorbable sources with their own charge tier and clips.
for (const [id, frames] of [['prop_mior_power_node', 9], ['prop_mior_neon_sign_box', 9], ['prop_mior_street_lamp', 9], ['prop_mior_ac_unit_big', 9],
  ['prop_mior_alarm_beacon', 7], ['prop_mior_billboard_safer_tomorrow', 9], ['prop_mior_mior_van', 9]]) {
  const a = byId(id);
  ok(a && a.spawnsKind === 'source-prop', `${id} places as an absorbable source`);
  if (!a) continue;
  ok(a.frame_count === frames && a.anim && Array.isArray(a.anim.idle), `${id} declares frames and clips`);
  ok(!!AKI27_CHARGE_KEY_BY_PALETTE[id] && Number.isFinite(defaultChargeFor(id)), `${id} has a charge tier`, String(defaultChargeFor(id)));
  const dir = a.path.replace(/[^/]*$/, '');
  let missing = 0; for (let i = 0; i < a.frame_count; i++) if (!fs.existsSync(`${dir}${String(i).padStart(2, '0')}.png`)) missing++;
  ok(missing === 0, `${id}: all frames on disk`, String(missing));
}

// 5. Decorations: props, buildings and platform pieces, animated ones carry their frame list.
const decos = manifest.assets.filter(a => a.category === 'decoration' && (a.tags || []).includes('mior_district') && !a.spawnsKind);
ok(decos.length >= 140, 'MIOR decorations in the palette', String(decos.length));
let badPath = 0, badFrames = 0;
for (const a of decos) {
  if (!fs.existsSync(a.path)) badPath++;
  if (a.decoFrames && !(a.decoFrames.length > 1 && a.decoFrames.every(f => fs.existsSync(f)) && a.decoFps > 0)) badFrames++;
}
ok(badPath === 0, 'every MIOR decoration image exists', String(badPath));
ok(badFrames === 0, 'every animated MIOR decoration lists real frames and an fps', String(badFrames));
// Every MIOR prop and building piece the shipped level uses is in the palette.
const lvl = JSON.parse(fs.readFileSync('src_scroll/levels/level1_mior.json', 'utf8'));
const paths = new Set(manifest.assets.map(a => a.path));
const used = [...new Set(lvl.decorations.map(d => d.src).filter(s => /mior/.test(s) && !/_lights\.png$/.test(s)))];
const absent = used.filter(s => !paths.has(s));
ok(absent.length === 0, 'every MIOR decoration used in level1_mior is placeable', absent.slice(0, 5).join(', '));

// 6. Filter chip and background picker.
const S = await import('../editor/state.js');
S.state.manifest = { items: manifest.assets.map(a => ({ id: a.id, name: a.name || a.id, category: a.category,
  tags: a.tags || [], path: a.path || '', raw: a, width: a.frame_width, height: a.frame_height })) };
S.state.filter = { ...S.state.filter, category: 'all', search: '' };
S.setMiorOnly(true);
const shown = S.filteredManifestItems().map(i => i.id);
ok(MIOR_TYPES.every(t => shown.includes('mior-' + t)), 'MIOR District chip shows all 13 enemies');
ok(shown.includes('prop_mior_power_node') && shown.includes('prop_mior_neon_sign_box'), 'MIOR District chip shows both power props');
ok(shown.every(id => (byId(id).tags || []).includes('mior_district')), 'MIOR District chip shows only MIOR art');
S.setMiorOnly(false);
const html = fs.readFileSync('editor.html', 'utf8'), main = fs.readFileSync('editor/main.js', 'utf8');
ok(/<option value="mior-district">/.test(html), 'background picker offers MIOR District');
ok(/'mior-district':\s*\{/.test(main) && fs.existsSync('assets/bg/mior-district/far.png'), 'background inspector has a MIOR District preview');
ok(/id="spawn-elite-operative"/.test(html), 'Elite Operative has a spawn button');
ok(/isMiorEditorType\(kind\)/.test(main), '_doSpawn handles MIOR spawn kinds');

console.log(`RESULTS: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
