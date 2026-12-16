import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  canUsePlugins,
  confirmForPlugin,
  droppedPlugins,
  installPlugin,
  listPlugins,
  loadPluginFolder,
  onPluginLinks,
  onPluginsChanged,
  pluginAuthCancel,
  pluginAuthSignIn,
  pluginAuthSignOut,
  pluginAuthStatus,
  pluginHttpRequest,
  pluginOpenExternal,
  pluginRunEnded,
  pluginRunsReset,
  pluginRunStarted,
  pluginsStarted,
  pluginStorageGet,
  pluginStorageSet,
  type PluginLink,
  type PluginList,
  readPluginMain,
  reloadPluginFolders,
  removePlugin,
  type SafeMode,
  setPluginEnabled,
  setPluginLinks,
  takePluginLinks,
} from "../lib/pluginFiles";
import { type DroppedFile, showError, showMessage } from "../lib/platform";
import { documentContent, documentFingerprint, documentInfo } from "../lib/plugins/documents";
import { cleanFormSpec } from "../lib/plugins/form";
import { createPluginHost, type WorkerLike } from "../lib/plugins/host";
import { LINK_INTERRUPTED, linkRefusal, shownError, STUCK_MESSAGE } from "../lib/plugins/hostApi";
import { type BytesHandle, prepareRequest, sha256Hex } from "../lib/plugins/httpRequest";
import { isRunnable, parsePluginCommand, pluginCommands, pluginEntry, type PluginEntry } from "../lib/plugins/registry";
import { createRunScope, MAX_ACTION, MAX_MESSAGE, MAX_OPENED, MAX_SOURCE_OPENS, plainText } from "../lib/plugins/runScope";
import { cleanBar, PLUGIN_COMMAND_EVENT, type PluginCommandDetail, pluginUi, setListedCommands } from "../lib/plugins/uiStore";
import { appVersion } from "../lib/updates";
import { parseSourceCommand } from "../lib/plugins/sources";
import { type HeldBytes, usePluginSources } from "./usePluginSources";
import type { WorkspaceApi } from "./useWorkspace";

const spawn = () => new Worker(new URL("../workers/plugin.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;

const MAX_HELD = 4;
const titled = (name: string) => `${name} (plugin)`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const safeModeNotes: Record<Exclude<SafeMode, null>, string> = {
  flag: "Clumsy was started with plugins off.",
  shift: "Clumsy was started with Shift held, so plugins are off until you quit and open it again.",
  unfinished: "Clumsy didn't finish starting last time, so plugins are off for now. Quit and open Clumsy again to turn them back on, or remove the plugin that caused it in Plugins > Manage Plugins.",
};

const emptyList: PluginList = { safeMode: null, announce: false, plugins: [] };

export function usePlugins(api: WorkspaceApi, settled: (tabId: string) => Promise<void>, activeTabId: string) {
  const [list, setList] = useState<PluginList>(emptyList);
  const [loaded, setLoaded] = useState(false);
  const [managing, setManaging] = useState(false);
  const entries = useMemo(() => list.plugins.map((listed) => pluginEntry(listed, appVersion)), [list]);
  const commands = useMemo(() => pluginCommands(entries, !!list.safeMode), [entries, list.safeMode]);
  setListedCommands(commands);
  const entriesRef = useRef<PluginEntry[]>(entries);
  entriesRef.current = entries;
  const safeModeRef = useRef(list.safeMode);
  safeModeRef.current = list.safeMode;
  const activeTabRef = useRef(activeTabId);
  activeTabRef.current = activeTabId;
  const scope = useRef(createRunScope());
  const held = useRef<HeldBytes>(new Map());
  const versions = useRef(new Map<string, string>());

  const entryOf = (pluginId: string) => entriesRef.current.find((entry) => entry.id === pluginId && isRunnable(entry)) ?? null;

  const tabOf = (pluginId: string, key: unknown) => {
    const tabId = scope.current.tabOf(pluginId, key);
    if (!tabId || !api.workspaceRef.current.tabs[tabId]) {
      throw new Error("A plugin can only use the document its running command was started on.");
    }
    return tabId;
  };

  const handle = async (pluginId: string, method: string, args: unknown[]): Promise<unknown> => {
    const name = entryOf(pluginId)?.name ?? pluginId;
    const fromLink = scope.current.linkOnly(pluginId) ? linkRefusal(method, args) : null;
    if (fromLink) {
      throw new Error(fromLink);
    }
    switch (method) {
      case "document.content": {
        const bytes = await documentContent(api, settled, tabOf(pluginId, args[0]));
        const sha256 = await sha256Hex(bytes);
        if (!host.running(pluginId)) {
          throw new Error("The command that asked for this has ended.");
        }
        const mine = held.current.get(pluginId) ?? new Map<string, { sha256: string; bytes: Uint8Array }>();
        held.current.set(pluginId, mine);
        const same = [...mine].find(([, kept]) => kept.sha256 === sha256)?.[0];
        const id = same ?? crypto.randomUUID();
        if (!same) {
          [...mine.keys()].slice(0, Math.max(0, mine.size + 1 - MAX_HELD)).forEach((old) => mine.delete(old));
          mine.set(id, { sha256, bytes });
        }
        return { id, size: bytes.length, sha256 } satisfies BytesHandle;
      }
      case "document.fingerprint":
        return documentFingerprint(api, tabOf(pluginId, args[0]));
      case "http.request":
        return pluginHttpRequest(pluginId, prepareRequest(args[0], (id) => held.current.get(pluginId)?.get(id)?.bytes ?? null, !!entryOf(pluginId)?.permissions.includes("auth")));
      case "auth.status":
        return pluginAuthStatus(pluginId);
      case "auth.signIn": {
        const waiting = `sign-in-${crypto.randomUUID()}`;
        if (entryOf(pluginId)?.manifest?.auth?.kind === "oauth-pkce") {
          pluginUi.startProgress({ id: waiting, pluginId, label: `${name}: Finish signing in in your browser`, cancel: () => void pluginAuthCancel(pluginId).catch(() => undefined) });
        }
        try {
          return await pluginAuthSignIn(pluginId);
        } finally {
          pluginUi.endProgress(pluginId, waiting);
        }
      }
      case "auth.signOut":
        return pluginAuthSignOut(pluginId);
      case "ui.message":
        return showMessage(plainText(args[0], MAX_MESSAGE), titled(name));
      case "ui.confirm":
        return confirmForPlugin(titled(name), plainText(args[0], MAX_MESSAGE), plainText(args[1], MAX_ACTION).trim() || "OK");
      case "ui.form": {
        const cleaned = cleanFormSpec(args[0]);
        if (!cleaned.ok) {
          throw new Error(cleaned.reason);
        }
        return pluginUi.askForm(pluginId, name, cleaned.spec);
      }
      case "ui.progress":
        return pluginUi.startProgress({ id: String(args[0]), pluginId, label: `${name}: ${plainText(args[1], 80) || "Working…"}` });
      case "ui.progress.done":
        return pluginUi.endProgress(pluginId, String(args[0]));
      case "ui.bar":
        return pluginUi.setBar(tabOf(pluginId, args[0]), pluginId, cleanBar(args[1], name, entryOf(pluginId)?.manifest?.commands.map((command) => command.id) ?? []));
      case "storage.get":
        return pluginStorageGet(pluginId, String(args[0]));
      case "storage.set":
        return pluginStorageSet(pluginId, String(args[0]), args[1] ?? null);
      case "sources.open":
        if (!scope.current.mayOpenTab(pluginId)) {
          throw new Error(`A command can open at most ${MAX_SOURCE_OPENS} documents from its sources.`);
        }
        return sourcesRef.current.openRemote({ pluginId, source: String(args[0]), ref: String(args[1]) }, scope.current.linkOnly(pluginId));
      case "openExternal":
        if (!scope.current.mayOpen(pluginId)) {
          throw new Error(`A command can open at most ${MAX_OPENED} pages in the browser.`);
        }
        return pluginOpenExternal(pluginId, String(args[0]));
      default:
        throw new Error(`clumsy.${method} isn't available.`);
    }
  };
  const handleRef = useRef(handle);
  handleRef.current = handle;

  const host = useMemo(
    () =>
      createPluginHost({
        spawn,
        source: readPluginMain,
        grant: (pluginId) => (safeModeRef.current ? null : entryOf(pluginId)),
        handle: (pluginId, method, args) => scope.current.track(pluginId, handleRef.current(pluginId, method, args)),
        log: pluginUi.log,
        idle: (pluginId) => {
          held.current.delete(pluginId);
          scope.current.idle(pluginId);
          pluginUi.endProgress(pluginId);
        },
        stuck: (pluginId) => {
          const name = entriesRef.current.find((entry) => entry.id === pluginId)?.name ?? pluginId;
          void setPluginEnabled(pluginId, false).catch(() => undefined);
          void showError(`“${name}” stopped responding, so Clumsy turned it off. You can turn it back on in Plugins > Manage Plugins.`, "Plugin turned off");
        },
      }),
    [],
  );

  const interruptLink = useCallback(
    (pluginId: string) => {
      if (scope.current.linking(pluginId)) {
        host.stop(pluginId, LINK_INTERRUPTED);
      }
    },
    [host],
  );

  const began = useCallback((pluginId: string) => {
    const version = entryOf(pluginId)?.manifest?.version;
    if (version !== undefined) {
      versions.current.set(pluginId, version);
    }
  }, []);
  const sources = usePluginSources({ api, host, entries, safeMode: !!list.safeMode, scope, held, began, interruptLink });
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  const refresh = useCallback(async () => {
    try {
      setList(await listPlugins());
    } catch (error) {
      pluginUi.log("clumsy", "error", messageOf(error));
    }
  }, []);

  useEffect(() => {
    if (!canUsePlugins) {
      return;
    }
    let unlisten: (() => void) | undefined;
    let gone = false;
    void pluginRunsReset().catch(() => undefined);
    void listPlugins()
      .then((loaded) => {
        if (gone) {
          return;
        }
        setList(loaded);
        setLoaded(true);
        void pluginsStarted().catch(() => undefined);
        if (loaded.safeMode && loaded.announce) {
          void showMessage(safeModeNotes[loaded.safeMode], "Plugins are off");
        }
      })
      .catch(() => undefined);
    void onPluginsChanged(() => void refresh()).then((stop) => {
      if (gone) {
        stop();
      } else {
        unlisten = stop;
      }
    });
    return () => {
      gone = true;
      unlisten?.();
      host.stopAll();
    };
  }, [host, refresh]);

  useEffect(() => {
    const running = new Map(entries.filter(isRunnable).map((entry) => [entry.id, entry.manifest?.version ?? ""]));
    for (const [pluginId, version] of versions.current) {
      if (list.safeMode || running.get(pluginId) !== version) {
        host.stop(pluginId);
        pluginUi.forget(pluginId);
        scope.current.forget(pluginId);
        versions.current.delete(pluginId);
      }
    }
  }, [entries, host, list.safeMode]);

  const run = useCallback(
    async (commandId: string, tabId = activeTabRef.current) => {
      const from = parseSourceCommand(commandId);
      if (from) {
        sourcesRef.current.show(from.pluginId, from.source);
        return;
      }
      const parsed = parsePluginCommand(commandId);
      const entry = parsed && !safeModeRef.current ? entryOf(parsed.pluginId) : null;
      if (!parsed || !entry?.manifest) {
        return;
      }
      const counted = scope.current.begin(entry.id, false);
      interruptLink(entry.id);
      let leave = counted;
      const runId = crypto.randomUUID();
      try {
        const info = entry.permissions.includes("document.read") ? await documentInfo(api, entry.id, tabId) : null;
        await pluginRunStarted(entry.id, runId);
        const entered = scope.current.enter(entry.id, info?.key ?? null, tabId);
        leave = () => {
          entered();
          counted();
        };
        versions.current.set(entry.id, entry.manifest.version);
        await host.run(entry.id, parsed.command, { document: info });
      } catch (error) {
        if (messageOf(error) !== STUCK_MESSAGE) {
          await showError(`This plugin's command failed.\n\n${plainText(shownError(messageOf(error)), 500)}`, titled(entry.name));
        }
      } finally {
        leave();
        void scope.current.settled(entry.id).then(() => pluginRunEnded(entry.id, runId)).catch(() => undefined);
      }
    },
    [api, host, interruptLink],
  );

  const linkQueues = useRef(new Map<string, Promise<void>>());
  const linkWarned = useRef(new Set<string>());
  const followNow = useCallback(
    async (link: PluginLink) => {
      const entry = safeModeRef.current ? null : entryOf(link.plugin);
      if (!entry?.manifest || !entry.permissions.includes("links")) {
        return;
      }
      await scope.current.whenIdle(entry.id);
      const leave = scope.current.begin(entry.id, true);
      const runId = crypto.randomUUID();
      let started = false;
      try {
        await pluginRunStarted(entry.id, runId, "link");
        started = true;
        versions.current.set(entry.id, entry.manifest.version);
        await host.link(entry.id, { path: link.path, query: link.query });
      } catch (error) {
        if (messageOf(error) !== STUCK_MESSAGE && messageOf(error) !== LINK_INTERRUPTED) {
          if (!linkWarned.current.has(entry.id)) {
            linkWarned.current.add(entry.id);
            void showError(`This plugin couldn't open the link.\n\n${plainText(shownError(messageOf(error)), 500)}\n\nLater problems with its links go to its log in Plugins > Manage Plugins.`, titled(entry.name));
          }
        }
      } finally {
        leave();
        if (!scope.current.busy(entry.id)) {
          host.stop(entry.id);
        }
        if (started) {
          void scope.current.settled(entry.id).then(() => pluginRunEnded(entry.id, runId)).catch(() => undefined);
        }
      }
    },
    [host],
  );

  const follow = useCallback(
    (link: PluginLink) => {
      const queued = (linkQueues.current.get(link.plugin) ?? Promise.resolve()).then(() => followNow(link)).catch(() => undefined);
      linkQueues.current.set(link.plugin, queued);
      void queued.then(() => {
        if (linkQueues.current.get(link.plugin) === queued) {
          linkQueues.current.delete(link.plugin);
        }
      });
    },
    [followNow],
  );

  const linkable = useMemo(() => (list.safeMode ? [] : entries.filter((entry) => isRunnable(entry) && entry.permissions.includes("links")).map((entry) => entry.id)), [entries, list.safeMode]);

  useEffect(() => {
    if (!canUsePlugins || !loaded) {
      return;
    }
    let gone = false;
    let unlisten: (() => void) | undefined;
    const drain = () => void takePluginLinks(linkable).then((links) => links.forEach(follow)).catch(() => undefined);
    void onPluginLinks(drain).then((stop) => {
      if (gone) {
        stop();
        return;
      }
      unlisten = stop;
      drain();
    });
    return () => {
      gone = true;
      unlisten?.();
    };
  }, [follow, linkable, loaded]);

  useEffect(() => {
    const onCommand = (event: Event) => {
      const { pluginId, command, tabId } = (event as CustomEvent<PluginCommandDetail>).detail;
      void run(`plugin:${pluginId}/${command}`, tabId);
    };
    window.addEventListener(PLUGIN_COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(PLUGIN_COMMAND_EVENT, onCommand);
  }, [run]);

  const guarded = useCallback(async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      await showError(messageOf(error), "Plugins");
    }
    await refresh();
  }, [refresh]);

  const install = useCallback(
    (path?: string) =>
      guarded(async () => {
        if (await installPlugin(path)) {
          setManaging(true);
        }
      }),
    [guarded],
  );

  const stopFolders = useCallback(() => {
    for (const entry of entriesRef.current.filter((candidate) => candidate.folder)) {
      host.stop(entry.id);
      pluginUi.forget(entry.id);
    }
  }, [host]);

  return {
    available: canUsePlugins,
    entries,
    commands,
    sources,
    safeMode: list.safeMode,
    managing,
    manage: () => setManaging(true),
    closeManage: () => setManaging(false),
    run,
    install,
    dropped: (files: DroppedFile[]) => droppedPlugins(files).reduce((chain, path) => chain.then(() => install(path)), Promise.resolve()),
    loadFolder: () =>
      guarded(async () => {
        if (await loadPluginFolder()) {
          setManaging(true);
        }
      }),
    reload: () =>
      guarded(async () => {
        stopFolders();
        await reloadPluginFolders();
      }),
    setEnabled: (id: string, enabled: boolean) => guarded(() => setPluginEnabled(id, enabled)),
    remove: (id: string) => guarded(() => removePlugin(id)),
    signOut: (id: string) => guarded(() => pluginAuthSignOut(id)),
    setLinks: (id: string, allowed: boolean) => guarded(() => setPluginLinks(id, allowed)),
  };
}

export type PluginsApi = ReturnType<typeof usePlugins>;
