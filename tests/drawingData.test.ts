import { describe, expect, it, vi } from "vitest";
import type { PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import { releaseDrawingData } from "../src/lib/drawingData";

vi.mock("pdfjs-dist", () => ({ AnnotationEditorType: { NONE: 0 } }));
vi.mock("pdfjs-dist/web/pdf_viewer.mjs", () => ({ RenderingStates: { INITIAL: 0, RUNNING: 1, PAUSED: 2, FINISHED: 3 } }));

const boxAt = (top: number) => ({ getBoundingClientRect: () => ({ top, bottom: top + 800, left: 0, right: 1000 }) });
const viewAt = (top: number, renderingState: number) => ({ div: boxAt(top), renderingState, pdfPage: { cleanup: vi.fn() }, destroy: vi.fn() });

function release(views: ReturnType<typeof viewAt>[], annotationEditorMode = 0) {
  releaseDrawingData({ annotationEditorMode, getCachedPageViews: () => views } as unknown as PDFViewer, boxAt(0));
}

describe("releaseDrawingData", () => {
  it("drops half-drawn pages far from the view", () => {
    const far = viewAt(4000, 2);
    release([far]);
    expect(far.destroy).toHaveBeenCalledOnce();
  });

  it("stops a page far from the view that is still drawing", () => {
    const far = viewAt(4000, 1);
    release([far]);
    expect(far.destroy).toHaveBeenCalledOnce();
  });

  it("keeps a finished page's canvas but frees its drawing data", () => {
    const far = viewAt(-4000, 3);
    release([far]);
    expect(far.destroy).not.toHaveBeenCalled();
    expect(far.pdfPage.cleanup).toHaveBeenCalledOnce();
  });

  it("leaves pages in view and the next one alone", () => {
    const near = [viewAt(0, 3), viewAt(900, 2), viewAt(900, 3)];
    release(near);
    for (const view of near) {
      expect(view.destroy).not.toHaveBeenCalled();
      expect(view.pdfPage.cleanup).not.toHaveBeenCalled();
    }
  });

  it("leaves half-drawn and running pages alone while an editing tool is on", () => {
    const paused = viewAt(4000, 2);
    const running = viewAt(4000, 1);
    release([paused, running], 3);
    expect(paused.destroy).not.toHaveBeenCalled();
    expect(running.destroy).not.toHaveBeenCalled();
    expect(running.pdfPage.cleanup).not.toHaveBeenCalled();
  });
});
