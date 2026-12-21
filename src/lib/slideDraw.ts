import { AnnotationMode, type PDFDocumentProxy, type PDFPageProxy } from "pdfjs-dist";
import { hideAnnotations } from "./hiddenAnnotations";
import { fitSlide, type Fit, type Size } from "./slideRender";
import type { SlideLink } from "./slideshow";

export type DrawnSlide = { index: number; canvas: HTMLCanvasElement; fit: Fit; links: SlideLink[] };

const TEXT_ANNOTATION = 1;
const LINK_ANNOTATION = 2;

type Annotation = { id: string; annotationType: number; rect: number[]; url?: string; dest?: unknown; action?: string; pageIndex?: number };

export async function textAnnotations(doc: PDFDocumentProxy) {
  return ((await doc.getAnnotationsByType(new Set([TEXT_ANNOTATION]), new Set()).catch(() => null)) ?? []) as Annotation[];
}

export async function hideNotes(doc: PDFDocumentProxy) {
  const notes = await textAnnotations(doc);
  hideAnnotations(doc, new Set(notes.map((note) => note.id)));
  return notes;
}

async function linksOn(page: PDFPageProxy): Promise<SlideLink[]> {
  const viewport = page.getViewport({ scale: 1 });
  const annotations = (await page.getAnnotations().catch(() => [])) as Annotation[];
  return annotations
    .filter((annotation) => annotation.annotationType === LINK_ANNOTATION && (annotation.url || annotation.dest || annotation.action))
    .map((annotation) => {
      const [x0, y0] = viewport.convertToViewportPoint(annotation.rect[0], annotation.rect[1]) as number[];
      const [x1, y1] = viewport.convertToViewportPoint(annotation.rect[2], annotation.rect[3]) as number[];
      const rect: SlideLink["rect"] = [Math.min(x0, x1) / viewport.width, Math.min(y0, y1) / viewport.height, Math.max(x0, x1) / viewport.width, Math.max(y0, y1) / viewport.height];
      return { rect, url: annotation.url, dest: annotation.dest, action: annotation.action };
    });
}

export async function drawSlide(doc: PDFDocumentProxy, index: number, box: Size, ratio: number, signal: AbortSignal, withLinks = true): Promise<DrawnSlide> {
  const page = await doc.getPage(index + 1);
  signal.throwIfAborted();
  const base = page.getViewport({ scale: 1 });
  const fit = fitSlide({ width: base.width, height: base.height }, box, ratio);
  if (!fit) {
    throw new Error("There's no room to draw the slide.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = fit.pixelWidth;
  canvas.height = fit.pixelHeight;
  const task = page.render({ canvas, viewport: page.getViewport({ scale: fit.scale }), annotationMode: AnnotationMode.ENABLE });
  const cancel = () => task.cancel();
  signal.addEventListener("abort", cancel);
  try {
    await task.promise;
    canvas.getContext("2d")?.getImageData(0, 0, 1, 1);
    const links = withLinks ? await linksOn(page) : [];
    signal.throwIfAborted();
    return { index, canvas, fit, links };
  } catch (error) {
    canvas.width = 0;
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    page.cleanup();
  }
}

export async function slideOfDest(doc: PDFDocumentProxy, dest: unknown): Promise<number | null> {
  const explicit = typeof dest === "string" ? await doc.getDestination(dest).catch(() => null) : dest;
  const target = Array.isArray(explicit) ? explicit[0] : null;
  if (Number.isInteger(target)) {
    return target as number;
  }
  return target && typeof target === "object" ? doc.getPageIndex(target as Parameters<PDFDocumentProxy["getPageIndex"]>[0]).catch(() => null) : null;
}

export async function firstSlideSize(doc: PDFDocumentProxy): Promise<Size> {
  const viewport = (await doc.getPage(1)).getViewport({ scale: 1 });
  return { width: viewport.width, height: viewport.height };
}
