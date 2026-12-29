import { describe, expect, it } from "vitest";
import { MARKUP_KEY_PREFIX } from "../src/lib/markup";
import { trackModified, type CommandHost, type ModifiedStorage } from "../src/lib/modifiedState";
import { NOTE_KEY_PREFIX } from "../src/lib/notes";

type Command = Parameters<CommandHost["addCommands"]>[0];

function fakeStorage() {
  const entries = new Map<string, unknown>();
  let modified = false;
  const storage: ModifiedStorage = {
    onSetModified: null,
    onResetModified: null,
    [Symbol.iterator]: () => entries[Symbol.iterator](),
    has: (key) => entries.has(key),
    getRawValue: (key) => entries.get(key),
    setValue(key, value) {
      entries.set(key, value);
      if (!modified) {
        modified = true;
        storage.onSetModified?.();
      }
    },
    remove(key) {
      entries.delete(key);
      if (!entries.size) {
        storage.resetModified();
      }
    },
    resetModified() {
      if (modified) {
        modified = false;
        storage.onResetModified?.();
      }
    },
  };
  return storage;
}

function tracked() {
  const storage = fakeStorage();
  const state = { modified: false };
  const tracker = trackModified(storage, (modified) => (state.modified = modified));
  const stack: Command[] = [];
  const host = { addCommands: (command: Command) => void stack.push(command), cleanUndoStack: () => undefined };
  tracker.watchCommands(host);
  return { storage, state, tracker, host, stack, markSaved: () => tracker.markSaved(tracker.snapshot()) };
}

describe("trackModified", () => {
  it("reads as modified after a change and clean after a save", () => {
    const { storage, state, markSaved } = tracked();
    storage.setValue(`${NOTE_KEY_PREFIX}a`, {});
    expect(state.modified).toBe(true);
    markSaved();
    expect(state.modified).toBe(false);
  });

  it("goes back to clean when an unsaved entry is undone", () => {
    const { storage, state } = tracked();
    storage.setValue(`${MARKUP_KEY_PREFIX}a`, {});
    storage.remove(`${MARKUP_KEY_PREFIX}a`);
    expect(state.modified).toBe(false);
  });

  it("reads as modified when a saved note or markup is removed", () => {
    for (const key of [`${NOTE_KEY_PREFIX}a`, `${MARKUP_KEY_PREFIX}a`]) {
      const { storage, state, markSaved } = tracked();
      storage.setValue(key, {});
      markSaved();
      storage.remove(key);
      expect(state.modified).toBe(true);
    }
  });

  it("stays modified when a later unsaved change is undone after a saved entry was removed", () => {
    const { storage, state, markSaved } = tracked();
    storage.setValue(`${NOTE_KEY_PREFIX}a`, {});
    markSaved();
    storage.remove(`${NOTE_KEY_PREFIX}a`);
    storage.setValue(`${NOTE_KEY_PREFIX}b`, {});
    storage.remove(`${NOTE_KEY_PREFIX}b`);
    expect(state.modified).toBe(true);
    markSaved();
    expect(state.modified).toBe(false);
  });

  it("ignores entries Clumsy doesn't own", () => {
    const { storage, state, markSaved } = tracked();
    storage.setValue("pdfjs_internal_editor_1", {});
    markSaved();
    storage.remove("pdfjs_internal_editor_1");
    expect(state.modified).toBe(false);
  });

  it("stays modified when something changed after the bytes were captured", () => {
    const { storage, state, tracker } = tracked();
    storage.setValue(`${MARKUP_KEY_PREFIX}a`, {});
    const mark = tracker.snapshot();
    storage.setValue(`${MARKUP_KEY_PREFIX}b`, {});
    tracker.markSaved(mark);
    expect(state.modified).toBe(true);
    tracker.markSaved(tracker.snapshot());
    expect(state.modified).toBe(false);
  });

  it("notices a change to a value that is already stored while a save runs", () => {
    const { storage, state, tracker } = tracked();
    storage.setValue("12R", { value: "a" });
    const mark = tracker.snapshot();
    storage.setValue("12R", { value: "b" });
    tracker.markSaved(mark);
    expect(state.modified).toBe(true);
  });

  it("notices editor changes that never reach storage", () => {
    const { storage, state, host, stack, markSaved } = tracked();
    storage.setValue("pdfjs_internal_editor_1", {});
    markSaved();
    host.addCommands({ cmd: () => undefined, undo: () => undefined });
    expect(state.modified).toBe(true);
    stack[0].undo();
    expect(state.modified).toBe(false);
    stack[0].cmd();
    expect(state.modified).toBe(true);
  });

  it("reads as modified when a saved editor's creation is undone", () => {
    const { state, host, stack, markSaved } = tracked();
    host.addCommands({ cmd: () => undefined, undo: () => undefined });
    markSaved();
    expect(state.modified).toBe(false);
    stack[0].undo();
    expect(state.modified).toBe(true);
  });

  it("undoes a run of coalesced commands in one step", () => {
    const { state, host, stack, markSaved } = tracked();
    markSaved();
    const nudge = { cmd: () => undefined, undo: () => undefined, type: "nudge", overwriteIfSameType: true, keepUndo: true };
    host.addCommands(nudge);
    host.addCommands(nudge);
    stack[1].undo();
    expect(state.modified).toBe(false);
  });

  it("forgets drawing steps pdf.js drops from the undo stack", () => {
    const { state, host, stack, markSaved } = tracked();
    markSaved();
    host.addCommands({ cmd: () => undefined, undo: () => undefined, type: 7 });
    host.addCommands({ cmd: () => undefined, undo: () => undefined, type: 7 });
    (host.cleanUndoStack as (type: unknown) => void)(7);
    host.addCommands({ cmd: () => undefined, undo: () => undefined });
    stack[2].undo();
    expect(state.modified).toBe(false);
  });
});
