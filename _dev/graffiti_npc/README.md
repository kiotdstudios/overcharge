# Level 1 graffiti artist

Imagegen source sheets are `artist_raw.png` (eight body poses) and
`tag_layers_raw.png` (cyan, violet, amber wall-paint passes). The accepted
transparent body poses are in `artist_processed/shoot-1.png` through
`shoot-8.png`.

`python _dev/build_graffiti_npc.py` deterministically composites the generated
art into 48 transparent 256×128 frames in
`assets/sprites/npc-graffiti-artist/`. The manifest plays them at 2 fps for an
exact 24-second loop. Frames 0–3 prepare, 4–15 spray cyan, 16–17 swap cans,
18–31 spray violet, 32–33 swap, 34–41 spray amber, and 42–47 inspect the
finished tag. The loop restarts the tag after the inspection hold.

`python _dev/graffiti_npc_acceptance.py` verifies frame count, color
progression, level placement, and foot anchor. `milestones.png` previews the
initial 2 fps version; that version is retained only as source history.

## Smooth animation revision

`python _dev/build_graffiti_npc_v2.py --publish` exports 288 frames at 12 fps,
still a 24-second loop. It holds the generated body and feet fixed, pivots an
arm cut from the generated spray pose with eased strokes and can changes, and
moves the generated spray with the nozzle. The three generated paint layers
build cyan, then violet, then amber. The complete mural holds for two seconds
and fades during the last second so the loop does not hard-cut the tag. QA GIF,
contact sheet, and metrics go to `v2_review/`.

The Level 1 placement is (1000, 480) at scale 0.8. The painter stands on the
raised roof and the paint strip sits inside the filler wall at x=1034..1162.

## Full-body revision (v3, live)

The v2 rig only rotated one arm and revealed each paint layer with a
left-to-right crop, so it read as a wipe. v3 replaces both.

- **Body:** every pose comes from PixelLab PixMiniMax clips (raw downloads in
  `v3_src/<clip>/`, frame `000` is the input keyframe). He swaps cans from his
  bag, shakes the can with his whole body, raises it, then paints with lunges,
  crouches and overhead reaches before stepping back to admire the piece.
  `v3_sequence.json` lists the clips in order, their retiming and can colour.
- **Paint:** `build_graffiti_npc_v3.py` finds the nozzle in each frame, maps it
  onto the wall, and stamps the tag pixels the spray actually hits, with grainy
  build-up, overspray specks, running drips and a particle mist cone from the
  nozzle to the wall. The last few frames of each pass touch up anything missed.
  The finished piece fades while he swaps cans at the top of the loop.
- **Output:** `python _dev/build_graffiti_npc_v3.py --publish [--gif]` writes
  374 frames (12 fps, 31.2 s) to `assets/sprites/npc-graffiti-artist-v3/`; the
  new folder name also busts the runtime frame cache. `v3_review/` gets
  `contact.png`, `metrics.json` and, with `--gif`, `preview.gif`. The v2
  frames were removed from `assets/`; v1/v2 builders stay as history.
- **Check:** `python _dev/graffiti_npc_acceptance.py` (stroke-by-stroke reveal,
  mist present only while spraying, colour order, full-body motion, feet on 116).

