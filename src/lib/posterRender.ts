import { AnnotationMode, type PDFDocumentProxy } from "pdfjs-dist";
import { inkGrid, type InkGrid, type Size } from "./posterPlan";

const LONG_SIDE = 1800;

export async function pageSizes(doc: PDFDocumentProxy, pages: number[]): Promise<Size[]> {
  return Promise.all(
    pages.map(async (page) => {
      const { width, height } = (await doc.getPage(page + 1)).getViewport({ scale: 1 });
      return { width, height };
    }),
  );
}

export async function renderPosterPage(doc: PDFDocumentProxy, pageIndex: number, canvas: HTMLCanvasElement): Promise<InkGrid | null> {
  const page = await doc.getPage(pageIndex + 1);
  try {
    const natural = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(natural.width, natural.height) });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    await page.render({ canvas, viewport, intent: "print", annotationMode: AnnotationMode.ENABLE }).promise;
    const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);
    return pixels ? inkGrid(pixels.data, canvas.width, canvas.height) : null;
  } finally {
    page.cleanup();
  }
}

export function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}
