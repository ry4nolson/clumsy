import { isStickyNote, noteFromAnnotation } from "./notes";
import { pageFromInput, pageLabelOf } from "./pageLabels";

export type Blank = "black" | "white";

export type Timer = { running: boolean; since: number | null; banked: number };

export type ShowState = {
  count: number;
  index: number;
  blank: Blank | null;
  overview: number | null;
  help: boolean;
  entry: string;
  timer: Timer;
  ended: boolean;
};

export type ShowKey = { key: string; shift?: boolean; meta?: boolean; ctrl?: boolean; alt?: boolean };

export type ShowAction =
  | { type: "next" }
  | { type: "previous" }
  | { type: "first" }
  | { type: "last" }
  | { type: "goTo"; index: number }
  | { type: "digit"; digit: string }
  | { type: "enter" }
  | { type: "erase" }
  | { type: "blank"; color: Blank }
  | { type: "unblank" }
  | { type: "overview" }
  | { type: "move"; by: number }
  | { type: "help" }
  | { type: "dismiss" }
  | { type: "timer"; change: "reset" | "pause" }
  | { type: "end" };

export const OVERVIEW_COLUMNS = 5;

const ENTRY_LIMIT = 5;

export const idleTimer: Timer = { running: false, since: null, banked: 0 };

export const startShow = (count: number, index: number): ShowState => ({
  count,
  index: clamp(index, count),
  blank: null,
  overview: null,
  help: false,
  entry: "",
  timer: idleTimer,
  ended: false,
});

function clamp(index: number, count: number) {
  return Math.min(Math.max(0, index), Math.max(0, count - 1));
}

const stepKeys: Record<string, ShowAction> = {
  ArrowRight: { type: "next" },
  ArrowDown: { type: "next" },
  " ": { type: "next" },
  PageDown: { type: "next" },
  n: { type: "next" },
  ArrowLeft: { type: "previous" },
  ArrowUp: { type: "previous" },
  PageUp: { type: "previous" },
  p: { type: "previous" },
  Home: { type: "first" },
  End: { type: "last" },
  b: { type: "blank", color: "black" },
  ".": { type: "blank", color: "black" },
  w: { type: "blank", color: "white" },
  ",": { type: "blank", color: "white" },
  g: { type: "overview" },
  t: { type: "timer", change: "reset" },
  "?": { type: "help" },
  F5: { type: "end" },
};

const overviewMoves: Record<string, number> = {
  ArrowRight: 1,
  ArrowLeft: -1,
  ArrowDown: OVERVIEW_COLUMNS,
  ArrowUp: -OVERVIEW_COLUMNS,
  Home: -Infinity,
  End: Infinity,
};

export function keyAction({ key, meta, ctrl, alt }: ShowKey, state: ShowState): ShowAction | null {
  if (meta || ctrl || alt || ["Shift", "Meta", "Control", "Alt", "CapsLock", "Fn"].includes(key)) {
    return null;
  }
  const name = key.length === 1 ? key.toLowerCase() : key;
  if (state.blank) {
    return { type: "unblank" };
  }
  if (state.help) {
    return { type: "dismiss" };
  }
  if (/^\d$/.test(name)) {
    return { type: "digit", digit: name };
  }
  if (name === "Enter") {
    return { type: "enter" };
  }
  if (name === "Escape") {
    return state.overview !== null || state.entry ? { type: "dismiss" } : { type: "end" };
  }
  if (name === "Backspace") {
    return state.entry ? { type: "erase" } : state.overview === null ? { type: "previous" } : null;
  }
  if (state.overview !== null) {
    if (name in overviewMoves) {
      return { type: "move", by: overviewMoves[name] };
    }
    return name === " " ? { type: "enter" } : name === "g" ? { type: "dismiss" } : name === "?" ? { type: "help" } : null;
  }
  return stepKeys[name] ?? null;
}

function withTimerStarted(timer: Timer, now: number): Timer {
  return timer.since === null && !timer.running && timer.banked === 0 ? { running: true, since: now, banked: 0 } : timer;
}

function shown(state: ShowState, index: number, now: number): ShowState {
  const target = clamp(index, state.count);
  return { ...state, index: target, blank: null, overview: null, entry: "", timer: target === state.index ? state.timer : withTimerStarted(state.timer, now) };
}

export function reduce(state: ShowState, action: ShowAction, now: number, labels: string[] | null = null): ShowState {
  switch (action.type) {
    case "next":
      return shown(state, state.index + 1, now);
    case "previous":
      return shown(state, state.index - 1, now);
    case "first":
      return shown(state, 0, now);
    case "last":
      return shown(state, state.count - 1, now);
    case "goTo":
      return shown(state, action.index, now);
    case "digit":
      return { ...state, entry: (state.entry + action.digit).slice(0, ENTRY_LIMIT) };
    case "erase":
      return { ...state, entry: state.entry.slice(0, -1) };
    case "enter": {
      if (state.entry) {
        const page = pageFromInput(state.entry, labels, state.count);
        return page ? shown(state, page - 1, now) : { ...state, entry: "" };
      }
      return state.overview !== null ? shown(state, state.overview, now) : shown(state, state.index + 1, now);
    }
    case "blank":
      return { ...state, blank: action.color, entry: "" };
    case "unblank":
      return { ...state, blank: null };
    case "overview":
      return { ...state, overview: state.overview === null ? state.index : null, entry: "" };
    case "move":
      return state.overview === null ? state : { ...state, overview: movedSelection(state.overview, action.by, state.count) };
    case "help":
      return { ...state, help: !state.help };
    case "dismiss":
      return state.help ? { ...state, help: false } : state.entry ? { ...state, entry: "" } : { ...state, overview: null };
    case "timer":
      return { ...state, timer: action.change === "reset" ? idleTimer : toggled(state.timer, now) };
    case "end":
      return { ...state, ended: true };
  }
}

function movedSelection(selected: number, by: number, count: number) {
  if (!Number.isFinite(by)) {
    return by < 0 ? 0 : count - 1;
  }
  const target = selected + by;
  return target < 0 || target >= count ? selected : target;
}

function toggled(timer: Timer, now: number): Timer {
  if (timer.running) {
    return { running: false, since: null, banked: timer.banked + (now - (timer.since ?? now)) };
  }
  return { running: true, since: now, banked: timer.banked };
}

export const elapsed = (timer: Timer, now: number) => timer.banked + (timer.running && timer.since !== null ? Math.max(0, now - timer.since) : 0);

export function clockText(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  return `${hours ? `${hours}:` : ""}${hours ? pad(Math.floor(seconds / 60) % 60) : Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
}

export type TimerTone = "plain" | "soon" | "over";

const SOON = 5 * 60 * 1000;

export function timerTone(ms: number, targetMinutes: number | null): TimerTone {
  if (!targetMinutes || targetMinutes <= 0) {
    return "plain";
  }
  const left = targetMinutes * 60 * 1000 - ms;
  return left <= 0 ? "over" : left <= SOON ? "soon" : "plain";
}

export function counterText(index: number, count: number, labels: string[] | null) {
  const position = `${index + 1} of ${count}`;
  const label = labels ? pageLabelOf(labels, index + 1) : "";
  return label && label !== String(index + 1) ? `${label} · ${position}` : position;
}

type NoteAnnotation = Parameters<typeof noteFromAnnotation>[0];

export function slideNotes(annotations: NoteAnnotation[]) {
  const notes = annotations.flatMap((annotation) => {
    const note = isStickyNote(annotation) ? noteFromAnnotation(annotation) : null;
    return note?.text.trim() ? [note] : [];
  });
  return notes.sort((a, b) => b.rect[3] - a.rect[3] || a.rect[0] - b.rect[0]).map((note) => note.text.trim());
}

export function notesByPage(annotations: NoteAnnotation[]) {
  const pages = new Map<number, NoteAnnotation[]>();
  for (const annotation of annotations) {
    const page = annotation.pageIndex ?? 0;
    pages.set(page, [...(pages.get(page) ?? []), annotation]);
  }
  return new Map([...pages].map(([page, list]) => [page, slideNotes(list)] as const).filter(([, notes]) => notes.length));
}

export type Display = { name: string | null; x: number; y: number; width: number; height: number; scale: number };

export type DisplayChoice = { audience: number; presenter: number | null };

export const displayId = (display: Display) => `${display.width}x${display.height}@${display.x},${display.y}`;

export const displaysKey = (displays: Display[]) => displays.map(displayId).sort().join("|");

export function chooseDisplays(displays: Display[], home: number, preferred: string | null = null): DisplayChoice {
  const here = home >= 0 && home < displays.length ? home : 0;
  const other = (taken: number) => displays.findIndex((_, index) => index !== taken);
  if (displays.length < 2) {
    return { audience: here, presenter: null };
  }
  const wanted = preferred === null ? -1 : displays.findIndex((display) => displayId(display) === preferred);
  if (wanted < 0) {
    return { audience: other(here), presenter: here };
  }
  return { audience: wanted, presenter: wanted === here ? other(wanted) : here };
}

export const displayIndex = (displays: Display[], current: Pick<Display, "x" | "y"> | null) =>
  current ? displays.findIndex((display) => display.x === current.x && display.y === current.y) : -1;

export type SlideLink = { rect: [number, number, number, number]; url?: string; dest?: unknown; action?: string };

export function linkAt(links: SlideLink[], point: { x: number; y: number } | null) {
  if (!point) {
    return null;
  }
  return links.findLast(({ rect: [left, top, right, bottom] }) => point.x >= left && point.x <= right && point.y >= top && point.y <= bottom) ?? null;
}

export const keyList: Array<[string, string]> = [
  ["→  ↓  Space  Page Down  Return  N  click", "Next slide"],
  ["←  ↑  Page Up  Backspace  P", "Previous slide"],
  ["Home  End", "First and last slide"],
  ["A number, then Return", "Go to that slide"],
  ["B  .", "Black screen"],
  ["W  ,", "White screen"],
  ["G", "Overview"],
  ["T", "Reset the timer"],
  ["?", "This list"],
  ["Esc", "End the show"],
];

const linkSteps: Record<string, ShowAction> = { NextPage: { type: "next" }, PrevPage: { type: "previous" }, FirstPage: { type: "first" }, LastPage: { type: "last" } };

export const linkStep = (action: string | undefined): ShowAction | null => (action && linkSteps[action]) || null;
