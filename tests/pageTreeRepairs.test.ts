import { describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFString } from "@cantoo/pdf-lib";
import { applyPageEdit } from "../src/lib/pageEdits";
import { openPdf } from "./pdfjsNode";

const key = PDFName.of;

async function makePdf(widths: number[], change?: (doc: PDFDocument, kids: PDFArray) => void) {
  const doc = await PDFDocument.create();
  widths.forEach((width) => doc.addPage([width, 800]));
  await doc.flush();
  change?.(doc, doc.catalog.Pages().Kids());
  return doc.save({ useObjectStreams: false, addDefaultPage: false });
}

async function widthsOf(bytes: Uint8Array) {
  const pdf = await openPdf(bytes);
  const widths: number[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    widths.push((await pdf.getPage(number)).view[2]);
  }
  await pdf.loadingTask.destroy();
  return widths;
}

const twice = () =>
  makePdf([100, 200, 300], (doc, kids) => {
    kids.insert(1, kids.get(0));
    doc.catalog.Pages().set(key("Count"), doc.context.obj(4));
  });

const annotTexts = (doc: PDFDocument, index: number) => (doc.getPage(index).node.Annots()?.asArray() ?? []).map((ref) => doc.context.lookup(ref, PDFDict).lookup(key("Contents"), PDFString).decodeText());

describe("a page listed twice in the page tree", () => {
  it("counts as two pages, so an edit hits the page that was asked for", async () => {
    const bytes = await twice();
    expect(await widthsOf(bytes)).toEqual([100, 100, 200, 300]);
    expect(await widthsOf(await applyPageEdit(bytes, { kind: "delete", pages: [2] }))).toEqual([100, 100, 300]);
    expect(await widthsOf(await applyPageEdit(bytes, { kind: "delete", pages: [1] }))).toEqual([100, 200, 300]);
  });

  it("turns only the copy that was asked for", async () => {
    const doc = await PDFDocument.load(await applyPageEdit(await twice(), { kind: "rotate", pages: [1], by: 90 }));
    expect(doc.getPages().map((page) => page.getRotation().angle)).toEqual([0, 90, 0, 0]);
  });
});

describe("a page tree root with no /Type", () => {
  it("can still be edited", async () => {
    const bytes = await makePdf([100, 200, 300], (doc) => doc.catalog.Pages().delete(key("Type")));
    expect(await widthsOf(await applyPageEdit(bytes, { kind: "delete", pages: [0] }))).toEqual([200, 300]);
  });
});

describe("annotations two pages share", () => {
  it("stay on the page that's kept", async () => {
    const bytes = await makePdf([100, 200], (doc) => {
      const [first, second] = doc.getPages();
      const shared = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [1, 1, 9, 9], Contents: PDFString.of("shared"), P: first.ref }));
      first.node.set(key("Annots"), doc.context.obj([shared]));
      second.node.set(key("Annots"), doc.context.obj([shared]));
    });
    const doc = await PDFDocument.load(await applyPageEdit(bytes, { kind: "delete", pages: [0] }));
    expect(annotTexts(doc, 0)).toEqual(["shared"]);
    const annot = doc.context.lookup(doc.getPage(0).node.Annots()!.get(0), PDFDict);
    expect(annot.get(key("P"))).toBe(doc.getPage(0).ref);
  });
});

describe("layers of an inserted file", () => {
  const layered = (name: string) =>
    makePdf([500], (doc) => {
      const { context } = doc;
      const shown = context.register(context.obj({ Type: "OCG", Name: PDFString.of(`${name} shown`) }));
      const hidden = context.register(context.obj({ Type: "OCG", Name: PDFString.of(`${name} hidden`) }));
      doc.getPage(0).node.set(key("Resources"), context.obj({ Properties: { A: shown, B: hidden } }));
      doc.catalog.set(key("OCProperties"), context.obj({ OCGs: [shown, hidden], D: { OFF: [hidden], Order: [shown, hidden] } }));
    });

  const visibility = async (bytes: Uint8Array) => {
    const pdf = await openPdf(bytes);
    const config = await pdf.getOptionalContentConfig();
    const groups = [...config].map(([, group]) => [(group as { name: string }).name, (group as { visible: boolean }).visible]);
    await pdf.loadingTask.destroy();
    return Object.fromEntries(groups);
  };

  it("keep the visibility they had", async () => {
    const plain = await applyPageEdit(await makePdf([100]), { kind: "insert", data: await layered("in"), at: 1 });
    expect(await visibility(plain)).toEqual({ "in shown": true, "in hidden": false });
    const both = await applyPageEdit(await layered("own"), { kind: "insert", data: await layered("in"), at: 1 });
    expect(await visibility(both)).toEqual({ "own shown": true, "own hidden": false, "in shown": true, "in hidden": false });
  });
});

describe("a catalog with no /Type after an older one with it", () => {
  it("wins, since the trailer names it", async () => {
    const doc = await PDFDocument.load(await makePdf([100, 200]), { forIncrementalUpdate: true });
    const { context } = doc;
    const page = context.obj({ Type: "Page", MediaBox: [0, 0, 300, 800] });
    const root = context.nextRef();
    page.set(key("Parent"), root);
    context.assign(root, context.obj({ Type: "Pages", Count: 1, Kids: [context.register(page)] }));
    const catalog = context.register(context.obj({ Pages: root }));
    context.trailerInfo.Root = catalog as PDFRef;
    const bytes = await doc.commit({ useObjectStreams: false });
    expect(await widthsOf(bytes)).toEqual([300]);
    expect(await widthsOf(await applyPageEdit(bytes, { kind: "rotate", pages: [0], by: 90 }))).toEqual([300]);
  });
});
