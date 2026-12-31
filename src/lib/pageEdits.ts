import { EncryptedPDFError, PDFDict, PDFDocument, PDFRef, degrees } from "@cantoo/pdf-lib";
import type { CompressProgress, CompressSettings } from "./compressPlan";
import { canvasCodec } from "./imageCodec";
import { failureOf, resultBuffers, type PageEditJob, type PageEditResponse, type PageEditResult } from "./pageEditMessages";
import { PageEditError, reorderedPages, uniqueSorted, type PageEdit } from "./pageEditPlan";
import { relabelRange } from "./pageLabels";
import { pageRefsOf, readPageLabels, relabelPages, writePageLabels, type LabelSource } from "./pdfPageLabels";
import { readCustomStamps } from "./customStampPdf";
import { readAnnotations, readSubjects } from "./markupPdf";
import { inPageUnits } from "./measure";
import { pageScaleOf, setPageScale } from "./measurePdf";
import { writeAnnotationsReporting } from "./notesPdf";
import { addTextLayers, type OcrPage } from "./ocrPdf";
import { buildOverlay } from "./overlayPdf";
import type { OverlayOptions } from "./overlayPlan";
import { dropPdfAClaim, encryptUncompressedStrings, installDecryptedStrings, loadDecrypting, passwordRole } from "./pdfDecrypt";
import { compressImages } from "./pdfCompress";
import { cropPages } from "./pdfCrop";
import { flattenForPrint } from "./pdfFlatten";
import { flattenForm } from "./pdfForm";
import { coverDocument, redactDocument } from "./pdfRedact";
import { trimResources } from "./pdfResources";
import { scanSignatures } from "./pdfSignatures";
import { titledPdf } from "./pdfTitle";
import { buildPoster } from "./posterPdf";
import type { PosterOptions } from "./posterPlan";
import { imageTools } from "./imageDecoders";
import type { ImageTools } from "./redactImages";
import type { PagePicture, RedactCover, RedactMark } from "./redactPlan";
import { appendDss, prepareDocTimestamp, prepareSignature } from "./pdfSignWrite";
import { collectGarbage, flattenPageTree, importPageRefs, pageLeafRefs, removePageRefs, setPageRefs, userUnitOf } from "./pdfStructure";

installDecryptedStrings();

const PASSWORD_FAILED = "This PDF's password didn't work.";
const INSERTED_LOCKED = "Pages can't be added from a password-protected PDF.";
const OVERLAY_LOCKED = "Open the password-protected PDF in a tab first, then overlay it from there.";

const passwordRefused = (error: unknown) =>
  error instanceof EncryptedPDFError || (error instanceof Error && /^(NEEDS PASSWORD|Password incorrect)/.test(error.message));

async function load(bytes: Uint8Array, password = "", refusal = PASSWORD_FAILED) {
  try {
    return await loadDecrypting(bytes, { updateMetadata: false, password });
  } catch (error) {
    if (passwordRefused(error)) {
      throw new PageEditError(refusal);
    }
    throw error;
  }
}

async function save(doc: PDFDocument) {
  collectGarbage(doc);
  return doc.save({ rewrite: true, addDefaultPage: false, updateFieldAppearances: false });
}

export async function pageCount(bytes: Uint8Array) {
  return pageLeafRefs(await load(bytes, "", INSERTED_LOCKED)).length;
}

async function importLabeled(target: PDFDocument, bytes: Uint8Array): Promise<LabelSource> {
  const source = await load(bytes, "", INSERTED_LOCKED);
  const refs = importPageRefs(target, source);
  return { refs, labels: readPageLabels(source, refs.length) };
}

function removePages(doc: PDFDocument, refs: PDFRef[], removed: Set<PDFRef>, onLeftovers?: () => void) {
  removePageRefs(doc, refs, removed);
  if (trimResources(doc, refs.filter((ref) => !removed.has(ref)), [...removed])) {
    onLeftovers?.();
  }
}

export async function applyPageEdit(bytes: Uint8Array, edit: PageEdit, password?: string, onLeftovers?: () => void) {
  const doc = await load(bytes, password);
  if (edit.kind === "protect") {
    return doc.context.isDecrypted ? save(doc) : bytes;
  }
  const refs = flattenPageTree(doc);
  const pages = doc.getPages();
  const labels = readPageLabels(doc, refs.length);
  const extra: LabelSource[] = [];
  switch (edit.kind) {
    case "move":
      setPageRefs(doc, reorderedPages(refs.length, edit.pages, edit.to).map((index) => refs[index]));
      break;
    case "delete": {
      const doomed = new Set(uniqueSorted(edit.pages).filter((page) => page >= 0 && page < refs.length).map((page) => refs[page]));
      if (doomed.size >= refs.length) {
        throw new PageEditError("A PDF needs at least one page.");
      }
      removePages(doc, refs, doomed, onLeftovers);
      break;
    }
    case "rotate":
      for (const page of uniqueSorted(edit.pages)) {
        const target = pages[page];
        if (target) {
          target.setRotation(degrees((((target.getRotation().angle + edit.by) % 360) + 360) % 360));
        }
      }
      break;
    case "insert": {
      const inserted = await importLabeled(doc, edit.data);
      const at = Math.min(Math.max(0, edit.at), refs.length);
      setPageRefs(doc, [...refs.slice(0, at), ...inserted.refs, ...refs.slice(at)]);
      extra.push(inserted);
      break;
    }
    case "label":
      writePageLabels(doc, edit.numbering && relabelRange(labels, refs.length, edit.from, edit.to, edit.numbering));
      return save(doc);
    case "scale":
      for (const page of uniqueSorted(edit.pages).filter((index) => index >= 0 && index < refs.length)) {
        const target = doc.context.lookup(refs[page], PDFDict);
        setPageScale(doc.context, target, edit.scale && inPageUnits(edit.scale, userUnitOf(target)), edit.format);
      }
      return save(doc);
    case "crop":
      cropPages(doc, refs, uniqueSorted(edit.pages).filter((index) => index >= 0 && index < refs.length), edit.rect, edit.paper);
      return save(doc);
    case "flatten":
      if (!(await flattenForm(doc))) {
        throw new PageEditError("This PDF has no form fields to flatten.");
      }
      return save(doc);
  }
  if (edit.kind !== "rotate") {
    relabelPages(doc, { refs, labels }, pageRefsOf(doc), extra);
  }
  return save(doc);
}

export async function decryptPdf(bytes: Uint8Array, password = "") {
  return save(await load(bytes, password));
}

export async function compressPdf(bytes: Uint8Array, settings: CompressSettings, password?: string, onProgress?: (progress: CompressProgress) => void, codec = canvasCodec) {
  const doc = await load(bytes, password);
  await compressImages(doc, settings, codec, onProgress);
  return save(doc);
}

export async function redactPdf(bytes: Uint8Array, marks: RedactMark[], pictures: PagePicture[], phrases: string[], tools: ImageTools, password?: string) {
  const doc = await load(bytes, password);
  const redaction = await redactDocument(doc, marks, pictures, phrases, tools);
  return { bytes: redaction.unreadable.length ? new Uint8Array() : await save(doc), redaction };
}

export async function coverPdf(bytes: Uint8Array, covers: RedactCover[]) {
  const doc = await load(bytes);
  coverDocument(doc, covers);
  return save(doc);
}

export async function textLayerPdf(bytes: Uint8Array, pages: OcrPage[], password?: string) {
  const doc = await load(bytes, password);
  flattenPageTree(doc);
  addTextLayers(doc, pages);
  return save(doc);
}

export async function encryptPdf(bytes: Uint8Array, password: string) {
  const doc = await load(bytes, password);
  collectGarbage(doc);
  dropPdfAClaim(doc);
  doc.encrypt({ userPassword: password, ownerPassword: password });
  encryptUncompressedStrings(doc);
  return doc.save({ rewrite: true, useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
}

function keepPages(doc: PDFDocument, pages: number[], onLeftovers?: () => void) {
  const refs = flattenPageTree(doc);
  const labels = readPageLabels(doc, refs.length);
  const keep = new Set(uniqueSorted(pages).filter((page) => page >= 0 && page < refs.length));
  if (!keep.size) {
    throw new PageEditError("No pages to extract.");
  }
  removePages(doc, refs, new Set(refs.filter((_, index) => !keep.has(index))), onLeftovers);
  relabelPages(doc, { refs, labels }, pageRefsOf(doc));
}

export async function extractPages(bytes: Uint8Array, pages: number[], password?: string, onLeftovers?: () => void) {
  const doc = await load(bytes, password);
  keepPages(doc, pages, onLeftovers);
  return save(doc);
}

export async function flattenedPdf(bytes: Uint8Array, pages: number[] | null, password?: string) {
  const doc = await load(bytes, password);
  if (pages) {
    keepPages(doc, pages);
  } else {
    flattenPageTree(doc);
  }
  await flattenForPrint(doc);
  return save(doc);
}

export async function posterPdf(bytes: Uint8Array, pages: number[] | null, options: PosterOptions, password?: string) {
  const doc = await load(bytes, password);
  flattenPageTree(doc);
  await flattenForPrint(doc);
  return save(await buildPoster(doc, pages, options));
}

export async function combinePdfs(files: Uint8Array[]) {
  const [first, ...rest] = files;
  const doc = await load(first, "", INSERTED_LOCKED);
  const refs = flattenPageTree(doc);
  const labels = readPageLabels(doc, refs.length);
  const extra: LabelSource[] = [];
  for (const bytes of rest) {
    extra.push(await importLabeled(doc, bytes));
  }
  const combined = [...refs, ...extra.flatMap((source) => source.refs)];
  setPageRefs(doc, combined);
  relabelPages(doc, { refs, labels }, combined, extra);
  return save(doc);
}

export async function overlayPdfs(previous: Uint8Array, current: Uint8Array, options: OverlayOptions, passwords: { previous?: string; current?: string } = {}, onProgress?: (progress: CompressProgress) => void) {
  const before = await load(previous, passwords.previous, OVERLAY_LOCKED);
  const after = await load(current, passwords.current, OVERLAY_LOCKED);
  for (const doc of [before, after]) {
    flattenPageTree(doc);
    await flattenForPrint(doc);
  }
  return save((await buildOverlay(before, after, options, onProgress)).doc);
}

export async function runPageEditJob(job: PageEditJob, onProgress?: (progress: CompressProgress) => void): Promise<PageEditResult> {
  let leftoverImages = false;
  const onLeftovers = () => {
    leftoverImages = true;
  };
  switch (job.op) {
    case "edit": {
      const inserted = job.edit.kind === "insert" ? await pageCount(job.edit.data) : 0;
      const bytes = await applyPageEdit(job.bytes, job.edit, job.password, onLeftovers);
      return { bytes, original: job.bytes, inserted, unchanged: bytes === job.bytes, leftoverImages };
    }
    case "extract": {
      const bytes = await extractPages(job.bytes, job.pages, job.password, onLeftovers);
      return { bytes, leftoverImages };
    }
    case "compress":
      return { bytes: await compressPdf(job.bytes, job.settings, job.password, onProgress) };
    case "textLayer":
      return { bytes: await textLayerPdf(job.bytes, job.pages, job.password) };
    case "redact":
      return redactPdf(job.bytes, job.marks, job.pictures, job.phrases, imageTools(job.wasmUrl), job.password);
    case "cover":
      return { bytes: await coverPdf(job.bytes, job.covers) };
    case "decrypt":
      return { bytes: await decryptPdf(job.bytes, job.password) };
    case "flatten":
      return { bytes: await flattenedPdf(job.bytes, job.pages, job.password) };
    case "poster":
      return { bytes: await posterPdf(job.bytes, job.pages, job.options, job.password) };
    case "encrypt":
      return { bytes: await encryptPdf(job.bytes, job.password) };
    case "title":
      return { bytes: await titledPdf(job.bytes, job.title) };
    case "annotations":
      return writeAnnotationsReporting(job.bytes, job.notes, job.markup, job.password, job.stamps);
    case "readMarkup": {
      const doc = await load(job.bytes, job.password);
      return { bytes: new Uint8Array(), ...readAnnotations(doc), subjects: readSubjects(doc), stamps: readCustomStamps(doc, job.known) };
    }
    case "readScales": {
      const doc = await load(job.bytes, job.password);
      const pages = pageLeafRefs(doc).map((ref) => doc.context.lookup(ref, PDFDict));
      return { bytes: new Uint8Array(), scales: pages.map(pageScaleOf), units: pages.map(userUnitOf) };
    }
    case "role":
      return { bytes: new Uint8Array(), role: await passwordRole(job.bytes, job.password).catch(() => null) };
    case "combine":
      return { bytes: await combinePdfs(job.files) };
    case "overlay":
      return { bytes: await overlayPdfs(job.previous, job.current, job.options, { previous: job.previousPassword, current: job.currentPassword }, onProgress) };
    case "scanSignatures":
      return { bytes: new Uint8Array(), scan: await scanSignatures(job.bytes, job.password) };
    case "prepareSignature": {
      const { bytes, placeholder, fieldName } = await prepareSignature(job.bytes, job.options);
      return { bytes, placeholder, fieldName };
    }
    case "appendDss":
      return { bytes: await appendDss(job.bytes, job.material) };
    case "prepareDocTimestamp": {
      const { bytes, placeholder, fieldName } = await prepareDocTimestamp(job.bytes);
      return { bytes, placeholder, fieldName };
    }
  }
}

export async function answerPageEditJob(job: PageEditJob, onProgress?: (progress: CompressProgress) => void): Promise<[PageEditResponse, ArrayBuffer[]]> {
  try {
    const result = await runPageEditJob(job, onProgress);
    return [{ result }, resultBuffers(result)];
  } catch (error) {
    return [{ failure: failureOf(error) }, []];
  }
}
