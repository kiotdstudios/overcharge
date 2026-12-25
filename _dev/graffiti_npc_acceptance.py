"""Verify the placed graffiti NPC (v3): timing, real spray painting, color order,
full-body motion and ground anchor."""

import json
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "assets/ASSET_MANIFEST.json").read_text(encoding="utf-8"))
level = json.loads((root / "src_scroll/levels/level1.json").read_text(encoding="utf-8"))
asset = next(a for a in manifest["assets"] if a["id"] == "npc_graffiti_artist")
npc = next(n for n in level["npcs"] if n["id"] == "npc_graffiti_artist_01")
directory = root / "assets/sprites/npc-graffiti-artist-v3"
N = 374

assert asset["path"] == "assets/sprites/npc-graffiti-artist-v3/000.png"
assert asset["frame_count"] == N and asset["fps"] == 12 and asset["loop"] is True
assert npc["assetId"] == asset["id"] and npc["facing"] == "right"
assert npc["patrol"]["rangePx"] == 0
assert npc["x"] == 1000 and npc["y"] == 480
assert level["tiles"][15 * level["cols"] + npc["x"] // 32] != 0
# He is a 60 px NPC like the others: the manifest's displayHeightPx sets his
# size and the placement carries no scale override.
assert asset["displayHeightPx"] == 60 and "scale" not in npc
scale = asset["displayHeightPx"] / (asset["frame_height"] * asset["trim"]["h"])
# The scaled painted strip lands on the filler wall at x=1034..1162.
anchor_x = (asset["trim"]["x"] + asset["trim"]["w"] / 2) * asset["frame_width"] * scale
paint_left = npc["x"] + 138 * scale - anchor_x
paint_right = npc["x"] + 238 * scale - anchor_x
assert 1034 <= paint_left < paint_right <= 1162, (paint_left, paint_right)

assert sorted(p.name for p in directory.glob("*.png")) == [f"{i:03d}.png" for i in range(N)]
frames = [Image.open(directory / f"{i:03d}.png").convert("RGBA") for i in range(N)]
assert all(f.size == (256, 128) for f in frames)


def px(img, box):
    c = img.crop(box)
    return list(c.get_flattened_data() if hasattr(c, "get_flattened_data") else c.getdata())


def color_counts(index):
    pixels = px(frames[index], (140, 25, 236, 73))
    return (
        sum(a > 200 and g > 120 and b > 140 and r < 110 for r, g, b, a in pixels),
        sum(a > 200 and r < 220 and b > 100 and g < 100 for r, g, b, a in pixels),
        sum(a > 200 and r > 150 and g > 70 and b < 120 for r, g, b, a in pixels),
    )


# Loop seam: last loop's finished piece is still up at frame 0, gone by frame 30.
assert all(c > 20 for c in color_counts(0)), color_counts(0)
assert color_counts(30) == (0, 0, 0), color_counts(30)
# Cyan paints first, then violet, then amber; each pass completes before the next.
assert color_counts(150)[0] > 150 and color_counts(150)[1:] == (0, 0), color_counts(150)
assert color_counts(240)[1] > 150 and color_counts(240)[2] == 0, color_counts(240)
assert all(c > 20 for c in color_counts(330)) and all(c > 20 for c in color_counts(N - 1))

# Real spraying, not a left-to-right wipe: mid-pass, painted pixels sit on both
# sides of unpainted gaps, and the reveal front moves up and down, not only right.
final = {(x, y) for y in range(25, 73) for x in range(140, 236)
         if (lambda p: p[3] > 200 and p[1] > 120 and p[2] > 140 and p[0] < 110)(frames[150].getpixel((x, y)))}
def cyan_at(i):
    return {(x, y) for (x, y) in final if (lambda p: p[3] > 200 and p[1] > 120 and p[2] > 140 and p[0] < 110)(frames[i].getpixel((x, y)))}
mid = cyan_at(100)
right = max(x for x, y in mid)
holes_left_of_front = sum(1 for (x, y) in final if x < right - 10 and (x, y) not in mid)
assert 0 < len(mid) < len(final) * .8 and holes_left_of_front > 20, (len(mid), len(final), holes_left_of_front)
ys = []
for i in range(70, 146, 3):
    new = cyan_at(i + 3) - cyan_at(i)
    if new: ys.append(sum(y for x, y in new) / len(new))
assert max(ys) - min(ys) > 15, ys
# A mist cone links nozzle and wall while spraying (pixels in the air gap).
gap = lambda i: sum(a > 0 for r, g, b, a in px(frames[i], (118, 10, 139, 100)))
assert sum(gap(i) > 0 for i in range(70, 146)) > 50
assert sum(gap(i) > 0 for i in range(24, 60)) == 0   # nothing in the air while he shakes

# Ground anchor: feet on y=116 in every frame, nothing below it (drips stay on the wall).
trim = asset["trim"]
assert round((trim["y"] + trim["h"]) * asset["frame_height"]) == 116
assert all(f.getbbox()[3] == 116 for f in frames)
# Full-body motion: he reaches overhead, crouches, and his whole silhouette moves.
figure = [f.crop((0, 0, 136, 128)).getchannel("A").point(lambda a: 255 if a > 200 else 0).getbbox() for f in frames]
assert min(b[1] for b in figure) <= 20                 # overhead reach
assert min(b[3] - b[1] for b in figure) <= 66          # crouch
assert max(b[2] for b in figure) - min(b[2] for b in figure) >= 25
assert max(b[0] for b in figure) - min(b[0] for b in figure) >= 15   # feet/legs move, not just arms
print(f"PASS: {N}-frame {N / 12:.1f}s loop; full-body painter, stroke-by-stroke cyan/violet/amber spray with mist")
