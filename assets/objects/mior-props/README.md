# MIOR District props (World J2)
Method: PixelLab create_image_pro_flash (no_background, side view, palette in prompt) for base art, trimmed to content bbox;
animations (fan spin, steam, blink, flicker, hum, flag wave, beacon, hazards) drawn procedurally with PIL. Hazards, flag, security door,
exit gate and relay beacon are fully procedural (0 gens). A global hue fix in save() recolours any pixel in hue 275-348 (sat>0.3).
Each folder: frame_000.png.. + props.json {w,h,frames,fps,footRow,...}. Sprites are trimmed to content, so w,h differ from the nominal
size in the brief (billboard 120x70, not 192x96). QA: no pixels hue 280-345 (qa.py clean). Preview: props_preview.png.
Gens: about 150 (incl. ~4 duplicate/wasted submits from a runner bug). Rejects: first 32x48 hydrant (too big, regenerated 24x32).
States: security_door/exit_gate/checkpoint_beacon/power_node/neon_sign_box list frame ranges under "states" in props.json.
