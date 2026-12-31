import { AnnotationMode, type PDFDocumentProxy } from "pdfjs-dist";
import { coverPdfOffThread, redactPdfOffThread } from "./pageEditWorker";
import { pageGlyphs } from "./pageGlyphs";
import { assetsUrl, loadPdf } from "./pdfjs";
import { findPageText } from "./pdfText";
import type { Box } from "./redactGeometry";
import type { PagePicture, RedactCover, RedactLook, RedactMark, RedactReport } from "./redactPlan";
import { glyphsUnder, phrasesUnder } from "./redactSearch";
import { hasSharpEdges, ringColors, RING } from "./redactPixels";
import { drawPage, shifted } from "./redactRender";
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

async function pictureOf(doc: PDFDocumentProxy, index: number, boxes: Box[]): Promise<PagePicture> {
  const page = await doc.getPage(index + 1);
  const { canvas, frameOf, release } = await drawPage(page, { dpi: PICTURE_DPI, annotationMode: AnnotationMode.DISABLE, rotation: 0 });
  const context = canvas.getContext("2d")!;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = "white";
  for (const box of boxes) {
    const frame = frameOf(box);
    const [left, top] = [Math.floor(frame.left), Math.floor(frame.top)];
    context.fillRect(left, top, Math.ceil(frame.right) - left, Math.ceil(frame.bottom) - top);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", PICTURE_QUALITY));
  release();
  if (blob?.type !== "image/jpeg") {
    throw new Error("The page couldn't be turned into a picture.");
  }
  return { page: index, jpeg: new Uint8Array(await blob.arrayBuffer()) };
}

async function checkPage(doc: PDFDocumentProxy, index: number, boxes: Box[]) {
  const page = await doc.getPage(index + 1);
  const glyphs = await pageGlyphs(page);
  const { frameOf, scale, pixelsAround, release } = await drawPage(page, { dpi: CHECK_DPI, annotationMode: AnnotationMode.ENABLE }, { boxes, margin: RING });
  const seen = boxes.map((box) => {
    const frame = frameOf(box);
    const { pixels, x, y } = pixelsAround(frame, RING + 1);
    const own = shifted(frame, -x, -y);
    return { sharp: hasSharpEdges(pixels, own, INSET * scale), tints: ringColors(pixels, own) };
  });
  release();
  const clean = boxes.every((box) => !glyphsUnder(glyphs, box).length) && !seen.some(({ sharp }) => sharp);
  return { clean, tints: seen.map(({ tints }) => tints) };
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
      const page = await before.getPage(index + 1);
      phrasesUnder(await pageGlyphs(page), boxes).forEach((phrase) => phrases.add(phrase));
      page.cleanup();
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
