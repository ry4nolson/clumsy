import { invoke } from "@tauri-apps/api/core";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { availableMonitors, currentMonitor, getCurrentWindow, type Monitor } from "@tauri-apps/api/window";
import { isDesktop, isMac, isMobile } from "./platform";
import type { Size } from "./slideRender";
import { displayIndex, type Display } from "./slideshow";
import { SHOW_EVENT, showQuery, type ShowStart, type ToAudience, type ToPresenter } from "./slideshowSync";

export const canPresent = isDesktop && !isMobile;

const SHOW_CLOSED = "show-closed";

const displayOf = (monitor: Monitor): Display => ({
  name: monitor.name,
  x: monitor.position.x,
  y: monitor.position.y,
  width: monitor.size.width,
  height: monitor.size.height,
  scale: monitor.scaleFactor,
});

export async function readDisplays(): Promise<{ displays: Display[]; home: number }> {
  if (!canPresent) {
    return { displays: [], home: -1 };
  }
  const [monitors, current] = await Promise.all([availableMonitors(), currentMonitor()]);
  const displays = monitors.map(displayOf);
  return { displays, home: displayIndex(displays, current ? displayOf(current) : null) };
}

export const logicalSize = (display: Display): Size => ({ width: display.width / display.scale, height: display.height / display.scale });

export function openShow(start: ShowStart, title: string, display: Display, size: Size | null) {
  return invoke<string>("open_show", {
    request: { query: showQuery(start), title, windowed: start.mode === "window", display: [display.x, display.y], size: size && [size.width, size.height] },
  });
}

export async function closeShow(label: string) {
  if (canPresent) {
    await invoke("close_show", { label });
  }
}

export async function sendToShow(label: string, message: ToAudience) {
  if (canPresent) {
    await emitTo(label, SHOW_EVENT, message);
  }
}

export async function sendToPresenter(owner: string, message: ToPresenter) {
  if (canPresent) {
    await emitTo(owner, SHOW_EVENT, { from: getCurrentWindow().label, message });
  }
}

export async function onShowMessage(handler: (payload: unknown) => void) {
  return canPresent ? getCurrentWebviewWindow().listen<unknown>(SHOW_EVENT, (event) => handler(event.payload)) : () => undefined;
}

export async function onShowClosed(handler: (label: string) => void) {
  return canPresent ? getCurrentWebviewWindow().listen<string>(SHOW_CLOSED, (event) => handler(event.payload)) : () => undefined;
}

export async function coverDisplay(on: boolean) {
  if (!canPresent) {
    return false;
  }
  const window = getCurrentWindow();
  if (on && (await window.isFullscreen())) {
    return false;
  }
  await (isMac ? window.setSimpleFullscreen(on) : window.setFullscreen(on));
  return true;
}

export async function moveToDisplay(display: Display) {
  if (canPresent) {
    const inset = Math.round(60 * display.scale);
    await getCurrentWindow().setPosition(new PhysicalPosition(display.x + inset, display.y + inset));
  }
}

export async function focusWindow() {
  if (canPresent) {
    await getCurrentWindow().setFocus();
  }
}
