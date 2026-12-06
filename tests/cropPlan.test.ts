import { describe, expect, it } from "vitest";
import { cropInUserSpace, cropPlan, cropResult, inkBounds, isWholePage, moveCrop, normalizeCrop, orientedPaper, paperFor, resizeCrop, WHOLE_PAGE } from "../src/lib/cropPlan";

const letter = { left: 0, bottom: 0, right: 612, top: 792 };
const label = paperFor("label-4x6")!;

const near = (actual: Record<string, number>, expected: Record<string, number>) => {
  for (const [name, value] of Object.entries(expected)) {
    expect(actual[name], name).toBeCloseTo(value, 2);
  }
};

const ebayLabel = { left: 57.528 / 792, right: 345.549 / 792, top: 90 / 612, bottom: 522 / 612 };

describe("cropInUserSpace", () => {
  it("maps a crop on an unrotated page", () => {
    near(cropInUserSpace(letter, 0, { left: 0.25, top: 0.5, right: 0.75, bottom: 1 }), { left: 153, right: 459, bottom: 0, top: 396 });
  });

  it("maps a crop on a page shown sideways with /Rotate 270", () => {
    near(cropInUserSpace(letter, 270, ebayLabel), { left: 90, right: 522, bottom: 446.451, top: 734.472 });
  });

  it("maps a crop on a page with /Rotate 90 and an offset box", () => {
    const box = { left: 10, bottom: 20, right: 110, top: 220 };
    near(cropInUserSpace(box, 90, { left: 0, top: 0, right: 0.5, bottom: 1 }), { left: 10, right: 110, bottom: 20, top: 120 });
  });

  it("maps a crop on an upside-down page", () => {
    near(cropInUserSpace(letter, 180, { left: 0, top: 0, right: 0.5, bottom: 0.5 }), { left: 306, right: 612, bottom: 0, top: 396 });
  });
});

describe("cropPlan", () => {
  it("only moves the page boxes without a paper size", () => {
    const plan = cropPlan(letter, 0, { left: 0.1, top: 0.1, right: 0.9, bottom: 0.9 }, null);
    expect(plan.matrix).toBeNull();
    expect(plan.clip).toBeNull();
    near(plan.box, { left: 61.2, right: 550.8, bottom: 79.2, top: 712.8 });
  });

  it("fits the eBay label on a 4 × 6 sheet with no scaling or clipping", () => {
    const plan = cropPlan(letter, 270, ebayLabel, label);
    expect(plan.scale).toBe(1);
    expect(plan.matrix).toBeNull();
    expect(plan.clip).toBeNull();
    expect(plan.box.right - plan.box.left).toBeCloseTo(432, 4);
    expect(plan.box.top - plan.box.bottom).toBeCloseTo(288, 4);
  });

  it("pads a small crop out to the sheet and clips away the rest of the page", () => {
    const plan = cropPlan(letter, 0, { left: 0, top: 0, right: 0.25, bottom: 0.25 }, label);
    expect(plan.matrix).toBeNull();
    near(plan.clip!, { left: 0, right: 153, bottom: 594, top: 792 });
    near(plan.box, { left: 76.5 - 144, right: 76.5 + 144, bottom: 693 - 216, top: 693 + 216 });
  });

  it("shrinks a crop larger than the sheet around its center", () => {
    const plan = cropPlan(letter, 0, WHOLE_PAGE, label);
    const scale = Math.min(288 / 612, 432 / 792);
    expect(plan.scale).toBeCloseTo(scale, 6);
    expect(plan.matrix).toEqual([scale, 0, 0, scale, 306 * (1 - scale), 396 * (1 - scale)]);
    near(plan.box, { left: 306 - 144, right: 306 + 144, bottom: 396 - 216, top: 396 + 216 });
  });

  it("doesn't shrink a crop that's within 2% of the sheet", () => {
    const plan = cropPlan({ left: 0, bottom: 0, right: 291, top: 436 }, 0, WHOLE_PAGE, label);
    expect(plan.scale).toBe(1);
  });
});

describe("orientedPaper and cropResult", () => {
  it("turns the paper to match the crop", () => {
    expect(orientedPaper(label, 500, 300)).toEqual({ width: 432, height: 288 });
    expect(orientedPaper(label, 300, 500)).toEqual({ width: 288, height: 432 });
  });

  it("reports the resulting page size and scale", () => {
    expect(cropResult(612, 792, { left: 0, top: 0, right: 0.5, bottom: 0.5 }, null).page).toEqual({ width: 306, height: 396 });
    const shrunk = cropResult(612, 792, WHOLE_PAGE, label);
    expect(shrunk.page).toEqual({ width: 288, height: 432 });
    expect(shrunk.scale).toBeCloseTo(288 / 612, 6);
  });
});

describe("inkBounds", () => {
  const image = (width: number, height: number, ink: Array<[number, number]>) => {
    const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
    for (const [x, y] of ink) {
      pixels.set([0, 0, 0, 255], (y * width + x) * 4);
    }
    return pixels;
  };

  it("finds the box around dark pixels with a pixel of room", () => {
    const bounds = inkBounds(image(100, 50, [[10, 5], [59, 29]]), 100, 50)!;
    near(bounds, { left: 0.09, right: 0.61, top: 0.08, bottom: 0.62 });
  });

  it("returns null for a blank page", () => {
    expect(inkBounds(image(10, 10, []), 10, 10)).toBeNull();
  });

  it("stays inside the page", () => {
    expect(inkBounds(image(10, 10, [[0, 0], [9, 9]]), 10, 10)).toEqual(WHOLE_PAGE);
  });
});

describe("crop rectangle editing", () => {
  it("normalizes swapped and out-of-range edges", () => {
    expect(normalizeCrop({ left: 0.8, right: -1, top: 2, bottom: 0.3 })).toEqual({ left: 0, right: 0.8, top: 0.3, bottom: 1 });
  });

  it("knows the whole page", () => {
    expect(isWholePage(WHOLE_PAGE)).toBe(true);
    expect(isWholePage({ ...WHOLE_PAGE, right: 0.9 })).toBe(false);
  });

  it("moves without leaving the page", () => {
    near(moveCrop({ left: 0.2, top: 0.2, right: 0.6, bottom: 0.5 }, 0.9, -0.9), { left: 0.6, top: 0, right: 1, bottom: 0.3 });
  });

  it("resizes from a corner and keeps a minimum size", () => {
    expect(resizeCrop({ left: 0.2, top: 0.2, right: 0.6, bottom: 0.6 }, "se", 0.9, 0.8, 0.05, 0.05)).toEqual({ left: 0.2, top: 0.2, right: 0.9, bottom: 0.8 });
    expect(resizeCrop({ left: 0.2, top: 0.2, right: 0.6, bottom: 0.6 }, "w", 0.7, 0.4, 0.05, 0.05).left).toBeCloseTo(0.55, 6);
  });
});
