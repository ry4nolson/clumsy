import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/pdfjs", () => ({ claimStamps: () => undefined }));

import type { UndoableCommand } from "../src/lib/commentManager";
import { MARKUP_KEY_PREFIX, movedMarkup, newMarkup, removedMarkup, type Markup } from "../src/lib/markup";
import { createMarkupStore } from "../src/lib/markupStore";

const DATE = "D:20261229000000Z";
const style = { color: [1, 0, 0], fill: false, width: 1, opacity: 1 } as Parameters<typeof newMarkup>[1];

const square = (id: string, pageIndex: number, fresh = false): Markup => ({ ...newMarkup({ id, pageIndex, kind: "rectangle", box: [10, 10, 20, 20] }, style, DATE), fresh });

function storage() {
  const entries = new Map<string, unknown>();
  return {
    setValue: (key: string, value: unknown) => void entries.set(key, value),
    remove: (key: string) => void entries.delete(key),
    getRawValue: (key: string) => entries.get(key),
    [Symbol.iterator]: () => entries[Symbol.iterator](),
  };
}

async function setup(file: Markup[]) {
  const annotationStorage = storage();
  const viewer = { pdfDocument: { annotationStorage }, container: { closest: () => null }, getPageView: () => undefined, update: () => undefined };
  const commands: UndoableCommand[] = [];
  const changed = vi.fn();
  const store = createMarkupStore(viewer as unknown as Parameters<typeof createMarkupStore>[0], {
    addCommands: (command) => {
      commands.push(command);
      command.cmd();
    },
    readFile: async () => ({ markup: file, subjects: {} }),
    readScales: async () => [],
    loaded: () => undefined,
    changed,
  });
  store.reset();
  await store.loadFile();
  return { store, commands, changed, annotationStorage };
}

describe("createMarkupStore", () => {
  it("changes many markups as one step and reports each page once", async () => {
    const file = [0, 0, 0, 1, 1].map((page, index) => square(`${index}R`, page));
    const { store, commands, changed } = await setup(file);

    store.commit(file.map((markup) => ({ id: markup.id, pageIndex: markup.pageIndex, after: movedMarkup(markup, 5, 0, DATE) })));
    expect(changed.mock.calls).toEqual([[[0, 1]]]);
    expect(store.onPage(0).map((markup) => markup.box[0])).toEqual([15, 15, 15]);
    expect(store.find("4R")?.box[0]).toBe(15);

    commands[0].undo();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(store.onPage(1).map((markup) => markup.box[0])).toEqual([10, 10]);
    expect(store.edited().size).toBe(0);
  });

  it("sees additions, deletions, and undo right away", async () => {
    const file = [square("1R", 0), square("2R", 0)];
    const { store, commands, annotationStorage } = await setup(file);
    const added = square("markup-a", 0, true);

    store.change(added, added);
    store.change(file[0], removedMarkup(file[0], DATE));
    expect(store.onPage(0).map((markup) => markup.id)).toEqual(["2R", "markup-a"]);
    expect(store.find("1R")).toBeNull();
    expect([...annotationStorage].map(([key]) => key)).toEqual([`${MARKUP_KEY_PREFIX}markup-a`, `${MARKUP_KEY_PREFIX}1R`]);

    [...commands].reverse().forEach((command) => command.undo());
    expect(store.onPage(0).map((markup) => markup.id)).toEqual(["1R", "2R"]);
    expect([...annotationStorage]).toEqual([]);
  });

  it("forgets the last document's markup on reset", async () => {
    const { store } = await setup([square("1R", 0)]);
    expect(store.find("1R")).not.toBeNull();
    store.reset();
    expect(store.find("1R")).toBeNull();
    expect(store.onPage(0)).toEqual([]);
  });
});
