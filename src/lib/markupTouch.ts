import { isTouchDevice } from "./drawer";
import { isClosedKind, isLineKind, isTextKind, isVertexKind, type Markup } from "./markup";
import { cornerPoint, handlePoints, isCorner, outerRect, type Handle, type Point } from "./markupShapes";
import { svg, type ScreenViewport } from "./markupSvg";

const HANDLE_REACH = 22;
const BODY_REACH = 8;
const LINE_REACH = 28;
const MOUSE_SLOP = 3;
const TOUCH_SLOP = 10;
const STAMP_SLOP = 24;
const MOUSE_HIT = 6;
const TOUCH_HIT = 24;
const TOUCH_TEXT_HIT = 12;

export const REACH = "markup-reach";

export const slopOf = (event: { pointerType: string }, stamping = false) => (event.pointerType !== "touch" ? MOUSE_SLOP : stamping ? STAMP_SLOP : TOUCH_SLOP);

export const hitWidth = (markup: Pick<Markup, "kind">, touch = isTouchDevice) => (!touch ? MOUSE_HIT : isTextKind(markup.kind) ? TOUCH_TEXT_HIT : TOUCH_HIT);

const middle = ([ax, ay]: Point, [bx, by]: Point): Point => [(ax + bx) / 2, (ay + by) / 2];

const nearest = (points: Point[], [x, y]: Point) => points.reduce((best, [px, py]) => Math.min(best, Math.hypot(px - x, py - y)), Infinity);

export function grabbedHandle(handles: Array<[Handle, Point]>, point: Point): Handle | null {
  const points = handles.map(([, at]) => at);
  const middles = handles.some(([handle]) => isCorner(handle)) ? [middle(points[0], points[2])] : points.slice(1).map((at, index) => middle(points[index], at));
  const reach = nearest(points, point);
  if (reach > HANDLE_REACH || reach >= nearest(middles, point)) {
    return null;
  }
  return handles[points.findIndex((at) => nearest([at], point) === reach)][0];
}

export function screenHandles(markup: Markup, viewport: ScreenViewport) {
  return handlePoints(markup).map(([handle, [x, y]]): [Handle, Point] => [handle, viewport.convertToViewportPoint(x, y) as Point]);
}

export function touchReach(markup: Markup, viewport: ScreenViewport, handles: boolean) {
  if (!isTouchDevice) {
    return null;
  }
  const open = isLineKind(markup.kind) || (isVertexKind(markup.kind) && !isClosedKind(markup.kind));
  const grips = screenHandles(markup, viewport);
  const outer = outerRect(markup);
  const outline = open || isVertexKind(markup.kind) ? grips.map(([, point]) => point) : (["nw", "ne", "se", "sw"] as const).map((corner) => cornerPoint(outer, corner)).map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const group = svg("g", { class: REACH, "data-markup": markup.id });
  group.append(svg("path", { d: `M ${outline.map((point) => point.join(" ")).join(" L ")}${open ? "" : " Z"}`, class: open ? "open" : null, "stroke-width": open ? LINE_REACH : 2 * BODY_REACH }));
  if (handles) {
    group.append(...grips.map(([, [cx, cy]]) => svg("circle", { cx, cy, r: HANDLE_REACH })));
  }
  group.addEventListener("touchstart", (event) => event.cancelable && event.preventDefault(), { passive: false });
  return group;
}

export function markupUnder(layer: SVGSVGElement, clientX: number, clientY: number) {
  const hit = document.elementsFromPoint(clientX, clientY).find((element) => layer.contains(element) && element.classList.contains("markup-hit"));
  return hit?.closest<SVGElement>(".markup")?.dataset.markup ?? null;
}
