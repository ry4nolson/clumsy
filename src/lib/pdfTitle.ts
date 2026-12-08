import { PDFDocument } from "@cantoo/pdf-lib";
import { hasEncryptEntry, sectionAt } from "./protection";

export async function titledPdf(bytes: Uint8Array, title: string) {
  if (!title || hasEncryptEntry(bytes) !== false) {
    return bytes;
  }
  try {
    const doc = await PDFDocument.load(bytes, { forIncrementalUpdate: true, updateMetadata: false });
    const section = sectionAt(bytes, doc.context.pdfFileDetails.prevStartXRef);
    if (!section || doc.getTitle() === title) {
      return bytes;
    }
    doc.setTitle(title);
    return await doc.commit({ useObjectStreams: section === "stream" });
  } catch {
    return bytes;
  }
}
