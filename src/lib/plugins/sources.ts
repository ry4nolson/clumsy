import { attachmentKind, pdfNameFor, safeFileName } from "../attachments";
import type { Remote } from "../tabs";
import { isRunnable, parsePluginCommand, pluginCommandId, type PluginCommandId, type PluginEntry } from "./registry";
import { plainText } from "./runScope";

export const MAX_ITEMS = 200;
export const MAX_ITEM_TEXT = 200;
export const MAX_REF = 500;

export type SourceRequest = { folder: string | null; query: string; cursor: string | null };

export type SourceItem = { ref: string; name: string; detail: string; folder: boolean };

export type SourceList = { items: SourceItem[]; next: string | null; searchable: boolean };

export type Opened = { name: string; contentId: string; version: string | null; canSave: boolean };

export type Saved = { conflict: true } | { conflict: false; version: string | null };

export type RemoteRef = Pick<Remote, "pluginId" | "source" | "ref">;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const token = (value: unknown) => (typeof value === "string" && value.length > 0 && value.length <= MAX_REF ? value : null);

const shown = (value: unknown) => (typeof value === "string" ? plainText(value.replace(/\s+/gu, " "), MAX_ITEM_TEXT).trim() : "");

export function cleanList(value: unknown): SourceList {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("The plugin's list of documents can't be read.");
  }
  const items = value.items.slice(0, MAX_ITEMS).flatMap((entry): SourceItem[] => {
    const ref = isRecord(entry) ? token(entry.ref) : null;
    const name = isRecord(entry) ? shown(entry.name) : "";
    return isRecord(entry) && ref && name ? [{ ref, name, detail: shown(entry.detail), folder: entry.folder === true }] : [];
  });
  return { items, next: token(value.next), searchable: value.searchable === true };
}

function version(value: unknown) {
  if (value === undefined || value === null) {
    return null;
  }
  const text = token(value);
  if (text === null) {
    throw new Error(`A document's version is text of at most ${MAX_REF} characters.`);
  }
  return text;
}

export function cleanOpened(value: unknown, sourceSaves: boolean): Opened {
  const content = isRecord(value) && isRecord(value.content) ? value.content.id : undefined;
  if (!isRecord(value) || typeof content !== "string" || typeof value.name !== "string") {
    throw new Error("The plugin didn't hand over a document. Its open handler returns a name and the content of a request made with download: true.");
  }
  const name = safeFileName(plainText(value.name, MAX_ITEM_TEXT));
  return { name: name === "attachment" ? "Document" : name, contentId: content, version: version(value.version), canSave: sourceSaves && value.canSave !== false };
}

export function openedFile(name: string, bytes: Uint8Array): { kind: "pdf" | "markdown"; name: string } {
  if (attachmentKind(name) === "markdown") {
    return { kind: "markdown", name };
  }
  if (attachmentKind("", bytes) === "pdf") {
    return { kind: "pdf", name: pdfNameFor(name) };
  }
  throw new Error(`“${name}” isn't a PDF or a Markdown file, so Clumsy can't open it.`);
}

export function cleanSaved(value: unknown): Saved {
  if (isRecord(value) && value.conflict === true) {
    return { conflict: true };
  }
  if (!isRecord(value) || value.version === undefined) {
    throw new Error("The plugin didn't say the document was saved. Its save handler returns { version }, with null when the source keeps no versions, or { conflict: true }.");
  }
  return { conflict: false, version: version(value.version) };
}

export const sameRemote = (remote: Remote | undefined, other: RemoteRef) => !!remote && remote.pluginId === other.pluginId && remote.source === other.source && remote.ref === other.ref;

export const remoteKeyText = (salt: string, remote: RemoteRef) => [salt, remote.pluginId, "remote", remote.source, remote.ref].join("\n");

export const isRef = (value: unknown): value is string => token(value) !== null;

export type PluginSource = { id: PluginCommandId; pluginId: string; source: string; title: string; label: string };

const OPEN_FROM = "open-from:";

export function parseSourceCommand(id: string) {
  const parsed = parsePluginCommand(id);
  return parsed?.command.startsWith(OPEN_FROM) ? { pluginId: parsed.pluginId, source: parsed.command.slice(OPEN_FROM.length) } : null;
}

export const sourceEntries = (sources: PluginSource[]) => sources.map((source) => ({ id: source.id, label: `Open from ${source.label}…` }));

export const sourceLabel = (title: string) => `${title} (plugin)`;

export function pluginSources(entries: PluginEntry[], safeMode = false): PluginSource[] {
  if (safeMode) {
    return [];
  }
  return entries
    .filter((entry) => isRunnable(entry) && entry.permissions.includes("sources"))
    .flatMap((entry) => entry.manifest!.sources.map((source) => ({ id: pluginCommandId(entry.id, `${OPEN_FROM}${source.id}`), pluginId: entry.id, source: source.id, title: source.title, label: sourceLabel(source.title) })));
}

export const remoteOwner = (sources: PluginSource[], remote: Remote | undefined) => (remote ? (sources.find((source) => source.pluginId === remote.pluginId && source.source === remote.source) ?? null) : null);

export const canSaveRemote = (sources: PluginSource[], remote: Remote | undefined) => !!remote && remote.canSave && remoteOwner(sources, remote) !== null;
