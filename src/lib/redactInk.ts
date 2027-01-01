import { AnnotationMode, type PDFPageProxy } from "pdfjs-dist";
import type { Box } from "./redactGeometry";
import { shadeOf, type Frame, type Pixels } from "./redactPixels";
import { drawPage, shifted } from "./redactRender";

export type FoundBox = { box: Box; scan: number };

const INK = 30;
const REACH = 0.6;
const SHORTEST_REACH = 4;
const GAP = 0.06;
const SCAN_DPI = 200;

const shadeAt = ({ data, width }: Pixels, x: number, y: number) => {
  const at = (y * width + x) * 4;
  return shadeOf([data[at], data[at + 1], data[at + 2]]);
};

function middleShade(pixels: Pixels, { left, top, right, bottom }: Frame) {
  const shades: number[] = [];
  for (let y = Math.max(0, top); y < Math.min(pixels.height, bottom); y++) {
    for (let x = Math.max(0, left); x < Math.min(pixels.width, right); x++) {
      shades.push(shadeAt(pixels, x, y));
    }
  }
  return shades.sort((one, other) => one - other)[shades.length >> 1] ?? 255;
}

function stepsToGap(textHeight: number, inkAt: (step: number) => number) {
  const reach = Math.ceil(Math.max(SHORTEST_REACH, textHeight * REACH));
  const gap = Math.max(2, Math.round(textHeight * GAP));
  const ink = Array.from({ length: reach + gap }, (_, step) => inkAt(step));
  let best = { step: 0, ink: Infinity };
  for (let step = 0; step <= reach && best.ink > 0; step++) {
    const here = ink.slice(step, step + gap).reduce((sum, count) => sum + count, 0);
    if (here < best.ink) {
      best = { step, ink: here };
    }
  }
  return best.step + 1;
}

function toGaps(pixels: Pixels, box: Frame, textHeight: number, paper: number): Frame {
  const isInk = (x: number, y: number) => x >= 0 && y >= 0 && x < pixels.width && y < pixels.height && Math.abs(shadeAt(pixels, x, y) - paper) > INK;
  const count = (from: number, to: number, ink: (at: number) => boolean) => {
    let total = 0;
    for (let at = from; at < to; at++) {
      total += ink(at) ? 1 : 0;
    }
    return total;
  };
  const inColumn = (x: number) => count(box.top, box.bottom, (y) => isInk(x, y));
  const left = box.left - stepsToGap(textHeight, (step) => inColumn(box.left - 1 - step));
  const right = box.right + stepsToGap(textHeight, (step) => inColumn(box.right + step));
  const inRow = (y: number) => count(left, right, (x) => isInk(x, y));
  return { left, right, top: box.top - stepsToGap(textHeight, (step) => inRow(box.top - 1 - step)), bottom: box.bottom + stepsToGap(textHeight, (step) => inRow(box.bottom + step)) };
}

const outward = ({ left, top, right, bottom }: Frame, by: number): Frame => ({ left: Math.floor(left - by), top: Math.floor(top - by), right: Math.ceil(right + by), bottom: Math.ceil(bottom + by) });

export function aroundInk(pixels: Pixels, frame: Frame, textHeight: number): Frame {
  const box = outward(frame, 0);
  const papers = [box, outward(frame, textHeight / 2)].map((area) => middleShade(pixels, area));
  const [one, other] = papers.map((paper) => toGaps(pixels, box, textHeight, paper));
  return { left: Math.min(one.left, other.left), top: Math.min(one.top, other.top), right: Math.max(one.right, other.right), bottom: Math.max(one.bottom, other.bottom) };
}

export async function fittedToScan(page: PDFPageProxy, found: FoundBox[]): Promise<Box[]> {
  const scanned = found.filter(({ scan }) => scan > 0);
  if (!scanned.length) {
    return found.map(({ box }) => box);
  }
  const margin = Math.max(...scanned.map(({ scan }) => scan)) + SHORTEST_REACH;
  const { scale, frameOf, boxOf, pixelsAround, release } = await drawPage(page, { dpi: SCAN_DPI, annotationMode: AnnotationMode.DISABLE }, { boxes: scanned.map(({ box }) => box), margin });
  try {
    return found.map(({ box, scan }) => {
      if (!scan) {
        return box;
      }
      const frame = frameOf(box);
      const { pixels, x, y } = pixelsAround(frame, (scan + SHORTEST_REACH) * scale);
      return boxOf(shifted(aroundInk(pixels, shifted(frame, -x, -y), scan * scale), x, y));
    });
  } finally {
    release();
  }
}
