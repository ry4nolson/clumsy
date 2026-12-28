import { describe, expect, it } from "vitest";
import { PDFCatalog, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { defaultFormat, scalePresets } from "../src/lib/measure";
import { newMarkup } from "../src/lib/markup";
import type { StickyNote } from "../src/lib/notes";
import { writeAnnotations } from "../src/lib/notesPdf";
import { applyPageEdit, combinePdfs, encryptPdf, extractPages, flattenedPdf, overlayPdfs, pageCount, runPageEditJob, textLayerPdf } from "../src/lib/pageEdits";
import type { PageEdit } from "../src/lib/pageEditPlan";
import { scanSignatures } from "../src/lib/pdfSignatures";
import { appendDss, prepareDocTimestamp, prepareSignature } from "../src/lib/pdfSignWrite";
import type { PrepareSignatureOptions, PreparedSignature } from "../src/lib/signatureTypes";
import { titledPdf } from "../src/lib/pdfTitle";
import { openPdf } from "./pdfjsNode";

const key = PDFName.of;
const scale = scalePresets.find((preset) => preset.label === `1/4" = 1'-0"`)!;

async function untypedPdf(widths: number[], useObjectStreams = false, extra?: (doc: PDFDocument) => void) {
  const doc = await PDFDocument.create();
  widths.forEach((width) => doc.addPage([width, 800]));
  extra?.(doc);
  doc.catalog.delete(key("Type"));
  return doc.save({ useObjectStreams });
}

const signing: PrepareSignatureOptions = {
  target: { kind: "new", page: 1, rect: [50, 60, 250, 130] },
  appearance: null,
  certify: null,
  lockField: false,
  signingTime: "2026-12-28T14:03:00-06:00",
  reason: null,
  location: null,
  name: "Signer",
};

function filled({ bytes, placeholder }: PreparedSignature) {
  const { byteRangeAt, byteRangeLength, contentsAt, contentsLength } = placeholder;
  const signed = bytes.slice();
  const gapEnd = contentsAt + contentsLength;
  const range = `[0 ${contentsAt} ${gapEnd} ${signed.length - gapEnd}`;
  signed.set(new TextEncoder().encode(`${range.padEnd(byteRangeLength - 1)}]`), byteRangeAt);
  signed.set(new TextEncoder().encode("3082abcd"), contentsAt + 1);
  return signed;
}

const withField = (doc: PDFDocument) => doc.getForm().createTextField("name").addToPage(doc.getPage(0), { x: 10, y: 10 });

const catalogOf = async (bytes: Uint8Array) => (await PDFDocument.load(bytes, { updateMetadata: false })).catalog;

async function reopened(bytes: Uint8Array) {
  const pdf = await openPdf(bytes);
  const pages: string[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const { view, rotate } = await pdf.getPage(number);
    pages.push(`${view[2]}${rotate ? `@${rotate}` : ""}`);
  }
  const fields = [...((await pdf.getFieldObjects()) ?? new Map()).keys()];
  await pdf.loadingTask.destroy();
  return { pages, fields, catalog: await catalogOf(bytes) };
}

describe.each([false, true])("page edits on a file whose catalog has no /Type (object streams: %s)", (streams) => {
  const pagesAfter = async (edit: PageEdit) => {
    const { pages, catalog } = await reopened(await applyPageEdit(await untypedPdf([100, 200, 300], streams), edit));
    expect(catalog).toBeInstanceOf(PDFCatalog);
    return pages;
  };

  it("starts from a catalog pdf-lib leaves as a plain dictionary", async () => {
    const catalog = await catalogOf(await untypedPdf([100], streams));
    expect(catalog).toBeInstanceOf(PDFDict);
    expect(catalog).not.toBeInstanceOf(PDFCatalog);
  });

  it("rotates", async () => {
    expect(await pagesAfter({ kind: "rotate", pages: [1], by: 90 })).toEqual(["100", "200@90", "300"]);
  });

  it("deletes", async () => {
    expect(await pagesAfter({ kind: "delete", pages: [0] })).toEqual(["200", "300"]);
  });

  it("sets the scale", async () => {
    const bytes = await applyPageEdit(await untypedPdf([100, 200], streams), { kind: "scale", pages: [1], scale, format: defaultFormat });
    expect((await reopened(bytes)).pages).toEqual(["100", "200"]);
    const { scales } = await runPageEditJob({ op: "readScales", bytes });
    expect(scales!.map((page) => page?.scale.label)).toEqual([undefined, scale.label]);
  });

  it("reorders, inserts, labels, and crops", async () => {
    expect(await pagesAfter({ kind: "move", pages: [2], to: 0 })).toEqual(["300", "100", "200"]);
    expect(await pagesAfter({ kind: "insert", at: 1, data: await untypedPdf([400], streams) })).toEqual(["100", "400", "200", "300"]);
    expect(await pagesAfter({ kind: "label", from: 0, to: 2, numbering: { style: "r", prefix: "", first: 1 } })).toEqual(["100", "200", "300"]);
    expect(await pagesAfter({ kind: "crop", pages: [0], rect: { left: 0, top: 0, right: 0.5, bottom: 1 }, paper: null })).toEqual(["50", "200", "300"]);
  });

  it("overlays drawings and adds recognized text", async () => {
    const bytes = await untypedPdf([400], streams);
    const overlaid = await overlayPdfs(bytes, bytes, {
      sheets: [{ previous: 0, current: 0, label: "1 (overlay)" }],
      previous: [0.8, 0, 0],
      current: [0, 0, 0.8],
      previousName: "a.pdf",
      currentName: "b.pdf",
    });
    expect((await reopened(overlaid)).pages).toEqual(["400"]);
    const words = [{ text: "Hi", left: 10, top: 10, right: 40, bottom: 30, lineEnd: true }];
    expect((await reopened(await textLayerPdf(bytes, [{ pageIndex: 0, width: 400, height: 800, words }]))).pages).toEqual(["400"]);
  });

  it("extracts", async () => {
    expect((await reopened(await extractPages(await untypedPdf([100, 200, 300], streams), [2, 0]))).pages).toEqual(["100", "300"]);
  });

  it("combines, whichever file comes first", async () => {
    const plain = await PDFDocument.create();
    plain.addPage([400, 800]);
    const typed = await plain.save();
    const untyped = await untypedPdf([100, 200], streams);
    expect((await reopened(await combinePdfs([untyped, typed]))).pages).toEqual(["100", "200", "400"]);
    expect((await reopened(await combinePdfs([typed, untyped]))).pages).toEqual(["400", "100", "200"]);
  });

  it("flattens a form, and the copy that prints", async () => {
    const bytes = await untypedPdf([612], streams, withField);
    expect((await reopened(bytes)).fields).toEqual(["name"]);
    expect(await reopened(await applyPageEdit(bytes, { kind: "flatten" }))).toMatchObject({ pages: ["612"], fields: [] });
    expect(await reopened(await flattenedPdf(bytes, null))).toMatchObject({ pages: ["612"], fields: [] });
  });

  it("keeps the rest of the catalog", async () => {
    const bytes = await untypedPdf([100, 200], streams, (doc) => doc.catalog.set(key("PageMode"), key("UseOutlines")));
    const { catalog } = await reopened(await applyPageEdit(bytes, { kind: "rotate", pages: [0], by: 90 }));
    expect(catalog.get(key("PageMode"))).toBe(key("UseOutlines"));
  });

  it("edits a password-protected file", async () => {
    const doc = await PDFDocument.load(await untypedPdf([100, 200], streams), { updateMetadata: false });
    doc.encrypt({ userPassword: "secret", ownerPassword: "secret" });
    const locked = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
    expect((await reopened(await applyPageEdit(locked, { kind: "delete", pages: [0] }, "secret"))).pages).toEqual(["200"]);
  });

  it("sets a password", async () => {
    const pdf = await openPdf(await encryptPdf(await untypedPdf([100, 200], streams), "secret"), "secret");
    expect(pdf.numPages).toBe(2);
    await pdf.loadingTask.destroy();
  });
});

describe.each([false, true])("incremental updates to a file whose catalog has no /Type (object streams: %s)", (streams) => {
  const appended = async (bytes: Uint8Array, saved: Uint8Array) => {
    expect(saved.length).toBeGreaterThan(bytes.length);
    expect(Buffer.from(saved.subarray(0, bytes.length)).equals(Buffer.from(bytes))).toBe(true);
    const result = await reopened(saved);
    expect(result.pages).toEqual(["612", "300"]);
    expect(result.catalog.has(key("Type"))).toBe(false);
    return result.catalog;
  };

  it("titles the copy that prints", async () => {
    const bytes = await untypedPdf([612, 300], streams);
    const titled = await titledPdf(bytes, "Floor Plan.pdf");
    await appended(bytes, titled);
    expect((await PDFDocument.load(titled, { updateMetadata: false })).getTitle()).toBe("Floor Plan.pdf");
  });

  it("writes sticky notes and markup", async () => {
    const bytes = await untypedPdf([612, 300], streams);
    const note: StickyNote = { id: "new-1", pageIndex: 0, rect: [50, 50, 74, 74], text: "Hi", color: null, date: null, fresh: true, deleted: false };
    const markup = newMarkup({ id: "markup-1", pageIndex: 0, kind: "rectangle", box: [100, 100, 200, 200] }, { color: [0.8, 0, 0], fill: false, width: 2, opacity: 1 }, "D:20261228Z");
    const saved = await writeAnnotations(bytes, [note], [markup]);
    await appended(bytes, saved);
    const pdf = await openPdf(saved);
    const annotations = await (await pdf.getPage(1)).getAnnotations();
    await pdf.loadingTask.destroy();
    expect(annotations.map((annotation) => annotation.subtype)).toEqual(expect.arrayContaining(["Text", "Square"]));
  });

  it("signs, and adds validation data without the signature reading as changed", async () => {
    const bytes = await untypedPdf([612, 300], streams);
    const prepared = await prepareSignature(bytes, signing);
    await appended(bytes, prepared.bytes);
    const signed = filled(prepared);
    const validated = await appendDss(signed, { certs: [new Uint8Array(64).fill(9)], ocsps: [], crls: [], vri: {}, problems: [] });
    const catalog = await appended(signed, validated);
    expect(catalog.has(key("DSS"))).toBe(true);
    expect((await scanSignatures(validated)).signatures).toMatchObject([{ byteRangeOk: true, modifiedAfter: false }]);
  });

  it("prepares a document timestamp", async () => {
    const bytes = await untypedPdf([612, 300], streams);
    await appended(bytes, (await prepareDocTimestamp(bytes)).bytes);
  });
});

it("counts the pages of a file being inserted", async () => {
  expect(await pageCount(await untypedPdf([100, 200]))).toBe(2);
});
