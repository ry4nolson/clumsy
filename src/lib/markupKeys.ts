import { isTypingTarget } from "./commands";
import { movedMarkup, removedMarkup, type Markup } from "./markup";
import { nudgeDelta } from "./markupDraft";
import { clampShift, outerRect, type Point } from "./markupShapes";
import type { MarkupEntry } from "./markupStore";
import { pdfDate } from "./notes";

type KeyPageView = { viewport: { scale: number; convertToPdfPoint(x: number, y: number): number[] }; pdfPage: { view: number[] } | null };

type KeyDeps = {
  container: HTMLElement;
  building(): boolean;
  buildKey(event: KeyboardEvent): boolean;
  selected(): Markup[];
  deselect(): void;
  pageView(pageIndex: number): KeyPageView | undefined;
  commit(entries: MarkupEntry[], coalesce?: string): boolean;
  removed(): void;
};

export function attachMarkupKeys({ container, building, buildKey, selected, deselect, pageView, commit, removed }: KeyDeps) {
  const visible = () => container.contains(document.activeElement) && !container.closest("[inert]") && !document.querySelector("dialog[open], :popover-open");

  const entriesFor = (markups: Markup[], after: (markup: Markup) => Markup | null): MarkupEntry[] => markups.map((markup) => ({ id: markup.id, pageIndex: markup.pageIndex, after: after(markup) }));

  const nudge = (markups: Markup[], key: string, step: number) => {
    const view = pageView(markups[0].pageIndex);
    const bounds = view?.pdfPage?.view;
    const delta = bounds && nudgeDelta(view.viewport, key, step);
    const [dx, dy] = delta && bounds ? markups.reduce<Point>((shift, markup) => clampShift(outerRect(markup), shift[0], shift[1], bounds), delta) : [0, 0];
    if (dx || dy) {
      const date = pdfDate(new Date());
      commit(entriesFor(markups, (markup) => movedMarkup(markup, dx, dy, date)), `nudge:${markups.map((markup) => markup.id).join(",")}`);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (building() && visible() && !isTypingTarget(event.target) && buildKey(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const markups = selected();
    if (!markups.length || !visible() || isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (event.key === "Escape") {
      deselect();
    } else if (event.key === "Backspace" || event.key === "Delete") {
      const date = pdfDate(new Date());
      if (commit(entriesFor(markups, (markup) => removedMarkup(markup, date)))) {
        removed();
      }
    } else if (event.key.startsWith("Arrow")) {
      nudge(markups, event.key, event.shiftKey ? 10 : 1);
    } else {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  window.addEventListener("keydown", onKeyDown, true);
  return () => window.removeEventListener("keydown", onKeyDown, true);
}
