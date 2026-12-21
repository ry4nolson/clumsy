import { useEffect, useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { drawSlide } from "../lib/slideDraw";

type SlideCanvasProps = { doc: PDFDocumentProxy; index: number; lazy?: boolean };

let line: Promise<unknown> = Promise.resolve();

function inTurn<T>(work: () => Promise<T>) {
  const next = line.then(work, work);
  line = next.catch(() => undefined);
  return next;
}

export function SlideCanvas({ doc, index, lazy = false }: SlideCanvasProps) {
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = holder.current;
    if (!element) {
      return;
    }
    let controller: AbortController | null = null;
    let timer = 0;
    let drawnFor = "";
    const draw = () => {
      const box = { width: element.clientWidth, height: element.clientHeight };
      const key = `${box.width}x${box.height}`;
      if (!box.width || !box.height || key === drawnFor) {
        return;
      }
      drawnFor = key;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      inTurn(() => (current.signal.aborted ? Promise.reject(new Error("cancelled")) : drawSlide(doc, index, box, window.devicePixelRatio || 1, current.signal, false))).then(
        (slide) => {
          if (current.signal.aborted) {
            slide.canvas.width = 0;
            return;
          }
          element.querySelectorAll("canvas").forEach((old) => (old.width = 0));
          element.replaceChildren(slide.canvas);
        },
        () => {
          if (!current.signal.aborted) {
            drawnFor = "";
          }
        },
      );
    };
    const resized = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(draw, drawnFor ? 150 : 0);
    });
    const seen = lazy
      ? new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            seen?.disconnect();
            resized.observe(element);
          }
        })
      : null;
    if (seen) {
      seen.observe(element);
    } else {
      resized.observe(element);
    }
    return () => {
      seen?.disconnect();
      resized.disconnect();
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [doc, index, lazy]);

  useEffect(() => {
    const element = holder.current;
    return () => element?.querySelectorAll("canvas").forEach((old) => (old.width = 0));
  }, []);

  return <div ref={holder} className="slide-canvas" />;
}
