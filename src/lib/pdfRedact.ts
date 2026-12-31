import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { IDENTITY } from "./contentPlacements";
import { visibleBox } from "./pdfPageForm";
import { readStream, trimResources } from "./pdfResources";
import { collectGarbage, dropXfa, flattenPageTree } from "./pdfStructure";
import { redactAnnotations, silenceStructure } from "./redactAnnotations";
import { redactContent, startingAt, type Removal } from "./redactContent";
import { UnreadableError } from "./redactFonts";
import { grown, type Box } from "./redactGeometry";
import type { ImageTools } from "./redactImages";
import { leftoverMatches } from "./redactLeftovers";
import type { PagePicture, RedactCover, RedactMark, RedactReport } from "./redactPlan";
import { NewStreams, OwnResources, amount } from "./redactResources";

const key = PDFName.of;
const BLUR_CELL = 5;
const LARGEST_BLUR = 240;
const encoder = new TextEncoder();

function joined(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0)).fill(10);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length + 1;
  }
  return out;
}

function pageContent(page: PDFDict) {
  const contents = page.lookup(key("Contents"));
  const streams = contents instanceof PDFArray ? contents.asArray().map((_, index) => contents.lookup(index)) : [contents];
  return joined(
    streams.flatMap((stream) => {
      if (!(stream instanceof PDFStream)) {
        return [];
      }
      try {
        return [readStream(stream)];
      } catch {
        throw new UnreadableError("page content in a format Clumsy can't edit");
      }
    }),
  );
}

export function stripHiddenData(doc: PDFDocument, pages: PDFRef[]) {
  doc.context.trailerInfo.Info = undefined;
  dropXfa(doc);
  pages.forEach((ref) => ["Thumb", "LastModified"].forEach((name) => doc.context.lookup(ref, PDFDict).delete(key(name))));
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFStream ? object.dict : object instanceof PDFDict && object.has(key("Type")) ? object : null;
    ["Metadata", "PieceInfo"].forEach((name) => dict?.delete(key(name)));
  }
}

function showPicture(doc: PDFDocument, page: PDFDict, jpeg: Uint8Array) {
  const { left, bottom, right, top } = visibleBox(page);
  const image = doc.context.stream(jpeg, { Type: "XObject", Subtype: "Image", ...jpegSize(jpeg), ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode" });
  page.set(key("Resources"), doc.context.obj({ XObject: { Page: doc.context.register(image) } }));
  page.set(key("Contents"), doc.context.register(doc.context.flateStream(`q ${[right - left, 0, 0, top - bottom, left, bottom].map(amount).join(" ")} cm /Page Do Q\n`)));
  page.delete(key("StructParents"));
}

function jpegSize(jpeg: Uint8Array) {
  for (let at = 2; at + 9 < jpeg.length; at += 2 + jpeg[at + 2] * 256 + jpeg[at + 3]) {
    if (jpeg[at + 1] >= 0xc0 && jpeg[at + 1] <= 0xc2) {
      return { Height: jpeg[at + 5] * 256 + jpeg[at + 6], Width: jpeg[at + 7] * 256 + jpeg[at + 8] };
    }
  }
  throw new Error("The page picture couldn't be read.");
}

export async function redactDocument(doc: PDFDocument, marks: RedactMark[], pictures: PagePicture[], phrases: string[], tools: ImageTools): Promise<RedactReport> {
  const refs = flattenPageTree(doc);
  const boxesByPage = new Map<number, Box[]>();
  if (marks.some(({ page, box }) => !refs[page] || ![box.right - box.left, box.top - box.bottom].every((size) => size > 0 && size < Infinity))) {
    throw new Error("One of the redaction boxes doesn't fit its page.");
  }
  marks.forEach(({ page, box }) => boxesByPage.set(page, [...(boxesByPage.get(page) ?? []), box]));
  const tally = { glyphs: 0, pictures: 0, shapes: 0 };
  const replaced = new Set<PDFRef>();
  const streams = new NewStreams(doc);
  const wiped = new Map<string, PDFRef>();
  const spoken = new Map<PDFRef, Set<number> | "all">();
  const report: RedactReport = { ...tally, annotations: 0, fields: 0, unreadable: [], leftovers: [], attachments: 0, shared: false };
  for (const [index, boxes] of boxesByPage) {
    const page = doc.context.lookup(refs[index], PDFDict);
    const picture = pictures.find((each) => each.page === index);
    if (picture) {
      showPicture(doc, page, picture.jpeg);
      spoken.set(refs[index], "all");
      continue;
    }
    const found = page.lookup(key("Resources"));
    const resources = new OwnResources(doc, found instanceof PDFDict ? found : null);
    const removal: Removal = { boxes, tools, tally, marked: new Set(), replaced, streams, wiped };
    try {
      const { content, touched } = await redactContent(doc, pageContent(page), resources, startingAt(IDENTITY), removal);
      if (touched) {
        page.set(key("Resources"), resources.dict);
        page.set(key("Contents"), doc.context.register(doc.context.flateStream(joined([encoder.encode("q"), content, encoder.encode("Q")]))));
        spoken.set(refs[index], removal.marked);
      }
    } catch (error) {
      if (!(error instanceof UnreadableError)) {
        throw error;
      }
      report.unreadable.push({ page: index, reason: error.message });
    }
  }
  if (report.unreadable.length) {
    return report;
  }
  silenceStructure(doc, spoken);
  Object.assign(report, tally, await redactAnnotations(doc, refs, boxesByPage, tools));
  stripHiddenData(doc, refs);
  trimResources(doc, refs, []);
  collectGarbage(doc);
  report.shared = [...replaced].some((ref) => doc.context.lookup(ref));
  return Object.assign(report, leftoverMatches(doc, phrases));
}

const LIGHT: [number, number, number] = [236, 236, 236];
const DARK: [number, number, number] = [150, 150, 150];

export function blurPixels(width: number, height: number, tints: Array<[number, number, number]> | undefined, random: () => number) {
  const palette = tints?.length ? tints : [LIGHT];
  const pixels = new Uint8Array(width * height * 3);
  for (let at = 0; at < width * height; at++) {
    const tint = palette[Math.floor(random() * palette.length)];
    const shade = random() * 0.45;
    for (let channel = 0; channel < 3; channel++) {
      pixels[at * 3 + channel] = Math.round(tint[channel] * (1 - shade) + DARK[channel] * shade);
    }
  }
  return pixels;
}

export function coverDocument(doc: PDFDocument, covers: RedactCover[], random: () => number = Math.random) {
  const refs = flattenPageTree(doc);
  for (const index of new Set(covers.map(({ page }) => page))) {
    const page = refs[index] && doc.context.lookup(refs[index], PDFDict);
    if (!page) {
      continue;
    }
    const found = page.lookup(key("Resources"));
    const resources = new OwnResources(doc, found instanceof PDFDict ? found : null);
    const lines = ["q"];
    for (const { box, look, tints } of covers.filter((cover) => cover.page === index)) {
      const { left, bottom, right, top } = grown(box, 0.25);
      const size = [right - left, top - bottom];
      if (look === "black") {
        lines.push(`0 g ${[left, bottom, ...size].map(amount).join(" ")} re f`);
        continue;
      }
      const [width, height] = size.map((length) => Math.min(LARGEST_BLUR, Math.max(2, Math.round(length / BLUR_CELL))));
      const image = doc.context.flateStream(blurPixels(width, height, tints, random), { Type: "XObject", Subtype: "Image", Width: width, Height: height, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Interpolate: true });
      lines.push(`q ${amount(size[0])} 0 0 ${amount(size[1])} ${amount(left)} ${amount(bottom)} cm ${resources.add("XObject", doc.context.register(image))} Do Q`);
    }
    lines.push("Q");
    const own = page.get(key("Contents"));
    const streams = page.lookup(key("Contents"));
    const cover = doc.context.register(doc.context.flateStream(lines.join("\n")));
    page.set(key("Resources"), resources.dict);
    page.set(key("Contents"), doc.context.obj([...wrapped(doc, streams instanceof PDFArray ? streams.asArray() : own ? [own] : []), cover]));
  }
}

function wrapped(doc: PDFDocument, streams: ReturnType<PDFArray["asArray"]>) {
  const around = (text: string) => doc.context.register(doc.context.flateStream(text));
  return streams.length ? [around("q\n"), ...streams, around("\nQ\n")] : [];
}

