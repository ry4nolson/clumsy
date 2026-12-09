import { plainText } from "./runScope";
export const PLUGIN_API = 1;
export const PLUGIN_EXTENSION = "clumsyplugin";

export const permissionNames = ["document.read", "document.fingerprint", "document.send", "ui", "storage", "auth", "sources", "links"] as const;
export type Permission = (typeof permissionNames)[number];

export const authKinds = ["oauth-pkce", "password"] as const;
export type AuthKind = (typeof authKinds)[number];

export type PluginAuth = { kind: AuthKind; authorizeUrl: string | null; tokenUrl: string; clientId: string | null; scopes: string[]; hosts: string[] };

const reservedQuery = ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope"];

export const commandMenus = ["plugins", "tab", "document"] as const;
export type CommandMenu = (typeof commandMenus)[number];

export const commandWhens = ["pdf", "markdown", "any", "always"] as const;
export type CommandWhen = (typeof commandWhens)[number];

export type ManifestCommand = { id: string; title: string; menus: CommandMenu[]; when: CommandWhen };

export type ManifestSource = { id: string; title: string };

export type PluginManifest = {
  id: string;
  name: string;
  version: string;
  publisher: string;
  api: number;
  minClumsy: string | null;
  permissions: Permission[];
  hosts: string[];
  auth: PluginAuth | null;
  commands: ManifestCommand[];
  sources: ManifestSource[];
};

export type ManifestResult = { ok: true; manifest: PluginManifest } | { ok: false; reason: string };

const MAX_COMMANDS = 50;
const MAX_SOURCES = 5;
const MAX_HOSTS = 16;
const MAX_SCOPES = 20;
const authText = /^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/;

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

export const isLocalHost = (host: unknown): host is string => typeof host === "string" && /^localhost:[1-9]\d{0,4}$/.test(host) && Number(host.slice(10)) <= 65535;

export function authAddressHost(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }
  try {
    const url = new URL(value);
    const plain = url.protocol === "https:" && !url.username && !url.password && !url.port && !value.includes("#");
    return plain && isPluginHost(url.hostname) ? url.hostname : null;
  } catch {
    return null;
  }
}

export function cleanAuth(value: unknown, hosts: string[] = []): PluginAuth | string {
  if (!isRecord(value)) {
    return "It asks to sign in but doesn't say how.";
  }
  if (value.authorizeUrl != null && typeof value.authorizeUrl !== "string") {
    return "Its sign-in settings can't be read.";
  }
  const kind = authKinds.find((known) => known === value.kind);
  if (!kind) {
    return `It signs in with “${String(value.kind)}”, which this version of Clumsy doesn't have.`;
  }
  if (kind !== "password" && value.authorizeUrl === undefined) {
    return "Its sign-in settings have no authorizeUrl.";
  }
  const addresses = kind === "password" ? [value.tokenUrl] : [value.authorizeUrl, value.tokenUrl];
  const badAddress = addresses.findIndex((url) => !authAddressHost(url));
  if (badAddress >= 0) {
    return `“${String(addresses[badAddress])}” isn't a sign-in address it can name. Sign-in addresses are https, with no port.`;
  }
  if (kind !== "password" && [...new URL(value.authorizeUrl as string).searchParams.keys()].some((name) => reservedQuery.includes(name))) {
    return "Its authorizeUrl sets a part of the sign-in address that Clumsy fills in.";
  }
  const signed = Array.isArray(value.hosts) ? [...new Set(value.hosts.filter((host): host is string => typeof host === "string"))].sort() : [];
  if (!Array.isArray(value.hosts) || signed.length !== new Set(value.hosts).size || signed.length === 0) {
    return "Its sign-in settings don't say which hosts its signed-in requests go to.";
  }
  const other = signed.find((host) => !hosts.includes(host));
  if (other !== undefined) {
    return `Its sign-in is for “${other}”, which isn't one of its hosts.`;
  }
  if (signed.some(isLocalHost)) {
    return "Its sign-in can't be for a program on this computer.";
  }
  const clientId = value.clientId ?? null;
  if (clientId === null && kind !== "password") {
    return "Its sign-in settings have no clientId.";
  }
  const scopes = value.scopes ?? [];
  const sendable = (text: unknown) => typeof text === "string" && authText.test(text);
  if ((clientId !== null && !sendable(clientId)) || !Array.isArray(scopes) || scopes.length > MAX_SCOPES || !scopes.every(sendable)) {
    return "Its sign-in settings have a clientId or scope Clumsy can't send.";
  }
  return { kind, authorizeUrl: kind === "password" ? null : (value.authorizeUrl as string), tokenUrl: value.tokenUrl as string, clientId: clientId as string | null, scopes: scopes as string[], hosts: signed };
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

function cleanSources(value: unknown, permitted: boolean): ManifestSource[] | string {
  const listed = isRecord(value) ? value.sources : undefined;
  if (listed === undefined) {
    return [];
  }
  if (!Array.isArray(listed) || listed.length > MAX_SOURCES) {
    return `Its sources must be a list of at most ${MAX_SOURCES}.`;
  }
  if (listed.length && !permitted) {
    return "It lists a source but doesn't ask for the “sources” permission.";
  }
  const sources: ManifestSource[] = [];
  for (const entry of listed) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !commandIdPattern.test(entry.id) || sources.some((source) => source.id === entry.id)) {
      return "One of its sources has no usable id, or an id it already used.";
    }
    const title = label(entry.title, 60);
    if (!title) {
      return `Its source “${entry.id}” has no title.`;
    }
    sources.push({ id: entry.id, title });
  }
  return sources;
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
  const badHost = hosts.find((host) => !isPluginHost(host) && !isLocalHost(host));
  if (badHost !== undefined) {
    return refuse(`“${String(badHost)}” isn't a host it can name. Hosts are exact names like api.example.com, with no wildcards.`);
  }
  const auth = asked.includes("auth") ? cleanAuth(value.auth, hosts as string[]) : null;
  if (typeof auth === "string") {
    return refuse(auth);
  }
  const commands = cleanCommands(value.contributes);
  if (typeof commands === "string") {
    return refuse(commands);
  }
  const sources = cleanSources(value.contributes, asked.includes("sources"));
  if (typeof sources === "string") {
    return refuse(sources);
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
      auth,
      commands,
      sources,
    },
  };
}
