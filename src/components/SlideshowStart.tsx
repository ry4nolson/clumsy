import { useEffect, useRef } from "react";

type SlideshowStartProps = { preparing: boolean; running: boolean; onEnd: () => void };

export function SlideshowStart({ preparing, running, onEnd }: SlideshowStartProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const open = preparing || running;

  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) {
      element.showModal();
    } else if (!open && element?.open) {
      element.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="dialog sheet slideshow-start"
      onCancel={(event) => {
        event.preventDefault();
        if (running) {
          onEnd();
        }
      }}
    >
      {preparing ? (
        <>
          <h2>Preparing slideshow…</h2>
          <p className="dialog-hint">Getting the slides ready.</p>
        </>
      ) : (
        <>
          <h2>Slideshow running</h2>
          <p className="dialog-hint">The slides are on this display. Press Esc to end the show.</p>
          <div className="dialog-actions">
            <span className="spacer" />
            <button type="button" className="button" onClick={onEnd}>
              End Show
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
