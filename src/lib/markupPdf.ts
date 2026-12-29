import { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type PDFContext, type PDFDocument, type PDFObject } from "@cantoo/pdf-lib";
import { STAMP_NAME_PREFIX, isLineKind, isMeasureKind, isOpenKind, isTextKind, isVertexKind, kindLabels, pointsBox, quadsBox, type Markup, type MarkupKind, type MeasureSettings } from "./markup";
import { STAMP_IMAGE_KEY, setStampKeys } from "./customStampPdf";
import { removeAnnotation } from "./annotationRemoval";
import { addAppearance, fontDict, winAnsiSafe, type AppearanceFonts } from "./markupAppearance";
import { defaultFormat, fullSize } from "./measure";
import { captionText, measurePoints, settingsOf } from "./measureMarkup";
import { commentIn } from "./measureComment";
import { measureIntents, measurementFromDict, setMeasureKeys, viewportAt, viewportsOf, type Viewport } from "./measurePdf";
import { boxFromRect, orientedQuads, outerRect, outsetOf, shapeRect } from "./markupShapes";
import { pageLeafRefs } from "./pdfStructure";
import { stampDesign, stampLabel } from "./stampSymbols";
import { hasDrawnTextBox } from "./textBoxLook";

const PRINT = 4;
const UNSEEN_FLAGS = 2 | 32;
const SKIPPED_FLAGS = UNSEEN_FLAGS | 64 | 128;
const DATE_KEY = PDFName.of("ClumsyDate");
const FILL_ALPHA_KEY = PDFName.of("ClumsyFillAlpha");

const name = (value: string) => PDFName.of(value);

export const idOfRef = (ref: PDFRef) => (ref.generationNumber ? `${ref.objectNumber}R${ref.generationNumber}` : `${ref.objectNumber}R`);

export function refFromId(id: string) {
  const match = /^(\d+)R(\d*)$/.exec(id);
  return match ? PDFRef.of(Number(match[1]), Number(match[2] || 0)) : null;
}

const round = (value: number) => Math.round(value * 1000) / 1000;
const numbers = (context: PDFContext, values: number[]) => context.obj(values.map(round));

const subtypeOf = (kind: MarkupKind) =>
  isMeasureKind(kind)
    ? measureIntents[kind].subtype
    : { rectangle: "Square", cloud: "Square", ellipse: "Circle", line: "Line", arrow: "Line", underline: "Underline", strikeout: "StrikeOut", stamp: "Stamp" }[kind];

function borderStyle(context: PDFContext, markup: Markup, existing?: PDFDict) {
  const style = existing ? (existing.clone(context) as PDFDict) : context.obj({});
  style.set(name("W"), PDFNumber.of(round(markup.width)));
  if (markup.dash?.length) {
    style.set(name("S"), name("D"));
    style.set(name("D"), numbers(context, markup.dash));
  } else if (!existing) {
    style.set(name("S"), name("S"));
  }
  return style;
}

function setGeometry(context: PDFContext, dict: PDFDict, markup: Markup, rect: number[]) {
  dict.set(name("Rect"), numbers(context, rect));
  if (isMeasureKind(markup.kind)) {
    setMeasureKeys(context, dict, { kind: markup.kind, points: measurePoints(markup), ...settingsOf(markup), caption: captionText(markup), comment: markup.comment });
  } else if (isLineKind(markup.kind) && markup.line) {
    dict.set(name("L"), numbers(context, markup.line));
  } else if (isTextKind(markup.kind) && markup.quads) {
    dict.set(name("QuadPoints"), numbers(context, markup.quads));
  } else if (markup.kind !== "stamp") {
    const inset = outsetOf(markup);
    dict.set(name("RD"), numbers(context, [inset, inset, inset, inset]));
  }
}

function setStyle(context: PDFContext, dict: PDFDict, markup: Markup) {
  dict.set(name("C"), numbers(context, markup.color));
  dict.set(name("CA"), PDFNumber.of(round(markup.opacity)));
  if (!isOpenKind(markup.kind)) {
    if (markup.fill) {
      dict.set(name("IC"), numbers(context, markup.fill));
    } else if (!isLineKind(markup.kind)) {
      dict.delete(name("IC"));
    }
  }
  if (markup.fill && markup.fillAlpha < 1 && !isLineKind(markup.kind)) {
    dict.set(FILL_ALPHA_KEY, PDFNumber.of(round(markup.fillAlpha)));
  } else {
    dict.delete(FILL_ALPHA_KEY);
  }
  if (markup.kind !== "stamp") {
    dict.set(name("BS"), borderStyle(context, markup, dict.lookupMaybe(name("BS"), PDFDict)));
    dict.delete(name("Border"));
  }
}

type Writer = { context: PDFContext; fonts: AppearanceFonts; images: Map<string, PDFRef> };

function imageFor({ images }: Writer, markup: Markup, dict: PDFDict) {
  const own = dict.get(STAMP_IMAGE_KEY);
  return own instanceof PDFRef ? own : markup.stamp ? images.get(markup.stamp) : undefined;
}

function setAppearance(writer: Writer, dict: PDFDict, markup: Markup, rect: number[]) {
  const { context, fonts } = writer;
  const image = markup.kind === "stamp" ? imageFor(writer, markup, dict) : undefined;
  if (markup.kind === "stamp") {
    setStampKeys(dict, markup, image);
  }
  dict.set(name("AP"), context.obj({ N: addAppearance(context, markup, rect, fonts, image) }));
}

function addMarkup(writer: Writer, pageRef: PDFRef, page: PDFDict, markup: Markup) {
  const { context } = writer;
  const rect = outerRect(markup);
  const date = PDFString.of(markup.date ?? "");
  const dict = context.obj({
    Type: "Annot",
    Subtype: subtypeOf(markup.kind),
    P: pageRef,
    NM: PDFString.of(markup.id),
    F: PRINT,
    M: date,
    CreationDate: date,
    Subj: PDFHexString.fromText(markup.subject?.trim() || (markup.kind === "stamp" && markup.stamp ? stampLabel(markup.stamp) : kindLabels[markup.kind])),
    ...(markup.author ? { T: PDFHexString.fromText(markup.author) } : {}),
  });
  setGeometry(context, dict, markup, rect);
  setStyle(context, dict, markup);
  if (markup.kind === "cloud") {
    dict.set(name("BE"), context.obj({ S: "C", I: 1.5 }));
  }
  if (isLineKind(markup.kind)) {
    dict.set(name("LE"), context.obj((markup.endings ?? ["None", "None"]).map(name)));
  }
  if (markup.kind === "stamp" && markup.stamp) {
    dict.set(name("Name"), name(`${STAMP_NAME_PREFIX}${markup.stamp}`));
    if (markup.rotation) {
      dict.set(name("Rotate"), PDFNumber.of(markup.rotation));
    }
    if (markup.stampDate) {
      dict.set(DATE_KEY, PDFString.of(winAnsiSafe(markup.stampDate)));
    }
  }
  setAppearance(writer, dict, markup, rect);
  annotsOf(context, page).push(context.register(dict));
}

const annotsOf = (context: PDFContext, page: PDFDict) => {
  const annots = page.lookupMaybe(name("Annots"), PDFArray);
  if (annots) {
    return annots;
  }
  const created = context.obj([]);
  page.set(name("Annots"), created);
  return created;
};

function rectOf(dict: PDFDict | undefined, key = "Rect") {
  const values = numbersOf(dict?.lookupMaybe(name(key), PDFArray));
  if (values?.length !== 4) {
    return null;
  }
  const [x1, y1, x2, y2] = values;
  return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
}

function numbersOf(array: PDFArray | undefined) {
  const values = array?.asArray().map((_, index) => array.lookupMaybe(index, PDFNumber)?.asNumber());
  return values && !values.some((value) => value === undefined) ? (values as number[]) : null;
}

function movePopup(context: PDFContext, dict: PDFDict, before: number[] | null, after: number[]) {
  const popup = dict.lookupMaybe(name("Popup"), PDFDict);
  const popupRect = rectOf(popup);
  if (!before || !popup || !popupRect) {
    return;
  }
  const [dx, dy] = [after[0] - before[0], after[3] - before[3]];
  if (dx || dy) {
    popup.set(name("Rect"), numbers(context, popupRect.map((value, index) => value + (index % 2 ? dy : dx))));
  }
}

function updateMarkup(writer: Writer, dict: PDFDict, markup: Markup) {
  const { context } = writer;
  const original = markupFromDict(dict, markup.id, markup.pageIndex, { anyFlags: true });
  const before = original ? shapeRect(original) : rectOf(dict);
  const design = markup.kind === "stamp" && markup.stamp ? stampDesign(markup.stamp) : null;
  const keepsAppearance = markup.kind === "stamp" && (!design || (!!design.image && !imageFor(writer, markup, dict)));
  const rect = keepsAppearance ? markup.box : outerRect(markup);
  setGeometry(context, dict, markup, rect);
  setStyle(context, dict, markup);
  if (markup.date) {
    dict.set(name("M"), PDFString.of(markup.date));
  }
  movePopup(context, dict, before, shapeRect(markup));
  if (!keepsAppearance) {
    setAppearance(writer, dict, markup, rect);
  }
}

export function applyMarkup(doc: PDFDocument, markup: Markup[], pages = pageLeafRefs(doc), images = new Map<string, PDFRef>()) {
  const { context } = doc;
  let boldRef: PDFRef | null = null;
  let regularRef: PDFRef | null = null;
  const fonts = { bold: () => (boldRef ??= fontDict(context, "Helvetica-Bold")), regular: () => (regularRef ??= fontDict(context, "Helvetica")) };
  const writer: Writer = { context, fonts, images };
  for (const change of markup) {
    const pageRef = pages[change.pageIndex];
    const page = pageRef && context.lookupMaybe(pageRef, PDFDict);
    if (!page) {
      continue;
    }
    if (change.fresh) {
      if (!change.deleted) {
        addMarkup(writer, pageRef, page, change);
      }
      continue;
    }
    const ref = refFromId(change.id);
    const existing = ref && context.lookupMaybe(ref, PDFDict);
    if (!existing) {
      continue;
    }
    if (change.deleted) {
      removeAnnotation(context, page, ref, existing);
    } else {
      updateMarkup(writer, existing, change);
    }
  }
}

function rgbOf(array: PDFArray | undefined) {
  const values = numbersOf(array);
  if (!values?.length) {
    return null;
  }
  if (values.length === 1) {
    return [values[0], values[0], values[0]];
  }
  if (values.length === 4) {
    const [c, m, y, k] = values;
    return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
  }
  return values.slice(0, 3);
}

function borderOf(dict: PDFDict) {
  const style = dict.lookupMaybe(name("BS"), PDFDict);
  const border = dict.lookupMaybe(name("Border"), PDFArray);
  const borderDash = border?.size() === 4 ? numbersOf(border.lookupMaybe(3, PDFArray)) : null;
  const width = style?.lookupMaybe(name("W"), PDFNumber)?.asNumber() ?? border?.lookupMaybe(2, PDFNumber)?.asNumber() ?? 1;
  const dashed = style ? style.get(name("S")) === name("D") : !!borderDash?.length;
  const dash = dashed ? ((style ? numbersOf(style.lookupMaybe(name("D"), PDFArray)) : borderDash) ?? [3]) : null;
  const transparent = numbersOf(dict.lookupMaybe(name("C"), PDFArray))?.length === 0;
  return { width: transparent ? 0 : width, dash };
}

function kindOf(dict: PDFDict, readOnly: boolean): MarkupKind | null {
  const measurement = measurementFromDict(dict);
  if (measurement) {
    return measurement.leadered || (measurement.segmented && !readOnly) ? null : measurement.kind;
  }
  const subtype = dict.lookupMaybe(name("Subtype"), PDFName)?.decodeText();
  switch (subtype) {
    case "Square":
      return dict.lookupMaybe(name("BE"), PDFDict)?.get(name("S")) === name("C") ? "cloud" : "rectangle";
    case "Circle":
      return "ellipse";
    case "Line": {
      const endings = dict.lookupMaybe(name("LE"), PDFArray)?.asArray() ?? [];
      return endings.some((ending) => ending instanceof PDFName && ending !== name("None")) ? "arrow" : "line";
    }
    case "Underline":
      return "underline";
    case "StrikeOut":
      return "strikeout";
    case "Stamp":
      return dict.lookupMaybe(name("Name"), PDFName)?.decodeText().startsWith(STAMP_NAME_PREFIX) ? "stamp" : null;
    default:
      return null;
  }
}

const textOf = (value: PDFObject | undefined) => (value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null);

const isMeasurement = (dict: PDFDict) =>
  dict.has(name("Measure")) ||
  dict.has(name("IT")) ||
  dict.lookupMaybe(name("Cap"), PDFBool)?.asBoolean() === true ||
  !!dict.lookupMaybe(name("LL"), PDFNumber)?.asNumber() ||
  !!dict.lookupMaybe(name("LLO"), PDFNumber)?.asNumber();

type ReadOptions = { anyFlags?: boolean; readOnly?: boolean; pageRotation?: number; viewports?: () => Viewport[] };

function measureOf(dict: PDFDict, points: number[], viewports?: () => Viewport[]): MeasureSettings | null {
  const own = measurementFromDict(dict);
  const scaled = own?.scale ? own : viewports && points.length >= 2 ? viewportAt(viewports(), points[0], points[1]) : null;
  const volume = own?.volume ? { volume: own.volume } : {};
  if (scaled?.scale) {
    return { scale: scaled.scale, format: scaled.format ?? defaultFormat, ...volume };
  }
  return own?.volume ? { scale: fullSize, format: defaultFormat, ...volume } : null;
}

export function markupFromDict(dict: PDFDict, id: string, pageIndex: number, { anyFlags = false, readOnly = false, pageRotation = 0, viewports }: ReadOptions = {}): Markup | null {
  const kind = kindOf(dict, readOnly);
  const rect = rectOf(dict);
  const flags = dict.lookupMaybe(name("F"), PDFNumber)?.asNumber() ?? 0;
  if (!kind || !rect || dict.has(name("IRT")) || (!anyFlags && flags & SKIPPED_FLAGS) || (isLineKind(kind) && !isMeasureKind(kind) && isMeasurement(dict))) {
    return null;
  }
  const { width, dash } = borderOf(dict);
  const line = isLineKind(kind) ? numbersOf(dict.lookupMaybe(name("L"), PDFArray)) : null;
  const rawQuads = isTextKind(kind) ? numbersOf(dict.lookupMaybe(name("QuadPoints"), PDFArray)) : null;
  const quads = rawQuads && orientedQuads(rawQuads, pageRotation);
  if ((isLineKind(kind) && line?.length !== 4) || (isTextKind(kind) && (!quads || quads.length < 8))) {
    return null;
  }
  const vertices = isVertexKind(kind) ? numbersOf(dict.lookupMaybe(name("Vertices"), PDFArray)) : null;
  const inner = numbersOf(dict.lookupMaybe(name("RD"), PDFArray));
  const box = line
    ? [Math.min(line[0], line[2]), Math.min(line[1], line[3]), Math.max(line[0], line[2]), Math.max(line[1], line[3])]
    : quads
      ? quadsBox(quads)
      : vertices
        ? pointsBox(vertices)
        : boxFromRect(kind, rect, width, inner?.length === 4 ? inner : null);
  const stampName = kind === "stamp" ? dict.lookupMaybe(name("Name"), PDFName)!.decodeText().slice(STAMP_NAME_PREFIX.length) : null;
  const markup: Markup = {
    id,
    pageIndex,
    kind,
    box: kind === "stamp" ? rect : box,
    line,
    quads,
    vertices,
    measure: isMeasureKind(kind) ? measureOf(dict, line ?? vertices ?? [], viewports) : null,
    color: rgbOf(dict.lookupMaybe(name("C"), PDFArray)) ?? [0, 0, 0],
    fill: isOpenKind(kind) ? null : rgbOf(dict.lookupMaybe(name("IC"), PDFArray)),
    fillAlpha: dict.lookupMaybe(FILL_ALPHA_KEY, PDFNumber)?.asNumber() ?? 1,
    width: kind === "stamp" ? 0 : width,
    opacity: dict.lookupMaybe(name("CA"), PDFNumber)?.asNumber() ?? 1,
    dash,
    endings: isLineKind(kind) ? (dict.lookupMaybe(name("LE"), PDFArray)?.asArray() ?? []).map((ending) => (ending instanceof PDFName ? ending.decodeText() : "None")) : null,
    stamp: stampName,
    stampDate: textOf(dict.get(DATE_KEY)),
    rotation: isMeasureKind(kind) ? pageRotation : (dict.lookupMaybe(name("Rotate"), PDFNumber)?.asNumber() ?? 0),
    date: textOf(dict.get(name("M"))),
    fresh: false,
    deleted: false,
    subject: textOf(dict.get(name("Subj"))),
  };
  return isMeasureKind(kind) ? { ...markup, comment: commentIn(textOf(dict.lookup(name("Contents"))), kind, captionText(markup)) } : markup;
}

function rotationOf(page: PDFDict) {
  const seen = new Set<PDFDict>();
  for (let node: PDFDict | undefined = page; node && !seen.has(node); node = node.lookupMaybe(name("Parent"), PDFDict)) {
    seen.add(node);
    const rotate = node.lookupMaybe(name("Rotate"), PDFNumber);
    if (rotate) {
      return rotate.asNumber();
    }
  }
  return 0;
}

function attempt<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

function eachAnnotation(doc: PDFDocument, read: (dict: PDFDict, id: string, pageIndex: number, page: PDFDict) => void) {
  const { context } = doc;
  pageLeafRefs(doc).forEach((pageRef, pageIndex) => {
    const page = context.lookup(pageRef);
    const annots = page instanceof PDFDict ? page.lookup(name("Annots")) : undefined;
    if (!(page instanceof PDFDict) || !(annots instanceof PDFArray)) {
      return;
    }
    for (const entry of annots.asArray()) {
      const dict = entry instanceof PDFRef ? context.lookup(entry) : undefined;
      if (entry instanceof PDFRef && dict instanceof PDFDict) {
        attempt(() => read(dict, idOfRef(entry), pageIndex, page));
      }
    }
  });
}

export function readSubjects(doc: PDFDocument): Record<string, string> {
  const subjects: Record<string, string> = {};
  eachAnnotation(doc, (dict, id) => {
    const subject = textOf(dict.get(name("Subj")));
    if (subject) {
      subjects[id] = subject;
    }
  });
  return subjects;
}

export type FileAnnotations = { markup: Markup[]; measured: Markup[]; drawnTextBoxes: string[] };

export function readAnnotations(doc: PDFDocument): FileAnnotations {
  const found: FileAnnotations = { markup: [], measured: [], drawnTextBoxes: [] };
  const pages = new Map<PDFDict, { pageRotation: number; viewports: () => Viewport[] }>();
  const pageOptions = (page: PDFDict) => {
    let known = pages.get(page);
    if (!known) {
      let viewports: Viewport[] | null = null;
      known = { pageRotation: attempt(() => rotationOf(page)) ?? 0, viewports: () => (viewports ??= viewportsOf(page)) };
      pages.set(page, known);
    }
    return known;
  };
  eachAnnotation(doc, (dict, id, pageIndex, page) => {
    if (hasDrawnTextBox(dict)) {
      found.drawnTextBoxes.push(id);
      return;
    }
    const options = pageOptions(page);
    const markup = markupFromDict(dict, id, pageIndex, options);
    if (markup) {
      found.markup.push(markup);
      return;
    }
    if (measurementFromDict(dict)?.segmented && !((dict.lookupMaybe(name("F"), PDFNumber)?.asNumber() ?? 0) & UNSEEN_FLAGS)) {
      const measured = markupFromDict(dict, id, pageIndex, { ...options, anyFlags: true, readOnly: true });
      if (measured) {
        found.measured.push(measured);
      }
    }
  });
  return found;
}

export const readMarkup = (doc: PDFDocument): Markup[] => readAnnotations(doc).markup;
