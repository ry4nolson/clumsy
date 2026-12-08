import { plainText } from "./runScope";
export const PLUGIN_API = 1;
export const PLUGIN_EXTENSION = "clumsyplugin";

export const permissionNames = ["document.read", "document.fingerprint", "document.send", "ui", "storage"] as const;
export type Permission = (typeof permissionNames)[number];

export const commandMenus = ["plugins", "tab", "document"] as const;
export type CommandMenu = (typeof commandMenus)[number];

export const commandWhens = ["pdf", "markdown", "any", "always"] as const;
export type CommandWhen = (typeof commandWhens)[number];

export type ManifestCommand = { id: string; title: string; menus: CommandMenu[]; when: CommandWhen };

export type PluginManifest = {
  id: string;
  name: string;
  version: string;
  publisher: string;
  api: number;
  minClumsy: string | null;
  permissions: Permission[];
  hosts: string[];
  commands: ManifestCommand[];
};

export type ManifestResult = { ok: true; manifest: PluginManifest } | { ok: false; reason: string };

const MAX_COMMANDS = 50;
const MAX_HOSTS = 16;

const idPart = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const hostLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const commandIdPattern = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const isPluginId = (id: unknown): id is string => typeof id === "string" && id.length <= 64 && id.includes(".") && id.split(".").every((part) => idPart.test(part));

export function isPluginHost(host: unknown): host is string {
  if (typeof host !== "string" || host.length > 253) {
    return false;
  }
  const labels = host.split(".");
  return labels.length >= 2 && labels.every((label) => hostLabel.test(label)) && /[a-z]/.test(labels[labels.length - 1]);
}

function label(value: unknown, limit: number) {
  const text = typeof value === "string" ? plainText(value.replace(/\s+/gu, " "), value.length).trim() : "";
  return text && [...text].length <= limit ? text : null;
}

export function compareVersions(left: string, right: string) {
  const [a, b] = [left, right].map((version) => version.split(".").map(Number));
  for (let index = 0; index < 3; index += 1) {
    if ((a[index] ?? 0) !== (b[index] ?? 0)) {
      return (a[index] ?? 0) < (b[index] ?? 0) ? -1 : 1;
    }
  }
  return 0;
}

const refuse = (reason: string): ManifestResult => ({ ok: false, reason });

function cleanCommands(value: unknown): ManifestCommand[] | string {
  const contributes = isRecord(value) ? value.commands : undefined;
  if (contributes === undefined) {
    return [];
  }
  if (!Array.isArray(contributes) || contributes.length > MAX_COMMANDS) {
    return `Its commands must be a list of at most ${MAX_COMMANDS}.`;
  }
  const commands: ManifestCommand[] = [];
  for (const entry of contributes) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !commandIdPattern.test(entry.id)) {
      return "One of its commands has no usable id. A command id is letters, digits, - and _, starting with a letter.";
    }
    const title = label(entry.title, 80);
    if (!title) {
      return `Its command “${entry.id}” has no title.`;
    }
    if (commands.some((command) => command.id === entry.id)) {
      return `It lists the command “${entry.id}” twice.`;
    }
    if (entry.when !== undefined && !commandWhens.includes(entry.when as CommandWhen)) {
      return `Its command “${entry.id}” has a “when” Clumsy doesn't know.`;
    }
    const menus = Array.isArray(entry.menus) ? commandMenus.filter((menu) => (entry.menus as unknown[]).includes(menu)) : ["plugins" as const];
    commands.push({ id: entry.id, title, menus, when: (entry.when as CommandWhen | undefined) ?? "any" });
  }
  return commands;
}

export function cleanManifest(value: unknown, appVersion?: string): ManifestResult {
  if (!isRecord(value)) {
    return refuse("Its manifest isn't an object.");
  }
  if (typeof value.api !== "number" || !Number.isInteger(value.api) || value.api < 1) {
    return refuse("Its manifest doesn't name a plugin API.");
  }
  if (value.api > PLUGIN_API) {
    return refuse("It was made for a newer version of Clumsy.");
  }
  if (!isPluginId(value.id)) {
    return refuse("Its id isn't valid. An id looks like com.example.plugin.");
  }
  if (typeof value.version !== "string" || !versionPattern.test(value.version)) {
    return refuse("Its version isn't valid. A version looks like 1.2.3.");
  }
  const name = label(value.name, 60);
  const publisher = label(value.publisher, 80);
  if (!name) {
    return refuse("It has no name.");
  }
  if (!publisher) {
    return refuse("It doesn't say who published it.");
  }
  if (value.main !== undefined && value.main !== "main.js") {
    return refuse("Its main file must be main.js.");
  }
  const minClumsy = value.minClumsy === undefined ? null : value.minClumsy;
  if (minClumsy !== null && (typeof minClumsy !== "string" || !versionPattern.test(minClumsy))) {
    return refuse("Its minClumsy isn't a version.");
  }
  if (minClumsy && appVersion && compareVersions(appVersion, minClumsy) < 0) {
    return refuse(`It needs Clumsy ${minClumsy} or later.`);
  }
  const asked = value.permissions ?? [];
  if (!Array.isArray(asked)) {
    return refuse("Its permissions must be a list.");
  }
  const unknown = asked.find((permission) => !permissionNames.includes(permission as Permission));
  if (unknown !== undefined) {
    return refuse(`It asks for “${String(unknown)}”, which this version of Clumsy doesn't have.`);
  }
  const hosts = value.hosts ?? [];
  if (!Array.isArray(hosts) || hosts.length > MAX_HOSTS) {
    return refuse("Its hosts must be a short list of host names.");
  }
  const badHost = hosts.find((host) => !isPluginHost(host));
  if (badHost !== undefined) {
    return refuse(`“${String(badHost)}” isn't a host it can name. Hosts are exact names like api.example.com, with no wildcards.`);
  }
  const commands = cleanCommands(value.contributes);
  if (typeof commands === "string") {
    return refuse(commands);
  }
  return {
    ok: true,
    manifest: {
      id: value.id,
      name,
      version: value.version,
      publisher,
      api: value.api,
      minClumsy,
      permissions: permissionNames.filter((permission) => asked.includes(permission)),
      hosts: [...new Set(hosts as string[])].sort(),
      commands,
    },
  };
}
