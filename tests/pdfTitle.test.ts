import { describe, expect, it } from "vitest";
import { PDFDocument } from "@cantoo/pdf-lib";
import { titledPdf } from "../src/lib/pdfTitle";
import { sectionAt } from "../src/lib/protection";

async function makePdf(useObjectStreams: boolean, title?: string) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([612, 792]);
  if (title) {
    doc.setTitle(title);
  }
  return doc.save({ useObjectStreams });
}

const lastSection = (bytes: Uint8Array) => {
  const text = new TextDecoder("latin1").decode(bytes);
  return sectionAt(bytes, Number(text.slice(text.lastIndexOf("startxref")).match(/\d+/)?.[0]));
};

describe("titledPdf", () => {
  it.each([false, true])("appends the title as an update of the same kind (object streams: %s)", async (useObjectStreams) => {
    const bytes = await makePdf(useObjectStreams, "Microsoft Word - draft.docx");
    const titled = await titledPdf(bytes, "Floor Plan.pdf");
    expect(titled.subarray(0, bytes.length)).toEqual(bytes);
    expect(lastSection(titled)).toBe(useObjectStreams ? "stream" : "table");
    const reopened = await PDFDocument.load(titled, { updateMetadata: false });
    expect(reopened.getTitle()).toBe("Floor Plan.pdf");
    expect(reopened.getPageCount()).toBe(1);
  });

  it("adds a title to a file without one", async () => {
    const titled = await titledPdf(await makePdf(false), "Notes");
    expect((await PDFDocument.load(titled, { updateMetadata: false })).getTitle()).toBe("Notes");
  });

  it("leaves the bytes alone when the title already matches or can't be written", async () => {
    const bytes = await makePdf(false, "Same");
    expect(await titledPdf(bytes, "Same")).toBe(bytes);
    expect(await titledPdf(bytes, "")).toBe(bytes);
    const junk = new TextEncoder().encode("not a pdf");
    expect(await titledPdf(junk, "Name")).toBe(junk);
  });
});
