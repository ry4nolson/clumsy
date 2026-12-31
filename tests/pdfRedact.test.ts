import { describe, expect, it } from "vitest";
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { addTextLayers } from "../src/lib/ocrPdf";
import { coverDocument } from "../src/lib/pdfRedact";
import { redactDocument } from "../src/lib/pdfRedact";
import type { ImageTools } from "../src/lib/redactImages";
import { CCITT, GRAY_JPEG, JPEG, JPX, box, bytesOf, everythingIn, latin, pageWith, redacted, textOn, tools } from "./redactFixtures";

const key = PDFName.of;

function imagesIn(doc: PDFDocument) {
  return doc.context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFRawStream && object.dict.lookup(key("Subtype")) === key("Image") ? [object] : []));
}

const samplesOf = (image: PDFRawStream) => decodePDFRawStream(image).decode();

describe("text", () => {
  it("removes covered words and leaves the rest where it was", async () => {
    const source = await pageWith("BT /F1 12 Tf 20 300 Td (Name: Jane Doe, age 41) Tj 0 -20 Td (Second line) Tj ET");
    const before = await textOn(await source.save());
    const { bytes, report } = await redacted(source, [box(58, 296, 112, 312)]);
    const after = await textOn(bytes);
    expect(await everythingIn(bytes)).not.toMatch(/Jane|Doe/);
    expect(after.map(({ str }) => str).join("|")).toMatch(/Name:.*age 41\|Second line/);
    expect(after.at(-1)).toEqual(before.at(-1));
    expect(report.glyphs).toBeGreaterThan(5);
  });

  it("keeps the position of text after the gap in a TJ with spacing", async () => {
    const doc = await pageWith("BT /F1 10 Tf 2 Tc 3 Tw 80 Tz 20 300 Td [(AAAA) -500 (SECRET) 200 (tail)] TJ 1 Ts /F1 14 Tf (next) Tj ET");
    const before = await textOn(await doc.save());
    const { bytes } = await redacted(doc, [box(52, 298, 91, 310)]);
    const after = await textOn(bytes);
    expect(await everythingIn(bytes)).not.toContain("SECRET");
    expect(after.map(({ str }) => str).join("").replace(/ /g, "")).toBe("AAAAtailnext");
    expect(after.at(-1)!.x).toBeCloseTo(before.at(-1)!.x, 2);
  });

  it("handles the quote operators and rotated text", async () => {
    const { bytes } = await redacted(await pageWith("BT /F1 10 Tf 12 TL 20 300 Td (first) Tj (HIDDENA) ' 1 0 (HIDDENB) \" (last) ' ET BT /F1 10 Tf 0 1 -1 0 300 100 Tm (SIDEWAYS) Tj ET"), [box(10, 272, 100, 297), box(288, 95, 304, 200)]);
    expect(await everythingIn(bytes)).not.toMatch(/HIDDEN|SIDEWAYS/);
    expect((await textOn(bytes)).map(({ str, y }) => [str, Math.round(y)])).toEqual([
      ["first", 300],
      ["last", 264],
    ]);
  });

  it("doesn't touch the lines above and below", async () => {
    const { bytes, report } = await redacted(await pageWith("BT /F1 12 Tf 14 TL 20 300 Td (above) Tj (middle) ' (below) ' ET"), [box(15, 283.5, 80, 294.7)]);
    expect((await textOn(bytes)).map(({ str }) => str)).toEqual(["above", "below"]);
    expect(report.glyphs).toBe(6);
  });

  it("removes the invisible OCR text over a scan", async () => {
    const doc = await pageWith("q 400 0 0 400 0 0 cm Q");
    addTextLayers(doc, [
      {
        pageIndex: 0,
        width: 400,
        height: 400,
        words: [
          { text: "public", left: 20, top: 20, right: 80, bottom: 40, lineEnd: false },
          { text: "hush", left: 100, top: 20, right: 150, bottom: 40, lineEnd: true },
        ],
      },
    ]);
    const { bytes } = await redacted(doc, [box(98, 358, 152, 382)]);
    expect((await textOn(bytes)).map(({ str }) => str.trim())).toEqual(["public"]);
    expect(await everythingIn(bytes)).not.toContain(Buffer.from("hush", "utf16le").swap16().toString("latin1"));
  });

  it("removes text inside a form used twice without changing the other copy, and says so", async () => {
    const { bytes, report } = await redacted(
      await pageWith("/Fm Do q 1 0 0 1 0 -100 cm /Fm Do Q", (doc) => ({
        XObject: { Fm: doc.context.register(doc.context.stream("BT /F1 12 Tf 20 300 Td (STAMPED) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 400, 400] })) },
      })),
      [box(10, 290, 200, 320)],
    );
    expect((await textOn(bytes)).map(({ str, y }) => [str, y])).toEqual([["STAMPED", 200]]);
    expect(report.shared).toBe(true);
  });

  it("drops spoken text attached to what was removed", async () => {
    const { bytes } = await redacted(await pageWith("/Span << /MCID 0 /ActualText (SPOKEN) /Lang (en) >> BDC BT /F1 12 Tf 20 300 Td (xx) Tj ET EMC"), [box(10, 290, 200, 320)]);
    const all = await everythingIn(bytes);
    expect(all).not.toContain("SPOKEN");
    expect(all).toContain("/Lang (en)");
  });

  it("gives up on a page whose font it can't measure instead of guessing", async () => {
    const { report } = await redacted(await pageWith("BT /Nope 12 Tf 20 300 Td (xx) Tj ET"), [box(10, 290, 200, 320)]);
    expect(report.unreadable).toHaveLength(1);
  });
});

describe("lines and fills", () => {
  const contentOf = (doc: PDFDocument) => {
    const contents = doc.getPage(0).node.lookup(key("Contents"));
    const streams = contents instanceof PDFArray ? contents.asArray().map((_, index) => contents.lookup(index)) : [contents];
    return streams.map((stream) => latin(decodePDFRawStream(stream as PDFRawStream).decode())).join("\n");
  };

  it("cuts a line where it crosses the box", async () => {
    const { doc, report } = await redacted(await pageWith("2 w 0 100 m 400 100 l S"), [box(100, 90, 200, 110)]);
    const content = contentOf(doc);
    expect(report.shapes).toBe(1);
    expect(content).toMatch(/0 100 m\n100 100 l/);
    expect(content).toMatch(/200 100 m\n400 100 l/);
  });

  it("drops outlined letters drawn as shapes", async () => {
    const { doc } = await redacted(await pageWith("110 100 m 120 100 l 115 112 l h f 300 300 20 20 re f"), [box(100, 90, 200, 120)]);
    expect(contentOf(doc)).not.toMatch(/115 112|110 100/);
    expect(contentOf(doc)).toContain("300 300 20 20 re f");
  });

  it("leaves a plain background under the box alone", async () => {
    const { report } = await redacted(await pageWith("0.9 g 0 0 400 400 re f"), [box(100, 90, 200, 120)]);
    expect(report.shapes).toBe(0);
  });
});

describe("pictures", () => {
  const image = (extra: Record<string, unknown>, data: Uint8Array) => (doc: PDFDocument) => ({
    XObject: { Im: doc.context.register(doc.context.stream(data, { Type: "XObject", Subtype: "Image", Width: 64, Height: 32, BitsPerComponent: 8, ...extra } as Parameters<typeof doc.context.stream>[1])) },
  });
  const draw = "q 320 0 0 160 0 0 cm /Im Do Q";
  const darkSquare = box(195, 35, 285, 125);
  const pixel = (data: Uint8Array, x: number, y: number) => [...data.subarray((y * 64 + x) * 3, (y * 64 + x) * 3 + 3)];

  it.each([
    ["JPEG", { ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, JPEG],
    ["JPEG 2000", { ColorSpace: "DeviceRGB", Filter: "JPXDecode" }, JPX],
  ])("wipes the pixels of a %s", async (_, extra, data) => {
    const { doc, report } = await redacted(await pageWith(draw, image(extra, bytesOf(data))), [darkSquare]);
    const images = imagesIn(doc);
    expect(report.pictures).toBe(1);
    expect(images).toHaveLength(1);
    const samples = samplesOf(images[0]);
    expect(samples).toHaveLength(64 * 32 * 3);
    for (let y = 8; y < 24; y++) {
      for (let x = 40; x < 56; x++) {
        expect(pixel(samples, x, y)).toEqual([255, 255, 255]);
      }
    }
    expect(pixel(samples, 4, 16)[0]).toBeGreaterThan(180);
    expect(pixel(samples, 4, 16)[1]).toBeLessThan(40);
  });

  it("keeps a gray JPEG compressed", async () => {
    const seen: number[][] = [];
    const encode: ImageTools["encode"] = async (source) => {
      const { rgba, width } = source as Extract<typeof source, { kind: "pixels" }>;
      seen.push([...rgba.subarray((16 * width + 48) * 4, (16 * width + 48) * 4 + 4)], [...rgba.subarray((16 * width + 4) * 4, (16 * width + 4) * 4 + 3)]);
      return bytesOf(JPEG);
    };
    const source = await pageWith(draw, image({ ColorSpace: "DeviceGray", Filter: "DCTDecode" }, bytesOf(GRAY_JPEG)));
    await redactDocument(source, [{ page: 0, box: darkSquare }], [], [], { ...tools, encode });
    const [picture] = imagesIn(source);
    expect(seen[0]).toEqual([255, 255, 255, 255]);
    expect(Math.abs(seen[1][0] - 230)).toBeLessThan(6);
    expect(new Set(seen[1]).size).toBe(1);
    expect(picture.dict.get(key("Filter"))).toBe(key("DCTDecode"));
    expect(picture.dict.get(key("ColorSpace"))).toBe(key("DeviceRGB"));
  });

  it("keeps repeated pages sharing one copy of their content", async () => {
    const source = await pageWith("BT /F1 12 Tf 20 300 Td (Jane Doe and the rest) Tj ET");
    const [first] = source.getPages();
    for (let copy = 0; copy < 2; copy++) {
      const page = source.addPage([first.getWidth(), first.getHeight()]);
      page.node.set(key("Contents"), first.node.get(key("Contents"))!);
      page.node.set(key("Resources"), first.node.get(key("Resources"))!);
    }
    const covered = box(18, 296, 66, 312);
    const { bytes } = await redacted(source, [0, 1, 2].map((page) => ({ page, box: covered })));
    const pages = (await PDFDocument.load(bytes)).getPages();
    expect(new Set(pages.map((page) => String(page.node.get(key("Contents"))))).size).toBe(1);
    expect(await everythingIn(bytes)).not.toContain("Jane");
  });

  it("makes one copy of a picture that every page draws under the same box", async () => {
    const source = await pageWith(draw, image({ ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, bytesOf(JPEG)));
    const second = source.addPage([400, 400]);
    second.node.set(key("Resources"), source.getPage(0).node.get(key("Resources"))!);
    second.node.set(key("Contents"), source.getPage(0).node.get(key("Contents"))!);
    const marks = [0, 1].map((page) => ({ page, box: darkSquare }));
    expect((await redactDocument(source, marks, [], [], tools)).pictures).toBe(2);
    expect(imagesIn(source)).toHaveLength(1);
    expect([...samplesOf(imagesIn(source)[0]).subarray((16 * 64 + 48) * 3, (16 * 64 + 48) * 3 + 3)]).toEqual([255, 255, 255]);
  });

  it("wipes a one-bit fax scan", async () => {
    const parms = { K: -1, Columns: 64, Rows: 32, BlackIs1: true };
    const { doc } = await redacted(await pageWith(draw, image({ ColorSpace: "DeviceGray", BitsPerComponent: 1, Filter: "CCITTFaxDecode", DecodeParms: parms }, new Uint8Array(Buffer.from(CCITT, "hex")))), [darkSquare]);
    const samples = samplesOf(imagesIn(doc)[0]);
    expect(samples).toHaveLength(8 * 32);
    expect([...samples.subarray(16 * 8, 17 * 8)]).toEqual([0, 0, 255, 255, 255, 255, 255, 255]);
  });

  it("wipes the soft mask too", async () => {
    const mask = new Uint8Array(64 * 32).fill(200);
    const { doc } = await redacted(
      await pageWith(draw, (source) => {
        const smask = source.context.register(source.context.stream(mask, { Type: "XObject", Subtype: "Image", Width: 64, Height: 32, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
        return image({ ColorSpace: "DeviceRGB", Filter: "DCTDecode", SMask: smask }, bytesOf(JPEG))(source);
      }),
      [darkSquare],
    );
    const gray = imagesIn(doc).find((each) => each.dict.lookup(key("ColorSpace")) === key("DeviceGray"))!;
    expect(samplesOf(gray)[16 * 64 + 48]).toBe(0);
    expect(samplesOf(gray)[16 * 64 + 4]).toBe(200);
  });

  it("removes a covered picture completely, inline ones included", async () => {
    const { doc, bytes } = await redacted(await pageWith(`${draw} q 8 0 0 8 380 380 cm BI /W 8 /H 1 /BPC 1 /CS /G ID X EI Q`, image({ ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, bytesOf(JPEG))), [box(-1, -1, 330, 170), box(379, 379, 390, 390)]);
    expect(imagesIn(doc)).toHaveLength(0);
    expect(latin(bytes)).not.toContain("DCTDecode");
  });

  it("wipes part of an inline picture", async () => {
    const { doc } = await redacted(await pageWith("q 80 0 0 80 100 100 cm BI /W 8 /H 8 /BPC 1 /CS /G /F /AHx ID 0000000000000000> EI Q"), [box(100, 100, 140, 180)]);
    expect([...samplesOf(imagesIn(doc)[0])]).toEqual(Array(8).fill(0xf0));
  });

  it("reports a picture that another page still shows", async () => {
    const source = await pageWith(draw, image({ ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, bytesOf(JPEG)));
    const second = source.addPage([400, 400]);
    second.node.set(key("Resources"), source.getPage(0).node.get(key("Resources"))!);
    second.node.set(key("Contents"), source.getPage(0).node.get(key("Contents"))!);
    const { report, doc } = await redacted(source, [darkSquare]);
    expect(report.shared).toBe(true);
    expect(imagesIn(doc)).toHaveLength(2);
    const both = await redacted(source, [darkSquare, box(0, 0, 1, 1)].map((each, page) => ({ page, box: page ? darkSquare : each })));
    expect(both.report.shared).toBe(false);
  });
});

describe("everything around the page", () => {
  it("strips metadata, thumbnails and old values, and reports what still mentions the text", async () => {
    const source = await pageWith("BT /F1 12 Tf 20 300 Td (Jane Doe) Tj ET");
    source.setTitle("Letter to Jane Doe");
    const { context, catalog } = source;
    catalog.set(key("Metadata"), context.register(context.stream("<x>Jane Doe</x>", { Type: "Metadata", Subtype: "XML" })));
    source.getPage(0).node.set(key("Thumb"), context.register(context.stream("Jane Doe")));
    const outlines = context.nextRef();
    const item = context.register(context.obj({ Title: PDFString.of("About Jane  Doe"), Parent: outlines }));
    context.assign(outlines, context.obj({ Type: "Outlines", First: item, Last: item, Count: 1 }));
    catalog.set(key("Outlines"), outlines);
    catalog.set(key("OpenAction"), context.obj({ S: "JavaScript", JS: PDFHexString.fromText("var a = 'jane doe'") }));
    const { bytes, report } = await redacted(source, [box(10, 290, 200, 320)], { phrases: ["Jane Doe"] });
    expect(report.leftovers).toEqual(expect.arrayContaining([{ place: "bookmark", text: "About Jane Doe" }, { place: "script", text: "" }]));
    expect(report.leftovers).toHaveLength(2);
    const all = await everythingIn(bytes);
    expect(all).not.toMatch(/Letter to|<x>|Thumb/);
  });

  it("removes covered comments and whole form fields, wherever else they show", async () => {
    const source = await pageWith("");
    const second = source.addPage([400, 400]);
    const field = source.getForm().createTextField("ssn");
    field.setText("078051120");
    field.addToPage(source.getPage(0), { x: 20, y: 300, width: 100, height: 20 });
    field.addToPage(second, { x: 20, y: 300, width: 100, height: 20 });
    const other = source.getForm().createTextField("other");
    other.setText("stays");
    other.addToPage(second, { x: 20, y: 100, width: 100, height: 20 });
    const note = (rect: number[], text: string) => source.context.register(source.context.obj({ Type: "Annot", Subtype: "Text", Rect: rect, Contents: PDFString.of(text) }));
    const annots = source.getPage(0).node.lookup(key("Annots"), PDFArray);
    annots.push(note([200, 300, 220, 320], "WHISPER"));
    annots.push(note([200, 100, 220, 120], "public note"));
    const { bytes, report, doc } = await redacted(source, [box(10, 290, 230, 330)]);
    const all = await everythingIn(bytes);
    expect(all).not.toMatch(/078051120|WHISPER/);
    expect(all).toContain("stays");
    expect(all).toContain("public note");
    expect(report).toMatchObject({ annotations: 1, fields: 1 });
    expect(doc.getPage(1).node.lookup(key("Annots"), PDFArray).size()).toBe(1);
  });

  it("silences the structure tree above removed text", async () => {
    const source = await pageWith("/P << /MCID 0 >> BDC BT /F1 12 Tf 20 300 Td (aa) Tj ET EMC /P << /MCID 1 >> BDC BT /F1 12 Tf 20 200 Td (bb) Tj ET EMC");
    const { context } = source;
    const page = source.getPage(0).ref;
    const root = context.nextRef();
    const kids = ["SPOKENONE", "SPOKENTWO"].map((text, id) => context.register(context.obj({ Type: "StructElem", S: "P", P: root, Pg: page, K: id, ActualText: PDFString.of(text) })));
    context.assign(root, context.obj({ Type: "StructTreeRoot", K: kids }));
    source.catalog.set(key("StructTreeRoot"), root);
    const all = await everythingIn((await redacted(source, [box(10, 290, 200, 320)])).bytes);
    expect(all).not.toContain("SPOKENONE");
    expect(all).toContain("SPOKENTWO");
  });

  it("swaps an unreadable page for its picture", async () => {
    const { bytes, report, doc } = await redacted(await pageWith("BT /Nope 12 Tf 20 300 Td (SECRET) Tj ET"), [box(10, 290, 200, 320)], { pictures: [{ page: 0, jpeg: bytesOf(JPEG) }] });
    expect(report.unreadable).toEqual([]);
    expect(await everythingIn(bytes)).not.toContain("SECRET");
    expect(imagesIn(doc)[0].dict.lookup(key("Width"))?.toString()).toBe("64");
  });

  it("doesn't write anything for pages without boxes", async () => {
    const source = await pageWith("BT /F1 12 Tf 20 300 Td (one) Tj ET");
    source.addPage([400, 400]).drawText("two");
    const { bytes } = await redacted(source, [{ page: 0, box: box(10, 290, 200, 320) }]);
    expect((await textOn(bytes, 2)).map(({ str }) => str)).toEqual(["two"]);
  });
});

describe("covers", () => {
  it("draws boxes and blurs that say nothing about what was there", async () => {
    const outputs = await Promise.all(
      ["SECRETONE", "OTHERWORD"].map(async (word) => {
        const { bytes } = await redacted(await pageWith(`BT /F1 12 Tf 20 300 Td (${word}) Tj ET`), [box(10, 290, 200, 320)]);
        const doc = await PDFDocument.load(bytes, { updateMetadata: false });
        let seed = 1;
        coverDocument(doc, [{ page: 0, box: box(10, 290, 200, 320), look: "blur" }, { page: 0, box: box(10, 90, 200, 120), look: "black" }], () => (seed = (seed * 16807) % 2147483647) / 2147483647);
        const images = imagesIn(doc);
        expect(images).toHaveLength(1);
        const contents = doc.getPage(0).node.lookup(key("Contents"), PDFArray);
        const last = latin(decodePDFRawStream(contents.lookup(contents.size() - 1, PDFRawStream)).decode());
        expect(last).toContain("0 g 9.75 89.75 190.5 30.5 re f");
        return latin(samplesOf(images[0]));
      }),
    );
    expect(outputs[0]).toBe(outputs[1]);
  });
});

