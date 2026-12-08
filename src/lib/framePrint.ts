import { titledPdfOffThread } from "./pageEditWorker";
import type { PrintOutcome } from "./platform";

export const FRAME_LOAD_MS = 20000;

export const PRINT_WAIT_MS = 10 * 60 * 1000;

let current: { frame: HTMLIFrameElement; url: string } | null = null;

export function clearPrintFrame() {
  if (current) {
    current.frame.remove();
    URL.revokeObjectURL(current.url);
    current = null;
  }
}

function printAndWait(target: Window, waitMs: number) {
  let finished = false;
  let timer = 0;
  const done = new Promise<void>((resolve) => {
    const finish = () => {
      finished = true;
      clearTimeout(timer);
      resolve();
    };
    target.addEventListener("afterprint", finish, { once: true });
    timer = window.setTimeout(finish, waitMs);
  });
  target.print();
  return finished ? Promise.resolve() : done;
}

export async function printInFrame(title: string, data: Uint8Array, loadMs = FRAME_LOAD_MS): Promise<PrintOutcome> {
  const titled = await titledPdfOffThread(data.slice(), title).catch(() => data);
  clearPrintFrame();
  const url = URL.createObjectURL(new Blob([titled as BlobPart], { type: "application/pdf" }));
  const frame = document.createElement("iframe");
  frame.className = "print-frame";
  frame.title = "Print";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.src = url;
  const printing = { frame, url };
  current = printing;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      clearPrintFrame();
      resolve("unreadable");
    }, loadMs);
    frame.addEventListener(
      "load",
      () => {
        clearTimeout(timer);
        const target = frame.contentWindow;
        if (!target) {
          clearPrintFrame();
          resolve("unreadable");
          return;
        }
        target.focus();
        target.addEventListener("afterprint", () => current === printing && clearPrintFrame(), { once: true });
        target.print();
        resolve("shown");
      },
      { once: true },
    );
    document.body.append(frame);
  });
}

export async function printPage(title: string, waitMs = PRINT_WAIT_MS): Promise<PrintOutcome> {
  const previous = document.title;
  document.title = title;
  try {
    await printAndWait(window, waitMs);
  } finally {
    document.title = previous;
  }
  return "shown";
}
