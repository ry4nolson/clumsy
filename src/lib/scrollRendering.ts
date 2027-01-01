import { RenderingStates, type PDFPageView, type PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import { releaseDrawingData } from "./drawingData";

const SCROLL_REST_MS = 100;

type GuardedViewer = {
  pdfDocument: unknown;
  renderingQueue: { renderView: (view: PDFPageView) => boolean };
  getCachedPageViews: () => Iterable<PDFPageView>;
  update: () => void;
};

export function drawOneWhileScrolling(container: HTMLElement, pdfViewer: PDFViewer, signal: AbortSignal) {
  const viewer = pdfViewer as unknown as GuardedViewer;
  const queue = viewer.renderingQueue;
  const renderView = queue.renderView.bind(queue);
  let timer = 0;
  let held = false;

  const rest = () => {
    timer = 0;
    if (held && viewer.pdfDocument) {
      releaseDrawingData(pdfViewer, container);
      viewer.update();
    }
    held = false;
  };

  queue.renderView = (view) => {
    const starting = view.renderingState === RenderingStates.INITIAL;
    if (timer && starting && [...viewer.getCachedPageViews()].some((other) => other.renderingState === RenderingStates.RUNNING)) {
      held = true;
      return true;
    }
    return renderView(view);
  };
  container.addEventListener("scroll", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(rest, SCROLL_REST_MS);
  }, { passive: true, signal });
  signal.addEventListener("abort", () => {
    window.clearTimeout(timer);
    timer = 0;
  }, { once: true });
}
