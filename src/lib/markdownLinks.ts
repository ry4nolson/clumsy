export type LinkTarget =
  | { kind: "anchor"; id: string }
  | { kind: "external"; url: string }
  | { kind: "file"; path: string; anchor: string | null }
  | { kind: "ignored" };

const external = /^(https?|mailto):/i;
const scheme = /^[a-z][a-z0-9+.-]*:/i;
const networkPath = /^[/\\]{2}/;
const openable = /\.(md|markdown|pdf)$/i;

export const isExternalUrl = (url: string) => external.test(url.trim());

const ignoredByUrlParser = /[\u0000-\u0020]+/g;

export function opensElsewhere(href: string) {
  const compact = href.replace(ignoredByUrlParser, "");
  return scheme.test(compact) && !external.test(compact);
}

function decode(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function classifyHref(href: string | null): LinkTarget {
  const value = href?.trim() ?? "";
  if (!value) {
    return { kind: "ignored" };
  }
  if (value.startsWith("#")) {
    return value.length > 1 ? { kind: "anchor", id: decode(value.slice(1)) } : { kind: "ignored" };
  }
  if (isExternalUrl(value)) {
    return { kind: "external", url: value };
  }
  if (scheme.test(value) || networkPath.test(value)) {
    return { kind: "ignored" };
  }
  const [withoutHash, hash] = value.split(/#(.*)/s, 2);
  const path = decode(withoutHash.split("?")[0]);
  return openable.test(path) && !networkPath.test(path) ? { kind: "file", path, anchor: hash ? decode(hash) : null } : { kind: "ignored" };
}

export const namedPrefix = "user-content-";

export function anchorIds(id: string) {
  return id.startsWith(namedPrefix) ? [namedPrefix + id, id] : [namedPrefix + id];
}

export const anchorSelector = (id: string) =>
  anchorIds(id)
    .flatMap((value) => [`[id="${CSS.escape(value)}"]`, `[name="${CSS.escape(value)}"]`])
    .join(", ");

export const printedId = (id: string) => `print-${id}`;

export function printedHref(href: string | null, hasTarget: (id: string) => boolean) {
  const link = classifyHref(href);
  if (link.kind === "external") {
    return link.url;
  }
  const target = link.kind === "anchor" ? anchorIds(link.id).map(printedId).find(hasTarget) : undefined;
  return target ? `#${encodeURIComponent(target)}` : null;
}

export function isLocalImage(src: string | null) {
  const value = src?.trim() ?? "";
  return !!value && !scheme.test(value) && !networkPath.test(localImagePath(value)) && !value.startsWith("#");
}

export function localImagePath(src: string) {
  return decode(src.trim().split(/[?#]/)[0]);
}
