import { describe, expect, it } from "vitest";
import { pageGlyphs } from "../src/lib/pageGlyphs";
import { glyphMatches, glyphText, glyphsUnder, matchesIn, passesChecksum, phrasesUnder, type RedactPattern } from "../src/lib/redactSearch";
import { openPdf } from "./pdfjsNode";
import { box, everythingIn, pageWith, redacted, textOn } from "./redactFixtures";

const found = (text: string, pattern: RedactPattern) => matchesIn(text, { kind: "pattern", pattern }).map(({ start, end }) => text.slice(start, end));

async function glyphsOf(source: Awaited<ReturnType<typeof pageWith>>) {
  return pageGlyphs(await (await openPdf(await source.save())).getPage(1));
}

describe("patterns", () => {
  it("finds email addresses", () => {
    expect(found("write to jane.doe+x@mail.example.com, or call. a@b", "email")).toEqual(["jane.doe+x@mail.example.com"]);
  });

  it("finds phone numbers but not dates, parts or prices", () => {
    expect(found("(555) 010-0199, 555-010-0134 1 555 010 0123 +44 20 7946 0958, 2026-12-31 100.250.3000 12345678901", "phone")).toEqual([
      "(555) 010-0199",
      "555-010-0134",
      "1 555 010 0123",
      "+44 20 7946 0958",
      "100.250.3000",
    ]);
  });

  it("finds Social Security numbers that could exist", () => {
    expect(found("078-05-1120 000-12-3456 666-12-3456 900-12-3456 123 45 6789 123-45 6789", "ssn")).toEqual(["078-05-1120", "123 45 6789"]);
  });

  it("only takes card numbers whose checksum works", () => {
    expect(found("4111 1111 1111 1111 and 4111 1111 1111 1112", "card")).toEqual(["4111 1111 1111 1111"]);
    expect(passesChecksum("0000 0000 0000 0000")).toBe(false);
  });
});

describe("glyphs on a page", () => {
  it("places every letter and breaks words and lines", async () => {
    const glyphs = await glyphsOf(await pageWith("BT /F1 12 Tf 14 TL 20 300 Td (Jane) Tj 40 0 Td (Doe) Tj T* (next) Tj ET"));
    expect(glyphText(glyphs).text).toBe("Jane Doe next");
    expect(glyphs[0].box.left).toBeCloseTo(20);
    expect(glyphs[4].box.left).toBeCloseTo(60);
    expect(glyphs[7].box.bottom).toBeCloseTo(286 - 0.21 * 12);
  });

  it("boxes a match across two lines and takes exactly that text out", async () => {
    const source = await pageWith("BT /F1 12 Tf 13 TL 20 300 Td (Will i am iil Jane) Tj (Doe WWW ill i) ' (Other line) ' ET");
    const boxes = glyphMatches(await glyphsOf(source), { kind: "text", text: "jane  doe" }).map((found) => found.box);
    expect(boxes).toHaveLength(2);
    const { bytes, report } = await redacted(source, boxes);
    expect(report.glyphs).toBe(7);
    expect((await textOn(bytes)).map(({ str }) => str.trim())).toEqual(["Will i am iil", "WWW ill i", "Other line"]);
    expect(await everythingIn(bytes)).not.toMatch(/Jane|Doe/);
  });

  it("agrees with the engine inside scaled and rotated forms", async () => {
    const source = await pageWith("0.5 0 0 0.5 10 10 cm /Fm Do", (doc) => ({
      XObject: { Fm: doc.context.register(doc.context.stream("BT /F1 20 Tf 0 1 -1 0 300 100 Tm 3 Tc 80 Tz (keep SECRET keep) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 800, 800], Matrix: [1, 0, 0, 1, 5, 5] })) },
    }));
    const boxes = glyphMatches(await glyphsOf(source), { kind: "text", text: "secret" }).map((found) => found.box);
    expect(boxes).toHaveLength(1);
    const { report, bytes } = await redacted(source, boxes);
    expect(report.glyphs).toBe(6);
    const left = await pageGlyphs(await (await openPdf(bytes)).getPage(1));
    expect(glyphsUnder(left, boxes[0])).toEqual([]);
    expect(glyphText(left).text).toMatch(/^keep\s+keep$/);
  });

  it("names what was under a box", async () => {
    const glyphs = await glyphsOf(await pageWith("BT /F1 12 Tf 20 300 Td (Name: Jane Doe, 4471-22) Tj ET"));
    expect(phrasesUnder(glyphs, [box(57, 296, 113, 312)])).toEqual(["Jane Doe"]);
    expect(phrasesUnder(glyphs, [box(0, 296, 400, 312)])).toEqual(["Name: Jane Doe, 4471-22", "4471-22"]);
  });
});
