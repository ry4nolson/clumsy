import { PDFArray, PDFDict, PDFName, PDFNumber, PDFStream, StandardFontEmbedder } from "@cantoo/pdf-lib";
import { operationsIn, type Operand } from "./contentTokens";
import { readStream } from "./pdfResources";

export class UnreadableError extends Error {}

export type Glyph = { start: number; end: number; width: number; space: boolean };

export type RedactFont = { vertical: boolean; ascent: number; descent: number; glyphs(bytes: Uint8Array): Glyph[] };

type StandardFont = Parameters<typeof StandardFontEmbedder.for>[0];

type CMap = { spaces: Array<{ length: number; low: number; high: number }>; ranges: Array<{ length: number; low: number; high: number; cid: number }>; identity: boolean };

const key = PDFName.of;
const ASCENT = 0.72;
const DESCENT = -0.2;
const UNREADABLE_FONT = "text in a font Clumsy can't measure";

const numberIn = (dict: PDFDict | undefined, name: string) => {
  const value = dict?.lookup(key(name));
  return value instanceof PDFNumber ? value.asNumber() : undefined;
};

export const numbersIn = (value: unknown) =>
  value instanceof PDFArray ? value.asArray().map((_, index) => value.lookup(index)).map((item) => (item instanceof PDFNumber ? item.asNumber() : NaN)) : [];

const nameIn = (dict: PDFDict, name: string) => {
  const value = dict.lookup(key(name));
  return value instanceof PDFName ? value.decodeText() : undefined;
};

function standardFontFor(name: string): StandardFont {
  const plain = name.replace(/^[A-Z]{6}\+/, "");
  const bold = /bold|black|heavy/i.test(plain);
  const slanted = /italic|oblique/i.test(plain);
  if (/symbol/i.test(plain)) {
    return "Symbol" as StandardFont;
  }
  if (/zapf|dingbats/i.test(plain)) {
    return "ZapfDingbats" as StandardFont;
  }
  if (/times|serif|roman|georgia|garamond/i.test(plain) && !/sans/i.test(plain)) {
    return `Times-${bold ? (slanted ? "BoldItalic" : "Bold") : slanted ? "Italic" : "Roman"}` as StandardFont;
  }
  const family = /courier|mono|consol/i.test(plain) ? "Courier" : "Helvetica";
  return `${family}${bold || slanted ? "-" : ""}${bold ? "Bold" : ""}${slanted ? "Oblique" : ""}` as StandardFont;
}

function standardWidths(dict: PDFDict, baseFont: string) {
  const embedder = StandardFontEmbedder.for(standardFontFor(baseFont));
  const isText = !/Symbol|ZapfDingbats/.test(embedder.fontName);
  const encoding = dict.lookup(key("Encoding"));
  const base = encoding instanceof PDFName ? encoding.decodeText() : encoding instanceof PDFDict ? nameIn(encoding, "BaseEncoding") : undefined;
  const widths = new Array<number>(256).fill(NaN);
  for (const point of embedder.encoding.supportedCodePoints) {
    const { code, name } = embedder.encoding.encodeUnicodeCodePoint(point);
    if (!isText || code < 128 || base === "WinAnsiEncoding") {
      widths[code] = embedder.font.getWidthOfGlyph(name) ?? NaN;
    }
  }
  if (isText && !base) {
    widths[39] = widths[96] = embedder.font.getWidthOfGlyph("quoteright") ?? NaN;
  }
  const differences = encoding instanceof PDFDict ? encoding.lookup(key("Differences")) : undefined;
  if (differences instanceof PDFArray) {
    let code = 0;
    for (let index = 0; index < differences.size(); index += 1) {
      const item = differences.lookup(index);
      if (item instanceof PDFNumber) {
        code = item.asNumber();
      } else if (item instanceof PDFName) {
        const width = embedder.font.getWidthOfGlyph(item.decodeText());
        if (width) {
          widths[code] = width;
        }
        code += 1;
      }
    }
  }
  return widths;
}

function simpleFont(dict: PDFDict): RedactFont {
  const type3 = nameIn(dict, "Subtype") === "Type3";
  const descriptor = dict.lookup(key("FontDescriptor"));
  const missing = numberIn(descriptor instanceof PDFDict ? descriptor : undefined, "MissingWidth") ?? 0;
  const listed = numbersIn(dict.lookup(key("Widths")));
  const first = numberIn(dict, "FirstChar") ?? 0;
  const matrix = numbersIn(dict.lookup(key("FontMatrix")));
  if (type3 && (matrix.length !== 6 || !listed.length || matrix[1] || matrix[2])) {
    throw new UnreadableError(UNREADABLE_FONT);
  }
  const unit = type3 ? matrix[0] : 0.001;
  const standard = listed.length ? null : standardWidths(dict, nameIn(dict, "BaseFont") ?? "Helvetica");
  const widthOf = (code: number) => {
    const width = standard ? standard[code] : listed[code - first];
    if (standard && !Number.isFinite(width) && code >= 32) {
      throw new UnreadableError(UNREADABLE_FONT);
    }
    return (Number.isFinite(width) ? width : missing) * unit;
  };
  const box = type3 ? numbersIn(dict.lookup(key("FontBBox"))) : [];
  const reach = box.length === 4 && box[3] !== box[1] ? [box[1] * matrix[3], box[3] * matrix[3]] : null;
  return {
    vertical: false,
    ascent: type3 ? (reach ? Math.max(...reach) : 1) : ASCENT,
    descent: type3 ? (reach ? Math.min(...reach) : -0.25) : DESCENT,
    glyphs: (bytes) => Array.from(bytes, (code, start) => ({ start, end: start + 1, width: widthOf(code), space: code === 32 })),
  };
}

const codeOf = (bytes: Uint8Array) => bytes.reduce((code, byte) => code * 256 + byte, 0);

const inRange = (code: number, length: number, low: number, high: number) => {
  for (let shift = 0; shift < length; shift += 1) {
    const byte = Math.floor(code / 256 ** shift) % 256;
    if (byte < Math.floor(low / 256 ** shift) % 256 || byte > Math.floor(high / 256 ** shift) % 256) {
      return false;
    }
  }
  return true;
};

function parseCMap(content: Uint8Array): CMap {
  const map: CMap = { spaces: [], ranges: [], identity: false };
  const strings = (args: Operand[]) => args.map((arg) => (arg.type === "string" ? arg.bytes : null));
  for (const { operator, args } of operationsIn(content)) {
    if (operator === "usecmap") {
      const base = args.at(-1);
      if (base?.type !== "name" || !/^Identity-[HV]$/.test(base.value)) {
        throw new UnreadableError(UNREADABLE_FONT);
      }
      map.identity = true;
      map.spaces.push({ length: 2, low: 0, high: 0xffff });
    } else if (operator === "endcodespacerange") {
      const bounds = strings(args);
      for (let index = 0; index + 1 < bounds.length; index += 2) {
        const [low, high] = [bounds[index], bounds[index + 1]];
        if (low && high) {
          map.spaces.push({ length: low.length, low: codeOf(low), high: codeOf(high) });
        }
      }
    } else if (operator === "endcidrange" || operator === "endcidchar") {
      const step = operator === "endcidrange" ? 3 : 2;
      for (let index = 0; index + step <= args.length; index += step) {
        const low = args[index];
        const high = args[index + step - 2];
        const cid = args[index + step - 1];
        if (low.type === "string" && high.type === "string" && cid.type === "number") {
          map.ranges.push({ length: low.bytes.length, low: codeOf(low.bytes), high: codeOf(high.bytes), cid: cid.value });
        }
      }
    }
  }
  if (!map.spaces.length) {
    throw new UnreadableError(UNREADABLE_FONT);
  }
  return map;
}

function cidWidths(dict: PDFDict) {
  const widths = new Map<number, number>();
  const list = dict.lookup(key("W"));
  for (let index = 0; list instanceof PDFArray && index + 1 < list.size(); ) {
    const first = list.lookup(index);
    const second = list.lookup(index + 1);
    if (!(first instanceof PDFNumber)) {
      break;
    }
    if (second instanceof PDFArray) {
      numbersIn(second).forEach((width, offset) => widths.set(first.asNumber() + offset, width));
      index += 2;
      continue;
    }
    const width = index + 2 < list.size() ? list.lookup(index + 2) : undefined;
    if (!(second instanceof PDFNumber) || !(width instanceof PDFNumber)) {
      break;
    }
    for (let cid = first.asNumber(); cid <= Math.min(second.asNumber(), 0xffff); cid += 1) {
      widths.set(cid, width.asNumber());
    }
    index += 3;
  }
  return widths;
}

function compositeFont(dict: PDFDict): RedactFont {
  const descendants = dict.lookup(key("DescendantFonts"));
  const descendant = descendants instanceof PDFArray ? descendants.lookup(0) : undefined;
  const encoding = dict.lookup(key("Encoding"));
  if (!(descendant instanceof PDFDict)) {
    throw new UnreadableError(UNREADABLE_FONT);
  }
  const named = encoding instanceof PDFName ? encoding.decodeText() : encoding instanceof PDFStream ? nameIn(encoding.dict, "CMapName") : undefined;
  if (encoding instanceof PDFName && !/^Identity-[HV]$/.test(named!)) {
    throw new UnreadableError(UNREADABLE_FONT);
  }
  const map: CMap = encoding instanceof PDFStream ? parseCMap(readStream(encoding)) : { spaces: [{ length: 2, low: 0, high: 0xffff }], ranges: [], identity: true };
  const vertical = encoding instanceof PDFStream ? numberIn(encoding.dict, "WMode") === 1 : !!named?.endsWith("V");
  if (vertical && descendant.has(key("W2"))) {
    throw new UnreadableError(UNREADABLE_FONT);
  }
  const widths = cidWidths(descendant);
  const usual = numberIn(descendant, "DW") ?? 1000;
  const down = vertical ? (numbersIn(descendant.lookup(key("DW2")))[1] ?? -1000) : 0;
  const shortest = Math.min(...map.spaces.map(({ length }) => length));
  const cids = new Map<number, number>();
  const cidOf = (code: number, length: number) => {
    const known = cids.get(code * 8 + length);
    if (known !== undefined) {
      return known;
    }
    const range = map.ranges.find((each) => each.length === length && inRange(code, length, each.low, each.high));
    const cid = range ? range.cid + code - range.low : map.identity ? code : 0;
    cids.set(code * 8 + length, cid);
    return cid;
  };
  return {
    vertical,
    ascent: ASCENT,
    descent: DESCENT,
    glyphs: (bytes) => {
      const glyphs: Glyph[] = [];
      for (let start = 0; start < bytes.length; ) {
        let length = shortest;
        for (let tried = 1; tried <= 4; tried += 1) {
          const code = codeOf(bytes.subarray(start, start + tried));
          if (start + tried <= bytes.length && map.spaces.some((space) => space.length === tried && inRange(code, tried, space.low, space.high))) {
            length = tried;
            break;
          }
        }
        const end = Math.min(start + length, bytes.length);
        const code = codeOf(bytes.subarray(start, end));
        const width = vertical ? down : (widths.get(cidOf(code, end - start)) ?? usual);
        glyphs.push({ start, end, width: width / 1000, space: end - start === 1 && code === 32 });
        start = end;
      }
      return glyphs;
    },
  };
}

export const readFont = (dict: PDFDict) => (nameIn(dict, "Subtype") === "Type0" ? compositeFont(dict) : simpleFont(dict));
