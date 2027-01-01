import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { previewRender, type PreviewLayers } from "./imageRestore";
import { canvasGeneration, copyRenderedPage, drawScaled, hasPageCanvas, keepPreview } from "./pageCanvases";
import { createRenderQueue, type RenderQueue } from "./renderQueue";

export const PREVIEW_WIDTH = 120;
const QUICK_RENDER_MS = 100;
const LONGEST_REST_MS = 1000;

type Previews = { queue: RenderQueue; focus: number };

export type PreviewRequest = {
  pdfDocument: PDFDocumentProxy;
  layers: PreviewLayers;
  index: number;
  rotation: number;
  canvas: HTMLCanvasElement;
  width: number;
  priority: number;
  onStart: () => void;
  onDrawn: (page: PDFPageProxy) => void;
};

export function restAfter(renderMs: number) {
  return renderMs < QUICK_RENDER_MS ? 0 : Math.min(renderMs, LONGEST_REST_MS);
}

const previews = new WeakMap<object, Previews>();

function previewsOf(pdfDocument: PDFDocumentProxy) {
  let entry = previews.get(pdfDocument);
  if (!entry) {
    const created: Previews = { focus: 0, queue: createRenderQueue(() => created.focus) };
    previews.set(pdfDocument, created);
    entry = created;
  }
  return entry;
}

export function focusPreviews(pdfDocument: PDFDocumentProxy, index: number) {
  previewsOf(pdfDocument).focus = index;
}

export function requestPreview({ pdfDocument, layers, index, rotation, canvas, width: cssWidth, priority, onStart, onDrawn }: PreviewRequest) {
  const width = cssWidth * window.devicePixelRatio;
  let cancelled = false;
  let renderTask: ReturnType<typeof previewRender> | null = null;

  const render = async (page: PDFPageProxy) => {
    const turn = (page.rotate + rotation) % 360;
    const base = page.getViewport({ scale: 1, rotation: turn });
    const generation = canvasGeneration(pdfDocument);
    const shared = document.createElement("canvas");
    renderTask = previewRender(page, shared, page.getViewport({ scale: Math.max(width, PREVIEW_WIDTH * window.devicePixelRatio) / base.width, rotation: turn }), layers);
    try {
      await renderTask.promise;
    } finally {
      renderTask = null;
      page.cleanup();
    }
    if (cancelled) {
      return false;
    }
    if (generation === canvasGeneration(pdfDocument)) {
      keepPreview(pdfDocument, index, shared, rotation);
    }
    return drawScaled(shared, canvas, width);
  };

  const remove = previewsOf(pdfDocument).queue({ index, priority, ready: () => hasPageCanvas(pdfDocument, index, rotation, width) }, async () => {
    const page = cancelled ? null : await pdfDocument.getPage(index + 1);
    if (!page || cancelled) {
      return;
    }
    onStart();
    const started = performance.now();
    const drawn = (await copyRenderedPage(pdfDocument, page, rotation, canvas, width, () => cancelled)) || (!cancelled && (await render(page)));
    if (drawn && !cancelled) {
      onDrawn(page);
      await new Promise((resolve) => setTimeout(resolve, restAfter(performance.now() - started)));
    }
  });

  return () => {
    cancelled = true;
    remove();
    renderTask?.cancel();
  };
}
