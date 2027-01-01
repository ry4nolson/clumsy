import { readFileSync } from "node:fs";
import * as decoders from "pdfjs-dist/image_decoders/pdf.image_decoders.mjs";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFObject, PDFRawStream, PDFStream, PDFString, StandardFonts, decodePDFRawStream } from "@cantoo/pdf-lib";
import { redactDocument } from "../src/lib/pdfRedact";
import type { Box } from "../src/lib/redactGeometry";
import type { ImageTools } from "../src/lib/redactImages";
import type { PagePicture } from "../src/lib/redactPlan";
import { openPdf } from "./pdfjsNode";

const wasm = new URL("../node_modules/pdfjs-dist/wasm/", import.meta.url);

decoders.JpxImage.setOptions({
  useWasm: true,
  useWorkerFetch: false,
  wasmUrl: "",
  handler: { sendWithPromise: async (_: string, { filename }: { filename: string }) => new Uint8Array(readFileSync(new URL(filename, wasm))) },
});

export const tools: ImageTools = { decoders: async () => decoders, encode: async () => null };

export const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAgAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxKiiiviT+oD9OKKKK+2P5fCiivxnoA/Ziivxnr9mKAPzHooor4k/qA/Tiiiivtj+Xwr8Z6/ZiigD8Z6/ZiiigD//Z";

export const GRAY_JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//wAALCAAgAEABAREA/8QAFwABAQEBAAAAAAAAAAAAAAAAAAcEBv/EACAQAAEFAAIDAQEAAAAAAAAAAAABAgMEBQYREhMhIjH/2gAIAQEAAD8A78AAAAAAm3LeUbWdyS3Up3fXBH4eLfUxeu2NVfqp3/VUx4/L9+ztUa89/wAopbEbHt9MadtVyIqfGlVAABKuaZOnZ5VdmrZ1uaJ3h4vjgc5q/hqfFRDDh42tFvZ0kuXdYxlqJznOrvRGojk7VV6LGAAAAf/Z";

export const JPX =
  "AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAIAAAAEAAAwcHAAAAAAAPY29scgEAAAAAABAAAARoanAyY/9P/1EALwAAAAAAQAAAACAAAAAAAAAAAAAAAEAAAAAgAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAUEBAAB/1wAE0BASEhQSEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAD4QAB/5PPtAwKv7/fgBgJwtzfgBgJwtzH2gcPqA5+YGAL/qkL/kcMTojPwA4fUBz8wQAMJA8L9yYMTf8/z8AOH1Ac/MEADCQPC/cmDE3/P8/AKn4A8fgEABg+TjFvRaRAD18YQhX68+ZRGQL0HU2AX3/PwC5+APH4BAAYNQw5Ede1woObPxhCFfrz5lEZAvQdTYBff8/ALn4A8fgEABg1DDkR17XCg5s/GEIV+vPmURkC9B1NgF9/z8BqfgJw+0SAKLZ9AanQ9F9tyVsCq/mDfmWymx2ABpwjzX8xgX/NzCg4Cr86uXfPXZAjqD9OJpO1A2MpAhUOduBMPVZVD2kbz8ByfgJw+0SAFynfQviW2O5Z+xM0OweqEvujiIm/O4oXOEGcRzGBf83MKDgKvzq5d89dkCOoP04mk7UDYykCFQ524Ew9VlUPaRvPwHJ+AnD7RIAXKd9C+JbY7ln7EzQ7B6oS+6OIib87ihc4QZxHMYF/zcwoOAq/Orl3z12QI6g/TiaTtQNjKQIVDnbgTD1WVQ9pG8/Aqn4D0PtEwELSr56aqbJ0NGYVqXYfdmr7ZtwKWP6zp9X13kQnResxXtOtlAohHNTkL0nlIxhdXn2qg/dYpgIEP3ZzduHmNEThtLkawDSePz77IgdzZGgwcEcc+MEyz7rQ7wfPwKp+A9D7RMAhbKJ1aOTXcCzs0PG842FVgc0ClCiQoOat2+Lw53kToVYAUcq0bVbXObdJ5SMYXV59qoP3WKYCBD92c3bh5jRE4bS5GsA0nj8++yIHc2RoMHBHHPjBMs+60O8Hz8CqfgPQ+0TAIWyidWjk13As7NDxvONhVYHNApQokKDmrdvi8Od5E6FWAFHKtG1W1zm3SeUjGF1efaqD91imAgQ/dnN24eY0ROG0uRrANJ4/PvsiB3NkaDBwRxz4wTLPutDvB8/Arn4D0PtCwKBV+sGHELR9qihNUVIyaTVt5I5aQy1rR/NmqvKQ/iNVv5aER4z6xoKML9+AUttiardw+QU2BrrqWxXzO3tSxqHiVfItGCikoH9226M13+MCTx8Fq8/Asn4D0PtCwKBV+sGHELPp3bo4VOrCoHD/R3u740M1u17FiNRmWJq+ML/NLwRhf4zo8YX7gFLbYmq3cPkFNga66lsV8zt7Usah4lXyLRgopKB/dtujNd/jAk8fBavPwLJ+A9D7QsCgVfrBhxCz6d26OFTqwqBw/0d7u+NDNbtexYjUZliavjC/zS8EYX+M6PGF+4BS22Jqt3D5BTYGuupbFfM7e1LGoeJV8i0YKKSgf3bbozXf4wJPHwWr/9k=";

export const CCITT = "350327fff205eafffffffffffffffc7fff80080080";

export const bytesOf = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

export const latin = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

export async function everythingIn(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const found: string[] = [latin(bytes)];
  const visit = (object: PDFObject | undefined) => {
    if (object instanceof PDFString || object instanceof PDFHexString) {
      found.push(object.decodeText());
    } else if (object instanceof PDFName) {
      found.push(object.decodeText());
    } else if (object instanceof PDFDict) {
      object.values().forEach(visit);
    } else if (object instanceof PDFArray) {
      object.asArray().forEach(visit);
    } else if (object instanceof PDFStream) {
      visit(object.dict);
      if (object instanceof PDFRawStream && !/DCT|JPX|CCITT/.test(String(object.dict.lookup(PDFName.of("Filter"))))) {
        const content = latin(decodePDFRawStream(object).decode());
        found.push(content, content.replace(/<([0-9a-fA-F\s]*)>/g, (_, digits: string) => Buffer.from(digits.replace(/\s/g, ""), "hex").toString("latin1")).replace(/\)?\s*-?[\d.]*\s*\(?/g, (gap) => (/[()]/.test(gap) ? "" : gap)));
      }
    }
  };
  doc.context.enumerateIndirectObjects().forEach(([, object]) => visit(object));
  return found.join("\n");
}

export type Item = { str: string; x: number; y: number };

export async function textOn(bytes: Uint8Array, page = 1): Promise<Item[]> {
  const pdf = await openPdf(bytes);
  const { items } = await (await pdf.getPage(page)).getTextContent();
  await pdf.loadingTask.destroy();
  return items.flatMap((item) => ("str" in item && item.str.trim() ? [{ str: item.str, x: item.transform[4], y: item.transform[5] }] : []));
}

export async function pageWith(content: string, resources: (doc: PDFDocument) => Record<string, unknown> | Promise<Record<string, unknown>> = () => ({})) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const extra = await resources(doc);
  page.node.set(PDFName.of("Resources"), doc.context.obj({ Font: { F1: font.ref }, ...extra } as Parameters<typeof doc.context.obj>[0]) as PDFObject);
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(content)));
  return doc;
}

export const box = (left: number, bottom: number, right: number, top: number): Box => ({ left, bottom, right, top });

export async function redacted(source: PDFDocument, boxes: Box[] | Array<{ page: number; box: Box }>, options: { phrases?: string[]; pictures?: PagePicture[] } = {}) {
  await source.flush();
  const doc = await PDFDocument.load(await source.save({ useObjectStreams: false }), { updateMetadata: false });
  const marks = boxes.map((entry) => ("box" in entry ? entry : { page: 0, box: entry }));
  const report = await redactDocument(doc, marks, options.pictures ?? [], options.phrases ?? [], tools);
  return { report, bytes: await doc.save({ useObjectStreams: false }), doc };
}

export async function savedImage(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pictures = doc.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object): object is PDFRawStream => object instanceof PDFRawStream && object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
  if (pictures.length !== 1) {
    throw new Error(`Expected one picture, found ${pictures.length}.`);
  }
  return { data: decodePDFRawStream(pictures[0]).decode() };
}
