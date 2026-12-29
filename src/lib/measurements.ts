import { hexColor, isMeasureKind, type Markup } from "./markup";
import { MM_PER_INCH, angleOf, areaOf, defaultVolume, formatArea, formatCubicInches, formatInches, lengthOf, pathLengthOf, volumeAmount, type MeasureFormat, type MeasureKind, type VolumeUnit } from "./measure";
import { captionText, measurePoints, settingsOf } from "./measureMarkup";
import { pageLabelOf } from "./pageLabels";

export type MeasurementRow = {
  id: string;
  pageIndex: number;
  page: string;
  kind: MeasureKind;
  type: string;
  value: string;
  inches: number;
  format: MeasureFormat;
  quantity: number;
  unit: string;
  scale: string;
  color: string;
  volumeUnit: VolumeUnit | null;
};

export type MeasurementTotal = { label: string; count: number; value: string };

export const measureTypeNames: Record<MeasureKind, string> = { "measure-length": "Length", "measure-path": "Path", "measure-area": "Area", "measure-angle": "Angle", "measure-volume": "Volume" };

const QUANTITY_PLACES = 4;

const round = (value: number) => Number(value.toFixed(QUANTITY_PLACES));

export function lengthQuantity(inches: number, { unit }: MeasureFormat): [number, string] {
  if (unit === "ft-in" || unit === "ft") {
    return [round(inches / 12), "ft"];
  }
  if (unit === "in") {
    return [round(inches), "in"];
  }
  return [round((inches * MM_PER_INCH) / (unit === "m" ? 1000 : 1)), unit];
}

export function areaQuantity(squareInches: number, { unit }: MeasureFormat): [number, string] {
  if (unit === "ft-in" || unit === "ft") {
    return [round(squareInches / 144), "sq ft"];
  }
  if (unit === "in") {
    return [round(squareInches), "sq in"];
  }
  const perInch = unit === "m" ? MM_PER_INCH / 1000 : MM_PER_INCH;
  return [round(squareInches * perInch ** 2), `${unit}²`];
}

export function volumeQuantity(cubicInches: number, format: MeasureFormat, volumeUnit: VolumeUnit): [number, string] {
  const [amount, unit] = volumeAmount(cubicInches, format, volumeUnit);
  return [round(amount), unit];
}

function amountOf(markup: Markup): { inches: number; quantity: number; unit: string } {
  const { scale, format, volume = defaultVolume } = settingsOf(markup);
  const points = measurePoints(markup);
  if (markup.kind === "measure-angle") {
    const degrees = angleOf(points) ?? 0;
    return { inches: degrees, quantity: round(degrees), unit: "deg" };
  }
  if (markup.kind === "measure-area" || markup.kind === "measure-volume") {
    const squareInches = areaOf(points) * scale.inchesPerPoint ** 2;
    const inches = markup.kind === "measure-volume" ? squareInches * volume.depth : squareInches;
    const [quantity, unit] = markup.kind === "measure-volume" ? volumeQuantity(inches, format, volume.unit) : areaQuantity(inches, format);
    return { inches, quantity, unit };
  }
  const inches = (markup.kind === "measure-length" ? lengthOf(points) : pathLengthOf(points)) * scale.inchesPerPoint;
  const [quantity, unit] = lengthQuantity(inches, format);
  return { inches, quantity, unit };
}

export function measurementRow(markup: Markup, pageLabels: string[] | null): MeasurementRow | null {
  if (!isMeasureKind(markup.kind)) {
    return null;
  }
  const { scale, format, volume = defaultVolume } = settingsOf(markup);
  const { inches, quantity, unit } = amountOf(markup);
  return {
    id: markup.id,
    pageIndex: markup.pageIndex,
    page: pageLabelOf(pageLabels, markup.pageIndex + 1),
    kind: markup.kind,
    type: measureTypeNames[markup.kind],
    value: captionText(markup),
    inches,
    format,
    quantity,
    unit,
    scale: scale.label,
    color: hexColor(markup.color),
    volumeUnit: markup.kind === "measure-volume" ? volume.unit : null,
  };
}

const commonFormat = (rows: MeasurementRow[]) => {
  const counts = new Map<string, { format: MeasureFormat; count: number }>();
  for (const { format } of rows) {
    const key = `${format.unit}/${format.precision}`;
    const entry = counts.get(key) ?? { format, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0].format;
};

export function measurementTotals(rows: MeasurementRow[]): MeasurementTotal[] {
  const lengths = rows.filter((row) => row.kind === "measure-length" || row.kind === "measure-path");
  const volumes = rows.filter((row) => row.kind === "measure-volume");
  const areas = rows.filter((row) => row.kind === "measure-area");
  const totals: MeasurementTotal[] = [];
  if (lengths.length) {
    const sum = lengths.reduce((total, row) => total + row.inches, 0);
    totals.push({ label: "Total length", count: lengths.length, value: formatInches(sum, commonFormat(lengths)) });
  }
  if (areas.length) {
    const sum = areas.reduce((total, row) => total + row.inches, 0);
    totals.push({ label: "Total area", count: areas.length, value: formatArea(sum, { label: "", inchesPerPoint: 1 }, commonFormat(areas)) });
  }
  if (volumes.length) {
    const sum = volumes.reduce((total, row) => total + row.inches, 0);
    totals.push({ label: "Total volume", count: volumes.length, value: formatCubicInches(sum, commonFormat(volumes), volumes[0].volumeUnit ?? defaultVolume.unit) });
  }
  return totals;
}

const FORMULA_START = /^[=+\-@\t\r]/;

const NUMBER = /^-?\d+(\.\d+)?$/;

const inert = (text: string) => (FORMULA_START.test(text) && !NUMBER.test(text) ? `'${text}` : text);

function csvCell(text: string) {
  const safe = inert(text);
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const csvText = (lines: string[][]) => "\uFEFF" + lines.map((line) => line.map(csvCell).join(",")).join("\r\n") + "\r\n";

const tsvCell = (text: string) => inert(text.replace(/[\t\r\n]+/g, " "));

export const tsvText = (lines: string[][]) => lines.map((line) => line.map(tsvCell).join("\t")).join("\n");
