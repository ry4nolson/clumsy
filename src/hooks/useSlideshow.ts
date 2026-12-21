import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { isTypingTarget, type CommandId } from "../lib/commands";
import { currentWindowLabel, stashTransferBytes, stashTransferPassword, takeTransferBytes } from "../lib/documentWindows";
import { loadPdf, passwordOf } from "../lib/pdfjs";
import { openExternal, showError } from "../lib/platform";
import { firstSlideSize, hideNotes } from "../lib/slideDraw";
import { windowedSize } from "../lib/slideRender";
import { chooseDisplays, displayId, displaysKey, keyAction, notesByPage, reduce, startShow, type Display, type ShowAction, type ShowState, type Timer } from "../lib/slideshow";
import { parseToPresenter, type ShowMode, type ShowStart, type ShowView } from "../lib/slideshowSync";
import { canPresent, closeShow, coverDisplay, focusWindow, logicalSize, moveToDisplay, onShowClosed, onShowMessage, openShow, readDisplays, sendToShow } from "../lib/slideshowWindows";
import * as ws from "../lib/workspace";
import type { WorkspaceApi } from "./useWorkspace";

type Session = {
  tabId: string;
  label: string;
  mode: ShowMode;
  state: ShowState;
  labels: string[] | null;
  doc: PDFDocumentProxy | null;
  notes: Map<number, string[]>;
  covering: boolean;
  canSwap: boolean;
  stashed: string[];
};

type From = "first" | "current" | number;

const READY_WAIT_MS = 20_000;
const DISPLAYS_KEY = "clumsy.slideshowDisplays";
const showCommands: CommandId[] = ["startSlideshow", "startSlideshowHere", "presentInWindow"];

function rememberedDisplays(): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(DISPLAYS_KEY) ?? "{}");
    return stored && typeof stored === "object" ? (stored as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function rememberAudience(displays: Display[], audience: Display) {
  try {
    localStorage.setItem(DISPLAYS_KEY, JSON.stringify({ ...rememberedDisplays(), [displaysKey(displays)]: displayId(audience) }));
  } catch {
    return;
  }
}

const viewOf = ({ state, doc }: Pick<Session, "state" | "doc">): ShowView => ({
  index: state.index,
  count: state.count,
  blank: state.blank,
  overview: state.overview,
  help: state.help,
  entry: state.entry,
  presenter: !!doc,
});

const discard = (ids: string[]) => Promise.all(ids.map((id) => takeTransferBytes(id).catch(() => undefined)));

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useSlideshow({ workspaceRef, handles, snapshotsRef }: WorkspaceApi, settled: (tabId: string) => Promise<void>, rerun: (id: CommandId) => void) {
  const [session, setSession] = useState<Session | null>(null);
  const [preparing, setPreparing] = useState(false);
  const current = useRef<Session | null>(null);
  const starting = useRef(false);
  const ready = useRef(new Set<string>());
  const closed = useRef(new Set<string>());
  const watchdog = useRef(0);

  const commit = (next: Session | null) => {
    current.current = next;
    setSession(next);
  };

  const end = async (alreadyClosed = false) => {
    const running = current.current;
    if (!running) {
      return;
    }
    commit(null);
    window.clearTimeout(watchdog.current);
    ready.current.delete(running.label);
    closed.current.delete(running.label);
    if (!alreadyClosed) {
      await closeShow(running.label).catch(() => undefined);
    }
    await discard(running.stashed);
    if (running.covering) {
      await coverDisplay(false).catch(() => undefined);
    }
    running.doc?.loadingTask.destroy();
    handles.current.get(running.tabId)?.viewer.goToPage(running.state.index + 1);
    await focusWindow().catch(() => undefined);
  };

  const fail = async (message: string) => {
    await end();
    await showError(`The slideshow stopped.\n\n${message}`);
  };

  const act = (action: ShowAction) => {
    const running = current.current;
    if (!running) {
      return;
    }
    const state = reduce(running.state, action, Date.now(), running.labels);
    if (state.ended) {
      void end();
      return;
    }
    const next = { ...running, state };
    commit(next);
    void sendToShow(next.label, { type: "view", view: viewOf(next) });
  };

  const start = async (mode: ShowMode, from: From, timer?: Timer) => {
    if (starting.current) {
      return;
    }
    if (current.current) {
      await end();
      return;
    }
    const tab = ws.focusedTab(workspaceRef.current);
    const handle = handles.current.get(tab.id);
    if (tab.kind !== "document" || !handle || !snapshotsRef.current[tab.id]?.loaded) {
      return;
    }
    if (!canPresent) {
      await showError("Slideshows need the Clumsy desktop app.");
      return;
    }
    starting.current = true;
    setPreparing(true);
    let label: string | null = null;
    let doc: PDFDocumentProxy | null = null;
    let covering = false;
    const stashed: string[] = [];
    try {
      await settled(tab.id);
      const bytes = await handle.viewer.save();
      const snapshot = snapshotsRef.current[tab.id];
      const live = workspaceRef.current.tabs[tab.id];
      if (!bytes || !snapshot?.pagesCount || live?.kind !== "document") {
        throw new Error("The document isn't ready to show yet.");
      }
      const { displays, home } = await readDisplays();
      if (!displays.length) {
        throw new Error("Clumsy couldn't find a display for the slides.");
      }
      const here = Math.max(0, home);
      const choice = mode === "window" ? { audience: here, presenter: here } : chooseDisplays(displays, here, rememberedDisplays()[displaysKey(displays)] ?? null);
      const index = from === "first" ? 0 : from === "current" ? snapshot.pageNumber - 1 : from;
      const state = { ...startShow(snapshot.pagesCount, index), ...(timer ? { timer } : {}) };
      const opened = handle.viewer.pdfDocument ? passwordOf(handle.viewer.pdfDocument) : undefined;
      const protection = live.protection ?? (opened ? { password: opened } : undefined);
      const transferId = await stashTransferBytes(bytes);
      stashed.push(transferId);
      const passwordId = await stashTransferPassword(protection);
      if (passwordId) {
        stashed.push(passwordId);
      }
      let notes = new Map<number, string[]>();
      let size = null;
      if (choice.presenter !== null) {
        const password = protection?.password ?? null;
        doc = await loadPdf(bytes, async (incorrect) => (incorrect ? null : password));
        notes = notesByPage(await hideNotes(doc));
        size = mode === "window" ? windowedSize(await firstSlideSize(doc), logicalSize(displays[choice.audience])) : null;
      }
      if (mode === "screen" && choice.presenter !== null && choice.presenter !== here) {
        await moveToDisplay(displays[choice.presenter]);
      }
      const details: ShowStart = { owner: currentWindowLabel(), transferId, passwordId, mode, view: viewOf({ state, doc }) };
      label = await openShow(details, `${live.name} — Slideshow`, displays[choice.audience], size);
      if (mode === "screen" && doc) {
        covering = await coverDisplay(true);
        await focusWindow();
      }
      const running: Session = { tabId: tab.id, label, mode, state, labels: snapshot.pageLabels ?? null, doc, notes, covering, canSwap: mode === "screen" && displays.length > 1, stashed };
      commit(running);
      if (closed.current.has(label)) {
        await end(true);
      } else if (ready.current.has(label)) {
        void sendToShow(label, { type: "view", view: viewOf(running) });
      } else {
        watchdog.current = window.setTimeout(() => void fail("The slides took too long to open."), READY_WAIT_MS);
      }
    } catch (error) {
      if (label) {
        await closeShow(label).catch(() => undefined);
      }
      await discard(stashed);
      if (covering) {
        await coverDisplay(false).catch(() => undefined);
      }
      doc?.loadingTask.destroy();
      await showError(`The slideshow couldn't start.\n\n${messageOf(error)}`);
    } finally {
      starting.current = false;
      setPreparing(false);
    }
  };

  const swap = async () => {
    const running = current.current;
    if (!running?.canSwap) {
      return;
    }
    const { displays, home } = await readDisplays();
    if (displays.length < 2 || home < 0) {
      return;
    }
    rememberAudience(displays, displays[home]);
    const { index, timer } = running.state;
    await end();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await start("screen", index, timer);
  };

  const api = { act, end, fail, start };
  const latest = useRef(api);
  latest.current = api;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const running = current.current;
      if (!running || event.isComposing || (isTypingTarget(event.target) && event.key !== "Escape")) {
        return;
      }
      const action = keyAction({ key: event.key, shift: event.shiftKey, meta: event.metaKey, ctrl: event.ctrlKey, alt: event.altKey }, running.state);
      if (action) {
        event.preventDefault();
        event.stopImmediatePropagation();
        latest.current.act(action);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    const listening = [
      onShowMessage((payload) => {
        const { from, message } = (payload ?? {}) as { from?: unknown; message?: unknown };
        const parsed = parseToPresenter(message);
        if (typeof from !== "string" || !parsed) {
          return;
        }
        if (parsed.type === "ready") {
          ready.current.add(from);
        }
        const running = current.current;
        if (running?.label !== from) {
          return;
        }
        if (parsed.type === "ready") {
          window.clearTimeout(watchdog.current);
          void sendToShow(from, { type: "view", view: viewOf(running) });
        } else if (parsed.type === "key") {
          const action = keyAction(parsed.key, running.state);
          if (action) {
            latest.current.act(action);
          }
        } else if (parsed.type === "action") {
          latest.current.act(parsed.action);
        } else if (parsed.type === "link") {
          const covered = running.mode === "screen" && !running.doc;
          void (covered ? latest.current.end() : Promise.resolve()).then(() => openExternal(parsed.url));
        } else {
          void latest.current.fail(parsed.message || "The slides couldn't be opened.");
        }
      }),
      onShowClosed((label) => {
        ready.current.delete(label);
        if (current.current?.label === label) {
          void latest.current.end(true);
        } else if (starting.current) {
          closed.current.add(label);
        }
      }),
    ];
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      listening.forEach((stop) => stop.then((dispose) => dispose()));
      void latest.current.end();
    };
  }, []);

  const intercept = (id: string) => {
    if (!current.current && !starting.current) {
      return false;
    }
    if (!current.current) {
      return true;
    }
    if (id === "quit") {
      void end().then(() => rerun("quit"));
    } else if (showCommands.includes(id as CommandId) || id === "closeWindow" || id === "closeTab") {
      void end();
    }
    return true;
  };

  const runShowCommand = (id: CommandId, pages?: number[]) => {
    if (id === "startSlideshow") {
      void start("screen", "first");
    } else if (id === "startSlideshowHere") {
      void start("screen", pages?.[0] ?? "current");
    } else if (id === "presentInWindow") {
      void start("window", pages?.[0] ?? "current");
    } else {
      return false;
    }
    return true;
  };

  return {
    intercept,
    runShowCommand,
    start: {
      preparing,
      running: !!session && !session.doc,
      onEnd: () => void end(),
    },
    presenter: session?.doc
      ? { doc: session.doc, state: session.state, labels: session.labels, notes: session.notes, canSwap: session.canSwap, covering: session.covering, onAction: act, onSwap: () => void swap(), onEnd: () => void end() }
      : null,
  };
}
