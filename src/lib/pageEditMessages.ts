import type { CompressProgress, CompressSettings } from "./compressPlan";
import type { CustomStamp } from "./customStamps";
import type { FileStamp } from "./customStampPdf";
import type { Markup } from "./markup";
import type { PageScale } from "./measurePdf";
import type { StickyNote } from "./notes";
import type { OcrPage } from "./ocrPdf";
import type { OverlayOptions } from "./overlayPlan";
import { PageEditError, type PageEdit } from "./pageEditPlan";
import type { PasswordRole } from "./pdfDecrypt";
import type { PosterOptions } from "./posterPlan";
import type { PagePicture, RedactCover, RedactMark, RedactReport } from "./redactPlan";
import type { PrepareSignatureOptions, SignaturePlaceholder, SignatureScan, ValidationMaterial } from "./signatureTypes";

export type PageEditJob =
  | { op: "edit"; bytes: Uint8Array; edit: PageEdit; password?: string }
  | { op: "extract"; bytes: Uint8Array; pages: number[]; password?: string }
  | { op: "decrypt"; bytes: Uint8Array; password?: string }
  | { op: "flatten"; bytes: Uint8Array; pages: number[] | null; password?: string }
  | { op: "poster"; bytes: Uint8Array; pages: number[] | null; options: PosterOptions; password?: string }
  | { op: "encrypt"; bytes: Uint8Array; password: string }
  | { op: "title"; bytes: Uint8Array; title: string }
  | { op: "annotations"; bytes: Uint8Array; notes: StickyNote[]; markup: Markup[]; password?: string; stamps?: CustomStamp[] }
  | { op: "readMarkup"; bytes: Uint8Array; password?: string; known?: string[] }
  | { op: "readScales"; bytes: Uint8Array; password?: string }
  | { op: "role"; bytes: Uint8Array; password: string }
  | { op: "combine"; files: Uint8Array[] }
  | { op: "overlay"; previous: Uint8Array; current: Uint8Array; options: OverlayOptions; previousPassword?: string; currentPassword?: string }
  | { op: "compress"; bytes: Uint8Array; settings: CompressSettings; password?: string }
  | { op: "textLayer"; bytes: Uint8Array; pages: OcrPage[]; password?: string }
  | { op: "redact"; bytes: Uint8Array; marks: RedactMark[]; pictures: PagePicture[]; phrases: string[]; wasmUrl: string; password?: string }
  | { op: "cover"; bytes: Uint8Array; covers: RedactCover[] }
  | { op: "scanSignatures"; bytes: Uint8Array; password?: string }
  | { op: "prepareSignature"; bytes: Uint8Array; options: PrepareSignatureOptions }
  | { op: "appendDss"; bytes: Uint8Array; material: ValidationMaterial }
  | { op: "prepareDocTimestamp"; bytes: Uint8Array };

export type PageEditResult = {
  bytes: Uint8Array;
  original?: Uint8Array;
  inserted?: number;
  unchanged?: boolean;
  role?: PasswordRole | null;
  markup?: Markup[];
  measured?: Markup[];
  drawnTextBoxes?: string[];
  subjects?: Record<string, string>;
  stamps?: FileStamp[];
  scales?: Array<PageScale | null>;
  units?: number[];
  scan?: SignatureScan;
  placeholder?: SignaturePlaceholder;
  fieldName?: string;
  removedSignatures?: number;
  leftoverImages?: boolean;
  redaction?: RedactReport;
};

export type PageEditFailure = { message: string; pageEdit: boolean };

export type PageEditResponse = { result: PageEditResult } | { failure: PageEditFailure } | { progress: CompressProgress };

export const buffersOf = (arrays: Array<Uint8Array | Uint8ClampedArray | undefined>) => [
  ...new Set(arrays.flatMap((array) => (array?.buffer instanceof ArrayBuffer ? [array.buffer] : []))),
];

export function jobBuffers(job: PageEditJob) {
  switch (job.op) {
    case "edit":
      return buffersOf([job.bytes, job.edit.kind === "insert" ? job.edit.data : undefined]);
    case "extract":
    case "compress":
    case "textLayer":
    case "redact":
    case "cover":
    case "decrypt":
    case "flatten":
    case "poster":
    case "encrypt":
    case "title":
    case "annotations":
    case "readMarkup":
    case "readScales":
    case "role":
    case "scanSignatures":
    case "prepareSignature":
    case "prepareDocTimestamp":
      return buffersOf([job.bytes]);
    case "appendDss":
      return buffersOf([job.bytes, ...job.material.certs, ...job.material.ocsps, ...job.material.crls]);
    case "combine":
      return buffersOf(job.files);
    case "overlay":
      return buffersOf([job.previous, job.current]);
  }
}

export const resultBuffers = (result: PageEditResult) =>
  buffersOf([
    result.bytes,
    result.original,
    ...(result.scan?.dss ? [...result.scan.dss.certs, ...result.scan.dss.ocsps, ...result.scan.dss.crls] : []),
    ...(result.stamps ?? []).flatMap((stamp) => (stamp.kind === "pixels" ? [stamp.rgba] : [])),
  ]);

export const failureOf = (error: unknown): PageEditFailure => ({
  message: error instanceof Error ? error.message : String(error),
  pageEdit: error instanceof PageEditError,
});

export const errorFrom = (failure: PageEditFailure) => (failure.pageEdit ? new PageEditError(failure.message) : new Error(failure.message));
