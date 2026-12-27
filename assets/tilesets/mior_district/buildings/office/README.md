# office (#03 MIOR glass curtain wall office), 29 gens

Method: PixelLab Pro Flash masters from the RECOLOURED mockup crop (pal_office), then PIL cutting/assembly (nearest scale 1.2, wrap-blend seams, plinth/slab drawing).
- g1 (256x256, 9 gens): glass curtain wall facade, 3x3 windows (lit / dark / blinds, people at desks). Source of upper_bay, upper_left, variants/.
  Cells cut at mullion centres and scaled 1.2x (80->96) so the floor is 96 tall.
- g2 (256x128, 9 gens): lit lobby with glass double door + canopy. Source of base_left / base_entry / base_right (lobby rows 8..66 under a mezzanine band, stone plinth drawn to 24 rows).
- g4 (96x128, 6 gens): ground floor storefront bay + mezzanine. Source of base_bay (plinth drawn, L/R edges wrap-blended).
- g3 (96x96, 5 gens): MIOR emblem + wordmark panel (style = logo crop of mockup). Source of upper_identity, extended to 128w with steel side plates so it sits exactly over base_entry (128w).
- crown: drawn in PIL (parapet cap, cornice, cyan LED trim, frieze panels with amber strip lights, 96w period, transparent sky above).
- *_lights.png: derived automatically (warm amber windows, cyan strips, white logo, red accent).
Sections (8, cap): base_left base_bay base_entry base_right upper_left upper_bay upper_identity crown. No upper_right: flip upper_left horizontally.
Alignment: base_entry (128) under upper_identity (128); upper_left over base_left; bays over bays. Extra: variants/upper_bay_{dark,blinds,desks,blinds2}.png (96x96, tile xy) and upper_bay_wide128.png (128x96, goes above base_entry when no logo).
Rejects: none (first-pass gens used). QA: magenta px = 0 on every PNG, all opaque except crown sky, bay L/R seam via wrap-blend.
Weak spots: upper_bay is one repeated lit window (use variants + lights flicker for variety); crown is clean/graphic rather than organic.
