import { AnnotationEditorType } from "pdfjs-dist";
import { RenderingStates, type PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";

type Box = { top: number; bottom: number; left: number; right: number };
export type DrawnView = { div: { getBoundingClientRect: () => Box }; renderingState: number; pdfPage: { cleanup: () => unknown } | null; destroy: () => void };
type DrawnViewer = { annotationEditorMode: number; getCachedPageViews: () => Iterable<DrawnView> };

function isNear(box: Box, area: Box) {
  const height = area.bottom - area.top;
  const width = area.right - area.left;
  return box.bottom > area.top - height && box.top < area.bottom + height && box.right > area.left - width && box.left < area.right + width;
}

export function releaseDrawingData(pdfViewer: PDFViewer, container: { getBoundingClientRect: () => Box }) {
  const viewer = pdfViewer as unknown as DrawnViewer;
  const area = container.getBoundingClientRect();
  const editing = viewer.annotationEditorMode > AnnotationEditorType.NONE;
  for (const view of viewer.getCachedPageViews()) {
    if (isNear(view.div.getBoundingClientRect(), area)) {
      continue;
    }
    if (view.renderingState === RenderingStates.PAUSED || view.renderingState === RenderingStates.RUNNING) {
      if (!editing) {
        view.destroy();
      }
    } else if (view.renderingState === RenderingStates.FINISHED) {
      view.pdfPage?.cleanup();
    }
  }
}
