// combat-movement-v2 task 10.7 part 1: record the real game (Builder test path, ?test=1) with ?hero=hero-v7.
// Deterministic: requestAnimationFrame is replaced by a stepper (1/60 s per step) so key timing is exact and
// screenshots never stall game time. A read-only probe is appended to main.js AS SERVED (file on disk untouched)
// so the script can read player / level / camera state. Server binds 127.0.0.1 only and is closed at the end.
// node review_v7.mjs <scenario|all> [outDir]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const ROOT = normalize('C:/Users/diepowel/Documents/_kiro_tools/wt-overcharge');
const OUT = process.argv[3] || 'C:/Users/diepowel/Documents/_kiro_tools/rv7_review';   // copied to the Desktop at the end (Desktop writes hit EBUSY)
// Part 2 (after DEFAULT_PACK = 'hero-v7'): 4th arg "default" drops every ?hero= param, so the game's own default draws.
//   node review_v7.mjs 1_sprint_skid_turn,2_jump_land,4a_perfect_block,5a_combo_from_behind,8_hero_hurt C:/Users/diepowel/Documents/_kiro_tools/rv7_review_p2 default
const DEFAULT_ONLY = process.argv[4] === 'default';
const PORT = 3411;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.css': 'text/css', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.svg': 'image/svg+xml' };
const PROBE = `
;window.__review = { get player(){ return player; }, get level(){ return level; }, get camX(){ return camX; }, get camY(){ return camY; }, get state(){ return state; }, get snap(){ return _snap; } };
`;
// Task 11.1 adds the read-only `snap` getter (the checkpoint snapshot main.js holds), so clip 14 can compare the
// restored Enforcer with what was saved. Nothing in the probe writes game state.
const server = createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const f = normalize(join(ROOT, p === '/' ? '/index.html' : p));
    if (!f.startsWith(ROOT + sep)) { res.writeHead(403); res.end(); return; }
    let b = await readFile(f);
    if (p === '/src_scroll/main.js') b = Buffer.concat([b, Buffer.from(PROBE)]);
    res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(b);
  } catch { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
console.log('server', JSON.stringify(server.address()));

// ── Test level: Level-1 tiles and background, flat street, wall on the left, a 3-tile ledge, a closed gate on the right.
const COLS = 48, ROWS = 22, FLOOR_ROW = 19, T = 32, FLOOR_Y = FLOOR_ROW * T; // 608
function makeLevel({ start, enemies = [], checkpoints = [] }) {
  const tiles = new Array(COLS * ROWS).fill(0);
  const set = (c, r, v) => { tiles[r * COLS + c] = v; };
  for (let c = 0; c < COLS; c++) { set(c, FLOOR_ROW, 43); set(c, 20, 46); set(c, 21, 46); }
  for (let r = 12; r < FLOOR_ROW; r++) { set(0, r, 46); set(1, r, 47); set(46, r, 48); set(47, r, 46); }   // walls at both ends
  set(0, 11, 43); set(1, 11, 44); set(46, 11, 42); set(47, 11, 43);
  for (let c = 4; c <= 9; c++) { set(c, 16, c === 4 ? 42 : c === 9 ? 44 : 43); set(c, 17, c === 4 ? 48 : c === 9 ? 47 : 46); set(c, 18, c === 4 ? 48 : c === 9 ? 47 : 46); }
  return {
    name: 'COMBAT V2 REVIEW', number: 0, cols: COLS, background: 'night-city-rail', tiles,
    tileRotations: new Array(COLS * ROWS).fill(0), tileFlips: new Array(COLS * ROWS).fill(0),
    playerStart: start, decorations: [], sources: [], switches: [], platforms: [], npcs: [],
    gates: [{ id: 'gate_review', x: 40 * T, y: FLOOR_Y - 64, w: 32, h: 64, label: 'GATE', required: 8, isExit: false }],   // not the exit: an uncharged exit with no sources is a fail state
    enemies, checkpoints,
  };
}
const ENF = (x, facing, left, right, extra = {}) => ({ type: 'enforcer', x, y: FLOOR_Y - 46, patrolLeft: left, patrolRight: right, speed: 45, facing, ...extra });
const HERO_Y = FLOOR_Y - 30;

// ── Recorder
async function run(sc) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 578 }, deviceScaleFactor: 1 });
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  page.on('requestfailed', r => errs.push('requestfailed: ' + r.url()));
  page.on('response', r => { if (r.status() >= 400) errs.push(`http ${r.status()}: ${r.url()}`); });
  // sc.stepMs (task 11.1, clip 14 only): 15.625 ms = 1/64 s is exact in binary, so every frame's dt is bit-identical
  // and a restored run can be compared with the original bit for bit. 1000/60 gives dt values that differ in the
  // last bit as `now` grows.
  const STEP_MS = sc.stepMs || 1000 / 60, FPS = 1000 / STEP_MS;
  await page.addInitScript(({ l, ms }) => {
    localStorage.setItem('overcharge.testLevel', JSON.stringify(l));
    let q = [], now = 0;
    window.requestAnimationFrame = cb => { q.push(cb); return q.length; };
    window.cancelAnimationFrame = () => {};
    window.__step = n => { for (let i = 0; i < n; i++) { const run = q; q = []; now += ms; for (const cb of run) cb(now); } };
  }, { l: sc.level, ms: STEP_MS });
  const hero = DEFAULT_ONLY ? '' : sc.hero;
  const url = `http://127.0.0.1:${PORT}/index.html?test=1${hero ? '&hero=' + hero : ''}`;
  await page.goto(url);
  await page.waitForFunction(() => window.__review && window.__review.player, null, { timeout: 15000 }).catch(() => {});
  // warm every hero clip (lazy frames) and let images load in real time
  await page.evaluate(() => {
    const p = window.__review.player; if (!p) return;
    const S = ['idle','duck','walk','run','jump','ledge-climb','death','hurt','stunned','energy-strike','projectile-cast','wall-slide','grapple','ladder-up','ladder-down','absorb','discharge','fall','land','run-start','skid','turn','jab','cross','uppercut','air-strike','dash','block','block-hit'];
    for (const s of S) for (const d of ['east', 'west']) { try { p._sprites.get(s, d); } catch {} }
  });
  for (let i = 0; i < 10; i++) { await page.evaluate(() => window.__step(1)); await page.waitForTimeout(150); }
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => { const r = window.__review; return { pack: r.player?._sprites?.pack, state: r.state, camX: r.camX, camY: r.camY, enemies: r.level?.enemies?.length }; });
  console.log(sc.name, 'boot', JSON.stringify(info));
  // Full charge bar: with 0 charge and 0 pips any landed hit kills the hero (Player.scatter) and ends the clip in GAME OVER.
  // Task 11.1: `sc.energy` (default 25) lets clip 14 start with 1 charge so two landed hits kill the hero.
  // The hero wrapper is re-applied after every step because a checkpoint respawn builds a new Player.
  // The Enforcer's hit() is wrapped the same way (logging only) so hero hits show in the trace as 'E<-move'.
  await page.evaluate(en => {
    const r = window.__review; r.player.setEnergyState(en, 0); window.__hits = [];
    window.__wrapHero = () => { const p = window.__review.player; if (!p || p.__wrapped) return; p.__wrapped = true; const o = p.receiveHit; p.receiveHit = function (...a) { const res = o.apply(this, a); window.__hits.push({ kind: a[1]?.kind, r: res }); return res; }; };
    window.__wrapHero();
    const e = r.level.enemies.find(x => x.type === 'enforcer');
    if (e) { const oh = e.hit; e.hit = function (...a) { const res = oh.apply(this, a); window.__hits.push({ kind: 'E<-' + (a[1]?.move || 'bolt'), r: res }); return res; }; }
  }, sc.energy ?? 25);

  const W = sc.crop?.[0] || 480, H = sc.crop?.[1] || 240, FLOOR_AT = sc.floorAt || 190;
  const frames = [], trace = [];
  let stepN = 0;
  const snap = () => page.evaluate(() => {
    const r = window.__review, p = r.player, e = r.level.enemies.find(x => x.type === 'enforcer');
    return { t: 0, hx: +p.x.toFixed(1), hcx: p.cx, hcy: p.cy, hy: +p.y.toFixed(1), vx: +p.vx.toFixed(1), vy: +p.vy.toFixed(1), g: p.grounded, face: p._facingRight ? 1 : -1, anim: p._sprites.state, frame: p._sprites._current._frame,
      blk: p.blocking, dash: p.dashing, skid: p.skidding, stun: +p._stunTime.toFixed(2), hits: window.__hits.splice(0),
      st: r.state, dead: p.dead, ch: +p.charge.toFixed(2), cp: r.level.checkpoints.some(c => c.activated),
      e: e ? { x: +e.x.toFixed(1), cx: e.x + e.w / 2, cy: e.y + e.h / 2, face: e.facing, mode: e.mode, phase: e.phase, hp: e.hp, alive: e.alive, waves: e.waves.map(w => Math.round(w.x)),
        lostT: +e.lostT.toFixed(3), cd: +e.attackCd.toFixed(2), last: e.lastAttack, mT: +e.modeT.toFixed(2) } : null, camX: r.camX, camY: r.camY };
  });
  const capture = async () => {
    // The city backdrop is a separate canvas behind #game, so take a real page screenshot (composited layers).
    // Viewport height 578 = world H, so the presentation scale is exactly 1 and CSS px = world px.
    const c = await page.evaluate(({ W, H, FLOOR_AT, FLOOR_Y }) => {
      const r = window.__review, p = r.player, cv = document.getElementById('game'), b = cv.getBoundingClientRect();
      let x = Math.round(p.x + p.w / 2 - r.camX - W / 2), y = Math.round(FLOOR_Y - r.camY - FLOOR_AT);
      x = Math.max(0, Math.min(cv.width - W, x)); y = Math.max(0, Math.min(cv.height - H, y));
      return { x: x + b.left, y: y + b.top };
    }, { W, H, FLOOR_AT, FLOOR_Y });
    const buf = await page.screenshot({ clip: { x: c.x, y: c.y, width: W, height: H }, animations: 'allow', caret: 'initial' });
    frames.push('data:image/png;base64,' + buf.toString('base64'));
  };
  const api = {
    page,
    async step(n = 1, every = api.every) {
      for (let i = 0; i < n; i++) {
        await page.evaluate(() => { window.__step(1); window.__wrapHero(); }); stepN++;
        if (every && stepN % every === 0) { await capture(); const s = await snap(); s.t = +(stepN / FPS).toFixed(3); s.n = stepN; s.f = frames.length - 1; trace.push(s); api.hitLog.push(...s.hits); }
        else { const s = await snap(); if (s.hits.length) { s.t = +(stepN / FPS).toFixed(3); s.n = stepN; s.f = -1; trace.push(s); api.hitLog.push(...s.hits); } }
        await page.waitForTimeout(4);
      }
    },
    async until(pred, max = 300) { for (let i = 0; i < max; i++) { const s = await snap(); s.t = +(stepN / FPS).toFixed(3); s.n = stepN; api.hitLog.push(...s.hits); if (pred(s)) { if (s.hits.length) trace.push({ ...s, f: -1 }); return s; } if (s.hits.length) trace.push({ ...s, f: -1 }); await api.step(1); } return null; },
    down: k => page.keyboard.down(k), up: k => page.keyboard.up(k),
    async tap(k, n = 2) { await page.keyboard.down(k); await api.step(n); await page.keyboard.up(k); },
    async look() { const s = await snap(); s.t = +(stepN / FPS).toFixed(3); s.n = stepN; api.hitLog.push(...s.hits); if (s.hits.length) trace.push({ ...s, f: -1 }); return s; },
    // Task 11.1 helpers. `every` = capture period in steps (0 = step without capturing; the trace still logs hits).
    every: sc.every || 3,
    hitLog: [],   // every hit result seen so far (step() consumes the page's hit list, so `until` predicates read this)
    get stepN() { return stepN; },
    note(text) { trace.push({ note: text, t: +(stepN / FPS).toFixed(3), f: -1 }); },
    // The Enforcer exactly as Level.snapshot() would save him now (read-only: snapshot() only copies fields).
    eFull: () => page.evaluate(() => { const r = window.__review, i = r.level.enemies.findIndex(x => x.type === 'enforcer'); return JSON.stringify(r.level.snapshot().enemies[i]); }),
    // The Enforcer as main.js's checkpoint snapshot (_snap) holds him, plus the saved respawn point and hero energy.
    savedE: () => page.evaluate(() => { const r = window.__review, i = r.level.enemies.findIndex(x => x.type === 'enforcer'); const s = r.snap; return { e: JSON.stringify(s.level.enemies[i]), respawnX: s.respawnX, respawnY: s.respawnY, player: s.player }; }),
  };
  const extra = await sc.script(api);
  if (extra) { await mkdir(`${OUT}/_frames/${sc.name}`, { recursive: true }); await writeFile(`${OUT}/_frames/${sc.name}/extra.json`, JSON.stringify(extra, null, 1)); }
  await mkdir(`${OUT}/_frames/${sc.name}`, { recursive: true });
  const files = [];
  // EBUSY seen on overwrite (a scanner holding the old PNG): retry a few times.
  const put = async (f, b) => { for (let k = 0; ; k++) { try { await writeFile(f, b); return; } catch (e) { if (e.code !== 'EBUSY' || k > 20) throw e; await new Promise(r => setTimeout(r, 250)); } } };
  for (let i = 0; i < frames.length; i++) { const f = `${OUT}/_frames/${sc.name}/f${String(i).padStart(3, '0')}.png`; await put(f, Buffer.from(frames[i].split(',')[1], 'base64')); files.push(f); }
  // one entry per line; valid JSON (the old '},{' replace also broke note strings that contained '},{')
  await put(`${OUT}/_frames/${sc.name}/trace.json`, '[\n' + trace.map(x => JSON.stringify(x)).join(',\n') + '\n]\n');
  const noise = /favicon|level-slot/;
  const errors = errs.filter(e => !noise.test(e));
  await put(`${OUT}/_frames/${sc.name}/console.txt`, errors.join('\n') || '(no console errors or warnings)');
  console.log(sc.name, 'frames', frames.length, 'console', errors.length, JSON.stringify(errors.slice(0, 6)));
  // GIF (2x) + contact sheet (8 frames, 2x) in a blank page of the same browser
  const enc = await browser.newPage(); await enc.setContent('<body></body>');
  // Harness-only debug overlay (task 11.1, clips 13 and 14): text from the trace, drawn on the GIF / sheet copy
  // of each frame. The game canvas never sees it.
  const texts = sc.overlay ? frames.map((_, i) => { const s = trace.find(x => x.f === i); return s ? sc.overlay(s) : ''; }) : null;
  const gif = await enc.evaluate(encodeGif, { urls: frames, delay: sc.delay || 5, scale: 2, texts });
  await put(`${OUT}/${sc.name}.gif`, Buffer.from(gif, 'base64'));
  // Contact sheet frames: given, or the frames where the hero animation / Enforcer mode changes (+2 frames, so the
  // new pose is on screen), sampled down or padded to 8.
  // Task 11.1: hand-picked sheet frames for the default-pack runs (the automatic pick skipped the contact frames).
  let pick = sc.sheet || (DEFAULT_ONLY ? SHEETS_T111[sc.name] : null);
  if (!pick && sc.sheetAround) {
    // frames around the first hit with this result: the capture on/after the hit, then offsets
    const i = trace.findIndex(s => s.hits?.some(h => h.r === sc.sheetAround));
    const h = i < 0 ? 0 : (trace.slice(i).find(s => s.f >= 0)?.f ?? 0);
    pick = [-3, 0, 2, 4, 6, 9, 14, 24].map(d => Math.max(0, Math.min(frames.length - 1, h + d)));
  }
  if (!pick) {
    const ch = []; let last = '';
    for (const s of trace) { if (s.f < 0) continue; const k = `${s.anim}|${s.e ? s.e.phase + s.e.mode : ''}`; if (k !== last) { ch.push(Math.min(frames.length - 1, s.f + 2)); last = k; } }
    let u = [...new Set(ch)];
    if (u.length > 8) u = Array.from({ length: 8 }, (_, i) => u[Math.round(i * (u.length - 1) / 7)]);
    for (let i = 0; u.length < 8 && i < 16; i++) { const c = Math.round(i * (frames.length - 1) / 15); if (!u.includes(c)) u.push(c); }
    pick = u.sort((a, b) => a - b);
  }
  const labels = pick.map(i => { const s = trace.find(x => x.f === i); return s ? `#${i} t=${s.t}s ${s.anim}${s.e ? ' | E:' + s.e.phase + '/' + s.e.mode + ' hp' + s.e.hp : ''}` : `#${i}`; });
  const sheet = await enc.evaluate(contactSheet, { urls: pick.map(i => frames[i]), labels, scale: 2, cols: 2, texts: texts ? pick.map(i => texts[i]) : null });
  await put(`${OUT}/${sc.name}_sheet.png`, Buffer.from(sheet, 'base64'));
  console.log(sc.name, 'gif+sheet written', pick.join(','));
  await browser.close();
  return { name: sc.name, frames: frames.length, errors, trace };
}

// (page.evaluate serialises each function on its own, so the overlay drawer is repeated inside both.)
async function contactSheet({ urls, labels, scale, cols, texts }) {
  const drawOverlay = (g, text, ox, oy) => {
    if (!text) return;
    g.font = 'bold 16px monospace';
    const lines = text.split('\n');
    const w = Math.max(...lines.map(l => g.measureText(l).width)) + 12;
    g.fillStyle = 'rgba(0,0,0,0.72)'; g.fillRect(ox + 4, oy + 4, w, lines.length * 19 + 8);
    g.fillStyle = '#7dffb0'; lines.forEach((l, k) => g.fillText(l, ox + 10, oy + 21 + k * 19));
  };
  const load = s => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = s; });
  const imgs = []; for (const u of urls) imgs.push(await load(u));
  const w = imgs[0].width * scale, h = imgs[0].height * scale, rows = Math.ceil(imgs.length / cols), LH = 22;
  const c = document.createElement('canvas'); c.width = w * cols + (cols - 1) * 4; c.height = rows * (h + LH) + (rows - 1) * 4;
  const g = c.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false;
  imgs.forEach((im, k) => { const x = (k % cols) * (w + 4), y = Math.floor(k / cols) * (h + LH + 4); g.fillStyle = '#000'; g.fillRect(x, y, w, LH); g.fillStyle = '#ffe680'; g.font = '15px monospace'; g.fillText(labels[k], x + 4, y + 16); g.drawImage(im, x, y + LH, w, h); if (texts) drawOverlay(g, texts[k], x, y + LH); });
  return c.toDataURL('image/png').split(',')[1];
}

// GIF89a encoder (same algorithm as make_gif.mjs): <=256 colours by frequency, nearest for the rest, looping.
async function encodeGif({ urls, delay, scale, texts }) {
  const S = scale, D = delay;
  const drawOverlay = (g, text, ox, oy) => {
    if (!text) return;
    g.font = 'bold 16px monospace';
    const lines = text.split('\n');
    const w = Math.max(...lines.map(l => g.measureText(l).width)) + 12;
    g.fillStyle = 'rgba(0,0,0,0.72)'; g.fillRect(ox + 4, oy + 4, w, lines.length * 19 + 8);
    g.fillStyle = '#7dffb0'; lines.forEach((l, k) => g.fillText(l, ox + 10, oy + 21 + k * 19));
  };
  const load = src => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = src; });
  const frames = [];
  for (const [n, u] of urls.entries()) { const i = await load(u); const c = document.createElement('canvas'); c.width = i.width * S; c.height = i.height * S; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = false; g.drawImage(i, 0, 0, c.width, c.height); if (texts) drawOverlay(g, texts[n], 0, 0); frames.push(g.getImageData(0, 0, c.width, c.height)); }
  const W = frames[0].width, H = frames[0].height;
  const count = new Map(); for (const f of frames) for (let i = 0; i < f.data.length; i += 4 * S) { const k = f.data[i] << 16 | f.data[i + 1] << 8 | f.data[i + 2]; count.set(k, (count.get(k) || 0) + 1); }
  const keep = [...count.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]).slice(0, 256);
  const idx = new Map(keep.map((k, i) => [k, i])); const rgb = k => [k >> 16 & 255, k >> 8 & 255, k & 255];
  const nearest = k => { if (idx.has(k)) return idx.get(k); const c = rgb(k); let bi = 0, bd = 1e12; keep.forEach((p, i) => { const q = rgb(p); const d = (c[0] - q[0]) ** 2 + (c[1] - q[1]) ** 2 + (c[2] - q[2]) ** 2; if (d < bd) { bd = d; bi = i; } }); idx.set(k, bi); return bi; };
  let bits = 1; while ((1 << bits) < keep.length) bits++; bits = Math.max(bits, 2);
  const bytes = []; const w16 = v => bytes.push(v & 255, v >> 8 & 255);
  for (const ch of 'GIF89a') bytes.push(ch.charCodeAt(0));
  w16(W); w16(H); bytes.push(0x80 | (bits - 1) | ((bits - 1) << 4), 0, 0);
  for (let i = 0; i < (1 << bits); i++) { const c = i < keep.length ? rgb(keep[i]) : [0, 0, 0]; bytes.push(c[0], c[1], c[2]); }
  bytes.push(0x21, 0xFF, 11); for (const ch of 'NETSCAPE2.0') bytes.push(ch.charCodeAt(0)); bytes.push(3, 1, 0, 0, 0);
  const lzw = (pix, minCode) => { const clear = 1 << minCode, eoi = clear + 1; let size = minCode + 1, next = eoi + 1; let dict = new Map(); const out = []; let cur = 0, nb = 0; const emit = c => { cur |= c << nb; nb += size; while (nb >= 8) { out.push(cur & 255); cur >>= 8; nb -= 8; } };
    emit(clear); let prefix = pix[0];
    for (let i = 1; i < pix.length; i++) { const k = (prefix << 8 | pix[i]); if (dict.has(k)) prefix = dict.get(k); else { emit(prefix); if (next < 4096) { dict.set(k, next++); if (next - 1 === (1 << size) && size < 12) size++; } else { emit(clear); dict = new Map(); size = minCode + 1; next = eoi + 1; } prefix = pix[i]; } }
    emit(prefix); emit(eoi); if (nb > 0) out.push(cur & 255); return out; };
  for (const f of frames) {
    bytes.push(0x21, 0xF9, 4, 0x04, D & 255, D >> 8 & 255, 0, 0);
    bytes.push(0x2C); w16(0); w16(0); w16(W); w16(H); bytes.push(0);
    const pix = new Uint8Array(W * H); for (let i = 0, p = 0; i < f.data.length; i += 4, p++) pix[p] = nearest(f.data[i] << 16 | f.data[i + 1] << 8 | f.data[i + 2]);
    bytes.push(bits); const data = lzw(pix, bits);
    for (let i = 0; i < data.length; i += 255) { const n = Math.min(255, data.length - i); bytes.push(n); for (let j = 0; j < n; j++) bytes.push(data[i + j]); } bytes.push(0);
  }
  bytes.push(0x3B);
  let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.slice(i, i + 8192)); return btoa(s);
}

// ── Scenarios
const gap = s => Math.abs(s.e.cx - s.hcx) - (30 + 22) / 2; // box gap: enforcer W 30, hero W 22 (approx; logged)
async function sprintSkid(a) {
  await a.step(20);                                             // idle
  await a.down('ShiftLeft'); await a.down('ArrowRight'); await a.step(66);   // run-start → sprint
  await a.up('ArrowRight'); await a.step(36);                   // SKID (release)
  await a.down('ArrowLeft'); await a.step(60);                  // run back left at sprint
  await a.down('ArrowRight'); await a.up('ArrowLeft'); await a.step(48); // reversal: skid → turn → run right
  await a.up('ArrowRight'); await a.up('ShiftLeft'); await a.step(30);
}
async function combo(a) {
  // hero behind the Enforcer (he faces left, walking away); walk up to his back, then K,K,K
  await a.step(6);
  await a.down('ArrowLeft');
  await a.until(s => gap(s) <= 6, 240);
  await a.up('ArrowLeft');
  await a.tap('KeyK'); await a.step(10);                        // jab  (t=0)
  await a.tap('KeyK'); await a.step(13);                        // cross (buffered)
  await a.tap('KeyK'); await a.step(90);                        // uppercut, then watch the Hunt start
}
// ── Task 11.1 helpers
const SHEETS_T111 = {
  '3_dash_through_ram': [25, 38, 45, 46, 47, 48, 49, 58],
  '4a_perfect_block': [28, 46, 48, 49, 50, 52, 60, 80],
  '5a_combo_from_behind': [49, 51, 55, 57, 60, 61, 68, 83],
  '10_air_strike': [9, 20, 29, 32, 33, 34, 37, 46],
  '12a_slam_blocked': [53, 57, 63, 66, 70, 74, 75, 77],
  '12b_slam_jumped': [53, 58, 64, 67, 71, 74, 77, 83],
  '13_hunt_lost_sight': [40, 44, 63, 70, 95, 110, 125, 171],
  '14_checkpoint_mid_hunt': [70, 89, 119, 129, 155, 159, 189, 199],
  '15_bug_ram_through_block': [81, 91, 95, 98, 100, 101, 102, 104],
};
const dist = s => Math.hypot(s.e.cx - s.hcx, s.e.cy - s.hcy);   // centre to centre, the melee reach test (ATTACK_RADIUS 65)
async function slamOpen(a) {
  // same opening as clip 6: one jab from behind starts the Hunt, a dash right puts the hero in slam range (56-200 px)
  await a.step(6);
  await a.down('ArrowLeft'); await a.until(s => gap(s) <= 6, 240); await a.up('ArrowLeft');
  await a.tap('KeyK'); await a.step(4);
  await a.down('ArrowRight'); await a.tap('KeyJ', 2); await a.step(8); await a.up('ArrowRight');
  await a.step(8);
}
async function ledgeEscape(a) {
  // Enforcer walks right with the hero behind him on the left. Jab his back (Hunt), dash left, jump up the ledge.
  await a.step(4);
  await a.down('ArrowRight'); await a.until(s => gap(s) <= 6, 240); await a.up('ArrowRight');
  await a.tap('KeyK'); await a.step(12);
  await a.down('ArrowLeft'); await a.tap('KeyJ', 2);
  await a.until(s => !s.dash && s.hx <= 336, 120);                       // Left held: walk to the foot of the ledge
  await a.tap('ArrowUp', 8);
  let s = await a.until(s => s.g && s.hy < 500, 120);                    // standing on the ledge (feet at y 512)
  if (!s) { await a.tap('ArrowUp', 8); s = await a.until(s => s.g && s.hy < 500, 120); }
  if (!s) throw new Error('hero never got onto the ledge');
  a.note('hero on the ledge');
  return s;
}
const M14 = { snap: Infinity, dead: Infinity, res: Infinity,
  label(s) { const n = s.n, F = 64;
    if (n >= this.res) return `B: after restore +${((n - this.res) / F).toFixed(2)} s`;
    if (n >= this.dead) return 'GAME OVER (press R)';
    if (n >= this.snap) return `A: after checkpoint +${((n - this.snap) / F).toFixed(2)} s`;
    return 'before the checkpoint'; } };

const SC = {
  '1_sprint_skid_turn': { hero: 'hero-v7', sheet: [3, 8, 20, 29, 32, 61, 67, 70], level: makeLevel({ start: { x: 12 * T, y: HERO_Y } }), script: sprintSkid },
  '2_jump_land': { hero: 'hero-v7', sheet: [5, 13, 23, 64, 73, 91, 110, 118], crop: [384, 352], floorAt: 300, level: makeLevel({ start: { x: 6 * T, y: 16 * T - 30 } }), script: async a => {
    await a.step(15);
    await a.tap('ArrowUp', 3); await a.until(s => s.g && s.vy === 0 && s.hy < 500, 120); await a.step(18);   // jump in place on the ledge
    await a.down('ArrowRight'); await a.until(s => !s.g, 120); await a.up('ArrowRight');                   // step off the 96 px ledge
    await a.until(s => s.g, 120); await a.step(24);                                                       // landing from height
    await a.down('ShiftLeft'); await a.down('ArrowRight'); await a.step(30); await a.tap('ArrowUp', 6); await a.until(s => s.g, 120); await a.step(6);
    await a.up('ArrowRight'); await a.up('ShiftLeft'); await a.step(30);
  } },
  '3_dash_through_ram': { hero: 'hero-v7', level: makeLevel({ start: { x: 15 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 12 * T, 30 * T)] }), script: async a => {
    await a.step(10);
    let s = await a.until(s => s.e.mode === 'windup', 60);
    if (!s) { await a.down('ArrowRight'); s = await a.until(s => s.e.mode === 'windup', 200); await a.up('ArrowRight'); }
    await a.until(s => s.e.mode === 'rush' && gap(s) <= 34, 200);
    await a.tap('KeyJ', 2);                                       // DASH (facing right, through him)
    await a.step(60);
  } },
  '4a_perfect_block': { hero: 'hero-v7', level: makeLevel({ start: { x: 15 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 12 * T, 30 * T)] }), script: async a => {
    await a.step(10);
    let s = await a.until(s => s.e.mode === 'windup', 60);
    if (!s) { await a.down('ArrowRight'); s = await a.until(s => s.e.mode === 'windup', 200); await a.up('ArrowRight'); }
    await a.until(s => s.e.mode === 'rush' && gap(s) <= 16, 200);
    await a.down('KeyI'); await a.step(30); await a.up('KeyI');   // pressed ~0.06 s before contact → perfect
    await a.step(84);                                             // stagger 1.2 s
  } },
  '4b_normal_block': { hero: 'hero-v7', level: makeLevel({ start: { x: 15 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 12 * T, 30 * T)] }), script: async a => {
    await a.step(10);
    let s = await a.until(s => s.e.mode === 'windup', 60);
    if (!s) { await a.down('ArrowRight'); s = await a.until(s => s.e.mode === 'windup', 200); await a.up('ArrowRight'); }
    await a.down('KeyI');                                         // held from the wind-up (>0.15 s before contact) → normal block
    await a.until(s => s.e.mode === 'recover' || s.e.mode === 'stagger' || s.stun > 0, 200);
    await a.step(20); await a.up('KeyI'); await a.step(40);
  } },
  '5a_combo_from_behind': { hero: 'hero-v7', level: makeLevel({ start: { x: 26 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: combo },
  '5b_shield_clang': { hero: 'hero-v7', level: makeLevel({ start: { x: 23 * T - 30, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await a.step(4); await a.tap('KeyK'); await a.step(24); await a.tap('KeyK'); await a.step(60);   // two jabs into the shield, then his answer
  } },
  // Task 11.3 (merge with the projectile FX pass): one bolt into his back (landed: projectile impact + hit-stop,
  // no impact-small) and one into his shield (projectile shield impact + clang). Not part of the recorded proof.
  '16a_bolt_back': { hero: 'hero-v7', level: makeLevel({ start: { x: 28 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await a.step(4); await a.tap('ArrowLeft', 2); await a.step(4); await a.tap('KeyL'); await a.step(45);
  } },
  '16b_bolt_shield': { hero: 'hero-v7', level: makeLevel({ start: { x: 19 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await a.step(4); await a.tap('ArrowRight', 2); await a.step(4); await a.tap('KeyL'); await a.step(45);
  } },
  '6_hunt_bash_slam': { hero: 'hero-v7', crop: [480, 240], floorAt: 190, level: makeLevel({ start: { x: 26 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await a.step(6);
    await a.down('ArrowLeft'); await a.until(s => gap(s) <= 6, 240); await a.up('ArrowLeft');
    await a.tap('KeyK'); await a.step(4);                         // one jab from behind → Hunt
    await a.down('ArrowRight'); await a.tap('KeyJ', 2); await a.step(8); await a.up('ArrowRight');   // dash away to slam range
    await a.step(8); await a.tap('ArrowLeft', 3);                 // dash over: face him
    let jumped = 0, bashed = false, escaped = false;
    for (let i = 0; i < 360; i++) {
      const s = await a.look();
      if (s.e.mode === 'bash' && s.stun > 0) bashed = true;
      const w = s.e.waves.find(x => Math.abs(x - s.hcx) < 46);
      if (w !== undefined && s.g && jumped < 3) { await a.tap('ArrowUp', 6); jumped++; continue; }
      if (bashed && !escaped && s.stun === 0) { escaped = true; await a.down('ShiftLeft'); await a.down('ArrowRight'); await a.step(50); await a.up('ArrowRight'); await a.up('ShiftLeft'); continue; }
      if (escaped && i > 0 && s.e.mode === 'chase' && Math.abs(s.e.cx - s.hcx) > 150) { await a.step(30); break; }
      await a.step(1);
    }
  } },
  // Part 2: the hero stands facing the Enforcer and lets his ram land. Every step captured (60 fps) so the
  // 0.08 s white flash and the red flicker are both on frames; the GIF plays at 2 cs (about half speed).
  '8_hero_hurt': { hero: '', every: 1, delay: 2, sheetAround: 'landed', level: makeLevel({ start: { x: 15 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 12 * T, 30 * T)] }), script: async a => {
    await a.step(10);
    let s = await a.until(s => s.e.mode === 'windup', 60);
    if (!s) { await a.down('ArrowRight'); s = await a.until(s => s.e.mode === 'windup', 200); await a.up('ArrowRight'); }
    await a.until(s => s.stun > 0, 240);                          // his ram lands on the standing hero
    await a.step(60);
  } },
  // ── Task 11.1 (default pack, no ?hero=) ──
  // 10: sprint at his back, jump, K on the way down within reach → air strike from behind.
  '10_air_strike': { hero: '', level: makeLevel({ start: { x: 27 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await a.step(6);
    await a.down('ShiftLeft'); await a.down('ArrowLeft'); await a.until(s => gap(s) <= 50, 240);
    await a.tap('ArrowUp', 6);
    const s = await a.until(s => !s.g && s.vy > 0 && dist(s) < 58, 70);
    a.note(s ? 'K in the air, centre distance ' + dist(s).toFixed(1) : 'K fallback (never within 58 px)');
    await a.tap('KeyK'); await a.up('ArrowLeft'); await a.up('ShiftLeft');
    await a.until(s => s.g, 90); await a.step(50);
  } },
  // 11: one jab from behind → Hunt → he turns and bashes (2 shoves); recover; the hero walks back in while
  // his attack cooldown runs (chase, red visor) and the next attack is a second bash.
  '11_hunt_chase_bash': { hero: '', level: makeLevel({ start: { x: 26 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await a.step(6);
    await a.down('ArrowLeft'); await a.until(s => gap(s) <= 6, 240); await a.up('ArrowLeft');
    await a.tap('KeyK'); await a.step(4);
    await a.until(s => s.e.mode === 'bash', 120);
    await a.until(s => s.e.mode !== 'bash', 150);              // first bash over → recover
    await a.until(s => s.e.mode === 'chase' && s.stun === 0, 120);
    const s = await a.look(); const key = s.e.cx > s.hcx ? 'ArrowRight' : 'ArrowLeft';
    await a.down(key); await a.until(s => Math.abs(s.e.cx - s.hcx) < 46 || s.e.mode !== 'chase', 120); await a.up(key);
    await a.until(s => s.e.mode === 'bash', 120);
    await a.until(s => s.e.mode !== 'bash', 150); await a.step(24);
  } },
  // 12a: jab → dash out to slam range → hold I facing him: the Shockwave is blocked (no stun).
  '12a_slam_blocked': { hero: '', level: makeLevel({ start: { x: 26 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await slamOpen(a);
    await a.down('KeyI'); await a.step(2); await a.tap('ArrowLeft', 2);   // in Block a direction key only turns him
    const s = await a.until(() => a.hitLog.some(h => h.kind === 'wave'), 200);
    a.note('wave hit: ' + JSON.stringify(a.hitLog));
    await a.step(30); await a.up('KeyI'); await a.step(6);
  } },
  // 15 (found while recording 12a): keep holding I facing him after the blocked Shockwave. His fast ram starts
  // while the 1.2 s contact cooldown from the blocked wave is still running, so the ram passes into the hero's
  // body with no contact; the first contact after the cooldown has his centre past the hero's centre, which
  // receiveHit reads as a hit from behind: 'landed' through a front block.
  '15_bug_ram_through_block': { hero: '', level: makeLevel({ start: { x: 26 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await slamOpen(a);
    await a.down('KeyI'); await a.step(2); await a.tap('ArrowLeft', 2);
    await a.until(() => a.hitLog.some(h => h.kind === 'ram'), 200);
    await a.step(12); await a.up('KeyI'); await a.step(12);
  } },
  // 12b: same opening, face him, jump the Shockwave.
  '12b_slam_jumped': { hero: '', level: makeLevel({ start: { x: 26 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: async a => {
    await slamOpen(a);
    await a.tap('ArrowLeft', 3);
    await a.until(s => s.g && s.e.waves.some(x => Math.abs(x - s.hcx) < 46), 200);
    await a.tap('ArrowUp', 6);
    await a.until(s => s.g, 90); await a.step(30);
  } },
  // 13: jab from behind, dash away, jump up the 96 px ledge (feet 96 px above his, so Hunt sight fails); he chases
  // to the ledge face, loses the Hero for 3 s, leaves the Hunt and walks back into his patrol range.
  '13_hunt_lost_sight': { hero: '', crop: [640, 240], overlay: s => `E ${s.e.phase}/${s.e.mode}   unseen ${s.e.lostT.toFixed(2)} s\nE x ${s.e.x}   patrol range 448..960`,
    level: makeLevel({ start: { x: 12 * T, y: HERO_Y }, enemies: [ENF(14 * T + 8, 1, 14 * T, 30 * T)] }), script: async a => {
    await ledgeEscape(a);
    await a.until(s => s.hcx < 240, 90); await a.up('ArrowLeft');
    a.note('hero standing on the ledge');
    await a.until(s => s.e.phase === 'patrol', 420);
    a.note('back in patrol');
    await a.step(30);
  } },
  // 14: as 13 with a checkpoint flag on the ledge and 1 charge. Walking into the flag mid-Hunt runs the game's own
  // checkpoint (_takeSnapshot). A = the Enforcer for 5.5 s after it. Then the hero drops down and is hit until dead
  // (GAME OVER), R runs the game's own _respawn(). B = the Enforcer for 5.5 s after the restore. A and B are compared
  // field by field (Level.snapshot() form) every frame. The hero is out of his sight on the ledge in both.
  '14_checkpoint_mid_hunt': { hero: '', energy: 1, stepMs: 15.625, crop: [640, 240], overlay: s => `${M14.label(s)}\nE ${s.e.phase}/${s.e.mode}   unseen ${s.e.lostT.toFixed(2)} s   x ${s.e.x}`,
    level: makeLevel({ start: { x: 12 * T, y: HERO_Y }, enemies: [ENF(14 * T + 8, 1, 14 * T, 30 * T)], checkpoints: [{ id: 'CP_REVIEW', x: 224, y: 16 * T, label: 'CP' }] }), script: async a => {
    await ledgeEscape(a);
    const s0 = await a.until(s => s.cp, 120); await a.up('ArrowLeft');
    if (!s0) throw new Error('checkpoint never activated');
    const saved = await a.savedE();
    M14.snap = a.stepN; a.note('checkpoint snapshot taken (A0)');
    const N = 352, A = [await a.eFull()];   // 5.5 s at 64 fps; the first 3 s are captured
    for (let k = 1; k <= N; k++) { if (k === 193) a.every = 0; await a.step(1); A.push(await a.eFull()); }
    // Death run (not captured): walk to him, stand, let his attacks land (1 charge → second landed hit kills).
    await a.down('ArrowRight'); await a.until(s => gap(s) < 70, 600); await a.up('ArrowRight');
    const d = await a.until(s => s.st === 3, 1800);
    a.every = 3; M14.dead = a.stepN; a.note('GAME OVER ' + (d ? 'at t=' + d.t + ' s, hits ' + JSON.stringify(a.hitLog.filter(h => !h.kind.startsWith('E<-'))) : 'NOT reached'));
    await a.step(18);
    await a.down('KeyR'); await a.step(1); await a.up('KeyR');
    const r0 = await a.look();
    M14.res = a.stepN; a.note('R pressed: checkpoint restore (B0)');
    const B = [await a.eFull()];
    for (let k = 1; k <= N; k++) { if (k === 193) a.every = 0; await a.step(1); B.push(await a.eFull()); }
    const diffs = []; for (let k = 0; k <= N; k++) if (A[k] !== B[k]) diffs.push(k);
    const timeline = arr => { const out = []; let last = ''; arr.forEach((j, k) => { const o = JSON.parse(j); const key = o.phase + '/' + o.mode; if (key !== last) { out.push({ k, t: +(k / 64).toFixed(3), phase: o.phase, mode: o.mode, x: +o.x.toFixed(2), lostT: +o.lostT.toFixed(3) }); last = key; } }); return out; };
    return { snapshotStep: M14.snap, restoreStep: M14.res, deathAt: d?.t ?? null, saved,
      A0_equals_saved: A[0] === saved.e, B0_equals_saved: B[0] === saved.e,
      framesCompared: N + 1, mismatches: diffs.length, firstMismatch: diffs[0] ?? null,
      firstMismatchA: diffs.length ? A[diffs[0]] : null, firstMismatchB: diffs.length ? B[diffs[0]] : null,
      A_last: A[N], B_last: B[N], timelineA: timeline(A), timelineB: timeline(B),
      heroAtSnapshot: { x: s0.hx, y: s0.hy, ch: s0.ch }, heroAfterRestore: { x: r0.hx, y: r0.hy, g: r0.g, ch: r0.ch, state: r0.st, dead: r0.dead } };
  } },
  '7a_v3_sprint_skid_turn': { hero: '', level: makeLevel({ start: { x: 12 * T, y: HERO_Y } }), script: sprintSkid },
  '7b_v3_combo_from_behind': { hero: '', level: makeLevel({ start: { x: 26 * T, y: HERO_Y }, enemies: [ENF(23 * T, -1, 14 * T, 30 * T)] }), script: combo },
};

await mkdir(OUT, { recursive: true });
const want = process.argv[2] || 'all';
const summary = [];
try {
  for (const [name, sc] of Object.entries(SC)) {
    if (want !== 'all' && !want.split(',').includes(name)) continue;
    try {
      const r = await run({ name, ...sc });
      summary.push({ name, frames: r.frames, errors: r.errors.length });
    } catch (e) { console.log(name, 'FAILED', e.stack); summary.push({ name, failed: String(e.message) }); }
  }
} finally { server.close(); console.log('server closed'); }
console.log(JSON.stringify(summary));
process.exit(0);   // a scenario that threw may leave its browser open; end the run anyway
