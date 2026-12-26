// combat-movement-v2 task 7.5: drawing the Enforcer's Hunt (Req 10.3, 15.1-15.3), on the
// same recording fake 2D context as _dev/enforcer_draw.mjs.
//   1  Hunt glow: two additive arcs over the visor, only while hunting and alive, alpha
//      0.35 + 0.25*sin(_t*12), mirrored with his facing
//   2  Chase walk at 1.6x the walk fps (pure and on a real chase)
//   3  Bash: brace (bash f000) in each shove's wind-up, the bash clip from f000 at each
//      shove's active start, played once per shove
//   4  Slam: f000-f002 over the 0.5 s wind-up, impact f003 on the sub-step the wave
//      spawns, f003-f008 through the recover, then idle; stale lastAttack never matches
//   5  Shockwaves: drawn per wave inside the wave box on whole pixels, flicker with
//      distance, still drawn after his death and after the death hold
//   6  Slam stand-in: unloaded slam frames draw the bash clip at the same index
// The Enforcer is driven one 1/120 s sub-step per update (H), so times are exact.
// headless.mjs first: it stubs Image (complete, 64 wide), which electricity.js needs.
import { Player, flat } from './support/headless.mjs';
import { Enforcer, ENFORCER, ENFORCER_ANIMS, ENFORCER_VISOR, ENFORCER_HUNT_WALK_RATE, SLAM_IMPACT_FRAME,
         enforcerAnimFrame, enforcerFrames, huntGlowAlpha } from '../src_scroll/enforcer.js';
let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }
const H = 1 / 120;
const FLOOR_Y = 14 * 32;
const B = ENFORCER;

function fakeCtx() {
  const calls = [];
  const state = { fillStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
  return new Proxy(state, {
    get(t, k) {
      if (k === 'calls') return calls;
      if (k in t) return t[k];
      return (...args) => calls.push({ op: k, args, fill: t.fillStyle, alpha: t.globalAlpha, comp: t.globalCompositeOperation });
    },
    set(t, k, v) { t[k] = v; calls.push({ op: 'set:' + String(k), args: [v] }); return true; },
  });
}
const ops = (c, op) => c.calls.filter(x => x.op === op);
const drawOf = e => { const c = fakeCtx(); e.draw(c); return c; };
const mk = (o = {}) => Object.assign(new Enforcer({ x: 100, y: 200, patrolLeft: 0, patrolRight: 400 }), o);
const af = e => { const p = enforcerAnimFrame(e); return p && `${p.anim}:${p.frame}`; };

// Real rig: flat floor, Enforcer settled on it and hunting; Hero placed by hand, not stepped.
function rig(heroDx, { patrolLeft = 400, patrolRight = 800 } = {}) {
  const level = flat(60);
  const e = new Enforcer({ x: 500, y: FLOOR_Y - B.H, patrolLeft, patrolRight, facing: 1 });
  level.enemies = [e];
  e.update(H, level, null); e.x = 500; e.facing = 1;
  e._enterHunt();
  const p = new Player(0, 0);
  p.x = e.cx + heroDx - p.w / 2; p.y = FLOOR_Y - p.h; p.grounded = true;
  p.giveEnergy(5); // a landed hit on an empty Hero kills him, which would end the Hunt
  return { level, e, p };
}

// ---------------------------------------------------------------------------
// 1. Hunt glow
// ---------------------------------------------------------------------------
{
  const arcs = c => ops(c, 'arc');
  let c = drawOf(mk({ phase: 'hunt', mode: 'chase', _t: 0.1 }));
  assert(arcs(c).length === 2, 'hunting: two glow arcs');
  const fills = ops(c, 'fill');
  assert(fills.length === 2 && fills.every(f => f.comp === 'lighter'), 'hunting: the glow is additive (lighter)');
  assert(Math.abs(fills[1].alpha - huntGlowAlpha(0.1)) < 1e-12 && Math.abs(fills[0].alpha - huntGlowAlpha(0.1) * 0.5) < 1e-12,
    'glow alpha = 0.35 + 0.25*sin(_t*12) (core), half that for the halo');
  assert(Math.abs(huntGlowAlpha(0.1) - (0.35 + 0.25 * Math.sin(1.2))) < 1e-12 && B.HUNT_GLOW === 1, 'huntGlowAlpha matches the design formula at HUNT_GLOW 1');
  const ts = Array.from({ length: 200 }, (_, i) => i * 0.013);
  assert(ts.every(t => huntGlowAlpha(t) >= 0.1 - 1e-12 && huntGlowAlpha(t) <= 0.6 + 1e-12) &&
    Math.max(...ts.map(huntGlowAlpha)) > 0.59 && Math.min(...ts.map(huntGlowAlpha)) < 0.11, 'glow pulses between 0.10 and 0.60');
  const lastComp = c.calls.filter(x => x.op === 'set:globalCompositeOperation').at(-1).args[0];
  assert(lastComp === 'source-over' && ops(c, 'save').length === ops(c, 'restore').length, 'glow resets the composite; save/restore balanced');
  // Position: idle f000 visor (77, 23) through the 128 -> 104 rectangle.
  const k = B.DRAW_SIZE / 128, [vx, vy] = ENFORCER_VISOR.idle[0];
  const gx = Math.round(-B.DRAW_SIZE / 2 + B.ART_OFFSET_X + (vx + 0.5) * k), gy = Math.round(-B.DRAW_SIZE * B.FEET_ANCHOR + (vy + 0.5) * k);
  assert(arcs(c).every(a => a.args[0] === gx && a.args[1] === gy), `glow centred on the idle visor (${gx}, ${gy} local)`);
  const di = ops(c, 'drawImage')[0].args;
  assert(gx > di[1] && gx < di[1] + di[3] && gy > di[2] && gy < di[2] + di[4], 'glow centre lies inside the drawn frame');
  assert(c.calls.indexOf(arcs(c)[0]) > c.calls.indexOf(ops(c, 'drawImage')[0]), 'glow drawn over the frame');
  // It follows the frame actually drawn: rush frame visor is elsewhere.
  const r = arcs(drawOf(mk({ phase: 'hunt', mode: 'rush', _t: 1.0 })))[0].args;
  const [rx, ry] = ENFORCER_VISOR.rush[6];
  assert(r[0] === Math.round(-B.DRAW_SIZE / 2 + B.ART_OFFSET_X + (rx + 0.5) * k) && r[1] === Math.round(-B.DRAW_SIZE * B.FEET_ANCHOR + (ry + 0.5) * k),
    'glow follows the drawn frame (rush f006 visor)');
  // Mirror: west draws the same local arc after scale(-1, 1).
  c = drawOf(mk({ phase: 'hunt', mode: 'chase', _t: 0.1, facing: -1 }));
  const iS = c.calls.findIndex(x => x.op === 'scale'), iA = c.calls.findIndex(x => x.op === 'arc');
  assert(iS >= 0 && iS < iA && c.calls[iS].args[0] === -1 && c.calls[iA].args[0] === gx, 'west: glow inside the mirror, same local position');
  // Only while hunting and alive.
  for (const [st, name] of [[{}, 'patrol'], [{ phase: 'return' }, 'return'], [{ phase: 'hunt', alive: false, deathT: 0.2, hp: 0 }, 'dead while hunting']]) {
    assert(arcs(drawOf(mk(st))).length === 0, `no glow: ${name}`);
  }
  // Every visor entry exists for every frame of every clip, inside the 128 frame.
  assert(Object.keys(ENFORCER_ANIMS).every(a => ENFORCER_VISOR[a]?.length === ENFORCER_ANIMS[a].frames &&
    ENFORCER_VISOR[a].every(([x, y]) => x >= 0 && x < 128 && y >= 0 && y < 128)), 'ENFORCER_VISOR has a point for every frame of every clip');
  // Not on the placeholder.
  const imgs = enforcerFrames('idle');
  const saved = imgs.map(i => i.naturalWidth);
  imgs.forEach(i => { i.naturalWidth = 0; });
  try { assert(arcs(drawOf(mk({ phase: 'hunt', mode: 'chase' }))).length === 0, 'no glow on the placeholder box'); }
  finally { imgs.forEach((i, n) => { i.naturalWidth = saved[n]; }); }
}

// ---------------------------------------------------------------------------
// 2. Chase walk at 1.6x
// ---------------------------------------------------------------------------
{
  assert(ENFORCER_HUNT_WALK_RATE === 1.6, 'Hunt walk rate 1.6');
  const fps = ENFORCER_ANIMS.walk.fps, n = ENFORCER_ANIMS.walk.frames;
  const ok = Array.from({ length: 300 }, (_, i) => i * 0.0173).every(t =>
    af(mk({ phase: 'hunt', mode: 'chase', _moved: true, _t: t })) === `walk:${Math.floor(t * fps * 1.6) % n}`);
  assert(ok, 'chase walk frame = floor(_t * 8 * 1.6) mod 6');
  assert(af(mk({ phase: 'hunt', mode: 'chase', _moved: true, _t: 0.26 })) === 'walk:3' && af(mk({ _moved: true, _t: 0.26 })) === 'walk:2',
    'at _t 0.26 chase shows walk f003, patrol walk f002');
  assert(af(mk({ phase: 'hunt', mode: 'chase', _moved: false, _t: 0.5 })) === 'idle:3', 'chase standing still: idle');
  // Real chase: attack cooldown held up so he only walks; count frame changes over 1 s.
  const { level, e, p } = rig(300);
  const seen = [];
  for (let i = 0; i < 120; i++) { e.attackCd = 5; e.update(H, level, p); seen.push(enforcerAnimFrame(e)); }
  const walking = seen.every(s => s.anim === 'walk') && e.mode === 'chase';
  const changes = seen.filter((s, i) => i > 0 && s.frame !== seen[i - 1].frame).length;
  assert(walking, 'real chase: walk clip every sub-step');
  assert(changes >= 12 && changes <= 13, `real chase: ${changes} frame changes in 1 s (8 fps x 1.6 = 12.8)`);
}

// ---------------------------------------------------------------------------
// 3. Bash: brace, then the clip once per shove
// ---------------------------------------------------------------------------
{
  assert(af(mk({ phase: 'hunt', mode: 'bash', bashT: 0 })) === 'bash:0', 'bash wind-up (bashT 0): brace on bash f000');
  const { level, e, p } = rig(48);
  e._startAttack('bash');
  const rows = [];
  for (let i = 0; i < 200 && e.mode === 'bash'; i++) {
    if (p.dead) break;
    const before = e._bashStage;
    e.update(H, level, p);
    rows.push({ before, stage: e._bashStage, shove: e.shove, mode: e.mode, pick: enforcerAnimFrame(e) });
  }
  const starts = rows.filter(r => r.before === 'windup' && r.stage === 'active');
  assert(starts.length === 2, 'real bash: two shove active starts');
  assert(starts.every(r => r.pick.anim === 'bash' && r.pick.frame === 0), 'bash clip f000 on each shove\'s active start');
  const brace = rows.filter(r => r.mode === 'bash' && r.stage === 'windup' && r.before === 'windup');
  assert(brace.length > 0 && brace.every(r => r.pick.anim === 'bash' && r.pick.frame === 0), `shove wind-ups hold the brace (${brace.length} sub-steps)`);
  for (const s of [0, 1]) {
    const play = rows.filter(r => r.shove === s && r.mode === 'bash' && r.stage !== 'windup').map(r => r.pick.frame);
    assert(play.every((f, i) => i === 0 || f >= play[i - 1]) && play[0] === 0 && play.at(-1) === 7 &&
      [0, 1, 2, 3, 4, 5, 6, 7].every(f => play.includes(f)), `shove ${s}: the bash clip plays once, f000 to f007`);
  }
}

// ---------------------------------------------------------------------------
// 4. Slam
// ---------------------------------------------------------------------------
{
  const slam = (o) => af(mk({ phase: 'hunt', ...o }));
  assert(SLAM_IMPACT_FRAME === 3 && ENFORCER_ANIMS.slam.frames === 9, 'slam impact frame 3 of 9');
  assert(slam({ mode: 'slam', modeT: 0 }) === 'slam:0' && slam({ mode: 'slam', modeT: 0.17 }) === 'slam:1' &&
    slam({ mode: 'slam', modeT: 0.34 }) === 'slam:2' && slam({ mode: 'slam', modeT: 0.499 }) === 'slam:2', 'slam wind-up: f000-f002 over 0.5 s');
  const follow = modeT => slam({ mode: 'recover', lastAttack: 'slam', modeT, attackCd: B.ATTACK_CD - modeT });
  assert(follow(0) === 'slam:3' && follow(0.1) === 'slam:4' && follow(0.4) === 'slam:8' && follow(0.45) === 'idle:0',
    'recover after the slam: f003 at once, f003-f008 at 14 fps, then idle');
  assert(slam({ mode: 'recover', lastAttack: 'slam', modeT: 0.1, attackCd: 0 }) === 'idle:0', 'stale lastAttack slam (attackCd spent): idle');
  assert(af(mk({ phase: 'patrol', mode: 'recover', lastAttack: 'slam', modeT: 0.1, attackCd: 0.7 })) === 'idle:0', 'phase-one recover never shows the slam');
  // Real slam.
  const { level, e, p } = rig(150);
  e._startAttack('slam');
  const rows = [];
  for (let i = 0; i < 240; i++) {
    const had = e.waves.length;
    e.update(H, level, p);
    rows.push({ i: i + 1, spawned: !had && e.waves.length > 0, mode: e.mode, pick: enforcerAnimFrame(e) });
    if (e.mode === 'chase') break;
  }
  const spawn = rows.find(r => r.spawned);
  assert(spawn && Math.abs(spawn.i * H - B.SLAM_WINDUP) < 1e-9, `wave spawns at 0.5 s (sub-step ${spawn && spawn.i})`);
  assert(spawn.pick.anim === 'slam' && spawn.pick.frame === SLAM_IMPACT_FRAME && spawn.mode === 'recover', 'impact frame f003 on the sub-step the wave spawns');
  const pre = rows.filter(r => r.i < spawn.i).map(r => r.pick);
  assert(pre.every(q => q.anim === 'slam' && q.frame <= 2) && [0, 1, 2].every(f => pre.some(q => q.frame === f)), 'before the wave: f000, f001, f002 only');
  const post = rows.filter(r => r.i >= spawn.i && r.mode === 'recover').map(r => r.pick);
  const slamPost = post.filter(q => q.anim === 'slam').map(q => q.frame);
  assert([3, 4, 5, 6, 7, 8].every(f => slamPost.includes(f)) && slamPost.every((f, i) => i === 0 || f >= slamPost[i - 1]),
    'recover: f003-f008 in order');
  assert(post.at(-1).anim === 'idle' && post.findIndex(q => q.anim === 'idle') === slamPost.length, 'then idle for the rest of the recover');
  assert(rows.at(-1).mode === 'chase', 'slam ends back in chase');
}

// ---------------------------------------------------------------------------
// 5. Shockwaves
// ---------------------------------------------------------------------------
{
  const wave = (x, dir, dist = 0) => ({ x, y: FLOOR_Y, dir, dist, hitDone: false });
  const inBox = (rect, w) => {
    const b = Enforcer.waveBox(w);
    return rect[0] >= b.x - 3 && rect[0] + rect[2] <= b.x + b.w + 3 && rect[1] >= b.y - 1 && rect[1] + rect[3] <= b.y + b.h;
  };
  const e = mk({ waves: [wave(300, 1, 40), wave(120, -1, 10)] });
  const c = drawOf(e);
  const rects = ops(c, 'fillRect').map(r => r.args);
  const a = rects.filter(r => inBox(r, e.waves[0])), b = rects.filter(r => inBox(r, e.waves[1]));
  assert(a.length >= 10 && b.length >= 10 && a.length + b.length === rects.length, `two waves: every rect inside one wave box (${a.length} + ${b.length})`);
  assert(rects.every(r => r.every(Number.isInteger)), 'Shockwave rects on whole pixels');
  const fr = ops(c, 'fillRect');
  assert(fr.some(r => r.fill === '#fff4e8' && r.comp === 'lighter') && fr.some(r => r.fill === '#ff3a2a' && r.comp === 'lighter') &&
    fr.some(r => r.fill === '#8a8790' && r.comp === 'source-over'), 'red-white additive crackle plus grey dust');
  assert(c.calls.indexOf(fr[0]) > c.calls.indexOf(ops(c, 'drawImage')[0]), 'waves drawn after his body');
  assert(ops(c, 'save').length === ops(c, 'restore').length, 'save/restore balanced with waves');
  const one = d => JSON.stringify(ops(drawOf(mk({ waves: [wave(300, 1, d)] })), 'fillRect').map(r => r.args.map((v, i) => (i === 0 ? v - Math.round(300) : v))));
  assert(one(0) !== one(12), 'the crackle changes shape as the wave travels (flicker)');
  assert(one(12) === one(12), 'the crackle is deterministic for a given distance');
  // After his death, and after the death hold, live waves are still drawn.
  const dying = mk({ alive: false, deathT: 0.3, hp: 0, waves: [wave(300, 1, 50)] });
  assert(ops(drawOf(dying), 'fillRect').some(r => inBox(r.args, dying.waves[0])), 'dead: his wave is still drawn');
  const gone = mk({ alive: false, deathT: 5, hp: 0, waves: [wave(300, 1, 50)] });
  const gc = drawOf(gone);
  assert(ops(gc, 'drawImage').length === 0 && ops(gc, 'fillRect').length > 0, 'after the death hold: no body, the wave still drawn');
  assert(drawOf(mk({ alive: false, deathT: 5, hp: 0 })).calls.length === 0, 'after the death hold with no waves: nothing drawn');
  // Real run: slam, kill him while the wave travels; it keeps moving and drawing until it stops.
  const { level, e: en, p } = rig(150);
  p.grounded = false; // the wave passes under the Hero, no hit
  en._startAttack('slam');
  for (let i = 0; i < 200 && !en.waves.length; i++) en.update(H, level, p);
  for (let i = 0; i < 4; i++) en.hit(level, null);
  const xs = [], drawn = [];
  for (let i = 0; i < 400 && en.waves.length; i++) {
    en.update(H, level, p);
    if (en.waves.length) { xs.push(en.waves[0].x); drawn.push(ops(drawOf(en), 'fillRect').length > 0); }
  }
  assert(!en.alive && xs.length > 60 && xs.every((x, i) => i === 0 || x > xs[i - 1]) && drawn.every(Boolean),
    `real run: after his death the wave keeps travelling (${xs.length} sub-steps) and is drawn every sub-step`);
  assert(en.waves.length === 0 && drawOf(Object.assign(en, { deathT: 9 })).calls.length === 0, 'once the wave is gone nothing is drawn');
}

// ---------------------------------------------------------------------------
// 6. Slam stand-in when the slam frames are not loaded
// ---------------------------------------------------------------------------
{
  const imgs = enforcerFrames('slam');
  const saved = imgs.map(i => [i.complete, i.naturalWidth]);
  imgs.forEach(i => { i.complete = false; i.naturalWidth = 0; });
  try {
    let d = ops(drawOf(mk({ phase: 'hunt', mode: 'slam', modeT: 0.2 })), 'drawImage');
    assert(d.length === 1 && d[0].args[0] === enforcerFrames('bash')[1], 'unloaded slam f001: bash f001 drawn instead');
    d = ops(drawOf(mk({ phase: 'hunt', mode: 'recover', lastAttack: 'slam', modeT: 0.42, attackCd: B.ATTACK_CD - 0.42 })), 'drawImage');
    assert(d.length === 1 && d[0].args[0] === enforcerFrames('bash')[7], 'unloaded slam f008: clamped to bash f007');
    const c = drawOf(mk({ phase: 'hunt', mode: 'slam', modeT: 0 }));
    assert(ops(c, 'fillRect').length === 0 && ops(c, 'arc').length === 2, 'stand-in: no placeholder box, Hunt glow still drawn');
  } finally {
    imgs.forEach((img, i) => { [img.complete, img.naturalWidth] = saved[i]; });
  }
  const d = ops(drawOf(mk({ phase: 'hunt', mode: 'slam', modeT: 0.2 })), 'drawImage');
  assert(d.length === 1 && d[0].args[0] === enforcerFrames('slam')[1], 'loaded: the slam frame itself');
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
