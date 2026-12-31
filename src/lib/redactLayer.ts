import type { PDFDocumentProxy } from "pdfjs-dist";
import type { RedactMark } from "./redactPlan";
import { PAGE_RENDERED } from "./scanHints";

export type PendingMark = RedactMark & { id: string };

type Hooks = { onDraw: (mark: RedactMark) => void; onRemove: (id: string) => void };

const SMALLEST = 4;

const percent = (value: number) => `${(value * 100).toFixed(3)}%`;

export function attachRedactLayer(container: HTMLElement, doc: PDFDocumentProxy, rotation: number, { onDraw, onRemove }: Hooks) {
  let marks: PendingMark[] = [];
  let detached = false;

  const viewportOf = async (index: number) => {
    const page = await doc.getPage(index + 1);
    return page.getViewport({ scale: 1, rotation: page.rotate + rotation });
  };

  const removeButton = (id: string, page: number) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "redact-mark-remove";
    button.textContent = "×";
    button.title = "Remove this box";
    button.setAttribute("aria-label", `Remove the box on page ${page + 1}`);
    button.addEventListener("click", () => onRemove(id));
    return button;
  };

  const startDrawing = (layer: HTMLElement, index: number, event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary || (event.target as HTMLElement).closest(".redact-mark-remove")) {
      return;
    }
    event.preventDefault();
    const bounds = layer.getBoundingClientRect();
    const spot = ({ clientX, clientY }: PointerEvent) => [Math.min(Math.max(clientX - bounds.left, 0), bounds.width), Math.min(Math.max(clientY - bounds.top, 0), bounds.height)];
    const [startX, startY] = spot(event);
    const draft = document.createElement("div");
    draft.className = "redact-mark draft";
    layer.append(draft);
    let frame = { left: startX, top: startY, width: 0, height: 0 };
    const stopping = new AbortController();
    const finish = (keep: boolean) => {
      stopping.abort();
      draft.remove();
      if (keep && frame.width >= SMALLEST && frame.height >= SMALLEST) {
        void viewportOf(index).then((viewport) => {
          const at = (x: number, y: number) => viewport.convertToPdfPoint((x / bounds.width) * viewport.width, (y / bounds.height) * viewport.height);
          const [[x1, y1], [x2, y2]] = [at(frame.left, frame.top), at(frame.left + frame.width, frame.top + frame.height)];
          onDraw({ page: index, box: { left: Math.min(x1, x2), bottom: Math.min(y1, y2), right: Math.max(x1, x2), top: Math.max(y1, y2) } });
        });
      }
    };
    const options = { signal: stopping.signal };
    window.addEventListener(
      "pointermove",
      (moved) => {
        if (moved.pointerId === event.pointerId) {
          const [x, y] = spot(moved);
          frame = { left: Math.min(x, startX), top: Math.min(y, startY), width: Math.abs(x - startX), height: Math.abs(y - startY) };
          Object.assign(draft.style, { left: `${frame.left}px`, top: `${frame.top}px`, width: `${frame.width}px`, height: `${frame.height}px` });
        }
      },
      options,
    );
    window.addEventListener("pointerup", (ended) => ended.pointerId === event.pointerId && finish(true), options);
    window.addEventListener("pointercancel", (ended) => ended.pointerId === event.pointerId && finish(false), options);
    window.addEventListener("pointerdown", (another) => another.pointerId !== event.pointerId && finish(false), { ...options, capture: true });
    window.addEventListener(
      "keydown",
      (key) => {
        if (key.key === "Escape") {
          key.preventDefault();
          key.stopPropagation();
          finish(false);
        }
      },
      { ...options, capture: true },
    );
  };

  const paint = async (page: HTMLElement) => {
    const index = Number(page.dataset.pageNumber) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= doc.numPages) {
      return;
    }
    const viewport = await viewportOf(index).catch(() => null);
    if (!viewport || detached || !page.isConnected) {
      return;
    }
    let layer = page.querySelector<HTMLElement>(":scope > .redact-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "redact-layer";
      const added = layer;
      layer.addEventListener("pointerdown", (event) => startDrawing(added, index, event));
      page.append(layer);
    }
    const shown = marks
      .filter((mark) => mark.page === index)
      .map(({ id, box: { left, bottom, right, top } }: PendingMark) => {
        const [[x1, y1], [x2, y2]] = [viewport.convertToViewportPoint(left, bottom), viewport.convertToViewportPoint(right, top)];
        const element = document.createElement("div");
        element.className = "redact-mark";
        Object.assign(element.style, { left: percent(Math.min(x1, x2) / viewport.width), top: percent(Math.min(y1, y2) / viewport.height), width: percent(Math.abs(x2 - x1) / viewport.width), height: percent(Math.abs(y2 - y1) / viewport.height) });
        element.append(removeButton(id, index));
        return element;
      });
    layer.replaceChildren(...shown);
  };

  const paintAll = () => container.querySelectorAll<HTMLElement>(".page[data-page-number]").forEach((page) => (page.querySelector(".canvasWrapper") ? void paint(page) : undefined));
  const onRendered = (event: Event) => void paint(event.target as HTMLElement);
  container.addEventListener(PAGE_RENDERED, onRendered);
  container.classList.add("redacting");
  paintAll();

  return {
    show: (next: PendingMark[]) => {
      marks = next;
      paintAll();
    },
    detach: () => {
      detached = true;
      container.removeEventListener(PAGE_RENDERED, onRendered);
      container.classList.remove("redacting");
      container.querySelectorAll(".redact-layer").forEach((layer) => layer.remove());
    },
  };
}
