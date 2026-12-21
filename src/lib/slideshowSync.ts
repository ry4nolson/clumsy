import type { Blank, ShowAction, ShowKey } from "./slideshow";

export const SHOW_EVENT = "show-message";

export type ShowMode = "screen" | "window";

export type ShowView = { index: number; count: number; blank: Blank | null; overview: number | null; help: boolean; entry: string; presenter: boolean };

export type ToAudience = { type: "view"; view: ShowView } | { type: "end" };

export type ToPresenter =
  | { type: "ready" }
  | { type: "key"; key: ShowKey }
  | { type: "action"; action: Extract<ShowAction, { type: "next" | "goTo" | "dismiss" | "unblank" }> }
  | { type: "link"; url: string }
  | { type: "failed"; message: string };

export type ShowStart = { owner: string; transferId: string; passwordId?: string; name: string; mode: ShowMode; view: ShowView };

export type SlidePoint = { x: number; y: number };

export type SlideBox = { left: number; top: number; width: number; height: number };

export function toSlidePoint(point: { x: number; y: number }, slide: SlideBox): SlidePoint | null {
  if (!(slide.width > 0 && slide.height > 0)) {
    return null;
  }
  const x = (point.x - slide.left) / slide.width;
  const y = (point.y - slide.top) / slide.height;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

export const fromSlidePoint = (point: SlidePoint, slide: SlideBox) => ({ x: slide.left + point.x * slide.width, y: slide.top + point.y * slide.height });

const isText = (value: unknown, limit: number): value is string => typeof value === "string" && value.length <= limit;

const isIndex = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

function parseView(value: unknown): ShowView | null {
  const view = value as Partial<ShowView> | null;
  if (!view || !isIndex(view.index) || !isIndex(view.count) || view.index >= Math.max(1, view.count)) {
    return null;
  }
  return {
    index: view.index,
    count: view.count,
    blank: view.blank === "black" || view.blank === "white" ? view.blank : null,
    overview: isIndex(view.overview) && view.overview < view.count ? view.overview : null,
    help: view.help === true,
    entry: isText(view.entry, 8) && /^\d*$/.test(view.entry) ? view.entry : "",
    presenter: view.presenter === true,
  };
}

export function parseToAudience(value: unknown): ToAudience | null {
  const message = value as { type?: unknown; view?: unknown } | null;
  if (message?.type === "end") {
    return { type: "end" };
  }
  const view = message?.type === "view" ? parseView(message.view) : null;
  return view ? { type: "view", view } : null;
}

const keyFlags = ["shift", "meta", "ctrl", "alt"] as const;

export function parseToPresenter(value: unknown): ToPresenter | null {
  const message = value as { type?: unknown; key?: Partial<ShowKey>; action?: { type?: unknown; index?: unknown }; url?: unknown; message?: unknown } | null;
  switch (message?.type) {
    case "ready":
      return { type: "ready" };
    case "key":
      return isText(message.key?.key, 20) ? { type: "key", key: { key: message.key.key, ...Object.fromEntries(keyFlags.map((flag) => [flag, message.key?.[flag] === true])) } } : null;
    case "action": {
      const type = message.action?.type;
      if (type === "next" || type === "dismiss" || type === "unblank") {
        return { type: "action", action: { type } };
      }
      return type === "goTo" && isIndex(message.action?.index) ? { type: "action", action: { type, index: message.action.index } } : null;
    }
    case "link":
      return isText(message.url, 4000) ? { type: "link", url: message.url } : null;
    case "failed":
      return { type: "failed", message: isText(message.message, 2000) ? message.message : "" };
    default:
      return null;
  }
}

export function showQuery(start: ShowStart) {
  return new URLSearchParams({ show: JSON.stringify(start) }).toString();
}

export function parseShowStart(search: string): ShowStart | null {
  const raw = new URLSearchParams(search).get("show");
  if (raw === null) {
    return null;
  }
  try {
    const start = JSON.parse(raw) as Partial<ShowStart>;
    const view = parseView(start.view);
    if (!view || !isText(start.owner, 100) || !isText(start.transferId, 100) || !isText(start.name, 1000)) {
      return null;
    }
    return {
      owner: start.owner,
      transferId: start.transferId,
      passwordId: isText(start.passwordId, 100) ? start.passwordId : undefined,
      name: start.name,
      mode: start.mode === "window" ? "window" : "screen",
      view,
    };
  } catch {
    return null;
  }
}

export const isShowWindow = (search: string) => new URLSearchParams(search).has("show");
