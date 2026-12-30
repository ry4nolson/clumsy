import { PDFDocument, PDFHexString, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { centered, placedOn } from "./alignment";
import type { CompressProgress } from "./compressPlan";
import { IDENTITY, multiply, type Matrix } from "./contentPlacements";
import { newMarkup, type Markup, type MarkupStyle } from "./markup";
import { applyMarkup } from "./markupPdf";
import { pdfDate } from "./notes";
import { CHANGE_SUBJECT, CURRENT_LAYER, PREVIOUS_LAYER, layerName, type OverlayOptions, type Rgb } from "./overlayPlan";
import { PageEditError } from "./pageEditPlan";
import { writePageLabels } from "./pdfPageLabels";
import { copiedLayers } from "./pdfLayers";
import { embedPage, numbers, pageSource, type EmbeddedPage, type PageSource } from "./pdfPageForm";
import { setPageRefs } from "./pdfStructure";

const key = PDFName.of;
const CHANGE_STYLE: MarkupStyle = { color: [0.93, 0.55, 0], fill: false, width: 1.5, opacity: 1 };

const scaled = (factor: number): Matrix => [factor, 0, 0, factor, 0, 0];

const physical = (page: EmbeddedPage) => ({ width: page.view.width * page.unit, height: page.view.height * page.unit });

const sourceLayers = (side: PageSource) => copiedLayers(side.doc, side.copier);

function tintedLayer(target: PDFDocument, page: EmbeddedPage, placement: Matrix, color: Rgb, width: number, height: number, states: { gray: PDFRef; tint: PDFRef }) {
  const area = `0 0 ${numbers([width, height])} re f`;
  const content = [
    `1 1 1 rg ${area}`,
    `q ${numbers(placement)} cm /Page Do Q`,
    `/Gray gs 1 1 1 rg ${area}`,
    `/Tint gs ${numbers(color)} rg ${area}`,
  ].join("\n");
  return target.context.register(
    target.context.flateStream(content, {
      Type: "XObject",
      Subtype: "Form",
      FormType: 1,
      BBox: [0, 0, width, height],
      Group: { Type: "Group", S: "Transparency", I: true, CS: "DeviceRGB" },
      Resources: { XObject: { Page: page.form }, ExtGState: { Gray: states.gray, Tint: states.tint } },
    }),
  );
}

export async function buildOverlay(previous: PDFDocument, current: PDFDocument, options: OverlayOptions, onProgress?: (progress: CompressProgress) => void) {
  const target = await PDFDocument.create({ updateMetadata: false });
  const sides = { previous: pageSource(previous, target), current: pageSource(current, target) };
  const blend = (mode: string) => target.context.register(target.context.obj({ Type: "ExtGState", BM: mode }));
  const states = { gray: blend("Saturation"), tint: blend("Lighten"), multiply: blend("Multiply") };
  const layer = (name: string) => target.context.register(target.context.obj({ Type: "OCG", Name: PDFHexString.fromText(name) }));
  const layers = { previous: layer(layerName(PREVIOUS_LAYER, options.previousName)), current: layer(layerName(CURRENT_LAYER, options.currentName)) };
  const pagesRef = target.catalog.get(key("Pages")) as PDFRef;
  const pageRefs: PDFRef[] = [];
  const labels: string[] = [];
  const clouds: Markup[] = [];
  const date = pdfDate(new Date());

  for (const [done, sheet] of options.sheets.entries()) {
    onProgress?.({ done, total: options.sheets.length });
    const before = sheet.previous === null ? null : embedPage(target, sides.previous, sheet.previous);
    const after = sheet.current === null ? null : embedPage(target, sides.current, sheet.current);
    const base = after ?? before;
    if (!base) {
      continue;
    }
    const { width, height } = base.view;
    labels.push(sheet.label);
    for (const box of sheet.changes ?? []) {
      const corners = [box.left, box.bottom, box.right, box.top].map((value) => value / base.unit);
      clouds.push(newMarkup({ id: `markup-${crypto.randomUUID()}`, pageIndex: pageRefs.length, kind: "cloud", box: corners, subject: CHANGE_SUBJECT }, CHANGE_STYLE, date));
    }
    const xObjects: Record<string, PDFRef> = {};
    const properties: Record<string, PDFRef> = {};
    const content = [`q 1 1 1 rg 0 0 ${numbers([width, height])} re f Q`];
    const draw = (name: "Previous" | "Current", page: EmbeddedPage, placement: Matrix, color: Rgb, ocg: PDFRef) => {
      xObjects[name] = tintedLayer(target, page, placement, color, width, height, states);
      properties[name] = ocg;
      content.push(`/OC /${name} BDC q /Multiply gs /${name} Do Q EMC`);
    };
    if (before) {
      const alignment = after ? multiply(multiply(scaled(before.unit), sheet.alignment ?? centered(physical(before), physical(after))), scaled(1 / after.unit)) : IDENTITY;
      draw("Previous", before, placedOn(before.view, alignment), options.previous, layers.previous);
    }
    if (after) {
      draw("Current", after, after.view.matrix, options.current, layers.current);
    }
    const contents = target.context.register(target.context.flateStream(content.join("\n")));
    pageRefs.push(
      target.context.register(
        target.context.obj({
          Type: "Page",
          Parent: pagesRef,
          MediaBox: [0, 0, width, height],
          Contents: contents,
          Resources: { XObject: xObjects, ExtGState: { Multiply: states.multiply }, Properties: properties },
          Group: { Type: "Group", S: "Transparency", CS: "DeviceRGB" },
          ...(base.unit === 1 ? {} : { UserUnit: base.unit }),
        }),
      ),
    );
  }

  if (!pageRefs.length) {
    throw new PageEditError("There are no pages to overlay.");
  }
  setPageRefs(target, pageRefs);
  const inside = { previous: sourceLayers(sides.previous), current: sourceLayers(sides.current) };
  const nested = (layers: PDFRef[]) => (layers.length ? [layers] : []);
  target.catalog.set(
    key("OCProperties"),
    target.context.obj({
      OCGs: [layers.previous, ...inside.previous.all, layers.current, ...inside.current.all],
      D: {
        Name: PDFHexString.fromText("Overlay"),
        Order: [layers.previous, ...nested(inside.previous.all), layers.current, ...nested(inside.current.all)],
        OFF: [...inside.previous.hidden, ...inside.current.hidden],
      },
    }),
  );
  writePageLabels(target, labels);
  applyMarkup(target, clouds, pageRefs);
  onProgress?.({ done: options.sheets.length, total: options.sheets.length });
  return { doc: target, pages: pageRefs };
}
