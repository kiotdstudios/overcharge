"""Night City Wall tileset generator (OVERCHARGE).

Builds 32x32 pixel-art pieces at 1x world density so the brick module matches the
filler_wall panels (rows 5/5/6 px, bricks 16 px, half-brick stagger). Every piece
shares one brick grid with a 32 px period in both axes, and any brick that crosses
a tile edge is coloured from its grid position only, so ANY piece sits next to ANY
other piece without a seam. Stains/glows fade to zero 3 px before the tile edge.

Outputs (relative to repo root):
  assets/tilesets/night_city_wall/tiles/ncw_*.png   solid grid tiles (rooftop cap, fill, slab)
  assets/tilesets/night_city_wall/walls/ncw_*.png   back-wall decorations (category 'wall')
  assets/objects/night-city-props/ladder/ladder.png 32x96 ladder strip (top/body/bottom)
"""
import math, os, sys
from PIL import Image

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'
S = 32
T = [(9,10,25),(13,13,34),(16,16,41),(18,18,46),(21,21,54),(23,22,58),(25,25,62),(27,26,69),(29,29,74),(33,33,84)]
MORTAR = (11,12,29)
TE = [(30,38,83),(30,44,85),(32,51,95),(35,59,101),(37,66,111),(40,78,121),(45,98,141),(55,125,166),(62,164,201),(70,194,226)]
PU = [(35,25,76),(41,26,85),(49,27,95),(62,28,110),(84,36,150)]
TRIM_HI, TRIM_LO = (183,71,230), (61,32,175)
SLAB, SLAB_HI, SLAB_LO, SLAB_JOINT = (28,29,66), (32,36,68), (21,22,50), (18,19,43)
ROWS = [5,5,6,5,5,6]            # brick course heights incl. 1 px mortar; sum = 32

def h32(*a):
    x = 2166136261
    for v in a:
        x = ((x ^ (int(v) & 0xffffffff)) * 16777619) & 0xffffffff
    x ^= x >> 13; x = (x * 0x5bd1e995) & 0xffffffff; x ^= x >> 15
    return x / 0xffffffff

def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))

def course_of(y):
    y %= S; acc = 0
    for i, hgt in enumerate(ROWS):
        if y < acc + hgt: return i, y - acc, hgt
        acc += hgt

def brick(seed):
    """Plain seamless brick field. Returns 32x32 list of RGB."""
    px = [[None]*S for _ in range(S)]
    for y in range(S):
        ci, yy, hgt = course_of(y)
        off = 8 if ci % 2 else 0
        for x in range(S):
            if yy == hgt - 1:
                px[y][x] = MORTAR; continue
            bx = (x + off) % S
            bi, xx = bx // 16, bx % 16
            if xx == 15:
                px[y][x] = MORTAR; continue
            crosses = off and bi == 0        # the brick spanning the tile edge (x 24..31 + 0..6)
            key = (ci, 99) if crosses else (ci, bi, seed)
            base = 2 + int(h32(*key, 7) * 7)                 # T[2..8]
            tint = h32(*key, 5)
            if yy == 0: base += 1                              # lit top edge
            if yy == hgt - 2: base -= 2                        # shadow above mortar
            n = h32(x, y, 11) if crosses else h32(x, y, seed, 11)
            if n < 0.07: base -= 1
            elif n > 0.95: base += 1
            # chipped corners
            ck = h32(*key, 3)
            if ck < 0.35 and yy == 0 and xx in (0, 14): base = 1
            c = T[max(0, min(len(T)-1, base))]
            if tint < 0.06: c = lerp(c, TE[2], 0.45)          # damp teal brick
            elif tint > 0.95: c = lerp(c, PU[1], 0.5)         # purple-washed brick
            px[y][x] = c
    return px

def edge_fade(x, y, m=3.0, W=S, H=S):
    d = min(x, y, W-1-x, H-1-y)
    return max(0.0, min(1.0, (d - 0.5) / m))

BAYER = [[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]]

def apply_field(px, field, ramp, strength=1.0, keep_mortar=True, fade=True):
    H, W = len(px), len(px[0])
    for y in range(H):
        for x in range(W):
            f = field(x, y) * (edge_fade(x, y, 3.0, W, H) if fade else 1.0) * strength
            if f <= 0.02: continue
            f += (BAYER[y%4][x%4] / 16.0 - 0.5) * 0.06
            if f <= 0.08: continue
            lvl = min(len(ramp)-1, int(f * len(ramp)))
            c = px[y][x]
            mix = min(1.0, 0.45 + f * 0.6)
            if keep_mortar and c in (MORTAR, T[0], T[1]):
                mix *= 0.45
            px[y][x] = lerp(c, ramp[lvl], mix)

def blob(cx, cy, rx, ry, k=1.0):
    return lambda x, y: k * max(0.0, 1 - ((x-cx)/rx)**2 - ((y-cy)/ry)**2)

def fsum(*fs):
    return lambda x, y: min(1.0, sum(f(x, y) for f in fs))

def vnoise(x, y, seed, cell):
    gx, gy = x / cell, y / cell
    x0, y0 = int(math.floor(gx)), int(math.floor(gy))
    tx, ty = gx - x0, gy - y0
    tx, ty = tx*tx*(3-2*tx), ty*ty*(3-2*ty)
    a = h32(x0, y0, seed, cell); b = h32(x0+1, y0, seed, cell)
    c = h32(x0, y0+1, seed, cell); d = h32(x0+1, y0+1, seed, cell)
    return (a + (b-a)*tx) + ((c + (d-c)*tx) - (a + (b-a)*tx)) * ty

def noisy(f, seed, amt=0.35):
    """Organic mask: blob envelope shaped by 3-octave value noise, then hard-ish threshold."""
    def g(x, y):
        n = 0.55*vnoise(x, y, seed, 6) + 0.3*vnoise(x, y, seed+1, 3) + 0.15*vnoise(x, y, seed+2, 1.5)
        v = f(x, y) * (0.25 + 1.1 * n) - amt * 0.25
        return max(0.0, min(1.0, v * 1.5))
    return g

def drip(px, x, y0, length, bright=True):
    H, W = len(px), len(px[0])
    for i in range(length):
        y = y0 + i
        if not (0 <= y < H): break
        t = i / max(1, length-1)
        lvl = 7 - int(t * 3)
        px[y][x] = TE[lvl] if bright else lerp(px[y][x], TE[lvl], 0.6)
        if i < 2 and 0 < x+1 < W: px[y][x+1] = lerp(px[y][x+1], TE[5], 0.5)
    ty = y0 + length
    if 0 <= ty < H: px[ty][x] = TE[9]

def shade_rows(px, rows_alpha):
    for y, a in rows_alpha.items():
        for x in range(S): px[y][x] = lerp(px[y][x], T[0], a)

def pilaster(px, side):
    """Finished vertical wall end: dark outline, teal rim light, quoin stones."""
    for y in range(S):
        ci, yy, hgt = course_of(y)
        cols = range(0, 5) if side == 'l' else range(S-1, S-6, -1)
        for i, x in enumerate(cols):
            if i == 0: c = (6,7,14)
            elif i == 1: c = TE[1] if yy not in (hgt-1,) else TE[0]
            else:
                long = ci % 2 == 0
                if yy == hgt - 1: c = MORTAR
                elif i == 4 and not long: c = MORTAR
                else: c = T[6] if yy == 0 else (T[3] if yy == hgt-2 else T[5])
            px[y][x] = c

def coping(px, side=None, top=0):
    """Walkable rooftop cap: neon trim + stone coping + cast shadow over the brick."""
    for x in range(S):
        px[top+0][x] = TRIM_HI; px[top+1][x] = TRIM_HI
        px[top+2][x] = TRIM_LO; px[top+3][x] = TRIM_LO
        for y in range(top+4, top+11):
            c = SLAB_HI if y == top+4 else SLAB
            n = h32(x, y, 21)
            if n < 0.08: c = SLAB_LO
            elif n > 0.96: c = SLAB_HI
            if x == 31 or x == 15: c = SLAB_JOINT if y > top+4 else SLAB
            px[y][x] = c
        px[top+11][x] = SLAB_JOINT
        px[top+12][x] = T[0]
        px[top+13][x] = lerp(px[top+13][x], T[0], 0.6)
        px[top+14][x] = lerp(px[top+14][x], T[0], 0.3)
    if side:
        xs = (0, 1) if side == 'l' else (S-1, S-2)
        for y in range(top, top+12):
            px[y][xs[0]] = TRIM_HI if y < top+8 else TRIM_LO
            px[y][xs[1]] = TRIM_LO if y > top+1 else TRIM_HI
        px[top+12][xs[0]] = (6,7,14)

def underlip(px, y0):
    """Underside of a thin ledge: stone lip, under-shadow, faint purple underglow."""
    for x in range(S):
        n = h32(x, y0, 31)
        px[y0][x] = SLAB_HI
        px[y0+1][x] = SLAB if n > 0.1 else SLAB_LO
        px[y0+2][x] = SLAB
        px[y0+3][x] = SLAB_JOINT
        px[y0+4][x] = SLAB_LO
        px[y0+5][x] = PU[2] if (x % 16) not in (0, 15) else PU[1]
        px[y0+6][x] = T[0]
        if x in (15, 31):
            for y in range(y0, y0+4): px[y][x] = SLAB_JOINT

def save(px, path, alpha=None):
    im = Image.new('RGBA', (S, S))
    for y in range(S):
        for x in range(S):
            a = 255 if alpha is None else alpha[y][x]
            im.putpixel((x, y), (*px[y][x], a))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path)
    return im

out = {}
def put(name, px, kind):
    sub = 'tiles' if kind == 'tile' else 'walls'
    p = os.path.join(ROOT, 'assets/tilesets/night_city_wall', sub, name + '.png')
    out[name] = save(px, p)

# ── back-wall decorations ─────────────────────────────────────────────────
put('ncw_wall_c_a', brick(1), 'wall')
put('ncw_wall_c_b', brick(2), 'wall')
put('ncw_wall_c_c', brick(3), 'wall')
p = brick(4)                                     # cracked
crack = [(9,4),(10,5),(10,6),(11,7),(11,8),(12,9),(12,10),(11,11),(12,12),(13,13),(14,14),(14,15),(15,16),(16,17),(16,18),(17,19),(18,20),(18,21),(17,22),(18,23),(19,24),(20,25)]
for (x, y) in crack:
    p[y][x] = (6,7,14)
    if x+1 < S: p[y][x+1] = lerp(p[y][x+1], T[8], 0.5)
put('ncw_wall_c_crack', p, 'wall')
p = brick(5)                                     # teal grime stain
apply_field(p, noisy(fsum(blob(15, 12, 14, 11), blob(19, 22, 10, 10, 0.9), blob(8, 22, 7, 8, 0.7)), 5), TE[:5], 0.72)
drip(p, 12, 14, 12); drip(p, 21, 18, 8)
put('ncw_wall_c_stain', p, 'wall')
p = brick(6)                                     # purple neon spill
apply_field(p, noisy(fsum(blob(16, 17, 16, 13), blob(11, 11, 8, 7, 0.6)), 6, 0.25), PU, 0.8)
put('ncw_wall_c_glow', p, 'wall')
p = brick(7)                                     # leak drip from a crack
apply_field(p, noisy(blob(14, 9, 10, 7, 1.0), 7), TE[:6], 0.85)
drip(p, 13, 9, 14); drip(p, 18, 11, 9); drip(p, 9, 12, 6)
put('ncw_wall_c_drip', p, 'wall')
p = brick(1); pilaster(p, 'l'); put('ncw_wall_l', p, 'wall')
p = brick(2); pilaster(p, 'r'); put('ncw_wall_r', p, 'wall')

def soffit(seed, drips=(), side=None):
    p = brick(seed)
    shade_rows(p, {0: 0.85, 1: 0.7, 2: 0.55, 3: 0.4, 4: 0.28, 5: 0.18, 6: 0.1})
    for (x, n) in drips: drip(p, x, 0, n)
    if side: pilaster(p, side); shade_rows(p, {0: 0.6, 1: 0.45, 2: 0.3})
    return p
put('ncw_wall_top_c', soffit(1), 'wall')
put('ncw_wall_top_drip', soffit(3, ((8, 12), (20, 7), (25, 17))), 'wall')
put('ncw_wall_top_l', soffit(2, side='l'), 'wall')
put('ncw_wall_top_r', soffit(4, side='r'), 'wall')

def base(seed, side=None):
    p = brick(seed)
    shade_rows(p, {31: 0.75, 30: 0.6, 29: 0.48, 28: 0.38, 27: 0.28, 26: 0.2, 25: 0.12, 24: 0.06})
    for x in range(S):                           # wet sheen just above the floor
        if h32(x, 77, seed) > 0.72: p[29][x] = lerp(p[29][x], TE[4], 0.55)
        if h32(x, 78, seed) > 0.88: p[30][x] = lerp(p[30][x], TE[6], 0.5)
    if side: pilaster(p, side); shade_rows(p, {31: 0.6, 30: 0.4})
    return p
put('ncw_wall_base_c', base(5), 'wall')
put('ncw_wall_base_l', base(6, 'l'), 'wall')
put('ncw_wall_base_r', base(7, 'r'), 'wall')
p = brick(8)                                     # recessed shaft behind a ladder gap
for y in range(S):
    for x in range(S): p[y][x] = lerp(p[y][x], T[0], 0.62)
for y in range(S):
    p[y][0] = (6,7,14); p[y][S-1] = (6,7,14)
put('ncw_wall_shaft', p, 'wall')

def canvas(cw, ch, seed):
    big = [[None]*(cw*S) for _ in range(ch*S)]
    for r in range(ch):
        for c in range(cw):
            b = brick(seed + r*7 + c*3)
            for y in range(S):
                big[r*S+y][c*S:(c+1)*S] = b[y]
    return big
def slice_put(big, name, cw, ch):
    for r in range(ch):
        for c in range(cw):
            put(f'{name}_r{r}c{c}', [row[c*S:(c+1)*S] for row in big[r*S:(r+1)*S]], 'wall')
big = canvas(2, 2, 40)                           # big water stain + streaks
apply_field(big, noisy(fsum(blob(30, 24, 26, 18), blob(22, 42, 14, 16, 0.9), blob(44, 40, 12, 14, 0.8), blob(34, 10, 16, 8, 0.6)), 41, 0.2), TE[:6], 0.8)
for (x, y0, n) in ((14, 18, 30), (23, 26, 34), (31, 30, 22), (40, 22, 36), (48, 34, 20), (27, 12, 14)): drip(big, x, y0, n)
slice_put(big, 'ncw_decal_stain', 2, 2)
big = canvas(2, 2, 60)                           # purple neon spill
apply_field(big, noisy(fsum(blob(32, 34, 30, 26), blob(24, 26, 14, 12, 0.7), blob(42, 44, 12, 10, 0.6)), 61, 0.2), PU, 0.85)
slice_put(big, 'ncw_decal_glow', 2, 2)
big = canvas(1, 2, 80)                           # leak streak running from a ledge
apply_field(big, noisy(fsum(blob(16, 4, 12, 10), blob(16, 30, 8, 28, 0.7)), 81, 0.3), TE[:6], 0.8)
for y in range(len(big)):                        # top row is under a ledge: no top fade
    pass
for (x, y0, n) in ((11, 0, 44), (16, 0, 58), (20, 3, 36), (24, 1, 20)): drip(big, x, y0, n)
slice_put(big, 'ncw_decal_leak', 1, 2)

# ── solid grid tiles (walkable) ───────────────────────────────────────────
p = brick(1); coping(p); put('ncw_roof_c', p, 'tile')
p = brick(3); coping(p)
apply_field(p, noisy(blob(20, 23, 9, 9, 1.0), 9), TE[:6], 0.85, fade=True); drip(p, 19, 15, 12); drip(p, 9, 15, 6)
put('ncw_roof_c_drip', p, 'tile')
p = brick(2); pilaster(p, 'l'); coping(p, 'l'); put('ncw_roof_l', p, 'tile')
p = brick(4); pilaster(p, 'r'); coping(p, 'r'); put('ncw_roof_r', p, 'tile')
p = brick(5); put('ncw_fill_c', p, 'tile')
p = brick(6); pilaster(p, 'l'); put('ncw_fill_l', p, 'tile')
p = brick(7); pilaster(p, 'r'); put('ncw_fill_r', p, 'tile')

def slab(seed, side=None):
    p = brick(seed)
    if side: pilaster(p, side)
    coping(p, side)
    underlip(p, 25)
    if side:
        xs = (0, 1) if side == 'l' else (S-1, S-2)
        for y in range(25, 31):
            p[y][xs[0]] = (6,7,14); p[y][xs[1]] = SLAB_JOINT
    return p
put('ncw_slab_c', slab(1), 'tile')
put('ncw_slab_l', slab(2, 'l'), 'tile')
put('ncw_slab_r', slab(4, 'r'), 'tile')

# ── ladder strip 32x96: top (gooseneck) / body (tiles) / bottom (feet) ────
L = Image.new('RGBA', (32, 96), (0, 0, 0, 0))
RAIL = [(6,7,14), (55,125,166), (45,98,141), (37,66,111), (30,44,85), (6,7,14)]   # outline, hi, mid, lo, outline
def rail(x0, y0, y1):
    for y in range(y0, y1):
        for i, c in enumerate(RAIL):
            L.putpixel((x0+i, y), (*c, 255))
        L.putpixel((x0+6, y), (0, 0, 0, 90))                            # drop shadow on wall
def rung(y):
    for x in range(9, 22):
        L.putpixel((x, y), (6,7,14,255))
        L.putpixel((x, y+1), (*PU[4], 255))
        L.putpixel((x, y+2), (*PU[2], 255))
        L.putpixel((x, y+3), (6,7,14,255))
        L.putpixel((x, y+4), (0, 0, 0, 80))
    for x in (6, 24):                                                    # bolts on the rails
        L.putpixel((x, y+1), (*TE[8], 255)); L.putpixel((x, y+2), (*TE[6], 255))
def bracket(y):
    for x in list(range(0, 3)) + list(range(29, 32)):
        L.putpixel((x, y), (6,7,14,255)); L.putpixel((x, y+1), (*TE[2], 255)); L.putpixel((x, y+2), (6,7,14,255))
# body segment 32..63 : rungs every 8 px -> seamless repeat
rail(3, 32, 64); rail(22, 32, 64)
for y in range(32, 64, 16): rung(y + 5)
# top segment 0..31 : rails rise past the ledge with cyan grab caps + wall bracket
rail(3, 4, 32); rail(22, 4, 32)
for x0 in (3, 22):
    for i in range(6):
        L.putpixel((x0+i, 3), (6,7,14,255))
    L.putpixel((x0+1, 4), (*TE[9], 255)); L.putpixel((x0+2, 4), (*TE[9], 255)); L.putpixel((x0+3, 4), (*TE[8], 255))
    L.putpixel((x0+2, 5), (*TE[8], 255))
    for y in range(1, 3):
        for i in range(1, 4): L.putpixel((x0+i, y), (*TE[7], 90 if y == 1 else 150))   # glow halo
rung(21)
bracket(12)
# bottom segment 64..95 : rungs continue, rails end on dark feet plates
rail(3, 64, 92); rail(22, 64, 92)
for y in range(69, 88, 16): rung(y)
for x0 in (2, 21):
    for x in range(x0, x0+8):
        L.putpixel((x, 92), (6,7,14,255)); L.putpixel((x, 93), (*T[6], 255)); L.putpixel((x, 94), (6,7,14,255))
        L.putpixel((x, 95), (0, 0, 0, 110))
lp = os.path.join(ROOT, 'assets/objects/night-city-props/ladder/ladder.png')
os.makedirs(os.path.dirname(lp), exist_ok=True); L.save(lp)
print('wrote', len(out), 'pieces + ladder')
