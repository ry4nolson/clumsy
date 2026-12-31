import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnnotationEditorType, AnnotationMode, type PDFDocumentProxy } from "pdfjs-dist";
import { EventBus, LinkTarget, PDFLinkService, PDFViewer, ScrollMode, SpreadMode } from "pdfjs-dist/web/pdf_viewer.mjs";
import "pdfjs-dist/web/pdf_viewer.css";
import { attachCaretBrowsing, type CaretBrowsing } from "../lib/caretBrowsing";
import { paintDiffPage, paintDiffPages, type DiffViewer } from "../lib/diffLayer";
import { createEditorManagers, type EditorManagers } from "../lib/editorManagers";
import type { ViewState } from "../lib/documentWindows";
import { isTouchDevice } from "../lib/drawer";
import { attachHandTool, type HandTool } from "../lib/handTool";
import { attachTapToEdit, attachTouchMarking } from "../lib/touchEdit";
import { attachZoomGestures } from "../lib/zoomGestures";
import { PAGE_RENDERED } from "../lib/scanHints";
import { restoreImages, restoreRenderedImages, type RenderedPageView } from "../lib/imageRestore";
import { clampStop, createNavigator, scrollTarget, type NavDirection, type NavStop } from "../lib/navHistory";
import { publishPageCanvas } from "../lib/pageCanvases";
import { markupIn } from "../lib/markup";
import { createSaveMarks, trackModified, type CommandHost, type ModifiedStorage, type ModifiedTracker } from "../lib/modifiedState";
import { notesIn } from "../lib/notes";
import { withAuthor } from "../lib/authorName";
import { writeAnnotationsOffThread } from "../lib/pageEditWorker";
import { hasCustomLabels } from "../lib/pageLabels";
import { assetsUrl, passwordOf } from "../lib/pdfjs";
import { oneAtATime, saveKeepingModified } from "../lib/print";
import { PatternFindController } from "../lib/patternFindController";
import { defaultViewModes, type ScrollModeName, type SpreadModeName, type ViewModes } from "../lib/viewModes";
import { useViewerBusy } from "./useViewerBusy";
import { useViewerControls } from "./useViewerControls";
import { useViewerFind } from "./useViewerFind";
import { useViewerForm } from "./useViewerForm";
import { useViewerLayers } from "./useViewerLayers";
import { refitOnResize } from "../lib/fitOnResize";
import { parseSavedLayers } from "../lib/layers";
import { useViewerScroll, type DiffState } from "./useViewerScroll";
import { finishDrawing, useViewerTools } from "./useViewerTools";

export type { FindMatches, FindQuery, FindStatus, FindType } from "./useViewerFind";
export type { EditorParams, EditorTool } from "./useViewerTools";

export const highlightColors = {
  yellow: "#FFFF98",
  green: "#53FFBC",
  blue: "#80EBFF",
  pink: "#FFCBE6",
  red: "#FF4F5F",
};

const scrollModeValues: Record<ScrollModeName, number> = {
  vertical: ScrollMode.VERTICAL,
  horizontal: ScrollMode.HORIZONTAL,
  wrapped: ScrollMode.WRAPPED,
  page: ScrollMode.PAGE,
};

const spreadModeValues: Record<SpreadModeName, number> = { none: SpreadMode.NONE, odd: SpreadMode.ODD, even: SpreadMode.EVEN };

const nameOf = <T extends string>(values: Record<T, number>, value: number) => (Object.keys(values) as T[]).find((key) => values[key] === value);

type ViewLocation = { pageNumber: number; left: number; top: number; rotation: number };

type EditorHost = { _layerProperties?: { annotationEditorUIManager?: { endCurrentEditing?(): void } | null } };

export type EditingAction = "undo" | "redo" | "highlightSelection" | "commentSelection";

export type ViewStart = { view?: ViewState; modes?: Partial<ViewModes>; destination?: unknown[] | null };

let warnedAboutEditorHost = false;

const isEditingMode = (viewer: PDFViewer) => (viewer.annotationEditorMode as unknown as number) > AnnotationEditorType.NONE;

export type AttachmentOpener = (data: Uint8Array, filename: string) => void;

type ViewerParts = {
  eventBus: EventBus;
  linkService: PDFLinkService;
  findController: PatternFindController;
  viewer: PDFViewer;
  hand: HandTool;
  caret: CaretBrowsing;
  editorUi: EditorManagers;
};

export function usePdfViewer() {
  const containerRef = useRef<HTMLDivElement>(null);
  const partsRef = useRef<ViewerParts | null>(null);
  const paintDiffRef = useRef(() => {});
  const attachmentRef = useRef<AttachmentOpener | null>(null);
  const startRef = useRef<ViewStart | null>(null);
  const locationRef = useRef<ViewLocation | null>(null);
  const modifiedRef = useRef(false);
  const editHistoryRef = useRef({ canUndo: false, canRedo: false, changed: false });
  const diffRef = useRef<DiffState>({ overlays: null, current: -1 });
  const labelsRef = useRef<string[] | null>(null);
  const restoreRef = useRef(false);
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pagesCount, setPagesCount] = useState(0);
  const [scale, setScale] = useState(1);
  const [scaleValue, setScaleValue] = useState("page-width");
  const [pagesRotation, setPagesRotation] = useState(0);
  const [modified, setModifiedState] = useState(false);
  const trackerRef = useRef<ModifiedTracker | null>(null);
  const [saveMarks] = useState(createSaveMarks);
  const [modes, setModes] = useState<ViewModes>(defaultViewModes);
  const [pageLabels, setPageLabelsState] = useState<string[] | null>(null);
  const [caretBrowsing, setCaretBrowsingState] = useState(false);
  const [editorUi, setEditorUi] = useState<EditorManagers | null>(null);

  const [stops] = useState(() =>
    createNavigator(
      (): NavStop | null => {
        const location = locationRef.current;
        return location ? { page: location.pageNumber, left: location.left, top: location.top } : null;
      },
      (stop) => {
        const viewer = partsRef.current?.viewer;
        if (!viewer?.pdfDocument) {
          return;
        }
        const target = clampStop(stop, viewer.pagesCount);
        locationRef.current = { pageNumber: target.page, left: target.left ?? 0, top: target.top ?? 0, rotation: viewer.pagesRotation };
        viewer.scrollPageIntoView(scrollTarget(target));
      },
    ),
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const viewerElement = container.querySelector<HTMLDivElement>(".pdfViewer")!;
    const eventBus = new EventBus();
    const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
    const findController = new PatternFindController({ eventBus, linkService });
    const editorUi = createEditorManagers(eventBus, linkService, () => trackerRef.current?.touch());
    eventBus.on("annotationeditoruimanager", ({ uiManager }: { uiManager: CommandHost }) => trackerRef.current?.watchCommands(uiManager));
    const teardown = new AbortController();
    const viewer = new PDFViewer({
      container,
      abortSignal: teardown.signal,
      viewer: viewerElement,
      eventBus,
      linkService,
      findController,
      annotationMode: AnnotationMode.ENABLE_FORMS,
      annotationEditorMode: AnnotationEditorType.NONE,
      annotationEditorHighlightColors: Object.entries(highlightColors)
        .map(([name, hex]) => `${name}=${hex}`)
        .join(","),
      enableHighlightFloatingButton: true,
      imagesRightClickMinSize: 0,
      enableDetailCanvas: false,
      imageResourcesPath: `${assetsUrl}images/`,
      downloadManager: { openOrDownloadData: (data: Uint8Array, filename: string) => attachmentRef.current?.(data, filename) } as unknown as PDFViewer["downloadManager"],
      ...editorUi.viewerOptions,
    } as ConstructorParameters<typeof PDFViewer>[0]);
    linkService.setViewer(viewer);
    editorUi.attachViewer(viewer);
    linkService.setHistory({
      pushCurrentPosition: () => stops.record(),
      push: () => {},
      pushPage: () => {},
      back: () => stops.step("back"),
      forward: () => stops.step("forward"),
    } as unknown as Parameters<PDFLinkService["setHistory"]>[0]);
    const hand = attachHandTool(container);
    const caret = attachCaretBrowsing(container);
    partsRef.current = { eventBus, linkService, findController, viewer, hand, caret, editorUi };
    setEditorUi(editorUi);
    const paintDiff = (index: number) => paintDiffPage(viewer as unknown as DiffViewer, index, diffRef.current.overlays, diffRef.current.current);
    const paintAllDiffs = () => paintDiffPages(viewer as unknown as DiffViewer, diffRef.current.overlays, diffRef.current.current);
    paintDiffRef.current = paintAllDiffs;

    const goToDestination = async (doc: PDFDocumentProxy, dest: unknown[]) => {
      const [ref] = dest;
      const index = ref && typeof ref === "object" ? await doc.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0]).catch(() => -1) : Number(ref);
      if (doc === viewer.pdfDocument && Number.isInteger(index) && index >= 0 && index < viewer.pagesCount) {
        viewer.scrollPageIntoView({ pageNumber: index + 1, destArray: dest });
      }
    };

    eventBus.on("pagesinit", () => {
      const start = startRef.current;
      startRef.current = null;
      const initial = start?.view;
      const next = { ...defaultViewModes, ...start?.modes, ...(initial?.scrollMode && { scrollMode: initial.scrollMode }), ...(initial?.spreadMode && { spreadMode: initial.spreadMode }) };
      viewer.scrollMode = scrollModeValues[next.scrollMode];
      viewer.spreadMode = spreadModeValues[next.spreadMode];
      if (initial?.rotation) {
        viewer.pagesRotation = initial.rotation;
      }
      viewer.currentScaleValue = initial?.scaleValue || "page-width";
      if (initial) {
        viewer.scrollPageIntoView(scrollTarget({ ...initial, page: Math.min(initial.page, viewer.pagesCount) }));
      } else if (start?.destination && viewer.pdfDocument) {
        goToDestination(viewer.pdfDocument, start.destination);
      }
      viewer.setPageLabels(labelsRef.current);
    });
    eventBus.on("updateviewarea", ({ location }: { location: ViewLocation }) => {
      locationRef.current = location;
    });
    eventBus.on("pagerendered", ({ source, isDetailView, error }: { source: RenderedPageView; isDetailView: boolean; error: unknown }) => {
      if (!isDetailView && !error) {
        restoreImages(source, restoreRef.current);
        paintDiff(source.id - 1);
        source.div.dispatchEvent(new CustomEvent(PAGE_RENDERED, { bubbles: true }));
        if (source.canvas && viewer.pdfDocument) {
          publishPageCanvas(viewer.pdfDocument, source.id - 1, source.canvas, viewer.pagesRotation, isEditingMode(viewer) ? "editing" : "page");
        }
      }
    });
    eventBus.on("rotationchanging", ({ pagesRotation }: { pagesRotation: number }) => {
      setPagesRotation(pagesRotation);
      paintAllDiffs();
    });
    eventBus.on("pagechanging", ({ pageNumber }: { pageNumber: number }) => setPageNumber(pageNumber));
    eventBus.on("pagesloaded", ({ pagesCount }: { pagesCount: number }) => setPagesCount(pagesCount));
    eventBus.on("scalechanging", ({ scale, presetValue }: { scale: number; presetValue?: string }) => {
      setScale(scale);
      setScaleValue(presetValue ?? String(scale));
      paintAllDiffs();
      restoreRenderedImages(viewer, restoreRef.current);
    });
    eventBus.on("scrollmodechanged", ({ mode }: { mode: number }) => {
      const scrollMode = nameOf(scrollModeValues, mode);
      if (scrollMode) {
        setModes((current) => ({ ...current, scrollMode }));
      }
    });
    eventBus.on("spreadmodechanged", ({ mode }: { mode: number }) => {
      const spreadMode = nameOf(spreadModeValues, mode);
      if (spreadMode) {
        setModes((current) => ({ ...current, spreadMode }));
      }
    });
    eventBus.on("switchannotationeditormode", ({ mode, editId }: { mode: number; editId?: string }) => {
      if (isTouchDevice && editId) {
        viewer.annotationEditorMode = { mode, editId };
      }
    });
    eventBus.on("editingstateschanged", ({ details }: { details: { hasSomethingToUndo?: boolean; hasSomethingToRedo?: boolean } }) => {
      editHistoryRef.current.canUndo = !!details.hasSomethingToUndo;
      editHistoryRef.current.canRedo = !!details.hasSomethingToRedo;
    });
    attachTapToEdit(container, teardown.signal);
    attachTouchMarking(container, () => viewer.annotationEditorMode as unknown as number, teardown.signal);
    const stopZoomGestures = attachZoomGestures(container, (scaleFactor, origin) => viewer.updateScale({ drawingDelay: 400, scaleFactor, origin }));
    const onFormInput = (event: Event) => {
      if ((event.target as HTMLElement | null)?.closest?.(".annotationLayer")) {
        editHistoryRef.current.changed = true;
      }
    };
    container.addEventListener("input", onFormInput, true);
    container.addEventListener("change", onFormInput, true);

    const stopRefit = refitOnResize(container, viewer, isTouchDevice);

    return () => {
      finishDrawing(viewer);
      viewer.setDocument(null!);
      linkService.setDocument(null, null);
      teardown.abort();
      stopRefit();
      stopZoomGestures();
      container.removeEventListener("input", onFormInput, true);
      container.removeEventListener("change", onFormInput, true);
      hand.dispose();
      caret.dispose();
      editorUi.dispose();
      partsRef.current = null;
    };
  }, [stops]);

  const busy = useViewerBusy(partsRef, containerRef);
  const { findStatus, find, findMatches, closeFind, resetFind } = useViewerFind(partsRef);
  const tools = useViewerTools(partsRef);
  const { resetTools, setTool } = tools;
  const scroll = useViewerScroll(partsRef, containerRef, diffRef, paintDiffRef);
  const controls = useViewerControls(partsRef, restoreRef);
  const { hasForm, loadFields, stepField, resetForm } = useViewerForm(partsRef);
  const { loadLayers, savedLayers, ...layers } = useViewerLayers(partsRef);
  const setAttachmentOpener = useCallback((opener: AttachmentOpener | null) => void (attachmentRef.current = opener), []);

  const setModified = useCallback((value: boolean) => {
    modifiedRef.current = value;
    setModifiedState(value);
  }, []);

  const applyLabels = useCallback((labels: string[] | null) => {
    labelsRef.current = labels;
    setPageLabelsState(labels);
    const viewer = partsRef.current?.viewer;
    if (viewer?.pdfDocument && viewer.pagesCount) {
      viewer.setPageLabels(labels);
    }
  }, []);

  const setDocument = useCallback(
    (doc: PDFDocumentProxy | null, start?: ViewStart) => {
      const parts = partsRef.current;
      if (!parts) {
        return;
      }
      startRef.current = start ?? null;
      locationRef.current = null;
      editHistoryRef.current = { canUndo: false, canRedo: false, changed: false };
      diffRef.current = { overlays: null, current: -1 };
      stops.reset(start?.view?.history);
      resetTools();
      trackerRef.current = null;
      setModified(false);
      setPageNumber(1);
      setPagesCount(doc?.numPages ?? 0);
      setPagesRotation(0);
      resetFind();
      applyLabels(null);
      loadFields(doc);
      if (doc) {
        trackerRef.current = trackModified(doc.annotationStorage as unknown as ModifiedStorage, setModified);
        doc
          .getPageLabels()
          .then((labels) => {
            if (partsRef.current?.viewer.pdfDocument === doc) {
              applyLabels(labels?.length === doc.numPages && hasCustomLabels(labels) ? labels : null);
            }
          })
          .catch(() => undefined);
      }
      loadLayers(doc, parseSavedLayers(start?.view?.layers));
      parts.viewer.setDocument(doc!);
      parts.linkService.setDocument(doc, null);
      parts.findController.setDocument(doc!);
      setPdfDocument(doc);
    },
    [setModified, stops, resetFind, resetTools, applyLabels, loadFields, loadLayers],
  );

  const recordStop = useCallback(() => {
    if (partsRef.current?.viewer.pdfDocument) {
      stops.record();
    }
  }, [stops]);

  const goToPage = useCallback(
    (page: number, record = false) => {
      const viewer = partsRef.current?.viewer;
      if (!viewer?.pdfDocument) {
        return;
      }
      const target = Math.min(Math.max(1, page), viewer.pagesCount);
      if (record && target !== viewer.currentPageNumber) {
        stops.record();
      }
      viewer.currentPageNumber = target;
    },
    [stops],
  );

  const navigate = useCallback((direction: NavDirection) => (partsRef.current?.viewer.pdfDocument ? stops.step(direction) : false), [stops]);

  const setScrollMode = useCallback((mode: ScrollModeName) => {
    const viewer = partsRef.current?.viewer;
    if (viewer?.pdfDocument) {
      viewer.scrollMode = scrollModeValues[mode];
    }
  }, []);

  const setSpreadMode = useCallback((mode: SpreadModeName) => {
    const viewer = partsRef.current?.viewer;
    if (viewer?.pdfDocument) {
      viewer.spreadMode = spreadModeValues[mode];
    }
  }, []);

  const editingAction = useCallback(
    async (name: EditingAction) => {
      if (name === "highlightSelection" || name === "commentSelection") {
        const textLayer = document.getSelection()?.anchorNode?.parentElement?.closest(".textLayer") ?? null;
        if (!containerRef.current?.contains(textLayer)) {
          return;
        }
        const mode = partsRef.current?.viewer.annotationEditorMode as unknown as number | undefined;
        if (mode !== AnnotationEditorType.NONE && mode !== AnnotationEditorType.HIGHLIGHT) {
          await setTool("highlight");
        }
      }
      partsRef.current?.eventBus.dispatch("editingaction", { source: null, name });
    },
    [setTool],
  );

  const setCaretBrowsing = useCallback((enabled: boolean) => {
    partsRef.current?.caret.setEnabled(enabled);
    setCaretBrowsingState(enabled);
  }, []);

  const commitEdits = useCallback(() => {
    const viewer = partsRef.current?.viewer as unknown as EditorHost | undefined;
    const manager = viewer?._layerProperties?.annotationEditorUIManager;
    if (viewer && manager?.endCurrentEditing) {
      manager.endCurrentEditing();
    } else if (viewer && manager !== null && !warnedAboutEditorHost) {
      warnedAboutEditorHost = true;
      console.warn("pdf.js changed: can't finish in-progress edits before saving");
    }
    return modifiedRef.current;
  }, []);

  const editHistory = useCallback(() => {
    commitEdits();
    return { ...editHistoryRef.current };
  }, [commitEdits]);

  const viewState = useCallback((): ViewState | null => {
    const viewer = partsRef.current?.viewer;
    const location = locationRef.current;
    if (!viewer?.pdfDocument || !location) {
      return null;
    }
    return {
      page: location.pageNumber,
      scaleValue: viewer.currentScaleValue,
      left: location.left,
      top: location.top,
      rotation: location.rotation,
      scrollMode: nameOf(scrollModeValues, viewer.scrollMode),
      spreadMode: nameOf(spreadModeValues, viewer.spreadMode),
      history: stops.get(),
      layers: savedLayers(),
    };
  }, [stops, savedLayers]);

  const save = useMemo(() => oneAtATime(async () => {
    const doc = partsRef.current?.viewer.pdfDocument;
    if (!doc) {
      return null;
    }
    commitEdits();
    const tracker = trackerRef.current;
    const mark = tracker?.snapshot();
    const { notes, markup } = withAuthor(notesIn(doc.annotationStorage), markupIn(doc.annotationStorage));
    const bytes = await saveKeepingModified(doc);
    const saved = notes.length || markup.length ? await writeAnnotationsOffThread(bytes, notes, markup, passwordOf(doc)) : bytes;
    saveMarks.record(saved, tracker, mark);
    return saved;
  }), [commitEdits, saveMarks]);

  const markSaved = useCallback((saved: Uint8Array) => saveMarks.markSaved(saved, trackerRef.current), [saveMarks]);

  const changedSince = useCallback((saved: Uint8Array) => saveMarks.changedSince(saved, () => trackerRef.current, commitEdits), [commitEdits, saveMarks]);

  return {
    containerRef,
    busy,
    pdfDocument,
    pageNumber,
    pagesCount,
    scale,
    scaleValue,
    pagesRotation,
    modified,
    editorUi,
    findStatus,
    scrollMode: modes.scrollMode,
    spreadMode: modes.spreadMode,
    pageLabels,
    caretBrowsing,
    hasForm,
    ...layers,
    setAttachmentOpener,
    findMatches,
    setDocument,
    goToPage,
    navigate,
    recordStop,
    setScrollMode,
    setSpreadMode,
    editingAction,
    stepField,
    resetForm,
    ...tools,
    ...controls,
    setCaretBrowsing,
    find,
    closeFind,
    commitEdits,
    editHistory,
    viewState,
    save,
    markSaved,
    changedSince,
    ...scroll,
  };
}

export type PdfViewerApi = ReturnType<typeof usePdfViewer>;
