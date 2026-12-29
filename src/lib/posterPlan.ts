export type Size = { width: number; height: number };

export type PosterOrientation = "auto" | "portrait" | "landscape";

export type PosterUnit = "in" | "cm";

export type PosterSizing = "across" | "down" | "width" | "height" | "percent";

export type PosterSetup = {
  paper: string;
  customPaper: Size;
  orientation: PosterOrientation;
  sizing: PosterSizing;
  amounts: Record<PosterSizing, number>;
  unit: PosterUnit;
  margin: number;
  overlap: number;
  align: "center" | "corner";
  cutMarks: boolean;
  labels: boolean;
  guide: boolean;
  skipBlank: boolean;
  onlyLarge: boolean;
};

export type PosterPage = { name: string; skip: number[] };

export type PosterOptions = PosterSetup & { name: string; pages: PosterPage[] };

export type PosterPlan = {
  sheet: Size;
  margin: number;
  overlap: number;
  scale: number;
  columns: number;
  rows: number;
  poster: Size;
  grid: Size;
  step: Size;
  offset: { x: number; y: number };
};

export const MAX_SHEETS = 400;
export const pointsPer: Record<PosterUnit, number> = { in: 72, cm: 72 / 2.54 };

const MAX_COUNT = 50;
const PERCENT = { min: 1, max: 5000 };
const POSTER_POINTS = { min: 36, max: 72 * 12 * 100 };
const PAPER_POINTS = { min: 144, max: 14400 };
const MAX_MARGIN = 216;
const MIN_STEP = 36;
const ROUNDING = 1e-6;
const PAPER_SLACK = 0.5;

export const CUSTOM_PAPER = "custom";

export const posterPapers = [
  { id: "letter", name: "Letter (8.5 × 11 in)", width: 612, height: 792 },
  { id: "legal", name: "Legal (8.5 × 14 in)", width: 612, height: 1008 },
  { id: "tabloid", name: "Tabloid (11 × 17 in)", width: 792, height: 1224 },
  { id: "super-b", name: "Super B (13 × 19 in)", width: 936, height: 1368 },
  { id: "arch-b", name: "Arch B (12 × 18 in)", width: 864, height: 1296 },
  { id: "arch-c", name: "Arch C (18 × 24 in)", width: 1296, height: 1728 },
  { id: "a4", name: "A4 (210 × 297 mm)", width: 595.28, height: 841.89 },
  { id: "a3", name: "A3 (297 × 420 mm)", width: 841.89, height: 1190.55 },
  { id: "a2", name: "A2 (420 × 594 mm)", width: 1190.55, height: 1683.78 },
] as const;

export function defaultPoster(locale: string): PosterSetup {
  const inches = /-(US|CA|MX)\b/i.test(locale);
  return {
    paper: inches ? "letter" : "a4",
    customPaper: inches ? { width: 612, height: 792 } : { width: 595.28, height: 841.89 },
    orientation: "auto",
    sizing: "across",
    amounts: { across: 2, down: 2, width: 1728, height: 2592, percent: 200 },
    unit: inches ? "in" : "cm",
    margin: inches ? 43.2 : 1.5 * pointsPer.cm,
    overlap: inches ? 36 : pointsPer.cm,
    align: "center",
    cutMarks: true,
    labels: true,
    guide: false,
    skipBlank: false,
    onlyLarge: false,
  };
}

const within = (value: unknown, min: number, max: number): value is number => typeof value === "number" && value >= min - ROUNDING && value <= max + ROUNDING;

export function validAmount(sizing: PosterSizing, value: unknown): value is number {
  if (sizing === "across" || sizing === "down") {
    return within(value, 1, MAX_COUNT) && Number.isInteger(value);
  }
  return sizing === "percent" ? within(value, PERCENT.min, PERCENT.max) : within(value, POSTER_POINTS.min, POSTER_POINTS.max);
}

const validPaper = (size: Partial<Size> | undefined) => within(size?.width, PAPER_POINTS.min, PAPER_POINTS.max) && within(size?.height, PAPER_POINTS.min, PAPER_POINTS.max);

export function paperSize({ paper, customPaper }: Pick<PosterSetup, "paper" | "customPaper">): Size {
  const { width, height } = paper === CUSTOM_PAPER ? customPaper : (posterPapers.find((known) => known.id === paper) ?? posterPapers[0]);
  return { width: Math.min(width, height), height: Math.max(width, height) };
}

export const lengthText = (points: number, unit: PosterUnit) => String(Number((points / pointsPer[unit]).toFixed(2)));

const lengthRange = ({ min, max }: { min: number; max: number }, unit: PosterUnit) => `from ${lengthText(min, unit)} to ${lengthText(max, unit)} ${unit}`;

export function setupProblem(setup: PosterSetup): string | null {
  const { sizing, unit, margin, overlap } = setup;
  if (setup.paper === CUSTOM_PAPER && !validPaper(setup.customPaper)) {
    return `Enter a paper size ${lengthRange(PAPER_POINTS, unit)}.`;
  }
  if (!validAmount(sizing, setup.amounts[sizing])) {
    if (sizing === "across" || sizing === "down") {
      return `Enter a whole number of sheets from 1 to ${MAX_COUNT}.`;
    }
    return sizing === "percent" ? `Enter a scale from ${PERCENT.min}% to ${PERCENT.max}%.` : `Enter a finished ${sizing} ${lengthRange(POSTER_POINTS, unit)}.`;
  }
  if (!within(margin, 0, MAX_MARGIN)) {
    return `Enter a margin ${lengthRange({ min: 0, max: MAX_MARGIN }, unit)}.`;
  }
  if (!within(overlap, 0, Infinity)) {
    return "Enter an overlap of 0 or more.";
  }
  return paperSize(setup).width - 2 * margin - 2 * overlap < MIN_STEP ? "The margin and overlap leave too little room on this paper." : null;
}

export function cleanPoster(stored: unknown, fallback: PosterSetup): PosterSetup {
  const saved = (stored && typeof stored === "object" ? stored : {}) as Partial<PosterSetup>;
  const amounts = { ...fallback.amounts };
  for (const sizing of Object.keys(amounts) as PosterSizing[]) {
    const value = saved.amounts?.[sizing];
    if (validAmount(sizing, value)) {
      amounts[sizing] = value;
    }
  }
  const flag = (name: "cutMarks" | "labels" | "guide" | "skipBlank" | "onlyLarge") => (typeof saved[name] === "boolean" ? saved[name] : fallback[name]);
  const cleaned: PosterSetup = {
    paper: saved.paper === CUSTOM_PAPER || posterPapers.some((paper) => paper.id === saved.paper) ? saved.paper! : fallback.paper,
    customPaper: validPaper(saved.customPaper) ? { width: saved.customPaper!.width, height: saved.customPaper!.height } : fallback.customPaper,
    orientation: saved.orientation === "portrait" || saved.orientation === "landscape" ? saved.orientation : "auto",
    sizing: saved.sizing && saved.sizing in amounts ? saved.sizing : fallback.sizing,
    amounts,
    unit: saved.unit === "in" || saved.unit === "cm" ? saved.unit : fallback.unit,
    margin: saved.margin ?? fallback.margin,
    overlap: saved.overlap ?? fallback.overlap,
    align: saved.align === "corner" ? "corner" : "center",
    cutMarks: flag("cutMarks"),
    labels: flag("labels"),
    guide: flag("guide"),
    skipBlank: flag("skipBlank"),
    onlyLarge: flag("onlyLarge"),
  };
  return setupProblem(cleaned) ? { ...cleaned, paper: fallback.paper, margin: fallback.margin, overlap: fallback.overlap } : cleaned;
}

const sheetsFor = (length: number, step: number, overlap: number) => Math.max(1, Math.ceil((length - overlap) / step - ROUNDING));

function scaleFor(page: Size, step: Size, { sizing, amounts, overlap }: PosterSetup) {
  switch (sizing) {
    case "across":
      return (amounts.across * step.width + overlap) / page.width;
    case "down":
      return (amounts.down * step.height + overlap) / page.height;
    case "width":
      return amounts.width / page.width;
    case "height":
      return amounts.height / page.height;
    case "percent":
      return amounts.percent / 100;
  }
}

function planOn(page: Size, sheet: Size, setup: PosterSetup): PosterPlan {
  const { overlap, margin } = setup;
  const step = { width: sheet.width - 2 * margin - overlap, height: sheet.height - 2 * margin - overlap };
  const scale = scaleFor(page, step, setup);
  const poster = { width: page.width * scale, height: page.height * scale };
  const columns = sheetsFor(poster.width, step.width, overlap);
  const rows = sheetsFor(poster.height, step.height, overlap);
  const grid = { width: columns * step.width + overlap, height: rows * step.height + overlap };
  const spare = { x: grid.width - poster.width, y: grid.height - poster.height };
  const offset = setup.align === "corner" ? { x: 0, y: spare.y } : { x: spare.x / 2, y: spare.y / 2 };
  return { sheet, margin, overlap, scale, columns, rows, poster, grid, step, offset };
}

const wholePage = (page: Size, sheet: Size): PosterPlan => ({
  sheet,
  margin: 0,
  overlap: 0,
  scale: 1,
  columns: 1,
  rows: 1,
  poster: page,
  grid: sheet,
  step: sheet,
  offset: { x: (sheet.width - page.width) / 2, y: (sheet.height - page.height) / 2 },
});

export const sheetCount = (plan: PosterPlan) => plan.columns * plan.rows;

export function posterPlan(page: Size, setup: PosterSetup): PosterPlan {
  const portrait = paperSize(setup);
  const landscape = { width: portrait.height, height: portrait.width };
  const [like, other] = page.width > page.height ? [landscape, portrait] : [portrait, landscape];
  if (setup.onlyLarge && page.width <= like.width + PAPER_SLACK && page.height <= like.height + PAPER_SLACK) {
    return wholePage(page, like);
  }
  if (setup.orientation !== "auto") {
    return planOn(page, setup.orientation === "landscape" ? landscape : portrait, setup);
  }
  const natural = planOn(page, like, setup);
  if (setup.sizing === "across" || setup.sizing === "down") {
    return natural;
  }
  const turned = planOn(page, other, setup);
  return sheetCount(turned) < sheetCount(natural) ? turned : natural;
}

export type PosterTile = { index: number; row: number; column: number; x: number; y: number };

export const posterTiles = (plan: PosterPlan): PosterTile[] =>
  Array.from({ length: sheetCount(plan) }, (_, index) => {
    const row = Math.floor(index / plan.columns);
    const column = index % plan.columns;
    return {
      index,
      row,
      column,
      x: plan.margin + plan.offset.x - column * plan.step.width,
      y: plan.margin + plan.offset.y - (plan.rows - 1 - row) * plan.step.height,
    };
  });

export function amountFrom(plan: PosterPlan, sizing: PosterSizing) {
  const amounts: Record<PosterSizing, number> = {
    across: plan.columns,
    down: plan.rows,
    width: plan.poster.width,
    height: plan.poster.height,
    percent: Math.max(PERCENT.min, Math.round(plan.scale * 100)),
  };
  return amounts[sizing];
}

export type InkGrid = { columns: number; rows: number; cells: Uint8Array };

const INK_CELL = 4;
const BLANK_ABOVE = 253;

export function inkGrid(pixels: Uint8ClampedArray, width: number, height: number): InkGrid {
  const columns = Math.ceil(width / INK_CELL);
  const rows = Math.ceil(height / INK_CELL);
  const cells = new Uint8Array(columns * rows);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / INK_CELL) * columns;
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      if (pixels[at + 3] > 0 && Math.min(pixels[at], pixels[at + 1], pixels[at + 2]) <= BLANK_ABOVE) {
        cells[row + Math.floor(x / INK_CELL)] = 1;
      }
    }
  }
  return { columns, rows, cells };
}

export function blankSheets(plan: PosterPlan, ink: InkGrid) {
  const cellsAcross = ink.columns / plan.poster.width;
  const cellsDown = ink.rows / plan.poster.height;
  const top = plan.grid.height - plan.poster.height - plan.offset.y;
  return posterTiles(plan)
    .filter(({ row, column }) => {
      const left = column * plan.step.width - plan.offset.x;
      const down = row * plan.step.height - top;
      const x1 = Math.min(ink.columns, Math.ceil((left + plan.step.width + plan.overlap) * cellsAcross) + 1);
      const y1 = Math.min(ink.rows, Math.ceil((down + plan.step.height + plan.overlap) * cellsDown) + 1);
      for (let y = Math.max(0, Math.floor(down * cellsDown) - 1); y < y1; y++) {
        for (let x = Math.max(0, Math.floor(left * cellsAcross) - 1); x < x1; x++) {
          if (ink.cells[y * ink.columns + x]) {
            return false;
          }
        }
      }
      return true;
    })
    .map(({ index }) => index);
}

export type SheetChoices = { layout: string; picked: Record<number, boolean> };

export const layoutOf = (plan: PosterPlan) => `${plan.columns}x${plan.rows}`;

export function skippedSheets(plan: PosterPlan, choices: SheetChoices | undefined, blank: number[]) {
  const picked = choices?.layout === layoutOf(plan) ? choices.picked : {};
  const empty = new Set(blank);
  return posterTiles(plan)
    .map(({ index }) => index)
    .filter((index) => !(picked[index] ?? !empty.has(index)));
}
