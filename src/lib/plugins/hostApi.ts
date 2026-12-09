import type { Permission } from "./manifest";

export type HostMethod = {
  permission: Permission | null;
  prompt?: boolean;
  idle?: boolean;
  hosts?: boolean;
  sandbox?: boolean;
  internal?: boolean;
};

export const hostMethods = {
  "commands.register": { permission: null, sandbox: true },
  "document.content": { permission: "document.send" },
  "document.fingerprint": { permission: "document.fingerprint" },
  wait: { permission: null, sandbox: true },
  randomId: { permission: null, sandbox: true },
  "http.request": { permission: null, hosts: true },
  "auth.status": { permission: "auth" },
  "auth.signIn": { permission: "auth", prompt: true },
  "auth.signOut": { permission: "auth" },
  "ui.message": { permission: "ui", prompt: true },
  "ui.confirm": { permission: "ui", prompt: true },
  "ui.form": { permission: "ui", prompt: true },
  "ui.progress": { permission: "ui" },
  "ui.progress.done": { permission: "ui", internal: true, idle: true },
  "ui.bar": { permission: "ui" },
  "storage.get": { permission: "storage" },
  "storage.set": { permission: "storage" },
  openExternal: { permission: null, hosts: true },
  "sources.register": { permission: null, sandbox: true },
  "sources.open": { permission: "sources" },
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

export const WAIT_LIMIT_MS = 60_000;

export const waitTime = (value: unknown) => (typeof value === "number" && value > 0 ? Math.min(value, WAIT_LIMIT_MS) : 0);

export const waitsOnPerson = (method: string) => isHostMethod(method) && (hostMethods[method] as HostMethod).prompt === true;

export const RUN_LIMIT_MS = 10 * 60_000;
export const MAX_PROMPTS = 20;
export const PROMPT_LIMIT_MESSAGE = `A plugin can ask at most ${MAX_PROMPTS} questions while its commands run.`;
export const RUN_LIMIT_MESSAGE = "The plugin's command ran for more than 10 minutes, so Clumsy stopped it.";
export const STUCK_MESSAGE = "The plugin ran for too long without pausing, so Clumsy stopped it.";
