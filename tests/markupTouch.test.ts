import { describe, expect, it } from "vitest";
import { newMarkup } from "../src/lib/markup";
import { reachDrag } from "../src/lib/markupDrag";
import type { Handle, Point } from "../src/lib/markupShapes";
import { grabbedHandle, hitWidth, slopOf } from "../src/lib/markupTouch";

const corners = (width: number, height: number): Array<[Handle, Point]> => [
  ["nw", [0, 0]],
  ["ne", [width, 0]],
  ["se", [width, height]],
  ["sw", [0, height]],
];

describe("grabbedHandle", () => {
  it("takes the corner a finger lands near, inside or outside the shape", () => {
    const box = corners(160, 120);
    expect(grabbedHandle(box, [172, 132])).toBe("se");
    expect(grabbedHandle(box, [150, 110])).toBe("se");
    expect(grabbedHandle(box, [-14, 0])).toBe("nw");
  });

  it("leaves the middle and the edges for moving", () => {
    const box = corners(160, 120);
    expect(grabbedHandle(box, [80, 60])).toBeNull();
    expect(grabbedHandle(box, [80, 0])).toBeNull();
    expect(grabbedHandle(box, [190, 150])).toBeNull();
  });

  it("still lets a small stamp move by its middle", () => {
    const box = corners(19, 19);
    expect(grabbedHandle(box, [10, 10])).toBeNull();
    expect(grabbedHandle(box, [17, 17])).toBe("se");
    expect(grabbedHandle(box, [29, 29])).toBe("se");
  });

  it("splits a short line between its ends and its middle", () => {
    const line: Array<[Handle, Point]> = [
      ["start", [0, 0]],
      ["end", [30, 0]],
    ];
    expect(grabbedHandle(line, [2, 4])).toBe("start");
    expect(grabbedHandle(line, [15, 2])).toBeNull();
    expect(grabbedHandle(line, [40, 0])).toBe("end");
  });

  it("finds nothing when several shapes are selected and there are no handles", () => {
    expect(grabbedHandle([], [0, 0])).toBeNull();
  });
});

describe("reachDrag", () => {
  const viewport = { width: 100, height: 200, scale: 1, transform: [1, 0, 0, -1, 0, 200], convertToViewportPoint: (x: number, y: number) => [x, 200 - y], convertToPdfPoint: (x: number, y: number) => [x, 200 - y] };
  const markup = newMarkup({ id: "a", pageIndex: 0, kind: "rectangle", box: [10, 10, 90, 90] }, { color: [0, 0, 0], fill: false, width: 1, opacity: 1 }, "");
  const grab = (start: Point) => ({ pageIndex: 0, pointerId: 1, id: "a", start, moved: false });

  it("keeps the corner where it is under an off-center finger", () => {
    expect(reachDrag(markup, viewport, grab([98, 4]), true)).toMatchObject({ mode: "resize", handle: "se", grip: [-8, 6], preview: null });
  });

  it("moves from the middle, and always when there is nothing to resize", () => {
    expect(reachDrag(markup, viewport, grab([50, 50]), true)).toMatchObject({ mode: "move", reached: true });
    expect(reachDrag(markup, viewport, grab([90, 10]), false)).toMatchObject({ mode: "move" });
  });
});

describe("finger tolerances", () => {
  it("gives fingers more room than a mouse, and leaves the mouse alone", () => {
    expect(slopOf({ pointerType: "mouse" }, true)).toBe(3);
    expect(slopOf({ pointerType: "pen" })).toBe(3);
    expect(slopOf({ pointerType: "touch" })).toBe(10);
    expect(slopOf({ pointerType: "touch" }, true)).toBe(24);
    expect(hitWidth({ kind: "rectangle" }, false)).toBe(6);
    expect(hitWidth({ kind: "rectangle" }, true)).toBe(24);
    expect(hitWidth({ kind: "underline" }, true)).toBe(12);
  });
});
