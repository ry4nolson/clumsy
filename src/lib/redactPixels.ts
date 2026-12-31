export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

export type Frame = { left: number; top: number; right: number; bottom: number };

const CONTRAST = 24;
const ALLOWED = 3;
export const RING = 4;
const RING_SAMPLES = 24;
const TINT_SPREAD = 60;

export const shadeOf = ([red, green, blue]: [number, number, number]) => red * 0.3 + green * 0.59 + blue * 0.11;

export function hasSharpEdges({ data, width, height }: Pixels, frame: Frame, inset: number) {
  const left = Math.max(0, Math.ceil(frame.left + inset));
  const right = Math.min(width - 1, Math.floor(frame.right - inset));
  const top = Math.max(0, Math.ceil(frame.top + inset));
  const bottom = Math.min(height - 1, Math.floor(frame.bottom - inset));
  const light = (x: number, y: number) => {
    const at = (y * width + x) * 4;
    return shadeOf([data[at], data[at + 1], data[at + 2]]);
  };
  let sharp = 0;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const here = light(x, y);
      if ((x < right && Math.abs(here - light(x + 1, y)) > CONTRAST) || (y < bottom && Math.abs(here - light(x, y + 1)) > CONTRAST)) {
        sharp += 1;
        if (sharp > ALLOWED) {
          return true;
        }
      }
    }
  }
  return false;
}

export function ringColors({ data, width, height }: Pixels, { left, top, right, bottom }: Frame): Array<[number, number, number]> {
  const colors: Array<[number, number, number]> = [];
  const [x0, y0, x1, y1] = [left - RING, top - RING, right + RING, bottom + RING];
  const around = 2 * (x1 - x0 + (y1 - y0));
  for (let index = 0; index < RING_SAMPLES; index++) {
    let along = (around * index) / RING_SAMPLES;
    let [x, y] = [x0, y0];
    for (const [dx, dy, length] of [
      [1, 0, x1 - x0],
      [0, 1, y1 - y0],
      [-1, 0, x1 - x0],
      [0, -1, y1 - y0],
    ]) {
      const step = Math.min(along, length);
      x += dx * step;
      y += dy * step;
      along -= step;
    }
    const [column, row] = [Math.round(x), Math.round(y)];
    if (column >= 0 && row >= 0 && column < width && row < height) {
      const at = (row * width + column) * 4;
      colors.push([data[at], data[at + 1], data[at + 2]]);
    }
  }
  const shades = colors.map(shadeOf);
  const middle = [...shades].sort((one, other) => one - other)[shades.length >> 1];
  return colors.filter((_, index) => Math.abs(shades[index] - middle) <= TINT_SPREAD);
}
