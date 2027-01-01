import { useEffect, useState, type RefObject } from "react";
import { RenderingStates, type EventBus, type PDFPageView, type PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import { releaseDrawingData } from "../lib/drawingData";
import { drawOneWhileScrolling } from "../lib/scrollRendering";

const SETTLE_MS = 150;
const FIRST_PAGE_MS = 3000;

type BusyParts = { eventBus: EventBus; viewer: PDFViewer };

export function useViewerBusy(partsRef: RefObject<BusyParts | null>, containerRef: RefObject<HTMLElement | null>) {
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    const container = containerRef.current;
    const parts = partsRef.current;
    if (!container || !parts) {
      return;
    }
    const { eventBus, viewer } = parts;
    const controller = new AbortController();
    const { signal } = controller;
    drawOneWhileScrolling(container, viewer, signal);
    const drawing = new Set<PDFPageView>();
    let timer = 0;
    let firstPageBy = 0;

    const settle = () => {
      const firstPageIn = firstPageBy - performance.now();
      if (firstPageIn > 0) {
        timer = window.setTimeout(settle, firstPageIn);
        return;
      }
      if ([...drawing].some((view) => view.renderingState === RenderingStates.RUNNING)) {
        timer = window.setTimeout(settle, SETTLE_MS);
        return;
      }
      drawing.clear();
      if (partsRef.current) {
        releaseDrawingData(partsRef.current.viewer, container);
      }
      setBusy(false);
    };
    const wait = () => {
      setBusy(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, SETTLE_MS);
    };

    eventBus.on("pagesdestroy", () => {
      drawing.clear();
      setBusy(true);
      window.clearTimeout(timer);
    }, { signal });
    eventBus.on("pagesinit", () => {
      firstPageBy = performance.now() + FIRST_PAGE_MS;
      wait();
    }, { signal });
    eventBus.on("pagerender", ({ source }: { source: PDFPageView }) => {
      firstPageBy = 0;
      drawing.add(source);
      wait();
    }, { signal });
    eventBus.on("pagerendered", wait, { signal });
    container.addEventListener("scroll", wait, { passive: true, signal });

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [partsRef, containerRef]);

  return busy;
}
