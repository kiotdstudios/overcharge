// Night City Wall tileset (12-25): registry, manifest, art sizes, seam invariant,
// and the ladder strip renderer. Chief: "make a tileset that i can use to make it seemless".
import fs from 'node:fs';
import zlib from 'node:zlib';
let pass = 0, fail = 0;
const ok = (c, m) => { (c ? pass++ : fail++); console.log(`${c ? '✓' : '✗'} ${m}`); };

function png(path) {                      // minimal RGBA8 PNG decoder (non-interlaced)
  const b = fs.readFileSync(path);
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), ct = b[25];
  let off = 8, idat = [];
  while (off < b.length) {
    const len = b.readUInt32BE(off), type = b.toString('ascii', off + 4, off + 8);
    if (type === 'IDAT') idat.push(b.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), bpp = ct === 6 ? 4 : 3, stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, up = y ? out[(y - 1) * stride + x] : 0,
            ul = (y && x >= bpp) ? out[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - ul, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - ul); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? up : ul); }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, px: (x, y) => Array.from(out.subarray(y * stride + x * bpp, y * stride + x * bpp + bpp)).join(',') };
}

const reg = (f) => Object.fromEntries([...fs.readFileSync(f, 'utf8').matchAll(/^\s*(\d+): '([^']+)',/gm)].map(m => [+m[1], m[2]]));
const rRun = reg('src_scroll/render.js'), rEd = reg('editor/state.js');
const ids = ['roof_l','roof_c','roof_r','roof_c_drip','fill_l','fill_c','fill_r','slab_l','slab_c','slab_r'].map(n => 'env_ncw_' + n);
ids.forEach((id, i) => ok(rRun[60 + i] === id && rEd[60 + i] === id, `value ${60 + i} -> ${id} in runtime AND editor registry`));
const manifest = JSON.parse(fs.readFileSync('assets/ASSET_MANIFEST.json', 'utf8'));
const byId = Object.fromEntries(manifest.assets.map(a => [a.id, a]));
const renderSrc = fs.readFileSync('src_scroll/render.js', 'utf8');
for (const id of ids) {
  const a = byId[id];
  ok(a && a.category === 'tile' && fs.existsSync(a.path) && renderSrc.includes(`'${id}': '${a.path}'`), `${id}: manifest tile entry, file on disk, TILE_PATHS match`);
}
const walls = manifest.assets.filter(a => /\/night_city_wall\/walls\//.test(a.path));
ok(walls.length >= 17, `${walls.length} back-wall pieces in the manifest`);
ok(walls.every(a => a.category === 'wall' && fs.existsSync(a.path)), 'every wall piece is category "wall" (snaps to 32, draws behind tiles) and exists');
const all = [...ids.map(i => byId[i].path), ...walls.map(a => a.path)];
ok(all.every(p => { const i = png(p); return i.w === 32 && i.h === 32; }), 'every piece is 32x32 (1x, same density as the filler walls)');
// Seam invariant: bricks crossing the left/right tile edge are identical in every plain piece.
const plain = ['walls/ncw_wall_c_a', 'walls/ncw_wall_c_b', 'walls/ncw_wall_c_c', 'tiles/ncw_fill_c'].map(n => png(`assets/tilesets/night_city_wall/${n}.png`));
const crossRows = [5,6,7,8,9, 16,17,18,19,20, 26,27,28,29,30,31].filter(y => ![9,20,31].includes(y));
let diffs = 0;
for (const im of plain.slice(1)) for (const y of crossRows) for (const x of [24,25,26,27,28,29,30,31,0,1,2,3,4,5,6,7]) if (im.px(x, y) !== plain[0].px(x, y)) diffs++;
ok(diffs === 0, `edge-crossing bricks match across plain variants (${diffs} diffs)`);
const mortar = [4, 9, 15, 20, 25, 31];
ok(plain.every(im => mortar.every(y => [0, 16, 31].every(x => im.px(x, y) === '11,12,29,255'))), 'mortar courses sit on the same rows in every piece');
// Ladder strip
const lad = png('assets/objects/night-city-props/ladder/ladder.png');
ok(lad.w === 32 && lad.h === 96, 'ladder art is a 32x96 top/body/feet strip');
let seamOk = true;
for (let x = 0; x < 32; x++) if (lad.px(x, 32) !== lad.px(x, 64) || lad.px(x, 63) !== lad.px(x, 31 + 32)) seamOk = false;
ok(seamOk, 'ladder body segment is self-consistent');
const { isStripArt, drawStripArt } = await import('../src_scroll/strip-art.js');
const calls = []; const ctx = { imageSmoothingEnabled: true, drawImage: (...a) => calls.push(a) };
const img = { naturalWidth: 32, naturalHeight: 96 };
ok(isStripArt('assets/objects/night-city-props/ladder/ladder.png', img), 'ladder src is strip art');
ok(!isStripArt('assets/objects/night-city-props/ladder/ladder.png', { naturalWidth: 128, naturalHeight: 605 }), 'old-shaped art falls back to a plain stretch');
drawStripArt(ctx, img, 128, 384, 32, 224);
const totalH = calls.reduce((s, c) => s + c[8], 0);
ok(totalH === 224 && calls.length === 7 && calls.every(c => c[3] === 32 && c[7] === 32), `224 px ladder = top + 5 body + feet, 1:1 (${calls.length} blits, ${totalH}px)`);
ok(calls[0][6] === 384 && calls.at(-1)[6] + calls.at(-1)[8] === 608, 'strip spans exactly the decoration box');
// L1 start area uses the set with no filler-panel gaps left
const L1 = JSON.parse(fs.readFileSync('src_scroll/levels/level1.json', 'utf8'));
const cells = new Set(L1.decorations.filter(d => /night_city_wall\/walls\//.test(d.src)).map(d => `${d.x / 32},${d.y / 32}`));
let missing = 0; for (let c = 0; c < 12; c++) for (let r = 13; r <= 18; r++) if (!cells.has(`${c},${r}`)) missing++;
ok(missing === 0, 'L1 start wall (cols 0-11, rows 13-18) is fully covered by wall pieces');
ok(!L1.decorations.some(d => /filler_wall/.test(d.src) && d.x < 300 && d.y >= 360), 'the gapped filler panels behind the start area are gone');
console.log(`\nRESULTS: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1); else console.log('ALL TESTS PASS ✓');
