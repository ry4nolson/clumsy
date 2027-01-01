import type { PDFPageProxy } from "pdfjs-dist";

const WIDGET = 20;
const KEEP_PREVIEWS = 60;

export type CanvasKind = "preview" | "page" | "editing";
type Rendered = { canvas: HTMLCanvasElement; rotation: number; kind: CanvasKind };
type Registry = { canvases: Map<number, Rendered[]>; previews: Set<HTMLCanvasElement>; complete: Map<number, Promise<CanvasKind[]>>; generation: number };
type AnnotationLook = { annotationType?: number; noRotate?: boolean; hasOwnCanvas?: boolean };

const registries = new WeakMap<object, Registry>();

function registryFor(document: object) {
  let registry = registries.get(document);
  if (!registry) {
    registry = { canvases: new Map(), previews: new Set(), complete: new Map(), generation: 0 };
    registries.set(document, registry);
  }
  return registry;
}

export function publishPageCanvas(document: object, index: number, canvas: HTMLCanvasElement, rotation: number, kind: CanvasKind) {
  const { canvases } = registryFor(document);
  for (const [page, rendered] of canvases) {
    const kept = rendered.filter((entry) => entry.canvas.width && entry.canvas !== canvas);
    if (kept.length) {
      canvases.set(page, kept);
    } else {
      canvases.delete(page);
    }
  }
  canvases.set(index, [...(canvases.get(index) ?? []), { canvas, rotation, kind }]);
}

export function keepPreview(document: object, index: number, canvas: HTMLCanvasElement, rotation: number) {
  const { previews } = registryFor(document);
  previews.add(canvas);
  for (const oldest of previews) {
    if (previews.size <= KEEP_PREVIEWS) {
      break;
    }
    dropPreview(previews, oldest);
  }
  publishPageCanvas(document, index, canvas, rotation, "preview");
}

function dropPreview(previews: Set<HTMLCanvasElement>, canvas: HTMLCanvasElement) {
  previews.delete(canvas);
  canvas.width = 0;
  canvas.height = 0;
}

export function forgetPreviews(document: object) {
  const previews = registries.get(document)?.previews;
  previews?.forEach((canvas) => dropPreview(previews, canvas));
}

export function forgetPageCanvases(document: object) {
  forgetPreviews(document);
  const registry = registryFor(document);
  registry.canvases.clear();
  registry.generation += 1;
}

export function canvasGeneration(document: object) {
  return registryFor(document).generation;
}

export function drawnOnCanvas({ annotationType, noRotate, hasOwnCanvas }: AnnotationLook) {
  return annotationType !== WIDGET && !noRotate && !hasOwnCanvas;
}

export function completeKinds(annotations: AnnotationLook[]): CanvasKind[] {
  if (!annotations.length) {
    return ["preview", "page", "editing"];
  }
  return annotations.every(drawnOnCanvas) ? ["preview", "page"] : ["preview"];
}

function completeKindsOf(document: object, page: PDFPageProxy) {
  const { complete } = registryFor(document);
  const index = page.pageNumber - 1;
  let kinds = complete.get(index);
  if (!kinds) {
    kinds = page.getAnnotations().then(completeKinds);
    kinds.catch(() => complete.delete(index));
    complete.set(index, kinds);
  }
  return kinds;
}

function renderedCanvas(document: object, index: number, rotation: number, width: number, kinds?: CanvasKind[]) {
  let best: HTMLCanvasElement | null = null;
  for (const { canvas, rotation: shown, kind } of registries.get(document)?.canvases.get(index) ?? []) {
    if (shown === rotation && canvas.width >= Math.floor(width) && canvas.height > 0 && (!kinds || kinds.includes(kind)) && (!best || canvas.width < best.width)) {
      best = canvas;
    }
  }
  return best;
}

export function hasPageCanvas(document: object, index: number, rotation: number, width: number) {
  return !!renderedCanvas(document, index, rotation, width);
}

export function drawScaled(source: HTMLCanvasElement, target: HTMLCanvasElement, width: number) {
  const context = target.getContext("2d");
  if (!context) {
    return false;
  }
  target.width = Math.max(1, Math.floor(width));
  target.height = Math.max(1, Math.floor((width * source.height) / source.width));
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, target.width, target.height);
  return true;
}

export async function copyRenderedPage(document: object, page: PDFPageProxy, rotation: number, target: HTMLCanvasElement, width: number, cancelled: () => boolean) {
  const index = page.pageNumber - 1;
  if (!hasPageCanvas(document, index, rotation, width)) {
    return false;
  }
  const kinds: CanvasKind[] = renderedCanvas(document, index, rotation, width, ["preview"]) ? ["preview"] : await completeKindsOf(document, page);
  const source = !cancelled() && renderedCanvas(document, index, rotation, width, kinds);
  return !!source && drawScaled(source, target, width);
}
