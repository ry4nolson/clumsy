import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { removeAnnotation } from "./annotationRemoval";
import { appearanceOf, appearanceTransform } from "./pdfForm";
import { detach, pruneFields } from "./pdfStructure";
import { pruneIdTree, pruneStructTree } from "./pdfStructTree";
import { redactContent, startingAt } from "./redactContent";
import { overlaps, type Box } from "./redactGeometry";
import type { ImageTools } from "./redactImages";
import { NewStreams, OwnResources, boxOf, matrixOf } from "./redactResources";

const key = PDFName.of;
const MAX_FIELD_DEPTH = 32;
const SPOKEN = ["ActualText", "Alt", "E", "T"];

async function showsUnder(doc: PDFDocument, annotation: PDFDict, boxes: Box[], tools: ImageTools) {
  const rect = boxOf(annotation, "Rect");
  if (!rect) {
    return false;
  }
  const subtype = annotation.lookup(key("Subtype"));
  const near = boxes.some((box) => overlaps(box, rect));
  const ref = subtype === key("Widget") || subtype === key("Link") ? null : appearanceOf(doc, annotation);
  const form = ref && doc.context.lookup(ref);
  const bounds = form instanceof PDFStream ? boxOf(form.dict, "BBox") : null;
  const sides = ({ left, bottom, right, top }: Box) => [left, bottom, right, top];
  const matrix = form instanceof PDFStream && bounds ? appearanceTransform(sides(rect), sides(bounds), matrixOf(form.dict)) : null;
  if (!near || !ref || !matrix) {
    return near;
  }
  const resources = new OwnResources(doc, null);
  const name = resources.add("XObject", ref);
  try {
    const removal = { boxes, tools, tally: { glyphs: 0, pictures: 0, shapes: 0 }, marked: new Set<number>(), replaced: new Set<PDFRef>(), streams: new NewStreams(doc), wiped: new Map<string, PDFRef>() };
    return (await redactContent(doc, new TextEncoder().encode(`${name} Do`), resources, startingAt(matrix), removal)).touched;
  } catch {
    return true;
  }
}

function fieldOf(doc: PDFDocument, widget: PDFRef) {
  let ref = widget;
  for (let depth = 0; depth < MAX_FIELD_DEPTH; depth++) {
    const dict = doc.context.lookup(ref);
    const parent = dict instanceof PDFDict && !dict.has(key("T")) ? dict.get(key("Parent")) : undefined;
    if (!(parent instanceof PDFRef)) {
      break;
    }
    ref = parent;
  }
  return ref;
}

function withKids(doc: PDFDocument, field: PDFRef) {
  const found = new Set<PDFRef>();
  const stack = [field];
  while (stack.length) {
    const ref = stack.pop()!;
    if (found.has(ref)) {
      continue;
    }
    found.add(ref);
    const dict = doc.context.lookup(ref);
    const kids = dict instanceof PDFDict ? dict.lookup(key("Kids")) : undefined;
    if (kids instanceof PDFArray) {
      stack.push(...kids.asArray().filter((kid): kid is PDFRef => kid instanceof PDFRef));
    }
  }
  return found;
}

export async function redactAnnotations(doc: PDFDocument, refs: PDFRef[], boxesByPage: Map<number, Box[]>, tools: ImageTools) {
  const doomed = new Set<PDFRef>();
  const fields = new Set<PDFRef>();
  let annotations = 0;
  for (const [index, boxes] of boxesByPage) {
    const page = doc.context.lookup(refs[index], PDFDict);
    const annots = page.lookup(key("Annots"));
    if (!(annots instanceof PDFArray)) {
      continue;
    }
    for (const entry of [...annots.asArray()]) {
      const annotation = doc.context.lookup(entry);
      if (!(annotation instanceof PDFDict) || annotation.lookup(key("Subtype")) === key("Popup") || !(await showsUnder(doc, annotation, boxes, tools))) {
        continue;
      }
      if (annotation.lookup(key("Subtype")) === key("Widget") && entry instanceof PDFRef) {
        fields.add(fieldOf(doc, entry));
      } else if (entry instanceof PDFRef) {
        doomed.add(entry);
        removeAnnotation(doc.context, page, entry, annotation);
        annotations += 1;
      } else {
        annots.remove(annots.indexOf(entry) ?? annots.size());
        annotations += 1;
      }
    }
  }
  const parts = new Set([...fields].flatMap((field) => [...withKids(doc, field)]));
  if (parts.size) {
    parts.forEach((ref) => doomed.add(ref));
    for (const ref of refs) {
      const annots = doc.context.lookup(ref, PDFDict).lookup(key("Annots"));
      for (let index = annots instanceof PDFArray ? annots.size() - 1 : -1; index >= 0; index--) {
        const entry = (annots as PDFArray).get(index);
        if (entry instanceof PDFRef && parts.has(entry)) {
          (annots as PDFArray).remove(index);
        }
      }
    }
  }
  if (doomed.size) {
    const elements = pruneStructTree(doc, doomed);
    pruneIdTree(doc, elements);
    detach(doc, new Set([...doomed, ...pruneFields(doc, doomed), ...elements]));
  }
  return { annotations, fields: fields.size };
}

export function silenceStructure(doc: PDFDocument, touched: Map<PDFRef, Set<number> | "all">) {
  const root = doc.catalog.lookup(key("StructTreeRoot"));
  const visiting = new Set<PDFDict>();
  const silence = (node: PDFDict) => SPOKEN.forEach((name) => node.delete(key(name)));
  const isTouched = (page: PDFRef | undefined, id: unknown) => {
    const ids = page && touched.get(page);
    return ids === "all" || (ids instanceof Set && id instanceof PDFNumber && ids.has(id.asNumber()));
  };
  const visit = (node: PDFDict, inherited: PDFRef | undefined): boolean => {
    if (visiting.has(node)) {
      return false;
    }
    visiting.add(node);
    const own = node.get(key("Pg"));
    const page = own instanceof PDFRef ? own : inherited;
    const kids = node.lookup(key("K"));
    const items = kids instanceof PDFArray ? kids.asArray().map((_, index) => kids.lookup(index)) : [kids];
    let hit = false;
    for (const item of items) {
      if (item instanceof PDFNumber) {
        hit = isTouched(page, item) || hit;
      } else if (item instanceof PDFDict) {
        hit = (item.lookup(key("Type")) === key("MCR") ? isTouched(item.get(key("Pg")) instanceof PDFRef ? (item.get(key("Pg")) as PDFRef) : page, item.lookup(key("MCID"))) : visit(item, page)) || hit;
      }
    }
    if (hit) {
      silence(node);
    }
    visiting.delete(node);
    return hit;
  };
  if (root instanceof PDFDict && touched.size) {
    visit(root, undefined);
  }
}
