# government - classical City Hall (mockup #09)
Palette: indigo/slate stone, steel-blue highlights, warm amber windows, blue-slate tower roof, small red/white/blue flag (QA: 0 hue 280-345 px).
Method: PixelLab create_image_pro_flash per piece at native size (no style image: big-canvas costs ~5-6 gens flat, so per-piece gens with a shared style description were cheapest), then PIL: crop white margins, mirror, seam fixes.
Sections (8 unique + 2 mirrors): base_left 64x128, base_bay 96x128 (tile x, paired pilasters at the seam), base_entry 128x128 (portico, double door, lanterns),
base_right = base_left flipped; upper_left 64x96 (cut from upper_bay), upper_bay 96x96 (tile x,y; lit + blinds windows), upper_right = flipped upper_left;
crown 96x64 (balustrade + dentil cornice + frieze, mirror-built so it tiles x seamlessly, sky transparent), pediment 128x64 (sits on base_entry, transparent sky),
clock_tower 96x192 upper_identity (sits on roof, flag on spire, belfry + clock glowing).
Assembly: left wing [base_left, base_bay x2]+[upper_left, upper_bay x2] x2 storeys + crown; portico base_entry + pediment; right wing mirrored; tower on a bay of the roof.
*_lights.png: amber windows/lamps/clock (white). Gens: ~72 (9 test master, 5 wasted by a request-file race of my script (3 towers, pediment/crown and a mislabelled upper_bay), rest used).
Rejects: first base_left (door instead of window), white-framed base_left (cropped+stretched 54x114 -> 64x128), pediment gen was a whole mini temple (cropped triangle only).
Weak: base_left slightly stretched; the pilaster pairs read as double columns at bay joins.
