import { PDFDict, PDFName, PDFNumber, PDFObjectParser, PDFContext, PDFRawStream, PDFXRefStreamParser } from "@cantoo/pdf-lib";
import type { RevisionEnd } from "./signatureBytes";
import { streamBytes } from "./streamBytes";

type Entries = { plain: Map<number, { at: number; generation: number }>; packed: Map<number, number>; freed: Set<number>; prev: number | null };

const key = PDFName.of;
const OBJECT = /(?<![\d.])(\d{1,10})[\0\t\n\f\r ]+(\d{1,5})[\0\t\n\f\r ]+obj(?![A-Za-z])/g;
const START = /startxref[\0\t\n\f\r ]+(\d+)/g;

function textIn(bytes: Uint8Array) {
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += 0x8000) {
    parts.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)));
  }
  return parts.join("");
}

const lastStart = (text: string) => {
  const found = [...text.matchAll(START)].at(-1);
  return found ? Number(found[1]) : null;
};

const objectAt = (bytes: Uint8Array, at: number) => PDFObjectParser.forBytes(bytes.slice(at), PDFContext.create()).parseObject();

function tableEntries(text: string): Entries | null {
  const entries: Entries = { plain: new Map(), packed: new Map(), freed: new Set(), prev: null };
  const tokens = /[^\0\t\n\f\r ]+/g;
  tokens.lastIndex = 4;
  const next = () => tokens.exec(text)?.[0] ?? "";
  for (let first = next(); first !== ""; first = next()) {
    if (first.startsWith("trailer")) {
      const trailer = objectAt(new TextEncoder().encode(text), text.indexOf("<<", tokens.lastIndex - first.length));
      if (!(trailer instanceof PDFDict) || trailer.has(key("XRefStm"))) {
        return null;
      }
      const prev = trailer.lookup(key("Prev"));
      return { ...entries, prev: prev instanceof PDFNumber ? prev.asNumber() : null };
    }
    const start = Number(first);
    const count = Number(next());
    if (!Number.isInteger(start) || !Number.isInteger(count)) {
      return null;
    }
    for (let index = 0; index < count; index++) {
      const at = Number(next());
      const generation = Number(next());
      const type = next();
      const objectNumber = start + index;
      if (type === "n" && !entries.plain.has(objectNumber)) {
        entries.plain.set(objectNumber, { at, generation });
      } else if (type === "f") {
        entries.freed.add(objectNumber);
      } else {
        return null;
      }
    }
  }
  return null;
}

function streamEntries(stream: unknown): Entries | null {
  if (!(stream instanceof PDFRawStream) || stream.dict.lookup(key("Type")) !== key("XRef")) {
    return null;
  }
  const entries: Entries = { plain: new Map(), packed: new Map(), freed: new Set(), prev: null };
  const dict = stream.dict.clone();
  dict.delete(key("Filter"));
  dict.delete(key("DecodeParms"));
  for (const { ref, offset, deleted, inObjectStream } of PDFXRefStreamParser.forStream(PDFRawStream.of(dict, streamBytes(stream))).parseIntoContext()) {
    if (entries.plain.has(ref.objectNumber) || entries.packed.has(ref.objectNumber)) {
      return null;
    }
    if (deleted) {
      entries.freed.add(ref.objectNumber);
    } else if (inObjectStream) {
      entries.packed.set(ref.objectNumber, offset);
    } else {
      entries.plain.set(ref.objectNumber, { at: offset, generation: ref.generationNumber });
    }
  }
  const prev = dict.lookup(key("Prev"));
  return { ...entries, prev: prev instanceof PDFNumber ? prev.asNumber() : null };
}

function packedNumbers(stream: PDFRawStream) {
  const count = stream.dict.lookup(key("N"), PDFNumber).asNumber();
  const first = stream.dict.lookup(key("First"), PDFNumber).asNumber();
  const header = textIn(streamBytes(stream).subarray(0, first)).trim().split(/[\0\t\n\f\r ]+/);
  return Array.from({ length: count }, (_, index) => Number(header[index * 2]));
}

function sectionResolves(bytes: Uint8Array, from: number, to: number, before: number, defined: (objectNumber: number) => boolean) {
  const region = bytes.subarray(from, to);
  const text = textIn(region);
  const start = lastStart(text);
  if (start === null || start < from || start >= to) {
    return null;
  }
  const at = start - from;
  const headers = [...text.matchAll(OBJECT)].map((match) => ({ objectNumber: Number(match[1]), generation: Number(match[2]), at: from + match.index, body: match.index + match[0].length }));
  const own = headers.find((header) => header.at === start);
  const entries = text.startsWith("xref", at) ? tableEntries(text.slice(at)) : own ? streamEntries(objectAt(region, own.body)) : null;
  if (!entries || entries.prev !== before || [...entries.freed].some((objectNumber) => objectNumber !== 0 && defined(objectNumber))) {
    return null;
  }
  const seen = new Set<number>();
  const packed = new Map<number, number>();
  for (const header of headers) {
    const { objectNumber, generation } = header;
    const entry = entries.plain.get(objectNumber);
    if (seen.has(objectNumber) || (header === own ? (entry && entry.at !== header.at) || defined(objectNumber) : entry?.at !== header.at || entry.generation !== generation)) {
      return null;
    }
    seen.add(objectNumber);
    if (header === own) {
      continue;
    }
    const object = objectAt(region, header.body);
    if (object instanceof PDFRawStream && object.dict.lookup(key("Type")) === key("ObjStm")) {
      for (const member of packedNumbers(object)) {
        if (packed.has(member)) {
          return null;
        }
        packed.set(member, objectNumber);
      }
    }
  }
  const listed = [...entries.plain.keys()].every((objectNumber) => seen.has(objectNumber));
  const sound = entries.packed.size === packed.size && [...packed].every(([member, holder]) => entries.packed.get(member) === holder && !seen.has(member));
  return listed && sound ? start : null;
}

// pdf-lib keeps the last copy of an object in the file, while readers keep the one the cross-reference names. A later
// revision is only worth comparing when those are the same object.
export function laterObjectsResolve(bytes: Uint8Array, signedEnd: number, ends: RevisionEnd[], defined: (objectNumber: number) => boolean) {
  try {
    let before = lastStart(textIn(bytes.subarray(Math.max(0, signedEnd - 2048), signedEnd)));
    let from = signedEnd;
    for (const { marker, end } of ends.filter((entry) => entry.marker >= signedEnd)) {
      before = before === null ? null : sectionResolves(bytes, from, marker, before, defined);
      if (before === null) {
        return false;
      }
      from = end;
    }
    return bytes.subarray(from).every((byte) => byte === 0 || byte === 9 || byte === 10 || byte === 12 || byte === 13 || byte === 32);
  } catch {
    return false;
  }
}
