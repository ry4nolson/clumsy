import { createRequire } from "node:module";
import { PDFDocument, type PDFFont, StandardFonts, degrees } from "@cantoo/pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { redactPdf } from "../src/lib/pageEdits";
import { addTextLayers } from "../src/lib/ocrPdf";
import { pageGlyphs } from "../src/lib/pageGlyphs";
import { findToRedact } from "../src/lib/redactFind";
import { aroundInk, fittedToScan } from "../src/lib/redactInk";
import type { RedactMark } from "../src/lib/redactPlan";
import { glyphBoxesIn, type RedactQuery } from "../src/lib/redactSearch";
import { openPdf } from "./pdfjsNode";
import { savedImage, tools } from "./redactFixtures";

const { createCanvas } = createRequire(createRequire(import.meta.url).resolve("pdfjs-dist"))("@napi-rs/canvas") as { createCanvas: (width: number, height: number) => HTMLCanvasElement };

const DPI = 150;
const [WIDTH, HEIGHT] = [700, 400];
const POINTS = 72 / DPI;
const LINE = 44;

type Word = { text: string; left: number; line: number; width: number; tall?: boolean };
type Layer = { size: number; lift: number };

const words: Word[] = [
  { text: "Bill", left: 60, line: 0, width: 80 },
  { text: "Marigold", left: 170, line: 0, width: 200, tall: true },
  { text: "paid", left: 400, line: 0, width: 90 },
  { text: "555-010-0199", left: 60, line: 1, width: 280, tall: true },
  { text: "pat@example.com", left: 60, line: 2, width: 330, tall: true },
  { text: "078-05-1120", left: 60, line: 3, width: 260, tall: true },
  { text: "4111111111111111", left: 60, line: 4, width: 380, tall: true },
];

const baseline = (line: number) => 80 + line * LINE;

function inkRows({ line }: Word) {
  return { top: baseline(line) - 26, bottom: baseline(line) + 7 };
}

function scanPixels(speckled: boolean) {
  const data = new Uint8Array(WIDTH * HEIGHT).fill(238);
  for (const word of words) {
    const { top, bottom } = inkRows(word);
    for (let letter = 0; letter < word.text.length; letter++) {
      const left = Math.round(word.left + (letter * word.width) / word.text.length) + 2;
      const right = Math.round(word.left + ((letter + 1) * word.width) / word.text.length) - 2;
      const [from, to] = [letter % 3 ? baseline(word.line) - 17 : top, letter % 4 === 1 ? bottom : baseline(word.line)];
      for (let y = from; y < to; y++) {
        data.fill(30, y * WIDTH + left, y * WIDTH + right);
      }
    }
  }
  for (let spot = 0; speckled && spot < 900; spot++) {
    data[(spot * 7919 * 31) % data.length] = 60;
  }
  return data;
}

async function scan({ size, lift }: Layer, { speckled = false, turned = 0 } = {}) {
  const doc = await PDFDocument.create();
  const font: PDFFont = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([WIDTH * POINTS, HEIGHT * POINTS]);
  page.setRotation(degrees(turned));
  const image = doc.context.register(doc.context.flateStream(scanPixels(speckled), { Type: "XObject", Subtype: "Image", Width: WIDTH, Height: HEIGHT, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  page.node.normalize();
  const [picture, name] = [page.node.newXObject("Scan", image), page.node.newFontDictionary("Ocr", font.ref)];
  const lines = words.map(({ text, left, line, width }) => {
    const stretch = ((width * POINTS) / font.widthOfTextAtSize(text, size)) * 100;
    return `${stretch.toFixed(3)} Tz 1 0 0 1 ${left * POINTS} ${(HEIGHT - baseline(line)) * POINTS + lift} Tm (${text}) Tj`;
  });
  const content = `q ${WIDTH * POINTS} 0 0 ${HEIGHT * POINTS} 0 0 cm ${picture} Do Q BT 3 Tr ${name} ${size} Tf ${lines.join(" ")} ET`;
  page.node.addContentStream(doc.context.register(doc.context.flateStream(content)));
  return doc.save();
}

function inkLeft({ data }: { data: Uint8Array }, word: Word) {
  const { top, bottom } = inkRows(word);
  let left = 0;
  for (let y = top; y < bottom; y++) {
    left += data.subarray(y * WIDTH + word.left, y * WIDTH + word.left + word.width).filter((shade) => shade === 30).length;
  }
  return left;
}

async function savedAfter(bytes: Uint8Array, marks: RedactMark[]) {
  const result = await redactPdf(bytes, marks, [], [], tools);
  expect(result.redaction.unreadable).toEqual([]);
  const text = (await (await (await openPdf(result.bytes)).getPage(1)).getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ");
  return { image: await savedImage(result.bytes), text };
}

const search = async (bytes: Uint8Array, query: RedactQuery) => findToRedact((await openPdf(bytes)) as unknown as PDFDocumentProxy, query, new AbortController().signal, () => undefined);

const find = async (bytes: Uint8Array, query: RedactQuery) => (await search(bytes, query)).marks;

const layers: Record<string, Layer> = {
  "that fits": { size: 13, lift: 0 },
  "with letters too short": { size: 8, lift: 0 },
  "that sits too low": { size: 11, lift: -3 },
  "that sits too high": { size: 11, lift: 3 },
};

const queries: Array<[RedactQuery, number]> = [
  [{ kind: "text", text: "marigold" }, 1],
  [{ kind: "text", text: "gold" }, 1],
  [{ kind: "pattern", pattern: "phone" }, 3],
  [{ kind: "pattern", pattern: "email" }, 4],
  [{ kind: "pattern", pattern: "ssn" }, 5],
  [{ kind: "pattern", pattern: "card" }, 6],
];

beforeAll(() => {
  Object.assign(globalThis, { document: { createElement: () => createCanvas(1, 1) } });
});
afterAll(() => {
  Reflect.deleteProperty(globalThis, "document");
});

describe("boxes found by search on a scan", () => {
  for (const [name, layer] of Object.entries(layers)) {
    it(`leave no ink in the saved picture under a text layer ${name}`, async () => {
      const bytes = await scan(layer);
      for (const [query, index] of queries) {
        const marks = await find(bytes, query);
        expect(marks, JSON.stringify(query)).toHaveLength(1);
        const { image, text } = await savedAfter(bytes, marks);
        expect(text).not.toContain(words[index].text);
        words.forEach((word, at) => {
          const left = inkLeft(image, word);
          at === index ? expect(left, word.text).toBe(0) : expect(left, word.text).toBeGreaterThan(500);
        });
      }
    });
  }

  it("hold up on a speckled scan and a turned page", async () => {
    for (const options of [{ speckled: true }, { turned: 90 }]) {
      const bytes = await scan(layers["with letters too short"], options);
      const { image } = await savedAfter(bytes, await find(bytes, { kind: "pattern", pattern: "phone" }));
      expect(inkLeft(image, words[3])).toBe(0);
    }
  });

  it("come with word that the pages are scans, found or not", async () => {
    const bytes = await scan(layers["that fits"]);
    expect(await search(bytes, { kind: "text", text: "marigold" })).toMatchObject({ scans: true });
    expect(await search(bytes, { kind: "text", text: "misread" })).toEqual({ marks: [], scans: true });

    const typed = await PDFDocument.create();
    const page = typed.addPage([300, 200]);
    page.drawText("Marigold", { x: 20, y: 150, size: 12 });
    const logo = typed.context.register(typed.context.flateStream(new Uint8Array(4), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
    page.node.addContentStream(typed.context.register(typed.context.flateStream(`q 60 0 0 60 200 20 cm ${page.node.newXObject("Logo", logo)} Do Q`)));
    expect(await search(await typed.save(), { kind: "text", text: "misread" })).toEqual({ marks: [], scans: false });

    const mixed = await PDFDocument.load(await typed.save());
    mixed.addPage((await mixed.copyPages(await PDFDocument.load(bytes), [0]))[0]);
    expect((await search(await mixed.save(), { kind: "text", text: "nowhere" })).scans).toBe(true);
  });

  it("cover Clumsy's own recognized words, whose boxes stop at the ink", async () => {
    const doc = await PDFDocument.load(await scan({ size: 0.01, lift: 0 }));
    const [, word] = words;
    addTextLayers(doc, [{ pageIndex: 0, width: WIDTH, height: HEIGHT, words: [{ text: "Ringer", left: word.left + 3, right: word.left + word.width - 3, top: inkRows(word).top + 5, bottom: inkRows(word).bottom - 4, lineEnd: true }] }]);
    const bytes = await doc.save();
    const { image } = await savedAfter(bytes, await find(bytes, { kind: "text", text: "ringer" }));
    expect(inkLeft(image, word)).toBe(0);
  });

  it("cover selected text the same way", async () => {
    const bytes = await scan(layers["with letters too short"]);
    const page = await (await openPdf(bytes)).getPage(1);
    const [word] = [words[3]];
    const middle = (HEIGHT - baseline(word.line)) * POINTS + 2;
    const chosen = glyphBoxesIn(await pageGlyphs(page), { left: word.left * POINTS, right: (word.left + word.width) * POINTS, bottom: middle - 2, top: middle + 4 });
    const { image } = await savedAfter(
      bytes,
      (await fittedToScan(page, chosen)).map((box) => ({ page: 0, box })),
    );
    expect(inkLeft(image, word)).toBe(0);
  });
});

describe("text that isn't a scan", () => {
  it("keeps the exact box and matches part of a word", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 200]).drawText("Marigold", { x: 50, y: 100, size: 10, font: await doc.embedFont(StandardFonts.Helvetica) });
    const [{ box }] = await find(await doc.save(), { kind: "text", text: "gold" });
    expect(box.top - box.bottom).toBeCloseTo(9.8);
    expect(box.left).toBeGreaterThan(60);
  });
});

describe("growing a box around ink", () => {
  it("passes a rule that crosses it and stops at the first gap", () => {
    const [width, height] = [100, 100];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const ink = (x: number, y: number) => data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    for (let y = 0; y < height; y++) {
      ink(50, y);
    }
    for (let y = 34; y < 60; y++) {
      ink(44, y);
    }
    const grown = aroundInk({ data, width, height }, { left: 40, top: 40, right: 60, bottom: 62 }, 20);
    expect(grown.top).toBeLessThan(34);
    expect(grown.top).toBeGreaterThan(29);
    expect(grown.bottom).toBeLessThan(66);
  });
});
