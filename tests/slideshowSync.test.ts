import { describe, expect, it } from "vitest";
import { fromSlidePoint, isShowWindow, parseShowStart, parseToAudience, parseToPresenter, showQuery, toSlidePoint, type ShowStart, type ShowView } from "../src/lib/slideshowSync";

const view: ShowView = { index: 2, count: 7, blank: null, overview: null, help: false, entry: "", presenter: false };

describe("slide coordinates", () => {
  const projector = { left: 0, top: 60, width: 1920, height: 960 };
  const laptop = { left: 40, top: 100, width: 640, height: 320 };

  it("round-trips a point between windows of different sizes", () => {
    for (const point of [{ x: 480, y: 300 }, { x: 0, y: 60 }, { x: 1920, y: 1020 }, { x: 1333, y: 707 }]) {
      const shared = toSlidePoint(point, projector)!;
      const there = fromSlidePoint(shared, laptop);
      const back = fromSlidePoint(toSlidePoint(there, laptop)!, projector);
      expect(back.x).toBeCloseTo(point.x, 6);
      expect(back.y).toBeCloseTo(point.y, 6);
    }
    expect(fromSlidePoint(toSlidePoint({ x: 960, y: 540 }, projector)!, laptop)).toEqual({ x: 360, y: 260 });
  });

  it("is nothing off the slide or on an empty one", () => {
    expect(toSlidePoint({ x: 100, y: 30 }, projector)).toBeNull();
    expect(toSlidePoint({ x: 2000, y: 500 }, projector)).toBeNull();
    expect(toSlidePoint({ x: 10, y: 10 }, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });
});

describe("messages", () => {
  it("accepts a view and repairs fields it doesn't trust", () => {
    expect(parseToAudience({ type: "view", view })).toEqual({ type: "view", view });
    expect(parseToAudience({ type: "view", view: { ...view, blank: "red", overview: 99, entry: "1a", help: 1, presenter: "yes" } })).toEqual({ type: "view", view });
    expect(parseToAudience({ type: "view", view: { ...view, index: 7 } })).toBeNull();
    expect(parseToAudience({ type: "view", view: { ...view, index: -1 } })).toBeNull();
    expect(parseToAudience({ type: "end" })).toEqual({ type: "end" });
    expect(parseToAudience({ type: "other" })).toBeNull();
    expect(parseToAudience(null)).toBeNull();
  });

  it("accepts only the messages an audience window may send", () => {
    expect(parseToPresenter({ type: "ready" })).toEqual({ type: "ready" });
    expect(parseToPresenter({ type: "key", key: { key: "ArrowRight", shift: true, extra: 1 } })).toEqual({ type: "key", key: { key: "ArrowRight", shift: true, meta: false, ctrl: false, alt: false } });
    expect(parseToPresenter({ type: "key", key: {} })).toBeNull();
    expect(parseToPresenter({ type: "action", action: { type: "next" } })).toEqual({ type: "action", action: { type: "next" } });
    expect(parseToPresenter({ type: "action", action: { type: "goTo", index: 4 } })).toEqual({ type: "action", action: { type: "goTo", index: 4 } });
    expect(parseToPresenter({ type: "action", action: { type: "goTo", index: -4 } })).toBeNull();
    expect(parseToPresenter({ type: "action", action: { type: "end" } })).toBeNull();
    expect(parseToPresenter({ type: "link", url: "https://example.com/" })).toEqual({ type: "link", url: "https://example.com/" });
    expect(parseToPresenter({ type: "link", url: 5 })).toBeNull();
    expect(parseToPresenter({ type: "failed", message: "No" })).toEqual({ type: "failed", message: "No" });
    expect(parseToPresenter("ready")).toBeNull();
  });
});

describe("the audience window's address", () => {
  const start: ShowStart = { owner: "main", transferId: "transfer-4", passwordId: "transfer-5", name: "Q3 & “plans”.pdf", mode: "window", view };

  it("round-trips what the window needs to start", () => {
    const query = `?${showQuery(start)}`;
    expect(isShowWindow(query)).toBe(true);
    expect(parseShowStart(query)).toEqual(start);
    expect(parseShowStart(`?${showQuery({ ...start, passwordId: undefined, mode: "screen" })}`)).toEqual({ ...start, passwordId: undefined, mode: "screen" });
  });

  it("is nothing for a document window or a damaged address", () => {
    expect(isShowWindow("?window=document")).toBe(false);
    expect(parseShowStart("?window=document")).toBeNull();
    expect(parseShowStart("?show=%7Bnot-json")).toBeNull();
    expect(parseShowStart(`?show=${encodeURIComponent(JSON.stringify({ ...start, transferId: 5 }))}`)).toBeNull();
    expect(parseShowStart(`?show=${encodeURIComponent(JSON.stringify({ ...start, view: { ...view, count: 0, index: 3 } }))}`)).toBeNull();
  });
});
