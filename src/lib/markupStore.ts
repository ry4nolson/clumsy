import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import type { UndoableCommand } from "./commentManager";
import { hideAnnotations } from "./hiddenAnnotations";
import { forgetImageCoordinates } from "./imageRegions";
import { MARKUP_KEY_PREFIX, editedFileIds, markupIn, visibleMarkup, type Markup } from "./markup";
import { undoBursts } from "./markupDraft";
import { isImageStamp } from "./markupSvg";
import type { PageScale } from "./measurePdf";
import { claimStamps } from "./pdfjs";


const KEEP_LAYERS = { keepAnnotationLayer: true, keepAnnotationEditorLayer: true, keepXfaLayer: true, keepTextLayer: true, keepCanvasWrapper: true };

type StorePageView = { reset(options: Record<string, boolean>): void; imageCoordinates: unknown; pdfPage?: { imageCoordinates: unknown } | null };

export type FileMarkup = { markup: Markup[]; measured: Markup[]; drawnTextBoxes: string[]; subjects: Record<string, string> };

export type MarkupEntry = { id: string; pageIndex: number; after: Markup | null };

export type StoreHooks = {
  addCommands(command: UndoableCommand): void;
  readFile(doc: PDFDocumentProxy): Promise<FileMarkup>;
  readScales(doc: PDFDocumentProxy): Promise<Array<PageScale | null>>;
  loaded(): void;
  changed(pageIndex: number): void;
};

export function createMarkupStore(viewer: PDFViewer, hooks: StoreHooks) {
  let doc: PDFDocumentProxy | null = null;
  let file: Promise<Markup[]> | null = null;
  let subjects: Record<string, string> = {};
  let measured: Markup[] = [];
  let drawnTextBoxes: string[] = [];
  let fileByPage = new Map<number, Markup[]>();
  let hiddenIds = new Set<string>();
  let scales: Promise<Array<PageScale | null>> | null = null;
  let scaleList: Array<PageScale | null> = [];
  let scalesReady = false;
  const burstType = undoBursts(1000);

  const changes = () => markupIn(doc?.annotationStorage ?? []);
  const all = () => visibleMarkup([...fileByPage.values()].flat(), changes());
  const find = (id: string | null) => (id && all().find((markup) => markup.id === id)) || null;
  const onPage = (pageIndex: number) => visibleMarkup(fileByPage.get(pageIndex) ?? [], changes(), pageIndex);
  const writable = () => !!doc && (viewer.pdfDocument ?? null) === doc;
  const pageOf = (id: string) => [...fileByPage.values()].flat().find((markup) => markup.id === id)?.pageIndex;

  const loadFile = () => {
    const owner = doc;
    if (!owner) {
      return Promise.resolve([]);
    }
    file ??= hooks
      .readFile(owner)
      .catch(() => ({ markup: [], measured: [], drawnTextBoxes: [], subjects: {} }))
      .then(({ markup: list, ...found }) => {
        if (doc === owner) {
          ({ subjects, measured, drawnTextBoxes } = found);
          fileByPage = new Map();
          for (const markup of list) {
            fileByPage.set(markup.pageIndex, [...(fileByPage.get(markup.pageIndex) ?? []), markup]);
          }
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
      .catch(() => [])
      .then((list) => {
        if (doc === owner) {
          scaleList = list;
          scalesReady = true;
        }
        return list;
      });
    return scales;
  };

  const reset = () => {
    doc = viewer.pdfDocument ?? null;
    file = null;
    subjects = {};
    measured = [];
    drawnTextBoxes = [];
    scales = null;
    scaleList = [];
    scalesReady = false;
    fileByPage = new Map();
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
    const pages = new Set([...ids, ...hiddenIds].filter((id) => ids.has(id) !== hiddenIds.has(id)).map(pageOf));
    hiddenIds = ids;
    for (const pageIndex of pages) {
      const view = pageIndex === undefined ? null : (viewer.getPageView(pageIndex) as unknown as StorePageView | undefined);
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

  const put = (id: string, value: Markup | null, pageIndex: number) => {
    const storage = doc?.annotationStorage;
    if (!storage) {
      return;
    }
    storage.remove(MARKUP_KEY_PREFIX + id);
    if (value) {
      storage.setValue(MARKUP_KEY_PREFIX + id, { ...value });
    }
    syncHidden();
    hooks.changed(pageIndex);
  };

  const command = (entries: MarkupEntry[]): UndoableCommand | null => {
    if (!writable() || !entries.length) {
      return null;
    }
    const befores = entries.map(({ id }) => (doc!.annotationStorage.getRawValue(MARKUP_KEY_PREFIX + id) as Markup | undefined) ?? null);
    return {
      cmd: () => entries.forEach(({ id, pageIndex, after }) => put(id, after, pageIndex)),
      undo: () => entries.forEach(({ id, pageIndex }, index) => put(id, befores[index], pageIndex)),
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
      return { markup: all(), fileIds: new Set(list.map((markup) => markup.id)), measured, drawnTextBoxes, subjects };
    },
    loaded: () => !!file,
    loadScales,
    scalesReady: () => scalesReady,
    scaleOf: (pageIndex: number) => scaleList[pageIndex] ?? null,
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
