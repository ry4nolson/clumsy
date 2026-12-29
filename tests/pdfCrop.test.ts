import { describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream, degrees } from "@cantoo/pdf-lib";
import { applyPageEdit } from "../src/lib/pageEdits";
import { changesDocument, pageAfterEdit, selectionAfterEdit, type PageEdit } from "../src/lib/pageEditPlan";
import { measureDict, scaleFromMeasure } from "../src/lib/measurePdf";
import { paperFor, WHOLE_PAGE } from "../src/lib/cropPlan";

const label = paperFor("label-4x6");
const numbers = (array: PDFArray | undefined) => array?.asArray().map((item) => (item as PDFNumber).asNumber());

async function shippingLabel() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  page.setRotation(degrees(270));
  page.setTrimBox(0, 0, 612, 792);
  page.drawRectangle({ x: 90, y: 446.46, width: 432, height: 288, borderWidth: 1 });
  const annot = doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [100, 500, 200, 600], RD: [2, 2, 2, 2] });
  page.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(annot)]));
  return doc.save();
}

async function firstPage(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return { doc, page: doc.getPage(0).node as PDFDict };
}

function contentText(doc: PDFDocument, page: PDFDict) {
  const contents = page.lookup(PDFName.of("Contents"));
  const refs = contents instanceof PDFArray ? contents.asArray() : [page.get(PDFName.of("Contents"))!];
  return refs.map((ref) => new TextDecoder().decode(decodePDFRawStream(doc.context.lookup(ref) as PDFRawStream).decode())).join("\n");
}

const ebayCrop: PageEdit = { kind: "crop", pages: [0], rect: { left: 57.528 / 792, right: 345.549 / 792, top: 90 / 612, bottom: 522 / 612 }, paper: label };

describe("crop page edit", () => {
  it("crops the eBay label to a 4 × 6 page without touching its content", async () => {
    const { doc, page } = await firstPage(await applyPageEdit(await shippingLabel(), ebayCrop));
    const media = numbers(page.lookup(PDFName.of("MediaBox"), PDFArray))!;
    expect(media[2] - media[0]).toBeCloseTo(432, 2);
    expect(media[3] - media[1]).toBeCloseTo(288, 2);
    expect(numbers(page.lookup(PDFName.of("CropBox"), PDFArray))).toEqual(media);
    expect(page.lookup(PDFName.of("TrimBox"))).toBeUndefined();
    expect(doc.getPage(0).getRotation().angle).toBe(270);
    expect(contentText(doc, page)).not.toContain(" re W n");
  });

  it("shrinks the whole page onto the sheet, clipping and scaling content and markup", async () => {
    const { doc, page } = await firstPage(await applyPageEdit(await shippingLabel(), { kind: "crop", pages: [0], rect: WHOLE_PAGE, paper: label }));
    const scale = 288 / 612;
    const text = contentText(doc, page);
    expect(text).toMatch(/^q\n0\.4706 0 0 0\.4706 [\d.]+ [\d.]+ cm\n0 0 612 792 re W n/);
    expect(text.trim().endsWith("Q")).toBe(true);
    const annot = doc.context.lookup(page.lookup(PDFName.of("Annots"), PDFArray).get(0)) as PDFDict;
    const rect = numbers(annot.lookup(PDFName.of("Rect"), PDFArray))!;
    expect(rect[2] - rect[0]).toBeCloseTo(100 * scale, 2);
    expect(numbers(annot.lookup(PDFName.of("RD"), PDFArray))![0]).toBeCloseTo(2 * scale, 3);
    const media = numbers(page.lookup(PDFName.of("MediaBox"), PDFArray))!;
    expect(media[3] - media[1]).toBeCloseTo(432, 2);
  });

  it("keeps the page and selection where they were", () => {
    expect(pageAfterEdit(ebayCrop, 0, 3)).toBe(0);
    expect(selectionAfterEdit({ ...ebayCrop, pages: [2, 0] }, 3)).toEqual([0, 2]);
    expect(changesDocument(ebayCrop, 1)).toBe(true);
    expect(changesDocument({ ...ebayCrop, pages: [5] }, 1)).toBe(false);
  });
});

describe("cropping onto smaller paper", () => {
  it("keeps what measurements read and every drawn path", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([1200, 1800]);
    const { context } = doc;
    const measure = context.register(measureDict(context, { label: "1:1", inchesPerPoint: 1 }, { unit: "in", precision: 16 }));
    const line = context.obj({ Type: "Annot", Subtype: "Line", IT: "LineDimension", Rect: [0, 0, 600, 10], L: [0, 5, 600, 5], Measure: measure });
    const path = context.register(context.obj([10, 10, 20, 20]));
    const ink = context.obj({ Type: "Annot", Subtype: "Ink", Rect: [0, 0, 30, 30], InkList: [path] });
    page.node.set(PDFName.of("Annots"), context.obj([context.register(line), context.register(ink)]));
    const { page: cropped } = await firstPage(await applyPageEdit(await doc.save(), { kind: "crop", pages: [0], rect: WHOLE_PAGE, paper: label }));
    const annots = cropped.lookup(PDFName.of("Annots"), PDFArray);
    const [x1, , x2] = numbers(annots.lookup(0, PDFDict).lookup(PDFName.of("L"), PDFArray))!;
    const scale = scaleFromMeasure(annots.lookup(0, PDFDict).lookup(PDFName.of("Measure"), PDFDict))!;
    expect(x2 - x1).toBeLessThan(300);
    expect((x2 - x1) * scale.inchesPerPoint).toBeCloseTo(600, 3);
    const drawn = annots.lookup(1, PDFDict).lookup(PDFName.of("InkList"), PDFArray).lookup(0, PDFArray);
    expect(drawn.size()).toBe(4);
  });
});
