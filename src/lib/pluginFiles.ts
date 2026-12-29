import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ask } from "@tauri-apps/plugin-dialog";
import { invokeWithBytes } from "./ipcBytes";
import { isDesktop, isMobile, type DroppedFile } from "./platform";
import type { BytesHandle, PreparedRequest } from "./plugins/httpRequest";
import { PLUGIN_EXTENSION } from "./plugins/manifest";
import type { ListedPlugin } from "./plugins/registry";
import { isMarkdownName } from "./textFile";

export const canUsePlugins = isDesktop && !isMobile;

export type SafeMode = "flag" | "shift" | "unfinished" | null;

export type PluginList = { safeMode: SafeMode; announce: boolean; plugins: ListedPlugin[] };

export type HttpAnswer = { status: number; headers: Record<string, string>; body: string; content?: BytesHandle };

export type RunKind = "command" | "source" | "save" | "link";

export type PluginLink = { plugin: string; path: string; query: Record<string, string> };

export const isPluginFile = (file: DroppedFile) => (typeof file === "string" ? file : file.name).toLowerCase().endsWith(`.${PLUGIN_EXTENSION}`);

export const withoutPlugins = (files: DroppedFile[]) => files.filter((file) => !isPluginFile(file));

export const droppedPlugins = (files: DroppedFile[]) => files.filter((file): file is string => typeof file === "string" && isPluginFile(file));

const emptyList: PluginList = { safeMode: null, announce: false, plugins: [] };

export const listPlugins = () => (canUsePlugins ? invoke<PluginList>("list_plugins") : Promise.resolve(emptyList));

export const pluginsStarted = () => (canUsePlugins ? invoke<void>("plugins_started") : Promise.resolve());

export const installPlugin = (path?: string) => invoke<string | null>("install_plugin", { path: path ?? null });

export const loadPluginFolder = () => invoke<string | null>("load_plugin_folder");

export const reloadPluginFolders = () => invoke<void>("reload_plugin_folders");

export const setPluginEnabled = (id: string, enabled: boolean) => invoke<void>("set_plugin_enabled", { id, enabled });

export const removePlugin = (id: string) => invoke<boolean>("remove_plugin", { id });

export const readPluginMain = (id: string) => invoke<string>("read_plugin_main", { id });

export const pluginRunStarted = (id: string, run: string, kind: RunKind = "command") => invoke<void>("plugin_run_started", { id, run, kind });

export const pluginDownloadTake = async (id: string, blob: string) => new Uint8Array(await invoke<ArrayBuffer>("plugin_download_take", { id, blob }));

export const askSaveCopy = (from: string) =>
  ask(`This document changed in ${from} since you opened it.\n\nSaving would replace that newer version, so Clumsy won't. You can save your version as a separate file.`, { title: "Save", kind: "warning", okLabel: "Save a Copy…", cancelLabel: "Cancel" });

export const takePluginLinks = (known: string[]) => (canUsePlugins ? invoke<PluginLink[]>("take_plugin_links", { known }) : Promise.resolve([] as PluginLink[]));

export const setPluginLinks = (id: string, allowed: boolean) => invoke<void>("set_plugin_links", { id, allowed });

export async function onPluginLinks(handler: () => void) {
  return canUsePlugins ? getCurrentWebview().listen("plugin-links", handler) : () => undefined;
}

export const pluginRunEnded = (id: string, run: string) => invoke<void>("plugin_run_ended", { id, run });

export const pluginRunsReset = () => (canUsePlugins ? invoke<void>("plugin_runs_reset") : Promise.resolve());

export const pluginStorageGet = (id: string, name: string) => invoke<unknown>("plugin_storage_get", { id, name });

export const pluginStorageSet = (id: string, name: string, value: unknown) => invoke<void>("plugin_storage_set", { id, name, value });

export const pluginOpenExternal = (id: string, url: string) => invoke<void>("plugin_open_external", { id, url });

export const pluginAuthStatus = (id: string) => invoke<"signedIn" | "signedOut">("plugin_auth_status", { id });

export const pluginAuthSignIn = (id: string) => invoke<void>("plugin_auth_sign_in", { id });

export const pluginAuthCancel = (id: string) => invoke<void>("plugin_auth_cancel", { id });

export const pluginAuthSignOut = (id: string) => invoke<void>("plugin_auth_sign_out", { id });

export function pluginHttpRequest(id: string, { described, body }: PreparedRequest) {
  const headers: Record<string, string> = { "x-plugin": id, "x-request": encodeURIComponent(JSON.stringify(described)) };
  if (!body?.length) {
    return invoke<HttpAnswer>("plugin_http_request", new Uint8Array(), { headers: { ...headers, "x-body": "none" } });
  }
  return invokeWithBytes<HttpAnswer>("plugin_http_request", body, headers);
}

export async function fileBytes(path: string) {
  return new Uint8Array(await invoke<ArrayBuffer>(isMarkdownName(path) ? "read_markdown" : "read_pdf", { path }));
}

export async function onPluginsChanged(handler: () => void) {
  return canUsePlugins ? listen("plugins-changed", handler) : () => undefined;
}

export const confirmForPlugin = (name: string, text: string, action: string) => ask(text, { title: name, kind: "info", okLabel: action || "OK", cancelLabel: "Cancel" });
