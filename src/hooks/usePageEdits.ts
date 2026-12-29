import { useCallback, useRef } from "react";
import type { PageAction } from "../components/DocumentTab";
import type { CommandId } from "../lib/commands";
import { dropTargetAt } from "../lib/dropTarget";
import { changesDocument, countAfterEdit, keepsOffset, pageAfterEdit, pageRanges, selectionAfterEdit, staysInPlace, type PageEdit } from "../lib/pageEditPlan";
import { openedFiles, pickImages, type OpenedFile } from "../lib/imageFiles";
import { imagesIn, imagesToSource, markdownIn, pagesFrom, pdfsIn } from "../lib/imageImport";
import { remapStops } from "../lib/navHistory";
import { shareBudget, trimHistory, type Version } from "../lib/pageHistory";
import { applyPageEditOffThread, combinePdfsOffThread, extractPagesOffThread, hasLeftoverImages, scanSignaturesOffThread, signaturesRemovedBy } from "../lib/pageEditWorker";
import { pickPdfs, showError, showMessage, type DropPoint, type DroppedFile, type PdfSource } from "../lib/platform";
import type { Protection } from "../lib/protection";
import { intactSignatures, mayHaveSignatures, rewriteAction } from "../lib/signatureBytes";
import { confirmSignatureRemoval } from "../lib/signatureWarning";
import * as ws from "../lib/workspace";
import type { WorkspaceApi } from "./useWorkspace";

type TabEdits = {
  source: PdfSource | null;
  generation: number;
  numbering: number;
  undo: Version[];
  redo: Version[];
  pending: Version | null;
  queue: Promise<void> | null;
  waiters: Array<() => void>;
  restoring: boolean;
};

type Landing = { edited?: { pageAt: (page: number) => number; keepsOffset: (page: number) => boolean }; inPlace?: Version["inPlace"]; keepPlace?: boolean };

class StaleEditError extends Error {}

const EDIT_ATTEMPTS = 3;

export type CapturedVersion = { version: Version; generation: number; source: PdfSource | null };

const protectionAfter = (edit: PageEdit, before: Protection | undefined) =>
  edit.kind === "protect" ? (edit.password ? { password: edit.password } : undefined) : before;

async function signaturesAtRisk(version: Version) {
  const tagged = signaturesRemovedBy(version.bytes);
  if (tagged || !mayHaveSignatures(version.bytes)) {
    return tagged;
  }
  const scan = await scanSignaturesOffThread(version.bytes.slice(), version.protection?.password).catch(() => null);
  return intactSignatures(scan);
}

const baseName = (name: string) => name.replace(/\.pdf$/i, "");

const LEFTOVER_IMAGES = "Some images from the removed pages may still be in this file. Clumsy couldn't read part of a page that stayed.";

const warnOfLeftovers = (bytes: Uint8Array) => {
  if (hasLeftoverImages(bytes)) {
    showMessage(LEFTOVER_IMAGES, "Images may remain");
  }
};

const report = (error: unknown) => {
  if (!(error instanceof StaleEditError)) {
    showError(`Couldn't change pages.\n\n${error instanceof Error ? error.message : String(error)}`);
  }
};

export function usePageEdits({ workspaceRef, snapshotsRef, handles, update, openSource }: WorkspaceApi) {
  const tabs = useRef(new Map<string, TabEdits>());

  const docTab = (tabId: string) => {
    const tab = workspaceRef.current.tabs[tabId];
    return tab?.kind === "document" ? tab : null;
  };

  const editsFor = (tabId: string) => {
    for (const id of tabs.current.keys()) {
      if (!workspaceRef.current.tabs[id]) {
        tabs.current.delete(id);
      }
    }
    let edits = tabs.current.get(tabId);
    if (!edits) {
      edits = { source: null, generation: 0, numbering: 0, undo: [], redo: [], pending: null, queue: null, waiters: [], restoring: false };
      tabs.current.set(tabId, edits);
    }
    const source = docTab(tabId)?.source ?? null;
    if (!edits.pending && edits.source !== source) {
      edits.source = source;
      edits.undo = [];
      edits.redo = [];
    }
    return edits;
  };

  const trimWindow = () => {
    const all = [...tabs.current.keys()].filter((id) => workspaceRef.current.tabs[id]).map(editsFor);
    shareBudget(all).forEach((history, index) => {
      all[index].undo = history.undo;
      all[index].redo = history.redo;
    });
  };

  const enqueue = useCallback((tabId: string, task: () => Promise<void>) => {
    const edits = editsFor(tabId);
    const next = (edits.queue ?? Promise.resolve()).then(task).catch(report);
    edits.queue = next;
    next.finally(() => {
      if (edits.queue === next) {
        edits.queue = null;
      }
    });
    return next;
  }, []);

  const settled = useCallback(async (tabId: string) => {
    for (;;) {
      const edits = tabs.current.get(tabId);
      if (edits?.queue) {
        await edits.queue;
      } else if (edits?.pending) {
        await new Promise<void>((resolve) => edits.waiters.push(resolve));
      } else {
        return;
      }
    }
  }, []);

  const currentVersion = async (tabId: string): Promise<Version | null> => {
    const edits = editsFor(tabId);
    if (edits.pending) {
      return { ...edits.pending, bytes: edits.pending.bytes.slice() };
    }
    const handle = handles.current.get(tabId);
    const snapshot = snapshotsRef.current[tabId];
    if (!handle || !snapshot?.loaded) {
      return null;
    }
    const protection = docTab(tabId)?.protection;
    const bytes = await handle.viewer.save();
    return bytes ? { bytes, page: snapshot.pageNumber - 1, count: snapshot.pagesCount, protection } : null;
  };

  const show = (tabId: string, version: Version, selection: number[], baseline: PdfSource | null, { edited, inPlace, keepPlace }: Landing = {}) => {
    const edits = editsFor(tabId);
    const tab = docTab(tabId);
    if (!tab || tab.source !== baseline) {
      throw new StaleEditError();
    }
    const previous = handles.current.get(tabId)?.viewer.viewState();
    const shown = keepPlace && previous ? previous.page - 1 : (selection[0] ?? version.page);
    const page = Math.min(Math.max(0, shown), version.count - 1);
    const samePage = previous?.page === page + 1 && (inPlace?.(page) ?? true);
    const view = {
      ...previous,
      history: previous?.history && edited ? remapStops(previous.history, edited.pageAt, edited.keepsOffset) : previous?.history,
      page: page + 1,
      scaleValue: previous?.scaleValue ?? "page-width",
      left: samePage ? previous.left : null,
      top: samePage ? previous.top : null,
      rotation: previous?.rotation ?? 0,
    };
    const source = { ...tab.source, data: version.bytes };
    edits.pending = { ...version, bytes: version.bytes.slice(), inPlace: undefined };
    edits.source = source;
    edits.generation += 1;
    edits.numbering += keepPlace ? 0 : 1;
    update((current) => ws.replaceTab(current, { ...tab, source, protection: version.protection, carriedChanges: true, view, selection }));
  };

  const protect = (tabId: string, protection: Protection | undefined, baseline: PdfSource | null) => {
    const tab = docTab(tabId);
    if (!tab || tab.source !== baseline) {
      throw new StaleEditError();
    }
    update((current) => ws.replaceTab(current, { ...tab, protection, carriedChanges: true }));
  };

  const changedSince = (tabId: string, bytes: Uint8Array) => !!handles.current.get(tabId)?.viewer.changedSince(bytes);

  const performEdit = async (tabId: string, edit: PageEdit, numbering: number, attempt = 1): Promise<void> => {
    const edits = editsFor(tabId);
    if (edits.numbering !== numbering) {
      throw new StaleEditError();
    }
    const baseline = edits.source;
    const before = await currentVersion(tabId);
    if (!before || !changesDocument(edit, before.count)) {
      return;
    }
    const atRisk = await signaturesAtRisk(before);
    if (atRisk && !(await confirmSignatureRemoval(atRisk, rewriteAction(edit, !!before.protection)))) {
      return;
    }
    const { bytes, original, inserted, unchanged } = await applyPageEditOffThread(before.bytes, edit, before.protection?.password);
    if (changedSince(tabId, before.bytes)) {
      if (attempt === EDIT_ATTEMPTS) {
        throw new Error("The document kept changing. Try again in a moment.");
      }
      return performEdit(tabId, edit, numbering, attempt + 1);
    }
    const protection = protectionAfter(edit, before.protection);
    const page = pageAfterEdit(edit, before.page, before.count, inserted);
    const inPlace = (at: number) => staysInPlace(edit, at, before.count, inserted);
    if (unchanged) {
      protect(tabId, protection, baseline);
    } else {
      show(
        tabId,
        { bytes, page, count: countAfterEdit(edit, before.count, inserted), protection },
        selectionAfterEdit(edit, before.count, inserted),
        baseline,
        {
          edited: { pageAt: (old) => pageAfterEdit(edit, old, before.count, inserted), keepsOffset: (old) => keepsOffset(edit, old) },
          inPlace,
          keepPlace: edit.kind === "rotate" || edit.kind === "scale" || edit.kind === "crop" || edit.kind === "protect",
        },
      );
    }
    edits.undo = trimHistory([...edits.undo, { ...before, bytes: original, inPlace }]);
    edits.redo = [];
    trimWindow();
    warnOfLeftovers(bytes);
  };

  const editPages = useCallback(
    (tabId: string, edit: PageEdit) => {
      const { numbering } = editsFor(tabId);
      return enqueue(tabId, () => performEdit(tabId, edit, numbering));
    },
    [enqueue],
  );

  const capture = useCallback(
    async (tabId: string) => {
      let captured: CapturedVersion | null = null;
      await enqueue(tabId, async () => {
        const edits = editsFor(tabId);
        const version = await currentVersion(tabId);
        captured = version && { version, generation: edits.generation, source: edits.source };
      });
      return captured as CapturedVersion | null;
    },
    [enqueue],
  );

  const replaceCaptured = useCallback(
    async (tabId: string, { version, generation, source }: CapturedVersion, bytes: Uint8Array, action: string) => {
      let replaced = false;
      await enqueue(tabId, async () => {
        const edits = editsFor(tabId);
        if (edits.generation !== generation || edits.source !== source) {
          throw new StaleEditError();
        }
        const atRisk = await signaturesAtRisk(version);
        if (atRisk && !(await confirmSignatureRemoval(atRisk, action))) {
          return;
        }
        show(tabId, { ...version, bytes }, [], source, { keepPlace: true });
        edits.undo = trimHistory([...edits.undo, version]);
        edits.redo = [];
        trimWindow();
        replaced = true;
      });
      return replaced;
    },
    [enqueue],
  );

  const learnProtection = (tabId: string, source: PdfSource, change: (protection: Protection | undefined) => Protection | undefined) =>
    update((current) => {
      const latest = current.tabs[tabId];
      if (latest?.kind !== "document" || latest.source !== source) {
        return current;
      }
      const protection = change(latest.protection);
      const same = protection?.password === latest.protection?.password && !!protection?.ownerPassword === !!latest.protection?.ownerPassword;
      return same ? current : ws.replaceTab(current, { ...latest, protection });
    });

  const ownerPasswordUsed = useCallback((tabId: string, source: PdfSource) => {
    learnProtection(tabId, source, (protection) => protection && { ...protection, ownerPassword: true });
  }, []);

  const documentLoaded = useCallback((tabId: string, source: PdfSource, protection?: Protection) => {
    if (protection) {
      learnProtection(tabId, source, () => protection);
    }
    const edits = tabs.current.get(tabId);
    if (edits && edits.source === source) {
      edits.pending = null;
      edits.restoring = false;
      edits.waiters.splice(0).forEach((resolve) => resolve());
    }
  }, []);

  const documentFailed = useCallback((tabId: string, source: PdfSource) => {
    if (docTab(tabId)?.source !== source) {
      return true;
    }
    const edits = tabs.current.get(tabId);
    const previous = edits?.undo.at(-1);
    if (!edits?.pending || !previous || edits.restoring) {
      return false;
    }
    edits.pending = null;
    edits.restoring = true;
    edits.undo.pop();
    edits.redo = [];
    show(tabId, previous, [], docTab(tabId)?.source ?? null, { inPlace: previous.inPlace });
    showError("Couldn't open the changed pages, so that change was undone.");
    return true;
  }, []);

  const routeStep = (tabId: string, direction: "undo" | "redo") => {
    const edits = editsFor(tabId);
    if (edits.pending) {
      return edits[direction].length ? "page" : "none";
    }
    const markup = handles.current.get(tabId)?.viewer.editHistory();
    if (direction === "undo") {
      return markup?.canUndo || markup?.changed || !edits.undo.length ? "viewer" : "page";
    }
    if (markup?.canRedo) {
      return "viewer";
    }
    if (markup?.changed || markup?.canUndo) {
      edits.redo = [];
    }
    return edits.redo.length ? "page" : "viewer";
  };

  const stepHistory = useCallback(
    (direction: "undo" | "redo", tabId?: string) => {
      const tab = tabId ? workspaceRef.current.tabs[tabId] : ws.focusedTab(workspaceRef.current);
      if (tab?.kind !== "document") {
        return false;
      }
      const edits = editsFor(tab.id);
      if (!edits.queue && !edits.pending && routeStep(tab.id, direction) !== "page") {
        return false;
      }
      enqueue(tab.id, async () => {
        const route = routeStep(tab.id, direction);
        if (route === "viewer") {
          handles.current.get(tab.id)?.viewer.editingAction(direction);
        }
        if (route !== "page") {
          return;
        }
        const baseline = edits.source;
        const target = edits[direction].at(-1);
        let current = target && (await currentVersion(tab.id));
        if (current && changedSince(tab.id, current.bytes)) {
          current = await currentVersion(tab.id);
        }
        if (!target || !current || edits[direction].at(-1) !== target) {
          return;
        }
        show(tab.id, target, [], baseline, { inPlace: target.inPlace });
        edits[direction].pop();
        edits[direction === "undo" ? "redo" : "undo"].push({ ...current, inPlace: target.inPlace });
        trimWindow();
      });
      return true;
    },
    [enqueue],
  );

  const undoIn = useCallback(
    (tabId: string) => {
      if (!stepHistory("undo", tabId)) {
        handles.current.get(tabId)?.viewer.editingAction("undo");
      }
    },
    [stepHistory],
  );

  const insertFiles = useCallback(
    (tabId: string, files: OpenedFile[] | Promise<OpenedFile[]>, at: number) => {
      const { numbering } = editsFor(tabId);
      return enqueue(tabId, async () => {
        const data = await pagesFrom(await files);
        if (data) {
          await performEdit(tabId, { kind: "insert", data, at }, numbering);
        }
      });
    },
    [enqueue],
  );

  const openFiles = (files: OpenedFile[]) => {
    pdfsIn(files).forEach((source) => openSource(source));
    const images = imagesIn(files);
    if (images.length) {
      const source = imagesToSource(images).catch(async (error: unknown) => {
        await showError(`Couldn't make a PDF from these images.\n\n${error instanceof Error ? error.message : String(error)}`);
        return null;
      });
      openSource(source, { carriedChanges: true });
    }
  };

  const combineFiles = () =>
    pickPdfs()
      .then(async (sources) => {
        const files = await Promise.all(sources);
        if (files.length === 1) {
          await openSource(files[0]);
        } else if (files.length > 1) {
          const data = await combinePdfsOffThread(files.map((file) => file.data));
          await openSource({ name: `${baseName(files[0].name)} and ${files.length - 1} more.pdf`, path: null, data }, { carriedChanges: true });
        }
      })
      .catch(report);

  const runPageCommand = useCallback(
    (id: CommandId, explicit?: number[]) => {
      if (id === "combineFiles") {
        combineFiles();
        return true;
      }
      if (id === "newPdfFromImages") {
        pickImages().then(openFiles).catch(report);
        return true;
      }
      const tab = ws.focusedTab(workspaceRef.current);
      const handle = handles.current.get(tab.id);
      if (tab.kind !== "document" || !handle) {
        return false;
      }
      const pages = explicit?.length ? explicit : handle.selectedPages();
      const { numbering } = editsFor(tab.id);
      const actions: Partial<Record<CommandId, () => unknown>> = {
        rotatePagesLeft: () => editPages(tab.id, { kind: "rotate", pages, by: -90 }),
        rotatePagesRight: () => editPages(tab.id, { kind: "rotate", pages, by: 90 }),
        deletePages: () => editPages(tab.id, { kind: "delete", pages }),
        flattenForm: () => editPages(tab.id, { kind: "flatten" }),
        setPassword: () => handle.editPassword(),
        removePassword: () => tab.protection && editPages(tab.id, { kind: "protect", password: null }),
        pageLabels: () => handle.editPageLabels(explicit?.length ? explicit : undefined),
        setScale: () => handle.editScale(pages),
        cropPages: () => handle.editCrop(pages),
        insertPages: () => insertFiles(tab.id, pickImages(true), Math.max(...pages) + 1),
        extractPages: () =>
          enqueue(tab.id, async () => {
            if (editsFor(tab.id).numbering !== numbering) {
              throw new StaleEditError();
            }
            const current = await currentVersion(tab.id);
            if (current) {
              const data = await extractPagesOffThread(current.bytes, pages, current.protection?.password);
              const name = `${baseName(tab.name)} (${pages.length === 1 ? "page" : "pages"} ${pageRanges(pages)}).pdf`;
              await openSource({ name, path: null, data }, { carriedChanges: true, protection: current.protection });
              warnOfLeftovers(data);
            }
          }),
      };
      const action = actions[id];
      action?.();
      return !!action;
    },
    [editPages, enqueue, insertFiles, openSource],
  );

  const pageAction = useCallback(
    (tabId: string, action: PageAction, runCommand: (id: CommandId) => void) => {
      if (action.kind === "move") {
        editPages(tabId, { kind: "move", pages: action.pages, to: action.slot });
      } else if (action.kind === "delete") {
        runCommand("deletePages");
      } else if (action.kind === "label") {
        editPages(tabId, { kind: "label", from: action.from, to: action.to, numbering: action.numbering });
      } else if (action.kind === "scale") {
        editPages(tabId, { kind: "scale", pages: action.pages, scale: action.scale, format: action.format });
      } else if (action.kind === "crop") {
        editPages(tabId, { kind: "crop", pages: action.pages, rect: action.rect, paper: action.paper });
      } else if (action.kind === "protect") {
        editPages(tabId, { kind: "protect", password: action.password });
      }
    },
    [editPages],
  );

  const dropFiles = useCallback(
    (dropped: DroppedFile[], point: DropPoint | null) => {
      const opened = openedFiles(dropped);
      markdownIn(opened).forEach((source) => openSource(source));
      const files = opened.filter((file) => file.kind !== "markdown");
      const target = point && dropTargetAt(point);
      if (!files.length) {
        return;
      }
      if (target) {
        insertFiles(target.tabId, files, target.slot);
      } else {
        openFiles(files);
      }
    },
    [insertFiles, openSource],
  );

  return { runPageCommand, pageAction, stepHistory, undoIn, documentLoaded, ownerPasswordUsed, documentFailed, dropFiles, settled, capture, replaceCaptured };
}

export type PageEditsApi = ReturnType<typeof usePageEdits>;
