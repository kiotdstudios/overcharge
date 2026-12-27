# glass_office (MIOR Glass Office, white + glass mid-rise), ~40 gens (6 PixelLab Pro Flash jobs, 1 rejected)

Method: Pro Flash masters with style key key_a.png (crop when canvas < 256x256), then PIL cut/assembly, cool tint of neutral whites, lights derived (amber windows + cyan LED).
- g1 256x192: two floors of ribbon windows (amber open-plan w/ people+plants, blinds, dark skyline reflection), white spandrels + cyan LED. Cut 82x82 cells at mullion centres, scaled 1.17 to 96x96 -> upper_bay + variants blinds/dark/plant. Edge columns made identical so bays tile in x.
- upper_left: g1 pier widened with duplicated columns, drawn panel seams, vents, cyan vertical LED, mullion on the join. upper_right = upper_left flipped (omitted).
- g2 128x128: MIOR CAFE entrance (lit sign, glass doors, tables, plants) -> base_entry as is.
- g3 96x128: lit boutique storefront bay -> base_bay (left 6 px replaced with right edge so it tiles).
- g4 128x128: column + storefront -> base_left (pier trimmed to 28 px, + g3 edge column); base_right = mirrored.
- g5 96x64: crown with hedge line, white parapet, cyan trim, frieze with vents; sky flood-keyed to transparent, hedge brightened. roofTop = 29.
- upper_identity 128x96: PIL composition (piers, amber windows, white panel with seams/vents/LED) + MIOR plate cropped from g6.
Rejects: g6 (128x96 identity) came out as a facade with a second cafe sign; only its plate was used.
QA: magenta px = 0 on all PNGs, facades opaque, crown sky transparent, bay L/R seam diff 0, base_bay checked visually.
Weak spots: upper_left window slice is narrow; wide128 variant repeats the blinds bay; only 4 distinct upper bays (lights/variants needed for variety); no balcony slabs; base_left/right are pier-heavy.
