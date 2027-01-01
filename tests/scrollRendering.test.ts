import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PDFPageView, PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import { releaseDrawingData } from "../src/lib/drawingData";
import { drawOneWhileScrolling } from "../src/lib/scrollRendering";

vi.mock("pdfjs-dist/web/pdf_viewer.mjs", () => ({ RenderingStates: { INITIAL: 0, RUNNING: 1, PAUSED: 2, FINISHED: 3 } }));
vi.mock("../src/lib/drawingData", () => ({ releaseDrawingData: vi.fn() }));

const page = (renderingState: number) => ({ renderingState }) as PDFPageView;

function setUp(cached: PDFPageView[]) {
  const renderView = vi.fn((_view: PDFPageView) => true);
  const viewer = { pdfDocument: {}, renderingQueue: { renderView }, getCachedPageViews: () => cached, update: vi.fn() };
  const container = new EventTarget();
  const controller = new AbortController();
  drawOneWhileScrolling(container as HTMLElement, viewer as unknown as PDFViewer, controller.signal);
  return { renderView, viewer, controller, scroll: () => container.dispatchEvent(new Event("scroll")) };
}

describe("drawOneWhileScrolling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.mocked(releaseDrawingData).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("holds new pages while one is drawing, then catches up once the scroll rests", () => {
    const { renderView, viewer, scroll } = setUp([page(1)]);
    scroll();
    expect(viewer.renderingQueue.renderView(page(0))).toBe(true);
    expect(renderView).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(releaseDrawingData).toHaveBeenCalledOnce();
    expect(viewer.update).toHaveBeenCalledOnce();
    viewer.renderingQueue.renderView(page(0));
    expect(renderView).toHaveBeenCalledOnce();
  });

  it("draws during a scroll when nothing else is drawing", () => {
    const { renderView, viewer, scroll } = setUp([page(3)]);
    scroll();
    viewer.renderingQueue.renderView(page(0));
    expect(renderView).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(100);
    expect(viewer.update).not.toHaveBeenCalled();
  });

  it("still resumes a half-drawn page during a scroll", () => {
    const { renderView, viewer, scroll } = setUp([page(1)]);
    scroll();
    viewer.renderingQueue.renderView(page(2));
    expect(renderView).toHaveBeenCalledOnce();
  });

  it("stops holding once it's torn down", () => {
    const { renderView, viewer, controller, scroll } = setUp([page(1)]);
    scroll();
    controller.abort();
    viewer.renderingQueue.renderView(page(0));
    expect(renderView).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(100);
    expect(viewer.update).not.toHaveBeenCalled();
  });
});
