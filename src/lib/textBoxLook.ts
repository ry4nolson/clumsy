import { PDFDict, PDFName, PDFRawStream, PDFStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { paintsBeyondText } from "./contentPlacements";
import { CALLOUT_INTENT } from "./markup";

const name = (value: string) => PDFName.of(value);

const contentOf = (stream: PDFStream) => (stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents());

export function hasDrawnTextBox(dict: PDFDict) {
  if (dict.lookup(name("Subtype")) !== name("FreeText")) {
    return false;
  }
  if (dict.lookup(name("IT")) === name(CALLOUT_INTENT) || dict.has(name("CL"))) {
    return true;
  }
  const appearances = dict.lookup(name("AP"));
  const appearance = appearances instanceof PDFDict ? appearances.lookup(name("N")) : undefined;
  if (!(appearance instanceof PDFStream)) {
    return false;
  }
  try {
    return paintsBeyondText(contentOf(appearance));
  } catch {
    return true;
  }
}
