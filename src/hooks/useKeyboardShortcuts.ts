import { useEffect, useRef } from "react";
import { hasCaret, holdsText } from "../lib/caret";
import { comboFromEvent, isTypingTarget, resolveCommand, type CommandId } from "../lib/commands";

function cancelOpenDialog(target: EventTarget | null) {
  const open = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
  const dialog = (target instanceof Element && target.closest<HTMLDialogElement>("dialog[open]")) || open[open.length - 1];
  if (!dialog) {
    return false;
  }
  if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) {
    dialog.close();
  }
  return true;
}

export function useKeyboardShortcuts(isMac: boolean, onCommand: (id: CommandId) => void, onEscape: (typing: boolean) => void, onSelectAll: () => void) {
  const handlers = useRef({ onCommand, onEscape, onSelectAll });
  handlers.current = { onCommand, onEscape, onSelectAll };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) {
        return;
      }
      const typing = isTypingTarget(event.target);
      const sheetOpen = !!document.querySelector("dialog[open]");
      const id = resolveCommand(event, isMac, typing || sheetOpen, event.target instanceof Element && hasCaret(event.target));
      if (!id || id === "undo" || id === "redo") {
        return;
      }
      if (id === "escape") {
        if (cancelOpenDialog(event.target)) {
          event.preventDefault();
        } else {
          handlers.current.onEscape(typing);
        }
        return;
      }
      event.preventDefault();
      handlers.current.onCommand(id);
    };
    const onEditingKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) {
        return;
      }
      const sheetOpen = !!document.querySelector("dialog[open]");
      if (comboFromEvent(event, isMac) === "mod+a" && !holdsText(event.target)) {
        event.preventDefault();
        if (!sheetOpen) {
          handlers.current.onSelectAll();
        }
        return;
      }
      if (sheetOpen || isTypingTarget(event.target)) {
        return;
      }
      const id = resolveCommand(event, isMac, false);
      if (id === "undo" || id === "redo") {
        event.preventDefault();
        event.stopImmediatePropagation();
        handlers.current.onCommand(id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    if (!isMac) {
      window.addEventListener("keydown", onEditingKey, true);
    }
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onEditingKey, true);
    };
  }, [isMac]);
}
