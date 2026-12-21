import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { takeTransferBytes } from "../lib/documentWindows";
import { loadPdf } from "../lib/pdfjs";
import { parseProtection } from "../lib/protection";
import { drawSlide, hideNotes, slideOfDest, type DrawnSlide } from "../lib/slideDraw";
import { createSlideCache, fitSlide, type SlideCache } from "../lib/slideRender";
import { linkAt, linkStep } from "../lib/slideshow";
import { onShowMessage, sendToPresenter } from "../lib/slideshowWindows";
import { parseToAudience, toSlidePoint, type ShowStart } from "../lib/slideshowSync";
import { SlideOverview } from "./SlideOverview";
import { SlideshowKeys } from "./SlideshowKeys";

const CURSOR_REST_MS = 2000;
const RESIZE_SETTLE_MS = 150;

async function loadDeck(start: ShowStart) {
  const data = await takeTransferBytes(start.transferId);
  const protection = start.passwordId ? parseProtection(new TextDecoder().decode(await takeTransferBytes(start.passwordId))) : undefined;
  const doc = await loadPdf(data, async (incorrect) => (incorrect ? null : (protection?.password ?? null)));
  await hideNotes(doc);
  return doc;
}

export function SlideshowAudience({ start }: { start: ShowStart }) {
  const [view, setView] = useState(start.view);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const [resting, setResting] = useState(false);
  const [onLink, setOnLink] = useState(false);
  const [failed, setFailed] = useState<number | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const loading = useRef<Promise<PDFDocumentProxy> | null>(null);
  const cache = useRef<{ key: string; doc: PDFDocumentProxy; slides: SlideCache<DrawnSlide> } | null>(null);
  const shown = useRef<DrawnSlide | null>(null);
  const spare = useRef<HTMLCanvasElement | null>(null);
  const tell = (message: Parameters<typeof sendToPresenter>[1]) => void sendToPresenter(start.owner, message);

  useEffect(() => {
    loading.current ??= loadDeck(start);
    let gone = false;
    loading.current.then(
      (loaded) => !gone && setDoc(loaded),
      (error) => tell({ type: "failed", message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    const listening = onShowMessage((payload) => {
      const message = parseToAudience(payload);
      if (message?.type === "view") {
        setView(message.view);
      }
    });
    listening.then(() => tell({ type: "ready" }));
    return () => {
      listening.then((stop) => stop());
    };
  }, []);

  useEffect(() => {
    const element = stage.current;
    if (!element) {
      return;
    }
    let timer = 0;
    let measured = false;
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, measured ? RESIZE_SETTLE_MS : 0);
      measured = true;
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!doc || !box?.width || !box.height) {
      return;
    }
    const key = `${box.width}x${box.height}@${window.devicePixelRatio}`;
    if (cache.current?.key !== key || cache.current.doc !== doc) {
      cache.current?.slides.clear();
      const release = (slide: DrawnSlide) => {
        if (slide.canvas.isConnected) {
          spare.current = slide.canvas;
        } else {
          slide.canvas.width = 0;
        }
      };
      cache.current = { key, doc, slides: createSlideCache((index, signal) => drawSlide(doc, index, box, window.devicePixelRatio || 1, signal), release) };
    }
    const { slides } = cache.current;
    slides.show(view.index, view.count);
    let stale = false;
    slides.whenReady(view.index).then((slide) => {
      if (stale || !holder.current) {
        return;
      }
      setFailed(slide ? null : view.index);
      if (!slide) {
        holder.current.replaceChildren();
        shown.current = null;
        return;
      }
      holder.current.replaceChildren(slide.canvas);
      shown.current = slide;
      if (spare.current && spare.current !== slide.canvas) {
        spare.current.width = 0;
      }
      spare.current = null;
    });
    return () => {
      stale = true;
    };
  }, [doc, box, view.index, view.count]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) {
        return;
      }
      if (!event.metaKey && !event.ctrlKey) {
        event.preventDefault();
      }
      tell({ type: "key", key: { key: event.key, shift: event.shiftKey, meta: event.metaKey, ctrl: event.ctrlKey, alt: event.altKey } });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    let timer = window.setTimeout(() => setResting(true), CURSOR_REST_MS);
    const moved = () => {
      setResting(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setResting(true), CURSOR_REST_MS);
    };
    window.addEventListener("mousemove", moved);
    return () => {
      window.removeEventListener("mousemove", moved);
      window.clearTimeout(timer);
    };
  }, []);

  const linkUnder = (event: { clientX: number; clientY: number }) => {
    const slide = shown.current;
    const element = stage.current;
    if (!slide || !element || slide.index !== view.index) {
      return null;
    }
    const bounds = element.getBoundingClientRect();
    const fit = fitSlide({ width: slide.canvas.width, height: slide.canvas.height }, { width: bounds.width, height: bounds.height });
    return fit ? linkAt(slide.links, toSlidePoint({ x: event.clientX - bounds.left, y: event.clientY - bounds.top }, fit)) : null;
  };

  const overlaid = view.blank !== null || view.help || view.overview !== null;

  const clicked = async (event: React.MouseEvent) => {
    if (event.button !== 0) {
      return;
    }
    if (view.blank) {
      tell({ type: "action", action: { type: "unblank" } });
      return;
    }
    if (view.help || view.overview !== null) {
      tell({ type: "action", action: { type: "dismiss" } });
      return;
    }
    const link = linkUnder(event);
    if (!link) {
      tell({ type: "action", action: { type: "next" } });
      return;
    }
    const step = linkStep(link.action);
    if (link.url) {
      tell({ type: "link", url: link.url });
    } else if (step?.type === "next") {
      tell({ type: "action", action: { type: "next" } });
    } else if (step) {
      const index = step.type === "previous" ? view.index - 1 : step.type === "first" ? 0 : view.count - 1;
      tell({ type: "action", action: { type: "goTo", index: Math.max(0, index) } });
    } else if (doc && link.dest) {
      const index = await slideOfDest(doc, link.dest);
      if (index !== null) {
        tell({ type: "action", action: { type: "goTo", index } });
      }
    }
  };

  const ownOverlays = !view.presenter;

  return (
    <div
      className={`slideshow-audience${resting && !overlaid ? " resting" : ""}${onLink && !overlaid ? " on-link" : ""}`}
      onClick={clicked}
      onMouseMove={(event) => setOnLink(!!linkUnder(event))}
    >
      <div ref={stage} className="slideshow-stage">
        <div ref={holder} className="slideshow-slide" />
      </div>
      {ownOverlays && view.overview !== null && doc && (
        <SlideOverview doc={doc} count={view.count} current={view.index} selected={view.overview} labels={null} onPick={(index) => tell({ type: "action", action: { type: "goTo", index } })} />
      )}
      {failed === view.index && <div className="slideshow-entry">This slide couldn't be drawn.</div>}
      {view.blank && <div className={`slideshow-blank ${view.blank}`} />}
      {ownOverlays && view.entry && <div className="slideshow-entry">Go to {view.entry}</div>}
      {ownOverlays && view.help && <SlideshowKeys />}
    </div>
  );
}
