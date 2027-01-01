import { PDFBool, PDFDict, PDFDocument, PDFName, PDFNull, PDFNumber, PDFObject, PDFRawStream, PDFRef } from "@cantoo/pdf-lib";
import { IDENTITY, type Matrix } from "./contentPlacements";
import type { InlineImage, Operand, Operation } from "./contentTokens";
import { UnreadableError, numbersIn } from "./redactFonts";
import type { Box } from "./redactGeometry";

const key = PDFName.of;
const encoder = new TextEncoder();
const SPOKEN = ["ActualText", "Alt", "E"];

export const amount = (value: number) => {
  const text = Number(value.toPrecision(9)).toString();
  return text.includes("e") ? value.toFixed(12).replace(/\.?0+$/, "") : text;
};

export const nameText = (name: string) => key(name).toString();

export const matrixOf = (dict: PDFDict): Matrix => {
  const values = numbersIn(dict.lookup(key("Matrix")));
  return values.length === 6 && values.every(Number.isFinite) ? (values as Matrix) : IDENTITY;
};

export const boxOf = (dict: PDFDict, name: string): Box | null => {
  const [x1, y1, x2, y2] = numbersIn(dict.lookup(key(name)));
  return [x1, y1, x2, y2].every(Number.isFinite) ? { left: Math.min(x1, x2), bottom: Math.min(y1, y2), right: Math.max(x1, x2), top: Math.max(y1, y2) } : null;
};

export class OwnResources {
  readonly dict: PDFDict;

  constructor(
    private readonly doc: PDFDocument,
    from: PDFDict | null,
  ) {
    this.dict = from ? from.clone(doc.context) : doc.context.obj({});
    for (const [name, value] of this.dict.entries()) {
      const category = doc.context.lookup(value);
      if (category instanceof PDFDict) {
        this.dict.set(name, category.clone(doc.context));
      }
    }
  }

  lookup(category: string, name: string): PDFObject | undefined {
    return this.category(category)?.lookup(key(name));
  }

  ref(category: string, name: string): PDFObject | undefined {
    return this.category(category)?.get(key(name));
  }

  add(category: string, value: PDFObject) {
    let entries = this.category(category);
    if (!entries) {
      entries = this.doc.context.obj({}) as PDFDict;
      this.dict.set(key(category), entries);
    }
    let index = entries.keys().length;
    while (entries.has(key(`Clumsy${index}`))) {
      index += 1;
    }
    entries.set(key(`Clumsy${index}`), value);
    return nameText(`Clumsy${index}`);
  }

  private category(name: string) {
    const entries = this.dict.lookup(key(name));
    return entries instanceof PDFDict ? entries : undefined;
  }
}

const checksum = (bytes: Uint8Array) => bytes.reduce((sum, byte) => (Math.imul(sum, 31) + byte) | 0, 17);

export class NewStreams {
  private readonly known = new Map<string, Array<{ ref: PDFRef; contents: Uint8Array }>>();

  constructor(private readonly doc: PDFDocument) {}

  register(stream: PDFRawStream) {
    const { contents } = stream;
    const name = `${stream.dict} ${contents.length} ${checksum(contents)}`;
    const alike = this.known.get(name) ?? [];
    const same = alike.find((each) => each.contents.every((byte, index) => byte === contents[index]));
    if (same) {
      return same.ref;
    }
    const ref = this.doc.context.register(stream);
    this.known.set(name, [...alike, { ref, contents }]);
    return ref;
  }
}

function operandObject(doc: PDFDocument, value: Operand): PDFObject {
  switch (value.type) {
    case "number":
      return PDFNumber.of(value.value);
    case "name":
      return key(value.value);
    case "array":
      return doc.context.obj(value.items.map((item) => operandObject(doc, item)));
    case "dict": {
      const dict = doc.context.obj({}) as PDFDict;
      value.entries.forEach((entry) => dict.set(key(entry.key), operandObject(doc, entry.value)));
      return dict;
    }
    case "word":
      return value.value === "true" ? PDFBool.True : value.value === "false" ? PDFBool.False : PDFNull;
    case "string":
      throw new UnreadableError("a small picture Clumsy can't read");
  }
}

const LONG_KEYS: Record<string, string> = { BPC: "BitsPerComponent", CS: "ColorSpace", D: "Decode", DP: "DecodeParms", F: "Filter", H: "Height", IM: "ImageMask", I: "Interpolate", W: "Width" };
const LONG_SPACES: Record<string, string> = { G: "DeviceGray", RGB: "DeviceRGB", CMYK: "DeviceCMYK", I: "Indexed" };

const longSpace = (value: Operand): Operand =>
  value.type === "name" ? { type: "name", value: LONG_SPACES[value.value] ?? value.value } : value.type === "array" ? { type: "array", items: value.items.map((item) => (item.type === "string" ? item : longSpace(item))) } : value;

export function inlineImageStream(doc: PDFDocument, resources: OwnResources, { entries, data }: InlineImage) {
  const dict = doc.context.obj({ Type: "XObject", Subtype: "Image" }) as PDFDict;
  for (const [short, value] of entries) {
    const long = LONG_KEYS[short] ?? short;
    const named = long === "ColorSpace" && value.type === "name" ? resources.ref("ColorSpace", value.value) : undefined;
    dict.set(key(long), named ?? operandObject(doc, long === "ColorSpace" ? longSpace(value) : value));
  }
  return PDFRawStream.of(dict, data);
}

export function withoutSpokenText(doc: PDFDocument, content: Uint8Array, { args: [tag, properties] }: Operation, resources: OwnResources): { id: number | null; replacement: string | null } {
  if (tag?.type !== "name" || !properties) {
    return { id: null, replacement: null };
  }
  if (properties.type === "dict") {
    const id = properties.entries.find((entry) => entry.key === "MCID")?.value;
    const kept = properties.entries.filter((entry) => !SPOKEN.includes(entry.key)).map((entry) => String.fromCharCode(...content.subarray(entry.start, entry.end)));
    const speaks = kept.length < properties.entries.length;
    return { id: id?.type === "number" ? id.value : null, replacement: speaks ? `${nameText(tag.value)} << ${kept.join(" ")} >> BDC` : null };
  }
  const named = properties.type === "name" ? resources.lookup("Properties", properties.value) : undefined;
  if (!(named instanceof PDFDict)) {
    return { id: null, replacement: null };
  }
  const id = named.lookup(key("MCID"));
  let replacement: string | null = null;
  if (SPOKEN.some((name) => named.has(key(name)))) {
    const kept = named.clone(doc.context);
    SPOKEN.forEach((name) => kept.delete(key(name)));
    replacement = `${nameText(tag.value)} ${resources.add("Properties", kept)} BDC`;
  }
  return { id: id instanceof PDFNumber ? id.asNumber() : null, replacement };
}

export type Edit = { start: number; end: number; text: string };

export function withEdits(content: Uint8Array, edits: Edit[], unclosed: number) {
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
    parts.push(content.subarray(at, start), encoder.encode(text ? ` ${text}\n` : " "));
    at = end;
  }
  parts.push(content.subarray(at), encoder.encode(`\n${"Q\n".repeat(unclosed)}`));
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
