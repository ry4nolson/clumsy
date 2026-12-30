import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { useLinkedImages } from "../hooks/useLinkedImages";
import { useMarkdownFind } from "../hooks/useMarkdownFind";
import { useRenderedMarkdown } from "../hooks/useRenderedMarkdown";
import { useRenderFollow } from "../hooks/useRenderFollow";
import { headingAt, renderMarkdown, type Heading, type HeadingNode } from "../lib/markdown";
import type { ViewerScroll } from "../lib/documentMap";
import { measureBlocks, offsetWithin, printableArticle, printCopy, renderedLineAtTop, renderedOffsetOf } from "../lib/markdownDom";
import type { MarkdownEditor } from "../lib/markdownEditor";
import { isTypingTarget } from "../lib/commands";
import { selectContents } from "../lib/caret";
import { anchorSelector, classifyHref } from "../lib/markdownLinks";
import { sourceLineAt, sourceViewport } from "../lib/markdownMap";
import { nextZoom } from "../lib/markdownZoom";
import type { MarkdownSource } from "../lib/platform";
import type { MarkdownMode, MarkdownViewState } from "../lib/tabs";
import type { MarkdownCompareView } from "../hooks/useMarkdownComparison";
import { CompareBar } from "./CompareBar";
import { FindBar } from "./FindBar";
import { MarkdownMap } from "./MarkdownMap";
import { OutlineTree } from "./OutlineTree";
import { PluginBars } from "./PluginBar";
import { SidebarShell } from "./SidebarShell";
import "./Markdown.css";

export type MarkdownSnapshot = { loaded: boolean; modified: boolean; findOpen: boolean; mode: MarkdownMode };

export type MarkdownHandle = {
  text: () => string;
  markSaved: (text: string) => void;
  modified: () => boolean;
  viewState: () => MarkdownViewState;
  openFind: (query?: string) => void;
  closeFind: () => void;
  findAgain: (previous: boolean) => void;
  toggleSource: () => void;
  showSource: (focus: boolean) => Promise<MarkdownEditor>;
  zoom: (step: -1 | 0 | 1) => void;
  toEdge: (top: boolean) => boolean;
  selectAll: () => void;
  editingCommand: (name: "undo" | "redo") => boolean;
  printable: () => Promise<HTMLElement>;
};

type MarkdownTabProps = {
  id: string;
  paneId: string;
  column: number;
  source: MarkdownSource;
  path: string | null;
  initialView?: MarkdownViewState;
  active: boolean;
  sidebarOpen: boolean;
  documentMap: boolean;
  compare: MarkdownCompareView | null;
  onSnapshot: (id: string, snapshot: MarkdownSnapshot) => void;
  onLoaded: (id: string) => void;
  onOpenUrl: (url: string) => void;
  onOpenFile: (document: string, href: string) => void;
};

export const MarkdownTab = forwardRef<MarkdownHandle, MarkdownTabProps>(function MarkdownTab(
  { id, paneId, column, source, path, initialView, active, sidebarOpen, documentMap, compare, onSnapshot, onLoaded, onOpenUrl, onOpenFile },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const editorHostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MarkdownEditor | null>(null);
  const editorLoading = useRef<Promise<MarkdownEditor> | null>(null);
  const textRef = useRef(source.text);
  const savedRef = useRef(source.text);
  const sourceRef = useRef(source);
  const pendingLine = useRef<number | null>(initialView?.line ?? null);
  const heldLine = useRef<number | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  const compareRef = useRef(compare);
  compareRef.current = compare;
  const loadImages = useLinkedImages(pathRef);
  const unmounted = useRef(false);
  const [modified, setModified] = useState(false);
  const [renderedText, setRenderedText] = useState(source.text);
  const [mode, setMode] = useState<MarkdownMode>(initialView?.mode ?? "rendered");
  const follow = useRenderFollow(documentMap && !!compare, () => setRenderedText(textRef.current));
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [zoom, setZoom] = useState(initialView?.zoom ?? 1);
  const zoomRef = useRef(zoom);
  const [topLine, setTopLine] = useState(initialView?.line ?? 0);

  const find = useMarkdownFind({
    container: containerRef,
    content: contentRef,
    editor: editorRef,
    mode: modeRef,
    text: textRef,
    onReveal: () => {
      heldLine.current = null;
    },
  });
  const refreshFind = useRef(find.refresh);
  refreshFind.current = find.refresh;

  const { html, current, headings, outline } = useRenderedMarkdown(renderedText);

  const renderedLine = useCallback(() => {
    const box = containerRef.current;
    const content = contentRef.current;
    return box && content ? renderedLineAtTop(box, content) : 0;
  }, []);

  const currentLine = useCallback(() => pendingLine.current ?? (modeRef.current === "source" ? (editorRef.current?.lineAtTop() ?? 0) : renderedLine()), [renderedLine]);

  const scrollRendered = useCallback((line: number) => {
    const box = containerRef.current;
    const content = contentRef.current;
    if (box && content) {
      box.scrollTop = renderedOffsetOf(box, content, line);
      heldLine.current = line;
    }
  }, []);

  const changeText = useCallback((text: string) => {
    textRef.current = text;
    setModified(text !== savedRef.current);
    if (modeRef.current === "source") {
      refreshFind.current();
    }
    follow();
  }, [follow]);

  const ensureEditor = useCallback(() => {
    if (editorRef.current) {
      return Promise.resolve(editorRef.current);
    }
    editorLoading.current ??= import("../lib/markdownEditor").then(({ createMarkdownEditor }) => {
      const editor = createMarkdownEditor(editorHostRef.current!, textRef.current, changeText);
      if (unmounted.current) {
        editor.destroy();
      } else {
        editorRef.current = editor;
      }
      return editor;
    });
    return editorLoading.current;
  }, [changeText]);

  useEffect(() => {
    onLoaded(id);
    if (initialView?.mode === "source") {
      ensureEditor().then((editor) => editor.scrollToLine(initialView.line));
    }
    return () => {
      unmounted.current = true;
      editorRef.current?.destroy();
    };
  }, []);

  useEffect(() => {
    if (source === sourceRef.current) {
      return;
    }
    sourceRef.current = source;
    const line = initialView?.line ?? currentLine();
    textRef.current = source.text;
    savedRef.current = source.text;
    setModified(false);
    editorRef.current?.setText(source.text);
    if (modeRef.current === "source") {
      editorRef.current?.scrollToLine(line);
    }
    pendingLine.current = line;
    setRenderedText(source.text);
  }, [source]);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || html === null) {
      return;
    }
    content.innerHTML = html;
    loadImages(content);
    if (pendingLine.current !== null) {
      scrollRendered(pendingLine.current);
      pendingLine.current = null;
    }
    refreshFind.current();
  }, [html, loadImages, scrollRendered]);

  useLayoutEffect(() => {
    if (current && pendingLine.current !== null) {
      scrollRendered(pendingLine.current);
      pendingLine.current = null;
    }
  }, [current, renderedText, scrollRendered]);

  useEffect(() => {
    const box = containerRef.current;
    const content = contentRef.current;
    if (!box || !content) {
      return;
    }
    const release = () => {
      heldLine.current = null;
    };
    const observer = new ResizeObserver(() => {
      if (heldLine.current !== null && modeRef.current === "rendered") {
        box.scrollTop = renderedOffsetOf(box, content, heldLine.current);
      }
    });
    observer.observe(content);
    box.addEventListener("wheel", release, { passive: true });
    box.addEventListener("pointerdown", release);
    box.addEventListener("keydown", release);
    return () => {
      observer.disconnect();
      box.removeEventListener("wheel", release);
      box.removeEventListener("pointerdown", release);
      box.removeEventListener("keydown", release);
    };
  }, []);

  useEffect(() => {
    if (!sidebarOpen) {
      return;
    }
    let frame = 0;
    const track = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTopLine(currentLine()));
    };
    track();
    const box = containerRef.current;
    const scroller = editorHostRef.current;
    box?.addEventListener("scroll", track, { passive: true });
    scroller?.addEventListener("scroll", track, { passive: true, capture: true });
    return () => {
      cancelAnimationFrame(frame);
      box?.removeEventListener("scroll", track);
      scroller?.removeEventListener("scroll", track, { capture: true });
    };
  }, [sidebarOpen, mode, currentLine]);

  const showSource = useCallback(
    (focus: boolean) => {
      if (modeRef.current === "source") {
        return ensureEditor();
      }
      const line = currentLine();
      heldLine.current = null;
      setMode("source");
      return ensureEditor().then((editor) => {
        editor.scrollToLine(line);
        editor.placeCursorAtLine(line);
        if (focus) {
          editor.focus();
        }
        refreshFind.current();
        return editor;
      });
    },
    [ensureEditor, currentLine],
  );

  const toggleSource = useCallback(() => {
    if (modeRef.current === "rendered") {
      void showSource(true);
      return;
    }
    compareRef.current?.onEnd();
    const line = editorRef.current?.lineAtTop() ?? 0;
    setMode("rendered");
    containerRef.current?.focus({ preventScroll: true });
    if (textRef.current !== renderedText) {
      pendingLine.current = line;
      setRenderedText(textRef.current);
    } else {
      scrollRendered(line);
    }
  }, [showSource, renderedText, scrollRendered]);

  useEffect(() => {
    refreshFind.current();
  }, [mode]);

  const changeZoom = useCallback(
    (step: -1 | 0 | 1) => {
      const next = nextZoom(zoomRef.current, step);
      if (next !== zoomRef.current) {
        pendingLine.current = currentLine();
        zoomRef.current = next;
        setZoom(next);
      }
    },
    [currentLine],
  );

  useLayoutEffect(() => {
    if (pendingLine.current === null) {
      return;
    }
    const line = pendingLine.current;
    pendingLine.current = null;
    if (modeRef.current === "source") {
      editorRef.current?.measure();
      editorRef.current?.scrollToLine(line);
    } else {
      scrollRendered(line);
    }
  }, [zoom, scrollRendered]);

  const mapView = useCallback((): ViewerScroll | null => {
    const box = containerRef.current;
    const content = contentRef.current;
    if (!box || !content) {
      return null;
    }
    if (modeRef.current === "rendered") {
      return { scrollTop: box.scrollTop, clientHeight: box.clientHeight, scrollHeight: box.scrollHeight };
    }
    const editor = editorRef.current;
    return editor ? sourceViewport(measureBlocks(box, content), editor.visibleLines(), box.scrollHeight) : null;
  }, []);

  const mapScrollTo = useCallback((scrollTop: number) => {
    const box = containerRef.current;
    const content = contentRef.current;
    if (!box || !content) {
      return;
    }
    if (modeRef.current === "rendered") {
      heldLine.current = null;
      box.scrollTop = scrollTop;
    } else {
      editorRef.current?.scrollToLine(sourceLineAt(measureBlocks(box, content), scrollTop));
    }
  }, []);

  const mapScrollBy = useCallback((delta: number) => {
    if (modeRef.current === "rendered") {
      heldLine.current = null;
      containerRef.current?.scrollBy({ top: delta });
    } else {
      editorRef.current?.scrollBy(delta);
    }
  }, []);

  const goToHeading = useCallback(
    (heading: Heading) => {
      if (modeRef.current === "source") {
        editorRef.current?.scrollToLine(heading.line);
        return;
      }
      const box = containerRef.current;
      const target = contentRef.current?.querySelector(anchorSelector(heading.id));
      if (box && target) {
        heldLine.current = null;
        box.scrollTop = offsetWithin(box, target) - 12;
      }
    },
    [],
  );

  const onContentClick = (event: React.MouseEvent) => {
    const link = (event.target as Element).closest("a, area");
    if (!link) {
      return;
    }
    event.preventDefault();
    const target = classifyHref(link.getAttribute("href"));
    if (target.kind === "external") {
      onOpenUrl(target.url);
    } else if (target.kind === "file" && path) {
      onOpenFile(path, target.path);
    } else if (target.kind === "anchor") {
      const box = containerRef.current;
      const element = contentRef.current?.querySelector(anchorSelector(target.id));
      if (box && element) {
        heldLine.current = null;
        box.scrollTop = offsetWithin(box, element) - 12;
      }
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      text: () => textRef.current,
      markSaved: (text) => {
        savedRef.current = text;
        setModified(textRef.current !== text);
      },
      modified: () => textRef.current !== savedRef.current,
      viewState: () => ({ mode: modeRef.current, line: currentLine(), zoom }),
      openFind: find.openFind,
      closeFind: find.closeFind,
      findAgain: find.findAgain,
      toggleSource,
      showSource,
      zoom: changeZoom,
      toEdge: (top) => {
        if (modeRef.current === "source") {
          editorRef.current?.toEdge(top);
          return true;
        }
        const box = containerRef.current;
        if (box) {
          heldLine.current = null;
          box.scrollTop = top ? 0 : box.scrollHeight;
        }
        return true;
      },
      selectAll: () => {
        if (modeRef.current === "source") {
          editorRef.current?.selectAll();
        } else {
          selectContents(contentRef.current);
        }
      },
      editingCommand: (name) => {
        const editor = editorRef.current;
        if (modeRef.current !== "source" || !editor || (!editor.hasFocus() && isTypingTarget(document.activeElement))) {
          return false;
        }
        (name === "undo" ? editor.undo : editor.redo)();
        return true;
      },
      printable: () =>
        modeRef.current === "rendered" && contentRef.current ? printCopy(contentRef.current, loadImages) : printableArticle(renderMarkdown(textRef.current).html, loadImages),
    }),
    [changeZoom, currentLine, find.closeFind, find.findAgain, find.openFind, loadImages, showSource, toggleSource, zoom],
  );

  useEffect(() => {
    onSnapshot(id, { loaded: true, modified, findOpen: find.findOpen, mode });
  }, [id, modified, find.findOpen, mode, onSnapshot]);

  const currentHeading = sidebarOpen ? headingAt(headings, topLine + 0.5) : null;
  const findNode = (nodes: HeadingNode[]): HeadingNode | null => {
    for (const node of nodes) {
      if (node.id === currentHeading?.id) {
        return node;
      }
      const inner = findNode(node.items);
      if (inner) {
        return inner;
      }
    }
    return null;
  };

  return (
    <div
      className={`document-tab markdown-tab${active ? "" : " inactive"}`}
      inert={!active}
      data-pane-id={paneId}
      data-tab-id={id}
      style={{ gridColumn: column, ["--md-zoom" as string]: zoom }}
    >
      {sidebarOpen && (
        <SidebarShell>
          <div className="sidebar-tabs" role="tablist">
            <button type="button" role="tab" aria-selected>
              Outline
            </button>
          </div>
          <div className="sidebar-content">
            {outline.length ? (
              <OutlineTree nodes={outline} current={findNode(outline)} onActivate={goToHeading} />
            ) : (
              <p className="sidebar-empty">This document has no headings.</p>
            )}
          </div>
        </SidebarShell>
      )}
      <main className={`viewer-area markdown-area${compare ? " comparing" : ""}`}>
        {compare && <CompareBar view={compare} />}
        <PluginBars tabId={id} />
        {find.findOpen && (
          <FindBar status={find.status} focusToken={find.focusToken} seed={find.seed} onFind={find.find} onClose={find.closeFind} />
        )}
        <div ref={editorHostRef} className={`markdown-source${mode === "source" ? "" : " hidden-mode"}`} inert={mode !== "source"} />
        <div
          ref={containerRef}
          className={`viewer-container markdown-rendered${mode === "rendered" ? "" : " hidden-mode"}`}
          tabIndex={-1}
          inert={mode !== "rendered"}
        >
          {html === null && <div className="tab-loading">Rendering {source.name}…</div>}
          <article ref={contentRef} className="markdown-body" onClick={onContentClick} onAuxClick={(event) => (event.target as Element).closest("a, area") && event.preventDefault()} />
        </div>
      </main>
      {documentMap && (
        <MarkdownMap
          content={contentRef}
          container={containerRef}
          editorHost={editorHostRef}
          mode={mode}
          view={mapView}
          scrollTo={mapScrollTo}
          scrollBy={mapScrollBy}
          changes={compare?.changes ?? null}
        />
      )}
    </div>
  );
});
