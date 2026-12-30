import { PDFDict, PDFDocument, PDFFont, PDFName, PDFRef, StandardFonts } from "@cantoo/pdf-lib";
import { multiply } from "./contentPlacements";
import { PageEditError } from "./pageEditPlan";
import { copiedLayers } from "./pdfLayers";
import { embedPage, numbers, pageSource, type EmbeddedPage } from "./pdfPageForm";
import { setPageRefs } from "./pdfStructure";
import { lengthText, MAX_SHEETS, posterPlan, posterTiles, sheetCount, type PosterOptions, type PosterPlan, type PosterTile } from "./posterPlan";
import { winAnsiSafe } from "./winAnsi";

const key = PDFName.of;
const MARK_GAP = 3;
const MARK_LENGTH = 12;
const LABEL_SIZE = 8;
const MIN_LABEL_MARGIN = 14;
const NAME_LENGTH = 48;
const GUIDE_MARGIN = 54;
const GUIDE_HEADING = 60;

const line = (x0: number, y0: number, x1: number, y1: number) => `${numbers([x0, y0])} m ${numbers([x1, y1])} l S`;

const text = (font: PDFFont, value: string, size: number, x: number, y: number) =>
  `BT 0 g /Label ${numbers([size])} Tf ${numbers([x, y])} Td ${font.encodeText(winAnsiSafe(value))} Tj ET`;

function marksFor(plan: PosterPlan, tile: PosterTile) {
  const left = plan.margin;
  const bottom = plan.margin;
  const right = plan.sheet.width - plan.margin;
  const top = plan.sheet.height - plan.margin;
  const near = MARK_GAP;
  const far = MARK_GAP + MARK_LENGTH;
  const upright = (x: number) => [line(x, top + near, x, top + far), line(x, bottom - near, x, bottom - far)];
  const level = (y: number) => [line(left - near, y, left - far, y), line(right + near, y, right + far, y)];
  const cuts = [...(tile.column > 0 ? upright(left) : []), ...(tile.row > 0 ? level(top) : [])];
  const seams = [...(tile.column < plan.columns - 1 ? upright(right - plan.overlap) : []), ...(tile.row < plan.rows - 1 ? level(bottom + plan.overlap) : [])];
  return ["q 0 G 0.5 w [] 0 d", ...cuts, "[2 2] 0 d", ...seams, "Q"];
}

const titleOf = (options: PosterOptions, index: number) => {
  const name = options.name.length > NAME_LENGTH ? `${options.name.slice(0, NAME_LENGTH - 1)}…` : options.name;
  return options.pages.length > 1 ? `${name}, page ${options.pages[index]?.name ?? index + 1}` : name;
};

function sheetContent(font: PDFFont, page: EmbeddedPage, plan: PosterPlan, tile: PosterTile, options: PosterOptions, index: number) {
  const factor = plan.scale * page.unit;
  const area = [plan.margin, plan.margin, plan.sheet.width - 2 * plan.margin, plan.sheet.height - 2 * plan.margin];
  const content = [`q ${numbers(area)} re W n`, `${numbers(multiply(page.view.matrix, [factor, 0, 0, factor, tile.x, tile.y]))} cm /Page Do Q`];
  if (sheetCount(plan) > 1 && options.cutMarks) {
    content.push(...marksFor(plan, tile));
  }
  if (sheetCount(plan) > 1 && options.labels && plan.margin >= MIN_LABEL_MARGIN) {
    const label = `Sheet ${tile.index + 1} of ${sheetCount(plan)} (row ${tile.row + 1}, column ${tile.column + 1}), ${titleOf(options, index)}`;
    content.push(text(font, label, LABEL_SIZE, plan.margin + 2 * MARK_GAP, plan.sheet.height - plan.margin + 2 * MARK_GAP));
  }
  return content;
}

function guideContent(font: PDFFont, page: EmbeddedPage, plan: PosterPlan, options: PosterOptions, index: number, skipped: Set<number>) {
  const { sheet, grid, step } = plan;
  const fit = Math.min((sheet.width - 2 * GUIDE_MARGIN) / grid.width, (sheet.height - 2 * GUIDE_MARGIN - GUIDE_HEADING) / grid.height);
  const left = (sheet.width - grid.width * fit) / 2;
  const bottom = sheet.height - GUIDE_MARGIN - GUIDE_HEADING - grid.height * fit;
  const top = bottom + grid.height * fit;
  const factor = plan.scale * page.unit * fit;
  const seamX = (column: number) => left + (column === plan.columns ? grid.width : column * step.width) * fit;
  const seamY = (row: number) => top - (row === plan.rows ? grid.height : row * step.height) * fit;
  const size = Math.max(5, Math.min(18, Math.min(step.width, step.height) * fit * 0.3));
  const { unit, overlap } = options;
  const steps = overlap > 0 ? `Trim on the solid marks, lay each sheet over the dashed ones (${lengthText(overlap, unit)} ${unit} overlap), and tape.` : "Trim on the solid marks and butt the edges together.";
  const content = [
    text(font, titleOf(options, index), 14, GUIDE_MARGIN, sheet.height - GUIDE_MARGIN - 10),
    text(font, `${sheetCount(plan)} sheets, ${plan.columns} across and ${plan.rows} down. Finished size ${lengthText(plan.poster.width, unit)} × ${lengthText(plan.poster.height, unit)} ${unit}.`, 9, GUIDE_MARGIN, sheet.height - GUIDE_MARGIN - 26),
    text(font, options.cutMarks ? steps : "Sheets go in number order, left to right and top to bottom.", 9, GUIDE_MARGIN, sheet.height - GUIDE_MARGIN - 39),
    `q ${numbers([left, bottom, grid.width * fit, grid.height * fit])} re W n`,
    `${numbers(multiply(page.view.matrix, [factor, 0, 0, factor, left + plan.offset.x * fit, bottom + plan.offset.y * fit]))} cm /Page Do Q`,
    "q 0 G 0.75 w",
    ...Array.from({ length: plan.columns + 1 }, (_, column) => line(seamX(column), bottom, seamX(column), top)),
    ...Array.from({ length: plan.rows + 1 }, (_, row) => line(left, seamY(row), left + grid.width * fit, seamY(row))),
    "Q",
  ];
  for (const { index: at, row, column } of posterTiles(plan)) {
    const label = String(at + 1);
    const width = font.widthOfTextAtSize(label, size);
    const x = (seamX(column) + seamX(column + 1)) / 2;
    const y = (seamY(row) + seamY(row + 1)) / 2;
    const box = [x - width / 2 - size * 0.3, y - size * 0.7, width + size * 0.6, size * 1.4];
    content.push(`q ${skipped.has(at) ? "0.8" : "1"} g 0 G 0.5 w ${numbers(box)} re B Q`, text(font, label, size, x - width / 2, y - size * 0.36));
  }
  return content;
}

export async function buildPoster(doc: PDFDocument, pages: number[] | null, options: PosterOptions) {
  const target = await PDFDocument.create({ updateMetadata: false });
  const source = pageSource(doc, target, true);
  const font = await target.embedFont(StandardFonts.Helvetica);
  const parent = target.catalog.get(key("Pages")) as PDFRef;
  const sheets: PDFRef[] = [];

  for (const [index, pageIndex] of (pages ?? source.refs.map((_, at) => at)).entries()) {
    const page = embedPage(target, source, pageIndex);
    if (!page) {
      continue;
    }
    const plan = posterPlan({ width: page.view.width * page.unit, height: page.view.height * page.unit }, options);
    const skipped = new Set(options.pages[index]?.skip);
    const count = sheetCount(plan);
    if (sheets.length + count - skipped.size > MAX_SHEETS) {
      throw new PageEditError(`That poster needs more than ${MAX_SHEETS} sheets. Choose a smaller size.`);
    }
    const tiles = posterTiles(plan).filter((tile) => !skipped.has(tile.index));
    const group = doc.context.lookup(source.refs[pageIndex], PDFDict).lookup(key("Group"));
    const copiedGroup = group instanceof PDFDict ? target.context.register(source.copier.copy(group)) : null;
    const contents = tiles.map((tile) => sheetContent(font, page, plan, tile, options, index));
    if (options.guide && count > 1 && tiles.length) {
      contents.unshift(guideContent(font, page, plan, options, index, skipped));
    }
    for (const content of contents) {
      sheets.push(
        target.context.register(
          target.context.obj({
            Type: "Page",
            Parent: parent,
            MediaBox: [0, 0, plan.sheet.width, plan.sheet.height],
            Contents: target.context.register(target.context.flateStream(content.join("\n"))),
            Resources: { XObject: { Page: page.form }, Font: { Label: font.ref } },
            ...(copiedGroup ? { Group: copiedGroup } : {}),
          }),
        ),
      );
    }
  }

  if (!sheets.length) {
    throw new PageEditError("There are no sheets to print.");
  }
  setPageRefs(target, sheets);
  const layers = copiedLayers(doc, source.copier);
  if (layers.all.length) {
    target.catalog.set(key("OCProperties"), target.context.obj({ OCGs: layers.all, D: { Order: layers.all, OFF: layers.hidden } }));
  }
  target.catalog.set(key("ViewerPreferences"), target.context.obj({ PrintScaling: "None" }));
  await font.embed();
  return target;
}
