import type { Permission } from "./manifest";

export type HostMethod = {
  permission: Permission | null;
  prompt?: boolean;
  idle?: boolean;
  hosts?: boolean;
  sandbox?: boolean;
  internal?: boolean;
  link?: boolean;
};

export const hostMethods = {
  "commands.register": { permission: null, sandbox: true },
  "document.content": { permission: "document.send" },
  "document.fingerprint": { permission: "document.fingerprint" },
  wait: { permission: null, sandbox: true },
  randomId: { permission: null, sandbox: true },
  "http.request": { permission: null, hosts: true, link: true },
  "auth.status": { permission: "auth", link: true },
  "auth.signIn": { permission: "auth", prompt: true },
  "auth.signOut": { permission: "auth" },
  "ui.message": { permission: "ui", prompt: true, link: true },
  "ui.confirm": { permission: "ui", prompt: true },
  "ui.form": { permission: "ui", prompt: true },
  "ui.progress": { permission: "ui", link: true },
  "ui.progress.done": { permission: "ui", internal: true, idle: true, link: true },
  "ui.bar": { permission: "ui" },
  "storage.get": { permission: "storage", link: true },
  "storage.set": { permission: "storage" },
  openExternal: { permission: null, hosts: true },
  "sources.register": { permission: null, sandbox: true },
  "sources.open": { permission: "sources", link: true },
  "links.register": { permission: null, sandbox: true },
} as const satisfies Record<string, HostMethod>;

export type HostMethodName = keyof typeof hostMethods;

export const isHostMethod = (name: string): name is HostMethodName => Object.hasOwn(hostMethods, name);

export const publicMethods = () => (Object.keys(hostMethods) as HostMethodName[]).filter((name) => !(hostMethods[name] as HostMethod).internal).sort();

export type PluginGrant = { permissions: readonly Permission[]; hosts: readonly string[] };

export function refusal(method: string, grant: PluginGrant, commandRunning: boolean): string | null {
  if (!isHostMethod(method)) {
    return `clumsy.${method} doesn't exist.`;
  }
  const { permission, hosts, idle, sandbox }: HostMethod = hostMethods[method];
  if (permission && !grant.permissions.includes(permission)) {
    return `clumsy.${method} needs the “${permission}” permission in the plugin's manifest.`;
  }
  if (hosts && !grant.hosts.length) {
    return `clumsy.${method} needs a host in the plugin's manifest.`;
  }
  if (!idle && !sandbox && !commandRunning) {
    return `clumsy.${method} only works while a command someone ran is in progress.`;
  }
  return null;
}

export function linkRefusal(method: string, args: unknown[]): string | null {
  if (!isHostMethod(method) || !(hostMethods[method] as HostMethod).link) {
    return `clumsy.${method} can't be used from a link.`;
  }
  const options = method === "http.request" && typeof args[0] === "object" && args[0] !== null ? (args[0] as Record<string, unknown>) : null;
  const verb = typeof options?.method === "string" ? options.method.toUpperCase() : "GET";
  if (options && (verb !== "GET" || options.body !== undefined || options.multipart !== undefined)) {
    return "A plugin can only make GET requests from a link.";
  }
  return null;
}

export const WAIT_LIMIT_MS = 60_000;

export const waitTime = (value: unknown) => (typeof value === "number" && value > 0 ? Math.min(value, WAIT_LIMIT_MS) : 0);

export const waitsOnPerson = (method: string) => isHostMethod(method) && (hostMethods[method] as HostMethod).prompt === true;

export const RUN_LIMIT_MS = 10 * 60_000;
export const MAX_PROMPTS = 20;
export const PROMPT_LIMIT_MESSAGE = `A plugin can ask at most ${MAX_PROMPTS} questions while its commands run.`;
export const RUN_LIMIT_MESSAGE = "The plugin's command ran for more than 10 minutes, so Clumsy stopped it.";
export const LINK_INTERRUPTED = "A command of this plugin started, so Clumsy stopped the link it was opening.";

export const STUCK_MESSAGE = "The plugin ran for too long without pausing, so Clumsy stopped it.";

export function shownError(text: string) {
  const first = text.split("\n").find((line) => line.trim() !== "") ?? "";
  const named = /^[A-Z][A-Za-z0-9_$]*: (.+)$/.exec(first.trim());
  return (named ? named[1] : first).trim();
}
