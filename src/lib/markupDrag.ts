import type { Markup } from "./markup";
import type { Handle, Point } from "./markupShapes";
import { grabbedHandle, screenHandles } from "./markupTouch";

type DragViewport = {
  width: number;
  height: number;
  scale: number;
  transform: number[];
  convertToViewportPoint(x: number, y: number): number[];
  convertToPdfPoint(x: number, y: number): number[];
};

export type MarkupPageView = {
  div?: HTMLDivElement;
  viewport: DragViewport;
  pdfPage: { getAnnotations(): Promise<unknown[]>; rotate: number; view: number[] } | null;
  renderingState?: number;
};

export type Drag =
  | { mode: "draw"; pageIndex: number; pointerId: number; start: Point; end: Point; shift: boolean; moved: boolean; down: PointerEvent; over: string | null }
  | { mode: "move"; pageIndex: number; pointerId: number; id: string; start: Point; delta: Point; moved: boolean; reached: boolean }
  | { mode: "resize"; pageIndex: number; pointerId: number; id: string; handle: Handle; preview: Markup | null; start: Point; grip: Point | null; moved: boolean };
export type ActiveDrag = Drag & { layer: SVGSVGElement };

export function localPoint(view: MarkupPageView, clientX: number, clientY: number): Point {
  const box = view.div!.getBoundingClientRect();
  const { viewport } = view;
  const [x, y] = viewport.convertToPdfPoint(((clientX - box.left) * viewport.width) / box.width, ((clientY - box.top) * viewport.height) / box.height);
  return [x, y];
}

type Grab = { pageIndex: number; pointerId: number; id: string; start: Point; moved: boolean };

export function reachDrag(markup: Markup, viewport: DragViewport, grab: Grab, resizes: boolean): Drag {
  const [x, y] = grab.start;
  const grips = resizes ? screenHandles(markup, viewport) : [];
  const handle = grabbedHandle(grips, viewport.convertToViewportPoint(x, y) as Point);
  const at = grips.find(([name]) => name === handle)?.[1];
  if (!handle || !at) {
    return { ...grab, mode: "move", delta: [0, 0], reached: true };
  }
  const [hx, hy] = viewport.convertToPdfPoint(at[0], at[1]);
  return { ...grab, mode: "resize", handle, preview: null, grip: [hx - x, hy - y] };
}
