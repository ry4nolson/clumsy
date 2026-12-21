import { describe, expect, it } from "vitest";
import { createSlideCache, fitSlide, wantedSlides, windowedSize } from "../src/lib/slideRender";

describe("fitSlide", () => {
  it("fills the width of a wider slide and bars the top and bottom", () => {
    expect(fitSlide({ width: 1920, height: 1080 }, { width: 1600, height: 1000 }, 2)).toEqual({ left: 0, top: 50, width: 1600, height: 900, pixelWidth: 3200, pixelHeight: 1800, scale: 3200 / 1920 });
  });

  it("fills the height of a portrait slide and bars the sides", () => {
    const fit = fitSlide({ width: 612, height: 792 }, { width: 1920, height: 1080 })!;
    expect(fit.height).toBe(1080);
    expect(fit.top).toBe(0);
    expect(fit.width).toBeCloseTo(834.55, 1);
    expect(fit.left).toBeCloseTo((1920 - fit.width) / 2, 6);
    expect(fit.pixelHeight).toBe(1080);
  });

  it("fits a page turned on its side by its shown size", () => {
    const fit = fitSlide({ width: 792, height: 612 }, { width: 612, height: 792 })!;
    expect([fit.left, fit.width, fit.height]).toEqual([0, 612, 612 * (612 / 792)]);
    expect(fit.top).toBeCloseTo((792 - fit.height) / 2, 6);
  });

  it("matches the box exactly when the shapes agree", () => {
    expect(fitSlide({ width: 960, height: 540 }, { width: 3840, height: 2160 })).toMatchObject({ left: 0, top: 0, pixelWidth: 3840, pixelHeight: 2160, scale: 4 });
  });

  it("caps the canvas for a huge box and refuses an empty one", () => {
    const fit = fitSlide({ width: 1000, height: 1000 }, { width: 8000, height: 8000 }, 3)!;
    expect(fit.pixelWidth * fit.pixelHeight).toBeLessThanOrEqual(2 ** 25 + 6000);
    expect(fit.width).toBe(8000);
    expect(fitSlide({ width: 0, height: 100 }, { width: 100, height: 100 })).toBeNull();
    expect(fitSlide({ width: 100, height: 100 }, { width: 0, height: 0 })).toBeNull();
  });

  it("sizes the Present in Window window to the slide", () => {
    expect(windowedSize({ width: 1920, height: 1080 }, { width: 1512, height: 982 })).toEqual({ width: 1058, height: 595 });
    expect(windowedSize({ width: 612, height: 792 }, { width: 2560, height: 1440 })).toEqual({ width: 779, height: 1008 });
    expect(windowedSize({ width: 1920, height: 1080 }, { width: 5120, height: 1440 })).toEqual({ width: 1280, height: 720 });
  });
});

function harness(ahead?: number, behind?: number) {
  const started: number[] = [];
  const released: number[] = [];
  const aborted: number[] = [];
  const finish = new Map<number, () => void>();
  const cache = createSlideCache<number>(
    (index, signal) =>
      new Promise<number>((resolve, reject) => {
        started.push(index);
        signal.addEventListener("abort", () => {
          aborted.push(index);
          reject(new Error("cancelled"));
        });
        finish.set(index, () => resolve(index));
      }),
    (item) => released.push(item),
    ahead,
    behind,
  );
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const done = async (index: number) => {
    finish.get(index)!();
    await settle();
  };
  return { cache, started, released, aborted, done, settle };
}

describe("slide cache", () => {
  it("wants the current slide, two ahead, and one behind, inside the deck", () => {
    expect(wantedSlides(5, 10)).toEqual([5, 6, 7, 4]);
    expect(wantedSlides(0, 10)).toEqual([0, 1, 2]);
    expect(wantedSlides(9, 10)).toEqual([9, 8]);
    expect(wantedSlides(0, 1)).toEqual([0]);
    expect(wantedSlides(3, 10, 0, 0)).toEqual([3]);
  });

  it("draws one slide at a time, the current one first", async () => {
    const { cache, started, done } = harness();
    cache.show(5, 10);
    expect(started).toEqual([5]);
    await done(5);
    expect(started).toEqual([5, 6]);
    await done(6);
    await done(7);
    await done(4);
    expect(started).toEqual([5, 6, 7, 4]);
    expect(cache.held()).toEqual([4, 5, 6, 7]);
    expect(cache.ready(6)).toBe(6);
  });

  it("keeps the right slides after advancing and releases the rest", async () => {
    const { cache, started, released, done } = harness();
    cache.show(5, 10);
    for (const index of [5, 6, 7, 4]) {
      await done(index);
    }
    cache.show(6, 10);
    expect(released).toEqual([4]);
    expect(cache.held()).toEqual([5, 6, 7, 8]);
    expect(started.at(-1)).toBe(8);
    expect(cache.ready(6)).toBe(6);
  });

  it("cancels a render nobody wants any more and draws the new slide next", async () => {
    const { cache, started, aborted, released, settle, done } = harness();
    cache.show(0, 20);
    expect(started).toEqual([0]);
    cache.show(10, 20);
    await settle();
    expect(aborted).toEqual([0]);
    expect(started).toEqual([0, 10]);
    expect(cache.held()).toEqual([9, 10, 11, 12]);
    await done(10);
    expect(released).toEqual([]);
    expect(cache.ready(10)).toBe(10);
  });

  it("puts the slide on screen ahead of a render already running for another", async () => {
    const { cache, started, aborted, done, settle } = harness();
    cache.show(0, 20);
    await done(0);
    expect(started).toEqual([0, 1]);
    cache.show(2, 20);
    await settle();
    expect(aborted).toEqual([1]);
    expect(started).toEqual([0, 1, 2]);
    await done(2);
    await done(3);
    await done(4);
    expect(started).toEqual([0, 1, 2, 3, 4, 1]);
  });

  it("keeps up with a fast run of clicks", async () => {
    const { cache, started, aborted, done, settle } = harness();
    cache.show(0, 20);
    cache.show(1, 20);
    cache.show(2, 20);
    cache.show(3, 20);
    await settle();
    expect(started).toEqual([0, 1, 2, 3]);
    expect(aborted).toEqual([0, 1, 2]);
    await done(3);
    expect(started.at(-1)).toBe(4);
    expect(cache.ready(3)).toBe(3);
  });

  it("resolves a wait when the slide is ready and with nothing when it's dropped", async () => {
    const { cache, done } = harness();
    cache.show(0, 5);
    const first = cache.whenReady(0);
    const second = cache.whenReady(2);
    await done(0);
    expect(await first).toBe(0);
    cache.show(4, 5);
    expect(await second).toBeNull();
    expect(await cache.whenReady(1)).toBeNull();
  });

  it("releases everything on clear", async () => {
    const { cache, released, aborted, done, settle } = harness();
    cache.show(0, 5);
    await done(0);
    cache.clear();
    await settle();
    expect(released).toEqual([0]);
    expect(aborted).toEqual([1]);
    expect(cache.held()).toEqual([]);
  });
});
