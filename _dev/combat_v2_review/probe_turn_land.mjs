// Review probe (task 10.7 part 2): vx after a reversal skid, and the frame order of
// landing at sprint speed with the direction released. Prints one line per frame.
import { Player, flat, held, step } from '../support/headless.mjs';
const DT = 1 / 60;
{
  const level = flat(60), p = new Player(300, 418); p.giveEnergy(20); held([]);
  for (let i = 0; i < 20; i++) step(p, level, DT);
  held(['ShiftLeft', 'ArrowRight']); for (let i = 0; i < 60; i++) step(p, level, DT);
  held(['ShiftLeft', 'ArrowLeft']);
  const out = [];
  for (let i = 0; i < 40; i++) { step(p, level, DT); out.push(`${i} vx=${p.vx.toFixed(1)} skid=${p.skidding} turnT=${p._turnT.toFixed(3)} state=${p._sprites.state} f=${p._sprites._current._frame}`); }
  console.log('REVERSAL\n' + out.join('\n'));
}
{
  const level = flat(60), p = new Player(300, 418); p.giveEnergy(20); held([]);
  for (let i = 0; i < 20; i++) step(p, level, DT);
  held(['ShiftLeft', 'ArrowRight']); for (let i = 0; i < 60; i++) step(p, level, DT);
  p.y -= 150; p.grounded = false; p.vy = 0;
  const out = [];
  for (let i = 0; i < 80; i++) {
    if (!p.grounded && p.vy > 0 && p.y > 418 - 40) held([]);   // release just before touchdown
    step(p, level, DT);
    out.push(`${i} g=${p.grounded} vx=${p.vx.toFixed(1)} vy=${p.vy.toFixed(1)} justLanded=${p._justLanded} skid=${p.skidding} state=${p._sprites.state}`);
  }
  console.log('LAND\n' + out.join('\n'));
}
