import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, decodePDFRawStream, degrees } from "@cantoo/pdf-lib";
import { posterPdf } from "../src/lib/pageEdits";
import { amountFrom, blankSheets, cleanPoster, defaultPoster, inkGrid, layoutOf, MAX_SHEETS, posterPlan, posterTiles, setupProblem, skippedSheets, type PosterOptions, type PosterSetup } from "../src/lib/posterPlan";
import { openPdf } from "./pdfjsNode";

const letter = { width: 612, height: 792 };
const setup = (change: Partial<PosterSetup> = {}): PosterSetup => ({ ...defaultPoster("en-US"), ...change });
const sized = (sizing: PosterSetup["sizing"], amount: number, change: Partial<PosterSetup> = {}) => setup({ sizing, amounts: { ...defaultPoster("en-US").amounts, [sizing]: amount }, ...change });
const options = (change: Partial<PosterOptions> = {}): PosterOptions => ({ ...setup(), name: "Plan.pdf", pages: [{ name: "1", skip: [] }], ...change });

describe("poster plan", () => {
  it("fills the sheets asked for across, and works out the rows", () => {
    const plan = posterPlan(letter, sized("across", 3));
    expect([plan.columns, plan.rows]).toEqual([3, 3]);
    expect(plan.poster.width).toBeCloseTo(plan.grid.width);
    expect(plan.poster.width / plan.poster.height).toBeCloseTo(612 / 792);
  });

  it("gives the asked number of columns at every overlap, paper, and page shape", () => {
    for (const paper of ["letter", "legal", "tabloid", "a4", "a3"]) {
      for (const overlap of [0, 18, 36, 72]) {
        for (let across = 1; across <= 20; across++) {
          for (const page of [letter, { width: 2592, height: 1728 }, { width: 333.3, height: 777.7 }]) {
            expect(posterPlan(page, sized("across", across, { paper, overlap })).columns).toBe(across);
          }
        }
      }
    }
  });

  it("covers the whole poster, with neighbors sharing the overlap", () => {
    const plan = posterPlan({ width: 1000, height: 700 }, sized("percent", 150));
    const tiles = posterTiles(plan);
    const window = (tile: (typeof tiles)[number]) => ({
      left: plan.margin - tile.x,
      right: plan.sheet.width - plan.margin - tile.x,
      bottom: plan.margin - tile.y,
      top: plan.sheet.height - plan.margin - tile.y,
    });
    const first = window(tiles[0]);
    const last = window(tiles.at(-1)!);
    expect(first.left).toBeLessThanOrEqual(0);
    expect(first.top).toBeGreaterThanOrEqual(1050 - 1e-6);
    expect(last.right).toBeGreaterThanOrEqual(1500 - 1e-6);
    expect(last.bottom).toBeLessThanOrEqual(1e-6);
    expect(first.right - window(tiles[1]).left).toBeCloseTo(36);
    expect(window(tiles[plan.columns]).top - first.bottom).toBeCloseTo(36);
  });

  it("turns the paper when that saves sheets at a set scale", () => {
    const wide = { width: 700, height: 500 };
    const plan = posterPlan(wide, sized("percent", 100));
    expect(plan.sheet.width).toBeGreaterThan(plan.sheet.height);
    expect([plan.columns, plan.rows]).toEqual([1, 1]);
    expect(posterPlan(wide, sized("percent", 100, { orientation: "portrait" })).columns).toBe(2);
  });

  it("sizes by sheets down, finished width, or finished height", () => {
    expect(posterPlan(letter, sized("down", 3)).rows).toBe(3);
    expect(posterPlan(letter, sized("width", 1440)).poster.width).toBeCloseTo(1440);
    expect(posterPlan(letter, sized("height", 1440)).poster.height).toBeCloseTo(1440);
    const plan = posterPlan(letter, sized("across", 3));
    expect(posterPlan(letter, sized("width", amountFrom(plan, "width"))).columns).toBe(3);
  });

  it("starts from the top left when asked", () => {
    const plan = posterPlan(letter, sized("percent", 150, { align: "corner" }));
    expect(plan.offset.x).toBe(0);
    expect(plan.offset.y + plan.poster.height).toBeCloseTo(plan.grid.height);
  });

  it("leaves pages that fit the paper whole when only splitting bigger ones", () => {
    const only = sized("percent", 100, { onlyLarge: true });
    expect(posterPlan({ width: 792, height: 612 }, only)).toMatchObject({ columns: 1, rows: 1, scale: 1, margin: 0, sheet: { width: 792, height: 612 } });
    expect(posterPlan({ width: 2592, height: 1728 }, only).columns).toBeGreaterThan(1);
  });

  it("starts on the paper people have, and ignores bad saved settings", () => {
    expect(defaultPoster("en-US")).toMatchObject({ paper: "letter", unit: "in" });
    expect(defaultPoster("de-DE")).toMatchObject({ paper: "a4", unit: "cm" });
    const fallback = setup();
    const bad = { paper: "napkin", customPaper: { width: 1, height: 9 }, amounts: { across: 2.5, percent: "x" }, sizing: "acres", overlap: 5000, margin: "wide", orientation: 3, unit: "furlong" };
    expect(cleanPoster(bad, fallback)).toEqual(fallback);
    expect(cleanPoster(null, fallback)).toEqual(fallback);
    const saved = sized("percent", 300, { cutMarks: false, paper: "custom", margin: 0 });
    expect(cleanPoster(JSON.parse(JSON.stringify(saved)), fallback)).toEqual(saved);
  });

  it("explains what's wrong with a setup", () => {
    expect(setupProblem(setup())).toBeNull();
    expect(setupProblem(sized("across", NaN))).toContain("whole number");
    expect(setupProblem(sized("width", 1))).toContain("finished width from 0.5 to");
    expect(setupProblem(setup({ overlap: 300 }))).toContain("too little room");
    expect(setupProblem(setup({ overlap: NaN }))).toContain("overlap");
  });
});

describe("choosing sheets", () => {
  const plan = posterPlan(letter, sized("across", 2));
  const inkAt = (x: number, y: number) => {
    const pixels = new Uint8ClampedArray(306 * 396 * 4).fill(255);
    pixels[(y * 306 + x) * 4] = 200;
    return inkGrid(pixels, 306, 396);
  };

  it("finds the sheets with nothing on them, counting the overlap", () => {
    expect(blankSheets(plan, inkAt(10, 10))).toEqual([1, 2, 3]);
    expect(blankSheets(plan, inkAt(300, 390))).toEqual([0, 1, 2]);
    expect(blankSheets(plan, inkAt(153, 198))).toEqual([]);
  });

  it("lets a click win over a blank sheet, until the layout changes", () => {
    const choices = { layout: layoutOf(plan), picked: { 0: false, 3: true } };
    expect(skippedSheets(plan, choices, [2, 3])).toEqual([0, 2]);
    expect(skippedSheets(posterPlan(letter, sized("across", 1)), choices, [])).toEqual([]);
  });
});

async function drawing(change?: (doc: PDFDocument) => void) {
  const doc = await PDFDocument.create();
  for (const text of ["first page", "second page"]) {
    doc.addPage([612, 792]).drawText(text, { x: 40, y: 700, size: 24 });
  }
  change?.(doc);
  return doc.save();
}

const content = (doc: PDFDocument, index: number) => {
  const stream = doc.context.lookup(doc.getPage(index).node.get(PDFName.of("Contents")) as PDFRef, PDFRawStream);
  return new TextDecoder().decode(decodePDFRawStream(stream).decode());
};

describe("poster PDFs", () => {
  it("makes one paper-sized page per sheet, drawing one shared copy of the page", async () => {
    const doc = await PDFDocument.load(await posterPdf(await drawing(), [0], options()));
    expect(doc.getPageCount()).toBe(4);
    const forms = doc.getPages().map((page) => {
      expect(page.getSize()).toEqual(letter);
      return String(page.node.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of("Page")));
    });
    expect(new Set(forms).size).toBe(1);
    expect(String(doc.catalog.lookup(PDFName.of("ViewerPreferences"), PDFDict).get(PDFName.of("PrintScaling")))).toBe("/None");
  });

  it("numbers the sheets and leaves the marks out when asked, or on a single sheet", async () => {
    const pdf = await openPdf(await posterPdf(await drawing(), null, options({ pages: [{ name: "A-1", skip: [] }, { name: "A-2", skip: [] }] })));
    const page = await pdf.getPage(6);
    const text = (await page.getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ");
    expect(pdf.numPages).toBe(8);
    expect(text).toContain("Sheet 2 of 4 (row 1, column 2), Plan.pdf, page A-2");
    for (const change of [{ labels: false }, { margin: 0 }, sized("percent", 50)]) {
      const plain = await PDFDocument.load(await posterPdf(await drawing(), [0], options(change)));
      expect(content(plain, 0)).not.toContain("Tj");
    }
  });

  it("follows a page's rotation and user unit", async () => {
    const bytes = await drawing((doc) => {
      doc.getPage(0).setRotation(degrees(90));
      doc.getPage(0).node.set(PDFName.of("UserUnit"), doc.context.obj(2));
    });
    const doc = await PDFDocument.load(await posterPdf(bytes, [0], options(sized("percent", 100))));
    const plan = posterPlan({ width: 1584, height: 1224 }, sized("percent", 100));
    expect(doc.getPageCount()).toBe(plan.columns * plan.rows);
    expect(content(doc, 0)).toContain("0 -2 2 0 ");
  });

  it("draws printing markup into the poster", async () => {
    const bytes = await drawing((doc) => {
      const look = doc.context.register(doc.context.flateStream("1 0 0 rg 0 0 50 50 re f", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 50, 50] }));
      const annot = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Square", F: 4, Rect: [100, 100, 150, 150], AP: { N: look } }));
      doc.getPage(0).node.set(PDFName.of("Annots"), doc.context.obj([annot]));
    });
    const doc = await PDFDocument.load(await posterPdf(bytes, [0], options()));
    const form = doc.getPage(0).node.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("XObject"), PDFDict).lookup(PDFName.of("Page"), PDFRawStream);
    expect(form.dict.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("XObject"), PDFDict).keys()).toHaveLength(1);
  });

  it("leaves out skipped sheets and adds an assembly guide in front", async () => {
    const pdf = await openPdf(await posterPdf(await drawing(), [0], options({ guide: true, pages: [{ name: "1", skip: [0, 3] }] })));
    expect(pdf.numPages).toBe(3);
    const text = async (page: number) => (await (await pdf.getPage(page)).getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ");
    expect(await text(1)).toContain("4 sheets, 2 across and 2 down. Finished size 14.1 × 18.25 in.");
    expect(await text(2)).toContain("Sheet 2 of 4");
    expect(await text(3)).toContain("Sheet 3 of 4");
    await expect(posterPdf(await drawing(), [0], options({ pages: [{ name: "1", skip: [0, 1, 2, 3] }] }))).rejects.toThrow("no sheets");
  });

  it("refuses a poster with too many sheets, and a page it can't read", async () => {
    await expect(posterPdf(await drawing(), null, options(sized("across", 20)))).rejects.toThrow(`more than ${MAX_SHEETS} sheets`);
    const broken = await drawing((doc) => {
      doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(PDFRawStream.of(doc.context.obj({ Filter: "NoSuchFilter" }), new Uint8Array([1, 2, 3]))));
    });
    await expect(posterPdf(broken, [0], options())).rejects.toThrow();
  });
});
