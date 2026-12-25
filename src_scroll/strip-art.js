// strip-art.js — 3-segment vertical strip art (the climbable ladder).
//
// The ladder PNG is 32x96: segment 0 is the top (rails rise past the ledge with grab
// caps), segment 1 is the body, segment 2 is the feet. A ladder decoration of any
// height draws top + repeated body + bottom at 1:1 instead of stretching the whole
// sheet, so rung spacing and pixel density stay identical on every ladder and match
// the 1x Night City Wall bricks behind it. Shared by the game (level.js) and the
// Builder (editor/renderer.js) so both show the same thing.

const STRIP_SRC = /night-city-props\/ladder\/ladder\.png$/;

export function isStripArt(src, img) {
  return STRIP_SRC.test(String(src || '')) && !!img &&
    img.naturalWidth > 0 && img.naturalHeight === img.naturalWidth * 3;
}

// dx,dy,dw,dh are destination pixels (world px in game, screen px in the Builder).
// The segment is square in destination space (dw x dw), so Builder zoom just scales it.
export function drawStripArt(ctx, img, dx, dy, dw, dh) {
  const sw = img.naturalWidth, seg = sw;
  const ds = dw;
  if (!(ds > 0) || !(dh > 0)) return;
  const prev = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  const top = Math.min(ds, dh / 2);
  const bot = Math.min(ds, dh - top);
  // top: first `top` px of segment 0
  ctx.drawImage(img, 0, 0, sw, seg * top / ds, dx, dy, dw, top);
  // body: repeat segment 1, crop the last partial piece
  let y = dy + top;
  const yEnd = dy + dh - bot;
  while (y < yEnd - 0.01) {
    const h = Math.min(ds, yEnd - y);
    ctx.drawImage(img, 0, seg, sw, seg * h / ds, dx, y, dw, h);
    y += h;
  }
  // bottom: last `bot` px of segment 2
  ctx.drawImage(img, 0, seg * 3 - seg * bot / ds, sw, seg * bot / ds, dx, dy + dh - bot, dw, bot);
  ctx.imageSmoothingEnabled = prev;
}
