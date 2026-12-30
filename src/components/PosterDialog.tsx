import { useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { usePosterPages } from "../hooks/usePosterPages";
import {
  blankSheets,
  cleanPoster,
  defaultPoster,
  layoutOf,
  lengthText,
  MAX_SHEETS,
  posterPlan,
  posterTiles,
  setupProblem,
  sheetCount,
  skippedSheets,
  type PosterOptions,
  type PosterPlan,
  type PosterSetup,
  type SheetChoices,
  type Size,
} from "../lib/posterPlan";
import { releaseCanvas } from "../lib/posterRender";
import { usePersistentState } from "../lib/preferences";
import { PosterFields } from "./PosterFields";
import { PosterPreview } from "./PosterPreview";
import "./Poster.css";

export type PosterRequest = { tabId: string; name: string; doc: PDFDocumentProxy; preview: PDFDocumentProxy; pages: number[]; pageNames: string[] };

export type PosterJob = { pages: number[]; options: PosterOptions; sheet: Size };

type PosterDialogProps = {
  request: PosterRequest | null;
  onPrint: (request: PosterRequest, job: PosterJob) => void;
  onOpen: (request: PosterRequest, job: PosterJob) => void;
  onClose: () => void;
};

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function resultText(plan: PosterPlan, setup: PosterSetup, printed: number, pageCount: number) {
  if (printed > MAX_SHEETS) {
    return `That's ${printed} sheets, and ${MAX_SHEETS} is the most Clumsy prints at once. Choose a smaller size.`;
  }
  const size = `${lengthText(plan.poster.width, setup.unit)} × ${lengthText(plan.poster.height, setup.unit)} ${setup.unit} at ${Math.round(plan.scale * 100)}%`;
  const layout = `${plan.columns} across, ${plan.rows} down on ${plan.sheet.width > plan.sheet.height ? "landscape" : "portrait"} paper`;
  return `Prints ${plural(printed, "sheet")}${pageCount > 1 ? ` for ${pageCount} pages` : ""}. ${pageCount > 1 ? "This page is" : "Finished size is"} ${size}, ${layout}.`;
}

export function PosterDialog({ request, onPrint, onOpen, onClose }: PosterDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stored, setStored] = usePersistentState<unknown>("clumsy.poster", null);
  const [setup, setSetup] = useState<PosterSetup>(() => cleanPoster(stored, defaultPoster(navigator.language)));
  const [valid, setValid] = useState(setup);
  const [allPages, setAllPages] = useState(false);
  const [shown, setShown] = useState(0);
  const [choices, setChoices] = useState<Record<number, SheetChoices>>({});

  const pages = useMemo(() => (request ? (allPages ? request.pageNames.map((_, index) => index) : request.pages) : []), [request, allPages]);
  const { sizes, inks, failed, looking } = usePosterPages(request, pages, shown, setup.skipBlank, canvasRef);

  const update = (next: PosterSetup) => {
    setSetup(next);
    if (!setupProblem(next)) {
      setValid(next);
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (request && dialog && !dialog.open) {
      update(cleanPoster(stored, defaultPoster(navigator.language)));
      setAllPages(false);
      setShown(0);
      setChoices({});
      dialog.showModal();
    } else if (!request && dialog?.open) {
      if (dialog.contains(document.activeElement)) {
        (document.activeElement as HTMLElement).blur();
      }
      dialog.close();
      if (canvasRef.current) {
        releaseCanvas(canvasRef.current);
      }
    }
  }, [request]);

  const planned = useMemo(
    () =>
      pages.flatMap((page) => {
        const size = sizes.get(page);
        if (!size) {
          return [];
        }
        const plan = posterPlan(size, valid);
        const total = sheetCount(plan);
        const ink = inks.get(page);
        const skip = total > MAX_SHEETS ? [] : skippedSheets(plan, choices[page], valid.skipBlank && ink ? blankSheets(plan, ink) : []);
        return [{ page, plan, skip, printed: total - skip.length + (valid.guide && total > 1 && skip.length < total ? 1 : 0) }];
      }),
    [pages, sizes, valid, inks, choices],
  );

  const problem = setupProblem(setup);
  const printed = planned.reduce((sum, each) => sum + each.printed, 0);
  const ready = !problem && !looking && planned.length === pages.length && printed > 0 && printed <= MAX_SHEETS;
  const visible = planned.find(({ page }) => page === pages[shown]);
  const skipped = new Set(visible?.skip);
  const drawable = visible && sheetCount(visible.plan) <= MAX_SHEETS ? visible.plan : undefined;

  const pick = (picked: (index: number) => boolean) => {
    if (visible) {
      const all = Object.fromEntries(posterTiles(visible.plan).map(({ index }) => [index, picked(index)]));
      setChoices({ ...choices, [visible.page]: { layout: layoutOf(visible.plan), picked: all } });
    }
  };

  const toggle = (index: number) => {
    if (visible) {
      const layout = layoutOf(visible.plan);
      const before = choices[visible.page];
      setChoices({ ...choices, [visible.page]: { layout, picked: { ...(before?.layout === layout ? before.picked : {}), [index]: skipped.has(index) } } });
    }
  };

  const finish = (action: PosterDialogProps["onPrint"]) => {
    const first = planned.find((each) => each.printed > 0);
    if (request && ready && first) {
      setStored(setup);
      const options = { ...setup, name: request.name, pages: planned.map(({ page, skip }) => ({ name: request.pageNames[page], skip })) };
      action(request, { pages, options, sheet: first.plan.sheet });
    }
  };

  const status = () => {
    if (problem) {
      return problem;
    }
    if (looking) {
      return "Looking for blank sheets…";
    }
    if (!visible) {
      return failed ? "Clumsy couldn't read these pages." : "Loading the page…";
    }
    return printed ? resultText(visible.plan, setup, printed, pages.length) : "Every sheet is left out. Click one in the preview to print it.";
  };

  return (
    <dialog
      ref={dialogRef}
      className="dialog sheet poster-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          finish(onPrint);
        }}
      >
        <h2>Print Poster</h2>
        <p className="dialog-hint">Print a page across several sheets to tape together. Click a sheet to leave it out.</p>
        <div className="poster-body">
          <div>
            <PosterPreview plan={drawable} skipped={skipped} canvasRef={canvasRef} onToggle={toggle} />
            <div className="poster-tools">
              {pages.length > 1 && (
                <>
                  <button type="button" className="button small" disabled={shown === 0} aria-label="Previous page" onClick={() => setShown(shown - 1)}>
                    ‹
                  </button>
                  <span>
                    Page {request?.pageNames[pages[shown]]} ({shown + 1} of {pages.length})
                  </span>
                  <button type="button" className="button small" disabled={shown >= pages.length - 1} aria-label="Next page" onClick={() => setShown(shown + 1)}>
                    ›
                  </button>
                </>
              )}
              <span className="spacer" />
              <button type="button" className="button small" disabled={!drawable || !skipped.size} onClick={() => pick(() => true)}>
                Include All
              </button>
              <button type="button" className="button small" disabled={!drawable || skipped.size === sheetCount(drawable)} onClick={() => pick(() => false)}>
                Include None
              </button>
            </div>
            <output className="label-form-preview poster-result">
              {status()}
              {failed && visible && " Clumsy couldn't show a preview of this page."}
            </output>
          </div>
          <div className="label-form">
            {request && request.pageNames.length > request.pages.length && (
              <>
                <label className="label-form-name" htmlFor="poster-pages">
                  Pages
                </label>
                <select
                  id="poster-pages"
                  className="text-input"
                  value={allPages ? "all" : "chosen"}
                  onChange={(event) => {
                    setAllPages(event.target.value === "all");
                    setShown(0);
                  }}
                >
                  <option value="chosen">{request.pages.length > 1 ? `${request.pages.length} selected pages` : `Page ${request.pageNames[request.pages[0]]}`}</option>
                  <option value="all">All {request.pageNames.length} pages</option>
                </select>
              </>
            )}
            <PosterFields setup={setup} plan={visible?.plan} severalPages={pages.length > 1} onChange={(next) => update({ ...setup, ...next })} />
          </div>
        </div>
        <div className="dialog-actions">
          <button type="button" className="button" disabled={!ready} onClick={() => finish(onOpen)}>
            Open as PDF
          </button>
          <span className="spacer" />
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!ready}>
            Print…
          </button>
        </div>
      </form>
    </dialog>
  );
}
