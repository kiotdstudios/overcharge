// combat-movement-v2 task 8.3: example checks for the controls line on the dev bar.
//  - default abilities list I BLOCK and J DASH after SPACE CHARGE, then K MELEE and L BOLT;
//  - block:false drops only I BLOCK, dash:false drops only J DASH, melee/bolt:false still drop theirs;
//  - the abilities come from a real Level (Level normalises a missing key to "on");
//  - main.js draws controlsLine(level.abilities), not its own copy of the text;
//  - with every key on, the line fits the 800 px view (11px monospace measured 6.05 px a
//    character in Chromium on Windows, so 132 characters at most).
// Requirement 17.1.
import fs from 'node:fs';
import { Level } from './support/headless.mjs';
import { controlsLine } from '../src_scroll/controls-line.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const COLS = 30, ROWS = 18;
function abilitiesOf(abilities) {
  const tiles = Array.from({ length: COLS * ROWS }, (_, i) => (Math.floor(i / COLS) >= 14 ? 1 : 0));
  const def = { cols: COLS, tiles, playerStart: { x: 64, y: 418 } };
  if (abilities) def.abilities = abilities;
  return new Level(def).abilities;
}
const BASE = '\u2190\u2192 MOVE  SHIFT RUN  F+MOVE 2X  F+JUMP +2 TILES  G GRAPPLE  \u2191 JUMP  \u2193 DUCK  E ABSORB  SPACE CHARGE';

{
  const s = controlsLine(abilitiesOf());
  assert(s === `${BASE}  I BLOCK  J DASH  K MELEE  L BOLT`, `default: every key listed (got "${s}")`);
  assert(s.indexOf('SPACE CHARGE  I BLOCK  J DASH') >= 0, 'default: I BLOCK and J DASH sit right after SPACE CHARGE');
  assert(s.length <= 132, `default: ${s.length} characters fit 800 px at 6.05 px each (<= 132)`);
}
{
  const s = controlsLine(abilitiesOf({ block: false }));
  assert(s === `${BASE}  J DASH  K MELEE  L BOLT`, `block:false: no I BLOCK, J DASH kept (got "${s}")`);
}
{
  const s = controlsLine(abilitiesOf({ dash: false }));
  assert(s === `${BASE}  I BLOCK  K MELEE  L BOLT`, `dash:false: no J DASH, I BLOCK kept (got "${s}")`);
}
{
  const s = controlsLine(abilitiesOf({ block: false, dash: false, melee: false, bolt: false }));
  assert(s === BASE, `all four off: the line ends at SPACE CHARGE (got "${s}")`);
}
{
  const s = controlsLine(abilitiesOf({ melee: false }));
  assert(s === `${BASE}  I BLOCK  J DASH  L BOLT`, 'melee:false still drops K MELEE');
  assert(!/I BLOCK|J DASH/.test(controlsLine({ block: false, dash: false, melee: true, bolt: true })),
    'a plain abilities object with block/dash false lists neither');
}
{
  const main = fs.readFileSync(new URL('../src_scroll/main.js', import.meta.url), 'utf8');
  assert(/import \{ controlsLine \} from '\.\/controls-line\.js';/.test(main), 'main.js imports controlsLine');
  assert(/controlsLine\(level\.abilities\)/.test(main), 'main.js builds the dev bar from controlsLine(level.abilities)');
  assert(!main.includes('SPACE CHARGE'), 'main.js keeps no second copy of the controls text');
}
console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
