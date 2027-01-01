import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Redaction } from "../hooks/useRedaction";
import type { RedactLook } from "../lib/redactPlan";
import { redactPatterns, type RedactPattern } from "../lib/redactSearch";
import { SCAN_WARNING } from "../lib/redactSummary";
import "./Signatures.css";
import "./Redact.css";

const looks: Array<{ id: RedactLook; label: string }> = [
  { id: "black", label: "Black Box" },
  { id: "blur", label: "Blur" },
];

const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : word === "box" ? "es" : "s"}`;

function ScanWarning({ onDismiss }: { onDismiss: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = ref.current;
    const area = strip?.parentElement;
    if (!strip || !area) {
      return;
    }
    const makeRoom = () => area.style.setProperty("--redact-warning", `${strip.offsetHeight}px`);
    makeRoom();
    const observer = new ResizeObserver(makeRoom);
    observer.observe(strip);
    return () => {
      observer.disconnect();
      area.style.removeProperty("--redact-warning");
    };
  }, []);
  return (
    <div ref={ref} className="redact-warning" role="alert">
      <span>{SCAN_WARNING}</span>
      <button type="button" className="icon-button" aria-label="Dismiss" title="Dismiss" onClick={onDismiss}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function RedactBar({ look, count, pages, working, notice, scanWarning, onDismissWarning, onLook, onFind, onStop, onStep, onClear, onApply, onClose }: NonNullable<Redaction["bar"]>) {
  const [text, setText] = useState("");
  const searching = !!working?.startsWith("Searching");
  return (
    <>
      <div className="signature-bar redact-bar" role="toolbar" aria-label="Redact">
        <div className="segmented" role="radiogroup" aria-label="What the redacted parts look like">
          {looks.map(({ id, label }) => (
            <button key={id} type="button" role="radio" aria-checked={look === id} disabled={!!working} onClick={() => onLook(id)}>
              {label}
            </button>
          ))}
        </div>
        <form
          className="redact-search"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) {
              onFind({ kind: "text", text });
            }
          }}
        >
          <input type="search" className="text-input" value={text} placeholder="Box every…" aria-label="Text to box on every page" spellCheck={false} disabled={!!working} onChange={(event) => setText(event.target.value)} />
          <button type="submit" className="button compact" disabled={!text.trim() || !!working}>
            Find
          </button>
        </form>
        <select
          value=""
          aria-label="Box a kind of information on every page"
          disabled={!!working}
          onChange={(event) => onFind({ kind: "pattern", pattern: event.target.value as RedactPattern })}
        >
          <option value="" disabled>
            Find a kind…
          </option>
          {redactPatterns.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <span className="signature-bar-text" role="status" aria-live="polite" title={working ?? notice}>
          {working ?? (notice || (count ? `${plural(count, "box")} on ${plural(pages, "page")}` : "Drag a box over what should go."))}
        </span>
        {searching && (
          <button type="button" className="button compact" onClick={onStop}>
            Stop
          </button>
        )}
        {pages > 1 && (
          <>
            <button type="button" className="icon-button" aria-label="Previous page with a box" title="Previous page with a box" onClick={() => onStep(-1)}>
              <ChevronUp size={14} aria-hidden="true" />
            </button>
            <button type="button" className="icon-button" aria-label="Next page with a box" title="Next page with a box" onClick={() => onStep(1)}>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </>
        )}
        {count > 0 && (
          <button type="button" className="button compact" disabled={!!working} onClick={onClear}>
            Clear
          </button>
        )}
        <button type="button" className="button compact primary" disabled={!count || !!working} onClick={onApply}>
          {count ? `Redact ${count.toLocaleString("en-US")}` : "Redact"}
        </button>
        <button type="button" className="icon-button" aria-label="Stop redacting" title="Stop redacting" disabled={!!working && !searching} onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {scanWarning && <ScanWarning onDismiss={onDismissWarning} />}
    </>
  );
}

export function RedactSummaryDialog({ summary, onClose }: { summary: Redaction["summary"]; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (summary) {
      dialogRef.current?.showModal();
    } else {
      dialogRef.current?.close();
    }
  }, [summary]);
  return (
    <dialog
      ref={dialogRef}
      className="dialog sheet redact-summary"
      aria-labelledby="redact-summary-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {summary && (
        <>
          <h2 id="redact-summary-title">Redacted</h2>
          <p>{summary.removed} The document's hidden information and page previews are gone too.</p>
          {summary.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          {summary.leftovers.length > 0 && (
            <>
              <p>The same words are still in these places. Clumsy left them alone:</p>
              <ul className="redact-leftovers">
                {summary.leftovers.map(({ place, text }, index) => (
                  <li key={index}>
                    <strong>{place}</strong> {text}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="dialog-hint">The file on disk still has the original until you save. Use Save As if you want to keep the original too.</p>
          <div className="dialog-actions">
            <span className="spacer" />
            <button type="button" className="button primary" onClick={onClose} autoFocus>
              Done
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
