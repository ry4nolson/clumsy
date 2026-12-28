import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { namesIn } from "../src/lib/contentPlacements";
import { applyPageEdit, extractPages, runPageEditJob } from "../src/lib/pageEdits";
import { openPdf } from "./pdfjsNode";

const key = PDFName.of;
const SIDE = 8;
const BOX = [0, 0, 100, 100];

type Shared = { doc: PDFDocument; resources: PDFDict; ref: PDFRef; images: PDFRef[] };
type Draw = (shared: Shared, page: number) => string;

const marker = (page: number) => `PICTURE-${page}-`;

function image(doc: PDFDocument, page: number) {
  const pixels = marker(page).padEnd(SIDE * SIDE, "x");
  return doc.context.register(doc.context.stream(pixels, { Type: "XObject", Subtype: "Image", Width: SIDE, Height: SIDE, BitsPerComponent: 8, ColorSpace: "DeviceGray" }));
}

const content = (doc: PDFDocument, text: string, dict = {}) => doc.context.register(doc.context.stream(text, dict));

const form = (shared: Shared, text: string, dict = {}) => content(shared.doc, text, { Type: "XObject", Subtype: "Form", BBox: BOX, ...dict });

function put({ doc, resources }: Shared, category: string, name: string, value: PDFRef | PDFDict) {
  const existing = resources.lookup(key(category));
  const dict = existing instanceof PDFDict ? existing : doc.context.obj({});
  dict.set(key(name), value);
  resources.set(key(category), dict);
}

const direct: Draw = (_, page) => `q 50 0 0 50 0 0 cm /Im${page} Do Q`;

async function sharedPdf(pages: number, draw: Draw = direct, tamper: (shared: Shared) => void = () => {}) {
  const doc = await PDFDocument.create();
  const resources = doc.context.obj({}) as PDFDict;
  const shared: Shared = { doc, resources, ref: doc.context.register(resources), images: [] };
  for (let page = 0; page < pages; page += 1) {
    shared.images.push(image(doc, page));
    put(shared, "XObject", `Im${page}`, shared.images[page]);
  }
  for (let page = 0; page < pages; page += 1) {
    const { node } = doc.addPage([100, 100]);
    node.set(key("Resources"), shared.ref);
    node.set(key("Contents"), content(doc, draw(shared, page)));
  }
  tamper(shared);
  return doc.save({ useObjectStreams: false });
}

async function picturesIn(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) => {
      if (!(object instanceof PDFRawStream) || object.dict.lookup(key("Subtype")) !== key("Image")) {
        return [];
      }
      const found = /^PICTURE-(\d+)-/.exec(new TextDecoder("latin1").decode(decodePDFRawStream(object).decode()));
      return found ? [Number(found[1])] : [];
    })
    .sort((a, b) => a - b);
}

async function operations(bytes: Uint8Array, page: number) {
  const doc = await openPdf(bytes);
  try {
    return (await (await doc.getPage(page + 1)).getOperatorList()).fnArray;
  } finally {
    await doc.loadingTask.destroy();
  }
}

const leftovers = async (bytes: Uint8Array, pages: number[]) => (await runPageEditJob({ op: "edit", bytes, edit: { kind: "delete", pages } })).leftoverImages;

const firstPage = (shared: Shared) => shared.doc.getPage(0).node;

const ways: Record<string, Draw> = {
  directly: direct,
  "through a form that points at the shared dictionary": (shared, page) => {
    put(shared, "XObject", `Fm${page}`, form(shared, direct(shared, page), { Resources: shared.ref }));
    return `/Fm${page} Do`;
  },
  "through a form with no resources of its own": (shared, page) => {
    put(shared, "XObject", `Fm${page}`, form(shared, direct(shared, page)));
    return `/Fm${page} Do`;
  },
  "through a soft mask": (shared, page) => {
    const group = form(shared, direct(shared, page), { Resources: shared.ref, Group: { S: "Transparency", CS: "DeviceGray" } });
    put(shared, "ExtGState", `Gs${page}`, shared.doc.context.obj({ SMask: { S: "Luminosity", G: group } }) as PDFDict);
    return `/Gs${page} gs 0 0 100 100 re f`;
  },
  "through a tiling pattern": (shared, page) => {
    const tile = { PatternType: 1, PaintType: 1, TilingType: 1, BBox: BOX, XStep: 100, YStep: 100, Resources: shared.ref };
    put(shared, "Pattern", `Pa${page}`, content(shared.doc, direct(shared, page), tile));
    return `/Pattern cs /Pa${page} scn 0 0 100 100 re f`;
  },
  "through a Type 3 font's glyph": (shared, page) => {
    const glyph = content(shared.doc, `100 0 d0 ${direct(shared, page)}`);
    const font = { Type: "Font", Subtype: "Type3", FontBBox: BOX, FontMatrix: [0.01, 0, 0, 0.01, 0, 0], FirstChar: 65, LastChar: 65, Widths: [100], CharProcs: { a: glyph }, Encoding: { Type: "Encoding", Differences: [65, key("a")] } };
    put(shared, "Font", `Fo${page}`, shared.doc.context.register(shared.doc.context.obj(font)));
    return `BT /Fo${page} 12 Tf (A) Tj ET`;
  },
};

describe("pages that share one resource dictionary", () => {
  it.each(Object.entries(ways))("drops the other pages' images when a page draws its own %s", async (_, draw) => {
    const bytes = await sharedPdf(4, draw);
    expect(await picturesIn(bytes)).toEqual([0, 1, 2, 3]);
    const deleted = await applyPageEdit(bytes, { kind: "delete", pages: [1] });
    expect(await picturesIn(deleted)).toEqual([0, 2, 3]);
    expect(await operations(deleted, 1)).toEqual(await operations(bytes, 2));
    const extracted = await extractPages(bytes, [2]);
    expect(await picturesIn(extracted)).toEqual([2]);
    expect(await operations(extracted, 0)).toEqual(await operations(bytes, 2));
  });

  it("handles a dictionary inherited from the page tree", async () => {
    const bytes = await sharedPdf(3, direct, ({ doc, ref }) => {
      doc.getPages().forEach((page) => page.node.delete(key("Resources")));
      doc.catalog.Pages().set(key("Resources"), ref);
    });
    expect(await picturesIn(await applyPageEdit(bytes, { kind: "delete", pages: [0] }))).toEqual([1, 2]);
  });

  it("handles pages with their own dictionaries that share one list of images", async () => {
    const bytes = await sharedPdf(3, direct, ({ doc, resources }) => {
      const images = doc.context.register(resources.lookup(key("XObject"), PDFDict));
      doc.getPages().forEach((page) => page.node.set(key("Resources"), doc.context.obj({ XObject: images })));
    });
    expect(await picturesIn(await extractPages(bytes, [1]))).toEqual([1]);
  });

  it("leaves the original bytes alone, so undo brings the page and its image back", async () => {
    const bytes = await sharedPdf(3);
    const before = bytes.slice();
    const { original } = await runPageEditJob({ op: "edit", bytes, edit: { kind: "delete", pages: [1] } });
    expect(original).toEqual(before);
    expect(await picturesIn(original!)).toEqual([0, 1, 2]);
  });

  it("leaves shared dictionaries alone when no page is removed", async () => {
    const moved = await PDFDocument.load(await applyPageEdit(await sharedPdf(2), { kind: "move", pages: [1], to: 0 }));
    expect(moved.getPages().map((page) => page.node.lookup(key("Resources"), PDFDict).lookup(key("XObject"), PDFDict).keys().length)).toEqual([2, 2]);
  });
});

describe("annotations and forms that point at the shared dictionary", () => {
  const appearance = (shared: Shared, page: number) => form(shared, direct(shared, page), { Resources: shared.ref });

  it("trims appearances, appearance states, and button icons", async () => {
    const bytes = await sharedPdf(6, direct, (shared) => {
      const { context } = shared.doc;
      const stamp = context.obj({ Type: "Annot", Subtype: "Stamp", Rect: BOX, AP: { N: appearance(shared, 3) } });
      const box = context.obj({ Type: "Annot", Subtype: "Widget", FT: "Btn", Rect: BOX, AS: "On", AP: { N: { On: appearance(shared, 4) } } });
      const button = context.obj({ Type: "Annot", Subtype: "Widget", FT: "Btn", Rect: BOX, MK: { I: appearance(shared, 5) } });
      firstPage(shared).set(key("Annots"), context.obj([stamp, box, button].map((annotation) => context.register(annotation))));
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([0, 3, 4, 5]);
  });

  it("keeps what an appearance or icon with no resources of its own names", async () => {
    const bytes = await sharedPdf(4, direct, (shared) => {
      const { context } = shared.doc;
      const stamp = context.obj({ Type: "Annot", Subtype: "Stamp", Rect: BOX, AP: { N: form(shared, direct(shared, 2)) } });
      const button = context.obj({ Type: "Annot", Subtype: "Widget", FT: "Btn", Rect: BOX, MK: { I: form(shared, direct(shared, 3)) } });
      firstPage(shared).set(key("Annots"), context.obj([stamp, button].map((annotation) => context.register(annotation))));
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([0, 2, 3]);
  });

  it("drops images from the form's default resources but keeps its fonts", async () => {
    const bytes = await sharedPdf(3, direct, (shared) => {
      const { context } = shared.doc;
      put(shared, "Font", "Helv", context.register(context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" })));
      const field = context.register(context.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: "name", Rect: BOX, DA: "/Helv 12 Tf" }));
      firstPage(shared).set(key("Annots"), context.obj([field]));
      shared.doc.catalog.set(key("AcroForm"), context.obj({ Fields: [field], DR: shared.ref }));
    });
    const extracted = await extractPages(bytes, [0]);
    expect(await picturesIn(extracted)).toEqual([0]);
    const defaults = (await PDFDocument.load(extracted)).catalog.lookup(key("AcroForm"), PDFDict).lookup(key("DR"), PDFDict);
    expect(defaults.lookup(key("Font"), PDFDict).has(key("Helv"))).toBe(true);
  });
});

describe("what an appearance keeps without naming it", () => {
  const EMPTY_FIELD = "/Tx BMC EMC";
  const helvetica = (shared: Shared) => shared.doc.context.register(shared.doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
  const addField = (shared: Shared, entries: Record<string, PDFRef | PDFDict>) => {
    const { context } = shared.doc;
    const field = context.register(context.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: "name", Rect: BOX, DA: PDFString.of("/Helv 12 Tf"), ...entries }));
    firstPage(shared).set(key("Annots"), context.obj([field]));
    shared.doc.catalog.set(key("AcroForm"), context.obj({ Fields: [field] }));
  };
  const fieldIn = async (bytes: Uint8Array) => {
    const doc = await PDFDocument.load(bytes);
    return doc.getPage(0).node.lookup(key("Annots"), PDFArray).lookup(0, PDFDict);
  };
  const resourcesOf = (stream: PDFStream) => stream.dict.lookup(key("Resources"), PDFDict);
  const hasFont = (resources: PDFDict) => resources.lookup(key("Font"), PDFDict).has(key("Helv"));

  it("keeps an empty field's font, which only its /DA names, and still drops the images", async () => {
    const bytes = await sharedPdf(3, direct, (shared) => {
      put(shared, "Font", "Helv", helvetica(shared));
      addField(shared, { AP: shared.doc.context.obj({ N: form(shared, EMPTY_FIELD, { Resources: shared.ref }) }) });
    });
    const extracted = await extractPages(bytes, [0]);
    const appearance = (await fieldIn(extracted)).lookup(key("AP"), PDFDict).lookup(key("N"), PDFStream);
    expect(hasFont(resourcesOf(appearance))).toBe(true);
    expect(await picturesIn(extracted)).toEqual([0]);
  });

  it("keeps the fonts of a form inside an icon that the page draws too", async () => {
    const bytes = await sharedPdf(3, (shared, page) => (page === 0 ? "/Inner Do" : direct(shared, page)), (shared) => {
      put(shared, "Font", "Helv", helvetica(shared));
      const inner = form(shared, "/Im0 Do", { Resources: shared.ref });
      put(shared, "XObject", "Inner", inner);
      addField(shared, { MK: shared.doc.context.obj({ I: form(shared, "/Inner Do", { Resources: { XObject: { Inner: inner } } }) }) });
    });
    const extracted = await extractPages(bytes, [0]);
    const icon = (await fieldIn(extracted)).lookup(key("MK"), PDFDict).lookup(key("I"), PDFStream);
    expect(hasFont(resourcesOf(resourcesOf(icon).lookup(key("XObject"), PDFDict).lookup(key("Inner"), PDFStream)))).toBe(true);
    expect(await picturesIn(extracted)).toEqual([0]);
  });

  it("keeps the fonts of a field that no page shows", async () => {
    const bytes = await sharedPdf(2, direct, (shared) => {
      put(shared, "Font", "Helv", helvetica(shared));
      addField(shared, { AP: shared.doc.context.obj({ N: form(shared, EMPTY_FIELD, { Resources: shared.ref }) }) });
      firstPage(shared).delete(key("Annots"));
    });
    const doc = await PDFDocument.load(await applyPageEdit(bytes, { kind: "delete", pages: [1] }));
    const field = doc.catalog.lookup(key("AcroForm"), PDFDict).lookup(key("Fields"), PDFArray).lookup(0, PDFDict);
    expect(hasFont(resourcesOf(field.lookup(key("AP"), PDFDict).lookup(key("N"), PDFStream)))).toBe(true);
  });

  it("keeps what an unnamed Type 3 font and soft mask draw", async () => {
    const bytes = await sharedPdf(4, direct, (shared) => {
      const { context } = shared.doc;
      const glyph = content(shared.doc, "100 0 d0 /Im2 Do");
      put(shared, "Font", "Drawn", context.register(context.obj({ Type: "Font", Subtype: "Type3", FontBBox: BOX, CharProcs: { a: glyph } })));
      put(shared, "ExtGState", "Masked", context.obj({ SMask: { S: "Luminosity", G: form(shared, "/Im3 Do") } }) as PDFDict);
      addField(shared, { AP: context.obj({ N: form(shared, EMPTY_FIELD, { Resources: shared.ref }) }) });
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([0, 2, 3]);
  });

  it("drops an unused image that shares its name with a kept font", async () => {
    const bytes = await sharedPdf(2, direct, (shared) => {
      put(shared, "Font", "Im1", helvetica(shared));
      addField(shared, { AP: shared.doc.context.obj({ N: form(shared, EMPTY_FIELD, { Resources: shared.ref }) }) });
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([0]);
  });
});

describe("finding the names a page uses", () => {
  const names = (text: string) => [...namesIn(Uint8Array.from(text, (char) => char.charCodeAt(0)))];

  it("skips strings and comments and decodes escapes", () => {
    expect(names("/A#20B Do (/Text \\) /More) Tj % /Comment\n<</K [/V]>> BDC <2F41> Tj")).toEqual(["A B", "K", "V"]);
  });

  it("counts every name after an inline image, since its end is a guess", () => {
    expect(names("BI /W 1 ID \x00 EI ( \x01 EI Q /Im0 Do")).toContain("Im0");
  });

  it("matches escaped names and drops an image named only inside a string", async () => {
    const bytes = await sharedPdf(3, (shared, page) => {
      put(shared, "XObject", `My Pic ${page}`, shared.images[page]);
      return page === 0 ? "/My#20Pic#200 Do (/Im1 Do) Tj" : direct(shared, page);
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([0]);
  });

  it("matches names with bytes outside ASCII", async () => {
    const bytes = await sharedPdf(2, (shared, page) => {
      shared.resources.lookup(key("XObject"), PDFDict).delete(key(`Im${page}`));
      put(shared, "XObject", `Pic#8${page}`, shared.images[page]);
      return `/Pic${String.fromCharCode(0x80 + page)} Do`;
    });
    expect(await picturesIn(await extractPages(bytes, [1]))).toEqual([1]);
  });

  it("keeps an image whose name runs from one content stream into the next", async () => {
    const bytes = await sharedPdf(3, direct, (shared) => firstPage(shared).set(key("Contents"), shared.doc.context.obj([content(shared.doc, "/Im"), content(shared.doc, "0 Do")])));
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([0]);
  });

  it("keeps the page's image when a form has something else under the same name", async () => {
    const bytes = await sharedPdf(2, (shared, page) => {
      const font = shared.doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" });
      put(shared, "XObject", `Fm${page}`, form(shared, direct(shared, page), { Resources: { Font: { [`Im${page}`]: font } } }));
      return `/Fm${page} Do`;
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([0]);
  });

  const own = 7;
  const withOwnImage: Record<string, (shared: Shared, resources: { XObject: Record<string, PDFRef> }) => PDFRef> = {
    "a form": (shared, resources) => form(shared, "/Im0 Do", { Resources: resources }),
    "a form with no resources inside that form": (shared, { XObject }) => form(shared, "/Inner Do", { Resources: { XObject: { ...XObject, Inner: form(shared, "/Im0 Do") } } }),
  };

  it.each(Object.entries(withOwnImage))("drops a removed page's image that shares its name with one of its own: %s", async (_, build) => {
    const drawn = (shared: Shared) => build(shared, { XObject: { Im0: image(shared.doc, own) } });
    const onPage = await sharedPdf(2, (shared, page) => (page === 0 ? direct(shared, page) : "/Fm Do"), (shared) => put(shared, "XObject", "Fm", drawn(shared)));
    expect(await picturesIn(await applyPageEdit(onPage, { kind: "delete", pages: [0] }))).toEqual([own]);
    expect(await leftovers(onPage, [0])).toBe(false);
    const inStamp = await sharedPdf(2, direct, (shared) => {
      const stamp = shared.doc.context.obj({ Type: "Annot", Subtype: "Stamp", Rect: BOX, AP: { N: drawn(shared) } });
      shared.doc.getPage(1).node.set(key("Annots"), shared.doc.context.obj([stamp]));
    });
    expect(await picturesIn(await applyPageEdit(inStamp, { kind: "delete", pages: [0] }))).toEqual([1, own]);
    expect(await leftovers(inStamp, [0])).toBe(false);
  });

  it("finds an image in the form that drew it when the form itself comes from the page", async () => {
    const bytes = await sharedPdf(3, (shared, page) => (page === 0 ? "/Outer Do" : direct(shared, page)), (shared) => {
      put(shared, "XObject", "Borrowed", form(shared, "/Picture Do"));
      put(shared, "XObject", "Outer", form(shared, "/Borrowed Do", { Resources: { XObject: { Picture: shared.images[2] } } }));
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([2]);
  });

  it.each(["/Outer Do /Middle Do", "/Middle Do /Outer Do"])("finds an image through every route to the form that draws it: %s", async (text) => {
    const bytes = await sharedPdf(3, (shared, page) => (page === 0 ? text : direct(shared, page)), (shared) => {
      const inner = form(shared, "/Hidden Do");
      const middle = form(shared, "/Inner Do", { Resources: { XObject: { Inner: inner } } });
      put(shared, "XObject", "Middle", middle);
      put(shared, "XObject", "Outer", form(shared, "/Middle Do", { Resources: { XObject: { Middle: middle, Hidden: shared.images[2] } } }));
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([2]);
  });

  it("handles forms nested a thousand deep", async () => {
    const depth = 1000;
    const bytes = await sharedPdf(2, (shared, page) => (page === 0 ? "/Deep0 Do" : direct(shared, page)), (shared) => {
      let next = shared.images[0];
      for (let level = depth; level >= 0; level -= 1) {
        next = form(shared, `/Deep${level + 1} Do`, { Resources: { XObject: { [`Deep${level + 1}`]: next } } });
      }
      put(shared, "XObject", "Deep0", next);
    });
    expect(await picturesIn(await extractPages(bytes, [0]))).toEqual([0]);
  });

  it("survives a form that draws itself and forms that draw each other", async () => {
    const bytes = await sharedPdf(3, (shared, page) => {
      put(shared, "XObject", `Loop${page}`, form(shared, `/Loop${page} Do /There${page} Do`, { Resources: shared.ref }));
      put(shared, "XObject", `There${page}`, form(shared, `/Back${page} Do`));
      put(shared, "XObject", `Back${page}`, form(shared, `/There${page} Do ${direct(shared, page)}`));
      return `/Loop${page} Do`;
    });
    expect(await picturesIn(await extractPages(bytes, [1]))).toEqual([1]);
  });
});

describe("pages that can't be read", () => {
  const compressed = (shared: Shared, bytes: Uint8Array, dict = {}) =>
    shared.doc.context.register(PDFRawStream.of(shared.doc.context.obj({ Filter: "FlateDecode", ...dict }) as PDFDict, bytes));
  const damaged: Record<string, (shared: Shared) => PDFRef> = {
    "a damaged stream": (shared) => compressed(shared, deflateSync(direct(shared, 0)).subarray(0, 12)),
    "a filter Clumsy doesn't know": (shared) => compressed(shared, Buffer.from("??"), { Filter: "Mystery" }),
    "a predictor": (shared) => compressed(shared, deflateSync(Buffer.from(`\0${direct(shared, 0)}`)), { DecodeParms: { Predictor: 12, Columns: direct(shared, 0).length } }),
    "a filter under its short name": (shared) => shared.doc.context.register(PDFRawStream.of(shared.doc.context.obj({ F: "FlateDecode" }) as PDFDict, deflateSync(direct(shared, 0)))),
  };

  it.each(Object.entries(damaged))("keeps everything and says so for %s", async (_, stream) => {
    const bytes = await sharedPdf(3, direct, (shared) => firstPage(shared).set(key("Contents"), stream(shared)));
    const { bytes: saved, leftoverImages } = await runPageEditJob({ op: "edit", bytes, edit: { kind: "delete", pages: [1] } });
    expect(leftoverImages).toBe(true);
    expect(await picturesIn(saved)).toEqual([0, 1, 2]);
    expect((await runPageEditJob({ op: "extract", bytes, pages: [0] })).leftoverImages).toBe(true);
    expect((await runPageEditJob({ op: "extract", bytes, pages: [2] })).leftoverImages).toBe(false);
  });

  it("keeps everything for an unreadable form with no resources of its own", async () => {
    const bytes = await sharedPdf(2, (shared, page) => {
      put(shared, "XObject", `Fm${page}`, compressed(shared, Buffer.from("??"), { Subtype: "Form", BBox: BOX }));
      return `/Fm${page} Do`;
    });
    expect(await picturesIn(await applyPageEdit(bytes, { kind: "delete", pages: [1] }))).toEqual([0, 1]);
    expect(await leftovers(bytes, [1])).toBe(true);
  });

  it("keeps the page's images for an unreadable form that has resources of its own", async () => {
    const bytes = await sharedPdf(3, (shared, page) => {
      const unreadable = compressed(shared, Buffer.from("??"), { Filter: "Mystery", Subtype: "Form", BBox: BOX, Resources: {} });
      put(shared, "XObject", `Fm${page}`, form(shared, `/Bad${page} Do`, { Resources: { XObject: { [`Bad${page}`]: unreadable } } }));
      return `/Fm${page} Do`;
    });
    expect(await picturesIn(await applyPageEdit(bytes, { kind: "delete", pages: [1] }))).toEqual([0, 1, 2]);
    expect(await leftovers(bytes, [1])).toBe(true);
  });

  it("keeps what the page's other entries draw for an unreadable form", async () => {
    const bytes = await sharedPdf(3, direct, (shared) => {
      const unreadable = compressed(shared, Buffer.from("??"), { Filter: "Mystery", Subtype: "Form", BBox: BOX, Resources: {} });
      const other = form(shared, "/Im1 Do", { Resources: shared.ref });
      firstPage(shared).set(key("Resources"), shared.doc.context.obj({ XObject: { Bad: unreadable, Other: other } }));
      firstPage(shared).set(key("Contents"), content(shared.doc, "/Bad Do"));
    });
    const { bytes: saved, leftoverImages } = await runPageEditJob({ op: "extract", bytes, pages: [0] });
    expect(await picturesIn(saved)).toEqual([1]);
    expect(leftoverImages).toBe(true);
  });

  it("says nothing when the unreadable page can't reach a removed page's image", async () => {
    const bytes = await sharedPdf(3, direct, (shared) => {
      const { context } = shared.doc;
      shared.doc.getPages().forEach((page, index) => page.node.set(key("Resources"), context.obj({ XObject: { [`Im${index}`]: shared.images[index] } })));
      firstPage(shared).set(key("Contents"), damaged["a damaged stream"](shared));
    });
    expect(await leftovers(bytes, [1])).toBe(false);
    expect(await picturesIn(await applyPageEdit(bytes, { kind: "delete", pages: [1] }))).toEqual([0, 2]);
  });

  it("says nothing about an empty page", async () => {
    const bytes = await sharedPdf(2, direct, (shared) => firstPage(shared).set(key("Contents"), compressed(shared, new Uint8Array())));
    expect(await leftovers(bytes, [1])).toBe(false);
    expect(await picturesIn(await applyPageEdit(bytes, { kind: "delete", pages: [1] }))).toEqual([]);
  });
});
