import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { hasOverlayTitlebar } from "../lib/platform";
import { usePersistentState } from "../lib/preferences";
import { AArrowDown, AArrowUp, ArrowLeftRight, ChevronLeft, ChevronRight, Keyboard, LayoutGrid, RotateCcw, X } from "lucide-react";
import { clockText, counterText, elapsed, timerTone, type Blank, type ShowAction, type ShowState } from "../lib/slideshow";
import { SlideCanvas } from "./SlideCanvas";
import { SlideOverview } from "./SlideOverview";
import { SlideshowKeys } from "./SlideshowKeys";

export type PresenterViewProps = {
  doc: PDFDocumentProxy;
  state: ShowState;
  labels: string[] | null;
  notes: Map<number, string[]>;
  canSwap: boolean;
  covering: boolean;
  onAction: (action: ShowAction) => void;
  onSwap: () => void;
  onEnd: () => void;
};

const NOTE_SIZES = [14, 16, 18, 21, 24, 28, 32, 38];
const ICON = 17;

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

const wallClock = (now: number) => new Date(now).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export function PresenterView({ doc, state, labels, notes, canSwap, covering, onAction, onSwap, onEnd }: PresenterViewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const now = useNow();
  const [noteSize, setNoteSize] = usePersistentState("clumsy.slideshowNotesSize", 18);
  const [target, setTarget] = useState("");
  const sizeStep = Math.max(0, NOTE_SIZES.indexOf(noteSize));
  const targetMinutes = Number(target) > 0 ? Number(target) : null;
  const time = elapsed(state.timer, now);
  const slideNotes = notes.get(state.index) ?? [];
  const next = state.index + 1 < state.count ? state.index + 1 : null;
  const paused = !state.timer.running && state.timer.banked > 0;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      element.showModal();
      element.focus();
    }
    return () => element?.close();
  }, []);

  const press = (action: ShowAction) => (event: React.MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.blur();
    onAction(action);
  };
  const blankButton = (color: Blank, label: string) => (
    <button type="button" className="presenter-button" aria-pressed={state.blank === color} title={`${label} screen (${color === "black" ? "B" : "W"})`} onClick={press(state.blank === color ? { type: "unblank" } : { type: "blank", color })}>
      <span className={`presenter-swatch ${color}`} />
      {label}
    </button>
  );

  return (
    <dialog ref={dialog} tabIndex={-1} className={`presenter-view${hasOverlayTitlebar && !covering ? " titlebar-inset" : ""}`} onCancel={(event) => event.preventDefault()}>
      <header className="presenter-bar" data-tauri-drag-region>
        <div className="presenter-timer" data-tauri-drag-region>
          <button type="button" className={`presenter-elapsed ${timerTone(time, targetMinutes)}`} title={state.timer.running ? "Pause the timer" : "Start the timer"} onClick={press({ type: "timer", change: "pause" })}>
            {clockText(time)}
          </button>
          {paused && <span className="presenter-paused">Paused</span>}
          <button type="button" className="icon-button" title="Reset the timer (T)" aria-label="Reset the timer" onClick={press({ type: "timer", change: "reset" })}>
            <RotateCcw size={ICON} />
          </button>
          <label className="presenter-target">
            Target
            <input inputMode="numeric" aria-label="Target length in minutes" placeholder="min" value={target} onChange={(event) => setTarget(event.target.value.replace(/\D/g, "").slice(0, 3))} />
          </label>
        </div>
        <div className="presenter-status" data-tauri-drag-region>
          <span className="presenter-counter">{counterText(state.index, state.count, labels)}</span>
          <span className="presenter-clock">{wallClock(now)}</span>
        </div>
      </header>

      <main className="presenter-main">
        <section className="presenter-current">
          <SlideCanvas doc={doc} index={state.index} />
          {state.blank && <div className="presenter-banner">The audience sees a {state.blank} screen. Press any key to bring the slide back.</div>}
        </section>
        <aside className="presenter-side">
          <div className="presenter-next">
            <h3>Next</h3>
            {next === null ? <div className="presenter-end">End of show</div> : <SlideCanvas doc={doc} index={next} />}
          </div>
          <div className="presenter-notes">
            <div className="presenter-notes-head">
              <h3>Notes</h3>
              <button type="button" className="icon-button" title="Smaller notes" aria-label="Smaller notes" disabled={sizeStep === 0} onClick={() => setNoteSize(NOTE_SIZES[sizeStep - 1])}>
                <AArrowDown size={ICON} />
              </button>
              <button type="button" className="icon-button" title="Larger notes" aria-label="Larger notes" disabled={sizeStep === NOTE_SIZES.length - 1} onClick={() => setNoteSize(NOTE_SIZES[sizeStep + 1])}>
                <AArrowUp size={ICON} />
              </button>
            </div>
            <div className="presenter-notes-text" style={{ fontSize: noteSize }}>
              {slideNotes.length ? slideNotes.map((note, index) => <p key={index}>{note}</p>) : <p className="presenter-no-notes">No notes on this slide. Sticky notes on a page show here.</p>}
            </div>
          </div>
        </aside>
        {state.overview !== null && <SlideOverview doc={doc} count={state.count} current={state.index} selected={state.overview} labels={labels} onPick={(index) => onAction({ type: "goTo", index })} />}
        {state.help && <SlideshowKeys />}
        {state.entry && <div className="slideshow-entry">Go to {state.entry}</div>}
      </main>

      <footer className="presenter-controls">
        <button type="button" className="presenter-button" disabled={state.index === 0} title="Previous slide (←)" onClick={press({ type: "previous" })}>
          <ChevronLeft size={ICON} />
          Previous
        </button>
        <button type="button" className="presenter-button primary" disabled={next === null} title="Next slide (→)" onClick={press({ type: "next" })}>
          Next
          <ChevronRight size={ICON} />
        </button>
        <span className="presenter-divider" />
        {blankButton("black", "Black")}
        {blankButton("white", "White")}
        <span className="presenter-divider" />
        <button type="button" className="presenter-button" aria-pressed={state.overview !== null} title="Every slide (G)" onClick={press({ type: "overview" })}>
          <LayoutGrid size={ICON} />
          Overview
        </button>
        <button type="button" className="presenter-button" aria-pressed={state.help} title="Keys (?)" onClick={press({ type: "help" })}>
          <Keyboard size={ICON} />
          Keys
        </button>
        <span className="spacer" />
        {canSwap && (
          <button type="button" className="presenter-button" title="Put the slides on the other display" onClick={onSwap}>
            <ArrowLeftRight size={ICON} />
            Swap Displays
          </button>
        )}
        <button type="button" className="presenter-button" title="End the show (Esc)" onClick={onEnd}>
          <X size={ICON} />
          End Show
        </button>
      </footer>
    </dialog>
  );
}
