import { describe, expect, it } from "vitest";
import { DOWNLOAD_PREFIX, prepareRequest } from "../src/lib/plugins/httpRequest";
import type { PluginEntry } from "../src/lib/plugins/registry";
import {
  canSaveRemote,
  cleanList,
  cleanOpened,
  cleanSaved,
  MAX_ITEMS,
  MAX_ITEM_TEXT,
  MAX_REF,
  openedFile,
  parseSourceCommand,
  pluginSources,
  remoteKeyText,
  sameRemote,
  sourceEntries,
} from "../src/lib/plugins/sources";
import { createFileTab, tabItemFor, type Remote } from "../src/lib/tabs";

const remote: Remote = { pluginId: "com.example.docs", source: "docs", ref: "42", version: "3", canSave: true, from: "Example Docs" };
const pdf = new TextEncoder().encode("%PDF-1.7\n");

const entry = (overrides: Partial<PluginEntry> = {}): PluginEntry =>
  ({
    id: "com.example.docs",
    enabled: true,
    permissions: ["sources"],
    hosts: ["api.example.com"],
    manifest: { id: "com.example.docs", name: "Docs", version: "1.0.0", sources: [{ id: "docs", title: "Example Docs" }], commands: [] },
    ...overrides,
  }) as unknown as PluginEntry;

describe("a source's list", () => {
  it("keeps well-formed items and drops the rest", () => {
    const listed = cleanList({
      items: [{ ref: "a", name: "Plan.pdf", detail: "2 MB" }, { ref: "b", name: "Drawings", folder: true }, { ref: "", name: "No ref" }, { ref: "c", name: "  " }, { ref: 3, name: "Number" }, "text", null, { ref: "x".repeat(MAX_REF + 1), name: "Long" }],
      next: "page-2",
      searchable: true,
    });
    expect(listed).toEqual({ items: [{ ref: "a", name: "Plan.pdf", detail: "2 MB", folder: false }, { ref: "b", name: "Drawings", detail: "", folder: true }], next: "page-2", searchable: true });
  });

  it("cuts long lists and long or deceptive text", () => {
    const items = Array.from({ length: MAX_ITEMS + 50 }, (_, index) => ({ ref: `r${index}`, name: `Plan\u202e ${"x".repeat(400)}\nsecond line`, detail: "a\tb" }));
    const listed = cleanList({ items });
    expect(listed.items).toHaveLength(MAX_ITEMS);
    expect(listed.items[0].name.length).toBeLessThanOrEqual(MAX_ITEM_TEXT);
    expect(listed.items[0].name).not.toMatch(/[\u202e\n]/);
    expect(listed.items[0].detail).toBe("a b");
    expect(listed).toMatchObject({ next: null, searchable: false });
  });

  it("refuses an answer that isn't a list", () => {
    for (const value of [null, "items", [], {}, { items: "none" }]) {
      expect(() => cleanList(value)).toThrow("list");
    }
  });
});

describe("a document a source opens", () => {
  it("needs a name and downloaded content", () => {
    expect(cleanOpened({ name: "Plan.pdf", content: { id: "download-4" }, version: "9" }, true)).toEqual({ name: "Plan.pdf", contentId: "download-4", version: "9", canSave: true });
    for (const value of [null, {}, { name: "Plan.pdf" }, { name: "Plan.pdf", content: "bytes" }, { name: 3, content: { id: "download-1" } }]) {
      expect(() => cleanOpened(value, true)).toThrow("download: true");
    }
    expect(() => cleanOpened({ name: "a.pdf", content: { id: "d" }, version: "v".repeat(MAX_REF + 1) }, true)).toThrow("version");
    expect(() => cleanOpened({ name: "a.pdf", content: { id: "d" }, version: 4 }, true)).toThrow("version");
  });

  it("saves back only when the source has a save handler and didn't say no", () => {
    const opened = { name: "Plan.pdf", content: { id: "d" } };
    expect(cleanOpened(opened, true)).toMatchObject({ canSave: true, version: null });
    expect(cleanOpened(opened, false).canSave).toBe(false);
    expect(cleanOpened({ ...opened, canSave: false }, true).canSave).toBe(false);
    expect(cleanOpened({ ...opened, canSave: true }, false).canSave).toBe(false);
  });

  it("gets a safe name", () => {
    const named = (name: string) => cleanOpened({ name, content: { id: "d" } }, true).name;
    expect(named("../../etc/Plan.pdf")).toBe("Plan.pdf");
    expect(named("C:\\Users\\me\\Plan\u202efdp.pdf")).toBe("Planfdp.pdf");
    expect(named("..")).toBe("Document");
    expect(named("x".repeat(900)).length).toBeLessThanOrEqual(MAX_ITEM_TEXT);
  });

  it("must be a PDF or a Markdown file", () => {
    expect(openedFile("Plan.pdf", pdf)).toEqual({ kind: "pdf", name: "Plan.pdf" });
    expect(openedFile("Plan", pdf)).toEqual({ kind: "pdf", name: "Plan.pdf" });
    expect(openedFile("Notes.md", new TextEncoder().encode("# Hi"))).toEqual({ kind: "markdown", name: "Notes.md" });
    expect(() => openedFile("Plan.pdf", new TextEncoder().encode("<html>Sign in</html>"))).toThrow("isn't a PDF");
    expect(() => openedFile("run.exe", new Uint8Array([0x4d, 0x5a]))).toThrow("isn't a PDF");
  });
});

describe("saving back to a source", () => {
  it("reads a new version or a conflict, and nothing else", () => {
    expect(cleanSaved({ version: "10" })).toEqual({ conflict: false, version: "10" });
    expect(cleanSaved({ version: null })).toEqual({ conflict: false, version: null });
    expect(cleanSaved({ conflict: true, version: "11" })).toEqual({ conflict: true });
    for (const unclear of [undefined, null, {}, { version: undefined }, { conflict: "true" }, "saved"]) {
      expect(() => cleanSaved(unclear)).toThrow("didn't say");
    }
    expect(() => cleanSaved({ version: 10 })).toThrow("version");
  });

  it("is offered only while the plugin still provides that source", () => {
    const sources = pluginSources([entry()]);
    expect(canSaveRemote(sources, remote)).toBe(true);
    expect(canSaveRemote(sources, { ...remote, canSave: false })).toBe(false);
    expect(canSaveRemote(sources, { ...remote, source: "other" })).toBe(false);
    expect(canSaveRemote(sources, undefined)).toBe(false);
    expect(canSaveRemote(pluginSources([entry({ enabled: false })]), remote)).toBe(false);
    expect(canSaveRemote(pluginSources([entry({ permissions: [] })]), remote)).toBe(false);
    expect(canSaveRemote(pluginSources([entry()], true), remote)).toBe(false);
  });

  it("sends a download back as the request body by its handle", () => {
    const none = () => null;
    const prepared = prepareRequest({ url: "https://api.example.com/put", method: "PUT", body: { id: `${DOWNLOAD_PREFIX}7`, size: 3, sha256: "abc" } }, none, false);
    expect(prepared).toEqual({ described: { url: "https://api.example.com/put", headers: {}, method: "PUT", blob: `${DOWNLOAD_PREFIX}7` }, body: null });
    expect(prepareRequest({ url: "https://api.example.com/get", download: true }, none, false).described.download).toBe(true);
    expect(() => prepareRequest({ url: "https://api.example.com/put", body: { id: "page-held", size: 3, sha256: "abc" } }, none, false)).toThrow("no longer held");
  });
});

describe("sources in the interface", () => {
  it("lists each enabled plugin's sources, labeled as a plugin's", () => {
    const [source] = pluginSources([entry(), entry({ id: "com.example.off", enabled: false })]);
    expect(source).toEqual({ id: "plugin:com.example.docs/open-from:docs", pluginId: "com.example.docs", source: "docs", title: "Example Docs", label: "Example Docs (plugin)" });
    expect(sourceEntries([source])).toEqual([{ id: source.id, label: "Open from Example Docs (plugin)…" }]);
    expect(parseSourceCommand(source.id)).toEqual({ pluginId: "com.example.docs", source: "docs" });
    expect(parseSourceCommand("plugin:com.example.docs/describe")).toBeNull();
    expect(parseSourceCommand("open")).toBeNull();
  });

  it("matches a tab to its document by plugin, source, and ref", () => {
    expect(sameRemote(remote, { pluginId: remote.pluginId, source: "docs", ref: "42" })).toBe(true);
    expect(sameRemote(remote, { pluginId: remote.pluginId, source: "docs", ref: "43" })).toBe(false);
    expect(sameRemote(remote, { pluginId: "com.other.docs", source: "docs", ref: "42" })).toBe(false);
    expect(sameRemote(undefined, remote)).toBe(false);
    expect(remoteKeyText("salt", remote)).not.toBe(remoteKeyText("salt", { ...remote, ref: "43" }));
    expect(remoteKeyText("salt", remote)).not.toContain("/Users");
  });

  it("marks a remote tab and says where it came from", () => {
    const tab = createFileTab({ name: "Plan.pdf", path: null, data: pdf }, { remote });
    expect(tab.remote).toEqual(remote);
    expect(tabItemFor(tab, {})).toMatchObject({ remote: true, tooltip: "Plan.pdf\nFrom Example Docs (plugin)" });
    const local = createFileTab({ name: "Plan.pdf", path: "/a/Plan.pdf", data: pdf }, { remote });
    expect(local.remote).toBeUndefined();
    expect(tabItemFor(local, {}).remote).toBeUndefined();
  });
});
