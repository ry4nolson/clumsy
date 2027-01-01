import { describe, expect, it } from "vitest";
import { coverPdf, redactPdf } from "../src/lib/pageEdits";
import { hasSharpEdges, ringColors, type Pixels } from "../src/lib/redactPixels";
import { pictureQuestion } from "../src/lib/redactPrompts";
import { mayMatch } from "../src/lib/redactSearch";
import { SCAN_WARNING, redactSummary } from "../src/lib/redactSummary";
import { everythingIn, tools } from "./redactFixtures";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";

const canvas = (width: number, height: number, shade: (x: number, y: number) => number): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.fill(shade(x, y), (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return { data, width, height };
};

const report = { glyphs: 0, pictures: 0, shapes: 0, annotations: 0, fields: 0, unreadable: [], leftovers: [], attachments: 0, shared: false };
const nameOf = (page: number) => String(page + 1);

describe("checking the rendered page", () => {
  const frame = { left: 10, top: 10, right: 30, bottom: 30 };

  it("sees leftover ink inside a box and ignores ink outside it", () => {
    expect(hasSharpEdges(canvas(40, 40, () => 200), frame, 2)).toBe(false);
    expect(hasSharpEdges(canvas(40, 40, (x) => (x < 8 ? 0 : 255)), frame, 2)).toBe(false);
    expect(hasSharpEdges(canvas(40, 40, (x, y) => (x === 20 && y > 14 && y < 24 ? 0 : 255)), frame, 2)).toBe(true);
  });

  it("samples blur colors around the box, without stray ink", () => {
    const colors = ringColors(canvas(40, 40, (x, y) => (x === 6 && y < 14 ? 0 : 230)), frame);
    expect(colors.length).toBeGreaterThan(10);
    expect(colors.every(([red]) => red === 230)).toBe(true);
  });

  it("copes with a box at the edge of the page", () => {
    const page = canvas(40, 40, () => 255);
    expect(hasSharpEdges(page, { left: -5, top: -5, right: 60, bottom: 60 }, 1)).toBe(false);
    expect(ringColors(page, { left: 0, top: 0, right: 40, bottom: 40 })).toEqual([]);
  });
});

describe("the page filter for search", () => {
  it("never skips a page because of odd spacing", () => {
    expect(mayMatch("Mari gold", { kind: "text", text: "Marigold" })).toBe(true);
    expect(mayMatch("5 5 5 - 0 1 0 - 4 4 7 7", { kind: "pattern", pattern: "phone" })).toBe(true);
    expect(mayMatch("pat @ example.com", { kind: "pattern", pattern: "email" })).toBe(true);
    expect(mayMatch("page 12 of 40", { kind: "pattern", pattern: "ssn" })).toBe(false);
  });
});

describe("the worker jobs", () => {
  const box = { left: 45, bottom: 90, right: 200, top: 120 };

  it("removes the text, then covers the gap", async () => {
    const doc = await PDFDocument.create();
    doc.setAuthor("Marigold");
    const page = doc.addPage([300, 200]);
    page.drawText("Marigold", { x: 50, y: 100, size: 16, font: await doc.embedFont(StandardFonts.Helvetica) });
    const { bytes, redaction } = await redactPdf(await doc.save(), [{ page: 0, box }], [], ["Marigold"], tools);
    expect(redaction).toMatchObject({ glyphs: 8, unreadable: [], leftovers: [] });
    for (const look of ["black", "blur"] as const) {
      expect(await everythingIn(await coverPdf(bytes.slice(), [{ page: 0, box, look }]))).not.toContain("Marigold");
    }
  });

  it("refuses a box that can't be placed", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 200]);
    const bytes = await doc.save();
    await expect(redactPdf(bytes, [{ page: 3, box }], [], [], tools)).rejects.toThrow("doesn't fit");
    await expect(redactPdf(bytes, [{ page: 0, box: { ...box, right: Infinity } }], [], [], tools)).rejects.toThrow("doesn't fit");
  });
});

describe("the report", () => {
  it("says what went", () => {
    expect(redactSummary({ report: { ...report, glyphs: 1200, pictures: 1, fields: 2 }, pictured: [], alsoOn: [] }, nameOf).removed).toBe("Removed 1,200 characters, parts of 1 picture and 2 form fields.");
    expect(redactSummary({ report, pictured: [1], alsoOn: [] }, nameOf).removed).toBe("Removed everything under the boxes.");
    expect(redactSummary({ report, pictured: [], alsoOn: [] }, nameOf).removed).toContain("nothing under the boxes");
  });

  it("points at what's left", () => {
    const summary = redactSummary({ report: { ...report, attachments: 1, shared: true, leftovers: [{ place: "bookmark", text: "Marigold" }] }, pictured: [2, 0], alsoOn: [4] }, nameOf);
    expect(summary.notes).toHaveLength(4);
    expect(summary.notes[0]).toContain("pages 1 and 3");
    expect(summary.notes[1]).toContain("page 5");
    expect(summary.leftovers).toEqual([{ place: "Bookmark", text: "Marigold" }]);
  });

  it("says a search on scans can miss words", () => {
    expect(redactSummary({ report, pictured: [], alsoOn: [] }, nameOf, true).notes).toEqual([SCAN_WARNING]);
    expect(redactSummary({ report, pictured: [], alsoOn: [] }, nameOf).notes).toEqual([]);
  });

  it("asks about each page once", () => {
    const question = pictureQuestion([{ page: 1, reason: "a font" }, { page: 1, reason: "a mesh" }], nameOf);
    expect(question).toContain("Page 2 can't");
    expect(question).toContain("Reason: a font.");
  });
});
