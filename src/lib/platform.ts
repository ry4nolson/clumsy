import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import type { DefaultAppKind, DefaultAppStatus } from "./defaultApp";
import { deviceFrom } from "./device";
import { invokeWithBytes } from "./ipcBytes";
import { flattenMenu, type DocumentMenuId, type DocumentMenuSpec, type FlatEntry } from "./documentMenu";
import { isExternalUrl } from "./markdownLinks";
import type { RecentEntry } from "./recent";
import { emptyAsNull, noValidationMaterial, readValidationMaterial, signatureRequest, unsupportedVerdict, verifyEnvelope } from "./signatureEnvelope";
import type { DssData, SignaturePlaceholder, SignatureVerdict, SigningIdentity, SignRequest, ValidationMaterial, VerifyItem } from "./signatureTypes";
import { decodeText, encodeText, ensureMarkdownExtension, isMarkdownName, type TextFormat } from "./textFile";
import type { UpdateProgress } from "./updates";

export type PdfSource = {
  name: string;
  path: string | null;
  data: Uint8Array;
  stamp?: string | null;
};

export type MarkdownSource = {
  name: string;
  path: string | null;
  text: string;
  format: TextFormat;
  stamp?: string | null;
};

export type DocumentSource = PdfSource | MarkdownSource;

export const isMarkdownSource = (source: DocumentSource): source is MarkdownSource => "text" in source;

export const CHANGED_ON_DISK = "changed-on-disk";

export const NOT_WRITABLE = "not-writable";

export const isDesktop = isTauri();

export const device = deviceFrom(navigator.userAgent, navigator.maxTouchPoints);

export const isMobile = device === "android" || device === "ios";

const picksInBrowser = !isDesktop;

const usesDocumentProvider = isDesktop && device === "android";

const pickProvided = (markdown: boolean, multiple: boolean) => invoke<string[]>("pick_documents", { markdown, multiple });

const createProvided = (suggestedName: string) => invoke<string | null>("create_document", { suggestedName });

export function fileNameFromPath(path: string) {
  return path.split(/[\\/]/).pop() || path;
}

export function ensurePdfExtension(name: string) {
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

export async function fileStamp(path: string) {
  return invoke<string | null>("file_stamp", { path });
}

export async function readPdfFromPath(path: string): Promise<PdfSource> {
  const stamp = await fileStamp(path);
  const buffer = await invoke<ArrayBuffer>("read_pdf", { path });
  return { name: fileNameFromPath(path), path, data: new Uint8Array(buffer), stamp };
}

export async function readPdfFromFile(file: File): Promise<PdfSource> {
  return { name: file.name, path: null, data: new Uint8Array(await file.arrayBuffer()) };
}

export function markdownSource(name: string, path: string | null, bytes: Uint8Array, stamp?: string | null): MarkdownSource {
  return { name, path, stamp, ...decodeText(bytes) };
}

export async function readMarkdownFromPath(path: string): Promise<MarkdownSource> {
  const stamp = await fileStamp(path);
  const buffer = await invoke<ArrayBuffer>("read_markdown", { path });
  return markdownSource(fileNameFromPath(path), path, new Uint8Array(buffer), stamp);
}

export async function readMarkdownFromFile(file: File): Promise<MarkdownSource> {
  return markdownSource(file.name, null, new Uint8Array(await file.arrayBuffer()));
}

export function readDocumentFromPath(path: string): Promise<DocumentSource> {
  return isMarkdownName(path) ? readMarkdownFromPath(path) : readPdfFromPath(path);
}

export async function writeMarkdown(path: string, source: Pick<MarkdownSource, "text" | "format">, expectedStamp?: string | null) {
  const headers: Record<string, string> = { "x-path": encodeURIComponent(path) };
  if (expectedStamp) {
    headers["x-expected-stamp"] = expectedStamp;
  }
  return invokeWithBytes<string>("write_markdown", encodeText(source.text, source.format), headers);
}

export async function pickMarkdownSavePath(suggestedName: string) {
  const name = ensureMarkdownExtension(suggestedName);
  return usesDocumentProvider ? createProvided(name) : invoke<string | null>("pick_markdown_save_path", { suggestedName: name });
}

export async function readLinkedImage(document: string, src: string) {
  return new Uint8Array(await invoke<ArrayBuffer>("read_linked_image", { document, src }));
}

export async function openLinkedFile(document: string, href: string) {
  return invoke<string>("open_linked_file", { document, href });
}

export function pickFilesInBrowser(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.addEventListener("change", () => resolve(Array.from(input.files ?? [])), { once: true });
    input.addEventListener("cancel", () => resolve([]), { once: true });
    input.click();
  });
}

async function pickFileInBrowser() {
  return (await pickFilesInBrowser("application/pdf,.pdf", false))[0] ?? null;
}

export async function pickPdf(): Promise<PdfSource | null> {
  if (picksInBrowser) {
    const file = await pickFileInBrowser();
    return file ? readPdfFromFile(file) : null;
  }
  const selected = usesDocumentProvider ? (await pickProvided(false, false))[0] : await invoke<string | null>("pick_pdf");
  return selected ? readPdfFromPath(selected) : null;
}

export async function pickDocument(): Promise<DocumentSource | null> {
  if (picksInBrowser) {
    const file = (await pickFilesInBrowser("application/pdf,.pdf,text/markdown,.md,.markdown", false))[0];
    return !file ? null : isMarkdownName(file.name) ? readMarkdownFromFile(file) : readPdfFromFile(file);
  }
  const selected = usesDocumentProvider ? (await pickProvided(true, false))[0] : await invoke<string | null>("pick_document");
  return selected ? readDocumentFromPath(selected) : null;
}

export async function pickPdfs(): Promise<Array<Promise<PdfSource>>> {
  if (picksInBrowser) {
    return (await pickFilesInBrowser("application/pdf,.pdf", true)).map(readPdfFromFile);
  }
  return (usesDocumentProvider ? await pickProvided(false, true) : await invoke<string[]>("pick_pdfs")).map(readPdfFromPath);
}

export type ContextMenuItem = { label: string; enabled?: boolean; run: () => void } | "-";

export async function showContextMenu(items: ContextMenuItem[]) {
  if (!isDesktop) {
    return false;
  }
  const entries = await Promise.all(
    items.map((item) =>
      item === "-" ? PredefinedMenuItem.new({ item: "Separator" }) : MenuItem.new({ text: item.label, enabled: item.enabled ?? true, action: item.run }),
    ),
  );
  await (await Menu.new({ items: entries })).popup();
  return true;
}

async function fallbackEntry(entry: FlatEntry, choose: (id: DocumentMenuId) => void): Promise<MenuItem | CheckMenuItem | PredefinedMenuItem | Submenu> {
  switch (entry.kind) {
    case "separator":
      return PredefinedMenuItem.new({ item: "Separator" });
    case "copy":
      return PredefinedMenuItem.new({ item: "Copy", text: entry.label });
    case "copyText":
      return MenuItem.new({ text: entry.label, action: () => void navigator.clipboard.writeText(entry.text).catch(() => undefined) });
    case "header":
      return MenuItem.new({ text: entry.label, enabled: false });
    case "submenu":
      return Submenu.new({ text: entry.label, items: await Promise.all(entry.items.map((child) => fallbackEntry(child, choose))) });
    default: {
      const options = { text: entry.label, enabled: entry.enabled ?? true, action: () => choose(entry.id) };
      return entry.checked === undefined ? MenuItem.new(options) : CheckMenuItem.new({ ...options, checked: entry.checked });
    }
  }
}

export async function showDocumentMenu(spec: DocumentMenuSpec, point: { x: number; y: number }, choose: (id: DocumentMenuId) => void) {
  if (!isDesktop) {
    return false;
  }
  if (isMac) {
    try {
      const chosen = await invoke<DocumentMenuId | null>("show_document_menu", { spec, x: point.x, y: point.y });
      if (chosen) {
        choose(chosen);
      }
      return true;
    } catch (error) {
      console.warn("Native document menu failed, using the fallback", error);
    }
  }
  const items = await Promise.all(flattenMenu(spec).map((entry) => fallbackEntry(entry, choose)));
  await (await Menu.new({ items })).popup();
  return true;
}

export async function writePdf(path: string, data: Uint8Array, expectedStamp?: string | null) {
  const headers: Record<string, string> = { "x-path": encodeURIComponent(path) };
  if (expectedStamp) {
    headers["x-expected-stamp"] = expectedStamp;
  }
  return invokeWithBytes<string>("write_pdf", data, headers);
}

export type PrintOutcome = "shown" | "unreadable" | "busy";

const printsInWebview = isDesktop && device === "windows";

export async function printPdf(name: string, data: Uint8Array, firstPage?: { width: number; height: number } | null) {
  if (printsInWebview) {
    return (await import("./framePrint")).printInFrame(name, data);
  }
  const headers: Record<string, string> = { "x-name": encodeURIComponent(name) };
  if (firstPage) {
    headers["x-page-size"] = `${firstPage.width}x${firstPage.height}`;
  }
  return invokeWithBytes<PrintOutcome>("print_pdf", data, headers);
}

export async function printWebview(name: string) {
  if (printsInWebview) {
    return (await import("./framePrint")).printPage(name);
  }
  return invoke<PrintOutcome>("print_webview", { name });
}

export async function exportWebviewPdf(path: string, name: string) {
  const previous = document.title;
  document.title = name;
  try {
    await invoke("export_webview_pdf", { path, name });
  } finally {
    document.title = previous;
  }
}

export async function pickSavePath(suggestedName: string) {
  const name = ensurePdfExtension(suggestedName);
  return usesDocumentProvider ? createProvided(name) : invoke<string | null>("pick_save_path", { suggestedName: name });
}

export async function confirmOverwrite(name: string) {
  const prompt = `“${name}” was changed by another app since you opened it. Saving will replace those changes.`;
  return ask(prompt, { title: "File changed on disk", kind: "warning", okLabel: "Save Anyway", cancelLabel: "Cancel" });
}

export async function confirmOwnerPassword(name: string) {
  const prompt = `“${name}” was opened with its owner password, so Clumsy can't keep the password other people use to open it. After saving, only the password you typed will open this PDF.`;
  return ask(prompt, { title: "Replace the open password?", kind: "warning", okLabel: "Save", cancelLabel: "Cancel" });
}

export async function confirmDiscard(names: string[]) {
  const prompt =
    names.length === 1
      ? `“${names[0]}” has unsaved changes. Discard them?`
      : `${names.length} documents have unsaved changes (${names.join(", ")}). Discard them?`;
  if (!isDesktop) {
    return window.confirm(prompt);
  }
  return ask(prompt, { title: "Unsaved changes", kind: "warning", okLabel: "Discard", cancelLabel: "Cancel" });
}

export async function showError(text: string, title = "Clumsy", kind: "error" | "info" = "error") {
  if (!isDesktop) {
    window.alert(text);
    return;
  }
  await message(text, { title, kind });
}
export const showMessage = (text: string, title: string) => showError(text, title, "info");

export async function setNativeTheme(base: "light" | "dark" | null) {
  if (!isDesktop || isMobile) {
    return;
  }
  try {
    await getCurrentWindow().setTheme(base);
  } catch {
    return;
  }
}

export async function setWindowTitle(title: string) {
  document.title = title;
  if (hasAppMenu) {
    await getCurrentWindow().setTitle(title);
  }
}

export async function openExternal(url: string) {
  if (!isExternalUrl(url)) {
    return;
  }
  if (isDesktop) {
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}

export const isMac = device === "mac";

export const usesMacKeys = isMac || device === "ios";

export const hasAppMenu = isDesktop && !isMobile;

export const hasOverlayTitlebar = isDesktop && isMac;

export const isLinux = isDesktop && device === "other";

export const canPrint = isDesktop && (isMac || isLinux || device === "android" || device === "ios" || device === "windows");

export const canSignDigitally = isDesktop && isMac;

export const canSetDefaultApp = isDesktop && (isMac || isLinux);

export const canInstallUpdates = isDesktop && isMac;

export async function updatesFromStore(): Promise<boolean> {
  return isDesktop && device === "windows" ? invoke<boolean>("updates_from_store") : false;
}

export { isTimestampFailure } from "./signatureEnvelope";

export async function verifySignatures(bytes: Uint8Array, items: VerifyItem[], dss: DssData | null): Promise<SignatureVerdict[]> {
  return canSignDigitally ? invoke<SignatureVerdict[]>("verify_signatures", verifyEnvelope(bytes, items, dss)) : items.map((item) => unsupportedVerdict(item.id));
}

export async function listSigningIdentities(): Promise<SigningIdentity[]> {
  return canSignDigitally ? invoke<SigningIdentity[]>("list_signing_identities") : [];
}

export async function signPdf(bytes: Uint8Array, request: SignRequest): Promise<Uint8Array | null> {
  return canSignDigitally ? emptyAsNull(new Uint8Array(await invoke<ArrayBuffer>("sign_pdf", bytes, signatureRequest(request)))) : null;
}

export async function fetchValidationData(bytes: Uint8Array, items: VerifyItem[]): Promise<ValidationMaterial> {
  return canSignDigitally ? readValidationMaterial(new Uint8Array(await invoke<ArrayBuffer>("fetch_validation_data", bytes, signatureRequest({ items })))) : noValidationMaterial();
}

export async function timestampPdf(bytes: Uint8Array, placeholder: SignaturePlaceholder, url: string): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>("timestamp_pdf", bytes, signatureRequest({ placeholder, url })));
}

export async function showCertificate(fingerprintOrDer: string | Uint8Array) {
  const [body, options] = typeof fingerprintOrDer === "string" ? [new Uint8Array(), { headers: { "x-fingerprint": fingerprintOrDer } }] : [fingerprintOrDer, undefined];
  return canSignDigitally ? invoke<void>("show_certificate", body, options) : undefined;
}

export async function onFullscreenChange(handler: (fullscreen: boolean) => void) {
  if (!hasAppMenu) {
    return () => {};
  }
  const window = getCurrentWindow();
  const sync = async () => handler(await window.isFullscreen());
  await sync();
  return window.onResized(sync);
}

export async function getDefaultAppStatus(kind: DefaultAppKind = "pdf"): Promise<DefaultAppStatus> {
  return isDesktop ? invoke<DefaultAppStatus>("default_app_status", { kind }) : { supported: false, isDefault: false, currentApp: null, chromeInstalled: false };
}

export const openChromePdfSettings = () => invoke<void>("open_chrome_pdf_settings");

export async function makeDefaultApp(kind: DefaultAppKind = "pdf") {
  return invoke<DefaultAppStatus>("make_default_app", { kind });
}

export async function getRecentFiles(): Promise<RecentEntry[] | null> {
  return isDesktop ? invoke<RecentEntry[]>("recent_files") : null;
}

export async function recordRecentFile(path: string) {
  if (isDesktop) {
    await invoke("record_recent_file", { path });
  }
}

export async function removeRecentFile(path: string) {
  await invoke("remove_recent_file", { path });
}

export async function clearRecentFiles() {
  await invoke("clear_recent_files");
}

export async function onRecentFilesChanged(handler: () => void) {
  if (!isDesktop) {
    return () => {};
  }
  return listen("recent-files-changed", handler);
}

export async function revealInFinder(path: string) {
  if (isDesktop) {
    await revealItemInDir(path);
  }
}

export async function reportDocuments(paths: string[], unsaved: string[]) {
  if (isDesktop) {
    await invoke("report_documents", { paths, unsaved });
  }
}

export async function documentWindowFor(path: string) {
  return isDesktop ? invoke<string | null>("document_window", { path }) : null;
}

export async function showDocumentInWindow(label: string, path: string) {
  await emitTo(label, "show-document", path);
  await (await WebviewWindow.getByLabel(label))?.setFocus();
}

export async function onShowDocument(handler: (path: string) => void) {
  if (!isDesktop) {
    return () => {};
  }
  return getCurrentWebview().listen<string>("show-document", ({ payload }) => handler(payload));
}

export async function requestQuit() {
  if (isDesktop) {
    await invoke("request_quit");
  }
}

export async function installUpdate(onProgress: (progress: UpdateProgress) => void) {
  if (!isDesktop) {
    throw new Error("Updates install from the desktop app");
  }
  const progress = new Channel<UpdateProgress>();
  progress.onmessage = onProgress;
  return invoke<string | null>("install_update", { progress });
}

export async function onOpenedFiles(handler: (paths: string[]) => void) {
  if (!isDesktop) {
    return () => {};
  }
  const drain = async () => {
    const paths = await invoke<string[]>("take_pending_files");
    if (paths.length) {
      handler(paths);
    }
  };
  const unlisten = await getCurrentWebview().listen("files-opened", drain);
  await drain();
  return unlisten;
}

export type DropPoint = { x: number; y: number };

export type DroppedFile = string | File;

const sheetOpen = () => !!document.querySelector("dialog[open]");

export async function onFileDrop(handler: (files: DroppedFile[], point: DropPoint | null) => void, onHover: (point: DropPoint | null) => void) {
  if (isDesktop) {
    let last: DropPoint | null = null;
    return getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (sheetOpen()) {
        onHover(null);
        return;
      }
      if (payload.type === "enter" || payload.type === "over") {
        last = { x: payload.position.x / window.devicePixelRatio, y: payload.position.y / window.devicePixelRatio };
        onHover(last);
        return;
      }
      onHover(null);
      if (payload.type === "drop" && payload.paths.length) {
        const point = { x: payload.position.x / window.devicePixelRatio, y: payload.position.y / window.devicePixelRatio };
        handler(payload.paths, point ?? last);
      }
    });
  }

  const over = (event: DragEvent) => {
    event.preventDefault();
    onHover(sheetOpen() ? null : { x: event.clientX, y: event.clientY });
  };
  const leave = (event: DragEvent) => {
    if (!event.relatedTarget) {
      onHover(null);
    }
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    onHover(null);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length && !sheetOpen()) {
      handler(files, { x: event.clientX, y: event.clientY });
    }
  };
  window.addEventListener("dragover", over);
  window.addEventListener("dragleave", leave);
  window.addEventListener("drop", drop);
  return () => {
    window.removeEventListener("dragover", over);
    window.removeEventListener("dragleave", leave);
    window.removeEventListener("drop", drop);
  };
}

export async function closeWindow() {
  if (hasAppMenu) {
    await getCurrentWindow().close();
  }
}

export async function onCloseRequested(isDirty: () => boolean, documentNames: () => string[]) {
  if (!hasAppMenu) {
    const handler = (event: BeforeUnloadEvent) => {
      if (isDirty()) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }
  return getCurrentWindow().onCloseRequested(async (event) => {
    if (isDirty() && !(await confirmDiscard(documentNames()))) {
      event.preventDefault();
    }
  });
}
