import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject, type WheelEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { MapMark, MapMarks } from "../hooks/useMapMarks";
import { usePreviewImages } from "../hooks/usePreviewImages";
import { mergeMarks, rotateRect } from "../lib/diffRects";
import { previewRender, type PreviewLayers } from "../lib/imageRestore";
import { copyRenderedPage } from "../lib/pageCanvases";
import { startsCompact } from "../lib/drawer";
import { MAP_MAX_WIDTH, MAP_PADDING, layoutMap, scrollForSlider, sliderFor, visibleRange, type MapArea, type MapRect, type PageBox, type ViewerScroll } from "../lib/documentMap";
import { createRenderQueue, type RenderQueue } from "../lib/renderQueue";

const MIN_SLIDER_HEIGHT = 4;
const KEEP_RENDERED = 10;

type Geometry = { boxes: PageBox[]; height: number };

function sameGeometry(a: Geometry, b: Geometry) {
  return (
    a.height === b.height &&
    a.boxes.length === b.boxes.length &&
    a.boxes.every((box, index) => {
      const other = b.boxes[index];
      return box.top === other.top && box.left === other.left && box.width === other.width && box.height === other.height;
    })
  );
}

function measure(container: HTMLElement): Geometry {
  const box = container.getBoundingClientRect();
  const origin = box.top - container.scrollTop;
  const boxes = Array.from(container.querySelectorAll<HTMLElement>(".pdfViewer .page"), (div) => {
    const rect = div.getBoundingClientRect();
    return { top: rect.top - origin, left: rect.left - box.left + container.scrollLeft, width: rect.width, height: rect.height };
  });
  return { boxes, height: container.scrollHeight };
}

const scrollOf = (container: HTMLElement): ViewerScroll => ({
  scrollTop: container.scrollTop,
  clientHeight: container.clientHeight,
  scrollHeight: container.scrollHeight,
});

type MapPageProps = {
  pdfDocument: PDFDocumentProxy;
  layers: PreviewLayers;
  index: number;
  rotation: number;
  rect: MapRect;
  renderWidth: number;
  visible: boolean;
  paused: boolean;
  restoreImages: boolean;
  selected: boolean;
  marks: MapMark[] | undefined;
  queue: RenderQueue;
};

const MapPage = memo(function MapPage({ pdfDocument, layers, index, rotation, rect, renderWidth, visible, paused, restoreImages, selected, marks, queue }: MapPageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(false);
  const { overlayRef, show } = usePreviewImages(restoreImages);
  const shownMarks = useMemo(
    () => (visible && marks ? mergeMarks(marks.map((mark) => rotateRect(mark, rotation)), rect.width, rect.height) : []),
    [visible, marks, rotation, rect.width, rect.height],
  );

  const layersHash = layers?.hash;
  useEffect(() => {
    drawn.current = false;
  }, [pdfDocument, index, rotation, renderWidth, layersHash]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!visible || paused || !canvas || !renderWidth || drawn.current) {
      return;
    }
    let cancelled = false;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | null = null;
    const remove = queue(index, async () => {
      if (cancelled) {
        return;
      }
      const page = await pdfDocument.getPage(index + 1);
      if (cancelled) {
        return;
      }
      show(null);
      const width = renderWidth * window.devicePixelRatio;
      const turn = (page.rotate + rotation) % 360;
      if (await copyRenderedPage(pdfDocument, page, rotation, canvas, width, () => cancelled)) {
        drawn.current = !cancelled;
        if (!cancelled) {
          show({ page, canvas, rotation: turn });
        }
        return;
      }
      if (cancelled) {
        return;
      }
      const base = page.getViewport({ scale: 1, rotation: turn });
      renderTask = previewRender(page, canvas, page.getViewport({ scale: width / base.width, rotation: turn }), layers);
      try {
        await renderTask.promise;
        drawn.current = !cancelled;
        if (!cancelled) {
          show({ page, canvas, rotation: turn });
        }
      } finally {
        page.cleanup();
      }
    });
    return () => {
      cancelled = true;
      remove();
      renderTask?.cancel();
    };
  }, [visible, paused, pdfDocument, index, rotation, renderWidth, queue, show, layers]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!visible && canvas) {
      canvas.width = 0;
      canvas.height = 0;
      drawn.current = false;
      show(null);
    }
  }, [visible, show]);

  return (
    <div
      className={`document-map-page${selected ? " selected" : ""}`}
      style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
    >
      <canvas ref={canvasRef} />
      <canvas ref={overlayRef} className="image-restore" aria-hidden="true" />
      {shownMarks.map((mark, markIndex) => (
        <span
          key={markIndex}
          className={`document-map-mark ${mark.kind}${mark.current ? " current" : ""}`}
          style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%`, width: `${mark.width * 100}%`, height: `${mark.height * 100}%` }}
        />
      ))}
    </div>
  );
});

type DocumentMapProps = {
  pdfDocument: PDFDocumentProxy;
  layers: PreviewLayers;
  containerRef: RefObject<HTMLDivElement | null>;
  paused: boolean;
  restoreImages: boolean;
  currentPage: number;
  rotation: number;
  selection: number[];
  marks: MapMarks;
  fixedWidth: boolean;
};

export function DocumentMap({ pdfDocument, layers, containerRef, paused, restoreImages, currentPage, rotation, selection, marks, fixedWidth: wrapped }: DocumentMapProps) {
  const fixedWidth = wrapped || startsCompact;
  const mapRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const grabRef = useRef<number | null>(null);
  const [area, setArea] = useState<MapArea>({ width: MAP_MAX_WIDTH, height: 0 });
  const [geometry, setGeometry] = useState<Geometry>({ boxes: [], height: 0 });
  const [range, setRange] = useState({ first: 0, last: -1 });
  const [dragging, setDragging] = useState(false);
  const focus = useRef(currentPage - 1);
  focus.current = currentPage - 1;
  const queue = useMemo(() => pdfDocument && createRenderQueue(() => focus.current), [pdfDocument]);
  const layout = useMemo(() => layoutMap(geometry.boxes, geometry.height, area), [geometry, area]);
  const current = useRef({ layout, area });
  current.current = { layout, area };
  const selected = new Set(selection);
  const fullWidth = Math.max(0, area.width - 2 * MAP_PADDING);
  const pageWidth = layout.width - 2 * MAP_PADDING;
  const isKept = (index: number) => index >= range.first - KEEP_RENDERED && index <= range.last + KEEP_RENDERED;

  const paint = useCallback(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    const slider = sliderRef.current;
    if (!container || !content || !slider) {
      return;
    }
    const { layout, area } = current.current;
    const { offset, top, height } = sliderFor(layout, area.height, scrollOf(container));
    content.style.transform = `translateY(${-offset}px)`;
    slider.style.transform = `translateY(${top}px)`;
    slider.style.height = `${Math.max(height, MIN_SLIDER_HEIGHT)}px`;
    const next = visibleRange(layout, offset, area.height);
    setRange((previous) => (previous.first === next.first && previous.last === next.last ? previous : next));
  }, [containerRef]);

  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const observer = new ResizeObserver(() => {
      const next = { width: MAP_MAX_WIDTH, height: map.clientHeight };
      setArea((previous) => (previous.width === next.width && previous.height === next.height ? previous : next));
    });
    observer.observe(map);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const pages = container?.querySelector(".pdfViewer");
    if (!container || !pages) {
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const next = measure(container);
      setGeometry((previous) => (sameGeometry(previous, next) ? previous : next));
      paint();
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(pages);
    observer.observe(container);
    container.addEventListener("scroll", paint, { passive: true });
    schedule();
    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", paint);
      cancelAnimationFrame(frame);
    };
  }, [containerRef, pdfDocument, paint]);

  useLayoutEffect(paint, [paint, layout, area]);

  const dragTo = (clientY: number) => {
    const container = containerRef.current;
    const map = mapRef.current;
    if (!container || !map || grabRef.current === null) {
      return;
    }
    const { layout, area } = current.current;
    const sliderTop = clientY - map.getBoundingClientRect().top - grabRef.current;
    container.scrollTop = scrollForSlider(layout, area.height, scrollOf(container), sliderTop);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (event.button !== 0 || !container) {
      return;
    }
    event.preventDefault();
    const { layout, area } = current.current;
    const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
    const { top, height } = sliderFor(layout, area.height, scrollOf(container));
    grabRef.current = y >= top && y <= top + Math.max(height, MIN_SLIDER_HEIGHT) ? y - top : height / 2;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    dragTo(event.clientY);
  };

  const endDrag = () => {
    grabRef.current = null;
    setDragging(false);
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey) {
      return;
    }
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (containerRef.current?.clientHeight ?? 0) : 1;
    containerRef.current?.scrollBy({ top: event.deltaY * scale, left: event.deltaX * scale });
  };

  return (
    <div
      ref={mapRef}
      className={`document-map${dragging ? " dragging" : ""}`}
      style={{ width: fixedWidth ? MAP_MAX_WIDTH : layout.width || MAP_MAX_WIDTH }}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={(event) => dragTo(event.clientY)}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onWheel={onWheel}
    >
      <div
        ref={contentRef}
        className="document-map-content"
        style={{ height: layout.height, marginLeft: fixedWidth && layout.width ? (MAP_MAX_WIDTH - layout.width) / 2 : 0 }}
      >
        {layout.pages.map((rect, index) => (
          <MapPage
            key={index}
            pdfDocument={pdfDocument}
            layers={layers}
            index={index}
            rotation={rotation}
            rect={rect}
            renderWidth={pageWidth > 0 ? Math.ceil((fullWidth * rect.width) / pageWidth) : 0}
            visible={isKept(index)}
            paused={paused && isKept(index)}
            restoreImages={restoreImages}
            selected={selected.has(index)}
            marks={marks.get(index)}
            queue={queue}
          />
        ))}
      </div>
      <div ref={sliderRef} className="document-map-slider" />
    </div>
  );
}
