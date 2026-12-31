import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFStream, PDFString, type PDFObject } from "@cantoo/pdf-lib";
import { readStream } from "./pdfResources";
import type { LeftoverPlace, RedactReport } from "./redactPlan";

const key = PDFName.of;
const LONGEST_SNIPPET = 80;

export const foldedText = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

const textOf = (value: PDFObject | undefined) => {
  try {
    return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null;
  } catch {
    return null;
  }
};

function placeOf(dict: PDFDict, name: PDFName): LeftoverPlace {
  if (name === key("JS") || dict.lookup(key("S")) === key("JavaScript")) {
    return "script";
  }
  if (name === key("URI")) {
    return "link";
  }
  if (name === key("Title")) {
    return "bookmark";
  }
  if (dict.has(key("FT")) || [key("V"), key("DV"), key("Opt"), key("TU")].includes(name)) {
    return "form";
  }
  return dict.has(key("Subtype")) && dict.has(key("Rect")) ? "comment" : "other";
}

function scriptText(stream: PDFStream) {
  try {
    return new TextDecoder().decode(readStream(stream));
  } catch {
    return "";
  }
}

export function leftoverMatches(doc: PDFDocument, phrases: string[]) {
  const wanted = [...new Set(phrases.map(foldedText).filter(Boolean))];
  const found = new Map<string, RedactReport["leftovers"][number]>();
  let attachments = 0;
  const check = (text: string | null, place: LeftoverPlace) => {
    if (text && wanted.some((phrase) => foldedText(text).includes(phrase))) {
      const snippet = place === "script" ? "" : text.replace(/\s+/g, " ").trim().slice(0, LONGEST_SNIPPET);
      found.set(`${place}:${snippet}`, { place, text: snippet });
    }
  };
  const visit = (object: PDFObject, place: LeftoverPlace) => {
    if (object instanceof PDFStream) {
      visit(object.dict, place);
    } else if (object instanceof PDFDict) {
      attachments += object.has(key("EF")) ? 1 : 0;
      for (const [name, value] of object.entries()) {
        const target = name === key("JS") ? object.lookup(name) : value;
        check(target instanceof PDFStream ? scriptText(target) : textOf(object.lookup(name)), placeOf(object, name));
        if (value instanceof PDFDict || value instanceof PDFArray) {
          visit(value, placeOf(object, name));
        }
      }
    } else if (object instanceof PDFArray) {
      object.asArray().forEach((value) => {
        check(textOf(value), place);
        if (value instanceof PDFDict || value instanceof PDFArray) {
          visit(value, place);
        }
      });
    }
  };
  doc.context.enumerateIndirectObjects().forEach(([, object]) => visit(object, "other"));
  return { leftovers: [...found.values()], attachments };
}
