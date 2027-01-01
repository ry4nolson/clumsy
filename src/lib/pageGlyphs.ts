import { AnnotationMode, OPS, type PDFPageProxy } from "pdfjs-dist";
import { IDENTITY, multiply, type Matrix } from "./contentPlacements";
import { applyTo, boundsOf, boxPoints, intersection, type Box, type Point } from "./redactGeometry";

type FontInfo = { fontMatrix?: number[]; vertical?: boolean };
type ShownGlyph = { unicode?: string; width: number; isSpace?: boolean; vmetric?: number[] };

export type PageGlyph = { text: string; box: Box; core: Point[]; breakBefore: boolean; scan: number };

type State = { ctm: Matrix; font: FontInfo | null; size: number; charSpace: number; wordSpace: number; stretch: number; rise: number; leading: number; hidden: boolean };

const TOP = 0.77;
const BOTTOM = -0.21;
const SCAN_TOP = 1;
const SCAN_BOTTOM = -0.25;
const SCAN_SHARE = 0.1;
const SCANNED_PAGE = 0.5;
const HIDDEN_MODES = [3, 7];
const CORE_TOP = 0.7;
const CORE_BOTTOM = -0.15;
const CORE_MARGIN = 0.2;
const WORD_GAP = 0.18;

type CommonObjects = { get(id: string, callback: (value: unknown) => void): unknown };

const objectNamed = (page: PDFPageProxy, id: string) => new Promise<FontInfo>((resolve) => (page.commonObjs as CommonObjects).get(id, (value) => resolve(value as FontInfo)));

async function fontsOf(page: PDFPageProxy, fnArray: number[], argsArray: unknown[][]) {
  const names = new Set<string>();
  fnArray.forEach((fn, index) => {
    if (fn === OPS.setFont) {
      names.add(argsArray[index][0] as string);
    } else if (fn === OPS.setGState) {
      (argsArray[index][0] as Array<[string, [string]]>).filter(([name]) => name === "Font").forEach(([, [name]]) => names.add(name));
    }
  });
  return new Map(await Promise.all([...names].map(async (name) => [name, await objectNamed(page, name)] as const)));
}

export const pageGlyphs = async (page: PDFPageProxy) => (await readGlyphs(page)).glyphs;

export async function readGlyphs(page: PDFPageProxy): Promise<{ glyphs: PageGlyph[]; scanned: boolean }> {
  const { fnArray, argsArray } = (await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE })) as { fnArray: number[]; argsArray: unknown[][] };
  const fonts = await fontsOf(page, fnArray, argsArray);
  const found: Array<PageGlyph & { asScan: { box: Box; scan: number } }> = [];
  const [viewLeft, viewBottom, viewRight, viewTop] = page.view;
  const view = { left: viewLeft, bottom: viewBottom, right: viewRight, top: viewTop };
  const pageArea = (viewRight - viewLeft) * (viewTop - viewBottom);
  let pictured = 0;
  const stack: State[] = [];
  let state: State = { ctm: IDENTITY, font: null, size: 0, charSpace: 0, wordSpace: 0, stretch: 1, rise: 0, leading: 0, hidden: false };
  let text: Matrix = IDENTITY;
  let line: Matrix = IDENTITY;
  let last: { end: Point; along: Point; size: number } | null = null;

  const move = (x: number, y: number) => {
    line = multiply([1, 0, 0, 1, x, y], line);
    text = line;
  };

  const show = (glyphs: Array<ShownGlyph | number>) => {
    const { font, size, charSpace, wordSpace, stretch, rise } = state;
    if (!font || !size) {
      return;
    }
    const vertical = !!font.vertical;
    const unit = size * (font.fontMatrix?.[0] ?? 0.001);
    const matrix = multiply(text, state.ctm);
    const across = vertical ? 1 : stretch;
    let at = 0;
    const point = (along: number, up: number): Point => applyTo(matrix, vertical ? [up, along] : [along, up]);
    for (const glyph of glyphs) {
      if (typeof glyph === "number") {
        at -= (glyph / 1000) * size * across;
        continue;
      }
      const width = vertical ? (glyph.vmetric?.[0] ?? -1000) * unit : glyph.width * unit;
      const to = at + width * across;
      const shape = (margin: number, bottom: number, top: number) =>
        vertical
          ? boxPoints({ left: -Math.abs(size) / 2, right: Math.abs(size) / 2, bottom: Math.min(at, to), top: Math.max(at, to) }).map((corner) => applyTo(matrix, corner))
          : [
              [at + (to - at) * margin, bottom],
              [to - (to - at) * margin, bottom],
              [to - (to - at) * margin, top],
              [at + (to - at) * margin, top],
            ].map(([x, y]) => point(x, y * size + rise));
      const start = point(at, rise);
      const [ax, ay] = [point(1, 0), point(0, 0)].reduce((a, b) => [a[0] - b[0], a[1] - b[1]] as Point);
      const length = Math.hypot(ax, ay) || 1;
      const along: Point = [ax / length, ay / length];
      const height = Math.hypot(matrix[2], matrix[3]) * Math.abs(size);
      let breakBefore = !last;
      if (last) {
        const [dx, dy] = [start[0] - last.end[0], start[1] - last.end[1]];
        const forward = dx * last.along[0] + dy * last.along[1];
        const sideways = Math.abs(dx * last.along[1] - dy * last.along[0]);
        breakBefore = sideways > last.size * 0.4 || forward > last.size * WORD_GAP || forward < -last.size;
      }
      const asScan = { box: boundsOf(shape(0, SCAN_BOTTOM, SCAN_TOP)), scan: height };
      found.push({ text: glyph.unicode ?? "", box: boundsOf(shape(0, BOTTOM, TOP)), scan: 0, asScan, ...(state.hidden ? asScan : {}), core: shape(CORE_MARGIN, CORE_BOTTOM, CORE_TOP), breakBefore });
      last = { end: point(to, rise), along: vertical ? [-along[0], -along[1]] : along, size: height };
      at = to + (charSpace + (glyph.isSpace ? wordSpace : 0)) * across;
    }
    text = multiply(vertical ? [1, 0, 0, 1, 0, at] : [1, 0, 0, 1, at, 0], text);
  };

  const placedImage = () => {
    const image = boundsOf(boxPoints({ left: 0, bottom: 0, right: 1, top: 1 }).map((corner) => applyTo(state.ctm, corner)));
    const { left, bottom, right, top } = intersection(image, view);
    pictured += Math.max(0, right - left) * Math.max(0, top - bottom);
    return image;
  };

  const coverWithImage = () => {
    const image = placedImage();
    if ((image.right - image.left) * (image.top - image.bottom) < pageArea * SCAN_SHARE) {
      return;
    }
    for (const glyph of found) {
      const [x, y] = [(glyph.box.left + glyph.box.right) / 2, (glyph.box.bottom + glyph.box.top) / 2];
      if (x > image.left && x < image.right && y > image.bottom && y < image.top) {
        Object.assign(glyph, glyph.asScan);
      }
    }
  };

  fnArray.forEach((fn, index) => {
    const args = argsArray[index] as never[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...state });
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.transform:
        state.ctm = multiply([...args] as unknown as Matrix, state.ctm);
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...state });
        if (args[0]) {
          state.ctm = multiply([...(args[0] as Iterable<number>)] as Matrix, state.ctm);
        }
        break;
      case OPS.setFont:
        state.font = fonts.get(args[0]) ?? null;
        state.size = args[1];
        break;
      case OPS.setGState:
        for (const [name, value] of args[0] as Array<[string, [string, number]]>) {
          if (name === "Font" && fonts.has(value[0])) {
            state.font = fonts.get(value[0])!;
            state.size = value[1];
          }
        }
        break;
      case OPS.setCharSpacing:
        state.charSpace = args[0];
        break;
      case OPS.setWordSpacing:
        state.wordSpace = args[0];
        break;
      case OPS.setHScale:
        state.stretch = args[0] / 100;
        break;
      case OPS.setLeading:
        state.leading = args[0];
        break;
      case OPS.setTextRise:
        state.rise = args[0];
        break;
      case OPS.setTextRenderingMode:
        state.hidden = HIDDEN_MODES.includes(args[0]);
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
        coverWithImage();
        break;
      case OPS.paintImageMaskXObject:
        placedImage();
        break;
      case OPS.beginText:
        text = line = IDENTITY;
        break;
      case OPS.setTextMatrix:
        text = line = [...(args[0] as Iterable<number>)] as Matrix;
        break;
      case OPS.setLeadingMoveText:
        state.leading = -args[1];
        move(args[0], args[1]);
        break;
      case OPS.moveText:
        move(args[0], args[1]);
        break;
      case OPS.nextLine:
        move(0, -state.leading);
        break;
      case OPS.showText:
        show(args[0]);
        break;
    }
  });
  return { glyphs: found.map(({ asScan: _, ...glyph }) => glyph), scanned: pictured >= pageArea * SCANNED_PAGE };
}
