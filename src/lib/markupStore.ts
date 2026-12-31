import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import type { OwnDetails } from "./annotationDetails";
import type { UndoableCommand } from "./commentManager";
import { hideAnnotations } from "./hiddenAnnotations";
import { forgetImageCoordinates } from "./imageRegions";
import { MARKUP_KEY_PREFIX, editedFileIds, markupIn, visibleMarkup, type Markup } from "./markup";
import { undoBursts } from "./markupDraft";
import { isImageStamp } from "./markupSvg";
import type { PageScale, PageScales } from "./measurePdf";
import { claimStamps } from "./pdfjs";


const KEEP_LAYERS = { keepAnnotationLayer: true, keepAnnotationEditorLayer: true, keepXfaLayer: true, keepTextLayer: true, keepCanvasWrapper: true };

type StorePageView = { reset(options: Record<string, boolean>): void; imageCoordinates: unknown; pdfPage?: { imageCoordinates: unknown } | null };

export type FileMarkup = { markup: Markup[]; measured: Markup[]; own: Record<string, OwnDetails>; drawnTextBoxes: string[]; subjects: Record<string, string> };

export type MarkupEntry = { id: string; pageIndex: number; after: Markup | null };

type Known = { changes: Markup[]; all: Markup[]; byId: Map<string, Markup>; byPage: Map<number, Markup[]> };

function groupByPage(markups: Markup[]) {
  const pages = new Map<number, Markup[]>();
  for (const markup of markups) {
    const page = pages.get(markup.pageIndex);
    if (page) {
      page.push(markup);
    } else {
      pages.set(markup.pageIndex, [markup]);
    }
  }
  return pages;
}

function readKnown(file: Markup[], changes: Markup[]): Known {
  const all = visibleMarkup(file, changes);
  return { changes, all, byId: new Map(all.map((markup) => [markup.id, markup])), byPage: groupByPage(all) };
}

export type StoreHooks = {
  addCommands(command: UndoableCommand): void;
  readFile(doc: PDFDocumentProxy): Promise<FileMarkup>;
  readScales(doc: PDFDocumentProxy): Promise<PageScales>;
  loaded(): void;
  changed(pageIndexes: number[]): void;
};

export function createMarkupStore(viewer: PDFViewer, hooks: StoreHooks) {
  let doc: PDFDocumentProxy | null = null;
  let file: Promise<Markup[]> | null = null;
  let subjects: Record<string, string> = {};
  let measured: Markup[] = [];
  let own: Record<string, OwnDetails> = {};
  let drawnTextBoxes: string[] = [];
  let fileByPage = new Map<number, Markup[]>();
  let hiddenIds = new Set<string>();
  let scales: Promise<Array<PageScale | null>> | null = null;
  let scaleList: Array<PageScale | null> = [];
  let unitList: number[] = [];
  let scalesReady = false;
  let known: Known | null = null;
  const burstType = undoBursts(1000);

  // Only this store writes markup to storage, so what it reads back stays true until put, a load, or a reset.
  const current = () => (known ??= readKnown([...fileByPage.values()].flat(), markupIn(doc?.annotationStorage ?? [])));
  const changes = () => current().changes;
  const all = () => current().all;
  const find = (id: string | null) => (id && current().byId.get(id)) || null;
  const onPage = (pageIndex: number) => current().byPage.get(pageIndex) ?? [];
  const writable = () => !!doc && (viewer.pdfDocument ?? null) === doc;

  const loadFile = () => {
    const owner = doc;
    if (!owner) {
      return Promise.resolve([]);
    }
    file ??= hooks
      .readFile(owner)
      .catch(() => ({ markup: [], measured: [], own: {}, drawnTextBoxes: [], subjects: {} }))
      .then(({ markup: list, ...found }) => {
        if (doc === owner) {
          ({ subjects, measured, own, drawnTextBoxes } = found);
          fileByPage = groupByPage(list);
          known = null;
          syncHidden();
          hooks.loaded();
        }
        return list;
      });
    return file;
  };

  const loadScales = () => {
    const owner = doc;
    if (!owner) {
      return Promise.resolve([]);
    }
    scales ??= hooks
      .readScales(owner)
      .catch((): PageScales => ({ scales: [], units: [] }))
      .then((read) => {
        if (doc === owner) {
          scaleList = read.scales;
          unitList = read.units;
          scalesReady = true;
        }
        return read.scales;
      });
    return scales;
  };

  const reset = () => {
    doc = viewer.pdfDocument ?? null;
    file = null;
    subjects = {};
    measured = [];
    own = {};
    drawnTextBoxes = [];
    scales = null;
    scaleList = [];
    unitList = [];
    scalesReady = false;
    fileByPage = new Map();
    known = null;
    hiddenIds = new Set();
    if (doc) {
      claimStamps(doc, () => loadFile().then((list) => new Set([...list.filter((markup) => markup.kind === "stamp" || markup.kind === "measure-angle" || markup.kind === "measure-volume").map((markup) => markup.id), ...drawnTextBoxes])));
    }
  };

  const ownsImages = () => {
    const classes = (viewer.container as HTMLElement).closest(".app")?.classList;
    return !!classes?.contains("dark-pages") && classes.contains("keep-images");
  };

  const drawn = () => {
    const ids = editedFileIds(changes());
    if (ownsImages()) {
      [...fileByPage.values()].flat().forEach((markup) => isImageStamp(markup) && ids.add(markup.id));
    }
    return ids;
  };

  const syncHidden = () => {
    if (!doc) {
      return false;
    }
    const ids = drawn();
    if (!hideAnnotations(doc, ids)) {
      return false;
    }
    const pages = new Set([...fileByPage].filter(([, list]) => list.some(({ id }) => ids.has(id) !== hiddenIds.has(id))).map(([pageIndex]) => pageIndex));
    hiddenIds = ids;
    for (const pageIndex of pages) {
      const view = viewer.getPageView(pageIndex) as unknown as StorePageView | undefined;
      if (view) {
        view.imageCoordinates = null;
        if (view.pdfPage) {
          view.pdfPage.imageCoordinates = null;
          forgetImageCoordinates(view.pdfPage);
        }
        view.reset(KEEP_LAYERS);
      }
    }
    viewer.update();
    return true;
  };

  const put = (entries: MarkupEntry[]) => {
    const storage = doc?.annotationStorage;
    if (!storage) {
      return;
    }
    for (const { id, after } of entries) {
      storage.remove(MARKUP_KEY_PREFIX + id);
      if (after) {
        storage.setValue(MARKUP_KEY_PREFIX + id, { ...after });
      }
    }
    known = null;
    syncHidden();
    hooks.changed([...new Set(entries.map(({ pageIndex }) => pageIndex))]);
  };

  const command = (entries: MarkupEntry[]): UndoableCommand | null => {
    if (!writable() || !entries.length) {
      return null;
    }
    const befores = entries.map((entry) => ({ ...entry, after: (doc!.annotationStorage.getRawValue(MARKUP_KEY_PREFIX + entry.id) as Markup | undefined) ?? null }));
    return {
      cmd: () => put(entries),
      undo: () => put(befores),
      mustExec: true,
    };
  };

  const commit = (entries: MarkupEntry[], coalesce?: string) => {
    const found = command(entries);
    if (found) {
      hooks.addCommands({ ...found, ...(coalesce && { type: burstType(coalesce), overwriteIfSameType: true, keepUndo: true }) });
    }
    return !!found;
  };

  const change = (markup: Markup, after: Markup | null, coalesce?: string) => commit([{ id: markup.id, pageIndex: markup.pageIndex, after }], coalesce && `${coalesce}:${markup.id}`);

  return {
    current: () => doc,
    isStale: () => (viewer.pdfDocument ?? null) !== doc,
    reset,
    loadFile,
    async listAll() {
      const list = await loadFile();
      return { markup: all(), fileIds: new Set(list.map((markup) => markup.id)), measured, own, drawnTextBoxes, subjects };
    },
    loaded: () => !!file,
    loadScales,
    scalesReady: () => scalesReady,
    scaleOf: (pageIndex: number) => scaleList[pageIndex] ?? null,
    unitOf: (pageIndex: number) => unitList[pageIndex] ?? 1,
    hasFileMarkup: (pageIndex: number) => fileByPage.has(pageIndex),
    edited: () => editedFileIds(changes()),
    drawn,
    syncHidden,
    find,
    onPage,
    writable,
    command,
    commit,
    change,
  };
}

export type MarkupStore = ReturnType<typeof createMarkupStore>;
