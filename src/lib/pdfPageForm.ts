import { PDFArray, PDFContentStream, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObjectCopier, PDFRawStream, PDFRef, type PDFObject } from "@cantoo/pdf-lib";
import { pageView, type PageBox, type PageView } from "./alignment";
import { flattenPageTree, userUnitOf } from "./pdfStructure";
import { streamBytes } from "./streamBytes";

const key = PDFName.of;
const LETTER: PageBox = { left: 0, bottom: 0, right: 612, top: 792 };

export type PageSource = { doc: PDFDocument; refs: PDFRef[]; copier: PDFObjectCopier; forms: Map<number, EmbeddedPage | null>; strict: boolean };

export type EmbeddedPage = { form: PDFRef; view: PageView; unit: number };

const number = (value: number) => (Math.abs(value) < 1e-9 ? "0" : String(Number(value.toFixed(6))));

export const numbers = (values: number[]) => values.map(number).join(" ");

function boxOf(page: PDFDict, name: string): PageBox | null {
  const box = page.lookup(key(name));
  if (!(box instanceof PDFArray) || box.size() !== 4) {
    return null;
  }
  const values = [0, 1, 2, 3].map((index) => box.lookup(index));
  if (!values.every((value): value is PDFNumber => value instanceof PDFNumber && Number.isFinite(value.asNumber()))) {
    return null;
  }
  const [x0, y0, x1, y1] = values.map((value) => value.asNumber());
  const found = { left: Math.min(x0, x1), bottom: Math.min(y0, y1), right: Math.max(x0, x1), top: Math.max(y0, y1) };
  return found.right - found.left >= 1 && found.top - found.bottom >= 1 ? found : null;
}

export function visibleBox(page: PDFDict): PageBox {
  const media = boxOf(page, "MediaBox") ?? LETTER;
  const crop = boxOf(page, "CropBox");
  if (!crop) {
    return media;
  }
  const clipped = { left: Math.max(media.left, crop.left), bottom: Math.max(media.bottom, crop.bottom), right: Math.min(media.right, crop.right), top: Math.min(media.top, crop.top) };
  return clipped.right - clipped.left >= 1 && clipped.top - clipped.bottom >= 1 ? clipped : media;
}

function rotationOf(page: PDFDict) {
  const rotate = page.lookup(key("Rotate"));
  return rotate instanceof PDFNumber ? rotate.asNumber() : 0;
}

function decoded(stream: PDFObject | undefined, strict: boolean) {
  try {
    if (stream instanceof PDFRawStream) {
      return streamBytes(stream);
    }
    if (stream instanceof PDFContentStream) {
      return stream.getUnencodedContents();
    }
  } catch (error) {
    if (strict) {
      throw error;
    }
    return new Uint8Array();
  }
  return new Uint8Array();
}

function pageContent(page: PDFDict, strict: boolean) {
  const contents = page.lookup(key("Contents"));
  const streams = contents instanceof PDFArray ? contents.asArray().map((_, index) => contents.lookup(index)) : [contents];
  const parts = streams.map((stream) => decoded(stream, strict));
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0)).fill(10);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length + 1;
  }
  return joined;
}

export function embedPage(target: PDFDocument, side: PageSource, index: number): EmbeddedPage | null {
  if (side.forms.has(index)) {
    return side.forms.get(index) ?? null;
  }
  const ref = side.refs[index];
  const page = ref && side.doc.context.lookup(ref);
  let embedded: EmbeddedPage | null = null;
  if (page instanceof PDFDict) {
    const box = visibleBox(page);
    const resources = page.get(key("Resources"));
    const form = side.doc.context.flateStream(pageContent(page, side.strict), {
      Type: "XObject",
      Subtype: "Form",
      FormType: 1,
      BBox: [box.left, box.bottom, box.right, box.top],
      ...(resources ? { Resources: resources } : {}),
    });
    embedded = { form: target.context.register(side.copier.copy(form)), view: pageView(box, rotationOf(page)), unit: userUnitOf(page) };
  }
  side.forms.set(index, embedded);
  return embedded;
}

export const pageSource = (doc: PDFDocument, target: PDFDocument, strict = false): PageSource => ({
  doc,
  refs: flattenPageTree(doc),
  copier: PDFObjectCopier.for(doc.context, target.context),
  forms: new Map(),
  strict,
});
