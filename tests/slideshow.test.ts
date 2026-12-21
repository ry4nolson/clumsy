import { describe, expect, it } from "vitest";
import {
  chooseDisplays,
  clockText,
  counterText,
  displayId,
  displayIndex,
  displaysKey,
  elapsed,
  keyAction,
  linkAt,
  linkStep,
  notesByPage,
  reduce,
  slideNotes,
  startShow,
  timerTone,
  type Display,
  type ShowAction,
  type ShowState,
} from "../src/lib/slideshow";

const press = (state: ShowState, key: string, now = 1000, labels: string[] | null = null) => {
  const action = keyAction({ key }, state);
  return action ? reduce(state, action, now, labels) : state;
};

const typed = (state: ShowState, keys: string[], labels: string[] | null = null) => keys.reduce((current, key) => press(current, key, 1000, labels), state);

describe("keys", () => {
  const show = startShow(10, 4);

  it("maps every clicker and keyboard key for next and previous", () => {
    for (const key of ["ArrowRight", "ArrowDown", " ", "PageDown", "Enter", "n", "N"]) {
      expect(press(show, key).index, key).toBe(5);
    }
    for (const key of ["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p", "P"]) {
      expect(press(show, key).index, key).toBe(3);
    }
  });

  it("goes to the first and last slide and stops at the ends", () => {
    expect(press(show, "Home").index).toBe(0);
    expect(press(show, "End").index).toBe(9);
    expect(press(startShow(10, 9), "ArrowRight").index).toBe(9);
    expect(press(startShow(10, 0), "ArrowLeft").index).toBe(0);
  });

  it("blanks on B, period, W, and comma, and any key brings the slide back without moving", () => {
    expect(press(show, "b").blank).toBe("black");
    expect(press(show, ".").blank).toBe("black");
    expect(press(show, "w").blank).toBe("white");
    expect(press(show, ",").blank).toBe("white");
    for (const key of ["ArrowRight", "Escape", "b", "5", "PageDown"]) {
      const back = press(press(show, "b"), key);
      expect([back.blank, back.index, back.ended, back.entry], key).toEqual([null, 4, false, ""]);
    }
  });

  it("ends on Escape in one press and on a clicker's F5", () => {
    expect(press(show, "Escape").ended).toBe(true);
    expect(press(show, "F5").ended).toBe(true);
  });

  it("leaves modified keys and bare modifiers alone", () => {
    expect(keyAction({ key: "q", meta: true }, show)).toBeNull();
    expect(keyAction({ key: "w", ctrl: true }, show)).toBeNull();
    expect(keyAction({ key: "ArrowRight", alt: true }, show)).toBeNull();
    expect(keyAction({ key: "Shift", shift: true }, show)).toBeNull();
    expect(keyAction({ key: "x" }, show)).toBeNull();
  });

  it("shows and hides the key list, and any key closes it first", () => {
    const help = press(show, "?");
    expect(help.help).toBe(true);
    expect(press(help, "ArrowRight")).toMatchObject({ help: false, index: 4 });
    expect(press(help, "Escape")).toMatchObject({ help: false, ended: false });
  });
});

describe("going to a number", () => {
  const show = startShow(30, 0);

  it("collects digits and jumps on Return", () => {
    const typing = typed(show, ["1", "2"]);
    expect(typing).toMatchObject({ entry: "12", index: 0 });
    expect(press(typing, "Enter")).toMatchObject({ entry: "", index: 11 });
  });

  it("prefers a page label over a page number", () => {
    const labels = ["i", "ii", "iii", ...Array.from({ length: 27 }, (_, index) => String(index + 1))];
    expect(typed(show, ["2", "Enter"], labels).index).toBe(4);
    expect(typed(show, ["3", "0", "Enter"], labels).index).toBe(29);
  });

  it("edits with Backspace, clears on Escape, and stops at the last slide for a number past the end", () => {
    expect(typed(show, ["1", "2", "Backspace"])).toMatchObject({ entry: "1", index: 0 });
    expect(typed(show, ["1", "Escape"])).toMatchObject({ entry: "", ended: false });
    expect(typed(startShow(30, 3), ["9", "9", "Enter"])).toMatchObject({ entry: "", index: 29 });
    expect(typed(startShow(30, 3), ["0", "Enter"])).toMatchObject({ entry: "", index: 0 });
    expect(typed(show, ["1", "2", "3", "4", "5", "6", "7"]).entry).toBe("12345");
  });
});

describe("overview", () => {
  const open = press(startShow(12, 6), "g");

  it("opens on the current slide and moves by arrows without leaving the grid", () => {
    expect(open.overview).toBe(6);
    expect(press(open, "ArrowRight").overview).toBe(7);
    expect(press(open, "ArrowLeft").overview).toBe(5);
    expect(press(open, "ArrowDown").overview).toBe(11);
    expect(press(open, "ArrowUp").overview).toBe(1);
    expect(press(press(open, "ArrowDown"), "ArrowDown").overview).toBe(11);
    expect(press(open, "Home").overview).toBe(0);
    expect(press(open, "End").overview).toBe(11);
    expect(press(open, "ArrowRight").index).toBe(6);
  });

  it("jumps on Return or Space and closes on Escape or G without ending the show", () => {
    expect(press(press(open, "ArrowRight"), "Enter")).toMatchObject({ index: 7, overview: null });
    expect(press(press(open, "ArrowLeft"), " ")).toMatchObject({ index: 5, overview: null });
    expect(press(open, "Escape")).toMatchObject({ overview: null, ended: false, index: 6 });
    expect(press(open, "g")).toMatchObject({ overview: null, index: 6 });
    expect(typed(open, ["3", "Enter"])).toMatchObject({ index: 2, overview: null });
  });
});

describe("timer", () => {
  it("starts on the first advance, not when the show opens", () => {
    const show = startShow(5, 0);
    expect(elapsed(show.timer, 50_000)).toBe(0);
    const advanced = reduce(show, { type: "next" }, 60_000);
    expect(elapsed(advanced.timer, 75_000)).toBe(15_000);
    expect(elapsed(reduce(advanced, { type: "next" }, 70_000).timer, 75_000)).toBe(15_000);
  });

  it("doesn't start on a key that doesn't move", () => {
    expect(reduce(startShow(5, 0), { type: "previous" }, 1000).timer.running).toBe(false);
    expect(reduce(startShow(5, 0), { type: "blank", color: "black" }, 1000).timer.running).toBe(false);
  });

  it("brings the slide back when a button moves to another slide", () => {
    const blanked = reduce(startShow(5, 1), { type: "blank", color: "white" }, 0);
    expect(reduce(blanked, { type: "next" }, 0)).toMatchObject({ blank: null, index: 2 });
    expect(reduce(blanked, { type: "previous" }, 0)).toMatchObject({ blank: null, index: 0 });
    expect(reduce(blanked, { type: "goTo", index: 4 }, 0)).toMatchObject({ blank: null, index: 4 });
  });

  it("pauses, resumes, and resets", () => {
    const running = reduce(startShow(5, 0), { type: "next" }, 0);
    const paused = reduce(running, { type: "timer", change: "pause" }, 10_000);
    expect(elapsed(paused.timer, 99_000)).toBe(10_000);
    const resumed = reduce(paused, { type: "timer", change: "pause" }, 100_000);
    expect(elapsed(resumed.timer, 105_000)).toBe(15_000);
    const reset = reduce(resumed, { type: "timer", change: "reset" }, 106_000);
    expect(elapsed(reset.timer, 200_000)).toBe(0);
    expect(elapsed(reduce(reset, { type: "next" }, 300_000).timer, 301_000)).toBe(1000);
    expect(press(running, "t").timer.running).toBe(false);
  });

  it("formats time and warns near the target", () => {
    expect(clockText(0)).toBe("0:00");
    expect(clockText(65_000)).toBe("1:05");
    expect(clockText(3_725_000)).toBe("1:02:05");
    expect(timerTone(60_000, null)).toBe("plain");
    expect(timerTone(14 * 60_000, 20)).toBe("plain");
    expect(timerTone(15 * 60_000, 20)).toBe("soon");
    expect(timerTone(20 * 60_000, 20)).toBe("over");
  });
});

describe("counter", () => {
  it("counts slides and shows a page label when it differs", () => {
    expect(counterText(11, 30, null)).toBe("12 of 30");
    expect(counterText(1, 3, ["i", "ii", "1"])).toBe("ii · 2 of 3");
    expect(counterText(0, 3, ["1", "2", "3"])).toBe("1 of 3");
  });
});

describe("notes", () => {
  const note = (id: string, text: string, rect: number[], extra: object = {}) => ({ annotationType: 1, id, rect, contentsObj: { str: text }, ...extra });

  it("takes only sticky notes, top to bottom then left to right", () => {
    const annotations = [
      note("low", "Third", [50, 100, 70, 120]),
      note("top-right", "Second", [300, 700, 320, 720]),
      note("top-left", "First", [50, 700, 70, 720]),
      { ...note("highlight", "A highlight's comment", [0, 0, 1, 1]), annotationType: 9 },
      note("reply", "A reply", [0, 0, 1, 1], { inReplyTo: "low" }),
      note("hidden", "Hidden", [0, 0, 1, 1], { hidden: true }),
      note("empty", "   ", [0, 0, 1, 1]),
    ];
    expect(slideNotes(annotations)).toEqual(["First", "Second", "Third"]);
  });

  it("groups notes by page and leaves out pages without any", () => {
    const pages = notesByPage([note("a", "One", [0, 0, 1, 1], { pageIndex: 2 }), note("b", "Two", [0, 50, 1, 51], { pageIndex: 2 }), note("c", "", [0, 0, 1, 1], { pageIndex: 4 })]);
    expect([...pages]).toEqual([[2, ["Two", "One"]]]);
  });
});

describe("displays", () => {
  const display = (name: string, x: number): Display => ({ name, x, y: 0, width: 1920, height: 1080, scale: 1 });
  const laptop = display("laptop", 0);
  const projector = display("projector", 1920);
  const third = display("third", 3840);

  it("uses the only display for the slides, with no presenter view", () => {
    expect(chooseDisplays([laptop], 0)).toEqual({ audience: 0, presenter: null });
    expect(chooseDisplays([laptop], 0, displayId(projector))).toEqual({ audience: 0, presenter: null });
  });

  it("puts slides on the display the document window isn't on", () => {
    expect(chooseDisplays([laptop, projector], 0)).toEqual({ audience: 1, presenter: 0 });
    expect(chooseDisplays([laptop, projector], 1)).toEqual({ audience: 0, presenter: 1 });
  });

  it("puts slides on the remembered display, moving the presenter view off it when needed", () => {
    expect(chooseDisplays([laptop, projector], 0, displayId(laptop))).toEqual({ audience: 0, presenter: 1 });
    expect(chooseDisplays([laptop, projector], 1, displayId(laptop))).toEqual({ audience: 0, presenter: 1 });
    expect(chooseDisplays([laptop, projector, third], 0, displayId(third))).toEqual({ audience: 2, presenter: 0 });
    expect(chooseDisplays([laptop, projector], 0, displayId(third))).toEqual({ audience: 1, presenter: 0 });
  });

  it("picks the first other display of three and falls back when the window's display is unknown", () => {
    expect(chooseDisplays([laptop, projector, third], 1)).toEqual({ audience: 0, presenter: 1 });
    expect(chooseDisplays([laptop, projector, third], 0)).toEqual({ audience: 1, presenter: 0 });
    expect(chooseDisplays([laptop, projector], -1)).toEqual({ audience: 1, presenter: 0 });
  });

  it("names a set of displays the same in any order and finds the window's display", () => {
    expect(displaysKey([laptop, projector])).toBe(displaysKey([projector, laptop]));
    expect(displaysKey([laptop, projector])).not.toBe(displaysKey([laptop, third]));
    expect(displayIndex([laptop, projector], { x: 1920, y: 0 })).toBe(1);
    expect(displayIndex([laptop, projector], null)).toBe(-1);
  });
});

describe("links", () => {
  it("finds the topmost link under a point in slide coordinates", () => {
    const links = [
      { rect: [0.1, 0.1, 0.5, 0.5] as [number, number, number, number], dest: "intro" },
      { rect: [0.4, 0.4, 0.9, 0.9] as [number, number, number, number], url: "https://example.com/" },
    ];
    expect(linkAt(links, { x: 0.2, y: 0.2 })?.dest).toBe("intro");
    expect(linkAt(links, { x: 0.45, y: 0.45 })?.url).toBe("https://example.com/");
    expect(linkAt(links, { x: 0.95, y: 0.95 })).toBeNull();
    expect(linkAt(links, null)).toBeNull();
  });

  it("turns a page-step link into the matching step", () => {
    expect(linkStep("NextPage")).toEqual({ type: "next" });
    expect(linkStep("LastPage")).toEqual({ type: "last" });
    expect(linkStep("Print")).toBeNull();
    expect(linkStep(undefined)).toBeNull();
  });
});

describe("actions from the audience window", () => {
  it("applies a goTo and clamps it", () => {
    const actions: ShowAction[] = [{ type: "goTo", index: 99 }];
    expect(actions.reduce((state, action) => reduce(state, action, 0), startShow(4, 0)).index).toBe(3);
  });
});
