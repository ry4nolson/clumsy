import type { WorkspaceApi } from "../../hooks/useWorkspace";
import { encryptPdfOffThread } from "../pageEditWorker";
import { fileBytes } from "../pluginFiles";
import { bytesForDisk } from "../protection";
import { mayHaveSignatures } from "../signatureBytes";
import { type FileTab, isFileTab } from "../tabs";
import { encodeText } from "../textFile";
import { sha256Hex } from "./httpRequest";
import { remoteKeyText } from "./sources";

export type DocumentInfo = {
  key: string;
  name: string;
  kind: "pdf" | "markdown";
  pageCount: number;
  edited: boolean;
  signed: boolean;
  protected: boolean;
  hasForm: boolean;
  hasAttachments: boolean;
  hasScripts: boolean;
  remote?: { source: string; ref: string };
};

const SALT_KEY = "clumsy.pluginSalt";

function installSalt() {
  const saved = localStorage.getItem(SALT_KEY);
  if (saved) {
    return saved;
  }
  const made = crypto.randomUUID();
  localStorage.setItem(SALT_KEY, made);
  return made;
}

const ownRemote = (pluginId: string, tab: FileTab) => (!tab.path && tab.remote?.pluginId === pluginId ? tab.remote : null);

export function documentKey(pluginId: string, tab: FileTab) {
  const remote = ownRemote(pluginId, tab);
  if (remote) {
    return sha256Hex(new TextEncoder().encode(remoteKeyText(installSalt(), remote)));
  }
  return tab.path ? sha256Hex(new TextEncoder().encode(`${installSalt()}\n${pluginId}\n${tab.path}`)) : Promise.resolve(`tab:${tab.id}`);
}

const fileTab = (api: WorkspaceApi, tabId: string) => {
  const tab = api.workspaceRef.current.tabs[tabId];
  return isFileTab(tab) ? tab : null;
};

type FieldMap = Map<string, Array<{ type?: string }>> | null;

export async function documentInfo(api: WorkspaceApi, pluginId: string, tabId: string): Promise<DocumentInfo | null> {
  const tab = fileTab(api, tabId);
  if (!tab) {
    return null;
  }
  const remote = ownRemote(pluginId, tab);
  const base = { key: await documentKey(pluginId, tab), name: tab.name, edited: api.hasUnsavedChanges(tab), ...(remote ? { remote: { source: remote.source, ref: remote.ref } } : {}) };
  if (tab.kind === "markdown") {
    return { ...base, kind: "markdown", pageCount: 0, signed: false, protected: false, hasForm: false, hasAttachments: false, hasScripts: false };
  }
  const snapshot = api.snapshotsRef.current[tabId];
  const doc = api.handles.current.get(tabId)?.viewer.pdfDocument ?? null;
  const [fields, scripts, metadata] = doc
    ? await Promise.all([
        (doc.getFieldObjects() as Promise<FieldMap>).catch(() => null),
        doc.hasJSActions().catch(() => false),
        doc.getMetadata().catch(() => null),
      ])
    : [null, false, null];
  const signatureField = [...(fields?.values() ?? [])].some((widgets) => widgets.some((widget) => widget.type === "signature"));
  return {
    ...base,
    kind: "pdf",
    pageCount: snapshot?.pagesCount ?? doc?.numPages ?? 0,
    signed: signatureField || mayHaveSignatures(tab.source.data),
    protected: !!tab.protection || !!(metadata?.info as { EncryptFilterName?: string } | undefined)?.EncryptFilterName,
    hasForm: !!snapshot?.hasForm,
    hasAttachments: !!snapshot?.hasAttachments,
    hasScripts: scripts,
  };
}

export async function documentContent(api: WorkspaceApi, settled: (tabId: string) => Promise<void>, tabId: string) {
  await settled(tabId);
  const tab = fileTab(api, tabId);
  if (!tab) {
    throw new Error("That document is no longer open.");
  }
  if (tab.kind === "markdown") {
    const markdown = api.markdownHandles.current.get(tabId);
    return encodeText(markdown ? markdown.text() : tab.source.text, tab.source.format);
  }
  const saved = api.snapshotsRef.current[tabId]?.loaded ? await api.handles.current.get(tabId)?.viewer.save() : null;
  if (!saved) {
    throw new Error("That document hasn't finished loading.");
  }
  return bytesForDisk(saved, tab.protection, encryptPdfOffThread);
}

export async function documentFingerprint(api: WorkspaceApi, tabId: string) {
  const tab = fileTab(api, tabId);
  if (!tab) {
    throw new Error("That document is no longer open.");
  }
  if (!tab.path) {
    throw new Error("That document hasn't been saved to a file, so it has no fingerprint.");
  }
  return sha256Hex(await fileBytes(tab.path));
}
