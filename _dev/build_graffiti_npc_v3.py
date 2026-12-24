"""Graffiti artist v3: full-body PixelLab (PixMiniMax) clips sequenced into one loop,
with a simulated spray system that paints the tag stroke by stroke.

Source clips live in _dev/graffiti_npc/v3_src/<clip>/NNN.png (raw downloads, index 0
is the input keyframe). Run with --publish to write assets/sprites/npc-graffiti-artist-v3/ (otherwise frames go to
the system temp dir); --gif adds v3_review/preview.gif. v3_review/ always gets contact.png
and metrics.json. Sequence and per-clip can colours: _dev/graffiti_npc/v3_sequence.json.
"""
from pathlib import Path
from PIL import Image
import json, math, random, sys, tempfile, zlib

def h(*a): return zlib.crc32(repr(a).encode())

ROOT = Path(sys.argv[sys.argv.index('--root') + 1]) if '--root' in sys.argv else Path(__file__).resolve().parents[1]
SRC = ROOT / '_dev/graffiti_npc'
CLIPS = SRC / 'v3_src'
REVIEW = SRC / 'v3_review'
PUBLISH = '--publish' in sys.argv
OUT = ROOT / 'assets/sprites/npc-graffiti-artist-v3' if PUBLISH else Path(tempfile.gettempdir()) / 'graffiti_npc_v3_frames'
OUT.mkdir(parents=True, exist_ok=True); REVIEW.mkdir(parents=True, exist_ok=True)

FPS = 12
W, H = 256, 128
FX = 8              # figure paste offset: body sits inside the manifest trim box (canvas x 51..112)
GROUND = 116
TAG_X, TAG_Y, TAG_W, TAG_H = 140, 25, 96, 48
STRIP = (138, 16, 238, 92)   # everything painted on the wall stays inside this box

# ---------------------------------------------------------------- pixel tests
def is_cyan(p): r, g, b, a = p; return a > 0 and g > 140 and b > 160 and r < 150
def is_skin(p): r, g, b, a = p; return a > 0 and r > 140 and 80 < g < 200 and b < 150 and r > g > b
def is_dark(p): r, g, b, a = p; return a > 0 and (r + g + b) < 200 and not is_cyan(p)

def components(px, w, h, pred, reach=1):
    seen = set(); out = []
    for y in range(h):
        for x in range(w):
            if (x, y) in seen or not pred(px[x, y]): continue
            st = [(x, y)]; seen.add((x, y)); c = []
            while st:
                a, b = st.pop(); c.append((a, b))
                for dx in range(-reach, reach + 1):
                    for dy in range(-reach, reach + 1):
                        q = (a + dx, b + dy)
                        if 0 <= q[0] < w and 0 <= q[1] < h and q not in seen and pred(px[q]):
                            seen.add(q); st.append(q)
            out.append(c)
    return out

def sprayish(p):
    r, g, b, a = p
    return a > 0 and (is_cyan(p) or (b > 150 and b - r > 90))

def clean(im, keep_small=False, strict=False):
    """Strip the generator's painted-on spray ribbons/cones/letters; keep the body."""
    im = im.convert('RGBA'); px = im.load()
    # 1. the generator paints strokes in flat colours; the sprite art is dithered
    counts = {}
    for q in (im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()):
        if q[3] > 100: counts[q[:3]] = counts.get(q[:3], 0) + 1
    flat = [c for c, n in counts.items() if n >= 6 and c[2] > 150 and c[2] - c[0] > 90]
    skin = [(x, y) for y in range(128) for x in range(128) if is_skin(px[x, y])]
    near_hand = {(x + dx, y + dy) for (x, y) in skin for dx in range(-5, 6) for dy in range(-7, 6)}
    for y in range(128):
        for x in range(128):
            q = px[x, y]
            if q[3] and (x, y) not in near_hand and sprayish(q) and any(sum(abs(q[k] - c[k]) for k in range(3)) < 45 for c in flat):
                px[x, y] = (0, 0, 0, 0)
    # 2. in spray clips anything spray-coloured beyond the can's nozzle is paint, not body
    if strict:
        cl, _ = held_can(im)
        if cl:
            x0 = min(x for x, y in cl); x1 = max(x for x, y in cl); top = min(y for x, y in cl)
            for y in range(128):
                for x in range(128):
                    if sprayish(px[x, y]) and x >= x0 - 1 and (x > x1 + 1 or y < top - 1):
                        px[x, y] = (0, 0, 0, 0)
    rm = []
    for y in range(128):
        for x in range(128):
            p = px[x, y]
            if is_cyan(p) or (p[3] and p[2] > 200 and p[0] < 120):
                if not any(0 <= x + dx < 128 and 0 <= y + dy < 128 and is_dark(px[x + dx, y + dy])
                           for dy in range(-2, 3) for dx in range(-2, 3)):
                    rm.append((x, y))
    for q in rm: px[q] = (0, 0, 0, 0)
    comps = sorted(components(px, 128, 128, lambda p: p[3] > 0), key=len, reverse=True)
    for c in comps[1:]:
        cyan = sum(is_cyan(px[q]) for q in c)
        if len(c) < 40 and (not keep_small or cyan or len(c) > 12):
            for q in c: px[q] = (0, 0, 0, 0)
    # soft generator alpha -> hard pixel-art alpha
    for y in range(128):
        for x in range(128):
            r, g, b, a = px[x, y]
            px[x, y] = (r, g, b, 255) if a >= 128 and y < GROUND else (0, 0, 0, 0)
    return im

def held_can(im):
    """Cyan cluster of the can in his hand (not the bag cans, shoes or drawstring)."""
    px = im.load(); best = None
    for c in components(px, 128, 128, is_cyan, reach=2):
        cx = sum(x for x, y in c) / len(c); cy = sum(y for x, y in c) / len(c)
        if cx < 58 or cy > 104 or len(c) < 4: continue
        skin = sum(1 for (x, y) in c for dx in range(-3, 4) for dy in range(-4, 3)
                   if 0 <= x + dx < 128 and 0 <= y + dy < 128 and is_skin(px[x + dx, y + dy]))
        if skin and (best is None or skin > best[0]): best = (skin, c)
    if not best: return None, None
    c = best[1]; top = min(y for x, y in c)
    xs = [x for x, y in c if y <= top + 1]
    return c, (sum(xs) / len(xs), top)

def tint(im, cluster, color):
    """Recolour the can in his hand: bright cyan/blue pixels near a hand (skin),
    right of the bag and above the shoes. Hoodie/pants shading never qualifies."""
    if color == 0: return
    px = im.load()
    hands = [c for c in components(px, 128, 128, is_skin) if len(c) < 16]   # the face is the big skin patch
    skin = [q for c in hands for q in c if q[0] >= 48 and q[1] < 110]
    near = {(x + dx, y + dy) for (x, y) in skin for dx in range(-8, 9) for dy in range(-8, 9)}
    for y in range(104):
        for x in range(54, 128):
            r, g, b, a = px[x, y]
            if a and (x, y) in near and (is_cyan(px[x, y]) or (b > 170 and g > 90 and r < 90)):
                px[x, y] = ((min(255, int(b * .9)), int(g * .5), b, a) if color == 1 else
                            (min(255, b + 50), min(255, int(g * .9) + 25), int(b * .28), a))

# ---------------------------------------------------------------- tag layers
raw = Image.open(SRC / 'tag_layers_raw.png').convert('RGB')
LAYERS = []
for i in range(3):
    cell = raw.crop((0, i * 512, 1024, (i + 1) * 512))
    data = []
    for r, g, b in cell.get_flattened_data() if hasattr(cell, 'get_flattened_data') else cell.getdata():
        ok = ((g > 100 and b > 150 and r < 100) if i == 0 else
              (r < 220 and b > 100 and g < 100) if i == 1 else
              (r > 150 and g > 70 and b < 120))
        data.append((r, g, b, 255 if ok else 0))
    k = Image.new('RGBA', cell.size); k.putdata(data)
    k = k.resize((TAG_W, TAG_H), Image.Resampling.NEAREST)
    kp = k.load()
    LAYERS.append({(TAG_X + x, TAG_Y + y): kp[x, y][:3] for y in range(TAG_H) for x in range(TAG_W) if kp[x, y][3]})
MIST_RGB = [(120, 240, 255), (200, 110, 255), (255, 200, 80)]

# ---------------------------------------------------------------- sequence
def keep(n, ratio):
    """1..n retimed to round(n*ratio) frames by dropping evenly."""
    m = max(1, round(n * ratio))
    return [1 + round(i * (n - 1) / max(1, m - 1)) for i in range(m)]

SEQ = json.loads((SRC / 'v3_sequence.json').read_text())

# ---------------------------------------------------------------- load + analyse
cache = {}
def frame(clip, idx, keep_small, strict):
    key = (clip, idx)
    if key not in cache:
        cache[key] = clean(Image.open(CLIPS / clip / f'{idx:03d}.png'), keep_small, strict)
    return cache[key]

timeline = []   # per output frame: dict(fig, can, noz, layer, p0, p1, k, n)
for seg in SEQ:
    idxs = seg.get('frames') or keep(seg['n'], seg.get('ratio', 1))
    if seg.get('hold'): idxs = [seg['hold']] * seg['count']
    for k, idx in enumerate(idxs):
        color = seg['color'] if k < seg.get('switch_at', 10 ** 9) else seg['color_to']
        fig = frame(seg['clip'], idx, seg.get('keep_small', False), bool(seg.get('paint'))).copy()
        cl, noz = held_can(fig)
        if noz is None and k and timeline[-1]['seg'] is seg:
            noz = timeline[-1]['noz']        # brief detection gap: hold the last nozzle
        tint(fig, cl, color)
        timeline.append(dict(fig=fig, noz=noz, color=color, seg=seg, k=k, n=len(idxs),
                             paint=seg.get('paint'), fade=seg.get('fade')))
N = len(timeline)
print('frames', N, 'seconds', round(N / FPS, 2))

# ---------------------------------------------------------------- spray targets
rng = random.Random(1979)
for seg in SEQ:
    if not seg.get('paint'): continue
for i, f in enumerate(timeline):
    f['target'] = None
# group consecutive frames per paint spec (layer, p0, p1)
groups = {}
for i, f in enumerate(timeline):
    if f['paint']:
        groups.setdefault(id(f['seg']), []).append(i)
for gid, ids in groups.items():
    seg = timeline[ids[0]]['seg']; L, p0, p1 = seg['paint']
    noz = [timeline[i]['noz'] for i in ids]
    ys = [n[1] for n in noz if n]; xs = [n[0] for n in noz if n]
    if not ys: continue
    ylo, yhi = min(ys), max(ys); xm = sum(xs) / len(xs)
    lay = LAYERS[L]
    lx0 = TAG_X + p0 * TAG_W; lx1 = TAG_X + p1 * TAG_W
    for j, i in enumerate(ids):
        n = noz[j]
        if not n: continue
        prog = j / max(1, len(ids) - 1)
        ty = TAG_Y + 3 + (n[1] - ylo) / max(1, yhi - ylo) * (TAG_H - 6)
        tx = lx0 + (lx1 - lx0) * prog + (n[0] - xm) * .5
        timeline[i]['target'] = (min(STRIP[2] - 2, max(STRIP[0] + 2, tx)), ty)

# ---------------------------------------------------------------- paint times
BR = 6.5
paint_t = [dict() for _ in LAYERS]
over = [[] for _ in LAYERS]     # (x, y, t, rgb)
drips = [[] for _ in LAYERS]
def stamp(L, cx, cy, t, r=BR):
    lay = LAYERS[L]
    for y in range(int(cy - r - 2), int(cy + r + 3)):
        for x in range(int(cx - r - 2), int(cx + r + 3)):
            if (x, y) in lay and (x, y) not in paint_t[L]:
                d = math.hypot(x - cx, y - cy)
                jitter = (h(x, y, L) % 100) / 100 * 2
                if d <= r - 1 + jitter: paint_t[L][(x, y)] = t

for gid, ids in groups.items():
    seg = timeline[ids[0]]['seg']; L, p0, p1 = seg['paint']
    lx0 = TAG_X + p0 * TAG_W; lx1 = TAG_X + p1 * TAG_W + (BR if p1 >= 1 else 0)
    region = [q for q in LAYERS[L] if (lx0 - (BR if p0 > 0 else 99)) <= q[0] < lx1 + 1]
    # touch-up: the last frames steer at whatever this pass would otherwise miss
    def simulate():
        prev = None
        for i in ids:
            tg = timeline[i]['target']
            if not tg: prev = None; continue
            if prev:
                steps = max(1, int(math.hypot(tg[0] - prev[0], tg[1] - prev[1])))
                for s in range(steps + 1):
                    u = s / steps
                    stamp(L, prev[0] + (tg[0] - prev[0]) * u, prev[1] + (tg[1] - prev[1]) * u, i)
            else:
                stamp(L, tg[0], tg[1], i)
            prev = tg
    simulate()
    miss = [q for q in region if q not in paint_t[L]]
    spray_ids = [i for i in ids if timeline[i]['target']]
    K = min(8, max(3, len(spray_ids) // 5))
    if miss:
        for q in list(paint_t[L]):
            if paint_t[L][q] in ids: del paint_t[L][q]
        miss.sort(key=lambda q: (q[0], q[1]))
        chunks = [miss[c * len(miss) // K:(c + 1) * len(miss) // K] for c in range(K)]
        for c, i in zip(chunks, spray_ids[-K:]):
            if c:
                tx = sum(q[0] for q in c) / len(c); ty = sum(q[1] for q in c) / len(c)
                ox, oy = timeline[i]['target']
                timeline[i]['target'] = (ox * .25 + tx * .75, oy * .25 + ty * .75)
        simulate()
        last = spray_ids[-1]
        for q in region:
            if q not in paint_t[L]: paint_t[L][q] = last
    # overspray + drips
    r2 = random.Random(L * 101 + p0 * 7)
    for i in spray_ids:
        tx, ty = timeline[i]['target']
        for _ in range(1 + (i % 2)):
            a = r2.uniform(0, 2 * math.pi); d = r2.uniform(BR, BR + 4)
            x, y = round(tx + math.cos(a) * d), round(ty + math.sin(a) * d)
            if STRIP[0] <= x < STRIP[2] and STRIP[1] <= y < STRIP[3] and (x, y) not in LAYERS[L]:
                over[L].append((x, y, i))
    edge = [q for q in region if (q[0], q[1] + 1) not in LAYERS[L] and q[1] > TAG_Y + TAG_H * .45]
    r2.shuffle(edge)
    picked = []
    for q in edge:
        if all(abs(q[0] - p[0]) > 6 for p in picked): picked.append(q)
        if len(picked) >= 4: break
    for q in picked:
        drips[L].append(dict(x=q[0], y=q[1], t=paint_t[L][q] + 5, n=r2.randint(3, 8), rgb=LAYERS[L][q]))

# ---------------------------------------------------------------- particles
parts = []   # each: born, life, x0,y0,x1,y1, rgb, kind
pr = random.Random(7)
for i, f in enumerate(timeline):
    tg = f['target']; nz = f['noz']
    if not (tg and nz): continue
    sx, sy = nz[0] + FX + 3, nz[1] + 1
    L = f['paint'][0]; rgb = MIST_RGB[L]
    dist = max(10, math.hypot(tg[0] - sx, tg[1] - sy))
    for _ in range(22):
        spread = pr.gauss(0, 1) * (2 + dist * .06)
        life = pr.randint(2, 4)
        parts.append((i + pr.random() * .9, life, sx, sy, tg[0] + pr.gauss(0, 2.5), tg[1] + spread, rgb, 'jet'))
    for _ in range(5):   # bounce-back cloud at the wall
        life = pr.randint(3, 6)
        parts.append((i + 1, life, tg[0], tg[1] + pr.gauss(0, 3), tg[0] - pr.uniform(2, 9), tg[1] + pr.gauss(-2, 5), rgb, 'cloud'))
    for _ in range(6):   # dense, bright cone right at the nozzle
        u = pr.uniform(.04, .22)
        ex, ey = sx + (tg[0] - sx) * u, sy + (tg[1] - sy) * u + pr.gauss(0, 1 + 6 * u)
        parts.append((i, 1, ex, ey, ex, ey, tuple(min(255, c + 40) for c in rgb), 'hiss'))
    parts.append((i, 1, sx + 1, sy, sx + 1, sy, (240, 250, 255), 'hiss'))

def lerp(a, b, u): return a + (b - a) * u

# ---------------------------------------------------------------- render
frames = []
fade_ids = [i for i, f in enumerate(timeline) if f['fade']]
def wall(cp, i, alpha):
    for L in range(3):
        for (x, y, t) in over[L]:
            if t <= i:
                r, g, b = MIST_RGB[L]; cp[x, y] = (r, g, b, int(70 * alpha))
        for (x, y), t in paint_t[L].items():
            g = h(x, y, L, 'g') % 3          # spray build-up: grain lands over 3 frames
            if t + g <= i:
                r, gg, b = LAYERS[L][(x, y)]; cp[x, y] = (r, gg, b, int(255 * alpha))
            elif t <= i and (x + y + i) % 2 == 0:
                r, gg, b = LAYERS[L][(x, y)]; cp[x, y] = (r, gg, b, int(150 * alpha))
        for d in drips[L]:
            if i >= d['t']:
                ln = min(d['n'], 1 + (i - d['t']) // 3)
                r, g, b = d['rgb']
                for k in range(1, ln + 1):
                    y = d['y'] + k
                    if y < STRIP[3]:
                        cp[d['x'], y] = (int(r * .8), int(g * .8), int(b * .8), int(235 * alpha))
                if d['y'] + ln + 1 < STRIP[3] and ln < d['n']:
                    cp[d['x'], d['y'] + ln + 1] = (r, g, b, int(160 * alpha))
for i, f in enumerate(timeline):
    canvas = Image.new('RGBA', (W, H)); cp = canvas.load()
    if i in fade_ids:
        # loop seam: last loop's finished piece fades off while he swaps cans
        j = fade_ids.index(i); a = 1 - (j + 1) / (len(fade_ids) + 1)
        a = a * a * (3 - 2 * a)
        wall(cp, N + 999, a)
    else:
        wall(cp, i, 1.0)
    # mist behind the figure's arm? no: in front, it leaves the nozzle toward the wall
    canvas.alpha_composite(f['fig'], (FX, 0))
    for (born, life, x0, y0, x1, y1, rgb, kind) in parts:
        age = i - born
        if age < 0 or age >= life: continue
        u = (age + .5) / life
        x, y = lerp(x0, x1, u), lerp(y0, y1, u)
        if kind == 'cloud': y -= age * .6
        xi, yi = int(round(x)), int(round(y))
        if not (0 <= xi < W and 0 <= yi < H): continue
        if kind == 'jet': a = int(250 - 140 * u)
        elif kind == 'cloud': a = int(110 * (1 - u))
        else: a = 200
        r, g, b = rgb
        base = cp[xi, yi]
        if base[3] and kind != 'hiss': a = min(a, 140)
        na = a / 255
        cp[xi, yi] = (int(r * na + base[0] * (1 - na)), int(g * na + base[1] * (1 - na)),
                      int(b * na + base[2] * (1 - na)), max(base[3], a))
    frames.append(canvas)

def save(im, path):
    import time
    for attempt in range(20):          # Windows indexers/AV briefly lock fresh files
        try: im.save(path); return
        except PermissionError: time.sleep(.25)
    im.save(path)
for i, im in enumerate(frames): save(im, OUT / f'{i:03d}.png')
meta = {'frames': N, 'fps': FPS, 'seconds': round(N / FPS, 3),
        'paint_frames': {f'layer{L}': [min(d.values()), max(d.values())] for L, d in enumerate(paint_t)},
        'fade_frames': [fade_ids[0], fade_ids[-1]] if fade_ids else None,
        'figure_offset_x': FX, 'ground_y': GROUND, 'tag_box': [TAG_X, TAG_Y, TAG_W, TAG_H], 'strip': STRIP}
(REVIEW / 'metrics.json').write_text(json.dumps(meta, indent=2), encoding='utf-8')
contact = Image.new('RGBA', (W * 6, H * 3), (18, 20, 34, 255))
for k in range(18):
    contact.alpha_composite(frames[k * N // 18], ((k % 6) * W, (k // 6) * H))
contact.save(REVIEW / 'contact.png')
if '--gif' in sys.argv:
    bg = [Image.new('RGBA', (W, H), (18, 20, 34, 255)) for _ in frames]
    for b, im in zip(bg, frames): b.alpha_composite(im)
    big = [b.resize((W * 2, H * 2), Image.NEAREST).convert('P', palette=Image.ADAPTIVE, colors=255) for b in bg]
    big[0].save(REVIEW / 'preview.gif', save_all=True, append_images=big[1:], duration=round(1000 / FPS), loop=0)
print(json.dumps(meta))
