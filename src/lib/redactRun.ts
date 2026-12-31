import { AnnotationMode, type PDFDocumentProxy, type PDFPageProxy } from "pdfjs-dist";
import { renderScale } from "./imageExport";
import { coverPdfOffThread, redactPdfOffThread } from "./pageEditWorker";
import { pageGlyphs } from "./pageGlyphs";
import { assetsUrl, loadPdf } from "./pdfjs";
import { findPageText } from "./pdfText";
import type { Box } from "./redactGeometry";
import type { PagePicture, RedactCover, RedactLook, RedactMark, RedactReport } from "./redactPlan";
import { glyphsUnder, phrasesUnder } from "./redactSearch";
import { hasSharpEdges, ringColors, type Frame } from "./redactPixels";
import { foldedText } from "./textFold";

export type RedactOutcome = { bytes: Uint8Array; report: RedactReport; pictured: number[]; alsoOn: number[] };

type Request = {
  bytes: Uint8Array;
  password: string | undefined;
  marks: RedactMark[];
  look: RedactLook;
  askPicture: (pages: Array<{ page: number; reason: string }>) => Promise<boolean>;
};

const PICTURE_DPI = 200;
const CHECK_DPI = 144;
const PICTURE_QUALITY = 0.88;
const INSET = 1.5;
const NOT_CLEAN = "something under the box can't be taken out on its own";

const open = (bytes: Uint8Array, password?: string) => {
  let asked = false;
  return loadPdf(bytes.slice(), async () => {
    const answer = asked ? null : (password ?? null);
    asked = true;
    return answer;
  });
};

const cleared = <Value>(canvas: HTMLCanvasElement, value: Value) => {
  canvas.width = 0;
  canvas.height = 0;
  return value;
};

async function drawn(page: PDFPageProxy, dpi: number, annotationMode: number, rotation = page.rotate) {
  const natural = page.getViewport({ scale: 1, rotation });
  const viewport = page.getViewport({ scale: renderScale(natural.width, natural.height, dpi), rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  await page.render({ canvas, viewport, intent: "print", annotationMode }).promise;
  const frameOf = ({ left, bottom, right, top }: Box): Frame => {
    const [[x1, y1], [x2, y2]] = [viewport.convertToViewportPoint(left, bottom), viewport.convertToViewportPoint(right, top)];
    return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
  };
  return { canvas, frameOf, scale: viewport.scale };
}

async function pictureOf(doc: PDFDocumentProxy, index: number, boxes: Box[]): Promise<PagePicture> {
  const page = await doc.getPage(index + 1);
  const { canvas, frameOf } = await drawn(page, PICTURE_DPI, AnnotationMode.DISABLE, 0);
  const context = canvas.getContext("2d")!;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = "white";
  for (const box of boxes) {
    const frame = frameOf(box);
    const [left, top] = [Math.floor(frame.left), Math.floor(frame.top)];
    context.fillRect(left, top, Math.ceil(frame.right) - left, Math.ceil(frame.bottom) - top);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", PICTURE_QUALITY));
  page.cleanup();
  if (blob?.type !== "image/jpeg") {
    throw new Error("The page couldn't be turned into a picture.");
  }
  return cleared(canvas, { page: index, jpeg: new Uint8Array(await blob.arrayBuffer()) });
}

async function checkPage(doc: PDFDocumentProxy, index: number, boxes: Box[]) {
  const page = await doc.getPage(index + 1);
  const glyphs = await pageGlyphs(page);
  const { canvas, frameOf, scale } = await drawn(page, CHECK_DPI, AnnotationMode.ENABLE);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  page.cleanup();
  const frames = boxes.map(frameOf);
  const clean = boxes.every((box) => !glyphsUnder(glyphs, box).length) && frames.every((frame) => !hasSharpEdges(pixels, frame, INSET * scale));
  return cleared(canvas, { clean, tints: frames.map((frame) => ringColors(pixels, frame)) });
}

async function pagesMentioning(doc: PDFDocumentProxy, phrases: string[]) {
  const wanted = phrases.map(foldedText).filter(Boolean);
  const pages: number[] = [];
  for (let index = 0; wanted.length && index < doc.numPages; index++) {
    const { items } = await findPageText(doc, index);
    const text = foldedText(items.map(({ str, hasEOL }) => str + (hasEOL ? " " : "")).join(""));
    if (wanted.some((phrase) => text.includes(phrase))) {
      pages.push(index);
    }
  }
  return pages;
}

export async function runRedaction({ bytes, password, marks, look, askPicture }: Request): Promise<RedactOutcome | null> {
  const boxesByPage = new Map<number, Box[]>();
  marks.forEach(({ page, box }) => boxesByPage.set(page, [...(boxesByPage.get(page) ?? []), box]));
  const pictures: PagePicture[] = [];
  const before = await open(bytes, password);
  try {
    const phrases = new Set<string>();
    for (const [index, boxes] of boxesByPage) {
      phrasesUnder(await pageGlyphs(await before.getPage(index + 1)), boxes).forEach((phrase) => phrases.add(phrase));
    }
    const pictureInstead = async (pages: Array<{ page: number; reason: string }>) => {
      if (pages.some(({ page }) => pictures.some((picture) => picture.page === page))) {
        throw new Error("Clumsy couldn't confirm that everything under the boxes is gone, so nothing was changed.");
      }
      if (!(await askPicture(pages))) {
        return false;
      }
      for (const { page } of pages) {
        pictures.push(await pictureOf(before, page, boxesByPage.get(page)!));
      }
      return true;
    };
    for (;;) {
      const { bytes: bare, report } = await redactPdfOffThread(bytes.slice(), marks, pictures.map(({ page, jpeg }) => ({ page, jpeg: jpeg.slice() })), [...phrases], `${assetsUrl}wasm/`, password);
      if (report.unreadable.length) {
        if (!(await pictureInstead(report.unreadable))) {
          return null;
        }
        continue;
      }
      const after = await open(bare);
      try {
        const covers: RedactCover[] = [];
        const dirty: number[] = [];
        for (const [page, boxes] of boxesByPage) {
          const { clean, tints } = await checkPage(after, page, boxes);
          if (!clean) {
            dirty.push(page);
          }
          boxes.forEach((box, index) => covers.push({ page, box, look, tints: tints[index] }));
        }
        if (dirty.length) {
          if (!(await pictureInstead(dirty.map((page) => ({ page, reason: NOT_CLEAN }))))) {
            return null;
          }
          continue;
        }
        const alsoOn = await pagesMentioning(after, [...phrases]);
        return { bytes: await coverPdfOffThread(bare, covers), report, pictured: pictures.map(({ page }) => page), alsoOn };
      } finally {
        await after.loadingTask.destroy();
      }
    }
  } finally {
    await before.loadingTask.destroy();
  }
}
