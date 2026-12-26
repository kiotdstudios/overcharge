// hud_overhaul.mjs - UI overhaul (Chief, 2026-12-25: "UI sucks need an overhaul").
// One design language for the HUD (hud-kit.js): status plate top left, controls dock under it that folds to an
// [H] CONTROLS chip, objective card top right, level intro title, route rail. The old full-width control strip is gone.
import { Player, Level } from './support/headless.mjs';
import { drawHUD, toggleControls, controlsDockMode } from '../src_scroll/ui.js';
import { hudFont, HUD } from '../src_scroll/hud-kit.js';
import { plateSize, PLATE } from '../src_scroll/energy-hud.js';
import fs from 'node:fs';

let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log(`  \u2713 ${m}${d ? ' - ' + d : ''}`); } else { fail++; console.log(`  \u2717 ${m}${d ? ' - ' + d : ''}`); } };
const sec = t => console.log(`\n[ ${t} ]`);
const def = () => JSON.parse(fs.readFileSync(new URL('../src_scroll/levels/level1.json', import.meta.url), 'utf8'));

function recorder() {
  const texts = [], rects = [];
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'fillText' || k === 'strokeText') return (s, x, y) => { texts.push({ s: String(s), x, y }); };
      if (k === 'fillRect') return (x, y, w, h) => { rects.push({ x, y, w, h }); };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return s => ({ width: String(s).length * 6 });
      return () => {};
    },
    set: () => true,
  });
  return { ctx, texts, rects, has: s => texts.some(t => t.s === s) };
}
const level = new Level(def());
const player = new Player(500, 250);
const hud = t => { const r = recorder(); drawHUD(r.ctx, player, level, t); return r; };

sec('PIXEL FONT SIZES SNAP TO THE 8 PX GRID');
ok(/8px/.test(hudFont(8)) && /16px/.test(hudFont(13)) && /24px/.test(hudFont(22)), 'hudFont rounds to multiples of 8', `${hudFont(13)}`);
ok(/bold/.test(hudFont(16, true)) && !/bold/.test(hudFont(16)), 'bold flag is honoured');
ok(HUD.cyan && HUD.violet && HUD.amber, 'palette exports cyan, violet and amber');
ok(!Object.values(HUD).some(c => /^#(ff00ff|ff69b4|ff1493|e0f|f0f)/i.test(String(c))), 'no magenta or pink in the HUD palette');

sec('STATUS PLATE');
const ps = plateSize();
ok(ps.h === PLATE.h && ps.w > 200 && ps.w < 300, 'plate is compact', `${ps.w}x${ps.h}`);

sec('FIRST SECONDS OF THE LEVEL');
const a = hud(100);              // first frame anchors the level clock
ok(a.has('CHARGE') || a.has('NO CHARGE'), 'plate shows the CHARGE row');
ok(a.has('BANK'), 'plate shows the BANK row');
const ci = a.texts.findIndex(t => t.s === 'CHARGE' || t.s === 'NO CHARGE'), bi = a.texts.findIndex(t => t.s === 'BANK');
ok(a.texts[ci].y < a.texts[bi].y, 'CHARGE sits above BANK');
ok(a.has('NEED TO POWER UP'), 'objective card is shown');
ok(a.has('CONTROLS') && a.has('MOVE') && a.has('JUMP') && a.has('GRAPPLE'), 'controls dock is open at level start');
const b = hud(101.5);
ok(b.has('NEON RISE') || b.texts.some(t => /RISE/.test(t.s)), 'level intro title shows early');

sec('DOCK STAYS WITHIN THE PLATE WIDTH');
{
  const moves = a.texts.filter(t => ['MOVE','JUMP','DUCK','RUN','GRAPPLE','ABSORB','CHARGE','2X','+2 TILES'].includes(t.s));
  const maxX = Math.max(...moves.map(t => t.x));
  ok(maxX < ps.w + 8 + 40, 'key labels never run past the plate', `max label x ${maxX}`);
}

sec('AUTO FOLD AND H TOGGLE');
const c = hud(100 + 15);
ok(!c.has('MOVE') && c.has('CONTROLS'), 'after 14 s the dock folds to the [H] CONTROLS chip');
ok(b.has('LEVEL 1') && !c.has('LEVEL 1'), 'intro title is gone by then');
toggleControls();
ok(controlsDockMode() === 'on' && hud(116).has('MOVE'), 'H opens the dock again');
toggleControls();
ok(controlsDockMode() === 'off' && !hud(117).has('MOVE'), 'H closes it');

sec('THE OLD FULL-WIDTH CONTROL STRIP IS GONE');
const main = fs.readFileSync(new URL('../src_scroll/main.js', import.meta.url), 'utf8');
ok(/toggleControls\(\)/.test(main) && /KeyH/.test(main), 'main.js wires KeyH to toggleControls');
ok(!/A\/D MOVE|ARROWS MOVE|SPACE CHARGE \|/.test(main), 'no control-strip text left in main.js');
const ui = fs.readFileSync(new URL('../src_scroll/ui.js', import.meta.url), 'utf8');
ok(!/_drawChargeMeter|_drawBankedPips|_drawPlayerAvatar/.test(ui), 'old meter, pip and avatar code removed');
ok(fs.existsSync(new URL('../assets/fonts/silkscreen/OFL.txt', import.meta.url)), 'Silkscreen font ships with its OFL licence');

console.log(`\nRESULTS: ${pass} passed, ${fail} failed`);
if (fail) { console.log('NEEDS ATTENTION'); process.exit(1); } else console.log('ALL TESTS PASS \u2713');
