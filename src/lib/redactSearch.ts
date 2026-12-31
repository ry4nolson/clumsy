import { escapeFindPattern } from "./findPattern";
import type { PageGlyph } from "./pageGlyphs";
import { grown, polygonTouches, type Box } from "./redactGeometry";
import type { FoundBox } from "./redactInk";
import { findInText, type TextMatch } from "./textFind";

export type RedactPattern = "email" | "phone" | "ssn" | "card";

export type RedactQuery = { kind: "text"; text: string } | { kind: "pattern"; pattern: RedactPattern };

export const redactPatterns: Array<{ id: RedactPattern; label: string }> = [
  { id: "email", label: "Email addresses" },
  { id: "phone", label: "Phone numbers" },
  { id: "ssn", label: "Social Security numbers" },
  { id: "card", label: "Card numbers" },
];

const MOST_PHRASE_WORDS = 6;

const expressions: Record<RedactPattern, RegExp> = {
  email: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu,
  phone: /(?<![\d.-])(?:\+\d{1,3}[ .-]?(?:\(?\d{1,4}\)?[ .-]?){2,5}\d{2,4}|(?:1[ .-]?)?(?:\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4})(?![\d-])/g,
  ssn: /(?<![\d-])(?!000|666|9)\d{3}([- ])(?!00)\d{2}\1(?!0000)\d{4}(?![\d-])/g,
  card: /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g,
};

export function passesChecksum(number: string) {
  const digits = [...number.replace(/\D/g, "")].reverse().map(Number);
  const sum = digits.reduce((total, digit, index) => total + (index % 2 ? (digit * 2 > 9 ? digit * 2 - 9 : digit * 2) : digit), 0);
  return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0 && new Set(digits).size > 1;
}

export function matchesIn(text: string, query: RedactQuery): TextMatch[] {
  if (query.kind === "text") {
    const words = query.text.trim().split(/\s+/).filter(Boolean).map(escapeFindPattern);
    return words.length ? findInText(text, { query: words.join("\\s+"), regex: true, caseSensitive: false, entireWord: false, matchDiacritics: false }) : [];
  }
  return [...text.matchAll(expressions[query.pattern])]
    .filter(([found]) => query.pattern !== "card" || passesChecksum(found))
    .map(({ 0: found, index }) => ({ start: index, end: index + found.length }));
}

export function glyphText(glyphs: PageGlyph[]) {
  let text = "";
  const owners: number[] = [];
  glyphs.forEach((glyph, index) => {
    const own = glyph.text.normalize("NFKC");
    const spaced = glyph.breakBefore && text && !/\s$/.test(text) && !/^\s/.test(own) ? ` ${own}` : own;
    text += spaced;
    owners.push(...Array<number>(spaced.length).fill(index));
  });
  return { text, owners };
}

function lineBoxes(glyphs: PageGlyph[]): FoundBox[] {
  const found: FoundBox[] = [];
  for (const { box, text, scan } of glyphs) {
    if (!text.trim()) {
      continue;
    }
    const last = found.at(-1)?.box;
    const [width, height] = [box.right - box.left, box.top - box.bottom];
    const joined = last && { left: Math.min(last.left, box.left), bottom: Math.min(last.bottom, box.bottom), right: Math.max(last.right, box.right), top: Math.max(last.top, box.top) };
    const straight = joined && last && (joined.top - joined.bottom < Math.max(height, last.top - last.bottom) * 1.3 || joined.right - joined.left < Math.max(width, last.right - last.left) * 1.3);
    const near = joined && last && joined.right - joined.left < last.right - last.left + width + height * 3 && joined.top - joined.bottom < last.top - last.bottom + height + Math.max(width, height) * 3;
    if (joined && straight && near) {
      found[found.length - 1] = { box: joined, scan: Math.max(found[found.length - 1].scan, scan) };
    } else {
      found.push({ box, scan });
    }
  }
  return found;
}

const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const inWord = (char: string | undefined) => !!char && /[\p{L}\p{M}\p{N}]/u.test(char) && !UNSPACED.test(char);

function wholeScannedWords(text: string, isScan: (index: number) => boolean, { start, end }: TextMatch) {
  let [from, to] = [start, end];
  while (from > 0 && isScan(from) && inWord(text[from]) && inWord(text[from - 1])) {
    from -= 1;
  }
  while (to < text.length && isScan(to - 1) && inWord(text[to - 1]) && inWord(text[to])) {
    to += 1;
  }
  return { start: from, end: to };
}

export function glyphMatches(glyphs: PageGlyph[], query: RedactQuery): FoundBox[] {
  const { text, owners } = glyphText(glyphs);
  return matchesIn(text, query).flatMap((match) => {
    const { start, end } = wholeScannedWords(text, (index) => glyphs[owners[index]].scan > 0, match);
    const shown = [...new Set(owners.slice(start, end))].map((index) => glyphs[index]);
    return lineBoxes(shown);
  });
}

export function glyphBoxesIn(glyphs: PageGlyph[], box: Box) {
  return lineBoxes(
    glyphs.filter(({ box: own }) => {
      const [x, y] = [(own.left + own.right) / 2, (own.bottom + own.top) / 2];
      return x > box.left && x < box.right && y > box.bottom && y < box.top;
    }),
  );
}

export function mayMatch(text: string, query: RedactQuery) {
  if (query.kind === "text") {
    const packed = (value: string) => value.normalize("NFKD").replace(/[\s\p{M}]+/gu, "").toLowerCase();
    return packed(text).includes(packed(query.text));
  }
  return query.pattern === "email" ? text.normalize("NFKC").includes("@") : /(?:\d[^\d\p{L}]*){9,}/u.test(text.normalize("NFKC"));
}

export const glyphsUnder = (glyphs: PageGlyph[], box: Box) => glyphs.filter((glyph) => glyph.text.trim() && polygonTouches(glyph.core, grown(box, -0.01)));

const trimmed = (text: string) => text.replace(/^[^\p{L}\p{N}+]+|[^\p{L}\p{N}]+$/gu, "");

export function phrasesUnder(glyphs: PageGlyph[], boxes: Box[]) {
  const phrases = new Set<string>();
  for (const box of boxes) {
    const covered = new Set(glyphsUnder(glyphs, box));
    const kept = glyphs.map((glyph) => (covered.has(glyph) ? glyph : { ...glyph, text: " " }));
    const words = glyphText(kept).text.split(/\s+/).filter(Boolean);
    if (words.length && words.length <= MOST_PHRASE_WORDS && words.join("").length > 2) {
      phrases.add(trimmed(words.join(" ")));
    }
    words.filter((word) => /@/.test(word) || word.replace(/\D/g, "").length >= 4).forEach((word) => phrases.add(trimmed(word)));
  }
  return [...phrases].filter(Boolean);
}
