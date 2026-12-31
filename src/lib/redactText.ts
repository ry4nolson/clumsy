import type { Matrix } from "./contentPlacements";
import type { Operand } from "./contentTokens";
import type { RedactFont } from "./redactFonts";
import { applyTo, boundsOf, boxPoints, grown, overlaps, polygonTouches, type Box } from "./redactGeometry";
import { amount } from "./redactResources";

export type TextState = { size: number; charSpace: number; wordSpace: number; stretch: number; rise: number };

type Placed = { item: number; start: number; end: number; from: number; to: number; next: number };

const GLYPH_MARGIN = 0.1;

const hex = (bytes: Uint8Array) => `<${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}>`;

const scaleOf = ([a, b, c, d]: Matrix) => Math.sqrt(Math.abs(a * d - b * c));

const lowest = (values: number[]) => values.reduce((low, value) => Math.min(low, value), Infinity);

const highest = (values: number[]) => values.reduce((high, value) => Math.max(high, value), -Infinity);

function placeGlyphs(items: Operand[], font: RedactFont, { size, charSpace, wordSpace }: TextState, across: number) {
  const placed: Placed[] = [];
  const shifts = new Map<number, number>();
  let at = 0;
  items.forEach((item, index) => {
    if (item.type === "number") {
      const shift = (-item.value / 1000) * size * across;
      shifts.set(index, shift);
      at += shift;
    } else if (item.type === "string") {
      for (const { start, end, width, space } of font.glyphs(item.bytes)) {
        const next = at + (width * size + charSpace + (space ? wordSpace : 0)) * across;
        placed.push({ item: index, start, end, from: at, to: at + width * size * across, next });
        at = next;
      }
    }
  });
  return { placed, shifts, advance: at };
}

function withoutGlyphs(items: Operand[], placed: Placed[], shifts: Map<number, number>, gone: Set<Placed>, unit: number) {
  const parts: string[] = [];
  let gap = 0;
  let next = 0;
  const flush = () => {
    if (gap) {
      parts.push(amount((-gap * 1000) / unit));
      gap = 0;
    }
  };
  items.forEach((item, index) => {
    gap += shifts.get(index) ?? 0;
    let run: number[] = [];
    const endRun = () => {
      if (run.length) {
        parts.push(hex(Uint8Array.from(run)));
        run = [];
      }
    };
    for (; item.type === "string" && placed[next]?.item === index; next += 1) {
      const glyph = placed[next];
      if (gone.has(glyph)) {
        endRun();
        gap += glyph.next - glyph.from;
      } else {
        flush();
        run.push(...item.bytes.subarray(glyph.start, glyph.end));
      }
    }
    endRun();
  });
  flush();
  return `[${parts.join(" ")}] TJ`;
}

export function cutText(items: Operand[], font: RedactFont, state: TextState, matrix: Matrix, boxes: Box[]) {
  const { size, rise } = state;
  const across = font.vertical ? 1 : state.stretch;
  const { placed, shifts, advance } = placeGlyphs(items, font, state, across);
  const corners = (from: number, to: number) => {
    const [low, high] = [Math.min(from, to), Math.max(from, to)];
    const [below, above] = [font.descent * size + rise, font.ascent * size + rise].sort((a, b) => a - b);
    const box = font.vertical ? { left: -Math.abs(size) / 2, right: Math.abs(size) / 2, bottom: low, top: high } : { left: low, right: high, bottom: below, top: above };
    return boxPoints(box).map((point) => applyTo(matrix, point));
  };
  const outline = ({ from, to }: Placed) => {
    const width = Math.max(Math.abs(to - from), Math.abs(size * across) * 0.05);
    const half = width * (0.5 - GLYPH_MARGIN);
    return corners((from + to) / 2 - half, (from + to) / 2 + half);
  };
  const gone = new Set<Placed>();
  if (size * across && placed.length) {
    const spots = placed.flatMap(({ from, to }) => [from, to]);
    const reach = grown(boundsOf(corners(lowest(spots), highest(spots))), Math.abs(size) * scaleOf(matrix) * 0.05);
    if (boxes.some((box) => overlaps(box, reach))) {
      placed.filter((glyph) => boxes.some((box) => polygonTouches(outline(glyph), box))).forEach((glyph) => gone.add(glyph));
    }
  }
  const after: Matrix = font.vertical ? [1, 0, 0, 1, 0, advance] : [1, 0, 0, 1, advance, 0];
  return { removed: gone.size, text: gone.size ? withoutGlyphs(items, placed, shifts, gone, size * across) : null, after };
}
