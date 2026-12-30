import { OPS, type PDFPageProxy, type RenderTask } from "pdfjs-dist";
import type { EventBus } from "pdfjs-dist/web/pdf_viewer.mjs";
import { isCallout, isTextBox } from "./markup";

type RenderParameters = Parameters<PDFPageProxy["render"]>[0];

type RenderingContext = RenderParameters & { isEditing: boolean };

type TextBoxPageView = {
  id: number;
  canvas: HTMLCanvasElement | null;
  pdfPage: PDFPageProxy | null;
  outputScale: { sx: number; sy: number };
  _getRenderingContext(canvas: HTMLCanvasElement, transform: number[] | null, recordOperations: boolean, recordImages: boolean): RenderingContext;
};

type RenderedEvent = { source: TextBoxPageView; isDetailView?: boolean; cssTransform?: boolean };

type OperatorList = { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown[] | null> };

type AnnotationInfo = { id: string; annotationType: number; it?: string };

type Drawn = { canvas: HTMLCanvasElement; task: RenderTask | null };

export function onlyAnnotations(ids: Set<string>) {
  let inside = false;
  return (index: number, { fnArray, argsArray }: OperatorList) => {
    if (fnArray[index] === OPS.beginAnnotation) {
      inside = ids.has(argsArray[index]?.[0] as string);
    }
    const kept = inside;
    if (fnArray[index] === OPS.endAnnotation) {
      inside = false;
    }
    return kept;
  };
}

export function attachTextBoxOverlay(eventBus: EventBus, drawnTextBoxes: () => Promise<string[]>) {
  const drawn = new Map<number, Drawn>();

  const forget = (page: number) => {
    const known = drawn.get(page);
    drawn.delete(page);
    known?.task?.cancel();
    if (known) {
      known.canvas.remove();
      known.canvas.width = known.canvas.height = 0;
    }
  };

  const draw = async (view: TextBoxPageView, base: HTMLCanvasElement, page: PDFPageProxy, entry: Drawn) => {
    const { canvas } = entry;
    const current = () => drawn.get(view.id) === entry && view.canvas === base;
    const boxes = ((await page.getAnnotations()) as AnnotationInfo[]).filter(isTextBox);
    const locked = boxes.length ? new Set(await drawnTextBoxes()) : null;
    const ids = new Set(boxes.filter((box) => isCallout(box) || locked?.has(box.id)).map((box) => box.id));
    if (!ids.size || !current()) {
      return;
    }
    canvas.width = base.width;
    canvas.height = base.height;
    canvas.className = "text-box-overlay";
    canvas.setAttribute("aria-hidden", "true");
    canvas.getContext("2d", { alpha: true });
    const { sx, sy } = view.outputScale;
    const context = view._getRenderingContext(canvas, [sx, 0, 0, sy, 0, 0], false, false);
    entry.task = page.render({ ...context, isEditing: false, annotationCanvasMap: undefined, background: "rgba(0, 0, 0, 0)", operationsFilter: onlyAnnotations(ids) } as RenderParameters);
    await entry.task.promise;
    if (current()) {
      base.after(canvas);
    }
  };

  const onRendered = ({ source, isDetailView, cssTransform }: RenderedEvent) => {
    const { canvas, pdfPage } = source;
    if (isDetailView || cssTransform) {
      return;
    }
    forget(source.id);
    if (canvas && pdfPage && source._getRenderingContext(canvas, null, false, false).isEditing) {
      const entry: Drawn = { canvas: document.createElement("canvas"), task: null };
      drawn.set(source.id, entry);
      draw(source, canvas, pdfPage, entry).catch(() => drawn.get(source.id) === entry && forget(source.id));
    }
  };

  const reset = () => [...drawn.keys()].forEach(forget);

  eventBus.on("pagerendered", onRendered);
  eventBus.on("pagesdestroy", reset);
  return () => {
    eventBus.off("pagerendered", onRendered);
    eventBus.off("pagesdestroy", reset);
    reset();
  };
}
