import { describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { isClaimableMeasure, isClaimedShape, mayBeMarkup, newMarkup, pointsBox, restyledMarkup, type Markup, type MarkupKind, type MeasureSettings } from "../src/lib/markup";
import { withVertexToggled } from "../src/lib/markupDraft";
import { cleanMarkupParams, paramsOfMarkup, volumeOf } from "../src/lib/markupParams";
import { readMarkup } from "../src/lib/markupPdf";
import { summaryCsv, rowFromMarkup } from "../src/lib/markupRows";
import { handlePoints, outerRect } from "../src/lib/markupShapes";
import { ANGLE_ARC_RADIUS, angleArc, angleOf, arcCurves, depthText, formatAngle, formatVolume, measureCaption, parseDepth, scalePresets, type MeasureFormat } from "../src/lib/measure";
import { buildMarkup, canFinish, finishedMarkup, measurable, type MeasureBuild } from "../src/lib/measureBuild";
import { captionPlacement, captionText, measureOutline } from "../src/lib/measureMarkup";
import { measurementRow, measurementTotals } from "../src/lib/measurements";
import { createMeasureTool } from "../src/lib/measureTool";
import { writeAnnotations } from "../src/lib/notesPdf";
import { cleanTool, markupPreset, parseToolRef, toolOfMarkup, toolRef } from "../src/lib/toolChest";
import { importClashes, mergedChest } from "../src/lib/toolChestEdit";

const eighth = scalePresets.find((scale) => scale.label === `1/8" = 1'-0"`)!;
const ftIn: MeasureFormat = { unit: "ft-in", precision: 16 };
const meters: MeasureFormat = { unit: "m", precision: 2 };
const settings: MeasureSettings = { scale: eighth, format: ftIn };
const style = { color: [0.1, 0.3, 0.8], fill: false, width: 2, opacity: 1 };
const square = [0, 0, 72, 0, 72, 72, 0, 72];
const rightAngle = [172, 100, 100, 100, 100, 172];

const measure = (kind: MarkupKind, vertices: number[], patch: Partial<Markup> = {}) =>
  newMarkup({ id: `markup-${kind}`, pageIndex: 0, kind, box: pointsBox(vertices), vertices, measure: settings, ...patch }, style, "D:20261124120000Z");

const volume = (depth: number, unit: "cu ft" | "cu yd" = "cu yd", format = ftIn) => measure("measure-volume", square, { measure: { scale: eighth, format, volume: { depth, unit } } });

describe("angles", () => {
  it("measures the angle at the middle point, whichever way it turns", () => {
    expect(angleOf([10, 0, 0, 0, 0, 10])).toBeCloseTo(90, 9);
    expect(angleOf([0, 10, 0, 0, 10, 0])).toBeCloseTo(90, 9);
    expect(angleOf([10, 0, 0, 0, 10, 10])).toBeCloseTo(45, 9);
    expect(angleOf([10, 0, 0, 0, -10, 0])).toBeCloseTo(180, 9);
    expect(angleOf([10, 0, 0, 0])).toBeNull();
    expect(angleOf([0, 0, 0, 0, 5, 5])).toBeNull();
    expect(formatAngle(37.46)).toBe("37.5°");
    expect(measureCaption("measure-angle", rightAngle, eighth, ftIn)).toBe("90.0°");
    expect(measureCaption("measure-angle", rightAngle.slice(0, 4), eighth, ftIn)).toBe("");
  });

  it("draws an arc between the arms that never passes the shorter one", () => {
    const arc = angleArc(rightAngle)!;
    expect(arc).toMatchObject({ x: 100, y: 100, radius: ANGLE_ARC_RADIUS });
    expect(arc.sweep).toBeCloseTo(Math.PI / 2, 9);
    expect(angleArc([110, 100, 100, 100, 100, 400])!.radius).toBeCloseTo(4, 9);
    const curves = arcCurves(arc);
    expect(curves).toHaveLength(1);
    expect(curves[0].slice(0, 2)).toEqual([118, 100]);
    expect(curves[0][6]).toBeCloseTo(100, 9);
    expect(curves[0][7]).toBeCloseTo(118, 9);
    expect(arcCurves(angleArc([200, 100, 100, 100, 0, 101])!)).toHaveLength(2);
    expect(angleArc([110, 100, 100, 100, 150, 100])).toBeNull();
    expect(measureOutline(measure("measure-angle", [110, 100, 100, 100, 150, 100]))).toBe("M 110 100 L 100 100 L 150 100");
    expect(measureOutline(measure("measure-angle", rightAngle))).toMatch(/^M 172 100 L 100 100 L 100 172 M 118 100 C /);
    expect(measureOutline(measure("measure-path", rightAngle))).toBe("M 172 100 L 100 100 L 100 172");
  });

  it("puts the caption between the arms and keeps the arc inside the markup's rectangle", () => {
    const angle = measure("measure-angle", rightAngle);
    const placement = captionPlacement(angle);
    expect(placement.centered).toBe(true);
    expect(placement.x).toBeCloseTo(placement.y, 9);
    expect(placement.x).toBeGreaterThan(100 + ANGLE_ARC_RADIUS / Math.SQRT2);
    const flat = measure("measure-angle", [200, 100, 100, 100, 0, 100]);
    const [left, bottom, right, top] = outerRect(flat);
    for (const curve of arcCurves(angleArc(flat.vertices!)!)) {
      for (let index = 0; index < curve.length; index += 2) {
        expect(curve[index]).toBeGreaterThanOrEqual(left);
        expect(curve[index]).toBeLessThanOrEqual(right);
        expect(curve[index + 1]).toBeGreaterThanOrEqual(bottom);
        expect(curve[index + 1]).toBeLessThanOrEqual(top);
      }
    }
  });

  it("has three handles and never gains or loses a vertex", () => {
    const angle = measure("measure-angle", rightAngle);
    expect(handlePoints(angle).map(([handle]) => handle)).toEqual(["v0", "v1", "v2"]);
    expect(withVertexToggled(angle, undefined, [136, 100], 4)).toBeNull();
    expect(withVertexToggled(angle, "v1", [100, 100], 4)).toBeNull();
    expect(measurable(angle)).toBe(true);
    expect(measurable(measure("measure-angle", [100.2, 100, 100, 100, 100, 172]))).toBe(false);
  });
});

describe("volumes", () => {
  it("multiplies the area by the depth, in cubic feet, cubic yards, or cubic meters", () => {
    expect(formatVolume(72 * 72, eighth, ftIn, { depth: 6, unit: "cu ft" })).toBe("32.00 cu ft");
    expect(formatVolume(72 * 72, eighth, ftIn, { depth: 6, unit: "cu yd" })).toBe("1.19 cu yd");
    expect(formatVolume(72 * 72, eighth, meters, { depth: 6, unit: "cu yd" })).toBe("0.91 m³");
    expect(formatVolume(72 * 72, eighth, { unit: "mm", precision: 0 }, { depth: 6, unit: "cu yd" })).toBe("0.91 m³");
    expect(captionText(volume(6))).toBe("1.19 cu yd");
    expect(captionText(measure("measure-volume", square))).toBe("0.79 cu yd");
  });

  it("reads a depth as a length, with a plain number as inches", () => {
    expect(parseDepth("4")).toBe(4);
    expect(parseDepth(`1' 6"`)).toBe(18);
    expect(parseDepth("150 mm")).toBeCloseTo(5.9055, 4);
    expect(parseDepth("deep")).toBeNull();
    expect(depthText(6, ftIn)).toBe(`6"`);
    expect(depthText(18, ftIn)).toBe(`1' 6"`);
    expect(depthText(150 / 25.4, { unit: "mm", precision: 0 })).toBe("150 mm");
    expect(depthText(4, { unit: "m", precision: 0 })).toBe("101.6 mm");
    expect(depthText(4, { unit: "ft", precision: 0 })).toBe("0.333 ft");
    for (const format of [ftIn, meters, { unit: "ft" as const, precision: 0 }, { unit: "in" as const, precision: 4 }]) {
      expect(parseDepth(depthText(4, format))).toBeCloseTo(4, 2);
    }
  });

  it("remembers the depth and shows a selected volume's own", () => {
    expect(cleanMarkupParams({})).toMatchObject({ depth: `4"`, volumeUnit: "cu yd" });
    expect(cleanMarkupParams({ depth: "deep", volumeUnit: "gallons" })).toMatchObject({ depth: `4"`, volumeUnit: "cu yd" });
    const params = cleanMarkupParams({ depth: "150 mm", volumeUnit: "cu ft", measure: "measure-volume" });
    expect(params).toMatchObject({ depth: "150 mm", volumeUnit: "cu ft", measure: "measure-volume" });
    expect(volumeOf(params).depth).toBeCloseTo(5.9055, 4);
    expect(paramsOfMarkup(params, volume(18, "cu yd"))).toMatchObject({ depth: `1' 6"`, volumeUnit: "cu yd" });
    expect(paramsOfMarkup(params, measure("measure-area", square))).toMatchObject({ depth: "150 mm", volumeUnit: "cu ft" });
  });

  it("fills like an area and keeps its depth through a restyle", () => {
    const restyled = restyledMarkup(volume(6), { fill: true }, "D:2");
    expect(restyled.fill).toEqual(style.color);
    expect(restyled.measure!.volume).toEqual({ depth: 6, unit: "cu yd" });
  });
});

describe("drawing them", () => {
  const view = { viewport: { convertToViewportPoint: (x: number, y: number) => [x, y] }, pdfPage: { rotate: 0, view: [0, 0, 612, 792] } };
  const build = (kind: MeasureBuild["kind"], vertices: number[]): MeasureBuild => ({ id: "m1", pageIndex: 0, kind, vertices, rotation: 0, settings: { ...settings, volume: { depth: 6, unit: "cu ft" } } });
  const click = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 1, shiftKey: false, buttons: 1 }) as PointerEvent;

  function tool(kind: MeasureBuild["kind"]) {
    const finished: Markup[] = [];
    const measureTool = createMeasureTool({
      view: () => view,
      point: (_, x, y) => [x, y],
      repaint: () => {},
      finish: (markup) => finished.push(markup),
      style: () => ({ ...style, fill: true }),
      settings: () => ({ ...settings, volume: { depth: 6, unit: "cu ft" } }),
    });
    measureTool.setKind(kind);
    const press = (x: number, y: number) => {
      measureTool.pointerDown(click(x, y), 0, true, { setPointerCapture() {} } as unknown as Element);
      measureTool.pointerUp(click(x, y));
    };
    return { measureTool, press, finished };
  }

  it("finishes an angle on the third click", () => {
    const { measureTool, press, finished } = tool("measure-angle");
    press(172, 100);
    press(100, 100);
    expect(measureTool.building()).toBe(true);
    expect(finished).toHaveLength(0);
    press(101, 101);
    expect(measureTool.building()).toBe(true);
    press(100, 172);
    expect(measureTool.building()).toBe(false);
    expect(finished[0]).toMatchObject({ kind: "measure-angle", vertices: rightAngle, fill: null });
    expect(captionText(finished[0])).toBe("90.0°");
  });

  it("closes a volume like an area and gives it the depth", () => {
    const { press, finished } = tool("measure-volume");
    press(0, 0);
    press(72, 0);
    press(72, 72);
    press(0, 72);
    press(1, 1);
    expect(finished[0]).toMatchObject({ kind: "measure-volume", vertices: square, fill: style.color });
    expect(captionText(finished[0])).toBe("32.00 cu ft");
  });

  it("needs three points for either and previews an angle from its first two", () => {
    expect(canFinish(build("measure-angle", rightAngle.slice(0, 4)))).toBe(false);
    expect(canFinish(build("measure-volume", square.slice(0, 4)))).toBe(false);
    expect(canFinish(build("measure-volume", square.slice(0, 6)))).toBe(true);
    expect(buildMarkup(build("measure-angle", rightAngle.slice(0, 4)), style, "D:1", [100, 172])!.vertices).toEqual(rightAngle);
    expect(captionText(buildMarkup(build("measure-angle", rightAngle.slice(0, 2)), style, "D:1", [100, 100])!)).toBe("");
    expect(finishedMarkup(build("measure-volume", [0, 0, 10, 0, 20, 0]), style, "D:1")).toBeNull();
  });
});

describe("saving them", () => {
  async function blank() {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    return doc.save({ useObjectStreams: false });
  }

  async function saved(markup: Markup[]) {
    const bytes = await writeAnnotations(await blank(), [], markup);
    const doc = await PDFDocument.load(bytes);
    const page = doc.context.lookup(doc.getPage(0).ref, PDFDict);
    const annots = page.lookup(PDFName.of("Annots"), PDFArray).asArray().map((ref) => doc.context.lookup(ref, PDFDict));
    return { doc, annots };
  }

  const nameOf = (dict: PDFDict, key: string) => dict.lookupMaybe(PDFName.of(key), PDFName)?.decodeText();
  const textOf = (dict: PDFDict, key: string) => dict.lookupMaybe(PDFName.of(key), PDFString, PDFHexString)?.decodeText();

  function appearance(dict: PDFDict) {
    const stream = dict.lookup(PDFName.of("AP"), PDFDict).lookup(PDFName.of("N"), PDFStream);
    return Buffer.from(stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents()).toString("latin1");
  }

  it("writes an angle as a polyline and a volume as a polygon with its depth", async () => {
    const { annots } = await saved([measure("measure-angle", rightAngle), volume(6, "cu ft")]);
    const [angle, slab] = annots;
    expect([nameOf(angle, "Subtype"), nameOf(angle, "IT"), textOf(angle, "Contents"), textOf(angle, "Subj")]).toEqual(["PolyLine", "PolyLineAngle", "90.0°", "Angle"]);
    expect(appearance(angle)).toMatch(/ c\n/);
    expect([nameOf(slab, "Subtype"), nameOf(slab, "IT"), textOf(slab, "Contents"), textOf(slab, "Subj")]).toEqual(["Polygon", "PolygonVolume", "32.00 cu ft", "Volume"]);
    expect(slab.lookup(PDFName.of("ClumsyDepth"), PDFNumber).asNumber()).toBe(6);
    expect(textOf(slab, "ClumsyVolumeUnit")).toBe("cu ft");
    expect(angle.has(PDFName.of("ClumsyDepth"))).toBe(false);
  });

  it("reads both back, and leaves a volume without a depth alone", async () => {
    const { doc, annots } = await saved([measure("measure-angle", rightAngle), volume(6, "cu ft")]);
    const read = readMarkup(doc);
    expect(read.map((entry) => entry.kind)).toEqual(["measure-angle", "measure-volume"]);
    expect(read[0].vertices).toEqual(rightAngle);
    expect(read[1].measure!.volume).toEqual({ depth: 6, unit: "cu ft" });
    expect(captionText(read[1])).toBe("32.00 cu ft");
    annots[1].delete(PDFName.of("ClumsyDepth"));
    expect(readMarkup(doc).map((entry) => entry.kind)).toEqual(["measure-angle"]);
  });

  it("leaves both intents to pdf.js until the file says Clumsy can read them", () => {
    for (const annotation of [
      { annotationType: 8, it: "PolyLineAngle" },
      { annotationType: 7, it: "PolygonVolume" },
    ]) {
      expect(isClaimedShape(annotation)).toBe(false);
      expect(isClaimableMeasure(annotation)).toBe(true);
      expect(mayBeMarkup(annotation)).toBe(true);
      expect(isClaimableMeasure({ ...annotation, inReplyTo: "1R" })).toBe(false);
    }
    expect(isClaimableMeasure({ annotationType: 7, it: "PolyLineAngle" })).toBe(false);
    expect(isClaimableMeasure({ annotationType: 7, it: "PolygonCloud" })).toBe(false);
    expect(isClaimableMeasure({ annotationType: 7, it: "PolygonDimension" })).toBe(false);
  });
});

describe("listing them", () => {
  it("gives an angle degrees and a volume its cubic quantity", () => {
    expect(measurementRow(measure("measure-angle", rightAngle), null)).toMatchObject({ type: "Angle", value: "90.0°", quantity: 90, unit: "deg", volumeUnit: null });
    expect(measurementRow(volume(6), null)).toMatchObject({ type: "Volume", value: "1.19 cu yd", quantity: 1.1852, unit: "cu yd", volumeUnit: "cu yd" });
    expect(measurementRow(volume(6, "cu yd", meters), null)).toMatchObject({ value: "0.91 m³", quantity: 0.9061, unit: "m³" });
  });

  it("totals volumes on their own and leaves angles out of every total", () => {
    const rows = [measure("measure-angle", rightAngle), volume(6), { ...volume(12), id: "second" }, measure("measure-area", square)].map((markup) => measurementRow(markup, null)!);
    expect(measurementTotals(rows)).toEqual([
      { label: "Total area", count: 1, value: "64.00 sq ft" },
      { label: "Total volume", count: 2, value: "3.56 cu yd" },
    ]);
    expect(measurementTotals([measurementRow(measure("measure-angle", rightAngle), null)!])).toEqual([]);
  });

  it("adds a volume column to the summary", () => {
    const extras = { author: "", comment: "", date: null, status: null, source: "markup" as const };
    const rows = [{ ...volume(6), subject: "Slab" }, { ...volume(12), id: "second", subject: "Slab" }].map((markup) => rowFromMarkup(markup, null, extras));
    expect(summaryCsv(rows).split("\r\n")[1]).toBe("Slab,Volume,2,,,,,3.5556,cu yd");
  });
});

describe("saved tools", () => {
  const tool = (ref: string, extra: Record<string, unknown> = {}) => ({ id: "t", name: "Slab", group: null, tool: ref, style: { color: "#1565c0", fill: true, width: 2, opacity: 1, dash: null }, ...extra });

  it("knows the two new tools", () => {
    for (const ref of ["measure:angle", "measure:volume"]) {
      expect(toolRef(parseToolRef(ref)!)).toBe(ref);
    }
  });

  it("gives a volume tool a depth and no other tool one", () => {
    expect(cleanTool(tool("measure:volume"))!.volume).toEqual({ depth: 4, unit: "cu yd" });
    expect(cleanTool(tool("measure:volume", { volume: { depth: 6, unit: "cu ft" } }))!.volume).toEqual({ depth: 6, unit: "cu ft" });
    expect(cleanTool(tool("measure:volume", { volume: { depth: -1, unit: "litres" } }))!.volume).toEqual({ depth: 4, unit: "cu yd" });
    expect(cleanTool(tool("measure:volume"))!.style.fill).toBe(true);
    expect(cleanTool(tool("measure:area", { volume: { depth: 6, unit: "cu ft" } }))!.volume).toBeUndefined();
    expect(cleanTool(tool("measure:angle"))!.style.fill).toBe(false);
  });

  it("treats a different depth as a different tool on import", () => {
    const mine = { version: 1, tools: [cleanTool(tool("measure:volume"))!] };
    const incoming = { version: 1, tools: [cleanTool(tool("measure:volume", { volume: { depth: 6, unit: "cu ft" } }))!] };
    expect(importClashes(mine, mine)).toEqual([]);
    expect(importClashes(mine, incoming).map((entry) => entry.id)).toEqual(["t"]);
    expect(mergedChest(mine, incoming, "replace", () => "fresh").chest.tools[0].volume).toEqual({ depth: 6, unit: "cu ft" });
  });

  it("carries the depth into the preset and back out of a markup", () => {
    expect(markupPreset(cleanTool(tool("measure:volume", { volume: { depth: 6, unit: "cu ft" } }))!).volume).toEqual({ depth: 6, unit: "cu ft" });
    expect(markupPreset(cleanTool(tool("measure:area"))!).volume).toBeNull();
    expect(toolOfMarkup({ ...volume(8, "cu ft"), subject: "Footing" }, "new")).toMatchObject({ name: "Footing", tool: "measure:volume", volume: { depth: 8, unit: "cu ft" } });
  });
});
