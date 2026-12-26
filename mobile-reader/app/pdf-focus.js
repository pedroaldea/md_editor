// Look only at the four outer strips of the rendered sheet. A single
// non-white pixel (including a faint rule or page number) limits the crop.
// Return symmetric margins so the sheet and its SVG can scale together.
function blankMargin(ctx, vertical) {
  const { width, height } = ctx.canvas;
  const length = vertical ? height : width;
  const depth = Math.floor(length / 10);
  const span = vertical ? width : height;
  if (!depth) return 0;
  let blank = depth;
  for (const far of [false, true]) {
    const start = far ? length - depth : 0;
    const strip = vertical ? ctx.getImageData(0, start, width, depth)
      : ctx.getImageData(start, 0, depth, height);
    const pixels = new Uint32Array(strip.data.buffer);
    for (let i = 0; i < blank; i++) {
      const row = far ? depth - 1 - i : i;
      const offset = vertical ? row * span : row;
      const stride = vertical ? 1 : depth;
      for (let j = 0; j < span; j++) {
        if (pixels[offset + j * stride] !== 0xffffffff) {
          blank = i;
          break;
        }
      }
    }
    if (!blank) break;
  }
  // Leave a small paper border on every side.
  return Math.max(0, blank / length - .018);
}

export function focusScale(ctx, area, width, height) {
  try {
    const w = width * (1 - 2 * blankMargin(ctx, false));
    const h = height * (1 - 2 * blankMargin(ctx, true));
    return Math.max(1, Math.min((area.clientWidth - 4) / w, (area.clientHeight - 4) / h));
  } catch {
    // A browser may restrict canvas readback. The full sheet is still usable.
    return 1;
  }
}
