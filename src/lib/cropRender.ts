import { AnnotationMode, type PDFDocumentProxy } from "pdfjs-dist";
import { inkBounds, type CropRect } from "./cropPlan";

const DETECT_MAX_PIXELS = 2400;
const DETECT_MAX_SCALE = 3;

export type PagePreview = { width: number; height: number };

async function renderInto(doc: PDFDocumentProxy, pageIndex: number, canvas: HTMLCanvasElement, scaleFor: (width: number, height: number) => number) {
  const page = await doc.getPage(pageIndex + 1);
  try {
    const natural = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: scaleFor(natural.width, natural.height) });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    await page.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE }).promise;
    return { width: natural.width, height: natural.height };
  } finally {
    page.cleanup();
  }
}

export function renderCropPreview(doc: PDFDocumentProxy, pageIndex: number, canvas: HTMLCanvasElement, box: { width: number; height: number }) {
  const ratio = window.devicePixelRatio || 1;
  return renderInto(doc, pageIndex, canvas, (width, height) => Math.min(box.width / width, box.height / height) * ratio);
}

export async function detectContent(doc: PDFDocumentProxy, pageIndex: number): Promise<CropRect | null> {
  const canvas = document.createElement("canvas");
  try {
    await renderInto(doc, pageIndex, canvas, (width, height) => Math.min(DETECT_MAX_SCALE, DETECT_MAX_PIXELS / Math.max(width, height)));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      return null;
    }
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return inkBounds(data, canvas.width, canvas.height);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
