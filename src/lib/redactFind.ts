import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageText } from "./diffTokens";
import { readGlyphs } from "./pageGlyphs";
import { findPageText } from "./pdfText";
import type { Box } from "./redactGeometry";
import { fittedToScan } from "./redactInk";
import type { RedactMark } from "./redactPlan";
import { glyphMatches, matchesIn, mayMatch, type RedactQuery } from "./redactSearch";

function itemBoxes({ items }: PageText, query: RedactQuery): Box[] {
  let text = "";
  const spans = items.map((item) => {
    const start = text.length;
    text += item.str.normalize("NFKC");
    const span = { item, start, end: text.length };
    text += item.hasEOL ? " " : "";
    return span;
  });
  return matchesIn(text, query).flatMap(({ start, end }) =>
    spans
      .filter((span) => span.item.str.trim() && span.start < end && span.end > start)
      .map(({ item: { transform, width } }) => {
        const [a, b, c, d, x, y] = transform as number[];
        const along = Math.hypot(a, b) || 1;
        const [ax, ay, ux, uy] = [(a / along) * width, (b / along) * width, c, d];
        const corners = [-0.3, 1].flatMap((rise) => [0, 1].map((run) => [x + ax * run + ux * rise, y + ay * run + uy * rise]));
        const [xs, ys] = [corners.map(([left]) => left), corners.map(([, bottom]) => bottom)];
        return { left: Math.min(...xs), bottom: Math.min(...ys), right: Math.max(...xs), top: Math.max(...ys) };
      }),
  );
}

const scansIn = new WeakMap<PDFDocumentProxy, boolean>();

export async function findToRedact(doc: PDFDocumentProxy, query: RedactQuery, signal: AbortSignal, onPage: (page: number) => void) {
  const marks: RedactMark[] = [];
  let scans = scansIn.get(doc);
  const known = scans !== undefined;
  for (let page = 0; page < doc.numPages && !signal.aborted; page++) {
    onPage(page);
    const text = await findPageText(doc, page);
    const worthReading = mayMatch(text.items.map(({ str }) => str).join(" "), query);
    if (!worthReading && (known || scans)) {
      continue;
    }
    const proxy = await doc.getPage(page + 1);
    const { glyphs, scanned } = await readGlyphs(proxy);
    scans ||= scanned;
    if (!worthReading) {
      proxy.cleanup();
      continue;
    }
    const exact = glyphMatches(glyphs, query);
    const scan = glyphs.reduce((tallest, glyph) => Math.max(tallest, glyph.scan), 0);
    const found = exact.length ? exact : itemBoxes(text, query).map((box) => ({ box, scan: Math.min(scan, box.top - box.bottom, box.right - box.left) }));
    marks.push(...(await fittedToScan(proxy, found)).map((box) => ({ page, box })));
    proxy.cleanup();
  }
  if (!signal.aborted) {
    scansIn.set(doc, !!scans);
  }
  return { marks, scans: !!scans };
}
