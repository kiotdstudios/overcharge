# highrise - luxury glass high-rise "LUXE" (mockup #10)
Palette: charcoal/navy steel, blue-tinted glass, warm amber interiors, cyan/electric-blue neon (mockup purple neon replaced with cyan/blue). QA: 0 px hue 280-345 (1 stray patched in base_bay).
Method: PixelLab create_image_pro_flash per piece at native size with one shared style prompt (flat ~5-6 gens per canvas up to 128x128), then PIL: crop white frames, mirrors, seam-safe mirrored crown.
Sections (7 unique + 2 mirrors): base_left 64x128, base_bay 96x128 (tile x; lobby glass wall), base_entry 128x128 (revolving door, neon canopy),
base_right = base_left flipped; upper_left 64x96 (cut from upper_bay: pier + amber door + pier), upper_bay 96x96 (tile x,y; glass balcony, plants, lit/dark sliders), upper_right = flipped upper_left;
crown 96x64 (glass parapet + blue neon tube, mirror-built so it tiles x), neon_sign 64x160 upper_identity (VERTICAL cyan "LUXE" blade sign, transparent, baked glow).
Preview: base [left, bay, entry, bay, right] 448w + 3 upper storeys [left + 4 bays] + crown + sign.
*_lights.png: amber windows + bright cyan neon (white).
Gens: 40 for highrise (bay 6, upper 5, entry 6, crown 5, left 6, sign 6 rejected: opaque background, sign2 6 used) -- total this item ~40; whole job ~112.
Weak: base_left stretched 55x122 -> 64x128; upper above entry has no 128 piece (alignment 64+96n vs entry 128 per brief default).
