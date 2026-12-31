import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { UnreadableError } from "./redactFonts";
import { applyTo, boundsOf, clippedTo, type Box, type Point } from "./redactGeometry";
import type { Matrix } from "./contentPlacements";
import { unpredict } from "./imagePixels";
import type { ImageCodec } from "./pdfCompress";

export type ImageDecoders = typeof import("pdfjs-dist/image_decoders/pdf.image_decoders.mjs");

export type ImageTools = { decoders: () => Promise<ImageDecoders>; encode: ImageCodec };

type Samples = { data: Uint8Array; width: number; height: number; components: number; bits: number; photo: boolean };

const key = PDFName.of;
const LOSSLESS = new Set(["FlateDecode", "LZWDecode", "ASCII85Decode", "ASCIIHexDecode", "RunLengthDecode", "Fl", "LZW", "A85", "AHx", "RL"]);
const LONG_FILTERS: Record<string, string> = { Fl: "FlateDecode", LZW: "LZWDecode", A85: "ASCII85Decode", AHx: "ASCIIHexDecode", RL: "RunLengthDecode" };
const UNREADABLE = "a picture in a format Clumsy can't edit";
const JPEG_QUALITY = 0.92;
const MAX_SAMPLES = 400_000_000;

const numberIn = (dict: PDFDict | undefined, name: string) => {
  const value = dict?.lookup(key(name));
  return value instanceof PDFNumber ? value.asNumber() : undefined;
};

const boolIn = (dict: PDFDict | undefined, name: string) => dict?.lookup(key(name)) === PDFBool.True;

const listOf = (value: unknown) => (value instanceof PDFArray ? value.asArray().map((_, index) => value.lookup(index)) : value ? [value] : []);

function componentsOf(dict: PDFDict): number | null {
  const count = (space: unknown): number | null => {
    const family = space instanceof PDFArray ? space.lookup(0) : space;
    switch (family instanceof PDFName ? family.decodeText() : "") {
      case "DeviceGray":
      case "CalGray":
      case "Indexed":
      case "Separation":
        return 1;
      case "DeviceRGB":
      case "CalRGB":
      case "Lab":
        return 3;
      case "DeviceCMYK":
        return 4;
      case "ICCBased": {
        const profile = (space as PDFArray).lookup(1);
        return profile instanceof PDFStream ? (numberIn(profile.dict, "N") ?? null) : null;
      }
      case "DeviceN": {
        const names = (space as PDFArray).lookup(1);
        return names instanceof PDFArray ? names.size() : null;
      }
      default:
        return null;
    }
  };
  return boolIn(dict, "ImageMask") ? 1 : count(dict.lookup(key("ColorSpace")));
}

function unfiltered(stream: PDFRawStream, filters: string[], parms: unknown[]) {
  const { context } = stream.dict;
  let data = stream.contents;
  filters.forEach((filter, index) => {
    if (!LOSSLESS.has(filter)) {
      throw new UnreadableError(UNREADABLE);
    }
    const dict = context.obj({ Filter: LONG_FILTERS[filter] ?? filter });
    const options = parms[index] instanceof PDFDict ? (parms[index] as PDFDict) : undefined;
    if (options) {
      dict.set(key("DecodeParms"), options);
    }
    data = data.length ? decodePDFRawStream(PDFRawStream.of(dict, data)).decode() : data;
    const predictor = numberIn(options, "Predictor") ?? 1;
    if (predictor > 1) {
      const colors = numberIn(options, "Colors") ?? 1;
      const bits = numberIn(options, "BitsPerComponent") ?? 8;
      const columns = numberIn(options, "Columns") ?? 1;
      if (predictor === 2 && bits !== 8) {
        throw new UnreadableError(UNREADABLE);
      }
      const pixel = Math.max(1, Math.ceil((colors * bits) / 8));
      data = Number.isInteger(pixel) ? unpredict(data, predictor, Math.ceil((columns * colors * bits) / 8) / pixel, pixel) : unpredict(data, predictor, Math.ceil((columns * colors * bits) / 8), 1);
    }
  });
  return data;
}

async function samplesOf(stream: PDFRawStream, tools: ImageTools): Promise<Samples> {
  const { dict } = stream;
  const filters = listOf(dict.lookup(key("Filter"))).map((filter) => (filter instanceof PDFName ? filter.decodeText() : ""));
  const parms = listOf(dict.lookup(key("DecodeParms")));
  const width = numberIn(dict, "Width");
  const height = numberIn(dict, "Height");
  const last = filters.at(-1) ?? "";
  const options = parms[filters.length - 1] instanceof PDFDict ? (parms[filters.length - 1] as PDFDict) : undefined;
  if (dict.has(key("F")) || !width || !height || width * height > MAX_SAMPLES) {
    throw new UnreadableError(UNREADABLE);
  }
  if (!last || LOSSLESS.has(last)) {
    const components = componentsOf(dict);
    const bits = boolIn(dict, "ImageMask") ? 1 : (numberIn(dict, "BitsPerComponent") ?? 0);
    if (!components || ![1, 2, 4, 8, 16].includes(bits)) {
      throw new UnreadableError(UNREADABLE);
    }
    return { data: unfiltered(stream, filters, parms), width, height, components, bits, photo: false };
  }
  const packed = unfiltered(stream, filters.slice(0, -1), parms);
  const { JpegImage, Jbig2Image, JpxImage } = await tools.decoders();
  if (last === "DCTDecode" || last === "DCT") {
    const colorTransform = numberIn(options, "ColorTransform");
    const jpeg = new JpegImage({ colorTransform });
    jpeg.parse(packed);
    const size = { width: jpeg.width, height: jpeg.height };
    return { data: jpeg.getData({ ...size, isSourcePDF: true }), ...size, components: jpeg.numComponents, bits: 8, photo: true };
  }
  if (last === "JPXDecode") {
    const native = JpxImage.parseImageProperties(packed);
    const components = dict.has(key("ColorSpace")) || boolIn(dict, "ImageMask") ? componentsOf(dict) : native.componentsCount;
    if (!components || components > 4 || (numberIn(dict, "SMaskInData") ?? 0) > 0 || (!dict.has(key("ColorSpace")) && components !== 1 && components !== 3)) {
      throw new UnreadableError(UNREADABLE);
    }
    const data = await JpxImage.instance.decode(packed, { numComponents: components });
    return { data, width: native.width, height: native.height, components, bits: 8, photo: true };
  }
  const fax = last === "CCITTFaxDecode" || last === "CCF";
  if (!fax && last !== "JBIG2Decode") {
    throw new UnreadableError(UNREADABLE);
  }
  const globals = options?.lookup(key("JBIG2Globals"));
  const data = fax
    ? await Jbig2Image.instance.decode(packed, width, height, null, {
        K: numberIn(options, "K") ?? 0,
        EndOfLine: boolIn(options, "EndOfLine"),
        EncodedByteAlign: boolIn(options, "EncodedByteAlign"),
        Columns: numberIn(options, "Columns") ?? 1728,
        Rows: numberIn(options, "Rows") ?? 0,
        BlackIs1: boolIn(options, "BlackIs1"),
      })
    : await Jbig2Image.instance.decode(packed, width, height, globals instanceof PDFRawStream ? unfiltered(globals, listOf(globals.dict.lookup(key("Filter"))).map((filter) => (filter as PDFName).decodeText()), []) : null, undefined);
  return { data, width, height, components: 1, bits: 1, photo: false };
}

export function wipeSamples({ data, width, height, components, bits }: Omit<Samples, "photo">, area: Point[], value: 0 | 1) {
  const rowBytes = Math.ceil((width * components * bits) / 8);
  const pixels = area.map(([x, y]): Point => [x * width, (1 - y) * height]);
  const { bottom, top } = boundsOf(pixels);
  for (let row = Math.max(0, Math.floor(bottom)); row < Math.min(height, Math.ceil(top)); row += 1) {
    const band = clippedTo(pixels, { left: -Infinity, right: Infinity, bottom: row, top: row + 1 });
    if (!band.length) {
      continue;
    }
    const { left, right } = boundsOf(band);
    const from = Math.max(0, Math.floor(left)) * components * bits;
    const to = Math.min(width, Math.ceil(right)) * components * bits;
    const start = row * rowBytes;
    for (let bit = from; bit < to; ) {
      const at = start + (bit >> 3);
      if (!(bit & 7) && to - bit >= 8) {
        data[at] = value ? 0xff : 0;
        bit += 8;
      } else {
        const mask = 0x80 >> (bit & 7);
        data[at] = value ? data[at] | mask : data[at] & ~mask;
        bit += 1;
      }
    }
  }
}

const isPlainGray = (space: unknown) => space === undefined || space === key("DeviceGray") || (space instanceof PDFArray && [key("CalGray"), key("ICCBased")].includes(space.lookup(0) as PDFName));

async function wiped(doc: PDFDocument, stream: PDFStream, areas: Point[][], tools: ImageTools, role: "picture" | "mask") {
  if (!(stream instanceof PDFRawStream)) {
    throw new UnreadableError(UNREADABLE);
  }
  const samples = await samplesOf(stream, tools);
  const { width, height, components, bits, photo } = samples;
  const expected = Math.ceil((width * components * bits) / 8) * height;
  if (samples.data.length < expected) {
    const whole = new Uint8Array(expected);
    whole.set(samples.data);
    samples.data = whole;
  }
  const stencil = boolIn(stream.dict, "ImageMask");
  const decode = listOf(stream.dict.lookup(key("Decode")));
  const flipped = decode[0] instanceof PDFNumber && decode[1] instanceof PDFNumber && decode[0].asNumber() > decode[1].asNumber();
  const empty = stencil !== flipped ? 1 : 0;
  const space = stream.dict.lookup(key("ColorSpace"));
  const paper = (components === 1 || components === 3) && !(space instanceof PDFArray && [key("Indexed"), key("Separation")].includes(space.lookup(0) as PDFName)) ? 1 : 0;
  areas.forEach((area) => wipeSamples(samples, area, role === "picture" && !stencil ? paper : empty));

  const dict = stream.dict.clone(doc.context);
  for (const name of ["DecodeParms", "DL", "Metadata", "PieceInfo", "Alternates", "OPI", "SMaskInData", "Length", "Filter", "StructParent", "ID"]) {
    dict.delete(key(name));
  }
  dict.set(key("Width"), PDFNumber.of(width));
  dict.set(key("Height"), PDFNumber.of(height));
  if (!stencil) {
    dict.set(key("BitsPerComponent"), PDFNumber.of(bits));
    if (!dict.has(key("ColorSpace"))) {
      dict.set(key("ColorSpace"), key(components === 1 ? "DeviceGray" : "DeviceRGB"));
    }
  }
  const gray = components === 1 && !decode.length && isPlainGray(space) && !(stream.dict.lookup(key("Mask")) instanceof PDFArray);
  if (photo && (components === 3 || gray) && role === "picture") {
    const rgba = new Uint8ClampedArray(width * height * 4);
    const [green, blue] = gray ? [0, 0] : [1, 2];
    for (let from = 0, to = 0; to < rgba.length; from += components, to += 4) {
      rgba[to] = samples.data[from];
      rgba[to + 1] = samples.data[from + green];
      rgba[to + 2] = samples.data[from + blue];
      rgba[to + 3] = 255;
    }
    const jpeg = await tools.encode({ kind: "pixels", rgba, width, height }, { width, height }, JPEG_QUALITY).catch(() => null);
    if (jpeg) {
      dict.set(key("Filter"), key("DCTDecode"));
      if (gray) {
        dict.set(key("ColorSpace"), key("DeviceRGB"));
      }
      return PDFRawStream.of(dict, jpeg);
    }
  }
  const packed = doc.context.flateStream(new Uint8Array(samples.data.buffer, samples.data.byteOffset, expected));
  dict.set(key("Filter"), key("FlateDecode"));
  return PDFRawStream.of(dict, packed.getContents());
}

export async function wipeImage(doc: PDFDocument, stream: PDFStream, areas: Point[][], tools: ImageTools) {
  const image = await wiped(doc, stream, areas, tools, "picture");
  for (const name of ["SMask", "Mask"]) {
    const mask = stream.dict.lookup(key(name));
    if (mask instanceof PDFStream) {
      image.dict.set(key(name), doc.context.register(await wiped(doc, mask, areas, tools, "mask")));
    }
  }
  return image;
}

const UNIT: Box = { left: 0, bottom: 0, right: 1, top: 1 };

export const unitArea = (corners: Point[], toUnit: Matrix) => clippedTo(corners.map((corner) => applyTo(toUnit, corner)), UNIT);
