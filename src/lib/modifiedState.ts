import { MARKUP_KEY_PREFIX } from "./markup";
import { NOTE_KEY_PREFIX } from "./notes";

export type ModifiedStorage = Iterable<[string, unknown]> & {
  has(key: string): boolean;
  getRawValue(key: string): unknown;
  setValue(key: string, value: object): void;
  remove(key: string): void;
  resetModified(): void;
  onSetModified: (() => void) | null;
  onResetModified: (() => void) | null;
};

type Command = { cmd: () => void; undo: () => void; type?: unknown; overwriteIfSameType?: boolean; keepUndo?: boolean };

type Reached = { type?: unknown; before: Reached | null };

export type CommandHost = { addCommands(command: Command): void; cleanUndoStack?(type: unknown): void };

export type SaveMark = { revision: number; command: Reached; keys: string[] };

const owned = (key: string) => key.startsWith(NOTE_KEY_PREFIX) || key.startsWith(MARKUP_KEY_PREFIX);

export function trackModified(storage: ModifiedStorage, setModified: (modified: boolean) => void) {
  let saved: string[] = [];
  let stored = false;
  let revision = 0;
  let command: Reached = { before: null };
  let savedCommand = command;
  const setValue = storage.setValue.bind(storage);
  const remove = storage.remove.bind(storage);
  const publish = () => setModified(stored || command !== savedCommand || saved.some((key) => !storage.has(key)));
  const mark = () => {
    stored = true;
    publish();
  };
  const reach = (next: Reached) => {
    command = next;
    revision += 1;
    publish();
  };

  Object.assign(storage, {
    onSetModified: mark,
    onResetModified: () => {
      stored = false;
      publish();
    },
    setValue: (key: string, value: object) => {
      const before = storage.getRawValue(key) as Record<string, unknown> | undefined;
      if (storage.onSetModified === mark && (!before || Object.entries(value).some(([name, entry]) => before[name] !== entry))) {
        revision += 1;
      }
      setValue(key, value);
    },
    remove: (key: string) => {
      revision += 1;
      remove(key);
      publish();
    },
  });

  return {
    watchCommands(host: CommandHost) {
      const addCommands = host.addCommands.bind(host);
      host.addCommands = (params) => {
        const replaces = params.overwriteIfSameType && params.keepUndo && params.type !== undefined && command.type === params.type;
        const before = replaces && command.before ? command.before : command;
        const own: Reached = { type: params.type, before };
        addCommands({
          ...params,
          cmd: () => {
            params.cmd();
            reach(own);
          },
          undo: () => {
            params.undo();
            reach(before);
          },
        });
        reach(own);
      };
      const clean = host.cleanUndoStack?.bind(host);
      if (clean) {
        host.cleanUndoStack = (type) => {
          clean(type);
          while (command.type === type && command.before) {
            command = command.before;
          }
          publish();
        };
      }
    },
    touch() {
      revision += 1;
      mark();
    },
    revision: () => revision,
    snapshot: (): SaveMark => ({ revision, command, keys: [...storage].map(([key]) => key).filter(owned) }),
    markSaved(at: SaveMark) {
      saved = at.keys;
      savedCommand = at.command;
      stored = at.revision !== revision;
      if (!stored) {
        storage.resetModified();
      }
      publish();
    },
  };
}

export type ModifiedTracker = ReturnType<typeof trackModified>;

export function createSaveMarks() {
  const marks = new WeakMap<Uint8Array, { tracker: ModifiedTracker; mark: SaveMark }>();
  return {
    record(saved: Uint8Array, tracker: ModifiedTracker | null, mark: SaveMark | undefined) {
      if (tracker && mark) {
        marks.set(saved, { tracker, mark });
      }
    },
    markSaved(saved: Uint8Array, tracker: ModifiedTracker | null) {
      const at = marks.get(saved);
      if (at && at.tracker === tracker) {
        tracker.markSaved(at.mark);
      }
    },
    changedSince(saved: Uint8Array, tracker: () => ModifiedTracker | null, commitEdits: () => void) {
      const at = marks.get(saved);
      if (!at) {
        return false;
      }
      commitEdits();
      return at.tracker !== tracker() || at.tracker.revision() !== at.mark.revision;
    },
  };
}
