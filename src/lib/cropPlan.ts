import { applyMatrix, pageView, type PageBox } from "./alignment";
import type { Matrix } from "./contentPlacements";

export type CropRect = { left: number; top: number; right: number; bottom: number };
export type PaperSize = { width: number; height: number };
export type CropPlan = { box: PageBox; clip: PageBox | null; matrix: Matrix | null; scale: number };

export const WHOLE_PAGE: CropRect = { left: 0, top: 0, right: 1, bottom: 1 };
export const MIN_CROP_POINTS = 18;
export const FIT_TOLERANCE = 0.98;
const INK_THRESHOLD = 245;

export const paperSizes = [
  { id: "label-4x6", name: "4 × 6 in label", width: 288, height: 432 },
  { id: "label-4x4", name: "4 × 4 in label", width: 288, height: 288 },
  { id: "a6", name: "A6 (105 × 148 mm)", width: 297.64, height: 419.53 },
  { id: "letter", name: "Letter (8.5 × 11 in)", width: 612, height: 792 },
  { id: "a4", name: "A4 (210 × 297 mm)", width: 595.28, height: 841.89 },
] as const;

export type PaperId = (typeof paperSizes)[number]["id"];

export const paperFor = (id: string | null): PaperSize | null => paperSizes.find((paper) => paper.id === id) ?? null;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function normalizeCrop(rect: CropRect): CropRect {
  const [left, right] = [clamp(rect.left), clamp(rect.right)].sort((a, b) => a - b);
  const [top, bottom] = [clamp(rect.top), clamp(rect.bottom)].sort((a, b) => a - b);
  return { left, top, right, bottom };
}

export const isWholePage = (rect: CropRect, epsilon = 1e-4) =>
  rect.left <= epsilon && rect.top <= epsilon && rect.right >= 1 - epsilon && rect.bottom >= 1 - epsilon;

export function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export function cropInUserSpace(visible: PageBox, rotate: number, rect: CropRect): PageBox {
  const view = pageView(visible, rotate);
  const back = invert(view.matrix);
  const crop = normalizeCrop(rect);
  const corners = [
    applyMatrix(back, { x: crop.left * view.width, y: (1 - crop.top) * view.height }),
    applyMatrix(back, { x: crop.right * view.width, y: (1 - crop.bottom) * view.height }),
  ];
  return {
    left: Math.min(corners[0].x, corners[1].x),
    bottom: Math.min(corners[0].y, corners[1].y),
    right: Math.max(corners[0].x, corners[1].x),
    top: Math.max(corners[0].y, corners[1].y),
  };
}

export function orientedPaper(paper: PaperSize, width: number, height: number): PaperSize {
  const long = Math.max(paper.width, paper.height);
  const short = Math.min(paper.width, paper.height);
  return width > height ? { width: long, height: short } : { width: short, height: long };
}

export function fitOnPaper(width: number, height: number, paper: PaperSize) {
  const sheet = orientedPaper(paper, width, height);
  const fit = Math.min(1, sheet.width / width, sheet.height / height);
  return { sheet, scale: fit >= FIT_TOLERANCE ? 1 : fit };
}

export function cropPlan(visible: PageBox, rotate: number, rect: CropRect, paper: PaperSize | null): CropPlan {
  const crop = cropInUserSpace(visible, rotate, rect);
  if (!paper) {
    return { box: crop, clip: null, matrix: null, scale: 1 };
  }
  const { sheet, scale } = fitOnPaper(crop.right - crop.left, crop.top - crop.bottom, paper);
  const cx = (crop.left + crop.right) / 2;
  const cy = (crop.bottom + crop.top) / 2;
  const box = { left: cx - sheet.width / 2, bottom: cy - sheet.height / 2, right: cx + sheet.width / 2, top: cy + sheet.height / 2 };
  const padded = box.left < crop.left - 0.5 || box.bottom < crop.bottom - 0.5 || box.right > crop.right + 0.5 || box.top > crop.top + 0.5;
  const matrix: Matrix | null = scale < 1 ? [scale, 0, 0, scale, cx * (1 - scale), cy * (1 - scale)] : null;
  return { box, clip: matrix || padded ? crop : null, matrix, scale };
}

export function croppedSize(width: number, height: number, rect: CropRect) {
  const crop = normalizeCrop(rect);
  return { width: (crop.right - crop.left) * width, height: (crop.bottom - crop.top) * height };
}

export function cropResult(width: number, height: number, rect: CropRect, paper: PaperSize | null) {
  const crop = croppedSize(width, height, rect);
  if (!paper) {
    return { page: crop, scale: 1 };
  }
  const { sheet, scale } = fitOnPaper(crop.width, crop.height, paper);
  return { page: sheet, scale };
}

export function inkBounds(pixels: Uint8ClampedArray, width: number, height: number, threshold = INK_THRESHOLD): CropRect | null {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const at = row + x * 4;
      if (pixels[at + 3] > 0 && Math.min(pixels[at], pixels[at + 1], pixels[at + 2]) < threshold) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  if (right < 0) {
    return null;
  }
  return normalizeCrop({ left: (left - 1) / width, top: (top - 1) / height, right: (right + 2) / width, bottom: (bottom + 2) / height });
}

export const describeSize = (size: PaperSize) => `${(size.width / 72).toFixed(2)} × ${(size.height / 72).toFixed(2)} in`;

export function moveCrop(rect: CropRect, dx: number, dy: number): CropRect {
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  const left = Math.min(1 - width, Math.max(0, rect.left + dx));
  const top = Math.min(1 - height, Math.max(0, rect.top + dy));
  return { left, top, right: left + width, bottom: top + height };
}

export type CropHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export function resizeCrop(rect: CropRect, handle: CropHandle, x: number, y: number, minWidth: number, minHeight: number): CropRect {
  const next = { ...rect };
  if (handle.includes("w")) {
    next.left = Math.min(clamp(x), rect.right - minWidth);
  }
  if (handle.includes("e")) {
    next.right = Math.max(clamp(x), rect.left + minWidth);
  }
  if (handle.includes("n")) {
    next.top = Math.min(clamp(y), rect.bottom - minHeight);
  }
  if (handle.includes("s")) {
    next.bottom = Math.max(clamp(y), rect.top + minHeight);
  }
  return normalizeCrop(next);
}
