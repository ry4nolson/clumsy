import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askSaveCopy, pluginDownloadTake, pluginRunEnded, pluginRunStarted, type RunKind } from "../lib/pluginFiles";
import { markdownSource } from "../lib/platform";
import { documentInfo, documentKey } from "../lib/plugins/documents";
import type { PluginHost } from "../lib/plugins/host";
import { shownError } from "../lib/plugins/hostApi";
import { sha256Hex } from "../lib/plugins/httpRequest";
import type { PluginEntry } from "../lib/plugins/registry";
import { setRemoteSaver } from "../lib/plugins/remoteSave";
import { plainText } from "../lib/plugins/runScope";
import type { createRunScope } from "../lib/plugins/runScope";
import {
  canSaveRemote,
  cleanList,
  cleanOpened,
  cleanSaved,
  isRef,
  openedFile,
  pluginSources,
  type PluginSource,
  type RemoteRef,
  sameRemote,
  type SourceItem,
  type SourceRequest,
} from "../lib/plugins/sources";
import { isFileTab, type FileTab, type Remote } from "../lib/tabs";
import * as ws from "../lib/workspace";
import type { WorkspaceApi } from "./useWorkspace";

export type HeldBytes = Map<string, Map<string, { sha256: string; bytes: Uint8Array }>>;

export type SourceSheetState = {
  source: PluginSource;
  trail: Array<{ ref: string; name: string }>;
  query: string;
  items: SourceItem[];
  next: string | null;
  searchable: boolean;
  loading: boolean;
  opening: string | null;
  error: string | null;
};

type Deps = {
  api: WorkspaceApi;
  host: PluginHost;
  entries: PluginEntry[];
  safeMode: boolean;
  scope: MutableRefObject<ReturnType<typeof createRunScope>>;
  held: MutableRefObject<HeldBytes>;
  began: (pluginId: string) => void;
  interruptLink: (pluginId: string) => void;
};

const messageOf = (error: unknown) => plainText(shownError(error instanceof Error ? error.message : String(error)), 500);

export function usePluginSources({ api, host, entries, safeMode, scope, held, began, interruptLink }: Deps) {
  const sources = useMemo(() => pluginSources(entries, safeMode), [entries, safeMode]);
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const [sheet, setSheet] = useState<SourceSheetState | null>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const asked = useRef(0);

  const within = useCallback(
    async <T,>(pluginId: string, kind: RunKind, work: () => Promise<T>, fromLink = false) => {
      const leave = scope.current.begin(pluginId, fromLink);
      if (!fromLink) {
        interruptLink(pluginId);
      }
      const runId = crypto.randomUUID();
      let started = false;
      try {
        await pluginRunStarted(pluginId, runId, fromLink ? "link" : kind);
        started = true;
        began(pluginId);
        return await work();
      } finally {
        leave();
        if (fromLink && !scope.current.busy(pluginId)) {
          host.stop(pluginId);
        }
        if (started) {
          void scope.current.settled(pluginId).then(() => pluginRunEnded(pluginId, runId)).catch(() => undefined);
        }
      }
    },
    [began, host, interruptLink, scope],
  );

  const sourceOf = (pluginId: string, source: string) => {
    const found = sourcesRef.current.find((candidate) => candidate.pluginId === pluginId && candidate.source === source);
    if (!found) {
      throw new Error(`This plugin has no source called “${plainText(source, 80)}”.`);
    }
    return found;
  };

  const openRemote = useCallback(
    async ({ pluginId, source, ref }: RemoteRef, fromLink = false, wanted: () => boolean = () => true) => {
      const from = sourceOf(pluginId, source);
      if (!isRef(ref)) {
        throw new Error("That isn't a document this source can open.");
      }
      const existing = ws.orderedTabs(api.workspaceRef.current).find((tab) => isFileTab(tab) && sameRemote(tab.remote, { pluginId, source, ref }));
      if (existing) {
        api.selectTab(existing.id);
        return;
      }
      await within(pluginId, "source", async () => {
        const saves = (await host.sources(pluginId)).find((known) => known.id === source)?.save ?? false;
        const opened = cleanOpened(await host.ask(pluginId, source, "open", { ref }), saves);
        const bytes = await pluginDownloadTake(pluginId, opened.contentId);
        if (!wanted()) {
          return;
        }
        const file = openedFile(opened.name, bytes);
        const remote: Remote = { pluginId, source, ref, version: opened.version, canSave: opened.canSave, from: from.title };
        await api.openSource(file.kind === "markdown" ? markdownSource(file.name, null, bytes) : { name: file.name, path: null, data: bytes }, { remote });
      }, fromLink);
    },
    [api, host, within],
  );

  const load = useCallback(
    async (state: SourceSheetState, cursor: string | null) => {
      const id = ++asked.current;
      const { source, trail, query } = state;
      setSheet({ ...state, loading: true, opening: null, error: null, ...(cursor ? {} : { items: [], next: null }) });
      const request: SourceRequest = { folder: trail[trail.length - 1]?.ref ?? null, query, cursor };
      try {
        const listed = await within(source.pluginId, "source", async () => cleanList(await host.ask(source.pluginId, source.source, "list", request)));
        if (asked.current === id && sheetRef.current) {
          setSheet({ ...state, loading: false, opening: null, error: null, items: cursor ? [...state.items, ...listed.items] : listed.items, next: listed.next, searchable: listed.searchable || state.searchable });
        }
      } catch (error) {
        if (asked.current === id && sheetRef.current) {
          setSheet({ ...state, loading: false, opening: null, error: messageOf(error), ...(cursor ? {} : { items: [], next: null }) });
        }
      }
    },
    [host, within],
  );

  const show = useCallback(
    (pluginId: string, sourceId: string) => {
      const source = sourcesRef.current.find((candidate) => candidate.pluginId === pluginId && candidate.source === sourceId);
      if (source) {
        void load({ source, trail: [], query: "", items: [], next: null, searchable: false, loading: true, opening: null, error: null }, null);
      }
    },
    [load],
  );

  const close = useCallback(() => {
    asked.current += 1;
    setSheet(null);
  }, []);

  const choose = useCallback(
    async (item: SourceItem) => {
      const state = sheetRef.current;
      if (!state || state.opening) {
        return;
      }
      if (item.folder) {
        void load({ ...state, trail: [...state.trail, { ref: item.ref, name: item.name }], query: "" }, null);
        return;
      }
      const id = ++asked.current;
      setSheet({ ...state, loading: false, opening: item.ref, error: null });
      try {
        await openRemote({ pluginId: state.source.pluginId, source: state.source.source, ref: item.ref }, false, () => asked.current === id);
        if (asked.current === id) {
          close();
        }
      } catch (error) {
        if (asked.current === id && sheetRef.current) {
          setSheet({ ...sheetRef.current, opening: null, error: messageOf(error) });
        }
      }
    },
    [close, load, openRemote],
  );

  const save = useCallback(
    async (tab: FileTab, bytes: Uint8Array) => {
      const remote = tab.remote;
      if (!remote) {
        return "cancelled" as const;
      }
      const saved = await within(remote.pluginId, "save", async () => {
        const reads = !!entriesRef.current.find((entry) => entry.id === remote.pluginId)?.permissions.includes("document.read");
        const [sha256, key, info] = await Promise.all([sha256Hex(bytes), documentKey(remote.pluginId, tab), reads ? documentInfo(api, remote.pluginId, tab.id) : null]);
        const id = crypto.randomUUID();
        const mine = held.current.get(remote.pluginId) ?? new Map<string, { sha256: string; bytes: Uint8Array }>();
        held.current.set(remote.pluginId, mine);
        mine.set(id, { sha256, bytes });
        const leave = scope.current.enter(remote.pluginId, key, tab.id);
        try {
          return cleanSaved(await host.ask(remote.pluginId, remote.source, "save", { ref: remote.ref, version: remote.version, content: { id, size: bytes.length, sha256 }, document: info }));
        } finally {
          leave();
        }
      });
      if (saved.conflict) {
        return (await askSaveCopy(remote.from)) ? ("copy" as const) : ("cancelled" as const);
      }
      api.update((current) => {
        const latest = current.tabs[tab.id];
        return isFileTab(latest) && sameRemote(latest.remote, remote) ? ws.replaceTab(current, { ...latest, remote: { ...remote, version: saved.version } }) : current;
      });
      return "saved" as const;
    },
    [api, held, host, scope, within],
  );

  useEffect(() => {
    setRemoteSaver({ canSave: (tab) => canSaveRemote(sourcesRef.current, tab.remote), save });
    return () => setRemoteSaver(null);
  }, [save]);

  useEffect(() => {
    if (sheet && !sources.some((source) => source.pluginId === sheet.source.pluginId && source.source === sheet.source.source)) {
      close();
    }
  }, [close, sheet, sources]);

  return {
    list: sources,
    sheet,
    show,
    close,
    choose,
    openRemote,
    search: (query: string) => sheetRef.current && void load({ ...sheetRef.current, query }, null),
    more: () => sheetRef.current?.next && void load(sheetRef.current, sheetRef.current.next),
    back: (depth: number) => sheetRef.current && void load({ ...sheetRef.current, trail: sheetRef.current.trail.slice(0, depth), query: "" }, null),
  };
}

export type PluginSourcesApi = ReturnType<typeof usePluginSources>;
