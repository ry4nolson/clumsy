import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString, type PDFObject } from "@cantoo/pdf-lib";
import { isGroupMember } from "./annotationRemoval";
import { numbersOf } from "./measurePdf";

export type OwnDetails = { author: string | null; comment: string | null; color: number[] | null; date: string | null };

const name = (value: string) => PDFName.of(value);

const textOf = (value: PDFObject | undefined) => (value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null);

const isCount = (dict: PDFDict) => dict.lookup(name("IT")) === name("PolygonCount");

export function rgbOf(array: PDFArray | undefined) {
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

export function subjectOf(dict: PDFDict): string | null {
  const subject = textOf(dict.lookup(name("Subj")));
  if (subject?.trim() || !isCount(dict) || !isGroupMember(dict)) {
    return subject;
  }
  const lead = dict.lookup(name("IRT"));
  return lead instanceof PDFDict && isCount(lead) ? textOf(lead.lookup(name("Subj"))) : subject;
}

// A count's text is its name and then the whole group's total, which the other app doesn't always keep right.
export function countComment(contents: string, names: Array<string | null>) {
  const lines = contents.trim().split(/\r\n?|\n/);
  if (/^\d+$/.test(lines.at(-1)!.trim())) {
    lines.pop();
  }
  const comment = lines.join("\n").trim();
  return names.some((known) => known?.trim().toLowerCase() === comment.toLowerCase()) ? "" : comment;
}

function colorOf(dict: PDFDict) {
  try {
    return rgbOf(dict.lookupMaybe(name("C"), PDFArray));
  } catch {
    return null;
  }
}

export function ownDetailsOf(dict: PDFDict): OwnDetails | null {
  const count = isCount(dict);
  if (!count && !isGroupMember(dict)) {
    return null;
  }
  const contents = textOf(dict.lookup(name("Contents")));
  return {
    author: textOf(dict.lookup(name("T"))),
    comment: count ? countComment(contents ?? "", [subjectOf(dict), textOf(dict.lookup(name("Label")))]) : contents,
    color: colorOf(dict),
    date: textOf(dict.lookup(name("M"))) ?? textOf(dict.lookup(name("CreationDate"))),
  };
}
