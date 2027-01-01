import { PDFDict, PDFName, PDFNumber, PDFStream, type PDFObject } from "@cantoo/pdf-lib";
import { multiply, type Matrix } from "./contentPlacements";
import { operationsIn } from "./contentTokens";
import { readStream } from "./pdfResources";
import { UnreadableError } from "./redactFonts";
import { applyTo, boundsOf, boxPoints, type Box, type Point, type Subpath } from "./redactGeometry";
import { amount, matrixOf } from "./redactResources";

const key = PDFName.of;
const LARGEST_PATTERN_CELL = 72;
const DRAWS = new Set(["Tj", "TJ", "'", '"', "Do", "BI"]);

export function checkPattern(found: PDFObject | undefined, base: Matrix, reach: Box) {
  const dict = found instanceof PDFStream ? found.dict : found instanceof PDFDict ? found : null;
  const refuse = () => {
    throw new UnreadableError("a pattern fill Clumsy can't cut");
  };
  if (!dict) {
    return;
  }
  if (!(found instanceof PDFStream)) {
    checkShading(dict.lookup(key("Shading")));
    return;
  }
  const steps = [dict.lookup(key("XStep")), dict.lookup(key("YStep"))].map((step) => (step instanceof PDFNumber ? Math.abs(step.asNumber()) : Infinity));
  const matrix = multiply(matrixOf(dict), base);
  const cell = boundsOf(boxPoints({ left: 0, bottom: 0, right: steps[0], top: steps[1] }).map((point) => applyTo(matrix, point)));
  const [width, height] = [cell.right - cell.left, cell.top - cell.bottom];
  const repeats = reach.right - reach.left > width * 2 || reach.top - reach.bottom > height * 2;
  if (!(width <= LARGEST_PATTERN_CELL && height <= LARGEST_PATTERN_CELL && repeats)) {
    refuse();
  }
  for (const { operator } of operationsIn(readStream(found))) {
    if (DRAWS.has(operator)) {
      refuse();
    }
  }
}

export function checkShading(shading: PDFObject | undefined) {
  const dict = shading instanceof PDFStream ? shading.dict : shading instanceof PDFDict ? shading : null;
  const type = dict?.lookup(key("ShadingType"));
  if (type instanceof PDFNumber && type.asNumber() > 3) {
    throw new UnreadableError("a color mesh Clumsy can't cut");
  }
}

export function pathText(list: Subpath[], back: Matrix) {
  const at = (point: Point) => applyTo(back, point).map(amount).join(" ");
  return list.map(({ start, segments, closed }) => [`${at(start)} m`, ...segments.map(({ points }) => `${points.map(at).join(" ")} ${points.length === 1 ? "l" : "c"}`), ...(closed ? ["h"] : [])].join("\n")).join("\n");
}
