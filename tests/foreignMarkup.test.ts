import { describe, expect, it } from "vitest";
import { OPS } from "pdfjs-dist";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { movedMarkup, removedMarkup, type Markup } from "../src/lib/markup";
import { idOfRef, readAnnotations, readMarkup, readSubjects } from "../src/lib/markupPdf";
import { assembleRows, type AnnotationRecord } from "../src/lib/markupSources";
import { commentIn, contentsWith, readsAsValue } from "../src/lib/measureComment";
import { pageScaleOf, viewportsOf } from "../src/lib/measurePdf";
import { groupRows, rowTotals, summaryCsv } from "../src/lib/markupRows";
import { writeAnnotations } from "../src/lib/notesPdf";
import type { StickyNote } from "../src/lib/notes";
import { onlyAnnotations } from "../src/lib/textBoxOverlay";
import { openPdf } from "./pdfjsNode";

const date = "D:20270104120000Z";
const text = (value: string) => PDFHexString.fromText(value);
const key = (value: string) => PDFName.of(value);

type Fields = Record<string, unknown>;

const format = (unit: string, factor: number, display: string, denominator?: number) => ({ U: PDFString.of(unit), C: factor, F: display, ...(denominator && { D: denominator }) });

const wholeInches = () => ({
  Type: "Measure",
  Subtype: "RL",
  R: PDFString.of(`0.125 in = 1 ft' in"`),
  X: [format("ft", 1 / 9, "D", 100)],
  D: [format("ft", 1, "T"), format("in", 12, "F", 1)],
  A: [format("sq ft", 1, "D", 100)],
});

const length = (y: number, fields: Fields = {}) => ({ Subtype: "Line", IT: "LineDimension", Rect: [90, y - 10, 160, y + 10], L: [100, y, 145, y], C: [1, 0, 0], Measure: wholeInches(), Contents: text(`5'-0"`), ...fields });
const rectangle = (fields: Fields = {}) => ({ Subtype: "Square", Rect: [80, 280, 170, 420], C: [0, 0, 1], ...fields });
const polylength = (fields: Fields = {}) => ({
  Subtype: "PolyLine",
  IT: "PolyLineDimension",
  Rect: [90, 90, 330, 210],
  Vertices: [100, 100, 190, 100, 190, 190],
  C: [1, 0, 0],
  IC: [1, 0, 0],
  LE: ["OpenArrow", "OpenArrow"],
  Measure: wholeInches(),
  Contents: text(`20'-0"`),
  ...fields,
});

async function pdfWith(build: (context: PDFDocument["context"], refs: PDFRef[]) => Fields[], page: Fields = {}) {
  const doc = await PDFDocument.create();
  const { node } = doc.addPage([612, 792]);
  const { context } = doc;
  const refs = Array.from({ length: 8 }, () => context.nextRef());
  const annotations = build(context, refs);
  annotations.forEach((fields, index) => context.assign(refs[index], context.obj({ Type: "Annot", F: 4, ...fields } as never)));
  node.set(key("Annots"), context.obj(refs.slice(0, annotations.length)));
  for (const [name, value] of Object.entries(page)) {
    node.set(key(name), context.obj(value as never));
  }
  return { bytes: await doc.save({ useObjectStreams: false }), refs };
}

async function opened(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const page = doc.context.lookup(doc.getPage(0).ref, PDFDict);
  const annots = page.lookup(key("Annots"), PDFArray).asArray() as PDFRef[];
  return { doc, page, annots, at: (ref: PDFRef) => doc.context.lookup(ref, PDFDict) };
}

const read = async (bytes: Uint8Array) => readMarkup(await PDFDocument.load(bytes));
const textOf = (dict: PDFDict, name: string) => dict.lookupMaybe(key(name), PDFString, PDFHexString)?.decodeText();
const names = (dict: PDFDict, name: string) => dict.lookupMaybe(key(name), PDFArray)?.asArray().map((value) => (value as PDFName).decodeText());
const numbers = (dict: PDFDict, name: string) => dict.lookupMaybe(key(name), PDFArray)?.asArray().map((value) => (value as PDFNumber).asNumber());

function appearance(dict: PDFDict) {
  const stream = dict.lookup(key("AP"), PDFDict).lookup(key("N"), PDFStream);
  return Buffer.from(stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents()).toString("latin1");
}

const find = (markup: Markup[], ref: PDFRef) => markup.find(({ id }) => id === idOfRef(ref))!;
const move = (markup: Markup) => movedMarkup(markup, 10, 0, date);
const remove = (markup: Markup) => removedMarkup(markup, date)!;

const noteRemoval = (ref: PDFRef): StickyNote => ({ id: idOfRef(ref), pageIndex: 0, rect: [0, 0, 20, 20], text: "", color: null, date, fresh: false, deleted: true });

describe("deleting grouped markup", () => {
  const grouped = (lead: Fields = {}) =>
    pdfWith((_, [first, second, third, reply, status]) => [
      rectangle({ NM: PDFString.of("lead"), T: text("Sam"), Contents: text("Check these"), Subj: text("Room"), M: PDFString.of("D:2026"), GroupNesting: ["Group 1", "lead", "two", "three"], ...lead }),
      length(300, { NM: PDFString.of("two"), IRT: first, RT: "Group", Contents: undefined, C: undefined }),
      length(330, { NM: PDFString.of("three"), IRT: first, RT: "Group" }),
      { Subtype: "Text", Rect: [0, 0, 20, 20], IRT: first, Contents: text("A real reply") },
      { Subtype: "Text", Rect: [0, 0, 20, 20], IRT: second, F: 2, StateModel: PDFString.of("Review"), State: PDFString.of("Accepted") },
      { Subtype: "Text", Rect: [0, 0, 20, 20], IRT: third && reply && status && reply, Contents: text("A reply to the reply") },
    ]);

  it("keeps the rest grouped under the first one left, with the lead's details", async () => {
    const { bytes, refs } = await grouped();
    const saved = await writeAnnotations(bytes, [], [remove(find(await read(bytes), refs[0]))]);
    const { annots, at } = await opened(saved);
    expect(annots).toEqual([refs[1], refs[2], refs[4]]);
    const lead = at(refs[1]);
    expect([lead.has(key("IRT")), lead.has(key("RT"))]).toEqual([false, false]);
    expect([textOf(lead, "T"), textOf(lead, "Contents"), textOf(lead, "M"), textOf(lead, "Subj")]).toEqual(["Sam", "Check these", "D:2026", undefined]);
    expect(numbers(lead, "C")).toEqual([0, 0, 1]);
    expect(names(lead, "GroupNesting")).toEqual(["Group 1", "two", "three"]);
    expect(at(refs[2]).get(key("IRT"))).toBe(refs[1]);
    expect(at(refs[2]).get(key("RT"))).toBe(key("Group"));
    expect(textOf(at(refs[2]), "Contents")).toBe(`5'-0"`);
    expect(at(refs[4]).get(key("IRT"))).toBe(refs[1]);
  });

  it("deletes one after another down to an ordinary markup", async () => {
    const { bytes, refs } = await grouped();
    const once = await writeAnnotations(bytes, [], [remove(find(await read(bytes), refs[0]))]);
    const twice = await writeAnnotations(once, [], [remove(find(await read(once), refs[1]))]);
    const { annots, at } = await opened(twice);
    expect(annots).toEqual([refs[2]]);
    expect(at(refs[2]).has(key("IRT")) || at(refs[2]).has(key("RT")) || at(refs[2]).has(key("GroupNesting"))).toBe(false);
    expect(await read(twice)).toHaveLength(1);
  });

  it("passes on a measurement's comment but not its value", async () => {
    const { bytes, refs } = await pdfWith((_, [first]) => [length(300, { Contents: text(`Verify\r5'-0"`) }), rectangle({ IRT: first, RT: "Group" })]);
    const saved = await writeAnnotations(bytes, [], [remove(find(await read(bytes), refs[0]))]);
    expect(textOf((await opened(saved)).at(refs[1]), "Contents")).toBe("Verify");
  });

  it("handles a note that leads a group or belongs to one", async () => {
    const note = (fields: Fields = {}) => ({ Subtype: "Text", Rect: [0, 0, 20, 20], ...fields });
    const leading = await pdfWith((_, [first]) => [note({ T: text("Sam") }), rectangle({ IRT: first, RT: "Group" }), note({ IRT: first })]);
    const led = await opened(await writeAnnotations(leading.bytes, [noteRemoval(leading.refs[0])], []));
    expect(led.annots).toEqual([leading.refs[1]]);
    expect(textOf(led.at(leading.refs[1]), "T")).toBe("Sam");

    const member = await pdfWith((_, [first]) => [
      rectangle({ GroupNesting: ["Group", "one", "two", "three"], NM: PDFString.of("one") }),
      note({ IRT: first, RT: "Group", NM: PDFString.of("two") }),
      rectangle({ IRT: first, RT: "Group", NM: PDFString.of("three") }),
    ]);
    const left = await opened(await writeAnnotations(member.bytes, [noteRemoval(member.refs[1])], []));
    expect(left.annots).toEqual([member.refs[0], member.refs[2]]);
    expect(names(left.at(member.refs[0]), "GroupNesting")).toEqual(["Group", "one", "three"]);
    expect(left.at(member.refs[2]).get(key("IRT"))).toBe(member.refs[0]);
  });

  it("gives a count's subject to its new lead", async () => {
    const dot = (fields: Fields = {}) => ({ Subtype: "Polygon", IT: "PolygonCount", Rect: [0, 0, 10, 10], Vertices: [0, 0, 10, 0, 10, 10], ...fields });
    const { bytes, refs } = await pdfWith((_, [first]) => [dot({ Subj: text("Outlet"), Contents: text("Outlet\r3") }), dot({ IRT: first, RT: "Group" }), dot({ IRT: first, RT: "Group", Subj: text("Outlet") })]);
    const { at } = await opened(await writeAnnotations(bytes, [noteRemoval(refs[0])], []));
    expect(textOf(at(refs[1]), "Subj")).toBe("Outlet");
  });
});

describe("comments on measurements", () => {
  it.each([
    ["Verify in field\r5'-0\"", "Verify in field"],
    [`5'-0"`, null],
    [`5' 0"`, null],
    ["Verify in field", "Verify in field"],
    ["Verify\nin field\n1.52 m", "Verify\nin field"],
    ["", null],
  ])("reads %j", async (contents, comment) => {
    const { bytes } = await pdfWith(() => [length(300, { Contents: text(contents), RC: text("<p>old</p>") })]);
    const [found] = await read(bytes);
    expect(found.comment).toBe(comment);
    const saved = await writeAnnotations(bytes, [], [move(found)]);
    const { annots, at } = await opened(saved);
    expect(textOf(at(annots[0]), "Contents")).toBe(comment ? `${comment}\r5' 0"` : `5' 0"`);
    expect(at(annots[0]).has(key("RC"))).toBe(contents === "");
    expect((await read(saved))[0].comment).toBe(comment);
    expect(Buffer.from(appearance(at(annots[0]))).toString()).not.toContain(Buffer.from("Verify").toString("hex").toUpperCase());
  });

  it("tells a value of the measurement's own kind from words", () => {
    const yes: Array<[string, Parameters<typeof readsAsValue>[1]]> = [
      [`14'-6 1/2"`, "measure-length"],
      ["14’ 6”", "measure-path"],
      ["3 1/2 in", "measure-length"],
      ["1,234.50 mm", "measure-length"],
      ["120.5 sq ft", "measure-area"],
      ["120 SF", "measure-area"],
      ["12.00 m²", "measure-area"],
      ["4.25 cu yd", "measure-volume"],
      ["3 m³", "measure-volume"],
      ["45.0°", "measure-angle"],
      ["45 deg", "measure-angle"],
    ];
    const no: typeof yes = [
      ["12", "measure-length"],
      ["Door 3", "measure-length"],
      ["10 ft clear", "measure-length"],
      ["120 sq ft", "measure-length"],
      [`8'-0"`, "measure-area"],
      ["45°", "measure-length"],
    ];
    expect(yes.filter(([value, kind]) => !readsAsValue(value, kind))).toEqual([]);
    expect(no.filter(([value, kind]) => readsAsValue(value, kind))).toEqual([]);
  });

  it("keeps a comment that ends in a dimension once Clumsy has written the value after it", () => {
    const contents = contentsWith(`Mount at\r8'-0"`, `5' 0"`);
    expect(commentIn(contents, "measure-length", `5' 0"`)).toBe(`Mount at\r8'-0"`);
  });

  it("shows the comment in the list", async () => {
    const { bytes } = await pdfWith(() => [length(300, { Contents: text(`Verify in field\r5'-0"`) })]);
    expect((await rowsOf(bytes)).map((row) => [row.type, row.comment, row.measure?.value])).toEqual([["Length", "Verify in field", `5' 0"`]]);
  });
});

async function rowsOf(bytes: Uint8Array) {
  const file = await PDFDocument.load(bytes);
  const { markup, measured, own } = readAnnotations(file);
  const annotations = (await (await openPdf(bytes)).getPage(1).then((page) => page.getAnnotations())).map((record) => ({ ...record, pageIndex: 0 })) as AnnotationRecord[];
  return assembleRows({
    annotations,
    subjects: readSubjects(file),
    clumsy: markup,
    clumsyFileIds: new Set(markup.map(({ id }) => id)),
    measured,
    own,
    noteChanges: [],
    editors: [],
    pageLabels: null,
    author: "",
    time: () => null,
  });
}

describe("one malformed annotation", () => {
  it("doesn't hide the others", async () => {
    const { bytes, refs } = await pdfWith(() => [
      { Subtype: "Line", Rect: [0, 0, 50, 50], L: [0, 0, 50, 50], LE: "None", Subj: text("Broken") },
      { Subtype: "Square", Rect: "Nope", Subj: 12 },
      length(300, { Subj: text("Wall") }),
    ]);
    const doc = await PDFDocument.load(bytes);
    expect(readMarkup(doc).map(({ id }) => id)).toEqual([idOfRef(refs[2])]);
    expect(readSubjects(doc)).toEqual({ [idOfRef(refs[0])]: "Broken", [idOfRef(refs[2])]: "Wall" });
    const saved = await writeAnnotations(bytes, [], [remove(readMarkup(doc)[0])]);
    expect((await opened(saved)).annots).toEqual(refs.slice(0, 2));
  });

  it("doesn't hide the page's scale", async () => {
    const { bytes } = await pdfWith(() => [], { VP: [{ BBox: "Nope" }, 4, { BBox: [0, 0, 612, 792], Measure: wholeInches() }] });
    const { page } = await opened(bytes);
    expect(viewportsOf(page)).toHaveLength(1);
    expect(pageScaleOf(page)?.format).toEqual({ unit: "ft-in", precision: 1 });
  });
});

describe("polylengths from other apps", () => {
  it("moves one without filling it and keeps the color of its endings", async () => {
    const { bytes } = await pdfWith(() => [polylength()]);
    const [found] = await read(bytes);
    expect(found.fill).toBeNull();
    const { annots, at } = await opened(await writeAnnotations(bytes, [], [move(found)]));
    expect(numbers(at(annots[0]), "IC")).toEqual([1, 0, 0]);
    expect(appearance(at(annots[0]))).not.toMatch(/\b[fB]\*?\s/);
  });

  it("only reads one that shows a value on every segment, and still totals it", async () => {
    const { bytes } = await pdfWith(() => [polylength({ AlignOnSegment: true, Subj: text("Conduit"), Contents: text(`Homerun\r20'-0"`) }), length(300), polylength({ AlignOnSegment: true, F: 2 })]);
    const { markup, measured } = readAnnotations(await PDFDocument.load(bytes));
    expect([markup.length, measured.length]).toEqual([1, 1]);
    const rows = await rowsOf(bytes);
    expect(rows.map((row) => [row.type, row.subject, row.comment, row.measure?.value, row.target])).toEqual([
      ["Length", "Length", "", `5' 0"`, "markup"],
      ["Path", "Conduit", "Homerun", `20' 0"`, "annotation"],
    ]);
    expect(rowTotals(rows)).toEqual([{ label: "Total length", count: 2, value: `25' 0"` }]);
  });
});

describe("measurements Clumsy can't edit", () => {
  const total = (value: string, count: number) => [{ label: "Total length", count, value }];

  it("are totaled whether they're locked, read-only, or leadered", async () => {
    const { bytes } = await pdfWith(() => [length(100), length(200, { F: 4 | 128 }), length(300, { F: 4 | 64 }), length(400, { LL: -10, LLE: 2 }), length(500, { F: 2 }), length(600, { F: 32 })]);
    expect(await read(bytes)).toHaveLength(1);
    const rows = await rowsOf(bytes);
    expect(rows.map((row) => [row.type, row.measure?.value, row.target])).toEqual([
      ["Length", `5' 0"`, "markup"],
      ["Length", `5' 0"`, "annotation"],
      ["Length", `5' 0"`, "annotation"],
      ["Length", `5' 0"`, "annotation"],
    ]);
    expect(rowTotals(rows)).toEqual(total(`20' 0"`, 4));
  });

  it("are totaled in a group, with their own comment, author, and color", async () => {
    const { bytes, refs } = await pdfWith((_, [lead]) => [
      rectangle({ T: text("Ann"), Contents: text("Room 101"), Subj: text("Box") }),
      length(300, { IRT: lead, RT: "Group", T: text("Bobby"), Contents: text(`Verify\r5'-0"`), C: [0, 1, 0], LL: 10 }),
      length(400, { IRT: lead, RT: "Group" }),
      rectangle({ IRT: lead, RT: "Group", C: undefined }),
      length(500, { IRT: lead }),
      { Subtype: "Text", Rect: [0, 0, 20, 20], IRT: lead, Contents: text("A reply") },
    ]);
    expect((await read(bytes)).map(({ id }) => id)).toEqual([idOfRef(refs[0])]);
    const rows = await rowsOf(bytes);
    expect(rows.map((row) => [row.type, row.subject, row.author, row.comment, row.color])).toEqual([
      ["Rectangle", "Box", "Ann", "Room 101", "#0000ff"],
      ["Length", "Length", "Bobby", "Verify", "#00ff00"],
      ["Length", "Length", "Ann", "", "#ff0000"],
      ["Rectangle", "Rectangle", "Ann", "", null],
    ]);
    expect(rowTotals(rows)).toEqual(total(`10' 0"`, 2));
  });
});

describe("counts from other apps", () => {
  const dot = (x: number, fields: Fields = {}) => ({ Subtype: "Polygon", IT: "PolygonCount", Rect: [x, 0, x + 10, 10], Vertices: [x, 0, x + 10, 0, x, 10], C: [1, 0, 0], Subj: text("Type A"), Contents: text("Type A\r22"), RC: text("<body><p>Type A 22</p></body>"), ...fields });

  it("list every dot under its subject and never add up the written totals", async () => {
    const { bytes } = await pdfWith((_, [lead, , , other]) => [
      dot(0, { NumCounts: 22 }),
      dot(20, { IRT: lead, RT: "Group", C: [0, 0, 1] }),
      dot(40, { IRT: lead, RT: "Group", Subj: undefined }),
      rectangle({ Subj: text("Box") }),
      dot(60, { IRT: other, RT: "Group", Subj: undefined, Contents: text("Check height\r3") }),
    ]);
    const rows = await rowsOf(bytes);
    const dots = rows.filter((row) => row.type === "Count");
    expect(dots.map((row) => [row.subject, row.comment, row.color, row.measure])).toEqual([
      ["Type A", "", "#ff0000", null],
      ["Type A", "", "#0000ff", null],
      ["Type A", "", "#ff0000", null],
      ["Count", "Check height", "#ff0000", null],
    ]);
    expect(groupRows(rows, "subject").map((group) => [group.label, group.rows.length])).toEqual([["Box", 1], ["Count", 1], ["Type A", 3]]);
    expect(summaryCsv(rows)).toContain("Type A,Count,3,");
  });
});

describe("whole-inch measurements", () => {
  it("stay whole inches after a move", async () => {
    const { bytes } = await pdfWith(() => [length(300, { L: [100, 300, 459.8, 300], Contents: text(`40'-0"`) })]);
    const [found] = await read(bytes);
    const { annots, at } = await opened(await writeAnnotations(bytes, [], [move(found)]));
    const dict = at(annots[0]);
    expect(textOf(dict, "Contents")).toBe(`40' 0"`);
    const inches = dict.lookup(key("Measure"), PDFDict).lookup(key("D"), PDFArray).lookup(1, PDFDict);
    expect(inches.lookup(key("D"), PDFNumber).asNumber()).toBe(1);
  });
});

describe("text boxes from other apps", () => {
  it("redraws only the chosen annotations on their own canvas", () => {
    const { beginAnnotation, endAnnotation, fill, stroke } = OPS;
    const fnArray = [fill, beginAnnotation, stroke, endAnnotation, fill, beginAnnotation, stroke, endAnnotation, fill];
    const argsArray = fnArray.map((op, index) => (op === beginAnnotation ? [index === 1 ? "7R" : "9R"] : null));
    const keeps = onlyAnnotations(new Set(["9R"]));
    expect(fnArray.map((_, index) => keeps(index, { fnArray, argsArray }))).toEqual([false, false, false, false, false, true, true, true, false]);
  });

  it("finds the ones pdf.js would redraw without their box, fill, or arrow", async () => {
    const box = (context: PDFDocument["context"], content: string, fields: Fields = {}) => ({
      Subtype: "FreeText",
      Rect: [10, 10, 110, 40],
      DA: PDFString.of("/Helv 12 Tf 0 g"),
      Contents: text("Note"),
      AP: { N: context.register(context.flateStream(content, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 30] })) },
      ...fields,
    });
    const words = "q 0 0 100 30 re W n BT /Helv 12 Tf (f S B) Tj ET Q";
    const { bytes, refs } = await pdfWith((context) => [
      box(context, words),
      box(context, `1 1 1 rg 0 0 100 30 re f ${words}`),
      box(context, `0 0 100 30 re S ${words}`),
      box(context, words, { IT: "FreeTextCallout", CL: [0, 0, 10, 10] }),
      { Subtype: "FreeText", Rect: [10, 10, 110, 40], Contents: text("No appearance") },
    ]);
    expect(readAnnotations(await PDFDocument.load(bytes)).drawnTextBoxes).toEqual([refs[1], refs[2], refs[3]].map(idOfRef));
  });
});
