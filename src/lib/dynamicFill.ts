import { areaOf } from "./measure";

export type InkMask = { width: number; height: number; ink: Uint8Array };

export type FillFailure = "ink" | "open" | "big" | "ring" | "small";

export type FillResult = { outline: number[] } | { failure: FillFailure };

export const INK_THRESHOLD = 215;
const MIN_PIXELS = 36;
const MAX_SHARE = 0.6;
const MAX_VERTICES = 400;
const MAX_AREA_DRIFT = 0.005;
const MIN_SOLID = 0.8;

export function maskFromPixels(rgba: Uint8ClampedArray, width: number, height: number, threshold = INK_THRESHOLD): InkMask {
  const ink = new Uint8Array(width * height);
  for (let index = 0, pixel = 0; index < ink.length; index += 1, pixel += 4) {
    const light = 0.299 * rgba[pixel] + 0.587 * rgba[pixel + 1] + 0.114 * rgba[pixel + 2];
    ink[index] = light < threshold ? 1 : 0;
  }
  return { width, height, ink };
}

export function thickened({ width, height, ink }: InkMask, radius: number) {
  if (radius <= 0) {
    return ink;
  }
  const across = new Uint8Array(ink.length);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let reach = -1;
    for (let x = 0; x < width; x += 1) {
      if (ink[row + x]) {
        for (let fill = Math.max(reach + 1, x - radius); fill <= Math.min(width - 1, x + radius); fill += 1) {
          across[row + fill] = 1;
        }
        reach = Math.min(width - 1, x + radius);
      }
    }
  }
  const both = new Uint8Array(ink.length);
  for (let x = 0; x < width; x += 1) {
    let reach = -1;
    for (let y = 0; y < height; y += 1) {
      if (across[y * width + x]) {
        for (let fill = Math.max(reach + 1, y - radius); fill <= Math.min(height - 1, y + radius); fill += 1) {
          both[fill * width + x] = 1;
        }
        reach = Math.min(height - 1, y + radius);
      }
    }
  }
  return both;
}

export type Region = { filled: Uint8Array; count: number; open: boolean; box: [number, number, number, number] };

export function floodRegion(blocked: Uint8Array, width: number, height: number, seedX: number, seedY: number): Region {
  const filled = new Uint8Array(blocked.length);
  const stack = new Int32Array(blocked.length);
  const box: [number, number, number, number] = [seedX, seedY, seedX, seedY];
  let size = 0;
  let count = 0;
  let open = false;
  const visit = (index: number) => {
    if (!blocked[index] && !filled[index]) {
      filled[index] = 1;
      stack[size++] = index;
    }
  };
  visit(seedY * width + seedX);
  while (size) {
    const index = stack[--size];
    const x = index % width;
    const y = (index - x) / width;
    count += 1;
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
      open = true;
    }
    if (x > 0) {
      visit(index - 1);
    }
    if (x < width - 1) {
      visit(index + 1);
    }
    if (y > 0) {
      visit(index - width);
    }
    if (y < height - 1) {
      visit(index + width);
    }
  }
  return { filled, count, open, box };
}

function touches(filled: Uint8Array, ink: Uint8Array, width: number, height: number, x: number, y: number) {
  const index = y * width + x;
  const [west, east, north, south] = [x > 0, x < width - 1, y > 0, y < height - 1];
  if ((west && filled[index - 1]) || (east && filled[index + 1]) || (north && filled[index - width]) || (south && filled[index + width])) {
    return true;
  }
  const corner = (dx: number, dy: number) => filled[index + dy * width + dx] === 1 && !(ink[index + dx] && ink[index + dy * width]);
  return (west && north && corner(-1, -1)) || (east && north && corner(1, -1)) || (west && south && corner(-1, 1)) || (east && south && corner(1, 1));
}

export function grown(region: Region, { width, height, ink }: InkMask, steps: number): Region {
  let { filled } = region;
  let [left, top, right, bottom] = region.box;
  let count = region.count;
  for (let step = 0; step < steps; step += 1) {
    const next = filled.slice();
    [left, top, right, bottom] = [Math.max(0, left - 1), Math.max(0, top - 1), Math.min(width - 1, right + 1), Math.min(height - 1, bottom + 1)];
    for (let y = top; y <= bottom; y += 1) {
      for (let x = left; x <= right; x += 1) {
        const index = y * width + x;
        if (filled[index] || ink[index]) {
          continue;
        }
        if (touches(filled, ink, width, height, x, y)) {
          next[index] = 1;
          count += 1;
        }
      }
    }
    filled = next;
  }
  return { filled, count, open: region.open, box: [left, top, right, bottom] };
}

const AHEAD_RIGHT = [
  [0, 0],
  [-1, 0],
  [-1, -1],
  [0, -1],
];
const AHEAD_LEFT = [
  [0, -1],
  [0, 0],
  [-1, 0],
  [-1, -1],
];
const STEP = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

export function traceOutline({ filled, box }: Region, width: number, height: number) {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && filled[y * width + x] === 1;
  let startX = -1;
  const startY = box[1];
  for (let x = box[0]; x <= box[2] && startX < 0; x += 1) {
    if (inside(x, startY)) {
      startX = x;
    }
  }
  if (startX < 0) {
    return [];
  }
  const outline: number[] = [];
  let [x, y, direction] = [startX, startY, 0];
  const limit = 4 * (width + 1) * (height + 1);
  for (let moves = 0; moves < limit; moves += 1) {
    const right = inside(x + AHEAD_RIGHT[direction][0], y + AHEAD_RIGHT[direction][1]);
    const left = inside(x + AHEAD_LEFT[direction][0], y + AHEAD_LEFT[direction][1]);
    const turn = !right ? 1 : left ? 3 : 0;
    if (turn) {
      outline.push(x, y);
      direction = (direction + turn) % 4;
    }
    if (moves > 0 && x === startX && y === startY && direction === 0) {
      break;
    }
    x += STEP[direction][0];
    y += STEP[direction][1];
  }
  return outline;
}

function farthest(points: number[], from: number, to: number) {
  const [ax, ay, bx, by] = [points[from * 2], points[from * 2 + 1], points[to * 2], points[to * 2 + 1]];
  const [dx, dy] = [bx - ax, by - ay];
  const span = Math.hypot(dx, dy);
  let best = -1;
  let distance = 0;
  for (let index = from + 1; index < to; index += 1) {
    const [px, py] = [points[index * 2] - ax, points[index * 2 + 1] - ay];
    const away = span ? Math.abs(px * dy - py * dx) / span : Math.hypot(px, py);
    if (away > distance) {
      [best, distance] = [index, away];
    }
  }
  return { best, distance };
}

function keptBetween(points: number[], from: number, to: number, tolerance: number, kept: Uint8Array) {
  const spans: Array<[number, number]> = [[from, to]];
  while (spans.length) {
    const [start, end] = spans.pop()!;
    const { best, distance } = farthest(points, start, end);
    if (best >= 0 && distance > tolerance) {
      kept[best] = 1;
      spans.push([start, best], [best, end]);
    }
  }
}

export function simplified(outline: number[], tolerance: number) {
  const count = outline.length / 2;
  if (count < 4) {
    return outline;
  }
  let far = 0;
  let reach = 0;
  for (let index = 1; index < count; index += 1) {
    const away = Math.hypot(outline[index * 2] - outline[0], outline[index * 2 + 1] - outline[1]);
    if (away > reach) {
      [far, reach] = [index, away];
    }
  }
  const closed = [...outline, outline[0], outline[1]];
  const kept = new Uint8Array(count + 1);
  kept[0] = 1;
  kept[far] = 1;
  keptBetween(closed, 0, far, tolerance, kept);
  keptBetween(closed, far, count, tolerance, kept);
  const result: number[] = [];
  for (let index = 0; index < count; index += 1) {
    if (kept[index]) {
      result.push(outline[index * 2], outline[index * 2 + 1]);
    }
  }
  return result;
}

function nearestFree(blocked: Uint8Array, { width, height, ink }: InkMask, x: number, y: number, reach: number) {
  const seen = new Set<number>([y * width + x]);
  let frontier = [y * width + x];
  for (let step = 0; step < reach && frontier.length; step += 1) {
    const next: number[] = [];
    for (const index of frontier) {
      const px = index % width;
      const py = (index - px) / width;
      const around = [px > 0 ? index - 1 : -1, px < width - 1 ? index + 1 : -1, py > 0 ? index - width : -1, py < height - 1 ? index + width : -1];
      for (const neighbor of around) {
        if (neighbor < 0 || ink[neighbor] || seen.has(neighbor)) {
          continue;
        }
        if (!blocked[neighbor]) {
          return [neighbor % width, Math.floor(neighbor / width)] as [number, number];
        }
        seen.add(neighbor);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return null;
}

export function fillOutline(mask: InkMask, x: number, y: number, gap: number, tolerance = 1.2): FillResult {
  const { width, height, ink } = mask;
  const [seedX, seedY] = [Math.floor(x), Math.floor(y)];
  if (seedX < 0 || seedY < 0 || seedX >= width || seedY >= height || ink[seedY * width + seedX]) {
    return { failure: "ink" };
  }
  const blocked = thickened(mask, gap);
  const seed = blocked[seedY * width + seedX] ? nearestFree(blocked, mask, seedX, seedY, gap * 3 + 2) : ([seedX, seedY] as [number, number]);
  if (!seed) {
    return { failure: "small" };
  }
  const narrow = floodRegion(blocked, width, height, seed[0], seed[1]);
  if (narrow.open) {
    return { failure: "open" };
  }
  if (narrow.count > MAX_SHARE * width * height) {
    return { failure: "big" };
  }
  const region = grown(narrow, mask, gap);
  if (region.count < MIN_PIXELS) {
    return { failure: "small" };
  }
  const traced = traceOutline(region, width, height);
  const area = areaOf(traced);
  if (region.count < MIN_SOLID * area) {
    return { failure: "ring" };
  }
  let outline = simplified(traced, tolerance);
  for (let wider = tolerance * 2; outline.length / 2 > MAX_VERTICES; wider *= 2) {
    const looser = simplified(traced, wider);
    if (looser.length < 6 || Math.abs(areaOf(looser) - area) > MAX_AREA_DRIFT * area) {
      break;
    }
    outline = looser;
  }
  return outline.length >= 6 ? { outline } : { failure: "small" };
}

export const fillMessages: Record<FillFailure, string> = {
  ink: "Click an empty spot inside the space, not on a line or on text.",
  open: "That space isn't closed off, so there's nothing to fill. Use Area and click its corners instead.",
  big: "That would fill most of the page, which usually means the click was outside the drawing. To measure a space that big, use Area and click its corners.",
  ring: "That space goes all the way around something, and an area can't have a hole in it. Use Area and click the corners of each part instead.",
  small: "That space is too small to fill. Zoom in, or use Area and click its corners.",
};

const MAX_SIDE = 4000;
const MAX_SCALE = 4;

export const fillScale = (pageWidth: number, pageHeight: number) => Math.min(MAX_SCALE, MAX_SIDE / Math.max(pageWidth, pageHeight, 1));

export const gapFor = (scale: number) => Math.max(1, Math.round(1.5 * scale));
