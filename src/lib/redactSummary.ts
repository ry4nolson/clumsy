import type { LeftoverPlace } from "./redactPlan";
import type { RedactOutcome } from "./redactRun";

export type RedactSummary = { removed: string; notes: string[]; leftovers: Array<{ place: string; text: string }> };

const places: Record<LeftoverPlace, string> = {
  bookmark: "Bookmark",
  comment: "Comment",
  form: "Form field",
  script: "Script",
  link: "Link",
  other: "Hidden data",
};

export const SCAN_WARNING = "Some of these pages are scans. A search only finds the words text recognition read correctly, so it can miss some. Look every page over yourself before you share this.";

const counted = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

const listed = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

const pageList = (pages: number[], nameOf: (page: number) => string) => {
  const names = [...new Set(pages)].sort((one, other) => one - other).map(nameOf);
  const shown = names.slice(0, 12);
  return `${names.length === 1 ? "page" : "pages"} ${listed(names.length > shown.length ? [...shown, `${names.length - shown.length} more`] : shown)}`;
};

export function redactSummary({ report, pictured, alsoOn }: Pick<RedactOutcome, "report" | "pictured" | "alsoOn">, nameOf: (page: number) => string, searchedScans = false): RedactSummary {
  const parts = [
    report.glyphs && counted(report.glyphs, "character"),
    report.pictures && `parts of ${counted(report.pictures, "picture")}`,
    report.shapes && counted(report.shapes, "drawn line or shape", "drawn lines or shapes"),
    report.annotations && counted(report.annotations, "comment or markup", "comments or markups"),
    report.fields && counted(report.fields, "form field"),
  ].filter((part): part is string => !!part);
  const notes = [
    searchedScans && SCAN_WARNING,
    pictured.length && `Turned ${pageList(pictured, nameOf)} into a picture, so its text can't be selected or searched now. Recognize Text (OCR) can read it again.`,
    alsoOn.length && `The same words still show on ${pageList(alsoOn, nameOf)}. Search for them if they should go too.`,
    report.shared && "A picture under a box is used in more than one place. The other places keep the full picture.",
    report.attachments && `This PDF has ${counted(report.attachments, "attached file")}. Clumsy didn't look inside.`,
  ].filter((note): note is string => !!note);
  return {
    removed: parts.length || pictured.length ? `Removed ${parts.length ? listed(parts) : "everything under the boxes"}.` : "There was nothing under the boxes to remove, so they only cover blank page.",
    notes,
    leftovers: report.leftovers.map(({ place, text }) => ({ place: places[place], text })),
  };
}
