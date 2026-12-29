import type { EventBus, PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import { mayBeMarkup, movedMarkup, withPreset, type Markup, type MarkupPreset, type ShapeKind, type TextMarkupKind } from "./markup";
import { defaultFormat, fullSize, inPageUnits, type MeasureKind } from "./measure";
import { toolSettings } from "./measureMarkup";
import { createFillTool, forgetInk } from "./fillTool";
import { createMeasureTool } from "./measureTool";
import { draftFor, drawable, insidePage, resizedMarkup, withVertexToggled } from "./markupDraft";
import { createMarkupActions, shiftEntries } from "./markupActions";
import { enclosed } from "./markupArrange";
import { attachMarkupKeys } from "./markupKeys";
import { clampShift, outerRect, type Handle, type Point } from "./markupShapes";
import { localPoint, reachDrag, type ActiveDrag, type Drag, type MarkupPageView } from "./markupDrag";
import type { MarkupHooks } from "./markupHooks";
import { createMarkupStore } from "./markupStore";
import { createScaleQuestion } from "./scaleQuestion";
import { REACH, hitWidth, markupUnder, slopOf, touchReach } from "./markupTouch";
import { isImageStamp, markupDrawing, markupHitTarget, markupSvgLayer, marquee, matrixAttribute, orderedRuns, selectionOverlay, svg } from "./markupSvg";
import { pdfDate } from "./notes";

export type MarkupTool =
  | { kind: "shape"; shape: ShapeKind; preset?: MarkupPreset }
  | { kind: "stamp"; stamp: string; preset?: MarkupPreset }
  | { kind: "text"; text: TextMarkupKind; preset?: MarkupPreset }
  | { kind: "measure"; measure: MeasureKind; fill?: boolean; preset?: MarkupPreset }
  | { kind: "pick"; preset?: undefined }
  | null;

const RENDERED = 3;

const now = () => pdfDate(new Date());

export function attachMarkup(viewer: PDFViewer, eventBus: EventBus, hooks: MarkupHooks) {
  const container = viewer.container as HTMLDivElement;
  let tool: MarkupTool = null;
  let interactive = false;
  let selection: string[] = [];
  let drag: ActiveDrag | null = null;

  const pageView = (pageIndex: number) => viewer.getPageView(pageIndex) as unknown as MarkupPageView | undefined;
  const store = createMarkupStore(viewer, {
    addCommands: hooks.addCommands,
    readFile: hooks.readFile,
    readScales: hooks.readScales,
    loaded: () => {
      paintAll();
      hooks.listed();
    },
    changed: (pageIndexes) => {
      pageIndexes.forEach(paint);
      hooks.listed();
      selection = selection.filter((id) => store.find(id));
      publishSelection();
    },
  });
  const { find: findMarkup, writable, change } = store;
  const drawing = () => tool?.kind === "shape" || tool?.kind === "stamp" || tool?.kind === "measure";
  const surfaced = () => drawing() || tool?.kind === "pick";

  const selectedMarkups = () => selection.map(findMarkup).filter((markup): markup is Markup => !!markup);
  const publishSelection = () => hooks.selected(findMarkup(selection[selection.length - 1] ?? null), selection.length);

  const style = () => tool?.preset?.style ?? hooks.style();
  const named = (markup: Markup) => withPreset(markup, tool?.preset);

  const setSelection = (ids: string[]) => {
    if (ids.length === selection.length && ids.every((id, index) => id === selection[index])) {
      return;
    }
    const pages = new Set([...selection, ...ids].map((id) => findMarkup(id)?.pageIndex));
    selection = ids;
    pages.forEach((pageIndex) => pageIndex !== undefined && paint(pageIndex));
    publishSelection();
  };

  const select = (id: string | null) => setSelection(id ? [id] : []);

  const toggle = (id: string) => {
    const pageIndex = findMarkup(id)?.pageIndex;
    const kept = selection.filter((other) => other !== id && findMarkup(other)?.pageIndex === pageIndex);
    setSelection(selection.includes(id) ? kept : [...kept, id]);
  };

  const finishMeasure = (built: Markup) => {
    const created = named(built);
    change(created, created);
    select(created.id);
  };

  const measureSettings = (pageIndex: number) => {
    const settings = store.scaleOf(pageIndex) ?? { scale: inPageUnits(fullSize, store.unitOf(pageIndex)), format: defaultFormat };
    return tool?.kind === "measure" ? toolSettings(settings, tool.measure, tool.preset, hooks.volume) : settings;
  };

  const measure = createMeasureTool({
    view: pageView,
    point: (pageIndex, clientX, clientY) => {
      const view = pageView(pageIndex);
      return view?.div ? localPoint(view, clientX, clientY) : null;
    },
    repaint: (pageIndex) => paint(pageIndex),
    finish: (built) => finishMeasure(built),
    style,
    settings: (pageIndex) => measureSettings(pageIndex),
  });

  const fillRoom = createFillTool({
    page: (pageIndex) => pageView(pageIndex)?.pdfPage,
    layers: () => viewer.optionalContentConfigPromise,
    current: () => tool,
    style,
    settings: (pageIndex) => measureSettings(pageIndex),
    finish: (built) => finishMeasure(built),
    notify: hooks.notify,
    busy: (on) => container.classList.toggle("markup-filling", on),
  });

  const scaleQuestion = createScaleQuestion({
    store,
    container,
    measuring: () => tool?.kind === "measure" && tool.measure !== "measure-angle",
    currentPage: () => viewer.currentPageNumber - 1,
    ask: hooks.askScale,
    cancel: measure.cancel,
  });

  const reset = () => {
    forgetInk();
    measure.cancel();
    store.reset();
    if (tool?.kind === "measure") {
      store.loadScales();
    }
    selection = [];
    drag = null;
    hooks.selected(null, 0);
    hooks.listed();
  };

  const resetIfNew = () => {
    if (store.isStale()) {
      reset();
    }
  };

  const draftMarkup = (current: Extract<Drag, { mode: "draw" }>): Markup | null => {
    const view = pageView(current.pageIndex);
    const draft = view?.pdfPage ? draftFor(tool, { ...current, rotation: view.pdfPage.rotate }, style(), hooks.stampDate) : null;
    return draft && named(draft);
  };

  const previewsOf = (pageIndex: number): Markup[] => {
    const building = measure.preview(pageIndex);
    if (building) {
      return [named(building)];
    }
    if (!drag || drag.pageIndex !== pageIndex) {
      return [];
    }
    if (drag.mode === "move") {
      const { delta } = drag;
      return drag.moved ? selectedMarkups().map((markup) => movedMarkup(markup, delta[0], delta[1], now())) : [];
    }
    const preview = drag.mode === "resize" ? drag.preview : drag.moved || (tool?.kind === "stamp" && !drag.over) ? draftMarkup(drag) : null;
    return preview ? [preview] : [];
  };

  const paint = (pageIndex: number) => {
    const view = pageView(pageIndex);
    container.classList.toggle("markup-building", measure.building());
    if (!view?.div) {
      return;
    }
    const previews = previewsOf(pageIndex);
    const previewed = new Set(previews);
    const markups = [...new Map([...store.onPage(pageIndex), ...previews].map((markup) => [markup.id, markup])).values()];
    let layer = view.div.querySelector<SVGSVGElement>(":scope > svg.markup-layer");
    if (!layer && !markups.length && !surfaced()) {
      return;
    }
    layer ??= markupSvgLayer(onPointerDown, onPointerMove, onPointerUp);
    if (!layer.isConnected) {
      view.div.append(layer);
    }
    const { viewport } = view;
    layer.setAttribute("viewBox", `0 0 ${viewport.width} ${viewport.height}`);
    layer.dataset.page = String(pageIndex);
    const drawn = store.drawn();
    const entries = markups.map((markup) => {
      const group = svg("g", { class: "markup", "data-markup": markup.id });
      const draws = markup.fresh || drawn.has(markup.id) || previewed.has(markup);
      if (draws) {
        group.append(markupDrawing(markup));
      }
      group.append(markupHitTarget(markup, hitWidth(markup) / viewport.scale));
      return { image: draws && isImageStamp(markup), group };
    });
    const band = drag?.mode === "draw" && drag.pageIndex === pageIndex && drag.moved && tool?.kind === "pick" ? drag : null;
    const outlined = new Set([...selection, ...(band ? enclosed(markups, band.start, band.end) : []).map((markup) => markup.id)]);
    const selected = markups.filter((markup) => outlined.has(markup.id));
    layer.replaceChildren(svg("rect", { class: "markup-surface", width: viewport.width, height: viewport.height }), ...orderedRuns(entries, matrixAttribute(viewport.transform)), ...selected.map((markup) => selectionOverlay(markup, viewport, selected.length === 1 && !band)), ...selected.flatMap((markup) => (band ? null : touchReach(markup, viewport, selected.length === 1)) ?? []), ...(band ? [marquee(viewport, band.start, band.end)] : []));
  };

  const paintAll = () => {
    for (let index = 0; index < viewer.pagesCount; index++) {
      const view = pageView(index);
      if (view?.div?.querySelector(":scope > svg.markup-layer") || (view?.renderingState === RENDERED && (store.hasFileMarkup(index) || surfaced()))) {
        paint(index);
      }
    }
  };

  const startDrag = (event: PointerEvent, layer: SVGSVGElement, next: Drag) => {
    event.preventDefault();
    event.stopPropagation();
    layer.setPointerCapture(event.pointerId);
    container.focus({ preventScroll: true });
    drag = { ...next, layer };
  };

  const placeMeasure = (pageIndex: number, event: PointerEvent, moved: boolean, layer: SVGSVGElement) => {
    const view = pageView(pageIndex);
    select(null);
    if (tool?.kind === "measure" && !tool.fill) {
      measure.pointerDown(event, pageIndex, true, layer);
    } else if (view && !moved) {
      void fillRoom(pageIndex, localPoint(view, event.clientX, event.clientY));
    }
  };

  function onPointerDown(this: SVGSVGElement, event: PointerEvent) {
    const pageIndex = Number(this.dataset.page);
    const view = pageView(pageIndex);
    const target = event.target as Element;
    if (drag && !drag.layer.isConnected) {
      drag = null;
    }
    const touch = event.pointerType === "touch";
    if (touch && (!event.isPrimary || (drag && event.pointerId !== drag.pointerId))) {
      const pages = new Set([pageIndex, drag?.pageIndex ?? pageIndex]);
      drag = null;
      measure.abandon();
      return pages.forEach(paint);
    }
    if (drag || event.button !== 0 || !view || !writable()) {
      return;
    }
    if (tool?.kind === "measure" && !measure.building() && scaleQuestion.blocks(pageIndex)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!touch && tool?.kind === "measure" && tool.fill && target.classList.contains("markup-surface")) {
      event.preventDefault();
      event.stopPropagation();
      container.focus({ preventScroll: true });
      void fillRoom(pageIndex, localPoint(view, event.clientX, event.clientY));
      return;
    }
    if (!touch && measure.pointerDown(event, pageIndex, target.classList.contains("markup-surface"), this)) {
      event.preventDefault();
      event.stopPropagation();
      container.focus({ preventScroll: true });
      return;
    }
    const point = localPoint(view, event.clientX, event.clientY);
    const reached = measure.building() ? null : findMarkup(target.closest<SVGElement>(`.${REACH}`)?.dataset.markup ?? null);
    if (reached) {
      startDrag(event, this, reachDrag(reached, view.viewport, { pageIndex, pointerId: event.pointerId, id: reached.id, start: point, moved: false }, selection.length === 1));
      return paint(pageIndex);
    }
    const handle = target.closest<SVGElement>(".markup-handle")?.dataset.handle as Handle | undefined;
    const id = target.closest<SVGElement>(".markup")?.dataset.markup;
    if (touch && (id || surfaced())) {
      startDrag(event, this, { mode: "draw", pageIndex, pointerId: event.pointerId, start: point, end: point, shift: false, moved: false, down: event, over: id ?? null });
      measure.pointerMove(event);
      return paint(pageIndex);
    }
    const single = selection.length === 1 ? selection[0] : null;
    const selected = event.altKey && (handle || id === single) ? findMarkup(single) : null;
    const toggled = selected && withVertexToggled(selected, handle, point, selected.width / 2 + 6 / view.viewport.scale);
    if (selected && toggled) {
      event.preventDefault();
      event.stopPropagation();
      change(selected, toggled);
    } else if (handle && single) {
      startDrag(event, this, { mode: "resize", pageIndex, pointerId: event.pointerId, id: single, handle, preview: null, start: point, grip: null, moved: false });
    } else if (id && (event.shiftKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      container.focus({ preventScroll: true });
      toggle(id);
    } else if (id) {
      if (!selection.includes(id)) {
        select(id);
      }
      startDrag(event, this, { mode: "move", pageIndex, pointerId: event.pointerId, id, start: point, delta: [0, 0], moved: false, reached: false });
    } else if (surfaced() && target.classList.contains("markup-surface")) {
      if (tool?.kind !== "pick" || !event.shiftKey) {
        select(null);
      }
      startDrag(event, this, { mode: "draw", pageIndex, pointerId: event.pointerId, start: point, end: point, shift: event.shiftKey, moved: false, down: event, over: null });
      paint(pageIndex);
    }
  }

  function onPointerMove(this: SVGSVGElement, event: PointerEvent) {
    if (measure.pointerMove(event)) {
      return;
    }
    const view = drag && pageView(drag.pageIndex);
    if (!drag || !view?.pdfPage || event.pointerId !== drag.pointerId) {
      return;
    }
    const point = localPoint(view, event.clientX, event.clientY);
    const moved = (from: Point) => {
      const [ax, ay] = view.viewport.convertToViewportPoint(from[0], from[1]);
      const [bx, by] = view.viewport.convertToViewportPoint(point[0], point[1]);
      return Math.hypot(bx - ax, by - ay) >= slopOf(event, tool?.kind === "stamp" && drag?.mode === "draw");
    };
    if (drag.mode === "draw") {
      drag = { ...drag, end: insidePage(point, view.pdfPage.view), shift: event.shiftKey, moved: drag.moved || moved(drag.start) };
      if (event.pointerType === "touch" && drag.moved && tool?.kind === "measure" && tool.measure === "measure-length") {
        measure.pointerDown(drag.down, drag.pageIndex, true, this);
        measure.pointerMove(event);
        return;
      }
    } else if (drag.mode === "move") {
      const bounds = view.pdfPage.view;
      const delta = selectedMarkups().reduce<Point>((shift, markup) => clampShift(outerRect(markup), shift[0], shift[1], bounds), [point[0] - drag.start[0], point[1] - drag.start[1]]);
      drag = { ...drag, delta, moved: drag.moved || moved(drag.start) };
    } else {
      const markup = findMarkup(drag.id);
      const [gx, gy] = drag.grip ?? [0, 0];
      const resizing = !drag.grip || drag.moved || moved(drag.start);
      drag = { ...drag, moved: resizing, preview: resizing ? markup && resizedMarkup(markup, drag.handle, insidePage([point[0] + gx, point[1] + gy], view.pdfPage.view), event.shiftKey) : null };
    }
    paint(drag.pageIndex);
  }

  function onPointerUp(this: SVGSVGElement, event: PointerEvent) {
    if (event.type === "pointercancel") {
      measure.abandon();
    }
    if (measure.pointerUp(event)) {
      drag = null;
      return;
    }
    const ended = drag;
    if (!ended || event.pointerId !== ended.pointerId) {
      return;
    }
    drag = null;
    const finished = event.type === "pointerup";
    if (finished && event.pointerType === "touch" && tool?.kind === "measure" && (ended.mode === "draw" || !ended.moved)) {
      placeMeasure(ended.pageIndex, event, ended.moved, this);
    } else if (ended.mode === "draw") {
      if (finished && ended.over && !ended.moved) {
        select(ended.over);
      }
      if (finished && ended.moved && tool?.kind === "pick") {
        const caught = enclosed(store.onPage(ended.pageIndex), ended.start, ended.end).map((markup) => markup.id);
        setSelection([...selection.filter((id) => !caught.includes(id) && findMarkup(id)?.pageIndex === ended.pageIndex), ...caught]);
      }
      const created = finished && !(ended.over && !ended.moved) ? draftMarkup(ended) : null;
      if (created && (ended.moved || created.kind === "stamp") && drawable(created)) {
        change(created, created);
        select(created.id);
        if (event.pointerType === "touch") {
          container.dispatchEvent(new Event("clumsy-markup-placed"));
        }
      }
    } else if (ended.mode === "move") {
      if (finished && ended.moved) {
        store.commit(shiftEntries(selectedMarkups(), () => ended.delta));
      } else if (finished) {
        select(ended.reached ? markupUnder(this, event.clientX, event.clientY) : ended.id);
      }
    } else if (finished && ended.preview) {
      const markup = findMarkup(ended.id);
      if (markup) {
        change(markup, ended.preview);
      }
    }
    paint(ended.pageIndex);
  }

  const onContainerPointerDown = (event: PointerEvent) => {
    const target = event.target as Element;
    if (selection.length && !(tool?.kind === "pick" && event.shiftKey) && !target.closest?.(`.markup-layer .markup, .markup-handle, .${REACH}`)) {
      select(null);
    }
  };

  const actions = createMarkupActions({
    store,
    container,
    pageView,
    selected: selectedMarkups,
    select,
    style: hooks.style,
    textPreset: (kind) => (tool?.kind === "text" && tool.text === kind ? tool.preset : undefined),
  });

  const onContainerPointerUp = (event: PointerEvent) => {
    if (tool?.kind === "text" && event.button === 0) {
      const kind = tool.text;
      setTimeout(() => actions.applyText(kind));
    }
  };

  const onRendered = ({ source, isDetailView }: { source: MarkupPageView & { id: number }; isDetailView?: boolean }) => {
    if (isDetailView) {
      return;
    }
    resetIfNew();
    const pageIndex = source.id - 1;
    paint(pageIndex);
    if (!store.loaded()) {
      source.pdfPage
        ?.getAnnotations()
        .then((annotations) => {
          if ((annotations as Array<{ annotationType: number }>).some(mayBeMarkup)) {
            store.loadFile();
          }
        })
        .catch(() => undefined);
    }
  };

  const updateClasses = () => {
    container.classList.toggle("markup-select", (interactive && !tool) || surfaced());
    container.classList.toggle("markup-drawing", surfaced());
  };

  eventBus.on("pagesinit", resetIfNew);
  eventBus.on("pagerendered", onRendered);
  eventBus.on("scalechanging", paintAll);
  eventBus.on("rotationchanging", paintAll);
  const imageMode = new MutationObserver(() => store.syncHidden() && paintAll());
  const app = container.closest(".app");
  if (app) {
    imageMode.observe(app, { attributes: true, attributeFilter: ["class"] });
  }

  const detachKeys = attachMarkupKeys({
    container,
    building: measure.building,
    buildKey: measure.key,
    selected: selectedMarkups,
    deselect: () => select(null),
    pageView,
    commit: store.commit,
    removed: hooks.removed,
  });
  container.addEventListener("pointerdown", onContainerPointerDown, true);
  container.addEventListener("pointerup", onContainerPointerUp);

  return {
    setTool(next: MarkupTool) {
      if (next?.kind === "text") {
        select(null);
      }
      tool = next;
      measure.setKind(next?.kind === "measure" && !next.fill ? next.measure : null);
      if (next?.kind === "measure") {
        scaleQuestion.check();
      }
      updateClasses();
      paintAll();
      hooks.listed();
    },
    ...actions,
    setInteractive(on: boolean) {
      interactive = on;
      if (!on && !tool) {
        select(null);
      }
      updateClasses();
    },
    dispose() {
      forgetInk();
      eventBus.off("pagesinit", resetIfNew);
      eventBus.off("pagerendered", onRendered);
      eventBus.off("scalechanging", paintAll);
      eventBus.off("rotationchanging", paintAll);
      detachKeys();
      imageMode.disconnect();
      container.removeEventListener("pointerdown", onContainerPointerDown, true);
      container.removeEventListener("pointerup", onContainerPointerUp);
      container.classList.remove("markup-select", "markup-drawing");
    },
  };
}

export type MarkupLayer = ReturnType<typeof attachMarkup>;
