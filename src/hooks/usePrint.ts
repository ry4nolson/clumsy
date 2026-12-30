import { useCallback, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PosterJob, PosterRequest } from "../components/PosterDialog";
import type { Progress } from "../components/ProgressView";
import type { MarkdownHandle } from "../components/MarkdownTab";
import type { CommandId } from "../lib/commands";
import { hasOwnedChanges } from "../lib/markup";
import { IMAGE_WAIT_MS, PAGE_MARGINS, printArticle } from "../lib/markdownPrint";
import { NOTE_KEY_PREFIX } from "../lib/notes";
import { ExportCancelledError } from "../lib/pageImages";
import { decryptPdfOffThread, extractPagesOffThread, flattenedPdfOffThread, posterPdfOffThread } from "../lib/pageEditWorker";
import { loadPdf, passwordOf } from "../lib/pdfjs";
import { canPrint, exportWebviewPdf, isDesktop, isMobile, pickSavePath, printPdf, printWebview, readDocumentFromPath, showError, type PrintOutcome } from "../lib/platform";
import { createPrintLock, exportAsPdf, pagesToPrint, printCommands, printJobName, printWithFallback } from "../lib/print";
import { uniqueSorted } from "../lib/pageEditPlan";
import { pageLabelOf } from "../lib/pageLabels";
import * as ws from "../lib/workspace";
import type { WorkspaceApi } from "./useWorkspace";

const printOps = { extract: extractPagesOffThread, decrypt: decryptPdfOffThread, flatten: isMobile ? flattenedPdfOffThread : undefined };

const unreadable = (name: string) => `Couldn't print “${name}”. The file couldn't be read for printing.`;

async function decryptionPassword(doc: PDFDocumentProxy) {
  const { info } = await doc.getMetadata();
  return (info as { EncryptFilterName?: string | null }).EncryptFilterName ? (passwordOf(doc) ?? "") : null;
}

const allPages = (count: number) => Array.from({ length: count }, (_, index) => index);

export function usePrint({ workspaceRef, handles, markdownHandles, openSource }: WorkspaceApi, settled: (tabId: string) => Promise<void>) {
  const lock = useRef(createPrintLock()).current;
  const rendering = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);

  const [posterRequest, setPosterRequest] = useState<PosterRequest | null>(null);

  const report = async (tabId: string, problem: string, error: unknown) => {
    if (handles.current.has(tabId) || markdownHandles.current.has(tabId)) {
      await showError(`${problem}\n\n${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const asImages = async (tabId: string, doc: PDFDocumentProxy, resave: () => Promise<Uint8Array | null>, pages: number[]) => {
    const controller = new AbortController();
    rendering.current = controller;
    setProgress({ done: 0, total: pages.length });
    const stillCurrent = () => {
      if (handles.current.get(tabId)?.viewer.pdfDocument !== doc) {
        throw new Error("The document changed while it was being prepared for printing.");
      }
    };
    let source = doc;
    try {
      const { pdfFromRenderedPages } = await import("../lib/rasterPrint");
      if (hasOwnedChanges(doc.annotationStorage, NOTE_KEY_PREFIX)) {
        const fresh = await resave();
        stillCurrent();
        if (!fresh) {
          return null;
        }
        source = await loadPdf(fresh, async () => passwordOf(doc) ?? null);
      }
      const bytes = await pdfFromRenderedPages(source, source.annotationStorage.print, pages, controller.signal, (done) => {
        stillCurrent();
        setProgress({ done, total: pages.length });
      });
      stillCurrent();
      return bytes;
    } catch (error) {
      if (error instanceof ExportCancelledError) {
        return null;
      }
      throw error;
    } finally {
      if (source !== doc) {
        source.loadingTask.destroy();
      }
      rendering.current = null;
      setProgress(null);
    }
  };

  const printDocument = async (id: CommandId, tabId: string, name: string, explicit?: number[], poster?: PosterJob & { doc: PDFDocumentProxy; deliver?: (bytes: Uint8Array) => Promise<PrintOutcome> }) => {
    await settled(tabId);
    const handle = handles.current.get(tabId);
    const viewer = handle?.viewer;
    const doc = viewer?.pdfDocument;
    if (!handle || !viewer || !doc) {
      return;
    }
    if (poster && poster.doc !== doc) {
      throw new Error("The document changed while the poster was being set up. Choose Print Poster again.");
    }
    const options = poster?.options;
    const pages = pagesToPrint(id, explicit?.length ? explicit : handle.selectedPages(), doc.numPages);
    const firstPage = await doc.getPage((pages?.[0] ?? 0) + 1).then((page) => page.getViewport({ scale: 1 }), () => null);
    await viewer.editorUi?.scripting.runAction("WillPrint");
    const saved = await viewer.save().catch((error) => {
      if (viewer.pdfDocument === doc) {
        throw error;
      }
      return null;
    });
    if (!saved || viewer.pdfDocument !== doc) {
      return;
    }
    const outcome = await printWithFallback(saved, pages, await decryptionPassword(doc), {
      ...printOps,
      ...(options && { flatten: (bytes: Uint8Array, chosen: number[] | null, password?: string) => posterPdfOffThread(bytes, chosen, options, password) }),
      send: poster?.deliver ?? ((bytes) => printPdf(name, bytes, poster?.sheet ?? firstPage)),
      asImages: async () => {
        const images = await asImages(tabId, doc, () => viewer.save(), pages ?? allPages(doc.numPages));
        return images && options ? posterPdfOffThread(images, null, options) : images;
      },
    });
    void viewer.editorUi?.scripting.runAction("DidPrint");
    if (outcome === "unreadable") {
      await showError(unreadable(name));
    }
  };

  const openPoster = async (tabId: string, name: string, explicit?: number[]) => {
    await settled(tabId);
    const handle = handles.current.get(tabId);
    const doc = handle?.viewer.pdfDocument;
    if (!handle || !doc) {
      return;
    }
    const { viewer } = handle;
    const pages = uniqueSorted(explicit?.length ? explicit : handle.selectedPages()).filter((page) => page >= 0 && page < doc.numPages);
    let preview = doc;
    if (doc.annotationStorage.size) {
      const saved = await viewer.save();
      preview = saved ? await loadPdf(saved, async () => passwordOf(doc) ?? null) : doc;
    }
    if (pages.length && viewer.pdfDocument === doc) {
      setPosterRequest({ tabId, name, doc, preview, pages, pageNames: allPages(doc.numPages).map((page) => pageLabelOf(viewer.pageLabels, page + 1)) });
    } else if (preview !== doc) {
      preview.loadingTask.destroy();
    }
  };

  const closePoster = (request: PosterRequest | null) => {
    setPosterRequest(null);
    if (request && request.preview !== request.doc) {
      request.preview.loadingTask.destroy();
    }
  };

  const makePoster = (request: PosterRequest, job: PosterJob, deliver?: (bytes: Uint8Array) => Promise<PrintOutcome>) => {
    closePoster(request);
    run(
      () => printDocument("printSelectedPages", request.tabId, request.name, job.pages, { ...job, doc: request.doc, deliver }),
      request.tabId,
      `Couldn't make a poster from “${request.name}”.`,
    );
  };

  const openAsPdf = (request: PosterRequest) => async (data: Uint8Array): Promise<PrintOutcome> => {
    await openSource({ name: `${request.name.replace(/\.pdf$/i, "")} poster.pdf`, path: null, data }, { carriedChanges: true });
    return "shown";
  };

  const printMarkdown = async (handle: MarkdownHandle, name: string) => {
    const outcome = await printArticle(await handle.printable(), () => printWebview(printJobName(name)), IMAGE_WAIT_MS, isMobile ? PAGE_MARGINS : "");
    if (outcome === "unreadable") {
      await showError(unreadable(name));
    }
  };

  const exportMarkdown = (handle: MarkdownHandle, name: string) =>
    exportAsPdf(name, {
      pick: (suggestedName) => {
        if (!isDesktop) {
          throw new Error("Exporting as a PDF needs the desktop app.");
        }
        return pickSavePath(suggestedName);
      },
      write: async (path) => printArticle(await handle.printable(), () => exportWebviewPdf(path, printJobName(name))),
      open: (path) => openSource(readDocumentFromPath(path)),
    });

  const run = (task: () => Promise<void>, tabId: string, problem: string) => lock.run(() => task().catch((error) => report(tabId, problem, error)));

  const runPrintCommand = useCallback((id: CommandId, explicit?: number[]) => {
    const exporting = id === "exportAsPdf";
    if (!exporting && !printCommands.has(id)) {
      return false;
    }
    const tab = ws.focusedTab(workspaceRef.current);
    if (lock.held()) {
      return true;
    }
    const markdown = tab.kind === "markdown" ? markdownHandles.current.get(tab.id) : undefined;
    if (exporting) {
      if (tab.kind === "markdown" && markdown) {
        run(() => exportMarkdown(markdown, tab.name), tab.id, `Couldn't export “${tab.name}” as a PDF.`);
      }
      return true;
    }
    if (!canPrint) {
      return true;
    }
    const problem = tab.kind === "start" ? "" : `Couldn't print “${tab.name}”.`;
    if (tab.kind === "markdown" && markdown && id === "print") {
      run(() => printMarkdown(markdown, tab.name), tab.id, problem);
    } else if (tab.kind === "document" && id === "printPoster") {
      run(() => openPoster(tab.id, tab.name, explicit), tab.id, problem);
    } else if (tab.kind === "document" && handles.current.get(tab.id)?.viewer.pdfDocument) {
      run(() => printDocument(id, tab.id, tab.name, explicit), tab.id, problem);
    }
    return true;
  }, []);

  return {
    runPrintCommand,
    posterDialog: {
      request: posterRequest,
      onPrint: (request: PosterRequest, job: PosterJob) => makePoster(request, job),
      onOpen: (request: PosterRequest, job: PosterJob) => makePoster(request, job, openAsPdf(request)),
      onClose: () => closePoster(posterRequest),
    },
    progressDialog: { progress, onStop: () => rendering.current?.abort() },
  };
}
