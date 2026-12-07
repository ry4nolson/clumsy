import { describe, expect, it } from "vitest";
import { fillOutline, fillScale, floodRegion, gapFor, grown, maskFromPixels, simplified, thickened, traceOutline, type InkMask } from "../src/lib/dynamicFill";
import { cleanMarkupParams } from "../src/lib/markupParams";
import { toolCommand } from "../src/lib/contextTools";
import { areaOf } from "../src/lib/measure";

function blank(width: number, height: number): InkMask {
  return { width, height, ink: new Uint8Array(width * height) };
}

function line(mask: InkMask, x1: number, y1: number, x2: number, y2: number) {
  const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
  for (let step = 0; step <= steps; step += 1) {
    const x = Math.round(x1 + ((x2 - x1) * step) / (steps || 1));
    const y = Math.round(y1 + ((y2 - y1) * step) / (steps || 1));
    mask.ink[y * mask.width + x] = 1;
    if (x + 1 < mask.width) {
      mask.ink[y * mask.width + x + 1] = 1;
    }
  }
}

function room(mask: InkMask, left: number, top: number, right: number, bottom: number) {
  line(mask, left, top, right, top);
  line(mask, right, top, right, bottom);
  line(mask, right, bottom, left, bottom);
  line(mask, left, bottom, left, top);
}

const outlineOf = (result: ReturnType<typeof fillOutline>) => ("outline" in result ? result.outline : null);
const failureOf = (result: ReturnType<typeof fillOutline>) => ("failure" in result ? result.failure : null);

describe("reading the page", () => {
  it("calls anything darker than nearly white ink", () => {
    const pixels = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255, 230, 230, 230, 255, 255, 0, 0, 255]);
    expect([...maskFromPixels(pixels, 5, 1).ink]).toEqual([0, 1, 1, 0, 1]);
  });

  it("renders big sheets smaller and closes gaps of about three points", () => {
    expect(fillScale(612, 792)).toBe(4);
    expect(fillScale(2592, 1728)).toBeCloseTo(4000 / 2592, 9);
    expect(gapFor(4)).toBe(6);
    expect(gapFor(0.3)).toBe(1);
  });

  it("thickens ink by a square", () => {
    const mask = blank(7, 7);
    mask.ink[3 * 7 + 3] = 1;
    const thick = thickened(mask, 1);
    expect(thick.reduce((sum, value) => sum + value, 0)).toBe(9);
    expect(thick[2 * 7 + 2]).toBe(1);
    expect(thick[1 * 7 + 3]).toBe(0);
    expect(thickened(mask, 0)).toBe(mask.ink);
  });
});

describe("filling a room", () => {
  it("traces a rectangle to its four corners", () => {
    const mask = blank(60, 50);
    room(mask, 10, 10, 40, 30);
    const outline = outlineOf(fillOutline(mask, 25, 20, 1))!;
    expect(outline).toHaveLength(8);
    expect(areaOf(outline)).toBe(28 * 19);
    expect([Math.min(...outline.filter((_, index) => index % 2 === 0)), Math.min(...outline.filter((_, index) => index % 2 === 1))]).toEqual([12, 11]);
  });

  it("follows an L-shaped room around its inside corner", () => {
    const mask = blank(80, 80);
    line(mask, 10, 10, 60, 10);
    line(mask, 60, 10, 60, 30);
    line(mask, 60, 30, 35, 30);
    line(mask, 35, 30, 35, 60);
    line(mask, 35, 60, 10, 60);
    line(mask, 10, 60, 10, 10);
    const outline = outlineOf(fillOutline(mask, 20, 20, 1))!;
    expect(outline).toHaveLength(12);
    expect(areaOf(outline)).toBe(48 * 19 + 23 * 30);
  });

  it("doesn't leak through a gap narrower than the thickened walls, and fills up to the wall", () => {
    const mask = blank(60, 50);
    room(mask, 10, 10, 40, 30);
    mask.ink[10 * 60 + 25] = 0;
    mask.ink[10 * 60 + 26] = 0;
    expect(failureOf(fillOutline(mask, 25, 20, 0))).toBe("open");
    const outline = outlineOf(fillOutline(mask, 25, 20, 2))!;
    expect(areaOf(outline)).toBeGreaterThanOrEqual(28 * 19);
    expect(areaOf(outline)).toBeLessThan(28 * 19 + 12);
  });

  it("ignores a column inside the room", () => {
    const mask = blank(60, 50);
    room(mask, 10, 10, 40, 30);
    room(mask, 22, 18, 26, 22);
    const outline = outlineOf(fillOutline(mask, 15, 15, 1))!;
    expect(areaOf(outline)).toBe(28 * 19);
  });

  it("follows a slanted wall with a few points, not a staircase", () => {
    const mask = blank(120, 120);
    line(mask, 10, 100, 100, 100);
    line(mask, 100, 100, 100, 10);
    line(mask, 100, 10, 10, 100);
    const outline = outlineOf(fillOutline(mask, 80, 80, 1))!;
    expect(outline.length / 2).toBeLessThanOrEqual(6);
    expect(areaOf(outline)).toBeGreaterThan(3500);
    expect(areaOf(outline)).toBeLessThan(4050);
  });

  it("says why it can't", () => {
    const mask = blank(60, 50);
    room(mask, 10, 10, 40, 30);
    expect(failureOf(fillOutline(mask, 10, 20, 1))).toBe("ink");
    expect(failureOf(fillOutline(mask, 50, 40, 1))).toBe("open");
    expect(failureOf(fillOutline(mask, -1, 5, 1))).toBe("ink");
    room(mask, 44, 10, 49, 14);
    expect(failureOf(fillOutline(mask, 47, 12, 1))).toBe("small");
    const sheet = blank(100, 100);
    room(sheet, 1, 1, 97, 98);
    expect(failureOf(fillOutline(sheet, 50, 50, 1))).toBe("big");
  });

  it("moves a click beside a wall to the nearest open spot on its own side", () => {
    const mask = blank(60, 50);
    room(mask, 10, 10, 40, 30);
    expect(areaOf(outlineOf(fillOutline(mask, 12, 11, 2))!)).toBe(28 * 19);
    const walls = blank(120, 60);
    room(walls, 10, 10, 50, 40);
    room(walls, 54, 10, 100, 40);
    expect(failureOf(fillOutline(walls, 52, 25, 2))).not.toBeNull();
    const column = blank(80, 80);
    room(column, 5, 5, 70, 70);
    room(column, 30, 30, 37, 37);
    expect(failureOf(fillOutline(column, 34, 34, 6))).toBe("small");
  });

  it("refuses a space that wraps around a big hole", () => {
    const mask = blank(120, 120);
    room(mask, 10, 10, 100, 100);
    room(mask, 30, 30, 80, 80);
    expect(failureOf(fillOutline(mask, 20, 20, 1))).toBe("ring");
  });

  it("keeps every corner rather than lose area to fit a point limit", () => {
    const mask = blank(1300, 600);
    room(mask, 10, 10, 1280, 250);
    for (let x = 20; x < 1270; x += 5) {
      line(mask, x, 10, x, 40);
    }
    const outline = outlineOf(fillOutline(mask, 600, 150, 0))!;
    const exact = areaOf(traceOutline(floodRegion(mask.ink, 1300, 600, 600, 150), 1300, 600));
    expect(Math.abs(areaOf(outline) - exact) / exact).toBeLessThan(0.006);
  });
});

describe("the pieces", () => {
  it("grows a region back to the ink without crossing it", () => {
    const mask = blank(20, 20);
    room(mask, 2, 2, 15, 15);
    const narrow = floodRegion(thickened(mask, 2), 20, 20, 9, 9);
    expect(narrow.open).toBe(false);
    const full = grown(narrow, mask, 2);
    expect(full.count).toBe(11 * 12);
    expect(full.filled[1 * 20 + 9]).toBe(0);
    expect(full.filled[0]).toBe(0);
  });

  it("walks a single pixel and a diagonal pair as separate squares", () => {
    const filled = new Uint8Array(16);
    filled[1 * 4 + 1] = 1;
    filled[2 * 4 + 2] = 1;
    expect(traceOutline({ filled, count: 2, open: false, box: [1, 1, 2, 2] }, 4, 4)).toEqual([2, 1, 2, 2, 1, 2, 1, 1]);
    expect(traceOutline({ filled: new Uint8Array(16), count: 0, open: false, box: [0, 0, 3, 3] }, 4, 4)).toEqual([]);
  });

  it("drops points that sit on a straight run", () => {
    expect(simplified([0, 0, 5, 0, 10, 0, 10, 10, 5, 10.4, 0, 10], 1)).toEqual([0, 0, 10, 0, 10, 10, 0, 10]);
    expect(simplified([0, 0, 10, 0, 10, 10], 1)).toEqual([0, 0, 10, 0, 10, 10]);
  });
});

describe("choosing it", () => {
  it("is remembered as the last measure tool and has its own command", () => {
    expect(cleanMarkupParams({ measure: "fill" }).measure).toBe("fill");
    expect(toolCommand("measure", null, "rectangle", "fill")).toBe("measureFill");
  });
});
