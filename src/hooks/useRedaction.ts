import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { quadsBox } from "../lib/markup";
import { selectedTextQuads } from "../lib/markupSelection";
import { pageGlyphs } from "../lib/pageGlyphs";
import { pageLabelOf } from "../lib/pageLabels";
import { showError } from "../lib/platform";
import { findToRedact } from "../lib/redactFind";
import { contains } from "../lib/redactGeometry";
import { fittedToScan, type FoundBox } from "../lib/redactInk";
import { attachRedactLayer, type PendingMark } from "../lib/redactLayer";
import type { RedactLook, RedactMark } from "../lib/redactPlan";
import { askForPicture } from "../lib/redactPrompts";
import { runRedaction } from "../lib/redactRun";
import { glyphBoxesIn, redactPatterns, type RedactQuery } from "../lib/redactSearch";
import { redactSummary, type RedactSummary } from "../lib/redactSummary";
import type { PageEditsApi } from "./usePageEdits";
import type { PdfViewerApi } from "./usePdfViewer";

export type RedactionEdits = Pick<PageEditsApi, "capture" | "replaceCaptured" | "settled">;

const LOOK_KEY = "clumsy.redactLook";
const SIGNATURE_ACTION = "Redacting this PDF";
const CHANGED = "The document changed while it was being redacted, so nothing was changed. Try again.";

const readLook = (): RedactLook => (localStorage.getItem(LOOK_KEY) === "blur" ? "blur" : "black");

const describe = (query: RedactQuery) => (query.kind === "text" ? `"${query.text.trim()}"` : redactPatterns.find(({ id }) => id === query.pattern)!.label.replace(/^[EPC]/, (first) => first.toLowerCase()));

export function useRedaction(viewer: PdfViewerApi, tabId: string, edits: RedactionEdits) {
  const { pdfDocument, containerRef, pagesRotation } = viewer;
  const [open, setOpen] = useState(false);
  const [marks, setMarks] = useState<PendingMark[]>([]);
  const [look, setLook] = useState<RedactLook>(readLook);
  const [working, setWorking] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [summary, setSummary] = useState<RedactSummary | null>(null);
  const layer = useRef<ReturnType<typeof attachRedactLayer> | null>(null);
  const latest = useRef({ marks, pdfDocument });
  latest.current = { marks, pdfDocument };
  const [searchedScans, setSearchedScans] = useState(false);
  const [warned, setWarned] = useState(false);
  const search = useRef<AbortController | null>(null);
  const applying = useRef(false);

  const add = useCallback((found: RedactMark[]) => {
    const fresh: PendingMark[] = [];
    for (const { page, box } of found) {
      if (![...latest.current.marks, ...fresh].some((mark) => mark.page === page && contains(mark.box, box))) {
        fresh.push({ id: crypto.randomUUID(), page, box });
      }
    }
    setMarks((current) => [...current, ...fresh]);
    return fresh.length;
  }, []);

  const shownFor = useRef<PDFDocumentProxy | null>(null);
  useEffect(() => {
    if (shownFor.current && shownFor.current !== pdfDocument) {
      search.current?.abort();
      if (latest.current.marks.length && !applying.current) {
        setNotice("The document changed, so the boxes were cleared.");
      }
      setMarks([]);
      setSearchedScans(false);
      setWarned(false);
    }
    shownFor.current = pdfDocument;
  }, [pdfDocument]);

  useEffect(() => () => search.current?.abort(), []);

  const drawing = viewer.tool === "select" && !viewer.markupTool && !viewer.mark && !working;
  useEffect(() => {
    const container = containerRef.current;
    if (!open || !pdfDocument || !container) {
      return;
    }
    const attached = attachRedactLayer(container, pdfDocument, pagesRotation, {
      onDraw: (mark) => {
        setNotice("");
        add([mark]);
      },
      onRemove: (id) => setMarks((current) => current.filter((mark) => mark.id !== id)),
    });
    layer.current = attached;
    attached.show(latest.current.marks);
    return () => {
      layer.current = null;
      attached.detach();
    };
  }, [open, pdfDocument, pagesRotation, containerRef, add]);

  useEffect(() => layer.current?.show(marks), [marks]);
  useEffect(() => {
    containerRef.current?.classList.toggle("redact-drawing", open && drawing);
  }, [open, drawing, pdfDocument, containerRef]);

  const start = useCallback(() => {
    viewer.setTool("select");
    setNotice("");
    setOpen(true);
  }, [viewer]);

  const nameOf = (page: number) => pageLabelOf(viewer.pageLabels, page + 1);

  const redactSelection = async () => {
    const [doc, container] = [pdfDocument, containerRef.current];
    if (!doc || !container || working) {
      return;
    }
    const pages = [...container.querySelectorAll<HTMLElement>(".page:has(.textLayer)")].map((page) => Number(page.dataset.pageNumber) - 1);
    const viewports = new Map(await Promise.all(pages.map(async (page) => [page, await doc.getPage(page + 1).then((proxy) => proxy.getViewport({ scale: 1, rotation: proxy.rotate + pagesRotation }))] as const)));
    const selected = [...selectedTextQuads(container, (page) => viewports.get(page) ?? null)];
    document.getSelection()?.removeAllRanges();
    start();
    const found: RedactMark[] = [];
    for (const [page, quads] of selected) {
      const proxy = await doc.getPage(page + 1);
      const glyphs = await pageGlyphs(proxy);
      const chosen: FoundBox[] = [];
      for (let at = 0; at < quads.length; at += 8) {
        const [left, bottom, right, top] = quadsBox(quads.slice(at, at + 8));
        const box = { left, bottom, right, top };
        const exact = glyphBoxesIn(glyphs, box);
        chosen.push(...(exact.length ? exact : [{ box, scan: 0 }]));
      }
      found.push(...(await fittedToScan(proxy, chosen)).map((own) => ({ page, box: own })));
    }
    if (latest.current.pdfDocument === doc) {
      add(found);
      setNotice(found.length ? "" : "Select some text first, or drag a box over what should go.");
    }
  };

  const find = async (query: RedactQuery) => {
    const doc = pdfDocument;
    if (!doc || working) {
      return;
    }
    const stopping = new AbortController();
    search.current = stopping;
    setNotice("");
    try {
      const { marks: found, scans } = await findToRedact(doc, query, stopping.signal, (page) => setWorking(`Searching page ${page + 1} of ${doc.numPages}…`));
      if (!stopping.signal.aborted) {
        const added = add(found);
        setSearchedScans(scans);
        setNotice(added ? `Boxed ${added.toLocaleString("en-US")} for ${describe(query)}. Check them before you redact.` : found.length ? `Everything matching ${describe(query)} already has a box.` : `No ${query.kind === "text" ? "text matching " : ""}${describe(query)} found.${scans ? " Text inside a scan only counts after Recognize Text (OCR)." : ""}`);
      }
    } catch (error) {
      if (!stopping.signal.aborted) {
        setNotice(`Couldn't search this document. ${error instanceof Error ? error.message : ""}`);
      }
    } finally {
      setWorking(null);
    }
  };

  const apply = async () => {
    if (applying.current || !marks.length) {
      return;
    }
    applying.current = true;
    setWorking("Redacting…");
    setNotice("");
    try {
      const doc = pdfDocument;
      await edits.settled(tabId);
      const captured = await edits.capture(tabId);
      if (!captured || latest.current.pdfDocument !== doc) {
        throw new Error(CHANGED);
      }
      const outcome = await runRedaction({
        bytes: captured.version.bytes,
        password: captured.version.protection?.password,
        marks: marks.map(({ page, box }) => ({ page, box })),
        look,
        askPicture: (pages) => askForPicture(pages, nameOf),
      });
      if (!outcome) {
        return;
      }
      if (latest.current.pdfDocument !== doc) {
        throw new Error(CHANGED);
      }
      if (await edits.replaceCaptured(tabId, captured, outcome.bytes, SIGNATURE_ACTION, true)) {
        setMarks([]);
        setOpen(false);
        setSummary(redactSummary(outcome, nameOf, searchedScans));
      }
    } catch (error) {
      await showError(`Could not redact this PDF.\n\n${error instanceof Error ? error.message : String(error)}`);
    } finally {
      applying.current = false;
      setWorking(null);
    }
  };

  const pages = [...new Set(marks.map(({ page }) => page))].sort((one, other) => one - other);
  const step = (direction: 1 | -1) => {
    const current = viewer.pageNumber - 1;
    const next = direction > 0 ? (pages.find((page) => page > current) ?? pages[0]) : (pages.findLast((page) => page < current) ?? pages.at(-1));
    if (next !== undefined) {
      viewer.goToPage(next + 1);
    }
  };

  const actions = useRef({ start, redactSelection });
  actions.current = { start, redactSelection };
  const handle = useMemo(() => ({ start: () => actions.current.start(), redactSelection: () => actions.current.redactSelection(), pending: () => latest.current.marks.length }), []);

  return {
    handle,
    summary,
    closeSummary: () => setSummary(null),
    bar: open
      ? {
          look,
          count: marks.length,
          pages: pages.length,
          working,
          notice: notice || (drawing || working ? "" : "Pick the Select tool to draw boxes."),
          scanWarning: searchedScans && !warned,
          onDismissWarning: () => setWarned(true),
          onLook: (next: RedactLook) => {
            localStorage.setItem(LOOK_KEY, next);
            setLook(next);
          },
          onFind: find,
          onStop: () => search.current?.abort(),
          onStep: step,
          onClear: () => setMarks([]),
          onApply: apply,
          onClose: () => {
            search.current?.abort();
            setMarks([]);
            setOpen(false);
          },
        }
      : null,
  };
}

export type Redaction = ReturnType<typeof useRedaction>;
