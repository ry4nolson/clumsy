import { cleanManifest, type CommandMenu, type CommandWhen, type Permission, type PluginManifest, permissionNames } from "./manifest";

export type ListedPlugin = {
  id: string;
  manifest: unknown;
  enabled: boolean;
  folder: string | null;
  grants: string[];
  permissions: string[];
  hosts: string[];
  signedIn?: boolean;
  links?: boolean | null;
  revision?: number;
  problem: string | null;
};

export type PluginEntry = {
  id: string;
  manifest: PluginManifest | null;
  name: string;
  enabled: boolean;
  folder: string | null;
  grants: string[];
  permissions: Permission[];
  hosts: string[];
  signedIn: boolean;
  links: boolean | null;
  revision: number;
  problem: string | null;
};

export type PluginCommandId = `plugin:${string}`;

export type PluginCommand = { id: PluginCommandId; pluginId: string; command: string; title: string; pluginName: string; menus: CommandMenu[]; when: CommandWhen };

export type TabKind = "start" | "document" | "markdown";

export function pluginEntry(listed: ListedPlugin, appVersion?: string): PluginEntry {
  const cleaned = listed.manifest === null || listed.manifest === undefined ? null : cleanManifest(listed.manifest, appVersion);
  const manifest = cleaned?.ok && cleaned.manifest.id === listed.id ? cleaned.manifest : null;
  const problem = listed.problem ?? (cleaned && !cleaned.ok ? cleaned.reason : cleaned?.ok && !manifest ? "Its id doesn't match the one it was installed under." : null);
  return {
    id: listed.id,
    manifest,
    name: manifest?.name ?? listed.id,
    enabled: listed.enabled,
    folder: listed.folder,
    grants: listed.grants,
    permissions: manifest ? permissionNames.filter((permission) => listed.permissions.includes(permission) && manifest.permissions.includes(permission)) : [],
    hosts: manifest ? manifest.hosts.filter((host) => listed.hosts.includes(host)) : [],
    signedIn: !!manifest?.auth && listed.signedIn === true && listed.permissions.includes("auth"),
    links: manifest?.permissions.includes("links") && listed.permissions.includes("links") ? (listed.links ?? null) : null,
    revision: listed.revision ?? 0,
    problem,
  };
}

export const buildOf = (entry: PluginEntry) => `${entry.manifest?.version ?? ""}#${entry.revision}`;

export const isRunnable = (entry: PluginEntry) => entry.enabled && !!entry.manifest;

export const pluginCommandId = (pluginId: string, command: string): PluginCommandId => `plugin:${pluginId}/${command}`;

export function parsePluginCommand(id: string): { pluginId: string; command: string } | null {
  const match = /^plugin:([^/]+)\/(.+)$/.exec(id);
  return match ? { pluginId: match[1], command: match[2] } : null;
}

export const isPluginCommandId = (id: string): id is PluginCommandId => parsePluginCommand(id) !== null;

export function pluginCommands(entries: PluginEntry[], safeMode = false): PluginCommand[] {
  if (safeMode) {
    return [];
  }
  return entries.filter(isRunnable).flatMap((entry) =>
    entry.manifest!.commands.map((command) => ({
      id: pluginCommandId(entry.id, command.id),
      pluginId: entry.id,
      command: command.id,
      title: command.title,
      pluginName: entry.name,
      menus: command.menus,
      when: command.when,
    })),
  );
}

export function whenMatches(when: CommandWhen, kind: TabKind) {
  return when === "always" || (when === "any" && kind !== "start") || (when === "pdf" && kind === "document") || (when === "markdown" && kind === "markdown");
}

export const commandsIn = (commands: PluginCommand[], menu: CommandMenu, kind: TabKind) => commands.filter((command) => command.menus.includes(menu) && whenMatches(command.when, kind));

export type PluginMenuItem = { id: PluginCommandId; label: string };

export type PluginMenuGroup = { pluginId: string; name: string; items: Array<PluginMenuItem & { when: CommandWhen }> };

export function menuGroups(commands: PluginCommand[]): PluginMenuGroup[] {
  const groups = new Map<string, PluginMenuGroup>();
  for (const command of commands.filter((candidate) => candidate.menus.includes("plugins"))) {
    const group = groups.get(command.pluginId) ?? { pluginId: command.pluginId, name: command.pluginName, items: [] };
    group.items.push({ id: command.id, label: command.title, when: command.when });
    groups.set(command.pluginId, group);
  }
  return [...groups.values()];
}

export const menuItemsFor = (commands: PluginCommand[], menu: "tab" | "document", kind: TabKind): PluginMenuItem[] =>
  commandsIn(commands, menu, kind).map((command) => ({ id: command.id, label: command.title }));

export const paletteEntries = (commands: PluginCommand[], kind: TabKind) =>
  commands.filter((command) => whenMatches(command.when, kind)).map((command) => ({ id: command.id, label: `${command.pluginName} (plugin): ${command.title.replace(/…$/, "")}` }));
