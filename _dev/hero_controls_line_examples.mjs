// combat-movement-v2 task 8.3 (rewritten at the merge with the HUD overhaul): example checks for
// "I BLOCK" and "J DASH" in the controls dock (ui.js, under the status plate; key H folds it).
// The full-width controls line on the dev bar and controls-line.js are gone; the dock is the
// only place the controls are listed now.
//  - default abilities: the dock shows an I key cap with BLOCK and a J key cap with DASH,
//    listed before K MELEE and L BOLT;
//  - block:false drops only BLOCK, dash:false drops only DASH, melee/bolt:false still drop theirs;
//  - the abilities come from a real Level (Level normalises a missing key to "on");
//  - main.js no longer imports controls-line.js or draws its own copy of the controls text.
// Requirement 17.1.
import fs from 'node:fs';
import { Player, Level } from './support/headless.mjs';
import { drawHUD } from '../src_scroll/ui.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const COLS = 30, ROWS = 18;
function levelWith(abilities) {
  const tiles = Array.from({ length: COLS * ROWS }, (_, i) => (Math.floor(i / COLS) >= 14 ? 1 : 0));
  const def = { cols: COLS, tiles, playerStart: { x: 64, y: 418 } };
  if (abilities) def.abilities = abilities;
  return new Level(def);
}
// Records every fillText the HUD makes (key caps draw their letter with fillText too).
function dockTexts(abilities) {
  const texts = [];
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'fillText' || k === 'strokeText') return s => { texts.push(String(s)); };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return s => ({ width: String(s).length * 6 });
      return () => {};
    },
    set: () => true,
  });
  const level = levelWith(abilities);
  drawHUD(ctx, new Player(64, 418), level, 100);   // first frame: the dock is open
  return texts;
}
// The combat entries in dock order: each label paired with the key cap text right before it.
function combatEntries(texts) {
  const out = [];
  texts.forEach((s, i) => { if (['BLOCK', 'DASH', 'MELEE', 'BOLT'].includes(s)) out.push(`${texts[i - 1]} ${s}`); });
  return out.join('  ');
}

{
  const t = dockTexts();
  assert(t.includes('CONTROLS') && t.includes('MOVE'), 'the dock is open at level start');
  const s = combatEntries(t);
  assert(s === 'I BLOCK  J DASH  K MELEE  L BOLT', `default: every combat key listed, BLOCK and DASH first (got "${s}")`);
}
{
  const s = combatEntries(dockTexts({ block: false }));
  assert(s === 'J DASH  K MELEE  L BOLT', `block:false: no I BLOCK, J DASH kept (got "${s}")`);
}
{
  const s = combatEntries(dockTexts({ dash: false }));
  assert(s === 'I BLOCK  K MELEE  L BOLT', `dash:false: no J DASH, I BLOCK kept (got "${s}")`);
}
{
  const s = combatEntries(dockTexts({ block: false, dash: false, melee: false, bolt: false }));
  assert(s === '', `all four off: no combat keys (got "${s}")`);
}
{
  const s = combatEntries(dockTexts({ melee: false }));
  assert(s === 'I BLOCK  J DASH  L BOLT', `melee:false still drops K MELEE (got "${s}")`);
}
{
  const main = fs.readFileSync(new URL('../src_scroll/main.js', import.meta.url), 'utf8');
  assert(!/controls-line|controlsLine/.test(main), 'main.js no longer uses controls-line.js');
  assert(!main.includes('SPACE CHARGE') && !main.includes('I BLOCK'), 'main.js keeps no copy of the controls text');
  assert(!fs.existsSync(new URL('../src_scroll/controls-line.js', import.meta.url)), 'controls-line.js is deleted');
}
console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
