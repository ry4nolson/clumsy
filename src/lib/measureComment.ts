import type { MeasureKind } from "./measure";

const NUMBER = String.raw`(?:\d[\d.,]*|\.\d+)`;
const FRACTION = String.raw`\d+/\d+`;
const MIXED = `(?:${FRACTION}|${NUMBER}(?:[\\s-]+${FRACTION})?)`;
const FEET = String.raw`(?:'|ft\.?|feet|foot)`;
const INCHES = String.raw`(?:"|in\.?|inch|inches)`;
const UNIT = String.raw`(?:'|"|(?:ft|in|yd|mi)\.?|feet|foot|inch|inches|yards?|miles?|mm|cm|km|m|millimet(?:er|re)s?|centimet(?:er|re)s?|kilomet(?:er|re)s?|met(?:er|re)s?)`;

const whole = (pattern: string) => new RegExp(`^${pattern}$`, "i");

const lengths = [whole(`${MIXED}\\s*${FEET}[\\s,-]*${MIXED}\\s*${INCHES}`), whole(`${MIXED}\\s*${UNIT}`)];
const areas = [whole(`${NUMBER}\\s*(?:(?:sq\\.?|square)\\s*${UNIT}|sf|sy|${UNIT}\\s*(?:²|\\^?2))`)];
const volumes = [whole(`${NUMBER}\\s*(?:(?:cu\\.?|cubic)\\s*${UNIT}|cf|cy|${UNIT}\\s*(?:³|\\^?3))`)];
const angles = [whole(`${NUMBER}\\s*(?:°|deg\\.?|degrees?)`)];

const values: Record<MeasureKind, RegExp[]> = {
  "measure-length": lengths,
  "measure-path": lengths,
  "measure-area": areas,
  "measure-volume": volumes,
  "measure-angle": angles,
};

const plainQuotes = (text: string) =>
  text
    .replace(/[‘’′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/''/g, '"');

export const readsAsValue = (text: string, kind: MeasureKind) => values[kind].some((pattern) => pattern.test(plainQuotes(text.trim())));

export function commentIn(contents: string | null, kind: MeasureKind, caption = ""): string | null {
  const text = contents?.trimEnd() ?? "";
  const lastBreak = Math.max(text.lastIndexOf("\r"), text.lastIndexOf("\n"));
  const last = text.slice(lastBreak + 1).trim();
  const comment = last === caption || readsAsValue(last, kind) ? text.slice(0, Math.max(0, lastBreak)).trimEnd() : text;
  return comment || null;
}

export const contentsWith = (comment: string | null | undefined, caption: string) => [comment, caption].filter(Boolean).join("\r");
