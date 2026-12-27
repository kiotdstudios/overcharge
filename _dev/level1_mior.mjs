// MIOR DISTRICT (level1_mior.json): new level built only from Chief's mockups.
// Every referenced asset exists, nothing borrowed from other levels, one of each enemy, exit affordable.
import fs from 'node:fs';
let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log('  \u2713 ' + m); } else { fail++; console.log('  \u2717 ' + m + (d ? ' -- ' + d : '')); } };
const L = JSON.parse(fs.readFileSync('src_scroll/levels/level1_mior.json', 'utf8'));
const decos = L.decorations || [];
const missing = decos.flatMap(d => [d.src, ...(d.frames || [])]).filter(p => !fs.existsSync(p));
ok(decos.length > 200, `dressed with ${decos.length} decorations`);
ok(missing.length === 0, 'every decoration image exists on disk', missing.slice(0, 5).join(', '));
const foreign = decos.filter(d => !/mior/.test(d.src));
ok(foreign.length === 0, 'every decoration comes from the MIOR mockup art', foreign.slice(0, 3).map(d => d.src).join(', '));
const tiles = new Set(L.tiles.flat().filter(v => v >= 10));
ok([...tiles].every(v => v >= 70 && v <= 87), 'solid tiles are MIOR District ids 70-87 only', [...tiles].join(','));
const types = new Set((L.enemies || []).map(e => e.type));
const want = ['security-grunt','riot-guard','sniper','tech-specialist','scout-drone','combat-drone','assault-drone','turret','laser-turret','power-suit','shock-unit','pulse-unit','boss','elite-operative','enforcer'];
for (const w of want) ok(types.has(w), `${w} is placed`);
ok((L.enemies || []).length === want.length, 'exactly one of each enemy');
const charge = (L.sources || []).reduce((a, s) => a + (s.charge || 0), 0);
const exit = (L.gates || []).find(g => g.isExit);
ok(exit && charge >= exit.required, `sources (${charge}) cover the exit cost (${exit && exit.required})`);
ok((L.checkpoints || []).length >= 2, 'two checkpoints');
const main = fs.readFileSync('src_scroll/main.js', 'utf8');
ok(main.includes("src_scroll/levels/level1_mior.json"), 'main.js loads it via ?level=level1_mior');
console.log(`\nRESULTS: ${pass} passed, ${fail} failed`); if (fail) process.exit(1); else console.log('ALL TESTS PASS \u2713');
