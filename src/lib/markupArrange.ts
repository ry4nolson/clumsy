import type { CommandId } from "./commands";
import type { Point } from "./markupShapes";

export type Alignment = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type Distribution = "horizontal" | "vertical";
export type Arrangement = Alignment | Distribution;

export type ScreenRect = [left: number, top: number, right: number, bottom: number];

type Viewport = { convertToViewportPoint(x: number, y: number): number[]; convertToPdfPoint(x: number, y: number): number[] };

export const arrangeCommands: Partial<Record<CommandId, Arrangement>> = {
  alignLeft: "left",
  alignCenter: "center",
  alignRight: "right",
  alignTop: "top",
  alignMiddle: "middle",
  alignBottom: "bottom",
  distributeHorizontally: "horizontal",
  distributeVertically: "vertical",
};

export const isDistribution = (arrangement: Arrangement): arrangement is Distribution => arrangement === "horizontal" || arrangement === "vertical";

export const arrangeMinimum = (arrangement: Arrangement) => (isDistribution(arrangement) ? 3 : 2);

const SETTLED = 0.005;

const settled = (value: number) => (Math.abs(value) < SETTLED ? 0 : value);

const along = (low: 0 | 1, amount: number): Point => (low ? [0, settled(amount)] : [settled(amount), 0]);

export function alignShifts(rects: ScreenRect[], alignment: Alignment): Point[] {
  const low = alignment === "left" || alignment === "center" || alignment === "right" ? 0 : 1;
  const high = low + 2;
  const start = Math.min(...rects.map((rect) => rect[low]));
  const end = Math.max(...rects.map((rect) => rect[high]));
  return rects.map((rect) => {
    if (alignment === "left" || alignment === "top") {
      return along(low, start - rect[low]);
    }
    if (alignment === "right" || alignment === "bottom") {
      return along(low, end - rect[high]);
    }
    return along(low, (start + end - rect[low] - rect[high]) / 2);
  });
}

export function distributeShifts(rects: ScreenRect[], distribution: Distribution): Point[] {
  const low = distribution === "horizontal" ? 0 : 1;
  const high = low + 2;
  const center = (index: number) => rects[index][low] + rects[index][high];
  const order = rects.map((_, index) => index).sort((a, b) => center(a) - center(b) || a - b);
  const shifts = rects.map((): Point => [0, 0]);
  if (order.length < 3) {
    return shifts;
  }
  const middle = order.slice(1, -1);
  const size = (index: number) => rects[index][high] - rects[index][low];
  const free = rects[order[order.length - 1]][low] - rects[order[0]][high] - middle.reduce((sum, index) => sum + size(index), 0);
  const gap = free / (order.length - 1);
  let edge = rects[order[0]][high] + gap;
  for (const index of middle) {
    shifts[index] = along(low, edge - rects[index][low]);
    edge += size(index) + gap;
  }
  return shifts;
}

export function screenRect(viewport: Viewport, [x1, y1, x2, y2]: number[]): ScreenRect {
  const [ax, ay] = viewport.convertToViewportPoint(x1, y1);
  const [bx, by] = viewport.convertToViewportPoint(x2, y2);
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
}

export function enclosed<Item extends { box: number[] }>(items: Item[], [ax, ay]: Point, [bx, by]: Point): Item[] {
  const [left, right, bottom, top] = [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by)];
  return items.filter(({ box: [x1, y1, x2, y2] }) => x1 >= left && x2 <= right && y1 >= bottom && y2 <= top);
}

export function arrangeShifts(viewport: Viewport, boxes: number[][], arrangement: Arrangement): Point[] {
  const rects = boxes.map((box) => screenRect(viewport, box));
  const shifts = isDistribution(arrangement) ? distributeShifts(rects, arrangement) : alignShifts(rects, arrangement);
  const [ox, oy] = viewport.convertToPdfPoint(0, 0);
  return shifts.map(([dx, dy]) => {
    const [x, y] = viewport.convertToPdfPoint(dx, dy);
    return [x - ox, y - oy];
  });
}
