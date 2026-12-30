const caretTypes = new Set(["text", "search", "url", "tel", "password"]);

export function hasCaret(target: Element | null) {
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && caretTypes.has(target.type)) ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function holdsText(target: EventTarget | null) {
  return target instanceof Element && (hasCaret(target) || target.matches("input[type=number], input[type=date], input[type=email], input[type=time]"));
}

export function moveCaretToEdge(target: Element | null, toStart: boolean) {
  if (target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && caretTypes.has(target.type))) {
    const position = toStart ? 0 : target.value.length;
    target.setSelectionRange(position, position);
    return;
  }
  if (target instanceof HTMLElement && target.isContentEditable) {
    window.getSelection()?.modify("move", toStart ? "backward" : "forward", "documentboundary");
  }
}

export function selectContents(element: Element | null | undefined) {
  if (element) {
    window.getSelection()?.selectAllChildren(element);
  }
}
