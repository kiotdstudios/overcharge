// controls-line.js — the text of the controls line on the dev bar (top of the play screen).
//
// Pure, so headless tests can build it without booting main.js (_dev/hero_controls_line_examples.mjs).
// Each combat key shows only when the level has that ability on (Level.abilities: melee, bolt,
// block, dash; an ability is on unless the level sets it to false).
//
// Width: the bar is drawn in 11px monospace, centred, at a view width of 800 px (16:9). With all
// four combat keys listed, three-space gaps measured 889 px in Chromium on Windows, so the gaps
// are two spaces and jump/duck show only their arrow keys, like MOVE already did (W and S still
// work). All on: 131 characters, about 792 px.
export function controlsLine(abilities = {}) {
  const items = ['\u2190\u2192 MOVE', 'SHIFT RUN', 'F+MOVE 2X', 'F+JUMP +2 TILES', 'G GRAPPLE',
    '\u2191 JUMP', '\u2193 DUCK', 'E ABSORB', 'SPACE CHARGE'];
  if (abilities.block !== false) items.push('I BLOCK');
  if (abilities.dash  !== false) items.push('J DASH');
  if (abilities.melee !== false) items.push('K MELEE');
  if (abilities.bolt  !== false) items.push('L BOLT');
  return items.join('  ');
}
