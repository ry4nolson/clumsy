import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { unpredict } from "./imagePixels";

const key = PDFName.of;

function parmsOf(dict: PDFDict) {
  const listed = dict.lookup(key("DecodeParms"));
  const entries = listed instanceof PDFArray ? listed.asArray().map((_, index) => listed.lookup(index)) : [listed];
  return entries.filter((entry): entry is PDFDict => entry instanceof PDFDict);
}

export function streamBytes(stream: PDFRawStream) {
  const { dict } = stream;
  if (dict.has(key("F")) || dict.has(key("DP"))) {
    throw new Error("This stream can't be read.");
  }
  if (!stream.contents.length) {
    return stream.contents;
  }
  const bytes = decodePDFRawStream(stream).decode();
  const numberIn = (parms: PDFDict, name: string, fallback: number) => {
    const value = parms.lookup(key(name));
    return value instanceof PDFNumber ? value.asNumber() : fallback;
  };
  const predicted = parmsOf(dict).filter((parms) => numberIn(parms, "Predictor", 1) > 1);
  if (!predicted.length) {
    return bytes;
  }
  const [parms] = predicted;
  if (predicted.length > 1 || numberIn(parms, "BitsPerComponent", 8) !== 8) {
    throw new Error("This stream can't be read.");
  }
  return unpredict(bytes, numberIn(parms, "Predictor", 1), numberIn(parms, "Columns", 1), numberIn(parms, "Colors", 1));
}
