import { AnnotationEditorType } from "pdfjs-dist";

const EDITOR_ID = /^pdfjs_internal_editor_\d+$/;

export const TAP_EDIT = "tapEdit";

export function editorUnder(layer: Element, elements: Element[]) {
  return elements.some((element) => layer.contains(element) && EDITOR_ID.test(element.id));
}

export function attachTapToEdit(container: HTMLElement, signal: AbortSignal) {
  container.addEventListener(
    "click",
    (event) => {
      const page = (event.target as Element | null)?.closest?.(".page");
      const layer = page?.querySelector(".annotationEditorLayer.nonEditing");
      const textLayer = page?.querySelector(".textLayer");
      if ((event as PointerEvent).pointerType !== "touch" || !layer || !textLayer) {
        return;
      }
      layer.classList.add("getElements");
      const found = editorUnder(layer, document.elementsFromPoint(event.clientX, event.clientY));
      layer.classList.remove("getElements");
      if (!found) {
        return;
      }
      container.dataset[TAP_EDIT] = "true";
      const press = { clientX: event.clientX, clientY: event.clientY, pointerType: "mouse", bubbles: false };
      textLayer.dispatchEvent(new PointerEvent("pointerdown", press));
      textLayer.dispatchEvent(new PointerEvent("pointerdown", press));
    },
    { signal },
  );
}

const FREE_SLOP = 10;

export function attachTouchMarking(container: HTMLElement, mode: () => number, signal: AbortSignal) {
  const options = { capture: true, signal };
  let press: { id: number; x: number; y: number; held: boolean } | null = null;

  const highlighting = (event: PointerEvent) => event.pointerType === "touch" && mode() === AnnotationEditorType.HIGHLIGHT;

  container.addEventListener(
    "pointerdown",
    (event) => {
      if (!highlighting(event)) {
        press = null;
      } else if (event.isPrimary) {
        press = { id: event.pointerId, x: event.clientX, y: event.clientY, held: true };
      } else {
        event.stopPropagation();
        if (press) {
          window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: press.id, pointerType: "touch" }));
          press = null;
        }
      }
    },
    options,
  );
  container.addEventListener(
    "pointermove",
    (event) => {
      if (!press?.held || event.pointerId !== press.id) {
        return;
      }
      press.held = Math.hypot(event.clientX - press.x, event.clientY - press.y) < FREE_SLOP;
      if (press.held) {
        event.stopPropagation();
      }
    },
    options,
  );
  container.addEventListener(
    "pointercancel",
    (event) => {
      const layer = event.target as Element;
      if (event.pointerType !== "touch" || mode() !== AnnotationEditorType.FREETEXT || !layer.classList.contains("annotationEditorLayer")) {
        return;
      }
      event.stopPropagation();
      layer.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: false }));
    },
    options,
  );
}

export function pressKey(container: HTMLElement, key: "Enter" | "Backspace" | "Escape") {
  const focused = document.activeElement;
  const target = focused && container.contains(focused) ? focused : container;
  if (target === container) {
    container.focus({ preventScroll: true });
  }
  target.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
}
