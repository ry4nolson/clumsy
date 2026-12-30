import { isTouchDevice } from "./drawer";
import { lengthOf, snapPoint } from "./measure";

type Viewport = { width: number; height: number; convertToPdfPoint(x: number, y: number): number[]; convertToViewportPoint(x: number, y: number): number[] };

type PickPageView = { div?: HTMLDivElement; viewport: Viewport };

export type PickViewer = { getPageView(index: number): unknown };

export type PickedLine = { page: number; line: number[] };

export type CalibrationPick = { result: Promise<PickedLine | null>; cancel: () => void };

const SVG = "http://www.w3.org/2000/svg";
const MIN_SCREEN_LENGTH = 4;
export const PICK_HINT = "Click both ends of a dimension you know. Hold Shift to keep it straight. Esc cancels.";
const TOUCH_HINT = "Tap both ends of a dimension you know, or drag from one to the other.";
const TOUCH_SLOP = 10;
// A tap's click comes after its pointerup and would land on the sheet that opens next.
const CLICK_DELAY = 350;

export function screenLine(start: number[], end: number[], shift: boolean) {
  return [...start, ...(shift ? snapPoint(start, end) : end)];
}

export const longEnough = (line: number[]) => lengthOf(line) >= MIN_SCREEN_LENGTH;

export function pickCalibration(container: HTMLElement, viewer: PickViewer): CalibrationPick {
  let finish: (picked: PickedLine | null) => void = () => {};
  const result = new Promise<PickedLine | null>((resolve) => {
    finish = resolve;
  });
  let anchor: { page: number; point: number[]; pointerId: number; dragged: boolean } | null = null;
  let press: { id: number; x: number; y: number; fresh: boolean } | null = null;
  let last: { clientX: number; clientY: number; shiftKey: boolean } | null = null;
  const overlay = document.createElementNS(SVG, "svg");
  overlay.classList.add("calibration-line");
  const line = document.createElementNS(SVG, "line");
  overlay.append(line);
  const hint = document.createElement("div");
  hint.className = "calibration-hint";
  hint.textContent = isTouchDevice ? TOUCH_HINT : PICK_HINT;
  if (isTouchDevice) {
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => close(null));
    hint.append(cancel);
  }
  container.parentElement?.append(hint);
  container.classList.add("calibrating");

  const viewOf = (page: number) => viewer.getPageView(page) as PickPageView | undefined;

  const pageAt = (target: EventTarget | null) => {
    const div = target instanceof Element ? target.closest<HTMLElement>(".page") : null;
    return div && container.contains(div) ? Number(div.dataset.pageNumber) - 1 : -1;
  };

  const screenPoint = (view: PickPageView, clientX: number, clientY: number) => {
    const box = view.div!.getBoundingClientRect();
    return [((clientX - box.left) * view.viewport.width) / box.width, ((clientY - box.top) * view.viewport.height) / box.height];
  };

  const currentLine = (view: PickPageView, event: { clientX: number; clientY: number; shiftKey: boolean }) =>
    anchor ? screenLine(view.viewport.convertToViewportPoint(anchor.point[0], anchor.point[1]), screenPoint(view, event.clientX, event.clientY), event.shiftKey) : null;

  const draw = () => {
    const view = anchor && viewOf(anchor.page);
    const shown = view?.div && last ? currentLine(view, last) : null;
    if (!view?.div || !shown) {
      overlay.remove();
      return;
    }
    if (overlay.parentNode !== view.div) {
      view.div.append(overlay);
    }
    overlay.setAttribute("viewBox", `0 0 ${view.viewport.width} ${view.viewport.height}`);
    const [x1, y1, x2, y2] = shown;
    Object.entries({ x1, y1, x2, y2 }).forEach(([key, value]) => line.setAttribute(key, String(value)));
  };

  let done = false;
  const close = (picked: PickedLine | null) => {
    if (done) {
      return;
    }
    done = true;
    container.removeEventListener("pointerdown", onPointerDown, true);
    container.removeEventListener("click", onClick, true);
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", dropPress, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", onKey, true);
    container.classList.remove("calibrating");
    overlay.remove();
    hint.remove();
    setTimeout(() => finish(picked), isTouchDevice ? CLICK_DELAY : 0);
  };

  const complete = (event: PointerEvent) => {
    const view = anchor && viewOf(anchor.page);
    const shown = view && currentLine(view, event);
    if (!anchor || !view || !shown || !longEnough(shown)) {
      return false;
    }
    const [x1, y1] = anchor.point;
    const [x2, y2] = view.viewport.convertToPdfPoint(shown[2], shown[3]);
    close({ page: anchor.page, line: [x1, y1, x2, y2] });
    return true;
  };

  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const dropPress = () => {
    if (press?.fresh) {
      anchor = null;
    }
    press = null;
    last = null;
    draw();
  };

  const onPointerDown = (event: PointerEvent) => {
    const page = pageAt(event.target);
    const view = page >= 0 ? viewOf(page) : undefined;
    if (event.button !== 0 || !view?.div) {
      return;
    }
    swallow(event);
    if (event.pointerType === "touch") {
      if (!event.isPrimary) {
        dropPress();
        return;
      }
      press = { id: event.pointerId, x: event.clientX, y: event.clientY, fresh: !anchor || page !== anchor.page };
      if (!press.fresh) {
        last = event;
        draw();
        return;
      }
    } else if (anchor && page === anchor.page) {
      complete(event);
      return;
    }
    const [x, y] = screenPoint(view, event.clientX, event.clientY);
    anchor = { page, point: view.viewport.convertToPdfPoint(x, y), pointerId: event.pointerId, dragged: false };
    last = event;
    draw();
  };

  const onClick = (event: MouseEvent) => {
    if (pageAt(event.target) >= 0) {
      swallow(event);
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!anchor) {
      return;
    }
    last = event;
    if (event.pointerId === anchor.pointerId && event.buttons & 1 && (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) >= TOUCH_SLOP)) {
      anchor.dragged = true;
    }
    draw();
  };

  const onPointerUp = (event: PointerEvent) => {
    if (press && anchor && event.pointerId === press.id) {
      const { fresh } = press;
      press = null;
      swallow(event);
      if (!fresh || anchor.dragged) {
        complete(event);
      }
      return;
    }
    if (event.pointerType === "touch" || !anchor || event.pointerId !== anchor.pointerId) {
      return;
    }
    swallow(event);
    if (anchor.dragged) {
      complete(event);
    }
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && event.type === "keydown") {
      swallow(event);
      close(null);
      return;
    }
    if (event.key === "Shift" && last) {
      last = { clientX: last.clientX, clientY: last.clientY, shiftKey: event.type === "keydown" };
      draw();
    }
  };

  container.addEventListener("pointerdown", onPointerDown, true);
  container.addEventListener("click", onClick, true);
  window.addEventListener("pointermove", onPointerMove, true);
  window.addEventListener("pointerup", onPointerUp, true);
  window.addEventListener("pointercancel", dropPress, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);

  return { result, cancel: () => close(null) };
}
