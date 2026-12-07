import { describe, expect, it } from "vitest";
import { alignShifts, arrangeMinimum, arrangeShifts, distributeShifts, enclosed, screenRect, type ScreenRect } from "../src/lib/markupArrange";

const rects: ScreenRect[] = [
  [10, 10, 30, 20],
  [50, 40, 90, 80],
  [100, 0, 110, 100],
];

const upright = (scale: number, height: number) => ({
  convertToViewportPoint: (x: number, y: number) => [x * scale, (height - y) * scale],
  convertToPdfPoint: (x: number, y: number) => [x / scale, height - y / scale],
});

const quarterTurn = (height: number) => ({
  convertToViewportPoint: (x: number, y: number) => [y, x],
  convertToPdfPoint: (x: number, y: number) => [y, x],
  height,
});

describe("alignShifts", () => {
  it("lines edges up with the selection's own bounds", () => {
    expect(alignShifts(rects, "left")).toEqual([[0, 0], [-40, 0], [-90, 0]]);
    expect(alignShifts(rects, "right")).toEqual([[80, 0], [20, 0], [0, 0]]);
    expect(alignShifts(rects, "top")).toEqual([[0, -10], [0, -40], [0, 0]]);
    expect(alignShifts(rects, "bottom")).toEqual([[0, 80], [0, 20], [0, 0]]);
  });

  it("centers on the middle of the selection", () => {
    expect(alignShifts(rects, "center")).toEqual([[40, 0], [-10, 0], [-45, 0]]);
    expect(alignShifts(rects, "middle")).toEqual([[0, 35], [0, -10], [0, 0]]);
  });

  it("leaves a rect that's already there alone", () => {
    expect(alignShifts([[0, 0, 10, 10], [0.001, 30, 10, 40]], "left")).toEqual([[0, 0], [0, 0]]);
  });
});

describe("distributeShifts", () => {
  it("keeps the outer two and evens the gaps between the rest", () => {
    const row: ScreenRect[] = [
      [0, 0, 10, 10],
      [12, 0, 22, 10],
      [100, 0, 110, 10],
      [30, 5, 50, 15],
    ];
    expect(distributeShifts(row, "horizontal")).toEqual([[0, 0], [18, 0], [0, 0], [30, 0]]);
  });

  it("works down the page too", () => {
    const column: ScreenRect[] = [
      [0, 60, 10, 70],
      [0, 0, 10, 10],
      [5, 12, 15, 22],
    ];
    expect(distributeShifts(column, "vertical")).toEqual([[0, 0], [0, 0], [0, 18]]);
  });

  it("overlaps evenly when there isn't room", () => {
    const tight: ScreenRect[] = [
      [0, 0, 10, 10],
      [1, 0, 11, 10],
      [14, 0, 24, 10],
    ];
    expect(distributeShifts(tight, "horizontal")).toEqual([[0, 0], [6, 0], [0, 0]]);
  });

  it("does nothing with fewer than three", () => {
    expect(distributeShifts(rects.slice(0, 2), "horizontal")).toEqual([[0, 0], [0, 0]]);
    expect(arrangeMinimum("horizontal")).toBe(3);
    expect(arrangeMinimum("left")).toBe(2);
  });
});

describe("arrangeShifts", () => {
  it("measures on screen and answers in page space", () => {
    const viewport = upright(2, 100);
    expect(screenRect(viewport, [10, 20, 30, 40])).toEqual([20, 120, 60, 160]);
    const boxes = [
      [10, 80, 20, 90],
      [40, 50, 60, 70],
    ];
    expect(arrangeShifts(viewport, boxes, "left")).toEqual([[0, 0], [-30, 0]]);
    expect(arrangeShifts(viewport, boxes, "top")).toEqual([[0, 0], [0, 20]]);
    expect(arrangeShifts(viewport, boxes, "bottom")).toEqual([[0, -30], [0, 0]]);
  });

  it("follows the screen on a turned page", () => {
    const boxes = [
      [10, 10, 20, 20],
      [40, 50, 60, 70],
    ];
    expect(arrangeShifts(quarterTurn(100), boxes, "left")).toEqual([[0, 0], [0, -40]]);
  });
});

describe("enclosed", () => {
  it("keeps what sits wholly inside the dragged box, whichever way it was dragged", () => {
    const items = [
      { id: "in", box: [10, 10, 20, 20] },
      { id: "edge", box: [40, 10, 60, 20] },
      { id: "around", box: [0, 0, 100, 100] },
    ];
    expect(enclosed(items, [50, 30], [5, 5]).map((item) => item.id)).toEqual(["in"]);
    expect(enclosed(items, [0, 0], [100, 100]).map((item) => item.id)).toEqual(["in", "edge", "around"]);
  });
});
