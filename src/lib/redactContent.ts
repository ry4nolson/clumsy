import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, type PDFDocument, type PDFObject } from "@cantoo/pdf-lib";
import { IDENTITY, multiply, type Matrix } from "./contentPlacements";
import { operationsIn, type Operand, type Operation } from "./contentTokens";
import { readStream } from "./pdfResources";
import { UnreadableError, readFont, type RedactFont } from "./redactFonts";
import {
  applyTo,
  boundsOf,
  boxPoints,
  contains,
  cutPaths,
  fillOutside,
  grown,
  intersection,
  inverse,
  overlaps,
  pointsOf,
  polygonTouches,
  strokeOutside,
  type Box,
  type Point,
  type Subpath,
} from "./redactGeometry";
import { unitArea, wipeImage, type ImageTools } from "./redactImages";
import { checkPattern, checkShading, pathText } from "./redactPaint";
import { NewStreams, OwnResources, amount, boxOf, inlineImageStream, matrixOf, withEdits, withoutSpokenText, type Edit } from "./redactResources";
import { cutText } from "./redactText";

export type RemovalTally = { glyphs: number; pictures: number; shapes: number };

export type Removal = { boxes: Box[]; tools: ImageTools; tally: RemovalTally; marked: Set<number>; replaced: Set<PDFRef>; streams: NewStreams; wiped: Map<string, PDFRef> };

type Paint = { pattern: string | null };

export type DrawState = {
  ctm: Matrix;
  clip: Box | null;
  font: RedactFont | UnreadableError | null;
  size: number;
  charSpace: number;
  wordSpace: number;
  stretch: number;
  leading: number;
  rise: number;
  lineWidth: number;
  fill: Paint;
  stroke: Paint;
};

type Marked = { operation: Operation; touched: boolean };

const key = PDFName.of;
const MAX_DEPTH = 12;
const FILLS = new Set(["f", "F", "f*", "B", "B*", "b", "b*"]);
const STROKES = new Set(["S", "s", "B", "B*", "b", "b*"]);
const CLOSES = new Set(["s", "b", "b*"]);
const SETTINGS = { Tc: "charSpace", Tw: "wordSpace", TL: "leading", Ts: "rise" } as const;

const numbersOf = (args: Operand[], count: number) => {
  const values = args.slice(-count).map((arg) => (arg.type === "number" ? arg.value : 0));
  return values.length === count ? values : null;
};

const scaleOf = ([a, b, c, d]: Matrix) => Math.sqrt(Math.abs(a * d - b * c));

const fonts = new WeakMap<PDFDict, RedactFont | UnreadableError>();

function fontOf(dict: unknown) {
  if (!(dict instanceof PDFDict)) {
    return null;
  }
  let font = fonts.get(dict);
  if (!font) {
    try {
      font = readFont(dict);
    } catch (error) {
      font = error instanceof UnreadableError ? error : new UnreadableError("text in a damaged font");
    }
    fonts.set(dict, font);
  }
  return font;
}

export const startingAt = (ctm: Matrix): DrawState => ({ ctm, clip: null, font: null, size: 0, charSpace: 0, wordSpace: 0, stretch: 1, leading: 0, rise: 0, lineWidth: 1, fill: { pattern: null }, stroke: { pattern: null } });

export async function redactContent(doc: PDFDocument, content: Uint8Array, resources: OwnResources, from: DrawState, removal: Removal, open: PDFObject[] = []): Promise<{ content: Uint8Array; touched: boolean }> {
  const { boxes, tools, tally } = removal;
  const edits: Edit[] = [];
  const stack: DrawState[] = [];
  const marked: Marked[] = [];
  let touched = false;
  let state: DrawState = { ...from };
  let line: Matrix = IDENTITY;
  let text: Matrix = IDENTITY;
  let paths: Subpath[] = [];
  let drawnBy: Array<{ start: number; end: number }> = [];
  let clipping: string | null = null;

  const covered = (box: Box) => boxes.some((each) => overlaps(each, box));
  const replace = ({ start, end }: { start: number; end: number }, replacement: string) => edits.push({ start, end, text: replacement });
  const touch = () => {
    touched = true;
    marked.forEach((entry) => (entry.touched = true));
  };

  const closeMarked = (entry: Marked | undefined) => {
    if (!entry?.touched) {
      return;
    }
    const { id, replacement } = withoutSpokenText(doc, content, entry.operation, resources);
    if (id !== null && !open.length) {
      removal.marked.add(id);
    }
    if (replacement) {
      replace(entry.operation, replacement);
    }
  };

  const show = (operation: Operation, items: Operand[], before: string) => {
    const { font } = state;
    if (font instanceof UnreadableError) {
      throw font;
    }
    if (!font) {
      if (items.some((item) => item.type === "string" && item.bytes.length)) {
        throw new UnreadableError("text with no font");
      }
      return;
    }
    const cut = cutText(items, font, state, multiply(text, state.ctm), boxes);
    text = multiply(cut.after, text);
    if (cut.text !== null) {
      touch();
      tally.glyphs += cut.removed;
      replace(operation, before + cut.text);
    }
  };

  const nextLine = (x: number, y: number) => {
    line = multiply([1, 0, 0, 1, x, y], line);
    text = line;
  };

  const paint = (operation: Operation) => {
    const { operator } = operation;
    if (CLOSES.has(operator) && paths.length) {
      paths[paths.length - 1].closed = true;
    }
    const drawn = paths.filter((path) => path.segments.length || path.closed || paths.length === 1);
    const points = drawn.flatMap(pointsOf);
    const fills = FILLS.has(operator);
    const strokes = STROKES.has(operator);
    const spread = strokes ? Math.max(0, (state.lineWidth * scaleOf(state.ctm)) / 2 - 1) : 0;
    const reach = points.length ? grown(boundsOf(points), spread + 1e-6) : null;
    if (reach && covered(reach)) {
      for (const { pattern } of boxes.some((box) => contains(box, reach)) ? [] : [...(fills ? [state.fill] : []), ...(strokes ? [state.stroke] : [])]) {
        if (pattern) {
          checkPattern(resources.lookup("Pattern", pattern), from.ctm, reach);
        }
      }
      const wide = spread ? boxes.map((box) => grown(box, spread)) : boxes;
      const filled = fills || clipping ? cutPaths(drawn, boxes, fillOutside) : [];
      const stroked = strokes ? cutPaths(drawn, wide, strokeOutside) : [];
      const isCut = (list: Subpath[]) => list.length !== drawn.length || list.some((path, index) => path !== drawn[index]);
      if (((fills || clipping) && isCut(filled)) || (strokes && isCut(stroked))) {
        const back = inverse(state.ctm);
        const even = operator.endsWith("*") ? "*" : "";
        const out: string[] = [];
        if (back && fills && filled.length) {
          out.push(pathText(filled, back), `f${even}`);
        }
        if (back && strokes && stroked.length) {
          out.push(pathText(stroked, back), "S");
        }
        if (clipping) {
          out.push(back && filled.length ? pathText(filled, back) : "0 0 0 0 re", clipping, "n");
        }
        touch();
        tally.shapes += 1;
        drawnBy.forEach((range) => replace(range, ""));
        replace(operation, out.join("\n"));
      }
    }
    if (clipping && points.length) {
      const bounds = boundsOf(points);
      state.clip = state.clip ? intersection(state.clip, bounds) : bounds;
    }
    paths = [];
    drawnBy = [];
    clipping = null;
  };

  const drawImage = async (operation: Operation, stream: PDFStream, ref: PDFObject | undefined) => {
    const corners = boxPoints({ left: 0, bottom: 0, right: 1, top: 1 }).map((point) => applyTo(state.ctm, point));
    const toUnit = inverse(state.ctm);
    if (!toUnit || !boxes.some((box) => polygonTouches(corners, box))) {
      return;
    }
    touch();
    tally.pictures += 1;
    if (ref instanceof PDFRef) {
      removal.replaced.add(ref);
    }
    if (boxes.some((box) => contains(box, boundsOf(corners)))) {
      replace(operation, "");
      return;
    }
    const areas = boxes.map((box) => unitArea(boxPoints(box), toUnit)).filter((area) => area.length > 2);
    const name = ref instanceof PDFRef ? `${ref.tag} ${JSON.stringify(areas)}` : null;
    let image = name === null ? undefined : removal.wiped.get(name);
    if (!image) {
      try {
        image = removal.streams.register(await wipeImage(doc, stream, areas, tools));
      } catch (error) {
        throw error instanceof UnreadableError ? error : new UnreadableError("a picture Clumsy can't read");
      }
      if (name !== null) {
        removal.wiped.set(name, image);
      }
    }
    replace(operation, `${resources.add("XObject", image)} Do`);
  };

  const redactForm = async (form: PDFStream, ref: PDFObject | undefined, ctm: Matrix) => {
    const matrix = multiply(matrixOf(form.dict), ctm);
    const box = boxOf(form.dict, "BBox");
    if (box && !covered(boundsOf(boxPoints(box).map((point) => applyTo(matrix, point))))) {
      return null;
    }
    if (open.length >= MAX_DEPTH || open.includes(form)) {
      throw new UnreadableError("artwork nested too deeply");
    }
    const own = form.dict.lookup(key("Resources"));
    const inside = new OwnResources(doc, own instanceof PDFDict ? own : resources.dict);
    const result = await redactContent(doc, readStream(form), inside, { ...state, ctm: matrix }, removal, [...open, form]);
    if (!result.touched) {
      return null;
    }
    if (ref instanceof PDFRef) {
      removal.replaced.add(ref);
    }
    const packed = doc.context.flateStream(result.content);
    const dict = form.dict.clone(doc.context);
    for (const name of ["DecodeParms", "Metadata", "PieceInfo", "Length", "OPI", "Ref"]) {
      dict.delete(key(name));
    }
    dict.set(key("Filter"), key("FlateDecode"));
    dict.set(key("Resources"), inside.dict);
    return removal.streams.register(PDFRawStream.of(dict, packed.getContents()));
  };

  const useGraphicsState = async (operation: Operation, name: string) => {
    const settings = resources.lookup("ExtGState", name);
    if (!(settings instanceof PDFDict)) {
      return;
    }
    const width = settings.lookup(key("LW"));
    if (width instanceof PDFNumber) {
      state.lineWidth = width.asNumber();
    }
    const font = settings.lookup(key("Font"));
    if (font instanceof PDFArray) {
      const size = font.lookup(1);
      state.font = fontOf(font.lookup(0));
      state.size = size instanceof PDFNumber ? size.asNumber() : 0;
    }
    const mask = settings.lookup(key("SMask"));
    const group = mask instanceof PDFDict ? mask.lookup(key("G")) : undefined;
    if (mask instanceof PDFDict && group instanceof PDFStream) {
      const cut = await redactForm(group, mask.get(key("G")), state.ctm);
      if (cut) {
        const copy = settings.clone(doc.context);
        const maskCopy = mask.clone(doc.context);
        maskCopy.set(key("G"), cut);
        copy.set(key("SMask"), maskCopy);
        touch();
        replace(operation, `${resources.add("ExtGState", copy)} gs`);
      }
    }
  };

  const setColor = (paintOf: "fill" | "stroke", args: Operand[]) => {
    const last = args.at(-1);
    state[paintOf] = { pattern: last?.type === "name" ? last.value : null };
  };

  const page = (x: number, y: number) => applyTo(state.ctm, [x, y]);
  const lastPoint = () => {
    const path = paths.at(-1);
    return path && !path.closed ? (path.segments.at(-1)?.points.at(-1) ?? path.start) : (path?.start ?? null);
  };
  const extend = (points: Point[]) => {
    const from = lastPoint();
    if (!from) {
      paths.push({ start: points[points.length - 1], segments: [], closed: false });
      return;
    }
    if (paths.at(-1)!.closed) {
      paths.push({ start: from, segments: [], closed: false });
    }
    paths.at(-1)!.segments.push({ points });
  };

  for (const operation of operationsIn(content)) {
    const { operator, args } = operation;
    switch (operator) {
      case "q":
        stack.push({ ...state });
        break;
      case "Q": {
        const saved = stack.pop();
        if (saved) {
          state = saved;
        } else {
          replace(operation, "");
        }
        break;
      }
      case "cm": {
        const matrix = numbersOf(args, 6);
        state.ctm = matrix ? multiply(matrix as Matrix, state.ctm) : state.ctm;
        break;
      }
      case "w":
        state.lineWidth = Math.abs(numbersOf(args, 1)?.[0] ?? state.lineWidth);
        break;
      case "gs":
        if (args.at(-1)?.type === "name") {
          await useGraphicsState(operation, (args.at(-1) as { value: string }).value);
        }
        break;
      case "scn":
        setColor("fill", args);
        break;
      case "SCN":
        setColor("stroke", args);
        break;
      case "sc":
      case "cs":
      case "g":
      case "rg":
      case "k":
        state.fill = { pattern: null };
        break;
      case "SC":
      case "CS":
      case "G":
      case "RG":
      case "K":
        state.stroke = { pattern: null };
        break;
      case "BT":
        line = IDENTITY;
        text = IDENTITY;
        break;
      case "Tf": {
        const name = args.at(-2);
        state.font = name?.type === "name" ? fontOf(resources.lookup("Font", name.value)) : null;
        state.size = numbersOf(args, 1)?.[0] ?? 0;
        break;
      }
      case "Tc":
      case "Tw":
      case "TL":
      case "Ts":
        state[SETTINGS[operator]] = numbersOf(args, 1)?.[0] ?? 0;
        break;
      case "Tz":
        state.stretch = (numbersOf(args, 1)?.[0] ?? 100) / 100;
        break;
      case "Tm": {
        const matrix = numbersOf(args, 6);
        line = matrix ? (matrix as Matrix) : line;
        text = line;
        break;
      }
      case "Td":
      case "TD": {
        const [x, y] = numbersOf(args, 2) ?? [0, 0];
        state.leading = operator === "TD" ? -y : state.leading;
        nextLine(x, y);
        break;
      }
      case "T*":
        nextLine(0, -state.leading);
        break;
      case "Tj":
        show(operation, args.slice(-1), "");
        break;
      case "TJ": {
        const list = args.at(-1);
        show(operation, list?.type === "array" ? list.items : [], "");
        break;
      }
      case "'":
        nextLine(0, -state.leading);
        show(operation, args.slice(-1), "T* ");
        break;
      case '"': {
        const [word, char] = numbersOf(args.slice(0, -1), 2) ?? [0, 0];
        state.wordSpace = word;
        state.charSpace = char;
        nextLine(0, -state.leading);
        show(operation, args.slice(-1), `${amount(word)} Tw ${amount(char)} Tc T* `);
        break;
      }
      case "m":
      case "l":
      case "c":
      case "v":
      case "y":
      case "h":
      case "re": {
        drawnBy.push(operation);
        const values = numbersOf(args, { m: 2, l: 2, c: 6, v: 4, y: 4, h: 0, re: 4 }[operator]!) ?? [];
        const at = (index: number) => page(values[index], values[index + 1]);
        if (operator === "h") {
          if (paths.length) {
            paths[paths.length - 1].closed = true;
          }
        } else if (!values.length) {
          break;
        } else if (operator === "m") {
          paths.push({ start: at(0), segments: [], closed: false });
        } else if (operator === "l") {
          extend([at(0)]);
        } else if (operator === "c") {
          extend([at(0), at(2), at(4)]);
        } else if (operator === "v") {
          extend([lastPoint() ?? at(0), at(0), at(2)]);
        } else if (operator === "y") {
          extend([at(0), at(2), at(2)]);
        } else {
          const [x, y, width, height] = values;
          paths.push({ start: page(x, y), segments: [page(x + width, y), page(x + width, y + height), page(x, y + height)].map((point) => ({ points: [point] })), closed: true });
        }
        break;
      }
      case "W":
      case "W*":
        clipping = operator;
        drawnBy.push(operation);
        break;
      case "sh": {
        const name = args.at(-1);
        if (name?.type === "name" && (!state.clip || covered(state.clip))) {
          checkShading(resources.lookup("Shading", name.value));
        }
        break;
      }
      case "BMC":
      case "BDC":
        marked.push({ operation, touched: false });
        break;
      case "EMC":
        closeMarked(marked.pop());
        break;
      case "BI":
        await drawImage(operation, inlineImageStream(doc, resources, operation.image!), undefined);
        break;
      case "Do": {
        const name = args.at(-1);
        const target = name?.type === "name" ? resources.lookup("XObject", name.value) : undefined;
        if (!(target instanceof PDFStream) || name?.type !== "name") {
          break;
        }
        const ref = resources.ref("XObject", name.value);
        if (target.dict.lookup(key("Subtype")) === key("Image")) {
          await drawImage(operation, target, ref);
        } else if (target.dict.lookup(key("Subtype")) === key("Form")) {
          const cut = await redactForm(target, ref, state.ctm);
          if (cut) {
            touch();
            replace(operation, `${resources.add("XObject", cut)} Do`);
          }
        }
        break;
      }
      default:
        if (operator === "n" || FILLS.has(operator) || STROKES.has(operator)) {
          paint(operation);
        }
    }
  }
  while (marked.length) {
    closeMarked(marked.pop());
  }
  return { content: withEdits(content, edits, stack.length), touched };
}
