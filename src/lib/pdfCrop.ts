import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, type PDFDocument, type PDFStream } from "@cantoo/pdf-lib";
import { applyMatrix, type PageBox } from "./alignment";
import type { Matrix } from "./contentPlacements";
import { rescaleMeasure } from "./measurePdf";
import { cropPlan, type CropRect, type PaperSize } from "./cropPlan";
import { visibleBox } from "./pdfPageForm";

const key = PDFName.of;
const POINT_KEYS = ["QuadPoints", "Vertices", "L", "CL"];
const DROPPED_BOXES = ["BleedBox", "TrimBox", "ArtBox"];

const num = (value: number) => +value.toFixed(4);

function numbers(array: PDFArray) {
  const values = array.asArray().map((item) => (item instanceof PDFNumber ? item.asNumber() : NaN));
  return values.every(Number.isFinite) ? values : null;
}

function mappedPoints(values: number[], matrix: Matrix) {
  const out: number[] = [];
  for (let index = 0; index + 1 < values.length; index += 2) {
    const point = applyMatrix(matrix, { x: values[index], y: values[index + 1] });
    out.push(num(point.x), num(point.y));
  }
  return out;
}

function mappedRect(values: number[], matrix: Matrix) {
  const [x0, y0, x1, y1] = mappedPoints(values, matrix);
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

export function transformAnnotation(doc: PDFDocument, annot: PDFDict, matrix: Matrix) {
  const set = (name: string, values: number[]) => annot.set(key(name), doc.context.obj(values));
  const rect = annot.lookupMaybe(key("Rect"), PDFArray);
  const rectValues = rect && numbers(rect);
  if (rectValues?.length === 4) {
    set("Rect", mappedRect(rectValues, matrix));
  }
  for (const name of POINT_KEYS) {
    const array = annot.lookupMaybe(key(name), PDFArray);
    const values = array && numbers(array);
    if (values) {
      set(name, mappedPoints(values, matrix));
    }
  }
  const ink = annot.lookupMaybe(key("InkList"), PDFArray);
  if (ink) {
    const paths = ink.asArray().map((entry) => {
      const path = doc.context.lookup(entry);
      const values = path instanceof PDFArray ? numbers(path) : null;
      return values ? mappedPoints(values, matrix) : entry;
    });
    annot.set(key("InkList"), doc.context.obj(paths));
  }
  const differences = annot.lookupMaybe(key("RD"), PDFArray);
  const insets = differences && numbers(differences);
  if (insets) {
    set("RD", insets.map((value) => num(value * matrix[0])));
  }
  rescaleMeasure(doc.context, annot, matrix[0]);
}

function transformViewports(doc: PDFDocument, page: PDFDict, matrix: Matrix) {
  const viewports = page.lookupMaybe(key("VP"), PDFArray);
  if (!viewports) {
    return;
  }
  const moved = viewports.asArray().map((entry) => {
    const viewport = doc.context.lookup(entry);
    if (!(viewport instanceof PDFDict)) {
      return entry;
    }
    const copy = viewport.clone(doc.context);
    const box = copy.lookupMaybe(key("BBox"), PDFArray);
    const values = box && numbers(box);
    if (values?.length === 4) {
      copy.set(key("BBox"), doc.context.obj(mappedRect(values, matrix)));
    }
    rescaleMeasure(doc.context, copy, matrix[0]);
    return copy;
  });
  page.set(key("VP"), doc.context.obj(moved));
}

const boxArray = (box: PageBox) => [num(box.left), num(box.bottom), num(box.right), num(box.top)];

function wrapContent(doc: PDFDocument, page: PDFDict, matrix: Matrix | null, clip: PageBox) {
  const raw = page.get(key("Contents"));
  const contents = page.lookup(key("Contents"));
  const existing = contents instanceof PDFArray ? contents.asArray() : raw instanceof PDFRef ? [raw] : raw ? [doc.context.register(raw as PDFStream)] : [];
  const transform = matrix ? `${matrix.map(num).join(" ")} cm\n` : "";
  const area = `${num(clip.left)} ${num(clip.bottom)} ${num(clip.right - clip.left)} ${num(clip.top - clip.bottom)} re W n\n`;
  const start = doc.context.register(doc.context.stream(`q\n${transform}${area}`));
  const end = doc.context.register(doc.context.stream("\nQ\n"));
  page.set(key("Contents"), doc.context.obj([start, ...existing, end]));
}

function rotationOf(page: PDFDict) {
  const rotate = page.lookup(key("Rotate"));
  return rotate instanceof PDFNumber ? rotate.asNumber() : 0;
}

export function cropPages(doc: PDFDocument, refs: PDFRef[], pages: number[], rect: CropRect, paper: PaperSize | null) {
  for (const index of pages) {
    const ref = refs[index];
    const page = ref && doc.context.lookup(ref);
    if (!(page instanceof PDFDict)) {
      continue;
    }
    const plan = cropPlan(visibleBox(page), rotationOf(page), rect, paper);
    if (plan.clip) {
      wrapContent(doc, page, plan.matrix, plan.clip);
    }
    if (plan.matrix) {
      transformViewports(doc, page, plan.matrix);
      const annots = page.lookupMaybe(key("Annots"), PDFArray);
      for (const item of annots?.asArray() ?? []) {
        const annot = doc.context.lookup(item);
        if (annot instanceof PDFDict) {
          transformAnnotation(doc, annot, plan.matrix);
        }
      }
    }
    page.set(key("MediaBox"), doc.context.obj(boxArray(plan.box)));
    page.set(key("CropBox"), doc.context.obj(boxArray(plan.box)));
    for (const name of DROPPED_BOXES) {
      page.delete(key(name));
    }
  }
}
