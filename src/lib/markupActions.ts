import { movedMarkup, removedMarkup, restyledMarkup, sameStyle, withPreset, type Markup, type MarkupPreset, type MarkupStyle, type TextMarkupKind } from "./markup";
import { arrangeMinimum, arrangeShifts, type Arrangement } from "./markupArrange";
import { textMarkupFromSelection } from "./markupSelection";
import { clampShift, outerRect, type Point } from "./markupShapes";
import { glide } from "./markupSvg";
import type { MarkupEntry, MarkupStore } from "./markupStore";
import type { VolumeSettings } from "./measure";
import { withVolume } from "./measureMarkup";
import { pdfDate } from "./notes";

type Viewport = { width: number; height: number; convertToViewportPoint(x: number, y: number): number[]; convertToPdfPoint(x: number, y: number): number[] };

type ActionPageView = { div?: HTMLDivElement; viewport: Viewport; pdfPage: { view: number[] } | null };

type ActionDeps = {
  store: MarkupStore;
  container: HTMLElement;
  pageView(pageIndex: number): ActionPageView | undefined;
  selected(): Markup[];
  select(id: string | null): void;
  style(): MarkupStyle;
  textPreset(kind: TextMarkupKind): MarkupPreset | undefined;
};

const now = () => pdfDate(new Date());

export function shiftEntries(markups: Markup[], shiftOf: (markup: Markup, index: number) => Point): MarkupEntry[] {
  const date = now();
  return markups.flatMap((markup, index) => {
    const [dx, dy] = shiftOf(markup, index);
    return dx || dy ? [{ id: markup.id, pageIndex: markup.pageIndex, after: movedMarkup(markup, dx, dy, date) }] : [];
  });
}

export function createMarkupActions({ store, container, pageView, selected, select, style, textPreset }: ActionDeps) {
  return {
    listAll: () => store.listAll(),
    removal(ids: string[]) {
      const found = ids.map(store.find).filter((markup): markup is Markup => !!markup);
      return store.command(found.map((markup) => ({ id: markup.id, pageIndex: markup.pageIndex, after: removedMarkup(markup, now()) })));
    },
    show(id: string) {
      const markup = store.find(id);
      const view = markup && pageView(markup.pageIndex);
      if (!markup || !view?.div) {
        return;
      }
      const [left, bottom, right, top] = outerRect(markup);
      const [x, y] = view.viewport.convertToViewportPoint((left + right) / 2, (bottom + top) / 2);
      container.scrollTo({ left: view.div.offsetLeft + x - container.clientWidth / 2, top: view.div.offsetTop + y - container.clientHeight / 2 });
      select(id);
      container.focus({ preventScroll: true });
    },
    restyle(patch: Partial<MarkupStyle>) {
      const markups = selected();
      const entries = markups.filter((markup) => !sameStyle(markup, patch)).map((markup) => ({ id: markup.id, pageIndex: markup.pageIndex, after: restyledMarkup(markup, patch, now()) }));
      store.commit(entries, `restyle:${Object.keys(patch).sort().join(",")}:${markups.map((markup) => markup.id).join(",")}`);
      return markups.length > 0;
    },
    arrange(arrangement: Arrangement) {
      const markups = selected();
      const view = markups.length ? pageView(markups[0].pageIndex) : undefined;
      if (markups.length < arrangeMinimum(arrangement) || !view?.pdfPage) {
        return false;
      }
      const bounds = view.pdfPage.view;
      const shifts = arrangeShifts(view.viewport, markups.map((markup) => markup.box), arrangement);
      const moves = markups.map((markup, index) => clampShift(outerRect(markup), shifts[index][0], shifts[index][1], bounds));
      store.commit(shiftEntries(markups, (_, index) => moves[index]));
      if (view.div) {
        glide(view.div, markups.map((markup, index) => ({ id: markup.id, dx: moves[index][0], dy: moves[index][1] })).filter(({ dx, dy }) => dx || dy));
      }
      return true;
    },
    setVolume(patch: Partial<VolumeSettings>) {
      const markups = selected();
      const markup = markups[markups.length - 1];
      if (markup?.kind !== "measure-volume") {
        return false;
      }
      const next = withVolume(markup, patch, now());
      if (next) {
        store.change(markup, next, "volume");
      }
      return true;
    },
    applyText(kind: TextMarkupKind) {
      if (!store.writable()) {
        return false;
      }
      const preset = textPreset(kind);
      const created = textMarkupFromSelection(container, (pageIndex) => pageView(pageIndex)?.viewport ?? null, kind, preset?.style ?? style(), now()).map((markup) => withPreset(markup, preset));
      store.commit(created.map((markup) => ({ id: markup.id, pageIndex: markup.pageIndex, after: markup })));
      if (created.length) {
        document.getSelection()?.removeAllRanges();
      }
      return created.length > 0;
    },
  };
}
